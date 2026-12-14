'use client';

import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import BrandLogo from '@/components/BrandLogo';
import PublicSiteFooter from '@/components/PublicSiteFooter';
import ExperienceState, {
  RefreshFreshnessBar,
  sanitizeUserFacingError,
} from '@/components/ExperienceState';
import orgStyles from './OrganizationD05.module.css';
import {
  OrgAudienceArtwork,
  OrgCampaignHeroArtwork,
  OrgCampaignTypeEmblem,
  OrgGovernanceShieldArtwork,
  OrgHeroNetworkArtwork,
  OrgLogoEmblem,
  OrgOpportunityCategoryArtwork,
  OrgProfileBannerArtwork,
  OrgVerificationSealArtwork,
} from './OrganizationD05Artwork';
import {
  Building2,
  ShieldCheck,
  ShieldAlert,
  LayoutDashboard,
  Briefcase,
  FileText,
  Megaphone,
  BarChart3,
  Users,
  Check,
  CheckCircle2,
  Bell,
  Settings,
  Plus,
  ExternalLink,
  ArrowLeft,
  ArrowRight,
  Lock,
  AlertTriangle,
  Clock,
  Globe,
  Mail,
  Upload,
  Eye,
  Edit3,
  Send,
  RefreshCw,
  Award,
  Sparkles,
  Save,
  Trash2,
  ChevronDown,
  Calendar,
  Search,
  Repeat,
  BookOpen,
  Menu,
} from 'lucide-react';
import { auth } from '@/lib/firebase';
import { useFirebase } from './FirebaseProvider';
import { ThemeToggle } from './ThemeToggle';
const AuthenticationModal = dynamic(() => import('./AuthenticationModal'), {
  ssr: false,
});
import {
  AcademicStage,
  DeadlineType,
  OPPORTUNITY_CATEGORIES,
  OpportunityCategory,
  OpportunityRecord,
  WorkMode,
} from '@/lib/opportunities-data';
import {
  CAMPAIGN_RECURRENCE_CADENCES,
  CAMPAIGN_TYPES,
  CampaignRecurrenceCadence,
  CampaignStatus,
  CampaignType,
  computeOrganizationAnalytics,
  computeOrganizationDashboardMetrics,
  createOrUpdateOrganizationCampaign,
  evaluateAccountDeletionOrganizationOwnership,
  filterRecordsByTenant,
  getVerificationRequirementsForOrgType,
  hasOrganizationPermission,
  inspectVerificationStorageCapability,
  ORG_SUBMISSION_STATE_LABELS,
  ORGANIZATION_ROLE_DESCRIPTIONS,
  ORGANIZATION_ROLE_LABELS,
  ORGANIZATION_TYPES,
  OrganizationAccount,
  OrganizationActivityEvent,
  OrganizationCampaignRecord,
  OrganizationInvitationRecord,
  OrganizationMemberRecord,
  OrganizationMemberRole,
  OrganizationNotificationRecord,
  OrganizationOpportunitySubmission,
  OrganizationType,
  OrganizationVerificationDocument,
  OrgSubmissionWorkflowState,
  PublicOrganizationProfileView,
  registerOrganizationAccount,
  RegisterOrganizationInput,
  saveOrSubmitOrganizationOpportunity,
  submitOrRespondOrganizationVerification,
  updateOrganizationProfileByMember,
  validateVerificationDocumentUpload,
  VERIFICATION_STATUS_EXPLANATIONS,
} from '@/lib/organizations/organization-engine';
import {
  AccessibleModal,
  Button,
  FormField,
  SelectInput,
  TextareaInput,
  TextInput,
} from '@/components/ui/design-system';
import {
  ORG_TYPE_DESCRIPTIONS,
  REGISTRATION_WIZARD_STEPS,
  clearOrgRegistrationDraftFromStorage,
  createEmptyOrganizationRegistrationInput,
  findEarliestStepWithErrors,
  loadOrgRegistrationDraftFromStorage,
  saveOrgRegistrationDraftToStorage,
  validateRegistrationWizardStep,
  type RegistrationWizardStep,
} from '@/lib/organizations/registration-wizard';
import {
  COMPENSATION_TYPES,
  DEADLINE_TYPES,
  OPPORTUNITY_STUDIO_STEPS,
  buildOrganizationDashboardActions,
  buildSanitizedDraftPreview,
  createEmptyOpportunityStudioDraft,
  findEarliestOpportunityStepWithErrors,
  getOpportunityStepErrorCounts,
  validateOpportunityStudioDraft,
  type OpportunityStudioStep,
} from '@/lib/organizations/opportunity-studio';
import {
  OPPORTUNITY_LIFECYCLE_BY_STATE,
  OPPORTUNITY_LIFECYCLE_STATES,
  OPPORTUNITY_SORT_OPTIONS,
  buildSanitizedPublicListingPreview,
  buildSubmissionLifecycleModel,
  countSubmissionsByLifecycleState,
  filterAndSortOrganizationSubmissions,
  type OpportunityManagementSort,
} from '@/lib/organizations/opportunity-management';
import {
  buildSanitizedLiveProfilePreview,
  createProfileDraftFromOrganization,
  detectProfileVerificationImpact,
  formatOfficialWebsiteHost,
  getOrganizationInitials,
  getPublicProfileApprovedCampaigns,
  getPublicProfilePublishedOpportunities,
  isSafeOrganizationHttpUrl,
  type OrganizationProfileDraft,
} from '@/lib/organizations/organization-profile';
import {
  CAMPAIGN_SORT_OPTIONS,
  CAMPAIGN_STATUS_LIST,
  CAMPAIGN_STATUS_META,
  CAMPAIGN_STUDIO_STEPS,
  buildCampaignTimelineView,
  countCampaignsByStatus,
  createCampaignDraftFromRecord,
  createEmptyCampaignDraft,
  createEmptyProgramCycle,
  filterAndSortOrganizationCampaigns,
  findEarliestCampaignStepWithErrors,
  getCampaignStepErrorCounts,
  isCampaignEditableByTenant,
  type CampaignDraftInput,
  type CampaignLibrarySort,
  type CampaignStudioStep,
} from '@/lib/organizations/campaign-studio';
import {
  ORGANIZATION_ROLES_ORDERED,
  ORGANIZATION_ROLE_SHORT_LABELS,
  ORGANIZATION_SETTINGS_SECTIONS,
  buildAuthoritativePermissionMatrix,
  buildVerificationTimeline,
  evaluateMemberControlCapabilities,
  filterOrganizationActivities,
  getAssignableRolesForActor,
  getMemberInitials,
  getRoleCapabilitySummary,
  type OrganizationSettingsSectionId,
} from '@/lib/organizations/organization-settings';

export type OrganizationDashboardTab =
  | 'overview'
  | 'profile'
  | 'opportunities'
  | 'create_opportunity'
  | 'submissions'
  | 'campaigns'
  | 'analytics'
  | 'team'
  | 'verification'
  | 'activity'
  | 'settings';

export const ORG_STORAGE_KEYS = {
  ORGANIZATIONS: 'maukaloop_v2_org_accounts',
  MEMBERSHIPS: 'maukaloop_v2_org_memberships',
  INVITATIONS: 'maukaloop_v2_org_invitations',
  SUBMISSIONS: 'maukaloop_v2_org_submissions',
  CAMPAIGNS: 'maukaloop_v2_org_campaigns',
  DOCUMENTS: 'maukaloop_v2_org_verification_docs',
  NOTIFICATIONS: 'maukaloop_v2_org_notifications',
  ACTIVITIES: 'maukaloop_v2_org_activities',
  ACTIVE_ORG_ID: 'maukaloop_v2_active_org_id',
  OPPORTUNITIES: 'maukaloop_v2_opportunities',
};

function emptyOpportunityDraft(): Partial<OrganizationOpportunitySubmission> {
  return createEmptyOpportunityStudioDraft();
}

const ACADEMIC_STAGES_LIST: AcademicStage[] = [
  'First Year',
  'Second Year',
  'Third Year',
  'Final Year',
  'Recent Graduate',
  'Early Career (0-3 Yrs)',
];

export interface OrganizationPortalWorkspaceProps {
  mode:
    | 'landing'
    | 'register'
    | 'dashboard'
    | 'public_profile'
    | 'public_campaign';
  initialDashboardTab?: OrganizationDashboardTab;
  slug?: string;
  initialPublicProfile?: PublicOrganizationProfileView | null;
  initialPublicDirectory?: {
    organizations: PublicOrganizationProfileView[];
    campaigns: OrganizationCampaignRecord[];
  };
  initialPublicCampaign?: {
    campaign: OrganizationCampaignRecord;
    organizationPublicView: PublicOrganizationProfileView | null;
    publishedOpportunities: OpportunityRecord[];
  } | null;
  publicDataUnavailable?: boolean;
}

export function OrganizationPortalWorkspace({
  mode,
  initialDashboardTab = 'overview',
  initialPublicProfile = null,
  initialPublicDirectory,
  initialPublicCampaign = null,
  publicDataUnavailable = false,
}: OrganizationPortalWorkspaceProps) {
  const {
    user,
    isAuthReady,
    isAdmin,
    opportunities: contextOpportunities,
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
    isOffline,
  } = useFirebase();

  const prefersReducedMotion = useReducedMotion();
  const [activeTab, setActiveTab] =
    useState<OrganizationDashboardTab>(initialDashboardTab);
  const [banner, setBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const privateMode = mode === 'dashboard' || mode === 'register';
  const [workspaceOwnerUid, setWorkspaceOwnerUidState] = useState<string | null>(null);
  const workspaceOwnerUidRef = useRef<string | null>(null);
  const setWorkspaceOwnerUid = useCallback((uid: string | null) => {
    workspaceOwnerUidRef.current = uid;
    setWorkspaceOwnerUidState(uid);
  }, []);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [isRefreshingWorkspace, setIsRefreshingWorkspace] = useState(false);
  const [workspaceLastSyncedAt, setWorkspaceLastSyncedAt] = useState<
    string | null
  >(null);
  const [teamActionBusyId, setTeamActionBusyId] = useState<string | null>(null);
  // Canonical state stores
  const [organizations, setOrganizations] = useState<OrganizationAccount[]>([]);
  const [memberships, setMemberships] = useState<OrganizationMemberRecord[]>([]);
  const [invitations, setInvitations] = useState<
    OrganizationInvitationRecord[]
  >([]);
  const [submissions, setSubmissions] = useState<
    OrganizationOpportunitySubmission[]
  >([]);
  const [campaigns, setCampaigns] = useState<OrganizationCampaignRecord[]>([]);
  const [verificationDocs, setVerificationDocs] = useState<
    OrganizationVerificationDocument[]
  >([]);
  const [notifications, setNotifications] = useState<OrganizationNotificationRecord[]>([]);
  const [activities, setActivities] = useState<OrganizationActivityEvent[]>([]);
  const [allOpportunities, setAllOpportunities] =
    useState<OpportunityRecord[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<string>('');

  // Private workspace state is obtained only from authenticated, tenant-scoped APIs.
  const reloadWorkspace = useCallback(
    async (signal?: AbortSignal, options?: { preserveLoaded?: boolean }) => {
      if (!privateMode || !isAuthReady || !user || !user.emailVerified) {
        return false;
      }
      const uid = user.uid;
      const isCurrent = () => !signal?.aborted && auth.currentUser?.uid === uid;
      const preserveLoaded = Boolean(
        options?.preserveLoaded && workspaceOwnerUidRef.current === uid
      );
      if (preserveLoaded) {
        setIsRefreshingWorkspace(true);
      } else {
        setWorkspaceOwnerUid(null);
      }
      setWorkspaceError(null);
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setWorkspaceError(
          'You appear to be offline. Reconnect to sync your organization workspace.'
        );
        setIsRefreshingWorkspace(false);
        return false;
      }
      try {
        const token = await user.getIdToken();
        const res = await fetch('/api/v1/organizations/workspace', {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
          signal,
        });
        const payload = await res.json();
        if (!isCurrent()) return false;
        if (!res.ok || !payload.success) {
          throw new Error(
            payload.error?.message || 'Organization workspace unavailable.'
          );
        }
        const data = payload.data;
        if (
          ![
            'organizations',
            'memberships',
            'invitations',
            'submissions',
            'campaigns',
          ].every((key) => Array.isArray(data[key]))
        ) {
          throw new Error('Invalid workspace response.');
        }
        setOrganizations(data.organizations);
        setMemberships(data.memberships);
        setInvitations(data.invitations);
        setSubmissions(data.submissions);
        setCampaigns(data.campaigns);
        setVerificationDocs([]);
        setNotifications([]);
        setActivities([]);
        setWorkspaceOwnerUid(uid);
        setWorkspaceLastSyncedAt(new Date().toISOString());
        return true;
      } catch (error) {
        if (!isCurrent()) return false;
        if (!preserveLoaded) {
          setOrganizations([]);
          setMemberships([]);
          setInvitations([]);
          setSubmissions([]);
          setCampaigns([]);
        }
        setWorkspaceError(
          sanitizeUserFacingError(
            error instanceof Error ? error.message : undefined,
            'Organization workspace unavailable.'
          )
        );
        return false;
      } finally {
        if (isCurrent()) {
          setIsRefreshingWorkspace(false);
        }
      }
    },
    [privateMode, isAuthReady, user, setWorkspaceOwnerUid]
  );

  useEffect(() => {
    if (privateMode) queueMicrotask(() => setAllOpportunities(contextOpportunities || []));
  }, [privateMode, contextOpportunities]);

  // Determine the authenticated user's active organization memberships
  const userMemberships = useMemo(() => {
    if (!user?.emailVerified || workspaceOwnerUid !== user.uid) return [];
    return memberships.filter(m => m.status === 'active' && m.uid === user.uid);
  }, [user, memberships, workspaceOwnerUid]);

  const userOrganizations = useMemo(() => {
    const orgIds = new Set(userMemberships.map((m) => m.organizationId));
    return organizations.filter((o) => orgIds.has(o.id));
  }, [userMemberships, organizations]);

  // Select default active organization for the user
  const resolvedActiveOrgId = useMemo(() => {
    if (
      activeOrgId &&
      userOrganizations.some((o) => o.id === activeOrgId)
    ) {
      return activeOrgId;
    }
    return userOrganizations[0]?.id || '';
  }, [activeOrgId, userOrganizations]);

  const activeOrganization = useMemo(
    () =>
      userOrganizations.find((o) => o.id === resolvedActiveOrgId) || null,
    [userOrganizations, resolvedActiveOrgId]
  );

  const activeMembership = useMemo(
    () =>
      userMemberships.find(
        (m) => m.organizationId === resolvedActiveOrgId
      ) || null,
    [userMemberships, resolvedActiveOrgId]
  );

  // Pending invitations for the current user's email
  const myPendingInvitations = useMemo(() => {
    if (!user?.emailVerified || !user.email || workspaceOwnerUid !== user.uid) return [];
    const normEmail = user.email.trim().toLowerCase();
    return invitations.filter(
      (inv) =>
        inv.status === 'pending' &&
        inv.invitedEmail.trim().toLowerCase() === normEmail
    );
  }, [user, invitations, workspaceOwnerUid]);

  const mutateWorkspace = useCallback(async (path: string, body: unknown) => {
    if (!user?.emailVerified) throw new Error('Verified Firebase sign-in required.');
    const uid = user.uid;
    const token = await user.getIdToken();
    const response = await fetch(path, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' });
    const payload = await response.json();
    if (auth.currentUser?.uid !== uid) throw new Error('Account changed before operation completed.');
    if (!response.ok || !payload.success) throw new Error(payload.error?.message || 'Operation could not be persisted.');
    await reloadWorkspace(undefined, { preserveLoaded: true });
    if (auth.currentUser?.uid !== uid) throw new Error('Account changed.');
    return payload.data;
  }, [user, reloadWorkspace]);

  const showBanner = useCallback((type: 'success' | 'error', text: string) => {
    setBanner({
      type,
      text: type === 'error' ? sanitizeUserFacingError(text) : text,
    });
  }, []);

  // ============================================================================
  // REGISTRATION 3-STEP WIZARD STATE (D05.02 — ZERO INVENTED DEFAULTS)
  // ============================================================================
  const [regForm, setRegForm] = useState<RegisterOrganizationInput>(() =>
    createEmptyOrganizationRegistrationInput({
      email: user?.email,
      displayName: user?.displayName,
    })
  );
  const [regWizardStep, setRegWizardStep] = useState<RegistrationWizardStep>(1);
  const [regDraftSavedAt, setRegDraftSavedAt] = useState<string | null>(null);
  const [isSubmittingOrg, setIsSubmittingOrg] = useState(false);
  const [regErrors, setRegErrors] = useState<Record<string, string>>({});

  // ============================================================================
  // 6-STEP OPPORTUNITY SUBMISSION FORM STATE (D05.04 STUDIO)
  // ============================================================================
  const [wizardStep, setWizardStep] = useState<OpportunityStudioStep>(1);
  const [editingSubmissionId, setEditingSubmissionId] = useState<string | null>(
    null
  );
  const [oppForm, setOppForm] = useState<
    Partial<OrganizationOpportunitySubmission>
  >(emptyOpportunityDraft);
  const [oppDegreesText, setOppDegreesText] = useState('');
  const [oppBranchesText, setOppBranchesText] = useState('');
  const [oppBatchesText, setOppBatchesText] = useState('');
  const [oppSkillsText, setOppSkillsText] = useState('');
  const [oppTagsText, setOppTagsText] = useState('');
  const [oppDocumentsText, setOppDocumentsText] = useState('');
  const [oppErrors, setOppErrors] = useState<Record<string, string>>({});
  const [isSavingOpp, setIsSavingOpp] = useState(false);
  const [submissionQuery, setSubmissionQuery] = useState('');
  const [submissionFilter, setSubmissionFilter] = useState<
    OrgSubmissionWorkflowState | 'all'
  >('all');
  const [submissionCategoryFilter, setSubmissionCategoryFilter] = useState<
    OpportunityCategory | 'all'
  >('all');
  const [submissionSort, setSubmissionSort] =
    useState<OpportunityManagementSort>('status_priority');
  const [inspectedLifecycleBySub, setInspectedLifecycleBySub] = useState<
    Record<string, OrgSubmissionWorkflowState>
  >({});
  const [previewingSubmission, setPreviewingSubmission] =
    useState<OrganizationOpportunitySubmission | null>(null);
  const [submittingSubmissionId, setSubmittingSubmissionId] = useState<
    string | null
  >(null);

  // ============================================================================
  // CAMPAIGN & RECURRING PROGRAM STUDIO STATE (D05.07)
  // ============================================================================
  const [campaignForm, setCampaignForm] = useState<CampaignDraftInput>(() =>
    createEmptyCampaignDraft()
  );
  const [campaignErrors, setCampaignErrors] = useState<Record<string, string>>(
    {}
  );
  const [editingCampaignId, setEditingCampaignId] = useState<string | null>(
    null
  );
  const [showCampaignStudio, setShowCampaignStudio] = useState(false);
  const [campaignStudioStep, setCampaignStudioStep] =
    useState<CampaignStudioStep>(1);
  const [isSavingCampaign, setIsSavingCampaign] = useState(false);
  const [submittingCampaignId, setSubmittingCampaignId] = useState<
    string | null
  >(null);
  const [campaignQuery, setCampaignQuery] = useState('');
  const [campaignStatusFilter, setCampaignStatusFilter] = useState<
    'all' | CampaignStatus
  >('all');
  const [campaignRecurringOnly, setCampaignRecurringOnly] = useState(false);
  const [campaignSort, setCampaignSort] =
    useState<CampaignLibrarySort>('status_priority');
  const [campaignOppSearch, setCampaignOppSearch] = useState('');

  // ============================================================================
  // TEAM, VERIFICATION & UNIFIED SETTINGS STATE (D05.08)
  // ============================================================================
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<OrganizationMemberRole>(
    'opportunity_manager'
  );
  const [settingsSectionOverride, setSettingsSectionOverride] = useState<{
    tab: OrganizationDashboardTab;
    section: OrganizationSettingsSectionId;
  } | null>(null);
  const [pendingRevokeMemberId, setPendingRevokeMemberId] = useState<
    string | null
  >(null);
  const [pendingRevokeInviteId, setPendingRevokeInviteId] = useState<
    string | null
  >(null);
  const [activityQuery, setActivityQuery] = useState('');

  // ============================================================================
  // VERIFICATION RESPONSE & DOCUMENT METADATA STATE (PHASE 3.3 & 3.4)
  // ============================================================================
  const [verifResponseText, setVerifResponseText] = useState('');
  const [verifAuthorityText, setVerifAuthorityText] = useState('');
  const [docForm, setDocForm] = useState({
    fileName: '',
    mimeType: 'application/pdf',
    fileSizeBytes: 420000,
    documentCategory:
      'Authorization Letter' as OrganizationVerificationDocument['documentCategory'],
    referenceCodeOrSummary: '',
  });

  // ============================================================================
  // PROFILE EDITOR & PUBLIC PREVIEW MODAL STATE (PHASE 7)
  // ============================================================================
  const [showPublicProfilePreview, setShowPublicProfilePreview] =
    useState(false);
  const [showMobileProfilePreview, setShowMobileProfilePreview] =
    useState(false);
  const [showMobileStudioPreview, setShowMobileStudioPreview] =
    useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileDraft, setProfileDraft] = useState<OrganizationProfileDraft>({
    displayName: '',
    legalName: '',
    organizationType: 'Company' as OrganizationType,
    officialWebsite: '',
    logoUrl: '',
    description: '',
    country: 'India',
    stateRegion: '',
    city: '',
    publicContactInfo: '',
    industryDomain: '',
    organizationSize: '',
    registrationIdentifier: '',
  });

  useEffect(() => {
    if (!privateMode || !isAuthReady) return;
    const controller = new AbortController();
    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      setWorkspaceOwnerUid(null);
      setWorkspaceError(null);
      setIsRefreshingWorkspace(false);
      setWorkspaceLastSyncedAt(null);
      setTeamActionBusyId(null);
      setOrganizations([]); setMemberships([]); setInvitations([]); setSubmissions([]); setCampaigns([]);
      setVerificationDocs([]); setNotifications([]); setActivities([]); setActiveOrgId(''); setBanner(null);
      setEditingSubmissionId(null);
      setWizardStep(1);
      setOppForm(emptyOpportunityDraft());
      setOppDegreesText('');
      setOppBranchesText('');
      setOppBatchesText('');
      setOppSkillsText('');
      setOppTagsText('');
      setOppDocumentsText('');
      setOppErrors({});
      setCampaignErrors({});
      setCampaignForm(createEmptyCampaignDraft());
      setEditingCampaignId(null);
      setShowCampaignStudio(false);
      setCampaignStudioStep(1);
      setIsSavingCampaign(false);
      setSubmittingCampaignId(null);
      setCampaignQuery('');
      setCampaignStatusFilter('all');
      setCampaignRecurringOnly(false);
      setCampaignSort('status_priority');
      setCampaignOppSearch('');
      setInviteEmail('');
      setSettingsSectionOverride(null);
      setPendingRevokeMemberId(null);
      setPendingRevokeInviteId(null);
      setActivityQuery('');
      setVerifResponseText('');
      setVerifAuthorityText('');
      setShowPublicProfilePreview(false);
      setSubmissionFilter('all');
      setSubmissionQuery('');
      setSubmissionCategoryFilter('all');
      setSubmissionSort('status_priority');
      setInspectedLifecycleBySub({});
      setPreviewingSubmission(null);
      setSubmittingSubmissionId(null);
      setRegErrors({});
      setRegWizardStep(1);
      setRegDraftSavedAt(null);
      if (mode === 'register' && user?.uid && typeof window !== 'undefined') {
        const savedDraft = loadOrgRegistrationDraftFromStorage(
          window.localStorage,
          user.uid
        );
        if (savedDraft) {
          setRegForm({
            ...savedDraft.form,
            officialContactEmail:
              savedDraft.form.officialContactEmail || user.email || '',
            representativeName:
              savedDraft.form.representativeName || user.displayName || '',
            representativeWorkEmail:
              savedDraft.form.representativeWorkEmail || user.email || '',
          });
          setRegWizardStep(savedDraft.step);
          setRegDraftSavedAt(savedDraft.savedAtIso);
        } else {
          setRegForm(
            createEmptyOrganizationRegistrationInput({
              email: user.email,
              displayName: user.displayName,
            })
          );
        }
      } else {
        setRegForm(
          createEmptyOrganizationRegistrationInput({
            email: user?.email,
            displayName: user?.displayName,
          })
        );
      }
      if (user?.emailVerified) void reloadWorkspace(controller.signal);
    });
    return () => controller.abort();
  }, [privateMode, mode, isAuthReady, user?.uid, user?.email, user?.displayName, user?.emailVerified, reloadWorkspace, setWorkspaceOwnerUid]);

  useEffect(() => {
    if (activeOrganization) {
      queueMicrotask(() => {
        setProfileDraft(createProfileDraftFromOrganization(activeOrganization));
        setVerifAuthorityText(activeOrganization.authorityProofSummary || '');
      });
    }
  }, [activeOrganization]);

  // Scoped tenant records for activeOrganization
  const orgSubmissions = useMemo(
    () => filterRecordsByTenant(submissions, activeOrganization?.id),
    [submissions, activeOrganization]
  );
  const orgCampaigns = useMemo(
    () => filterRecordsByTenant(campaigns, activeOrganization?.id),
    [campaigns, activeOrganization]
  );
  const orgMembers = useMemo(
    () =>
      filterRecordsByTenant(memberships, activeOrganization?.id).filter(
        (m) => m.status === 'active'
      ),
    [memberships, activeOrganization]
  );
  const orgInvitations = useMemo(
    () => filterRecordsByTenant(invitations, activeOrganization?.id),
    [invitations, activeOrganization]
  );
  const orgDocs = useMemo(
    () => filterRecordsByTenant(verificationDocs, activeOrganization?.id),
    [verificationDocs, activeOrganization]
  );
  const orgNotifications = useMemo(
    () => filterRecordsByTenant(notifications, activeOrganization?.id),
    [notifications, activeOrganization]
  );
  const orgActivities = useMemo(
    () => filterRecordsByTenant(activities, activeOrganization?.id),
    [activities, activeOrganization]
  );

  const dashboardMetrics = useMemo(() => {
    if (!activeOrganization) return null;
    return computeOrganizationDashboardMetrics({
      organizationId: activeOrganization.id,
      submissions,
      campaigns,
    });
  }, [activeOrganization, submissions, campaigns]);

  const canCreateEditOpportunity = Boolean(
    activeMembership &&
      hasOrganizationPermission(
        activeMembership.role,
        'create_edit_opportunity'
      )
  );

  const dashboardActionSummary = useMemo(() => {
    if (!activeOrganization || !activeMembership) return null;
    return buildOrganizationDashboardActions({
      organization: activeOrganization,
      membership: activeMembership,
      submissions,
      campaigns,
      canCreateEditOpportunity,
    });
  }, [
    activeOrganization,
    activeMembership,
    submissions,
    campaigns,
    canCreateEditOpportunity,
  ]);

  const studioDraftPreview = useMemo(() => {
    if (!activeOrganization) return null;
    return buildSanitizedDraftPreview({
      organizationName: activeOrganization.displayName,
      organizationVerified:
        activeOrganization.verificationStatus === 'Verified',
      form: oppForm,
      degreesText: oppDegreesText,
      branchesText: oppBranchesText,
      batchesText: oppBatchesText,
      skillsText: oppSkillsText,
      tagsText: oppTagsText,
      documentsText: oppDocumentsText,
      isEditingExisting: Boolean(editingSubmissionId),
    });
  }, [
    activeOrganization,
    oppForm,
    oppDegreesText,
    oppBranchesText,
    oppBatchesText,
    oppSkillsText,
    oppTagsText,
    oppDocumentsText,
    editingSubmissionId,
  ]);

  const studioStepErrorCounts = useMemo(
    () => getOpportunityStepErrorCounts(oppErrors),
    [oppErrors]
  );

  const studioLiveReadiness = useMemo(
    () =>
      validateOpportunityStudioDraft({
        form: oppForm,
        degreesText: oppDegreesText,
        branchesText: oppBranchesText,
        batchesText: oppBatchesText,
        skillsText: oppSkillsText,
        tagsText: oppTagsText,
        documentsText: oppDocumentsText,
      }),
    [
      oppForm,
      oppDegreesText,
      oppBranchesText,
      oppBatchesText,
      oppSkillsText,
      oppTagsText,
      oppDocumentsText,
    ]
  );

  const analyticsReport = useMemo(() => {
    if (!activeOrganization) return null;
    return computeOrganizationAnalytics({
      organizationId: activeOrganization.id,
      submissions,
      campaigns,
    });
  }, [activeOrganization, submissions, campaigns]);

  const storageCapability = useMemo(
    () => inspectVerificationStorageCapability(),
    []
  );

  // ============================================================================
  // HANDLERS
  // ============================================================================

  const handleSwitchOrganization = (nextOrgId: string) => {
    setActiveOrgId(nextOrgId);
    setEditingSubmissionId(null);
    setWizardStep(1);
    setOppErrors({});
    setOppForm(emptyOpportunityDraft());
    setOppDegreesText('');
    setOppBranchesText('');
    setOppBatchesText('');
    setOppSkillsText('');
    setOppTagsText('');
    setOppDocumentsText('');
    setCampaignErrors({});
    setCampaignForm(createEmptyCampaignDraft());
    setEditingCampaignId(null);
    setShowCampaignStudio(false);
    setCampaignStudioStep(1);
    setIsSavingCampaign(false);
    setSubmittingCampaignId(null);
    setCampaignQuery('');
    setCampaignStatusFilter('all');
    setCampaignRecurringOnly(false);
    setCampaignSort('status_priority');
    setCampaignOppSearch('');
    setInviteEmail('');
    setSettingsSectionOverride(null);
    setPendingRevokeMemberId(null);
    setPendingRevokeInviteId(null);
    setActivityQuery('');
    setVerifResponseText('');
    setShowPublicProfilePreview(false);
    setSubmissionFilter('all');
    setSubmissionQuery('');
    setSubmissionCategoryFilter('all');
    setSubmissionSort('status_priority');
    setInspectedLifecycleBySub({});
    setPreviewingSubmission(null);
    setSubmittingSubmissionId(null);
    try {
      localStorage.setItem(ORG_STORAGE_KEYS.ACTIVE_ORG_ID, nextOrgId);
    } catch {
      // ignore
    }
    const targetOrg = organizations.find((o) => o.id === nextOrgId);
    if (targetOrg) {
      showBanner(
        'success',
        `Switched active organization workspace to ${targetOrg.displayName}.`
      );
    }
  };

  const handleSaveRegDraftLocally = useCallback(
    (stepOverride?: RegistrationWizardStep) => {
      if (!user?.uid || typeof window === 'undefined') return;
      const targetStep = stepOverride ?? regWizardStep;
      const saved = saveOrgRegistrationDraftToStorage(
        window.localStorage,
        user.uid,
        targetStep,
        regForm
      );
      if (saved) {
        setRegDraftSavedAt(saved.savedAtIso);
      }
    },
    [user, regWizardStep, regForm]
  );

  const handleDiscardRegDraft = () => {
    if (user?.uid && typeof window !== 'undefined') {
      clearOrgRegistrationDraftFromStorage(window.localStorage, user.uid);
    }
    setRegForm(
      createEmptyOrganizationRegistrationInput({
        email: user?.email,
        displayName: user?.displayName,
      })
    );
    setRegWizardStep(1);
    setRegErrors({});
    setRegDraftSavedAt(null);
    setBanner(null);
  };

  const handleRegWizardNext = () => {
    const check = validateRegistrationWizardStep(regWizardStep, regForm, {
      submitForVerificationImmediately: true,
    });
    if (!check.valid) {
      setRegErrors(check.errors);
      return;
    }
    setRegErrors({});
    const nextStep = Math.min(3, regWizardStep + 1) as RegistrationWizardStep;
    handleSaveRegDraftLocally(nextStep);
    setRegWizardStep(nextStep);
  };

  const handleRegWizardBack = () => {
    setRegErrors({});
    setRegWizardStep(
      (prev) => Math.max(1, prev - 1) as RegistrationWizardStep
    );
  };

  const handleRegWizardJump = (targetStep: RegistrationWizardStep) => {
    if (targetStep === regWizardStep) return;
    if (targetStep < regWizardStep) {
      setRegErrors({});
      setRegWizardStep(targetStep);
      return;
    }
    for (let s = 1; s < targetStep; s += 1) {
      const check = validateRegistrationWizardStep(
        s as RegistrationWizardStep,
        regForm,
        { submitForVerificationImmediately: true }
      );
      if (!check.valid) {
        setRegErrors(check.errors);
        setRegWizardStep(s as RegistrationWizardStep);
        return;
      }
    }
    setRegErrors({});
    handleSaveRegDraftLocally(targetStep);
    setRegWizardStep(targetStep);
  };

  const handleRegisterOrganization = async (
    e: React.FormEvent,
    submitImmediately: boolean
  ) => {
    e.preventDefault();
    if (isSubmittingOrg) return;
    setRegErrors({});
    if (!user?.emailVerified) {
      openAuthModal({ mode: 'login' });
      return;
    }
    const validation = registerOrganizationAccount({
      input: {
        ...regForm,
        submitForVerificationImmediately: submitImmediately,
      },
      creatorUser: {
        uid: user.uid,
        email: user.email || '',
        displayName: user.displayName,
      },
      existingOrganizations: [],
    });
    if (!validation.success) {
      const nextErrors = validation.errors || {
        form: 'Please complete all required organization fields before submitting.',
      };
      setRegErrors(nextErrors);
      const earliestStep = findEarliestStepWithErrors(nextErrors);
      if (earliestStep && earliestStep !== regWizardStep) {
        setRegWizardStep(earliestStep);
      }
      return;
    }
    setIsSubmittingOrg(true);
    try {
      const result = await mutateWorkspace('/api/v1/organizations', {
        ...regForm,
        submitForVerificationImmediately: submitImmediately,
      });
      if (typeof window !== 'undefined') {
        clearOrgRegistrationDraftFromStorage(window.localStorage, user.uid);
      }
      setRegDraftSavedAt(null);
      setActiveOrgId(result.organizationId);
      showBanner(
        'success',
        submitImmediately
          ? 'Organization submitted for moderator verification. Your workspace is ready for preparing drafts while review is pending.'
          : 'Organization draft saved. You can complete verification details anytime from your workspace.'
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Registration failed.';
      setRegErrors({ form: message });
      showBanner('error', message);
    } finally {
      setIsSubmittingOrg(false);
    }
  };

  const handleLoadSubmissionForEdit = (
    sub: OrganizationOpportunitySubmission
  ) => {
    setEditingSubmissionId(sub.id);
    setOppForm({ ...sub });
    setOppDegreesText(sub.eligibleDegrees.join(', '));
    setOppBranchesText(sub.eligibleBranches.join(', '));
    setOppBatchesText(sub.eligibleBatches.join(', '));
    setOppSkillsText(sub.requiredSkills.join(', '));
    setOppTagsText(sub.tags.join(', '));
    setOppDocumentsText((sub.requiredDocuments || []).join(', '));
    setOppErrors({});
    setWizardStep(1);
    setActiveTab('create_opportunity');
  };

  const handleStartNewOpportunity = () => {
    if (!activeOrganization) return;
    setEditingSubmissionId(null);
    setOppForm(emptyOpportunityDraft());
    setOppDegreesText('');
    setOppBranchesText('');
    setOppBatchesText('');
    setOppSkillsText('');
    setOppTagsText('');
    setOppDocumentsText('');
    setOppErrors({});
    setWizardStep(1);
    setActiveTab('create_opportunity');
  };

  const handleSaveOrSubmitOpportunity = async (
    targetAction: 'save_draft' | 'submit_for_review'
  ) => {
    if (!activeOrganization || !user?.uid || !user?.email || isSavingOpp) return;
    setOppErrors({});

    const studioCheck = validateOpportunityStudioDraft({
      form: oppForm,
      degreesText: oppDegreesText,
      branchesText: oppBranchesText,
      batchesText: oppBatchesText,
      skillsText: oppSkillsText,
      tagsText: oppTagsText,
      documentsText: oppDocumentsText,
    });

    if (!studioCheck.valid) {
      setOppErrors(studioCheck.errors);
      if (
        studioCheck.earliestErrorStep &&
        studioCheck.earliestErrorStep !== wizardStep
      ) {
        setWizardStep(studioCheck.earliestErrorStep);
      }
      showBanner(
        'error',
        studioCheck.errors.form ||
          'Please resolve the highlighted validation issues before continuing.'
      );
      return;
    }

    const existingSub = editingSubmissionId
      ? submissions.find((s) => s.id === editingSubmissionId) || null
      : null;
    const existingOpp = editingSubmissionId
      ? allOpportunities.find((o) => o.id === editingSubmissionId) || null
      : null;

    const result = saveOrSubmitOrganizationOpportunity({
      organization: activeOrganization,
      actorUser: { uid: user.uid, email: user.email },
      memberships,
      input: {
        ...oppForm,
        eligibleDegrees: studioCheck.parsed.eligibleDegrees,
        eligibleBranches: studioCheck.parsed.eligibleBranches,
        eligibleBatches: studioCheck.parsed.eligibleBatches,
        requiredSkills: studioCheck.parsed.requiredSkills,
        tags: studioCheck.parsed.tags,
        requiredDocuments: studioCheck.parsed.requiredDocuments,
      },
      targetAction,
      existingSubmission: existingSub,
      existingOpportunityRecord: existingOpp,
      allOpportunities,
    });

    if (
      !result.success ||
      !result.submission ||
      !result.canonicalOpportunity
    ) {
      const nextErrors = result.errors || {
        form: 'Please fix the validation errors.',
      };
      setOppErrors(nextErrors);
      const earliestStep = findEarliestOpportunityStepWithErrors(nextErrors);
      if (earliestStep && earliestStep !== wizardStep) {
        setWizardStep(earliestStep);
      }
      showBanner(
        'error',
        nextErrors.form ||
          'Please complete all required opportunity fields before proceeding.'
      );
      return;
    }

    setIsSavingOpp(true);
    try {
      await mutateWorkspace(
        '/api/v1/organizations/' +
          encodeURIComponent(activeOrganization.id) +
          '/opportunities',
        {
          ...result.submission,
          action: targetAction,
          ...(editingSubmissionId ? { recordId: editingSubmissionId } : {}),
        }
      );
      showBanner(
        'success',
        targetAction === 'submit_for_review'
          ? 'Opportunity submitted for moderation review. Moderators will verify details before publication.'
          : 'Opportunity draft saved to your organization workspace.'
      );
      setActiveTab('submissions');
    } catch (error) {
      showBanner(
        'error',
        error instanceof Error
          ? error.message
          : 'Opportunity could not be saved.'
      );
    } finally {
      setIsSavingOpp(false);
    }
  };

  const handleQuickSubmitSubmissionForReview = async (
    sub: OrganizationOpportunitySubmission
  ) => {
    if (
      !activeOrganization ||
      !activeMembership ||
      !user?.uid ||
      !user?.email ||
      submittingSubmissionId
    ) {
      return;
    }

    if (
      !hasOrganizationPermission(
        activeMembership.role,
        'submit_opportunity_for_review'
      )
    ) {
      showBanner(
        'error',
        'Your current workspace role does not have permission to submit opportunities for moderation.'
      );
      return;
    }

    const activeVerifInfo =
      VERIFICATION_STATUS_EXPLANATIONS[activeOrganization.verificationStatus];
    if (!activeVerifInfo.canSubmitOpportunities) {
      showBanner(
        'error',
        'Complete organization verification before submitting opportunities for moderation.'
      );
      setActiveTab('verification');
      return;
    }

    const studioCheck = validateOpportunityStudioDraft({
      form: sub,
      degreesText: (sub.eligibleDegrees || []).join(', '),
      branchesText: (sub.eligibleBranches || []).join(', '),
      batchesText: (sub.eligibleBatches || []).join(', '),
      skillsText: (sub.requiredSkills || []).join(', '),
      tagsText: (sub.tags || []).join(', '),
      documentsText: (sub.requiredDocuments || []).join(', '),
    });

    if (!studioCheck.valid) {
      handleLoadSubmissionForEdit(sub);
      setOppErrors(studioCheck.errors);
      if (studioCheck.earliestErrorStep) {
        setWizardStep(studioCheck.earliestErrorStep);
      }
      showBanner(
        'error',
        studioCheck.errors.form ||
          'Complete the highlighted required fields in the Opportunity Studio before submitting for moderation.'
      );
      return;
    }

    const existingOpp =
      allOpportunities.find((o) => o.id === sub.id) || null;
    const result = saveOrSubmitOrganizationOpportunity({
      organization: activeOrganization,
      actorUser: { uid: user.uid, email: user.email },
      memberships,
      input: {
        ...sub,
        eligibleDegrees: studioCheck.parsed.eligibleDegrees,
        eligibleBranches: studioCheck.parsed.eligibleBranches,
        eligibleBatches: studioCheck.parsed.eligibleBatches,
        requiredSkills: studioCheck.parsed.requiredSkills,
        tags: studioCheck.parsed.tags,
        requiredDocuments: studioCheck.parsed.requiredDocuments,
      },
      targetAction: 'submit_for_review',
      existingSubmission: sub,
      existingOpportunityRecord: existingOpp,
      allOpportunities,
    });

    if (
      !result.success ||
      !result.submission ||
      !result.canonicalOpportunity
    ) {
      handleLoadSubmissionForEdit(sub);
      const nextErrors = result.errors || {
        form: 'Please fix the highlighted validation errors before submitting.',
      };
      setOppErrors(nextErrors);
      const earliestStep = findEarliestOpportunityStepWithErrors(nextErrors);
      if (earliestStep) {
        setWizardStep(earliestStep);
      }
      showBanner(
        'error',
        nextErrors.form ||
          'Please resolve the remaining opportunity fields before submitting for review.'
      );
      return;
    }

    setSubmittingSubmissionId(sub.id);
    try {
      await mutateWorkspace(
        '/api/v1/organizations/' +
          encodeURIComponent(activeOrganization.id) +
          '/opportunities',
        {
          ...result.submission,
          action: 'submit_for_review',
          recordId: sub.id,
        }
      );
      showBanner(
        'success',
        `Submitted "${sub.title}" for moderator review while preserving stable ID ${sub.id}.`
      );
    } catch (error) {
      showBanner(
        'error',
        error instanceof Error
          ? error.message
          : 'Opportunity could not be submitted for review.'
      );
    } finally {
      setSubmittingSubmissionId(null);
    }
  };

  const handleSaveProfileChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrganization || !user?.uid || !user?.email || isSavingProfile) {
      return;
    }

    if (
      profileDraft.logoUrl.trim() &&
      !isSafeOrganizationHttpUrl(profileDraft.logoUrl)
    ) {
      showBanner(
        'error',
        'Organization logo URL must be a valid http:// or https:// URL.'
      );
      return;
    }

    const res = updateOrganizationProfileByMember({
      organization: activeOrganization,
      updates: profileDraft,
      actorUser: { uid: user.uid, email: user.email },
      memberships,
    });

    if (!res.success || !res.updatedOrganization) {
      showBanner('error', res.error || 'Could not update organization profile.');
      return;
    }

    setIsSavingProfile(true);
    try {
      await mutateWorkspace(
        '/api/v1/organizations/' +
          encodeURIComponent(activeOrganization.id) +
          '/profile',
        { ...profileDraft, action: 'profile' }
      );
      showBanner(
        'success',
        res.triggeredReverification
          ? 'Organization profile saved. Because legal identity or official website changed, verification moved to Pending Verification for moderator re-review.'
          : 'Organization profile saved. Your current verification status remains intact.'
      );
    } catch (error) {
      showBanner(
        'error',
        error instanceof Error ? error.message : 'Profile update failed.'
      );
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleStartNewCampaign = () => {
    setEditingCampaignId(null);
    setCampaignErrors({});
    setCampaignForm(createEmptyCampaignDraft());
    setCampaignStudioStep(1);
    setCampaignOppSearch('');
    setShowCampaignStudio(true);
  };

  const handleLoadCampaignForEdit = (camp: OrganizationCampaignRecord) => {
    if (!isCampaignEditableByTenant(camp)) {
      showBanner(
        'error',
        `Campaign "${camp.title}" is ${camp.status} and cannot be edited directly. Contact moderation if an approved campaign requires changes.`
      );
      return;
    }
    setEditingCampaignId(camp.id);
    setCampaignErrors({});
    setCampaignForm(createCampaignDraftFromRecord(camp));
    setCampaignStudioStep(1);
    setCampaignOppSearch('');
    setShowCampaignStudio(true);
  };

  const handleCancelCampaignEdit = () => {
    setEditingCampaignId(null);
    setCampaignErrors({});
    setCampaignForm(createEmptyCampaignDraft());
    setCampaignStudioStep(1);
    setCampaignOppSearch('');
    setShowCampaignStudio(false);
  };

  const handleCreateCampaign = async (
    targetAction: 'save_draft' | 'submit_for_review'
  ) => {
    if (!activeOrganization || !user?.uid || !user?.email || isSavingCampaign) return;
    setCampaignErrors({});

    const existingCampaign = editingCampaignId
      ? orgCampaigns.find((c) => c.id === editingCampaignId) || null
      : null;

    const normalizedPayload: CampaignDraftInput = {
      ...campaignForm,
      recurrenceCadence: campaignForm.isRecurringProgram
        ? campaignForm.recurrenceCadence
        : 'One-time',
    };

    const res = createOrUpdateOrganizationCampaign({
      organization: activeOrganization,
      actorUser: { uid: user.uid, email: user.email },
      memberships,
      input: normalizedPayload,
      targetAction,
      existingCampaign,
      organizationSubmissions: orgSubmissions,
    });

    if (!res.success || !res.campaign) {
      const nextErrors = res.errors || {
        form: 'Please fix the campaign validation errors.',
      };
      setCampaignErrors(nextErrors);
      const earliestStep = findEarliestCampaignStepWithErrors(nextErrors);
      if (earliestStep) {
        setCampaignStudioStep(earliestStep);
      }
      return;
    }

    setIsSavingCampaign(true);
    try {
      await mutateWorkspace(
        '/api/v1/organizations/' +
          encodeURIComponent(activeOrganization.id) +
          '/campaigns',
        {
          ...normalizedPayload,
          action: targetAction,
          ...(existingCampaign ? { recordId: existingCampaign.id } : {}),
        }
      );
      showBanner(
        'success',
        targetAction === 'submit_for_review'
          ? existingCampaign
            ? 'Updated campaign submitted for moderator review. Public visibility remains off until approved.'
            : 'Campaign submitted for moderator review. Public visibility remains off until approved.'
          : existingCampaign
            ? 'Campaign draft updated.'
            : 'Campaign draft saved.'
      );
      setEditingCampaignId(null);
      setCampaignForm(createEmptyCampaignDraft());
      setCampaignStudioStep(1);
      setCampaignOppSearch('');
      setShowCampaignStudio(false);
    } catch (error) {
      showBanner(
        'error',
        error instanceof Error ? error.message : 'Campaign could not be saved.'
      );
    } finally {
      setIsSavingCampaign(false);
    }
  };

  const handleQuickSubmitCampaignForReview = async (
    camp: OrganizationCampaignRecord
  ) => {
    if (!activeOrganization || !user?.uid || !user?.email || submittingCampaignId !== null) return;
    const draft = createCampaignDraftFromRecord(camp);
    const res = createOrUpdateOrganizationCampaign({
      organization: activeOrganization,
      actorUser: { uid: user.uid, email: user.email },
      memberships,
      input: draft,
      targetAction: 'submit_for_review',
      existingCampaign: camp,
      organizationSubmissions: orgSubmissions,
    });

    if (!res.success || !res.campaign) {
      setEditingCampaignId(camp.id);
      setCampaignForm(draft);
      setCampaignErrors(
        res.errors || {
          form: 'Complete the required campaign details before submitting for review.',
        }
      );
      setCampaignStudioStep(
        findEarliestCampaignStepWithErrors(res.errors || {}) || 1
      );
      setShowCampaignStudio(true);
      return;
    }

    setSubmittingCampaignId(camp.id);
    try {
      await mutateWorkspace(
        '/api/v1/organizations/' +
          encodeURIComponent(activeOrganization.id) +
          '/campaigns',
        {
          ...draft,
          action: 'submit_for_review',
          recordId: camp.id,
        }
      );
      showBanner(
        'success',
        `"${camp.title}" submitted for EligibleIQ moderator review.`
      );
    } catch (error) {
      showBanner(
        'error',
        error instanceof Error
          ? error.message
          : 'Campaign submission failed.'
      );
    } finally {
      setSubmittingCampaignId(null);
    }
  };

  const handleSendTeamInvite = async (
    e: React.FormEvent,
    overrideRole?: OrganizationMemberRole
  ) => {
    e.preventDefault();
    if (!activeOrganization || !user?.emailVerified || teamActionBusyId !== null) return;
    const roleToAssign = overrideRole || inviteRole;
    setTeamActionBusyId('invite');
    try {
      await mutateWorkspace('/api/v1/organizations/' + encodeURIComponent(activeOrganization.id) + '/memberships', { action: 'invite', invitedEmail: inviteEmail, assignedRole: roleToAssign });
      setInviteEmail('');
      showBanner('success', 'Invitation created. It will appear for the invited verified email when they sign in. No external email has been sent.');
    } catch (error) {
      showBanner('error', error instanceof Error ? error.message : 'Invitation failed.');
    } finally {
      setTeamActionBusyId(null);
    }
  };

  const handleAcceptInvitation = async (inv: OrganizationInvitationRecord) => {
    if (!user?.emailVerified || teamActionBusyId !== null) return;
    setTeamActionBusyId(`accept_${inv.id}`);
    try {
      await mutateWorkspace('/api/v1/organizations/' + encodeURIComponent(inv.organizationId) + '/memberships', { action: 'accept', invitationId: inv.id });
      setActiveOrgId(inv.organizationId);
      showBanner('success', 'Organization membership confirmed.');
    } catch (error) {
      showBanner('error', error instanceof Error ? error.message : 'Invitation acceptance failed.');
    } finally {
      setTeamActionBusyId(null);
    }
  };

  const handleRevokeInvitation = async (inv: OrganizationInvitationRecord) => {
    if (!activeOrganization || !user?.emailVerified || teamActionBusyId !== null) return;
    setTeamActionBusyId(`revoke_${inv.id}`);
    try {
      await mutateWorkspace('/api/v1/organizations/' + encodeURIComponent(activeOrganization.id) + '/memberships', { action: 'revoke_invitation', invitationId: inv.id });
      showBanner('success', `Revoked pending invitation for ${inv.invitedEmail}.`);
    } catch (error) {
      showBanner('error', error instanceof Error ? error.message : 'Invitation revocation failed.');
    } finally {
      setTeamActionBusyId(null);
    }
  };

  const handleMemberRoleUpdate = async (memberId: string, newRoleOrRevoke: OrganizationMemberRole | 'revoke') => {
    if (!activeOrganization || !user?.emailVerified || teamActionBusyId !== null) return;
    setTeamActionBusyId(`member_${memberId}`);
    try {
      await mutateWorkspace('/api/v1/organizations/' + encodeURIComponent(activeOrganization.id) + '/memberships', { action: 'update', memberId, newRole: newRoleOrRevoke });
      showBanner('success', 'Membership change saved.');
    } catch (error) {
      showBanner('error', error instanceof Error ? error.message : 'Role change failed.');
    } finally {
      setTeamActionBusyId(null);
    }
  };

  const handleAddVerificationDoc = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrganization || !user?.uid || !user?.email) return;
    const res = validateVerificationDocumentUpload({
      organizationId: activeOrganization.id,
      fileName: docForm.fileName,
      mimeType: docForm.mimeType,
      fileSizeBytes: docForm.fileSizeBytes,
      documentCategory: docForm.documentCategory,
      referenceCodeOrSummary: docForm.referenceCodeOrSummary,
      actorUser: { uid: user.uid, email: user.email },
      memberships,
    });
    if (!res.valid || !res.documentRecord) {
      showBanner('error', res.error || 'Invalid document metadata.');
      return;
    }
    showBanner('error', 'Private document persistence is not yet available. No document has been uploaded.');
  };

  const handleSubmitVerificationResponse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrganization || !user?.uid || !user?.email || teamActionBusyId !== null) return;
    const res = submitOrRespondOrganizationVerification({
      organization: activeOrganization,
      actorUser: { uid: user.uid, email: user.email },
      memberships,
      authorityProofSummary: verifAuthorityText,
      responseNotes: verifResponseText,
    });
    if (!res.success || !res.updatedOrganization) {
      showBanner('error', res.error || 'Could not submit verification update.');
      return;
    }
    setTeamActionBusyId('verification_response');
    try {
      await mutateWorkspace('/api/v1/organizations/' + encodeURIComponent(activeOrganization.id) + '/profile', { action: 'verification', authorityProofSummary: verifAuthorityText, responseNotes: verifResponseText });
      setVerifResponseText('');
      showBanner('success', 'Verification information submitted.');
    } catch (error) {
      showBanner('error', error instanceof Error ? error.message : 'Verification update failed.');
    } finally {
      setTeamActionBusyId(null);
    }
  };

  // ============================================================================
  // VIEW 1: PUBLIC ORGANIZATION PROFILE (`/organizations/[slug]`) — D05.06
  // ============================================================================
  if (mode === 'public_profile') {
    const publicView = initialPublicProfile;
    const publishedOpportunities = publicView
      ? getPublicProfilePublishedOpportunities(publicView)
      : [];
    const approvedCampaigns = publicView
      ? getPublicProfileApprovedCampaigns(publicView)
      : [];
    const safeLogoUrl =
      publicView?.logoUrl && isSafeOrganizationHttpUrl(publicView.logoUrl)
        ? publicView.logoUrl
        : undefined;
    const safeWebsiteUrl =
      publicView?.officialWebsite &&
      isSafeOrganizationHttpUrl(publicView.officialWebsite)
        ? publicView.officialWebsite
        : '';
    const websiteHost = formatOfficialWebsiteHost(safeWebsiteUrl);

    return (
      <div className="support-workspace min-h-screen flex flex-col">
        <a href="#main-content" className="eiq-skip-link">
          Skip to main content
        </a>
        <header className="support-header sticky top-0 z-30 border-b border-[var(--sw-border)] bg-[var(--sw-surface)]/95 backdrop-blur px-3 sm:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <Link
              href="/organizations"
              className="inline-flex items-center gap-1.5 min-h-[44px] px-1 text-xs font-semibold text-[var(--sw-muted)] hover:text-[var(--sw-ink)] whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Organizations Directory</span>
              <span className="sm:hidden">Directory</span>
            </Link>
            <span className="text-[var(--sw-border)]">|</span>
            <Link href="/" className="flex items-center min-h-[44px] shrink-0">
              <BrandLogo size="sm" showWordmark={true} />
            </Link>
          </div>
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <ThemeToggle />
            <Link
              href="/organization"
              className="px-3 sm:px-3.5 min-h-[44px] inline-flex items-center rounded-xl bg-[var(--sw-action)] text-white text-xs font-semibold hover:opacity-95 whitespace-nowrap shrink-0"
            >
              <span className="hidden min-[400px]:inline">Organization Portal</span>
              <span className="min-[400px]:hidden">Portal</span>
            </Link>
          </div>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className={`${orgStyles.publicOrgShell} focus:outline-none`}
          data-testid="d05-public-organization-profile"
        >
          {!publicView ? (
            <ExperienceState
              kind={
                publicDataUnavailable
                  ? isOffline
                    ? 'offline'
                    : 'unavailable'
                  : 'not-found'
              }
              variant="page"
              headingLevel="h1"
              eyebrow="Verified Organizations"
              title={
                publicDataUnavailable
                  ? isOffline
                    ? 'Offline connection'
                    : 'Organization Directory Temporarily Unavailable'
                  : 'Organization Profile Not Available'
              }
              description={
                publicDataUnavailable
                  ? 'The verified organization directory cannot be reached right now. Please try again shortly.'
                  : 'This organization profile either does not exist or is not currently available for public viewing.'
              }
              actionHref="/organizations"
              actionLabel="Browse Partner Organizations"
              onRetry={
                publicDataUnavailable
                  ? () => window.location.reload()
                  : undefined
              }
              retryLabel="Retry"
            />
          ) : (
            <>
              {/* Hero Banner & Authoritative Public Identity Card */}
              <motion.section
                initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                className={orgStyles.publicOrgHeroCard}
              >
                <div className={orgStyles.publicOrgBanner}>
                  <OrgProfileBannerArtwork
                    organizationType={publicView.organizationType}
                    isVerified={Boolean(publicView.isVerified)}
                  />
                </div>

                <div className={orgStyles.publicOrgHeroBody}>
                  <div className={orgStyles.publicOrgLogoRow}>
                    <OrgLogoEmblem
                      displayName={publicView.displayName}
                      logoUrl={safeLogoUrl}
                      initials={getOrganizationInitials(publicView.displayName)}
                      className={orgStyles.publicOrgLogoFrame}
                    />

                    <div className={orgStyles.publicOrgPrimaryActions}>
                      {safeWebsiteUrl && (
                        <a
                          href={safeWebsiteUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={orgStyles.publicOrgWebsiteBtn}
                        >
                          <Globe className="w-4 h-4" />
                          <span>
                            {websiteHost ? websiteHost : 'Official Website'}
                          </span>
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      )}
                    </div>
                  </div>

                  <div className={orgStyles.publicOrgIdentityBlock}>
                    <div className={orgStyles.publicOrgTitleLine}>
                      <h1 className={orgStyles.publicOrgTitle}>
                        {publicView.displayName}
                      </h1>
                      {publicView.isVerified ? (
                        <span className={orgStyles.verifiedCrest}>
                          <ShieldCheck
                            className="w-4 h-4 shrink-0"
                            aria-hidden="true"
                          />
                          <span>Verified Organization</span>
                        </span>
                      ) : (
                        <span className={orgStyles.unverifiedCrest}>
                          <ShieldAlert
                            className="w-4 h-4 shrink-0"
                            aria-hidden="true"
                          />
                          <span>Verification Not Active</span>
                        </span>
                      )}
                    </div>

                    <div className={orgStyles.publicOrgMetaStrip}>
                      <span className={orgStyles.publicOrgMetaStrong}>
                        {publicView.organizationType}
                      </span>
                      {publicView.industryDomain && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{publicView.industryDomain}</span>
                        </>
                      )}
                      {publicView.publicLocation && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{publicView.publicLocation}</span>
                        </>
                      )}
                      {publicView.verifiedDate && publicView.isVerified && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Verified {publicView.verifiedDate}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </motion.section>

              {/* Concise Introduction & Verified Public Contact Details */}
              <section className={orgStyles.publicOrgOverviewGrid}>
                <div className={orgStyles.publicOrgAboutCard}>
                  <span className={orgStyles.publicOrgSectionEyebrow}>
                    About this organization
                  </span>
                  <p className={orgStyles.publicOrgAboutCopy}>
                    {publicView.description ||
                      `${publicView.displayName} publishes structured student opportunities and programs on EligibleIQ.`}
                  </p>
                  <p className={orgStyles.publicOrgTrustNote}>
                    {publicView.isVerified
                      ? 'Verified badges are issued only after EligibleIQ moderators review official domain and institutional authority evidence. Private representative contacts and internal verification files are never exposed publicly.'
                      : 'Only publicly approved profile details are shown here. Private representative details and internal review records are never displayed.'}
                  </p>
                </div>

                <div className={orgStyles.publicOrgFactsCard}>
                  <span className={orgStyles.publicOrgSectionEyebrow}>
                    Public contact &amp; details
                  </span>
                  <dl className={orgStyles.publicOrgFactsList}>
                    {safeWebsiteUrl && (
                      <div className={orgStyles.publicOrgFactRow}>
                        <dt>Official Website</dt>
                        <dd>
                          <a
                            href={safeWebsiteUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={orgStyles.publicOrgFactLink}
                          >
                            <span>{websiteHost || safeWebsiteUrl}</span>
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          </a>
                        </dd>
                      </div>
                    )}

                    <div className={orgStyles.publicOrgFactRow}>
                      <dt>Public Contact</dt>
                      <dd>
                        {publicView.publicContactInfo ||
                          'Listed on official website'}
                      </dd>
                    </div>

                    {publicView.publicLocation && (
                      <div className={orgStyles.publicOrgFactRow}>
                        <dt>Location</dt>
                        <dd>{publicView.publicLocation}</dd>
                      </div>
                    )}

                    {publicView.foundedYear && (
                      <div className={orgStyles.publicOrgFactRow}>
                        <dt>Founded</dt>
                        <dd>{publicView.foundedYear}</dd>
                      </div>
                    )}

                    {publicView.organizationSize && (
                      <div className={orgStyles.publicOrgFactRow}>
                        <dt>Organization Scale</dt>
                        <dd>{publicView.organizationSize}</dd>
                      </div>
                    )}
                  </dl>
                </div>
              </section>

              {/* Active Published Opportunities */}
              <section className={orgStyles.publicOrgSection}>
                <div className={orgStyles.publicOrgSectionHeader}>
                  <h2 className={orgStyles.publicOrgSectionTitle}>
                    Active Opportunities ({publishedOpportunities.length})
                  </h2>
                  <p className={orgStyles.publicOrgSectionSub}>
                    Published and moderator-reviewed listings currently open for
                    students
                  </p>
                </div>

                {publishedOpportunities.length === 0 ? (
                  <ExperienceState
                    kind="empty"
                    variant="inline"
                    title="No published opportunities currently open"
                    description={`No moderator-reviewed opportunities are currently open for ${publicView.displayName}.`}
                    secondaryActionHref="/"
                    secondaryActionLabel="Browse Student Catalogue"
                  />
                ) : (
                  <div className={orgStyles.publicOrgCardsGrid}>
                    {publishedOpportunities.map((opp) => (
                      <article
                        key={opp.id}
                        className={orgStyles.publicOrgOppCard}
                      >
                        <div className="space-y-3">
                          <div className={orgStyles.publicOrgOppTop}>
                            <div className={orgStyles.publicOrgOppArt}>
                              <OrgOpportunityCategoryArtwork
                                category={opp.category}
                              />
                            </div>
                            <div className="min-w-0">
                              <div className={orgStyles.publicOrgCardMeta}>
                                {opp.category}
                                {opp.classification
                                  ? ` · ${opp.classification}`
                                  : ''}{' '}
                                · {opp.workMode}
                              </div>
                              <h3 className={orgStyles.publicOrgCardTitle}>
                                {opp.title}
                              </h3>
                            </div>
                          </div>

                          <p className={orgStyles.publicOrgCardSummary}>
                            {opp.summary}
                          </p>

                          <div className={orgStyles.publicOrgCardMeta}>
                            {opp.location} · Deadline:{' '}
                            <strong className="font-mono text-[var(--sw-ink)]">
                              {opp.deadline}
                            </strong>
                          </div>
                        </div>

                        <div className={orgStyles.publicOrgCardFooter}>
                          <span className={orgStyles.publicOrgCompText}>
                            {opp.compensation}
                          </span>
                          <div className={orgStyles.publicOrgCardLinks}>
                            <Link
                              href={`/opportunities/${encodeURIComponent(opp.id)}`}
                              className={orgStyles.publicOrgTextLink}
                            >
                              View Details
                            </Link>
                            {isSafeOrganizationHttpUrl(opp.officialUrl) && (
                              <a
                                href={opp.officialUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={orgStyles.publicOrgTextLink}
                              >
                                <span>Official Link</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>

              {/* Approved Programs & Campaigns */}
              <section className={orgStyles.publicOrgSection}>
                <div className={orgStyles.publicOrgSectionHeader}>
                  <h2 className={orgStyles.publicOrgSectionTitle}>
                    Approved Programs &amp; Campaigns ({approvedCampaigns.length}
                    )
                  </h2>
                  <p className={orgStyles.publicOrgSectionSub}>
                    Curated hiring drives, fellowship seasons, and institutional
                    programs
                  </p>
                </div>

                {approvedCampaigns.length === 0 ? (
                  <ExperienceState
                    kind="empty"
                    variant="inline"
                    title="No public programs or campaigns active"
                    description={`No public programs or seasonal campaigns are currently active for ${publicView.displayName}.`}
                  />
                ) : (
                  <div className={orgStyles.publicOrgCardsGrid}>
                    {approvedCampaigns.map((camp) => (
                      <article
                        key={camp.id}
                        className={orgStyles.publicOrgCampaignCard}
                      >
                        <div className="space-y-2.5">
                          <div className={orgStyles.publicOrgCardMeta}>
                            {camp.campaignType} · Window:{' '}
                            <strong className="font-mono text-[var(--sw-ink)]">
                              {camp.startDate} to {camp.endDate}
                            </strong>
                          </div>
                          <h3 className={orgStyles.publicOrgCardTitle}>
                            {camp.title}
                          </h3>
                          <p className={orgStyles.publicOrgCardSummary}>
                            {camp.description}
                          </p>
                        </div>

                        <div className={orgStyles.publicOrgCardFooter}>
                          <span className={orgStyles.publicOrgCardMeta}>
                            {camp.associatedOpportunityIds.length} linked{' '}
                            {camp.associatedOpportunityIds.length === 1
                              ? 'opportunity'
                              : 'opportunities'}
                          </span>
                          <div className={orgStyles.publicOrgCardLinks}>
                            <Link
                              href={`/campaigns/${encodeURIComponent(camp.slug)}`}
                              className={orgStyles.publicOrgTextLink}
                            >
                              Explore Program
                            </Link>
                            {isSafeOrganizationHttpUrl(
                              camp.officialCampaignUrl
                            ) && (
                              <a
                                href={camp.officialCampaignUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={orgStyles.publicOrgTextLink}
                              >
                                <span>Official Portal</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </main>
        <PublicSiteFooter />
      </div>
    );
  }

  // ============================================================================
  // VIEW 2: PUBLIC CAMPAIGN LANDING PAGE (`/campaigns/[slug]`) (D05.07)
  // ============================================================================
  if (mode === 'public_campaign') {
    const campaignPage = initialPublicCampaign;
    const timeline = campaignPage
      ? buildCampaignTimelineView(campaignPage.campaign)
      : null;
    const safeCampaignUrl =
      campaignPage &&
      isSafeOrganizationHttpUrl(campaignPage.campaign.officialCampaignUrl)
        ? campaignPage.campaign.officialCampaignUrl
        : null;
    const hasPrepInfo = Boolean(
      campaignPage?.campaign.preparationInformation?.trim()
    );
    const hasAppInstructions = Boolean(
      campaignPage?.campaign.applicationInstructions?.trim()
    );

    return (
      <div className="support-workspace min-h-screen flex flex-col">
        <a href="#main-content" className="eiq-skip-link">
          Skip to main content
        </a>
        <header className="support-header sticky top-0 z-30 border-b border-[var(--sw-border)] bg-[var(--sw-surface)]/95 backdrop-blur px-3 sm:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <Link
              href="/organizations"
              className="inline-flex items-center gap-1.5 min-h-[44px] px-1 text-xs font-semibold text-[var(--sw-muted)] hover:text-[var(--sw-ink)] whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">
                Campaigns &amp; Organizations
              </span>
              <span className="sm:hidden">Organizations</span>
            </Link>
            <span className="text-[var(--sw-border)]">|</span>
            <Link href="/" className="flex items-center min-h-[44px] shrink-0">
              <BrandLogo size="sm" showWordmark={true} />
            </Link>
          </div>
          <ThemeToggle />
        </header>

        <main id="main-content" tabIndex={-1} className={`${orgStyles.publicCampaignShell} focus:outline-none`}>
          {!campaignPage ? (
            <ExperienceState
              kind={
                publicDataUnavailable
                  ? isOffline
                    ? 'offline'
                    : 'unavailable'
                  : 'not-found'
              }
              variant="page"
              headingLevel="h1"
              eyebrow="Partner Campaigns"
              title={
                publicDataUnavailable
                  ? isOffline
                    ? 'Offline connection'
                    : 'Campaign Directory Temporarily Unavailable'
                  : 'Campaign Page Unavailable'
              }
              description={
                publicDataUnavailable
                  ? 'Published campaign listings are temporarily unavailable. Please try again shortly.'
                  : 'This campaign is either not yet approved for public display or has been archived.'
              }
              actionHref="/organizations"
              actionLabel="Return to Organizations Portal"
              onRetry={
                publicDataUnavailable
                  ? () => window.location.reload()
                  : undefined
              }
              retryLabel="Retry"
            />
          ) : (
            <>
              <motion.section
                initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.32 }}
                className={orgStyles.publicCampaignHeroCard}
              >
                <div className={orgStyles.publicCampaignHeroGrid}>
                  <div className="min-w-0">
                    <div className={orgStyles.publicCampaignEyebrowRow}>
                      <span>{campaignPage.campaign.campaignType}</span>
                      {campaignPage.campaign.isRecurringProgram && (
                        <>
                          <span
                            className={orgStyles.publicCampaignEyebrowSep}
                            aria-hidden="true"
                          >
                            /
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Repeat className="w-3.5 h-3.5" />
                            <span>
                              {campaignPage.campaign.recurrenceCadence
                                ? `${campaignPage.campaign.recurrenceCadence} Recurring Program`
                                : 'Recurring Program'}
                            </span>
                          </span>
                        </>
                      )}
                    </div>

                    <h1 className={orgStyles.publicCampaignTitle}>
                      {campaignPage.campaign.title}
                    </h1>

                    <p className={orgStyles.publicCampaignDesc}>
                      {campaignPage.campaign.description}
                    </p>

                    <div className={orgStyles.publicCampaignOrgRow}>
                      <span>Hosted by</span>
                      {campaignPage.organizationPublicView ? (
                        <Link
                          href={`/organizations/${campaignPage.organizationPublicView.slug}`}
                          className={orgStyles.publicCampaignOrgLink}
                        >
                          <Building2 className="w-4 h-4 text-[var(--sw-accent)]" />
                          <span>
                            {campaignPage.organizationPublicView.displayName}
                          </span>
                        </Link>
                      ) : (
                        <span className="font-semibold text-[var(--sw-ink)]">
                          {campaignPage.campaign.organizationName}
                        </span>
                      )}
                      {campaignPage.organizationPublicView?.isVerified && (
                        <span className={orgStyles.publicCampaignVerifiedTag}>
                          <ShieldCheck className="w-4 h-4" />
                          <span>Verified Organization</span>
                        </span>
                      )}
                    </div>

                    {timeline && (timeline.windowStart || timeline.windowEnd) && (
                      <div className={orgStyles.publicCampaignWindowBar}>
                        {timeline.windowStart && (
                          <div className={orgStyles.publicCampaignWindowItem}>
                            <span className={orgStyles.publicCampaignWindowLabel}>
                              Campaign Opens
                            </span>
                            <span className={orgStyles.publicCampaignWindowValue}>
                              {timeline.windowStart}
                            </span>
                          </div>
                        )}
                        {timeline.windowEnd && (
                          <div className={orgStyles.publicCampaignWindowItem}>
                            <span className={orgStyles.publicCampaignWindowLabel}>
                              Campaign Closes
                            </span>
                            <span className={orgStyles.publicCampaignWindowValue}>
                              {timeline.windowEnd}
                            </span>
                          </div>
                        )}
                        {timeline.windowDurationDays !== null && (
                          <div className={orgStyles.publicCampaignWindowItem}>
                            <span className={orgStyles.publicCampaignWindowLabel}>
                              Recorded Span
                            </span>
                            <span className={orgStyles.publicCampaignWindowValue}>
                              {timeline.windowDurationDays}{' '}
                              {timeline.windowDurationDays === 1
                                ? 'day'
                                : 'days'}
                            </span>
                          </div>
                        )}
                        <div className={orgStyles.publicCampaignWindowItem}>
                          <span className={orgStyles.publicCampaignWindowLabel}>
                            Published Listings
                          </span>
                          <span className={orgStyles.publicCampaignWindowValue}>
                            {campaignPage.publishedOpportunities.length}
                          </span>
                        </div>
                      </div>
                    )}

                    <div className={orgStyles.publicCampaignActions}>
                      {safeCampaignUrl && (
                        <a
                          href={safeCampaignUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={orgStyles.publicCampaignPrimaryCta}
                        >
                          <span>Visit Official Campaign Portal</span>
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      )}
                      {campaignPage.organizationPublicView && (
                        <Link
                          href={`/organizations/${campaignPage.organizationPublicView.slug}`}
                          className={orgStyles.publicCampaignSecondaryCta}
                        >
                          <span>
                            View {campaignPage.organizationPublicView.displayName}{' '}
                            Profile
                          </span>
                          <ArrowRight className="w-4 h-4" />
                        </Link>
                      )}
                    </div>
                  </div>

                  <div className={orgStyles.publicCampaignArtworkWrap}>
                    <OrgCampaignHeroArtwork
                      campaignType={campaignPage.campaign.campaignType}
                      isRecurring={Boolean(
                        campaignPage.campaign.isRecurringProgram
                      )}
                      className={orgStyles.publicCampaignArtworkSvg}
                    />
                  </div>
                </div>
              </motion.section>

              {/* Visual Timeline & Explicitly Recorded Application Cycles */}
              {timeline && timeline.cycles.length > 0 && (
                <section
                  aria-labelledby="public-campaign-cycles-heading"
                  className={orgStyles.publicCampaignPanel}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2
                      id="public-campaign-cycles-heading"
                      className={orgStyles.publicCampaignPanelTitle}
                    >
                      <Calendar className="w-4 h-4 text-[var(--sw-accent)]" />
                      <span>Recorded Application Cycles</span>
                    </h2>
                    <span className="text-xs text-[var(--sw-muted)] tabular-nums">
                      {timeline.cycles.length}{' '}
                      {timeline.cycles.length === 1
                        ? 'confirmed cycle'
                        : 'confirmed cycles'}
                      {timeline.recurrenceCadence
                        ? ` · ${timeline.recurrenceCadence} cadence`
                        : ''}
                    </span>
                  </div>
                  <div className={orgStyles.timelineTrackList}>
                    {timeline.cycles.map((cycle, index) => (
                      <article
                        key={cycle.id}
                        className={orgStyles.timelineNodeCard}
                      >
                        <div className={orgStyles.timelineNodeIndex}>
                          <span
                            className={orgStyles.timelineNodeDot}
                            aria-hidden="true"
                          />
                          <span>
                            Cycle {String(index + 1).padStart(2, '0')}
                          </span>
                        </div>
                        <h3 className={orgStyles.timelineNodeTitle}>
                          {cycle.cycleLabel}
                        </h3>
                        <div className={orgStyles.timelineNodeDates}>
                          {cycle.openingDate} → {cycle.closingDate}
                        </div>
                        {cycle.durationDays !== null && (
                          <div className={orgStyles.timelineNodeSpan}>
                            {cycle.durationDays}{' '}
                            {cycle.durationDays === 1 ? 'day' : 'days'} window
                          </div>
                        )}
                        {cycle.preparationNotes && (
                          <p className={orgStyles.timelineNodeNotes}>
                            {cycle.preparationNotes}
                          </p>
                        )}
                      </article>
                    ))}
                  </div>
                </section>
              )}

              {/* Preparation Information & Application Instructions (only when explicitly recorded) */}
              {(hasPrepInfo || hasAppInstructions) && (
                <section
                  className={
                    hasPrepInfo && hasAppInstructions
                      ? orgStyles.publicCampaignInfoGrid
                      : orgStyles.publicCampaignInfoGridSingle
                  }
                >
                  {hasPrepInfo && (
                    <div className={orgStyles.publicCampaignPanel}>
                      <h2 className={orgStyles.publicCampaignPanelTitle}>
                        <BookOpen className="w-4 h-4 text-[var(--sw-accent)]" />
                        <span>Preparation Guidance</span>
                      </h2>
                      <p className={orgStyles.publicCampaignPanelBody}>
                        {campaignPage.campaign.preparationInformation}
                      </p>
                    </div>
                  )}
                  {hasAppInstructions && (
                    <div className={orgStyles.publicCampaignPanel}>
                      <h2 className={orgStyles.publicCampaignPanelTitle}>
                        <FileText className="w-4 h-4 text-[var(--sw-accent)]" />
                        <span>Application Instructions</span>
                      </h2>
                      <p className={orgStyles.publicCampaignPanelBody}>
                        {campaignPage.campaign.applicationInstructions}
                      </p>
                    </div>
                  )}
                </section>
              )}

              {/* Associated Published Opportunities */}
              <section
                aria-labelledby="public-campaign-opps-heading"
                className="space-y-4"
              >
                <div className={orgStyles.publicCampaignOppsHeader}>
                  <h2
                    id="public-campaign-opps-heading"
                    className={orgStyles.publicCampaignOppsTitle}
                  >
                    Approved Opportunities in This Campaign (
                    {campaignPage.publishedOpportunities.length})
                  </h2>
                  <p className={orgStyles.publicCampaignOppsSub}>
                    Only moderator-approved, published opportunities associated
                    with this campaign are shown.
                  </p>
                </div>

                {campaignPage.publishedOpportunities.length === 0 ? (
                  <ExperienceState
                    kind="empty"
                    variant="inline"
                    title="No published opportunities linked yet"
                    description="No published opportunities are currently linked to this campaign. Check the official campaign portal for updates."
                  />
                ) : (
                  <div className={orgStyles.publicCampaignOppGrid}>
                    {campaignPage.publishedOpportunities.map((opp) => {
                      const safeOppUrl = isSafeOrganizationHttpUrl(
                        opp.officialUrl
                      )
                        ? opp.officialUrl
                        : null;
                      return (
                        <article
                          key={opp.id}
                          className={orgStyles.publicCampaignOppCard}
                        >
                          <div className={orgStyles.publicCampaignOppTop}>
                            <OrgOpportunityCategoryArtwork
                              category={opp.category}
                              className={orgStyles.publicCampaignOppArt}
                            />
                            <div className="min-w-0 flex-1">
                              <div className={orgStyles.publicCampaignOppMeta}>
                                {opp.category}
                                {opp.deadline ? ` · Deadline ${opp.deadline}` : ''}
                              </div>
                              <h3 className={orgStyles.publicCampaignOppTitle}>
                                {opp.title}
                              </h3>
                              <p className={orgStyles.publicCampaignOppSummary}>
                                {opp.summary}
                              </p>
                            </div>
                          </div>
                          <div className={orgStyles.publicCampaignOppFooter}>
                            <span className="font-semibold text-[var(--sw-accent)]">
                              {opp.compensation || opp.location || opp.workMode || 'Not specified'}
                            </span>
                            {safeOppUrl && (
                              <a
                                href={safeOppUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 font-semibold text-[var(--sw-ink)] hover:text-[var(--sw-accent)] whitespace-nowrap"
                              >
                                <span>Apply Officially</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}
        </main>
        <PublicSiteFooter />
      </div>
    );
  }

  // ============================================================================
  // VIEW 3: PUBLIC ORGANIZATION LANDING PAGE (`/organizations`) (D05.01)
  // ============================================================================
  if (mode === 'landing') {
    const verifiedOrgs = (initialPublicDirectory?.organizations || []).filter(
      (o) => o.isVerified
    );
    const publishedCampaigns = (initialPublicDirectory?.campaigns || []).filter(
      (c) => c.status === 'Published' && c.publicVisibility
    );

    const audiencePillars: {
      code: string;
      variant: 'employers' | 'universities' | 'research' | 'communities';
      spanClass: string;
      toneClass: string;
      title: string;
      body: string;
      outcome: string;
    }[] = [
      {
        code: '01',
        variant: 'employers',
        spanClass: orgStyles.audienceSpanWide,
        toneClass: orgStyles.audienceToneBlue,
        title: 'Employers & Engineering Teams',
        body: 'Publish internships, apprenticeships, and graduate roles with structured degree, branch, graduation batch, and skill filters so qualified students apply directly on your portal.',
        outcome: 'Higher-signal applications routed straight to your official ATS.',
      },
      {
        code: '02',
        variant: 'universities',
        spanClass: orgStyles.audienceSpanCompact,
        toneClass: orgStyles.audienceToneViolet,
        title: 'Universities & Academic Offices',
        body: 'Share summer schools, campus fellowships, and academic symposiums with verified .ac.in or .edu attribution.',
        outcome: 'Direct institutional credibility with zero third-party clutter.',
      },
      {
        code: '03',
        variant: 'research',
        spanClass: orgStyles.audienceSpanCompact,
        toneClass: orgStyles.audienceToneCoral,
        title: 'Research Labs & Institutes',
        body: 'Reach undergraduate and postgraduate researchers with transparent stipends, lab domains, and verified deadlines.',
        outcome: 'Clear eligibility criteria before applicants write a statement.',
      },
      {
        code: '04',
        variant: 'communities',
        spanClass: orgStyles.audienceSpanWide,
        toneClass: orgStyles.audienceToneIvory,
        title: 'Communities, Foundations & Hackathons',
        body: 'Group national scholarships, open-source cohorts, and multi-track hackathons into unified Campaign pages with shared milestones and clear rules.',
        outcome: 'One cohesive campaign hub for every track and closing date.',
      },
    ];

    return (
      <div
        className={`support-workspace ${orgStyles.landingCanvas} min-h-screen flex flex-col`}
        data-testid="organizations-landing-page"
      >
        {/* Top Bar Contract: Single-line wordmark | 4 concise links | Primary CTA */}
        <header className="support-header sticky top-0 z-30 eiq-glass-nav px-3 sm:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-8">
          <Link
            href="/"
            className="flex items-center min-h-[44px] shrink-0 whitespace-nowrap"
          >
            <BrandLogo size="sm" showWordmark={true} />
          </Link>

          <nav
            aria-label="Organizations navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[var(--sw-muted)]"
          >
            <a
              href="#benefits"
              className="hover:text-[var(--sw-ink)] transition-colors whitespace-nowrap shrink-0"
            >
              For Partners
            </a>
            <a
              href="#verification-process"
              className="hover:text-[var(--sw-ink)] transition-colors whitespace-nowrap shrink-0"
            >
              Verification
            </a>
            <a
              href="#partner-directory"
              className="hover:text-[var(--sw-ink)] transition-colors whitespace-nowrap shrink-0"
            >
              Directory
            </a>
            <Link
              href="/organization"
              className="hover:text-[var(--sw-ink)] transition-colors whitespace-nowrap shrink-0"
            >
              Portal
            </Link>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <ThemeToggle />
            <Link
              href="/organizations/register"
              className="px-3 sm:px-4 min-h-[44px] inline-flex items-center rounded-xl bg-[var(--sw-action)] text-white text-xs sm:text-sm font-semibold hover:opacity-95 transition-opacity whitespace-nowrap shrink-0"
            >
              <span className="hidden min-[420px]:inline">
                Register Organization
              </span>
              <span className="min-[420px]:hidden">Register</span>
            </Link>
            <details className={`${orgStyles.mobileHeaderMenu} md:hidden`}>
              <summary
                className={orgStyles.mobileHeaderMenuBtn}
                aria-label="Organizations navigation menu"
              >
                <Menu className="w-4 h-4" aria-hidden="true" />
                <span className="hidden min-[380px]:inline">Menu</span>
              </summary>
              <nav
                aria-label="Mobile organizations navigation"
                className={orgStyles.mobileHeaderDropdown}
              >
                <a href="#benefits">For Partners</a>
                <a href="#verification-process">Verification</a>
                <a href="#partner-directory">Directory</a>
                <Link href="/organization">Organization Portal</Link>
                <Link href="/help">Help Center</Link>
              </nav>
            </details>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="max-w-6xl mx-auto w-full px-4 sm:px-8 pb-16 space-y-16 sm:space-y-20 focus:outline-none">
          {/* Open-Canvas B2B Hero */}
          <section className={orgStyles.hero}>
            <div className="space-y-6">
              <div className={orgStyles.heroKicker}>
                <span>EligibleIQ for Organizations</span>
                <span aria-hidden="true">·</span>
                <span>Moderator-Verified Partner Network</span>
              </div>

              <h1>
                Reach the students <em>who truly fit.</em>
              </h1>

              <p className={orgStyles.heroSubcopy}>
                Publish internships, graduate hiring, research fellowships,
                scholarships, and hackathons where every opening is verified and
                matched against real student eligibility.
              </p>

              <div className={orgStyles.heroActions}>
                <Link
                  href="/organizations/register"
                  data-testid="org-landing-register-cta"
                  className="px-6 py-3.5 min-h-[46px] rounded-xl bg-[var(--sw-action)] hover:opacity-95 text-white text-sm font-semibold inline-flex items-center gap-2 transition-opacity whitespace-nowrap"
                >
                  <span>Register Organization</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/organization"
                  className="px-5 py-3.5 min-h-[46px] rounded-xl border border-[var(--sw-border)] bg-[var(--sw-surface)] hover:border-[var(--sw-accent)] text-sm font-semibold inline-flex items-center transition-colors whitespace-nowrap"
                >
                  Open Portal
                </Link>
                {!user && (
                  <button
                    type="button"
                    onClick={() => openAuthModal({ mode: 'login' })}
                    className="px-2 py-3 min-h-[44px] text-sm font-semibold text-[var(--sw-accent)] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Sign In
                  </button>
                )}
              </div>

              <div className={orgStyles.heroMetaStrip}>
                <span>Moderator-reviewed partners</span>
                <span aria-hidden="true">·</span>
                <span>Direct official application links</span>
                <span aria-hidden="true">·</span>
                <span>Zero pay-to-rank listings</span>
              </div>
            </div>

            <motion.div
              className={orgStyles.art}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              aria-hidden="true"
            >
              <OrgHeroNetworkArtwork />
            </motion.div>
          </section>

          {/* Concise Value Propositions: Employers, Universities, Research Labs & Communities */}
          <section
            id="benefits"
            className={`${orgStyles.scrollSection} space-y-8`}
          >
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-2 max-w-2xl">
                <div className="text-xs font-semibold text-[var(--sw-accent)]">
                  Built for four partner types
                </div>
                <h2 className={orgStyles.sectionHeading}>
                  Structured discovery for every{' '}
                  <em className={orgStyles.calligraphic}>student pathway.</em>
                </h2>
              </div>
              <p className="text-sm text-[var(--sw-muted)] max-w-md leading-relaxed">
                Students check degree, batch, skills, and verified closing dates
                before clicking out to your official application portal.
              </p>
            </div>

            <div className={orgStyles.audienceGrid}>
              {audiencePillars.map((pillar) => (
                <article
                  key={pillar.code}
                  className={`${orgStyles.audienceItem} ${pillar.spanClass} ${pillar.toneClass}`}
                >
                  <div className="space-y-4">
                    <div className={orgStyles.audienceTop}>
                      <span className={orgStyles.audienceNumber}>
                        {pillar.code}
                      </span>
                      <OrgAudienceArtwork
                        variant={pillar.variant}
                        className={orgStyles.audienceArt}
                      />
                    </div>
                    <div className="space-y-2">
                      <h3 className={orgStyles.audienceTitle}>
                        {pillar.title}
                      </h3>
                      <p className={orgStyles.audienceBody}>{pillar.body}</p>
                    </div>
                  </div>
                  <div className={orgStyles.audienceOutcome}>
                    {pillar.outcome}
                  </div>
                </article>
              ))}
            </div>
          </section>

          {/* Moderator Verification & Editorial Governance */}
          <section
            id="verification-process"
            className={`${orgStyles.scrollSection} ${orgStyles.verificationBand}`}
          >
            <div className={orgStyles.verificationVisual}>
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--sw-accent)]">
                  Editorial Trust Standard
                </div>
                <h2 className={orgStyles.sectionHeading}>
                  Verified by humans,{' '}
                  <em className={orgStyles.calligraphic}>never automated.</em>
                </h2>
                <p className="text-sm text-[var(--sw-muted)] leading-relaxed">
                  Every partner account and opportunity passes moderator review
                  before appearing in public student discovery.
                </p>
              </div>
              <div className={orgStyles.verificationSealBox}>
                <OrgVerificationSealArtwork />
              </div>
            </div>

            <div className={orgStyles.verificationTimeline}>
              <div className={orgStyles.verificationStep}>
                <div className={orgStyles.verificationIndex}>01</div>
                <div className="space-y-1">
                  <h3 className="font-display font-bold text-base text-[var(--sw-ink)]">
                    Domain &amp; Authority Review
                  </h3>
                  <p className="text-sm text-[var(--sw-muted)] leading-relaxed">
                    Submit your official website, verified work email, and
                    type-specific evidence. Moderators review every application
                    before awarding a Verified Partner status.
                  </p>
                </div>
              </div>

              <div className={orgStyles.verificationStep}>
                <div
                  className={`${orgStyles.verificationIndex} ${orgStyles.verificationIndexBlue}`}
                >
                  02
                </div>
                <div className="space-y-1">
                  <h3 className="font-display font-bold text-base text-[var(--sw-ink)]">
                    10-Point Opportunity Moderation
                  </h3>
                  <p className="text-sm text-[var(--sw-muted)] leading-relaxed">
                    Submit openings into the CMS review queue. Moderators verify
                    official URLs, eligibility rules, closing dates, and
                    compensation clarity before publication.
                  </p>
                </div>
              </div>

              <div className={orgStyles.verificationStep}>
                <div
                  className={`${orgStyles.verificationIndex} ${orgStyles.verificationIndexCoral}`}
                >
                  03
                </div>
                <div className="space-y-1">
                  <h3 className="font-display font-bold text-base text-[var(--sw-ink)]">
                    Public Partner Profile &amp; Campaigns
                  </h3>
                  <p className="text-sm text-[var(--sw-muted)] leading-relaxed">
                    Approved organizations maintain a verified profile and group
                    related internships, fellowships, or regional tracks into
                    dedicated Campaign pages.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Live Verified Partner Directory */}
          <section
            id="partner-directory"
            className={`${orgStyles.scrollSection} support-section-divider space-y-6`}
          >
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-[var(--sw-accent)]">
                  Live Directory
                </div>
                <h2 className="font-display font-bold text-2xl sm:text-3xl tracking-tight">
                  Verified Organizations &amp; Active Campaigns
                </h2>
                <p className="text-sm text-[var(--sw-muted)]">
                  Only moderator-verified organizations and approved campaigns
                  appear in this directory.
                </p>
              </div>
              <Link
                href="/organizations/register"
                className="text-sm font-semibold text-[var(--sw-accent)] hover:underline whitespace-nowrap shrink-0"
              >
                Register your organization →
              </Link>
            </div>

            {publicDataUnavailable ? (
              <div className="support-surface p-6 text-sm text-[var(--sw-muted)]">
                The live verified partner directory is currently offline.
                Organization registration and portal sign-in remain operational.
              </div>
            ) : verifiedOrgs.length === 0 ? (
              <div className="support-surface p-6 text-sm text-[var(--sw-muted)]">
                No verified public partner organizations are currently listed.
                Approved organizations appear here once moderator verification
                completes.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {verifiedOrgs.map((org) => (
                  <article
                    key={org.id}
                    className="support-surface p-6 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-3 text-xs text-[var(--sw-muted)]">
                        <span>
                          {org.organizationType}
                          {org.publicLocation ? ` · ${org.publicLocation}` : ''}
                        </span>
                        <span className="inline-flex items-center gap-1 font-semibold text-[var(--sw-accent)] whitespace-nowrap shrink-0">
                          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Verified</span>
                        </span>
                      </div>
                      <h3 className="font-display font-bold text-lg text-[var(--sw-ink)]">
                        {org.displayName}
                      </h3>
                      <p className="text-sm text-[var(--sw-muted)] line-clamp-2 leading-relaxed">
                        {org.description}
                      </p>
                    </div>
                    <div className="flex items-center justify-between pt-3 border-t border-[var(--sw-border)] text-xs">
                      <span className="text-[var(--sw-muted)]">
                        {org.industryDomain}
                      </span>
                      <Link
                        href={`/organizations/${org.slug}`}
                        className="font-semibold text-[var(--sw-accent)] hover:underline whitespace-nowrap"
                      >
                        View Public Profile →
                      </Link>
                    </div>
                  </article>
                ))}
              </div>
            )}

            {publishedCampaigns.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                {publishedCampaigns.map((camp) => (
                  <article
                    key={camp.id}
                    className="support-surface p-6 space-y-3 flex flex-col justify-between"
                  >
                    <div className="space-y-2">
                      <div className="text-xs text-[var(--sw-accent)] font-semibold">
                        Active Campaign · {camp.campaignType}
                      </div>
                      <h3 className="font-display font-bold text-lg text-[var(--sw-ink)]">
                        {camp.title}
                      </h3>
                      <p className="text-sm text-[var(--sw-muted)] line-clamp-2 leading-relaxed">
                        {camp.description}
                      </p>
                    </div>
                    <div className="flex items-center justify-between pt-3 border-t border-[var(--sw-border)] text-xs">
                      <span className="font-mono text-[var(--sw-muted)] tabular-nums">
                        {camp.startDate} → {camp.endDate}
                      </span>
                      <Link
                        href={`/campaigns/${camp.slug}`}
                        className="font-semibold text-[var(--sw-accent)] hover:underline whitespace-nowrap"
                      >
                        Explore Campaign →
                      </Link>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          {/* Closing Conversion Band */}
          <section className={`${orgStyles.scrollSection} ${orgStyles.closingBanner}`}>
            <div className="space-y-2 max-w-xl">
              <h2 className="font-display font-bold text-2xl sm:text-3xl tracking-tight">
                Ready to submit your{' '}
                <em className={orgStyles.calligraphic}>first opening?</em>
              </h2>
              <p className="text-sm text-[var(--sw-muted)] leading-relaxed">
                Complete the three-step registration wizard in a few minutes.
                Save drafts anytime and track moderator verification from your
                workspace.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/organizations/register"
                className="px-6 py-3.5 min-h-[46px] rounded-xl bg-[var(--sw-action)] hover:opacity-95 text-white text-sm font-semibold inline-flex items-center gap-2 transition-opacity whitespace-nowrap"
              >
                <span>Start Organization Registration</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          </section>
        </main>

        <PublicSiteFooter />

        <AuthenticationModal
          isOpen={isAuthModalOpen}
          onClose={closeAuthModal}
          controller={authController}
          authenticatedUser={authenticatedUserSummary}
          providerCapabilities={providerCapabilities}
          migrationReport={migrationReport}
          isProfileIncomplete={isProfileIncomplete}
          trackedAppsCount={0}
          initialMode={authModalOptions.mode}
          initialMethod={authModalOptions.method}
          returnContext={authModalOptions.context}
          onSignOut={signOutUser}
        />
      </div>
    );
  }

  // ============================================================================
  // VIEW 4: THREE-STEP ORGANIZATION REGISTRATION WIZARD (`/organizations/register`) (D05.02)
  // ============================================================================
  if (mode === 'register') {
    const reqSpec = getVerificationRequirementsForOrgType(
      regForm.organizationType
    );
    const currentStepMeta =
      REGISTRATION_WIZARD_STEPS.find((s) => s.step === regWizardStep) ||
      REGISTRATION_WIZARD_STEPS[0];
    const progressPercent = Math.round((regWizardStep / 3) * 100);
    const descriptionLength = (regForm.description || '').trim().length;
    const isVerifiedAccount = Boolean(user && user.emailVerified);

    return (
      <div
        className={`support-workspace ${orgStyles.landingCanvas} min-h-screen flex flex-col`}
        data-testid="organization-registration-wizard"
      >
        <header className="support-header sticky top-0 z-30 eiq-glass-nav px-3 sm:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <Link
              href="/organizations"
              className="inline-flex items-center gap-1.5 min-h-[44px] px-1 text-xs sm:text-sm font-semibold text-[var(--sw-muted)] hover:text-[var(--sw-ink)] whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">For Organizations</span>
              <span className="sm:hidden">Back</span>
            </Link>
            <span className="text-[var(--sw-border)]" aria-hidden="true">
              /
            </span>
            <span className="font-display font-bold text-sm truncate">
              <span className="hidden min-[380px]:inline">
                Organization Registration
              </span>
              <span className="min-[380px]:hidden">Register Org</span>
            </span>
          </div>
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <ThemeToggle />
            <Link
              href="/organization"
              className="px-3 sm:px-3.5 min-h-[44px] inline-flex items-center rounded-xl border border-[var(--sw-border)] bg-[var(--sw-surface)] text-xs font-semibold hover:border-[var(--sw-accent)] whitespace-nowrap shrink-0"
            >
              Workspace
            </Link>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="max-w-4xl mx-auto w-full px-4 sm:px-8 py-8 sm:py-10 space-y-6 focus:outline-none">
          {banner && (
            <div
              role="status"
              className={`rounded-2xl border px-4 py-3.5 text-sm font-medium flex flex-wrap items-center justify-between gap-3 ${
                banner.type === 'success'
                  ? 'support-status-ok'
                  : 'support-status-err'
              }`}
            >
              <span>{banner.text}</span>
              <Link
                href="/organization"
                className="font-semibold underline shrink-0 whitespace-nowrap"
              >
                Open Organization Dashboard →
              </Link>
            </div>
          )}

          {!user ? (
            <section className="support-surface p-8 sm:p-10 text-center space-y-5 max-w-xl mx-auto">
              <div className="max-w-[200px] mx-auto">
                <OrgVerificationSealArtwork />
              </div>
              <div className="space-y-2">
                <h1 className="font-display font-bold text-2xl tracking-tight">
                  Sign in to register your{' '}
                  <em className={orgStyles.calligraphic}>organization.</em>
                </h1>
                <p className="text-sm text-[var(--sw-muted)] leading-relaxed">
                  Your personal account stays separate from your organization
                  workspace so you can manage verification, openings, and team
                  roles securely.
                </p>
              </div>
              <div className="pt-1">
                <Button
                  variant="primary"
                  onClick={() => openAuthModal({ mode: 'login' })}
                >
                  Sign In / Create Account
                </Button>
              </div>
            </section>
          ) : !isVerifiedAccount ? (
            <section
              className="support-surface p-8 sm:p-10 text-center space-y-5 max-w-xl mx-auto"
              data-testid="org-reg-verified-email-gate"
            >
              <ShieldAlert
                className="w-10 h-10 text-[var(--sw-coral)] mx-auto"
                aria-hidden="true"
              />
              <div className="space-y-2">
                <h1 className="font-display font-bold text-2xl tracking-tight">
                  Verified email required before registration
                </h1>
                <p className="text-sm text-[var(--sw-muted)] leading-relaxed">
                  Only accounts with a verified email address can register an
                  organization or submit verification evidence. Sign in again
                  with a verified email code or Google account to continue.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <Button
                  variant="primary"
                  onClick={() => openAuthModal({ mode: 'login' })}
                >
                  Verify Account Email
                </Button>
                <Link
                  href="/organizations"
                  className="px-4 py-2.5 min-h-[42px] inline-flex items-center rounded-xl border border-[var(--sw-border)] text-sm font-semibold hover:border-[var(--sw-accent)]"
                >
                  Return to Organizations
                </Link>
              </div>
            </section>
          ) : (
            <div className={orgStyles.wizardShell}>
              {/* Wizard Intro Header */}
              <section className={orgStyles.wizardHeader}>
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-[var(--sw-accent)]">
                    Step {regWizardStep} of 3 · {currentStepMeta.title}
                  </div>
                  <h1 className="font-display font-bold text-2xl sm:text-3xl tracking-tight leading-tight">
                    Register your{' '}
                    <em className={orgStyles.calligraphic}>organization.</em>
                  </h1>
                  <p className="text-sm text-[var(--sw-muted)] leading-relaxed">
                    Moderator review is always required before verified status
                    is granted. You can save your progress as a draft at any
                    step.
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-[var(--sw-muted)]">
                    <span>Signed in as {user.email}</span>
                    {regDraftSavedAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span
                          className="font-semibold text-[var(--sw-accent)]"
                          data-testid="org-reg-draft-status"
                        >
                          Draft saved locally
                        </span>
                        <button
                          type="button"
                          onClick={handleDiscardRegDraft}
                          className="inline-flex items-center gap-1 text-[var(--sw-coral)] hover:underline font-semibold cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Discard draft</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <div className={orgStyles.wizardHeaderArt} aria-hidden="true">
                  <OrgVerificationSealArtwork />
                </div>
              </section>

              {/* Progress Bar + Interactive 3-Step Indicator */}
              <div className="space-y-3">
                <div
                  className={orgStyles.progressTrack}
                  role="progressbar"
                  aria-label="Registration wizard progress"
                  aria-valuemin={1}
                  aria-valuemax={3}
                  aria-valuenow={regWizardStep}
                >
                  <div
                    className={orgStyles.progressFill}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>

                <ol className={orgStyles.steps} aria-label="Registration steps">
                  {REGISTRATION_WIZARD_STEPS.map((item) => {
                    const isActive = item.step === regWizardStep;
                    const isCompleted = item.step < regWizardStep;
                    return (
                      <li key={item.step}>
                        <button
                          type="button"
                          data-testid={`org-reg-step-${item.step}`}
                          aria-current={isActive ? 'step' : undefined}
                          onClick={() => handleRegWizardJump(item.step)}
                          className={`${orgStyles.stepButton} ${
                            isActive
                              ? orgStyles.stepButtonActive
                              : isCompleted
                                ? orgStyles.stepButtonComplete
                                : ''
                          }`}
                        >
                          <span
                            className={`${orgStyles.stepBadge} ${
                              isActive
                                ? orgStyles.stepBadgeActive
                                : isCompleted
                                  ? orgStyles.stepBadgeComplete
                                  : ''
                            }`}
                          >
                            {isCompleted ? (
                              <Check className="w-4 h-4" aria-hidden="true" />
                            ) : (
                              item.code
                            )}
                          </span>
                          <span className="min-w-0">
                            <span className="block font-display font-bold text-sm truncate">
                              {item.shortTitle}
                            </span>
                            <span className="block text-xs text-[var(--sw-muted)] truncate">
                              {item.step === 1
                                ? 'Details & domain'
                                : item.step === 2
                                  ? 'Authorized contact'
                                  : `${regForm.organizationType} evidence`}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </div>

              {/* Wizard Form Card */}
              <form
                onSubmit={(e) => {
                  if (regWizardStep < 3) {
                    e.preventDefault();
                    handleRegWizardNext();
                    return;
                  }
                  void handleRegisterOrganization(e, true);
                }}
                noValidate
                className="support-surface p-6 sm:p-8 space-y-6"
              >
                {regErrors.form && (
                  <div
                    role="alert"
                    className="support-status-err rounded-xl p-3.5 text-sm font-medium"
                  >
                    {regErrors.form}
                  </div>
                )}

                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={regWizardStep}
                    initial={
                      prefersReducedMotion ? false : { opacity: 0, x: 10 }
                    }
                    animate={{ opacity: 1, x: 0 }}
                    exit={
                      prefersReducedMotion ? undefined : { opacity: 0, x: -10 }
                    }
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className="space-y-6"
                  >
                    {/* STEP 1: ORGANIZATION INFORMATION */}
                    {regWizardStep === 1 && (
                      <div className="space-y-6" data-testid="org-reg-panel-1">
                        <div className="space-y-1 border-b border-[var(--sw-border)] pb-3">
                          <h2 className="font-display font-bold text-lg">
                            01. Organization Information
                          </h2>
                          <p className="text-xs text-[var(--sw-muted)]">
                            Choose your organization category and provide
                            official public details.
                          </p>
                        </div>

                        {/* Visual Organization Type Selector */}
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-[var(--sw-ink)]">
                              Organization Type{' '}
                              <span className="text-[var(--sw-coral)]">*</span>
                            </span>
                            <span className="text-xs text-[var(--sw-muted)]">
                              Evidence requirement:{' '}
                              <strong className="text-[var(--sw-ink)]">
                                {reqSpec.registrationLabel}
                              </strong>
                            </span>
                          </div>
                          <div
                            className={orgStyles.orgTypeGrid}
                            role="group"
                            aria-label="Organization type"
                          >
                            {ORGANIZATION_TYPES.map((orgType) => {
                              const selected =
                                regForm.organizationType === orgType;
                              return (
                                <button
                                  key={orgType}
                                  type="button"
                                  aria-pressed={selected}
                                  data-testid={`org-type-option-${orgType
                                    .toLowerCase()
                                    .replace(/[^a-z0-9]+/g, '-')}`}
                                  onClick={() =>
                                    setRegForm((p) => ({
                                      ...p,
                                      organizationType: orgType,
                                    }))
                                  }
                                  className={`${orgStyles.orgTypeCard} ${
                                    selected
                                      ? orgStyles.orgTypeCardSelected
                                      : ''
                                  }`}
                                >
                                  <span className="font-display font-bold text-xs sm:text-sm leading-snug">
                                    {orgType}
                                  </span>
                                  <span className="text-xs text-[var(--sw-muted)] leading-snug">
                                    {ORG_TYPE_DESCRIPTIONS[orgType]}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                          {regErrors.organizationType && (
                            <p className="text-xs text-[var(--sw-coral)] font-medium">
                              {regErrors.organizationType}
                            </p>
                          )}
                        </div>

                        {/* Core Organization Fields */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <FormField
                            label="Organization Display Name"
                            required
                            error={regErrors.displayName}
                          >
                            {(fp) => (
                              <TextInput
                                {...fp}
                                value={regForm.displayName}
                                onChange={(e) =>
                                  setRegForm((p) => ({
                                    ...p,
                                    displayName: e.target.value,
                                  }))
                                }
                                placeholder="e.g. Tata Elxsi Research Labs"
                              />
                            )}
                          </FormField>

                          <FormField
                            label="Official Website"
                            required
                            error={regErrors.officialWebsite}
                          >
                            {(fp) => (
                              <TextInput
                                {...fp}
                                type="url"
                                value={regForm.officialWebsite}
                                onChange={(e) =>
                                  setRegForm((p) => ({
                                    ...p,
                                    officialWebsite: e.target.value,
                                  }))
                                }
                                placeholder="https://organization.org"
                              />
                            )}
                          </FormField>

                          <FormField
                            label="Industry or Academic Domain"
                            required
                            error={regErrors.industryDomain}
                          >
                            {(fp) => (
                              <TextInput
                                {...fp}
                                value={regForm.industryDomain}
                                onChange={(e) =>
                                  setRegForm((p) => ({
                                    ...p,
                                    industryDomain: e.target.value,
                                  }))
                                }
                                placeholder="e.g. Semiconductor & Embedded Systems"
                              />
                            )}
                          </FormField>

                          <FormField
                            label="Official Contact Email"
                            required
                            error={regErrors.officialContactEmail}
                          >
                            {(fp) => (
                              <TextInput
                                {...fp}
                                type="email"
                                value={regForm.officialContactEmail}
                                onChange={(e) =>
                                  setRegForm((p) => ({
                                    ...p,
                                    officialContactEmail: e.target.value,
                                  }))
                                }
                                placeholder="careers@organization.org"
                              />
                            )}
                          </FormField>

                          <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-4">
                            <FormField
                              label="Country"
                              required
                              error={regErrors.country}
                            >
                              {(fp) => (
                                <TextInput
                                  {...fp}
                                  value={regForm.country}
                                  onChange={(e) =>
                                    setRegForm((p) => ({
                                      ...p,
                                      country: e.target.value,
                                    }))
                                  }
                                  placeholder="e.g. India"
                                />
                              )}
                            </FormField>

                            <FormField
                              label="State / Region"
                              required
                              error={regErrors.stateRegion}
                            >
                              {(fp) => (
                                <TextInput
                                  {...fp}
                                  value={regForm.stateRegion}
                                  onChange={(e) =>
                                    setRegForm((p) => ({
                                      ...p,
                                      stateRegion: e.target.value,
                                    }))
                                  }
                                  placeholder="e.g. Karnataka"
                                />
                              )}
                            </FormField>

                            <FormField
                              label="City"
                              required
                              error={regErrors.city}
                            >
                              {(fp) => (
                                <TextInput
                                  {...fp}
                                  value={regForm.city}
                                  onChange={(e) =>
                                    setRegForm((p) => ({
                                      ...p,
                                      city: e.target.value,
                                    }))
                                  }
                                  placeholder="e.g. Bengaluru"
                                />
                              )}
                            </FormField>
                          </div>

                          <div className="sm:col-span-2">
                            <FormField
                              label="Organization Description"
                              required
                              error={regErrors.description}
                              hint={`${descriptionLength} / 1,200 characters (minimum 20)`}
                            >
                              {(fp) => (
                                <TextareaInput
                                  {...fp}
                                  rows={3}
                                  value={regForm.description}
                                  onChange={(e) =>
                                    setRegForm((p) => ({
                                      ...p,
                                      description: e.target.value,
                                    }))
                                  }
                                  placeholder="Briefly describe your organization, student programs, research focus, or hiring initiatives..."
                                />
                              )}
                            </FormField>
                          </div>
                        </div>

                        {/* Progressive Disclosure for Optional Profile Details */}
                        <details className="support-disclosure">
                          <summary>
                            <span>
                              Optional details (Legal name, size, founded year,
                              public contact)
                            </span>
                            <ChevronDown
                              className="w-4 h-4 text-[var(--sw-muted)] shrink-0"
                              aria-hidden="true"
                            />
                          </summary>
                          <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <FormField
                              label="Legal Organization Name"
                              error={regErrors.legalName}
                            >
                              {(fp) => (
                                <TextInput
                                  {...fp}
                                  value={regForm.legalName || ''}
                                  onChange={(e) =>
                                    setRegForm((p) => ({
                                      ...p,
                                      legalName: e.target.value,
                                    }))
                                  }
                                  placeholder="If different from display name"
                                />
                              )}
                            </FormField>

                            <FormField label="Organization Size">
                              {(fp) => (
                                <TextInput
                                  {...fp}
                                  value={regForm.organizationSize || ''}
                                  onChange={(e) =>
                                    setRegForm((p) => ({
                                      ...p,
                                      organizationSize: e.target.value,
                                    }))
                                  }
                                  placeholder="e.g. 50–250 Employees / 4,000 Students"
                                />
                              )}
                            </FormField>

                            <FormField
                              label="Founded Year"
                              error={regErrors.foundedYear}
                            >
                              {(fp) => (
                                <TextInput
                                  {...fp}
                                  type="number"
                                  min={1800}
                                  max={new Date().getFullYear()}
                                  value={
                                    regForm.foundedYear !== undefined
                                      ? String(regForm.foundedYear)
                                      : ''
                                  }
                                  onChange={(e) => {
                                    const raw = e.target.value.trim();
                                    setRegForm((p) => ({
                                      ...p,
                                      foundedYear:
                                        raw === ''
                                          ? undefined
                                          : Number.parseInt(raw, 10),
                                    }));
                                  }}
                                  placeholder="e.g. 2016"
                                />
                              )}
                            </FormField>

                            <FormField label="Public Contact Info">
                              {(fp) => (
                                <TextInput
                                  {...fp}
                                  value={regForm.publicContactInfo || ''}
                                  onChange={(e) =>
                                    setRegForm((p) => ({
                                      ...p,
                                      publicContactInfo: e.target.value,
                                    }))
                                  }
                                  placeholder="Optional public recruiting or admissions email"
                                />
                              )}
                            </FormField>
                          </div>
                        </details>
                      </div>
                    )}

                    {/* STEP 2: AUTHORIZED REPRESENTATIVE */}
                    {regWizardStep === 2 && (
                      <div className="space-y-6" data-testid="org-reg-panel-2">
                        <div className="space-y-1 border-b border-[var(--sw-border)] pb-3">
                          <h2 className="font-display font-bold text-lg">
                            02. Authorized Representative
                          </h2>
                          <p className="text-xs text-[var(--sw-muted)]">
                            Identify the person authorized to represent{' '}
                            <strong className="text-[var(--sw-ink)]">
                              {regForm.displayName.trim() || 'your organization'}
                            </strong>{' '}
                            during moderator review.
                          </p>
                        </div>

                        <div className="support-soft-panel p-4 text-xs text-[var(--sw-muted)] flex items-start gap-3">
                          <Lock
                            className="w-4 h-4 text-[var(--sw-accent)] shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <span>
                            Representative contact details stay strictly private
                            for EligibleIQ moderators and are never displayed on
                            your public organization profile.
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <FormField
                            label="Representative Full Name"
                            required
                            error={regErrors.representativeName}
                          >
                            {(fp) => (
                              <TextInput
                                {...fp}
                                value={regForm.representativeName}
                                onChange={(e) =>
                                  setRegForm((p) => ({
                                    ...p,
                                    representativeName: e.target.value,
                                  }))
                                }
                                placeholder="Full name of authorized staff member"
                              />
                            )}
                          </FormField>

                          <FormField
                            label="Official Designation / Role"
                            required
                            error={regErrors.representativeDesignation}
                          >
                            {(fp) => (
                              <TextInput
                                {...fp}
                                value={regForm.representativeDesignation}
                                onChange={(e) =>
                                  setRegForm((p) => ({
                                    ...p,
                                    representativeDesignation: e.target.value,
                                  }))
                                }
                                placeholder="e.g. Campus Recruiting Lead / Faculty Coordinator"
                              />
                            )}
                          </FormField>

                          <FormField
                            label="Official Work Email"
                            required
                            error={regErrors.representativeWorkEmail}
                            hint="Prefer an institutional or corporate email matching your official domain."
                          >
                            {(fp) => (
                              <TextInput
                                {...fp}
                                type="email"
                                value={regForm.representativeWorkEmail}
                                onChange={(e) =>
                                  setRegForm((p) => ({
                                    ...p,
                                    representativeWorkEmail: e.target.value,
                                  }))
                                }
                                placeholder="name@organization.org"
                              />
                            )}
                          </FormField>

                          <FormField label="Work Phone (Optional)">
                            {(fp) => (
                              <TextInput
                                {...fp}
                                type="tel"
                                value={regForm.representativePhone || ''}
                                onChange={(e) =>
                                  setRegForm((p) => ({
                                    ...p,
                                    representativePhone: e.target.value,
                                  }))
                                }
                                placeholder="Optional phone for moderator verification"
                              />
                            )}
                          </FormField>
                        </div>
                      </div>
                    )}

                    {/* STEP 3: VERIFICATION EVIDENCE */}
                    {regWizardStep === 3 && (
                      <div className="space-y-6" data-testid="org-reg-panel-3">
                        <div className="space-y-1 border-b border-[var(--sw-border)] pb-3">
                          <h2 className="font-display font-bold text-lg">
                            03. Verification Evidence (
                            {regForm.organizationType} Standard)
                          </h2>
                          <p className="text-xs text-[var(--sw-muted)]">
                            Provide organization-specific evidence so EligibleIQ
                            moderators can confirm authenticity.
                          </p>
                        </div>

                        {/* Type-Specific Requirement Guidance */}
                        <div
                          className="support-soft-panel p-4 space-y-2 text-xs text-[var(--sw-muted)]"
                          data-testid="org-reg-evidence-guidance"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[var(--sw-ink)] font-semibold">
                            <span>
                              {regForm.organizationType} Verification Checklist
                            </span>
                            <span className="text-[var(--sw-accent)]">
                              {reqSpec.registrationRequired
                                ? 'Registration ID required for verification'
                                : 'Registration ID optional for this type'}
                            </span>
                          </div>
                          <div>
                            <strong className="text-[var(--sw-ink)]">
                              Expected Domain:{' '}
                            </strong>
                            {reqSpec.expectedDomainHint}
                          </div>
                          <div>
                            <strong className="text-[var(--sw-ink)]">
                              Evidence Guidance:{' '}
                            </strong>
                            {reqSpec.supportingDocHint}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <FormField
                            label={reqSpec.registrationLabel}
                            required={reqSpec.registrationRequired}
                            error={regErrors.registrationIdentifier}
                          >
                            {(fp) => (
                              <TextInput
                                {...fp}
                                value={regForm.registrationIdentifier || ''}
                                onChange={(e) =>
                                  setRegForm((p) => ({
                                    ...p,
                                    registrationIdentifier: e.target.value,
                                  }))
                                }
                                placeholder="e.g. CIN / AISHE / DPIIT / Nodal ID"
                              />
                            )}
                          </FormField>

                          <FormField
                            label="Supporting Reference URL (Optional)"
                            error={regErrors.supportingReferences}
                          >
                            {(fp) => (
                              <TextInput
                                {...fp}
                                type="url"
                                value={regForm.supportingReferences || ''}
                                onChange={(e) =>
                                  setRegForm((p) => ({
                                    ...p,
                                    supportingReferences: e.target.value,
                                  }))
                                }
                                placeholder="https://official-portal.org/careers"
                              />
                            )}
                          </FormField>

                          <div className="sm:col-span-2">
                            <FormField
                              label={reqSpec.authorityProofLabel}
                              required
                              error={regErrors.authorityProofSummary}
                              hint="Minimum 10 characters when submitting for moderator verification."
                            >
                              {(fp) => (
                                <TextareaInput
                                  {...fp}
                                  rows={3}
                                  value={regForm.authorityProofSummary}
                                  onChange={(e) =>
                                    setRegForm((p) => ({
                                      ...p,
                                      authorityProofSummary: e.target.value,
                                    }))
                                  }
                                  placeholder="Explain your institutional or corporate authorization to publish opportunities on behalf of this organization..."
                                />
                              )}
                            </FormField>
                          </div>

                          <div className="sm:col-span-2">
                            <FormField label="Additional Notes for Moderators (Optional)">
                              {(fp) => (
                                <TextareaInput
                                  {...fp}
                                  rows={2}
                                  value={regForm.verificationNotesFromOrg || ''}
                                  onChange={(e) =>
                                    setRegForm((p) => ({
                                      ...p,
                                      verificationNotesFromOrg: e.target.value,
                                    }))
                                  }
                                  placeholder="Any context that helps moderators verify your domain, campus cell, or program mandate..."
                                />
                              )}
                            </FormField>
                          </div>
                        </div>

                        {/* Non-Automatic Verification Governance Notice */}
                        <div className="rounded-2xl border border-[var(--sw-violet-border)] bg-[var(--sw-violet-bg)] px-4 py-3.5 text-xs text-[var(--sw-ink)] flex items-start gap-3">
                          <ShieldCheck
                            className="w-4 h-4 text-[var(--sw-accent)] shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <span>
                            <strong>No automatic verification:</strong>{' '}
                            Submitting places{' '}
                            <strong>
                              {regForm.displayName.trim() || 'your organization'}
                            </strong>{' '}
                            in the EligibleIQ Moderator Queue (Pending
                            Verification). Approved status is only granted after
                            moderator review.
                          </span>
                        </div>
                      </div>
                    )}
                  </motion.div>
                </AnimatePresence>

                {/* Wizard Footer Controls */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-5 border-t border-[var(--sw-border)]">
                  <div className="flex flex-wrap items-center gap-2.5">
                    {regWizardStep > 1 && (
                      <Button
                        type="button"
                        variant="secondary"
                        data-testid="org-reg-back-btn"
                        onClick={handleRegWizardBack}
                      >
                        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                        <span>Back</span>
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      data-testid="org-reg-save-draft-local-btn"
                      onClick={() => handleSaveRegDraftLocally()}
                    >
                      <Save className="w-4 h-4" aria-hidden="true" />
                      <span>Save Draft</span>
                    </Button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    {regWizardStep < 3 ? (
                      <Button
                        type="button"
                        variant="primary"
                        data-testid="org-reg-next-btn"
                        onClick={handleRegWizardNext}
                      >
                        <span>
                          {regWizardStep === 1
                            ? 'Continue to Representative'
                            : 'Continue to Verification'}
                        </span>
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </Button>
                    ) : (
                      <>
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={isSubmittingOrg}
                          data-testid="org-reg-submit-draft-btn"
                          onClick={(e) => handleRegisterOrganization(e, false)}
                        >
                          Save as Draft Organization
                        </Button>
                        <Button
                          type="submit"
                          variant="primary"
                          disabled={isSubmittingOrg}
                          data-testid="org-reg-submit-verify-btn"
                        >
                          {isSubmittingOrg
                            ? 'Submitting...'
                            : 'Register & Submit for Verification'}
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </form>
            </div>
          )}
        </main>

        <AuthenticationModal
          isOpen={isAuthModalOpen}
          onClose={closeAuthModal}
          controller={authController}
          authenticatedUser={authenticatedUserSummary}
          providerCapabilities={providerCapabilities}
          migrationReport={migrationReport}
          isProfileIncomplete={isProfileIncomplete}
          trackedAppsCount={0}
          initialMode={authModalOptions.mode}
          initialMethod={authModalOptions.method}
          returnContext={authModalOptions.context}
          onSignOut={signOutUser}
        />
      </div>
    );
  }

  // ============================================================================
  // VIEW 5: MULTI-TENANT ORGANIZATION DASHBOARD (`/organization`) (PHASES 5–11)
  // ============================================================================

  if (user?.emailVerified && workspaceOwnerUid !== user.uid && workspaceError) {
    return (
      <div className="support-workspace min-h-screen flex items-center justify-center p-6">
        <div className="max-w-lg w-full">
          <ExperienceState
            kind={isOffline ? 'offline' : 'unavailable'}
            variant="page"
            headingLevel="h1"
            eyebrow="Organization Dashboard"
            title={
              isOffline
                ? 'Offline connection'
                : 'Organization workspace unavailable'
            }
            description={sanitizeUserFacingError(
              workspaceError,
              'Your organization workspace could not be loaded right now.'
            )}
            onRetry={() => void reloadWorkspace()}
            retryLabel="Retry loading workspace"
            retryDisabled={isOffline}
            secondaryActionHref="/organizations"
            secondaryActionLabel="Organizations Overview"
          />
        </div>
      </div>
    );
  }
  if (!isAuthReady || (user?.emailVerified && workspaceOwnerUid !== user.uid)) {
    return (
      <div className="support-workspace min-h-screen flex items-center justify-center p-6">
        <div className="max-w-lg w-full">
          <ExperienceState
            kind="loading"
            variant="page"
            skeleton="detail"
            skeletonCount={2}
            eyebrow="Organization Dashboard"
            title="Verifying Organization Dashboard Session..."
            description="Checking tenant memberships, invitations, and verified organization permissions."
          />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="support-workspace min-h-screen flex items-center justify-center p-6">
        <div className="max-w-xl w-full">
          <ExperienceState
            kind="auth-required"
            variant="page"
            headingLevel="h1"
            eyebrow="Organization Portal"
            title="Organization Dashboard Sign-In Required"
            description="Sign in with your authorized account to access your employer, university, or organization dashboard, manage opportunity submissions, or accept a team invitation."
            secondaryActionLabel="Sign In to Organization Portal"
            onSecondaryAction={() => openAuthModal({ mode: 'login' })}
            actionHref="/organizations"
            actionLabel="Public Organizations Overview"
          />
        </div>
        <AuthenticationModal
          isOpen={isAuthModalOpen}
          onClose={closeAuthModal}
          controller={authController}
          authenticatedUser={authenticatedUserSummary}
          providerCapabilities={providerCapabilities}
          migrationReport={migrationReport}
          isProfileIncomplete={isProfileIncomplete}
          trackedAppsCount={0}
          initialMode={authModalOptions.mode}
          initialMethod={authModalOptions.method}
          returnContext={authModalOptions.context}
          onSignOut={signOutUser}
        />
      </div>
    );
  }

  if (!user.emailVerified) {
    return (
      <div className="support-workspace min-h-screen flex items-center justify-center p-6">
        <div className="max-w-xl w-full">
          <ExperienceState
            kind="restricted"
            variant="page"
            headingLevel="h1"
            eyebrow="Verification Gate"
            title="Verified Email Required for Organization Dashboard"
            description={`Your account (${user.email || user.uid}) does not have a verified email address. Organization workspace loading, invitations, and membership actions fail closed until email verification is complete.`}
            actionHref="/organizations"
            actionLabel="Public Organizations Overview"
            secondaryActionHref="/"
            secondaryActionLabel="Return to Student Radar"
          />
        </div>
      </div>
    );
  }

  if (!activeOrganization || !activeMembership) {
    return (
      <div className="support-workspace min-h-screen flex flex-col">
        <header className="support-header eiq-glass-nav px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 font-display font-bold text-base">
            <BrandLogo size="sm" showWordmark={true} />
            <span className="text-xs font-medium text-[var(--sw-muted)]">
              · Organization Dashboard
            </span>
          </Link>
          <ThemeToggle />
        </header>
        <main className="max-w-3xl mx-auto w-full p-6 sm:p-10 space-y-6">
          {myPendingInvitations.length > 0 && (
            <div className="support-surface border-[var(--sw-violet-border)] p-6 space-y-3">
              <h2 className="font-display font-bold text-base">
                Pending Organization Team Invitations (
                {myPendingInvitations.length})
              </h2>
              {myPendingInvitations.map((inv) => (
                <div
                  key={inv.id}
                  className="support-soft-panel flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 text-xs"
                >
                  <div>
                    <div className="font-semibold">{inv.organizationName}</div>
                    <div className="text-[var(--sw-muted)] tabular-nums">
                      Role: {ORGANIZATION_ROLE_LABELS[inv.assignedRole]} ·
                      Expires: {inv.expiresAt}
                    </div>
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={teamActionBusyId !== null}
                    onClick={() => handleAcceptInvitation(inv)}
                  >
                    {teamActionBusyId === `accept_${inv.id}`
                      ? 'Confirming...'
                      : 'Accept Invitation'}
                  </Button>
                </div>
              ))}
            </div>
          )}

          <ExperienceState
            kind="empty"
            variant="section"
            headingLevel="h1"
            eyebrow="Organization Membership"
            title={`No Organization Dashboard Linked to ${user.email}`}
            description="Your personal account is active, but you are not yet a member of an employer, university, or nonprofit organization workspace."
            actionHref="/organizations/register"
            actionLabel="Register New Organization"
            secondaryActionHref="/"
            secondaryActionLabel="Return to Student Radar"
          />
        </main>
      </div>
    );
  }

  // Role-filtered Sidebar Navigation Items (Phase 5.1)
  const navItems: {
    id: OrganizationDashboardTab;
    label: string;
    icon: React.ReactNode;
    visible: boolean;
    badge?: number;
  }[] = [
    {
      id: 'overview',
      label: 'Overview',
      icon: <LayoutDashboard className="w-4 h-4" />,
      visible: true,
    },
    {
      id: 'profile',
      label: 'Organization Profile',
      icon: <Building2 className="w-4 h-4" />,
      visible: true,
    },
    {
      id: 'opportunities',
      label: 'Opportunities',
      icon: <Briefcase className="w-4 h-4" />,
      visible: true,
      badge: orgSubmissions.filter((s) => s.workflowState === 'published')
        .length,
    },
    {
      id: 'submissions',
      label: 'Submissions',
      icon: <FileText className="w-4 h-4" />,
      visible: true,
      badge: orgSubmissions.filter(
        (s) =>
          s.workflowState === 'pending_review' ||
          s.workflowState === 'needs_changes'
      ).length,
    },
    {
      id: 'campaigns',
      label: 'Campaigns',
      icon: <Megaphone className="w-4 h-4" />,
      visible: true,
      badge: orgCampaigns.length,
    },
    {
      id: 'analytics',
      label: 'Analytics',
      icon: <BarChart3 className="w-4 h-4" />,
      visible: hasOrganizationPermission(
        activeMembership.role,
        'view_org_analytics'
      ),
    },
    {
      id: 'team',
      label: 'Team Members',
      icon: <Users className="w-4 h-4" />,
      visible: hasOrganizationPermission(
        activeMembership.role,
        'view_team_members'
      ),
      badge: orgMembers.length,
    },
    {
      id: 'verification',
      label: 'Verification',
      icon: <ShieldCheck className="w-4 h-4" />,
      visible: true,
    },
    {
      id: 'activity',
      label: 'Activity & Alerts',
      icon: <Bell className="w-4 h-4" />,
      visible: true,
      badge: orgNotifications.filter((n) => !n.read).length,
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: <Settings className="w-4 h-4" />,
      visible: hasOrganizationPermission(
        activeMembership.role,
        'manage_org_settings'
      ),
    },
  ];

  const verifInfo =
    VERIFICATION_STATUS_EXPLANATIONS[activeOrganization.verificationStatus];

  const canSubmitOpportunityForReview = hasOrganizationPermission(
    activeMembership.role,
    'submit_opportunity_for_review'
  );

  const lifecycleCounts = countSubmissionsByLifecycleState(
    orgSubmissions,
    activeOrganization.id
  );

  const filteredSubmissions = filterAndSortOrganizationSubmissions({
    submissions: orgSubmissions,
    organizationId: activeOrganization.id,
    statusFilter: submissionFilter,
    categoryFilter: submissionCategoryFilter,
    query: submissionQuery,
    sortBy: submissionSort,
  });

  const hasActiveManagementFilters =
    submissionFilter !== 'all' ||
    submissionCategoryFilter !== 'all' ||
    submissionQuery.trim().length > 0 ||
    submissionSort !== 'status_priority';

  const publicListingPreview = previewingSubmission
    ? buildSanitizedPublicListingPreview(
        previewingSubmission,
        activeOrganization
      )
    : null;

  return (
    <div className="support-workspace min-h-screen flex flex-col">
      <a href="#main-content" className="eiq-skip-link">
        Skip to main content
      </a>
      {/* Top Organization Dashboard Header */}
      <header className="support-header sticky top-0 z-30 eiq-glass-nav px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <Link
            href="/"
            className="inline-flex items-center gap-2 min-h-[44px] text-xs font-semibold text-[var(--sw-muted)] hover:text-[var(--sw-ink)] shrink-0 whitespace-nowrap"
          >
            <BrandLogo size="sm" showWordmark={false} />
            <span className="hidden sm:inline">Discover</span>
          </Link>
          <span className="text-[var(--sw-border)]">|</span>
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-display font-bold text-sm sm:text-base truncate">
              {activeOrganization.displayName}
            </span>
            <span className="hidden md:inline text-xs text-[var(--sw-muted)] shrink-0">
              · {activeOrganization.verificationStatus}
            </span>
          </div>
        </div>

        {/* Multi-Organization Switcher + Role Indicator + ThemeToggle */}
        <div className="flex items-center gap-2 shrink-0 min-w-0">
          {userOrganizations.length > 1 && (
            <select
              aria-label="Switch active organization workspace"
              value={activeOrganization.id}
              onChange={(e) => handleSwitchOrganization(e.target.value)}
              className="hidden sm:block max-w-[240px] min-h-[40px] px-2.5 py-1.5 rounded-xl border border-[var(--sw-border)] text-xs font-semibold"
            >
              {userOrganizations.map((org) => (
                <option key={org.id} value={org.id}>
                  Switch: {org.displayName}
                </option>
              ))}
            </select>
          )}

          <span className="hidden lg:inline text-xs text-[var(--sw-muted)]">
            Role:{' '}
            <strong className="text-[var(--sw-ink)]">
              {ORGANIZATION_ROLE_LABELS[activeMembership.role]}
            </strong>
          </span>

          {isAdmin && (
            <Link
              href="/admin/organizations"
              className="px-2.5 min-h-[40px] sm:min-h-[36px] inline-flex items-center rounded-lg bg-[var(--sw-violet-bg)] text-[var(--sw-accent)] border border-[var(--sw-violet-border)] text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <span className="hidden min-[400px]:inline">Admin Console</span>
              <span className="min-[400px]:hidden">Admin</span>
            </Link>
          )}

          <ThemeToggle />
        </div>
      </header>

      <div className="flex-1 max-w-[1440px] w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 px-3 sm:px-6 py-4 sm:py-6">
        {/* Sidebar */}
        <aside className="lg:col-span-3 xl:col-span-2 space-y-3 sm:space-y-4 min-w-0">
          {userOrganizations.length > 1 && (
            <div className="sm:hidden">
              <label className="block text-xs font-semibold text-[var(--sw-muted)] mb-1">
                Active Organization
              </label>
              <select
                aria-label="Switch active organization workspace"
                value={activeOrganization.id}
                onChange={(e) => handleSwitchOrganization(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--sw-border)] bg-[var(--sw-surface)] text-base font-semibold"
              >
                {userOrganizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.displayName}
                  </option>
                ))}
              </select>
            </div>
          )}

          <nav
            aria-label="Organization workspace navigation"
            className="support-sidebar support-org-nav"
          >
            {navItems
              .filter((item) => item.visible)
              .map((item) => {
                const isActive =
                  activeTab === item.id ||
                  (activeTab === 'create_opportunity' &&
                    item.id === 'opportunities');
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[var(--sw-action)] text-white'
                        : 'text-[var(--sw-muted)]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      {item.icon}
                      <span className="truncate">{item.label}</span>
                    </span>
                    {typeof item.badge === 'number' && item.badge > 0 && (
                      <span className="font-mono text-[11px] tabular-nums">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
          </nav>

          {hasOrganizationPermission(
            activeMembership.role,
            'create_edit_opportunity'
          ) && (
            <Button
              variant="primary"
              className="w-full justify-center min-h-[44px]"
              onClick={handleStartNewOpportunity}
              iconLeft={<Plus className="w-4 h-4" />}
            >
              New Opportunity
            </Button>
          )}

          <div className="support-secondary-links flex flex-wrap lg:flex-col items-center lg:items-stretch justify-between gap-2 text-xs">
            <div className="font-semibold hidden lg:block">Public profile</div>
            <Link
              href={`/organizations/${activeOrganization.slug}`}
              className="inline-flex items-center min-h-[36px] text-[var(--sw-accent)] hover:underline truncate max-w-full"
            >
              /organizations/{activeOrganization.slug}
            </Link>
            <Link
              href="/organizations/register"
              className="inline-flex items-center min-h-[36px] text-[var(--sw-muted)] hover:underline"
            >
              + Register Another Organization
            </Link>
          </div>
        </aside>

        {/* Main Workspace Viewport */}
        <main id="main-content" tabIndex={-1} className="lg:col-span-9 xl:col-span-10 space-y-5 min-w-0 focus:outline-none">
          <RefreshFreshnessBar
            isRefreshing={isRefreshingWorkspace}
            isOffline={isOffline}
            errorMessage={workspaceError}
            lastUpdatedAt={workspaceLastSyncedAt}
            onRefresh={() => void reloadWorkspace(undefined, { preserveLoaded: true })}
            label="Organization Workspace"
          />

          {banner && (
            <div
              role="status"
              className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
                banner.type === 'success'
                  ? 'support-status-ok'
                  : 'support-status-err'
              }`}
            >
              <span>{banner.text}</span>
              <button
                type="button"
                onClick={() => setBanner(null)}
                className="text-xs underline cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Pending Invitations Notice */}
          {myPendingInvitations.length > 0 && (
            <div className="support-surface border-[var(--sw-violet-border)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div>
                <span className="font-semibold">
                  You have {myPendingInvitations.length} pending team
                  invitation(s):{' '}
                </span>
                {myPendingInvitations
                  .map((i) => i.organizationName)
                  .join(', ')}
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={() =>
                  handleAcceptInvitation(myPendingInvitations[0])
                }
              >
                Accept Invitation
              </Button>
            </div>
          )}

          {/* Verification Notice Banner if not yet Verified (Phase 5.3) */}
          {activeOrganization.verificationStatus !== 'Verified' && (
            <div className="support-status-warn rounded-2xl p-5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="font-display font-bold text-sm flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>
                    {verifInfo.headline} ({activeOrganization.verificationStatus}
                    )
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('verification')}
                  className="text-xs font-semibold underline cursor-pointer whitespace-nowrap"
                >
                  Manage Verification →
                </button>
              </div>
              <p className="text-xs leading-relaxed">
                {verifInfo.description}
              </p>
              {activeOrganization.verificationDecisionReason && (
                <div className="text-xs font-semibold">
                  Moderator Note: {activeOrganization.verificationDecisionReason}
                </div>
              )}
            </div>
          )}

          {/* ===============================================================
              TAB 1: OVERVIEW (D05.03 ACTION-FIRST DASHBOARD)
             =============================================================== */}
          {activeTab === 'overview' &&
            dashboardMetrics &&
            dashboardActionSummary && (
              <div className="space-y-6" data-testid="d05-org-dashboard">
                <section className={orgStyles.dashboardLead}>
                  <div className="space-y-1.5 max-w-2xl">
                    <small>
                      {activeOrganization.organizationType}
                      {[activeOrganization.city, activeOrganization.stateRegion]
                        .filter(Boolean)
                        .length > 0 && (
                        <span>
                          {' '}
                          ·{' '}
                          {[
                            activeOrganization.city,
                            activeOrganization.stateRegion,
                          ]
                            .filter(Boolean)
                            .join(', ')}
                        </span>
                      )}{' '}
                      · Verification: {activeOrganization.verificationStatus}
                    </small>
                    <h1>Welcome, {activeMembership.displayName}</h1>
                    <p className="text-sm">
                      {dashboardActionSummary.needsChanges.length > 0
                        ? `${dashboardActionSummary.needsChanges.length} submission${dashboardActionSummary.needsChanges.length === 1 ? '' : 's'} need updates before publication.`
                        : dashboardActionSummary.pendingReview.length > 0
                          ? `${dashboardActionSummary.pendingReview.length} listing${dashboardActionSummary.pendingReview.length === 1 ? '' : 's'} currently under editorial review.`
                          : 'Prepare verified listings, respond to moderation feedback and track active deadlines.'}
                    </p>
                  </div>
                  <div className={orgStyles.quickActions}>
                    {canCreateEditOpportunity && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={handleStartNewOpportunity}
                        iconLeft={<Plus className="w-4 h-4" />}
                      >
                        Create Opportunity
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setShowPublicProfilePreview(true)}
                      iconLeft={<Eye className="w-4 h-4" />}
                    >
                      Preview Public Profile
                    </Button>
                  </div>
                </section>

                {/* Actionable Status Filter Ribbon (Real Tenant Counts Only) */}
                <div
                  className={orgStyles.statusRibbon}
                  aria-label="Organization pipeline status"
                >
                  <button
                    type="button"
                    className={orgStyles.statusRibbonItem}
                    onClick={() => {
                      setSubmissionFilter('needs_changes');
                      setActiveTab('submissions');
                    }}
                  >
                    <span className={orgStyles.statusRibbonLabel}>
                      Changes Requested
                    </span>
                    <span
                      className={`${orgStyles.statusRibbonCount} ${
                        dashboardMetrics.needsChanges > 0
                          ? orgStyles.statusRibbonCountCoral
                          : ''
                      }`}
                    >
                      {dashboardMetrics.needsChanges}
                    </span>
                  </button>

                  <button
                    type="button"
                    className={orgStyles.statusRibbonItem}
                    onClick={() => {
                      setSubmissionFilter('pending_review');
                      setActiveTab('submissions');
                    }}
                  >
                    <span className={orgStyles.statusRibbonLabel}>
                      Pending Review
                    </span>
                    <span
                      className={`${orgStyles.statusRibbonCount} ${
                        dashboardMetrics.pendingReview > 0
                          ? orgStyles.statusRibbonCountViolet
                          : ''
                      }`}
                    >
                      {dashboardMetrics.pendingReview}
                    </span>
                  </button>

                  <button
                    type="button"
                    className={orgStyles.statusRibbonItem}
                    onClick={() => {
                      setSubmissionFilter('published');
                      setActiveTab('submissions');
                    }}
                  >
                    <span className={orgStyles.statusRibbonLabel}>
                      Published Live
                    </span>
                    <span className={orgStyles.statusRibbonCount}>
                      {dashboardMetrics.publishedOpportunities}
                    </span>
                  </button>

                  <button
                    type="button"
                    className={orgStyles.statusRibbonItem}
                    onClick={() => setActiveTab('opportunities')}
                  >
                    <span className={orgStyles.statusRibbonLabel}>
                      Closing Soon (&le;7d)
                    </span>
                    <span
                      className={`${orgStyles.statusRibbonCount} ${
                        dashboardMetrics.opportunitiesApproachingDeadline > 0
                          ? orgStyles.statusRibbonCountBlue
                          : ''
                      }`}
                    >
                      {dashboardMetrics.opportunitiesApproachingDeadline}
                    </span>
                  </button>
                </div>

                {/* Priority Action Queue */}
                <section
                  className={orgStyles.actionQueueSection}
                  aria-label="Priority actions"
                  data-testid="d05-action-queue"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display font-bold text-base text-[var(--sw-ink)]">
                        Needs Your Attention
                      </h2>
                      <p className="text-xs text-[var(--sw-muted)]">
                        Live actions prioritized from your organization&apos;s
                        verification state, moderation queue and upcoming
                        deadlines.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSubmissionFilter('all');
    setSubmissionQuery('');
                        setActiveTab('submissions');
                      }}
                      className="text-xs font-semibold text-[var(--sw-accent)] hover:underline cursor-pointer whitespace-nowrap"
                    >
                      Full Queue &rarr;
                    </button>
                  </div>

                  {dashboardActionSummary.priorityActions.length === 0 ? (
                    <div className="support-surface p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="font-display font-bold text-sm text-[var(--sw-ink)]">
                          Workspace is up to date
                        </div>
                        <p className="text-xs text-[var(--sw-muted)]">
                          No pending moderation revisions or urgent deadlines
                          right now. Start a new listing whenever your next
                          opportunity opens.
                        </p>
                      </div>
                      {canCreateEditOpportunity && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={handleStartNewOpportunity}
                          iconLeft={<Plus className="w-4 h-4" />}
                        >
                          Create Opportunity
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className={orgStyles.actionQueueGrid}>
                      {dashboardActionSummary.priorityActions.map((item) => {
                        const toneClass =
                          item.tone === 'coral'
                            ? orgStyles.actionToneCoral
                            : item.tone === 'blue'
                              ? orgStyles.actionToneBlue
                              : orgStyles.actionToneViolet;
                        const eyebrowClass =
                          item.tone === 'coral'
                            ? orgStyles.actionEyebrowCoral
                            : item.tone === 'blue'
                              ? orgStyles.actionEyebrowBlue
                              : orgStyles.actionEyebrowViolet;
                        return (
                          <article
                            key={item.id}
                            className={`${orgStyles.actionCard} ${toneClass}`}
                          >
                            <div className="space-y-1.5">
                              <div
                                className={`${orgStyles.actionEyebrow} ${eyebrowClass}`}
                              >
                                {item.eyebrow}
                              </div>
                              <h3 className="font-display font-bold text-sm text-[var(--sw-ink)] leading-snug">
                                {item.title}
                              </h3>
                              <p className="text-xs text-[var(--sw-muted)] leading-relaxed">
                                {item.detail}
                              </p>
                            </div>
                            <div className={orgStyles.actionFooter}>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  if (item.target.kind === 'tab') {
                                    setActiveTab(item.target.tab);
                                  } else if (
                                    item.target.kind === 'new_opportunity'
                                  ) {
                                    handleStartNewOpportunity();
                                  } else {
                                    const targetSubmissionId =
                                      item.target.submissionId;
                                    const found = orgSubmissions.find(
                                      (s) => s.id === targetSubmissionId
                                    );
                                    if (found) {
                                      handleLoadSubmissionForEdit(found);
                                    } else {
                                      setActiveTab('submissions');
                                    }
                                  }
                                }}
                                iconRight={<ArrowRight className="w-3.5 h-3.5" />}
                              >
                                {item.ctaLabel}
                              </Button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Two-Column Action Workspace: Listings Pipeline + Deadlines & Verification */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-7 support-surface p-5 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 className="font-display font-bold text-sm tabular-nums text-[var(--sw-ink)]">
                          Opportunity Pipeline ({orgSubmissions.length})
                        </h2>
                        <p className="text-xs text-[var(--sw-muted)]">
                          Every listing passes EligibleIQ moderation before
                          students see it.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSubmissionFilter('all');
    setSubmissionQuery('');
                          setActiveTab('submissions');
                        }}
                        className="text-xs font-semibold text-[var(--sw-accent)] hover:underline cursor-pointer whitespace-nowrap"
                      >
                        View All &rarr;
                      </button>
                    </div>

                    {orgSubmissions.length === 0 ? (
                      <ExperienceState
                        kind="empty"
                        variant="inline"
                        title="No opportunities submitted yet"
                        description="Create your first opportunity in the studio to preview how students will see it and submit it to our editorial moderation queue."
                        secondaryActionLabel={
                          canCreateEditOpportunity ? 'Create Opportunity' : undefined
                        }
                        onSecondaryAction={
                          canCreateEditOpportunity ? handleStartNewOpportunity : undefined
                        }
                      />
                    ) : (
                      <div className="space-y-2.5">
                        {orgSubmissions.slice(0, 6).map((sub) => (
                          <div
                            key={sub.id}
                            className="support-soft-panel p-3.5 space-y-2 text-xs"
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="min-w-0 space-y-0.5">
                                <div className="font-semibold text-[var(--sw-ink)] truncate">
                                  {sub.title}
                                </div>
                                <div className="text-[var(--sw-muted)] tabular-nums">
                                  {sub.category} · Deadline:{' '}
                                  <span className="font-mono">
                                    {sub.deadline || 'Unspecified'}
                                  </span>{' '}
                                  ·{' '}
                                  <strong
                                    className={
                                      sub.workflowState === 'needs_changes'
                                        ? 'text-[var(--sw-coral)]'
                                        : 'text-[var(--sw-accent)]'
                                    }
                                  >
                                    {
                                      ORG_SUBMISSION_STATE_LABELS[
                                        sub.workflowState
                                      ]
                                    }
                                  </strong>
                                </div>
                              </div>
                              {canCreateEditOpportunity && (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() =>
                                    handleLoadSubmissionForEdit(sub)
                                  }
                                >
                                  {sub.workflowState === 'needs_changes'
                                    ? 'Revise'
                                    : sub.workflowState === 'draft'
                                      ? 'Continue'
                                      : 'Edit'}
                                </Button>
                              )}
                            </div>
                            {sub.workflowState === 'needs_changes' &&
                              sub.reviewerFeedback && (
                                <div className="rounded-xl border border-[var(--sw-coral-border)] bg-[var(--sw-coral-bg)] px-3 py-2 text-[var(--sw-coral)] text-xs">
                                  <strong>Moderator feedback: </strong>
                                  {sub.reviewerFeedback}
                                </div>
                              )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="lg:col-span-5 space-y-4">
                    {/* Important Deadlines */}
                    <div className="support-surface p-5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="font-display font-bold text-sm text-[var(--sw-ink)] flex items-center gap-2">
                          <Clock className="w-4 h-4 text-[var(--sw-accent)]" />
                          <span>Important Deadlines</span>
                        </h2>
                        <button
                          type="button"
                          onClick={() => setActiveTab('opportunities')}
                          className="text-xs font-semibold text-[var(--sw-accent)] hover:underline cursor-pointer whitespace-nowrap"
                        >
                          Listings &rarr;
                        </button>
                      </div>

                      {dashboardActionSummary.upcomingDeadlines.length === 0 ? (
                        <p className="text-xs text-[var(--sw-muted)] leading-relaxed">
                          No active or pending listings have an upcoming calendar
                          deadline yet.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {dashboardActionSummary.upcomingDeadlines
                            .slice(0, 4)
                            .map((dl) => (
                              <div
                                key={dl.id}
                                className={orgStyles.deadlineRow}
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-[var(--sw-ink)] truncate">
                                    {dl.title}
                                  </div>
                                  <div className="text-[11px] text-[var(--sw-muted)] tabular-nums">
                                    {dl.deadline} ·{' '}
                                    {
                                      ORG_SUBMISSION_STATE_LABELS[
                                        dl.workflowState
                                      ]
                                    }
                                  </div>
                                </div>
                                <span
                                  className={`${orgStyles.deadlineCountdown} ${
                                    dl.isUrgent
                                      ? orgStyles.deadlineUrgent
                                      : orgStyles.deadlineUpcoming
                                  }`}
                                >
                                  {dl.daysRemaining === 0
                                    ? 'Today'
                                    : `${dl.daysRemaining}d left`}
                                </span>
                              </div>
                            ))}
                        </div>
                      )}
                    </div>

                    {/* Verification & Team Readiness */}
                    <div className="support-surface p-5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="font-display font-bold text-sm text-[var(--sw-ink)]">
                          Verification &amp; Team
                        </h2>
                        <span
                          className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold ${
                            activeOrganization.verificationStatus === 'Verified'
                              ? 'support-status-ok'
                              : 'support-status-warn'
                          }`}
                        >
                          {activeOrganization.verificationStatus}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--sw-muted)] leading-relaxed">
                        {verifInfo.headline}. {orgMembers.length} active member
                        {orgMembers.length === 1 ? '' : 's'} ·{' '}
                        {dashboardMetrics.draftOpportunities} draft
                        {dashboardMetrics.draftOpportunities === 1 ? '' : 's'}.
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setActiveTab('verification')}
                        >
                          Verification Vault
                        </Button>
                        {hasOrganizationPermission(
                          activeMembership.role,
                          'view_team_members'
                        ) && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setActiveTab('team')}
                          >
                            Manage Team ({orgMembers.length})
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* Campaigns */}
                    <div className="support-surface p-5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="font-display font-bold text-sm tabular-nums text-[var(--sw-ink)]">
                          Campaigns ({orgCampaigns.length})
                        </h2>
                        <button
                          type="button"
                          onClick={() => setActiveTab('campaigns')}
                          className="text-xs font-semibold text-[var(--sw-accent)] hover:underline cursor-pointer whitespace-nowrap"
                        >
                          Manage &rarr;
                        </button>
                      </div>

                      {orgCampaigns.length === 0 ? (
                        <div className="support-soft-panel p-3.5 flex items-center justify-between gap-3 text-xs">
                          <span className="text-[var(--sw-muted)]">
                            Group related opportunities into a seasonal drive.
                          </span>
                          {hasOrganizationPermission(
                            activeMembership.role,
                            'create_edit_campaign'
                          ) && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setActiveTab('campaigns')}
                            >
                              Create
                            </Button>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {orgCampaigns.slice(0, 3).map((camp) => (
                            <div
                              key={camp.id}
                              className="support-soft-panel p-3 flex items-center justify-between gap-3 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-[var(--sw-ink)] truncate">
                                  {camp.title}
                                </div>
                                <div className="text-[var(--sw-muted)] tabular-nums">
                                  {camp.startDate} to {camp.endDate} ·{' '}
                                  <strong>{camp.status}</strong>
                                </div>
                              </div>
                              {camp.status === 'Published' && camp.publicVisibility && (
                                <Link
                                  href={`/campaigns/${camp.slug}`}
                                  className="text-xs font-semibold text-[var(--sw-accent)] underline shrink-0 whitespace-nowrap"
                                >
                                  Public Page
                                </Link>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

          {/* ===============================================================
              TAB 2: D05.06 ORGANIZATION PROFILE EDITOR & LIVE PUBLIC PREVIEW
             =============================================================== */}
          {activeTab === 'profile' &&
            (() => {
              const canEditProfile = hasOrganizationPermission(
                activeMembership.role,
                'edit_org_profile'
              );
              const profileImpact = detectProfileVerificationImpact(
                activeOrganization,
                profileDraft
              );
              const liveProfilePreview = buildSanitizedLiveProfilePreview({
                organization: activeOrganization,
                draft: profileDraft,
                orgSubmissions,
                orgCampaigns,
              });
              const logoInputInvalid = Boolean(
                profileDraft.logoUrl.trim() &&
                  !isSafeOrganizationHttpUrl(profileDraft.logoUrl)
              );

              return (
                <div
                  className={orgStyles.profileStudioShell}
                  data-testid="d05-organization-profile-editor"
                >
                  {/* Editorial Profile Studio Header */}
                  <header className={orgStyles.profileEditorHeader}>
                    <div className={orgStyles.manageHeroCopy}>
                      <span className={orgStyles.eyebrow}>
                        Public Identity Studio · {activeOrganization.displayName}
                      </span>
                      <h1 className={orgStyles.manageHeroTitle}>
                        Your public identity
                      </h1>
                      <p className={orgStyles.manageHeroLead}>
                        Shape how students see your organization on{' '}
                        <code className="font-mono text-[var(--sw-ink)]">
                          /organizations/{activeOrganization.slug}
                        </code>
                        . Safe public updates keep your verification intact,
                        while legal entity or official website changes trigger
                        moderator re-verification.
                      </p>
                    </div>

                    <div className={orgStyles.manageHeroActions}>
                      {profileImpact.isCurrentlyAuthoritativelyVerified && (
                        <Link
                          href={`/organizations/${encodeURIComponent(activeOrganization.slug)}`}
                          className={orgStyles.manageLiveLink}
                        >
                          <ExternalLink className="w-4 h-4" />
                          Open Live Profile
                        </Link>
                      )}
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => setShowPublicProfilePreview(true)}
                        iconLeft={<Eye className="w-4 h-4" />}
                      >
                        Full Public Preview
                      </Button>
                    </div>
                  </header>

                  <div
                    className={`${orgStyles.mobilePreviewToggleBar} ${orgStyles.mobilePreviewToggleBarProfile}`}
                  >
                    <span className="text-xs font-semibold text-[var(--sw-ink)]">
                      Live Student-Facing Profile Preview
                    </span>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="min-h-[44px]"
                      aria-expanded={showMobileProfilePreview}
                      onClick={() =>
                        setShowMobileProfilePreview((prev) => !prev)
                      }
                      iconLeft={<Eye className="w-4 h-4" />}
                    >
                      {showMobileProfilePreview
                        ? 'Hide Live Preview'
                        : 'Show Live Preview'}
                    </Button>
                  </div>

                  <div className={orgStyles.profileStudioGrid}>
                    {/* Left Column: Structured Profile Editor Form */}
                    <form
                      onSubmit={handleSaveProfileChanges}
                      className={orgStyles.profileFormStack}
                    >
                      {/* Section 01: Public Identity & Branding */}
                      <section className={orgStyles.profileSectionCard}>
                        <div className={orgStyles.profileSectionTop}>
                          <div className={orgStyles.profileSectionTitleWrap}>
                            <span className={orgStyles.profileSectionCode}>
                              SECTION 01
                            </span>
                            <h2 className={orgStyles.profileSectionTitle}>
                              Public identity &amp; brand presentation
                            </h2>
                            <p className={orgStyles.profileSectionDesc}>
                              Visible to students on your public profile header
                              and opportunity listings.
                            </p>
                          </div>
                          <span className={orgStyles.profileScopeSafe}>
                            Safe public edits
                          </span>
                        </div>

                        <div className={orgStyles.profileFieldGrid}>
                          <FormField label="Public Display Name" required>
                            {(fp) => (
                              <TextInput
                                {...fp}
                                disabled={!canEditProfile}
                                value={profileDraft.displayName}
                                onChange={(e) =>
                                  setProfileDraft((p) => ({
                                    ...p,
                                    displayName: e.target.value,
                                  }))
                                }
                              />
                            )}
                          </FormField>

                          <FormField
                            label="Organization Logo URL (Optional)"
                            error={
                              logoInputInvalid
                                ? 'Enter a valid https:// or http:// image URL.'
                                : undefined
                            }
                          >
                            {(fp) => (
                              <TextInput
                                {...fp}
                                type="url"
                                disabled={!canEditProfile}
                                placeholder="https://example.org/logo.png"
                                value={profileDraft.logoUrl}
                                onChange={(e) =>
                                  setProfileDraft((p) => ({
                                    ...p,
                                    logoUrl: e.target.value,
                                  }))
                                }
                              />
                            )}
                          </FormField>

                          <div className={orgStyles.profileFieldSpanFull}>
                            <FormField label="Public Introduction">
                              {(fp) => (
                                <TextareaInput
                                  {...fp}
                                  rows={4}
                                  disabled={!canEditProfile}
                                  placeholder="Share a concise, factual introduction to your organization and the student programs you run."
                                  value={profileDraft.description}
                                  onChange={(e) =>
                                    setProfileDraft((p) => ({
                                      ...p,
                                      description: e.target.value,
                                    }))
                                  }
                                />
                              )}
                            </FormField>
                          </div>
                        </div>
                      </section>

                      {/* Section 02: Location, Domain & Public Contact */}
                      <section className={orgStyles.profileSectionCard}>
                        <div className={orgStyles.profileSectionTop}>
                          <div className={orgStyles.profileSectionTitleWrap}>
                            <span className={orgStyles.profileSectionCode}>
                              SECTION 02
                            </span>
                            <h2 className={orgStyles.profileSectionTitle}>
                              Location, domain &amp; public contact
                            </h2>
                            <p className={orgStyles.profileSectionDesc}>
                              Helps students verify where your organization
                              operates and reach your public recruitment desk.
                            </p>
                          </div>
                          <span className={orgStyles.profileScopeSafe}>
                            Keeps verification active
                          </span>
                        </div>

                        <div className={orgStyles.profileFieldGrid}>
                          <FormField label="City (Public)">
                            {(fp) => (
                              <TextInput
                                {...fp}
                                disabled={!canEditProfile}
                                value={profileDraft.city}
                                onChange={(e) =>
                                  setProfileDraft((p) => ({
                                    ...p,
                                    city: e.target.value,
                                  }))
                                }
                              />
                            )}
                          </FormField>

                          <FormField label="State / Region (Public)">
                            {(fp) => (
                              <TextInput
                                {...fp}
                                disabled={!canEditProfile}
                                value={profileDraft.stateRegion}
                                onChange={(e) =>
                                  setProfileDraft((p) => ({
                                    ...p,
                                    stateRegion: e.target.value,
                                  }))
                                }
                              />
                            )}
                          </FormField>

                          <FormField label="Country (Public)">
                            {(fp) => (
                              <TextInput
                                {...fp}
                                disabled={!canEditProfile}
                                value={profileDraft.country}
                                onChange={(e) =>
                                  setProfileDraft((p) => ({
                                    ...p,
                                    country: e.target.value,
                                  }))
                                }
                              />
                            )}
                          </FormField>

                          <FormField label="Industry / Academic Domain (Public)">
                            {(fp) => (
                              <TextInput
                                {...fp}
                                disabled={!canEditProfile}
                                value={profileDraft.industryDomain}
                                onChange={(e) =>
                                  setProfileDraft((p) => ({
                                    ...p,
                                    industryDomain: e.target.value,
                                  }))
                                }
                              />
                            )}
                          </FormField>

                          <FormField label="Organization Scale (Public)">
                            {(fp) => (
                              <TextInput
                                {...fp}
                                disabled={!canEditProfile}
                                placeholder="e.g. 250–1,000 members"
                                value={profileDraft.organizationSize}
                                onChange={(e) =>
                                  setProfileDraft((p) => ({
                                    ...p,
                                    organizationSize: e.target.value,
                                  }))
                                }
                              />
                            )}
                          </FormField>

                          <FormField label="Public Contact Information">
                            {(fp) => (
                              <TextInput
                                {...fp}
                                disabled={!canEditProfile}
                                placeholder="e.g. careers@organization.org"
                                value={profileDraft.publicContactInfo}
                                onChange={(e) =>
                                  setProfileDraft((p) => ({
                                    ...p,
                                    publicContactInfo: e.target.value,
                                  }))
                                }
                              />
                            )}
                          </FormField>
                        </div>
                      </section>

                      {/* Section 03: Verification-Sensitive Legal Identity */}
                      <section
                        className={`${orgStyles.profileSectionCard} ${orgStyles.profileSectionSensitive}`}
                      >
                        <div className={orgStyles.profileSectionTop}>
                          <div className={orgStyles.profileSectionTitleWrap}>
                            <span className={orgStyles.profileSectionCode}>
                              SECTION 03
                            </span>
                            <h2 className={orgStyles.profileSectionTitle}>
                              Verification-sensitive legal identity
                            </h2>
                            <p className={orgStyles.profileSectionDesc}>
                              Editing legal name, organization type, official
                              website domain, or registration identifier on a
                              verified organization requires moderator
                              re-verification before the verified badge returns.
                            </p>
                          </div>
                          <span className={orgStyles.profileScopeSensitive}>
                            <ShieldAlert
                              className="w-3.5 h-3.5 shrink-0"
                              aria-hidden="true"
                            />
                            Triggers re-verification
                          </span>
                        </div>

                        <div className={orgStyles.profileFieldGrid}>
                          <FormField label="Legal Entity Name (Verification-Linked)">
                            {(fp) => (
                              <TextInput
                                {...fp}
                                disabled={!canEditProfile}
                                value={profileDraft.legalName}
                                onChange={(e) =>
                                  setProfileDraft((p) => ({
                                    ...p,
                                    legalName: e.target.value,
                                  }))
                                }
                              />
                            )}
                          </FormField>

                          <FormField label="Organization Type (Verification-Linked)">
                            {(fp) => (
                              <SelectInput
                                {...fp}
                                disabled={!canEditProfile}
                                value={profileDraft.organizationType}
                                onChange={(e) =>
                                  setProfileDraft((p) => ({
                                    ...p,
                                    organizationType: e.target
                                      .value as OrganizationType,
                                  }))
                                }
                              >
                                {ORGANIZATION_TYPES.map((t) => (
                                  <option key={t} value={t}>
                                    {t}
                                  </option>
                                ))}
                              </SelectInput>
                            )}
                          </FormField>

                          <FormField label="Official Website (Verification-Linked)">
                            {(fp) => (
                              <TextInput
                                {...fp}
                                type="url"
                                disabled={!canEditProfile}
                                value={profileDraft.officialWebsite}
                                onChange={(e) =>
                                  setProfileDraft((p) => ({
                                    ...p,
                                    officialWebsite: e.target.value,
                                  }))
                                }
                              />
                            )}
                          </FormField>

                          <div>
                            <FormField label="Registration Identifier (Private · Verification-Only)">
                              {(fp) => (
                                <TextInput
                                  {...fp}
                                  disabled={!canEditProfile}
                                  value={profileDraft.registrationIdentifier}
                                  onChange={(e) =>
                                    setProfileDraft((p) => ({
                                      ...p,
                                      registrationIdentifier: e.target.value,
                                    }))
                                  }
                                />
                              )}
                            </FormField>
                            <span className={orgStyles.profilePrivateFieldHint}>
                              <Lock
                                className="w-3.5 h-3.5 shrink-0"
                                aria-hidden="true"
                              />
                              Private verification record - never shown on your
                              public page.
                            </span>
                          </div>
                        </div>

                        {profileImpact.willTriggerReverification && (
                          <div
                            className={orgStyles.profileReverifyAlert}
                            role="status"
                          >
                            <strong className="inline-flex items-center gap-1.5">
                              <AlertTriangle className="w-4 h-4 shrink-0" />
                              Moderator re-verification will be triggered
                            </strong>
                            <span>
                              Modified verification-sensitive fields:{' '}
                              <strong>
                                {profileImpact.changedSensitiveFields
                                  .map((item) => item.label)
                                  .join(', ')}
                              </strong>
                              . Saving moves your status to{' '}
                              <strong>Pending Verification</strong> and
                              temporarily removes the verified badge until
                              moderators confirm the updated identity.
                            </span>
                          </div>
                        )}
                      </section>

                      {/* Profile Form Action Bar */}
                      {canEditProfile ? (
                        <div className={orgStyles.profileActionBar}>
                          <span className={orgStyles.profileActionHint}>
                            {profileImpact.hasAnyChanges
                              ? profileImpact.willTriggerReverification
                                ? 'Unsaved verification-sensitive changes pending.'
                                : 'Unsaved public profile updates ready to save.'
                              : 'All profile fields match your saved organization record.'}
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            {profileImpact.hasAnyChanges && (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() =>
                                  setProfileDraft(
                                    createProfileDraftFromOrganization(
                                      activeOrganization
                                    )
                                  )
                                }
                              >
                                Discard Changes
                              </Button>
                            )}
                            <Button
                              type="submit"
                              variant="primary"
                              disabled={
                                isSavingProfile ||
                                logoInputInvalid ||
                                !profileImpact.hasAnyChanges
                              }
                            >
                              {isSavingProfile
                                ? 'Saving…'
                                : profileImpact.willTriggerReverification
                                  ? 'Save & Request Re-Verification'
                                  : 'Save Organization Profile'}
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className={orgStyles.lockNotice}>
                          <span className={orgStyles.lockNoticeInline}>
                            <Lock
                              className="w-4 h-4 shrink-0"
                              aria-hidden="true"
                            />
                            <span>
                              Your current role (
                              {ORGANIZATION_ROLE_LABELS[activeMembership.role]})
                              has read-only access to organization profile
                              editing.
                            </span>
                          </span>
                        </div>
                      )}
                    </form>

                    {/* Right Column: Responsive Live Public Preview */}
                    <aside
                      aria-label="Live public organization profile preview"
                      className={`${orgStyles.profilePreviewColumn} ${
                        showMobileProfilePreview
                          ? ''
                          : orgStyles.profilePreviewCollapsed
                      }`}
                    >
                      <div
                        className={orgStyles.profilePreviewFrame}
                        data-testid="d05-live-profile-preview"
                      >
                        <div className={orgStyles.profilePreviewBar}>
                          <span>Live Public Preview</span>
                          <span className={orgStyles.profilePreviewSlug}>
                            /organizations/{liveProfilePreview.slug}
                          </span>
                        </div>

                        <div className={orgStyles.profilePreviewMiniBanner}>
                          <OrgProfileBannerArtwork
                            organizationType={
                              liveProfilePreview.organizationType
                            }
                            isVerified={
                              liveProfilePreview.isVerifiedBadgeVisible
                            }
                          />
                        </div>

                        <div className={orgStyles.profilePreviewBody}>
                          <OrgLogoEmblem
                            displayName={liveProfilePreview.displayName}
                            logoUrl={liveProfilePreview.logoUrl}
                            initials={getOrganizationInitials(
                              liveProfilePreview.displayName
                            )}
                            className={orgStyles.profilePreviewLogo}
                          />

                          <div className="space-y-2">
                            <h2 className={orgStyles.profilePreviewName}>
                              {liveProfilePreview.displayName}
                            </h2>

                            <div>
                              {liveProfilePreview.isVerifiedBadgeVisible ? (
                                <span className={orgStyles.verifiedCrest}>
                                  <ShieldCheck
                                    className="w-3.5 h-3.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {liveProfilePreview.verificationBadgeLabel}
                                  </span>
                                </span>
                              ) : liveProfilePreview.willTriggerReverification ? (
                                <span className={orgStyles.reverifyCrest}>
                                  <AlertTriangle
                                    className="w-3.5 h-3.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {liveProfilePreview.verificationBadgeLabel}
                                  </span>
                                </span>
                              ) : (
                                <span className={orgStyles.unverifiedCrest}>
                                  <ShieldAlert
                                    className="w-3.5 h-3.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {liveProfilePreview.verificationBadgeLabel}
                                  </span>
                                </span>
                              )}
                            </div>

                            <div className={orgStyles.profilePreviewMeta}>
                              {[
                                liveProfilePreview.organizationType,
                                liveProfilePreview.industryDomain,
                                liveProfilePreview.publicLocation,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          </div>

                          <p className={orgStyles.profilePreviewDesc}>
                            {liveProfilePreview.description ||
                              'Add a concise public introduction so students understand your organization and programs.'}
                          </p>

                          <div className={orgStyles.profilePreviewFacts}>
                            <div className={orgStyles.profilePreviewFactLine}>
                              <span className={orgStyles.profilePreviewFactKey}>
                                Website
                              </span>
                              <span className={orgStyles.profilePreviewFactVal}>
                                {liveProfilePreview.websiteHost ||
                                  'Not provided'}
                              </span>
                            </div>
                            <div className={orgStyles.profilePreviewFactLine}>
                              <span className={orgStyles.profilePreviewFactKey}>
                                Public Contact
                              </span>
                              <span className={orgStyles.profilePreviewFactVal}>
                                {liveProfilePreview.publicContactInfo ||
                                  'Not provided'}
                              </span>
                            </div>
                            {liveProfilePreview.organizationSize && (
                              <div className={orgStyles.profilePreviewFactLine}>
                                <span
                                  className={orgStyles.profilePreviewFactKey}
                                >
                                  Scale
                                </span>
                                <span
                                  className={orgStyles.profilePreviewFactVal}
                                >
                                  {liveProfilePreview.organizationSize}
                                </span>
                              </div>
                            )}
                          </div>

                          <div className={orgStyles.profilePreviewActivityList}>
                            <div className={orgStyles.profilePreviewFactLine}>
                              <span className={orgStyles.profilePreviewFactKey}>
                                Published Opportunities
                              </span>
                              <span className={orgStyles.profilePreviewFactVal}>
                                {liveProfilePreview.publishedOpportunities.length}
                              </span>
                            </div>
                            {liveProfilePreview.publishedOpportunities
                              .slice(0, 2)
                              .map((opp) => (
                                <div
                                  key={opp.id}
                                  className={orgStyles.profilePreviewActivityItem}
                                >
                                  <span className="font-semibold text-[var(--sw-ink)] truncate">
                                    {opp.title}
                                  </span>
                                  <span className="font-mono text-xs text-[var(--sw-muted)] shrink-0">
                                    {opp.deadline || 'Open'}
                                  </span>
                                </div>
                              ))}
                            <div className={orgStyles.profilePreviewFactLine}>
                              <span className={orgStyles.profilePreviewFactKey}>
                                Approved Campaigns
                              </span>
                              <span className={orgStyles.profilePreviewFactVal}>
                                {liveProfilePreview.publishedCampaigns.length}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className={orgStyles.profilePrivacyFirewall}>
                        <strong>Public Privacy Firewall</strong>
                        <span>
                          Hidden from students: representative work email &amp;
                          phone, registration identifier, verification
                          documents, internal reviewer notes, and unpublished
                          draft/pending listings.
                        </span>
                        <span>
                          {liveProfilePreview.verificationBadgeDetail}
                        </span>
                      </div>
                    </aside>
                  </div>
                </div>
              );
            })()}

          {/* ===============================================================
              TAB 3 & 4: D05.05 MANAGE OPPORTUNITIES & SUBMISSION LIFECYCLE
             =============================================================== */}
          {(activeTab === 'opportunities' || activeTab === 'submissions') && (
            <div
              className={orgStyles.manageShell}
              data-testid="d05-manage-opportunities"
            >
              {/* Editorial Header */}
              <header className={orgStyles.manageHero}>
                <div className={orgStyles.manageHeroCopy}>
                  <span className={orgStyles.eyebrow}>
                    Opportunity Management · {activeOrganization.displayName}
                  </span>
                  <h1 className={orgStyles.manageHeroTitle}>
                    Manage opportunities
                  </h1>
                  <p className={orgStyles.manageHeroLead}>
                    Track drafts, moderation reviews, requested corrections, and
                    live listings in one place. Every revision preserves stable
                    opportunity IDs and student application references.
                  </p>
                </div>

                <div className={orgStyles.manageHeroActions}>
                  {canCreateEditOpportunity && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={handleStartNewOpportunity}
                      iconLeft={<Plus className="w-4 h-4" />}
                    >
                      Create Opportunity
                    </Button>
                  )}
                </div>
              </header>

              {/* Interactive 8-State Lifecycle Filter Rail */}
              <section
                aria-label="Submission lifecycle status filters"
                className={orgStyles.lifecycleRailSection}
              >
                <div className={orgStyles.lifecycleRailHeader}>
                  <h2 className={orgStyles.lifecycleRailHeading}>
                    Submission lifecycle
                  </h2>
                  <span className={orgStyles.lifecycleRailMeta}>
                    {filteredSubmissions.length} of {lifecycleCounts.all}{' '}
                    {lifecycleCounts.all === 1 ? 'listing' : 'listings'} shown
                  </span>
                </div>

                <div className={orgStyles.lifecycleFilterGrid}>
                  <button
                    type="button"
                    aria-pressed={submissionFilter === 'all'}
                    onClick={() => setSubmissionFilter('all')}
                    className={`${orgStyles.lifecycleFilterBtn} ${
                      submissionFilter === 'all'
                        ? orgStyles.lifecycleFilterBtnActive
                        : ''
                    }`}
                  >
                    <span className={orgStyles.lifecycleFilterLabelWrap}>
                      <span
                        className={`${orgStyles.statusDot} ${orgStyles.statusDotViolet}`}
                        aria-hidden="true"
                      />
                      <span className={orgStyles.lifecycleFilterLabel}>
                        All Listings
                      </span>
                    </span>
                    <span className={orgStyles.lifecycleFilterCount}>
                      {lifecycleCounts.all}
                    </span>
                  </button>

                  {OPPORTUNITY_LIFECYCLE_STATES.map((stateMeta) => {
                    const isActive = submissionFilter === stateMeta.state;
                    const dotClass =
                      stateMeta.tone === 'coral'
                        ? orgStyles.statusDotCoral
                        : stateMeta.tone === 'blue'
                          ? orgStyles.statusDotBlue
                          : stateMeta.tone === 'violet'
                            ? orgStyles.statusDotViolet
                            : orgStyles.statusDotMuted;

                    return (
                      <button
                        key={stateMeta.state}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => setSubmissionFilter(stateMeta.state)}
                        className={`${orgStyles.lifecycleFilterBtn} ${
                          isActive ? orgStyles.lifecycleFilterBtnActive : ''
                        }`}
                      >
                        <span className={orgStyles.lifecycleFilterLabelWrap}>
                          <span
                            className={`${orgStyles.statusDot} ${dotClass}`}
                            aria-hidden="true"
                          />
                          <span className={orgStyles.lifecycleFilterLabel}>
                            {stateMeta.shortLabel}
                          </span>
                        </span>
                        <span className={orgStyles.lifecycleFilterCount}>
                          {lifecycleCounts[stateMeta.state]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Search, Category & Sort Toolbar */}
              <div className={orgStyles.manageToolbar}>
                <label className={orgStyles.managementSearch}>
                  Find a listing
                  <input
                    type="search"
                    value={submissionQuery}
                    onChange={(e) => setSubmissionQuery(e.target.value)}
                    placeholder="Search title, category, location, tag or stable ID"
                  />
                </label>

                <label className={orgStyles.manageFieldLabel}>
                  Category
                  <select
                    aria-label="Filter opportunities by category"
                    value={submissionCategoryFilter}
                    onChange={(e) =>
                      setSubmissionCategoryFilter(
                        e.target.value as OpportunityCategory | 'all'
                      )
                    }
                    className={orgStyles.manageSelect}
                  >
                    <option value="all">All categories</option>
                    {OPPORTUNITY_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </label>

                <label className={orgStyles.manageFieldLabel}>
                  Sort by
                  <select
                    aria-label="Sort opportunities"
                    value={submissionSort}
                    onChange={(e) =>
                      setSubmissionSort(
                        e.target.value as OpportunityManagementSort
                      )
                    }
                    className={orgStyles.manageSelect}
                  >
                    {OPPORTUNITY_SORT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                {hasActiveManagementFilters && (
                  <button
                    type="button"
                    className={orgStyles.manageResetBtn}
                    onClick={() => {
                      setSubmissionFilter('all');
                      setSubmissionCategoryFilter('all');
                      setSubmissionQuery('');
                      setSubmissionSort('status_priority');
                    }}
                  >
                    Reset filters
                  </button>
                )}
              </div>

              {/* Compact Visual Opportunity Listings */}
              {filteredSubmissions.length === 0 ? (
                <ExperienceState
                  kind={lifecycleCounts.all === 0 ? 'empty' : 'no-search-results'}
                  variant="section"
                  title={
                    lifecycleCounts.all === 0
                      ? 'No opportunities created yet'
                      : 'No opportunities match these filters'
                  }
                  description={
                    lifecycleCounts.all === 0
                      ? 'Prepare your first student opportunity in the publishing studio. Drafts stay private to your organization until submitted and approved by moderators.'
                      : 'Try clearing your search query or switching to All Listings to view every stage of your submission lifecycle.'
                  }
                  secondaryActionLabel={
                    hasActiveManagementFilters
                      ? 'Show All Listings'
                      : canCreateEditOpportunity
                        ? 'Create Opportunity'
                        : undefined
                  }
                  onSecondaryAction={
                    hasActiveManagementFilters
                      ? () => {
                          setSubmissionFilter('all');
                          setSubmissionCategoryFilter('all');
                          setSubmissionQuery('');
                          setSubmissionSort('status_priority');
                        }
                      : canCreateEditOpportunity
                        ? handleStartNewOpportunity
                        : undefined
                  }
                />
              ) : (
                <div className={orgStyles.manageList}>
                  {filteredSubmissions.map((sub) => {
                    const lifecycle = buildSubmissionLifecycleModel(sub, {
                      canCreateEditOpportunity,
                      canSubmitOpportunityForReview,
                      canOrgSubmitByVerification:
                        verifInfo.canSubmitOpportunities,
                    });

                    const inspectedState =
                      inspectedLifecycleBySub[sub.id] ?? sub.workflowState;
                    const inspectedMeta =
                      OPPORTUNITY_LIFECYCLE_BY_STATE[inspectedState];

                    const statusToneClass =
                      lifecycle.meta.tone === 'coral'
                        ? orgStyles.manageStatusCoral
                        : lifecycle.meta.tone === 'blue'
                          ? orgStyles.manageStatusBlue
                          : lifecycle.meta.tone === 'violet'
                            ? orgStyles.manageStatusViolet
                            : '';

                    const statusDotClass =
                      lifecycle.meta.tone === 'coral'
                        ? orgStyles.statusDotCoral
                        : lifecycle.meta.tone === 'blue'
                          ? orgStyles.statusDotBlue
                          : lifecycle.meta.tone === 'violet'
                            ? orgStyles.statusDotViolet
                            : orgStyles.statusDotMuted;

                    return (
                      <article
                        key={sub.id}
                        className={`${orgStyles.manageCard} ${
                          sub.workflowState === 'needs_changes'
                            ? orgStyles.manageCardNeedsChanges
                            : ''
                        }`}
                        data-testid={`org-opportunity-card-${sub.id}`}
                      >
                        {/* Top Compact Visual Summary Row */}
                        <div className={orgStyles.manageCardTop}>
                          <div className={orgStyles.manageCategoryArt}>
                            <OrgOpportunityCategoryArtwork
                              category={sub.category}
                            />
                          </div>

                          <div className={orgStyles.manageCardMain}>
                            <div className={orgStyles.manageStatusRow}>
                              <span
                                className={`${orgStyles.manageStatusIndicator} ${statusToneClass}`}
                              >
                                <span
                                  className={`${orgStyles.statusDot} ${statusDotClass}`}
                                  aria-hidden="true"
                                />
                                {lifecycle.meta.label}
                              </span>
                              <span className={orgStyles.managePublishingNote}>
                                {lifecycle.meta.publishingStatusText}
                              </span>
                            </div>

                            <h3 className={orgStyles.manageCardTitle}>
                              {sub.title || 'Untitled opportunity draft'}
                            </h3>

                            <div className={orgStyles.manageMetaLine}>
                              <span className={orgStyles.manageMetaStrong}>
                                {sub.category}
                              </span>
                              {sub.classification && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{sub.classification}</span>
                                </>
                              )}
                              {sub.workMode && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{sub.workMode}</span>
                                </>
                              )}
                              {sub.location && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{sub.location}</span>
                                </>
                              )}
                              <span aria-hidden="true">·</span>
                              <span>
                                Deadline:{' '}
                                <span className={orgStyles.manageMetaStrong}>
                                  {sub.deadline || 'Not set'}
                                </span>
                              </span>
                            </div>

                            <div className={orgStyles.manageIdentityLine}>
                              <span>Stable ID: {sub.id}</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                Revision #{lifecycle.revisionFacts.revisionNumber}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                Updated: {lifecycle.revisionFacts.updatedAt}
                              </span>
                            </div>
                          </div>

                          {/* Authorized Lifecycle Actions */}
                          <div className={orgStyles.manageActions}>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setPreviewingSubmission(sub)}
                              iconLeft={<Eye className="w-4 h-4" />}
                            >
                              Preview Listing
                            </Button>

                            {lifecycle.canOpenPublicListing && (
                              <Link
                                href={`/opportunities/${encodeURIComponent(sub.id)}`}
                                className={orgStyles.manageLiveLink}
                              >
                                <ExternalLink className="w-4 h-4" />
                                Open Live Page
                              </Link>
                            )}

                            {lifecycle.canEditInStudio && (
                              <Button
                                variant={
                                  sub.workflowState === 'needs_changes'
                                    ? 'primary'
                                    : 'secondary'
                                }
                                size="sm"
                                onClick={() => handleLoadSubmissionForEdit(sub)}
                                iconLeft={<Edit3 className="w-4 h-4" />}
                              >
                                {lifecycle.editButtonLabel}
                              </Button>
                            )}

                            {lifecycle.canQuickSubmitForReview && (
                              <Button
                                variant={
                                  sub.workflowState === 'needs_changes'
                                    ? 'secondary'
                                    : 'primary'
                                }
                                size="sm"
                                disabled={submittingSubmissionId === sub.id}
                                onClick={() =>
                                  handleQuickSubmitSubmissionForReview(sub)
                                }
                                iconLeft={<Send className="w-4 h-4" />}
                              >
                                {submittingSubmissionId === sub.id
                                  ? 'Submitting…'
                                  : sub.workflowState === 'needs_changes'
                                    ? 'Resubmit Now'
                                    : 'Submit for Review'}
                              </Button>
                            )}
                          </div>
                        </div>

                        {/* Interactive 8-State Submission Lifecycle Diagram */}
                        <div
                          className={orgStyles.lifecycleBox}
                          aria-label={`Submission lifecycle for ${sub.title || sub.id}`}
                        >
                          <div className={orgStyles.lifecycleRowHeader}>
                            <span className={orgStyles.lifecycleRowTitle}>
                              Interactive publishing lifecycle (8 states)
                            </span>
                            <span>
                              Select any stage to inspect moderation policy
                            </span>
                          </div>

                          <div className={orgStyles.lifecyclePrimaryTrack}>
                            {lifecycle.primaryNodes.map((node) => {
                              const isCurrent = node.status === 'current';
                              const isCompleted = node.status === 'completed';
                              const isInspected = inspectedState === node.state;

                              return (
                                <button
                                  key={node.state}
                                  type="button"
                                  aria-pressed={isInspected}
                                  onClick={() =>
                                    setInspectedLifecycleBySub((prev) => ({
                                      ...prev,
                                      [sub.id]: node.state,
                                    }))
                                  }
                                  className={`${orgStyles.lifecycleNodeBtn} ${
                                    isCurrent
                                      ? orgStyles.lifecycleNodeCurrent
                                      : isCompleted
                                        ? orgStyles.lifecycleNodeCompleted
                                        : ''
                                  } ${
                                    isInspected
                                      ? orgStyles.lifecycleNodeInspected
                                      : ''
                                  }`}
                                >
                                  {isCompleted ? (
                                    <Check
                                      className="w-3.5 h-3.5 shrink-0"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <span
                                      className={`${orgStyles.statusDot} ${
                                        node.tone === 'blue'
                                          ? orgStyles.statusDotBlue
                                          : node.tone === 'violet'
                                            ? orgStyles.statusDotViolet
                                            : orgStyles.statusDotMuted
                                      }`}
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span>{node.shortLabel}</span>
                                </button>
                              );
                            })}
                          </div>

                          <div className={orgStyles.lifecycleBranchTrack}>
                            <span className={orgStyles.lifecycleBranchLabel}>
                              Review &amp; lifecycle outcomes:
                            </span>
                            {lifecycle.branchNodes.map((node) => {
                              const isBranchActive =
                                node.status === 'branch_active';
                              const isInspected = inspectedState === node.state;
                              const activeClass =
                                isBranchActive && node.tone === 'coral'
                                  ? orgStyles.lifecycleNodeBranchActiveCoral
                                  : isBranchActive
                                    ? orgStyles.lifecycleNodeBranchActiveMuted
                                    : '';

                              return (
                                <button
                                  key={node.state}
                                  type="button"
                                  aria-pressed={isInspected}
                                  onClick={() =>
                                    setInspectedLifecycleBySub((prev) => ({
                                      ...prev,
                                      [sub.id]: node.state,
                                    }))
                                  }
                                  className={`${orgStyles.lifecycleNodeBtn} ${activeClass} ${
                                    isInspected
                                      ? orgStyles.lifecycleNodeInspected
                                      : ''
                                  }`}
                                >
                                  <span
                                    className={`${orgStyles.statusDot} ${
                                      node.tone === 'coral'
                                        ? orgStyles.statusDotCoral
                                        : orgStyles.statusDotMuted
                                    }`}
                                    aria-hidden="true"
                                  />
                                  <span>{node.shortLabel}</span>
                                </button>
                              );
                            })}
                          </div>

                          <div className={orgStyles.lifecycleGuidanceBar}>
                            <strong>
                              {inspectedMeta.label}
                              {inspectedState === sub.workflowState
                                ? ' (Current status)'
                                : ' (Lifecycle stage info)'}
                              :{' '}
                            </strong>
                            {inspectedMeta.guidance}
                          </div>
                        </div>

                        {/* Moderator Feedback, Requested Corrections, Rejection & Organization Response */}
                        {lifecycle.revisionFacts.hasModerationNotes && (
                          <div className={orgStyles.feedbackStack}>
                            {lifecycle.revisionFacts.reviewerFeedback && (
                              <div
                                className={`${orgStyles.feedbackCard} ${
                                  sub.workflowState === 'needs_changes' ||
                                  sub.workflowState === 'rejected'
                                    ? orgStyles.feedbackCardCoral
                                    : orgStyles.feedbackCardBlue
                                }`}
                              >
                                <span className={orgStyles.feedbackHeading}>
                                  <AlertTriangle
                                    className="w-4 h-4 shrink-0"
                                    aria-hidden="true"
                                  />
                                  {sub.workflowState === 'needs_changes'
                                    ? 'Requested Corrections from Moderator'
                                    : 'Moderator Feedback'}
                                </span>
                                <p className={orgStyles.feedbackBody}>
                                  {lifecycle.revisionFacts.reviewerFeedback}
                                </p>
                              </div>
                            )}

                            {lifecycle.revisionFacts.rejectionReason && (
                              <div
                                className={`${orgStyles.feedbackCard} ${orgStyles.feedbackCardCoral}`}
                              >
                                <span className={orgStyles.feedbackHeading}>
                                  <ShieldAlert
                                    className="w-4 h-4 shrink-0"
                                    aria-hidden="true"
                                  />
                                  Recorded Rejection Reason
                                </span>
                                <p className={orgStyles.feedbackBody}>
                                  {lifecycle.revisionFacts.rejectionReason}
                                </p>
                              </div>
                            )}

                            {lifecycle.revisionFacts.materialChangeSummary && (
                              <div
                                className={`${orgStyles.feedbackCard} ${orgStyles.feedbackCardBlue}`}
                              >
                                <span className={orgStyles.feedbackHeading}>
                                  <Clock
                                    className="w-4 h-4 shrink-0"
                                    aria-hidden="true"
                                  />
                                  Pending Material Change Review
                                </span>
                                <p className={orgStyles.feedbackBody}>
                                  {lifecycle.revisionFacts.materialChangeSummary}
                                </p>
                              </div>
                            )}

                            {lifecycle.revisionFacts
                              .organizationChangeResponse && (
                              <div
                                className={`${orgStyles.feedbackCard} ${orgStyles.feedbackCardViolet}`}
                              >
                                <span className={orgStyles.feedbackHeading}>
                                  <RefreshCw
                                    className="w-4 h-4 shrink-0"
                                    aria-hidden="true"
                                  />
                                  Organization Response
                                </span>
                                <p className={orgStyles.feedbackBody}>
                                  {
                                    lifecycle.revisionFacts
                                      .organizationChangeResponse
                                  }
                                </p>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Honest Verification Gate or Server Lock Notice */}
                        {lifecycle.requiresVerificationToSubmit && (
                          <div className={orgStyles.lockNotice}>
                            <span className={orgStyles.lockNoticeInline}>
                              <ShieldAlert
                                className="w-4 h-4 shrink-0"
                                aria-hidden="true"
                              />
                              <span>
                                Organization verification is{' '}
                                <strong>
                                  {activeOrganization.verificationStatus}
                                </strong>
                                . Draft edits remain open, and submission for
                                moderation unlocks once verified.
                              </span>
                            </span>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setActiveTab('verification')}
                            >
                              Open Verification
                            </Button>
                          </div>
                        )}

                        {lifecycle.lifecycleLockNotice && (
                          <div className={orgStyles.lockNotice}>
                            <span className={orgStyles.lockNoticeInline}>
                              <Lock
                                className="w-4 h-4 shrink-0"
                                aria-hidden="true"
                              />
                              <span>{lifecycle.lifecycleLockNotice}</span>
                            </span>
                          </div>
                        )}

                        {/* Genuine Revision History & Recorded Audit Metadata */}
                        <details className={orgStyles.managementDetails}>
                          <summary>
                            <span>
                              Genuine revision history &amp; moderation metadata
                              (Revision #{lifecycle.revisionFacts.revisionNumber}
                              )
                            </span>
                            <ChevronDown
                              className="w-4 h-4 shrink-0"
                              aria-hidden="true"
                            />
                          </summary>
                          <dl>
                            <div className={orgStyles.revisionFactItem}>
                              <dt>Stable Canonical ID</dt>
                              <dd className="font-mono">
                                {lifecycle.revisionFacts.stableId}
                              </dd>
                            </div>
                            <div className={orgStyles.revisionFactItem}>
                              <dt>Current Workflow Status</dt>
                              <dd>{lifecycle.revisionFacts.workflowLabel}</dd>
                            </div>
                            <div className={orgStyles.revisionFactItem}>
                              <dt>Recorded Revision</dt>
                              <dd>#{lifecycle.revisionFacts.revisionNumber}</dd>
                            </div>
                            <div className={orgStyles.revisionFactItem}>
                              <dt>Submitted By</dt>
                              <dd>
                                {lifecycle.revisionFacts.submittedByEmail}
                              </dd>
                            </div>
                            <div className={orgStyles.revisionFactItem}>
                              <dt>Submitted At</dt>
                              <dd>{lifecycle.revisionFacts.submittedAt}</dd>
                            </div>
                            <div className={orgStyles.revisionFactItem}>
                              <dt>Last Updated</dt>
                              <dd>{lifecycle.revisionFacts.updatedAt}</dd>
                            </div>
                          </dl>
                          <p className={orgStyles.revisionDisclosureNote}>
                            {lifecycle.revisionFacts.historyDisclosure}
                          </p>
                        </details>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ===============================================================
              TAB 4B: D05.04 6-STEP OPPORTUNITY CREATION STUDIO
             =============================================================== */}
          {activeTab === 'create_opportunity' && studioDraftPreview && (
            <div
              className={`support-surface p-5 sm:p-6 ${orgStyles.studioShell}`}
              data-testid="d05-opportunity-studio"
            >
              <div className={orgStyles.studioHeader}>
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-[var(--sw-accent)]">
                    Opportunity Creation Studio · Step {wizardStep} of 6
                  </div>
                  <h1 className="font-display font-bold text-xl sm:text-2xl text-[var(--sw-ink)]">
                    {editingSubmissionId
                      ? `Edit Opportunity (${editingSubmissionId})`
                      : 'Create an opportunity'}
                  </h1>
                  <p className="text-xs text-[var(--sw-muted)] max-w-2xl">
                    Organizations cannot publish directly. Saving stores a
                    private workspace draft, and submitting places your listing
                    in the EligibleIQ Moderation Queue.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setActiveTab('opportunities')}
                    iconLeft={<ArrowLeft className="w-3.5 h-3.5" />}
                  >
                    Back to Listings
                  </Button>
                </div>
              </div>

              {/* Accessible Progress Bar + 6-Step Studio Stepper */}
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-[var(--sw-muted)]">
                  <span className="font-semibold text-[var(--sw-ink)]">
                    {OPPORTUNITY_STUDIO_STEPS[wizardStep - 1].code}.{' '}
                    {OPPORTUNITY_STUDIO_STEPS[wizardStep - 1].label}
                  </span>
                  <span className="font-mono tabular-nums">
                    {Math.round((wizardStep / 6) * 100)}% complete
                  </span>
                </div>
                <div
                  className={orgStyles.progressTrack}
                  role="progressbar"
                  aria-label="Opportunity creation progress"
                  aria-valuemin={1}
                  aria-valuemax={6}
                  aria-valuenow={wizardStep}
                >
                  <div
                    className={orgStyles.progressFill}
                    style={{ width: `${Math.round((wizardStep / 6) * 100)}%` }}
                  />
                </div>

                <ol
                  className={orgStyles.studioSteps}
                  aria-label="Opportunity studio steps"
                >
                  {OPPORTUNITY_STUDIO_STEPS.map((s) => {
                    const isActive = wizardStep === s.step;
                    const errCount = studioStepErrorCounts[s.step];
                    return (
                      <li key={s.step}>
                        <button
                          type="button"
                          aria-current={isActive ? 'step' : undefined}
                          onClick={() => setWizardStep(s.step)}
                          className={`${orgStyles.studioStepBtn} ${
                            isActive ? orgStyles.studioStepBtnActive : ''
                          } ${
                            errCount > 0 && !isActive
                              ? orgStyles.studioStepBtnError
                              : ''
                          }`}
                        >
                          <span className="min-w-0 flex items-center gap-2 truncate">
                            <span className={orgStyles.studioStepCode}>
                              {s.code}
                            </span>
                            <span className="text-xs font-semibold truncate">
                              {s.shortLabel}
                            </span>
                          </span>
                          {errCount > 0 && (
                            <span
                              className={orgStyles.studioStepErrorDot}
                              aria-label={`${errCount} validation error${errCount === 1 ? '' : 's'}`}
                            >
                              {errCount}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </div>

              {/* Visible Validation Summary */}
              {Object.keys(oppErrors).length > 0 && (
                <div
                  role="alert"
                  className="support-status-err rounded-2xl p-4 space-y-2 text-xs"
                >
                  <div className="font-semibold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      {oppErrors.form ||
                        `Fix ${Object.keys(oppErrors).length} validation issue${Object.keys(oppErrors).length === 1 ? '' : 's'} to continue.`}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {OPPORTUNITY_STUDIO_STEPS.filter(
                      (s) => studioStepErrorCounts[s.step] > 0
                    ).map((s) => (
                      <button
                        key={s.step}
                        type="button"
                        onClick={() => setWizardStep(s.step)}
                        className="underline font-semibold cursor-pointer"
                      >
                        Step {s.step}: {s.shortLabel} (
                        {studioStepErrorCounts[s.step]})
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div
                className={`${orgStyles.mobilePreviewToggleBar} ${orgStyles.mobilePreviewToggleBarStudio}`}
              >
                <span className="text-xs font-semibold text-[var(--sw-ink)]">
                  Student-Facing Opportunity Preview
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="min-h-[44px]"
                  aria-expanded={showMobileStudioPreview}
                  onClick={() => setShowMobileStudioPreview((prev) => !prev)}
                  iconLeft={<Eye className="w-4 h-4" />}
                >
                  {showMobileStudioPreview
                    ? 'Hide Student Preview'
                    : 'Show Student Preview'}
                </Button>
              </div>

              {/* Responsive 2-Column Studio Grid: Active Step Form + Live Sanitized Preview */}
              <div className={orgStyles.studioWorkspaceGrid}>
                <div className={orgStyles.studioFormPane}>
                  <div className="space-y-1">
                    <h2 className="font-display font-bold text-base text-[var(--sw-ink)]">
                      {OPPORTUNITY_STUDIO_STEPS[wizardStep - 1].label}
                    </h2>
                    <p className="text-xs text-[var(--sw-muted)]">
                      {OPPORTUNITY_STUDIO_STEPS[wizardStep - 1].description}
                    </p>
                  </div>

                  {/* Step 1: Basic Information */}
                  {wizardStep === 1 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <FormField
                        label="Opportunity Title"
                        required
                        error={oppErrors.title}
                      >
                        {(fp) => (
                          <TextInput
                            {...fp}
                            value={oppForm.title || ''}
                            onChange={(e) =>
                              setOppForm((p) => ({
                                ...p,
                                title: e.target.value,
                              }))
                            }
                            placeholder="e.g. Summer Research Fellowship"
                          />
                        )}
                      </FormField>

                      <FormField
                        label="Opportunity Category"
                        required
                        error={oppErrors.category}
                      >
                        {(fp) => (
                          <SelectInput
                            {...fp}
                            value={oppForm.category || 'Internships'}
                            onChange={(e) =>
                              setOppForm((p) => ({
                                ...p,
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
                        error={oppErrors.classification}
                      >
                        {(fp) => (
                          <TextInput
                            {...fp}
                            value={oppForm.classification || ''}
                            onChange={(e) =>
                              setOppForm((p) => ({
                                ...p,
                                classification: e.target.value,
                              }))
                            }
                            placeholder="e.g. Research Internship / National Scholarship"
                          />
                        )}
                      </FormField>

                      <FormField label="Discovery Tags (comma-separated)">
                        {(fp) => (
                          <TextInput
                            {...fp}
                            value={oppTagsText}
                            onChange={(e) => setOppTagsText(e.target.value)}
                            placeholder="e.g. Systems, AI, Undergrad Research"
                          />
                        )}
                      </FormField>

                      <div className="sm:col-span-2">
                        <FormField
                          label="Program Description & Responsibilities"
                          required
                          error={oppErrors.summary}
                        >
                          {(fp) => (
                            <TextareaInput
                              {...fp}
                              rows={4}
                              value={oppForm.summary || ''}
                              onChange={(e) =>
                                setOppForm((p) => ({
                                  ...p,
                                  summary: e.target.value,
                                }))
                              }
                              placeholder="Clear overview of the opportunity, deliverables, and learning outcomes..."
                            />
                          )}
                        </FormField>
                      </div>
                    </div>
                  )}

                  {/* Step 2: Eligibility Criteria */}
                  {wizardStep === 2 && (
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <div className="text-xs font-semibold text-[var(--sw-ink)]">
                          Eligible Academic Stages{' '}
                          <span className="text-[var(--sw-coral)]">*</span>
                        </div>
                        <div
                          className="flex flex-wrap gap-2"
                          role="group"
                          aria-label="Eligible academic stages"
                        >
                          {ACADEMIC_STAGES_LIST.map((stage) => {
                            const selected = (
                              oppForm.eligibleStages || []
                            ).includes(stage);
                            return (
                              <button
                                key={stage}
                                type="button"
                                aria-pressed={selected}
                                onClick={() =>
                                  setOppForm((p) => {
                                    const cur = p.eligibleStages || [];
                                    return {
                                      ...p,
                                      eligibleStages: selected
                                        ? cur.filter((s) => s !== stage)
                                        : [...cur, stage],
                                    };
                                  })
                                }
                                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer whitespace-nowrap min-h-[38px] ${
                                  selected
                                    ? 'bg-[var(--sw-action)] text-white border-[var(--sw-action)]'
                                    : 'bg-[var(--sw-soft)] border-[var(--sw-border)] text-[var(--sw-ink)]'
                                }`}
                              >
                                {stage}
                              </button>
                            );
                          })}
                        </div>
                        {oppErrors.eligibleStages && (
                          <p
                            role="alert"
                            className="text-xs font-medium text-[var(--sw-coral)]"
                          >
                            {oppErrors.eligibleStages}
                          </p>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <FormField
                          label="Eligible Degrees (comma-separated)"
                          required
                          error={oppErrors.eligibleDegrees}
                        >
                          {(fp) => (
                            <TextInput
                              {...fp}
                              value={oppDegreesText}
                              onChange={(e) =>
                                setOppDegreesText(e.target.value)
                              }
                              placeholder="e.g. B.Tech, M.Tech, B.Sc"
                            />
                          )}
                        </FormField>

                        <FormField label="Eligible Branches (comma-separated)">
                          {(fp) => (
                            <TextInput
                              {...fp}
                              value={oppBranchesText}
                              onChange={(e) =>
                                setOppBranchesText(e.target.value)
                              }
                              placeholder="e.g. Computer Science, ECE, All Branches"
                            />
                          )}
                        </FormField>

                        <FormField
                          label="Eligible Graduation Years (comma-separated)"
                          required
                          hint="4-digit graduation years between 2018 and 2035 (e.g. 2026, 2027)."
                          error={oppErrors.eligibleBatches}
                        >
                          {(fp) => (
                            <TextInput
                              {...fp}
                              value={oppBatchesText}
                              onChange={(e) =>
                                setOppBatchesText(e.target.value)
                              }
                              placeholder="e.g. 2026, 2027"
                            />
                          )}
                        </FormField>

                        <FormField label="Required Qualifying Exam (if any)">
                          {(fp) => (
                            <TextInput
                              {...fp}
                              value={oppForm.requiredExam || ''}
                              onChange={(e) =>
                                setOppForm((p) => ({
                                  ...p,
                                  requiredExam: e.target.value,
                                }))
                              }
                              placeholder="e.g. GATE, UGC NET, or leave blank"
                            />
                          )}
                        </FormField>

                        <FormField label="Required Skills (comma-separated)">
                          {(fp) => (
                            <TextInput
                              {...fp}
                              value={oppSkillsText}
                              onChange={(e) => setOppSkillsText(e.target.value)}
                              placeholder="e.g. Python, C++, Data Analysis"
                            />
                          )}
                        </FormField>

                        <FormField label="Max Prior Experience (Months)">
                          {(fp) => (
                            <TextInput
                              {...fp}
                              type="number"
                              min={0}
                              max={60}
                              value={
                                oppForm.maxExperienceMonths !== undefined
                                  ? String(oppForm.maxExperienceMonths)
                                  : ''
                              }
                              onChange={(e) => {
                                const raw = e.target.value.trim();
                                setOppForm((p) => ({
                                  ...p,
                                  maxExperienceMonths:
                                    raw === '' ? undefined : Number(raw),
                                }));
                              }}
                              placeholder="e.g. 0 or 12"
                            />
                          )}
                        </FormField>

                        <FormField label="Location Restrictions">
                          {(fp) => (
                            <TextInput
                              {...fp}
                              value={oppForm.locationRestrictions || ''}
                              onChange={(e) =>
                                setOppForm((p) => ({
                                  ...p,
                                  locationRestrictions: e.target.value,
                                }))
                              }
                              placeholder="e.g. Open across India / Campus-specific"
                            />
                          )}
                        </FormField>

                        <FormField label="Other Eligibility Criteria">
                          {(fp) => (
                            <TextInput
                              {...fp}
                              value={oppForm.otherEligibilityCriteria || ''}
                              onChange={(e) =>
                                setOppForm((p) => ({
                                  ...p,
                                  otherEligibilityCriteria: e.target.value,
                                }))
                              }
                              placeholder="e.g. Minimum CGPA or institutional nomination"
                            />
                          )}
                        </FormField>
                      </div>
                    </div>
                  )}

                  {/* Step 3: Application, Fees & Selection */}
                  {wizardStep === 3 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <FormField
                        label="Official Application URL"
                        required
                        error={oppErrors.applicationUrl}
                      >
                        {(fp) => (
                          <TextInput
                            {...fp}
                            type="url"
                            value={oppForm.applicationUrl || ''}
                            onChange={(e) =>
                              setOppForm((p) => ({
                                ...p,
                                applicationUrl: e.target.value,
                              }))
                            }
                            placeholder="https://organization.org/apply"
                          />
                        )}
                      </FormField>

                      <FormField label="Application Opening Date (YYYY-MM-DD)">
                        {(fp) => (
                          <TextInput
                            {...fp}
                            value={oppForm.openingDate || ''}
                            onChange={(e) =>
                              setOppForm((p) => ({
                                ...p,
                                openingDate: e.target.value,
                              }))
                            }
                            placeholder="YYYY-MM-DD"
                          />
                        )}
                      </FormField>

                      <FormField
                        label="Confirmed Application Deadline (YYYY-MM-DD or Rolling)"
                        required
                        error={oppErrors.deadline}
                      >
                        {(fp) => (
                          <TextInput
                            {...fp}
                            value={oppForm.deadline || ''}
                            onChange={(e) =>
                              setOppForm((p) => ({
                                ...p,
                                deadline: e.target.value,
                              }))
                            }
                            placeholder="YYYY-MM-DD or Rolling"
                          />
                        )}
                      </FormField>

                      <FormField label="Deadline Status">
                        {(fp) => (
                          <SelectInput
                            {...fp}
                            value={
                              oppForm.deadlineType || 'Officially announced'
                            }
                            onChange={(e) =>
                              setOppForm((p) => ({
                                ...p,
                                deadlineType: e.target.value as DeadlineType,
                              }))
                            }
                          >
                            {DEADLINE_TYPES.map((dt) => (
                              <option key={dt} value={dt}>
                                {dt}
                              </option>
                            ))}
                          </SelectInput>
                        )}
                      </FormField>

                      <FormField
                        label="Assessment / Exam Date (YYYY-MM-DD)"
                        error={oppErrors.assessmentDate}
                      >
                        {(fp) => (
                          <TextInput
                            {...fp}
                            value={oppForm.assessmentDate || ''}
                            onChange={(e) =>
                              setOppForm((p) => ({
                                ...p,
                                assessmentDate: e.target.value,
                              }))
                            }
                            placeholder="YYYY-MM-DD (optional)"
                          />
                        )}
                      </FormField>

                      <FormField
                        label="Application Fee Disclosure"
                        error={oppErrors.applicationFee}
                      >
                        {(fp) => (
                          <TextInput
                            {...fp}
                            value={oppForm.applicationFee || ''}
                            onChange={(e) =>
                              setOppForm((p) => ({
                                ...p,
                                applicationFee: e.target.value,
                              }))
                            }
                            placeholder="e.g. No application fee / INR 500"
                          />
                        )}
                      </FormField>

                      <FormField label="Selection Process & Stages">
                        {(fp) => (
                          <TextInput
                            {...fp}
                            value={oppForm.selectionProcess || ''}
                            onChange={(e) =>
                              setOppForm((p) => ({
                                ...p,
                                selectionProcess: e.target.value,
                              }))
                            }
                            placeholder="e.g. Shortlisting -> Online Assessment -> Interview"
                          />
                        )}
                      </FormField>

                      <FormField label="Required Documents (comma-separated)">
                        {(fp) => (
                          <TextInput
                            {...fp}
                            value={oppDocumentsText}
                            onChange={(e) =>
                              setOppDocumentsText(e.target.value)
                            }
                            placeholder="e.g. Resume, Academic Transcript, SOP"
                          />
                        )}
                      </FormField>

                      <div className="sm:col-span-2">
                        <FormField label="Application Instructions">
                          {(fp) => (
                            <TextareaInput
                              {...fp}
                              rows={3}
                              value={oppForm.applicationInstructions || ''}
                              onChange={(e) =>
                                setOppForm((p) => ({
                                  ...p,
                                  applicationInstructions: e.target.value,
                                }))
                              }
                              placeholder="Key steps students should follow on your official portal..."
                            />
                          )}
                        </FormField>
                      </div>
                    </div>
                  )}

                  {/* Step 4: Compensation & Logistics */}
                  {wizardStep === 4 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <FormField label="Work Mode" required>
                        {(fp) => (
                          <SelectInput
                            {...fp}
                            value={oppForm.workMode || 'Hybrid'}
                            onChange={(e) =>
                              setOppForm((p) => ({
                                ...p,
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
                        error={oppErrors.location}
                      >
                        {(fp) => (
                          <TextInput
                            {...fp}
                            value={oppForm.location || ''}
                            onChange={(e) =>
                              setOppForm((p) => ({
                                ...p,
                                location: e.target.value,
                              }))
                            }
                            placeholder="e.g. Bengaluru, Karnataka or Remote (India)"
                          />
                        )}
                      </FormField>

                      <FormField label="Compensation Type">
                        {(fp) => (
                          <SelectInput
                            {...fp}
                            value={oppForm.compensationType || ''}
                            onChange={(e) =>
                              setOppForm((p) => ({
                                ...p,
                                compensationType: e.target.value
                                  ? (e.target
                                      .value as OpportunityRecord['compensationType'])
                                  : undefined,
                              }))
                            }
                          >
                            <option value="">Select type (optional)</option>
                            {COMPENSATION_TYPES.map((ct) => (
                              <option key={ct} value={ct}>
                                {ct}
                              </option>
                            ))}
                          </SelectInput>
                        )}
                      </FormField>

                      <FormField
                        label="Compensation / Stipend / Grant"
                        required
                        error={oppErrors.compensation}
                      >
                        {(fp) => (
                          <TextInput
                            {...fp}
                            value={oppForm.compensation || ''}
                            onChange={(e) =>
                              setOppForm((p) => ({
                                ...p,
                                compensation: e.target.value,
                              }))
                            }
                            placeholder='e.g. INR 25,000/month or "Not disclosed by organizer"'
                          />
                        )}
                      </FormField>

                      <FormField label="Duration">
                        {(fp) => (
                          <TextInput
                            {...fp}
                            value={oppForm.duration || ''}
                            onChange={(e) =>
                              setOppForm((p) => ({
                                ...p,
                                duration: e.target.value,
                              }))
                            }
                            placeholder="e.g. 10 weeks / Full-time"
                          />
                        )}
                      </FormField>

                      <FormField label="Benefits & Support">
                        {(fp) => (
                          <TextInput
                            {...fp}
                            value={oppForm.benefits || ''}
                            onChange={(e) =>
                              setOppForm((p) => ({
                                ...p,
                                benefits: e.target.value,
                              }))
                            }
                            placeholder="e.g. Hostel accommodation, travel support, mentorship"
                          />
                        )}
                      </FormField>

                      <div className="sm:col-span-2">
                        <FormField label="Important Dates & Milestones">
                          {(fp) => (
                            <TextInput
                              {...fp}
                              value={oppForm.importantDates || ''}
                              onChange={(e) =>
                                setOppForm((p) => ({
                                  ...p,
                                  importantDates: e.target.value,
                                }))
                              }
                              placeholder="e.g. Shortlist notice, interview window, cohort start date"
                            />
                          )}
                        </FormField>
                      </div>
                    </div>
                  )}

                  {/* Step 5: Official Source & Private Moderator Context */}
                  {wizardStep === 5 && (
                    <div className="space-y-5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <FormField
                          label="Official Source Verification URL"
                          required
                          error={oppErrors.officialSourceUrl}
                        >
                          {(fp) => (
                            <TextInput
                              {...fp}
                              type="url"
                              value={oppForm.officialSourceUrl || ''}
                              onChange={(e) =>
                                setOppForm((p) => ({
                                  ...p,
                                  officialSourceUrl: e.target.value,
                                }))
                              }
                              placeholder="https://organization.org/official-notice"
                            />
                          )}
                        </FormField>

                        <FormField label="Source Publication Date (YYYY-MM-DD)">
                          {(fp) => (
                            <TextInput
                              {...fp}
                              value={oppForm.sourcePublicationDate || ''}
                              onChange={(e) =>
                                setOppForm((p) => ({
                                  ...p,
                                  sourcePublicationDate: e.target.value,
                                }))
                              }
                              placeholder="YYYY-MM-DD"
                            />
                          )}
                        </FormField>

                        <div className="sm:col-span-2">
                          <FormField label="Supporting Official References (Optional)">
                            {(fp) => (
                              <TextInput
                                {...fp}
                                value={oppForm.supportingReferences || ''}
                                onChange={(e) =>
                                  setOppForm((p) => ({
                                    ...p,
                                    supportingReferences: e.target.value,
                                  }))
                                }
                                placeholder="Link to official circular, brochure, or faculty announcement"
                              />
                            )}
                          </FormField>
                        </div>
                      </div>

                      <div className="support-soft-panel p-4 space-y-4">
                        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--sw-ink)]">
                          <Lock className="w-3.5 h-3.5 text-[var(--sw-accent)]" />
                          <span>
                            Private Moderator Context (Never shown to students)
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <FormField label="Clarification Contact Email">
                            {(fp) => (
                              <TextInput
                                {...fp}
                                type="email"
                                value={oppForm.clarificationContact || ''}
                                onChange={(e) =>
                                  setOppForm((p) => ({
                                    ...p,
                                    clarificationContact: e.target.value,
                                  }))
                                }
                                placeholder="coordinator@organization.org"
                              />
                            )}
                          </FormField>

                          <FormField label="Notes for EligibleIQ Moderator">
                            {(fp) => (
                              <TextInput
                                {...fp}
                                value={oppForm.notesForReviewer || ''}
                                onChange={(e) =>
                                  setOppForm((p) => ({
                                    ...p,
                                    notesForReviewer: e.target.value,
                                  }))
                                }
                                placeholder="Verification context or internal review note"
                              />
                            )}
                          </FormField>

                          {editingSubmissionId && (
                            <div className="sm:col-span-2">
                              <FormField label="Change-Response Explanation for Reviewer (When Resubmitting)">
                                {(fp) => (
                                  <TextareaInput
                                    {...fp}
                                    rows={2}
                                    value={
                                      oppForm.organizationChangeResponse || ''
                                    }
                                    onChange={(e) =>
                                      setOppForm((p) => ({
                                        ...p,
                                        organizationChangeResponse:
                                          e.target.value,
                                      }))
                                    }
                                    placeholder="Describe what was updated in response to moderator feedback..."
                                  />
                                )}
                              </FormField>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Step 6: Final Review & Moderation Controls */}
                  {wizardStep === 6 && (
                    <div className="space-y-4" data-testid="d05-final-review">
                      <div className={orgStyles.reviewSummaryGrid}>
                        <div className={orgStyles.reviewSummaryCard}>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[var(--sw-ink)]">
                              1. Basics &amp; Summary
                            </span>
                            <button
                              type="button"
                              onClick={() => setWizardStep(1)}
                              className="text-xs font-semibold text-[var(--sw-accent)] hover:underline cursor-pointer"
                            >
                              Edit
                            </button>
                          </div>
                          <div className="text-xs text-[var(--sw-muted)] space-y-1">
                            <div>
                              <strong className="text-[var(--sw-ink)]">
                                {studioDraftPreview.title || 'Not specified'}
                              </strong>
                            </div>
                            <div>
                              {studioDraftPreview.category || 'Category missing'}{' '}
                              ·{' '}
                              {studioDraftPreview.classification ||
                                'Classification missing'}
                            </div>
                          </div>
                        </div>

                        <div className={orgStyles.reviewSummaryCard}>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[var(--sw-ink)]">
                              2. Eligibility Criteria
                            </span>
                            <button
                              type="button"
                              onClick={() => setWizardStep(2)}
                              className="text-xs font-semibold text-[var(--sw-accent)] hover:underline cursor-pointer"
                            >
                              Edit
                            </button>
                          </div>
                          <div className="text-xs text-[var(--sw-muted)] space-y-1">
                            <div>
                              Stages:{' '}
                              {studioDraftPreview.eligibleStages.length > 0
                                ? studioDraftPreview.eligibleStages.join(', ')
                                : 'Not selected'}
                            </div>
                            <div>
                              Degrees:{' '}
                              {studioDraftPreview.eligibleDegrees.length > 0
                                ? studioDraftPreview.eligibleDegrees.join(', ')
                                : 'Not specified'}
                            </div>
                            <div>
                              Graduation years:{' '}
                              {studioDraftPreview.eligibleBatches.length > 0
                                ? studioDraftPreview.eligibleBatches.join(', ')
                                : 'Not specified'}
                            </div>
                          </div>
                        </div>

                        <div className={orgStyles.reviewSummaryCard}>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[var(--sw-ink)]">
                              3. Application &amp; Dates
                            </span>
                            <button
                              type="button"
                              onClick={() => setWizardStep(3)}
                              className="text-xs font-semibold text-[var(--sw-accent)] hover:underline cursor-pointer"
                            >
                              Edit
                            </button>
                          </div>
                          <div className="text-xs text-[var(--sw-muted)] space-y-1">
                            <div>
                              Deadline:{' '}
                              <span className="font-mono text-[var(--sw-ink)]">
                                {studioDraftPreview.deadline || 'Not specified'}
                              </span>
                            </div>
                            {studioDraftPreview.assessmentDate && (
                              <div>
                                Assessment:{' '}
                                <span className="font-mono">
                                  {studioDraftPreview.assessmentDate}
                                </span>
                              </div>
                            )}
                            {studioDraftPreview.applicationFee && (
                              <div>
                                Fee: {studioDraftPreview.applicationFee}
                              </div>
                            )}
                            <div className="truncate">
                              URL:{' '}
                              {studioDraftPreview.applicationUrl ||
                                'Not specified'}
                            </div>
                          </div>
                        </div>

                        <div className={orgStyles.reviewSummaryCard}>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[var(--sw-ink)]">
                              4 &amp; 5. Logistics &amp; Source
                            </span>
                            <button
                              type="button"
                              onClick={() => setWizardStep(4)}
                              className="text-xs font-semibold text-[var(--sw-accent)] hover:underline cursor-pointer"
                            >
                              Edit
                            </button>
                          </div>
                          <div className="text-xs text-[var(--sw-muted)] space-y-1">
                            <div>
                              {studioDraftPreview.workMode} ·{' '}
                              {studioDraftPreview.location || 'No location'}
                            </div>
                            <div>
                              Compensation:{' '}
                              {studioDraftPreview.compensation ||
                                'Not specified'}
                            </div>
                            <div className="truncate">
                              Source:{' '}
                              {studioDraftPreview.officialSourceUrl ||
                                'Not specified'}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Readiness Check */}
                      {!studioLiveReadiness.valid ? (
                        <div className="support-status-warn rounded-2xl p-4 space-y-2 text-xs">
                          <div className="font-semibold">
                            Complete required fields before submitting for
                            moderation:
                          </div>
                          <ul className="list-disc pl-4 space-y-1">
                            {Object.entries(studioLiveReadiness.errors).map(
                              ([key, msg]) => (
                                <li key={key}>{msg}</li>
                              )
                            )}
                          </ul>
                        </div>
                      ) : (
                        <div className="rounded-2xl border border-[var(--sw-violet-border)] bg-[var(--sw-violet-bg)] p-4 space-y-1.5 text-xs">
                          <div className="font-semibold text-[var(--sw-accent)] flex items-center gap-2">
                            <ShieldCheck className="w-4 h-4 shrink-0" />
                            <span>
                              Ready for EligibleIQ Moderation Queue
                            </span>
                          </div>
                          <p className="text-[var(--sw-muted)] leading-relaxed">
                            Submitting sends this listing to moderators for
                            source and eligibility verification. It will not
                            appear in the public student catalogue until
                            approved and published by an administrator.
                          </p>
                        </div>
                      )}

                      {!verifInfo.canSubmitOpportunities && (
                        <div className="support-status-warn rounded-2xl p-4 text-xs">
                          <strong>Verification required before submission: </strong>
                          Your organization status is{' '}
                          <strong>
                            {activeOrganization.verificationStatus}
                          </strong>
                          . You can save drafts now and submit for moderation
                          once verification details are submitted.
                        </div>
                      )}
                    </div>
                  )}

                  {/* Studio Footer Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[var(--sw-border)]">
                    <div className="flex items-center gap-2">
                      {wizardStep > 1 && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            setWizardStep(
                              (s) =>
                                Math.max(1, s - 1) as OpportunityStudioStep
                            )
                          }
                          iconLeft={<ArrowLeft className="w-3.5 h-3.5" />}
                        >
                          Previous Step
                        </Button>
                      )}
                      {wizardStep < 6 && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            setWizardStep(
                              (s) =>
                                Math.min(6, s + 1) as OpportunityStudioStep
                            )
                          }
                          iconRight={<ArrowRight className="w-3.5 h-3.5" />}
                        >
                          Next Step
                        </Button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={isSavingOpp}
                        onClick={() =>
                          handleSaveOrSubmitOpportunity('save_draft')
                        }
                        iconLeft={<Save className="w-3.5 h-3.5" />}
                      >
                        Save Draft
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={
                          wizardStep !== 6 ||
                          isSavingOpp ||
                          !verifInfo.canSubmitOpportunities
                        }
                        onClick={() =>
                          handleSaveOrSubmitOpportunity('submit_for_review')
                        }
                        iconLeft={<Send className="w-3.5 h-3.5" />}
                      >
                        Submit for Moderation Review
                      </Button>
                    </div>
                  </div>
                </div>

                {/* Live Student-Facing Sanitized Preview Column */}
                <aside
                  className={`${orgStyles.studioPreviewColumn} ${
                    showMobileStudioPreview
                      ? ''
                      : orgStyles.studioPreviewCollapsed
                  }`}
                  aria-label="Live student-facing preview"
                >
                  <section
                    className={orgStyles.preview}
                    aria-label="Draft opportunity preview"
                    data-testid="d05-live-preview"
                  >
                    <div className={orgStyles.previewTop}>
                      <span>Student-facing preview</span>
                      <strong>{studioDraftPreview.publicationBadge}</strong>
                    </div>

                    <small>
                      {studioDraftPreview.organizationName}
                      {studioDraftPreview.organizationVerified
                        ? ' · Verified organizer'
                        : ' · Unverified organizer'}
                      {' · '}
                      {studioDraftPreview.category || 'Category not specified'}
                      {studioDraftPreview.classification
                        ? ` · ${studioDraftPreview.classification}`
                        : ''}
                    </small>

                    <h2>
                      {studioDraftPreview.title || 'Your opportunity title'}
                    </h2>

                    <p className="text-xs">
                      {studioDraftPreview.summary ||
                        'Add a clear description so students understand the scope, deliverables and learning outcomes.'}
                    </p>

                    <div className={orgStyles.previewGrid}>
                      <div>
                        <small>Deadline</small>
                        <strong className="font-mono">
                          {studioDraftPreview.deadline || 'Not specified'}
                        </strong>
                      </div>
                      <div>
                        <small>Compensation</small>
                        <strong>
                          {studioDraftPreview.compensation || 'Not specified'}
                        </strong>
                      </div>
                      <div>
                        <small>Eligible degrees</small>
                        <strong>
                          {studioDraftPreview.eligibleDegrees.length > 0
                            ? studioDraftPreview.eligibleDegrees.join(', ')
                            : 'Not specified'}
                        </strong>
                      </div>
                      <div>
                        <small>Graduation years</small>
                        <strong className="font-mono">
                          {studioDraftPreview.eligibleBatches.length > 0
                            ? studioDraftPreview.eligibleBatches.join(', ')
                            : 'Not specified'}
                        </strong>
                      </div>
                      <div>
                        <small>Location &amp; mode</small>
                        <strong>
                          {[
                            studioDraftPreview.workMode,
                            studioDraftPreview.location,
                          ]
                            .filter(Boolean)
                            .join(' · ') || 'Not specified'}
                        </strong>
                      </div>
                      <div>
                        <small>Selection stages</small>
                        <strong>
                          {studioDraftPreview.selectionProcess ||
                            'Not specified'}
                        </strong>
                      </div>
                      {studioDraftPreview.assessmentDate && (
                        <div>
                          <small>Assessment date</small>
                          <strong className="font-mono">
                            {studioDraftPreview.assessmentDate}
                          </strong>
                        </div>
                      )}
                      {studioDraftPreview.applicationFee && (
                        <div>
                          <small>Application fee</small>
                          <strong>{studioDraftPreview.applicationFee}</strong>
                        </div>
                      )}
                      {studioDraftPreview.requiredExam && (
                        <div>
                          <small>Qualifying exam</small>
                          <strong>{studioDraftPreview.requiredExam}</strong>
                        </div>
                      )}
                      {studioDraftPreview.requiredDocuments.length > 0 && (
                        <div>
                          <small>Required documents</small>
                          <strong>
                            {studioDraftPreview.requiredDocuments.join(', ')}
                          </strong>
                        </div>
                      )}
                    </div>

                    <div className={orgStyles.previewPrivacyNote}>
                      Private moderation notes, change responses and internal
                      clarification contacts are never shown here or published
                      to students.
                    </div>
                  </section>
                </aside>
              </div>
            </div>
          )}

          {/* ===============================================================
              TAB 5: CAMPAIGN & PROGRAM MANAGEMENT STUDIO (D05.07)
             =============================================================== */}
          {activeTab === 'campaigns' && (() => {
            const canEditCampaign = hasOrganizationPermission(
              activeMembership.role,
              'create_edit_campaign'
            );
            const canSubmitCampaign = hasOrganizationPermission(
              activeMembership.role,
              'submit_campaign_for_review'
            );
            const statusCounts = countCampaignsByStatus(
              campaigns,
              activeOrganization.id
            );
            const filteredCampaigns = filterAndSortOrganizationCampaigns({
              campaigns,
              organizationId: activeOrganization.id,
              query: campaignQuery,
              statusFilter: campaignStatusFilter,
              recurringOnly: campaignRecurringOnly,
              sort: campaignSort,
            });
            const stepErrorCounts = getCampaignStepErrorCounts(campaignErrors);
            const editingCampaignRecord = editingCampaignId
              ? orgCampaigns.find((c) => c.id === editingCampaignId) || null
              : null;
            const filteredPickerOpps = orgSubmissions.filter((sub) => {
              const q = campaignOppSearch.trim().toLowerCase();
              if (!q) return true;
              return `${sub.title} ${sub.category} ${sub.workflowState}`
                .toLowerCase()
                .includes(q);
            });
            const draftTimelinePreview = buildCampaignTimelineView({
              startDate: campaignForm.startDate,
              endDate: campaignForm.endDate,
              isRecurringProgram: campaignForm.isRecurringProgram,
              recurrenceCadence: campaignForm.recurrenceCadence,
              programCycles: campaignForm.programCycles,
            });
            const submissionsById = new Map(
              orgSubmissions.map((s) => [s.id, s])
            );

            return (
              <div className={orgStyles.campaignShell}>
                {/* Studio Header */}
                <section className={orgStyles.campaignHeroHeader}>
                  <div className={orgStyles.campaignHeroCopy}>
                    <span className={orgStyles.campaignHeroEyebrow}>
                      Campaigns &amp; Recurring Programs
                    </span>
                    <h1 className={orgStyles.campaignHeroTitle}>
                      Campaign management studio
                    </h1>
                    <p className={orgStyles.campaignHeroSubtitle}>
                      Organize related opportunities into a curated program page
                      with confirmed schedules and recurring application cycles.
                      All campaigns stay private until approved by EligibleIQ
                      moderators.
                    </p>
                  </div>
                  <div className={orgStyles.campaignHeroActions}>
                    {canEditCampaign && !showCampaignStudio && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={handleStartNewCampaign}
                      >
                        <Plus className="w-4 h-4" />
                        <span>New Campaign</span>
                      </Button>
                    )}
                    {showCampaignStudio && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={handleCancelCampaignEdit}
                      >
                        <span>Close Studio</span>
                      </Button>
                    )}
                  </div>
                </section>

                {/* Guided 3-Step Campaign Creation & Draft Editing Studio */}
                {canEditCampaign && showCampaignStudio && (
                  <motion.section
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.24 }}
                    aria-labelledby="campaign-studio-heading"
                    className={orgStyles.campaignStudioCard}
                  >
                    <div className={orgStyles.campaignStudioTop}>
                      <div className="space-y-1">
                        <h2
                          id="campaign-studio-heading"
                          className="font-display font-bold text-lg text-[var(--sw-ink)]"
                        >
                          {editingCampaignRecord
                            ? `Editing ${editingCampaignRecord.status}: ${editingCampaignRecord.title}`
                            : 'Create New Campaign or Program'}
                        </h2>
                        <p className="text-xs text-[var(--sw-muted)]">
                          Every date, cycle, and instruction must be explicitly
                          confirmed by your team. Saving a draft keeps it
                          private; submitting sends it to moderation review.
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-[var(--sw-accent)] tabular-nums">
                        Step {campaignStudioStep} of 3
                      </span>
                    </div>

                    {editingCampaignRecord && (
                      <div className={orgStyles.campaignEditingNotice}>
                        <span>
                          Updating existing campaign record (
                          <strong className="font-mono">
                            {editingCampaignRecord.status}
                          </strong>
                          ). Saving preserves its stable campaign ID and keeps
                          public visibility off until moderator approval.
                        </span>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={handleStartNewCampaign}
                        >
                          Switch to New Draft
                        </Button>
                      </div>
                    )}

                    {/* 3-Step Accessible Progress Stepper */}
                    <div
                      className={orgStyles.campaignStepsBar}
                      role="tablist"
                      aria-label="Campaign studio steps"
                      onKeyDown={(e) => {
                        const idx = CAMPAIGN_STUDIO_STEPS.findIndex(
                          (m) => m.step === campaignStudioStep
                        );
                        if (idx < 0) return;
                        let nextIdx: number | null = null;
                        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % CAMPAIGN_STUDIO_STEPS.length;
                        else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + CAMPAIGN_STUDIO_STEPS.length) % CAMPAIGN_STUDIO_STEPS.length;
                        else if (e.key === 'Home') nextIdx = 0;
                        else if (e.key === 'End') nextIdx = CAMPAIGN_STUDIO_STEPS.length - 1;
                        if (nextIdx === null) return;
                        e.preventDefault();
                        setCampaignStudioStep(CAMPAIGN_STUDIO_STEPS[nextIdx].step);
                        const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
                        buttons[nextIdx]?.focus();
                      }}
                    >
                      {CAMPAIGN_STUDIO_STEPS.map((meta) => {
                        const isActive = campaignStudioStep === meta.step;
                        const errCount = stepErrorCounts[meta.step];
                        return (
                          <button
                            key={meta.step}
                            type="button"
                            role="tab"
                            aria-selected={isActive}
                            tabIndex={isActive ? 0 : -1}
                            onClick={() => setCampaignStudioStep(meta.step)}
                            className={`${orgStyles.campaignStepBtn} ${
                              isActive ? orgStyles.campaignStepBtnActive : ''
                            } ${errCount > 0 ? orgStyles.campaignStepBtnError : ''}`}
                          >
                            <span className={orgStyles.campaignStepCode}>
                              <span>Step {meta.code}</span>
                              {errCount > 0 && (
                                <span className={orgStyles.campaignStepErrorTag}>
                                  {errCount}{' '}
                                  {errCount === 1 ? 'issue' : 'issues'}
                                </span>
                              )}
                            </span>
                            <span className={orgStyles.campaignStepTitle}>
                              {meta.title}
                            </span>
                            <span className={orgStyles.campaignStepSub}>
                              {meta.subtitle}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {campaignErrors.form && (
                      <div
                        role="alert"
                        className="support-status-err rounded-xl p-3 text-xs font-medium"
                      >
                        {campaignErrors.form}
                      </div>
                    )}

                    {/* STEP 1: Basics & Schedule */}
                    {campaignStudioStep === 1 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <FormField
                          label="Campaign Title"
                          required
                          error={campaignErrors.title}
                        >
                          {(fp) => (
                            <TextInput
                              {...fp}
                              value={campaignForm.title}
                              onChange={(e) =>
                                setCampaignForm((p) => ({
                                  ...p,
                                  title: e.target.value,
                                }))
                              }
                              placeholder="e.g. Summer Research & Engineering Cohort 2027"
                            />
                          )}
                        </FormField>

                        <FormField label="Campaign Type" required>
                          {(fp) => (
                            <SelectInput
                              {...fp}
                              value={campaignForm.campaignType}
                              onChange={(e) =>
                                setCampaignForm((p) => ({
                                  ...p,
                                  campaignType: e.target.value as CampaignType,
                                }))
                              }
                            >
                              {CAMPAIGN_TYPES.map((ct) => (
                                <option key={ct} value={ct}>
                                  {ct}
                                </option>
                              ))}
                            </SelectInput>
                          )}
                        </FormField>

                        <FormField
                          label="Start Date (YYYY-MM-DD)"
                          required
                          error={campaignErrors.startDate}
                        >
                          {(fp) => (
                            <TextInput
                              {...fp}
                              type="date"
                              value={campaignForm.startDate}
                              onChange={(e) =>
                                setCampaignForm((p) => ({
                                  ...p,
                                  startDate: e.target.value,
                                }))
                              }
                            />
                          )}
                        </FormField>

                        <FormField
                          label="End Date (YYYY-MM-DD)"
                          required
                          error={campaignErrors.endDate}
                        >
                          {(fp) => (
                            <TextInput
                              {...fp}
                              type="date"
                              value={campaignForm.endDate}
                              onChange={(e) =>
                                setCampaignForm((p) => ({
                                  ...p,
                                  endDate: e.target.value,
                                }))
                              }
                            />
                          )}
                        </FormField>

                        <div className="sm:col-span-2">
                          <FormField
                            label="Official Campaign URL"
                            required
                            error={campaignErrors.officialCampaignUrl}
                          >
                            {(fp) => (
                              <TextInput
                                {...fp}
                                type="url"
                                value={campaignForm.officialCampaignUrl}
                                onChange={(e) =>
                                  setCampaignForm((p) => ({
                                    ...p,
                                    officialCampaignUrl: e.target.value,
                                  }))
                                }
                                placeholder="https://example.org/programs/summer-cohort"
                              />
                            )}
                          </FormField>
                        </div>

                        <div className="sm:col-span-2">
                          <FormField
                            label="Campaign Description"
                            required
                            error={campaignErrors.description}
                          >
                            {(fp) => (
                              <TextareaInput
                                {...fp}
                                rows={3}
                                value={campaignForm.description}
                                onChange={(e) =>
                                  setCampaignForm((p) => ({
                                    ...p,
                                    description: e.target.value,
                                  }))
                                }
                                placeholder="Describe the focus, scope, and verified goals of this campaign or recurring program."
                              />
                            )}
                          </FormField>
                        </div>
                      </div>
                    )}

                    {/* STEP 2: Associated Opportunities & Recurring Program Cycles */}
                    {campaignStudioStep === 2 && (
                      <div className="space-y-6">
                        {/* Associate Organization Opportunities */}
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <h3 className="text-sm font-bold text-[var(--sw-ink)]">
                                Associate Organization Opportunities (
                                {campaignForm.associatedOpportunityIds.length}{' '}
                                selected of {orgSubmissions.length})
                              </h3>
                              <p className="text-xs text-[var(--sw-muted)]">
                                Only listings owned by{' '}
                                {activeOrganization.displayName} can be linked.
                                Public campaign pages display approved,
                                published listings only.
                              </p>
                            </div>
                            {orgSubmissions.length > 4 && (
                              <div className={orgStyles.campaignSearchWrap}>
                                <Search className={orgStyles.campaignSearchIcon} />
                                <input
                                  type="search"
                                  value={campaignOppSearch}
                                  onChange={(e) =>
                                    setCampaignOppSearch(e.target.value)
                                  }
                                  placeholder="Filter your opportunities..."
                                  aria-label="Filter organization opportunities to link"
                                  className={orgStyles.campaignSearchInput}
                                />
                              </div>
                            )}
                          </div>

                          {campaignErrors.associatedOpportunityIds && (
                            <p
                              role="alert"
                              className="text-xs font-medium text-[#d93662]"
                            >
                              {campaignErrors.associatedOpportunityIds}
                            </p>
                          )}

                          {orgSubmissions.length === 0 ? (
                            <div className="support-soft-panel p-4 text-xs text-[var(--sw-muted)]">
                              No organization opportunities exist yet. You can
                              save this campaign draft now and link approved
                              opportunities once created.
                            </div>
                          ) : (
                            <div className={orgStyles.campaignOppPickerGrid}>
                              {filteredPickerOpps.map((sub) => {
                                const selected =
                                  campaignForm.associatedOpportunityIds.includes(
                                    sub.id
                                  );
                                return (
                                  <button
                                    key={sub.id}
                                    type="button"
                                    aria-pressed={selected}
                                    onClick={() =>
                                      setCampaignForm((p) => ({
                                        ...p,
                                        associatedOpportunityIds: selected
                                          ? p.associatedOpportunityIds.filter(
                                              (id) => id !== sub.id
                                            )
                                          : [
                                              ...p.associatedOpportunityIds,
                                              sub.id,
                                            ],
                                      }))
                                    }
                                    className={`${orgStyles.campaignOppOption} ${
                                      selected
                                        ? orgStyles.campaignOppOptionSelected
                                        : ''
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <div
                                        className={
                                          orgStyles.campaignOppOptionTitle
                                        }
                                      >
                                        {sub.title}
                                      </div>
                                      <div
                                        className={
                                          orgStyles.campaignOppOptionMeta
                                        }
                                      >
                                        {sub.category} ·{' '}
                                        {
                                          ORG_SUBMISSION_STATE_LABELS[
                                            sub.workflowState
                                          ]
                                        }
                                        {sub.deadline
                                          ? ` · Deadline ${sub.deadline}`
                                          : ''}
                                      </div>
                                    </div>
                                    <span
                                      className={orgStyles.campaignOppCheck}
                                      aria-hidden="true"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* Recurring Program & Separate Application Cycles */}
                        <div className={orgStyles.recurringBox}>
                          <div className={orgStyles.recurringToggleRow}>
                            <label className={orgStyles.recurringCheckboxLabel}>
                              <input
                                type="checkbox"
                                checked={campaignForm.isRecurringProgram}
                                onChange={(e) =>
                                  setCampaignForm((p) => ({
                                    ...p,
                                    isRecurringProgram: e.target.checked,
                                  }))
                                }
                                className="w-4 h-4 accent-[#643cff] rounded"
                              />
                              <span>
                                Recurring Program with Separate Application
                                Cycles
                              </span>
                            </label>
                            {campaignForm.isRecurringProgram && (
                              <div className="min-w-[180px]">
                                <SelectInput
                                  aria-label="Recurrence Cadence"
                                  value={campaignForm.recurrenceCadence}
                                  onChange={(e) =>
                                    setCampaignForm((p) => ({
                                      ...p,
                                      recurrenceCadence: e.target
                                        .value as CampaignRecurrenceCadence,
                                    }))
                                  }
                                >
                                  {CAMPAIGN_RECURRENCE_CADENCES.filter(
                                    (c) => c !== 'One-time'
                                  ).map((cadence) => (
                                    <option key={cadence} value={cadence}>
                                      {cadence} Cadence
                                    </option>
                                  ))}
                                </SelectInput>
                              </div>
                            )}
                          </div>

                          <p className="text-xs text-[var(--sw-muted)] m-0">
                            Record each confirmed cycle separately with explicit
                            opening and closing dates. Leave cycles empty if
                            upcoming dates are not yet officially announced.
                          </p>

                          {campaignErrors.recurrenceCadence && (
                            <p
                              role="alert"
                              className="text-xs font-medium text-[#d93662]"
                            >
                              {campaignErrors.recurrenceCadence}
                            </p>
                          )}

                          {campaignErrors.programCycles && (
                            <p
                              role="alert"
                              className="text-xs font-medium text-[#d93662]"
                            >
                              {campaignErrors.programCycles}
                            </p>
                          )}

                          <div className={orgStyles.cycleEditorList}>
                            {campaignForm.programCycles.map((cycle, idx) => {
                              const cycleErr =
                                campaignErrors[`programCycles.${idx}`];
                              return (
                                <div
                                  key={cycle.id}
                                  className={orgStyles.cycleEditorCard}
                                >
                                  <div className={orgStyles.cycleEditorHead}>
                                    <span className="text-xs font-bold text-[var(--sw-accent)] uppercase tracking-wider">
                                      Application Cycle #{idx + 1}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setCampaignForm((p) => ({
                                          ...p,
                                          programCycles: p.programCycles.filter(
                                            (c) => c.id !== cycle.id
                                          ),
                                        }))
                                      }
                                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#d93662] hover:underline cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                      <span>Remove</span>
                                    </button>
                                  </div>

                                  {cycleErr && (
                                    <div
                                      role="alert"
                                      className="support-status-err rounded-lg px-3 py-2 text-xs font-medium"
                                    >
                                      {cycleErr}
                                    </div>
                                  )}

                                  <div className={orgStyles.cycleEditorGrid}>
                                    <FormField
                                      label="Cycle Name"
                                      required
                                    >
                                      {(fp) => (
                                        <TextInput
                                          {...fp}
                                          value={cycle.cycleLabel}
                                          onChange={(e) =>
                                            setCampaignForm((p) => ({
                                              ...p,
                                              programCycles:
                                                p.programCycles.map((item) =>
                                                  item.id === cycle.id
                                                    ? {
                                                        ...item,
                                                        cycleLabel:
                                                          e.target.value,
                                                      }
                                                    : item
                                                ),
                                            }))
                                          }
                                          placeholder="e.g. Summer 2027 Intake"
                                        />
                                      )}
                                    </FormField>

                                    <FormField
                                      label="Opening Date (YYYY-MM-DD)"
                                      required
                                    >
                                      {(fp) => (
                                        <TextInput
                                          {...fp}
                                          type="date"
                                          value={cycle.openingDate}
                                          onChange={(e) =>
                                            setCampaignForm((p) => ({
                                              ...p,
                                              programCycles:
                                                p.programCycles.map((item) =>
                                                  item.id === cycle.id
                                                    ? {
                                                        ...item,
                                                        openingDate:
                                                          e.target.value,
                                                      }
                                                    : item
                                                ),
                                            }))
                                          }
                                        />
                                      )}
                                    </FormField>

                                    <FormField
                                      label="Closing Date (YYYY-MM-DD)"
                                      required
                                    >
                                      {(fp) => (
                                        <TextInput
                                          {...fp}
                                          type="date"
                                          value={cycle.closingDate}
                                          onChange={(e) =>
                                            setCampaignForm((p) => ({
                                              ...p,
                                              programCycles:
                                                p.programCycles.map((item) =>
                                                  item.id === cycle.id
                                                    ? {
                                                        ...item,
                                                        closingDate:
                                                          e.target.value,
                                                      }
                                                    : item
                                                ),
                                            }))
                                          }
                                        />
                                      )}
                                    </FormField>
                                  </div>

                                  <FormField label="Cycle Preparation Notes (Optional)">
                                    {(fp) => (
                                      <TextInput
                                        {...fp}
                                        value={cycle.preparationNotes || ''}
                                        onChange={(e) =>
                                          setCampaignForm((p) => ({
                                            ...p,
                                            programCycles: p.programCycles.map(
                                              (item) =>
                                                item.id === cycle.id
                                                  ? {
                                                      ...item,
                                                      preparationNotes:
                                                        e.target.value,
                                                    }
                                                  : item
                                            ),
                                          }))
                                        }
                                        placeholder="Optional confirmed requirements or milestones for this cycle"
                                      />
                                    )}
                                  </FormField>
                                </div>
                              );
                            })}
                          </div>

                          <div>
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={campaignForm.programCycles.length >= 12}
                              onClick={() =>
                                setCampaignForm((p) => ({
                                  ...p,
                                  isRecurringProgram: true,
                                  programCycles: [
                                    ...p.programCycles,
                                    createEmptyProgramCycle(
                                      p.programCycles.length
                                    ),
                                  ],
                                }))
                              }
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Add Application Cycle</span>
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* STEP 3: Preparation Information, Instructions & Final Review */}
                    {campaignStudioStep === 3 && (
                      <div className={orgStyles.campaignReviewGrid}>
                        <div className="space-y-4">
                          <FormField label="Preparation Information (Optional)">
                            {(fp) => (
                              <TextareaInput
                                {...fp}
                                rows={3}
                                value={campaignForm.preparationInformation}
                                onChange={(e) =>
                                  setCampaignForm((p) => ({
                                    ...p,
                                    preparationInformation: e.target.value,
                                  }))
                                }
                                placeholder="Share verified preparation milestones, portfolio readiness, or documentation students should prepare ahead of application windows."
                              />
                            )}
                          </FormField>

                          <FormField label="Application Instructions (Optional)">
                            {(fp) => (
                              <TextareaInput
                                {...fp}
                                rows={3}
                                value={campaignForm.applicationInstructions}
                                onChange={(e) =>
                                  setCampaignForm((p) => ({
                                    ...p,
                                    applicationInstructions: e.target.value,
                                  }))
                                }
                                placeholder="Explain how applicants should navigate the official campaign portal and linked listings."
                              />
                            )}
                          </FormField>

                          <div className="support-soft-panel p-4 text-xs text-[var(--sw-muted)] space-y-1">
                            <strong className="text-[var(--sw-ink)] flex items-center gap-1.5">
                              <Lock className="w-3.5 h-3.5 text-[var(--sw-accent)]" />
                              <span>Mandatory Editorial Review</span>
                            </strong>
                            <p className="m-0">
                              Saving creates or updates a private draft.
                              Submitting sends the campaign to EligibleIQ
                              moderators; it will not appear publicly until
                              explicitly approved and published.
                            </p>
                          </div>
                        </div>

                        <div className={orgStyles.campaignReviewCard}>
                          <OrgCampaignHeroArtwork
                            campaignType={campaignForm.campaignType}
                            isRecurring={campaignForm.isRecurringProgram}
                            className="w-full h-auto"
                          />
                          <h3 className="font-display font-bold text-sm text-[var(--sw-ink)] m-0">
                            Submission Summary
                          </h3>
                          <div className={orgStyles.campaignReviewRow}>
                            <span className="text-[var(--sw-muted)]">
                              Title
                            </span>
                            <span className="font-semibold text-right text-[var(--sw-ink)]">
                              {campaignForm.title.trim() || 'Not set'}
                            </span>
                          </div>
                          <div className={orgStyles.campaignReviewRow}>
                            <span className="text-[var(--sw-muted)]">
                              Type
                            </span>
                            <span className="font-semibold text-right text-[var(--sw-ink)]">
                              {campaignForm.campaignType}
                            </span>
                          </div>
                          <div className={orgStyles.campaignReviewRow}>
                            <span className="text-[var(--sw-muted)]">
                              Confirmed Window
                            </span>
                            <span className="font-semibold font-mono text-right text-[var(--sw-ink)] tabular-nums">
                              {draftTimelinePreview.windowStart &&
                              draftTimelinePreview.windowEnd
                                ? `${draftTimelinePreview.windowStart} → ${draftTimelinePreview.windowEnd}`
                                : 'Dates not set'}
                            </span>
                          </div>
                          <div className={orgStyles.campaignReviewRow}>
                            <span className="text-[var(--sw-muted)]">
                              Recurring Program
                            </span>
                            <span className="font-semibold text-right text-[var(--sw-ink)]">
                              {campaignForm.isRecurringProgram
                                ? `${campaignForm.recurrenceCadence} (${campaignForm.programCycles.length} ${
                                    campaignForm.programCycles.length === 1
                                      ? 'cycle'
                                      : 'cycles'
                                  })`
                                : 'Single campaign'}
                            </span>
                          </div>
                          <div className={orgStyles.campaignReviewRow}>
                            <span className="text-[var(--sw-muted)]">
                              Linked Opportunities
                            </span>
                            <span className="font-semibold text-right text-[var(--sw-ink)] tabular-nums">
                              {campaignForm.associatedOpportunityIds.length}
                            </span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Studio Step Footer */}
                    <div className={orgStyles.campaignStudioFooter}>
                      <div className="flex items-center gap-2">
                        {campaignStudioStep > 1 && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              setCampaignStudioStep(
                                (campaignStudioStep - 1) as CampaignStudioStep
                              )
                            }
                          >
                            <ArrowLeft className="w-3.5 h-3.5" />
                            <span>Back</span>
                          </Button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        {campaignStudioStep < 3 && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              setCampaignStudioStep(
                                (campaignStudioStep + 1) as CampaignStudioStep
                              )
                            }
                          >
                            <span>Continue</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </Button>
                        )}
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={isSavingCampaign}
                          onClick={() => handleCreateCampaign('save_draft')}
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>
                            {isSavingCampaign
                              ? 'Saving...'
                              : editingCampaignRecord
                                ? 'Update Draft'
                                : 'Save Campaign Draft'}
                          </span>
                        </Button>
                        {canSubmitCampaign && (
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={isSavingCampaign}
                            onClick={() =>
                              handleCreateCampaign('submit_for_review')
                            }
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>
                              {isSavingCampaign
                                ? 'Submitting...'
                                : 'Submit Campaign for Review'}
                            </span>
                          </Button>
                        )}
                      </div>
                    </div>
                  </motion.section>
                )}

                {/* Campaign Library Lead & Search / Filter Toolbar */}
                <section className={orgStyles.managementLead}>
                  <h2>Campaign library</h2>
                  <p>
                    {orgCampaigns.length}{' '}
                    {orgCampaigns.length === 1
                      ? 'recorded campaign'
                      : 'recorded campaigns'}{' '}
                    for {activeOrganization.displayName}. Each cycle requires
                    explicitly confirmed dates and moderator approval.
                  </p>
                </section>

                <div className={orgStyles.campaignToolbar}>
                  <div className={orgStyles.campaignToolbarRow}>
                    <div className={orgStyles.campaignSearchWrap}>
                      <Search className={orgStyles.campaignSearchIcon} />
                      <input
                        type="search"
                        value={campaignQuery}
                        onChange={(e) => setCampaignQuery(e.target.value)}
                        placeholder="Search campaigns, types, cycles, or dates..."
                        aria-label="Search organization campaigns"
                        className={orgStyles.campaignSearchInput}
                      />
                    </div>

                    <select
                      value={campaignSort}
                      onChange={(e) =>
                        setCampaignSort(e.target.value as CampaignLibrarySort)
                      }
                      aria-label="Sort campaigns"
                      className={orgStyles.campaignFilterSelect}
                    >
                      {CAMPAIGN_SORT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      aria-pressed={campaignRecurringOnly}
                      onClick={() =>
                        setCampaignRecurringOnly((prev) => !prev)
                      }
                      className={`${orgStyles.campaignRecurringToggle} ${
                        campaignRecurringOnly
                          ? orgStyles.campaignRecurringToggleActive
                          : ''
                      }`}
                    >
                      <Repeat className="w-3.5 h-3.5" />
                      <span>Recurring only</span>
                    </button>
                  </div>

                  <div
                    className={orgStyles.campaignStatusRail}
                    role="group"
                    aria-label="Filter campaigns by status"
                  >
                    <button
                      type="button"
                      aria-pressed={campaignStatusFilter === 'all'}
                      onClick={() => setCampaignStatusFilter('all')}
                      className={`${orgStyles.campaignStatusTab} ${
                        campaignStatusFilter === 'all'
                          ? orgStyles.campaignStatusTabActive
                          : ''
                      }`}
                    >
                      <span>All</span>
                      <span className="tabular-nums">({orgCampaigns.length})</span>
                    </button>
                    {CAMPAIGN_STATUS_LIST.map((status) => {
                      const count = statusCounts[status];
                      const active = campaignStatusFilter === status;
                      return (
                        <button
                          key={status}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setCampaignStatusFilter(status)}
                          className={`${orgStyles.campaignStatusTab} ${
                            active ? orgStyles.campaignStatusTabActive : ''
                          }`}
                        >
                          <span>{CAMPAIGN_STATUS_META[status].shortLabel}</span>
                          <span className="tabular-nums">({count})</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Filtered Campaign Library List */}
                <div className={orgStyles.campaignLibraryList}>
                  {orgCampaigns.length === 0 ? (
                    <ExperienceState
                      kind="empty"
                      variant="section"
                      title={`No campaigns created yet for ${activeOrganization.displayName}`}
                      description="Organize multi-role hiring drives, annual fellowships, or recurring scholarship seasons and link approved opportunities together."
                      secondaryActionLabel={
                        canEditCampaign && !showCampaignStudio
                          ? 'Create Your First Campaign'
                          : undefined
                      }
                      onSecondaryAction={
                        canEditCampaign && !showCampaignStudio
                          ? handleStartNewCampaign
                          : undefined
                      }
                    />
                  ) : filteredCampaigns.length === 0 ? (
                    <ExperienceState
                      kind="no-search-results"
                      variant="section"
                      title="No campaigns match these filters"
                      description="Clear the search query, status tab, or recurring filter to view your organization campaigns."
                      secondaryActionLabel="Reset Filters"
                      onSecondaryAction={() => {
                        setCampaignQuery('');
                        setCampaignStatusFilter('all');
                        setCampaignRecurringOnly(false);
                      }}
                    />
                  ) : (
                    filteredCampaigns.map((camp) => {
                      const statusMeta = CAMPAIGN_STATUS_META[camp.status];
                      const statusToneClass =
                        statusMeta.tone === 'violet'
                          ? orgStyles.campaignStatusTextViolet
                          : statusMeta.tone === 'blue'
                            ? orgStyles.campaignStatusTextBlue
                            : statusMeta.tone === 'coral'
                              ? orgStyles.campaignStatusTextCoral
                              : orgStyles.campaignStatusTextMuted;
                      const campTimeline = buildCampaignTimelineView(camp);
                      const editable =
                        canEditCampaign && isCampaignEditableByTenant(camp);
                      const canQuickSubmit =
                        canSubmitCampaign && camp.status === 'Draft';
                      const linkedOpps = (camp.associatedOpportunityIds || [])
                        .map((id) => submissionsById.get(id))
                        .filter(
                          (
                            item
                          ): item is OrganizationOpportunitySubmission =>
                            Boolean(item)
                        );

                      return (
                        <article
                          key={camp.id}
                          className={orgStyles.campaignCard}
                        >
                          <div className={orgStyles.campaignCardTop}>
                            <div className={orgStyles.campaignCardIdentity}>
                              <OrgCampaignTypeEmblem
                                campaignType={camp.campaignType}
                                isRecurring={Boolean(camp.isRecurringProgram)}
                                className={orgStyles.campaignTypeArt}
                              />
                              <div className="min-w-0">
                                <div className={orgStyles.campaignCardMetaLine}>
                                  <span>{camp.campaignType}</span>
                                  <span>·</span>
                                  <span className={statusToneClass}>
                                    {statusMeta.label}
                                  </span>
                                  {camp.isRecurringProgram && (
                                    <>
                                      <span>·</span>
                                      <span className="inline-flex items-center gap-1 font-semibold text-[var(--sw-ink)]">
                                        <Repeat className="w-3 h-3 text-[var(--sw-accent)]" />
                                        <span>
                                          {camp.recurrenceCadence || 'Recurring'}
                                        </span>
                                      </span>
                                    </>
                                  )}
                                </div>
                                <h3 className={orgStyles.campaignCardTitle}>
                                  {camp.title}
                                </h3>
                                <p className={orgStyles.campaignCardDesc}>
                                  {camp.description}
                                </p>
                              </div>
                            </div>

                            <div className={orgStyles.campaignCardActions}>
                              {editable && (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() =>
                                    handleLoadCampaignForEdit(camp)
                                  }
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  <span>
                                    {camp.status === 'Draft'
                                      ? 'Edit Draft'
                                      : 'Edit Submission'}
                                  </span>
                                </Button>
                              )}
                              {canQuickSubmit && (
                                <Button
                                  variant="primary"
                                  size="sm"
                                  disabled={submittingCampaignId === camp.id}
                                  onClick={() =>
                                    handleQuickSubmitCampaignForReview(camp)
                                  }
                                >
                                  <Send className="w-3.5 h-3.5" />
                                  <span>
                                    {submittingCampaignId === camp.id
                                      ? 'Submitting...'
                                      : 'Submit for Review'}
                                  </span>
                                </Button>
                              )}
                              {camp.status === 'Published' &&
                                camp.publicVisibility && (
                                  <Link
                                    href={`/campaigns/${camp.slug}`}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--sw-border)] bg-[var(--sw-surface)] text-xs font-semibold shrink-0 whitespace-nowrap hover:border-[var(--sw-accent)]"
                                  >
                                    <span>View Public Page</span>
                                    <ArrowRight className="w-3.5 h-3.5" />
                                  </Link>
                                )}
                            </div>
                          </div>

                          {/* Visual Timeline Strip & Recorded Cycles */}
                          <div className={orgStyles.campaignTimelineStrip}>
                            <div className={orgStyles.campaignTimelineHeader}>
                              <span className="inline-flex items-center gap-1.5">
                                <Calendar className="w-3.5 h-3.5 text-[var(--sw-accent)]" />
                                <span>
                                  Window:{' '}
                                  {campTimeline.windowStart || camp.startDate} →{' '}
                                  {campTimeline.windowEnd || camp.endDate}
                                  {campTimeline.windowDurationDays !== null
                                    ? ` (${campTimeline.windowDurationDays} ${
                                        campTimeline.windowDurationDays === 1
                                          ? 'day'
                                          : 'days'
                                      })`
                                    : ''}
                                </span>
                              </span>
                              <span className="text-xs font-normal text-[var(--sw-muted)]">
                                {statusMeta.publishingSummary}
                              </span>
                            </div>

                            {campTimeline.cycles.length > 0 && (
                              <div className={orgStyles.campaignCycleList}>
                                {campTimeline.cycles.map((cycle) => (
                                  <div
                                    key={cycle.id}
                                    className={orgStyles.campaignCycleItem}
                                  >
                                    <span
                                      className={
                                        orgStyles.campaignCycleItemTitle
                                      }
                                    >
                                      {cycle.cycleLabel}
                                    </span>
                                    <span
                                      className={
                                        orgStyles.campaignCycleItemDates
                                      }
                                    >
                                      {cycle.openingDate} → {cycle.closingDate}
                                    </span>
                                    {cycle.preparationNotes && (
                                      <span
                                        className={
                                          orgStyles.campaignCycleItemNotes
                                        }
                                      >
                                        {cycle.preparationNotes}
                                      </span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>

                          {camp.preparationInformation && (
                            <div className="text-xs text-[var(--sw-muted)] leading-relaxed">
                              <strong className="text-[var(--sw-ink)]">
                                Preparation Guidance:{' '}
                              </strong>
                              {camp.preparationInformation}
                            </div>
                          )}

                          {camp.reviewerFeedback && (
                            <div className={orgStyles.campaignFeedbackNote}>
                              <strong>Moderator Feedback: </strong>
                              {camp.reviewerFeedback}
                            </div>
                          )}

                          {/* Linked Opportunities & Official Link */}
                          <div className={orgStyles.campaignLinkedRow}>
                            <div className={orgStyles.campaignLinkedList}>
                              {linkedOpps.length === 0 ? (
                                <span>
                                  No associated opportunities recorded yet
                                </span>
                              ) : (
                                linkedOpps.map((opp) => (
                                  <span
                                    key={opp.id}
                                    className={orgStyles.campaignLinkedItem}
                                  >
                                    {opp.title} (
                                    {
                                      ORG_SUBMISSION_STATE_LABELS[
                                        opp.workflowState
                                      ]
                                    }
                                    )
                                  </span>
                                ))
                              )}
                            </div>
                            {isSafeOrganizationHttpUrl(
                              camp.officialCampaignUrl
                            ) && (
                              <a
                                href={camp.officialCampaignUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--sw-accent)] hover:underline whitespace-nowrap"
                              >
                                <span>Official Portal</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })()}

          {/* ===============================================================
              TAB 6: ORGANIZATION ANALYTICS (PHASE 10: HONEST & SCOPED)
             =============================================================== */}
          {activeTab === 'analytics' && analyticsReport && (
            <div className="space-y-6">
              <div className="support-page-heading space-y-1.5">
                <h1 className="font-display font-bold">
                  Organization Analytics ({activeOrganization.displayName})
                </h1>
                <p className="text-xs text-[var(--sw-muted)]">
                  Scoped strictly to {activeOrganization.displayName}.{' '}
                  {analyticsReport.engagementDisclosure.privacyGuarantee}
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="support-metric space-y-1">
                  <div className="text-xs text-[var(--sw-muted)]">
                    Submitted Listings
                  </div>
                  <div className="font-display font-bold text-2xl font-mono tabular-nums">
                    {analyticsReport.submissionCounts.total}
                  </div>
                </div>
                <div className="support-metric space-y-1">
                  <div className="text-xs text-[var(--sw-muted)]">
                    Published Opportunities
                  </div>
                  <div className="font-display font-bold text-2xl font-mono tabular-nums text-[var(--sw-accent)]">
                    {analyticsReport.submissionCounts.published}
                  </div>
                </div>
                <div className="support-metric space-y-1">
                  <div className="text-xs text-[var(--sw-muted)]">
                    Detail Views / Link Clicks
                  </div>
                  <div className="font-display font-bold text-sm text-[var(--sw-amber)]">
                    {analyticsReport.engagementDisclosure.detailViewsStatus}
                  </div>
                </div>
                <div className="support-metric space-y-1">
                  <div className="text-xs text-[var(--sw-muted)]">
                    Completed Applications
                  </div>
                  <div className="font-display font-bold text-sm text-[var(--sw-amber)]">
                    {
                      analyticsReport.engagementDisclosure
                        .completedApplicationsStatus
                    }
                  </div>
                </div>
              </div>

              <div className="support-soft-panel p-5 space-y-2 text-xs text-[var(--sw-muted)]">
                <div className="font-display font-bold text-sm text-[var(--sw-ink)]">
                  Telemetry &amp; Privacy Disclosure
                </div>
                <p>{analyticsReport.engagementDisclosure.explanation}</p>
              </div>
            </div>
          )}

          {/* ===============================================================
              TABS 7–10: UNIFIED ORGANIZATION SETTINGS WORKSPACE (D05.08)
              Covers Team Members, Invitations, Roles & Permissions,
              Verification, Public Identity, Activity History, Ownership
             =============================================================== */}
          {(activeTab === 'team' ||
            activeTab === 'verification' ||
            activeTab === 'activity' ||
            activeTab === 'settings') &&
            (() => {
              const canViewTeam = hasOrganizationPermission(
                activeMembership.role,
                'view_team_members'
              );
              const canInviteMembers = hasOrganizationPermission(
                activeMembership.role,
                'invite_team_members'
              );
              const canSubmitVerification = hasOrganizationPermission(
                activeMembership.role,
                'submit_org_verification'
              );
              const canEditProfile = hasOrganizationPermission(
                activeMembership.role,
                'edit_org_profile'
              );
              const canManageOrgSettings = hasOrganizationPermission(
                activeMembership.role,
                'manage_org_settings'
              );

              const defaultSectionForTab: OrganizationSettingsSectionId =
                activeTab === 'verification'
                  ? 'verification'
                  : activeTab === 'activity'
                    ? 'activity'
                    : activeTab === 'team'
                      ? 'team'
                      : 'team';

              const requestedSection: OrganizationSettingsSectionId =
                settingsSectionOverride &&
                settingsSectionOverride.tab === activeTab
                  ? settingsSectionOverride.section
                  : defaultSectionForTab;

              const activeSettingsSection: OrganizationSettingsSectionId =
                requestedSection === 'ownership' && !canManageOrgSettings
                  ? 'team'
                  : requestedSection;

              const handleSelectSettingsSection = (
                nextSection: OrganizationSettingsSectionId
              ) => {
                setPendingRevokeMemberId(null);
                setPendingRevokeInviteId(null);
                if (nextSection === 'team') {
                  setActiveTab('team');
                  setSettingsSectionOverride({ tab: 'team', section: 'team' });
                } else if (nextSection === 'verification') {
                  setActiveTab('verification');
                  setSettingsSectionOverride({
                    tab: 'verification',
                    section: 'verification',
                  });
                } else if (nextSection === 'activity') {
                  setActiveTab('activity');
                  setSettingsSectionOverride({
                    tab: 'activity',
                    section: 'activity',
                  });
                } else if (canManageOrgSettings) {
                  setActiveTab('settings');
                  setSettingsSectionOverride({
                    tab: 'settings',
                    section: nextSection,
                  });
                } else {
                  setSettingsSectionOverride({
                    tab: activeTab,
                    section: nextSection,
                  });
                }
              };

              const visibleSections = ORGANIZATION_SETTINGS_SECTIONS.filter(
                (sec) => {
                  if (sec.id === 'team' || sec.id === 'invitations') {
                    return canViewTeam;
                  }
                  if (sec.id === 'ownership') {
                    return canManageOrgSettings;
                  }
                  return true;
                }
              );

              const activeOwners = orgMembers.filter(
                (m) => m.role === 'organization_owner'
              );
              const activeOwnersCount = activeOwners.length;
              const actorIsOwner =
                activeMembership.role === 'organization_owner';
              const assignableRoles = getAssignableRolesForActor(
                activeMembership.role
              );
              const safeInviteRole: OrganizationMemberRole =
                assignableRoles.includes(inviteRole)
                  ? inviteRole
                  : assignableRoles[0] || 'opportunity_manager';

              const permissionMatrix = buildAuthoritativePermissionMatrix();
              const verificationSpec = getVerificationRequirementsForOrgType(
                activeOrganization.organizationType
              );
              const verificationTimeline =
                buildVerificationTimeline(activeOrganization);
              const filteredActivities = filterOrganizationActivities({
                activities,
                organizationId: activeOrganization.id,
                query: activityQuery,
              });
              const unreadNotificationsCount = orgNotifications.filter(
                (n) => !n.read
              ).length;
              const pendingInvitesCount = orgInvitations.filter(
                (i) => i.status === 'pending'
              ).length;
              const deletionAssessment =
                evaluateAccountDeletionOrganizationOwnership({
                  uid: user.uid,
                  email: user.email || '',
                  organizations: [activeOrganization],
                  memberships: orgMembers,
                });
              const isVerifiedPublicly =
                activeOrganization.verificationStatus === 'Verified' &&
                activeOrganization.organizationStatus === 'Verified';
              const publishedOppsCount = orgSubmissions.filter(
                (s) => s.workflowState === 'published'
              ).length;
              const publishedCampaignsCount = orgCampaigns.filter(
                (c) => c.status === 'Published' && c.publicVisibility
              ).length;

              const sectionCounts: Partial<
                Record<OrganizationSettingsSectionId, number>
              > = {
                team: orgMembers.length,
                invitations: pendingInvitesCount,
                activity: unreadNotificationsCount,
              };

              return (
                <div className={orgStyles.settingsShell}>
                  {/* Unified Settings Workspace Header */}
                  <section className={orgStyles.settingsHero}>
                    <div className={orgStyles.settingsHeroCopy}>
                      <span className={orgStyles.settingsHeroKicker}>
                        Organization Governance &amp; Access
                      </span>
                      <h1 className={orgStyles.settingsHeroTitle}>
                        Organization settings
                      </h1>
                      <p className={orgStyles.settingsHeroDesc}>
                        Manage teammates, invitations, authoritative role
                        permissions, verification evidence, public identity, and
                        ownership continuity for {activeOrganization.displayName}.
                      </p>
                      <div className={orgStyles.settingsHeroMeta}>
                        <span>
                          Your role:{' '}
                          <strong className="text-[var(--sw-ink)]">
                            {ORGANIZATION_ROLE_LABELS[activeMembership.role]}
                          </strong>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Verification:{' '}
                          <strong className="text-[var(--sw-accent)]">
                            {activeOrganization.verificationStatus}
                          </strong>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {activeOwnersCount}{' '}
                          {activeOwnersCount === 1
                            ? 'active owner'
                            : 'active owners'}
                        </span>
                      </div>
                    </div>
                    <div className={orgStyles.settingsHeroArtWrap}>
                      <OrgGovernanceShieldArtwork
                        isVerified={isVerifiedPublicly}
                        className={orgStyles.settingsHeroArt}
                      />
                    </div>
                  </section>

                  {/* 7-Section Unified Settings Navigation Rail */}
                  <nav
                    className={orgStyles.settingsNavRail}
                    aria-label="Organization settings sections"
                    role="tablist"
                    onKeyDown={(e) => {
                      const idx = visibleSections.findIndex(
                        (s) => s.id === activeSettingsSection
                      );
                      if (idx < 0) return;
                      let nextIdx: number | null = null;
                      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') nextIdx = (idx + 1) % visibleSections.length;
                      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') nextIdx = (idx - 1 + visibleSections.length) % visibleSections.length;
                      else if (e.key === 'Home') nextIdx = 0;
                      else if (e.key === 'End') nextIdx = visibleSections.length - 1;
                      if (nextIdx === null) return;
                      e.preventDefault();
                      handleSelectSettingsSection(visibleSections[nextIdx].id);
                      const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
                      buttons[nextIdx]?.focus();
                    }}
                  >
                    {visibleSections.map((sec) => {
                      const isActive = activeSettingsSection === sec.id;
                      const count = sectionCounts[sec.id];
                      return (
                        <button
                          key={sec.id}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          tabIndex={isActive ? 0 : -1}
                          onClick={() => handleSelectSettingsSection(sec.id)}
                          className={`${orgStyles.settingsNavBtn} ${
                            isActive ? orgStyles.settingsNavBtnActive : ''
                          }`}
                        >
                          <span>{sec.label}</span>
                          {typeof count === 'number' && count > 0 && (
                            <span className={orgStyles.settingsNavCount}>
                              ({count})
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </nav>

                  {/* SECTION 1: TEAM MEMBERS */}
                  {activeSettingsSection === 'team' && canViewTeam && (
                    <motion.section
                      key="settings-team"
                      initial={
                        prefersReducedMotion ? false : { opacity: 0, y: 8 }
                      }
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2 }}
                      className={orgStyles.settingsPanel}
                    >
                      <div className={orgStyles.settingsSectionHead}>
                        <div>
                          <h2 className={orgStyles.settingsSectionTitle}>
                            Team Members ({orgMembers.length})
                          </h2>
                          <p className={orgStyles.settingsSectionSub}>
                            Roles are strictly scoped to{' '}
                            {activeOrganization.displayName} and enforced on the
                            server. The last Organization Owner is protected
                            against removal or demotion.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => handleSelectSettingsSection('roles')}
                          >
                            <span>View Role Matrix</span>
                          </Button>
                          {canInviteMembers && (
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() =>
                                handleSelectSettingsSection('invitations')
                              }
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Invite Member</span>
                            </Button>
                          )}
                        </div>
                      </div>

                      <div className={orgStyles.memberCardList}>
                        {orgMembers.map((mem) => {
                          const caps = evaluateMemberControlCapabilities({
                            actorRole: activeMembership.role,
                            actorUid: user.uid,
                            targetMember: mem,
                            activeOwnersCount,
                          });
                          const isConfirmingRevoke =
                            pendingRevokeMemberId === mem.id;
                          return (
                            <article
                              key={mem.id}
                              className={orgStyles.memberCard}
                            >
                              <div className={orgStyles.memberCardRow}>
                                <div className={orgStyles.memberIdentity}>
                                  <div
                                    className={orgStyles.memberAvatar}
                                    aria-hidden="true"
                                  >
                                    {getMemberInitials(
                                      mem.displayName,
                                      mem.email
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <div className={orgStyles.memberNameLine}>
                                      <span>{mem.displayName}</span>
                                      {caps.isSelf && (
                                        <span className="font-mono text-xs text-[var(--sw-accent)]">
                                          (You)
                                        </span>
                                      )}
                                    </div>
                                    <div className={orgStyles.memberMetaLine}>
                                      <span>{mem.email}</span>
                                      <span aria-hidden="true"> · </span>
                                      <strong className="text-[var(--sw-ink)]">
                                        {ORGANIZATION_ROLE_LABELS[mem.role]}
                                      </strong>
                                      <span aria-hidden="true"> · </span>
                                      <span>Joined {mem.joinedAt}</span>
                                    </div>
                                  </div>
                                </div>

                                {caps.canMutateTarget ? (
                                  <div className={orgStyles.memberControls}>
                                    <SelectInput
                                      value={mem.role}
                                      onChange={(e) =>
                                        handleMemberRoleUpdate(
                                          mem.id,
                                          e.target
                                            .value as OrganizationMemberRole
                                        )
                                      }
                                      aria-label={`Change role for ${mem.email}`}
                                    >
                                      {actorIsOwner && (
                                        <>
                                          <option value="organization_owner">
                                            Organization Owner
                                          </option>
                                          <option value="organization_admin">
                                            Organization Admin
                                          </option>
                                        </>
                                      )}
                                      <option value="opportunity_manager">
                                        Opportunity Manager
                                      </option>
                                      <option value="campaign_manager">
                                        Campaign Manager
                                      </option>
                                      <option value="analyst">Analyst</option>
                                      <option value="viewer">Viewer</option>
                                    </SelectInput>
                                    <Button
                                      variant="danger"
                                      size="sm"
                                      onClick={() =>
                                        setPendingRevokeMemberId(
                                          isConfirmingRevoke ? null : mem.id
                                        )
                                      }
                                    >
                                      Remove
                                    </Button>
                                  </div>
                                ) : caps.protectedLabel ? (
                                  <span
                                    className={orgStyles.memberProtectedNote}
                                  >
                                    <Lock className="w-3.5 h-3.5" />
                                    <span>{caps.protectedLabel}</span>
                                  </span>
                                ) : null}
                              </div>

                              {/* Isolated Destructive Confirmation for Member Removal */}
                              {caps.canMutateTarget && isConfirmingRevoke && (
                                <div
                                  role="alert"
                                  className={orgStyles.inlineConfirmBar}
                                >
                                  <span>
                                    Remove{' '}
                                    <strong>{mem.displayName}</strong> (
                                    {mem.email}) from{' '}
                                    {activeOrganization.displayName}? Their
                                    personal EligibleIQ account remains intact,
                                    but workspace access ends immediately.
                                  </span>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <Button
                                      variant="secondary"
                                      size="sm"
                                      onClick={() =>
                                        setPendingRevokeMemberId(null)
                                      }
                                    >
                                      Cancel
                                    </Button>
                                    <Button
                                      variant="danger"
                                      size="sm"
                                      onClick={async () => {
                                        await handleMemberRoleUpdate(
                                          mem.id,
                                          'revoke'
                                        );
                                        setPendingRevokeMemberId(null);
                                      }}
                                    >
                                      Confirm Removal
                                    </Button>
                                  </div>
                                </div>
                              )}
                            </article>
                          );
                        })}
                      </div>
                    </motion.section>
                  )}

                  {/* SECTION 2: INVITATIONS */}
                  {activeSettingsSection === 'invitations' && canViewTeam && (
                    <motion.section
                      key="settings-invitations"
                      initial={
                        prefersReducedMotion ? false : { opacity: 0, y: 8 }
                      }
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2 }}
                      className="space-y-5"
                    >
                      {canInviteMembers && assignableRoles.length > 0 && (
                        <form
                          onSubmit={(e) =>
                            handleSendTeamInvite(e, safeInviteRole)
                          }
                          className={orgStyles.settingsPanel}
                        >
                          <div className={orgStyles.settingsSectionHead}>
                            <div>
                              <h2 className={orgStyles.settingsSectionTitle}>
                                Invite Team Member
                              </h2>
                              <p className={orgStyles.settingsSectionSub}>
                                Invitations appear inside the portal when the
                                invited user signs in with their verified email.
                                No external email is sent automatically.
                              </p>
                            </div>
                          </div>

                          <div className={orgStyles.inviteComposerGrid}>
                            <FormField label="Work Email Address" required>
                              {(fp) => (
                                <TextInput
                                  {...fp}
                                  type="email"
                                  value={inviteEmail}
                                  onChange={(e) =>
                                    setInviteEmail(e.target.value)
                                  }
                                  placeholder="colleague@organization.org"
                                />
                              )}
                            </FormField>

                            <FormField label="Assigned Role" required>
                              {(fp) => (
                                <SelectInput
                                  {...fp}
                                  value={safeInviteRole}
                                  onChange={(e) =>
                                    setInviteRole(
                                      e.target.value as OrganizationMemberRole
                                    )
                                  }
                                >
                                  {assignableRoles.map((roleKey) => (
                                    <option key={roleKey} value={roleKey}>
                                      {ORGANIZATION_ROLE_LABELS[roleKey]}
                                    </option>
                                  ))}
                                </SelectInput>
                              )}
                            </FormField>

                            <Button type="submit" variant="primary" size="sm">
                              Send Invitation
                            </Button>
                          </div>

                          <div className={orgStyles.inviteRoleHint}>
                            <strong className="text-[var(--sw-ink)]">
                              {ORGANIZATION_ROLE_LABELS[safeInviteRole]}:{' '}
                            </strong>
                            {ORGANIZATION_ROLE_DESCRIPTIONS[safeInviteRole]}
                          </div>
                        </form>
                      )}

                      <div className={orgStyles.settingsPanel}>
                        <div className={orgStyles.settingsSectionHead}>
                          <div>
                            <h2 className={orgStyles.settingsSectionTitle}>
                              Team Invitations ({orgInvitations.length})
                            </h2>
                            <p className={orgStyles.settingsSectionSub}>
                              Pending, accepted, and revoked invitations scoped
                              to {activeOrganization.displayName}.
                            </p>
                          </div>
                        </div>

                        {orgInvitations.length === 0 ? (
                          <ExperienceState
                            kind="empty"
                            variant="inline"
                            title="No invitations recorded yet"
                            description={`Pending, accepted, and revoked team invitations scoped to ${activeOrganization.displayName} will appear here.`}
                          />
                        ) : (
                          <div className={orgStyles.memberCardList}>
                            {orgInvitations.map((inv) => {
                              const canRevokeInvite =
                                inv.status === 'pending' &&
                                canInviteMembers &&
                                (actorIsOwner ||
                                  (inv.assignedRole !== 'organization_owner' &&
                                    inv.assignedRole !== 'organization_admin'));
                              const isConfirmingInviteRevoke =
                                pendingRevokeInviteId === inv.id;

                              return (
                                <article
                                  key={inv.id}
                                  className={orgStyles.memberCard}
                                >
                                  <div className={orgStyles.memberCardRow}>
                                    <div className="min-w-0">
                                      <div className={orgStyles.memberNameLine}>
                                        <span>{inv.invitedEmail}</span>
                                        <span className="text-xs font-semibold text-[var(--sw-accent)]">
                                          {
                                            ORGANIZATION_ROLE_LABELS[
                                              inv.assignedRole
                                            ]
                                          }
                                        </span>
                                      </div>
                                      <div className={orgStyles.memberMetaLine}>
                                        <span>Status: {inv.status}</span>
                                        <span aria-hidden="true"> · </span>
                                        <span>Expires {inv.expiresAt}</span>
                                      </div>
                                    </div>

                                    {canRevokeInvite && (
                                      <Button
                                        variant="danger"
                                        size="sm"
                                        onClick={() =>
                                          setPendingRevokeInviteId(
                                            isConfirmingInviteRevoke
                                              ? null
                                              : inv.id
                                          )
                                        }
                                      >
                                        Revoke
                                      </Button>
                                    )}
                                  </div>

                                  {canRevokeInvite &&
                                    isConfirmingInviteRevoke && (
                                      <div
                                        role="alert"
                                        className={orgStyles.inlineConfirmBar}
                                      >
                                        <span>
                                          Revoke the pending{' '}
                                          <strong>
                                            {
                                              ORGANIZATION_ROLE_LABELS[
                                                inv.assignedRole
                                              ]
                                            }
                                          </strong>{' '}
                                          invitation for{' '}
                                          <strong>{inv.invitedEmail}</strong>?
                                        </span>
                                        <div className="flex items-center gap-2 shrink-0">
                                          <Button
                                            variant="secondary"
                                            size="sm"
                                            onClick={() =>
                                              setPendingRevokeInviteId(null)
                                            }
                                          >
                                            Cancel
                                          </Button>
                                          <Button
                                            variant="danger"
                                            size="sm"
                                            onClick={async () => {
                                              await handleRevokeInvitation(inv);
                                              setPendingRevokeInviteId(null);
                                            }}
                                          >
                                            Confirm Revoke
                                          </Button>
                                        </div>
                                      </div>
                                    )}
                                </article>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </motion.section>
                  )}

                  {/* SECTION 3: AUTHORITATIVE ROLES & PERMISSIONS MATRIX */}
                  {activeSettingsSection === 'roles' && (
                    <motion.section
                      key="settings-roles"
                      initial={
                        prefersReducedMotion ? false : { opacity: 0, y: 8 }
                      }
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2 }}
                      className={orgStyles.settingsPanel}
                    >
                      <div className={orgStyles.settingsSectionHead}>
                        <div>
                          <h2 className={orgStyles.settingsSectionTitle}>
                            Roles &amp; Permissions Matrix
                          </h2>
                          <p className={orgStyles.settingsSectionSub}>
                            Derived directly from server-enforced RBAC rules.
                            Organization roles never grant EligibleIQ platform
                            administrator access or bypass opportunity and
                            campaign moderation.
                          </p>
                        </div>
                      </div>

                      <div className={orgStyles.roleCardsGrid}>
                        {ORGANIZATION_ROLES_ORDERED.map((roleKey) => {
                          const summary = getRoleCapabilitySummary(roleKey);
                          const isCurrent = activeMembership.role === roleKey;
                          return (
                            <article
                              key={roleKey}
                              className={`${orgStyles.roleSummaryCard} ${
                                isCurrent
                                  ? orgStyles.roleSummaryCardCurrent
                                  : ''
                              }`}
                            >
                              <div className={orgStyles.roleSummaryTop}>
                                <span className={orgStyles.roleSummaryTitle}>
                                  {summary.label}
                                  {isCurrent ? ' (Your Role)' : ''}
                                </span>
                                <span className={orgStyles.roleSummaryCount}>
                                  {summary.grantedCount}/
                                  {summary.totalPermissions}
                                </span>
                              </div>
                              <p className={orgStyles.roleSummaryDesc}>
                                {summary.description}
                              </p>
                            </article>
                          );
                        })}
                      </div>

                      <p className={orgStyles.tableScrollHint}>
                        Swipe horizontally to inspect permissions across all
                        organization roles.
                      </p>
                      <div className={orgStyles.settingsMatrixWrap}>
                        <table
                          className={orgStyles.settingsMatrixTable}
                          aria-label="Organization role permissions matrix"
                        >
                          <thead>
                            <tr>
                              <th scope="col">Capability</th>
                              {ORGANIZATION_ROLES_ORDERED.map((roleKey) => (
                                <th
                                  key={roleKey}
                                  scope="col"
                                  className={
                                    activeMembership.role === roleKey
                                      ? orgStyles.settingsMatrixColCurrent
                                      : ''
                                  }
                                >
                                  {ORGANIZATION_ROLE_SHORT_LABELS[roleKey]}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {permissionMatrix.map((group) => (
                              <React.Fragment key={group.id}>
                                <tr className={orgStyles.settingsMatrixGroupRow}>
                                  <td
                                    colSpan={
                                      ORGANIZATION_ROLES_ORDERED.length + 1
                                    }
                                  >
                                    {group.title}
                                  </td>
                                </tr>
                                {group.rows.map((row) => (
                                  <tr key={row.permission}>
                                    <td>
                                      <span
                                        className={
                                          orgStyles.settingsMatrixPermTitle
                                        }
                                      >
                                        {row.label}
                                      </span>
                                      <span
                                        className={
                                          orgStyles.settingsMatrixPermNote
                                        }
                                      >
                                        {row.scopeNote}
                                      </span>
                                    </td>
                                    {ORGANIZATION_ROLES_ORDERED.map(
                                      (roleKey) => {
                                        const allowed =
                                          row.grantedByRole[roleKey];
                                        return (
                                          <td
                                            key={roleKey}
                                            className={
                                              activeMembership.role === roleKey
                                                ? orgStyles.settingsMatrixColCurrent
                                                : ''
                                            }
                                          >
                                            {allowed ? (
                                              <span
                                                className={
                                                  orgStyles.matrixAllowIcon
                                                }
                                                aria-label={`${ORGANIZATION_ROLE_LABELS[roleKey]}: allowed`}
                                                title="Allowed"
                                              >
                                                <Check className="w-3.5 h-3.5" />
                                              </span>
                                            ) : (
                                              <span
                                                className={
                                                  orgStyles.matrixDenyMark
                                                }
                                                aria-label={`${ORGANIZATION_ROLE_LABELS[roleKey]}: not allowed`}
                                                title="Not allowed"
                                              >
                                                -
                                              </span>
                                            )}
                                          </td>
                                        );
                                      }
                                    )}
                                  </tr>
                                ))}
                              </React.Fragment>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </motion.section>
                  )}

                  {/* SECTION 4: VERIFICATION TIMELINE, EVIDENCE GUIDANCE & PRIVATE VAULT */}
                  {activeSettingsSection === 'verification' && (
                    <motion.section
                      key="settings-verification"
                      initial={
                        prefersReducedMotion ? false : { opacity: 0, y: 8 }
                      }
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2 }}
                      className="space-y-5"
                    >
                      {/* Verification Status & Visual Timeline */}
                      <div className={orgStyles.settingsPanel}>
                        <div className={orgStyles.settingsSectionHead}>
                          <div className="space-y-1">
                            <div className="text-xs font-semibold text-[var(--sw-accent)]">
                              Verification Status:{' '}
                              {activeOrganization.verificationStatus}
                            </div>
                            <h2 className={orgStyles.settingsSectionTitle}>
                              {verifInfo.headline}
                            </h2>
                            <p className={orgStyles.settingsSectionSub}>
                              {verifInfo.description}
                            </p>
                          </div>
                          <OrgVerificationSealArtwork className="w-16 h-16 shrink-0" />
                        </div>

                        {activeOrganization.verificationDecisionReason && (
                          <div className={orgStyles.campaignFeedbackNote}>
                            <strong>Moderator Decision Note: </strong>
                            {activeOrganization.verificationDecisionReason}
                          </div>
                        )}

                        <div
                          className={orgStyles.verifTimelineGrid}
                          aria-label="Verification status timeline"
                        >
                          {verificationTimeline.map((stage) => {
                            const stageClass =
                              stage.state === 'completed'
                                ? orgStyles.verifStageCompleted
                                : stage.state === 'current'
                                  ? orgStyles.verifStageCurrent
                                  : stage.state === 'attention'
                                    ? orgStyles.verifStageAttention
                                    : '';
                            return (
                              <article
                                key={stage.id}
                                className={`${orgStyles.verifStageCard} ${stageClass}`}
                              >
                                <span className={orgStyles.verifStageKicker}>
                                  {stage.stepNumber}.{' '}
                                  {stage.state === 'completed'
                                    ? 'Completed'
                                    : stage.state === 'current'
                                      ? 'Current Stage'
                                      : stage.state === 'attention'
                                        ? 'Attention Needed'
                                        : 'Pending'}
                                </span>
                                <h3 className={orgStyles.verifStageTitle}>
                                  {stage.title}
                                </h3>
                                <p className={orgStyles.verifStageDetail}>
                                  {stage.detail}
                                </p>
                                {stage.recordedTimestamp && (
                                  <span className={orgStyles.verifStageTime}>
                                    {stage.recordedTimestamp}
                                  </span>
                                )}
                              </article>
                            );
                          })}
                        </div>

                        {/* Organization-Type Verification Evidence Guidance */}
                        <div className="space-y-3 pt-2">
                          <h3 className="font-display font-bold text-sm text-[var(--sw-ink)] m-0">
                            Evidence Requirements for{' '}
                            {activeOrganization.organizationType}
                          </h3>
                          <div className={orgStyles.evidenceSpecGrid}>
                            <div className={orgStyles.evidenceSpecItem}>
                              <span className={orgStyles.evidenceSpecLabel}>
                                Registration Identifier
                              </span>
                              <span className={orgStyles.evidenceSpecValue}>
                                {verificationSpec.registrationLabel} (
                                {verificationSpec.registrationRequired
                                  ? 'Required'
                                  : 'Optional'}
                                )
                              </span>
                            </div>
                            <div className={orgStyles.evidenceSpecItem}>
                              <span className={orgStyles.evidenceSpecLabel}>
                                Official Domain
                              </span>
                              <span className={orgStyles.evidenceSpecValue}>
                                {verificationSpec.expectedDomainHint}
                              </span>
                            </div>
                            <div className={orgStyles.evidenceSpecItem}>
                              <span className={orgStyles.evidenceSpecLabel}>
                                Proof of Authority
                              </span>
                              <span className={orgStyles.evidenceSpecValue}>
                                {verificationSpec.authorityProofLabel}
                              </span>
                            </div>
                            <div className={orgStyles.evidenceSpecItem}>
                              <span className={orgStyles.evidenceSpecLabel}>
                                Supporting Evidence
                              </span>
                              <span className={orgStyles.evidenceSpecValue}>
                                {verificationSpec.supportingDocHint}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Submit / Respond to Verification Request */}
                      {canSubmitVerification && (
                        <form
                          onSubmit={handleSubmitVerificationResponse}
                          className={orgStyles.settingsPanel}
                        >
                          <div className={orgStyles.settingsSectionHead}>
                            <div>
                              <h2 className={orgStyles.settingsSectionTitle}>
                                Submit or Update Verification Response
                              </h2>
                              <p className={orgStyles.settingsSectionSub}>
                                Send authority details or clarification directly
                                to EligibleIQ moderators. Organizations cannot
                                self-verify.
                              </p>
                            </div>
                          </div>

                          <FormField
                            label="Proof of Authority Summary"
                            required
                          >
                            {(fp) => (
                              <TextareaInput
                                {...fp}
                                rows={2}
                                value={verifAuthorityText}
                                onChange={(e) =>
                                  setVerifAuthorityText(e.target.value)
                                }
                                placeholder="Summarize your representative authorization or official registry reference"
                              />
                            )}
                          </FormField>

                          <FormField
                            label="Clarification / Additional Verification Notes"
                            required
                          >
                            {(fp) => (
                              <TextareaInput
                                {...fp}
                                rows={2}
                                value={verifResponseText}
                                onChange={(e) =>
                                  setVerifResponseText(e.target.value)
                                }
                                placeholder="Provide requested clarification or official reference links..."
                              />
                            )}
                          </FormField>

                          <div className="flex justify-end">
                            <Button type="submit" variant="primary" size="sm">
                              Submit Verification Update
                            </Button>
                          </div>
                        </form>
                      )}

                      {/* Progressive Disclosure: Private Verification Document Vault */}
                      <details className={orgStyles.settingsDisclosure}>
                        <summary className={orgStyles.settingsDisclosureSummary}>
                          <span>
                            Private Verification Document Vault (
                            {orgDocs.length} recorded)
                          </span>
                          <ChevronDown className="w-4 h-4 text-[var(--sw-muted)]" />
                        </summary>
                        <div className={orgStyles.settingsDisclosureBody}>
                          <div className="text-xs text-[var(--sw-muted)] space-y-1">
                            <strong className="text-[var(--sw-ink)] block">
                              {storageCapability.storageModeLabel}
                            </strong>
                            <p className="m-0">
                              {storageCapability.honestDisclosure}
                            </p>
                          </div>

                          {canSubmitVerification && (
                            <form
                              onSubmit={handleAddVerificationDoc}
                              className="grid grid-cols-1 sm:grid-cols-3 gap-3"
                            >
                              <TextInput
                                value={docForm.fileName}
                                onChange={(e) =>
                                  setDocForm((p) => ({
                                    ...p,
                                    fileName: e.target.value,
                                  }))
                                }
                                placeholder="e.g. Authorization_Letter.pdf"
                              />
                              <SelectInput
                                value={docForm.documentCategory}
                                onChange={(e) =>
                                  setDocForm((p) => ({
                                    ...p,
                                    documentCategory: e.target
                                      .value as OrganizationVerificationDocument['documentCategory'],
                                  }))
                                }
                              >
                                <option value="Authorization Letter">
                                  Authorization Letter
                                </option>
                                <option value="Registration Certificate">
                                  Registration Certificate
                                </option>
                                <option value="Institutional Affiliation">
                                  Institutional Affiliation
                                </option>
                                <option value="Official Circular">
                                  Official Circular
                                </option>
                              </SelectInput>
                              <TextInput
                                value={docForm.referenceCodeOrSummary}
                                onChange={(e) =>
                                  setDocForm((p) => ({
                                    ...p,
                                    referenceCodeOrSummary: e.target.value,
                                  }))
                                }
                                placeholder="Document ID / Circular Reference"
                              />
                              <div className="sm:col-span-3 flex justify-end">
                                <Button
                                  type="submit"
                                  variant="secondary"
                                  size="sm"
                                >
                                  Record Verification Document Reference
                                </Button>
                              </div>
                            </form>
                          )}

                          {orgDocs.length > 0 ? (
                            <div className="space-y-2">
                              {orgDocs.map((d) => (
                                <div
                                  key={d.id}
                                  className="support-soft-panel p-3 text-xs flex flex-wrap items-center justify-between gap-2"
                                >
                                  <span>
                                    <strong>{d.fileName}</strong> (
                                    {d.documentCategory}) ·{' '}
                                    {d.referenceCodeOrSummary}
                                  </span>
                                  <span className="font-mono text-[11px] text-[var(--sw-muted)] tabular-nums">
                                    Private · Recorded {d.uploadedAt}
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-xs text-[var(--sw-muted)] m-0">
                              No private document metadata records are stored
                              for this organization yet.
                            </p>
                          )}
                        </div>
                      </details>
                    </motion.section>
                  )}

                  {/* SECTION 5: PUBLIC IDENTITY */}
                  {activeSettingsSection === 'identity' && (
                    <motion.section
                      key="settings-identity"
                      initial={
                        prefersReducedMotion ? false : { opacity: 0, y: 8 }
                      }
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2 }}
                      className={orgStyles.settingsPanel}
                    >
                      <div className={orgStyles.settingsSectionHead}>
                        <div>
                          <h2 className={orgStyles.settingsSectionTitle}>
                            Public Identity &amp; Trust Signals
                          </h2>
                          <p className={orgStyles.settingsSectionSub}>
                            Students see only public organization identity,
                            verified status when approved, and published
                            opportunities or campaigns. Private registration
                            identifiers and representative emails stay private.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setShowPublicProfilePreview(true)}
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Preview Public Profile</span>
                          </Button>
                          {canEditProfile && (
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => setActiveTab('profile')}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Edit Public Profile</span>
                            </Button>
                          )}
                        </div>
                      </div>

                      <div className={orgStyles.settingsFactGrid}>
                        <div className={orgStyles.settingsFactBox}>
                          <span className={orgStyles.settingsFactLabel}>
                            Display Name
                          </span>
                          <span className={orgStyles.settingsFactValue}>
                            {activeOrganization.displayName}
                          </span>
                        </div>
                        <div className={orgStyles.settingsFactBox}>
                          <span className={orgStyles.settingsFactLabel}>
                            Public Profile Path
                          </span>
                          <span className="font-mono text-xs font-semibold text-[var(--sw-ink)]">
                            /organizations/{activeOrganization.slug}
                          </span>
                        </div>
                        <div className={orgStyles.settingsFactBox}>
                          <span className={orgStyles.settingsFactLabel}>
                            Official Website
                          </span>
                          <span className={orgStyles.settingsFactValue}>
                            {activeOrganization.officialWebsite ||
                              'Not recorded'}
                          </span>
                        </div>
                        <div className={orgStyles.settingsFactBox}>
                          <span className={orgStyles.settingsFactLabel}>
                            Verified Badge Visibility
                          </span>
                          <span className={orgStyles.settingsFactValue}>
                            {isVerifiedPublicly
                              ? 'Shown (Verified Organization)'
                              : `Hidden (${activeOrganization.verificationStatus})`}
                          </span>
                        </div>
                        <div className={orgStyles.settingsFactBox}>
                          <span className={orgStyles.settingsFactLabel}>
                            Public Contact Information
                          </span>
                          <span className={orgStyles.settingsFactValue}>
                            {activeOrganization.publicContactInfo ||
                              'Not specified'}
                          </span>
                        </div>
                        <div className={orgStyles.settingsFactBox}>
                          <span className={orgStyles.settingsFactLabel}>
                            Live Public Footprint
                          </span>
                          <span className={orgStyles.settingsFactValue}>
                            {publishedOppsCount} published{' '}
                            {publishedOppsCount === 1
                              ? 'opportunity'
                              : 'opportunities'}{' '}
                            · {publishedCampaignsCount} approved{' '}
                            {publishedCampaignsCount === 1
                              ? 'campaign'
                              : 'campaigns'}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--sw-border)] text-xs text-[var(--sw-muted)]">
                        <span>
                          Updating legal name or official domain automatically
                          returns verification status to{' '}
                          <strong className="text-[var(--sw-ink)]">
                            Pending Verification
                          </strong>{' '}
                          for moderator review.
                        </span>
                        {isVerifiedPublicly && (
                          <Link
                            href={`/organizations/${activeOrganization.slug}`}
                            className="inline-flex items-center gap-1 font-semibold text-[var(--sw-accent)] hover:underline whitespace-nowrap"
                          >
                            <span>Open Live Profile</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </Link>
                        )}
                      </div>
                    </motion.section>
                  )}

                  {/* SECTION 6: ACTIVITY HISTORY & NOTIFICATIONS */}
                  {activeSettingsSection === 'activity' && (
                    <motion.section
                      key="settings-activity"
                      initial={
                        prefersReducedMotion ? false : { opacity: 0, y: 8 }
                      }
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2 }}
                      className="space-y-5"
                    >
                      <div className={orgStyles.settingsPanel}>
                        <div className={orgStyles.settingsSectionHead}>
                          <div>
                            <h2 className={orgStyles.settingsSectionTitle}>
                              Organization Notifications (
                              {orgNotifications.length})
                            </h2>
                            <p className={orgStyles.settingsSectionSub}>
                              Review moderation updates, team changes, and
                              verification alerts scoped to this workspace.
                            </p>
                          </div>
                          {orgNotifications.length > 0 && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                const next = notifications.map((n) =>
                                  n.organizationId === activeOrganization.id
                                    ? { ...n, read: true }
                                    : n
                                );
                                setNotifications(next);
                              }}
                            >
                              Mark All Read
                            </Button>
                          )}
                        </div>

                        {orgNotifications.length === 0 ? (
                          <p
                            role="status"
                            className="text-sm text-[var(--sw-muted)] m-0"
                          >
                            No organization notifications recorded yet.
                          </p>
                        ) : (
                          <div className="space-y-2.5">
                            {orgNotifications.map((n) => (
                              <div
                                key={n.id}
                                className="support-soft-panel p-4 flex items-center justify-between gap-4 text-xs"
                              >
                                <div className="space-y-1 min-w-0">
                                  <div className="font-semibold text-[var(--sw-ink)]">
                                    {n.title}{' '}
                                    {!n.read && (
                                      <span className="text-[var(--sw-accent)]">
                                        (Unread)
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[var(--sw-muted)] m-0">
                                    {n.message}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setActiveTab(n.deepLinkTab)}
                                  className="text-xs font-semibold text-[var(--sw-accent)] underline shrink-0 cursor-pointer whitespace-nowrap"
                                >
                                  Open →
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className={orgStyles.settingsPanel}>
                        <div className={orgStyles.settingsSectionHead}>
                          <div>
                            <h2 className={orgStyles.settingsSectionTitle}>
                              Activity History ({filteredActivities.length})
                            </h2>
                            <p className={orgStyles.settingsSectionSub}>
                              Tenant-isolated audit trail of genuine workspace
                              events.
                            </p>
                          </div>
                          <div className={orgStyles.campaignSearchWrap}>
                            <Search className={orgStyles.campaignSearchIcon} />
                            <input
                              type="search"
                              value={activityQuery}
                              onChange={(e) => setActivityQuery(e.target.value)}
                              placeholder="Filter activity by action or actor..."
                              aria-label="Filter organization activity history"
                              className={orgStyles.campaignSearchInput}
                            />
                          </div>
                        </div>

                        {filteredActivities.length === 0 ? (
                          <p
                            role="status"
                            className="text-sm text-[var(--sw-muted)] m-0"
                          >
                            {orgActivities.length === 0
                              ? 'No activity events recorded yet.'
                              : 'No activity events match your search.'}
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {filteredActivities.map((act) => (
                              <div
                                key={act.id}
                                className="support-soft-panel p-3.5 text-xs space-y-1"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-semibold text-[var(--sw-ink)]">
                                    {act.title}
                                  </span>
                                  <span className="font-mono text-[11px] text-[var(--sw-muted)] tabular-nums">
                                    {act.timestamp}
                                  </span>
                                </div>
                                <div className="text-[var(--sw-muted)]">
                                  {act.details} · Actor: {act.actorEmail}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </motion.section>
                  )}

                  {/* SECTION 7: ORGANIZATION OWNERSHIP & CONTINUITY SAFEGUARDS */}
                  {activeSettingsSection === 'ownership' &&
                    canManageOrgSettings && (
                      <motion.section
                        key="settings-ownership"
                        initial={
                          prefersReducedMotion ? false : { opacity: 0, y: 8 }
                        }
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2 }}
                        className="space-y-5"
                      >
                        <div className={orgStyles.settingsPanel}>
                          <div className={orgStyles.settingsSectionHead}>
                            <div>
                              <h2 className={orgStyles.settingsSectionTitle}>
                                Organization Ownership &amp; Continuity
                              </h2>
                              <p className={orgStyles.settingsSectionSub}>
                                Maintain at least two Organization Owners to
                                prevent lockout if a primary representative
                                changes roles or deletes their personal account.
                              </p>
                            </div>
                            {actorIsOwner && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() =>
                                  handleSelectSettingsSection('team')
                                }
                              >
                                <Users className="w-3.5 h-3.5" />
                                <span>Manage Owners in Team</span>
                              </Button>
                            )}
                          </div>

                          <div className={orgStyles.settingsFactGrid}>
                            <div className={orgStyles.settingsFactBox}>
                              <span className={orgStyles.settingsFactLabel}>
                                Active Organization Owners
                              </span>
                              <span className={orgStyles.settingsFactValue}>
                                {activeOwnersCount}{' '}
                                {activeOwnersCount <= 1
                                  ? '- Last Owner Protected'
                                  : '- Continuity Redundancy Active'}
                              </span>
                            </div>
                            <div className={orgStyles.settingsFactBox}>
                              <span className={orgStyles.settingsFactLabel}>
                                Personal Account Deletion Check
                              </span>
                              <span className={orgStyles.settingsFactValue}>
                                {deletionAssessment.canProceedWithDeletion
                                  ? 'No ownership blocker on your account'
                                  : 'Blocked until a co-owner is assigned'}
                              </span>
                            </div>
                          </div>

                          <div className="space-y-2">
                            <h3 className="font-display font-bold text-xs text-[var(--sw-muted)] uppercase tracking-wider m-0">
                              Current Organization Owners
                            </h3>
                            <div className={orgStyles.memberCardList}>
                              {activeOwners.map((owner) => (
                                <div
                                  key={owner.id}
                                  className={orgStyles.memberCard}
                                >
                                  <div className={orgStyles.memberCardRow}>
                                    <div className={orgStyles.memberIdentity}>
                                      <div
                                        className={orgStyles.memberAvatar}
                                        aria-hidden="true"
                                      >
                                        {getMemberInitials(
                                          owner.displayName,
                                          owner.email
                                        )}
                                      </div>
                                      <div className="min-w-0">
                                        <div
                                          className={orgStyles.memberNameLine}
                                        >
                                          <span>{owner.displayName}</span>
                                          {owner.uid === user.uid && (
                                            <span className="font-mono text-xs text-[var(--sw-accent)]">
                                              (You)
                                            </span>
                                          )}
                                        </div>
                                        <div
                                          className={orgStyles.memberMetaLine}
                                        >
                                          {owner.email} · Joined {owner.joinedAt}
                                        </div>
                                      </div>
                                    </div>
                                    {activeOwnersCount <= 1 && (
                                      <span
                                        className={orgStyles.memberProtectedNote}
                                      >
                                        <Lock className="w-3.5 h-3.5" />
                                        <span>Last Owner Protected</span>
                                      </span>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>

                          {/* Progressive Disclosure: Advanced Tenant & Isolation Architecture */}
                          <details className={orgStyles.settingsDisclosure}>
                            <summary
                              className={orgStyles.settingsDisclosureSummary}
                            >
                              <span>
                                Advanced Tenant Isolation &amp; Canonical
                                Identifiers
                              </span>
                              <ChevronDown className="w-4 h-4 text-[var(--sw-muted)]" />
                            </summary>
                            <div className={orgStyles.settingsDisclosureBody}>
                              <div className="space-y-2.5 text-xs text-[var(--sw-muted)]">
                                <p className="m-0">
                                  <strong className="text-[var(--sw-ink)]">
                                    Canonical Organization ID:{' '}
                                  </strong>
                                  <code className="font-mono">
                                    {activeOrganization.id}
                                  </code>
                                </p>
                                <p className="m-0">
                                  <strong className="text-[var(--sw-ink)]">
                                    Multi-Tenant Isolation Guarantee:{' '}
                                  </strong>
                                  All submissions, verification metadata,
                                  campaigns, notifications, and team memberships
                                  are strictly isolated to{' '}
                                  <code className="font-mono">
                                    {activeOrganization.id}
                                  </code>{' '}
                                  and verified server-side on every request.
                                </p>
                                <p className="m-0">
                                  <strong className="text-[var(--sw-ink)]">
                                    Private Verification Boundary:{' '}
                                  </strong>
                                  {storageCapability.storageModeLabel} -
                                  verification evidence is never exposed on
                                  public organization or campaign routes.
                                </p>
                              </div>
                            </div>
                          </details>
                        </div>

                        {/* Clearly Isolated Security-Sensitive & Destructive Safeguards Zone */}
                        <div className={orgStyles.settingsDangerZone}>
                          <h3 className={orgStyles.settingsDangerTitle}>
                            <ShieldAlert className="w-4 h-4 shrink-0" />
                            <span>
                              Security-Sensitive &amp; Account Deletion
                              Safeguards
                            </span>
                          </h3>
                          <p className={orgStyles.settingsDangerBody}>
                            Organization records are institutional assets and
                            never disappear when an individual team member
                            leaves. Server-side safeguards prevent accidental
                            lockout or orphaned workspaces.
                          </p>

                          <div className={orgStyles.settingsDangerRuleList}>
                            <div className={orgStyles.settingsDangerRuleItem}>
                              <span
                                className={orgStyles.settingsDangerRuleTitle}
                              >
                                Last-Owner Protection
                              </span>
                              <p className={orgStyles.settingsDangerRuleText}>
                                The final active Organization Owner cannot be
                                demoted or removed. Promote another active
                                member or invite a co-owner first.
                              </p>
                            </div>
                            <div className={orgStyles.settingsDangerRuleItem}>
                              <span
                                className={orgStyles.settingsDangerRuleTitle}
                              >
                                Personal Account Deletion Safeguard
                              </span>
                              <p className={orgStyles.settingsDangerRuleText}>
                                {deletionAssessment.blockingOrganizations
                                  .length > 0
                                  ? deletionAssessment
                                      .blockingOrganizations[0].reason
                                  : 'If you delete your personal EligibleIQ account, only your personal membership is revoked while this organization and its published history remain intact.'}
                              </p>
                            </div>
                          </div>
                        </div>
                      </motion.section>
                    )}
                </div>
              );
            })()}
        </main>
      </div>

      {/* Public Profile Preview Modal (D05.06 — strictly sanitized student-facing view) */}
      <AccessibleModal
        isOpen={showPublicProfilePreview}
        onClose={() => setShowPublicProfilePreview(false)}
        title="Public Organization Profile Preview (Student-Facing)"
      >
        {(() => {
          const modalPreview = buildSanitizedLiveProfilePreview({
            organization: activeOrganization,
            draft: profileDraft,
            orgSubmissions,
            orgCampaigns,
          });
          return (
            <div className={orgStyles.publicPreviewWrap}>
              <div className={orgStyles.profilePreviewFrame}>
                <div className={orgStyles.profilePreviewMiniBanner}>
                  <OrgProfileBannerArtwork
                    organizationType={modalPreview.organizationType}
                    isVerified={modalPreview.isVerifiedBadgeVisible}
                  />
                </div>
                <div className={orgStyles.profilePreviewBody}>
                  <OrgLogoEmblem
                    displayName={modalPreview.displayName}
                    logoUrl={modalPreview.logoUrl}
                    initials={getOrganizationInitials(modalPreview.displayName)}
                    className={orgStyles.profilePreviewLogo}
                  />
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className={orgStyles.profilePreviewName}>
                        {modalPreview.displayName}
                      </span>
                      {modalPreview.isVerifiedBadgeVisible ? (
                        <span className={orgStyles.verifiedCrest}>
                          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                          <span>Verified Organization</span>
                        </span>
                      ) : modalPreview.willTriggerReverification ? (
                        <span className={orgStyles.reverifyCrest}>
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>Re-verification Required on Save</span>
                        </span>
                      ) : (
                        <span className={orgStyles.unverifiedCrest}>
                          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Verified Badge Hidden (
                            {activeOrganization.verificationStatus})
                          </span>
                        </span>
                      )}
                    </div>
                    <div className={orgStyles.profilePreviewMeta}>
                      {[
                        modalPreview.organizationType,
                        modalPreview.industryDomain,
                        modalPreview.publicLocation,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>

                  <p className={orgStyles.profilePreviewDesc}>
                    {modalPreview.description ||
                      'No public description entered yet.'}
                  </p>

                  <div className={orgStyles.profilePreviewFacts}>
                    <div className={orgStyles.profilePreviewFactLine}>
                      <span className={orgStyles.profilePreviewFactKey}>
                        Official Website
                      </span>
                      <span className={orgStyles.profilePreviewFactVal}>
                        {modalPreview.websiteHost || 'Not provided'}
                      </span>
                    </div>
                    <div className={orgStyles.profilePreviewFactLine}>
                      <span className={orgStyles.profilePreviewFactKey}>
                        Public Contact
                      </span>
                      <span className={orgStyles.profilePreviewFactVal}>
                        {modalPreview.publicContactInfo || 'Not provided'}
                      </span>
                    </div>
                    <div className={orgStyles.profilePreviewFactLine}>
                      <span className={orgStyles.profilePreviewFactKey}>
                        Visible Listings &amp; Campaigns
                      </span>
                      <span className={orgStyles.profilePreviewFactVal}>
                        {modalPreview.publishedOpportunities.length} published
                        opportunities · {modalPreview.publishedCampaigns.length}{' '}
                        approved campaigns
                      </span>
                    </div>
                  </div>

                  <div className={orgStyles.publicPreviewPrivacy}>
                    <strong className="text-[var(--sw-ink)]">
                      Private / Verification-Only Fields Hidden:{' '}
                    </strong>
                    Registration identifiers, representative work email &amp;
                    phone, verification documents, internal reviewer notes, and
                    unpublished draft/pending listings.
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                {activeOrganization.verificationStatus === 'Verified' &&
                  activeOrganization.organizationStatus === 'Verified' && (
                    <Link
                      href={`/organizations/${encodeURIComponent(activeOrganization.slug)}`}
                      className={orgStyles.manageLiveLink}
                    >
                      <ExternalLink className="w-4 h-4" />
                      Open Live Profile
                    </Link>
                  )}
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setShowPublicProfilePreview(false)}
                >
                  Close Preview
                </Button>
              </div>
            </div>
          );
        })()}
      </AccessibleModal>

      {/* Public Listing Preview Modal (D05.05 — strictly sanitized student-facing view) */}
      <AccessibleModal
        isOpen={Boolean(previewingSubmission && publicListingPreview)}
        onClose={() => setPreviewingSubmission(null)}
        title="Public Opportunity Listing Preview (Student-Facing)"
      >
        {previewingSubmission && publicListingPreview && (
          <div
            className={orgStyles.publicPreviewWrap}
            data-testid="d05-public-listing-preview-modal"
          >
            <div className={orgStyles.publicPreviewBanner}>
              <span>{publicListingPreview.publicationBadge}</span>
              <span>
                {publicListingPreview.organizationVerified
                  ? 'Verified partner badge shown'
                  : `Partner badge hidden (${activeOrganization.verificationStatus})`}
              </span>
            </div>

            <div className={orgStyles.publicPreviewCard}>
              <div className="flex items-start gap-3">
                <div className={orgStyles.manageCategoryArt}>
                  <OrgOpportunityCategoryArtwork
                    category={publicListingPreview.category}
                  />
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="text-xs font-semibold text-[var(--sw-muted)]">
                    {publicListingPreview.organizationName} ·{' '}
                    {publicListingPreview.category}
                    {publicListingPreview.classification
                      ? ` · ${publicListingPreview.classification}`
                      : ''}
                  </div>
                  <h3 className="font-display font-bold text-lg text-[var(--sw-ink)] leading-snug">
                    {publicListingPreview.title || 'Untitled opportunity'}
                  </h3>
                </div>
              </div>

              {publicListingPreview.summary && (
                <p className="text-sm text-[var(--sw-ink)] leading-relaxed m-0">
                  {publicListingPreview.summary}
                </p>
              )}

              <div className={orgStyles.publicPreviewGrid}>
                <div className={orgStyles.publicPreviewFact}>
                  <span className={orgStyles.publicPreviewFactLabel}>
                    Deadline
                  </span>
                  <span className={orgStyles.publicPreviewFactValue}>
                    {publicListingPreview.deadline || 'Not provided'}
                    {publicListingPreview.deadlineType
                      ? ` (${publicListingPreview.deadlineType})`
                      : ''}
                  </span>
                </div>

                <div className={orgStyles.publicPreviewFact}>
                  <span className={orgStyles.publicPreviewFactLabel}>
                    Work Mode &amp; Location
                  </span>
                  <span className={orgStyles.publicPreviewFactValue}>
                    {[
                      publicListingPreview.workMode,
                      publicListingPreview.location,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'Not provided'}
                  </span>
                </div>

                {publicListingPreview.compensation && (
                  <div className={orgStyles.publicPreviewFact}>
                    <span className={orgStyles.publicPreviewFactLabel}>
                      Compensation
                    </span>
                    <span className={orgStyles.publicPreviewFactValue}>
                      {publicListingPreview.compensation}
                      {publicListingPreview.compensationType
                        ? ` · ${publicListingPreview.compensationType}`
                        : ''}
                    </span>
                  </div>
                )}

                {publicListingPreview.applicationFee && (
                  <div className={orgStyles.publicPreviewFact}>
                    <span className={orgStyles.publicPreviewFactLabel}>
                      Application Fee
                    </span>
                    <span className={orgStyles.publicPreviewFactValue}>
                      {publicListingPreview.applicationFee}
                    </span>
                  </div>
                )}

                {publicListingPreview.assessmentDate && (
                  <div className={orgStyles.publicPreviewFact}>
                    <span className={orgStyles.publicPreviewFactLabel}>
                      Assessment Date
                    </span>
                    <span className={orgStyles.publicPreviewFactValue}>
                      {publicListingPreview.assessmentDate}
                    </span>
                  </div>
                )}

                {publicListingPreview.duration && (
                  <div className={orgStyles.publicPreviewFact}>
                    <span className={orgStyles.publicPreviewFactLabel}>
                      Duration
                    </span>
                    <span className={orgStyles.publicPreviewFactValue}>
                      {publicListingPreview.duration}
                    </span>
                  </div>
                )}
              </div>

              {(publicListingPreview.eligibleStages.length > 0 ||
                publicListingPreview.eligibleDegrees.length > 0 ||
                publicListingPreview.eligibleBatches.length > 0 ||
                publicListingPreview.requiredExam) && (
                <div className="space-y-1 text-sm text-[var(--sw-muted)]">
                  <strong className="text-[var(--sw-ink)] block">
                    Student Eligibility Summary
                  </strong>
                  {publicListingPreview.eligibleStages.length > 0 && (
                    <div>
                      Stages: {publicListingPreview.eligibleStages.join(', ')}
                    </div>
                  )}
                  {publicListingPreview.eligibleDegrees.length > 0 && (
                    <div>
                      Degrees: {publicListingPreview.eligibleDegrees.join(', ')}
                    </div>
                  )}
                  {publicListingPreview.eligibleBatches.length > 0 && (
                    <div>
                      Graduation years:{' '}
                      {publicListingPreview.eligibleBatches.join(', ')}
                    </div>
                  )}
                  {publicListingPreview.requiredExam && (
                    <div>Required exam: {publicListingPreview.requiredExam}</div>
                  )}
                </div>
              )}

              {publicListingPreview.selectionProcess && (
                <div className="space-y-1 text-sm text-[var(--sw-muted)]">
                  <strong className="text-[var(--sw-ink)] block">
                    Selection Process
                  </strong>
                  <p className="m-0">{publicListingPreview.selectionProcess}</p>
                </div>
              )}

              <div className={orgStyles.publicPreviewPrivacy}>
                <strong className="text-[var(--sw-ink)]">
                  Moderation &amp; Privacy Safeguard:{' '}
                </strong>
                Private reviewer notes, moderator feedback, rejection reasons,
                organization change responses, and internal clarification
                contacts are stripped from student-facing views.
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              {previewingSubmission.workflowState === 'published' && (
                <Link
                  href={`/opportunities/${encodeURIComponent(previewingSubmission.id)}`}
                  className={orgStyles.manageLiveLink}
                >
                  <ExternalLink className="w-4 h-4" />
                  Open Live Listing
                </Link>
              )}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setPreviewingSubmission(null)}
              >
                Close Preview
              </Button>
            </div>
          </div>
        )}
      </AccessibleModal>
    </div>
  );
}
