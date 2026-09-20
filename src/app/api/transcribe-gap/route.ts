import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getSessionUser } from '@/lib/session';
import { transcribeTextAccurate } from '@/lib/openai';
import { adminDb } from '@/lib/firebaseAdmin';
import { COLLECTIONS } from '@/lib/collections';
import { PLANS } from '@/types';
import { FieldValue } from 'firebase-admin/firestore';

export const runtime = 'nodejs';
export const maxDuration = 60;

const CACHE_COL = 'transcribecachecaptionist';
const MAX_BYTES = 25 * 1024 * 1024;
const VERSION = 'gap4o-v1';

/**
 * Accurate TEXT-only transcription of ONE short gap, via gpt-4o-transcribe.
 * Used by the gap-recovery pass to refill stretches whisper-1 skipped. The
 * client owns the timing (it spreads this text across the gap's known bounds).
 */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const { audioUrl, language } = await req.json();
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
    if (buffer.byteLength > MAX_BYTES) return NextResponse.json({ error: 'Audio exceeds 25 MB' }, { status: 413 });

    const lang = language === 'auto' ? undefined : language;
    const hash = crypto.createHash('sha256').update(buffer).update(`|${lang || 'auto'}|${VERSION}`).digest('hex');
    const cacheRef = adminDb.collection(CACHE_COL).doc(hash);
    const cached = await cacheRef.get();

    let text: string;
    if (cached.exists) {
      text = (cached.data() as any).text || '';
    } else {
      const r = await transcribeTextAccurate(buffer, 'audio.mp3', 'audio/mpeg', lang);
      text = r.text;
      const approxSec = Math.max(1, Math.round(buffer.byteLength / (64000 / 8))); // ~64 kbps mono
      await cacheRef.set({ text, kind: 'gap4o', createdAt: Date.now() }).catch(() => {});
      await adminDb.collection(COLLECTIONS.users).doc(user.uid).update({
        'usage.transcriptionSecondsUsed': FieldValue.increment(approxSec),
        updatedAt: Date.now(),
      }).catch(() => {});
    }

    return NextResponse.json({ text });
  } catch (e: any) {
    console.error('[transcribe-gap] error:', e?.message);
    return NextResponse.json({ error: e?.message || 'Transcription failed' }, { status: 500 });
  }
}
