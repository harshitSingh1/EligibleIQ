import { loadPublishedOpportunityCatalogue } from '@/lib/catalogue/server';
import { NextRequest } from 'next/server';
import {
  AcademicStage,
  DEFAULT_STUDENT_PROFILE,
  OpportunityCategory,
  StudentProfile,
  WorkMode,
} from '@/lib/opportunities-data';
import { buildUnifiedOpportunityRecommendations } from '@/lib/passport/eligibility-recommendation-engine';
import {
  checkRateLimit,
  generateRequestId,
  getCachedValue,
  jsonError,
  jsonSuccess,
  parsePaginationParams,
  queryPublicOpportunities,
  setCachedValue,
} from '@/lib/backend';

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('opp');
  const clientKey = req.headers.get('x-forwarded-for') || 'anon_public_reader';

  const rate = checkRateLimit(`opp_list:${clientKey}`, 120, 60_000);
  if (!rate.allowed) {
    return jsonError('RATE_LIMITED', 'Rate limit exceeded for opportunity discovery.', {
      requestId,
      details: { resetAfterMs: rate.resetAfterMs },
    });
  }

  const sp = req.nextUrl.searchParams;
  const paginationParams = parsePaginationParams(sp, {
    defaultPageSize: 20,
    maxPageSize: 50,
    defaultSortBy: 'deadlineDate',
    allowedSortFields: ['deadlineDate', 'lastVerified', 'title'],
  });

  const category = (sp.get('category') || 'All') as OpportunityCategory | 'All';
  const academicStage = (sp.get('academicStage') || 'All') as AcademicStage | 'All';
  const degree = sp.get('degree') || '';
  const graduationYear = sp.get('graduationYear') ? Number(sp.get('graduationYear')) : 'All';
  const workMode = (sp.get('workMode') || 'All') as WorkMode | 'All';
  const organizationName = sp.get('organization') || '';
  const location = sp.get('location') || '';
  const skill = sp.get('skill') || '';
  const paidOnly = sp.get('paidOnly') === 'true';
  const excludeExpired = sp.get('excludeExpired') === 'true';
  const evaluateForProfile = sp.get('evaluateEligibility') === 'true';

  const cacheKey = JSON.stringify({
    category,
    academicStage,
    degree,
    graduationYear,
    workMode,
    organizationName,
    location,
    skill,
    paidOnly,
    excludeExpired,
    ...paginationParams,
  });

  const cached = getCachedValue<ReturnType<typeof queryPublicOpportunities>>(
    'public_opportunities',
    cacheKey
  );

  let catalogue: Awaited<ReturnType<typeof loadPublishedOpportunityCatalogue>> = [];
  if (!cached) {
    try { catalogue = await loadPublishedOpportunityCatalogue(); }
    catch { return jsonError('UPSTREAM_UNAVAILABLE', 'Opportunity catalogue is temporarily unavailable.', { requestId }); }
  }
  const result =
    cached ||
    queryPublicOpportunities({
      category,
      academicStage,
      degree,
      graduationYear,
      workMode,
      organizationName,
      location,
      skill,
      paidOnly,
      excludeExpired,
      verifiedOnly: true,
      search: paginationParams.search,
      sortBy: paginationParams.sortBy as 'deadlineDate' | 'lastVerified' | 'title',
      sortOrder: paginationParams.sortOrder,
      page: paginationParams.page,
      pageSize: paginationParams.pageSize,
    }, catalogue);

  if (!cached) {
    setCachedValue('public_opportunities', cacheKey, result, 30_000);
  }

  let eligibilitySummary: {
    eligibleCount: number;
    strongMatchesCount: number;
    moreInformationNeededCount: number;
    potentialMismatchCount: number;
  } | undefined;

  if (evaluateForProfile) {
    const anonProfile: StudentProfile = {
      ...DEFAULT_STUDENT_PROFILE,
      uid: 'anon_eval',
      displayName: 'Anonymous',
      email: '',
      degree: sp.get('degree') || DEFAULT_STUDENT_PROFILE.degree,
      branch: sp.get('branch') || DEFAULT_STUDENT_PROFILE.branch,
      graduationYear: Number(sp.get('graduationYear')) || DEFAULT_STUDENT_PROFILE.graduationYear,
      academicStage:
        academicStage !== 'All' ? academicStage : DEFAULT_STUDENT_PROFILE.academicStage,
      academicScore: sp.get('cgpa') || undefined,
      academicScoreType: sp.get('cgpa') ? 'CGPA (10-point)' : 'Not provided',
    };
    const recSummary = buildUnifiedOpportunityRecommendations({
      opportunities: result.opportunities,
      profile: anonProfile,
    });
    eligibilitySummary = {
      eligibleCount: recSummary.eligibleCount,
      strongMatchesCount: recSummary.strongMatchesCount,
      moreInformationNeededCount: recSummary.moreInformationNeededCount,
      potentialMismatchCount: recSummary.potentialMismatchCount,
    };
  }

  return jsonSuccess(
    {
      opportunities: result.opportunities,
      ...(eligibilitySummary ? { eligibilitySummary } : {}),
    },
    {
      requestId,
      pagination: result.pagination,
      cacheStatus: cached ? 'HIT' : 'MISS',
    }
  );
}

