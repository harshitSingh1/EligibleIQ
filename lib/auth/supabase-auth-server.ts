/**
 * MaukaLoop — Production Supabase Authentication, Session Management & Identity Bridge (Prompt 20)
 *
 * Implements strictly two sign-in methods:
 * 1. Passwordless Email OTP (6-digit code via Supabase Auth)
 * 2. Google OAuth (Authorization Code flow via Supabase Auth)
 *
 * Architectural Guarantees:
 * - Zero password-based login, phone login, SMS OTP, or magic-link-only flows.
 * - Server-managed HttpOnly, Secure, SameSite=None cookies compatible with AI Studio iframe & production.
 * - Explicit server-verified Identity Bridge (`public.user_identity_links`) mapping `supabase_user_id` (UUID)
 *   to canonical `firebase_uid` across PostgreSQL, Firestore (`ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11`),
 *   and Firebase Storage (`maukaloop.firebasestorage.app`).
 * - Idempotent profile creation and repeat-login preservation of StudentProfile, applications,
 *   organization memberships, and admin roles.
 * - Honest provider readiness diagnostics when Supabase credentials are not yet configured.
 */

import crypto from 'crypto';
import { PGlite } from '@electric-sql/pglite';
import { loadBackendEnvConfig } from '@/lib/backend/config/env';
import {
  createServerSupabaseClient,
  executeWithRLSContext,
  getOrCreateEmbeddedPostgres,
} from '@/lib/database/supabase-server';
import { applyAllSqlMigrations } from '@/lib/database/migrations/migration-runner';
import { ProfileRow } from '@/lib/database/types/database-types';
import { validateEmailInput, validateOtpCodeInput } from './auth-validation';
import { revokeTokenId } from '@/lib/backend/auth/auth-service';
import {
  assertNotSupabaseDashboardUrl,
  ELIGIBLEIQ_DEPLOYMENT_URLS,
  isForbiddenSupabaseDashboardUrl,
} from './supabase-email-templates';

const localRevokedTokens = new Set<string>();
const localRateLimitBuckets = new Map<string, number[]>();

function checkAuthRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
  nowMs = Date.now()
): { allowed: boolean; remaining: number } {
  const existing = localRateLimitBuckets.get(key) ?? [];
  const valid = existing.filter((ts) => nowMs - ts < windowMs);
  if (valid.length >= maxRequests) {
    localRateLimitBuckets.set(key, valid);
    return { allowed: false, remaining: 0 };
  }
  valid.push(nowMs);
  localRateLimitBuckets.set(key, valid);
  return { allowed: true, remaining: Math.max(0, maxRequests - valid.length) };
}

export type SupportedAuthMethod = 'email_otp' | 'google';

export const ALLOWED_AUTH_METHODS: readonly SupportedAuthMethod[] = [
  'email_otp',
  'google',
] as const;

export type EmailVerificationLinkType =
  | 'email'
  | 'signup'
  | 'magiclink'
  | 'recovery'
  | 'invite'
  | 'email_change';

export const OTP_EXPIRY_SECONDS = 600; // 10 minutes
export const OTP_RESEND_COOLDOWN_SECONDS = 30; // 30 seconds
export const OTP_MAX_VERIFY_ATTEMPTS = 5;
export const ACCESS_TOKEN_TTL_SECONDS = 3600; // 1 hour
export const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 3600; // 7 days

export const AUTH_COOKIE_NAMES = {
  accessToken: 'maukaloop_access_token',
  refreshToken: 'maukaloop_refresh_token',
  sessionId: 'maukaloop_session_id',
  oauthState: 'maukaloop_oauth_state',
  oauthReturnTo: 'maukaloop_oauth_return_to',
} as const;

export const ALLOWED_RUNTIME_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  ELIGIBLEIQ_DEPLOYMENT_URLS.developmentPreviewUrl,
  ELIGIBLEIQ_DEPLOYMENT_URLS.productionSharedUrl,
] as const;

export const PUBLIC_OPEN_ROUTE_PREFIXES = [
  '/',
  '/opportunities',
  '/auth/callback',
  '/api/v1/health',
] as const;

export const PROTECTED_STUDENT_ROUTE_PREFIXES = [
  '/dashboard',
  '/tracker',
  '/passport',
  '/settings',
  '/saved',
  '/alerts',
] as const;

export const PROTECTED_ORGANIZER_ROUTE_PREFIXES = [
  '/organization',
  '/organizer',
] as const;

export const PROTECTED_ADMIN_ROUTE_PREFIXES = ['/admin'] as const;

export interface UserIdentityBridgeRecord {
  id: string;
  supabase_user_id: string | null;
  firebase_uid: string;
  verified_email: string;
  email_verified: boolean;
  auth_providers: string[];
  link_method:
    | 'supabase_native'
    | 'dual_verified_bridge'
    | 'server_verified_email_match'
    | 'legacy_firebase';
  last_sign_in_method: 'email_otp' | 'google' | 'legacy_firebase' | null;
  last_sign_in_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuthSessionRecord {
  session_id: string;
  firebase_uid: string;
  supabase_user_id: string | null;
  auth_method: 'email_otp' | 'google' | 'legacy_firebase';
  status: 'active' | 'refreshed' | 'revoked' | 'expired';
  expires_at: string;
  revoked_at: string | null;
  revoke_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface VerifiedSupabaseIdentity {
  supabaseUserId: string;
  email: string;
  emailVerified: boolean;
  displayName?: string | null;
  authMethod: SupportedAuthMethod;
  accessToken: string;
  refreshToken: string;
  expiresInSeconds?: number;
  rawUserMetadata?: Record<string, unknown>;
}

export interface SupabaseAuthProviderAdapter {
  sendEmailOtp(
    email: string,
    options?: { emailRedirectTo?: string }
  ): Promise<{
    sent: boolean;
    errorCode?: string;
    errorMessage?: string;
  }>;
  verifyEmailOtp(
    email: string,
    token: string
  ): Promise<{
    verified: boolean;
    identity?: VerifiedSupabaseIdentity;
    errorCode?: string;
    errorMessage?: string;
  }>;
  verifyEmailTokenHash?(params: {
    tokenHash: string;
    type: EmailVerificationLinkType;
  }): Promise<{
    verified: boolean;
    identity?: VerifiedSupabaseIdentity;
    errorCode?: string;
    errorMessage?: string;
  }>;
  getGoogleOAuthUrl(options: {
    redirectTo: string;
    state: string;
  }): Promise<{
    url?: string;
    errorCode?: string;
    errorMessage?: string;
  }>;
  exchangeOAuthCode(code: string): Promise<{
    verified: boolean;
    identity?: VerifiedSupabaseIdentity;
    errorCode?: string;
    errorMessage?: string;
  }>;
  refreshSession(refreshToken: string): Promise<{
    refreshed: boolean;
    identity?: VerifiedSupabaseIdentity;
    errorCode?: string;
    errorMessage?: string;
  }>;
  verifyAccessToken(accessToken: string): Promise<{
    valid: boolean;
    supabaseUserId?: string;
    email?: string;
    emailVerified?: boolean;
    authMethod?: SupportedAuthMethod;
    errorCode?: string;
  }>;
  signOut(accessToken?: string): Promise<void>;
}

interface OtpChallengeState {
  challengeId: string;
  normalizedEmail: string;
  maskedEmail: string;
  emailRedirectTo: string;
  createdAtMs: number;
  expiresAtMs: number;
  resendAvailableAtMs: number;
  attemptsUsed: number;
  maxAttempts: number;
  consumed: boolean;
  invalidated: boolean;
}

interface OAuthStateEntry {
  state: string;
  returnTo: string;
  createdAtMs: number;
  expiresAtMs: number;
  consumed: boolean;
}

interface ConsumedVerificationTokenEntry {
  tokenKey: string;
  email: string;
  firebaseUid: string;
  supabaseUserId: string;
  verifiedAtMs: number;
}

const activeOtpChallenges = new Map<string, OtpChallengeState>();
const activeOAuthStates = new Map<string, OAuthStateEntry>();
const consumedOAuthCodes = new Set<string>();
const consumedVerificationTokens = new Map<
  string,
  ConsumedVerificationTokenEntry
>();
const serverSessionTokens = new Map<
  string,
  {
    sessionId: string;
    supabaseUserId: string;
    firebaseUid: string;
    email: string;
    authMethod: SupportedAuthMethod;
    accessToken: string;
    refreshToken: string;
    accessExpiresAtMs: number;
    refreshExpiresAtMs: number;
    revoked: boolean;
  }
>();

let customAuthProviderOverride: SupabaseAuthProviderAdapter | null = null;

export function setSupabaseAuthProviderOverride(
  adapter: SupabaseAuthProviderAdapter | null
): void {
  customAuthProviderOverride = adapter;
}

export function resetServerAuthMemoryState(): void {
  activeOtpChallenges.clear();
  activeOAuthStates.clear();
  consumedOAuthCodes.clear();
  consumedVerificationTokens.clear();
  serverSessionTokens.clear();
  localRevokedTokens.clear();
  localRateLimitBuckets.clear();
  customAuthProviderOverride = null;
}

export function maskEmailAddress(email: string): string {
  const normalized = email.trim().toLowerCase();
  const [localPart, domain] = normalized.split('@');
  if (!localPart || !domain) return '***@***';
  if (localPart.length <= 2) {
    return `${localPart[0] ?? '*'}*@${domain}`;
  }
  return `${localPart.slice(0, 2)}${'*'.repeat(Math.min(4, localPart.length - 2))}@${domain}`;
}

/**
 * Ensures embedded PostgreSQL has all migrations applied when operating locally or in tests.
 */
async function ensurePostgresReady(customDb?: PGlite): Promise<PGlite> {
  const db = customDb ?? (await getOrCreateEmbeddedPostgres());
  await applyAllSqlMigrations(db);
  return db;
}

/**
 * Validates that an auth method is strictly one of the two supported methods:
 * 'email_otp' or 'google'. Rejects password, phone, sms, magic_link, etc.
 */
export function assertSupportedAuthMethod(
  method: string
): asserts method is SupportedAuthMethod {
  if (method !== 'email_otp' && method !== 'google') {
    const err = new Error(
      `Unsupported authentication method "${method}". EligibleIQ supports only Passwordless Email Verification ("email_otp") and Google OAuth ("google").`
    );
    (err as Error & { code?: string }).code = 'AUTH_UNSUPPORTED_METHOD';
    throw err;
  }
}

/**
 * Checks whether a given origin string is an approved EligibleIQ runtime origin.
 * Never allows `supabase.com` or untrusted origins.
 */
export function isAllowedRuntimeOrigin(
  origin: string | null | undefined,
  customEnv?: Record<string, string | undefined>
): boolean {
  if (!origin || typeof origin !== 'string') return false;
  const trimmed = origin.trim().replace(/\/+$/, '');
  if (!trimmed || isForbiddenSupabaseDashboardUrl(trimmed)) {
    return false;
  }
  if (
    ALLOWED_RUNTIME_ORIGINS.includes(
      trimmed as (typeof ALLOWED_RUNTIME_ORIGINS)[number]
    )
  ) {
    return true;
  }
  // Explicit owner-configured HTTPS origins are allowed, never a hostname substring match.
  const env = customEnv ?? process.env;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.origin !== trimmed || parsed.username || parsed.password) return false;
    return [env.APP_URL, env.NEXT_PUBLIC_APP_URL].some((candidate) => {
      if (!candidate || isForbiddenSupabaseDashboardUrl(candidate)) return false;
      try {
        const configured = new URL(candidate.trim());
        return configured.protocol === 'https:' && !configured.username && !configured.password && configured.pathname === '/' && !configured.search && !configured.hash && configured.origin === parsed.origin;
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

/**
 * Resolves the canonical application origin for authentication redirects.
 * Falls back to the HTTPS deployment URL (`https://ais-pre-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app`)
 * and strictly blocks any Supabase Dashboard URL.
 */
export function resolveCanonicalAuthAppOrigin(
  requestOrigin?: string | null,
  customEnv?: Record<string, string | undefined>
): string {
  const env = customEnv ?? (typeof process !== 'undefined' ? process.env : {});
  const candidates = [
    requestOrigin,
    env.APP_URL,
    env.NEXT_PUBLIC_APP_URL,
  ];

  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'string') continue;
    const cleaned = candidate.trim().replace(/\/+$/, '');
    if (isAllowedRuntimeOrigin(cleaned, env)) {
      return cleaned;
    }
  }

  return ELIGIBLEIQ_DEPLOYMENT_URLS.productionSharedUrl;
}

/**
 * Builds the canonical `emailRedirectTo` URL for Supabase email confirmation and sign-in links.
 * Guarantees that confirmation emails point to `/auth/callback` on the deployment URL
 * and NEVER to the Supabase Dashboard template editor.
 */
export function buildEmailConfirmationRedirectUrl(params?: {
  appOrigin?: string | null;
  returnTo?: string | null;
  customEnv?: Record<string, string | undefined>;
}): string {
  const origin = resolveCanonicalAuthAppOrigin(
    params?.appOrigin,
    params?.customEnv
  );
  assertNotSupabaseDashboardUrl(origin);

  const safeReturnTo = validateSafeRedirectDestination(
    params?.returnTo,
    '/'
  ).sanitizedPath;

  const callbackUrl = new URL('/auth/callback', origin);
  if (safeReturnTo && safeReturnTo !== '/') {
    callbackUrl.searchParams.set('next', safeReturnTo);
  }
  const finalUrl = callbackUrl.toString();
  assertNotSupabaseDashboardUrl(finalUrl);
  return finalUrl;
}

/**
 * Validates post-authentication redirect URLs against a strict allowlist of internal paths
 * and approved EligibleIQ runtime origins. Explicitly blocks Supabase Dashboard URLs and open redirects.
 */
export function validateSafeRedirectDestination(
  rawTarget: string | null | undefined,
  fallbackPath = '/'
): { valid: boolean; sanitizedPath: string; rejectedReason?: string } {
  if (!rawTarget || typeof rawTarget !== 'string') {
    return { valid: true, sanitizedPath: fallbackPath };
  }

  const trimmed = rawTarget.trim();
  if (!trimmed) {
    return { valid: true, sanitizedPath: fallbackPath };
  }

  // Explicitly block any redirect targeting the Supabase Dashboard or template editor
  if (isForbiddenSupabaseDashboardUrl(trimmed)) {
    return {
      valid: false,
      sanitizedPath: fallbackPath,
      rejectedReason: 'SUPABASE_DASHBOARD_REDIRECT_FORBIDDEN',
    };
  }

  // Block dangerous schemes or protocol-relative URLs
  if (
    trimmed.startsWith('//') ||
    trimmed.startsWith('\\\\') ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/i.test(trimmed)
  ) {
    // Check if it is a full URL belonging to an explicitly allowed runtime origin
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return {
          valid: false,
          sanitizedPath: fallbackPath,
          rejectedReason: 'DISALLOWED_PROTOCOL',
        };
      }
      if (!isAllowedRuntimeOrigin(parsed.origin)) {
        return {
          valid: false,
          sanitizedPath: fallbackPath,
          rejectedReason: 'EXTERNAL_ORIGIN_NOT_ALLOWED',
        };
      }
      const pathWithQuery = `${parsed.pathname}${parsed.search}`;
      if (pathWithQuery.startsWith('//') || pathWithQuery.includes('\\')) {
        return { valid: false, sanitizedPath: fallbackPath, rejectedReason: 'INVALID_RELATIVE_PATH' };
      }
      return {
        valid: true,
        sanitizedPath: pathWithQuery.startsWith('/') ? pathWithQuery : fallbackPath,
      };
    } catch {
      return {
        valid: false,
        sanitizedPath: fallbackPath,
        rejectedReason: 'MALFORMED_REDIRECT_URL',
      };
    }
  }

  // Reject backslashes and control characters before URL normalization.
  if (!trimmed.startsWith('/') || /[\\\u0000-\u001f\u007f]/.test(trimmed)) {
    return {
      valid: false,
      sanitizedPath: fallbackPath,
      rejectedReason: 'INVALID_RELATIVE_PATH',
    };
  }

  const normalized = new URL(trimmed, 'https://eligibleiq.invalid');
  if (normalized.origin !== 'https://eligibleiq.invalid' || normalized.pathname.startsWith('//')) {
    return { valid: false, sanitizedPath: fallbackPath, rejectedReason: 'INVALID_RELATIVE_PATH' };
  }
  return { valid: true, sanitizedPath: trimmed };
}

/**
 * Determines the appropriate post-verification redirect path when a user completes
 * email confirmation or sign-in, preserving any safe explicit `returnTo` path.
 */
export function resolvePostVerificationRedirectDestination(params: {
  requestedReturnTo?: string | null;
  primaryRole?: ProfileRow['primary_role'];
  adminRole?: string | null;
  organizationIds?: string[];
  isNewProfile?: boolean;
}): string {
  const validated = validateSafeRedirectDestination(
    params.requestedReturnTo,
    '/'
  );
  if (validated.valid && validated.sanitizedPath !== '/') {
    return validated.sanitizedPath;
  }

  if (params.adminRole) {
    return '/?tab=admin';
  }
  if (
    params.primaryRole === 'organizer' ||
    (params.organizationIds && params.organizationIds.length > 0)
  ) {
    return '/?tab=organization';
  }
  return '/?tab=dashboard';
}

function classifySupabaseVerificationError(error: {
  code?: string;
  message?: string;
  status?: number;
} | null | undefined): {
  errorCode: string;
  errorMessage: string;
} {
  const rawCode = (error?.code || '').toLowerCase();
  const rawMsg = (error?.message || '').toLowerCase();

  if (
    rawCode === 'otp_expired' ||
    rawCode === 'flow_state_expired' ||
    rawMsg.includes('expired') ||
    rawMsg.includes('has expired')
  ) {
    return {
      errorCode: 'AUTH_EMAIL_LINK_EXPIRED',
      errorMessage:
        'This email verification link has expired. Request a fresh confirmation link below.',
    };
  }

  if (
    rawCode === 'flow_state_not_found' ||
    rawCode === 'bad_code_verifier' ||
    rawMsg.includes('already been used') ||
    rawMsg.includes('consumed')
  ) {
    return {
      errorCode: 'AUTH_EMAIL_LINK_ALREADY_USED',
      errorMessage:
        'This confirmation link has already been used. Please request a new link if you need to sign in again.',
    };
  }

  return {
    errorCode: error?.code || 'AUTH_EMAIL_LINK_INVALID',
    errorMessage:
      error?.message ||
      'This email confirmation link is invalid or malformed. Please request a fresh verification email.',
  };
}

/**
 * Builds the live Supabase Auth SDK adapter when SUPABASE_URL and SUPABASE_ANON_KEY are configured.
 */
function createLiveSupabaseAuthAdapter(
  customEnv?: Record<string, string | undefined>
): SupabaseAuthProviderAdapter | null {
  if (customAuthProviderOverride) {
    return customAuthProviderOverride;
  }

  const client = createServerSupabaseClient({
    useServiceRole: false,
    customEnv,
  });

  if (!client) {
    return null;
  }

  return {
    async sendEmailOtp(email: string, options?: { emailRedirectTo?: string }) {
      const emailRedirectTo =
        options?.emailRedirectTo ||
        buildEmailConfirmationRedirectUrl({ customEnv });
      assertNotSupabaseDashboardUrl(emailRedirectTo);

      const { error } = await client.auth.signInWithOtp({
        email,
        options: {
          shouldCreateUser: true,
          emailRedirectTo,
        },
      });
      if (error) {
        return {
          sent: false,
          errorCode: error.code || 'SUPABASE_OTP_SEND_FAILED',
          errorMessage: error.message,
        };
      }
      return { sent: true };
    },

    async verifyEmailOtp(email: string, token: string) {
      const { data, error } = await client.auth.verifyOtp({
        email,
        token,
        type: 'email',
      });
      if (error || !data.user || !data.session) {
        return {
          verified: false,
          errorCode: error?.code || 'AUTH_OTP_INVALID',
          errorMessage: error?.message || 'Invalid or expired verification code.',
        };
      }

      return {
        verified: true,
        identity: {
          supabaseUserId: data.user.id,
          email: (data.user.email || email).toLowerCase(),
          emailVerified: Boolean(
            data.user.email_confirmed_at || data.user.confirmed_at || true
          ),
          displayName:
            (data.user.user_metadata?.full_name as string | undefined) ||
            (data.user.user_metadata?.name as string | undefined) ||
            null,
          authMethod: 'email_otp',
          accessToken: data.session.access_token,
          refreshToken: data.session.refresh_token,
          expiresInSeconds: data.session.expires_in ?? ACCESS_TOKEN_TTL_SECONDS,
          rawUserMetadata: data.user.user_metadata ?? {},
        },
      };
    },

    async verifyEmailTokenHash({ tokenHash, type }) {
      const normalizedType: EmailVerificationLinkType = [
        'email',
        'signup',
        'magiclink',
        'recovery',
        'invite',
        'email_change',
      ].includes(type)
        ? type
        : 'email';

      const { data, error } = await client.auth.verifyOtp({
        token_hash: tokenHash,
        type: normalizedType,
      });

      if (error || !data.user || !data.session) {
        const classified = classifySupabaseVerificationError(error);
        return {
          verified: false,
          errorCode: classified.errorCode,
          errorMessage: classified.errorMessage,
        };
      }

      return {
        verified: true,
        identity: {
          supabaseUserId: data.user.id,
          email: (data.user.email || '').trim().toLowerCase(),
          emailVerified: Boolean(
            data.user.email_confirmed_at || data.user.confirmed_at || true
          ),
          displayName:
            (data.user.user_metadata?.full_name as string | undefined) ||
            (data.user.user_metadata?.name as string | undefined) ||
            null,
          authMethod: 'email_otp',
          accessToken: data.session.access_token,
          refreshToken: data.session.refresh_token,
          expiresInSeconds: data.session.expires_in ?? ACCESS_TOKEN_TTL_SECONDS,
          rawUserMetadata: data.user.user_metadata ?? {},
        },
      };
    },

    async getGoogleOAuthUrl({ redirectTo, state }) {
      assertNotSupabaseDashboardUrl(redirectTo);
      const { data, error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
          skipBrowserRedirect: true,
          queryParams: {
            access_type: 'offline',
            prompt: 'select_account',
            state,
          },
        },
      });
      if (error || !data.url) {
        return {
          errorCode: error?.code || 'OAUTH_INIT_FAILED',
          errorMessage:
            error?.message || 'Unable to initialize Google sign-in.',
        };
      }
      return { url: data.url };
    },

    async exchangeOAuthCode(code: string) {
      const { data, error } = await client.auth.exchangeCodeForSession(code);
      if (error || !data.user || !data.session) {
        const classified = classifySupabaseVerificationError(error);
        return {
          verified: false,
          errorCode: error?.code || classified.errorCode || 'OAUTH_CODE_EXCHANGE_FAILED',
          errorMessage:
            error?.message || 'Unable to verify authorization code.',
        };
      }

      const email = (data.user.email || '').trim().toLowerCase();
      const emailVerified = Boolean(
        data.user.email_confirmed_at ||
          data.user.confirmed_at ||
          data.user.user_metadata?.email_verified === true
      );
      const isEmailProvider =
        data.user.app_metadata?.provider === 'email' ||
        (Array.isArray(data.user.app_metadata?.providers) &&
          data.user.app_metadata.providers.includes('email') &&
          data.user.app_metadata?.provider !== 'google');

      return {
        verified: true,
        identity: {
          supabaseUserId: data.user.id,
          email,
          emailVerified,
          displayName:
            (data.user.user_metadata?.full_name as string | undefined) ||
            (data.user.user_metadata?.name as string | undefined) ||
            null,
          authMethod: isEmailProvider ? 'email_otp' : 'google',
          accessToken: data.session.access_token,
          refreshToken: data.session.refresh_token,
          expiresInSeconds: data.session.expires_in ?? ACCESS_TOKEN_TTL_SECONDS,
          rawUserMetadata: data.user.user_metadata ?? {},
        },
      };
    },

    async refreshSession(refreshToken: string) {
      const { data, error } = await client.auth.refreshSession({
        refresh_token: refreshToken,
      });
      if (error || !data.user || !data.session) {
        return {
          refreshed: false,
          errorCode: error?.code || 'SESSION_REFRESH_FAILED',
          errorMessage: error?.message || 'Session refresh failed.',
        };
      }
      const provider =
        data.user.app_metadata?.provider === 'google' ? 'google' : 'email_otp';
      return {
        refreshed: true,
        identity: {
          supabaseUserId: data.user.id,
          email: (data.user.email || '').toLowerCase(),
          emailVerified: Boolean(data.user.email_confirmed_at || true),
          displayName:
            (data.user.user_metadata?.full_name as string | undefined) || null,
          authMethod: provider,
          accessToken: data.session.access_token,
          refreshToken: data.session.refresh_token,
          expiresInSeconds: data.session.expires_in ?? ACCESS_TOKEN_TTL_SECONDS,
          rawUserMetadata: data.user.user_metadata ?? {},
        },
      };
    },

    async verifyAccessToken(accessToken: string) {
      const { data, error } = await client.auth.getUser(accessToken);
      if (error || !data.user) {
        return {
          valid: false,
          errorCode: error?.code || 'INVALID_ACCESS_TOKEN',
        };
      }
      const provider =
        data.user.app_metadata?.provider === 'google' ? 'google' : 'email_otp';
      return {
        valid: true,
        supabaseUserId: data.user.id,
        email: (data.user.email || '').toLowerCase(),
        emailVerified: Boolean(data.user.email_confirmed_at || true),
        authMethod: provider,
      };
    },

    async signOut() {
      await client.auth.signOut();
    },
  };
}

/**
 * Formats secure Set-Cookie headers for server-managed sessions.
 * Uses `HttpOnly; Secure; SameSite=None; Path=/` so cookies work inside AI Studio's
 * cross-origin preview iframe AND standalone browser tabs while preventing XSS access.
 */
export function buildSessionSetCookieHeaders(params: {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
  accessMaxAgeSeconds?: number;
  refreshMaxAgeSeconds?: number;
}): string[] {
  const accessMaxAge = params.accessMaxAgeSeconds ?? ACCESS_TOKEN_TTL_SECONDS;
  const refreshMaxAge =
    params.refreshMaxAgeSeconds ?? REFRESH_TOKEN_TTL_SECONDS;

  return [
    `${AUTH_COOKIE_NAMES.accessToken}=${encodeURIComponent(params.accessToken)}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=${accessMaxAge}`,
    `${AUTH_COOKIE_NAMES.refreshToken}=${encodeURIComponent(params.refreshToken)}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=${refreshMaxAge}`,
    `${AUTH_COOKIE_NAMES.sessionId}=${encodeURIComponent(params.sessionId)}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=${refreshMaxAge}`,
  ];
}

/**
 * Builds Set-Cookie headers that immediately expire and clear all authentication cookies on logout.
 */
export function buildClearSessionCookieHeaders(): string[] {
  return [
    `${AUTH_COOKIE_NAMES.accessToken}=; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`,
    `${AUTH_COOKIE_NAMES.refreshToken}=; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`,
    `${AUTH_COOKIE_NAMES.sessionId}=; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`,
    `${AUTH_COOKIE_NAMES.oauthState}=; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`,
    `${AUTH_COOKIE_NAMES.oauthReturnTo}=; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`,
  ];
}

/**
 * Resolves or links a verified Supabase Auth identity (`supabaseUserId` UUID) to a canonical
 * MaukaLoop `firebase_uid` and synchronizes `public.profiles` idempotently.
 *
 * Security Rules Enforced:
 * 1. Never assumes `supabase_user_id` is interchangeable with `firebase_uid`.
 * 2. Rejects linking if `emailVerified` is false (`AUTH_UNVERIFIED_EMAIL`).
 * 3. Strips any client-supplied privilege escalation fields (`role`, `primary_role`, `isAdmin`).
 * 4. If a user previously signed in with Email OTP or legacy Firebase Auth with the same verified email,
 *    links to the existing `firebase_uid` without creating duplicate profiles or losing applications/memberships.
 * 5. Prevents conflicting identity links (`AUTH_IDENTITY_CONFLICT`) if a `firebase_uid` is already bound
 *    to a different `supabase_user_id`.
 */
export async function resolveOrLinkUserIdentity(
  input: {
    supabaseUserId: string;
    email: string;
    emailVerified: boolean;
    displayName?: string | null;
    authMethod: SupportedAuthMethod;
    verifiedLegacyFirebaseUid?: string | null;
    untrustedMetadata?: Record<string, unknown>;
  },
  customDb?: PGlite
): Promise<{
  profile: ProfileRow;
  identityLink: UserIdentityBridgeRecord;
  isNewProfile: boolean;
  effectiveRoles: {
    primaryRole: ProfileRow['primary_role'];
    organizationIds: string[];
    adminRole: string | null;
  };
}> {
  assertSupportedAuthMethod(input.authMethod);

  // 1. Validate UUID format of supabaseUserId
  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(input.supabaseUserId)) {
    const err = new Error(
      `Invalid Supabase User UUID format: "${input.supabaseUserId}".`
    );
    (err as Error & { code?: string }).code = 'AUTH_INVALID_SUPABASE_UUID';
    throw err;
  }

  // 2. Require verified email before linking or creating identity records
  const normalizedEmail = input.email.trim().toLowerCase();
  if (!input.emailVerified || !normalizedEmail || !normalizedEmail.includes('@')) {
    const err = new Error(
      'A verified email address is required to link or provision a MaukaLoop account.'
    );
    (err as Error & { code?: string }).code = 'AUTH_UNVERIFIED_EMAIL';
    throw err;
  }

  const db = await ensurePostgresReady(customDb);

  return executeWithRLSContext(
    db,
    {
      role: 'service_role',
      supabaseUserId: input.supabaseUserId,
      email: normalizedEmail,
    },
    async (q) => {
      // Step A: Check if this supabase_user_id is already linked in public.user_identity_links
      const existingBySupaRes = await q<UserIdentityBridgeRecord>(
        `SELECT
          id, supabase_user_id::text, firebase_uid, verified_email, email_verified,
          auth_providers, link_method, last_sign_in_method,
          last_sign_in_at::text, created_at::text, updated_at::text
         FROM public.user_identity_links
         WHERE supabase_user_id = $1::uuid
         LIMIT 1`,
        [input.supabaseUserId]
      );

      let targetFirebaseUid: string | null = null;
      let linkMethod: UserIdentityBridgeRecord['link_method'] = 'supabase_native';
      let isNewProfile = false;

      if (existingBySupaRes.rows[0]) {
        const existingLink = existingBySupaRes.rows[0];
        // If caller also passed a verifiedLegacyFirebaseUid that conflicts with the already-bound firebase_uid, reject!
        if (
          input.verifiedLegacyFirebaseUid &&
          input.verifiedLegacyFirebaseUid !== existingLink.firebase_uid
        ) {
          const err = new Error(
            'Identity conflict: Supabase user is already linked to a different MaukaLoop UID.'
          );
          (err as Error & { code?: string }).code = 'AUTH_IDENTITY_CONFLICT';
          throw err;
        }
        targetFirebaseUid = existingLink.firebase_uid;
        linkMethod = existingLink.link_method;
      } else {
        // Step B: Not yet linked by supabase_user_id. Check if a verified legacy Firebase UID or existing profile by verified email exists.
        if (input.verifiedLegacyFirebaseUid) {
          const existingLinkForFirebase = await q<UserIdentityBridgeRecord>(
            `SELECT id, supabase_user_id::text, firebase_uid, verified_email
             FROM public.user_identity_links
             WHERE firebase_uid = $1
             LIMIT 1`,
            [input.verifiedLegacyFirebaseUid]
          );
          if (
            existingLinkForFirebase.rows[0] &&
            existingLinkForFirebase.rows[0].supabase_user_id &&
            existingLinkForFirebase.rows[0].supabase_user_id !==
              input.supabaseUserId
          ) {
            const err = new Error(
              'Identity conflict: Legacy Firebase UID is already linked to another Supabase UUID.'
            );
            (err as Error & { code?: string }).code = 'AUTH_IDENTITY_CONFLICT';
            throw err;
          }
          targetFirebaseUid = input.verifiedLegacyFirebaseUid;
          linkMethod = 'dual_verified_bridge';
        } else {
          // Check if a profile with the exact same verified email already exists in public.profiles
          const existingProfileByEmail = await q<{
            firebase_uid: string;
            email_verified: boolean;
          }>(
            `SELECT firebase_uid, email_verified
             FROM public.profiles
             WHERE lower(email) = $1
             LIMIT 1`,
            [normalizedEmail]
          );

          if (existingProfileByEmail.rows[0]) {
            const matchedUid = existingProfileByEmail.rows[0].firebase_uid;
            // Verify this firebase_uid isn't already bound to a DIFFERENT supabase_user_id
            const conflictCheck = await q<{ supabase_user_id: string | null }>(
              `SELECT supabase_user_id::text
               FROM public.user_identity_links
               WHERE firebase_uid = $1
               LIMIT 1`,
              [matchedUid]
            );
            if (
              conflictCheck.rows[0]?.supabase_user_id &&
              conflictCheck.rows[0].supabase_user_id !== input.supabaseUserId
            ) {
              const err = new Error(
                'Identity conflict: Existing profile for this email is already bound to a different Supabase UUID.'
              );
              (err as Error & { code?: string }).code = 'AUTH_IDENTITY_CONFLICT';
              throw err;
            }
            targetFirebaseUid = matchedUid;
            linkMethod = 'server_verified_email_match';
          }
        }
      }

      // Step C: If no existing profile was found, generate a deterministic canonical MaukaLoop UID from the Supabase UUID
      if (!targetFirebaseUid) {
        targetFirebaseUid = `supa_${input.supabaseUserId.replace(/-/g, '').toLowerCase()}`;
        linkMethod = 'supabase_native';
      }

      // Step D: Check if profile row already exists in public.profiles
      const existingProfileRes = await q<ProfileRow>(
        `SELECT
          firebase_uid, email, email_verified, display_name, primary_role,
          account_status, education_level, academic_stream, graduation_year,
          institution_name, citizenship, state_region, city,
          onboarding_completed, profile_completeness,
          firestore_whitelisted_doc, extended_passport_json,
          last_seen_at::text, created_at::text, updated_at::text
         FROM public.profiles
         WHERE firebase_uid = $1
         LIMIT 1`,
        [targetFirebaseUid]
      );

      let profile: ProfileRow;
      const defaultDisplayName =
        (input.displayName && input.displayName.trim()) ||
        normalizedEmail.split('@')[0] ||
        'MaukaLoop Scholar';

      if (!existingProfileRes.rows[0]) {
        isNewProfile = true;
        // Strictly ignore any client-supplied role/privilege claims in untrustedMetadata
        const insertProfileRes = await q<ProfileRow>(
          `INSERT INTO public.profiles (
            firebase_uid, email, email_verified, display_name, primary_role,
            account_status, education_level, academic_stream, onboarding_completed,
            profile_completeness, last_seen_at
          ) VALUES (
            $1, $2, TRUE, $3, 'student',
            'active', 'Undergraduate', 'All Streams', FALSE,
            25, NOW()
          )
          RETURNING
            firebase_uid, email, email_verified, display_name, primary_role,
            account_status, education_level, academic_stream, graduation_year,
            institution_name, citizenship, state_region, city,
            onboarding_completed, profile_completeness,
            firestore_whitelisted_doc, extended_passport_json,
            last_seen_at::text, created_at::text, updated_at::text`,
          [targetFirebaseUid, normalizedEmail, defaultDisplayName]
        );
        profile = insertProfileRes.rows[0]!;
      } else {
        // Repeat login: preserve existing display_name (unless empty), primary_role, education_level, and passport data!
        const current = existingProfileRes.rows[0];
        const preservedDisplayName =
          current.display_name && current.display_name.trim().length > 0
            ? current.display_name
            : defaultDisplayName;

        const updateProfileRes = await q<ProfileRow>(
          `UPDATE public.profiles
           SET
             email_verified = TRUE,
             display_name = $2,
             last_seen_at = NOW(),
             updated_at = NOW()
           WHERE firebase_uid = $1
           RETURNING
             firebase_uid, email, email_verified, display_name, primary_role,
             account_status, education_level, academic_stream, graduation_year,
             institution_name, citizenship, state_region, city,
             onboarding_completed, profile_completeness,
             firestore_whitelisted_doc, extended_passport_json,
             last_seen_at::text, created_at::text, updated_at::text`,
          [targetFirebaseUid, preservedDisplayName]
        );
        profile = updateProfileRes.rows[0]!;
      }

      // Step E: Upsert identity link in public.user_identity_links
      const linkId = `link_${targetFirebaseUid}`;
      const upsertLinkRes = await q<UserIdentityBridgeRecord>(
        `INSERT INTO public.user_identity_links (
          id, supabase_user_id, firebase_uid, verified_email, email_verified,
          auth_providers, link_method, last_sign_in_method, last_sign_in_at
        ) VALUES (
          $1, $2::uuid, $3, $4, TRUE,
          ARRAY[$5]::text[], $6, $5, NOW()
        )
        ON CONFLICT (firebase_uid) DO UPDATE SET
          supabase_user_id = EXCLUDED.supabase_user_id,
          verified_email = EXCLUDED.verified_email,
          email_verified = TRUE,
          auth_providers = (
            SELECT ARRAY(
              SELECT DISTINCT unnest(
                public.user_identity_links.auth_providers || EXCLUDED.auth_providers
              )
            )
          ),
          last_sign_in_method = EXCLUDED.last_sign_in_method,
          last_sign_in_at = NOW(),
          updated_at = NOW()
        RETURNING
          id, supabase_user_id::text, firebase_uid, verified_email, email_verified,
          auth_providers, link_method, last_sign_in_method,
          last_sign_in_at::text, created_at::text, updated_at::text`,
        [
          linkId,
          input.supabaseUserId,
          targetFirebaseUid,
          normalizedEmail,
          input.authMethod,
          linkMethod,
        ]
      );

      // Step F: Query effective organization memberships and platform admin roles
      const orgRes = await q<{ organization_id: string }>(
        `SELECT organization_id
         FROM public.organization_memberships
         WHERE firebase_uid = $1 AND status = 'active'`,
        [targetFirebaseUid]
      );
      const adminRes = await q<{ admin_role: string }>(
        `SELECT admin_role
         FROM public.platform_admins
         WHERE firebase_uid = $1 AND status = 'active'
         LIMIT 1`,
        [targetFirebaseUid]
      );

      return {
        profile,
        identityLink: upsertLinkRes.rows[0]!,
        isNewProfile,
        effectiveRoles: {
          primaryRole: profile.primary_role,
          organizationIds: orgRes.rows.map((r) => r.organization_id),
          adminRole: adminRes.rows[0]?.admin_role ?? null,
        },
      };
    }
  );
}

/**
 * Initiates a passwordless Email OTP challenge on the server.
 * - Validates and normalizes email
 * - Enforces per-IP and per-email rate limits + 30-second resend cooldown
 * - Invalidates any prior active challenge for the same email on resend
 * - Returns non-enumerating user messaging
 */
export async function requestEmailOtpServer(
  input: {
    email: string;
    appOrigin?: string | null;
    returnTo?: string | null;
    ipKey?: string;
    nowMs?: number;
    customEnv?: Record<string, string | undefined>;
  }
): Promise<{
  status: number;
  success: boolean;
  code: string;
  message: string;
  maskedEmail?: string;
  confirmationRedirectUrl?: string;
  expiresInSeconds?: number;
  resendCooldownSeconds?: number;
  readinessStatus?: string;
}> {
  const nowMs = input.nowMs ?? Date.now();
  const validation = validateEmailInput(input.email);
  if (!validation.valid) {
    return {
      status: 400,
      success: false,
      code: 'AUTH_INVALID_EMAIL',
      message: validation.error || 'Please enter a valid email address.',
    };
  }

  // Validate returnTo if provided
  const redirectCheck = validateSafeRedirectDestination(input.returnTo, '/');
  if (!redirectCheck.valid) {
    return {
      status: 400,
      success: false,
      code: 'AUTH_UNSAFE_REDIRECT',
      message: `Unsafe redirect destination rejected (${redirectCheck.rejectedReason}).`,
    };
  }

  const normalizedEmail = validation.normalized;
  const maskedEmail = maskEmailAddress(normalizedEmail);
  const emailRedirectTo = buildEmailConfirmationRedirectUrl({
    appOrigin: input.appOrigin,
    returnTo: redirectCheck.sanitizedPath,
    customEnv: input.customEnv,
  });

  // 1. Per-IP and Per-Email rate limit check
  const ipQuota = checkAuthRateLimit(
    `otp_ip:${input.ipKey || 'local'}`,
    15,
    60_000,
    nowMs
  );
  const emailQuota = checkAuthRateLimit(
    `otp_email:${normalizedEmail}`,
    5,
    60_000,
    nowMs
  );
  if (!ipQuota.allowed || !emailQuota.allowed) {
    return {
      status: 429,
      success: false,
      code: 'AUTH_OTP_RATE_LIMITED',
      message:
        'Too many verification requests. Please wait a minute before trying again.',
      resendCooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
    };
  }

  // 2. Enforce 30-second resend cooldown per email address
  const existingChallenge = activeOtpChallenges.get(normalizedEmail);
  if (
    existingChallenge &&
    !existingChallenge.consumed &&
    nowMs < existingChallenge.resendAvailableAtMs
  ) {
    const remainingSec = Math.max(
      1,
      Math.ceil((existingChallenge.resendAvailableAtMs - nowMs) / 1000)
    );
    return {
      status: 429,
      success: false,
      code: 'AUTH_OTP_COOLDOWN_ACTIVE',
      message: `Please wait ${remainingSec} seconds before requesting another verification link or code.`,
      maskedEmail,
      resendCooldownSeconds: remainingSec,
    };
  }

  // 3. Check Supabase Auth provider availability
  const adapter = createLiveSupabaseAuthAdapter(input.customEnv);
  if (!adapter) {
    const envReport = loadBackendEnvConfig(input.customEnv);
    return {
      status: 503,
      success: false,
      code: 'AUTH_PROVIDER_AWAITING_CREDENTIALS',
      message:
        'Supabase Auth Email verification is configured in code, awaiting SUPABASE_URL and SUPABASE_ANON_KEY credentials.',
      maskedEmail,
      confirmationRedirectUrl: emailRedirectTo,
      readinessStatus: envReport.config.supabase.readinessStatus,
    };
  }

  // 4. Dispatch confirmation link & OTP via Supabase Auth with explicit emailRedirectTo
  const sendResult = await adapter.sendEmailOtp(normalizedEmail, {
    emailRedirectTo,
  });
  if (!sendResult.sent) {
    if (
      sendResult.errorCode?.toLowerCase().includes('rate') ||
      sendResult.errorCode === 'over_email_send_rate_limit'
    ) {
      return {
        status: 429,
        success: false,
        code: 'AUTH_OTP_RATE_LIMITED',
        message:
          'Too many verification requests. Please wait a moment before trying again.',
        resendCooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
      };
    }
    return {
      status: 502,
      success: false,
      code: sendResult.errorCode || 'AUTH_OTP_DELIVERY_FAILED',
      message:
        'Unable to send confirmation email right now. Please try again shortly or continue with Google.',
    };
  }

  // 5. Invalidate prior challenge and store fresh challenge state
  if (existingChallenge) {
    existingChallenge.invalidated = true;
  }

  activeOtpChallenges.set(normalizedEmail, {
    challengeId: `otp_${crypto.randomBytes(12).toString('hex')}`,
    normalizedEmail,
    maskedEmail,
    emailRedirectTo,
    createdAtMs: nowMs,
    expiresAtMs: nowMs + OTP_EXPIRY_SECONDS * 1000,
    resendAvailableAtMs: nowMs + OTP_RESEND_COOLDOWN_SECONDS * 1000,
    attemptsUsed: 0,
    maxAttempts: OTP_MAX_VERIFY_ATTEMPTS,
    consumed: false,
    invalidated: false,
  });

  // Non-enumerating response (identical whether the email already had an account or is new)
  return {
    status: 200,
    success: true,
    code: 'OTP_CHALLENGE_SENT',
    message:
      'If this email address is valid, a confirmation link and 6-digit verification code have been sent to your inbox.',
    maskedEmail,
    confirmationRedirectUrl: emailRedirectTo,
    expiresInSeconds: OTP_EXPIRY_SECONDS,
    resendCooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
  };
}

/**
 * Verifies a 6-digit Email OTP code, resolves the Supabase <-> Firebase identity bridge,
 * synchronizes the profile idempotently, and issues server-managed session cookies.
 */
export async function verifyEmailOtpServer(
  input: {
    email: string;
    token: string;
    verifiedLegacyFirebaseUid?: string | null;
    ipKey?: string;
    nowMs?: number;
    customDb?: PGlite;
    customEnv?: Record<string, string | undefined>;
  }
): Promise<{
  status: number;
  success: boolean;
  code: string;
  message: string;
  setCookieHeaders?: string[];
  session?: {
    sessionId: string;
    supabaseUserId: string;
    firebaseUid: string;
    email: string;
    displayName: string;
    authMethod: 'email_otp';
    primaryRole: ProfileRow['primary_role'];
    isNewProfile: boolean;
    accessToken: string;
    expiresInSeconds: number;
  };
}> {
  const nowMs = input.nowMs ?? Date.now();
  const emailCheck = validateEmailInput(input.email);
  if (!emailCheck.valid) {
    return {
      status: 400,
      success: false,
      code: 'AUTH_INVALID_EMAIL',
      message: emailCheck.error || 'Please enter a valid email address.',
    };
  }

  const otpCheck = validateOtpCodeInput(input.token);
  if (!otpCheck.valid) {
    return {
      status: 400,
      success: false,
      code: 'AUTH_OTP_MALFORMED',
      message:
        otpCheck.error ||
        'Please enter the complete 6-digit numeric verification code.',
    };
  }

  const normalizedEmail = emailCheck.normalized;
  const normalizedCode = otpCheck.sanitized;

  // Rate limit verification attempts per IP
  const ipQuota = checkAuthRateLimit(
    `otp_verify_ip:${input.ipKey || 'local'}`,
    25,
    60_000,
    nowMs
  );
  if (!ipQuota.allowed) {
    return {
      status: 429,
      success: false,
      code: 'AUTH_OTP_RATE_LIMITED',
      message: 'Too many verification attempts. Please wait a minute and try again.',
    };
  }

  const challenge = activeOtpChallenges.get(normalizedEmail);
  if (challenge) {
    if (challenge.consumed) {
      return {
        status: 400,
        success: false,
        code: 'AUTH_OTP_ALREADY_USED',
        message:
          'This verification code has already been used. Please request a new code.',
      };
    }
    if (nowMs >= challenge.expiresAtMs) {
      return {
        status: 400,
        success: false,
        code: 'AUTH_OTP_EXPIRED',
        message:
          'This verification code has expired. Please request a new 6-digit code.',
      };
    }
    if (challenge.attemptsUsed >= challenge.maxAttempts) {
      return {
        status: 429,
        success: false,
        code: 'AUTH_OTP_LOCKED',
        message:
          'Maximum verification attempts reached for this code. Please request a new verification code.',
      };
    }
    challenge.attemptsUsed += 1;
  }

  const adapter = createLiveSupabaseAuthAdapter(input.customEnv);
  if (!adapter) {
    return {
      status: 503,
      success: false,
      code: 'AUTH_PROVIDER_AWAITING_CREDENTIALS',
      message:
        'Supabase Auth Email OTP verification is configured in code, awaiting SUPABASE_URL and SUPABASE_ANON_KEY credentials.',
    };
  }

  const verification = await adapter.verifyEmailOtp(
    normalizedEmail,
    normalizedCode
  );
  if (!verification.verified || !verification.identity) {
    const remaining = challenge
      ? Math.max(0, challenge.maxAttempts - challenge.attemptsUsed)
      : undefined;
    if (remaining === 0) {
      return {
        status: 429,
        success: false,
        code: 'AUTH_OTP_LOCKED',
        message:
          'Maximum verification attempts reached for this code. Please request a new verification code.',
      };
    }
    return {
      status: 401,
      success: false,
      code: verification.errorCode || 'AUTH_OTP_INVALID',
      message:
        verification.errorMessage ||
        'Incorrect verification code. Please check the 6-digit code in your inbox and try again.',
    };
  }

  // Mark challenge as consumed so the same OTP cannot be replayed
  if (challenge) {
    challenge.consumed = true;
  }

  // Resolve Identity Bridge & Profile
  const bridged = await resolveOrLinkUserIdentity(
    {
      supabaseUserId: verification.identity.supabaseUserId,
      email: verification.identity.email,
      emailVerified: verification.identity.emailVerified,
      displayName: verification.identity.displayName,
      authMethod: 'email_otp',
      verifiedLegacyFirebaseUid: input.verifiedLegacyFirebaseUid,
      untrustedMetadata: verification.identity.rawUserMetadata,
    },
    input.customDb
  );

  // Persist server session record
  const sessionResult = await createServerAuthSessionRecord(
    {
      supabaseUserId: verification.identity.supabaseUserId,
      firebaseUid: bridged.profile.firebase_uid,
      email: bridged.profile.email,
      authMethod: 'email_otp',
      accessToken: verification.identity.accessToken,
      refreshToken: verification.identity.refreshToken,
      expiresInSeconds:
        verification.identity.expiresInSeconds ?? ACCESS_TOKEN_TTL_SECONDS,
      nowMs,
    },
    input.customDb
  );

  return {
    status: 200,
    success: true,
    code: 'AUTH_VERIFIED',
    message: 'Email verified. Welcome to EligibleIQ.',
    setCookieHeaders: sessionResult.setCookieHeaders,
    session: {
      sessionId: sessionResult.sessionId,
      supabaseUserId: verification.identity.supabaseUserId,
      firebaseUid: bridged.profile.firebase_uid,
      email: bridged.profile.email,
      displayName: bridged.profile.display_name,
      authMethod: 'email_otp',
      primaryRole: bridged.profile.primary_role,
      isNewProfile: bridged.isNewProfile,
      accessToken: verification.identity.accessToken,
      expiresInSeconds:
        verification.identity.expiresInSeconds ?? ACCESS_TOKEN_TTL_SECONDS,
    },
  };
}

/**
 * Initiates Google OAuth flow with state parameter and strict redirect allowlist validation.
 */
export async function initiateGoogleOAuthServer(
  input: {
    returnTo?: string | null;
    appOrigin?: string | null;
    nowMs?: number;
    customEnv?: Record<string, string | undefined>;
  }
): Promise<{
  status: number;
  success: boolean;
  code: string;
  message: string;
  authorizationUrl?: string;
  state?: string;
  sanitizedReturnTo?: string;
  setCookieHeaders?: string[];
}> {
  const nowMs = input.nowMs ?? Date.now();
  const redirectValidation = validateSafeRedirectDestination(
    input.returnTo,
    '/'
  );
  if (!redirectValidation.valid) {
    return {
      status: 400,
      success: false,
      code: 'AUTH_UNSAFE_REDIRECT',
      message: `Unsafe redirect destination rejected (${redirectValidation.rejectedReason}).`,
    };
  }

  const adapter = createLiveSupabaseAuthAdapter(input.customEnv);
  if (!adapter) {
    return {
      status: 503,
      success: false,
      code: 'AUTH_PROVIDER_AWAITING_CREDENTIALS',
      message:
        'Supabase Google OAuth is configured in code, awaiting SUPABASE_URL, SUPABASE_ANON_KEY, and Google OAuth provider credentials.',
    };
  }

  const state = `st_${crypto.randomBytes(16).toString('hex')}`;
  const origin =
    input.appOrigin && isAllowedRuntimeOrigin(input.appOrigin)
      ? input.appOrigin.trim().replace(/\/+$/, '')
      : ALLOWED_RUNTIME_ORIGINS[0];

  const callbackUrl = `${origin}/auth/callback?state=${encodeURIComponent(state)}&next=${encodeURIComponent(redirectValidation.sanitizedPath)}`;

  const oauthInit = await adapter.getGoogleOAuthUrl({
    redirectTo: callbackUrl,
    state,
  });

  if (!oauthInit.url) {
    return {
      status: 502,
      success: false,
      code: oauthInit.errorCode || 'OAUTH_INIT_FAILED',
      message:
        oauthInit.errorMessage ||
        'Unable to start Google sign-in right now. Please try Email verification instead.',
    };
  }

  activeOAuthStates.set(state, {
    state,
    returnTo: redirectValidation.sanitizedPath,
    createdAtMs: nowMs,
    expiresAtMs: nowMs + 10 * 60 * 1000, // 10 minutes
    consumed: false,
  });

  const setCookieHeaders = [
    `${AUTH_COOKIE_NAMES.oauthState}=${encodeURIComponent(state)}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=600`,
    `${AUTH_COOKIE_NAMES.oauthReturnTo}=${encodeURIComponent(redirectValidation.sanitizedPath)}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=600`,
  ];

  return {
    status: 200,
    success: true,
    code: 'OAUTH_REDIRECT_READY',
    message: 'Redirecting to Google sign-in...',
    authorizationUrl: oauthInit.url,
    state,
    sanitizedReturnTo: redirectValidation.sanitizedPath,
    setCookieHeaders,
  };
}

/**
 * Exchanges a Google OAuth callback authorization code for a verified Supabase session,
 * validates state and email verification, links/upserts user identity, and issues session cookies.
 */
export async function exchangeGoogleOAuthCallbackServer(
  input: {
    code?: string | null;
    state?: string | null;
    expectedStateCookie?: string | null;
    providerError?: string | null;
    providerErrorDescription?: string | null;
    returnTo?: string | null;
    nowMs?: number;
    customDb?: PGlite;
    customEnv?: Record<string, string | undefined>;
  }
): Promise<{
  status: number;
  success: boolean;
  code: string;
  message: string;
  redirectTo: string;
  setCookieHeaders?: string[];
  session?: {
    sessionId: string;
    supabaseUserId: string;
    firebaseUid: string;
    email: string;
    displayName: string;
    authMethod: 'google';
    primaryRole: ProfileRow['primary_role'];
    isNewProfile: boolean;
  };
}> {
  const nowMs = input.nowMs ?? Date.now();
  const safeReturnTo = validateSafeRedirectDestination(
    input.returnTo,
    '/'
  ).sanitizedPath;

  // 1. Check if user canceled or provider returned an error
  if (input.providerError) {
    const isCancelled =
      input.providerError === 'access_denied' ||
      input.providerError === 'user_cancelled';
    return {
      status: 400,
      success: false,
      code: isCancelled ? 'AUTH_GOOGLE_CANCELLED' : 'AUTH_GOOGLE_PROVIDER_ERROR',
      message: isCancelled
        ? 'Google sign-in was canceled. You can try again or sign in with your email.'
        : input.providerErrorDescription || 'Google authentication failed.',
      redirectTo: safeReturnTo,
    };
  }

  // 2. Require authorization code
  if (!input.code || !input.code.trim()) {
    return {
      status: 400,
      success: false,
      code: 'AUTH_OAUTH_MISSING_CODE',
      message: 'Missing authorization code in Google callback.',
      redirectTo: safeReturnTo,
    };
  }

  // 3. Prevent authorization code replay
  const normalizedCode = input.code.trim();
  if (consumedOAuthCodes.has(normalizedCode)) {
    return {
      status: 400,
      success: false,
      code: 'AUTH_OAUTH_CODE_REPLAYED',
      message: 'This Google sign-in authorization code has already been used.',
      redirectTo: safeReturnTo,
    };
  }

  // 4. Validate CSRF state when state was issued
  if (input.state || input.expectedStateCookie) {
    if (
      input.expectedStateCookie &&
      input.state !== input.expectedStateCookie
    ) {
      return {
        status: 400,
        success: false,
        code: 'AUTH_OAUTH_STATE_MISMATCH',
        message: 'Security state mismatch during Google sign-in. Please try again.',
        redirectTo: safeReturnTo,
      };
    }
    if (input.state) {
      const storedState = activeOAuthStates.get(input.state);
      if (storedState) {
        if (storedState.consumed || nowMs > storedState.expiresAtMs) {
          return {
            status: 400,
            success: false,
            code: 'AUTH_OAUTH_STATE_EXPIRED',
            message: 'Google sign-in session expired. Please try again.',
            redirectTo: safeReturnTo,
          };
        }
        storedState.consumed = true;
      }
    }
  }

  const adapter = createLiveSupabaseAuthAdapter(input.customEnv);
  if (!adapter) {
    return {
      status: 503,
      success: false,
      code: 'AUTH_PROVIDER_AWAITING_CREDENTIALS',
      message:
        'Supabase Google OAuth callback is configured in code, awaiting SUPABASE_URL and SUPABASE_ANON_KEY credentials.',
      redirectTo: safeReturnTo,
    };
  }

  const exchange = await adapter.exchangeOAuthCode(normalizedCode);
  if (!exchange.verified || !exchange.identity) {
    return {
      status: 401,
      success: false,
      code: exchange.errorCode || 'AUTH_OAUTH_EXCHANGE_FAILED',
      message:
        exchange.errorMessage ||
        'Could not complete Google sign-in. Please try again.',
      redirectTo: safeReturnTo,
    };
  }

  consumedOAuthCodes.add(normalizedCode);

  if (!exchange.identity.emailVerified) {
    return {
      status: 403,
      success: false,
      code: 'AUTH_UNVERIFIED_EMAIL',
      message:
        'Your Google account email address is not verified. Please use a verified email.',
      redirectTo: safeReturnTo,
    };
  }

  const bridged = await resolveOrLinkUserIdentity(
    {
      supabaseUserId: exchange.identity.supabaseUserId,
      email: exchange.identity.email,
      emailVerified: exchange.identity.emailVerified,
      displayName: exchange.identity.displayName,
      authMethod: 'google',
      untrustedMetadata: exchange.identity.rawUserMetadata,
    },
    input.customDb
  );

  const sessionResult = await createServerAuthSessionRecord(
    {
      supabaseUserId: exchange.identity.supabaseUserId,
      firebaseUid: bridged.profile.firebase_uid,
      email: bridged.profile.email,
      authMethod: 'google',
      accessToken: exchange.identity.accessToken,
      refreshToken: exchange.identity.refreshToken,
      expiresInSeconds:
        exchange.identity.expiresInSeconds ?? ACCESS_TOKEN_TTL_SECONDS,
      nowMs,
    },
    input.customDb
  );

  return {
    status: 200,
    success: true,
    code: 'AUTH_GOOGLE_SUCCESS',
    message: 'Signed in with Google.',
    redirectTo: safeReturnTo,
    setCookieHeaders: sessionResult.setCookieHeaders,
    session: {
      sessionId: sessionResult.sessionId,
      supabaseUserId: exchange.identity.supabaseUserId,
      firebaseUid: bridged.profile.firebase_uid,
      email: bridged.profile.email,
      displayName: bridged.profile.display_name,
      authMethod: 'google',
      primaryRole: bridged.profile.primary_role,
      isNewProfile: bridged.isNewProfile,
    },
  };
}

/**
 * Unified Next.js SSR / PKCE Authentication Callback Handler (`GET /auth/callback`).
 *
 * Supports:
 * 1. Supabase Email Confirmation & Magic Link SSR TokenHash flow (`?token_hash=...&type=email|signup|magiclink`).
 * 2. Supabase Email Confirmation & Magic Link PKCE Code flow (`?code=...` without Google OAuth state, or with `type=email|signup|magiclink`).
 * 3. Direct Email + Token confirmation links (`?token=...&email=...&type=email`).
 * 4. Google OAuth Authorization Code flow (`?code=...&state=...`).
 * 5. Repeated clicks on confirmation links (gracefully detects if the user is already authenticated in the current session,
 *    or returns `AUTH_EMAIL_LINK_ALREADY_USED` with a clean redirect to the Resend Link screen).
 * 6. Expired or invalid links (`?error=access_denied&error_code=otp_expired` or invalid token_hash).
 * 7. Strict redirect validation (never redirects to the Supabase Dashboard or external domains).
 */
export async function handleSupabaseAuthCallbackServer(
  input: {
    code?: string | null;
    tokenHash?: string | null;
    token?: string | null;
    email?: string | null;
    type?: string | null;
    state?: string | null;
    expectedStateCookie?: string | null;
    existingAccessTokenCookie?: string | null;
    existingSessionIdCookie?: string | null;
    providerError?: string | null;
    providerErrorCode?: string | null;
    providerErrorDescription?: string | null;
    returnTo?: string | null;
    ipKey?: string;
    nowMs?: number;
    customDb?: PGlite;
    customEnv?: Record<string, string | undefined>;
  }
): Promise<{
  status: number;
  success: boolean;
  code: string;
  message: string;
  redirectTo: string;
  authStatusParam: 'verified' | 'expired' | 'error';
  setCookieHeaders?: string[];
  session?: {
    sessionId: string;
    supabaseUserId: string;
    firebaseUid: string;
    email: string;
    displayName: string;
    authMethod: SupportedAuthMethod;
    primaryRole: ProfileRow['primary_role'];
    isNewProfile: boolean;
  };
}> {
  const nowMs = input.nowMs ?? Date.now();
  const redirectValidation = validateSafeRedirectDestination(
    input.returnTo,
    '/'
  );
  const safeRequestedReturnTo = redirectValidation.valid
    ? redirectValidation.sanitizedPath
    : '/';

  const rawType = (input.type || '').trim().toLowerCase();
  const isEmailVerificationCallback =
    Boolean(input.tokenHash?.trim()) ||
    Boolean(input.token?.trim() && input.email?.trim()) ||
    ['email', 'signup', 'magiclink', 'recovery', 'invite', 'email_change'].includes(
      rawType
    ) ||
    (Boolean(input.code?.trim()) &&
      !input.state?.trim() &&
      !input.expectedStateCookie?.trim());

  // 1. Handle upstream Supabase error query params (e.g. ?error=access_denied&error_code=otp_expired)
  if (input.providerError || input.providerErrorCode) {
    const errCodeLower = (input.providerErrorCode || '').toLowerCase();
    const errDescLower = (input.providerErrorDescription || '').toLowerCase();
    const errMainLower = (input.providerError || '').toLowerCase();

    if (
      errCodeLower === 'otp_expired' ||
      errCodeLower === 'flow_state_expired' ||
      errDescLower.includes('expired')
    ) {
      return {
        status: 400,
        success: false,
        code: 'AUTH_EMAIL_LINK_EXPIRED',
        message:
          'This email confirmation link has expired. Request a fresh link below to continue.',
        redirectTo: safeRequestedReturnTo,
        authStatusParam: 'expired',
      };
    }

    if (
      !isEmailVerificationCallback &&
      (errMainLower === 'access_denied' || errMainLower === 'user_cancelled')
    ) {
      return {
        status: 400,
        success: false,
        code: 'AUTH_GOOGLE_CANCELLED',
        message:
          'Google sign-in was canceled. You can try again or continue with email.',
        redirectTo: safeRequestedReturnTo,
        authStatusParam: 'error',
      };
    }

    return {
      status: 400,
      success: false,
      code: 'AUTH_EMAIL_LINK_INVALID',
      message:
        input.providerErrorDescription ||
        'This confirmation link is invalid or could not be verified. Please request a new link.',
      redirectTo: safeRequestedReturnTo,
      authStatusParam: 'expired',
    };
  }

  // 2. Rate-limit callback verification attempts per IP
  const ipQuota = checkAuthRateLimit(
    `callback_ip:${input.ipKey || 'local'}`,
    30,
    60_000,
    nowMs
  );
  if (!ipQuota.allowed) {
    return {
      status: 429,
      success: false,
      code: 'AUTH_OTP_RATE_LIMITED',
      message:
        'Too many verification attempts. Please wait a minute before trying again.',
      redirectTo: safeRequestedReturnTo,
      authStatusParam: 'error',
    };
  }

  // 3. Repeated-click protection for token_hash or PKCE code
  const trimmedTokenHash = input.tokenHash?.trim() || '';
  const trimmedCode = input.code?.trim() || '';
  const replayKey = trimmedTokenHash
    ? `th:${trimmedTokenHash}`
    : trimmedCode
      ? `code:${trimmedCode}`
      : '';

  if (replayKey) {
    const previouslyConsumed = consumedVerificationTokens.get(replayKey);
    if (previouslyConsumed || (trimmedCode && consumedOAuthCodes.has(trimmedCode))) {
      // Check if the user already has an active authenticated session cookie from the first click!
      if (input.existingAccessTokenCookie) {
        const activeInspection = await inspectServerSession({
          accessToken: input.existingAccessTokenCookie,
          sessionId: input.existingSessionIdCookie,
          nowMs,
          customDb: input.customDb,
          customEnv: input.customEnv,
        });
        if (
          activeInspection.authenticated &&
          activeInspection.session &&
          (!previouslyConsumed ||
            activeInspection.session.firebaseUid ===
              previouslyConsumed.firebaseUid)
        ) {
          const dest = resolvePostVerificationRedirectDestination({
            requestedReturnTo: safeRequestedReturnTo,
            primaryRole: activeInspection.session.primaryRole,
            adminRole: activeInspection.session.adminRole,
            organizationIds: activeInspection.session.organizationIds,
          });
          return {
            status: 200,
            success: true,
            code: 'AUTH_ALREADY_VERIFIED',
            message: 'Your email is already verified and your session is active.',
            redirectTo: dest,
            authStatusParam: 'verified',
            session: {
              sessionId: activeInspection.session.sessionId,
              supabaseUserId: activeInspection.session.supabaseUserId,
              firebaseUid: activeInspection.session.firebaseUid,
              email: activeInspection.session.email,
              displayName:
                activeInspection.session.displayName || 'EligibleIQ Scholar',
              authMethod: activeInspection.session.authMethod,
              primaryRole: activeInspection.session.primaryRole,
              isNewProfile: false,
            },
          };
        }
      }

      return {
        status: 400,
        success: false,
        code: isEmailVerificationCallback
          ? 'AUTH_EMAIL_LINK_ALREADY_USED'
          : 'AUTH_OAUTH_CODE_REPLAYED',
        message:
          'This confirmation link has already been used. Please request a new sign-in link if you need to sign in again.',
        redirectTo: safeRequestedReturnTo,
        authStatusParam: 'expired',
      };
    }
  }

  // 4. Branch A: Direct `token` + `email` query verification (`?token=123456&email=...`)
  if (input.token?.trim() && input.email?.trim() && !trimmedTokenHash) {
    const otpVerified = await verifyEmailOtpServer({
      email: input.email,
      token: input.token,
      ipKey: input.ipKey,
      nowMs,
      customDb: input.customDb,
      customEnv: input.customEnv,
    });

    if (!otpVerified.success || !otpVerified.session) {
      const isExpired =
        otpVerified.code === 'AUTH_OTP_EXPIRED' ||
        otpVerified.code === 'AUTH_OTP_ALREADY_USED';
      return {
        status: otpVerified.status,
        success: false,
        code: isExpired ? 'AUTH_EMAIL_LINK_EXPIRED' : otpVerified.code,
        message: otpVerified.message,
        redirectTo: safeRequestedReturnTo,
        authStatusParam: isExpired ? 'expired' : 'error',
      };
    }

    const dest = resolvePostVerificationRedirectDestination({
      requestedReturnTo: safeRequestedReturnTo,
      primaryRole: otpVerified.session.primaryRole,
      isNewProfile: otpVerified.session.isNewProfile,
    });

    return {
      status: 200,
      success: true,
      code: 'AUTH_EMAIL_VERIFIED',
      message: 'Email verified. Welcome to EligibleIQ.',
      redirectTo: dest,
      authStatusParam: 'verified',
      setCookieHeaders: otpVerified.setCookieHeaders,
      session: otpVerified.session,
    };
  }

  // 5. Branch B: SSR `token_hash` verification (`?token_hash=...&type=email|signup|magiclink`)
  if (trimmedTokenHash) {
    const adapter = createLiveSupabaseAuthAdapter(input.customEnv);
    if (!adapter) {
      return {
        status: 503,
        success: false,
        code: 'AUTH_PROVIDER_AWAITING_CREDENTIALS',
        message:
          'Supabase Email link verification is configured in code, awaiting SUPABASE_URL and SUPABASE_ANON_KEY credentials.',
        redirectTo: safeRequestedReturnTo,
        authStatusParam: 'error',
      };
    }

    const linkType: EmailVerificationLinkType = [
      'email',
      'signup',
      'magiclink',
      'recovery',
      'invite',
      'email_change',
    ].includes(rawType)
      ? (rawType as EmailVerificationLinkType)
      : 'email';

    const verifiedHash = adapter.verifyEmailTokenHash
      ? await adapter.verifyEmailTokenHash({
          tokenHash: trimmedTokenHash,
          type: linkType,
        })
      : {
          verified: false,
          errorCode: 'AUTH_EMAIL_LINK_INVALID',
          errorMessage: 'Token hash verification not supported by current adapter.',
        };

    if (!verifiedHash.verified || !verifiedHash.identity) {
      return {
        status: 400,
        success: false,
        code: verifiedHash.errorCode || 'AUTH_EMAIL_LINK_INVALID',
        message:
          verifiedHash.errorMessage ||
          'This email verification link is invalid or has expired.',
        redirectTo: safeRequestedReturnTo,
        authStatusParam: 'expired',
      };
    }

    // Mark any active OTP challenge for this email as consumed as well
    const normalizedEmail = verifiedHash.identity.email.trim().toLowerCase();
    const activeChallenge = activeOtpChallenges.get(normalizedEmail);
    if (activeChallenge) {
      activeChallenge.consumed = true;
    }

    const bridged = await resolveOrLinkUserIdentity(
      {
        supabaseUserId: verifiedHash.identity.supabaseUserId,
        email: normalizedEmail,
        emailVerified: true,
        displayName: verifiedHash.identity.displayName,
        authMethod: 'email_otp',
        untrustedMetadata: verifiedHash.identity.rawUserMetadata,
      },
      input.customDb
    );

    const sessionResult = await createServerAuthSessionRecord(
      {
        supabaseUserId: verifiedHash.identity.supabaseUserId,
        firebaseUid: bridged.profile.firebase_uid,
        email: bridged.profile.email,
        authMethod: 'email_otp',
        accessToken: verifiedHash.identity.accessToken,
        refreshToken: verifiedHash.identity.refreshToken,
        expiresInSeconds:
          verifiedHash.identity.expiresInSeconds ?? ACCESS_TOKEN_TTL_SECONDS,
        nowMs,
      },
      input.customDb
    );

    consumedVerificationTokens.set(replayKey, {
      tokenKey: replayKey,
      email: bridged.profile.email,
      firebaseUid: bridged.profile.firebase_uid,
      supabaseUserId: verifiedHash.identity.supabaseUserId,
      verifiedAtMs: nowMs,
    });

    const dest = resolvePostVerificationRedirectDestination({
      requestedReturnTo: safeRequestedReturnTo,
      primaryRole: bridged.effectiveRoles.primaryRole,
      adminRole: bridged.effectiveRoles.adminRole,
      organizationIds: bridged.effectiveRoles.organizationIds,
      isNewProfile: bridged.isNewProfile,
    });

    return {
      status: 200,
      success: true,
      code: 'AUTH_EMAIL_VERIFIED',
      message: 'Email verified. Welcome to EligibleIQ.',
      redirectTo: dest,
      authStatusParam: 'verified',
      setCookieHeaders: sessionResult.setCookieHeaders,
      session: {
        sessionId: sessionResult.sessionId,
        supabaseUserId: verifiedHash.identity.supabaseUserId,
        firebaseUid: bridged.profile.firebase_uid,
        email: bridged.profile.email,
        displayName: bridged.profile.display_name,
        authMethod: 'email_otp',
        primaryRole: bridged.profile.primary_role,
        isNewProfile: bridged.isNewProfile,
      },
    };
  }

  // 6. Branch C: PKCE `code` exchange (`?code=...`) for Email Confirmation OR Google OAuth
  if (trimmedCode) {
    // If CSRF state was provided or expected via cookie, validate it first
    if (input.state || input.expectedStateCookie) {
      if (
        input.expectedStateCookie &&
        input.state !== input.expectedStateCookie
      ) {
        return {
          status: 400,
          success: false,
          code: 'AUTH_OAUTH_STATE_MISMATCH',
          message:
            'Security state mismatch during authentication callback. Please try again.',
          redirectTo: safeRequestedReturnTo,
          authStatusParam: 'error',
        };
      }
      if (input.state) {
        const storedState = activeOAuthStates.get(input.state);
        if (storedState) {
          if (storedState.consumed || nowMs > storedState.expiresAtMs) {
            return {
              status: 400,
              success: false,
              code: 'AUTH_OAUTH_STATE_EXPIRED',
              message: 'Sign-in session expired. Please try again.',
              redirectTo: safeRequestedReturnTo,
              authStatusParam: 'expired',
            };
          }
          storedState.consumed = true;
        }
      }
    }

    const adapter = createLiveSupabaseAuthAdapter(input.customEnv);
    if (!adapter) {
      return {
        status: 503,
        success: false,
        code: 'AUTH_PROVIDER_AWAITING_CREDENTIALS',
        message:
          'Supabase authentication callback is configured in code, awaiting SUPABASE_URL and SUPABASE_ANON_KEY credentials.',
        redirectTo: safeRequestedReturnTo,
        authStatusParam: 'error',
      };
    }

    const exchange = await adapter.exchangeOAuthCode(trimmedCode);
    if (!exchange.verified || !exchange.identity) {
      const classified = classifySupabaseVerificationError({
        code: exchange.errorCode,
        message: exchange.errorMessage,
      });
      return {
        status: 401,
        success: false,
        code: isEmailVerificationCallback
          ? classified.errorCode
          : exchange.errorCode || 'AUTH_OAUTH_EXCHANGE_FAILED',
        message:
          exchange.errorMessage ||
          classified.errorMessage ||
          'Could not complete verification. Please request a fresh link.',
        redirectTo: safeRequestedReturnTo,
        authStatusParam: 'expired',
      };
    }

    consumedOAuthCodes.add(trimmedCode);

    if (!exchange.identity.emailVerified) {
      return {
        status: 403,
        success: false,
        code: 'AUTH_UNVERIFIED_EMAIL',
        message:
          'Your email address has not been verified yet. Please use a verified email.',
        redirectTo: safeRequestedReturnTo,
        authStatusParam: 'error',
      };
    }

    const effectiveAuthMethod: SupportedAuthMethod = isEmailVerificationCallback
      ? 'email_otp'
      : exchange.identity.authMethod;

    const normalizedEmail = exchange.identity.email.trim().toLowerCase();
    if (effectiveAuthMethod === 'email_otp') {
      const activeChallenge = activeOtpChallenges.get(normalizedEmail);
      if (activeChallenge) {
        activeChallenge.consumed = true;
      }
    }

    const bridged = await resolveOrLinkUserIdentity(
      {
        supabaseUserId: exchange.identity.supabaseUserId,
        email: normalizedEmail,
        emailVerified: true,
        displayName: exchange.identity.displayName,
        authMethod: effectiveAuthMethod,
        untrustedMetadata: exchange.identity.rawUserMetadata,
      },
      input.customDb
    );

    const sessionResult = await createServerAuthSessionRecord(
      {
        supabaseUserId: exchange.identity.supabaseUserId,
        firebaseUid: bridged.profile.firebase_uid,
        email: bridged.profile.email,
        authMethod: effectiveAuthMethod,
        accessToken: exchange.identity.accessToken,
        refreshToken: exchange.identity.refreshToken,
        expiresInSeconds:
          exchange.identity.expiresInSeconds ?? ACCESS_TOKEN_TTL_SECONDS,
        nowMs,
      },
      input.customDb
    );

    if (replayKey) {
      consumedVerificationTokens.set(replayKey, {
        tokenKey: replayKey,
        email: bridged.profile.email,
        firebaseUid: bridged.profile.firebase_uid,
        supabaseUserId: exchange.identity.supabaseUserId,
        verifiedAtMs: nowMs,
      });
    }

    const dest =
      effectiveAuthMethod === 'email_otp' && safeRequestedReturnTo === '/'
        ? resolvePostVerificationRedirectDestination({
            requestedReturnTo: safeRequestedReturnTo,
            primaryRole: bridged.effectiveRoles.primaryRole,
            adminRole: bridged.effectiveRoles.adminRole,
            organizationIds: bridged.effectiveRoles.organizationIds,
            isNewProfile: bridged.isNewProfile,
          })
        : safeRequestedReturnTo;

    return {
      status: 200,
      success: true,
      code:
        effectiveAuthMethod === 'email_otp'
          ? 'AUTH_EMAIL_VERIFIED'
          : 'AUTH_GOOGLE_SUCCESS',
      message:
        effectiveAuthMethod === 'email_otp'
          ? 'Email verified. Welcome to EligibleIQ.'
          : 'Signed in with Google.',
      redirectTo: dest,
      authStatusParam: 'verified',
      setCookieHeaders: sessionResult.setCookieHeaders,
      session: {
        sessionId: sessionResult.sessionId,
        supabaseUserId: exchange.identity.supabaseUserId,
        firebaseUid: bridged.profile.firebase_uid,
        email: bridged.profile.email,
        displayName: bridged.profile.display_name,
        authMethod: effectiveAuthMethod,
        primaryRole: bridged.profile.primary_role,
        isNewProfile: bridged.isNewProfile,
      },
    };
  }

  // 7. Missing code and token_hash
  return {
    status: 400,
    success: false,
    code: 'AUTH_EMAIL_LINK_INVALID',
    message:
      'Missing verification token or authorization code in callback URL. Please request a fresh confirmation link.',
    redirectTo: safeRequestedReturnTo,
    authStatusParam: 'expired',
  };
}

/**
 * Creates a server-side session record in PostgreSQL `public.auth_session_records`
 * and registers the session tokens in memory for rapid verification.
 */
async function createServerAuthSessionRecord(
  params: {
    supabaseUserId: string;
    firebaseUid: string;
    email: string;
    authMethod: SupportedAuthMethod;
    accessToken: string;
    refreshToken: string;
    expiresInSeconds: number;
    nowMs?: number;
  },
  customDb?: PGlite
): Promise<{
  sessionId: string;
  setCookieHeaders: string[];
}> {
  const nowMs = params.nowMs ?? Date.now();
  const sessionId = `sess_${crypto.randomBytes(16).toString('hex')}`;
  const accessExpiresAtMs = nowMs + params.expiresInSeconds * 1000;
  const refreshExpiresAtMs = nowMs + REFRESH_TOKEN_TTL_SECONDS * 1000;

  const db = await ensurePostgresReady(customDb);
  await executeWithRLSContext(
    db,
    {
      role: 'service_role',
      firebaseUid: params.firebaseUid,
      supabaseUserId: params.supabaseUserId,
      email: params.email,
    },
    async (q) => {
      await q(
        `INSERT INTO public.auth_session_records (
          session_id, firebase_uid, supabase_user_id, auth_method, status, expires_at
        ) VALUES ($1, $2, $3::uuid, $4, 'active', to_timestamp($5 / 1000.0))`,
        [
          sessionId,
          params.firebaseUid,
          params.supabaseUserId,
          params.authMethod,
          accessExpiresAtMs,
        ]
      );
    }
  );

  serverSessionTokens.set(params.accessToken, {
    sessionId,
    supabaseUserId: params.supabaseUserId,
    firebaseUid: params.firebaseUid,
    email: params.email,
    authMethod: params.authMethod,
    accessToken: params.accessToken,
    refreshToken: params.refreshToken,
    accessExpiresAtMs,
    refreshExpiresAtMs,
    revoked: false,
  });

  const setCookieHeaders = buildSessionSetCookieHeaders({
    accessToken: params.accessToken,
    refreshToken: params.refreshToken,
    sessionId,
    accessMaxAgeSeconds: params.expiresInSeconds,
    refreshMaxAgeSeconds: REFRESH_TOKEN_TTL_SECONDS,
  });

  return { sessionId, setCookieHeaders };
}

/**
 * Inspects and validates an incoming server session (via access token or cookies).
 */
export async function inspectServerSession(
  input: {
    accessToken?: string | null;
    sessionId?: string | null;
    nowMs?: number;
    customDb?: PGlite;
    customEnv?: Record<string, string | undefined>;
  }
): Promise<{
  authenticated: boolean;
  code: string;
  session?: {
    sessionId: string;
    supabaseUserId: string;
    firebaseUid: string;
    email: string;
    displayName?: string;
    onboardingCompleted?: boolean;
    authMethod: SupportedAuthMethod;
    primaryRole: ProfileRow['primary_role'];
    organizationIds: string[];
    adminRole: string | null;
  };
}> {
  const nowMs = input.nowMs ?? Date.now();
  const token = input.accessToken?.trim();
  if (!token) {
    return { authenticated: false, code: 'AUTH_UNAUTHENTICATED' };
  }

  if (localRevokedTokens.has(token)) {
    return { authenticated: false, code: 'AUTH_SESSION_REVOKED' };
  }

  const cached = serverSessionTokens.get(token);
  if (cached) {
    if (cached.revoked) {
      return { authenticated: false, code: 'AUTH_SESSION_REVOKED' };
    }
    if (nowMs >= cached.accessExpiresAtMs) {
      return { authenticated: false, code: 'AUTH_SESSION_EXPIRED' };
    }

    const db = await ensurePostgresReady(input.customDb);
    return executeWithRLSContext(
      db,
      {
        role: 'service_role',
        firebaseUid: cached.firebaseUid,
        supabaseUserId: cached.supabaseUserId,
        email: cached.email,
      },
      async (q) => {
        const sessRes = await q<AuthSessionRecord>(
          `SELECT session_id, status, expires_at::text
           FROM public.auth_session_records
           WHERE session_id = $1
           LIMIT 1`,
          [cached.sessionId]
        );
        if (
          sessRes.rows[0] &&
          (sessRes.rows[0].status === 'revoked' ||
            sessRes.rows[0].status === 'expired')
        ) {
          return { authenticated: false, code: 'AUTH_SESSION_REVOKED' };
        }

        const profileRes = await q<{
          primary_role: ProfileRow['primary_role'];
          display_name: string;
          onboarding_completed: boolean;
        }>(
          `SELECT primary_role, display_name, onboarding_completed FROM public.profiles WHERE firebase_uid = $1 LIMIT 1`,
          [cached.firebaseUid]
        );
        const orgRes = await q<{ organization_id: string }>(
          `SELECT organization_id FROM public.organization_memberships WHERE firebase_uid = $1 AND status = 'active'`,
          [cached.firebaseUid]
        );
        const adminRes = await q<{ admin_role: string }>(
          `SELECT admin_role FROM public.platform_admins WHERE firebase_uid = $1 AND status = 'active' LIMIT 1`,
          [cached.firebaseUid]
        );

        return {
          authenticated: true,
          code: 'AUTH_SESSION_VALID',
          session: {
            sessionId: cached.sessionId,
            supabaseUserId: cached.supabaseUserId,
            firebaseUid: cached.firebaseUid,
            email: cached.email,
            displayName: profileRes.rows[0]?.display_name ?? 'EligibleIQ Scholar',
            onboardingCompleted: Boolean(
              profileRes.rows[0]?.onboarding_completed
            ),
            authMethod: cached.authMethod,
            primaryRole: profileRes.rows[0]?.primary_role ?? 'student',
            organizationIds: orgRes.rows.map((r) => r.organization_id),
            adminRole: adminRes.rows[0]?.admin_role ?? null,
          },
        };
      }
    );
  }

  // Fallback to live Supabase Auth verification if token wasn't in local memory
  const adapter = createLiveSupabaseAuthAdapter(input.customEnv);
  if (!adapter) {
    return { authenticated: false, code: 'AUTH_INVALID_TOKEN' };
  }

  const verified = await adapter.verifyAccessToken(token);
  if (!verified.valid || !verified.supabaseUserId || !verified.email) {
    return {
      authenticated: false,
      code: verified.errorCode || 'AUTH_INVALID_TOKEN',
    };
  }

  const bridged = await resolveOrLinkUserIdentity(
    {
      supabaseUserId: verified.supabaseUserId,
      email: verified.email,
      emailVerified: verified.emailVerified ?? true,
      authMethod: verified.authMethod ?? 'email_otp',
    },
    input.customDb
  );

  return {
    authenticated: true,
    code: 'AUTH_SESSION_VALID',
    session: {
      sessionId: input.sessionId || `sess_${verified.supabaseUserId.slice(0, 8)}`,
      supabaseUserId: verified.supabaseUserId,
      firebaseUid: bridged.profile.firebase_uid,
      email: bridged.profile.email,
      displayName: bridged.profile.display_name,
      onboardingCompleted: Boolean(bridged.profile.onboarding_completed),
      authMethod: verified.authMethod ?? 'email_otp',
      primaryRole: bridged.effectiveRoles.primaryRole,
      organizationIds: bridged.effectiveRoles.organizationIds,
      adminRole: bridged.effectiveRoles.adminRole,
    },
  };
}

/**
 * Refreshes an expired or expiring access token using a valid refresh token.
 */
export async function refreshServerSession(
  input: {
    refreshToken?: string | null;
    nowMs?: number;
    customDb?: PGlite;
    customEnv?: Record<string, string | undefined>;
  }
): Promise<{
  status: number;
  success: boolean;
  code: string;
  message: string;
  setCookieHeaders?: string[];
  accessToken?: string;
  refreshToken?: string;
  sessionId?: string;
}> {
  const nowMs = input.nowMs ?? Date.now();
  const rawRefresh = input.refreshToken?.trim();
  if (!rawRefresh) {
    return {
      status: 401,
      success: false,
      code: 'AUTH_MISSING_REFRESH_TOKEN',
      message: 'Session expired. Please sign in again.',
      setCookieHeaders: buildClearSessionCookieHeaders(),
    };
  }

  // Check if refresh token belongs to a revoked or expired local session
  for (const [, entry] of serverSessionTokens) {
    if (entry.refreshToken === rawRefresh) {
      if (entry.revoked || nowMs >= entry.refreshExpiresAtMs) {
        return {
          status: 401,
          success: false,
          code: 'AUTH_REFRESH_TOKEN_EXPIRED',
          message: 'Your session has expired. Please sign in again.',
          setCookieHeaders: buildClearSessionCookieHeaders(),
        };
      }
    }
  }

  const adapter = createLiveSupabaseAuthAdapter(input.customEnv);
  if (!adapter) {
    return {
      status: 503,
      success: false,
      code: 'AUTH_PROVIDER_AWAITING_CREDENTIALS',
      message: 'Supabase Auth session refresh awaits credentials.',
    };
  }

  const refreshed = await adapter.refreshSession(rawRefresh);
  if (!refreshed.refreshed || !refreshed.identity) {
    return {
      status: 401,
      success: false,
      code: refreshed.errorCode || 'AUTH_REFRESH_FAILED',
      message: 'Your session has expired. Please sign in again.',
      setCookieHeaders: buildClearSessionCookieHeaders(),
    };
  }

  const bridged = await resolveOrLinkUserIdentity(
    {
      supabaseUserId: refreshed.identity.supabaseUserId,
      email: refreshed.identity.email,
      emailVerified: refreshed.identity.emailVerified,
      displayName: refreshed.identity.displayName,
      authMethod: refreshed.identity.authMethod,
    },
    input.customDb
  );

  const created = await createServerAuthSessionRecord(
    {
      supabaseUserId: refreshed.identity.supabaseUserId,
      firebaseUid: bridged.profile.firebase_uid,
      email: bridged.profile.email,
      authMethod: refreshed.identity.authMethod,
      accessToken: refreshed.identity.accessToken,
      refreshToken: refreshed.identity.refreshToken,
      expiresInSeconds:
        refreshed.identity.expiresInSeconds ?? ACCESS_TOKEN_TTL_SECONDS,
      nowMs,
    },
    input.customDb
  );

  return {
    status: 200,
    success: true,
    code: 'AUTH_SESSION_REFRESHED',
    message: 'Session refreshed.',
    setCookieHeaders: created.setCookieHeaders,
    accessToken: refreshed.identity.accessToken,
    refreshToken: refreshed.identity.refreshToken,
    sessionId: created.sessionId,
  };
}

/**
 * Revokes an active server session on logout, invalidates tokens in PostgreSQL and memory,
 * and returns Set-Cookie headers that clear all auth cookies.
 */
export async function revokeServerSession(
  input: {
    accessToken?: string | null;
    sessionId?: string | null;
    reason?: string;
    customDb?: PGlite;
    customEnv?: Record<string, string | undefined>;
  }
): Promise<{
  status: number;
  success: boolean;
  code: string;
  setCookieHeaders: string[];
}> {
  const token = input.accessToken?.trim();
  let resolvedSessionId = input.sessionId?.trim() || null;

  if (token) {
    localRevokedTokens.add(token);
    revokeTokenId(token);
    const cached = serverSessionTokens.get(token);
    if (cached) {
      cached.revoked = true;
      resolvedSessionId = resolvedSessionId || cached.sessionId;
    }
  }

  if (resolvedSessionId) {
    for (const [, entry] of serverSessionTokens) {
      if (entry.sessionId === resolvedSessionId) {
        entry.revoked = true;
        localRevokedTokens.add(entry.accessToken);
        revokeTokenId(entry.accessToken);
      }
    }

    const db = await ensurePostgresReady(input.customDb);
    await executeWithRLSContext(
      db,
      { role: 'service_role' },
      async (q) => {
        await q(
          `UPDATE public.auth_session_records
           SET status = 'revoked', revoked_at = NOW(), revoke_reason = $2
           WHERE session_id = $1`,
          [resolvedSessionId, input.reason || 'user_logout']
        );
      }
    );
  }

  const adapter = createLiveSupabaseAuthAdapter(input.customEnv);
  if (adapter) {
    await adapter.signOut(token);
  }

  return {
    status: 200,
    success: true,
    code: 'AUTH_LOGGED_OUT',
    setCookieHeaders: buildClearSessionCookieHeaders(),
  };
}

/**
 * Evaluates route protection for public, student, organizer, and admin routes.
 * Guarantees public browsing (`/` and `/opportunities`) never requires authentication.
 */
export async function evaluateRouteProtection(
  input: {
    pathname: string;
    accessToken?: string | null;
    sessionId?: string | null;
    nowMs?: number;
    customDb?: PGlite;
    customEnv?: Record<string, string | undefined>;
  }
): Promise<{
  allowed: boolean;
  status: 200 | 401 | 403;
  code: string;
  requiresAuth: boolean;
  redirectTo?: string;
}> {
  const path = input.pathname.split('?')[0] || '/';

  // 1. Check if route is a protected admin route
  const isAdminRoute = PROTECTED_ADMIN_ROUTE_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`)
  );
  // 2. Check if route is a protected organizer route
  const isOrganizerRoute = PROTECTED_ORGANIZER_ROUTE_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`)
  );
  // 3. Check if route is a protected student route
  const isStudentRoute = PROTECTED_STUDENT_ROUTE_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`)
  );

  // If not a protected route (e.g., `/`, `/opportunities`, `/auth/callback`), allow guest access!
  if (!isAdminRoute && !isOrganizerRoute && !isStudentRoute) {
    return {
      allowed: true,
      status: 200,
      code: 'PUBLIC_ROUTE_ALLOWED',
      requiresAuth: false,
    };
  }

  const inspection = await inspectServerSession({
    accessToken: input.accessToken,
    sessionId: input.sessionId,
    nowMs: input.nowMs,
    customDb: input.customDb,
    customEnv: input.customEnv,
  });

  if (!inspection.authenticated || !inspection.session) {
    const safeNext = validateSafeRedirectDestination(input.pathname, '/').sanitizedPath;
    return {
      allowed: false,
      status: 401,
      code: 'AUTH_REQUIRED',
      requiresAuth: true,
      redirectTo: `/?auth=required&next=${encodeURIComponent(safeNext)}`,
    };
  }

  if (isAdminRoute) {
    if (!inspection.session.adminRole) {
      return {
        allowed: false,
        status: 403,
        code: 'ADMIN_ROLE_REQUIRED',
        requiresAuth: true,
      };
    }
  }

  if (isOrganizerRoute) {
    const hasOrgAccess =
      inspection.session.organizationIds.length > 0 ||
      inspection.session.primaryRole === 'organizer' ||
      Boolean(inspection.session.adminRole);
    if (!hasOrgAccess) {
      return {
        allowed: false,
        status: 403,
        code: 'ORGANIZER_MEMBERSHIP_REQUIRED',
        requiresAuth: true,
      };
    }
  }

  return {
    allowed: true,
    status: 200,
    code: 'AUTHORIZED',
    requiresAuth: true,
  };
}
