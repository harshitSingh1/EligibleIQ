/**
 * MaukaLoop — Server Session Inspection, Refresh & Logout API Route (Prompt 20)
 * GET /api/v1/auth/session     -> Inspect current authenticated session
 * POST /api/v1/auth/session    -> Refresh access token using refresh token
 * DELETE /api/v1/auth/session  -> Revoke session & clear cookies on logout
 */

import { NextRequest, NextResponse } from 'next/server';
import {
  AUTH_COOKIE_NAMES,
  inspectServerSession,
  refreshServerSession,
  revokeServerSession,
} from '@/lib/auth/supabase-auth-server';

function extractAccessToken(req: NextRequest): string | null {
  const authHeader = req.headers.get('authorization');
  if (authHeader?.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  return req.cookies.get(AUTH_COOKIE_NAMES.accessToken)?.value || null;
}

export async function GET(req: NextRequest) {
  const accessToken = extractAccessToken(req);
  const sessionId =
    req.cookies.get(AUTH_COOKIE_NAMES.sessionId)?.value || null;

  const inspection = await inspectServerSession({
    accessToken,
    sessionId,
  });

  if (!inspection.authenticated || !inspection.session) {
    return NextResponse.json(
      {
        authenticated: false,
        code: inspection.code,
        session: null,
      },
      { status: 200 }
    );
  }

  return NextResponse.json(
    {
      authenticated: true,
      code: inspection.code,
      session: inspection.session,
    },
    { status: 200 }
  );
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    refreshToken?: string;
  };
  const refreshToken =
    body.refreshToken ||
    req.cookies.get(AUTH_COOKIE_NAMES.refreshToken)?.value ||
    null;

  const refreshed = await refreshServerSession({ refreshToken });
  const response = NextResponse.json(
    {
      success: refreshed.success,
      code: refreshed.code,
      message: refreshed.message,
      sessionId: refreshed.sessionId,
    },
    { status: refreshed.status }
  );

  if (refreshed.setCookieHeaders) {
    for (const cookieHeader of refreshed.setCookieHeaders) {
      response.headers.append('Set-Cookie', cookieHeader);
    }
  }
  return response;
}

export async function DELETE(req: NextRequest) {
  const accessToken = extractAccessToken(req);
  const sessionId =
    req.cookies.get(AUTH_COOKIE_NAMES.sessionId)?.value || null;

  const revoked = await revokeServerSession({
    accessToken,
    sessionId,
    reason: 'user_logout',
  });

  const response = NextResponse.json(
    {
      success: revoked.success,
      code: revoked.code,
      message: 'Signed out cleanly.',
    },
    { status: revoked.status }
  );

  for (const cookieHeader of revoked.setCookieHeaders) {
    response.headers.append('Set-Cookie', cookieHeader);
  }
  return response;
}
