import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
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
}

const leaseRef = (db: Firestore, job: ScheduledWorkerJobName) => db.collection('workerRuns').doc('lease_' + job);
const runRef = (db: Firestore, job: ScheduledWorkerJobName, windowKey: string) =>
  db.collection('workerRuns').doc('run_' + createHash('sha256').update(job + ':' + windowKey).digest('hex'));

function validate(job: ScheduledWorkerJobName, windowKey: string, nowMs: number, ttlMs: number) {
  if (!SCHEDULED_WORKER_JOB_NAMES.includes(job) || !/^[A-Za-z0-9_-]{1,96}$/.test(windowKey) ||
      !Number.isSafeInteger(nowMs) || nowMs < 0 || !Number.isSafeInteger(ttlMs) || ttlMs < 1000 || ttlMs > 900000) {
    throw new Error('Invalid worker lease parameters');
  }
}

/** Durable lock per job, with a separate completed-window idempotency record.
 * This is coordination only: callers must fence ALL durable effects with the lease
 * in the same transaction and use downstream idempotency keys for external effects.
 */
export async function acquireWorkerLease(db: Firestore, job: ScheduledWorkerJobName, windowKey: string,
  nowMs = Date.now(), ttlMs = 120000): Promise<{ state: 'acquired'; lease: WorkerLease } | { state: 'busy' | 'completed' }> {
  validate(job, windowKey, nowMs, ttlMs);
  const token = randomUUID();
  const lock = leaseRef(db, job);
  const run = runRef(db, job, windowKey);
  return db.runTransaction(async tx => {
    const [lockSnap, runSnap] = await Promise.all([tx.get(lock), tx.get(run)]);
    if (runSnap.data()?.status === 'completed') return { state: 'completed' };
    const current = lockSnap.data();
    if (current && typeof current.expiresAtMs === 'number' && current.expiresAtMs > nowMs) return { state: 'busy' };
    const lease = { job, windowKey, token, expiresAtMs: nowMs + ttlMs };
    tx.set(lock, { ...lease, kind: 'lease' });
    tx.set(run, { job, windowKey, token, status: 'running', startedAtMs: nowMs }, { merge: true });
    return { state: 'acquired', lease };
  });
}

/** Completion is fenced: an expired or replaced worker cannot acknowledge a run. */
export async function finishWorkerLease(db: Firestore, lease: WorkerLease,
  status: 'completed' | 'failed', nowMs = Date.now()): Promise<boolean> {
  const lock = leaseRef(db, lease.job);
  const run = runRef(db, lease.job, lease.windowKey);
  return db.runTransaction(async tx => {
    const [lockSnap, runSnap] = await Promise.all([tx.get(lock), tx.get(run)]);
    const current = lockSnap.data();
    if (!current || current.token !== lease.token || current.windowKey !== lease.windowKey ||
        typeof current.expiresAtMs !== 'number' || current.expiresAtMs <= nowMs ||
        runSnap.data()?.token !== lease.token || runSnap.data()?.status !== 'running') return false;
    tx.set(run, { status, finishedAtMs: nowMs }, { merge: true });
    tx.delete(lock);
    return true;
  });
}
