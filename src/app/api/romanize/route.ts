import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/session';
import { romanizeLinesVia } from '@/lib/textModel';

export const runtime = 'nodejs';
export const maxDuration = 60;

/** Billing and key problems are for the site owner, not for customers. */
const ownerOnly = (role: string | undefined, why?: string) => (role === 'admin' || process.env.NODE_ENV !== 'production' ? why : undefined);

/** { lines } → { roman, via, why }, one result per line, same order. */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const { lines } = await req.json();
    if (!Array.isArray(lines) || !lines.length) return NextResponse.json({ error: 'lines[] required' }, { status: 400 });
    if (lines.length > 6000) return NextResponse.json({ error: 'Too many lines' }, { status: 413 });
    const r = await romanizeLinesVia(lines.map((l) => String(l ?? '').slice(0, 600)));
    return NextResponse.json({ roman: r.lines, via: r.via, why: ownerOnly(user.role, r.why) });
  } catch (e: any) {
    console.error('[romanize]', e?.message);
    return NextResponse.json({ error: `Could not convert to Roman script. ${ownerOnly(user.role, e?.message) || 'Please try again.'}` }, { status: 502 });
  }
}
