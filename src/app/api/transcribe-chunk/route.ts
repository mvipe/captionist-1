import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getSessionUser } from '@/lib/session';
import { transcribeBuffer } from '@/lib/openai';
import { adminDb } from '@/lib/firebaseAdmin';
import { COLLECTIONS } from '@/lib/collections';
import { PLANS } from '@/types';
import { FieldValue } from 'firebase-admin/firestore';

export const runtime = 'nodejs';
/** Two models now run per chunk (accurate text + word timings), in parallel.
 *  Vercel Hobby clamps this to its own cap; Pro honours up to 300 s. */
export const maxDuration = 300;

const CACHE_COL = 'transcribecachecaptionist';
const MAX_BYTES = 25 * 1024 * 1024;
/** Bump whenever the transcription/post-processing pipeline changes, so old
 *  cached transcripts (produced by the previous rules) are never re-served.
 *   v4 = relaxed segment filtering + gap fill
 *   v5 = partial-gap fill
 *   v6 = recall-first filtering + 64 kbps audio
 *   v7 = DUAL-MODEL: gpt-4o-transcribe text aligned onto whisper-1 word
 *        timestamps, no destructive duration clamp, no tail-word dropping
 *   v8 = short windows + VAD-constrained word placement, so timing errors
 *        cannot accumulate and recovered words never land on silence
 *   v9 = two-sided window overlap (no more boundary word loss), rolling context
 *        prompt instead of canned priming, 96 kbps audio, and the accurate
 *        model's failures are reported instead of silently swallowed
 *   v10 = language handling fixed: no Devanagari priming forcing English into
 *        Hindi script, real language picker, Latin-script auto-guard. Bumped so
 *        no pre-fix (wrong-language) transcript is ever served from cache. */
const TRANSCRIBE_VERSION = 'v10';

/**
 * Transcribes ONE audio window (uploaded to Storage by the client) and returns
 * its captions in window-local time.
 *
 * Windows are short (40-60 s) and several run at once, so this endpoint is hit
 * many times per video. It is used for the main pass, for coverage recovery and
 * for the re-sync pass alike, which is what keeps all three identical.
 */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const { audioUrl, language, speech, context } = await req.json();
    if (!audioUrl || typeof audioUrl !== 'string') {
      return NextResponse.json({ error: 'audioUrl is required' }, { status: 400 });
    }
    const looksLikeFirebase = audioUrl.startsWith('https://firebasestorage.googleapis.com/');
    const ownsPath = audioUrl.includes(encodeURIComponent(`captionist/${user.uid}/`)) ||
      audioUrl.includes(`captionist%2F${user.uid}%2F`);
    if (!looksLikeFirebase || !ownsPath) {
      return NextResponse.json({ error: 'Invalid audio URL' }, { status: 400 });
    }

    const plan = PLANS.find((p) => p.id === user.plan)!;
    if (user.usage.transcriptionSecondsUsed / 60 >= plan.limits.transcriptionMinutes) {
      return NextResponse.json({ error: 'Transcription limit reached for your plan. Please upgrade.' }, { status: 402 });
    }

    const mediaRes = await fetch(audioUrl);
    if (!mediaRes.ok) return NextResponse.json({ error: `Could not fetch audio (HTTP ${mediaRes.status})` }, { status: 502 });
    const buffer = Buffer.from(await mediaRes.arrayBuffer());
    if (buffer.byteLength > MAX_BYTES) {
      return NextResponse.json({ error: 'Audio chunk exceeds 25 MB' }, { status: 413 });
    }

    const lang = language === 'auto' ? undefined : language;

    // Voice-activity spans for THIS window, in its own time base. They change
    // where recovered words land, so they belong in the cache key.
    const speechSpans: Array<[number, number]> = Array.isArray(speech)
      ? speech
          .filter((s: any) => Array.isArray(s) && s.length === 2 && isFinite(s[0]) && isFinite(s[1]) && s[1] > s[0])
          .slice(0, 400)
          .map((s: any) => [Number(s[0]), Number(s[1])] as [number, number])
      : [];
    const speechKey = speechSpans.map(([a, b]) => `${a.toFixed(1)}-${b.toFixed(1)}`).join(',');

    // The rolling context changes what the models return, so it is part of the key.
    const ctx = typeof context === 'string' ? context.replace(/\s+/g, ' ').trim().slice(-400) : '';

    const hash = crypto.createHash('sha256').update(buffer)
      .update(`|${lang || 'auto'}|${TRANSCRIBE_VERSION}|${speechKey}|${ctx}`).digest('hex');
    const cacheRef = adminDb.collection(CACHE_COL).doc(hash);
    const cached = await cacheRef.get();

    let result: { language: string; duration: number; text: string; segments: any[]; meta?: any };
    if (cached.exists) {
      result = cached.data() as any;
    } else {
      result = await transcribeBuffer(buffer, 'audio.mp3', 'audio/mpeg', lang, speechSpans, ctx);
      await cacheRef.set({ ...result, version: TRANSCRIBE_VERSION, createdAt: Date.now() }).catch(() => {});
      await adminDb.collection(COLLECTIONS.users).doc(user.uid).update({
        'usage.transcriptionSecondsUsed': FieldValue.increment(Math.round(result.duration || 0)),
        updatedAt: Date.now(),
      }).catch(() => {});
    }

    return NextResponse.json({
      language: result.language,
      duration: result.duration,
      // Plain transcript for this window — the client feeds its tail to the next
      // window as context.
      text: result.text,
      segments: result.segments,
      meta: result.meta || null,
    });
  } catch (e: any) {
    console.error('[transcribe-chunk] error:', e?.message);
    return NextResponse.json({ error: e?.message || 'Transcription failed' }, { status: 500 });
  }
}
