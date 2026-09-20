import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getSessionUser } from '@/lib/session';
import { transcribeBuffer } from '@/lib/openai';
import { adminDb } from '@/lib/firebaseAdmin';
import { COLLECTIONS } from '@/lib/collections';
import { PLANS } from '@/types';
import { FieldValue } from 'firebase-admin/firestore';

export const runtime = 'nodejs';
export const maxDuration = 300; // seconds. Hobby clamps to its plan cap; Pro honors up to 300.

const CACHE_COL = 'transcribecachecaptionist';
const MAX_BYTES = 25 * 1024 * 1024;
/** Keep in sync with /api/transcribe-chunk.
 *   v8 = DUAL-MODEL: gpt-4o-transcribe text aligned onto whisper-1 word
 *        timestamps, no destructive duration clamp, no tail-word dropping. */
const TRANSCRIBE_VERSION = 'v10';

/**
 * Legacy / fallback path: the browser could not decode the media itself (odd
 * codec) and the file is small enough to send straight to OpenAI. Uses the same
 * dual-model pipeline as the chunked path, so captions come out identical.
 */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    // JSON body — the video itself is NOT sent here (Vercel caps request bodies
    // at 4.5 MB). We only receive its Storage URL and fetch it server-side.
    const { videoUrl, language, title } = await req.json();
    if (!videoUrl || typeof videoUrl !== 'string') {
      return NextResponse.json({ error: 'videoUrl is required' }, { status: 400 });
    }

    // Only allow the user's own Firebase Storage objects.
    const looksLikeFirebase = videoUrl.startsWith('https://firebasestorage.googleapis.com/');
    const ownsPath = videoUrl.includes(encodeURIComponent(`captionist/${user.uid}/`)) ||
      videoUrl.includes(`captionist%2F${user.uid}%2F`);
    if (!looksLikeFirebase || !ownsPath) {
      return NextResponse.json({ error: 'Invalid video URL' }, { status: 400 });
    }

    const plan = PLANS.find((p) => p.id === user.plan)!;
    const usedMin = user.usage.transcriptionSecondsUsed / 60;
    if (usedMin >= plan.limits.transcriptionMinutes) {
      return NextResponse.json(
        { error: 'Transcription limit reached for your plan. Please upgrade.' },
        { status: 402 }
      );
    }

    const mediaRes = await fetch(videoUrl);
    if (!mediaRes.ok) {
      return NextResponse.json({ error: `Could not fetch video (HTTP ${mediaRes.status})` }, { status: 502 });
    }
    const buffer = Buffer.from(await mediaRes.arrayBuffer());

    if (buffer.byteLength > MAX_BYTES) {
      return NextResponse.json(
        { error: `Audio is ${(buffer.byteLength / 1024 / 1024).toFixed(1)} MB; OpenAI's max is 25 MB. Use a shorter or lower-bitrate clip.` },
        { status: 413 }
      );
    }

    const lang = language === 'auto' ? undefined : language;

    const hash = crypto.createHash('sha256').update(buffer).update(`|${lang || 'auto'}|${TRANSCRIBE_VERSION}`).digest('hex');
    const cacheRef = adminDb.collection(CACHE_COL).doc(hash);
    const cached = await cacheRef.get();

    let result: { language: string; duration: number; text: string; segments: any[]; meta?: any };
    if (cached.exists) {
      result = cached.data() as any;
    } else {
      result = await transcribeBuffer(buffer, 'audio.mp4', 'video/mp4', lang);
      await cacheRef.set({ ...result, version: TRANSCRIBE_VERSION, createdAt: Date.now() }).catch(() => {});
    }

    const ref = adminDb.collection(COLLECTIONS.projects).doc();
    const now = Date.now();
    const project = {
      uid: user.uid,
      title: title || 'Untitled',
      videoUrl,
      language: result.language,
      status: 'ready' as const,
      transcript: { text: result.text, segments: result.segments },
      durationSeconds: result.duration,
      createdAt: now,
      updatedAt: now,
    };
    await ref.set(project);

    if (!cached.exists) {
      await adminDb.collection(COLLECTIONS.users).doc(user.uid).update({
        'usage.transcriptionSecondsUsed': FieldValue.increment(Math.round(result.duration || 0)),
        updatedAt: now,
      });
    }

    return NextResponse.json({ project: { id: ref.id, ...project } });
  } catch (e: any) {
    console.error('[transcribe] error:', e?.message, e?.cause || '');
    return NextResponse.json({ error: e?.message || 'Transcription failed' }, { status: 500 });
  }
}
