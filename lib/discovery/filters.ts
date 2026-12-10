import {
  OpportunityRecord,
  StudentProfile,
  TrackedApplication,
  OpportunityCategory,
  AcademicStage,
  WorkMode,
  OPPORTUNITY_CATEGORIES,
  ACADEMIC_STAGES,
  evaluateEligibility,
  getDeadlineMetrics,
} from '@/lib/opportunities-data';
import {
  DiscoveryFilterState,
  DiscoverySortOption,
  EvaluatedDiscoveryItem,
  ActiveFilterChipDescriptor,
  EducationLevelFilter,
  BranchFilter,
  DeadlineWindowFilter,
  CompensationCategoryFilter,
  SourceVerificationFilter,
  EligibilityFilterMode,
  CategoryPillarId,
} from '@/lib/discovery/discovery-types';
import {
  scoreOpportunitySearch,
  extractNumericalStipendInr,
  inferEducationLevels,
  inferOpportunityBranches,
  normalizeSearchText,
} from '@/lib/discovery/search';
import { CATEGORY_PILLARS } from '@/lib/discovery/category-config';
import { evaluateOpportunityRelevanceAndExplanation } from '@/lib/passport/eligibility-recommendation-engine';

export const DEFAULT_DISCOVERY_FILTERS: DiscoveryFilterState = {
  query: '',
  category: 'All',
  categoryPillar: 'all',
  educationLevel: 'All',
  academicStage: 'All',
  graduationYear: 'All',
  branch: 'All',
  deadlineWindow: 'All',
  workMode: 'All',
  locationQuery: '',
  compensationFilter: 'All',
  minStipendInr: null,
  sourceVerificationFilter: 'All',
  eligibilityFilter: 'All',
  skillFilter: '',
  organizationFilter: '',
  onlyNewlyDiscovered: false,
  onlySaved: false,
  includeExpired: false,
  includeDemoData: false,
  personalizationEnabled: true,
};

/**
 * Determines whether an opportunity has an unknown, tentative, or unconfirmed deadline.
 * Unknown deadlines are treated distinctly from rolling deadlines and confirmed dates.
 */
export function isOpportunityUnknownDeadline(opp: OpportunityRecord): boolean {
  const dl = (opp.deadline || '').trim().toLowerCase();
  if (
    !dl ||
    dl === 'tba' ||
    dl === 'tbd' ||
    dl.includes('unknown') ||
    dl.includes('needs review') ||
    dl.includes('tentative')
  ) {
    return true;
  }
  if (opp.deadlineType === 'Historically estimated') {
    return true;
  }
  return false;
}

/**
 * Determines whether an opportunity has rolling applications.
 */
export function isOpportunityRollingDeadline(opp: OpportunityRecord): boolean {
  const dl = (opp.deadline || '').trim().toLowerCase();
  return dl === 'rolling' || opp.deadlineType === 'Rolling applications';
}

/**
 * Evaluates raw OpportunityRecords against the student's Opportunity Passport,
 * deadline metrics, and search engine without duplicating eligibility logic.
 */
export function evaluateDiscoveryCatalog(params: {
  opportunities: OpportunityRecord[];
  profile: StudentProfile;
  applications: TrackedApplication[];
  query: string;
  personalizationEnabled?: boolean;
  referenceDate?: Date | string;
  now?: Date | string;
}): EvaluatedDiscoveryItem[] {
  const {
    opportunities,
    profile,
    applications,
    query,
    personalizationEnabled = true,
    referenceDate,
    now,
  } = params;
  const effectiveReferenceDate = referenceDate ?? now;

  return opportunities.map((opp) => {
    const eligibility = evaluateEligibility(opp, profile);
    const deadlineMetrics = getDeadlineMetrics(
      opp.deadline,
      effectiveReferenceDate
    );
    const savedRecord = applications.find((a) => a.opportunityId === opp.id);
    const isUnknownDeadline = isOpportunityUnknownDeadline(opp);
    const isRollingDeadline = isOpportunityRollingDeadline(opp);
    const isStaleWarning = Boolean(
      opp.staleVerificationWarning || opp.materialChangePending
    );

    const searchMatch = scoreOpportunitySearch({
      opp,
      query,
      eligibility,
      deadlineMetrics,
      profile,
      personalizationEnabled,
    });

    const relEval = evaluateOpportunityRelevanceAndExplanation({
      opp,
      profile,
      savedStage: savedRecord?.stage,
      referenceDate: effectiveReferenceDate,
    });

    return {
      opp,
      eligibility,
      deadlineMetrics,
      savedRecord,
      searchMatch,
      parsedMonthlyStipendInr: extractNumericalStipendInr(opp),
      isUnknownDeadline,
      isRollingDeadline,
      isStaleWarning,
      inferredEducationLevels: inferEducationLevels(opp),
      inferredBranches: inferOpportunityBranches(opp),
      recommendationScore: relEval.relevanceScore,
      recommendationBand: relEval.relevanceBand,
      matchingReasons: relEval.matchingReasons,
      mismatchReasons: relEval.mismatchReasons,
      missingInformationReasons: relEval.missingInformationReasons,
      canonicalOutcome: relEval.eligibilityOutcome,
    };
  });
}

/**
 * Applies all discovery filters deterministically.
 * - Excludes unpublished administrative records from public discovery.
 * - Excludes synthetic demo records (isDemoData) unless includeDemoData is explicitly enabled.
 * - Excludes closed/expired records unless includeExpired or deadlineWindow === 'closed_expired' is active.
 */
export function applyDiscoveryFilters(
  items: EvaluatedDiscoveryItem[],
  filters: DiscoveryFilterState,
  hiddenOpportunityIds: string[] = []
): EvaluatedDiscoveryItem[] {
  const wantClosedOrExpired =
    filters.includeExpired || filters.deadlineWindow === 'closed_expired';

  return items.filter((item) => {
    const {
      opp,
      eligibility,
      deadlineMetrics,
      searchMatch,
      parsedMonthlyStipendInr,
      isUnknownDeadline,
      isRollingDeadline,
      isStaleWarning,
      inferredEducationLevels,
      inferredBranches,
    } = item;

    // 1. Public publication guard: never show unpublished admin records in public discovery
    if (opp.status !== 'published') return false;

    // 2. Demo data isolation guard: never leak synthetic demo records into normal public feed
    if (opp.isDemoData && !filters.includeDemoData) return false;

    // 3. User-hidden listing guard
    if (hiddenOpportunityIds.includes(opp.id)) return false;

    // 4. Closed / Expired guard (unless user explicitly opts in)
    const isClosedRecord =
      deadlineMetrics.isExpired ||
      opp.deadlineType === 'Closed' ||
      opp.lifecycleState === 'closed' ||
      opp.lifecycleState === 'expired';
    if (isClosedRecord && !wantClosedOrExpired) {
      return false;
    }

    // 5. Search query filter
    if (filters.query.trim().length > 0 && !searchMatch.matched) {
      return false;
    }

    // 6. Category filter
    if (filters.category !== 'All' && opp.category !== filters.category) {
      return false;
    }

    // 7. Category Pillar filter
    if (filters.categoryPillar !== 'all') {
      const pillar = CATEGORY_PILLARS.find((p) => p.id === filters.categoryPillar);
      if (pillar && !pillar.categories.includes(opp.category)) {
        return false;
      }
    }

    // 8. Education Level filter
    if (
      filters.educationLevel !== 'All' &&
      !inferredEducationLevels.includes(filters.educationLevel)
    ) {
      return false;
    }

    // 9. Academic Stage (Year of Study) filter
    if (
      filters.academicStage !== 'All' &&
      !(opp.eligibleStages || []).includes(filters.academicStage)
    ) {
      return false;
    }

    // 10. Graduation Batch filter
    if (
      filters.graduationYear !== 'All' &&
      !(opp.eligibleBatches || []).includes(Number(filters.graduationYear))
    ) {
      return false;
    }

    // 11. Branch / Discipline filter
    if (filters.branch !== 'All') {
      const matchesBranch =
        inferredBranches.includes(filters.branch) ||
        inferredBranches.includes('Open to All Disciplines');
      if (!matchesBranch) return false;
    }

    // 12. Deadline Window filter
    if (filters.deadlineWindow !== 'All') {
      const days = deadlineMetrics.daysRemaining;
      switch (filters.deadlineWindow) {
        case 'within_24h':
          if (isUnknownDeadline || isRollingDeadline || isClosedRecord || days === null || days > 1) {
            return false;
          }
          break;
        case 'within_7d':
          if (isUnknownDeadline || isRollingDeadline || isClosedRecord || days === null || days > 7) {
            return false;
          }
          break;
        case 'within_30d':
          if (isUnknownDeadline || isRollingDeadline || isClosedRecord || days === null || days > 30) {
            return false;
          }
          break;
        case 'closing_later':
          if (isUnknownDeadline || isRollingDeadline || isClosedRecord || days === null || days <= 30) {
            return false;
          }
          break;
        case 'rolling':
          if (!isRollingDeadline) return false;
          break;
        case 'unknown':
          if (!isUnknownDeadline) return false;
          break;
        case 'closed_expired':
          if (!isClosedRecord) return false;
          break;
      }
    }

    // 13. Work Mode filter
    if (filters.workMode !== 'All' && opp.workMode !== filters.workMode) {
      return false;
    }

    // 14. Specific Location text filter
    if (filters.locationQuery.trim().length > 0) {
      const normLocQuery = normalizeSearchText(filters.locationQuery);
      const normOppLoc = normalizeSearchText(`${opp.location} ${opp.workMode}`);
      if (!normOppLoc.includes(normLocQuery)) return false;
    }

    // 15. Compensation / Benefits filter (never treats missing compensation as unpaid)
    if (filters.compensationFilter !== 'All') {
      const rawComp = (opp.compensation || '').trim().toLowerCase();
      const isMissingOrUnknownComp =
        !rawComp || rawComp.includes('unknown') || rawComp.includes('needs review');

      switch (filters.compensationFilter) {
        case 'paid':
          if (
            isMissingOrUnknownComp ||
            (opp.compensationType !== 'Stipend' && opp.compensationType !== 'Salary')
          ) {
            return false;
          }
          break;
        case 'scholarships_funded':
          if (opp.compensationType !== 'Grant / Scholarship') return false;
          break;
        case 'prize_pool':
          if (opp.compensationType !== 'Prize Pool') return false;
          break;
        case 'unpaid_academic':
          if (isMissingOrUnknownComp || opp.compensationType !== 'Unpaid / Academic') {
            return false;
          }
          break;
        case 'unknown':
          if (!isMissingOrUnknownComp) return false;
          break;
      }
    }

    // 16. Minimum monthly stipend filter
    if (filters.minStipendInr !== null && filters.minStipendInr > 0) {
      if (
        parsedMonthlyStipendInr === null ||
        parsedMonthlyStipendInr < filters.minStipendInr
      ) {
        return false;
      }
    }

    // 17. Source & Verification filter
    if (filters.sourceVerificationFilter !== 'All') {
      switch (filters.sourceVerificationFilter) {
        case 'official_only':
          if (opp.sourceType !== 'Official source') return false;
          break;
        case 'verified_all':
          if (
            opp.sourceType !== 'Official source' &&
            opp.sourceType !== 'Authorized partner source' &&
            opp.verificationStatus !== 'officially_verified' &&
            opp.verificationStatus !== 'verified_third_party'
          ) {
            return false;
          }
          break;
        case 'needs_review':
          if (
            opp.verificationStatus !== 'needs_review' &&
            opp.sourceType !== 'Community submission' &&
            !isUnknownDeadline
          ) {
            return false;
          }
          break;
        case 'stale_warning':
          if (!isStaleWarning) return false;
          break;
      }
    }

    // 18. Eligibility-first filter
    if (filters.eligibilityFilter !== 'All') {
      switch (filters.eligibilityFilter) {
        case 'likely_eligible':
          if (eligibility.status !== 'Eligible') return false;
          break;
        case 'needs_checking':
          if (eligibility.status !== 'Potential match / Needs confirmation') return false;
          break;
        case 'not_eligible':
          if (eligibility.status !== 'Not eligible') return false;
          break;
      }
    }

    // 19. Skill filter
    if (filters.skillFilter.trim().length > 0) {
      const targetSkill = normalizeSearchText(filters.skillFilter);
      const hasSkill = (opp.requiredSkills || []).some((sk) =>
        normalizeSearchText(sk).includes(targetSkill)
      );
      if (!hasSkill) return false;
    }

    // 20. Organization filter
    if (filters.organizationFilter.trim().length > 0) {
      const targetOrg = normalizeSearchText(filters.organizationFilter);
      if (!normalizeSearchText(opp.organization).includes(targetOrg)) {
        return false;
      }
    }

    // 21. Only Newly Discovered filter
    if (filters.onlyNewlyDiscovered) {
      if ((opp.discoveryDelayHours ?? 5) > 2.2) return false;
    }

    // 22. Only Saved / Bookmarked opportunities filter
    if (filters.onlySaved) {
      if (!item.savedRecord || item.savedRecord.isSavedBookmark === false) {
        return false;
      }
    }

    return true;
  });
}

const DEADLINE_WINDOW_LABELS: Record<DeadlineWindowFilter, string> = {
  All: 'All deadlines',
  within_24h: 'Closing within 24 hours',
  within_7d: 'Closing within 7 days',
  within_30d: 'Closing within 30 days',
  closing_later: 'Closing later (>30 days)',
  rolling: 'Rolling applications',
  unknown: 'Deadline needs confirmation',
  closed_expired: 'Closed or expired',
};

const COMPENSATION_FILTER_LABELS: Record<CompensationCategoryFilter, string> = {
  All: 'All benefits',
  paid: 'Paid (Stipend / Salary)',
  scholarships_funded: 'Scholarships & Funded Grants',
  prize_pool: 'Hackathon Prize Pools',
  unpaid_academic: 'Unpaid / Academic Credit',
  unknown: 'Benefits unknown / Unspecified',
};

const SOURCE_VERIFICATION_LABELS: Record<SourceVerificationFilter, string> = {
  All: 'All sources',
  official_only: 'Official source only',
  verified_all: 'Verified sources',
  needs_review: 'Needs requirement review',
  stale_warning: 'Freshness check pending',
};

const ELIGIBILITY_FILTER_LABELS: Record<EligibilityFilterMode, string> = {
  All: 'All opportunities',
  likely_eligible: 'Likely eligible',
  needs_checking: 'Eligibility needs checking',
  not_eligible: 'Not eligible (Included)',
};

/**
 * Builds removable Active Filter Chip descriptors for all non-default filter selections.
 */
export function getActiveFilterChips(
  filters: DiscoveryFilterState
): ActiveFilterChipDescriptor[] {
  const chips: ActiveFilterChipDescriptor[] = [];

  if (filters.category !== 'All') {
    chips.push({
      key: 'category',
      groupLabel: 'Category',
      valueLabel: filters.category,
      onRemoveKey: 'category',
    });
  }

  if (filters.categoryPillar !== 'all') {
    const pillar = CATEGORY_PILLARS.find((p) => p.id === filters.categoryPillar);
    chips.push({
      key: 'categoryPillar',
      groupLabel: 'Group',
      valueLabel: pillar?.shortTitle || filters.categoryPillar,
      onRemoveKey: 'categoryPillar',
    });
  }

  if (filters.eligibilityFilter !== 'All') {
    chips.push({
      key: 'eligibilityFilter',
      groupLabel: 'Eligibility',
      valueLabel: ELIGIBILITY_FILTER_LABELS[filters.eligibilityFilter],
      onRemoveKey: 'eligibilityFilter',
    });
  }

  if (filters.educationLevel !== 'All') {
    chips.push({
      key: 'educationLevel',
      groupLabel: 'Education',
      valueLabel: filters.educationLevel,
      onRemoveKey: 'educationLevel',
    });
  }

  if (filters.academicStage !== 'All') {
    chips.push({
      key: 'academicStage',
      groupLabel: 'Year',
      valueLabel: filters.academicStage,
      onRemoveKey: 'academicStage',
    });
  }

  if (filters.graduationYear !== 'All') {
    chips.push({
      key: 'graduationYear',
      groupLabel: 'Batch',
      valueLabel: `Class of ${filters.graduationYear}`,
      onRemoveKey: 'graduationYear',
    });
  }

  if (filters.branch !== 'All') {
    chips.push({
      key: 'branch',
      groupLabel: 'Discipline',
      valueLabel: filters.branch,
      onRemoveKey: 'branch',
    });
  }

  if (filters.deadlineWindow !== 'All') {
    chips.push({
      key: 'deadlineWindow',
      groupLabel: 'Deadline',
      valueLabel: DEADLINE_WINDOW_LABELS[filters.deadlineWindow],
      onRemoveKey: 'deadlineWindow',
    });
  }

  if (filters.workMode !== 'All') {
    chips.push({
      key: 'workMode',
      groupLabel: 'Mode',
      valueLabel: filters.workMode,
      onRemoveKey: 'workMode',
    });
  }

  if (filters.locationQuery.trim()) {
    chips.push({
      key: 'locationQuery',
      groupLabel: 'City',
      valueLabel: filters.locationQuery.trim(),
      onRemoveKey: 'locationQuery',
    });
  }

  if (filters.compensationFilter !== 'All') {
    chips.push({
      key: 'compensationFilter',
      groupLabel: 'Benefits',
      valueLabel: COMPENSATION_FILTER_LABELS[filters.compensationFilter],
      onRemoveKey: 'compensationFilter',
    });
  }

  if (filters.minStipendInr !== null && filters.minStipendInr > 0) {
    chips.push({
      key: 'minStipendInr',
      groupLabel: 'Min Stipend',
      valueLabel: `≥ INR ${filters.minStipendInr.toLocaleString('en-IN')}/mo`,
      onRemoveKey: 'minStipendInr',
    });
  }

  if (filters.sourceVerificationFilter !== 'All') {
    chips.push({
      key: 'sourceVerificationFilter',
      groupLabel: 'Source',
      valueLabel: SOURCE_VERIFICATION_LABELS[filters.sourceVerificationFilter],
      onRemoveKey: 'sourceVerificationFilter',
    });
  }

  if (filters.skillFilter.trim()) {
    chips.push({
      key: 'skillFilter',
      groupLabel: 'Skill',
      valueLabel: filters.skillFilter.trim(),
      onRemoveKey: 'skillFilter',
    });
  }

  if (filters.organizationFilter.trim()) {
    chips.push({
      key: 'organizationFilter',
      groupLabel: 'Organization',
      valueLabel: filters.organizationFilter.trim(),
      onRemoveKey: 'organizationFilter',
    });
  }

  if (filters.onlyNewlyDiscovered) {
    chips.push({
      key: 'onlyNewlyDiscovered',
      groupLabel: 'Freshness',
      valueLabel: 'Newly discovered',
      onRemoveKey: 'onlyNewlyDiscovered',
    });
  }

  if (filters.onlySaved) {
    chips.push({
      key: 'onlySaved',
      groupLabel: 'Saved',
      valueLabel: 'Saved opportunities',
      onRemoveKey: 'onlySaved',
    });
  }

  if (filters.includeExpired && filters.deadlineWindow !== 'closed_expired') {
    chips.push({
      key: 'includeExpired',
      groupLabel: 'Lifecycle',
      valueLabel: 'Including closed/expired',
      onRemoveKey: 'includeExpired',
    });
  }

  if (filters.includeDemoData) {
    chips.push({
      key: 'includeDemoData',
      groupLabel: 'Fixture Mode',
      valueLabel: 'Including Demo Data',
      onRemoveKey: 'includeDemoData',
    });
  }

  return chips;
}

/**
 * Removes a single filter facet while preserving all other active filters and search query.
 */
export function removeSingleDiscoveryFilter(
  current: DiscoveryFilterState,
  key: keyof DiscoveryFilterState
): DiscoveryFilterState {
  return {
    ...current,
    [key]: DEFAULT_DISCOVERY_FILTERS[key],
  };
}

/**
 * Clears all discovery filters while optionally preserving the search query and personalization preference.
 */
export function clearAllDiscoveryFilters(
  current: DiscoveryFilterState,
  options?: { preserveQuery?: boolean }
): DiscoveryFilterState {
  return {
    ...DEFAULT_DISCOVERY_FILTERS,
    query: options?.preserveQuery ? current.query : '',
    personalizationEnabled: current.personalizationEnabled,
  };
}

/**
 * Serializes active discovery state into a clean URLSearchParams string.
 * Never places sensitive Passport information in the URL.
 */
export function serializeDiscoveryStateToSearchParams(
  filters: DiscoveryFilterState,
  sortBy: DiscoverySortOption,
  inspectedOppId?: string | null
): string {
  const params = new URLSearchParams();

  if (filters.query.trim()) params.set('q', filters.query.trim());
  if (filters.category !== 'All') params.set('category', filters.category);
  if (filters.categoryPillar !== 'all') params.set('pillar', filters.categoryPillar);
  if (filters.educationLevel !== 'All') params.set('education', filters.educationLevel);
  if (filters.academicStage !== 'All') params.set('year', filters.academicStage);
  if (filters.graduationYear !== 'All') {
    params.set('batch', String(filters.graduationYear));
  }
  if (filters.branch !== 'All') params.set('branch', filters.branch);
  if (filters.deadlineWindow !== 'All') params.set('deadline', filters.deadlineWindow);
  if (filters.workMode !== 'All') params.set('location', filters.workMode);
  if (filters.locationQuery.trim()) params.set('city', filters.locationQuery.trim());
  if (filters.compensationFilter !== 'All') {
    params.set('compensation', filters.compensationFilter);
  }
  if (filters.minStipendInr !== null && filters.minStipendInr > 0) {
    params.set('minStipend', String(filters.minStipendInr));
  }
  if (filters.sourceVerificationFilter !== 'All') {
    params.set('verified', filters.sourceVerificationFilter);
  }
  if (filters.eligibilityFilter !== 'All') {
    params.set('eligibility', filters.eligibilityFilter);
  }
  if (filters.skillFilter.trim()) params.set('skill', filters.skillFilter.trim());
  if (filters.organizationFilter.trim()) {
    params.set('org', filters.organizationFilter.trim());
  }
  if (filters.onlyNewlyDiscovered) params.set('new', '1');
  if (filters.onlySaved) params.set('saved', '1');
  if (filters.includeExpired) params.set('expired', '1');
  if (sortBy !== 'relevance') params.set('sort', sortBy);
  if (inspectedOppId) params.set('opp', inspectedOppId);

  return params.toString();
}

const VALID_EDUCATION_LEVELS: EducationLevelFilter[] = [
  'All',
  'Undergraduate',
  'Postgraduate',
  'Recent graduate',
  'Doctoral / PhD',
];

const VALID_BRANCHES: BranchFilter[] = [
  'All',
  'Computer Science & IT',
  'Electronics & Electrical',
  'Mechanical, Aerospace & Civil',
  'All STEM & Science',
  'Open to All Disciplines',
];

const VALID_DEADLINE_WINDOWS: DeadlineWindowFilter[] = [
  'All',
  'within_24h',
  'within_7d',
  'within_30d',
  'closing_later',
  'rolling',
  'unknown',
  'closed_expired',
];

const VALID_WORK_MODES: (WorkMode | 'All')[] = ['All', 'Remote', 'Hybrid', 'On-site'];

const VALID_COMPENSATION_FILTERS: CompensationCategoryFilter[] = [
  'All',
  'paid',
  'scholarships_funded',
  'prize_pool',
  'unpaid_academic',
  'unknown',
];

const VALID_VERIFICATION_FILTERS: SourceVerificationFilter[] = [
  'All',
  'official_only',
  'verified_all',
  'needs_review',
  'stale_warning',
];

const VALID_ELIGIBILITY_FILTERS: EligibilityFilterMode[] = [
  'All',
  'likely_eligible',
  'needs_checking',
  'not_eligible',
];

const VALID_SORT_OPTIONS: DiscoverySortOption[] = [
  'relevance',
  'deadline_soonest',
  'newest_discovered',
  'recently_verified',
  'stipend_high_to_low',
];

/**
 * Safely parses URL query parameters back into DiscoveryFilterState + sortBy + inspectedOppId.
 * Invalid query parameters are ignored safely.
 */
export function parseDiscoveryStateFromSearchParams(
  searchStringOrParams: string | URLSearchParams
): {
  filters: DiscoveryFilterState;
  sortBy: DiscoverySortOption;
  inspectedOppId: string | null;
} {
  const params =
    typeof searchStringOrParams === 'string'
      ? new URLSearchParams(searchStringOrParams)
      : searchStringOrParams;

  const nextFilters: DiscoveryFilterState = { ...DEFAULT_DISCOVERY_FILTERS };

  const q = params.get('q');
  if (q !== null) nextFilters.query = q.slice(0, 120);

  const cat = params.get('category');
  if (cat && OPPORTUNITY_CATEGORIES.includes(cat as OpportunityCategory)) {
    nextFilters.category = cat as OpportunityCategory;
  }

  const pillar = params.get('pillar');
  if (pillar && CATEGORY_PILLARS.some((p) => p.id === pillar)) {
    nextFilters.categoryPillar = pillar as CategoryPillarId;
  }

  const edu = params.get('education');
  if (edu && VALID_EDUCATION_LEVELS.includes(edu as EducationLevelFilter)) {
    nextFilters.educationLevel = edu as EducationLevelFilter;
  }

  const year = params.get('year');
  if (year && ACADEMIC_STAGES.includes(year as AcademicStage)) {
    nextFilters.academicStage = year as AcademicStage;
  }

  const batch = params.get('batch');
  if (batch) {
    const numBatch = Number(batch);
    if ([2024, 2025, 2026, 2027, 2028, 2029, 2030].includes(numBatch)) {
      nextFilters.graduationYear = numBatch;
    }
  }

  const branch = params.get('branch');
  if (branch && VALID_BRANCHES.includes(branch as BranchFilter)) {
    nextFilters.branch = branch as BranchFilter;
  }

  const deadline = params.get('deadline');
  if (deadline && VALID_DEADLINE_WINDOWS.includes(deadline as DeadlineWindowFilter)) {
    nextFilters.deadlineWindow = deadline as DeadlineWindowFilter;
  }

  const locMode = params.get('location');
  if (locMode && VALID_WORK_MODES.includes(locMode as WorkMode)) {
    nextFilters.workMode = locMode as WorkMode;
  }

  const city = params.get('city');
  if (city !== null) nextFilters.locationQuery = city.slice(0, 60);

  const comp = params.get('compensation');
  if (comp && VALID_COMPENSATION_FILTERS.includes(comp as CompensationCategoryFilter)) {
    nextFilters.compensationFilter = comp as CompensationCategoryFilter;
  }

  const minStipend = params.get('minStipend');
  if (minStipend) {
    const parsedNum = Number(minStipend);
    if (!Number.isNaN(parsedNum) && parsedNum > 0 && parsedNum <= 500000) {
      nextFilters.minStipendInr = parsedNum;
    }
  }

  const verified = params.get('verified');
  if (
    verified &&
    VALID_VERIFICATION_FILTERS.includes(verified as SourceVerificationFilter)
  ) {
    nextFilters.sourceVerificationFilter = verified as SourceVerificationFilter;
  }

  const elig = params.get('eligibility');
  if (elig && VALID_ELIGIBILITY_FILTERS.includes(elig as EligibilityFilterMode)) {
    nextFilters.eligibilityFilter = elig as EligibilityFilterMode;
  }

  const skill = params.get('skill');
  if (skill !== null) nextFilters.skillFilter = skill.slice(0, 60);

  const org = params.get('org');
  if (org !== null) nextFilters.organizationFilter = org.slice(0, 80);

  if (params.get('new') === '1') nextFilters.onlyNewlyDiscovered = true;
  if (params.get('saved') === '1') nextFilters.onlySaved = true;
  if (params.get('expired') === '1') nextFilters.includeExpired = true;

  const sortParam = params.get('sort');
  const sortBy: DiscoverySortOption =
    sortParam && VALID_SORT_OPTIONS.includes(sortParam as DiscoverySortOption)
      ? (sortParam as DiscoverySortOption)
      : 'relevance';

  const oppParam = params.get('opp');
  const inspectedOppId = oppParam && oppParam.trim() ? oppParam.trim() : null;

  return { filters: nextFilters, sortBy, inspectedOppId };
}
