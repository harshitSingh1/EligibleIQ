import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { NextRequest } from 'next/server';
import {
  generateRequestId,
  getFirebaseAdminFirestore,
  invalidateAllPublicCaches,
  jsonError,
  jsonSuccess,
  parseBoundedJsonBody,
  requireServerAdminPermission,
} from '@/lib/backend';
import {
  acquireWorkerLease,
  authorizeScheduler,
  finishWorkerLease,
  type WorkerLease,
} from '@/lib/backend/workers/durable-worker-lease';
import {
  DurableWorkerStorageError,
  normalizeWorkerWindowKey,
} from '@/lib/backend/workers/durable-worker-engine';
import {
  globalIngestionPipeline,
  IngestionModerationLifecycleState,
  IngestionReviewQueueItem,
  executeUnifiedOpportunityExtraction,
  ExtractionInputEnvelope,
} from '@/lib/ingestion/ingestion-pipeline';
import { ConnectorFetchContext } from '@/lib/ingestion/connectors/connector-registry';
import { verifyOfficialOpportunityUrl } from '@/lib/ingestion/verification-engine';
import {
  globalSourceRegistry,
  validateApprovedSourceForFetch,
} from '@/lib/ingestion/source-registry';
import { secureExternalFetch } from '@/lib/ingestion/secure-external-fetch';
import {
  DurableIngestionStoreError,
  DurableStagingProposalKind,
  DurableStagingStatus,
  getRawRecordsByIdentitiesFromFirestore,
  getSourceFromFirestore,
  listIngestionCheckpointsFromFirestore,
  listIngestionRunsFromFirestore,
  queryStagingItemsFromFirestore,
} from '@/lib/ingestion/durable-firestore-store';
import {
  reviewAndPublishStagingItemServer,
  runDurableIngestionBatch,
} from '@/lib/ingestion/durable-ingestion-orchestrator';
import {
  loadEvidenceAssessmentsByTargets,
  runEvidenceAssessmentBatchServer,
  summarizeEvidenceAssessments,
} from '@/lib/ingestion/evidence-assessment-service';
import { runScheduledCatalogueMaintenance, CATALOGUE_MAINTENANCE_PHASES, type CatalogueMaintenancePhase } from '@/lib/ingestion/scheduled-catalogue-maintenance';
import { runAutomaticAtsRecovery } from '@/lib/ingestion/ats-recovery-planner';
import type { PersistedVerificationAssessment } from '@/lib/ingestion/evidence-verification';
import { CatalogueServiceError } from '@/lib/catalogue/server';
import type { OpportunityRecord } from '@/lib/opportunities-data';

function isAuthorizedSchedulerRequest(req: NextRequest): boolean {
  const configuredSecret = process.env.CRON_WORKER_SECRET;
  const authHeader = req.headers.get('authorization');
  if (authorizeScheduler(authHeader, configuredSecret)) {
    return true;
  }
  const cronSecretHeader = req.headers.get('x-cron-worker-secret');
  if (cronSecretHeader) {
    return authorizeScheduler(`Bearer ${cronSecretHeader}`, configuredSecret);
  }
  return false;
}

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_ing');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  const permCheck = requireServerAdminPermission(authResult, 'view_admin_dashboard');
  if (!permCheck.allowed) {
    return jsonError(permCheck.errorCode, permCheck.message, { requestId });
  }

  const url = new URL(req.url);
  const mode = url.searchParams.get('mode');
  const sourceId = url.searchParams.get('sourceId') || undefined;
  const queueState = url.searchParams.get('queueState') as IngestionModerationLifecycleState | null;
  const reviewType = url.searchParams.get('reviewType') as IngestionReviewQueueItem['reviewType'] | null;
  const stagingStatus = url.searchParams.get('stagingStatus') as DurableStagingStatus | 'all' | null;
  const proposalKind = url.searchParams.get('proposalKind') as DurableStagingProposalKind | 'all' | null;
  const stagingSearch = (url.searchParams.get('stagingSearch') || '').trim() || undefined;
  const stagingCursor = (url.searchParams.get('stagingCursor') || '').trim() || undefined;
  const rawPageSize = url.searchParams.get('stagingPageSize');
  let stagingPageSize = 50;
  if (rawPageSize !== null && rawPageSize.trim() !== '') {
    const parsedSize = Number(rawPageSize);
    if (!Number.isInteger(parsedSize) || parsedSize < 1 || parsedSize > 100) {
      return jsonError(
        'VALIDATION_ERROR',
        'stagingPageSize must be an integer between 1 and 100.',
        { status: 400, requestId }
      );
    }
    stagingPageSize = parsedSize;
  }

  if (mode === 'durable') {
    try {
      const [runs, stagingResult, checkpoints] = await Promise.all([
        listIngestionRunsFromFirestore({ limit: 50 }),
        queryStagingItemsFromFirestore({
          sourceId,
          status: stagingStatus || 'all',
          proposalKind: proposalKind || 'all',
          search: stagingSearch,
          pageSize: stagingPageSize,
          cursor: stagingCursor,
        }),
        listIngestionCheckpointsFromFirestore({ limit: 300 }),
      ]);
      const rawRecords =
        stagingResult.items.length > 0
          ? await getRawRecordsByIdentitiesFromFirestore(
              stagingResult.items.map((item) => item.ingestionIdentityId)
            )
          : [];
      const evidenceAssessmentByStagingId: Record<string, PersistedVerificationAssessment> =
        stagingResult.items.length > 0
          ? await loadEvidenceAssessmentsByTargets(
              stagingResult.items.map((item) => ({
                targetKind: 'staging_item' as const,
                targetId: item.id,
              }))
            ).catch(() => ({}))
          : {};
      const verificationSummary = summarizeEvidenceAssessments(
        Object.values(evidenceAssessmentByStagingId)
      );
      return jsonSuccess(
        {
          mode: 'durable',
          runs,
          rawRecords,
          stagingItems: stagingResult.items,
          evidenceAssessmentByStagingId,
          verificationSummary,
          stagingPagination: {
            pageSize: stagingResult.pageSize,
            hasMore: stagingResult.hasMore,
            nextCursor: stagingResult.nextCursor,
            truncated: stagingResult.truncated,
            counts: stagingResult.counts,
          },
          checkpoints,
        },
        { requestId, cacheStatus: 'BYPASS' }
      );
    } catch (err) {
      if (err instanceof DurableIngestionStoreError) {
        return jsonError(err.code, err.message, { status: err.statusCode, requestId });
      }
      return jsonError(
        'INTERNAL_SERVER_ERROR',
        'Failed to load durable ingestion records from Firestore.',
        { status: 500, requestId }
      );
    }
  }

  return jsonSuccess(
    {
      syncJobs: globalIngestionPipeline.listSyncJobs(sourceId),
      rawRecords: globalIngestionPipeline.listRawRecords(sourceId),
      reviewQueue: globalIngestionPipeline.listReviewQueueItems({
        sourceId,
        queueState: queueState || undefined,
        reviewType: reviewType || undefined,
      }),
      provenanceRecords: globalIngestionPipeline.listProvenanceRecords(),
      operationalHealth: globalIngestionPipeline.computeOperationalHealthSummary(),
    },
    { requestId, cacheStatus: 'BYPASS' }
  );
}

export async function POST(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_ing_act');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));
  const isAuthorizedBySecret = isAuthorizedSchedulerRequest(req);

  const parsed = await parseBoundedJsonBody<{
    action?:
      | 'run_durable_ingestion_batch'
      | 'recover_incomplete_ats'
      | 'maintain_catalogue'
      | 'review_durable_staging_item'
      | 'assess_evidence_verification'
      | 'trigger_source_sync_job'
      | 'resolve_review_queue_item'
      | 'override_extracted_field'
      | 'extract_or_reprocess_record'
      | 'verify_opportunity_url'
      | 'reverify_review_item_links'
      | 'bulk_safe_review_action';
    maintenancePhase?: CatalogueMaintenancePhase;
    sourceId?: string;
    sourceIds?: string[];
    maxSourcesPerBatch?: number;
    maxRecordsPerSource?: number;
    ignoreBackoff?: boolean;
    windowKey?: string;
    idempotencyWindowKey?: string;
    stagingId?: string;
    stagingIds?: string[];
    opportunityId?: string;
    opportunityIds?: string[];
    targetKind?: 'staging_item' | 'opportunity';
    scope?: 'pending_review' | 'staging' | 'opportunities' | 'all';
    verifyLive?: boolean;
    authorizeLiveVerification?: boolean;
    persist?: boolean;
    mode?: 'dry_run' | 'apply';
    maxRecords?: number;
    maxHttpRequests?: number;
    expectedContentHash?: string | null;
    verificationStatus?: OpportunityRecord['verificationStatus'];
    verificationMethod?: string;
    verificationNotes?: string;
    expectedUpdatedAt?: string | null;
    expectedMaterialChangeHash?: string | null;
    idempotencyKey?: string;
    injectedPayload?: ConnectorFetchContext['injectedPayload'];
    reviewItemId?: string;
    reviewItemIds?: string[];
    bulkAction?: 'reverify_links' | 'mark_source_checked' | 'archive_expired';
    url?: string;
    simulatedHops?: unknown;
    decision?:
      | 'approve_and_publish'
      | 'mark_source_checked'
      | 'confirm_official_source'
      | 'mark_eligibility_checked'
      | 'mark_deadline_checked'
      | 'confirm_deadline'
      | 'correct_fields'
      | 'resolve_material_changes'
      | 'request_clarification'
      | 'archive'
      | 'mark_explicitly_closed'
      | 'reject';
    reviewerNotes?: string;
    explicitUnknownDeadlineAccepted?: boolean;
    fieldOverrides?: {
      title?: string;
      organization?: string;
      summary?: string;
      deadline?: string;
      officialUrl?: string;
      applicationUrl?: string;
      compensation?: string;
      location?: string;
    };
    fieldName?:
      | 'title'
      | 'organization'
      | 'deadline'
      | 'compensation'
      | 'officialApplicationUrl'
      | 'eligibility';
    fieldAction?: 'accepted' | 'edited' | 'rejected';
    newValue?: string;
    reason?: string;
    envelope?: ExtractionInputEnvelope;
    enableGeminiAssist?: boolean;
  }>(req, 128 * 1024);

  if (!parsed.ok) {
    return jsonError(parsed.code, parsed.message, { requestId });
  }

  if (parsed.data.action === 'maintain_catalogue') {
    const authorization = req.headers.get('authorization');
    // New scheduler action deliberately accepts a bearer secret only; neither
    // ordinary admin sessions nor caller-supplied opportunity IDs grant it.
    if (!authorizeScheduler(authorization, process.env.CRON_WORKER_SECRET)) {
      return jsonError('FORBIDDEN', 'Scheduler authentication required.', { requestId });
    }
    const phase = parsed.data.maintenancePhase;
    if (!phase || !CATALOGUE_MAINTENANCE_PHASES.includes(phase) || !parsed.data.windowKey) {
      return jsonError('VALIDATION_ERROR', 'A valid maintenance phase and windowKey are required.', { requestId });
    }
    const db = getFirebaseAdminFirestore();
    if (!db) return jsonError('EXTERNAL_PROVIDER_UNCONFIGURED', 'Authoritative Firestore storage is unavailable.', { requestId });
    try {
      const maintenance = await runScheduledCatalogueMaintenance(authorization, { db, phase, windowKey: parsed.data.windowKey });
      return jsonSuccess({ maintenance }, { requestId, cacheStatus: 'BYPASS' });
    } catch (error) {
      if (error instanceof DurableIngestionStoreError || error instanceof DurableWorkerStorageError) {
        return jsonError(error.code, error.message, { requestId });
      }
      return jsonError('INTERNAL_SERVER_ERROR', 'Catalogue maintenance failed.', { requestId });
    }
  }

  if (parsed.data.action === 'run_durable_ingestion_batch' || parsed.data.action === 'recover_incomplete_ats') {
    const recoverIncomplete = parsed.data.action === 'recover_incomplete_ats';
    const recoveryPreview = recoverIncomplete && parsed.data.mode !== 'apply';
    let triggeredBy = 'cron-worker';
    if (!isAuthorizedBySecret) {
      const permCheck = requireServerAdminPermission(authResult, 'manage_sources');
      if (!permCheck.allowed) {
        return jsonError(permCheck.errorCode, permCheck.message, { requestId });
      }
      triggeredBy = permCheck.identity.uid;
    }

    if (
      parsed.data.injectedPayload !== undefined ||
      parsed.data.simulatedHops !== undefined
    ) {
      return jsonError(
        'VALIDATION_ERROR',
        'injectedPayload and simulatedHops are forbidden on durable ingestion runs.',
        { requestId }
      );
    }

    const sourceIds = Array.isArray(parsed.data.sourceIds)
      ? parsed.data.sourceIds.map((s) => String(s || '').trim()).filter(Boolean)
      : parsed.data.sourceId
        ? [String(parsed.data.sourceId).trim()]
        : undefined;

    const rawWindowKey = parsed.data.windowKey ?? parsed.data.idempotencyWindowKey;
    const useWorkerLease = !recoveryPreview && (isAuthorizedBySecret || Boolean(rawWindowKey) || recoverIncomplete);

    let lease: WorkerLease | null = null;
    let leaseDb: ReturnType<typeof getFirebaseAdminFirestore> = null;
    let effectiveWindowKey: string | null = null;

    if (useWorkerLease) {
      try {
        const baseWindowKey = normalizeWorkerWindowKey(rawWindowKey ?? null);
        effectiveWindowKey = normalizeWorkerWindowKey(recoverIncomplete ? `ats-recovery_${baseWindowKey}` : baseWindowKey);
      } catch (err) {
        if (err instanceof DurableWorkerStorageError) {
          return jsonError(err.code, err.message, { requestId });
        }
        return jsonError('VALIDATION_ERROR', 'Invalid worker windowKey.', { requestId });
      }

      leaseDb = getFirebaseAdminFirestore();
      if (!leaseDb) {
        return jsonError(
          'EXTERNAL_PROVIDER_UNCONFIGURED',
          'Authoritative Firestore worker lease storage is unavailable.',
          { requestId }
        );
      }

      const leaseAttempt = await acquireWorkerLease(
        leaseDb,
        'source_content_change_detection',
        effectiveWindowKey
      );
      if (leaseAttempt.state === 'completed') {
        return jsonSuccess(
          {
            alreadyCompleted: true,
            windowKey: effectiveWindowKey,
            run: null,
          },
          { requestId, cacheStatus: 'BYPASS' }
        );
      }
      if (leaseAttempt.state === 'busy') {
        return jsonError(
          'CONFLICT',
          'Durable ingestion worker already holds an active lease.',
          { requestId }
        );
      }
      if (leaseAttempt.state === 'acquired') {
        lease = leaseAttempt.lease;
      }
    }

    try {
      const recoveryDb = recoverIncomplete ? (leaseDb || getFirebaseAdminFirestore()) : null;
      if (recoverIncomplete && !recoveryDb) {
        throw new DurableIngestionStoreError('EXTERNAL_PROVIDER_UNCONFIGURED', 'Authoritative Firestore ingestion storage is unavailable.', 503);
      }
      const recovery = recoveryDb ? await runAutomaticAtsRecovery({
        db: recoveryDb, nowMs: Date.now(), sourceIds, triggeredBy,
        triggerType: isAuthorizedBySecret ? 'scheduled_worker' : 'manual_admin',
        mode: recoveryPreview ? 'dry_run' : 'apply',
        maxTargets: parsed.data.maxRecords, maxSources: parsed.data.maxSourcesPerBatch,
      }) : null;
      const run = recovery ? recovery.run : await runDurableIngestionBatch({
        sourceIds,
        triggeredBy,
        triggerType: isAuthorizedBySecret ? 'scheduled_worker' : 'manual_admin',
        maxSourcesPerBatch: parsed.data.maxSourcesPerBatch,
        maxRecordsPerSource: parsed.data.maxRecordsPerSource,
        ignoreBackoff: Boolean(parsed.data.ignoreBackoff),
        enableGeminiAssist: parsed.data.enableGeminiAssist,
      });

      if (lease && leaseDb) {
        const finalized = await finishWorkerLease(
          leaseDb,
          lease,
          'completed',
          Date.now(),
          {
            processedCount: run?.sourcesEvaluated ?? 0,
            succeededCount: run?.sourcesSucceeded ?? 0,
            failedCount: run?.sourcesFailed ?? 0,
            hasMoreItems: false,
            checkpointCursor: null,
          }
        );
        if (!finalized) {
          return jsonError(
            'CONFLICT',
            'Durable ingestion lease expired or was superseded before finalization.',
            { requestId }
          );
        }
      }

      return jsonSuccess(
        {
          run,
          ...(recovery ? { recovery } : {}),
          ...(effectiveWindowKey ? { windowKey: effectiveWindowKey } : {}),
        },
        { requestId, cacheStatus: 'BYPASS' }
      );
    } catch (err) {
      if (lease && leaseDb) {
        try {
          await finishWorkerLease(leaseDb, lease, 'failed', Date.now(), {
            retryEligible: true,
            lastErrorMessage: err instanceof Error ? err.message.slice(0, 500) : 'Ingestion batch error',
          });
        } catch {
          // Do not mask primary failure
        }
      }
      if (err instanceof DurableIngestionStoreError) {
        return jsonError(err.code, err.message, { requestId });
      }
      return jsonError(
        'INTERNAL_SERVER_ERROR',
        'Durable ingestion batch execution failed.',
        { requestId }
      );
    }
  }

  if (parsed.data.action === 'review_durable_staging_item') {
    if (!authResult.authenticated || !authResult.identity) {
      return jsonError(
        'UNAUTHENTICATED',
        'Verified administrative authentication is required to review staged ingestion items.',
        { requestId }
      );
    }

    const stagingId = String(parsed.data.stagingId || '').trim();
    const decision = parsed.data.decision;
    if (!stagingId || (decision !== 'approve_and_publish' && decision !== 'reject')) {
      return jsonError(
        'VALIDATION_ERROR',
        'stagingId and decision ("approve_and_publish" or "reject") are required.',
        { requestId }
      );
    }

    try {
      const reviewRes = await reviewAndPublishStagingItemServer(authResult.identity, {
        stagingId,
        decision,
        reason: parsed.data.reason ?? parsed.data.reviewerNotes,
        verificationStatus: parsed.data.verificationStatus,
        verificationMethod: parsed.data.verificationMethod,
        verificationNotes: parsed.data.verificationNotes,
        expectedUpdatedAt: parsed.data.expectedUpdatedAt,
        expectedMaterialChangeHash: parsed.data.expectedMaterialChangeHash,
        fieldOverrides: parsed.data.fieldOverrides,
      });

      if (reviewRes.publicProjectionSynced) {
        invalidateAllPublicCaches();
      }

      return jsonSuccess(reviewRes, { requestId, cacheStatus: 'BYPASS' });
    } catch (err) {
      if (err instanceof CatalogueServiceError || err instanceof DurableIngestionStoreError) {
        return jsonError(err.code, err.message, { status: err.statusCode, requestId });
      }
      return jsonError(
        'INTERNAL_SERVER_ERROR',
        'Failed to resolve durable ingestion staging item.',
        { requestId }
      );
    }
  }

  if (parsed.data.action === 'assess_evidence_verification') {
    const permCheck = requireServerAdminPermission(
      authResult,
      'approve_reject_opportunity'
    );
    if (!permCheck.allowed) {
      return jsonError(permCheck.errorCode, permCheck.message, { requestId });
    }
    if (
      parsed.data.injectedPayload !== undefined ||
      parsed.data.simulatedHops !== undefined
    ) {
      return jsonError(
        'VALIDATION_ERROR',
        'injectedPayload and simulatedHops are forbidden on evidence verification endpoints.',
        { status: 400, requestId }
      );
    }

    const stagingIds = Array.isArray(parsed.data.stagingIds)
      ? parsed.data.stagingIds.map((id) => String(id || '').trim()).filter(Boolean)
      : parsed.data.stagingId
        ? [String(parsed.data.stagingId).trim()]
        : undefined;
    const opportunityIds = Array.isArray(parsed.data.opportunityIds)
      ? parsed.data.opportunityIds.map((id) => String(id || '').trim()).filter(Boolean)
      : parsed.data.opportunityId
        ? [String(parsed.data.opportunityId).trim()]
        : undefined;

    try {
      const summary = await runEvidenceAssessmentBatchServer(permCheck.identity, {
        targetKind: parsed.data.targetKind,
        stagingIds,
        opportunityIds,
        scope: parsed.data.scope,
        sourceId: parsed.data.sourceId ? String(parsed.data.sourceId).trim() : undefined,
        verifyLive: parsed.data.verifyLive === true,
        authorizeLiveVerification: parsed.data.authorizeLiveVerification === true,
        persist: parsed.data.persist === true || parsed.data.mode === 'apply',
        mode: parsed.data.mode,
        maxRecords: parsed.data.maxRecords,
        maxHttpRequests: parsed.data.maxHttpRequests,
        expectedUpdatedAt: parsed.data.expectedUpdatedAt,
        expectedContentHash: parsed.data.expectedContentHash,
        expectedMaterialChangeHash: parsed.data.expectedMaterialChangeHash,
      });

      return jsonSuccess(summary, { requestId, cacheStatus: 'BYPASS' });
    } catch (err) {
      if (err instanceof DurableIngestionStoreError || err instanceof CatalogueServiceError) {
        return jsonError(err.code, err.message, { status: err.statusCode, requestId });
      }
      return jsonError(
        'INTERNAL_SERVER_ERROR',
        'Automated evidence verification assessment failed.',
        { requestId }
      );
    }
  }

  if (parsed.data.action === 'trigger_source_sync_job') {
    let triggeredByUid: string | null = 'cron-worker';
    if (!isAuthorizedBySecret) {
      const permCheck = requireServerAdminPermission(authResult, 'manage_sources');
      if (!permCheck.allowed) {
        return jsonError(permCheck.errorCode, permCheck.message, { requestId });
      }
      triggeredByUid = permCheck.identity.uid;
    }

    if (
      parsed.data.injectedPayload !== undefined ||
      parsed.data.simulatedHops !== undefined
    ) {
      return jsonError(
        'VALIDATION_ERROR',
        'Synthetic injectedPayload and simulatedHops are forbidden on production ingestion endpoints.',
        { requestId }
      );
    }

    const sourceId = String(parsed.data.sourceId || '').trim();
    if (!sourceId) {
      return jsonError('VALIDATION_ERROR', 'sourceId is required.', { requestId });
    }

    const idempotencyKey =
      String(parsed.data.idempotencyKey || '').trim() ||
      `sync-${sourceId}-${Date.now()}`;

    const result = await globalIngestionPipeline.executeSourceSyncJob({
      sourceId,
      triggerType: isAuthorizedBySecret ? 'scheduled_worker' : 'manual_admin',
      idempotencyKey,
      existingOpportunities: [],
      triggeredByUid,
    });

    return jsonSuccess(
      {
        job: result.job,
        wasIdempotentReplay: result.wasIdempotentReplay,
        rawRecordsCount: result.rawRecords.length,
        reviewItemsCreatedCount: result.reviewItemsCreated.length,
        reviewItemsCreated: result.reviewItemsCreated,
        deduplicationResults: result.deduplicationResults,
        operationalHealth: globalIngestionPipeline.computeOperationalHealthSummary(),
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  }

  if (parsed.data.action === 'verify_opportunity_url') {
    const permCheck = requireServerAdminPermission(authResult, 'manage_sources');
    if (!permCheck.allowed) {
      return jsonError(permCheck.errorCode, permCheck.message, { requestId });
    }
    if (parsed.data.simulatedHops !== undefined) {
      return jsonError(
        'VALIDATION_ERROR',
        'simulatedHops cannot be supplied to production verification endpoints.',
        { requestId }
      );
    }
    const targetUrl = String(parsed.data.url || '').trim();
    if (!targetUrl) {
      return jsonError('VALIDATION_ERROR', 'url is required.', { requestId });
    }
    const sourceId = String(parsed.data.sourceId || '').trim();
    if (!sourceId) {
      return jsonError(
        'VALIDATION_ERROR',
        'An approved registered sourceId is required to verify external URLs.',
        { requestId }
      );
    }
    let sourceRecord = null;
    try {
      sourceRecord = await getSourceFromFirestore(sourceId);
    } catch {
      sourceRecord = null;
    }
    if (!sourceRecord) {
      sourceRecord = globalSourceRegistry.getSourceById(sourceId) || null;
    }
    const governance = validateApprovedSourceForFetch(sourceRecord, targetUrl);
    if (!sourceRecord || !governance.allowed) {
      return jsonError(
        'FORBIDDEN',
        governance.reasons.join('; ') || 'Target URL is not permitted for an approved active source.',
        { requestId }
      );
    }

    const linkResult = await verifyOfficialOpportunityUrl(targetUrl, {
      registeredSource: sourceRecord,
      secureFetcher: (url, opts) =>
        secureExternalFetch(url, {
          ...opts,
          approvedSource: sourceRecord,
        }),
    });

    return jsonSuccess({ linkVerification: linkResult }, { requestId, cacheStatus: 'BYPASS' });
  }

  if (parsed.data.action === 'reverify_review_item_links') {
    const permCheck = requireServerAdminPermission(
      authResult,
      'approve_reject_opportunity'
    );
    if (!permCheck.allowed) {
      return jsonError(permCheck.errorCode, permCheck.message, { requestId });
    }
    if (parsed.data.simulatedHops !== undefined) {
      return jsonError(
        'VALIDATION_ERROR',
        'simulatedHops cannot be supplied to production verification endpoints.',
        { requestId }
      );
    }
    if (!parsed.data.reviewItemId) {
      return jsonError('VALIDATION_ERROR', 'reviewItemId is required.', { requestId });
    }

    const res = await globalIngestionPipeline.reverifyReviewItemLinks({
      reviewItemId: parsed.data.reviewItemId,
      bypassCache: true,
      secureFetcher: (url, opts) => secureExternalFetch(url, opts),
    });

    if (!res.success) {
      return jsonError('VALIDATION_ERROR', res.errors.join(' '), { requestId });
    }

    return jsonSuccess(
      {
        reviewItem: res.reviewItem,
        linkVerification: res.linkVerification,
        operationalHealth: globalIngestionPipeline.computeOperationalHealthSummary(),
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  }

  if (parsed.data.action === 'bulk_safe_review_action') {
    const permCheck = requireServerAdminPermission(
      authResult,
      'approve_reject_opportunity'
    );
    if (!permCheck.allowed) {
      return jsonError(permCheck.errorCode, permCheck.message, { requestId });
    }
    if (
      !Array.isArray(parsed.data.reviewItemIds) ||
      parsed.data.reviewItemIds.length === 0 ||
      !parsed.data.bulkAction
    ) {
      return jsonError(
        'VALIDATION_ERROR',
        'reviewItemIds (non-empty array) and bulkAction are required.',
        { requestId }
      );
    }

    const bulkRes = await globalIngestionPipeline.executeBulkSafeQueueAction({
      reviewItemIds: parsed.data.reviewItemIds,
      action: parsed.data.bulkAction,
      reviewerUid: permCheck.identity.uid,
      reviewerEmail: permCheck.identity.email || 'admin@eligibleiq.in',
      notes: String(parsed.data.reviewerNotes || 'Safe bulk queue action'),
      secureFetcher: (url, opts) => secureExternalFetch(url, opts),
    });

    return jsonSuccess(
      {
        ...bulkRes,
        operationalHealth: globalIngestionPipeline.computeOperationalHealthSummary(),
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  }

  if (parsed.data.action === 'override_extracted_field') {
    const permCheck = requireServerAdminPermission(
      authResult,
      'approve_reject_opportunity'
    );
    if (!permCheck.allowed) {
      return jsonError(permCheck.errorCode, permCheck.message, { requestId });
    }

    if (!parsed.data.reviewItemId || !parsed.data.fieldName || !parsed.data.fieldAction) {
      return jsonError(
        'VALIDATION_ERROR',
        'reviewItemId, fieldName, and fieldAction are required.',
        { requestId }
      );
    }

    const res = globalIngestionPipeline.applyModeratorFieldOverride({
      reviewItemId: parsed.data.reviewItemId,
      fieldName: parsed.data.fieldName,
      action: parsed.data.fieldAction,
      newValue: parsed.data.newValue,
      reviewerUid: permCheck.identity.uid,
      reviewerEmail: permCheck.identity.email || 'admin@eligibleiq.in',
      reason: String(parsed.data.reason || 'Moderator field review'),
    });

    if (!res.success) {
      return jsonError('VALIDATION_ERROR', res.errors.join(' '), { requestId });
    }

    return jsonSuccess(
      {
        reviewItem: res.reviewItem,
        updatedFieldEvidence: res.updatedFieldEvidence,
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  }

  if (parsed.data.action === 'extract_or_reprocess_record') {
    const permCheck = requireServerAdminPermission(authResult, 'manage_sources');
    if (!permCheck.allowed) {
      return jsonError(permCheck.errorCode, permCheck.message, { requestId });
    }

    if (!parsed.data.envelope) {
      return jsonError('VALIDATION_ERROR', 'envelope is required.', { requestId });
    }

    const extraction = await executeUnifiedOpportunityExtraction({
      envelope: parsed.data.envelope,
      enableGeminiAssist: Boolean(parsed.data.enableGeminiAssist),
    });

    return jsonSuccess({ extraction }, { requestId, cacheStatus: 'BYPASS' });
  }

  if (parsed.data.action === 'resolve_review_queue_item') {
    const permCheck = requireServerAdminPermission(
      authResult,
      'approve_reject_opportunity'
    );
    if (!permCheck.allowed) {
      return jsonError(permCheck.errorCode, permCheck.message, { requestId });
    }

    if (!parsed.data.reviewItemId || !parsed.data.decision) {
      return jsonError(
        'VALIDATION_ERROR',
        'reviewItemId and decision are required.',
        { requestId }
      );
    }

    const res = globalIngestionPipeline.resolveReviewQueueItem({
      reviewItemId: parsed.data.reviewItemId,
      reviewerUid: permCheck.identity.uid,
      reviewerEmail: permCheck.identity.email || 'admin@eligibleiq.in',
      decision: parsed.data.decision,
      reviewerNotes: String(parsed.data.reviewerNotes || ''),
      explicitUnknownDeadlineAccepted: Boolean(
        parsed.data.explicitUnknownDeadlineAccepted
      ),
      fieldOverrides: parsed.data.fieldOverrides,
    });

    if (!res.success) {
      return jsonError('VALIDATION_ERROR', res.errors.join(' '), { requestId });
    }

    if (res.publishedOpportunity) {
      invalidateAllPublicCaches();
    }

    return jsonSuccess(
      {
        reviewItem: res.reviewItem,
        publishedOpportunity: res.publishedOpportunity || null,
        operationalHealth: globalIngestionPipeline.computeOperationalHealthSummary(),
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  }

  return jsonError(
    'VALIDATION_ERROR',
    'Unsupported ingestion pipeline action.',
    { requestId }
  );
}

