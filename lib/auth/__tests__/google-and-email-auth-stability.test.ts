import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { AuthFlowController } from '@/lib/auth/auth-state-machine';
import { normalizeAuthError } from '@/lib/auth/auth-errors';
import {
  validateEmailInput,
  validateOtpCodeInput,
} from '@/lib/auth/auth-validation';
import {
  AuthenticatedUserSummary,
  AuthProviderAdapter,
} from '@/lib/auth/auth-types';
import {
  requestEmailOtpServer,
  resetServerAuthMemoryState,
  setAuthPersistenceOverrideForTesting,
  setSupabaseAuthProviderOverride,
  verifyEmailOtpServer,
} from '@/lib/auth/supabase-auth-server';
import { createDeterministicAuthPersistenceRepository } from './test-auth-persistence';

function makeVerifiedUser(
  overrides?: Partial<AuthenticatedUserSummary>
): AuthenticatedUserSummary {
  return {
    uid: 'uid_verified_student_1',
    supabaseUserId: 'supa_verified_student_1',
    email: 'ananya@iitb.ac.in',
    displayName: 'Ananya Verma',
    phoneNumber: null,
    emailVerified: true,
    providerIds: ['email_otp'],
    authProvider: 'supabase',
    hasFirebaseAuth: false,
    hasSupabaseSession: true,
    canAccessFirestoreDirectly: false,
    ...overrides,
  };
}

function makeStubAdapter(
  overrides?: Partial<AuthProviderAdapter>
): AuthProviderAdapter {
  return {
    async signInWithGoogle() {
      return makeVerifiedUser({
        uid: 'firebase_google_uid_1',
        supabaseUserId: null,
        providerIds: ['google.com'],
        authProvider: 'firebase',
        hasFirebaseAuth: true,
        hasSupabaseSession: false,
        canAccessFirestoreDirectly: true,
      });
    },
    async requestEmailOtp(email: string) {
      return {
        maskedEmail: email,
        expiresInSeconds: 600,
        resendCooldownSeconds: 45,
      };
    },
    async verifyEmailOtp(email: string) {
      return makeVerifiedUser({ email });
    },
    async signInWithEmail() {
      throw new Error('Not used in passwordless flow');
    },
    async signUpWithEmail() {
      throw new Error('Not used in passwordless flow');
    },
    async sendPasswordReset() {
      throw new Error('Not used in passwordless flow');
    },
    async requestPhoneOtp() {
      throw new Error('Not used in passwordless flow');
    },
    async verifyPhoneOtp() {
      throw new Error('Not used in passwordless flow');
    },
    async signOut() {
      return;
    },
    ...overrides,
  };
}

describe('Google Sign-In & Passwordless Email Auth Stability', () => {
  beforeEach(() => {
    resetServerAuthMemoryState();
    setSupabaseAuthProviderOverride(null);
    setAuthPersistenceOverrideForTesting(
      createDeterministicAuthPersistenceRepository()
    );
  });

  afterEach(() => {
    setSupabaseAuthProviderOverride(null);
    resetServerAuthMemoryState();
  });

  it('validates email and 6-digit OTP inputs strictly and normalizes whitespace/case', () => {
    expect(validateEmailInput('').valid).toBe(false);
    expect(validateEmailInput('student@localhost').valid).toBe(false);
    expect(validateEmailInput('student..name@iitb.ac.in').valid).toBe(false);
    expect(validateEmailInput('.student@iitb.ac.in').valid).toBe(false);
    expect(validateEmailInput('student.@iitb.ac.in').valid).toBe(false);
    expect(validateEmailInput('student@iitb..ac.in').valid).toBe(false);
    expect(validateEmailInput('student\n@iitb.ac.in').valid).toBe(false);

    const validEmail = validateEmailInput('  Ananya.Verma+2026@IITB.AC.IN  ');
    expect(validEmail.valid).toBe(true);
    expect(validEmail.normalized).toBe('ananya.verma+2026@iitb.ac.in');

    expect(validateOtpCodeInput('12345').valid).toBe(false);
    expect(validateOtpCodeInput('12ab56').valid).toBe(false);
    const validOtp = validateOtpCodeInput(' 482 910 ');
    expect(validOtp.valid).toBe(true);
    expect(validOtp.sanitized).toBe('482910');
  });

  it('never reports authenticated success without a verified session for Google, Email OTP, or callback', async () => {
    // 1. Google returning unverified email must fail safely
    const unverifiedGoogleController = new AuthFlowController(
      makeStubAdapter({
        async signInWithGoogle() {
          return makeVerifiedUser({
            uid: 'firebase_unverified_1',
            emailVerified: false,
            authProvider: 'firebase',
            hasFirebaseAuth: true,
            canAccessFirestoreDirectly: false,
          });
        },
      })
    );
    const googleResult = await unverifiedGoogleController.signInWithGoogle();
    expect(googleResult).toBeNull();
    expect(unverifiedGoogleController.getState().status).toBe('error');
    expect(unverifiedGoogleController.getState().user).toBeNull();
    expect(unverifiedGoogleController.getState().error?.code).toBe(
      'AUTH_UNVERIFIED_EMAIL'
    );

    // 2. Email OTP returning unverified session must fail safely
    const unverifiedOtpController = new AuthFlowController(
      makeStubAdapter({
        async verifyEmailOtp(email: string) {
          return makeVerifiedUser({ email, emailVerified: false });
        },
      })
    );
    const sent = await unverifiedOtpController.requestEmailOtp(
      'ananya@iitb.ac.in',
      1_000_000
    );
    expect(sent).toBe(true);
    const otpResult = await unverifiedOtpController.verifyEmailOtp('123456');
    expect(otpResult).toBeNull();
    expect(unverifiedOtpController.getState().status).toBe('error');
    expect(unverifiedOtpController.getState().user).toBeNull();
    expect(unverifiedOtpController.getState().error?.code).toBe(
      'AUTH_UNVERIFIED_EMAIL'
    );

    // 3. Callback claiming ?auth_status=verified with null user must fail safely
    const callbackController = new AuthFlowController(makeStubAdapter());
    callbackController.handleEmailCallbackOutcome({
      status: 'verified',
      code: 'AUTH_EMAIL_VERIFIED',
      user: null,
    });
    expect(callbackController.getState().status).toBe('error');
    expect(callbackController.getState().mode).toBe('link_expired');
    expect(callbackController.getState().user).toBeNull();
    expect(callbackController.getState().error?.code).toBe(
      'AUTH_SESSION_NOT_ESTABLISHED'
    );

    // 4. Callback with verified user succeeds
    callbackController.handleEmailCallbackOutcome({
      status: 'verified',
      code: 'AUTH_EMAIL_VERIFIED',
      user: makeVerifiedUser(),
    });
    expect(callbackController.getState().status).toBe('authenticated');
    expect(callbackController.getState().mode).toBe('verification_success');
    expect(callbackController.getState().user?.emailVerified).toBe(true);
  });

  it('routes Google OAuth callback errors to login mode instead of email link_expired', () => {
    const controller = new AuthFlowController(makeStubAdapter());
    controller.handleEmailCallbackOutcome({
      status: 'error',
      code: 'AUTH_GOOGLE_CANCELLED',
    });
    expect(controller.getState().mode).toBe('login');
    expect(controller.getState().status).toBe('error');
    expect(controller.getState().error?.code).toBe('AUTH_GOOGLE_CANCELLED');
  });

  it('enforces per-email resend cooldowns, allows switching to a different email, and syncs server 429 cooldowns', async () => {
    let sendCalls = 0;
    const controller = new AuthFlowController(
      makeStubAdapter({
        async requestEmailOtp(email: string) {
          sendCalls += 1;
          if (email === 'throttled@iitb.ac.in') {
            const err = new Error('Please wait before resending.') as Error & {
              code: string;
              resendCooldownSeconds: number;
            };
            err.code = 'AUTH_OTP_COOLDOWN_ACTIVE';
            err.resendCooldownSeconds = 35;
            throw err;
          }
          return {
            maskedEmail: email,
            resendCooldownSeconds: 45,
          };
        },
      })
    );

    const t0 = 2_000_000;
    expect(await controller.requestEmailOtp('first@iitb.ac.in', t0)).toBe(true);
    expect(sendCalls).toBe(1);
    expect(controller.getState().resendAvailableAt).toBe(t0 + 45_000);

    // Same email within cooldown is blocked client-side without hitting provider
    expect(
      await controller.requestEmailOtp('FIRST@iitb.ac.in', t0 + 10_000)
    ).toBe(false);
    expect(sendCalls).toBe(1);
    expect(controller.getState().error?.code).toBe('AUTH_OTP_COOLDOWN_ACTIVE');

    // Editing to a different email is NOT blocked by the first email's cooldown
    expect(
      await controller.requestEmailOtp('second@iitb.ac.in', t0 + 10_000)
    ).toBe(true);
    expect(sendCalls).toBe(2);

    // Server 429 cooldown syncs resendAvailableAt on the controller
    expect(
      await controller.requestEmailOtp('throttled@iitb.ac.in', t0 + 15_000)
    ).toBe(false);
    expect(controller.getState().error?.code).toBe('AUTH_OTP_COOLDOWN_ACTIVE');
    expect(controller.getState().resendAvailableAt).toBe(t0 + 15_000 + 35_000);
  });

  it('prevents duplicate concurrent submissions and discards cancelled in-flight completions', async () => {
    let googleCalls = 0;
    let resolveGoogle!: (user: AuthenticatedUserSummary) => void;

    const controller = new AuthFlowController(
      makeStubAdapter({
        signInWithGoogle() {
          googleCalls += 1;
          return new Promise<AuthenticatedUserSummary>((resolve) => {
            resolveGoogle = resolve;
          });
        },
      })
    );

    const firstAttempt = controller.signInWithGoogle();
    const duplicateAttempt = controller.signInWithGoogle();
    expect(googleCalls).toBe(1);
    expect(await duplicateAttempt).toBeNull();

    // User cancels while popup/request is in flight
    controller.cancelCurrentOperation();
    expect(controller.getState().status).toBe('idle');

    // Late resolution must be ignored cleanly
    resolveGoogle(
      makeVerifiedUser({
        uid: 'late_google_uid',
        authProvider: 'firebase',
        hasFirebaseAuth: true,
      })
    );
    expect(await firstAttempt).toBeNull();
    expect(controller.getState().status).toBe('idle');
    expect(controller.getState().user).toBeNull();

    // Cancel during OTP verification preserves otp_entry mode and discards late resolution
    let resolveVerify!: (user: AuthenticatedUserSummary) => void;
    const otpController = new AuthFlowController(
      makeStubAdapter({
        verifyEmailOtp() {
          return new Promise<AuthenticatedUserSummary>((resolve) => {
            resolveVerify = resolve;
          });
        },
      })
    );
    await otpController.requestEmailOtp('student@iitb.ac.in', 3_000_000);
    const verifyPromise = otpController.verifyEmailOtp('654321');
    expect(otpController.getState().status).toBe('verifying_otp');

    otpController.cancelCurrentOperation();
    expect(otpController.getState().mode).toBe('otp_entry');
    expect(otpController.getState().status).toBe('otp_sent');

    resolveVerify(makeVerifiedUser());
    expect(await verifyPromise).toBeNull();
    expect(otpController.getState().user).toBeNull();
    expect(otpController.getState().mode).toBe('otp_entry');
  });

  it('normalizes Google and Email error codes without leaking provider internals', () => {
    const cases: Array<[string, string]> = [
      ['auth/popup-closed-by-user', 'auth/popup-closed-by-user'],
      ['auth/popup-blocked', 'auth/popup-blocked'],
      ['auth/invalid-api-key', 'auth/invalid-api-key'],
      ['AUTH_GOOGLE_CANCELLED', 'AUTH_GOOGLE_CANCELLED'],
      ['AUTH_OAUTH_STATE_MISMATCH', 'AUTH_OAUTH_STATE_MISMATCH'],
      ['otp_expired', 'otp_expired'],
      ['AUTH_OTP_COOLDOWN_ACTIVE', 'AUTH_OTP_COOLDOWN_ACTIVE'],
      ['AUTH_SESSION_NOT_ESTABLISHED', 'AUTH_SESSION_NOT_ESTABLISHED'],
      ['auth/network-request-failed', 'auth/network-request-failed'],
    ];

    for (const [rawCode, expectedCode] of cases) {
      const normalized = normalizeAuthError({ code: rawCode, message: 'raw internal' });
      expect(normalized.code).toBe(expectedCode);
      expect(normalized.message.length).toBeGreaterThan(10);
      expect(normalized.message).not.toContain('raw internal');
    }
  });

  it('never blocks email authentication when transactional email env vars are missing and preserves OTP attempts on 503', async () => {
    const persistence = createDeterministicAuthPersistenceRepository();
    setAuthPersistenceOverrideForTesting(persistence);
    const validSupaUuid = '770e8400-e29b-41d4-a716-446655440999';

    setSupabaseAuthProviderOverride({
      async sendEmailOtp() {
        return { sent: true };
      },
      async verifyEmailOtp(email: string, token: string) {
        if (token !== '654321') {
          return {
            verified: false,
            errorCode: 'AUTH_OTP_INVALID',
            errorMessage: 'Incorrect verification code.',
          };
        }
        return {
          verified: true,
          identity: {
            supabaseUserId: validSupaUuid,
            email,
            emailVerified: true,
            displayName: 'Meera Nair',
            authMethod: 'email_otp',
            accessToken: 'supa_access_no_resend_1',
            refreshToken: 'supa_refresh_no_resend_1',
            expiresInSeconds: 3600,
          },
        };
      },
      async verifyEmailTokenHash() {
        return { verified: false };
      },
      async getGoogleOAuthUrl() {
        return {};
      },
      async exchangeOAuthCode() {
        return { verified: false };
      },
      async refreshSession() {
        return { refreshed: false };
      },
      async verifyAccessToken() {
        return { valid: false };
      },
      async signOut() {},
    });

    const envWithoutTransactionalEmail: Record<string, string | undefined> = {
      RESEND_API_KEY: '',
      RESEND_WEBHOOK_SECRET: '',
      SENDGRID_API_KEY: '',
      NEXT_PUBLIC_VAPID_PUBLIC_KEY: '',
      VAPID_PRIVATE_KEY: '',
    };

    const sendRes = await requestEmailOtpServer({
      email: 'meera@nitk.edu.in',
      ipKey: 'test-ip-no-resend',
      customEnv: envWithoutTransactionalEmail,
      nowMs: 5_000_000,
    });
    expect(sendRes.status).toBe(200);
    expect(sendRes.success).toBe(true);

    // Temporarily clear provider override and pass empty Supabase env -> 503 must NOT consume attempts
    setSupabaseAuthProviderOverride(null);
    for (let i = 0; i < 6; i += 1) {
      const unconfiguredRes = await verifyEmailOtpServer({
        email: 'meera@nitk.edu.in',
        token: '654321',
        ipKey: `test-ip-503-${i}`,
        customEnv: {
          ...envWithoutTransactionalEmail,
          SUPABASE_URL: '',
          NEXT_PUBLIC_SUPABASE_URL: '',
          SUPABASE_ANON_KEY: '',
          NEXT_PUBLIC_SUPABASE_ANON_KEY: '',
        },
        nowMs: 5_010_000 + i * 1000,
      });
      expect(unconfiguredRes.status).toBe(503);
      expect(unconfiguredRes.code).toBe('AUTH_PROVIDER_AWAITING_CREDENTIALS');
    }

    // Restore provider -> challenge must NOT be locked and valid OTP verifies cleanly
    setSupabaseAuthProviderOverride({
      async sendEmailOtp() {
        return { sent: true };
      },
      async verifyEmailOtp(email: string, token: string) {
        if (token !== '654321') {
          return { verified: false, errorCode: 'AUTH_OTP_INVALID' };
        }
        return {
          verified: true,
          identity: {
            supabaseUserId: validSupaUuid,
            email,
            emailVerified: true,
            displayName: 'Meera Nair',
            authMethod: 'email_otp',
            accessToken: 'supa_access_no_resend_1',
            refreshToken: 'supa_refresh_no_resend_1',
            expiresInSeconds: 3600,
          },
        };
      },
      async verifyEmailTokenHash() {
        return { verified: false };
      },
      async getGoogleOAuthUrl() {
        return {};
      },
      async exchangeOAuthCode() {
        return { verified: false };
      },
      async refreshSession() {
        return { refreshed: false };
      },
      async verifyAccessToken() {
        return { valid: false };
      },
      async signOut() {},
    });

    const verifiedRes = await verifyEmailOtpServer({
      email: 'meera@nitk.edu.in',
      token: '654321',
      ipKey: 'test-ip-verify-ok',
      customEnv: envWithoutTransactionalEmail,
      nowMs: 5_030_000,
    });
    expect(verifiedRes.status).toBe(200);
    expect(verifiedRes.success).toBe(true);
    expect(verifiedRes.session?.emailVerified).toBe(true);
    expect(verifiedRes.session?.email).toBe('meera@nitk.edu.in');
  });

  it('retains Google Sign-In, passwordless email, guest browsing, and password and zero SMS/WhatsApp inputs in AuthenticationModal', () => {
    const modalPath = path.join(
      process.cwd(),
      'components',
      'AuthenticationModal.tsx'
    );
    const source = fs.readFileSync(modalPath, 'utf8');

    expect(source).toContain('Continue with Google');
    expect(source).toContain('Continue with email');
    expect(source).toContain('Continue browsing without signing in');
    expect(source).toContain('Cancel sign-in attempt');

    // Password entry is primary, OTP is available for email recovery.
    expect(source).toMatch(/type=["']password["']/i);
    expect(source).toContain('Forgot password?');
    expect(source).toContain('new-password');
    expect(source).toContain('current-password');
    expect(source).toContain('/?tab=passport');
    expect(source).not.toMatch(/type=["']tel["']/i);
    expect(source).not.toMatch(/whatsapp/i);
    expect(source).not.toMatch(/send\s+sms|mobile\s+otp/i);
  });
});
