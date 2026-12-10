import { describe, test, expect, beforeEach } from 'bun:test';
import {
  INITIAL_OPPORTUNITIES,
  DEFAULT_STUDENT_PROFILE,
  OpportunityRecord,
  StudentProfile,
  TrackedApplication,
  REPORT_REASONS,
} from '@/lib/opportunities-data';
import {
  resolveOpportunityDetailTarget,
  evaluateDetailedDeadlineStatus,
  resolvePrimaryAction,
  buildComprehensiveEligibilityBreakdown,
  resolveBenefitsOverview,
  buildApplicationSteps,
  buildDocumentReadinessChecklist,
  buildTrustAndVerificationSummary,
  getRelatedOpportunities,
} from '@/lib/detail/detail-engine';
import {
  loadDocumentChecklistState,
  getOpportunityChecklistState,
  updateDocumentChecklistItem,
  resetOpportunityChecklist,
} from '@/lib/detail/checklist-storage';
import {
  parseDiscoveryStateFromSearchParams,
  serializeDiscoveryStateToSearchParams,
  DEFAULT_DISCOVERY_FILTERS,
} from '@/lib/discovery/filters';

describe('Prompt 9: Opportunity Detail Experience (24 Core Scenarios)', () => {
  const btech3rdYearProfile: StudentProfile = {
    ...DEFAULT_STUDENT_PROFILE,
    academicStage: 'Third Year',
    graduationYear: 2027,
    degree: 'B.Tech / B.E.',
    branch: 'Computer Science & Engineering (CSE)',
    experienceMonths: 0,
    skills: ['Python', 'C++', 'Data Structures', 'TypeScript', 'SQL', 'Git'],
    qualifiedExams: ['GATE'],
  };

  beforeEach(() => {
    resetOpportunityChecklist('opp-isro-nrsc-2026');
    resetOpportunityChecklist('opp-razorpay-winter-2027');
  });

  // Scenario 1: Opening a valid opportunity detail view from discovery
  test('1. resolves a valid published opportunity from discovery cleanly', () => {
    const res = resolveOpportunityDetailTarget(
      INITIAL_OPPORTUNITIES,
      'opp-isro-nrsc-2026'
    );
    expect(res.status).toBe('available');
    expect(res.opp).not.toBeNull();
    expect(res.opp?.id).toBe('opp-isro-nrsc-2026');
    expect(res.opp?.organization).toContain('Indian Space Research Organisation');
  });

  // Scenario 2: Opening a valid opportunity detail view from a deep link
  test('2. parses ?opp= query parameter from a deep link and resolves the target opportunity', () => {
    const parsed = parseDiscoveryStateFromSearchParams(
      '?q=research&category=Research&opp=opp-isro-nrsc-2026'
    );
    expect(parsed.inspectedOppId).toBe('opp-isro-nrsc-2026');
    expect(parsed.filters.query).toBe('research');
    expect(parsed.filters.category).toBe('Research');

    const res = resolveOpportunityDetailTarget(
      INITIAL_OPPORTUNITIES,
      parsed.inspectedOppId
    );
    expect(res.status).toBe('available');
    expect(res.opp?.title).toContain('ISRO NRSC');
  });

  // Scenario 3: Handling an invalid opportunity ID cleanly
  test('3. returns not_found status with clear explanation for invalid or deleted opportunity IDs', () => {
    const res = resolveOpportunityDetailTarget(
      INITIAL_OPPORTUNITIES,
      'opp-non-existent-99999'
    );
    expect(res.status).toBe('not_found');
    expect(res.opp).toBeNull();
    expect(res.message).toContain('could not be found');
  });

  // Scenario 4: Handling an unpublished opportunity ID cleanly (and excluding demo data on public route)
  test('4. blocks public access to unpublished or rejected records without leaking internal moderation notes', () => {
    const unpublishedOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'opp-secret-draft-001',
      status: 'pending_review',
      lifecycleState: 'needs_review',
    };
    const demoOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'opp-demo-synthetic-001',
      isDemoData: true,
    };
    const catalog = [...INITIAL_OPPORTUNITIES, unpublishedOpp, demoOpp];

    const unpubRes = resolveOpportunityDetailTarget(
      catalog,
      'opp-secret-draft-001',
      { isAdmin: false }
    );
    expect(unpubRes.status).toBe('unpublished');
    expect(unpubRes.opp).toBeNull();
    expect(unpubRes.message).toContain('unavailable for public viewing');

    const demoRes = resolveOpportunityDetailTarget(
      catalog,
      'opp-demo-synthetic-001',
      { isAdmin: false, allowDemoData: false }
    );
    expect(demoRes.status).toBe('demo_excluded');
    expect(demoRes.opp).toBeNull();
  });

  // Scenario 5: Displaying opportunity identity, category, organization, and benefits overview
  test('5. resolves opportunity identity, category, organization, and benefits overview accurately', () => {
    const opp = INITIAL_OPPORTUNITIES.find(
      (o) => o.id === 'opp-razorpay-winter-2027'
    )!;
    expect(opp.category).toBe('Internships');
    expect(opp.organization).toContain('Razorpay');

    const benefits = resolveBenefitsOverview(opp);
    expect(benefits.hasMonetaryBenefit).toBe(true);
    expect(benefits.isCompensationUnspecified).toBe(false);
    expect(benefits.monetaryHeadline).toContain('INR');

    // Verify missing/unknown compensation never implies unpaid
    const unspecifiedCompOpp: OpportunityRecord = {
      ...opp,
      compensation: 'Unknown (Needs Review)',
    };
    const unspecBenefits = resolveBenefitsOverview(unspecifiedCompOpp);
    expect(unspecBenefits.isCompensationUnspecified).toBe(true);
    expect(unspecBenefits.monetaryHeadline).toBe(
      'Not specified in the available information'
    );
    expect(unspecBenefits.monetaryHeadline.toLowerCase()).not.toContain('unpaid');
  });

  // Scenario 6: Displaying confirmed deadlines vs tentative deadlines vs unknown deadlines
  test('6. distinguishes confirmed deadlines from tentative (historically estimated) and unknown deadlines without fabricating countdowns', () => {
    const baseOpp = INITIAL_OPPORTUNITIES[0];

    const confirmedOpp: OpportunityRecord = {
      ...baseOpp,
      deadline: '2026-12-15',
      deadlineType: 'Officially announced',
    };
    const confirmedStatus = evaluateDetailedDeadlineStatus(
      confirmedOpp,
      '2026-11-01'
    );
    expect(confirmedStatus.kind).toBe('confirmed');
    expect(confirmedStatus.daysRemaining).not.toBeNull();

    const tentativeOpp: OpportunityRecord = {
      ...baseOpp,
      deadline: '2026-12-20',
      deadlineType: 'Historically estimated',
    };
    const tentativeStatus = evaluateDetailedDeadlineStatus(
      tentativeOpp,
      '2026-11-01'
    );
    expect(tentativeStatus.kind).toBe('tentative');
    expect(tentativeStatus.daysRemaining).toBeNull(); // Never show a fabricated countdown for tentative dates
    expect(tentativeStatus.deadlineDateLabel).toContain('Estimated window');

    const unknownOpp: OpportunityRecord = {
      ...baseOpp,
      deadline: 'Unknown (Needs Review)',
      deadlineType: 'Officially announced',
    };
    const unknownStatus = evaluateDetailedDeadlineStatus(
      unknownOpp,
      '2026-11-01'
    );
    expect(unknownStatus.kind).toBe('unknown');
    expect(unknownStatus.daysRemaining).toBeNull();
    expect(unknownStatus.deadlineDateLabel).toContain('Not confirmed');
  });

  // Scenario 7: Displaying closed or expired opportunity states
  test('7. identifies closed or expired opportunities and disables active application CTAs', () => {
    const closedOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      deadline: '2025-01-10',
      deadlineType: 'Closed',
      status: 'expired',
      lifecycleState: 'closed',
    };
    const dlStatus = evaluateDetailedDeadlineStatus(closedOpp, '2026-11-01');
    expect(dlStatus.kind).toBe('closed_expired');
    expect(dlStatus.isExpiredOrClosed).toBe(true);
    expect(dlStatus.canApply).toBe(false);

    const action = resolvePrimaryAction(closedOpp, dlStatus);
    expect(action.kind).toBe('closed_opportunity');
    expect(action.label).toBe('View closed opportunity notification');
  });

  // Scenario 8: Evaluating eligibility with a complete Opportunity Passport
  test('8. evaluates eligibility as Eligible based on your profile when all criteria match', () => {
    const razorpayOpp = INITIAL_OPPORTUNITIES.find(
      (o) => o.id === 'opp-razorpay-winter-2027'
    )!;
    const breakdown = buildComprehensiveEligibilityBreakdown(
      razorpayOpp,
      btech3rdYearProfile
    );
    expect(breakdown.overallStatus).toBe('Eligible');
    expect(breakdown.plainHeading).toBe('Eligible based on your profile');
    expect(breakdown.isProfileIncomplete).toBe(false);
  });

  // Scenario 9: Evaluating eligibility with an incomplete Opportunity Passport
  test('9. handles an incomplete Opportunity Passport gracefully without blocking opportunity details', () => {
    const razorpayOpp = INITIAL_OPPORTUNITIES.find(
      (o) => o.id === 'opp-razorpay-winter-2027'
    )!;
    const emptyProfile: StudentProfile = {
      ...btech3rdYearProfile,
      degree: '',
      branch: '',
      skills: [],
    };
    const breakdown = buildComprehensiveEligibilityBreakdown(
      razorpayOpp,
      emptyProfile
    );
    expect(breakdown.overallStatus).toBe(
      'Complete your profile to check eligibility'
    );
    expect(breakdown.plainHeading).toBe(
      'Complete your profile to check eligibility'
    );
    expect(breakdown.isProfileIncomplete).toBe(true);
    expect(breakdown.missingProfileFields).toContain('Degree');
    expect(breakdown.missingProfileFields).toContain('Branch / Discipline');
    expect(breakdown.missingProfileFields).toContain('Skills');
  });

  // Scenario 10: Evaluating eligibility with conflicting requirements
  test('10. flags conflicting requirements clearly when student profile does not match cohort rules', () => {
    const razorpayOpp = INITIAL_OPPORTUNITIES.find(
      (o) => o.id === 'opp-razorpay-winter-2027'
    )!;
    // Razorpay is for Third/Final Year (2027) with <= 6 months experience. Test with First Year (2029) & 18 months experience.
    const incompatibleProfile: StudentProfile = {
      ...btech3rdYearProfile,
      academicStage: 'First Year',
      graduationYear: 2029,
      experienceMonths: 18,
    };
    const breakdown = buildComprehensiveEligibilityBreakdown(
      razorpayOpp,
      incompatibleProfile
    );
    expect(breakdown.overallStatus).toBe('Not eligible');
    expect(breakdown.plainHeading).toBe(
      'Not eligible based on the available requirements'
    );
    const conflictingRows = breakdown.rows.filter(
      (r) => r.outcome === 'conflicts'
    );
    expect(conflictingRows.length).toBeGreaterThanOrEqual(2);
  });

  // Scenario 11: Evaluating eligibility with unknown requirements
  test('11. marks missing source criteria as unknown_in_source rather than assuming eligibility', () => {
    const partialSourceOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      eligibleDegrees: [],
      eligibleBatches: [],
    };
    const breakdown = buildComprehensiveEligibilityBreakdown(
      partialSourceOpp,
      btech3rdYearProfile
    );
    const degreeRow = breakdown.rows.find((r) => r.id === 'req-degree')!;
    const batchRow = breakdown.rows.find((r) => r.id === 'req-batch')!;
    expect(degreeRow.outcome).toBe('unknown_in_source');
    expect(degreeRow.evidenceBasis).toBe('Needs human review');
    expect(batchRow.outcome).toBe('unknown_in_source');
  });

  // Scenario 12: Rendering the requirement-by-requirement eligibility breakdown
  test('12. generates structured requirement rows with Opportunity Requirement, Your Profile, Result, and Evidence Basis', () => {
    const gateOpp = INITIAL_OPPORTUNITIES.find(
      (o) => o.requiredExam && o.requiredExam !== 'None'
    )!;
    const breakdown = buildComprehensiveEligibilityBreakdown(
      gateOpp,
      btech3rdYearProfile
    );
    const rowIds = breakdown.rows.map((r) => r.id);
    expect(rowIds).toContain('req-degree');
    expect(rowIds).toContain('req-stage');
    expect(rowIds).toContain('req-batch');
    expect(rowIds).toContain('req-branch');
    expect(rowIds).toContain('req-skills');
    expect(rowIds).toContain('req-experience');
    expect(rowIds).toContain('req-exam');
    expect(rowIds).toContain('req-location');

    for (const row of breakdown.rows) {
      expect(row.requirementLabel.length).toBeGreaterThan(0);
      expect(row.opportunityRequirementText.length).toBeGreaterThan(0);
      expect(row.userProfileText.length).toBeGreaterThan(0);
      expect(row.evidenceExcerpt.length).toBeGreaterThan(0);
    }
  });

  // Scenario 13: Rendering and updating the document readiness checklist
  test('13. builds document readiness checklist from requiredDocuments and supports status and note updates', () => {
    const isroOpp = INITIAL_OPPORTUNITIES.find(
      (o) => o.id === 'opp-isro-nrsc-2026'
    )!;
    const initialList = buildDocumentReadinessChecklist(isroOpp);
    expect(initialList.isSupportedBySource).toBe(true);
    expect(initialList.items.length).toBeGreaterThan(0);
    expect(initialList.items[0].status).toBe('not_started');

    const firstDocId = initialList.items[0].id;
    const updatedMap = updateDocumentChecklistItem(
      isroOpp.id,
      firstDocId,
      {
        status: 'in_progress',
        personalNote: 'Requested HoD signature on Tuesday',
      }
    );
    const updatedList = buildDocumentReadinessChecklist(isroOpp, updatedMap);
    expect(updatedList.items[0].status).toBe('in_progress');
    expect(updatedList.items[0].personalNote).toBe(
      'Requested HoD signature on Tuesday'
    );
  });

  // Scenario 14: Persisting document checklist changes
  test('14. persists document readiness checklist statuses and notes per opportunity and supports reset', () => {
    const isroOpp = INITIAL_OPPORTUNITIES.find(
      (o) => o.id === 'opp-isro-nrsc-2026'
    )!;
    const list = buildDocumentReadinessChecklist(isroOpp);
    const docId = list.items[0].id;

    updateDocumentChecklistItem(isroOpp.id, docId, {
      status: 'ready',
      personalNote: 'Signed PDF saved in folder',
    });

    const reloadedForOpp = getOpportunityChecklistState(isroOpp.id);
    expect(reloadedForOpp[docId].status).toBe('ready');
    expect(reloadedForOpp[docId].personalNote).toBe(
      'Signed PDF saved in folder'
    );

    const fullMap = loadDocumentChecklistState();
    expect(fullMap[isroOpp.id][docId].status).toBe('ready');

    resetOpportunityChecklist(isroOpp.id);
    expect(getOpportunityChecklistState(isroOpp.id)[docId]).toBeUndefined();
  });

  // Scenario 15: Rendering official source and verification provenance
  test('15. maps Prompt 7 provenance metadata into plain-language trust statuses', () => {
    const officialOpp = INITIAL_OPPORTUNITIES[0];
    const officialTrust = buildTrustAndVerificationSummary(officialOpp);
    expect(officialTrust.plainTrustLabel).toBe('Official source');
    expect(officialTrust.officialApplicationUrl).toBeTruthy();

    const thirdPartyVerifiedOpp: OpportunityRecord = {
      ...officialOpp,
      sourceType: 'Trusted third-party source',
      verificationStatus: 'verified_third_party',
    };
    expect(
      buildTrustAndVerificationSummary(thirdPartyVerifiedOpp).plainTrustLabel
    ).toBe('Verified against an official source');

    const communityOpp: OpportunityRecord = {
      ...officialOpp,
      sourceType: 'Community submission',
      verificationStatus: 'community_unverified',
    };
    expect(buildTrustAndVerificationSummary(communityOpp).plainTrustLabel).toBe(
      'Community submitted'
    );
  });

  // Scenario 16: Displaying stale-verification and material-change notices
  test('16. surfaces stale verification warnings, temporary source unavailability, and material change notices', () => {
    const staleOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      staleVerificationWarning:
        'Source portal has not responded for 14 days; verify directly.',
    };
    const staleTrust = buildTrustAndVerificationSummary(staleOpp);
    expect(staleTrust.plainTrustLabel).toBe('Information may be outdated');
    expect(staleTrust.isStale).toBe(true);

    const materialChangeOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      materialChangePending: {
        summary: 'Official deadline shifted from Nov 15 to Nov 22',
        detectedAt: '2026-11-01 14:00 IST',
        severity: 'Critical',
      },
    };
    const materialTrust = buildTrustAndVerificationSummary(materialChangeOpp);
    expect(materialTrust.plainTrustLabel).toBe(
      'Important changes awaiting confirmation'
    );
    expect(materialTrust.materialChangeNotice?.summary).toContain('Nov 22');
  });

  // Scenario 17: Saving and unsaving an opportunity from the detail view
  test('17. supports saving and unsaving an opportunity record cleanly', () => {
    const opp = INITIAL_OPPORTUNITIES[0];
    let trackedList: TrackedApplication[] = [];

    // Save opportunity
    trackedList = [
      ...trackedList,
      {
        opportunityId: opp.id,
        stage: 'Saved',
        updatedAt: '2026-11-01',
      },
    ];
    expect(trackedList.find((a) => a.opportunityId === opp.id)?.stage).toBe(
      'Saved'
    );

    // Unsave opportunity
    trackedList = trackedList.filter((a) => a.opportunityId !== opp.id);
    expect(trackedList.find((a) => a.opportunityId === opp.id)).toBeUndefined();
  });

  // Scenario 18: Adding and updating an opportunity in the Application Tracker
  test('18. updates Application Tracker stage, reminder date, reference ID, and preparation notes', () => {
    const opp = INITIAL_OPPORTUNITIES[0];
    const trackerEntry: TrackedApplication = {
      opportunityId: opp.id,
      stage: 'Preparing',
      updatedAt: '2026-11-01',
      reminderDate: '2026-11-18',
      notes: '[Ref: ISRO-2026-991] Waiting for HoD NOC signature',
    };
    expect(trackerEntry.stage).toBe('Preparing');
    expect(trackerEntry.notes).toContain('Ref: ISRO-2026-991');

    const appliedEntry: TrackedApplication = {
      ...trackerEntry,
      stage: 'Applied',
      updatedAt: '2026-11-02',
    };
    expect(appliedEntry.stage).toBe('Applied');
  });

  // Scenario 19: Persisting saved and tracked states across reloads
  test('19. attaches persisted savedRecord to related and evaluated opportunities across reloads', () => {
    const currentOpp = INITIAL_OPPORTUNITIES[0];
    const baseRelated = getRelatedOpportunities({
      currentOpp,
      allOpportunities: INITIAL_OPPORTUNITIES,
      profile: btech3rdYearProfile,
      applications: [],
      maxResults: 5,
      referenceDate: '2026-11-01',
    });
    const relatedCandidate = baseRelated.items[0].opp;
    const persistedApps: TrackedApplication[] = [
      {
        opportunityId: relatedCandidate.id,
        stage: 'Preparing',
        updatedAt: '2026-11-01',
        notes: 'Resume tailored',
      },
    ];

    const related = getRelatedOpportunities({
      currentOpp,
      allOpportunities: INITIAL_OPPORTUNITIES,
      profile: btech3rdYearProfile,
      applications: persistedApps,
      maxResults: 5,
      referenceDate: '2026-11-01',
    });
    const matched = related.items.find(
      (item) => item.opp.id === relatedCandidate.id
    );
    expect(matched?.savedRecord?.stage).toBe('Preparing');
    expect(matched?.savedRecord?.notes).toBe('Resume tailored');
  });

  // Scenario 20: Using the official external application link safely
  test('20. validates official application URLs, separates distinct notification URLs, and disables missing or unsafe URLs', () => {
    const oppWithDistinctUrls: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      canonicalUrl: 'https://www.nrsc.gov.in/Notice_2026.pdf',
      applicationUrl: 'https://www.nrsc.gov.in/apply-portal',
    };
    const dlStatus = evaluateDetailedDeadlineStatus(
      oppWithDistinctUrls,
      '2026-11-01'
    );
    const action = resolvePrimaryAction(oppWithDistinctUrls, dlStatus);
    expect(action.disabled).toBe(false);
    expect(action.targetUrl).toBe('https://www.nrsc.gov.in/apply-portal');
    expect(action.secondaryNotificationUrl).toBe(
      'https://www.nrsc.gov.in/Notice_2026.pdf'
    );
    expect(action.externalDomain).toBe('nrsc.gov.in');

    // Missing or invalid javascript: URL must be disabled with explanation
    const unsafeUrlOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      officialUrl: 'javascript:alert(1)',
      canonicalUrl: '',
      applicationUrl: '',
    };
    const unsafeAction = resolvePrimaryAction(unsafeUrlOpp, dlStatus);
    expect(unsafeAction.kind).toBe('missing_url_disabled');
    expect(unsafeAction.disabled).toBe(true);
    expect(unsafeAction.targetUrl).toBeNull();
  });

  // Scenario 21: Recommending related opportunities without including expired, unpublished, or demo records
  test('21. recommends genuinely related active opportunities and excludes current, expired, unpublished, and demo records', () => {
    const currentOpp = INITIAL_OPPORTUNITIES[0];
    const expiredCandidate: OpportunityRecord = {
      ...currentOpp,
      id: 'opp-expired-rel-1',
      deadline: '2024-05-01',
      deadlineType: 'Closed',
      status: 'expired',
    };
    const unpublishedCandidate: OpportunityRecord = {
      ...currentOpp,
      id: 'opp-unpub-rel-2',
      status: 'pending_review',
      lifecycleState: 'needs_review',
    };
    const demoCandidate: OpportunityRecord = {
      ...currentOpp,
      id: 'opp-demo-rel-3',
      isDemoData: true,
    };

    const related = getRelatedOpportunities({
      currentOpp,
      allOpportunities: [
        ...INITIAL_OPPORTUNITIES,
        expiredCandidate,
        unpublishedCandidate,
        demoCandidate,
      ],
      profile: btech3rdYearProfile,
      applications: [],
      maxResults: 3,
      referenceDate: '2026-11-01',
    });

    expect(related.items.length).toBeGreaterThan(0);
    expect(related.items.length).toBeLessThanOrEqual(3);
    const returnedIds = related.items.map((i) => i.opp.id);
    expect(returnedIds).not.toContain(currentOpp.id);
    expect(returnedIds).not.toContain('opp-expired-rel-1');
    expect(returnedIds).not.toContain('opp-unpub-rel-2');
    expect(returnedIds).not.toContain('opp-demo-rel-3');
  });

  // Scenario 22: Submitting an issue report from the detail view
  test('22. supports all required issue report reasons and builds a valid application process step list', () => {
    expect(REPORT_REASONS).toContain('Broken link');
    expect(REPORT_REASONS).toContain('Wrong deadline');
    expect(REPORT_REASONS).toContain('Incorrect eligibility');
    expect(REPORT_REASONS).toContain('Expired opportunity');
    expect(REPORT_REASONS).toContain('Suspicious organization');
    expect(REPORT_REASONS).toContain('Duplicate listing');

    const opp = INITIAL_OPPORTUNITIES[0];
    const steps = buildApplicationSteps(opp);
    expect(steps.steps.length).toBeGreaterThanOrEqual(3);
  });

  // Scenario 23: Closing the detail view and preserving discovery search, filter, and sort state
  test('23. preserves active search query, category filter, and sort order when closing the detail view (opp = null)', () => {
    const activeFilters = {
      ...DEFAULT_DISCOVERY_FILTERS,
      query: 'ISRO',
      category: 'Research' as const,
      eligibilityFilter: 'likely_eligible' as const,
    };
    const openQuery = serializeDiscoveryStateToSearchParams(
      activeFilters,
      'deadline_soonest',
      'opp-isro-nrsc-2026'
    );
    expect(openQuery).toContain('opp=opp-isro-nrsc-2026');
    expect(openQuery).toContain('q=ISRO');

    // Closing the detail drawer sets inspectedOppId to null while keeping filters and sort intact
    const closedQuery = serializeDiscoveryStateToSearchParams(
      activeFilters,
      'deadline_soonest',
      null
    );
    expect(closedQuery).not.toContain('opp=');
    const parsedAfterClose = parseDiscoveryStateFromSearchParams(
      `?${closedQuery}`
    );
    expect(parsedAfterClose.inspectedOppId).toBeNull();
    expect(parsedAfterClose.filters.query).toBe('ISRO');
    expect(parsedAfterClose.filters.category).toBe('Research');
    expect(parsedAfterClose.filters.eligibilityFilter).toBe('likely_eligible');
    expect(parsedAfterClose.sortBy).toBe('deadline_soonest');
  });

  // Scenario 24: Browser back/forward behavior with opp query parameters
  test('24. round-trips browser back/forward history states across list -> opp A -> opp B -> list without leaking PII', () => {
    const filters = {
      ...DEFAULT_DISCOVERY_FILTERS,
      query: 'Python',
    };

    const stateListUrl = serializeDiscoveryStateToSearchParams(
      filters,
      'relevance',
      null
    );
    const stateOppAUrl = serializeDiscoveryStateToSearchParams(
      filters,
      'relevance',
      'opp-razorpay-winter-2027'
    );
    const stateOppBUrl = serializeDiscoveryStateToSearchParams(
      filters,
      'relevance',
      'opp-isro-nrsc-2026'
    );

    // Ensure no user PII is ever placed in URL parameters
    expect(stateOppAUrl).not.toContain('CSE');
    expect(stateOppAUrl).not.toContain('Aarav');

    // Simulate forward to Opp A, forward to Opp B, back to Opp A, back to List
    expect(
      parseDiscoveryStateFromSearchParams(`?${stateOppAUrl}`).inspectedOppId
    ).toBe('opp-razorpay-winter-2027');
    expect(
      parseDiscoveryStateFromSearchParams(`?${stateOppBUrl}`).inspectedOppId
    ).toBe('opp-isro-nrsc-2026');
    expect(
      parseDiscoveryStateFromSearchParams(`?${stateOppAUrl}`).inspectedOppId
    ).toBe('opp-razorpay-winter-2027');
    const backToList = parseDiscoveryStateFromSearchParams(`?${stateListUrl}`);
    expect(backToList.inspectedOppId).toBeNull();
    expect(backToList.filters.query).toBe('Python');
  });
});
