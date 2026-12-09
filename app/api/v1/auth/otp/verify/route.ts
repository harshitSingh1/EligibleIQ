/**
 * MaukaLoop — Passwordless Email OTP Verify API Route (Prompt 20)
 * POST /api/v1/auth/otp/verify
 */

import { NextRequest, NextResponse } from 'next/server';
import { verifyEmailOtpServer } from '@/lib/auth/supabase-auth-server';
import { NO_STORE_AUTH_HEADERS } from '@/lib/auth/callback-security';

function sanitizeClientSession(
  session: Awaited<ReturnType<typeof verifyEmailOtpServer>>['session']
) {
  if (!session) return undefined;
  return {
    sessionId: session.sessionId,
    supabaseUserId: session.supabaseUserId,
    firebaseUid: session.firebaseUid,
    email: session.email,
    emailVerified: session.emailVerified,
    displayName: session.displayName,
    authMethod: session.authMethod,
    authProvider: session.authProvider,
    primaryRole: session.primaryRole,
    isNewProfile: session.isNewProfile,
    expiresInSeconds: session.expiresInSeconds,
  };
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      email?: string;
      token?: string;
      code?: string;
    };

    const forwardedFor = req.headers.get('x-forwarded-for');
    const ipKey = forwardedFor?.split(',')[0]?.trim() || 'local';

    const result = await verifyEmailOtpServer({
      email: typeof body.email === 'string' ? body.email : '',
      token:
        typeof body.token === 'string'
          ? body.token
          : typeof body.code === 'string'
            ? body.code
            : '',
      ipKey,
    });

    const response = NextResponse.json(
      {
        success: result.success,
        code: result.code,
        message: result.message,
        session: sanitizeClientSession(result.session),
      },
      {
        status: result.status,
        headers: { ...NO_STORE_AUTH_HEADERS },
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
            : 'Unable to verify code right now.',
      },
      {
        status: 500,
        headers: { ...NO_STORE_AUTH_HEADERS },
      }
    );
  }
}
