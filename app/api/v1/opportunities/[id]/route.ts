import { NextRequest } from 'next/server';
import {
  CatalogueServiceError,
  loadRelatedPublicOpportunitiesServer,
  lookupPublicOpportunityByIdOrSlugServer,
} from '@/lib/catalogue/server';
import {
  evaluateDetailedStudentEligibility,
  evaluateOpportunityFreshness,
  generateRequestId,
  jsonError,
  jsonSuccess,
  sanitizeOpportunityForPublicDiscovery,
} from '@/lib/backend';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('opp_dtl');
  const { id } = await context.params;
  if (!id || id.length > 160 || !/^[a-zA-Z0-9_-]+$/.test(id)) {
    return jsonError('VALIDATION_ERROR', 'Invalid opportunity identifier.', {
      requestId,
    });
  }

  let lookup: Awaited<ReturnType<typeof lookupPublicOpportunityByIdOrSlugServer>>;
  try {
    lookup = await lookupPublicOpportunityByIdOrSlugServer(id);
  } catch (error) {
    if (error instanceof CatalogueServiceError) {
      return jsonError(error.code, error.message, {
        status: error.statusCode ?? 503,
        requestId,
      });
    }
    return jsonError(
      'UPSTREAM_UNAVAILABLE',
      'Opportunity catalogue is temporarily unavailable.',
      { status: 503, requestId }
    );
  }

  if (lookup.state === 'expired') {
    return jsonError(
      'NOT_FOUND',
      `Opportunity "${lookup.title || id}" has closed or expired.`,
      {
        status: 410,
        requestId,
        details: {
          state: 'expired',
          title: lookup.title,
          organization: lookup.organization,
          category: lookup.category,
        },
      }
    );
  }

  if (lookup.state !== 'active') {
    return jsonError(
      'NOT_FOUND',
      `Verified opportunity "${id}" was not found.`,
      { requestId }
    );
  }

  const sanitized = sanitizeOpportunityForPublicDiscovery(
    lookup.opportunity as typeof lookup.opportunity & Record<string, unknown>
  );
  const freshness = evaluateOpportunityFreshness({ opportunity: sanitized });
  const related = await loadRelatedPublicOpportunitiesServer(sanitized, {
    maxResults: 3,
  })
    .then((items) =>
      items.map((o) =>
        sanitizeOpportunityForPublicDiscovery(
          o as typeof o & Record<string, unknown>
        )
      )
    )
    .catch(() => []);

  const eligibilityPreview = evaluateDetailedStudentEligibility(null, sanitized);

  return jsonSuccess(
    {
      opportunity: sanitized,
      freshness: freshness.metadata,
      eligibilityPreview,
      relatedOpportunities: related,
    },
    { requestId }
  );
}
