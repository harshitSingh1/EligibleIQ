import { NextRequest } from 'next/server';
import { loadPublishedOpportunityCatalogue } from '@/lib/catalogue/server';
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

  let catalogue: Awaited<ReturnType<typeof loadPublishedOpportunityCatalogue>>;
  try { catalogue = await loadPublishedOpportunityCatalogue(); }
  catch { return jsonError('UPSTREAM_UNAVAILABLE', 'Opportunity catalogue is temporarily unavailable.', { requestId }); }
  const found = catalogue.find((o) => o.id === id || o.slug === id);
  if (!found || found.status !== 'published') {
    return jsonError(
      'NOT_FOUND',
      `Verified opportunity "${id}" was not found.`,
      { requestId }
    );
  }

  const sanitized = sanitizeOpportunityForPublicDiscovery(
    found as typeof found & Record<string, unknown>
  );
  const freshness = evaluateOpportunityFreshness({ opportunity: sanitized });
  const related = catalogue.filter(
    (o) =>
      o.id !== sanitized.id &&
      o.status === 'published' &&
      o.category === sanitized.category
  )
    .slice(0, 3)
    .map((o) =>
      sanitizeOpportunityForPublicDiscovery(
        o as typeof o & Record<string, unknown>
      )
    );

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
