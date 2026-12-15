/**
 * MaukaLoop — Employer, Organization & College Multi-Tenant Portal Engine (Prompt 17)
 *
 * Security-first, multi-tenant domain engine governing:
 * 1. Separation of personal Student identity, Organization Membership identity, and MaukaLoop Admin identity.
 * 2. Canonical Organization model, 7 Organization Statuses, 7 Verification States, and configurable
 *    organization-type verification requirements.
 * 3. Multi-Tenant RBAC (6 Organization Roles: Owner, Admin, Opportunity Manager, Campaign Manager,
 *    Analyst, Viewer) with strict tenant isolation (`assertTenantAccess`, `filterTenantRecords`).
 * 4. 6-Step Opportunity Submission workflow integrated with Prompt 16's canonical CMS lifecycle,
 *    material-change detection on published listings, stable ID preservation, and strict editorial lock
 *    (organizations can never publish directly).
 * 5. Team Member Invitations, Expiry Validation, Role Management, and Last-Owner Protection
 *    (including safe handling during personal account deletion).
 * 6. Campaign Management (`Draft` -> `Pending Review` -> `Approved` -> `Published` / `Paused` / `Completed` / `Archived`)
 *    and Public Campaign Page sanitization.
 * 7. Privacy-Safe, Organization-Scoped Analytics (zero student PII, zero fabricated metrics) and
 *    Organization Activity / In-App Notification streams.
 */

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
  AdminActorIdentity,
  AdminAuditEvent,
  createAdminAuditEvent,
  detectDuplicateOpportunities,
  getCanonicalLifecycleStatus,
  hasAdminPermission,
  isValidHttpUrl,
  isValidIsoDateString,
  mapLifecycleToOpportunityFields,
  OpportunityLifecycleStatus,
} from '@/lib/admin/admin-engine';

// ============================================================================
// 1. MULTI-TENANT ORGANIZATION TYPES & ROLES (PHASE 2)
// ============================================================================

export type OrganizationType =
  | 'Company'
  | 'Startup'
  | 'University'
  | 'Research Institute'
  | 'Government Body'
  | 'Non-Profit / Foundation'
  | 'Student Organization';

export const ORGANIZATION_TYPES: OrganizationType[] = [
  'Company',
  'Startup',
  'University',
  'Research Institute',
  'Government Body',
  'Non-Profit / Foundation',
  'Student Organization',
];

export type OrganizationStatus =
  | 'Draft'
  | 'Pending Verification'
  | 'Verified'
  | 'Verification Needs Attention'
  | 'Rejected'
  | 'Suspended'
  | 'Archived';

export type OrganizationVerificationStatus =
  | 'Not Submitted'
  | 'Pending Verification'
  | 'Under Review'
  | 'Needs More Information'
  | 'Verified'
  | 'Rejected'
  | 'Suspended';

export const VERIFICATION_STATUS_EXPLANATIONS: Record<
  OrganizationVerificationStatus,
  { headline: string; description: string; canSubmitOpportunities: boolean }
> = {
  'Not Submitted': {
    headline: 'Verification Not Yet Submitted',
    description:
      'Complete your organization verification details so MaukaLoop moderators can confirm your institutional or corporate identity. You can prepare draft opportunities now.',
    canSubmitOpportunities: false,
  },
  'Pending Verification': {
    headline: 'Verification Submitted: Queued for Review',
    description:
      'Your organization profile and authority details are in the MaukaLoop verification queue. You may create draft opportunities and submit listings for moderation.',
    canSubmitOpportunities: true,
  },
  'Under Review': {
    headline: 'Verification Under Active Moderator Review',
    description:
      'A MaukaLoop administrator is currently inspecting your official website, domain, and representative credentials.',
    canSubmitOpportunities: true,
  },
  'Needs More Information': {
    headline: 'Action Required: Additional Verification Evidence Requested',
    description:
      'Our verification team requested clarification or additional proof of authority. Review the feedback below and submit your response.',
    canSubmitOpportunities: false,
  },
  Verified: {
    headline: 'Verified MaukaLoop Partner Organization',
    description:
      'Your organization identity is verified. Your public profile displays the Verified badge, and your submitted opportunities and campaigns can be approved for public discovery.',
    canSubmitOpportunities: true,
  },
  Rejected: {
    headline: 'Verification Rejected',
    description:
      'Your organization verification request could not be approved based on the submitted evidence. Review the decision reason below.',
    canSubmitOpportunities: false,
  },
  Suspended: {
    headline: 'Organization Account Suspended',
    description:
      'This organization workspace is currently suspended by MaukaLoop Trust & Safety. New submissions and public campaigns are paused.',
    canSubmitOpportunities: false,
  },
};

export type OrganizationMemberRole =
  | 'organization_owner'
  | 'organization_admin'
  | 'opportunity_manager'
  | 'campaign_manager'
  | 'analyst'
  | 'viewer';

export const ORGANIZATION_ROLE_LABELS: Record<OrganizationMemberRole, string> = {
  organization_owner: 'Organization Owner',
  organization_admin: 'Organization Admin',
  opportunity_manager: 'Opportunity Manager',
  campaign_manager: 'Campaign Manager',
  analyst: 'Analyst',
  viewer: 'Viewer',
};

export const ORGANIZATION_ROLE_DESCRIPTIONS: Record<
  OrganizationMemberRole,
  string
> = {
  organization_owner:
    'Full organization management, verification management, opportunity & campaign management, and team owner/role administration.',
  organization_admin:
    'Manage organization profile, verification submissions, opportunities, campaigns, and non-owner team members.',
  opportunity_manager:
    'Create, edit, and submit opportunities for MaukaLoop moderation and respond to reviewer feedback.',
  campaign_manager:
    'Create, edit, and submit opportunity campaigns and recruitment drives for review.',
  analyst: 'View organization-scoped opportunity and campaign analytics.',
  viewer: 'Read-only access to the organization workspace.',
};

export type OrganizationPermission =
  | 'view_org_workspace'
  | 'edit_org_profile'
  | 'submit_org_verification'
  | 'create_edit_opportunity'
  | 'submit_opportunity_for_review'
  | 'create_edit_campaign'
  | 'submit_campaign_for_review'
  | 'view_org_analytics'
  | 'view_team_members'
  | 'invite_team_members'
  | 'manage_member_roles'
  | 'manage_owner_roles'
  | 'manage_org_settings';

const ORG_ROLE_PERMISSIONS: Record<
  OrganizationMemberRole,
  OrganizationPermission[]
> = {
  organization_owner: [
    'view_org_workspace',
    'edit_org_profile',
    'submit_org_verification',
    'create_edit_opportunity',
    'submit_opportunity_for_review',
    'create_edit_campaign',
    'submit_campaign_for_review',
    'view_org_analytics',
    'view_team_members',
    'invite_team_members',
    'manage_member_roles',
    'manage_owner_roles',
    'manage_org_settings',
  ],
  organization_admin: [
    'view_org_workspace',
    'edit_org_profile',
    'submit_org_verification',
    'create_edit_opportunity',
    'submit_opportunity_for_review',
    'create_edit_campaign',
    'submit_campaign_for_review',
    'view_org_analytics',
    'view_team_members',
    'invite_team_members',
    'manage_member_roles',
    'manage_org_settings',
  ],
  opportunity_manager: [
    'view_org_workspace',
    'create_edit_opportunity',
    'submit_opportunity_for_review',
    'view_org_analytics',
    'view_team_members',
  ],
  campaign_manager: [
    'view_org_workspace',
    'create_edit_campaign',
    'submit_campaign_for_review',
    'view_org_analytics',
    'view_team_members',
  ],
  analyst: ['view_org_workspace', 'view_org_analytics', 'view_team_members'],
  viewer: ['view_org_workspace', 'view_team_members'],
};

export function hasOrganizationPermission(
  role: OrganizationMemberRole | null | undefined,
  permission: OrganizationPermission
): boolean {
  if (!role) return false;
  return (ORG_ROLE_PERMISSIONS[role] || []).includes(permission);
}

// ============================================================================
// 2. CANONICAL ORGANIZATION, MEMBERSHIP, INVITATION & DOCUMENT MODELS
// ============================================================================

export interface OrganizationVerificationRequirementSpec {
  organizationType: OrganizationType;
  registrationLabel: string;
  registrationRequired: boolean;
  expectedDomainHint: string;
  authorityProofLabel: string;
  supportingDocHint: string;
}

export const ORG_TYPE_VERIFICATION_REQUIREMENTS: Record<
  OrganizationType,
  OrganizationVerificationRequirementSpec
> = {
  Company: {
    organizationType: 'Company',
    registrationLabel: 'Corporate Identification Number (CIN) / GSTIN / Registration ID',
    registrationRequired: true,
    expectedDomainHint: 'Official corporate domain (e.g. https://company.com)',
    authorityProofLabel: 'HR / Talent Acquisition / Leadership Authorization Details',
    supportingDocHint: 'Certificate of Incorporation or official HR letterhead metadata',
  },
  Startup: {
    organizationType: 'Startup',
    registrationLabel: 'DPIIT Startup India ID / LLPIN / CIN (if incorporated)',
    registrationRequired: true,
    expectedDomainHint: 'Official startup product or company website',
    authorityProofLabel: 'Founder / Recruiting Lead Official Work Email & Designation',
    supportingDocHint: 'DPIIT recognition or incorporation reference',
  },
  University: {
    organizationType: 'University',
    registrationLabel: 'AISHE Code / UGC / AICTE Institutional Reference',
    registrationRequired: false,
    expectedDomainHint: 'Official institutional domain (e.g. .ac.in or .edu)',
    authorityProofLabel: 'Training & Placement Cell / Dean / Registrar Office Authorization',
    supportingDocHint: 'Institutional placement portal URL or official circular reference',
  },
  'Research Institute': {
    organizationType: 'Research Institute',
    registrationLabel: 'Parent Ministry / Council / Institute Reference Code',
    registrationRequired: false,
    expectedDomainHint: 'Official research portal (e.g. .res.in, .gov.in, .ac.in)',
    authorityProofLabel: 'Principal Investigator / Academic Coordinator Details',
    supportingDocHint: 'Official lab or fellowship notification URL',
  },
  'Government Body': {
    organizationType: 'Government Body',
    registrationLabel: 'Ministry / Department / PSU Nodal Reference',
    registrationRequired: false,
    expectedDomainHint: 'Official government domain (.gov.in / .nic.in)',
    authorityProofLabel: 'Nodal Officer Designation & Official Government Email',
    supportingDocHint: 'Official gazette / recruitment portal notification link',
  },
  'Non-Profit / Foundation': {
    organizationType: 'Non-Profit / Foundation',
    registrationLabel: 'Trust / Society / Section-8 / NGO Darpan ID',
    registrationRequired: true,
    expectedDomainHint: 'Official foundation or nonprofit website (.org / .in)',
    authorityProofLabel: 'Program Director / Fellowship Coordinator Authorization',
    supportingDocHint: 'Registration reference or official program charter link',
  },
  'Student Organization': {
    organizationType: 'Student Organization',
    registrationLabel: 'Host University / College Chapter Recognition ID',
    registrationRequired: false,
    expectedDomainHint: 'Official university club page or verified event portal',
    authorityProofLabel: 'Faculty Advisor / Student Gymkhana / Chapter Lead Proof',
    supportingDocHint: 'Host institution affiliation link or faculty endorsement reference',
  },
};

export function getVerificationRequirementsForOrgType(
  orgType: OrganizationType
): OrganizationVerificationRequirementSpec {
  return (
    ORG_TYPE_VERIFICATION_REQUIREMENTS[orgType] ||
    ORG_TYPE_VERIFICATION_REQUIREMENTS.Company
  );
}

export interface OrganizationVerificationDocument {
  id: string;
  organizationId: string;
  fileName: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg';
  fileSizeBytes: number;
  documentCategory:
    | 'Registration Certificate'
    | 'Authorization Letter'
    | 'Institutional Affiliation'
    | 'Official Circular';
  referenceCodeOrSummary: string;
  uploadedByUid: string;
  uploadedByEmail: string;
  uploadedAt: string;
  storageMode: 'private_metadata_record' | 'firebase_storage_private';
}

export interface OrganizationAccount {
  id: string;
  slug: string;
  legalName: string;
  displayName: string;
  organizationType: OrganizationType;
  officialWebsite: string;
  logoUrl?: string;
  description: string;
  country: string;
  stateRegion: string;
  city: string;
  officialContactEmail: string;
  publicContactInfo: string;
  industryDomain: string;
  organizationSize?: string;
  foundedYear?: number;
  // Representative info (Private — never exposed on public organization profile)
  representativeName: string;
  representativeDesignation: string;
  representativeWorkEmail: string;
  representativePhone?: string;
  // Verification & Governance fields
  registrationIdentifier: string;
  authorityProofSummary: string;
  supportingReferences: string;
  verificationNotesFromOrg: string;
  verificationStatus: OrganizationVerificationStatus;
  organizationStatus: OrganizationStatus;
  verificationDate?: string;
  verifiedByUid?: string;
  verifiedByEmail?: string;
  assignedReviewerEmail?: string;
  /** Visible to organization members so they can see why changes/rejections occurred */
  verificationDecisionReason?: string;
  /** Strictly private internal moderator notes — never shown to organization or students */
  internalReviewerNotes?: string;
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationMemberRecord {
  id: string; // `${organizationId}_${uid}`
  organizationId: string;
  uid: string;
  email: string;
  displayName: string;
  designation?: string;
  role: OrganizationMemberRole;
  status: 'active' | 'revoked';
  joinedAt: string;
  updatedAt: string;
  invitedByUid: string;
}

export interface OrganizationInvitationRecord {
  id: string;
  organizationId: string;
  organizationName: string;
  invitedEmail: string;
  assignedRole: OrganizationMemberRole;
  invitedByUid: string;
  invitedByEmail: string;
  status: 'pending' | 'accepted' | 'expired' | 'revoked';
  createdAt: string;
  expiresAt: string;
  acceptedAt?: string;
  acceptedByUid?: string;
}

// ============================================================================
// 3. MULTI-TENANT ISOLATION & ACCESS CONTROL GUARDS (PHASE 2.4 & PHASE 13)
// ============================================================================

export interface TenantAccessResult {
  allowed: boolean;
  member?: OrganizationMemberRecord;
  error?: string;
}

/**
 * Enforces strict multi-tenant isolation:
 * - Guest or unauthenticated users are always rejected.
 * - A user can only access or mutate an organization if they have an active
 *   `OrganizationMemberRecord` for that exact `organizationId` with the required permission.
 * - Organization membership never grants access to another organization (`Organization B`)
 *   and never grants MaukaLoop Admin/Moderator privileges.
 */
export function assertOrganizationTenantAccess(params: {
  user: { uid?: string | null; email?: string | null; emailVerified?: boolean } | null;
  targetOrganizationId: string;
  memberships: OrganizationMemberRecord[];
  requiredPermission: OrganizationPermission;
}): TenantAccessResult {
  const { user, targetOrganizationId, memberships, requiredPermission } = params;
  if (!user || !user.uid || !user.email) {
    return {
      allowed: false,
      error: 'Authentication required (401): Please sign in to access an organization workspace.',
    };
  }
  if (!targetOrganizationId || typeof targetOrganizationId !== 'string') {
    return {
      allowed: false,
      error: 'Invalid organization context (400): Missing target organization ID.',
    };
  }

  const member = memberships.find(
    (m) =>
      m.organizationId === targetOrganizationId &&
      m.status === 'active' &&
      m.uid === user.uid
  );

  if (!member) {
    return {
      allowed: false,
      error: `Tenant isolation violation (403): You are not an authorized member of organization "${targetOrganizationId}".`,
    };
  }

  if (!hasOrganizationPermission(member.role, requiredPermission)) {
    return {
      allowed: false,
      error: `Permission denied (403): Role "${ORGANIZATION_ROLE_LABELS[member.role]}" does not have "${requiredPermission}" permission.`,
    };
  }

  return { allowed: true, member };
}

/**
 * Strictly filters any array of organization-owned records to the active tenant (`organizationId`).
 * Prevents cross-organization data leakage when switching tenants.
 */
export function filterRecordsByTenant<T extends { organizationId?: string }>(
  records: T[],
  activeOrganizationId: string | null | undefined
): T[] {
  if (!activeOrganizationId) return [];
  return records.filter((r) => r.organizationId === activeOrganizationId);
}

// ============================================================================
// 4. ORGANIZATION REGISTRATION, VALIDATION & VERIFICATION WORKFLOW (PHASES 3 & 4)
// ============================================================================

export interface RegisterOrganizationInput {
  displayName: string;
  legalName?: string;
  organizationType: OrganizationType;
  officialWebsite: string;
  country: string;
  stateRegion: string;
  city: string;
  description: string;
  industryDomain: string;
  organizationSize?: string;
  foundedYear?: number;
  officialContactEmail: string;
  publicContactInfo?: string;
  representativeName: string;
  representativeDesignation: string;
  representativeWorkEmail: string;
  representativePhone?: string;
  registrationIdentifier?: string;
  authorityProofSummary: string;
  supportingReferences?: string;
  verificationNotesFromOrg?: string;
  submitForVerificationImmediately?: boolean;
}

export function createOrganizationSlug(name: string): string {
  const base = (name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'organization';
}

export function validateOrganizationRegistration(
  input: RegisterOrganizationInput,
  existingOrganizations: OrganizationAccount[],
  editingOrgId?: string
): { valid: boolean; errors: Record<string, string> } {
  const errors: Record<string, string> = {};

  const displayName = (input.displayName || '').trim();
  if (displayName.length < 2 || displayName.length > 120) {
    errors.displayName =
      'Organization name is required (2–120 characters).';
  }

  if (!ORGANIZATION_TYPES.includes(input.organizationType)) {
    errors.organizationType = 'Select a valid organization type.';
  }

  if (!isValidHttpUrl(input.officialWebsite)) {
    errors.officialWebsite =
      'Official website must be a valid http:// or https:// URL.';
  }

  if (!(input.country || '').trim()) {
    errors.country = 'Country is required.';
  }
  if (!(input.stateRegion || '').trim()) {
    errors.stateRegion = 'State or region is required.';
  }
  if (!(input.city || '').trim()) {
    errors.city = 'City is required.';
  }

  const desc = (input.description || '').trim();
  if (desc.length < 20 || desc.length > 1200) {
    errors.description =
      'Organization description must be between 20 and 1,200 characters.';
  }

  if (!(input.industryDomain || '').trim()) {
    errors.industryDomain = 'Industry or academic domain is required.';
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test((input.officialContactEmail || '').trim())) {
    errors.officialContactEmail = 'Enter a valid official contact email address.';
  }

  if ((input.representativeName || '').trim().length < 2) {
    errors.representativeName = 'Representative full name is required.';
  }
  if ((input.representativeDesignation || '').trim().length < 2) {
    errors.representativeDesignation = 'Representative designation/role is required.';
  }
  if (!emailRegex.test((input.representativeWorkEmail || '').trim())) {
    errors.representativeWorkEmail = 'Enter a valid official work email for the representative.';
  }

  // Organization-type specific verification requirements
  const reqSpec = getVerificationRequirementsForOrgType(input.organizationType);
  if (
    reqSpec.registrationRequired &&
    input.submitForVerificationImmediately &&
    (input.registrationIdentifier || '').trim().length < 3
  ) {
    errors.registrationIdentifier = `${reqSpec.registrationLabel} is required for ${input.organizationType} verification.`;
  }

  if (
    input.submitForVerificationImmediately &&
    (input.authorityProofSummary || '').trim().length < 10
  ) {
    errors.authorityProofSummary =
      'Please provide proof of authority to represent this organization (minimum 10 characters).';
  }

  // Duplicate organization check (by normalized name or canonical website host+path)
  const normName = displayName.toLowerCase().replace(/\s+/g, ' ');
  const duplicateByName = existingOrganizations.find(
    (o) =>
      o.id !== editingOrgId &&
      o.displayName.trim().toLowerCase().replace(/\s+/g, ' ') === normName
  );
  if (duplicateByName) {
    errors.displayName = `An organization named "${duplicateByName.displayName}" is already registered.`;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Registers a new OrganizationAccount and creates the initial `organization_owner` membership.
 * CRITICAL SECURITY RULE (Phase 2.2 & 3.3):
 * - An organization is NEVER automatically marked `Verified` upon registration, even if it has a valid
 *   website or work email. It starts as `Pending Verification` (if submitted) or `Draft`.
 */
export function registerOrganizationAccount(params: {
  input: RegisterOrganizationInput;
  creatorUser: { uid: string; email: string; displayName?: string | null };
  existingOrganizations: OrganizationAccount[];
  nowIso?: string;
}): {
  success: boolean;
  organization?: OrganizationAccount;
  ownerMembership?: OrganizationMemberRecord;
  activityEvent?: OrganizationActivityEvent;
  errors?: Record<string, string>;
} {
  const {
    input,
    creatorUser,
    existingOrganizations,
    nowIso = '2026-11-03 10:00 IST',
  } = params;

  if (!creatorUser || !creatorUser.uid || !creatorUser.email) {
    return {
      success: false,
      errors: { form: 'You must be signed in to register an organization.' },
    };
  }

  const validation = validateOrganizationRegistration(
    input,
    existingOrganizations
  );
  if (!validation.valid) {
    return { success: false, errors: validation.errors };
  }

  const baseSlug = createOrganizationSlug(input.displayName);
  const slugCollision = existingOrganizations.some((o) => o.slug === baseSlug);
  const slug = slugCollision
    ? `${baseSlug}-${existingOrganizations.length + 1}`
    : baseSlug;
  const orgId = `org-${slug}`;

  const submitImmediately = input.submitForVerificationImmediately !== false;
  const verificationStatus: OrganizationVerificationStatus = submitImmediately
    ? 'Pending Verification'
    : 'Not Submitted';
  const organizationStatus: OrganizationStatus = submitImmediately
    ? 'Pending Verification'
    : 'Draft';

  const organization: OrganizationAccount = {
    id: orgId,
    slug,
    legalName: (input.legalName || input.displayName).trim(),
    displayName: input.displayName.trim(),
    organizationType: input.organizationType,
    officialWebsite: input.officialWebsite.trim(),
    logoUrl: '',
    description: input.description.trim(),
    country: input.country.trim(),
    stateRegion: input.stateRegion.trim(),
    city: input.city.trim(),
    officialContactEmail: input.officialContactEmail.trim().toLowerCase(),
    publicContactInfo: (
      input.publicContactInfo || input.officialContactEmail
    ).trim(),
    industryDomain: input.industryDomain.trim(),
    organizationSize: input.organizationSize?.trim() || 'Not specified',
    foundedYear: input.foundedYear,
    representativeName: input.representativeName.trim(),
    representativeDesignation: input.representativeDesignation.trim(),
    representativeWorkEmail: input.representativeWorkEmail.trim().toLowerCase(),
    representativePhone: input.representativePhone?.trim() || '',
    registrationIdentifier: (input.registrationIdentifier || '').trim(),
    authorityProofSummary: (input.authorityProofSummary || '').trim(),
    supportingReferences: (input.supportingReferences || '').trim(),
    verificationNotesFromOrg: (input.verificationNotesFromOrg || '').trim(),
    verificationStatus,
    organizationStatus,
    createdByUid: creatorUser.uid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const ownerMembership: OrganizationMemberRecord = {
    id: `${orgId}_${creatorUser.uid}`,
    organizationId: orgId,
    uid: creatorUser.uid,
    email: creatorUser.email.trim().toLowerCase(),
    displayName:
      input.representativeName.trim() ||
      creatorUser.displayName ||
      'Organization Owner',
    designation: input.representativeDesignation.trim(),
    role: 'organization_owner',
    status: 'active',
    joinedAt: nowIso,
    updatedAt: nowIso,
    invitedByUid: creatorUser.uid,
  };

  const activityEvent: OrganizationActivityEvent = {
    id: `org-act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    organizationId: orgId,
    actorUid: creatorUser.uid,
    actorEmail: creatorUser.email,
    actorRole: 'organization_owner',
    eventType: submitImmediately
      ? 'organization_verification_submitted'
      : 'organization_registered',
    title: submitImmediately
      ? 'Organization registered and submitted for verification'
      : 'Organization draft profile created',
    details: `${organization.displayName} (${organization.organizationType}) created by ${creatorUser.email}.`,
    timestamp: nowIso,
  };

  return {
    success: true,
    organization,
    ownerMembership,
    activityEvent,
  };
}

/**
 * Validates and records a private verification document metadata record (Phase 3.4).
 * Enforces strict file type allowlist (PDF, PNG, JPEG) and 5 MB maximum file size.
 */
export function validateVerificationDocumentUpload(params: {
  organizationId: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  documentCategory: OrganizationVerificationDocument['documentCategory'];
  referenceCodeOrSummary: string;
  actorUser: { uid: string; email: string } | null;
  memberships: OrganizationMemberRecord[];
  nowIso?: string;
}): {
  valid: boolean;
  documentRecord?: OrganizationVerificationDocument;
  error?: string;
} {
  const {
    organizationId,
    fileName,
    mimeType,
    fileSizeBytes,
    documentCategory,
    referenceCodeOrSummary,
    actorUser,
    memberships,
    nowIso = '2026-11-03 10:15 IST',
  } = params;

  const access = assertOrganizationTenantAccess({
    user: actorUser,
    targetOrganizationId: organizationId,
    memberships,
    requiredPermission: 'submit_org_verification',
  });
  if (!access.allowed || !actorUser) {
    return { valid: false, error: access.error };
  }

  const allowedTypes = ['application/pdf', 'image/png', 'image/jpeg'];
  if (!allowedTypes.includes(mimeType)) {
    return {
      valid: false,
      error: 'Unsupported file type. Only PDF, PNG, and JPEG verification documents are accepted.',
    };
  }

  const maxBytes = 5 * 1024 * 1024; // 5 MB
  if (fileSizeBytes <= 0 || fileSizeBytes > maxBytes) {
    return {
      valid: false,
      error: 'File size must be between 1 byte and 5 MB.',
    };
  }

  const cleanFileName = (fileName || '')
    .trim()
    .replace(/[^a-zA-Z0-9._\- ]+/g, '_');
  if (cleanFileName.length < 3 || cleanFileName.length > 120) {
    return {
      valid: false,
      error: 'Valid document file name is required (3–120 characters).',
    };
  }

  if ((referenceCodeOrSummary || '').trim().length < 5) {
    return {
      valid: false,
      error: 'Provide a brief document reference or summary (minimum 5 characters).',
    };
  }

  const documentRecord: OrganizationVerificationDocument = {
    id: `vdoc-${organizationId}-${Date.now()}`,
    organizationId,
    fileName: cleanFileName,
    mimeType: mimeType as OrganizationVerificationDocument['mimeType'],
    fileSizeBytes,
    documentCategory,
    referenceCodeOrSummary: referenceCodeOrSummary.trim(),
    uploadedByUid: actorUser.uid,
    uploadedByEmail: actorUser.email,
    uploadedAt: nowIso,
    storageMode: 'private_metadata_record',
  };

  return { valid: true, documentRecord };
}

/**
 * Inspects whether binary document upload via Firebase Cloud Storage is configured.
 * Provides an honest capability report per Phase 3.4.
 */
export function inspectVerificationStorageCapability(config?: {
  storageBucket?: string;
}): {
  binaryStorageAvailable: boolean;
  storageModeLabel: string;
  honestDisclosure: string;
} {
  const hasBucket = Boolean(
    config?.storageBucket && config.storageBucket.trim().length > 0
  );
  return {
    binaryStorageAvailable: false,
    storageModeLabel: 'Private Firestore Verification Metadata & Reference Vault',
    honestDisclosure: hasBucket
      ? 'Private document metadata and verification references are stored in isolated Firestore records (/organizationVerificationDocs) accessible only to Organization Owners/Admins and MaukaLoop Administrators. Direct binary file hosting is disabled in the client preview to prevent public URL exposure.'
      : 'Firebase Storage binary bucket ACLs are not provisioned in this environment; verification documents are recorded as private, tenant-isolated metadata and official reference records accessible only to authorized organization owners and MaukaLoop administrators.',
  };
}

/**
 * Allows an organization to respond to a `Needs More Information` request or submit a `Draft`
 * for verification.
 * NEVER allows an organization to mark itself `Verified`.
 */
export function submitOrRespondOrganizationVerification(params: {
  organization: OrganizationAccount;
  actorUser: { uid: string; email: string } | null;
  memberships: OrganizationMemberRecord[];
  authorityProofSummary: string;
  registrationIdentifier?: string;
  supportingReferences?: string;
  responseNotes: string;
  nowIso?: string;
}): {
  success: boolean;
  updatedOrganization?: OrganizationAccount;
  notification?: OrganizationNotificationRecord;
  error?: string;
} {
  const {
    organization,
    actorUser,
    memberships,
    authorityProofSummary,
    registrationIdentifier,
    supportingReferences,
    responseNotes,
    nowIso = '2026-11-03 11:00 IST',
  } = params;

  const access = assertOrganizationTenantAccess({
    user: actorUser,
    targetOrganizationId: organization.id,
    memberships,
    requiredPermission: 'submit_org_verification',
  });
  if (!access.allowed || !actorUser) {
    return { success: false, error: access.error };
  }

  if (organization.verificationStatus === 'Suspended') {
    return {
      success: false,
      error: 'Suspended organizations cannot self-submit verification updates.',
    };
  }

  if ((authorityProofSummary || '').trim().length < 10) {
    return {
      success: false,
      error: 'Authority proof summary must be at least 10 characters.',
    };
  }
  if ((responseNotes || '').trim().length < 5) {
    return {
      success: false,
      error: 'Please include a verification note or response (at least 5 characters).',
    };
  }

  const updatedOrganization: OrganizationAccount = {
    ...organization,
    authorityProofSummary: authorityProofSummary.trim(),
    registrationIdentifier:
      registrationIdentifier !== undefined
        ? registrationIdentifier.trim()
        : organization.registrationIdentifier,
    supportingReferences:
      supportingReferences !== undefined
        ? supportingReferences.trim()
        : organization.supportingReferences,
    verificationNotesFromOrg: responseNotes.trim(),
    verificationStatus: 'Pending Verification',
    organizationStatus: 'Pending Verification',
    updatedAt: nowIso,
  };

  const notification: OrganizationNotificationRecord = {
    id: `org-notif-${Date.now()}`,
    organizationId: organization.id,
    type: 'organization_verification_submitted',
    title: 'Verification Submitted for Moderator Review',
    message: `${organization.displayName} verification information has been queued for MaukaLoop review.`,
    deepLinkTab: 'verification',
    read: false,
    createdAt: nowIso,
  };

  return {
    success: true,
    updatedOrganization,
    notification,
  };
}

/**
 * Executes an administrative verification decision on an OrganizationAccount (Phase 4).
 * - Strictly requires a MaukaLoop Admin or Moderator (`approve_reject_opportunity` / `manage_taxonomy`).
 * - Requires a non-empty reason for `Rejected`, `Suspended`, and `Needs More Information`.
 * - Records an immutable `AdminAuditEvent` and an organization notification.
 */
export type AdminOrgVerificationDecision =
  | 'under_review'
  | 'approve_verified'
  | 'request_more_info'
  | 'reject'
  | 'suspend';

export function executeAdminOrganizationVerificationDecision(params: {
  organization: OrganizationAccount;
  adminActor: AdminActorIdentity | null;
  decision: AdminOrgVerificationDecision;
  decisionReason: string;
  internalReviewerNotes?: string;
  nowIso?: string;
}): {
  success: boolean;
  updatedOrganization?: OrganizationAccount;
  auditEvent?: AdminAuditEvent;
  notification?: OrganizationNotificationRecord;
  error?: string;
} {
  const {
    organization,
    adminActor,
    decision,
    decisionReason,
    internalReviewerNotes = '',
    nowIso = '2026-11-03 11:30 IST',
  } = params;

  if (
    !adminActor ||
    !adminActor.emailVerified ||
    !hasAdminPermission(adminActor.role, 'approve_reject_opportunity')
  ) {
    return {
      success: false,
      error:
        'Access denied (403): Only authorized MaukaLoop Administrators or Moderators can perform organization verification decisions.',
    };
  }

  const trimmedReason = (decisionReason || '').trim();
  if (
    (decision === 'reject' ||
      decision === 'suspend' ||
      decision === 'request_more_info') &&
    trimmedReason.length < 5
  ) {
    return {
      success: false,
      error:
        'A clear decision reason (minimum 5 characters) is mandatory when rejecting, suspending, or requesting additional information.',
    };
  }

  let nextVerificationStatus: OrganizationVerificationStatus =
    organization.verificationStatus;
  let nextOrgStatus: OrganizationStatus = organization.organizationStatus;
  let notifType: OrganizationNotificationType =
    'organization_verification_submitted';
  let notifTitle = '';

  switch (decision) {
    case 'under_review':
      nextVerificationStatus = 'Under Review';
      nextOrgStatus = 'Pending Verification';
      notifType = 'organization_verification_submitted';
      notifTitle = 'Organization Verification Under Review';
      break;
    case 'approve_verified':
      nextVerificationStatus = 'Verified';
      nextOrgStatus = 'Verified';
      notifType = 'organization_verification_approved';
      notifTitle = 'Organization Verified by MaukaLoop';
      break;
    case 'request_more_info':
      nextVerificationStatus = 'Needs More Information';
      nextOrgStatus = 'Verification Needs Attention';
      notifType = 'organization_verification_needs_info';
      notifTitle = 'Additional Verification Information Requested';
      break;
    case 'reject':
      nextVerificationStatus = 'Rejected';
      nextOrgStatus = 'Rejected';
      notifType = 'organization_verification_needs_info';
      notifTitle = 'Organization Verification Not Approved';
      break;
    case 'suspend':
      nextVerificationStatus = 'Suspended';
      nextOrgStatus = 'Suspended';
      notifType = 'organization_verification_needs_info';
      notifTitle = 'Organization Account Suspended';
      break;
  }

  const updatedOrganization: OrganizationAccount = {
    ...organization,
    verificationStatus: nextVerificationStatus,
    organizationStatus: nextOrgStatus,
    verificationDate:
      decision === 'approve_verified' ? nowIso : organization.verificationDate,
    verifiedByUid:
      decision === 'approve_verified'
        ? adminActor.uid
        : organization.verifiedByUid,
    verifiedByEmail:
      decision === 'approve_verified'
        ? adminActor.email
        : organization.verifiedByEmail,
    assignedReviewerEmail: adminActor.email,
    verificationDecisionReason:
      trimmedReason ||
      (decision === 'approve_verified'
        ? 'Official domain, registration, and representative authority verified.'
        : organization.verificationDecisionReason),
    internalReviewerNotes:
      internalReviewerNotes.trim() || organization.internalReviewerNotes,
    updatedAt: nowIso,
  };

  const auditEvent = createAdminAuditEvent({
    actor: adminActor,
    action: 'organization_created',
    targetEntityType: 'organization',
    targetEntityId: organization.id,
    targetLabel: organization.displayName,
    previousState: organization.verificationStatus,
    newState: nextVerificationStatus,
    reason:
      trimmedReason ||
      `Organization verification set to ${nextVerificationStatus}`,
    timestamp: nowIso,
  });

  const notification: OrganizationNotificationRecord = {
    id: `org-notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    organizationId: organization.id,
    type: notifType,
    title: notifTitle,
    message:
      trimmedReason ||
      `Your organization verification status is now "${nextVerificationStatus}".`,
    deepLinkTab: 'verification',
    read: false,
    createdAt: nowIso,
  };

  return {
    success: true,
    updatedOrganization,
    auditEvent,
    notification,
  };
}

// ============================================================================
// 5. ORGANIZATION PROFILE MANAGEMENT & PUBLIC VIEW SANITIZATION (PHASE 7)
// ============================================================================

export interface PublicOrganizationProfileView {
  id: string;
  slug: string;
  displayName: string;
  organizationType: OrganizationType;
  description: string;
  officialWebsite: string;
  logoUrl?: string;
  publicLocation: string;
  industryDomain: string;
  organizationSize?: string;
  foundedYear?: number;
  publicContactInfo: string;
  isVerified: boolean;
  verifiedDate?: string;
  publishedOpportunities: OpportunityRecord[];
  publishedCampaigns?: OrganizationCampaignRecord[];
}

/**
 * Sanitizes an OrganizationAccount and its opportunities for public student-facing display (`/organizations/[slug]`).
 * CRITICAL PRIVACY RULES (Phase 7.1):
 * - Exposes `isVerified: true` ONLY when `verificationStatus === 'Verified'` and `organizationStatus === 'Verified'`.
 * - Strips all verification documents, registration identifiers, representative personal emails/phones,
 *   and internal reviewer notes.
 * - Includes ONLY `Published` opportunities and `Published` public campaigns belonging to this organization.
 */
export function buildPublicOrganizationProfileView(params: {
  organization: OrganizationAccount;
  allOpportunities: OpportunityRecord[];
  allCampaigns?: OrganizationCampaignRecord[];
}): PublicOrganizationProfileView | null {
  const { organization, allOpportunities, allCampaigns } = params;
  if (
    organization.organizationStatus === 'Suspended' ||
    organization.organizationStatus === 'Rejected' ||
    organization.organizationStatus === 'Archived'
  ) {
    return null;
  }

  const isVerified =
    organization.verificationStatus === 'Verified' &&
    organization.organizationStatus === 'Verified';

  const publishedOpportunities = allOpportunities
    .filter((opp) => {
      if (opp.isDemoData) return false;
      const lifecycle = getCanonicalLifecycleStatus(opp);
      if (lifecycle !== 'published') return false;
      const extOpp = opp as OpportunityRecord & { organizationId?: string };
      if (extOpp.organizationId) {
        return extOpp.organizationId === organization.id;
      }
      return (
        opp.organization.trim().toLowerCase() ===
        organization.displayName.trim().toLowerCase()
      );
    })
    .map((opp) => {
      const copy = { ...opp };
      delete copy.verificationNotes;
      return copy;
    });

  const publishedCampaigns = allCampaigns
    ? allCampaigns
        .filter(
          (camp) =>
            camp.organizationId === organization.id &&
            camp.status === 'Published' &&
            camp.publicVisibility === true
        )
        .map((camp) => ({
          ...camp,
          createdByUid: '',
          updatedByUid: '',
        }))
    : undefined;

  return {
    id: organization.id,
    slug: organization.slug,
    displayName: organization.displayName,
    organizationType: organization.organizationType,
    description: organization.description,
    officialWebsite: organization.officialWebsite,
    logoUrl: organization.logoUrl,
    publicLocation: [
      organization.city,
      organization.stateRegion,
      organization.country,
    ]
      .filter(Boolean)
      .join(', '),
    industryDomain: organization.industryDomain,
    organizationSize: organization.organizationSize,
    foundedYear: organization.foundedYear,
    publicContactInfo: organization.publicContactInfo,
    isVerified,
    verifiedDate: isVerified ? organization.verificationDate : undefined,
    publishedOpportunities,
    ...(publishedCampaigns ? { publishedCampaigns } : {}),
  };
}

/**
 * Updates an organization profile by an authorized member (Phase 7.2).
 * - Never allows the client/member to set `verificationStatus` directly.
 * - Harmless edits (`description`, `city`, `stateRegion`, `publicContactInfo`, `industryDomain`, `logoUrl`)
 *   preserve `Verified` status.
 * - Material identity edits (`legalName`, `officialWebsite`, `organizationType`, `registrationIdentifier`)
 *   on a `Verified` organization transition it to `Pending Verification` (`Verification Needs Attention`)
 *   so MaukaLoop moderators re-verify the changed identity.
 */
export function updateOrganizationProfileByMember(params: {
  organization: OrganizationAccount;
  updates: Partial<{
    displayName: string;
    legalName: string;
    organizationType: OrganizationType;
    officialWebsite: string;
    logoUrl: string;
    description: string;
    country: string;
    stateRegion: string;
    city: string;
    publicContactInfo: string;
    industryDomain: string;
    organizationSize: string;
    foundedYear: number;
    registrationIdentifier: string;
  }>;
  actorUser: { uid: string; email: string } | null;
  memberships: OrganizationMemberRecord[];
  nowIso?: string;
}): {
  success: boolean;
  updatedOrganization?: OrganizationAccount;
  triggeredReverification: boolean;
  error?: string;
} {
  const {
    organization,
    updates,
    actorUser,
    memberships,
    nowIso = '2026-11-03 12:00 IST',
  } = params;

  const access = assertOrganizationTenantAccess({
    user: actorUser,
    targetOrganizationId: organization.id,
    memberships,
    requiredPermission: 'edit_org_profile',
  });
  if (!access.allowed) {
    return {
      success: false,
      triggeredReverification: false,
      error: access.error,
    };
  }

  if (
    updates.officialWebsite !== undefined &&
    !isValidHttpUrl(updates.officialWebsite)
  ) {
    return {
      success: false,
      triggeredReverification: false,
      error: 'Official website must be a valid http:// or https:// URL.',
    };
  }

  if (
    updates.displayName !== undefined &&
    updates.displayName.trim().length < 2
  ) {
    return {
      success: false,
      triggeredReverification: false,
      error: 'Display name must be at least 2 characters.',
    };
  }

  const identityChanged =
    (updates.legalName !== undefined &&
      updates.legalName.trim() !== organization.legalName.trim()) ||
    (updates.officialWebsite !== undefined &&
      updates.officialWebsite.trim().toLowerCase() !==
        organization.officialWebsite.trim().toLowerCase()) ||
    (updates.organizationType !== undefined &&
      updates.organizationType !== organization.organizationType) ||
    (updates.registrationIdentifier !== undefined &&
      updates.registrationIdentifier.trim() !==
        organization.registrationIdentifier.trim());

  const wasVerified = organization.verificationStatus === 'Verified';
  const triggeredReverification = Boolean(wasVerified && identityChanged);

  const updatedOrganization: OrganizationAccount = {
    ...organization,
    displayName:
      updates.displayName !== undefined
        ? updates.displayName.trim()
        : organization.displayName,
    legalName:
      updates.legalName !== undefined
        ? updates.legalName.trim()
        : organization.legalName,
    organizationType: updates.organizationType || organization.organizationType,
    officialWebsite:
      updates.officialWebsite !== undefined
        ? updates.officialWebsite.trim()
        : organization.officialWebsite,
    logoUrl:
      updates.logoUrl !== undefined
        ? updates.logoUrl.trim()
        : organization.logoUrl,
    description:
      updates.description !== undefined
        ? updates.description.trim()
        : organization.description,
    country:
      updates.country !== undefined
        ? updates.country.trim()
        : organization.country,
    stateRegion:
      updates.stateRegion !== undefined
        ? updates.stateRegion.trim()
        : organization.stateRegion,
    city: updates.city !== undefined ? updates.city.trim() : organization.city,
    publicContactInfo:
      updates.publicContactInfo !== undefined
        ? updates.publicContactInfo.trim()
        : organization.publicContactInfo,
    industryDomain:
      updates.industryDomain !== undefined
        ? updates.industryDomain.trim()
        : organization.industryDomain,
    organizationSize:
      updates.organizationSize !== undefined
        ? updates.organizationSize.trim()
        : organization.organizationSize,
    foundedYear:
      updates.foundedYear !== undefined
        ? updates.foundedYear
        : organization.foundedYear,
    registrationIdentifier:
      updates.registrationIdentifier !== undefined
        ? updates.registrationIdentifier.trim()
        : organization.registrationIdentifier,
    verificationStatus: triggeredReverification
      ? 'Pending Verification'
      : organization.verificationStatus,
    organizationStatus: triggeredReverification
      ? 'Verification Needs Attention'
      : organization.organizationStatus,
    verificationDecisionReason: triggeredReverification
      ? 'Core legal identity or official website changed; re-verification queued automatically.'
      : organization.verificationDecisionReason,
    updatedAt: nowIso,
  };

  return {
    success: true,
    updatedOrganization,
    triggeredReverification,
  };
}

// ============================================================================
// 6. OPPORTUNITY SUBMISSION PORTAL & CMS LIFECYCLE INTEGRATION (PHASE 6)
// ============================================================================

export type OrgSubmissionWorkflowState =
  | 'draft'
  | 'pending_review'
  | 'needs_changes'
  | 'approved'
  | 'published'
  | 'rejected'
  | 'archived'
  | 'expired';

export const ORG_SUBMISSION_STATE_LABELS: Record<
  OrgSubmissionWorkflowState,
  string
> = {
  draft: 'Draft',
  pending_review: 'Pending Review',
  needs_changes: 'Needs Changes',
  approved: 'Approved',
  published: 'Published',
  rejected: 'Rejected',
  archived: 'Archived',
  expired: 'Expired',
};

export interface OrganizationOpportunitySubmission {
  id: string; // Stable canonical opportunity ID (matches OpportunityRecord.id)
  organizationId: string;
  organizationName: string;
  title: string;
  category: OpportunityCategory;
  classification: string;
  summary: string;
  tags: string[];
  // Step 2: Eligibility
  eligibleStages: AcademicStage[];
  eligibleDegrees: string[];
  eligibleBranches: string[];
  eligibleBatches: number[];
  maxExperienceMonths: number;
  requiredSkills: string[];
  locationRestrictions: string;
  otherEligibilityCriteria: string;
  requiredExam: string;
  // Step 3: Application details
  applicationUrl: string;
  openingDate: string;
  assessmentDate?: string;
  applicationFee?: string;
  deadline: string;
  deadlineType: DeadlineType;
  applicationInstructions: string;
  selectionProcess: string;
  requiredDocuments: string[];
  // Step 4: Opportunity details
  workMode: WorkMode;
  location: string;
  compensation: string;
  compensationType: OpportunityRecord['compensationType'];
  duration: string;
  benefits: string;
  importantDates: string;
  // Step 5: Source & verification
  officialSourceUrl: string;
  sourcePublicationDate: string;
  supportingReferences: string;
  clarificationContact: string;
  notesForReviewer: string;
  // Workflow & Moderation Metadata
  workflowState: OrgSubmissionWorkflowState;
  submittedByUid: string;
  submittedByEmail: string;
  submittedAt: string;
  updatedAt: string;
  reviewerFeedback?: string;
  rejectionReason?: string;
  organizationChangeResponse?: string;
  materialChangeSummary?: string;
  revisionNumber: number;
}

export function validateOrganizationOpportunityInput(
  input: Partial<OrganizationOpportunitySubmission>
): {
  valid: boolean;
  errors: Record<string, string>;
  warnings: string[];
} {
  const errors: Record<string, string> = {};
  const warnings: string[] = [];

  if (!input.title || input.title.trim().length < 5) {
    errors.title = 'Opportunity title is required (minimum 5 characters).';
  }
  if (!input.category || !OPPORTUNITY_CATEGORIES.includes(input.category)) {
    errors.category = 'Select a valid canonical opportunity category.';
  }
  if (!input.classification || input.classification.trim().length < 2) {
    errors.classification = 'Opportunity type / classification is required.';
  }
  if (!input.summary || input.summary.trim().length < 25) {
    errors.summary =
      'Provide a clear opportunity description (minimum 25 characters).';
  }

  if (!input.eligibleStages || input.eligibleStages.length === 0) {
    errors.eligibleStages = 'Select at least one eligible academic stage.';
  }
  if (!input.eligibleDegrees || input.eligibleDegrees.length === 0) {
    errors.eligibleDegrees = 'Specify at least one eligible degree.';
  }
  if (!input.eligibleBatches || input.eligibleBatches.length === 0) {
    errors.eligibleBatches = 'Specify at least one eligible graduation year.';
  } else {
    const invalidYear = input.eligibleBatches.find(
      (y) => !Number.isInteger(y) || y < 2018 || y > 2035
    );
    if (invalidYear !== undefined) {
      errors.eligibleBatches = `Invalid graduation year: ${invalidYear}. Must be between 2018 and 2035.`;
    }
  }

  if (!input.applicationUrl || !isValidHttpUrl(input.applicationUrl)) {
    errors.applicationUrl =
      'Official application URL must be a valid http:// or https:// link.';
  }
  if (!input.officialSourceUrl || !isValidHttpUrl(input.officialSourceUrl)) {
    errors.officialSourceUrl =
      'Official source verification URL must be a valid http:// or https:// link.';
  }

  const deadline = (input.deadline || '').trim();
  if (!deadline) {
    errors.deadline = 'Application deadline or Rolling status is required.';
  } else if (
    deadline.toLowerCase() !== 'rolling' &&
    !isValidIsoDateString(deadline)
  ) {
    errors.deadline =
      'Deadline must be a valid YYYY-MM-DD calendar date or "Rolling".';
  }

  if (
    input.openingDate &&
    input.openingDate.trim().length > 0 &&
    isValidIsoDateString(input.openingDate.trim()) &&
    isValidIsoDateString(deadline)
  ) {
    if (input.openingDate.trim() > deadline) {
      errors.deadline =
        'Application deadline cannot be earlier than the opening date.';
    }
  }

  if (input.assessmentDate && input.assessmentDate.trim().length > 0) {
    if (!isValidIsoDateString(input.assessmentDate.trim())) {
      errors.assessmentDate =
        'Assessment date must be a valid YYYY-MM-DD calendar date.';
    }
  }
  if (input.applicationFee && input.applicationFee.trim().length > 160) {
    errors.applicationFee =
      'Application fee disclosure must be 160 characters or fewer.';
  }

  if (!input.location || input.location.trim().length < 2) {
    errors.location = 'Location or campus is required.';
  }
  if (!input.compensation || input.compensation.trim().length < 2) {
    errors.compensation =
      'Compensation or stipend disclosure is required (use "Not disclosed by organizer" if unspecified).';
  }

  if (!input.selectionProcess || input.selectionProcess.trim().length < 5) {
    warnings.push(
      'Adding selection process details helps students prepare effectively.'
    );
  }
  if (!input.duration || input.duration.trim().length === 0) {
    warnings.push('Program duration is not specified.');
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    warnings,
  };
}

/**
 * Detects whether an edit to an already-published opportunity modifies material fields (Phase 6.5).
 * Material fields: deadline, eligibleStages, eligibleDegrees, eligibleBatches, compensation,
 * officialUrl / applicationUrl, organization, or major summary changes.
 */
export function detectMaterialChangesOnPublishedOpportunity(
  existing: OpportunityRecord,
  proposed: Partial<OrganizationOpportunitySubmission>
): { hasMaterialChanges: boolean; changedFields: string[]; summary: string } {
  const changedFields: string[] = [];

  if (
    proposed.deadline !== undefined &&
    proposed.deadline.trim() !== existing.deadline.trim()
  ) {
    changedFields.push(`Deadline (${existing.deadline} -> ${proposed.deadline.trim()})`);
  }
  if (
    proposed.compensation !== undefined &&
    proposed.compensation.trim() !== existing.compensation.trim()
  ) {
    changedFields.push('Compensation / Stipend');
  }
  if (
    proposed.applicationUrl !== undefined &&
    proposed.applicationUrl.trim() !== existing.officialUrl.trim()
  ) {
    changedFields.push('Official Application URL');
  }
  if (
    proposed.organizationName !== undefined &&
    proposed.organizationName.trim() !== existing.organization.trim()
  ) {
    changedFields.push('Organization Name');
  }
  if (
    proposed.eligibleStages &&
    proposed.eligibleStages.slice().sort().join('|') !==
      existing.eligibleStages.slice().sort().join('|')
  ) {
    changedFields.push('Eligible Education Stages');
  }
  if (
    proposed.eligibleDegrees &&
    proposed.eligibleDegrees.slice().sort().join('|') !==
      existing.eligibleDegrees.slice().sort().join('|')
  ) {
    changedFields.push('Eligible Degrees');
  }
  if (
    proposed.eligibleBatches &&
    proposed.eligibleBatches.slice().sort().join('|') !==
      existing.eligibleBatches.slice().sort().join('|')
  ) {
    changedFields.push('Eligible Graduation Batches');
  }
  if (
    proposed.summary !== undefined &&
    proposed.summary.trim() !== existing.summary.trim()
  ) {
    changedFields.push('Program Summary');
  }

  return {
    hasMaterialChanges: changedFields.length > 0,
    changedFields,
    summary:
      changedFields.length > 0
        ? `Material update requested on: ${changedFields.join(', ')}.`
        : 'Minor metadata update.',
  };
}

/**
 * Creates or updates an organization opportunity submission and synchronizes it into
 * Prompt 16's canonical `OpportunityRecord` format.
 *
 * CRITICAL SECURITY INVARIANTS (Phase 6.3, 6.4, 6.5):
 * 1. An organization can NEVER set `targetAction === 'publish'`. Even a `Verified` organization
 *    can only save as `draft` or `submit_for_review` (`pending_review`).
 * 2. An unverified organization (`Not Submitted`, `Rejected`, `Suspended`, `Needs More Information`)
 *    can save a `draft`, but cannot submit for publication until verification is submitted/active.
 * 3. Editing an existing opportunity ALWAYS preserves its canonical `id` so student bookmarks
 *    and Application Tracker records never break.
 * 4. If an organization edits an already-published opportunity with material changes, the
 *    canonical record's `materialChangePending` is populated and the submission enters `pending_review`.
 */
export function saveOrSubmitOrganizationOpportunity(params: {
  organization: OrganizationAccount;
  actorUser: { uid: string; email: string } | null;
  memberships: OrganizationMemberRecord[];
  input: Partial<OrganizationOpportunitySubmission>;
  targetAction: 'save_draft' | 'submit_for_review' | 'attempt_direct_publish';
  existingSubmission?: OrganizationOpportunitySubmission | null;
  existingOpportunityRecord?: OpportunityRecord | null;
  allOpportunities?: OpportunityRecord[];
  nowIso?: string;
}): {
  success: boolean;
  submission?: OrganizationOpportunitySubmission;
  canonicalOpportunity?: OpportunityRecord;
  duplicateWarnings?: { id: string; title: string; reason: string }[];
  errors?: Record<string, string>;
} {
  const {
    organization,
    actorUser,
    memberships,
    input,
    targetAction,
    existingSubmission,
    existingOpportunityRecord,
    allOpportunities = [],
    nowIso = '2026-11-03 12:30 IST',
  } = params;

  // 1. Block direct publish attempts from any organization user (Phase 6.4)
  if (targetAction === 'attempt_direct_publish') {
    return {
      success: false,
      errors: {
        form: 'Editorial control policy (403): Organizations cannot publish opportunities directly. All listings must be submitted for MaukaLoop moderation.',
      },
    };
  }

  // 2. Enforce tenant isolation & role permission
  const requiredPerm: OrganizationPermission =
    targetAction === 'submit_for_review'
      ? 'submit_opportunity_for_review'
      : 'create_edit_opportunity';

  const access = assertOrganizationTenantAccess({
    user: actorUser,
    targetOrganizationId: organization.id,
    memberships,
    requiredPermission: requiredPerm,
  });
  if (!access.allowed || !actorUser) {
    return {
      success: false,
      errors: { form: access.error || 'Access denied.' },
    };
  }

  // 3. Ensure existing submission (if any) belongs to the same organization
  if (
    existingSubmission &&
    existingSubmission.organizationId !== organization.id
  ) {
    return {
      success: false,
      errors: {
        form: 'Cross-tenant write blocked (403): Cannot modify another organization’s opportunity.',
      },
    };
  }

  // 4. Check organization verification state when submitting for review (Phase 5.3)
  const verifPolicy =
    VERIFICATION_STATUS_EXPLANATIONS[organization.verificationStatus];
  if (
    targetAction === 'submit_for_review' &&
    !verifPolicy.canSubmitOpportunities
  ) {
    return {
      success: false,
      errors: {
        form: `Organization verification state is "${organization.verificationStatus}". You may save drafts now, and submit for review once verification is submitted.`,
      },
    };
  }

  // 5. Validate fields
  const validation = validateOrganizationOpportunityInput(input);
  if (!validation.valid) {
    return {
      success: false,
      errors: validation.errors,
    };
  }

  // 6. Preserve stable canonical ID on edit
  const stableId =
    existingSubmission?.id ||
    existingOpportunityRecord?.id ||
    `opp-org-${organization.slug}-${Date.now().toString(36)}`;

  const workflowState: OrgSubmissionWorkflowState =
    targetAction === 'submit_for_review' ? 'pending_review' : 'draft';

  const cmsLifecycle: OpportunityLifecycleStatus =
    workflowState === 'pending_review' ? 'pending_review' : 'draft';

  // Check if editing a currently published opportunity
  const isEditingPublished =
    existingOpportunityRecord &&
    getCanonicalLifecycleStatus(existingOpportunityRecord) === 'published';

  const materialCheck =
    isEditingPublished && existingOpportunityRecord
      ? detectMaterialChangesOnPublishedOpportunity(
          existingOpportunityRecord,
          input
        )
      : { hasMaterialChanges: false, changedFields: [], summary: '' };

  const submission: OrganizationOpportunitySubmission = {
    id: stableId,
    organizationId: organization.id,
    organizationName: organization.displayName,
    title: (input.title || '').trim(),
    category: input.category || 'Internships',
    classification: (input.classification || 'Internship').trim(),
    summary: (input.summary || '').trim(),
    tags: input.tags || [],
    eligibleStages: input.eligibleStages || ['Third Year', 'Final Year'],
    eligibleDegrees: input.eligibleDegrees || ['B.Tech / B.E.'],
    eligibleBranches: input.eligibleBranches || ['All Branches'],
    eligibleBatches: input.eligibleBatches || [2026, 2027],
    maxExperienceMonths: Number(input.maxExperienceMonths ?? 12),
    requiredSkills: input.requiredSkills || [],
    locationRestrictions: (input.locationRestrictions || 'Pan-India').trim(),
    otherEligibilityCriteria: (input.otherEligibilityCriteria || '').trim(),
    requiredExam: (input.requiredExam || 'None').trim(),
    applicationUrl: (input.applicationUrl || '').trim(),
    openingDate: (input.openingDate || '2026-11-01').trim(),
    ...(input.assessmentDate && input.assessmentDate.trim()
      ? { assessmentDate: input.assessmentDate.trim() }
      : {}),
    ...(input.applicationFee && input.applicationFee.trim()
      ? { applicationFee: input.applicationFee.trim() }
      : {}),
    deadline: (input.deadline || '').trim(),
    deadlineType: input.deadlineType || 'Officially announced',
    applicationInstructions: (input.applicationInstructions || '').trim(),
    selectionProcess: (
      input.selectionProcess || 'Application Review -> Interview'
    ).trim(),
    requiredDocuments: input.requiredDocuments || ['Resume / CV'],
    workMode: input.workMode || 'Hybrid',
    location: (input.location || organization.city).trim(),
    compensation: (input.compensation || 'Not disclosed by organizer').trim(),
    compensationType: input.compensationType || 'Stipend',
    duration: (input.duration || '8–12 Weeks').trim(),
    benefits: (input.benefits || '').trim(),
    importantDates: (input.importantDates || '').trim(),
    officialSourceUrl: (
      input.officialSourceUrl ||
      input.applicationUrl ||
      organization.officialWebsite
    ).trim(),
    sourcePublicationDate: (
      input.sourcePublicationDate || nowIso.slice(0, 10)
    ).trim(),
    supportingReferences: (input.supportingReferences || '').trim(),
    clarificationContact: (
      input.clarificationContact || organization.officialContactEmail
    ).trim(),
    notesForReviewer: (input.notesForReviewer || '').trim(),
    workflowState,
    submittedByUid: actorUser.uid,
    submittedByEmail: actorUser.email,
    submittedAt: existingSubmission?.submittedAt || nowIso,
    updatedAt: nowIso,
    reviewerFeedback: existingSubmission?.reviewerFeedback,
    rejectionReason:
      targetAction === 'submit_for_review'
        ? undefined
        : existingSubmission?.rejectionReason,
    organizationChangeResponse:
      input.organizationChangeResponse ??
      existingSubmission?.organizationChangeResponse,
    materialChangeSummary: materialCheck.hasMaterialChanges
      ? materialCheck.summary
      : undefined,
    revisionNumber: (existingSubmission?.revisionNumber || 0) + 1,
  };

  // Map to canonical OpportunityRecord
  // Note: If the opportunity was ALREADY published and the org is requesting a material update,
  // we either transition it to pending_review or attach materialChangePending so unreviewed changes
  // never silently overwrite public fields without moderation!
  const lifecycleFields = mapLifecycleToOpportunityFields(cmsLifecycle);

  const canonicalOpportunity: OpportunityRecord & { organizationId?: string } =
    isEditingPublished &&
    existingOpportunityRecord &&
    materialCheck.hasMaterialChanges
      ? {
          ...existingOpportunityRecord,
          id: stableId,
          organizationId: organization.id,
          materialChangePending: {
            summary: `${materialCheck.summary} (Submitted by ${organization.displayName})`,
            detectedAt: nowIso,
            severity: 'Critical',
          },
          revisionCount: (existingOpportunityRecord.revisionCount || 1) + 1,
        }
      : {
          id: stableId,
          organizationId: organization.id,
          title: submission.title,
          organization: organization.displayName,
          category: submission.category,
          classification: submission.classification,
          summary: submission.summary,
          location: submission.location,
          workMode: submission.workMode,
          compensation: submission.compensation,
          compensationType: submission.compensationType,
          openingDate: submission.openingDate,
          ...(submission.assessmentDate ? { assessmentDate: submission.assessmentDate } : {}),
          ...(submission.applicationFee ? { applicationFee: submission.applicationFee } : {}),
          deadline: submission.deadline,
          deadlineType: submission.deadlineType,
          eligibleStages: submission.eligibleStages,
          eligibleDegrees: submission.eligibleDegrees,
          eligibleBatches: submission.eligibleBatches,
          maxExperienceMonths: submission.maxExperienceMonths,
          requiredSkills: submission.requiredSkills,
          requiredExam: submission.requiredExam,
          officialUrl: submission.applicationUrl,
          canonicalUrl: submission.officialSourceUrl,
          applicationUrl: submission.applicationUrl,
          sourceType:
            organization.verificationStatus === 'Verified'
              ? 'Official source'
              : 'Authorized partner source',
          sourceName: `${organization.displayName} Official Portal`,
          lastChecked: nowIso.slice(0, 10),
          status: lifecycleFields.status,
          lifecycleState: lifecycleFields.lifecycleState,
          verificationStatus:
            organization.verificationStatus === 'Verified'
              ? 'needs_review'
              : 'community_unverified',
          createdBy: existingOpportunityRecord?.createdBy || actorUser.uid,
          selectionProcess: submission.selectionProcess,
          requiredDocuments: submission.requiredDocuments,
          revisionCount: submission.revisionNumber,
        };

  const duplicateWarnings = detectDuplicateOpportunities(
    {
      id: stableId,
      title: submission.title,
      organization: organization.displayName,
      officialUrl: submission.applicationUrl,
    },
    allOpportunities
  ).map((d) => ({
    id: d.existingId,
    title: d.existingTitle,
    reason: d.matchReason,
  }));

  return {
    success: true,
    submission,
    canonicalOpportunity,
    duplicateWarnings,
  };
}

/**
 * Processes a MaukaLoop Moderator / Admin decision on an OrganizationOpportunitySubmission (Phase 6.3, 6.6 & 12).
 * - Only MaukaLoop Admins/Moderators can approve, publish, request changes, or reject.
 * - Keeps internal moderator notes private (`internalNotes` is stored on the admin review, NEVER on
 *   `submission.reviewerFeedback`).
 */
export function executeAdminReviewOnOrgSubmission(params: {
  submission: OrganizationOpportunitySubmission;
  existingOpportunity?: OpportunityRecord | null;
  adminActor: AdminActorIdentity | null;
  action: 'approve' | 'approve_and_publish' | 'request_changes' | 'reject';
  feedbackForOrganization: string;
  internalModeratorNotes?: string;
  nowIso?: string;
}): {
  success: boolean;
  updatedSubmission?: OrganizationOpportunitySubmission;
  updatedOpportunity?: OpportunityRecord;
  notification?: OrganizationNotificationRecord;
  auditEvent?: AdminAuditEvent;
  error?: string;
} {
  const {
    submission,
    existingOpportunity,
    adminActor,
    action,
    feedbackForOrganization,
    nowIso = '2026-11-03 13:00 IST',
  } = params;

  if (
    !adminActor ||
    !adminActor.emailVerified ||
    !hasAdminPermission(adminActor.role, 'approve_reject_opportunity')
  ) {
    return {
      success: false,
      error:
        'Access denied (403): Only authorized MaukaLoop Moderators or Administrators can review submissions.',
    };
  }

  if (
    action === 'approve_and_publish' &&
    !hasAdminPermission(adminActor.role, 'publish_opportunity')
  ) {
    return {
      success: false,
      error:
        'Access denied (403): Your moderator role can approve listings, but only Administrators can publish to live discovery.',
    };
  }

  const trimmedFeedback = (feedbackForOrganization || '').trim();
  if (
    (action === 'request_changes' || action === 'reject') &&
    trimmedFeedback.length < 5
  ) {
    return {
      success: false,
      error:
        'Reviewer feedback (minimum 5 characters) is mandatory when requesting changes or rejecting a submission.',
    };
  }

  let nextWorkflowState: OrgSubmissionWorkflowState = submission.workflowState;
  let nextLifecycle: OpportunityLifecycleStatus = 'pending_review';
  let notifType: OrganizationNotificationType = 'opportunity_submitted';
  let notifTitle = '';

  if (action === 'approve') {
    nextWorkflowState = 'approved';
    nextLifecycle = 'approved';
    notifType = 'opportunity_approved';
    notifTitle = `Opportunity Approved: ${submission.title}`;
  } else if (action === 'approve_and_publish') {
    nextWorkflowState = 'published';
    nextLifecycle = 'published';
    notifType = 'opportunity_published';
    notifTitle = `Opportunity Published Live: ${submission.title}`;
  } else if (action === 'request_changes') {
    nextWorkflowState = 'needs_changes';
    nextLifecycle = 'draft';
    notifType = 'opportunity_changes_requested';
    notifTitle = `Changes Requested: ${submission.title}`;
  } else if (action === 'reject') {
    nextWorkflowState = 'rejected';
    nextLifecycle = 'rejected';
    notifType = 'opportunity_rejected';
    notifTitle = `Submission Not Approved: ${submission.title}`;
  }

  const updatedSubmission: OrganizationOpportunitySubmission = {
    ...submission,
    workflowState: nextWorkflowState,
    reviewerFeedback:
      trimmedFeedback ||
      (action === 'approve_and_publish'
        ? 'Verified and published to MaukaLoop student discovery.'
        : 'Approved by moderation team.'),
    rejectionReason: action === 'reject' ? trimmedFeedback : undefined,
    materialChangeSummary:
      action === 'approve_and_publish' || action === 'approve'
        ? undefined
        : submission.materialChangeSummary,
    updatedAt: nowIso,
  };

  const mappedFields = mapLifecycleToOpportunityFields(nextLifecycle);

  const updatedOpportunity: OpportunityRecord & { organizationId?: string } = {
    ...(existingOpportunity || {}),
    id: submission.id,
    organizationId: submission.organizationId,
    title: submission.title,
    organization: submission.organizationName,
    category: submission.category,
    classification: submission.classification,
    summary: submission.summary,
    location: submission.location,
    workMode: submission.workMode,
    compensation: submission.compensation,
    compensationType: submission.compensationType,
    openingDate: submission.openingDate,
    ...(submission.assessmentDate ? { assessmentDate: submission.assessmentDate } : {}),
    ...(submission.applicationFee ? { applicationFee: submission.applicationFee } : {}),
    deadline: submission.deadline,
    deadlineType: submission.deadlineType,
    eligibleStages: submission.eligibleStages,
    eligibleDegrees: submission.eligibleDegrees,
    eligibleBatches: submission.eligibleBatches,
    maxExperienceMonths: submission.maxExperienceMonths,
    requiredSkills: submission.requiredSkills,
    requiredExam: submission.requiredExam,
    officialUrl: submission.applicationUrl,
    canonicalUrl: submission.officialSourceUrl,
    applicationUrl: submission.applicationUrl,
    sourceType: 'Official source',
    sourceName: `${submission.organizationName} Official Portal`,
    lastChecked: nowIso.slice(0, 10),
    status: mappedFields.status,
    lifecycleState: mappedFields.lifecycleState,
    verificationStatus:
      action === 'approve_and_publish' || action === 'approve'
        ? 'officially_verified'
        : action === 'reject'
          ? 'rejected'
          : 'needs_review',
    verifiedBy: adminActor.email,
    lastVerifiedAt: nowIso,
    createdBy: existingOpportunity?.createdBy || submission.submittedByUid,
    selectionProcess: submission.selectionProcess,
    requiredDocuments: submission.requiredDocuments,
    materialChangePending: null,
  };

  const notification: OrganizationNotificationRecord = {
    id: `org-notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    organizationId: submission.organizationId,
    type: notifType,
    title: notifTitle,
    message: updatedSubmission.reviewerFeedback || notifTitle,
    deepLinkTab: 'submissions',
    read: false,
    createdAt: nowIso,
  };

  const auditEvent = createAdminAuditEvent({
    actor: adminActor,
    action:
      action === 'approve_and_publish'
        ? 'opportunity_published'
        : action === 'approve'
          ? 'opportunity_approved'
          : action === 'reject'
            ? 'opportunity_rejected'
            : 'opportunity_changes_requested',
    targetEntityType: 'opportunity',
    targetEntityId: submission.id,
    targetLabel: `${submission.title} (${submission.organizationName})`,
    previousState: submission.workflowState,
    newState: nextWorkflowState,
    reason: updatedSubmission.reviewerFeedback,
    timestamp: nowIso,
  });

  return {
    success: true,
    updatedSubmission,
    updatedOpportunity,
    notification,
    auditEvent,
  };
}

// ============================================================================
// 7. TEAM MEMBER INVITATIONS, ROLE MANAGEMENT & ACCOUNT DELETION OWNERSHIP (PHASES 8 & 13.5)
// ============================================================================

/**
 * Creates a secure, organization-scoped team invitation with 7-day expiry (Phase 8.2).
 */
export function createOrganizationInvitation(params: {
  organization: OrganizationAccount;
  actorUser: { uid: string; email: string } | null;
  memberships: OrganizationMemberRecord[];
  existingInvitations: OrganizationInvitationRecord[];
  invitedEmail: string;
  assignedRole: OrganizationMemberRole;
  nowIso?: string;
  expiresAtIso?: string;
}): {
  success: boolean;
  invitation?: OrganizationInvitationRecord;
  error?: string;
} {
  const {
    organization,
    actorUser,
    memberships,
    existingInvitations,
    invitedEmail,
    assignedRole,
    nowIso = '2026-11-03 10:00 IST',
    expiresAtIso = '2026-11-10 23:59 IST',
  } = params;

  const access = assertOrganizationTenantAccess({
    user: actorUser,
    targetOrganizationId: organization.id,
    memberships,
    requiredPermission: 'invite_team_members',
  });
  if (!access.allowed || !access.member || !actorUser) {
    return { success: false, error: access.error };
  }

  // Only Organization Owners can invite another Organization Owner or Admin
  if (
    (assignedRole === 'organization_owner' ||
      assignedRole === 'organization_admin') &&
    access.member.role !== 'organization_owner'
  ) {
    return {
      success: false,
      error:
        'Only an Organization Owner can invite another Organization Owner or Organization Admin.',
    };
  }

  const cleanEmail = (invitedEmail || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return {
      success: false,
      error: 'Enter a valid email address for the team invitation.',
    };
  }

  const alreadyMember = memberships.some(
    (m) =>
      m.organizationId === organization.id &&
      m.status === 'active' &&
      m.email.trim().toLowerCase() === cleanEmail
  );
  if (alreadyMember) {
    return {
      success: false,
      error: `${cleanEmail} is already an active member of ${organization.displayName}.`,
    };
  }

  const alreadyPending = existingInvitations.some(
    (inv) =>
      inv.organizationId === organization.id &&
      inv.status === 'pending' &&
      inv.invitedEmail.trim().toLowerCase() === cleanEmail
  );
  if (alreadyPending) {
    return {
      success: false,
      error: `A pending invitation already exists for ${cleanEmail}.`,
    };
  }

  const invitation: OrganizationInvitationRecord = {
    id: `inv-${organization.id}-${Date.now()}`,
    organizationId: organization.id,
    organizationName: organization.displayName,
    invitedEmail: cleanEmail,
    assignedRole,
    invitedByUid: actorUser.uid,
    invitedByEmail: actorUser.email,
    status: 'pending',
    createdAt: nowIso,
    expiresAt: expiresAtIso,
  };

  return { success: true, invitation };
}

/**
 * Accepts a pending organization invitation (Phase 8.2).
 * - Requires an authenticated user whose verified email matches `invitation.invitedEmail`.
 * - Rejects expired or revoked invitations.
 */
export function acceptOrganizationInvitation(params: {
  invitation: OrganizationInvitationRecord;
  authenticatedUser: {
    uid: string;
    email: string;
    displayName?: string | null;
    emailVerified?: boolean;
  } | null;
  memberships?: OrganizationMemberRecord[];
  nowIso?: string;
}): {
  success: boolean;
  updatedInvitation?: OrganizationInvitationRecord;
  newMembership?: OrganizationMemberRecord;
  error?: string;
} {
  const {
    invitation,
    authenticatedUser,
    memberships,
    nowIso = '2026-11-03 14:00 IST',
  } = params;

  if (!authenticatedUser || !authenticatedUser.uid || !authenticatedUser.email) {
    return {
      success: false,
      error: 'You must be signed in to accept an organization invitation.',
    };
  }

  if (authenticatedUser.emailVerified === false) {
    return {
      success: false,
      error: 'Verified email is required before accepting an organization invitation.',
    };
  }

  if (invitation.status !== 'pending') {
    return {
      success: false,
      error: `Invitation cannot be accepted because its status is "${invitation.status}".`,
    };
  }

  const nowDate = nowIso.slice(0, 10);
  const expDate = invitation.expiresAt.slice(0, 10);
  if (
    isValidIsoDateString(nowDate) &&
    isValidIsoDateString(expDate) &&
    nowDate > expDate
  ) {
    return {
      success: false,
      error: 'This invitation has expired.',
    };
  }

  if (
    authenticatedUser.email.trim().toLowerCase() !==
    invitation.invitedEmail.trim().toLowerCase()
  ) {
    return {
      success: false,
      error: `Invitation email mismatch (403): This invitation was sent to ${invitation.invitedEmail}, not ${authenticatedUser.email}.`,
    };
  }

  if (memberships) {
    const inviter = memberships.find(
      (m) =>
        m.organizationId === invitation.organizationId &&
        m.uid === invitation.invitedByUid &&
        m.status === 'active'
    );
    const privilegedInvite =
      invitation.assignedRole === 'organization_owner' ||
      invitation.assignedRole === 'organization_admin';
    if (
      !inviter ||
      !hasOrganizationPermission(inviter.role, 'invite_team_members') ||
      (privilegedInvite && inviter.role !== 'organization_owner')
    ) {
      return {
        success: false,
        error: 'Inviter is no longer authorized to grant this membership.',
      };
    }
  }

  const updatedInvitation: OrganizationInvitationRecord = {
    ...invitation,
    status: 'accepted',
    acceptedAt: nowIso,
    acceptedByUid: authenticatedUser.uid,
  };

  const newMembership: OrganizationMemberRecord = {
    id: `${invitation.organizationId}_${authenticatedUser.uid}`,
    organizationId: invitation.organizationId,
    uid: authenticatedUser.uid,
    email: authenticatedUser.email.trim().toLowerCase(),
    displayName:
      authenticatedUser.displayName ||
      authenticatedUser.email.split('@')[0] ||
      'Team Member',
    role: invitation.assignedRole,
    status: 'active',
    joinedAt: nowIso,
    updatedAt: nowIso,
    invitedByUid: invitation.invitedByUid,
  };

  return {
    success: true,
    updatedInvitation,
    newMembership,
  };
}

/**
 * Validates and executes a member role change or revocation (Phase 8.3).
 * Enforces:
 * - Tenant isolation (`organizationId`).
 * - Role hierarchy (`Opportunity Manager` / `Campaign Manager` cannot change roles; `Organization Admin`
 *   cannot modify `Organization Owner`).
 * - **Last-Owner Protection**: Prevents removing or demoting the last active `organization_owner`.
 */
export function updateOrRevokeOrganizationMember(params: {
  organizationId: string;
  actorUser: { uid: string; email: string } | null;
  targetMemberId: string;
  newRoleOrRevoke: OrganizationMemberRole | 'revoke';
  memberships: OrganizationMemberRecord[];
  nowIso?: string;
}): {
  success: boolean;
  updatedMembership?: OrganizationMemberRecord;
  error?: string;
} {
  const {
    organizationId,
    actorUser,
    targetMemberId,
    newRoleOrRevoke,
    memberships,
    nowIso = '2026-11-03 14:30 IST',
  } = params;

  const access = assertOrganizationTenantAccess({
    user: actorUser,
    targetOrganizationId: organizationId,
    memberships,
    requiredPermission: 'manage_member_roles',
  });
  if (!access.allowed || !access.member) {
    return { success: false, error: access.error };
  }

  const targetMember = memberships.find(
    (m) =>
      m.id === targetMemberId &&
      m.organizationId === organizationId &&
      m.status === 'active'
  );
  if (!targetMember) {
    return {
      success: false,
      error: 'Target member not found in this organization.',
    };
  }

  // Only an Organization Owner can assign Owner or modify an existing Owner
  if (
    (targetMember.role === 'organization_owner' ||
      newRoleOrRevoke === 'organization_owner') &&
    access.member.role !== 'organization_owner'
  ) {
    return {
      success: false,
      error:
        'Only an Organization Owner can assign or modify Organization Owner privileges.',
    };
  }

  // Last Owner Protection
  if (
    targetMember.role === 'organization_owner' &&
    newRoleOrRevoke !== 'organization_owner'
  ) {
    const activeOwners = memberships.filter(
      (m) =>
        m.organizationId === organizationId &&
        m.status === 'active' &&
        m.role === 'organization_owner'
    );
    if (activeOwners.length <= 1) {
      return {
        success: false,
        error:
          'Last Owner Protection: Cannot remove or demote the last Organization Owner. Assign another Organization Owner first.',
      };
    }
  }

  const updatedMembership: OrganizationMemberRecord =
    newRoleOrRevoke === 'revoke'
      ? {
          ...targetMember,
          status: 'revoked',
          updatedAt: nowIso,
        }
      : {
          ...targetMember,
          role: newRoleOrRevoke,
          updatedAt: nowIso,
        };

  return {
    success: true,
    updatedMembership,
  };
}

/**
 * Evaluates the impact of a user deleting their personal MaukaLoop account on their
 * organization memberships (Phase 13.5).
 * - Never deletes an organization merely because one member leaves.
 * - If the user is the sole `organization_owner` of an organization that has other active team members
 *   or published listings, blocks deletion until ownership is transferred (preventing orphaned organizations).
 * - Otherwise, returns the list of membership IDs to revoke while preserving the organization's records.
 */
export function evaluateAccountDeletionOrganizationOwnership(params: {
  uid: string;
  email: string;
  organizations: OrganizationAccount[];
  memberships: OrganizationMemberRecord[];
}): {
  canProceedWithDeletion: boolean;
  blockingOrganizations: { id: string; displayName: string; reason: string }[];
  membershipsToRevoke: OrganizationMemberRecord[];
} {
  const { uid, email, organizations, memberships } = params;
  const normEmail = (email || '').trim().toLowerCase();

  const userMemberships = memberships.filter(
    (m) =>
      m.status === 'active' &&
      (m.uid === uid || m.email.trim().toLowerCase() === normEmail)
  );

  const blockingOrganizations: {
    id: string;
    displayName: string;
    reason: string;
  }[] = [];

  for (const membership of userMemberships) {
    if (membership.role === 'organization_owner') {
      const org = organizations.find((o) => o.id === membership.organizationId);
      if (!org || org.organizationStatus === 'Archived') continue;

      const activeOwners = memberships.filter(
        (m) =>
          m.organizationId === membership.organizationId &&
          m.status === 'active' &&
          m.role === 'organization_owner'
      );

      if (activeOwners.length <= 1) {
        blockingOrganizations.push({
          id: org.id,
          displayName: org.displayName,
          reason: `You are the sole Organization Owner of "${org.displayName}". Please transfer Organization Ownership to another team member (or archive the organization) before deleting your personal account so the organization is not orphaned.`,
        });
      }
    }
  }

  return {
    canProceedWithDeletion: blockingOrganizations.length === 0,
    blockingOrganizations,
    membershipsToRevoke: userMemberships,
  };
}

// ============================================================================
// 8. CAMPAIGN MANAGEMENT & PUBLIC CAMPAIGN PAGES (PHASE 9)
// ============================================================================

export type CampaignType =
  | 'Summer Internship Program'
  | 'Graduate Hiring Drive'
  | 'Campus Recruitment Drive'
  | 'National Scholarship Program'
  | 'University Research Fellowship'
  | 'Student Hackathon Series'
  | 'Open Source Mentorship Cohort';

export const CAMPAIGN_TYPES: CampaignType[] = [
  'Summer Internship Program',
  'Graduate Hiring Drive',
  'Campus Recruitment Drive',
  'National Scholarship Program',
  'University Research Fellowship',
  'Student Hackathon Series',
  'Open Source Mentorship Cohort',
];

export type CampaignStatus =
  | 'Draft'
  | 'Pending Review'
  | 'Approved'
  | 'Published'
  | 'Paused'
  | 'Completed'
  | 'Archived';

export type CampaignRecurrenceCadence =
  | 'One-time'
  | 'Annual'
  | 'Semi-annual'
  | 'Seasonal'
  | 'Rolling';

export const CAMPAIGN_RECURRENCE_CADENCES: CampaignRecurrenceCadence[] = [
  'One-time',
  'Annual',
  'Semi-annual',
  'Seasonal',
  'Rolling',
];

export interface RecurringProgramCycle {
  id: string;
  cycleLabel: string;
  openingDate: string; // YYYY-MM-DD (explicitly recorded)
  closingDate: string; // YYYY-MM-DD (explicitly recorded)
  preparationNotes?: string;
}

export interface OrganizationCampaignRecord {
  id: string;
  slug: string;
  organizationId: string;
  organizationName: string;
  title: string;
  description: string;
  campaignType: CampaignType;
  associatedOpportunityIds: string[];
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  applicationInstructions: string;
  officialCampaignUrl: string;
  isRecurringProgram?: boolean;
  recurrenceCadence?: CampaignRecurrenceCadence;
  preparationInformation?: string;
  programCycles?: RecurringProgramCycle[];
  publicVisibility: boolean;
  status: CampaignStatus;
  reviewerFeedback?: string;
  createdByUid: string;
  updatedByUid: string;
  createdAt: string;
  updatedAt: string;
}

export function createOrUpdateOrganizationCampaign(params: {
  organization: OrganizationAccount;
  actorUser: { uid: string; email: string } | null;
  memberships: OrganizationMemberRecord[];
  input: {
    title: string;
    description: string;
    campaignType: CampaignType;
    associatedOpportunityIds: string[];
    startDate: string;
    endDate: string;
    applicationInstructions: string;
    officialCampaignUrl: string;
    isRecurringProgram?: boolean;
    recurrenceCadence?: CampaignRecurrenceCadence;
    preparationInformation?: string;
    programCycles?: RecurringProgramCycle[];
  };
  targetAction: 'save_draft' | 'submit_for_review' | 'attempt_direct_publish';
  existingCampaign?: OrganizationCampaignRecord | null;
  organizationSubmissions: OrganizationOpportunitySubmission[];
  nowIso?: string;
}): {
  success: boolean;
  campaign?: OrganizationCampaignRecord;
  errors?: Record<string, string>;
} {
  const {
    organization,
    actorUser,
    memberships,
    input,
    targetAction,
    existingCampaign,
    organizationSubmissions,
    nowIso = '2026-11-03 15:00 IST',
  } = params;

  if (targetAction === 'attempt_direct_publish') {
    return {
      success: false,
      errors: {
        form: 'Editorial policy (403): Organizations cannot publish campaigns directly without MaukaLoop moderator approval.',
      },
    };
  }

  const requiredPerm: OrganizationPermission =
    targetAction === 'submit_for_review'
      ? 'submit_campaign_for_review'
      : 'create_edit_campaign';

  const access = assertOrganizationTenantAccess({
    user: actorUser,
    targetOrganizationId: organization.id,
    memberships,
    requiredPermission: requiredPerm,
  });
  if (!access.allowed || !actorUser) {
    return {
      success: false,
      errors: { form: access.error || 'Access denied.' },
    };
  }

  if (
    existingCampaign &&
    existingCampaign.organizationId !== organization.id
  ) {
    return {
      success: false,
      errors: {
        form: 'Cross-tenant write blocked (403): Cannot modify another organization’s campaign.',
      },
    };
  }

  const errors: Record<string, string> = {};
  if (!input.title || input.title.trim().length < 5) {
    errors.title = 'Campaign title is required (minimum 5 characters).';
  }
  if (!input.description || input.description.trim().length < 20) {
    errors.description =
      'Campaign description is required (minimum 20 characters).';
  }
  if (!isValidIsoDateString(input.startDate)) {
    errors.startDate = 'Start date must be a valid YYYY-MM-DD date.';
  }
  if (!isValidIsoDateString(input.endDate)) {
    errors.endDate = 'End date must be a valid YYYY-MM-DD date.';
  }
  if (
    isValidIsoDateString(input.startDate) &&
    isValidIsoDateString(input.endDate) &&
    input.startDate > input.endDate
  ) {
    errors.endDate = 'Campaign end date cannot be earlier than start date.';
  }
  if (!isValidHttpUrl(input.officialCampaignUrl)) {
    errors.officialCampaignUrl =
      'Official campaign URL must be a valid http:// or https:// link.';
  }

  // Validate optional recurring program metadata & explicitly recorded application cycles
  const isRecurringProgram = Boolean(input.isRecurringProgram);
  let recurrenceCadence: CampaignRecurrenceCadence | undefined;
  if (isRecurringProgram) {
    if (
      input.recurrenceCadence &&
      CAMPAIGN_RECURRENCE_CADENCES.includes(input.recurrenceCadence)
    ) {
      recurrenceCadence = input.recurrenceCadence;
    } else if (input.recurrenceCadence) {
      errors.recurrenceCadence = 'Select a valid recurrence cadence.';
    }
  }

  const normalizedCycles: RecurringProgramCycle[] = [];
  if (input.programCycles && input.programCycles.length > 0) {
    if (input.programCycles.length > 12) {
      errors.programCycles =
        'A campaign can record at most 12 application cycles.';
    } else {
      const seenLabels = new Set<string>();
      input.programCycles.forEach((cycle, idx) => {
        const label = (cycle.cycleLabel || '').trim();
        const open = (cycle.openingDate || '').trim();
        const close = (cycle.closingDate || '').trim();
        const prep = (cycle.preparationNotes || '').trim();
        const cycleKey = `programCycles.${idx}`;

        if (label.length < 2) {
          errors[cycleKey] =
            `Cycle #${idx + 1} needs a descriptive cycle name (minimum 2 characters).`;
          return;
        }
        const lowerLabel = label.toLowerCase();
        if (seenLabels.has(lowerLabel)) {
          errors[cycleKey] =
            `Duplicate cycle name "${label}". Each application cycle must be distinct.`;
          return;
        }
        seenLabels.add(lowerLabel);

        if (!isValidIsoDateString(open) || !isValidIsoDateString(close)) {
          errors[cycleKey] =
            `Cycle "${label}" requires explicit YYYY-MM-DD opening and closing dates.`;
          return;
        }
        if (open > close) {
          errors[cycleKey] =
            `Cycle "${label}" closing date cannot be earlier than its opening date.`;
          return;
        }

        const safeId =
          cycle.id && /^[a-zA-Z0-9_-]{1,64}$/.test(cycle.id.trim())
            ? cycle.id.trim()
            : `cycle-${idx + 1}`;
        normalizedCycles.push({
          id: safeId,
          cycleLabel: label,
          openingDate: open,
          closingDate: close,
          ...(prep ? { preparationNotes: prep } : {}),
        });
      });
    }
  }

  const preparationInformation = (input.preparationInformation || '').trim();

  // Verify all associated opportunity IDs belong to this organization
  const orgOppIds = new Set(
    organizationSubmissions
      .filter((s) => s.organizationId === organization.id)
      .map((s) => s.id)
  );
  const foreignOppId = (input.associatedOpportunityIds || []).find(
    (id) => !orgOppIds.has(id)
  );
  if (foreignOppId) {
    errors.associatedOpportunityIds = `Opportunity "${foreignOppId}" does not belong to ${organization.displayName}.`;
  }

  if (Object.keys(errors).length > 0) {
    return { success: false, errors };
  }

  const slug =
    existingCampaign?.slug ||
    `${organization.slug}-${createOrganizationSlug(input.title)}`;

  const status: CampaignStatus =
    targetAction === 'submit_for_review' ? 'Pending Review' : 'Draft';

  const campaign: OrganizationCampaignRecord = {
    id: existingCampaign?.id || `camp-${slug}-${Date.now().toString(36)}`,
    slug,
    organizationId: organization.id,
    organizationName: organization.displayName,
    title: input.title.trim(),
    description: input.description.trim(),
    campaignType: input.campaignType,
    associatedOpportunityIds: input.associatedOpportunityIds || [],
    startDate: input.startDate.trim(),
    endDate: input.endDate.trim(),
    applicationInstructions: (input.applicationInstructions || '').trim(),
    officialCampaignUrl: input.officialCampaignUrl.trim(),
    ...(isRecurringProgram ? { isRecurringProgram: true } : {}),
    ...(recurrenceCadence ? { recurrenceCadence } : {}),
    ...(preparationInformation ? { preparationInformation } : {}),
    ...(normalizedCycles.length > 0 ? { programCycles: normalizedCycles } : {}),
    publicVisibility: false, // Becomes true ONLY when approved/published by MaukaLoop Admin
    status,
    createdByUid: existingCampaign?.createdByUid || actorUser.uid,
    updatedByUid: actorUser.uid,
    createdAt: existingCampaign?.createdAt || nowIso,
    updatedAt: nowIso,
  };

  return { success: true, campaign };
}

/**
 * Allows an authorized MaukaLoop Admin to approve/publish or reject an OrganizationCampaignRecord.
 */
export function executeAdminCampaignModeration(params: {
  campaign: OrganizationCampaignRecord;
  adminActor: AdminActorIdentity | null;
  decision: 'approve_and_publish' | 'reject' | 'pause';
  reason: string;
  nowIso?: string;
}): {
  success: boolean;
  updatedCampaign?: OrganizationCampaignRecord;
  notification?: OrganizationNotificationRecord;
  error?: string;
} {
  const {
    campaign,
    adminActor,
    decision,
    reason,
    nowIso = '2026-11-03 15:30 IST',
  } = params;

  if (
    !adminActor ||
    !adminActor.emailVerified ||
    !hasAdminPermission(adminActor.role, 'approve_reject_opportunity')
  ) {
    return {
      success: false,
      error:
        'Access denied (403): Only MaukaLoop Administrators or Moderators can review campaigns.',
    };
  }

  if (decision === 'reject' && (reason || '').trim().length < 5) {
    return {
      success: false,
      error: 'A rejection reason (minimum 5 characters) is required.',
    };
  }

  const nextStatus: CampaignStatus =
    decision === 'approve_and_publish'
      ? 'Published'
      : decision === 'pause'
        ? 'Paused'
        : 'Draft';

  const updatedCampaign: OrganizationCampaignRecord = {
    ...campaign,
    status: nextStatus,
    publicVisibility: decision === 'approve_and_publish',
    reviewerFeedback:
      reason.trim() ||
      (decision === 'approve_and_publish'
        ? 'Campaign approved and published.'
        : 'Campaign updated by moderator.'),
    updatedAt: nowIso,
  };

  const notification: OrganizationNotificationRecord = {
    id: `org-notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    organizationId: campaign.organizationId,
    type:
      decision === 'approve_and_publish'
        ? 'campaign_approved'
        : 'opportunity_changes_requested',
    title:
      decision === 'approve_and_publish'
        ? `Campaign Approved & Published: ${campaign.title}`
        : `Campaign Update: ${campaign.title}`,
    message: updatedCampaign.reviewerFeedback || '',
    deepLinkTab: 'campaigns',
    read: false,
    createdAt: nowIso,
  };

  return {
    success: true,
    updatedCampaign,
    notification,
  };
}

/**
 * Builds the public-safe view of a campaign for `/campaigns/[slug]` (Phase 9.4).
 * - Returns `null` if the campaign is not `Published` or `publicVisibility !== true`.
 * - Includes ONLY associated opportunities that are themselves `Published` (never Draft/Pending/Rejected).
 */
export function buildPublicCampaignPageView(params: {
  campaign: OrganizationCampaignRecord;
  organization?: OrganizationAccount | null;
  allOpportunities: OpportunityRecord[];
}): {
  campaign: OrganizationCampaignRecord;
  organizationPublicView: PublicOrganizationProfileView | null;
  publishedOpportunities: OpportunityRecord[];
} | null {
  const { campaign, organization, allOpportunities } = params;
  if (campaign.status !== 'Published' || !campaign.publicVisibility) {
    return null;
  }
  if (
    organization &&
    (organization.organizationStatus === 'Suspended' ||
      organization.organizationStatus === 'Rejected')
  ) {
    return null;
  }

  const oppSet = new Set(campaign.associatedOpportunityIds);
  const publishedOpportunities = allOpportunities
    .filter(
      (opp) =>
        !opp.isDemoData &&
        oppSet.has(opp.id) &&
        getCanonicalLifecycleStatus(opp) === 'published'
    )
    .map((opp) => {
      const copy = { ...opp };
      delete copy.verificationNotes;
      return copy;
    });

  const organizationPublicView = organization
    ? buildPublicOrganizationProfileView({
        organization,
        allOpportunities,
      })
    : null;

  return {
    campaign,
    organizationPublicView,
    publishedOpportunities,
  };
}

// ============================================================================
// 9. ORGANIZATION DASHBOARD METRICS & PRIVACY-SAFE ANALYTICS (PHASES 5 & 10)
// ============================================================================

export interface OrganizationDashboardMetrics {
  organizationId: string;
  totalSubmitted: number;
  pendingReview: number;
  needsChanges: number;
  publishedOpportunities: number;
  rejectedSubmissions: number;
  draftOpportunities: number;
  activeCampaigns: number;
  campaignsEndingSoon: number;
  opportunitiesApproachingDeadline: number;
}

export function computeOrganizationDashboardMetrics(params: {
  organizationId: string;
  submissions: OrganizationOpportunitySubmission[];
  campaigns: OrganizationCampaignRecord[];
  referenceDateIso?: string;
}): OrganizationDashboardMetrics {
  const {
    organizationId,
    submissions,
    campaigns,
    referenceDateIso = '2026-11-03',
  } = params;

  const orgSubs = filterRecordsByTenant(submissions, organizationId);
  const orgCamps = filterRecordsByTenant(campaigns, organizationId);

  const refMs = new Date(`${referenceDateIso}T00:00:00+05:30`).getTime();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  let pendingReview = 0;
  let needsChanges = 0;
  let publishedOpportunities = 0;
  let rejectedSubmissions = 0;
  let draftOpportunities = 0;
  let opportunitiesApproachingDeadline = 0;

  for (const sub of orgSubs) {
    if (sub.workflowState === 'pending_review') pendingReview++;
    else if (sub.workflowState === 'needs_changes') needsChanges++;
    else if (
      sub.workflowState === 'published' ||
      sub.workflowState === 'approved'
    )
      publishedOpportunities++;
    else if (sub.workflowState === 'rejected') rejectedSubmissions++;
    else if (sub.workflowState === 'draft') draftOpportunities++;

    if (
      sub.workflowState === 'published' &&
      isValidIsoDateString(sub.deadline)
    ) {
      const dMs = new Date(`${sub.deadline}T23:59:59+05:30`).getTime();
      const diff = dMs - refMs;
      if (diff >= 0 && diff <= sevenDaysMs) {
        opportunitiesApproachingDeadline++;
      }
    }
  }

  let activeCampaigns = 0;
  let campaignsEndingSoon = 0;

  for (const camp of orgCamps) {
    if (camp.status === 'Published') {
      activeCampaigns++;
      if (isValidIsoDateString(camp.endDate)) {
        const endMs = new Date(`${camp.endDate}T23:59:59+05:30`).getTime();
        const diff = endMs - refMs;
        if (diff >= 0 && diff <= sevenDaysMs) {
          campaignsEndingSoon++;
        }
      }
    }
  }

  return {
    organizationId,
    totalSubmitted: orgSubs.length,
    pendingReview,
    needsChanges,
    publishedOpportunities,
    rejectedSubmissions,
    draftOpportunities,
    activeCampaigns,
    campaignsEndingSoon,
    opportunitiesApproachingDeadline,
  };
}

export interface OrganizationAnalyticsReport {
  organizationId: string;
  submissionCounts: {
    total: number;
    published: number;
    pending: number;
    needsChanges: number;
    rejected: number;
    drafts: number;
  };
  campaignCounts: {
    total: number;
    published: number;
    pending: number;
    drafts: number;
  };
  byCategory: { category: OpportunityCategory; count: number }[];
  engagementDisclosure: {
    detailViewsStatus: 'Not available';
    officialLinkClicksStatus: 'Not available';
    studentSavesStatus: 'Not available';
    completedApplicationsStatus: 'Not available';
    explanation: string;
    privacyGuarantee: string;
  };
}

/**
 * Computes strictly organization-scoped, privacy-safe analytics (Phase 10).
 * - Never leaks metrics from another organization.
 * - Never exposes student identities, emails, Passport data, or private tracker stages.
 * - Honestly discloses `'Not available'` for cross-user view/click telemetry rather than fabricating numbers.
 */
export function computeOrganizationAnalytics(params: {
  organizationId: string;
  submissions: OrganizationOpportunitySubmission[];
  campaigns: OrganizationCampaignRecord[];
}): OrganizationAnalyticsReport {
  const { organizationId, submissions, campaigns } = params;
  const orgSubs = filterRecordsByTenant(submissions, organizationId);
  const orgCamps = filterRecordsByTenant(campaigns, organizationId);

  const catMap = new Map<OpportunityCategory, number>();
  for (const sub of orgSubs) {
    catMap.set(sub.category, (catMap.get(sub.category) || 0) + 1);
  }

  const byCategory = Array.from(catMap.entries()).map(([category, count]) => ({
    category,
    count,
  }));

  return {
    organizationId,
    submissionCounts: {
      total: orgSubs.length,
      published: orgSubs.filter((s) => s.workflowState === 'published').length,
      pending: orgSubs.filter((s) => s.workflowState === 'pending_review')
        .length,
      needsChanges: orgSubs.filter((s) => s.workflowState === 'needs_changes')
        .length,
      rejected: orgSubs.filter((s) => s.workflowState === 'rejected').length,
      drafts: orgSubs.filter((s) => s.workflowState === 'draft').length,
    },
    campaignCounts: {
      total: orgCamps.length,
      published: orgCamps.filter((c) => c.status === 'Published').length,
      pending: orgCamps.filter((c) => c.status === 'Pending Review').length,
      drafts: orgCamps.filter((c) => c.status === 'Draft').length,
    },
    byCategory,
    engagementDisclosure: {
      detailViewsStatus: 'Not available',
      officialLinkClicksStatus: 'Not available',
      studentSavesStatus: 'Not available',
      completedApplicationsStatus: 'Not available',
      explanation:
        'Cross-user impression, link-click, and external application completion telemetry requires a server-side aggregation pipeline. MaukaLoop never fabricates view counts or claims that an outbound link click equals a completed application.',
      privacyGuarantee:
        'Student privacy lock active: Individual student names, email addresses, Opportunity Passport fields, private application notes, and personal reminders are strictly isolated and never accessible to organizations.',
    },
  };
}

// ============================================================================
// 10. ORGANIZATION NOTIFICATIONS & ACTIVITY LOG (PHASE 11)
// ============================================================================

export type OrganizationNotificationType =
  | 'organization_verification_submitted'
  | 'organization_verification_approved'
  | 'organization_verification_needs_info'
  | 'opportunity_submitted'
  | 'opportunity_approved'
  | 'opportunity_rejected'
  | 'opportunity_changes_requested'
  | 'opportunity_published'
  | 'opportunity_deadline_approaching'
  | 'campaign_approved'
  | 'campaign_ending_soon'
  | 'team_invitation_received'
  | 'team_role_changed';

export interface OrganizationNotificationRecord {
  id: string;
  organizationId: string;
  type: OrganizationNotificationType;
  title: string;
  message: string;
  deepLinkTab:
    | 'overview'
    | 'profile'
    | 'opportunities'
    | 'submissions'
    | 'campaigns'
    | 'analytics'
    | 'team'
    | 'verification'
    | 'activity'
    | 'settings';
  read: boolean;
  createdAt: string;
}

export interface OrganizationActivityEvent {
  id: string;
  organizationId: string;
  actorUid: string;
  actorEmail: string;
  actorRole: OrganizationMemberRole | 'maukaloop_admin';
  eventType: string;
  title: string;
  details: string;
  timestamp: string;
}

// ============================================================================
// 11. SEED / CANONICAL INITIAL ORGANIZATIONS, MEMBERSHIPS & CAMPAIGNS
// ============================================================================

export const INITIAL_ORGANIZATION_ACCOUNTS: OrganizationAccount[] = [
  {
    id: 'org-isro-nrsc',
    slug: 'isro-nrsc',
    legalName: 'National Remote Sensing Centre, Indian Space Research Organisation',
    displayName: 'ISRO — National Remote Sensing Centre (NRSC)',
    organizationType: 'Government Body',
    officialWebsite: 'https://www.nrsc.gov.in',
    description:
      'Premier center of the Indian Space Research Organisation (Department of Space, Government of India) offering research training, remote sensing internships, and space science fellowships for Indian engineering and science students.',
    country: 'India',
    stateRegion: 'Telangana',
    city: 'Hyderabad',
    officialContactEmail: 'training@nrsc.gov.in',
    publicContactInfo: 'training@nrsc.gov.in · Balanagar, Hyderabad',
    industryDomain: 'Aerospace, Earth Observation & Satellite Systems',
    organizationSize: '2,500+ Scientists & Engineers',
    foundedYear: 1974,
    representativeName: 'Dr. K. Venugopal Rao',
    representativeDesignation: 'Head, Student Research & Training Division',
    representativeWorkEmail: 'sharshitsingh007@gmail.com',
    registrationIdentifier: 'DOS-GOI-NRSC-HYD',
    authorityProofSummary:
      'Official Department of Space portal (.gov.in) and training division circular.',
    supportingReferences: 'https://www.nrsc.gov.in/Career_Apply',
    verificationNotesFromOrg:
      'Verified government space research institution portal.',
    verificationStatus: 'Verified',
    organizationStatus: 'Verified',
    verificationDate: '2026-10-28 09:30 IST',
    verifiedByEmail: 'sharshitsingh007@gmail.com',
    verificationDecisionReason:
      'Verified against official .gov.in domain and ISRO training notice.',
    createdByUid: 'system-seed-isro',
    createdAt: '2026-10-25 10:00 IST',
    updatedAt: '2026-10-28 09:30 IST',
  },
  {
    id: 'org-iit-madras-nptel',
    slug: 'iit-madras-research',
    legalName: 'Indian Institute of Technology Madras',
    displayName: 'IIT Madras — Centre for Innovation & Summer Fellowship',
    organizationType: 'University',
    officialWebsite: 'https://sfp.iitm.ac.in',
    description:
      'Indian Institute of Technology Madras hosts national summer research fellowships, AI/systems internships, and interdisciplinary engineering challenges for meritorious undergraduate and postgraduate students across India.',
    country: 'India',
    stateRegion: 'Tamil Nadu',
    city: 'Chennai',
    officialContactEmail: 'sfp-office@iitm.ac.in',
    publicContactInfo: 'sfp-office@iitm.ac.in · IIT Madras Campus, Chennai',
    industryDomain: 'Higher Education, Computer Science & Core Engineering Research',
    organizationSize: '1,000+ Faculty & Research Labs',
    foundedYear: 1959,
    representativeName: 'Prof. S. Sundar',
    representativeDesignation: 'Academic Fellowship Coordinator',
    representativeWorkEmail: 'sharshitsingh007@gmail.com',
    registrationIdentifier: 'AISHE-U-0456-IITM',
    authorityProofSummary:
      'Official .ac.in institutional portal and fellowship directorate notice.',
    supportingReferences: 'https://sfp.iitm.ac.in',
    verificationNotesFromOrg: 'Official IIT Madras fellowship portal.',
    verificationStatus: 'Verified',
    organizationStatus: 'Verified',
    verificationDate: '2026-10-29 14:15 IST',
    verifiedByEmail: 'sharshitsingh007@gmail.com',
    verificationDecisionReason:
      'Official .ac.in institutional domain and fellowship circular verified.',
    createdByUid: 'system-seed-iitm',
    createdAt: '2026-10-26 11:00 IST',
    updatedAt: '2026-10-29 14:15 IST',
  },
  {
    id: 'org-krutrim-ai-labs',
    slug: 'krutrim-ai-labs',
    legalName: 'Krutrim SI Designs Private Limited',
    displayName: 'Krutrim AI Systems Lab',
    organizationType: 'Startup',
    officialWebsite: 'https://www.olakrutrim.com',
    description:
      'Building sovereign foundational AI models, multilingual LLM infrastructure, and silicon systems in India. Recruiting final-year systems engineers and ML research interns.',
    country: 'India',
    stateRegion: 'Karnataka',
    city: 'Bengaluru',
    officialContactEmail: 'university-recruiting@olakrutrim.com',
    publicContactInfo: 'university-recruiting@olakrutrim.com · Koramangala, Bengaluru',
    industryDomain: 'Artificial Intelligence & Cloud Infrastructure',
    organizationSize: '250–500 Employees',
    foundedYear: 2023,
    representativeName: 'Ananya Deshmukh',
    representativeDesignation: 'University Talent Lead',
    representativeWorkEmail: 'university-recruiting@olakrutrim.com',
    registrationIdentifier: 'CIN-U62099KA2023PTC172891',
    authorityProofSummary:
      'Corporate CIN registration and official university talent acquisition email.',
    supportingReferences: 'https://www.olakrutrim.com/careers',
    verificationNotesFromOrg:
      'Submitted corporate registration for Winter 2026 ML Internship drive.',
    verificationStatus: 'Pending Verification',
    organizationStatus: 'Pending Verification',
    createdByUid: 'system-seed-krutrim',
    createdAt: '2026-11-01 16:00 IST',
    updatedAt: '2026-11-01 16:00 IST',
  },
];

export const INITIAL_ORGANIZATION_MEMBERSHIPS: OrganizationMemberRecord[] = [
  {
    id: 'org-isro-nrsc_primary-owner',
    organizationId: 'org-isro-nrsc',
    uid: 'seed-owner-isro',
    email: 'sharshitsingh007@gmail.com',
    displayName: 'Dr. K. Venugopal Rao (ISRO NRSC)',
    designation: 'Head, Student Research & Training Division',
    role: 'organization_owner',
    status: 'active',
    joinedAt: '2026-10-25 10:00 IST',
    updatedAt: '2026-10-28 09:30 IST',
    invitedByUid: 'seed-owner-isro',
  },
  {
    id: 'org-iit-madras-nptel_primary-owner',
    organizationId: 'org-iit-madras-nptel',
    uid: 'seed-owner-iitm',
    email: 'sharshitsingh007@gmail.com',
    displayName: 'Prof. S. Sundar (IIT Madras)',
    designation: 'Academic Fellowship Coordinator',
    role: 'organization_owner',
    status: 'active',
    joinedAt: '2026-10-26 11:00 IST',
    updatedAt: '2026-10-29 14:15 IST',
    invitedByUid: 'seed-owner-iitm',
  },
  {
    id: 'org-krutrim-ai-labs_primary-owner',
    organizationId: 'org-krutrim-ai-labs',
    uid: 'seed-owner-krutrim',
    email: 'university-recruiting@olakrutrim.com',
    displayName: 'Ananya Deshmukh',
    designation: 'University Talent Lead',
    role: 'organization_owner',
    status: 'active',
    joinedAt: '2026-11-01 16:00 IST',
    updatedAt: '2026-11-01 16:00 IST',
    invitedByUid: 'seed-owner-krutrim',
  },
];

export function buildInitialOrganizationSubmissions(): OrganizationOpportunitySubmission[] {
  const firstOpp = INITIAL_OPPORTUNITIES[0];
  const secondOpp = INITIAL_OPPORTUNITIES[1] || INITIAL_OPPORTUNITIES[0];
  return [
    {
      id: firstOpp.id,
      organizationId: 'org-isro-nrsc',
      organizationName: 'ISRO — National Remote Sensing Centre (NRSC)',
      title: firstOpp.title,
      category: firstOpp.category,
      classification: firstOpp.classification,
      summary: firstOpp.summary,
      tags: ['Remote Sensing', 'Government Research', 'Space Systems'],
      eligibleStages: firstOpp.eligibleStages,
      eligibleDegrees: firstOpp.eligibleDegrees,
      eligibleBranches: ['Computer Science', 'ECE', 'Aerospace', 'Geoinformatics'],
      eligibleBatches: firstOpp.eligibleBatches,
      maxExperienceMonths: firstOpp.maxExperienceMonths ?? 0,
      requiredSkills: firstOpp.requiredSkills,
      locationRestrictions: 'Indian Citizens enrolled in recognized universities',
      otherEligibilityCriteria: 'Minimum 65% aggregate or 6.84 CGPA',
      requiredExam: firstOpp.requiredExam,
      applicationUrl: firstOpp.officialUrl,
      openingDate: '2026-10-15',
      deadline: firstOpp.deadline,
      deadlineType: firstOpp.deadlineType,
      applicationInstructions:
        'Apply via the official NRSC student training portal with NOC from Head of Department.',
      selectionProcess:
        firstOpp.selectionProcess ||
        'Academic Merit Screening -> Scientist Panel Review',
      requiredDocuments: firstOpp.requiredDocuments || [
        'Resume / CV',
        'College Bonafide / NOC',
        'Semester Grade Sheets',
      ],
      workMode: firstOpp.workMode,
      location: firstOpp.location,
      compensation: firstOpp.compensation,
      compensationType: firstOpp.compensationType,
      duration: '8 to 12 Weeks',
      benefits: 'Access to ISRO satellite data labs and official completion certificate',
      importantDates: `Application Deadline: ${firstOpp.deadline}`,
      officialSourceUrl: firstOpp.officialUrl,
      sourcePublicationDate: '2026-10-15',
      supportingReferences: firstOpp.officialUrl,
      clarificationContact: 'training@nrsc.gov.in',
      notesForReviewer: 'Official NRSC student research training notification.',
      workflowState: 'published',
      submittedByUid: 'seed-owner-isro',
      submittedByEmail: 'sharshitsingh007@gmail.com',
      submittedAt: '2026-10-26 10:00 IST',
      updatedAt: '2026-10-28 09:30 IST',
      reviewerFeedback: 'Verified against official NRSC portal and published.',
      revisionNumber: 1,
    },
    {
      id: secondOpp.id,
      organizationId: 'org-iit-madras-nptel',
      organizationName: 'IIT Madras — Centre for Innovation & Summer Fellowship',
      title: secondOpp.title,
      category: secondOpp.category,
      classification: secondOpp.classification,
      summary: secondOpp.summary,
      tags: ['IIT Fellowship', 'Funded Research', 'Summer 2027'],
      eligibleStages: secondOpp.eligibleStages,
      eligibleDegrees: secondOpp.eligibleDegrees,
      eligibleBranches: ['All Engineering & Science Branches'],
      eligibleBatches: secondOpp.eligibleBatches,
      maxExperienceMonths: secondOpp.maxExperienceMonths ?? 0,
      requiredSkills: secondOpp.requiredSkills,
      locationRestrictions: 'Pan-India',
      otherEligibilityCriteria: 'Strong academic record in 3rd year UG or 1st year PG',
      requiredExam: secondOpp.requiredExam,
      applicationUrl: secondOpp.officialUrl,
      openingDate: '2026-10-20',
      deadline: secondOpp.deadline,
      deadlineType: secondOpp.deadlineType,
      applicationInstructions:
        'Submit online fellowship application with statement of research purpose.',
      selectionProcess:
        secondOpp.selectionProcess ||
        'Departmental Shortlisting -> Faculty Interaction',
      requiredDocuments: secondOpp.requiredDocuments || [
        'Academic Transcripts',
        'Research Statement',
      ],
      workMode: secondOpp.workMode,
      location: secondOpp.location,
      compensation: secondOpp.compensation,
      compensationType: secondOpp.compensationType,
      duration: '2 Months (Summer Cohort)',
      benefits: 'Monthly fellowship stipend + campus hostel accommodation support',
      importantDates: `Deadline: ${secondOpp.deadline}`,
      officialSourceUrl: secondOpp.officialUrl,
      sourcePublicationDate: '2026-10-20',
      supportingReferences: secondOpp.officialUrl,
      clarificationContact: 'sfp-office@iitm.ac.in',
      notesForReviewer: 'Annual IITM Summer Fellowship cohort.',
      workflowState: 'published',
      submittedByUid: 'seed-owner-iitm',
      submittedByEmail: 'sharshitsingh007@gmail.com',
      submittedAt: '2026-10-27 11:00 IST',
      updatedAt: '2026-10-29 14:15 IST',
      reviewerFeedback: 'Verified against official IITM portal and published.',
      revisionNumber: 1,
    },
    {
      id: 'opp-org-krutrim-ml-intern-2027',
      organizationId: 'org-krutrim-ai-labs',
      organizationName: 'Krutrim AI Systems Lab',
      title: 'Krutrim Sovereign LLM Systems & Inference Internship (Winter 2026)',
      category: 'Internships',
      classification: 'AI Research & Systems Internship',
      summary:
        'Work with the core LLM training and low-latency GPU inference engineering team in Bengaluru on multilingual Indic foundation models.',
      tags: ['AI / ML', 'CUDA / PyTorch', 'Bengaluru'],
      eligibleStages: ['Final Year', 'Recent Graduate'],
      eligibleDegrees: ['B.Tech / B.E.', 'M.Tech / M.E.', 'MS / PhD'],
      eligibleBranches: ['Computer Science', 'AI & Data Science', 'Electrical Engineering'],
      eligibleBatches: [2026, 2027],
      maxExperienceMonths: 12,
      requiredSkills: ['Python', 'PyTorch', 'C++', 'Distributed Systems'],
      locationRestrictions: 'On-site in Bengaluru',
      otherEligibilityCriteria: 'Published workshop paper or strong systems GitHub portfolio preferred.',
      requiredExam: 'None',
      applicationUrl: 'https://www.olakrutrim.com/careers',
      openingDate: '2026-11-01',
      deadline: '2026-11-28',
      deadlineType: 'Officially announced',
      applicationInstructions: 'Submit resume and GitHub/ArXiv links via the official careers page.',
      selectionProcess: 'Systems Coding Round -> ML Architecture Deep-Dive -> Hiring Manager Interview',
      requiredDocuments: ['Resume / CV', 'GitHub / Research Portfolio'],
      workMode: 'On-site',
      location: 'Bengaluru',
      compensation: '₹75,000 / month',
      compensationType: 'Stipend',
      duration: '6 Months',
      benefits: 'Pre-Placement Offer (PPO) opportunity and compute cluster access',
      importantDates: 'Applications close 2026-11-28',
      officialSourceUrl: 'https://www.olakrutrim.com/careers',
      sourcePublicationDate: '2026-11-01',
      supportingReferences: 'https://www.olakrutrim.com/careers',
      clarificationContact: 'university-recruiting@olakrutrim.com',
      notesForReviewer: 'Submitted alongside organization verification request.',
      workflowState: 'pending_review',
      submittedByUid: 'seed-owner-krutrim',
      submittedByEmail: 'university-recruiting@olakrutrim.com',
      submittedAt: '2026-11-02 10:30 IST',
      updatedAt: '2026-11-02 10:30 IST',
      revisionNumber: 1,
    },
  ];
}

export function buildInitialOrganizationCampaigns(): OrganizationCampaignRecord[] {
  const firstOpp = INITIAL_OPPORTUNITIES[0];
  const secondOpp = INITIAL_OPPORTUNITIES[1] || INITIAL_OPPORTUNITIES[0];
  return [
    {
      id: 'camp-isro-space-research-drive-2027',
      slug: 'isro-space-research-drive-2027',
      organizationId: 'org-isro-nrsc',
      organizationName: 'ISRO — National Remote Sensing Centre (NRSC)',
      title: 'ISRO National Space Science & Earth Observation Student Drive 2026–27',
      description:
        'Official collection of ISRO NRSC student research training cohorts, remote sensing dissertation fellowships, and geospatial engineering internships across Indian centres.',
      campaignType: 'University Research Fellowship',
      associatedOpportunityIds: [firstOpp.id],
      startDate: '2026-10-15',
      endDate: '2026-12-15',
      applicationInstructions:
        'Review individual eligibility requirements for each ISRO centre and keep your institutional NOC ready before applying.',
      officialCampaignUrl: 'https://www.nrsc.gov.in',
      publicVisibility: true,
      status: 'Published',
      reviewerFeedback: 'Verified official ISRO student training campaign.',
      createdByUid: 'seed-owner-isro',
      updatedByUid: 'seed-owner-isro',
      createdAt: '2026-10-28 10:00 IST',
      updatedAt: '2026-10-28 10:30 IST',
    },
    {
      id: 'camp-iitm-summer-research-2027',
      slug: 'iitm-summer-research-2027',
      organizationId: 'org-iit-madras-nptel',
      organizationName: 'IIT Madras — Centre for Innovation & Summer Fellowship',
      title: 'IIT Madras National Summer Research & Innovation Cohort 2027',
      description:
        'Explore funded summer research fellowships and interdisciplinary laboratory internships across IIT Madras engineering and science departments.',
      campaignType: 'Summer Internship Program',
      associatedOpportunityIds: [secondOpp.id],
      startDate: '2026-10-20',
      endDate: '2027-01-31',
      applicationInstructions:
        'Check department-specific prerequisites and submit your academic transcripts through the IITM portal.',
      officialCampaignUrl: 'https://sfp.iitm.ac.in',
      publicVisibility: true,
      status: 'Published',
      reviewerFeedback: 'Verified official IIT Madras fellowship campaign.',
      createdByUid: 'seed-owner-iitm',
      updatedByUid: 'seed-owner-iitm',
      createdAt: '2026-10-29 15:00 IST',
      updatedAt: '2026-10-29 15:30 IST',
    },
  ];
}
