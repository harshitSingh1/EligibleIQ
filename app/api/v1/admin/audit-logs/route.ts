import { NextRequest } from 'next/server';
import { hasAdminPermission } from '@/lib/admin/admin-engine';
import {
  generateRequestId,
  getFirebaseAdminFirestore,
  jsonError,
  jsonSuccess,
  listDurableAdminRoles,
  requireServerAdminPermission,
} from '@/lib/backend';
import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';

export type AuditActionFamily =
  | 'roles'
  | 'organization'
  | 'opportunity'
  | 'moderation'
  | 'source'
  | 'program_exam'
  | 'worker'
  | 'account_lifecycle'
  | 'security';

export type AuditOutcomeCategory =
  | 'succeeded'
  | 'denied'
  | 'blocked'
  | 'flagged'
  | 'revoked'
  | 'rejected';

export interface AuthoritativeAuditRecord {
  id: string;
  timestamp: string;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  actionFamily: AuditActionFamily;
  outcome: AuditOutcomeCategory;
  targetEntityType: string;
  targetEntityId: string;
  targetLabel: string;
  previousState: string | null;
  newState: string | null;
  reason: string | null;
  sourceCollection: 'adminAuditLogs' | 'roleRegistry' | 'organizationAuditEvents';
  isSecurityEvent: boolean;
}

export interface AuditExportScope {
  exportedAt: string;
  exportedByEmail: string;
  exportedByRole: string;
  filtersApplied: {
    q: string | null;
    dateFrom: string | null;
    dateTo: string | null;
    actor: string | null;
    entityType: string;
    actionFamily: string;
    outcome: string;
    securityOnly: boolean;
  };
  recordsIncluded: number;
  exportCap: number;
  boundedTotalMatched: number;
  dataMinimizationApplied: string;
  retentionNotice: string;
}

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 50;
const MAX_EXPORT_RECORDS = 200;
const MAX_ADMIN_AUDIT_SCAN = 250;
const MAX_ORG_AUDIT_SCAN = 150;

function clampPageSize(raw: string | null): number {
  const parsed = Number.parseInt(raw || '', 10);
  if (!Number.isFinite(parsed) || parsed < 1) return DEFAULT_PAGE_SIZE;
  return Math.min(parsed, MAX_PAGE_SIZE);
}

function toIsoString(val: unknown): string {
  if (typeof val === 'string' && val.trim()) {
    const ms = Date.parse(val);
    return Number.isNaN(ms) ? val.trim() : new Date(ms).toISOString();
  }
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    return new Date(val).toISOString();
  }
  if (
    val &&
    typeof val === 'object' &&
    'toDate' in val &&
    typeof (val as { toDate?: unknown }).toDate === 'function'
  ) {
    try {
      return (val as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return '';
    }
  }
  return '';
}

function parseDateBoundaryMs(raw: string | null, endOfDay: boolean): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const iso = endOfDay ? `${trimmed}T23:59:59.999Z` : `${trimmed}T00:00:00.000Z`;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

function classifyActionFamily(
  action: string,
  entityType: string,
  targetLabel: string
): AuditActionFamily {
  const a = action.toLowerCase();
  const e = entityType.toLowerCase();
  const l = targetLabel.toLowerCase();

  if (
    a.includes('auth_denied') ||
    a.includes('authorization_denied') ||
    a.includes('authorization_failed') ||
    a.includes('unauthorized') ||
    a.includes('forbidden') ||
    e === 'security' ||
    e === 'platform_settings' ||
    a.includes('platform_settings')
  ) {
    return 'security';
  }
  if (
    e === 'role' ||
    a.includes('role_assigned') ||
    a.includes('role_revoked') ||
    a.includes('admin_role') ||
    a.includes('legacy_admin')
  ) {
    return 'roles';
  }
  if (
    e === 'user' ||
    a.includes('student_account') ||
    a.includes('deletion_request')
  ) {
    return 'account_lifecycle';
  }
  if (
    e === 'worker' ||
    a.includes('dead_letter') ||
    a.includes('worker_') ||
    l.includes('worker dead-letter')
  ) {
    return 'worker';
  }
  if (
    e === 'program' ||
    e === 'exam' ||
    a.startsWith('program_') ||
    a.startsWith('exam_')
  ) {
    return 'program_exam';
  }
  if (
    e === 'source' ||
    a.startsWith('source_')
  ) {
    return 'source';
  }
  if (
    e === 'organization' ||
    e === 'organization_membership' ||
    a.includes('organization_') ||
    a.includes('org_verification') ||
    a.includes('invitation') ||
    a.includes('membership')
  ) {
    return 'organization';
  }
  if (
    e === 'flag' ||
    a.includes('flag_') ||
    a.includes('approved') ||
    a.includes('rejected') ||
    a.includes('changes_requested') ||
    a.includes('flagged')
  ) {
    return 'moderation';
  }
  return 'opportunity';
}

function classifyOutcome(
  action: string,
  newState: string | null,
  explicitOutcome?: string
): AuditOutcomeCategory {
  if (explicitOutcome) {
    const o = explicitOutcome.toLowerCase();
    if (o === 'denied' || o === 'forbidden' || o === 'unauthorized') return 'denied';
    if (o === 'blocked') return 'blocked';
    if (o === 'flagged') return 'flagged';
    if (o === 'revoked') return 'revoked';
    if (o === 'rejected') return 'rejected';
    if (o === 'succeeded' || o === 'success') return 'succeeded';
  }

  const a = action.toLowerCase();
  const s = (newState || '').toLowerCase();

  if (a.includes('denied') || a.includes('forbidden') || a.includes('unauthorized')) {
    return 'denied';
  }
  if (a.includes('revoked') || s === 'revoked' || s === 'none') {
    return 'revoked';
  }
  if (a.includes('rejected') || s === 'rejected') {
    return 'rejected';
  }
  if (a.includes('blocked') || s === 'blocked' || a.includes('restricted') || a.includes('suspended')) {
    return 'blocked';
  }
  if (a.includes('flagged') || a.includes('changes_requested') || s === 'needs_changes') {
    return 'flagged';
  }
  return 'succeeded';
}

function isSecurityRelevantEvent(
  actionFamily: AuditActionFamily,
  action: string,
  outcome: AuditOutcomeCategory
): boolean {
  if (actionFamily === 'security' || actionFamily === 'roles' || actionFamily === 'account_lifecycle') {
    return true;
  }
  if (outcome === 'denied' || outcome === 'revoked') return true;
  const a = action.toLowerCase();
  return a.includes('suspended') || a.includes('restricted') || a.includes('revoked');
}

function minimizeRecordForExport(rec: AuthoritativeAuditRecord) {
  return {
    id: rec.id,
    timestamp: rec.timestamp,
    actionFamily: rec.actionFamily,
    action: rec.action,
    outcome: rec.outcome,
    actorRole: rec.actorRole,
    actorIdentifier: rec.actorEmail || rec.actorUid,
    targetEntityType: rec.targetEntityType,
    targetEntityId: rec.targetEntityId,
    targetLabel: rec.targetLabel,
    previousState: rec.previousState,
    newState: rec.newState,
    reason: rec.reason ? rec.reason.slice(0, 300) : null,
    sourceCollection: rec.sourceCollection,
    isSecurityEvent: rec.isSecurityEvent,
  };
}

/**
 * Append-only at the application level: strictly read-only GET route.
 * No PUT, PATCH, or DELETE handlers exist for administrative audit logs.
 */
export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_audit');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  const permCheck = requireServerAdminPermission(authResult, 'view_audit_log');
  if (!permCheck.allowed) {
    return jsonError(permCheck.errorCode, permCheck.message, { requestId });
  }

  const actor = permCheck.identity;
  const searchParams = req.nextUrl.searchParams;
  const exportFormat = (searchParams.get('export') || '').trim().toLowerCase();
  const wantsExport = exportFormat === 'json' || exportFormat === 'csv';

  // Permission-gated audit export: requires view_audit_log + view_analytics (and Super Admin / Admin / Viewer)
  const canExport =
    hasAdminPermission(actor.adminRole, 'view_audit_log') &&
    hasAdminPermission(actor.adminRole, 'view_analytics');

  if (wantsExport && !canExport) {
    return jsonError(
      'FORBIDDEN',
      'Your administrative role does not include audit export permissions.',
      { requestId }
    );
  }

  const pageSize = clampPageSize(searchParams.get('pageSize'));
  const offset = Math.max(0, Number.parseInt(searchParams.get('offset') || '0', 10) || 0);
  const queryText = (searchParams.get('q') || '').trim().toLowerCase().slice(0, 140);
  const actorFilter = (searchParams.get('actor') || '').trim().toLowerCase().slice(0, 120);
  const entityTypeFilter = (searchParams.get('entityType') || 'all').trim().toLowerCase();
  const actionFamilyFilter = (searchParams.get('actionFamily') || 'all').trim().toLowerCase();
  const outcomeFilter = (searchParams.get('outcome') || 'all').trim().toLowerCase();
  const securityOnly = searchParams.get('securityOnly') === '1';
  const dateFromRaw = searchParams.get('dateFrom');
  const dateToRaw = searchParams.get('dateTo');
  const dateFromMs = parseDateBoundaryMs(dateFromRaw, false);
  const dateToMs = parseDateBoundaryMs(dateToRaw, true);

  const db = getFirebaseAdminFirestore();
  const [adminAuditRes, roleRegistryRes, orgAuditRes] = await Promise.allSettled([
    db
      ? db
          .collection('adminAuditLogs')
          .orderBy('timestamp', 'desc')
          .limit(MAX_ADMIN_AUDIT_SCAN)
          .get()
      : Promise.resolve(null),
    listDurableAdminRoles(),
    db
      ? db
          .collection('organizationAuditEvents')
          .orderBy('timestamp', 'desc')
          .limit(MAX_ORG_AUDIT_SCAN)
          .get()
      : Promise.resolve(null),
  ]);

  const adminAuditLogsAvailable =
    Boolean(db) && adminAuditRes.status === 'fulfilled' && adminAuditRes.value !== null;
  const roleRegistryAuditAvailable =
    roleRegistryRes.status === 'fulfilled' && roleRegistryRes.value.ok;
  const orgAuditEventsAvailable =
    Boolean(db) && orgAuditRes.status === 'fulfilled' && orgAuditRes.value !== null;

  if (!adminAuditLogsAvailable && !roleRegistryAuditAvailable && !orgAuditEventsAvailable) {
    return jsonError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      'Authoritative administrative audit storage is unavailable in this environment.',
      { status: 503, requestId }
    );
  }

  const byId = new Map<string, AuthoritativeAuditRecord>();

  // 1. Primary administrative audit log stream (adminAuditLogs)
  if (adminAuditLogsAvailable && adminAuditRes.status === 'fulfilled' && adminAuditRes.value) {
    for (const docSnap of adminAuditRes.value.docs) {
      const raw = docSnap.data() || {};
      const id = String(raw.id || docSnap.id);
      const timestamp = toIsoString(raw.timestamp) || toIsoString(raw.createdAt);
      const action = String(raw.action || 'admin_event');
      const targetEntityType = String(raw.targetEntityType || 'system');
      const targetEntityId = String(raw.targetEntityId || raw.targetUid || raw.targetId || id);
      const targetLabel = String(
        raw.targetLabel || raw.targetEmail || raw.summary || targetEntityId
      );
      const previousState =
        typeof raw.previousState === 'string'
          ? raw.previousState
          : typeof raw.previousRole === 'string'
            ? raw.previousRole
            : null;
      const newState =
        typeof raw.newState === 'string'
          ? raw.newState
          : typeof raw.newRole === 'string'
            ? raw.newRole
            : null;
      const reason =
        typeof raw.reason === 'string' && raw.reason.trim() ? raw.reason.trim() : null;

      const actionFamily = classifyActionFamily(action, targetEntityType, targetLabel);
      const outcome = classifyOutcome(
        action,
        newState,
        typeof raw.outcome === 'string' ? raw.outcome : undefined
      );

      byId.set(id, {
        id,
        timestamp,
        actorUid: String(raw.actorUid || 'system'),
        actorEmail: String(raw.actorEmail || raw.actorUid || 'system'),
        actorRole: String(raw.actorRole || 'admin'),
        action,
        actionFamily,
        outcome,
        targetEntityType,
        targetEntityId,
        targetLabel,
        previousState,
        newState,
        reason,
        sourceCollection: 'adminAuditLogs',
        isSecurityEvent: isSecurityRelevantEvent(actionFamily, action, outcome),
      });
    }
  }

  // 2. Durable role registry audit trail (deduped by ID)
  if (roleRegistryAuditAvailable && roleRegistryRes.status === 'fulfilled' && roleRegistryRes.value.ok) {
    for (const ev of roleRegistryRes.value.auditEvents) {
      if (byId.has(ev.id)) continue;
      const outcome = classifyOutcome(ev.action, ev.newRole || null);
      byId.set(ev.id, {
        id: ev.id,
        timestamp: ev.timestamp,
        actorUid: ev.actorUid,
        actorEmail: ev.actorEmail || ev.actorUid,
        actorRole: ev.actorRole,
        action: ev.action,
        actionFamily: 'roles',
        outcome,
        targetEntityType: 'role',
        targetEntityId: ev.targetUid,
        targetLabel: ev.targetEmail || ev.targetUid,
        previousState: ev.previousRole || null,
        newState: ev.newRole || null,
        reason: ev.reason || null,
        sourceCollection: 'roleRegistry',
        isSecurityEvent: true,
      });
    }
  }

  // 3. Organization lifecycle & membership audit events
  if (orgAuditEventsAvailable && orgAuditRes.status === 'fulfilled' && orgAuditRes.value) {
    for (const docSnap of orgAuditRes.value.docs) {
      const id = `org_evt_${docSnap.id}`;
      if (byId.has(id)) continue;
      const raw = docSnap.data() || {};
      const timestamp = toIsoString(raw.timestamp) || toIsoString(raw.createdAt);
      const action = String(raw.action || 'ORGANIZATION_EVENT');
      const orgId = String(raw.organizationId || '');
      const targetId = String(raw.targetId || orgId || docSnap.id);
      const isMembership =
        action.includes('INVITATION') || action.includes('MEMBER');
      const targetEntityType = isMembership ? 'organization_membership' : 'organization';
      const outcome = classifyOutcome(action, action);

      byId.set(id, {
        id,
        timestamp,
        actorUid: String(raw.actorUid || ''),
        actorEmail: String(raw.actorEmail || raw.actorUid || ''),
        actorRole: 'organization_member',
        action,
        actionFamily: 'organization',
        outcome,
        targetEntityType,
        targetEntityId: targetId,
        targetLabel: orgId ? `Org ${orgId}` : targetId,
        previousState: null,
        newState: action,
        reason: typeof raw.reason === 'string' && raw.reason.trim() ? raw.reason.trim() : null,
        sourceCollection: 'organizationAuditEvents',
        isSecurityEvent: isSecurityRelevantEvent('organization', action, outcome),
      });
    }
  }

  const allSorted = Array.from(byId.values()).sort((a, b) =>
    b.timestamp.localeCompare(a.timestamp)
  );

  const filtered = allSorted.filter((ev) => {
    if (securityOnly && !ev.isSecurityEvent) return false;
    if (entityTypeFilter !== 'all' && ev.targetEntityType.toLowerCase() !== entityTypeFilter) {
      return false;
    }
    if (actionFamilyFilter !== 'all' && ev.actionFamily !== actionFamilyFilter) {
      return false;
    }
    if (outcomeFilter !== 'all' && ev.outcome !== outcomeFilter) {
      return false;
    }
    if (actorFilter) {
      const actorHay = `${ev.actorEmail} ${ev.actorUid} ${ev.actorRole}`.toLowerCase();
      if (!actorHay.includes(actorFilter)) return false;
    }
    if (dateFromMs !== null || dateToMs !== null) {
      const evMs = Date.parse(ev.timestamp);
      if (Number.isNaN(evMs)) return false;
      if (dateFromMs !== null && evMs < dateFromMs) return false;
      if (dateToMs !== null && evMs > dateToMs) return false;
    }
    if (queryText) {
      const hay = [
        ev.id,
        ev.action,
        ev.actorEmail,
        ev.actorUid,
        ev.targetEntityType,
        ev.targetEntityId,
        ev.targetLabel,
        ev.previousState || '',
        ev.newState || '',
        ev.reason || '',
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(queryText)) return false;
    }
    return true;
  });

  // Permission-gated minimized export payload
  if (wantsExport) {
    const exportedRecords = filtered.slice(0, MAX_EXPORT_RECORDS).map(minimizeRecordForExport);
    const scope: AuditExportScope = {
      exportedAt: new Date().toISOString(),
      exportedByEmail: actor.email || actor.uid,
      exportedByRole: actor.adminRole,
      filtersApplied: {
        q: queryText || null,
        dateFrom: dateFromRaw || null,
        dateTo: dateToRaw || null,
        actor: actorFilter || null,
        entityType: entityTypeFilter,
        actionFamily: actionFamilyFilter,
        outcome: outcomeFilter,
        securityOnly,
      },
      recordsIncluded: exportedRecords.length,
      exportCap: MAX_EXPORT_RECORDS,
      boundedTotalMatched: filtered.length,
      dataMinimizationApplied:
        'Includes operational audit fields only; omits internal tokens, request headers, student private documents, and unbounded historical dumps.',
      retentionNotice:
        'Audit records are append-only at the application level. This export represents a bounded server query window, not a complete infrastructure log archive.',
    };

    return jsonSuccess(
      {
        exportFormat,
        scope,
        records: exportedRecords,
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  }

  const pageEvents = filtered.slice(offset, offset + pageSize);
  const hasMore = offset + pageSize < filtered.length;

  const securityEventCount = allSorted.filter((e) => e.isSecurityEvent).length;
  const familyCounts: Record<AuditActionFamily, number> = {
    roles: 0,
    organization: 0,
    opportunity: 0,
    moderation: 0,
    source: 0,
    program_exam: 0,
    worker: 0,
    account_lifecycle: 0,
    security: 0,
  };
  for (const ev of allSorted) {
    familyCounts[ev.actionFamily] += 1;
  }

  return jsonSuccess(
    {
      events: pageEvents,
      pagination: {
        pageSize,
        offset,
        nextOffset: hasMore ? offset + pageSize : null,
        hasMore,
        boundedTotalMatched: filtered.length,
        boundedWindowTotal: allSorted.length,
        scanCaps: {
          adminAuditLogs: MAX_ADMIN_AUDIT_SCAN,
          organizationAuditEvents: MAX_ORG_AUDIT_SCAN,
        },
        possiblyTruncated:
          (adminAuditRes.status === 'fulfilled' &&
            adminAuditRes.value !== null &&
            adminAuditRes.value.docs.length >= MAX_ADMIN_AUDIT_SCAN) ||
          (orgAuditRes.status === 'fulfilled' &&
            orgAuditRes.value !== null &&
            orgAuditRes.value.docs.length >= MAX_ORG_AUDIT_SCAN),
      },
      summary: {
        securityEventCount,
        familyCounts,
      },
      availability: {
        adminAuditLogs: adminAuditLogsAvailable,
        roleRegistryAudit: roleRegistryAuditAvailable,
        organizationAuditEvents: orgAuditEventsAvailable,
      },
      capabilities: {
        canExportAuditLogs: canExport,
        appendOnlyApplicationPolicy: true,
      },
    },
    { requestId, cacheStatus: 'BYPASS' }
  );
}
