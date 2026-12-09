import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { SCHEDULED_WORKER_JOB_NAMES, type ScheduledWorkerJobName } from './freshness-worker';

/** Scheduler credentials are independent of student/admin sessions. */
export function authorizeScheduler(header: string | null, secret: string | undefined): boolean {
  if (!secret || secret.trim() !== secret || secret.length < 32 || !header?.startsWith('Bearer ')) return false;
  const supplied = header.slice(7);
  if (supplied.length > 4096) return false;
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(supplied), digest(secret));
}

export interface WorkerLease {
  job: ScheduledWorkerJobName;
  windowKey: string;
  token: string;
  expiresAtMs: number;
  runDocId?: string;
}

export type DurableWorkerRunStatus = 'running' | 'partial' | 'completed' | 'failed';

export class WorkerFenceViolationError extends Error {
  public readonly code = 'WORKER_LEASE_FENCED' as const;

  constructor(message = 'Worker lease expired or was superseded by a newer execution token.') {
    super(message);
    this.name = 'WorkerFenceViolationError';
  }
}

export const WORKER_RUNS_COLLECTION = 'workerRuns';

export const computeWorkerLeaseDocId = (job: ScheduledWorkerJobName): string =>
  `lease_${job}`;

export const computeWorkerRunDocId = (
  job: ScheduledWorkerJobName,
  windowKey: string
): string => `run_${createHash('sha256').update(`${job}:${windowKey}`).digest('hex')}`;

export const leaseRef = (db: Firestore, job: ScheduledWorkerJobName) =>
  db.collection(WORKER_RUNS_COLLECTION).doc(computeWorkerLeaseDocId(job));

export const runRef = (
  db: Firestore,
  job: ScheduledWorkerJobName,
  windowKey: string
) => db.collection(WORKER_RUNS_COLLECTION).doc(computeWorkerRunDocId(job, windowKey));

function validate(
  job: ScheduledWorkerJobName,
  windowKey: string,
  nowMs: number,
  ttlMs: number
) {
  if (
    !SCHEDULED_WORKER_JOB_NAMES.includes(job) ||
    !/^[A-Za-z0-9_-]{1,96}$/.test(windowKey) ||
    !Number.isSafeInteger(nowMs) ||
    nowMs < 0 ||
    !Number.isSafeInteger(ttlMs) ||
    ttlMs < 1000 ||
    ttlMs > 900000
  ) {
    throw new Error('Invalid worker lease parameters');
  }
}

/**
 * Verifies execution-token ownership and lease liveness INSIDE the caller's
 * active Firestore transaction.
 *
 * Throws `WorkerFenceViolationError` if the lease is missing, expired, or has
 * been taken over by a replacement worker — guaranteeing atomic rollback so
 * expired or replaced workers can never mutate records, advance checkpoints,
 * or mark runs complete.
 */
export async function assertActiveWorkerLeaseInTransaction(
  tx: Transaction,
  db: Firestore,
  lease: WorkerLease,
  nowMs = Date.now()
): Promise<{
  lockData: Record<string, unknown>;
  runData: Record<string, unknown>;
}> {
  const lock = leaseRef(db, lease.job);
  const run = runRef(db, lease.job, lease.windowKey);
  const [lockSnap, runSnap] = await Promise.all([tx.get(lock), tx.get(run)]);
  const current = lockSnap.data() as Record<string, unknown> | undefined;
  const runData = runSnap.data() as Record<string, unknown> | undefined;

  if (
    !current ||
    current.token !== lease.token ||
    current.windowKey !== lease.windowKey ||
    typeof current.expiresAtMs !== 'number' ||
    current.expiresAtMs <= nowMs ||
    !runData ||
    runData.token !== lease.token ||
    runData.status !== 'running'
  ) {
    throw new WorkerFenceViolationError(
      `Fenced worker "${lease.job}" (${lease.windowKey}): lease token is expired or replaced.`
    );
  }

  return { lockData: current, runData };
}

/**
 * Durable lock per job, with a separate completed-window idempotency record.
 *
 * This is coordination only (at-least-once semantics): callers MUST fence ALL
 * durable mutations with `assertActiveWorkerLeaseInTransaction` in the same
 * Firestore transaction and pass deterministic downstream idempotency keys for
 * external side effects.
 */
export async function acquireWorkerLease(
  db: Firestore,
  job: ScheduledWorkerJobName,
  windowKey: string,
  nowMs = Date.now(),
  ttlMs = 120000
): Promise<
  | {
      state: 'acquired';
      lease: WorkerLease;
      recoveredExpiredLease: boolean;
      resumedFromCheckpoint: string | null;
      attemptCount: number;
    }
  | { state: 'busy' | 'completed' }
> {
  validate(job, windowKey, nowMs, ttlMs);
  const token = randomUUID();
  const runDocId = computeWorkerRunDocId(job, windowKey);
  const lock = leaseRef(db, job);
  const run = runRef(db, job, windowKey);

  return db.runTransaction(async (tx) => {
    const [lockSnap, runSnap] = await Promise.all([tx.get(lock), tx.get(run)]);
    const existingRun = runSnap.data() as Record<string, unknown> | undefined;
    if (existingRun?.status === 'completed') {
      return { state: 'completed' as const };
    }

    const current = lockSnap.data() as Record<string, unknown> | undefined;
    if (
      current &&
      typeof current.expiresAtMs === 'number' &&
      current.expiresAtMs > nowMs
    ) {
      return { state: 'busy' as const };
    }

    const recoveredExpiredLease = Boolean(
      current && typeof current.expiresAtMs === 'number' && current.expiresAtMs <= nowMs
    );
    const previousAttempts =
      typeof existingRun?.attemptCount === 'number' ? existingRun.attemptCount : 0;
    const attemptCount = previousAttempts + 1;
    const resumedFromCheckpoint =
      typeof existingRun?.checkpointCursor === 'string' && existingRun.checkpointCursor.length > 0
        ? existingRun.checkpointCursor
        : null;

    const lease: WorkerLease = {
      job,
      windowKey,
      token,
      expiresAtMs: nowMs + ttlMs,
      runDocId,
    };

    tx.set(lock, {
      job,
      windowKey,
      token,
      expiresAtMs: lease.expiresAtMs,
      acquiredAtMs: nowMs,
      kind: 'lease',
    });

    tx.set(
      run,
      {
        id: runDocId,
        kind: 'run',
        job,
        jobName: job,
        windowKey,
        token,
        status: 'running',
        attemptCount,
        startedAtMs:
          typeof existingRun?.startedAtMs === 'number' ? existingRun.startedAtMs : nowMs,
        lastAttemptStartedAtMs: nowMs,
        leaseExpiresAtMs: lease.expiresAtMs,
        recoveredExpiredLease,
        updatedAtMs: nowMs,
      },
      { merge: true }
    );

    return {
      state: 'acquired' as const,
      lease,
      recoveredExpiredLease,
      resumedFromCheckpoint,
      attemptCount,
    };
  });
}

/**
 * Safely renews an active worker lease inside a transaction.
 * Rejects renewal if the lease has expired or been claimed by another worker.
 */
export async function renewWorkerLease(
  db: Firestore,
  lease: WorkerLease,
  nowMs = Date.now(),
  ttlMs = 120000
): Promise<{ renewed: true; lease: WorkerLease } | { renewed: false }> {
  validate(lease.job, lease.windowKey, nowMs, ttlMs);
  const lock = leaseRef(db, lease.job);
  const run = runRef(db, lease.job, lease.windowKey);

  return db.runTransaction(async (tx) => {
    try {
      await assertActiveWorkerLeaseInTransaction(tx, db, lease, nowMs);
    } catch (err) {
      if (err instanceof WorkerFenceViolationError) {
        return { renewed: false as const };
      }
      throw err;
    }

    const updatedLease: WorkerLease = {
      ...lease,
      expiresAtMs: nowMs + ttlMs,
    };

    tx.set(
      lock,
      {
        expiresAtMs: updatedLease.expiresAtMs,
        renewedAtMs: nowMs,
      },
      { merge: true }
    );
    tx.set(
      run,
      {
        leaseExpiresAtMs: updatedLease.expiresAtMs,
        updatedAtMs: nowMs,
      },
      { merge: true }
    );

    return { renewed: true as const, lease: updatedLease };
  });
}

export interface FinishWorkerLeaseMetadata {
  processedCount?: number;
  succeededCount?: number;
  failedCount?: number;
  deadLetteredCount?: number;
  skippedDuplicateCount?: number;
  checkpointCursor?: string | null;
  hasMoreItems?: boolean;
  retryEligible?: boolean;
  nextRetryAtMs?: number | null;
  failureCategory?: string | null;
  lastErrorMessage?: string | null;
}

/**
 * Completion / partial-handover / failure transition is strictly fenced:
 * an expired or replaced worker cannot acknowledge a run, release another
 * worker's lease, or mark a partial batch completed.
 */
export async function finishWorkerLease(
  db: Firestore,
  lease: WorkerLease,
  status: 'completed' | 'partial' | 'failed',
  nowMs = Date.now(),
  metadata?: FinishWorkerLeaseMetadata
): Promise<boolean> {
  const lock = leaseRef(db, lease.job);
  const run = runRef(db, lease.job, lease.windowKey);

  return db.runTransaction(async (tx) => {
    try {
      await assertActiveWorkerLeaseInTransaction(tx, db, lease, nowMs);
    } catch (err) {
      if (err instanceof WorkerFenceViolationError) {
        return false;
      }
      throw err;
    }

    // Never allow a partial batch with remaining items to be marked completed
    const effectiveStatus: DurableWorkerRunStatus =
      status === 'completed' && metadata?.hasMoreItems ? 'partial' : status;

    const patch: Record<string, unknown> = {
      status: effectiveStatus,
      finishedAtMs: nowMs,
      updatedAtMs: nowMs,
      ...(metadata?.processedCount !== undefined ? { processedCount: metadata.processedCount } : {}),
      ...(metadata?.succeededCount !== undefined ? { succeededCount: metadata.succeededCount } : {}),
      ...(metadata?.failedCount !== undefined ? { failedCount: metadata.failedCount } : {}),
      ...(metadata?.deadLetteredCount !== undefined
        ? { deadLetteredCount: metadata.deadLetteredCount }
        : {}),
      ...(metadata?.skippedDuplicateCount !== undefined
        ? { skippedDuplicateCount: metadata.skippedDuplicateCount }
        : {}),
      ...(metadata?.checkpointCursor !== undefined
        ? { checkpointCursor: metadata.checkpointCursor }
        : {}),
      ...(metadata?.hasMoreItems !== undefined ? { hasMoreItems: metadata.hasMoreItems } : {}),
      ...(metadata?.retryEligible !== undefined ? { retryEligible: metadata.retryEligible } : {}),
      ...(metadata?.nextRetryAtMs !== undefined ? { nextRetryAtMs: metadata.nextRetryAtMs } : {}),
      ...(metadata?.failureCategory !== undefined
        ? { failureCategory: metadata.failureCategory }
        : {}),
      ...(metadata?.lastErrorMessage !== undefined
        ? { lastErrorMessage: metadata.lastErrorMessage }
        : {}),
    };

    tx.set(run, patch, { merge: true });
    tx.delete(lock);
    return true;
  });
}
