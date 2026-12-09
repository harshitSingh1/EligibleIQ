import { afterEach, describe, expect, it } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NextRequest } from 'next/server';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { POST as otpVerifyPost } from '@/app/api/v1/auth/otp/verify/route';
import {
  DELETE as sessionDelete,
  GET as sessionGet,
  POST as sessionPost,
} from '@/app/api/v1/auth/session/route';
import {
  GET as adminRolesGet,
  POST as adminRolesPost,
} from '@/app/api/v1/admin/roles/route';
import {
  resetServerAuthMemoryState,
  resolveOrLinkUserIdentity,
  setAuthPersistenceOverrideForTesting,
  setSupabaseAuthProviderOverride,
  type SupabaseAuthProviderAdapter,
} from '@/lib/auth/supabase-auth-server';
import { createDeterministicAuthPersistenceRepository } from '@/lib/auth/__tests__/test-auth-persistence';
import {
  createInMemoryAdminRoleRepositoryForTesting,
  setAdminRoleRegistryOverrideForTesting,
} from '@/lib/backend/auth/admin-role-registry';
import {
  setRequestAuthOverridesForTesting,
  verifyRequestAuthToken,
} from '@/lib/backend/auth/request-auth';

const ROOT = process.cwd();
const MIGRATION_0023_PATH = join(
  ROOT,
  'supabase',
  'migrations',
  '0023_identity_and_admin_security.sql'
);

function encodeSegment(obj: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(obj), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function makeJwt(sub: string, extraPayload: Record<string, unknown> = {}): string {
  return `${encodeSegment({ alg: 'RS256', typ: 'JWT' })}.${encodeSegment({
    iss: 'https://securetoken.google.com/maukaloop',
    sub,
    iat: 1_760_000_000,
    exp: 1_760_003_600,
    ...extraPayload,
  })}.validSig01b05c02a`;
}

function assertNoLeakedSecrets(payload: unknown): void {
  const serialized = JSON.stringify(payload);
  expect(serialized).not.toContain('accessToken');
  expect(serialized).not.toContain('refreshToken');
  expect(serialized).not.toContain('access_token_hash');
  expect(serialized).not.toContain('refresh_token_hash');
  expect(serialized).not.toContain('supa_access_');
  expect(serialized).not.toContain('supa_refresh_');
}

describe('Prompt 01B.05C.02A — Static SQL Security Migration Verification (Not Live PostgreSQL Execution)', () => {
  it('adds forward-only transactional migration 0023 without removing historical migrations 0001-0022', () => {
    expect(existsSync(MIGRATION_0023_PATH)).toBe(true);
    expect(
      existsSync(join(ROOT, 'supabase', 'migrations', '0021_durable_auth_persistence.sql'))
    ).toBe(true);
    expect(
      existsSync(join(ROOT, 'supabase', 'migrations', '0022_protect_auth_session_ledger.sql'))
    ).toBe(true);

    const sql = readFileSync(MIGRATION_0023_PATH, 'utf8');
    expect(sql.trimStart()).toContain('BEGIN;');
    expect(sql.trimEnd()).toMatch(/COMMIT;\s*$/);
    // Non-destructive guard: must never truncate or drop historical domain tables
    expect(sql).not.toMatch(/DROP\s+TABLE/i);
    expect(sql).not.toMatch(/TRUNCATE\s+/i);
  });

  it('SB-CRIT-01: eliminates profiles.primary_role admin bypasses and enforces explicit TO role scopes on 0019/0020 policies', () => {
    const sql = readFileSync(MIGRATION_0023_PATH, 'utf8');
    const sqlExecutableOnly = sql
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n');

    // No executable statement, policy, or admin helper in 0023 may evaluate primary_role = 'admin'
    expect(sqlExecutableOnly).not.toMatch(/primary_role\s*=\s*'admin'/i);

    // is_active_platform_admin joins platform_admins + profiles and enforces active/unrevoked invariants
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.is_active_platform_admin');
    expect(sql).toContain('SET search_path = pg_catalog, public');
    expect(sql).toContain("pa.status = 'active'");
    expect(sql).toContain('pa.revoked_at IS NULL');
    expect(sql).toContain("p.account_status = 'active'");
    expect(sql).toContain('lower(pa.email) = lower(p.email)');

    // Replaces all 0019/0020 policies with explicit TO role clauses
    for (const legacyPolicy of [
      'p_ingestion_health_admin',
      'p_system_health_admin',
      'p_student_subscriptions_owner',
      'p_student_subscriptions_admin',
      'p_sponsored_placements_read_all',
      'p_sponsored_placements_admin',
      'p_pricing_experiments_admin',
    ]) {
      expect(sql).toContain(`DROP POLICY IF EXISTS ${legacyPolicy} ON`);
    }

    expect(sql).toContain('CREATE POLICY p_ingestion_health_admin_select ON public.ingestion_health_logs');
    expect(sql).toContain('CREATE POLICY p_system_health_admin_select ON public.system_health_snapshots');
    expect(sql).toContain('CREATE POLICY p_student_subscriptions_owner ON public.student_subscriptions');
    expect(sql).toContain('AND public.is_active_student_account()');
    expect(sql).toContain('CREATE POLICY p_sponsored_placements_read_all ON public.sponsored_placements');
    expect(sql).toContain('FOR SELECT TO anon, authenticated');
    expect(sql).toContain('CREATE POLICY p_pricing_experiments_admin_select ON public.pricing_experiments');

    // platform_admins client writes are revoked and protected by last-super-admin trigger
    expect(sql).toContain('DROP POLICY IF EXISTS platform_admins_super_admin_write_policy ON public.platform_admins;');
    expect(sql).toContain('CREATE POLICY platform_admins_service_role_all ON public.platform_admins');
    expect(sql).toContain('REVOKE ALL PRIVILEGES ON TABLE public.platform_admins FROM PUBLIC, anon, authenticated;');
    expect(sql).toContain('CREATE TRIGGER trg_platform_admins_protect_last_super_admin');
    expect(sql).toContain("RAISE EXCEPTION 'Cannot remove or demote the last active super_admin';");
  });

  it('SB-CRIT-02: locks down privileged columns on public.profiles via column grants, trigger guard, and tight RLS', () => {
    const sql = readFileSync(MIGRATION_0023_PATH, 'utf8');

    expect(sql).toContain('ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;');
    expect(sql).toContain('REVOKE ALL PRIVILEGES ON TABLE public.profiles FROM PUBLIC, anon, authenticated;');
    expect(sql).toContain("'REVOKE ALL PRIVILEGES (%I) ON TABLE public.profiles FROM PUBLIC, anon, authenticated'");
    expect(sql).toContain('GRANT SELECT ON TABLE public.profiles TO authenticated;');

    // Extract GRANT INSERT (...) and GRANT UPDATE (...) blocks on public.profiles
    const insertMatch = sql.match(/GRANT INSERT \(([\s\S]*?)\) ON TABLE public\.profiles TO authenticated;/);
    expect(insertMatch).not.toBeNull();
    expect(insertMatch![1]).not.toContain('email_verified');

    const updateMatch = sql.match(/GRANT UPDATE \(([\s\S]*?)\) ON TABLE public\.profiles TO authenticated;/);
    expect(updateMatch).not.toBeNull();
    const updateCols = updateMatch![1];
    for (const forbiddenUpdateCol of [
      'firebase_uid',
      'email',
      'email_verified',
      'primary_role',
      'account_status',
      'created_at',
    ]) {
      expect(updateCols).not.toMatch(new RegExp(`\\b${forbiddenUpdateCol}\\b`));
    }
    expect(updateCols).toContain('display_name');
    expect(updateCols).toContain('extended_passport_json');

    // Trigger prevents anon/authenticated self-elevation or email/status tampering
    expect(sql).toContain('CREATE TRIGGER trg_profiles_protect_privileged_fields');
    expect(sql).toContain("IF current_user IN ('anon', 'authenticated') THEN");
    expect(sql).toContain('NEW.email_verified IS TRUE');
    expect(sql).toContain('NEW.email IS DISTINCT FROM OLD.email');
    expect(sql).toContain('NEW.primary_role IS DISTINCT FROM OLD.primary_role');
    expect(sql).toContain('NEW.account_status IS DISTINCT FROM OLD.account_status');

    // Insert policy requires student role, active status, unverified default, and verified email match
    expect(sql).toContain('CREATE POLICY profiles_insert_self_policy ON public.profiles');
    expect(sql).toContain("AND primary_role = 'student'");
    expect(sql).toContain("AND account_status = 'active'");
    expect(sql).toContain('AND email_verified = FALSE');
    expect(sql).toContain('AND lower(trim(email)) = public.app_current_user_email()');
  });

  it('SB-HIGH-03, SB-CRIT-03 & SB-MED-02: removes unlinked UUID fallback, requires verified email in JWT claims, and revokes bridge RPC from clients', () => {
    const sql = readFileSync(MIGRATION_0023_PATH, 'utf8');

    // app_current_user_email() and app_current_supabase_user_id() check email_verified in JWT claims mode
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.app_current_supabase_user_id()');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.app_current_user_email()');
    expect(sql).toContain("IF lower(coalesce(claims_json ->> 'email_verified', '')) <> 'true' THEN");

    // resolve_firebase_uid_from_supabase_uuid pins search_path and revokes PUBLIC/anon/authenticated EXECUTE
    expect(sql).toContain(
      'CREATE OR REPLACE FUNCTION public.resolve_firebase_uid_from_supabase_uuid(p_supabase_uid UUID)'
    );
    expect(sql).toContain(
      'REVOKE ALL ON FUNCTION public.resolve_firebase_uid_from_supabase_uuid(UUID) FROM PUBLIC, anon, authenticated;'
    );
    expect(sql).toContain(
      'GRANT EXECUTE ON FUNCTION public.resolve_firebase_uid_from_supabase_uuid(UUID) TO service_role;'
    );

    // Extract app_current_firebase_uid() body and verify no raw UUID fallback exists
    const uidFnMatch = sql.match(
      /CREATE OR REPLACE FUNCTION public\.app_current_firebase_uid\(\)[\s\S]*?RETURNS TEXT[\s\S]*?AS \$\$([\s\S]*?)\$\$;/
    );
    expect(uidFnMatch).not.toBeNull();
    const uidFnBody = uidFnMatch![1];
    expect(uidFnBody).toContain('RETURN mapped_firebase_uid;');
    expect(uidFnBody).toContain("IF lower(coalesce(claims_json ->> 'email_verified', '')) <> 'true' THEN");
    expect(uidFnBody).toContain("AND p.account_status = 'active'");
    expect(uidFnBody).toContain('AND l.email_verified = TRUE');
    expect(uidFnBody).toContain('AND p.email_verified = TRUE');
    // Unmapped UUIDs must NEVER return raw local_supa_id or return jwt_sub inside UUID branch
    expect(uidFnBody).not.toContain('COALESCE(mapped_firebase_uid, jwt_sub)');
  });

  it('SB-MED-04: locks down user_identity_links and auth_session_records, removes stale 0011 policies, and validates 0021 RPC inputs', () => {
    const sql = readFileSync(MIGRATION_0023_PATH, 'utf8');

    // user_identity_links lockdown
    expect(sql).toContain('ALTER TABLE public.user_identity_links FORCE ROW LEVEL SECURITY;');
    expect(sql).toContain('DROP POLICY IF EXISTS user_identity_links_select_self_or_admin ON public.user_identity_links;');
    expect(sql).toContain('CREATE POLICY user_identity_links_service_role_only ON public.user_identity_links');
    expect(sql).toContain('REVOKE ALL PRIVILEGES ON TABLE public.user_identity_links FROM PUBLIC, anon, authenticated;');
    expect(sql).toContain("'REVOKE ALL PRIVILEGES (%I) ON TABLE public.user_identity_links FROM PUBLIC, anon, authenticated'");

    // auth_session_records stale policy drop + full lock
    expect(sql).toContain('ALTER TABLE public.auth_session_records FORCE ROW LEVEL SECURITY;');
    expect(sql).toContain('DROP POLICY IF EXISTS auth_session_records_select_self_or_admin ON public.auth_session_records;');
    expect(sql).toContain('CREATE POLICY auth_session_records_service_role_only ON public.auth_session_records');
    expect(sql).toContain('REVOKE ALL PRIVILEGES ON TABLE public.auth_session_records FROM PUBLIC, anon, authenticated;');
    expect(sql).toContain("'REVOKE ALL PRIVILEGES (%I) ON TABLE public.auth_session_records FROM PUBLIC, anon, authenticated'");

    // 0021 RPC hardening + service_role-only grants
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.eligibleiq_link_verified_identity');
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.eligibleiq_link_verified_identity(UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.eligibleiq_create_auth_session');
    expect(sql).toContain('p_expires <= now()');
    expect(sql).toContain('p_refresh_expires < p_expires');
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.eligibleiq_create_auth_session(TEXT, TEXT, UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon, authenticated;');
  });
});

describe('Prompt 01B.05C.02A — Auth Endpoints, Identity Linking & Authoritative Admin Verification', () => {
  const SUPA_UUID_1 = '11111111-2222-4333-8444-555555555511';
  const SUPA_UUID_2 = '11111111-2222-4333-8444-555555555522';

  afterEach(() => {
    resetServerAuthMemoryState();
    setAdminRoleRegistryOverrideForTesting(null);
    setRequestAuthOverridesForTesting(null);
  });

  function createMockProvider(): SupabaseAuthProviderAdapter {
    return {
      async sendEmailOtp() {
        return { sent: true };
      },
      async verifyEmailOtp(email, token) {
        if (token !== '654321') {
          return {
            verified: false,
            errorCode: 'AUTH_OTP_INVALID',
            errorMessage: 'Invalid code.',
          };
        }
        return {
          verified: true,
          identity: {
            supabaseUserId: SUPA_UUID_1,
            email,
            emailVerified: true,
            displayName: 'Kavya Nair',
            authMethod: 'email_otp',
            accessToken: 'supa_access_secret_token_value',
            refreshToken: 'supa_refresh_secret_token_value',
            expiresInSeconds: 3600,
            rawUserMetadata: { role: 'super_admin', primary_role: 'admin' },
          },
        };
      },
      async getGoogleOAuthUrl({ redirectTo, state }) {
        return { url: `${redirectTo}?state=${state}` };
      },
      async exchangeOAuthCode() {
        return { verified: false, errorCode: 'NOT_USED', errorMessage: 'Not used' };
      },
      async refreshSession() {
        return {
          refreshed: true,
          identity: {
            supabaseUserId: SUPA_UUID_1,
            email: 'kavya@iitb.ac.in',
            emailVerified: true,
            displayName: 'Kavya Nair',
            authMethod: 'email_otp',
            accessToken: 'supa_access_rotated_secret',
            refreshToken: 'supa_refresh_rotated_secret',
            expiresInSeconds: 3600,
          },
        };
      },
      async verifyAccessToken(token) {
        if (
          token === 'supa_access_secret_token_value' ||
          token === 'supa_access_rotated_secret'
        ) {
          return {
            valid: true,
            supabaseUserId: SUPA_UUID_1,
            email: 'kavya@iitb.ac.in',
            emailVerified: true,
            authMethod: 'email_otp',
          };
        }
        return { valid: false, errorCode: 'INVALID_ACCESS_TOKEN' };
      },
      async signOut() {},
    };
  }

  it('POST /api/v1/auth/otp/verify sets HttpOnly cookies and strips raw tokens/hashes from client JSON', async () => {
    const persistence = createDeterministicAuthPersistenceRepository();
    setAuthPersistenceOverrideForTesting(persistence);
    setSupabaseAuthProviderOverride(createMockProvider());

    const res = await otpVerifyPost(
      new NextRequest('http://localhost:3000/api/v1/auth/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'kavya@iitb.ac.in',
          token: '654321',
        }),
      })
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toContain('no-store');
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');

    const cookies = res.headers.getSetCookie();
    expect(cookies.some((c) => c.startsWith('maukaloop_access_token=') && c.includes('HttpOnly'))).toBe(
      true
    );
    expect(cookies.some((c) => c.startsWith('maukaloop_refresh_token=') && c.includes('HttpOnly'))).toBe(
      true
    );
    expect(cookies.some((c) => c.startsWith('maukaloop_session_id=') && c.includes('HttpOnly'))).toBe(
      true
    );

    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.session.firebaseUid).toBe('supa_11111111222243338444555555555511');
    // User-editable rawUserMetadata role=super_admin must be ignored -> student
    expect(body.session.primaryRole).toBe('student');
    assertNoLeakedSecrets(body);
  });

  it('GET / POST / DELETE /api/v1/auth/session never leak tokens/hashes, reject URL tokens, and enforce CSRF', async () => {
    const persistence = createDeterministicAuthPersistenceRepository();
    setAuthPersistenceOverrideForTesting(persistence);
    setSupabaseAuthProviderOverride(createMockProvider());

    // First verify OTP to populate a durable session in deterministic store
    const verifyRes = await otpVerifyPost(
      new NextRequest('http://localhost:3000/api/v1/auth/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'kavya@iitb.ac.in', token: '654321' }),
      })
    );
    const verifyJson = await verifyRes.json();
    const sessionId = verifyJson.session.sessionId as string;

    // 1. Reject URL query credential smuggling
    const queryLeakAttempt = await sessionGet(
      new NextRequest(
        'http://localhost:3000/api/v1/auth/session?access_token=supa_access_secret_token_value'
      )
    );
    expect(queryLeakAttempt.status).toBe(400);

    // 2. GET session via HttpOnly cookie returns session summary without raw tokens/hashes
    const getRes = await sessionGet(
      new NextRequest('http://localhost:3000/api/v1/auth/session', {
        headers: {
          Cookie: `maukaloop_access_token=supa_access_secret_token_value; maukaloop_session_id=${sessionId}`,
        },
      })
    );
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get('Cache-Control')).toContain('no-store');
    const getJson = await getRes.json();
    expect(getJson.authenticated).toBe(true);
    expect(getJson.session.firebaseUid).toBe('supa_11111111222243338444555555555511');
    assertNoLeakedSecrets(getJson);

    // 3. Cross-origin POST refresh is blocked by CSRF guard
    const csrfBlocked = await sessionPost(
      new NextRequest('http://localhost:3000/api/v1/auth/session', {
        method: 'POST',
        headers: {
          Origin: 'https://evil.example',
          Host: 'localhost:3000',
          Cookie: 'maukaloop_refresh_token=supa_refresh_secret_token_value',
        },
      })
    );
    expect(csrfBlocked.status).toBe(403);

    // 4. Same-origin POST refresh rotates cookies and omits tokens/hashes from JSON body
    const refreshRes = await sessionPost(
      new NextRequest('http://localhost:3000/api/v1/auth/session', {
        method: 'POST',
        headers: {
          Origin: 'http://localhost:3000',
          Host: 'localhost:3000',
          Cookie: 'maukaloop_refresh_token=supa_refresh_secret_token_value',
        },
      })
    );
    expect(refreshRes.status).toBe(200);
    const refreshJson = await refreshRes.json();
    expect(refreshJson.success).toBe(true);
    expect(refreshJson.authenticated).toBe(true);
    assertNoLeakedSecrets(refreshJson);

    // 5. Same-origin DELETE logs out cleanly
    const logoutRes = await sessionDelete(
      new NextRequest('http://localhost:3000/api/v1/auth/session', {
        method: 'DELETE',
        headers: {
          Origin: 'http://localhost:3000',
          Host: 'localhost:3000',
          Cookie: `maukaloop_session_id=${refreshJson.sessionId}`,
        },
      })
    );
    expect(logoutRes.status).toBe(200);
    assertNoLeakedSecrets(await logoutRes.json());
  });

  it('rejects identity mismatch, unverified account linking, and raw privilege-escalation claims while preserving verified students and admins', async () => {
    const persistence = createDeterministicAuthPersistenceRepository();
    persistence.seedProfile({
      firebase_uid: 'fb_verified_student',
      email: 'verified.student@iitd.ac.in',
      email_verified: true,
      display_name: 'Verified Student',
      primary_role: 'student',
      account_status: 'active',
    });
    persistence.seedProfile({
      firebase_uid: 'fb_unverified_legacy',
      email: 'legacy.unverified@iitd.ac.in',
      email_verified: false,
      display_name: 'Legacy Unverified',
      primary_role: 'student',
      account_status: 'active',
    });
    setAuthPersistenceOverrideForTesting(persistence);

    // Unverified existing profile linking blocked
    await expect(
      resolveOrLinkUserIdentity({
        supabaseUserId: SUPA_UUID_1,
        email: 'legacy.unverified@iitd.ac.in',
        emailVerified: true,
        authMethod: 'email_otp',
      })
    ).rejects.toThrow(/Unsafe account linking blocked/);

    // Email mismatch against existing verified profile blocked
    await expect(
      resolveOrLinkUserIdentity({
        supabaseUserId: SUPA_UUID_2,
        email: 'spoofed@example.com',
        emailVerified: true,
        authMethod: 'google',
        verifiedLegacyFirebaseUid: 'fb_verified_student',
      })
    ).rejects.toThrow(/Identity conflict/);

    // Authoritative admin role registry ignores forged claims & fails closed for revoked admins
    const roleRepo = createInMemoryAdminRoleRepositoryForTesting([
      {
        uid: 'fb_active_super',
        email: 'super@eligibleiq.in',
        displayName: 'Active Super Admin',
        role: 'super_admin',
        status: 'active',
        permissions: [],
        source: 'in_memory_test',
        provisionedVia: 'super_admin_assignment',
        assignedByUid: 'fb_active_super',
        assignedByEmail: 'super@eligibleiq.in',
        assignedAt: '2026-10-01T00:00:00.000Z',
        updatedAt: '2026-10-01T00:00:00.000Z',
      },
      {
        uid: 'fb_revoked_admin',
        email: 'revoked@eligibleiq.in',
        displayName: 'Revoked Admin',
        role: 'admin',
        status: 'revoked',
        permissions: [],
        source: 'in_memory_test',
        provisionedVia: 'super_admin_assignment',
        assignedByUid: 'fb_active_super',
        assignedByEmail: 'super@eligibleiq.in',
        assignedAt: '2026-10-01T00:00:00.000Z',
        updatedAt: '2026-10-02T00:00:00.000Z',
      },
    ]);
    setAdminRoleRegistryOverrideForTesting(roleRepo);
    setRequestAuthOverridesForTesting({
      nowSec: 1_760_000_100,
      firebaseAuth: {
        verifyIdToken: async (token) => {
          const payload = JSON.parse(
            Buffer.from(token.split('.')[1], 'base64url').toString('utf8')
          ) as { sub: string; email?: string; email_verified?: boolean };
          return {
            uid: payload.sub,
            email: payload.email ?? `${payload.sub}@eligibleiq.in`,
            email_verified: payload.email_verified ?? true,
            iat: 1_760_000_000,
            exp: 1_760_003_600,
            // Untrusted JWT custom claim attempting privilege escalation
            adminRole: 'super_admin',
            primary_role: 'admin',
          } as unknown as DecodedIdToken;
        },
      },
      supabaseAuth: null,
    });

    // Student with forged claim stays non-admin and can still access verified student identity checks
    const forgedStudentToken = makeJwt('fb_verified_student', {
      email: 'verified.student@iitd.ac.in',
    });
    const forgedStudentAuth = await verifyRequestAuthToken(
      `Bearer ${forgedStudentToken}`
    );
    expect(forgedStudentAuth.authenticated).toBe(true);
    expect(forgedStudentAuth.identity?.uid).toBe('fb_verified_student');
    expect(forgedStudentAuth.identity?.adminRole).toBe('none');

    const forgedStudentReq = new NextRequest('http://localhost:3000/api/v1/admin/roles', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${forgedStudentToken}`,
      },
      body: JSON.stringify({
        targetUid: 'fb_verified_student',
        targetEmail: 'verified.student@iitd.ac.in',
        newRole: 'super_admin',
        reason: 'Privilege escalation test',
      }),
    });
    expect((await adminRolesPost(forgedStudentReq)).status).toBe(403);

    // Revoked admin with forged claim fails closed (role = 'none', 403 on admin mutation)
    const revokedToken = makeJwt('fb_revoked_admin', { email: 'revoked@eligibleiq.in' });
    const revokedVerified = await verifyRequestAuthToken(`Bearer ${revokedToken}`);
    expect(revokedVerified.authenticated).toBe(true);
    expect(revokedVerified.identity?.adminRole).toBe('none');
    const revokedAdminPost = await adminRolesPost(
      new NextRequest('http://localhost:3000/api/v1/admin/roles', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${revokedToken}`,
        },
        body: JSON.stringify({
          targetUid: 'fb_verified_student',
          targetEmail: 'verified.student@iitd.ac.in',
          newRole: 'admin',
          reason: 'Revoked actor test',
        }),
      })
    );
    expect(revokedAdminPost.status).toBe(403);

    // Verified active super_admin in authoritative registry retains full authorization
    const activeSuperGet = await adminRolesGet(
      new NextRequest('http://localhost:3000/api/v1/admin/roles?self=1', {
        headers: {
          Authorization: `Bearer ${makeJwt('fb_active_super', {
            email: 'super@eligibleiq.in',
          })}`,
        },
      })
    );
    expect(activeSuperGet.status).toBe(200);
    const activeSuperJson = await activeSuperGet.json();
    expect(activeSuperJson.data.role).toBe('super_admin');
  });
});
