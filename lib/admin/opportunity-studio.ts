/**
 * EligibleIQ D06.02 Opportunity Management & Editorial Studio Engine
 *
 * Pure deterministic helpers for:
 * - Guided 5-step creation & editing without fabricated sample values
 * - Explicit publication readiness & verification evidence gates
 * - Sanitized student-facing live preview projection (never leaks private admin metadata)
 * - Filtering, sorting, and genuine review/audit history assembly
 */

import type {
  OpportunityCategory,
  OpportunityRecord,
  SourceCategory,
} from '@/lib/opportunities-data';
import {
  getCanonicalLifecycleStatus,
  hasAdminPermission,
  isValidHttpUrl,
  validateOpportunityCmsInput,
  type AdminActorIdentity,
  type AdminAuditEvent,
  type ModerationReviewRecord,
  type OpportunityCmsInput,
  type OpportunityLifecycleStatus,
} from '@/lib/admin/admin-engine';
import {
  isSafePublicHttpUrl,
  publicCatalogueRecord,
  VERIFIED_STATUSES,
} from '@/lib/catalogue/records';

export type AdminStudioStepId =
  | 'basics'
  | 'eligibility'
  | 'schedule'
  | 'application'
  | 'evidence';

export interface AdminStudioStepDefinition {
  id: AdminStudioStepId;
  index: number;
  title: string;
  shortTitle: string;
  subtitle: string;
  fieldKeys: string[];
}

export const ADMIN_STUDIO_STEPS: AdminStudioStepDefinition[] = [
  {
    id: 'basics',
    index: 1,
    title: 'Identity & Overview',
    shortTitle: 'Basics',
    subtitle: 'Title, organizer, category, work mode, and concise program summary.',
    fieldKeys: [
      'title',
      'organization',
      'category',
      'classification',
      'summary',
      'workMode',
      'location',
    ],
  },
  {
    id: 'eligibility',
    index: 2,
    title: 'Eligibility & Qualifications',
    shortTitle: 'Eligibility',
    subtitle: 'Academic stages, degrees, branches, graduation batches, exams, and thresholds.',
    fieldKeys: [
      'eligibleStages',
      'eligibleDegrees',
      'eligibleBatches',
      'maxExperienceMonths',
      'minCgpa',
      'minPercentage',
    ],
  },
  {
    id: 'schedule',
    index: 3,
    title: 'Compensation, Fees & Dates',
    shortTitle: 'Dates & Pay',
    subtitle: 'Stipend or grant, application fees, opening date, assessment date, and deadline.',
    fieldKeys: [
      'compensation',
      'openingDate',
      'assessmentDate',
      'deadline',
    ],
  },
  {
    id: 'application',
    index: 4,
    title: 'Selection & Application',
    shortTitle: 'Apply',
    subtitle: 'Selection stages, application instructions, required documents, and official links.',
    fieldKeys: ['officialUrl', 'applicationUrl'],
  },
  {
    id: 'evidence',
    index: 5,
    title: 'Source & Verification Evidence',
    shortTitle: 'Verification',
    subtitle: 'Authoritative source details, verification method, supporting evidence, and publish gate.',
    fieldKeys: ['sourceName', 'canonicalUrl', 'verificationEvidence'],
  },
];

export const VERIFICATION_METHOD_OPTIONS = [
  'Official organizer portal circular check',
  'Signed partner submission confirmation',
  'Government gazette / ministry notification check',
  'University / institute official webpage check',
  'Direct official email / domain verification',
] as const;

export interface PublicationReadinessCheck {
  id: string;
  label: string;
  passed: boolean;
  hint: string;
}

export interface PublicationReadinessReport {
  canPublish: boolean;
  checks: PublicationReadinessCheck[];
  blockingReasons: string[];
}

export function hasExplicitVerificationEvidence(
  input: Pick<
    OpportunityCmsInput,
    'verificationMethod' | 'verificationNotes' | 'supportingEvidence'
  >
): boolean {
  return Boolean(
    (input.verificationMethod && input.verificationMethod.trim().length >= 3) ||
      (input.supportingEvidence && input.supportingEvidence.trim().length >= 5) ||
      (input.verificationNotes && input.verificationNotes.trim().length >= 5)
  );
}

export function evaluatePublicationReadiness(params: {
  input: OpportunityCmsInput;
  actor: AdminActorIdentity;
  existingOpportunity: OpportunityRecord | null;
  existingCatalog: OpportunityRecord[];
  preventSelfApproval: boolean;
  maxExperienceBlank?: boolean;
}): PublicationReadinessReport {
  const {
    input,
    actor,
    existingOpportunity,
    existingCatalog,
    preventSelfApproval,
    maxExperienceBlank = false,
  } = params;

  const validation = validateOpportunityCmsInput(input, existingCatalog);
  const hasPublishRole = hasAdminPermission(actor.role, 'publish_opportunity');
  const hasSafeOfficialUrl =
    isValidHttpUrl(input.officialUrl) && isSafePublicHttpUrl(input.officialUrl);
  const hasSourceName = Boolean(input.sourceName && input.sourceName.trim().length >= 2);
  const hasVerifiedStatus = VERIFIED_STATUSES.includes(
    (input.verificationStatus ?? '') as (typeof VERIFIED_STATUSES)[number]
  );
  const hasEvidence = hasExplicitVerificationEvidence(input);
  const existingLifecycle = existingOpportunity
    ? getCanonicalLifecycleStatus(existingOpportunity)
    : null;
  const selfApprovalBlocked = Boolean(
    preventSelfApproval &&
      existingOpportunity &&
      existingLifecycle === 'pending_review' &&
      existingOpportunity.createdBy &&
      existingOpportunity.createdBy === actor.uid
  );

  const schemaValid = validation.valid && !maxExperienceBlank;

  const checks: PublicationReadinessCheck[] = [
    {
      id: 'role_permission',
      label: 'Authorized publishing role',
      passed: hasPublishRole,
      hint: hasPublishRole
        ? 'Your role is authorized to publish verified listings.'
        : 'Only Admin and Super Admin roles can publish directly. Submit for moderation review instead.',
    },
    {
      id: 'schema_complete',
      label: 'Required fields and eligibility validated',
      passed: schemaValid,
      hint: schemaValid
        ? 'All mandatory fields, dates, and batch ranges pass validation.'
        : maxExperienceBlank
          ? 'Enter an explicit maximum experience in months (use 0 for freshers).'
          : `${Object.keys(validation.errors).length} required ${Object.keys(validation.errors).length === 1 ? 'field needs' : 'fields need'} attention before publishing.`,
    },
    {
      id: 'official_source',
      label: 'Safe public official URL and source name',
      passed: hasSafeOfficialUrl && hasSourceName,
      hint:
        hasSafeOfficialUrl && hasSourceName
          ? `Source recorded as ${input.sourceName.trim()}.`
          : 'Provide a verified public http(s) official URL and authoritative source name.',
    },
    {
      id: 'verification_status',
      label: 'Explicit verification status selected',
      passed: hasVerifiedStatus,
      hint: hasVerifiedStatus
        ? `Marked as ${input.verificationStatus === 'officially_verified' ? 'Officially verified' : 'Verified third-party'}.`
        : 'Select Officially verified or Verified third-party before live publication.',
    },
    {
      id: 'verification_evidence',
      label: 'Source verification evidence recorded',
      passed: hasEvidence,
      hint: hasEvidence
        ? 'Verification method, supporting evidence, or reviewer notes recorded.'
        : 'Record a verification method, supporting evidence link/summary, or reviewer note.',
    },
    {
      id: 'self_approval',
      label: 'Self-approval safeguard satisfied',
      passed: !selfApprovalBlocked,
      hint: selfApprovalBlocked
        ? 'Submitters cannot publish their own pending review listing while self-approval protection is enabled.'
        : 'Independent review policy is satisfied.',
    },
  ];

  const blockingReasons = checks.filter((c) => !c.passed).map((c) => c.hint);
  return {
    canPublish: checks.every((c) => c.passed),
    checks,
    blockingReasons,
  };
}

/**
 * Builds a sanitized public-only student preview record directly from current editor state.
 * Strips private reviewer notes, supporting evidence, and internal actor IDs.
 */
export function buildLiveStudentPreviewRecord(params: {
  input: OpportunityCmsInput;
  existingOpportunity: OpportunityRecord | null;
}): OpportunityRecord {
  const { input, existingOpportunity } = params;
  const candidate: OpportunityRecord = {
    id: existingOpportunity?.id || 'draft-preview',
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
    requiredExam: input.requiredExam.trim(),
    officialUrl: input.officialUrl.trim(),
    applicationUrl: input.applicationUrl?.trim() || undefined,
    canonicalUrl: input.canonicalUrl?.trim() || undefined,
    sourceType: input.sourceType,
    sourceName: input.sourceName.trim(),
    selectionProcess: input.selectionProcess?.trim() || undefined,
    requiredDocuments:
      input.requiredDocuments && input.requiredDocuments.length > 0
        ? [...input.requiredDocuments]
        : undefined,
    lastChecked: existingOpportunity?.lastChecked || 'Pending check',
    status: existingOpportunity?.status || 'pending_review',
    lifecycleState: existingOpportunity?.lifecycleState || 'discovered',
    verificationStatus: input.verificationStatus || existingOpportunity?.verificationStatus,
    createdBy: '',
  };

  return publicCatalogueRecord(candidate);
}

export type AdminCmsSortMode =
  | 'deadline_asc'
  | 'updated_desc'
  | 'title_asc'
  | 'revisions_desc';

export type AdminCmsStatusFilter =
  | OpportunityLifecycleStatus
  | 'all'
  | 'needs_verification'
  | 'closing_soon';

export interface AdminCmsFilterParams {
  searchQuery: string;
  statusFilter: AdminCmsStatusFilter;
  categoryFilter: OpportunityCategory | 'All';
  sourceTypeFilter: SourceCategory | 'All';
  sortBy: AdminCmsSortMode;
  referenceTimeMs: number;
}

export function filterAndSortAdminOpportunities(
  opportunities: OpportunityRecord[],
  filters: AdminCmsFilterParams
): OpportunityRecord[] {
  const q = filters.searchQuery.trim().toLowerCase();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  const list = opportunities
    .filter((o) => !o.isDemoData)
    .filter((o) => {
      const lc = getCanonicalLifecycleStatus(o);
      if (filters.statusFilter === 'needs_verification') {
        if (
          o.verificationStatus !== 'needs_review' &&
          o.verificationStatus !== 'community_unverified' &&
          lc !== 'pending_review'
        ) {
          return false;
        }
      } else if (filters.statusFilter === 'closing_soon') {
        if (lc !== 'published') return false;
        const dlMs = Date.parse(`${o.deadline}T23:59:59+05:30`);
        if (Number.isNaN(dlMs)) return false;
        const diff = dlMs - filters.referenceTimeMs;
        if (diff < 0 || diff > sevenDaysMs) return false;
      } else if (filters.statusFilter !== 'all') {
        if (lc !== filters.statusFilter) return false;
      }

      if (
        filters.categoryFilter !== 'All' &&
        o.category !== filters.categoryFilter
      ) {
        return false;
      }

      if (
        filters.sourceTypeFilter !== 'All' &&
        o.sourceType !== filters.sourceTypeFilter
      ) {
        return false;
      }

      if (q) {
        const hay = [
          o.title,
          o.organization,
          o.category,
          o.classification,
          o.id,
          o.sourceName,
          o.location,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

  return [...list].sort((a, b) => {
    if (filters.sortBy === 'title_asc') {
      return a.title.localeCompare(b.title);
    }
    if (filters.sortBy === 'updated_desc') {
      const aTime = a.lastContentChangeAt || a.lastChecked || '';
      const bTime = b.lastContentChangeAt || b.lastChecked || '';
      return bTime.localeCompare(aTime);
    }
    if (filters.sortBy === 'revisions_desc') {
      return (b.revisionCount || 1) - (a.revisionCount || 1);
    }
    const aIsIso = /^\d{4}-\d{2}-\d{2}$/.test(a.deadline);
    const bIsIso = /^\d{4}-\d{2}-\d{2}$/.test(b.deadline);
    if (aIsIso && bIsIso) return a.deadline.localeCompare(b.deadline);
    if (aIsIso) return -1;
    if (bIsIso) return 1;
    return a.title.localeCompare(b.title);
  });
}

export interface OpportunityReviewHistoryBundle {
  auditEvents: AdminAuditEvent[];
  moderationReviews: ModerationReviewRecord[];
}

/**
 * Collects strictly genuine server/session audit events and moderation reviews for one opportunity.
 * Never invents synthetic timeline entries when none exist.
 */
export function buildOpportunityReviewHistory(params: {
  opportunityId: string;
  auditLogs: AdminAuditEvent[];
  reviews: ModerationReviewRecord[];
}): OpportunityReviewHistoryBundle {
  const { opportunityId, auditLogs, reviews } = params;

  const auditEvents = auditLogs
    .filter(
      (ev) =>
        ev.targetEntityId === opportunityId ||
        (ev.targetEntityType === 'opportunity' &&
          (ev as unknown as { targetId?: string }).targetId === opportunityId)
    )
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  const moderationReviews = reviews
    .filter((rev) => rev.opportunityId === opportunityId)
    .sort((a, b) => b.reviewedAt.localeCompare(a.reviewedAt));

  return {
    auditEvents,
    moderationReviews,
  };
}

export function getVerificationStatusLabel(
  status: OpportunityRecord['verificationStatus']
): string {
  switch (status) {
    case 'officially_verified':
      return 'Officially verified';
    case 'verified_third_party':
      return 'Verified third-party';
    case 'needs_review':
      return 'Needs verification';
    case 'community_unverified':
      return 'Unverified submission';
    case 'rejected':
      return 'Rejected';
    default:
      return 'Unverified';
  }
}

export function parseCsvStrings(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s, idx, arr) => s.length > 0 && arr.indexOf(s) === idx);
}

export function parseLineStrings(raw: string): string[] {
  return raw
    .split(/\r?\n|,/)
    .map((s) => s.trim())
    .filter((s, idx, arr) => s.length > 0 && arr.indexOf(s) === idx);
}

export function parseGraduationBatches(raw: string): {
  batches: number[];
  invalidTokens: string[];
} {
  const tokens = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const batches: number[] = [];
  const invalidTokens: string[] = [];

  for (const token of tokens) {
    if (!/^\d{4}$/.test(token)) {
      invalidTokens.push(token);
      continue;
    }
    const year = Number(token);
    if (year < 2015 || year > 2040) {
      invalidTokens.push(token);
      continue;
    }
    if (!batches.includes(year)) {
      batches.push(year);
    }
  }

  return { batches, invalidTokens };
}
