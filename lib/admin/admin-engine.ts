/**
 * MaukaLoop — Admin Dashboard, CMS, Moderation, Source Governance, RBAC & Audit Engine (Prompt 16)
 *
 * Security-first, deterministic domain engine for internal platform administration:
 * 1. Role-Based Access Control (RBAC): Super Admin, Admin, Moderator, Viewer / Analyst, and None.
 * 2. Controlled 7-State Opportunity Lifecycle & CMS Validation (Draft, Pending Review, Approved,
 *    Published, Rejected, Archived, Expired) with backward-compatible mapping to OpportunityRecord.
 * 3. Structured 10-Point Moderation Checklist, Reviewer Actions, Self-Approval Prevention,
 *    Flag Resolution, and Public View Sanitization (stripping private reviewer notes).
 * 4. Source Directory, Reliability States, Freshness Evaluation, and SSRF-Safe URL Validation.
 * 5. Taxonomy Management (Categories, Organization Directory with duplicate prevention, Tags).
 * 6. Honest Platform Analytics (Opportunities, Moderation, Engagement, Date Filtering in IST).
 * 7. Immutable Administrative Audit Trail & Role Management Validation.
 */

import {
  AcademicStage,
  DeadlineType,
  OPPORTUNITY_CATEGORIES,
  OpportunityCategory,
  OpportunityRecord,
  ReportReason,
  SourceCategory,
  TrackedApplication,
  WorkMode,
} from '@/lib/opportunities-data';
import { INITIAL_REGISTERED_SOURCES } from '@/lib/ingestion/ingestion-data';
import { RegisteredSource } from '@/lib/ingestion/ingestion-types';
import {
  isActionablePublicRecord,
  isLivePublicRecord,
  publicCatalogueRecord,
} from '@/lib/catalogue/records';

// ============================================================================
// 1. ROLE-BASED ACCESS CONTROL (RBAC) & AUTHORIZATION (PHASE 2)
// ============================================================================

export type AdminRole =
  | 'super_admin'
  | 'admin'
  | 'moderator'
  | 'viewer'
  | 'none';

export type AdminPermission =
  | 'view_admin_dashboard'
  | 'view_opportunities_cms'
  | 'create_opportunity'
  | 'edit_opportunity'
  | 'submit_opportunity_for_review'
  | 'approve_reject_opportunity'
  | 'publish_opportunity'
  | 'archive_expire_opportunity'
  | 'delete_opportunity'
  | 'manage_moderation_flags'
  | 'manage_sources'
  | 'verify_source_url'
  | 'manage_taxonomy'
  | 'view_analytics'
  | 'view_users_and_roles'
  | 'manage_admin_roles'
  | 'manage_admin_settings'
  | 'view_audit_log'
  | 'view_support_tickets'
  | 'manage_support_tickets';

export const PRIMARY_SUPER_ADMIN_EMAIL = 'sharshitsingh007@gmail.com';

export const ADMIN_ROLE_LABELS: Record<AdminRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  moderator: 'Moderator',
  viewer: 'Viewer / Analyst',
  none: 'Unauthorized (No Admin Role)',
};

export const ADMIN_ROLE_DESCRIPTIONS: Record<AdminRole, string> = {
  super_admin:
    'Full administrative access including role assignment, platform security settings, CMS publication, moderation, source governance, and audit logs.',
  admin:
    'Manage opportunities (create, edit, approve, publish, archive, expire, delete), manage sources, moderate submissions, manage taxonomy, and view analytics.',
  moderator:
    'Review submissions in the Moderation Queue, complete verification checklists, approve or reject content, request changes, and resolve student flags.',
  viewer:
    'Read-only access to the Admin Overview, Opportunity Catalog, Sources, Moderation Queue, Analytics, and Audit Log.',
  none: 'Standard student or guest session with zero administrative permissions.',
};

export const ROLE_PERMISSIONS_MAP: Record<AdminRole, AdminPermission[]> = {
  super_admin: [
    'view_admin_dashboard',
    'view_opportunities_cms',
    'create_opportunity',
    'edit_opportunity',
    'submit_opportunity_for_review',
    'approve_reject_opportunity',
    'publish_opportunity',
    'archive_expire_opportunity',
    'delete_opportunity',
    'manage_moderation_flags',
    'manage_sources',
    'verify_source_url',
    'manage_taxonomy',
    'view_analytics',
    'view_users_and_roles',
    'manage_admin_roles',
    'manage_admin_settings',
    'view_audit_log',
    'view_support_tickets',
    'manage_support_tickets',
  ],
  admin: [
    'view_admin_dashboard',
    'view_opportunities_cms',
    'create_opportunity',
    'edit_opportunity',
    'submit_opportunity_for_review',
    'approve_reject_opportunity',
    'publish_opportunity',
    'archive_expire_opportunity',
    'delete_opportunity',
    'manage_moderation_flags',
    'manage_sources',
    'verify_source_url',
    'manage_taxonomy',
    'view_analytics',
    'view_users_and_roles',
    'view_audit_log',
    'view_support_tickets',
    'manage_support_tickets',
  ],
  moderator: [
    'view_admin_dashboard',
    'view_opportunities_cms',
    'create_opportunity',
    'edit_opportunity',
    'submit_opportunity_for_review',
    'approve_reject_opportunity',
    'manage_moderation_flags',
    'verify_source_url',
    'view_analytics',
    'view_audit_log',
    'view_support_tickets',
    'manage_support_tickets',
  ],
  viewer: [
    'view_admin_dashboard',
    'view_opportunities_cms',
    'view_analytics',
    'view_audit_log',
    'view_support_tickets',
  ],
  none: [],
};

export interface AdminRoleRecord {
  uid: string;
  email: string;
  displayName: string;
  role: Exclude<AdminRole, 'none'>;
  assignedByUid: string;
  assignedByEmail: string;
  assignedAt: string;
  updatedAt: string;
  status: 'active' | 'revoked';
  notes?: string;
}

export interface AdminActorIdentity {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  role: AdminRole;
}

/**
 * Resolves a user's administrative role strictly from authoritative role records.
 * - Guests (`!user`) or unverified accounts (`!user.emailVerified`) ALWAYS resolve to `'none'`.
 * - Never grants roles from email literals, localStorage, URL parameters, custom claim hints alone, or editable student profiles.
 * - Revoked UID/email records ALWAYS resolve to `'none'`.
 */
export function resolveAdminRole(params: {
  user: {
    uid?: string | null;
    email?: string | null;
    displayName?: string | null;
    emailVerified?: boolean;
  } | null;
  roleRecords?: AdminRoleRecord[];
}): AdminActorIdentity {
  const { user, roleRecords = [] } = params;
  if (!user || !user.uid || !user.email || !user.emailVerified) {
    return {
      uid: user?.uid || 'anonymous',
      email: user?.email || '',
      displayName: user?.displayName || 'Guest',
      emailVerified: Boolean(user?.emailVerified),
      role: 'none',
    };
  }

  const normalizedEmail = user.email.trim().toLowerCase();

  // Check authoritative UID record first; revoked UID record can never be bypassed
  const uidRecord = roleRecords.find((r) => r.uid === user.uid);
  if (uidRecord) {
    if (uidRecord.status !== 'active' || (uidRecord.role as AdminRole) === 'none') {
      return {
        uid: user.uid,
        email: normalizedEmail,
        displayName: user.displayName || 'Student',
        emailVerified: true,
        role: 'none',
      };
    }
    return {
      uid: user.uid,
      email: normalizedEmail,
      displayName: user.displayName || uidRecord.displayName || 'Admin User',
      emailVerified: true,
      role: uidRecord.role,
    };
  }

  // A verified email is not a substitute for the authoritative UID assignment.
  return {
    uid: user.uid,
    email: normalizedEmail,
    displayName: user.displayName || 'Student',
    emailVerified: true,
    role: 'none',
  };
}

export function hasAdminPermission(
  role: AdminRole,
  permission: AdminPermission
): boolean {
  const perms = ROLE_PERMISSIONS_MAP[role] || [];
  return perms.includes(permission);
}

export function assertAdminPermission(
  actor: AdminActorIdentity | null | undefined,
  permission: AdminPermission
): { allowed: boolean; error?: string } {
  if (!actor || !actor.emailVerified || actor.role === 'none') {
    return {
      allowed: false,
      error:
        'Access denied (403): You must be signed in with a verified administrative account.',
    };
  }
  if (!hasAdminPermission(actor.role, permission)) {
    return {
      allowed: false,
      error: `Access denied (403): Role "${ADMIN_ROLE_LABELS[actor.role]}" does not have permission "${permission}".`,
    };
  }
  return { allowed: true };
}

/**
 * Validates role assignment or revocation requests:
 * - Only Super Admins (`manage_admin_roles`) can assign or revoke roles.
 * - Actors cannot modify or revoke their own role.
 * - The last active Super Admin cannot be demoted or revoked.
 */
export function validateRoleAssignmentChange(params: {
  actor: AdminActorIdentity;
  targetUid: string;
  targetEmail: string;
  newRole: AdminRole; // 'none' means revoke
  existingRoleRecords: AdminRoleRecord[];
}): { valid: boolean; error?: string } {
  const { actor, targetUid, targetEmail, newRole, existingRoleRecords } = params;

  const permCheck = assertAdminPermission(actor, 'manage_admin_roles');
  if (!permCheck.allowed) {
    return { valid: false, error: permCheck.error };
  }

  const cleanTargetEmail = (targetEmail || '').trim().toLowerCase();
  if (!targetUid.trim() || !cleanTargetEmail.includes('@')) {
    return {
      valid: false,
      error: 'Valid target user UID and email address are required.',
    };
  }

  if (
    actor.uid === targetUid ||
    actor.email.trim().toLowerCase() === cleanTargetEmail
  ) {
    return {
      valid: false,
      error:
        'Security policy violation: Administrators cannot modify or revoke their own role.',
    };
  }

  // Prevent removing the last active Super Admin
  const activeSuperAdmins = existingRoleRecords.filter(
    (r) => r.status === 'active' && r.role === 'super_admin'
  );
  const isTargetSuperAdmin = activeSuperAdmins.some(
    (r) =>
      r.uid === targetUid || r.email.trim().toLowerCase() === cleanTargetEmail
  );

  if (
    isTargetSuperAdmin &&
    newRole !== 'super_admin' &&
    activeSuperAdmins.length <= 1
  ) {
    return {
      valid: false,
      error:
        'Cannot revoke or demote the last active Super Admin on the platform.',
    };
  }

  return { valid: true };
}

// ============================================================================
// 2. OPPORTUNITY LIFECYCLE & CMS ENGINE (PHASE 4)
// ============================================================================

export type OpportunityLifecycleStatus =
  | 'draft'
  | 'pending_review'
  | 'approved'
  | 'published'
  | 'rejected'
  | 'archived'
  | 'expired';

export const OPPORTUNITY_LIFECYCLE_LABELS: Record<
  OpportunityLifecycleStatus,
  string
> = {
  draft: 'Draft',
  pending_review: 'Pending Review',
  approved: 'Approved',
  published: 'Published',
  rejected: 'Rejected',
  archived: 'Archived',
  expired: 'Expired',
};

/**
 * Valid controlled transitions between opportunity lifecycle states.
 */
export const ALLOWED_LIFECYCLE_TRANSITIONS: Record<
  OpportunityLifecycleStatus,
  OpportunityLifecycleStatus[]
> = {
  draft: ['pending_review', 'approved', 'published', 'archived'],
  pending_review: ['approved', 'rejected', 'draft', 'published'],
  approved: ['published', 'pending_review', 'draft', 'archived'],
  published: ['archived', 'expired', 'pending_review'],
  rejected: ['draft', 'pending_review', 'archived'],
  archived: ['draft', 'pending_review'],
  expired: ['archived', 'draft', 'pending_review'],
};

/**
 * Derives the canonical 7-state administrative lifecycle status from an `OpportunityRecord`.
 */
export function getCanonicalLifecycleStatus(
  opp: Pick<OpportunityRecord, 'status' | 'lifecycleState' | 'verificationStatus'>
): OpportunityLifecycleStatus {
  if (opp.lifecycleState === 'rejected' || opp.verificationStatus === 'rejected') {
    return 'rejected';
  }
  if (opp.lifecycleState === 'archived') {
    return 'archived';
  }
  if (opp.lifecycleState === 'discovered' || opp.lifecycleState === 'extracted') {
    return 'draft';
  }
  if (opp.lifecycleState === 'verified' && opp.status !== 'published') {
    return 'approved';
  }
  if (opp.status === 'expired' || opp.lifecycleState === 'expired' || opp.lifecycleState === 'closed') {
    return 'expired';
  }
  if (opp.status === 'pending_review' || opp.lifecycleState === 'needs_review') {
    return 'pending_review';
  }
  if (opp.status === 'published') {
    return 'published';
  }
  return 'draft';
}

/**
 * Maps a canonical 7-state `OpportunityLifecycleStatus` back onto `OpportunityRecord.status`
 * and `OpportunityRecord.lifecycleState` so Firestore rules (`status in ['published', 'pending_review', 'expired']`)
 * and student-facing discovery filters remain 100% compatible.
 */
export function mapLifecycleToOpportunityFields(
  lifecycle: OpportunityLifecycleStatus,
  currentVerification?: OpportunityRecord['verificationStatus']
): {
  status: OpportunityRecord['status'];
  lifecycleState: NonNullable<OpportunityRecord['lifecycleState']>;
  verificationStatus: NonNullable<OpportunityRecord['verificationStatus']>;
} {
  switch (lifecycle) {
    case 'published':
      return {
        status: 'published',
        lifecycleState: 'published',
        verificationStatus:
          currentVerification === 'verified_third_party'
            ? 'verified_third_party'
            : 'officially_verified',
      };
    case 'approved':
      return {
        status: 'pending_review',
        lifecycleState: 'verified',
        verificationStatus:
          currentVerification === 'verified_third_party'
            ? 'verified_third_party'
            : 'officially_verified',
      };
    case 'pending_review':
      return {
        status: 'pending_review',
        lifecycleState: 'needs_review',
        verificationStatus: 'needs_review',
      };
    case 'draft':
      return {
        status: 'pending_review',
        lifecycleState: 'discovered',
        verificationStatus: currentVerification || 'needs_review',
      };
    case 'rejected':
      return {
        status: 'expired',
        lifecycleState: 'rejected',
        verificationStatus: 'rejected',
      };
    case 'archived':
      return {
        status: 'expired',
        lifecycleState: 'archived',
        verificationStatus: currentVerification || 'officially_verified',
      };
    case 'expired':
      return {
        status: 'expired',
        lifecycleState: 'expired',
        verificationStatus: currentVerification || 'officially_verified',
      };
  }
}

/**
 * Filters opportunities for public student-facing surfaces:
 * - Strictly requires `status === 'published'` and canonical lifecycle `'published'`.
 * - Excludes drafts, pending_review, approved (unpublished), rejected, archived, expired, and demo data.
 * - Strips any private reviewer/moderation notes.
 */
export function filterPublicPublishedOpportunities(
  opportunities: OpportunityRecord[],
  referenceDate?: Date | string
): OpportunityRecord[] {
  return opportunities
    .filter((opp) => {
      if (!isActionablePublicRecord(opp, referenceDate)) return false;
      const lifecycle = getCanonicalLifecycleStatus(opp);
      return lifecycle === 'published';
    })
    .map((opp) => sanitizeOpportunityForPublicView(opp));
}

/**
 * Projects strictly allowlisted public fields before rendering an opportunity on any student-facing surface.
 */
export function sanitizeOpportunityForPublicView(
  opp: OpportunityRecord
): OpportunityRecord {
  return publicCatalogueRecord(opp);
}

export interface OpportunityCmsInput {
  id?: string;
  title: string;
  organization: string;
  summary: string;
  category: OpportunityCategory;
  classification: string;
  location: string;
  workMode: WorkMode;
  compensation: string;
  compensationType: OpportunityRecord['compensationType'];
  openingDate?: string;
  assessmentDate?: string;
  applicationFee?: string;
  applicationInstructions?: string;
  importantDates?: string;
  deadline: string;
  deadlineType: DeadlineType;
  eligibleStages: AcademicStage[];
  eligibleDegrees: string[];
  eligibleBranches?: string[];
  eligibleBatches: number[];
  maxExperienceMonths: number;
  minCgpa?: number;
  minPercentage?: number;
  noActiveBacklogsRequired?: boolean;
  ambiguousEligibilityNote?: string;
  requiredSkills: string[];
  requiredExam: string;
  officialUrl: string;
  applicationUrl?: string;
  canonicalUrl?: string;
  sourceName: string;
  sourceType: SourceCategory;
  primarySourceId?: string;
  selectionProcess?: string;
  requiredDocuments?: string[];
  verificationStatus?: OpportunityRecord['verificationStatus'];
  verificationMethod?: string;
  verificationNotes?: string;
  supportingEvidence?: string;
  targetLifecycleStatus?: OpportunityLifecycleStatus;
}

const HTTP_URL_REGEX = /^https?:\/\/[^\s/$.?#].[^\s]*$/i;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function isValidHttpUrl(url: string | undefined | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!HTTP_URL_REGEX.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isValidIsoDateString(dateStr: string): boolean {
  if (!ISO_DATE_REGEX.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export interface DuplicateCandidateWarning {
  existingId: string;
  existingTitle: string;
  existingOrganization: string;
  matchReason: 'exact_title_and_org' | 'matching_official_url';
}

export function detectDuplicateOpportunities(
  input: Pick<OpportunityCmsInput, 'id' | 'title' | 'organization' | 'officialUrl'>,
  existingOpportunities: OpportunityRecord[]
): DuplicateCandidateWarning[] {
  const warnings: DuplicateCandidateWarning[] = [];
  const normTitle = (input.title || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const normOrg = (input.organization || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  const normUrl = (input.officialUrl || '')
    .trim()
    .toLowerCase()
    .replace(/\/+$/, '');

  for (const opp of existingOpportunities) {
    if (input.id && opp.id === input.id) continue;

    const oppTitle = opp.title.trim().toLowerCase().replace(/\s+/g, ' ');
    const oppOrg = opp.organization.trim().toLowerCase().replace(/\s+/g, ' ');
    const oppUrl = opp.officialUrl.trim().toLowerCase().replace(/\/+$/, '');

    if (normTitle.length >= 4 && normOrg.length >= 2 && oppTitle === normTitle && oppOrg === normOrg) {
      warnings.push({
        existingId: opp.id,
        existingTitle: opp.title,
        existingOrganization: opp.organization,
        matchReason: 'exact_title_and_org',
      });
    } else if (
      normUrl.length > 12 &&
      normUrl !== 'https://india.gov.in' &&
      oppUrl === normUrl
    ) {
      warnings.push({
        existingId: opp.id,
        existingTitle: opp.title,
        existingOrganization: opp.organization,
        matchReason: 'matching_official_url',
      });
    }
  }

  return warnings;
}

/**
 * Validates Opportunity CMS creation or edit payloads without fabricating missing fields.
 */
export function validateOpportunityCmsInput(
  input: OpportunityCmsInput,
  existingOpportunities: OpportunityRecord[] = []
): {
  valid: boolean;
  errors: Record<string, string>;
  duplicateWarnings: DuplicateCandidateWarning[];
} {
  const errors: Record<string, string> = {};

  const title = (input.title || '').trim();
  if (title.length < 5) {
    errors.title = 'Opportunity title must be at least 5 characters.';
  } else if (title.length > 160) {
    errors.title = 'Opportunity title must be 160 characters or fewer.';
  }

  const org = (input.organization || '').trim();
  if (org.length < 2) {
    errors.organization = 'Organization name is required (at least 2 characters).';
  } else if (org.length > 120) {
    errors.organization = 'Organization name must be 120 characters or fewer.';
  }

  const summary = (input.summary || '').trim();
  if (summary.length < 15) {
    errors.summary =
      'Summary description must be at least 15 characters so students understand the program.';
  } else if (summary.length > 600) {
    errors.summary = 'Summary must be 600 characters or fewer.';
  }

  if (!OPPORTUNITY_CATEGORIES.includes(input.category)) {
    errors.category = 'Please select a valid canonical opportunity category.';
  }

  if (!input.classification || input.classification.trim().length < 2) {
    errors.classification = 'Opportunity type / classification is required.';
  }

  if (!input.location || input.location.trim().length < 2) {
    errors.location = 'Location or geographic scope is required.';
  }

  if (!['Remote', 'Hybrid', 'On-site'].includes(input.workMode)) {
    errors.workMode = 'Work mode must be Remote, Hybrid, or On-site.';
  }

  if (!input.compensation || input.compensation.trim().length < 2) {
    errors.compensation =
      'Compensation or stipend disclosure is required (use "Not disclosed by organizer" if unannounced).';
  }

  if (!isValidHttpUrl(input.officialUrl)) {
    errors.officialUrl =
      'Official application URL must be a valid http:// or https:// URL.';
  }

  if (input.applicationUrl && !isValidHttpUrl(input.applicationUrl)) {
    errors.applicationUrl =
      'Direct application portal URL must be a valid http:// or https:// URL.';
  }

  if (input.canonicalUrl && !isValidHttpUrl(input.canonicalUrl)) {
    errors.canonicalUrl =
      'Canonical source URL must be a valid http:// or https:// URL.';
  }

  if (!input.sourceName || input.sourceName.trim().length < 2) {
    errors.sourceName = 'Source name is required.';
  }

  // Deadline validation: never convert estimated or unknown deadlines into fake dates
  const rawDeadline = (input.deadline || '').trim();
  if (!rawDeadline) {
    errors.deadline =
      'Deadline is required. For rolling or unannounced deadlines, select "Rolling applications" or "Historically estimated" and specify the cycle label.';
  } else if (
    input.deadlineType === 'Officially announced' ||
    input.deadlineType === 'Extended'
  ) {
    if (!isValidIsoDateString(rawDeadline)) {
      errors.deadline =
        'Officially announced or extended deadlines must use a valid YYYY-MM-DD calendar date.';
    }
  }

  if (input.openingDate && input.openingDate.trim().length > 0) {
    const cleanOpen = input.openingDate.trim();
    if (!isValidIsoDateString(cleanOpen)) {
      errors.openingDate = 'Opening date must be a valid YYYY-MM-DD date.';
    } else if (
      isValidIsoDateString(rawDeadline) &&
      rawDeadline < cleanOpen
    ) {
      errors.deadline =
        'Application deadline must be on or after the application opening date.';
    }
  }

  if (input.assessmentDate && input.assessmentDate.trim().length > 0) {
    if (!isValidIsoDateString(input.assessmentDate.trim())) {
      errors.assessmentDate =
        'Assessment or exam date must be a valid YYYY-MM-DD calendar date.';
    }
  }

  if (
    input.minCgpa !== undefined &&
    (typeof input.minCgpa !== 'number' ||
      Number.isNaN(input.minCgpa) ||
      input.minCgpa < 0 ||
      input.minCgpa > 10)
  ) {
    errors.minCgpa = 'Minimum CGPA must be a number between 0 and 10.';
  }

  if (
    input.minPercentage !== undefined &&
    (typeof input.minPercentage !== 'number' ||
      Number.isNaN(input.minPercentage) ||
      input.minPercentage < 0 ||
      input.minPercentage > 100)
  ) {
    errors.minPercentage = 'Minimum percentage must be a number between 0 and 100.';
  }

  // Graduation year batch validation
  if (!Array.isArray(input.eligibleBatches) || input.eligibleBatches.length === 0) {
    errors.eligibleBatches =
      'Specify at least one eligible graduation batch year (e.g., 2026, 2027).';
  } else {
    const invalidBatch = input.eligibleBatches.some(
      (yr) => !Number.isInteger(yr) || yr < 2015 || yr > 2032
    );
    if (invalidBatch) {
      errors.eligibleBatches =
        'All graduation batch years must be integers between 2015 and 2032.';
    }
  }

  if (!Array.isArray(input.eligibleStages) || input.eligibleStages.length === 0) {
    errors.eligibleStages = 'Select at least one eligible academic stage.';
  }

  if (!Array.isArray(input.eligibleDegrees) || input.eligibleDegrees.length === 0) {
    errors.eligibleDegrees = 'Specify at least one eligible degree program.';
  }

  if (
    typeof input.maxExperienceMonths !== 'number' ||
    Number.isNaN(input.maxExperienceMonths) ||
    input.maxExperienceMonths < 0 ||
    input.maxExperienceMonths > 120
  ) {
    errors.maxExperienceMonths =
      'Maximum experience must be between 0 and 120 months.';
  }

  const duplicateWarnings = detectDuplicateOpportunities(
    input,
    existingOpportunities
  );

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    duplicateWarnings,
  };
}

/**
 * Checks whether an actor is authorized to transition an opportunity from `currentStatus` to `nextStatus`.
 */
export function validateLifecycleTransition(params: {
  actor: AdminActorIdentity;
  currentStatus: OpportunityLifecycleStatus;
  nextStatus: OpportunityLifecycleStatus;
  opportunityCreatedBy?: string;
  preventSelfApproval?: boolean;
  reason?: string;
}): { allowed: boolean; error?: string } {
  const {
    actor,
    currentStatus,
    nextStatus,
    opportunityCreatedBy,
    preventSelfApproval = false,
    reason,
  } = params;

  if (!actor || !actor.emailVerified || actor.role === 'none') {
    return {
      allowed: false,
      error: 'Unauthorized: Only verified administrative actors may change opportunity status.',
    };
  }

  if (actor.role === 'viewer') {
    return {
      allowed: false,
      error: 'Access denied: Viewer / Analyst role is read-only.',
    };
  }

  if (currentStatus !== nextStatus) {
    const allowedTargets = ALLOWED_LIFECYCLE_TRANSITIONS[currentStatus] || [];
    if (!allowedTargets.includes(nextStatus)) {
      return {
        allowed: false,
        error: `Invalid lifecycle transition from "${OPPORTUNITY_LIFECYCLE_LABELS[currentStatus]}" to "${OPPORTUNITY_LIFECYCLE_LABELS[nextStatus]}".`,
      };
    }
  }

  if (nextStatus === 'published') {
    const pubPerm = assertAdminPermission(actor, 'publish_opportunity');
    if (!pubPerm.allowed) {
      return {
        allowed: false,
        error:
          'Only Admin and Super Admin roles are authorized to publish opportunities to live discovery.',
      };
    }
  }

  if (nextStatus === 'approved' || nextStatus === 'rejected') {
    const modPerm = assertAdminPermission(actor, 'approve_reject_opportunity');
    if (!modPerm.allowed) {
      return { allowed: false, error: modPerm.error };
    }
  }

  if (nextStatus === 'archived' || nextStatus === 'expired') {
    const archPerm = assertAdminPermission(actor, 'archive_expire_opportunity');
    if (!archPerm.allowed) {
      return { allowed: false, error: archPerm.error };
    }
  }

  if (
    preventSelfApproval &&
    (nextStatus === 'approved' || nextStatus === 'published') &&
    opportunityCreatedBy &&
    opportunityCreatedBy === actor.uid &&
    actor.role === 'moderator'
  ) {
    return {
      allowed: false,
      error:
        'Self-approval policy: Moderators cannot approve or publish listings they submitted themselves.',
    };
  }

  if (nextStatus === 'rejected' && (!reason || reason.trim().length < 5)) {
    return {
      allowed: false,
      error: 'A clear rejection reason (at least 5 characters) is required.',
    };
  }

  return { allowed: true };
}

/**
 * Creates or updates an `OpportunityRecord` from validated CMS input while preserving
 * existing stable IDs and revision history.
 */
export function upsertOpportunityFromCms(params: {
  actor: AdminActorIdentity;
  input: OpportunityCmsInput;
  existingOpportunity?: OpportunityRecord | null;
  existingCatalog?: OpportunityRecord[];
  nowIso?: string;
}): {
  success: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
  opportunity?: OpportunityRecord;
  auditEvent?: AdminAuditEvent;
} {
  const {
    actor,
    input,
    existingOpportunity = null,
    existingCatalog = [],
    nowIso = new Date().toISOString(),
  } = params;

  const requiredPerm: AdminPermission = existingOpportunity
    ? 'edit_opportunity'
    : 'create_opportunity';
  const permCheck = assertAdminPermission(actor, requiredPerm);
  if (!permCheck.allowed) {
    return { success: false, error: permCheck.error };
  }

  const validation = validateOpportunityCmsInput(input, existingCatalog);
  if (!validation.valid) {
    return {
      success: false,
      error: 'Please fix validation errors before saving.',
      fieldErrors: validation.errors,
    };
  }

  const currentLifecycle: OpportunityLifecycleStatus = existingOpportunity
    ? getCanonicalLifecycleStatus(existingOpportunity)
    : 'draft';

  const requestedLifecycle: OpportunityLifecycleStatus =
    input.targetLifecycleStatus || currentLifecycle;

  // Verify permission for the target lifecycle state
  if (requestedLifecycle === 'published') {
    const pubCheck = assertAdminPermission(actor, 'publish_opportunity');
    if (!pubCheck.allowed) {
      return {
        success: false,
        error:
          'Only Admin or Super Admin roles can publish directly. Save as Draft or Submit for Review instead.',
      };
    }
  }

  const mappedStatus = mapLifecycleToOpportunityFields(
    requestedLifecycle,
    input.verificationStatus || existingOpportunity?.verificationStatus
  );

  // Preserve stable ID on edit; generate deterministic slug ID on create
  const stableId = existingOpportunity
    ? existingOpportunity.id
    : input.id && input.id.trim().length > 0
      ? input.id.trim()
      : `opp-${input.organization
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 24)}-${Date.now().toString(36)}`;

  const todayIstLabel = `${nowIso.slice(0, 10)} IST`;

  const updatedOpportunity: OpportunityRecord = {
    ...(existingOpportunity || {}),
    id: stableId,
    title: input.title.trim(),
    organization: input.organization.trim(),
    category: input.category,
    classification: input.classification.trim(),
    summary: input.summary.trim(),
    location: input.location.trim(),
    workMode: input.workMode,
    compensation: input.compensation.trim(),
    compensationType: input.compensationType,
    openingDate: input.openingDate?.trim() || undefined,
    assessmentDate: input.assessmentDate?.trim() || undefined,
    applicationFee: input.applicationFee?.trim() || undefined,
    applicationInstructions: input.applicationInstructions?.trim() || undefined,
    importantDates: input.importantDates?.trim() || undefined,
    deadline: input.deadline.trim(),
    deadlineType: input.deadlineType,
    eligibleStages: [...input.eligibleStages],
    eligibleDegrees: [...input.eligibleDegrees],
    eligibleBranches:
      input.eligibleBranches && input.eligibleBranches.length > 0
        ? [...input.eligibleBranches]
        : undefined,
    eligibleBatches: [...input.eligibleBatches],
    maxExperienceMonths: input.maxExperienceMonths,
    minCgpa: input.minCgpa,
    minPercentage: input.minPercentage,
    noActiveBacklogsRequired: input.noActiveBacklogsRequired,
    ambiguousEligibilityNote: input.ambiguousEligibilityNote?.trim() || undefined,
    requiredSkills: [...input.requiredSkills],
    requiredExam: (input.requiredExam || 'None').trim(),
    officialUrl: input.officialUrl.trim(),
    applicationUrl: input.applicationUrl?.trim() || undefined,
    canonicalUrl: input.canonicalUrl?.trim() || input.officialUrl.trim(),
    sourceType: input.sourceType,
    sourceName: input.sourceName.trim(),
    primarySourceId:
      input.primarySourceId || existingOpportunity?.primarySourceId,
    selectionProcess: input.selectionProcess?.trim() || undefined,
    requiredDocuments:
      input.requiredDocuments && input.requiredDocuments.length > 0
        ? [...input.requiredDocuments]
        : undefined,
    verificationMethod: input.verificationMethod?.trim() || undefined,
    verificationNotes: input.verificationNotes?.trim() || undefined,
    supportingEvidence: input.supportingEvidence?.trim() || undefined,
    lastChecked: todayIstLabel,
    lastVerifiedAt:
      requestedLifecycle === 'published' || requestedLifecycle === 'approved'
        ? nowIso
        : existingOpportunity?.lastVerifiedAt,
    verifiedBy:
      requestedLifecycle === 'published' || requestedLifecycle === 'approved'
        ? actor.email
        : existingOpportunity?.verifiedBy,
    status: mappedStatus.status,
    lifecycleState: mappedStatus.lifecycleState,
    verificationStatus:
      requestedLifecycle === 'published'
        ? input.verificationStatus === 'verified_third_party'
          ? 'verified_third_party'
          : 'officially_verified'
        : input.verificationStatus || mappedStatus.verificationStatus,
    createdBy: existingOpportunity?.createdBy || actor.uid,
    firstDiscoveredAt:
      existingOpportunity?.firstDiscoveredAt || todayIstLabel,
    lastContentChangeAt: nowIso,
    revisionCount: (existingOpportunity?.revisionCount || 0) + 1,
    isDemoData: false,
  };

  const auditAction: AdminAuditActionType = existingOpportunity
    ? requestedLifecycle === 'published' && currentLifecycle !== 'published'
      ? 'opportunity_published'
      : 'opportunity_edited'
    : 'opportunity_created';

  const auditEvent = createAdminAuditEvent({
    actor,
    action: auditAction,
    targetEntityType: 'opportunity',
    targetEntityId: stableId,
    targetLabel: `${updatedOpportunity.title} (${updatedOpportunity.organization})`,
    previousState: existingOpportunity ? currentLifecycle : undefined,
    newState: requestedLifecycle,
    reason: input.verificationNotes?.trim() || undefined,
    timestamp: nowIso,
  });

  return {
    success: true,
    opportunity: updatedOpportunity,
    auditEvent,
  };
}

// ============================================================================
// 3. OPPORTUNITY MODERATION & 10-POINT CHECKLIST ENGINE (PHASE 5)
// ============================================================================

export type ChecklistItemResult =
  | 'pass'
  | 'needs_attention'
  | 'not_applicable'
  | 'unreviewed';

export interface ModerationChecklistState {
  organizationIdentifiable: ChecklistItemResult;
  officialSourceCredible: ChecklistItemResult;
  officialUrlWorks: ChecklistItemResult;
  opportunityCurrentlyOpen: ChecklistItemResult;
  deadlineSupportedBySource: ChecklistItemResult;
  eligibilityClear: ChecklistItemResult;
  descriptionAccurate: ChecklistItemResult;
  compensationSupported: ChecklistItemResult;
  noDuplicateListing: ChecklistItemResult;
  noImportantFieldsMissing: ChecklistItemResult;
}

export const DEFAULT_MODERATION_CHECKLIST: ModerationChecklistState = {
  organizationIdentifiable: 'unreviewed',
  officialSourceCredible: 'unreviewed',
  officialUrlWorks: 'unreviewed',
  opportunityCurrentlyOpen: 'unreviewed',
  deadlineSupportedBySource: 'unreviewed',
  eligibilityClear: 'unreviewed',
  descriptionAccurate: 'unreviewed',
  compensationSupported: 'unreviewed',
  noDuplicateListing: 'unreviewed',
  noImportantFieldsMissing: 'unreviewed',
};

export const MODERATION_CHECKLIST_ITEMS: {
  key: keyof ModerationChecklistState;
  question: string;
}[] = [
  {
    key: 'organizationIdentifiable',
    question: '1. Is the organizing institution or company clearly identifiable?',
  },
  {
    key: 'officialSourceCredible',
    question: '2. Is the official source credible and authoritative?',
  },
  {
    key: 'officialUrlWorks',
    question: '3. Does the official application URL resolve properly?',
  },
  {
    key: 'opportunityCurrentlyOpen',
    question: '4. Is the opportunity currently open for applications?',
  },
  {
    key: 'deadlineSupportedBySource',
    question: '5. Is the deadline supported by the official notice (not fabricated)?',
  },
  {
    key: 'eligibilityClear',
    question: '6. Are degree, batch year, and academic stage requirements clear?',
  },
  {
    key: 'descriptionAccurate',
    question: '7. Is the program summary accurate and non-misleading?',
  },
  {
    key: 'compensationSupported',
    question: '8. Are stipend, salary, or grant claims supported by the source?',
  },
  {
    key: 'noDuplicateListing',
    question: '9. Have duplicate opportunity listings been ruled out?',
  },
  {
    key: 'noImportantFieldsMissing',
    question: '10. Are all required student-facing fields complete?',
  },
];

export interface ModerationReviewRecord {
  id: string;
  opportunityId: string;
  opportunityTitle: string;
  organization: string;
  reviewerUid: string;
  reviewerEmail: string;
  reviewerRole: AdminRole;
  decision:
    | 'approve'
    | 'approve_and_publish'
    | 'reject'
    | 'request_changes'
    | 'flag_for_verification';
  previousLifecycle: OpportunityLifecycleStatus;
  newLifecycle: OpportunityLifecycleStatus;
  checklist: ModerationChecklistState;
  reviewNotes: string;
  actionReason: string;
  createdAt: string;
}

export function evaluateChecklistReadiness(
  checklist: ModerationChecklistState
): {
  totalItems: number;
  passedOrNaCount: number;
  needsAttentionCount: number;
  unreviewedCount: number;
  readyForApproval: boolean;
} {
  const values = Object.values(checklist);
  const passedOrNaCount = values.filter(
    (v) => v === 'pass' || v === 'not_applicable'
  ).length;
  const needsAttentionCount = values.filter(
    (v) => v === 'needs_attention'
  ).length;
  const unreviewedCount = values.filter((v) => v === 'unreviewed').length;

  return {
    totalItems: values.length,
    passedOrNaCount,
    needsAttentionCount,
    unreviewedCount,
    readyForApproval: needsAttentionCount === 0 && unreviewedCount === 0,
  };
}

export function executeModerationAction(params: {
  actor: AdminActorIdentity;
  opportunity: OpportunityRecord;
  decision: ModerationReviewRecord['decision'];
  checklist: ModerationChecklistState;
  actionReason: string;
  reviewNotes?: string;
  preventSelfApproval?: boolean;
  nowIso?: string;
}): {
  success: boolean;
  error?: string;
  updatedOpportunity?: OpportunityRecord;
  reviewRecord?: ModerationReviewRecord;
  auditEvent?: AdminAuditEvent;
} {
  const {
    actor,
    opportunity,
    decision,
    checklist,
    actionReason,
    reviewNotes = '',
    preventSelfApproval = true,
    nowIso = new Date().toISOString(),
  } = params;

  const permCheck = assertAdminPermission(actor, 'approve_reject_opportunity');
  if (!permCheck.allowed) {
    return { success: false, error: permCheck.error };
  }

  const currentLifecycle = getCanonicalLifecycleStatus(opportunity);
  let targetLifecycle: OpportunityLifecycleStatus = currentLifecycle;

  if (decision === 'approve') {
    targetLifecycle = 'approved';
  } else if (decision === 'approve_and_publish') {
    const pubPerm = assertAdminPermission(actor, 'publish_opportunity');
    if (!pubPerm.allowed) {
      return {
        success: false,
        error:
          'Moderators can Approve listings, but only Admin or Super Admin roles can Publish directly.',
      };
    }
    targetLifecycle = 'published';
  } else if (decision === 'reject') {
    targetLifecycle = 'rejected';
  } else if (decision === 'request_changes') {
    targetLifecycle = 'draft';
  } else if (decision === 'flag_for_verification') {
    targetLifecycle = 'pending_review';
  }

  if (
    (decision === 'reject' ||
      decision === 'request_changes' ||
      decision === 'flag_for_verification') &&
    actionReason.trim().length < 5
  ) {
    return {
      success: false,
      error:
        'A clear reason (at least 5 characters) is required when rejecting, requesting changes, or flagging a listing.',
    };
  }

  if (decision === 'approve' || decision === 'approve_and_publish') {
    if (
      preventSelfApproval &&
      opportunity.createdBy === actor.uid &&
      actor.role === 'moderator'
    ) {
      return {
        success: false,
        error:
          'Self-approval policy: Moderators cannot approve their own submitted opportunity.',
      };
    }
    const readiness = evaluateChecklistReadiness(checklist);
    if (readiness.needsAttentionCount > 0) {
      return {
        success: false,
        error:
          'Cannot approve an opportunity while checklist items are marked "Needs attention".',
      };
    }
  }

  const mapped = mapLifecycleToOpportunityFields(
    targetLifecycle,
    opportunity.verificationStatus
  );
  const todayIst = `${nowIso.slice(0, 10)} IST`;

  const updatedOpportunity: OpportunityRecord = {
    ...opportunity,
    status: mapped.status,
    lifecycleState: mapped.lifecycleState,
    verificationStatus: mapped.verificationStatus,
    lastChecked: todayIst,
    lastVerifiedAt:
      decision === 'approve' || decision === 'approve_and_publish'
        ? todayIst
        : opportunity.lastVerifiedAt,
    verifiedBy:
      decision === 'approve' || decision === 'approve_and_publish'
        ? actor.email
        : opportunity.verifiedBy,
    verificationNotes:
      reviewNotes.trim() || actionReason.trim() || opportunity.verificationNotes,
    revisionCount: (opportunity.revisionCount || 0) + 1,
  };

  const reviewRecord: ModerationReviewRecord = {
    id: `rev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    opportunityId: opportunity.id,
    opportunityTitle: opportunity.title,
    organization: opportunity.organization,
    reviewerUid: actor.uid,
    reviewerEmail: actor.email,
    reviewerRole: actor.role,
    decision,
    previousLifecycle: currentLifecycle,
    newLifecycle: targetLifecycle,
    checklist: { ...checklist },
    reviewNotes: reviewNotes.trim(),
    actionReason: actionReason.trim(),
    createdAt: nowIso,
  };

  const actionTypeMap: Record<
    ModerationReviewRecord['decision'],
    AdminAuditActionType
  > = {
    approve: 'opportunity_approved',
    approve_and_publish: 'opportunity_published',
    reject: 'opportunity_rejected',
    request_changes: 'opportunity_changes_requested',
    flag_for_verification: 'opportunity_flagged',
  };

  const auditEvent = createAdminAuditEvent({
    actor,
    action: actionTypeMap[decision],
    targetEntityType: 'opportunity',
    targetEntityId: opportunity.id,
    targetLabel: `${opportunity.title} (${opportunity.organization})`,
    previousState: currentLifecycle,
    newState: targetLifecycle,
    reason: actionReason.trim() || reviewNotes.trim(),
    timestamp: nowIso,
  });

  return {
    success: true,
    updatedOpportunity,
    reviewRecord,
    auditEvent,
  };
}

// ============================================================================
// 4. SOURCE MANAGEMENT, RELIABILITY & SSRF-SAFE VERIFICATION (PHASE 6)
// ============================================================================

export type SourceReliabilityState =
  | 'Unreviewed'
  | 'Trusted'
  | 'Needs Review'
  | 'Unreliable'
  | 'Inactive';

export type SourceFreshnessState =
  | 'Recently verified'
  | 'Verification due soon'
  | 'Overdue for review'
  | 'Verification failed';

export interface AdminSourceRecord {
  id: string;
  name: string;
  organization: string;
  officialWebsite: string;
  sourceUrl: string;
  sourceType:
    | 'Official company careers page'
    | 'Government website'
    | 'University website'
    | 'Scholarship portal'
    | 'Internship program portal'
    | 'Competition or hackathon organizer'
    | 'Research institution'
    | 'Other';
  region: string;
  sourceCategory: SourceCategory;
  reliabilityStatus: SourceReliabilityState;
  verificationStatus: 'Verified' | 'Needs Review' | 'Unverified' | 'Check Failed';
  lastCheckedAt: string | null;
  nextReviewDate: string | null;
  freshnessThresholdHours: number;
  lastHttpStatus?: number | null;
  lastCheckSummary?: string | null;
  notes: string;
  createdBy: string;
  updatedBy: string;
  updatedAt: string;
}

/**
 * Converts existing `INITIAL_REGISTERED_SOURCES` into `AdminSourceRecord` items
 * so existing governance sources are preserved seamlessly.
 */
export function buildInitialAdminSources(): AdminSourceRecord[] {
  return INITIAL_REGISTERED_SOURCES.map((src: RegisteredSource) => {
    const typeMap: Record<string, AdminSourceRecord['sourceType']> = {
      'Government portal': 'Government website',
      'Official organization': 'Official company careers page',
      'University / Research institute': 'University website',
      'Third-party aggregator': 'Competition or hackathon organizer',
      'Manual curator feed': 'Other',
    };

    const reliability: SourceReliabilityState =
      src.status === 'degraded_warning' || src.status === 'failing_backoff'
        ? 'Needs Review'
        : src.sourceCategory === 'Official source'
          ? 'Trusted'
          : 'Needs Review';

    return {
      id: src.id,
      name: src.name,
      organization: src.organization,
      officialWebsite: src.canonicalUrl,
      sourceUrl: src.canonicalUrl,
      sourceType: typeMap[src.sourceType] || 'Other',
      region: src.geographicCoverage || 'Pan-India',
      sourceCategory: src.sourceCategory,
      reliabilityStatus: reliability,
      verificationStatus:
        src.status === 'active_healthy' ? 'Verified' : 'Needs Review',
      lastCheckedAt: src.lastSuccessfulCheck || src.lastAttemptedCheck,
      nextReviewDate: '2026-11-05',
      freshnessThresholdHours: src.freshnessThresholdHours || 48,
      lastHttpStatus: src.status === 'degraded_warning' ? 503 : 200,
      lastCheckSummary:
        src.lastFailureReason || 'Last check succeeded cleanly.',
      notes: src.accessConstraintsNotes,
      createdBy: src.assignedReviewer || PRIMARY_SUPER_ADMIN_EMAIL,
      updatedBy: src.assignedReviewer || PRIMARY_SUPER_ADMIN_EMAIL,
      updatedAt: src.lastVerifiedTimestamp || '2026-11-01 09:00 IST',
    };
  });
}

/**
 * Evaluates source freshness without inventing verification dates.
 */
export function evaluateSourceFreshness(
  source: Pick<
    AdminSourceRecord,
    | 'lastCheckedAt'
    | 'verificationStatus'
    | 'freshnessThresholdHours'
    | 'lastHttpStatus'
  >,
  nowMs = Date.now()
): SourceFreshnessState {
  if (
    source.verificationStatus === 'Check Failed' ||
    (source.lastHttpStatus && source.lastHttpStatus >= 400)
  ) {
    return 'Verification failed';
  }
  if (!source.lastCheckedAt) {
    return 'Overdue for review';
  }

  // Parse YYYY-MM-DD or ISO timestamp
  const datePart = source.lastCheckedAt.slice(0, 10);
  if (!isValidIsoDateString(datePart)) {
    return 'Overdue for review';
  }
  const checkedMs = new Date(`${datePart}T09:00:00+05:30`).getTime();
  const elapsedHours = Math.max(0, (nowMs - checkedMs) / (1000 * 60 * 60));
  const threshold = source.freshnessThresholdHours || 48;

  if (elapsedHours > threshold * 1.5) {
    return 'Overdue for review';
  }
  if (elapsedHours > threshold * 0.85) {
    return 'Verification due soon';
  }
  return 'Recently verified';
}

/**
 * SSRF guard for server-side URL verification:
 * - Restricts protocol strictly to `http:` or `https:`.
 * - Rejects localhost, loopback, link-local, private RFC1918 IPv4, IPv6 local, and internal hostnames.
 */
export function validateSafeExternalUrlForCheck(rawUrl: string): {
  safe: boolean;
  normalizedUrl?: string;
  error?: string;
} {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { safe: false, error: 'URL is required.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { safe: false, error: 'Malformed URL format.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      safe: false,
      error: 'Only HTTP and HTTPS protocols are permitted.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    host === 'metadata.google.internal'
  ) {
    return {
      safe: false,
      error: 'SSRF protection: Internal or loopback hostnames are blocked.',
    };
  }

  // Block private IPv4 ranges (127.x, 10.x, 192.168.x, 169.254.x, 172.16-31.x)
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (
      a === 127 ||
      a === 10 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 192 && b === 168) ||
      (a === 172 && b >= 16 && b <= 31)
    ) {
      return {
        safe: false,
        error: 'SSRF protection: Private or link-local IP addresses are blocked.',
      };
    }
  }

  return { safe: true, normalizedUrl: parsed.toString() };
}

/**
 * Applies the outcome of a manual URL check to an `AdminSourceRecord`.
 * CRITICAL RULE (Phase 6.4): A successful HTTP 200 check NEVER automatically promotes
 * an `Unreviewed`, `Needs Review`, or `Unreliable` source to `Trusted`.
 */
export function applySourceUrlCheckResult(params: {
  source: AdminSourceRecord;
  httpStatus: number | null;
  ok: boolean;
  summary: string;
  checkedAtIso?: string;
}): AdminSourceRecord {
  const {
    source,
    httpStatus,
    ok,
    summary,
    checkedAtIso = new Date().toISOString(),
  } = params;
  const istStamp = `${checkedAtIso.slice(0, 10)} ${checkedAtIso.slice(11, 16)} IST`;

  return {
    ...source,
    lastCheckedAt: istStamp,
    lastHttpStatus: httpStatus,
    lastCheckSummary: summary,
    verificationStatus: ok ? 'Verified' : 'Check Failed',
    // Never auto-promote reliabilityStatus to 'Trusted' on HTTP success alone
    reliabilityStatus: source.reliabilityStatus,
    updatedAt: istStamp,
  };
}

// ============================================================================
// 5. TAXONOMY MANAGEMENT: CATEGORIES, ORGANIZATIONS & TAGS (PHASE 7)
// ============================================================================

export interface AdminCategoryRecord {
  id: OpportunityCategory;
  name: OpportunityCategory;
  description: string;
  active: boolean;
  updatedAt: string;
}

export interface AdminOrganizationRecord {
  id: string;
  name: string;
  website: string;
  organizationType:
    | 'Government / PSU'
    | 'Technology / Corporate'
    | 'University / IIT / NIT'
    | 'Research Lab'
    | 'Foundation / Non-Profit'
    | 'Aggregator / Platform';
  description: string;
  verificationState: 'Verified' | 'Needs Review' | 'Unverified';
  updatedAt: string;
}

export interface AdminTagRecord {
  id: string;
  label: string;
  slug: string;
  active: boolean;
}

export const INITIAL_ADMIN_CATEGORIES: AdminCategoryRecord[] =
  OPPORTUNITY_CATEGORIES.map((cat) => ({
    id: cat,
    name: cat,
    description: `Verified ${cat.toLowerCase()} listings for Indian students and freshers.`,
    active: true,
    updatedAt: '2026-11-01',
  }));

export const INITIAL_ADMIN_TAGS: AdminTagRecord[] = [
  { id: 'tag-internship', label: 'Internship', slug: 'internship', active: true },
  { id: 'tag-scholarship', label: 'Scholarship', slug: 'scholarship', active: true },
  { id: 'tag-hackathon', label: 'Hackathon', slug: 'hackathon', active: true },
  {
    id: 'tag-grad-program',
    label: 'Graduate Program',
    slug: 'graduate-program',
    active: true,
  },
  { id: 'tag-research', label: 'Research', slug: 'research', active: true },
  { id: 'tag-fellowship', label: 'Fellowship', slug: 'fellowship', active: true },
  { id: 'tag-competition', label: 'Competition', slug: 'competition', active: true },
  {
    id: 'tag-entry-job',
    label: 'Entry-Level Job',
    slug: 'entry-level-job',
    active: true,
  },
];

export function buildInitialOrganizations(
  opportunities: OpportunityRecord[]
): AdminOrganizationRecord[] {
  const seen = new Map<string, AdminOrganizationRecord>();
  for (const opp of opportunities) {
    if (opp.isDemoData) continue;
    const key = opp.organization.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!seen.has(key)) {
      const isGov =
        opp.category === 'Government' || opp.officialUrl.includes('.gov.in');
      const isAcad =
        opp.organization.includes('IIT') || opp.officialUrl.includes('.ac.in');
      seen.set(key, {
        id: `org-${key.replace(/[^a-z0-9]+/g, '-').slice(0, 32)}`,
        name: opp.organization.trim(),
        website: opp.officialUrl,
        organizationType: isGov
          ? 'Government / PSU'
          : isAcad
            ? 'University / IIT / NIT'
            : 'Technology / Corporate',
        description: `Official organizer of ${opp.title}.`,
        verificationState:
          opp.verificationStatus === 'officially_verified'
            ? 'Verified'
            : 'Needs Review',
        updatedAt: '2026-11-01',
      });
    }
  }
  return Array.from(seen.values());
}

export function validateNewOrganization(
  name: string,
  website: string,
  existingOrganizations: AdminOrganizationRecord[]
): { valid: boolean; error?: string } {
  const norm = (name || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (norm.length < 2) {
    return { valid: false, error: 'Organization name must be at least 2 characters.' };
  }
  if (!isValidHttpUrl(website)) {
    return {
      valid: false,
      error: 'Organization website must be a valid http:// or https:// URL.',
    };
  }
  const duplicate = existingOrganizations.find(
    (o) => o.name.trim().toLowerCase().replace(/\s+/g, ' ') === norm
  );
  if (duplicate) {
    return {
      valid: false,
      error: `Duplicate organization detected: "${duplicate.name}" already exists in the directory.`,
    };
  }
  return { valid: true };
}

// ============================================================================
// 6. PLATFORM ANALYTICS ENGINE (PHASE 8 — REAL DATA ONLY, ZERO FABRICATION)
// ============================================================================

export type AnalyticsDateRangePreset = '7d' | '30d' | '90d' | 'all' | 'custom';

export interface PlatformAnalyticsReport {
  computedAtIso: string;
  opportunityMetrics: {
    totalOpportunities: number;
    publishedCount: number;
    draftCount: number;
    pendingReviewCount: number;
    approvedCount: number;
    rejectedCount: number;
    archivedCount: number;
    expiredCount: number;
    closingWithin7DaysCount: number;
    verifiedCoveragePercent: number;
    byCategory: { category: OpportunityCategory; count: number }[];
    byWorkMode: { workMode: WorkMode; count: number }[];
    bySourceType: { sourceType: SourceCategory; count: number }[];
    topOrganizations: { organization: string; count: number }[];
  };
  sourceMetrics: {
    totalSources: number;
    trustedSourcesCount: number;
    needsReviewSourcesCount: number;
    overdueSourcesCount: number;
    sourcesWithZeroActiveOpps: number;
  };
  moderationMetrics: {
    pendingReviewQueueCount: number;
    openFlagsCount: number;
    resolvedFlagsCount: number;
    dismissedFlagsCount: number;
    approvedReviewsCount: number;
    rejectedReviewsCount: number;
    averageReviewTimeLabel: string; // 'Not available' when submission-to-review timestamps are incomplete
  };
  engagementMetrics: {
    trackedApplicationsInScope: number;
    savedBookmarksInScope: number;
    stageDistribution: { stage: string; count: number }[];
    mostSavedCategories: { category: string; count: number }[];
    crossUserTelemetryStatus: string;
  };
}

export function computePlatformAnalytics(params: {
  opportunities: OpportunityRecord[];
  sources: AdminSourceRecord[];
  reports: { status: 'open' | 'resolved' | 'dismissed' }[];
  reviews: ModerationReviewRecord[];
  applications?: TrackedApplication[];
  referenceDateIso?: string;
}): PlatformAnalyticsReport {
  const {
    opportunities,
    sources,
    reports,
    reviews,
    applications = [],
    referenceDateIso = '2026-11-03',
  } = params;

  const nonDemoOpps = opportunities.filter((o) => !o.isDemoData);
  const refMs = new Date(`${referenceDateIso.slice(0, 10)}T00:00:00+05:30`).getTime();

  let publishedCount = 0;
  let draftCount = 0;
  let pendingReviewCount = 0;
  let approvedCount = 0;
  let rejectedCount = 0;
  let archivedCount = 0;
  let expiredCount = 0;
  let closingWithin7DaysCount = 0;
  let verifiedCount = 0;

  const categoryCounts = new Map<OpportunityCategory, number>();
  const workModeCounts = new Map<WorkMode, number>();
  const sourceTypeCounts = new Map<SourceCategory, number>();
  const orgCounts = new Map<string, number>();

  for (const opp of nonDemoOpps) {
    const lc = getCanonicalLifecycleStatus(opp);
    if (lc === 'published') publishedCount++;
    else if (lc === 'draft') draftCount++;
    else if (lc === 'pending_review') pendingReviewCount++;
    else if (lc === 'approved') approvedCount++;
    else if (lc === 'rejected') rejectedCount++;
    else if (lc === 'archived') archivedCount++;
    else if (lc === 'expired') expiredCount++;

    if (
      opp.verificationStatus === 'officially_verified' ||
      opp.verificationStatus === 'verified_third_party'
    ) {
      verifiedCount++;
    }

    if (lc === 'published' && isValidIsoDateString(opp.deadline)) {
      const dlMs = new Date(`${opp.deadline}T23:59:59+05:30`).getTime();
      const diffDays = (dlMs - refMs) / (1000 * 60 * 60 * 24);
      if (diffDays >= 0 && diffDays <= 7) {
        closingWithin7DaysCount++;
      }
    }

    categoryCounts.set(opp.category, (categoryCounts.get(opp.category) || 0) + 1);
    workModeCounts.set(opp.workMode, (workModeCounts.get(opp.workMode) || 0) + 1);
    sourceTypeCounts.set(
      opp.sourceType,
      (sourceTypeCounts.get(opp.sourceType) || 0) + 1
    );
    orgCounts.set(opp.organization, (orgCounts.get(opp.organization) || 0) + 1);
  }

  const verifiedCoveragePercent =
    nonDemoOpps.length > 0
      ? Math.round((verifiedCount / nonDemoOpps.length) * 100)
      : 0;

  const activeSourceNames = new Set(
    nonDemoOpps
      .filter((o) => getCanonicalLifecycleStatus(o) === 'published')
      .map((o) => o.sourceName.toLowerCase())
  );

  let trustedSourcesCount = 0;
  let needsReviewSourcesCount = 0;
  let overdueSourcesCount = 0;
  let sourcesWithZeroActiveOpps = 0;

  for (const src of sources) {
    if (src.reliabilityStatus === 'Trusted') trustedSourcesCount++;
    if (
      src.reliabilityStatus === 'Needs Review' ||
      src.reliabilityStatus === 'Unreviewed'
    ) {
      needsReviewSourcesCount++;
    }
    const freshness = evaluateSourceFreshness(src, refMs);
    if (
      freshness === 'Overdue for review' ||
      freshness === 'Verification failed'
    ) {
      overdueSourcesCount++;
    }
    const hasLinkedOpp = nonDemoOpps.some(
      (o) =>
        o.primarySourceId === src.id ||
        o.sourceName.toLowerCase() === src.name.toLowerCase() ||
        activeSourceNames.has(src.name.toLowerCase())
    );
    if (!hasLinkedOpp) {
      sourcesWithZeroActiveOpps++;
    }
  }

  // Engagement aggregates (strictly aggregate counts, zero PII)
  const stageMap = new Map<string, number>();
  const savedCatMap = new Map<string, number>();
  let savedBookmarksInScope = 0;

  for (const app of applications) {
    stageMap.set(app.stage, (stageMap.get(app.stage) || 0) + 1);
    if (app.isSavedBookmark !== false) {
      savedBookmarksInScope++;
      savedCatMap.set(app.category, (savedCatMap.get(app.category) || 0) + 1);
    }
  }

  return {
    computedAtIso: new Date().toISOString(),
    opportunityMetrics: {
      totalOpportunities: nonDemoOpps.length,
      publishedCount,
      draftCount,
      pendingReviewCount,
      approvedCount,
      rejectedCount,
      archivedCount,
      expiredCount,
      closingWithin7DaysCount,
      verifiedCoveragePercent,
      byCategory: Array.from(categoryCounts.entries())
        .map(([category, count]) => ({ category, count }))
        .sort((a, b) => b.count - a.count),
      byWorkMode: Array.from(workModeCounts.entries()).map(
        ([workMode, count]) => ({ workMode, count })
      ),
      bySourceType: Array.from(sourceTypeCounts.entries()).map(
        ([sourceType, count]) => ({ sourceType, count })
      ),
      topOrganizations: Array.from(orgCounts.entries())
        .map(([organization, count]) => ({ organization, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 8),
    },
    sourceMetrics: {
      totalSources: sources.length,
      trustedSourcesCount,
      needsReviewSourcesCount,
      overdueSourcesCount,
      sourcesWithZeroActiveOpps,
    },
    moderationMetrics: {
      pendingReviewQueueCount: pendingReviewCount,
      openFlagsCount: reports.filter((r) => r.status === 'open').length,
      resolvedFlagsCount: reports.filter((r) => r.status === 'resolved').length,
      dismissedFlagsCount: reports.filter((r) => r.status === 'dismissed').length,
      approvedReviewsCount: reviews.filter(
        (r) => r.decision === 'approve' || r.decision === 'approve_and_publish'
      ).length,
      rejectedReviewsCount: reviews.filter((r) => r.decision === 'reject').length,
      averageReviewTimeLabel:
        'Not available (Requires server-side submission-to-review event telemetry)',
    },
    engagementMetrics: {
      trackedApplicationsInScope: applications.length,
      savedBookmarksInScope,
      stageDistribution: Array.from(stageMap.entries()).map(
        ([stage, count]) => ({ stage, count })
      ),
      mostSavedCategories: Array.from(savedCatMap.entries())
        .map(([category, count]) => ({ category, count }))
        .sort((a, b) => b.count - a.count),
      crossUserTelemetryStatus:
        'PII-Protected Mode: Firestore rules isolate /users/{uid} and /applications by owner. Cross-user student telemetry requires a server-side aggregation worker.',
    },
  };
}

// ============================================================================
// 7. AUDIT LOG & ADMINISTRATIVE ACCOUNTABILITY ENGINE (PHASE 10)
// ============================================================================

export type AdminAuditActionType =
  | 'opportunity_created'
  | 'opportunity_edited'
  | 'opportunity_submitted'
  | 'opportunity_approved'
  | 'opportunity_rejected'
  | 'opportunity_changes_requested'
  | 'opportunity_flagged'
  | 'opportunity_published'
  | 'opportunity_archived'
  | 'opportunity_expired'
  | 'opportunity_deleted'
  | 'source_created'
  | 'source_updated'
  | 'source_url_checked'
  | 'source_reliability_changed'
  | 'category_updated'
  | 'organization_created'
  | 'tag_updated'
  | 'role_assigned'
  | 'role_revoked'
  | 'flag_resolved'
  | 'flag_dismissed'
  | 'program_created'
  | 'program_updated'
  | 'program_published'
  | 'program_archived'
  | 'exam_created'
  | 'exam_updated'
  | 'exam_published'
  | 'exam_archived'
  | 'platform_settings_updated'
  | 'support_ticket_status_updated'
  | 'support_ticket_replied'
  | 'support_ticket_note_added'
  | 'support_ticket_updated';

export interface AdminAuditEvent {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: AdminRole;
  action: AdminAuditActionType;
  targetEntityType:
    | 'opportunity'
    | 'source'
    | 'category'
    | 'organization'
    | 'tag'
    | 'role'
    | 'flag'
    | 'program'
    | 'exam'
    | 'platform_settings'
    | 'support_ticket';
  targetEntityId: string;
  targetLabel: string;
  previousState?: string;
  newState?: string;
  reason?: string;
  timestamp: string;
}

export function createAdminAuditEvent(params: {
  actor: AdminActorIdentity;
  action: AdminAuditActionType;
  targetEntityType: AdminAuditEvent['targetEntityType'];
  targetEntityId: string;
  targetLabel: string;
  previousState?: string;
  newState?: string;
  reason?: string;
  timestamp?: string;
}): AdminAuditEvent {
  const {
    actor,
    action,
    targetEntityType,
    targetEntityId,
    targetLabel,
    previousState,
    newState,
    reason,
    timestamp = new Date().toISOString(),
  } = params;

  return {
    id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    action,
    targetEntityType,
    targetEntityId,
    targetLabel: targetLabel.slice(0, 160),
    previousState,
    newState,
    reason: reason ? reason.slice(0, 500) : undefined,
    timestamp,
  };
}

export function filterAdminAuditEvents(
  events: AdminAuditEvent[],
  filters: {
    actorQuery?: string;
    action?: AdminAuditActionType | 'all';
    entityType?: AdminAuditEvent['targetEntityType'] | 'all';
    dateFrom?: string;
    dateTo?: string;
  }
): AdminAuditEvent[] {
  return events.filter((ev) => {
    if (filters.action && filters.action !== 'all' && ev.action !== filters.action) {
      return false;
    }
    if (
      filters.entityType &&
      filters.entityType !== 'all' &&
      ev.targetEntityType !== filters.entityType
    ) {
      return false;
    }
    if (filters.actorQuery && filters.actorQuery.trim().length > 0) {
      const q = filters.actorQuery.trim().toLowerCase();
      const matchActor =
        ev.actorEmail.toLowerCase().includes(q) ||
        ev.actorUid.toLowerCase().includes(q) ||
        ev.targetLabel.toLowerCase().includes(q) ||
        ev.targetEntityId.toLowerCase().includes(q);
      if (!matchActor) return false;
    }
    const evDate = ev.timestamp.slice(0, 10);
    if (filters.dateFrom && evDate < filters.dateFrom) return false;
    if (filters.dateTo && evDate > filters.dateTo) return false;
    return true;
  });
}
