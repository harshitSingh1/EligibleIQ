'use client';

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import BrandLogo from '@/components/BrandLogo';
import orgStyles from './OrganizationD05.module.css';
import {
  OrgAudienceArtwork,
  OrgHeroNetworkArtwork,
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
  CAMPAIGN_TYPES,
  CampaignType,
  computeOrganizationAnalytics,
  computeOrganizationDashboardMetrics,
  createOrUpdateOrganizationCampaign,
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
  } = useFirebase();

  const prefersReducedMotion = useReducedMotion();
  const [activeTab, setActiveTab] =
    useState<OrganizationDashboardTab>(initialDashboardTab);
  const [banner, setBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const privateMode = mode === 'dashboard' || mode === 'register';
  const [workspaceOwnerUid, setWorkspaceOwnerUid] = useState<string | null>(null);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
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
  const reloadWorkspace = useCallback(async (signal?: AbortSignal) => {
    if (!privateMode || !isAuthReady || !user || !user.emailVerified) return false;
    const uid = user.uid;
    const isCurrent = () => !signal?.aborted && auth.currentUser?.uid === uid;
    setWorkspaceOwnerUid(null);
    setWorkspaceError(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/v1/organizations/workspace', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal });
      const payload = await res.json();
      if (!isCurrent()) return false;
      if (!res.ok || !payload.success) throw new Error(payload.error?.message || 'Organization workspace unavailable.');
      const data = payload.data;
      if (!['organizations','memberships','invitations','submissions','campaigns'].every(key => Array.isArray(data[key]))) throw new Error('Invalid workspace response.');
      setOrganizations(data.organizations);
      setMemberships(data.memberships);
      setInvitations(data.invitations);
      setSubmissions(data.submissions);
      setCampaigns(data.campaigns);
      setVerificationDocs([]);
      setNotifications([]);
      setActivities([]);
      setWorkspaceOwnerUid(uid);
      return true;
    } catch (error) {
      if (!isCurrent()) return false;
      setOrganizations([]); setMemberships([]); setInvitations([]); setSubmissions([]); setCampaigns([]);
      setWorkspaceError(error instanceof Error ? error.message : 'Organization workspace unavailable.');
      return false;
    }
  }, [privateMode, isAuthReady, user]);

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
    await reloadWorkspace();
    if (auth.currentUser?.uid !== uid) throw new Error('Account changed.');
    return payload.data;
  }, [user, reloadWorkspace]);

  const showBanner = useCallback((type: 'success' | 'error', text: string) => {
    setBanner({ type, text });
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

  // ============================================================================
  // CAMPAIGN FORM STATE (PHASE 9)
  // ============================================================================
  const [campaignForm, setCampaignForm] = useState({
    title: '',
    description: '',
    campaignType: 'Summer Internship Program' as CampaignType,
    associatedOpportunityIds: [] as string[],
    startDate: '',
    endDate: '',
    applicationInstructions:
      'Review individual opportunity eligibility criteria and apply via the official links.',
    officialCampaignUrl: '',
  });
  const [campaignErrors, setCampaignErrors] = useState<Record<string, string>>(
    {}
  );

  // ============================================================================
  // TEAM INVITATION STATE (PHASE 8)
  // ============================================================================
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<OrganizationMemberRole>(
    'opportunity_manager'
  );

  // ============================================================================
  // VERIFICATION RESPONSE & DOCUMENT METADATA STATE (PHASE 3.3 & 3.4)
  // ============================================================================
  const [verifResponseText, setVerifResponseText] = useState('');
  const [verifAuthorityText, setVerifAuthorityText] = useState('');
  const [docForm, setDocForm] = useState({
    fileName: 'Certificate_of_Incorporation_or_Authorization.pdf',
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
  const [profileDraft, setProfileDraft] = useState({
    displayName: '',
    legalName: '',
    organizationType: 'Company' as OrganizationType,
    officialWebsite: '',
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
      setInviteEmail('');
      setVerifResponseText('');
      setVerifAuthorityText('');
      setShowPublicProfilePreview(false);
      setSubmissionFilter('all');
    setSubmissionQuery('');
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
  }, [privateMode, mode, isAuthReady, user, reloadWorkspace]);

  useEffect(() => {
    if (activeOrganization) {
      queueMicrotask(() => {
        setProfileDraft({
          displayName: activeOrganization.displayName,
          legalName: activeOrganization.legalName,
          organizationType: activeOrganization.organizationType,
          officialWebsite: activeOrganization.officialWebsite,
          description: activeOrganization.description,
          country: activeOrganization.country,
          stateRegion: activeOrganization.stateRegion,
          city: activeOrganization.city,
          publicContactInfo: activeOrganization.publicContactInfo,
          industryDomain: activeOrganization.industryDomain,
          organizationSize: activeOrganization.organizationSize || '',
          registrationIdentifier: activeOrganization.registrationIdentifier,
        });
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
    setCampaignForm({
      title: '',
      description: '',
      campaignType: 'Summer Internship Program',
      associatedOpportunityIds: [],
      startDate: '',
      endDate: '',
      applicationInstructions:
        'Review individual opportunity eligibility criteria and apply via the official links.',
      officialCampaignUrl: '',
    });
    setInviteEmail('');
    setVerifResponseText('');
    setShowPublicProfilePreview(false);
    setSubmissionFilter('all');
    setSubmissionQuery('');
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

  const handleSaveProfileChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrganization || !user?.uid || !user?.email) return;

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

    try {await mutateWorkspace('/api/v1/organizations/'+encodeURIComponent(activeOrganization.id)+'/profile',{...profileDraft,action:'profile'});showBanner('success','Organization profile saved.');}catch(error){showBanner('error',error instanceof Error?error.message:'Profile update failed.');}
  };

  const handleCreateCampaign = async (
    targetAction: 'save_draft' | 'submit_for_review'
  ) => {
    if (!activeOrganization || !user?.uid || !user?.email) return;
    setCampaignErrors({});

    const res = createOrUpdateOrganizationCampaign({
      organization: activeOrganization,
      actorUser: { uid: user.uid, email: user.email },
      memberships,
      input: campaignForm,
      targetAction,
      organizationSubmissions: orgSubmissions,
    });

    if (!res.success || !res.campaign) {
      setCampaignErrors(
        res.errors || { form: 'Please fix the campaign validation errors.' }
      );
      return;
    }

    try {await mutateWorkspace('/api/v1/organizations/'+encodeURIComponent(activeOrganization.id)+'/campaigns',{...campaignForm,action:targetAction});showBanner('success',targetAction==='submit_for_review'?'Campaign submitted for review.':'Campaign draft saved.');setCampaignForm(prev=>({...prev,title:'',description:'',associatedOpportunityIds:[],startDate:'',endDate:'',applicationInstructions:'',officialCampaignUrl:''}));}catch(error){showBanner('error',error instanceof Error?error.message:'Campaign could not be saved.');}
  };

  const handleSendTeamInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrganization || !user?.emailVerified) return;
    try {
      await mutateWorkspace('/api/v1/organizations/' + encodeURIComponent(activeOrganization.id) + '/memberships', { action: 'invite', invitedEmail: inviteEmail, assignedRole: inviteRole });
      setInviteEmail('');
      showBanner('success', 'Invitation created. It will appear for the invited verified email when they sign in. No external email has been sent.');
    } catch (error) { showBanner('error', error instanceof Error ? error.message : 'Invitation failed.'); }
  };

  const handleAcceptInvitation = async (inv: OrganizationInvitationRecord) => {
    if (!user?.emailVerified) return;
    try {
      await mutateWorkspace('/api/v1/organizations/' + encodeURIComponent(inv.organizationId) + '/memberships', { action: 'accept', invitationId: inv.id });
      setActiveOrgId(inv.organizationId);
      showBanner('success', 'Organization membership confirmed.');
    } catch (error) { showBanner('error', error instanceof Error ? error.message : 'Invitation acceptance failed.'); }
  };

  const handleRevokeInvitation = async (inv: OrganizationInvitationRecord) => {
    if (!activeOrganization || !user?.emailVerified) return;
    try {
      await mutateWorkspace('/api/v1/organizations/' + encodeURIComponent(activeOrganization.id) + '/memberships', { action: 'revoke_invitation', invitationId: inv.id });
      showBanner('success', `Revoked pending invitation for ${inv.invitedEmail}.`);
    } catch (error) { showBanner('error', error instanceof Error ? error.message : 'Invitation revocation failed.'); }
  };

  const handleMemberRoleUpdate = async (memberId: string, newRoleOrRevoke: OrganizationMemberRole | 'revoke') => {
    if (!activeOrganization || !user?.emailVerified) return;
    try {
      await mutateWorkspace('/api/v1/organizations/' + encodeURIComponent(activeOrganization.id) + '/memberships', { action: 'update', memberId, newRole: newRoleOrRevoke });
      showBanner('success', 'Membership change saved.');
    } catch (error) { showBanner('error', error instanceof Error ? error.message : 'Role change failed.'); }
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
    if (!activeOrganization || !user?.uid || !user?.email) return;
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
    try {await mutateWorkspace('/api/v1/organizations/'+encodeURIComponent(activeOrganization.id)+'/profile',{action:'verification',authorityProofSummary:verifAuthorityText,responseNotes:verifResponseText});setVerifResponseText('');showBanner('success','Verification information submitted.');}catch(error){showBanner('error',error instanceof Error?error.message:'Verification update failed.');}
  };

  // ============================================================================
  // VIEW 1: PUBLIC ORGANIZATION PROFILE (`/organizations/[slug]`)
  // ============================================================================
  if (mode === 'public_profile') {
    const publicView = initialPublicProfile;

    return (
      <div className="support-workspace min-h-screen flex flex-col">
        <header className="support-header sticky top-0 z-30 border-b border-[var(--sw-border)] bg-[var(--sw-surface)]/95 backdrop-blur px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/organizations"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--sw-muted)] hover:text-[var(--sw-ink)] whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Organizations Directory</span>
              <span className="sm:hidden">Directory</span>
            </Link>
            <span className="text-[var(--sw-border)]">|</span>
            <Link href="/" className="flex items-center shrink-0">
              <BrandLogo size="sm" showWordmark={true} />
            </Link>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <ThemeToggle />
            <Link
              href="/organization"
              className="px-3.5 py-2 rounded-xl bg-[var(--sw-action)] text-white text-xs font-semibold hover:opacity-95 whitespace-nowrap shrink-0"
            >
              Organization Portal
            </Link>
          </div>
        </header>

        <main className="max-w-5xl mx-auto w-full px-4 sm:px-8 py-8 sm:py-10 space-y-8">
          {!publicView ? (
            <div className="support-surface p-8 text-center space-y-4">
              <Building2 className="w-10 h-10 text-[var(--sw-accent)] mx-auto" />
              <h1 className="font-display font-bold text-xl">
                {publicDataUnavailable
                  ? 'Organization Directory Temporarily Unavailable'
                  : 'Organization Profile Not Available'}
              </h1>
              <p className="text-sm text-[var(--sw-muted)] max-w-md mx-auto">
                {publicDataUnavailable
                  ? 'The verified organization directory cannot be reached right now. Please try again later.'
                  : 'This organization profile either does not exist or is not currently available for public viewing.'}
              </p>
              <Link
                href="/organizations"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--sw-action)] text-white text-xs font-semibold whitespace-nowrap"
              >
                Browse Partner Organizations
              </Link>
            </div>
          ) : (
            <>
              <section className="support-page-heading space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="flex items-start gap-4 min-w-0">
                    <div className="w-14 h-14 rounded-2xl bg-[var(--sw-soft)] border border-[var(--sw-border)] flex items-center justify-center font-display font-bold text-xl text-[var(--sw-accent)] shrink-0">
                      {publicView.displayName.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h1 className="font-display font-bold tracking-tight">
                          {publicView.displayName}
                        </h1>
                        {publicView.isVerified && (
                          <span className="support-status-ok inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-semibold">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>Verified Organization</span>
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[var(--sw-muted)]">
                        {publicView.organizationType} ·{' '}
                        {publicView.industryDomain} ·{' '}
                        {publicView.publicLocation}
                      </div>
                    </div>
                  </div>
                  <a
                    href={publicView.officialWebsite}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[var(--sw-border)] bg-[var(--sw-surface)] text-xs font-semibold hover:border-[var(--sw-accent)] whitespace-nowrap shrink-0"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>Official Website</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>

                <p className="text-sm text-[var(--sw-muted)] leading-relaxed max-w-3xl">
                  {publicView.description}
                </p>

                <div className="pt-2 flex flex-wrap items-center gap-6 text-xs text-[var(--sw-muted)]">
                  <span>
                    Public Contact:{' '}
                    <strong className="text-[var(--sw-ink)]">
                      {publicView.publicContactInfo}
                    </strong>
                  </span>
                  {publicView.foundedYear && (
                    <span className="tabular-nums">
                      Founded: {publicView.foundedYear}
                    </span>
                  )}
                  {publicView.organizationSize && (
                    <span>Scale: {publicView.organizationSize}</span>
                  )}
                </div>
              </section>

              <section className="space-y-4">
                <h2 className="font-display font-bold text-lg tabular-nums">
                  Published Opportunities ({publicView.publishedOpportunities.length})
                </h2>
                {publicView.publishedOpportunities.length === 0 ? (
                  <div className="support-surface p-8 text-center text-xs text-[var(--sw-muted)]">
                    No published opportunities are currently open for this
                    organization.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {publicView.publishedOpportunities.map((opp) => (
                      <div
                        key={opp.id}
                        className="support-surface p-5 space-y-3 flex flex-col justify-between"
                      >
                        <div className="space-y-2">
                          <div className="text-xs text-[var(--sw-muted)]">
                            {opp.category} · {opp.classification} · Deadline:{' '}
                            <span className="font-mono font-semibold text-[var(--sw-ink)] tabular-nums">
                              {opp.deadline}
                            </span>
                          </div>
                          <h3 className="font-display font-bold text-base">
                            {opp.title}
                          </h3>
                          <p className="text-xs text-[var(--sw-muted)] line-clamp-2">
                            {opp.summary}
                          </p>
                        </div>
                        <div className="flex items-center justify-between pt-3 border-t border-[var(--sw-border)] text-xs">
                          <span className="font-semibold text-[var(--sw-accent)]">
                            {opp.compensation}
                          </span>
                          <a
                            href={opp.officialUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold underline whitespace-nowrap"
                          >
                            <span>Official Link</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </main>
      </div>
    );
  }

  // ============================================================================
  // VIEW 2: PUBLIC CAMPAIGN LANDING PAGE (`/campaigns/[slug]`)
  // ============================================================================
  if (mode === 'public_campaign') {
    const campaignPage = initialPublicCampaign;

    return (
      <div className="support-workspace min-h-screen flex flex-col">
        <header className="support-header sticky top-0 z-30 border-b border-[var(--sw-border)] bg-[var(--sw-surface)]/95 backdrop-blur px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/organizations"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--sw-muted)] hover:text-[var(--sw-ink)] whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Campaigns &amp; Organizations</span>
              <span className="sm:hidden">Organizations</span>
            </Link>
            <span className="text-[var(--sw-border)]">|</span>
            <Link href="/" className="flex items-center shrink-0">
              <BrandLogo size="sm" showWordmark={true} />
            </Link>
          </div>
          <ThemeToggle />
        </header>

        <main className="max-w-5xl mx-auto w-full px-4 sm:px-8 py-8 sm:py-10 space-y-8">
          {!campaignPage ? (
            <div className="support-surface p-8 text-center space-y-4">
              <Megaphone className="w-10 h-10 text-[var(--sw-accent)] mx-auto" />
              <h1 className="font-display font-bold text-xl">
                {publicDataUnavailable
                  ? 'Campaign Directory Temporarily Unavailable'
                  : 'Campaign Page Unavailable'}
              </h1>
              <p className="text-sm text-[var(--sw-muted)] max-w-md mx-auto">
                {publicDataUnavailable
                  ? 'Published campaign listings are temporarily unavailable. Please try again shortly.'
                  : 'This campaign is either not yet approved for public display or has been archived.'}
              </p>
              <Link
                href="/organizations"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--sw-action)] text-white text-xs font-semibold whitespace-nowrap"
              >
                Return to Organizations Portal
              </Link>
            </div>
          ) : (
            <>
              <section className="support-page-heading space-y-4">
                <div className="text-xs font-semibold text-[var(--sw-accent)]">
                  {campaignPage.campaign.campaignType} ·{' '}
                  {campaignPage.campaign.organizationName} · Active Window:{' '}
                  <span className="font-mono tabular-nums">
                    {campaignPage.campaign.startDate} to{' '}
                    {campaignPage.campaign.endDate}
                  </span>
                </div>
                <h1 className="font-display font-bold tracking-tight">
                  {campaignPage.campaign.title}
                </h1>
                <p className="text-sm text-[var(--sw-muted)] leading-relaxed max-w-3xl">
                  {campaignPage.campaign.description}
                </p>
                {campaignPage.campaign.applicationInstructions && (
                  <div className="support-soft-panel p-4 text-xs text-[var(--sw-muted)]">
                    <strong className="text-[var(--sw-ink)]">
                      Application Instructions:{' '}
                    </strong>
                    {campaignPage.campaign.applicationInstructions}
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <a
                    href={campaignPage.campaign.officialCampaignUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--sw-action)] text-white text-xs font-semibold whitespace-nowrap"
                  >
                    <span>Visit Official Campaign Portal</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  {campaignPage.organizationPublicView && (
                    <Link
                      href={`/organizations/${campaignPage.organizationPublicView.slug}`}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[var(--sw-border)] bg-[var(--sw-surface)] text-xs font-semibold whitespace-nowrap hover:border-[var(--sw-accent)]"
                    >
                      <span>
                        View {campaignPage.organizationPublicView.displayName}{' '}
                        Profile
                      </span>
                    </Link>
                  )}
                </div>
              </section>

              <section className="space-y-4">
                <h2 className="font-display font-bold text-lg tabular-nums">
                  Published Opportunities in This Campaign (
                  {campaignPage.publishedOpportunities.length})
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {campaignPage.publishedOpportunities.map((opp) => (
                    <div
                      key={opp.id}
                      className="support-surface p-5 space-y-3 flex flex-col justify-between"
                    >
                      <div className="space-y-2">
                        <div className="text-xs text-[var(--sw-muted)]">
                          {opp.category} · Deadline:{' '}
                          <span className="font-mono font-semibold text-[var(--sw-ink)] tabular-nums">
                            {opp.deadline}
                          </span>
                        </div>
                        <h3 className="font-display font-bold text-base">
                          {opp.title}
                        </h3>
                        <p className="text-xs text-[var(--sw-muted)]">
                          {opp.summary}
                        </p>
                      </div>
                      <div className="flex items-center justify-between pt-3 border-t border-[var(--sw-border)] text-xs">
                        <span className="font-semibold text-[var(--sw-accent)]">
                          {opp.compensation}
                        </span>
                        <a
                          href={opp.officialUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold underline whitespace-nowrap"
                        >
                          <span>Apply Officially</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}
        </main>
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
        <header className="support-header sticky top-0 z-30 eiq-glass-nav px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
          <Link
            href="/"
            className="flex items-center shrink-0 whitespace-nowrap"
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

          <div className="flex items-center gap-3 shrink-0">
            <ThemeToggle />
            <Link
              href="/organizations/register"
              className="px-4 py-2 min-h-[40px] inline-flex items-center rounded-xl bg-[var(--sw-action)] text-white text-xs sm:text-sm font-semibold hover:opacity-95 transition-opacity whitespace-nowrap shrink-0"
            >
              Register Organization
            </Link>
          </div>
        </header>

        <main className="max-w-6xl mx-auto w-full px-4 sm:px-8 pb-16 space-y-16 sm:space-y-20">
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

        {/* Quiet Footer */}
        <footer className="mt-auto border-t border-[var(--sw-border)] bg-[var(--sw-surface)]/70">
          <div className="max-w-6xl mx-auto px-4 sm:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[var(--sw-muted)]">
            <span>
              EligibleIQ Organization Portal · Official sources &amp; moderator
              verification
            </span>
            <div className="flex items-center gap-5">
              <Link href="/" className="hover:text-[var(--sw-ink)]">
                Student Discovery
              </Link>
              <Link
                href="/organizations/register"
                className="hover:text-[var(--sw-ink)]"
              >
                Register
              </Link>
              <Link href="/organization" className="hover:text-[var(--sw-ink)]">
                Organization Dashboard
              </Link>
            </div>
          </div>
        </footer>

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
        <header className="support-header sticky top-0 z-30 eiq-glass-nav px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/organizations"
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[var(--sw-muted)] hover:text-[var(--sw-ink)] whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">For Organizations</span>
              <span className="sm:hidden">Back</span>
            </Link>
            <span className="text-[var(--sw-border)]" aria-hidden="true">
              /
            </span>
            <span className="font-display font-bold text-sm truncate">
              Organization Registration
            </span>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <ThemeToggle />
            <Link
              href="/organization"
              className="px-3.5 py-2 min-h-[40px] inline-flex items-center rounded-xl border border-[var(--sw-border)] bg-[var(--sw-surface)] text-xs font-semibold hover:border-[var(--sw-accent)] whitespace-nowrap shrink-0"
            >
              Workspace
            </Link>
          </div>
        </header>

        <main className="max-w-4xl mx-auto w-full px-4 sm:px-8 py-8 sm:py-10 space-y-6">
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
        <div className="support-surface p-8 max-w-md w-full space-y-4 text-center">
          <h1 className="font-display font-bold text-xl">
            Organization workspace unavailable
          </h1>
          <p className="text-xs text-[var(--sw-muted)]">{workspaceError}</p>
          <Button onClick={() => void reloadWorkspace()}>Retry</Button>
        </div>
      </div>
    );
  }
  if (!isAuthReady || (user?.emailVerified && workspaceOwnerUid !== user.uid)) {
    return (
      <div className="support-workspace min-h-screen flex items-center justify-center p-6">
        <div className="support-surface p-8 text-center space-y-3 max-w-md w-full">
          <div className="w-8 h-8 rounded-full border-2 border-[var(--sw-action)] border-t-transparent animate-spin mx-auto" />
          <div className="font-display font-bold text-base">
            Verifying Organization Dashboard Session...
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="support-workspace min-h-screen flex items-center justify-center p-6">
        <div className="support-surface p-8 max-w-lg w-full space-y-5 text-center">
          <Building2 className="w-10 h-10 text-[var(--sw-accent)] mx-auto" />
          <h1 className="font-display font-bold text-2xl">
            Organization Dashboard Sign-In Required
          </h1>
          <p className="text-xs text-[var(--sw-muted)] leading-relaxed">
            Sign in with your authorized account to access your employer,
            university, or organization dashboard, manage opportunity
            submissions, or accept a team invitation.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Button
              variant="primary"
              onClick={() => openAuthModal({ mode: 'login' })}
            >
              Sign In to Organization Portal
            </Button>
            <Link
              href="/organizations"
              className="px-4 py-2 rounded-xl border border-[var(--sw-border)] bg-[var(--sw-surface)] text-xs font-semibold hover:border-[var(--sw-accent)] whitespace-nowrap"
            >
              Public Organizations Overview
            </Link>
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
        <div className="support-surface border-[var(--sw-amber-border)] p-8 max-w-lg w-full space-y-5 text-center">
          <ShieldAlert className="w-10 h-10 text-[var(--sw-amber)] mx-auto" />
          <h1 className="font-display font-bold text-2xl">
            Verified Email Required for Organization Dashboard
          </h1>
          <p className="text-xs text-[var(--sw-muted)] leading-relaxed">
            Your account ({user.email || user.uid}) does not have a verified
            email address. Organization workspace loading, invitations, and
            membership actions fail closed until email verification is complete.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/organizations"
              className="px-4 py-2 rounded-xl bg-[var(--sw-action)] text-white text-xs font-semibold whitespace-nowrap"
            >
              Public Organizations Overview
            </Link>
            <Link
              href="/"
              className="px-4 py-2 rounded-xl border border-[var(--sw-border)] bg-[var(--sw-surface)] text-xs font-semibold hover:border-[var(--sw-accent)] whitespace-nowrap"
            >
              Return to Student Radar
            </Link>
          </div>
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
                    onClick={() => handleAcceptInvitation(inv)}
                  >
                    Accept Invitation
                  </Button>
                </div>
              ))}
            </div>
          )}

          <div className="support-surface p-8 text-center space-y-4">
            <Building2 className="w-10 h-10 text-[var(--sw-accent)] mx-auto" />
            <h1 className="font-display font-bold text-xl">
              No Organization Dashboard Linked to {user.email}
            </h1>
            <p className="text-xs text-[var(--sw-muted)] max-w-md mx-auto leading-relaxed">
              Your personal account is active, but you are not yet a member of
              an employer, university, or nonprofit organization workspace.
            </p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <Link
                href="/organizations/register"
                className="px-4 py-2.5 rounded-xl bg-[var(--sw-action)] text-white text-xs font-semibold whitespace-nowrap"
              >
                Register New Organization
              </Link>
              <Link
                href="/"
                className="px-4 py-2.5 rounded-xl border border-[var(--sw-border)] bg-[var(--sw-surface)] text-xs font-semibold hover:border-[var(--sw-accent)] whitespace-nowrap"
              >
                Return to Student Radar
              </Link>
            </div>
          </div>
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

  const filteredSubmissions = orgSubmissions.filter((s) =>
    (submissionFilter === 'all' || s.workflowState === submissionFilter) && [s.title,s.category,s.classification].join(' ').toLowerCase().includes(submissionQuery.trim().toLowerCase())
  );

  return (
    <div className="support-workspace min-h-screen flex flex-col">
      {/* Top Organization Dashboard Header */}
      <header className="support-header sticky top-0 z-30 eiq-glass-nav px-4 sm:px-6 min-h-16 py-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--sw-muted)] hover:text-[var(--sw-ink)] shrink-0 whitespace-nowrap"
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
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {userOrganizations.length > 1 && (
            <select
              aria-label="Switch active organization workspace"
              value={activeOrganization.id}
              onChange={(e) => handleSwitchOrganization(e.target.value)}
              className="max-w-[min(100%,240px)] px-2.5 py-1.5 rounded-xl border border-[var(--sw-border)] text-xs font-semibold"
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
              className="px-2.5 py-1.5 rounded-lg bg-[var(--sw-violet-bg)] text-[var(--sw-accent)] border border-[var(--sw-violet-border)] text-xs font-semibold whitespace-nowrap shrink-0"
            >
              Admin Console
            </Link>
          )}

          <ThemeToggle />
        </div>
      </header>

      <div className="flex-1 max-w-[1440px] w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 px-4 sm:px-6 py-6">
        {/* Sidebar */}
        <aside className="lg:col-span-3 xl:col-span-2 space-y-4">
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
              className="w-full justify-center"
              onClick={handleStartNewOpportunity}
              iconLeft={<Plus className="w-4 h-4" />}
            >
              New Opportunity
            </Button>
          )}

          <div className="support-secondary-links space-y-2 text-xs">
            <div className="font-semibold">Public profile</div>
            <Link
              href={`/organizations/${activeOrganization.slug}`}
              className="block text-[var(--sw-accent)] hover:underline truncate"
            >
              /organizations/{activeOrganization.slug}
            </Link>
            <Link
              href="/organizations/register"
              className="block text-[var(--sw-muted)] hover:underline"
            >
              + Register Another Organization
            </Link>
          </div>
        </aside>

        {/* Main Workspace Viewport */}
        <main className="lg:col-span-9 xl:col-span-10 space-y-5 min-w-0">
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
                      <div className="support-soft-panel p-6 text-center space-y-3">
                        <div className="font-semibold text-sm text-[var(--sw-ink)]">
                          No opportunities submitted yet
                        </div>
                        <p className="text-xs text-[var(--sw-muted)] max-w-md mx-auto">
                          Create your first opportunity in the studio to preview
                          how students will see it and submit it to our editorial
                          moderation queue.
                        </p>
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
              TAB 2: ORGANIZATION PROFILE EDITOR (PHASE 7)
             =============================================================== */}
          {activeTab === 'profile' && (
            <form
              onSubmit={handleSaveProfileChanges}
              className="support-surface p-6 space-y-6"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--sw-border)] pb-4">
                <div>
                  <h1 className="font-display font-bold text-xl">
                    Your public identity
                  </h1>
                  <p className="text-xs text-[var(--sw-muted)]">
                    Harmless edits (description, location, public contact) keep
                    your current verification status intact. Changing your legal
                    identity or official website triggers moderator
                    re-verification.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setShowPublicProfilePreview(true)}
                >
                  Preview Public Profile
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField label="Public Display Name" required>
                  {(fp) => (
                    <TextInput
                      {...fp}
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

                <FormField label="Legal Name (Verification-Linked)">
                  {(fp) => (
                    <TextInput
                      {...fp}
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
                      value={profileDraft.organizationType}
                      onChange={(e) =>
                        setProfileDraft((p) => ({
                          ...p,
                          organizationType: e.target.value as OrganizationType,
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

                <FormField label="City (Public)">
                  {(fp) => (
                    <TextInput
                      {...fp}
                      value={profileDraft.city}
                      onChange={(e) =>
                        setProfileDraft((p) => ({ ...p, city: e.target.value }))
                      }
                    />
                  )}
                </FormField>

                <FormField label="State / Region (Public)">
                  {(fp) => (
                    <TextInput
                      {...fp}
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

                <FormField label="Industry / Academic Domain (Public)">
                  {(fp) => (
                    <TextInput
                      {...fp}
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

                <FormField label="Public Contact Information (Shown on Public Page)">
                  {(fp) => (
                    <TextInput
                      {...fp}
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

                <div className="sm:col-span-2">
                  <FormField label="Public Description">
                    {(fp) => (
                      <TextareaInput
                        {...fp}
                        rows={3}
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

              {hasOrganizationPermission(
                activeMembership.role,
                'edit_org_profile'
              ) && (
                <div className="flex justify-end pt-2 border-t border-[var(--sw-border)]">
                  <Button type="submit" variant="primary">
                    Save Organization Profile
                  </Button>
                </div>
              )}
            </form>
          )}

          {/* ===============================================================
              TAB 3 & 4: OPPORTUNITIES & SUBMISSIONS (PHASE 6.1 & 6.6)
             =============================================================== */}
          {(activeTab === 'opportunities' || activeTab === 'submissions') && (
            <div className="space-y-5">
              <div className="support-page-heading flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h1 className="font-display font-bold">
                    Manage opportunities
                  </h1>
                  <p className="text-xs text-[var(--sw-muted)] mt-1">
                    Every opportunity submitted enters the EligibleIQ CMS
                    moderation workflow. Edits preserve stable IDs and student
                    application references.
                  </p>
                </div>
                {hasOrganizationPermission(
                  activeMembership.role,
                  'create_edit_opportunity'
                ) && (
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

              <label className={orgStyles.managementSearch}>Find a listing<input type="search" value={submissionQuery} onChange={e=>setSubmissionQuery(e.target.value)} placeholder="Search title or category"/></label>
              {/* Filter Tabs */}
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    'all',
                    'draft',
                    'pending_review',
                    'needs_changes',
                    'approved',
                    'published',
                    'rejected',
                    'archived',
                    'expired',
                  ] as const
                ).map((st) => (
                  <button
                    key={st}
                    type="button"
                    aria-pressed={submissionFilter===st}
                    onClick={() => setSubmissionFilter(st)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 ${
                      submissionFilter === st
                        ? 'bg-[var(--sw-action)] text-white'
                        : 'bg-[var(--sw-surface)] border border-[var(--sw-border)] text-[var(--sw-muted)] hover:text-[var(--sw-ink)]'
                    }`}
                  >
                    {st === 'all'
                      ? 'All Listings'
                      : ORG_SUBMISSION_STATE_LABELS[st]} ({orgSubmissions.filter(s=>st==='all'||s.workflowState===st).length})
                  </button>
                ))}
              </div>

              {filteredSubmissions.length === 0 ? (
                <div className="support-surface p-10 text-center space-y-3">
                  <div className="font-display font-bold text-base">
                    No opportunities in this view
                  </div>
                  <p className="text-xs text-[var(--sw-muted)]">
                    Your next great student opportunity starts here.
                  </p>
                  {hasOrganizationPermission(
                    activeMembership.role,
                    'create_edit_opportunity'
                  ) && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={handleStartNewOpportunity}
                    >
                      Create Opportunity
                    </Button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredSubmissions.map((sub) => (
                    <div
                      key={sub.id}
                      className="support-surface p-5 space-y-3"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="text-xs text-[var(--sw-muted)] tabular-nums">
                            {sub.category} · {sub.classification} · Deadline:{' '}
                            <span className="font-mono font-semibold text-[var(--sw-ink)]">
                              {sub.deadline}
                            </span>{' '}
                            · Status:{' '}
                            <strong className="text-[var(--sw-accent)]">
                              {ORG_SUBMISSION_STATE_LABELS[sub.workflowState]}
                            </strong>
                          </div>
                          <h3 className="font-display font-bold text-base">
                            {sub.title}
                          </h3>
                          <div className="text-[11px] font-mono text-[var(--sw-muted)] tabular-nums">
                            Stable ID: {sub.id} · Revision #{sub.revisionNumber}{' '}
                            · Updated: {sub.updatedAt}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {hasOrganizationPermission(
                            activeMembership.role,
                            'create_edit_opportunity'
                          ) && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handleLoadSubmissionForEdit(sub)}
                            >
                              {sub.workflowState === 'needs_changes'
                                ? 'Respond & Resubmit'
                                : 'Edit / Update'}
                            </Button>
                          )}
                        </div>
                      </div>

                      <details className={orgStyles.managementDetails}><summary>Review details &amp; revision history</summary><dl><dt>Current status</dt><dd>{ORG_SUBMISSION_STATE_LABELS[sub.workflowState]}</dd><dt>Revision</dt><dd>{sub.revisionNumber}</dd><dt>Submitted</dt><dd>{sub.submittedAt || 'Not recorded'}</dd><dt>Last updated</dt><dd>{sub.updatedAt || 'Not recorded'}</dd></dl>{sub.rejectionReason&&<p>{sub.rejectionReason}</p>}{sub.organizationChangeResponse&&<p>Organization response: {sub.organizationChangeResponse}</p>}<p>Only the latest recorded revision is shown here.</p></details>
                      {sub.reviewerFeedback && (
                        <div className="support-soft-panel p-3 text-xs">
                          <strong className="text-[var(--sw-ink)]">
                            Moderator Feedback:{' '}
                          </strong>
                          <span className="text-[var(--sw-muted)]">
                            {sub.reviewerFeedback}
                          </span>
                        </div>
                      )}
                      {sub.materialChangeSummary && (
                        <div className="support-status-warn rounded-xl p-3 text-xs">
                          <strong>Pending Material Change Review: </strong>
                          {sub.materialChangeSummary}
                        </div>
                      )}
                    </div>
                  ))}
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
                  className={orgStyles.studioPreviewColumn}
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
              TAB 5: CAMPAIGN MANAGEMENT (PHASE 9)
             =============================================================== */}
          {activeTab === 'campaigns' && (
            <div className="space-y-6">
              <div className="support-surface p-6 space-y-4">
                <h1 className="font-display font-bold text-xl">
                  Campaigns &amp; programs
                </h1>
                <p className="text-xs text-[var(--sw-muted)]">
                  Group your organization’s opportunities into a unified
                  campaign page. Campaigns become publicly visible only after
                  EligibleIQ administrator approval, and only link approved,
                  published opportunities.
                </p>

                {hasOrganizationPermission(
                  activeMembership.role,
                  'create_edit_campaign'
                ) && (
                  <div className="space-y-4 pt-4 border-t border-[var(--sw-border)]">
                    <h2 className="font-display font-bold text-sm">
                      Create New Campaign
                    </h2>
                    {campaignErrors.form && (
                      <div className="support-status-err rounded-xl p-3 text-xs font-medium">
                        {campaignErrors.form}
                      </div>
                    )}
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

                      <FormField
                        label="Official Campaign URL"
                        required
                        error={campaignErrors.officialCampaignUrl}
                      >
                        {(fp) => (
                          <TextInput
                            {...fp}
                            value={campaignForm.officialCampaignUrl}
                            onChange={(e) =>
                              setCampaignForm((p) => ({
                                ...p,
                                officialCampaignUrl: e.target.value,
                              }))
                            }
                          />
                        )}
                      </FormField>

                      <FormField label="Application Instructions">
                        {(fp) => (
                          <TextInput
                            {...fp}
                            value={campaignForm.applicationInstructions}
                            onChange={(e) =>
                              setCampaignForm((p) => ({
                                ...p,
                                applicationInstructions: e.target.value,
                              }))
                            }
                          />
                        )}
                      </FormField>

                      <div className="sm:col-span-2">
                        <FormField
                          label="Campaign Description"
                          required
                          error={campaignErrors.description}
                        >
                          {(fp) => (
                            <TextareaInput
                              {...fp}
                              rows={2}
                              value={campaignForm.description}
                              onChange={(e) =>
                                setCampaignForm((p) => ({
                                  ...p,
                                  description: e.target.value,
                                }))
                              }
                            />
                          )}
                        </FormField>
                      </div>
                    </div>

                    {/* Associate Organization Opportunities */}
                    <div className="space-y-2">
                      <div className="text-xs font-semibold tabular-nums">
                        Associate Organization Opportunities (
                        {orgSubmissions.length} available)
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {orgSubmissions.map((sub) => {
                          const selected =
                            campaignForm.associatedOpportunityIds.includes(
                              sub.id
                            );
                          return (
                            <button
                              key={sub.id}
                              type="button"
                              onClick={() =>
                                setCampaignForm((p) => ({
                                  ...p,
                                  associatedOpportunityIds: selected
                                    ? p.associatedOpportunityIds.filter(
                                        (id) => id !== sub.id
                                      )
                                    : [...p.associatedOpportunityIds, sub.id],
                                }))
                              }
                              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer whitespace-nowrap ${
                                selected
                                  ? 'bg-[var(--sw-action)] text-white border-[var(--sw-action)]'
                                  : 'bg-[var(--sw-soft)] border-[var(--sw-border)] text-[var(--sw-ink)]'
                              }`}
                            >
                              {sub.title} (
                              {ORG_SUBMISSION_STATE_LABELS[sub.workflowState]})
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex justify-end gap-2.5">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleCreateCampaign('save_draft')}
                      >
                        Save Campaign Draft
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() =>
                          handleCreateCampaign('submit_for_review')
                        }
                      >
                        Submit Campaign for Review
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              <section className={orgStyles.managementLead}><h2>Campaign library</h2><p>{orgCampaigns.length} recorded campaigns. Each cycle requires its own confirmed dates and review.</p></section>
              {/* Existing Organization Campaigns */}
              <div className="space-y-3">{orgCampaigns.length===0&&<p role="status">No campaigns created yet.</p>}
                {orgCampaigns.map((camp) => (
                  <div
                    key={camp.id}
                    className="support-surface p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="text-xs text-[var(--sw-muted)] tabular-nums">
                        {camp.campaignType} · Window: {camp.startDate} to{' '}
                        {camp.endDate} · Status:{' '}
                        <strong className="text-[var(--sw-accent)]">
                          {camp.status}
                        </strong>
                      </div>
                      <h3 className="font-display font-bold text-base">
                        {camp.title}
                      </h3>
                      <p className="text-xs text-[var(--sw-muted)]">
                        {camp.description}
                      </p>
                    </div>
                    {camp.status === 'Published' && camp.publicVisibility && (
                      <Link
                        href={`/campaigns/${camp.slug}`}
                        className="px-3.5 py-2 rounded-xl border border-[var(--sw-border)] bg-[var(--sw-surface)] text-xs font-semibold shrink-0 whitespace-nowrap hover:border-[var(--sw-accent)]"
                      >
                        View Public Campaign Page →
                      </Link>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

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
              TAB 7: TEAM MEMBER MANAGEMENT & INVITATIONS (PHASE 8)
             =============================================================== */}
          {activeTab === 'team' && (
            <div className="space-y-6">
              <div className="support-page-heading space-y-1.5">
                <h1 className="font-display font-bold">
                  Team Members &amp; Role Permissions (
                  {activeOrganization.displayName})
                </h1>
                <p className="text-xs text-[var(--sw-muted)]">
                  Manage authorized organization members. Organization roles are
                  strictly scoped to this organization and never grant EligibleIQ
                  platform administrator privileges. The last Organization Owner
                  cannot be removed.
                </p>
              </div>

              {hasOrganizationPermission(
                activeMembership.role,
                'invite_team_members'
              ) && (
                <form
                  onSubmit={handleSendTeamInvite}
                  className="support-surface p-5 space-y-4"
                >
                  <h2 className="font-display font-bold text-sm">
                    Invite Team Member
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <TextInput
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="colleague@organization.org"
                    />
                    <SelectInput
                      value={inviteRole}
                      onChange={(e) =>
                        setInviteRole(e.target.value as OrganizationMemberRole)
                      }
                    >
                      <option value="opportunity_manager">
                        Opportunity Manager
                      </option>
                      <option value="campaign_manager">Campaign Manager</option>
                      <option value="analyst">Analyst</option>
                      <option value="viewer">Viewer</option>
                      {activeMembership.role === 'organization_owner' && (
                        <>
                          <option value="organization_admin">
                            Organization Admin
                          </option>
                          <option value="organization_owner">
                            Organization Owner
                          </option>
                        </>
                      )}
                    </SelectInput>
                    <Button type="submit" variant="primary" size="sm">
                      Send Invitation
                    </Button>
                  </div>
                </form>
              )}

              <div className="support-surface p-5 space-y-3">
                <h2 className="font-display font-bold text-sm tabular-nums">
                  Active Organization Members ({orgMembers.length})
                </h2>
                <div className="space-y-2.5">
                  {(() => {
                    const activeOwnersCount = orgMembers.filter(
                      (m) => m.role === 'organization_owner'
                    ).length;
                    const actorIsOwner =
                      activeMembership.role === 'organization_owner';
                    const canManageRoles = hasOrganizationPermission(
                      activeMembership.role,
                      'manage_member_roles'
                    );
                    return orgMembers.map((mem) => {
                      const isSelf = mem.uid === user.uid;
                      const targetIsPrivileged =
                        mem.role === 'organization_owner' ||
                        mem.role === 'organization_admin';
                      const isLastActiveOwner =
                        mem.role === 'organization_owner' &&
                        activeOwnersCount <= 1;
                      const canMutateTarget =
                        canManageRoles &&
                        !isSelf &&
                        !isLastActiveOwner &&
                        (actorIsOwner || !targetIsPrivileged);
                      return (
                        <div
                          key={mem.id}
                          className="support-soft-panel p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold">
                              {mem.displayName} ({mem.email}){' '}
                              {isSelf && (
                                <span className="font-mono text-[11px] text-[var(--sw-accent)]">
                                  (You)
                                </span>
                              )}
                            </div>
                            <div className="text-[var(--sw-muted)] tabular-nums">
                              Role:{' '}
                              <strong className="text-[var(--sw-accent)]">
                                {ORGANIZATION_ROLE_LABELS[mem.role]}
                              </strong>{' '}
                              · Joined: {mem.joinedAt}
                            </div>
                          </div>

                          {canMutateTarget ? (
                            <div className="flex items-center gap-2 shrink-0">
                              <SelectInput
                                value={mem.role}
                                onChange={(e) =>
                                  handleMemberRoleUpdate(
                                    mem.id,
                                    e.target.value as OrganizationMemberRole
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
                                  handleMemberRoleUpdate(mem.id, 'revoke')
                                }
                              >
                                Remove
                              </Button>
                            </div>
                          ) : isLastActiveOwner ? (
                            <span className="font-mono text-[11px] text-[var(--sw-muted)] shrink-0">
                              Last Owner Protected
                            </span>
                          ) : null}
                        </div>
                      );
                    });
                  })()}
                </div>
              </div>

              {orgInvitations.length > 0 && (
                <div className="support-surface p-5 space-y-3">
                  <h2 className="font-display font-bold text-sm tabular-nums">
                    Team Invitations ({orgInvitations.length})
                  </h2>
                  {orgInvitations.map((inv) => {
                    const canRevokeInvite =
                      inv.status === 'pending' &&
                      hasOrganizationPermission(
                        activeMembership.role,
                        'invite_team_members'
                      ) &&
                      (activeMembership.role === 'organization_owner' ||
                        (inv.assignedRole !== 'organization_owner' &&
                          inv.assignedRole !== 'organization_admin'));
                    return (
                      <div
                        key={inv.id}
                        className="support-soft-panel p-3 text-xs flex flex-wrap items-center justify-between gap-2"
                      >
                        <span>
                          {inv.invitedEmail} ·{' '}
                          {ORGANIZATION_ROLE_LABELS[inv.assignedRole]}
                        </span>
                        <div className="flex items-center gap-3 tabular-nums">
                          <span className="font-mono">
                            Status: {inv.status} (Expires {inv.expiresAt})
                          </span>
                          {canRevokeInvite && (
                            <Button
                              variant="danger"
                              size="sm"
                              onClick={() => handleRevokeInvitation(inv)}
                            >
                              Revoke
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ===============================================================
              TAB 8: VERIFICATION & PRIVATE DOCUMENTS (PHASE 3.3 & 3.4)
             =============================================================== */}
          {activeTab === 'verification' && (
            <div className="space-y-6">
              <div className="support-page-heading space-y-2.5">
                <div className="text-xs font-semibold text-[var(--sw-accent)]">
                  Verification Status: {activeOrganization.verificationStatus}
                </div>
                <h1 className="font-display font-bold">
                  {verifInfo.headline}
                </h1>
                <p className="text-xs text-[var(--sw-muted)]">
                  {verifInfo.description}
                </p>
                {activeOrganization.verificationDecisionReason && (
                  <div className="support-soft-panel p-3.5 text-xs">
                    <strong className="text-[var(--sw-ink)]">
                      Moderator Decision Note:{' '}
                    </strong>
                    {activeOrganization.verificationDecisionReason}
                  </div>
                )}
              </div>

              {/* Honest Storage Capability Disclosure + Private Document Metadata Vault */}
              <div className="support-surface p-6 space-y-4">
                <h2 className="font-display font-bold text-base">
                  Verification Evidence &amp; Document Vault (
                  {storageCapability.storageModeLabel})
                </h2>
                <p className="text-xs text-[var(--sw-muted)]">
                  {storageCapability.honestDisclosure}
                </p>

                {hasOrganizationPermission(
                  activeMembership.role,
                  'submit_org_verification'
                ) && (
                  <form
                    onSubmit={handleAddVerificationDoc}
                    className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2"
                  >
                    <TextInput
                      value={docForm.fileName}
                      onChange={(e) =>
                        setDocForm((p) => ({ ...p, fileName: e.target.value }))
                      }
                      placeholder="Document File Name (.pdf/.png)"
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
                      <Button type="submit" variant="secondary" size="sm">
                        Record Verification Document Reference
                      </Button>
                    </div>
                  </form>
                )}

                {orgDocs.length > 0 && (
                  <div className="space-y-2 pt-2">
                    {orgDocs.map((d) => (
                      <div
                        key={d.id}
                        className="support-soft-panel p-3 text-xs flex flex-wrap items-center justify-between gap-2"
                      >
                        <span>
                          <strong>{d.fileName}</strong> ({d.documentCategory}) ·{' '}
                          {d.referenceCodeOrSummary}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--sw-muted)] tabular-nums">
                          Private · Uploaded {d.uploadedAt}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Submit / Respond to Verification Request */}
              {hasOrganizationPermission(
                activeMembership.role,
                'submit_org_verification'
              ) && (
                <form
                  onSubmit={handleSubmitVerificationResponse}
                  className="support-surface p-6 space-y-4"
                >
                  <h2 className="font-display font-bold text-base">
                    Submit / Update Verification Response for EligibleIQ
                    Moderators
                  </h2>
                  <FormField label="Proof of Authority Summary" required>
                    {(fp) => (
                      <TextareaInput
                        {...fp}
                        rows={2}
                        value={verifAuthorityText}
                        onChange={(e) => setVerifAuthorityText(e.target.value)}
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
                        onChange={(e) => setVerifResponseText(e.target.value)}
                        placeholder="Provide any requested clarification or official reference links..."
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
            </div>
          )}

          {/* ===============================================================
              TAB 9: ORGANIZATION NOTIFICATIONS & ACTIVITY (PHASE 11)
             =============================================================== */}
          {activeTab === 'activity' && (
            <div className="space-y-6">
              <div className="support-surface p-6 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h1 className="font-display font-bold text-xl tabular-nums">
                    Organization Notifications ({orgNotifications.length})
                  </h1>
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
                </div>
                <div className="space-y-2.5">
                  {orgNotifications.map((n) => (
                    <div
                      key={n.id}
                      className="support-soft-panel p-4 flex items-center justify-between gap-4 text-xs"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="font-semibold">
                          {n.title}{' '}
                          {!n.read && (
                            <span className="text-[var(--sw-accent)]">
                              (Unread)
                            </span>
                          )}
                        </div>
                        <p className="text-[var(--sw-muted)]">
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
              </div>

              <div className="support-surface p-6 space-y-4">
                <h2 className="font-display font-bold text-base tabular-nums">
                  Organization Activity History ({orgActivities.length})
                </h2>
                <div className="space-y-2">
                  {orgActivities.map((act) => (
                    <div
                      key={act.id}
                      className="support-soft-panel p-3.5 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{act.title}</span>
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
              </div>
            </div>
          )}

          {/* ===============================================================
              TAB 10: ORGANIZATION SETTINGS (PHASE 5.1 & 13.5)
             =============================================================== */}
          {activeTab === 'settings' && (
            <div className="support-surface p-6 space-y-4">
              <h1 className="font-display font-bold text-xl">
                Organization settings
              </h1>
              <div className={orgStyles.managementGrid}>{[{label:'Team access',tab:'team' as const,allowed:hasOrganizationPermission(activeMembership.role,'view_team_members'),detail:'Manage invitations and assigned roles.'},{label:'Verification',tab:'verification' as const,allowed:true,detail:'Review your organization status and evidence.'},{label:'Public identity',tab:'profile' as const,allowed:true,detail:'Manage your organization profile.'}].filter(item=>item.allowed).map(item=><button type="button" key={item.tab} onClick={()=>setActiveTab(item.tab)}><strong>{item.label} ↗</strong><span>{item.detail}</span></button>)}</div>
              <div className="space-y-3 text-xs text-[var(--sw-muted)]">
                <p>
                  <strong className="text-[var(--sw-ink)]">
                    Canonical Organization ID:{' '}
                  </strong>
                  <code className="font-mono">{activeOrganization.id}</code>
                </p>
                <p>
                  <strong className="text-[var(--sw-ink)]">
                    Multi-Tenant Isolation Guarantee:{' '}
                  </strong>
                  All submissions, verification metadata, campaigns, and team
                  memberships are isolated to{' '}
                  <code className="font-mono">{activeOrganization.id}</code>.
                </p>
                <p>
                  <strong className="text-[var(--sw-ink)]">
                    Account Deletion &amp; Ownership Continuity Policy:{' '}
                  </strong>
                  Organization records survive individual member account
                  deletion when other owners remain. If you are the sole
                  Organization Owner, you must assign another Organization Owner
                  in the Team Members tab before deleting your personal
                  EligibleIQ account.
                </p>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Public Profile Preview Modal (Phase 7.3) */}
      <AccessibleModal
        isOpen={showPublicProfilePreview}
        onClose={() => setShowPublicProfilePreview(false)}
        title="Public Organization Profile Preview (Student-Facing)"
      >
        <div className="space-y-4 text-xs">
          <div className="support-soft-panel p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display font-bold text-base">
                {activeOrganization.displayName}
              </span>
              {activeOrganization.verificationStatus === 'Verified' && activeOrganization.organizationStatus === 'Verified' ? (
                <span className="support-status-ok px-2 py-0.5 rounded-lg font-semibold">
                  ✓ Verified Partner Badge Visible
                </span>
              ) : (
                <span className="support-status-warn px-2 py-0.5 rounded-lg font-semibold">
                  Verified Badge Hidden (Status:{' '}
                  {activeOrganization.verificationStatus})
                </span>
              )}
            </div>
            <p className="text-[var(--sw-muted)]">
              {activeOrganization.description}
            </p>
            <div className="text-[var(--sw-ink)]">
              <strong>Public Fields Shown:</strong> Display Name, Type (
              {activeOrganization.organizationType}), Official Website (
              {activeOrganization.officialWebsite}), City/State (
              {activeOrganization.city}, {activeOrganization.stateRegion}),
              Public Contact ({activeOrganization.publicContactInfo}), and
              Published Opportunities.
            </div>
            <div className="text-[var(--sw-muted)] pt-1 border-t border-[var(--sw-border)]">
              <strong className="text-[var(--sw-ink)]">
                Private / Verification-Only Fields Hidden:
              </strong>{' '}
              Registration identifiers, representative work email,
              Verification Documents, and Unpublished Draft/Pending Listings.
            </div>
          </div>
          <div className="flex justify-end">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowPublicProfilePreview(false)}
            >
              Close Preview
            </Button>
          </div>
        </div>
      </AccessibleModal>
    </div>
  );
}
