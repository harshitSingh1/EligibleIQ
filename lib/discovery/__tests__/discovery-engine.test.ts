import { describe, expect, it } from 'bun:test';
import {
  INITIAL_OPPORTUNITIES,
  DEFAULT_STUDENT_PROFILE,
  OpportunityRecord,
  StudentProfile,
  TrackedApplication,
  evaluateEligibility,
  getDeadlineMetrics,
} from '../../opportunities-data';
import {
  DEFAULT_DISCOVERY_FILTERS,
  evaluateDiscoveryCatalog,
  applyDiscoveryFilters,
  getActiveFilterChips,
  removeSingleDiscoveryFilter,
  clearAllDiscoveryFilters,
  serializeDiscoveryStateToSearchParams,
  parseDiscoveryStateFromSearchParams,
  isOpportunityUnknownDeadline,
} from '../filters';
import {
  scoreOpportunitySearch,
  extractNumericalStipendInr,
  generateSearchSuggestions,
} from '../search';
import { sortDiscoveryItems } from '../sorting';
import {
  CATEGORY_PILLARS,
  CATEGORY_DISCOVERY_CONFIGS,
  QUICK_DISCOVERY_SHORTCUTS,
} from '../category-config';

describe('MaukaLoop Opportunity Discovery, Search & Filter Engine (Prompt 8 — 22 Scenarios)', () => {
  const baseProfile: StudentProfile = {
    ...DEFAULT_STUDENT_PROFILE,
    academicStage: 'Second Year',
    graduationYear: 2028,
    degree: 'B.Tech / B.E.',
    branch: 'Computer Science & Engineering (CSE)',
    experienceMonths: 0,
    skills: ['Python', 'C++', 'Git'],
    qualifiedExams: [],
    hiddenOpportunityIds: [],
  };

  const baseSavedApps: TrackedApplication[] = [
    {
      id: 'app-gsoc-1',
      userId: 'guest',
      opportunityId: 'opp-gsoc-2027-prep',
      opportunityTitle: 'Google Summer of Code (GSoC) — Open Source Contributor Program',
      organization: 'Google Open Source',
      category: 'Open source',
      deadline: '2026-12-18',
      stage: 'Saved',
      updatedAt: '2026-11-01T10:00:00Z',
      officialUrl: 'https://summerofcode.withgoogle.com/',
      notes: '',
      reminderDate: '2026-12-10',
    },
  ];

  // 1. Case-insensitive search
  it('1. performs case-insensitive search across uppercase, lowercase, and mixed-case queries', () => {
    const opp = INITIAL_OPPORTUNITIES.find((o) => o.id === 'opp-razorpay-winter-2027')!;
    const eligibility = evaluateEligibility(opp, baseProfile);
    const deadlineMetrics = getDeadlineMetrics(opp.deadline, '2026-11-01');

    const upper = scoreOpportunitySearch({
      opp,
      query: 'RAZORPAY',
      eligibility,
      deadlineMetrics,
      profile: baseProfile,
    });
    const lower = scoreOpportunitySearch({
      opp,
      query: 'razorpay',
      eligibility,
      deadlineMetrics,
      profile: baseProfile,
    });
    const mixed = scoreOpportunitySearch({
      opp,
      query: 'RaZoRpAy',
      eligibility,
      deadlineMetrics,
      profile: baseProfile,
    });

    expect(upper.matched).toBe(true);
    expect(lower.matched).toBe(true);
    expect(mixed.matched).toBe(true);
    expect(upper.score).toBe(lower.score);
    expect(lower.score).toBe(mixed.score);
  });

  // 2. Partial title matching
  it('2. matches partial title substrings and token prefixes accurately', () => {
    const query = 'Summer of Code';
    const evaluated = evaluateDiscoveryCatalog({
      opportunities: INITIAL_OPPORTUNITIES,
      profile: baseProfile,
      applications: [],
      query,
      referenceDate: '2026-11-01',
    });
    const filtered = applyDiscoveryFilters(evaluated, {
      ...DEFAULT_DISCOVERY_FILTERS,
      query,
    });
    expect(filtered.some((i) => i.opp.id === 'opp-gsoc-2027-prep')).toBe(true);
    const gsocItem = filtered.find((i) => i.opp.id === 'opp-gsoc-2027-prep')!;
    expect(gsocItem.searchMatch.matchedFields).toContain('title');
  });

  // 3. Organization-name matching
  it('3. matches organization names including acronyms and full names (e.g., ISRO, Reliance, IIT)', () => {
    const query = 'ISRO';
    const evaluated = evaluateDiscoveryCatalog({
      opportunities: INITIAL_OPPORTUNITIES,
      profile: baseProfile,
      applications: [],
      query,
      referenceDate: '2026-11-01',
    });
    const isroResults = applyDiscoveryFilters(evaluated, {
      ...DEFAULT_DISCOVERY_FILTERS,
      query,
    });
    expect(isroResults.length).toBeGreaterThan(0);
    expect(isroResults[0].opp.id).toBe('opp-isro-nrsc-2026');
    expect(isroResults[0].searchMatch.matchedFields).toContain('title');
  });

  // 4. Category matching
  it('4. matches category terms in free-text search (e.g., scholarship, fellowship, hackathon)', () => {
    const query = 'Scholarships';
    const evaluated = evaluateDiscoveryCatalog({
      opportunities: INITIAL_OPPORTUNITIES,
      profile: baseProfile,
      applications: [],
      query,
      referenceDate: '2026-11-01',
    });
    const results = applyDiscoveryFilters(evaluated, {
      ...DEFAULT_DISCOVERY_FILTERS,
      query,
    });
    expect(results.length).toBeGreaterThan(0);
    expect(results.some((r) => r.opp.category === 'Scholarships')).toBe(true);
  });

  // 5. Skill matching
  it('5. matches required skills in search queries and boosts skill matches', () => {
    const query = 'Geospatial Analysis';
    const evaluated = evaluateDiscoveryCatalog({
      opportunities: INITIAL_OPPORTUNITIES,
      profile: baseProfile,
      applications: [],
      query,
      referenceDate: '2026-11-01',
    });
    const results = applyDiscoveryFilters(evaluated, {
      ...DEFAULT_DISCOVERY_FILTERS,
      query,
    });
    expect(results.length).toBe(1);
    expect(results[0].opp.id).toBe('opp-isro-nrsc-2026');
    expect(results[0].searchMatch.matchedFields).toContain('requiredSkills');
  });

  // 6. Search with missing fields
  it('6. safely handles records with missing, empty, or undefined optional fields without throwing', () => {
    const sparseOpp: OpportunityRecord = {
      id: 'opp-sparse-test',
      title: 'Minimal Campus Workshop',
      organization: 'State Tech College',
      category: 'Student programs',
      classification: 'Workshop',
      summary: '',
      location: '',
      workMode: 'On-site',
      compensation: '',
      compensationType: 'Unpaid / Academic',
      deadline: 'Rolling',
      deadlineType: 'Rolling applications',
      eligibleStages: ['First Year'],
      eligibleDegrees: [],
      eligibleBatches: [],
      maxExperienceMonths: 0,
      requiredSkills: [],
      requiredExam: 'None',
      officialUrl: 'https://example.edu/workshop',
      sourceType: 'Official source',
      sourceName: 'State Tech Portal',
      lastChecked: '',
      lastVerifiedAt: '',
      status: 'published',
      createdBy: 'system',
    };

    const evaluated = evaluateDiscoveryCatalog({
      opportunities: [sparseOpp],
      profile: baseProfile,
      applications: [],
      query: 'Workshop',
      referenceDate: '2026-11-01',
    });
    const filtered = applyDiscoveryFilters(evaluated, {
      ...DEFAULT_DISCOVERY_FILTERS,
      query: 'Workshop',
    });
    expect(filtered.length).toBe(1);
    expect(filtered[0].opp.id).toBe('opp-sparse-test');
    expect(filtered[0].parsedMonthlyStipendInr).toBeNull();
  });

  // 7. Multiple filters applied together
  it('7. applies multiple filters together (Category + Work Mode + Batch + Compensation)', () => {
    const evaluated = evaluateDiscoveryCatalog({
      opportunities: INITIAL_OPPORTUNITIES,
      profile: baseProfile,
      applications: [],
      query: '',
      referenceDate: '2026-11-01',
    });
    const multiFiltered = applyDiscoveryFilters(evaluated, {
      ...DEFAULT_DISCOVERY_FILTERS,
      category: 'Open source',
      workMode: 'Remote',
      graduationYear: 2028,
      compensationFilter: 'paid',
    });

    expect(multiFiltered.length).toBe(1);
    expect(multiFiltered[0].opp.id).toBe('opp-gsoc-2027-prep');
  });

  // 8. Clearing one filter without clearing others
  it('8. clears a single filter chip without clearing remaining active filters', () => {
    const initialState = {
      ...DEFAULT_DISCOVERY_FILTERS,
      query: 'Python',
      category: 'Internships' as const,
      workMode: 'Remote' as const,
      graduationYear: 2027 as const,
    };

    const chips = getActiveFilterChips(initialState);
    expect(chips.length).toBe(3);

    const afterRemovingWorkMode = removeSingleDiscoveryFilter(initialState, 'workMode');
    expect(afterRemovingWorkMode.workMode).toBe('All');
    expect(afterRemovingWorkMode.query).toBe('Python');
    expect(afterRemovingWorkMode.category).toBe('Internships');
    expect(afterRemovingWorkMode.graduationYear).toBe(2027);
  });

  // 9. Clearing all filters without changing saved opportunities
  it('9. clears all filters cleanly while preserving saved opportunities and tracker state', () => {
    const dirtyFilters = {
      ...DEFAULT_DISCOVERY_FILTERS,
      query: 'ISRO',
      category: 'Research' as const,
      deadlineWindow: 'within_7d' as const,
      minStipendInr: 25000,
    };

    const resetFilters = clearAllDiscoveryFilters(dirtyFilters);
    expect(resetFilters).toEqual(DEFAULT_DISCOVERY_FILTERS);

    const evaluated = evaluateDiscoveryCatalog({
      opportunities: INITIAL_OPPORTUNITIES,
      profile: baseProfile,
      applications: baseSavedApps,
      query: '',
      referenceDate: '2026-11-01',
    });
    const gsocItem = evaluated.find((e) => e.opp.id === 'opp-gsoc-2027-prep');
    expect(gsocItem?.savedRecord?.stage).toBe('Saved');
  });

  // 10. Deadline-soonest sorting
  it('10. sorts fixed upcoming deadlines in ascending order of days remaining', () => {
    const evaluated = evaluateDiscoveryCatalog({
      opportunities: INITIAL_OPPORTUNITIES,
      profile: baseProfile,
      applications: [],
      query: '',
      referenceDate: '2026-11-01',
    });
    const filtered = applyDiscoveryFilters(evaluated, DEFAULT_DISCOVERY_FILTERS);
    const sorted = sortDiscoveryItems(filtered, 'deadline_soonest');

    const upcomingFixed = sorted.filter(
      (i) => !i.isUnknownDeadline && !i.isRollingDeadline && !i.deadlineMetrics.isExpired
    );
    expect(upcomingFixed.length).toBeGreaterThan(2);
    for (let i = 1; i < upcomingFixed.length; i++) {
      const prevDays = upcomingFixed[i - 1].deadlineMetrics.daysRemaining!;
      const currDays = upcomingFixed[i].deadlineMetrics.daysRemaining!;
      expect(currDays).toBeGreaterThanOrEqual(prevDays);
    }
  });

  // 11. Unknown-deadline handling
  it('11. identifies unknown deadlines and places them after active upcoming deadlines in deadline sort', () => {
    const unknownDeadlineOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'opp-unknown-deadline',
      title: 'Unannounced Deadline Fellowship',
      deadline: 'Unknown (Needs Review)',
      deadlineType: 'Historically estimated',
    };

    expect(isOpportunityUnknownDeadline(unknownDeadlineOpp)).toBe(true);

    const evaluated = evaluateDiscoveryCatalog({
      opportunities: [unknownDeadlineOpp, INITIAL_OPPORTUNITIES[0]],
      profile: baseProfile,
      applications: [],
      query: '',
      referenceDate: '2026-11-01',
    });
    const sorted = sortDiscoveryItems(evaluated, 'deadline_soonest');
    expect(sorted[0].opp.id).toBe(INITIAL_OPPORTUNITIES[0].id);
    expect(sorted[sorted.length - 1].opp.id).toBe('opp-unknown-deadline');
  });

  // 12. Closed and expired opportunity handling
  it('12. excludes closed/expired opportunities by default and sorts them to the bottom when included', () => {
    const closedOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'opp-closed-2025',
      title: 'Expired 2025 Winter Internship',
      deadline: '2025-01-10',
      deadlineType: 'Closed',
      status: 'published',
    };

    const evaluated = evaluateDiscoveryCatalog({
      opportunities: [closedOpp, ...INITIAL_OPPORTUNITIES],
      profile: baseProfile,
      applications: [],
      query: '',
      referenceDate: '2026-11-01',
    });

    const defaultFeed = applyDiscoveryFilters(evaluated, DEFAULT_DISCOVERY_FILTERS);
    expect(defaultFeed.some((i) => i.opp.id === 'opp-closed-2025')).toBe(false);

    const withExpiredFeed = applyDiscoveryFilters(evaluated, {
      ...DEFAULT_DISCOVERY_FILTERS,
      includeExpired: true,
    });
    expect(withExpiredFeed.some((i) => i.opp.id === 'opp-closed-2025')).toBe(true);

    const sorted = sortDiscoveryItems(withExpiredFeed, 'deadline_soonest');
    expect(sorted[sorted.length - 1].opp.id).toBe('opp-closed-2025');
  });

  // 13. Compensation sorting with missing values
  it('13. sorts highest stipend first and never treats missing/unknown compensation as 0 ahead of known values', () => {
    const unknownCompOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'opp-unknown-comp',
      title: 'Unlisted Stipend Program',
      compensation: 'Unknown (Needs Review)',
      compensationType: 'Stipend',
    };

    expect(extractNumericalStipendInr(unknownCompOpp)).toBeNull();

    const evaluated = evaluateDiscoveryCatalog({
      opportunities: [unknownCompOpp, ...INITIAL_OPPORTUNITIES],
      profile: baseProfile,
      applications: [],
      query: '',
      referenceDate: '2026-11-01',
    });
    const sorted = sortDiscoveryItems(evaluated, 'stipend_high_to_low');

    expect(sorted[0].parsedMonthlyStipendInr).not.toBeNull();
    expect(sorted[0].parsedMonthlyStipendInr!).toBeGreaterThanOrEqual(65000);
    expect(sorted[sorted.length - 1].opp.id).toBe('opp-unknown-comp');
  });

  // 14. Eligibility filtering for eligible, unknown, and ineligible states
  it('14. filters accurately across likely_eligible, needs_checking, and not_eligible states', () => {
    const evaluated = evaluateDiscoveryCatalog({
      opportunities: INITIAL_OPPORTUNITIES,
      profile: baseProfile,
      applications: [],
      query: '',
      referenceDate: '2026-11-01',
    });

    const likelyEligible = applyDiscoveryFilters(evaluated, {
      ...DEFAULT_DISCOVERY_FILTERS,
      eligibilityFilter: 'likely_eligible',
    });
    expect(likelyEligible.every((i) => i.eligibility.status === 'Eligible')).toBe(true);

    const needsChecking = applyDiscoveryFilters(evaluated, {
      ...DEFAULT_DISCOVERY_FILTERS,
      eligibilityFilter: 'needs_checking',
    });
    expect(
      needsChecking.every(
        (i) => i.eligibility.status === 'Potential match / Needs confirmation'
      )
    ).toBe(true);

    const notEligible = applyDiscoveryFilters(evaluated, {
      ...DEFAULT_DISCOVERY_FILTERS,
      eligibilityFilter: 'not_eligible',
    });
    expect(notEligible.every((i) => i.eligibility.status === 'Not eligible')).toBe(true);

    const allItems = applyDiscoveryFilters(evaluated, DEFAULT_DISCOVERY_FILTERS);
    expect(likelyEligible.length + needsChecking.length + notEligible.length).toBe(
      allItems.length
    );
  });

  // 15. Stale verification warnings
  it('15. flags records with staleVerificationWarning and supports filtering for them', () => {
    const staleOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'opp-stale-check',
      title: 'Stale Verification Listing',
      lastVerifiedAt: '18 days ago',
      staleVerificationWarning: 'Not re-checked in 18 days — verify on official portal.',
    };

    const evaluated = evaluateDiscoveryCatalog({
      opportunities: [staleOpp, INITIAL_OPPORTUNITIES[0]],
      profile: baseProfile,
      applications: [],
      query: '',
      referenceDate: '2026-11-01',
    });
    const staleEvaluated = evaluated.find((i) => i.opp.id === 'opp-stale-check')!;
    expect(staleEvaluated.isStaleWarning).toBe(true);

    const staleOnly = applyDiscoveryFilters(evaluated, {
      ...DEFAULT_DISCOVERY_FILTERS,
      sourceVerificationFilter: 'stale_warning',
    });
    expect(staleOnly.length).toBe(1);
    expect(staleOnly[0].opp.id).toBe('opp-stale-check');
  });

  // 16. Category-specific results
  it('16. provides configuration for all 13 categories and 5 pillars and filters category-specific results', () => {
    expect(CATEGORY_PILLARS.length).toBe(5);
    expect(Object.keys(CATEGORY_DISCOVERY_CONFIGS).length).toBe(13);
    expect(QUICK_DISCOVERY_SHORTCUTS.length).toBe(8);

    const evaluated = evaluateDiscoveryCatalog({
      opportunities: INITIAL_OPPORTUNITIES,
      profile: baseProfile,
      applications: [],
      query: '',
      referenceDate: '2026-11-01',
    });
    const scholarships = applyDiscoveryFilters(evaluated, {
      ...DEFAULT_DISCOVERY_FILTERS,
      category: 'Scholarships',
    });
    expect(scholarships.length).toBeGreaterThan(0);
    expect(scholarships.every((s) => s.opp.category === 'Scholarships')).toBe(true);
  });

  // 17. Empty-result recovery
  it('17. returns 0 items for impossible filter combinations and recovers when filters are relaxed', () => {
    const evaluated = evaluateDiscoveryCatalog({
      opportunities: INITIAL_OPPORTUNITIES,
      profile: baseProfile,
      applications: [],
      query: 'NonExistentQuantumMarsProgram999',
      referenceDate: '2026-11-01',
    });
    const impossibleState = {
      ...DEFAULT_DISCOVERY_FILTERS,
      query: 'NonExistentQuantumMarsProgram999',
      category: 'Apprenticeships' as const,
      minStipendInr: 90000,
    };

    const emptyResults = applyDiscoveryFilters(evaluated, impossibleState);
    expect(emptyResults.length).toBe(0);

    const recoveredState = clearAllDiscoveryFilters(impossibleState);
    const reEvaluated = evaluateDiscoveryCatalog({
      opportunities: INITIAL_OPPORTUNITIES,
      profile: baseProfile,
      applications: [],
      query: recoveredState.query,
      referenceDate: '2026-11-01',
    });
    const recoveredResults = applyDiscoveryFilters(reEvaluated, recoveredState);
    expect(recoveredResults.length).toBeGreaterThan(0);
  });

  // 18. Stable ordering for identical scores
  it('18. guarantees deterministic tie-breaking by opportunity ID when scores and deadlines are identical', () => {
    const cloneA: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'opp-alpha-tie',
      title: 'Identical Tie Test Program',
    };
    const cloneB: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'opp-zeta-tie',
      title: 'Identical Tie Test Program',
    };

    const evalForward = evaluateDiscoveryCatalog({
      opportunities: [cloneA, cloneB],
      profile: baseProfile,
      applications: [],
      query: '',
      referenceDate: '2026-11-01',
    });
    const evalReverse = evaluateDiscoveryCatalog({
      opportunities: [cloneB, cloneA],
      profile: baseProfile,
      applications: [],
      query: '',
      referenceDate: '2026-11-01',
    });

    const sortedForward = sortDiscoveryItems(evalForward, 'relevance');
    const sortedReverse = sortDiscoveryItems(evalReverse, 'relevance');

    expect(sortedForward.map((i) => i.opp.id)).toEqual(['opp-alpha-tie', 'opp-zeta-tie']);
    expect(sortedReverse.map((i) => i.opp.id)).toEqual(['opp-alpha-tie', 'opp-zeta-tie']);
  });

  // 19. URL-state serialization and restoration (excluding sensitive Passport PII)
  it('19. serializes and restores search, filter, and sort state via URL params while ignoring invalid params and excluding PII', () => {
    const stateToSerialize = {
      ...DEFAULT_DISCOVERY_FILTERS,
      query: 'Razorpay',
      category: 'Internships' as const,
      graduationYear: 2027 as const,
      workMode: 'Hybrid' as const,
      deadlineWindow: 'within_7d' as const,
      minStipendInr: 30000,
    };

    const queryString = serializeDiscoveryStateToSearchParams(
      stateToSerialize,
      'deadline_soonest',
      'opp-razorpay-winter-2027'
    );

    expect(queryString).toContain('q=Razorpay');
    expect(queryString).toContain('category=Internships');
    expect(queryString).toContain('batch=2027');
    expect(queryString).toContain('sort=deadline_soonest');
    expect(queryString).not.toContain('degree');
    expect(queryString).not.toContain('experienceMonths');

    // Inject invalid parameter values to verify graceful fallback
    const params = new URLSearchParams(queryString);
    params.set('deadline', 'invalid_window');
    params.set('batch', '1985');

    const restored = parseDiscoveryStateFromSearchParams(params);
    expect(restored.filters.query).toBe('Razorpay');
    expect(restored.filters.category).toBe('Internships');
    expect(restored.filters.workMode).toBe('Hybrid');
    expect(restored.filters.minStipendInr).toBe(30000);
    expect(restored.filters.deadlineWindow).toBe('All'); // invalid ignored
    expect(restored.filters.graduationYear).toBe('All'); // invalid year ignored
    expect(restored.sortBy).toBe('deadline_soonest');
    expect(restored.inspectedOppId).toBe('opp-razorpay-winter-2027');
  });

  // 20. Preservation of search state when opening and closing opportunity details
  it('20. preserves search query, filters, and sort order when opening and closing an opportunity detail drawer', () => {
    const activeFilters = {
      ...DEFAULT_DISCOVERY_FILTERS,
      query: 'Google',
      category: 'Open source' as const,
    };

    const openedQuery = serializeDiscoveryStateToSearchParams(
      activeFilters,
      'relevance',
      'opp-gsoc-2027-prep'
    );
    const openedRestored = parseDiscoveryStateFromSearchParams(openedQuery);
    expect(openedRestored.inspectedOppId).toBe('opp-gsoc-2027-prep');
    expect(openedRestored.filters.query).toBe('Google');
    expect(openedRestored.filters.category).toBe('Open source');

    const closedQuery = serializeDiscoveryStateToSearchParams(
      openedRestored.filters,
      openedRestored.sortBy,
      null
    );
    const closedRestored = parseDiscoveryStateFromSearchParams(closedQuery);
    expect(closedRestored.inspectedOppId).toBeNull();
    expect(closedRestored.filters.query).toBe('Google');
    expect(closedRestored.filters.category).toBe('Open source');
  });

  // 21. Exclusion of synthetic demo data from the normal public feed
  it('21. excludes synthetic demo data (isDemoData: true) and unpublished records from the normal public feed', () => {
    const demoOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'opp-demo-synthetic-fixture',
      title: 'DEMO ONLY Synthetic Opportunity',
      isDemoData: true,
      status: 'published',
    };
    const draftOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'opp-draft-pending',
      title: 'Unpublished Draft Opportunity',
      status: 'pending_review',
    };

    const evaluated = evaluateDiscoveryCatalog({
      opportunities: [demoOpp, draftOpp, ...INITIAL_OPPORTUNITIES],
      profile: baseProfile,
      applications: [],
      query: '',
      referenceDate: '2026-11-01',
    });
    const normalPublicFeed = applyDiscoveryFilters(evaluated, DEFAULT_DISCOVERY_FILTERS);

    expect(normalPublicFeed.some((i) => i.opp.id === 'opp-demo-synthetic-fixture')).toBe(false);
    expect(normalPublicFeed.some((i) => i.opp.id === 'opp-draft-pending')).toBe(false);
  });

  // 22. Correct result counts after applying filters & generating suggestions
  it('22. computes exact result counts after applying filters and generates matching search suggestions', () => {
    const evaluated = evaluateDiscoveryCatalog({
      opportunities: INITIAL_OPPORTUNITIES,
      profile: baseProfile,
      applications: [],
      query: '',
      referenceDate: '2026-11-01',
    });
    const allPublished = applyDiscoveryFilters(evaluated, DEFAULT_DISCOVERY_FILTERS);
    expect(allPublished.length).toBe(INITIAL_OPPORTUNITIES.length);

    const remoteOnly = applyDiscoveryFilters(evaluated, {
      ...DEFAULT_DISCOVERY_FILTERS,
      workMode: 'Remote',
    });
    const expectedRemoteCount = INITIAL_OPPORTUNITIES.filter(
      (o) => o.workMode === 'Remote'
    ).length;
    expect(remoteOnly.length).toBe(expectedRemoteCount);

    const suggestions = generateSearchSuggestions(INITIAL_OPPORTUNITIES, 'Google');
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions.some((s) => s.label.includes('Google'))).toBe(true);
  });

  // 23. Search suggestions across real exams, degrees, acronyms, programs, companies, and skills
  it('23. generates deterministic suggestions for real exams, degrees, acronyms, programs, organizations, and skills while excluding demo/unpublished items', () => {
    const unpublishedExamOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'unpub-exam-only',
      title: 'Unpublished Secret Exam Fellowship',
      requiredExam: 'SECRET_UNPUB_EXAM_2027',
      status: 'pending_review',
      isDemoData: false,
    };
    const pool = [...INITIAL_OPPORTUNITIES, unpublishedExamOpp];

    // Unpublished exam should never leak
    expect(
      generateSearchSuggestions(pool, 'SECRET_UNPUB_EXAM').length
    ).toBe(0);

    // Acronym / program expansion
    const gsocSuggestions = generateSearchSuggestions(pool, 'gsoc');
    expect(
      gsocSuggestions.some(
        (s) => s.type === 'acronym' || s.label.toLowerCase().includes('gsoc')
      )
    ).toBe(true);

    // Exam suggestion (TCS NQT / NQT)
    const nqtSuggestions = generateSearchSuggestions(pool, 'nqt');
    expect(
      nqtSuggestions.some(
        (s) =>
          (s.type === 'exam' || s.type === 'acronym' || s.type === 'opportunity') &&
          s.label.toLowerCase().includes('nqt')
      )
    ).toBe(true);

    // Dotless degree normalization (btech -> B.Tech / B.E.)
    const btechSuggestions = generateSearchSuggestions(pool, 'btech');
    expect(
      btechSuggestions.some(
        (s) => s.type === 'degree' && s.label.includes('B.Tech')
      )
    ).toBe(true);

    // Organization & skill suggestions
    expect(
      generateSearchSuggestions(pool, 'Python').some(
        (s) => s.type === 'skill' && s.label.toLowerCase() === 'python'
      )
    ).toBe(true);
    expect(
      generateSearchSuggestions(pool, 'Razorpay').some(
        (s) => s.type === 'organization' && s.label.includes('Razorpay')
      )
    ).toBe(true);
  });

  // 24. Deterministic alias matching in scoreOpportunitySearch
  it('24. matches compact/alias queries deterministically in opportunity search scoring', () => {
    const gsocOpp = INITIAL_OPPORTUNITIES.find((o) =>
      o.title.toLowerCase().includes('summer of code')
    );
    expect(gsocOpp).toBeDefined();
    if (gsocOpp) {
      const gsocMatch = scoreOpportunitySearch({
        opp: gsocOpp,
        query: 'gsoc',
        eligibility: evaluateEligibility(gsocOpp, baseProfile),
        deadlineMetrics: getDeadlineMetrics(gsocOpp.deadline, '2026-11-01'),
        profile: baseProfile,
      });
      expect(gsocMatch.matched).toBe(true);
      expect(gsocMatch.score).toBeGreaterThan(0);
    }

    const btechOpp = INITIAL_OPPORTUNITIES.find((o) =>
      o.eligibleDegrees.some((d) => d.includes('B.Tech'))
    );
    expect(btechOpp).toBeDefined();
    if (btechOpp) {
      const btechMatch = scoreOpportunitySearch({
        opp: btechOpp,
        query: 'btech',
        eligibility: evaluateEligibility(btechOpp, baseProfile),
        deadlineMetrics: getDeadlineMetrics(btechOpp.deadline, '2026-11-01'),
        profile: baseProfile,
      });
      expect(btechMatch.matched).toBe(true);
      expect(btechMatch.matchedFields).toContain('eligibility');
    }
  });
});
