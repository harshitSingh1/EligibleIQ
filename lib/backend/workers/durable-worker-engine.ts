/**
 * EligibleIQ — Durable Background Worker Execution, Idempotency & Recovery Engine (Prompt 01B.07C)
 *
 * Replaces in-memory worker locks, execution logs, checkpoints, and dead-letter queues
 * with authoritative Firestore transactional persistence:
 *   - `/workerRuns/{lease_<job> | run_<sha256(job:windowKey)>}` — Transactional leases & run records
 *   - `/workerItemIdempotency/{item_<sha256(job:windowKey:itemId)>}` — Item-level idempotency ledger
 *   - `/workerCheckpoints/{jobName}` — Resumable job checkpoints
 *   - `/workerDeadLetters/{dlq_<sha256(job:windowKey:itemId)>}` — Durable dead-letter queue
 *   - `/moderationEscalationTasks/{taskId}` — Private human moderation tasks (never auto-mutates public data)
 *
 * Key Guarantees & Honest Distributed-Systems Semantics:
 * - Every durable mutation (item result, checkpoint advance, DLQ write, run finalization) is
 *   fenced INSIDE the same Firestore transaction via `assertActiveWorkerLeaseInTransaction`.
 * - Expired or replaced workers fail closed with `WorkerFenceViolationError` and cannot mutate
 *   state, advance checkpoints, or mark jobs complete.
 * - Leases coordinate at-least-once execution (NOT magical exactly-once delivery); every item
 *   handler receives a deterministic `downstreamIdempotencyKey` for safe downstream deduplication.
 * - Partial batches remain in `status: 'partial'` with a persisted `checkpointCursor` and are
 *   NEVER falsely marked `'completed'`.
 * - Missing Firestore configuration fails closed with `503 EXTERNAL_PROVIDER_UNCONFIGURED`
 *   (zero silent fallback to in-memory state).
 */

import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import type { ApiErrorCode } from '@/lib/backend/core/api-utils';
import {
  SCHEDULED_WORKER_JOB_NAMES,
  type ModerationEscalationTask,
  type ScheduledWorkerJobName,
} from '@/lib/backend/workers/freshness-worker';
import {
  WORKER_RUNS_COLLECTION,
  WorkerFenceViolationError,
  type WorkerLease,
  acquireWorkerLease,
  assertActiveWorkerLeaseInTransaction,
  computeWorkerRunDocId,
  finishWorkerLease,
  renewWorkerLease,
  runRef,
} from '@/lib/backend/workers/durable-worker-lease';

export const WORKER_ITEM_IDEMPOTENCY_COLLECTION = 'workerItemIdempotency';
export const WORKER_DEAD_LETTERS_COLLECTION = 'workerDeadLetters';
export const WORKER_CHECKPOINTS_COLLECTION = 'workerCheckpoints';
export const MODERATION_ESCALATION_TASKS_COLLECTION = 'moderationEscalationTasks';

const MAX_BATCH_SIZE_LIMIT = 100;
const MAX_ITEM_ATTEMPTS_CAP = 5;
const WINDOW_KEY_REGEX = /^[A-Za-z0-9_-]{1,96}$/;

export type WorkerFailureCategory =
  | 'transient_network'
  | 'rate_limited'
  | 'upstream_5xx'
  | 'persistence_error'
  | 'validation_error'
  | 'permission_denied'
  | 'permanent_4xx'
  | 'fence_lost'
  | 'unknown_error';

export class DurableWorkerStorageError extends Error {
  constructor(
    public readonly code: ApiErrorCode,
    message: string,
    public readonly statusCode = 500
  ) {
    super(message);
    this.name = 'DurableWorkerStorageError';
  }
}

export class WorkerItemProcessingError extends Error {
  constructor(
    message: string,
    public readonly failureCategory: WorkerFailureCategory,
    public readonly retryEligible: boolean
  ) {
    super(message);
    this.name = 'WorkerItemProcessingError';
  }
}

export interface DurableWorkerRunDocument {
  id: string;
  kind: 'run';
  job: ScheduledWorkerJobName;
  jobName: ScheduledWorkerJobName;
  windowKey: string;
  token: string;
  status: 'running' | 'partial' | 'completed' | 'failed';
  attemptCount: number;
  startedAtMs: number;
  lastAttemptStartedAtMs: number;
  finishedAtMs?: number | null;
  leaseExpiresAtMs: number;
  recoveredExpiredLease: boolean;
  batchSizeLimit: number;
  processedCount: number;
  succeededCount: number;
  failedCount: number;
  deadLetteredCount: number;
  skippedDuplicateCount: number;
  checkpointCursor: string | null;
  hasMoreItems: boolean;
  retryEligible: boolean;
  nextRetryAtMs: number | null;
  failureCategory: WorkerFailureCategory | null;
  lastErrorMessage: string | null;
  updatedAtMs: number;
}

export interface DurableWorkerItemIdempotencyDocument {
  id: string;
  jobName: ScheduledWorkerJobName;
  windowKey: string;
  itemId: string;
  downstreamIdempotencyKey: string;
  status: 'succeeded' | 'flagged_for_review' | 'retry_pending' | 'dead_lettered';
  attemptCount: number;
  detail: string;
  failureCategory: WorkerFailureCategory | null;
  retryEligible: boolean;
  nextRetryAtMs: number | null;
  lastErrorMessage: string | null;
  lastLeaseToken: string;
  firstAttemptAtMs: number;
  updatedAtMs: number;
  completedAtMs: number | null;
}

export type WorkerDeadLetterRecoveryStatus =
  | 'open'
  | 'requeued_for_next_window'
  | 'acknowledged';

export interface DurableWorkerDeadLetterDocument {
  deadLetterId: string;
  jobName: ScheduledWorkerJobName;
  windowKey: string;
  runDocId: string;
  failedItemId: string;
  downstreamIdempotencyKey: string;
  attemptsExhausted: number;
  failureCategory: WorkerFailureCategory;
  retryEligible: boolean;
  errorReason: string;
  lastLeaseToken: string;
  recordedAtMs: number;
  recordedAtIso: string;
  recoveryStatus?: WorkerDeadLetterRecoveryStatus;
  recoveryReason?: string | null;
  recoveredByUid?: string | null;
  recoveredByEmail?: string | null;
  recoveredAtIso?: string | null;
  recoveryAuditEventId?: string | null;
}

export interface DurableWorkerActiveLeaseDocument {
  job: ScheduledWorkerJobName;
  windowKey: string;
  token: string;
  expiresAtMs: number;
  acquiredAtMs?: number;
  renewedAtMs?: number;
  kind: 'lease';
}

export interface DurableWorkerCheckpointDocument {
  jobName: ScheduledWorkerJobName;
  lastWindowKey: string;
  cursor: string | null;
  hasMoreItems: boolean;
  lastRunDocId: string;
  lastLeaseToken: string;
  updatedAtMs: number;
  updatedAtIso: string;
}

export interface DurableWorkerProcessContext {
  jobName: ScheduledWorkerJobName;
  windowKey: string;
  attempt: number;
  downstreamIdempotencyKey: string;
  lease: WorkerLease;
}

export interface DurableWorkerItemOutcome {
  outcome: 'succeeded' | 'flagged_for_review';
  detail: string;
  moderationTask?: ModerationEscalationTask | null;
}

export interface RunDurableWorkerJobParams<TItem extends { id: string }> {
  db?: Firestore | null;
  jobName: ScheduledWorkerJobName;
  windowKey: string;
  items: TItem[];
  batchSizeLimit?: number;
  startCursor?: string | null;
  leaseTtlMs?: number;
  leaseRenewThresholdMs?: number;
  maxItemAttempts?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  jitterRatio?: number;
  /** Injectable clock for deterministic lease expiry / backoff testing. */
  nowMs?: () => number;
  /** Injectable PRNG [0, 1) for deterministic jitter testing. */
  randomFn?: () => number;
  /** Injectable delay hook for deterministic retry backoff verification without wall-clock sleeps. */
  sleepFn?: (delayMs: number) => Promise<void>;
  processItem: (
    item: TItem,
    ctx: DurableWorkerProcessContext
  ) => Promise<DurableWorkerItemOutcome> | DurableWorkerItemOutcome;
}

export type RunDurableWorkerJobResult =
  | {
      ok: true;
      state: 'completed' | 'partial' | 'already_completed';
      runDocId: string;
      leaseToken: string | null;
      recoveredExpiredLease: boolean;
      resumedFromCheckpoint: string | null;
      attemptCount: number;
      batchProcessedCount: number;
      batchSucceededCount: number;
      batchFailedCount: number;
      batchDeadLetteredCount: number;
      batchSkippedDuplicateCount: number;
      checkpointCursor: string | null;
      hasMoreItems: boolean;
      retryDelaysMs: number[];
      deadLetterIds: string[];
      moderationTaskIds: string[];
    }
  | {
      ok: false;
      state: 'busy' | 'fence_lost' | 'failed';
      errorCode: 'CONCURRENCY_LOCKED' | 'WORKER_LEASE_FENCED' | 'INTERNAL_SERVER_ERROR';
      message: string;
      runDocId: string;
    };

function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

function getDbOrThrow(dbOverride?: Firestore | null): Firestore {
  const db = dbOverride === undefined ? getFirebaseAdminFirestore() : dbOverride;
  if (!db) {
    throw new DurableWorkerStorageError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      'Authoritative Firestore worker storage is unavailable. In-memory fallback is prohibited in production.',
      503
    );
  }
  return db;
}

function stripUndefined<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

export function normalizeWorkerWindowKey(raw?: string | null, nowMs = Date.now()): string {
  const trimmed = (raw || '').trim();
  if (trimmed) {
    if (!WINDOW_KEY_REGEX.test(trimmed)) {
      throw new DurableWorkerStorageError(
        'VALIDATION_ERROR',
        'windowKey must match /^[A-Za-z0-9_-]{1,96}$/.',
        400
      );
    }
    return trimmed;
  }
  // Hourly ISO-safe deterministic window key e.g. 2026-12-09T16
  return new Date(nowMs).toISOString().slice(0, 13);
}

export function computeItemIdempotencyDocId(
  jobName: ScheduledWorkerJobName,
  windowKey: string,
  itemId: string
): string {
  return `item_${sha256Hex(`${jobName}:${windowKey}:${itemId}`).slice(0, 40)}`;
}

export function computeDownstreamIdempotencyKey(
  jobName: ScheduledWorkerJobName,
  windowKey: string,
  itemId: string
): string {
  return `ext_${sha256Hex(`eligibleiq:${jobName}:${windowKey}:${itemId}`).slice(0, 32)}`;
}

export function computeDeadLetterDocId(
  jobName: ScheduledWorkerJobName,
  windowKey: string,
  itemId: string
): string {
  return `dlq_${sha256Hex(`${jobName}:${windowKey}:${itemId}`).slice(0, 40)}`;
}

export function computeWorkerRetryBackoffMs(params: {
  attempt: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  jitterRatio?: number;
  randomFn?: () => number;
}): number {
  const attempt = Math.max(1, Math.floor(params.attempt));
  const base = Math.max(10, params.baseBackoffMs ?? 250);
  const cap = Math.max(base, params.maxBackoffMs ?? 30_000);
  const jitterRatio = Math.max(0, Math.min(params.jitterRatio ?? 0.25, 0.5));
  const rng = params.randomFn ?? Math.random;

  const exponential = Math.min(cap, base * Math.pow(2, attempt - 1));
  const clampedRand = Math.max(0, Math.min(1, rng()));
  const jitter = Math.round(exponential * jitterRatio * clampedRand);
  return Math.min(cap, Math.round(exponential + jitter));
}

export function classifyWorkerItemFailure(err: unknown): {
  category: WorkerFailureCategory;
  retryEligible: boolean;
  message: string;
} {
  if (err instanceof WorkerFenceViolationError) {
    return {
      category: 'fence_lost',
      retryEligible: false,
      message: err.message,
    };
  }
  if (err instanceof WorkerItemProcessingError) {
    return {
      category: err.failureCategory,
      retryEligible: err.retryEligible,
      message: err.message,
    };
  }
  const message = err instanceof Error ? err.message : 'Unexpected worker item failure';
  const lower = message.toLowerCase();

  if (lower.includes('429') || lower.includes('rate limit')) {
    return { category: 'rate_limited', retryEligible: true, message };
  }
  if (lower.includes('timeout') || lower.includes('econn') || lower.includes('network')) {
    return { category: 'transient_network', retryEligible: true, message };
  }
  if (lower.includes('500') || lower.includes('502') || lower.includes('503') || lower.includes('504')) {
    return { category: 'upstream_5xx', retryEligible: true, message };
  }
  if (lower.includes('firestore') || lower.includes('transaction') || lower.includes('aborted')) {
    return { category: 'persistence_error', retryEligible: true, message };
  }
  if (lower.includes('validation') || lower.includes('invalid') || lower.includes('malformed')) {
    return { category: 'validation_error', retryEligible: false, message };
  }
  if (lower.includes('forbidden') || lower.includes('unauthorized') || lower.includes('403') || lower.includes('401')) {
    return { category: 'permission_denied', retryEligible: false, message };
  }
  if (lower.includes('400') || lower.includes('404') || lower.includes('410')) {
    return { category: 'permanent_4xx', retryEligible: false, message };
  }

  return { category: 'unknown_error', retryEligible: true, message };
}

/**
 * Executes a scheduled background worker job durably against Firestore using
 * transactional leases, execution-token fencing on every write, item-level
 * idempotency, bounded retries with exponential backoff + jitter, per-item
 * failure isolation, dead-letter persistence, and resumable partial checkpoints.
 */
export async function runDurableWorkerJob<TItem extends { id: string }>(
  params: RunDurableWorkerJobParams<TItem>
): Promise<RunDurableWorkerJobResult> {
  if (!SCHEDULED_WORKER_JOB_NAMES.includes(params.jobName)) {
    throw new DurableWorkerStorageError(
      'VALIDATION_ERROR',
      `Unsupported scheduled worker job "${String(params.jobName)}".`,
      400
    );
  }

  const db = getDbOrThrow(params.db);
  const nowFn = params.nowMs ?? (() => Date.now());
  const windowKey = normalizeWorkerWindowKey(params.windowKey, nowFn());
  const runDocId = computeWorkerRunDocId(params.jobName, windowKey);
  const leaseTtlMs = Math.max(1_000, Math.min(params.leaseTtlMs ?? 120_000, 900_000));
  const renewThresholdMs = Math.max(
    250,
    Math.min(params.leaseRenewThresholdMs ?? Math.floor(leaseTtlMs * 0.3), Math.floor(leaseTtlMs * 0.8))
  );
  const batchSizeLimit = Math.max(1, Math.min(params.batchSizeLimit ?? 25, MAX_BATCH_SIZE_LIMIT));
  const maxItemAttempts = Math.max(1, Math.min(params.maxItemAttempts ?? 3, MAX_ITEM_ATTEMPTS_CAP));
  const sleepFn =
    params.sleepFn ??
    (async (ms: number) => {
      if (ms > 0) {
        await new Promise((resolve) => setTimeout(resolve, ms));
      }
    });

  // 1. Acquire durable transactional worker lease
  const leaseAttempt = await acquireWorkerLease(
    db,
    params.jobName,
    windowKey,
    nowFn(),
    leaseTtlMs
  );

  if (leaseAttempt.state !== 'acquired') {
    if (leaseAttempt.state === 'completed') {
      const existingSnap = await runRef(db, params.jobName, windowKey).get();
      const existing = existingSnap.data() as Partial<DurableWorkerRunDocument> | undefined;
      return {
        ok: true,
        state: 'already_completed',
        runDocId,
        leaseToken: null,
        recoveredExpiredLease: false,
        resumedFromCheckpoint: existing?.checkpointCursor ?? null,
        attemptCount: existing?.attemptCount ?? 1,
        batchProcessedCount: 0,
        batchSucceededCount: 0,
        batchFailedCount: 0,
        batchDeadLetteredCount: 0,
        batchSkippedDuplicateCount: 0,
        checkpointCursor: null,
        hasMoreItems: false,
        retryDelaysMs: [],
        deadLetterIds: [],
        moderationTaskIds: [],
      };
    }
    return {
      ok: false,
      state: 'busy',
      errorCode: 'CONCURRENCY_LOCKED',
      message: `Durable worker "${params.jobName}" currently holds an active unexpired lease.`,
      runDocId,
    };
  }

  let activeLease: WorkerLease = leaseAttempt.lease;
  const effectiveStartCursor =
    leaseAttempt.resumedFromCheckpoint ?? params.startCursor ?? null;

  // Determine batch slice from resumable checkpoint cursor
  let startIndex = 0;
  if (effectiveStartCursor) {
    const idx = params.items.findIndex((item) => item.id === effectiveStartCursor);
    if (idx >= 0) {
      startIndex = idx + 1;
    }
  }
  const batchSlice = params.items.slice(startIndex, startIndex + batchSizeLimit);
  const hasMoreItemsAfterBatch = startIndex + batchSizeLimit < params.items.length;

  let batchProcessedCount = 0;
  let batchSucceededCount = 0;
  let batchFailedCount = 0;
  let batchDeadLetteredCount = 0;
  let batchSkippedDuplicateCount = 0;
  let lastCommittedCursor: string | null = effectiveStartCursor;
  let lastFailureCategory: WorkerFailureCategory | null = null;
  let lastErrorMessage: string | null = null;
  const retryDelaysMs: number[] = [];
  const deadLetterIds: string[] = [];
  const moderationTaskIds: string[] = [];

  // Load cumulative counts from existing run document (for partial continuation / recovery)
  const initialRunSnap = await runRef(db, params.jobName, windowKey).get();
  const initialRunData = initialRunSnap.data() as Partial<DurableWorkerRunDocument> | undefined;
  let totalProcessed = initialRunData?.processedCount ?? 0;
  let totalSucceeded = initialRunData?.succeededCount ?? 0;
  let totalFailed = initialRunData?.failedCount ?? 0;
  let totalDeadLettered = initialRunData?.deadLetteredCount ?? 0;
  let totalSkippedDuplicates = initialRunData?.skippedDuplicateCount ?? 0;

  try {
    for (const item of batchSlice) {
      // Safe lease renewal if remaining TTL drops below threshold
      const currentNow = nowFn();
      if (activeLease.expiresAtMs - currentNow <= renewThresholdMs) {
        const renewed = await renewWorkerLease(db, activeLease, currentNow, leaseTtlMs);
        if (!renewed.renewed) {
          return {
            ok: false,
            state: 'fence_lost',
            errorCode: 'WORKER_LEASE_FENCED',
            message: `Worker "${params.jobName}" lost lease ownership during renewal before item "${item.id}".`,
            runDocId,
          };
        }
        activeLease = renewed.lease;
      }

      const itemDocId = computeItemIdempotencyDocId(params.jobName, windowKey, item.id);
      const downstreamIdempotencyKey = computeDownstreamIdempotencyKey(
        params.jobName,
        windowKey,
        item.id
      );

      // Item-level idempotency check (prevents duplicate execution across restarts / crash recovery)
      const existingItemSnap = await db
        .collection(WORKER_ITEM_IDEMPOTENCY_COLLECTION)
        .doc(itemDocId)
        .get();
      const existingItem = existingItemSnap.exists
        ? (existingItemSnap.data() as DurableWorkerItemIdempotencyDocument)
        : null;

      if (
        existingItem &&
        (existingItem.status === 'succeeded' ||
          existingItem.status === 'flagged_for_review' ||
          existingItem.status === 'dead_lettered')
      ) {
        // Advance checkpoint cursor in a fenced transaction without re-executing item
        const skipNow = nowFn();
        await db.runTransaction(async (tx) => {
          await assertActiveWorkerLeaseInTransaction(tx, db, activeLease, skipNow);
          const nextSkipped = totalSkippedDuplicates + 1;
          tx.set(
            runRef(db, params.jobName, windowKey),
            {
              skippedDuplicateCount: nextSkipped,
              checkpointCursor: item.id,
              updatedAtMs: skipNow,
            },
            { merge: true }
          );
          tx.set(
            db.collection(WORKER_CHECKPOINTS_COLLECTION).doc(params.jobName),
            stripUndefined<DurableWorkerCheckpointDocument>({
              jobName: params.jobName,
              lastWindowKey: windowKey,
              cursor: item.id,
              hasMoreItems: hasMoreItemsAfterBatch,
              lastRunDocId: runDocId,
              lastLeaseToken: activeLease.token,
              updatedAtMs: skipNow,
              updatedAtIso: new Date(skipNow).toISOString(),
            })
          );
        });
        totalSkippedDuplicates += 1;
        batchSkippedDuplicateCount += 1;
        lastCommittedCursor = item.id;
        continue;
      }

      // Bounded item retries with exponential backoff + jitter
      let outcome: DurableWorkerItemOutcome | null = null;
      let attemptsUsed = 0;
      let finalFailure: {
        category: WorkerFailureCategory;
        retryEligible: boolean;
        message: string;
      } | null = null;
      const firstAttemptAtMs = existingItem?.firstAttemptAtMs ?? nowFn();

      for (let attempt = 1; attempt <= maxItemAttempts; attempt += 1) {
        attemptsUsed = attempt;
        try {
          outcome = await params.processItem(item, {
            jobName: params.jobName,
            windowKey,
            attempt,
            downstreamIdempotencyKey,
            lease: activeLease,
          });
          finalFailure = null;
          break;
        } catch (err) {
          if (err instanceof WorkerFenceViolationError) {
            throw err;
          }
          const classified = classifyWorkerItemFailure(err);
          finalFailure = classified;

          if (!classified.retryEligible || attempt >= maxItemAttempts) {
            break;
          }

          const delayMs = computeWorkerRetryBackoffMs({
            attempt,
            baseBackoffMs: params.baseBackoffMs,
            maxBackoffMs: params.maxBackoffMs,
            jitterRatio: params.jitterRatio,
            randomFn: params.randomFn,
          });
          retryDelaysMs.push(delayMs);
          await sleepFn(delayMs);
        }
      }

      // FENCED TRANSACTIONAL COMMIT: item idempotency + optional moderation task / DLQ + checkpoint + run counters
      const commitNow = nowFn();
      if (outcome) {
        const modTask = outcome.moderationTask
          ? {
              ...outcome.moderationTask,
              taskId: `mod_${sha256Hex(`${params.jobName}:${windowKey}:${item.id}`).slice(0, 24)}`,
            }
          : null;

        await db.runTransaction(async (tx) => {
          await assertActiveWorkerLeaseInTransaction(tx, db, activeLease, commitNow);

          const itemDoc: DurableWorkerItemIdempotencyDocument = stripUndefined({
            id: itemDocId,
            jobName: params.jobName,
            windowKey,
            itemId: item.id,
            downstreamIdempotencyKey,
            status: outcome!.outcome,
            attemptCount: (existingItem?.attemptCount ?? 0) + attemptsUsed,
            detail: outcome!.detail.slice(0, 500),
            failureCategory: null,
            retryEligible: false,
            nextRetryAtMs: null,
            lastErrorMessage: null,
            lastLeaseToken: activeLease.token,
            firstAttemptAtMs,
            updatedAtMs: commitNow,
            completedAtMs: commitNow,
          });

          tx.set(db.collection(WORKER_ITEM_IDEMPOTENCY_COLLECTION).doc(itemDocId), itemDoc);

          if (modTask) {
            tx.set(
              db.collection(MODERATION_ESCALATION_TASKS_COLLECTION).doc(modTask.taskId),
              stripUndefined({
                ...modTask,
                jobName: params.jobName,
                windowKey,
                runDocId,
                leaseToken: activeLease.token,
              })
            );
          }

          tx.set(
            runRef(db, params.jobName, windowKey),
            {
              batchSizeLimit,
              processedCount: totalProcessed + 1,
              succeededCount: totalSucceeded + 1,
              checkpointCursor: item.id,
              updatedAtMs: commitNow,
            },
            { merge: true }
          );

          tx.set(
            db.collection(WORKER_CHECKPOINTS_COLLECTION).doc(params.jobName),
            stripUndefined<DurableWorkerCheckpointDocument>({
              jobName: params.jobName,
              lastWindowKey: windowKey,
              cursor: item.id,
              hasMoreItems: hasMoreItemsAfterBatch,
              lastRunDocId: runDocId,
              lastLeaseToken: activeLease.token,
              updatedAtMs: commitNow,
              updatedAtIso: new Date(commitNow).toISOString(),
            })
          );
        });

        totalProcessed += 1;
        totalSucceeded += 1;
        batchProcessedCount += 1;
        batchSucceededCount += 1;
        lastCommittedCursor = item.id;
        if (modTask) moderationTaskIds.push(modTask.taskId);
      } else {
        // Isolated item failure -> dead-letter record + item idempotency + checkpoint advance in one fenced tx
        const failure = finalFailure ?? {
          category: 'unknown_error' as const,
          retryEligible: false,
          message: 'Item exhausted retries',
        };
        const dlqId = computeDeadLetterDocId(params.jobName, windowKey, item.id);

        await db.runTransaction(async (tx) => {
          await assertActiveWorkerLeaseInTransaction(tx, db, activeLease, commitNow);

          const itemDoc: DurableWorkerItemIdempotencyDocument = stripUndefined({
            id: itemDocId,
            jobName: params.jobName,
            windowKey,
            itemId: item.id,
            downstreamIdempotencyKey,
            status: 'dead_lettered',
            attemptCount: (existingItem?.attemptCount ?? 0) + attemptsUsed,
            detail: `Isolated failure after ${attemptsUsed} attempt(s): ${failure.message}`.slice(
              0,
              500
            ),
            failureCategory: failure.category,
            retryEligible: false,
            nextRetryAtMs: null,
            lastErrorMessage: failure.message.slice(0, 500),
            lastLeaseToken: activeLease.token,
            firstAttemptAtMs,
            updatedAtMs: commitNow,
            completedAtMs: commitNow,
          });

          const dlqDoc: DurableWorkerDeadLetterDocument = stripUndefined({
            deadLetterId: dlqId,
            jobName: params.jobName,
            windowKey,
            runDocId,
            failedItemId: item.id,
            downstreamIdempotencyKey,
            attemptsExhausted: attemptsUsed,
            failureCategory: failure.category,
            retryEligible: false,
            errorReason: failure.message.slice(0, 500),
            lastLeaseToken: activeLease.token,
            recordedAtMs: commitNow,
            recordedAtIso: new Date(commitNow).toISOString(),
          });

          tx.set(db.collection(WORKER_ITEM_IDEMPOTENCY_COLLECTION).doc(itemDocId), itemDoc);
          tx.set(db.collection(WORKER_DEAD_LETTERS_COLLECTION).doc(dlqId), dlqDoc);

          tx.set(
            runRef(db, params.jobName, windowKey),
            {
              batchSizeLimit,
              processedCount: totalProcessed + 1,
              failedCount: totalFailed + 1,
              deadLetteredCount: totalDeadLettered + 1,
              failureCategory: failure.category,
              lastErrorMessage: failure.message.slice(0, 500),
              checkpointCursor: item.id,
              updatedAtMs: commitNow,
            },
            { merge: true }
          );

          tx.set(
            db.collection(WORKER_CHECKPOINTS_COLLECTION).doc(params.jobName),
            stripUndefined<DurableWorkerCheckpointDocument>({
              jobName: params.jobName,
              lastWindowKey: windowKey,
              cursor: item.id,
              hasMoreItems: hasMoreItemsAfterBatch,
              lastRunDocId: runDocId,
              lastLeaseToken: activeLease.token,
              updatedAtMs: commitNow,
              updatedAtIso: new Date(commitNow).toISOString(),
            })
          );
        });

        totalProcessed += 1;
        totalFailed += 1;
        totalDeadLettered += 1;
        batchProcessedCount += 1;
        batchFailedCount += 1;
        batchDeadLetteredCount += 1;
        lastCommittedCursor = item.id;
        lastFailureCategory = failure.category;
        lastErrorMessage = failure.message;
        deadLetterIds.push(dlqId);
      }
    }

    // Finalize run status: partial if more items remain, completed ONLY when stream is exhausted
    const finishNow = nowFn();
    const targetStatus: 'completed' | 'partial' = hasMoreItemsAfterBatch ? 'partial' : 'completed';
    const finalCursor = hasMoreItemsAfterBatch ? lastCommittedCursor : null;

    const finalized = await finishWorkerLease(db, activeLease, targetStatus, finishNow, {
      processedCount: totalProcessed,
      succeededCount: totalSucceeded,
      failedCount: totalFailed,
      deadLetteredCount: totalDeadLettered,
      skippedDuplicateCount: totalSkippedDuplicates,
      checkpointCursor: finalCursor,
      hasMoreItems: hasMoreItemsAfterBatch,
      retryEligible: hasMoreItemsAfterBatch,
      nextRetryAtMs: hasMoreItemsAfterBatch ? finishNow : null,
      failureCategory: lastFailureCategory,
      lastErrorMessage,
    });

    if (!finalized) {
      return {
        ok: false,
        state: 'fence_lost',
        errorCode: 'WORKER_LEASE_FENCED',
        message: `Worker "${params.jobName}" could not finalize run "${windowKey}" because its lease expired or was replaced.`,
        runDocId,
      };
    }

    return {
      ok: true,
      state: targetStatus,
      runDocId,
      leaseToken: activeLease.token,
      recoveredExpiredLease: leaseAttempt.recoveredExpiredLease,
      resumedFromCheckpoint: leaseAttempt.resumedFromCheckpoint,
      attemptCount: leaseAttempt.attemptCount,
      batchProcessedCount,
      batchSucceededCount,
      batchFailedCount,
      batchDeadLetteredCount,
      batchSkippedDuplicateCount,
      checkpointCursor: finalCursor,
      hasMoreItems: hasMoreItemsAfterBatch,
      retryDelaysMs,
      deadLetterIds,
      moderationTaskIds,
    };
  } catch (err) {
    if (err instanceof WorkerFenceViolationError) {
      return {
        ok: false,
        state: 'fence_lost',
        errorCode: 'WORKER_LEASE_FENCED',
        message: err.message,
        runDocId,
      };
    }

    // Best-effort fenced failure recording (never unlocks another worker's lease)
    const classified = classifyWorkerItemFailure(err);
    const failNow = nowFn();
    try {
      await finishWorkerLease(db, activeLease, 'failed', failNow, {
        processedCount: totalProcessed,
        succeededCount: totalSucceeded,
        failedCount: totalFailed,
        deadLetteredCount: totalDeadLettered,
        skippedDuplicateCount: totalSkippedDuplicates,
        checkpointCursor: lastCommittedCursor,
        hasMoreItems: true,
        retryEligible: classified.retryEligible,
        nextRetryAtMs: classified.retryEligible
          ? failNow +
            computeWorkerRetryBackoffMs({
              attempt: leaseAttempt.attemptCount,
              baseBackoffMs: params.baseBackoffMs,
              maxBackoffMs: params.maxBackoffMs,
              jitterRatio: params.jitterRatio,
              randomFn: params.randomFn,
            })
          : null,
        failureCategory: classified.category,
        lastErrorMessage: classified.message.slice(0, 500),
      });
    } catch {
      // Do not mask original runtime error
    }

    return {
      ok: false,
      state: 'failed',
      errorCode: 'INTERNAL_SERVER_ERROR',
      message: classified.message,
      runDocId,
    };
  }
}

// =============================================================================
// Authoritative Firestore Read APIs (Admin-Only via Server Routes)
// =============================================================================

export async function listDurableWorkerRunsFromFirestore(options: {
  db?: Firestore | null;
  jobName?: ScheduledWorkerJobName;
  limit?: number;
} = {}): Promise<DurableWorkerRunDocument[]> {
  const db = getDbOrThrow(options.db);
  const limit = Math.max(1, Math.min(options.limit ?? 50, 100));
  const snap = await db.collection(WORKER_RUNS_COLLECTION).limit(limit).get();
  return snap.docs
    .map((d) => d.data() as Partial<DurableWorkerRunDocument>)
    .filter((doc): doc is DurableWorkerRunDocument => {
      if (!doc || !doc.windowKey) return false;
      if (options.jobName && doc.job !== options.jobName) return false;
      return true;
    });
}

export async function listDurableWorkerDeadLettersFromFirestore(options: {
  db?: Firestore | null;
  jobName?: ScheduledWorkerJobName;
  limit?: number;
} = {}): Promise<DurableWorkerDeadLetterDocument[]> {
  const db = getDbOrThrow(options.db);
  const limit = Math.max(1, Math.min(options.limit ?? 50, 100));
  const snap = await db.collection(WORKER_DEAD_LETTERS_COLLECTION).limit(limit).get();
  return snap.docs
    .map((d) => d.data() as DurableWorkerDeadLetterDocument)
    .filter((doc) => !options.jobName || doc.jobName === options.jobName);
}

export async function listDurableWorkerCheckpointsFromFirestore(options: {
  db?: Firestore | null;
  limit?: number;
} = {}): Promise<DurableWorkerCheckpointDocument[]> {
  const db = getDbOrThrow(options.db);
  const limit = Math.max(1, Math.min(options.limit ?? 50, 100));
  const snap = await db.collection(WORKER_CHECKPOINTS_COLLECTION).limit(limit).get();
  return snap.docs.map((d) => d.data() as DurableWorkerCheckpointDocument);
}

export async function listActiveWorkerLeasesFromFirestore(options: {
  db?: Firestore | null;
  nowMs?: number;
  limit?: number;
} = {}): Promise<DurableWorkerActiveLeaseDocument[]> {
  const db = getDbOrThrow(options.db);
  const nowMs = options.nowMs ?? Date.now();
  const limit = Math.max(1, Math.min(options.limit ?? 50, 100));
  const snap = await db.collection(WORKER_RUNS_COLLECTION).limit(limit).get();
  return snap.docs
    .map((d) => d.data() as Partial<DurableWorkerActiveLeaseDocument>)
    .filter(
      (doc): doc is DurableWorkerActiveLeaseDocument =>
        Boolean(
          doc &&
            doc.kind === 'lease' &&
            typeof doc.expiresAtMs === 'number' &&
            doc.expiresAtMs > nowMs
        )
    );
}

export async function listDurableWorkerItemIdempotencyFromFirestore(options: {
  db?: Firestore | null;
  jobName?: ScheduledWorkerJobName;
  limit?: number;
} = {}): Promise<DurableWorkerItemIdempotencyDocument[]> {
  const db = getDbOrThrow(options.db);
  const limit = Math.max(1, Math.min(options.limit ?? 80, 150));
  const snap = await db.collection(WORKER_ITEM_IDEMPOTENCY_COLLECTION).limit(limit).get();
  return snap.docs
    .map((d) => d.data() as DurableWorkerItemIdempotencyDocument)
    .filter((doc) => !options.jobName || doc.jobName === options.jobName);
}

const NON_REQUEUEABLE_FAILURE_CATEGORIES: ReadonlySet<WorkerFailureCategory> = new Set([
  'validation_error',
  'permission_denied',
  'permanent_4xx',
]);

export function isDeadLetterEligibleForSafeRequeue(
  dlq: Pick<DurableWorkerDeadLetterDocument, 'failureCategory' | 'recoveryStatus'>
): boolean {
  if (dlq.recoveryStatus === 'acknowledged' || dlq.recoveryStatus === 'requeued_for_next_window') {
    return false;
  }
  return !NON_REQUEUEABLE_FAILURE_CATEGORIES.has(dlq.failureCategory);
}

/**
 * Authorized, audited dead-letter recovery action.
 * Never bypasses worker leases, never triggers unrestricted force-runs, and never
 * auto-publishes opportunities. Requeuing clears only the single item's idempotency
 * terminal block (to `retry_pending`) when no active lease holds that job and the
 * failure category is transiently recoverable.
 */
export async function recoverDurableWorkerDeadLetterInFirestore(params: {
  db?: Firestore | null;
  deadLetterId: string;
  action: 'acknowledge' | 'requeue_for_next_window';
  reason: string;
  actorUid: string;
  actorEmail: string;
  auditEventId?: string;
  nowMs?: number;
}): Promise<DurableWorkerDeadLetterDocument> {
  const db = getDbOrThrow(params.db);
  const deadLetterId = (params.deadLetterId || '').trim();
  const reason = (params.reason || '').trim();
  if (!deadLetterId || !/^[A-Za-z0-9_-]{4,128}$/.test(deadLetterId)) {
    throw new DurableWorkerStorageError('VALIDATION_ERROR', 'Valid deadLetterId is required.', 400);
  }
  if (reason.length < 5) {
    throw new DurableWorkerStorageError(
      'VALIDATION_ERROR',
      'Provide a clear operational recovery reason (at least 5 characters).',
      400
    );
  }

  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const dlqRef = db.collection(WORKER_DEAD_LETTERS_COLLECTION).doc(deadLetterId);

  return db.runTransaction(async (tx) => {
    const dlqSnap = await tx.get(dlqRef);
    if (!dlqSnap.exists) {
      throw new DurableWorkerStorageError(
        'NOT_FOUND',
        `Dead-letter record "${deadLetterId}" was not found.`,
        404
      );
    }

    const existing = dlqSnap.data() as DurableWorkerDeadLetterDocument;

    if (params.action === 'requeue_for_next_window') {
      if (!isDeadLetterEligibleForSafeRequeue(existing)) {
        throw new DurableWorkerStorageError(
          'VALIDATION_ERROR',
          `Dead-letter item "${deadLetterId}" (${existing.failureCategory}) cannot be safely requeued without fixing the underlying validation, permission, or 4xx source issue first.`,
          400
        );
      }

      // Preserve active lease safety: refuse to mutate item idempotency while job lease is active
      const activeLeaseRef = db.collection(WORKER_RUNS_COLLECTION).doc(`lease_${existing.jobName}`);
      const leaseSnap = await tx.get(activeLeaseRef);
      const leaseData = leaseSnap.data() as { expiresAtMs?: number } | undefined;
      if (leaseData && typeof leaseData.expiresAtMs === 'number' && leaseData.expiresAtMs > nowMs) {
        throw new DurableWorkerStorageError(
          'CONFLICT',
          `Worker "${existing.jobName}" currently holds an active lease. Wait until the active window finishes before requeuing.`,
          409
        );
      }

      const itemDocId = computeItemIdempotencyDocId(
        existing.jobName,
        existing.windowKey,
        existing.failedItemId
      );
      const itemRef = db.collection(WORKER_ITEM_IDEMPOTENCY_COLLECTION).doc(itemDocId);
      const itemSnap = await tx.get(itemRef);
      if (itemSnap.exists) {
        tx.set(
          itemRef,
          {
            status: 'retry_pending',
            retryEligible: true,
            nextRetryAtMs: nowMs,
            detail: `Requeued by ${params.actorEmail} for next bounded window: ${reason}`.slice(
              0,
              500
            ),
            updatedAtMs: nowMs,
          },
          { merge: true }
        );
      }
    }

    const updated: DurableWorkerDeadLetterDocument = stripUndefined({
      ...existing,
      recoveryStatus:
        params.action === 'requeue_for_next_window'
          ? 'requeued_for_next_window'
          : 'acknowledged',
      recoveryReason: reason.slice(0, 500),
      recoveredByUid: params.actorUid,
      recoveredByEmail: params.actorEmail,
      recoveredAtIso: nowIso,
      recoveryAuditEventId: params.auditEventId || null,
    });

    tx.set(dlqRef, updated, { merge: true });
    return updated;
  });
}
