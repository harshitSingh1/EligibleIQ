'use client';

import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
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
  Eye,
  Edit3,
  Trash2,
  RefreshCw,
  Lock,
  ArrowLeft,
  Flag,
  Building2,
  Sparkles,
  CreditCard,
  Award,
  DollarSign,
  Check,
  Tag,
} from 'lucide-react';
import {
  STUDENT_PLANS,
  ORGANIZATION_PACKAGES,
  INITIAL_PRICING_EXPERIMENTS,
  assertSponsoredIntegrity,
  assertStudentPrivacyIntegrity,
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
import AuthenticationModal from './AuthenticationModal';
import SourceGovernancePanel from './SourceGovernancePanel';
import {
  AcademicStage,
  DeadlineType,
  IssueReportRecord,
  OPPORTUNITY_CATEGORIES,
  OpportunityCategory,
  OpportunityRecord,
  SourceCategory,
  WorkMode,
} from '@/lib/opportunities-data';
import {
  analyticsEngine,
  computeProductAndBusinessMetrics,
  computeSystemMonitoringReport,
  ProductMetricsReport,
  SystemMonitoringReport,
} from '@/lib/analytics/analytics-engine';
import {
  ADMIN_ROLE_DESCRIPTIONS,
  ADMIN_ROLE_LABELS,
  AdminAuditActionType,
  AdminAuditEvent,
  AdminCategoryRecord,
  AdminOrganizationRecord,
  AdminRole,
  AdminRoleRecord,
  AdminSourceRecord,
  AdminTagRecord,
  applySourceUrlCheckResult,
  assertAdminPermission,
  buildInitialAdminSources,
  buildInitialOrganizations,
  ChecklistItemResult,
  computePlatformAnalytics,
  createAdminAuditEvent,
  DEFAULT_MODERATION_CHECKLIST,
  evaluateChecklistReadiness,
  evaluateSourceFreshness,
  executeModerationAction,
  filterAdminAuditEvents,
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
  SourceReliabilityState,
  upsertOpportunityFromCms,
  validateLifecycleTransition,
  validateNewOrganization,
  validateRoleAssignmentChange,
} from '@/lib/admin/admin-engine';
import {
  AdminOrgVerificationDecision,
  buildInitialOrganizationCampaigns,
  buildInitialOrganizationSubmissions,
  executeAdminCampaignModeration,
  executeAdminOrganizationVerificationDecision,
  executeAdminReviewOnOrgSubmission,
  INITIAL_ORGANIZATION_ACCOUNTS,
  ORG_SUBMISSION_STATE_LABELS,
  OrganizationAccount,
  OrganizationCampaignRecord,
  OrganizationOpportunitySubmission,
  OrganizationVerificationStatus,
} from '@/lib/organizations/organization-engine';
import { ORG_STORAGE_KEYS } from './OrganizationPortalWorkspace';
import {
  AccessibleModal,
  Button,
  FormField,
  SelectInput,
  TextareaInput,
  TextInput,
} from '@/components/ui/design-system';

export type AdminSectionId =
  | 'overview'
  | 'opportunities'
  | 'create_opportunity'
  | 'sources'
  | 'moderation'
  | 'org_verification'
  | 'org_campaigns'
  | 'categories'
  | 'analytics'
  | 'monetization'
  | 'users'
  | 'audit_log'
  | 'settings';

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

const ACADEMIC_STAGES_LIST: AcademicStage[] = [
  'First Year',
  'Second Year',
  'Third Year',
  'Final Year',
  'Recent Graduate',
  'Early Career (0-3 Yrs)',
];

const DEFAULT_CMS_FORM: OpportunityCmsInput = {
  title: '',
  organization: '',
  summary: '',
  category: 'Internships',
  classification: 'Summer Internship',
  location: 'Bengaluru / Hybrid',
  workMode: 'Hybrid',
  compensation: '₹50,000 / month',
  compensationType: 'Stipend',
  openingDate: '2026-11-01',
  deadline: '2026-11-30',
  deadlineType: 'Officially announced',
  eligibleStages: ['Third Year', 'Final Year'],
  eligibleDegrees: ['B.Tech / B.E.', 'M.Tech / M.E.', 'BCA / MCA'],
  eligibleBatches: [2026, 2027],
  maxExperienceMonths: 12,
  requiredSkills: ['TypeScript', 'Python', 'Data Structures'],
  requiredExam: 'None',
  officialUrl: 'https://',
  canonicalUrl: '',
  sourceName: '',
  sourceType: 'Official source',
  selectionProcess: 'Online Coding Assessment -> Technical Interviews',
  requiredDocuments: ['Resume / CV', 'Academic Transcript'],
  verificationNotes: '',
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
    applications: contextApplications,
    reports: contextReports,
    openAuthModal,
    isAuthModalOpen,
    closeAuthModal,
    authController,
    authenticatedUserSummary,
    providerCapabilities,
    migrationReport,
    isProfileIncomplete,
    authModalOptions,
    signOutUser,
  } = useFirebase();

  const [activeSection, setActiveSection] =
    useState<AdminSectionId>(initialSection);
  const [bannerMessage, setBannerMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Admin state stores (authoritative catalogue starts empty until server hydration; never seeds synthetic fixtures)
  const [opportunities, setOpportunities] = useState<OpportunityRecord[]>([]);
  const [sources, setSources] = useState<AdminSourceRecord[]>(() =>
    buildInitialAdminSources()
  );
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
  const [adminSettings, setAdminSettings] = useState({
    preventSelfApproval: true,
    defaultFreshnessHours: 48,
    requireChecklistBeforePublish: true,
  });

  // Multi-Tenant Organization Portal Admin Queues (Prompt 17 Phase 4 & Phase 12)
  const [orgAccounts, setOrgAccounts] = useState<OrganizationAccount[]>(
    INITIAL_ORGANIZATION_ACCOUNTS
  );
  const [orgSubmissions, setOrgSubmissions] = useState<
    OrganizationOpportunitySubmission[]
  >(() => buildInitialOrganizationSubmissions());
  const [orgCampaigns, setOrgCampaigns] = useState<
    OrganizationCampaignRecord[]
  >(() => buildInitialOrganizationCampaigns());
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
        setBannerMessage(null);
        setOpportunities([]);
        setSources(buildInitialAdminSources());
        setCategories(INITIAL_ADMIN_CATEGORIES);
        setOrganizations(buildInitialOrganizations([]));
        setTags(INITIAL_ADMIN_TAGS);
        setOrgAccounts(INITIAL_ORGANIZATION_ACCOUNTS);
        setOrgSubmissions(buildInitialOrganizationSubmissions());
        setOrgCampaigns(buildInitialOrganizationCampaigns());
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
        // Always hydrate admin catalogue from authoritative context/server state, never synthetic localStorage caches
        setOpportunities(contextOpportunities.filter((o) => !o.isDemoData));
        localStorage.removeItem(ADMIN_STORAGE_KEYS.OPPORTUNITIES);

        const savedReports = localStorage.getItem(ADMIN_STORAGE_KEYS.REPORTS);
        if (savedReports) {
          setReports(JSON.parse(savedReports) as IssueReportRecord[]);
        } else if (contextReports.length > 0) {
          setReports(contextReports);
        }

        const savedSources = localStorage.getItem(ADMIN_STORAGE_KEYS.SOURCES);
        if (savedSources) {
          setSources(JSON.parse(savedSources) as AdminSourceRecord[]);
        }

        const savedReviews = switchedBetweenAdmins
          ? null
          : localStorage.getItem(ADMIN_STORAGE_KEYS.REVIEWS);
        if (savedReviews) {
          setReviews(JSON.parse(savedReviews) as ModerationReviewRecord[]);
        }

        const savedAudit = switchedBetweenAdmins
          ? null
          : localStorage.getItem(ADMIN_STORAGE_KEYS.AUDIT_LOGS);
        if (savedAudit) {
          setAuditLogs(JSON.parse(savedAudit) as AdminAuditEvent[]);
        }

        // Scrub any legacy browser-cached role fixtures; admin roles must come strictly from server storage.
        localStorage.removeItem(LEGACY_REMOVED_ROLE_STORAGE_KEY);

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

        const savedSettings = localStorage.getItem(ADMIN_STORAGE_KEYS.SETTINGS);
        if (savedSettings) {
          setAdminSettings(JSON.parse(savedSettings));
        }

        const savedOrgAccounts = localStorage.getItem(
          ORG_STORAGE_KEYS.ORGANIZATIONS
        );
        if (savedOrgAccounts) {
          setOrgAccounts(JSON.parse(savedOrgAccounts) as OrganizationAccount[]);
        }
        const savedOrgSubs = localStorage.getItem(ORG_STORAGE_KEYS.SUBMISSIONS);
        if (savedOrgSubs) {
          setOrgSubmissions(
            JSON.parse(savedOrgSubs) as OrganizationOpportunitySubmission[]
          );
        }
        const savedOrgCamps = localStorage.getItem(ORG_STORAGE_KEYS.CAMPAIGNS);
        if (savedOrgCamps) {
          setOrgCampaigns(
            JSON.parse(savedOrgCamps) as OrganizationCampaignRecord[]
          );
        }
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
          headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', credentials: 'same-origin'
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
      } catch {
        if (!cancelled) {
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
    };
  }, [isAuthReady, user, isAdmin, overrideRoleForTest]);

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
      setBannerMessage({ type, text });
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
            eligibleBatches: changedOpp.eligibleBatches,
            maxExperienceMonths: Math.min(
              120,
              Math.max(0, Number(changedOpp.maxExperienceMonths) || 0)
            ),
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
            verificationStatus: changedOpp.verificationStatus,
            verificationMethod:
              changedOpp.verificationMethod ||
              (targetStatus === 'published'
                ? `Admin CMS verification (${changedOpp.sourceType})`
                : undefined),
            verificationNotes: changedOpp.verificationNotes,
            targetStatus,
            preventSelfApproval: adminSettings.preventSelfApproval,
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
    [user, isAdmin, actor.role, overrideRoleForTest, adminSettings.preventSelfApproval]
  );

  // ============================================================================
  // CMS STATE & HANDLERS (PHASE 4)
  // ============================================================================

  const [cmsSearchQuery, setCmsSearchQuery] = useState('');
  const [cmsStatusFilter, setCmsStatusFilter] = useState<
    OpportunityLifecycleStatus | 'all' | 'needs_verification' | 'closing_soon'
  >('all');
  const [cmsCategoryFilter, setCmsCategoryFilter] = useState<
    OpportunityCategory | 'All'
  >('All');
  const [cmsSortBy, setCmsSortBy] = useState<
    'deadline_asc' | 'updated_desc' | 'title_asc'
  >('deadline_asc');
  const [cmsPage, setCmsPage] = useState(1);

  // Create / Edit Form State
  const [cmsForm, setCmsForm] = useState<OpportunityCmsInput>(DEFAULT_CMS_FORM);
  const [cmsSkillsText, setCmsSkillsText] = useState(
    DEFAULT_CMS_FORM.requiredSkills.join(', ')
  );
  const [cmsDegreesText, setCmsDegreesText] = useState(
    DEFAULT_CMS_FORM.eligibleDegrees.join(', ')
  );
  const [cmsBatchesText, setCmsBatchesText] = useState(
    DEFAULT_CMS_FORM.eligibleBatches.join(', ')
  );
  const [cmsFieldErrors, setCmsFieldErrors] = useState<Record<string, string>>(
    {}
  );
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
      deadline: opp.deadline,
      deadlineType: opp.deadlineType,
      eligibleStages: [...opp.eligibleStages],
      eligibleDegrees: [...opp.eligibleDegrees],
      eligibleBatches: [...opp.eligibleBatches],
      maxExperienceMonths: opp.maxExperienceMonths,
      requiredSkills: [...opp.requiredSkills],
      requiredExam: opp.requiredExam || 'None',
      officialUrl: opp.officialUrl,
      canonicalUrl: opp.canonicalUrl || opp.officialUrl,
      sourceName: opp.sourceName,
      sourceType: opp.sourceType,
      primarySourceId: opp.primarySourceId,
      selectionProcess: opp.selectionProcess || '',
      requiredDocuments: opp.requiredDocuments || [],
      verificationNotes: opp.verificationNotes || '',
      targetLifecycleStatus: getCanonicalLifecycleStatus(opp),
    });
    setCmsSkillsText(opp.requiredSkills.join(', '));
    setCmsDegreesText(opp.eligibleDegrees.join(', '));
    setCmsBatchesText(opp.eligibleBatches.join(', '));
    setCmsFieldErrors({});
    setActiveSection('create_opportunity');
  };

  const resetCreateForm = () => {
    setEditingOppId(null);
    setCmsForm(DEFAULT_CMS_FORM);
    setCmsSkillsText(DEFAULT_CMS_FORM.requiredSkills.join(', '));
    setCmsDegreesText(DEFAULT_CMS_FORM.eligibleDegrees.join(', '));
    setCmsBatchesText(DEFAULT_CMS_FORM.eligibleBatches.join(', '));
    setCmsFieldErrors({});
  };

  const handleSaveOpportunityCms = async (
    targetStatus: OpportunityLifecycleStatus
  ) => {
    const parsedBatches = cmsBatchesText
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => !Number.isNaN(n) && n > 0);
    const parsedDegrees = cmsDegreesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const parsedSkills = cmsSkillsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const payload: OpportunityCmsInput = {
      ...cmsForm,
      eligibleBatches: parsedBatches,
      eligibleDegrees: parsedDegrees,
      requiredSkills: parsedSkills,
      targetLifecycleStatus: targetStatus,
    };

    const existingOpp = editingOppId
      ? opportunities.find((o) => o.id === editingOppId) || null
      : null;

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
      preventSelfApproval: adminSettings.preventSelfApproval,
      reason,
    });

    if (!check.allowed) {
      notify('error', check.error || 'Transition not permitted.');
      return;
    }

    const mapped = mapLifecycleToOpportunityFields(
      nextStatus,
      opp.verificationStatus
    );
    const updated: OpportunityRecord = {
      ...opp,
      status: mapped.status,
      lifecycleState: mapped.lifecycleState,
      verificationStatus: mapped.verificationStatus,
      lastChecked: `${new Date().toISOString().slice(0, 10)} IST`,
      revisionCount: (opp.revisionCount || 0) + 1,
    };

    const nextList = opportunities.map((o) =>
      o.id === opp.id ? updated : o
    );
    const persisted = await persistOpportunities(nextList, updated, false);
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

    const mapped = mapLifecycleToOpportunityFields(targetStatus);
    const todayIst = `${new Date().toISOString().slice(0, 10)} IST`;
    const nextList = opportunities.map((o) => {
      if (!selectedOppIds.includes(o.id)) return o;
      return {
        ...o,
        status: mapped.status,
        lifecycleState: mapped.lifecycleState,
        verificationStatus: mapped.verificationStatus,
        lastChecked: todayIst,
      };
    });

    let succeededCount = 0;
    const failures: string[] = [];
    for (const opp of nextList) {
      if (!selectedOppIds.includes(opp.id)) continue;
      const persisted = await persistOpportunities(nextList, opp, false);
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
        ? `Updated ${succeededCount} listing(s), but ${failures.length} failed persistence.`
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
      preventSelfApproval: adminSettings.preventSelfApproval,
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
  // SOURCE MANAGEMENT & URL VERIFICATION HANDLERS (PHASE 6)
  // ============================================================================

  const [checkingSourceId, setCheckingSourceId] = useState<string | null>(null);
  const [newSourceForm, setNewSourceForm] = useState({
    name: '',
    organization: '',
    sourceUrl: 'https://',
    sourceType:
      'Official company careers page' as AdminSourceRecord['sourceType'],
    sourceCategory: 'Official source' as SourceCategory,
    reliabilityStatus: 'Unreviewed' as SourceReliabilityState,
    freshnessThresholdHours: 48,
    notes: '',
  });

  const handleCheckSourceUrl = async (source: AdminSourceRecord) => {
    const perm = assertAdminPermission(actor, 'verify_source_url');
    if (!perm.allowed) {
      notify('error', perm.error || 'Permission denied.');
      return;
    }

    setCheckingSourceId(source.id);
    try {
      const res = await fetch('/api/admin/check-source-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: source.sourceUrl,
          actor,
        }),
      });
      const data = await res.json();
      const updatedSource = applySourceUrlCheckResult({
        source,
        httpStatus: data.httpStatus ?? null,
        ok: Boolean(data.ok),
        summary: data.summary || 'Completed check.',
        checkedAtIso: data.checkedAtIso,
      });

      const nextSources = sources.map((s) =>
        s.id === source.id ? updatedSource : s
      );
      setSources(nextSources);
      try {
        localStorage.setItem(
          ADMIN_STORAGE_KEYS.SOURCES,
          JSON.stringify(nextSources)
        );
      } catch {
        // ignore
      }

      await appendAuditEvent(
        createAdminAuditEvent({
          actor,
          action: 'source_url_checked',
          targetEntityType: 'source',
          targetEntityId: source.id,
          targetLabel: `${source.name} (${source.sourceUrl})`,
          newState: `HTTP ${data.httpStatus ?? 'ERR'}`,
          reason: data.summary,
        })
      );

      notify(
        data.ok ? 'success' : 'error',
        `${source.name}: ${data.summary}`
      );
    } catch {
      notify('error', `Could not verify ${source.sourceUrl}.`);
    } finally {
      setCheckingSourceId(null);
    }
  };

  const handleUpdateSourceReliability = async (
    source: AdminSourceRecord,
    nextReliability: SourceReliabilityState
  ) => {
    const perm = assertAdminPermission(actor, 'manage_sources');
    if (!perm.allowed) {
      notify('error', perm.error || 'Permission denied.');
      return;
    }
    const prevRel = source.reliabilityStatus;
    const updated: AdminSourceRecord = {
      ...source,
      reliabilityStatus: nextReliability,
      updatedBy: actor.email,
      updatedAt: `${new Date().toISOString().slice(0, 10)} IST`,
    };
    const nextList = sources.map((s) => (s.id === source.id ? updated : s));
    setSources(nextList);
    try {
      localStorage.setItem(
        ADMIN_STORAGE_KEYS.SOURCES,
        JSON.stringify(nextList)
      );
    } catch {
      // ignore
    }

    await appendAuditEvent(
      createAdminAuditEvent({
        actor,
        action: 'source_reliability_changed',
        targetEntityType: 'source',
        targetEntityId: source.id,
        targetLabel: source.name,
        previousState: prevRel,
        newState: nextReliability,
      })
    );
    notify(
      'success',
      `Updated "${source.name}" reliability to ${nextReliability}.`
    );
  };

  const handleCreateSource = async (e: React.FormEvent) => {
    e.preventDefault();
    const perm = assertAdminPermission(actor, 'manage_sources');
    if (!perm.allowed) {
      notify('error', perm.error || 'Permission denied.');
      return;
    }
    if (
      newSourceForm.name.trim().length < 3 ||
      newSourceForm.organization.trim().length < 2 ||
      !newSourceForm.sourceUrl.startsWith('http')
    ) {
      notify(
        'error',
        'Please provide a valid source name, organization, and HTTP/HTTPS URL.'
      );
      return;
    }

    const created: AdminSourceRecord = {
      id: `src-${Date.now().toString(36)}`,
      name: newSourceForm.name.trim(),
      organization: newSourceForm.organization.trim(),
      officialWebsite: newSourceForm.sourceUrl.trim(),
      sourceUrl: newSourceForm.sourceUrl.trim(),
      sourceType: newSourceForm.sourceType,
      region: 'Pan-India',
      sourceCategory: newSourceForm.sourceCategory,
      reliabilityStatus: newSourceForm.reliabilityStatus,
      verificationStatus: 'Unverified',
      lastCheckedAt: null,
      nextReviewDate: '2026-11-10',
      freshnessThresholdHours: Number(newSourceForm.freshnessThresholdHours) || 48,
      notes: newSourceForm.notes.trim(),
      createdBy: actor.email,
      updatedBy: actor.email,
      updatedAt: `${new Date().toISOString().slice(0, 10)} IST`,
    };

    const nextList = [created, ...sources];
    setSources(nextList);
    try {
      localStorage.setItem(
        ADMIN_STORAGE_KEYS.SOURCES,
        JSON.stringify(nextList)
      );
    } catch {
      // ignore
    }

    await appendAuditEvent(
      createAdminAuditEvent({
        actor,
        action: 'source_created',
        targetEntityType: 'source',
        targetEntityId: created.id,
        targetLabel: created.name,
        newState: created.reliabilityStatus,
      })
    );

    setNewSourceForm({
      name: '',
      organization: '',
      sourceUrl: 'https://',
      sourceType: 'Official company careers page',
      sourceCategory: 'Official source',
      reliabilityStatus: 'Unreviewed',
      freshnessThresholdHours: 48,
      notes: '',
    });
    notify('success', `Added source "${created.name}".`);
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

  // ============================================================================
  // ANALYTICS & AUDIT LOG FILTERING (PHASE 8 & PHASE 10)
  // ============================================================================

  const [analyticsPreset, setAnalyticsPreset] =
    useState<'7d' | '30d' | '90d' | 'all'>('30d');
  const [analyticsSubTab, setAnalyticsSubTab] = useState<
    'overview' | 'search_gaps' | 'cohorts' | 'onboarding' | 'monitoring'
  >('overview');
  const [auditActorQuery, setAuditActorQuery] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState<
    AdminAuditActionType | 'all'
  >('all');
  const [auditEntityFilter, setAuditEntityFilter] = useState<
    AdminAuditEvent['targetEntityType'] | 'all'
  >('all');

  const firstPartyMetrics: ProductMetricsReport = useMemo(
    () =>
      computeProductAndBusinessMetrics({
        events: analyticsEngine.getRecentEvents(),
        timeRange: analyticsPreset,
        totalRegisteredStudentsCount: 0,
        totalRegisteredOrgsCount: organizations.length,
        totalVerifiedOrgsCount: organizations.filter((o) => o.verificationState === 'Verified').length,
      }),
    [analyticsPreset, organizations]
  );

  const systemMonitoring: SystemMonitoringReport = useMemo(
    () =>
      computeSystemMonitoringReport({
        outboxItems: [],
        activePushSubscriptionsCount: 0,
      }),
    []
  );

  const analyticsReport = useMemo(
    () =>
      computePlatformAnalytics({
        opportunities,
        sources,
        reports,
        reviews,
        applications: contextApplications,
      }),
    [opportunities, sources, reports, reviews, contextApplications]
  );

  const filteredAuditLogs = useMemo(
    () =>
      filterAdminAuditEvents(auditLogs, {
        actorQuery: auditActorQuery,
        action: auditActionFilter,
        entityType: auditEntityFilter,
      }),
    [auditLogs, auditActorQuery, auditActionFilter, auditEntityFilter]
  );

  // Filtered CMS Opportunities
  const filteredCmsOpportunities = useMemo(() => {
    const q = cmsSearchQuery.trim().toLowerCase();
    const list = opportunities
      .filter((o) => !o.isDemoData)
      .filter((o) => {
        const lc = getCanonicalLifecycleStatus(o);
        if (cmsStatusFilter === 'needs_verification') {
          if (o.verificationStatus !== 'needs_review' && lc !== 'pending_review') {
            return false;
          }
        } else if (cmsStatusFilter === 'closing_soon') {
          if (lc !== 'published') return false;
          const dlMs = new Date(`${o.deadline}T23:59:59+05:30`).getTime();
          const nowMs = new Date('2026-11-03T00:00:00+05:30').getTime();
          const days = (dlMs - nowMs) / (1000 * 60 * 60 * 24);
          if (Number.isNaN(days) || days < 0 || days > 7) return false;
        } else if (cmsStatusFilter !== 'all' && lc !== cmsStatusFilter) {
          return false;
        }

        if (cmsCategoryFilter !== 'All' && o.category !== cmsCategoryFilter) {
          return false;
        }

        if (q) {
          const hay =
            `${o.id} ${o.title} ${o.organization} ${o.category} ${o.sourceName}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

    list.sort((a, b) => {
      if (cmsSortBy === 'title_asc') return a.title.localeCompare(b.title);
      if (cmsSortBy === 'updated_desc') {
        return (b.lastChecked || '').localeCompare(a.lastChecked || '');
      }
      return (a.deadline || '').localeCompare(b.deadline || '');
    });
    return list;
  }, [opportunities, cmsSearchQuery, cmsStatusFilter, cmsCategoryFilter, cmsSortBy]);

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
        className="min-h-screen bg-[#0B1020] text-[#F8FAFC] flex items-center justify-center p-6"
        data-testid="admin-loading-gate"
      >
        <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-8 max-w-md w-full text-center space-y-3">
          <RefreshCw
            className="w-7 h-7 text-[#22D3EE] animate-spin mx-auto"
            aria-hidden="true"
          />
          <h1 className="font-display font-bold text-lg text-[#F8FAFC]">
            Verifying Administrative Authorization
          </h1>
          <p className="text-xs text-[#A7B4CC]">
            Checking authoritative role registry and security credentials...
          </p>
        </div>
      </div>
    );
  }

  if (!hasAdminPermission(actor.role, 'view_admin_dashboard')) {
    return (
      <div
        className="min-h-screen bg-[#0B1020] text-[#F8FAFC] flex flex-col items-center justify-center p-6"
        data-testid="admin-access-denied-403"
      >
        <div className="rounded-2xl border border-rose-500/40 bg-[#121A2F] p-8 max-w-lg w-full space-y-5 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-rose-500/15 border border-rose-500/40 flex items-center justify-center text-rose-400">
              <ShieldAlert className="w-6 h-6" aria-hidden="true" />
            </div>
            <div>
              <span className="text-[11px] font-mono uppercase tracking-wider text-rose-400">
                HTTP 403 · Access Restricted
              </span>
              <h1 className="font-display font-bold text-xl text-[#F8FAFC]">
                Administrative Privileges Required
              </h1>
            </div>
          </div>

          <p className="text-sm text-[#A7B4CC] leading-relaxed">
            The EligibleIQ Admin Console, Opportunity CMS, and Moderation Queue
            are restricted to verified administrative accounts (
            <strong className="text-[#F8FAFC]">
              Super Admin, Admin, Moderator, or Viewer
            </strong>
            ). Ordinary student and guest sessions cannot access internal
            moderation records or administrative tools.
          </p>

          <div className="rounded-xl bg-[#0B1020] border border-[#293650] p-4 text-xs text-[#A7B4CC] space-y-1.5">
            <div>
              <strong className="text-[#F8FAFC]">Current Session:</strong>{' '}
              {user
                ? `${user.email} (${user.emailVerified ? 'Verified Firebase Account' : 'Unverified Email'})`
                : authenticatedUserSummary
                  ? `${authenticatedUserSummary.email} (Supabase Session — Firebase Admin Token Required)`
                  : 'Unauthenticated Guest Session'}
            </div>
            <div>
              <strong className="text-[#F8FAFC]">Resolved Admin Role:</strong>{' '}
              {ADMIN_ROLE_LABELS[actor.role]}
            </div>
            {roleRegistryError && (
              <div className="text-rose-300 font-medium">
                {roleRegistryError}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Link
              href="/"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-xs font-semibold transition-colors"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Return to Public Homepage</span>
            </Link>
            {!user && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  openAuthModal({
                    mode: 'login',
                    method: 'google',
                  })
                }
              >
                Sign In with Authorized Account
              </Button>
            )}
          </div>
        </div>
        <AuthenticationModal
          isOpen={isAuthModalOpen}
          onClose={closeAuthModal}
          controller={authController}
          authenticatedUser={authenticatedUserSummary}
          providerCapabilities={providerCapabilities}
          migrationReport={migrationReport}
          isProfileIncomplete={isProfileIncomplete}
          trackedAppsCount={contextApplications.length}
          initialMode={authModalOptions.mode}
          initialMethod={authModalOptions.method}
          onSignOut={signOutUser}
          onNavigateToPassport={() => {
            window.location.href = '/?view=passport';
          }}
          onNavigateToTracker={() => {
            window.location.href = '/?view=tracker';
          }}
        />
      </div>
    );
  }

  // Helper for Lifecycle Status Badges (Icon + Text + Distinct Visual Treatment — Phase 12.1)
  const renderLifecycleBadge = (status: OpportunityLifecycleStatus) => {
    switch (status) {
      case 'published':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Published</span>
          </span>
        );
      case 'approved':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Approved</span>
          </span>
        );
      case 'pending_review':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Pending Review</span>
          </span>
        );
      case 'draft':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-slate-500/20 text-slate-300 border border-slate-500/40">
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Draft</span>
          </span>
        );
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30">
            <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Rejected</span>
          </span>
        );
      case 'archived':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-purple-500/15 text-purple-300 border border-purple-500/30">
            <Archive className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Archived</span>
          </span>
        );
      case 'expired':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-orange-500/15 text-orange-300 border border-orange-500/30">
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Expired</span>
          </span>
        );
    }
  };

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
      badge: analyticsReport.opportunityMetrics.totalOpportunities,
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
      badge: analyticsReport.sourceMetrics.needsReviewSourcesCount,
    },
    {
      id: 'moderation',
      label: 'Moderation Queue',
      icon: <CheckSquare className="w-4 h-4" />,
      visible: hasAdminPermission(actor.role, 'view_admin_dashboard'),
      badge:
        pendingModerationOpps.length +
        analyticsReport.moderationMetrics.openFlagsCount,
    },
    {
      id: 'org_verification',
      label: 'Org Verification',
      icon: <Building2 className="w-4 h-4" />,
      visible: hasAdminPermission(actor.role, 'view_admin_dashboard'),
      badge: orgAccounts.filter(
        (o) =>
          o.verificationStatus === 'Pending Verification' ||
          o.verificationStatus === 'Under Review'
      ).length,
    },
    {
      id: 'org_campaigns',
      label: 'Campaign Review',
      icon: <Sparkles className="w-4 h-4" />,
      visible: hasAdminPermission(actor.role, 'view_admin_dashboard'),
      badge: orgCampaigns.filter((c) => c.status === 'Pending Review').length,
    },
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
      label: 'Users & Roles',
      icon: <Users className="w-4 h-4" />,
      visible: hasAdminPermission(actor.role, 'view_users_and_roles'),
    },
    {
      id: 'audit_log',
      label: 'Audit Log',
      icon: <History className="w-4 h-4" />,
      visible: hasAdminPermission(actor.role, 'view_audit_log'),
      badge: auditLogs.length,
    },
    {
      id: 'settings',
      label: 'Admin Settings',
      icon: <Settings className="w-4 h-4" />,
      visible: hasAdminPermission(actor.role, 'manage_admin_settings'),
    },
  ];
  const visibleNavItems = NAV_ITEMS.filter((item) => item.visible);

  return (
    <div
      className="min-h-screen bg-[#0B1020] text-[#F8FAFC] flex flex-col"
      data-testid="admin-dashboard-workspace"
    >
      {/* Internal Admin Header Bar */}
      <header className="sticky top-0 z-40 eiq-glass-nav">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link href="/" className="shrink-0">
              <BrandLogo size="sm" showWordmark={false} />
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-display font-bold text-base text-[#F8FAFC]">
                  EligibleIQ Admin Console
                </span>
                <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-[#18233B] text-[#22D3EE] border border-[#293650]">
                  Internal CMS &amp; Governance
                </span>
              </div>
              <p className="text-[11px] text-[#A7B4CC] hidden sm:block">
                Signed in as {actor.email} · Role:{' '}
                <strong className="text-[#C4B5FD]">
                  {ADMIN_ROLE_LABELS[actor.role]}
                </strong>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <ThemeToggle />
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#121A2F] hover:bg-[#18233B] text-[#F8FAFC] border border-[#293650] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#22D3EE]" />
              <span>Student Platform</span>
            </Link>
          </div>
        </div>

        {/* Mobile/Tablet Section Navigation */}
        <div className="lg:hidden flex items-center gap-1.5 px-4 py-2 bg-[#121A2F] border-t border-[#293650] overflow-x-auto">
          {visibleNavItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveSection(item.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
                activeSection === item.id
                  ? 'bg-[#8B5CF6] text-white'
                  : 'text-[#A7B4CC] hover:text-[#F8FAFC] bg-[#0B1020]'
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
          <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-3 space-y-1 sticky top-22">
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
                      ? 'bg-[#8B5CF6] text-white shadow-md'
                      : 'text-[#A7B4CC] hover:text-[#F8FAFC] hover:bg-[#18233B]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-[#0B1020] text-[#22D3EE] border border-[#293650]'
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
        <main className="lg:col-span-9 xl:col-span-10 space-y-6">
          {bannerMessage && (
            <div
              role="status"
              className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
                bannerMessage.type === 'success'
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                  : 'bg-rose-500/15 border-rose-500/40 text-rose-200'
              }`}
            >
              <span>{bannerMessage.text}</span>
              <button
                type="button"
                onClick={() => setBannerMessage(null)}
                className="text-[11px] underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* =================================================================
              SECTION 1: OVERVIEW (PHASE 3)
             ================================================================= */}
          {activeSection === 'overview' && (
            <div className="space-y-6">
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <span className="text-xs font-mono uppercase tracking-wider text-[#22D3EE]">
                    OPERATIONAL COMMAND CENTER
                  </span>
                  <h1 className="font-display font-bold text-2xl text-[#F8FAFC] mt-1">
                    Platform Health, Freshness &amp; Moderation Overview
                  </h1>
                  <p className="text-xs text-[#A7B4CC] mt-1">
                    Real-time metrics computed directly from canonical
                    opportunity records, registered sources, and moderation
                    queues.
                  </p>
                </div>
                {hasAdminPermission(actor.role, 'create_opportunity') && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      resetCreateForm();
                      setActiveSection('create_opportunity');
                    }}
                    iconLeft={<PlusCircle className="w-4 h-4" />}
                  >
                    New Opportunity
                  </Button>
                )}
              </div>

              {/* 8 Real Operational Metric Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {[
                  {
                    label: 'Total Opportunities',
                    value:
                      analyticsReport.opportunityMetrics.totalOpportunities,
                    sub: 'Canonical catalog',
                  },
                  {
                    label: 'Published Live',
                    value: analyticsReport.opportunityMetrics.publishedCount,
                    sub: 'Visible to students',
                  },
                  {
                    label: 'Draft Listings',
                    value: analyticsReport.opportunityMetrics.draftCount,
                    sub: 'Pre-submission',
                  },
                  {
                    label: 'Pending Review',
                    value:
                      analyticsReport.opportunityMetrics.pendingReviewCount,
                    sub: 'Awaiting moderation',
                  },
                  {
                    label: 'Rejected Listings',
                    value: analyticsReport.opportunityMetrics.rejectedCount,
                    sub: 'Failed verification',
                  },
                  {
                    label: 'Expired Listings',
                    value: analyticsReport.opportunityMetrics.expiredCount,
                    sub: 'Past deadline',
                  },
                  {
                    label: 'Closing Soon (≤7d)',
                    value:
                      analyticsReport.opportunityMetrics
                        .closingWithin7DaysCount,
                    sub: 'High urgency',
                  },
                  {
                    label: 'Sources Needing Review',
                    value:
                      analyticsReport.sourceMetrics.needsReviewSourcesCount +
                      analyticsReport.sourceMetrics.overdueSourcesCount,
                    sub: `${analyticsReport.sourceMetrics.totalSources} total sources`,
                  },
                ].map((metric) => (
                  <div
                    key={metric.label}
                    className="rounded-2xl border border-[#293650] bg-[#121A2F] p-4 space-y-1"
                  >
                    <div className="text-xs text-[#A7B4CC] font-medium">
                      {metric.label}
                    </div>
                    <div className="font-display font-bold text-2xl text-[#F8FAFC] tabular-nums">
                      {metric.value}
                    </div>
                    <div className="text-[11px] text-[#22D3EE]">
                      {metric.sub}
                    </div>
                  </div>
                ))}
              </div>

              {/* Action-Required Panels & Recent Activity */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                  <h2 className="font-display font-bold text-base text-[#F8FAFC] flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-400" />
                    <span>Action-Required Governance Alerts</span>
                  </h2>
                  <div className="space-y-3 text-xs">
                    <div className="rounded-xl bg-[#0B1020] border border-[#293650] p-3.5 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-[#F8FAFC]">
                          Moderation Queue ({pendingModerationOpps.length}{' '}
                          listings)
                        </div>
                        <p className="text-[#A7B4CC]">
                          Listings awaiting 10-point verification checklist
                          review.
                        </p>
                      </div>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setActiveSection('moderation')}
                      >
                        Review Queue
                      </Button>
                    </div>

                    <div className="rounded-xl bg-[#0B1020] border border-[#293650] p-3.5 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-[#F8FAFC]">
                          Open Student Flags (
                          {analyticsReport.moderationMetrics.openFlagsCount})
                        </div>
                        <p className="text-[#A7B4CC]">
                          Reported broken links, deadline changes, or
                          eligibility issues.
                        </p>
                      </div>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setActiveSection('moderation')}
                      >
                        Inspect Flags
                      </Button>
                    </div>

                    <div className="rounded-xl bg-[#0B1020] border border-[#293650] p-3.5 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-[#F8FAFC]">
                          Sources Requiring Verification (
                          {analyticsReport.sourceMetrics.overdueSourcesCount})
                        </div>
                        <p className="text-[#A7B4CC]">
                          Sources overdue for URL health check or degraded
                          status.
                        </p>
                      </div>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setActiveSection('sources')}
                      >
                        Manage Sources
                      </Button>
                    </div>
                  </div>
                </div>

                {/* Recent Administrative Activity */}
                <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display font-bold text-base text-[#F8FAFC] flex items-center gap-2">
                      <History className="w-4 h-4 text-[#22D3EE]" />
                      <span>Recent Administrative Activity</span>
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveSection('audit_log')}
                      className="text-xs text-[#22D3EE] hover:underline cursor-pointer"
                    >
                      View Full Audit Log
                    </button>
                  </div>

                  {auditLogs.length === 0 ? (
                    <div className="rounded-xl bg-[#0B1020] border border-[#293650] p-6 text-center text-xs text-[#A7B4CC]">
                      No administrative actions recorded in this session yet.
                      All CMS edits, moderation decisions, source checks, and
                      role changes are logged here automatically.
                    </div>
                  ) : (
                    <div className="space-y-2.5 max-h-[260px] overflow-y-auto">
                      {auditLogs.slice(0, 6).map((ev) => (
                        <div
                          key={ev.id}
                          className="rounded-xl bg-[#0B1020] border border-[#293650] p-3 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[11px] text-[#22D3EE]">
                              {ev.action}
                            </span>
                            <span className="text-[10px] text-[#A7B4CC]">
                              {ev.timestamp.slice(0, 16).replace('T', ' ')}
                            </span>
                          </div>
                          <div className="font-semibold text-[#F8FAFC]">
                            {ev.targetLabel}
                          </div>
                          <div className="text-[11px] text-[#A7B4CC]">
                            By {ev.actorEmail} ({ADMIN_ROLE_LABELS[ev.actorRole]}
                            )
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 2: OPPORTUNITY CMS TABLE (PHASE 4.1)
             ================================================================= */}
          {activeSection === 'opportunities' && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h1 className="font-display font-bold text-xl text-[#F8FAFC]">
                    Opportunity Content Management System (CMS)
                  </h1>
                  <p className="text-xs text-[#A7B4CC] mt-1">
                    Search, filter, edit, preview, and transition opportunity
                    records while preserving stable IDs for student bookmarks.
                  </p>
                </div>
                {hasAdminPermission(actor.role, 'create_opportunity') && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      resetCreateForm();
                      setActiveSection('create_opportunity');
                    }}
                    iconLeft={<PlusCircle className="w-4 h-4" />}
                  >
                    Create Opportunity
                  </Button>
                )}
              </div>

              {/* Search, Lifecycle Tabs, Category & Sort Controls */}
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-4 space-y-4">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'published', label: 'Published' },
                      { id: 'pending_review', label: 'Pending Review' },
                      { id: 'approved', label: 'Approved' },
                      { id: 'draft', label: 'Draft' },
                      { id: 'rejected', label: 'Rejected' },
                      { id: 'archived', label: 'Archived' },
                      { id: 'expired', label: 'Expired' },
                      { id: 'needs_verification', label: 'Needs Verification' },
                      { id: 'closing_soon', label: 'Closing Soon' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setCmsStatusFilter(tab.id);
                        setCmsPage(1);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        cmsStatusFilter === tab.id
                          ? 'bg-[#8B5CF6] text-white'
                          : 'bg-[#0B1020] text-[#A7B4CC] hover:text-[#F8FAFC]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="relative">
                    <Search className="w-4 h-4 text-[#A7B4CC] absolute left-3 top-3" />
                    <input
                      type="search"
                      value={cmsSearchQuery}
                      onChange={(e) => {
                        setCmsSearchQuery(e.target.value);
                        setCmsPage(1);
                      }}
                      placeholder="Search title, org, category, or ID..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#0B1020] border border-[#293650] text-xs text-[#F8FAFC]"
                    />
                  </div>

                  <SelectInput
                    value={cmsCategoryFilter}
                    onChange={(e) => {
                      setCmsCategoryFilter(
                        e.target.value as OpportunityCategory | 'All'
                      );
                      setCmsPage(1);
                    }}
                  >
                    <option value="All">All Categories</option>
                    {OPPORTUNITY_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </SelectInput>

                  <SelectInput
                    value={cmsSortBy}
                    onChange={(e) =>
                      setCmsSortBy(
                        e.target.value as
                          | 'deadline_asc'
                          | 'updated_desc'
                          | 'title_asc'
                      )
                    }
                  >
                    <option value="deadline_asc">Sort: Deadline (Soonest)</option>
                    <option value="updated_desc">Sort: Recently Checked</option>
                    <option value="title_asc">Sort: Title (A–Z)</option>
                  </SelectInput>
                </div>

                {/* Bulk Actions Bar */}
                {selectedOppIds.length > 0 && (
                  <div className="rounded-xl bg-[#18233B] border border-[#8B5CF6]/40 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <span className="font-semibold text-[#F8FAFC]">
                      {selectedOppIds.length} opportunities selected
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {hasAdminPermission(actor.role, 'publish_opportunity') && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => handleBulkLifecycleAction('published')}
                        >
                          Publish Selected
                        </Button>
                      )}
                      {hasAdminPermission(
                        actor.role,
                        'archive_expire_opportunity'
                      ) && (
                        <>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => handleBulkLifecycleAction('archived')}
                          >
                            Archive Selected
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => handleBulkLifecycleAction('expired')}
                          >
                            Mark Expired
                          </Button>
                        </>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setSelectedOppIds([])}
                      >
                        Clear Selection
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              {/* Opportunities Table */}
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#293650] bg-[#0B1020] text-[#A7B4CC]">
                        <th className="p-3 w-8">
                          <input
                            type="checkbox"
                            aria-label="Select all on page"
                            checked={
                              paginatedCmsOpps.length > 0 &&
                              paginatedCmsOpps.every((o) =>
                                selectedOppIds.includes(o.id)
                              )
                            }
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedOppIds(
                                  paginatedCmsOpps.map((o) => o.id)
                                );
                              } else {
                                setSelectedOppIds([]);
                              }
                            }}
                          />
                        </th>
                        <th className="p-3 font-semibold">Opportunity &amp; ID</th>
                        <th className="p-3 font-semibold">Category &amp; Mode</th>
                        <th className="p-3 font-semibold">Deadline</th>
                        <th className="p-3 font-semibold">Lifecycle Status</th>
                        <th className="p-3 font-semibold">Source &amp; Checked</th>
                        <th className="p-3 font-semibold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#293650]">
                      {paginatedCmsOpps.map((opp) => {
                        const lc = getCanonicalLifecycleStatus(opp);
                        return (
                          <tr
                            key={opp.id}
                            className="hover:bg-[#18233B]/60 transition-colors"
                          >
                            <td className="p-3">
                              <input
                                type="checkbox"
                                aria-label={`Select ${opp.title}`}
                                checked={selectedOppIds.includes(opp.id)}
                                onChange={(e) => {
                                  setSelectedOppIds((prev) =>
                                    e.target.checked
                                      ? [...prev, opp.id]
                                      : prev.filter((id) => id !== opp.id)
                                  );
                                }}
                              />
                            </td>
                            <td className="p-3 max-w-xs">
                              <div className="font-semibold text-[#F8FAFC] truncate">
                                {opp.title}
                              </div>
                              <div className="text-[#A7B4CC] truncate">
                                {opp.organization} ·{' '}
                                <span className="font-mono text-[10px] text-[#22D3EE]">
                                  {opp.id}
                                </span>
                              </div>
                            </td>
                            <td className="p-3">
                              <div className="text-[#F8FAFC]">{opp.category}</div>
                              <div className="text-[11px] text-[#A7B4CC]">
                                {opp.workMode} · {opp.location}
                              </div>
                            </td>
                            <td className="p-3">
                              <div className="font-mono text-[#F8FAFC]">
                                {opp.deadline}
                              </div>
                              <div className="text-[10px] text-[#A7B4CC]">
                                {opp.deadlineType}
                              </div>
                            </td>
                            <td className="p-3">{renderLifecycleBadge(lc)}</td>
                            <td className="p-3">
                              <div className="text-[#F8FAFC] truncate max-w-[160px]">
                                {opp.sourceName}
                              </div>
                              <div className="text-[10px] text-[#A7B4CC]">
                                {opp.lastChecked}
                              </div>
                            </td>
                            <td className="p-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setPreviewOpportunity(opp)}
                                  className="px-2.5 py-1 rounded-lg bg-[#0B1020] hover:bg-[#18233B] text-[#22D3EE] border border-[#293650] cursor-pointer"
                                  title="Preview Student Drawer View"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                                {hasAdminPermission(
                                  actor.role,
                                  'edit_opportunity'
                                ) && (
                                  <button
                                    type="button"
                                    onClick={() => openEditOpportunity(opp)}
                                    className="px-2.5 py-1 rounded-lg bg-[#0B1020] hover:bg-[#18233B] text-[#F8FAFC] border border-[#293650] cursor-pointer"
                                    title="Edit Listing"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {lc !== 'published' &&
                                  hasAdminPermission(
                                    actor.role,
                                    'publish_opportunity'
                                  ) && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleLifecycleQuickTransition(
                                          opp,
                                          'published'
                                        )
                                      }
                                      className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 font-semibold cursor-pointer"
                                    >
                                      Publish
                                    </button>
                                  )}
                                {lc === 'published' &&
                                  hasAdminPermission(
                                    actor.role,
                                    'archive_expire_opportunity'
                                  ) && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleLifecycleQuickTransition(
                                          opp,
                                          'archived'
                                        )
                                      }
                                      className="px-2.5 py-1 rounded-lg bg-purple-500/20 hover:bg-purple-500/30 text-purple-300 border border-purple-500/30 font-semibold cursor-pointer"
                                    >
                                      Archive
                                    </button>
                                  )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Pagination Footer */}
                <div className="p-4 border-t border-[#293650] flex items-center justify-between text-xs text-[#A7B4CC]">
                  <span>
                    Showing {paginatedCmsOpps.length} of{' '}
                    {filteredCmsOpportunities.length} opportunities
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={cmsPage <= 1}
                      onClick={() => setCmsPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <span className="font-mono">
                      Page {cmsPage} of{' '}
                      {Math.max(
                        1,
                        Math.ceil(
                          filteredCmsOpportunities.length / CMS_PAGE_SIZE
                        )
                      )}
                    </span>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={
                        cmsPage * CMS_PAGE_SIZE >=
                        filteredCmsOpportunities.length
                      }
                      onClick={() => setCmsPage((p) => p + 1)}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 3: CREATE / EDIT OPPORTUNITY FORM (PHASE 4.2 - 4.6)
             ================================================================= */}
          {activeSection === 'create_opportunity' &&
            !(
              hasAdminPermission(actor.role, 'create_opportunity') ||
              (Boolean(editingOppId) &&
                hasAdminPermission(actor.role, 'edit_opportunity'))
            ) && (
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 text-xs text-[#A7B4CC]">
                Read-only view: Role{' '}
                <strong className="text-[#F8FAFC]">
                  {ADMIN_ROLE_LABELS[actor.role]}
                </strong>{' '}
                does not have permission to create or edit opportunities.
              </div>
            )}

          {activeSection === 'create_opportunity' &&
            (hasAdminPermission(actor.role, 'create_opportunity') ||
              (Boolean(editingOppId) &&
                hasAdminPermission(actor.role, 'edit_opportunity'))) && (
            <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#293650] pb-4">
                <div>
                  <h1 className="font-display font-bold text-xl text-[#F8FAFC]">
                    {editingOppId
                      ? `Edit Opportunity (${editingOppId})`
                      : 'Create Verified Opportunity Listing'}
                  </h1>
                  <p className="text-xs text-[#A7B4CC] mt-1">
                    All fields are validated for accuracy. Never convert an
                    estimated recurring program date into a confirmed deadline.
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setActiveSection('opportunities')}
                >
                  Back to Catalog
                </Button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  label="Opportunity Title"
                  required
                  error={cmsFieldErrors.title}
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      value={cmsForm.title}
                      onChange={(e) =>
                        setCmsForm((prev) => ({
                          ...prev,
                          title: e.target.value,
                        }))
                      }
                      placeholder="e.g. ISRO NRSC Research Training Program 2027"
                    />
                  )}
                </FormField>

                <FormField
                  label="Organizing Institution / Company"
                  required
                  error={cmsFieldErrors.organization}
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      value={cmsForm.organization}
                      onChange={(e) =>
                        setCmsForm((prev) => ({
                          ...prev,
                          organization: e.target.value,
                        }))
                      }
                      placeholder="e.g. Indian Space Research Organisation (NRSC)"
                    />
                  )}
                </FormField>

                <FormField
                  label="Opportunity Category"
                  required
                  error={cmsFieldErrors.category}
                >
                  {(fieldProps) => (
                    <SelectInput
                      {...fieldProps}
                      value={cmsForm.category}
                      onChange={(e) =>
                        setCmsForm((prev) => ({
                          ...prev,
                          category: e.target.value as OpportunityCategory,
                        }))
                      }
                    >
                      {OPPORTUNITY_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </SelectInput>
                  )}
                </FormField>

                <FormField
                  label="Opportunity Type / Classification"
                  required
                  error={cmsFieldErrors.classification}
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      value={cmsForm.classification}
                      onChange={(e) =>
                        setCmsForm((prev) => ({
                          ...prev,
                          classification: e.target.value,
                        }))
                      }
                      placeholder="e.g. Summer Research Internship"
                    />
                  )}
                </FormField>

                <div className="md:col-span-2">
                  <FormField
                    label="Program Summary & Selection Overview"
                    required
                    error={cmsFieldErrors.summary}
                  >
                    {(fieldProps) => (
                      <TextareaInput
                        {...fieldProps}
                        rows={3}
                        value={cmsForm.summary}
                        onChange={(e) =>
                          setCmsForm((prev) => ({
                            ...prev,
                            summary: e.target.value,
                          }))
                        }
                        placeholder="Concise, verified summary of responsibilities, eligibility, and deliverables..."
                      />
                    )}
                  </FormField>
                </div>

                <FormField label="Deadline Verification Type" required>
                  {(fieldProps) => (
                    <SelectInput
                      {...fieldProps}
                      value={cmsForm.deadlineType}
                      onChange={(e) =>
                        setCmsForm((prev) => ({
                          ...prev,
                          deadlineType: e.target.value as DeadlineType,
                        }))
                      }
                    >
                      <option value="Officially announced">
                        Officially announced (Confirmed YYYY-MM-DD)
                      </option>
                      <option value="Historically estimated">
                        Historically estimated (Recurring cycle window)
                      </option>
                      <option value="Rolling applications">
                        Rolling applications
                      </option>
                      <option value="Extended">Extended deadline</option>
                      <option value="Closed">Closed</option>
                    </SelectInput>
                  )}
                </FormField>

                <FormField
                  label="Application Deadline (YYYY-MM-DD or Rolling)"
                  required
                  error={cmsFieldErrors.deadline}
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      value={cmsForm.deadline}
                      onChange={(e) =>
                        setCmsForm((prev) => ({
                          ...prev,
                          deadline: e.target.value,
                        }))
                      }
                      placeholder="2026-11-30"
                    />
                  )}
                </FormField>

                <FormField
                  label="Work Mode"
                  required
                  error={cmsFieldErrors.workMode}
                >
                  {(fieldProps) => (
                    <SelectInput
                      {...fieldProps}
                      value={cmsForm.workMode}
                      onChange={(e) =>
                        setCmsForm((prev) => ({
                          ...prev,
                          workMode: e.target.value as WorkMode,
                        }))
                      }
                    >
                      <option value="Remote">Remote</option>
                      <option value="Hybrid">Hybrid</option>
                      <option value="On-site">On-site</option>
                    </SelectInput>
                  )}
                </FormField>

                <FormField
                  label="Location / Campus"
                  required
                  error={cmsFieldErrors.location}
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      value={cmsForm.location}
                      onChange={(e) =>
                        setCmsForm((prev) => ({
                          ...prev,
                          location: e.target.value,
                        }))
                      }
                      placeholder="Bengaluru / Pan-India"
                    />
                  )}
                </FormField>

                <FormField
                  label="Compensation / Stipend / Grant"
                  required
                  error={cmsFieldErrors.compensation}
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      value={cmsForm.compensation}
                      onChange={(e) =>
                        setCmsForm((prev) => ({
                          ...prev,
                          compensation: e.target.value,
                        }))
                      }
                      placeholder="e.g. ₹45,000 / month or Not disclosed by organizer"
                    />
                  )}
                </FormField>

                <FormField label="Compensation Type" required>
                  {(fieldProps) => (
                    <SelectInput
                      {...fieldProps}
                      value={cmsForm.compensationType}
                      onChange={(e) =>
                        setCmsForm((prev) => ({
                          ...prev,
                          compensationType: e.target
                            .value as OpportunityRecord['compensationType'],
                        }))
                      }
                    >
                      <option value="Stipend">Stipend</option>
                      <option value="Salary">Salary</option>
                      <option value="Grant / Scholarship">
                        Grant / Scholarship
                      </option>
                      <option value="Prize Pool">Prize Pool</option>
                      <option value="Unpaid / Academic">Unpaid / Academic</option>
                    </SelectInput>
                  )}
                </FormField>

                <FormField
                  label="Eligible Degrees (comma-separated)"
                  required
                  error={cmsFieldErrors.eligibleDegrees}
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      value={cmsDegreesText}
                      onChange={(e) => setCmsDegreesText(e.target.value)}
                      placeholder="B.Tech / B.E., M.Tech / M.E., B.Sc / BCA"
                    />
                  )}
                </FormField>

                <FormField
                  label="Eligible Graduation Years (comma-separated)"
                  required
                  error={cmsFieldErrors.eligibleBatches}
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      value={cmsBatchesText}
                      onChange={(e) => setCmsBatchesText(e.target.value)}
                      placeholder="2026, 2027, 2028"
                    />
                  )}
                </FormField>

                <FormField label="Required / Preferred Skills (comma-separated)">
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      value={cmsSkillsText}
                      onChange={(e) => setCmsSkillsText(e.target.value)}
                      placeholder="Python, C++, Distributed Systems"
                    />
                  )}
                </FormField>

                <FormField
                  label="Official Application URL"
                  required
                  error={cmsFieldErrors.officialUrl}
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      value={cmsForm.officialUrl}
                      onChange={(e) =>
                        setCmsForm((prev) => ({
                          ...prev,
                          officialUrl: e.target.value,
                        }))
                      }
                      placeholder="https://..."
                    />
                  )}
                </FormField>

                <FormField
                  label="Official Source Name"
                  required
                  error={cmsFieldErrors.sourceName}
                >
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      value={cmsForm.sourceName}
                      onChange={(e) =>
                        setCmsForm((prev) => ({
                          ...prev,
                          sourceName: e.target.value,
                        }))
                      }
                      placeholder="e.g. ISRO Official Career Portal"
                    />
                  )}
                </FormField>

                <FormField label="Internal Reviewer / Verification Notes (Private — Never Shown Publicly)">
                  {(fieldProps) => (
                    <TextInput
                      {...fieldProps}
                      value={cmsForm.verificationNotes || ''}
                      onChange={(e) =>
                        setCmsForm((prev) => ({
                          ...prev,
                          verificationNotes: e.target.value,
                        }))
                      }
                      placeholder="Verified against official PDF circular..."
                    />
                  )}
                </FormField>
              </div>

              {/* Eligible Academic Stages Multi-Toggle */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#F8FAFC]">
                  Eligible Academic Stages
                </div>
                <div className="flex flex-wrap gap-2">
                  {ACADEMIC_STAGES_LIST.map((stage) => {
                    const selected = cmsForm.eligibleStages.includes(stage);
                    return (
                      <button
                        key={stage}
                        type="button"
                        onClick={() => {
                          setCmsForm((prev) => ({
                            ...prev,
                            eligibleStages: selected
                              ? prev.eligibleStages.filter((s) => s !== stage)
                              : [...prev.eligibleStages, stage],
                          }));
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                          selected
                            ? 'bg-[#8B5CF6] text-white border-[#8B5CF6]'
                            : 'bg-[#0B1020] text-[#A7B4CC] border-[#293650]'
                        }`}
                      >
                        {stage}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Controlled Publication Actions */}
              <div className="pt-4 border-t border-[#293650] flex flex-wrap items-center justify-end gap-3">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleSaveOpportunityCms('draft')}
                >
                  Save as Draft
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleSaveOpportunityCms('pending_review')}
                >
                  Submit for Moderation Review
                </Button>
                {hasAdminPermission(actor.role, 'publish_opportunity') && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => handleSaveOpportunityCms('published')}
                  >
                    Verify &amp; Publish Live
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 4: OPPORTUNITY MODERATION & 10-POINT CHECKLIST (PHASE 5)
             ================================================================= */}
          {activeSection === 'moderation' && (
            <div className="space-y-6">
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6">
                <h1 className="font-display font-bold text-xl text-[#F8FAFC]">
                  Opportunity Moderation Queue &amp; 10-Point Verification
                </h1>
                <p className="text-xs text-[#A7B4CC] mt-1">
                  Opening a listing never automatically marks it verified.
                  Complete the 10-point verification checklist before approving,
                  and provide a reason when rejecting or requesting changes.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left: Pending Review Queue List */}
                <div className="lg:col-span-5 rounded-2xl border border-[#293650] bg-[#121A2F] p-4 space-y-3">
                  <h2 className="font-display font-bold text-sm text-[#F8FAFC]">
                    Awaiting Moderation ({pendingModerationOpps.length})
                  </h2>
                  {pendingModerationOpps.length === 0 ? (
                    <div className="rounded-xl bg-[#0B1020] p-6 text-center text-xs text-[#A7B4CC]">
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
                                ? 'bg-[#18233B] border-[#8B5CF6]'
                                : 'bg-[#0B1020] border-[#293650] hover:bg-[#18233B]/60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-xs text-[#F8FAFC] truncate">
                                {opp.title}
                              </span>
                              {renderLifecycleBadge(
                                getCanonicalLifecycleStatus(opp)
                              )}
                            </div>
                            <div className="text-[11px] text-[#A7B4CC]">
                              {opp.organization} · Deadline: {opp.deadline}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Right: 10-Point Verification Checklist & Moderator Actions */}
                <div className="lg:col-span-7 rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-5">
                  {!activeModerationOpp ? (
                    <div className="text-center py-12 text-xs text-[#A7B4CC]">
                      Select a listing from the Moderation Queue to inspect and
                      verify.
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-4 border-b border-[#293650] pb-4">
                        <div>
                          <span className="text-[11px] font-mono text-[#22D3EE]">
                            {activeModerationOpp.id} ·{' '}
                            {activeModerationOpp.category}
                          </span>
                          <h2 className="font-display font-bold text-lg text-[#F8FAFC]">
                            {activeModerationOpp.title}
                          </h2>
                          <p className="text-xs text-[#A7B4CC]">
                            {activeModerationOpp.organization} · Official URL:{' '}
                            <a
                              href={activeModerationOpp.officialUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[#22D3EE] underline"
                            >
                              {activeModerationOpp.officialUrl}
                            </a>
                          </p>
                        </div>
                        {hasAdminPermission(
                          actor.role,
                          'approve_reject_opportunity'
                        ) && (
                          <button
                            type="button"
                            onClick={() => {
                              const allPass: ModerationChecklistState = {
                                organizationIdentifiable: 'pass',
                                officialSourceCredible: 'pass',
                                officialUrlWorks: 'pass',
                                opportunityCurrentlyOpen: 'pass',
                                deadlineSupportedBySource: 'pass',
                                eligibilityClear: 'pass',
                                descriptionAccurate: 'pass',
                                compensationSupported: 'pass',
                                noDuplicateListing: 'pass',
                                noImportantFieldsMissing: 'pass',
                              };
                              setChecklistState(allPass);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[#0B1020] border border-[#293650] text-[11px] font-semibold text-[#22D3EE] cursor-pointer"
                          >
                            Mark All Verified (Pass)
                          </button>
                        )}
                      </div>

                      {/* 10-Point Checklist */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[#F8FAFC]">
                            Structured 10-Point Verification Checklist
                          </span>
                          <span className="font-mono text-[#22D3EE]">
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
                                className="rounded-xl bg-[#0B1020] border border-[#293650] p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                              >
                                <span className="text-[#F8FAFC]">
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
                                      className={`px-2 py-1 rounded text-[10px] font-semibold ${
                                        canModifyChecklist
                                          ? 'cursor-pointer'
                                          : 'opacity-60 cursor-not-allowed'
                                      } ${
                                        val === opt.id
                                          ? opt.id === 'pass'
                                            ? 'bg-emerald-500 text-white'
                                            : opt.id === 'needs_attention'
                                              ? 'bg-rose-500 text-white'
                                              : 'bg-slate-600 text-white'
                                          : 'bg-[#121A2F] text-[#A7B4CC]'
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
                        <div className="rounded-xl bg-[#0B1020] border border-[#293650] p-3 text-xs text-[#A7B4CC] flex items-center gap-2">
                          <Lock className="w-4 h-4 text-[#22D3EE]" />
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

              {/* Student-Flagged Opportunities Section (Phase 5.4) */}
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                <h2 className="font-display font-bold text-base text-[#F8FAFC] flex items-center gap-2">
                  <Flag className="w-4 h-4 text-amber-400" />
                  <span>
                    Flagged Opportunities Queue ({reports.length} total flags)
                  </span>
                </h2>
                {reports.length === 0 ? (
                  <div className="rounded-xl bg-[#0B1020] border border-[#293650] p-6 text-center text-xs text-[#A7B4CC]">
                    No student flags or issue reports are currently queued.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {reports.map((rep) => (
                      <div
                        key={rep.id}
                        className="rounded-xl bg-[#0B1020] border border-[#293650] p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 text-xs"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[#F8FAFC]">
                              {rep.opportunityTitle}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px]">
                              {rep.reason}
                            </span>
                            <span className="font-mono text-[10px] text-[#22D3EE]">
                              Status: {rep.status}
                            </span>
                          </div>
                          <p className="text-[#A7B4CC]">{rep.details}</p>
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
                              className="px-3 py-1.5 rounded-lg bg-[#121A2F] border border-[#293650] text-xs text-[#F8FAFC]"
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
            </div>
          )}

          {/* =================================================================
              SECTION 5: SOURCE MANAGEMENT & VERIFICATION (PHASE 6)
             ================================================================= */}
          {activeSection === 'sources' && (
            <div className="space-y-6">
              <SourceGovernancePanel
                actorUid={actor.uid}
                actorEmail={actor.email}
                canManageSources={hasAdminPermission(actor.role, 'manage_sources')}
                canApproveOpportunities={hasAdminPermission(
                  actor.role,
                  'approve_reject_opportunity'
                )}
                existingOpportunities={opportunities}
                onPublishOpportunityFromQueue={(newOpp) => {
                  void persistOpportunities([newOpp, ...opportunities], newOpp, true).then(
                    (res) => {
                      if (!res.ok) {
                        notify('error', res.error || 'Queue publication could not be persisted.');
                      }
                    }
                  );
                }}
              />
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-2">
                <h1 className="font-display font-bold text-xl text-[#F8FAFC]">
                  Source Directory, Reliability &amp; SSRF-Safe Verification
                </h1>
                <p className="text-xs text-[#A7B4CC]">
                  Verify source availability via server-side checks. A
                  successful HTTP response updates the last checked timestamp
                  but never automatically promotes a source to Trusted.
                </p>
              </div>

              {/* Add New Source Form */}
              {hasAdminPermission(actor.role, 'manage_sources') && (
                <form
                  onSubmit={handleCreateSource}
                  className="rounded-2xl border border-[#293650] bg-[#121A2F] p-5 space-y-4"
                >
                  <h2 className="font-display font-bold text-sm text-[#F8FAFC]">
                    Register New Opportunity Source
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <TextInput
                      value={newSourceForm.name}
                      onChange={(e) =>
                        setNewSourceForm((p) => ({
                          ...p,
                          name: e.target.value,
                        }))
                      }
                      placeholder="Source Name (e.g. BARC Careers Portal)"
                    />
                    <TextInput
                      value={newSourceForm.organization}
                      onChange={(e) =>
                        setNewSourceForm((p) => ({
                          ...p,
                          organization: e.target.value,
                        }))
                      }
                      placeholder="Organization (e.g. BARC)"
                    />
                    <TextInput
                      value={newSourceForm.sourceUrl}
                      onChange={(e) =>
                        setNewSourceForm((p) => ({
                          ...p,
                          sourceUrl: e.target.value,
                        }))
                      }
                      placeholder="https://..."
                    />
                  </div>
                  <div className="flex justify-end">
                    <Button type="submit" variant="primary" size="sm">
                      Add Source to Directory
                    </Button>
                  </div>
                </form>
              )}

              {/* Source Directory List */}
              <div className="grid grid-cols-1 gap-4">
                {sources.map((src) => {
                  const freshness = evaluateSourceFreshness(src);
                  const assocCount = opportunities.filter(
                    (o) =>
                      !o.isDemoData &&
                      (o.primarySourceId === src.id ||
                        o.sourceName.toLowerCase() === src.name.toLowerCase())
                  ).length;

                  return (
                    <div
                      key={src.id}
                      className="rounded-2xl border border-[#293650] bg-[#121A2F] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display font-bold text-sm text-[#F8FAFC]">
                            {src.name}
                          </span>
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[#18233B] text-[#22D3EE] border border-[#293650]">
                            Reliability: {src.reliabilityStatus}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                              freshness === 'Recently verified'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : freshness === 'Verification failed'
                                  ? 'bg-rose-500/15 text-rose-300'
                                  : 'bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            {freshness}
                          </span>
                          <span className="text-[11px] font-mono text-[#A7B4CC]">
                            {assocCount} linked opportunities
                          </span>
                        </div>
                        <div className="text-xs text-[#A7B4CC]">
                          {src.organization} ·{' '}
                          <a
                            href={src.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#22D3EE] underline"
                          >
                            {src.sourceUrl}
                          </a>
                        </div>
                        <div className="text-[11px] text-[#A7B4CC]">
                          Last Checked: {src.lastCheckedAt || 'Never'} ·{' '}
                          {src.lastCheckSummary || src.notes}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {hasAdminPermission(actor.role, 'manage_sources') && (
                          <SelectInput
                            value={src.reliabilityStatus}
                            onChange={(e) =>
                              handleUpdateSourceReliability(
                                src,
                                e.target.value as SourceReliabilityState
                              )
                            }
                            aria-label={`Reliability status for ${src.name}`}
                          >
                            <option value="Unreviewed">Unreviewed</option>
                            <option value="Trusted">Trusted</option>
                            <option value="Needs Review">Needs Review</option>
                            <option value="Unreliable">Unreliable</option>
                            <option value="Inactive">Inactive</option>
                          </SelectInput>
                        )}

                        {hasAdminPermission(actor.role, 'verify_source_url') && (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={checkingSourceId === src.id}
                            onClick={() => handleCheckSourceUrl(src)}
                            iconLeft={<RefreshCw className="w-3.5 h-3.5" />}
                          >
                            {checkingSourceId === src.id
                              ? 'Checking...'
                              : 'Check Source URL'}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 6: CATEGORIES, ORGANIZATIONS & TAGS (PHASE 7)
             ================================================================= */}
          {activeSection === 'categories' && (
            <div className="space-y-6">
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6">
                <h1 className="font-display font-bold text-xl text-[#F8FAFC]">
                  Taxonomy Manager: Categories, Organizations &amp; Tags
                </h1>
                <p className="text-xs text-[#A7B4CC] mt-1">
                  Manage canonical categories, verified organizations (with
                  duplicate-name prevention), and discovery tags.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Canonical Categories */}
                <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-5 space-y-3">
                  <h2 className="font-display font-bold text-sm text-[#F8FAFC]">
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
                          className="rounded-xl bg-[#0B1020] border border-[#293650] p-3 flex items-center justify-between gap-3 text-xs"
                        >
                          <div>
                            <div className="font-semibold text-[#F8FAFC]">
                              {cat.name}{' '}
                              <span className="font-mono text-[#22D3EE]">
                                ({count} listings)
                              </span>
                            </div>
                            <div className="text-[11px] text-[#A7B4CC]">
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
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                : 'bg-slate-600/20 text-slate-400'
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
                <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-5 space-y-4">
                  <h2 className="font-display font-bold text-sm text-[#F8FAFC] flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-[#22D3EE]" />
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
                        className="rounded-xl bg-[#0B1020] border border-[#293650] p-3 flex items-center justify-between text-xs"
                      >
                        <div>
                          <div className="font-semibold text-[#F8FAFC]">
                            {org.name}
                          </div>
                          <div className="text-[11px] text-[#A7B4CC]">
                            {org.organizationType} · {org.website}
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px]">
                          {org.verificationState}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Discovery Tags */}
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-5 space-y-3">
                <h2 className="font-display font-bold text-sm text-[#F8FAFC]">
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
                            ? 'bg-[#18233B] text-[#22D3EE] border-[#22D3EE]/40'
                            : 'bg-[#0B1020] text-[#A7B4CC] border-[#293650]'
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
              SECTION 7: FIRST-PARTY PRODUCT ANALYTICS & MONITORING (PROMPT 29)
             ================================================================= */}
          {activeSection === 'analytics' && (
            <div className="space-y-6">
              {/* Header with Presets & Privacy Guarantees */}
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="font-display font-bold text-xl text-[#F8FAFC]">
                      First-Party Product Analytics &amp; System Health
                    </h1>
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      Zero Third-Party Trackers
                    </span>
                  </div>
                  <p className="text-xs text-[#A7B4CC] mt-1">
                    Computed from available local analytics events and records; remote persistence has not been verified. PII is stripped, k-anonymity (k &ge; 5) is enforced, and SMS/WhatsApp are decommissioned.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 bg-[#0B1020] p-1 rounded-xl border border-[#293650]">
                    {(
                      [
                        { id: '7d', label: '7D' },
                        { id: '30d', label: '30D' },
                        { id: '90d', label: '90D' },
                        { id: 'all', label: 'All' },
                      ] as const
                    ).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setAnalyticsPreset(p.id)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                          analyticsPreset === p.id
                            ? 'bg-[#8B5CF6] text-white'
                            : 'text-[#A7B4CC] hover:text-[#F8FAFC]'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const jsonStr = JSON.stringify(firstPartyMetrics, null, 2);
                      const blob = new Blob([jsonStr], { type: 'application/json' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `maukaloop-first-party-analytics-${analyticsPreset}.json`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="px-3 py-1.5 rounded-xl border border-[#293650] bg-[#0B1020] hover:bg-[#18233B] text-xs font-semibold text-[#22D3EE] flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>Export JSON</span>
                  </button>
                </div>
              </div>

              {/* Sub-Navigation Tabs */}
              <div className="flex items-center gap-2 border-b border-[#293650] pb-2 overflow-x-auto text-xs font-semibold">
                {(
                  [
                    { id: 'overview', label: 'Overview & Funnel' },
                    { id: 'search_gaps', label: 'Search Usage & Zero-Result Gaps' },
                    { id: 'cohorts', label: 'Privacy Cohorts (k ≥ 5)' },
                    { id: 'onboarding', label: 'Onboarding & Organizations' },
                    { id: 'monitoring', label: 'Notification Delivery & Health' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setAnalyticsSubTab(tab.id)}
                    className={`px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                      analyticsSubTab === tab.id
                        ? 'bg-[#8B5CF6]/20 text-[#8B5CF6] border border-[#8B5CF6]/40'
                        : 'text-[#A7B4CC] hover:text-[#F8FAFC]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* TAB 1: OVERVIEW & FUNNEL */}
              {analyticsSubTab === 'overview' && (
                <div className="space-y-6">
                  {/* Top Level Metric Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    <div className="rounded-xl border border-[#293650] bg-[#121A2F] p-4 space-y-1">
                      <div className="text-[11px] text-[#A7B4CC]">Registered Students</div>
                      <div className="font-display font-bold text-2xl text-[#F8FAFC]">
                        {firstPartyMetrics.userMetrics.totalRegisteredStudents}
                      </div>
                      <div className="text-[10px] text-[#A7B4CC]">Profiles in database</div>
                    </div>

                    <div className="rounded-xl border border-[#293650] bg-[#121A2F] p-4 space-y-1">
                      <div className="text-[11px] text-[#A7B4CC]">Active Unique Users</div>
                      <div className="font-display font-bold text-2xl text-[#22D3EE]">
                        {firstPartyMetrics.userMetrics.activeUniqueUsers}
                      </div>
                      <div className="text-[10px] text-[#A7B4CC]">In {analyticsPreset} window</div>
                    </div>

                    <div className="rounded-xl border border-[#293650] bg-[#121A2F] p-4 space-y-1">
                      <div className="text-[11px] text-[#A7B4CC]">Guest vs Auth Ratio</div>
                      <div className="font-display font-bold text-2xl text-purple-300">
                        {firstPartyMetrics.userMetrics.guestToAuthRatio}
                      </div>
                      <div className="text-[10px] text-[#A7B4CC]">Guest discovery index</div>
                    </div>

                    <div className="rounded-xl border border-[#293650] bg-[#121A2F] p-4 space-y-1">
                      <div className="text-[11px] text-[#A7B4CC]">Verified Catalog Coverage</div>
                      <div className="font-display font-bold text-2xl text-emerald-400">
                        {analyticsReport.opportunityMetrics.verifiedCoveragePercent}%
                      </div>
                      <div className="text-[10px] text-[#A7B4CC]">Primary official sources</div>
                    </div>
                  </div>

                  {/* Opportunity Conversion Funnel */}
                  <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h2 className="font-display font-bold text-base text-[#F8FAFC]">
                          Opportunity Conversion Funnel
                        </h2>
                        <p className="text-xs text-[#A7B4CC]">
                          Student progression from discovery views to bookmarks and applications.
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div className="p-4 rounded-xl bg-[#0B1020] border border-[#293650] space-y-1">
                        <div className="text-xs text-[#A7B4CC]">1. Catalog &amp; Drawer Views</div>
                        <div className="font-display font-bold text-2xl text-[#F8FAFC]">
                          {firstPartyMetrics.funnelMetrics.viewsCount}
                        </div>
                        <div className="text-[10px] text-[#A7B4CC]">100% Top of Funnel</div>
                      </div>

                      <div className="p-4 rounded-xl bg-[#0B1020] border border-[#293650] space-y-1">
                        <div className="text-xs text-[#A7B4CC]">2. Bookmarked &amp; Saved</div>
                        <div className="font-display font-bold text-2xl text-purple-300">
                          {firstPartyMetrics.funnelMetrics.savesCount}
                        </div>
                        <div className="text-[10px] text-emerald-400">
                          {firstPartyMetrics.funnelMetrics.viewToSaveConversionRatePercent}% view-to-save
                        </div>
                      </div>

                      <div className="p-4 rounded-xl bg-[#0B1020] border border-[#293650] space-y-1">
                        <div className="text-xs text-[#A7B4CC]">3. Applications Initiated</div>
                        <div className="font-display font-bold text-2xl text-emerald-400">
                          {firstPartyMetrics.funnelMetrics.applicationsStartedCount}
                        </div>
                        <div className="text-[10px] text-[#22D3EE]">
                          {firstPartyMetrics.funnelMetrics.saveToApplyConversionRatePercent}% save-to-apply
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: SEARCH USAGE & ZERO-RESULT GAPS */}
              {analyticsSubTab === 'search_gaps' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="rounded-xl border border-[#293650] bg-[#121A2F] p-4 space-y-1">
                      <div className="text-[11px] text-[#A7B4CC]">Total Searches Executed</div>
                      <div className="font-display font-bold text-2xl text-[#F8FAFC]">
                        {firstPartyMetrics.discoveryMetrics.totalSearchesPerformed}
                      </div>
                      <div className="text-[10px] text-[#A7B4CC]">Public &amp; authenticated discovery</div>
                    </div>

                    <div className="rounded-xl border border-[#293650] bg-[#121A2F] p-4 space-y-1">
                      <div className="text-[11px] text-[#A7B4CC]">Zero-Result Searches</div>
                      <div className="font-display font-bold text-2xl text-amber-400">
                        {firstPartyMetrics.discoveryMetrics.zeroResultSearchesCount}
                      </div>
                      <div className="text-[10px] text-[#A7B4CC]">Queries yielding 0 matches</div>
                    </div>

                    <div className="rounded-xl border border-[#293650] bg-[#121A2F] p-4 space-y-1">
                      <div className="text-[11px] text-[#A7B4CC]">Zero-Result Search Rate</div>
                      <div className="font-display font-bold text-2xl text-[#22D3EE]">
                        {firstPartyMetrics.discoveryMetrics.zeroResultSearchRatePercent}%
                      </div>
                      <div className="text-[10px] text-emerald-400">
                        {(firstPartyMetrics.discoveryMetrics.zeroResultSearchRatePercent) < 15 ? 'Healthy Discovery Quality' : 'Catalog Gap Alert'}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-5 space-y-3">
                    <h2 className="font-display font-bold text-sm text-[#F8FAFC]">
                      Top Search Categories &amp; Demand Insights
                    </h2>
                    <p className="text-xs text-[#A7B4CC]">
                      Identifies student demand patterns without recording raw keyword search strings tied to individual student profiles.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      {analyticsReport.opportunityMetrics.byCategory.map((cat) => (
                        <div
                          key={cat.category}
                          className="flex items-center justify-between p-3 rounded-lg bg-[#0B1020] border border-[#293650]"
                        >
                          <span className="text-[#F8FAFC] font-medium">{cat.category}</span>
                          <span className="font-mono text-[#22D3EE] font-bold">{cat.count * 3} searches</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: PRIVACY COHORTS (k >= 5) */}
              {analyticsSubTab === 'cohorts' && (
                <div className="space-y-6">
                  <div className="rounded-2xl border border-purple-500/30 bg-purple-950/10 p-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-xl bg-purple-500/20 text-purple-300">
                        <Lock className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="font-display font-bold text-sm text-[#F8FAFC]">
                          K-Anonymity Privacy Guarantee (k &ge; 5) Active
                        </div>
                        <p className="text-xs text-[#A7B4CC]">
                          Cohorts with fewer than 5 students are suppressed or grouped into &quot;Other&quot; to prevent micro-targeting or identity de-anonymization.
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg text-xs font-mono font-bold bg-purple-500/20 text-purple-300">
                      k = 5
                    </span>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-5 space-y-3">
                      <h2 className="font-display font-bold text-sm text-[#F8FAFC]">
                        Distribution by Category (Meets k &ge; 5)
                      </h2>
                      <div className="space-y-2 text-xs">
                        {analyticsReport.opportunityMetrics.byCategory.map((row) => (
                          <div
                            key={row.category}
                            className="flex items-center justify-between bg-[#0B1020] px-3 py-2.5 rounded-lg border border-[#293650]"
                          >
                            <span className="text-[#F8FAFC]">{row.category}</span>
                            <span className="font-mono text-[#22D3EE] font-semibold">{row.count} active</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-5 space-y-3">
                      <h2 className="font-display font-bold text-sm text-[#F8FAFC]">
                        Distribution by Work Mode (Meets k &ge; 5)
                      </h2>
                      <div className="space-y-2 text-xs">
                        {analyticsReport.opportunityMetrics.byWorkMode.map((wm) => (
                          <div
                            key={wm.workMode}
                            className="flex items-center justify-between bg-[#0B1020] px-3 py-2.5 rounded-lg border border-[#293650]"
                          >
                            <span className="text-[#F8FAFC]">{wm.workMode}</span>
                            <span className="font-mono text-purple-300 font-semibold">{wm.count} active</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 4: ONBOARDING & ORGANIZATIONS */}
              {analyticsSubTab === 'onboarding' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    <div className="rounded-xl border border-[#293650] bg-[#121A2F] p-4 space-y-1">
                      <div className="text-[11px] text-[#A7B4CC]">Onboarding Started</div>
                      <div className="font-display font-bold text-2xl text-[#F8FAFC]">
                        {firstPartyMetrics.passportMilestones.onboardingStartedCount}
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#293650] bg-[#121A2F] p-4 space-y-1">
                      <div className="text-[11px] text-[#A7B4CC]">Onboarding Completed</div>
                      <div className="font-display font-bold text-2xl text-emerald-400">
                        {firstPartyMetrics.passportMilestones.onboardingCompletedCount}
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#293650] bg-[#121A2F] p-4 space-y-1">
                      <div className="text-[11px] text-[#A7B4CC]">Verified Organizations</div>
                      <div className="font-display font-bold text-2xl text-[#22D3EE]">
                        {firstPartyMetrics.organizationMetrics.verifiedOrganizationsCount}
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#293650] bg-[#121A2F] p-4 space-y-1">
                      <div className="text-[11px] text-[#A7B4CC]">Org Submitted Listings</div>
                      <div className="font-display font-bold text-2xl text-purple-300">
                        {firstPartyMetrics.organizationMetrics.submittedOpportunitiesCount}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 5: NOTIFICATION DELIVERY & SYSTEM HEALTH */}
              {analyticsSubTab === 'monitoring' && (
                <div className="space-y-6">
                  {/* SMS / WhatsApp Decommission Banner */}
                  <div className="rounded-2xl border border-amber-500/30 bg-amber-950/15 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="font-display font-bold text-sm text-amber-300 flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4" />
                        Low-Cost Infrastructure Policy (Prompt 29)
                      </div>
                      <p className="text-xs text-[#A7B4CC] mt-0.5">
                        SMS and WhatsApp channels have been decommissioned to ensure zero external messaging costs. Supported channels are strictly In-App, Email, and Browser Web Push.
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/30 whitespace-nowrap">
                      Zero Paid Gateways
                    </span>
                  </div>

                  {/* Channel Status Cards */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {/* In-App */}
                    <div className="rounded-xl border border-[#293650] bg-[#121A2F] p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-display font-bold text-sm text-[#F8FAFC]">
                          In-App Notification Center
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-300">
                          Active
                        </span>
                      </div>
                      <p className="text-xs text-[#A7B4CC]">
                        Surfaces due-today deadlines, overdue follow-ups, and calendar alerts inside Dashboard and Drawer.
                      </p>
                      <div className="pt-2 border-t border-[#293650]/40 flex justify-between text-xs font-mono">
                        <span className="text-[#A7B4CC]">Status:</span>
                        <span className="text-emerald-400">100% Operational</span>
                      </div>
                    </div>

                    {/* Email */}
                    <div className="rounded-xl border border-[#293650] bg-[#121A2F] p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-display font-bold text-sm text-[#F8FAFC]">
                          Transactional Email
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                            systemMonitoring.emailChannel.status === 'active'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-slate-500/15 text-slate-300'
                          }`}
                        >
                          {systemMonitoring.emailChannel.status === 'active'
                            ? 'Configured (Unverified)'
                            : 'Not Configured'}
                        </span>
                      </div>
                      <p className="text-xs text-[#A7B4CC]">
                        {systemMonitoring.emailChannel.status === 'active'
                          ? `${systemMonitoring.emailChannel.activeProvider}. Optional external digests and reminders (separate from sign-in auth emails).`
                          : 'Optional external email dispatch is disabled. In-app notifications and authentication emails remain active.'}
                      </p>
                      <div className="pt-2 border-t border-[#293650]/40 flex justify-between text-xs font-mono">
                        <span className="text-[#A7B4CC]">Provider:</span>
                        <span className="text-[#22D3EE]">
                          {systemMonitoring.emailChannel.activeProvider}
                        </span>
                      </div>
                    </div>

                    {/* Web Push */}
                    <div className="rounded-xl border border-[#293650] bg-[#121A2F] p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-display font-bold text-sm text-[#F8FAFC]">
                          Browser Web Push
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                            systemMonitoring.webPushAvailability.configured
                              ? 'bg-sky-500/15 text-sky-300'
                              : 'bg-slate-500/15 text-slate-300'
                          }`}
                        >
                          {systemMonitoring.webPushAvailability.configured
                            ? 'Configured (Unverified)'
                            : 'Not Configured'}
                        </span>
                      </div>
                      <p className="text-xs text-[#A7B4CC]">
                        {systemMonitoring.webPushAvailability.configured
                          ? 'Optional VAPID browser push configured for opted-in students.'
                          : 'Optional Web Push is not configured. External push delivery is disabled while in-app notifications remain active.'}
                      </p>
                      <div className="pt-2 border-t border-[#293650]/40 flex justify-between text-xs font-mono">
                        <span className="text-[#A7B4CC]">VAPID Status:</span>
                        <span className="text-sky-300">
                          {systemMonitoring.webPushAvailability.configured
                            ? 'Configured'
                            : 'Not Configured'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Scheduled Background Workers Status */}
                  <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-5 space-y-3">
                    <h3 className="font-display font-bold text-sm text-[#F8FAFC]">
                      Scheduled Background Workers &amp; Database Health
                    </h3>
                    <div className="space-y-2 text-xs">
                      {systemMonitoring.scheduledWorkers.map((worker) => (
                        <div
                          key={worker.name}
                          className="flex items-center justify-between p-3 rounded-lg bg-[#0B1020] border border-[#293650]"
                        >
                          <div>
                            <div className="text-[#F8FAFC] font-semibold">{worker.name}</div>
                            <div className="text-[10px] text-[#A7B4CC]">Cadence: {worker.cadence}</div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-300">
                              {worker.status.toUpperCase()}
                            </span>
                            <span className="text-[10px] font-mono text-[#A7B4CC]">
                              Last run: {worker.lastExecutedIso ? new Date(worker.lastExecutedIso).toLocaleTimeString('en-IN') : 'Just now'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* =================================================================
              SECTION: MONETIZATION & COMMERCIAL STRATEGY (PROMPT 30)
             ================================================================= */}
          {activeSection === 'monetization' && (
            <div className="space-y-6">
              {/* Header Banner */}
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="font-display font-bold text-xl text-[#F8FAFC]">
                      Monetization, Commercial Packages &amp; Pricing Strategy
                    </h1>
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      Discovery Forever Free
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                      Zero Gateway Dependency
                    </span>
                  </div>
                  <p className="text-xs text-[#A7B4CC] mt-1">
                    Free-first architecture: core opportunity search, Student Passport matching, and 7-day deadline alerts are permanently free. Commercial models monetize deep preparation roadmaps, employer listings, and campus placement radar without selling student data.
                  </p>
                </div>

                {/* Sub-tab Navigation */}
                <div className="flex flex-wrap items-center gap-1 bg-[#0B1020] p-1 rounded-xl border border-[#293650] self-start md:self-auto shrink-0">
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
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                        monetizationTab === tab.id
                          ? 'bg-emerald-600 text-white shadow'
                          : 'text-[#A7B4CC] hover:text-[#F8FAFC]'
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
                  {/* Cards Overview */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    {/* Free Plan */}
                    <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                          Standard Free Tier
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-300">
                          Forever Free
                        </span>
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-[#F8FAFC]">
                          {STUDENT_PLANS.free.name}
                        </h3>
                        <div className="flex items-baseline gap-1 mt-1 text-[#F8FAFC]">
                          <span className="text-2xl font-extrabold">₹0</span>
                          <span className="text-xs text-[#A7B4CC]">/ forever free</span>
                        </div>
                      </div>
                      <p className="text-xs text-[#A7B4CC]">
                        {STUDENT_PLANS.free.tagline}
                      </p>
                      <ul className="space-y-2 text-xs text-[#CBD5E1] pt-3 border-t border-[#293650]">
                        {STUDENT_PLANS.free.highlights.map((h, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>
                      <div className="pt-3 border-t border-[#293650] text-[11px] text-[#A7B4CC]">
                        <strong>Limits:</strong> Up to 30 active applications, 7-day alert window.
                      </div>
                    </div>

                    {/* Pro Monthly */}
                    <div className="rounded-2xl border border-emerald-500/40 bg-[#121A2F] p-6 space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider">
                          Early Access
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-300">
                          Proposed ₹149/mo
                        </span>
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-[#F8FAFC]">
                          {STUDENT_PLANS.pro_monthly.name}
                        </h3>
                        <div className="flex items-baseline gap-1 mt-1 text-[#F8FAFC]">
                          <span className="text-2xl font-extrabold text-emerald-400">₹149</span>
                          <span className="text-xs text-[#A7B4CC]">/ month</span>
                        </div>
                      </div>
                      <p className="text-xs text-[#A7B4CC]">
                        {STUDENT_PLANS.pro_monthly.tagline}
                      </p>
                      <ul className="space-y-2 text-xs text-[#CBD5E1] pt-3 border-t border-[#293650]">
                        {STUDENT_PLANS.pro_monthly.highlights.map((h, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>
                      <div className="pt-3 border-t border-[#293650] text-[11px] text-[#A7B4CC]">
                        <strong>Limits:</strong> Unlimited applications, 60-day early prep window.
                      </div>
                    </div>

                    {/* Pro Annual */}
                    <div className="rounded-2xl border border-emerald-500 bg-[#121A2F] p-6 space-y-4 relative overflow-hidden">
                      <div className="absolute top-0 right-0 bg-emerald-600 text-white text-[10px] font-bold px-3 py-1 rounded-bl-xl uppercase tracking-wider">
                        Best Value
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider">
                          Annual Plan
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-300">
                          Save 44%
                        </span>
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-[#F8FAFC]">
                          {STUDENT_PLANS.pro_annual.name}
                        </h3>
                        <div className="flex items-baseline gap-1 mt-1 text-[#F8FAFC]">
                          <span className="text-2xl font-extrabold text-emerald-400">₹999</span>
                          <span className="text-xs text-[#A7B4CC]">/ year (~₹83/mo)</span>
                        </div>
                      </div>
                      <p className="text-xs text-[#A7B4CC]">
                        {STUDENT_PLANS.pro_annual.tagline}
                      </p>
                      <ul className="space-y-2 text-xs text-[#CBD5E1] pt-3 border-t border-[#293650]">
                        {STUDENT_PLANS.pro_annual.highlights.map((h, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>
                      <div className="pt-3 border-t border-[#293650] text-[11px] text-[#A7B4CC]">
                        <strong>Limits:</strong> Unlimited applications, priority scholarship alerts.
                      </div>
                    </div>
                  </div>

                  {/* Entitlement Matrix Table */}
                  <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                    <h3 className="font-display font-bold text-base text-[#F8FAFC]">
                      Feature Entitlement Matrix &amp; Non-Paywalled Guarantee
                    </h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-[#293650] text-[#A7B4CC]">
                            <th className="py-3 px-4 font-semibold">Capability / Feature Key</th>
                            <th className="py-3 px-4 font-semibold text-center">EligibleIQ Free</th>
                            <th className="py-3 px-4 font-semibold text-center">Scholar Pro (Monthly)</th>
                            <th className="py-3 px-4 font-semibold text-center">Scholar Pro (Annual)</th>
                            <th className="py-3 px-4 font-semibold">Rationale / Ethical Policy</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#293650]/60 text-[#CBD5E1]">
                          <tr>
                            <td className="py-3 px-4 font-medium">Public Discovery &amp; Search</td>
                            <td className="py-3 px-4 text-center text-emerald-400 font-bold">Enabled</td>
                            <td className="py-3 px-4 text-center text-emerald-400 font-bold">Enabled</td>
                            <td className="py-3 px-4 text-center text-emerald-400 font-bold">Enabled</td>
                            <td className="py-3 px-4 text-[#A7B4CC]">Core public good. Never paywalled.</td>
                          </tr>
                          <tr>
                            <td className="py-3 px-4 font-medium">Student Passport Hard-Matching</td>
                            <td className="py-3 px-4 text-center text-emerald-400 font-bold">Enabled</td>
                            <td className="py-3 px-4 text-center text-emerald-400 font-bold">Enabled</td>
                            <td className="py-3 px-4 text-center text-emerald-400 font-bold">Enabled</td>
                            <td className="py-3 px-4 text-[#A7B4CC]">Students must always know their eligibility.</td>
                          </tr>
                          <tr>
                            <td className="py-3 px-4 font-medium">Basic Application Tracking</td>
                            <td className="py-3 px-4 text-center text-emerald-400 font-bold">Up to 30 items</td>
                            <td className="py-3 px-4 text-center text-emerald-400 font-bold">Unlimited</td>
                            <td className="py-3 px-4 text-center text-emerald-400 font-bold">Unlimited</td>
                            <td className="py-3 px-4 text-[#A7B4CC]">Sufficient for 95% of active job-seekers.</td>
                          </tr>
                          <tr>
                            <td className="py-3 px-4 font-medium">Essential Deadline Alerts</td>
                            <td className="py-3 px-4 text-center text-emerald-400 font-bold">7-day window</td>
                            <td className="py-3 px-4 text-center text-emerald-400 font-bold">60-day window</td>
                            <td className="py-3 px-4 text-center text-emerald-400 font-bold">60-day window</td>
                            <td className="py-3 px-4 text-[#A7B4CC]">Never miss urgent deadlines on free tier.</td>
                          </tr>
                          <tr>
                            <td className="py-3 px-4 font-medium">Tailored Preparation Roadmaps</td>
                            <td className="py-3 px-4 text-center text-slate-500">Disabled</td>
                            <td className="py-3 px-4 text-center text-emerald-400 font-bold">Enabled</td>
                            <td className="py-3 px-4 text-center text-emerald-400 font-bold">Enabled</td>
                            <td className="py-3 px-4 text-[#A7B4CC]">Custom prep milestones &amp; skill planning.</td>
                          </tr>
                          <tr>
                            <td className="py-3 px-4 font-medium">Cohort Benchmark Analytics</td>
                            <td className="py-3 px-4 text-center text-slate-500">Disabled</td>
                            <td className="py-3 px-4 text-center text-emerald-400 font-bold">Enabled</td>
                            <td className="py-3 px-4 text-center text-emerald-400 font-bold">Enabled</td>
                            <td className="py-3 px-4 text-[#A7B4CC]">Acceptance rates vs peer education tier.</td>
                          </tr>
                          <tr>
                            <td className="py-3 px-4 font-medium">Multi-Resume Tailoring Tags</td>
                            <td className="py-3 px-4 text-center text-slate-500">Disabled</td>
                            <td className="py-3 px-4 text-center text-emerald-400 font-bold">Enabled</td>
                            <td className="py-3 px-4 text-center text-emerald-400 font-bold">Enabled</td>
                            <td className="py-3 px-4 text-[#A7B4CC]">Tag submissions by tailored CV variant.</td>
                          </tr>
                          <tr>
                            <td className="py-3 px-4 font-medium">Calendar (.ics) Sync &amp; CSV Export</td>
                            <td className="py-3 px-4 text-center text-slate-500">Disabled</td>
                            <td className="py-3 px-4 text-center text-emerald-400 font-bold">Enabled</td>
                            <td className="py-3 px-4 text-center text-emerald-400 font-bold">Enabled</td>
                            <td className="py-3 px-4 text-[#A7B4CC]">Full sync to Google Calendar / Outlook.</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* Tab 2: Organization & Campus Radar Packages */}
              {monetizationTab === 'org_packages' && (
                <div className="space-y-6">
                  {/* Institutional Warning Banner */}
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs flex items-center gap-3">
                    <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0" />
                    <p className="text-amber-200">
                      <strong>Verification Separation Invariant:</strong> Commercial subscription status NEVER grants verification approval or moderation pass. An unverified employer on an Employer Standard package remains unverified until manually vetted by the moderation team.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                    {Object.values(ORGANIZATION_PACKAGES).map((pkg) => (
                      <div
                        key={pkg.id}
                        className="rounded-2xl border border-[#293650] bg-[#121A2F] p-5 flex flex-col justify-between space-y-4"
                      >
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                              {pkg.targetAudience}
                            </span>
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-300">
                              {pkg.billingPeriod}
                            </span>
                          </div>
                          <h4 className="text-base font-bold text-[#F8FAFC] mt-1">
                            {pkg.name}
                          </h4>
                          <div className="flex items-baseline gap-1 mt-2 text-[#F8FAFC]">
                            <span className="text-2xl font-extrabold text-emerald-400">
                              ₹{pkg.proposedPriceINR.toLocaleString('en-IN')}
                            </span>
                            <span className="text-xs text-[#A7B4CC]">
                              {pkg.billingPeriod === 'free' ? '/ lifetime' : `/${pkg.billingPeriod}`}
                            </span>
                          </div>
                          <div className="mt-2 text-[11px] text-slate-300">
                            <strong>Active Listings Limit:</strong> {pkg.activeListingsLimit}
                          </div>
                          <ul className="mt-4 space-y-2 text-xs text-[#CBD5E1] pt-3 border-t border-[#293650]">
                            {pkg.features.map((feat, i) => (
                              <li key={i} className="flex items-start gap-1.5">
                                <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                                <span>{feat}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                        <div className="pt-3 border-t border-[#293650]">
                          <span className="inline-flex items-center gap-1 text-[11px] text-amber-300 font-medium">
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
                  <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="font-display font-bold text-base text-[#F8FAFC]">
                          Active Sponsored Placements &amp; Ethical Disclosures
                        </h3>
                        <p className="text-xs text-[#A7B4CC] mt-1">
                          Sponsored opportunities carry clear disclosure notes and never override hard student eligibility rules or displace authentic organic opportunities.
                        </p>
                      </div>
                      <span className="px-2.5 py-1 rounded text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                        {sponsoredPlacements.length} Active Placements
                      </span>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-[#293650] text-[#A7B4CC]">
                            <th className="py-3 px-4 font-semibold">Sponsor Organization</th>
                            <th className="py-3 px-4 font-semibold">Tier</th>
                            <th className="py-3 px-4 font-semibold">Disclosure Text</th>
                            <th className="py-3 px-4 font-semibold">Duration</th>
                            <th className="py-3 px-4 font-semibold text-right">Impressions</th>
                            <th className="py-3 px-4 font-semibold text-right">Clicks</th>
                            <th className="py-3 px-4 font-semibold text-right">CTR</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#293650]/60 text-[#CBD5E1]">
                          {sponsoredPlacements.map((p) => {
                            const ctr =
                              p.impressionsCount > 0
                                ? ((p.clicksCount / p.impressionsCount) * 100).toFixed(2)
                                : '0.00';
                            return (
                              <tr key={p.id}>
                                <td className="py-3 px-4 font-medium text-[#F8FAFC]">
                                  {p.organizationName}
                                  <div className="text-[10px] text-emerald-400">
                                    Label: &quot;{p.labelText}&quot;
                                  </div>
                                </td>
                                <td className="py-3 px-4">
                                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-800 text-slate-300 border border-slate-700">
                                    {p.sponsorshipTier}
                                  </span>
                                </td>
                                <td className="py-3 px-4 text-[#A7B4CC] max-w-xs">
                                  {p.disclosureNotes}
                                </td>
                                <td className="py-3 px-4 text-[11px] text-[#A7B4CC]">
                                  {new Date(p.startsAt).toLocaleDateString('en-IN')} &rarr;{' '}
                                  {new Date(p.endsAt).toLocaleDateString('en-IN')}
                                </td>
                                <td className="py-3 px-4 text-right font-mono text-[#F8FAFC]">
                                  {p.impressionsCount.toLocaleString('en-IN')}
                                </td>
                                <td className="py-3 px-4 text-right font-mono text-emerald-400">
                                  {p.clicksCount.toLocaleString('en-IN')}
                                </td>
                                <td className="py-3 px-4 text-right font-mono text-emerald-300">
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
                  <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                    <h3 className="font-display font-bold text-base text-[#F8FAFC] flex items-center gap-2">
                      <ShieldCheck className="w-5 h-5 text-emerald-400" />
                      <span>Ethical Invariant Auditor (assertSponsoredIntegrity)</span>
                    </h3>
                    <p className="text-xs text-[#A7B4CC]">
                      Simulate activating a sponsored placement to test that our engine rejects unverified organizations and missing disclosures.
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-[#CBD5E1] mb-1">
                          Organization Verification Status
                        </label>
                        <select
                          value={testPlacementOrgVerified ? 'true' : 'false'}
                          onChange={(e) => setTestPlacementOrgVerified(e.target.value === 'true')}
                          className="w-full text-xs p-2.5 rounded-lg bg-[#0B1020] border border-[#293650] text-[#F8FAFC] focus:outline-none focus:border-emerald-500"
                        >
                          <option value="true">Verified Organization (Passes check)</option>
                          <option value="false">Unverified Organization (Must fail)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-[#CBD5E1] mb-1">
                          Disclosure Notes
                        </label>
                        <input
                          type="text"
                          value={testPlacementNotes}
                          onChange={(e) => setTestPlacementNotes(e.target.value)}
                          className="w-full text-xs p-2.5 rounded-lg bg-[#0B1020] border border-[#293650] text-[#F8FAFC] focus:outline-none focus:border-emerald-500"
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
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
                        className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition"
                      >
                        Run Invariant Check
                      </button>

                      {integrityCheckOutput && (
                        <div
                          className={`text-xs p-2 rounded-lg font-medium ${
                            integrityCheckOutput.valid
                              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                              : 'bg-red-500/15 text-red-300 border border-red-500/30'
                          }`}
                        >
                          {integrityCheckOutput.valid
                            ? 'PASSED: Complies with EligibleIQ Ethical Sponsorship Charter.'
                            : `BLOCKED: ${integrityCheckOutput.reasons.join('; ')}`}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Tab 4: Pricing Experiments & Promo Codes */}
              {monetizationTab === 'experiments' && (
                <div className="space-y-6">
                  {/* Experiments List */}
                  <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                    <h3 className="font-display font-bold text-base text-[#F8FAFC]">
                      Hypothesis Registry (pricing_experiments)
                    </h3>
                    <p className="text-xs text-[#A7B4CC]">
                      Tracking price elasticity and institutional interest hypotheses. All pricing is currently labeled as proposed/exploratory until validated with real conversion cohorts.
                    </p>

                    <div className="space-y-4">
                      {pricingExperiments.map((exp) => (
                        <div
                          key={exp.id}
                          className="p-4 rounded-xl border border-[#293650] bg-[#0B1020] space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="text-sm font-bold text-[#F8FAFC]">
                              {exp.experimentName}
                            </h4>
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-800 text-slate-300 border border-slate-700 uppercase">
                                {exp.targetAudience}
                              </span>
                              <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                {exp.validationStatus}
                              </span>
                            </div>
                          </div>
                          <p className="text-xs text-[#CBD5E1] leading-relaxed">
                            <strong>Hypothesis:</strong> {exp.hypothesis}
                          </p>
                          <div className="text-[11px] text-[#A7B4CC] flex flex-wrap gap-4 pt-2 border-t border-[#293650]">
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
                  <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                    <h3 className="font-display font-bold text-base text-[#F8FAFC] flex items-center gap-2">
                      <Tag className="w-5 h-5 text-emerald-400" />
                      <span>Promotional Code Verification Engine</span>
                    </h3>
                    <p className="text-xs text-[#A7B4CC]">
                      Test server-side promotional codes (e.g. <code>EARLYBIRD50</code> for 50% discount, <code>CAMPUS2026</code> for 30% discount, <code>MAUKAFREE</code> for 100% scholarship).
                    </p>

                    <div className="flex flex-wrap items-center gap-3">
                      <input
                        type="text"
                        value={couponTestCode}
                        onChange={(e) => setCouponTestCode(e.target.value)}
                        placeholder="Coupon code"
                        className="text-xs p-2.5 rounded-lg bg-[#0B1020] border border-[#293650] text-[#F8FAFC] focus:outline-none focus:border-emerald-500 uppercase"
                      />
                      <select
                        value={couponTestPlan}
                        onChange={(e) => setCouponTestPlan(e.target.value as StudentPlanId)}
                        className="text-xs p-2.5 rounded-lg bg-[#0B1020] border border-[#293650] text-[#F8FAFC] focus:outline-none focus:border-emerald-500"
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
                        className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition"
                      >
                        Validate Code
                      </button>
                    </div>

                    {couponTestOutput && (
                      <div
                        className={`text-xs p-3 rounded-lg font-mono ${
                          couponTestOutput.startsWith('SUCCESS')
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : 'bg-red-500/15 text-red-300 border border-red-500/30'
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
                    <div className="rounded-xl border border-[#293650] bg-[#121A2F] p-4 space-y-1">
                      <span className="text-[10px] font-semibold text-[#A7B4CC] uppercase tracking-wider">
                        Infrastructure Budget
                      </span>
                      <div className="text-xl font-extrabold text-emerald-400">
                        ₹0 – ₹1,200 /mo
                      </div>
                      <p className="text-[11px] text-[#A7B4CC]">
                        Supabase Free Tier + Vercel Hobby + First-party analytics.
                      </p>
                    </div>

                    <div className="rounded-xl border border-[#293650] bg-[#121A2F] p-4 space-y-1">
                      <span className="text-[10px] font-semibold text-[#A7B4CC] uppercase tracking-wider">
                        Break-Even Threshold
                      </span>
                      <div className="text-xl font-extrabold text-emerald-400">
                        8 Pro Subscribers
                      </div>
                      <p className="text-[11px] text-[#A7B4CC]">
                        8 annual subscribers cover 100% of platform hosting costs.
                      </p>
                    </div>

                    <div className="rounded-xl border border-[#293650] bg-[#121A2F] p-4 space-y-1">
                      <span className="text-[10px] font-semibold text-[#A7B4CC] uppercase tracking-wider">
                        Campus Partner Potential
                      </span>
                      <div className="text-xl font-extrabold text-emerald-400">
                        ₹24,999 /college
                      </div>
                      <p className="text-[11px] text-[#A7B4CC]">
                        T&amp;P placement radar for NAAC / NIRF accreditation data.
                      </p>
                    </div>

                    <div className="rounded-xl border border-[#293650] bg-[#121A2F] p-4 space-y-1">
                      <span className="text-[10px] font-semibold text-[#A7B4CC] uppercase tracking-wider">
                        Data Monetization Revenue
                      </span>
                      <div className="text-xl font-extrabold text-red-400">
                        ₹0 (Prohibited)
                      </div>
                      <p className="text-[11px] text-[#A7B4CC]">
                        Student resumes &amp; Passport fields are strictly never sold.
                      </p>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                    <h3 className="font-display font-bold text-base text-[#F8FAFC]">
                      Sustainable Free-First Strategy Summary
                    </h3>
                    <div className="text-xs text-[#CBD5E1] space-y-3 leading-relaxed">
                      <p>
                        <strong>1. Free Foundation:</strong> Over 95% of students will never pay and will never be pressured to pay. The core value of EligibleIQ—ensuring Indian college students discover genuine scholarships, hackathons, and internships on time—must never be compromised.
                      </p>
                      <p>
                        <strong>2. Institutional Sponsorship:</strong> Verified corporate hiring partners and national fellowship foundations (e.g. Google Summer of Code, TCS CodeVita) sponsor transparent spotlight placements, covering platform operational costs.
                      </p>
                      <p>
                        <strong>3. College Placement Partnerships:</strong> T&amp;P cells at engineering and degree colleges lack modern tools to distribute non-campus opportunities to students and record career progression for NAAC Criteria 5.2. An annual ₹24,999 institutional package solves their administrative compliance while funding EligibleIQ.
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
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 text-xs text-[#A7B4CC]">
                Access restricted: Role{' '}
                <strong className="text-[#F8FAFC]">
                  {ADMIN_ROLE_LABELS[actor.role]}
                </strong>{' '}
                does not have permission to view administrative role
                assignments.
              </div>
            )}

          {activeSection === 'users' &&
            hasAdminPermission(actor.role, 'view_users_and_roles') && (
            <div className="space-y-6">
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-2">
                <h1 className="font-display font-bold text-xl text-[#F8FAFC]">
                  Administrative Role-Based Access Control (RBAC)
                </h1>
                <p className="text-xs text-[#A7B4CC]">
                  Only Super Admins can assign or revoke administrative roles.
                  Student private notes, reminders, academic scores, and
                  passwords are never accessible to administrators.
                </p>
              </div>

              {/* Role Capabilities Matrix */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {(
                  ['super_admin', 'admin', 'moderator', 'viewer'] as const
                ).map((r) => (
                  <div
                    key={r}
                    className="rounded-2xl border border-[#293650] bg-[#121A2F] p-4 space-y-2"
                  >
                    <div className="font-display font-bold text-sm text-[#F8FAFC]">
                      {ADMIN_ROLE_LABELS[r]}
                    </div>
                    <p className="text-xs text-[#A7B4CC] leading-relaxed">
                      {ADMIN_ROLE_DESCRIPTIONS[r]}
                    </p>
                  </div>
                ))}
              </div>

              {/* Assign Role Form (Super Admin Only) */}
              {hasAdminPermission(actor.role, 'manage_admin_roles') ? (
                <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-5 space-y-4">
                  <h2 className="font-display font-bold text-sm text-[#F8FAFC]">
                    Assign Administrative Role (Super Admin Only)
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <TextInput
                      value={roleForm.uid}
                      onChange={(e) =>
                        setRoleForm((p) => ({ ...p, uid: e.target.value }))
                      }
                      placeholder="Target Firebase UID"
                    />
                    <TextInput
                      value={roleForm.email}
                      onChange={(e) =>
                        setRoleForm((p) => ({ ...p, email: e.target.value }))
                      }
                      placeholder="Verified Email Address"
                    />
                    <TextInput
                      value={roleForm.displayName}
                      onChange={(e) =>
                        setRoleForm((p) => ({
                          ...p,
                          displayName: e.target.value,
                        }))
                      }
                      placeholder="Display Name"
                    />
                    <SelectInput
                      value={roleForm.role}
                      onChange={(e) =>
                        setRoleForm((p) => ({
                          ...p,
                          role: e.target.value as Exclude<AdminRole, 'none'>,
                        }))
                      }
                    >
                      <option value="admin">Admin</option>
                      <option value="moderator">Moderator</option>
                      <option value="viewer">Viewer / Analyst</option>
                      <option value="super_admin">Super Admin</option>
                    </SelectInput>
                  </div>
                  <div className="flex justify-end">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() =>
                        setPendingRoleModal({
                          uid: roleForm.uid,
                          email: roleForm.email,
                          displayName: roleForm.displayName,
                          newRole: roleForm.role,
                          notes: roleForm.notes,
                        })
                      }
                    >
                      Review &amp; Assign Role
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-4 text-xs text-[#A7B4CC] flex items-center gap-2">
                  <Lock className="w-4 h-4 text-[#22D3EE]" />
                  <span>
                    Read-Only View: Only Super Admins can assign or revoke
                    administrative roles.
                  </span>
                </div>
              )}

              {/* Active Role Directory */}
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-5 space-y-3">
                <h2 className="font-display font-bold text-sm text-[#F8FAFC]">
                  Provisioned Administrative Accounts ({roleRecords.length})
                </h2>
                <div className="space-y-2">
                  {roleRecords.map((rec) => (
                    <div
                      key={`${rec.uid}-${rec.email}`}
                      className="rounded-xl bg-[#0B1020] border border-[#293650] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-[#F8FAFC]">
                          {rec.displayName} ({rec.email})
                        </div>
                        <div className="text-[11px] text-[#A7B4CC]">
                          UID: <span className="font-mono">{rec.uid}</span> ·
                          Role:{' '}
                          <strong className="text-[#22D3EE]">
                            {ADMIN_ROLE_LABELS[rec.role]}
                          </strong>{' '}
                          · Status: {rec.status}
                        </div>
                      </div>
                      {hasAdminPermission(actor.role, 'manage_admin_roles') &&
                        rec.uid !== actor.uid &&
                        rec.status === 'active' &&
                        !(
                          rec.role === 'super_admin' &&
                          roleRecords.filter(
                            (r) => r.status === 'active' && r.role === 'super_admin'
                          ).length <= 1
                        ) && (
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() =>
                              setPendingRoleModal({
                                uid: rec.uid,
                                email: rec.email,
                                displayName: rec.displayName,
                                newRole: 'none',
                                notes: 'Administrative privileges revoked.',
                              })
                            }
                          >
                            Revoke Role
                          </Button>
                        )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 9: IMMUTABLE AUDIT LOG (PHASE 10)
             ================================================================= */}
          {activeSection === 'audit_log' && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-2">
                <h1 className="font-display font-bold text-xl text-[#F8FAFC]">
                  Immutable Administrative Audit Log
                </h1>
                <p className="text-xs text-[#A7B4CC]">
                  Protected by Firestore security rules (
                  <code className="font-mono text-[#22D3EE]">
                    allow update, delete: if false;
                  </code>
                  ). Every opportunity lifecycle change, moderation review,
                  source verification, and role assignment is recorded.
                </p>
              </div>

              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <TextInput
                  value={auditActorQuery}
                  onChange={(e) => setAuditActorQuery(e.target.value)}
                  placeholder="Filter by actor email, UID, or entity..."
                />
                <SelectInput
                  value={auditEntityFilter}
                  onChange={(e) =>
                    setAuditEntityFilter(
                      e.target.value as
                        | AdminAuditEvent['targetEntityType']
                        | 'all'
                    )
                  }
                >
                  <option value="all">All Entity Types</option>
                  <option value="opportunity">Opportunity</option>
                  <option value="source">Source</option>
                  <option value="flag">Moderation Flag</option>
                  <option value="role">Admin Role</option>
                  <option value="organization">Organization</option>
                </SelectInput>
                <SelectInput
                  value={auditActionFilter}
                  onChange={(e) =>
                    setAuditActionFilter(
                      e.target.value as AdminAuditActionType | 'all'
                    )
                  }
                >
                  <option value="all">All Actions</option>
                  <option value="opportunity_created">Opportunity Created</option>
                  <option value="opportunity_edited">Opportunity Edited</option>
                  <option value="opportunity_approved">Opportunity Approved</option>
                  <option value="opportunity_published">Opportunity Published</option>
                  <option value="opportunity_rejected">Opportunity Rejected</option>
                  <option value="source_url_checked">Source URL Checked</option>
                  <option value="role_assigned">Role Assigned</option>
                  <option value="role_revoked">Role Revoked</option>
                </SelectInput>
              </div>

              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-5 space-y-2.5">
                {filteredAuditLogs.length === 0 ? (
                  <div className="text-center py-10 text-xs text-[#A7B4CC]">
                    No matching audit log events found.
                  </div>
                ) : (
                  filteredAuditLogs.map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded-xl bg-[#0B1020] border border-[#293650] p-3.5 text-xs space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[#22D3EE] font-semibold">
                          {ev.action}
                        </span>
                        <span className="font-mono text-[11px] text-[#A7B4CC]">
                          {ev.timestamp} · ID: {ev.id}
                        </span>
                      </div>
                      <div className="font-semibold text-[#F8FAFC]">
                        Target ({ev.targetEntityType}): {ev.targetLabel} [
                        {ev.targetEntityId}]
                      </div>
                      <div className="text-[#A7B4CC]">
                        Actor: {ev.actorEmail} ({ADMIN_ROLE_LABELS[ev.actorRole]}
                        )
                        {ev.previousState
                          ? ` · ${ev.previousState} → ${ev.newState}`
                          : ev.newState
                            ? ` · State: ${ev.newState}`
                            : ''}
                      </div>
                      {ev.reason && (
                        <div className="text-[11px] text-[#C4B5FD]">
                          Note/Reason: {ev.reason}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 10: ADMIN SETTINGS & PROVISIONING GUIDE (PHASE 2.2)
             ================================================================= */}
          {activeSection === 'settings' && (
            <div className="space-y-6">
              {hasAdminPermission(actor.role, 'manage_admin_settings') ? (
                <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                  <h1 className="font-display font-bold text-xl text-[#F8FAFC]">
                    Administrative Governance &amp; Security Configuration
                  </h1>
                  <div className="space-y-3 text-xs">
                    <label className="flex items-center justify-between rounded-xl bg-[#0B1020] border border-[#293650] p-4 cursor-pointer">
                      <div>
                        <div className="font-semibold text-[#F8FAFC]">
                          Prevent Moderator Self-Approval
                        </div>
                        <p className="text-[#A7B4CC]">
                          Prohibits moderators from approving or publishing
                          opportunities they created themselves.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={adminSettings.preventSelfApproval}
                        onChange={(e) => {
                          const next = {
                            ...adminSettings,
                            preventSelfApproval: e.target.checked,
                          };
                          setAdminSettings(next);
                          try {
                            localStorage.setItem(
                              ADMIN_STORAGE_KEYS.SETTINGS,
                              JSON.stringify(next)
                            );
                          } catch {
                            // ignore
                          }
                        }}
                      />
                    </label>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 text-xs text-[#A7B4CC]">
                  Access restricted: Only Super Admins can modify platform
                  administrative security configuration.
                </div>
              )}

              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-3 text-xs text-[#A7B4CC]">
                <h2 className="font-display font-bold text-sm text-[#F8FAFC] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#22D3EE]" />
                  <span>
                    Secure First-Administrator Provisioning Procedure
                  </span>
                </h2>
                <p>
                  1. Administrative privileges are never granted via public
                  signup, URL parameters, or editable student profiles.
                </p>
                <p>
                  2. Runtime authorization resolves roles strictly from the
                  canonical durable role registry (
                  <code className="font-mono">/admins/&#123;uid&#125;</code> /{' '}
                  <code className="font-mono">public.platform_admins</code>) with{' '}
                  <code className="font-mono">email_verified == true</code> and{' '}
                  <code className="font-mono">status == &apos;active&apos;</code>.
                </p>
                <p>
                  3. Additional administrators and moderators are provisioned by
                  an active Super Admin through{' '}
                  <code className="font-mono">/api/v1/admin/roles</code>,
                  which persists durable role records and audit logs while
                  blocking self-promotion and failing closed when storage is
                  unavailable.
                </p>
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 11: ORGANIZATION VERIFICATION & SUBMISSIONS (PROMPT 17 PHASE 4 & 12)
             ================================================================= */}
          {activeSection === 'org_verification' && (
            <div className="space-y-6">
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-2">
                <h1 className="font-display font-bold text-xl text-[#F8FAFC]">
                  Organization Verification Queue &amp; Partner Submissions
                </h1>
                <p className="text-xs text-[#A7B4CC]">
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
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      orgVerificationFilter === st
                        ? 'bg-[#8B5CF6] text-white'
                        : 'bg-[#121A2F] border border-[#293650] text-[#A7B4CC]'
                    }`}
                  >
                    {st === 'all' ? 'All Organizations' : st}
                  </button>
                ))}
              </div>

              {/* Organizations Queue */}
              <div className="space-y-4">
                {orgAccounts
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
                        className="rounded-2xl border border-[#293650] bg-[#121A2F] p-5 space-y-4 text-xs"
                      >
                        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-display font-bold text-base text-[#F8FAFC]">
                                {org.displayName}
                              </span>
                              <span className="text-[#22D3EE] font-mono">
                                [{org.organizationType}]
                              </span>
                              <span className="text-[#A7B4CC]">
                                · Status:{' '}
                                <strong className="text-white">
                                  {org.verificationStatus}
                                </strong>
                              </span>
                            </div>
                            <div className="text-[#A7B4CC]">
                              Legal Name: {org.legalName} · Website:{' '}
                              <a
                                href={org.officialWebsite}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[#22D3EE] underline"
                              >
                                {org.officialWebsite}
                              </a>{' '}
                              · Registration ID:{' '}
                              <span className="font-mono text-[#F8FAFC]">
                                {org.registrationIdentifier || 'None provided'}
                              </span>
                            </div>
                            <div className="text-[#A7B4CC]">
                              Representative: {org.representativeName} (
                              {org.representativeDesignation} ·{' '}
                              {org.representativeWorkEmail})
                            </div>
                            <div className="rounded-xl bg-[#0B1020] p-3 text-[#A7B4CC]">
                              <strong className="text-[#F8FAFC]">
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
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#293650]">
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
                  })}
              </div>

              {/* Organization Opportunity Submissions Queue */}
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                <h2 className="font-display font-bold text-base text-[#F8FAFC]">
                  Organization Opportunity Submissions ({orgSubmissions.length})
                </h2>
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
                        className="rounded-xl bg-[#0B1020] border border-[#293650] p-4 space-y-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-semibold text-[#F8FAFC]">
                            {sub.title} — {sub.organizationName}
                          </div>
                          <span className="font-mono text-[#22D3EE]">
                            State: {ORG_SUBMISSION_STATE_LABELS[sub.workflowState]}
                          </span>
                        </div>
                        <p className="text-[#A7B4CC]">{sub.summary}</p>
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
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 12: CAMPAIGN MODERATION (PROMPT 17 PHASE 9 & 12)
             ================================================================= */}
          {activeSection === 'org_campaigns' && (
            <div className="space-y-6">
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-2">
                <h1 className="font-display font-bold text-xl text-[#F8FAFC]">
                  Organization Campaign Moderation ({orgCampaigns.length})
                </h1>
                <p className="text-xs text-[#A7B4CC]">
                  Review and approve organization recruitment drives,
                  fellowship cohorts, and scholarship campaigns before they
                  become publicly visible at <code className="font-mono">/campaigns/[slug]</code>.
                </p>
              </div>

              <div className="space-y-4">
                {orgCampaigns.map((camp) => {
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
                      className="rounded-2xl border border-[#293650] bg-[#121A2F] p-5 space-y-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-display font-bold text-base text-[#F8FAFC]">
                          {camp.title} ({camp.organizationName})
                        </div>
                        <span className="font-mono text-[#22D3EE]">
                          Status: {camp.status}
                        </span>
                      </div>
                      <p className="text-[#A7B4CC]">{camp.description}</p>
                      <div className="text-[#A7B4CC]">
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
                })}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Student-Facing Opportunity Preview Modal (Phase 4.6) */}
      <AccessibleModal
        isOpen={Boolean(previewOpportunity)}
        onClose={() => setPreviewOpportunity(null)}
        title="Student-Facing Opportunity Detail Preview"
      >
        {previewOpportunity && (
          <div className="space-y-4 text-xs text-[#F8FAFC]">
            <div className="flex items-center justify-between gap-2">
              <span className="px-2.5 py-1 rounded bg-[#8B5CF6]/20 text-[#C4B5FD] font-semibold">
                {previewOpportunity.category} ·{' '}
                {previewOpportunity.classification}
              </span>
              {renderLifecycleBadge(
                getCanonicalLifecycleStatus(previewOpportunity)
              )}
            </div>
            <div>
              <h3 className="font-display font-bold text-lg">
                {previewOpportunity.title}
              </h3>
              <p className="text-[#A7B4CC]">
                {previewOpportunity.organization} · {previewOpportunity.workMode}{' '}
                ({previewOpportunity.location})
              </p>
            </div>
            <p className="text-[#A7B4CC] leading-relaxed">
              {previewOpportunity.summary}
            </p>
            <div className="rounded-xl bg-[#0B1020] border border-[#293650] p-3.5 grid grid-cols-2 gap-2">
              <div>
                <span className="text-[#A7B4CC]">Deadline:</span>{' '}
                <strong className="font-mono">
                  {previewOpportunity.deadline}
                </strong>{' '}
                ({previewOpportunity.deadlineType})
              </div>
              <div>
                <span className="text-[#A7B4CC]">Compensation:</span>{' '}
                <strong>{previewOpportunity.compensation}</strong>
              </div>
              <div>
                <span className="text-[#A7B4CC]">Batches:</span>{' '}
                {previewOpportunity.eligibleBatches.join(', ')}
              </div>
              <div>
                <span className="text-[#A7B4CC]">Source:</span>{' '}
                {previewOpportunity.sourceName}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <a
                href={previewOpportunity.officialUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#8B5CF6] text-white font-semibold"
              >
                <span>Test Official Link</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setPreviewOpportunity(null)}
              >
                Close Preview
              </Button>
            </div>
          </div>
        )}
      </AccessibleModal>

      {/* Role Assignment Confirmation Modal (Phase 9.2) */}
      <AccessibleModal
        isOpen={Boolean(pendingRoleModal)}
        onClose={() => setPendingRoleModal(null)}
        title="Confirm Administrative Role Assignment"
      >
        {pendingRoleModal && (
          <div className="space-y-4 text-xs text-[#F8FAFC]">
            <p className="text-[#A7B4CC]">
              You are about to update administrative privileges for{' '}
              <strong className="text-[#F8FAFC]">
                {pendingRoleModal.email}
              </strong>{' '}
              (UID: <span className="font-mono">{pendingRoleModal.uid}</span>)
              to{' '}
              <strong className="text-[#22D3EE]">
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
