import { NextResponse } from 'next/server';

/**
 * Legacy arbitrary outbound URL probing is disabled until a server-owned source
 * allowlist, DNS/address validation with pinned connections, redirect checks,
 * and authenticated authorization are available.
 */
export async function POST() {
  return NextResponse.json({
    ok: false,
    httpStatus: null,
    summary: 'Live URL probing is temporarily disabled pending secure source verification.',
    error: 'Live URL probing is temporarily disabled pending secure source verification.',
  }, { status: 503 });
}
