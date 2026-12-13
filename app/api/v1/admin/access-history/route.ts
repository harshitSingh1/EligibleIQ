import { NextRequest } from 'next/server';
import {
  generateRequestId,
  getFirebaseAdminFirestore,
  jsonError,
  jsonSuccess,
  listDurableAdminRoles,
  requireServerAdminPermission,
} from '@/lib/backend';
import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;

export type AccessHistoryCategory =
  | 'admin_roles'
  | 'student_lifecycle'
  | 'org_lifecycle'
  | 'org_memberships';

export interface UnifiedAccessHistoryEvent {
  id: string;
  timestamp: string;
  category: AccessHistoryCategory;
  action: string;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  targetType: 'admin_role' | 'student_account' | 'organization' | 'organization_membership';
  targetId: string;
  targetLabel: string;
  previousState: string | null;
  newState: string | null;
  reason: string | null;
  sourceCollection: 'adminAuditLogs' | 'organizationAuditEvents' | 'roleRegistry';
}

function clampPageSize(raw: string | null): number {
  const parsed = Number.parseInt(raw || '', 10);
  if (!Number.isFinite(parsed) || parsed < 1) return DEFAULT_PAGE_SIZE;
  return Math.min(parsed, MAX_PAGE_SIZE);
}

function classifyAdminAuditLog(action: string, entityType: string): AccessHistoryCategory | null {
  const a = action.toLowerCase();
  const e = entityType.toLowerCase();
  if (
    e === 'role' ||
    a.includes('admin_role') ||
    a.includes('role_assigned') ||
    a.includes('role_revoked') ||
    a.includes('legacy_admin')
  ) {
    return 'admin_roles';
  }
  if (
    e === 'user' ||
    a.includes('student_account') ||
    a.includes('deletion_request')
  ) {
    return 'student_lifecycle';
  }
  if (
    e === 'organization' ||
    a.includes('organization_') ||
    a.includes('org_verification')
  ) {
    return 'org_lifecycle';
  }
  return null;
}

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_acc_hist');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  const usersCheck = requireServerAdminPermission(authResult, 'view_users_and_roles');
  if (!usersCheck.allowed) {
    return jsonError(usersCheck.errorCode, usersCheck.message, { requestId });
  }
  const auditCheck = requireServerAdminPermission(authResult, 'view_audit_log');
  if (!auditCheck.allowed) {
    return jsonError(auditCheck.errorCode, auditCheck.message, { requestId });
  }

  const searchParams = req.nextUrl.searchParams;
  const pageSize = clampPageSize(searchParams.get('pageSize'));
  const offset = Math.max(0, Number.parseInt(searchParams.get('offset') || '0', 10) || 0);
  const categoryFilter = (searchParams.get('category') || 'all').trim();
  const queryText = (searchParams.get('q') || '').trim().toLowerCase().slice(0, 120);

  const db = getFirebaseAdminFirestore();
  const [roleRes, adminLogsRes, orgAuditRes] = await Promise.allSettled([
    listDurableAdminRoles(),
    db
      ? db.collection('adminAuditLogs').orderBy('timestamp', 'desc').limit(120).get()
      : Promise.resolve(null),
    db
      ? db.collection('organizationAuditEvents').orderBy('timestamp', 'desc').limit(120).get()
      : Promise.resolve(null),
  ]);

  const roleRegistryAvailable = roleRes.status === 'fulfilled' && roleRes.value.ok;
  const adminAuditLogsAvailable =
    Boolean(db) && adminLogsRes.status === 'fulfilled' && adminLogsRes.value !== null;
  const orgAuditAvailable =
    Boolean(db) && orgAuditRes.status === 'fulfilled' && orgAuditRes.value !== null;

  if (!roleRegistryAvailable && !adminAuditLogsAvailable && !orgAuditAvailable) {
    return jsonError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      'Authoritative access and membership audit storage is unavailable.',
      { status: 503, requestId }
    );
  }

  const byId = new Map<string, UnifiedAccessHistoryEvent>();

  // 1. Admin Role Registry audit trail
  if (roleRes.status === 'fulfilled' && roleRes.value.ok) {
    for (const ev of roleRes.value.auditEvents) {
      byId.set(ev.id, {
        id: ev.id,
        timestamp: ev.timestamp,
        category: 'admin_roles',
        action: ev.action,
        actorUid: ev.actorUid,
        actorEmail: ev.actorEmail,
        actorRole: ev.actorRole,
        targetType: 'admin_role',
        targetId: ev.targetUid,
        targetLabel: ev.targetEmail || ev.targetUid,
        previousState: ev.previousRole || null,
        newState: ev.newRole || null,
        reason: ev.reason || null,
        sourceCollection: 'roleRegistry',
      });
    }
  }

  // 2. Bounded Firestore adminAuditLogs (role, student lifecycle, org lifecycle)
  if (adminLogsRes.status === 'fulfilled' && adminLogsRes.value) {
    for (const docSnap of adminLogsRes.value.docs) {
      const raw = docSnap.data();
      const id = String(raw?.id || docSnap.id);
      if (byId.has(id)) continue;
      const action = String(raw?.action || '');
      const entityType = String(raw?.targetEntityType || '');
      const category = classifyAdminAuditLog(action, entityType);
      if (!category) continue;

      byId.set(id, {
        id,
        timestamp: String(raw?.timestamp || ''),
        category,
        action,
        actorUid: String(raw?.actorUid || ''),
        actorEmail: String(raw?.actorEmail || raw?.actorUid || ''),
        actorRole: String(raw?.actorRole || ''),
        targetType:
          category === 'admin_roles'
            ? 'admin_role'
            : category === 'student_lifecycle'
              ? 'student_account'
              : 'organization',
        targetId: String(raw?.targetEntityId || raw?.targetUid || ''),
        targetLabel: String(raw?.targetLabel || raw?.targetEmail || raw?.targetEntityId || ''),
        previousState:
          typeof raw?.previousState === 'string'
            ? raw.previousState
            : typeof raw?.previousRole === 'string'
              ? raw.previousRole
              : null,
        newState:
          typeof raw?.newState === 'string'
            ? raw.newState
            : typeof raw?.newRole === 'string'
              ? raw.newRole
              : null,
        reason: typeof raw?.reason === 'string' && raw.reason.trim() ? raw.reason.trim() : null,
        sourceCollection: 'adminAuditLogs',
      });
    }
  }

  // 3. Bounded Firestore organizationAuditEvents (invitations, memberships, org lifecycle)
  if (orgAuditRes.status === 'fulfilled' && orgAuditRes.value) {
    for (const docSnap of orgAuditRes.value.docs) {
      const raw = docSnap.data();
      const id = `org_evt_${docSnap.id}`;
      const action = String(raw?.action || '');
      const isMembership =
        action.includes('INVITATION') ||
        action.includes('MEMBERSHIP') ||
        action.includes('MEMBER');
      const category: AccessHistoryCategory = isMembership
        ? 'org_memberships'
        : 'org_lifecycle';
      const orgId = String(raw?.organizationId || '');

      byId.set(id, {
        id,
        timestamp: String(raw?.timestamp || ''),
        category,
        action,
        actorUid: String(raw?.actorUid || ''),
        actorEmail: String(raw?.actorEmail || raw?.actorUid || ''),
        actorRole: 'organization_member',
        targetType: isMembership ? 'organization_membership' : 'organization',
        targetId: String(raw?.targetId || orgId),
        targetLabel: orgId ? `Org ${orgId}` : String(raw?.targetId || ''),
        previousState: null,
        newState: action,
        reason: null,
        sourceCollection: 'organizationAuditEvents',
      });
    }
  }

  const allSorted = Array.from(byId.values()).sort((a, b) =>
    b.timestamp.localeCompare(a.timestamp)
  );

  const filtered = allSorted.filter((ev) => {
    if (categoryFilter !== 'all' && ev.category !== categoryFilter) {
      return false;
    }
    if (!queryText) return true;
    return [
      ev.id,
      ev.action,
      ev.actorUid,
      ev.actorEmail,
      ev.targetId,
      ev.targetLabel,
      ev.previousState || '',
      ev.newState || '',
      ev.reason || '',
    ].some((field) => field.toLowerCase().includes(queryText));
  });

  const pageItems = filtered.slice(offset, offset + pageSize);
  const hasMore = offset + pageSize < filtered.length;

  return jsonSuccess(
    {
      events: pageItems,
      pagination: {
        pageSize,
        offset,
        nextOffset: hasMore ? offset + pageSize : null,
        hasMore,
        boundedTotalLoaded: filtered.length,
      },
      availability: {
        roleRegistryAudit: roleRegistryAvailable,
        adminAuditLogs: adminAuditLogsAvailable,
        organizationAuditEvents: orgAuditAvailable,
      },
    },
    { requestId, cacheStatus: 'BYPASS' }
  );
}
