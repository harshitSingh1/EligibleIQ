import { ProviderConfigurationRequirement } from '@/lib/auth/auth-types';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateEmailInput(rawEmail: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const trimmed = (rawEmail ?? '').trim();
  if (!trimmed) {
    return {
      valid: false,
      normalized: '',
      error: 'This field is required.',
    };
  }
  const normalized = trimmed.toLowerCase();
  if (
    normalized.length > 150 ||
    /[\u0000-\u001f\u007f]/.test(normalized) ||
    !EMAIL_REGEX.test(normalized)
  ) {
    return {
      valid: false,
      normalized,
      error: 'Enter a valid email address.',
    };
  }
  const [localPart, domainPart] = normalized.split('@');
  if (
    !localPart ||
    !domainPart ||
    localPart.startsWith('.') ||
    localPart.endsWith('.') ||
    localPart.includes('..') ||
    domainPart.startsWith('.') ||
    domainPart.endsWith('.') ||
    domainPart.includes('..')
  ) {
    return {
      valid: false,
      normalized,
      error: 'Enter a valid email address.',
    };
  }
  return {
    valid: true,
    normalized,
  };
}

export function validatePasswordInput(
  rawPassword: string,
  mode: 'login' | 'signup' = 'login'
): {
  valid: boolean;
  error?: string;
} {
  const value = rawPassword ?? '';
  if (!value || value.trim().length === 0) {
    return {
      valid: false,
      error: 'This field is required.',
    };
  }
  if (mode === 'signup' && value.length < 6) {
    return {
      valid: false,
      error: 'Use at least 6 characters for your password.',
    };
  }
  if (mode === 'login' && value.length < 6) {
    return {
      valid: false,
      error: 'Use at least 6 characters for your password.',
    };
  }
  if (value.length > 128) {
    return {
      valid: false,
      error: 'Password cannot exceed 128 characters.',
    };
  }
  return { valid: true };
}

/**
 * Validates an Indian mobile number (10 digits starting with 6-9, with optional +91/91/0 prefix)
 * or a standard E.164 phone number (+ followed by 10-15 digits).
 * Never logs the raw phone number; returns a masked display string for UI and logs.
 */
export function validatePhoneIdentifier(rawPhone: string): {
  valid: boolean;
  normalizedE164: string;
  maskedDisplay: string;
  error?: string;
} {
  const trimmed = (rawPhone ?? '').trim();
  if (!trimmed) {
    return {
      valid: false,
      normalizedE164: '',
      maskedDisplay: '',
      error: 'This field is required.',
    };
  }

  // Strip spaces, hyphens, and parentheses
  const compact = trimmed.replace(/[\s\-()]/g, '');

  // Reject inputs with letters or invalid symbols
  if (!/^\+?\d+$/.test(compact)) {
    return {
      valid: false,
      normalizedE164: '',
      maskedDisplay: '',
      error: 'Enter a valid 10-digit mobile number (e.g. +91 98765 43210).',
    };
  }

  let normalizedE164 = '';

  // Case 1: 10-digit Indian mobile number starting with 6, 7, 8, or 9
  if (/^[6-9]\d{9}$/.test(compact)) {
    normalizedE164 = `+91${compact}`;
  }
  // Case 2: 11-digit with leading 0 (e.g. 09876543210)
  else if (/^0[6-9]\d{9}$/.test(compact)) {
    normalizedE164 = `+91${compact.slice(1)}`;
  }
  // Case 3: +91 or 91 followed by 10-digit Indian mobile number
  else if (/^\+?91[6-9]\d{9}$/.test(compact)) {
    const lastTen = compact.slice(-10);
    normalizedE164 = `+91${lastTen}`;
  }
  // Case 4: Explicit non-Indian E.164 number (+ followed by 11-15 digits, not +91 with invalid local number)
  else if (
    compact.startsWith('+') &&
    !compact.startsWith('+91') &&
    /^\+[1-9]\d{9,14}$/.test(compact)
  ) {
    normalizedE164 = compact;
  } else {
    return {
      valid: false,
      normalizedE164: '',
      maskedDisplay: '',
      error: 'Enter a valid 10-digit mobile number (e.g. +91 98765 43210).',
    };
  }

  const lastFour = normalizedE164.slice(-4);
  const countryPrefix = normalizedE164.startsWith('+91') ? '+91' : normalizedE164.slice(0, 3);
  const maskedDisplay = `${countryPrefix} ••••••${lastFour}`;

  return {
    valid: true,
    normalizedE164,
    maskedDisplay,
  };
}

export function validateOtpCodeInput(rawCode: string): {
  valid: boolean;
  sanitized: string;
  error?: string;
} {
  const trimmed = (rawCode ?? '').trim().replace(/\s+/g, '');
  if (!trimmed) {
    return {
      valid: false,
      sanitized: '',
      error: 'This field is required.',
    };
  }
  if (!/^\d{6}$/.test(trimmed)) {
    return {
      valid: false,
      sanitized: trimmed.replace(/\D/g, '').slice(0, 6),
      error: 'Enter the 6-digit numeric verification code.',
    };
  }
  return {
    valid: true,
    sanitized: trimmed,
  };
}

export function inspectProviderCapabilities(config: {
  projectId?: string;
  apiKey?: string;
  authDomain?: string;
  oAuthClientId?: string;
  recaptchaSiteKey?: string;
}): Record<'google' | 'phone_otp' | 'email_password', ProviderConfigurationRequirement> {
  const hasCoreFirebase = Boolean(config.projectId && config.apiKey && config.authDomain);
  const hasGoogleOAuth = Boolean(hasCoreFirebase && config.oAuthClientId);
  const hasRecaptchaKey = Boolean(
    config.recaptchaSiteKey && config.recaptchaSiteKey.trim().length > 0
  );

  return {
    google: {
      providerId: 'google.com',
      providerLabel: 'Continue with Google (OAuth 2.0)',
      status: hasGoogleOAuth
        ? 'configured_and_enabled'
        : 'sdk_wired_requires_console_config',
      missingSetting: hasGoogleOAuth
        ? 'None — Google OAuth is provisioned and active.'
        : 'Google Sign-In provider and OAuth Client ID in firebase-applet-config.json.',
      requiredEnvVars: ['firebase-applet-config.json (apiKey, authDomain, oAuthClientId)'],
      consoleSteps: [
        'Open Firebase Console → Authentication → Sign-in method.',
        'Enable the Google provider and select a project support email.',
        'Ensure the Cloud Run preview domain is listed under Authentication → Settings → Authorized domains.',
      ],
      domainAndSecurityRequirements: [
        'Uses signInWithPopup to comply with iframe and Cloud Run preview origin policies.',
        'Authorized domains must include the active *.run.app preview hostname and localhost.',
      ],
      localTestingPath:
        'Click "Continue with Google" in the Sign In dialog or run unit tests with a mocked AuthProviderAdapter.',
    },
    phone_otp: {
      providerId: 'phone',
      providerLabel: 'Mobile Number SMS OTP (Firebase Phone Auth)',
      status:
        hasCoreFirebase && hasRecaptchaKey
          ? 'configured_and_enabled'
          : 'sdk_wired_requires_console_config',
      missingSetting: hasRecaptchaKey
        ? 'Verify Phone provider is enabled in Firebase Console → Authentication → Sign-in method.'
        : 'Firebase Phone Authentication provider enablement + recaptchaSiteKey in firebase-applet-config.json (currently empty "").',
      requiredEnvVars: [
        'firebase-applet-config.json ("recaptchaSiteKey")',
        'NEXT_PUBLIC_FIREBASE_PHONE_AUTH_ENABLED (optional override once enabled in Firebase Console)',
      ],
      consoleSteps: [
        'Open Firebase Console → Authentication → Sign-in method → Enable "Phone" provider.',
        'Upgrade project to Blaze plan if sending live carrier SMS messages (required by Firebase Identity Platform for SMS delivery).',
        'Configure reCAPTCHA Enterprise / v2 invisible verifier and set "recaptchaSiteKey" in firebase-applet-config.json.',
        'For development without carrier SMS billing, add test phone numbers + 6-digit codes under Firebase Console → Authentication → Sign-in method → Phone → "Phone numbers for testing".',
      ],
      domainAndSecurityRequirements: [
        'Requires Firebase RecaptchaVerifier mounted to an in-DOM container element.',
        'Enforces a 30-second resend cooldown and Firebase Identity Platform SMS rate limits.',
      ],
      localTestingPath:
        'Add a test phone number in Firebase Console (Authentication → Sign-in method → Phone) or run `bun test lib/auth/__tests__/authentication.test.ts` for full 12-state OTP verification coverage.',
    },
    email_password: {
      providerId: 'password',
      providerLabel: 'Email & Password Authentication',
      status: hasCoreFirebase
        ? 'sdk_wired_requires_console_config'
        : 'unavailable',
      missingSetting:
        'Email/Password sign-in provider must be enabled in Firebase Console → Authentication → Sign-in method (ProvisionFirebase enables Google OAuth by default).',
      requiredEnvVars: ['firebase-applet-config.json (apiKey, authDomain, projectId)'],
      consoleSteps: [
        'Open Firebase Console → Authentication → Sign-in method.',
        'Click "Add new provider" → Select "Email/Password" → Toggle Enable → Save.',
        'Note: Firestore security rules require `request.auth.token.email_verified == true` for cloud writes; unverified email accounts retain local session storage until email verification completes.',
      ],
      domainAndSecurityRequirements: [
        'Minimum 6-character password enforced client-side and by Firebase Auth.',
        'Never stores plaintext passwords in localStorage, sessionStorage, or Firestore.',
      ],
      localTestingPath:
        'Enable Email/Password in Firebase Console to test live signup/login/reset, or run `bun test` for unit and state-machine verification.',
    },
  };
}
