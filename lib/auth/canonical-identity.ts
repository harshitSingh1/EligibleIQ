import type {
  AuthenticatedUserSummary,
  CanonicalAppIdentity,
} from '@/lib/auth/auth-types';

export type VerifiedFirebaseAdminRole =
  | 'super_admin'
  | 'admin'
  | 'moderator'
  | 'content_reviewer'
  | 'viewer'
  | 'none';

const ALLOWED_FIREBASE_ADMIN_ROLES = new Set<
  Exclude<VerifiedFirebaseAdminRole, 'none'>
>(['super_admin', 'admin', 'moderator', 'content_reviewer', 'viewer']);

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const CROSS_PROVIDER_BRIDGE_UNAVAILABLE_MESSAGE =
  'This action requires a verified Firebase session. Email OTP sessions are verified on the server, but a cross-provider Firebase custom-token bridge is not configured yet—please sign in with Google to use direct Firestore submission or cloud sync.';

export interface MinimalGenuineFirebaseUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  phoneNumber: string | null;
  emailVerified: boolean;
  providerData?: Array<{ providerId?: string | null } | null>;
}

/**
 * Extracts a verified administrative role ONLY from cryptographically verified
 * Firebase ID token custom claims (`user.getIdTokenResult().claims`).
 * Never inspects hardcoded emails, localStorage, or client-editable summaries.
 */
export function extractVerifiedFirebaseAdminRole(
  claims: Record<string, unknown> | null | undefined
): VerifiedFirebaseAdminRole {
  if (!claims || typeof claims !== 'object') {
    return 'none';
  }

  const rawRole =
    typeof claims.adminRole === 'string'
      ? claims.adminRole.trim().toLowerCase()
      : typeof claims.role === 'string'
        ? claims.role.trim().toLowerCase()
        : '';

  if (
    ALLOWED_FIREBASE_ADMIN_ROLES.has(
      rawRole as Exclude<VerifiedFirebaseAdminRole, 'none'>
    )
  ) {
    return rawRole as Exclude<VerifiedFirebaseAdminRole, 'none'>;
  }

  if (claims.superAdmin === true) {
    return 'super_admin';
  }
  if (claims.admin === true) {
    return 'moderator';
  }

  return 'none';
}

export function buildGuestIdentity(): CanonicalAppIdentity {
  return {
    kind: 'guest',
    authenticated: false,
    canonicalUid: null,
    firebaseAuthUid: null,
    supabaseUserId: null,
    email: null,
    displayName: null,
    phoneNumber: null,
    emailVerified: false,
    providerIds: [],
    capabilities: {
      hasFirebaseAuth: false,
      hasSupabaseSession: false,
      canAccessFirestoreDirectly: false,
      canPerformAdminFirestoreActions: false,
    },
    bridgeStatus: 'not_applicable',
  };
}

/**
 * Builds the canonical identity from a genuine Firebase Client SDK `User`.
 */
export function buildFirebaseIdentity(
  firebaseUser: MinimalGenuineFirebaseUser,
  options?: {
    verifiedFirebaseAdminRole?: VerifiedFirebaseAdminRole;
  }
): CanonicalAppIdentity {
  const uid = firebaseUser.uid?.trim();
  if (!uid) {
    return buildGuestIdentity();
  }

  const emailVerified = Boolean(firebaseUser.emailVerified);
  const adminRole =
    emailVerified && options?.verifiedFirebaseAdminRole
      ? options.verifiedFirebaseAdminRole
      : 'none';

  const providerIds = (firebaseUser.providerData || [])
    .map((p) => p?.providerId)
    .filter((id): id is string => Boolean(id));

  return {
    kind: 'firebase',
    authenticated: true,
    canonicalUid: uid,
    firebaseAuthUid: uid,
    supabaseUserId: null,
    email: firebaseUser.email || null,
    displayName: firebaseUser.displayName || null,
    phoneNumber: firebaseUser.phoneNumber || null,
    emailVerified,
    providerIds,
    capabilities: {
      hasFirebaseAuth: true,
      hasSupabaseSession: false,
      canAccessFirestoreDirectly: emailVerified,
      canPerformAdminFirestoreActions: emailVerified && adminRole !== 'none',
    },
    bridgeStatus: 'firebase_native',
  };
}

/**
 * Builds the canonical identity from a server-verified Supabase session summary.
 * A Supabase session NEVER proves Firebase Auth, NEVER sets `firebaseAuthUid`,
 * and NEVER grants direct Firestore access or client admin privileges.
 */
export function buildSupabaseSessionIdentity(
  sessionSummary: AuthenticatedUserSummary | null | undefined
): CanonicalAppIdentity {
  if (!sessionSummary) {
    return buildGuestIdentity();
  }

  const canonicalUid = sessionSummary.uid?.trim() || '';
  const supabaseUserId = sessionSummary.supabaseUserId?.trim() || '';

  // Require valid canonical UID, valid Supabase UUID, and verified email from server
  if (
    !canonicalUid ||
    !supabaseUserId ||
    !UUID_REGEX.test(supabaseUserId) ||
    sessionSummary.emailVerified !== true
  ) {
    return buildGuestIdentity();
  }

  // Prevent provider identifier confusion: a Supabase UUID must not masquerade as a native Firebase UID
  // without server-side bridging (either `supa_<hex>` or an explicitly bridged legacy UID).
  return {
    kind: 'supabase',
    authenticated: true,
    canonicalUid,
    firebaseAuthUid: null,
    supabaseUserId,
    email: sessionSummary.email || null,
    displayName: sessionSummary.displayName || null,
    phoneNumber: null,
    emailVerified: true,
    providerIds:
      sessionSummary.providerIds && sessionSummary.providerIds.length > 0
        ? [...sessionSummary.providerIds]
        : ['email_otp'],
    capabilities: {
      hasFirebaseAuth: false,
      hasSupabaseSession: true,
      canAccessFirestoreDirectly: false,
      canPerformAdminFirestoreActions: false,
    },
    bridgeStatus: 'supabase_session_no_firebase_bridge',
  };
}

/**
 * Resolves the single canonical application identity from active auth sources.
 * Genuine Firebase Auth takes precedence when present; otherwise a server-verified
 * Supabase session; otherwise guest.
 */
export function resolveCanonicalIdentity(params: {
  firebaseUser: MinimalGenuineFirebaseUser | null;
  supabaseSession: AuthenticatedUserSummary | null;
  verifiedFirebaseAdminRole?: VerifiedFirebaseAdminRole;
}): CanonicalAppIdentity {
  if (params.firebaseUser && params.firebaseUser.uid) {
    return buildFirebaseIdentity(params.firebaseUser, {
      verifiedFirebaseAdminRole: params.verifiedFirebaseAdminRole ?? 'none',
    });
  }

  if (params.supabaseSession) {
    return buildSupabaseSessionIdentity(params.supabaseSession);
  }

  return buildGuestIdentity();
}

/**
 * Converts a canonical identity into a strictly non-authoritative UI summary.
 */
export function toUiUserSummary(
  identity: CanonicalAppIdentity
): AuthenticatedUserSummary | null {
  if (!identity.authenticated || !identity.canonicalUid || identity.kind === 'guest') {
    return null;
  }

  return {
    uid: identity.canonicalUid,
    supabaseUserId: identity.supabaseUserId,
    email: identity.email,
    displayName: identity.displayName,
    phoneNumber: identity.phoneNumber,
    emailVerified: identity.emailVerified,
    providerIds: [...identity.providerIds],
    authProvider: identity.kind,
    hasFirebaseAuth: identity.capabilities.hasFirebaseAuth,
    hasSupabaseSession: identity.capabilities.hasSupabaseSession,
    canAccessFirestoreDirectly: identity.capabilities.canAccessFirestoreDirectly,
  };
}

/**
 * Guard for direct client-side Firestore reads/writes requiring a genuine verified Firebase Auth session.
 */
export function canPerformDirectFirestoreWrite(
  identity: CanonicalAppIdentity,
  liveFirebaseCurrentUserUid: string | null | undefined
): boolean {
  return Boolean(
    identity.kind === 'firebase' &&
      identity.authenticated &&
      identity.emailVerified &&
      identity.capabilities.hasFirebaseAuth &&
      identity.capabilities.canAccessFirestoreDirectly &&
      identity.firebaseAuthUid &&
      liveFirebaseCurrentUserUid &&
      identity.firebaseAuthUid === liveFirebaseCurrentUserUid
  );
}

/**
 * Guard for direct client-side administrative Firestore operations.
 * Requires a genuine verified Firebase Auth session AND verified Firebase token admin claims.
 */
export function canPerformAdminFirestoreWrite(
  identity: CanonicalAppIdentity,
  liveFirebaseCurrentUserUid: string | null | undefined
): boolean {
  return Boolean(
    canPerformDirectFirestoreWrite(identity, liveFirebaseCurrentUserUid) &&
      identity.capabilities.canPerformAdminFirestoreActions
  );
}
