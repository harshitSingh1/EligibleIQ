import {
  AuthMethodTab,
  NormalizedAuthError,
} from '@/lib/auth/auth-types';
import { inspectProviderCapabilities } from '@/lib/auth/auth-validation';
import firebaseConfig from '@/firebase-applet-config.json';

/**
 * Scrubs any accidental tokens, stack traces, API keys, or raw JSON from error strings.
 */
export function scrubSensitiveErrorText(raw: string): string {
  return raw
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[redacted-key]')
    .replace(/eyJ[0-9A-Za-z\-_]+\.[0-9A-Za-z\-_]+\.[0-9A-Za-z\-_]+/g, '[redacted-token]')
    .replace(/\+?\d{10,15}/g, '[redacted-phone]');
}

/**
 * Central Error Normalization Layer (Prompt 10 Section 7)
 * Translates Firebase Auth & provider errors into concise, actionable, non-leaking messages.
 */
export function normalizeAuthError(
  error: unknown,
  method: AuthMethodTab = 'google'
): NormalizedAuthError {
  const capabilities = inspectProviderCapabilities(firebaseConfig);
  const configForMethod =
    method === 'google'
      ? capabilities.google
      : method === 'otp'
      ? capabilities.phone_otp
      : capabilities.email_password;

  const rawCode =
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code
      : '';

  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
      ? error
      : 'Unknown authentication error';

  const code =
    rawCode ||
    (rawMessage.includes('auth/')
      ? rawMessage.match(/auth\/[a-z0-9\-]+/i)?.[0]?.toLowerCase() || 'auth/unknown'
      : 'auth/unknown');

  switch (code) {
    case 'auth/invalid-email':
    case 'AUTH_INVALID_EMAIL':
      return {
        code,
        category: 'field_validation',
        message: 'Enter a valid email address.',
        fieldErrors: { email: 'Enter a valid email address.' },
      };

    case 'auth/missing-email':
      return {
        code,
        category: 'field_validation',
        message: 'This field is required.',
        fieldErrors: { email: 'This field is required.' },
      };

    case 'auth/missing-password':
      return {
        code,
        category: 'field_validation',
        message: 'This field is required.',
        fieldErrors: { password: 'This field is required.' },
      };

    case 'auth/weak-password':
      return {
        code,
        category: 'field_validation',
        message: 'Use at least 6 characters for your password.',
        fieldErrors: { password: 'Use at least 6 characters for your password.' },
      };

    case 'auth/invalid-phone-number':
    case 'auth/missing-phone-number':
      return {
        code,
        category: 'field_validation',
        message: 'Enter a valid 10-digit mobile number (e.g. +91 98765 43210).',
        fieldErrors: {
          identifier: 'Enter a valid 10-digit mobile number (e.g. +91 98765 43210).',
        },
      };

    case 'auth/invalid-verification-code':
    case 'auth/missing-verification-code':
    case 'AUTH_OTP_INVALID':
    case 'AUTH_OTP_MALFORMED':
      return {
        code,
        category: 'auth_failure',
        message: "That code doesn't look right. Check it and try again.",
        fieldErrors: {
          otpCode: "That code doesn't look right. Check it and try again.",
        },
      };

    case 'AUTH_EMAIL_LINK_INVALID':
    case 'AUTH_CALLBACK_MISSING_CREDENTIALS':
      return {
        code,
        category: 'auth_failure',
        message:
          'This verification link is invalid or incomplete. Request a new confirmation link below.',
      };

    case 'AUTH_EMAIL_LINK_EXPIRED':
    case 'AUTH_EMAIL_LINK_ALREADY_USED':
      return {
        code,
        category: 'auth_failure',
        message:
          code === 'AUTH_EMAIL_LINK_ALREADY_USED'
            ? 'This confirmation link has already been used. Request a fresh link below if you still need to sign in.'
            : 'This confirmation link has expired. Request a new link below to continue.',
      };

    case 'SUPABASE_DASHBOARD_REDIRECT_FORBIDDEN':
      return {
        code,
        category: 'provider_config',
        message:
          'Redirect to the Supabase dashboard was blocked for security. Please use the EligibleIQ verification link.',
      };

    case 'AUTH_SESSION_NOT_ESTABLISHED':
      return {
        code,
        category: 'auth_failure',
        message:
          'We could not confirm an active verified session. Please request a fresh confirmation link or try signing in again.',
      };

    case 'AUTH_UNVERIFIED_EMAIL':
      return {
        code,
        category: 'auth_failure',
        message:
          'Your email address must be verified before signing in. Please confirm your email and try again.',
      };

    case 'AUTH_IDENTITY_CONFLICT':
    case 'AUTH_UNVERIFIED_EXISTING_ACCOUNT_LINK_BLOCKED':
      return {
        code,
        category: 'auth_failure',
        message:
          'This email could not be automatically linked to an existing account. Sign in using your original sign-in method.',
      };

    case 'AUTH_ACCOUNT_INACTIVE':
      return {
        code,
        category: 'auth_failure',
        message:
          'This account is not currently active. Contact support if you need assistance.',
      };

    case 'AUTH_OTP_DELIVERY_FAILED':
    case 'SUPABASE_OTP_SEND_FAILED':
      return {
        code,
        category: 'auth_failure',
        message:
          'Unable to send the verification email right now. Please try again shortly or continue with Google.',
      };

    case 'OAUTH_INIT_FAILED':
    case 'AUTH_GOOGLE_PROVIDER_ERROR':
    case 'AUTH_OAUTH_EXCHANGE_FAILED':
    case 'AUTH_OAUTH_MISSING_CODE':
      return {
        code,
        category: 'auth_failure',
        message:
          'Google sign-in could not be completed right now. Please try again or continue with your email.',
      };

    case 'AUTH_OAUTH_STATE_MISMATCH':
    case 'AUTH_OAUTH_STATE_EXPIRED':
    case 'AUTH_OAUTH_CODE_REPLAYED':
      return {
        code,
        category: 'auth_failure',
        message:
          'Your Google sign-in session expired or was already used. Please try signing in again.',
      };

    case 'AUTH_LOGOUT_REMOTE_FAILED':
    case 'AUTH_LOGOUT_PERSISTENCE_FAILED':
      return {
        code,
        category: 'network_failure',
        message:
          'Local private access was blocked, but remote sign-out could not be confirmed. Please retry signing out once connected.',
      };

    case 'auth/code-expired':
    case 'auth/session-expired':
    case 'AUTH_OTP_EXPIRED':
    case 'AUTH_OTP_ALREADY_USED':
    case 'otp_expired':
      return {
        code,
        category: 'auth_failure',
        message: 'This code has expired. Request a new one.',
        fieldErrors: {
          otpCode: 'This code has expired. Request a new one.',
        },
      };

    case 'AUTH_OTP_LOCKED':
    case 'AUTH_OTP_RATE_LIMITED':
    case 'AUTH_OTP_COOLDOWN_ACTIVE':
    case 'AUTH_CALLBACK_RATE_LIMITED':
      return {
        code,
        category: 'rate_limit',
        message:
          rawMessage && rawMessage !== 'Unknown authentication error'
            ? scrubSensitiveErrorText(rawMessage)
            : 'Too many verification attempts. Please wait before requesting a new code.',
      };

    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return {
        code,
        category: 'auth_failure',
        message: 'The email or password is incorrect.',
      };

    case 'auth/email-already-in-use':
      return {
        code,
        category: 'auth_failure',
        message:
          'An account with this email already exists. Sign in instead or continue with Google.',
        fieldErrors: {
          email: 'An account with this email already exists.',
        },
      };

    case 'auth/account-exists-with-different-credential':
    case 'auth/credential-already-in-use':
      return {
        code,
        category: 'auth_failure',
        message:
          'An account already exists with this email using a different sign-in method. Try continuing with Google.',
      };

    case 'auth/user-disabled':
      return {
        code,
        category: 'auth_failure',
        message: 'This account has been disabled. Contact support if you need assistance.',
      };

    case 'auth/too-many-requests':
    case 'auth/quota-exceeded':
      return {
        code,
        category: 'rate_limit',
        message: 'Too many attempts. Please wait before trying again.',
      };

    case 'auth/network-request-failed':
    case 'auth/timeout':
      return {
        code,
        category: 'network_failure',
        message: "We couldn't connect. Check your connection and try again.",
      };

    case 'auth/popup-blocked':
      return {
        code,
        category: 'provider_config',
        message:
          'Your browser blocked the sign-in window. Allow pop-ups or continue with your email code.',
      };

    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
    case 'auth/user-cancelled':
    case 'AUTH_GOOGLE_CANCELLED':
      return {
        code,
        category: 'user_cancelled',
        message: 'Sign-in window was closed before completion. You can try again anytime.',
      };

    case 'auth/operation-not-allowed':
    case 'auth/unauthorized-domain':
    case 'auth/billing-not-enabled':
    case 'auth/invalid-app-credential':
    case 'auth/invalid-api-key':
    case 'auth/app-not-authorized':
    case 'auth/web-storage-unsupported':
    case 'auth/captcha-check-failed':
    case 'auth/missing-client-identifier':
    case 'auth/provider-not-configured':
    case 'AUTH_PROVIDER_AWAITING_CREDENTIALS':
      return {
        code,
        category: 'provider_config',
        message:
          code === 'AUTH_PROVIDER_AWAITING_CREDENTIALS'
            ? 'Email verification code delivery is configured and awaiting Supabase Auth credentials. You can continue with Google right now.'
            : method === 'google'
              ? 'Google Sign-In is not configured for this environment yet. You can continue with passwordless email or browse as a guest.'
              : "This sign-in method isn't configured yet. Choose another available option.",
        configGuidance: configForMethod,
      };

    default:
      return {
        code: scrubSensitiveErrorText(code),
        category: 'auth_failure',
        message:
          method === 'otp'
            ? 'Could not complete verification right now. Please try again or continue with Google.'
            : 'Could not complete sign-in right now. Please try again.',
      };
  }
}
