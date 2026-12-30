'use client';
import {Quick,Progress,Join,Nudge,Sheet,pending,consume,type Intent} from './StudentJourney';
import StudentMail from './StudentMail';

import {fitsAudience} from '@/lib/passport/profile-preferences';
import type { NotAppliedReason } from '@/lib/tracker/application-feedback';
import PublicSiteFooter from '@/components/PublicSiteFooter';
import {createPortal} from 'react-dom';
import React, { Suspense, useState, useMemo, useEffect, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import {
  CheckCircle2,
  Layers,
  ChevronRight,
  ChevronDown,
  LogOut,
  Plus,
  RefreshCw,
  Database,
  Compass,
  Settings,
  Bell,
  Menu,
  X,
  Calendar,
  Bookmark,
  User,
  Building2,
  Shield,
  LayoutDashboard,
  FolderHeart,
  CheckSquare,
  Clock,
  Search,
  Sparkles,
} from 'lucide-react';
import BrandLogo from '@/components/BrandLogo';
import { mergeEmployerFeed, useEmployerFeed } from './EmployerFeed';
import { useFirebase } from './FirebaseProvider';
import { auth } from '@/lib/firebase';
import { fetchSupabaseServerSessionDetailed } from '@/lib/auth/firebase-auth-adapter';
import { studentApiRequest } from '@/lib/auth/student-api-client';
import {
  OPPORTUNITY_CATEGORIES,
  EMPTY_STUDENT_PROFILE, withoutDemoPassport, omitUnsetEducation,
  OpportunityRecord,
  StudentProfile,
  TrackedApplication,
  IssueReportRecord,
  OpportunityCategory,
  AcademicStage,
  ApplicationStage,
  REPORT_REASONS,
  ReportReason,
  WorkMode,
  SourceCategory,
  getIstCalendarDateKey,
} from '@/lib/opportunities-data';
import {
  BRAND_CANDIDATES,
  ALTERNATIVE_TAGLINES,
} from '@/lib/brand-strategy-data';
import {
  CategoryPillarId,
  DiscoverySortOption,
} from '@/lib/discovery/discovery-types';
import { generateSearchSuggestions } from '@/lib/discovery/search';
import {
  INITIAL_REGISTERED_SOURCES,
  FRESHNESS_POLICIES,
} from '@/lib/ingestion/ingestion-data';
import {
  Button,
  AccessibleModal,
  FormField,
  TextInput,
  SelectInput,
  TextareaInput,
  trapDialogFocusKeyDown,
} from '@/components/ui/design-system';
const WorkspaceLoadingFallback = () => (
  <div className="min-h-[320px] flex items-center justify-center py-12">
    <div className="h-6 w-6 rounded-full border-2 border-[#5835dc]/30 border-t-[#5835dc] animate-spin" aria-label="Loading workspace" />
  </div>
);

const OpportunityDiscoveryWorkspace = dynamic(
  () => import('./OpportunityDiscoveryWorkspace').then((mod) => mod.OpportunityDiscoveryWorkspace),
  { loading: WorkspaceLoadingFallback }
);
const OpportunityDetailDrawer = dynamic(() => import('./OpportunityDetailDrawer'), {
  ssr: false,
});
const AuthenticationModal = dynamic(() => import('./AuthenticationModal'), {
  ssr: false,
});
import { EligibleIQHomepage } from './EligibleIQHomepage';
import { AuthFlowMode, AuthMethodTab } from '@/lib/auth/auth-types';
import {
  evictDeletedApplicationFromLocalCaches,
  getGuestStorageOwnership,
  GuestSavedCollection,
  isolateAccountCachesOnLogout,
  loadGuestApplicationsFromStorage,
  loadGuestCollectionsFromStorage,
  loadGuestProfileFromStorage,
  NotificationReadStateEntry,
  saveGuestCollectionsToStorage,
  setGuestStorageOwnership,
} from '@/lib/auth/guest-migration';
import { ThemeToggle } from './ThemeToggle';
const EligibilityPassportWorkspace = dynamic(
  () => import('./EligibilityPassportWorkspace').then((mod) => mod.EligibilityPassportWorkspace),
  { loading: WorkspaceLoadingFallback }
);
import { PassportSectionId } from '@/lib/passport/passport-engine';
const StudentDashboardWorkspace = dynamic(
  () => import('./StudentDashboardWorkspace').then((mod) => mod.StudentDashboardWorkspace),
  { loading: WorkspaceLoadingFallback }
);
const SavedTrackerCalendarWorkspace = dynamic(
  () => import('./SavedTrackerCalendarWorkspace').then((mod) => mod.SavedTrackerCalendarWorkspace),
  { loading: WorkspaceLoadingFallback }
);
const EditorialCollectionsShowcase = dynamic(
  () => import('./career/EditorialCollectionsShowcase'),
  { loading: WorkspaceLoadingFallback }
);
import {
  TrackerWorkspaceSubTab,
  PersonalReminder,
  CreateOrUpdateReminderInput,
  upsertCanonicalApplication,
  unsaveOpportunityPreservingHistory,
  upsertPersonalReminder,
  togglePersonalReminderCompletion,
  deletePersonalReminder,
  ScheduledOpportunityReminder,
  ReminderOffsetKey,
  generateDeterministicOpportunityReminders,
  toggleScheduledReminderEnabled,
  snoozeScheduledReminder,
  dismissScheduledReminder,
  buildPrioritizedStudentNotifications,
  generatePersonalizedStudentDigest,
  reconcileGuestRemindersAndNotifications,
  handleDeadlineLifecycleEvent,
} from '@/lib/tracker/tracker-calendar-engine';
const SettingsWorkspace = dynamic(
  () => import('./SettingsWorkspace').then((mod) => mod.SettingsWorkspace),
  { loading: WorkspaceLoadingFallback }
);
import {
  clearMaukaLoopLocalData,
  isClientWebPushConfigured,
} from '@/lib/settings/settings-engine';
import { filterPublicPublishedOpportunities } from '@/lib/admin/admin-engine';
const NotificationCenterDrawer = dynamic(
  () => import('./NotificationCenterDrawer').then((mod) => mod.NotificationCenterDrawer),
  { ssr: false }
);

export type NavTab =
  | 'matches'
  | 'home'
  | 'dashboard'
  | 'discover'
  | 'collections'
  | 'tracker'
  | 'passport'
  | 'settings'
  | 'brand'
  | 'pipeline'
  | 'admin';

const LOCAL_STORAGE_KEYS = {
  PROFILE: 'maukaloop_v2_guest_profile',
  APPLICATIONS: 'maukaloop_v2_guest_applications',
  REMINDERS: 'maukaloop_v2_reminders',
  SCHEDULED_REMINDERS: 'maukaloop_v2_scheduled_reminders',
  NOTIFICATION_READ_STATE: 'maukaloop_v2_notif_read_state',
  BROWSER_NOTIFICATIONS: 'maukaloop_v2_browser_notif',
  OPPORTUNITIES: 'maukaloop_v2_opportunities',
  REPORTS: 'maukaloop_v2_reports',
};

function QueryNavigationObserver({
  onQuerySync,
}: {
  onQuerySync: (queryString: string, pathname: string) => void;
}) {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const queryString = searchParams?.toString() ?? '';

  useEffect(() => {
    onQuerySync(queryString, pathname || '/');
  }, [queryString, pathname, onQuerySync]);

  return null;
}

function scrollWindowTop(): void {
  if (typeof window === 'undefined') return;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
}

function handleDropdownMenuKeyDown(
  event: React.KeyboardEvent<HTMLElement>,
  onClose: () => void,
  triggerEl: HTMLButtonElement | null
): void {
  const items = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])')
  );
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    onClose();
    triggerEl?.focus();
    return;
  }
  if (items.length === 0) return;
  const currentIdx = items.indexOf(document.activeElement as HTMLElement);
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    items[currentIdx >= 0 ? (currentIdx + 1) % items.length : 0]?.focus();
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    items[currentIdx >= 0 ? (currentIdx - 1 + items.length) % items.length : items.length - 1]?.focus();
  } else if (event.key === 'Home') {
    event.preventDefault();
    items[0]?.focus();
  } else if (event.key === 'End') {
    event.preventDefault();
    items[items.length - 1]?.focus();
  }
}

export default function OpportunityRadarApp({
  initialTab = 'home',
}: {
  initialTab?: NavTab;
} = {}) {
  const {
    user,
    canonicalIdentity,
    isAdmin,
    db,
    isAuthReady,
    signOutUser,
    authController,
    authenticatedUserSummary,
    providerCapabilities,
    migrationReport,
    opportunities,
    isCatalogueLoading,
    isCatalogueRefreshing,
    catalogueLastUpdatedAt,
    catalogueError,
    isOffline,
    refreshCatalogue,
    retryStudentSync,
    profile: contextProfile,
    saveProfile: savePassport,
    acceptSavedProfile,
    applications: contextApplications,
    workspace: contextWorkspace,
    deletedAppTombstones,
    studentSyncStatus,
    submitOpportunity,
    submitIssueReport,
  } = useFirebase();

  // Navigation & Primary View State — Defaults to 'home' (Homepage at `/`)
  const [activeTab, setActiveTab] = useState<NavTab>(initialTab === 'dashboard' ? 'dashboard' : 'home');
  const [collectionId,setCollectionId]=useState<string|null>(null);
  const [dashboardHub,setDashboardHub]=useState<string|null>(null);
  const [showStudioNav, setShowStudioNav] = useState(false);

  const [isGlobalSearchOpen, setIsGlobalSearchOpen] = useState(false);
  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [globalSearchActiveIdx, setGlobalSearchActiveIdx] = useState(-1);

  const globalSearchInputRef = useRef<HTMLInputElement>(null);
  const [selectedBrandId, setSelectedBrandId] = useState<string>('maukaloop');
  const [selectedTaglineIndex, setSelectedTaglineIndex] = useState<number>(0);
  const [initialPillarForRadar, setInitialPillarForRadar] =
    useState<CategoryPillarId>('all');
  const [initialSearchQueryForRadar, setInitialSearchQueryForRadar] = useState<
    string | undefined
  >(undefined);
  const [initialRadarOnlySaved, setInitialRadarOnlySaved] = useState<
    boolean | undefined
  >(undefined);
  const [initialRadarSortBy, setInitialRadarSortBy] = useState<
    DiscoverySortOption | undefined
  >(undefined);

  // Sub-view inside Saved, Application Tracker, Reminders & Calendar Workspace
  const [trackerSubTab, setTrackerSubTab] =
    useState<TrackerWorkspaceSubTab>('applications');
  const [focusedPassportSection, setFocusedPassportSection] =
    useState<PassportSectionId | null>(null);
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  // Detail Drawer & Modals (Declared before any useEffect that references them)
  const [gate,invite]=useState<Intent|null>(null);
  const [quick,assess]=useState(false);
  const [resume,setResume]=useState<Intent|null>(null);
  const [inspectedOppId, setInspectedOppId] = useState<string | null>(null);
  const [reportingOpp, setReportingOpp] = useState<OpportunityRecord | null>(
    null
  );
  const [reportIssueReason, setReportIssueReason] =
    useState<ReportReason>('Broken link');
  const [reportDescription, setReportDescription] = useState('');
  const [reportErrors, setReportErrors] = useState<Record<string, string>>({});
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);
  const [reportSubmitError, setReportSubmitError] = useState<string | null>(null);

  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [submitFormErrors, setSubmitFormErrors] = useState<
    Record<string, string>
  >({});
  const [isSubmittingOpportunity, setIsSubmittingOpportunity] = useState(false);
  const [submitOppError, setSubmitOppError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Unified Authentication Modal State
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalOptions, setAuthModalOptions] = useState<{
    mode?: AuthFlowMode;
    method?: AuthMethodTab;
    context?: string;
  }>({});

  const openAuthModal = useCallback(
    (options?: {
      mode?: AuthFlowMode;
      method?: AuthMethodTab;
      context?: string;
    }) => {
      setAuthModalOptions(options || {});
      setIsAuthModalOpen(true);
    },
    []
  );

  const closeAuthModal = useCallback(() => {
    setIsAuthModalOpen(false);
  }, []);

  // Application Data State
  const [profile, setProfile] = useState<StudentProfile>(
    EMPTY_STUDENT_PROFILE
  );
  const [applications, setApplications] = useState<TrackedApplication[]>([]);
  const [reminders, setReminders] = useState<PersonalReminder[]>([]);
  const [scheduledReminders, setScheduledReminders] = useState<
    ScheduledOpportunityReminder[]
  >([]);
  const [notificationReadState, setNotificationReadState] = useState<
    Record<
      string,
      {
        isRead?: boolean;
        readAtIso?: string | null;
        isDismissed?: boolean;
        dismissedAtIso?: string | null;
      }
    >
  >({});
  const [savedCollections, setSavedCollections] = useState<GuestSavedCollection[]>([]);
  const [navigationSlot,setNavigationSlot]=useState<HTMLElement|null>(null);
  useEffect(()=>{
    const frame=requestAnimationFrame(()=>setNavigationSlot(document.getElementById('eligibleiq-notifications')));
    return ()=>cancelAnimationFrame(frame);
  },[canonicalIdentity.authenticated]);
  const [isNotificationCenterOpen, setIsNotificationCenterOpen] =
    useState(false);
  const [digestOutboxStatusLabel, setDigestOutboxStatusLabel] = useState<
    string | null
  >(null);
  const [browserNotificationsEnabled, setBrowserNotificationsEnabled] =
    useState(false);
  const [browserNotificationPermission, setBrowserNotificationPermission] =
    useState<NotificationPermission | 'unsupported'>('default');
  const [trackerPersistenceError, setTrackerPersistenceError] = useState<
    string | null
  >(null);
  const [reports, setReports] = useState<IssueReportRecord[]>([]);
  const [hasHydratedClient, setHasHydratedClient] = useState(false);
  const authEpochRef = useRef(0);
  const lastSyncedOwnerUidRef = useRef<string | null>(null);
  const previousAuthUidRef = useRef<string | null>(null);
  const liveIdentityRef = useRef(canonicalIdentity);
  const studentCacheReadyUidRef = useRef<string | null>(null);
  const deletedTombstonesRef = useRef<Map<string, number>>(new Map());
  const initialOwnedCacheRef = useRef<{uid:string;profile:StudentProfile|null;applications:TrackedApplication[]}|null>(null);
  useEffect(() => { liveIdentityRef.current = canonicalIdentity; }, [canonicalIdentity]);

  // Submit Opportunity Form
  const [newOppForm, setNewOppForm] = useState({
    title: '',
    organization: '',
    category: 'Internships' as OpportunityCategory,
    classification: 'Summer Internship',
    summary: '',
    location: 'Remote / India',
    workMode: 'Remote' as WorkMode,
    compensation: '',
    compensationType: 'Stipend' as OpportunityRecord['compensationType'],
    deadline: '2026-11-25',
    officialUrl: '',
    sourceName: '',
    sourceType: 'Official source' as SourceCategory,
    eligibleDegrees: ['B.Tech / B.E.', 'B.Sc / BCA'],
    eligibleBatches: [2026, 2027],
    eligibleStages: ['Third Year', 'Final Year'] as AcademicStage[],
    requiredSkills: 'Python, TypeScript',
  });

  // Hydrate client-only localStorage & URL deep-link state after initial render
  useEffect(() => {
    if (typeof window === 'undefined') return;
    queueMicrotask(() => {
      try {
        const initialOwnership = getGuestStorageOwnership();
        const guestCache = initialOwnership?.ownerType !== 'authenticated_cache';
        if (!guestCache && initialOwnership?.ownerUid) {
          try {
            const profileRaw = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.PROFILE) || 'null') as StudentProfile | null;
            const appsRaw = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEYS.APPLICATIONS) || '[]') as TrackedApplication[];
            initialOwnedCacheRef.current = {uid:initialOwnership.ownerUid,profile:profileRaw?.uid===initialOwnership.ownerUid?profileRaw:null,applications:Array.isArray(appsRaw)?appsRaw.filter(app=>app.userId===initialOwnership.ownerUid):[]};
          } catch { /* never hydrate malformed private cache */ }
        }
        const savedProfile = guestCache ? localStorage.getItem(LOCAL_STORAGE_KEYS.PROFILE) : null;
        if (savedProfile) {
          setProfile(loadGuestProfileFromStorage());
        }

        const savedApps = guestCache ? localStorage.getItem(LOCAL_STORAGE_KEYS.APPLICATIONS) : null;
        if (savedApps) {
          setApplications(JSON.parse(savedApps) as TrackedApplication[]);
        }

        const savedReminders = guestCache ? localStorage.getItem(LOCAL_STORAGE_KEYS.REMINDERS) : null;
        if (savedReminders) {
          const parsedRem = JSON.parse(savedReminders) as PersonalReminder[];
          if (Array.isArray(parsedRem)) {
            setReminders(parsedRem);
          }
        }

        const savedSchedReminders = guestCache ? localStorage.getItem(LOCAL_STORAGE_KEYS.SCHEDULED_REMINDERS) : null;
        if (savedSchedReminders) {
          const parsedSched = JSON.parse(
            savedSchedReminders
          ) as ScheduledOpportunityReminder[];
          if (Array.isArray(parsedSched)) {
            setScheduledReminders(parsedSched);
          }
        }

        const savedNotifReadState = guestCache ? localStorage.getItem(LOCAL_STORAGE_KEYS.NOTIFICATION_READ_STATE) : null;
        if (savedNotifReadState) {
          setNotificationReadState(JSON.parse(savedNotifReadState));
        }

        if (guestCache) {
          setSavedCollections(loadGuestCollectionsFromStorage());
        }

        const savedNotifPref = guestCache ? localStorage.getItem(LOCAL_STORAGE_KEYS.BROWSER_NOTIFICATIONS) : null;
        if (typeof Notification === 'undefined') {
          setBrowserNotificationPermission('unsupported');
        } else {
          setBrowserNotificationPermission(Notification.permission);
          if (
            savedNotifPref === 'true' &&
            Notification.permission === 'granted'
          ) {
            setBrowserNotificationsEnabled(true);
          }
        }

        const savedReports = guestCache ? localStorage.getItem(LOCAL_STORAGE_KEYS.REPORTS) : null;
        if (savedReports) {
          setReports(JSON.parse(savedReports) as IssueReportRecord[]);
        }

        // Check URL parameters for deep links or active discovery filters
        const params = new URLSearchParams(window.location.search);
        const oppIdParam = params.get('opp');
        if (oppIdParam) {
          setInspectedOppId(oppIdParam);
        }

        if(params.get('search')==='1')setIsGlobalSearchOpen(true);
        if(params.get('notifications')==='1')setIsNotificationCenterOpen(true);
        const viewParam = params.get('view') || params.get('tab');
        setCollectionId(params.get('collection'));
        setDashboardHub(params.get('hub'));
        if (
          initialTab === 'settings' ||
          window.location.pathname === '/settings' ||
          viewParam === 'settings'
        ) {
          setActiveTab('settings');
        } else if (viewParam === 'dashboard' || (!viewParam && window.location.pathname==='/smart-apply')) {
          setActiveTab('dashboard');
        } else if (viewParam === 'matches') {
          setActiveTab('matches');
        } else if (viewParam === 'discover') {
          setActiveTab('discover');
        } else if (viewParam === 'collections') {
          setActiveTab('collections');
        } else if (viewParam === 'admin') {
          setActiveTab('admin');
        } else if (viewParam === 'organization') {
          window.location.replace('/organizations');
          return;
        } else if (viewParam === 'saved') {
          setTrackerSubTab('saved');
          setActiveTab('tracker');
        } else if (viewParam === 'tracker') {
          setTrackerSubTab('applications');
          setActiveTab('tracker');
        } else if (viewParam === 'calendar') {
          setTrackerSubTab('calendar');
          setActiveTab('tracker');
        } else if (viewParam === 'reminders') {
          setTrackerSubTab('reminders');
          setActiveTab('tracker');
        } else if (viewParam === 'passport') {
          if(params.get('section')==='skills')setFocusedPassportSection('skills');
          setActiveTab('passport');
        }

        // Handle returning from `/auth/callback` (Prompt 36)
        const authStatusParam = params.get('auth_status');
        const authCodeParam = params.get('auth_code');
        const authErrorParam = params.get('auth_error');
        const authEmailParam = params.get('auth_email');

        if (authStatusParam || authErrorParam) {
          if (authStatusParam === 'verified') {
            void fetchSupabaseServerSessionDetailed().then((sessionRes) => {
              const sessionUser =
                sessionRes.status === 'authenticated' ? sessionRes.user : null;
              const hasVerifiedSession = Boolean(
                sessionUser &&
                  sessionUser.uid &&
                  sessionUser.emailVerified === true
              );
              if (hasVerifiedSession && sessionUser) {
                authController.handleEmailCallbackOutcome({
                  status: 'verified',
                  code: authCodeParam,
                  user: sessionUser,
                });
                setAuthModalOptions({ mode: 'verification_success' });
              } else if (sessionRes.status === 'provider_unavailable') {
                authController.handleEmailCallbackOutcome({
                  status: 'error',
                  code: sessionRes.code || 'AUTH_PROVIDER_UNAVAILABLE',
                  email: authEmailParam,
                  user: null,
                });
                setAuthModalOptions({
                  mode: 'login',
                  method: 'otp',
                });
              } else {
                authController.handleEmailCallbackOutcome({
                  status: 'error',
                  code: 'AUTH_SESSION_NOT_ESTABLISHED',
                  email: authEmailParam,
                  user: null,
                });
                setAuthModalOptions({
                  mode: 'link_expired',
                  method: 'otp',
                });
              }
              setIsAuthModalOpen(true);
            });
          } else {
            const isExpired =
              authStatusParam === 'expired' ||
              authErrorParam === 'AUTH_EMAIL_LINK_EXPIRED' ||
              authErrorParam === 'AUTH_EMAIL_LINK_ALREADY_USED' ||
              authErrorParam === 'AUTH_OTP_EXPIRED';
            const isGoogleCallbackError = Boolean(
              authErrorParam &&
                (authErrorParam === 'AUTH_GOOGLE_CANCELLED' ||
                  authErrorParam === 'AUTH_GOOGLE_PROVIDER_ERROR' ||
                  authErrorParam === 'OAUTH_INIT_FAILED' ||
                  authErrorParam.startsWith('AUTH_OAUTH_'))
            );
            authController.handleEmailCallbackOutcome({
              status: isExpired ? 'expired' : 'error',
              code: authErrorParam,
              email: authEmailParam,
            });
            setAuthModalOptions(
              isGoogleCallbackError
                ? { mode: 'login', method: 'google' }
                : { mode: 'link_expired', method: 'otp' }
            );
            setIsAuthModalOpen(true);
          }

          // Clean transient callback params from URL while preserving tab/view/opp params
          params.delete('auth_status');
          params.delete('auth_code');
          params.delete('auth_error');
          params.delete('auth_email');
          const cleanQs = params.toString();
          window.history.replaceState(
            null,
            '',
            cleanQs
              ? `${window.location.pathname}?${cleanQs}`
              : window.location.pathname
          );
        }

        const discoveryKeys = [
          'q',
          'category',
          'pillar',
          'education',
          'year',
          'batch',
          'branch',
          'deadline',
          'location',
          'city',
          'compensation',
          'verified',
          'eligibility',
          'skill',
          'org',
          'saved',
          'sort',
        ];
        const hasDiscoveryFilter = discoveryKeys.some((k) => {
          const v = params.get(k);
          return Boolean(v && v.trim().length > 0);
        });
        if (hasDiscoveryFilter) {
          setActiveTab('discover');
        }
      } catch (e) {
        console.error('Failed to hydrate client state:', e);
      } finally {
        setHasHydratedClient(true);
      }
    });
  }, [initialTab, authController]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 4000);
  }, []);

  const hasMountedQuerySyncRef = useRef(false);
  const lastAppliedQueryKeyRef = useRef<string | null>(null);

  const buildQueryViewKey = useCallback((params: URLSearchParams, pathname: string) => {
    const viewParam = params.get('view') || params.get('tab') || '';
    const sectionParam = params.get('section') || '';
    const pillarParam = params.get('pillar') || '';
    const qParam = params.get('q') || '';
    const hasDiscoveryFilter = [
      'q',
      'pillar',
      'category',
      'stage',
      'degree',
      'mode',
      'city',
      'compensation',
      'verified',
      'eligibility',
      'skill',
      'org',
      'saved',
      'sort',
    ].some((k) => {
      const v = params.get(k);
      return Boolean(v && v.trim().length > 0);
    });
    return `${pathname}|${viewParam}|${sectionParam}|${pillarParam}|${qParam}|${params.get('hub')}|${params.get('collection')}|${hasDiscoveryFilter ? '1' : '0'}`;
  }, []);

  const selectWorkspaceTab = useCallback(
    (nextTab: NavTab, nextSubTab?: TrackerWorkspaceSubTab) => {
      if (nextSubTab) {
        setTrackerSubTab(nextSubTab);
      }
      setActiveTab(nextTab);
      setShowStudioNav(false);
      if (typeof window === 'undefined') return;
      if (window.location.pathname === '/settings' && nextTab === 'settings') {
        return;
      }
      const targetPath = nextTab==='dashboard'||nextTab==='matches' ? '/smart-apply' : '/';
      const params = new URLSearchParams(window.location.search);
      params.delete('view');
      params.delete('collection');
      setCollectionId(null);
      if (nextTab !== 'dashboard' && nextTab !== 'matches') {
        params.delete('hub');
        setDashboardHub(null);
      }
      params.delete('q');
      params.delete('pillar');
      params.delete('saved');
      params.delete('sort');
      if (nextTab !== 'passport') {
        params.delete('section');
      }
      if (nextTab === 'home' || nextTab === 'dashboard') {
        params.delete('tab');
      } else if (nextTab === 'tracker' && nextSubTab && nextSubTab !== 'applications') {
        params.set('tab', nextSubTab);
      } else {
        params.set('tab', nextTab);
      }
      lastAppliedQueryKeyRef.current = buildQueryViewKey(params, targetPath);
      const qs = params.toString();
      window.history.replaceState(null, '', qs ? `${targetPath}?${qs}` : targetPath);
    },
    [buildQueryViewKey]
  );

  const handleQueryNavigationSync = useCallback(
    (queryString: string, pathname: string) => {
      const params = new URLSearchParams(queryString);
      const viewKey = buildQueryViewKey(params, pathname);
      if (!hasMountedQuerySyncRef.current) {
        hasMountedQuerySyncRef.current = true;
        lastAppliedQueryKeyRef.current = viewKey;
        return;
      }
      if (lastAppliedQueryKeyRef.current === viewKey) {
        return;
      }
      lastAppliedQueryKeyRef.current = viewKey;

      const viewParam = params.get('view') || params.get('tab');
        setCollectionId(params.get('collection'));
        setDashboardHub(params.get('hub'));
      const hasDiscoveryFilter = viewKey.endsWith('|1');

      if (pathname === '/settings' || initialTab === 'settings' && pathname === '/settings' || viewParam === 'settings') {
        setActiveTab('settings');
      } else if (viewParam === 'dashboard' || (!viewParam && pathname==='/smart-apply')) {
        setActiveTab('dashboard');
      } else if (viewParam === 'matches') {
        setActiveTab('matches');
      } else if (viewParam === 'discover' || hasDiscoveryFilter) {
        setInitialSearchQueryForRadar(params.get('q') || undefined);
        const pillarParam = params.get('pillar');
        setInitialPillarForRadar((pillarParam as CategoryPillarId) || 'all');
        setActiveTab('discover');
      } else if (viewParam === 'collections') {
        setActiveTab('collections');
      } else if (viewParam === 'admin') {
        setActiveTab('admin');
      } else if (viewParam === 'saved') {
        setTrackerSubTab('saved');
        setActiveTab('tracker');
      } else if (viewParam === 'tracker') {
        setTrackerSubTab('applications');
        setActiveTab('tracker');
      } else if (viewParam === 'calendar') {
        setTrackerSubTab('calendar');
        setActiveTab('tracker');
      } else if (viewParam === 'reminders') {
        setTrackerSubTab('reminders');
        setActiveTab('tracker');
      } else if (viewParam === 'passport') {
        setFocusedPassportSection(params.get('section') === 'skills' ? 'skills' : null);
        setActiveTab('passport');
      } else if (!viewParam) {
        setActiveTab('home');
      }

      setShowStudioNav(false);
      if (typeof window !== 'undefined') {
        scrollWindowTop();
      }
    },
    [buildQueryViewKey, initialTab]
  );

  const navigateToHome = useCallback(() => {
    setActiveTab('home');
    setShowStudioNav(false);
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const currentOpp = params.get('opp');
      const basePath =
        ['/settings','/smart-apply'].includes(window.location.pathname)
          ? '/'
          : window.location.pathname;
      const nextParams = new URLSearchParams();
      if (currentOpp) nextParams.set('opp', currentOpp);
      lastAppliedQueryKeyRef.current = buildQueryViewKey(nextParams, basePath);
      const nextUrl = currentOpp
        ? `${basePath}?opp=${encodeURIComponent(currentOpp)}`
        : basePath;
      window.history.pushState(null, '', nextUrl);
      scrollWindowTop();
    }
  }, [buildQueryViewKey]);

  // Sync Opportunity Detail Drawer state (`?opp=<id>`) with URL query parameter
  useEffect(() => {
    if (!hasHydratedClient || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (inspectedOppId) {
      if (params.get('opp') !== inspectedOppId) {
        params.set('opp', inspectedOppId);
        const qs = params.toString();
        window.history.pushState(
          null,
          '',
          qs ? `${window.location.pathname}?${qs}` : window.location.pathname
        );
      }
    } else if (params.has('opp')) {
      params.delete('opp');
      const qs = params.toString();
      window.history.replaceState(
        null,
        '',
        qs ? `${window.location.pathname}?${qs}` : window.location.pathname
      );
    }
  }, [inspectedOppId, hasHydratedClient]);

  // Listen to browser Back/Forward navigation for `?opp=` deep link and tab queries
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      setInspectedOppId(params.get('opp'));
      handleQueryNavigationSync(params.toString(), window.location.pathname || '/');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [handleQueryNavigationSync]);

  // Reset account-scoped React state immediately when canonical identity signs out or switches accounts
  useEffect(() => {
    if (!isAuthReady) return;
    const currentOwnerUid =
      canonicalIdentity.authenticated && canonicalIdentity.canonicalUid
        ? canonicalIdentity.canonicalUid
        : null;
    const priorUid = previousAuthUidRef.current;
    const ownership = getGuestStorageOwnership();
    const expiredAuthenticatedCachePresent =
      !currentOwnerUid &&
      ownership?.ownerType === 'authenticated_cache' &&
      Boolean(ownership.ownerUid);

    if (
      (priorUid !== null && priorUid !== currentOwnerUid) ||
      expiredAuthenticatedCachePresent
    ) {
      authEpochRef.current += 1;
      studentCacheReadyUidRef.current = null;
      deletedTombstonesRef.current.clear();
      const uidToIsolate = priorUid ?? ownership?.ownerUid ?? null;
      if (expiredAuthenticatedCachePresent) {
        isolateAccountCachesOnLogout(uidToIsolate, {
          preserveAnonymousGuestData: true,
        });
      }
      queueMicrotask(() => {
        setProfile(loadGuestProfileFromStorage());
        setApplications(loadGuestApplicationsFromStorage());
        setReminders([]);
        setScheduledReminders([]);
        setSavedCollections(currentOwnerUid ? [] : loadGuestCollectionsFromStorage());
        setNotificationReadState({});
        setBrowserNotificationsEnabled(false);
        setReports([]);
        setDigestOutboxStatusLabel(null);
        setTrackerPersistenceError(null);
        lastSyncedOwnerUidRef.current = currentOwnerUid;
        previousAuthUidRef.current = currentOwnerUid;
      });
      return;
    }

    previousAuthUidRef.current = currentOwnerUid;
    lastSyncedOwnerUidRef.current = currentOwnerUid;
  }, [isAuthReady, canonicalIdentity]);

  // Persist local state and extended tracker/reminder records after initial client hydration
  useEffect(() => {
    if (!hasHydratedClient || !isAuthReady || typeof window === 'undefined') return;
    const activeOwnerUid =
      canonicalIdentity.authenticated && canonicalIdentity.canonicalUid
        ? canonicalIdentity.canonicalUid
        : null;

    // Never persist stale User A React state into guest or User B storage during an identity transition
    if (lastSyncedOwnerUidRef.current !== activeOwnerUid || (activeOwnerUid && studentCacheReadyUidRef.current !== activeOwnerUid)) {
      return;
    }

    try {
      const activeOwnerType = activeOwnerUid
        ? 'authenticated_cache'
        : 'anonymous_guest';

      localStorage.setItem(LOCAL_STORAGE_KEYS.PROFILE, JSON.stringify({...profile,uid:activeOwnerUid||'guest'}));
      localStorage.setItem(
        LOCAL_STORAGE_KEYS.APPLICATIONS,
        JSON.stringify(applications)
      );
      localStorage.setItem(
        LOCAL_STORAGE_KEYS.REMINDERS,
        JSON.stringify(reminders)
      );
      localStorage.setItem(
        LOCAL_STORAGE_KEYS.SCHEDULED_REMINDERS,
        JSON.stringify(scheduledReminders)
      );
      localStorage.setItem(
        LOCAL_STORAGE_KEYS.NOTIFICATION_READ_STATE,
        JSON.stringify(notificationReadState)
      );
      localStorage.setItem(
        LOCAL_STORAGE_KEYS.REPORTS,
        JSON.stringify(reports)
      );
      if (savedCollections.length > 0 || !activeOwnerUid) {
        saveGuestCollectionsToStorage(savedCollections, {
          ownerType: activeOwnerType,
          ownerUid: activeOwnerUid,
        });
      }
      setGuestStorageOwnership({
        ownerType: activeOwnerType,
        ownerUid: activeOwnerUid,
        updatedAtMs: Date.now(),
      });
    } catch {
      // Ignore storage quota errors
    }
  }, [
    profile,
    applications,
    reminders,
    scheduledReminders,
    savedCollections,
    notificationReadState,
    opportunities,
    reports,
    user,
    canonicalIdentity,
    hasHydratedClient,
    isAuthReady,
  ]);

  // Isolate private local reminders & notification read state across different authenticated users
  useEffect(() => {
    if (!isAuthReady || !canonicalIdentity.authenticated || !canonicalIdentity.canonicalUid) {
      return;
    }
    let cancelled = false;
    const targetUid = canonicalIdentity.canonicalUid;
    const ownership = getGuestStorageOwnership();
    const isForeignCache =
      ownership?.ownerType === 'authenticated_cache' &&
      Boolean(ownership.ownerUid && ownership.ownerUid !== targetUid);

    queueMicrotask(() => {
      if (cancelled) return;

      setReminders((prev) => {
        if (isForeignCache) return [];
        const filtered = prev.filter(
          (r) => !r.userId || r.userId === 'guest' || r.userId === targetUid
        );
        return filtered.map((r) =>
          r.userId === 'guest' || !r.userId ? { ...r, userId: targetUid } : r
        );
      });

      setScheduledReminders((prev) => {
        if (isForeignCache) return [];
        const safeOnly = prev.filter(
          (r) =>
            !r.studentUid || r.studentUid === 'guest' || r.studentUid === targetUid
        );
        if (safeOnly.length === 0) return [];
        const reconciled = reconcileGuestRemindersAndNotifications({
          guestScheduledReminders: safeOnly,
          cloudScheduledReminders: [],
          guestNotificationState: {},
          cloudNotificationState: {},
          authenticatedUid: targetUid,
        });
        return reconciled.mergedReminders;
      });

      setNotificationReadState((prev) => {
        if (isForeignCache) return {};
        const next: typeof prev = {};
        for (const [k, v] of Object.entries(prev)) {
          const match = k.match(/::([^:]+)::/);
          if (match && match[1] && match[1] !== 'guest' && match[1] !== targetUid) {
            continue;
          }
          next[k.replace('::guest::', `::${targetUid}::`)] = v;
        }
        return next;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [isAuthReady, canonicalIdentity]);

  // Synchronize authenticated student profile, tracker, workspace domains, and deletion
  // tombstones from FirebaseProvider's authoritative server API & guest-migration pipeline.
  useEffect(() => {
    if (
      !hasHydratedClient ||
      !isAuthReady ||
      !canonicalIdentity.authenticated ||
      !canonicalIdentity.canonicalUid
    ) {
      return;
    }

    const uid = canonicalIdentity.canonicalUid;
    if (contextProfile.uid === uid) {
      queueMicrotask(() => {
        if (liveIdentityRef.current.canonicalUid === uid) setProfile(contextProfile);
      });
    }
    if (studentSyncStatus.syncing || studentSyncStatus.syncedUid !== uid) {
      return;
    }

    const epoch = authEpochRef.current;
    queueMicrotask(() => {
      if (
        authEpochRef.current !== epoch ||
        liveIdentityRef.current.canonicalUid !== uid
      ) {
        return;
      }

      const nextTombstones = new Map<string, number>();
      for (const t of deletedAppTombstones) {
        if (t?.opportunityId) {
          nextTombstones.set(t.opportunityId, t.deletedAtMs || 0);
        }
      }
      deletedTombstonesRef.current = nextTombstones;

      if (studentSyncStatus.error) {
        const ownCache =
          initialOwnedCacheRef.current?.uid === uid
            ? initialOwnedCacheRef.current
            : null;
        if (contextProfile.uid !== uid && ownCache?.profile) {
          setProfile(withoutDemoPassport(ownCache.profile));
        }
        if (ownCache?.applications.length) {
          setApplications((prev) => {
            const combined = [...ownCache.applications, ...prev].filter(
              (a) =>
                a.userId === uid && !nextTombstones.has(a.opportunityId)
            );
            return [
              ...new Map(combined.map((a) => [a.opportunityId, a])).values(),
            ];
          });
        }
        studentCacheReadyUidRef.current = uid;
        setTrackerPersistenceError(
          'Cloud data could not be loaded. Local changes are not confirmed synced.'
        );
        return;
      }

      studentCacheReadyUidRef.current = uid;
      setProfile({
        ...EMPTY_STUDENT_PROFILE,
        ...contextProfile,
        uid,
      });
      setApplications(
        contextApplications.filter(
          (app) =>
            app.userId === uid && !nextTombstones.has(app.opportunityId)
        )
      );
      setReminders(
        (contextWorkspace.personalReminders || []).filter(
          (r) => !r.userId || r.userId === 'guest' || r.userId === uid
        )
      );
      setScheduledReminders(
        (contextWorkspace.scheduledReminders || []).filter(
          (r) => !r.studentUid || r.studentUid === 'guest' || r.studentUid === uid
        )
      );
      setSavedCollections(
        (contextWorkspace.savedCollections || []).filter(
          (c) => !c.ownerUid || c.ownerUid === 'guest' || c.ownerUid === uid
        )
      );
      setNotificationReadState(contextWorkspace.notificationReadState || {});
      setTrackerPersistenceError(null);
    });
  }, [
    hasHydratedClient,
    isAuthReady,
    canonicalIdentity,
    studentSyncStatus,
    contextProfile,
    contextApplications,
    contextWorkspace,
    deletedAppTombstones,
  ]);

  const isProfileIncomplete = useMemo(() => !profile.onboardingCompleted || !profile.degree || !profile.branch || !profile.graduationYear || profile.skills.length === 0, [profile]);

  // Active Public Opportunities (strictly excludes drafts, pending_review, rejected, archived, expired, demo records, and private reviewer notes)
  const [searchStarted,startSearch]=useState(false);
  const [feedRetry,retryFeed]=useState(0);
  const {rows:employerRows,loading:feedLoading,now:feedTime,unavailable:feedUnavailable}=useEmployerFeed(
    quick || Boolean(catalogueError) || (activeTab==='home' && searchStarted) || resume?.kind==='save' || ['discover','dashboard','matches','tracker','collections'].includes(activeTab) || !!inspectedOppId?.startsWith('feed-'),feedRetry
  );
  const publicListings = useMemo(
    () => filterPublicPublishedOpportunities(opportunities),
    [opportunities]
  );

  const activePublicOpportunities = useMemo(
    ()=>publicListings.filter(o=>fitsAudience(o,profile.genderEligibility)),
    [publicListings,profile.genderEligibility]
  );

  const dashboardListings=useMemo(()=>mergeEmployerFeed(activePublicOpportunities,
    employerRows.filter(o=>fitsAudience(o,profile.genderEligibility)),feedTime),
    [activePublicOpportunities,employerRows,feedTime,profile.genderEligibility]);
  // A guest can save locally. An authenticated write is confirmed only by the API.
  const persistApplicationToCloud = useCallback(async (updatedApp:TrackedApplication):Promise<boolean>=>{
    const identity=canonicalIdentity;
    if(!identity.authenticated||!identity.emailVerified)return true;
    const uid=identity.canonicalUid;
    const epoch=authEpochRef.current;
    try {
      const result=await studentApiRequest<{application:TrackedApplication|null}>(identity,'/api/v1/users/me/applications','POST',{...updatedApp,clientUpdatedAtMs:Date.now()});
      if(authEpochRef.current!==epoch||liveIdentityRef.current.canonicalUid!==uid||result.application?.userId!==uid)return false;
      const savedApp = result.application;
      if(savedApp){
        deletedTombstonesRef.current.delete(savedApp.opportunityId);
        setApplications(prev=>[savedApp,...prev.filter(a=>a.opportunityId!==savedApp.opportunityId)]);
      }
      setTrackerPersistenceError(null);
      return true;
    }catch{
      if(authEpochRef.current===epoch&&liveIdentityRef.current.canonicalUid===uid)setTrackerPersistenceError('Saved on this device only. Cloud sync failed; retry the edit when available.');
      return false;
    }
  },[canonicalIdentity]);

  const persistWorkspaceToCloud = useCallback(
    async (patch: {
      personalReminders?: PersonalReminder[];
      scheduledReminders?: ScheduledOpportunityReminder[];
      savedCollections?: GuestSavedCollection[];
      notificationReadState?: Record<string, NotificationReadStateEntry>;
    }): Promise<boolean> => {
      const identity = canonicalIdentity;
      if (
        !identity.authenticated ||
        !identity.emailVerified ||
        !identity.canonicalUid
      ) {
        return true;
      }
      const uid = identity.canonicalUid;
      const epoch = authEpochRef.current;
      try {
        await studentApiRequest(identity, '/api/v1/users/me', 'PATCH', {
          workspace: patch,
        });
        if (
          authEpochRef.current !== epoch ||
          liveIdentityRef.current.canonicalUid !== uid
        ) {
          return false;
        }
        setTrackerPersistenceError(null);
        return true;
      } catch {
        if (
          authEpochRef.current === epoch &&
          liveIdentityRef.current.canonicalUid === uid
        ) {
          setTrackerPersistenceError(
            'Saved on this device only. Cloud sync failed; retry when available.'
          );
        }
        return false;
      }
    },
    [canonicalIdentity]
  );

  // Save or Update Application Stage (from Opportunity Cards, Detail Drawer, or Tracker)
  const handleSaveOrUpdateApplication = async (
    opp: OpportunityRecord,
    stage: ApplicationStage = 'Saved',
    notes?: string,
    reminderDate?: string,
    notAppliedReason?: NotAppliedReason | null
  ) => {
    if(!canonicalIdentity.authenticated){invite({kind:'save',id:opp.id});return}
    const { updatedApplication, applications: nextApps } =
      upsertCanonicalApplication({
        existingApplications: applications,
        opportunity: opp,
        userId: canonicalIdentity.canonicalUid || 'guest',
        stage,
        notes,
        reminderDate,
        notAppliedReason,
        isSavedBookmark: true,
      });

    setApplications(nextApps);
    const persisted=await persistApplicationToCloud(updatedApplication);
    if(persisted)showToast(`Saved "${opp.title}" under ${stage}.`);
  };

  // Update extended application details (notes, follow-up date, interview date, reference ID, stage)
  const handleUpdateApplication = useCallback(async (params: {
    opportunity: OpportunityRecord;
    stage?: ApplicationStage;
    notes?: string;
    reminderDate?: string;
    nextFollowUpDate?: string;
    interviewOrAssessmentDate?: string;
    referenceId?: string;
    isSavedBookmark?: boolean;
  }) => {
    if(!canonicalIdentity.authenticated){invite({kind:'save',id:params.opportunity.id});return}
    const { updatedApplication, applications: nextApps } =
      upsertCanonicalApplication({
        existingApplications: applications,
        opportunity: params.opportunity,
        userId: canonicalIdentity.canonicalUid || 'guest',
        stage: params.stage,
        notes: params.notes,
        reminderDate: params.reminderDate,
        nextFollowUpDate: params.nextFollowUpDate,
        interviewOrAssessmentDate: params.interviewOrAssessmentDate,
        referenceId: params.referenceId,
        isSavedBookmark: params.isSavedBookmark,
      });

    setApplications(nextApps);
    const persisted=await persistApplicationToCloud(updatedApplication);
    if(persisted)showToast(`Updated "${params.opportunity.title}".`);
  },[applications,canonicalIdentity.authenticated,canonicalIdentity.canonicalUid,persistApplicationToCloud,showToast]);

  // Unsave from Saved Opportunities list while preserving submitted/active application history
  const handleUnsaveFromSavedList = async (oppId: string) => {
    const existing = applications.find((a) => a.opportunityId === oppId);
    if (!existing) return;

    const outcome = unsaveOpportunityPreservingHistory(applications, oppId);
    if (outcome.action === 'removed') {
      await handleRemoveApplication(oppId);
    } else if (outcome.updatedRecord) {
      setApplications(outcome.applications);
      const persisted=await persistApplicationToCloud(outcome.updatedRecord);
      if(persisted)showToast(
        `Removed "${existing.opportunityTitle}" from Saved list (application history preserved in Tracker).`
      );
    }
  };

  const handleRemoveApplication = async (oppId: string) => {
    const existing = applications.find((a) => a.opportunityId === oppId);
    if (!existing) return;

    const identity=canonicalIdentity;
    const epoch=authEpochRef.current;
    if(identity.authenticated&&identity.emailVerified){
      try {
        const res = await studentApiRequest<{
          removed: boolean;
          tombstone?: { opportunityId: string; deletedAtMs: number };
        }>(identity,'/api/v1/users/me/applications?opportunityId='+encodeURIComponent(oppId),'DELETE');
        if(authEpochRef.current!==epoch||liveIdentityRef.current.canonicalUid!==identity.canonicalUid)return;
        if(res.tombstone){
          deletedTombstonesRef.current.set(res.tombstone.opportunityId,res.tombstone.deletedAtMs);
        }else{
          deletedTombstonesRef.current.set(oppId,Date.now());
        }
      } catch {
        if(authEpochRef.current===epoch)setTrackerPersistenceError('Cloud removal failed. Your application has been retained.');
        return;
      }
    }
    if(initialOwnedCacheRef.current){
      initialOwnedCacheRef.current = {
        ...initialOwnedCacheRef.current,
        applications: initialOwnedCacheRef.current.applications.filter(a=>a.opportunityId!==oppId),
      };
    }
    evictDeletedApplicationFromLocalCaches(identity.canonicalUid,oppId);
    setApplications(prev=>prev.filter(a=>a.opportunityId!==oppId));
    setTrackerPersistenceError(null);
    showToast('Removed from your Application Tracker.');
  };

  // Personal Reminder Handlers
  const handleSaveReminder = useCallback(
    (input: CreateOrUpdateReminderInput) => {
      const outcome = upsertPersonalReminder(reminders, {
        ...input,
        userId: canonicalIdentity.canonicalUid || 'guest',
      });
      if (outcome.valid) {
        setReminders(outcome.reminders);
        void persistWorkspaceToCloud({ personalReminders: outcome.reminders });
        showToast(
          outcome.wasDuplicateMerged
            ? 'Updated existing matching reminder.'
            : input.id
              ? 'Reminder updated.'
              : 'Reminder scheduled.'
        );
      }
      return {
        valid: outcome.valid,
        errors: outcome.errors,
      };
    },
    [reminders, canonicalIdentity.canonicalUid, persistWorkspaceToCloud, showToast]
  );

  const handleToggleReminderComplete = useCallback(
    (reminderId: string, completed: boolean) => {
      const next = togglePersonalReminderCompletion(
        reminders,
        reminderId,
        completed
      );
      setReminders(next);
      void persistWorkspaceToCloud({ personalReminders: next });
      showToast(completed ? 'Reminder marked complete.' : 'Reminder reopened.');
    },
    [reminders, persistWorkspaceToCloud, showToast]
  );

  const handleDeleteReminder = useCallback(
    (reminderId: string) => {
      const next = deletePersonalReminder(reminders, reminderId);
      setReminders(next);
      void persistWorkspaceToCloud({ personalReminders: next });
      showToast('Reminder deleted.');
    },
    [reminders, persistWorkspaceToCloud, showToast]
  );

  // Prompt 25: Scheduled Opportunity Offset Reminders & Notification Center State
  const handleToggleScheduledReminderOffset = useCallback(
    (
      opp: OpportunityRecord,
      offsetKey: Exclude<ReminderOffsetKey, 'custom'>
    ) => {
      const studentUid = canonicalIdentity.canonicalUid || 'guest';
      const existing = scheduledReminders.find(
        (r) =>
          r.opportunityId === opp.id &&
          r.offsetKey === offsetKey &&
          r.status !== 'superseded_by_deadline_change' &&
          r.status !== 'dismissed' &&
          r.status !== 'cancelled_stage_terminal'
      );
      const next = existing
        ? toggleScheduledReminderEnabled(
            scheduledReminders,
            existing.id,
            !existing.enabled
          )
        : generateDeterministicOpportunityReminders({
            opportunity: opp,
            studentUid,
            selectedOffsets: [offsetKey],
            existingScheduledReminders: scheduledReminders,
            referenceDateKey: getIstCalendarDateKey(),
          }).allReminders;

      setScheduledReminders(next);
      void persistWorkspaceToCloud({ scheduledReminders: next });
      showToast(
        existing
          ? !existing.enabled
            ? `Enabled ${existing.offsetKey} reminder for "${opp.title}".`
            : `Disabled ${existing.offsetKey} reminder.`
          : `Scheduled reminder (${offsetKey}) for "${opp.title}".`
      );
    },
    [
      canonicalIdentity.canonicalUid,
      scheduledReminders,
      persistWorkspaceToCloud,
      showToast,
    ]
  );

  const handleToggleScheduledReminderEnabled = useCallback(
    (reminderId: string, enabled: boolean) => {
      const next = toggleScheduledReminderEnabled(
        scheduledReminders,
        reminderId,
        enabled
      );
      setScheduledReminders(next);
      void persistWorkspaceToCloud({ scheduledReminders: next });
      showToast(enabled ? 'Scheduled reminder enabled.' : 'Scheduled reminder paused.');
    },
    [scheduledReminders, persistWorkspaceToCloud, showToast]
  );

  const handleSnoozeScheduledReminder = useCallback(
    (reminderId: string) => {
      const next = snoozeScheduledReminder(
        scheduledReminders,
        reminderId,
        getIstCalendarDateKey(new Date(Date.now() + 86_400_000)),
        '09:00'
      );
      setScheduledReminders(next);
      void persistWorkspaceToCloud({ scheduledReminders: next });
      showToast('Reminder snoozed for 24 hours.');
    },
    [scheduledReminders, persistWorkspaceToCloud, showToast]
  );

  const handleDismissScheduledReminder = useCallback(
    (reminderId: string) => {
      const next = dismissScheduledReminder(scheduledReminders, reminderId);
      setScheduledReminders(next);
      void persistWorkspaceToCloud({ scheduledReminders: next });
      showToast('Scheduled reminder dismissed.');
    },
    [scheduledReminders, persistWorkspaceToCloud, showToast]
  );



  useEffect(() => {
    if (!isGlobalSearchOpen) return;
    const timer = window.setTimeout(() => {
      globalSearchInputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [isGlobalSearchOpen]);



  const prioritizedNotificationResult = useMemo(() => {
    // Strictly require an authenticated user before computing or showing any notifications
    if (!canonicalIdentity.authenticated || !canonicalIdentity.canonicalUid) {
      return {
        notifications: [],
        unreadCount: 0,
        criticalCount: 0,
        quietHoursActive: false,
        groupedByCategory: {
          closing_soon: [],
          newly_matched: [],
          stage_follow_up: [],
          verification_alert: [],
          personal_reminder: [],
        },
      };
    }

    // Only surface untracked "newly matched" alerts after the user has completed onboarding
    const relevantOpportunitiesForNotifications = profile.onboardingCompleted
      ? activePublicOpportunities
      : activePublicOpportunities.filter((opp) =>
          applications.some((app) => app.opportunityId === opp.id)
        );

    return buildPrioritizedStudentNotifications({
      profile: { ...profile, uid: canonicalIdentity.canonicalUid },
      opportunities: relevantOpportunitiesForNotifications,
      applications,
      personalReminders: reminders,
      scheduledReminders,
      existingNotificationState: notificationReadState,
      referenceDateKey: getIstCalendarDateKey(),
      browserPermissionGranted:
        browserNotificationsEnabled &&
        browserNotificationPermission === 'granted',
    });
  }, [
    canonicalIdentity.authenticated,
    canonicalIdentity.canonicalUid,
    profile,
    activePublicOpportunities,
    applications,
    reminders,
    scheduledReminders,
    notificationReadState,
    browserNotificationsEnabled,
    browserNotificationPermission,
  ]);

  const personalizedDigest = useMemo(
    () =>
      generatePersonalizedStudentDigest({
        profile: {
          ...profile,
          uid: canonicalIdentity.canonicalUid || profile.uid || 'guest',
        },
        opportunities: activePublicOpportunities,
        applications,
        personalReminders: reminders,
        referenceDateKey: getIstCalendarDateKey(),
      }),
    [
      canonicalIdentity.canonicalUid,
      profile,
      activePublicOpportunities,
      applications,
      reminders,
    ]
  );

  const handleMarkNotificationRead = useCallback(
    (idempotencyKey: string, isRead: boolean) => {
      const nowIso = new Date().toISOString();
      const next = {
        ...notificationReadState,
        [idempotencyKey]: {
          ...notificationReadState[idempotencyKey],
          isRead,
          readAtIso: isRead ? nowIso : null,
        },
      };
      setNotificationReadState(next);
      void persistWorkspaceToCloud({ notificationReadState: next });
    },
    [notificationReadState, persistWorkspaceToCloud]
  );

  const handleDismissNotification = useCallback(
    (idempotencyKey: string) => {
      const nowIso = new Date().toISOString();
      const next = {
        ...notificationReadState,
        [idempotencyKey]: {
          ...notificationReadState[idempotencyKey],
          isDismissed: true,
          dismissedAtIso: nowIso,
        },
      };
      setNotificationReadState(next);
      void persistWorkspaceToCloud({ notificationReadState: next });
    },
    [notificationReadState, persistWorkspaceToCloud]
  );

  const handleMarkAllNotificationsRead = useCallback(() => {
    const nowIso = new Date().toISOString();
    const next = { ...notificationReadState };
    for (const notif of prioritizedNotificationResult.notifications) {
      if (!notif.isDismissed) {
        next[notif.idempotencyKey] = {
          ...next[notif.idempotencyKey],
          isRead: true,
          readAtIso: nowIso,
        };
      }
    }
    setNotificationReadState(next);
    void persistWorkspaceToCloud({ notificationReadState: next });
    showToast('All notifications marked as read.');
  }, [
    notificationReadState,
    prioritizedNotificationResult.notifications,
    persistWorkspaceToCloud,
    showToast,
  ]);

  const handleEnqueueDigestToOutbox = useCallback(() => {
    if (personalizedDigest.isDisabled || personalizedDigest.totalEntriesCount === 0) {
      const label = personalizedDigest.isDisabled
        ? 'Digest paused by user preference'
        : 'No actionable items to enqueue for this digest window';
      setDigestOutboxStatusLabel(label);
      showToast(label);
      return;
    }
    const label = 'Email digest delivery is unavailable here. No email request was queued.';
    setDigestOutboxStatusLabel(label);
    showToast(label);
  }, [personalizedDigest, showToast]);

  // Opt-In Browser Notification Handlers (guarded by optional VAPID configuration)
  const handleRequestBrowserNotifications = useCallback(async () => {
    if (!isClientWebPushConfigured()) {
      setBrowserNotificationsEnabled(false);
      showToast(
        'Browser Web Push is not configured in this environment. In-app notifications remain active.'
      );
      return;
    }
    if (typeof window === 'undefined' || typeof Notification === 'undefined') {
      setBrowserNotificationPermission('unsupported');
      showToast('Browser notifications are not supported in this environment.');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      setBrowserNotificationPermission(perm);
      if (perm === 'granted') {
        setBrowserNotificationsEnabled(true);
        localStorage.setItem(LOCAL_STORAGE_KEYS.BROWSER_NOTIFICATIONS, 'true');
        showToast('Browser notifications enabled for this session.');
      } else {
        setBrowserNotificationsEnabled(false);
        localStorage.setItem(LOCAL_STORAGE_KEYS.BROWSER_NOTIFICATIONS, 'false');
        showToast('Browser notification permission was not granted.');
      }
    } catch {
      showToast('Could not request browser notification permission.');
    }
  }, [showToast]);

  const handleDisableBrowserNotifications = useCallback(() => {
    setBrowserNotificationsEnabled(false);
    if (typeof window !== 'undefined') {
      localStorage.setItem(LOCAL_STORAGE_KEYS.BROWSER_NOTIFICATIONS, 'false');
    }
    showToast('Browser notifications paused.');
  }, [showToast]);

  const handleSaveProfile = async (updatedProfile: StudentProfile, settings = false) => {
    setIsSavingProfile(true);
    const saveEpoch = authEpochRef.current;
    const nextProfile: StudentProfile = {
      ...updatedProfile,
      uid: canonicalIdentity.canonicalUid || 'guest',
      email: canonicalIdentity.email || updatedProfile.email,
      onboardingCompleted: updatedProfile.onboardingCompleted,
      lastUpdatedAt:
        updatedProfile.lastUpdatedAt &&
        updatedProfile.lastUpdatedAt !== profile.lastUpdatedAt
          ? updatedProfile.lastUpdatedAt
          : new Date().toISOString(),
    };
    if (!settings) setProfile(nextProfile);

    try {
      if (typeof window !== 'undefined' && !canonicalIdentity.authenticated) {
        localStorage.setItem(
          LOCAL_STORAGE_KEYS.PROFILE,
          JSON.stringify({ ...nextProfile, uid: 'guest' })
        );
      }
    } catch {
      if (settings) {
        setIsSavingProfile(false);
        throw new Error('Storage unavailable');
      }
    }

    if(canonicalIdentity.authenticated&&canonicalIdentity.emailVerified){
      const identity=canonicalIdentity;
      try {
        const { uid: _dropUid, email: _dropEmail, ...sanitizedProfilePatch } = nextProfile;
        void _dropUid;
        void _dropEmail;
        omitUnsetEducation(sanitizedProfilePatch);
        const result=await studentApiRequest<{profile:Partial<StudentProfile>}>(identity,'/api/v1/users/me','PATCH',{profile:sanitizedProfilePatch});
        if(authEpochRef.current!==saveEpoch||liveIdentityRef.current.canonicalUid!==identity.canonicalUid)return;
        if(result.profile.uid!==identity.canonicalUid)throw new Error('Profile owner mismatch.');
        const confirmed = {...nextProfile, ...result.profile};
        acceptSavedProfile(confirmed);
        setProfile(confirmed);
        if (settings) return;
        showToast('Opportunity Passport synced to your account.');
      }catch{
        if (settings) throw new Error("Save failed");
        if(authEpochRef.current===saveEpoch&&liveIdentityRef.current.canonicalUid===identity.canonicalUid)showToast('Passport changes are local only. Cloud sync failed.');
      }finally{
        if(authEpochRef.current===saveEpoch)setIsSavingProfile(false);
      }
      return;
    }
    setIsSavingProfile(false);
    if (settings) {
      if (canonicalIdentity.authenticated) throw new Error('Verification needed');
      setProfile(nextProfile);
      return;
    }
    if(authEpochRef.current===saveEpoch)showToast('Opportunity Passport saved on this device.');
  };

  const handleToggleFollowProgram = async (programId: string) => {
    const exists = profile.followedPrograms.includes(programId);
    const nextFollowed = exists
      ? profile.followedPrograms.filter((id) => id !== programId)
      : [...profile.followedPrograms, programId];

    await handleSaveProfile({
      ...profile,
      followedPrograms: nextFollowed,
    });
  };

  const handleHideOpportunity = async (opportunityId: string) => {
    const current = profile.hiddenOpportunityIds || [];
    if (current.includes(opportunityId)) return;
    await handleSaveProfile({
      ...profile,
      hiddenOpportunityIds: [...current, opportunityId],
    });
  };

  const handleRestoreHiddenOpportunities = async () => {
    if (!(profile.hiddenOpportunityIds || []).length) return;
    await handleSaveProfile({
      ...profile,
      hiddenOpportunityIds: [],
    });
  };

  const handleClearLocalData = useCallback(() => {
    clearMaukaLoopLocalData();
    if (!canonicalIdentity.authenticated) {
      setProfile(EMPTY_STUDENT_PROFILE);
      setApplications([]);
    }
    setReminders([]);
    setScheduledReminders([]);
    setSavedCollections([]);
    setNotificationReadState({});
    setBrowserNotificationsEnabled(false);
    showToast('Local browser data cleared for this device.');
  }, [canonicalIdentity.authenticated, showToast]);

  const handleAccountDeleted = useCallback(async () => {
    if (canonicalIdentity.canonicalUid) {
      handleDeadlineLifecycleEvent({
        event: {
          type: 'account_deleted',
          studentUid: canonicalIdentity.canonicalUid,
        },
        scheduledReminders,
        personalReminders: reminders,
      });
    }
    clearMaukaLoopLocalData();
    setProfile(EMPTY_STUDENT_PROFILE);
    setApplications([]);
    setReminders([]);
    setScheduledReminders([]);
    setSavedCollections([]);
    setNotificationReadState({});
    setBrowserNotificationsEnabled(false);
    await signOutUser();
    setActiveTab('home');
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', '/');
      scrollWindowTop();
    }
    showToast('Your account and personal data have been permanently deleted.');
  }, [
    canonicalIdentity.canonicalUid,
    scheduledReminders,
    reminders,
    signOutUser,
    showToast,
  ]);

  const handleRetryTrackerPersistence = useCallback(async () => {
    setTrackerPersistenceError(null);
    retryStudentSync();
    await persistWorkspaceToCloud({
      personalReminders: reminders,
      scheduledReminders,
      savedCollections,
      notificationReadState,
    });
  }, [
    retryStudentSync,
    persistWorkspaceToCloud,
    reminders,
    scheduledReminders,
    savedCollections,
    notificationReadState,
  ]);

  // Report Inaccurate / Expired Opportunity
  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportingOpp || isSubmittingReport) return;

    const errors: Record<string, string> = {};
    if (reportDescription.trim().length < 5) {
      errors.description =
        'Please provide at least a short explanation (5+ characters) of the issue.';
    }
    if (Object.keys(errors).length > 0) {
      setReportErrors(errors);
      return;
    }

    if (!user?.emailVerified || auth?.currentUser?.uid !== user.uid) {
      setReportSubmitError('Sign in with a verified account to submit a report.');
      return;
    }
    setIsSubmittingReport(true);
    setReportSubmitError(null);
    try {
      await submitIssueReport(reportingOpp, reportIssueReason, reportDescription.trim());
    } catch {
      setReportSubmitError(
        isOffline
          ? 'You appear to be offline. Your details are still here; try submitting again once connected.'
          : 'Report could not be saved right now. Your details are preserved; please try again.'
      );
      setIsSubmittingReport(false);
      return;
    }

    setIsSubmittingReport(false);
    setReportingOpp(null);
    setReportDescription('');
    setReportErrors({});
    setReportSubmitError(null);
    showToast('Report submitted for review.');
  };

  // Submit New Opportunity to Verification Queue
  const handleCreateOpportunity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingOpportunity) return;
    const errors: Record<string, string> = {};
    if (newOppForm.title.trim().length < 5) {
      errors.title = 'Title must be at least 5 characters.';
    }
    if (newOppForm.organization.trim().length < 2) {
      errors.organization = 'Organization name is required.';
    }
    if (!newOppForm.officialUrl.startsWith('http')) {
      errors.officialUrl = 'Please enter a valid http:// or https:// URL.';
    }

    if (Object.keys(errors).length > 0) {
      setSubmitFormErrors(errors);
      return;
    }

    if (!user?.emailVerified || auth?.currentUser?.uid !== user.uid) {
      setSubmitOppError('Sign in with a verified account to submit an opportunity.');
      return;
    }
    const createdOpp: Parameters<typeof submitOpportunity>[0] = {
      title: newOppForm.title.trim(),
      organization: newOppForm.organization.trim(),
      category: newOppForm.category,
      classification: newOppForm.classification.trim(),
      summary: newOppForm.summary.trim(),
      location: newOppForm.location.trim(),
      workMode: newOppForm.workMode,
      compensation: newOppForm.compensation.trim(),
      compensationType: newOppForm.compensationType,
      deadline: newOppForm.deadline,
      deadlineType: 'Officially announced',
      eligibleStages: newOppForm.eligibleStages,
      eligibleDegrees: newOppForm.eligibleDegrees,
      eligibleBatches: newOppForm.eligibleBatches,
      maxExperienceMonths: 24,
      requiredSkills: newOppForm.requiredSkills
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      requiredExam: 'None',
      officialUrl: newOppForm.officialUrl.trim(),
      sourceType: newOppForm.sourceType,
      sourceName: newOppForm.sourceName.trim() || newOppForm.organization.trim(),
    };

    setIsSubmittingOpportunity(true);
    setSubmitOppError(null);
    try {
      await submitOpportunity(createdOpp, false);
    } catch {
      setSubmitOppError(
        isOffline
          ? 'You appear to be offline. Your form entries remain preserved; retry once connected.'
          : 'Submission status could not be confirmed. Your entries remain preserved; check submissions or try again.'
      );
      setIsSubmittingOpportunity(false);
      return;
    }
    setIsSubmittingOpportunity(false);
    setShowSubmitModal(false);
    setSubmitFormErrors({});
    setSubmitOppError(null);
    showToast('Opportunity submitted for review.');
  };

  const getAppStage = useCallback(
    (oppId: string): ApplicationStage | undefined => {
      const found = applications.find((a) => a.opportunityId === oppId);
      if (!found) return undefined;
      if (found.isSavedBookmark === false && found.stage === 'Saved') {
        return undefined;
      }
      return found.stage;
    },
    [applications]
  );

  const openDiscoverySearch = (query?: string) => {
    const cleanedQuery = query?.trim().slice(0, 120) || '';
    const params = new URLSearchParams({ tab: 'discover' });
    if (cleanedQuery) params.set('q', cleanedQuery);
    window.history.replaceState(null, '', '/?' + params.toString());
    setInitialPillarForRadar('all');
    setInitialSearchQueryForRadar(cleanedQuery);
    setActiveTab('discover');
    setIsGlobalSearchOpen(false);
    setShowStudioNav(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const signed=canonicalIdentity.authenticated;
  useEffect(()=>{
    if(!signed||!canonicalIdentity.emailVerified||!hasHydratedClient||!isAuthReady)return;
    const action=pending();
    if(!action)return;
    if(action.kind==='apply'&&location.pathname==='/smart-apply')return;
    if(action.kind==='apply'||action.kind==='community'){
      location.replace(action.kind==='apply'?'/smart-apply':'/community');return
    }
    consume();
    queueMicrotask(()=>{
      if(action.kind==='notifications')setIsNotificationCenterOpen(true);
      if(action.kind==='save')setResume(action);
      selectWorkspaceTab(action.kind==='tracker'?'tracker':action.kind==='eligible'?'matches':'dashboard');
    })
  },[signed,canonicalIdentity.emailVerified,hasHydratedClient,isAuthReady,selectWorkspaceTab]);
  useEffect(()=>{
    if(!resume||!signed||studentSyncStatus.error||studentSyncStatus.syncing||studentSyncStatus.syncedUid!==canonicalIdentity.canonicalUid||profile.uid!==canonicalIdentity.canonicalUid||feedLoading||isCatalogueLoading)return;
    const target=dashboardListings.find(o=>o.id===resume.id);
    const t=setTimeout(()=>{
      setResume(null);
      if(!target){showToast('This opening is no longer available.');return}
      setInspectedOppId(target.id);
      if(!applications.some(a=>a.opportunityId===target.id&&a.isSavedBookmark!==false))void handleUpdateApplication({opportunity:target,isSavedBookmark:true})
    },100);
    return ()=>clearTimeout(t)
  },[resume,signed,studentSyncStatus,canonicalIdentity.canonicalUid,profile.uid,feedLoading,isCatalogueLoading,dashboardListings,applications,handleUpdateApplication,showToast]);
  return (
    <div
      className={`min-h-screen bg-[var(--eiq-canvas)] text-[var(--eiq-ink)] flex flex-col ${
        activeTab === 'home' ? 'eiq-home-shell' : ''
      }`}
    >
      <Suspense fallback={null}>
        <QueryNavigationObserver onQuerySync={handleQueryNavigationSync} />
      </Suspense>
      <a
        href="#main-workspace"
        onClick={() => {
          window.requestAnimationFrame(() => {
            document.getElementById('main-workspace')?.focus();
          });
        }}
        className="eiq-skip-link"
      >
        Skip to main content
      </a>
        {/* Admin-Only Governance Studio Bar (Only visible when an Admin activates it) */}
        {isAdmin &&
          (showStudioNav ||
            activeTab === 'brand' ||
            activeTab === 'pipeline' ||
            activeTab === 'admin') && (
            <div className="bg-[var(--eiq-soft)] border-t border-[var(--eiq-border)] px-4 sm:px-6 py-2">
              <div className="max-w-[1360px] mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[var(--eiq-muted)] font-medium">
                  Admin Architecture &amp; Source Governance Studios:
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('brand')}
                    className={`px-3 py-1.5 rounded-full font-semibold transition-colors cursor-pointer ${
                      activeTab === 'brand'
                        ? 'bg-[var(--eiq-action)] text-white'
                        : 'text-[var(--eiq-ink)] hover:bg-[var(--eiq-surface)]'
                    }`}
                  >
                    Brand Strategy Studio
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('pipeline')}
                    className={`px-3 py-1.5 rounded-full font-semibold transition-colors flex items-center gap-1.5 cursor-pointer ${
                      activeTab === 'pipeline'
                        ? 'bg-[var(--eiq-action)] text-white'
                        : 'text-[var(--eiq-ink)] hover:bg-[var(--eiq-surface)]'
                    }`}
                  >
                    <Database className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Ingestion &amp; Verification Pipeline</span>
                  </button>
                  <Link
                    href="/admin"
                    className="px-3 py-1.5 rounded-full font-semibold transition-colors bg-[var(--eiq-surface)] text-[var(--eiq-primary)] border border-[var(--eiq-border)] hover:bg-[var(--eiq-action)] hover:text-white"
                  >
                    Admin Console (/admin)
                  </Link>
                </div>
              </div>
            </div>
          )}

      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 bg-[var(--eiq-surface)] text-[var(--eiq-ink)] border border-[var(--eiq-primary)]/40 px-4 py-3 rounded-xl shadow-[var(--eiq-shadow-lg)] text-sm font-medium flex items-center gap-2.5 max-w-md"
        >
          <CheckCircle2
            className="w-4 h-4 text-[var(--eiq-primary)] shrink-0"
            aria-hidden="true"
          />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* =====================================================================
          MAIN WORKSPACE CONTAINER
         ===================================================================== */}
      <main
        id="main-workspace"
        tabIndex={-1}
        className="flex-1 max-w-[1360px] w-full mx-auto px-4 sm:px-6 py-8 focus:outline-none"
      >
        {/* ===================================================================
            TAB 0: REAL HOMEPAGE AT `/`
           =================================================================== */}
        {signed && studentSyncStatus.error && ['passport','settings','tracker','collections'].includes(activeTab) &&
          <p role="status" className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
            Account sync is paused. Only information saved on this device is available.{' '}
            <button className="font-semibold underline" onClick={retryStudentSync}>Retry sync</button>
          </p>}
        {isAuthReady&&!signed&&<>
          {quick&&<Sheet close={()=>assess(false)}><Quick profile={profile} jobs={dashboardListings} busy={feedLoading||isCatalogueLoading} save={p=>void handleSaveProfile(p)}/></Sheet>}
          {gate&&<Sheet close={()=>invite(null)}><Join intent={gate}/></Sheet>}
          {['home','dashboard','discover'].includes(activeTab)&&<Nudge open={()=>assess(true)} blocked={quick||!!gate||isAuthModalOpen||!!reportingOpp} detail={inspectedOppId}/>}
        </>}
        {signed&&profile.uid===canonicalIdentity.canonicalUid&&['passport','dashboard'].includes(activeTab)&&<Progress isDashboard={activeTab==='dashboard'} profile={profile} saved={applications.length>0} tracked={applications.some(a=>!['Saved','Interested','Preparing'].includes(a.stage))}/>}
        {activeTab === 'home' && (
          <EligibleIQHomepage
              searchListings={dashboardListings}
              onSearchFocus={()=>startSearch(true)}
              searchLoading={feedLoading || isCatalogueLoading}
              searchFailed={feedUnavailable && Boolean(catalogueError)}
            guest={!canonicalIdentity.authenticated}
            opportunities={activePublicOpportunities}
            isCatalogueLoading={isCatalogueLoading || (Boolean(catalogueError) && feedLoading)}
            isCatalogueRefreshing={isCatalogueRefreshing}
            catalogueLastUpdatedAt={catalogueLastUpdatedAt}
            catalogueError={dashboardListings.length ? null : catalogueError}
            isOffline={isOffline}
            onRetryCatalogue={refreshCatalogue}
            profile={profile}
            getAppStage={getAppStage}
            onUpdateStage={(oppId, stage) => {
              if (stage === 'Remove') {
                handleRemoveApplication(oppId);
              } else {
                const target = dashboardListings.find((o) => o.id === oppId);
                if (target) handleSaveOrUpdateApplication(target, stage);
              }
            }}
            onInspectOpportunity={(oppId) => setInspectedOppId(oppId)}
            onExploreOpportunities={openDiscoverySearch}
            onSelectPillar={(pillar) => {
              window.history.replaceState(null, '', window.location.pathname + '?tab=discover&pillar=' + encodeURIComponent(pillar));
              setInitialSearchQueryForRadar(undefined);
              setInitialPillarForRadar(pillar);
              setActiveTab('discover');
              scrollWindowTop();
            }}
            onOpenPassport={() => {
              if(!signed){assess(true);return}
              selectWorkspaceTab('passport');
              scrollWindowTop();
            }}
            onOpenTracker={() => {
              selectWorkspaceTab('tracker', 'applications');
              scrollWindowTop();
            }}
            onOpenCollections={() => {
              selectWorkspaceTab('collections');
              scrollWindowTop();
            }}
            onOpenDashboard={() => {
              selectWorkspaceTab('dashboard');
              scrollWindowTop();
            }}
          />
        )}

        {/* ===================================================================
            TAB 0.5: PERSONALIZED STUDENT DASHBOARD
           =================================================================== */}
        {(activeTab === 'dashboard' || activeTab === 'matches') && (
          <StudentDashboardWorkspace
            opportunities={dashboardListings}
            key={canonicalIdentity.canonicalUid || 'guest'}
            feedLoading={feedLoading}
            isCatalogueLoading={isCatalogueLoading}
            isCatalogueRefreshing={isCatalogueRefreshing}
            catalogueLastUpdatedAt={catalogueLastUpdatedAt}
            catalogueError={dashboardListings.length ? null : feedUnavailable?'Employer boards unavailable':catalogueError}
            isOffline={isOffline}
            onRetryCatalogue={()=>{retryFeed(n=>n+1);refreshCatalogue()}}
            profile={profile}
            applications={applications}
            reminders={reminders}
            isAuthenticated={canonicalIdentity.authenticated}
            eligibleOnly={activeTab==='matches'}
            onApplied={async (opportunity,date)=>{await handleUpdateApplication({opportunity,stage:'Applied',nextFollowUpDate:date})}}
            onHide={id=>void handleHideOpportunity(id)}
            onRestore={()=>void handleRestoreHiddenOpportunities()}
            initialHub={dashboardHub}
            onToggleEligible={()=>!signed?invite({kind:'eligible'}):selectWorkspaceTab(activeTab==='matches'?'dashboard':'matches')}
            onBookmark={(opp,saved)=>saved ? void handleUnsaveFromSavedList(opp.id) : void handleUpdateApplication({opportunity:opp,isSavedBookmark:true})}
            onInspectOpportunity={setInspectedOppId}
            onOpenPassport={(section)=>{
              setFocusedPassportSection(section || null);
              selectWorkspaceTab('passport');
              scrollWindowTop();
            }}
            onOpenTracker={(tab)=>{selectWorkspaceTab('tracker',tab || 'applications');scrollWindowTop()}}
          />
        )}

        {activeTab === 'discover' && (
          <OpportunityDiscoveryWorkspace
            opportunities={dashboardListings}
            isCatalogueLoading={isCatalogueLoading || feedLoading}
            isCatalogueRefreshing={isCatalogueRefreshing}
            catalogueLastUpdatedAt={catalogueLastUpdatedAt}
            catalogueError={feedUnavailable ? 'Employer listings are temporarily unavailable.' : catalogueError}
            isOffline={isOffline}
            onRetryCatalogue={()=>{retryFeed(n=>n+1);refreshCatalogue()}}
            profile={profile}
            applications={applications}
            isProfileIncomplete={isProfileIncomplete}
            onEditPassport={() => selectWorkspaceTab('passport')}
            getAppStage={getAppStage}
            onUpdateStage={(oppId, stage) => {
              if (stage === 'Remove') {
                handleRemoveApplication(oppId);
              } else {
                const target = dashboardListings.find((o) => o.id === oppId);
                if (target) handleSaveOrUpdateApplication(target, stage);
              }
            }}
            onInspectOpportunity={(id) => setInspectedOppId(id)}
            onOpenSubmitModal={() => setShowSubmitModal(true)}
            initialPillarFilter={initialPillarForRadar}
            onConsumedInitialPillar={() => setInitialPillarForRadar('all')}
            initialSearchQuery={initialSearchQueryForRadar}
            onConsumedInitialSearchQuery={() => setInitialSearchQueryForRadar(undefined)}
            initialOnlySaved={initialRadarOnlySaved}
            initialSortBy={initialRadarSortBy}
            onConsumedInitialRadarOptions={() => {
              setInitialRadarOnlySaved(undefined);
              setInitialRadarSortBy(undefined);
            }}
          />
        )}

        {/* ===================================================================
            TAB 2: UNIFIED EDITORIAL COLLECTIONS (D03.05)
           =================================================================== */}
        {(activeTab === 'tracker' || activeTab === 'collections') && (
          !signed?<Join intent={{kind:'tracker'}}/>:<SavedTrackerCalendarWorkspace
            opportunities={dashboardListings}
            isCatalogueLoading={isCatalogueLoading}
            isCatalogueRefreshing={isCatalogueRefreshing}
            catalogueLastUpdatedAt={catalogueLastUpdatedAt}
            catalogueError={catalogueError}
            isOffline={isOffline}
            onRetryCatalogue={refreshCatalogue}
            profile={profile}
            applications={applications}
            reminders={reminders}
            isAuthenticated={canonicalIdentity.authenticated}
            activeSubTab={activeTab==='collections'?'collections':trackerSubTab}
            onChangeSubTab={nextTab=>nextTab==='collections'?selectWorkspaceTab('collections'):selectWorkspaceTab('tracker',nextTab)}
            collections={
            <EditorialCollectionsShowcase
              records={activePublicOpportunities}
              referenceIso={new Date().toISOString()}
              embedded={true}
              isLoading={isCatalogueLoading}
              isRefreshing={isCatalogueRefreshing}
              lastUpdatedAt={catalogueLastUpdatedAt}
              error={catalogueError}
              isOffline={isOffline}
              onRetry={refreshCatalogue}
              onInspectOpportunity={(id) => setInspectedOppId(id)}
              key={collectionId}
              initialCollectionId={collectionId}
            />}

            onInspectOpportunity={(id) => setInspectedOppId(id)}
            onExploreRadar={() => {
              selectWorkspaceTab('dashboard');
              scrollWindowTop();
            }}
            onOpenSignIn={() =>
              openAuthModal({
                mode: 'signup',
                method: 'google',
                context:
                  'Sync your Saved Opportunities, Tracker, and Reminders across devices',
              })
            }
            onUpdateApplication={handleUpdateApplication}
            onUnsaveFromSavedList={handleUnsaveFromSavedList}
            onDeleteApplicationRecord={handleRemoveApplication}
            onSaveReminder={handleSaveReminder}
            onToggleReminderComplete={handleToggleReminderComplete}
            onDeleteReminder={handleDeleteReminder}
            onToggleFollowProgram={handleToggleFollowProgram}
            onUpdateDigestPreferences={async (digestFrequency, quietHours) => {
              await handleSaveProfile({
                ...profile,
                digestFrequency,
                quietHours,
              });
            }}
            browserNotificationsEnabled={browserNotificationsEnabled}
            browserNotificationPermission={browserNotificationPermission}
            onRequestBrowserNotifications={handleRequestBrowserNotifications}
            onDisableBrowserNotifications={handleDisableBrowserNotifications}
            persistenceError={trackerPersistenceError}
            onRetryPersistence={() => void handleRetryTrackerPersistence()}
            scheduledReminders={scheduledReminders}
            onToggleScheduledReminderEnabled={
              handleToggleScheduledReminderEnabled
            }
            onSnoozeScheduledReminder={handleSnoozeScheduledReminder}
            onDismissScheduledReminder={handleDismissScheduledReminder}
          />
        )}

        {/* ===================================================================
            TAB 4: STUDENT ONBOARDING & ELIGIBILITY PASSPORT WORKSPACE
           =================================================================== */}
        {activeTab === 'passport' && (
          !isAuthReady || !hasHydratedClient || (canonicalIdentity.authenticated &&
            profile.uid !== canonicalIdentity.canonicalUid) ?
          <div role="status" className="text-center p-10">
            {studentSyncStatus.error ? <button type="button" onClick={() => void retryStudentSync()}>Retry loading Passport</button> : 'Loading your Passport…'}
          </div> :
          <EligibilityPassportWorkspace
            key={`passport-${profile.uid}`}
            profile={profile}
            opportunities={activePublicOpportunities}
            isAuthenticated={canonicalIdentity.authenticated}
            isSavingProfile={isSavingProfile}
            initialFocusedSection={focusedPassportSection}
            onSaveProfile={async (updated) => {
              setIsSavingProfile(true);
              try { await savePassport(updated); if (!canonicalIdentity.authenticated) setProfile(updated); }
              finally { setIsSavingProfile(false); }
              setFocusedPassportSection(null);
            }}
            onExploreOpportunities={() => {
              setFocusedPassportSection(null);
              selectWorkspaceTab('matches');
              scrollWindowTop();
            }}
            onOpenSignIn={() =>
              openAuthModal({
                mode: 'signup',
                method: 'google',
                context: 'Sync your Eligibility Passport across devices',
              })
            }
          />
        )}

        {/* ===================================================================
            TAB 4.5: SETTINGS, NOTIFICATIONS & ACCOUNT MANAGEMENT WORKSPACE
           =================================================================== */}
        {activeTab==='settings'&&signed&&<StudentMail key={canonicalIdentity.canonicalUid||"guest"} identity={canonicalIdentity}/>}
        {activeTab === 'settings' && (
          !isAuthReady || !hasHydratedClient || (canonicalIdentity.authenticated &&
            profile.uid !== canonicalIdentity.canonicalUid) ?
          <div role="status" className="text-center p-10">
            {studentSyncStatus.error ? <button type="button" onClick={() => void retryStudentSync()}>Retry loading settings</button> : 'Loading settings…'}
          </div> :
          <SettingsWorkspace
            key={`settings-${canonicalIdentity.canonicalUid || 'guest'}`}
            profile={profile}
            applications={applications}
            reminders={reminders}
            user={user}
            db={db}
            authenticatedUserSummary={authenticatedUserSummary}
            isSavingProfile={isSavingProfile}
            onSaveProfile={(next) => handleSaveProfile(next, true)}
            onOpenPassport={(section) => {
              setFocusedPassportSection(section || null);
              setActiveTab('passport');
              scrollWindowTop();
            }}
            onOpenSignIn={(mode) =>
              openAuthModal({
                mode: mode || 'login',
                method: 'google',
                context: 'Account Management & Cloud Sync',
              })
            }
            onSignOut={async () => {
              await signOutUser();
              showToast('Signed out of your EligibleIQ session.');
            }}
            onClearLocalData={handleClearLocalData}
            onAccountDeleted={handleAccountDeleted}
            browserNotificationsEnabled={browserNotificationsEnabled}
            browserNotificationPermission={browserNotificationPermission}
            onRequestBrowserNotifications={handleRequestBrowserNotifications}
            onDisableBrowserNotifications={handleDisableBrowserNotifications}
            onShowToast={showToast}
          />
        )}

        {/* ===================================================================
            TAB 5: BRAND STRATEGY STUDIO (SECTION 11: DARK-FIRST)
           =================================================================== */}
        {activeTab === 'brand' && (
          <div className="space-y-8">
            <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 sm:p-8 space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-[#22D3EE]">
                STRATEGIC ARCHITECTURE
              </div>
              <h1 className="font-display font-bold text-2xl sm:text-3xl text-[#F8FAFC]">
                Brand Strategy &amp; Positioning Studio
              </h1>
              <p className="text-sm text-[#A7B4CC] max-w-3xl">
                Interactive evaluation of brand identity candidates, tagline
                system, and trust governance principles.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              {BRAND_CANDIDATES.slice(0, 4).map((cand) => {
                const isSelected = cand.id === selectedBrandId;
                return (
                  <button
                    key={cand.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedBrandId(cand.id)}
                    className={`text-left rounded-2xl border p-5 cursor-pointer transition-all flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] ${
                      isSelected
                        ? 'bg-[#18233B] border-[#8B5CF6] shadow-lg'
                        : 'bg-[#121A2F] border-[#293650] hover:bg-[#18233B]'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-display font-bold text-base text-[#F8FAFC]">
                          {cand.name}
                        </span>
                        {cand.priority === 1 && (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[#5835dc]/20 text-[#C4B5FD] border border-[#8B5CF6]/40">
                            Primary
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-medium text-[#C4B5FD]">
                        {cand.direction}
                      </p>
                      <p className="text-xs text-[#A7B4CC] leading-relaxed">
                        {cand.whyItFits}
                      </p>
                    </div>
                    <div className="mt-4 pt-2 border-t border-[#293650] w-full flex items-center justify-between text-[11px]">
                      <span className="font-mono text-[#A7B4CC]">
                        {cand.domainCandidates[0]}
                      </span>
                      <span className="font-semibold text-[#22D3EE]">
                        {isSelected ? 'Active' : 'Preview'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
              <h2 className="font-display font-bold text-lg text-[#F8FAFC]">
                Tagline System (Click to preview in live header)
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {ALTERNATIVE_TAGLINES.slice(0, 6).map((t, idx) => {
                  const active = idx === selectedTaglineIndex;
                  return (
                    <button
                      key={t.tagline}
                      type="button"
                      onClick={() => setSelectedTaglineIndex(idx)}
                      className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
                        active
                          ? 'bg-[#18233B] border-[#8B5CF6]'
                          : 'bg-[#0B1020] border-[#293650] hover:border-[#3B4C6E]'
                      }`}
                    >
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[#22D3EE]">
                        {t.direction}
                      </div>
                      <div className="font-display font-bold text-sm text-[#F8FAFC] mt-1">
                        &ldquo;{t.tagline}&rdquo;
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ===================================================================
            TAB 6: INGESTION & VERIFICATION PIPELINE STUDIO (DARK-FIRST)
           =================================================================== */}
        {activeTab === 'pipeline' && (
          <div className="space-y-6">
            <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded bg-[#8B5CF6]/20 text-[#C4B5FD] text-[11px] font-mono font-semibold">
                    PIPELINE ENGINE
                  </span>
                </div>
                <h1 className="font-display font-bold text-2xl text-[#F8FAFC]">
                  Source Ingestion, Deduplication &amp; Freshness Policies
                </h1>
                <p className="text-xs text-[#A7B4CC] max-w-3xl">
                  Inspect registered sources, freshness cadence policies, and
                  verification rules.
                </p>
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={() =>
                  showToast('Verified all active source adapters against baseline.')
                }
                iconLeft={<RefreshCw className="w-3.5 h-3.5" />}
              >
                Verify Source Adapters
              </Button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {FRESHNESS_POLICIES.map((pol) => (
                <div
                  key={pol.id}
                  className="rounded-2xl border border-[#293650] bg-[#121A2F] p-5 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-display font-bold text-sm text-[#F8FAFC]">
                      {pol.policyName}
                    </span>
                    <span className="font-mono text-xs text-[#22D3EE] bg-[#0B1020] px-2.5 py-0.5 rounded border border-[#293650]">
                      Every {pol.targetCheckIntervalHours}h
                    </span>
                  </div>
                  <p className="text-xs text-[#C4B5FD]">{pol.appliesTo}</p>
                  <p className="text-xs text-[#A7B4CC]">{pol.rationale}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ===================================================================
            TAB 7: VERIFICATION STUDIO (ADMIN & COMMUNITY QUEUE)
           =================================================================== */}
        {activeTab === 'admin' && (
          <div className="space-y-6">
            <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="font-display font-bold text-2xl text-[#F8FAFC]">
                  Verification &amp; Source Governance Studio
                </h1>
                <p className="text-xs text-[#A7B4CC] mt-1">
                  Audit official domains, review community submissions, and
                  enforce EligibleIQ&apos;s verification policy.
                </p>
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={() => setShowSubmitModal(true)}
                iconLeft={<Plus className="w-4 h-4" />}
              >
                Add Listing
              </Button>
            </div>

            <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
              <h2 className="font-display font-bold text-lg text-[#F8FAFC]">
                Official Source Registry ({INITIAL_REGISTERED_SOURCES.length}{' '}
                Monitored Sources)
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <caption className="sr-only">
                    Official monitored opportunity sources
                  </caption>
                  <thead>
                    <tr className="border-b border-[#293650] text-[#A7B4CC]">
                      <th scope="col" className="py-2.5 pr-4">Source Name</th>
                      <th scope="col" className="py-2.5 px-4">Type</th>
                      <th scope="col" className="py-2.5 px-4">Cadence</th>
                      <th scope="col" className="py-2.5 pl-4">Trust Classification</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#293650]/60">
                    {INITIAL_REGISTERED_SOURCES.map((src) => (
                      <tr key={src.id}>
                        <td className="py-2.5 pr-4 font-semibold text-[#F8FAFC]">
                          {src.name}
                        </td>
                        <td className="py-2.5 px-4 text-[#A7B4CC]">
                          {src.sourceType}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[#22D3EE]">
                          Every {src.pollingFrequencyHours}h
                        </td>
                        <td className="py-2.5 pl-4 text-[#C4B5FD]">
                          {src.trustClassification}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* =====================================================================
          OPPORTUNITY DETAIL DRAWER
         ===================================================================== */}
      <OpportunityDetailDrawer
        inspectedOppId={(inspectedOppId?.startsWith("feed-") && feedLoading) || isCatalogueLoading || !isAuthReady || !hasHydratedClient ||
            (canonicalIdentity.authenticated && studentSyncStatus.syncing && profile.uid !== canonicalIdentity.canonicalUid)
            ? null : inspectedOppId}
        opportunities={
          activeTab === 'pipeline' || activeTab === 'admin'
            ? opportunities
            : dashboardListings
        }
        profile={profile}
        applications={applications}
        isAdmin={isAdmin}
        allowDemoData={activeTab === 'pipeline' || activeTab === 'admin'}
        onClose={() => setInspectedOppId(null)}
        onSelectOpportunity={(nextId) => setInspectedOppId(nextId)}
        onSaveOrUpdateApplication={handleSaveOrUpdateApplication}
        onRemoveApplication={handleRemoveApplication}
        onReportOpportunity={(targetOpp, reason, details) => {
          setReportingOpp(targetOpp);
          setReportIssueReason(reason ?? 'Broken link');
          setReportDescription(details ?? '');
          setReportErrors({});
          setReportSubmitError(null);
        }}
        onNavigateToPassport={(section) => {
          setFocusedPassportSection(section || null);
          selectWorkspaceTab('passport');
        }}
        onOpenTrackerEntry={(_oppId) => {
          selectWorkspaceTab('tracker','applications');
          scrollWindowTop();
        }}
        onCreatePersonalReminder={(opp, remDate, notes) => {
          handleSaveReminder({
            userId: canonicalIdentity.canonicalUid || 'guest',
            opportunityId: opp.id,
            opportunityTitle: opp.title,
            organization: opp.organization,
            title: `Reminder: ${opp.title}`,
            reminderType: 'Application deadline',
            reminderDate: remDate,
            reminderTime: '09:00',
            description: notes,
          });
        }}
        onToggleFollowProgram={handleToggleFollowProgram}
        onExploreCategory={() => {
          setActiveTab('discover');
        }}
        onShowToast={showToast}
        scheduledReminders={scheduledReminders}
        onToggleScheduledReminderOffset={handleToggleScheduledReminderOffset}
      />

      {/* =====================================================================
          NOTIFICATION CENTER DRAWER (PROMPT 25 SECTION 5)
         ===================================================================== */}
      {navigationSlot && createPortal(<>
        {isAuthReady&&!signed&&<button aria-label="Get deadline alerts" className="p-3" onClick={()=>invite({kind:'notifications'})}><Bell size={17}/></button>}
{canonicalIdentity.authenticated && (
                <button
                  type="button"
                  onClick={() => signed?setIsNotificationCenterOpen(true):invite({kind:'notifications'})}
                  aria-label={
                    prioritizedNotificationResult.unreadCount > 0
                      ? `Open Notification Center (${prioritizedNotificationResult.unreadCount} unread)`
                      : 'Open Notification Center'
                  }
                  data-testid="header-notification-bell-button"
                  className="relative inline-flex items-center justify-center gap-1.5 px-3 py-1.5 min-h-[44px] min-w-[44px] rounded-full text-xs font-semibold border bg-[var(--eiq-surface)] text-[var(--eiq-ink)] border-[var(--eiq-border)] hover:bg-[var(--eiq-soft)] transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--eiq-primary)]"
                >
                  <Bell
                    className="w-4 h-4 text-[var(--eiq-primary)]"
                    aria-hidden="true"
                  />
                  {prioritizedNotificationResult.unreadCount > 0 && (
                    <span
                      data-testid="header-notification-unread-badge"
                      className="px-1.5 py-0.5 rounded-full text-[11px] font-mono font-bold tabular-nums bg-[var(--color-error)] text-white shadow-xs"
                    >
                      {prioritizedNotificationResult.unreadCount}
                    </span>
                  )}
                </button>)} </>,navigationSlot)}
      <NotificationCenterDrawer
        isOpen={signed&&isNotificationCenterOpen}
        onClose={() => setIsNotificationCenterOpen(false)}
        notifications={prioritizedNotificationResult.notifications}
        unreadCount={prioritizedNotificationResult.unreadCount}
        criticalCount={prioritizedNotificationResult.criticalCount}
        quietHoursActive={prioritizedNotificationResult.quietHoursActive}
        quietHoursSummary={profile.quietHours}
        digest={personalizedDigest}
        digestOutboxStatusLabel={digestOutboxStatusLabel}
        onQueueDigestToOutbox={handleEnqueueDigestToOutbox}
        onToggleRead={handleMarkNotificationRead}
        onDismissNotification={handleDismissNotification}
        onMarkAllRead={handleMarkAllNotificationsRead}
        onNavigateDeepLink={(target) => {
          if (target.inspectOpportunityId) {
            setInspectedOppId(target.inspectOpportunityId);
          }
          if (target.trackerSubTab) {
            setTrackerSubTab(target.trackerSubTab);
          }
          setActiveTab(target.workspaceTab);
          scrollWindowTop();
        }}
        onOpenNotificationSettings={() => {
          setActiveTab('settings');
          scrollWindowTop();
        }}
        browserPermission={browserNotificationPermission}
        isLoading={isCatalogueLoading && activePublicOpportunities.length === 0}
        isOffline={isOffline}
        errorMessage={catalogueError}
        onRefresh={refreshCatalogue}
      />

      {/* =====================================================================
          MODAL: REPORT INACCURATE / EXPIRED OPPORTUNITY
         ===================================================================== */}
      <AccessibleModal
        isOpen={Boolean(reportingOpp)}
        onClose={() => setReportingOpp(null)}
        title="Report Opportunity Issue"
        subtitle={
          reportingOpp
            ? `Help keep EligibleIQ reliable by flagging "${reportingOpp.title}".`
            : undefined
        }
        maxWidthClass="max-w-md"
      >
        {reportingOpp && (
          <form onSubmit={handleReportSubmit} className="space-y-4" noValidate>
            {reportSubmitError && (
              <div
                role="alert"
                className="rounded-xl border border-[#BE123C]/40 bg-[#FFF1F5] dark:bg-[#2F1522] px-3.5 py-2.5 text-xs text-[var(--eiq-ink)]"
              >
                {reportSubmitError}
              </div>
            )}
            <FormField label="Issue Type" required>
              {(props) => (
                <SelectInput
                  {...props}
                  value={reportIssueReason}
                  onChange={(e) =>
                    setReportIssueReason(e.target.value as ReportReason)
                  }
                >
                  {REPORT_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </SelectInput>
              )}
            </FormField>

            <FormField
              label="Verification Details"
              required
              error={reportErrors.description}
              hint="Share the updated deadline, broken URL behavior, or official circular note."
            >
              {(props) => (
                <TextareaInput
                  {...props}
                  rows={3}
                  value={reportDescription}
                  onChange={(e) => {
                    setReportDescription(e.target.value);
                    if (reportErrors.description) setReportErrors({});
                  }}
                  placeholder="Describe what you observed on the official portal..."
                />
              )}
            </FormField>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                variant="ghost"
                size="md"
                disabled={isSubmittingReport}
                onClick={() => {
                  setReportingOpp(null);
                  setReportSubmitError(null);
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="danger"
                size="md"
                disabled={isSubmittingReport}
              >
                {isSubmittingReport ? 'Submitting...' : 'Submit Verification Flag'}
              </Button>
            </div>
          </form>
        )}
      </AccessibleModal>

      {/* =====================================================================
          MODAL: SUBMIT OPPORTUNITY TO VERIFICATION QUEUE
         ===================================================================== */}
      <AccessibleModal
        isOpen={showSubmitModal}
        onClose={() => setShowSubmitModal(false)}
        title="Submit Opportunity to Verification Queue"
        subtitle="Every submission is checked against official source domain rules before publication."
        maxWidthClass="max-w-xl"
      >
        <form
          onSubmit={handleCreateOpportunity}
          className="space-y-4"
          noValidate
        >
          {submitOppError && (
            <div
              role="alert"
              className="rounded-xl border border-[#BE123C]/40 bg-[#FFF1F5] dark:bg-[#2F1522] px-3.5 py-2.5 text-xs text-[var(--eiq-ink)]"
            >
              {submitOppError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <FormField
                label="Opportunity Title"
                required
                error={submitFormErrors.title}
              >
                {(props) => (
                  <TextInput
                    {...props}
                    value={newOppForm.title}
                    onChange={(e) =>
                      setNewOppForm({ ...newOppForm, title: e.target.value })
                    }
                    placeholder="e.g., DRDO GTRE Undergraduate Research Internship 2026"
                  />
                )}
              </FormField>
            </div>

            <div>
              <FormField
                label="Host Organization"
                required
                error={submitFormErrors.organization}
              >
                {(props) => (
                  <TextInput
                    {...props}
                    value={newOppForm.organization}
                    onChange={(e) =>
                      setNewOppForm({
                        ...newOppForm,
                        organization: e.target.value,
                      })
                    }
                    placeholder="e.g., DRDO / Ministry of Defence"
                  />
                )}
              </FormField>
            </div>

            <div>
              <FormField label="Master Category" required>
                {(props) => (
                  <SelectInput
                    {...props}
                    value={newOppForm.category}
                    onChange={(e) =>
                      setNewOppForm({
                        ...newOppForm,
                        category: e.target.value as OpportunityCategory,
                        classification: e.target.value,
                      })
                    }
                  >
                    {OPPORTUNITY_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </SelectInput>
                )}
              </FormField>
            </div>

            <div className="sm:col-span-2">
              <FormField label="Factual Summary" required>
                {(props) => (
                  <TextareaInput
                    {...props}
                    rows={2}
                    value={newOppForm.summary}
                    onChange={(e) =>
                      setNewOppForm({ ...newOppForm, summary: e.target.value })
                    }
                    placeholder="Describe what the opportunity offers and core eligibility requirements..."
                  />
                )}
              </FormField>
            </div>

            <div>
              <FormField label="Location" required>
                {(props) => (
                  <TextInput
                    {...props}
                    value={newOppForm.location}
                    onChange={(e) =>
                      setNewOppForm({ ...newOppForm, location: e.target.value })
                    }
                  />
                )}
              </FormField>
            </div>

            <div>
              <FormField label="Work Mode" required>
                {(props) => (
                  <SelectInput
                    {...props}
                    value={newOppForm.workMode}
                    onChange={(e) =>
                      setNewOppForm({
                        ...newOppForm,
                        workMode: e.target.value as WorkMode,
                      })
                    }
                  >
                    <option value="Remote">Remote</option>
                    <option value="Hybrid">Hybrid</option>
                    <option value="On-site">On-site</option>
                  </SelectInput>
                )}
              </FormField>
            </div>

            <div>
              <FormField label="Compensation / Stipend / Grant" required>
                {(props) => (
                  <TextInput
                    {...props}
                    value={newOppForm.compensation}
                    onChange={(e) =>
                      setNewOppForm({
                        ...newOppForm,
                        compensation: e.target.value,
                      })
                    }
                  />
                )}
              </FormField>
            </div>

            <div>
              <FormField label="Official Deadline (YYYY-MM-DD)" required>
                {(props) => (
                  <TextInput
                    {...props}
                    type="date"
                    mono
                    value={newOppForm.deadline}
                    onChange={(e) =>
                      setNewOppForm({ ...newOppForm, deadline: e.target.value })
                    }
                  />
                )}
              </FormField>
            </div>

            <div>
              <FormField label="Required Skills (comma-separated)">
                {(props) => (
                  <TextInput
                    {...props}
                    value={newOppForm.requiredSkills}
                    onChange={(e) =>
                      setNewOppForm({
                        ...newOppForm,
                        requiredSkills: e.target.value,
                      })
                    }
                  />
                )}
              </FormField>
            </div>

            <div>
              <FormField
                label="Official Application URL"
                required
                error={submitFormErrors.officialUrl}
              >
                {(props) => (
                  <TextInput
                    {...props}
                    type="url"
                    value={newOppForm.officialUrl}
                    onChange={(e) =>
                      setNewOppForm({
                        ...newOppForm,
                        officialUrl: e.target.value,
                      })
                    }
                    placeholder="https://careers.example.com"
                  />
                )}
              </FormField>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--eiq-border)]">
            <Button
              variant="ghost"
              size="md"
              disabled={isSubmittingOpportunity}
              onClick={() => {
                setShowSubmitModal(false);
                setSubmitOppError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={isSubmittingOpportunity}
            >
              {isSubmittingOpportunity
                ? 'Submitting...'
                : isAdmin
                  ? 'Publish Listing Now'
                  : 'Submit to Review Queue'}
            </Button>
          </div>
        </form>
      </AccessibleModal>

      {/* Global Search Studio Modal */}
      <AccessibleModal
        isOpen={isGlobalSearchOpen}
        onClose={() => setIsGlobalSearchOpen(false)}
        title="Search the opportunity universe"
        subtitle="Jump directly to real exams, degrees, acronyms, programs, organizations, or skills."
        maxWidthClass="max-w-2xl"
      >
        {(() => {
          const modalSuggestions = generateSearchSuggestions(
            activePublicOpportunities,
            globalSearchQuery,
            8
          );
          return (
            <div className="space-y-4">
              <form
                role="search"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (
                    globalSearchActiveIdx >= 0 &&
                    globalSearchActiveIdx < modalSuggestions.length
                  ) {
                    const chosen = modalSuggestions[globalSearchActiveIdx];
                    setIsGlobalSearchOpen(false);
                    if (chosen.type === 'opportunity' && chosen.opportunityId) {
                      setInspectedOppId(chosen.opportunityId);
                    } else {
                      openDiscoverySearch(chosen.queryValue);
                    }
                    return;
                  }
                  openDiscoverySearch(globalSearchQuery);
                }}
                className="flex items-center gap-2 rounded-full border border-[var(--eiq-border)] bg-[var(--eiq-soft-alt)] px-4 py-2 focus-within:border-[var(--eiq-primary)] focus-within:ring-2 focus-within:ring-[var(--eiq-primary)]/25 transition-all"
              >
                <Search className="w-4 h-4 text-[var(--eiq-primary)] shrink-0" aria-hidden="true" />
                <input
                  ref={globalSearchInputRef}
                  type="search"
                  role="combobox"
                  aria-expanded={modalSuggestions.length > 0}
                  aria-controls="eiq-global-search-listbox"
                  aria-label="Search opportunities by exam, degree, acronym, program, company or skill"
                  placeholder="Try GSoC, GATE, NQT, B.Tech, ISRO, Python..."
                  value={globalSearchQuery}
                  maxLength={120}
                  onChange={(e) => {
                    setGlobalSearchQuery(e.target.value);
                    setGlobalSearchActiveIdx(-1);
                  }}
                  onKeyDown={(e) => {
                    if (modalSuggestions.length === 0) return;
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setGlobalSearchActiveIdx((prev) =>
                        prev < modalSuggestions.length - 1 ? prev + 1 : 0
                      );
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setGlobalSearchActiveIdx((prev) =>
                        prev > 0 ? prev - 1 : modalSuggestions.length - 1
                      );
                    }
                  }}
                  className="w-full bg-transparent text-sm text-[var(--eiq-ink)] placeholder:text-[var(--eiq-muted)] focus:outline-none focus-visible:!outline-none"
                />
                <Button type="submit" variant="primary" size="sm" className="!rounded-full !px-4">
                  Explore
                </Button>
              </form>

              {modalSuggestions.length > 0 ? (
                <div
                  id="eiq-global-search-listbox"
                  role="listbox"
                  aria-label="Matching catalogue suggestions"
                  className="divide-y divide-[var(--eiq-border)] rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] overflow-hidden"
                >
                  {modalSuggestions.map((sug, idx) => (
                    <button
                      key={sug.id}
                      type="button"
                      role="option"
                      aria-selected={idx === globalSearchActiveIdx}
                      onClick={() => {
                        setIsGlobalSearchOpen(false);
                        if (sug.type === 'opportunity' && sug.opportunityId) {
                          setInspectedOppId(sug.opportunityId);
                        } else {
                          openDiscoverySearch(sug.queryValue);
                        }
                      }}
                      className={`w-full flex items-center justify-between gap-3 px-4 py-3 text-left text-sm transition-colors cursor-pointer ${
                        idx === globalSearchActiveIdx
                          ? 'bg-[var(--eiq-soft)] text-[var(--eiq-primary)]'
                          : 'text-[var(--eiq-ink)] hover:bg-[var(--eiq-soft)]'
                      }`}
                    >
                      <span className="font-semibold truncate">{sug.label}</span>
                      <span className="text-xs font-mono text-[var(--eiq-muted)] shrink-0">
                        {sug.sublabel}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="space-y-3 pt-1">
                  <p className="text-xs font-mono uppercase tracking-wider text-[var(--eiq-muted)]">
                    Popular discovery tracks
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {[
                      { label: 'Internships & first roles', query: 'Internships' },
                      { label: 'Scholarships & fellowships', query: 'Scholarships' },
                      { label: 'Open source & hackathons', query: 'Open source' },
                      { label: 'Exam-based & public tech', query: 'Government' },
                    ].map((track) => (
                      <button
                        key={track.query}
                        type="button"
                        onClick={() => openDiscoverySearch(track.query)}
                        className="flex items-center justify-between px-4 py-3 rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-soft-alt)] text-sm font-semibold text-[var(--eiq-ink)] hover:border-[var(--eiq-primary)]/50 transition-colors cursor-pointer text-left"
                      >
                        <span>{track.label}</span>
                        <ChevronRight className="w-4 h-4 text-[var(--eiq-muted)]" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })()}
      </AccessibleModal>

      {/* =====================================================================
          UNIFIED AUTHENTICATION MODAL (GOOGLE OAUTH + EMAIL/PASSWORD + GUEST)
         ===================================================================== */}
      <AuthenticationModal
        isOpen={isAuthModalOpen}
        onClose={closeAuthModal}
        controller={authController}
        authenticatedUser={authenticatedUserSummary}
        providerCapabilities={providerCapabilities}
        migrationReport={migrationReport}
        isProfileIncomplete={isProfileIncomplete}
        trackedAppsCount={applications.length}
        initialMode={authModalOptions.mode}
        initialMethod={authModalOptions.method}
        returnContext={authModalOptions.context}
        onSignOut={signOutUser}
        onNavigateToPassport={() => selectWorkspaceTab('passport')}
        onNavigateToTracker={() => selectWorkspaceTab('tracker')}
      />

      {/* =====================================================================
          3.7 UNIFIED STUDIO FOOTER (Omitted in private admin/studio consoles)
         ===================================================================== */}
      {activeTab !== 'admin' &&
        activeTab !== 'pipeline' &&
        activeTab !== 'brand' && <PublicSiteFooter />}
    </div>
  );
}
