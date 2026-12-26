import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/session';
import { transcribe } from '@/lib/stt';
import { parseLanguageTag, languageTag } from '@/lib/languages';
import { wordsToSegs } from '@/lib/segments';
import { isOwnStorageUrl } from '@/lib/storageUrl';
import { adminDb } from '@/lib/firebaseAdmin';
import { COLLECTIONS } from '@/lib/collections';
import { PLANS } from '@/types';
import { FieldValue } from 'firebase-admin/firestore';

export const runtime = 'nodejs';
export const maxDuration = 300;
const MAX_BYTES = 25 * 1024 * 1024;

/**
 * Fallback for a small file whose audio the browser could not decode (unusual
 * codecs): the server sends the media file itself to the engine. Returns the
 * captions only; the caller creates the project, exactly as in the normal path.
 */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const { videoUrl, language, keyterms } = await req.json();
    if (!isOwnStorageUrl(videoUrl, user.uid)) return NextResponse.json({ error: 'Invalid video URL' }, { status: 400 });
    const plan = PLANS.find((p) => p.id === user.plan) || PLANS[0];
    if ((user.usage?.transcriptionSecondsUsed || 0) / 60 >= plan.limits.transcriptionMinutes) {
      return NextResponse.json({ error: 'You have used all the transcription minutes in your plan. Please upgrade.' }, { status: 402 });
    }
    const media = await fetch(videoUrl);
    if (!media.ok) return NextResponse.json({ error: `Could not read the video (HTTP ${media.status})` }, { status: 502 });
    const audio = Buffer.from(await media.arrayBuffer());
    if (audio.length > MAX_BYTES) return NextResponse.json({ error: 'File is over 25 MB. Convert it to a normal MP4 (H.264 + AAC) and try again.' }, { status: 413 });

    const { code, script } = parseLanguageTag(language);
    const r = await transcribe({
      audio, filename: 'video.mp4', mime: media.headers.get('content-type') || 'video/mp4', language: code, script,
      keyterms: Array.isArray(keyterms) ? keyterms.map(String).slice(0, 50) : [], speech: [],
    });
    if (!r.words.length) return NextResponse.json({ error: 'No words were recognised.' }, { status: 422 });
    const duration = r.words[r.words.length - 1].end;
    await adminDb.collection(COLLECTIONS.users).doc(user.uid).update({
      'usage.transcriptionSecondsUsed': FieldValue.increment(Math.round(duration)), updatedAt: Date.now(),
    }).catch(() => {});
    return NextResponse.json({ segments: wordsToSegs(r.words), language: languageTag(r.language, script), duration, engine: r.engine });
  } catch (e: any) {
    console.error('[transcribe]', e?.message);
    return NextResponse.json({ error: e?.message || 'Transcription failed' }, { status: 502 });
  }
}
