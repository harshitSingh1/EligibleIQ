import { beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import * as fs from 'fs';
import * as path from 'path';
import { PGlite } from '@electric-sql/pglite';
import {
  applyAllSqlMigrations,
  createIsolatedPostgresInstance,
} from '@/lib/database';
import {
  ELIGIBLEIQ_CONFIRM_SIGNUP_EMAIL_TEMPLATE,
  ELIGIBLEIQ_DEPLOYMENT_URLS,
  ELIGIBLEIQ_MAGIC_LINK_EMAIL_TEMPLATE,
  SUPABASE_DASHBOARD_SITE_URL,
  SUPABASE_REQUIRED_REDIRECT_ALLOWLIST,
  assertNotSupabaseDashboardUrl,
  isForbiddenSupabaseDashboardUrl,
  validateSupabaseEmailTemplateHtml,
} from '@/lib/auth/supabase-email-templates';
import {
  AUTH_COOKIE_NAMES,
  SupabaseAuthProviderAdapter,
  buildEmailConfirmationRedirectUrl,
  handleSupabaseAuthCallbackServer,
  inspectServerSession,
  isAllowedRuntimeOrigin,
  requestEmailOtpServer,
  resetServerAuthMemoryState,
  resolveCanonicalAuthAppOrigin,
  resolvePostVerificationRedirectDestination,
  revokeServerSession,
  setSupabaseAuthProviderOverride,
  validateSafeRedirectDestination,
  verifyEmailOtpServer,
} from '@/lib/auth/supabase-auth-server';
import { AuthFlowController } from '@/lib/auth/auth-state-machine';
import { normalizeAuthError } from '@/lib/auth/auth-errors';
import { AuthProviderAdapter } from '@/lib/auth/auth-types';

const SUPA_UUID_NEW_SCHOLAR = '660e8400-e29b-41d4-a716-446655440101';
const SUPA_UUID_EXISTING_SCHOLAR = '660e8400-e29b-41d4-a716-446655440102';
const SUPA_UUID_PKCE_SCHOLAR = '660e8400-e29b-41d4-a716-446655440103';
const SUPA_UUID_GOOGLE_SCHOLAR = '660e8400-e29b-41d4-a716-446655440104';

function extractCookieValue(
  setCookieHeaders: string[] | undefined,
  cookieName: string
): string | null {
  if (!setCookieHeaders) return null;
  for (const h of setCookieHeaders) {
    if (h.startsWith(`${cookieName}=`)) {
      const valuePart = h.slice(cookieName.length + 1).split(';')[0] || '';
      return decodeURIComponent(valuePart);
    }
  }
  return null;
}

function createTestSupabaseProvider(): SupabaseAuthProviderAdapter & {
  capturedRedirectUrls: string[];
} {
  const capturedRedirectUrls: string[] = [];

  return {
    capturedRedirectUrls,
    async sendEmailOtp(_email, options) {
      if (options?.emailRedirectTo) {
        capturedRedirectUrls.push(options.emailRedirectTo);
      }
      return { sent: true };
    },
    async verifyEmailOtp(email, token) {
      if (token === '123456') {
        return {
          verified: true,
          identity: {
            supabaseUserId: SUPA_UUID_EXISTING_SCHOLAR,
            email,
            emailVerified: true,
            displayName: 'Existing NITK Scholar',
            authMethod: 'email_otp',
            accessToken: `supa_access_otp_${Date.now()}`,
            refreshToken: `supa_refresh_otp_${Date.now()}`,
            expiresInSeconds: 3600,
          },
        };
      }
      if (token === '000000') {
        return {
          verified: false,
          errorCode: 'AUTH_OTP_EXPIRED',
          errorMessage: 'Token has expired or is invalid',
        };
      }
      return {
        verified: false,
        errorCode: 'AUTH_OTP_INVALID',
        errorMessage: 'Invalid 6-digit verification code.',
      };
    },
    async verifyEmailTokenHash({ tokenHash, type }) {
      if (tokenHash === 'valid-signup-hash-1234567890') {
        return {
          verified: true,
          identity: {
            supabaseUserId: SUPA_UUID_NEW_SCHOLAR,
            email: 'newscholar@iitb.ac.in',
            emailVerified: true,
            displayName: 'New IITB Scholar',
            authMethod: 'email_otp',
            accessToken: `supa_access_signup_${Date.now()}`,
            refreshToken: `supa_refresh_signup_${Date.now()}`,
            expiresInSeconds: 3600,
          },
        };
      }
      if (tokenHash === 'valid-existing-hash-1234567890') {
        return {
          verified: true,
          identity: {
            supabaseUserId: SUPA_UUID_EXISTING_SCHOLAR,
            email: 'existing@nitk.edu.in',
            emailVerified: true,
            displayName: 'Existing NITK Scholar',
            authMethod: 'email_otp',
            accessToken: `supa_access_existing_${Date.now()}`,
            refreshToken: `supa_refresh_existing_${Date.now()}`,
            expiresInSeconds: 3600,
          },
        };
      }
      if (tokenHash === 'expired-token-hash-0000000000') {
        return {
          verified: false,
          errorCode: 'AUTH_EMAIL_LINK_EXPIRED',
          errorMessage: `Email link (${type}) has expired`,
        };
      }
      if (tokenHash === 'used-token-hash-1111111111') {
        return {
          verified: false,
          errorCode: 'AUTH_EMAIL_LINK_ALREADY_USED',
          errorMessage: 'Token has already been used or consumed',
        };
      }
      return {
        verified: false,
        errorCode: 'AUTH_EMAIL_LINK_INVALID',
        errorMessage: 'Invalid verification token hash',
      };
    },
    async getGoogleOAuthUrl({ redirectTo, state }) {
      return {
        url: `https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=${encodeURIComponent(
          redirectTo
        )}&state=${encodeURIComponent(state)}`,
      };
    },
    async exchangeOAuthCode(code) {
      if (code === 'pkce-email-code-valid') {
        return {
          verified: true,
          identity: {
            supabaseUserId: SUPA_UUID_PKCE_SCHOLAR,
            email: 'pkce@bits-pilani.ac.in',
            emailVerified: true,
            displayName: 'PKCE BITS Scholar',
            authMethod: 'email_otp',
            accessToken: `supa_access_pkce_${Date.now()}`,
            refreshToken: `supa_refresh_pkce_${Date.now()}`,
            expiresInSeconds: 3600,
          },
        };
      }
      if (code === 'pkce-google-code-valid') {
        return {
          verified: true,
          identity: {
            supabaseUserId: SUPA_UUID_GOOGLE_SCHOLAR,
            email: 'google@du.ac.in',
            emailVerified: true,
            displayName: 'Google DU Scholar',
            authMethod: 'google',
            accessToken: `supa_access_google_${Date.now()}`,
            refreshToken: `supa_refresh_google_${Date.now()}`,
            expiresInSeconds: 3600,
          },
        };
      }
      return {
        verified: false,
        errorCode: 'AUTH_EMAIL_LINK_INVALID',
        errorMessage: 'Invalid or expired code',
      };
    },
    async getUserFromAccessToken(accessToken) {
      if (accessToken.startsWith('supa_access_')) {
        return {
          valid: true,
          identity: {
            supabaseUserId: SUPA_UUID_EXISTING_SCHOLAR,
            email: 'existing@nitk.edu.in',
            emailVerified: true,
            displayName: 'Existing NITK Scholar',
            authMethod: 'email_otp',
            accessToken,
          },
        };
      }
      return { valid: false, errorCode: 'INVALID_ACCESS_TOKEN' };
    },
    async refreshAccessToken(refreshToken) {
      if (refreshToken.startsWith('supa_refresh_')) {
        return {
          refreshed: true,
          identity: {
            supabaseUserId: SUPA_UUID_EXISTING_SCHOLAR,
            email: 'existing@nitk.edu.in',
            emailVerified: true,
            displayName: 'Existing NITK Scholar',
            authMethod: 'email_otp',
            accessToken: `supa_access_refreshed_${Date.now()}`,
            refreshToken: `supa_refresh_rotated_${Date.now()}`,
            expiresInSeconds: 3600,
          },
        };
      }
      return { refreshed: false, errorCode: 'INVALID_REFRESH_TOKEN' };
    },
    async signOut() {},
  };
}

describe('Prompt 36 — EligibleIQ Email Authentication Fix', () => {
  let db: PGlite;
  let mockProvider: ReturnType<typeof createTestSupabaseProvider>;

  beforeAll(async () => {
    db = await createIsolatedPostgresInstance();
    await applyAllSqlMigrations(db);
  });

  beforeEach(() => {
    resetServerAuthMemoryState();
    mockProvider = createTestSupabaseProvider();
    setSupabaseAuthProviderOverride(mockProvider);
  });

  it('1. Strictly blocks malformed Supabase dashboard template editor URLs and validates confirmation templates', () => {
    expect(
      isForbiddenSupabaseDashboardUrl(
        'https://supabase.com/dashboard/project/abcdefghijkl/auth/templates'
      )
    ).toBe(true);
    expect(
      isForbiddenSupabaseDashboardUrl(
        'https://app.supabase.com/project/abcdefghijkl/auth/url-configuration'
      )
    ).toBe(true);

    expect(
      isForbiddenSupabaseDashboardUrl(
        'https://ais-pre-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app/auth/callback'
      )
    ).toBe(false);
    expect(
      isForbiddenSupabaseDashboardUrl('http://localhost:3000/auth/callback')
    ).toBe(false);

    expect(() =>
      assertNotSupabaseDashboardUrl(
        'https://supabase.com/dashboard/project/xyz/auth/templates'
      )
    ).toThrow(/Forbidden redirect target/);

    const confirmValidation = validateSupabaseEmailTemplateHtml(
      ELIGIBLEIQ_CONFIRM_SIGNUP_EMAIL_TEMPLATE.htmlBody
    );
    expect(confirmValidation.valid).toBe(true);
    expect(confirmValidation.errors).toEqual([]);

    const magicLinkValidation = validateSupabaseEmailTemplateHtml(
      ELIGIBLEIQ_MAGIC_LINK_EMAIL_TEMPLATE.htmlBody
    );
    expect(magicLinkValidation.valid).toBe(true);
    expect(magicLinkValidation.errors).toEqual([]);

    const brokenTemplateCheck = validateSupabaseEmailTemplateHtml(
      '<a href="https://supabase.com/dashboard/project/123/auth/templates">Confirm</a>'
    );
    expect(brokenTemplateCheck.valid).toBe(false);
    expect(brokenTemplateCheck.errors.length).toBeGreaterThan(0);
  });

  it('2. Configures Site URL and Redirect Allowlist for current HTTPS deployment URLs and local dev URLs', () => {
    expect(SUPABASE_DASHBOARD_SITE_URL).toBe(
      'https://ais-pre-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app'
    );
    expect(SUPABASE_REQUIRED_REDIRECT_ALLOWLIST).toContain(
      'https://ais-pre-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app/auth/callback'
    );
    expect(SUPABASE_REQUIRED_REDIRECT_ALLOWLIST).toContain(
      'https://ais-dev-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app/auth/callback'
    );
    expect(SUPABASE_REQUIRED_REDIRECT_ALLOWLIST).toContain(
      'http://localhost:3000/auth/callback'
    );
    expect(SUPABASE_REQUIRED_REDIRECT_ALLOWLIST).toContain(
      'http://127.0.0.1:3000/auth/callback'
    );

    expect(
      isAllowedRuntimeOrigin(ELIGIBLEIQ_DEPLOYMENT_URLS.productionSharedUrl)
    ).toBe(true);
    expect(
      isAllowedRuntimeOrigin(ELIGIBLEIQ_DEPLOYMENT_URLS.developmentPreviewUrl)
    ).toBe(true);
    expect(isAllowedRuntimeOrigin('http://localhost:3000')).toBe(true);
    expect(isAllowedRuntimeOrigin('https://supabase.com')).toBe(false);
    expect(isAllowedRuntimeOrigin('https://evil.example.com')).toBe(false);
    expect(isAllowedRuntimeOrigin('https://evil-ocivh62xmxlvqmap2au2uk.run.app', {})).toBe(false);
    expect(isAllowedRuntimeOrigin('https://app.example.org', { APP_URL: 'https://app.example.org' })).toBe(true);
    expect(validateSafeRedirectDestination('/' + String.fromCharCode(92) + 'evil.example.org').valid).toBe(false);
    expect(validateSafeRedirectDestination('/a/..//evil.example.org').valid).toBe(false);
    expect(validateSafeRedirectDestination('/?tab=tracker').valid).toBe(true);

    expect(
      resolveCanonicalAuthAppOrigin('https://supabase.com/dashboard', {})
    ).toBe(ELIGIBLEIQ_DEPLOYMENT_URLS.productionSharedUrl);
    expect(
      resolveCanonicalAuthAppOrigin('https://supabase.com/dashboard', {
        APP_URL: ELIGIBLEIQ_DEPLOYMENT_URLS.developmentPreviewUrl,
      })
    ).toBe(ELIGIBLEIQ_DEPLOYMENT_URLS.developmentPreviewUrl);

    expect(
      buildEmailConfirmationRedirectUrl({
        appOrigin:
          'https://ais-pre-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app',
        returnTo: '/?tab=tracker',
      })
    ).toBe(
      'https://ais-pre-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app/auth/callback?next=%2F%3Ftab%3Dtracker'
    );
  });

  it('3. Passes explicit emailRedirectTo pointing to /auth/callback when sending passwordless email OTP/link', async () => {
    const res = await requestEmailOtpServer({
      email: 'student@iitb.ac.in',
      appOrigin:
        'https://ais-pre-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app',
      returnTo: '/?tab=tracker',
    });

    expect(res.success).toBe(true);
    expect(res.confirmationRedirectUrl).toBe(
      'https://ais-pre-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app/auth/callback?next=%2F%3Ftab%3Dtracker'
    );
    expect(mockProvider.capturedRedirectUrls).toEqual([
      'https://ais-pre-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app/auth/callback?next=%2F%3Ftab%3Dtracker',
    ]);
  });

  it('4. Repairs Next.js /auth/callback for SSR token_hash (new-user signup & existing-user login) and PKCE code exchange', async () => {
    // 4A. New user signup via token_hash
    const signupResult = await handleSupabaseAuthCallbackServer({
      tokenHash: 'valid-signup-hash-1234567890',
      type: 'signup',
      returnTo: '/',
      customDb: db,
    });
    expect(signupResult.success).toBe(true);
    expect(signupResult.code).toBe('AUTH_EMAIL_VERIFIED');
    expect(signupResult.session?.email).toBe('newscholar@iitb.ac.in');
    expect(signupResult.redirectTo).toBe('/?tab=dashboard');
    expect(signupResult.setCookieHeaders?.length).toBeGreaterThanOrEqual(2);

    // 4B. Existing user login via token_hash preserves existing identity and custom destination
    const firstVisit = await handleSupabaseAuthCallbackServer({
      tokenHash: 'valid-existing-hash-1234567890',
      type: 'email',
      returnTo: '/?tab=tracker',
      customDb: db,
    });
    expect(firstVisit.success).toBe(true);
    expect(firstVisit.redirectTo).toBe('/?tab=tracker');

    // Reset replay cache to simulate a fresh magiclink login for the same existing user
    resetServerAuthMemoryState();
    setSupabaseAuthProviderOverride(mockProvider);

    const secondVisit = await handleSupabaseAuthCallbackServer({
      tokenHash: 'valid-existing-hash-1234567890',
      type: 'magiclink',
      returnTo: '/?tab=passport',
      customDb: db,
    });
    expect(secondVisit.success).toBe(true);
    expect(firstVisit.session?.firebaseUid).toBe(
      secondVisit.session?.firebaseUid
    );
    expect(secondVisit.redirectTo).toBe('/?tab=passport');

    // 4C. PKCE code exchange for email link (without OAuth state)
    const pkceEmailResult = await handleSupabaseAuthCallbackServer({
      code: 'pkce-email-code-valid',
      returnTo: '/',
      customDb: db,
    });
    expect(pkceEmailResult.success).toBe(true);
    expect(pkceEmailResult.code).toBe('AUTH_EMAIL_VERIFIED');
    expect(pkceEmailResult.session?.authMethod).toBe('email_otp');
    expect(pkceEmailResult.redirectTo).toBe('/?tab=dashboard');

    // 4D. Google OAuth PKCE code exchange with matching state
    const googleResult = await handleSupabaseAuthCallbackServer({
      code: 'pkce-google-code-valid',
      state: 'oauth-state-xyz-123456',
      expectedStateCookie: 'oauth-state-xyz-123456',
      returnTo: '/?tab=collections',
      customDb: db,
    });
    expect(googleResult.success).toBe(true);
    expect(googleResult.code).toBe('AUTH_GOOGLE_SUCCESS');
    expect(googleResult.session?.authMethod).toBe('google');
    expect(googleResult.redirectTo).toBe('/?tab=collections');
  });

  it('5. Handles expired links, repeated clicks (with and without active session), and invalid links cleanly', async () => {
    const verified = await handleSupabaseAuthCallbackServer({
      tokenHash: 'valid-existing-hash-1234567890',
      type: 'email',
      customDb: db,
    });
    expect(verified.success).toBe(true);
    const activeAccessToken = extractCookieValue(
      verified.setCookieHeaders,
      AUTH_COOKIE_NAMES.accessToken
    );
    const activeSessionId = verified.session?.sessionId;

    // 5A. Repeated click on the same token_hash while the user already has an active session cookie
    const repeatedClickWithSession = await handleSupabaseAuthCallbackServer({
      tokenHash: 'valid-existing-hash-1234567890',
      type: 'email',
      existingAccessTokenCookie: activeAccessToken,
      existingSessionIdCookie: activeSessionId,
      customDb: db,
    });
    expect(repeatedClickWithSession.success).toBe(true);
    expect(repeatedClickWithSession.code).toBe('AUTH_ALREADY_VERIFIED');
    expect(repeatedClickWithSession.session?.firebaseUid).toBe(
      verified.session?.firebaseUid
    );

    // 5B. Repeated click on the already-consumed token_hash without an active session cookie
    const repeatedClickNoSession = await handleSupabaseAuthCallbackServer({
      tokenHash: 'valid-existing-hash-1234567890',
      type: 'email',
      customDb: db,
    });
    expect(repeatedClickNoSession.success).toBe(false);
    expect(repeatedClickNoSession.code).toBe('AUTH_EMAIL_LINK_ALREADY_USED');

    // 5C. Expired link
    const expiredResult = await handleSupabaseAuthCallbackServer({
      tokenHash: 'expired-token-hash-0000000000',
      type: 'email',
      customDb: db,
    });
    expect(expiredResult.success).toBe(false);
    expect(expiredResult.code).toBe('AUTH_EMAIL_LINK_EXPIRED');

    // 5D. Invalid link / missing credentials
    const invalidResult = await handleSupabaseAuthCallbackServer({
      tokenHash: 'bad',
      type: 'email',
      customDb: db,
    });
    expect(invalidResult.success).toBe(false);
    expect(invalidResult.code).toBe('AUTH_EMAIL_LINK_INVALID');

    const emptyResult = await handleSupabaseAuthCallbackServer({
      customDb: db,
    });
    expect(emptyResult.success).toBe(false);
    expect(emptyResult.code).toBe('AUTH_EMAIL_LINK_INVALID');
  });

  it('6. Enforces safe redirect validation, role-aware dashboard destinations, resend cooldown, and logout', async () => {
    const dashboardRedirect = validateSafeRedirectDestination(
      'https://supabase.com/dashboard/project/abc/auth/templates'
    );
    expect(dashboardRedirect.valid).toBe(false);
    expect(dashboardRedirect.rejectedReason).toBe(
      'SUPABASE_DASHBOARD_REDIRECT_FORBIDDEN'
    );
    expect(dashboardRedirect.sanitizedPath).toBe('/');

    expect(
      resolvePostVerificationRedirectDestination({ requestedReturnTo: '/' })
    ).toBe('/?tab=dashboard');
    expect(
      resolvePostVerificationRedirectDestination({
        requestedReturnTo: '/',
        primaryRole: 'organizer',
      })
    ).toBe('/?tab=organization');
    expect(
      resolvePostVerificationRedirectDestination({
        requestedReturnTo: '/',
        adminRole: 'super_admin',
      })
    ).toBe('/?tab=admin');
    expect(
      resolvePostVerificationRedirectDestination({
        requestedReturnTo: '/?tab=tracker',
        primaryRole: 'student',
      })
    ).toBe('/?tab=tracker');

    // Resend cooldown (30s) enforcement
    const t0 = 1_700_000_000_000;
    const firstSend = await requestEmailOtpServer({
      email: 'existing@nitk.edu.in',
      nowMs: t0,
    });
    expect(firstSend.success).toBe(true);

    const immediateResend = await requestEmailOtpServer({
      email: 'existing@nitk.edu.in',
      nowMs: t0 + 5_000,
    });
    expect(immediateResend.success).toBe(false);
    expect(immediateResend.code).toBe('AUTH_OTP_COOLDOWN_ACTIVE');
    expect(immediateResend.resendCooldownSeconds).toBe(25);

    // Verify 6-digit backup code and then sign out
    const verifiedOtp = await verifyEmailOtpServer({
      email: 'existing@nitk.edu.in',
      token: '123456',
      nowMs: t0 + 10_000,
      customDb: db,
    });
    expect(verifiedOtp.success).toBe(true);
    const otpAccessToken = extractCookieValue(
      verifiedOtp.setCookieHeaders,
      AUTH_COOKIE_NAMES.accessToken
    );

    const sessionCheckBeforeLogout = await inspectServerSession({
      accessToken: otpAccessToken,
      sessionId: verifiedOtp.session?.sessionId,
      nowMs: t0 + 15_000,
      customDb: db,
    });
    expect(sessionCheckBeforeLogout.authenticated).toBe(true);

    const signOutRes = await revokeServerSession({
      accessToken: otpAccessToken,
      sessionId: verifiedOtp.session?.sessionId,
      customDb: db,
    });
    expect(signOutRes.success).toBe(true);
    expect(signOutRes.setCookieHeaders.join(';')).toContain(
      AUTH_COOKIE_NAMES.accessToken
    );

    const sessionCheckAfterLogout = await inspectServerSession({
      accessToken: otpAccessToken,
      sessionId: verifiedOtp.session?.sessionId,
      nowMs: t0 + 20_000,
      customDb: db,
    });
    expect(sessionCheckAfterLogout.authenticated).toBe(false);
  });

  it('7. Provides EligibleIQ-branded Check Your Email, Verification Successful, Link Expired, and Resend Link screens and state transitions', () => {
    const dummyClientAdapter: AuthProviderAdapter = {
      signInWithGoogle: async () => ({
        uid: 'u1',
        email: 'a@b.com',
        displayName: 'Scholar',
        phoneNumber: null,
        emailVerified: true,
        providerIds: ['google'],
      }),
      signInWithEmail: async () => {
        throw new Error('disabled');
      },
      signUpWithEmail: async () => {
        throw new Error('disabled');
      },
      sendPasswordReset: async () => {},
      requestPhoneOtp: async () => ({ verificationSessionId: 's' }),
      verifyPhoneOtp: async () => {
        throw new Error('disabled');
      },
      signOut: async () => {},
    };

    const controller = new AuthFlowController(dummyClientAdapter);

    controller.handleEmailCallbackOutcome({
      status: 'verified',
      code: 'AUTH_EMAIL_VERIFIED',
      user: {
        uid: 'fb_123',
        email: 'scholar@iisc.ac.in',
        displayName: 'IISc Scholar',
        phoneNumber: null,
        emailVerified: true,
        providerIds: ['email_otp'],
      },
    });
    expect(controller.getState().mode).toBe('verification_success');
    expect(controller.getState().status).toBe('authenticated');

    controller.handleEmailCallbackOutcome({
      status: 'expired',
      code: 'AUTH_EMAIL_LINK_EXPIRED',
      email: 'scholar@iisc.ac.in',
    });
    expect(controller.getState().mode).toBe('link_expired');
    expect(controller.getState().error?.code).toBe('AUTH_EMAIL_LINK_EXPIRED');

    const expiredNormalized = normalizeAuthError(
      { code: 'AUTH_EMAIL_LINK_EXPIRED' },
      'otp'
    );
    expect(expiredNormalized.message).toContain('expired');

    const modalSource = fs.readFileSync(
      path.join(process.cwd(), 'components/AuthenticationModal.tsx'),
      'utf8'
    );
    expect(modalSource).toContain('data-testid="auth-check-your-email-screen"');
    expect(modalSource).toContain(
      'data-testid="auth-verification-successful-screen"'
    );
    expect(modalSource).toContain('data-testid="auth-link-expired-screen"');
    expect(modalSource).toContain('data-testid="auth-resend-link-screen"');
    expect(modalSource).toContain('Check Your Email');
    expect(modalSource).toContain('Verification Successful');
    expect(modalSource).toContain('Verification Link Expired');
    expect(modalSource).toContain('Send New Confirmation Link');
  });
});
