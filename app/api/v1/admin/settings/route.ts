import { NextRequest } from 'next/server';
import {
  hasAdminPermission,
  type AdminActorIdentity,
} from '@/lib/admin/admin-engine';
import {
  LOCKED_PLATFORM_SAFEGUARDS,
  type AdminSettingsApiResponse,
} from '@/lib/admin/platform-settings';
import {
  buildRedactedInfrastructureStatus,
  getAuthoritativePlatformSettings,
  listPlatformSettingsRevisions,
  PlatformSettingsStoreError,
  updatePlatformSettingsTransaction,
} from '@/lib/backend/settings/platform-settings-store';
import {
  generateRequestId,
  getFirebaseAdminFirestore,
  jsonError,
  jsonSuccess,
  parseBoundedJsonBody,
  requireServerAdminPermission,
} from '@/lib/backend';
import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_cfg_get');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  const permCheck = requireServerAdminPermission(authResult, 'view_admin_dashboard');
  if (!permCheck.allowed) {
    return jsonError(permCheck.errorCode, permCheck.message, { requestId });
  }

  const actor = permCheck.identity;
  const db = getFirebaseAdminFirestore();

  const [settingsResult, revisions] = await Promise.all([
    getAuthoritativePlatformSettings({ db }),
    listPlatformSettingsRevisions({ db, limit: 25 }),
  ]);

  const infrastructure = await buildRedactedInfrastructureStatus({
    db,
    storageAvailable: settingsResult.storageAvailable,
  });

  const payload: AdminSettingsApiResponse = {
    document: settingsResult.document,
    revisions,
    safeguards: LOCKED_PLATFORM_SAFEGUARDS,
    infrastructure,
    canEdit: hasAdminPermission(actor.adminRole, 'manage_admin_settings'),
    actorRole: actor.adminRole,
  };

  return jsonSuccess(payload, {
    requestId,
    cacheStatus: 'BYPASS',
    headers: { 'Cache-Control': 'no-store' },
  });
}

async function handleSettingsUpdate(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_cfg_set');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  const permCheck = requireServerAdminPermission(authResult, 'manage_admin_settings');
  if (!permCheck.allowed) {
    return jsonError(permCheck.errorCode, permCheck.message, { requestId });
  }

  const parsed = await parseBoundedJsonBody<{
    expectedVersion?: unknown;
    settings?: unknown;
    reason?: unknown;
  }>(req, 64 * 1024);

  if (!parsed.ok) {
    return jsonError(parsed.code, parsed.message, { requestId });
  }

  const actorIdentity: AdminActorIdentity = {
    uid: permCheck.identity.uid,
    email: permCheck.identity.email || '',
    displayName:
      permCheck.identity.displayName ||
      permCheck.identity.email ||
      permCheck.identity.uid,
    emailVerified: permCheck.identity.emailVerified === true,
    role: permCheck.identity.adminRole,
  };

  try {
    const result = await updatePlatformSettingsTransaction({
      actor: actorIdentity,
      expectedVersion: Number(parsed.data.expectedVersion),
      settingsInput: parsed.data.settings,
      reason: String(parsed.data.reason || ''),
    });

    const revisions = await listPlatformSettingsRevisions({ limit: 25 });

    return jsonSuccess(
      {
        document: result.document,
        revision: result.revision,
        revisions,
        auditEventId: result.auditEventId,
      },
      {
        requestId,
        cacheStatus: 'BYPASS',
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  } catch (err) {
    if (err instanceof PlatformSettingsStoreError) {
      return jsonError(err.code, err.message, {
        status: err.statusCode,
        requestId,
        details: err.details,
      });
    }
    return jsonError(
      'INTERNAL_SERVER_ERROR',
      'Failed to persist platform settings update.',
      { requestId }
    );
  }
}

export async function PATCH(req: NextRequest) {
  return handleSettingsUpdate(req);
}

export async function PUT(req: NextRequest) {
  return handleSettingsUpdate(req);
}
