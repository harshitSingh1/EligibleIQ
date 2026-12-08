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
  mutateAdminRoleRecord,
  parseBoundedJsonBody,
  provisionOrMigrateSuperAdmin,
  requireServerAdminPermission,
  verifyServerAuthToken,
} from '@/lib/backend';

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_mod');
  const authResult = verifyServerAuthToken(req.headers.get('authorization'));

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
  const authResult = verifyServerAuthToken(req.headers.get('authorization'));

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

  // Action 1: Controlled Super Admin Bootstrap / Migration (Prompt 18 Part 4.2)
  if (parsed.data.action === 'bootstrap_super_admin') {
    const migration = provisionOrMigrateSuperAdmin({
      uid: authResult.identity.uid,
      email: authResult.identity.email,
      displayName: authResult.identity.displayName,
      bootstrapSecret: parsed.data.bootstrapSecret,
    });
    if (!migration.provisioned) {
      return jsonError('FORBIDDEN', migration.reason, { requestId });
    }
    return jsonSuccess(
      {
        migratedFromLegacy: migration.migratedFromLegacy,
        adminRecord: migration.record,
        reason: migration.reason,
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  }

  // Action 2: Mutate Admin Role (requires manage_admin_roles -> super_admin only)
  if (parsed.data.action === 'mutate_admin_role') {
    const permCheck = requireServerAdminPermission(
      authResult,
      'manage_admin_roles'
    );
    if (!permCheck.allowed) {
      return jsonError(permCheck.errorCode, permCheck.message, { requestId });
    }

    const res = mutateAdminRoleRecord({
      actor: permCheck.identity,
      targetUid: String(parsed.data.targetUid || ''),
      targetEmail: String(parsed.data.targetEmail || ''),
      targetDisplayName: parsed.data.targetDisplayName,
      newRole: (parsed.data.newRole || 'viewer') as AdminRole,
      reason: String(parsed.data.reason || ''),
    });

    if (!res.ok) {
      return jsonError(res.errorCode, res.message, { requestId });
    }

    return jsonSuccess(
      {
        record: res.record,
        audit: res.audit,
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
