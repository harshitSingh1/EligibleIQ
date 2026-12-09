import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { NextRequest } from 'next/server';
import type { User } from 'firebase/auth';
import type { ProfileRow } from '@/lib/database/types/database-types';
import {
  AUTH_COOKIE_NAMES,
  type AuthCallbackPersistenceRepository,
  type SupabaseAuthProviderAdapter,
  type UserIdentityBridgeRecord,
  buildSessionSetCookieHeaders,
  refreshServerSession,
  resetServerAuthMemoryState,
  setAuthPersistenceOverrideForTesting,
  setSupabaseAuthProviderOverride,
} from '@/lib/auth/supabase-auth-server';
import {
  DELETE as deleteSessionRoute,
  GET as getSessionRoute,
  POST as postSessionRoute,
} from '@/app/api/v1/auth/session/route';
import {
  AuthSessionCoordinator,
  type ServerSessionLookupResult,
  parseSafeCrossTabAuthSignal,
} from '@/lib/auth/session-lifecycle';
import { AuthFlowController } from '@/lib/auth/auth-state-machine';
import type {
  AuthenticatedUserSummary,
  AuthProviderAdapter,
} from '@/lib/auth/auth-types';

const APP_ORIGIN_PRE =
  'https://ais-pre-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app';
const SUPA_UUID_SESSION = '990e8400-e29b-41d4-a716-446655440301';

function createInMemorySessionPersistence(): AuthCallbackPersistenceRepository & {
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
        `supa_${input.supabaseUserId.replace(/-/g, '').toLowerCase()}`;
      const existingProfile = profilesByUid.get(targetFirebaseUid);
      const profile: ProfileRow = existingProfile
        ? { ...existingProfile, email_verified: true, updated_at: nowIso }
        : {
            firebase_uid: targetFirebaseUid,
            email: input.normalizedEmail,
            email_verified: true,
            display_name: input.displayName || 'Verified Scholar',
            primary_role: 'student',
            account_status: 'active',
            education_level: 'Undergraduate',
            academic_stream: 'Computer Science',
            graduation_year: 2027,
            institution_name: 'IIT Delhi',
            citizenship: 'Indian',
            state_region: null,
            city: null,
            onboarding_completed: true,
            profile_completeness: 80,
            firestore_whitelisted_doc: {},
            extended_passport_json: {},
            last_seen_at: nowIso,
            created_at: nowIso,
            updated_at: nowIso,
          };
      profilesByUid.set(targetFirebaseUid, profile);

      const identityLink: UserIdentityBridgeRecord = {
        id: `link_${targetFirebaseUid}`,
        supabase_user_id: input.supabaseUserId,
        firebase_uid: targetFirebaseUid,
        verified_email: input.normalizedEmail,
        email_verified: true,
        auth_providers: Array.from(
          new Set([...(existingLink?.auth_providers ?? []), input.authMethod])
        ),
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
        isNewProfile: !existingProfile,
        effectiveRoles: {
          primaryRole: profile.primary_role,
          organizationIds: [],
          adminRole: null,
        },
      };
    },
    async createSessionRecord(params) {
      sessions.set(params.sessionId, { ...params, status: 'active' });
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
        displayName: profile?.display_name ?? 'Verified Scholar',
        onboardingCompleted: Boolean(profile?.onboarding_completed),
        primaryRole: profile?.primary_role ?? 'student',
        organizationIds: [],
        adminRole: null,
      };
    },
    async revokeSessionRecord({ sessionId }) {
      const sess = sessions.get(sessionId);
      if (sess) {
        sess.status = 'revoked';
      }
    },
  };
}

function createMockSupabaseAdapter(
  overrides?: Partial<SupabaseAuthProviderAdapter>
): SupabaseAuthProviderAdapter {
  return {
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
      return { url: redirectTo };
    },
    async exchangeOAuthCode() {
      return { verified: false };
    },
    async refreshSession(refreshToken: string) {
      if (refreshToken === 'valid_refresh_1') {
        return {
          refreshed: true,
          identity: {
            supabaseUserId: SUPA_UUID_SESSION,
            email: 'scholar@iitd.ac.in',
            emailVerified: true,
            displayName: 'IITD Scholar',
            authMethod: 'email_otp',
            accessToken: 'rotated_access_token_secret_2',
            refreshToken: 'rotated_refresh_token_secret_2',
            expiresInSeconds: 3600,
          },
        };
      }
      if (refreshToken === 'transient_outage_refresh') {
        return {
          refreshed: false,
          errorCode: 'AUTH_PROVIDER_UNAVAILABLE',
          errorMessage: 'Upstream 503 service unavailable',
        };
      }
      return {
        refreshed: false,
        errorCode: 'AUTH_REFRESH_FAILED',
        errorMessage: 'Refresh token expired or revoked.',
      };
    },
    async verifyAccessToken(token: string) {
      if (token === 'expired_access_token') {
        return { valid: false, errorCode: 'AUTH_SESSION_EXPIRED' };
      }
      if (token === 'outage_access_token') {
        return { valid: false, errorCode: 'AUTH_PROVIDER_UNAVAILABLE' };
      }
      return { valid: false, errorCode: 'AUTH_INVALID_TOKEN' };
    },
    async signOut() {
      return;
    },
    ...overrides,
  };
}

function makeSupabaseSummary(uid = 'supa_user_1', email = 'student@iitb.ac.in'): AuthenticatedUserSummary {
  return {
    uid,
    supabaseUserId: SUPA_UUID_SESSION,
    email,
    displayName: 'Student One',
    phoneNumber: null,
    emailVerified: true,
    providerIds: ['email_otp'],
    authProvider: 'supabase',
    hasFirebaseAuth: false,
    hasSupabaseSession: true,
    canAccessFirestoreDirectly: false,
  };
}

function makeFakeFirebaseUser(
  uid: string,
  email: string,
  claims: Record<string, unknown> = {},
  onGetIdToken?: (forceRefresh?: boolean) => Promise<string>
): User {
  return {
    uid,
    email,
    displayName: 'Firebase Scholar',
    phoneNumber: null,
    emailVerified: true,
    providerData: [{ providerId: 'google.com' }],
    getIdToken: async (forceRefresh?: boolean) =>
      onGetIdToken ? onGetIdToken(forceRefresh) : `fb_id_token_${uid}`,
    getIdTokenResult: async () => ({ claims }),
  } as unknown as User;
}

describe('Authentication Session Restoration & Refresh Lifecycle', () => {
  let persistence: ReturnType<typeof createInMemorySessionPersistence>;

  beforeEach(() => {
    resetServerAuthMemoryState();
    persistence = createInMemorySessionPersistence();
    setAuthPersistenceOverrideForTesting(persistence);
  });

  afterEach(() => {
    setAuthPersistenceOverrideForTesting(null);
    setSupabaseAuthProviderOverride(null);
    resetServerAuthMemoryState();
  });

  it('restores expired access tokens transparently on GET /api/v1/auth/session, deduplicates concurrent refreshes, and distinguishes 503 outages from 401 expiry', async () => {
    let providerRefreshCalls = 0;
    setSupabaseAuthProviderOverride(
      createMockSupabaseAdapter({
        async refreshSession(refreshToken: string) {
          providerRefreshCalls += 1;
          await new Promise((resolve) => setTimeout(resolve, 15));
          return createMockSupabaseAdapter().refreshSession(refreshToken);
        },
      })
    );

    // 1. Concurrent server refreshes sharing the same refresh token deduplicate into 1 upstream call
    const [r1, r2, r3] = await Promise.all([
      refreshServerSession({ refreshToken: 'valid_refresh_1', nowMs: 20_000_000 }),
      refreshServerSession({ refreshToken: 'valid_refresh_1', nowMs: 20_000_000 }),
      refreshServerSession({ refreshToken: 'valid_refresh_1', nowMs: 20_000_000 }),
    ]);
    expect(providerRefreshCalls).toBe(1);
    expect(r1.success).toBe(true);
    expect(r2.sessionId).toBe(r1.sessionId);
    expect(r3.sessionId).toBe(r1.sessionId);

    // 2. Transparent refresh on GET /api/v1/auth/session when access token expired but HttpOnly refresh cookie is valid
    const restoreReq = new NextRequest(`${APP_ORIGIN_PRE}/api/v1/auth/session`, {
      method: 'GET',
      headers: {
        cookie: `${AUTH_COOKIE_NAMES.accessToken}=expired_access_token; ${AUTH_COOKIE_NAMES.refreshToken}=valid_refresh_1`,
      },
    });
    const restoreRes = await getSessionRoute(restoreReq);
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.headers.get('cache-control')).toContain('no-store');
    expect(restoreRes.headers.get('referrer-policy')).toBe('no-referrer');
    expect(restoreRes.headers.get('x-content-type-options')).toBe('nosniff');

    const restoreBodyText = await restoreRes.text();
    // Never expose raw access/refresh tokens in JSON response body
    expect(restoreBodyText).not.toContain('rotated_access_token_secret_2');
    expect(restoreBodyText).not.toContain('rotated_refresh_token_secret_2');

    const restoreJson = JSON.parse(restoreBodyText) as {
      authenticated: boolean;
      refreshed?: boolean;
      session?: { sessionId?: string; email?: string; emailVerified?: boolean };
    };
    expect(restoreJson.authenticated).toBe(true);
    expect(restoreJson.refreshed).toBe(true);
    expect(restoreJson.session?.email).toBe('scholar@iitd.ac.in');
    expect(restoreJson.session?.emailVerified).toBe(true);

    const rotatedCookies = restoreRes.headers.getSetCookie();
    expect(
      rotatedCookies.some(
        (c) =>
          c.startsWith(`${AUTH_COOKIE_NAMES.accessToken}=`) &&
          c.includes('HttpOnly') &&
          c.includes('Secure') &&
          c.includes('SameSite=None')
      )
    ).toBe(true);

    // 3. Temporary provider outage returns 503 and preserves existing cookies (no Max-Age=0 wipe)
    const outageReq = new NextRequest(`${APP_ORIGIN_PRE}/api/v1/auth/session`, {
      method: 'POST',
      headers: {
        origin: APP_ORIGIN_PRE,
        cookie: `${AUTH_COOKIE_NAMES.refreshToken}=transient_outage_refresh`,
      },
    });
    const outageRes = await postSessionRoute(outageReq);
    expect(outageRes.status).toBe(503);
    const outageJson = (await outageRes.json()) as {
      providerUnavailable?: boolean;
      authenticated?: boolean;
    };
    expect(outageJson.providerUnavailable).toBe(true);
    expect(outageJson.authenticated).toBe(false);
    expect(outageRes.headers.getSetCookie()).toHaveLength(0);

    // 4. Genuine expired/invalid refresh token returns 401 and clears all auth cookies including PKCE verifier
    const invalidRefreshReq = new NextRequest(
      `${APP_ORIGIN_PRE}/api/v1/auth/session`,
      {
        method: 'POST',
        headers: {
          origin: APP_ORIGIN_PRE,
          cookie: `${AUTH_COOKIE_NAMES.refreshToken}=expired_bad_refresh`,
        },
      }
    );
    const invalidRefreshRes = await postSessionRoute(invalidRefreshReq);
    expect(invalidRefreshRes.status).toBe(401);
    const clearedCookies = invalidRefreshRes.headers.getSetCookie();
    expect(
      clearedCookies.some(
        (c) =>
          c.startsWith(`${AUTH_COOKIE_NAMES.accessToken}=;`) &&
          c.includes('Max-Age=0')
      )
    ).toBe(true);
    expect(
      clearedCookies.some(
        (c) =>
          c.startsWith(`${AUTH_COOKIE_NAMES.oauthPkceVerifier}=;`) &&
          c.includes('Max-Age=0')
      )
    ).toBe(true);

    // 5. DELETE /api/v1/auth/session revokes persisted session record cleanly
    const activeSessionId = restoreJson.session?.sessionId!;
    expect(persistence.sessions.get(activeSessionId)?.status).toBe('active');
    const logoutReq = new NextRequest(`${APP_ORIGIN_PRE}/api/v1/auth/session`, {
      method: 'DELETE',
      headers: {
        origin: APP_ORIGIN_PRE,
        cookie: `${AUTH_COOKIE_NAMES.sessionId}=${activeSessionId}`,
      },
    });
    const logoutRes = await deleteSessionRoute(logoutReq);
    expect(logoutRes.status).toBe(200);
    expect(persistence.sessions.get(activeSessionId)?.status).toBe('revoked');
  }, 5000);

  it('enforces CSRF protection on session mutations, rejects URL credentials, and clamps cookie Max-Age bounds', async () => {
    setSupabaseAuthProviderOverride(createMockSupabaseAdapter());

    const csrfPostReq = new NextRequest(`${APP_ORIGIN_PRE}/api/v1/auth/session`, {
      method: 'POST',
      headers: {
        origin: 'https://evil.example',
        cookie: `${AUTH_COOKIE_NAMES.refreshToken}=valid_refresh_1`,
      },
    });
    const csrfPostRes = await postSessionRoute(csrfPostReq);
    expect(csrfPostRes.status).toBe(403);

    const csrfDeleteReq = new NextRequest(`${APP_ORIGIN_PRE}/api/v1/auth/session`, {
      method: 'DELETE',
      headers: {
        referer: 'https://evil.example/attack',
      },
    });
    const csrfDeleteRes = await deleteSessionRoute(csrfDeleteReq);
    expect(csrfDeleteRes.status).toBe(403);

    const crossSiteFetchReq = new NextRequest(
      `${APP_ORIGIN_PRE}/api/v1/auth/session`,
      {
        method: 'POST',
        headers: {
          'sec-fetch-site': 'cross-site',
          cookie: `${AUTH_COOKIE_NAMES.refreshToken}=valid_refresh_1`,
        },
      }
    );
    expect((await postSessionRoute(crossSiteFetchReq)).status).toBe(403);

    const urlTokenReq = new NextRequest(
      `${APP_ORIGIN_PRE}/api/v1/auth/session?access_token=leaked_token_in_url`,
      { method: 'GET' }
    );
    const urlTokenRes = await getSessionRoute(urlTokenReq);
    expect(urlTokenRes.status).toBe(400);

    const clampedCookies = buildSessionSetCookieHeaders({
      accessToken: 'acc_1',
      refreshToken: 'ref_1',
      sessionId: 'sess_1',
      accessMaxAgeSeconds: -50,
      refreshMaxAgeSeconds: 999_999_999,
    });
    expect(clampedCookies[0]).toContain('Max-Age=3600');
    expect(clampedCookies[0]).toContain('HttpOnly; Secure; SameSite=None; Path=/');
    expect(clampedCookies[1]).toContain(`Max-Age=${30 * 86_400}`);
  }, 5000);

  it('prevents guest UI flicker during initial restore, discards stale async responses, and preserves valid sessions on temporary outages', async () => {
    let resolveSlowRestore!: (res: ServerSessionLookupResult) => void;
    const slowRestorePromise = new Promise<ServerSessionLookupResult>((resolve) => {
      resolveSlowRestore = resolve;
    });

    let currentFbUser: User | null = null;
    const snapshots: Array<{ authReady: boolean; kind: string }> = [];

    const coordinator = new AuthSessionCoordinator({
      fetchSupabaseSession: () => slowRestorePromise,
      refreshSupabaseSession: async () => ({
        status: 'provider_unavailable',
        code: 'AUTH_PROVIDER_UNAVAILABLE',
        retryable: true,
      }),
      getCurrentFirebaseUser: () => currentFbUser,
      tabId: 'tab_primary_1',
    });

    coordinator.subscribe((snap) => {
      const kind = snap.firebaseUser
        ? `firebase:${snap.firebaseUser.uid}`
        : snap.supabaseSession
          ? `supabase:${snap.supabaseSession.uid}`
          : 'guest';
      snapshots.push({ authReady: snap.authReady, kind });
    });

    // Initial boot: Firebase emits null while Supabase session is still restoring
    expect(coordinator.getSnapshot().authReady).toBe(false);
    const pendingRestore = coordinator.handleFirebaseAuthEvent(null);
    // Still NOT authReady -> prevents guest UI flicker before restoration settles!
    expect(coordinator.getSnapshot().authReady).toBe(false);

    // Before the slow Supabase restore returns, a newer Firebase user signs in
    const fbUser = makeFakeFirebaseUser('fb_newer_uid', 'newer@iitb.ac.in', {
      role: 'student',
    });
    currentFbUser = fbUser;
    await coordinator.handleFirebaseAuthEvent(fbUser);
    expect(coordinator.getSnapshot().authReady).toBe(true);
    expect(coordinator.getSnapshot().firebaseUser?.uid).toBe('fb_newer_uid');

    // Now the stale earlier Supabase restore resolves with an outdated session -> MUST be discarded!
    resolveSlowRestore({
      status: 'authenticated',
      code: 'AUTH_SESSION_VALID',
      user: makeSupabaseSummary('old_supa_uid', 'stale@iitb.ac.in'),
    });
    await pendingRestore;

    expect(coordinator.getSnapshot().firebaseUser?.uid).toBe('fb_newer_uid');
    expect(coordinator.getSnapshot().supabaseSession).toBeNull();
    // Never emitted a premature `authReady: true, kind: 'guest'` state before settlement
    expect(snapshots.some((s) => s.authReady && s.kind === 'guest')).toBe(false);

    // Now verify preserving a valid Supabase session during temporary provider unavailability
    currentFbUser = null;
    coordinator.markSignedOut();
    coordinator.applyVerifiedSupabaseSession(
      makeSupabaseSummary('supa_active_1', 'active@iitd.ac.in')
    );
    expect(coordinator.getSnapshot().supabaseSession?.uid).toBe('supa_active_1');

    const outageRefresh = await coordinator.refreshActiveSession();
    expect(outageRefresh.refreshed).toBe(false);
    expect(outageRefresh.code).toBe('AUTH_PROVIDER_UNAVAILABLE');
    // Existing valid session MUST remain intact during transient 503/network outage!
    expect(coordinator.getSnapshot().supabaseSession?.uid).toBe('supa_active_1');
    expect(coordinator.getSnapshot().providerUnavailable).toBe(true);

    coordinator.dispose();
  }, 5000);

  it('separates provider-specific refresh, enforces anti-loop cooldown, validates credential-free cross-tab signals, and protects AuthFlowController sync', async () => {
    let fbRefreshCount = 0;
    let supaRefreshCount = 0;
    let nowClock = 50_000;
    let currentFbUser: User | null = makeFakeFirebaseUser(
      'fb_refresh_user',
      'fb@iitb.ac.in',
      {},
      async () => {
        fbRefreshCount += 1;
        return 'fresh_fb_token';
      }
    );

    const coordinator = new AuthSessionCoordinator({
      fetchSupabaseSession: async () => ({
        status: 'authenticated',
        code: 'AUTH_SESSION_VALID',
        user: makeSupabaseSummary('supa_cross_tab_1', 'cross@iitb.ac.in'),
      }),
      refreshSupabaseSession: async () => {
        supaRefreshCount += 1;
        await new Promise((resolve) => setTimeout(resolve, 10));
        return {
          status: 'unauthenticated',
          code: 'AUTH_REFRESH_FAILED',
        };
      },
      getCurrentFirebaseUser: () => currentFbUser,
      now: () => nowClock,
      refreshCooldownMs: 15_000,
      maxConsecutiveRefreshFailures: 1,
      tabId: 'tab_local_abc',
    });

    await coordinator.handleFirebaseAuthEvent(currentFbUser);

    // 1. Firebase refresh uses Firebase token API ONLY and never calls Supabase refresh
    const fbRefreshRes = await coordinator.refreshActiveSession({ force: true });
    expect(fbRefreshRes.refreshed).toBe(true);
    expect(fbRefreshRes.provider).toBe('firebase');
    expect(fbRefreshCount).toBe(1);
    expect(supaRefreshCount).toBe(0);

    // 2. Switch to Supabase session: concurrent refreshes deduplicate & failure triggers anti-loop cooldown
    currentFbUser = null;
    coordinator.markSignedOut();
    coordinator.applyVerifiedSupabaseSession(
      makeSupabaseSummary('supa_loop_guard', 'loop@iitb.ac.in')
    );

    const [s1, s2] = await Promise.all([
      coordinator.refreshActiveSession(),
      coordinator.refreshActiveSession(),
    ]);
    expect(supaRefreshCount).toBe(1);
    expect(s1.refreshed).toBe(false);
    expect(s2.refreshed).toBe(false);

    // Immediate subsequent refresh must be blocked by cooldown (prevents infinite refresh loop)
    nowClock += 1_000;
    const blockedLoop = await coordinator.refreshActiveSession();
    expect(blockedLoop.refreshed).toBe(false);
    expect(blockedLoop.code).toBe('AUTH_REFRESH_COOLDOWN_ACTIVE');
    expect(supaRefreshCount).toBe(1);

    // 3. Cross-tab signal validation blocks any credentials/PII, ignores same-tab echoes, and deduplicates duplicates
    expect(
      parseSafeCrossTabAuthSignal({
        type: 'AUTH_SIGNED_IN',
        timestamp: 1000,
        accessToken: 'secret_leak',
      })
    ).toBeNull();
    expect(
      parseSafeCrossTabAuthSignal({
        type: 'AUTH_SIGNED_IN',
        timestamp: 1000,
        email: 'student@iitb.ac.in',
      })
    ).toBeNull();

    // Same-tab echo is ignored
    await coordinator.handleCrossTabSignal({
      type: 'AUTH_SIGNED_IN',
      timestamp: 2000,
      tabId: 'tab_local_abc',
    });
    expect(coordinator.getSnapshot().supabaseSession).toBeNull();

    // Legitimate signal from another tab re-verifies with server; identical duplicate is deduplicated
    await coordinator.handleCrossTabSignal({
      type: 'AUTH_SIGNED_IN',
      timestamp: 3000,
      tabId: 'tab_other_xyz',
    });
    expect(coordinator.getSnapshot().supabaseSession?.uid).toBe('supa_cross_tab_1');

    // Cross-tab sign-out clears Supabase session cleanly
    await coordinator.handleCrossTabSignal({
      type: 'AUTH_SIGNED_OUT',
      timestamp: 4000,
      tabId: 'tab_other_xyz',
    });
    expect(coordinator.getSnapshot().supabaseSession).toBeNull();

    // 4. AuthFlowController ignores background null sync while interactive Google sign-in is busy
    let resolveGoogle!: (user: AuthenticatedUserSummary) => void;
    const mockAdapter: AuthProviderAdapter = {
      signInWithGoogle: () =>
        new Promise<AuthenticatedUserSummary>((resolve) => {
          resolveGoogle = resolve;
        }),
      signInWithEmail: async () => makeSupabaseSummary(),
      signUpWithEmail: async () => makeSupabaseSummary(),
      sendPasswordReset: async () => {},
      requestPhoneOtp: async () => ({ verificationSessionId: 'v1' }),
      verifyPhoneOtp: async () => makeSupabaseSummary(),
      signOut: async () => {},
    };
    const controller = new AuthFlowController(mockAdapter);
    const pendingSignIn = controller.signInWithGoogle();
    expect(controller.getState().status).toBe('authenticating_google');
    controller.syncExternalAuthUser(null);
    // Must stay authenticating_google and not reset to idle mid-sign-in
    expect(controller.getState().status).toBe('authenticating_google');
    resolveGoogle({
      uid: 'fb_live_1',
      email: 'live@iitb.ac.in',
      displayName: 'Live Student',
      phoneNumber: null,
      emailVerified: true,
      providerIds: ['google.com'],
      authProvider: 'firebase',
      hasFirebaseAuth: true,
      hasSupabaseSession: false,
      canAccessFirestoreDirectly: true,
    });
    await pendingSignIn;
    expect(controller.getState().status).toBe('authenticated');
    expect(controller.getState().user?.uid).toBe('fb_live_1');

    controller.dispose();
    coordinator.dispose();
  }, 5000);
});
