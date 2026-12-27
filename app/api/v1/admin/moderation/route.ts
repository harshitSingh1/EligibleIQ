import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { NextRequest } from 'next/server';
import {
  createAdminAuditEvent,
  hasAdminPermission,
  mapLifecycleToOpportunityFields,
  type AdminActorIdentity,
  type AdminAuditActionType,
  type AdminAuditEvent,
  type AdminRole,
  type ModerationReviewRecord,
  type OpportunityLifecycleStatus,
} from '@/lib/admin/admin-engine';
import {
  executeAdminCampaignModeration,
  executeAdminOrganizationVerificationDecision,
  type AdminOrgVerificationDecision,
  type OrganizationAccount,
  type OrganizationCampaignRecord,
  type OrganizationOpportunitySubmission,
} from '@/lib/organizations/organization-engine';
import {
  CatalogueServiceError,
  loadAdminOpportunityCatalogue,
  moderateOpportunityServer,
} from '@/lib/catalogue/server';
import {
  buildBulkReviewReport,
  formatBulkReviewReportAsCsv,
  type BulkReviewReport,
} from '@/lib/catalogue/bulk-import-and-review';
import {
  DurableIngestionStoreError,
  getRawRecordsByIdentitiesFromFirestore,
  getSourceFromFirestore,
  listSourcesFromFirestore,
  listStagingItemsFromFirestore,
  queryStagingItemsFromFirestore,
  type DurableIngestionStagingItem,
  type DurableRawRecordDocument,
  type DurableStagingProposalKind,
  type DurableStagingStatus,
  type StagingQueryResult,
} from '@/lib/ingestion/durable-firestore-store';
import { reviewAndPublishStagingItemServer } from '@/lib/ingestion/durable-ingestion-orchestrator';
import {
  assessStagingItemOnServer,
  loadEvidenceAssessmentsByTargets,
  runEvidenceAssessmentBatchServer,
  summarizeEvidenceAssessments,
} from '@/lib/ingestion/evidence-assessment-service';
import type {
  PersistedVerificationAssessment,
  VerificationReadiness,
} from '@/lib/ingestion/evidence-verification';
import type { SourceRegistryRecord } from '@/lib/ingestion/source-registry';
import {
  generateRequestId,
  getFirebaseAdminFirestore,
  invalidateAllPublicCaches,
  jsonError,
  jsonSuccess,
  listDurableAdminRoles,
  listModerationEscalationTasks,
  mutateDurableAdminRole,
  parseBoundedJsonBody,
  requireServerAdminPermission,
} from '@/lib/backend';
import type { IssueReportRecord, OpportunityRecord } from '@/lib/opportunities-data';

function toActor(identity: {
  uid: string;
  email: string | null;
  displayName?: string | null;
  emailVerified?: boolean;
  adminRole: AdminRole;
}): AdminActorIdentity {
  return {
    uid: identity.uid,
    email: identity.email ?? '',
    displayName: identity.displayName || identity.email || identity.uid,
    emailVerified: identity.emailVerified === true,
    role: identity.adminRole,
  };
}

function normalizeTs(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate?: unknown }).toDate === 'function'
  ) {
    try {
      return (value as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_mod');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  const permCheck = requireServerAdminPermission(
    authResult,
    'view_admin_dashboard'
  );
  if (!permCheck.allowed) {
    return jsonError(permCheck.errorCode, permCheck.message, { requestId });
  }

  const url = new URL(req.url);
  const exportFormat = (url.searchParams.get('export') || '').trim().toLowerCase();
  const includeInbox = url.searchParams.get('include') === 'inbox' || exportFormat === 'csv' || exportFormat === 'json';

  const roleAccess = requireServerAdminPermission(authResult, 'view_users_and_roles');
  const registryResult = roleAccess.allowed
    ? await listDurableAdminRoles()
    : { ok: true as const, backend: 'restricted', roles: [], auditEvents: [] };
  if (!registryResult.ok) {
    return jsonError('EXTERNAL_PROVIDER_UNCONFIGURED', registryResult.message, {
      status: 503,
      requestId,
    });
  }

  if (!includeInbox) {
    return jsonSuccess(
      {
        actor: {
          uid: permCheck.identity.uid,
          email: permCheck.identity.email,
          adminRole: permCheck.identity.adminRole,
        },
        backend: registryResult.backend,
        activeAdminRoleRecords: registryResult.roles.filter(
          (r) => r.status === 'active'
        ),
        adminRoleAuditTrail: registryResult.auditEvents,
        moderationEscalationTasks: listModerationEscalationTasks(),
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  }

  // Unified D06.05 Moderation Inbox Hydration from Authoritative Firestore Collections
  const db = getFirebaseAdminFirestore();
  if (!db) {
    return jsonError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      'Authoritative moderation storage is temporarily unavailable.',
      { status: 503, requestId }
    );
  }

  const isExportRequest = exportFormat === 'csv' || exportFormat === 'json';

  let stagingPageSize = 20;
  const rawPageSize = url.searchParams.get('stagingPageSize');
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

  const rawStagingStatus = (url.searchParams.get('stagingStatus') || 'all').trim();
  const stagingStatus = (
    ['pending_review', 'approved_published', 'rejected', 'superseded', 'all'].includes(
      rawStagingStatus
    )
      ? rawStagingStatus
      : 'all'
  ) as DurableStagingStatus | 'all';

  const rawProposalKind = (url.searchParams.get('proposalKind') || 'all').trim();
  const proposalKind = (
    ['new_discovery', 'material_change_proposal', 'closure_detected_proposal', 'all'].includes(
      rawProposalKind
    )
      ? rawProposalKind
      : 'all'
  ) as DurableStagingProposalKind | 'all';

  const sourceIdFilter = (url.searchParams.get('sourceId') || '').trim() || undefined;
  const stagingSearch = (url.searchParams.get('stagingSearch') || '').trim() || undefined;
  const stagingCursor = (url.searchParams.get('stagingCursor') || '').trim() || undefined;
  const rawReadinessFilter = (url.searchParams.get('verificationReadiness') || 'all').trim();
  const verificationReadinessFilter = (
    ['ready_for_human_review', 'needs_evidence', 'blocked', 'all'].includes(rawReadinessFilter)
      ? rawReadinessFilter
      : 'all'
  ) as VerificationReadiness | 'all';

  const [
    catRes,
    stagingRes,
    exportPendingRes,
    orgSnap,
    subSnap,
    campSnap,
    reportSnap,
    auditSnap,
  ] = await Promise.allSettled([
    loadAdminOpportunityCatalogue(permCheck.identity),
    isExportRequest
      ? Promise.resolve<StagingQueryResult | null>(null)
      : queryStagingItemsFromFirestore({
          db,
          sourceId: sourceIdFilter,
          status: stagingStatus,
          proposalKind,
          search: stagingSearch,
          pageSize: stagingPageSize,
          cursor: stagingCursor,
        }),
    isExportRequest
      ? listStagingItemsFromFirestore({
          db,
          status: 'pending_review',
          limit: 500,
        })
      : Promise.resolve<DurableIngestionStagingItem[]>([]),
    db.collection('organizations').limit(200).get(),
    db.collection('organizationOpportunitySubmissions').limit(200).get(),
    db.collection('campaigns').limit(200).get(),
    db.collection('reports').limit(200).get(),
    db.collection('adminAuditLogs').orderBy('timestamp', 'desc').limit(120).get(),
  ]);

  if (stagingRes.status === 'rejected' && stagingRes.reason instanceof DurableIngestionStoreError) {
    if (stagingRes.reason.statusCode === 400) {
      return jsonError(stagingRes.reason.code, stagingRes.reason.message, {
        status: 400,
        requestId,
      });
    }
  }

  const stagingResult: StagingQueryResult | null =
    stagingRes.status === 'fulfilled' ? stagingRes.value : null;

  const stagingItems: DurableIngestionStagingItem[] = isExportRequest
    ? exportPendingRes.status === 'fulfilled'
      ? exportPendingRes.value
      : []
    : stagingResult?.items ?? [];

  let rawRecords: DurableRawRecordDocument[] = [];
  let rawRecordsAvailable = isExportRequest
    ? true
    : stagingRes.status === 'fulfilled';

  if (!isExportRequest && stagingRes.status === 'fulfilled' && stagingItems.length > 0) {
    try {
      rawRecords = await getRawRecordsByIdentitiesFromFirestore(
        stagingItems.map((s) => s.ingestionIdentityId),
        { db }
      );
      rawRecordsAvailable = true;
    } catch {
      rawRecords = [];
      rawRecordsAvailable = false;
    }
  }

  const opportunities: OpportunityRecord[] =
    catRes.status === 'fulfilled' ? catRes.value.opportunities : [];
  const organizations: OrganizationAccount[] =
    orgSnap.status === 'fulfilled'
      ? orgSnap.value.docs.map((d) => ({ ...(d.data() as OrganizationAccount), id: d.id }))
      : [];
  const submissions: OrganizationOpportunitySubmission[] =
    subSnap.status === 'fulfilled'
      ? subSnap.value.docs.map((d) => ({
          ...(d.data() as OrganizationOpportunitySubmission),
          id: d.id,
        }))
      : [];
  const campaigns: OrganizationCampaignRecord[] =
    campSnap.status === 'fulfilled'
      ? campSnap.value.docs.map((d) => ({
          ...(d.data() as OrganizationCampaignRecord),
          id: d.id,
        }))
      : [];
  const reports: IssueReportRecord[] =
    reportSnap.status === 'fulfilled'
      ? reportSnap.value.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            reporterId: typeof data.reporterId === 'string' ? data.reporterId : '',
            opportunityId: typeof data.opportunityId === 'string' ? data.opportunityId : '',
            opportunityTitle:
              typeof data.opportunityTitle === 'string'
                ? data.opportunityTitle
                : 'Untitled listing',
            reason: (typeof data.reason === 'string'
              ? data.reason
              : 'Other') as IssueReportRecord['reason'],
            details: typeof data.details === 'string' ? data.details : '',
            status:
              data.status === 'resolved' || data.status === 'dismissed'
                ? data.status
                : 'open',
            resolutionNotes:
              typeof data.resolutionNotes === 'string' ? data.resolutionNotes : '',
            createdAt: normalizeTs(data.createdAt),
          };
        })
      : [];
  const auditLogs: AdminAuditEvent[] =
    auditSnap.status === 'fulfilled'
      ? auditSnap.value.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            ...(data as unknown as AdminAuditEvent),
            id: d.id,
            timestamp: normalizeTs(data.timestamp) || normalizeTs(data.createdAt) || '',
          };
        })
      : [];

  const oppById = new Map(opportunities.map((o) => [o.id, o]));
  const publishedOpportunities = opportunities.filter((o) => o.status === 'published');
  const rawByIdentity = new Map(rawRecords.map((r) => [r.ingestionIdentityId, r]));

  const evidenceAssessmentByStagingId: Record<string, PersistedVerificationAssessment> = {};
  if (stagingItems.length > 0 || isExportRequest) {
    try {
      const targets = [
        ...stagingItems.map((s) => ({ targetKind: 'staging_item' as const, targetId: s.id })),
        ...opportunities
          .filter((o) => o.status === 'pending_review')
          .map((o) => ({ targetKind: 'opportunity' as const, targetId: o.id })),
      ];
      const persistedMap = await loadEvidenceAssessmentsByTargets(targets, { db });

      const missingStaging = stagingItems.filter((s) => !persistedMap[s.id]);
      let sourceMap = new Map<string, SourceRegistryRecord>();
      if (missingStaging.length > 0) {
        const distinctSourceIds = Array.from(new Set(missingStaging.map((s) => s.sourceId)));
        if (distinctSourceIds.length <= 15) {
          const loadedSources = await Promise.all(
            distinctSourceIds.map((sid) => getSourceFromFirestore(sid, { db }).catch(() => null))
          );
          for (const src of loadedSources) {
            if (src) sourceMap.set(src.id, src);
          }
        } else {
          const allSources = await listSourcesFromFirestore({ db, limit: 350 }).catch(() => []);
          sourceMap = new Map(allSources.map((src) => [src.id, src]));
        }
      }

      const nowAssessmentIso = new Date().toISOString();
      for (const s of stagingItems) {
        if (persistedMap[s.id]) {
          evidenceAssessmentByStagingId[s.id] = persistedMap[s.id];
        } else {
          evidenceAssessmentByStagingId[s.id] = assessStagingItemOnServer(
            {
              stagingItem: s,
              rawRecord: rawByIdentity.get(s.ingestionIdentityId) || null,
              canonicalOpportunity: s.targetOpportunityId
                ? oppById.get(s.targetOpportunityId) || null
                : null,
              sourceRecord: sourceMap.get(s.sourceId) || null,
              publishedOpportunities,
              nowIso: nowAssessmentIso,
            },
            {
              uid: permCheck.identity.uid,
              email: permCheck.identity.email || permCheck.identity.uid,
            }
          );
        }
      }
      for (const o of opportunities) {
        if (o.status === 'pending_review' && persistedMap[o.id]) {
          evidenceAssessmentByStagingId[o.id] = persistedMap[o.id];
        }
      }
    } catch {
      // Fail-open cleanly without blocking existing moderation inbox loading
    }
  }

  const filteredStagingItems =
    verificationReadinessFilter === 'all'
      ? stagingItems
      : stagingItems.filter(
          (s) => evidenceAssessmentByStagingId[s.id]?.readiness === verificationReadinessFilter
        );

  const verificationSummary = summarizeEvidenceAssessments(
    stagingItems
      .map((s) => evidenceAssessmentByStagingId[s.id])
      .filter((a): a is PersistedVerificationAssessment => Boolean(a))
  );

  let reviewReport: BulkReviewReport | null = null;
  if (
    catRes.status === 'fulfilled' &&
    (isExportRequest ? exportPendingRes.status === 'fulfilled' : stagingRes.status === 'fulfilled')
  ) {
    try {
      const nowIso = new Date().toISOString();
      reviewReport = buildBulkReviewReport({
        pendingOpportunities: opportunities.filter((o) => o.status === 'pending_review'),
        pendingStagingItems: filteredStagingItems.filter((s) => s.status === 'pending_review'),
        publishedOpportunities,
        evidenceAssessmentsByTargetId: evidenceAssessmentByStagingId,
        referenceNowIso: nowIso,
      });
    } catch {
      reviewReport = null;
    }
  }

  if (isExportRequest) {
    if (
      catRes.status !== 'fulfilled' ||
      exportPendingRes.status !== 'fulfilled' ||
      !reviewReport
    ) {
      return jsonError(
        'UPSTREAM_UNAVAILABLE',
        'Candidate review export could not be generated because authoritative catalogue or staging data is unavailable.',
        { status: 503, requestId }
      );
    }
    if (exportFormat === 'csv') {
      const csv = formatBulkReviewReportAsCsv(reviewReport);
      return new Response(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="eligibleiq-moderation-review.csv"',
          'Cache-Control': 'no-store',
        },
      });
    }
    return new Response(JSON.stringify(reviewReport, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="eligibleiq-moderation-review.json"',
        'Cache-Control': 'no-store',
      },
    });
  }

  return jsonSuccess(
    {
      actor: {
        uid: permCheck.identity.uid,
        email: permCheck.identity.email,
        adminRole: permCheck.identity.adminRole,
      },
      inbox: {
        opportunities,
        stagingItems: filteredStagingItems,
        rawRecords,
        evidenceAssessmentByStagingId,
        verificationSummary,
        organizations,
        submissions,
        campaigns,
        reports,
        auditLogs,
        reviewReport,
        stagingPagination: stagingResult
          ? {
              pageSize: stagingResult.pageSize,
              hasMore: stagingResult.hasMore,
              nextCursor: stagingResult.nextCursor,
              truncated: stagingResult.truncated,
              counts: stagingResult.counts,
            }
          : null,
        availability: {
          opportunities: catRes.status === 'fulfilled',
          staging: stagingRes.status === 'fulfilled',
          rawRecords: rawRecordsAvailable,
          submissions: subSnap.status === 'fulfilled',
          organizations: orgSnap.status === 'fulfilled',
          campaigns: campSnap.status === 'fulfilled',
          reports: reportSnap.status === 'fulfilled',
          auditLogs: auditSnap.status === 'fulfilled',
          reviewReport: reviewReport !== null,
          truncated: Boolean(stagingResult?.truncated),
        },
      },
      moderationEscalationTasks: listModerationEscalationTasks(),
    },
    { requestId, cacheStatus: 'BYPASS' }
  );
}

export async function POST(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_act');
  try {
    return await handleModerationPost(req, requestId);
  } catch (err) {
    console.error('Moderation action failed', {
      requestId,
      code: err instanceof Error && 'code' in err ? String(err.code).slice(0,40) : 'unknown',
    });
    return jsonError('INTERNAL_SERVER_ERROR',
      'We couldn’t confirm your changes. Refresh the queue and check the current status before trying again.',
      {status: 500, requestId});
  }
}

async function handleModerationPost(req: NextRequest, requestId: string) {
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  if (!authResult.authenticated || !authResult.identity) {
    return jsonError(
      authResult.errorCode || 'UNAUTHENTICATED',
      authResult.errorMessage || 'Authentication is required.',
      { requestId }
    );
  }

  const parsed = await parseBoundedJsonBody<{
    action?:
      | 'bootstrap_super_admin'
      | 'mutate_admin_role'
      | 'invalidate_public_caches'
      | 'moderate_opportunity_review'
      | 'moderate_staging_item'
      | 'assess_evidence_verification'
      | 'moderate_organization_verification'
      | 'moderate_campaign'
      | 'resolve_student_report';
    bootstrapSecret?: string;
    targetUid?: string;
    targetEmail?: string;
    targetDisplayName?: string;
    newRole?: AdminRole;
    reason?: string;
    // Opportunity moderation
    opportunityId?: string;
    // Staging moderation & evidence assessment
    stagingId?: string;
    stagingIds?: string[];
    opportunityIds?: string[];
    targetKind?: 'staging_item' | 'opportunity';
    scope?: 'pending_review' | 'staging' | 'opportunities' | 'all';
    sourceId?: string;
    verifyLive?: boolean;
    authorizeLiveVerification?: boolean;
    persist?: boolean;
    mode?: 'dry_run' | 'apply';
    maxRecords?: number;
    maxHttpRequests?: number;
    expectedContentHash?: string | null;
    injectedPayload?: unknown;
    simulatedHops?: unknown;
    verificationNotes?: string;
    expectedUpdatedAt?: string | null;
    expectedMaterialChangeHash?: string | null;
    decision?:
      | ModerationReviewRecord['decision']
      | 'archive'
      | AdminOrgVerificationDecision
      | 'approve_and_publish'
      | 'request_changes'
      | 'pause'
      | 'reject';
    reviewNotes?: string;
    verificationStatus?: OpportunityRecord['verificationStatus'];
    verificationMethod?: string;
    preventSelfApproval?: boolean;
    // Organization verification
    organizationId?: string;
    internalReviewerNotes?: string;
    // Campaign moderation
    campaignId?: string;
    // Report resolution
    reportId?: string;
    resolution?: 'resolved' | 'dismissed';
  }>(req, 48 * 1024);

  if (!parsed.ok) {
    return jsonError(parsed.code, parsed.message, { requestId });
  }

  if (parsed.data.action === 'bootstrap_super_admin') {
    return jsonError(
      'FORBIDDEN',
      'Runtime Super Admin secret bootstrapping is disabled. Legacy admin migrations must be executed via the documented migration procedure.',
      { requestId }
    );
  }

  if (parsed.data.action === 'mutate_admin_role') {
    const permCheck = requireServerAdminPermission(
      authResult,
      'manage_admin_roles'
    );
    if (!permCheck.allowed) {
      return jsonError(permCheck.errorCode, permCheck.message, { requestId });
    }

    if (
      typeof parsed.data.targetUid !== 'string' ||
      typeof parsed.data.targetEmail !== 'string' ||
      !['super_admin', 'admin', 'moderator', 'viewer', 'none'].includes(
        String(parsed.data.newRole)
      ) ||
      (parsed.data.reason !== undefined && typeof parsed.data.reason !== 'string') ||
      (parsed.data.targetDisplayName !== undefined &&
        typeof parsed.data.targetDisplayName !== 'string')
    ) {
      return jsonError(
        'VALIDATION_ERROR',
        'Valid target identity and explicit role are required.',
        { requestId }
      );
    }
    const mutation = await mutateDurableAdminRole({
      actor: permCheck.identity,
      targetUid: parsed.data.targetUid || '',
      targetEmail: parsed.data.targetEmail || '',
      targetDisplayName: parsed.data.targetDisplayName,
      newRole: parsed.data.newRole || 'none',
      reason: parsed.data.reason || '',
    });

    if (!mutation.ok) {
      const apiErrorCode =
        mutation.errorCode === 'ROLE_STORAGE_UNAVAILABLE'
          ? 'EXTERNAL_PROVIDER_UNCONFIGURED'
          : mutation.errorCode === 'ROLE_PERSISTENCE_FAILED'
            ? 'INTERNAL_SERVER_ERROR'
            : mutation.errorCode;
      return jsonError(apiErrorCode, mutation.message, {
        status: mutation.statusCode,
        requestId,
      });
    }

    return jsonSuccess(
      {
        record: mutation.record,
        audit: mutation.audit,
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  }

  if (parsed.data.action === 'invalidate_public_caches') {
    const permCheck = requireServerAdminPermission(
      authResult,
      'approve_reject_opportunity'
    );
    if (!permCheck.allowed) {
      return jsonError(permCheck.errorCode, permCheck.message, { requestId });
    }
    invalidateAllPublicCaches();
    return jsonSuccess(
      { cachesInvalidated: true },
      { requestId, cacheStatus: 'BYPASS' }
    );
  }

  // Action 4: Authoritative Server-Side Opportunity Moderation & Resubmission Review (D06.05)
  if (parsed.data.action === 'moderate_opportunity_review') {
    const oppId = String(parsed.data.opportunityId || '').trim();
    const decision = String(parsed.data.decision || '').trim();
    const reason = String(parsed.data.reason || '').trim();
    const reviewNotes = String(parsed.data.reviewNotes || '').trim();

    if (!oppId) {
      return jsonError('VALIDATION_ERROR', 'opportunityId is required.', { requestId });
    }

    // Route publish / reject / archive directly through moderateOpportunityServer
    if (
      decision === 'approve_and_publish' ||
      decision === 'reject' ||
      decision === 'archive'
    ) {
      const targetStatus =
        decision === 'approve_and_publish'
          ? 'published'
          : decision === 'archive'
            ? 'archived'
            : 'rejected';
      try {
        const result = await moderateOpportunityServer(authResult.identity, {
          opportunityId: oppId,
          targetStatus,
          reason: reason || reviewNotes,
          verificationStatus: parsed.data.verificationStatus,
          verificationMethod: parsed.data.verificationMethod,
          verificationNotes: reviewNotes || reason || undefined,
          preventSelfApproval: parsed.data.preventSelfApproval !== false,
        });
        return jsonSuccess(result, { requestId, cacheStatus: 'BYPASS' });
      } catch (err) {
        if (err instanceof CatalogueServiceError) {
          return jsonError(err.code, err.message, { status: err.statusCode, requestId });
        }
        return jsonError('UPSTREAM_UNAVAILABLE', 'Opportunity moderation could not be persisted.', {
          status: 503,
          requestId,
        });
      }
    }

    // Support 'approve' (Approved, awaiting publish) & 'request_changes' (Draft + explicit feedback)
    if (decision === 'approve' || decision === 'request_changes') {
      const permCheck = requireServerAdminPermission(
        authResult,
        'approve_reject_opportunity'
      );
      if (!permCheck.allowed) {
        return jsonError(permCheck.errorCode, permCheck.message, { requestId });
      }

      if (decision === 'request_changes' && reason.length < 5) {
        return jsonError(
          'VALIDATION_ERROR',
          'Requesting changes requires an explicit reason (at least 5 characters).',
          { requestId }
        );
      }

      const db = getFirebaseAdminFirestore();
      if (!db) {
        return jsonError(
          'EXTERNAL_PROVIDER_UNCONFIGURED',
          'Authoritative Firestore storage is unavailable.',
          { status: 503, requestId }
        );
      }

      const actor = toActor(permCheck.identity);
      const nowIso = new Date().toISOString();
      const oppRef = db.collection('opportunities').doc(oppId);
      const snap = await oppRef.get();
      if (!snap.exists) {
        return jsonError('NOT_FOUND', `Opportunity "${oppId}" was not found.`, { requestId });
      }

      const existing = { ...(snap.data() as OpportunityRecord), id: snap.id };
      if (
        decision === 'approve' &&
        parsed.data.preventSelfApproval !== false &&
        existing.createdBy === actor.uid &&
        actor.role === 'moderator'
      ) {
        return jsonError(
          'FORBIDDEN',
          'Self-approval policy: Moderators cannot approve their own submitted opportunity.',
          { requestId }
        );
      }

      const targetLifecycle: OpportunityLifecycleStatus =
        decision === 'approve' ? 'approved' : 'draft';
      const mapped = mapLifecycleToOpportunityFields(
        targetLifecycle,
        parsed.data.verificationStatus || existing.verificationStatus
      );
      const todayIst = `${nowIso.slice(0, 10)} IST`;

      const updated: OpportunityRecord = {
        ...existing,
        status: mapped.status,
        lifecycleState: mapped.lifecycleState,
        verificationStatus: mapped.verificationStatus,
        lastChecked: todayIst,
        ...(decision === 'approve'
          ? { lastVerifiedAt: todayIst, verifiedBy: actor.email }
          : {}),
        verificationNotes:
          reviewNotes || reason || existing.verificationNotes || '',
        revisionCount: (existing.revisionCount || 0) + 1,
      };

      const auditAction: AdminAuditActionType =
        decision === 'approve' ? 'opportunity_approved' : 'opportunity_changes_requested';
      const auditEvent = createAdminAuditEvent({
        actor,
        action: auditAction,
        targetEntityType: 'opportunity',
        targetEntityId: oppId,
        targetLabel: `${existing.title} (${existing.organization})`,
        previousState: existing.status,
        newState: updated.status,
        reason: reason || reviewNotes || 'Moderator review decision recorded.',
        timestamp: nowIso,
      });

      const batch = db.batch();
      batch.set(oppRef, updated);
      batch.set(db.collection('adminAuditLogs').doc(auditEvent.id), auditEvent);

      // Sync linked organization submission if present so partner portal sees feedback
      const subRef = db.collection('organizationOpportunitySubmissions').doc(oppId);
      const subDoc = await subRef.get();
      if (subDoc.exists) {
        batch.update(subRef, {
          workflowState: decision === 'approve' ? 'approved' : 'needs_changes',
          reviewerFeedback: reason || reviewNotes || '',
          updatedAt: nowIso,
        });
      }

      await batch.commit();
      invalidateAllPublicCaches();

      return jsonSuccess(
        {
          opportunity: updated,
          auditEvent,
        },
        { requestId, cacheStatus: 'BYPASS' }
      );
    }

    return jsonError('VALIDATION_ERROR', `Unsupported opportunity decision "${decision}".`, {
      requestId,
    });
  }

  // Action 5: Authoritative Server-Side Organization Verification Decision (D06.05)
  if (parsed.data.action === 'moderate_organization_verification') {
    const permCheck = requireServerAdminPermission(
      authResult,
      'approve_reject_opportunity'
    );
    if (!permCheck.allowed) {
      return jsonError(permCheck.errorCode, permCheck.message, { requestId });
    }

    const organizationId = String(parsed.data.organizationId || '').trim();
    const decision = String(parsed.data.decision || '').trim() as AdminOrgVerificationDecision;
    const validDecisions: AdminOrgVerificationDecision[] = [
      'under_review',
      'approve_verified',
      'request_more_info',
      'reject',
      'suspend',
    ];
    if (!organizationId || !validDecisions.includes(decision)) {
      return jsonError(
        'VALIDATION_ERROR',
        'Valid organizationId and verification decision are required.',
        { requestId }
      );
    }

    const db = getFirebaseAdminFirestore();
    if (!db) {
      return jsonError(
        'EXTERNAL_PROVIDER_UNCONFIGURED',
        'Authoritative organization storage is unavailable.',
        { status: 503, requestId }
      );
    }

    const orgRef = db.collection('organizations').doc(organizationId);
    const snap = await orgRef.get();
    if (!snap.exists) {
      return jsonError('NOT_FOUND', `Organization "${organizationId}" was not found.`, {
        requestId,
      });
    }

    const existingOrg = { ...(snap.data() as OrganizationAccount), id: snap.id };
    const actor = toActor(permCheck.identity);
    const nowIso = new Date().toISOString();

    const outcome = executeAdminOrganizationVerificationDecision({
      organization: existingOrg,
      adminActor: actor,
      decision,
      decisionReason: String(parsed.data.reason || ''),
      internalReviewerNotes: String(parsed.data.internalReviewerNotes || ''),
      nowIso,
    });

    if (!outcome.success || !outcome.updatedOrganization) {
      return jsonError(
        'VALIDATION_ERROR',
        outcome.error || 'Organization verification decision failed.',
        { requestId }
      );
    }

    const batch = db.batch();
    batch.update(orgRef, { ...outcome.updatedOrganization }, {lastUpdateTime: snap.updateTime!});
    if (outcome.auditEvent) {
      batch.set(
        db.collection('adminAuditLogs').doc(outcome.auditEvent.id),
        outcome.auditEvent
      );
    }
    await batch.commit();
    invalidateAllPublicCaches();

    return jsonSuccess(
      {
        organization: outcome.updatedOrganization,
        auditEvent: outcome.auditEvent || null,
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  }

  // Action 6: Authoritative Server-Side Campaign Approval / Moderation (D06.05)
  if (parsed.data.action === 'moderate_campaign') {
    const permCheck = requireServerAdminPermission(
      authResult,
      'approve_reject_opportunity'
    );
    if (!permCheck.allowed) {
      return jsonError(permCheck.errorCode, permCheck.message, { requestId });
    }

    const campaignId = String(parsed.data.campaignId || '').trim();
    const decision = String(parsed.data.decision || '').trim();
    const reason = String(parsed.data.reason || '').trim();

    if (
      !campaignId ||
      !['approve_and_publish', 'request_changes', 'pause', 'reject', 'archive'].includes(
        decision
      )
    ) {
      return jsonError(
        'VALIDATION_ERROR',
        'Valid campaignId and campaign moderation decision are required.',
        { requestId }
      );
    }

    if (
      decision === 'approve_and_publish' &&
      !hasAdminPermission(permCheck.identity.adminRole, 'publish_opportunity')
    ) {
      return jsonError(
        'FORBIDDEN',
        'Only Admin or Super Admin roles can publish campaigns publicly.',
        { requestId }
      );
    }

    if (
      decision === 'archive' &&
      !hasAdminPermission(permCheck.identity.adminRole, 'archive_expire_opportunity')
    ) {
      return jsonError(
        'FORBIDDEN',
        'Only Admin or Super Admin roles can archive campaigns.',
        { requestId }
      );
    }

    if (
      (decision === 'reject' || decision === 'request_changes' || decision === 'pause') &&
      reason.length < 5
    ) {
      return jsonError(
        'VALIDATION_ERROR',
        'A clear moderator reason (minimum 5 characters) is required for this campaign action.',
        { requestId }
      );
    }

    const db = getFirebaseAdminFirestore();
    if (!db) {
      return jsonError(
        'EXTERNAL_PROVIDER_UNCONFIGURED',
        'Authoritative campaign storage is unavailable.',
        { status: 503, requestId }
      );
    }

    const campRef = db.collection('campaigns').doc(campaignId);
    const snap = await campRef.get();
    if (!snap.exists) {
      return jsonError('NOT_FOUND', `Campaign "${campaignId}" was not found.`, {
        requestId,
      });
    }

    const existingCamp = { ...(snap.data() as OrganizationCampaignRecord), id: snap.id };
    const actor = toActor(permCheck.identity);
    const nowIso = new Date().toISOString();

    let updatedCampaign: OrganizationCampaignRecord;
    if (decision === 'archive') {
      updatedCampaign = {
        ...existingCamp,
        status: 'Archived',
        publicVisibility: false,
        reviewerFeedback: reason || 'Archived by administrator.',
        updatedAt: nowIso,
      };
    } else {
      const mappedDecision: 'approve_and_publish' | 'reject' | 'pause' =
        decision === 'approve_and_publish'
          ? 'approve_and_publish'
          : decision === 'pause'
            ? 'pause'
            : 'reject';
      const outcome = executeAdminCampaignModeration({
        campaign: existingCamp,
        adminActor: actor,
        decision: mappedDecision,
        reason,
        nowIso,
      });
      if (!outcome.success || !outcome.updatedCampaign) {
        return jsonError(
          'VALIDATION_ERROR',
          outcome.error || 'Campaign moderation decision failed.',
          { requestId }
        );
      }
      updatedCampaign = outcome.updatedCampaign;
    }

    const auditEvent = createAdminAuditEvent({
      actor,
      action:
        decision === 'approve_and_publish'
          ? 'opportunity_published'
          : decision === 'archive'
            ? 'opportunity_archived'
            : decision === 'request_changes'
              ? 'opportunity_changes_requested'
              : 'opportunity_rejected',
      targetEntityType: 'organization',
      targetEntityId: campaignId,
      targetLabel: `Campaign: ${existingCamp.title} (${existingCamp.organizationName})`,
      previousState: existingCamp.status,
      newState: updatedCampaign.status,
      reason: reason || updatedCampaign.reviewerFeedback || 'Campaign moderated.',
      timestamp: nowIso,
    });

    const batch = db.batch();
    batch.set(campRef, updatedCampaign);
    batch.set(db.collection('adminAuditLogs').doc(auditEvent.id), auditEvent);
    await batch.commit();
    invalidateAllPublicCaches();

    return jsonSuccess(
      {
        campaign: updatedCampaign,
        auditEvent,
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  }

  // Action 7: Authoritative Server-Side Student Report Resolution (D06.05)
  if (parsed.data.action === 'resolve_student_report') {
    const permCheck = requireServerAdminPermission(
      authResult,
      'manage_moderation_flags'
    );
    if (!permCheck.allowed) {
      return jsonError(permCheck.errorCode, permCheck.message, { requestId });
    }

    const reportId = String(parsed.data.reportId || '').trim();
    const resolution = parsed.data.resolution;
    const reason = String(parsed.data.reason || '').trim();

    if (!reportId || (resolution !== 'resolved' && resolution !== 'dismissed')) {
      return jsonError(
        'VALIDATION_ERROR',
        'Valid reportId and resolution ("resolved" or "dismissed") are required.',
        { requestId }
      );
    }

    if (reason.length < 5) {
      return jsonError(
        'VALIDATION_ERROR',
        'Provide an explicit resolution or dismissal explanation (minimum 5 characters).',
        { requestId }
      );
    }

    const db = getFirebaseAdminFirestore();
    if (!db) {
      return jsonError(
        'EXTERNAL_PROVIDER_UNCONFIGURED',
        'Authoritative report storage is unavailable.',
        { status: 503, requestId }
      );
    }

    const reportRef = db.collection('reports').doc(reportId);
    const snap = await reportRef.get();
    if (!snap.exists) {
      return jsonError('NOT_FOUND', `Student report "${reportId}" was not found.`, {
        requestId,
      });
    }

    const existing = snap.data() as Record<string, unknown>;
    const actor = toActor(permCheck.identity);
    const nowIso = new Date().toISOString();

    const updatedReport: IssueReportRecord & {
      resolvedByEmail: string;
      resolvedAt: string;
    } = {
      id: reportId,
      reporterId: typeof existing.reporterId === 'string' ? existing.reporterId : '',
      opportunityId: typeof existing.opportunityId === 'string' ? existing.opportunityId : '',
      opportunityTitle:
        typeof existing.opportunityTitle === 'string'
          ? existing.opportunityTitle
          : 'Untitled listing',
      reason: (typeof existing.reason === 'string'
        ? existing.reason
        : 'Other') as IssueReportRecord['reason'],
      details: typeof existing.details === 'string' ? existing.details : '',
      status: resolution,
      resolutionNotes: reason,
      createdAt: normalizeTs(existing.createdAt),
      resolvedByEmail: actor.email,
      resolvedAt: nowIso,
    };

    const auditEvent = createAdminAuditEvent({
      actor,
      action: resolution === 'resolved' ? 'flag_resolved' : 'flag_dismissed',
      targetEntityType: 'flag',
      targetEntityId: reportId,
      targetLabel: `Flag on ${updatedReport.opportunityTitle} (${updatedReport.reason})`,
      previousState: typeof existing.status === 'string' ? existing.status : 'open',
      newState: resolution,
      reason,
      timestamp: nowIso,
    });

    const batch = db.batch();
    batch.set(reportRef, updatedReport, { merge: true });
    batch.set(db.collection('adminAuditLogs').doc(auditEvent.id), auditEvent);
    await batch.commit();

    return jsonSuccess(
      {
        report: updatedReport,
        auditEvent,
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  }

  if (parsed.data.action === 'moderate_staging_item') {
    const stagingId = String(parsed.data.stagingId || '').trim();
    const decision = parsed.data.decision;
    if (!stagingId || (decision !== 'reject' && decision !== 'approve_and_publish')) {
      return jsonError(
        'VALIDATION_ERROR',
        'stagingId and an explicit decision (reject or approve_and_publish) are required.',
        { status: 400, requestId }
      );
    }
    try {
      const reviewRes = await reviewAndPublishStagingItemServer(authResult.identity, {
        stagingId,
        decision,
        reason: parsed.data.reason !== undefined ? String(parsed.data.reason) : undefined,
        verificationStatus: parsed.data.verificationStatus,
        verificationMethod:
          parsed.data.verificationMethod !== undefined
            ? String(parsed.data.verificationMethod)
            : undefined,
        verificationNotes:
          parsed.data.verificationNotes !== undefined
            ? String(parsed.data.verificationNotes)
            : parsed.data.reviewNotes !== undefined
              ? String(parsed.data.reviewNotes)
              : undefined,
        expectedUpdatedAt: parsed.data.expectedUpdatedAt,
        expectedMaterialChangeHash: parsed.data.expectedMaterialChangeHash,
      });
      if (reviewRes.publicProjectionSynced) {
        invalidateAllPublicCaches();
      }
      return jsonSuccess(reviewRes, { requestId, cacheStatus: 'BYPASS' });
    } catch (err) {
      if (err instanceof CatalogueServiceError || err instanceof DurableIngestionStoreError) {
        return jsonError(err.code, err.message, { status: err.statusCode, requestId });
      }
      return jsonError('UPSTREAM_UNAVAILABLE', 'Staging moderation could not be persisted.', {
        status: 503,
        requestId,
      });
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
        'UPSTREAM_UNAVAILABLE',
        'Automated evidence verification assessment failed.',
        { status: 503, requestId }
      );
    }
  }

  return jsonError('VALIDATION_ERROR', 'Unsupported admin moderation action.', {
    requestId,
  });
}
