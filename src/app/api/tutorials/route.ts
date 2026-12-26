import { NextResponse } from 'next/server';

// Without this the list is fixed when the site is built, and lessons added later never show.
export const dynamic = 'force-dynamic';

/** Lessons come from Admin → Content. One without a video is not listed. */
export async function GET() {
  try {
    const { adminDb } = await import('@/lib/firebaseAdmin');
    const { COLLECTIONS } = await import('@/lib/collections');
    const snap = await adminDb.collection(COLLECTIONS.tutorials).orderBy('order').get();
    const all = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
    return NextResponse.json({ tutorials: all.filter((t) => t.videoUrl) });
  } catch {
    return NextResponse.json({ tutorials: [] });
  }
}
