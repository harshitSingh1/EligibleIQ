'use client';

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useMemo,
  useRef,
} from 'react';
import { User, onIdTokenChanged } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  onSnapshot,
  query,
  where,
  serverTimestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  resolvedFirebaseClientConfig,
  OperationType,
  handleFirestoreError,
  testFirestoreConnection,
  sanitizeString,
  sanitizeId,
  sanitizeStringArray,
} from '@/lib/firebase';
import { readCatalogueRecord, isLivePublicRecord, publicCatalogueRecord } from '@/lib/catalogue/records';
import firebaseConfig from '@/firebase-applet-config.json';
import {
  OpportunityRecord,
  StudentProfile,
  TrackedApplication,
  IssueReportRecord,
  ApplicationStage,
  ReportReason,
  DEFAULT_STUDENT_PROFILE,
} from '@/lib/opportunities-data';
import {
  AuthenticatedUserSummary,
  AuthMethodTab,
  AuthReturnContext,
  AuthViewMode,
  CanonicalAppIdentity,
  GuestMigrationReport,
  ProviderConfigurationRequirement,
} from '@/lib/auth/auth-types';
import {
  canPerformAdminFirestoreWrite,
  canPerformDirectFirestoreWrite,
  CROSS_PROVIDER_BRIDGE_UNAVAILABLE_MESSAGE,
  resolveCanonicalIdentity,
  toUiUserSummary,
  VerifiedFirebaseAdminRole,
} from '@/lib/auth/canonical-identity';
import { inspectProviderCapabilities } from '@/lib/auth/auth-validation';
import { AuthFlowController } from '@/lib/auth/auth-state-machine';
import {
  AUTH_SYNC_CHANNEL_NAME,
  AUTH_SYNC_TAB_ID,
  fetchSupabaseServerSessionDetailed,
  firebaseAuthAdapter,
  invalidatePendingAuthNetworkRequests,
  refreshSupabaseServerSession,
  toAuthenticatedUserSummary,
} from '@/lib/auth/firebase-auth-adapter';
import { AuthSessionCoordinator } from '@/lib/auth/session-lifecycle';
import {
  evictDeletedApplicationFromLocalCaches,
  executeGuestToAccountMigration,
  GuestMigrationPersistConfirmation,
  GuestSavedCollection,
  GuestUserPreferences,
  isolateAccountCachesOnLogout,
  loadGuestApplicationsFromStorage,
  loadGuestDomainsForMigration,
  loadGuestProfileFromStorage,
  MigrationPartialFailureError,
  NotificationReadStateEntry,
  saveGuestApplicationsToStorage,
  saveGuestProfileToStorage,
} from '@/lib/auth/guest-migration';
import { studentApiRequest } from '@/lib/auth/student-api-client';
import type { PersonalReminder } from '@/lib/tracker/tracker-calendar-engine';
import type { ScheduledOpportunityReminder } from '@/lib/tracker/deadline-notification-engine';

export interface DeletedApplicationTombstone {
  opportunityId: string;
  deletedAtMs: number;
}

export interface StudentWorkspaceState {
  personalReminders: PersonalReminder[];
  scheduledReminders: ScheduledOpportunityReminder[];
  savedCollections: GuestSavedCollection[];
  notificationReadState: Record<string, NotificationReadStateEntry>;
  updatedAt?: string;
}

export interface StudentSyncStatus {
  syncedUid: string | null;
  syncing: boolean;
  error: string | null;
}

const EMPTY_WORKSPACE_STATE: StudentWorkspaceState = {
  personalReminders: [],
  scheduledReminders: [],
  savedCollections: [],
  notificationReadState: {},
};

function parseMigrationTimestampMs(...candidates: Array<string | number | null | undefined>): number {
  for (const c of candidates) {
    if (typeof c === 'number' && Number.isFinite(c) && c > 0) return c;
    if (typeof c === 'string' && c.trim()) {
      const parsed = Date.parse(c.trim());
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  return 0;
}

export interface OpenAuthModalOptions {
  mode?: AuthViewMode;
  method?: AuthMethodTab;
  context?: AuthReturnContext;
}

export { OperationType, handleFirestoreError };

export const FirestorePaths = {
  opportunities: () => 'opportunities',
  userProfile: (uid: string) => `users/${uid}`,
  issueReports: () => 'issueReports',
};

interface FirebaseContextValue {
  /** Genuine Firebase Client SDK User ONLY. Never populated with synthetic/Supabase sessions. */
  user: User | null;
  /** Explicit alias for the genuine Firebase Client SDK User (null for guests and Supabase-only sessions). */
  firebaseUser: User | null;
  /** Single canonical application identity distinguishing guests, Firebase users, and Supabase sessions. */
  canonicalIdentity: CanonicalAppIdentity;
  db: typeof db;
  /** Non-authoritative UI summary for display/UX only. Never grants Firestore or admin privileges. */
  authenticatedUserSummary: AuthenticatedUserSummary | null;
  authReady: boolean;
  isAuthReady: boolean;
  /** True ONLY for genuine verified Firebase users with verified Firebase ID token admin claims. */
  isAdmin: boolean;
  authError: string | null;
  profile: StudentProfile;
  opportunities: OpportunityRecord[];
  applications: TrackedApplication[];
  workspace: StudentWorkspaceState;
  deletedAppTombstones: DeletedApplicationTombstone[];
  studentSyncStatus: StudentSyncStatus;
  reports: IssueReportRecord[];
  toastMessage: string | null;
  clearToast: () => void;
  showToast: (msg: string) => void;
  authController: AuthFlowController;
  providerCapabilities: Record<
    'google' | 'phone_otp' | 'email_password',
    ProviderConfigurationRequirement
  >;
  migrationReport: GuestMigrationReport | null;
  isProfileIncomplete: boolean;
  isAuthModalOpen: boolean;
  authModalOptions: OpenAuthModalOptions;
  openAuthModal: (options?: OpenAuthModalOptions) => void;
  closeAuthModal: () => void;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  saveProfile: (updates: Partial<StudentProfile>) => Promise<void>;
  saveOrUpdateApplication: (
    opp: OpportunityRecord,
    stage?: ApplicationStage,
    notes?: string,
    reminderDate?: string
  ) => Promise<void>;
  removeApplication: (applicationId: string) => Promise<void>;
  submitOpportunity: (
    input: {
      title: string;
      organization: string;
      category: OpportunityRecord['category'];
      classification: string;
      summary: string;
      location: string;
      workMode: OpportunityRecord['workMode'];
      compensation: string;
      compensationType: OpportunityRecord['compensationType'];
      deadline: string;
      deadlineType: OpportunityRecord['deadlineType'];
      eligibleStages: OpportunityRecord['eligibleStages'];
      eligibleDegrees: string[];
      eligibleBatches: number[];
      maxExperienceMonths: number;
      requiredSkills: string[];
      requiredExam: string;
      officialUrl: string;
      sourceType: OpportunityRecord['sourceType'];
      sourceName: string;
    },
    publishDirectly?: boolean
  ) => Promise<void>;
  moderateOpportunity: (
    oppId: string,
    newStatus: 'published' | 'pending_review' | 'expired'
  ) => Promise<void>;
  submitIssueReport: (
    opp: OpportunityRecord,
    reason: ReportReason,
    details: string
  ) => Promise<void>;
  resolveIssueReport: (
    reportId: string,
    status: 'resolved' | 'dismissed',
    resolutionNotes: string
  ) => Promise<void>;
  upsertOpportunityFromGovernance: (
    opp: OpportunityRecord,
    persistToFirestore?: boolean
  ) => Promise<void>;
  removeDemoOpportunitiesFromRadar: () => void;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  // Strictly separated auth sources: never synthesize a Firebase User from a Supabase session
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [supabaseSessionSummary, setSupabaseSessionSummary] =
    useState<AuthenticatedUserSummary | null>(null);
  const [verifiedFirebaseAdminRole, setVerifiedFirebaseAdminRole] =
    useState<VerifiedFirebaseAdminRole>('none');
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [profile, setProfile] = useState<StudentProfile>(DEFAULT_STUDENT_PROFILE);
  const [opportunities, setOpportunities] =
    useState<OpportunityRecord[]>([]);
  const [applications, setApplications] = useState<TrackedApplication[]>([]);
  const [workspace, setWorkspace] = useState<StudentWorkspaceState>(EMPTY_WORKSPACE_STATE);
  const [deletedAppTombstones, setDeletedAppTombstones] = useState<
    DeletedApplicationTombstone[]
  >([]);
  const [studentSyncStatus, setStudentSyncStatus] = useState<StudentSyncStatus>({
    syncedUid: null,
    syncing: false,
    error: null,
  });
  const [reports, setReports] = useState<IssueReportRecord[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [migrationReport, setMigrationReport] = useState<GuestMigrationReport | null>(
    null
  );
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalOptions, setAuthModalOptions] = useState<OpenAuthModalOptions>({});

  const [authController] = useState(
    () => new AuthFlowController(firebaseAuthAdapter)
  );
  const sessionCoordinatorRef = useRef<AuthSessionCoordinator | null>(null);
  const authEpochRef = useRef(0);
  const activePrivateUnsubscribersRef = useRef<Set<() => void>>(new Set());
  const previousIdentityRef = useRef<{
    uid: string | null;
    kind: CanonicalAppIdentity['kind'];
    hadPendingSync: boolean;
  }>({ uid: null, kind: 'guest', hadPendingSync: false });

  const teardownPrivateListeners = useCallback(() => {
    for (const unsub of activePrivateUnsubscribersRef.current) {
      try {
        unsub();
      } catch {
        // Ignore unsubscribe errors
      }
    }
    activePrivateUnsubscribersRef.current.clear();
  }, []);

  const providerCapabilities = useMemo(
    () => inspectProviderCapabilities({ ...firebaseConfig, ...resolvedFirebaseClientConfig }),
    []
  );

  const canonicalIdentity = useMemo(
    () =>
      resolveCanonicalIdentity({
        firebaseUser,
        supabaseSession: supabaseSessionSummary,
        verifiedFirebaseAdminRole,
      }),
    [firebaseUser, supabaseSessionSummary, verifiedFirebaseAdminRole]
  );

  const liveIdentityRef = useRef(canonicalIdentity);

  const authenticatedUserSummary = useMemo(
    () => toUiUserSummary(canonicalIdentity),
    [canonicalIdentity]
  );

  const isAdmin = canonicalIdentity.capabilities.canPerformAdminFirestoreActions;

  useEffect(() => {
    liveIdentityRef.current = canonicalIdentity;
    previousIdentityRef.current = {
      uid: canonicalIdentity.authenticated ? canonicalIdentity.canonicalUid : null,
      kind: canonicalIdentity.kind,
      hadPendingSync: Boolean(migrationReport?.pendingSync),
    };
  }, [canonicalIdentity, migrationReport]);

  const isProfileIncomplete = useMemo(() => {
    return (
      !profile.institution ||
      profile.institution.trim().length === 0 ||
      profile.skills.length === 0
    );
  }, [profile.institution, profile.skills.length]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  const clearToast = useCallback(() => {
    setToastMessage(null);
    setAuthError(null);
  }, []);

  const openAuthModal = useCallback((options: OpenAuthModalOptions = {}) => {
    setAuthModalOptions(options);
    setIsAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setIsAuthModalOpen(false);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), 4000);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  // 1. Test Firestore connection on initial boot + coordinate authoritative Firebase & Supabase SSR session lifecycle
  useEffect(() => {
    testFirestoreConnection();

    let isMounted = true;
    let lastSyncedIdentityKey: string | null = null;
    let guestStorageLoadedForEmptySession = false;

    const coordinator = new AuthSessionCoordinator({
      fetchSupabaseSession: fetchSupabaseServerSessionDetailed,
      refreshSupabaseSession: refreshSupabaseServerSession,
      getCurrentFirebaseUser: () => auth.currentUser,
      resolveFirebaseAdminRole: async (fbUser) => {
        try {
          const token = await fbUser.getIdToken(false);
          if (!token) return 'none';
          const res = await fetch('/api/v1/admin/roles?self=1', {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${token}`,
            },
            cache: 'no-store',
            credentials: 'same-origin',
          });
          if (!res.ok) {
            return 'none';
          }
          const payload = (await res.json()) as {
            success?: boolean;
            data?: {
              role?: string;
              storageAvailable?: boolean;
              failedClosed?: boolean;
            };
          };
          if (
            !payload?.success ||
            payload.data?.storageAvailable === false ||
            payload.data?.failedClosed === true
          ) {
            return 'none';
          }
          const role = payload.data?.role;
          if (
            role === 'super_admin' ||
            role === 'admin' ||
            role === 'moderator' ||
            role === 'viewer'
          ) {
            return role;
          }
          return 'none';
        } catch {
          return 'none';
        }
      },
      tabId: AUTH_SYNC_TAB_ID,
    });
    sessionCoordinatorRef.current = coordinator;

    const unsubscribeCoordinator = coordinator.subscribe((snap) => {
      if (!isMounted) return;

      const resolvedSummary = snap.firebaseUser
        ? toAuthenticatedUserSummary(snap.firebaseUser)
        : snap.supabaseSession;

      const nextAuthUid = resolvedSummary?.uid ?? null;
      const prevIdentity = previousIdentityRef.current;
      const isCrossTabSignOut = snap.lastStatusCode === 'AUTH_CROSS_TAB_SIGNED_OUT';
      const didSignOutOrSwitchAccount =
        isCrossTabSignOut ||
        (prevIdentity.uid !== null && prevIdentity.uid !== nextAuthUid);

      if (didSignOutOrSwitchAccount) {
        authEpochRef.current += 1;
        teardownPrivateListeners();
        invalidatePendingAuthNetworkRequests();
        isolateAccountCachesOnLogout(prevIdentity.uid, {
          preserveAnonymousGuestData: true,
          vaultPendingRecords:
            prevIdentity.hadPendingSync || prevIdentity.kind === 'supabase',
        });
        setMigrationReport(null);
        setWorkspace(EMPTY_WORKSPACE_STATE);
        setDeletedAppTombstones([]);
        setStudentSyncStatus({ syncedUid: null, syncing: false, error: null });
        setReports([]);
        setOpportunities((prev) => prev.filter(isLivePublicRecord).map(publicCatalogueRecord));
        guestStorageLoadedForEmptySession = false;
      }

      setFirebaseUser(snap.firebaseUser);
      setSupabaseSessionSummary(snap.supabaseSession);
      setVerifiedFirebaseAdminRole(snap.verifiedFirebaseAdminRole);
      setAuthReady(snap.authReady);

      const identityKey = resolvedSummary
        ? `${resolvedSummary.authProvider ?? 'firebase'}:${resolvedSummary.uid}:${resolvedSummary.emailVerified}`
        : snap.providerUnavailable
          ? 'provider_unavailable'
          : 'guest';

      if (snap.authReady && identityKey !== lastSyncedIdentityKey) {
        lastSyncedIdentityKey = identityKey;
        if (!snap.providerUnavailable || resolvedSummary) {
          authController.syncExternalAuthUser(resolvedSummary);
        }
      }

      if (
        snap.authReady &&
        !snap.firebaseUser &&
        !snap.supabaseSession &&
        !snap.providerUnavailable
      ) {
        if (!guestStorageLoadedForEmptySession) {
          guestStorageLoadedForEmptySession = true;
          setProfile(loadGuestProfileFromStorage());
          setApplications(loadGuestApplicationsFromStorage());
          setReports([]);
        }
      } else if (snap.firebaseUser || snap.supabaseSession) {
        guestStorageLoadedForEmptySession = false;
      }
    });

    const unsubscribeController = authController.subscribe((st) => {
      if (!isMounted) return;
      if (st.status === 'authenticated' && st.user && st.user.emailVerified === true) {
        coordinator.clearLogoutLock();
      }
      if (auth.currentUser) return;
      if (
        st.status === 'authenticated' &&
        st.user &&
        st.user.authProvider === 'supabase' &&
        st.user.supabaseUserId &&
        st.user.emailVerified === true
      ) {
        const currentSupa = coordinator.getSnapshot().supabaseSession;
        if (
          !currentSupa ||
          currentSupa.uid !== st.user.uid ||
          currentSupa.supabaseUserId !== st.user.supabaseUserId
        ) {
          coordinator.applyVerifiedSupabaseSession(st.user);
        }
      }
    });

    let syncChannel: BroadcastChannel | null = null;
    if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
      try {
        syncChannel = new BroadcastChannel(AUTH_SYNC_CHANNEL_NAME);
        syncChannel.onmessage = (event) => {
          if (!isMounted) return;
          void coordinator.handleCrossTabSignal(event.data);
        };
      } catch {
        // Ignore BroadcastChannel errors
      }
    }

    const handleStorageSync = (event: StorageEvent) => {
      if (!isMounted || event.key !== AUTH_SYNC_CHANNEL_NAME || !event.newValue) {
        return;
      }
      try {
        const parsed = JSON.parse(event.newValue) as unknown;
        void coordinator.handleCrossTabSignal(parsed);
      } catch {
        // Ignore malformed cross-tab storage payloads
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', handleStorageSync);
    }

    // Single authoritative Firebase listener covering sign-in, sign-out, and ID token refresh
    const unsubscribeAuth = onIdTokenChanged(auth, (currentUser) => {
      if (!isMounted) return;
      void coordinator.handleFirebaseAuthEvent(currentUser);
    });

    return () => {
      isMounted = false;
      unsubscribeAuth();
      unsubscribeController();
      unsubscribeCoordinator();
      teardownPrivateListeners();
      coordinator.dispose();
      if (sessionCoordinatorRef.current === coordinator) {
        sessionCoordinatorRef.current = null;
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', handleStorageSync);
      }
      if (syncChannel) {
        try {
          syncChannel.close();
        } catch {
          // Ignore close errors
        }
      }
    };
  }, [authController, teardownPrivateListeners]);

  // 2. Listen to public published opportunities (or all opportunities if verified Firebase Admin)
  useEffect(() => {
    if (!authReady) return;

    const canQueryAllAsAdmin = canPerformAdminFirestoreWrite(
      canonicalIdentity,
      auth.currentUser?.uid ?? null
    );
    if (!canQueryAllAsAdmin) {
      queueMicrotask(() => {
        setOpportunities((prev) => prev.filter(isLivePublicRecord).map(publicCatalogueRecord));
      });
    }

    const oppsQuery = canQueryAllAsAdmin
      ? query(collection(db, 'opportunities'))
      : query(collection(db, 'opportunities'), where('status', '==', 'published'));

    const unsubscribeOpps = onSnapshot(
      oppsQuery,
      (snapshot) => {
        const remote: OpportunityRecord[] = [];
        snapshot.forEach((docSnap) => {
          const record = readCatalogueRecord(docSnap.id, docSnap.data());
          if (record && (canQueryAllAsAdmin || isLivePublicRecord(record))) remote.push(canQueryAllAsAdmin ? record : publicCatalogueRecord(record));
        });
        setOpportunities((prev) => canQueryAllAsAdmin ? [...prev.filter(o => o.isDemoData), ...remote] : remote);
      },
      (error) => {
        setOpportunities([]);
        console.warn('Opportunity catalogue unavailable:', error.code);
        showToast('Unable to load opportunities. Please retry later.');
      }
    );

    return () => unsubscribeOpps();
  }, [authReady, canonicalIdentity, showToast]);

  // 3. Authoritative Student API Synchronization & Safe Guest-to-Account Migration (01B.04)
  useEffect(() => {
    if (!authReady || !canonicalIdentity.authenticated || !authenticatedUserSummary) {
      return;
    }

    const targetUid = canonicalIdentity.canonicalUid;
    if (!targetUid) return;
    const runEpoch = authEpochRef.current;
    const controller = new AbortController();
    let cancelled = false;

    const isStaleRun = () =>
      cancelled ||
      controller.signal.aborted ||
      authEpochRef.current !== runEpoch ||
      liveIdentityRef.current.canonicalUid !== targetUid;

    if (!canonicalIdentity.emailVerified) {
      const guestDomains = loadGuestDomainsForMigration(targetUid);
      void executeGuestToAccountMigration({
        authUser: authenticatedUserSummary,
        canonicalIdentity,
        syncBridgeAvailable: false,
        guestProfile: guestDomains.profile,
        guestApps: guestDomains.applications,
        guestCollections: guestDomains.collections,
        guestPersonalReminders: guestDomains.personalReminders,
        guestScheduledReminders: guestDomains.scheduledReminders,
        guestPreferences: guestDomains.preferences,
        accountProfile: null,
        accountApps: [],
        persistAccountData: async () => {
          throw new Error('Verified email required for cloud synchronization.');
        },
      }).then((res) => {
        if (isStaleRun()) return;
        setProfile(res.mergedProfile);
        setApplications(res.mergedApps);
        setWorkspace({
          personalReminders: res.mergedPersonalReminders,
          scheduledReminders: res.mergedScheduledReminders,
          savedCollections: res.mergedCollections,
          notificationReadState: res.mergedPreferences?.notificationReadState || {},
        });
        setMigrationReport(res.report);
        setStudentSyncStatus({
          syncedUid: targetUid,
          syncing: false,
          error: null,
        });
      });

      return () => {
        cancelled = true;
        controller.abort();
      };
    }

    const summary = authenticatedUserSummary;

    const runAuthoritativeSyncAndMigration = async () => {
      await Promise.resolve();
      if (isStaleRun()) return;
      setStudentSyncStatus({ syncedUid: null, syncing: true, error: null });
      try {
        const [accountRes, trackerRes] = await Promise.all([
          studentApiRequest<{
            identity: { uid: string; email: string | null };
            exists: boolean;
            profile: Partial<StudentProfile>;
            workspace?: StudentWorkspaceState;
          }>(
            canonicalIdentity,
            '/api/v1/users/me',
            'GET',
            undefined,
            controller.signal
          ),
          studentApiRequest<{
            uid: string;
            applications: TrackedApplication[];
            deletedOpportunityIds?: string[];
            deletedApplicationTombstones?: DeletedApplicationTombstone[];
          }>(
            canonicalIdentity,
            '/api/v1/users/me/applications',
            'GET',
            undefined,
            controller.signal
          ),
        ]);

        if (isStaleRun()) return;
        if (accountRes.identity.uid !== targetUid || trackerRes.uid !== targetUid) {
          throw new Error('Account ownership mismatch.');
        }

        const tombstones = trackerRes.deletedApplicationTombstones || [];
        for (const t of tombstones) {
          evictDeletedApplicationFromLocalCaches(targetUid, t.opportunityId);
        }

        const remoteWorkspace: StudentWorkspaceState = {
          personalReminders: accountRes.workspace?.personalReminders || [],
          scheduledReminders: accountRes.workspace?.scheduledReminders || [],
          savedCollections: accountRes.workspace?.savedCollections || [],
          notificationReadState: accountRes.workspace?.notificationReadState || {},
          updatedAt: accountRes.workspace?.updatedAt,
        };

        const accountProfileUpdatedAtMs = parseMigrationTimestampMs(
          accountRes.profile?.lastUpdatedAt
        );
        const existingAccountProfile: StudentProfile | null = accountRes.exists
          ? {
              ...DEFAULT_STUDENT_PROFILE,
              ...accountRes.profile,
              uid: targetUid,
              email: accountRes.identity.email || summary.email || '',
              displayName:
                typeof accountRes.profile?.displayName === 'string' &&
                accountRes.profile.displayName.trim()
                  ? accountRes.profile.displayName
                  : summary.displayName || 'Student',
            }
          : null;

        const existingAccountPrefs: GuestUserPreferences | null =
          accountRes.exists ||
          Object.keys(remoteWorkspace.notificationReadState).length > 0
            ? {
                ownerUid: targetUid,
                digestFrequency: accountRes.profile?.digestFrequency,
                quietHours: accountRes.profile?.quietHours,
                quietHoursEnabled: accountRes.profile?.quietHoursEnabled,
                quietHoursStart: accountRes.profile?.quietHoursStart,
                quietHoursEnd: accountRes.profile?.quietHoursEnd,
                browserAlertsState: accountRes.profile?.browserAlertsState,
                notificationCategories: accountRes.profile?.notificationCategories,
                dateFormat: accountRes.profile?.dateFormat,
                timeFormat: accountRes.profile?.timeFormat,
                timezone: accountRes.profile?.timezone,
                notificationReadState: remoteWorkspace.notificationReadState,
                updatedAt:
                  remoteWorkspace.updatedAt || accountRes.profile?.lastUpdatedAt,
              }
            : null;

        const guestDomains = loadGuestDomainsForMigration(targetUid);
        const serverReturnedApps = new Map<string, TrackedApplication>();

        const migrationOutcome = await executeGuestToAccountMigration({
          authUser: summary,
          canonicalIdentity,
          syncBridgeAvailable: true,
          guestProfile: guestDomains.profile,
          guestApps: guestDomains.applications,
          guestCollections: guestDomains.collections,
          guestPersonalReminders: guestDomains.personalReminders,
          guestScheduledReminders: guestDomains.scheduledReminders,
          guestPreferences: guestDomains.preferences,
          accountProfile: existingAccountProfile,
          accountApps: trackerRes.applications,
          accountDeletedAppTombstones: tombstones,
          accountCollections: remoteWorkspace.savedCollections,
          accountPersonalReminders: remoteWorkspace.personalReminders,
          accountScheduledReminders: remoteWorkspace.scheduledReminders,
          accountPreferences: existingAccountPrefs,
          accountProfileUpdatedAtMs: accountProfileUpdatedAtMs || null,
          persistAccountData: async ({
            mergedProfile,
            shouldWriteProfile,
            appsToUpsert,
            collectionsToUpsert = [],
            personalRemindersToUpsert = [],
            scheduledRemindersToUpsert = [],
            mergedPreferences,
            shouldWritePreferences,
          }): Promise<GuestMigrationPersistConfirmation> => {
            if (isStaleRun()) {
              throw new Error('Authentication session changed before persistence.');
            }

            const confirmation: GuestMigrationPersistConfirmation = {
              profilePersisted: !shouldWriteProfile,
              preferencesPersisted: !shouldWritePreferences,
              persistedApplicationIds: [],
              persistedCollectionIds: [],
              persistedPersonalReminderIds: [],
              persistedScheduledReminderKeys: [],
              partialErrors: [],
            };

            const needsProfilePatch =
              shouldWriteProfile ||
              shouldWritePreferences ||
              collectionsToUpsert.length > 0 ||
              personalRemindersToUpsert.length > 0 ||
              scheduledRemindersToUpsert.length > 0;

            if (needsProfilePatch) {
              const profilePatchPayload: Partial<StudentProfile> = {
                ...mergedProfile,
                ...(shouldWritePreferences && mergedPreferences
                  ? {
                      digestFrequency:
                        mergedPreferences.digestFrequency ??
                        mergedProfile.digestFrequency,
                      quietHours:
                        mergedPreferences.quietHours ?? mergedProfile.quietHours,
                      quietHoursEnabled: mergedPreferences.quietHoursEnabled,
                      quietHoursStart: mergedPreferences.quietHoursStart,
                      quietHoursEnd: mergedPreferences.quietHoursEnd,
                      browserAlertsState: mergedPreferences.browserAlertsState,
                      notificationCategories:
                        mergedPreferences.notificationCategories ??
                        mergedProfile.notificationCategories,
                      dateFormat: mergedPreferences.dateFormat,
                      timeFormat: mergedPreferences.timeFormat,
                      timezone: mergedPreferences.timezone,
                    }
                  : {}),
                onboardingCompleted: true,
              };
              const { uid: _dropUid, email: _dropEmail, ...sanitizedProfilePatch } =
                profilePatchPayload;
              void _dropUid;
              void _dropEmail;

              const workspacePatch: Record<string, unknown> = {};
              if (collectionsToUpsert.length > 0) {
                const byId = new Map<string, GuestSavedCollection>();
                for (const c of remoteWorkspace.savedCollections) {
                  byId.set(c.id, c);
                }
                for (const c of collectionsToUpsert) {
                  byId.set(c.id, c);
                }
                workspacePatch.savedCollections = Array.from(byId.values());
              }
              if (personalRemindersToUpsert.length > 0) {
                const byId = new Map<string, PersonalReminder>();
                for (const r of remoteWorkspace.personalReminders) {
                  byId.set(r.id, r);
                }
                for (const r of personalRemindersToUpsert) {
                  byId.set(r.id, r);
                }
                workspacePatch.personalReminders = Array.from(byId.values());
              }
              if (scheduledRemindersToUpsert.length > 0) {
                const byKey = new Map<string, ScheduledOpportunityReminder>();
                for (const r of remoteWorkspace.scheduledReminders) {
                  byKey.set(r.idempotencyKey, r);
                }
                for (const r of scheduledRemindersToUpsert) {
                  byKey.set(r.idempotencyKey, r);
                }
                workspacePatch.scheduledReminders = Array.from(byKey.values());
              }
              if (
                shouldWritePreferences &&
                mergedPreferences?.notificationReadState
              ) {
                workspacePatch.notificationReadState =
                  mergedPreferences.notificationReadState;
              }

              try {
                await studentApiRequest(
                  canonicalIdentity,
                  '/api/v1/users/me',
                  'PATCH',
                  {
                    ...(shouldWriteProfile || shouldWritePreferences
                      ? { profile: sanitizedProfilePatch }
                      : {}),
                    ...(Object.keys(workspacePatch).length > 0
                      ? { workspace: workspacePatch }
                      : {}),
                  },
                  controller.signal
                );
                confirmation.profilePersisted = true;
                confirmation.preferencesPersisted = true;
                confirmation.persistedCollectionIds = collectionsToUpsert.map(
                  (c) => c.id
                );
                confirmation.persistedPersonalReminderIds =
                  personalRemindersToUpsert.map((r) => r.id);
                confirmation.persistedScheduledReminderKeys =
                  scheduledRemindersToUpsert.map((r) => r.idempotencyKey);
              } catch (profileErr) {
                const msg =
                  profileErr instanceof Error
                    ? profileErr.message
                    : 'Profile cloud persistence failed.';
                confirmation.partialErrors?.push(msg);
                throw new MigrationPartialFailureError(msg, confirmation);
              }
            }

            for (const appItem of appsToUpsert) {
              if (isStaleRun()) {
                throw new MigrationPartialFailureError(
                  'Session changed during migration.',
                  confirmation
                );
              }
              try {
                const res = await studentApiRequest<{
                  application: TrackedApplication | null;
                  skippedDeleted?: boolean;
                }>(
                  canonicalIdentity,
                  '/api/v1/users/me/applications',
                  'POST',
                  {
                    ...appItem,
                    fromGuestMigration: true,
                    clientUpdatedAtMs:
                      parseMigrationTimestampMs(
                        appItem.updatedAt,
                        appItem.lastClientModifiedMs,
                        appItem.savedAt
                      ) || Date.now(),
                  },
                  controller.signal
                );
                if (res.application) {
                  serverReturnedApps.set(appItem.opportunityId, res.application);
                }
                if (res.application || res.skippedDeleted) {
                  confirmation.persistedApplicationIds?.push(
                    appItem.opportunityId
                  );
                }
              } catch (appErr) {
                const msg =
                  appErr instanceof Error
                    ? appErr.message
                    : `Failed to sync application ${appItem.opportunityId}.`;
                confirmation.partialErrors?.push(msg);
              }
            }

            return confirmation;
          },
        });

        if (isStaleRun()) return;

        const tombstoneOppIds = new Set(tombstones.map((t) => t.opportunityId));
        const finalApps = migrationOutcome.mergedApps
          .map((app) => serverReturnedApps.get(app.opportunityId) ?? app)
          .filter(
            (app) =>
              app.userId === targetUid &&
              (!tombstoneOppIds.has(app.opportunityId) ||
                serverReturnedApps.has(app.opportunityId))
          );

        setProfile(migrationOutcome.mergedProfile);
        setApplications(finalApps);
        setWorkspace({
          personalReminders: migrationOutcome.mergedPersonalReminders,
          scheduledReminders: migrationOutcome.mergedScheduledReminders,
          savedCollections: migrationOutcome.mergedCollections,
          notificationReadState:
            migrationOutcome.mergedPreferences?.notificationReadState ||
            remoteWorkspace.notificationReadState,
          updatedAt: remoteWorkspace.updatedAt,
        });
        setDeletedAppTombstones(tombstones);
        setMigrationReport(migrationOutcome.report);
        setStudentSyncStatus({
          syncedUid: targetUid,
          syncing: false,
          error: null,
        });
      } catch (err) {
        if (isStaleRun()) return;
        const msg =
          err instanceof Error
            ? err.message
            : 'Cloud data could not be loaded. Local changes are not confirmed synced.';
        setStudentSyncStatus({
          syncedUid: targetUid,
          syncing: false,
          error: msg,
        });
      }
    };

    void runAuthoritativeSyncAndMigration();

    // Reports listener stays attached only for verified Firebase users on Firestore `reports`
    if (
      canPerformDirectFirestoreWrite(
        canonicalIdentity,
        auth.currentUser?.uid ?? null
      ) &&
      firebaseUser
    ) {
      const canQueryAllReports = canPerformAdminFirestoreWrite(
        canonicalIdentity,
        auth.currentUser?.uid ?? null
      );
      const reportsQuery = canQueryAllReports
        ? query(collection(db, 'reports'))
        : query(
            collection(db, 'reports'),
            where('reporterId', '==', firebaseUser.uid)
          );

      const unsubscribeReports = onSnapshot(
        reportsQuery,
        (snapshot) => {
          if (isStaleRun()) return;
          const list: IssueReportRecord[] = [];
          snapshot.forEach((docSnap) => {
            const d = docSnap.data();
            list.push({
              id: docSnap.id,
              reporterId: d.reporterId,
              opportunityId: d.opportunityId,
              opportunityTitle: d.opportunityTitle,
              reason: d.reason,
              details: d.details,
              status: d.status,
              resolutionNotes: d.resolutionNotes,
            });
          });
          setReports(list);
        },
        (error) => {
          if (isStaleRun()) return;
          handleFirestoreError(error, OperationType.LIST, 'reports');
        }
      );

      const privateUnsubscribers = activePrivateUnsubscribersRef.current;
      privateUnsubscribers.add(unsubscribeReports);

      return () => {
        cancelled = true;
        controller.abort();
        privateUnsubscribers.delete(unsubscribeReports);
        unsubscribeReports();
      };
    }

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [authReady, firebaseUser, canonicalIdentity, authenticatedUserSummary]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    const result = await authController.signInWithGoogle();
    if (result) {
      sessionCoordinatorRef.current?.clearLogoutLock();
      showToast('Signed in with Google. Your Opportunity Passport is active.');
    } else {
      const st = authController.getState();
      if (st.error) {
        setAuthError(st.error.message);
      }
    }
  }, [authController, showToast]);

  const signOutUser = useCallback(async () => {
    const priorUid = canonicalIdentity.authenticated
      ? canonicalIdentity.canonicalUid
      : null;
    const priorFirebaseUid = firebaseUser?.uid ?? auth.currentUser?.uid ?? null;
    const shouldVaultPending =
      canonicalIdentity.kind === 'supabase' || Boolean(migrationReport?.pendingSync);

    // 1. Immediately invalidate pending requests, tear down private listeners,
    //    lock local access, and isolate account caches BEFORE awaiting remote termination.
    authEpochRef.current += 1;
    teardownPrivateListeners();
    invalidatePendingAuthNetworkRequests();
    sessionCoordinatorRef.current?.beginLogout(priorFirebaseUid);

    isolateAccountCachesOnLogout(priorUid, {
      preserveAnonymousGuestData: true,
      vaultPendingRecords: shouldVaultPending,
    });

    setSupabaseSessionSummary(null);
    setVerifiedFirebaseAdminRole('none');
    setMigrationReport(null);
    setWorkspace(EMPTY_WORKSPACE_STATE);
    setDeletedAppTombstones([]);
    setStudentSyncStatus({ syncedUid: null, syncing: false, error: null });
    setProfile(loadGuestProfileFromStorage());
    setApplications(loadGuestApplicationsFromStorage());
    setReports([]);
    setOpportunities((prev) => prev.filter(isLivePublicRecord).map(publicCatalogueRecord));

    // 2. Terminate remote provider & server sessions; never report full logout if remote fails
    const ok = await authController.signOut();
    if (ok) {
      sessionCoordinatorRef.current?.markSignedOut();
      setAuthError(null);
      showToast('Signed out. Browsing in public mode.');
    } else {
      const st = authController.getState();
      const errCode = st.error?.code || 'AUTH_LOGOUT_REMOTE_FAILED';
      const errMsg =
        st.error?.message ||
        'Local private access was blocked, but remote sign-out could not be confirmed. Please retry signing out.';
      sessionCoordinatorRef.current?.markLogoutFailed(errCode);
      setAuthError(errMsg);
      showToast(errMsg);
    }
  }, [
    authController,
    canonicalIdentity.authenticated,
    canonicalIdentity.canonicalUid,
    canonicalIdentity.kind,
    firebaseUser?.uid,
    migrationReport?.pendingSync,
    showToast,
    teardownPrivateListeners,
  ]);

  const saveProfile = useCallback(
    async (updates: Partial<StudentProfile>) => {
      const merged: StudentProfile = {
        ...profile,
        ...updates,
        displayName: sanitizeString(
          updates.displayName ?? profile.displayName,
          100,
          'Student'
        ),
        degree: sanitizeString(updates.degree ?? profile.degree, 60, 'B.Tech / B.E.'),
        branch: sanitizeString(
          updates.branch ?? profile.branch,
          80,
          'Computer Science'
        ),
        institution: sanitizeString(
          updates.institution ?? profile.institution,
          140,
          ''
        ),
        graduationYear: Math.min(
          2032,
          Math.max(2015, Number(updates.graduationYear ?? profile.graduationYear))
        ),
        experienceMonths: Math.min(
          120,
          Math.max(0, Number(updates.experienceMonths ?? profile.experienceMonths))
        ),
        skills: sanitizeStringArray(updates.skills ?? profile.skills, 20, 50),
        interests: sanitizeStringArray(
          updates.interests ?? profile.interests,
          15,
          50
        ) as StudentProfile['interests'],
        preferredLocations: sanitizeStringArray(
          updates.preferredLocations ?? profile.preferredLocations,
          10,
          50
        ),
        preferredWorkModes: sanitizeStringArray(
          updates.preferredWorkModes ?? profile.preferredWorkModes,
          5,
          20
        ) as StudentProfile['preferredWorkModes'],
        qualifiedExams: sanitizeStringArray(
          updates.qualifiedExams ?? profile.qualifiedExams,
          10,
          40
        ),
        followedPrograms: sanitizeStringArray(
          updates.followedPrograms ?? profile.followedPrograms,
          20,
          80
        ),
        hiddenOpportunityIds: sanitizeStringArray(
          updates.hiddenOpportunityIds ?? profile.hiddenOpportunityIds,
          50,
          128
        ),
        onboardingCompleted: true,
        lastUpdatedAt: new Date().toISOString(),
      };

      setProfile(merged);

      if (!canonicalIdentity.authenticated || !canonicalIdentity.emailVerified) {
        saveGuestProfileToStorage(merged, {
          ownerType:
            canonicalIdentity.authenticated && canonicalIdentity.canonicalUid
              ? 'authenticated_cache'
              : 'anonymous_guest',
          ownerUid: canonicalIdentity.canonicalUid,
        });
        showToast(
          canonicalIdentity.authenticated
            ? 'Opportunity Passport saved on this device. Verify your email to sync across devices.'
            : 'Opportunity Passport saved on this device (sign in to sync across devices).'
        );
        return;
      }

      const writeEpoch = authEpochRef.current;
      const targetUid = canonicalIdentity.canonicalUid;
      try {
        const { uid: _dropUid, email: _dropEmail, ...sanitizedPatch } = merged;
        void _dropUid;
        void _dropEmail;
        const res = await studentApiRequest<{ profile: Partial<StudentProfile> }>(
          canonicalIdentity,
          '/api/v1/users/me',
          'PATCH',
          { profile: sanitizedPatch }
        );
        if (
          authEpochRef.current !== writeEpoch ||
          liveIdentityRef.current.canonicalUid !== targetUid
        ) {
          return;
        }
        setProfile((prev) => ({
          ...prev,
          ...res.profile,
          uid: targetUid || prev.uid,
        }));
        showToast('Opportunity Passport synced to your account.');
      } catch {
        if (
          authEpochRef.current !== writeEpoch ||
          liveIdentityRef.current.canonicalUid !== targetUid
        ) {
          return;
        }
        saveGuestProfileToStorage(merged, {
          ownerType: 'authenticated_cache',
          ownerUid: targetUid,
        });
        showToast('Passport changes are local only. Cloud sync failed.');
      }
    },
    [profile, canonicalIdentity, showToast]
  );

  const saveOrUpdateApplication = useCallback(
    async (
      opp: OpportunityRecord,
      stage: ApplicationStage = 'Saved',
      notes?: string,
      reminderDate?: string
    ) => {
      const ownerUid = canonicalIdentity.canonicalUid || 'guest';
      const appId = sanitizeId(`${ownerUid}_${opp.id}`);
      const existingApp = applications.find((a) => a.opportunityId === opp.id);

      const cleanNotes = sanitizeString(
        notes !== undefined ? notes : existingApp?.notes ?? '',
        1000,
        ''
      );
      const cleanReminder = sanitizeString(
        reminderDate !== undefined
          ? reminderDate
          : existingApp?.reminderDate ??
              (opp.deadline !== 'Rolling' ? opp.deadline : '2026-11-15'),
        40,
        ''
      );

      const record: TrackedApplication = {
        id: appId,
        userId: ownerUid,
        opportunityId: opp.id,
        opportunityTitle: opp.title,
        organization: opp.organization,
        category: opp.category,
        deadline: opp.deadline,
        officialUrl: opp.officialUrl,
        stage,
        notes: cleanNotes,
        reminderDate: cleanReminder,
        isSavedBookmark: true,
        updatedAt: new Date().toISOString(),
      };

      if (!canonicalIdentity.authenticated || !canonicalIdentity.emailVerified) {
        setApplications((prev) => {
          const idx = prev.findIndex((item) => item.opportunityId === opp.id);
          const next =
            idx >= 0
              ? prev.map((item, i) => (i === idx ? record : item))
              : [record, ...prev];
          saveGuestApplicationsToStorage(next, {
            ownerType:
              canonicalIdentity.authenticated && canonicalIdentity.canonicalUid
                ? 'authenticated_cache'
                : 'anonymous_guest',
            ownerUid: canonicalIdentity.canonicalUid,
          });
          return next;
        });
        showToast(
          canonicalIdentity.authenticated
            ? `Saved "${opp.title}" under ${stage} on this device (verify email to sync across devices).`
            : `"${opp.title}" updated to ${stage} (sign in to sync across devices).`
        );
        return;
      }

      const writeEpoch = authEpochRef.current;
      try {
        const res = await studentApiRequest<{
          application: TrackedApplication | null;
        }>(canonicalIdentity, '/api/v1/users/me/applications', 'POST', {
          opportunityId: opp.id,
          stage,
          notes: cleanNotes,
          reminderDate: cleanReminder,
          savedAt: existingApp?.savedAt ?? new Date().toISOString(),
          isSavedBookmark: true,
          clientUpdatedAtMs: Date.now(),
        });
        if (
          authEpochRef.current !== writeEpoch ||
          liveIdentityRef.current.canonicalUid !== ownerUid
        ) {
          return;
        }
        if (res.application) {
          const savedApp = res.application;
          setApplications((prev) => [
            savedApp,
            ...prev.filter((a) => a.opportunityId !== savedApp.opportunityId),
          ]);
          setDeletedAppTombstones((prev) =>
            prev.filter((t) => t.opportunityId !== savedApp.opportunityId)
          );
        }
        showToast(`Saved "${opp.title}" under ${stage}.`);
      } catch {
        if (
          authEpochRef.current !== writeEpoch ||
          liveIdentityRef.current.canonicalUid !== ownerUid
        ) {
          return;
        }
        setApplications((prev) => {
          const idx = prev.findIndex((item) => item.opportunityId === opp.id);
          const next =
            idx >= 0
              ? prev.map((item, i) => (i === idx ? record : item))
              : [record, ...prev];
          saveGuestApplicationsToStorage(next, {
            ownerType: 'authenticated_cache',
            ownerUid,
          });
          return next;
        });
        showToast('Saved on this device only. Cloud sync failed.');
      }
    },
    [applications, canonicalIdentity, showToast]
  );

  const removeApplication = useCallback(
    async (applicationIdOrOppId: string) => {
      const targetUid = canonicalIdentity.canonicalUid;
      const matched = applications.find(
        (a) =>
          a.id === applicationIdOrOppId || a.opportunityId === applicationIdOrOppId
      );
      const oppId =
        matched?.opportunityId ??
        (targetUid && applicationIdOrOppId.startsWith(`${targetUid}_`)
          ? applicationIdOrOppId.slice(targetUid.length + 1)
          : applicationIdOrOppId);

      if (!canonicalIdentity.authenticated || !canonicalIdentity.emailVerified) {
        setApplications((prev) => {
          const next = prev.filter(
            (a) => a.id !== applicationIdOrOppId && a.opportunityId !== oppId
          );
          saveGuestApplicationsToStorage(next, {
            ownerType:
              canonicalIdentity.authenticated && targetUid
                ? 'authenticated_cache'
                : 'anonymous_guest',
            ownerUid: targetUid,
          });
          return next;
        });
        evictDeletedApplicationFromLocalCaches(targetUid, oppId);
        showToast('Removed from tracker.');
        return;
      }

      const writeEpoch = authEpochRef.current;
      try {
        const res = await studentApiRequest<{
          removed: boolean;
          tombstone?: DeletedApplicationTombstone;
        }>(
          canonicalIdentity,
          '/api/v1/users/me/applications?opportunityId=' +
            encodeURIComponent(oppId),
          'DELETE'
        );
        if (
          authEpochRef.current !== writeEpoch ||
          liveIdentityRef.current.canonicalUid !== targetUid
        ) {
          return;
        }
        setApplications((prev) =>
          prev.filter(
            (a) => a.id !== applicationIdOrOppId && a.opportunityId !== oppId
          )
        );
        if (res.tombstone) {
          const tombstone = res.tombstone;
          setDeletedAppTombstones((prev) => [
            tombstone,
            ...prev.filter((t) => t.opportunityId !== tombstone.opportunityId),
          ]);
        }
        evictDeletedApplicationFromLocalCaches(targetUid, oppId);
        showToast('Removed from your Application Tracker.');
      } catch {
        if (authEpochRef.current !== writeEpoch) return;
        showToast('Cloud removal failed. Your application has been retained.');
      }
    },
    [applications, canonicalIdentity, showToast]
  );

  const submitOpportunity = useCallback(
    async (
      input: {
        title: string;
        organization: string;
        category: OpportunityRecord['category'];
        classification: string;
        summary: string;
        location: string;
        workMode: OpportunityRecord['workMode'];
        compensation: string;
        compensationType: OpportunityRecord['compensationType'];
        deadline: string;
        deadlineType: OpportunityRecord['deadlineType'];
        eligibleStages: OpportunityRecord['eligibleStages'];
        eligibleDegrees: string[];
        eligibleBatches: number[];
        maxExperienceMonths: number;
        requiredSkills: string[];
        requiredExam: string;
        officialUrl: string;
        sourceType: OpportunityRecord['sourceType'];
        sourceName: string;
      },
      publishDirectly = false
    ) => {
      const canWrite =
        canPerformDirectFirestoreWrite(
          canonicalIdentity,
          auth.currentUser?.uid ?? null
        ) && Boolean(firebaseUser);

      if (!canWrite || !firebaseUser) {
        openAuthModal({
          mode: 'login',
          method: 'google',
          context: {
            intentLabel:
              canonicalIdentity.kind === 'supabase'
                ? CROSS_PROVIDER_BRIDGE_UNAVAILABLE_MESSAGE
                : 'Sign in with a verified Firebase account to submit or publish an opportunity to the verification queue.',
          },
        });
        showToast(
          canonicalIdentity.kind === 'supabase'
            ? CROSS_PROVIDER_BRIDGE_UNAVAILABLE_MESSAGE
            : 'Sign in with a verified Firebase account to submit or publish an opportunity.'
        );
        return;
      }

      const oppId = sanitizeId(`opp-${Date.now()}`);
      const canPublishAsAdmin = canPerformAdminFirestoreWrite(
        canonicalIdentity,
        auth.currentUser?.uid ?? null
      );
      const status = canPublishAsAdmin && publishDirectly ? 'published' : 'pending_review';
      const nowLabel = '2026-11-01 IST';

      const payload = {
        title: sanitizeString(input.title, 160, 'Untitled Opportunity'),
        organization: sanitizeString(input.organization, 120, 'Organization'),
        category: input.category,
        classification: sanitizeString(input.classification, 40, input.category),
        summary: sanitizeString(input.summary, 600, 'Structured opportunity summary.'),
        location: sanitizeString(input.location, 80, 'Remote / Pan-India'),
        workMode: input.workMode,
        compensation: sanitizeString(input.compensation, 100, 'Refer to official notice'),
        compensationType: input.compensationType,
        deadline: sanitizeString(input.deadline, 40, 'Rolling'),
        deadlineType: input.deadlineType,
        eligibleStages: sanitizeStringArray(input.eligibleStages, 10, 40),
        eligibleDegrees: sanitizeStringArray(input.eligibleDegrees, 10, 60),
        eligibleBatches: input.eligibleBatches.slice(0, 10),
        maxExperienceMonths: Math.min(120, Math.max(0, Number(input.maxExperienceMonths) || 0)),
        requiredSkills: sanitizeStringArray(input.requiredSkills, 15, 50),
        requiredExam: sanitizeString(input.requiredExam, 40, 'None'),
        officialUrl: sanitizeString(input.officialUrl, 300, 'https://india.gov.in'),
        sourceType: input.sourceType,
        sourceName: sanitizeString(input.sourceName, 100, 'Official Portal'),
        lastChecked: nowLabel,
        status,
        createdBy: firebaseUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      const writeEpoch = authEpochRef.current;
      try {
        await setDoc(doc(db, 'opportunities', oppId), payload);
        if (authEpochRef.current !== writeEpoch) return;
        showToast(
          status === 'published'
            ? `Published "${payload.title}" to public Opportunity Radar.`
            : `Submitted "${payload.title}" to the verification queue.`
        );
      } catch (err) {
        if (authEpochRef.current !== writeEpoch) return;
        handleFirestoreError(err, OperationType.CREATE, `opportunities/${oppId}`);
      }
    },
    [firebaseUser, canonicalIdentity, openAuthModal, showToast]
  );

  const moderateOpportunity = useCallback(
    async (oppId: string, newStatus: 'published' | 'pending_review' | 'expired') => {
      if (
        !canPerformAdminFirestoreWrite(
          canonicalIdentity,
          auth.currentUser?.uid ?? null
        )
      ) {
        showToast('Only verified Firebase administrators can change publication status.');
        return;
      }

      const writeEpoch = authEpochRef.current;
      try {
        await updateDoc(doc(db, 'opportunities', oppId), {
          status: newStatus,
          lastChecked: '2026-11-01 Verified',
          updatedAt: serverTimestamp(),
        });
        if (authEpochRef.current !== writeEpoch) return;
        showToast(`Opportunity status updated to ${newStatus}.`);
      } catch (err) {
        if (authEpochRef.current !== writeEpoch) return;
        handleFirestoreError(err, OperationType.UPDATE, `opportunities/${oppId}`);
      }
    },
    [canonicalIdentity, showToast]
  );

  const submitIssueReport = useCallback(
    async (opp: OpportunityRecord, reason: ReportReason, details: string) => {
      const canWrite =
        canPerformDirectFirestoreWrite(
          canonicalIdentity,
          auth.currentUser?.uid ?? null
        ) && Boolean(firebaseUser);

      if (!canWrite || !firebaseUser) {
        openAuthModal({
          mode: 'login',
          method: 'google',
          context: {
            intentLabel:
              canonicalIdentity.kind === 'supabase'
                ? CROSS_PROVIDER_BRIDGE_UNAVAILABLE_MESSAGE
                : `Sign in with a verified Firebase account to submit a verification report for "${opp.title}".`,
          },
        });
        showToast(
          canonicalIdentity.kind === 'supabase'
            ? CROSS_PROVIDER_BRIDGE_UNAVAILABLE_MESSAGE
            : 'Sign in with a verified Firebase account to submit a verification report.'
        );
        return;
      }

      const reportId = sanitizeId(`rep-${Date.now()}`);
      try {
        await setDoc(doc(db, 'reports', reportId), {
          reporterId: firebaseUser.uid,
          opportunityId: sanitizeId(opp.id),
          opportunityTitle: sanitizeString(opp.title, 160, 'Opportunity'),
          reason,
          details: sanitizeString(details, 1000, 'Reported by user for verification.'),
          status: 'open',
          resolutionNotes: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        showToast(`Report submitted for "${opp.title}". Our verification team will review.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `reports/${reportId}`);
      }
    },
    [firebaseUser, canonicalIdentity, openAuthModal, showToast]
  );

  const resolveIssueReport = useCallback(
    async (
      reportId: string,
      status: 'resolved' | 'dismissed',
      resolutionNotes: string
    ) => {
      if (
        !canPerformAdminFirestoreWrite(
          canonicalIdentity,
          auth.currentUser?.uid ?? null
        )
      ) {
        showToast('Verified Firebase administrator privileges required to resolve reports.');
        return;
      }

      try {
        await updateDoc(doc(db, 'reports', reportId), {
          status,
          resolutionNotes: sanitizeString(resolutionNotes, 500, 'Reviewed by moderation team.'),
          updatedAt: serverTimestamp(),
        });
        showToast(`Report marked as ${status}.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `reports/${reportId}`);
      }
    },
    [canonicalIdentity, showToast]
  );

  const upsertOpportunityFromGovernance = useCallback(
    async (opp: OpportunityRecord, persistToFirestore = false) => {
      setOpportunities((prev) => {
        const idx = prev.findIndex((item) => item.id === opp.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = opp;
          return next;
        }
        return [opp, ...prev];
      });

      // Never write synthetic Demo Data fixtures to production Firestore
      if (opp.isDemoData) {
        showToast(
          `[Demo Data] "${opp.title}" synced to in-session Opportunity Radar.`
        );
        return;
      }

      const canPersistAsAdmin =
        persistToFirestore &&
        Boolean(firebaseUser) &&
        canPerformAdminFirestoreWrite(
          canonicalIdentity,
          auth.currentUser?.uid ?? null
        );

      if (!canPersistAsAdmin || !firebaseUser) {
        showToast(`Updated "${opp.title}" in workspace state.`);
        return;
      }

      const oppId = sanitizeId(opp.id);
      const oppRef = doc(db, 'opportunities', oppId);
      try {
        const snap = await getDoc(oppRef);
        if (snap.exists()) {
          await updateDoc(oppRef, {
            title: sanitizeString(opp.title, 160, 'Opportunity'),
            organization: sanitizeString(opp.organization, 120, 'Organization'),
            category: opp.category,
            classification: sanitizeString(opp.classification, 40, opp.category),
            summary: sanitizeString(opp.summary, 600, 'Opportunity summary'),
            location: sanitizeString(opp.location, 80, 'India'),
            workMode: opp.workMode,
            compensation: sanitizeString(opp.compensation, 100, 'Refer to notice'),
            compensationType: opp.compensationType,
            deadline: sanitizeString(opp.deadline, 40, 'Rolling'),
            deadlineType: opp.deadlineType,
            eligibleStages: sanitizeStringArray(opp.eligibleStages, 10, 40),
            eligibleDegrees: sanitizeStringArray(opp.eligibleDegrees, 10, 60),
            eligibleBatches: opp.eligibleBatches.slice(0, 10),
            maxExperienceMonths: Math.min(120, Math.max(0, opp.maxExperienceMonths)),
            requiredSkills: sanitizeStringArray(opp.requiredSkills, 15, 50),
            requiredExam: sanitizeString(opp.requiredExam, 40, 'None'),
            officialUrl: sanitizeString(opp.officialUrl, 300, 'https://india.gov.in'),
            sourceType: opp.sourceType,
            sourceName: sanitizeString(opp.sourceName, 100, 'Official Portal'),
            lastChecked: sanitizeString(opp.lastChecked, 40, '2026-11-01 Verified'),
            status: opp.status,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(oppRef, {
            title: sanitizeString(opp.title, 160, 'Opportunity'),
            organization: sanitizeString(opp.organization, 120, 'Organization'),
            category: opp.category,
            classification: sanitizeString(opp.classification, 40, opp.category),
            summary: sanitizeString(opp.summary, 600, 'Opportunity summary'),
            location: sanitizeString(opp.location, 80, 'India'),
            workMode: opp.workMode,
            compensation: sanitizeString(opp.compensation, 100, 'Refer to notice'),
            compensationType: opp.compensationType,
            deadline: sanitizeString(opp.deadline, 40, 'Rolling'),
            deadlineType: opp.deadlineType,
            eligibleStages: sanitizeStringArray(opp.eligibleStages, 10, 40),
            eligibleDegrees: sanitizeStringArray(opp.eligibleDegrees, 10, 60),
            eligibleBatches: opp.eligibleBatches.slice(0, 10),
            maxExperienceMonths: Math.min(120, Math.max(0, opp.maxExperienceMonths)),
            requiredSkills: sanitizeStringArray(opp.requiredSkills, 15, 50),
            requiredExam: sanitizeString(opp.requiredExam, 40, 'None'),
            officialUrl: sanitizeString(opp.officialUrl, 300, 'https://india.gov.in'),
            sourceType: opp.sourceType,
            sourceName: sanitizeString(opp.sourceName, 100, 'Official Portal'),
            lastChecked: sanitizeString(opp.lastChecked, 40, '2026-11-01 Verified'),
            status: opp.status,
            createdBy: firebaseUser.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        showToast(`Verified and published "${opp.title}" to Firestore & Opportunity Radar.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `opportunities/${oppId}`);
      }
    },
    [firebaseUser, canonicalIdentity, showToast]
  );

  const removeDemoOpportunitiesFromRadar = useCallback(() => {
    setOpportunities((prev) => prev.filter((o) => !o.isDemoData));
    showToast('Reset Demo Workflow: Removed synthetic Demo Data listings from Opportunity Radar.');
  }, [showToast]);

  return (
    <FirebaseContext.Provider
      value={{
        user: firebaseUser,
        firebaseUser,
        canonicalIdentity,
        db,
        authenticatedUserSummary,
        authReady,
        isAuthReady: authReady,
        isAdmin,
        authError,
        profile,
        opportunities,
        applications,
        workspace,
        deletedAppTombstones,
        studentSyncStatus,
        reports,
        toastMessage,
        clearToast,
        showToast,
        authController,
        providerCapabilities,
        migrationReport,
        isProfileIncomplete,
        isAuthModalOpen,
        authModalOptions,
        openAuthModal,
        closeAuthModal,
        signInWithGoogle,
        signOutUser,
        saveProfile,
        saveOrUpdateApplication,
        removeApplication,
        submitOpportunity,
        moderateOpportunity,
        submitIssueReport,
        resolveIssueReport,
        upsertOpportunityFromGovernance,
        removeDemoOpportunitiesFromRadar,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
}

export function useOpportunityRadar() {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useOpportunityRadar must be used within a FirebaseProvider');
  }
  return ctx;
}

export const useFirebase = useOpportunityRadar;
