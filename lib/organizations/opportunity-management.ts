import type { OpportunityCategory } from '@/lib/opportunities-data';
import {
  filterRecordsByTenant,
  ORG_SUBMISSION_STATE_LABELS,
  type OrganizationAccount,
  type OrganizationOpportunitySubmission,
  type OrgSubmissionWorkflowState,
} from '@/lib/organizations/organization-engine';
import {
  buildSanitizedDraftPreview,
  type SanitizedOpportunityDraftPreview,
} from '@/lib/organizations/opportunity-studio';

export type OpportunityManagementSort =
  | 'status_priority'
  | 'updated_desc'
  | 'deadline_asc'
  | 'title_asc';

export type LifecycleTone = 'violet' | 'blue' | 'coral' | 'muted';

export interface OpportunityLifecycleStateMeta {
  state: OrgSubmissionWorkflowState;
  label: string;
  shortLabel: string;
  tone: LifecycleTone;
  trackGroup: 'primary' | 'branch';
  publishingStatusText: string;
  guidance: string;
  serverEditableByTenant: boolean;
}

/**
 * Canonical 8-state opportunity submission lifecycle aligned with
 * `lib/backend/services/organization-persistence.ts` server write rules.
 */
export const OPPORTUNITY_LIFECYCLE_STATES: OpportunityLifecycleStateMeta[] = [
  {
    state: 'draft',
    label: ORG_SUBMISSION_STATE_LABELS.draft,
    shortLabel: 'Draft',
    tone: 'muted',
    trackGroup: 'primary',
    publishingStatusText: 'Private draft · not visible to students',
    guidance:
      'Editable in your organization workspace. Complete required fields and submit for moderation when ready.',
    serverEditableByTenant: true,
  },
  {
    state: 'pending_review',
    label: ORG_SUBMISSION_STATE_LABELS.pending_review,
    shortLabel: 'Pending Review',
    tone: 'violet',
    trackGroup: 'primary',
    publishingStatusText: 'In moderation queue · not yet live',
    guidance:
      'Submitted to EligibleIQ moderators for eligibility, deadline and official source verification.',
    serverEditableByTenant: true,
  },
  {
    state: 'needs_changes',
    label: ORG_SUBMISSION_STATE_LABELS.needs_changes,
    shortLabel: 'Needs Changes',
    tone: 'coral',
    trackGroup: 'branch',
    publishingStatusText: 'Action required · hidden until revised',
    guidance:
      'Review moderator feedback, update the opportunity details, add your response and resubmit for review.',
    serverEditableByTenant: true,
  },
  {
    state: 'approved',
    label: ORG_SUBMISSION_STATE_LABELS.approved,
    shortLabel: 'Approved',
    tone: 'blue',
    trackGroup: 'primary',
    publishingStatusText: 'Moderator approved · awaiting publication',
    guidance:
      'Approved by moderators and queued for live student visibility. Moderated records are locked from direct overwrite.',
    serverEditableByTenant: false,
  },
  {
    state: 'published',
    label: ORG_SUBMISSION_STATE_LABELS.published,
    shortLabel: 'Published',
    tone: 'violet',
    trackGroup: 'primary',
    publishingStatusText: 'Live to students · stable ID active',
    guidance:
      'Visible in student discovery with stable opportunity ID and student application references protected.',
    serverEditableByTenant: false,
  },
  {
    state: 'rejected',
    label: ORG_SUBMISSION_STATE_LABELS.rejected,
    shortLabel: 'Rejected',
    tone: 'coral',
    trackGroup: 'branch',
    publishingStatusText: 'Not published · closed by moderation',
    guidance:
      'Moderators declined publication. Review the recorded reason before preparing a new compliant opportunity.',
    serverEditableByTenant: false,
  },
  {
    state: 'archived',
    label: ORG_SUBMISSION_STATE_LABELS.archived,
    shortLabel: 'Archived',
    tone: 'muted',
    trackGroup: 'branch',
    publishingStatusText: 'Archived · removed from active discovery',
    guidance:
      'Retained with its stable ID so historical student application records remain intact.',
    serverEditableByTenant: false,
  },
  {
    state: 'expired',
    label: ORG_SUBMISSION_STATE_LABELS.expired,
    shortLabel: 'Expired',
    tone: 'muted',
    trackGroup: 'branch',
    publishingStatusText: 'Deadline passed · closed to new applicants',
    guidance:
      'Application window closed. Preserved for existing student tracker references and audit continuity.',
    serverEditableByTenant: false,
  },
];

export const OPPORTUNITY_LIFECYCLE_BY_STATE: Record<
  OrgSubmissionWorkflowState,
  OpportunityLifecycleStateMeta
> = OPPORTUNITY_LIFECYCLE_STATES.reduce(
  (acc, item) => {
    acc[item.state] = item;
    return acc;
  },
  {} as Record<OrgSubmissionWorkflowState, OpportunityLifecycleStateMeta>
);

export const PRIMARY_LIFECYCLE_ORDER: OrgSubmissionWorkflowState[] = [
  'draft',
  'pending_review',
  'approved',
  'published',
];

export const BRANCH_LIFECYCLE_ORDER: OrgSubmissionWorkflowState[] = [
  'needs_changes',
  'rejected',
  'archived',
  'expired',
];

const STATUS_PRIORITY_RANK: Record<OrgSubmissionWorkflowState, number> = {
  needs_changes: 0,
  pending_review: 1,
  draft: 2,
  approved: 3,
  published: 4,
  rejected: 5,
  expired: 6,
  archived: 7,
};

export const OPPORTUNITY_SORT_OPTIONS: {
  value: OpportunityManagementSort;
  label: string;
}[] = [
  { value: 'status_priority', label: 'Attention & status priority' },
  { value: 'updated_desc', label: 'Recently updated' },
  { value: 'deadline_asc', label: 'Nearest deadline first' },
  { value: 'title_asc', label: 'Title (A–Z)' },
];

function parseDateComparableMs(raw?: string): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const ms = Date.parse(`${trimmed}T00:00:00Z`);
    return Number.isNaN(ms) ? null : ms;
  }
  const ms = Date.parse(trimmed);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Counts submissions across all 8 canonical lifecycle states strictly within a single tenant.
 */
export function countSubmissionsByLifecycleState(
  submissions: OrganizationOpportunitySubmission[],
  organizationId: string
): Record<OrgSubmissionWorkflowState | 'all', number> {
  const scoped = filterRecordsByTenant(submissions, organizationId);
  const counts: Record<OrgSubmissionWorkflowState | 'all', number> = {
    all: scoped.length,
    draft: 0,
    pending_review: 0,
    needs_changes: 0,
    approved: 0,
    published: 0,
    rejected: 0,
    archived: 0,
    expired: 0,
  };
  for (const sub of scoped) {
    counts[sub.workflowState] = (counts[sub.workflowState] || 0) + 1;
  }
  return counts;
}

/**
 * Tenant-scoped search, status filter, category filter and sort for D05.05 Manage Opportunities.
 */
export function filterAndSortOrganizationSubmissions(params: {
  submissions: OrganizationOpportunitySubmission[];
  organizationId: string;
  statusFilter: OrgSubmissionWorkflowState | 'all';
  categoryFilter: OpportunityCategory | 'all';
  query: string;
  sortBy: OpportunityManagementSort;
}): OrganizationOpportunitySubmission[] {
  const {
    submissions,
    organizationId,
    statusFilter,
    categoryFilter,
    query,
    sortBy,
  } = params;

  const normalizedQuery = query.trim().toLowerCase();

  const filtered = filterRecordsByTenant(submissions, organizationId).filter(
    (sub) => {
      if (statusFilter !== 'all' && sub.workflowState !== statusFilter) {
        return false;
      }
      if (categoryFilter !== 'all' && sub.category !== categoryFilter) {
        return false;
      }
      if (!normalizedQuery) return true;

      const haystack = [
        sub.title,
        sub.id,
        sub.category,
        sub.classification,
        sub.location,
        sub.workMode,
        sub.summary,
        sub.deadline,
        ORG_SUBMISSION_STATE_LABELS[sub.workflowState],
        ...(sub.tags || []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      return haystack.includes(normalizedQuery);
    }
  );

  return [...filtered].sort((a, b) => {
    if (sortBy === 'title_asc') {
      return (a.title || '').localeCompare(b.title || '', undefined, {
        sensitivity: 'base',
      });
    }

    if (sortBy === 'deadline_asc') {
      const aMs = parseDateComparableMs(a.deadline);
      const bMs = parseDateComparableMs(b.deadline);
      if (aMs !== null && bMs !== null && aMs !== bMs) {
        return aMs - bMs;
      }
      if (aMs !== null && bMs === null) return -1;
      if (aMs === null && bMs !== null) return 1;
      return (a.title || '').localeCompare(b.title || '', undefined, {
        sensitivity: 'base',
      });
    }

    if (sortBy === 'updated_desc') {
      const aMs = parseDateComparableMs(a.updatedAt) ?? 0;
      const bMs = parseDateComparableMs(b.updatedAt) ?? 0;
      if (aMs !== bMs) return bMs - aMs;
      return b.revisionNumber - a.revisionNumber;
    }

    // Default: status_priority (actionable items first, then most recently updated)
    const rankDiff =
      STATUS_PRIORITY_RANK[a.workflowState] -
      STATUS_PRIORITY_RANK[b.workflowState];
    if (rankDiff !== 0) return rankDiff;
    const aMs = parseDateComparableMs(a.updatedAt) ?? 0;
    const bMs = parseDateComparableMs(b.updatedAt) ?? 0;
    if (aMs !== bMs) return bMs - aMs;
    return (a.title || '').localeCompare(b.title || '', undefined, {
      sensitivity: 'base',
    });
  });
}

export type LifecycleNodeStatus =
  | 'completed'
  | 'current'
  | 'upcoming'
  | 'branch_active'
  | 'branch_inactive';

export interface LifecycleNodeView {
  state: OrgSubmissionWorkflowState;
  label: string;
  shortLabel: string;
  tone: LifecycleTone;
  status: LifecycleNodeStatus;
  guidance: string;
}

export interface SubmissionLifecycleModel {
  meta: OpportunityLifecycleStateMeta;
  primaryNodes: LifecycleNodeView[];
  branchNodes: LifecycleNodeView[];
  canEditInStudio: boolean;
  canQuickSubmitForReview: boolean;
  requiresVerificationToSubmit: boolean;
  canOpenPublicListing: boolean;
  editButtonLabel: string;
  lifecycleLockNotice: string | null;
  revisionFacts: {
    stableId: string;
    revisionNumber: number;
    submittedAt: string;
    updatedAt: string;
    submittedByEmail: string;
    workflowLabel: string;
    reviewerFeedback: string | null;
    rejectionReason: string | null;
    organizationChangeResponse: string | null;
    materialChangeSummary: string | null;
    hasModerationNotes: boolean;
    historyDisclosure: string;
  };
}

/**
 * Builds an honest, server-aligned lifecycle & revision model for a single opportunity submission.
 * Never fabricates historical transitions, past revision diffs, or unauthorized actions.
 */
export function buildSubmissionLifecycleModel(
  sub: OrganizationOpportunitySubmission,
  permissions: {
    canCreateEditOpportunity: boolean;
    canSubmitOpportunityForReview: boolean;
    canOrgSubmitByVerification: boolean;
  }
): SubmissionLifecycleModel {
  const meta = OPPORTUNITY_LIFECYCLE_BY_STATE[sub.workflowState];

  // Primary progression index only reflects milestones guaranteed by the current canonical state.
  // Never assume "approved" happened for a rejected/needs_changes item.
  const reachedPrimaryIndex = (() => {
    switch (sub.workflowState) {
      case 'draft':
        return 0;
      case 'pending_review':
        return 1;
      case 'needs_changes':
      case 'rejected':
        return 1; // Submitted for review before branching
      case 'approved':
        return 2;
      case 'published':
      case 'archived':
      case 'expired':
        return 3;
    }
  })();

  const primaryNodes: LifecycleNodeView[] = PRIMARY_LIFECYCLE_ORDER.map(
    (state, idx) => {
      const nodeMeta = OPPORTUNITY_LIFECYCLE_BY_STATE[state];
      let status: LifecycleNodeStatus = 'upcoming';
      if (sub.workflowState === state) {
        status = 'current';
      } else if (idx < reachedPrimaryIndex) {
        status = 'completed';
      } else if (
        idx === reachedPrimaryIndex &&
        (sub.workflowState === 'needs_changes' ||
          sub.workflowState === 'rejected' ||
          sub.workflowState === 'archived' ||
          sub.workflowState === 'expired')
      ) {
        status = 'completed';
      }
      return {
        state,
        label: nodeMeta.label,
        shortLabel: nodeMeta.shortLabel,
        tone: nodeMeta.tone,
        status,
        guidance: nodeMeta.guidance,
      };
    }
  );

  const branchNodes: LifecycleNodeView[] = BRANCH_LIFECYCLE_ORDER.map(
    (state) => {
      const nodeMeta = OPPORTUNITY_LIFECYCLE_BY_STATE[state];
      return {
        state,
        label: nodeMeta.label,
        shortLabel: nodeMeta.shortLabel,
        tone: nodeMeta.tone,
        status:
          sub.workflowState === state ? 'branch_active' : 'branch_inactive',
        guidance: nodeMeta.guidance,
      };
    }
  );

  const canEditInStudio =
    permissions.canCreateEditOpportunity && meta.serverEditableByTenant;

  const isSubmitEligibleState =
    sub.workflowState === 'draft' ||
    (sub.workflowState === 'needs_changes' &&
      Boolean(sub.organizationChangeResponse?.trim()));

  const canQuickSubmitForReview =
    permissions.canSubmitOpportunityForReview &&
    permissions.canOrgSubmitByVerification &&
    isSubmitEligibleState;

  const requiresVerificationToSubmit =
    permissions.canSubmitOpportunityForReview &&
    !permissions.canOrgSubmitByVerification &&
    (sub.workflowState === 'draft' || sub.workflowState === 'needs_changes');

  const canOpenPublicListing = sub.workflowState === 'published';

  const editButtonLabel =
    sub.workflowState === 'needs_changes'
      ? 'Respond & Resubmit'
      : sub.workflowState === 'draft'
        ? 'Edit Draft'
        : 'Edit Submission';

  const lifecycleLockNotice = !meta.serverEditableByTenant
    ? sub.workflowState === 'published'
      ? 'Published listings are locked from direct overwrite to protect stable opportunity IDs, student application tracker references, and mandatory moderation.'
      : sub.workflowState === 'approved'
        ? 'Moderator-approved listings are locked while awaiting publication to preserve moderation integrity.'
        : 'Closed moderation records are read-only so revision audit history and student references remain intact.'
    : !permissions.canCreateEditOpportunity
      ? 'Your current workspace role has read-only access to opportunity editing.'
      : null;

  const reviewerFeedback = sub.reviewerFeedback?.trim() || null;
  const rejectionReason = sub.rejectionReason?.trim() || null;
  const organizationChangeResponse =
    sub.organizationChangeResponse?.trim() || null;
  const materialChangeSummary = sub.materialChangeSummary?.trim() || null;

  return {
    meta,
    primaryNodes,
    branchNodes,
    canEditInStudio,
    canQuickSubmitForReview,
    requiresVerificationToSubmit,
    canOpenPublicListing,
    editButtonLabel,
    lifecycleLockNotice,
    revisionFacts: {
      stableId: sub.id,
      revisionNumber: sub.revisionNumber,
      submittedAt: sub.submittedAt?.trim() || 'Not yet submitted',
      updatedAt: sub.updatedAt?.trim() || 'Not recorded',
      submittedByEmail: sub.submittedByEmail?.trim() || 'Not recorded',
      workflowLabel: meta.label,
      reviewerFeedback,
      rejectionReason,
      organizationChangeResponse,
      materialChangeSummary,
      hasModerationNotes: Boolean(
        reviewerFeedback ||
          rejectionReason ||
          organizationChangeResponse ||
          materialChangeSummary
      ),
      historyDisclosure:
        'Only the latest recorded revision metadata is stored; earlier revision diffs are not recorded.',
    },
  };
}

/**
 * Builds a strictly sanitized public student-facing listing preview for any submission.
 * Never leaks private reviewer notes, moderation feedback, rejection reasons, or internal contacts.
 */
export function buildSanitizedPublicListingPreview(
  sub: OrganizationOpportunitySubmission,
  organization: OrganizationAccount
): SanitizedOpportunityDraftPreview {
  const base = buildSanitizedDraftPreview({
    organizationName: organization.displayName,
    organizationVerified:
      organization.verificationStatus === 'Verified' &&
      organization.organizationStatus === 'Verified',
    form: sub,
    degreesText: (sub.eligibleDegrees || []).join(', '),
    branchesText: (sub.eligibleBranches || []).join(', '),
    batchesText: (sub.eligibleBatches || []).join(', '),
    skillsText: (sub.requiredSkills || []).join(', '),
    tagsText: (sub.tags || []).join(', '),
    documentsText: (sub.requiredDocuments || []).join(', '),
    isEditingExisting: true,
  });

  const truthfulBadge =
    sub.workflowState === 'published'
      ? 'Published · live to students'
      : `Preview (${ORG_SUBMISSION_STATE_LABELS[sub.workflowState]}) · not live to students`;

  return {
    ...base,
    publicationBadge: truthfulBadge,
  };
}
