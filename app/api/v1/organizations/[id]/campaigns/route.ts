import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { NextRequest } from 'next/server';
import {
  buildInitialOrganizationCampaigns,
  filterRecordsByTenant,
  INITIAL_ORGANIZATION_MEMBERSHIPS,
} from '@/lib/organizations/organization-engine';
import {
  generateRequestId,
  jsonError,
  jsonSuccess,
  parseBoundedJsonBody,
  verifyOrganizationResourceAccess,
} from '@/lib/backend';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('org_cmp');
  const { id: organizationId } = await context.params;
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  const access = verifyOrganizationResourceAccess({
    authResult,
    targetOrganizationId: organizationId,
    resource: 'campaigns',
    action: 'view',
    memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
    allowMaukaLoopAdminRead: true,
  });

  if (!access.allowed) {
    return jsonError(access.errorCode, access.message, { requestId });
  }

  const allCampaigns = buildInitialOrganizationCampaigns();
  const tenantScoped = filterRecordsByTenant(allCampaigns, organizationId);

  return jsonSuccess(
    {
      organizationId,
      campaigns: tenantScoped,
    },
    { requestId, cacheStatus: 'BYPASS' }
  );
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('org_cmp_cr');
  const { id: organizationId } = await context.params;
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  const parsed = await parseBoundedJsonBody<Record<string, unknown>>(req, 64 * 1024);
  if (!parsed.ok) {
    return jsonError(parsed.code, parsed.message, { requestId });
  }

  const requestedAction = parsed.data.action === 'publish' ? 'publish' : 'create';
  const access = verifyOrganizationResourceAccess({
    authResult,
    targetOrganizationId: organizationId,
    resource: 'campaigns',
    action: requestedAction,
    memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
  });

  if (!access.allowed) {
    return jsonError(access.errorCode, access.message, { requestId });
  }

  const title = String(parsed.data.title || '').trim();
  if (title.length < 5) {
    return jsonError(
      'VALIDATION_ERROR',
      'Campaign title must be at least 5 characters.',
      { requestId }
    );
  }

  return jsonSuccess(
    {
      campaign: {
        id: `camp_${Date.now()}`,
        organizationId,
        title,
        status: 'Pending Review',
        createdByUid: access.identity.uid,
        createdAt: new Date().toISOString(),
      },
    },
    { status: 201, requestId, cacheStatus: 'BYPASS' }
  );
}
