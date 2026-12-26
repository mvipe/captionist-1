import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/session';
import { adminDb } from '@/lib/firebaseAdmin';
import { COLLECTIONS } from '@/lib/collections';
import { isOwnStorageUrl } from '@/lib/storageUrl';
import { cleanSegments, packEditor } from '@/lib/projectDoc';
import { FieldValue } from 'firebase-admin/firestore';

export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // Only what the cards show. This used to download every caption of all 50 projects.
  const snap = await adminDb.collection(COLLECTIONS.projects).where('uid', '==', user.uid).orderBy('createdAt', 'desc').limit(60)
    .select('uid', 'title', 'videoUrl', 'thumbnailUrl', 'language', 'status', 'durationSeconds', 'media', 'createdAt', 'updatedAt').get();
  return NextResponse.json({ projects: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
}

export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const b = await req.json();
    if (!isOwnStorageUrl(b.videoUrl, user.uid)) return NextResponse.json({ error: 'Invalid video URL' }, { status: 400 });
    if (b.thumbnailUrl && !isOwnStorageUrl(b.thumbnailUrl, user.uid)) return NextResponse.json({ error: 'Invalid thumbnail URL' }, { status: 400 });
    const now = Date.now();
    const bytes = Math.max(0, Math.min(2e9, Number(b.sizeBytes) || 0));
    const project = {
      uid: user.uid, title: String(b.title || 'Untitled').slice(0, 200), videoUrl: b.videoUrl, language: String(b.language || 'unknown').slice(0, 24),
      status: 'ready' as const, media: b.media === 'audio' ? 'audio' : 'video', sizeBytes: bytes,
      durationSeconds: Number(b.durationSeconds) || 0, createdAt: now, updatedAt: now,
      ...(b.thumbnailUrl ? { thumbnailUrl: b.thumbnailUrl } : {}),
      ...packEditor({ segments: cleanSegments(b.segments), style: b.style, wordStyles: b.wordStyles }),
    };
    const ref = await adminDb.collection(COLLECTIONS.projects).add(project);
    // The storage meter never moved because nothing ever updated it.
    if (bytes) await adminDb.collection(COLLECTIONS.users).doc(user.uid).update({ 'usage.storageBytes': FieldValue.increment(bytes) }).catch(() => {});
    return NextResponse.json({ project: { id: ref.id, title: project.title } });
  } catch (e: any) {
    console.error('[projects POST]', e?.message);
    return NextResponse.json({ error: e?.message || 'Could not create the project' }, { status: e?.status || 500 });
  }
}
