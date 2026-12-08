/**
 * EligibleIQ — Passwordless Email OTP Send API Route (Prompt 20)
 * POST /api/v1/auth/otp/send
 */

import { NextRequest, NextResponse } from 'next/server';
import { requestEmailOtpServer } from '@/lib/auth/supabase-auth-server';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      email?: string;
      returnTo?: string;
    };

    const forwardedFor = req.headers.get('x-forwarded-for');
    const ipKey = forwardedFor?.split(',')[0]?.trim() || 'local';
    const appOrigin = process.env.APP_URL || req.nextUrl.origin;

    const result = await requestEmailOtpServer({
      email: typeof body.email === 'string' ? body.email : '',
      ipKey,
      appOrigin,
      returnTo: typeof body.returnTo === 'string' ? body.returnTo : undefined,
    });

    return NextResponse.json(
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
      { status: result.status }
    );
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        code: 'AUTH_INTERNAL_ERROR',
        message:
          error instanceof Error
            ? error.message
            : 'Unable to process verification code request.',
      },
      { status: 500 }
    );
  }
}
