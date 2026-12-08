import { NextRequest } from 'next/server';
import { INITIAL_OPPORTUNITIES } from '@/lib/opportunities-data';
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

  const found = INITIAL_OPPORTUNITIES.find((o) => o.id === id);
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
  const related = INITIAL_OPPORTUNITIES.filter(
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
