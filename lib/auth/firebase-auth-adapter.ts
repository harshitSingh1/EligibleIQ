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
import {
  auth,
  googleProvider,
  resolvedFirebaseClientConfig,
} from '@/lib/firebase';
import firebaseConfig from '@/firebase-applet-config.json';
import {
  AuthenticatedUserSummary,
  AuthProviderAdapter,
} from '@/lib/auth/auth-types';
export {
  validateOAuthPopupMessageEvent,
  createOAuthPopupMessageListener,
  type VerifiedOAuthPopupMessage,
} from '@/lib/auth/oauth-popup-bridge';
import type { ServerSessionLookupResult } from '@/lib/auth/session-lifecycle';

export function toAuthenticatedUserSummary(user: User): AuthenticatedUserSummary {
  const emailVerified = Boolean(user.emailVerified);
  return {
    uid: user.uid,
    supabaseUserId: null,
    email: user.email || null,
    displayName: user.displayName || null,
    phoneNumber: user.phoneNumber || null,
    emailVerified,
    providerIds: (user.providerData || [])
      .map((p) => p?.providerId)
      .filter((id): id is string => Boolean(id)),
    authProvider: 'firebase',
    hasFirebaseAuth: true,
    hasSupabaseSession: false,
    canAccessFirestoreDirectly: emailVerified,
  };
}

let activeConfirmationResult: ConfirmationResult | null = null;
let activeRecaptchaVerifier: RecaptchaVerifier | null = null;
let googleSignInInFlight = false;

function createAuthAdapterError(
  code: string,
  message: string,
  extra?: { resendCooldownSeconds?: number }
): Error & { code: string; resendCooldownSeconds?: number } {
  const err = new Error(message) as Error & {
    code: string;
    resendCooldownSeconds?: number;
  };
  err.code = code;
  if (typeof extra?.resendCooldownSeconds === 'number') {
    err.resendCooldownSeconds = extra.resendCooldownSeconds;
  }
  return err;
}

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

export const AUTH_SYNC_TAB_ID = `tab_${Math.random().toString(36).slice(2, 12)}`;

export function broadcastMultiTabAuthEvent(event: {
  type: 'AUTH_SIGNED_IN' | 'AUTH_SIGNED_OUT' | 'AUTH_SESSION_REFRESHED';
  timestamp: number;
}): void {
  if (typeof window === 'undefined') return;
  // Strictly non-sensitive signal only — never transmit tokens, cookies, emails, or UIDs
  const signalPayload = {
    type: event.type,
    timestamp: event.timestamp,
    tabId: AUTH_SYNC_TAB_ID,
  };
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(AUTH_SYNC_CHANNEL_NAME);
      channel.postMessage(signalPayload);
      channel.close();
    }
    window.localStorage.setItem(
      AUTH_SYNC_CHANNEL_NAME,
      JSON.stringify(signalPayload)
    );
  } catch {
    // Non-fatal in private browsing
  }
}

type ServerSessionPayload = {
  authenticated?: boolean;
  refreshed?: boolean;
  providerUnavailable?: boolean;
  code?: string;
  session?: {
    firebaseUid?: string;
    supabaseUserId?: string;
    email?: string;
    displayName?: string;
    authMethod?: 'email_otp' | 'google';
    emailVerified?: boolean;
    authProvider?: 'supabase';
    expiresAtMs?: number;
  } | null;
};

function parseServerSessionPayload(
  resOk: boolean,
  status: number,
  payload: ServerSessionPayload
): ServerSessionLookupResult {
  if (status === 503 || status === 502 || status === 504 || payload.providerUnavailable) {
    return {
      status: 'provider_unavailable',
      code: payload.code || 'AUTH_PROVIDER_UNAVAILABLE',
      retryable: true,
    };
  }

  if (!resOk) {
    return {
      status: 'unauthenticated',
      code: payload.code || 'AUTH_SESSION_INVALID',
    };
  }

  if (
    !payload.authenticated ||
    !payload.session?.firebaseUid ||
    !payload.session?.supabaseUserId ||
    payload.session.emailVerified !== true
  ) {
    return {
      status: 'unauthenticated',
      code: payload.code || 'AUTH_UNAUTHENTICATED',
    };
  }

  return {
    status: 'authenticated',
    code: payload.code || 'AUTH_SESSION_VALID',
    refreshed: Boolean(payload.refreshed),
    expiresAtMs:
      typeof payload.session.expiresAtMs === 'number'
        ? payload.session.expiresAtMs
        : null,
    user: {
      uid: payload.session.firebaseUid,
      supabaseUserId: payload.session.supabaseUserId,
      email: payload.session.email || null,
      displayName:
        payload.session.displayName ||
        payload.session.email?.split('@')[0] ||
        'EligibleIQ Scholar',
      phoneNumber: null,
      emailVerified: true,
      providerIds: [payload.session.authMethod || 'email_otp'],
      authProvider: 'supabase',
      hasFirebaseAuth: false,
      hasSupabaseSession: true,
      canAccessFirestoreDirectly: false,
    },
  };
}

let inFlightSessionFetch: Promise<ServerSessionLookupResult> | null = null;
let inFlightSessionRefresh: Promise<ServerSessionLookupResult> | null = null;
let activeAuthNetworkEpoch = 0;
const activeSessionAbortControllers = new Set<AbortController>();

export function invalidatePendingAuthNetworkRequests(): void {
  activeAuthNetworkEpoch += 1;
  for (const controller of activeSessionAbortControllers) {
    try {
      controller.abort();
    } catch {
      // Ignore abort errors
    }
  }
  activeSessionAbortControllers.clear();
  inFlightSessionFetch = null;
  inFlightSessionRefresh = null;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 8000,
  trackForAbort = false
): Promise<Response> {
  const controller = new AbortController();
  if (trackForAbort) {
    activeSessionAbortControllers.add(controller);
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (trackForAbort) {
      activeSessionAbortControllers.delete(controller);
    }
  }
}

export async function fetchSupabaseServerSessionDetailed(): Promise<ServerSessionLookupResult> {
  if (typeof window === 'undefined') {
    return { status: 'unauthenticated', code: 'SSR_NO_WINDOW' };
  }
  if (inFlightSessionFetch) {
    return inFlightSessionFetch;
  }

  const requestEpoch = activeAuthNetworkEpoch;
  const promise = (async (): Promise<ServerSessionLookupResult> => {
    try {
      const res = await fetchWithTimeout(
        '/api/v1/auth/session',
        {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
        },
        8000,
        true
      );
      if (requestEpoch !== activeAuthNetworkEpoch) {
        return { status: 'unauthenticated', code: 'AUTH_REQUEST_CANCELLED' };
      }
      const payload = (await res.json().catch(() => ({}))) as ServerSessionPayload;
      if (requestEpoch !== activeAuthNetworkEpoch) {
        return { status: 'unauthenticated', code: 'AUTH_REQUEST_CANCELLED' };
      }
      return parseServerSessionPayload(res.ok, res.status, payload);
    } catch {
      if (requestEpoch !== activeAuthNetworkEpoch) {
        return { status: 'unauthenticated', code: 'AUTH_REQUEST_CANCELLED' };
      }
      return {
        status: 'provider_unavailable',
        code: 'AUTH_SESSION_NETWORK_ERROR',
        retryable: true,
      };
    }
  })();

  inFlightSessionFetch = promise.finally(() => {
    if (inFlightSessionFetch === promise) {
      inFlightSessionFetch = null;
    }
  });

  return inFlightSessionFetch;
}

export async function refreshSupabaseServerSession(): Promise<ServerSessionLookupResult> {
  if (typeof window === 'undefined') {
    return { status: 'unauthenticated', code: 'SSR_NO_WINDOW' };
  }
  if (inFlightSessionRefresh) {
    return inFlightSessionRefresh;
  }

  const requestEpoch = activeAuthNetworkEpoch;
  const promise = (async (): Promise<ServerSessionLookupResult> => {
    try {
      const res = await fetchWithTimeout(
        '/api/v1/auth/session',
        {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
          },
        },
        8000,
        true
      );
      if (requestEpoch !== activeAuthNetworkEpoch) {
        return { status: 'unauthenticated', code: 'AUTH_REQUEST_CANCELLED' };
      }
      const payload = (await res.json().catch(() => ({}))) as ServerSessionPayload;
      if (requestEpoch !== activeAuthNetworkEpoch) {
        return { status: 'unauthenticated', code: 'AUTH_REQUEST_CANCELLED' };
      }
      const result = parseServerSessionPayload(res.ok, res.status, payload);
      if (result.status === 'authenticated') {
        broadcastMultiTabAuthEvent({
          type: 'AUTH_SESSION_REFRESHED',
          timestamp: Date.now(),
        });
      }
      return result;
    } catch {
      if (requestEpoch !== activeAuthNetworkEpoch) {
        return { status: 'unauthenticated', code: 'AUTH_REQUEST_CANCELLED' };
      }
      return {
        status: 'provider_unavailable',
        code: 'AUTH_REFRESH_NETWORK_ERROR',
        retryable: true,
      };
    }
  })();

  inFlightSessionRefresh = promise.finally(() => {
    if (inFlightSessionRefresh === promise) {
      inFlightSessionRefresh = null;
    }
  });

  return inFlightSessionRefresh;
}

export async function fetchSupabaseServerSession(): Promise<AuthenticatedUserSummary | null> {
  const result = await fetchSupabaseServerSessionDetailed();
  return result.status === 'authenticated' ? result.user : null;
}

export const firebaseAuthAdapter: AuthProviderAdapter = {
  async signInWithGoogle(): Promise<AuthenticatedUserSummary> {
    if (typeof window === 'undefined' || !resolvedFirebaseClientConfig.apiKey || !auth) {
      throw createAuthAdapterError(
        'auth/provider-not-configured',
        'Google Sign-In is not configured in this environment. Please use passwordless email sign-in or continue as a guest.'
      );
    }

    if (googleSignInInFlight) {
      throw createAuthAdapterError(
        'auth/cancelled-popup-request',
        'A Google Sign-In popup is already in progress.'
      );
    }

    googleSignInInFlight = true;
    try {
      googleProvider.setCustomParameters({ prompt: 'select_account' });
      const credential = await signInWithPopup(auth, googleProvider);
      if (!credential?.user?.uid) {
        throw createAuthAdapterError(
          'AUTH_SESSION_NOT_ESTABLISHED',
          'Google sign-in did not establish a verified session. Please try again.'
        );
      }

      if (!credential.user.emailVerified) {
        try {
          await signOut(auth);
        } catch {
          // Ignore cleanup errors
        }
        throw createAuthAdapterError(
          'AUTH_UNVERIFIED_EMAIL',
          'Your Google account email must be verified before signing in.'
        );
      }

      const idToken = await credential.user.getIdToken();
      if (!idToken) {
        throw createAuthAdapterError(
          'AUTH_SESSION_NOT_ESTABLISHED',
          'Your Google session could not be verified. Please try signing in again.'
        );
      }

      const summary = toAuthenticatedUserSummary(credential.user);
      broadcastMultiTabAuthEvent({
        type: 'AUTH_SIGNED_IN',
        timestamp: Date.now(),
      });
      return summary;
    } finally {
      googleSignInInFlight = false;
    }
  },

  async requestEmailOtp(email: string): Promise<{
    maskedEmail: string;
    expiresInSeconds?: number;
    resendCooldownSeconds?: number;
  }> {
    let res: Response;
    try {
      res = await fetch('/api/v1/auth/otp/send', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
    } catch {
      throw createAuthAdapterError(
        'auth/network-request-failed',
        'Network connection issue. Please check your internet connection and try again.'
      );
    }

    const payload = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      code?: string;
      message?: string;
      maskedEmail?: string;
      expiresInSeconds?: number;
      resendCooldownSeconds?: number;
    };

    if (!res.ok || !payload.success) {
      throw createAuthAdapterError(
        payload.code || 'AUTH_OTP_DELIVERY_FAILED',
        payload.message || 'Unable to send verification code.',
        {
          resendCooldownSeconds:
            typeof payload.resendCooldownSeconds === 'number'
              ? payload.resendCooldownSeconds
              : undefined,
        }
      );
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
    let res: Response;
    try {
      res = await fetch('/api/v1/auth/otp/verify', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, token: otpCode }),
      });
    } catch {
      throw createAuthAdapterError(
        'auth/network-request-failed',
        'Network connection issue. Please check your internet connection and try again.'
      );
    }

    const payload = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      code?: string;
      message?: string;
      session?: {
        firebaseUid: string;
        supabaseUserId: string;
        email: string;
        displayName: string;
        emailVerified?: boolean;
      };
    };

    if (
      !res.ok ||
      !payload.success ||
      !payload.session ||
      !payload.session.firebaseUid ||
      !payload.session.supabaseUserId
    ) {
      throw createAuthAdapterError(
        payload.code || 'AUTH_OTP_INVALID',
        payload.message || 'Invalid or expired verification code.'
      );
    }

    if (payload.session.emailVerified !== true) {
      throw createAuthAdapterError(
        'AUTH_UNVERIFIED_EMAIL',
        'Email verification could not be confirmed by the authentication server.'
      );
    }

    const summary: AuthenticatedUserSummary = {
      uid: payload.session.firebaseUid,
      supabaseUserId: payload.session.supabaseUserId,
      email: payload.session.email,
      displayName: payload.session.displayName,
      phoneNumber: null,
      emailVerified: true,
      providerIds: ['email_otp'],
      authProvider: 'supabase',
      hasFirebaseAuth: false,
      hasSupabaseSession: true,
      canAccessFirestoreDirectly: false,
    };

    broadcastMultiTabAuthEvent({
      type: 'AUTH_SIGNED_IN',
      timestamp: Date.now(),
    });
    return summary;
  },

  async signInWithEmail(
    email: string,
    password: string
  ): Promise<AuthenticatedUserSummary> {
    if (!auth) {
      throw createAuthAdapterError(
        'auth/provider-not-configured',
        'Firebase email sign-in is not configured in this environment.'
      );
    }
    const credential = await signInWithEmailAndPassword(auth, email, password);
    return toAuthenticatedUserSummary(credential.user);
  },

  async signUpWithEmail(
    email: string,
    password: string,
    displayName?: string
  ): Promise<AuthenticatedUserSummary> {
    if (!auth) {
      throw createAuthAdapterError(
        'auth/provider-not-configured',
        'Firebase email registration is not configured in this environment.'
      );
    }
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
    if (!auth) {
      throw createAuthAdapterError(
        'auth/provider-not-configured',
        'Password reset is not configured in this environment.'
      );
    }
    await sendPasswordResetEmail(auth, email);
  },

  async requestPhoneOtp(
    phoneE164: string,
    recaptchaContainerId = 'maukaloop-recaptcha-container'
  ): Promise<{ verificationSessionId: string }> {
    const hasConfiguredRecaptcha = Boolean(
      firebaseConfig.recaptchaSiteKey && firebaseConfig.recaptchaSiteKey.trim().length > 0
    );

    if (typeof window === 'undefined' || !hasConfiguredRecaptcha || !auth) {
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
    googleSignInInFlight = false;
    invalidatePendingAuthNetworkRequests();

    // Immediately notify other tabs so local private access is blocked across windows
    broadcastMultiTabAuthEvent({
      type: 'AUTH_SIGNED_OUT',
      timestamp: Date.now(),
    });

    const logoutFailures: string[] = [];

    if (typeof window !== 'undefined') {
      try {
        const res = await fetchWithTimeout('/api/v1/auth/session', {
          method: 'DELETE',
          credentials: 'include',
          cache: 'no-store',
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
          },
        });
        const payload = (await res.json().catch(() => ({}))) as {
          success?: boolean;
          remoteRevoked?: boolean;
          message?: string;
        };
        if (
          !res.ok ||
          payload.success === false ||
          payload.remoteRevoked === false
        ) {
          logoutFailures.push(
            payload.message || 'Server session termination failed.'
          );
        }
      } catch {
        logoutFailures.push(
          'Unable to reach the authentication server to terminate your remote session.'
        );
      }
    }

    if (auth && (resolvedFirebaseClientConfig.apiKey || auth.currentUser)) {
      try {
        await signOut(auth);
      } catch {
        logoutFailures.push(
          'Firebase client sign-out did not complete cleanly.'
        );
      }
    }

    if (logoutFailures.length > 0) {
      throw createAuthAdapterError(
        'AUTH_LOGOUT_REMOTE_FAILED',
        `Local private access has been locked, but remote logout could not be confirmed: ${logoutFailures.join(' ')}`
      );
    }
  },
};
