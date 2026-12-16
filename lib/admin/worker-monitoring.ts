/**
 * EligibleIQ Ingestion & Worker Monitoring Engine (D06.06)
 *
 * Client-safe pure deterministic monitoring, freshness classification,
 * duplicate detection separation, and material-change diff extraction
 * operating strictly over authoritative server records.
 *
 * Never fabricates runs, metrics, schedules, or synthetic worker states.
 */

import type {
  DurableIngestionCheckpoint,
  DurableIngestionRunRecord,
  DurableIngestionStagingItem,
  DurableMaterialChangeEntry,
  DurableRawRecordDocument,
  DurableSourceDocument,
} from '@/lib/ingestion/durable-firestore-store';
import type {
  DurableWorkerActiveLeaseDocument,
  DurableWorkerCheckpointDocument,
  DurableWorkerDeadLetterDocument,
  DurableWorkerItemIdempotencyDocument,
  DurableWorkerRunDocument,
  WorkerDeadLetterRecoveryStatus,
  WorkerFailureCategory,
} from '@/lib/backend/workers/durable-worker-engine';
import type { ScheduledWorkerJobName } from '@/lib/backend/workers/freshness-worker';

export type MonitoringFeedStatus =
  | 'loading'
  | 'available'
  | 'unavailable'
  | 'storage_unavailable';

export interface MonitoringFeedState {
  status: MonitoringFeedStatus;
  message?: string;
}

export type MonitoringTabId =
  | 'ingestion_runs'
  | 'worker_runs'
  | 'dead_letters'
  | 'freshness'
  | 'duplicates'
  | 'material_changes';

export interface ScheduledWorkerJobMeta {
  jobName: ScheduledWorkerJobName;
  label: string;
  scope: string;
}

export const SCHEDULED_WORKER_JOB_META: Record<
  ScheduledWorkerJobName,
  ScheduledWorkerJobMeta
> = {
  upcoming_deadline_check: {
    jobName: 'upcoming_deadline_check',
    label: 'Upcoming Deadline Check',
    scope: 'Identifies published listings closing soon and flags verification reminders.',
  },
  expired_opportunity_detection: {
    jobName: 'expired_opportunity_detection',
    label: 'Expired Opportunity Detection',
    scope: 'Detects published opportunities past their official closing date.',
  },
  source_availability_check: {
    jobName: 'source_availability_check',
    label: 'Source Availability Check',
    scope: 'Checks official source HTTP reachability without mutating public copy.',
  },
  source_content_change_detection: {
    jobName: 'source_content_change_detection',
    label: 'Source Content Change Detection',
    scope: 'Detects source hash drift and routes updates to human moderation.',
  },
  stale_listing_identification: {
    jobName: 'stale_listing_identification',
    label: 'Stale Listing Identification',
    scope: 'Flags published records that exceed their verification freshness window.',
  },
  organization_verification_reminders: {
    jobName: 'organization_verification_reminders',
    label: 'Organization Verification Reminders',
    scope: 'Tracks pending organization verification queues for reviewer follow-up.',
  },
  moderation_queue_escalation: {
    jobName: 'moderation_queue_escalation',
    label: 'Moderation Queue Escalation',
    scope: 'Flags overdue moderation review items exceeding SLA thresholds.',
  },
  expired_temp_records_cleanup: {
    jobName: 'expired_temp_records_cleanup',
    label: 'Expired Temp Records Cleanup',
    scope: 'Prunes expired transient workflow artifacts under bounded batches.',
  },
  notification_outbox_retry: {
    jobName: 'notification_outbox_retry',
    label: 'Notification Outbox Retry',
    scope: 'Retries eligible outbox deliveries while honoring per-item idempotency.',
  },
  analytics_aggregation: {
    jobName: 'analytics_aggregation',
    label: 'Analytics Aggregation',
    scope: 'Rolls up bounded operational counters for reporting pipelines.',
  },
};

export function getWorkerJobLabel(jobName: string): string {
  const known = SCHEDULED_WORKER_JOB_META[jobName as ScheduledWorkerJobName];
  if (known) return known.label;
  return jobName
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function formatDurationMs(durationMs: number | null | undefined): string {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0) {
    return 'Not recorded';
  }
  if (durationMs < 1000) {
    return `${Math.round(durationMs)} ms`;
  }
  const seconds = durationMs / 1000;
  if (seconds < 60) {
    return `${seconds.toFixed(seconds >= 10 ? 1 : 2)} s`;
  }
  const minutes = Math.floor(seconds / 60);
  const remSeconds = Math.round(seconds % 60);
  return `${minutes}m ${remSeconds}s`;
}

export function formatIsoTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Not recorded';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(parsed));
}

export function formatEpochMs(epochMs: number | null | undefined): string {
  if (typeof epochMs !== 'number' || !Number.isFinite(epochMs) || epochMs <= 0) {
    return 'Not recorded';
  }
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(epochMs));
}

export function computeRunDurationMs(
  startedAt: string | null | undefined,
  completedAt: string | null | undefined
): number | null {
  if (!startedAt || !completedAt) return null;
  const startMs = Date.parse(startedAt);
  const endMs = Date.parse(completedAt);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) {
    return null;
  }
  return endMs - startMs;
}

export type IngestionRunDerivedStatus =
  | 'succeeded'
  | 'partial_failure'
  | 'failed'
  | 'skipped';

export function deriveIngestionRunStatus(
  run: DurableIngestionRunRecord
): IngestionRunDerivedStatus {
  const failed = Number(run.sourcesFailed) || 0;
  const succeeded = Number(run.sourcesSucceeded) || 0;
  const skipped = Number(run.sourcesSkipped) || 0;
  if (failed > 0 && succeeded > 0) return 'partial_failure';
  if (failed > 0 && succeeded === 0) return 'failed';
  if (succeeded === 0 && skipped > 0) return 'skipped';
  return 'succeeded';
}

export interface IngestionRunSummaryMetrics {
  discoveredCount: number;
  capturedRawCount: number;
  stagedNewCount: number;
  stagedMaterialChangeCount: number;
  totalStagedCount: number;
  rejectedCount: number;
  unchangedCount: number;
  durationMs: number | null;
}

export function summarizeIngestionRunCounts(
  run: DurableIngestionRunRecord
): IngestionRunSummaryMetrics {
  const outcomes = Array.isArray(run.sourceOutcomes) ? run.sourceOutcomes : [];
  const discoveredCount = outcomes.reduce(
    (sum, item) => sum + (Number(item.fetchedCount) || 0),
    0
  );
  const capturedRawCount = outcomes.reduce(
    (sum, item) => sum + (Number(item.capturedRawCount) || 0),
    0
  );
  const stagedNewCount = Number(run.totalStagedNew) || 0;
  const stagedMaterialChangeCount = Number(run.totalStagedMaterialChanges) || 0;
  const rejectedCount = Number(run.totalRejectedMalformed) || 0;
  const unchangedCount = Number(run.totalSkippedUnchanged) || 0;
  const durationMs = computeRunDurationMs(run.startedAt, run.completedAt);

  return {
    discoveredCount,
    capturedRawCount,
    stagedNewCount,
    stagedMaterialChangeCount,
    totalStagedCount: stagedNewCount + stagedMaterialChangeCount,
    rejectedCount,
    unchangedCount,
    durationMs,
  };
}

export function filterIngestionRuns(
  runs: DurableIngestionRunRecord[],
  query: string,
  statusFilter: 'all' | IngestionRunDerivedStatus
): DurableIngestionRunRecord[] {
  const normalizedQuery = query.trim().toLowerCase();
  return runs.filter((run) => {
    const derived = deriveIngestionRunStatus(run);
    if (statusFilter !== 'all' && derived !== statusFilter) {
      return false;
    }
    if (!normalizedQuery) return true;
    const haystacks = [
      run.id,
      run.triggeredBy,
      run.triggerType,
      ...(run.sourceOutcomes || []).flatMap((outcome) => [
        outcome.sourceId,
        outcome.sourceName,
        outcome.status,
        outcome.errorCode || '',
        outcome.errorMessage || '',
      ]),
    ];
    return haystacks.some((value) =>
      String(value || '').toLowerCase().includes(normalizedQuery)
    );
  });
}

export function filterWorkerRuns(
  runs: DurableWorkerRunDocument[],
  query: string,
  statusFilter: 'all' | DurableWorkerRunDocument['status'],
  jobFilter: 'all' | string
): DurableWorkerRunDocument[] {
  const normalizedQuery = query.trim().toLowerCase();
  return runs.filter((run) => {
    if (statusFilter !== 'all' && run.status !== statusFilter) return false;
    if (jobFilter !== 'all' && run.jobName !== jobFilter) return false;
    if (!normalizedQuery) return true;
    const haystacks = [
      run.id,
      run.jobName,
      getWorkerJobLabel(run.jobName),
      run.windowKey,
      run.status,
      run.checkpointCursor || '',
      run.failureCategory || '',
      run.lastErrorMessage || '',
    ];
    return haystacks.some((value) =>
      String(value || '').toLowerCase().includes(normalizedQuery)
    );
  });
}

export function isDeadLetterRequeueSupported(
  category: WorkerFailureCategory
): boolean {
  return (
    category !== 'validation_error' &&
    category !== 'permission_denied' &&
    category !== 'permanent_4xx'
  );
}

export function getDeadLetterRecoveryStatus(
  item: DurableWorkerDeadLetterDocument
): WorkerDeadLetterRecoveryStatus {
  if (
    item.recoveryStatus === 'acknowledged' ||
    item.recoveryStatus === 'requeued_for_next_window'
  ) {
    return item.recoveryStatus;
  }
  return 'open';
}

export function formatFailureCategoryLabel(category: string | null | undefined): string {
  if (!category) return 'Uncategorized';
  return category
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function filterWorkerDeadLetters(
  deadLetters: DurableWorkerDeadLetterDocument[],
  query: string,
  statusFilter: 'all' | WorkerDeadLetterRecoveryStatus
): DurableWorkerDeadLetterDocument[] {
  const normalizedQuery = query.trim().toLowerCase();
  return deadLetters.filter((item) => {
    const recoveryStatus = getDeadLetterRecoveryStatus(item);
    if (statusFilter !== 'all' && recoveryStatus !== statusFilter) {
      return false;
    }
    if (!normalizedQuery) return true;
    const haystacks = [
      item.deadLetterId,
      item.jobName,
      getWorkerJobLabel(item.jobName),
      item.windowKey,
      item.failedItemId,
      item.downstreamIdempotencyKey,
      item.failureCategory,
      item.errorReason,
      item.recoveryReason || '',
    ];
    return haystacks.some((value) =>
      String(value || '').toLowerCase().includes(normalizedQuery)
    );
  });
}

export type SourceFreshnessClassification =
  | 'healthy'
  | 'stale'
  | 'in_backoff'
  | 'failing'
  | 'paused_or_quarantined'
  | 'never_synced';

export type SourceGovernanceStateLabel =
  | 'pending_permission_review'
  | 'approved_inactive'
  | 'active_awaiting_first_run'
  | 'active_healthy'
  | 'active_stale'
  | 'degraded'
  | 'failing'
  | 'disabled_or_rejected';

export interface SourceFreshnessRow {
  sourceId: string;
  sourceName: string;
  sourceCategory: string;
  ingestionMethod: string;
  lifecycleState: string;
  permissionStatus: string;
  pollingIntervalMinutes: number;
  lastSuccessAt: string | null;
  minutesSinceLastSuccess: number | null;
  consecutiveFailures: number;
  retryAfterIso: string | null;
  isBackoffActive: boolean;
  isStale: boolean;
  lastErrorCode: string | null;
  lastErrorSummary: string | null;
  lastRunId: string | null;
  lastCursor: string | null;
  freshnessClassification: SourceFreshnessClassification;
  governanceHealthState: SourceGovernanceStateLabel;
  freshnessDetail: string;
}

export function buildSourceFreshnessRows(
  sources: DurableSourceDocument[],
  checkpoints: DurableIngestionCheckpoint[],
  nowMs = Date.now()
): SourceFreshnessRow[] {
  const checkpointBySource = new Map<string, DurableIngestionCheckpoint>();
  for (const cp of checkpoints) {
    checkpointBySource.set(cp.sourceId, cp);
  }

  return sources
    .map((source) => {
      const cp = checkpointBySource.get(source.id);
      const lastSuccessAt = cp?.lastSuccessAt || source.lastSuccessAt || null;
      const lastSuccessMs = lastSuccessAt ? Date.parse(lastSuccessAt) : Number.NaN;
      const minutesSinceLastSuccess = Number.isNaN(lastSuccessMs)
        ? null
        : Math.max(0, Math.round((nowMs - lastSuccessMs) / 60_000));

      const pollingIntervalMinutes = Math.max(
        15,
        Number(source.pollingIntervalMinutes) || 1440
      );
      const consecutiveFailures = Math.max(
        Number(cp?.consecutiveFailures) || 0,
        Number(source.consecutiveFailures) || 0
      );
      const retryAfterIso = cp?.retryAfterIso || null;
      const retryAfterMs = retryAfterIso ? Date.parse(retryAfterIso) : Number.NaN;
      const isBackoffActive = !Number.isNaN(retryAfterMs) && retryAfterMs > nowMs;

      // Stale threshold: 1.5x configured polling interval (minimum 60 min grace)
      const staleThresholdMinutes = Math.max(60, Math.round(pollingIntervalMinutes * 1.5));
      const isStale =
        (source.lifecycleState === 'Active' || source.lifecycleState === 'Degraded') &&
        (source.freshnessStatus === 'stale' || source.freshnessStatus === 'expired_check' ||
          (minutesSinceLastSuccess !== null &&
            minutesSinceLastSuccess > staleThresholdMinutes));

      const lastErrorCode = cp?.lastErrorCode || null;
      const lastErrorSummary = cp?.lastErrorSummary || source.lastErrorSummary || null;

      let freshnessClassification: SourceFreshnessClassification = 'healthy';
      let governanceHealthState: SourceGovernanceStateLabel = 'active_healthy';
      let freshnessDetail = 'Within configured polling cadence.';

      if (source.lifecycleState === 'Disabled' || source.lifecycleState === 'Rejected') {
        freshnessClassification = 'paused_or_quarantined';
        governanceHealthState = 'disabled_or_rejected';
        freshnessDetail = `Source lifecycle is ${source.lifecycleState}.`;
      } else if (
        source.lifecycleState === 'Draft' ||
        source.lifecycleState === 'Pending Verification' ||
        source.verificationStatus !== 'verified'
      ) {
        freshnessClassification = 'paused_or_quarantined';
        governanceHealthState = 'pending_permission_review';
        freshnessDetail = `Pending permission review (${source.lifecycleState}). Not counted as stale.`;
      } else if (source.lifecycleState === 'Paused' || source.connectorConfig?.isEnabled === false) {
        freshnessClassification = 'paused_or_quarantined';
        governanceHealthState = 'approved_inactive';
        freshnessDetail = 'Approved (verified) but currently paused / inactive.';
      } else if (isBackoffActive) {
        freshnessClassification = 'in_backoff';
        governanceHealthState = 'failing';
        freshnessDetail = `Backoff active until ${formatIsoTimestamp(retryAfterIso)} after ${consecutiveFailures} failure${consecutiveFailures === 1 ? '' : 's'}.`;
      } else if (consecutiveFailures > 0 || source.healthStatus === 'failing') {
        freshnessClassification = 'failing';
        governanceHealthState = 'failing';
        freshnessDetail =
          lastErrorSummary ||
          `${consecutiveFailures} consecutive ingestion failure${consecutiveFailures === 1 ? '' : 's'} recorded.`;
      } else if (source.healthStatus === 'degraded' || source.lifecycleState === 'Degraded') {
        freshnessClassification = 'failing';
        governanceHealthState = 'degraded';
        freshnessDetail = lastErrorSummary || 'Source is degraded.';
      } else if (!lastSuccessAt || Number.isNaN(lastSuccessMs)) {
        freshnessClassification = 'never_synced';
        governanceHealthState = 'active_awaiting_first_run';
        freshnessDetail = 'Active and verified — awaiting first ingestion run.';
      } else if (isStale) {
        freshnessClassification = 'stale';
        governanceHealthState = 'active_stale';
        freshnessDetail =
          minutesSinceLastSuccess !== null
            ? `Last synced ${formatElapsedMinutes(minutesSinceLastSuccess)} ago (cadence: every ${formatElapsedMinutes(pollingIntervalMinutes)}).`
            : 'Source exceeds configured freshness window.';
      } else if (minutesSinceLastSuccess !== null) {
        governanceHealthState = 'active_healthy';
        freshnessDetail = `Synced ${formatElapsedMinutes(minutesSinceLastSuccess)} ago (cadence: every ${formatElapsedMinutes(pollingIntervalMinutes)}).`;
      }

      return {
        sourceId: source.id,
        sourceName: source.name,
        sourceCategory: source.sourceCategory,
        ingestionMethod: source.ingestionMethod,
        lifecycleState: source.lifecycleState,
        permissionStatus: source.permissionStatus,
        pollingIntervalMinutes,
        lastSuccessAt,
        minutesSinceLastSuccess,
        consecutiveFailures,
        retryAfterIso,
        isBackoffActive,
        isStale,
        lastErrorCode,
        lastErrorSummary,
        lastRunId: cp?.lastRunId || null,
        lastCursor: cp?.lastCursor || null,
        freshnessClassification,
        governanceHealthState,
        freshnessDetail,
      };
    })
    .sort((a, b) => {
      const rank: Record<SourceFreshnessClassification, number> = {
        failing: 0,
        in_backoff: 1,
        stale: 2,
        never_synced: 3,
        paused_or_quarantined: 4,
        healthy: 5,
      };
      const diff = rank[a.freshnessClassification] - rank[b.freshnessClassification];
      if (diff !== 0) return diff;
      return b.consecutiveFailures - a.consecutiveFailures;
    });
}

export function formatElapsedMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) {
    const rem = minutes % 60;
    return rem > 0 ? `${hours}h ${rem}m` : `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

export function filterSourceFreshnessRows(
  rows: SourceFreshnessRow[],
  query: string,
  statusFilter: 'all' | SourceFreshnessClassification
): SourceFreshnessRow[] {
  const normalizedQuery = query.trim().toLowerCase();
  return rows.filter((row) => {
    if (statusFilter !== 'all' && row.freshnessClassification !== statusFilter) {
      return false;
    }
    if (!normalizedQuery) return true;
    const haystacks = [
      row.sourceId,
      row.sourceName,
      row.sourceCategory,
      row.ingestionMethod,
      row.lifecycleState,
      row.lastErrorCode || '',
      row.lastErrorSummary || '',
      row.freshnessDetail,
    ];
    return haystacks.some((value) =>
      String(value || '').toLowerCase().includes(normalizedQuery)
    );
  });
}

export type DuplicateOpportunityDetectionKind =
  | 'staging_duplicate_match'
  | 'raw_repeat_observation';

export interface DuplicateOpportunityRecordItem {
  id: string;
  detectionKind: DuplicateOpportunityDetectionKind;
  title: string;
  organization: string;
  sourceId: string;
  sourceName: string;
  canonicalUrl: string;
  matchType: string;
  similarityScore: number | null;
  matchedOpportunityId: string | null;
  observationCount: number;
  statusLabel: string;
  observedAt: string;
  detail: string;
}

export function buildDuplicateOpportunityRecords(
  stagingItems: DurableIngestionStagingItem[],
  rawRecords: DurableRawRecordDocument[]
): DuplicateOpportunityRecordItem[] {
  const items: DuplicateOpportunityRecordItem[] = [];

  for (const staged of stagingItems) {
    const matchType = staged.validation?.duplicateMatchType || 'none';
    if (matchType === 'none') continue;
    const score =
      typeof staged.validation?.duplicateSimilarityScore === 'number'
        ? staged.validation.duplicateSimilarityScore
        : null;
    items.push({
      id: `stage_${staged.id}`,
      detectionKind: 'staging_duplicate_match',
      title: staged.proposedOpportunity?.title || staged.id,
      organization: staged.proposedOpportunity?.organization || staged.sourceName,
      sourceId: staged.sourceId,
      sourceName: staged.sourceName,
      canonicalUrl: staged.canonicalUrl,
      matchType,
      similarityScore: score,
      matchedOpportunityId:
        staged.validation?.matchedOpportunityId || staged.targetOpportunityId || null,
      observationCount: 1,
      statusLabel: staged.status,
      observedAt: staged.createdAt,
      detail:
        staged.proposalKind === 'material_change_proposal'
          ? `Matched existing listing (${staged.targetOpportunityId || staged.validation?.matchedOpportunityId || 'linked record'}) and routed as material-change diff instead of duplicating.`
          : `Flagged during staging validation (${matchType.replace(/_/g, ' ')}) so moderators can verify before publishing.`,
    });
  }

  for (const raw of rawRecords) {
    if ((Number(raw.observationCount) || 0) <= 1) continue;
    items.push({
      id: `raw_${raw.ingestionIdentityId}`,
      detectionKind: 'raw_repeat_observation',
      title: raw.rawTitle || raw.ingestionIdentityId,
      organization: raw.rawOrganization || raw.sourceName,
      sourceId: raw.sourceId,
      sourceName: raw.sourceName,
      canonicalUrl: raw.canonicalUrl || raw.sourceUrl,
      matchType: 'repeated_content_fingerprint',
      similarityScore: 1,
      matchedOpportunityId: null,
      observationCount: Number(raw.observationCount) || 2,
      statusLabel: raw.extractionValidationStatus,
      observedAt: raw.lastSeenAt || raw.updatedAt,
      detail: `Observed ${raw.observationCount} times under canonical fingerprint ${raw.canonicalFingerprint.slice(0, 14)} and deduplicated without creating extra listings.`,
    });
  }

  return items.sort((a, b) => Date.parse(b.observedAt || '') - Date.parse(a.observedAt || ''));
}

export type DuplicateWorkerExecutionKind =
  | 'run_idempotent_replay_or_retry'
  | 'item_idempotency_repeat';

export interface DuplicateWorkerExecutionItem {
  id: string;
  executionKind: DuplicateWorkerExecutionKind;
  jobName: string;
  windowKey: string;
  attemptCount: number;
  skippedDuplicateCount: number;
  recoveredExpiredLease: boolean;
  downstreamIdempotencyKey: string | null;
  itemId: string | null;
  statusLabel: string;
  recordedAtMs: number;
  detail: string;
}

export function buildDuplicateWorkerExecutions(
  workerRuns: DurableWorkerRunDocument[],
  itemIdempotency: DurableWorkerItemIdempotencyDocument[]
): DuplicateWorkerExecutionItem[] {
  const items: DuplicateWorkerExecutionItem[] = [];

  for (const run of workerRuns) {
    const skipped = Number(run.skippedDuplicateCount) || 0;
    const attempts = Number(run.attemptCount) || 1;
    const recoveredLease = Boolean(run.recoveredExpiredLease);
    if (skipped <= 0 && attempts <= 1 && !recoveredLease) continue;

    const reasons: string[] = [];
    if (skipped > 0) {
      reasons.push(`${skipped} item${skipped === 1 ? '' : 's'} skipped via idempotency guard`);
    }
    if (attempts > 1) {
      reasons.push(`window executed ${attempts} attempts`);
    }
    if (recoveredLease) {
      reasons.push('recovered after expired worker lease');
    }

    items.push({
      id: `wrun_${run.id}`,
      executionKind: 'run_idempotent_replay_or_retry',
      jobName: run.jobName,
      windowKey: run.windowKey,
      attemptCount: attempts,
      skippedDuplicateCount: skipped,
      recoveredExpiredLease: recoveredLease,
      downstreamIdempotencyKey: null,
      itemId: null,
      statusLabel: run.status,
      recordedAtMs: run.updatedAtMs || run.lastAttemptStartedAtMs || run.startedAtMs,
      detail: reasons.join('; ') + '.',
    });
  }

  for (const entry of itemIdempotency) {
    if ((Number(entry.attemptCount) || 0) <= 1) continue;
    items.push({
      id: `witem_${entry.id}`,
      executionKind: 'item_idempotency_repeat',
      jobName: entry.jobName,
      windowKey: entry.windowKey,
      attemptCount: Number(entry.attemptCount) || 2,
      skippedDuplicateCount: Math.max(0, (Number(entry.attemptCount) || 2) - 1),
      recoveredExpiredLease: false,
      downstreamIdempotencyKey: entry.downstreamIdempotencyKey,
      itemId: entry.itemId,
      statusLabel: entry.status,
      recordedAtMs: entry.updatedAtMs,
      detail: `Item ${entry.itemId} encountered ${entry.attemptCount} execution attempts under stable downstream key ${entry.downstreamIdempotencyKey}.`,
    });
  }

  return items.sort((a, b) => b.recordedAtMs - a.recordedAtMs);
}

export type MaterialChangeCategory =
  | 'deadline'
  | 'compensation'
  | 'eligibility'
  | 'application_links'
  | 'closure_and_listing';

export function classifyMaterialChangeField(
  field: DurableMaterialChangeEntry['field']
): MaterialChangeCategory {
  switch (field) {
    case 'deadline':
    case 'assessmentDate':
      return 'deadline';
    case 'compensation':
    case 'applicationFee':
      return 'compensation';
    case 'eligibility':
    case 'experience':
      return 'eligibility';
    case 'applicationUrl':
    case 'officialUrl':
      return 'application_links';
    case 'location':
    case 'workMode':
    case 'category':
    case 'title':
    case 'summary':
    default:
      return 'closure_and_listing';
  }
}

export function formatMaterialChangeCategoryLabel(
  category: MaterialChangeCategory
): string {
  switch (category) {
    case 'deadline':
      return 'Deadlines & Dates';
    case 'compensation':
      return 'Compensation & Fees';
    case 'eligibility':
      return 'Eligibility';
    case 'application_links':
      return 'Application & Official Links';
    case 'closure_and_listing':
      return 'Closure & Listing Notices';
  }
}

export function formatMaterialChangeFieldLabel(
  field: DurableMaterialChangeEntry['field']
): string {
  switch (field) {
    case 'deadline':
      return 'Deadline';
    case 'assessmentDate':
      return 'Assessment Date';
    case 'applicationFee':
      return 'Application Fee';
    case 'compensation':
      return 'Compensation';
    case 'eligibility':
      return 'Eligibility';
    case 'experience':
      return 'Experience Requirement';
    case 'location':
      return 'Location';
    case 'workMode':
      return 'Work Mode';
    case 'category':
      return 'Category';
    case 'applicationUrl':
      return 'Application Link';
    case 'officialUrl':
      return 'Official Link';
    case 'title':
      return 'Title / Notice';
    case 'summary':
      return 'Summary / Closure Notice';
  }
}

const CLOSURE_SIGNAL_REGEX =
  /\b(closed|closing|withdrawn|cancelled|canceled|expired|ended|paused|no longer accepting|applications?\s+closed)\b/i;

export interface MaterialChangeMonitoringItem {
  stagingId: string;
  targetOpportunityId: string | null;
  title: string;
  organization: string;
  sourceId: string;
  sourceName: string;
  canonicalUrl: string;
  status: DurableIngestionStagingItem['status'];
  createdAt: string;
  categories: MaterialChangeCategory[];
  highestSeverity: 'critical' | 'high' | 'medium';
  hasClosureSignal: boolean;
  changes: DurableMaterialChangeEntry[];
}

export function buildMaterialChangeRecords(
  stagingItems: DurableIngestionStagingItem[]
): MaterialChangeMonitoringItem[] {
  const results: MaterialChangeMonitoringItem[] = [];

  for (const item of stagingItems) {
    const changes = Array.isArray(item.materialChanges) ? item.materialChanges : [];
    if (item.proposalKind !== 'material_change_proposal' && changes.length === 0) {
      continue;
    }

    const categorySet = new Set<MaterialChangeCategory>();
    let highestSeverity: 'critical' | 'high' | 'medium' = 'medium';
    let hasClosureSignal = false;

    for (const change of changes) {
      categorySet.add(classifyMaterialChangeField(change.field));
      if (change.severity === 'critical') {
        highestSeverity = 'critical';
      } else if (change.severity === 'high' && highestSeverity !== 'critical') {
        highestSeverity = 'high';
      }
      if (CLOSURE_SIGNAL_REGEX.test(`${change.proposedValue} ${item.proposedOpportunity?.title || ''}`)) {
        hasClosureSignal = true;
        categorySet.add('closure_and_listing');
      }
    }

    if (categorySet.size === 0) {
      categorySet.add('closure_and_listing');
    }

    results.push({
      stagingId: item.id,
      targetOpportunityId: item.targetOpportunityId || item.validation?.matchedOpportunityId || null,
      title: item.proposedOpportunity?.title || item.id,
      organization: item.proposedOpportunity?.organization || item.sourceName,
      sourceId: item.sourceId,
      sourceName: item.sourceName,
      canonicalUrl: item.canonicalUrl,
      status: item.status,
      createdAt: item.createdAt,
      categories: Array.from(categorySet),
      highestSeverity,
      hasClosureSignal,
      changes,
    });
  }

  return results.sort((a, b) => {
    const severityOrder = { critical: 0, high: 1, medium: 2 };
    const statusOrder = { pending_review: 0, approved_published: 1, rejected: 2, superseded: 3 };
    const stDiff = (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9);
    if (stDiff !== 0) return stDiff;
    const sevDiff = severityOrder[a.highestSeverity] - severityOrder[b.highestSeverity];
    if (sevDiff !== 0) return sevDiff;
    return Date.parse(b.createdAt || '') - Date.parse(a.createdAt || '');
  });
}

export function filterMaterialChangeRecords(
  items: MaterialChangeMonitoringItem[],
  query: string,
  categoryFilter: 'all' | MaterialChangeCategory,
  statusFilter: 'all' | DurableIngestionStagingItem['status']
): MaterialChangeMonitoringItem[] {
  const normalizedQuery = query.trim().toLowerCase();
  return items.filter((item) => {
    if (categoryFilter !== 'all' && !item.categories.includes(categoryFilter)) {
      return false;
    }
    if (statusFilter !== 'all' && item.status !== statusFilter) {
      return false;
    }
    if (!normalizedQuery) return true;
    const haystacks = [
      item.stagingId,
      item.targetOpportunityId || '',
      item.title,
      item.organization,
      item.sourceName,
      item.canonicalUrl,
      ...item.changes.flatMap((c) => [c.field, c.previousValue, c.proposedValue]),
    ];
    return haystacks.some((value) =>
      String(value || '').toLowerCase().includes(normalizedQuery)
    );
  });
}

export interface MonitoringOverviewCounts {
  ingestionRunsCount: number | null;
  ingestionRunsWithFailures: number | null;
  workerRunsCount: number | null;
  activeLeasesCount: number | null;
  openDeadLettersCount: number | null;
  staleOrFailingSourcesCount: number | null;
  duplicateOpportunityCount: number | null;
  duplicateWorkerCount: number | null;
  pendingMaterialChangesCount: number | null;
}

export function computeMonitoringOverviewCounts(params: {
  sourcesAvailable: boolean;
  ingestionAvailable: boolean;
  workersAvailable: boolean;
  ingestionRuns: DurableIngestionRunRecord[];
  workerRuns: DurableWorkerRunDocument[];
  activeLeases: DurableWorkerActiveLeaseDocument[];
  deadLetters: DurableWorkerDeadLetterDocument[];
  freshnessRows: SourceFreshnessRow[];
  duplicateOpportunities: DuplicateOpportunityRecordItem[];
  duplicateWorkerExecutions: DuplicateWorkerExecutionItem[];
  materialChanges: MaterialChangeMonitoringItem[];
}): MonitoringOverviewCounts {
  return {
    ingestionRunsCount: params.ingestionAvailable ? params.ingestionRuns.length : null,
    ingestionRunsWithFailures: params.ingestionAvailable
      ? params.ingestionRuns.filter((r) => (Number(r.sourcesFailed) || 0) > 0).length
      : null,
    workerRunsCount: params.workersAvailable ? params.workerRuns.length : null,
    activeLeasesCount: params.workersAvailable ? params.activeLeases.length : null,
    openDeadLettersCount: params.workersAvailable
      ? params.deadLetters.filter((d) => getDeadLetterRecoveryStatus(d) === 'open').length
      : null,
    staleOrFailingSourcesCount: params.sourcesAvailable
      ? params.freshnessRows.filter(
          (row) =>
            row.freshnessClassification === 'stale' ||
            row.freshnessClassification === 'failing' ||
            row.freshnessClassification === 'in_backoff'
        ).length
      : null,
    duplicateOpportunityCount: params.ingestionAvailable
      ? params.duplicateOpportunities.length
      : null,
    duplicateWorkerCount: params.workersAvailable
      ? params.duplicateWorkerExecutions.length
      : null,
    pendingMaterialChangesCount: params.ingestionAvailable
      ? params.materialChanges.filter((m) => m.status === 'pending_review').length
      : null,
  };
}

export function buildWorkerCheckpointMap(
  checkpoints: DurableWorkerCheckpointDocument[]
): Record<string, DurableWorkerCheckpointDocument> {
  const map: Record<string, DurableWorkerCheckpointDocument> = {};
  for (const cp of checkpoints) {
    map[cp.jobName] = cp;
  }
  return map;
}
