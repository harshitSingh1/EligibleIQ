import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { NextRequest } from 'next/server';
import type { ProfileRow } from '@/lib/database/types/database-types';
import {
  AUTH_COOKIE_NAMES,
  type AuthCallbackPersistenceRepository,
  type SupabaseAuthProviderAdapter,
  type UserIdentityBridgeRecord,
  handleSupabaseAuthCallbackServer,
  initiateGoogleOAuthServer,
  resetServerAuthMemoryState,
  setAuthPersistenceOverrideForTesting,
  setSupabaseAuthProviderOverride,
  validateSafeRedirectDestination,
} from '@/lib/auth/supabase-auth-server';
import {
  buildPopupCallbackResponseData,
  generatePkcePair,
  resolveTrustedRequestOrigin,
  serializeSafeInlineJson,
} from '@/lib/auth/callback-security';
import {
  createOAuthPopupMessageListener,
  validateOAuthPopupMessageEvent,
} from '@/lib/auth/oauth-popup-bridge';
import { GET as handleAuthCallbackRoute } from '@/app/auth/callback/route';

const APP_ORIGIN_PRE =
  'https://ais-pre-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app';
const APP_ORIGIN_DEV =
  'https://ais-dev-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app';
const SUPA_UUID_GOOGLE = '880e8400-e29b-41d4-a716-446655440201';
const SUPA_UUID_EMAIL = '880e8400-e29b-41d4-a716-446655440202';

function extractCookieValue(
  setCookieHeaders: string[] | undefined,
  cookieName: string
): string | null {
  if (!setCookieHeaders) return null;
  for (const header of setCookieHeaders) {
    if (header.startsWith(`${cookieName}=`)) {
      const valuePart = header.slice(cookieName.length + 1).split(';')[0] || '';
      return decodeURIComponent(valuePart);
    }
  }
  return null;
}

function createInMemoryAuthCallbackPersistence(): AuthCallbackPersistenceRepository & {
  sessions: Map<
    string,
    {
      sessionId: string;
      supabaseUserId: string;
      firebaseUid: string;
      email: string;
      authMethod: 'email_otp' | 'google';
      status: 'active' | 'revoked' | 'expired';
      accessExpiresAtMs: number;
    }
  >;
} {
  const profilesByUid = new Map<string, ProfileRow>();
  const linksBySupaId = new Map<string, UserIdentityBridgeRecord>();
  const sessions = new Map<
    string,
    {
      sessionId: string;
      supabaseUserId: string;
      firebaseUid: string;
      email: string;
      authMethod: 'email_otp' | 'google';
      status: 'active' | 'revoked' | 'expired';
      accessExpiresAtMs: number;
    }
  >();

  return {
    sessions,
    async resolveOrLinkUserIdentity(input) {
      const nowIso = '2026-12-08T00:00:00.000Z';
      const existingLink = linksBySupaId.get(input.supabaseUserId);
      const targetFirebaseUid =
        existingLink?.firebase_uid ??
        input.verifiedLegacyFirebaseUid ??
        `supa_${input.supabaseUserId.replace(/-/g, '').toLowerCase()}`;

      let profile = profilesByUid.get(targetFirebaseUid);
      let isNewProfile = false;
      const defaultDisplayName =
        (input.displayName && input.displayName.trim()) ||
        input.normalizedEmail.split('@')[0] ||
        'EligibleIQ Scholar';

      if (!profile) {
        isNewProfile = true;
        profile = {
          firebase_uid: targetFirebaseUid,
          email: input.normalizedEmail,
          email_verified: true,
          display_name: defaultDisplayName,
          primary_role: 'student',
          account_status: 'active',
          education_level: 'Undergraduate',
          academic_stream: 'All Streams',
          graduation_year: null,
          institution_name: null,
          citizenship: 'Indian',
          state_region: null,
          city: null,
          onboarding_completed: false,
          profile_completeness: 25,
          firestore_whitelisted_doc: {},
          extended_passport_json: {},
          last_seen_at: nowIso,
          created_at: nowIso,
          updated_at: nowIso,
        };
      } else {
        profile = {
          ...profile,
          email_verified: true,
          last_seen_at: nowIso,
          updated_at: nowIso,
        };
      }
      profilesByUid.set(targetFirebaseUid, profile);

      const providers = Array.from(
        new Set([...(existingLink?.auth_providers ?? []), input.authMethod])
      );
      const identityLink: UserIdentityBridgeRecord = {
        id: `link_${targetFirebaseUid}`,
        supabase_user_id: input.supabaseUserId,
        firebase_uid: targetFirebaseUid,
        verified_email: input.normalizedEmail,
        email_verified: true,
        auth_providers: providers,
        link_method: existingLink?.link_method ?? 'supabase_native',
        last_sign_in_method: input.authMethod,
        last_sign_in_at: nowIso,
        created_at: existingLink?.created_at ?? nowIso,
        updated_at: nowIso,
      };
      linksBySupaId.set(input.supabaseUserId, identityLink);

      return {
        profile,
        identityLink,
        isNewProfile,
        effectiveRoles: {
          primaryRole: profile.primary_role,
          organizationIds: [],
          adminRole: null,
        },
      };
    },
    async createSessionRecord(params) {
      sessions.set(params.sessionId, {
        ...params,
        status: 'active',
      });
    },
    async inspectCachedSession(params) {
      const sess = sessions.get(params.sessionId);
      const profile = profilesByUid.get(params.firebaseUid);
      return {
        revokedOrExpired: Boolean(
          sess && (sess.status === 'revoked' || sess.status === 'expired')
        ),
        emailVerified: profile ? Boolean(profile.email_verified) : true,
        accountActive: profile ? profile.account_status === 'active' : true,
        displayName: profile?.display_name ?? 'EligibleIQ Scholar',
        onboardingCompleted: Boolean(profile?.onboarding_completed),
        primaryRole: profile?.primary_role ?? 'student',
        organizationIds: [],
        adminRole: null,
      };
    },
  };
}

describe('OAuth Callback & Redirect Security (Prompt 01B.02D)', () => {
  let persistence: ReturnType<typeof createInMemoryAuthCallbackPersistence>;

  beforeEach(() => {
    resetServerAuthMemoryState();
    persistence = createInMemoryAuthCallbackPersistence();
    setAuthPersistenceOverrideForTesting(persistence);
  });

  afterEach(() => {
    setAuthPersistenceOverrideForTesting(null);
    setSupabaseAuthProviderOverride(null);
    resetServerAuthMemoryState();
  });

  it('blocks open redirects, encoded bypasses, malicious schemes, userinfo spoofing, callback loops, and unconfigured custom domains', () => {
    const maliciousTargets = [
      'https://evil.example/steal',
      '//evil.example/steal',
      '/\\evil.example/steal',
      '/%2f/evil.example',
      '%2f%2fevil.example',
      '/%5cevil.example',
      '/%252f%252fevil.example',
      '/a/..//evil.example',
      '/a/%2e%2e/%2f/evil.example',
      'javascript:alert(1)',
      'java%0ascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      `${APP_ORIGIN_PRE}@evil.example/passport`,
      '/passport%0d%0aSet-Cookie:pwn=1',
      'https://supabase.com/dashboard/project/xyz/auth/templates',
      'https%3A%2F%2Fsupabase.com%2Fdashboard%2Fproject%2Fxyz%2Fauth%2Ftemplates',
      '/auth/callback',
      '/auth/callback?next=/',
      '/api/v1/auth/google',
      'https://maukaloop.in/dashboard',
      'https://eligibleiq.in/dashboard',
    ];

    for (const target of maliciousTargets) {
      const res = validateSafeRedirectDestination(target, '/');
      expect(res.valid).toBe(false);
      expect(res.sanitizedPath).toBe('/');
    }

    expect(validateSafeRedirectDestination('/?tab=tracker')).toEqual({
      valid: true,
      sanitizedPath: '/?tab=tracker',
    });
    expect(
      validateSafeRedirectDestination('/opportunities/opp-1?tab=passport')
    ).toEqual({
      valid: true,
      sanitizedPath: '/opportunities/opp-1?tab=passport',
    });
    expect(
      validateSafeRedirectDestination(
        'https://configured-host.run.app/passport?view=saved',
        '/',
        { APP_URL: 'https://configured-host.run.app' }
      )
    ).toEqual({
      valid: true,
      sanitizedPath: '/passport?view=saved',
    });
  });

  it('resolves the actual configured runtime origin safely and ignores spoofed proxy Host headers', () => {
    expect(
      resolveTrustedRequestOrigin({
        nextUrlOrigin: 'http://localhost:3000',
        forwardedProto: 'https',
        forwardedHost: 'attacker.evil.example',
        customEnv: { APP_URL: APP_ORIGIN_DEV },
      })
    ).toBe(APP_ORIGIN_DEV);

    expect(
      resolveTrustedRequestOrigin({
        nextUrlOrigin: 'http://localhost:3000',
        forwardedProto: 'https',
        forwardedHost: new URL(APP_ORIGIN_PRE).host,
        customEnv: {},
      })
    ).toBe(APP_ORIGIN_PRE);

    expect(
      resolveTrustedRequestOrigin({
        nextUrlOrigin: 'http://localhost:3000',
        forwardedProto: 'https',
        forwardedHost: 'eligibleiq-staging.asia-east1.run.app',
        customEnv: { APP_URL: 'https://eligibleiq-staging.asia-east1.run.app' },
      })
    ).toBe('https://eligibleiq-staging.asia-east1.run.app');
  });

  it('enforces OAuth CSRF state symmetry, PKCE verifier forwarding, replay protection, and verified-email checks', async () => {
    let capturedRedirectTo = '';
    let capturedCodeChallenge = '';
    let capturedCodeChallengeMethod = '';
    let receivedPkceVerifier: string | null | undefined = undefined;

    const adapter: SupabaseAuthProviderAdapter = {
      async sendEmailOtp() {
        return { sent: true };
      },
      async verifyEmailOtp() {
        return { verified: false };
      },
      async verifyEmailTokenHash({ tokenHash }) {
        if (tokenHash === 'unverified-email-token-hash') {
          return {
            verified: true,
            identity: {
              supabaseUserId: SUPA_UUID_EMAIL,
              email: 'unverified@iitd.ac.in',
              emailVerified: false,
              displayName: 'Unverified User',
              authMethod: 'email_otp',
              accessToken: 'supa_access_unverified_1',
              refreshToken: 'supa_refresh_unverified_1',
            },
          };
        }
        return { verified: false, errorCode: 'AUTH_EMAIL_LINK_INVALID' };
      },
      async getGoogleOAuthUrl(options) {
        capturedRedirectTo = options.redirectTo;
        capturedCodeChallenge = options.codeChallenge || '';
        capturedCodeChallengeMethod = options.codeChallengeMethod || '';
        return {
          url: `https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=${encodeURIComponent(
            options.redirectTo
          )}`,
        };
      },
      async exchangeOAuthCode(code, pkceCodeVerifier) {
        receivedPkceVerifier = pkceCodeVerifier;
        if (code === 'google_code_pkce_ok' || code === 'google_code_no_state') {
          return {
            verified: true,
            identity: {
              supabaseUserId: SUPA_UUID_GOOGLE,
              email: 'aarav@iitb.ac.in',
              emailVerified: true,
              displayName: 'Aarav Sharma',
              authMethod: 'google',
              accessToken: 'supa_access_google_secret_token',
              refreshToken: 'supa_refresh_google_secret_token',
              expiresInSeconds: 3600,
            },
          };
        }
        return { verified: false, errorCode: 'AUTH_OAUTH_EXCHANGE_FAILED' };
      },
      async refreshSession() {
        return { refreshed: false };
      },
      async verifyAccessToken() {
        return { valid: false };
      },
      async signOut() {
        return;
      },
    };
    setSupabaseAuthProviderOverride(adapter);

    const init = await initiateGoogleOAuthServer({
      returnTo: '/?tab=tracker',
      popup: true,
      customEnv: { APP_URL: 'https://staging-eligibleiq.run.app' },
      nowMs: 10_000_000,
    });
    expect(init.success).toBe(true);
    expect(capturedRedirectTo.startsWith('https://staging-eligibleiq.run.app/auth/callback?')).toBe(
      true
    );
    expect(capturedRedirectTo).toContain('popup=1');
    expect(capturedCodeChallengeMethod).toBe('S256');
    expect(capturedCodeChallenge.length).toBeGreaterThanOrEqual(43);

    const pkceCookie = extractCookieValue(
      init.setCookieHeaders,
      AUTH_COOKIE_NAMES.oauthPkceVerifier
    );
    expect(pkceCookie).toBeTruthy();
    expect(JSON.stringify(init)).not.toContain(`"pkceCodeVerifier"`);

    const csrfMissingCookie = await handleSupabaseAuthCallbackServer({
      code: 'google_code_pkce_ok',
      state: init.state,
      expectedStateCookie: null,
      nowMs: 10_005_000,
    });
    expect(csrfMissingCookie.success).toBe(false);
    expect(csrfMissingCookie.code).toBe('AUTH_OAUTH_STATE_MISMATCH');

    const csrfMissingState = await handleSupabaseAuthCallbackServer({
      code: 'google_code_pkce_ok',
      state: null,
      expectedStateCookie: init.state,
      nowMs: 10_005_000,
    });
    expect(csrfMissingState.success).toBe(false);
    expect(csrfMissingState.code).toBe('AUTH_OAUTH_STATE_MISMATCH');

    const strippedGoogleState = await handleSupabaseAuthCallbackServer({
      code: 'google_code_no_state',
      state: null,
      expectedStateCookie: null,
      requireOAuthStateForGoogle: true,
      nowMs: 10_005_000,
    });
    expect(strippedGoogleState.success).toBe(false);
    expect(strippedGoogleState.code).toBe('AUTH_OAUTH_STATE_MISMATCH');
    expect(strippedGoogleState.setCookieHeaders).toBeUndefined();

    const validCallback = await handleSupabaseAuthCallbackServer({
      code: 'google_code_pkce_ok',
      state: init.state,
      expectedStateCookie: init.state,
      pkceCodeVerifier: pkceCookie,
      requireOAuthStateForGoogle: true,
      returnTo: '/?tab=tracker',
      nowMs: 10_010_000,
    });
    expect(validCallback.success).toBe(true);
    expect(validCallback.code).toBe('AUTH_GOOGLE_SUCCESS');
    expect(receivedPkceVerifier).toBe(pkceCookie);
    expect(validCallback.session?.sessionId).toBeTruthy();
    expect(persistence.sessions.has(validCallback.session!.sessionId)).toBe(true);
    expect(validCallback.setCookieHeaders?.length).toBeGreaterThanOrEqual(2);

    const accessCookie = extractCookieValue(
      validCallback.setCookieHeaders,
      AUTH_COOKIE_NAMES.accessToken
    );
    const replayGoogleCode = await handleSupabaseAuthCallbackServer({
      code: 'google_code_pkce_ok',
      state: init.state,
      expectedStateCookie: init.state,
      existingAccessTokenCookie: accessCookie,
      existingSessionIdCookie: validCallback.session?.sessionId,
      nowMs: 10_015_000,
    });
    expect(replayGoogleCode.success).toBe(false);
    expect(replayGoogleCode.code).toBe('AUTH_OAUTH_CODE_REPLAYED');

    const unverifiedTokenHash = await handleSupabaseAuthCallbackServer({
      tokenHash: 'unverified-email-token-hash',
      type: 'email',
      nowMs: 10_020_000,
    });
    expect(unverifiedTokenHash.success).toBe(false);
    expect(unverifiedTokenHash.code).toBe('AUTH_UNVERIFIED_EMAIL');
    expect(unverifiedTokenHash.setCookieHeaders).toBeUndefined();

    // Ensure test persistence override can never be enabled in production runtime
    const previousNodeEnv = process.env.NODE_ENV;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
      expect(() => setAuthPersistenceOverrideForTesting(persistence)).toThrow(
        /strictly forbidden/i
      );
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = previousNodeEnv;
    }
  }, 5000);

  it('validates both exact trusted origin and expected window source on postMessage and rejects any tokens or PII', () => {
    const expectedPopupWindow = { name: 'oauth-popup' } as unknown as Window;
    const spoofedOtherWindow = { name: 'other-frame' } as unknown as Window;

    const validRes = validateOAuthPopupMessageEvent(
      {
        origin: APP_ORIGIN_PRE,
        source: expectedPopupWindow,
        data: {
          type: 'OAUTH_AUTH_SUCCESS',
          code: 'AUTH_GOOGLE_SUCCESS',
          redirectPath: '/?tab=tracker',
        },
      },
      {
        expectedOrigin: APP_ORIGIN_PRE,
        expectedSource: expectedPopupWindow,
      }
    );
    expect(validRes.valid).toBe(true);
    expect(validRes.message).toEqual({
      type: 'OAUTH_AUTH_SUCCESS',
      code: 'AUTH_GOOGLE_SUCCESS',
      redirectPath: '/?tab=tracker',
    });

    const badOrigin = validateOAuthPopupMessageEvent(
      {
        origin: 'https://evil.example',
        source: expectedPopupWindow,
        data: { type: 'OAUTH_AUTH_SUCCESS', code: 'AUTH_GOOGLE_SUCCESS' },
      },
      {
        expectedOrigin: APP_ORIGIN_PRE,
        expectedSource: expectedPopupWindow,
      }
    );
    expect(badOrigin.valid).toBe(false);
    expect(badOrigin.rejectedReason).toBe('ORIGIN_MISMATCH');

    const badSource = validateOAuthPopupMessageEvent(
      {
        origin: APP_ORIGIN_PRE,
        source: spoofedOtherWindow,
        data: { type: 'OAUTH_AUTH_SUCCESS', code: 'AUTH_GOOGLE_SUCCESS' },
      },
      {
        expectedOrigin: APP_ORIGIN_PRE,
        expectedSource: expectedPopupWindow,
      }
    );
    expect(badSource.valid).toBe(false);
    expect(badSource.rejectedReason).toBe('SOURCE_MISMATCH');

    const sensitivePayloads = [
      { type: 'OAUTH_AUTH_SUCCESS', code: 'AUTH_GOOGLE_SUCCESS', accessToken: 'tok_123' },
      { type: 'OAUTH_AUTH_SUCCESS', code: 'AUTH_GOOGLE_SUCCESS', refresh_token: 'ref_123' },
      { type: 'OAUTH_AUTH_SUCCESS', code: 'AUTH_GOOGLE_SUCCESS', email: 'student@iitb.ac.in' },
      { type: 'OAUTH_AUTH_SUCCESS', code: 'AUTH_GOOGLE_SUCCESS', nested: { uid: 'u_1' } },
    ];
    for (const payload of sensitivePayloads) {
      const rejected = validateOAuthPopupMessageEvent(
        {
          origin: APP_ORIGIN_PRE,
          source: expectedPopupWindow,
          data: payload,
        },
        {
          expectedOrigin: APP_ORIGIN_PRE,
          expectedSource: expectedPopupWindow,
        }
      );
      expect(rejected.valid).toBe(false);
      expect(rejected.rejectedReason).toBe('FORBIDDEN_SENSITIVE_FIELD');
    }

    let capturedListener: ((event: MessageEvent) => void) | null = null;
    const received: unknown[] = [];
    const dispose = createOAuthPopupMessageListener({
      expectedOrigin: APP_ORIGIN_PRE,
      expectedSource: expectedPopupWindow,
      onVerifiedMessage: (msg) => received.push(msg),
      targetWindow: {
        addEventListener: (_type, fn) => {
          capturedListener = fn as (event: MessageEvent) => void;
        },
        removeEventListener: () => {
          capturedListener = null;
        },
      },
    });
    expect(capturedListener).not.toBeNull();
    capturedListener!({
      origin: 'https://evil.example',
      source: expectedPopupWindow,
      data: { type: 'OAUTH_AUTH_SUCCESS', code: 'AUTH_GOOGLE_SUCCESS' },
    } as unknown as MessageEvent);
    capturedListener!({
      origin: APP_ORIGIN_PRE,
      source: spoofedOtherWindow,
      data: { type: 'OAUTH_AUTH_SUCCESS', code: 'AUTH_GOOGLE_SUCCESS' },
    } as unknown as MessageEvent);
    capturedListener!({
      origin: APP_ORIGIN_PRE,
      source: expectedPopupWindow,
      data: {
        type: 'OAUTH_AUTH_SUCCESS',
        code: 'AUTH_GOOGLE_SUCCESS',
        redirectPath: '//evil.example',
      },
    } as unknown as MessageEvent);
    expect(received).toEqual([
      {
        type: 'OAUTH_AUTH_SUCCESS',
        code: 'AUTH_GOOGLE_SUCCESS',
        redirectPath: '/',
      },
    ]);
    dispose();
  });

  it('safely serializes inline JSON/HTML, applies CSP nonce + no-store + no-referrer, and verifies /auth/callback route responses', async () => {
    const escaped = serializeSafeInlineJson({
      evil: '</script><script>alert(1)</script>\u2028\u2029&>',
    });
    expect(escaped).not.toContain('</script>');
    expect(escaped).not.toContain('<');
    expect(escaped).not.toContain('>');
    expect(escaped).not.toContain('&');
    expect(escaped).not.toContain('\u2028');
    expect(escaped).not.toContain('\u2029');

    const popupDoc = buildPopupCallbackResponseData({
      success: true,
      code: 'AUTH_GOOGLE_SUCCESS',
      canonicalOrigin: APP_ORIGIN_PRE,
      safePath: '/?tab=tracker',
    });
    expect(popupDoc.headers['Cache-Control']).toContain('no-store');
    expect(popupDoc.headers['Referrer-Policy']).toBe('no-referrer');
    expect(popupDoc.headers['X-Content-Type-Options']).toBe('nosniff');
    expect(popupDoc.headers['Content-Security-Policy']).toContain(
      `script-src 'nonce-${popupDoc.nonce}'`
    );
    expect(popupDoc.html).toContain(`<script nonce="${popupDoc.nonce}">`);
    expect(popupDoc.html).toContain('window.opener.postMessage(payload, trustedOrigin)');
    expect(popupDoc.html).not.toContain("postMessage(payload, '*')");
    expect(generatePkcePair().codeChallengeMethod).toBe('S256');

    setSupabaseAuthProviderOverride({
      async sendEmailOtp() {
        return { sent: true };
      },
      async verifyEmailOtp() {
        return { verified: false };
      },
      async verifyEmailTokenHash() {
        return { verified: false };
      },
      async getGoogleOAuthUrl({ redirectTo }) {
        return { url: `https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=${encodeURIComponent(redirectTo)}` };
      },
      async exchangeOAuthCode(code) {
        if (code === 'route_google_ok' || code === 'route_popup_ok') {
          return {
            verified: true,
            identity: {
              supabaseUserId: SUPA_UUID_GOOGLE,
              email: 'private.student@iitb.ac.in',
              emailVerified: true,
              displayName: 'Private Student',
              authMethod: 'google',
              accessToken: 'SUPER_SECRET_ACCESS_TOKEN_DO_NOT_LEAK',
              refreshToken: 'SUPER_SECRET_REFRESH_TOKEN_DO_NOT_LEAK',
              expiresInSeconds: 3600,
            },
          };
        }
        return { verified: false, errorCode: 'AUTH_OAUTH_EXCHANGE_FAILED' };
      },
      async refreshSession() {
        return { refreshed: false };
      },
      async verifyAccessToken() {
        return { valid: false };
      },
      async signOut() {
        return;
      },
    });

    const state1 = 'st_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const redirectReq = new NextRequest(
      `${APP_ORIGIN_PRE}/auth/callback?code=route_google_ok&state=${state1}&next=%2F%2Fevil.example`,
      {
        headers: {
          cookie: `${AUTH_COOKIE_NAMES.oauthState}=${state1}; ${AUTH_COOKIE_NAMES.oauthPkceVerifier}=verifier_123`,
          'x-forwarded-proto': 'https',
          'x-forwarded-host': new URL(APP_ORIGIN_PRE).host,
        },
      }
    );
    const redirectRes = await handleAuthCallbackRoute(redirectReq);
    expect(redirectRes.status).toBe(307);
    const location = redirectRes.headers.get('location') || '';
    expect(location.startsWith(`${APP_ORIGIN_PRE}/`)).toBe(true);
    expect(location).not.toContain('evil.example');
    expect(location).toContain('auth_status=verified');
    expect(redirectRes.headers.get('cache-control')).toContain('no-store');
    expect(redirectRes.headers.get('referrer-policy')).toBe('no-referrer');
    const redirectCookies = redirectRes.headers.getSetCookie();
    expect(
      redirectCookies.some((c) => c.startsWith(`${AUTH_COOKIE_NAMES.accessToken}=`))
    ).toBe(true);
    expect(
      redirectCookies.some(
        (c) =>
          c.startsWith(`${AUTH_COOKIE_NAMES.oauthState}=;`) && c.includes('Max-Age=0')
      )
    ).toBe(true);
    expect(
      redirectCookies.some(
        (c) =>
          c.startsWith(`${AUTH_COOKIE_NAMES.oauthPkceVerifier}=;`) &&
          c.includes('Max-Age=0')
      )
    ).toBe(true);

    const state2 = 'st_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    const popupReq = new NextRequest(
      `${APP_ORIGIN_PRE}/auth/callback?code=route_popup_ok&state=${state2}&next=%2F%3Ftab%3Dtracker&popup=1`,
      {
        headers: {
          cookie: `${AUTH_COOKIE_NAMES.oauthState}=${state2}; ${AUTH_COOKIE_NAMES.oauthPkceVerifier}=verifier_456`,
          'x-forwarded-proto': 'https',
          'x-forwarded-host': new URL(APP_ORIGIN_PRE).host,
        },
      }
    );
    const popupRes = await handleAuthCallbackRoute(popupReq);
    expect(popupRes.status).toBe(200);
    expect(popupRes.headers.get('cache-control')).toContain('no-store');
    expect(popupRes.headers.get('referrer-policy')).toBe('no-referrer');
    expect(popupRes.headers.get('content-security-policy')).toContain("script-src 'nonce-");
    const popupHtml = await popupRes.text();
    expect(popupHtml).toContain('OAUTH_AUTH_SUCCESS');
    expect(popupHtml).not.toContain('SUPER_SECRET_ACCESS_TOKEN_DO_NOT_LEAK');
    expect(popupHtml).not.toContain('SUPER_SECRET_REFRESH_TOKEN_DO_NOT_LEAK');
    expect(popupHtml).not.toContain('private.student@iitb.ac.in');
    expect(popupHtml).not.toContain(SUPA_UUID_GOOGLE);
    expect(persistence.sessions.size).toBe(2);
  }, 5000);
});
