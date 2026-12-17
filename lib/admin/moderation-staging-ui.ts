/**
 * Shared client-safe view helpers for Unified Staged Ingestion & Moderation Workspace
 * (C02.03C.02A.01).
 */

import type {
  DurableStagingProposalKind,
  DurableStagingStatus,
  StagingCountsSummary,
} from '@/lib/ingestion/durable-firestore-store';
import type {
  AssessmentFreshnessStatus,
  EvidenceResult,
  VerificationReadiness,
} from '@/lib/ingestion/evidence-verification';

export type UnifiedModerationTabId =
  | 'all_pending'
  | 'new_discoveries'
  | 'material_changes'
  | 'canonical_review'
  | 'student_reports';

export interface ModerationInboxAvailability {
  opportunities?: boolean;
  staging?: boolean;
  rawRecords?: boolean;
  submissions?: boolean;
  organizations?: boolean;
  campaigns?: boolean;
  reports?: boolean;
  auditLogs?: boolean;
  reviewReport?: boolean;
  truncated?: boolean;
}

export interface UnifiedStagingFilterState {
  status: DurableStagingStatus | 'all';
  proposalKind: DurableStagingProposalKind | 'all';
  verificationReadiness?: VerificationReadiness | 'all';
  sourceId: string;
  search: string;
  cursor?: string | null;
  pageSize?: number;
}

export interface ModerationApiFailureSummary {
  kind: 'auth_expired' | 'forbidden' | 'conflict' | 'unavailable' | 'validation' | 'unknown';
  title: string;
  message: string;
  allowRetry: boolean;
  shouldReloadQueue: boolean;
}

export function buildUnifiedStagingQueryParams(
  filters: Partial<UnifiedStagingFilterState>
): URLSearchParams {
  const params = new URLSearchParams();
  params.set('include', 'inbox');

  const pageSizeRaw = filters.pageSize ?? 20;
  const pageSize = Math.max(1, Math.min(Math.floor(pageSizeRaw), 100));
  params.set('stagingPageSize', String(pageSize));

  if (filters.status) {
    params.set('stagingStatus', filters.status);
  }
  if (filters.proposalKind) {
    params.set('proposalKind', filters.proposalKind);
  }
  if (filters.verificationReadiness && filters.verificationReadiness !== 'all') {
    params.set('verificationReadiness', filters.verificationReadiness);
  }
  if (filters.sourceId && filters.sourceId.trim() && filters.sourceId !== 'all') {
    params.set('sourceId', filters.sourceId.trim());
  }
  if (filters.search && filters.search.trim()) {
    params.set('stagingSearch', filters.search.trim());
  }
  if (filters.cursor && filters.cursor.trim()) {
    params.set('stagingCursor', filters.cursor.trim());
  }

  return params;
}

export function classifyModerationApiFailure(
  httpStatus: number,
  apiError?: { code?: string; message?: string } | null
): ModerationApiFailureSummary {
  const detail =
    typeof apiError?.message === 'string' && apiError.message.trim()
      ? apiError.message.trim()
      : '';

  if (httpStatus === 401) {
    return {
      kind: 'auth_expired',
      title: 'Administrator session expired or unauthorized',
      message:
        detail ||
        'Sign in again with an authorized moderator or administrator account before retrying.',
      allowRetry: true,
      shouldReloadQueue: false,
    };
  }

  if (httpStatus === 403 || apiError?.code === 'FORBIDDEN') {
    return {
      kind: 'forbidden',
      title: 'Permission required for this action',
      message:
        detail ||
        'Your administrative role does not include permission to review or publish this record.',
      allowRetry: false,
      shouldReloadQueue: false,
    };
  }

  if (httpStatus === 409 || apiError?.code === 'CONFLICT') {
    return {
      kind: 'conflict',
      title: 'Staged item updated concurrently',
      message:
        detail ||
        'This staged record was modified or already resolved by another session. Refresh the queue to inspect the latest state.',
      allowRetry: false,
      shouldReloadQueue: true,
    };
  }

  if (httpStatus === 503 || apiError?.code === 'EXTERNAL_PROVIDER_UNCONFIGURED') {
    return {
      kind: 'unavailable',
      title: 'Authoritative moderation storage unavailable',
      message:
        detail ||
        'Firestore moderation collections could not be reached cleanly. No records were changed.',
      allowRetry: true,
      shouldReloadQueue: false,
    };
  }

  if (httpStatus === 400 || apiError?.code === 'VALIDATION_ERROR') {
    return {
      kind: 'validation',
      title: 'Verification details incomplete',
      message:
        detail ||
        'Provide explicit verification classification, non-default verification method, and evidence notes.',
      allowRetry: true,
      shouldReloadQueue: false,
    };
  }

  return {
    kind: 'unknown',
    title: 'Moderation request did not complete',
    message:
      detail ||
      'Unable to confirm outcome with authoritative Firestore storage. Refresh before retrying.',
    allowRetry: true,
    shouldReloadQueue: false,
  };
}

export function summarizeAvailabilityGaps(
  availability?: ModerationInboxAvailability | null
): {
  isPartial: boolean;
  rawRecordsUnavailable: boolean;
  stagingUnavailable: boolean;
  truncated: boolean;
  messages: string[];
} {
  if (!availability) {
    return {
      isPartial: false,
      rawRecordsUnavailable: false,
      stagingUnavailable: false,
      truncated: false,
      messages: [],
    };
  }

  const messages: string[] = [];
  const stagingUnavailable = availability.staging === false;
  const rawRecordsUnavailable = availability.rawRecords === false;
  const truncated = Boolean(availability.truncated);

  if (stagingUnavailable) {
    messages.push('Private staging queue is unavailable.');
  }
  if (rawRecordsUnavailable) {
    messages.push(
      'Raw source capture snippets are temporarily unavailable; publication approval is disabled until raw evidence loads.'
    );
  }
  if (availability.opportunities === false) {
    messages.push('Canonical opportunity records are partially unavailable.');
  }
  if (availability.reports === false) {
    messages.push('Student report flags could not be loaded.');
  }
  if (truncated) {
    messages.push(
      'Results hit the bounded scan fallback ceiling. Narrow filters by source or status to view every item.'
    );
  }

  return {
    isPartial:
      stagingUnavailable ||
      rawRecordsUnavailable ||
      availability.opportunities === false ||
      availability.reports === false ||
      truncated,
    rawRecordsUnavailable,
    stagingUnavailable,
    truncated,
    messages,
  };
}

export function computeUnifiedModerationTabCounts(params: {
  stagingCounts: StagingCountsSummary | null | undefined;
  canonicalPendingCount: number;
  openReportsCount: number;
}): Record<UnifiedModerationTabId, number> {
  const { stagingCounts, canonicalPendingCount, openReportsCount } = params;
  const pendingStaging = stagingCounts?.pendingReview ?? 0;
  const newDiscoveries = stagingCounts?.newDiscoveryPending ?? 0;
  const materialChanges =
    (stagingCounts?.materialChangePending ?? 0) + (stagingCounts?.closurePending ?? 0);

  return {
    all_pending: pendingStaging + canonicalPendingCount + openReportsCount,
    new_discoveries: newDiscoveries,
    material_changes: materialChanges,
    canonical_review: canonicalPendingCount,
    student_reports: openReportsCount,
  };
}

export function formatProposalKindLabel(kind: DurableStagingProposalKind): string {
  switch (kind) {
    case 'new_discovery':
      return 'New discovery';
    case 'material_change_proposal':
      return 'Material change';
    case 'closure_detected_proposal':
      return 'Closure detected';
    default:
      return String(kind).replace(/_/g, ' ');
  }
}

export function formatVerificationReadinessLabel(readiness: VerificationReadiness): string {
  switch (readiness) {
    case 'ready_for_human_review':
      return 'Ready for human review';
    case 'blocked':
      return 'Blocked';
    case 'needs_evidence':
    default:
      return 'Needs evidence';
  }
}

export function formatFreshnessStatusLabel(status: AssessmentFreshnessStatus): string {
  switch (status) {
    case 'fresh':
      return 'Fresh live check';
    case 'stale':
      return 'Stale';
    case 'captured_only':
      return 'Captured only';
    case 'not_verified':
    default:
      return 'Not verified';
  }
}

export function formatEvidenceCriterionResultLabel(result: EvidenceResult): string {
  switch (result) {
    case 'passed':
      return 'Passed';
    case 'failed':
      return 'Failed';
    case 'conflict':
      return 'Conflict';
    case 'not_applicable':
      return 'Optional (N/A)';
    case 'unavailable':
      return 'Unavailable';
    case 'unknown':
    default:
      return 'Unknown';
  }
}

