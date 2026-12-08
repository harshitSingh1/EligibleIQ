import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { NextRequest } from 'next/server';
import { INITIAL_OPPORTUNITIES } from '@/lib/opportunities-data';
import {
  generateRequestId,
  invalidateAllPublicCaches,
  jsonError,
  jsonSuccess,
  parseBoundedJsonBody,
  requireServerAdminPermission,
} from '@/lib/backend';
import {
  globalIngestionPipeline,
  IngestionModerationLifecycleState,
  IngestionReviewQueueItem,
  executeUnifiedOpportunityExtraction,
  ExtractionInputEnvelope,
} from '@/lib/ingestion/ingestion-pipeline';
import { ConnectorFetchContext } from '@/lib/ingestion/connectors/connector-registry';
import {
  verifyOfficialOpportunityUrl,
  SimulatedHttpHop,
} from '@/lib/ingestion/verification-engine';
import { globalSourceRegistry } from '@/lib/ingestion/source-registry';

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_ing');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  const permCheck = requireServerAdminPermission(authResult, 'view_admin_dashboard');
  if (!permCheck.allowed) {
    return jsonError(permCheck.errorCode, permCheck.message, { requestId });
  }

  const url = new URL(req.url);
  const sourceId = url.searchParams.get('sourceId') || undefined;
  const queueState = url.searchParams.get('queueState') as IngestionModerationLifecycleState | null;
  const reviewType = url.searchParams.get('reviewType') as IngestionReviewQueueItem['reviewType'] | null;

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
  const cronSecretHeader = req.headers.get('x-cron-worker-secret');
  const configuredSecret = process.env.CRON_WORKER_SECRET;

  const isAuthorizedBySecret = Boolean(
    configuredSecret &&
      cronSecretHeader &&
      configuredSecret.trim() === cronSecretHeader.trim()
  );

  const parsed = await parseBoundedJsonBody<{
    action?:
      | 'trigger_source_sync_job'
      | 'resolve_review_queue_item'
      | 'override_extracted_field'
      | 'extract_or_reprocess_record'
      | 'verify_opportunity_url'
      | 'reverify_review_item_links'
      | 'bulk_safe_review_action';
    sourceId?: string;
    idempotencyKey?: string;
    injectedPayload?: ConnectorFetchContext['injectedPayload'];
    reviewItemId?: string;
    reviewItemIds?: string[];
    bulkAction?: 'reverify_links' | 'mark_source_checked' | 'archive_expired';
    url?: string;
    simulatedHops?: SimulatedHttpHop[];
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
      deadline?: string;
      officialUrl?: string;
      compensation?: string;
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

  if (parsed.data.action === 'trigger_source_sync_job') {
    let triggeredByUid: string | null = 'cron-worker';
    if (!isAuthorizedBySecret) {
      const permCheck = requireServerAdminPermission(authResult, 'manage_sources');
      if (!permCheck.allowed) {
        return jsonError(permCheck.errorCode, permCheck.message, { requestId });
      }
      triggeredByUid = permCheck.identity.uid;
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
      existingOpportunities: INITIAL_OPPORTUNITIES,
      injectedPayload: parsed.data.injectedPayload,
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
    const targetUrl = String(parsed.data.url || '').trim();
    if (!targetUrl) {
      return jsonError('VALIDATION_ERROR', 'url is required.', { requestId });
    }
    const sourceRecord = parsed.data.sourceId
      ? globalSourceRegistry.getSourceById(parsed.data.sourceId) || null
      : null;

    const linkResult = await verifyOfficialOpportunityUrl(targetUrl, {
      registeredSource: sourceRecord,
      simulatedHops: parsed.data.simulatedHops,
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
    if (!parsed.data.reviewItemId) {
      return jsonError('VALIDATION_ERROR', 'reviewItemId is required.', { requestId });
    }

    const res = await globalIngestionPipeline.reverifyReviewItemLinks({
      reviewItemId: parsed.data.reviewItemId,
      simulatedHops: parsed.data.simulatedHops,
      bypassCache: true,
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

