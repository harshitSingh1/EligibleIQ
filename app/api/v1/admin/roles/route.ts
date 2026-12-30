import {getFirebaseAdminApp} from '@/lib/backend/firebase-admin';
import {readUsage} from './usage';
import { NextRequest } from 'next/server';
import { AdminRole } from '@/lib/admin/admin-engine';
import {
  generateRequestId,
  getPermissionsForAdminRole,
  jsonError,
  jsonSuccess,
  listDurableAdminRoles,
  mutateDurableAdminRole,
  parseBoundedJsonBody,
  requireServerAdminPermission,
} from '@/lib/backend';
import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';

const ALLOWED_MUTATION_ROLES = new Set<string>([
  'super_admin',
  'admin',
  'moderator',
  'viewer',
  'none',
]);

export async function GET(req: NextRequest) {
  const requestId =
    req.headers.get('x-request-id') || generateRequestId('adm_roles');
  const authResult = await verifyRequestAuthToken(
    req.headers.get('authorization')
  );

  const isSelfLookup = req.nextUrl.searchParams.get('self') === '1';
  if (isSelfLookup) {
    if (!authResult.authenticated || !authResult.identity) {
      return jsonError(
        authResult.errorCode || 'UNAUTHENTICATED',
        authResult.errorMessage || 'Authentication is required.',
        { requestId }
      );
    }

    const { identity } = authResult;
    if (identity.roleStorageAvailable === false) {
      return jsonError(
        'EXTERNAL_PROVIDER_UNCONFIGURED',
        'Administrative role registry storage is unavailable. Failing closed.',
        {
          status: 503,
          requestId,
          details: {
            role: 'none',
            storageAvailable: false,
            failedClosed: true,
          },
        }
      );
    }

    return jsonSuccess(
      {
        uid: identity.uid,
        email: identity.email,
        role: identity.adminRole,
        permissions:
          identity.adminPermissions ||
          getPermissionsForAdminRole(identity.adminRole),
        storageAvailable: true,
        failedClosed: false,
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  }

  const permCheck = requireServerAdminPermission(
    authResult,
    'view_users_and_roles'
  );
  if (!permCheck.allowed) {
    return jsonError(permCheck.errorCode, permCheck.message, { requestId });
  }

  if(req.nextUrl.searchParams.get('usage')==='1'){
    try {
      const app=getFirebaseAdminApp();
      if(!app?.options.projectId||!app.options.credential)throw Error();
      const metrics=await readUsage(app.options.projectId,app.options.credential);
      return jsonSuccess(metrics,{requestId});
    }catch{
      return jsonError('UPSTREAM_UNAVAILABLE','Usage data unavailable.',{requestId,status:503});
    }
  }
  const registryResult = await listDurableAdminRoles();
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
      roles: registryResult.roles,
      auditEvents: registryResult.auditEvents,
    },
    { requestId, cacheStatus: 'BYPASS' }
  );
}

export async function POST(req: NextRequest) {
  const requestId =
    req.headers.get('x-request-id') || generateRequestId('adm_roles_mut');
  const authResult = await verifyRequestAuthToken(
    req.headers.get('authorization')
  );

  const permCheck = requireServerAdminPermission(
    authResult,
    'manage_admin_roles'
  );
  if (!permCheck.allowed) {
    return jsonError(permCheck.errorCode, permCheck.message, { requestId });
  }

  const parsed = await parseBoundedJsonBody<{
    targetUid?: string;
    targetEmail?: string;
    targetDisplayName?: string;
    newRole?: AdminRole;
    reason?: string;
  }>(req, 32 * 1024);

  if (!parsed.ok) {
    return jsonError(parsed.code, parsed.message, { requestId });
  }

  const targetUid =
    typeof parsed.data.targetUid === 'string' ? parsed.data.targetUid.trim() : '';
  const targetEmail =
    typeof parsed.data.targetEmail === 'string'
      ? parsed.data.targetEmail.trim().toLowerCase()
      : '';
  const newRoleRaw =
    typeof parsed.data.newRole === 'string'
      ? parsed.data.newRole.trim().toLowerCase()
      : '';

  if (!targetUid || !targetEmail || !ALLOWED_MUTATION_ROLES.has(newRoleRaw)) {
    return jsonError(
      'VALIDATION_ERROR',
      'targetUid, targetEmail, and a valid canonical newRole (super_admin, admin, moderator, viewer, none) are required.',
      { requestId }
    );
  }

  const mutation = await mutateDurableAdminRole({
    actor: permCheck.identity,
    targetUid,
    targetEmail,
    targetDisplayName:
      typeof parsed.data.targetDisplayName === 'string'
        ? parsed.data.targetDisplayName
        : undefined,
    newRole: newRoleRaw as AdminRole,
    reason: typeof parsed.data.reason === 'string' ? parsed.data.reason : '',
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
