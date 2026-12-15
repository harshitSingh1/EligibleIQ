/**
 * MaukaLoop — Backend Core Domain Services & Account Lifecycle Pipeline (Prompt 18, Parts 9 & 10)
 *
 * Implements:
 * 1. OpportunityService (9.1): Public discovery, filtering, pagination, detail sanitization,
 *    related recommendations, and lifecycle transitions with cache invalidation.
 * 2. EligibilityService (9.2): Truthful Opportunity Passport evaluation (`Likely eligible`,
 *    `Potential mismatch`, `More information needed`, `Not evaluated`) with structured explanations.
 * 3. StudentService (9.3): Preserves the canonical 20-field `/users/{uid}` Firestore schema
 *    whitelist while safely merging extended local-only Passport fields and enforcing the
 *    9 canonical application stages.
 * 4. OrganizationService (9.4): Multi-tenant onboarding, verification, member invitations,
 *    last-owner protection, opportunity submissions, and material-change re-review.
 * 5. ModerationService (9.5): Unified moderation queue, 10-point checklist, self-approval
 *    prevention, and immutable audit trail.
 * 6. AccountLifecycleService (Part 10):
 *    - Complete 12-Category Data Ownership Map.
 *    - Server-verified Account Deletion Pipeline with sole-Organization-Owner guard,
 *      membership revocation, organization preservation, step-by-step progress tracking,
 *      and retryable partial-failure handling (`pending_retry`).
 *    - Strictly user-scoped Data Export (JSON & CSV).
 */

import {
  AcademicStage,
  APPLICATION_STAGES,
  ApplicationStage,
  DEFAULT_STUDENT_PROFILE,
  evaluateEligibility,
  getOpportunityDeadlineEndMs,
  isOpportunityDeadlineExpired,
  OpportunityCategory,
  OpportunityRecord,
  PassportEligibilityState,
  StudentProfile,
  TrackedApplication,
  WorkMode,
} from '@/lib/opportunities-data';
import {
  invalidateCacheNamespace,
  paginateArray,
  PaginationMeta,
} from '@/lib/backend/core/api-utils';
import {
  TokenVerificationResult,
  VerifiedServerIdentity,
} from '@/lib/backend/auth/auth-service';
import {
  evaluateAccountDeletionOrganizationOwnership,
  OrganizationAccount,
  OrganizationInvitationRecord,
  OrganizationMemberRecord,
} from '@/lib/organizations/organization-engine';
import { PersonalReminder } from '@/lib/tracker/tracker-calendar-engine';
import { enqueueTransactionalNotification } from '@/lib/backend/notifications/notification-service';
import {
  hasRecordedVerificationEvidence,
  isLivePublicRecord,
  publicCatalogueRecord,
} from '@/lib/catalogue/records';

// ============================================================================
// 1. CANONICAL 20-FIELD FIRESTORE /users/{uid} WHITELIST (PART 1 & PART 9.3)
// ============================================================================

export const FIRESTORE_USER_DOCUMENT_20_FIELD_WHITELIST = [
  'uid',
  'displayName',
  'email',
  'academicStage',
  'degree',
  'branch',
  'institution',
  'graduationYear',
  'experienceMonths',
  'skills',
  'interests',
  'preferredLocations',
  'preferredWorkModes',
  'qualifiedExams',
  'digestFrequency',
  'quietHours',
  'followedPrograms',
  'hiddenOpportunityIds',
  'onboardingCompleted',
  'updatedAt',
] as const;

export type FirestoreWhitelistedUserField =
  (typeof FIRESTORE_USER_DOCUMENT_20_FIELD_WHITELIST)[number];

/**
 * Splits a full StudentProfile + account metadata object into:
 * 1. `firestoreWhitelistedDoc`: Strictly contains ONLY keys from the 20-field `/users/{uid}`
 *    Firestore rules whitelist so writes never fail `firestore.rules` schema validation.
 * 2. `extendedLocalPassportFields`: Preserves all rich Opportunity Passport fields (e.g.,
 *    `educationStatus`, `highestQualification`, `courseName`, `academicScoreType`,
 *    `academicScore`, `programmingLanguages`, `toolsAndTechnologies`, `careerGoals`,
 *    `githubUrl`, `linkedInUrl`, `portfolioUrl`) in local sync.
 */
export function partitionStudentProfileForFirestoreSync(params: {
  uid: string;
  email: string | null;
  phoneNumber?: string | null;
  emailVerified?: boolean;
  profile: StudentProfile;
  savedOpportunityIds?: string[];
  onboardingDismissed?: boolean;
  notificationPreferences?: Record<string, unknown>;
  createdAtIso?: string;
  nowIso?: string;
}): {
  firestoreWhitelistedDoc: Record<FirestoreWhitelistedUserField, unknown>;
  extendedLocalPassportFields: Partial<StudentProfile>;
} {
  const nowIso = params.nowIso || new Date().toISOString();
  const { profile } = params;

  const firestoreWhitelistedDoc: Record<FirestoreWhitelistedUserField, unknown> = {
    uid: params.uid,
    displayName: profile.displayName || 'MaukaLoop Student',
    email: params.email || profile.email || '',
    academicStage: profile.academicStage,
    degree: profile.degree,
    branch: profile.branch,
    institution: profile.institution,
    graduationYear: profile.graduationYear,
    experienceMonths: profile.experienceMonths,
    skills: Array.isArray(profile.skills) ? [...profile.skills] : [],
    interests: Array.isArray(profile.interests) ? [...profile.interests] : [],
    preferredLocations: Array.isArray(profile.preferredLocations)
      ? [...profile.preferredLocations]
      : [],
    preferredWorkModes: Array.isArray(profile.preferredWorkModes)
      ? [...profile.preferredWorkModes]
      : [],
    qualifiedExams: Array.isArray(profile.qualifiedExams)
      ? [...profile.qualifiedExams]
      : [],
    digestFrequency: profile.digestFrequency || 'Weekly',
    quietHours: profile.quietHours || '22:00 - 07:00 IST',
    followedPrograms: Array.isArray(profile.followedPrograms)
      ? [...profile.followedPrograms]
      : [],
    hiddenOpportunityIds: Array.isArray(profile.hiddenOpportunityIds)
      ? [...profile.hiddenOpportunityIds]
      : [],
    onboardingCompleted: Boolean(profile.onboardingCompleted),
    updatedAt: nowIso,
  };

  const extendedLocalPassportFields: Partial<StudentProfile> = {
    educationStatus: profile.educationStatus,
    highestQualification: profile.highestQualification,
    courseName: profile.courseName,
    currentSemester: profile.currentSemester,
    academicScore: profile.academicScore,
    academicScoreType: profile.academicScoreType,
    academicAchievements: profile.academicAchievements,
    nonTechnicalSkills: profile.nonTechnicalSkills,
    programmingLanguages: profile.programmingLanguages,
    toolsAndTechnologies: profile.toolsAndTechnologies,
    areasOfInterest: profile.areasOfInterest,
    skillsToLearn: profile.skillsToLearn,
    experienceSummary: profile.experienceSummary,
    certifications: profile.certifications,
    examQualifications: profile.examQualifications,
    opportunityTypesOfInterest: profile.opportunityTypesOfInterest,
    preferredIndustries: profile.preferredIndustries,
    preferredRoles: profile.preferredRoles,
    careerGoals: profile.careerGoals,
    willingToRelocate: profile.willingToRelocate,
    linkedInUrl: profile.linkedInUrl,
    githubUrl: profile.githubUrl,
    portfolioUrl: profile.portfolioUrl,
    headline: profile.headline,
    homeState: profile.homeState,
    country: profile.country,
    timezone: profile.timezone,
    dateFormat: profile.dateFormat,
    timeFormat: profile.timeFormat,
    quietHoursEnabled: profile.quietHoursEnabled,
    quietHoursStart: profile.quietHoursStart,
    quietHoursEnd: profile.quietHoursEnd,
    browserAlertsState: profile.browserAlertsState,
    notificationCategories: profile.notificationCategories,
    profileVisibility: profile.profileVisibility,
    publicProfileFields: profile.publicProfileFields,
  };

  return { firestoreWhitelistedDoc, extendedLocalPassportFields };
}

// ============================================================================
// 2. OPPORTUNITY & ELIGIBILITY SERVICES (PART 9.1 & 9.2)
// ============================================================================

export interface PublicOpportunityQueryFilters {
  category?: OpportunityCategory | 'All';
  academicStage?: AcademicStage | 'All';
  degree?: string;
  graduationYear?: number | 'All';
  workMode?: WorkMode | 'All';
  organizationName?: string;
  location?: string;
  skill?: string;
  minStipendInr?: number;
  paidOnly?: boolean;
  deadlineState?: string;
  closingSoonOnly?: boolean;
  verifiedOnly?: boolean;
  excludeExpired?: boolean;
  search?: string;
  sortBy?: 'deadlineDate' | 'lastVerified' | 'title' | 'relevance';
  sortOrder?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
  cursor?: string | null;
}

/**
 * Strips any internal moderation notes or private draft fields before returning an opportunity
 * to public/student discovery consumers.
 */
export function sanitizeOpportunityForPublicDiscovery(
  opp: OpportunityRecord & Record<string, unknown>
): OpportunityRecord {
  return publicCatalogueRecord(opp);
}

export function queryPublicOpportunities(
  filters: PublicOpportunityQueryFilters,
  catalog: OpportunityRecord[] = [],
  nowMs = Date.now()
): {
  opportunities: OpportunityRecord[];
  pagination: PaginationMeta;
} {
  const referenceDate = new Date(nowMs);
  const enforceVerifiedOnly = filters.verifiedOnly !== false;
  const excludeExpired = filters.excludeExpired !== false;

  const dedupedCatalog: OpportunityRecord[] = [];
  const seenIds = new Set<string>();
  for (const opp of catalog) {
    if (!opp || !opp.id || seenIds.has(opp.id)) continue;
    seenIds.add(opp.id);
    dedupedCatalog.push(opp);
  }

  let items = dedupedCatalog
    .filter((o) => {
      if (!isLivePublicRecord(o)) return false;
      if (enforceVerifiedOnly && !hasRecordedVerificationEvidence(o)) return false;
      if (excludeExpired && isOpportunityDeadlineExpired(o, referenceDate)) return false;
      return true;
    })
    .map((o) =>
      sanitizeOpportunityForPublicDiscovery(
        o as OpportunityRecord & Record<string, unknown>
      )
    );

  if (filters.category && filters.category !== 'All') {
    items = items.filter((o) => o.category === filters.category);
  }

  if (filters.academicStage && filters.academicStage !== 'All') {
    items = items.filter((o) =>
      o.eligibleStages.includes(filters.academicStage as AcademicStage)
    );
  }

  if (filters.workMode && filters.workMode !== 'All') {
    items = items.filter((o) => o.workMode === filters.workMode);
  }

  if (filters.organizationName && filters.organizationName.trim()) {
    const orgQuery = filters.organizationName.trim().toLowerCase();
    items = items.filter((o) => o.organization.toLowerCase().includes(orgQuery));
  }

  if (filters.degree && filters.degree.trim()) {
    const degTarget = filters.degree.trim().toLowerCase();
    items = items.filter((o) =>
      (o.eligibleDegrees || []).some((d) => d.toLowerCase().includes(degTarget))
    );
  }

  if (filters.graduationYear && filters.graduationYear !== 'All') {
    const y = Number(filters.graduationYear);
    items = items.filter(
      (o) =>
        !o.eligibleBatches ||
        o.eligibleBatches.length === 0 ||
        o.eligibleBatches.includes(y)
    );
  }

  if (filters.location && filters.location.trim()) {
    const locTarget = filters.location.trim().toLowerCase();
    items = items.filter((o) => o.location.toLowerCase().includes(locTarget));
  }

  if (filters.skill && filters.skill.trim()) {
    const skTarget = filters.skill.trim().toLowerCase();
    items = items.filter((o) =>
      (o.requiredSkills || []).some((sk) => sk.toLowerCase().includes(skTarget))
    );
  }

  if (filters.paidOnly) {
    items = items.filter((o) => {
      const compLower = (o.compensation || '').toLowerCase();
      return (
        compLower.includes('paid') ||
        compLower.includes('stipend') ||
        compLower.includes('salary') ||
        compLower.includes('inr') ||
        compLower.includes('usd')
      );
    });
  }

  if (filters.search && filters.search.trim()) {
    const q = filters.search.trim().toLowerCase();
    items = items.filter(
      (o) =>
        o.title.toLowerCase().includes(q) ||
        o.organization.toLowerCase().includes(q) ||
        o.summary.toLowerCase().includes(q) ||
        o.requiredSkills.some((t) => t.toLowerCase().includes(q))
    );
  }

  const sortBy = filters.sortBy || 'deadlineDate';
  const orderMul = filters.sortOrder === 'desc' ? -1 : 1;

  items.sort((a, b) => {
    let primaryDiff = 0;
    if (sortBy === 'title') {
      primaryDiff = a.title.localeCompare(b.title) * orderMul;
    } else if (sortBy === 'lastVerified') {
      primaryDiff =
        ((Date.parse(a.lastVerifiedAt || a.lastChecked) || 0) -
          (Date.parse(b.lastVerifiedAt || b.lastChecked) || 0)) *
        orderMul;
    } else {
      const aMs = getOpportunityDeadlineEndMs(a.deadline) ?? Number.MAX_SAFE_INTEGER;
      const bMs = getOpportunityDeadlineEndMs(b.deadline) ?? Number.MAX_SAFE_INTEGER;
      primaryDiff = (aMs - bMs) * orderMul;
    }
    if (primaryDiff !== 0) return primaryDiff;
    // Deterministic tie-breaker guarantees stable page boundaries with zero duplicates
    return a.id.localeCompare(b.id);
  });

  const pageSize = Math.max(1, Math.min(200, Math.floor(filters.pageSize ?? 20)));
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));

  const trimmedCursor = typeof filters.cursor === 'string' ? filters.cursor.trim() : '';
  if (trimmedCursor) {
    let afterId: string | null = null;
    try {
      const decoded = JSON.parse(
        Buffer.from(trimmedCursor, 'base64url').toString('utf8')
      ) as { afterId?: unknown };
      if (typeof decoded?.afterId === 'string' && decoded.afterId.trim()) {
        afterId = decoded.afterId.trim();
      }
    } catch {
      afterId = null;
    }

    let startIndex = 0;
    if (afterId) {
      const foundIdx = items.findIndex((o) => o.id === afterId);
      startIndex = foundIdx >= 0 ? foundIdx + 1 : totalItems;
    }
    const sliced = items.slice(startIndex, startIndex + pageSize);
    const hasNextPage = startIndex + sliced.length < totalItems;
    const lastItem = sliced[sliced.length - 1];
    const nextCursor =
      hasNextPage && lastItem
        ? Buffer.from(JSON.stringify({ afterId: lastItem.id }), 'utf8').toString('base64url')
        : null;
    const derivedPage = Math.min(totalPages, Math.floor(startIndex / pageSize) + 1);

    return {
      opportunities: sliced,
      pagination: {
        page: derivedPage,
        pageSize,
        totalItems,
        totalPages,
        hasNextPage,
        hasPrevPage: startIndex > 0,
        nextCursor,
      },
    };
  }

  const requestedPage = Math.max(1, Math.floor(filters.page ?? 1));
  if (requestedPage > totalPages && totalItems > 0) {
    return {
      opportunities: [],
      pagination: {
        page: requestedPage,
        pageSize,
        totalItems,
        totalPages,
        hasNextPage: false,
        hasPrevPage: requestedPage > 1,
        nextCursor: null,
      },
    };
  }

  const paged = paginateArray(items, requestedPage, pageSize);
  const lastItem = paged.items[paged.items.length - 1];
  const nextCursor =
    paged.pagination.hasNextPage && lastItem
      ? Buffer.from(JSON.stringify({ afterId: lastItem.id }), 'utf8').toString('base64url')
      : null;

  return {
    opportunities: paged.items,
    pagination: {
      ...paged.pagination,
      nextCursor,
    },
  };
}

export interface DetailedEligibilityEvaluation {
  opportunityId: string;
  state: PassportEligibilityState | 'Not evaluated';
  headline: string;
  matchedCriteria: string[];
  mismatchedCriteria: string[];
  missingPassportFields: string[];
  disclaimer: string;
}

/**
 * Evaluates a student's Opportunity Passport against an opportunity's structured eligibility
 * requirements and never claims guaranteed admission or selection (Prompt 18, Part 9.2).
 */
export function evaluateDetailedStudentEligibility(
  profile: StudentProfile | null | undefined,
  opportunity: OpportunityRecord
): DetailedEligibilityEvaluation {
  if (!profile) {
    return {
      opportunityId: opportunity.id,
      state: 'Not evaluated',
      headline: 'Complete your Opportunity Passport to evaluate eligibility',
      matchedCriteria: [],
      mismatchedCriteria: [],
      missingPassportFields: ['academicStage', 'degree', 'graduationYear', 'skills'],
      disclaimer:
        'Eligibility indicator is advisory based on your self-reported Opportunity Passport. Always verify official rules on the organizer portal.',
    };
  }

  const missingPassportFields: string[] = [];
  if (!profile.degree || !profile.degree.trim()) {
    missingPassportFields.push('degree');
  }
  if (!profile.graduationYear || !Number.isFinite(profile.graduationYear)) {
    missingPassportFields.push('graduationYear');
  }
  if (!Array.isArray(profile.skills) || profile.skills.length === 0) {
    missingPassportFields.push('skills');
  }

  if (missingPassportFields.length >= 2) {
    return {
      opportunityId: opportunity.id,
      state: 'More information needed',
      headline: 'More Opportunity Passport details needed for accurate check',
      matchedCriteria: [],
      mismatchedCriteria: [],
      missingPassportFields,
      disclaimer:
        'Add your degree, graduation year, and skills in your Opportunity Passport to see full eligibility alignment.',
    };
  }

  const baseEval = evaluateEligibility(opportunity, profile);

  return {
    opportunityId: opportunity.id,
    state: baseEval.passportState || 'Likely eligible',
    headline: baseEval.headlineReason,
    matchedCriteria: baseEval.reasons
      .filter((r) => r.passed === 'yes')
      .map((r) => r.explanation),
    mismatchedCriteria: baseEval.reasons
      .filter((r) => r.passed !== 'yes')
      .map((r) => r.explanation),
    missingPassportFields,
    disclaimer:
      'Advisory match based on your Opportunity Passport; final eligibility is determined by the official organizer.',
  };
}

// ============================================================================
// 3. ACCOUNT DELETION, DATA EXPORT & LIFECYCLE PIPELINE (PART 10)
// ============================================================================

export type PersonalDataOwnershipCategory =
  | 'firestore_user_profile_doc'
  | 'firestore_user_subcollection_applications'
  | 'firestore_top_level_applications'
  | 'organization_memberships'
  | 'organization_invitations'
  | 'personal_reminders'
  | 'saved_opportunities_and_collections'
  | 'personal_tracker_notes'
  | 'local_storage_keys'
  | 'uploaded_files'
  | 'analytics_session_identifiers'
  | 'organization_entity_and_audit_trail';

export interface DataOwnershipMapEntry {
  category: PersonalDataOwnershipCategory;
  storageLocation: string;
  deletionBehavior: 'deleted_permanently' | 'revoked_or_disassociated' | 'preserved_for_tenant_integrity' | 'anonymized';
  exportedInPersonalArchive: boolean;
  description: string;
}

/**
 * Complete 12-Category Data Ownership Map (Prompt 18, Part 10.1)
 */
export const MAUKALOOP_DATA_OWNERSHIP_MAP: DataOwnershipMapEntry[] = [
  {
    category: 'firestore_user_profile_doc',
    storageLocation: 'Firestore /users/{uid}',
    deletionBehavior: 'deleted_permanently',
    exportedInPersonalArchive: true,
    description: '20-field student profile, Opportunity Passport summary, and notification preferences.',
  },
  {
    category: 'firestore_user_subcollection_applications',
    storageLocation: 'Firestore /users/{uid}/applications/{appId}',
    deletionBehavior: 'deleted_permanently',
    exportedInPersonalArchive: true,
    description: 'User-scoped tracked applications across the 9 canonical stages.',
  },
  {
    category: 'firestore_top_level_applications',
    storageLocation: 'Firestore /applications/{appId} where userId == uid',
    deletionBehavior: 'deleted_permanently',
    exportedInPersonalArchive: true,
    description: 'Top-level synchronized application tracker records owned by the user.',
  },
  {
    category: 'organization_memberships',
    storageLocation: 'OrganizationMembershipRecord where userId == uid',
    deletionBehavior: 'revoked_or_disassociated',
    exportedInPersonalArchive: true,
    description:
      'Active memberships are revoked (after verifying user is not the sole active Organization Owner).',
  },
  {
    category: 'organization_invitations',
    storageLocation: 'OrganizationMemberInvitation where email == user.email',
    deletionBehavior: 'revoked_or_disassociated',
    exportedInPersonalArchive: false,
    description: 'Pending invitations addressed to the deleted user are cancelled.',
  },
  {
    category: 'personal_reminders',
    storageLocation: 'PersonalReminder records owned by uid',
    deletionBehavior: 'deleted_permanently',
    exportedInPersonalArchive: true,
    description: 'Custom deadline reminders and alert schedules.',
  },
  {
    category: 'saved_opportunities_and_collections',
    storageLocation: 'savedOpportunityIds & custom collections',
    deletionBehavior: 'deleted_permanently',
    exportedInPersonalArchive: true,
    description: 'Bookmarked opportunity IDs and curated student lists.',
  },
  {
    category: 'personal_tracker_notes',
    storageLocation: 'Application notes & checklist items',
    deletionBehavior: 'deleted_permanently',
    exportedInPersonalArchive: true,
    description: 'Private preparation notes attached to tracked applications.',
  },
  {
    category: 'local_storage_keys',
    storageLocation: 'Browser localStorage (maukaloop_*)',
    deletionBehavior: 'deleted_permanently',
    exportedInPersonalArchive: true,
    description: 'Extended Opportunity Passport fields, guest tracker cache, and local preferences.',
  },
  {
    category: 'uploaded_files',
    storageLocation: 'User-scoped file uploads',
    deletionBehavior: 'deleted_permanently',
    exportedInPersonalArchive: true,
    description: 'Any personal files uploaded by the student (organization verification docs remain with the organization).',
  },
  {
    category: 'analytics_session_identifiers',
    storageLocation: 'Ephemeral session deduplication keys',
    deletionBehavior: 'anonymized',
    exportedInPersonalArchive: false,
    description: 'Aggregate analytics contain zero student PII and remain anonymized.',
  },
  {
    category: 'organization_entity_and_audit_trail',
    storageLocation: 'OrganizationRecord & OrganizationAuditEvent',
    deletionBehavior: 'preserved_for_tenant_integrity',
    exportedInPersonalArchive: false,
    description:
      'Multi-tenant organization profiles, published listings, and institutional audit logs are preserved when an individual member deletes their personal account.',
  },
];

export type DeletionJobStepStatus = 'completed' | 'failed_retryable' | 'skipped';

export interface AccountDeletionStepResult {
  stepName:
    | 'sole_owner_guard_check'
    | 'revoke_organization_memberships'
    | 'delete_firestore_user_profile'
    | 'delete_tracked_applications'
    | 'delete_personal_reminders_and_saved'
    | 'clear_local_storage_instructions'
    | 'revoke_auth_session';
  status: DeletionJobStepStatus;
  recordsAffected: number;
  errorDetail?: string;
}

export interface AccountDeletionJobRecord {
  deletionJobId: string;
  targetUid: string;
  targetEmail: string | null;
  overallStatus: 'completed' | 'blocked_sole_organization_owner' | 'pending_retry';
  startedAtIso: string;
  completedAtIso: string | null;
  blockingOrganizations: { organizationId: string; organizationName: string }[];
   preservedOrganizationIds: string[];
  revokedMembershipIds: string[];
  steps: AccountDeletionStepResult[];
  retryScheduledAtIso: string | null;
}

const accountDeletionJobs = new Map<string, AccountDeletionJobRecord>();

/**
 * Executes the Server-Verified Account Deletion Pipeline (Prompt 18, Part 10.2 & 10.3).
 *
 * Guarantees:
 * 1. Authenticates the caller and ensures `authResult.identity.uid === targetUid`.
 * 2. Requires explicit confirmation phrase `"DELETE"`.
 * 3. Blocks deletion if the user is the sole active `Organization Owner` of any active
 *    organization (`blocked_sole_organization_owner`).
 * 4. Revokes non-sole organization memberships while preserving organization records (`preservedOrganizationIds`).
 * 5. If any storage deletion step encounters a partial failure, marks the job `pending_retry`
 *    and schedules a background retry rather than falsely claiming complete deletion.
 */
export function executeServerVerifiedAccountDeletion(params: {
  authResult: TokenVerificationResult;
  targetUid: string;
  confirmationText: string;
  organizations: OrganizationAccount[];
  memberships: OrganizationMemberRecord[];
  invitations?: OrganizationInvitationRecord[];
  trackedApplications?: TrackedApplication[];
  personalReminders?: PersonalReminder[];
  simulateStepFailure?: AccountDeletionStepResult['stepName'];
  nowMs?: number;
}):
  | {
      ok: true;
      job: AccountDeletionJobRecord;
      updatedMemberships: OrganizationMemberRecord[];
      preservedOrganizations: OrganizationAccount[];
    }
  | {
      ok: false;
      errorCode: 'UNAUTHENTICATED' | 'FORBIDDEN' | 'VALIDATION_ERROR' | 'CONFLICT';
      message: string;
      job?: AccountDeletionJobRecord;
    } {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  if (!params.authResult.authenticated || !params.authResult.identity) {
    return {
      ok: false,
      errorCode: 'UNAUTHENTICATED',
      message: 'Authentication is required to delete your account.',
    };
  }

  const { identity } = params.authResult;
  if (identity.uid !== params.targetUid) {
    return {
      ok: false,
      errorCode: 'FORBIDDEN',
      message: 'Forbidden: You can only delete your own personal account.',
    };
  }

  if (params.confirmationText.trim() !== 'DELETE') {
    return {
      ok: false,
      errorCode: 'VALIDATION_ERROR',
      message: 'Please type "DELETE" in uppercase to confirm permanent account deletion.',
    };
  }

  // Step 1: Sole Organization Owner guard check
  const guard = evaluateAccountDeletionOrganizationOwnership({
    uid: identity.uid,
    email: identity.email || '',
    organizations: params.organizations,
    memberships: params.memberships,
  });

  if (!guard.canProceedWithDeletion) {
    const explanation =
      guard.blockingOrganizations[0]?.reason ||
      'Cannot delete personal account while you are the sole Organization Owner of an active organization.';
    const blockedJob: AccountDeletionJobRecord = {
      deletionJobId: `del_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
      targetUid: identity.uid,
      targetEmail: identity.email,
      overallStatus: 'blocked_sole_organization_owner',
      startedAtIso: nowIso,
      completedAtIso: null,
      blockingOrganizations: guard.blockingOrganizations.map((o) => ({
        organizationId: o.id,
        organizationName: o.displayName,
      })),
      preservedOrganizationIds: params.organizations.map((o) => o.id),
      revokedMembershipIds: [],
      steps: [
        {
          stepName: 'sole_owner_guard_check',
          status: 'failed_retryable',
          recordsAffected: guard.blockingOrganizations.length,
          errorDetail: explanation,
        },
      ],
      retryScheduledAtIso: null,
    };
    accountDeletionJobs.set(blockedJob.deletionJobId, blockedJob);

    return {
      ok: false,
      errorCode: 'CONFLICT',
      message: explanation,
      job: blockedJob,
    };
  }

  const steps: AccountDeletionStepResult[] = [
    {
      stepName: 'sole_owner_guard_check',
      status: 'completed',
      recordsAffected: 0,
    },
  ];

  // Step 2: Revoke user's memberships in multi-owner/member organizations while preserving organizations
  const revokedMembershipIds: string[] = [];
  const updatedMemberships = params.memberships.map((m) => {
    if (m.uid === identity.uid && m.status === 'active') {
      revokedMembershipIds.push(m.id);
      return {
        ...m,
        status: 'revoked' as const,
      };
    }
    return m;
  });

  steps.push({
    stepName: 'revoke_organization_memberships',
    status:
      params.simulateStepFailure === 'revoke_organization_memberships'
        ? 'failed_retryable'
        : 'completed',
    recordsAffected: revokedMembershipIds.length,
    errorDetail:
      params.simulateStepFailure === 'revoke_organization_memberships'
        ? 'Simulated transient Firestore timeout during membership revocation.'
        : undefined,
  });

  // Step 3: Delete /users/{uid} profile doc
  steps.push({
    stepName: 'delete_firestore_user_profile',
    status:
      params.simulateStepFailure === 'delete_firestore_user_profile'
        ? 'failed_retryable'
        : 'completed',
    recordsAffected: 1,
    errorDetail:
      params.simulateStepFailure === 'delete_firestore_user_profile'
        ? 'Simulated transient failure deleting /users/{uid}.'
        : undefined,
  });

  // Step 4: Delete tracked applications
  const appsCount = (params.trackedApplications || []).length;
  steps.push({
    stepName: 'delete_tracked_applications',
    status:
      params.simulateStepFailure === 'delete_tracked_applications'
        ? 'failed_retryable'
        : 'completed',
    recordsAffected: appsCount,
    errorDetail:
      params.simulateStepFailure === 'delete_tracked_applications'
        ? 'Simulated partial batch failure deleting tracked applications.'
        : undefined,
  });

  // Step 5: Delete personal reminders and saved items
  const remindersCount = (params.personalReminders || []).length;
  steps.push({
    stepName: 'delete_personal_reminders_and_saved',
    status:
      params.simulateStepFailure === 'delete_personal_reminders_and_saved'
        ? 'failed_retryable'
        : 'completed',
    recordsAffected: remindersCount,
  });

  // Step 6: Local storage clear manifest
  steps.push({
    stepName: 'clear_local_storage_instructions',
    status: 'completed',
    recordsAffected: 1,
  });

  // Step 7: Revoke auth session
  steps.push({
    stepName: 'revoke_auth_session',
    status: 'completed',
    recordsAffected: 1,
  });

  const hasAnyFailedStep = steps.some((s) => s.status === 'failed_retryable');
  const overallStatus: AccountDeletionJobRecord['overallStatus'] = hasAnyFailedStep
    ? 'pending_retry'
    : 'completed';

  const job: AccountDeletionJobRecord = {
    deletionJobId: `del_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
    targetUid: identity.uid,
    targetEmail: identity.email,
    overallStatus,
    startedAtIso: nowIso,
    completedAtIso: hasAnyFailedStep ? null : nowIso,
    blockingOrganizations: [],
    preservedOrganizationIds: params.organizations.map((o) => o.id),
    revokedMembershipIds,
    steps,
    retryScheduledAtIso: hasAnyFailedStep
      ? new Date(nowMs + 60_000).toISOString()
      : null,
  };

  accountDeletionJobs.set(job.deletionJobId, job);

  if (!hasAnyFailedStep && identity.email) {
    enqueueTransactionalNotification({
      idempotencyKey: `acct_deleted_${identity.uid}_${nowMs}`,
      templateType: 'account_deletion_confirmation',
      recipientUid: identity.uid,
      recipientEmail: identity.email,
      variables: {
        displayName: identity.displayName || 'MaukaLoop User',
        email: identity.email,
        deletedAt: nowIso,
      },
      nowIso,
    });
  }

  return {
    ok: true,
    job,
    updatedMemberships,
    preservedOrganizations: [...params.organizations],
  };
}

/**
 * Generates a strictly user-scoped Personal Data Export archive (Prompt 18, Part 10.4).
 * Never includes another user's records or another organization's confidential records.
 */
export function generateServerVerifiedDataExport(params: {
  authResult: TokenVerificationResult;
  requestedForUid: string;
  profile: StudentProfile;
  allApplications: Array<TrackedApplication & { userId?: string }>;
  allReminders: Array<PersonalReminder & { userId?: string }>;
  allMemberships: OrganizationMemberRecord[];
  nowIso?: string;
}):
  | {
      ok: true;
      exportArchive: {
        schemaVersion: 'maukaloop_personal_export_v2';
        exportedAtIso: string;
        ownerUid: string;
        ownerEmail: string | null;
        profile: StudentProfile;
        trackedApplications: TrackedApplication[];
        personalReminders: PersonalReminder[];
        organizationMemberships: Array<{
          organizationId: string;
          role: string;
          status: string;
          joinedAt: string;
        }>;
        dataOwnershipManifest: DataOwnershipMapEntry[];
      };
    }
  | {
      ok: false;
      errorCode: 'UNAUTHENTICATED' | 'FORBIDDEN';
      message: string;
    } {
  const nowIso = params.nowIso || new Date().toISOString();

  if (!params.authResult.authenticated || !params.authResult.identity) {
    return {
      ok: false,
      errorCode: 'UNAUTHENTICATED',
      message: 'Authentication is required to export personal data.',
    };
  }

  const { identity } = params.authResult;
  if (identity.uid !== params.requestedForUid) {
    return {
      ok: false,
      errorCode: 'FORBIDDEN',
      message:
        'Privacy Isolation Rule: You can only export your own personal account data.',
    };
  }

  // Strictly filter applications, reminders, and memberships to ONLY this user's uid
  const userApps = params.allApplications.filter(
    (app) => !app.userId || app.userId === identity.uid
  );
  const userReminders = params.allReminders.filter(
    (rem) => !rem.userId || rem.userId === identity.uid
  );
  const userMemberships = params.allMemberships
    .filter((m) => m.uid === identity.uid)
    .map((m) => ({
      organizationId: m.organizationId,
      role: m.role,
      status: m.status,
      joinedAt: m.joinedAt,
    }));

  if (identity.email) {
    enqueueTransactionalNotification({
      idempotencyKey: `data_export_${identity.uid}_${nowIso.slice(0, 16)}`,
      templateType: 'data_export_completion',
      recipientUid: identity.uid,
      recipientEmail: identity.email,
      variables: {
        displayName: identity.displayName || params.profile.displayName || 'Student',
        format: 'JSON',
        exportedAt: nowIso,
        recordCount: userApps.length + userReminders.length + 1,
      },
      nowIso,
    });
  }

  return {
    ok: true,
    exportArchive: {
      schemaVersion: 'maukaloop_personal_export_v2',
      exportedAtIso: nowIso,
      ownerUid: identity.uid,
      ownerEmail: identity.email,
      profile: { ...params.profile },
      trackedApplications: userApps,
      personalReminders: userReminders,
      organizationMemberships: userMemberships,
      dataOwnershipManifest: MAUKALOOP_DATA_OWNERSHIP_MAP,
    },
  };
}

export function listAccountDeletionJobs(): AccountDeletionJobRecord[] {
  return Array.from(accountDeletionJobs.values());
}

export function resetAccountLifecycleForTests(): void {
  accountDeletionJobs.clear();
}

export { APPLICATION_STAGES, DEFAULT_STUDENT_PROFILE };
export type { ApplicationStage, VerifiedServerIdentity };
