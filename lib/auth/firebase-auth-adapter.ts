'use client';

import {
  User,
  ConfirmationResult,
  RecaptchaVerifier,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithPhoneNumber,
  updateProfile,
  signOut,
} from 'firebase/auth';
import { auth, googleProvider } from '@/lib/firebase';
import firebaseConfig from '@/firebase-applet-config.json';
import {
  AuthenticatedUserSummary,
  AuthProviderAdapter,
} from '@/lib/auth/auth-types';

export function toAuthenticatedUserSummary(user: User): AuthenticatedUserSummary {
  return {
    uid: user.uid,
    email: user.email || null,
    displayName: user.displayName || null,
    phoneNumber: user.phoneNumber || null,
    emailVerified: Boolean(user.emailVerified),
    providerIds: (user.providerData || [])
      .map((p) => p?.providerId)
      .filter((id): id is string => Boolean(id)),
  };
}

let activeConfirmationResult: ConfirmationResult | null = null;
let activeRecaptchaVerifier: RecaptchaVerifier | null = null;

function clearRecaptchaVerifier(): void {
  if (activeRecaptchaVerifier) {
    try {
      activeRecaptchaVerifier.clear();
    } catch {
      // Ignore cleanup errors
    }
    activeRecaptchaVerifier = null;
  }
}

export const AUTH_SYNC_CHANNEL_NAME = 'maukaloop_auth_sync_v1';

export function broadcastMultiTabAuthEvent(event: {
  type: 'AUTH_SIGNED_IN' | 'AUTH_SIGNED_OUT';
  user?: AuthenticatedUserSummary | null;
  timestamp: number;
}): void {
  if (typeof window === 'undefined') return;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(AUTH_SYNC_CHANNEL_NAME);
      channel.postMessage(event);
      channel.close();
    }
    window.localStorage.setItem(
      AUTH_SYNC_CHANNEL_NAME,
      JSON.stringify(event)
    );
  } catch {
    // Non-fatal in private browsing
  }
}

export async function fetchSupabaseServerSession(): Promise<AuthenticatedUserSummary | null> {
  if (typeof window === 'undefined') return null;
  try {
    const res = await fetch('/api/v1/auth/session', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const payload = (await res.json().catch(() => ({}))) as {
      authenticated?: boolean;
      session?: {
        firebaseUid?: string;
        supabaseUserId?: string;
        email?: string;
        displayName?: string;
        authMethod?: 'email_otp' | 'google';
        emailVerified?: boolean;
      } | null;
    };
    if (!payload.authenticated || !payload.session?.firebaseUid) {
      return null;
    }
    return {
      uid: payload.session.firebaseUid,
      supabaseUserId: payload.session.supabaseUserId || null,
      email: payload.session.email || null,
      displayName:
        payload.session.displayName ||
        payload.session.email?.split('@')[0] ||
        'EligibleIQ Scholar',
      phoneNumber: null,
      emailVerified: payload.session.emailVerified ?? true,
      providerIds: [payload.session.authMethod || 'email_otp'],
    };
  } catch {
    return null;
  }
}

export const firebaseAuthAdapter: AuthProviderAdapter = {
  async signInWithGoogle(): Promise<AuthenticatedUserSummary> {
    const credential = await signInWithPopup(auth, googleProvider);
    const summary = toAuthenticatedUserSummary(credential.user);
    broadcastMultiTabAuthEvent({
      type: 'AUTH_SIGNED_IN',
      user: summary,
      timestamp: Date.now(),
    });
    return summary;
  },

  async requestEmailOtp(email: string): Promise<{
    maskedEmail: string;
    expiresInSeconds?: number;
    resendCooldownSeconds?: number;
  }> {
    const res = await fetch('/api/v1/auth/otp/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const payload = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      code?: string;
      message?: string;
      maskedEmail?: string;
      expiresInSeconds?: number;
      resendCooldownSeconds?: number;
    };

    if (!res.ok || !payload.success) {
      const err = new Error(
        payload.message || 'Unable to send verification code.'
      ) as Error & { code: string };
      err.code = payload.code || 'AUTH_OTP_DELIVERY_FAILED';
      throw err;
    }

    return {
      maskedEmail: payload.maskedEmail || email,
      expiresInSeconds: payload.expiresInSeconds,
      resendCooldownSeconds: payload.resendCooldownSeconds,
    };
  },

  async verifyEmailOtp(
    email: string,
    otpCode: string
  ): Promise<AuthenticatedUserSummary> {
    const res = await fetch('/api/v1/auth/otp/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, token: otpCode }),
    });
    const payload = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      code?: string;
      message?: string;
      session?: {
        firebaseUid: string;
        supabaseUserId: string;
        email: string;
        displayName: string;
      };
    };

    if (!res.ok || !payload.success || !payload.session) {
      const err = new Error(
        payload.message || 'Invalid or expired verification code.'
      ) as Error & { code: string };
      err.code = payload.code || 'AUTH_OTP_INVALID';
      throw err;
    }

    const summary: AuthenticatedUserSummary = {
      uid: payload.session.firebaseUid,
      supabaseUserId: payload.session.supabaseUserId,
      email: payload.session.email,
      displayName: payload.session.displayName,
      phoneNumber: null,
      emailVerified: true,
      providerIds: ['email_otp'],
    };

    broadcastMultiTabAuthEvent({
      type: 'AUTH_SIGNED_IN',
      user: summary,
      timestamp: Date.now(),
    });
    return summary;
  },

  async signInWithEmail(
    email: string,
    password: string
  ): Promise<AuthenticatedUserSummary> {
    const credential = await signInWithEmailAndPassword(auth, email, password);
    return toAuthenticatedUserSummary(credential.user);
  },

  async signUpWithEmail(
    email: string,
    password: string,
    displayName?: string
  ): Promise<AuthenticatedUserSummary> {
    const credential = await createUserWithEmailAndPassword(auth, email, password);
    if (displayName && displayName.trim()) {
      try {
        await updateProfile(credential.user, {
          displayName: displayName.trim().slice(0, 100),
        });
      } catch {
        // Non-fatal if displayName update fails after account creation
      }
    }
    return toAuthenticatedUserSummary(credential.user);
  },

  async sendPasswordReset(email: string): Promise<void> {
    await sendPasswordResetEmail(auth, email);
  },

  async requestPhoneOtp(
    phoneE164: string,
    recaptchaContainerId = 'maukaloop-recaptcha-container'
  ): Promise<{ verificationSessionId: string }> {
    const hasConfiguredRecaptcha = Boolean(
      firebaseConfig.recaptchaSiteKey && firebaseConfig.recaptchaSiteKey.trim().length > 0
    );

    if (typeof window === 'undefined' || !hasConfiguredRecaptcha) {
      const configError = new Error(
        'Firebase Phone Authentication is not configured in firebase-applet-config.json.'
      ) as Error & { code: string };
      configError.code = 'auth/provider-not-configured';
      throw configError;
    }

    clearRecaptchaVerifier();
    activeRecaptchaVerifier = new RecaptchaVerifier(auth, recaptchaContainerId, {
      size: 'invisible',
    });

    const confirmation = await signInWithPhoneNumber(
      auth,
      phoneE164,
      activeRecaptchaVerifier
    );
    activeConfirmationResult = confirmation;
    return {
      verificationSessionId: confirmation.verificationId,
    };
  },

  async verifyPhoneOtp(otpCode: string): Promise<AuthenticatedUserSummary> {
    if (!activeConfirmationResult) {
      const expiredError = new Error(
        'No active verification session. Please request a new code.'
      ) as Error & { code: string };
      expiredError.code = 'auth/code-expired';
      throw expiredError;
    }

    const credential = await activeConfirmationResult.confirm(otpCode);
    activeConfirmationResult = null;
    clearRecaptchaVerifier();
    return toAuthenticatedUserSummary(credential.user);
  },

  async signOut(): Promise<void> {
    activeConfirmationResult = null;
    clearRecaptchaVerifier();
    try {
      await fetch('/api/v1/auth/session', { method: 'DELETE' });
    } catch {
      // Ignore network failure during logout cleanup
    }
    await signOut(auth);
    broadcastMultiTabAuthEvent({
      type: 'AUTH_SIGNED_OUT',
      user: null,
      timestamp: Date.now(),
    });
  },
};
