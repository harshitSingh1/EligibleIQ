import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { NextRequest } from 'next/server';
import {
  createAdminAuditEvent,
  type AdminActorIdentity,
} from '@/lib/admin/admin-engine';
import {
  evaluateOpportunityFreshness,
  generateRequestId,
  getFirebaseAdminFirestore,
  getPlatformSettingsForBackend,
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
  listActiveWorkerLeasesFromFirestore,
  listDurableWorkerCheckpointsFromFirestore,
  listDurableWorkerDeadLettersFromFirestore,
  listDurableWorkerItemIdempotencyFromFirestore,
  listDurableWorkerRunsFromFirestore,
  normalizeWorkerWindowKey,
  recoverDurableWorkerDeadLetterInFirestore,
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
    const [runs, deadLetters, checkpoints, activeLeases, itemIdempotency] = await Promise.all([
      listDurableWorkerRunsFromFirestore({ jobName, limit: 80 }),
      listDurableWorkerDeadLettersFromFirestore({ jobName, limit: 80 }),
      listDurableWorkerCheckpointsFromFirestore({ limit: 50 }),
      listActiveWorkerLeasesFromFirestore({ limit: 50 }),
      listDurableWorkerItemIdempotencyFromFirestore({ jobName, limit: 100 }),
    ]);

    return jsonSuccess(
      {
        storageMode: 'firestore_durable',
        deliverySemantics: 'at_least_once_with_fenced_leases_and_downstream_idempotency',
        supportedJobs: SCHEDULED_WORKER_JOB_NAMES,
        runs,
        deadLetters,
        checkpoints,
        activeLeases,
        itemIdempotency,
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  } catch (err) {
    if (err instanceof DurableWorkerStorageError) {
      return jsonError(err.code, err.message, {
        status: err.statusCode,
        requestId,
      });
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

  const parsed = await parseBoundedJsonBody<{
    action?: 'run_worker_job' | 'acknowledge_dead_letter' | 'requeue_dead_letter_item';
    deadLetterId?: string;
    reason?: string;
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

  // Authorized, audited dead-letter recovery actions (never force-runs or bypasses leases)
  if (
    parsed.data.action === 'acknowledge_dead_letter' ||
    parsed.data.action === 'requeue_dead_letter_item'
  ) {
    const permCheck = requireServerAdminPermission(authResult, 'manage_sources');
    if (!permCheck.allowed) {
      return jsonError(permCheck.errorCode, permCheck.message, { requestId });
    }

    const db = getFirebaseAdminFirestore();
    if (!db) {
      return jsonError(
        'EXTERNAL_PROVIDER_UNCONFIGURED',
        'Authoritative Firestore worker storage is unavailable. Silent in-memory fallback is disabled.',
        { status: 503, requestId }
      );
    }

    const actor: AdminActorIdentity = {
      uid: permCheck.identity.uid,
      email: permCheck.identity.email ?? '',
      displayName: permCheck.identity.displayName || permCheck.identity.email || permCheck.identity.uid,
      emailVerified: permCheck.identity.emailVerified === true,
      role: permCheck.identity.adminRole,
    };

    const recoveryAction =
      parsed.data.action === 'requeue_dead_letter_item'
        ? 'requeue_for_next_window'
        : 'acknowledge';
    const reason = String(parsed.data.reason || '').trim();
    const deadLetterId = String(parsed.data.deadLetterId || '').trim();

    const auditEvent = createAdminAuditEvent({
      actor,
      action: 'source_updated',
      targetEntityType: 'source',
      targetEntityId: deadLetterId || 'unknown_dlq',
      targetLabel: `Worker dead-letter ${deadLetterId}`,
      previousState: 'dead_lettered',
      newState:
        recoveryAction === 'requeue_for_next_window'
          ? 'requeued_for_next_window'
          : 'acknowledged',
      reason: reason || 'Dead-letter recovery action recorded.',
      timestamp: new Date().toISOString(),
    });

    try {
      const updated = await recoverDurableWorkerDeadLetterInFirestore({
        db,
        deadLetterId,
        action: recoveryAction,
        reason,
        actorUid: actor.uid,
        actorEmail: actor.email,
        auditEventId: auditEvent.id,
      });

      await db.collection('adminAuditLogs').doc(auditEvent.id).set(auditEvent);

      return jsonSuccess(
        {
          storageMode: 'firestore_durable',
          deadLetter: updated,
          auditEvent,
        },
        { requestId, cacheStatus: 'BYPASS' }
      );
    } catch (err) {
      if (err instanceof DurableWorkerStorageError) {
        return jsonError(err.code, err.message, {
          status: err.statusCode,
          requestId,
        });
      }
      return jsonError(
        'INTERNAL_SERVER_ERROR',
        'Dead-letter recovery action could not be persisted.',
        { requestId }
      );
    }
  }

  if (!isAuthorizedBySecret) {
    const permCheck = requireServerAdminPermission(authResult, 'manage_sources');
    if (!permCheck.allowed) {
      return jsonError(permCheck.errorCode, permCheck.message, { requestId });
    }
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

    const { settings: platformSettings } = await getPlatformSettingsForBackend({ db });

    const runRes = await runDurableWorkerJob({
      db,
      jobName,
      windowKey,
      items: authoritativeOpportunities,
      batchSizeLimit:
        parsed.data.batchSizeLimit ?? platformSettings.ingestion.workerBatchSizeLimit,
      startCursor: parsed.data.startCursor ?? null,
      maxItemAttempts:
        parsed.data.maxItemAttempts ?? platformSettings.ingestion.maxWorkerItemAttempts,
      baseBackoffMs: platformSettings.ingestion.workerRetryBaseBackoffMs,
      processItem: (opp, ctx) => {
        const evaluated = evaluateOpportunityFreshness({
          opportunity: opp,
          freshnessDueDays: platformSettings.catalogue.freshnessDueDays,
          staleThresholdDays: platformSettings.catalogue.staleThresholdDays,
          closingSoonWindowDays: platformSettings.catalogue.closingSoonWindowDays,
        });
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
