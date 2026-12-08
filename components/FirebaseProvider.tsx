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
import { User, onAuthStateChanged } from 'firebase/auth';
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
  OperationType,
  handleFirestoreError,
  testFirestoreConnection,
  sanitizeString,
  sanitizeId,
  sanitizeStringArray,
} from '@/lib/firebase';
import firebaseConfig from '@/firebase-applet-config.json';
import {
  OpportunityRecord,
  StudentProfile,
  TrackedApplication,
  IssueReportRecord,
  ApplicationStage,
  ReportReason,
  DEFAULT_STUDENT_PROFILE,
  INITIAL_OPPORTUNITIES,
} from '@/lib/opportunities-data';
import {
  AuthenticatedUserSummary,
  AuthMethodTab,
  AuthReturnContext,
  AuthViewMode,
  GuestMigrationReport,
  ProviderConfigurationRequirement,
} from '@/lib/auth/auth-types';
import { inspectProviderCapabilities } from '@/lib/auth/auth-validation';
import { AuthFlowController } from '@/lib/auth/auth-state-machine';
import {
  AUTH_SYNC_CHANNEL_NAME,
  fetchSupabaseServerSession,
  firebaseAuthAdapter,
  toAuthenticatedUserSummary,
} from '@/lib/auth/firebase-auth-adapter';
import {
  clearGuestDataFromStorage,
  executeGuestToAccountMigration,
  loadGuestApplicationsFromStorage,
  loadGuestProfileFromStorage,
  saveGuestApplicationsToStorage,
  saveGuestProfileToStorage,
  setLastAuthenticatedUid,
} from '@/lib/auth/guest-migration';

const ADMIN_EMAIL = 'sharshitsingh007@gmail.com';

function toSyntheticFirebaseUser(summary: AuthenticatedUserSummary): User {
  return {
    uid: summary.uid,
    email: summary.email,
    displayName: summary.displayName,
    phoneNumber: summary.phoneNumber,
    emailVerified: summary.emailVerified,
    isAnonymous: false,
    providerData: (summary.providerIds || ['email_otp']).map((providerId) => ({
      providerId,
      uid: summary.uid,
      displayName: summary.displayName,
      email: summary.email,
      phoneNumber: summary.phoneNumber,
      photoURL: null,
    })),
  } as unknown as User;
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
  userApplications: (uid: string) => `users/${uid}/applications`,
  issueReports: () => 'issueReports',
};

interface FirebaseContextValue {
  user: User | null;
  db: typeof db;
  authenticatedUserSummary: AuthenticatedUserSummary | null;
  authReady: boolean;
  isAuthReady: boolean;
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
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [profile, setProfile] = useState<StudentProfile>(DEFAULT_STUDENT_PROFILE);
  const [opportunities, setOpportunities] =
    useState<OpportunityRecord[]>(INITIAL_OPPORTUNITIES);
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

  const providerCapabilities = useMemo(
    () => inspectProviderCapabilities(firebaseConfig),
    []
  );

  const authenticatedUserSummary = useMemo(
    () => (user ? toAuthenticatedUserSummary(user) : null),
    [user]
  );

  const isAdmin = Boolean(
    user && user.emailVerified && user.email?.toLowerCase() === ADMIN_EMAIL
  );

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

  // 1. Test Firestore connection on initial boot + listen to Firebase & Supabase SSR Auth state
  useEffect(() => {
    testFirestoreConnection();

    let isMounted = true;

    const unsubscribeController = authController.subscribe((st) => {
      if (!isMounted) return;
      if (st.user && !auth.currentUser) {
        setUser(toSyntheticFirebaseUser(st.user));
      } else if (!st.user && !auth.currentUser) {
        setUser(null);
      }
    });

    let syncChannel: BroadcastChannel | null = null;
    if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
      try {
        syncChannel = new BroadcastChannel(AUTH_SYNC_CHANNEL_NAME);
        syncChannel.onmessage = (event) => {
          if (!isMounted) return;
          const data = event.data as {
            type?: 'AUTH_SIGNED_IN' | 'AUTH_SIGNED_OUT';
            user?: AuthenticatedUserSummary | null;
          } | null;
          if (data?.type === 'AUTH_SIGNED_IN' && data.user) {
            setUser(toSyntheticFirebaseUser(data.user));
            authController.syncExternalAuthUser(data.user);
          } else if (data?.type === 'AUTH_SIGNED_OUT' && !auth.currentUser) {
            setUser(null);
            authController.syncExternalAuthUser(null);
          }
        };
      } catch {
        // Ignore BroadcastChannel errors
      }
    }

    const unsubscribeAuth = onAuthStateChanged(auth, async (currentUser) => {
      if (!isMounted) return;

      if (currentUser) {
        setUser(currentUser);
        setAuthReady(true);
        authController.syncExternalAuthUser(toAuthenticatedUserSummary(currentUser));
      } else {
        // Check for an active server-side Supabase session (from Email Confirmation Link or 6-digit OTP)
        const serverSessionUser = await fetchSupabaseServerSession();
        if (!isMounted) return;

        if (serverSessionUser) {
          const syntheticUser = toSyntheticFirebaseUser(serverSessionUser);
          setUser(syntheticUser);
          setAuthReady(true);
          authController.syncExternalAuthUser(serverSessionUser);
        } else {
          setUser(null);
          setAuthReady(true);
          authController.syncExternalAuthUser(null);
          setProfile(loadGuestProfileFromStorage());
          setApplications(loadGuestApplicationsFromStorage());
          setReports([]);
        }
      }

      if (currentUser && currentUser.emailVerified) {
        // Ensure baseline opportunities exist in Firestore so foreign key exists() checks pass
        for (const baseOpp of INITIAL_OPPORTUNITIES) {
          try {
            const oppRef = doc(db, 'opportunities', baseOpp.id);
            const snap = await getDoc(oppRef);
            if (!snap.exists()) {
              await setDoc(oppRef, {
                title: sanitizeString(baseOpp.title, 160, 'Opportunity'),
                organization: sanitizeString(baseOpp.organization, 120, 'Organization'),
                category: baseOpp.category,
                classification: sanitizeString(
                  baseOpp.classification,
                  40,
                  'Opportunity'
                ),
                summary: sanitizeString(
                  baseOpp.summary,
                  600,
                  'Opportunity description'
                ),
                location: sanitizeString(baseOpp.location, 80, 'India'),
                workMode: baseOpp.workMode,
                compensation: sanitizeString(
                  baseOpp.compensation,
                  100,
                  'Specified on portal'
                ),
                compensationType: baseOpp.compensationType,
                deadline: sanitizeString(baseOpp.deadline, 40, 'Rolling'),
                deadlineType: baseOpp.deadlineType,
                eligibleStages: sanitizeStringArray(baseOpp.eligibleStages, 10, 40),
                eligibleDegrees: sanitizeStringArray(baseOpp.eligibleDegrees, 10, 60),
                eligibleBatches: baseOpp.eligibleBatches.slice(0, 10),
                maxExperienceMonths: Math.min(
                  Math.max(0, baseOpp.maxExperienceMonths),
                  120
                ),
                requiredSkills: sanitizeStringArray(baseOpp.requiredSkills, 15, 50),
                requiredExam: sanitizeString(baseOpp.requiredExam, 40, 'None'),
                officialUrl: sanitizeString(
                  baseOpp.officialUrl,
                  300,
                  'https://india.gov.in'
                ),
                sourceType: baseOpp.sourceType,
                sourceName: sanitizeString(baseOpp.sourceName, 100, 'Official Portal'),
                lastChecked: sanitizeString(baseOpp.lastChecked, 40, '2026-11-01 IST'),
                status: baseOpp.status,
                createdBy: currentUser.uid,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          } catch {
            // Ignore if already seeded or non-critical during initial seed check
          }
        }
      }
    });

    return () => {
      isMounted = false;
      unsubscribeAuth();
      unsubscribeController();
      if (syncChannel) {
        try {
          syncChannel.close();
        } catch {
          // Ignore close errors
        }
      }
    };
  }, [authController]);

  // 2. Listen to public published opportunities (or all opportunities if Admin with Firebase client token)
  useEffect(() => {
    if (!authReady) return;

    const canQueryAllAsAdmin = Boolean(isAdmin && auth.currentUser);
    const oppsQuery = canQueryAllAsAdmin
      ? query(collection(db, 'opportunities'))
      : query(collection(db, 'opportunities'), where('status', '==', 'published'));

    const unsubscribeOpps = onSnapshot(
      oppsQuery,
      (snapshot) => {
        const remoteMap = new Map<string, OpportunityRecord>();
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          const staticMatch = INITIAL_OPPORTUNITIES.find((o) => o.id === docSnap.id);
          remoteMap.set(docSnap.id, {
            ...(staticMatch || {}),
            id: docSnap.id,
            title: data.title,
            organization: data.organization,
            category: data.category,
            classification: data.classification,
            summary: data.summary,
            location: data.location,
            workMode: data.workMode,
            compensation: data.compensation,
            compensationType: data.compensationType,
            deadline: data.deadline,
            deadlineType: data.deadlineType,
            eligibleStages: data.eligibleStages || [],
            eligibleDegrees: data.eligibleDegrees || [],
            eligibleBatches: data.eligibleBatches || [],
            maxExperienceMonths: data.maxExperienceMonths ?? 12,
            requiredSkills: data.requiredSkills || [],
            requiredExam: data.requiredExam || 'None',
            officialUrl: data.officialUrl,
            sourceType: data.sourceType,
            sourceName: data.sourceName,
            lastChecked: data.lastChecked,
            status: data.status,
            createdBy: data.createdBy,
          });
        });

        // Merge baseline with Firestore records so public browsing is always rich and immediate
        const merged: OpportunityRecord[] = [...INITIAL_OPPORTUNITIES].map(
          (base) => remoteMap.get(base.id) || base
        );
        remoteMap.forEach((val, key) => {
          if (!INITIAL_OPPORTUNITIES.some((b) => b.id === key)) {
            merged.unshift(val);
          }
        });
        setOpportunities((prev) => {
          // Preserve any active Demo Data or in-session governance provenance metadata
          const demoItems = prev.filter(
            (p) => p.isDemoData && !merged.some((m) => m.id === p.id)
          );
          const enriched = merged.map((m) => {
            const localMatch = prev.find((p) => p.id === m.id);
            if (!localMatch) return m;
            return {
              ...m,
              alternateSources: localMatch.alternateSources ?? m.alternateSources,
              materialChangePending:
                localMatch.materialChangePending ?? m.materialChangePending,
              staleVerificationWarning:
                localMatch.staleVerificationWarning ?? m.staleVerificationWarning,
              verificationStatus: localMatch.verificationStatus ?? m.verificationStatus,
              verificationNotes: localMatch.verificationNotes ?? m.verificationNotes,
              verifiedBy: localMatch.verifiedBy ?? m.verifiedBy,
              lastVerifiedAt: localMatch.lastVerifiedAt ?? m.lastVerifiedAt,
              lifecycleState: localMatch.lifecycleState ?? m.lifecycleState,
              revisionCount: localMatch.revisionCount ?? m.revisionCount,
            };
          });
          return [...demoItems, ...enriched];
        });
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'opportunities');
      }
    );

    return () => unsubscribeOpps();
  }, [authReady, isAdmin]);

  // 3. Safe Guest-to-Account Migration + Real-Time Account Listeners (Prompt 10 Section 8 & 9)
  useEffect(() => {
    if (!authReady || !user) return;

    const summary = toAuthenticatedUserSummary(user);
    const hasFirebaseClientToken = Boolean(auth.currentUser);

    // If user signed in via Supabase Email (no Firebase client SDK token) or unverified email, evaluate local merge without failing Firestore rules
    if (!user.emailVerified || !hasFirebaseClientToken) {
      const guestProf = loadGuestProfileFromStorage();
      const guestApps = loadGuestApplicationsFromStorage();
      void executeGuestToAccountMigration({
        authUser: summary,
        guestProfile: guestProf,
        guestApps,
        accountProfile: null,
        accountApps: [],
        persistAccountData: async () => {},
      }).then((res) => {
        setProfile(res.mergedProfile);
        setApplications(res.mergedApps);
        setMigrationReport(res.report);
      });
      return;
    }

    let cancelled = false;
    const userDocRef = doc(db, 'users', user.uid);
    const appsQuery = query(
      collection(db, 'applications'),
      where('userId', '==', user.uid)
    );

    // Run one-time safe migration check before attaching live listeners
    const runInitialMigration = async () => {
      try {
        const [userSnap, appsSnap] = await Promise.all([
          getDoc(userDocRef),
          getDocs(appsQuery),
        ]);
        if (cancelled) return;

        const existingAccountProfile: StudentProfile | null = userSnap.exists()
          ? (() => {
              const d = userSnap.data();
              return {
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
              };
            })()
          : null;

        const existingAccountApps: TrackedApplication[] = [];
        appsSnap.forEach((docSnap) => {
          const d = docSnap.data();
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
          });
        });

        const guestProf = loadGuestProfileFromStorage();
        const guestApps = loadGuestApplicationsFromStorage();

        const migrationOutcome = await executeGuestToAccountMigration({
          authUser: summary,
          guestProfile: guestProf,
          guestApps,
          accountProfile: existingAccountProfile,
          accountApps: existingAccountApps,
          persistAccountData: async ({
            mergedProfile,
            shouldWriteProfile,
            appsToUpsert,
          }) => {
            if (shouldWriteProfile) {
              const profilePayload = {
                uid: user.uid,
                displayName: sanitizeString(mergedProfile.displayName, 100, 'Student'),
                email: sanitizeString(
                  mergedProfile.email,
                  150,
                  user.email || 'student@campus.ac.in'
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
            }

            for (const appItem of appsToUpsert) {
              const appId = sanitizeId(`${user.uid}_${appItem.opportunityId}`);
              const appRef = doc(db, 'applications', appId);
              const existingAppDoc = appsSnap.docs.find((d) => d.id === appId);
              if (existingAppDoc) {
                await updateDoc(appRef, {
                  stage: appItem.stage,
                  notes: sanitizeString(appItem.notes, 1000, ''),
                  reminderDate: sanitizeString(appItem.reminderDate, 40, ''),
                  updatedAt: serverTimestamp(),
                });
              } else {
                const oppRef = doc(db, 'opportunities', appItem.opportunityId);
                const oppSnap = await getDoc(oppRef);
                if (oppSnap.exists()) {
                  await setDoc(appRef, {
                    userId: user.uid,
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
                }
              }
            }
          },
        });

        if (!cancelled) {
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
        handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
      }
    );

    const unsubscribeApps = onSnapshot(
      appsQuery,
      (snapshot) => {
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
        handleFirestoreError(error, OperationType.LIST, 'applications');
      }
    );

    const reportsQuery = isAdmin
      ? query(collection(db, 'reports'))
      : query(collection(db, 'reports'), where('reporterId', '==', user.uid));

    const unsubscribeReports = onSnapshot(
      reportsQuery,
      (snapshot) => {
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
        handleFirestoreError(error, OperationType.LIST, 'reports');
      }
    );

    return () => {
      cancelled = true;
      unsubscribeProfile();
      unsubscribeApps();
      unsubscribeReports();
    };
  }, [authReady, user, isAdmin]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    const result = await authController.signInWithGoogle();
    if (result) {
      showToast('Signed in with Google. Your Opportunity Passport is active.');
    } else {
      const st = authController.getState();
      if (st.error) {
        setAuthError(st.error.message);
      }
    }
  }, [authController, showToast]);

  const signOutUser = useCallback(async () => {
    const ok = await authController.signOut();
    if (ok) {
      // Clear previous user's private state and reset to clean guest state to prevent shared-browser data leakage
      clearGuestDataFromStorage();
      setLastAuthenticatedUid(null);
      setMigrationReport(null);
      setProfile({ ...DEFAULT_STUDENT_PROFILE });
      setApplications([]);
      setReports([]);
      showToast('Signed out. Browsing in public mode.');
    } else {
      const st = authController.getState();
      if (st.error) {
        setAuthError(st.error.message);
      }
    }
  }, [authController, showToast]);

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

      if (!user || !user.emailVerified || !auth.currentUser) {
        saveGuestProfileToStorage(merged);
        showToast(
          user && user.emailVerified
            ? 'Opportunity Passport saved to your verified account.'
            : 'Opportunity Passport saved on this device (sign in to sync across devices).'
        );
        return;
      }

      const userRef = doc(db, 'users', user.uid);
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
        showToast('Opportunity Passport synced to your account.');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
      }
    },
    [profile, user, showToast]
  );

  const saveOrUpdateApplication = useCallback(
    async (
      opp: OpportunityRecord,
      stage: ApplicationStage = 'Saved',
      notes?: string,
      reminderDate?: string
    ) => {
      const appId = sanitizeId(`${user?.uid || 'guest'}_${opp.id}`);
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

      if (!user || !user.emailVerified || !auth.currentUser) {
        // Local session + localStorage persistence for anonymous visitors or Supabase Email sessions
        const record: TrackedApplication = {
          id: appId,
          userId: user?.uid || 'guest',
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
          saveGuestApplicationsToStorage(next);
          return next;
        });
        showToast(
          user && user.emailVerified
            ? `Saved "${opp.title}" under ${stage}.`
            : `"${opp.title}" updated to ${stage} (sign in to sync across devices).`
        );
        return;
      }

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
              createdBy: user.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }

          await setDoc(appRef, {
            userId: user.uid,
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
        showToast(`Saved "${opp.title}" under ${stage}.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `applications/${appId}`);
      }
    },
    [applications, user, showToast]
  );

  const removeApplication = useCallback(
    async (applicationId: string) => {
      if (!user || !user.emailVerified || !auth.currentUser) {
        setApplications((prev) => {
          const next = prev.filter((a) => a.id !== applicationId);
          saveGuestApplicationsToStorage(next);
          return next;
        });
        showToast('Removed from tracker.');
        return;
      }
      try {
        await deleteDoc(doc(db, 'applications', applicationId));
        showToast('Removed from your Application Tracker.');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `applications/${applicationId}`);
      }
    },
    [user, showToast]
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
      if (!user || !user.emailVerified) {
        openAuthModal({
          mode: 'login',
          method: 'google',
          context: {
            intentLabel:
              'Sign in with a verified account to submit or publish an opportunity to the verification queue.',
          },
        });
        showToast('Sign in with a verified account to submit or publish an opportunity.');
        return;
      }

      const oppId = sanitizeId(`opp-${Date.now()}`);
      const status = isAdmin && publishDirectly ? 'published' : 'pending_review';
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
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        await setDoc(doc(db, 'opportunities', oppId), payload);
        showToast(
          status === 'published'
            ? `Published "${payload.title}" to public Opportunity Radar.`
            : `Submitted "${payload.title}" to the verification queue.`
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `opportunities/${oppId}`);
      }
    },
    [user, isAdmin, openAuthModal, showToast]
  );

  const moderateOpportunity = useCallback(
    async (oppId: string, newStatus: 'published' | 'pending_review' | 'expired') => {
      if (!user || !isAdmin) {
        showToast('Only authorized administrators can change publication status.');
        return;
      }

      try {
        await updateDoc(doc(db, 'opportunities', oppId), {
          status: newStatus,
          lastChecked: '2026-11-01 Verified',
          updatedAt: serverTimestamp(),
        });
        showToast(`Opportunity status updated to ${newStatus}.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `opportunities/${oppId}`);
      }
    },
    [user, isAdmin, showToast]
  );

  const submitIssueReport = useCallback(
    async (opp: OpportunityRecord, reason: ReportReason, details: string) => {
      if (!user || !user.emailVerified) {
        openAuthModal({
          mode: 'login',
          method: 'google',
          context: {
            intentLabel: `Sign in to submit a verification report for "${opp.title}".`,
          },
        });
        showToast('Sign in to submit a verification report.');
        return;
      }

      const reportId = sanitizeId(`rep-${Date.now()}`);
      try {
        await setDoc(doc(db, 'reports', reportId), {
          reporterId: user.uid,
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
    [user, openAuthModal, showToast]
  );

  const resolveIssueReport = useCallback(
    async (
      reportId: string,
      status: 'resolved' | 'dismissed',
      resolutionNotes: string
    ) => {
      if (!user || !isAdmin) {
        showToast('Administrator privileges required to resolve reports.');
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
    [user, isAdmin, showToast]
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

      if (!persistToFirestore || !user || !isAdmin) {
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
            createdBy: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        showToast(`Verified and published "${opp.title}" to Firestore & Opportunity Radar.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `opportunities/${oppId}`);
      }
    },
    [user, isAdmin, showToast]
  );

  const removeDemoOpportunitiesFromRadar = useCallback(() => {
    setOpportunities((prev) => prev.filter((o) => !o.isDemoData));
    showToast('Reset Demo Workflow: Removed synthetic Demo Data listings from Opportunity Radar.');
  }, [showToast]);

  return (
    <FirebaseContext.Provider
      value={{
        user,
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
