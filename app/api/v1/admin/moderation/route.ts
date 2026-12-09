import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { NextRequest } from 'next/server';
import { AdminRole } from '@/lib/admin/admin-engine';
import {
  generateRequestId,
  invalidateAllPublicCaches,
  jsonError,
  jsonSuccess,
  listDurableAdminRoles,
  listModerationEscalationTasks,
  mutateDurableAdminRole,
  parseBoundedJsonBody,
  requireServerAdminPermission,
} from '@/lib/backend';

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

  const roleAccess = requireServerAdminPermission(authResult, 'view_users_and_roles');
  const registryResult = roleAccess.allowed ? await listDurableAdminRoles() : { ok: true as const, backend: 'restricted', roles: [], auditEvents: [] };
  if (!registryResult.ok) {
    return jsonError('EXTERNAL_PROVIDER_UNCONFIGURED', registryResult.message, {
      status: 503,
      requestId,
    });
  }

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
    action?: 'bootstrap_super_admin' | 'mutate_admin_role' | 'invalidate_public_caches';
    bootstrapSecret?: string;
    targetUid?: string;
    targetEmail?: string;
    targetDisplayName?: string;
    newRole?: AdminRole;
    reason?: string;
  }>(req, 32 * 1024);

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

    if (typeof parsed.data.targetUid !== 'string' || typeof parsed.data.targetEmail !== 'string' || !['super_admin', 'admin', 'moderator', 'viewer', 'none'].includes(String(parsed.data.newRole)) || (parsed.data.reason !== undefined && typeof parsed.data.reason !== 'string') || (parsed.data.targetDisplayName !== undefined && typeof parsed.data.targetDisplayName !== 'string')) {
      return jsonError('VALIDATION_ERROR', 'Valid target identity and explicit role are required.', { requestId });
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

  // Action 3: Invalidate server-side public caches on moderation approval/publication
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

  return jsonError('VALIDATION_ERROR', 'Unsupported admin moderation action.', {
    requestId,
  });
}
