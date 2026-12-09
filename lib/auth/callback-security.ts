/**
 * EligibleIQ — OAuth Callback Security Helpers
 *
 * Centralizes:
 * - RFC 7636 PKCE verifier/challenge generation (S256)
 * - Safe inline JSON serialization for popup callback HTML (blocks </script> / XSS / U+2028/U+2029)
 * - Cryptographic CSP nonce & no-store / no-referrer headers for callback responses
 * - Transient OAuth cookie clearing headers
 * - Proxy-aware trusted application origin resolution (without assuming any custom domain)
 */

import crypto from 'crypto';
import {
  AUTH_COOKIE_NAMES,
  isAllowedRuntimeOrigin,
  resolveCanonicalAuthAppOrigin,
} from './supabase-auth-server';

const SAFE_CODE_REGEX = /^[A-Z0-9_]{2,64}$/;

export function sanitizeCallbackCode(
  code: string | null | undefined,
  fallback: string
): string {
  if (!code || typeof code !== 'string') return fallback;
  const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
  if (SAFE_CODE_REGEX.test(normalized)) {
    return normalized;
  }
  return fallback;
}

/**
 * Generates an RFC 7636 compliant PKCE S256 verifier and challenge pair.
 */
export function generatePkcePair(): {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
} {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto
    .createHash('sha256')
    .update(codeVerifier)
    .digest('base64url');
  return {
    codeVerifier,
    codeChallenge,
    codeChallengeMethod: 'S256',
  };
}

/**
 * Escapes characters that can break out of an inline `<script>` tag or JavaScript string literal.
 */
export function serializeSafeInlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\//g, '\\u002f')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function generateCspNonce(): string {
  return crypto.randomBytes(16).toString('base64');
}

/**
 * Returns `Set-Cookie` headers that immediately expire all transient OAuth handshake cookies.
 */
export function buildClearOAuthTransientCookieHeaders(): string[] {
  return [
    `${AUTH_COOKIE_NAMES.oauthState}=; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=0`,
    `${AUTH_COOKIE_NAMES.oauthReturnTo}=; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=0`,
    `${AUTH_COOKIE_NAMES.oauthPkceVerifier}=; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=0`,
  ];
}

/**
 * Resolves the trusted runtime application origin for Next.js auth routes.
 * Respects reverse-proxy headers (`x-forwarded-proto` + `x-forwarded-host`) ONLY when the
 * resulting origin is explicitly allowed, and prefers the actual configured `APP_URL` /
 * `NEXT_PUBLIC_APP_URL` over internal loopback container origins.
 */
export function resolveTrustedRequestOrigin(params: {
  nextUrlOrigin?: string | null;
  forwardedProto?: string | null;
  forwardedHost?: string | null;
  hostHeader?: string | null;
  customEnv?: Record<string, string | undefined>;
}): string {
  const env = params.customEnv ?? (typeof process !== 'undefined' ? process.env : {});

  // 1. Check proxy-forwarded origin ONLY if it parses cleanly and matches the allowlist
  const rawHost =
    (params.forwardedHost || params.hostHeader || '').split(',')[0]?.trim() || '';
  const rawProto =
    (params.forwardedProto || '').split(',')[0]?.trim().toLowerCase() || '';

  if (
    rawHost &&
    !/[\s/@\\<>'"]/.test(rawHost) &&
    (rawProto === 'https' ||
      (rawProto === 'http' &&
        (rawHost === 'localhost:3000' || rawHost === '127.0.0.1:3000')))
  ) {
    const candidate = `${rawProto}://${rawHost}`;
    if (isAllowedRuntimeOrigin(candidate, env)) {
      return candidate;
    }
  }

  // 2. Non-loopback allowed HTTPS origin from nextUrl
  const cleanedNextOrigin = (params.nextUrlOrigin || '').trim().replace(/\/+$/, '');
  if (
    cleanedNextOrigin.startsWith('https://') &&
    isAllowedRuntimeOrigin(cleanedNextOrigin, env)
  ) {
    return cleanedNextOrigin;
  }

  // 3. Configured application origin (`APP_URL` / `NEXT_PUBLIC_APP_URL`) when set & allowed
  for (const configured of [env.APP_URL, env.NEXT_PUBLIC_APP_URL]) {
    if (!configured) continue;
    const cleaned = configured.trim().replace(/\/+$/, '');
    if (isAllowedRuntimeOrigin(cleaned, env)) {
      return cleaned;
    }
  }

  // 4. Local loopback origin if allowed (e.g. local dev without APP_URL)
  if (cleanedNextOrigin && isAllowedRuntimeOrigin(cleanedNextOrigin, env)) {
    return cleanedNextOrigin;
  }

  // 5. Canonical fallback
  return resolveCanonicalAuthAppOrigin(null, env);
}

/**
 * Builds the hardened popup callback HTML document and response headers.
 * Never embeds tokens, session IDs, emails, or private user fields in HTML or postMessage.
 */
export function buildPopupCallbackResponseData(params: {
  success: boolean;
  code: string;
  canonicalOrigin: string;
  safePath: string;
  nonce?: string;
}): {
  html: string;
  headers: Record<string, string>;
  nonce: string;
} {
  const nonce = params.nonce || generateCspNonce();
  const origin = new URL(params.canonicalOrigin).origin;
  const targetUrl = new URL(params.safePath, origin);
  const safeTargetUrl =
    targetUrl.origin === origin ? targetUrl : new URL('/', origin);
  const safePath = `${safeTargetUrl.pathname}${safeTargetUrl.search}`;

  const safeCode = sanitizeCallbackCode(
    params.code,
    params.success ? 'AUTH_VERIFIED' : 'AUTH_CALLBACK_ERROR'
  );

  // Strictly completion signal only — zero tokens, zero session IDs, zero PII
  const payload = {
    type: params.success ? 'OAUTH_AUTH_SUCCESS' : 'OAUTH_AUTH_ERROR',
    code: safeCode,
    redirectPath: safePath,
    redirectTo: safeTargetUrl.href,
  };

  const serializedPayload = serializeSafeInlineJson(payload);
  const serializedOrigin = serializeSafeInlineJson(origin);
  const statusText = params.success
    ? 'Verification complete. Closing window...'
    : 'Returning to EligibleIQ...';

  const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="referrer" content="no-referrer" />
    <title>EligibleIQ Authentication</title>
  </head>
  <body style="font-family: system-ui, sans-serif; background: #0B1020; color: #F8FAFC; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0;">
    <script nonce="${nonce}">
      (function() {
        var payload = ${serializedPayload};
        var trustedOrigin = ${serializedOrigin};
        try {
          if (window.opener && window.opener !== window && !window.opener.closed) {
            window.opener.postMessage(payload, trustedOrigin);
            window.close();
            return;
          }
        } catch (_err) {
          // Fall through to safe same-origin navigation if opener is inaccessible
        }
        window.location.replace(payload.redirectPath || '/');
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;

  const headers: Record<string, string> = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
    Pragma: 'no-cache',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  };

  return { html, headers, nonce };
}

export const NO_STORE_AUTH_HEADERS: Readonly<Record<string, string>> = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

/**
 * Validates CSRF protection for state-mutating cookie-authenticated endpoints
 * (`POST /api/v1/auth/session`, `DELETE /api/v1/auth/session`).
 *
 * Because session cookies use `SameSite=None` to support the AI Studio preview iframe,
 * mutations must enforce trusted `Origin` / `Referer` allowlisting and reject cross-site
 * browser requests from untrusted origins.
 */
export function validateAuthMutationCsrf(params: {
  originHeader?: string | null;
  refererHeader?: string | null;
  secFetchSite?: string | null;
  expectedOrigin?: string | null;
  customEnv?: Record<string, string | undefined>;
}): { valid: boolean; reason?: string } {
  const env = params.customEnv ?? (typeof process !== 'undefined' ? process.env : {});
  const normalizedExpectedOrigin = (() => {
    if (!params.expectedOrigin) return null;
    try {
      return new URL(params.expectedOrigin).origin;
    } catch {
      return null;
    }
  })();

  const isTrustedOrigin = (candidate: string): boolean => {
    const cleaned = candidate.trim().replace(/\/+$/, '');
    if (!cleaned || cleaned === 'null') return false;
    if (normalizedExpectedOrigin && cleaned === normalizedExpectedOrigin) {
      return true;
    }
    return isAllowedRuntimeOrigin(cleaned, env);
  };

  const origin = params.originHeader?.trim() || '';
  if (origin) {
    if (!isTrustedOrigin(origin)) {
      return { valid: false, reason: 'AUTH_CSRF_ORIGIN_MISMATCH' };
    }
    return { valid: true };
  }

  const referer = params.refererHeader?.trim() || '';
  if (referer) {
    try {
      const parsedReferer = new URL(referer);
      if (!isTrustedOrigin(parsedReferer.origin)) {
        return { valid: false, reason: 'AUTH_CSRF_REFERER_MISMATCH' };
      }
      return { valid: true };
    } catch {
      return { valid: false, reason: 'AUTH_CSRF_REFERER_INVALID' };
    }
  }

  const fetchSite = params.secFetchSite?.trim().toLowerCase() || '';
  if (fetchSite === 'cross-site') {
    return { valid: false, reason: 'AUTH_CSRF_CROSS_SITE_BLOCKED' };
  }

  return { valid: true };
}

