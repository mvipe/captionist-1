import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/session';
import { adminDb, adminStorage } from '@/lib/firebaseAdmin';
import { COLLECTIONS } from '@/lib/collections';
import { isOwnStorageUrl } from '@/lib/storageUrl';
import { cleanSegments, packEditor, unpackProject } from '@/lib/projectDoc';
import { FieldValue } from 'firebase-admin/firestore';

type Ctx = { params: { id: string } };

async function own(req: NextRequest, id: string) {
  const user = await getSessionUser(req);
  if (!user) return { fail: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  const ref = adminDb.collection(COLLECTIONS.projects).doc(id);
  const snap = await ref.get();
  const data = snap.data();
  if (!data) return { fail: NextResponse.json({ error: 'Not found' }, { status: 404 }) };
  if (data.uid !== user.uid) return { fail: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  return { user, ref, data };
}

export async function GET(req: NextRequest, { params }: Ctx) {
  const r = await own(req, params.id);
  if (r.fail) return r.fail;
  return NextResponse.json({ project: unpackProject(params.id, r.data) });
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const r = await own(req, params.id);
  if (r.fail) return r.fail;
  try {
    const b = await req.json();
    const patch: Record<string, any> = { updatedAt: Date.now() };
    if (typeof b.title === 'string') patch.title = b.title.slice(0, 200) || 'Untitled';
    if (typeof b.language === 'string') patch.language = b.language.slice(0, 24);
    if (Array.isArray(b.segments)) {
      // style and wordStyles used to be dropped here, so all styling was lost on reload.
      Object.assign(patch, packEditor({ segments: cleanSegments(b.segments), style: b.style, wordStyles: b.wordStyles }), { transcript: FieldValue.delete() });
    }
    let oldUrl: string | null = null;
    if (b.videoUrl !== undefined) {
      if (!isOwnStorageUrl(b.videoUrl, r.user.uid)) return NextResponse.json({ error: 'Invalid video URL' }, { status: 400 });
      oldUrl = r.data.videoUrl; patch.videoUrl = b.videoUrl;
      if (Number(b.durationSeconds) > 0) patch.durationSeconds = Number(b.durationSeconds);
      if (b.media) patch.media = b.media === 'audio' ? 'audio' : 'video';
      const bytes = Math.max(0, Math.min(2e9, Number(b.sizeBytes) || 0));
      patch.sizeBytes = bytes; patch.audioCleaned = false;
      await adminDb.collection(COLLECTIONS.users).doc(r.user.uid).update({ 'usage.storageBytes': FieldValue.increment(bytes - (r.data.sizeBytes || 0)) }).catch(() => {});
    }
    await r.ref.update(patch);
    if (oldUrl && oldUrl !== patch.videoUrl) await removeFile(oldUrl, r.user.uid);
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    console.error('[project PATCH]', e?.message);
    return NextResponse.json({ error: e?.message || 'Save failed' }, { status: e?.status || 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const r = await own(req, params.id);
  if (r.fail) return r.fail;
  await r.ref.delete();
  await Promise.all([removeFile(r.data.videoUrl, r.user.uid), removeFile(r.data.thumbnailUrl, r.user.uid)]);
  if (r.data.sizeBytes) await adminDb.collection(COLLECTIONS.users).doc(r.user.uid).update({ 'usage.storageBytes': FieldValue.increment(-r.data.sizeBytes) }).catch(() => {});
  return NextResponse.json({ ok: true });
}

/** Delete one of the user's own files. Never fails the request. */
async function removeFile(url: unknown, uid: string) {
  if (!isOwnStorageUrl(url, uid)) return;
  try {
    const m = new URL(url).pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/)!;
    await adminStorage.bucket(m[1]).file(decodeURIComponent(m[2])).delete({ ignoreNotFound: true });
  } catch (e: any) { console.warn('[project] file not removed:', e?.message); }
}
