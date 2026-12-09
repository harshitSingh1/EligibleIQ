import { NextRequest } from 'next/server';
import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import {
  CatalogueServiceError,
  loadAdminOpportunityCatalogue,
  moderateOpportunityServer,
  upsertAdminOpportunityServer,
  type AdminUpsertOpportunityInput,
  type ModerateOpportunityServerInput,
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

  try {
    const result = await loadAdminOpportunityCatalogue(authResult.identity);
    return jsonSuccess(
      {
        opportunities: result.opportunities,
        legacyReconciliationPlan: result.legacyReconciliationPlan,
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

  const parsed = await parseBoundedJsonBody<ModerateOpportunityServerInput>(req, 32 * 1024);
  if (!parsed.ok) {
    return jsonError(parsed.code, parsed.message, { requestId });
  }

  try {
    const result = await moderateOpportunityServer(authResult.identity, parsed.data);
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
