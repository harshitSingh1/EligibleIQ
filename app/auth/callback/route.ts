/**
 * EligibleIQ — Unified SSR/PKCE Authentication Callback Route (Prompt 20 & Prompt 36)
 * GET /auth/callback
 *
 * Handles:
 * 1. Email Confirmation / Magic Link SSR TokenHash (`?token_hash=...&type=email|signup|magiclink`)
 * 2. Email Confirmation / Magic Link PKCE Code Exchange (`?code=...`)
 * 3. Direct Email Token + Email Verification (`?token=...&email=...`)
 * 4. Google OAuth PKCE Code Exchange (`?code=...&state=...`)
 * 5. Repeated link clicks (active session recognition vs expired/used link notification)
 *
 * Runtime Callback URLs:
 * - https://ais-pre-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app/auth/callback
 * - https://ais-dev-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app/auth/callback
 * - http://localhost:3000/auth/callback
 * - http://127.0.0.1:3000/auth/callback
 */

import { NextRequest, NextResponse } from 'next/server';
import {
  AUTH_COOKIE_NAMES,
  handleSupabaseAuthCallbackServer,
  resolveCanonicalAuthAppOrigin,
} from '@/lib/auth/supabase-auth-server';

export async function GET(req: NextRequest) {
  const searchParams = req.nextUrl.searchParams;
  const code = searchParams.get('code');
  const tokenHash =
    searchParams.get('token_hash') || searchParams.get('tokenHash');
  const token = searchParams.get('token');
  const email = searchParams.get('email');
  const type = searchParams.get('type');
  const state = searchParams.get('state');
  const providerError = searchParams.get('error');
  const providerErrorCode = searchParams.get('error_code');
  const providerErrorDescription = searchParams.get('error_description');
  const nextParam =
    searchParams.get('next') ||
    searchParams.get('redirect_to') ||
    req.cookies.get(AUTH_COOKIE_NAMES.oauthReturnTo)?.value ||
    '/';
  const expectedStateCookie =
    req.cookies.get(AUTH_COOKIE_NAMES.oauthState)?.value || null;
  const existingAccessTokenCookie =
    req.cookies.get(AUTH_COOKIE_NAMES.accessToken)?.value || null;
  const existingSessionIdCookie =
    req.cookies.get(AUTH_COOKIE_NAMES.sessionId)?.value || null;
  const isPopup = searchParams.get('popup') === '1';

  const forwardedFor = req.headers.get('x-forwarded-for');
  const ipKey = forwardedFor?.split(',')[0]?.trim() || 'local';

  const result = await handleSupabaseAuthCallbackServer({
    code,
    tokenHash,
    token,
    email,
    type,
    state,
    expectedStateCookie,
    existingAccessTokenCookie,
    existingSessionIdCookie,
    providerError,
    providerErrorCode,
    providerErrorDescription,
    returnTo: nextParam,
    ipKey,
  });

  // If opened inside an OAuth popup window (AI Studio iframe environment), send postMessage and close
  if (isPopup) {
    const html = `<!DOCTYPE html>
<html lang="en">
  <head><meta charset="utf-8" /><title>EligibleIQ Authentication</title></head>
  <body style="font-family: system-ui, sans-serif; background: #0B1020; color: #F8FAFC; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0;">
    <script>
      (function() {
        var payload = ${JSON.stringify({
          type: result.success ? 'OAUTH_AUTH_SUCCESS' : 'OAUTH_AUTH_ERROR',
          code: result.code,
          message: result.message,
          redirectTo: result.redirectTo,
          session: result.session ?? null,
        })};
        if (window.opener) {
          window.opener.postMessage(payload, '*');
          window.close();
        } else {
          window.location.replace(payload.redirectTo || '/');
        }
      })();
    </script>
    <p>${result.success ? 'Verification complete. Closing window...' : 'Returning to EligibleIQ...'}</p>
  </body>
</html>`;

    const response = new NextResponse(html, {
      status: result.success ? 200 : result.status,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
    if (result.setCookieHeaders) {
      for (const cookieHeader of result.setCookieHeaders) {
        response.headers.append('Set-Cookie', cookieHeader);
      }
    }
    return response;
  }

  // Standard full-page redirect back to validated destination on canonical origin (never Supabase dashboard)
  const canonicalOrigin = resolveCanonicalAuthAppOrigin(req.nextUrl.origin);
  const targetUrl = new URL(result.redirectTo || '/', canonicalOrigin);

  if (result.success) {
    targetUrl.searchParams.set('auth_status', 'verified');
    targetUrl.searchParams.set('auth_code', result.code);
  } else {
    const isExpiredOrUsed =
      result.code === 'AUTH_EMAIL_LINK_EXPIRED' ||
      result.code === 'AUTH_EMAIL_LINK_ALREADY_USED' ||
      result.code === 'AUTH_OTP_EXPIRED';
    targetUrl.searchParams.set(
      'auth_status',
      isExpiredOrUsed ? 'expired' : 'error'
    );
    targetUrl.searchParams.set('auth_error', result.code);
    if (email) {
      targetUrl.searchParams.set('auth_email', email);
    }
  }

  const response = NextResponse.redirect(targetUrl);
  if (result.setCookieHeaders) {
    for (const cookieHeader of result.setCookieHeaders) {
      response.headers.append('Set-Cookie', cookieHeader);
    }
  }
  return response;
}

