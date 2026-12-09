/**
 * EligibleIQ — Server Session Inspection, Refresh & Logout API Route
 * GET /api/v1/auth/session     -> Inspect current session (with transparent cookie refresh if access token expired)
 * POST /api/v1/auth/session    -> Refresh access token using HttpOnly refresh cookie (CSRF-protected)
 * DELETE /api/v1/auth/session  -> Revoke session & clear auth cookies on logout (CSRF-protected)
 */

import { NextRequest, NextResponse } from 'next/server';
import {
  AUTH_COOKIE_NAMES,
  inspectServerSession,
  refreshServerSession,
  revokeServerSession,
} from '@/lib/auth/supabase-auth-server';
import {
  NO_STORE_AUTH_HEADERS,
  resolveTrustedRequestOrigin,
  validateAuthMutationCsrf,
} from '@/lib/auth/callback-security';

const FORBIDDEN_URL_CREDENTIAL_PARAMS = [
  'access_token',
  'accessToken',
  'refresh_token',
  'refreshToken',
  'id_token',
  'idToken',
  'token',
];

function hasForbiddenUrlCredentials(req: NextRequest): boolean {
  const sp = req.nextUrl.searchParams;
  return FORBIDDEN_URL_CREDENTIAL_PARAMS.some((key) => sp.has(key));
}

function extractAccessToken(req: NextRequest): string | null {
  const authHeader = req.headers.get('authorization');
  if (authHeader?.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  return req.cookies.get(AUTH_COOKIE_NAMES.accessToken)?.value || null;
}

function checkMutationCsrf(req: NextRequest): NextResponse | null {
  const expectedOrigin = resolveTrustedRequestOrigin({
    nextUrlOrigin: req.nextUrl.origin,
    forwardedProto: req.headers.get('x-forwarded-proto'),
    forwardedHost: req.headers.get('x-forwarded-host'),
    hostHeader: req.headers.get('host'),
  });
  const csrf = validateAuthMutationCsrf({
    originHeader: req.headers.get('origin'),
    refererHeader: req.headers.get('referer'),
    secFetchSite: req.headers.get('sec-fetch-site'),
    expectedOrigin,
  });
  if (!csrf.valid) {
    return NextResponse.json(
      {
        success: false,
        authenticated: false,
        code: csrf.reason || 'AUTH_CSRF_BLOCKED',
        message: 'Cross-site authentication request blocked.',
        session: null,
      },
      {
        status: 403,
        headers: { ...NO_STORE_AUTH_HEADERS },
      }
    );
  }
  return null;
}

function isRefreshableInspectionCode(code: string): boolean {
  const normalized = code.toUpperCase();
  return (
    normalized === 'AUTH_UNAUTHENTICATED' ||
    normalized === 'AUTH_SESSION_EXPIRED' ||
    normalized === 'AUTH_INVALID_TOKEN' ||
    normalized === 'INVALID_ACCESS_TOKEN'
  );
}

export async function GET(req: NextRequest) {
  if (hasForbiddenUrlCredentials(req)) {
    return NextResponse.json(
      {
        authenticated: false,
        code: 'AUTH_URL_CREDENTIALS_FORBIDDEN',
        message: 'Credentials must never be transmitted in URL query parameters.',
        session: null,
      },
      {
        status: 400,
        headers: { ...NO_STORE_AUTH_HEADERS },
      }
    );
  }

  const accessToken = extractAccessToken(req);
  const sessionId =
    req.cookies.get(AUTH_COOKIE_NAMES.sessionId)?.value || null;
  const refreshTokenCookie =
    req.cookies.get(AUTH_COOKIE_NAMES.refreshToken)?.value || null;

  const inspection = await inspectServerSession({
    accessToken,
    sessionId,
  });

  if (inspection.authenticated && inspection.session) {
    return NextResponse.json(
      {
        authenticated: true,
        code: inspection.code,
        session: inspection.session,
      },
      {
        status: 200,
        headers: { ...NO_STORE_AUTH_HEADERS },
      }
    );
  }

  if (inspection.providerUnavailable) {
    return NextResponse.json(
      {
        authenticated: false,
        providerUnavailable: true,
        code: inspection.code,
        session: null,
      },
      {
        status: 503,
        headers: { ...NO_STORE_AUTH_HEADERS },
      }
    );
  }

  // Transparently restore expired/missing access token using valid HttpOnly refresh cookie
  if (refreshTokenCookie && isRefreshableInspectionCode(inspection.code)) {
    const refreshed = await refreshServerSession({
      refreshToken: refreshTokenCookie,
    });

    if (refreshed.success && refreshed.session) {
      const response = NextResponse.json(
        {
          authenticated: true,
          refreshed: true,
          code: refreshed.code,
          session: refreshed.session,
        },
        {
          status: 200,
          headers: { ...NO_STORE_AUTH_HEADERS },
        }
      );
      if (refreshed.setCookieHeaders) {
        for (const cookieHeader of refreshed.setCookieHeaders) {
          response.headers.append('Set-Cookie', cookieHeader);
        }
      }
      return response;
    }

    if (refreshed.providerUnavailable || refreshed.status === 503) {
      return NextResponse.json(
        {
          authenticated: false,
          providerUnavailable: true,
          code: refreshed.code,
          session: null,
        },
        {
          status: 503,
          headers: { ...NO_STORE_AUTH_HEADERS },
        }
      );
    }

    const expiredResponse = NextResponse.json(
      {
        authenticated: false,
        code: refreshed.code,
        session: null,
      },
      {
        status: 200,
        headers: { ...NO_STORE_AUTH_HEADERS },
      }
    );
    if (refreshed.setCookieHeaders) {
      for (const cookieHeader of refreshed.setCookieHeaders) {
        expiredResponse.headers.append('Set-Cookie', cookieHeader);
      }
    }
    return expiredResponse;
  }

  return NextResponse.json(
    {
      authenticated: false,
      code: inspection.code,
      session: null,
    },
    {
      status: 200,
      headers: { ...NO_STORE_AUTH_HEADERS },
    }
  );
}

export async function POST(req: NextRequest) {
  if (hasForbiddenUrlCredentials(req)) {
    return NextResponse.json(
      {
        success: false,
        authenticated: false,
        code: 'AUTH_URL_CREDENTIALS_FORBIDDEN',
        message: 'Credentials must never be transmitted in URL query parameters.',
        session: null,
      },
      {
        status: 400,
        headers: { ...NO_STORE_AUTH_HEADERS },
      }
    );
  }

  const csrfFailure = checkMutationCsrf(req);
  if (csrfFailure) return csrfFailure;

  // Strictly read refresh token from HttpOnly cookie (never from URL or untrusted request body)
  const refreshToken =
    req.cookies.get(AUTH_COOKIE_NAMES.refreshToken)?.value || null;

  const refreshed = await refreshServerSession({ refreshToken });
  const response = NextResponse.json(
    {
      success: refreshed.success,
      authenticated: Boolean(refreshed.success && refreshed.session),
      providerUnavailable: Boolean(refreshed.providerUnavailable),
      code: refreshed.code,
      message: refreshed.message,
      sessionId: refreshed.sessionId,
      session: refreshed.session ?? null,
    },
    {
      status: refreshed.status,
      headers: { ...NO_STORE_AUTH_HEADERS },
    }
  );

  // Never emit cookie-clearing headers when the provider is only temporarily unavailable (503)
  if (refreshed.setCookieHeaders && !refreshed.providerUnavailable) {
    for (const cookieHeader of refreshed.setCookieHeaders) {
      response.headers.append('Set-Cookie', cookieHeader);
    }
  }
  return response;
}

export async function DELETE(req: NextRequest) {
  const csrfFailure = checkMutationCsrf(req);
  if (csrfFailure) return csrfFailure;

  const accessToken = extractAccessToken(req);
  const sessionId =
    req.cookies.get(AUTH_COOKIE_NAMES.sessionId)?.value || null;

  const revoked = await revokeServerSession({
    accessToken,
    sessionId,
    refreshToken: req.cookies.get(AUTH_COOKIE_NAMES.refreshToken)?.value || null,
    reason: 'user_logout',
  });

  const response = NextResponse.json(
    {
      success: revoked.success,
      localRevoked: revoked.localRevoked,
      remoteRevoked: revoked.remoteRevoked,
      code: revoked.code,
      message: revoked.message,
    },
    {
      status: revoked.status,
      headers: { ...NO_STORE_AUTH_HEADERS },
    }
  );

  for (const cookieHeader of revoked.setCookieHeaders) {
    response.headers.append('Set-Cookie', cookieHeader);
  }
  return response;
}
