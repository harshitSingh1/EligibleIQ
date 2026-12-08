import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { NextRequest } from 'next/server';
import { INITIAL_OPPORTUNITIES } from '@/lib/opportunities-data';
import {
  buildPublicOrganizationProfileView,
  INITIAL_ORGANIZATION_ACCOUNTS,
  INITIAL_ORGANIZATION_MEMBERSHIPS,
  PublicOrganizationProfileView,
} from '@/lib/organizations/organization-engine';
import {
  generateRequestId,
  getCachedValue,
  jsonError,
  jsonSuccess,
  paginateArray,
  parseBoundedJsonBody,
  parsePaginationParams,
  sanitizeUntrustedClientClaims,
  setCachedValue,
} from '@/lib/backend';

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('orgs');
  const sp = req.nextUrl.searchParams;
  const paginationParams = parsePaginationParams(sp, {
    defaultPageSize: 20,
    maxPageSize: 50,
    defaultSortBy: 'displayName',
    allowedSortFields: ['displayName', 'updatedAt'],
  });

  const cacheKey = JSON.stringify(paginationParams);
  const cached = getCachedValue<{
    organizations: PublicOrganizationProfileView[];
    pagination: ReturnType<typeof paginateArray>['pagination'];
  }>('public_organizations', cacheKey);

  if (cached) {
    return jsonSuccess(
      { organizations: cached.organizations },
      { requestId, pagination: cached.pagination, cacheStatus: 'HIT' }
    );
  }

  const publicOrgs = INITIAL_ORGANIZATION_ACCOUNTS.filter(
    (o) =>
      o.verificationStatus === 'Verified' &&
      o.organizationStatus === 'Verified'
  )
    .map((o) =>
      buildPublicOrganizationProfileView({
        organization: o,
        allOpportunities: INITIAL_OPPORTUNITIES,
      })
    )
    .filter((o): o is PublicOrganizationProfileView => o !== null);

  const paged = paginateArray(
    publicOrgs,
    paginationParams.page,
    paginationParams.pageSize
  );

  setCachedValue(
    'public_organizations',
    cacheKey,
    { organizations: paged.items, pagination: paged.pagination },
    30_000
  );

  return jsonSuccess(
    { organizations: paged.items },
    { requestId, pagination: paged.pagination, cacheStatus: 'MISS' }
  );
}

export async function POST(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('org_reg');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  if (!authResult.authenticated || !authResult.identity) {
    return jsonError(
      authResult.errorCode || 'UNAUTHENTICATED',
      authResult.errorMessage || 'Authentication is required to register an organization.',
      { requestId }
    );
  }

  const parsed = await parseBoundedJsonBody<Record<string, unknown>>(req, 64 * 1024);
  if (!parsed.ok) {
    return jsonError(parsed.code, parsed.message, { requestId });
  }

  const { sanitized, strippedFields } = sanitizeUntrustedClientClaims(parsed.data);
  const displayName = String(sanitized.displayName || '').trim();
  const officialWebsite = String(sanitized.officialWebsite || '').trim();

  if (displayName.length < 3 || !officialWebsite.startsWith('http')) {
    return jsonError(
      'VALIDATION_ERROR',
      'Organization displayName (min 3 chars) and a valid officialWebsite URL are required.',
      { requestId }
    );
  }

  const orgId = `org_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  return jsonSuccess(
    {
      organizationId: orgId,
      displayName,
      officialWebsite,
      verificationStatus: 'Not Submitted',
      ownerMembership: {
        id: `${orgId}_${authResult.identity.uid}`,
        organizationId: orgId,
        uid: authResult.identity.uid,
        role: 'organization_owner',
        status: 'active',
      },
      existingMembershipsCount: INITIAL_ORGANIZATION_MEMBERSHIPS.length,
      ignoredClientPrivilegeFields: strippedFields,
    },
    { status: 201, requestId, cacheStatus: 'BYPASS' }
  );
}
