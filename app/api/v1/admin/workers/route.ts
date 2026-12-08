import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { NextRequest } from 'next/server';
import { INITIAL_OPPORTUNITIES } from '@/lib/opportunities-data';
import {
  applySafeWorkerSourceCheckResult,
  evaluateOpportunityFreshness,
  generateRequestId,
  jsonError,
  jsonSuccess,
  listWorkerDeadLetterQueue,
  listWorkerExecutionLogs,
  parseBoundedJsonBody,
  requireServerAdminPermission,
  runScheduledWorkerJob,
  SCHEDULED_WORKER_JOB_NAMES,
  ScheduledWorkerJobName,
} from '@/lib/backend';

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

  return jsonSuccess(
    {
      supportedJobs: SCHEDULED_WORKER_JOB_NAMES,
      executionLogs: listWorkerExecutionLogs(),
      deadLetterQueue: listWorkerDeadLetterQueue(),
    },
    { requestId, cacheStatus: 'BYPASS' }
  );
}

export async function POST(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('wrk_run');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));
  const cronSecretHeader = req.headers.get('x-cron-worker-secret');
  const configuredSecret = process.env.CRON_WORKER_SECRET;

  const isAuthorizedBySecret = Boolean(
    configuredSecret &&
      cronSecretHeader &&
      configuredSecret.trim() === cronSecretHeader.trim()
  );

  if (!isAuthorizedBySecret) {
    const permCheck = requireServerAdminPermission(authResult, 'manage_sources');
    if (!permCheck.allowed) {
      return jsonError(permCheck.errorCode, permCheck.message, { requestId });
    }
  }

  const parsed = await parseBoundedJsonBody<{
    jobName?: string;
    idempotencyWindowKey?: string;
    batchSizeLimit?: number;
    startCursor?: string | null;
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

  const idempotencyWindowKey =
    String(parsed.data.idempotencyWindowKey || '').trim() ||
    new Date().toISOString().slice(0, 13); // Hourly window default

  const runRes = runScheduledWorkerJob({
    jobName,
    idempotencyWindowKey,
    items: INITIAL_OPPORTUNITIES,
    batchSizeLimit: parsed.data.batchSizeLimit ?? 25,
    startCursor: parsed.data.startCursor ?? null,
    processItem: (opp) => {
      if (jobName === 'source_content_change_detection') {
        const safeCheck = applySafeWorkerSourceCheckResult({
          publishedOpportunity: opp,
          probeResult: {
            checkedAtIso: new Date().toISOString(),
            httpStatus: 200,
            contentHash: `hash_${opp.id}_v1`,
          },
        });
        return {
          outcome: safeCheck.moderationTask ? 'flagged_for_review' : 'succeeded',
          detail: `Evaluated ${opp.id}: ${safeCheck.freshness.freshnessStatus}`,
          moderationTask: safeCheck.moderationTask,
        };
      }

      const evaluated = evaluateOpportunityFreshness({ opportunity: opp });
      return {
        outcome: evaluated.createdModerationTask
          ? 'flagged_for_review'
          : 'succeeded',
        detail: `Freshness state: ${evaluated.metadata.freshnessStatus}`,
        moderationTask: evaluated.createdModerationTask,
      };
    },
  });

  if (!runRes.ok) {
    return jsonError('CONFLICT', runRes.message, { requestId });
  }

  return jsonSuccess(
    {
      executionLog: runRes.executionLog,
    },
    { requestId, cacheStatus: 'BYPASS' }
  );
}
