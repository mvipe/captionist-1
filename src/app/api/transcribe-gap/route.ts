import { NextResponse } from 'next/server';

/** Retired. Gap checks now go through /api/transcribe-chunk. Safe to delete this folder. */
export function GET() { return NextResponse.json({ error: 'Gone' }, { status: 410 }); }
export const POST = GET;
