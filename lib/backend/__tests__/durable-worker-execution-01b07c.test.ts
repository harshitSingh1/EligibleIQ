import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NextRequest } from 'next/server';
import type { Firestore } from 'firebase-admin/firestore';
import {
  WORKER_RUNS_COLLECTION,
  WorkerFenceViolationError,
  acquireWorkerLease,
  assertActiveWorkerLeaseInTransaction,
  computeWorkerRunDocId,
  finishWorkerLease,
  leaseRef,
  renewWorkerLease,
  runRef,
} from '@/lib/backend/workers/durable-worker-lease';
import {
  DurableWorkerStorageError,
  WORKER_CHECKPOINTS_COLLECTION,
  WORKER_ITEM_IDEMPOTENCY_COLLECTION,
  WorkerItemProcessingError,
  computeDeadLetterDocId,
  computeDownstreamIdempotencyKey,
  computeItemIdempotencyDocId,
  computeWorkerRetryBackoffMs,
  listDurableWorkerCheckpointsFromFirestore,
  listDurableWorkerDeadLettersFromFirestore,
  listDurableWorkerRunsFromFirestore,
  runDurableWorkerJob,
} from '@/lib/backend/workers/durable-worker-engine';
import { runScheduledWorkerJob } from '@/lib/backend/workers/freshness-worker';
import { GET as workersGet, POST as workersPost } from '@/app/api/v1/admin/workers/route';

const ROOT = resolve(import.meta.dir, '../../..');

type DocData = Record<string, unknown>;

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

/**
 * Serialized, atomic in-memory transactional Firestore adapter for deterministic
 * concurrency, fencing, crash recovery, and partial-batch checkpoint testing.
 */
function createMockTransactionalFirestore() {
  const store = new Map<string, DocData>();
  let txChain = Promise.resolve();

  const makeDocRef = (col: string, id: string) => {
    const path = `${col}/${id}`;
    return {
      id,
      path,
      async get() {
        const val = store.get(path);
        return {
          id,
          exists: val !== undefined,
          data: () => (val ? deepClone(val) : undefined),
        };
      },
      async set(data: DocData, opts?: { merge?: boolean }) {
        if (opts?.merge) {
          const prev = store.get(path) ?? {};
          store.set(path, { ...deepClone(prev), ...deepClone(data) });
        } else {
          store.set(path, deepClone(data));
        }
      },
      async delete() {
        store.delete(path);
      },
    };
  };

  const db = {
    collection(name: string) {
      return {
        doc(id: string) {
          return makeDocRef(name, id);
        },
        limit(limitCount: number) {
          return {
            async get() {
              const prefix = `${name}/`;
              const docs = Array.from(store.entries())
                .filter(([k]) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/'))
                .slice(0, limitCount)
                .map(([k, v]) => ({
                  id: k.slice(prefix.length),
                  exists: true,
                  data: () => deepClone(v),
                }));
              return { docs };
            },
          };
        },
      };
    },
    async runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      const execute = async (): Promise<T> => {
        const pendingSets = new Map<string, { data: DocData; merge?: boolean }>();
        const pendingDeletes = new Set<string>();

        const tx = {
          async get(ref: { id: string; path: string }) {
            const val = store.get(ref.path);
            return {
              id: ref.id,
              exists: val !== undefined,
              data: () => (val ? deepClone(val) : undefined),
            };
          },
          set(ref: { path: string }, data: DocData, opts?: { merge?: boolean }) {
            pendingDeletes.delete(ref.path);
            pendingSets.set(ref.path, { data: deepClone(data), merge: opts?.merge });
          },
          create(ref: { path: string }, data: DocData) {
            if (store.has(ref.path)) {
              throw new Error(`ALREADY_EXISTS: ${ref.path}`);
            }
            pendingDeletes.delete(ref.path);
            pendingSets.set(ref.path, { data: deepClone(data), merge: false });
          },
          delete(ref: { path: string }) {
            pendingSets.delete(ref.path);
            pendingDeletes.add(ref.path);
          },
        };

        const result = await fn(tx);

        // Atomic commit ONLY if transaction callback resolved without error
        for (const delPath of pendingDeletes) {
          store.delete(delPath);
        }
        for (const [setPath, entry] of pendingSets.entries()) {
          if (entry.merge) {
            const prev = store.get(setPath) ?? {};
            store.set(setPath, { ...deepClone(prev), ...entry.data });
          } else {
            store.set(setPath, entry.data);
          }
        }
        return result;
      };

      const next = txChain.then(execute, execute);
      txChain = next.then(
        () => undefined,
        () => undefined
      );
      return next;
    },
  } as unknown as Firestore;

  return { db, store };
}

describe('Prompt 01B.07C — Durable Background Worker Execution, Idempotency & Recovery', () => {
  it('1. enforces single active lease under concurrent lease acquisition', async () => {
    const { db } = createMockTransactionalFirestore();
    const now = 1_700_000_000_000;

    const [a, b, c] = await Promise.all([
      acquireWorkerLease(db, 'stale_listing_identification', '2026-12-09T10', now, 30_000),
      acquireWorkerLease(db, 'stale_listing_identification', '2026-12-09T10', now, 30_000),
      acquireWorkerLease(db, 'stale_listing_identification', '2026-12-09T10', now, 30_000),
    ]);

    const acquired = [a, b, c].filter((r) => r.state === 'acquired');
    const busy = [a, b, c].filter((r) => r.state === 'busy');
    expect(acquired.length).toBe(1);
    expect(busy.length).toBe(2);

    // Competing durable worker invocation fails closed with CONCURRENCY_LOCKED
    let invoked = 0;
    const blocked = await runDurableWorkerJob({
      db,
      jobName: 'stale_listing_identification',
      windowKey: '2026-12-09T10',
      items: [{ id: 'opp-1' }],
      nowMs: () => now + 1_000,
      processItem: () => {
        invoked += 1;
        return { outcome: 'succeeded', detail: 'ok' };
      },
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.state).toBe('busy');
      expect(blocked.errorCode).toBe('CONCURRENCY_LOCKED');
    }
    expect(invoked).toBe(0);
  });

  it('2. prevents duplicate execution for duplicate scheduled requests on the same window', async () => {
    const { db } = createMockTransactionalFirestore();
    let now = 1_700_000_000_000;
    const processed: string[] = [];

    const first = await runDurableWorkerJob({
      db,
      jobName: 'expired_opportunity_detection',
      windowKey: '2026-12-09T11',
      items: [{ id: 'opp-a' }, { id: 'opp-b' }],
      nowMs: () => (now += 100),
      processItem: (item) => {
        processed.push(item.id);
        return { outcome: 'succeeded', detail: `checked ${item.id}` };
      },
    });

    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.state).toBe('completed');
      expect(first.batchProcessedCount).toBe(2);
    }

    const duplicate = await runDurableWorkerJob({
      db,
      jobName: 'expired_opportunity_detection',
      windowKey: '2026-12-09T11',
      items: [{ id: 'opp-a' }, { id: 'opp-b' }],
      nowMs: () => (now += 100),
      processItem: (item) => {
        processed.push(`dup-${item.id}`);
        return { outcome: 'succeeded', detail: 'should never run' };
      },
    });

    expect(duplicate.ok).toBe(true);
    if (duplicate.ok) {
      expect(duplicate.state).toBe('already_completed');
      expect(duplicate.batchProcessedCount).toBe(0);
    }
    expect(processed).toEqual(['opp-a', 'opp-b']);
  });

  it('3. recovers expired worker leases safely and increments attemptCount', async () => {
    const { db } = createMockTransactionalFirestore();
    const startMs = 1_700_000_000_000;

    // Worker A acquires lease with 5s TTL and stalls without completing
    const stalled = await acquireWorkerLease(
      db,
      'source_availability_check',
      '2026-12-09T12',
      startMs,
      5_000
    );
    expect(stalled.state).toBe('acquired');

    // Before expiry -> busy
    const stillBusy = await acquireWorkerLease(
      db,
      'source_availability_check',
      '2026-12-09T12',
      startMs + 4_999,
      5_000
    );
    expect(stillBusy.state).toBe('busy');

    // After expiry -> Worker B reclaims lease and completes the window
    let clock = startMs + 6_000;
    const recovered = await runDurableWorkerJob({
      db,
      jobName: 'source_availability_check',
      windowKey: '2026-12-09T12',
      items: [{ id: 'opp-1' }, { id: 'opp-2' }],
      nowMs: () => (clock += 50),
      processItem: (item) => ({ outcome: 'succeeded', detail: `rechecked ${item.id}` }),
    });

    expect(recovered.ok).toBe(true);
    if (recovered.ok) {
      expect(recovered.state).toBe('completed');
      expect(recovered.recoveredExpiredLease).toBe(true);
      expect(recovered.attemptCount).toBe(2);
      expect(recovered.batchProcessedCount).toBe(2);
    }
  });

  it('4. fences expired or replaced workers inside transactions so stale workers cannot mutate records, advance checkpoints, or complete runs', async () => {
    const { db, store } = createMockTransactionalFirestore();
    const job = 'source_content_change_detection' as const;
    const windowKey = '2026-12-09T13';
    const t0 = 1_700_000_000_000;

    // Worker A acquires a 5s lease
    const leaseA = await acquireWorkerLease(db, job, windowKey, t0, 5_000);
    expect(leaseA.state).toBe('acquired');
    if (leaseA.state !== 'acquired') throw new Error('expected leaseA');

    // Clock advances past expiry; Worker B reclaims lease
    const tTakeover = t0 + 10_000;
    const leaseB = await acquireWorkerLease(db, job, windowKey, tTakeover, 30_000);
    expect(leaseB.state).toBe('acquired');
    if (leaseB.state !== 'acquired') throw new Error('expected leaseB');
    expect(leaseB.lease.token).not.toBe(leaseA.lease.token);

    // 4a. Stale Worker A cannot renew its lease
    const renewA = await renewWorkerLease(db, leaseA.lease, tTakeover + 100, 30_000);
    expect(renewA.renewed).toBe(false);

    // 4b. Stale Worker A attempting a fenced write throws WorkerFenceViolationError and rolls back atomically
    let fenceError: unknown = null;
    try {
      await db.runTransaction(async (tx) => {
        await assertActiveWorkerLeaseInTransaction(tx, db, leaseA.lease, tTakeover + 200);
        tx.set(db.collection(WORKER_CHECKPOINTS_COLLECTION).doc(job), {
          cursor: 'corrupted-by-stale-worker-a',
        });
      });
    } catch (err) {
      fenceError = err;
    }
    expect(fenceError).toBeInstanceOf(WorkerFenceViolationError);
    expect(store.has(`${WORKER_CHECKPOINTS_COLLECTION}/${job}`)).toBe(false);

    // 4c. Stale Worker A cannot mark the job complete or delete Worker B's lock
    const finishA = await finishWorkerLease(db, leaseA.lease, 'completed', tTakeover + 300, {
      processedCount: 99,
      checkpointCursor: null,
      hasMoreItems: false,
    });
    expect(finishA).toBe(false);
    expect(store.has(leaseRef(db, job).path)).toBe(true);
    const runDoc = store.get(runRef(db, job, windowKey).path);
    expect(runDoc?.status).toBe('running');
    expect(runDoc?.token).toBe(leaseB.lease.token);

    // 4d. Active Worker B finishes cleanly
    const finishB = await finishWorkerLease(db, leaseB.lease, 'completed', tTakeover + 500, {
      processedCount: 2,
      succeededCount: 2,
      checkpointCursor: null,
      hasMoreItems: false,
    });
    expect(finishB).toBe(true);
    expect(store.get(runRef(db, job, windowKey).path)?.status).toBe('completed');

    // 4e. End-to-end mid-batch fence loss inside runDurableWorkerJob
    const job2 = 'stale_listing_identification' as const;
    const windowKey2 = '2026-12-09T13-fence';
    let clock2 = 1_700_100_000_000;
    const midBatchResult = await runDurableWorkerJob({
      db,
      jobName: job2,
      windowKey: windowKey2,
      items: [{ id: 'opp-1' }, { id: 'opp-2' }],
      leaseTtlMs: 5_000,
      leaseRenewThresholdMs: 500,
      nowMs: () => clock2,
      processItem: async (item) => {
        if (item.id === 'opp-1') {
          // Simulate GC pause exceeding TTL and replacement worker taking over mid-item!
          clock2 += 12_000;
          const takeover = await acquireWorkerLease(db, job2, windowKey2, clock2, 60_000);
          expect(takeover.state).toBe('acquired');
        }
        return { outcome: 'succeeded', detail: `stale-result-${item.id}` };
      },
    });
    expect(midBatchResult.ok).toBe(false);
    if (!midBatchResult.ok) {
      expect(midBatchResult.state).toBe('fence_lost');
      expect(midBatchResult.errorCode).toBe('WORKER_LEASE_FENCED');
    }
    // Stale worker's opp-1 result MUST NOT have been written
    const staleItemPath = `${WORKER_ITEM_IDEMPOTENCY_COLLECTION}/${computeItemIdempotencyDocId(
      job2,
      windowKey2,
      'opp-1'
    )}`;
    expect(store.has(staleItemPath)).toBe(false);
  });

  it('5. persists resumable partial batch checkpoints and never marks partial batches completed', async () => {
    const { db, store } = createMockTransactionalFirestore();
    const job = 'upcoming_deadline_check' as const;
    const windowKey = '2026-12-09T14';
    const items = [
      { id: 'opp-1' },
      { id: 'opp-2' },
      { id: 'opp-3' },
      { id: 'opp-4' },
      { id: 'opp-5' },
    ];
    let clock = 1_700_200_000_000;
    const seen: string[] = [];

    // Batch 1 (items 1-2) -> MUST be partial, NOT completed
    const run1 = await runDurableWorkerJob({
      db,
      jobName: job,
      windowKey,
      items,
      batchSizeLimit: 2,
      nowMs: () => (clock += 100),
      processItem: (item) => {
        seen.push(item.id);
        return { outcome: 'succeeded', detail: 'dispatched' };
      },
    });
    expect(run1.ok).toBe(true);
    if (run1.ok) {
      expect(run1.state).toBe('partial');
      expect(run1.hasMoreItems).toBe(true);
      expect(run1.checkpointCursor).toBe('opp-2');
      expect(run1.batchProcessedCount).toBe(2);
    }
    const runPath = `${WORKER_RUNS_COLLECTION}/${computeWorkerRunDocId(job, windowKey)}`;
    expect(store.get(runPath)?.status).toBe('partial');

    // Batch 2 (items 3-4) -> automatically resumes from persisted checkpointCursor 'opp-2'
    const run2 = await runDurableWorkerJob({
      db,
      jobName: job,
      windowKey,
      items,
      batchSizeLimit: 2,
      nowMs: () => (clock += 100),
      processItem: (item) => {
        seen.push(item.id);
        return { outcome: 'succeeded', detail: 'dispatched' };
      },
    });
    expect(run2.ok).toBe(true);
    if (run2.ok) {
      expect(run2.state).toBe('partial');
      expect(run2.resumedFromCheckpoint).toBe('opp-2');
      expect(run2.checkpointCursor).toBe('opp-4');
      expect(run2.hasMoreItems).toBe(true);
    }

    // Batch 3 (item 5) -> completes the window
    const run3 = await runDurableWorkerJob({
      db,
      jobName: job,
      windowKey,
      items,
      batchSizeLimit: 2,
      nowMs: () => (clock += 100),
      processItem: (item) => {
        seen.push(item.id);
        return { outcome: 'succeeded', detail: 'dispatched' };
      },
    });
    expect(run3.ok).toBe(true);
    if (run3.ok) {
      expect(run3.state).toBe('completed');
      expect(run3.resumedFromCheckpoint).toBe('opp-4');
      expect(run3.checkpointCursor).toBeNull();
      expect(run3.hasMoreItems).toBe(false);
    }
    expect(store.get(runPath)?.status).toBe('completed');
    expect(store.get(runPath)?.processedCount).toBe(5);
    expect(seen).toEqual(['opp-1', 'opp-2', 'opp-3', 'opp-4', 'opp-5']);

    // Direct finishWorkerLease guard: attempting to pass 'completed' with hasMoreItems: true coerces to 'partial'
    const guardLease = await acquireWorkerLease(db, job, '2026-12-09T14-guard', clock, 30_000);
    expect(guardLease.state).toBe('acquired');
    if (guardLease.state === 'acquired') {
      const ok = await finishWorkerLease(db, guardLease.lease, 'completed', clock + 100, {
        hasMoreItems: true,
        checkpointCursor: 'opp-1',
      });
      expect(ok).toBe(true);
      const guardRun = store.get(runRef(db, job, '2026-12-09T14-guard').path);
      expect(guardRun?.status).toBe('partial');
    }
  });

  it('6. recovers cleanly after mid-run worker crash without re-executing committed items', async () => {
    const { db, store } = createMockTransactionalFirestore();
    const job = 'organization_verification_reminders' as const;
    const windowKey = '2026-12-09T15';
    const items = [{ id: 'opp-1' }, { id: 'opp-2' }, { id: 'opp-3' }, { id: 'opp-4' }];
    let clock = 1_700_300_000_000;
    const executed: string[] = [];

    // Worker A acquires lease, commits opp-1 and opp-2 inside fenced transactions, then crashes (no finishWorkerLease)
    const leaseA = await acquireWorkerLease(db, job, windowKey, clock, 5_000);
    expect(leaseA.state).toBe('acquired');
    if (leaseA.state !== 'acquired') throw new Error('expected leaseA');

    for (const id of ['opp-1', 'opp-2']) {
      clock += 100;
      executed.push(id);
      const itemDocId = computeItemIdempotencyDocId(job, windowKey, id);
      await db.runTransaction(async (tx) => {
        await assertActiveWorkerLeaseInTransaction(tx, db, leaseA.lease, clock);
        tx.set(db.collection(WORKER_ITEM_IDEMPOTENCY_COLLECTION).doc(itemDocId), {
          id: itemDocId,
          jobName: job,
          windowKey,
          itemId: id,
          downstreamIdempotencyKey: computeDownstreamIdempotencyKey(job, windowKey, id),
          status: 'succeeded',
          attemptCount: 1,
          detail: 'committed before crash',
          failureCategory: null,
          retryEligible: false,
          nextRetryAtMs: null,
          lastErrorMessage: null,
          lastLeaseToken: leaseA.lease.token,
          firstAttemptAtMs: clock,
          updatedAtMs: clock,
          completedAtMs: clock,
        });
        tx.set(
          runRef(db, job, windowKey),
          {
            processedCount: executed.length,
            succeededCount: executed.length,
            checkpointCursor: id,
            updatedAtMs: clock,
          },
          { merge: true }
        );
      });
    }

    // Lease is still dangling and run is 'running' after crash
    expect(store.get(runRef(db, job, windowKey).path)?.status).toBe('running');

    // Lease expires; Worker B restarts same window
    clock += 10_000;
    const recovered = await runDurableWorkerJob({
      db,
      jobName: job,
      windowKey,
      items,
      nowMs: () => (clock += 100),
      processItem: (item) => {
        executed.push(item.id);
        return { outcome: 'succeeded', detail: 'recovered after crash' };
      },
    });

    expect(recovered.ok).toBe(true);
    if (recovered.ok) {
      expect(recovered.state).toBe('completed');
      expect(recovered.recoveredExpiredLease).toBe(true);
      expect(recovered.resumedFromCheckpoint).toBe('opp-2');
      expect(recovered.batchProcessedCount).toBe(2);
    }
    expect(executed).toEqual(['opp-1', 'opp-2', 'opp-3', 'opp-4']);
  });

  it('7. prevents duplicate item execution via item-level idempotency ledger and provides deterministic downstream idempotency keys', async () => {
    const { db, store } = createMockTransactionalFirestore();
    const job = 'notification_outbox_retry' as const;
    const windowKey = '2026-12-09T16';
    let clock = 1_700_400_000_000;

    // Seed opp-1 as already succeeded in item idempotency ledger even though checkpointCursor is null
    const existingKey = computeItemIdempotencyDocId(job, windowKey, 'opp-1');
    store.set(`${WORKER_ITEM_IDEMPOTENCY_COLLECTION}/${existingKey}`, {
      id: existingKey,
      jobName: job,
      windowKey,
      itemId: 'opp-1',
      downstreamIdempotencyKey: computeDownstreamIdempotencyKey(job, windowKey, 'opp-1'),
      status: 'succeeded',
      attemptCount: 1,
      detail: 'already delivered',
      failureCategory: null,
      retryEligible: false,
      nextRetryAtMs: null,
      lastErrorMessage: null,
      lastLeaseToken: 'prev-token',
      firstAttemptAtMs: clock - 10_000,
      updatedAtMs: clock - 10_000,
      completedAtMs: clock - 10_000,
    });

    const delivered: Array<{ id: string; key: string }> = [];
    const res = await runDurableWorkerJob({
      db,
      jobName: job,
      windowKey,
      items: [{ id: 'opp-1' }, { id: 'opp-2' }],
      nowMs: () => (clock += 100),
      processItem: (item, ctx) => {
        delivered.push({ id: item.id, key: ctx.downstreamIdempotencyKey });
        return { outcome: 'succeeded', detail: 'delivered' };
      },
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.state).toBe('completed');
      expect(res.batchSkippedDuplicateCount).toBe(1);
      expect(res.batchProcessedCount).toBe(1);
    }
    expect(delivered).toEqual([
      {
        id: 'opp-2',
        key: computeDownstreamIdempotencyKey(job, windowKey, 'opp-2'),
      },
    ]);
    expect(delivered[0].key.startsWith('ext_')).toBe(true);
  });

  it('8 & 9. enforces bounded exponential backoff with jitter, isolates per-item failures, and persists dead-letter records', async () => {
    const { db } = createMockTransactionalFirestore();
    const job = 'source_availability_check' as const;
    const windowKey = '2026-12-09T17';
    let clock = 1_700_500_000_000;
    const attemptsByItem: Record<string, number> = {};
    const observedSleeps: number[] = [];

    const res = await runDurableWorkerJob({
      db,
      jobName: job,
      windowKey,
      items: [{ id: 'opp-flaky-ok' }, { id: 'opp-always-503' }, { id: 'opp-invalid-400' }],
      maxItemAttempts: 3,
      baseBackoffMs: 200,
      maxBackoffMs: 5_000,
      jitterRatio: 0.25,
      randomFn: () => 0.5, // Deterministic jitter = +12.5%
      sleepFn: async (ms) => {
        observedSleeps.push(ms);
      },
      nowMs: () => (clock += 50),
      processItem: (item, ctx) => {
        attemptsByItem[item.id] = (attemptsByItem[item.id] ?? 0) + 1;
        if (item.id === 'opp-flaky-ok') {
          if (ctx.attempt === 1) {
            throw new WorkerItemProcessingError('ECONNRESET transient socket failure', 'transient_network', true);
          }
          return { outcome: 'succeeded', detail: 'recovered on attempt 2' };
        }
        if (item.id === 'opp-always-503') {
          throw new WorkerItemProcessingError('Upstream returned HTTP 503', 'upstream_5xx', true);
        }
        throw new WorkerItemProcessingError('Malformed URL schema', 'validation_error', false);
      },
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.state).toBe('completed');
      expect(res.batchProcessedCount).toBe(3);
      expect(res.batchSucceededCount).toBe(1);
      expect(res.batchFailedCount).toBe(2);
      expect(res.batchDeadLetteredCount).toBe(2);
      expect(res.deadLetterIds).toEqual([
        computeDeadLetterDocId(job, windowKey, 'opp-always-503'),
        computeDeadLetterDocId(job, windowKey, 'opp-invalid-400'),
      ]);
    }

    // Attempt counts: flaky=2, retryable-exhausted=3, non-retryable=1
    expect(attemptsByItem).toEqual({
      'opp-flaky-ok': 2,
      'opp-always-503': 3,
      'opp-invalid-400': 1,
    });

    // Exponential backoff + deterministic jitter:
    // attempt 1 -> 200 + 25 = 225ms; attempt 2 -> 400 + 50 = 450ms
    const expectedAttempt1 = computeWorkerRetryBackoffMs({
      attempt: 1,
      baseBackoffMs: 200,
      maxBackoffMs: 5_000,
      jitterRatio: 0.25,
      randomFn: () => 0.5,
    });
    const expectedAttempt2 = computeWorkerRetryBackoffMs({
      attempt: 2,
      baseBackoffMs: 200,
      maxBackoffMs: 5_000,
      jitterRatio: 0.25,
      randomFn: () => 0.5,
    });
    expect(expectedAttempt1).toBe(225);
    expect(expectedAttempt2).toBe(450);
    expect(observedSleeps).toEqual([225, 225, 450]);

    // Verify durable DLQ, runs, and checkpoints via Firestore read APIs
    const [runs, dlqs, checkpoints] = await Promise.all([
      listDurableWorkerRunsFromFirestore({ db, jobName: job }),
      listDurableWorkerDeadLettersFromFirestore({ db, jobName: job }),
      listDurableWorkerCheckpointsFromFirestore({ db }),
    ]);

    expect(runs.length).toBe(1);
    expect(runs[0].succeededCount).toBe(1);
    expect(runs[0].failedCount).toBe(2);
    expect(runs[0].deadLetteredCount).toBe(2);

    expect(dlqs.length).toBe(2);
    const dlq503 = dlqs.find((d) => d.failedItemId === 'opp-always-503');
    const dlq400 = dlqs.find((d) => d.failedItemId === 'opp-invalid-400');
    expect(dlq503?.attemptsExhausted).toBe(3);
    expect(dlq503?.failureCategory).toBe('upstream_5xx');
    expect(dlq503?.retryEligible).toBe(false);
    expect(dlq400?.attemptsExhausted).toBe(1);
    expect(dlq400?.failureCategory).toBe('validation_error');
    expect(dlq400?.retryEligible).toBe(false);

    expect(checkpoints.length).toBe(1);
    expect(checkpoints[0].jobName).toBe(job);
    expect(checkpoints[0].cursor).toBe('opp-invalid-400');
  });

  it('10. fails closed when Firestore is unavailable, rejects unauthorized callers, and isolates in-memory simulation from production', async () => {
    await expect(
      runDurableWorkerJob({
        db: null,
        jobName: 'stale_listing_identification',
        windowKey: '2026-12-09T18',
        items: [{ id: 'opp-1' }],
        processItem: () => ({ outcome: 'succeeded', detail: 'ok' }),
      })
    ).rejects.toBeInstanceOf(DurableWorkerStorageError);

    await expect(listDurableWorkerRunsFromFirestore({ db: null })).rejects.toBeInstanceOf(
      DurableWorkerStorageError
    );
    await expect(listDurableWorkerDeadLettersFromFirestore({ db: null })).rejects.toBeInstanceOf(
      DurableWorkerStorageError
    );
    await expect(listDurableWorkerCheckpointsFromFirestore({ db: null })).rejects.toBeInstanceOf(
      DurableWorkerStorageError
    );

    // Unauthenticated API access fails closed (401)
    const unauthGet = await workersGet(new NextRequest('http://localhost/api/v1/admin/workers'));
    expect(unauthGet.status).toBe(401);

    const unauthPost = await workersPost(
      new NextRequest('http://localhost/api/v1/admin/workers', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jobName: 'stale_listing_identification' }),
      })
    );
    expect(unauthPost.status).toBe(401);

    // Valid scheduler secret with unconfigured Firestore fails closed with 503 (never falls back to in-memory or fixtures)
    const prevSecret = process.env.CRON_WORKER_SECRET;
    process.env.CRON_WORKER_SECRET = 'eligibleiq_durable_scheduler_secret_01b07c_min32chars';
    try {
      const noDbRes = await workersPost(
        new NextRequest('http://localhost/api/v1/admin/workers', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${process.env.CRON_WORKER_SECRET}`,
          },
          body: JSON.stringify({
            jobName: 'stale_listing_identification',
            windowKey: '2026-12-09T18',
          }),
        })
      );
      expect(noDbRes.status).toBe(503);
      const body = await noDbRes.json();
      expect(body.error?.code).toBe('EXTERNAL_PROVIDER_UNCONFIGURED');
    } finally {
      if (prevSecret === undefined) {
        delete process.env.CRON_WORKER_SECRET;
      } else {
        process.env.CRON_WORKER_SECRET = prevSecret;
      }
    }

    // Legacy in-memory runScheduledWorkerJob refuses silent production fallback
    const prevNodeEnv = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    try {
      expect(() =>
        runScheduledWorkerJob({
          jobName: 'stale_listing_identification',
          idempotencyWindowKey: 'prod-guard-check',
          items: [{ id: 'opp-1' }],
          processItem: () => ({ outcome: 'succeeded', detail: 'ok' }),
        })
      ).toThrow('disabled in production');
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
    }

    // Static boundary verification: production worker route never imports synthetic fixtures or in-memory runner
    const workersRouteSrc = readFileSync(
      resolve(ROOT, 'app/api/v1/admin/workers/route.ts'),
      'utf8'
    );
    expect(workersRouteSrc).not.toContain('INITIAL_OPPORTUNITIES');
    expect(workersRouteSrc).not.toContain('runScheduledWorkerJob');
    expect(workersRouteSrc).not.toContain('listWorkerExecutionLogs');
    expect(workersRouteSrc).not.toContain('listWorkerDeadLetterQueue');
    expect(workersRouteSrc).toContain('runDurableWorkerJob');
    expect(workersRouteSrc).toContain('EXTERNAL_PROVIDER_UNCONFIGURED');
  });
});
