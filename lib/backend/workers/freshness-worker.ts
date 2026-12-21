/**
 * MaukaLoop — Automated Deadline & Source-Freshness Workers (Prompt 18, Part 8)
 *
 * Implements:
 * 1. Canonical 11-Field Opportunity Freshness Model (8.1).
 * 2. Controlled 7-State Freshness Classification (8.2):
 *    - `Fresh`
 *    - `Due for verification`
 *    - `Stale`
 *    - `Source unavailable`
 *    - `Deadline needs confirmation`
 *    - `Expired`
 *    - `Manual review required`
 * 3. All 10 Scheduled Worker Jobs (8.3) with job execution logs, idempotency keys per scheduled
 *    window, bounded retries, dead-letter handling, concurrency locks, and batch checkpointing.
 * 4. Strict Safe Opportunity Update Rule (8.4):
 *    - Workers NEVER silently mutate published `eligibility`, `deadline`, `compensation`,
 *      `applicationUrl`, or `lifecycleStatus: 'Published'` when external source content changes.
 *    - Instead, workers update only source-check metadata, flag `freshnessStatus: 'Manual review required'`,
 *      and enqueue a human Moderation Review Task.
 * 5. Recurring Opportunity Cycle Separation:
 *    - Separates historical expired cycles (e.g., 2026) from newly staged cycle drafts (e.g., 2027)
 *      without overwriting historical student application references.
 */

import { OpportunityRecord } from '@/lib/opportunities-data';

// ============================================================================
// 1. OPPORTUNITY FRESHNESS MODEL & CLASSIFICATIONS (PART 8.1 & 8.2)
// ============================================================================

export const FRESHNESS_CLASSIFICATIONS = [
  'Fresh',
  'Due for verification',
  'Stale',
  'Source unavailable',
  'Deadline needs confirmation',
  'Expired',
  'Manual review required',
] as const;

export type FreshnessClassification = (typeof FRESHNESS_CLASSIFICATIONS)[number];

export type VerificationMethodType =
  | 'moderator_manual_verification'
  | 'official_partner_submission'
  | 'scheduled_http_head_probe'
  | 'scheduled_content_hash_check';

export type OpportunityDeadlineStatus =
  | 'open'
  | 'closing_soon'
  | 'rolling_unconfirmed'
  | 'expired';

/**
 * Canonical 11-Field Opportunity Freshness Metadata (Prompt 18, Part 8.1)
 */
export interface OpportunityFreshnessMetadata {
  lastVerifiedAt: string;
  verifiedByUid: string;
  verificationMethod: VerificationMethodType;
  sourceUrl: string;
  sourceLastCheckedAt: string | null;
  sourceHttpStatus: number | null;
  sourceContentHash: string | null;
  freshnessStatus: FreshnessClassification;
  staleReason: string | null;
  nextVerificationDueAt: string;
  deadlineStatus: OpportunityDeadlineStatus;
}

export interface ModerationEscalationTask {
  taskId: string;
  opportunityId: string;
  opportunityTitle: string;
  createdAtIso: string;
  triggerType:
    | 'SOURCE_CONTENT_CHANGED'
    | 'SOURCE_POLICY_REVIEW_REQUIRED'
    | 'SOURCE_UNAVAILABLE_404_OR_5XX'
    | 'STALE_LISTING_THRESHOLD_EXCEEDED'
    | 'DEADLINE_NEEDS_CONFIRMATION'
    | 'OVERDUE_MODERATION_SLA';
  detectedPreviousHash?: string | null;
  detectedNewHash?: string | null;
  httpStatus?: number | null;
  summary: string;
  status: 'open_for_human_review' | 'resolved';
}

// ============================================================================
// 2. DETERMINISTIC FRESHNESS EVALUATION ENGINE (PART 8.1 & 8.2)
// ============================================================================

export const DEFAULT_FRESHNESS_DUE_DAYS = 14;
export const DEFAULT_STALE_THRESHOLD_DAYS = 30;

/**
 * Evaluates and classifies an opportunity's freshness state without mutating
 * any editorial or public eligibility/deadline/compensation fields.
 */
export function evaluateOpportunityFreshness(params: {
  opportunity: Pick<
    OpportunityRecord,
    | 'id'
    | 'title'
    | 'deadline'
    | 'deadlineType'
    | 'lastChecked'
    | 'officialUrl'
    | 'lastVerifiedAt'
    | 'applicationUrl'
  >;
  existingFreshness?: Partial<OpportunityFreshnessMetadata>;
  latestProbe?: {
    checkedAtIso: string;
    httpStatus: number | null;
    contentHash: string | null;
    networkError?: string | null;
  };
  nowMs?: number;
  freshnessDueDays?: number;
  staleThresholdDays?: number;
  closingSoonWindowDays?: number;
}): {
  metadata: OpportunityFreshnessMetadata;
  createdModerationTask: ModerationEscalationTask | null;
} {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const dueDays = params.freshnessDueDays ?? DEFAULT_FRESHNESS_DUE_DAYS;
  const staleDays = params.staleThresholdDays ?? DEFAULT_STALE_THRESHOLD_DAYS;
  const closingSoonDays = Math.min(
    30,
    Math.max(1, params.closingSoonWindowDays ?? 7)
  );

  const lastVerifiedAt =
    params.existingFreshness?.lastVerifiedAt ||
    params.opportunity.lastVerifiedAt ||
    params.opportunity.lastChecked ||
    nowIso;
  const lastVerifiedMs = Date.parse(lastVerifiedAt) || nowMs;
  const ageDays = Math.max(0, (nowMs - lastVerifiedMs) / (1000 * 60 * 60 * 24));

  const nextVerificationDueAt = new Date(
    lastVerifiedMs + dueDays * 24 * 60 * 60 * 1000
  ).toISOString();

  // Evaluate deadline status
  const deadlineMs = Date.parse(params.opportunity.deadline);
  let deadlineStatus: OpportunityDeadlineStatus = 'open';
  const hasValidDeadline = Number.isFinite(deadlineMs);

  if (hasValidDeadline && deadlineMs < nowMs) {
    deadlineStatus = 'expired';
  } else if (
    hasValidDeadline &&
    deadlineMs - nowMs <= closingSoonDays * 24 * 60 * 60 * 1000
  ) {
    deadlineStatus = 'closing_soon';
  } else if (
    params.opportunity.deadlineType === 'Rolling applications' &&
    ageDays >= dueDays
  ) {
    deadlineStatus = 'rolling_unconfirmed';
  }

  const prevHash = params.existingFreshness?.sourceContentHash ?? null;
  const probe = params.latestProbe;

  const sourceLastCheckedAt =
    probe?.checkedAtIso ??
    params.existingFreshness?.sourceLastCheckedAt ??
    null;
  const sourceHttpStatus =
    probe !== undefined
      ? probe.httpStatus
      : (params.existingFreshness?.sourceHttpStatus ?? null);
  const sourceContentHash =
    probe?.contentHash ?? params.existingFreshness?.sourceContentHash ?? null;

  let freshnessStatus: FreshnessClassification = 'Fresh';
  let staleReason: string | null = null;
  let createdModerationTask: ModerationEscalationTask | null = null;

  // Priority 1: Expired deadline
  if (deadlineStatus === 'expired') {
    freshnessStatus = 'Expired';
    staleReason = `Official application deadline (${params.opportunity.deadline}) has passed.`;
  }
  // Priority 2: Source probe detected material content hash change -> Manual review required (NEVER auto-mutate published fields)
  else if (
    probe &&
    prevHash &&
    probe.contentHash &&
    probe.contentHash !== prevHash
  ) {
    freshnessStatus = 'Manual review required';
    staleReason = `Upstream source content hash changed (${prevHash} -> ${probe.contentHash}). Human moderator verification required before any public field updates.`;
    createdModerationTask = {
      taskId: `mod_task_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
      opportunityId: params.opportunity.id,
      opportunityTitle: params.opportunity.title,
      createdAtIso: nowIso,
      triggerType: 'SOURCE_CONTENT_CHANGED',
      detectedPreviousHash: prevHash,
      detectedNewHash: probe.contentHash,
      httpStatus: probe.httpStatus,
      summary: staleReason,
      status: 'open_for_human_review',
    };
  }
  // Priority 3: Source HTTP failure (404, 410, 5xx, or timeout/network error)
  else if (
    probe &&
    (probe.networkError ||
      probe.httpStatus === null ||
      probe.httpStatus >= 400)
  ) {
    freshnessStatus = 'Source unavailable';
    staleReason = probe.networkError
      ? `Official source URL check failed: ${probe.networkError}`
      : `Official source URL returned HTTP ${probe.httpStatus}.`;
    createdModerationTask = {
      taskId: `mod_task_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
      opportunityId: params.opportunity.id,
      opportunityTitle: params.opportunity.title,
      createdAtIso: nowIso,
      triggerType: 'SOURCE_UNAVAILABLE_404_OR_5XX',
      httpStatus: probe.httpStatus,
      summary: staleReason,
      status: 'open_for_human_review',
    };
  }
  // Priority 4: Rolling or unconfirmed deadline needing confirmation
  else if (deadlineStatus === 'rolling_unconfirmed') {
    freshnessStatus = 'Deadline needs confirmation';
    staleReason =
      'Rolling deadline has not been re-confirmed within the verification window.';
  }
  // Priority 5: Stale listing exceeding stale threshold
  else if (ageDays >= staleDays) {
    freshnessStatus = 'Stale';
    staleReason = `Listing has not been human-verified in ${Math.floor(ageDays)} days (threshold: ${staleDays} days).`;
  }
  // Priority 6: Due for verification
  else if (ageDays >= dueDays) {
    freshnessStatus = 'Due for verification';
    staleReason = `Routine verification due (${Math.floor(ageDays)} days since last check).`;
  }

  const metadata: OpportunityFreshnessMetadata = {
    lastVerifiedAt,
    verifiedByUid:
      params.existingFreshness?.verifiedByUid || 'curator_editorial_team',
    verificationMethod:
      params.existingFreshness?.verificationMethod ||
      'moderator_manual_verification',
    sourceUrl: params.opportunity.applicationUrl || params.opportunity.officialUrl,
    sourceLastCheckedAt,
    sourceHttpStatus,
    sourceContentHash,
    freshnessStatus,
    staleReason,
    nextVerificationDueAt,
    deadlineStatus,
  };

  return { metadata, createdModerationTask };
}

/**
 * Enforces the Safe Opportunity Update Invariant (Prompt 18, Part 8.4):
 * When a background worker inspects an opportunity and detects external source changes,
 * it returns a copy where ONLY freshness metadata is attached—guaranteeing that
 * `title`, `eligibleStages`, `deadline`, `compensation`, `officialUrl`, and
 * `verificationStatus` remain 100% untouched until a human moderator approves changes.
 */
export function applySafeWorkerSourceCheckResult(params: {
  publishedOpportunity: OpportunityRecord;
  existingFreshness?: Partial<OpportunityFreshnessMetadata>;
  probeResult: {
    checkedAtIso: string;
    httpStatus: number | null;
    contentHash: string | null;
    untrustedScrapedHeadlineOrDeadline?: string; // Explicitly ignored!
    networkError?: string | null;
  };
  nowMs?: number;
}): {
  opportunityPreserved: OpportunityRecord;
  freshness: OpportunityFreshnessMetadata;
  moderationTask: ModerationEscalationTask | null;
  publicFieldsMutated: false;
} {
  const { metadata, createdModerationTask } = evaluateOpportunityFreshness({
    opportunity: params.publishedOpportunity,
    existingFreshness: params.existingFreshness,
    latestProbe: {
      checkedAtIso: params.probeResult.checkedAtIso,
      httpStatus: params.probeResult.httpStatus,
      contentHash: params.probeResult.contentHash,
      networkError: params.probeResult.networkError,
    },
    nowMs: params.nowMs,
  });

  // Return a shallow clone of publishedOpportunity without mutating any public field
  return {
    opportunityPreserved: { ...params.publishedOpportunity },
    freshness: metadata,
    moderationTask: createdModerationTask,
    publicFieldsMutated: false,
  };
}

/**
 * Recurring Opportunity Cycle Separation (Prompt 18, Part 8.4):
 * Creates a distinct new-cycle draft (e.g., 2027 cycle) from a historical opportunity
 * without overwriting the historical record or breaking student tracked applications.
 */
export function stageNewRecurringCycleDraft(params: {
  historicalOpportunity: OpportunityRecord;
  newCycleYear: number;
  newDeadlineDateIso: string;
  stagedByUid: string;
}): {
  historicalRecordUnchanged: OpportunityRecord;
  newCycleDraft: OpportunityRecord & {
    parentProgramSeriesId: string;
    cycleYear: number;
    lifecycleStatus: 'Draft';
    stagedByUid: string;
  };
} {
  const seriesId = `series_${params.historicalOpportunity.id.replace(/[-_]\d{4}$/, '')}`;
  const newId = `${params.historicalOpportunity.id}-${params.newCycleYear}`;

  return {
    historicalRecordUnchanged: { ...params.historicalOpportunity },
    newCycleDraft: {
      ...params.historicalOpportunity,
      id: newId,
      title: `${params.historicalOpportunity.title.replace(/\b20\d{2}\b/g, '').trim()} ${params.newCycleYear}`,
      deadline: params.newDeadlineDateIso,
      parentProgramSeriesId: seriesId,
      cycleYear: params.newCycleYear,
      status: 'pending_review',
      lifecycleState: 'needs_review',
      verificationStatus: 'needs_review',
      lastVerifiedAt: undefined,
      verifiedBy: undefined,
      verificationMethod: undefined,
      verificationNotes: undefined,
      materialChangePending: undefined,
      lifecycleStatus: 'Draft',
      stagedByUid: params.stagedByUid,
    },
  };
}

// ============================================================================
// 3. SCHEDULED WORKER ORCHESTRATION & RELIABILITY ENGINE (PART 8.3 & 8.4)
// ============================================================================

export const SCHEDULED_WORKER_JOB_NAMES = [
  'upcoming_deadline_check',
  'expired_opportunity_detection',
  'source_availability_check',
  'source_content_change_detection',
  'stale_listing_identification',
  'organization_verification_reminders',
  'moderation_queue_escalation',
  'expired_temp_records_cleanup',
  'notification_outbox_retry',
  'analytics_aggregation',
] as const;

export type ScheduledWorkerJobName =
  (typeof SCHEDULED_WORKER_JOB_NAMES)[number];

export interface WorkerItemResult {
  itemId: string;
  outcome: 'succeeded' | 'flagged_for_review' | 'failed_isolated';
  detail: string;
}

export interface WorkerExecutionLog {
  jobExecutionId: string;
  jobName: ScheduledWorkerJobName;
  idempotencyWindowKey: string;
  status: 'completed' | 'completed_with_partial_failures' | 'replayed_idempotent' | 'dead_letter';
  startedAtIso: string;
  completedAtIso: string;
  batchSizeLimit: number;
  processedCount: number;
  succeededCount: number;
  failedCount: number;
  checkpointCursor: string | null;
  itemResults: WorkerItemResult[];
  moderationTasksCreated: ModerationEscalationTask[];
}

export interface WorkerDeadLetterRecord {
  deadLetterId: string;
  jobName: ScheduledWorkerJobName;
  idempotencyWindowKey: string;
  failedItemId: string;
  attemptsExhausted: number;
  errorReason: string;
  recordedAtIso: string;
}

const activeWorkerLocks = new Set<ScheduledWorkerJobName>();
const workerExecutionHistory = new Map<string, WorkerExecutionLog>(); // composite idempotency key -> log
const workerDeadLetterQueue: WorkerDeadLetterRecord[] = [];
const moderationEscalationTasks: ModerationEscalationTask[] = [];

/**
 * Executes a scheduled background job with:
 * - Concurrency lock per `jobName`
 * - Windowed idempotency (`jobName::idempotencyWindowKey`)
 * - Batch size limit and checkpoint cursor tracking
 * - Per-item error isolation (one failing item never crashes the batch)
 * - Dead-letter recording when item retries are exhausted
 *
 * ISOLATION BOUNDARY (Prompt 01B.07C):
 * This in-memory runner is retained strictly for isolated local simulation and
 * deterministic unit tests. Production worker execution MUST use
 * `runDurableWorkerJob()` in `lib/backend/workers/durable-worker-engine.ts`.
 */
export function runScheduledWorkerJob<TItem extends { id: string }>(params: {
  jobName: ScheduledWorkerJobName;
  idempotencyWindowKey: string;
  items: TItem[];
  batchSizeLimit?: number;
  startCursor?: string | null;
  maxItemRetries?: number;
  /** Explicit opt-in required if ever invoked in a production NODE_ENV simulation. */
  allowInMemorySimulation?: boolean;
  processItem: (
    item: TItem,
    attempt: number
  ) => {
    outcome: 'succeeded' | 'flagged_for_review';
    detail: string;
    moderationTask?: ModerationEscalationTask | null;
  };
  nowMs?: number;
}):
  | { ok: true; executionLog: WorkerExecutionLog }
  | { ok: false; errorCode: 'CONCURRENCY_LOCKED'; message: string } {
  if (process.env.NODE_ENV === 'production' && !params.allowInMemorySimulation) {
    throw new Error(
      'In-memory runScheduledWorkerJob is disabled in production. Use runDurableWorkerJob() backed by Firestore.'
    );
  }

  const nowMs = params.nowMs ?? Date.now();
  const startedAtIso = new Date(nowMs).toISOString();
  const compositeKey = `${params.jobName}::${params.idempotencyWindowKey.trim()}`;

  // 1. Idempotency check for this scheduled window
  const existingExecution = workerExecutionHistory.get(compositeKey);
  if (existingExecution) {
    return {
      ok: true,
      executionLog: {
        ...existingExecution,
        status: 'replayed_idempotent',
      },
    };
  }

  // 2. Concurrency lock check
  if (activeWorkerLocks.has(params.jobName)) {
    return {
      ok: false,
      errorCode: 'CONCURRENCY_LOCKED',
      message: `Scheduled worker "${params.jobName}" is already running.`,
    };
  }

  activeWorkerLocks.add(params.jobName);

  try {
    const batchLimit = Math.max(1, params.batchSizeLimit ?? 50);
    const maxItemRetries = Math.max(1, params.maxItemRetries ?? 2);

    let startIndex = 0;
    if (params.startCursor) {
      const idx = params.items.findIndex((i) => i.id === params.startCursor);
      if (idx >= 0) startIndex = idx + 1;
    }

    const batchSlice = params.items.slice(startIndex, startIndex + batchLimit);
    const itemResults: WorkerItemResult[] = [];
    const createdTasks: ModerationEscalationTask[] = [];
    let succeededCount = 0;
    let failedCount = 0;
    let lastProcessedId: string | null = null;

    for (const item of batchSlice) {
      lastProcessedId = item.id;
      let itemHandled = false;
      let lastErrorMsg = '';

      for (let attempt = 1; attempt <= maxItemRetries; attempt++) {
        try {
          const res = params.processItem(item, attempt);
          itemResults.push({
            itemId: item.id,
            outcome: res.outcome,
            detail: res.detail,
          });
          if (res.moderationTask) {
            createdTasks.push(res.moderationTask);
            moderationEscalationTasks.unshift(res.moderationTask);
          }
          succeededCount++;
          itemHandled = true;
          break;
        } catch (err) {
          lastErrorMsg =
            err instanceof Error ? err.message : 'Unexpected worker item error';
        }
      }

      if (!itemHandled) {
        failedCount++;
        itemResults.push({
          itemId: item.id,
          outcome: 'failed_isolated',
          detail: `Isolated failure after ${maxItemRetries} attempt(s): ${lastErrorMsg}`,
        });
        workerDeadLetterQueue.unshift({
          deadLetterId: `dlq_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
          jobName: params.jobName,
          idempotencyWindowKey: params.idempotencyWindowKey,
          failedItemId: item.id,
          attemptsExhausted: maxItemRetries,
          errorReason: lastErrorMsg,
          recordedAtIso: new Date(nowMs).toISOString(),
        });
      }
    }

    const hasMoreItems = startIndex + batchLimit < params.items.length;
    const checkpointCursor = hasMoreItems ? lastProcessedId : null;

    const executionLog: WorkerExecutionLog = {
      jobExecutionId: `job_${params.jobName}_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
      jobName: params.jobName,
      idempotencyWindowKey: params.idempotencyWindowKey,
      status:
        failedCount === 0
          ? 'completed'
          : succeededCount > 0
            ? 'completed_with_partial_failures'
            : 'dead_letter',
      startedAtIso,
      completedAtIso: new Date().toISOString(),
      batchSizeLimit: batchLimit,
      processedCount: batchSlice.length,
      succeededCount,
      failedCount,
      checkpointCursor,
      itemResults,
      moderationTasksCreated: createdTasks,
    };

    workerExecutionHistory.set(compositeKey, executionLog);

    return { ok: true, executionLog };
  } finally {
    activeWorkerLocks.delete(params.jobName);
  }
}

export function listWorkerExecutionLogs(): WorkerExecutionLog[] {
  return Array.from(workerExecutionHistory.values());
}

export function listWorkerDeadLetterQueue(): WorkerDeadLetterRecord[] {
  return [...workerDeadLetterQueue];
}

export function listModerationEscalationTasks(): ModerationEscalationTask[] {
  return [...moderationEscalationTasks];
}

export function resetWorkerStateForTests(): void {
  activeWorkerLocks.clear();
  workerExecutionHistory.clear();
  workerDeadLetterQueue.length = 0;
  moderationEscalationTasks.length = 0;
}

export {
  computeProximityVerificationSchedule,
  DEFAULT_VERIFICATION_SCHEDULE_POLICY,
  type VerificationSchedulePolicy,
  type OpportunityVerificationTrackingState,
} from '@/lib/ingestion/verification-engine';
