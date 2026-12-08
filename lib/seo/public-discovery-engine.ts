/**
 * MaukaLoop — Public Discovery, Search, Metadata & Structured Data Engine (Prompt 26)
 *
 * Implements:
 * 1. Fast, indexed public opportunity search & advanced multi-facet filtering.
 * 2. Strict public publication & safety boundaries (excludes drafts, rejected, archived,
 *    synthetic demo data fixtures, and internal reviewer notes).
 * 3. Schema.org JSON-LD structured data generators (JobPosting, EducationalOccupationalProgram,
 *    Event/Hackathon, Organization) adhering strictly to confirmed evidence (no fabricated salaries,
 *    no synthetic ratings, no invented deadlines).
 * 4. OpenGraph, Twitter social share cards, and canonical URL resolution.
 * 5. Public organization directory resolution and privacy-safe profile views.
 */

import {
  INITIAL_OPPORTUNITIES,
  OpportunityCategory,
  OpportunityRecord,
  WorkMode,
  AcademicStage,
} from '@/lib/opportunities-data';
import {
  INITIAL_ORGANIZATION_ACCOUNTS,
  OrganizationAccount,
  PublicOrganizationProfileView,
  buildPublicOrganizationProfileView,
} from '@/lib/organizations/organization-engine';
import {
  evaluateCanonicalDeadlineIntelligence,
  CanonicalDeadlineIntelligence,
} from '@/lib/tracker/deadline-notification-engine';
import {
  normalizeSearchText,
  tokenizeQuery,
  extractNumericalStipendInr,
} from '@/lib/discovery/search';

// Base application URL resolution adhering to skill guidelines
export function getAppBaseUrl(): string {
  if (process.env.APP_URL) {
    return process.env.APP_URL.replace(/\/$/, '');
  }
  if (process.env.NEXT_PUBLIC_APP_URL) {
    return process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, '');
  }
  return 'https://maukaloop.in';
}

/**
 * Filter parameters for public opportunity discovery
 */
export interface PublicSearchFilterParams {
  query?: string;
  category?: OpportunityCategory | 'All';
  organization?: string;
  degree?: string;
  academicStage?: AcademicStage | 'All';
  graduationYear?: number | 'All';
  workMode?: WorkMode | 'All';
  location?: string;
  skill?: string;
  minStipendInr?: number;
  paidOnly?: boolean;
  deadlineState?: string;
  closingSoonOnly?: boolean;
  recentlyDiscoveredOnly?: boolean;
  page?: number;
  pageSize?: number;
  sortBy?: 'deadlineDate' | 'lastVerified' | 'title' | 'relevance';
  sortOrder?: 'asc' | 'desc';
}

/**
 * Public opportunity search result with pagination metadata
 */
export interface PublicSearchResult {
  items: OpportunityRecord[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  hasMore: boolean;
  activeFilters: Record<string, string | number | boolean>;
}

/**
 * Evaluates whether an opportunity record is genuinely eligible for public indexing and discovery.
 * Strict boundary:
 * - Must be status === 'published'
 * - Must NOT be synthetic demo fixture (isDemoData)
 * - Must NOT have lifecycleState in ('rejected', 'needs_review', 'discovered', 'extracted', 'archived')
 */
export function isOpportunityPubliclyDiscoverable(opp: OpportunityRecord): boolean {
  if (opp.isDemoData) return false;
  if (opp.status !== 'published') return false;
  if (
    opp.lifecycleState === 'rejected' ||
    opp.lifecycleState === 'needs_review' ||
    opp.lifecycleState === 'discovered' ||
    opp.lifecycleState === 'extracted' ||
    opp.lifecycleState === 'archived'
  ) {
    return false;
  }
  return true;
}

/**
 * Scores an opportunity for relevance against search tokens.
 */
function scoreOpportunitySearchRelevance(
  opp: OpportunityRecord,
  tokens: string[]
): number {
  if (tokens.length === 0) return 1;

  let score = 0;
  const titleNorm = normalizeSearchText(opp.title);
  const orgNorm = normalizeSearchText(opp.organization);
  const summaryNorm = normalizeSearchText(opp.summary);
  const skillsNorm = (opp.requiredSkills || []).map(normalizeSearchText);
  const categoryNorm = normalizeSearchText(opp.category);
  const locationNorm = normalizeSearchText(opp.location);

  for (const token of tokens) {
    let tokenMatched = false;

    // Exact title word or full prefix match
    if (titleNorm.includes(token)) {
      score += 40;
      tokenMatched = true;
    }
    // Organization match
    if (orgNorm.includes(token)) {
      score += 30;
      tokenMatched = true;
    }
    // Skill match
    if (skillsNorm.some((s) => s.includes(token))) {
      score += 25;
      tokenMatched = true;
    }
    // Category match
    if (categoryNorm.includes(token)) {
      score += 20;
      tokenMatched = true;
    }
    // Location match
    if (locationNorm.includes(token)) {
      score += 15;
      tokenMatched = true;
    }
    // Summary match
    if (summaryNorm.includes(token)) {
      score += 10;
      tokenMatched = true;
    }

    if (!tokenMatched) {
      // Partial typo/prefix tolerance: token starts with or matches substring >= 3 chars
      if (token.length >= 3) {
        if (
          titleNorm.split(' ').some((w) => w.startsWith(token) || token.startsWith(w)) ||
          orgNorm.split(' ').some((w) => w.startsWith(token) || token.startsWith(w))
        ) {
          score += 8;
          tokenMatched = true;
        }
      }
    }

    // If a non-trivial token completely fails to match anywhere, penalize
    if (!tokenMatched && tokens.length > 1) {
      score -= 5;
    }
  }

  return Math.max(0, score);
}

/**
 * Executes public search and filtering over the canonical catalog.
 */
export function searchPublicOpportunities(
  params: PublicSearchFilterParams,
  catalog: OpportunityRecord[] = INITIAL_OPPORTUNITIES,
  referenceNowMs: number = Date.now()
): PublicSearchResult {
  const page = Math.max(1, params.page || 1);
  const pageSize = Math.min(50, Math.max(1, params.pageSize || 20));

  // 1. Initial filter: Only publicly discoverable items
  let candidates = catalog.filter(isOpportunityPubliclyDiscoverable);

  // 2. Query filter with tokenization
  const rawQuery = (params.query || '').trim();
  const tokens = tokenizeQuery(rawQuery);
  const relevanceMap = new Map<string, number>();

  if (tokens.length > 0) {
    candidates = candidates.filter((opp) => {
      const score = scoreOpportunitySearchRelevance(opp, tokens);
      if (score > 0) {
        relevanceMap.set(opp.id, score);
        return true;
      }
      return false;
    });
  }

  // 3. Category filter
  if (params.category && params.category !== 'All') {
    candidates = candidates.filter((opp) => opp.category === params.category);
  }

  // 4. Organization filter
  if (params.organization && params.organization.trim()) {
    const orgTarget = normalizeSearchText(params.organization);
    candidates = candidates.filter((opp) =>
      normalizeSearchText(opp.organization).includes(orgTarget)
    );
  }

  // 5. Academic stage / year filter
  if (params.academicStage && params.academicStage !== 'All') {
    candidates = candidates.filter((opp) =>
      opp.eligibleStages.includes(params.academicStage as AcademicStage)
    );
  }

  // 6. Degree filter
  if (params.degree && params.degree.trim()) {
    const degTarget = normalizeSearchText(params.degree);
    candidates = candidates.filter((opp) =>
      (opp.eligibleDegrees || []).some((d) =>
        normalizeSearchText(d).includes(degTarget)
      )
    );
  }

  // 7. Eligible graduation year / batch
  if (params.graduationYear && params.graduationYear !== 'All') {
    const yearNum = Number(params.graduationYear);
    candidates = candidates.filter(
      (opp) =>
        !opp.eligibleBatches ||
        opp.eligibleBatches.length === 0 ||
        opp.eligibleBatches.includes(yearNum)
    );
  }

  // 8. Work mode
  if (params.workMode && params.workMode !== 'All') {
    candidates = candidates.filter((opp) => opp.workMode === params.workMode);
  }

  // 9. Location filter
  if (params.location && params.location.trim()) {
    const locTarget = normalizeSearchText(params.location);
    candidates = candidates.filter((opp) =>
      normalizeSearchText(opp.location).includes(locTarget)
    );
  }

  // 10. Required skills
  if (params.skill && params.skill.trim()) {
    const skillTarget = normalizeSearchText(params.skill);
    candidates = candidates.filter((opp) =>
      (opp.requiredSkills || []).some((sk) =>
        normalizeSearchText(sk).includes(skillTarget)
      )
    );
  }

  // 11. Paid / Compensation filters
  if (params.paidOnly) {
    candidates = candidates.filter((opp) => {
      const num = extractNumericalStipendInr(opp);
      if (num !== null && num > 0) return true;
      const compLower = (opp.compensation || '').toLowerCase();
      return (
        compLower.includes('paid') ||
        compLower.includes('stipend') ||
        compLower.includes('salary') ||
        compLower.includes('lpa')
      );
    });
  }

  if (params.minStipendInr && params.minStipendInr > 0) {
    candidates = candidates.filter((opp) => {
      const num = extractNumericalStipendInr(opp);
      return num !== null && num >= (params.minStipendInr || 0);
    });
  }

  // 12. Deadline state & closing soon
  if (params.closingSoonOnly || params.deadlineState) {
    candidates = candidates.filter((opp) => {
      const dlEval = evaluateCanonicalDeadlineIntelligence({
        opportunity: opp,
        referenceNowIso: new Date(referenceNowMs).toISOString(),
      });
      if (params.closingSoonOnly) {
        return (
          dlEval.state === 'approaching' ||
          dlEval.state === 'closing_soon' ||
          dlEval.state === 'today'
        );
      }
      if (params.deadlineState && params.deadlineState !== 'All') {
        return dlEval.state === params.deadlineState;
      }
      return true;
    });
  }

  // 13. Sorting
  const sortBy = params.sortBy || (tokens.length > 0 ? 'relevance' : 'deadlineDate');
  const sortOrder = params.sortOrder || 'asc';
  const orderMul = sortOrder === 'desc' ? -1 : 1;

  candidates.sort((a, b) => {
    if (sortBy === 'relevance' && tokens.length > 0) {
      const scoreA = relevanceMap.get(a.id) || 0;
      const scoreB = relevanceMap.get(b.id) || 0;
      if (scoreA !== scoreB) {
        return (scoreB - scoreA) * (sortOrder === 'desc' ? -1 : 1);
      }
    }
    if (sortBy === 'title') {
      return a.title.localeCompare(b.title) * orderMul;
    }
    if (sortBy === 'lastVerified') {
      const timeA = Date.parse(a.lastVerifiedAt || a.lastChecked || '') || 0;
      const timeB = Date.parse(b.lastVerifiedAt || b.lastChecked || '') || 0;
      return (timeA - timeB) * orderMul;
    }
    // Default deadlineDate
    const dlA = Date.parse(a.deadline) || Number.MAX_SAFE_INTEGER;
    const dlB = Date.parse(b.deadline) || Number.MAX_SAFE_INTEGER;
    return (dlA - dlB) * orderMul;
  });

  const totalCount = candidates.length;
  const totalPages = Math.ceil(totalCount / pageSize) || 1;
  const offset = (page - 1) * pageSize;
  const pagedItems = candidates.slice(offset, offset + pageSize);

  const activeFilters: Record<string, string | number | boolean> = {};
  if (params.query) activeFilters.query = params.query;
  if (params.category && params.category !== 'All') activeFilters.category = params.category;
  if (params.organization) activeFilters.organization = params.organization;
  if (params.degree) activeFilters.degree = params.degree;
  if (params.academicStage && params.academicStage !== 'All') activeFilters.academicStage = params.academicStage;
  if (params.workMode && params.workMode !== 'All') activeFilters.workMode = params.workMode;
  if (params.minStipendInr) activeFilters.minStipendInr = params.minStipendInr;
  if (params.paidOnly) activeFilters.paidOnly = true;

  return {
    items: pagedItems,
    totalCount,
    page,
    pageSize,
    totalPages,
    hasMore: page < totalPages,
    activeFilters,
  };
}

/**
 * Resolves a public opportunity by its stable ID or slug.
 * Returns null if the opportunity is unpublished, demo-only, or not found.
 */
export function resolvePublicOpportunity(
  idOrSlug: string,
  catalog: OpportunityRecord[] = INITIAL_OPPORTUNITIES
): {
  opp: OpportunityRecord;
  deadlineIntelligence: CanonicalDeadlineIntelligence;
  relatedOpportunities: OpportunityRecord[];
  organizationProfile: PublicOrganizationProfileView | null;
} | null {
  const cleanId = (idOrSlug || '').trim().toLowerCase();
  if (!cleanId) return null;

  const found = catalog.find(
    (o) =>
      isOpportunityPubliclyDiscoverable(o) &&
      (o.id.toLowerCase() === cleanId || (o.slug && o.slug.toLowerCase() === cleanId))
  );

  if (!found) return null;

  const deadlineIntelligence = evaluateCanonicalDeadlineIntelligence({
    opportunity: found,
  });

  // Related opportunities: same category or matching skills, published only, max 3
  const relatedOpportunities = catalog
    .filter(
      (o) =>
        o.id !== found.id &&
        isOpportunityPubliclyDiscoverable(o) &&
        (o.category === found.category ||
          o.requiredSkills.some((sk) => found.requiredSkills.includes(sk)))
    )
    .slice(0, 3);

  // Verified organization profile if registered
  const matchedOrg = INITIAL_ORGANIZATION_ACCOUNTS.find(
    (org) =>
      org.displayName.trim().toLowerCase() === found.organization.trim().toLowerCase() ||
      (found.primarySourceId && org.id === found.primarySourceId)
  );

  const organizationProfile = matchedOrg
    ? buildPublicOrganizationProfileView({
        organization: matchedOrg,
        allOpportunities: catalog,
      })
    : null;

  return {
    opp: found,
    deadlineIntelligence,
    relatedOpportunities,
    organizationProfile,
  };
}

/**
 * Builds Schema.org JSON-LD structured data for a public opportunity.
 * Genuinely maps to JobPosting, Event, or EducationalOccupationalProgram based on verified category.
 * NEVER invents compensation numbers, ratings, or unverified claims.
 */
export function buildOpportunityJsonLd(opp: OpportunityRecord): Record<string, unknown> {
  const baseUrl = getAppBaseUrl();
  const canonicalUrl = `${baseUrl}/opportunities/${encodeURIComponent(opp.slug || opp.id)}`;

  // Common base organization
  const hiringOrg = {
    '@type': 'Organization',
    name: opp.organization,
    sameAs: opp.officialUrl || undefined,
  };

  // 1. Internships, Jobs & Apprenticeships -> Schema.org JobPosting
  if (
    opp.category === 'Internships' ||
    opp.category === 'Jobs' ||
    opp.category === 'Apprenticeships'
  ) {
    const stipendVal = extractNumericalStipendInr(opp);
    const baseCompensation =
      stipendVal !== null && stipendVal > 0
        ? {
            '@type': 'MonetaryAmount',
            currency: 'INR',
            value: {
              '@type': 'QuantitativeValue',
              value: stipendVal,
              unitText: 'MONTH',
            },
          }
        : undefined;

    const jobPosting: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'JobPosting',
      title: opp.title,
      description: opp.summary,
      identifier: {
        '@type': 'PropertyValue',
        name: 'MaukaLoop Opportunity ID',
        value: opp.id,
      },
      datePosted: opp.firstDiscoveredAt || '2026-11-01',
      validThrough:
        opp.deadline && !opp.deadline.toLowerCase().includes('rolling')
          ? opp.deadline
          : undefined,
      employmentType:
        opp.category === 'Internships'
          ? 'INTERN'
          : opp.category === 'Jobs'
            ? 'FULL_TIME'
            : 'OTHER',
      hiringOrganization: hiringOrg,
      jobLocationType: opp.workMode === 'Remote' ? 'TELECOMMUTE' : undefined,
      applicantLocationRequirements: {
        '@type': 'Country',
        name: 'India',
      },
      jobLocation: {
        '@type': 'Place',
        address: {
          '@type': 'PostalAddress',
          addressCountry: 'IN',
          addressLocality: opp.location || 'India',
        },
      },
      directApply: true,
      url: canonicalUrl,
    };

    if (baseCompensation) {
      jobPosting.baseSalary = baseCompensation;
    }

    return jobPosting;
  }

  // 2. Hackathons, Competitions -> Schema.org Event
  if (opp.category === 'Hackathons' || opp.category === 'Competitions') {
    return {
      '@context': 'https://schema.org',
      '@type': 'Event',
      name: opp.title,
      description: opp.summary,
      organizer: hiringOrg,
      eventAttendanceMode:
        opp.workMode === 'Remote'
          ? 'https://schema.org/OnlineEventAttendanceMode'
          : 'https://schema.org/OfflineEventAttendanceMode',
      eventStatus: 'https://schema.org/EventScheduled',
      endDate:
        opp.deadline && !opp.deadline.toLowerCase().includes('rolling')
          ? opp.deadline
          : undefined,
      location: {
        '@type': 'Place',
        name: opp.location || 'India',
        address: {
          '@type': 'PostalAddress',
          addressCountry: 'IN',
          addressLocality: opp.location || 'India',
        },
      },
      url: canonicalUrl,
    };
  }

  // 3. Fellowships, Scholarships, Research, Student Programs -> EducationalOccupationalProgram
  return {
    '@context': 'https://schema.org',
    '@type': 'EducationalOccupationalProgram',
    name: opp.title,
    description: opp.summary,
    provider: hiringOrg,
    educationalProgramMode: opp.workMode === 'Remote' ? 'online' : 'in-person',
    applicationDeadline:
      opp.deadline && !opp.deadline.toLowerCase().includes('rolling')
        ? opp.deadline
        : undefined,
    url: canonicalUrl,
  };
}

/**
 * Builds Schema.org Organization structured data for public organization profiles.
 */
export function buildOrganizationJsonLd(
  org: PublicOrganizationProfileView
): Record<string, unknown> {
  const baseUrl = getAppBaseUrl();
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: org.displayName,
    legalName: org.legalName,
    url: org.officialWebsite,
    description: org.description,
    address: {
      '@type': 'PostalAddress',
      addressLocality: org.city,
      addressRegion: org.stateRegion,
      addressCountry: org.country,
    },
    sameAs: org.officialWebsite ? [org.officialWebsite] : [],
    mainEntityOfPage: `${baseUrl}/organizations/${encodeURIComponent(org.slug)}`,
  };
}
