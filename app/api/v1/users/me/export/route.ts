import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { NextRequest } from 'next/server';
import { DEFAULT_STUDENT_PROFILE } from '@/lib/opportunities-data';
import {
  generateRequestId,
  generateServerVerifiedDataExport,
  jsonError,
  jsonSuccess,
} from '@/lib/backend';

export async function POST(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('exp');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  if (!authResult.authenticated || !authResult.identity) {
    return jsonError(
      authResult.errorCode || 'UNAUTHENTICATED',
      authResult.errorMessage || 'Authentication is required to export personal data.',
      { requestId }
    );
  }

  const exportRes = generateServerVerifiedDataExport({
    authResult,
    requestedForUid: authResult.identity.uid,
    profile: {
      ...DEFAULT_STUDENT_PROFILE,
      displayName: authResult.identity.displayName || DEFAULT_STUDENT_PROFILE.displayName,
    },
    allApplications: [],
    allReminders: [],
    allMemberships: [],
  });

  if (!exportRes.ok) {
    return jsonError(exportRes.errorCode, exportRes.message, { requestId });
  }

  return jsonSuccess(exportRes.exportArchive, {
    requestId,
    cacheStatus: 'BYPASS',
  });
}
