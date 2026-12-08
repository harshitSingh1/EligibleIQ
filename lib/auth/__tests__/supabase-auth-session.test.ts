import { beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import {
  applyAllSqlMigrations,
  createIsolatedPostgresInstance,
  executeWithRLSContext,
} from '@/lib/database';
import {
  ALLOWED_AUTH_METHODS,
  assertSupportedAuthMethod,
  AUTH_COOKIE_NAMES,
  evaluateRouteProtection,
  exchangeGoogleOAuthCallbackServer,
  initiateGoogleOAuthServer,
  inspectServerSession,
  OTP_EXPIRY_SECONDS,
  OTP_RESEND_COOLDOWN_SECONDS,
  refreshServerSession,
  requestEmailOtpServer,
  resetServerAuthMemoryState,
  resolveOrLinkUserIdentity,
  revokeServerSession,
  setSupabaseAuthProviderOverride,
  SupabaseAuthProviderAdapter,
  validateSafeRedirectDestination,
  verifyEmailOtpServer,
} from '@/lib/auth/supabase-auth-server';
import { AuthFlowController } from '@/lib/auth/auth-state-machine';
import { AuthProviderAdapter } from '@/lib/auth/auth-types';
import { executeGuestToAccountMigration } from '@/lib/auth/guest-migration';
import { DEFAULT_STUDENT_PROFILE } from '@/lib/opportunities-data';

describe('Prompt 20 — Supabase Authentication Backend (Email OTP + Google OAuth), Session Cookies, Identity Bridge & RLS', () => {
  let db: PGlite;

  const SUPA_UUID_STUDENT_1 = '550e8400-e29b-41d4-a716-446655440001';
  const SUPA_UUID_STUDENT_2 = '550e8400-e29b-41d4-a716-446655440002';
  const SUPA_UUID_EXISTING_ORG = '550e8400-e29b-41d4-a716-446655440003';
  const SUPA_UUID_SUPER_ADMIN = '550e8400-e29b-41d4-a716-446655440099';

  function createTestProvider(overrides?: Partial<SupabaseAuthProviderAdapter>): SupabaseAuthProviderAdapter {
    return {
      async sendEmailOtp() {
        return { sent: true };
      },
      async verifyEmailOtp(email, token) {
        if (token === '654321') {
          return {
            verified: true,
            identity: {
              supabaseUserId: SUPA_UUID_STUDENT_1,
              email,
              emailVerified: true,
              displayName: 'Ananya Verma',
              authMethod: 'email_otp',
              accessToken: `supa_access_otp_${Date.now()}`,
              refreshToken: `supa_refresh_otp_${Date.now()}`,
              expiresInSeconds: 3600,
              rawUserMetadata: { role: 'super_admin', isAdmin: true }, // Untrusted metadata that MUST be ignored!
            },
          };
        }
        return {
          verified: false,
          errorCode: 'AUTH_OTP_INVALID',
          errorMessage: 'Invalid 6-digit verification code.',
        };
      },
      async getGoogleOAuthUrl({ redirectTo, state }) {
        return {
          url: `https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=${encodeURIComponent(redirectTo)}&state=${encodeURIComponent(state)}&prompt=select_account`,
        };
      },
      async exchangeOAuthCode(code) {
        if (code === 'valid_google_code_ananya') {
          return {
            verified: true,
            identity: {
              supabaseUserId: SUPA_UUID_STUDENT_1,
              email: 'ananya@iitb.ac.in',
              emailVerified: true,
              displayName: 'Ananya Verma (Google)',
              authMethod: 'google',
              accessToken: `supa_access_google_${Date.now()}`,
              refreshToken: `supa_refresh_google_${Date.now()}`,
              expiresInSeconds: 3600,
            },
          };
        }
        if (code === 'unverified_google_code') {
          return {
            verified: true,
            identity: {
              supabaseUserId: SUPA_UUID_STUDENT_2,
              email: 'unverified@example.com',
              emailVerified: false,
              authMethod: 'google',
              accessToken: 'tok_unverified',
              refreshToken: 'ref_unverified',
            },
          };
        }
        return {
          verified: false,
          errorCode: 'AUTH_OAUTH_EXCHANGE_FAILED',
          errorMessage: 'Authorization code is invalid or expired.',
        };
      },
      async refreshSession(refreshToken) {
        if (refreshToken.startsWith('supa_refresh_')) {
          return {
            refreshed: true,
            identity: {
              supabaseUserId: SUPA_UUID_STUDENT_1,
              email: 'ananya@iitb.ac.in',
              emailVerified: true,
              displayName: 'Ananya Verma',
              authMethod: 'email_otp',
              accessToken: `supa_access_refreshed_${Date.now()}`,
              refreshToken: `supa_refresh_rotated_${Date.now()}`,
              expiresInSeconds: 3600,
            },
          };
        }
        return {
          refreshed: false,
          errorCode: 'AUTH_REFRESH_FAILED',
          errorMessage: 'Refresh token invalid.',
        };
      },
      async verifyAccessToken(accessToken) {
        if (accessToken.startsWith('supa_access_')) {
          return {
            valid: true,
            supabaseUserId: SUPA_UUID_STUDENT_1,
            email: 'ananya@iitb.ac.in',
            emailVerified: true,
            authMethod: 'email_otp',
          };
        }
        return { valid: false, errorCode: 'INVALID_ACCESS_TOKEN' };
      },
      async signOut() {},
      ...overrides,
    };
  }

  beforeAll(async () => {
    db = await createIsolatedPostgresInstance();
    await applyAllSqlMigrations(db);
  });

  beforeEach(() => {
    resetServerAuthMemoryState();
  });

  it('enforces strictly two sign-in methods (email_otp and google) and rejects password, phone, sms, and magic_link_only', () => {
    expect(ALLOWED_AUTH_METHODS).toEqual(['email_otp', 'google']);
    expect(() => assertSupportedAuthMethod('email_otp')).not.toThrow();
    expect(() => assertSupportedAuthMethod('google')).not.toThrow();

    for (const forbiddenMethod of ['password', 'phone', 'sms', 'magic_link', 'github', 'apple']) {
      expect(() => assertSupportedAuthMethod(forbiddenMethod)).toThrow();
    }
  });

  it('reports honest provider readiness (AUTH_PROVIDER_AWAITING_CREDENTIALS) when Supabase credentials are not configured', async () => {
    // No override injected and empty env -> must NOT fake OTP send or Google OAuth!
    const otpRes = await requestEmailOtpServer({
      email: 'student@iitb.ac.in',
      customEnv: {},
    });
    expect(otpRes.status).toBe(503);
    expect(otpRes.success).toBe(false);
    expect(otpRes.code).toBe('AUTH_PROVIDER_AWAITING_CREDENTIALS');
    expect(otpRes.readinessStatus).toBe('Configured but awaiting credentials');

    const googleRes = await initiateGoogleOAuthServer({
      returnTo: '/tracker',
      customEnv: {},
    });
    expect(googleRes.status).toBe(503);
    expect(googleRes.success).toBe(false);
    expect(googleRes.code).toBe('AUTH_PROVIDER_AWAITING_CREDENTIALS');
  });

  it('validates email format, dispatches 6-digit Email OTP, enforces 30s resend cooldown, and prevents account enumeration', async () => {
    setSupabaseAuthProviderOverride(createTestProvider());

    // 1. Invalid email rejection
    const invalidRes = await requestEmailOtpServer({
      email: 'not-an-email',
      nowMs: 1_000_000,
    });
    expect(invalidRes.status).toBe(400);
    expect(invalidRes.code).toBe('AUTH_INVALID_EMAIL');

    // 2. Valid email acceptance + non-enumerating message
    const validRes = await requestEmailOtpServer({
      email: '  Ananya@IITB.ac.in ',
      nowMs: 1_000_000,
    });
    expect(validRes.status).toBe(200);
    expect(validRes.success).toBe(true);
    expect(validRes.code).toBe('OTP_CHALLENGE_SENT');
    expect(validRes.maskedEmail).toBe('an****@iitb.ac.in');
    expect(validRes.expiresInSeconds).toBe(OTP_EXPIRY_SECONDS);
    expect(validRes.resendCooldownSeconds).toBe(OTP_RESEND_COOLDOWN_SECONDS);
    expect(validRes.message).toContain('If this email address is valid');

    // 3. Resend before 30s cooldown is blocked with remaining seconds
    const earlyResend = await requestEmailOtpServer({
      email: 'ananya@iitb.ac.in',
      nowMs: 1_010_000, // 10s later
    });
    expect(earlyResend.status).toBe(429);
    expect(earlyResend.code).toBe('AUTH_OTP_COOLDOWN_ACTIVE');
    expect(earlyResend.resendCooldownSeconds).toBe(20);

    // 4. Resend after 30s cooldown succeeds
    const allowedResend = await requestEmailOtpServer({
      email: 'ananya@iitb.ac.in',
      nowMs: 1_031_000, // 31s later
    });
    expect(allowedResend.status).toBe(200);
    expect(allowedResend.code).toBe('OTP_CHALLENGE_SENT');
  });

  it('rejects malformed, wrong, expired, locked-out, and replayed 6-digit OTP codes, and verifies valid OTP with HttpOnly cookies', async () => {
    setSupabaseAuthProviderOverride(createTestProvider());

    await requestEmailOtpServer({
      email: 'ananya@iitb.ac.in',
      nowMs: 2_000_000,
    });

    // 1. Malformed OTP (letters, < 6 digits)
    for (const badToken of ['', '123', '12345a', '12-345']) {
      const malformed = await verifyEmailOtpServer({
        email: 'ananya@iitb.ac.in',
        token: badToken,
        nowMs: 2_005_000,
        customDb: db,
      });
      expect(malformed.status).toBe(400);
      expect(malformed.code).toBe('AUTH_OTP_MALFORMED');
    }

    // 2. Expired OTP (> 10 minutes after send)
    const expired = await verifyEmailOtpServer({
      email: 'ananya@iitb.ac.in',
      token: '654321',
      nowMs: 2_000_000 + (OTP_EXPIRY_SECONDS + 5) * 1000,
      customDb: db,
    });
    expect(expired.status).toBe(400);
    expect(expired.code).toBe('AUTH_OTP_EXPIRED');

    // Request a fresh OTP to test wrong attempts & brute-force lockout
    await requestEmailOtpServer({
      email: 'lockout@iitb.ac.in',
      nowMs: 3_000_000,
    });
    for (let attempt = 1; attempt <= 4; attempt++) {
      const wrong = await verifyEmailOtpServer({
        email: 'lockout@iitb.ac.in',
        token: '000000',
        nowMs: 3_005_000,
        customDb: db,
      });
      expect(wrong.status).toBe(401);
      expect(wrong.code).toBe('AUTH_OTP_INVALID');
    }
    // 5th failed attempt triggers lockout
    const fifthAttempt = await verifyEmailOtpServer({
      email: 'lockout@iitb.ac.in',
      token: '000000',
      nowMs: 3_006_000,
      customDb: db,
    });
    expect(fifthAttempt.status).toBe(429);
    expect(fifthAttempt.code).toBe('AUTH_OTP_LOCKED');

    // Now test valid 6-digit OTP verification (with whitespace tolerance)
    await requestEmailOtpServer({
      email: 'ananya@iitb.ac.in',
      nowMs: 4_000_000,
    });
    const verified = await verifyEmailOtpServer({
      email: 'ananya@iitb.ac.in',
      token: ' 654321 ',
      nowMs: 4_005_000,
      customDb: db,
    });
    expect(verified.status).toBe(200);
    expect(verified.success).toBe(true);
    expect(verified.code).toBe('AUTH_VERIFIED');
    expect(verified.session?.supabaseUserId).toBe(SUPA_UUID_STUDENT_1);
    expect(verified.session?.email).toBe('ananya@iitb.ac.in');
    // Untrusted metadata `{ role: 'super_admin' }` must NEVER escalate primaryRole!
    expect(verified.session?.primaryRole).toBe('student');
    expect(verified.session?.isNewProfile).toBe(true);

    // Verify HttpOnly, Secure, SameSite=None cookies were generated
    expect(verified.setCookieHeaders?.length).toBe(3);
    expect(
      verified.setCookieHeaders?.some(
        (c) =>
          c.startsWith(`${AUTH_COOKIE_NAMES.accessToken}=`) &&
          c.includes('HttpOnly; Secure; SameSite=None; Path=/')
      )
    ).toBe(true);

    // Replaying the same OTP code a second time must be rejected!
    const replayed = await verifyEmailOtpServer({
      email: 'ananya@iitb.ac.in',
      token: '654321',
      nowMs: 4_006_000,
      customDb: db,
    });
    expect(replayed.status).toBe(400);
    expect(replayed.code).toBe('AUTH_OTP_ALREADY_USED');
  });

  it('validates redirect allowlists, handles Google OAuth initiation/callback/cancellation, and links Email OTP + Google OAuth to the same profile without duplication', async () => {
    setSupabaseAuthProviderOverride(createTestProvider());

    // 1. Unsafe external redirect URLs must be rejected
    for (const unsafeUrl of [
      'https://evil-phishing.com/steal',
      '//evil.com/callback',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
    ]) {
      const check = validateSafeRedirectDestination(unsafeUrl);
      expect(check.valid).toBe(false);

      const badInit = await initiateGoogleOAuthServer({
        returnTo: unsafeUrl,
      });
      expect(badInit.status).toBe(400);
      expect(badInit.code).toBe('AUTH_UNSAFE_REDIRECT');
    }

    // 2. Approved runtime origins and internal paths are allowed
    expect(
      validateSafeRedirectDestination(
        'https://ais-dev-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app/tracker?tab=active'
      )
    ).toEqual({
      valid: true,
      sanitizedPath: '/tracker?tab=active',
    });

    // 3. Initiate Google OAuth
    const initRes = await initiateGoogleOAuthServer({
      returnTo: '/passport',
      appOrigin:
        'https://ais-dev-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app',
      nowMs: 5_000_000,
    });
    expect(initRes.status).toBe(200);
    expect(initRes.code).toBe('OAUTH_REDIRECT_READY');
    expect(initRes.authorizationUrl).toContain('accounts.google.com');
    expect(initRes.state).toBeDefined();

    // 4. Canceled Google OAuth recovery
    const cancelledRes = await exchangeGoogleOAuthCallbackServer({
      providerError: 'access_denied',
      returnTo: '/passport',
      customDb: db,
    });
    expect(cancelledRes.status).toBe(400);
    expect(cancelledRes.code).toBe('AUTH_GOOGLE_CANCELLED');

    // 5. State mismatch rejection
    const mismatchRes = await exchangeGoogleOAuthCallbackServer({
      code: 'valid_google_code_ananya',
      state: 'wrong_state',
      expectedStateCookie: initRes.state,
      customDb: db,
    });
    expect(mismatchRes.status).toBe(400);
    expect(mismatchRes.code).toBe('AUTH_OAUTH_STATE_MISMATCH');

    // 6. Unverified Google email rejection
    const unverifiedRes = await exchangeGoogleOAuthCallbackServer({
      code: 'unverified_google_code',
      customDb: db,
    });
    expect(unverifiedRes.status).toBe(403);
    expect(unverifiedRes.code).toBe('AUTH_UNVERIFIED_EMAIL');

    // 7. Valid Google OAuth exchange for Ananya (who previously signed in with Email OTP!)
    const successRes = await exchangeGoogleOAuthCallbackServer({
      code: 'valid_google_code_ananya',
      state: initRes.state,
      expectedStateCookie: initRes.state,
      returnTo: '/passport',
      nowMs: 5_010_000,
      customDb: db,
    });
    expect(successRes.status).toBe(200);
    expect(successRes.code).toBe('AUTH_GOOGLE_SUCCESS');
    expect(successRes.redirectTo).toBe('/passport');
    // Must resolve to existing profile (`isNewProfile: false`) and preserve her original displayName!
    expect(successRes.session?.isNewProfile).toBe(false);
    expect(successRes.session?.displayName).toBe('Ananya Verma');

    // 8. Replaying the same OAuth authorization code must be rejected
    const replayedCode = await exchangeGoogleOAuthCallbackServer({
      code: 'valid_google_code_ananya',
      customDb: db,
    });
    expect(replayedCode.status).toBe(400);
    expect(replayedCode.code).toBe('AUTH_OAUTH_CODE_REPLAYED');
  });

  it('bridges legacy Firebase UIDs with Supabase UUIDs, prevents identity conflicts, and enforces PostgreSQL RLS using Supabase UUIDs', async () => {
    // Seed a legacy Firebase organizer profile + organization membership + platform admin
    await executeWithRLSContext(
      db,
      { role: 'service_role' },
      async (q) => {
        await q(
          `INSERT INTO public.profiles (firebase_uid, email, email_verified, display_name, primary_role)
           VALUES
             ('legacy_fb_org_1', 'organizer@iitm.ac.in', TRUE, 'Prof. Iyer', 'organizer'),
             ('legacy_fb_admin_1', 'sharshitsingh007@gmail.com', TRUE, 'Harshit Singh', 'admin')
           ON CONFLICT (firebase_uid) DO NOTHING`
        );
        await q(
          `INSERT INTO public.organizations (
             id, slug, name, org_type, contact_email, verification_status, status, created_by_uid
           ) VALUES (
             'org-iitm', 'iitm-research', 'IIT Madras Research Park', 'university', 'organizer@iitm.ac.in', 'verified', 'active', 'legacy_fb_org_1'
           ) ON CONFLICT (id) DO NOTHING`
        );
        await q(
          `INSERT INTO public.organization_memberships (
             id, organization_id, firebase_uid, org_role, status
           ) VALUES (
             'mem-iitm-1', 'org-iitm', 'legacy_fb_org_1', 'owner', 'active'
           ) ON CONFLICT (organization_id, firebase_uid) DO NOTHING`
        );
        await q(
          `INSERT INTO public.platform_admins (
             id, firebase_uid, email, admin_role, status
           ) VALUES (
             'adm-main', 'legacy_fb_admin_1', 'sharshitsingh007@gmail.com', 'super_admin', 'active'
           ) ON CONFLICT (firebase_uid) DO NOTHING`
        );
      }
    );

    // Bridge Prof. Iyer's new Supabase Auth UUID (`SUPA_UUID_EXISTING_ORG`) to his existing `legacy_fb_org_1` profile via verified email match
    const bridgedOrg = await resolveOrLinkUserIdentity(
      {
        supabaseUserId: SUPA_UUID_EXISTING_ORG,
        email: 'organizer@iitm.ac.in',
        emailVerified: true,
        authMethod: 'google',
      },
      db
    );

    expect(bridgedOrg.isNewProfile).toBe(false);
    expect(bridgedOrg.profile.firebase_uid).toBe('legacy_fb_org_1');
    expect(bridgedOrg.identityLink.link_method).toBe('server_verified_email_match');
    expect(bridgedOrg.effectiveRoles.organizationIds).toEqual(['org-iitm']);

    // Attempting to link a DIFFERENT Supabase UUID to Prof. Iyer's already-linked profile must fail with AUTH_IDENTITY_CONFLICT!
    await expect(
      resolveOrLinkUserIdentity(
        {
          supabaseUserId: SUPA_UUID_STUDENT_2,
          email: 'organizer@iitm.ac.in',
          emailVerified: true,
          authMethod: 'email_otp',
        },
        db
      )
    ).rejects.toThrow(/Identity conflict/);

    // Verify that PostgreSQL RLS (`public.app_current_firebase_uid()`) resolves `SUPA_UUID_EXISTING_ORG` to `'legacy_fb_org_1'`
    // when querying `public.profiles` and `public.organization_memberships` as `authenticated` role!
    const rlsProfileCheck = await executeWithRLSContext(
      db,
      {
        role: 'authenticated',
        supabaseUserId: SUPA_UUID_EXISTING_ORG,
        email: 'organizer@iitm.ac.in',
      },
      async (q) => {
        const currentUid = await q<{ uid: string }>(
          `SELECT public.app_current_firebase_uid() AS uid`
        );
        const memberships = await q<{ organization_id: string; org_role: string }>(
          `SELECT organization_id, org_role FROM public.organization_memberships`
        );
        return {
          resolvedUid: currentUid.rows[0]?.uid,
          memberships: memberships.rows,
        };
      }
    );

    expect(rlsProfileCheck.resolvedUid).toBe('legacy_fb_org_1');
    expect(rlsProfileCheck.memberships).toEqual([
      { organization_id: 'org-iitm', org_role: 'owner' },
    ]);

    // Verify cross-user isolation under RLS when authenticated via Supabase UUID:
    // Student 1 (`SUPA_UUID_STUDENT_1`) cannot update Prof. Iyer's profile or read his private preferences
    const crossUpdateRes = await executeWithRLSContext(
      db,
      {
        role: 'authenticated',
        supabaseUserId: SUPA_UUID_STUDENT_1,
        email: 'ananya@iitb.ac.in',
      },
      async (q) => {
        return q(
          `UPDATE public.profiles SET display_name = 'Hacked' WHERE firebase_uid = 'legacy_fb_org_1' RETURNING firebase_uid`
        );
      }
    );
    expect(crossUpdateRes.rows.length).toBe(0);
  });

  it('manages session persistence, refresh rotation, logout revocation, and route protection (guest vs student vs organizer vs admin)', async () => {
    setSupabaseAuthProviderOverride(createTestProvider());

    // 1. Public routes (`/` and `/opportunities`) never require authentication
    const guestHome = await evaluateRouteProtection({
      pathname: '/',
      customDb: db,
    });
    expect(guestHome.allowed).toBe(true);
    expect(guestHome.requiresAuth).toBe(false);

    const guestOpps = await evaluateRouteProtection({
      pathname: '/opportunities?category=Internships',
      customDb: db,
    });
    expect(guestOpps.allowed).toBe(true);
    expect(guestOpps.requiresAuth).toBe(false);

    // 2. Protected routes (`/tracker`, `/organization`, `/admin`) block unauthenticated guests
    const unauthTracker = await evaluateRouteProtection({
      pathname: '/tracker',
      customDb: db,
    });
    expect(unauthTracker.allowed).toBe(false);
    expect(unauthTracker.status).toBe(401);
    expect(unauthTracker.redirectTo).toBe('/?auth=required&next=%2Ftracker');

    // 3. Sign in Student 1 via Email OTP and inspect session
    await requestEmailOtpServer({ email: 'ananya@iitb.ac.in', nowMs: 6_000_000 });
    const verifyRes = await verifyEmailOtpServer({
      email: 'ananya@iitb.ac.in',
      token: '654321',
      nowMs: 6_005_000,
      customDb: db,
    });
    const accessToken = verifyRes.session!.accessToken;
    const sessionId = verifyRes.session!.sessionId;

    const inspected = await inspectServerSession({
      accessToken,
      sessionId,
      nowMs: 6_010_000,
      customDb: db,
    });
    expect(inspected.authenticated).toBe(true);
    expect(inspected.session?.email).toBe('ananya@iitb.ac.in');

    // Student 1 can access `/tracker`, but is denied `/organization` (403) and `/admin` (403)
    const studentTracker = await evaluateRouteProtection({
      pathname: '/tracker',
      accessToken,
      sessionId,
      nowMs: 6_010_000,
      customDb: db,
    });
    expect(studentTracker.allowed).toBe(true);

    const studentOrgDenied = await evaluateRouteProtection({
      pathname: '/organization/campaigns',
      accessToken,
      sessionId,
      nowMs: 6_010_000,
      customDb: db,
    });
    expect(studentOrgDenied.allowed).toBe(false);
    expect(studentOrgDenied.status).toBe(403);
    expect(studentOrgDenied.code).toBe('ORGANIZER_MEMBERSHIP_REQUIRED');

    const studentAdminDenied = await evaluateRouteProtection({
      pathname: '/admin/moderation',
      accessToken,
      sessionId,
      nowMs: 6_010_000,
      customDb: db,
    });
    expect(studentAdminDenied.allowed).toBe(false);
    expect(studentAdminDenied.status).toBe(403);
    expect(studentAdminDenied.code).toBe('ADMIN_ROLE_REQUIRED');

    // 4. Refresh session
    const refreshed = await refreshServerSession({
      refreshToken: 'supa_refresh_otp_valid',
      nowMs: 6_020_000,
      customDb: db,
    });
    expect(refreshed.status).toBe(200);
    expect(refreshed.code).toBe('AUTH_SESSION_REFRESHED');
    expect(refreshed.accessToken).toBeDefined();

    // 5. Revoke session on logout and verify revoked token is immediately rejected
    const loggedOut = await revokeServerSession({
      accessToken,
      sessionId,
      customDb: db,
    });
    expect(loggedOut.status).toBe(200);
    expect(loggedOut.code).toBe('AUTH_LOGGED_OUT');
    expect(
      loggedOut.setCookieHeaders.every((h) => h.includes('Max-Age=0'))
    ).toBe(true);

    const afterLogout = await inspectServerSession({
      accessToken,
      sessionId,
      nowMs: 6_025_000,
      customDb: db,
    });
    expect(afterLogout.authenticated).toBe(false);
    expect(afterLogout.code).toBe('AUTH_SESSION_REVOKED');
  });

  it('drives client AuthFlowController Email OTP + Google OAuth state transitions and idempotent guest-to-account migration', async () => {
    const mockClientAdapter: AuthProviderAdapter = {
      async signInWithGoogle() {
        return {
          uid: 'supa_550e8400e29b41d4a716446655440001',
          supabaseUserId: SUPA_UUID_STUDENT_1,
          email: 'ananya@iitb.ac.in',
          displayName: 'Ananya Verma',
          phoneNumber: null,
          emailVerified: true,
          providerIds: ['google.com'],
        };
      },
      async requestEmailOtp(email) {
        return {
          maskedEmail: `an****@${email.split('@')[1]}`,
          expiresInSeconds: 600,
          resendCooldownSeconds: 30,
        };
      },
      async verifyEmailOtp(email, code) {
        if (code !== '654321') {
          const err = new Error('Wrong code') as Error & { code: string };
          err.code = 'AUTH_OTP_INVALID';
          throw err;
        }
        return {
          uid: 'supa_550e8400e29b41d4a716446655440001',
          supabaseUserId: SUPA_UUID_STUDENT_1,
          email,
          displayName: 'Ananya Verma',
          phoneNumber: null,
          emailVerified: true,
          providerIds: ['email_otp'],
        };
      },
      async signInWithEmail() {
        throw new Error('Not used');
      },
      async signUpWithEmail() {
        throw new Error('Not used');
      },
      async sendPasswordReset() {},
      async requestPhoneOtp() {
        throw new Error('Not used');
      },
      async verifyPhoneOtp() {
        throw new Error('Not used');
      },
      async signOut() {},
    };

    const controller = new AuthFlowController(mockClientAdapter);

    // 1. Send Email OTP
    const sent = await controller.requestEmailOtp('ananya@iitb.ac.in', 10_000);
    expect(sent).toBe(true);
    expect(controller.getState().status).toBe('otp_sent');
    expect(controller.getState().mode).toBe('otp_entry');
    expect(controller.getState().maskedIdentifier).toBe('an****@iitb.ac.in');

    // 2. Edit email address mid-flow
    controller.editEmailOtpAddress();
    expect(controller.getState().mode).toBe('login');
    expect(controller.getState().status).toBe('idle');

    // 3. Re-send and verify with 6-digit code
    await controller.requestEmailOtp('ananya@iitb.ac.in', 50_000);
    const badVerify = await controller.verifyEmailOtp('000000');
    expect(badVerify).toBeNull();
    expect(controller.getState().status).toBe('error');
    expect(controller.getState().error?.code).toBe('AUTH_OTP_INVALID');

    const goodVerify = await controller.verifyEmailOtp('654321');
    expect(goodVerify?.uid).toBe('supa_550e8400e29b41d4a716446655440001');
    expect(controller.getState().status).toBe('authenticated');
    expect(controller.getState().mode).toBe('account_summary');

    // 4. Verify Guest-to-Account Migration idempotency for the authenticated Email OTP user
    const guestApps = [
      {
        id: 'guest_opp-1',
        userId: 'guest',
        opportunityId: 'opp-1',
        opportunityTitle: 'ISRO Summer Research Fellowship',
        organization: 'ISRO',
        category: 'Research & Fellowships',
        deadline: '2026-12-15',
        officialUrl: 'https://isro.gov.in',
        stage: 'Saved' as const,
        notes: 'Prepare statement of purpose',
        reminderDate: '2026-12-01',
      },
    ];

    const migration1 = await executeGuestToAccountMigration({
      authUser: goodVerify!,
      guestProfile: {
        ...DEFAULT_STUDENT_PROFILE,
        institution: 'IIT Bombay',
        skills: ['Python', 'Orbital Mechanics'],
      },
      guestApps,
      accountProfile: null,
      accountApps: [],
      persistAccountData: async () => {},
    });

    expect(migration1.report.migrated).toBe(true);
    expect(migration1.report.applicationsMergedCount).toBe(1);
    expect(migration1.mergedProfile.institution).toBe('IIT Bombay');

    // Running migration a second time with already-migrated account apps produces zero duplicates
    const migration2 = await executeGuestToAccountMigration({
      authUser: goodVerify!,
      guestProfile: DEFAULT_STUDENT_PROFILE,
      guestApps: [],
      accountProfile: migration1.mergedProfile,
      accountApps: migration1.mergedApps,
      persistAccountData: async () => {},
    });
    expect(migration2.mergedApps.length).toBe(1);
  });
});
