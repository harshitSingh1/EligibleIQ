'use client';

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import Link from 'next/link';
import BrandLogo from '@/components/BrandLogo';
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
} from 'lucide-react';
import { auth } from '@/lib/firebase';
import { useFirebase } from './FirebaseProvider';
import { ThemeToggle } from './ThemeToggle';
import AuthenticationModal from './AuthenticationModal';
import {
  AcademicStage,
  DeadlineType,
  INITIAL_OPPORTUNITIES,
  OPPORTUNITY_CATEGORIES,
  OpportunityCategory,
  OpportunityRecord,
  WorkMode,
} from '@/lib/opportunities-data';
import {
  buildInitialOrganizationCampaigns,
  buildInitialOrganizationSubmissions,
  buildPublicCampaignPageView,
  buildPublicOrganizationProfileView,
  CAMPAIGN_TYPES,
  CampaignType,
  computeOrganizationAnalytics,
  computeOrganizationDashboardMetrics,
  createOrUpdateOrganizationCampaign,
  filterRecordsByTenant,
  getVerificationRequirementsForOrgType,
  hasOrganizationPermission,
  INITIAL_ORGANIZATION_ACCOUNTS,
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
}

export function OrganizationPortalWorkspace({
  mode,
  initialDashboardTab = 'overview',
  slug,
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
  const [organizations, setOrganizations] = useState<OrganizationAccount[]>(
    privateMode ? [] : INITIAL_ORGANIZATION_ACCOUNTS
  );
  const [memberships, setMemberships] = useState<OrganizationMemberRecord[]>([]);
  const [invitations, setInvitations] = useState<
    OrganizationInvitationRecord[]
  >([]);
  const [submissions, setSubmissions] = useState<
    OrganizationOpportunitySubmission[]
  >(() => privateMode ? [] : buildInitialOrganizationSubmissions());
  const [campaigns, setCampaigns] = useState<OrganizationCampaignRecord[]>(() =>
    privateMode ? [] : buildInitialOrganizationCampaigns()
  );
  const [verificationDocs, setVerificationDocs] = useState<
    OrganizationVerificationDocument[]
  >([]);
  const [notifications, setNotifications] = useState<OrganizationNotificationRecord[]>([]);
  const [activities, setActivities] = useState<OrganizationActivityEvent[]>([]);
  const [allOpportunities, setAllOpportunities] =
    useState<OpportunityRecord[]>(privateMode ? [] : INITIAL_OPPORTUNITIES);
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
  // REGISTRATION FORM STATE (PHASE 3.2)
  // ============================================================================
  const [regForm, setRegForm] = useState<RegisterOrganizationInput>({
    displayName: '',
    legalName: '',
    organizationType: 'Company',
    officialWebsite: 'https://',
    country: 'India',
    stateRegion: 'Karnataka',
    city: 'Bengaluru',
    description: '',
    industryDomain: 'Software, AI & Engineering',
    organizationSize: '50–250 Employees',
    foundedYear: 2021,
    officialContactEmail: user?.email || '',
    publicContactInfo: '',
    representativeName: user?.displayName || '',
    representativeDesignation: 'Head of University Recruiting',
    representativeWorkEmail: user?.email || '',
    representativePhone: '',
    registrationIdentifier: '',
    authorityProofSummary: '',
    supportingReferences: '',
    verificationNotesFromOrg: '',
    submitForVerificationImmediately: true,
  });
  const [regErrors, setRegErrors] = useState<Record<string, string>>({});

  // ============================================================================
  // 6-STEP OPPORTUNITY SUBMISSION FORM STATE (PHASE 6.2)
  // ============================================================================
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3 | 4 | 5 | 6>(1);
  const [editingSubmissionId, setEditingSubmissionId] = useState<string | null>(
    null
  );
  const [oppForm, setOppForm] = useState<
    Partial<OrganizationOpportunitySubmission>
  >({
    title: '',
    category: 'Internships',
    classification: 'Summer Internship',
    summary: '',
    eligibleStages: ['Third Year', 'Final Year'],
    eligibleDegrees: ['B.Tech / B.E.', 'M.Tech / M.E.'],
    eligibleBranches: ['Computer Science', 'Electronics'],
    eligibleBatches: [2026, 2027],
    maxExperienceMonths: 12,
    requiredSkills: ['TypeScript', 'Python', 'Data Structures'],
    locationRestrictions: 'Pan-India',
    otherEligibilityCriteria: '',
    requiredExam: 'None',
    applicationUrl: 'https://',
    openingDate: '2026-11-03',
    deadline: '2026-12-15',
    deadlineType: 'Officially announced',
    applicationInstructions:
      'Apply through the official application portal with your updated resume.',
    selectionProcess: 'Online Coding Assessment -> Technical Interviews',
    requiredDocuments: ['Resume / CV', 'Academic Transcript'],
    workMode: 'Hybrid',
    location: 'Bengaluru',
    compensation: '₹50,000 / month',
    compensationType: 'Stipend',
    duration: '8–12 Weeks',
    benefits: 'Mentorship, Certificate & Pre-Placement Offer consideration',
    importantDates: 'Applications close 2026-12-15',
    officialSourceUrl: 'https://',
    sourcePublicationDate: '2026-11-03',
    supportingReferences: '',
    clarificationContact: '',
    notesForReviewer: '',
    organizationChangeResponse: '',
  });
  const [oppDegreesText, setOppDegreesText] = useState(
    'B.Tech / B.E., M.Tech / M.E.'
  );
  const [oppBranchesText, setOppBranchesText] = useState(
    'Computer Science, Electronics, Electrical'
  );
  const [oppBatchesText, setOppBatchesText] = useState('2026, 2027');
  const [oppSkillsText, setOppSkillsText] = useState(
    'TypeScript, Python, Data Structures'
  );
  const [oppTagsText, setOppTagsText] = useState(
    'Summer 2027, Stipend, Engineering'
  );
  const [oppErrors, setOppErrors] = useState<Record<string, string>>({});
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
    startDate: '2026-11-05',
    endDate: '2026-12-31',
    applicationInstructions:
      'Review individual opportunity eligibility criteria and apply via the official links.',
    officialCampaignUrl: 'https://',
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
      setOppErrors({});
      setCampaignErrors({});
      setInviteEmail('');
      setVerifResponseText('');
      setVerifAuthorityText('');
      setShowPublicProfilePreview(false);
      setSubmissionFilter('all');
      setRegErrors({});
      setRegForm((prev) => ({
        ...prev,
        officialContactEmail: user?.email || '',
        representativeName: user?.displayName || '',
        representativeWorkEmail: user?.email || '',
      }));
      if (user?.emailVerified) void reloadWorkspace(controller.signal);
    });
    return () => controller.abort();
  }, [privateMode, isAuthReady, user, reloadWorkspace]);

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
    setOppForm({
      title: '',
      category: 'Internships',
      classification: 'Summer Internship',
      summary: '',
      eligibleStages: ['Third Year', 'Final Year'],
      eligibleDegrees: ['B.Tech / B.E.', 'M.Tech / M.E.'],
      eligibleBranches: ['Computer Science', 'Electronics'],
      eligibleBatches: [2026, 2027],
      maxExperienceMonths: 12,
      requiredSkills: ['TypeScript', 'Python', 'Data Structures'],
      locationRestrictions: 'Pan-India',
      otherEligibilityCriteria: '',
      requiredExam: 'None',
      applicationUrl: 'https://',
      openingDate: '2026-11-03',
      deadline: '2026-12-15',
      deadlineType: 'Officially announced',
      applicationInstructions:
        'Apply through the official application portal with your updated resume.',
      selectionProcess: 'Online Coding Assessment -> Technical Interviews',
      requiredDocuments: ['Resume / CV', 'Academic Transcript'],
      workMode: 'Hybrid',
      location: 'Bengaluru',
      compensation: '₹50,000 / month',
      compensationType: 'Stipend',
      duration: '8–12 Weeks',
      benefits: 'Mentorship, Certificate & Pre-Placement Offer consideration',
      importantDates: 'Applications close 2026-12-15',
      officialSourceUrl: 'https://',
      sourcePublicationDate: '2026-11-03',
      supportingReferences: '',
      clarificationContact: '',
      notesForReviewer: '',
      organizationChangeResponse: '',
    });
    setCampaignErrors({});
    setCampaignForm({
      title: '',
      description: '',
      campaignType: 'Summer Internship Program',
      associatedOpportunityIds: [],
      startDate: '2026-11-05',
      endDate: '2026-12-31',
      applicationInstructions:
        'Review individual opportunity eligibility criteria and apply via the official links.',
      officialCampaignUrl: 'https://',
    });
    setInviteEmail('');
    setVerifResponseText('');
    setShowPublicProfilePreview(false);
    setSubmissionFilter('all');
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

  const handleRegisterOrganization = async (e: React.FormEvent, submitImmediately: boolean) => {
    e.preventDefault();
    setRegErrors({});
    if (!user?.emailVerified) { openAuthModal({ mode: 'login' }); return; }
    const validation = registerOrganizationAccount({ input: { ...regForm, submitForVerificationImmediately: submitImmediately }, creatorUser: { uid: user.uid, email: user.email || '', displayName: user.displayName }, existingOrganizations: [] });
    if (!validation.success) { setRegErrors(validation.errors || { form: 'Invalid registration.' }); return; }
    try {
      const result = await mutateWorkspace('/api/v1/organizations', { ...regForm, submitForVerificationImmediately: submitImmediately });
      setActiveOrgId(result.organizationId);
      showBanner('success', 'Organization and owner membership saved.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Registration failed.';
      setRegErrors({ form: message }); showBanner('error', message);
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
    setWizardStep(1);
    setActiveTab('create_opportunity');
  };

  const handleStartNewOpportunity = () => {
    if (!activeOrganization) return;
    setEditingSubmissionId(null);
    setOppForm({
      title: '',
      category: 'Internships',
      classification: 'Summer Internship',
      summary: '',
      eligibleStages: ['Third Year', 'Final Year'],
      eligibleDegrees: ['B.Tech / B.E.', 'M.Tech / M.E.'],
      eligibleBranches: ['Computer Science', 'Electronics'],
      eligibleBatches: [2026, 2027],
      maxExperienceMonths: 12,
      requiredSkills: ['TypeScript', 'Python', 'Data Structures'],
      locationRestrictions: 'Pan-India',
      otherEligibilityCriteria: '',
      requiredExam: 'None',
      applicationUrl: activeOrganization.officialWebsite || 'https://',
      openingDate: '2026-11-03',
      deadline: '2026-12-15',
      deadlineType: 'Officially announced',
      applicationInstructions:
        'Apply via the official portal with your updated resume and academic transcripts.',
      selectionProcess: 'Online Assessment -> Technical Interviews',
      requiredDocuments: ['Resume / CV', 'Academic Transcript'],
      workMode: 'Hybrid',
      location: activeOrganization.city || 'Bengaluru',
      compensation: '₹50,000 / month',
      compensationType: 'Stipend',
      duration: '8–12 Weeks',
      benefits: 'Mentorship & Certificate',
      importantDates: 'Applications close 2026-12-15',
      officialSourceUrl: activeOrganization.officialWebsite || 'https://',
      sourcePublicationDate: '2026-11-03',
      supportingReferences: activeOrganization.officialWebsite || '',
      clarificationContact: activeOrganization.officialContactEmail,
      notesForReviewer: '',
      organizationChangeResponse: '',
    });
    setWizardStep(1);
    setActiveTab('create_opportunity');
  };

  const handleSaveOrSubmitOpportunity = async (
    targetAction: 'save_draft' | 'submit_for_review'
  ) => {
    if (!activeOrganization || !user?.uid || !user?.email) return;
    setOppErrors({});

    const degrees = oppDegreesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const branches = oppBranchesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const batches = oppBatchesText
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => !Number.isNaN(n));
    const skills = oppSkillsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const tags = oppTagsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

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
        eligibleDegrees: degrees,
        eligibleBranches: branches,
        eligibleBatches: batches,
        requiredSkills: skills,
        tags,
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
      setOppErrors(
        result.errors || { form: 'Please fix the validation errors.' }
      );
      showBanner(
        'error',
        result.errors?.form ||
          'Please complete all required opportunity fields before proceeding.'
      );
      return;
    }

    try {
      await mutateWorkspace('/api/v1/organizations/'+encodeURIComponent(activeOrganization.id)+'/opportunities',{...result.submission,action:targetAction,...(editingSubmissionId?{recordId:editingSubmissionId}:{})});
      showBanner('success',targetAction==='submit_for_review'?'Opportunity submitted for review.':'Opportunity draft saved.');
      setActiveTab('submissions');
    } catch(error){showBanner('error',error instanceof Error?error.message:'Opportunity could not be saved.');}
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

    try {await mutateWorkspace('/api/v1/organizations/'+encodeURIComponent(activeOrganization.id)+'/campaigns',{...campaignForm,action:targetAction});showBanner('success',targetAction==='submit_for_review'?'Campaign submitted for review.':'Campaign draft saved.');setCampaignForm(prev=>({...prev,title:'',description:'',associatedOpportunityIds:[]}));}catch(error){showBanner('error',error instanceof Error?error.message:'Campaign could not be saved.');}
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
    const targetOrg = organizations.find(
      (o) => o.slug === slug || o.id === slug
    );
    const publicView = targetOrg
      ? buildPublicOrganizationProfileView({
          organization: targetOrg,
          allOpportunities,
        })
      : null;

    return (
      <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0B1020] text-[#0F172A] dark:text-[#F8FAFC] flex flex-col">
        <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#121A2F]/95 backdrop-blur border-b border-[#D9E1EC] dark:border-[#293650] px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Link
              href="/organizations"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#A7B4CC] hover:text-[#6D28D9] dark:hover:text-[#22D3EE]"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Organizations Directory</span>
            </Link>
            <span className="text-[#D9E1EC] dark:text-[#293650]">|</span>
            <Link
              href="/"
              className="font-display font-bold text-base tracking-tight"
            >
              MaukaLoop
            </Link>
          </div>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <Link
              href="/organization"
              className="px-3.5 py-2 rounded-xl bg-[#6D28D9] text-white text-xs font-semibold hover:bg-[#5B21B6]"
            >
              Organization Portal
            </Link>
          </div>
        </header>

        <main className="max-w-5xl mx-auto w-full px-4 sm:px-8 py-10 space-y-8">
          {!publicView ? (
            <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-8 text-center space-y-4">
              <Building2 className="w-10 h-10 text-[#6D28D9] mx-auto" />
              <h1 className="font-display font-bold text-xl">
                Organization Profile Not Available
              </h1>
              <p className="text-sm text-[#475569] dark:text-[#A7B4CC] max-w-md mx-auto">
                This organization profile either does not exist or is not
                currently available for public viewing.
              </p>
              <Link
                href="/organizations"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#6D28D9] text-white text-xs font-semibold"
              >
                Browse Partner Organizations
              </Link>
            </div>
          ) : (
            <>
              <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-6 sm:p-8 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="flex items-start gap-4">
                    <div className="w-14 h-14 rounded-2xl bg-[#6D28D9]/10 dark:bg-[#8B5CF6]/20 border border-[#6D28D9]/30 flex items-center justify-center font-display font-bold text-xl text-[#6D28D9] dark:text-[#C4B5FD] shrink-0">
                      {publicView.displayName.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h1 className="font-display font-bold text-2xl tracking-tight">
                          {publicView.displayName}
                        </h1>
                        {publicView.isVerified && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                            <ShieldCheck className="w-4 h-4" />
                            <span>Verified Organization</span>
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#475569] dark:text-[#A7B4CC]">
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
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#D9E1EC] dark:border-[#293650] text-xs font-semibold hover:border-[#6D28D9]"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>Official Website</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>

                <p className="text-sm text-[#475569] dark:text-[#A7B4CC] leading-relaxed">
                  {publicView.description}
                </p>

                <div className="pt-4 border-t border-[#D9E1EC] dark:border-[#293650] flex flex-wrap items-center gap-6 text-xs text-[#475569] dark:text-[#A7B4CC]">
                  <span>
                    Public Contact:{' '}
                    <strong className="text-[#0F172A] dark:text-[#F8FAFC]">
                      {publicView.publicContactInfo}
                    </strong>
                  </span>
                  {publicView.foundedYear && (
                    <span>Founded: {publicView.foundedYear}</span>
                  )}
                  {publicView.organizationSize && (
                    <span>Scale: {publicView.organizationSize}</span>
                  )}
                </div>
              </div>

              <div className="space-y-4">
                <h2 className="font-display font-bold text-lg">
                  Published Opportunities ({publicView.publishedOpportunities.length})
                </h2>
                {publicView.publishedOpportunities.length === 0 ? (
                  <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-8 text-center text-xs text-[#475569] dark:text-[#A7B4CC]">
                    No published opportunities are currently open for this
                    organization.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {publicView.publishedOpportunities.map((opp) => (
                      <div
                        key={opp.id}
                        className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-5 space-y-3"
                      >
                        <div className="text-xs text-[#475569] dark:text-[#A7B4CC]">
                          {opp.category} · {opp.classification} · Deadline:{' '}
                          <span className="font-mono font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                            {opp.deadline}
                          </span>
                        </div>
                        <h3 className="font-display font-bold text-base">
                          {opp.title}
                        </h3>
                        <p className="text-xs text-[#475569] dark:text-[#A7B4CC] line-clamp-2">
                          {opp.summary}
                        </p>
                        <div className="flex items-center justify-between pt-2 text-xs">
                          <span className="font-semibold text-[#6D28D9] dark:text-[#22D3EE]">
                            {opp.compensation}
                          </span>
                          <a
                            href={opp.officialUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold underline"
                          >
                            <span>Official Link</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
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
    const targetCamp = campaigns.find(
      (c) => c.slug === slug || c.id === slug
    );
    const parentOrg = targetCamp
      ? organizations.find((o) => o.id === targetCamp.organizationId) || null
      : null;
    const campaignPage = targetCamp
      ? buildPublicCampaignPageView({
          campaign: targetCamp,
          organization: parentOrg,
          allOpportunities,
        })
      : null;

    return (
      <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0B1020] text-[#0F172A] dark:text-[#F8FAFC] flex flex-col">
        <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#121A2F]/95 backdrop-blur border-b border-[#D9E1EC] dark:border-[#293650] px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Link
              href="/organizations"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#A7B4CC] hover:text-[#6D28D9]"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Campaigns &amp; Organizations</span>
            </Link>
            <span className="text-[#D9E1EC] dark:text-[#293650]">|</span>
            <Link href="/" className="font-display font-bold text-base">
              MaukaLoop
            </Link>
          </div>
          <ThemeToggle />
        </header>

        <main className="max-w-5xl mx-auto w-full px-4 sm:px-8 py-10 space-y-8">
          {!campaignPage ? (
            <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-8 text-center space-y-4">
              <Megaphone className="w-10 h-10 text-[#6D28D9] mx-auto" />
              <h1 className="font-display font-bold text-xl">
                Campaign Page Unavailable
              </h1>
              <p className="text-sm text-[#475569] dark:text-[#A7B4CC] max-w-md mx-auto">
                This campaign is either not yet approved for public display or
                has been archived.
              </p>
              <Link
                href="/organizations"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#6D28D9] text-white text-xs font-semibold"
              >
                Return to Organizations Portal
              </Link>
            </div>
          ) : (
            <>
              <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-6 sm:p-8 space-y-4">
                <div className="text-xs font-semibold text-[#6D28D9] dark:text-[#22D3EE]">
                  {campaignPage.campaign.campaignType} ·{' '}
                  {campaignPage.campaign.organizationName} · Active Window:{' '}
                  <span className="font-mono">
                    {campaignPage.campaign.startDate} to{' '}
                    {campaignPage.campaign.endDate}
                  </span>
                </div>
                <h1 className="font-display font-bold text-2xl sm:text-3xl tracking-tight">
                  {campaignPage.campaign.title}
                </h1>
                <p className="text-sm text-[#475569] dark:text-[#A7B4CC] leading-relaxed">
                  {campaignPage.campaign.description}
                </p>
                {campaignPage.campaign.applicationInstructions && (
                  <div className="rounded-xl bg-[#EEF2F7] dark:bg-[#0B1020] p-4 text-xs text-[#475569] dark:text-[#A7B4CC]">
                    <strong className="text-[#0F172A] dark:text-[#F8FAFC]">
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
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#6D28D9] text-white text-xs font-semibold"
                  >
                    <span>Visit Official Campaign Portal</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  {campaignPage.organizationPublicView && (
                    <Link
                      href={`/organizations/${campaignPage.organizationPublicView.slug}`}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#D9E1EC] dark:border-[#293650] text-xs font-semibold"
                    >
                      <span>
                        View {campaignPage.organizationPublicView.displayName}{' '}
                        Profile
                      </span>
                    </Link>
                  )}
                </div>
              </div>

              <div className="space-y-4">
                <h2 className="font-display font-bold text-lg">
                  Published Opportunities in This Campaign (
                  {campaignPage.publishedOpportunities.length})
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {campaignPage.publishedOpportunities.map((opp) => (
                    <div
                      key={opp.id}
                      className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-5 space-y-3"
                    >
                      <div className="text-xs text-[#475569] dark:text-[#A7B4CC]">
                        {opp.category} · Deadline:{' '}
                        <span className="font-mono font-semibold">
                          {opp.deadline}
                        </span>
                      </div>
                      <h3 className="font-display font-bold text-base">
                        {opp.title}
                      </h3>
                      <p className="text-xs text-[#475569] dark:text-[#A7B4CC]">
                        {opp.summary}
                      </p>
                      <div className="flex items-center justify-between pt-2 text-xs">
                        <span className="font-semibold text-[#6D28D9] dark:text-[#22D3EE]">
                          {opp.compensation}
                        </span>
                        <a
                          href={opp.officialUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold underline"
                        >
                          <span>Apply Officially</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </main>
      </div>
    );
  }

  // ============================================================================
  // VIEW 3: PUBLIC ORGANIZATION LANDING PAGE (`/organizations`) (PHASE 3.1)
  // ============================================================================
  if (mode === 'landing') {
    const verifiedOrgs = organizations.filter(
      (o) =>
        o.verificationStatus === 'Verified' &&
        o.organizationStatus === 'Verified'
    );
    const publishedCampaigns = campaigns.filter(
      (c) => c.status === 'Published' && c.publicVisibility
    );

    return (
      <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0B1020] text-[#0F172A] dark:text-[#F8FAFC] flex flex-col">
        {/* Top Bar Contract */}
        <header className="sticky top-0 z-30 eiq-glass-nav px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
          <Link
            href="/"
            className="flex items-center gap-2.5 shrink-0"
          >
            <BrandLogo size="sm" showWordmark={true} />
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#475569] dark:text-[#A7B4CC]">
            <a
              href="#benefits"
              className="hover:text-[#0F172A] dark:hover:text-white whitespace-nowrap shrink-0"
            >
              Benefits
            </a>
            <a
              href="#verification-process"
              className="hover:text-[#0F172A] dark:hover:text-white whitespace-nowrap shrink-0"
            >
              Verification
            </a>
            <a
              href="#partner-directory"
              className="hover:text-[#0F172A] dark:hover:text-white whitespace-nowrap shrink-0"
            >
              Organizations
            </a>
            <Link
              href="/organization"
              className="hover:text-[#0F172A] dark:hover:text-white whitespace-nowrap shrink-0"
            >
              Organization Dashboard
            </Link>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <ThemeToggle />
            <Link
              href="/organizations/register"
              className="px-4 py-2 rounded-xl bg-[#6D28D9] text-white text-xs font-semibold hover:bg-[#5B21B6] whitespace-nowrap shrink-0"
            >
              Get Started
            </Link>
          </div>
        </header>

        <main className="max-w-6xl mx-auto w-full px-4 sm:px-8 py-12 space-y-16">
          {/* Hero Section (Phase 3.1 exact headline & supporting copy) */}
          <section className="rounded-3xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-8 sm:p-12 space-y-6">
            <div className="text-xs font-semibold text-[#6D28D9] dark:text-[#22D3EE]">
              Employer, University &amp; Organization Portal · Editorial
              Verification Standard
            </div>
            <h1 className="font-display font-bold text-3xl sm:text-5xl tracking-tight max-w-3xl leading-tight">
              Reach the students who are ready for their next opportunity.
            </h1>
            <p className="text-base sm:text-lg text-[#475569] dark:text-[#A7B4CC] max-w-3xl leading-relaxed">
              Publish internships, jobs, scholarships, competitions, and student
              programs through a platform designed around eligibility,
              discovery, and trusted opportunity information.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                href="/organizations/register"
                className="px-5 py-3 rounded-xl bg-[#6D28D9] hover:bg-[#5B21B6] text-white text-sm font-semibold inline-flex items-center gap-2"
              >
                <span>Get Started — Register Organization</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                href="/organization"
                className="px-5 py-3 rounded-xl border border-[#D9E1EC] dark:border-[#293650] hover:border-[#6D28D9] text-sm font-semibold"
              >
                Open Organization Dashboard
              </Link>
              {!user && (
                <button
                  type="button"
                  onClick={() => openAuthModal({ mode: 'login' })}
                  className="px-5 py-3 rounded-xl text-sm font-semibold text-[#6D28D9] dark:text-[#22D3EE] underline cursor-pointer"
                >
                  Sign In to Existing Account
                </button>
              )}
            </div>
          </section>

          {/* Benefits by Institution Type */}
          <section id="benefits" className="space-y-6">
            <div className="space-y-2">
              <h2 className="font-display font-bold text-2xl tracking-tight">
                Built for Every Institution Creating Student Opportunities
              </h2>
              <p className="text-sm text-[#475569] dark:text-[#A7B4CC]">
                Structured eligibility matching ensures students see clear
                degree, graduation batch, and deadline requirements before
                clicking your official application link.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-6 space-y-3">
                <h3 className="font-display font-bold text-base">
                  01. For Employers &amp; Engineering Teams
                </h3>
                <p className="text-xs text-[#475569] dark:text-[#A7B4CC] leading-relaxed">
                  Publish internships, graduate hiring roles, and apprenticeships
                  with explicit degree, branch, graduation year, and skill
                  criteria so eligible candidates discover your official portal
                  before deadlines close.
                </p>
              </div>

              <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-6 space-y-3">
                <h3 className="font-display font-bold text-base">
                  02. For Colleges, Universities &amp; Research Labs
                </h3>
                <p className="text-xs text-[#475569] dark:text-[#A7B4CC] leading-relaxed">
                  Share summer research fellowships, doctoral workshops, and
                  academic symposiums with verified institutional attribution
                  and direct links to your `.ac.in` or `.edu` application
                  systems.
                </p>
              </div>

              <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-6 space-y-3">
                <h3 className="font-display font-bold text-base">
                  03. For Startups, Nonprofits &amp; Hackathons
                </h3>
                <p className="text-xs text-[#475569] dark:text-[#A7B4CC] leading-relaxed">
                  Organize multi-opportunity recruitment drives, national
                  scholarships, open-source cohorts, and hackathon series
                  through dedicated Campaign pages.
                </p>
              </div>
            </div>
          </section>

          {/* How Verification, Opportunity Review & Campaigns Work */}
          <section
            id="verification-process"
            className="rounded-3xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-8 space-y-6"
          >
            <h2 className="font-display font-bold text-2xl tracking-tight">
              How Verification, Editorial Review &amp; Campaigns Work
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
              <div className="space-y-2">
                <div className="font-display font-bold text-sm text-[#6D28D9] dark:text-[#22D3EE]">
                  Step 1 · Organization Verification
                </div>
                <p className="text-[#475569] dark:text-[#A7B4CC] leading-relaxed">
                  Submit your official domain, representative work email, and
                  type-specific authority details. EligibleIQ moderators verify
                  every organization before awarding a Verified Partner badge.
                </p>
              </div>
              <div className="space-y-2">
                <div className="font-display font-bold text-sm text-[#6D28D9] dark:text-[#22D3EE]">
                  Step 2 · 10-Point Opportunity Moderation
                </div>
                <p className="text-[#475569] dark:text-[#A7B4CC] leading-relaxed">
                  Organizations submit opportunities into the EligibleIQ CMS
                  review queue. Every listing undergoes our 10-point source,
                  eligibility, deadline, and compensation honesty check before
                  going live.
                </p>
              </div>
              <div className="space-y-2">
                <div className="font-display font-bold text-sm text-[#6D28D9] dark:text-[#22D3EE]">
                  Step 3 · Multi-Opportunity Campaigns
                </div>
                <p className="text-[#475569] dark:text-[#A7B4CC] leading-relaxed">
                  Group related internships, fellowships, or regional tracks
                  into a cohesive Campaign page with shared dates and
                  instructions.
                </p>
              </div>
            </div>
          </section>

          {/* Verified Partner Organizations Directory */}
          <section id="partner-directory" className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="font-display font-bold text-2xl tracking-tight">
                  Verified Organizations &amp; Active Campaigns
                </h2>
                <p className="text-xs text-[#475569] dark:text-[#A7B4CC]">
                  Showing organizations and campaigns currently verified by
                  EligibleIQ moderators.
                </p>
              </div>
              <Link
                href="/organizations/register"
                className="text-xs font-semibold text-[#6D28D9] dark:text-[#22D3EE] underline"
              >
                Register your organization →
              </Link>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {verifiedOrgs.map((org) => (
                <div
                  key={org.id}
                  className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-[#475569] dark:text-[#A7B4CC]">
                        {org.organizationType} · {org.city}, {org.stateRegion}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Verified</span>
                      </span>
                    </div>
                    <h3 className="font-display font-bold text-base">
                      {org.displayName}
                    </h3>
                    <p className="text-xs text-[#475569] dark:text-[#A7B4CC] line-clamp-2">
                      {org.description}
                    </p>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[#D9E1EC] dark:border-[#293650] text-xs">
                    <span className="text-[#475569] dark:text-[#A7B4CC]">
                      {org.industryDomain}
                    </span>
                    <Link
                      href={`/organizations/${org.slug}`}
                      className="font-semibold text-[#6D28D9] dark:text-[#22D3EE] hover:underline"
                    >
                      View Public Profile →
                    </Link>
                  </div>
                </div>
              ))}
            </div>

            {publishedCampaigns.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                {publishedCampaigns.map((camp) => (
                  <div
                    key={camp.id}
                    className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-5 space-y-3"
                  >
                    <div className="text-xs text-[#6D28D9] dark:text-[#22D3EE] font-semibold">
                      Active Campaign · {camp.campaignType}
                    </div>
                    <h3 className="font-display font-bold text-base">
                      {camp.title}
                    </h3>
                    <p className="text-xs text-[#475569] dark:text-[#A7B4CC] line-clamp-2">
                      {camp.description}
                    </p>
                    <div className="flex items-center justify-between pt-2 text-xs">
                      <span className="font-mono text-[#475569] dark:text-[#A7B4CC]">
                        {camp.startDate} → {camp.endDate}
                      </span>
                      <Link
                        href={`/campaigns/${camp.slug}`}
                        className="font-semibold text-[#6D28D9] dark:text-[#22D3EE] hover:underline"
                      >
                        Explore Campaign →
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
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
  // VIEW 4: ORGANIZATION REGISTRATION & ONBOARDING (`/organizations/register`)
  // ============================================================================
  if (mode === 'register') {
    const reqSpec = getVerificationRequirementsForOrgType(
      regForm.organizationType
    );

    return (
      <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0B1020] text-[#0F172A] dark:text-[#F8FAFC] flex flex-col">
        <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#121A2F]/95 backdrop-blur border-b border-[#D9E1EC] dark:border-[#293650] px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Link
              href="/organizations"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#A7B4CC]"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Organizations</span>
            </Link>
            <span className="text-[#D9E1EC] dark:text-[#293650]">|</span>
            <span className="font-display font-bold text-sm">
              Organization Registration &amp; Verification Onboarding
            </span>
          </div>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <Link
              href="/organization"
              className="px-3.5 py-2 rounded-xl border border-[#D9E1EC] dark:border-[#293650] text-xs font-semibold"
            >
              Go to Workspace
            </Link>
          </div>
        </header>

        <main className="max-w-4xl mx-auto w-full px-4 sm:px-8 py-10 space-y-6">
          {banner && (
            <div
              className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
                banner.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
              }`}
            >
              <span>{banner.text}</span>
              <Link
                href="/organization"
                className="font-semibold underline shrink-0"
              >
                Open Organization Dashboard →
              </Link>
            </div>
          )}

          {!user ? (
            <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-8 text-center space-y-4">
              <Lock className="w-10 h-10 text-[#6D28D9] mx-auto" />
              <h1 className="font-display font-bold text-xl">
                Sign In to Register an Organization
              </h1>
              <p className="text-sm text-[#475569] dark:text-[#A7B4CC] max-w-lg mx-auto">
                Your personal authentication identity remains separate from your
                organization workspace, allowing you to manage organization
                profiles and invite team members securely.
              </p>
              <Button
                variant="primary"
                onClick={() => openAuthModal({ mode: 'login' })}
              >
                Sign In / Create Account
              </Button>
            </div>
          ) : (
            <form
              onSubmit={(e) => handleRegisterOrganization(e, true)}
              className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-6 sm:p-8 space-y-8"
            >
              <div className="space-y-1">
                <h1 className="font-display font-bold text-2xl">
                  Register Your Organization on EligibleIQ
                </h1>
                <p className="text-xs text-[#475569] dark:text-[#A7B4CC]">
                  Organizations are never automatically marked Verified on
                  signup. Submitting this form places your organization in the
                  EligibleIQ Admin Verification Queue while giving you immediate
                  access to prepare opportunity drafts.
                </p>
              </div>

              {regErrors.form && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-xs text-rose-600 dark:text-rose-300">
                  {regErrors.form}
                </div>
              )}

              {/* Section 1: Organization Information */}
              <div className="space-y-4">
                <h2 className="font-display font-bold text-base border-b border-[#D9E1EC] dark:border-[#293650] pb-2">
                  1. Organization Information
                </h2>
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
                    label="Legal Organization Name (if different)"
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
                        placeholder="e.g. Tata Elxsi Limited"
                      />
                    )}
                  </FormField>

                  <FormField
                    label="Organization Type"
                    required
                    error={regErrors.organizationType}
                  >
                    {(fp) => (
                      <SelectInput
                        {...fp}
                        value={regForm.organizationType}
                        onChange={(e) =>
                          setRegForm((p) => ({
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

                  <FormField
                    label="Official Website"
                    required
                    error={regErrors.officialWebsite}
                  >
                    {(fp) => (
                      <TextInput
                        {...fp}
                        value={regForm.officialWebsite}
                        onChange={(e) =>
                          setRegForm((p) => ({
                            ...p,
                            officialWebsite: e.target.value,
                          }))
                        }
                        placeholder={reqSpec.expectedDomainHint}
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

                  <FormField label="Country" required error={regErrors.country}>
                    {(fp) => (
                      <TextInput
                        {...fp}
                        value={regForm.country}
                        onChange={(e) =>
                          setRegForm((p) => ({ ...p, country: e.target.value }))
                        }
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
                      />
                    )}
                  </FormField>

                  <FormField label="City" required error={regErrors.city}>
                    {(fp) => (
                      <TextInput
                        {...fp}
                        value={regForm.city}
                        onChange={(e) =>
                          setRegForm((p) => ({ ...p, city: e.target.value }))
                        }
                      />
                    )}
                  </FormField>

                  <FormField label="Organization Size (Optional)">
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
                        placeholder="e.g. 500+ Employees / 4,000 Students"
                      />
                    )}
                  </FormField>

                  <div className="sm:col-span-2">
                    <FormField
                      label="Organization Description (20–1,200 characters)"
                      required
                      error={regErrors.description}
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
                          placeholder="Describe your organization, student programs, research focus, or hiring initiatives..."
                        />
                      )}
                    </FormField>
                  </div>
                </div>
              </div>

              {/* Section 2: Representative Information */}
              <div className="space-y-4">
                <h2 className="font-display font-bold text-base border-b border-[#D9E1EC] dark:border-[#293650] pb-2">
                  2. Authorized Representative Information
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
                      />
                    )}
                  </FormField>

                  <FormField
                    label="Official Designation"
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
                      />
                    )}
                  </FormField>

                  <FormField
                    label="Official Work Email"
                    required
                    error={regErrors.representativeWorkEmail}
                  >
                    {(fp) => (
                      <TextInput
                        {...fp}
                        value={regForm.representativeWorkEmail}
                        onChange={(e) =>
                          setRegForm((p) => ({
                            ...p,
                            representativeWorkEmail: e.target.value,
                          }))
                        }
                      />
                    )}
                  </FormField>
                </div>
              </div>

              {/* Section 3: Configurable Verification Requirements by Type */}
              <div className="space-y-4">
                <h2 className="font-display font-bold text-base border-b border-[#D9E1EC] dark:border-[#293650] pb-2">
                  3. Verification Evidence ({regForm.organizationType} Standard)
                </h2>
                <div className="rounded-xl bg-[#EEF2F7] dark:bg-[#0B1020] p-4 text-xs text-[#475569] dark:text-[#A7B4CC] space-y-1">
                  <div>
                    <strong className="text-[#0F172A] dark:text-[#F8FAFC]">
                      Expected Domain / Website:{' '}
                    </strong>
                    {reqSpec.expectedDomainHint}
                  </div>
                  <div>
                    <strong className="text-[#0F172A] dark:text-[#F8FAFC]">
                      Supporting Evidence Guidance:{' '}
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

                  <FormField label="Supporting Reference URL (Optional)">
                    {(fp) => (
                      <TextInput
                        {...fp}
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
                    >
                      {(fp) => (
                        <TextareaInput
                          {...fp}
                          rows={2}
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
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t border-[#D9E1EC] dark:border-[#293650]">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={(e) => handleRegisterOrganization(e, false)}
                >
                  Save as Draft Organization
                </Button>
                <Button type="submit" variant="primary">
                  Register &amp; Submit for Verification
                </Button>
              </div>
            </form>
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
    return <div className="min-h-screen flex items-center justify-center p-6"><div className="max-w-md space-y-4"><h1 className="font-bold text-xl">Organization workspace unavailable</h1><p>{workspaceError}</p><Button onClick={() => void reloadWorkspace()}>Retry</Button></div></div>;
  }
  if (!isAuthReady || (user?.emailVerified && workspaceOwnerUid !== user.uid)) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0B1020] flex items-center justify-center p-6">
        <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-8 text-center space-y-3 max-w-md w-full">
          <div className="w-8 h-8 rounded-full border-2 border-[#6D28D9] border-t-transparent animate-spin mx-auto" />
          <div className="font-display font-bold text-base">
            Verifying Organization Dashboard Session...
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0B1020] text-[#0F172A] dark:text-[#F8FAFC] flex items-center justify-center p-6">
        <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-8 max-w-lg w-full space-y-5 text-center">
          <Building2 className="w-10 h-10 text-[#6D28D9] mx-auto" />
          <h1 className="font-display font-bold text-2xl">
            Organization Dashboard Sign-In Required
          </h1>
          <p className="text-xs text-[#475569] dark:text-[#A7B4CC] leading-relaxed">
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
              className="px-4 py-2 rounded-xl border border-[#D9E1EC] dark:border-[#293650] text-xs font-semibold"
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
      <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0B1020] text-[#0F172A] dark:text-[#F8FAFC] flex items-center justify-center p-6">
        <div className="rounded-2xl border border-amber-500/40 bg-white dark:bg-[#121A2F] p-8 max-w-lg w-full space-y-5 text-center">
          <ShieldAlert className="w-10 h-10 text-amber-500 mx-auto" />
          <h1 className="font-display font-bold text-2xl">
            Verified Email Required for Organization Dashboard
          </h1>
          <p className="text-xs text-[#475569] dark:text-[#A7B4CC] leading-relaxed">
            Your account ({user.email || user.uid}) does not have a verified
            email address. Organization workspace loading, invitations, and
            membership actions fail closed until email verification is complete.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/organizations"
              className="px-4 py-2 rounded-xl bg-[#6D28D9] text-white text-xs font-semibold"
            >
              Public Organizations Overview
            </Link>
            <Link
              href="/"
              className="px-4 py-2 rounded-xl border border-[#D9E1EC] dark:border-[#293650] text-xs font-semibold"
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
      <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0B1020] text-[#0F172A] dark:text-[#F8FAFC] flex flex-col">
        <header className="eiq-glass-nav px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 font-display font-bold text-base">
            <BrandLogo size="sm" showWordmark={true} />
            <span className="text-xs font-medium text-[#64748B] dark:text-[#A7B4CC]">
              · Organization Dashboard
            </span>
          </Link>
          <ThemeToggle />
        </header>
        <main className="max-w-3xl mx-auto w-full p-6 sm:p-10 space-y-6">
          {myPendingInvitations.length > 0 && (
            <div className="rounded-2xl border border-[#6D28D9]/40 bg-white dark:bg-[#121A2F] p-6 space-y-3">
              <h2 className="font-display font-bold text-base">
                Pending Organization Team Invitations (
                {myPendingInvitations.length})
              </h2>
              {myPendingInvitations.map((inv) => (
                <div
                  key={inv.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-[#F7F8FA] dark:bg-[#0B1020] p-4 text-xs"
                >
                  <div>
                    <div className="font-semibold">{inv.organizationName}</div>
                    <div className="text-[#475569] dark:text-[#A7B4CC]">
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

          <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-8 text-center space-y-4">
            <Building2 className="w-10 h-10 text-[#6D28D9] mx-auto" />
            <h1 className="font-display font-bold text-xl">
              No Organization Dashboard Linked to {user.email}
            </h1>
            <p className="text-xs text-[#475569] dark:text-[#A7B4CC] max-w-md mx-auto leading-relaxed">
              Your personal account is active, but you are not yet a member of
              an employer, university, or nonprofit organization workspace.
            </p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              <Link
                href="/organizations/register"
                className="px-4 py-2.5 rounded-xl bg-[#6D28D9] text-white text-xs font-semibold"
              >
                Register New Organization
              </Link>
              <Link
                href="/"
                className="px-4 py-2.5 rounded-xl border border-[#D9E1EC] dark:border-[#293650] text-xs font-semibold"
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
    submissionFilter === 'all' ? true : s.workflowState === submissionFilter
  );

  return (
    <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0B1020] text-[#0F172A] dark:text-[#F8FAFC] flex flex-col">
      {/* Top Organization Dashboard Header */}
      <header className="sticky top-0 z-30 eiq-glass-nav px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs font-semibold text-[#475569] dark:text-[#A7B4CC] hover:text-[#6D28D9] shrink-0"
          >
            <BrandLogo size="sm" showWordmark={false} />
            <span className="hidden sm:inline">Discover</span>
          </Link>
          <span className="text-[#D9E1EC] dark:text-[#293650]">|</span>
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-display font-bold text-sm sm:text-base truncate">
              {activeOrganization.displayName}
            </span>
            <span className="hidden md:inline text-xs text-[#475569] dark:text-[#A7B4CC] shrink-0">
              · {activeOrganization.verificationStatus}
            </span>
          </div>
        </div>

        {/* Multi-Organization Switcher + Role Indicator + ThemeToggle */}
        <div className="flex items-center gap-2.5 shrink-0">
          {userOrganizations.length > 1 && (
            <select
              aria-label="Switch active organization workspace"
              value={activeOrganization.id}
              onChange={(e) => handleSwitchOrganization(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl bg-[#F7F8FA] dark:bg-[#0B1020] border border-[#D9E1EC] dark:border-[#293650] text-xs font-semibold"
            >
              {userOrganizations.map((org) => (
                <option key={org.id} value={org.id}>
                  Switch: {org.displayName}
                </option>
              ))}
            </select>
          )}

          <span className="hidden lg:inline text-xs text-[#475569] dark:text-[#A7B4CC]">
            Role:{' '}
            <strong className="text-[#0F172A] dark:text-[#F8FAFC]">
              {ORGANIZATION_ROLE_LABELS[activeMembership.role]}
            </strong>
          </span>

          {isAdmin && (
            <Link
              href="/admin/organizations"
              className="px-2.5 py-1.5 rounded-lg bg-[#6D28D9]/10 text-[#6D28D9] dark:text-[#C4B5FD] text-xs font-semibold"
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
            className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-2.5 space-y-1"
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
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#6D28D9] text-white'
                        : 'text-[#475569] dark:text-[#A7B4CC] hover:bg-[#EEF2F7] dark:hover:bg-[#18233B]'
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

          <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-4 space-y-2 text-xs">
            <div className="font-semibold">Public Organization Links</div>
            <Link
              href={`/organizations/${activeOrganization.slug}`}
              className="block text-[#6D28D9] dark:text-[#22D3EE] hover:underline truncate"
            >
              /organizations/{activeOrganization.slug}
            </Link>
            <Link
              href="/organizations/register"
              className="block text-[#475569] dark:text-[#A7B4CC] hover:underline"
            >
              + Register Another Organization
            </Link>
          </div>
        </aside>

        {/* Main Workspace Viewport */}
        <main className="lg:col-span-9 xl:col-span-10 space-y-6 min-w-0">
          {banner && (
            <div
              role="status"
              className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
                banner.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
              }`}
            >
              <span>{banner.text}</span>
              <button
                type="button"
                onClick={() => setBanner(null)}
                className="text-xs underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Pending Invitations Notice */}
          {myPendingInvitations.length > 0 && (
            <div className="rounded-2xl border border-[#6D28D9]/40 bg-white dark:bg-[#121A2F] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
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
            <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-5 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="font-display font-bold text-sm text-amber-800 dark:text-amber-300 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>
                    {verifInfo.headline} ({activeOrganization.verificationStatus}
                    )
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('verification')}
                  className="text-xs font-semibold underline text-amber-800 dark:text-amber-200 cursor-pointer"
                >
                  Manage Verification →
                </button>
              </div>
              <p className="text-xs text-amber-800/90 dark:text-amber-200/90">
                {verifInfo.description}
              </p>
              {activeOrganization.verificationDecisionReason && (
                <div className="text-xs font-semibold text-amber-900 dark:text-amber-100">
                  Moderator Note: {activeOrganization.verificationDecisionReason}
                </div>
              )}
            </div>
          )}

          {/* ===============================================================
              TAB 1: OVERVIEW (PHASE 5)
             =============================================================== */}
          {activeTab === 'overview' && dashboardMetrics && (
            <div className="space-y-6">
              <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs text-[#475569] dark:text-[#A7B4CC]">
                    {activeOrganization.organizationType} ·{' '}
                    {activeOrganization.city}, {activeOrganization.stateRegion}{' '}
                    · Verification:{' '}
                    <strong className="text-[#0F172A] dark:text-[#F8FAFC]">
                      {activeOrganization.verificationStatus}
                    </strong>
                  </div>
                  <h1 className="font-display font-bold text-xl sm:text-2xl">
                    Welcome, {activeMembership.displayName}
                  </h1>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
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
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setShowPublicProfilePreview(true)}
                  >
                    Preview Public Profile
                  </Button>
                </div>
              </div>

              {/* 8 Real Organization Metrics (Phase 5.2) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {[
                  {
                    label: 'Total Submitted',
                    val: dashboardMetrics.totalSubmitted,
                  },
                  {
                    label: 'Pending Review',
                    val: dashboardMetrics.pendingReview,
                  },
                  {
                    label: 'Published Live',
                    val: dashboardMetrics.publishedOpportunities,
                  },
                  {
                    label: 'Rejected Submissions',
                    val: dashboardMetrics.rejectedSubmissions,
                  },
                  {
                    label: 'Draft Opportunities',
                    val: dashboardMetrics.draftOpportunities,
                  },
                  {
                    label: 'Active Campaigns',
                    val: dashboardMetrics.activeCampaigns,
                  },
                  {
                    label: 'Campaigns Ending ≤7d',
                    val: dashboardMetrics.campaignsEndingSoon,
                  },
                  {
                    label: 'Closing Soon (≤7d)',
                    val: dashboardMetrics.opportunitiesApproachingDeadline,
                  },
                ].map((m) => (
                  <div
                    key={m.label}
                    className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-4 space-y-1"
                  >
                    <div className="text-xs text-[#475569] dark:text-[#A7B4CC]">
                      {m.label}
                    </div>
                    <div className="font-display font-bold text-2xl font-mono tabular-nums">
                      {m.val}
                    </div>
                  </div>
                ))}
              </div>

              {/* Recent Submissions & Action Required */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display font-bold text-sm">
                      Recent Opportunity Submissions ({orgSubmissions.length})
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('submissions')}
                      className="text-xs font-semibold text-[#6D28D9] dark:text-[#22D3EE] cursor-pointer"
                    >
                      View All →
                    </button>
                  </div>

                  {orgSubmissions.length === 0 ? (
                    <div className="rounded-xl bg-[#F7F8FA] dark:bg-[#0B1020] p-6 text-center space-y-3">
                      <div className="font-semibold text-sm">
                        No opportunities yet
                      </div>
                      <p className="text-xs text-[#475569] dark:text-[#A7B4CC]">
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
                    <div className="space-y-2.5">
                      {orgSubmissions.slice(0, 4).map((sub) => (
                        <div
                          key={sub.id}
                          className="rounded-xl bg-[#F7F8FA] dark:bg-[#0B1020] border border-[#D9E1EC] dark:border-[#293650] p-3.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold truncate">
                              {sub.title}
                            </div>
                            <div className="text-[#475569] dark:text-[#A7B4CC]">
                              {sub.category} · Deadline: {sub.deadline} ·{' '}
                              <strong className="text-[#6D28D9] dark:text-[#22D3EE]">
                                {ORG_SUBMISSION_STATE_LABELS[sub.workflowState]}
                              </strong>
                            </div>
                          </div>
                          {hasOrganizationPermission(
                            activeMembership.role,
                            'create_edit_opportunity'
                          ) && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handleLoadSubmissionForEdit(sub)}
                            >
                              Edit
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display font-bold text-sm">
                      Campaigns Overview ({orgCampaigns.length})
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('campaigns')}
                      className="text-xs font-semibold text-[#6D28D9] dark:text-[#22D3EE] cursor-pointer"
                    >
                      Manage Campaigns →
                    </button>
                  </div>

                  {orgCampaigns.length === 0 ? (
                    <div className="rounded-xl bg-[#F7F8FA] dark:bg-[#0B1020] p-6 text-center space-y-3">
                      <div className="font-semibold text-sm">No campaigns</div>
                      <p className="text-xs text-[#475569] dark:text-[#A7B4CC]">
                        Bring your programs together in one place with your
                        first campaign.
                      </p>
                      {hasOrganizationPermission(
                        activeMembership.role,
                        'create_edit_campaign'
                      ) && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setActiveTab('campaigns')}
                        >
                          Create Campaign
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {orgCampaigns.map((camp) => (
                        <div
                          key={camp.id}
                          className="rounded-xl bg-[#F7F8FA] dark:bg-[#0B1020] border border-[#D9E1EC] dark:border-[#293650] p-3.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold truncate">
                              {camp.title}
                            </div>
                            <div className="text-[#475569] dark:text-[#A7B4CC]">
                              {camp.campaignType} · {camp.startDate} to{' '}
                              {camp.endDate} · Status:{' '}
                              <strong>{camp.status}</strong>
                            </div>
                          </div>
                          {camp.status === 'Published' && (
                            <Link
                              href={`/campaigns/${camp.slug}`}
                              className="text-xs font-semibold text-[#6D28D9] dark:text-[#22D3EE] underline shrink-0"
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
          )}

          {/* ===============================================================
              TAB 2: ORGANIZATION PROFILE EDITOR (PHASE 7)
             =============================================================== */}
          {activeTab === 'profile' && (
            <form
              onSubmit={handleSaveProfileChanges}
              className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-6 space-y-6"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h1 className="font-display font-bold text-xl">
                    Organization Profile &amp; Public Showcase
                  </h1>
                  <p className="text-xs text-[#475569] dark:text-[#A7B4CC]">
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
                <div className="flex justify-end">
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
              <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h1 className="font-display font-bold text-xl">
                    Organization Opportunities &amp; Moderation Submissions
                  </h1>
                  <p className="text-xs text-[#475569] dark:text-[#A7B4CC]">
                    Every opportunity submitted by your organization enters the
                    EligibleIQ CMS moderation workflow. Edits to published
                    listings preserve stable IDs and student application
                    references.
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
                    onClick={() => setSubmissionFilter(st)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      submissionFilter === st
                        ? 'bg-[#6D28D9] text-white'
                        : 'bg-white dark:bg-[#121A2F] border border-[#D9E1EC] dark:border-[#293650] text-[#475569] dark:text-[#A7B4CC]'
                    }`}
                  >
                    {st === 'all'
                      ? 'All Listings'
                      : ORG_SUBMISSION_STATE_LABELS[st]}
                  </button>
                ))}
              </div>

              {filteredSubmissions.length === 0 ? (
                <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-10 text-center space-y-3">
                  <div className="font-display font-bold text-base">
                    No opportunities in this view
                  </div>
                  <p className="text-xs text-[#475569] dark:text-[#A7B4CC]">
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
                      className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-5 space-y-3"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="text-xs text-[#475569] dark:text-[#A7B4CC]">
                            {sub.category} · {sub.classification} · Deadline:{' '}
                            <span className="font-mono font-semibold">
                              {sub.deadline}
                            </span>{' '}
                            · Status:{' '}
                            <strong className="text-[#6D28D9] dark:text-[#22D3EE]">
                              {ORG_SUBMISSION_STATE_LABELS[sub.workflowState]}
                            </strong>
                          </div>
                          <h3 className="font-display font-bold text-base">
                            {sub.title}
                          </h3>
                          <div className="text-[11px] font-mono text-[#475569] dark:text-[#A7B4CC]">
                            Stable ID: {sub.id} · Revision #{sub.revisionNumber}{' '}
                            · Updated: {sub.updatedAt}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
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

                      {sub.reviewerFeedback && (
                        <div className="rounded-xl bg-[#EEF2F7] dark:bg-[#0B1020] p-3 text-xs">
                          <strong className="text-[#0F172A] dark:text-[#F8FAFC]">
                            Moderator Feedback:{' '}
                          </strong>
                          <span className="text-[#475569] dark:text-[#A7B4CC]">
                            {sub.reviewerFeedback}
                          </span>
                        </div>
                      )}
                      {sub.materialChangeSummary && (
                        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-800 dark:text-amber-300">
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
              TAB 4B: 6-STEP CREATE / EDIT OPPORTUNITY WIZARD (PHASE 6.2)
             =============================================================== */}
          {activeTab === 'create_opportunity' && (
            <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-6 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#D9E1EC] dark:border-[#293650] pb-4">
                <div>
                  <h1 className="font-display font-bold text-xl">
                    {editingSubmissionId
                      ? `Edit Opportunity (${editingSubmissionId})`
                      : 'Submit New Opportunity (6-Step Guided Workflow)'}
                  </h1>
                  <p className="text-xs text-[#475569] dark:text-[#A7B4CC]">
                    Organizations cannot publish directly. Submitting places
                    your opportunity in the EligibleIQ Moderation Queue.
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setActiveTab('opportunities')}
                >
                  Back to Listings
                </Button>
              </div>

              {/* 6-Step Progress Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                {[
                  { step: 1 as const, label: '1. Basic Info' },
                  { step: 2 as const, label: '2. Eligibility' },
                  { step: 3 as const, label: '3. Application' },
                  { step: 4 as const, label: '4. Details' },
                  { step: 5 as const, label: '5. Source' },
                  { step: 6 as const, label: '6. Review & Submit' },
                ].map((s) => (
                  <button
                    key={s.step}
                    type="button"
                    onClick={() => setWizardStep(s.step)}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold text-left cursor-pointer border ${
                      wizardStep === s.step
                        ? 'bg-[#6D28D9] text-white border-[#6D28D9]'
                        : 'bg-[#F7F8FA] dark:bg-[#0B1020] border-[#D9E1EC] dark:border-[#293650] text-[#475569] dark:text-[#A7B4CC]'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              {oppErrors.form && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-xs text-rose-600 dark:text-rose-300">
                  {oppErrors.form}
                </div>
              )}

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
                          setOppForm((p) => ({ ...p, title: e.target.value }))
                        }
                        placeholder="e.g. Summer Research Fellowship 2027"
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
                          placeholder="Clear overview of the opportunity, deliverables, and impact..."
                        />
                      )}
                    </FormField>
                  </div>
                </div>
              )}

              {/* Step 2: Eligibility */}
              {wizardStep === 2 && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <div className="text-xs font-semibold">
                      Eligible Academic Stages
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {ACADEMIC_STAGES_LIST.map((stage) => {
                        const selected = (
                          oppForm.eligibleStages || []
                        ).includes(stage);
                        return (
                          <button
                            key={stage}
                            type="button"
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
                            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                              selected
                                ? 'bg-[#6D28D9] text-white border-[#6D28D9]'
                                : 'bg-[#F7F8FA] dark:bg-[#0B1020] border-[#D9E1EC] dark:border-[#293650]'
                            }`}
                          >
                            {stage}
                          </button>
                        );
                      })}
                    </div>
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
                          onChange={(e) => setOppDegreesText(e.target.value)}
                        />
                      )}
                    </FormField>

                    <FormField label="Eligible Branches (comma-separated)">
                      {(fp) => (
                        <TextInput
                          {...fp}
                          value={oppBranchesText}
                          onChange={(e) => setOppBranchesText(e.target.value)}
                        />
                      )}
                    </FormField>

                    <FormField
                      label="Eligible Graduation Years (comma-separated)"
                      required
                      error={oppErrors.eligibleBatches}
                    >
                      {(fp) => (
                        <TextInput
                          {...fp}
                          value={oppBatchesText}
                          onChange={(e) => setOppBatchesText(e.target.value)}
                        />
                      )}
                    </FormField>

                    <FormField label="Required Skills (comma-separated)">
                      {(fp) => (
                        <TextInput
                          {...fp}
                          value={oppSkillsText}
                          onChange={(e) => setOppSkillsText(e.target.value)}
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
                        />
                      )}
                    </FormField>
                  </div>
                </div>
              )}

              {/* Step 3: Application Details */}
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
                        value={oppForm.applicationUrl || ''}
                        onChange={(e) =>
                          setOppForm((p) => ({
                            ...p,
                            applicationUrl: e.target.value,
                          }))
                        }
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
                      />
                    )}
                  </FormField>

                  <FormField label="Selection Process">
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
                      />
                    )}
                  </FormField>

                  <div className="sm:col-span-2">
                    <FormField label="Application Instructions">
                      {(fp) => (
                        <TextareaInput
                          {...fp}
                          rows={2}
                          value={oppForm.applicationInstructions || ''}
                          onChange={(e) =>
                            setOppForm((p) => ({
                              ...p,
                              applicationInstructions: e.target.value,
                            }))
                          }
                        />
                      )}
                    </FormField>
                  </div>
                </div>
              )}

              {/* Step 4: Opportunity Details */}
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
                      />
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
                      />
                    )}
                  </FormField>

                  <FormField label="Benefits & Perks">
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
                      />
                    )}
                  </FormField>

                  <FormField label="Important Dates">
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
                      />
                    )}
                  </FormField>
                </div>
              )}

              {/* Step 5: Source & Verification */}
              {wizardStep === 5 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormField
                    label="Official Source Verification URL"
                    required
                    error={oppErrors.officialSourceUrl}
                  >
                    {(fp) => (
                      <TextInput
                        {...fp}
                        value={oppForm.officialSourceUrl || ''}
                        onChange={(e) =>
                          setOppForm((p) => ({
                            ...p,
                            officialSourceUrl: e.target.value,
                          }))
                        }
                      />
                    )}
                  </FormField>

                  <FormField label="Source Publication Date">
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
                      />
                    )}
                  </FormField>

                  <FormField label="Clarification Contact Email">
                    {(fp) => (
                      <TextInput
                        {...fp}
                        value={oppForm.clarificationContact || ''}
                        onChange={(e) =>
                          setOppForm((p) => ({
                            ...p,
                            clarificationContact: e.target.value,
                          }))
                        }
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
                            value={oppForm.organizationChangeResponse || ''}
                            onChange={(e) =>
                              setOppForm((p) => ({
                                ...p,
                                organizationChangeResponse: e.target.value,
                              }))
                            }
                            placeholder="Describe what was updated in response to moderator feedback..."
                          />
                        )}
                      </FormField>
                    </div>
                  )}
                </div>
              )}

              {/* Step 6: Complete Preview & Submit */}
              {wizardStep === 6 && (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-[#F7F8FA] dark:bg-[#0B1020] p-5 space-y-3 text-xs">
                    <div className="font-display font-bold text-base text-[#0F172A] dark:text-[#F8FAFC]">
                      Preview: {oppForm.title || 'Untitled Opportunity'}
                    </div>
                    <div className="text-[#475569] dark:text-[#A7B4CC]">
                      Organization: {activeOrganization.displayName} · Category:{' '}
                      {oppForm.category} · Deadline:{' '}
                      <span className="font-mono">{oppForm.deadline}</span> ·
                      Compensation: {oppForm.compensation}
                    </div>
                    <p className="text-[#475569] dark:text-[#A7B4CC]">
                      {oppForm.summary}
                    </p>
                    <div className="text-[#475569] dark:text-[#A7B4CC]">
                      Eligible Degrees: {oppDegreesText} · Graduation Batches:{' '}
                      {oppBatchesText}
                    </div>
                  </div>
                </div>
              )}

              {/* Wizard Footer Actions */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#D9E1EC] dark:border-[#293650]">
                <div className="flex items-center gap-2">
                  {wizardStep > 1 && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        setWizardStep(
                          (s) => Math.max(1, s - 1) as 1 | 2 | 3 | 4 | 5 | 6
                        )
                      }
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
                          (s) => Math.min(6, s + 1) as 1 | 2 | 3 | 4 | 5 | 6
                        )
                      }
                    >
                      Next Step →
                    </Button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleSaveOrSubmitOpportunity('save_draft')}
                  >
                    Save Draft
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() =>
                      handleSaveOrSubmitOpportunity('submit_for_review')
                    }
                  >
                    Submit for Moderation Review
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* ===============================================================
              TAB 5: CAMPAIGN MANAGEMENT (PHASE 9)
             =============================================================== */}
          {activeTab === 'campaigns' && (
            <div className="space-y-6">
              <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-6 space-y-4">
                <h1 className="font-display font-bold text-xl">
                  Opportunity Campaigns &amp; Recruitment Drives
                </h1>
                <p className="text-xs text-[#475569] dark:text-[#A7B4CC]">
                  Group your organization’s opportunities into a unified
                  campaign page. Campaigns become publicly visible only after
                  EligibleIQ administrator approval, and only link approved,
                  published opportunities.
                </p>

                {hasOrganizationPermission(
                  activeMembership.role,
                  'create_edit_campaign'
                ) && (
                  <div className="space-y-4 pt-2 border-t border-[#D9E1EC] dark:border-[#293650]">
                    <h2 className="font-display font-bold text-sm">
                      Create New Campaign
                    </h2>
                    {campaignErrors.form && (
                      <div className="text-xs text-rose-500">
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
                      <div className="text-xs font-semibold">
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
                              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                                selected
                                  ? 'bg-[#6D28D9] text-white border-[#6D28D9]'
                                  : 'bg-[#F7F8FA] dark:bg-[#0B1020] border-[#D9E1EC] dark:border-[#293650]'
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

              {/* Existing Organization Campaigns */}
              <div className="space-y-3">
                {orgCampaigns.map((camp) => (
                  <div
                    key={camp.id}
                    className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="text-xs text-[#475569] dark:text-[#A7B4CC]">
                        {camp.campaignType} · Window: {camp.startDate} to{' '}
                        {camp.endDate} · Status:{' '}
                        <strong className="text-[#6D28D9] dark:text-[#22D3EE]">
                          {camp.status}
                        </strong>
                      </div>
                      <h3 className="font-display font-bold text-base">
                        {camp.title}
                      </h3>
                      <p className="text-xs text-[#475569] dark:text-[#A7B4CC]">
                        {camp.description}
                      </p>
                    </div>
                    {camp.status === 'Published' && (
                      <Link
                        href={`/campaigns/${camp.slug}`}
                        className="px-3.5 py-2 rounded-xl border border-[#D9E1EC] dark:border-[#293650] text-xs font-semibold shrink-0"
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
              TAB 6: ORGANIZATION ANALYTICS (PHASE 10 — HONEST & SCOPED)
             =============================================================== */}
          {activeTab === 'analytics' && analyticsReport && (
            <div className="space-y-6">
              <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-6 space-y-2">
                <h1 className="font-display font-bold text-xl">
                  Organization Analytics ({activeOrganization.displayName})
                </h1>
                <p className="text-xs text-[#475569] dark:text-[#A7B4CC]">
                  Scoped strictly to {activeOrganization.displayName}.{' '}
                  {analyticsReport.engagementDisclosure.privacyGuarantee}
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-4 space-y-1">
                  <div className="text-xs text-[#475569] dark:text-[#A7B4CC]">
                    Submitted Listings
                  </div>
                  <div className="font-display font-bold text-2xl font-mono">
                    {analyticsReport.submissionCounts.total}
                  </div>
                </div>
                <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-4 space-y-1">
                  <div className="text-xs text-[#475569] dark:text-[#A7B4CC]">
                    Published Opportunities
                  </div>
                  <div className="font-display font-bold text-2xl font-mono text-emerald-600 dark:text-emerald-400">
                    {analyticsReport.submissionCounts.published}
                  </div>
                </div>
                <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-4 space-y-1">
                  <div className="text-xs text-[#475569] dark:text-[#A7B4CC]">
                    Detail Views / Link Clicks
                  </div>
                  <div className="font-display font-bold text-sm text-amber-600 dark:text-amber-300">
                    {analyticsReport.engagementDisclosure.detailViewsStatus}
                  </div>
                </div>
                <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-4 space-y-1">
                  <div className="text-xs text-[#475569] dark:text-[#A7B4CC]">
                    Completed Applications
                  </div>
                  <div className="font-display font-bold text-sm text-amber-600 dark:text-amber-300">
                    {
                      analyticsReport.engagementDisclosure
                        .completedApplicationsStatus
                    }
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-5 space-y-2 text-xs text-[#475569] dark:text-[#A7B4CC]">
                <div className="font-display font-bold text-sm text-[#0F172A] dark:text-[#F8FAFC]">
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
              <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-6 space-y-2">
                <h1 className="font-display font-bold text-xl">
                  Team Members &amp; Role Permissions (
                  {activeOrganization.displayName})
                </h1>
                <p className="text-xs text-[#475569] dark:text-[#A7B4CC]">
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
                  className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-5 space-y-4"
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

              <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-5 space-y-3">
                <h2 className="font-display font-bold text-sm">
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
                          className="rounded-xl bg-[#F7F8FA] dark:bg-[#0B1020] border border-[#D9E1EC] dark:border-[#293650] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                        >
                          <div>
                            <div className="font-semibold">
                              {mem.displayName} ({mem.email}){' '}
                              {isSelf && (
                                <span className="font-mono text-[11px] text-[#6D28D9] dark:text-[#22D3EE]">
                                  (You)
                                </span>
                              )}
                            </div>
                            <div className="text-[#475569] dark:text-[#A7B4CC]">
                              Role:{' '}
                              <strong className="text-[#6D28D9] dark:text-[#22D3EE]">
                                {ORGANIZATION_ROLE_LABELS[mem.role]}
                              </strong>{' '}
                              · Joined: {mem.joinedAt}
                            </div>
                          </div>

                          {canMutateTarget ? (
                            <div className="flex items-center gap-2">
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
                            <span className="font-mono text-[11px] text-[#475569] dark:text-[#A7B4CC]">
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
                <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-5 space-y-3">
                  <h2 className="font-display font-bold text-sm">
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
                        className="rounded-xl bg-[#F7F8FA] dark:bg-[#0B1020] p-3 text-xs flex flex-wrap items-center justify-between gap-2"
                      >
                        <span>
                          {inv.invitedEmail} ·{' '}
                          {ORGANIZATION_ROLE_LABELS[inv.assignedRole]}
                        </span>
                        <div className="flex items-center gap-3">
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
              <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-6 space-y-3">
                <div className="text-xs font-semibold text-[#6D28D9] dark:text-[#22D3EE]">
                  Verification Status: {activeOrganization.verificationStatus}
                </div>
                <h1 className="font-display font-bold text-xl">
                  {verifInfo.headline}
                </h1>
                <p className="text-xs text-[#475569] dark:text-[#A7B4CC]">
                  {verifInfo.description}
                </p>
                {activeOrganization.verificationDecisionReason && (
                  <div className="rounded-xl bg-[#EEF2F7] dark:bg-[#0B1020] p-3.5 text-xs">
                    <strong>Moderator Decision Note: </strong>
                    {activeOrganization.verificationDecisionReason}
                  </div>
                )}
              </div>

              {/* Honest Storage Capability Disclosure + Private Document Metadata Vault */}
              <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-6 space-y-4">
                <h2 className="font-display font-bold text-base">
                  Verification Evidence &amp; Document Vault (
                  {storageCapability.storageModeLabel})
                </h2>
                <p className="text-xs text-[#475569] dark:text-[#A7B4CC]">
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
                        className="rounded-xl bg-[#F7F8FA] dark:bg-[#0B1020] p-3 text-xs flex items-center justify-between"
                      >
                        <span>
                          <strong>{d.fileName}</strong> ({d.documentCategory}) ·{' '}
                          {d.referenceCodeOrSummary}
                        </span>
                        <span className="font-mono text-[11px] text-[#475569] dark:text-[#A7B4CC]">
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
                  className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-6 space-y-4"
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
              <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h1 className="font-display font-bold text-xl">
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
                      className="rounded-xl bg-[#F7F8FA] dark:bg-[#0B1020] border border-[#D9E1EC] dark:border-[#293650] p-4 flex items-center justify-between gap-4 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="font-semibold">
                          {n.title}{' '}
                          {!n.read && (
                            <span className="text-[#6D28D9] dark:text-[#22D3EE]">
                              (Unread)
                            </span>
                          )}
                        </div>
                        <p className="text-[#475569] dark:text-[#A7B4CC]">
                          {n.message}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab(n.deepLinkTab)}
                        className="text-xs font-semibold text-[#6D28D9] dark:text-[#22D3EE] underline shrink-0 cursor-pointer"
                      >
                        Open →
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-6 space-y-4">
                <h2 className="font-display font-bold text-base">
                  Organization Activity History ({orgActivities.length})
                </h2>
                <div className="space-y-2">
                  {orgActivities.map((act) => (
                    <div
                      key={act.id}
                      className="rounded-xl bg-[#F7F8FA] dark:bg-[#0B1020] p-3.5 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">{act.title}</span>
                        <span className="font-mono text-[11px] text-[#475569] dark:text-[#A7B4CC]">
                          {act.timestamp}
                        </span>
                      </div>
                      <div className="text-[#475569] dark:text-[#A7B4CC]">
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
            <div className="rounded-2xl border border-[#D9E1EC] dark:border-[#293650] bg-white dark:bg-[#121A2F] p-6 space-y-4">
              <h1 className="font-display font-bold text-xl">
                Organization Dashboard Governance &amp; Ownership Settings
              </h1>
              <div className="space-y-3 text-xs text-[#475569] dark:text-[#A7B4CC]">
                <p>
                  <strong className="text-[#0F172A] dark:text-[#F8FAFC]">
                    Canonical Organization ID:{' '}
                  </strong>
                  <code className="font-mono">{activeOrganization.id}</code>
                </p>
                <p>
                  <strong className="text-[#0F172A] dark:text-[#F8FAFC]">
                    Multi-Tenant Isolation Guarantee:{' '}
                  </strong>
                  All submissions, verification metadata, campaigns, and team
                  memberships are isolated to{' '}
                  <code className="font-mono">{activeOrganization.id}</code>.
                </p>
                <p>
                  <strong className="text-[#0F172A] dark:text-[#F8FAFC]">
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
          <div className="rounded-xl bg-[#EEF2F7] dark:bg-[#0B1020] p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-display font-bold text-base">
                {activeOrganization.displayName}
              </span>
              {activeOrganization.verificationStatus === 'Verified' ? (
                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                  ✓ Verified Partner Badge Visible
                </span>
              ) : (
                <span className="text-amber-600 dark:text-amber-400">
                  Verified Badge Hidden (Status:{' '}
                  {activeOrganization.verificationStatus})
                </span>
              )}
            </div>
            <p className="text-[#475569] dark:text-[#A7B4CC]">
              {activeOrganization.description}
            </p>
            <div>
              <strong>Public Fields Shown:</strong> Display Name, Type (
              {activeOrganization.organizationType}), Official Website (
              {activeOrganization.officialWebsite}), City/State (
              {activeOrganization.city}, {activeOrganization.stateRegion}),
              Public Contact ({activeOrganization.publicContactInfo}), and
              Published Opportunities.
            </div>
            <div className="text-emerald-700 dark:text-emerald-300">
              <strong>Private / Verification-Only Fields Hidden:</strong>{' '}
              Registration ID ({activeOrganization.registrationIdentifier || 'Hidden'}),
              Representative Work Email ({activeOrganization.representativeWorkEmail}),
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
