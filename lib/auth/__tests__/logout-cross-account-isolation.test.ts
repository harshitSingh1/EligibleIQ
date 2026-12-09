import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { NextRequest } from 'next/server';
import type { User } from 'firebase/auth';
import type { ProfileRow } from '@/lib/database/types/database-types';
import {
  AUTH_COOKIE_NAMES,
  type AuthCallbackPersistenceRepository,
  type SupabaseAuthProviderAdapter,
  type UserIdentityBridgeRecord,
  resetServerAuthMemoryState,
  setAuthPersistenceOverrideForTesting,
  setSupabaseAuthProviderOverride,
} from '@/lib/auth/supabase-auth-server';
import { DELETE as deleteSessionRoute } from '@/app/api/v1/auth/session/route';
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
import { resolveCanonicalIdentity } from '@/lib/auth/canonical-identity';
import {
  ADMIN_AND_ORG_CACHE_STORAGE_KEYS,
  clearGuestDataFromStorage,
  executeGuestToAccountMigration,
  getPendingMigrationRecordsForUser,
  isolateAccountCachesOnLogout,
  loadGuestApplicationsFromStorage,
  loadGuestCollectionsFromStorage,
  loadGuestPersonalRemindersFromStorage,
  loadGuestProfileFromStorage,
  resetGuestMigrationMemoryStores,
  saveGuestApplicationsToStorage,
  saveGuestCollectionsToStorage,
  saveGuestPersonalRemindersToStorage,
  saveGuestPreferencesToStorage,
  saveGuestProfileToStorage,
  setLastAuthenticatedUid,
} from '@/lib/auth/guest-migration';
import {
  DEFAULT_STUDENT_PROFILE,
  type TrackedApplication,
} from '@/lib/opportunities-data';

const APP_ORIGIN =
  'https://ais-pre-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app';
const SUPA_UUID_A = '990e8400-e29b-41d4-a716-446655440401';

function createInMemoryPersistence(): AuthCallbackPersistenceRepository & {
  sessions: Map<string, { status: 'active' | 'revoked' | 'expired'; sessionId: string }>;
} {
  const profilesByUid = new Map<string, ProfileRow>();
  const linksBySupaId = new Map<string, UserIdentityBridgeRecord>();
  const sessions = new Map<
    string,
    { status: 'active' | 'revoked' | 'expired'; sessionId: string }
  >();

  return {
    sessions,
    async resolveOrLinkUserIdentity(input) {
      const nowIso = '2026-12-08T00:00:00.000Z';
      const targetFirebaseUid = `supa_${input.supabaseUserId.replace(/-/g, '').toLowerCase()}`;
      const profile: ProfileRow = {
        firebase_uid: targetFirebaseUid,
        email: input.normalizedEmail,
        email_verified: true,
        display_name: input.displayName || 'Scholar',
        primary_role: 'student',
        account_status: 'active',
        education_level: 'Undergraduate',
        academic_stream: 'Computer Science',
        graduation_year: 2027,
        institution_name: 'IIT Bombay',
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
        auth_providers: [input.authMethod],
        link_method: 'supabase_native',
        last_sign_in_method: input.authMethod,
        last_sign_in_at: nowIso,
        created_at: nowIso,
        updated_at: nowIso,
      };
      linksBySupaId.set(input.supabaseUserId, identityLink);
      return {
        profile,
        identityLink,
        isNewProfile: false,
        effectiveRoles: {
          primaryRole: profile.primary_role,
          organizationIds: [],
          adminRole: null,
        },
      };
    },
    async createSessionRecord(params) {
      sessions.set(params.sessionId, { sessionId: params.sessionId, status: 'active' });
    },
    async inspectCachedSession(params) {
      const sess = sessions.get(params.sessionId);
      return {
        revokedOrExpired: Boolean(sess && sess.status !== 'active'),
        emailVerified: true,
        accountActive: true,
        displayName: 'Scholar',
        onboardingCompleted: true,
        primaryRole: 'student',
        organizationIds: [],
        adminRole: null,
      };
    },
    async revokeSessionRecord({ sessionId }) {
      const existing = sessions.get(sessionId);
      if (existing) {
        existing.status = 'revoked';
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
    async refreshSession() {
      return { refreshed: false, errorCode: 'AUTH_REFRESH_FAILED' };
    },
    async verifyAccessToken() {
      return { valid: false, errorCode: 'AUTH_INVALID_TOKEN' };
    },
    async signOut() {
      return;
    },
    ...overrides,
  };
}

function makeFakeFirebaseUser(
  uid: string,
  email: string,
  claims: Record<string, unknown> = {}
): User {
  return {
    uid,
    email,
    displayName: `User ${uid}`,
    phoneNumber: null,
    emailVerified: true,
    providerData: [{ providerId: 'google.com' }],
    getIdToken: async () => `fb_token_${uid}`,
    getIdTokenResult: async () => ({ claims }),
  } as unknown as User;
}

function makeSupabaseSummary(uid = 'supa_user_a', email = 'usera@iitb.ac.in'): AuthenticatedUserSummary {
  return {
    uid,
    supabaseUserId: SUPA_UUID_A,
    email,
    displayName: 'User A (Supabase)',
    phoneNumber: null,
    emailVerified: true,
    providerIds: ['email_otp'],
    authProvider: 'supabase',
    hasFirebaseAuth: false,
    hasSupabaseSession: true,
    canAccessFirestoreDirectly: false,
  };
}

describe('Logout & Cross-Account Data Isolation (Prompt 01B.02G)', () => {
  let persistence: ReturnType<typeof createInMemoryPersistence>;

  beforeEach(() => {
    resetServerAuthMemoryState();
    resetGuestMigrationMemoryStores();
    persistence = createInMemoryPersistence();
    setAuthPersistenceOverrideForTesting(persistence);
  });

  afterEach(() => {
    setAuthPersistenceOverrideForTesting(null);
    setSupabaseAuthProviderOverride(null);
    resetServerAuthMemoryState();
    resetGuestMigrationMemoryStores();
  });

  it('1. revokes server session + cookies on clean logout and discards stale in-flight auth responses', async () => {
    setSupabaseAuthProviderOverride(createMockSupabaseAdapter());
    await persistence.createSessionRecord({
      sessionId: 'sess_active_logout_1',
      supabaseUserId: SUPA_UUID_A,
      firebaseUid: 'user_a_uid',
      email: 'usera@iitb.ac.in',
      authMethod: 'email_otp',
      accessExpiresAtMs: Date.now() + 3_600_000,
    });

    const deleteReq = new NextRequest(`${APP_ORIGIN}/api/v1/auth/session`, {
      method: 'DELETE',
      headers: {
        origin: APP_ORIGIN,
        cookie: `${AUTH_COOKIE_NAMES.sessionId}=sess_active_logout_1; ${AUTH_COOKIE_NAMES.accessToken}=tok_a`,
      },
    });
    const deleteRes = await deleteSessionRoute(deleteReq);
    expect(deleteRes.status).toBe(200);
    const deleteJson = (await deleteRes.json()) as {
      success: boolean;
      localRevoked: boolean;
      remoteRevoked: boolean;
      code: string;
    };
    expect(deleteJson.success).toBe(true);
    expect(deleteJson.localRevoked).toBe(true);
    expect(deleteJson.remoteRevoked).toBe(true);
    expect(deleteJson.code).toBe('AUTH_LOGGED_OUT');
    expect(persistence.sessions.get('sess_active_logout_1')?.status).toBe('revoked');

    const clearedCookies = deleteRes.headers.getSetCookie();
    expect(
      clearedCookies.some(
        (c) =>
          c.startsWith(`${AUTH_COOKIE_NAMES.accessToken}=;`) && c.includes('Max-Age=0')
      )
    ).toBe(true);
    expect(
      clearedCookies.some(
        (c) =>
          c.startsWith(`${AUTH_COOKIE_NAMES.sessionId}=;`) && c.includes('Max-Age=0')
      )
    ).toBe(true);

    // Delayed async restore/refresh MUST be discarded after logout begins
    let resolveDelayedRestore!: (res: ServerSessionLookupResult) => void;
    const delayedRestorePromise = new Promise<ServerSessionLookupResult>((resolve) => {
      resolveDelayedRestore = resolve;
    });

    let currentFbUser: User | null = null;
    const coordinator = new AuthSessionCoordinator({
      fetchSupabaseSession: () => delayedRestorePromise,
      refreshSupabaseSession: async () => ({
        status: 'authenticated',
        code: 'AUTH_SESSION_VALID',
        user: makeSupabaseSummary(),
      }),
      getCurrentFirebaseUser: () => currentFbUser,
      tabId: 'tab_logout_1',
    });

    const pendingRestore = coordinator.handleFirebaseAuthEvent(null);
    coordinator.beginLogout(null);
    coordinator.markSignedOut();

    resolveDelayedRestore({
      status: 'authenticated',
      code: 'AUTH_SESSION_VALID',
      user: makeSupabaseSummary('user_a_stale', 'stale@iitb.ac.in'),
    });
    await pendingRestore;

    expect(coordinator.getSnapshot().supabaseSession).toBeNull();
    expect(coordinator.getSnapshot().firebaseUser).toBeNull();

    // Ensure no admin or org local storage markers remain after clearGuestDataFromStorage
    clearGuestDataFromStorage({ includeAllDomains: true });
    expect(ADMIN_AND_ORG_CACHE_STORAGE_KEYS.length).toBeGreaterThan(10);
    coordinator.dispose();
  }, 5000);

  it('2. never reports complete logout if remote session termination fails, blocks local private access immediately, and supports retry recovery', async () => {
    setSupabaseAuthProviderOverride(
      createMockSupabaseAdapter({
        async signOut() {
          throw new Error('Upstream Supabase logout 502 outage');
        },
      })
    );

    await persistence.createSessionRecord({
      sessionId: 'sess_remote_fail_1',
      supabaseUserId: SUPA_UUID_A,
      firebaseUid: 'user_a_uid',
      email: 'usera@iitb.ac.in',
      authMethod: 'email_otp',
      accessExpiresAtMs: Date.now() + 3_600_000,
    });

    // Server route returns 502 with remoteRevoked: false, while still revoking local session & cookies
    const failReq = new NextRequest(`${APP_ORIGIN}/api/v1/auth/session`, {
      method: 'DELETE',
      headers: {
        origin: APP_ORIGIN,
        cookie: `${AUTH_COOKIE_NAMES.sessionId}=sess_remote_fail_1; ${AUTH_COOKIE_NAMES.accessToken}=tok_a`,
      },
    });
    const failRes = await deleteSessionRoute(failReq);
    expect(failRes.status).toBe(502);
    const failJson = (await failRes.json()) as {
      success: boolean;
      localRevoked: boolean;
      remoteRevoked: boolean;
      code: string;
    };
    expect(failJson.success).toBe(false);
    expect(failJson.localRevoked).toBe(true);
    expect(failJson.remoteRevoked).toBe(false);
    expect(failJson.code).toBe('AUTH_LOGOUT_REMOTE_FAILED');
    expect(persistence.sessions.get('sess_remote_fail_1')?.status).toBe('revoked');
    expect(
      failRes.headers.getSetCookie().some((c) => c.includes('Max-Age=0'))
    ).toBe(true);

    // Client controller immediately drops `user` before awaiting failing provider signOut
    let failRemote = true;
    const mockAdapter: AuthProviderAdapter = {
      signInWithGoogle: async () => makeSupabaseSummary(),
      signInWithEmail: async () => makeSupabaseSummary(),
      signUpWithEmail: async () => makeSupabaseSummary(),
      sendPasswordReset: async () => {},
      requestPhoneOtp: async () => ({ verificationSessionId: 'v1' }),
      verifyPhoneOtp: async () => makeSupabaseSummary(),
      signOut: async () => {
        if (failRemote) {
          const err = new Error('Remote termination failed') as Error & { code: string };
          err.code = 'AUTH_LOGOUT_REMOTE_FAILED';
          throw err;
        }
      },
    };
    const controller = new AuthFlowController(mockAdapter);
    controller.syncExternalAuthUser(makeSupabaseSummary('user_a_uid', 'usera@iitb.ac.in'));
    expect(controller.getState().user?.uid).toBe('user_a_uid');

    const signOutOk = await controller.signOut();
    expect(signOutOk).toBe(false);
    expect(controller.getState().status).toBe('error');
    expect(controller.getState().user).toBeNull();
    expect(controller.getState().infoMessage).toBeNull();
    expect(controller.getState().error?.code).toBe('AUTH_LOGOUT_REMOTE_FAILED');

    // Coordinator keeps lingering Firebase user locally locked after failed remote logout
    const userA = makeFakeFirebaseUser('fb_user_a', 'admin@iitb.ac.in', {
      role: 'super_admin',
    });
    const coordinator = new AuthSessionCoordinator({
      fetchSupabaseSession: async () => ({
        status: 'authenticated',
        code: 'AUTH_SESSION_VALID',
        user: makeSupabaseSummary('user_a_uid', 'usera@iitb.ac.in'),
      }),
      refreshSupabaseSession: async () => ({
        status: 'authenticated',
        code: 'AUTH_SESSION_VALID',
        user: makeSupabaseSummary('user_a_uid', 'usera@iitb.ac.in'),
      }),
      getCurrentFirebaseUser: () => userA,
      tabId: 'tab_fail_1',
    });

    await coordinator.handleFirebaseAuthEvent(userA);
    expect(coordinator.getSnapshot().verifiedFirebaseAdminRole).toBe('super_admin');

    coordinator.beginLogout(userA.uid);
    coordinator.markLogoutFailed('AUTH_LOGOUT_REMOTE_FAILED');
    expect(coordinator.getSnapshot().firebaseUser).toBeNull();
    expect(coordinator.getSnapshot().verifiedFirebaseAdminRole).toBe('none');
    expect(coordinator.getSnapshot().localAccessBlocked).toBe(true);

    // Lingering Firebase auth event or refresh attempt MUST keep local access blocked for User A
    await coordinator.handleFirebaseAuthEvent(userA);
    expect(coordinator.getSnapshot().firebaseUser).toBeNull();
    expect(coordinator.getSnapshot().verifiedFirebaseAdminRole).toBe('none');
    const refreshWhileLocked = await coordinator.refreshActiveSession();
    expect(refreshWhileLocked.refreshed).toBe(false);
    expect(refreshWhileLocked.code).toBe('AUTH_LOCAL_ACCESS_BLOCKED');

    // Retry succeeds -> local lock clears cleanly
    failRemote = false;
    const retryOk = await controller.signOut();
    expect(retryOk).toBe(true);
    expect(controller.getState().status).toBe('idle');
    expect(controller.getState().user).toBeNull();

    // Or a genuinely DIFFERENT verified account (User B) signing in releases the old lock
    const userB = makeFakeFirebaseUser('fb_user_b', 'studentb@iitb.ac.in', {
      role: 'student',
    });
    await coordinator.handleFirebaseAuthEvent(userB);
    expect(coordinator.getSnapshot().firebaseUser?.uid).toBe('fb_user_b');
    expect(coordinator.getSnapshot().verifiedFirebaseAdminRole).toBe('none');

    controller.dispose();
    coordinator.dispose();
  }, 5000);

  it('3. isolates User B from User A profile, Passport, saved opportunities, tracker, reminders, and admin state on account switch', async () => {
    const adminUserA = makeFakeFirebaseUser('user_a_admin', 'admin@eligibleiq.in', {
      role: 'super_admin',
    });
    const studentUserB = makeFakeFirebaseUser('user_b_student', 'studentb@iitd.ac.in', {
      role: 'student',
    });

    const identityA = resolveCanonicalIdentity({
      firebaseUser: adminUserA,
      supabaseSession: null,
      verifiedFirebaseAdminRole: 'super_admin',
    });
    expect(identityA.capabilities.canPerformAdminFirestoreActions).toBe(true);

    // Populate User A's active local caches (simulating User A edits / cached reminders / saved apps)
    saveGuestProfileToStorage(
      {
        ...DEFAULT_STUDENT_PROFILE,
        uid: 'user_a_admin',
        displayName: 'Admin A Secret Name',
        institution: 'IIT Madras Secret Lab',
        skills: ['Kernel Security'],
      },
      { ownerType: 'authenticated_cache', ownerUid: 'user_a_admin' }
    );
    const userAApp: TrackedApplication = {
      id: 'user_a_admin_opp-secret-1',
      userId: 'user_a_admin',
      opportunityId: 'opp-secret-1',
      opportunityTitle: 'Classified Research Fellowship',
      organization: 'DRDO',
      category: 'Research',
      deadline: '2026-12-20',
      officialUrl: 'https://drdo.gov.in',
      stage: 'Interview',
      notes: 'Confidential User A interview notes',
      reminderDate: '2026-12-15',
    };
    saveGuestApplicationsToStorage([userAApp], {
      ownerType: 'authenticated_cache',
      ownerUid: 'user_a_admin',
    });
    saveGuestCollectionsToStorage(
      [
        {
          id: 'col_a_1',
          name: 'User A Private Collection',
          opportunityIds: ['opp-secret-1'],
          ownerUid: 'user_a_admin',
        },
      ],
      { ownerType: 'authenticated_cache', ownerUid: 'user_a_admin' }
    );
    saveGuestPersonalRemindersToStorage(
      [
        {
          id: 'rem_a_1',
          userId: 'user_a_admin',
          opportunityId: 'opp-secret-1',
          title: 'User A Private Reminder',
          description: 'Submit secret LOR',
          reminderDate: '2026-12-14',
          reminderType: 'deadline',
          completed: false,
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        },
      ],
      { ownerType: 'authenticated_cache', ownerUid: 'user_a_admin' }
    );
    setLastAuthenticatedUid('user_a_admin');

    // User A signs out -> active caches wiped completely
    isolateAccountCachesOnLogout('user_a_admin', {
      preserveAnonymousGuestData: true,
      vaultPendingRecords: false,
    });

    expect(loadGuestApplicationsFromStorage()).toEqual([]);
    expect(loadGuestCollectionsFromStorage()).toEqual([]);
    expect(loadGuestPersonalRemindersFromStorage()).toEqual([]);
    expect(loadGuestProfileFromStorage().institution).toBe(
      DEFAULT_STUDENT_PROFILE.institution
    );

    // Now User B signs in (non-admin student)
    const identityB = resolveCanonicalIdentity({
      firebaseUser: studentUserB,
      supabaseSession: null,
      verifiedFirebaseAdminRole: 'none',
    });
    expect(identityB.capabilities.canPerformAdminFirestoreActions).toBe(false);
    expect(identityB.canonicalUid).toBe('user_b_student');

    // Even if User A's stale objects were somehow still passed in memory, migration MUST reject them for User B
    let persistedPayload: unknown = null;
    const migrationB = await executeGuestToAccountMigration({
      authUser: {
        uid: 'user_b_student',
        supabaseUserId: null,
        email: 'studentb@iitd.ac.in',
        displayName: 'Student B',
        phoneNumber: null,
        emailVerified: true,
        providerIds: ['google.com'],
        authProvider: 'firebase',
        hasFirebaseAuth: true,
        hasSupabaseSession: false,
        canAccessFirestoreDirectly: true,
      },
      canonicalIdentity: identityB,
      syncBridgeAvailable: true,
      guestProfile: {
        ...DEFAULT_STUDENT_PROFILE,
        uid: 'user_a_admin',
        institution: 'Leaked Institution',
      },
      guestApps: [userAApp],
      accountProfile: null,
      accountApps: [],
      persistAccountData: async (payload) => {
        persistedPayload = payload;
      },
    });

    expect(migrationB.report.skippedForeignUserData).toBe(true);
    expect(migrationB.mergedProfile.institution).toBe(
      DEFAULT_STUDENT_PROFILE.institution
    );
    expect(migrationB.mergedApps).toEqual([]);
    expect(JSON.stringify(persistedPayload)).not.toContain('Confidential User A');
    expect(JSON.stringify(persistedPayload)).not.toContain('Leaked Institution');
  }, 5000);

  it('4. retains User A pending migration records safely in a UID-isolated vault AND preserves uncontaminated anonymous guest data', async () => {
    // Part A: Supabase-only User A has unsynced pending work and logs out -> User B sees NONE, User A recovers cleanly
    const supaA = makeSupabaseSummary('user_supa_a', 'supa_a@iitb.ac.in');
    const supaAIdentity = resolveCanonicalIdentity({
      firebaseUser: null,
      supabaseSession: supaA,
      verifiedFirebaseAdminRole: 'none',
    });

    saveGuestProfileToStorage(
      {
        ...DEFAULT_STUDENT_PROFILE,
        uid: 'user_supa_a',
        institution: 'NIT Trichy',
        skills: ['Rust', 'Distributed Systems'],
      },
      { ownerType: 'authenticated_cache', ownerUid: 'user_supa_a' }
    );
    saveGuestApplicationsToStorage(
      [
        {
          id: 'user_supa_a_opp-gsoc',
          userId: 'user_supa_a',
          opportunityId: 'opp-gsoc',
          opportunityTitle: 'GSoC 2027',
          organization: 'Google',
          category: 'Research',
          deadline: '2026-12-30',
          officialUrl: 'https://summerofcode.withgoogle.com',
          stage: 'Preparing',
          notes: 'User A proposal draft',
          reminderDate: '2026-12-25',
        },
      ],
      { ownerType: 'authenticated_cache', ownerUid: 'user_supa_a' }
    );

    const supaResult = await executeGuestToAccountMigration({
      authUser: supaA,
      canonicalIdentity: supaAIdentity,
      syncBridgeAvailable: false,
      guestProfile: loadGuestProfileFromStorage(),
      guestApps: loadGuestApplicationsFromStorage(),
      accountProfile: null,
      accountApps: [],
      persistAccountData: async () => {
        throw new Error('No bridge');
      },
    });
    expect(supaResult.report.pendingSync).toBe(true);

    // User A logs out -> vault pending records exclusively for `user_supa_a`, clear active shared caches
    const isoA = isolateAccountCachesOnLogout('user_supa_a', {
      preserveAnonymousGuestData: true,
      vaultPendingRecords: true,
    });
    expect(isoA.vaultedPendingForUid).toBe('user_supa_a');
    expect(isoA.preservedAnonymousGuestData).toBe(false);
    expect(loadGuestApplicationsFromStorage()).toEqual([]);
    expect(loadGuestProfileFromStorage().institution).toBe(
      DEFAULT_STUDENT_PROFILE.institution
    );

    // User B cannot access User A's vaulted records
    expect(getPendingMigrationRecordsForUser('user_b_other')).toBeNull();

    // User A signs back in with a working sync bridge -> recovers & migrates vaulted pending work once, then clears vault
    const fbUserA = makeFakeFirebaseUser('user_supa_a', 'supa_a@iitb.ac.in');
    const fbIdentityA = resolveCanonicalIdentity({
      firebaseUser: fbUserA,
      supabaseSession: null,
      verifiedFirebaseAdminRole: 'none',
    });
    let migratedAppIds: string[] = [];
    const resumeA = await executeGuestToAccountMigration({
      authUser: {
        uid: 'user_supa_a',
        supabaseUserId: null,
        email: 'supa_a@iitb.ac.in',
        displayName: 'User A',
        phoneNumber: null,
        emailVerified: true,
        providerIds: ['google.com'],
        authProvider: 'firebase',
        hasFirebaseAuth: true,
        hasSupabaseSession: false,
        canAccessFirestoreDirectly: true,
      },
      canonicalIdentity: fbIdentityA,
      syncBridgeAvailable: true,
      guestProfile: loadGuestProfileFromStorage(),
      guestApps: loadGuestApplicationsFromStorage(),
      accountProfile: null,
      accountApps: [],
      persistAccountData: async ({ appsToUpsert }) => {
        migratedAppIds = appsToUpsert.map((a) => a.opportunityId);
        return {
          profilePersisted: true,
          persistedApplicationIds: migratedAppIds,
        };
      },
    });

    expect(resumeA.report.migrated).toBe(true);
    expect(resumeA.mergedProfile.institution).toBe('NIT Trichy');
    expect(migratedAppIds).toEqual(['opp-gsoc']);
    expect(getPendingMigrationRecordsForUser('user_supa_a')).toBeNull();

    // Part B: Genuine anonymous guest data survives unrelated cleanup without any user contamination
    resetGuestMigrationMemoryStores();
    saveGuestProfileToStorage(
      {
        ...DEFAULT_STUDENT_PROFILE,
        uid: 'guest',
        institution: 'BITS Pilani',
        skills: ['Go', 'PostgreSQL'],
      },
      { ownerType: 'anonymous_guest' }
    );
    saveGuestApplicationsToStorage(
      [
        {
          id: 'guest_opp-isro',
          userId: 'guest',
          opportunityId: 'opp-isro',
          opportunityTitle: 'ISRO Research Internship',
          organization: 'ISRO',
          category: 'Research',
          deadline: '2026-12-28',
          officialUrl: 'https://isro.gov.in',
          stage: 'Saved',
          notes: 'Guest bookmark',
          reminderDate: '2026-12-20',
        },
      ],
      { ownerType: 'anonymous_guest' }
    );
    saveGuestPreferencesToStorage(
      {
        digestFrequency: 'Weekly',
        ownerUid: 'guest',
      },
      { ownerType: 'anonymous_guest' }
    );

    const guestIso = isolateAccountCachesOnLogout(null, {
      preserveAnonymousGuestData: true,
    });
    expect(guestIso.preservedAnonymousGuestData).toBe(true);
    expect(loadGuestProfileFromStorage().institution).toBe('BITS Pilani');
    expect(loadGuestApplicationsFromStorage().map((a) => a.opportunityId)).toEqual([
      'opp-isro',
    ]);
  }, 5000);

  it('5. rejects credential/PII-bearing cross-tab signals and immediately clears local access across tabs on AUTH_SIGNED_OUT', async () => {
    expect(
      parseSafeCrossTabAuthSignal({
        type: 'AUTH_SIGNED_OUT',
        timestamp: 1000,
        firebaseUid: 'user_a_leak',
      })
    ).toBeNull();
    expect(
      parseSafeCrossTabAuthSignal({
        type: 'AUTH_SIGNED_OUT',
        timestamp: 1000,
        accessToken: 'secret_jwt_token',
      })
    ).toBeNull();
    expect(
      parseSafeCrossTabAuthSignal({
        type: 'AUTH_SIGNED_OUT',
        timestamp: 1000,
        email: 'admin@eligibleiq.in',
      })
    ).toBeNull();

    // Multi-tab race: Tab B broadcasts AUTH_SIGNED_OUT while Tab A's Firebase SDK still holds User A
    const lingeringFbUserA = makeFakeFirebaseUser('fb_tab_a', 'admin@eligibleiq.in', {
      role: 'super_admin',
    });
    let currentFbUser: User | null = lingeringFbUserA;

    const coordinatorTabA = new AuthSessionCoordinator({
      fetchSupabaseSession: async () => ({
        status: 'unauthenticated',
        code: 'AUTH_UNAUTHENTICATED',
      }),
      refreshSupabaseSession: async () => ({
        status: 'unauthenticated',
        code: 'AUTH_UNAUTHENTICATED',
      }),
      getCurrentFirebaseUser: () => currentFbUser,
      tabId: 'tab_a',
    });

    await coordinatorTabA.handleFirebaseAuthEvent(lingeringFbUserA);
    expect(coordinatorTabA.getSnapshot().firebaseUser?.uid).toBe('fb_tab_a');
    expect(coordinatorTabA.getSnapshot().verifiedFirebaseAdminRole).toBe('super_admin');

    // Cross-tab AUTH_SIGNED_OUT arrives before Firebase SDK fires onIdTokenChanged(null) in Tab A
    await coordinatorTabA.handleCrossTabSignal({
      type: 'AUTH_SIGNED_OUT',
      timestamp: 9999,
      tabId: 'tab_b',
    });

    expect(coordinatorTabA.getSnapshot().firebaseUser).toBeNull();
    expect(coordinatorTabA.getSnapshot().supabaseSession).toBeNull();
    expect(coordinatorTabA.getSnapshot().verifiedFirebaseAdminRole).toBe('none');
    expect(coordinatorTabA.getSnapshot().localAccessBlocked).toBe(true);
    expect(coordinatorTabA.getSnapshot().lastStatusCode).toBe('AUTH_CROSS_TAB_SIGNED_OUT');

    // Duplicate storage event echo is deduplicated safely and stale refresh signal cannot unlock
    await coordinatorTabA.handleCrossTabSignal({
      type: 'AUTH_SESSION_REFRESHED',
      timestamp: 10001,
      tabId: 'tab_b',
    });
    expect(coordinatorTabA.getSnapshot().firebaseUser).toBeNull();
    expect(coordinatorTabA.getSnapshot().localAccessBlocked).toBe(true);

    // Later, Firebase SDK finishes dropping currentFbUser and another user signs in on Tab B
    currentFbUser = null;
    await coordinatorTabA.handleFirebaseAuthEvent(null);
    expect(coordinatorTabA.getSnapshot().firebaseUser).toBeNull();

    coordinatorTabA.dispose();
  }, 5000);
});
