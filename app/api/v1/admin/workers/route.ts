import { randomUUID } from 'node:crypto';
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
  MODERATION_ESCALATION_TASKS_COLLECTION,
  listActiveWorkerLeasesFromFirestore,
  listDurableWorkerCheckpointsFromFirestore,
  listDurableWorkerDeadLettersFromFirestore,
  listDurableWorkerItemIdempotencyFromFirestore,
  listDurableWorkerRunsFromFirestore,
  normalizeWorkerWindowKey,
  recoverDurableWorkerDeadLetterInFirestore,
  runDurableWorkerJob,
} from '@/lib/backend/workers/durable-worker-engine';
import { isSafePublicHttpUrl, readCatalogueRecord } from '@/lib/catalogue/records';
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

    let availabilityTasks: Array<{taskId: string; opportunityId: string; opportunityTitle: string; summary: string; createdAtIso: string; reviewUrl?: string}> | null = null;
    let availabilityTasksTruncated = false;
    try {
      const db = getFirebaseAdminFirestore();
      if (db) {
        const tasks = await db.collection(MODERATION_ESCALATION_TASKS_COLLECTION)
          .where('status', '==', 'open_for_human_review').limit(101).get();
        availabilityTasksTruncated = tasks.docs.length > 100;
        availabilityTasks = tasks.docs.slice(0, 100).filter(doc => /^mod_(?:ats|web|manual)_[a-f0-9]{24}$/.test(doc.id))
          .map(doc => {
            const task = doc.data();
            return { taskId: doc.id, opportunityId: String(task.opportunityId || ''),
              opportunityTitle: String(task.opportunityTitle || ''), summary: String(task.summary || ''),
              createdAtIso: String(task.createdAtIso || ''),
              ...(typeof task.reviewUrl === 'string' && task.reviewUrl.startsWith('https://') && isSafePublicHttpUrl(task.reviewUrl) ? { reviewUrl: task.reviewUrl } : {}) };
          });
      }
    } catch { /* Preserve other worker telemetry and label this feed unavailable. */ }

    return jsonSuccess(
      {
        storageMode: 'firestore_durable',
        availabilityTasks, availabilityTasksTruncated,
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
    action?: 'run_worker_job' | 'acknowledge_dead_letter' | 'requeue_dead_letter_item' | 'resolve_availability_task';
    taskId?: string;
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

  if (parsed.data.action === 'resolve_availability_task') {
    const perm = requireServerAdminPermission(authResult, 'approve_reject_opportunity');
    if (!perm.allowed) return jsonError(perm.errorCode, perm.message, { requestId });
    const id = typeof parsed.data.taskId === 'string' ? parsed.data.taskId : '';
    const reason = typeof parsed.data.reason === 'string' ? parsed.data.reason.trim() : '';
    if (!/^mod_(?:ats|web|manual)_[a-f0-9]{24}$/.test(id) || reason.length < 5 || reason.length > 500) {
      return jsonError('VALIDATION_ERROR', 'A valid availability task and factual review note (5–500 characters) are required.', { requestId });
    }
    const db = getFirebaseAdminFirestore();
    if (!db) return jsonError('EXTERNAL_PROVIDER_UNCONFIGURED', 'Authoritative Firestore storage is unavailable.', { requestId });
    try {
      const auditId = 'aud-' + randomUUID();
      const timestamp = new Date().toISOString();
      const resolved = await db.runTransaction(async tx => {
        const ref = db.collection(MODERATION_ESCALATION_TASKS_COLLECTION).doc(id);
        const doc = await tx.get(ref);
        if (!doc.exists || doc.data()?.status !== 'open_for_human_review') return false;
        const task = doc.data()!;
        tx.update(ref, { status: 'resolved', resolvedAtIso: timestamp, resolvedBy: perm.identity.uid, resolutionNote: reason });
        tx.create(db.collection('adminAuditLogs').doc(auditId), {
          id: auditId, actorUid: perm.identity.uid, actorEmail: perm.identity.email || '',
          actorRole: perm.identity.adminRole, action: 'availability_task_resolved',
          targetEntityType: 'opportunity', targetEntityId: task.opportunityId,
          targetLabel: task.opportunityTitle, previousState: 'open_for_human_review', newState: 'resolved',
          reason, timestamp,
        });
        return true;
      });
      if (!resolved) return jsonError('CONFLICT', 'Availability task is missing or already resolved.', { requestId });
      return jsonSuccess({ resolved: true, auditEventId: auditId }, { requestId, cacheStatus: 'BYPASS' });
    } catch {
      return jsonError('INTERNAL_SERVER_ERROR', 'Availability review task could not be resolved.', { requestId });
    }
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
