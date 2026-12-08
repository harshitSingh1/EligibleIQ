import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { NextRequest } from 'next/server';
import { INITIAL_ORGANIZATION_MEMBERSHIPS } from '@/lib/organizations/organization-engine';
import {
  aggregateOrganizationAnalytics,
  AnalyticsDateRangePreset,
  generateRequestId,
  jsonError,
  jsonSuccess,
  verifyOrganizationResourceAccess,
} from '@/lib/backend';

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('anl_org');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));
  const sp = req.nextUrl.searchParams;
  const organizationId = (sp.get('organizationId') || '').trim();

  if (!organizationId) {
    return jsonError('VALIDATION_ERROR', 'organizationId query parameter is required.', {
      requestId,
    });
  }

  const access = verifyOrganizationResourceAccess({
    authResult,
    targetOrganizationId: organizationId,
    resource: 'analytics',
    action: 'view',
    memberships: INITIAL_ORGANIZATION_MEMBERSHIPS,
    allowEligibleIQAdminRead: true,
  });

  if (!access.allowed) {
    return jsonError(access.errorCode, access.message, { requestId });
  }

  const rawRange = (sp.get('dateRange') || '30d') as AnalyticsDateRangePreset;
  const dateRange: AnalyticsDateRangePreset = ['7d', '30d', '90d', 'all'].includes(
    rawRange
  )
    ? rawRange
    : '30d';

  const report = aggregateOrganizationAnalytics({
    organizationId,
    dateRange,
  });

  return jsonSuccess({ report }, { requestId, cacheStatus: 'BYPASS' });
}
