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
  listRawRecordsFromFirestore,
  listStagingItemsFromFirestore,
} from '@/lib/ingestion/durable-firestore-store';
import { reviewAndPublishStagingItemServer } from '@/lib/ingestion/durable-ingestion-orchestrator';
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

  const [
    catRes,
    stagingRes,
    rawRes,
    orgSnap,
    subSnap,
    campSnap,
    reportSnap,
    auditSnap,
  ] = await Promise.allSettled([
    loadAdminOpportunityCatalogue(permCheck.identity),
    listStagingItemsFromFirestore({ limit: 250 }),
    listRawRecordsFromFirestore({ limit: 250 }),
    db.collection('organizations').limit(200).get(),
    db.collection('organizationOpportunitySubmissions').limit(200).get(),
    db.collection('campaigns').limit(200).get(),
    db.collection('reports').limit(200).get(),
    db.collection('adminAuditLogs').orderBy('timestamp', 'desc').limit(120).get(),
  ]);

  const opportunities: OpportunityRecord[] =
    catRes.status === 'fulfilled' ? catRes.value.opportunities : [];
  const stagingItems = stagingRes.status === 'fulfilled' ? stagingRes.value : [];
  const rawRecords = rawRes.status === 'fulfilled' ? rawRes.value : [];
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

  let reviewReport: BulkReviewReport | null = null;
  try {
    const nowIso = new Date().toISOString();
    reviewReport = buildBulkReviewReport({
      pendingOpportunities: opportunities.filter((o) => o.status === 'pending_review'),
      pendingStagingItems: stagingItems.filter((s) => s.status === 'pending_review'),
      publishedOpportunities: opportunities.filter((o) => o.status === 'published'),
      referenceNowIso: nowIso,
    });
  } catch {
    reviewReport = null;
  }

  if (exportFormat === 'csv' || exportFormat === 'json') {
    const safeReport =
      reviewReport ||
      buildBulkReviewReport({
        pendingOpportunities: [],
        pendingStagingItems: [],
        publishedOpportunities: [],
      });
    if (exportFormat === 'csv') {
      const csv = formatBulkReviewReportAsCsv(safeReport);
      return new Response(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="eligibleiq-moderation-review.csv"',
          'Cache-Control': 'no-store',
        },
      });
    }
    return new Response(JSON.stringify(safeReport, null, 2), {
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
        stagingItems,
        rawRecords,
        organizations,
        submissions,
        campaigns,
        reports,
        auditLogs,
        reviewReport,
        availability: {
          opportunities: catRes.status === 'fulfilled',
          staging: stagingRes.status === 'fulfilled',
          organizations: orgSnap.status === 'fulfilled',
          campaigns: campSnap.status === 'fulfilled',
          reports: reportSnap.status === 'fulfilled',
          auditLogs: auditSnap.status === 'fulfilled',
        },
      },
      moderationEscalationTasks: listModerationEscalationTasks(),
    },
    { requestId, cacheStatus: 'BYPASS' }
  );
}

export async function POST(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_act');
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
    // Staging moderation
    stagingId?: string;
    verificationNotes?: string;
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
    batch.set(orgRef, outcome.updatedOrganization);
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
      return jsonError('VALIDATION_ERROR', 'stagingId and an explicit decision (reject or approve_and_publish) are required.', { requestId });
    }
    try {
      const reviewRes = await reviewAndPublishStagingItemServer(authResult.identity, {
        stagingId,
        decision,
        reason: String(parsed.data.reason || parsed.data.verificationNotes || parsed.data.reviewNotes || ''),
        verificationStatus:
          parsed.data.verificationStatus === 'verified_third_party'
            ? 'verified_third_party'
            : 'officially_verified',
        verificationMethod: String(
          parsed.data.verificationMethod || 'Manual official source verification from moderation console'
        ),
        verificationNotes: String(
          parsed.data.verificationNotes || parsed.data.reviewNotes || parsed.data.reason || ''
        ),
      });
      invalidateAllPublicCaches();
      return jsonSuccess(reviewRes, { requestId, cacheStatus: 'BYPASS' });
    } catch (err) {
      if (err instanceof CatalogueServiceError) {
        return jsonError(err.code, err.message, { status: err.statusCode, requestId });
      }
      return jsonError('UPSTREAM_UNAVAILABLE', 'Staging moderation could not be persisted.', {
        status: 503,
        requestId,
      });
    }
  }

  return jsonError('VALIDATION_ERROR', 'Unsupported admin moderation action.', {
    requestId,
  });
}
