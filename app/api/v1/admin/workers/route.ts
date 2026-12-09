import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { NextRequest } from 'next/server';
import {
  evaluateOpportunityFreshness,
  generateRequestId,
  getFirebaseAdminFirestore,
  jsonError,
  jsonSuccess,
  parseBoundedJsonBody,
  requireServerAdminPermission,
  SCHEDULED_WORKER_JOB_NAMES,
  type ScheduledWorkerJobName,
} from '@/lib/backend';
import { authorizeScheduler } from '@/lib/backend/workers/durable-worker-lease';
import {
  DurableWorkerStorageError,
  listDurableWorkerCheckpointsFromFirestore,
  listDurableWorkerDeadLettersFromFirestore,
  listDurableWorkerRunsFromFirestore,
  normalizeWorkerWindowKey,
  runDurableWorkerJob,
} from '@/lib/backend/workers/durable-worker-engine';
import { readCatalogueRecord } from '@/lib/catalogue/records';
import type { OpportunityRecord } from '@/lib/opportunities-data';

const MAX_AUTHORITATIVE_OPPORTUNITY_SCAN = 250;

function isAuthorizedSchedulerRequest(req: NextRequest): boolean {
  const configuredSecret = process.env.CRON_WORKER_SECRET;
  if (authorizeScheduler(req.headers.get('authorization'), configuredSecret)) {
    return true;
  }
  const cronSecretHeader = req.headers.get('x-cron-worker-secret');
  if (cronSecretHeader) {
    return authorizeScheduler(`Bearer ${cronSecretHeader}`, configuredSecret);
  }
  return false;
}

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('wrk_ls');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  const permCheck = requireServerAdminPermission(
    authResult,
    'view_admin_dashboard'
  );
  if (!permCheck.allowed) {
    return jsonError(permCheck.errorCode, permCheck.message, { requestId });
  }

  const url = new URL(req.url);
  const rawJobName = url.searchParams.get('jobName')?.trim();
  let jobName: ScheduledWorkerJobName | undefined;
  if (rawJobName) {
    if (!SCHEDULED_WORKER_JOB_NAMES.includes(rawJobName as ScheduledWorkerJobName)) {
      return jsonError(
        'VALIDATION_ERROR',
        `Unsupported worker job "${rawJobName}".`,
        { requestId }
      );
    }
    jobName = rawJobName as ScheduledWorkerJobName;
  }

  try {
    const [runs, deadLetters, checkpoints] = await Promise.all([
      listDurableWorkerRunsFromFirestore({ jobName, limit: 50 }),
      listDurableWorkerDeadLettersFromFirestore({ jobName, limit: 50 }),
      listDurableWorkerCheckpointsFromFirestore({ limit: 50 }),
    ]);

    return jsonSuccess(
      {
        storageMode: 'firestore_durable',
        deliverySemantics: 'at_least_once_with_fenced_leases_and_downstream_idempotency',
        supportedJobs: SCHEDULED_WORKER_JOB_NAMES,
        runs,
        deadLetters,
        checkpoints,
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  } catch (err) {
    if (err instanceof DurableWorkerStorageError) {
      return jsonError(err.code, err.message, { requestId });
    }
    return jsonError(
      'INTERNAL_SERVER_ERROR',
      'Failed to read durable worker execution state from Firestore.',
      { requestId }
    );
  }
}

export async function POST(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('wrk_run');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));
  const isAuthorizedBySecret = isAuthorizedSchedulerRequest(req);

  if (!isAuthorizedBySecret) {
    const permCheck = requireServerAdminPermission(authResult, 'manage_sources');
    if (!permCheck.allowed) {
      return jsonError(permCheck.errorCode, permCheck.message, { requestId });
    }
  }

  const parsed = await parseBoundedJsonBody<{
    jobName?: string;
    windowKey?: string;
    idempotencyWindowKey?: string;
    batchSizeLimit?: number;
    startCursor?: string | null;
    maxItemAttempts?: number;
  }>(req, 32 * 1024);

  if (!parsed.ok) {
    return jsonError(parsed.code, parsed.message, { requestId });
  }

  const jobName = String(parsed.data.jobName || '') as ScheduledWorkerJobName;
  if (!SCHEDULED_WORKER_JOB_NAMES.includes(jobName)) {
    return jsonError(
      'VALIDATION_ERROR',
      `Unsupported worker job "${jobName}".`,
      { requestId }
    );
  }

  let windowKey: string;
  try {
    windowKey = normalizeWorkerWindowKey(
      parsed.data.windowKey ?? parsed.data.idempotencyWindowKey ?? null
    );
  } catch (err) {
    if (err instanceof DurableWorkerStorageError) {
      return jsonError(err.code, err.message, { requestId });
    }
    return jsonError('VALIDATION_ERROR', 'Invalid worker windowKey.', { requestId });
  }

  const db = getFirebaseAdminFirestore();
  if (!db) {
    return jsonError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      'Authoritative Firestore worker storage is unavailable. Silent in-memory fallback is disabled.',
      { requestId }
    );
  }

  try {
    // Load authoritative persisted opportunities from Firestore (never synthetic fixtures)
    const snap = await db
      .collection('opportunities')
      .limit(MAX_AUTHORITATIVE_OPPORTUNITY_SCAN)
      .get();

    const authoritativeOpportunities: OpportunityRecord[] = snap.docs
      .map((doc) =>
        readCatalogueRecord(doc.id, (doc.data() || {}) as Record<string, unknown>, {
          allowDraftStatus: false,
        })
      )
      .filter((opp): opp is OpportunityRecord => opp !== null)
      .sort((a, b) => a.id.localeCompare(b.id));

    const runRes = await runDurableWorkerJob({
      db,
      jobName,
      windowKey,
      items: authoritativeOpportunities,
      batchSizeLimit: parsed.data.batchSizeLimit ?? 25,
      startCursor: parsed.data.startCursor ?? null,
      maxItemAttempts: parsed.data.maxItemAttempts ?? 3,
      processItem: (opp, ctx) => {
        const evaluated = evaluateOpportunityFreshness({ opportunity: opp });
        return {
          outcome: evaluated.createdModerationTask
            ? 'flagged_for_review'
            : 'succeeded',
          detail: `Freshness state: ${evaluated.metadata.freshnessStatus} [idempotency=${ctx.downstreamIdempotencyKey}]`,
          moderationTask: evaluated.createdModerationTask,
        };
      },
    });

    if (!runRes.ok) {
      if (runRes.state === 'busy' || runRes.state === 'fence_lost') {
        return jsonError('CONFLICT', runRes.message, { requestId });
      }
      return jsonError('INTERNAL_SERVER_ERROR', runRes.message, { requestId });
    }

    return jsonSuccess(
      {
        storageMode: 'firestore_durable',
        deliverySemantics: 'at_least_once_with_fenced_leases_and_downstream_idempotency',
        durableRun: runRes,
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  } catch (err) {
    if (err instanceof DurableWorkerStorageError) {
      return jsonError(err.code, err.message, { requestId });
    }
    return jsonError(
      'INTERNAL_SERVER_ERROR',
      'Durable background worker execution failed.',
      { requestId }
    );
  }
}
