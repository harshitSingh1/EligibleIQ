import { NextRequest } from 'next/server';
import { verifyStudentRequest } from '@/lib/backend/auth/student-request-auth';
import {
  readStudentProfile,
  writeStudentProfile,
  StudentPersistenceError,
} from '@/lib/backend/services/student-persistence';
import {
  generateRequestId,
  jsonError,
  jsonSuccess,
  parseBoundedJsonBody,
} from '@/lib/backend/core/api-utils';

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('usr');
  const auth = await verifyStudentRequest(req);
  const identity = auth.identity;
  if (!auth.authenticated || !identity) {
    return jsonError(auth.errorCode || 'UNAUTHENTICATED', 'Authentication required.', {
      requestId,
    });
  }
  try {
    return jsonSuccess(
      {
        identity: {
          uid: identity.uid,
          email: identity.email,
          emailVerified: identity.emailVerified,
          displayName: identity.displayName,
          adminRole: identity.adminRole,
          adminPermissions: identity.adminPermissions || [],
          roleStorageAvailable: identity.roleStorageAvailable !== false,
        },
        ...(await readStudentProfile(identity)),
      },
      { requestId }
    );
  } catch (error) {
    return error instanceof StudentPersistenceError
      ? jsonError(error.code, error.message, { requestId })
      : jsonError('UPSTREAM_UNAVAILABLE', 'Student profile unavailable.', {
          requestId,
        });
  }
}

export async function PATCH(req: NextRequest) {
  const requestId =
    req.headers.get('x-request-id') || generateRequestId('usr_upd');
  const auth = await verifyStudentRequest(req);
  if (!auth.authenticated || !auth.identity) {
    return jsonError(auth.errorCode || 'UNAUTHENTICATED', 'Authentication required.', {
      requestId,
    });
  }
  const parsed = await parseBoundedJsonBody<Record<string, unknown>>(
    req,
    128 * 1024
  );
  if (!parsed.ok) return jsonError(parsed.code, parsed.message, { requestId });

  const profileBody = parsed.data.profile;
  if (
    profileBody !== undefined &&
    (!profileBody || typeof profileBody !== 'object' || Array.isArray(profileBody))
  ) {
    return jsonError('VALIDATION_ERROR', 'Invalid profile object.', {
      requestId,
    });
  }

  const workspaceBody = parsed.data.workspace;
  if (
    workspaceBody !== undefined &&
    (!workspaceBody ||
      typeof workspaceBody !== 'object' ||
      Array.isArray(workspaceBody))
  ) {
    return jsonError('VALIDATION_ERROR', 'Invalid workspace object.', {
      requestId,
    });
  }

  const combinedPatch: Record<string, unknown> = {
    ...((profileBody as Record<string, unknown> | undefined) ??
      (!workspaceBody ? parsed.data : {})),
    ...((workspaceBody as Record<string, unknown> | undefined) ?? {}),
  };

  try {
    return jsonSuccess(await writeStudentProfile(auth.identity, combinedPatch), {
      requestId,
    });
  } catch (error) {
    return error instanceof StudentPersistenceError
      ? jsonError(error.code, error.message, { requestId })
      : jsonError('UPSTREAM_UNAVAILABLE', 'Student profile could not be persisted.', {
          requestId,
        });
  }
}
