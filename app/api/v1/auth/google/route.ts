/**
 * EligibleIQ — Google OAuth Initiation API Route (Prompt 20)
 * POST & GET /api/v1/auth/google
 */

import { NextRequest, NextResponse } from 'next/server';
import { initiateGoogleOAuthServer } from '@/lib/auth/supabase-auth-server';
import { resolveTrustedRequestOrigin } from '@/lib/auth/callback-security';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      returnTo?: string;
      popup?: boolean;
    };

    const appOrigin = resolveTrustedRequestOrigin({
      nextUrlOrigin: req.nextUrl.origin,
      forwardedProto: req.headers.get('x-forwarded-proto'),
      forwardedHost: req.headers.get('x-forwarded-host'),
      hostHeader: req.headers.get('host'),
    });

    const result = await initiateGoogleOAuthServer({
      returnTo: body.returnTo || '/',
      appOrigin,
      popup: body.popup === true,
    });

    const response = NextResponse.json(
      {
        success: result.success,
        code: result.code,
        message: result.message,
        authorizationUrl: result.authorizationUrl,
        state: result.state,
        sanitizedReturnTo: result.sanitizedReturnTo,
      },
      {
        status: result.status,
        headers: {
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
        },
      }
    );

    if (result.setCookieHeaders) {
      for (const cookieHeader of result.setCookieHeaders) {
        response.headers.append('Set-Cookie', cookieHeader);
      }
    }

    return response;
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        code: 'AUTH_INTERNAL_ERROR',
        message:
          error instanceof Error
            ? error.message
            : 'Unable to initiate Google sign-in.',
      },
      {
        status: 500,
        headers: {
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
        },
      }
    );
  }
}

export async function GET(req: NextRequest) {
  const returnTo = req.nextUrl.searchParams.get('next') || '/';
  const popup = req.nextUrl.searchParams.get('popup') === '1';
  const appOrigin = resolveTrustedRequestOrigin({
    nextUrlOrigin: req.nextUrl.origin,
    forwardedProto: req.headers.get('x-forwarded-proto'),
    forwardedHost: req.headers.get('x-forwarded-host'),
    hostHeader: req.headers.get('host'),
  });

  const result = await initiateGoogleOAuthServer({
    returnTo,
    appOrigin,
    popup,
  });

  if (!result.success || !result.authorizationUrl) {
    return NextResponse.json(
      {
        success: false,
        code: result.code,
        message: result.message,
      },
      {
        status: result.status,
        headers: {
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
        },
      }
    );
  }

  const response = NextResponse.redirect(result.authorizationUrl);
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  if (result.setCookieHeaders) {
    for (const cookieHeader of result.setCookieHeaders) {
      response.headers.append('Set-Cookie', cookieHeader);
    }
  }
  return response;
}
