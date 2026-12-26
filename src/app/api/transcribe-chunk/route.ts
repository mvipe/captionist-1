import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getSessionUser } from '@/lib/session';
import { planFor, transcribe } from '@/lib/stt';
import { parseLanguageTag } from '@/lib/languages';
import { adminDb } from '@/lib/firebaseAdmin';
import { COLLECTIONS } from '@/lib/collections';
import { PLANS } from '@/types';
import { FieldValue } from 'firebase-admin/firestore';

export const runtime = 'nodejs';
export const maxDuration = 300;

const CACHE_COL = 'transcribecachecaptionist';
/** Bump when engine output handling changes, so old results are not re-served. */
const VERSION = 'v11';
const MAX_BYTES = 4.4 * 1024 * 1024;

/** GET ?language=hi → how the browser should cut the audio. Costs nothing. */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const plan = planFor(parseLanguageTag(req.nextUrl.searchParams.get('language')).code);
  if (!plan.engine) return NextResponse.json({ error: 'No transcription key is configured on the server.' }, { status: 503 });
  return NextResponse.json(plan);
}

/** POST multipart: one WAV clip in, timed words out. */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const form = await req.formData();
    const file = form.get('audio');
    if (!(file instanceof Blob)) return NextResponse.json({ error: 'audio is required' }, { status: 400 });
    if (file.size > MAX_BYTES) return NextResponse.json({ error: 'Clip is too large' }, { status: 413 });
    const audio = Buffer.from(await file.arrayBuffer());
    // Only the 16 kHz mono WAV our own client makes: its length can be trusted
    // because it is computed from the bytes, not from anything the caller says.
    if (audio.length < 1000 || audio.toString('latin1', 0, 4) !== 'RIFF' || audio.readUInt32LE(24) !== 16000 || audio.readUInt16LE(22) !== 1) {
      return NextResponse.json({ error: 'Unsupported audio' }, { status: 400 });
    }
    const duration = (audio.length - 44) / 32000;

    const plan = PLANS.find((p) => p.id === user.plan) || PLANS[0];
    if ((user.usage?.transcriptionSecondsUsed || 0) / 60 >= plan.limits.transcriptionMinutes) {
      return NextResponse.json({ error: 'You have used all the transcription minutes in your plan. Please upgrade.' }, { status: 402 });
    }

    const json = (k: string): any => { try { return JSON.parse(String(form.get(k) || 'null')); } catch { return null; } };
    const { code, script } = parseLanguageTag(String(form.get('language') || 'auto'));
    const keyterms: string[] = (Array.isArray(json('keyterms')) ? json('keyterms') : [])
      .map((k: any) => String(k).trim()).filter(Boolean).slice(0, 50);
    const speech = (Array.isArray(json('speech')) ? json('speech') : [])
      .filter((s: any) => Array.isArray(s) && s[1] > s[0]).slice(0, 400).map((s: any) => [Number(s[0]), Number(s[1])] as [number, number]);

    const engineKey = planFor(code).engine;
    const hash = crypto.createHash('sha256').update(audio)
      .update(`|${VERSION}|${engineKey}|${code}|${script}|${keyterms.join(',')}`).digest('hex');
    const cacheRef = adminDb.collection(CACHE_COL).doc(hash);
    const cached = (await cacheRef.get().catch(() => null))?.data() as any;
    if (cached?.w) return NextResponse.json({ words: JSON.parse(cached.w), language: cached.language, engine: cached.engine, cached: true });

    const r = await transcribe({ audio, filename: 'clip.wav', mime: 'audio/wav', duration, language: code, script, keyterms, speech });
    const words = r.words.map((w) => [w.text, Math.round(w.start * 1000) / 1000, Math.round(w.end * 1000) / 1000, w.measured ? 1 : 0]);

    // Do not cache a backup engine's answer: the preferred one may be back in a minute.
    if (!r.failures.length) {
      await cacheRef.set({ w: JSON.stringify(words), language: r.language, engine: r.engine, version: VERSION, createdAt: Date.now() }).catch(() => {});
    }
    // Second looks at a quiet spot are on us — the user already paid for those seconds.
    if (!(form.get('recheck') && duration <= 16)) {
      await adminDb.collection(COLLECTIONS.users).doc(user.uid).update({
        'usage.transcriptionSecondsUsed': FieldValue.increment(Math.round(duration * 10) / 10), updatedAt: Date.now(),
      }).catch(() => {});
    }
    return NextResponse.json({ words, language: r.language, engine: r.engine, notRoman: !!r.notRoman });
  } catch (e: any) {
    console.error('[transcribe-chunk]', e?.message);
    const status = [400, 413, 503].includes(e?.status) ? e.status : 502;
    return NextResponse.json({ error: e?.message || 'Transcription failed' }, { status });
  }
}
