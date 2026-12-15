import { NextRequest } from 'next/server';
import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import {
  CatalogueServiceError,
  loadAdminOpportunityCatalogue,
  moderateOpportunityServer,
  queryAdminOpportunityCataloguePage,
  reconcileLegacyCatalogueServer,
  upsertAdminOpportunityServer,
  type AdminUpsertOpportunityInput,
  type ModerateOpportunityServerInput,
  type ReconcileLegacyCatalogueInput,
} from '@/lib/catalogue/server';
import {
  generateRequestId,
  jsonError,
  jsonSuccess,
  parseBoundedJsonBody,
} from '@/lib/backend';

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_opp_list');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  if (!authResult.authenticated || !authResult.identity) {
    return jsonError(
      authResult.errorCode || 'UNAUTHENTICATED',
      authResult.errorMessage || 'Administrative authentication is required.',
      { requestId }
    );
  }

  const sp = req.nextUrl.searchParams;
  const hasPaginationOrFilterParams =
    sp.has('page') ||
    sp.has('pageSize') ||
    sp.has('status') ||
    sp.has('category') ||
    sp.has('search');

  try {
    if (hasPaginationOrFilterParams) {
      const page = Math.max(1, Number.parseInt(sp.get('page') || '1', 10) || 1);
      const pageSize = Math.max(
        1,
        Math.min(200, Number.parseInt(sp.get('pageSize') || '100', 10) || 100)
      );
      const paged = await queryAdminOpportunityCataloguePage(authResult.identity, {
        page,
        pageSize,
        status: sp.get('status') || undefined,
        category: sp.get('category') || undefined,
        search: sp.get('search') || undefined,
      });
      return jsonSuccess(
        {
          opportunities: paged.opportunities,
          legacyReconciliationPlan: paged.legacyReconciliationPlan,
          publicProjectionCount: paged.publicProjectionCount,
        },
        {
          requestId,
          pagination: paged.pagination,
          cacheStatus: 'BYPASS',
        }
      );
    }

    const result = await loadAdminOpportunityCatalogue(authResult.identity);
    return jsonSuccess(
      {
        opportunities: result.opportunities,
        legacyReconciliationPlan: result.legacyReconciliationPlan,
        publicProjectionCount: result.publicProjectionCount,
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  } catch (error) {
    if (error instanceof CatalogueServiceError) {
      return jsonError(error.code, error.message, {
        status: error.statusCode,
        requestId,
      });
    }
    return jsonError(
      'UPSTREAM_UNAVAILABLE',
      'Admin opportunity catalogue is temporarily unavailable.',
      { status: 503, requestId }
    );
  }
}

export async function POST(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_opp_upsert');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  if (!authResult.authenticated || !authResult.identity) {
    return jsonError(
      authResult.errorCode || 'UNAUTHENTICATED',
      authResult.errorMessage || 'Administrative authentication is required.',
      { requestId }
    );
  }

  const parsed = await parseBoundedJsonBody<AdminUpsertOpportunityInput>(req, 64 * 1024);
  if (!parsed.ok) {
    return jsonError(parsed.code, parsed.message, { requestId });
  }

  try {
    const result = await upsertAdminOpportunityServer(authResult.identity, parsed.data);
    return jsonSuccess(
      {
        opportunity: result.opportunity,
        publicProjectionSynced: result.publicProjectionSynced,
        auditEventId: result.auditEventId,
      },
      {
        status: parsed.data.id ? 200 : 201,
        requestId,
        cacheStatus: 'BYPASS',
      }
    );
  } catch (error) {
    if (error instanceof CatalogueServiceError) {
      return jsonError(error.code, error.message, {
        status: error.statusCode,
        requestId,
      });
    }
    return jsonError(
      'UPSTREAM_UNAVAILABLE',
      'Opportunity mutation could not be persisted.',
      { status: 503, requestId }
    );
  }
}

type AdminOpportunityPatchBody =
  | ({ action: 'reconcile_legacy' } & ReconcileLegacyCatalogueInput)
  | (ModerateOpportunityServerInput & { action?: 'moderate' });

export async function PATCH(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_opp_mod');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  if (!authResult.authenticated || !authResult.identity) {
    return jsonError(
      authResult.errorCode || 'UNAUTHENTICATED',
      authResult.errorMessage || 'Administrative authentication is required.',
      { requestId }
    );
  }

  const parsed = await parseBoundedJsonBody<AdminOpportunityPatchBody>(req, 32 * 1024);
  if (!parsed.ok) {
    return jsonError(parsed.code, parsed.message, { requestId });
  }

  try {
    if (parsed.data.action === 'reconcile_legacy') {
      const mode = parsed.data.mode === 'apply' ? 'apply' : 'dry_run';
      const reconciliation = await reconcileLegacyCatalogueServer(
        authResult.identity,
        {
          mode,
          opportunityIds: parsed.data.opportunityIds,
          reason: parsed.data.reason,
        }
      );
      return jsonSuccess(reconciliation, { requestId, cacheStatus: 'BYPASS' });
    }

    const result = await moderateOpportunityServer(
      authResult.identity,
      parsed.data as ModerateOpportunityServerInput
    );
    return jsonSuccess(
      {
        opportunity: result.opportunity,
        publicProjectionSynced: result.publicProjectionSynced,
        auditEventId: result.auditEventId,
      },
      { requestId, cacheStatus: 'BYPASS' }
    );
  } catch (error) {
    if (error instanceof CatalogueServiceError) {
      return jsonError(error.code, error.message, {
        status: error.statusCode,
        requestId,
      });
    }
    return jsonError(
      'UPSTREAM_UNAVAILABLE',
      'Opportunity moderation transition could not be persisted.',
      { status: 503, requestId }
    );
  }
}
