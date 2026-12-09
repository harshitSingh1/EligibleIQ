import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildFirebaseIdentity,
  buildGuestIdentity,
  buildSupabaseSessionIdentity,
  canPerformAdminFirestoreWrite,
  canPerformDirectFirestoreWrite,
  extractVerifiedFirebaseAdminRole,
  resolveCanonicalIdentity,
  toUiUserSummary,
} from '@/lib/auth/canonical-identity';
import {
  AuthenticatedUserSummary,
} from '@/lib/auth/auth-types';
import {
  applyAllSqlMigrations,
  createIsolatedPostgresInstance,
  executeWithRLSContext,
} from '@/lib/database';
import {
  resolveOrLinkUserIdentity,
} from '@/lib/auth/supabase-auth-server';
import {
  executeGuestToAccountMigration,
} from '@/lib/auth/guest-migration';
import {
  DEFAULT_STUDENT_PROFILE,
  TrackedApplication,
} from '@/lib/opportunities-data';

const SUPA_UUID_A = '11111111-2222-4333-8444-555555555551';
const SUPA_UUID_B = '11111111-2222-4333-8444-555555555552';
const SUPA_UUID_C = '11111111-2222-4333-8444-555555555553';
const SUPA_UUID_D = '11111111-2222-4333-8444-555555555554';

describe('Canonical Application Identity Model', () => {
  test('distinguishes guest, genuine Firebase user, and verified Supabase session without synthetic Firebase Users', () => {
    const guest = buildGuestIdentity();
    expect(guest.kind).toBe('guest');
    expect(guest.authenticated).toBe(false);
    expect(guest.canonicalUid).toBeNull();
    expect(guest.firebaseAuthUid).toBeNull();
    expect(guest.supabaseUserId).toBeNull();
    expect(guest.capabilities.hasFirebaseAuth).toBe(false);
    expect(guest.capabilities.hasSupabaseSession).toBe(false);
    expect(guest.capabilities.canAccessFirestoreDirectly).toBe(false);
    expect(guest.capabilities.canPerformAdminFirestoreActions).toBe(false);
    expect(toUiUserSummary(guest)).toBeNull();

    const firebaseIdentity = buildFirebaseIdentity({
      uid: 'fb_student_123',
      email: 'student@iitb.ac.in',
      displayName: 'Aarav Sharma',
      phoneNumber: null,
      emailVerified: true,
      providerData: [{ providerId: 'google.com' }],
    });
    expect(firebaseIdentity.kind).toBe('firebase');
    expect(firebaseIdentity.authenticated).toBe(true);
    expect(firebaseIdentity.canonicalUid).toBe('fb_student_123');
    expect(firebaseIdentity.firebaseAuthUid).toBe('fb_student_123');
    expect(firebaseIdentity.supabaseUserId).toBeNull();
    expect(firebaseIdentity.capabilities.hasFirebaseAuth).toBe(true);
    expect(firebaseIdentity.capabilities.hasSupabaseSession).toBe(false);
    expect(firebaseIdentity.capabilities.canAccessFirestoreDirectly).toBe(true);
    expect(firebaseIdentity.capabilities.canPerformAdminFirestoreActions).toBe(false);
    expect(firebaseIdentity.bridgeStatus).toBe('firebase_native');

    const supabaseSummary: AuthenticatedUserSummary = {
      uid: 'supa_11111111222243338444555555555551',
      supabaseUserId: SUPA_UUID_A,
      email: 'scholar@iitd.ac.in',
      displayName: 'Diya Patel',
      phoneNumber: null,
      emailVerified: true,
      providerIds: ['email_otp'],
      authProvider: 'supabase',
      hasFirebaseAuth: false,
      hasSupabaseSession: true,
      canAccessFirestoreDirectly: false,
    };
    const supabaseIdentity = buildSupabaseSessionIdentity(supabaseSummary);
    expect(supabaseIdentity.kind).toBe('supabase');
    expect(supabaseIdentity.authenticated).toBe(true);
    expect(supabaseIdentity.canonicalUid).toBe('supa_11111111222243338444555555555551');
    // Supabase session MUST NEVER claim a Firebase Auth UID or direct Firestore access
    expect(supabaseIdentity.firebaseAuthUid).toBeNull();
    expect(supabaseIdentity.supabaseUserId).toBe(SUPA_UUID_A);
    expect(supabaseIdentity.capabilities.hasFirebaseAuth).toBe(false);
    expect(supabaseIdentity.capabilities.hasSupabaseSession).toBe(true);
    expect(supabaseIdentity.capabilities.canAccessFirestoreDirectly).toBe(false);
    expect(supabaseIdentity.capabilities.canPerformAdminFirestoreActions).toBe(false);
    expect(supabaseIdentity.bridgeStatus).toBe('supabase_session_no_firebase_bridge');

    const uiSummary = toUiUserSummary(supabaseIdentity);
    expect(uiSummary?.uid).toBe(supabaseIdentity.canonicalUid);
    expect(uiSummary?.authProvider).toBe('supabase');
    expect(uiSummary?.hasFirebaseAuth).toBe(false);
    expect(uiSummary?.canAccessFirestoreDirectly).toBe(false);
  });

  test('fails safely to guest for unverified or malformed Supabase summaries', () => {
    const unverified = buildSupabaseSessionIdentity({
      uid: 'supa_11111111222243338444555555555551',
      supabaseUserId: SUPA_UUID_A,
      email: 'unverified@example.com',
      displayName: 'Unverified',
      phoneNumber: null,
      emailVerified: false,
      providerIds: ['email_otp'],
    });
    expect(unverified.kind).toBe('guest');
    expect(unverified.authenticated).toBe(false);

    const invalidUuid = buildSupabaseSessionIdentity({
      uid: 'supa_fake',
      supabaseUserId: 'not-a-uuid',
      email: 'fake@example.com',
      displayName: 'Fake',
      phoneNumber: null,
      emailVerified: true,
      providerIds: ['email_otp'],
    });
    expect(invalidUuid.kind).toBe('guest');
    expect(invalidUuid.authenticated).toBe(false);
  });

  test('prevents UI summaries, Supabase sessions, or hardcoded emails from granting Firestore or admin access', () => {
    // Even if a Supabase session uses a former bootstrap admin email, it cannot get Firestore or admin access
    const supabaseWithAdminEmail = resolveCanonicalIdentity({
      firebaseUser: null,
      supabaseSession: {
        uid: 'legacy_fb_admin_1',
        supabaseUserId: SUPA_UUID_A,
        email: 'sharshitsingh007@gmail.com',
        displayName: 'Admin Spoof',
        phoneNumber: null,
        emailVerified: true,
        providerIds: ['email_otp'],
      },
      verifiedFirebaseAdminRole: 'super_admin',
    });
    expect(supabaseWithAdminEmail.kind).toBe('supabase');
    expect(supabaseWithAdminEmail.capabilities.canAccessFirestoreDirectly).toBe(false);
    expect(supabaseWithAdminEmail.capabilities.canPerformAdminFirestoreActions).toBe(false);
    expect(canPerformDirectFirestoreWrite(supabaseWithAdminEmail, null)).toBe(false);
    expect(
      canPerformDirectFirestoreWrite(supabaseWithAdminEmail, 'legacy_fb_admin_1')
    ).toBe(false);
    expect(
      canPerformAdminFirestoreWrite(supabaseWithAdminEmail, 'legacy_fb_admin_1')
    ).toBe(false);

    // Genuine Firebase user with matching email but NO verified ID token admin claim is NOT an admin
    const firebaseWithoutAdminClaim = resolveCanonicalIdentity({
      firebaseUser: {
        uid: 'fb_user_1',
        email: 'sharshitsingh007@gmail.com',
        displayName: 'No Claim User',
        phoneNumber: null,
        emailVerified: true,
      },
      supabaseSession: null,
      verifiedFirebaseAdminRole: extractVerifiedFirebaseAdminRole({}),
    });
    expect(firebaseWithoutAdminClaim.capabilities.canAccessFirestoreDirectly).toBe(true);
    expect(firebaseWithoutAdminClaim.capabilities.canPerformAdminFirestoreActions).toBe(
      false
    );
    expect(canPerformDirectFirestoreWrite(firebaseWithoutAdminClaim, 'fb_user_1')).toBe(
      true
    );
    expect(
      canPerformDirectFirestoreWrite(firebaseWithoutAdminClaim, 'different_uid')
    ).toBe(false);
    expect(canPerformAdminFirestoreWrite(firebaseWithoutAdminClaim, 'fb_user_1')).toBe(
      false
    );

    // Genuine Firebase user WITH verified ID token admin claim and matching live UID IS authorized
    const verifiedRole = extractVerifiedFirebaseAdminRole({
      adminRole: 'super_admin',
    });
    const verifiedFirebaseAdmin = resolveCanonicalIdentity({
      firebaseUser: {
        uid: 'fb_admin_verified',
        email: 'ops@eligibleiq.in',
        displayName: 'Verified Admin',
        phoneNumber: null,
        emailVerified: true,
      },
      supabaseSession: null,
      verifiedFirebaseAdminRole: verifiedRole,
    });
    expect(verifiedFirebaseAdmin.capabilities.canPerformAdminFirestoreActions).toBe(true);
    expect(
      canPerformAdminFirestoreWrite(verifiedFirebaseAdmin, 'fb_admin_verified')
    ).toBe(true);
    expect(canPerformAdminFirestoreWrite(verifiedFirebaseAdmin, null)).toBe(false);
  });

  test('source files remove synthetic Firebase User creation, hardcoded admin email, and emailVerified ?? true fallback', () => {
    const providerSource = readFileSync(
      join(process.cwd(), 'components/FirebaseProvider.tsx'),
      'utf8'
    );
    expect(providerSource).not.toContain('toSyntheticFirebaseUser');
    expect(providerSource).not.toContain('const ADMIN_EMAIL');
    expect(providerSource).not.toContain('as unknown as User');

    const adapterSource = readFileSync(
      join(process.cwd(), 'lib/auth/firebase-auth-adapter.ts'),
      'utf8'
    );
    expect(adapterSource).not.toContain('emailVerified ?? true');
  });
});

describe('Server Identity Linking Consistency & Duplicate Prevention', () => {
  test('preserves verified identity mappings, blocks unsafe unverified email linking, and prevents provider ID mismatches & duplicates', async () => {
    const db = await createIsolatedPostgresInstance();
    await applyAllSqlMigrations(db);

    await executeWithRLSContext(db, { role: 'service_role' }, async (q) => {
      await q(
        `INSERT INTO public.profiles (firebase_uid, email, email_verified, display_name, primary_role, account_status)
         VALUES
           ('legacy_verified_uid', 'verified@iitk.ac.in', TRUE, 'Verified Student', 'student', 'active'),
           ('legacy_unverified_uid', 'unverified@iitk.ac.in', FALSE, 'Unverified Legacy', 'student', 'active'),
           ('legacy_suspended_uid', 'suspended@iitk.ac.in', TRUE, 'Suspended Account', 'student', 'suspended')`
      );
    });

    // 1. Linking verified incoming Supabase user to an existing VERIFIED active profile preserves UID & display name
    const linkedVerified = await resolveOrLinkUserIdentity(
      {
        supabaseUserId: SUPA_UUID_A,
        email: 'verified@iitk.ac.in',
        emailVerified: true,
        authMethod: 'email_otp',
      },
      db
    );
    expect(linkedVerified.isNewProfile).toBe(false);
    expect(linkedVerified.profile.firebase_uid).toBe('legacy_verified_uid');
    expect(linkedVerified.profile.display_name).toBe('Verified Student');
    expect(linkedVerified.identityLink.link_method).toBe('server_verified_email_match');

    // Repeat login with another auth method (google) for the SAME Supabase UUID does not create duplicate profiles
    const repeatLogin = await resolveOrLinkUserIdentity(
      {
        supabaseUserId: SUPA_UUID_A,
        email: 'verified@iitk.ac.in',
        emailVerified: true,
        authMethod: 'google',
      },
      db
    );
    expect(repeatLogin.isNewProfile).toBe(false);
    expect(repeatLogin.profile.firebase_uid).toBe('legacy_verified_uid');

    // 2. Unsafe email-based linking to an existing UNVERIFIED profile MUST be blocked (no linking, no duplicate)
    await expect(
      resolveOrLinkUserIdentity(
        {
          supabaseUserId: SUPA_UUID_B,
          email: 'unverified@iitk.ac.in',
          emailVerified: true,
          authMethod: 'email_otp',
        },
        db
      )
    ).rejects.toThrow(/Unsafe account linking blocked/);

    // Confirm no duplicate profile was created for unverified@iitk.ac.in
    const unverifiedCount = await executeWithRLSContext(
      db,
      { role: 'service_role' },
      async (q) => {
        const res = await q<{ count: string }>(
          `SELECT count(*)::text AS count FROM public.profiles WHERE lower(email) = 'unverified@iitk.ac.in'`
        );
        return Number(res.rows[0]?.count ?? 0);
      }
    );
    expect(unverifiedCount).toBe(1);

    // 3. Linking to a suspended/inactive profile MUST be blocked
    await expect(
      resolveOrLinkUserIdentity(
        {
          supabaseUserId: SUPA_UUID_C,
          email: 'suspended@iitk.ac.in',
          emailVerified: true,
          authMethod: 'email_otp',
        },
        db
      )
    ).rejects.toThrow(/not active/);

    // 4. Provider identifier mismatch: passing a verifiedLegacyFirebaseUid whose profile has a DIFFERENT email MUST fail
    await expect(
      resolveOrLinkUserIdentity(
        {
          supabaseUserId: SUPA_UUID_D,
          email: 'attacker@example.com',
          emailVerified: true,
          authMethod: 'google',
          verifiedLegacyFirebaseUid: 'legacy_verified_uid',
        },
        db
      )
    ).rejects.toThrow(/Identity conflict/);

    // 5. Unverified incoming email MUST always fail
    await expect(
      resolveOrLinkUserIdentity(
        {
          supabaseUserId: SUPA_UUID_D,
          email: 'brandnew@iitk.ac.in',
          emailVerified: false,
          authMethod: 'email_otp',
        },
        db
      )
    ).rejects.toThrow(/verified email/i);
  });
});

describe('Guest-to-Account Migration Preservation', () => {
  test('preserves guest profile, saved opportunities, and application history cleanly for Supabase and Firebase accounts', async () => {
    const guestProfile = {
      ...DEFAULT_STUDENT_PROFILE,
      displayName: 'Meera Nair',
      institution: 'NIT Trichy',
      skills: ['Python', 'Machine Learning'],
      followedPrograms: ['opp-isro-2026'],
    };
    const guestApps: TrackedApplication[] = [
      {
        id: 'guest_opp-isro-2026',
        userId: 'guest',
        opportunityId: 'opp-isro-2026',
        opportunityTitle: 'ISRO Summer Research Fellowship',
        organization: 'ISRO',
        category: 'Research Fellowships',
        deadline: '2026-12-01',
        officialUrl: 'https://www.isro.gov.in',
        stage: 'Saved',
        notes: 'Need faculty recommendation',
        reminderDate: '2026-11-25',
      },
    ];

    const supabaseUiSummary: AuthenticatedUserSummary = {
      uid: 'supa_11111111222243338444555555555551',
      supabaseUserId: SUPA_UUID_A,
      email: 'meera@nitt.edu',
      displayName: 'Meera Nair',
      phoneNumber: null,
      emailVerified: true,
      providerIds: ['email_otp'],
      authProvider: 'supabase',
      hasFirebaseAuth: false,
      hasSupabaseSession: true,
      canAccessFirestoreDirectly: false,
    };

    const result = await executeGuestToAccountMigration({
      authUser: supabaseUiSummary,
      guestProfile,
      guestApps,
      accountProfile: null,
      accountApps: [],
      persistAccountData: async () => {},
    });

    expect(result.mergedProfile.uid).toBe(supabaseUiSummary.uid);
    expect(result.mergedProfile.institution).toBe('NIT Trichy');
    expect(result.mergedProfile.skills).toEqual(['Python', 'Machine Learning']);
    expect(result.mergedProfile.followedPrograms).toEqual(['opp-isro-2026']);
    expect(result.mergedApps).toHaveLength(1);
    expect(result.mergedApps[0]?.opportunityId).toBe('opp-isro-2026');
    expect(result.mergedApps[0]?.userId).toBe(supabaseUiSummary.uid);
  });
});
