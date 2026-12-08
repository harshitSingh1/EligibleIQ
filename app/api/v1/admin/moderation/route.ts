import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { NextRequest } from 'next/server';
import { AdminRole } from '@/lib/admin/admin-engine';
import {
  generateRequestId,
  getAdminRoleAuditTrail,
  invalidateAllPublicCaches,
  jsonError,
  jsonSuccess,
  listActiveServerAdminRoleRecords,
  listModerationEscalationTasks,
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

  return jsonSuccess(
    {
      actor: {
        uid: permCheck.identity.uid,
        email: permCheck.identity.email,
        adminRole: permCheck.identity.adminRole,
      },
      activeAdminRoleRecords: listActiveServerAdminRoleRecords(),
      adminRoleAuditTrail: getAdminRoleAuditTrail(),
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

  // Role changes must be durable; the previous in-memory bootstrap and mutation
  // are disabled until the canonical admin registry workflow is implemented.
  if (parsed.data.action === 'bootstrap_super_admin' || parsed.data.action === 'mutate_admin_role') {
    return jsonError('EXTERNAL_PROVIDER_UNCONFIGURED', 'Administrative roles must be provisioned through the trusted role registry. In-memory role changes are disabled.', { requestId });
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
