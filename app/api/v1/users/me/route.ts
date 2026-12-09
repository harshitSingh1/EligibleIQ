import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { NextRequest } from 'next/server';
import { DEFAULT_STUDENT_PROFILE, StudentProfile } from '@/lib/opportunities-data';
import {
  generateRequestId,
  jsonError,
  jsonSuccess,
  parseBoundedJsonBody,
  partitionStudentProfileForFirestoreSync,
  sanitizeUntrustedClientClaims,
} from '@/lib/backend';

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('usr');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  if (!authResult.authenticated || !authResult.identity) {
    return jsonError(
      authResult.errorCode || 'UNAUTHENTICATED',
      authResult.errorMessage || 'Authentication is required.',
      { requestId }
    );
  }

  const { identity } = authResult;
  const partitioned = partitionStudentProfileForFirestoreSync({
    uid: identity.uid,
    email: identity.email,
    emailVerified: identity.emailVerified,
    profile: {
      ...DEFAULT_STUDENT_PROFILE,
      displayName: identity.displayName || DEFAULT_STUDENT_PROFILE.displayName,
    },
  });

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
      firestoreWhitelistedDoc: partitioned.firestoreWhitelistedDoc,
      extendedLocalPassportFields: partitioned.extendedLocalPassportFields,
    },
    { requestId, cacheStatus: 'BYPASS' }
  );
}

export async function PATCH(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('usr_upd');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  if (!authResult.authenticated || !authResult.identity) {
    return jsonError(
      authResult.errorCode || 'UNAUTHENTICATED',
      authResult.errorMessage || 'Authentication is required.',
      { requestId }
    );
  }

  const parsed = await parseBoundedJsonBody<Record<string, unknown>>(req, 64 * 1024);
  if (!parsed.ok) {
    return jsonError(parsed.code, parsed.message, { requestId });
  }

  // Strip any client-supplied privilege escalation fields (uid, role, isAdmin, etc.)
  const { sanitized, strippedFields } = sanitizeUntrustedClientClaims(parsed.data);

  const incomingProfile = (sanitized.profile || sanitized) as Partial<StudentProfile>;
  const mergedProfile: StudentProfile = {
    ...DEFAULT_STUDENT_PROFILE,
    ...incomingProfile,
    displayName:
      typeof incomingProfile.displayName === 'string' && incomingProfile.displayName.trim()
        ? incomingProfile.displayName.trim().slice(0, 100)
        : authResult.identity.displayName || DEFAULT_STUDENT_PROFILE.displayName,
  };

  const partitioned = partitionStudentProfileForFirestoreSync({
    uid: authResult.identity.uid,
    email: authResult.identity.email,
    emailVerified: authResult.identity.emailVerified,
    profile: mergedProfile,
  });

  return jsonSuccess(
    {
      firestoreWhitelistedDoc: partitioned.firestoreWhitelistedDoc,
      extendedLocalPassportFields: partitioned.extendedLocalPassportFields,
      ignoredClientPrivilegeFields: strippedFields,
    },
    { requestId, cacheStatus: 'BYPASS' }
  );
}
