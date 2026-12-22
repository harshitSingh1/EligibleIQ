/**
 * EligibleIQ — Passwordless Email OTP Send API Route (Prompt 20)
 * POST /api/v1/auth/otp/send
 */

import { NextRequest, NextResponse } from 'next/server';
import { AUTH_COOKIE_NAMES, requestEmailOtpServer } from '@/lib/auth/supabase-auth-server';
import { resolveTrustedRequestOrigin } from '@/lib/auth/callback-security';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      email?: string;
      returnTo?: string;
    };

    const forwardedFor = req.headers.get('x-forwarded-for');
    const ipKey = forwardedFor?.split(',')[0]?.trim() || 'local';
    const appOrigin = resolveTrustedRequestOrigin({
      nextUrlOrigin: req.nextUrl.origin,
      forwardedProto: req.headers.get('x-forwarded-proto'),
      forwardedHost: req.headers.get('x-forwarded-host'),
      hostHeader: req.headers.get('host'),
    });

    const result = await requestEmailOtpServer({
      email: typeof body.email === 'string' ? body.email : '',
      ipKey,
      appOrigin,
      returnTo: typeof body.returnTo === 'string' ? body.returnTo : undefined,
    });

    const response = NextResponse.json(
      {
        success: result.success,
        code: result.code,
        message: result.message,
        maskedEmail: result.maskedEmail,
        expiresInSeconds: result.expiresInSeconds,
        resendCooldownSeconds: result.resendCooldownSeconds,
        readinessStatus: result.readinessStatus,
        confirmationRedirectUrl: result.confirmationRedirectUrl,
      },
      {
        status: result.status,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
    if (result.success && result.emailVerifier) {
      response.cookies.set(AUTH_COOKIE_NAMES.emailPkceVerifier, result.emailVerifier, {
        httpOnly: true, secure: req.nextUrl.protocol === 'https:' || process.env.NODE_ENV === 'production',
        sameSite: 'lax', path: '/auth/callback', maxAge: 3600,
      });
    }
    return response;
  } catch {
    return NextResponse.json(
      {
        success: false,
        code: 'AUTH_INTERNAL_ERROR',
        message: 'Email sign-in is temporarily unavailable. Please try again later.',
      },
      {
        status: 500,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  }
}
