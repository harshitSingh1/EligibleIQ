import { NextRequest } from 'next/server';
import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { authorizeDurableOrganizationAccess } from '@/lib/backend/auth/organization-access';
import { generateRequestId, jsonError } from '@/lib/backend/core/api-utils';
export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('anl_org');
  const organizationId = req.nextUrl.searchParams.get('organizationId') || '';
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));
  const access = await authorizeDurableOrganizationAccess({ authResult, targetOrganizationId: organizationId, resource: 'analytics', action: 'view', allowMaukaLoopAdminRead: true });
  if (!access.allowed) return jsonError(access.errorCode, access.message, { requestId });
  return jsonError('EXTERNAL_PROVIDER_UNCONFIGURED', 'Durable organization analytics is not yet available.', { requestId });
}
