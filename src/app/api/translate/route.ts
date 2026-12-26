import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/session';
import { translateSentences } from '@/lib/textModel';
import { TRANSLATE_TARGETS } from '@/lib/languages';
import { PLANS } from '@/types';

export const runtime = 'nodejs';
export const maxDuration = 120;

/** { sentences, target } → { sentences }, same length and order. */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const plan = PLANS.find((p) => p.id === user.plan) || PLANS[0];
  if (!plan.limits.aiTranslation) return NextResponse.json({ error: 'Translation is included from the Editor plan.' }, { status: 402 });
  try {
    const { sentences, target } = await req.json();
    if (!Array.isArray(sentences) || !sentences.length || sentences.length > 2000) return NextResponse.json({ error: 'sentences[] required' }, { status: 400 });
    if (!TRANSLATE_TARGETS.includes(target)) return NextResponse.json({ error: 'Unknown language' }, { status: 400 });
    return NextResponse.json({ sentences: await translateSentences(sentences.map((s) => String(s ?? '').slice(0, 1200)), target) });
  } catch (e: any) {
    console.error('[translate]', e?.message);
    return NextResponse.json({ error: `Translation failed. ${((user.role === 'admin' || process.env.NODE_ENV !== 'production') && e?.message) || 'Please try again.'}` }, { status: 502 });
  }
}
