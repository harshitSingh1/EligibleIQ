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
 * - https://eligible-iq.vercel.app/auth/callback
 * - http://localhost:3000/auth/callback
 * - http://127.0.0.1:3000/auth/callback
 */

import { NextRequest, NextResponse } from 'next/server';
import {
  AUTH_COOKIE_NAMES,
  handleSupabaseAuthCallbackServer,
  validateSafeRedirectDestination,
} from '@/lib/auth/supabase-auth-server';
import {
  buildClearOAuthTransientCookieHeaders,
  buildPopupCallbackResponseData,
  resolveTrustedRequestOrigin,
  sanitizeCallbackCode,
} from '@/lib/auth/callback-security';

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
  const emailVerifier = !state && searchParams.get('code') ? req.cookies.get(AUTH_COOKIE_NAMES.emailPkceVerifier)?.value : null;
  const expectedStateCookie = emailVerifier ? null :
    req.cookies.get(AUTH_COOKIE_NAMES.oauthState)?.value || null;
  const pkceCodeVerifier =
    emailVerifier || req.cookies.get(AUTH_COOKIE_NAMES.oauthPkceVerifier)?.value || null;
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
    pkceCodeVerifier,
    requireOAuthStateForGoogle: true,
    existingAccessTokenCookie,
    existingSessionIdCookie,
    providerError,
    providerErrorCode,
    providerErrorDescription,
    returnTo: nextParam,
    ipKey,
  });

  const canonicalOrigin = new URL(
    resolveTrustedRequestOrigin({
      nextUrlOrigin: req.nextUrl.origin,
      forwardedProto: req.headers.get('x-forwarded-proto'),
      forwardedHost: req.headers.get('x-forwarded-host'),
      hostHeader: req.headers.get('host'),
    })
  ).origin;

  // Verify a real session was established (or verified as already active) before signaling success
  const hasEstablishedSession = Boolean(
    result.success &&
      result.session?.sessionId &&
      (result.code === 'AUTH_ALREADY_VERIFIED' ||
        (result.setCookieHeaders && result.setCookieHeaders.length > 0))
  );
  const effectiveCode = hasEstablishedSession
    ? sanitizeCallbackCode(result.code, 'AUTH_VERIFIED')
    : sanitizeCallbackCode(
        result.success ? 'AUTH_SESSION_NOT_ESTABLISHED' : result.code,
        'AUTH_CALLBACK_ERROR'
      );

  const safePath = validateSafeRedirectDestination(
    result.redirectTo,
    '/'
  ).sanitizedPath;
  const targetUrl = new URL(safePath, canonicalOrigin);
  // Defensive origin check even after validation
  const safeTargetUrl =
    targetUrl.origin === canonicalOrigin
      ? targetUrl
      : new URL('/', canonicalOrigin);

  const clearTransientCookies = emailVerifier
    ? [`${AUTH_COOKIE_NAMES.emailPkceVerifier}=; HttpOnly; Secure; SameSite=Lax; Path=/auth/callback; Max-Age=0`]
    : buildClearOAuthTransientCookieHeaders();

  // Popup completion flow: sends only a completion signal to the exact trusted opener origin
  // (never tokens, session IDs, or private user fields) while HttpOnly cookies hold the session.
  if (isPopup) {
    const popupDoc = buildPopupCallbackResponseData({
      success: hasEstablishedSession,
      code: effectiveCode,
      canonicalOrigin,
      safePath: `${safeTargetUrl.pathname}${safeTargetUrl.search}`,
    });

    const response = new NextResponse(popupDoc.html, {
      status: hasEstablishedSession ? 200 : result.status || 400,
      headers: popupDoc.headers,
    });
    for (const cookieHeader of clearTransientCookies) {
      response.headers.append('Set-Cookie', cookieHeader);
    }
    if (hasEstablishedSession && result.setCookieHeaders) {
      for (const cookieHeader of result.setCookieHeaders) {
        response.headers.append('Set-Cookie', cookieHeader);
      }
    }
    return response;
  }

  // Standard full-page redirect back to validated destination on canonical origin (never Supabase dashboard)
  if (hasEstablishedSession) {
    if (result.session?.isNewProfile && safeTargetUrl.pathname === '/') {
      safeTargetUrl.searchParams.set('tab','passport');
    }
    safeTargetUrl.searchParams.set('auth_status', 'verified');
    safeTargetUrl.searchParams.set('auth_code', effectiveCode);
  } else {
    const isExpiredOrUsed =
      effectiveCode === 'AUTH_EMAIL_LINK_EXPIRED' ||
      effectiveCode === 'AUTH_EMAIL_LINK_ALREADY_USED' ||
      effectiveCode === 'AUTH_OTP_EXPIRED';
    safeTargetUrl.searchParams.set(
      'auth_status',
      isExpiredOrUsed ? 'expired' : 'error'
    );
    safeTargetUrl.searchParams.set('auth_error', effectiveCode);
  }

  const response = NextResponse.redirect(safeTargetUrl);
  response.headers.set(
    'Cache-Control',
    'no-store, no-cache, must-revalidate, private'
  );
  response.headers.set('Pragma', 'no-cache');
  response.headers.set('Referrer-Policy', 'no-referrer');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  for (const cookieHeader of clearTransientCookies) {
    response.headers.append('Set-Cookie', cookieHeader);
  }
  if (hasEstablishedSession && result.setCookieHeaders) {
    for (const cookieHeader of result.setCookieHeaders) {
      response.headers.append('Set-Cookie', cookieHeader);
    }
  }
  return response;
}

