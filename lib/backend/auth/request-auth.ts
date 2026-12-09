/**
 * Production request authentication. Provider verification is mandatory.
 *
 * Security invariants:
 * 1. Firebase ID tokens are verified via Firebase Admin SDK (`verifyIdToken(token, true)`).
 * 2. Supabase access tokens are verified via live Supabase Auth (`auth.getUser(token)`).
 * 3. Decoded JWT claims alone, opaque API keys, API-key JWTs (`anon`/`service_role`),
 *    synthetic test tokens, and user-editable metadata are NEVER trusted for authentication or roles.
 * 4. Session timestamps (`issuedAtSec`, `expiresAtSec`) come strictly from provider-verified
 *    claims or tracked server sessions—never fabricated as `expiresAtSec: now`.
 * 5. Invalid/expired/revoked credentials (`401`) are strictly distinguished from unconfigured
 *    (`503 EXTERNAL_PROVIDER_UNCONFIGURED`) and unreachable (`502 UPSTREAM_UNAVAILABLE`) providers.
 */
import { createClient } from '@supabase/supabase-js';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import { getFirebaseAdminAuth } from '@/lib/backend/firebase-admin';
import { isNonPlaceholderSecret } from '@/lib/backend/config/env';
import {
  resolveAuthoritativeAdminRole,
  type AdminRoleRegistryRepository,
} from './admin-role-registry';
import {
  isServerTokenRevoked,
  type TokenVerificationResult,
  type VerifiedServerIdentity,
} from './auth-service';

const MAX_BEARER_TOKEN_LENGTH = 16384;
const STRICT_JWT_FORMAT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

/**
 * Known opaque API key / non-user token prefixes that must never be accepted as user Bearer tokens.
 */
const OPAQUE_API_KEY_PREFIXES = [
  'AIza',
  'sb_publishable_',
  'sb_secret_',
  'sbp_',
  're_',
  'SG.',
  'sk_',
  'pk_',
  'ghp_',
  'gho_',
  'github_pat_',
  'ya29.',
] as const;

const SYNTHETIC_TOKEN_SIGNATURES = new Set([
  'sig_verified_maukaloop',
  'sig_test',
  'sig_mock',
  'fake_signature',
  'test_signature',
]);

export interface SupabaseAuthVerifier {
  getUser(token: string): Promise<{
    data: {
      user: {
        id?: string;
        email?: string | null;
        email_confirmed_at?: string | null;
        banned_until?: string | null;
        app_metadata?: Record<string, unknown>;
        user_metadata?: Record<string, unknown>;
      } | null;
    };
    error: {
      code?: string;
      message?: string;
      status?: number;
      name?: string;
    } | null;
  }>;
}

export interface SupabaseSessionBridgeResolver {
  (input: {
    accessToken: string;
    supabaseUserId: string;
    email: string;
    emailVerified: boolean;
    authMethod?: 'email_otp' | 'google';
    nowMs?: number;
  }): Promise<
    | {
        ok: true;
        firebaseUid: string;
        displayName: string | null;
        sessionExpiresAtSec: number | null;
      }
    | {
        ok: false;
        reason: 'revoked' | 'expired' | 'invalid';
      }
  >;
}

export interface VerifyRequestAuthOptions {
  /** Optional environment override for isolated server tests. */
  customEnv?: Record<string, string | undefined>;
  /** Optional clock override in epoch seconds for deterministic expiry tests. */
  nowSec?: number;
  /** Optional Firebase Admin Auth override for isolated server tests. */
  firebaseAuth?: Pick<Auth, 'verifyIdToken'> | null;
  /** Optional Firebase Admin Firestore override for isolated server tests. */
  firebaseFirestore?: Pick<Firestore, 'collection'> | null;
  /** Optional durable admin role registry override for isolated server tests. */
  roleRegistryRepository?: AdminRoleRegistryRepository | null;
  /** Optional Supabase Auth verifier override for isolated server tests. */
  supabaseAuth?: SupabaseAuthVerifier | null;
  /** Optional Supabase identity bridge resolver override for isolated server tests. */
  resolveSupabaseSession?: SupabaseSessionBridgeResolver;
}

interface ParsedJwtEnvelope {
  alg: string;
  iss: string;
  sub: string;
  role: string;
  iat: number | null;
  exp: number | null;
  jti: string | null;
  signature: string;
}

function reject(
  status: Exclude<TokenVerificationResult['status'], 'verified'> = 'invalid_token',
  customMessage?: string
): TokenVerificationResult {
  switch (status) {
    case 'missing_token':
      return {
        authenticated: false,
        status,
        identity: null,
        errorCode: 'UNAUTHENTICATED',
        errorMessage:
          customMessage || 'A valid provider-verified Bearer authentication token is required.',
      };
    case 'expired_token':
      return {
        authenticated: false,
        status,
        identity: null,
        errorCode: 'TOKEN_EXPIRED',
        errorMessage:
          customMessage || 'Authentication token has expired. Please sign in again.',
      };
    case 'revoked_token':
      return {
        authenticated: false,
        status,
        identity: null,
        errorCode: 'TOKEN_REVOKED',
        errorMessage:
          customMessage || 'Authentication token or session has been revoked.',
      };
    case 'provider_unconfigured':
      return {
        authenticated: false,
        status,
        identity: null,
        errorCode: 'EXTERNAL_PROVIDER_UNCONFIGURED',
        errorMessage:
          customMessage ||
          'Authentication verification is unavailable because no authentication provider is configured on the server.',
      };
    case 'provider_unavailable':
      return {
        authenticated: false,
        status,
        identity: null,
        errorCode: 'UPSTREAM_UNAVAILABLE',
        errorMessage:
          customMessage ||
          'Authentication provider is temporarily unavailable. Please try again.',
      };
    default:
      return {
        authenticated: false,
        status: 'invalid_token',
        identity: null,
        errorCode: 'UNAUTHENTICATED',
        errorMessage:
          customMessage || 'A valid provider-verified authentication token is required.',
      };
  }
}

function accepted(identity: VerifiedServerIdentity): TokenVerificationResult {
  return { authenticated: true, status: 'verified', identity };
}

function decodeBase64UrlJsonObject(segment: string): Record<string, unknown> | null {
  try {
    const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (base64.length % 4)) % 4;
    const padded = base64 + '='.repeat(padLen);
    const jsonText = Buffer.from(padded, 'base64').toString('utf8');
    const parsed: unknown = JSON.parse(jsonText);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Inspects JWT envelope structure solely to reject malformed tokens, opaque API keys,
 * synthetic test tokens, and non-user service/anon keys BEFORE querying providers,
 * and to provide an issuer routing hint.
 *
 * NEVER grants authentication or extracts trusted identity/roles from unverified claims.
 */
function inspectJwtEnvelopeForPreValidation(token: string): ParsedJwtEnvelope | null {
  if (
    !token ||
    token.length > MAX_BEARER_TOKEN_LENGTH ||
    /[\s\u0000-\u001f\u007f]/.test(token)
  ) {
    return null;
  }

  if (OPAQUE_API_KEY_PREFIXES.some((prefix) => token.startsWith(prefix))) {
    return null;
  }

  if (!STRICT_JWT_FORMAT.test(token)) {
    return null;
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }

  const [headerSeg, payloadSeg, sigSeg] = parts;
  if (
    SYNTHETIC_TOKEN_SIGNATURES.has(sigSeg) ||
    sigSeg.startsWith('sig_verified_')
  ) {
    return null;
  }

  const header = decodeBase64UrlJsonObject(headerSeg);
  const payload = decodeBase64UrlJsonObject(payloadSeg);
  if (!header || !payload) {
    return null;
  }

  const alg = typeof header.alg === 'string' ? header.alg.trim() : '';
  if (!alg || alg.toLowerCase() === 'none') {
    return null;
  }

  // Reject Supabase API key JWTs (`anon` / `service_role`) masquerading as user tokens
  const rawRole = typeof payload.role === 'string' ? payload.role.trim().toLowerCase() : '';
  if (rawRole === 'anon' || rawRole === 'service_role') {
    return null;
  }

  const sub = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  if (!sub) {
    return null;
  }

  const iat =
    typeof payload.iat === 'number' && Number.isFinite(payload.iat) && payload.iat > 0
      ? Math.floor(payload.iat)
      : null;
  const exp =
    typeof payload.exp === 'number' && Number.isFinite(payload.exp) && payload.exp > 0
      ? Math.floor(payload.exp)
      : null;
  const iss = typeof payload.iss === 'string' ? payload.iss.trim() : '';
  const jti = typeof payload.jti === 'string' && payload.jti.trim() ? payload.jti.trim() : null;

  return {
    alg,
    iss,
    sub,
    role: rawRole,
    iat,
    exp,
    jti,
    signature: sigSeg,
  };
}

function isNetworkOrUpstreamError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as {
    code?: unknown;
    name?: unknown;
    message?: unknown;
    status?: unknown;
    cause?: { code?: unknown };
  };

  const status = typeof err.status === 'number' ? err.status : null;
  if (status !== null && (status === 0 || status >= 500)) {
    return true;
  }

  const name = typeof err.name === 'string' ? err.name : '';
  if (name === 'AuthRetryableFetchError' || name === 'AbortError') {
    return true;
  }

  const code = String(err.code || err.cause?.code || '').toLowerCase();
  if (
    code === 'auth/internal-error' ||
    code === 'auth/network-request-failed' ||
    code === 'app/network-error' ||
    code === 'app/invalid-credential' ||
    code === 'auth/insufficient-permission' ||
    code === 'econnrefused' ||
    code === 'econnreset' ||
    code === 'etimedout' ||
    code === 'enotfound' ||
    code === 'eai_again' ||
    code === 'fetch_error' ||
    code === 'auth_persistence_unavailable'
  ) {
    return true;
  }

  const message = typeof err.message === 'string' ? err.message.toLowerCase() : '';
  return (
    message.includes('fetch failed') ||
    message.includes('econnrefused') ||
    message.includes('etimedout') ||
    message.includes('enotfound') ||
    message.includes('network error') ||
    message.includes('network timeout') ||
    message.includes('service unavailable') ||
    message.includes('socket hang up')
  );
}

function classifySupabaseAuthError(error: {
  code?: string;
  message?: string;
  status?: number;
  name?: string;
}): 'unavailable' | 'expired' | 'revoked' | 'invalid' {
  if (isNetworkOrUpstreamError(error)) {
    return 'unavailable';
  }

  const code = (error.code || '').toLowerCase();
  const message = (error.message || '').toLowerCase();

  if (
    code === 'session_not_found' ||
    code === 'user_banned' ||
    code === 'token_revoked' ||
    message.includes('revoked') ||
    message.includes('user is banned') ||
    message.includes('session from session_id claim in jwt does not exist')
  ) {
    return 'revoked';
  }

  if (
    code === 'jwt_expired' ||
    code === 'session_expired' ||
    message.includes('token is expired') ||
    message.includes('jwt expired') ||
    message.includes('has expired')
  ) {
    return 'expired';
  }

  return 'invalid';
}

// Authoritative admin role resolution delegates exclusively to the durable role registry
// (`resolveAuthoritativeAdminRole`). Custom claims and metadata are strictly non-authoritative hints.

let testRequestAuthOverrides: Pick<
  VerifyRequestAuthOptions,
  'firebaseAuth' | 'supabaseAuth' | 'resolveSupabaseSession' | 'nowSec'
> | null = null;

export function setRequestAuthOverridesForTesting(
  overrides: Pick<
    VerifyRequestAuthOptions,
    'firebaseAuth' | 'supabaseAuth' | 'resolveSupabaseSession' | 'nowSec'
  > | null
): void {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error(
      'setRequestAuthOverridesForTesting cannot be called outside NODE_ENV=test.'
    );
  }
  testRequestAuthOverrides = overrides;
}

function getConfiguredSupabaseAuth(
  options?: VerifyRequestAuthOptions
): { verifier: SupabaseAuthVerifier; issuerPrefix: string | null } | null {
  const env = options?.customEnv ?? process.env;
  const rawUrl = env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL;
  const issuerPrefix = isNonPlaceholderSecret(rawUrl)
    ? `${rawUrl!.trim().replace(/\/+$/, '')}/auth/v1`
    : null;

  if (options?.supabaseAuth !== undefined) {
    return options.supabaseAuth
      ? { verifier: options.supabaseAuth, issuerPrefix }
      : null;
  }

  if (
    process.env.NODE_ENV === 'test' &&
    testRequestAuthOverrides?.supabaseAuth !== undefined
  ) {
    return testRequestAuthOverrides.supabaseAuth
      ? { verifier: testRequestAuthOverrides.supabaseAuth, issuerPrefix }
      : null;
  }

  const key = env.SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!isNonPlaceholderSecret(rawUrl) || !isNonPlaceholderSecret(key)) {
    return null;
  }

  const client = createClient(rawUrl!.trim(), key!.trim(), {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  return {
    verifier: client.auth,
    issuerPrefix,
  };
}

function getConfiguredFirebaseAuth(
  options?: VerifyRequestAuthOptions
): Pick<Auth, 'verifyIdToken'> | null {
  if (options?.firebaseAuth !== undefined) {
    return options.firebaseAuth;
  }
  if (
    process.env.NODE_ENV === 'test' &&
    testRequestAuthOverrides?.firebaseAuth !== undefined
  ) {
    return testRequestAuthOverrides.firebaseAuth;
  }
  return getFirebaseAdminAuth(options?.customEnv);
}

type ProviderAttemptOutcome =
  | { kind: 'accepted'; result: TokenVerificationResult }
  | { kind: 'expired' }
  | { kind: 'revoked' }
  | { kind: 'unavailable' }
  | { kind: 'invalid' };

async function verifyWithFirebaseProvider(
  firebaseAuth: Pick<Auth, 'verifyIdToken'>,
  token: string,
  envelope: ParsedJwtEnvelope,
  nowSec: number,
  options?: VerifyRequestAuthOptions
): Promise<ProviderAttemptOutcome> {
  try {
    const verified = await firebaseAuth.verifyIdToken(token, true);
    if (!verified || typeof verified.uid !== 'string' || !verified.uid.trim()) {
      return { kind: 'invalid' };
    }

    const issuedAtSec =
      typeof verified.iat === 'number' && Number.isFinite(verified.iat) && verified.iat > 0
        ? Math.floor(verified.iat)
        : null;
    const expiresAtSec =
      typeof verified.exp === 'number' && Number.isFinite(verified.exp) && verified.exp > 0
        ? Math.floor(verified.exp)
        : null;

    if (!issuedAtSec || !expiresAtSec || expiresAtSec <= issuedAtSec) {
      return { kind: 'invalid' };
    }
    if (expiresAtSec <= nowSec) {
      return { kind: 'expired' };
    }

    if (
      isServerTokenRevoked({
        token,
        jti: envelope.jti,
        uid: verified.uid,
        issuedAtSec,
      })
    ) {
      return { kind: 'revoked' };
    }

    const emailVerified = verified.email_verified === true;
    const roleResolution = await resolveAuthoritativeAdminRole({
      uid: verified.uid,
      emailVerified,
      customClaimHint: verified.adminRole,
      options,
    });

    return {
      kind: 'accepted',
      result: accepted({
        uid: verified.uid,
        email: typeof verified.email === 'string' ? verified.email.trim().toLowerCase() : null,
        emailVerified,
        displayName: typeof verified.name === 'string' ? verified.name : null,
        issuedAtSec,
        expiresAtSec,
        adminRole: roleResolution.role,
        adminRecordId:
          roleResolution.role === 'none' ? null : roleResolution.record?.uid ?? verified.uid,
        adminPermissions: roleResolution.permissions,
        roleStorageAvailable: roleResolution.storageAvailable,
      }),
    };
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';

    if (code === 'auth/id-token-expired') {
      return { kind: 'expired' };
    }
    if (code === 'auth/id-token-revoked' || code === 'auth/user-disabled') {
      return { kind: 'revoked' };
    }
    if (isNetworkOrUpstreamError(error)) {
      return { kind: 'unavailable' };
    }
    return { kind: 'invalid' };
  }
}

async function verifyWithSupabaseProvider(
  supabaseAuth: SupabaseAuthVerifier,
  token: string,
  envelope: ParsedJwtEnvelope,
  nowSec: number,
  options?: VerifyRequestAuthOptions
): Promise<ProviderAttemptOutcome> {
  try {
    const { data, error } = await supabaseAuth.getUser(token);
    if (error) {
      return { kind: classifySupabaseAuthError(error) };
    }

    const user = data?.user;
    if (!user?.id || !user.email) {
      return { kind: 'invalid' };
    }

    // Require server-confirmed email timestamp; NEVER trust user_metadata.email_verified.
    if (!user.email_confirmed_at) {
      return { kind: 'invalid' };
    }

    // Reject banned Supabase accounts as revoked.
    if (user.banned_until) {
      const bannedUntilMs = Date.parse(user.banned_until);
      if (Number.isFinite(bannedUntilMs) && bannedUntilMs > nowSec * 1000) {
        return { kind: 'revoked' };
      }
    }

    // Confirm subject consistency between provider response and verified JWT.
    if (envelope.sub !== user.id) {
      return { kind: 'invalid' };
    }

    const authMethod: 'email_otp' | 'google' =
      user.app_metadata?.provider === 'google' ? 'google' : 'email_otp';

    const bridgeResolver: SupabaseSessionBridgeResolver =
      options?.resolveSupabaseSession ??
      (process.env.NODE_ENV === 'test'
        ? testRequestAuthOverrides?.resolveSupabaseSession
        : undefined) ??
      (async (bridgeInput) => {
        const { resolveVerifiedSupabaseSessionBridge } = await import(
          '@/lib/auth/supabase-auth-server'
        );
        return resolveVerifiedSupabaseSessionBridge(bridgeInput);
      });

    const bridge = await bridgeResolver({
      accessToken: token,
      supabaseUserId: user.id,
      email: user.email.trim().toLowerCase(),
      emailVerified: true,
      authMethod,
      nowMs: nowSec * 1000,
    });

    if (!bridge.ok) {
      if (bridge.reason === 'revoked') return { kind: 'revoked' };
      if (bridge.reason === 'expired') return { kind: 'expired' };
      return { kind: 'invalid' };
    }

    const uid = bridge.firebaseUid;
    if (!uid) {
      return { kind: 'invalid' };
    }

    // Derive real session expiry from the provider-verified JWT and/or tracked server session.
    // Never fabricate artificial `expiresAtSec: now`.
    const candidateExpiries = [envelope.exp, bridge.sessionExpiresAtSec].filter(
      (v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0
    );
    if (candidateExpiries.length === 0) {
      return { kind: 'invalid' };
    }

    const expiresAtSec = Math.min(...candidateExpiries);
    if (expiresAtSec <= nowSec) {
      return { kind: 'expired' };
    }

    const issuedAtSec =
      envelope.iat && envelope.iat <= expiresAtSec
        ? envelope.iat
        : Math.min(nowSec, expiresAtSec - 1);

    if (
      isServerTokenRevoked({
        token,
        jti: envelope.jti,
        uid,
        issuedAtSec,
      })
    ) {
      return { kind: 'revoked' };
    }

    // Never derive admin role from user-editable Supabase user_metadata or app_metadata.
    const roleResolution = await resolveAuthoritativeAdminRole({
      uid,
      emailVerified: true,
      customClaimHint: undefined,
      options,
    });

    return {
      kind: 'accepted',
      result: accepted({
        uid,
        email: user.email.trim().toLowerCase(),
        emailVerified: true,
        displayName: bridge.displayName ?? null,
        issuedAtSec,
        expiresAtSec,
        adminRole: roleResolution.role,
        adminRecordId:
          roleResolution.role === 'none' ? null : roleResolution.record?.uid ?? uid,
        adminPermissions: roleResolution.permissions,
        roleStorageAvailable: roleResolution.storageAvailable,
      }),
    };
  } catch (error) {
    if (isNetworkOrUpstreamError(error)) {
      return { kind: 'unavailable' };
    }
    return { kind: 'invalid' };
  }
}

export async function verifyRequestAuthToken(
  header: string | null | undefined,
  options?: VerifyRequestAuthOptions
): Promise<TokenVerificationResult> {
  if (!header || typeof header !== 'string') {
    return reject('missing_token');
  }

  const trimmedHeader = header.trim();
  if (!/^Bearer\s+/i.test(trimmedHeader)) {
    return reject('missing_token');
  }

  const token = trimmedHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return reject('missing_token');
  }

  // Structural pre-validation rejects opaque API keys, synthetic tokens, alg:none,
  // and Supabase anon/service_role keys BEFORE contacting providers.
  const envelope = inspectJwtEnvelopeForPreValidation(token);
  if (!envelope) {
    return reject('invalid_token');
  }

  // Reject explicitly revoked tokens immediately before provider roundtrip.
  if (isServerTokenRevoked({ token, jti: envelope.jti })) {
    return reject('revoked_token');
  }

  const nowSec =
    options?.nowSec ??
    (process.env.NODE_ENV === 'test' ? testRequestAuthOverrides?.nowSec : undefined) ??
    Math.floor(Date.now() / 1000);
  const firebaseAuth = getConfiguredFirebaseAuth(options);
  const supabaseConfig = getConfiguredSupabaseAuth(options);

  if (!firebaseAuth && !supabaseConfig) {
    return reject('provider_unconfigured');
  }

  // Use unverified issuer strictly as a provider-routing hint (never as a trust claim).
  const isFirebaseIssuerHint = envelope.iss.startsWith('https://securetoken.google.com/');
  const isSupabaseIssuerHint = Boolean(
    supabaseConfig?.issuerPrefix && envelope.iss.startsWith(supabaseConfig.issuerPrefix)
  );

  const providerOrder: Array<'firebase' | 'supabase'> = isSupabaseIssuerHint
    ? ['supabase', 'firebase']
    : ['firebase', 'supabase'];

  let sawExpired = false;
  let sawUnavailable = false;
  let hintedProviderUnavailable = false;

  for (const provider of providerOrder) {
    if (provider === 'firebase' && firebaseAuth) {
      const outcome = await verifyWithFirebaseProvider(
        firebaseAuth,
        token,
        envelope,
        nowSec,
        options
      );
      if (outcome.kind === 'accepted') return outcome.result;
      if (outcome.kind === 'revoked') return reject('revoked_token');
      if (outcome.kind === 'expired') {
        if (isFirebaseIssuerHint) return reject('expired_token');
        sawExpired = true;
      } else if (outcome.kind === 'unavailable') {
        sawUnavailable = true;
        if (isFirebaseIssuerHint) hintedProviderUnavailable = true;
      }
    }

    if (provider === 'supabase' && supabaseConfig) {
      const outcome = await verifyWithSupabaseProvider(
        supabaseConfig.verifier,
        token,
        envelope,
        nowSec,
        options
      );
      if (outcome.kind === 'accepted') return outcome.result;
      if (outcome.kind === 'revoked') return reject('revoked_token');
      if (outcome.kind === 'expired') {
        if (isSupabaseIssuerHint) return reject('expired_token');
        sawExpired = true;
      } else if (outcome.kind === 'unavailable') {
        sawUnavailable = true;
        if (isSupabaseIssuerHint) hintedProviderUnavailable = true;
      }
    }
  }

  if (sawExpired) {
    return reject('expired_token');
  }

  if (hintedProviderUnavailable || sawUnavailable) {
    return reject('provider_unavailable');
  }

  return reject('invalid_token');
}
