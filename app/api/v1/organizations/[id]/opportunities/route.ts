import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { NextRequest } from 'next/server';
import {
  buildInitialOrganizationSubmissions,
  filterRecordsByTenant,
  INITIAL_ORGANIZATION_MEMBERSHIPS,
} from '@/lib/organizations/organization-engine';
import {
  generateRequestId,
  jsonError,
  jsonSuccess,
  parseBoundedJsonBody,
  sanitizeUntrustedClientClaims,
  verifyOrganizationResourceAccess,
} from '@/lib/backend';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('org_opp');
  const { id: organizationId } = await context.params;
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  const access = verifyOrganizationResourceAccess({
    authResult,
    targetOrganizationId: organizationId,
    resource: 'opportunity_submissions',
    action: 'view',
    memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
    allowMaukaLoopAdminRead: true,
  });

  if (!access.allowed) {
    return jsonError(access.errorCode, access.message, { requestId });
  }

  const allSubmissions = buildInitialOrganizationSubmissions();
  const tenantScoped = filterRecordsByTenant(allSubmissions, organizationId);

  return jsonSuccess(
    {
      organizationId,
      submissions: tenantScoped,
    },
    { requestId, cacheStatus: 'BYPASS' }
  );
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('org_sub');
  const { id: organizationId } = await context.params;
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  const parsed = await parseBoundedJsonBody<Record<string, unknown>>(req, 64 * 1024);
  if (!parsed.ok) {
    return jsonError(parsed.code, parsed.message, { requestId });
  }

  const requestedAction = parsed.data.action === 'publish' ? 'publish' : 'submit';

  const access = verifyOrganizationResourceAccess({
    authResult,
    targetOrganizationId: organizationId,
    resource: 'opportunity_submissions',
    action: requestedAction,
    memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
  });

  if (!access.allowed) {
    return jsonError(access.errorCode, access.message, { requestId });
  }

  const { sanitized, strippedFields } = sanitizeUntrustedClientClaims(parsed.data);
  const title = String(sanitized.title || '').trim();
  if (title.length < 5) {
    return jsonError(
      'VALIDATION_ERROR',
      'Opportunity submission title must be at least 5 characters.',
      { requestId }
    );
  }

  return jsonSuccess(
    {
      submission: {
        id: `opp_sub_${Date.now()}`,
        organizationId,
        title,
        workflowState: 'pending_review',
        submittedByUid: access.identity.uid,
        submittedAt: new Date().toISOString(),
      },
      ignoredClientPrivilegeFields: strippedFields,
    },
    { status: 201, requestId, cacheStatus: 'BYPASS' }
  );
}
