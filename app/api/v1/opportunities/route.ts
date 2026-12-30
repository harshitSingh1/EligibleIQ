import {excludedPosting} from '@/lib/catalogue/closed-postings';
import { unstable_cache } from 'next/cache';
import { gzipSync, gunzipSync } from 'node:zlib';
import {
  CatalogueServiceError,
  loadPublishedOpportunityCatalogue,
  submitOpportunityForReviewServer,
} from '@/lib/catalogue/server';
import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { NextRequest } from 'next/server';
import {
  AcademicStage,
  DEFAULT_STUDENT_PROFILE,
  OpportunityCategory,
  StudentProfile,
  WorkMode,
} from '@/lib/opportunities-data';
import { buildUnifiedOpportunityRecommendations } from '@/lib/passport/eligibility-recommendation-engine';
import { hasAdminPermission } from '@/lib/admin/admin-engine';
import {
  checkRateLimit,
  generateRequestId,
  getCachedValue,
  jsonError,
  jsonSuccess,
  parseBoundedJsonBody,
  parsePaginationParams,
  setCachedValue,
} from '@/lib/backend/core/api-utils';
import { getPlatformSettingsForBackend } from '@/lib/backend/settings/platform-settings-store';
import { queryPublicOpportunities } from '@/lib/backend/services/domain-services';

// One shared, compressed public snapshot behind the CDN. Never cache a failed scan.
const sharedCatalogue = unstable_cache(async () => {
  const rows=await loadPublishedOpportunityCatalogue({strictVerifiedOnly:true,excludeExpired:false});
  const payload=gzipSync(JSON.stringify(rows)).toString('base64');
  console.info('catalogue_snapshot', {published:rows.length,bytes:payload.length});
  return {payload,at:Date.now()};
}, ['public-catalogue-v2'], {revalidate:900,tags:['public-catalogue']});

async function publicSnapshot() {
  // Standalone handlers (including CLI checks) have no Next incremental cache.
  const snapshot=await sharedCatalogue().catch((error:unknown)=>{
    if(error instanceof Error && /incrementalCache missing|missing incremental cache/i.test(error.message))return null;
    throw error;
  });
  if(!snapshot)return loadPublishedOpportunityCatalogue({strictVerifiedOnly:true,excludeExpired:false});
  const {payload,at}=snapshot;
  if(Date.now()-at>86400000) throw Error('Snapshot too old');
  const rows = JSON.parse(gunzipSync(Buffer.from(payload,'base64')).toString()) as Awaited<ReturnType<typeof loadPublishedOpportunityCatalogue>>;
  return rows.filter(row=>!excludedPosting(row));
}

export async function GET(req: NextRequest) {
  const requestId = generateRequestId('opp');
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
    maxPageSize: 200,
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
  const excludeExpired =
    sp.get('excludeExpired') !== 'false' && sp.get('includeExpired') !== 'true';
  const evaluateForProfile = sp.get('evaluateEligibility') === 'true';
  const cursor = (sp.get('cursor') || '').trim().slice(0, 256) || null;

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
    strictVerifiedOnly: true,
    cursor,
    ...paginationParams,
  });

  const cached = sp.has("audit") ? undefined : getCachedValue<ReturnType<typeof queryPublicOpportunities>>(
    'public_opportunities',
    cacheKey
  );

  let catalogue: Awaited<ReturnType<typeof loadPublishedOpportunityCatalogue>> = [];
  if (!cached) {
    try {
      catalogue = await publicSnapshot();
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
  }
  const result =
    cached ||
    queryPublicOpportunities(
      {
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
        cursor,
      },
      catalogue
    );

  if (!cached && !sp.has("audit")) {
    setCachedValue('public_opportunities', cacheKey, result, 30_000);
  }

  let eligibilitySummary:
    | {
        eligibleCount: number;
        strongMatchesCount: number;
        moreInformationNeededCount: number;
        potentialMismatchCount: number;
      }
    | undefined;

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
      headers: !evaluateForProfile && !sp.has('audit')
        ? {'Cache-Control':'public, max-age=30','Vercel-CDN-Cache-Control':'public, s-maxage=300, stale-while-revalidate=600'} : undefined,
      cacheStatus: cached ? 'HIT' : 'MISS',
    }
  );
}

/**
 * Authoritative verified-user opportunity submission endpoint.
 * Submissions always enter the private moderation queue (`pending_review`) and
 * never publish directly to public discovery.
 */
export async function POST(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('opp_sub');
  const clientKey = req.headers.get('x-forwarded-for') || 'submitter';

  const rate = checkRateLimit(`opp_submit:${clientKey}`, 20, 60_000);
  if (!rate.allowed) {
    return jsonError('RATE_LIMITED', 'Too many opportunity submissions. Please retry later.', {
      requestId,
      details: { resetAfterMs: rate.resetAfterMs },
    });
  }

  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));
  if (!authResult.authenticated || !authResult.identity) {
    return jsonError(
      authResult.errorCode || 'UNAUTHENTICATED',
      authResult.errorMessage || 'Authentication is required to submit an opportunity.',
      { requestId }
    );
  }

  const isStaffSubmitter = hasAdminPermission(
    authResult.identity.adminRole,
    'submit_opportunity_for_review'
  );
  if (!isStaffSubmitter) {
    const { settings } = await getPlatformSettingsForBackend();
    if (!settings.features.organizationSelfSubmissionsEnabled) {
      return jsonError(
        'FORBIDDEN',
        'External organization and partner submissions are currently paused by platform administration.',
        { status: 403, requestId }
      );
    }
  }

  const parsed = await parseBoundedJsonBody<Record<string, unknown>>(req, 48 * 1024);
  if (!parsed.ok) {
    return jsonError(parsed.code, parsed.message, { requestId });
  }

  try {
    const submitted = await submitOpportunityForReviewServer(
      authResult.identity,
      parsed.data
    );
    return jsonSuccess(
      {
        opportunity: submitted.opportunity,
        auditEventId: submitted.auditEventId,
      },
      { status: 201, requestId, cacheStatus: 'BYPASS' }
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
      'Opportunity submission could not be persisted.',
      { status: 503, requestId }
    );
  }
}
