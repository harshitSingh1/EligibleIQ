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
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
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
import { readCatalogueRecord, isLivePublicRecord } from '@/lib/catalogue/records';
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
  executeGuestToAccountMigration,
  GuestMigrationPersistConfirmation,
  isolateAccountCachesOnLogout,
  loadGuestApplicationsFromStorage,
  loadGuestProfileFromStorage,
  MigrationPartialFailureError,
  saveGuestApplicationsToStorage,
  saveGuestProfileToStorage,
} from '@/lib/auth/guest-migration';

export interface OpenAuthModalOptions {
  mode?: AuthViewMode;
  method?: AuthMethodTab;
  context?: AuthReturnContext;
}

export { OperationType, handleFirestoreError };

export const FirestorePaths = {
  opportunities: () => 'opportunities',
  userProfile: (uid: string) => `users/${uid}`,
  userApplications: (uid: string) => `users/${uid}/applications`,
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

  const authenticatedUserSummary = useMemo(
    () => toUiUserSummary(canonicalIdentity),
    [canonicalIdentity]
  );

  const isAdmin = canonicalIdentity.capabilities.canPerformAdminFirestoreActions;

  useEffect(() => {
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
        setReports([]);
        setOpportunities((prev) => prev.filter(isLivePublicRecord));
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
        setOpportunities((prev) => prev.filter(isLivePublicRecord));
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
          if (record && (canQueryAllAsAdmin || isLivePublicRecord(record))) remote.push(record);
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

  // 3. Safe Guest-to-Account Migration + Real-Time Account Listeners (Prompt 10 & Prompt 01B.02F)
  useEffect(() => {
    if (!authReady || !canonicalIdentity.authenticated || !authenticatedUserSummary) {
      return;
    }

    const extractFirestoreTimestampMs = (value: unknown): number | null => {
      if (!value) return null;
      if (typeof value === 'number' && Number.isFinite(value)) return value;
      if (typeof value === 'string') {
        const parsed = Date.parse(value);
        return Number.isFinite(parsed) ? parsed : null;
      }
      if (
        typeof value === 'object' &&
        value !== null &&
        'toMillis' in value &&
        typeof (value as { toMillis?: unknown }).toMillis === 'function'
      ) {
        try {
          const ms = (value as { toMillis: () => number }).toMillis();
          return Number.isFinite(ms) ? ms : null;
        } catch {
          return null;
        }
      }
      return null;
    };

    const canAccessFirestore =
      canPerformDirectFirestoreWrite(
        canonicalIdentity,
        auth.currentUser?.uid ?? null
      ) && Boolean(firebaseUser);

    // If user signed in via Supabase Email (no Firebase client SDK bridge) or unverified email,
    // retain ALL pending guest data untouched and report cloud synchronization as unavailable.
    // Never simulate successful cloud migration or delete pending guest data.
    const runEpoch = authEpochRef.current;

    if (!canAccessFirestore || !firebaseUser) {
      let cancelledNoBridge = false;
      const targetUid = authenticatedUserSummary.uid;
      const guestProf = loadGuestProfileFromStorage();
      const guestApps = loadGuestApplicationsFromStorage();
      void executeGuestToAccountMigration({
        authUser: authenticatedUserSummary,
        canonicalIdentity,
        syncBridgeAvailable: false,
        guestProfile: guestProf,
        guestApps,
        accountProfile: null,
        accountApps: [],
        persistAccountData: async () => {
          throw new Error(CROSS_PROVIDER_BRIDGE_UNAVAILABLE_MESSAGE);
        },
      }).then((res) => {
        if (
          cancelledNoBridge ||
          authEpochRef.current !== runEpoch ||
          previousIdentityRef.current.uid !== targetUid
        ) {
          return;
        }
        setProfile(res.mergedProfile);
        setApplications(res.mergedApps);
        setMigrationReport(res.report);
      });
      return () => {
        cancelledNoBridge = true;
      };
    }

    const activeFirebaseUser = firebaseUser;
    const summary = authenticatedUserSummary;
    let cancelled = false;
    const userDocRef = doc(db, 'users', activeFirebaseUser.uid);
    const appsQuery = query(
      collection(db, 'applications'),
      where('userId', '==', activeFirebaseUser.uid)
    );

    const isStaleRun = () =>
      cancelled ||
      authEpochRef.current !== runEpoch ||
      auth.currentUser?.uid !== activeFirebaseUser.uid;

    // Run one-time safe migration check before attaching live listeners
    const runInitialMigration = async () => {
      try {
        const [userSnap, appsSnap] = await Promise.all([
          getDoc(userDocRef),
          getDocs(appsQuery),
        ]);
        if (isStaleRun()) return;

        const userDocData = userSnap.exists() ? userSnap.data() : null;
        const accountProfileUpdatedAtMs = userDocData
          ? extractFirestoreTimestampMs(userDocData.updatedAt)
          : null;

        const existingAccountProfile: StudentProfile | null = userDocData
          ? {
              uid: userDocData.uid,
              displayName: userDocData.displayName,
              email: userDocData.email,
              academicStage: userDocData.academicStage,
              degree: userDocData.degree,
              branch: userDocData.branch,
              institution: userDocData.institution,
              graduationYear: userDocData.graduationYear,
              experienceMonths: userDocData.experienceMonths,
              skills: userDocData.skills || [],
              interests: userDocData.interests || [],
              preferredLocations: userDocData.preferredLocations || [],
              preferredWorkModes: userDocData.preferredWorkModes || [],
              qualifiedExams: userDocData.qualifiedExams || [],
              digestFrequency: userDocData.digestFrequency || 'Daily',
              quietHours: userDocData.quietHours || '22:00 - 08:00 IST',
              followedPrograms: userDocData.followedPrograms || [],
              hiddenOpportunityIds: userDocData.hiddenOpportunityIds || [],
              onboardingCompleted: Boolean(userDocData.onboardingCompleted),
              ...(accountProfileUpdatedAtMs
                ? { lastUpdatedAt: new Date(accountProfileUpdatedAtMs).toISOString() }
                : {}),
            }
          : null;

        const existingAccountApps: TrackedApplication[] = [];
        appsSnap.forEach((docSnap) => {
          const d = docSnap.data();
          const appUpdatedMs = extractFirestoreTimestampMs(d.updatedAt);
          existingAccountApps.push({
            id: docSnap.id,
            userId: d.userId,
            opportunityId: d.opportunityId,
            opportunityTitle: d.opportunityTitle,
            organization: d.organization,
            category: d.category,
            deadline: d.deadline,
            officialUrl: d.officialUrl,
            stage: d.stage,
            notes: d.notes,
            reminderDate: d.reminderDate,
            ...(appUpdatedMs ? { updatedAt: new Date(appUpdatedMs).toISOString() } : {}),
          });
        });

        const guestProf = loadGuestProfileFromStorage();
        const guestApps = loadGuestApplicationsFromStorage();

        const migrationOutcome = await executeGuestToAccountMigration({
          authUser: summary,
          canonicalIdentity,
          syncBridgeAvailable: true,
          guestProfile: guestProf,
          guestApps,
          accountProfile: existingAccountProfile,
          accountApps: existingAccountApps,
          accountProfileUpdatedAtMs,
          persistAccountData: async ({
            mergedProfile,
            shouldWriteProfile,
            appsToUpsert,
          }): Promise<GuestMigrationPersistConfirmation> => {
            const confirmation: GuestMigrationPersistConfirmation = {
              profilePersisted: !shouldWriteProfile,
              persistedApplicationIds: [],
              partialErrors: [],
            };

            if (shouldWriteProfile) {
              const profilePayload = {
                uid: activeFirebaseUser.uid,
                displayName: sanitizeString(mergedProfile.displayName, 100, 'Student'),
                email: sanitizeString(
                  mergedProfile.email,
                  150,
                  activeFirebaseUser.email || 'student@campus.ac.in'
                ),
                academicStage: mergedProfile.academicStage,
                degree: sanitizeString(mergedProfile.degree, 60, 'B.Tech / B.E.'),
                branch: sanitizeString(mergedProfile.branch, 80, 'Computer Science'),
                institution: sanitizeString(mergedProfile.institution, 140, ''),
                graduationYear: Math.min(
                  2032,
                  Math.max(2015, Number(mergedProfile.graduationYear))
                ),
                experienceMonths: Math.min(
                  120,
                  Math.max(0, Number(mergedProfile.experienceMonths))
                ),
                skills: sanitizeStringArray(mergedProfile.skills, 20, 50),
                interests: sanitizeStringArray(mergedProfile.interests, 15, 50),
                preferredLocations: sanitizeStringArray(
                  mergedProfile.preferredLocations,
                  10,
                  50
                ),
                preferredWorkModes: sanitizeStringArray(
                  mergedProfile.preferredWorkModes,
                  5,
                  20
                ),
                qualifiedExams: sanitizeStringArray(
                  mergedProfile.qualifiedExams,
                  10,
                  40
                ),
                digestFrequency: mergedProfile.digestFrequency || 'Daily',
                quietHours: sanitizeString(
                  mergedProfile.quietHours,
                  40,
                  '22:00 - 08:00 IST'
                ),
                followedPrograms: sanitizeStringArray(
                  mergedProfile.followedPrograms,
                  20,
                  80
                ),
                hiddenOpportunityIds: sanitizeStringArray(
                  mergedProfile.hiddenOpportunityIds,
                  50,
                  128
                ),
                onboardingCompleted: true,
                updatedAt: serverTimestamp(),
              };

              try {
                if (userSnap.exists()) {
                  await updateDoc(userDocRef, {
                    displayName: profilePayload.displayName,
                    academicStage: profilePayload.academicStage,
                    degree: profilePayload.degree,
                    branch: profilePayload.branch,
                    institution: profilePayload.institution,
                    graduationYear: profilePayload.graduationYear,
                    experienceMonths: profilePayload.experienceMonths,
                    skills: profilePayload.skills,
                    interests: profilePayload.interests,
                    preferredLocations: profilePayload.preferredLocations,
                    preferredWorkModes: profilePayload.preferredWorkModes,
                    qualifiedExams: profilePayload.qualifiedExams,
                    digestFrequency: profilePayload.digestFrequency,
                    quietHours: profilePayload.quietHours,
                    followedPrograms: profilePayload.followedPrograms,
                    hiddenOpportunityIds: profilePayload.hiddenOpportunityIds,
                    onboardingCompleted: true,
                    updatedAt: serverTimestamp(),
                  });
                } else {
                  await setDoc(userDocRef, profilePayload);
                }
                confirmation.profilePersisted = true;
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
              const appId = sanitizeId(`${activeFirebaseUser.uid}_${appItem.opportunityId}`);
              const appRef = doc(db, 'applications', appId);
              const existingAppDoc = appsSnap.docs.find((d) => d.id === appId);
              try {
                if (existingAppDoc) {
                  await updateDoc(appRef, {
                    stage: appItem.stage,
                    notes: sanitizeString(appItem.notes, 1000, ''),
                    reminderDate: sanitizeString(appItem.reminderDate, 40, ''),
                    updatedAt: serverTimestamp(),
                  });
                  confirmation.persistedApplicationIds?.push(appItem.opportunityId);
                } else {
                  const oppRef = doc(db, 'opportunities', appItem.opportunityId);
                  const oppSnap = await getDoc(oppRef);
                  if (oppSnap.exists()) {
                    await setDoc(appRef, {
                      userId: activeFirebaseUser.uid,
                      opportunityId: sanitizeId(appItem.opportunityId),
                      opportunityTitle: sanitizeString(
                        appItem.opportunityTitle,
                        160,
                        'Opportunity'
                      ),
                      organization: sanitizeString(
                        appItem.organization,
                        120,
                        'Organization'
                      ),
                      category: sanitizeString(appItem.category, 40, 'Internships'),
                      deadline: sanitizeString(appItem.deadline, 40, 'Rolling'),
                      officialUrl: sanitizeString(
                        appItem.officialUrl,
                        300,
                        'https://india.gov.in'
                      ),
                      stage: appItem.stage,
                      notes: sanitizeString(appItem.notes, 1000, ''),
                      reminderDate: sanitizeString(appItem.reminderDate, 40, ''),
                      createdAt: serverTimestamp(),
                      updatedAt: serverTimestamp(),
                    });
                    confirmation.persistedApplicationIds?.push(appItem.opportunityId);
                  } else {
                    confirmation.partialErrors?.push(
                      `Opportunity ${appItem.opportunityId} is not yet available in cloud catalogue.`
                    );
                  }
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

        if (!isStaleRun()) {
          setProfile(migrationOutcome.mergedProfile);
          setApplications(migrationOutcome.mergedApps);
          setMigrationReport(migrationOutcome.report);
        }
      } catch {
        // Non-fatal: real-time listeners below will still attach or fall back gracefully
      }
    };

    void runInitialMigration();

    const unsubscribeProfile = onSnapshot(
      userDocRef,
      (snap) => {
        if (isStaleRun()) return;
        if (snap.exists()) {
          const d = snap.data();
          setProfile({
            uid: d.uid,
            displayName: d.displayName,
            email: d.email,
            academicStage: d.academicStage,
            degree: d.degree,
            branch: d.branch,
            institution: d.institution,
            graduationYear: d.graduationYear,
            experienceMonths: d.experienceMonths,
            skills: d.skills || [],
            interests: d.interests || [],
            preferredLocations: d.preferredLocations || [],
            preferredWorkModes: d.preferredWorkModes || [],
            qualifiedExams: d.qualifiedExams || [],
            digestFrequency: d.digestFrequency || 'Daily',
            quietHours: d.quietHours || '22:00 - 08:00 IST',
            followedPrograms: d.followedPrograms || [],
            hiddenOpportunityIds: d.hiddenOpportunityIds || [],
            onboardingCompleted: Boolean(d.onboardingCompleted),
          });
        }
      },
      (error) => {
        if (isStaleRun()) return;
        handleFirestoreError(error, OperationType.GET, `users/${activeFirebaseUser.uid}`);
      }
    );

    const unsubscribeApps = onSnapshot(
      appsQuery,
      (snapshot) => {
        if (isStaleRun()) return;
        const list: TrackedApplication[] = [];
        snapshot.forEach((docSnap) => {
          const d = docSnap.data();
          list.push({
            id: docSnap.id,
            userId: d.userId,
            opportunityId: d.opportunityId,
            opportunityTitle: d.opportunityTitle,
            organization: d.organization,
            category: d.category,
            deadline: d.deadline,
            officialUrl: d.officialUrl,
            stage: d.stage,
            notes: d.notes,
            reminderDate: d.reminderDate,
          });
        });
        setApplications(list);
      },
      (error) => {
        if (isStaleRun()) return;
        handleFirestoreError(error, OperationType.LIST, 'applications');
      }
    );

    const canQueryAllReports = canPerformAdminFirestoreWrite(
      canonicalIdentity,
      auth.currentUser?.uid ?? null
    );
    const reportsQuery = canQueryAllReports
      ? query(collection(db, 'reports'))
      : query(
          collection(db, 'reports'),
          where('reporterId', '==', activeFirebaseUser.uid)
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
    privateUnsubscribers.add(unsubscribeProfile);
    privateUnsubscribers.add(unsubscribeApps);
    privateUnsubscribers.add(unsubscribeReports);

    return () => {
      cancelled = true;
      privateUnsubscribers.delete(unsubscribeProfile);
      privateUnsubscribers.delete(unsubscribeApps);
      privateUnsubscribers.delete(unsubscribeReports);
      unsubscribeProfile();
      unsubscribeApps();
      unsubscribeReports();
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
    setProfile(loadGuestProfileFromStorage());
    setApplications(loadGuestApplicationsFromStorage());
    setReports([]);
    setOpportunities((prev) => prev.filter(isLivePublicRecord));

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
      };

      setProfile(merged);

      const hasDirectFirestore =
        canPerformDirectFirestoreWrite(
          canonicalIdentity,
          auth.currentUser?.uid ?? null
        ) && Boolean(firebaseUser);

      if (!hasDirectFirestore || !firebaseUser) {
        saveGuestProfileToStorage(merged, {
          ownerType:
            canonicalIdentity.authenticated && canonicalIdentity.canonicalUid
              ? 'authenticated_cache'
              : 'anonymous_guest',
          ownerUid: canonicalIdentity.canonicalUid,
        });
        showToast(
          canonicalIdentity.kind === 'supabase'
            ? 'Opportunity Passport saved on this device. Sign in with Google (Firebase) to enable direct cloud sync.'
            : 'Opportunity Passport saved on this device (sign in to sync across devices).'
        );
        return;
      }

      const writeEpoch = authEpochRef.current;
      const userRef = doc(db, 'users', firebaseUser.uid);
      try {
        await updateDoc(userRef, {
          displayName: merged.displayName,
          academicStage: merged.academicStage,
          degree: merged.degree,
          branch: merged.branch,
          institution: merged.institution,
          graduationYear: merged.graduationYear,
          experienceMonths: merged.experienceMonths,
          skills: merged.skills,
          interests: merged.interests,
          preferredLocations: merged.preferredLocations,
          preferredWorkModes: merged.preferredWorkModes,
          qualifiedExams: merged.qualifiedExams,
          digestFrequency: merged.digestFrequency,
          quietHours: sanitizeString(merged.quietHours, 40, '22:00 - 08:00 IST'),
          followedPrograms: merged.followedPrograms,
          hiddenOpportunityIds: merged.hiddenOpportunityIds,
          onboardingCompleted: true,
          updatedAt: serverTimestamp(),
        });
        if (authEpochRef.current !== writeEpoch) return;
        showToast('Opportunity Passport synced to your account.');
      } catch (err) {
        if (authEpochRef.current !== writeEpoch) return;
        handleFirestoreError(err, OperationType.UPDATE, `users/${firebaseUser.uid}`);
      }
    },
    [profile, firebaseUser, canonicalIdentity, showToast]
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

      const hasDirectFirestore =
        canPerformDirectFirestoreWrite(
          canonicalIdentity,
          auth.currentUser?.uid ?? null
        ) && Boolean(firebaseUser);

      if (!hasDirectFirestore || !firebaseUser) {
        // Local session + localStorage persistence for guests or Supabase-only sessions without Firebase bridge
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
        };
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
          canonicalIdentity.kind === 'supabase'
            ? `Saved "${opp.title}" under ${stage} on this device (direct cloud sync requires Firebase sign-in).`
            : `"${opp.title}" updated to ${stage} (sign in to sync across devices).`
        );
        return;
      }

      const writeEpoch = authEpochRef.current;
      const appRef = doc(db, 'applications', appId);
      try {
        if (existingApp) {
          await updateDoc(appRef, {
            stage,
            notes: cleanNotes,
            reminderDate: cleanReminder,
            updatedAt: serverTimestamp(),
          });
        } else {
          // Ensure parent opportunity exists in Firestore first
          const oppRef = doc(db, 'opportunities', opp.id);
          const oppSnap = await getDoc(oppRef);
          if (authEpochRef.current !== writeEpoch) return;
          if (!oppSnap.exists()) {
            await setDoc(oppRef, {
              title: sanitizeString(opp.title, 160, 'Opportunity'),
              organization: sanitizeString(opp.organization, 120, 'Organization'),
              category: opp.category,
              classification: sanitizeString(opp.classification, 40, 'Opportunity'),
              summary: sanitizeString(opp.summary, 600, 'Opportunity description'),
              location: sanitizeString(opp.location, 80, 'India'),
              workMode: opp.workMode,
              compensation: sanitizeString(
                opp.compensation,
                100,
                'Specified on portal'
              ),
              compensationType: opp.compensationType,
              deadline: sanitizeString(opp.deadline, 40, 'Rolling'),
              deadlineType: opp.deadlineType,
              eligibleStages: sanitizeStringArray(opp.eligibleStages, 10, 40),
              eligibleDegrees: sanitizeStringArray(opp.eligibleDegrees, 10, 60),
              eligibleBatches: opp.eligibleBatches.slice(0, 10),
              maxExperienceMonths: Math.min(Math.max(0, opp.maxExperienceMonths), 120),
              requiredSkills: sanitizeStringArray(opp.requiredSkills, 15, 50),
              requiredExam: sanitizeString(opp.requiredExam, 40, 'None'),
              officialUrl: sanitizeString(
                opp.officialUrl,
                300,
                'https://india.gov.in'
              ),
              sourceType: opp.sourceType,
              sourceName: sanitizeString(opp.sourceName, 100, 'Official Portal'),
              lastChecked: sanitizeString(opp.lastChecked, 40, '2026-11-01 IST'),
              status: opp.status,
              createdBy: firebaseUser.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            if (authEpochRef.current !== writeEpoch) return;
          }

          await setDoc(appRef, {
            userId: firebaseUser.uid,
            opportunityId: sanitizeId(opp.id),
            opportunityTitle: sanitizeString(opp.title, 160, 'Opportunity'),
            organization: sanitizeString(opp.organization, 120, 'Organization'),
            category: sanitizeString(opp.category, 40, 'Internships'),
            deadline: sanitizeString(opp.deadline, 40, 'Rolling'),
            officialUrl: sanitizeString(opp.officialUrl, 300, 'https://india.gov.in'),
            stage,
            notes: cleanNotes,
            reminderDate: cleanReminder,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        if (authEpochRef.current !== writeEpoch) return;
        showToast(`Saved "${opp.title}" under ${stage}.`);
      } catch (err) {
        if (authEpochRef.current !== writeEpoch) return;
        handleFirestoreError(err, OperationType.WRITE, `applications/${appId}`);
      }
    },
    [applications, firebaseUser, canonicalIdentity, showToast]
  );

  const removeApplication = useCallback(
    async (applicationId: string) => {
      const hasDirectFirestore =
        canPerformDirectFirestoreWrite(
          canonicalIdentity,
          auth.currentUser?.uid ?? null
        ) && Boolean(firebaseUser);

      if (!hasDirectFirestore || !firebaseUser) {
        setApplications((prev) => {
          const next = prev.filter((a) => a.id !== applicationId);
          saveGuestApplicationsToStorage(next, {
            ownerType:
              canonicalIdentity.authenticated && canonicalIdentity.canonicalUid
                ? 'authenticated_cache'
                : 'anonymous_guest',
            ownerUid: canonicalIdentity.canonicalUid,
          });
          return next;
        });
        showToast('Removed from tracker.');
        return;
      }
      const writeEpoch = authEpochRef.current;
      try {
        await deleteDoc(doc(db, 'applications', applicationId));
        if (authEpochRef.current !== writeEpoch) return;
        showToast('Removed from your Application Tracker.');
      } catch (err) {
        if (authEpochRef.current !== writeEpoch) return;
        handleFirestoreError(err, OperationType.DELETE, `applications/${applicationId}`);
      }
    },
    [firebaseUser, canonicalIdentity, showToast]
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
