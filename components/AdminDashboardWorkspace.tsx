'use client';

import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import BrandLogo from '@/components/BrandLogo';
import {
  ShieldAlert,
  ShieldCheck,
  LayoutDashboard,
  Briefcase,
  PlusCircle,
  Globe,
  CheckSquare,
  Tags,
  BarChart3,
  Users,
  History,
  Settings,
  Search,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Clock,
  Archive,
  FileText,
  RefreshCw,
  Lock,
  ArrowLeft,
  Flag,
  Building2,
  Gauge as GuideSymbol,
  CreditCard,
  Check,
  Tag,
  Inbox,
} from 'lucide-react';
import {
  STUDENT_PLANS,
  ORGANIZATION_PACKAGES,
  INITIAL_PRICING_EXPERIMENTS,
  assertSponsoredIntegrity,
  validatePromotionalCoupon,
  PricingExperiment,
  SponsoredPlacement,
  StudentPlanId,
} from '@/lib/monetization';
import {
  collection,
  onSnapshot,
} from 'firebase/firestore';
import { useFirebase } from './FirebaseProvider';
import { ThemeToggle } from './ThemeToggle';
import { AdminOverviewConsole } from './AdminOverviewConsole';
import ExperienceState, { sanitizeUserFacingError } from './ExperienceState';

const AdminPanelFallback = () => (
  <ExperienceState
    kind="loading"
    variant="section"
    title="Loading administrative module"
    description="Preparing console controls and authoritative data view."
  />
);

const DurableSourceWorkspace = dynamic(() => import('./DurableSourceWorkspace'), {
  ssr: false,
  loading: AdminPanelFallback,
});
const AdminUnifiedStagingPanel = dynamic(() => import('./AdminUnifiedStagingPanel'), {
  ssr: false,
  loading: AdminPanelFallback,
});
const AdminProgramExamWorkspace = dynamic(() => import('./AdminProgramExamWorkspace'), {
  ssr: false,
  loading: AdminPanelFallback,
});
const AdminIngestionMonitoringWorkspace = dynamic(
  () => import('./AdminIngestionMonitoringWorkspace'),
  { ssr: false, loading: AdminPanelFallback }
);
const AdminPeopleOrgsWorkspace = dynamic(
  () => import('./AdminPeopleOrgsWorkspace').then((mod) => mod.AdminPeopleOrgsWorkspace),
  { ssr: false, loading: AdminPanelFallback }
);
const AdminAnalyticsAuditWorkspace = dynamic(() => import('./AdminAnalyticsAuditWorkspace'), {
  ssr: false,
  loading: AdminPanelFallback,
});
const AdminSettingsWorkspace = dynamic(() => import('./AdminSettingsWorkspace'), {
  ssr: false,
  loading: AdminPanelFallback,
});
const CommunityInbox = dynamic(() => import('./Community').then(m=>m.CommunityInbox));
const AdminSupportInboxWorkspace = dynamic(() => import('./AdminSupportInboxWorkspace'), {
  ssr: false,
  loading: AdminPanelFallback,
});
const AdminOpportunityManager = dynamic(
  () => import('./AdminOpportunityManager').then((mod) => mod.AdminOpportunityManager),
  { ssr: false, loading: AdminPanelFallback }
);
const AdminOpportunityEditorStudio = dynamic(
  () =>
    import('./AdminOpportunityEditorStudio').then((mod) => mod.AdminOpportunityEditorStudio),
  { ssr: false, loading: AdminPanelFallback }
);
import {
  type AdminOverviewPayload,
  type AdminPriorityNavigationTarget,
  type AdminOverviewSectionId,
  isDurableSourceFailing,
  isDurableSourceStale,
} from '@/lib/admin/admin-overview';
import type { SourceState } from '@/lib/ingestion/employer-cache';
import type { CatalogueDiagnosticsPayload } from '@/lib/admin/catalogue-diagnostics-types';
import {
  filterAndSortAdminOpportunities,
  hasExplicitVerificationEvidence,
  parseCsvStrings,
  parseGraduationBatches,
  parseLineStrings,
  type AdminCmsSortMode,
  type AdminCmsStatusFilter,
} from '@/lib/admin/opportunity-studio';
import {
  isSafePublicHttpUrl,
  publicCatalogueRecord,
  VERIFIED_STATUSES,
} from '@/lib/catalogue/records';
import type { SourceOnboardingPrefill } from '@/lib/catalogue/coverage-audit';
import {
  computeUnifiedModerationTabCounts,
  type ModerationInboxAvailability,
  type UnifiedModerationTabId,
} from '@/lib/admin/moderation-staging-ui';
import type { StagingCountsSummary } from '@/lib/ingestion/durable-firestore-store';
import {
  IssueReportRecord,
  OpportunityCategory,
  OpportunityRecord,
  SourceCategory,
} from '@/lib/opportunities-data';
import {
  ADMIN_ROLE_LABELS,
  AdminAuditActionType,
  AdminAuditEvent,
  AdminCategoryRecord,
  AdminOrganizationRecord,
  AdminRole,
  AdminRoleRecord,
  AdminTagRecord,
  assertAdminPermission,
  buildInitialOrganizations,
  ChecklistItemResult,
  createAdminAuditEvent,
  DEFAULT_MODERATION_CHECKLIST,
  evaluateChecklistReadiness,
  executeModerationAction,
  getCanonicalLifecycleStatus,
  hasAdminPermission,
  INITIAL_ADMIN_CATEGORIES,
  INITIAL_ADMIN_TAGS,
  mapLifecycleToOpportunityFields,
  MODERATION_CHECKLIST_ITEMS,
  ModerationChecklistState,
  ModerationReviewRecord,
  OPPORTUNITY_LIFECYCLE_LABELS,
  OpportunityCmsInput,
  OpportunityLifecycleStatus,
  upsertOpportunityFromCms,
  validateLifecycleTransition,
  validateNewOrganization,
  validateRoleAssignmentChange,
} from '@/lib/admin/admin-engine';
import {
  AdminOrgVerificationDecision,
  executeAdminCampaignModeration,
  executeAdminOrganizationVerificationDecision,
  executeAdminReviewOnOrgSubmission,
  ORG_SUBMISSION_STATE_LABELS,
  OrganizationAccount,
  OrganizationCampaignRecord,
  OrganizationOpportunitySubmission,
  OrganizationVerificationStatus,
} from '@/lib/organizations/organization-engine';
import { ORG_STORAGE_KEYS } from '@/lib/organizations/storage-keys';
import {
  AccessibleModal,
  Button,
  FormField,
  SelectInput,
  TextInput,
} from '@/components/ui/design-system';

export type AdminSectionId = AdminOverviewSectionId;

const ADMIN_STORAGE_KEYS = {
  OPPORTUNITIES: 'maukaloop_v2_opportunities',
  REPORTS: 'maukaloop_v2_reports',
  SOURCES: 'maukaloop_v2_admin_sources',
  REVIEWS: 'maukaloop_v2_admin_reviews',
  AUDIT_LOGS: 'maukaloop_v2_admin_audit_logs',
  CATEGORIES: 'maukaloop_v2_admin_categories',
  ORGANIZATIONS: 'maukaloop_v2_admin_organizations',
  TAGS: 'maukaloop_v2_admin_tags',
  SETTINGS: 'maukaloop_v2_admin_settings',
};

const LEGACY_REMOVED_ROLE_STORAGE_KEY = 'maukaloop_v2_admin_roles';

const DEFAULT_CMS_FORM: OpportunityCmsInput = {
  title: '',
  organization: '',
  summary: '',
  category: 'Internships',
  classification: '',
  location: '',
  workMode: 'Hybrid',
  compensation: '',
  compensationType: 'Stipend',
  openingDate: '',
  assessmentDate: '',
  applicationFee: '',
  applicationInstructions: '',
  importantDates: '',
  deadline: '',
  deadlineType: 'Officially announced',
  eligibleStages: [],
  eligibleDegrees: [],
  eligibleBranches: [],
  eligibleBatches: [],
  maxExperienceMonths: 0,
  minCgpa: undefined,
  minPercentage: undefined,
  noActiveBacklogsRequired: false,
  ambiguousEligibilityNote: '',
  requiredSkills: [],
  requiredExam: '',
  officialUrl: '',
  applicationUrl: '',
  canonicalUrl: '',
  sourceName: '',
  sourceType: 'Official source',
  selectionProcess: '',
  requiredDocuments: [],
  supportingEvidence: '',
  verificationMethod: '',
  verificationNotes: '',
  verificationStatus: 'needs_review',
  targetLifecycleStatus: 'draft',
};

export interface AdminDashboardWorkspaceProps {
  initialSection?: AdminSectionId;
  /** Optional override for automated testing or embedded preview */
  overrideRoleForTest?: AdminRole;
}

export function AdminDashboardWorkspace({
  initialSection = 'overview',
  overrideRoleForTest,
}: AdminDashboardWorkspaceProps) {
  const {
    user,
    isAdmin,
    db,
    isAuthReady,
    opportunities: contextOpportunities,
    reports: contextReports,
    authenticatedUserSummary,
    signInWithGoogle,
    authError,
    isOffline,
  } = useFirebase();

  const [choosingAccount, setChoosingAccount] = useState(false);
  const [popupFailed, setPopupFailed] = useState(false);
  async function chooseAdminAccount() {
    if (choosingAccount) return;
    setChoosingAccount(true);
    setPopupFailed(false);
    try {
      await signInWithGoogle();
    } catch {
      setPopupFailed(true);
    } finally {
      setChoosingAccount(false);
    }
  }

  const [activeSection, setActiveSection] =
    useState<AdminSectionId>(initialSection);
  const [sourceOnboardingDraft, setSourceOnboardingDraft] =
    useState<SourceOnboardingPrefill | null>(null);
  const [bannerMessage, setBannerMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Admin state stores (authoritative records start empty until server hydration; never seeds synthetic fixtures)
  const [opportunities, setOpportunities] = useState<OpportunityRecord[]>([]);
  const [reports, setReports] = useState<IssueReportRecord[]>([]);
  const [reviews, setReviews] = useState<ModerationReviewRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditEvent[]>([]);
  const [roleRecords, setRoleRecords] = useState<AdminRoleRecord[]>([]);
  const [selfRole, setSelfRole] = useState<{ uid: string; role: AdminRole } | null>(null);
  const [roleRegistryLoading, setRoleRegistryLoading] = useState<boolean>(false);
  const [roleRegistryErrorState, setRoleRegistryErrorState] = useState<{
    uid: string;
    message: string;
  } | null>(null);
  const [overviewStatus, setOverviewStatus] = useState<
    'idle' | 'loading' | 'ready' | 'unavailable'
  >('idle');
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [overviewPayload, setOverviewPayload] =
    useState<AdminOverviewPayload | null>(null);
  const [diagnosticsStatus, setDiagnosticsStatus] = useState<
    'idle' | 'loading' | 'ready' | 'unavailable'
  >('idle');
  const [diagnosticsError, setDiagnosticsError] = useState<string | null>(null);
  const [catalogueDiagnostics, setCatalogueDiagnostics] =
    useState<(CatalogueDiagnosticsPayload & {employerHealth?:{
      configured:number; checked:number; active:number; rows:(SourceState & {source:string})[]
    }}) | null>(null);
  const [overviewRefreshCounter, setOverviewRefreshCounter] = useState<number>(0);
  const [moderationTab, setModerationTab] = useState<UnifiedModerationTabId>('all_pending');
  const [stagingCountsState, setStagingCountsState] = useState<StagingCountsSummary | null>(null);
  const [stagingInboxAvailability, setStagingInboxAvailability] =
    useState<ModerationInboxAvailability | null>(null);
  const prevAdminUidRef = useRef<string | null>(null);
  const roleRegistryError =
    roleRegistryErrorState && user && roleRegistryErrorState.uid === user.uid
      ? roleRegistryErrorState.message
      : null;
  const [categories, setCategories] = useState<AdminCategoryRecord[]>(
    INITIAL_ADMIN_CATEGORIES
  );
  const [organizations, setOrganizations] = useState<AdminOrganizationRecord[]>(
    () => buildInitialOrganizations([])
  );
  const [tags, setTags] = useState<AdminTagRecord[]>(INITIAL_ADMIN_TAGS);
  const preventSelfApproval = true;

  // Multi-Tenant Organization Portal Admin Queues (hydrated from authoritative server endpoint)
  const [orgAccounts, setOrgAccounts] = useState<OrganizationAccount[]>([]);
  const [orgSubmissions, setOrgSubmissions] = useState<
    OrganizationOpportunitySubmission[]
  >([]);
  const [orgCampaigns, setOrgCampaigns] = useState<
    OrganizationCampaignRecord[]
  >([]);
  const [orgVerificationFilter, setOrgVerificationFilter] = useState<
    OrganizationVerificationStatus | 'all'
  >('all');
  const [orgDecisionReasons, setOrgDecisionReasons] = useState<
    Record<string, string>
  >({});
  const [orgInternalNotes, setOrgInternalNotes] = useState<
    Record<string, string>
  >({});
  const [orgSubmissionFeedback, setOrgSubmissionFeedback] = useState<
    Record<string, string>
  >({});
  const [campaignModReasons, setCampaignModReasons] = useState<
    Record<string, string>
  >({});

  // Monetization & Commercial Strategy (Prompt 30)
  const [monetizationTab, setMonetizationTab] = useState<
    'student_plans' | 'org_packages' | 'sponsorships' | 'experiments' | 'projections'
  >('student_plans');
  const [pricingExperiments] = useState<PricingExperiment[]>(
    INITIAL_PRICING_EXPERIMENTS
  );
  const [sponsoredPlacements] = useState<SponsoredPlacement[]>([
    {
      id: 'sp-placement-01',
      opportunityId: 'opp-tcs-codevita-2026',
      organizationId: 'org-tcs-official',
      organizationName: 'Tata Consultancy Services',
      sponsorshipTier: 'standard_spotlight',
      labelText: 'Sponsored',
      disclosureNotes:
        'Partner spotlight placement for national coding challenge. Hard eligibility evaluation and rank integrity are strictly preserved.',
      startsAt: '2026-11-01T00:00:00Z',
      endsAt: '2026-12-01T23:59:59Z',
      isActive: true,
      impressionsCount: 12450,
      clicksCount: 1840,
      isVerifiedOrgOnly: true,
      preservesEligibilityIntegrity: true,
    },
    {
      id: 'sp-placement-02',
      organizationId: 'org-google-india',
      organizationName: 'Google Summer of Code Mentorship',
      sponsorshipTier: 'digest_sponsor',
      labelText: 'Featured Partner',
      disclosureNotes:
        'Weekly digest header sponsor. No student contact data shared. Open to all enrolled university students.',
      startsAt: '2026-11-10T00:00:00Z',
      endsAt: '2026-12-10T23:59:59Z',
      isActive: true,
      impressionsCount: 8900,
      clicksCount: 950,
      isVerifiedOrgOnly: true,
      preservesEligibilityIntegrity: true,
    },
  ]);
  const [couponTestCode, setCouponTestCode] = useState('EARLYBIRD50');
  const [couponTestPlan, setCouponTestPlan] = useState<StudentPlanId>('pro_annual');
  const [couponTestOutput, setCouponTestOutput] = useState<string | null>(null);
  const [testPlacementOrgVerified, setTestPlacementOrgVerified] = useState(true);
  const [testPlacementNotes, setTestPlacementNotes] = useState(
    'Transparently sponsored placement for university hackathon. Hard eligibility is unchanged.'
  );
  const [integrityCheckOutput, setIntegrityCheckOutput] = useState<{
    valid: boolean;
    reasons: string[];
  } | null>(null);
  const [selectedOppIds, setSelectedOppIds] = useState<string[]>([]);
  const [editingOppId, setEditingOppId] = useState<string | null>(null);
  const [activeModerationOppId, setActiveModerationOppId] = useState<
    string | null
  >(null);
  const [moderationReason, setModerationReason] = useState('');
  const [moderationNotes, setModerationNotes] = useState('');
  const [flagResolutionNotes, setFlagResolutionNotes] = useState<
    Record<string, string>
  >({});
  const [roleForm, setRoleForm] = useState({
    uid: '',
    email: '',
    displayName: '',
    role: 'moderator' as Exclude<AdminRole, 'none'>,
    notes: '',
  });
  const [pendingRoleModal, setPendingRoleModal] = useState<{
    uid: string;
    email: string;
    displayName: string;
    newRole: AdminRole;
    notes?: string;
  } | null>(null);

  // Hydrate admin stores ONLY for verified admin sessions; clear admin-scoped state & caches on logout/non-admin/account switch
  useEffect(() => {
    if (typeof window === 'undefined' || !isAuthReady) return;
    const hasVerifiedAdminAccess = Boolean(overrideRoleForTest || (user && isAdmin));

    if (!hasVerifiedAdminAccess) {
      prevAdminUidRef.current = null;
      queueMicrotask(() => {
        setReports([]);
        setReviews([]);
        setAuditLogs([]);
        setRoleRecords([]);
        setSelfRole(null);
        setRoleRegistryLoading(false);
        setRoleRegistryErrorState(null);
        setOrgDecisionReasons({});
        setOrgInternalNotes({});
        setOrgSubmissionFeedback({});
        setCampaignModReasons({});
        setActiveModerationOppId(null);
        setModerationReason('');
        setModerationNotes('');
        setFlagResolutionNotes({});
        setPendingRoleModal(null);
        setRoleForm({
          uid: '',
          email: '',
          displayName: '',
          role: 'moderator',
          notes: '',
        });
        setSelectedOppIds([]);
        setEditingOppId(null);
        setSourceOnboardingDraft(null);
        setBannerMessage(null);
        setOpportunities([]);
        setCategories(INITIAL_ADMIN_CATEGORIES);
        setOrganizations(buildInitialOrganizations([]));
        setTags(INITIAL_ADMIN_TAGS);
        setOrgAccounts([]);
        setOrgSubmissions([]);
        setOrgCampaigns([]);
        setOverviewPayload(null);
        setOverviewStatus('idle');
        setOverviewError(null);
        setStagingCountsState(null);
        setStagingInboxAvailability(null);
        setModerationTab('all_pending');
        setCatalogueDiagnostics(null);
        setDiagnosticsStatus('idle');
        setDiagnosticsError(null);
        try {
          localStorage.removeItem(LEGACY_REMOVED_ROLE_STORAGE_KEY);
          for (const key of Object.values(ADMIN_STORAGE_KEYS)) {
            localStorage.removeItem(key);
          }
        } catch {
          // Ignore storage cleanup errors
        }
      });
      return;
    }

    const currentUid = user?.uid ?? (overrideRoleForTest ? 'test-admin-uid' : null);
    const switchedBetweenAdmins =
      prevAdminUidRef.current !== null && prevAdminUidRef.current !== currentUid;
    prevAdminUidRef.current = currentUid;

    queueMicrotask(() => {
      if (switchedBetweenAdmins) {
        setAuditLogs([]);
        setRoleRecords([]);
        setOrgAccounts([]);
        setOrgSubmissions([]);
        setOrgCampaigns([]);
        setReports([]);
        setOverviewPayload(null);
        setOverviewStatus('idle');
        setOverviewError(null);
        setStagingCountsState(null);
        setStagingInboxAvailability(null);
        setModerationTab('all_pending');
        setCatalogueDiagnostics(null);
        setDiagnosticsStatus('idle');
        setDiagnosticsError(null);
        setOrgDecisionReasons({});
        setOrgInternalNotes({});
        setOrgSubmissionFeedback({});
        setCampaignModReasons({});
        setActiveModerationOppId(null);
        setModerationReason('');
        setModerationNotes('');
        setFlagResolutionNotes({});
        setPendingRoleModal(null);
        setRoleForm({
          uid: '',
          email: '',
          displayName: '',
          role: 'moderator',
          notes: '',
        });
        setSelectedOppIds([]);
        setEditingOppId(null);
        setSourceOnboardingDraft(null);
        setBannerMessage(null);
        try {
          localStorage.removeItem(LEGACY_REMOVED_ROLE_STORAGE_KEY);
          localStorage.removeItem(ADMIN_STORAGE_KEYS.AUDIT_LOGS);
          localStorage.removeItem(ADMIN_STORAGE_KEYS.REVIEWS);
        } catch {
          // Ignore storage cleanup errors
        }
      }
      try {
        // Authoritative operational records come strictly from server APIs, never browser-local caches
        localStorage.removeItem(ADMIN_STORAGE_KEYS.OPPORTUNITIES);
        localStorage.removeItem(ADMIN_STORAGE_KEYS.REPORTS);
        localStorage.removeItem(ADMIN_STORAGE_KEYS.SOURCES);
        localStorage.removeItem(ADMIN_STORAGE_KEYS.REVIEWS);
        localStorage.removeItem(ADMIN_STORAGE_KEYS.AUDIT_LOGS);
        localStorage.removeItem(LEGACY_REMOVED_ROLE_STORAGE_KEY);

        if (contextOpportunities.length > 0) {
          setOpportunities((prev) =>
            prev.length > 0
              ? prev
              : contextOpportunities.filter((o) => !o.isDemoData)
          );
        }

        const savedCats = localStorage.getItem(ADMIN_STORAGE_KEYS.CATEGORIES);
        if (savedCats) {
          setCategories(JSON.parse(savedCats) as AdminCategoryRecord[]);
        }

        const savedOrgs = localStorage.getItem(ADMIN_STORAGE_KEYS.ORGANIZATIONS);
        if (savedOrgs) {
          setOrganizations(JSON.parse(savedOrgs) as AdminOrganizationRecord[]);
        }

        const savedTags = localStorage.getItem(ADMIN_STORAGE_KEYS.TAGS);
        if (savedTags) {
          setTags(JSON.parse(savedTags) as AdminTagRecord[]);
        }

        // Legacy browser settings cannot override security policy.
        localStorage.removeItem(ADMIN_STORAGE_KEYS.SETTINGS);
      } catch {
        // Ignore storage read errors
      }
    });
  }, [isAuthReady, user, isAdmin, overrideRoleForTest, contextOpportunities, contextReports]);

  // Resolve actor RBAC identity — strictly from durable authoritative role records (never client fixtures/claims)
  const actor = useMemo(() => {
    if (overrideRoleForTest) {
      return {
        uid: user?.uid || 'test-admin-uid',
        email: user?.email || 'test-admin@eligibleiq.in',
        displayName: user?.displayName || 'Test Admin',
        emailVerified: true,
        role: overrideRoleForTest,
      };
    }
    if (!user || !isAdmin) {
      return {
        uid: user?.uid || 'anonymous',
        email: user?.email || '',
        displayName: user?.displayName || 'Guest',
        emailVerified: Boolean(user?.emailVerified),
        role: 'none' as AdminRole,
      };
    }
    return { uid: user.uid, email: user.email || '', displayName: user.displayName || 'Admin', emailVerified: user.emailVerified, role: selfRole?.uid === user.uid ? selfRole.role : 'none' as AdminRole };
  }, [user, isAdmin, selfRole, overrideRoleForTest]);

  // Fetch authoritative admin role records from the server role registry API (fails closed if unavailable)
  useEffect(() => {
    if (!isAuthReady || !user || !isAdmin || overrideRoleForTest) return;
    const controller = new AbortController();
    let cancelled = false;
    const expectedUid = user.uid;
    (async () => {
      await Promise.resolve();
      if (cancelled) return;
      setRoleRegistryLoading(true);
      setSelfRole(null);
      setRoleRecords([]);
      setRoleRegistryErrorState(null);
      try {
        const token = await user.getIdToken(false);
        const selfResponse = await fetch('/api/v1/admin/roles?self=1', {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
          credentials: 'same-origin',
          signal: controller.signal,
        });
        const selfPayload = await selfResponse.json();
        if (cancelled) return;
        const role = selfPayload.data?.role as AdminRole;
        if (!selfResponse.ok || !selfPayload.success || selfPayload.data?.uid !== expectedUid || !hasAdminPermission(role, 'view_admin_dashboard')) {
          setSelfRole(null);
          setRoleRecords([]);
          setRoleRegistryErrorState({
            uid: expectedUid,
            message: 'Administrative authorization unavailable.',
          });
          return;
        }
        setSelfRole({ uid: expectedUid, role });
        if (!hasAdminPermission(role, 'view_users_and_roles')) { setRoleRecords([]); return; }
        const res = await fetch('/api/v1/admin/roles', {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
          },
          cache: 'no-store',
          credentials: 'same-origin',
          signal: controller.signal,
        });
        const payload = (await res.json()) as {
          success?: boolean;
          error?: { message?: string };
          data?: {
            roles?: AdminRoleRecord[];
          };
        };
        if (cancelled) return;
        if (!res.ok || !payload?.success || !Array.isArray(payload.data?.roles)) {
          setRoleRecords([]);
          setRoleRegistryErrorState({
            uid: expectedUid,
            message:
              payload?.error?.message ||
              'Authoritative administrative role registry is unavailable. Failing closed.',
          });
          return;
        }
        setRoleRecords(payload.data.roles);
      } catch (err) {
        if (!cancelled && !(err instanceof Error && err.name === 'AbortError')) {
          setSelfRole(null);
          setRoleRecords([]);
          setRoleRegistryErrorState({
            uid: expectedUid,
            message:
              'Failed to reach authoritative administrative role registry. Failing closed.',
          });
        }
      } finally {
        if (!cancelled) {
          setRoleRegistryLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [isAuthReady, user, isAdmin, overrideRoleForTest]);

  // Fetch authoritative server operational overview records (never substitutes seeded fixtures or localStorage)
  useEffect(() => {
    if (!hasAdminPermission(actor.role, 'view_admin_dashboard')) return;
    const controller = new AbortController();
    let cancelled = false;

    (async () => {
      await Promise.resolve();
      if (cancelled) return;

      if (!user) {
        setOverviewPayload(null);
        setOverviewStatus('unavailable');
        setOverviewError(
          'Sign in with a verified administrative session to load live server records.'
        );
        setCatalogueDiagnostics(null);
        setDiagnosticsStatus('unavailable');
        setDiagnosticsError(
          'Sign in with a verified administrative session to inspect collection counts.'
        );
        return;
      }

      setOverviewStatus('loading');
      setOverviewError(null);
      setDiagnosticsStatus('loading');
      setDiagnosticsError(null);

      try {
        const token = await user.getIdToken(false);
        const [overviewFetch, diagnosticsFetch] = await Promise.allSettled([
          fetch('/api/v1/admin/overview', {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${token}`,
            },
            cache: 'no-store',
            credentials: 'same-origin',
            signal: controller.signal,
          }),
          fetch('/api/v1/admin/catalogue-diagnostics', {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${token}`,
            },
            cache: 'no-store',
            credentials: 'same-origin',
            signal: controller.signal,
          }),
        ]);
        if (cancelled) return;

        if (diagnosticsFetch.status === 'fulfilled') {
          try {
            const diagRes = diagnosticsFetch.value;
            const diagBody = (await diagRes.json()) as {
              success?: boolean;
              data?: CatalogueDiagnosticsPayload;
              error?: { message?: string };
            };
            if (!cancelled) {
              if (diagRes.ok && diagBody.success && diagBody.data) {
                setCatalogueDiagnostics(diagBody.data);
                setDiagnosticsStatus('ready');
                setDiagnosticsError(null);
              } else {
                setDiagnosticsStatus((prev) => (prev === 'ready' ? 'ready' : 'unavailable'));
                setDiagnosticsError(
                  sanitizeUserFacingError(
                    diagBody.error?.message,
                    'Collection diagnostics are temporarily unavailable.'
                  )
                );
              }
            }
          } catch {
            if (!cancelled) {
              setDiagnosticsStatus((prev) => (prev === 'ready' ? 'ready' : 'unavailable'));
              setDiagnosticsError('Collection diagnostics could not be parsed.');
            }
          }
        } else if (
          !(
            diagnosticsFetch.reason instanceof Error &&
            diagnosticsFetch.reason.name === 'AbortError'
          )
        ) {
          setDiagnosticsStatus((prev) => (prev === 'ready' ? 'ready' : 'unavailable'));
          setDiagnosticsError('Collection diagnostics endpoint could not be reached.');
        }

        if (overviewFetch.status !== 'fulfilled') {
          throw overviewFetch.reason;
        }
        const res = overviewFetch.value;
        const body = (await res.json()) as {
          success?: boolean;
          data?: AdminOverviewPayload;
          error?: { message?: string };
        };
        if (cancelled) return;

        if (!res.ok || !body.success || !body.data) {
          setOverviewPayload((prev) => prev);
          setOverviewStatus((prevStatus) =>
            prevStatus === 'ready' ? 'ready' : 'unavailable'
          );
          setOverviewError(
            sanitizeUserFacingError(
              body.error?.message,
              'Authoritative administrative data is temporarily unavailable.'
            )
          );
          return;
        }

        const payload = body.data;
        setOverviewPayload(payload);
        setOverviewStatus('ready');
        setOverviewError(null);

        if (payload.domains.catalogue.status === 'available') {
          setOpportunities(
            payload.records.opportunities.filter((o) => !o.isDemoData)
          );
        }
        if (payload.domains.reports.status === 'available') {
          setReports(payload.records.reports);
        }
        if (payload.domains.organizations.status === 'available') {
          setOrgAccounts(payload.records.orgAccounts);
        }
        if (payload.domains.submissions.status === 'available') {
          setOrgSubmissions(payload.records.orgSubmissions);
        }
        if (payload.domains.campaigns.status === 'available') {
          setOrgCampaigns(payload.records.orgCampaigns);
        }
        if (payload.domains.auditLogs.status === 'available') {
          setAuditLogs(payload.records.recentAuditLogs);
        }
      } catch (err) {
        if (!cancelled && !(err instanceof Error && err.name === 'AbortError')) {
          setOverviewPayload((prev) => prev);
          setOverviewStatus((prevStatus) =>
            prevStatus === 'ready' ? 'ready' : 'unavailable'
          );
          setOverviewError(
            typeof navigator !== 'undefined' && navigator.onLine === false
              ? 'Offline connection prevented loading the admin overview service.'
              : 'Unable to reach the authoritative admin overview service. Check connectivity and retry.'
          );
        }
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [actor.role, user, overviewRefreshCounter]);

  // Attach Firestore listeners for immutable audit logs ONLY when backed by verified admin authorization
  useEffect(() => {
    if (!isAuthReady || !db || !user || !isAdmin || actor.role === 'none') return;

    let cancelled = false;
    const unsubAudit = onSnapshot(
      collection(db, 'adminAuditLogs'),
      (snap) => {
        if (cancelled) return;
        if (!snap.empty) {
          const remoteLogs: AdminAuditEvent[] = [];
          snap.forEach((d) => remoteLogs.push(d.data() as AdminAuditEvent));
          setAuditLogs((prev) => {
            const map = new Map<string, AdminAuditEvent>();
            prev.forEach((e) => map.set(e.id, e));
            remoteLogs.forEach((e) => map.set(e.id, e));
            return Array.from(map.values()).sort((a, b) =>
              b.timestamp.localeCompare(a.timestamp)
            );
          });
        }
      },
      () => {
        // Non-fatal
      }
    );

    return () => {
      cancelled = true;
      unsubAudit();
    };
  }, [isAuthReady, db, user, isAdmin, actor.role]);

  const notify = useCallback(
    (type: 'success' | 'error', text: string) => {
      setBannerMessage({
        type,
        text: type === 'error' ? sanitizeUserFacingError(text) : text,
      });
    },
    []
  );

  const appendAuditEvent = useCallback(async (event: AdminAuditEvent) => {
    // Authoritative audit events are persisted server-side; keep UI local log state only.
    setAuditLogs((prev) => {
      const next = [event, ...prev];
      try {
        localStorage.setItem(
          ADMIN_STORAGE_KEYS.AUDIT_LOGS,
          JSON.stringify(next)
        );
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const persistOpportunities = useCallback(
    async (
      nextList: OpportunityRecord[],
      changedOpp?: OpportunityRecord,
      _isNew?: boolean
    ): Promise<{ ok: boolean; opportunity?: OpportunityRecord; error?: string }> => {
      void _isNew;
      if (changedOpp?.isDemoData) {
        return {
          ok: false,
          error: 'Synthetic Demo Data cannot be persisted to the live catalogue.',
        };
      }

      if (overrideRoleForTest && !user) {
        setOpportunities(nextList);
        return { ok: true, opportunity: changedOpp };
      }

      if (!(user && isAdmin && actor.role !== 'none' && actor.role !== 'viewer')) {
        return {
          ok: false,
          error: 'Verified administrative privileges are required to persist catalogue changes.',
        };
      }

      if (!changedOpp) {
        return {
          ok: false,
          error: 'An explicit opportunity record is required for authoritative server persistence.',
        };
      }

      const targetStatus =
        changedOpp.lifecycleState === 'rejected'
          ? 'rejected'
          : changedOpp.lifecycleState === 'archived'
            ? 'archived'
            : changedOpp.status === 'published'
              ? 'published'
              : changedOpp.status === 'expired'
                ? 'expired'
                : changedOpp.lifecycleState === 'discovered'
                  ? 'draft'
                  : 'pending_review';

      try {
        const token = await user.getIdToken(false);
        const res = await fetch('/api/v1/admin/opportunities', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            id: changedOpp.id,
            title: changedOpp.title,
            organization: changedOpp.organization,
            category: changedOpp.category,
            classification: changedOpp.classification,
            summary: changedOpp.summary,
            location: changedOpp.location,
            workMode: changedOpp.workMode,
            compensation: changedOpp.compensation,
            compensationType: changedOpp.compensationType,
            deadline: changedOpp.deadline,
            deadlineType: changedOpp.deadlineType,
            eligibleStages: changedOpp.eligibleStages,
            eligibleDegrees: changedOpp.eligibleDegrees,
            eligibleBranches: changedOpp.eligibleBranches,
            eligibleBatches: changedOpp.eligibleBatches,
            maxExperienceMonths: Math.min(
              120,
              Math.max(0, Number(changedOpp.maxExperienceMonths) || 0)
            ),
            minCgpa: changedOpp.minCgpa,
            minPercentage: changedOpp.minPercentage,
            noActiveBacklogsRequired: changedOpp.noActiveBacklogsRequired,
            ambiguousEligibilityNote: changedOpp.ambiguousEligibilityNote,
            requiredSkills: changedOpp.requiredSkills,
            requiredExam: changedOpp.requiredExam || 'None',
            officialUrl: changedOpp.officialUrl,
            applicationUrl: changedOpp.applicationUrl,
            canonicalUrl: changedOpp.canonicalUrl,
            sourceType: changedOpp.sourceType,
            sourceName: changedOpp.sourceName,
            primarySourceId: changedOpp.primarySourceId,
            selectionProcess: changedOpp.selectionProcess,
            requiredDocuments: changedOpp.requiredDocuments,
            openingDate: changedOpp.openingDate,
            assessmentDate: changedOpp.assessmentDate,
            applicationFee: changedOpp.applicationFee,
            applicationInstructions: changedOpp.applicationInstructions,
            importantDates: changedOpp.importantDates,
            supportingEvidence: changedOpp.supportingEvidence,
            verificationStatus: changedOpp.verificationStatus,
            verificationMethod: changedOpp.verificationMethod,
            verificationNotes: changedOpp.verificationNotes,
            targetStatus,
            preventSelfApproval: preventSelfApproval,
          }),
          cache: 'no-store',
          credentials: 'same-origin',
        });

        const payload = (await res.json().catch(() => null)) as {
          success?: boolean;
          data?: { opportunity?: OpportunityRecord };
          error?: { message?: string };
        } | null;

        if (!res.ok || !payload?.success || !payload.data?.opportunity) {
          return {
            ok: false,
            error:
              payload?.error?.message ||
              'Server persistence failed. Opportunity state was not published.',
          };
        }

        const persisted = payload.data.opportunity;
        setOpportunities((prev) => [
          persisted,
          ...prev.filter((o) => o.id !== persisted.id),
        ]);
        return { ok: true, opportunity: persisted };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Network error while persisting opportunity. No changes were published.',
        };
      }
    },
    [user, isAdmin, actor.role, overrideRoleForTest, preventSelfApproval]
  );

  const transitionOpportunityServer = useCallback(
    async (
      opp: OpportunityRecord,
      targetStatus: 'published' | 'pending_review' | 'expired' | 'rejected' | 'archived',
      reason?: string
    ): Promise<{ ok: boolean; opportunity?: OpportunityRecord; error?: string }> => {
      if (opp.isDemoData && targetStatus === 'published') {
        return {
          ok: false,
          error: 'Synthetic Demo Data cannot be published to live discovery.',
        };
      }

      if (overrideRoleForTest && !user) {
        if (targetStatus === 'published') {
          const hasVerifiedStatus = VERIFIED_STATUSES.includes(
            (opp.verificationStatus ?? '') as (typeof VERIFIED_STATUSES)[number]
          );
          const hasEvidence = hasExplicitVerificationEvidence({
            verificationMethod: opp.verificationMethod,
            verificationNotes: opp.verificationNotes,
            supportingEvidence: opp.supportingEvidence,
          });
          if (!hasVerifiedStatus || !hasEvidence) {
            return {
              ok: false,
              error:
                'Publishing requires explicit verified status and recorded verification evidence.',
            };
          }
        }
        const mapped = mapLifecycleToOpportunityFields(
          targetStatus,
          opp.verificationStatus
        );
        const nowIso = new Date().toISOString();
        const updated: OpportunityRecord = {
          ...opp,
          status: mapped.status,
          lifecycleState: mapped.lifecycleState,
          verificationStatus: mapped.verificationStatus,
          lastChecked: nowIso,
          lastContentChangeAt: nowIso,
          ...(targetStatus === 'published'
            ? { lastVerifiedAt: nowIso, verifiedBy: actor.uid }
            : {}),
          revisionCount: (opp.revisionCount || 0) + 1,
        };
        setOpportunities((prev) =>
          prev.map((item) => (item.id === opp.id ? updated : item))
        );
        return { ok: true, opportunity: updated };
      }

      if (!(user && isAdmin && actor.role !== 'none' && actor.role !== 'viewer')) {
        return {
          ok: false,
          error: 'Verified administrative privileges are required for lifecycle transitions.',
        };
      }

      try {
        const token = await user.getIdToken(false);
        const res = await fetch('/api/v1/admin/opportunities', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            opportunityId: opp.id,
            targetStatus,
            reason: reason?.trim() || undefined,
            verificationStatus:
              targetStatus === 'published' ? opp.verificationStatus : undefined,
            verificationMethod: opp.verificationMethod,
            verificationNotes: opp.verificationNotes,
            preventSelfApproval: preventSelfApproval,
          }),
          cache: 'no-store',
          credentials: 'same-origin',
        });

        const payload = (await res.json().catch(() => null)) as {
          success?: boolean;
          data?: { opportunity?: OpportunityRecord };
          error?: { message?: string };
        } | null;

        if (!res.ok || !payload?.success || !payload.data?.opportunity) {
          return {
            ok: false,
            error:
              payload?.error?.message ||
              'Server rejected opportunity lifecycle transition.',
          };
        }

        const updated = payload.data.opportunity;
        setOpportunities((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item))
        );
        return { ok: true, opportunity: updated };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Network error while updating opportunity lifecycle state.',
        };
      }
    },
    [
      user,
      isAdmin,
      actor.role,
      actor.uid,
      overrideRoleForTest,
      preventSelfApproval,
    ]
  );

  // ============================================================================
  // CMS STATE & HANDLERS (D06.02 OPPORTUNITY MANAGEMENT STUDIO)
  // ============================================================================

  const [cmsSearchQuery, setCmsSearchQuery] = useState('');
  const [cmsStatusFilter, setCmsStatusFilter] =
    useState<AdminCmsStatusFilter>('all');
  const [cmsCategoryFilter, setCmsCategoryFilter] = useState<
    OpportunityCategory | 'All'
  >('All');
  const [cmsSourceTypeFilter, setCmsSourceTypeFilter] = useState<
    SourceCategory | 'All'
  >('All');
  const [cmsSortBy, setCmsSortBy] = useState<AdminCmsSortMode>('deadline_asc');
  const [cmsPage, setCmsPage] = useState(1);

  // Create / Edit Form State (strictly blank defaults; never invents sample values)
  const [cmsForm, setCmsForm] = useState<OpportunityCmsInput>(DEFAULT_CMS_FORM);
  const [cmsSkillsText, setCmsSkillsText] = useState('');
  const [cmsDegreesText, setCmsDegreesText] = useState('');
  const [cmsBranchesText, setCmsBranchesText] = useState('');
  const [cmsBatchesText, setCmsBatchesText] = useState('');
  const [cmsMaxExperienceText, setCmsMaxExperienceText] = useState('');
  const [cmsDocumentsText, setCmsDocumentsText] = useState('');
  const [cmsMinCgpaText, setCmsMinCgpaText] = useState('');
  const [cmsMinPercentageText, setCmsMinPercentageText] = useState('');
  const [cmsFieldErrors, setCmsFieldErrors] = useState<Record<string, string>>(
    {}
  );
  const [cmsIsSaving, setCmsIsSaving] = useState(false);
  const [previewOpportunity, setPreviewOpportunity] =
    useState<OpportunityRecord | null>(null);

  const openEditOpportunity = (opp: OpportunityRecord) => {
    setEditingOppId(opp.id);
    setCmsForm({
      id: opp.id,
      title: opp.title,
      organization: opp.organization,
      summary: opp.summary,
      category: opp.category,
      classification: opp.classification,
      location: opp.location,
      workMode: opp.workMode,
      compensation: opp.compensation,
      compensationType: opp.compensationType,
      openingDate: opp.openingDate || '',
      assessmentDate: opp.assessmentDate || '',
      applicationFee: opp.applicationFee || '',
      applicationInstructions: opp.applicationInstructions || '',
      importantDates: opp.importantDates || '',
      deadline: opp.deadline,
      deadlineType: opp.deadlineType,
      eligibleStages: [...opp.eligibleStages],
      eligibleDegrees: [...opp.eligibleDegrees],
      eligibleBranches: opp.eligibleBranches ? [...opp.eligibleBranches] : [],
      eligibleBatches: [...opp.eligibleBatches],
      maxExperienceMonths: opp.maxExperienceMonths ?? 0,
      minCgpa: opp.minCgpa,
      minPercentage: opp.minPercentage,
      noActiveBacklogsRequired: Boolean(opp.noActiveBacklogsRequired),
      ambiguousEligibilityNote: opp.ambiguousEligibilityNote || '',
      requiredSkills: [...opp.requiredSkills],
      requiredExam: opp.requiredExam || '',
      officialUrl: opp.officialUrl,
      applicationUrl: opp.applicationUrl || '',
      canonicalUrl: opp.canonicalUrl || opp.officialUrl,
      sourceName: opp.sourceName,
      sourceType: opp.sourceType,
      primarySourceId: opp.primarySourceId,
      selectionProcess: opp.selectionProcess || '',
      requiredDocuments: opp.requiredDocuments ? [...opp.requiredDocuments] : [],
      supportingEvidence: opp.supportingEvidence || '',
      verificationMethod: opp.verificationMethod || '',
      verificationNotes: opp.verificationNotes || '',
      verificationStatus: opp.verificationStatus || 'needs_review',
      targetLifecycleStatus: getCanonicalLifecycleStatus(opp),
    });
    setCmsSkillsText(opp.requiredSkills.join(', '));
    setCmsDegreesText(opp.eligibleDegrees.join(', '));
    setCmsBranchesText((opp.eligibleBranches || []).join(', '));
    setCmsBatchesText(opp.eligibleBatches.join(', '));
    setCmsMaxExperienceText(String(opp.maxExperienceMonths));
    setCmsDocumentsText((opp.requiredDocuments || []).join('\n'));
    setCmsMinCgpaText(typeof opp.minCgpa === 'number' ? String(opp.minCgpa) : '');
    setCmsMinPercentageText(
      typeof opp.minPercentage === 'number' ? String(opp.minPercentage) : ''
    );
    setCmsFieldErrors({});
    setActiveSection('create_opportunity');
  };

  const resetCreateForm = () => {
    setEditingOppId(null);
    setCmsForm(DEFAULT_CMS_FORM);
    setCmsSkillsText('');
    setCmsDegreesText('');
    setCmsBranchesText('');
    setCmsBatchesText('');
    setCmsMaxExperienceText('');
    setCmsDocumentsText('');
    setCmsMinCgpaText('');
    setCmsMinPercentageText('');
    setCmsFieldErrors({});
  };

  const handleSaveOpportunityCms = async (
    targetStatus: OpportunityLifecycleStatus
  ) => {
    const batchResult = parseGraduationBatches(cmsBatchesText);
    const localErrors: Record<string, string> = {};

    if (batchResult.invalidTokens.length > 0) {
      localErrors.eligibleBatches = `Invalid graduation year token(s): ${batchResult.invalidTokens.join(', ')}`;
    }

    const expTrimmed = cmsMaxExperienceText.trim();
    const parsedMaxExperience =
      expTrimmed.length > 0 ? Number(expTrimmed) : Number.NaN;
    if (
      expTrimmed.length === 0 ||
      !Number.isInteger(parsedMaxExperience) ||
      parsedMaxExperience < 0 ||
      parsedMaxExperience > 120
    ) {
      localErrors.maxExperienceMonths =
        'Enter an explicit maximum experience in months between 0 and 120 (use 0 for freshers).';
    }

    const parsedMinCgpa =
      cmsMinCgpaText.trim().length > 0 ? Number(cmsMinCgpaText.trim()) : undefined;
    if (
      parsedMinCgpa !== undefined &&
      (Number.isNaN(parsedMinCgpa) || parsedMinCgpa < 0 || parsedMinCgpa > 10)
    ) {
      localErrors.minCgpa = 'Minimum CGPA must be between 0 and 10.';
    }

    const parsedMinPercentage =
      cmsMinPercentageText.trim().length > 0
        ? Number(cmsMinPercentageText.trim())
        : undefined;
    if (
      parsedMinPercentage !== undefined &&
      (Number.isNaN(parsedMinPercentage) ||
        parsedMinPercentage < 0 ||
        parsedMinPercentage > 100)
    ) {
      localErrors.minPercentage = 'Minimum percentage must be between 0 and 100.';
    }

    if (Object.keys(localErrors).length > 0) {
      setCmsFieldErrors(localErrors);
      notify('error', Object.values(localErrors)[0]);
      return;
    }

    const payload: OpportunityCmsInput = {
      ...cmsForm,
      eligibleBatches: batchResult.batches,
      eligibleDegrees: parseCsvStrings(cmsDegreesText),
      eligibleBranches: parseCsvStrings(cmsBranchesText),
      requiredSkills: parseCsvStrings(cmsSkillsText),
      requiredDocuments: parseLineStrings(cmsDocumentsText),
      maxExperienceMonths: parsedMaxExperience,
      minCgpa: parsedMinCgpa,
      minPercentage: parsedMinPercentage,
      targetLifecycleStatus: targetStatus,
    };

    if (targetStatus === 'published') {
      const hasVerifiedStatus = VERIFIED_STATUSES.includes(
        (payload.verificationStatus ?? '') as (typeof VERIFIED_STATUSES)[number]
      );
      if (!hasVerifiedStatus || !hasExplicitVerificationEvidence(payload)) {
        setCmsFieldErrors({
          verificationEvidence:
            'Publishing requires verified status and recorded verification evidence.',
        });
        notify(
          'error',
          'Select Officially verified or Verified third-party and record verification evidence before publishing.'
        );
        return;
      }
    }

    const existingOpp = editingOppId
      ? opportunities.find((o) => o.id === editingOppId) || null
      : null;

    if (
      targetStatus === 'published' &&
      preventSelfApproval &&
      existingOpp &&
      getCanonicalLifecycleStatus(existingOpp) === 'pending_review' &&
      existingOpp.createdBy &&
      existingOpp.createdBy === actor.uid
    ) {
      notify(
        'error',
        'Self-approval protection: submitters cannot publish their own pending review listing.'
      );
      return;
    }

    const outcome = upsertOpportunityFromCms({
      actor,
      input: payload,
      existingOpportunity: existingOpp,
      existingCatalog: opportunities,
    });

    if (!outcome.success || !outcome.opportunity) {
      setCmsFieldErrors(outcome.fieldErrors || {});
      notify('error', outcome.error || 'Could not save opportunity.');
      return;
    }

    const saved = outcome.opportunity;
    const nextList = existingOpp
      ? opportunities.map((o) => (o.id === saved.id ? saved : o))
      : [saved, ...opportunities];

    setCmsIsSaving(true);
    try {
      const persisted = await persistOpportunities(nextList, saved, !existingOpp);
      if (!persisted.ok) {
        notify('error', persisted.error || 'Could not persist opportunity.');
        return;
      }
      if (outcome.auditEvent) {
        await appendAuditEvent(outcome.auditEvent);
      }

      setCmsFieldErrors({});
      notify(
        'success',
        `${existingOpp ? 'Updated' : 'Created'} "${saved.title}" (${OPPORTUNITY_LIFECYCLE_LABELS[targetStatus]}).`
      );
      setActiveSection('opportunities');
    } finally {
      setCmsIsSaving(false);
    }
  };

  const handleLifecycleQuickTransition = async (
    opp: OpportunityRecord,
    nextStatus: OpportunityLifecycleStatus,
    reason?: string
  ) => {
    const currentStatus = getCanonicalLifecycleStatus(opp);
    const check = validateLifecycleTransition({
      actor,
      currentStatus,
      nextStatus,
      opportunityCreatedBy: opp.createdBy,
      preventSelfApproval: preventSelfApproval,
      reason,
    });

    if (!check.allowed) {
      notify('error', check.error || 'Transition not permitted.');
      return;
    }

    let persisted: { ok: boolean; opportunity?: OpportunityRecord; error?: string };

    if (
      nextStatus === 'published' ||
      nextStatus === 'pending_review' ||
      nextStatus === 'expired' ||
      nextStatus === 'rejected' ||
      nextStatus === 'archived'
    ) {
      persisted = await transitionOpportunityServer(opp, nextStatus, reason);
    } else {
      const mapped = mapLifecycleToOpportunityFields(
        nextStatus,
        opp.verificationStatus
      );
      const nowIso = new Date().toISOString();
      const updated: OpportunityRecord = {
        ...opp,
        status: mapped.status,
        lifecycleState: mapped.lifecycleState,
        verificationStatus: mapped.verificationStatus,
        lastChecked: nowIso,
        lastContentChangeAt: nowIso,
        revisionCount: (opp.revisionCount || 0) + 1,
      };
      const nextList = opportunities.map((o) =>
        o.id === opp.id ? updated : o
      );
      persisted = await persistOpportunities(nextList, updated, false);
    }

    if (!persisted.ok) {
      notify('error', persisted.error || 'Transition could not be persisted.');
      return;
    }

    const actionMap: Record<
      OpportunityLifecycleStatus,
      AdminAuditActionType
    > = {
      draft: 'opportunity_edited',
      pending_review: 'opportunity_submitted',
      approved: 'opportunity_approved',
      published: 'opportunity_published',
      rejected: 'opportunity_rejected',
      archived: 'opportunity_archived',
      expired: 'opportunity_expired',
    };

    await appendAuditEvent(
      createAdminAuditEvent({
        actor,
        action: actionMap[nextStatus],
        targetEntityType: 'opportunity',
        targetEntityId: opp.id,
        targetLabel: `${opp.title} (${opp.organization})`,
        previousState: currentStatus,
        newState: nextStatus,
        reason,
      })
    );

    notify(
      'success',
      `Transitioned "${opp.title}" to ${OPPORTUNITY_LIFECYCLE_LABELS[nextStatus]}.`
    );
  };

  const handleBulkLifecycleAction = async (
    targetStatus: 'published' | 'archived' | 'expired'
  ) => {
    if (selectedOppIds.length === 0) return;
    const perm =
      targetStatus === 'published'
        ? assertAdminPermission(actor, 'publish_opportunity')
        : assertAdminPermission(actor, 'archive_expire_opportunity');
    if (!perm.allowed) {
      notify('error', perm.error || 'Permission denied for bulk action.');
      return;
    }

    const selectedOpps = opportunities.filter((o) =>
      selectedOppIds.includes(o.id)
    );
    let succeededCount = 0;
    const failures: string[] = [];

    for (const opp of selectedOpps) {
      const persisted = await transitionOpportunityServer(opp, targetStatus);
      if (persisted.ok) {
        succeededCount += 1;
      } else {
        failures.push(`${opp.title}: ${persisted.error || 'failed'}`);
      }
    }

    if (succeededCount === 0) {
      notify('error', failures[0] || 'Bulk action could not be persisted.');
      return;
    }

    await appendAuditEvent(
      createAdminAuditEvent({
        actor,
        action:
          targetStatus === 'published'
            ? 'opportunity_published'
            : targetStatus === 'archived'
              ? 'opportunity_archived'
              : 'opportunity_expired',
        targetEntityType: 'opportunity',
        targetEntityId: `bulk-${succeededCount}`,
        targetLabel: `Bulk ${targetStatus} (${succeededCount} opportunities)`,
        newState: targetStatus,
      })
    );
    setSelectedOppIds([]);
    notify(
      failures.length > 0 ? 'error' : 'success',
      failures.length > 0
        ? `Updated ${succeededCount} listing(s); ${failures.length} blocked (${failures[0]}).`
        : `Applied "${OPPORTUNITY_LIFECYCLE_LABELS[targetStatus]}" to ${succeededCount} selected listings.`
    );
  };

  // ============================================================================
  // MODERATION QUEUE & 10-POINT CHECKLIST HANDLERS (PHASE 5)
  // ============================================================================

  const [checklistState, setChecklistState] =
    useState<ModerationChecklistState>(DEFAULT_MODERATION_CHECKLIST);

  const pendingModerationOpps = useMemo(() => {
    return opportunities.filter((o) => {
      if (o.isDemoData) return false;
      const lc = getCanonicalLifecycleStatus(o);
      return (
        lc === 'pending_review' ||
        lc === 'draft' ||
        lc === 'approved' ||
        o.verificationStatus === 'needs_review'
      );
    });
  }, [opportunities]);

  const activeModerationOpp = useMemo(
    () =>
      opportunities.find((o) => o.id === activeModerationOppId) ||
      pendingModerationOpps[0] ||
      null,
    [opportunities, activeModerationOppId, pendingModerationOpps]
  );

  const checklistReadiness = useMemo(
    () => evaluateChecklistReadiness(checklistState),
    [checklistState]
  );

  const handleModerationDecision = async (
    decision: ModerationReviewRecord['decision']
  ) => {
    if (!activeModerationOpp) return;
    const outcome = executeModerationAction({
      actor,
      opportunity: activeModerationOpp,
      decision,
      checklist: checklistState,
      actionReason: moderationReason,
      reviewNotes: moderationNotes,
      preventSelfApproval: preventSelfApproval,
    });

    if (!outcome.success || !outcome.updatedOpportunity) {
      notify('error', outcome.error || 'Moderation action failed.');
      return;
    }

    const nextOpps = opportunities.map((o) =>
      o.id === outcome.updatedOpportunity!.id ? outcome.updatedOpportunity! : o
    );
    const persisted = await persistOpportunities(nextOpps, outcome.updatedOpportunity, false);
    if (!persisted.ok) {
      notify('error', persisted.error || 'Moderation decision could not be persisted.');
      return;
    }

    if (outcome.reviewRecord) {
      const nextReviews = [outcome.reviewRecord, ...reviews];
      setReviews(nextReviews);
      try {
        localStorage.setItem(
          ADMIN_STORAGE_KEYS.REVIEWS,
          JSON.stringify(nextReviews)
        );
      } catch {
        // ignore
      }
    }

    if (outcome.auditEvent) {
      await appendAuditEvent(outcome.auditEvent);
    }

    setModerationReason('');
    setModerationNotes('');
    setChecklistState(DEFAULT_MODERATION_CHECKLIST);
    notify(
      'success',
      `Moderation decision "${decision}" recorded for "${activeModerationOpp.title}".`
    );
  };

  const handleResolveOrDismissFlag = async (
    report: IssueReportRecord,
    resolution: 'resolved' | 'dismissed'
  ) => {
    const perm = assertAdminPermission(actor, 'manage_moderation_flags');
    if (!perm.allowed) {
      notify('error', perm.error || 'Permission denied.');
      return;
    }
    const note = (flagResolutionNotes[report.id] || '').trim();
    if (note.length < 5) {
      notify(
        'error',
        'Please provide a resolution/dismissal explanation (at least 5 characters).'
      );
      return;
    }

    const nextReports = reports.map((r) =>
      r.id === report.id
        ? { ...r, status: resolution, resolutionNotes: note }
        : r
    );
    setReports(nextReports);
    try {
      localStorage.setItem(
        ADMIN_STORAGE_KEYS.REPORTS,
        JSON.stringify(nextReports)
      );
    } catch {
      // ignore
    }

    await appendAuditEvent(
      createAdminAuditEvent({
        actor,
        action: resolution === 'resolved' ? 'flag_resolved' : 'flag_dismissed',
        targetEntityType: 'flag',
        targetEntityId: report.id,
        targetLabel: `Flag on ${report.opportunityTitle} (${report.reason})`,
        previousState: 'open',
        newState: resolution,
        reason: note,
      })
    );

    notify(
      'success',
      `Flag on "${report.opportunityTitle}" marked as ${resolution}.`
    );
  };

  // ============================================================================
  // TAXONOMY & ROLE MANAGEMENT HANDLERS (PHASE 7 & PHASE 9)
  // ============================================================================

  const [newOrgForm, setNewOrgForm] = useState({
    name: '',
    website: 'https://',
    organizationType:
      'Technology / Corporate' as AdminOrganizationRecord['organizationType'],
    description: '',
  });

  const handleAddOrganization = async (e: React.FormEvent) => {
    e.preventDefault();
    const perm = assertAdminPermission(actor, 'manage_taxonomy');
    if (!perm.allowed) {
      notify('error', perm.error || 'Permission denied.');
      return;
    }
    const check = validateNewOrganization(
      newOrgForm.name,
      newOrgForm.website,
      organizations
    );
    if (!check.valid) {
      notify('error', check.error || 'Invalid organization.');
      return;
    }

    const created: AdminOrganizationRecord = {
      id: `org-${Date.now().toString(36)}`,
      name: newOrgForm.name.trim(),
      website: newOrgForm.website.trim(),
      organizationType: newOrgForm.organizationType,
      description:
        newOrgForm.description.trim() ||
        `Verified organization in EligibleIQ directory.`,
      verificationState: 'Verified',
      updatedAt: new Date().toISOString().slice(0, 10),
    };
    const nextOrgs = [created, ...organizations];
    setOrganizations(nextOrgs);
    try {
      localStorage.setItem(
        ADMIN_STORAGE_KEYS.ORGANIZATIONS,
        JSON.stringify(nextOrgs)
      );
    } catch {
      // ignore
    }
    await appendAuditEvent(
      createAdminAuditEvent({
        actor,
        action: 'organization_created',
        targetEntityType: 'organization',
        targetEntityId: created.id,
        targetLabel: created.name,
        newState: 'Verified',
      })
    );
    setNewOrgForm({
      name: '',
      website: 'https://',
      organizationType: 'Technology / Corporate',
      description: '',
    });
    notify('success', `Added "${created.name}" to Organization Directory.`);
  };

  const handleConfirmRoleChange = async () => {
    if (!pendingRoleModal) return;
    const validation = validateRoleAssignmentChange({
      actor,
      targetUid: pendingRoleModal.uid,
      targetEmail: pendingRoleModal.email,
      newRole: pendingRoleModal.newRole,
      existingRoleRecords: roleRecords,
    });

    if (!validation.valid) {
      notify('error', validation.error || 'Role change rejected.');
      setPendingRoleModal(null);
      return;
    }

    if (!user || !isAdmin) {
      notify('error', 'Verified Firebase Super Admin authentication is required.');
      setPendingRoleModal(null);
      return;
    }

    const cleanEmail = pendingRoleModal.email.trim().toLowerCase();
    const existing = roleRecords.find(
      (r) =>
        r.uid === pendingRoleModal.uid ||
        r.email.trim().toLowerCase() === cleanEmail
    );

    try {
      const token = await user.getIdToken(false);
      const res = await fetch('/api/v1/admin/roles', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        cache: 'no-store',
        credentials: 'same-origin',
        body: JSON.stringify({
          targetUid: pendingRoleModal.uid.trim(),
          targetEmail: cleanEmail,
          targetDisplayName: pendingRoleModal.displayName.trim() || cleanEmail,
          newRole: pendingRoleModal.newRole,
          reason:
            pendingRoleModal.notes?.trim() ||
            (pendingRoleModal.newRole === 'none'
              ? 'Administrative privileges revoked.'
              : `Assigned ${pendingRoleModal.newRole} role.`),
        }),
      });

      const payload = (await res.json()) as {
        success?: boolean;
        error?: { message?: string };
        data?: {
          record?: AdminRoleRecord;
          audit?: {
            id?: string;
            timestamp?: string;
            actorUid?: string;
            actorEmail?: string;
            previousRole?: AdminRole;
            newRole?: AdminRole;
            reason?: string;
          };
        };
      };

      if (!res.ok || !payload?.success || !payload.data?.record) {
        notify(
          'error',
          payload?.error?.message ||
            'Failed to persist administrative role change to durable storage. No privileges were modified.'
        );
        setPendingRoleModal(null);
        return;
      }

      const persistedRecord = payload.data.record;
      setRoleRecords((prev) => {
        const idx = prev.findIndex((r) => r.uid === persistedRecord.uid);
        if (idx >= 0) {
          return prev.map((r) =>
            r.uid === persistedRecord.uid ? persistedRecord : r
          );
        }
        return [persistedRecord, ...prev];
      });

      const serverAudit = payload.data.audit;
      const localAuditEvent: AdminAuditEvent = {
        ...createAdminAuditEvent({
          actor,
          action:
            pendingRoleModal.newRole === 'none'
              ? 'role_revoked'
              : 'role_assigned',
          targetEntityType: 'role',
          targetEntityId: persistedRecord.uid,
          targetLabel: `${persistedRecord.email} (${ADMIN_ROLE_LABELS[pendingRoleModal.newRole]})`,
          previousState: serverAudit?.previousRole || existing?.role || 'none',
          newState: serverAudit?.newRole || pendingRoleModal.newRole,
          reason: serverAudit?.reason || pendingRoleModal.notes,
        }),
        ...(serverAudit?.id ? { id: serverAudit.id } : {}),
        ...(serverAudit?.timestamp ? { timestamp: serverAudit.timestamp } : {}),
      };
      setAuditLogs((prev) => {
        const next = [
          localAuditEvent,
          ...prev.filter((e) => e.id !== localAuditEvent.id),
        ];
        try {
          localStorage.setItem(
            ADMIN_STORAGE_KEYS.AUDIT_LOGS,
            JSON.stringify(next)
          );
        } catch {
          // ignore
        }
        return next;
      });

      notify(
        'success',
        pendingRoleModal.newRole === 'none'
          ? `Revoked administrative privileges for ${persistedRecord.email}.`
          : `Assigned ${ADMIN_ROLE_LABELS[pendingRoleModal.newRole]} role to ${persistedRecord.email}.`
      );
      setPendingRoleModal(null);
      setRoleForm({
        uid: '',
        email: '',
        displayName: '',
        role: 'moderator',
        notes: '',
      });
    } catch {
      notify(
        'error',
        'Failed to reach durable role registry. Administrative role change was not saved.'
      );
      setPendingRoleModal(null);
    }
  };

  // Authoritative analytics and audit log workspaces are backed by
  // /api/v1/admin/analytics and /api/v1/admin/audit-logs (D06.08).

  // Capture the clock outside render and refresh it while the workspace is open.
  const [cmsReferenceTime, setCmsReferenceTime] = useState<number | null>(null);
  useEffect(() => {
    const refreshClock = () => setCmsReferenceTime(Date.now());
    refreshClock();
    const timer = window.setInterval(refreshClock, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Filtered CMS Opportunities (D06.02 Studio Engine)
  const filteredCmsOpportunities = useMemo(
    () =>
      filterAndSortAdminOpportunities(opportunities, {
        searchQuery: cmsSearchQuery,
        statusFilter: cmsStatusFilter,
        categoryFilter: cmsCategoryFilter,
        sourceTypeFilter: cmsSourceTypeFilter,
        sortBy: cmsSortBy,
        referenceTimeMs: cmsReferenceTime ?? 0,
      }),
    [
      opportunities,
      cmsSearchQuery,
      cmsStatusFilter,
      cmsCategoryFilter,
      cmsSourceTypeFilter,
      cmsSortBy,
      cmsReferenceTime,
    ]
  );

  const CMS_PAGE_SIZE = 8;
  const paginatedCmsOpps = useMemo(() => {
    const start = (cmsPage - 1) * CMS_PAGE_SIZE;
    return filteredCmsOpportunities.slice(start, start + CMS_PAGE_SIZE);
  }, [filteredCmsOpportunities, cmsPage]);

  // ============================================================================
  // ROUTE PROTECTION & 403 GATE (PHASE 2.4)
  // ============================================================================

  const isPendingAdminVerification = Boolean(
    isAdmin &&
      user &&
      (roleRegistryLoading || (selfRole?.uid !== user.uid && !roleRegistryError))
  );

  if ((!isAuthReady || isPendingAdminVerification) && !overrideRoleForTest) {
    return (
      <div
        className="support-workspace min-h-screen flex items-center justify-center p-6"
        data-testid="admin-loading-gate"
      >
        <div className="max-w-lg w-full">
          <ExperienceState
            kind="loading"
            variant="page"
            skeleton="detail"
            skeletonCount={2}
            eyebrow="EligibleIQ Operations"
            title="Verifying Administrative Authorization"
            description="Checking authoritative role registry and security credentials..."
          />
        </div>
      </div>
    );
  }

  if (!hasAdminPermission(actor.role, 'view_admin_dashboard')) {
    const isUnavailableAccessCheck = Boolean(roleRegistryError);
    return (
      <div
        className="support-workspace min-h-screen flex flex-col items-center justify-center p-6"
        data-testid="admin-access-denied-403"
      >
        <div className="max-w-xl w-full">
          <ExperienceState
            kind={
              isUnavailableAccessCheck
                ? isOffline
                  ? 'offline'
                  : 'unavailable'
                : !user
                  ? 'auth-required'
                  : 'permission-denied'
            }
            variant="page"
            headingLevel="h1"
            eyebrow={
              isUnavailableAccessCheck
                ? 'Authorization Registry Check'
                : user ? 'HTTP 403 · Access Restricted' : 'EligibleIQ Operations'
            }
            title={
              isUnavailableAccessCheck
                ? isOffline
                  ? 'Offline connection'
                  : 'Administrative authorization unavailable'
                : user ? 'Administrative Privileges Required' : 'Admin sign-in'
            }
            description={
              isUnavailableAccessCheck
                ? sanitizeUserFacingError(
                    roleRegistryError,
                    'Authoritative administrative role verification could not be completed.'
                  )
                : user
                  ? 'We could not confirm admin access for this Google account. Retry verification or choose another account.'
                  : 'Choose the Google account linked to your admin role. Email and password sign-in only opens your student account.'
            }
            secondaryActionLabel="Return to homepage"
            secondaryActionHref="/"
            onRetry={
              user || isUnavailableAccessCheck ? () => window.location.reload() : undefined
            }
            retryLabel="Retry verification"
          >
            <button
              type="button"
              disabled={choosingAccount}
              onClick={chooseAdminAccount}
              className="rounded-full bg-violet-700 px-5 py-3 font-semibold text-white hover:bg-violet-800 disabled:opacity-60"
            >
              {choosingAccount ? 'Opening Google…' : user ? 'Switch Google account' : 'Continue with Google'}
            </button>
            <div className="support-soft-panel p-4 text-xs text-[var(--sw-muted)] space-y-1.5 text-left">
              <div>
                <strong className="text-[var(--sw-ink)]">Current Session:</strong>{' '}
                {user
                  ? `${user.email} (${user.emailVerified ? 'Verified Firebase Account' : 'Unverified Email'})`
                  : authenticatedUserSummary
                    ? `${authenticatedUserSummary.email} (student session)`
                    : 'Unauthenticated Guest Session'}
              </div>
              {user && <div>Account ID · <code className="break-all">{user.uid}</code></div>}
              {(authError || popupFailed) && (
                <p role="alert">{authError || 'Google sign-in failed. Allow pop-ups and try again.'}</p>
              )}
            </div>
          </ExperienceState>
        </div>
      </div>
    );
  }

  // Helper for Lifecycle Status Badges (Icon + Text + Distinct Visual Treatment)
  const renderLifecycleBadge = (status: OpportunityLifecycleStatus) => {
    switch (status) {
      case 'published':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold support-status-ok">
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Published</span>
          </span>
        );
      case 'approved':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold support-status-info">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Approved</span>
          </span>
        );
      case 'pending_review':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold support-status-warn">
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Pending Review</span>
          </span>
        );
      case 'draft':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[var(--sw-soft)] text-[var(--sw-muted)] border border-[var(--sw-border)]">
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Draft</span>
          </span>
        );
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold support-status-err">
            <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Rejected</span>
          </span>
        );
      case 'archived':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[var(--sw-soft)] text-[var(--sw-accent)] border border-[var(--sw-violet-border)]">
            <Archive className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Archived</span>
          </span>
        );
      case 'expired':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold support-status-warn">
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Expired</span>
          </span>
        );
    }
  };

  const overviewReferenceTimeMs =
    cmsReferenceTime ??
    (overviewPayload ? Date.parse(overviewPayload.generatedAt) || 0 : 0);

  const durableSourcesAttentionBadge =
    overviewPayload?.domains.sources.status === 'available'
      ? overviewPayload.records.durableSources.filter(
          (src) =>
            isDurableSourceStale(src, overviewReferenceTimeMs) ||
            isDurableSourceFailing(src)
        ).length
      : undefined;

  const effectivePendingStagingCount = stagingCountsState
    ? stagingCountsState.pendingReview
    : overviewPayload?.domains.ingestion.status === 'available'
      ? overviewPayload.records.durableStagingPendingCount
      : 0;

  const openReportsCount = reports.filter((r) => r.status === 'open').length;

  // The overview only provides the total pending staging count. It does not
  // provide proposal-kind breakdowns. Never display fabricated zeroes until
  // the authoritative paginated staging query returns its counts.
  const stagingBreakdownAvailable = stagingCountsState !== null;
  const moderationTabCounts = computeUnifiedModerationTabCounts({
    stagingCounts: stagingCountsState ?? (overviewPayload?.domains.ingestion.status === 'available'
      ? {
          totalMatching: null,
          pendingReview: overviewPayload.records.durableStagingPendingCount,
          newDiscoveryPending: 0,
          materialChangePending: 0,
          closurePending: 0,
          countMode: 'aggregation',
          truncated: false,
        }
      : null),
    canonicalPendingCount: pendingModerationOpps.length,
    openReportsCount,
  });

  const moderationQueueBadge =
    overviewPayload &&
    (overviewPayload.domains.catalogue.status === 'available' ||
      overviewPayload.domains.reports.status === 'available' ||
      stagingCountsState !== null)
      ? (overviewPayload.domains.catalogue.status === 'available'
          ? pendingModerationOpps.length
          : 0) +
        (overviewPayload.domains.reports.status === 'available'
          ? openReportsCount
          : 0) +
        effectivePendingStagingCount
      : undefined;

  const NAV_ITEMS: {
    id: AdminSectionId;
    label: string;
    icon: React.ReactNode;
    visible: boolean;
    badge?: number;
  }[] = [
    {
      id: 'overview',
      label: 'Overview',
      icon: <LayoutDashboard className="w-4 h-4" />,
      visible: hasAdminPermission(actor.role, 'view_admin_dashboard'),
    },
    {
      id: 'opportunities',
      label: 'Opportunities',
      icon: <Briefcase className="w-4 h-4" />,
      visible: hasAdminPermission(actor.role, 'view_opportunities_cms'),
      badge:
        overviewPayload?.domains.catalogue.status === 'available'
          ? opportunities.filter((o) => !o.isDemoData).length
          : undefined,
    },
    {
      id: 'create_opportunity',
      label: editingOppId ? 'Edit Opportunity' : 'Create Opportunity',
      icon: <PlusCircle className="w-4 h-4" />,
      visible:
        hasAdminPermission(actor.role, 'create_opportunity') ||
        (Boolean(editingOppId) &&
          hasAdminPermission(actor.role, 'edit_opportunity')),
    },
    {
      id: 'sources',
      label: 'Sources',
      icon: <Globe className="w-4 h-4" />,
      visible: hasAdminPermission(actor.role, 'view_admin_dashboard'),
      badge: durableSourcesAttentionBadge,
    },
    {
      id: 'moderation',
      label: 'Moderation Queue',
      icon: <CheckSquare className="w-4 h-4" />,
      visible: hasAdminPermission(actor.role, 'view_admin_dashboard'),
      badge: moderationQueueBadge,
    },
    {
      id: 'org_verification',
      label: 'Org Verification',
      icon: <Building2 className="w-4 h-4" />,
      visible: hasAdminPermission(actor.role, 'view_admin_dashboard'),
      badge:
        overviewPayload?.domains.organizations.status === 'available'
          ? orgAccounts.filter(
              (o) =>
                o.verificationStatus === 'Pending Verification' ||
                o.verificationStatus === 'Under Review'
            ).length
          : undefined,
    },
    {
      id: 'org_campaigns',
      label: 'Campaign Review',
      icon: <GuideSymbol className="w-4 h-4" />,
      visible: hasAdminPermission(actor.role, 'view_admin_dashboard'),
      badge:
        overviewPayload?.domains.campaigns.status === 'available'
          ? orgCampaigns.filter((c) => c.status === 'Pending Review').length
          : undefined,
    },
    {id:'programs_exams',label:'Programs & Exams',icon:<Tags className="w-4 h-4"/>,visible:hasAdminPermission(actor.role,'view_opportunities_cms')},
    {id:'ingestion_monitoring',label:'Ingestion & Workers',icon:<RefreshCw className="w-4 h-4"/>,visible:hasAdminPermission(actor.role,'view_admin_dashboard')},
    {
      id: 'categories',
      label: 'Categories & Orgs',
      icon: <Tags className="w-4 h-4" />,
      visible: hasAdminPermission(actor.role, 'view_admin_dashboard'),
    },
    {
      id: 'analytics',
      label: 'Analytics',
      icon: <BarChart3 className="w-4 h-4" />,
      visible: hasAdminPermission(actor.role, 'view_analytics'),
    },
    {
      id: 'monetization',
      label: 'Monetization & Plans',
      icon: <CreditCard className="w-4 h-4" />,
      visible: hasAdminPermission(actor.role, 'view_analytics'),
    },
    {
      id: 'users',
      label: 'Users & Organizations',
      icon: <Users className="w-4 h-4" />,
      visible: hasAdminPermission(actor.role, 'view_users_and_roles'),
    },
    {
      id: 'audit_log',
      label: 'Audit Log',
      icon: <History className="w-4 h-4" />,
      visible: hasAdminPermission(actor.role, 'view_audit_log'),
      badge:
        overviewPayload?.domains.auditLogs.status === 'available'
          ? auditLogs.length
          : undefined,
    },
    {
      id: 'settings',
      label: 'Admin Settings',
      icon: <Settings className="w-4 h-4" />,
      visible: hasAdminPermission(actor.role, 'manage_admin_settings'),
    },
    {
      id: 'support',
      label: 'Support Inbox',
      icon: <Inbox className="w-4 h-4" />,
      visible: hasAdminPermission(actor.role, 'view_support_tickets'),
    },
  ];
  const visibleNavItems = NAV_ITEMS.filter((item) => item.visible);
  const visibleSectionIds = visibleNavItems.map((item) => item.id);

  const handleOverviewNavigate = (target: AdminPriorityNavigationTarget) => {
    if (!visibleNavItems.some((item) => item.id === target.section)) {
      return;
    }
    if (target.cmsStatusFilter) {
      setCmsStatusFilter(target.cmsStatusFilter);
    }
    if (target.orgVerificationFilter) {
      setOrgVerificationFilter(target.orgVerificationFilter);
    }
    setActiveSection(target.section);
  };

  return (
    <div
      className="support-workspace min-h-screen flex flex-col"
      data-testid="admin-dashboard-workspace"
    >
      <a href="#main-content" className="eiq-skip-link">
        Skip to main content
      </a>
      {/* Internal Admin Header Bar */}
      <header className="sticky top-0 z-40 eiq-glass-nav">
        <div className="support-header max-w-[1440px] mx-auto px-4 sm:px-6 min-h-16 py-2 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link href="/" className="shrink-0">
              <BrandLogo size="sm" showWordmark={false} />
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-display font-bold text-base text-[var(--sw-ink)]">
                  EligibleIQ Admin Console
                </span>
                <span className="hidden sm:inline text-[10px] font-semibold text-[var(--sw-muted)]">
                  Operations
                </span>
              </div>
              <p className="text-[11px] text-[var(--sw-muted)] hidden sm:block">
                Signed in as {actor.email} · Role:{' '}
                <strong className="text-[var(--sw-accent)]">
                  {ADMIN_ROLE_LABELS[actor.role]}
                </strong>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <ThemeToggle />
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--sw-surface)] hover:bg-[var(--sw-soft)] text-[var(--sw-ink)] border border-[var(--sw-border)] transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[var(--sw-accent)]" />
              <span>Student Platform</span>
            </Link>
          </div>
        </div>

        {/* Mobile/Tablet Section Navigation */}
        <div className="support-mobile-nav lg:hidden flex items-center gap-1.5 px-4 py-2 overflow-x-auto">
          {visibleNavItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (item.id === 'create_opportunity' && activeSection !== 'create_opportunity') resetCreateForm();
                setActiveSection(item.id);
              }}
              aria-current={activeSection === item.id ? 'page' : undefined}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer ${
                activeSection === item.id
                  ? 'bg-[var(--sw-action)] text-white'
                  : 'text-[var(--sw-muted)] hover:text-[var(--sw-ink)] bg-[var(--sw-soft)]'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </header>

      {/* Main Layout: Desktop Left Sidebar + Content Area */}
      <div className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Desktop Sidebar */}
        <aside
          aria-label="Admin sections"
          className="hidden lg:block lg:col-span-3 xl:col-span-2 space-y-2"
        >
          <div className="support-sidebar space-y-1 sticky top-22">
            {visibleNavItems.map((item) => {
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'create_opportunity' && activeSection !== 'create_opportunity') {
                      resetCreateForm();
                    }
                    setActiveSection(item.id);
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    active
                      ? 'bg-[var(--sw-action)] text-white'
                      : 'text-[var(--sw-muted)] hover:text-[var(--sw-ink)] hover:bg-[var(--sw-soft)]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-[var(--sw-surface)] text-[var(--sw-accent)] border border-[var(--sw-border)]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </aside>

        {/* Main Content Workspace */}
        <main id="main-content" tabIndex={-1} className="lg:col-span-9 xl:col-span-10 space-y-5 min-w-0 focus:outline-none">
          {bannerMessage && (
            <div
              role="status"
              className={`rounded-xl px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
                bannerMessage.type === 'success'
                  ? 'support-status-ok'
                  : 'support-status-err'
              }`}
            >
              <span>{bannerMessage.text}</span>
              <button
                type="button"
                onClick={() => setBannerMessage(null)}
                className="text-[11px] underline cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* =================================================================
              SECTION 1: OVERVIEW (D06.01 ACTION-FIRST ADMIN CONSOLE)
             ================================================================= */}
          {activeSection === 'overview' && hasAdminPermission(actor.role,'publish_opportunity') && <CommunityInbox/>}
          {activeSection==='overview' && catalogueDiagnostics?.employerHealth && (
            <details className="my-4 rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] p-4">
              <summary className="cursor-pointer font-bold">
                Employer feeds · {catalogueDiagnostics.employerHealth.active} active listings · {catalogueDiagnostics.employerHealth.configured} sources · {catalogueDiagnostics.employerHealth.rows.filter(r=>r.failures).length} retrying
              </summary>
              <p className="my-3 text-sm">Last refresh {new Date(catalogueDiagnostics.employerHealth.checked).toLocaleString()}. Counts show the latest successful scan per source, before combining similar listings.</p>
              <div className="max-h-80 overflow-auto">
                <table className="w-full whitespace-nowrap text-left text-sm [&_td]:p-2 [&_th]:p-2">
                  <thead className="sticky top-0 bg-[var(--eiq-surface)]"><tr>
                    {['Source','Status','Found','Filtered out','Duplicates','Kept','Last success'].map(h=><th key={h}>{h}</th>)}
                  </tr></thead>
                  <tbody>{[...catalogueDiagnostics.employerHealth.rows].sort((a,b)=>b.failures-a.failures || (b.kept??0)-(a.kept??0)).map(r=>
                    <tr key={r.source} className="border-t border-[var(--eiq-border)]">
                      <td>{r.source}</td><td>{r.failures?'Retry pending':'Checked'}</td>
                      <td>{r.raw??'—'}</td><td>{r.rejected??'—'}</td><td>{r.duplicates??'—'}</td>
                      <td>{r.kept??'—'}</td><td>{r.checked?new Date(r.checked).toLocaleString():'—'}</td>
                    </tr>
                  )}</tbody>
                </table>
              </div>
            </details>
          )}
          {activeSection === 'overview' && (
            <AdminOverviewConsole
              actorRole={actor.role}
              visibleSectionIds={visibleSectionIds}
              overviewStatus={overviewStatus}
              overviewError={overviewError}
              overviewPayload={overviewPayload}
              diagnosticsStatus={diagnosticsStatus}
              diagnosticsError={diagnosticsError}
              catalogueDiagnostics={catalogueDiagnostics}
              referenceTimeMs={overviewReferenceTimeMs}
              onRefresh={() => setOverviewRefreshCounter((c) => c + 1)}
              onNavigate={handleOverviewNavigate}
              onCreateOpportunity={() => {
                if (!hasAdminPermission(actor.role, 'create_opportunity')) return;
                resetCreateForm();
                setActiveSection('create_opportunity');
              }}
            />
          )}

          {/* =================================================================
              SECTION 2: EDITORIAL OPPORTUNITY MANAGEMENT STUDIO (D06.02)
             ================================================================= */}
          {activeSection === 'opportunities' && (
            <AdminOpportunityManager
              actor={actor}
              opportunities={opportunities}
              filteredOpportunities={filteredCmsOpportunities}
              paginatedOpportunities={paginatedCmsOpps}
              auditLogs={auditLogs}
              reviews={reviews}
              searchQuery={cmsSearchQuery}
              onSearchQueryChange={setCmsSearchQuery}
              statusFilter={cmsStatusFilter}
              onStatusFilterChange={setCmsStatusFilter}
              categoryFilter={cmsCategoryFilter}
              onCategoryFilterChange={setCmsCategoryFilter}
              sourceTypeFilter={cmsSourceTypeFilter}
              onSourceTypeFilterChange={setCmsSourceTypeFilter}
              sortBy={cmsSortBy}
              onSortByChange={setCmsSortBy}
              page={cmsPage}
              pageSize={CMS_PAGE_SIZE}
              onPageChange={setCmsPage}
              selectedOppIds={selectedOppIds}
              onToggleSelectOpp={(id) =>
                setSelectedOppIds((prev) =>
                  prev.includes(id)
                    ? prev.filter((item) => item !== id)
                    : [...prev, id]
                )
              }
              onToggleSelectPage={(ids, checked) =>
                setSelectedOppIds((prev) =>
                  checked
                    ? Array.from(new Set([...prev, ...ids]))
                    : prev.filter((item) => !ids.includes(item))
                )
              }
              onClearSelection={() => setSelectedOppIds([])}
              preventSelfApproval={preventSelfApproval}
              referenceTimeMs={cmsReferenceTime}
              onCreateNew={() => {
                resetCreateForm();
                setActiveSection('create_opportunity');
              }}
              onEditOpportunity={openEditOpportunity}
              onPreviewOpportunity={(opp) => setPreviewOpportunity(opp)}
              onTransitionOpportunity={handleLifecycleQuickTransition}
              onBulkTransition={handleBulkLifecycleAction}
              onOpenModerationQueue={(oppId) => {
                setActiveModerationOppId(oppId);
                setModerationTab('canonical_review');
                setActiveSection('moderation');
              }}
              isLoading={overviewStatus === 'loading'}
              isOffline={isOffline}
              loadError={
                overviewPayload?.domains.catalogue.status === 'unavailable'
                  ? overviewPayload.domains.catalogue.message
                  : overviewError
              }
              onRetry={() => setOverviewRefreshCounter((c) => c + 1)}
            />
          )}

          {/* =================================================================
              SECTION 3: GUIDED OPPORTUNITY CREATION & EDITING STUDIO (D06.02)
             ================================================================= */}
          {activeSection === 'create_opportunity' &&
            !(
              hasAdminPermission(actor.role, 'create_opportunity') ||
              (Boolean(editingOppId) &&
                hasAdminPermission(actor.role, 'edit_opportunity'))
            ) && (
              <ExperienceState
                kind="permission-denied"
                variant="section"
                eyebrow="Editorial Permissions"
                title="Read-only editorial access"
                description={`Role ${ADMIN_ROLE_LABELS[actor.role]} does not have permission to create or edit opportunities.`}
              />
            )}

          {activeSection === 'create_opportunity' &&
            (hasAdminPermission(actor.role, 'create_opportunity') ||
              (Boolean(editingOppId) &&
                hasAdminPermission(actor.role, 'edit_opportunity'))) && (
              <AdminOpportunityEditorStudio
                actor={actor}
                editingOpportunity={
                  editingOppId
                    ? opportunities.find((o) => o.id === editingOppId) || null
                    : null
                }
                existingCatalog={opportunities}
                form={cmsForm}
                onFormChange={setCmsForm}
                skillsText={cmsSkillsText}
                onSkillsTextChange={setCmsSkillsText}
                degreesText={cmsDegreesText}
                onDegreesTextChange={setCmsDegreesText}
                branchesText={cmsBranchesText}
                onBranchesTextChange={setCmsBranchesText}
                batchesText={cmsBatchesText}
                onBatchesTextChange={setCmsBatchesText}
                maxExperienceText={cmsMaxExperienceText}
                onMaxExperienceTextChange={setCmsMaxExperienceText}
                documentsText={cmsDocumentsText}
                onDocumentsTextChange={setCmsDocumentsText}
                minCgpaText={cmsMinCgpaText}
                onMinCgpaTextChange={setCmsMinCgpaText}
                minPercentageText={cmsMinPercentageText}
                onMinPercentageTextChange={setCmsMinPercentageText}
                fieldErrors={cmsFieldErrors}
                preventSelfApproval={preventSelfApproval}
                isSaving={cmsIsSaving}
                onSave={handleSaveOpportunityCms}
                onBackToCatalogue={() => setActiveSection('opportunities')}
                onResetForm={resetCreateForm}
              />
            )}

          {/* =================================================================
              SECTION 4: OPPORTUNITY MODERATION & 10-POINT CHECKLIST (PHASE 5)
             ================================================================= */}
          {activeSection === 'moderation' && (
            <div className="space-y-6">
              <div className="support-surface p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h1 className="font-display font-bold text-xl text-[var(--sw-ink)]">
                      Unified Moderation &amp; Verification Workspace
                    </h1>
                    <p className="text-xs text-[var(--sw-muted)] mt-1">
                      Review private ingestion staging candidates, material changes, canonical
                      submissions, and student reports in one governed workflow. Opening a record
                      never auto-approves or auto-publishes it.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--sw-muted)]">
                    <span className="rounded-lg border border-[var(--sw-border)] bg-[var(--sw-soft)] px-2.5 py-1">
                      Pending Staging:{' '}
                      <strong className="text-[var(--sw-ink)]">
                        {effectivePendingStagingCount}
                      </strong>
                    </span>
                    <span className="rounded-lg border border-[var(--sw-border)] bg-[var(--sw-soft)] px-2.5 py-1">
                      Canonical:{' '}
                      <strong className="text-[var(--sw-ink)]">
                        {pendingModerationOpps.length}
                      </strong>
                    </span>
                    <span className="rounded-lg border border-[var(--sw-border)] bg-[var(--sw-soft)] px-2.5 py-1">
                      Open Reports:{' '}
                      <strong className="text-[var(--sw-ink)]">{openReportsCount}</strong>
                    </span>
                  </div>
                </div>

                {/* Compact 5-Tab Navigation */}
                <nav
                  aria-label="Moderation queue tabs"
                  className="flex flex-wrap items-center gap-1.5 border-t border-[var(--sw-border)] pt-3"
                >
                  {(
                    [
                      {
                        id: 'all_pending',
                        label: 'All pending',
                        count: moderationTabCounts.all_pending,
                      },
                      {
                        id: 'new_discoveries',
                        label: 'New discoveries',
                        count: moderationTabCounts.new_discoveries,
                      },
                      {
                        id: 'material_changes',
                        label: 'Material changes',
                        count: moderationTabCounts.material_changes,
                      },
                      {
                        id: 'canonical_review',
                        label: 'Canonical review',
                        count: moderationTabCounts.canonical_review,
                      },
                      {
                        id: 'student_reports',
                        label: 'Student reports',
                        count: moderationTabCounts.student_reports,
                      },
                    ] as const
                  ).map((tab) => {
                    const isActive = moderationTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => setModerationTab(tab.id)}
                        className={`inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[var(--sw-action)] text-white'
                            : 'bg-[var(--sw-soft)] text-[var(--sw-muted)] hover:text-[var(--sw-ink)] border border-[var(--sw-border)]'
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-mono tabular-nums ${
                            isActive
                              ? 'bg-white/20 text-white'
                              : 'bg-[var(--sw-surface)] text-[var(--sw-ink)]'
                          }`}
                          title={
                            !stagingBreakdownAvailable &&
                            (tab.id === 'new_discoveries' || tab.id === 'material_changes')
                              ? 'Awaiting authoritative Firestore staging breakdown'
                              : undefined
                          }
                        >
                          {!stagingBreakdownAvailable &&
                          (tab.id === 'new_discoveries' || tab.id === 'material_changes')
                            ? '—'
                            : tab.count}
                        </span>
                      </button>
                    );
                  })}
                </nav>
              </div>

              {moderationTab === 'all_pending' &&
                (pendingModerationOpps.length > 0 || openReportsCount > 0) && (
                  <div
                    role="status"
                    className="support-surface px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <span className="text-[var(--sw-ink)]">
                      {pendingModerationOpps.length > 0 &&
                        `${pendingModerationOpps.length} canonical listing(s) awaiting checklist review`}
                      {pendingModerationOpps.length > 0 && openReportsCount > 0 ? ' · ' : ''}
                      {openReportsCount > 0 &&
                        `${openReportsCount} open student report(s) requiring investigation`}
                      {stagingInboxAvailability?.truncated ? ' · Staged scan ceiling reached' : ''}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {pendingModerationOpps.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setModerationTab('canonical_review')}
                          className="rounded-lg border border-[var(--sw-border)] bg-[var(--sw-soft)] hover:bg-[var(--sw-surface)] px-2.5 py-1 font-semibold text-[var(--sw-accent)] cursor-pointer"
                        >
                          Review canonical ({pendingModerationOpps.length})
                        </button>
                      )}
                      {openReportsCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setModerationTab('student_reports')}
                          className="rounded-lg border border-[var(--sw-border)] bg-[var(--sw-soft)] hover:bg-[var(--sw-surface)] px-2.5 py-1 font-semibold text-[var(--sw-accent)] cursor-pointer"
                        >
                          Inspect student reports ({openReportsCount})
                        </button>
                      )}
                    </div>
                  </div>
                )}

              {(moderationTab === 'all_pending' ||
                moderationTab === 'new_discoveries' ||
                moderationTab === 'material_changes') && (
                <AdminUnifiedStagingPanel
                  key={actor.uid}
                  proposalKindFilter={
                    moderationTab === 'new_discoveries'
                      ? 'new_discovery'
                      : moderationTab === 'material_changes'
                        ? 'material_change_proposal'
                        : 'all'
                  }
                  sources={
                    overviewPayload?.records.durableSources.map((s) => ({
                      id: s.id,
                      name: s.name,
                    })) ?? []
                  }
                  canModerate={hasAdminPermission(actor.role, 'approve_reject_opportunity')}
                  canPublish={hasAdminPermission(actor.role, 'publish_opportunity')}
                  getToken={async () => {
                    if (!user || user.uid !== actor.uid) throw new Error('Admin session unavailable');
                    return user.getIdToken(false);
                  }}
                  onCountsUpdated={(counts, availability) => {
                    setStagingCountsState(counts);
                    if (availability !== undefined) {
                      setStagingInboxAvailability(availability);
                    }
                  }}
                  onReviewed={() => setOverviewRefreshCounter((c) => c + 1)}
                />
              )}

              {moderationTab === 'canonical_review' && (

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left: Pending Review Queue List */}
                <div className="lg:col-span-5 support-surface p-4 space-y-3">
                  <h2 className="font-display font-bold text-sm text-[var(--sw-ink)]">
                    Awaiting Moderation ({pendingModerationOpps.length})
                  </h2>
                  {pendingModerationOpps.length === 0 ? (
                    <div className="support-soft-panel p-6 text-center text-xs text-[var(--sw-muted)]">
                      All submitted opportunities have been reviewed.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {pendingModerationOpps.map((opp) => {
                        const selected = activeModerationOpp?.id === opp.id;
                        return (
                          <button
                            key={opp.id}
                            type="button"
                            onClick={() => {
                              setActiveModerationOppId(opp.id);
                              setChecklistState(DEFAULT_MODERATION_CHECKLIST);
                            }}
                            className={`w-full text-left rounded-xl border p-3.5 transition-all cursor-pointer space-y-1 ${
                              selected
                                ? 'bg-[var(--sw-soft)] border-[var(--sw-accent)]'
                                : 'bg-[var(--sw-bg)] border-[var(--sw-border)] hover:bg-[var(--sw-soft)]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-xs text-[var(--sw-ink)] truncate">
                                {opp.title}
                              </span>
                              {renderLifecycleBadge(
                                getCanonicalLifecycleStatus(opp)
                              )}
                            </div>
                            <div className="text-[11px] text-[var(--sw-muted)]">
                              {opp.organization} · Deadline: {opp.deadline}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Right: 10-Point Verification Checklist & Moderator Actions */}
                <div className="lg:col-span-7 support-surface p-6 space-y-5">
                  {!activeModerationOpp ? (
                    <div className="text-center py-12 text-xs text-[var(--sw-muted)]">
                      Select a listing from the Moderation Queue to inspect and
                      verify.
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-4 border-b border-[var(--sw-border)] pb-4">
                        <div>
                          <span className="text-[11px] font-mono text-[var(--sw-accent)]">
                            {activeModerationOpp.id} ·{' '}
                            {activeModerationOpp.category}
                          </span>
                          <h2 className="font-display font-bold text-lg text-[var(--sw-ink)]">
                            {activeModerationOpp.title}
                          </h2>
                          <p className="text-xs text-[var(--sw-muted)]">
                            {activeModerationOpp.organization} · Official URL:{' '}
                            <a
                              href={activeModerationOpp.officialUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[var(--sw-accent)] underline"
                            >
                              {activeModerationOpp.officialUrl}
                            </a>
                          </p>
                        </div>

                      </div>

                      <section className="support-soft-panel p-4 space-y-2 text-sm break-words" aria-label="Recorded source evidence"><h3 className="font-bold">Recorded source evidence</h3><dl className="grid grid-cols-1 sm:grid-cols-2 gap-2">{[['Source',activeModerationOpp.sourceName],['Verification',activeModerationOpp.verificationStatus],['Last verified',activeModerationOpp.lastVerifiedAt],['Method',activeModerationOpp.verificationMethod],['Deadline',activeModerationOpp.deadline],['Compensation',activeModerationOpp.compensation]].map(([label,value])=><div key={label}><dt className="text-[var(--sw-muted)]">{label}</dt><dd>{value||'Not recorded'}</dd></div>)}</dl>{activeModerationOpp.verificationNotes&&<p>{activeModerationOpp.verificationNotes}</p>}<p>Review each criterion independently against the official evidence before recording a decision.</p></section>
                      {/* 10-Point Checklist */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[var(--sw-ink)]">
                            Structured 10-Point Verification Checklist
                          </span>
                          <span className="font-mono text-[var(--sw-accent)] tabular-nums">
                            {checklistReadiness.passedOrNaCount}/10 passed
                          </span>
                        </div>
                        <div className="space-y-2 max-h-[280px] overflow-y-auto pr-1">
                          {MODERATION_CHECKLIST_ITEMS.map((item) => {
                            const val = checklistState[item.key];
                            const canModifyChecklist = hasAdminPermission(
                              actor.role,
                              'approve_reject_opportunity'
                            );
                            return (
                              <div
                                key={item.key}
                                className="support-soft-panel p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                              >
                                <span className="text-[var(--sw-ink)]">
                                  {item.question}
                                </span>
                                <div className="flex items-center gap-1 shrink-0">
                                  {(
                                    [
                                      { id: 'pass', label: 'Pass' },
                                      {
                                        id: 'needs_attention',
                                        label: 'Needs Attention',
                                      },
                                      { id: 'not_applicable', label: 'N/A' },
                                    ] as const
                                  ).map((opt) => (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      disabled={!canModifyChecklist}
                                      onClick={() => {
                                        if (!canModifyChecklist) return;
                                        setChecklistState((prev) => ({
                                          ...prev,
                                          [item.key]:
                                            opt.id as ChecklistItemResult,
                                        }));
                                      }}
                                      className={`px-2 py-1 rounded text-[10px] font-semibold whitespace-nowrap ${
                                        canModifyChecklist
                                          ? 'cursor-pointer'
                                          : 'opacity-60 cursor-not-allowed'
                                      } ${
                                        val === opt.id
                                          ? opt.id === 'pass'
                                            ? 'bg-[var(--sw-action)] text-white'
                                            : opt.id === 'needs_attention'
                                              ? 'bg-[var(--sw-coral)] text-white'
                                              : 'bg-[var(--sw-muted)] text-white'
                                          : 'bg-[var(--sw-surface)] text-[var(--sw-muted)] border border-[var(--sw-border)]'
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {hasAdminPermission(
                        actor.role,
                        'approve_reject_opportunity'
                      ) ? (
                        <>
                          {/* Reason & Private Reviewer Notes */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <FormField label="Decision Reason (Required for Reject / Request Changes)">
                              {(fieldProps) => (
                                <TextInput
                                  {...fieldProps}
                                  value={moderationReason}
                                  onChange={(e) =>
                                    setModerationReason(e.target.value)
                                  }
                                  placeholder="e.g. Official notice link verified / Expired deadline..."
                                />
                              )}
                            </FormField>
                            <FormField label="Internal Reviewer Notes (Kept Strictly Private)">
                              {(fieldProps) => (
                                <TextInput
                                  {...fieldProps}
                                  value={moderationNotes}
                                  onChange={(e) =>
                                    setModerationNotes(e.target.value)
                                  }
                                  placeholder="Internal audit note..."
                                />
                              )}
                            </FormField>
                          </div>

                          {/* Moderator Action Buttons */}
                          <div className="flex flex-wrap items-center gap-2.5 pt-2">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handleModerationDecision('approve')}
                            >
                              Approve
                            </Button>
                            {hasAdminPermission(
                              actor.role,
                              'publish_opportunity'
                            ) && (
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={() =>
                                  handleModerationDecision('approve_and_publish')
                                }
                              >
                                Approve &amp; Publish
                              </Button>
                            )}
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() =>
                                handleModerationDecision('request_changes')
                              }
                            >
                              Request Changes
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              onClick={() => handleModerationDecision('reject')}
                            >
                              Reject Listing
                            </Button>
                          </div>
                        </>
                      ) : (
                        <div className="support-soft-panel p-3 text-xs text-[var(--sw-muted)] flex items-center gap-2">
                          <Lock className="w-4 h-4 text-[var(--sw-accent)]" />
                          <span>
                            Read-only access: {ADMIN_ROLE_LABELS[actor.role]}{' '}
                            cannot approve, publish, request changes, or reject
                            listings.
                          </span>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
              )}

              {moderationTab === 'student_reports' && (
              <div className="support-surface p-6 space-y-4">
                <h2 className="font-display font-bold text-base text-[var(--sw-ink)] flex items-center gap-2">
                  <Flag className="w-4 h-4 text-[var(--sw-amber)]" />
                  <span>
                    Flagged Opportunities Queue ({reports.length} total flags)
                  </span>
                </h2>
                {overviewStatus === 'loading' &&
                overviewPayload?.domains.reports.status !== 'available' ? (
                  <ExperienceState
                    kind="loading"
                    variant="inline"
                    skeleton="list"
                    skeletonCount={2}
                    title="Loading flagged opportunity reports"
                    description="Checking Firestore issue reports submitted by students."
                  />
                ) : overviewPayload?.domains.reports.status === 'unavailable' ||
                  (overviewError &&
                    overviewPayload?.domains.reports.status !== 'available') ? (
                  <ExperienceState
                    kind={isOffline ? 'offline' : 'unavailable'}
                    variant="inline"
                    title={
                      isOffline
                        ? 'Offline connection'
                        : 'Student report queue unavailable'
                    }
                    description={sanitizeUserFacingError(
                      overviewPayload?.domains.reports.message || overviewError
                    )}
                    onRetry={() => setOverviewRefreshCounter((c) => c + 1)}
                    retryLabel="Retry"
                  />
                ) : reports.length === 0 ? (
                  <ExperienceState
                    kind="empty"
                    variant="inline"
                    title="No student flags or issue reports queued"
                    description="Submitted student issue reports and verification flags will appear here for review."
                  />
                ) : (
                  <div className="space-y-3">
                    {reports.map((rep) => (
                      <div
                        key={rep.id}
                        className="support-soft-panel p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 text-xs"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-[var(--sw-ink)]">
                              {rep.opportunityTitle}
                            </span>
                            <span className="px-2 py-0.5 rounded support-status-warn text-[10px]">
                              {rep.reason}
                            </span>
                            <span className="font-mono text-[10px] text-[var(--sw-accent)]">
                              Status: {rep.status}
                            </span>
                          </div>
                          <p className="text-[var(--sw-muted)]">{rep.details}</p>
                        </div>
                        {rep.status === 'open' &&
                          hasAdminPermission(
                            actor.role,
                            'manage_moderation_flags'
                          ) && (
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={flagResolutionNotes[rep.id] || ''}
                              onChange={(e) =>
                                setFlagResolutionNotes((prev) => ({
                                  ...prev,
                                  [rep.id]: e.target.value,
                                }))
                              }
                              placeholder="Resolution explanation..."
                              className="px-3 py-1.5 rounded-lg border border-[var(--sw-border)] text-xs text-[var(--sw-ink)]"
                            />
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() =>
                                handleResolveOrDismissFlag(rep, 'resolved')
                              }
                            >
                              Resolve
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() =>
                                handleResolveOrDismissFlag(rep, 'dismissed')
                              }
                            >
                              Dismiss
                            </Button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              )}
            </div>
          )}

          {/* =================================================================
              SECTION 5: AUTHORITATIVE SOURCE MANAGEMENT STUDIO (D06.03)
             ================================================================= */}
          {activeSection === 'sources' && (
            <DurableSourceWorkspace
              key={actor.uid}
              canManage={hasAdminPermission(actor.role, 'manage_sources')}
              canModerate={hasAdminPermission(actor.role, 'approve_reject_opportunity')}
              canPublish={hasAdminPermission(actor.role, 'publish_opportunity')}
              initialTab={sourceOnboardingDraft ? 'register' : 'registry'}
              initialDraft={sourceOnboardingDraft}
              onClearInitialDraft={() => setSourceOnboardingDraft(null)}
              onOpenMonitoring={() => setActiveSection('ingestion_monitoring')}
              onOpenModerationQueue={() => {
                setModerationTab('all_pending');
                setActiveSection('moderation');
              }}
              getToken={async () => {
                if (!user || user.uid !== actor.uid) {
                  throw new Error('Admin session unavailable');
                }
                return user.getIdToken(false);
              }}
            />
          )}

          {/* =================================================================
              SECTION 6: CATEGORIES, ORGANIZATIONS & TAGS
             ================================================================= */}
          {(activeSection === 'programs_exams' || activeSection === 'programs') && hasAdminPermission(actor.role, 'view_opportunities_cms') && (
            <AdminProgramExamWorkspace key={actor.uid} getToken={async () => {
              if (!user || user.uid !== actor.uid) throw Error('Admin session unavailable');
              return user.getIdToken(false);
            }} canEdit={hasAdminPermission(actor.role, 'manage_taxonomy') || hasAdminPermission(actor.role, 'edit_opportunity')} canPublish={hasAdminPermission(actor.role, 'publish_opportunity')} canArchive={hasAdminPermission(actor.role, 'archive_expire_opportunity')} onRefreshParentOverview={() => setOverviewRefreshCounter(c => c + 1)} />
          )}
          {(activeSection === 'ingestion_monitoring' || activeSection === 'workers') && hasAdminPermission(actor.role, 'view_admin_dashboard') && (
            <AdminIngestionMonitoringWorkspace key={actor.uid} canManageSources={hasAdminPermission(actor.role, 'manage_sources')} getToken={async () => {
              if (!user || user.uid !== actor.uid) throw Error('Admin session unavailable');
              return user.getIdToken(false);
            }} onOpenSources={() => setActiveSection('sources')} onOpenModeration={() => setActiveSection('moderation')} onRefreshParentOverview={() => setOverviewRefreshCounter(c => c + 1)} />
          )}
          {activeSection === 'categories' && (
            <div className="space-y-6">
              <div className="support-surface p-6">
                <h1 className="font-display font-bold text-xl text-[var(--sw-ink)]">
                  Taxonomy Manager: Categories, Organizations &amp; Tags
                </h1>
                <p className="text-xs text-[var(--sw-muted)] mt-1">
                  Manage canonical categories, verified organizations (with
                  duplicate-name prevention), and discovery tags.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Canonical Categories */}
                <div className="support-surface p-5 space-y-3">
                  <h2 className="font-display font-bold text-sm text-[var(--sw-ink)]">
                    Canonical Opportunity Categories ({categories.length})
                  </h2>
                  <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
                    {categories.map((cat) => {
                      const count = opportunities.filter(
                        (o) => !o.isDemoData && o.category === cat.id
                      ).length;
                      return (
                        <div
                          key={cat.id}
                          className="support-soft-panel p-3 flex items-center justify-between gap-3 text-xs"
                        >
                          <div>
                            <div className="font-semibold text-[var(--sw-ink)]">
                              {cat.name}{' '}
                              <span className="font-mono text-[var(--sw-accent)] tabular-nums">
                                ({count} listings)
                              </span>
                            </div>
                            <div className="text-[11px] text-[var(--sw-muted)]">
                              {cat.description}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={
                              !hasAdminPermission(actor.role, 'manage_taxonomy')
                            }
                            onClick={() => {
                              if (
                                !hasAdminPermission(
                                  actor.role,
                                  'manage_taxonomy'
                                )
                              ) {
                                return;
                              }
                              setCategories((prev) =>
                                prev.map((c) =>
                                  c.id === cat.id
                                    ? { ...c, active: !c.active }
                                    : c
                                )
                              );
                            }}
                            className={`px-2.5 py-1 rounded text-[10px] font-semibold ${
                              hasAdminPermission(actor.role, 'manage_taxonomy')
                                ? 'cursor-pointer'
                                : 'opacity-60 cursor-not-allowed'
                            } ${
                              cat.active
                                ? 'support-status-ok'
                                : 'bg-[var(--sw-surface)] text-[var(--sw-muted)] border border-[var(--sw-border)]'
                            }`}
                          >
                            {cat.active ? 'Active' : 'Inactive'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Organizations Directory */}
                <div className="support-surface p-5 space-y-4">
                  <h2 className="font-display font-bold text-sm text-[var(--sw-ink)] flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-[var(--sw-accent)]" />
                    <span>
                      Verified Organization Directory ({organizations.length})
                    </span>
                  </h2>
                  {hasAdminPermission(actor.role, 'manage_taxonomy') && (
                    <form
                      onSubmit={handleAddOrganization}
                      className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                    >
                      <TextInput
                        value={newOrgForm.name}
                        onChange={(e) =>
                          setNewOrgForm((p) => ({ ...p, name: e.target.value }))
                        }
                        placeholder="Organization Name"
                      />
                      <TextInput
                        value={newOrgForm.website}
                        onChange={(e) =>
                          setNewOrgForm((p) => ({
                            ...p,
                            website: e.target.value,
                          }))
                        }
                        placeholder="https://official-website.org"
                      />
                      <div className="sm:col-span-2 flex justify-end">
                        <Button type="submit" variant="secondary" size="sm">
                          Add Organization
                        </Button>
                      </div>
                    </form>
                  )}

                  <div className="space-y-2 max-h-[250px] overflow-y-auto pr-1">
                    {organizations.map((org) => (
                      <div
                        key={org.id}
                        className="support-soft-panel p-3 flex items-center justify-between text-xs"
                      >
                        <div>
                          <div className="font-semibold text-[var(--sw-ink)]">
                            {org.name}
                          </div>
                          <div className="text-[11px] text-[var(--sw-muted)]">
                            {org.organizationType} · {org.website}
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded support-status-ok text-[10px] font-semibold">
                          {org.verificationState}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Discovery Tags */}
              <div className="support-surface p-5 space-y-3">
                <h2 className="font-display font-bold text-sm text-[var(--sw-ink)]">
                  Standardized Discovery Tags
                </h2>
                <div className="flex flex-wrap gap-2">
                  {tags.map((t) => {
                    const canManageTax = hasAdminPermission(
                      actor.role,
                      'manage_taxonomy'
                    );
                    return (
                      <button
                        key={t.id}
                        type="button"
                        disabled={!canManageTax}
                        onClick={() => {
                          if (!canManageTax) return;
                          setTags((prev) =>
                            prev.map((item) =>
                              item.id === t.id
                                ? { ...item, active: !item.active }
                                : item
                            )
                          );
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                          canManageTax
                            ? 'cursor-pointer'
                            : 'opacity-60 cursor-not-allowed'
                        } ${
                          t.active
                            ? 'support-status-ok'
                            : 'bg-[var(--sw-soft)] text-[var(--sw-muted)] border-[var(--sw-border)]'
                        }`}
                      >
                        #{t.label} ({t.active ? 'Active' : 'Muted'})
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 7: AUTHORITATIVE ANALYTICS & OPERATIONAL INTELLIGENCE (D06.08)
             ================================================================= */}
          {activeSection === 'analytics' &&
            (hasAdminPermission(actor.role, 'view_analytics') ? (
              <AdminAnalyticsAuditWorkspace
                key={`${actor.uid}-analytics`}
                actor={actor}
                initialTab="catalogue"
                getToken={async () => {
                  if (!user || user.uid !== actor.uid) {
                    throw new Error('Admin session unavailable');
                  }
                  return user.getIdToken(false);
                }}
                onOpenIngestionMonitoring={() => {
                  setActiveSection('ingestion_monitoring');
                }}
                onOpenOpportunitiesCms={() => {
                  setActiveSection('opportunities');
                }}
                onOpenModeration={() => {
                  setActiveSection('moderation');
                }}
                onOpenSources={() => {
                  setActiveSection('sources');
                }}
                onOnboardSourceCandidate={(prefill) => {
                  setSourceOnboardingDraft(prefill);
                  setActiveSection('sources');
                }}
              />
            ) : (
              <ExperienceState
                kind="permission-denied"
                variant="section"
                eyebrow="Access Restricted"
                title="Analytics access restricted"
                description={`Your administrative role (${ADMIN_ROLE_LABELS[actor.role]}) does not have permission to view operational analytics.`}
              />
            ))}

          {/* =================================================================
              SECTION: MONETIZATION & COMMERCIAL STRATEGY (PROMPT 30)
             ================================================================= */}
          {activeSection === 'monetization' && (
            <div className="space-y-6">
              {/* Header Banner */}
              <div className="support-surface p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="font-display font-bold text-xl text-[var(--sw-ink)]">
                      Monetization, Commercial Packages &amp; Pricing Strategy
                    </h1>
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold support-status-ok">
                      Discovery Forever Free
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold support-status-warn">
                      Zero Gateway Dependency
                    </span>
                  </div>
                  <p className="text-xs text-[var(--sw-muted)] mt-1">
                    Free-first architecture: core opportunity search, Student Passport matching, and 7-day deadline alerts are permanently free. Commercial models monetize deep preparation roadmaps, employer listings, and campus placement radar without selling student data.
                  </p>
                </div>

                {/* Sub-tab Navigation */}
                <div className="flex flex-wrap items-center gap-1 bg-[var(--sw-soft)] p-1 rounded-xl border border-[var(--sw-border)] self-start md:self-auto shrink-0">
                  {(
                    [
                      { id: 'student_plans', label: 'Student Plans' },
                      { id: 'org_packages', label: 'Org Packages' },
                      { id: 'sponsorships', label: 'Sponsorships' },
                      { id: 'experiments', label: 'Experiments' },
                      { id: 'projections', label: 'Projections' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setMonetizationTab(tab.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition cursor-pointer ${
                        monetizationTab === tab.id
                          ? 'bg-[var(--sw-action)] text-white'
                          : 'text-[var(--sw-muted)] hover:text-[var(--sw-ink)]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Tab 1: Student Plans & Entitlement Matrix */}
              {monetizationTab === 'student_plans' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    {/* Free Plan */}
                    <div className="support-surface p-6 space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[var(--sw-muted)] uppercase tracking-wider">
                          Standard Free Tier
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold support-status-ok">
                          Forever Free
                        </span>
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-[var(--sw-ink)]">
                          {STUDENT_PLANS.free.name}
                        </h3>
                        <div className="flex items-baseline gap-1 mt-1 text-[var(--sw-ink)]">
                          <span className="text-2xl font-extrabold tabular-nums">₹0</span>
                          <span className="text-xs text-[var(--sw-muted)]">/ forever free</span>
                        </div>
                      </div>
                      <p className="text-xs text-[var(--sw-muted)]">
                        {STUDENT_PLANS.free.tagline}
                      </p>
                      <ul className="space-y-2 text-xs text-[var(--sw-ink)] pt-3 border-t border-[var(--sw-border)]">
                        {STUDENT_PLANS.free.highlights.map((h, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <Check className="w-3.5 h-3.5 text-[var(--sw-accent)] shrink-0 mt-0.5" />
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>
                      <div className="pt-3 border-t border-[var(--sw-border)] text-[11px] text-[var(--sw-muted)]">
                        <strong>Limits:</strong> Up to 30 active applications, 7-day alert window.
                      </div>
                    </div>

                    {/* Pro Monthly */}
                    <div className="support-surface border-[var(--sw-violet-border)] p-6 space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[var(--sw-accent)] uppercase tracking-wider">
                          Early Access
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold support-status-warn">
                          Proposed ₹149/mo
                        </span>
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-[var(--sw-ink)]">
                          {STUDENT_PLANS.pro_monthly.name}
                        </h3>
                        <div className="flex items-baseline gap-1 mt-1 text-[var(--sw-ink)]">
                          <span className="text-2xl font-extrabold text-[var(--sw-accent)] tabular-nums">₹149</span>
                          <span className="text-xs text-[var(--sw-muted)]">/ month</span>
                        </div>
                      </div>
                      <p className="text-xs text-[var(--sw-muted)]">
                        {STUDENT_PLANS.pro_monthly.tagline}
                      </p>
                      <ul className="space-y-2 text-xs text-[var(--sw-ink)] pt-3 border-t border-[var(--sw-border)]">
                        {STUDENT_PLANS.pro_monthly.highlights.map((h, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <Check className="w-3.5 h-3.5 text-[var(--sw-accent)] shrink-0 mt-0.5" />
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>
                      <div className="pt-3 border-t border-[var(--sw-border)] text-[11px] text-[var(--sw-muted)]">
                        <strong>Limits:</strong> Unlimited applications, 60-day early prep window.
                      </div>
                    </div>

                    {/* Pro Annual */}
                    <div className="support-surface border-[var(--sw-accent)] p-6 space-y-4 relative overflow-hidden">
                      <div className="absolute top-0 right-0 bg-[var(--sw-action)] text-white text-[10px] font-bold px-3 py-1 rounded-bl-xl uppercase tracking-wider">
                        Best Value
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[var(--sw-accent)] uppercase tracking-wider">
                          Annual Plan
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold support-status-ok">
                          Save 44%
                        </span>
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-[var(--sw-ink)]">
                          {STUDENT_PLANS.pro_annual.name}
                        </h3>
                        <div className="flex items-baseline gap-1 mt-1 text-[var(--sw-ink)]">
                          <span className="text-2xl font-extrabold text-[var(--sw-accent)] tabular-nums">₹999</span>
                          <span className="text-xs text-[var(--sw-muted)]">/ year (~₹83/mo)</span>
                        </div>
                      </div>
                      <p className="text-xs text-[var(--sw-muted)]">
                        {STUDENT_PLANS.pro_annual.tagline}
                      </p>
                      <ul className="space-y-2 text-xs text-[var(--sw-ink)] pt-3 border-t border-[var(--sw-border)]">
                        {STUDENT_PLANS.pro_annual.highlights.map((h, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <Check className="w-3.5 h-3.5 text-[var(--sw-accent)] shrink-0 mt-0.5" />
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>
                      <div className="pt-3 border-t border-[var(--sw-border)] text-[11px] text-[var(--sw-muted)]">
                        <strong>Limits:</strong> Unlimited applications, priority scholarship alerts.
                      </div>
                    </div>
                  </div>

                  {/* Entitlement Matrix Table */}
                  <details className="support-disclosure" open>
                    <summary>
                      <span>Feature Entitlement Matrix &amp; Non-Paywalled Guarantee</span>
                      <span className="text-xs font-normal text-[var(--sw-muted)]">8 capabilities</span>
                    </summary>
                    <div className="p-4">
                      <div className="support-table-wrap">
                        <table className="support-table">
                          <caption className="sr-only">
                            Feature entitlement matrix comparing Free and Scholar Pro tiers
                          </caption>
                          <thead>
                            <tr>
                              <th scope="col">Capability / Feature Key</th>
                              <th scope="col" className="text-center">EligibleIQ Free</th>
                              <th scope="col" className="text-center">Scholar Pro (Monthly)</th>
                              <th scope="col" className="text-center">Scholar Pro (Annual)</th>
                              <th scope="col">Rationale / Ethical Policy</th>
                            </tr>
                          </thead>
                          <tbody>
                            <tr>
                              <td className="font-medium">Public Discovery &amp; Search</td>
                              <td className="text-center text-[var(--sw-accent)] font-bold">Enabled</td>
                              <td className="text-center text-[var(--sw-accent)] font-bold">Enabled</td>
                              <td className="text-center text-[var(--sw-accent)] font-bold">Enabled</td>
                              <td className="text-[var(--sw-muted)]">Core public good. Never paywalled.</td>
                            </tr>
                            <tr>
                              <td className="font-medium">Student Passport Hard-Matching</td>
                              <td className="text-center text-[var(--sw-accent)] font-bold">Enabled</td>
                              <td className="text-center text-[var(--sw-accent)] font-bold">Enabled</td>
                              <td className="text-center text-[var(--sw-accent)] font-bold">Enabled</td>
                              <td className="text-[var(--sw-muted)]">Students must always know their eligibility.</td>
                            </tr>
                            <tr>
                              <td className="font-medium">Basic Application Tracking</td>
                              <td className="text-center text-[var(--sw-accent)] font-bold">Up to 30 items</td>
                              <td className="text-center text-[var(--sw-accent)] font-bold">Unlimited</td>
                              <td className="text-center text-[var(--sw-accent)] font-bold">Unlimited</td>
                              <td className="text-[var(--sw-muted)]">Sufficient for 95% of active job-seekers.</td>
                            </tr>
                            <tr>
                              <td className="font-medium">Essential Deadline Alerts</td>
                              <td className="text-center text-[var(--sw-accent)] font-bold">7-day window</td>
                              <td className="text-center text-[var(--sw-accent)] font-bold">60-day window</td>
                              <td className="text-center text-[var(--sw-accent)] font-bold">60-day window</td>
                              <td className="text-[var(--sw-muted)]">Never miss urgent deadlines on free tier.</td>
                            </tr>
                            <tr>
                              <td className="font-medium">Tailored Preparation Roadmaps</td>
                              <td className="text-center text-[var(--sw-muted)]">Disabled</td>
                              <td className="text-center text-[var(--sw-accent)] font-bold">Enabled</td>
                              <td className="text-center text-[var(--sw-accent)] font-bold">Enabled</td>
                              <td className="text-[var(--sw-muted)]">Custom prep milestones &amp; skill planning.</td>
                            </tr>
                            <tr>
                              <td className="font-medium">Cohort Benchmark Analytics</td>
                              <td className="text-center text-[var(--sw-muted)]">Disabled</td>
                              <td className="text-center text-[var(--sw-accent)] font-bold">Enabled</td>
                              <td className="text-center text-[var(--sw-accent)] font-bold">Enabled</td>
                              <td className="text-[var(--sw-muted)]">Acceptance rates vs peer education tier.</td>
                            </tr>
                            <tr>
                              <td className="font-medium">Multi-Resume Tailoring Tags</td>
                              <td className="text-center text-[var(--sw-muted)]">Disabled</td>
                              <td className="text-center text-[var(--sw-accent)] font-bold">Enabled</td>
                              <td className="text-center text-[var(--sw-accent)] font-bold">Enabled</td>
                              <td className="text-[var(--sw-muted)]">Tag submissions by tailored CV variant.</td>
                            </tr>
                            <tr>
                              <td className="font-medium">Calendar (.ics) Sync &amp; CSV Export</td>
                              <td className="text-center text-[var(--sw-muted)]">Disabled</td>
                              <td className="text-center text-[var(--sw-accent)] font-bold">Enabled</td>
                              <td className="text-center text-[var(--sw-accent)] font-bold">Enabled</td>
                              <td className="text-[var(--sw-muted)]">Full sync to Google Calendar / Outlook.</td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </details>
                </div>
              )}

              {/* Tab 2: Organization & Campus Radar Packages */}
              {monetizationTab === 'org_packages' && (
                <div className="space-y-6">
                  <div className="rounded-xl support-status-warn p-4 text-xs flex items-center gap-3">
                    <ShieldAlert className="w-5 h-5 shrink-0" />
                    <p>
                      <strong>Verification Separation Invariant:</strong> Commercial subscription status NEVER grants verification approval or moderation pass. An unverified employer on an Employer Standard package remains unverified until manually vetted by the moderation team.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                    {Object.values(ORGANIZATION_PACKAGES).map((pkg) => (
                      <div
                        key={pkg.id}
                        className="support-surface p-5 flex flex-col justify-between space-y-4"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-bold text-[var(--sw-muted)] uppercase tracking-wider">
                              {pkg.targetAudience}
                            </span>
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold support-status-ok">
                              {pkg.billingPeriod}
                            </span>
                          </div>
                          <h4 className="text-base font-bold text-[var(--sw-ink)] mt-1">
                            {pkg.name}
                          </h4>
                          <div className="flex items-baseline gap-1 mt-2 text-[var(--sw-ink)]">
                            <span className="text-2xl font-extrabold text-[var(--sw-accent)] tabular-nums">
                              ₹{pkg.proposedPriceINR.toLocaleString('en-IN')}
                            </span>
                            <span className="text-xs text-[var(--sw-muted)]">
                              {pkg.billingPeriod === 'free' ? '/ lifetime' : `/${pkg.billingPeriod}`}
                            </span>
                          </div>
                          <div className="mt-2 text-[11px] text-[var(--sw-muted)]">
                            <strong>Active Listings Limit:</strong> {pkg.activeListingsLimit}
                          </div>
                          <ul className="mt-4 space-y-2 text-xs text-[var(--sw-ink)] pt-3 border-t border-[var(--sw-border)]">
                            {pkg.features.map((feat, i) => (
                              <li key={i} className="flex items-start gap-1.5">
                                <Check className="w-3.5 h-3.5 text-[var(--sw-accent)] shrink-0 mt-0.5" />
                                <span>{feat}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                        <div className="pt-3 border-t border-[var(--sw-border)]">
                          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--sw-amber)] font-medium">
                            <Lock className="w-3 h-3" />
                            <span>Verification Mandatory</span>
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Tab 3: Sponsored Placements & Disclosure Audit */}
              {monetizationTab === 'sponsorships' && (
                <div className="space-y-6">
                  <div className="support-surface p-6 space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <h3 className="font-display font-bold text-base text-[var(--sw-ink)]">
                          Active Sponsored Placements &amp; Ethical Disclosures
                        </h3>
                        <p className="text-xs text-[var(--sw-muted)] mt-1">
                          Sponsored opportunities carry clear disclosure notes and never override hard student eligibility rules or displace authentic organic opportunities.
                        </p>
                      </div>
                      <span className="px-2.5 py-1 rounded text-xs font-semibold support-status-ok whitespace-nowrap">
                        {sponsoredPlacements.length} Active Placements
                      </span>
                    </div>

                    <div className="support-table-wrap">
                      <table className="support-table">
                        <caption className="sr-only">
                          Active sponsored placements and transparency performance metrics
                        </caption>
                        <thead>
                          <tr>
                            <th scope="col">Sponsor Organization</th>
                            <th scope="col">Tier</th>
                            <th scope="col">Disclosure Text</th>
                            <th scope="col">Duration</th>
                            <th scope="col" className="text-right">Impressions</th>
                            <th scope="col" className="text-right">Clicks</th>
                            <th scope="col" className="text-right">CTR</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sponsoredPlacements.map((p) => {
                            const ctr =
                              p.impressionsCount > 0
                                ? ((p.clicksCount / p.impressionsCount) * 100).toFixed(2)
                                : '0.00';
                            return (
                              <tr key={p.id}>
                                <td className="font-medium text-[var(--sw-ink)]">
                                  {p.organizationName}
                                  <div className="text-[10px] text-[var(--sw-accent)]">
                                    Label: &quot;{p.labelText}&quot;
                                  </div>
                                </td>
                                <td>
                                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[var(--sw-soft)] text-[var(--sw-muted)] border border-[var(--sw-border)]">
                                    {p.sponsorshipTier}
                                  </span>
                                </td>
                                <td className="text-[var(--sw-muted)] max-w-xs">
                                  {p.disclosureNotes}
                                </td>
                                <td className="text-[11px] text-[var(--sw-muted)] whitespace-nowrap">
                                  {new Date(p.startsAt).toLocaleDateString('en-IN')} &rarr;{' '}
                                  {new Date(p.endsAt).toLocaleDateString('en-IN')}
                                </td>
                                <td className="text-right font-mono text-[var(--sw-ink)]">
                                  {p.impressionsCount.toLocaleString('en-IN')}
                                </td>
                                <td className="text-right font-mono text-[var(--sw-accent)]">
                                  {p.clicksCount.toLocaleString('en-IN')}
                                </td>
                                <td className="text-right font-mono text-[var(--sw-sky)]">
                                  {ctr}%
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Ethical Invariant Live Tester */}
                  <details className="support-disclosure">
                    <summary>
                      <span className="flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-[var(--sw-accent)]" />
                        <span>Ethical Invariant Auditor (assertSponsoredIntegrity)</span>
                      </span>
                      <span className="text-xs font-normal text-[var(--sw-muted)]">
                        Interactive rule verification
                      </span>
                    </summary>
                    <div className="p-5 space-y-4">
                      <p className="text-xs text-[var(--sw-muted)]">
                        Simulate activating a sponsored placement to test that our engine rejects unverified organizations and missing disclosures.
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-medium text-[var(--sw-ink)] mb-1">
                            Organization Verification Status
                          </label>
                          <select
                            value={testPlacementOrgVerified ? 'true' : 'false'}
                            onChange={(e) => setTestPlacementOrgVerified(e.target.value === 'true')}
                            className="w-full text-xs p-2.5 rounded-lg border border-[var(--sw-border)] text-[var(--sw-ink)]"
                          >
                            <option value="true">Verified Organization (Passes check)</option>
                            <option value="false">Unverified Organization (Must fail)</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-[var(--sw-ink)] mb-1">
                            Disclosure Notes
                          </label>
                          <input
                            type="text"
                            value={testPlacementNotes}
                            onChange={(e) => setTestPlacementNotes(e.target.value)}
                            className="w-full text-xs p-2.5 rounded-lg border border-[var(--sw-border)] text-[var(--sw-ink)]"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            const res = assertSponsoredIntegrity(
                              {
                                labelText: 'Sponsored',
                                disclosureNotes: testPlacementNotes,
                                startsAt: '2026-11-01T00:00:00Z',
                                endsAt: '2026-12-01T00:00:00Z',
                              },
                              testPlacementOrgVerified
                            );
                            setIntegrityCheckOutput(res);
                          }}
                          className="px-4 py-2 rounded-lg bg-[var(--sw-action)] hover:opacity-95 text-white text-xs font-bold transition cursor-pointer"
                        >
                          Run Invariant Check
                        </button>

                        {integrityCheckOutput && (
                          <div
                            className={`text-xs p-2 rounded-lg font-medium ${
                              integrityCheckOutput.valid
                                ? 'support-status-ok'
                                : 'support-status-err'
                            }`}
                          >
                            {integrityCheckOutput.valid
                              ? 'PASSED: Complies with EligibleIQ Ethical Sponsorship Charter.'
                              : `BLOCKED: ${integrityCheckOutput.reasons.join('; ')}`}
                          </div>
                        )}
                      </div>
                    </div>
                  </details>
                </div>
              )}

              {/* Tab 4: Pricing Experiments & Promo Codes */}
              {monetizationTab === 'experiments' && (
                <div className="space-y-6">
                  <div className="support-surface p-6 space-y-4">
                    <h3 className="font-display font-bold text-base text-[var(--sw-ink)]">
                      Hypothesis Registry (pricing_experiments)
                    </h3>
                    <p className="text-xs text-[var(--sw-muted)]">
                      Tracking price elasticity and institutional interest hypotheses. All pricing is currently labeled as proposed/exploratory until validated with real conversion cohorts.
                    </p>

                    <div className="space-y-4">
                      {pricingExperiments.map((exp) => (
                        <div
                          key={exp.id}
                          className="support-soft-panel p-4 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="text-sm font-bold text-[var(--sw-ink)]">
                              {exp.experimentName}
                            </h4>
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[var(--sw-surface)] text-[var(--sw-muted)] border border-[var(--sw-border)] uppercase">
                                {exp.targetAudience}
                              </span>
                              <span className="px-2 py-0.5 rounded text-[10px] font-semibold support-status-warn">
                                {exp.validationStatus}
                              </span>
                            </div>
                          </div>
                          <p className="text-xs text-[var(--sw-ink)] leading-relaxed">
                            <strong>Hypothesis:</strong> {exp.hypothesis}
                          </p>
                          <div className="text-[11px] text-[var(--sw-muted)] flex flex-wrap gap-4 pt-2 border-t border-[var(--sw-border)] tabular-nums">
                            {exp.variantConfig.monthlyINR && (
                              <span>Monthly: ₹{exp.variantConfig.monthlyINR}</span>
                            )}
                            {exp.variantConfig.annualINR && (
                              <span>Annual: ₹{exp.variantConfig.annualINR}</span>
                            )}
                            {exp.variantConfig.trialDays && (
                              <span>Trial: {exp.variantConfig.trialDays} days</span>
                            )}
                            <span>Notes: {exp.notes}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Interactive Coupon Tester */}
                  <div className="support-surface p-6 space-y-4">
                    <h3 className="font-display font-bold text-base text-[var(--sw-ink)] flex items-center gap-2">
                      <Tag className="w-5 h-5 text-[var(--sw-accent)]" />
                      <span>Promotional Code Verification Engine</span>
                    </h3>
                    <p className="text-xs text-[var(--sw-muted)]">
                      Test server-side promotional codes (e.g. <code>EARLYBIRD50</code> for 50% discount, <code>CAMPUS2026</code> for 30% discount, <code>MAUKAFREE</code> for 100% scholarship).
                    </p>

                    <div className="flex flex-wrap items-center gap-3">
                      <input
                        type="text"
                        value={couponTestCode}
                        onChange={(e) => setCouponTestCode(e.target.value)}
                        placeholder="Coupon code"
                        className="text-xs p-2.5 rounded-lg border border-[var(--sw-border)] text-[var(--sw-ink)] uppercase"
                      />
                      <select
                        value={couponTestPlan}
                        onChange={(e) => setCouponTestPlan(e.target.value as StudentPlanId)}
                        className="text-xs p-2.5 rounded-lg border border-[var(--sw-border)] text-[var(--sw-ink)]"
                      >
                        <option value="pro_annual">Scholar Pro Annual (₹999)</option>
                        <option value="pro_monthly">Scholar Pro Monthly (₹149)</option>
                        <option value="free">EligibleIQ Free (Cannot apply coupon)</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          const res = validatePromotionalCoupon(couponTestCode, couponTestPlan);
                          if (res.valid) {
                            setCouponTestOutput(
                              `SUCCESS: ${res.message} (Discount: ${res.discountPercentage}%)`
                            );
                          } else {
                            setCouponTestOutput(`FAILED: ${res.message}`);
                          }
                        }}
                        className="px-4 py-2 rounded-lg bg-[var(--sw-action)] hover:opacity-95 text-white text-xs font-bold transition cursor-pointer"
                      >
                        Validate Code
                      </button>
                    </div>

                    {couponTestOutput && (
                      <div
                        className={`text-xs p-3 rounded-lg font-mono ${
                          couponTestOutput.startsWith('SUCCESS')
                            ? 'support-status-ok'
                            : 'support-status-err'
                        }`}
                      >
                        {couponTestOutput}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Tab 5: Projections & Unit Economics */}
              {monetizationTab === 'projections' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="support-metric space-y-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wider">
                        Infrastructure Budget
                      </span>
                      <div className="text-xl font-extrabold text-[var(--sw-accent)] tabular-nums">
                        ₹0 to ₹1,200 /mo
                      </div>
                      <p className="text-[11px] text-[var(--sw-muted)]">
                        Supabase Free Tier + Vercel Hobby + First-party analytics.
                      </p>
                    </div>

                    <div className="support-metric space-y-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wider">
                        Break-Even Threshold
                      </span>
                      <div className="text-xl font-extrabold text-[var(--sw-accent)] tabular-nums">
                        8 Pro Subscribers
                      </div>
                      <p className="text-[11px] text-[var(--sw-muted)]">
                        8 annual subscribers cover platform hosting costs.
                      </p>
                    </div>

                    <div className="support-metric space-y-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wider">
                        Campus Partner Potential
                      </span>
                      <div className="text-xl font-extrabold text-[var(--sw-sky)] tabular-nums">
                        ₹24,999 /college
                      </div>
                      <p className="text-[11px] text-[var(--sw-muted)]">
                        T&amp;P placement radar for NAAC / NIRF accreditation data.
                      </p>
                    </div>

                    <div className="support-metric space-y-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wider">
                        Data Monetization Revenue
                      </span>
                      <div className="text-xl font-extrabold text-[var(--sw-coral)] tabular-nums">
                        ₹0 (Prohibited)
                      </div>
                      <p className="text-[11px] text-[var(--sw-muted)]">
                        Student resumes &amp; Passport fields are strictly never sold.
                      </p>
                    </div>
                  </div>

                  <div className="support-surface p-6 space-y-4">
                    <h3 className="font-display font-bold text-base text-[var(--sw-ink)]">
                      Sustainable Free-First Strategy Summary
                    </h3>
                    <div className="text-xs text-[var(--sw-muted)] space-y-3 leading-relaxed">
                      <p>
                        <strong className="text-[var(--sw-ink)]">1. Free Foundation:</strong> Over 95% of students will never pay and will never be pressured to pay. The core value of EligibleIQ is ensuring Indian college students discover genuine scholarships, hackathons, and internships on time, and it must never be compromised.
                      </p>
                      <p>
                        <strong className="text-[var(--sw-ink)]">2. Institutional Sponsorship:</strong> Verified corporate hiring partners and national fellowship foundations sponsor transparent spotlight placements, covering platform operational costs.
                      </p>
                      <p>
                        <strong className="text-[var(--sw-ink)]">3. College Placement Partnerships:</strong> T&amp;P cells at engineering and degree colleges lack modern tools to distribute non-campus opportunities to students and record career progression for NAAC Criteria 5.2.
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* =================================================================
              SECTION 8: USERS & ROLE MANAGEMENT (PHASE 9)
             ================================================================= */}
          {activeSection === 'users' &&
            !hasAdminPermission(actor.role, 'view_users_and_roles') && (
              <ExperienceState
                kind="permission-denied"
                variant="section"
                eyebrow="Access Restricted"
                title="People and role directory restricted"
                description={`Role ${ADMIN_ROLE_LABELS[actor.role]} does not have permission to view administrative role assignments.`}
              />
            )}

          {activeSection === 'users' &&
            hasAdminPermission(actor.role, 'view_users_and_roles') && (
              <AdminPeopleOrgsWorkspace
                key={actor.uid}
                actor={actor}
                getToken={async () => {
                  if (!user || user.uid !== actor.uid) {
                    throw new Error('Admin session unavailable');
                  }
                  return user.getIdToken(false);
                }}
                onOpenOrganizationVerification={() => {
                  setActiveSection('org_verification');
                }}
                onRefreshParentOverview={() =>
                  setOverviewRefreshCounter((c) => c + 1)
                }
              />
            )}

          {/* =================================================================
              SECTION 9: AUTHORITATIVE ADMINISTRATIVE AUDIT STUDIO (D06.08)
             ================================================================= */}
          {activeSection === 'audit_log' &&
            (hasAdminPermission(actor.role, 'view_audit_log') ? (
              <AdminAnalyticsAuditWorkspace
                key={`${actor.uid}-audit`}
                actor={actor}
                initialTab="audit"
                getToken={async () => {
                  if (!user || user.uid !== actor.uid) {
                    throw new Error('Admin session unavailable');
                  }
                  return user.getIdToken(false);
                }}
                onOpenIngestionMonitoring={() => {
                  setActiveSection('ingestion_monitoring');
                }}
                onOpenOpportunitiesCms={() => {
                  setActiveSection('opportunities');
                }}
                onOpenModeration={() => {
                  setActiveSection('moderation');
                }}
                onOpenSources={() => {
                  setActiveSection('sources');
                }}
                onOnboardSourceCandidate={(prefill) => {
                  setSourceOnboardingDraft(prefill);
                  setActiveSection('sources');
                }}
              />
            ) : (
              <ExperienceState
                kind="permission-denied"
                variant="section"
                eyebrow="Access Restricted"
                title="Audit trail access restricted"
                description={`Your administrative role (${ADMIN_ROLE_LABELS[actor.role]}) does not have permission to inspect administrative audit logs.`}
              />
            ))}

          {/* =================================================================
              SECTION 10: AUTHORITATIVE PLATFORM SETTINGS & SAFEGUARDS (D06.09)
             ================================================================= */}
          {activeSection === 'settings' && (
            <AdminSettingsWorkspace
              key={`${actor.uid}-settings`}
              actor={actor}
              getToken={async () => {
                if (!user || user.uid !== actor.uid) {
                  throw new Error('Admin session unavailable');
                }
                return user.getIdToken(false);
              }}
              onOpenSources={() => {
                setActiveSection('sources');
              }}
              onOpenIngestionMonitoring={() => {
                setActiveSection('ingestion_monitoring');
              }}
              onOpenUsersAndRoles={() => {
                setActiveSection('users');
              }}
              onOpenAuditLog={() => {
                setActiveSection('audit_log');
              }}
            />
          )}

          {activeSection === 'support' && (
            <AdminSupportInboxWorkspace
              key={`${actor.uid}-support`}
              actor={actor}
              getToken={async () => {
                if (!user || user.uid !== actor.uid) {
                  throw new Error('Admin session unavailable');
                }
                return user.getIdToken(false);
              }}
            />
          )}

          {/* =================================================================
              SECTION 11: ORGANIZATION VERIFICATION & SUBMISSIONS
             ================================================================= */}
          {activeSection === 'org_verification' && (
            <div className="space-y-6">
              <div className="support-surface p-6 space-y-2">
                <h1 className="font-display font-bold text-xl text-[var(--sw-ink)]">
                  Organization Verification Queue &amp; Partner Submissions
                </h1>
                <p className="text-xs text-[var(--sw-muted)]">
                  Review employer, university, startup, government, and
                  nonprofit verification requests and moderate organization
                  opportunity submissions. Rejection, suspension, and
                  requests for more information require a mandatory reason and
                  write an immutable audit event.
                </p>
              </div>

              {/* Verification Status Filter Bar */}
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    'all',
                    'Pending Verification',
                    'Under Review',
                    'Needs More Information',
                    'Verified',
                    'Rejected',
                    'Suspended',
                  ] as const
                ).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setOrgVerificationFilter(st)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                      orgVerificationFilter === st
                        ? 'bg-[var(--sw-action)] text-white'
                        : 'bg-[var(--sw-surface)] border border-[var(--sw-border)] text-[var(--sw-muted)] hover:text-[var(--sw-ink)]'
                    }`}
                  >
                    {st === 'all' ? 'All Organizations' : st}
                  </button>
                ))}
              </div>

              {/* Organizations Queue */}
              <div className="space-y-4">
                {overviewStatus === 'loading' &&
                overviewPayload?.domains.organizations.status !== 'available' ? (
                  <ExperienceState
                    kind="loading"
                    variant="section"
                    skeleton="list"
                    skeletonCount={3}
                    title="Loading organization verification queue"
                    description="Fetching partner organizations and verification evidence from Firestore."
                  />
                ) : overviewPayload?.domains.organizations.status === 'unavailable' ||
                  (overviewError &&
                    overviewPayload?.domains.organizations.status !== 'available') ? (
                  <ExperienceState
                    kind={isOffline ? 'offline' : 'unavailable'}
                    variant="section"
                    title={
                      isOffline
                        ? 'Offline connection'
                        : 'Organization verification queue unavailable'
                    }
                    description={sanitizeUserFacingError(
                      overviewPayload?.domains.organizations.message || overviewError
                    )}
                    onRetry={() => setOverviewRefreshCounter((c) => c + 1)}
                    retryLabel="Retry loading organizations"
                  />
                ) : orgAccounts.filter((o) =>
                    orgVerificationFilter === 'all'
                      ? true
                      : o.verificationStatus === orgVerificationFilter
                  ).length === 0 ? (
                  <ExperienceState
                    kind={orgAccounts.length === 0 ? 'empty' : 'no-search-results'}
                    variant="section"
                    title={
                      orgAccounts.length === 0
                        ? 'No organization accounts queued'
                        : 'No organizations match this verification status'
                    }
                    description={
                      orgAccounts.length === 0
                        ? 'Registered employers, universities, and nonprofits awaiting verification will appear here.'
                        : 'Reset the verification status filter to inspect all organization accounts.'
                    }
                    secondaryActionLabel={
                      orgVerificationFilter !== 'all' ? 'Show all organizations' : undefined
                    }
                    onSecondaryAction={
                      orgVerificationFilter !== 'all'
                        ? () => setOrgVerificationFilter('all')
                        : undefined
                    }
                  />
                ) : (
                  orgAccounts
                    .filter((o) =>
                      orgVerificationFilter === 'all'
                        ? true
                        : o.verificationStatus === orgVerificationFilter
                    )
                    .map((org) => {
                    const handleOrgDecision = (
                      decision: AdminOrgVerificationDecision
                    ) => {
                      const res = executeAdminOrganizationVerificationDecision({
                        organization: org,
                        adminActor: actor,
                        decision,
                        decisionReason: orgDecisionReasons[org.id] || '',
                        internalReviewerNotes: orgInternalNotes[org.id] || '',
                      });
                      if (!res.success || !res.updatedOrganization) {
                        setBannerMessage({
                          type: 'error',
                          text: res.error || 'Verification decision failed.',
                        });
                        return;
                      }
                      const nextOrgs = orgAccounts.map((item) =>
                        item.id === res.updatedOrganization!.id
                          ? res.updatedOrganization!
                          : item
                      );
                      setOrgAccounts(nextOrgs);
                      try {
                        localStorage.setItem(
                          ORG_STORAGE_KEYS.ORGANIZATIONS,
                          JSON.stringify(nextOrgs)
                        );
                      } catch {
                        // ignore
                      }
                      if (res.auditEvent) {
                        const nextAudit = [res.auditEvent, ...auditLogs];
                        setAuditLogs(nextAudit);
                        try {
                          localStorage.setItem(
                            ADMIN_STORAGE_KEYS.AUDIT_LOGS,
                            JSON.stringify(nextAudit)
                          );
                        } catch {
                          // ignore
                        }
                      }
                      setBannerMessage({
                        type: 'success',
                        text: `Updated "${org.displayName}" verification status to ${res.updatedOrganization.verificationStatus}.`,
                      });
                    };

                    return (
                      <div
                        key={org.id}
                        className="support-surface p-5 space-y-4 text-xs"
                      >
                        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-display font-bold text-base text-[var(--sw-ink)]">
                                {org.displayName}
                              </span>
                              <span className="text-[var(--sw-accent)] font-mono">
                                [{org.organizationType}]
                              </span>
                              <span className="text-[var(--sw-muted)]">
                                · Status:{' '}
                                <strong className="text-[var(--sw-ink)]">
                                  {org.verificationStatus}
                                </strong>
                              </span>
                            </div>
                            <div className="text-[var(--sw-muted)]">
                              Legal Name: {org.legalName} · Website:{' '}
                              <a
                                href={org.officialWebsite}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[var(--sw-accent)] underline"
                              >
                                {org.officialWebsite}
                              </a>{' '}
                              · Registration ID:{' '}
                              <span className="font-mono text-[var(--sw-ink)]">
                                {org.registrationIdentifier || 'None provided'}
                              </span>
                            </div>
                            <div className="text-[var(--sw-muted)]">
                              Representative: {org.representativeName} (
                              {org.representativeDesignation} ·{' '}
                              {org.representativeWorkEmail})
                            </div>
                            <div className="support-soft-panel p-3 text-[var(--sw-muted)]">
                              <strong className="text-[var(--sw-ink)]">
                                Authority Proof:{' '}
                              </strong>
                              {org.authorityProofSummary}
                            </div>
                          </div>
                        </div>

                        {hasAdminPermission(
                          actor.role,
                          'approve_reject_opportunity'
                        ) && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--sw-border)]">
                            <TextInput
                              value={orgDecisionReasons[org.id] || ''}
                              onChange={(e) =>
                                setOrgDecisionReasons((p) => ({
                                  ...p,
                                  [org.id]: e.target.value,
                                }))
                              }
                              placeholder="Decision reason (required for Reject / Suspend / More Info)..."
                            />
                            <TextInput
                              value={orgInternalNotes[org.id] || ''}
                              onChange={(e) =>
                                setOrgInternalNotes((p) => ({
                                  ...p,
                                  [org.id]: e.target.value,
                                }))
                              }
                              placeholder="Private internal reviewer notes..."
                            />
                            <div className="sm:col-span-2 flex flex-wrap items-center gap-2">
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={() =>
                                  handleOrgDecision('approve_verified')
                                }
                              >
                                Approve Verification
                              </Button>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() =>
                                  handleOrgDecision('under_review')
                                }
                              >
                                Mark Under Review
                              </Button>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() =>
                                  handleOrgDecision('request_more_info')
                                }
                              >
                                Request Additional Evidence
                              </Button>
                              <Button
                                variant="danger"
                                size="sm"
                                onClick={() => handleOrgDecision('reject')}
                              >
                                Reject Verification
                              </Button>
                              <Button
                                variant="danger"
                                size="sm"
                                onClick={() => handleOrgDecision('suspend')}
                              >
                                Suspend Organization
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Organization Opportunity Submissions Queue */}
              <div className="support-surface p-6 space-y-4">
                <h2 className="font-display font-bold text-base text-[var(--sw-ink)]">
                  Organization Opportunity Submissions ({orgSubmissions.length})
                </h2>
                {overviewStatus === 'loading' &&
                overviewPayload?.domains.submissions.status !== 'available' ? (
                  <ExperienceState
                    kind="loading"
                    variant="inline"
                    skeleton="list"
                    skeletonCount={2}
                    title="Loading organization submissions"
                    description="Fetching partner-submitted opportunity drafts from Firestore."
                  />
                ) : overviewPayload?.domains.submissions.status === 'unavailable' ||
                  (overviewError &&
                    overviewPayload?.domains.submissions.status !== 'available') ? (
                  <ExperienceState
                    kind={isOffline ? 'offline' : 'unavailable'}
                    variant="inline"
                    title={
                      isOffline
                        ? 'Offline connection'
                        : 'Organization submissions unavailable'
                    }
                    description={sanitizeUserFacingError(
                      overviewPayload?.domains.submissions.message || overviewError
                    )}
                    onRetry={() => setOverviewRefreshCounter((c) => c + 1)}
                    retryLabel="Retry"
                  />
                ) : orgSubmissions.length === 0 ? (
                  <ExperienceState
                    kind="empty"
                    variant="inline"
                    title="No organization opportunity submissions queued"
                    description="Submissions sent by verified partner organizations for moderation will appear here."
                  />
                ) : (
                <div className="space-y-3">
                  {orgSubmissions.map((sub) => {
                    const handleReviewSub = async (
                      action:
                        | 'approve'
                        | 'approve_and_publish'
                        | 'request_changes'
                        | 'reject'
                    ) => {
                      const existingOpp =
                        opportunities.find((o) => o.id === sub.id) || null;
                      const res = executeAdminReviewOnOrgSubmission({
                        submission: sub,
                        existingOpportunity: existingOpp,
                        adminActor: actor,
                        action,
                        feedbackForOrganization:
                          orgSubmissionFeedback[sub.id] || '',
                      });
                      if (
                        !res.success ||
                        !res.updatedSubmission ||
                        !res.updatedOpportunity
                      ) {
                        setBannerMessage({
                          type: 'error',
                          text: res.error || 'Submission moderation failed.',
                        });
                        return;
                      }
                      const nextOpps = opportunities.some(
                        (o) => o.id === res.updatedOpportunity!.id
                      )
                        ? opportunities.map((o) =>
                            o.id === res.updatedOpportunity!.id
                              ? res.updatedOpportunity!
                              : o
                          )
                        : [res.updatedOpportunity, ...opportunities];
                      const persisted = await persistOpportunities(
                        nextOpps,
                        res.updatedOpportunity,
                        !existingOpp
                      );
                      if (!persisted.ok) {
                        setBannerMessage({
                          type: 'error',
                          text:
                            persisted.error ||
                            'Submission decision could not be persisted.',
                        });
                        return;
                      }
                      const nextSubs = orgSubmissions.map((s) =>
                        s.id === res.updatedSubmission!.id
                          ? res.updatedSubmission!
                          : s
                      );
                      setOrgSubmissions(nextSubs);
                      try {
                        localStorage.setItem(
                          ORG_STORAGE_KEYS.SUBMISSIONS,
                          JSON.stringify(nextSubs)
                        );
                      } catch {
                        // ignore
                      }
                      setBannerMessage({
                        type: 'success',
                        text: `Submission "${sub.title}" updated to ${ORG_SUBMISSION_STATE_LABELS[res.updatedSubmission.workflowState]}.`,
                      });
                    };

                    return (
                      <div
                        key={sub.id}
                        className="support-soft-panel p-4 space-y-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-semibold text-[var(--sw-ink)]">
                            {sub.title} · {sub.organizationName}
                          </div>
                          <span className="font-mono text-[var(--sw-accent)]">
                            State: {ORG_SUBMISSION_STATE_LABELS[sub.workflowState]}
                          </span>
                        </div>
                        <p className="text-[var(--sw-muted)]">{sub.summary}</p>
                        {hasAdminPermission(
                          actor.role,
                          'approve_reject_opportunity'
                        ) && (
                          <div className="flex flex-wrap items-center gap-2">
                            <TextInput
                              value={orgSubmissionFeedback[sub.id] || ''}
                              onChange={(e) =>
                                setOrgSubmissionFeedback((p) => ({
                                  ...p,
                                  [sub.id]: e.target.value,
                                }))
                              }
                              placeholder="Feedback for organization (required for Request Changes / Reject)..."
                            />
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handleReviewSub('approve')}
                            >
                              Approve
                            </Button>
                            {hasAdminPermission(
                              actor.role,
                              'publish_opportunity'
                            ) && (
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={() =>
                                  handleReviewSub('approve_and_publish')
                                }
                              >
                                Approve &amp; Publish
                              </Button>
                            )}
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handleReviewSub('request_changes')}
                            >
                              Request Changes
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              onClick={() => handleReviewSub('reject')}
                            >
                              Reject
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                )}
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 12: CAMPAIGN MODERATION
             ================================================================= */}
          {activeSection === 'org_campaigns' && (
            <div className="space-y-6">
              <div className="support-surface p-6 space-y-2">
                <h1 className="font-display font-bold text-xl text-[var(--sw-ink)]">
                  Organization Campaign Moderation ({orgCampaigns.length})
                </h1>
                <p className="text-xs text-[var(--sw-muted)]">
                  Review and approve organization recruitment drives,
                  fellowship cohorts, and scholarship campaigns before they
                  become publicly visible at <code className="font-mono">/campaigns/[slug]</code>.
                </p>
              </div>

              <div className="space-y-4">
                {overviewStatus === 'loading' &&
                overviewPayload?.domains.campaigns.status !== 'available' ? (
                  <ExperienceState
                    kind="loading"
                    variant="section"
                    skeleton="list"
                    skeletonCount={3}
                    title="Loading campaign moderation queue"
                    description="Fetching partner campaign proposals from Firestore."
                  />
                ) : overviewPayload?.domains.campaigns.status === 'unavailable' ||
                  (overviewError &&
                    overviewPayload?.domains.campaigns.status !== 'available') ? (
                  <ExperienceState
                    kind={isOffline ? 'offline' : 'unavailable'}
                    variant="section"
                    title={
                      isOffline
                        ? 'Offline connection'
                        : 'Campaign moderation queue unavailable'
                    }
                    description={sanitizeUserFacingError(
                      overviewPayload?.domains.campaigns.message || overviewError
                    )}
                    onRetry={() => setOverviewRefreshCounter((c) => c + 1)}
                    retryLabel="Retry loading campaigns"
                  />
                ) : orgCampaigns.length === 0 ? (
                  <ExperienceState
                    kind="empty"
                    variant="section"
                    title="No organization campaigns awaiting moderation"
                    description="Partner campaigns submitted for review will appear here before becoming public."
                  />
                ) : (
                orgCampaigns.map((camp) => {
                  const handleCampDecision = (
                    decision: 'approve_and_publish' | 'reject' | 'pause'
                  ) => {
                    const res = executeAdminCampaignModeration({
                      campaign: camp,
                      adminActor: actor,
                      decision,
                      reason: campaignModReasons[camp.id] || '',
                    });
                    if (!res.success || !res.updatedCampaign) {
                      setBannerMessage({
                        type: 'error',
                        text: res.error || 'Campaign moderation failed.',
                      });
                      return;
                    }
                    const nextCamps = orgCampaigns.map((c) =>
                      c.id === res.updatedCampaign!.id
                        ? res.updatedCampaign!
                        : c
                    );
                    setOrgCampaigns(nextCamps);
                    try {
                      localStorage.setItem(
                        ORG_STORAGE_KEYS.CAMPAIGNS,
                        JSON.stringify(nextCamps)
                      );
                    } catch {
                      // ignore
                    }
                    setBannerMessage({
                      type: 'success',
                      text: `Campaign "${camp.title}" updated to ${res.updatedCampaign.status}.`,
                    });
                  };

                  return (
                    <div
                      key={camp.id}
                      className="support-surface p-5 space-y-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-display font-bold text-base text-[var(--sw-ink)]">
                          {camp.title} ({camp.organizationName})
                        </div>
                        <span className="font-mono text-[var(--sw-accent)]">
                          Status: {camp.status}
                        </span>
                      </div>
                      <p className="text-[var(--sw-muted)]">{camp.description}</p>
                      <div className="text-[var(--sw-muted)]">
                        Window: {camp.startDate} to {camp.endDate} · Linked
                        Opportunities: {camp.associatedOpportunityIds.length}
                      </div>
                      {hasAdminPermission(
                        actor.role,
                        'approve_reject_opportunity'
                      ) && (
                        <div className="flex flex-wrap items-center gap-2 pt-2">
                          <TextInput
                            value={campaignModReasons[camp.id] || ''}
                            onChange={(e) =>
                              setCampaignModReasons((p) => ({
                                ...p,
                                [camp.id]: e.target.value,
                              }))
                            }
                            placeholder="Moderator feedback / rejection reason..."
                          />
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() =>
                              handleCampDecision('approve_and_publish')
                            }
                          >
                            Approve &amp; Publish Campaign
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => handleCampDecision('pause')}
                          >
                            Pause
                          </Button>
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => handleCampDecision('reject')}
                          >
                            Reject
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Student-Facing Opportunity Preview Modal (Sanitized Public Projection) */}
      <AccessibleModal
        isOpen={Boolean(previewOpportunity)}
        onClose={() => setPreviewOpportunity(null)}
        title="Student-Facing Opportunity Detail Preview"
      >
        {previewOpportunity &&
          (() => {
            const safePublicPreview = publicCatalogueRecord(previewOpportunity);
            return (
              <div className="space-y-4 text-xs text-[var(--sw-ink)]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--sw-accent)]">
                    {safePublicPreview.category} · {safePublicPreview.classification}
                  </span>
                  {renderLifecycleBadge(
                    getCanonicalLifecycleStatus(previewOpportunity)
                  )}
                </div>
                <div>
                  <h3 className="font-display font-bold text-lg">
                    {safePublicPreview.title}
                  </h3>
                  <p className="text-[var(--sw-muted)]">
                    {safePublicPreview.organization} · {safePublicPreview.workMode} (
                    {safePublicPreview.location})
                  </p>
                </div>
                <p className="text-[var(--sw-muted)] leading-relaxed">
                  {safePublicPreview.summary}
                </p>
                <div className="support-soft-panel p-3.5 grid grid-cols-2 gap-2">
                  <div>
                    <span className="text-[var(--sw-muted)]">Deadline:</span>{' '}
                    <strong className="font-mono">
                      {safePublicPreview.deadline}
                    </strong>{' '}
                    ({safePublicPreview.deadlineType})
                  </div>
                  <div>
                    <span className="text-[var(--sw-muted)]">Compensation:</span>{' '}
                    <strong>{safePublicPreview.compensation}</strong>
                  </div>
                  {safePublicPreview.applicationFee && (
                    <div>
                      <span className="text-[var(--sw-muted)]">Application fee:</span>{' '}
                      <strong>{safePublicPreview.applicationFee}</strong>
                    </div>
                  )}
                  {safePublicPreview.openingDate && (
                    <div>
                      <span className="text-[var(--sw-muted)]">Opens on:</span>{' '}
                      <strong>{safePublicPreview.openingDate}</strong>
                    </div>
                  )}
                  {safePublicPreview.assessmentDate && (
                    <div>
                      <span className="text-[var(--sw-muted)]">Assessment date:</span>{' '}
                      <strong>{safePublicPreview.assessmentDate}</strong>
                    </div>
                  )}
                  <div>
                    <span className="text-[var(--sw-muted)]">Batches:</span>{' '}
                    {safePublicPreview.eligibleBatches.join(', ')}
                  </div>
                  <div>
                    <span className="text-[var(--sw-muted)]">Source:</span>{' '}
                    {safePublicPreview.sourceName}
                  </div>
                </div>
                {safePublicPreview.selectionProcess && (
                  <div className="space-y-1">
                    <div className="font-semibold text-[var(--sw-ink)]">
                      Selection process
                    </div>
                    <p className="text-[var(--sw-muted)]">
                      {safePublicPreview.selectionProcess}
                    </p>
                  </div>
                )}
                {safePublicPreview.applicationInstructions && (
                  <div className="space-y-1">
                    <div className="font-semibold text-[var(--sw-ink)]">
                      Application instructions
                    </div>
                    <p className="text-[var(--sw-muted)]">
                      {safePublicPreview.applicationInstructions}
                    </p>
                  </div>
                )}
                {safePublicPreview.importantDates && (
                  <div className="space-y-1">
                    <div className="font-semibold text-[var(--sw-ink)]">
                      Important dates
                    </div>
                    <p className="text-[var(--sw-muted)]">
                      {safePublicPreview.importantDates}
                    </p>
                  </div>
                )}
                {safePublicPreview.requiredDocuments &&
                  safePublicPreview.requiredDocuments.length > 0 && (
                    <div className="space-y-1">
                      <div className="font-semibold text-[var(--sw-ink)]">
                        Required documents
                      </div>
                      <p className="text-[var(--sw-muted)]">
                        {safePublicPreview.requiredDocuments.join(' · ')}
                      </p>
                    </div>
                  )}
                <p className="text-[11px] text-[var(--sw-muted)]">
                  Private supporting evidence and internal reviewer notes are excluded from
                  this student-facing preview.
                </p>
                <div className="flex justify-end gap-2">
                  {safePublicPreview.officialUrl &&
                    isSafePublicHttpUrl(safePublicPreview.officialUrl) && (
                      <a
                        href={safePublicPreview.officialUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--sw-action)] text-white font-semibold"
                      >
                        <span>Test Official Link</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setPreviewOpportunity(null)}
                  >
                    Close Preview
                  </Button>
                </div>
              </div>
            );
          })()}
      </AccessibleModal>

      {/* Role Assignment Confirmation Modal */}
      <AccessibleModal
        isOpen={Boolean(pendingRoleModal)}
        onClose={() => setPendingRoleModal(null)}
        title="Confirm Administrative Role Assignment"
      >
        {pendingRoleModal && (
          <div className="space-y-4 text-xs text-[var(--sw-ink)]">
            <p className="text-[var(--sw-muted)]">
              You are about to update administrative privileges for{' '}
              <strong className="text-[var(--sw-ink)]">
                {pendingRoleModal.email}
              </strong>{' '}
              (UID: <span className="font-mono">{pendingRoleModal.uid}</span>)
              to{' '}
              <strong className="text-[var(--sw-accent)]">
                {ADMIN_ROLE_LABELS[pendingRoleModal.newRole]}
              </strong>
              . This action will be recorded in the immutable Audit Log.
            </p>
            <div className="flex justify-end gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setPendingRoleModal(null)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleConfirmRoleChange}
              >
                Confirm Role Change
              </Button>
            </div>
          </div>
        )}
      </AccessibleModal>
    </div>
  );
}
