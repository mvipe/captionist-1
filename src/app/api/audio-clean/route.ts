import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/session';
import { adminDb } from '@/lib/firebaseAdmin';
import { COLLECTIONS } from '@/lib/collections';
import { PLANS } from '@/types';
import { FieldValue } from 'firebase-admin/firestore';

/** Uses one audio-clean credit per project. Cleaning the same project again is
 *  free. The work itself happens in the browser. */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { projectId } = await req.json().catch(() => ({} as any));
  if (!projectId) return NextResponse.json({ error: 'projectId is required' }, { status: 400 });
  const limit = (PLANS.find((p) => p.id === user.plan) || PLANS[0]).limits.audioCleans;
  const uRef = adminDb.collection(COLLECTIONS.users).doc(user.uid), pRef = adminDb.collection(COLLECTIONS.projects).doc(String(projectId));
  const out = await adminDb.runTransaction(async (tx) => {
    const [u, p] = await Promise.all([tx.get(uRef), tx.get(pRef)]);
    if (p.data()?.uid !== user.uid) return { status: 404, error: 'Not found' };
    const used = u.data()?.usage?.audioCleansUsed || 0;
    if (p.data()?.audioCleaned) return { status: 200, used };
    if (used >= limit) return { status: 402, error: 'You have used all the audio cleans in your plan. Please upgrade.' };
    tx.update(uRef, { 'usage.audioCleansUsed': FieldValue.increment(1) });
    tx.update(pRef, { audioCleaned: true });
    return { status: 200, used: used + 1 };
  });
  return NextResponse.json(out.error ? { error: out.error } : { used: out.used, limit }, { status: out.status });
}
