import { NextResponse } from 'next/server';

/** Retired. It fetched any web address it was given, for anyone, without sign-in. Safe to delete this folder. */
export function GET() { return NextResponse.json({ error: 'Gone' }, { status: 410 }); }
export const POST = GET;
