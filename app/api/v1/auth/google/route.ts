/**
 * EligibleIQ — Google OAuth Initiation API Route (Prompt 20)
 * POST & GET /api/v1/auth/google
 */

import { NextRequest, NextResponse } from 'next/server';
import { initiateGoogleOAuthServer } from '@/lib/auth/supabase-auth-server';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      returnTo?: string;
    };

    const appOrigin = process.env.APP_URL || req.nextUrl.origin;

    const result = await initiateGoogleOAuthServer({
      returnTo: body.returnTo || '/',
      appOrigin,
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
      { status: result.status }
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
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  const returnTo = req.nextUrl.searchParams.get('next') || '/';
  const appOrigin = process.env.APP_URL || req.nextUrl.origin;

  const result = await initiateGoogleOAuthServer({
    returnTo,
    appOrigin,
  });

  if (!result.success || !result.authorizationUrl) {
    return NextResponse.json(
      {
        success: false,
        code: result.code,
        message: result.message,
      },
      { status: result.status }
    );
  }

  const response = NextResponse.redirect(result.authorizationUrl);
  if (result.setCookieHeaders) {
    for (const cookieHeader of result.setCookieHeaders) {
      response.headers.append('Set-Cookie', cookieHeader);
    }
  }
  return response;
}
