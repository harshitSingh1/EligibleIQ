import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { NextRequest } from 'next/server';
import {
  INITIAL_ORGANIZATION_ACCOUNTS,
  INITIAL_ORGANIZATION_MEMBERSHIPS,
} from '@/lib/organizations/organization-engine';
import {
  executeServerVerifiedAccountDeletion,
  generateRequestId,
  jsonError,
  jsonSuccess,
  parseBoundedJsonBody,
} from '@/lib/backend';

export async function POST(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('del');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  if (!authResult.authenticated || !authResult.identity) {
    return jsonError(
      authResult.errorCode || 'UNAUTHENTICATED',
      authResult.errorMessage || 'Authentication is required to delete your account.',
      { requestId }
    );
  }

  const parsed = await parseBoundedJsonBody<{
    confirmationText?: string;
    targetUid?: string;
  }>(req, 16 * 1024);

  if (!parsed.ok) {
    return jsonError(parsed.code, parsed.message, { requestId });
  }

  const targetUid = parsed.data.targetUid || authResult.identity.uid;
  const result = executeServerVerifiedAccountDeletion({
    authResult,
    targetUid,
    confirmationText: String(parsed.data.confirmationText || ''),
    organizations: INITIAL_ORGANIZATION_ACCOUNTS,
    memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
  });

  if (!result.ok) {
    return jsonError(result.errorCode, result.message, {
      requestId,
      details: result.job ? { deletionJob: result.job } : undefined,
    });
  }

  return jsonSuccess(
    {
      deletionJob: result.job,
      preservedOrganizationsCount: result.preservedOrganizations.length,
    },
    { requestId, cacheStatus: 'BYPASS' }
  );
}
