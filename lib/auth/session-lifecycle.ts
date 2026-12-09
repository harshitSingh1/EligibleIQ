/**
 * EligibleIQ — Authoritative Client Authentication Session Coordinator
 *
 * Guarantees:
 * 1. One authoritative identity state (`firebase` | `supabase` | `guest`) with explicit
 *    `authReady` / `isRestoring` flags so guest UI never flickers during page refresh restoration.
 * 2. Monotonic generation (`epoch`) tracking discards stale asynchronous responses so outdated
 *    sessions can never overwrite newer identities or a completed sign-out.
 * 3. Single-flight deduplication prevents concurrent session restoration or refresh storms.
 * 4. Bounded anti-loop protection prevents infinite refresh loops after failed refresh attempts.
 * 5. Provider-specific refresh separation: Firebase sessions refresh via Firebase ID tokens;
 *    Supabase sessions refresh via `/api/v1/auth/session` without cross-provider confusion.
 * 6. Distinguishes definite authentication failures (`unauthenticated`) from temporary provider
 *    unavailability (`provider_unavailable`), preserving valid existing sessions during outages.
 * 7. Validates credential-free cross-tab sync events and deduplicates repeated signals.
 */

import type { User } from 'firebase/auth';
import type { AuthenticatedUserSummary } from '@/lib/auth/auth-types';
import {
  extractVerifiedFirebaseAdminRole,
  type VerifiedFirebaseAdminRole,
} from '@/lib/auth/canonical-identity';
import { FORBIDDEN_POSTMESSAGE_KEYS } from '@/lib/auth/oauth-popup-bridge';

export type ServerSessionLookupResult =
  | {
      status: 'authenticated';
      user: AuthenticatedUserSummary;
      code: string;
      expiresAtMs?: number | null;
      refreshed?: boolean;
    }
  | {
      status: 'unauthenticated';
      code: string;
    }
  | {
      status: 'provider_unavailable';
      code: string;
      retryable: true;
    };

export interface AuthSessionSnapshot {
  authReady: boolean;
  isRestoring: boolean;
  firebaseUser: User | null;
  supabaseSession: AuthenticatedUserSummary | null;
  verifiedFirebaseAdminRole: VerifiedFirebaseAdminRole;
  providerUnavailable: boolean;
  localAccessBlocked: boolean;
  lastStatusCode: string | null;
  generation: number;
}

export interface CrossTabAuthSignal {
  type: 'AUTH_SIGNED_IN' | 'AUTH_SIGNED_OUT' | 'AUTH_SESSION_REFRESHED';
  timestamp: number;
  tabId?: string;
}

export interface AuthSessionCoordinatorDeps {
  fetchSupabaseSession: () => Promise<ServerSessionLookupResult>;
  refreshSupabaseSession: () => Promise<ServerSessionLookupResult>;
  getCurrentFirebaseUser: () => User | null;
  resolveFirebaseAdminRole?: (user: User) => Promise<VerifiedFirebaseAdminRole>;
  now?: () => number;
  refreshCooldownMs?: number;
  maxConsecutiveRefreshFailures?: number;
  tabId?: string;
}

const DEFAULT_REFRESH_COOLDOWN_MS = 15_000;
const DEFAULT_MAX_CONSECUTIVE_REFRESH_FAILURES = 2;

function containsSensitiveSignalKeys(value: unknown, depth = 0): boolean {
  if (depth > 3 || !value || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => containsSensitiveSignalKeys(item, depth + 1));
  }
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_POSTMESSAGE_KEYS.has(key.toLowerCase())) {
      return true;
    }
    if (containsSensitiveSignalKeys(nested, depth + 1)) {
      return true;
    }
  }
  return false;
}

/**
 * Validates that a cross-tab BroadcastChannel/storage signal carries ONLY a safe event
 * notification (`type`, `timestamp`, optional `tabId`) and never tokens, cookies, or PII.
 */
export function parseSafeCrossTabAuthSignal(
  raw: unknown
): CrossTabAuthSignal | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  if (containsSensitiveSignalKeys(raw)) {
    return null;
  }
  const data = raw as Record<string, unknown>;
  if (
    data.type !== 'AUTH_SIGNED_IN' &&
    data.type !== 'AUTH_SIGNED_OUT' &&
    data.type !== 'AUTH_SESSION_REFRESHED'
  ) {
    return null;
  }
  if (typeof data.timestamp !== 'number' || !Number.isFinite(data.timestamp)) {
    return null;
  }
  const tabId =
    typeof data.tabId === 'string' && /^[a-zA-Z0-9_-]{4,64}$/.test(data.tabId)
      ? data.tabId
      : undefined;
  return {
    type: data.type,
    timestamp: data.timestamp,
    tabId,
  };
}

export class AuthSessionCoordinator {
  private deps: AuthSessionCoordinatorDeps;
  private snapshot: AuthSessionSnapshot;
  private listeners = new Set<(snap: AuthSessionSnapshot) => void>();
  private inFlightSupabaseRestore: Promise<ServerSessionLookupResult> | null = null;
  private inFlightSupabaseRefresh: Promise<ServerSessionLookupResult> | null = null;
  private inFlightFirebaseRefresh: Promise<boolean> | null = null;
  private consecutiveRefreshFailures = 0;
  private refreshBlockedUntilMs = 0;
  private lastProcessedSignalKey: string | null = null;
  private blockedFirebaseUid: string | null = null;
  private disposed = false;

  constructor(deps: AuthSessionCoordinatorDeps) {
    this.deps = deps;
    this.snapshot = {
      authReady: false,
      isRestoring: true,
      firebaseUser: null,
      supabaseSession: null,
      verifiedFirebaseAdminRole: 'none',
      providerUnavailable: false,
      localAccessBlocked: false,
      lastStatusCode: null,
      generation: 0,
    };
  }

  public getSnapshot(): AuthSessionSnapshot {
    return { ...this.snapshot };
  }

  public subscribe(listener: (snap: AuthSessionSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public dispose(): void {
    this.disposed = true;
    this.snapshot = {
      ...this.snapshot,
      generation: this.snapshot.generation + 1,
    };
    this.listeners.clear();
  }

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  private bumpGeneration(): number {
    const next = this.snapshot.generation + 1;
    this.snapshot = {
      ...this.snapshot,
      generation: next,
    };
    return next;
  }

  private isCurrent(gen: number): boolean {
    return !this.disposed && this.snapshot.generation === gen;
  }

  private commit(partial: Partial<AuthSessionSnapshot>): void {
    if (this.disposed) return;
    this.snapshot = {
      ...this.snapshot,
      ...partial,
    };
    const nextSnap = { ...this.snapshot };
    this.listeners.forEach((listener) => listener(nextSnap));
  }

  /**
   * Handles a Firebase `onIdTokenChanged` / `onAuthStateChanged` event authoritatively.
   * Holds `authReady=false` during initial restoration until either Firebase or Supabase
   * session state is resolved, preventing guest UI flicker on page reload.
   */
  public async handleFirebaseAuthEvent(
    currentUser: User | null
  ): Promise<AuthSessionSnapshot> {
    if (this.disposed) return this.getSnapshot();

    const gen = this.bumpGeneration();

    if (currentUser) {
      // If logout locked local access for this Firebase UID (e.g. failed remote sign-out),
      // block stale Firebase SDK state until remote sign-out completes or a different user signs in.
      if (this.snapshot.localAccessBlocked) {
        if (!this.blockedFirebaseUid || currentUser.uid === this.blockedFirebaseUid) {
          this.commit({
            authReady: true,
            isRestoring: false,
            firebaseUser: null,
            supabaseSession: null,
            verifiedFirebaseAdminRole: 'none',
            providerUnavailable: false,
            localAccessBlocked: true,
            lastStatusCode: 'AUTH_LOCAL_ACCESS_BLOCKED',
          });
          return this.getSnapshot();
        }
        // A genuinely different verified Firebase account signed in -> release old lock
        this.blockedFirebaseUid = null;
      }

      let adminRole: VerifiedFirebaseAdminRole = 'none';
      if (currentUser.emailVerified) {
        try {
          if (this.deps.resolveFirebaseAdminRole) {
            adminRole = await this.deps.resolveFirebaseAdminRole(currentUser);
          } else {
            const tokenResult = await currentUser.getIdTokenResult();
            adminRole = extractVerifiedFirebaseAdminRole(
              tokenResult.claims as Record<string, unknown>
            );
          }
        } catch {
          // Fail closed if authoritative role storage/verification fails
          adminRole = 'none';
        }
      }

      if (!this.isCurrent(gen)) {
        return this.getSnapshot();
      }

      this.consecutiveRefreshFailures = 0;
      this.refreshBlockedUntilMs = 0;
      this.commit({
        authReady: true,
        isRestoring: false,
        firebaseUser: currentUser,
        supabaseSession: null,
        verifiedFirebaseAdminRole: adminRole,
        providerUnavailable: false,
        localAccessBlocked: false,
        lastStatusCode: 'FIREBASE_SESSION_ACTIVE',
      });
      return this.getSnapshot();
    }

    // Never re-hydrate a lingering server session while local logout lock is active
    if (this.snapshot.localAccessBlocked) {
      this.commit({
        authReady: true,
        isRestoring: false,
        firebaseUser: null,
        supabaseSession: null,
        verifiedFirebaseAdminRole: 'none',
        providerUnavailable: false,
        localAccessBlocked: true,
        lastStatusCode: this.snapshot.lastStatusCode || 'AUTH_LOCAL_ACCESS_BLOCKED',
      });
      return this.getSnapshot();
    }

    // No Firebase user: preserve `authReady` as-is during initial restore so guest UI never flickers
    const hadValidSupabaseSession = Boolean(this.snapshot.supabaseSession);
    if (this.snapshot.firebaseUser) {
      // Transitioning away from a signed-out Firebase user
      this.commit({
        firebaseUser: null,
        verifiedFirebaseAdminRole: 'none',
        isRestoring: !this.snapshot.authReady,
      });
    }

    const result = await this.runSingleFlightSupabaseRestore();
    if (!this.isCurrent(gen)) {
      return this.getSnapshot();
    }

    // Double-check no Firebase user signed in concurrently
    if (this.deps.getCurrentFirebaseUser()) {
      return this.getSnapshot();
    }

    if (result.status === 'authenticated') {
      this.consecutiveRefreshFailures = 0;
      this.refreshBlockedUntilMs = 0;
      this.commit({
        authReady: true,
        isRestoring: false,
        firebaseUser: null,
        supabaseSession: result.user,
        verifiedFirebaseAdminRole: 'none',
        providerUnavailable: false,
        localAccessBlocked: false,
        lastStatusCode: result.code,
      });
      return this.getSnapshot();
    }

    if (result.status === 'provider_unavailable') {
      // Preserve an existing valid Supabase session during transient provider outages
      this.commit({
        authReady: true,
        isRestoring: false,
        firebaseUser: null,
        supabaseSession: hadValidSupabaseSession
          ? this.snapshot.supabaseSession
          : null,
        verifiedFirebaseAdminRole: 'none',
        providerUnavailable: true,
        localAccessBlocked: false,
        lastStatusCode: result.code,
      });
      return this.getSnapshot();
    }

    // Genuine unauthenticated / expired state
    this.commit({
      authReady: true,
      isRestoring: false,
      firebaseUser: null,
      supabaseSession: null,
      verifiedFirebaseAdminRole: 'none',
      providerUnavailable: false,
      localAccessBlocked: false,
      lastStatusCode: result.code,
    });
    return this.getSnapshot();
  }

  /**
   * Explicitly records a verified Supabase session (e.g. immediately after OTP verify or callback)
   * without allowing earlier in-flight checks to overwrite it.
   */
  public applyVerifiedSupabaseSession(
    user: AuthenticatedUserSummary | null
  ): AuthSessionSnapshot {
    if (this.disposed) return this.getSnapshot();
    const activeFb = this.deps.getCurrentFirebaseUser();
    const firebaseIsUnblocked =
      Boolean(activeFb) &&
      (!this.snapshot.localAccessBlocked ||
        (Boolean(this.blockedFirebaseUid) && activeFb?.uid !== this.blockedFirebaseUid));
    if (firebaseIsUnblocked) {
      return this.getSnapshot();
    }

    this.bumpGeneration();
    if (
      user &&
      user.authProvider === 'supabase' &&
      user.supabaseUserId &&
      user.emailVerified === true
    ) {
      this.blockedFirebaseUid = null;
      this.consecutiveRefreshFailures = 0;
      this.refreshBlockedUntilMs = 0;
      this.commit({
        authReady: true,
        isRestoring: false,
        firebaseUser: null,
        supabaseSession: user,
        verifiedFirebaseAdminRole: 'none',
        providerUnavailable: false,
        localAccessBlocked: false,
        lastStatusCode: 'SUPABASE_SESSION_ACTIVE',
      });
    } else if (user === null) {
      this.commit({
        authReady: true,
        isRestoring: false,
        supabaseSession: null,
        verifiedFirebaseAdminRole: 'none',
        providerUnavailable: false,
        lastStatusCode: 'AUTH_SIGNED_OUT',
      });
    }
    return this.getSnapshot();
  }

  /**
   * Performs provider-specific token refresh with single-flight deduplication and
   * anti-loop backoff protection.
   */
  public async refreshActiveSession(options?: {
    force?: boolean;
  }): Promise<{
    refreshed: boolean;
    provider: 'firebase' | 'supabase' | 'guest';
    code: string;
  }> {
    if (this.disposed) {
      return { refreshed: false, provider: 'guest', code: 'COORDINATOR_DISPOSED' };
    }
    if (this.snapshot.localAccessBlocked) {
      return { refreshed: false, provider: 'guest', code: 'AUTH_LOCAL_ACCESS_BLOCKED' };
    }

    const activeFirebase = this.deps.getCurrentFirebaseUser() ?? this.snapshot.firebaseUser;
    if (activeFirebase) {
      if (this.inFlightFirebaseRefresh) {
        const ok = await this.inFlightFirebaseRefresh;
        return {
          refreshed: ok,
          provider: 'firebase',
          code: ok ? 'FIREBASE_TOKEN_REFRESHED' : 'FIREBASE_TOKEN_REFRESH_FAILED',
        };
      }

      const gen = this.snapshot.generation;
      this.inFlightFirebaseRefresh = (async () => {
        try {
          const token = await activeFirebase.getIdToken(Boolean(options?.force));
          if (!token || !this.isCurrent(gen)) return false;
          let adminRole: VerifiedFirebaseAdminRole = 'none';
          if (activeFirebase.emailVerified) {
            try {
              if (this.deps.resolveFirebaseAdminRole) {
                adminRole = await this.deps.resolveFirebaseAdminRole(activeFirebase);
              } else {
                const tokenResult = await activeFirebase.getIdTokenResult(false);
                adminRole = extractVerifiedFirebaseAdminRole(
                  tokenResult.claims as Record<string, unknown>
                );
              }
            } catch {
              adminRole = 'none';
            }
          }
          if (!this.isCurrent(gen)) return false;
          this.commit({
            verifiedFirebaseAdminRole: adminRole,
            providerUnavailable: false,
            lastStatusCode: 'FIREBASE_TOKEN_REFRESHED',
          });
          return true;
        } catch {
          return false;
        } finally {
          this.inFlightFirebaseRefresh = null;
        }
      })();

      const ok = await this.inFlightFirebaseRefresh;
      return {
        refreshed: ok,
        provider: 'firebase',
        code: ok ? 'FIREBASE_TOKEN_REFRESHED' : 'FIREBASE_TOKEN_REFRESH_FAILED',
      };
    }

    // Supabase session refresh path
    const nowMs = this.now();
    const maxFailures =
      this.deps.maxConsecutiveRefreshFailures ??
      DEFAULT_MAX_CONSECUTIVE_REFRESH_FAILURES;
    const cooldownMs = this.deps.refreshCooldownMs ?? DEFAULT_REFRESH_COOLDOWN_MS;

    if (
      !options?.force &&
      (nowMs < this.refreshBlockedUntilMs ||
        this.consecutiveRefreshFailures >= maxFailures)
    ) {
      return {
        refreshed: false,
        provider: 'supabase',
        code: 'AUTH_REFRESH_COOLDOWN_ACTIVE',
      };
    }

    const gen = this.snapshot.generation;
    const result = await this.runSingleFlightSupabaseRefresh();

    if (!this.isCurrent(gen) || this.deps.getCurrentFirebaseUser()) {
      return {
        refreshed: false,
        provider: 'supabase',
        code: 'AUTH_STALE_REFRESH_DISCARDED',
      };
    }

    if (result.status === 'authenticated') {
      this.consecutiveRefreshFailures = 0;
      this.refreshBlockedUntilMs = 0;
      this.commit({
        authReady: true,
        isRestoring: false,
        firebaseUser: null,
        supabaseSession: result.user,
        verifiedFirebaseAdminRole: 'none',
        providerUnavailable: false,
        lastStatusCode: result.code,
      });
      return {
        refreshed: true,
        provider: 'supabase',
        code: result.code,
      };
    }

    this.consecutiveRefreshFailures += 1;
    this.refreshBlockedUntilMs = this.now() + cooldownMs;

    if (result.status === 'provider_unavailable') {
      // Preserve existing valid session during transient provider outage
      this.commit({
        providerUnavailable: true,
        lastStatusCode: result.code,
      });
      return {
        refreshed: false,
        provider: 'supabase',
        code: result.code,
      };
    }

    // Genuine expired/revoked refresh token -> clear stale session
    this.commit({
      authReady: true,
      isRestoring: false,
      firebaseUser: null,
      supabaseSession: null,
      verifiedFirebaseAdminRole: 'none',
      providerUnavailable: false,
      lastStatusCode: result.code,
    });
    return {
      refreshed: false,
      provider: 'supabase',
      code: result.code,
    };
  }

  /**
   * Handles a deduplicated cross-tab auth signal (from BroadcastChannel or storage event).
   * Always re-verifies with the server rather than trusting any cross-tab payload.
   */
  public async handleCrossTabSignal(
    rawSignal: unknown
  ): Promise<AuthSessionSnapshot> {
    if (this.disposed) return this.getSnapshot();

    const signal = parseSafeCrossTabAuthSignal(rawSignal);
    if (!signal) {
      return this.getSnapshot();
    }

    // Ignore events originated by this same tab
    if (this.deps.tabId && signal.tabId && signal.tabId === this.deps.tabId) {
      return this.getSnapshot();
    }

    // Deduplicate identical signals arriving via both BroadcastChannel and localStorage
    const dedupeKey = `${signal.type}:${signal.timestamp}:${signal.tabId ?? ''}`;
    if (this.lastProcessedSignalKey === dedupeKey) {
      return this.getSnapshot();
    }
    this.lastProcessedSignalKey = dedupeKey;

    if (signal.type === 'AUTH_SIGNED_OUT') {
      // Immediately terminate local private access across tabs even if Firebase SDK events lag or remote fails
      this.bumpGeneration();
      this.consecutiveRefreshFailures = 0;
      this.refreshBlockedUntilMs = 0;
      const priorFbUid =
        this.deps.getCurrentFirebaseUser()?.uid ?? this.snapshot.firebaseUser?.uid ?? null;
      this.blockedFirebaseUid = priorFbUid;
      this.commit({
        authReady: true,
        isRestoring: false,
        firebaseUser: null,
        supabaseSession: null,
        verifiedFirebaseAdminRole: 'none',
        providerUnavailable: false,
        localAccessBlocked: Boolean(priorFbUid),
        lastStatusCode: 'AUTH_CROSS_TAB_SIGNED_OUT',
      });
      return this.getSnapshot();
    }

    // Never allow a background refresh signal to unlock a locally blocked failed logout
    if (this.snapshot.localAccessBlocked && signal.type === 'AUTH_SESSION_REFRESHED') {
      return this.getSnapshot();
    }

    // AUTH_SIGNED_IN or AUTH_SESSION_REFRESHED -> re-verify server session if Firebase isn't active
    const currentFb = this.deps.getCurrentFirebaseUser();
    const hasUnblockedFirebaseUser =
      Boolean(currentFb) &&
      (!this.snapshot.localAccessBlocked ||
        (Boolean(this.blockedFirebaseUid) && currentFb?.uid !== this.blockedFirebaseUid));
    if (hasUnblockedFirebaseUser) {
      return this.getSnapshot();
    }

    if (signal.type === 'AUTH_SIGNED_IN') {
      this.blockedFirebaseUid = null;
    }

    const gen = this.bumpGeneration();
    const hadValidSession = Boolean(this.snapshot.supabaseSession);
    const result = await this.runSingleFlightSupabaseRestore();
    if (!this.isCurrent(gen)) {
      return this.getSnapshot();
    }
    const latestFb = this.deps.getCurrentFirebaseUser();
    if (latestFb && latestFb.uid !== this.blockedFirebaseUid) {
      return this.getSnapshot();
    }

    if (result.status === 'authenticated') {
      this.consecutiveRefreshFailures = 0;
      this.refreshBlockedUntilMs = 0;
      this.blockedFirebaseUid = null;
      this.commit({
        authReady: true,
        isRestoring: false,
        firebaseUser: null,
        supabaseSession: result.user,
        verifiedFirebaseAdminRole: 'none',
        providerUnavailable: false,
        localAccessBlocked: false,
        lastStatusCode: result.code,
      });
    } else if (result.status === 'provider_unavailable') {
      this.commit({
        providerUnavailable: true,
        supabaseSession: hadValidSession ? this.snapshot.supabaseSession : null,
        lastStatusCode: result.code,
      });
    } else {
      this.commit({
        authReady: true,
        isRestoring: false,
        supabaseSession: null,
        verifiedFirebaseAdminRole: 'none',
        providerUnavailable: false,
        localAccessBlocked: false,
        lastStatusCode: result.code,
      });
    }
    return this.getSnapshot();
  }

  /**
   * Immediately blocks local private access and invalidates in-flight operations when logout starts.
   * Prevents Firebase SDK or server session restoration from reinstating the signed-out account
   * while remote sign-out is running or if remote sign-out fails.
   */
  public beginLogout(blockedUid?: string | null): AuthSessionSnapshot {
    if (this.disposed) return this.getSnapshot();
    this.bumpGeneration();
    this.consecutiveRefreshFailures = 0;
    this.refreshBlockedUntilMs = 0;
    this.blockedFirebaseUid =
      blockedUid !== undefined
        ? blockedUid
        : (this.snapshot.firebaseUser?.uid ??
          this.deps.getCurrentFirebaseUser()?.uid ??
          null);
    this.commit({
      authReady: true,
      isRestoring: false,
      firebaseUser: null,
      supabaseSession: null,
      verifiedFirebaseAdminRole: 'none',
      providerUnavailable: false,
      localAccessBlocked: true,
      lastStatusCode: 'AUTH_LOGOUT_IN_PROGRESS',
    });
    return this.getSnapshot();
  }

  /**
   * Keeps local private access blocked if remote session termination failed.
   */
  public markLogoutFailed(code = 'AUTH_LOGOUT_REMOTE_FAILED'): AuthSessionSnapshot {
    if (this.disposed) return this.getSnapshot();
    this.bumpGeneration();
    if (!this.blockedFirebaseUid) {
      this.blockedFirebaseUid = this.deps.getCurrentFirebaseUser()?.uid ?? null;
    }
    this.commit({
      authReady: true,
      isRestoring: false,
      firebaseUser: null,
      supabaseSession: null,
      verifiedFirebaseAdminRole: 'none',
      providerUnavailable: false,
      localAccessBlocked: true,
      lastStatusCode: code,
    });
    return this.getSnapshot();
  }

  /**
   * Releases a local logout block when an explicit new interactive sign-in begins or completes.
   */
  public clearLogoutLock(): void {
    if (this.disposed) return;
    this.blockedFirebaseUid = null;
    if (this.snapshot.localAccessBlocked) {
      this.snapshot = {
        ...this.snapshot,
        localAccessBlocked: false,
      };
    }
  }

  /**
   * Invalidates any in-flight restore/refresh operations after clean sign-out completes.
   */
  public markSignedOut(): AuthSessionSnapshot {
    if (this.disposed) return this.getSnapshot();
    this.bumpGeneration();
    this.consecutiveRefreshFailures = 0;
    this.refreshBlockedUntilMs = 0;
    this.blockedFirebaseUid = null;
    this.commit({
      authReady: true,
      isRestoring: false,
      firebaseUser: null,
      supabaseSession: null,
      verifiedFirebaseAdminRole: 'none',
      providerUnavailable: false,
      localAccessBlocked: false,
      lastStatusCode: 'AUTH_SIGNED_OUT',
    });
    return this.getSnapshot();
  }

  private runSingleFlightSupabaseRestore(): Promise<ServerSessionLookupResult> {
    if (this.inFlightSupabaseRestore) {
      return this.inFlightSupabaseRestore;
    }
    this.inFlightSupabaseRestore = this.deps
      .fetchSupabaseSession()
      .catch((): ServerSessionLookupResult => ({
        status: 'provider_unavailable',
        code: 'AUTH_SESSION_NETWORK_ERROR',
        retryable: true,
      }))
      .finally(() => {
        this.inFlightSupabaseRestore = null;
      });
    return this.inFlightSupabaseRestore;
  }

  private runSingleFlightSupabaseRefresh(): Promise<ServerSessionLookupResult> {
    if (this.inFlightSupabaseRefresh) {
      return this.inFlightSupabaseRefresh;
    }
    this.inFlightSupabaseRefresh = this.deps
      .refreshSupabaseSession()
      .catch((): ServerSessionLookupResult => ({
        status: 'provider_unavailable',
        code: 'AUTH_REFRESH_NETWORK_ERROR',
        retryable: true,
      }))
      .finally(() => {
        this.inFlightSupabaseRefresh = null;
      });
    return this.inFlightSupabaseRefresh;
  }
}
