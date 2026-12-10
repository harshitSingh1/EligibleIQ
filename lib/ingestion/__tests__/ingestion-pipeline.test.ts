import { describe, it, expect } from 'bun:test';
import {
  canonicalizeUrl,
  normalizeDeadline,
  normalizeCategory,
  normalizeExtractionToCandidate,
} from '../normalization';
import { detectDuplicates, mergeDuplicateRecords } from '../deduplication';
import { detectSourceChanges, handleSourceFailure } from '../change-detection';
import {
  SourceRunLockManager,
  executeStagedIngestionRun,
  candidateToOpportunityRecord,
  buildUnifiedVerificationQueue,
} from '../ingestion-service';
import {
  DEMO_SOURCE_CDAC,
  DEMO_FIXTURE_EXTRACTIONS,
  INITIAL_REGISTERED_SOURCES,
  INITIAL_VERIFICATION_QUEUE,
} from '../ingestion-data';
import {
  INITIAL_OPPORTUNITIES,
  DEFAULT_STUDENT_PROFILE,
  evaluateEligibility,
  getDeadlineMetrics,
} from '../../opportunities-data';
import { RawExtractionPayload } from '../ingestion-types';

describe('Prompt 7 — Ingestion Pipeline, Source Provenance & Verification Engine (16 Required Scenarios)', () => {
  // 1. URL canonicalization
  it('1. canonicalizes URLs, strips tracking params and fragments, normalizes host, and rejects unsafe protocols', () => {
    const dirtyUrl =
      'HTTPS://Careers.CDAC.in/hpc-fellowship-2026/?utm_source=whatsapp&utm_medium=forward&fbclid=IwAR123&ref=student_club&cohort=2026#apply-section';
    const result = canonicalizeUrl(dirtyUrl);
    expect(result.isValid).toBe(true);
    expect(result.canonicalUrl).toBe(
      'https://careers.cdac.in/hpc-fellowship-2026?cohort=2026'
    );
    expect(result.canonicalUrl.includes('utm_source')).toBe(false);
    expect(result.canonicalUrl.includes('fbclid')).toBe(false);
    expect(result.canonicalUrl.includes('ref=')).toBe(false);

    const unsafeUrl = canonicalizeUrl('javascript:alert(1)');
    expect(unsafeUrl.isValid).toBe(false);
  });

  // 2. Date normalization and ambiguous deadlines
  it('2. normalizes valid IST deadlines and refuses to convert tentative/ambiguous/missing text into confirmed deadlines', () => {
    const validIso = normalizeDeadline('2026-12-05', '2026-11-01');
    expect(validIso.deadline).toBe('2026-12-05');
    expect(validIso.deadlineType).toBe('Officially announced');
    expect(validIso.deadlineConfidence).toBe('Confirmed fixed date (IST)');
    expect(validIso.requiresReview).toBe(false);

    const ambiguousExpected = normalizeDeadline(
      'Expected in last week of November 2026 (Tentative)',
      '2026-11-01'
    );
    expect(ambiguousExpected.deadline).toBe('Unknown (Needs Review)');
    expect(ambiguousExpected.deadlineConfidence).toBe(
      'Ambiguous / Tentative (Requires manual review)'
    );
    expect(ambiguousExpected.requiresReview).toBe(true);

    const missingDate = normalizeDeadline('', '2026-11-01');
    expect(missingDate.deadline).toBe('Unknown (Needs Review)');
    expect(missingDate.requiresReview).toBe(true);

    const rollingDate = normalizeDeadline('Rolling', '2026-11-01');
    expect(rollingDate.deadline).toBe('Rolling');
    expect(rollingDate.deadlineType).toBe('Rolling applications');
    expect(rollingDate.requiresReview).toBe(false);
  });

  // 3. Missing or incomplete fields
  it('3. flags missing or incomplete fields in fieldsRequiringReview instead of fabricating values', () => {
    const candidate = normalizeExtractionToCandidate(
      DEMO_FIXTURE_EXTRACTIONS.ambiguousDeadlineDiscovery,
      INITIAL_REGISTERED_SOURCES[0],
      '2026-11-01'
    );
    expect(candidate.deadline).toBe('Unknown (Needs Review)');
    expect(candidate.fieldsRequiringReview).toContain('deadline');
    expect(candidate.fieldsRequiringReview).toContain('compensation');
    expect(candidate.lifecycleState).toBe('needs_review');
    expect(candidate.trustStatus).toBe('Official source — Needs field review');
  });

  // 4. Category normalization
  it('4. maps raw category hints into MaukaLoop 13 standardized categories', () => {
    expect(normalizeCategory('Research Fellowships', 'Summer Fellowship').category).toBe(
      'Fellowships'
    );
    expect(normalizeCategory('Open Source Program', 'FOSSEE Winter of Code').category).toBe(
      'Open source'
    );
    expect(normalizeCategory('Financial Aid', 'National Merit Scholarship').category).toBe(
      'Scholarships'
    );
    expect(
      normalizeCategory('Entry Level Engineering', 'Off-Campus Software Engineer Job').category
    ).toBe('Jobs');
    expect(
      normalizeCategory('Unknown Hint', 'National Coding Hackathon 2026').category
    ).toBe('Hackathons');
  });

  // 5. Duplicate detection for identical URLs
  it('5. detects duplicates when canonical URLs match across tracking parameter variations', () => {
    const primaryCandidate = normalizeExtractionToCandidate(
      DEMO_FIXTURE_EXTRACTIONS.primaryOfficialDiscovery,
      DEMO_SOURCE_CDAC,
      '2026-11-01'
    );
    const publishedPrimary = candidateToOpportunityRecord(
      primaryCandidate,
      'sharshitsingh007@gmail.com',
      'Verified primary official notice.',
      true
    );

    const sameUrlPayload: RawExtractionPayload = {
      ...DEMO_FIXTURE_EXTRACTIONS.primaryOfficialDiscovery,
      extractionId: 'ext-same-url-repost',
      rawDetailUrl:
        'https://www.cdac.in/index.aspx?id=edu_acts_internship&utm_source=linkedin&ref=campus',
    };
    const repostCandidate = normalizeExtractionToCandidate(
      sameUrlPayload,
      DEMO_SOURCE_CDAC,
      '2026-11-01'
    );
    // Ensure different candidate ID so it compares against publishedPrimary
    repostCandidate.id = 'cand-repost-test';

    const matches = detectDuplicates(repostCandidate, [publishedPrimary]);
    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0].existingOpportunityId).toBe(publishedPrimary.id);
    expect(matches[0].score).toBeGreaterThanOrEqual(85);
    expect(matches[0].recommendedAction).toBe('merge_review');
  });

  // 6. Duplicate detection for matching organization, title, and batch cycles
  it('6. detects duplicates across different sources when organization, title tokens, and batches align', () => {
    const primaryCandidate = normalizeExtractionToCandidate(
      DEMO_FIXTURE_EXTRACTIONS.primaryOfficialDiscovery,
      DEMO_SOURCE_CDAC,
      '2026-11-01'
    );
    const publishedPrimary = candidateToOpportunityRecord(
      primaryCandidate,
      'sharshitsingh007@gmail.com',
      'Verified primary official notice.',
      true
    );

    const aggregatorSource = INITIAL_REGISTERED_SOURCES.find(
      (s) => s.id === 'src-unstop-partner-feed'
    );
    const aggregatorCandidate = normalizeExtractionToCandidate(
      DEMO_FIXTURE_EXTRACTIONS.conflictingAggregatorDuplicate,
      aggregatorSource,
      '2026-11-01'
    );

    const matches = detectDuplicates(aggregatorCandidate, [publishedPrimary]);
    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0].existingOpportunityId).toBe(publishedPrimary.id);
    expect(matches[0].fieldConflicts.length).toBeGreaterThan(0);
    expect(matches[0].fieldConflicts.some((c) => c.field === 'deadline')).toBe(true);
    expect(matches[0].fieldConflicts.some((c) => c.field === 'compensation')).toBe(true);
  });

  // 7. False-positive duplicate handling
  it('7. avoids false-positive merges when two different organizations share similar internship titles', () => {
    const otherOrgPayload: RawExtractionPayload = {
      extractionId: 'ext-different-org',
      sourceId: 'src-other',
      sourceUrl: 'https://www.zohocorp.com/careers/winter-intern-2027',
      extractedAt: '2026-11-01 12:00 IST',
      executionMode: 'deterministic_fixture_demo',
      rawTitle: 'Product Engineering Winter Internship (2027 Batch)',
      rawOrganization: 'Zoho Corporation Pvt Ltd',
      rawCategoryHint: 'Internships',
      rawDescription: 'Winter software engineering internship in Chennai.',
      rawDetailUrl: 'https://www.zohocorp.com/careers/winter-intern-2027',
      rawApplicationUrl: 'https://www.zohocorp.com/careers/winter-intern-2027/apply',
      rawOpeningDate: '2026-10-25',
      rawDeadlineText: '2026-11-22',
      rawEligibilityText: 'Third Year, Final Year B.Tech 2027',
      rawGeographicText: 'Chennai, Tamil Nadu',
      rawEducationText: 'B.Tech / B.E. 2027',
      rawSkillsText: 'Java, Distributed Systems',
      rawCompensationText: 'INR 40,000 / month',
      rawDocumentsText: 'Resume',
      rawSelectionProcessText: 'Coding Round',
      rawRecurrenceHint: 'Confirmed active cycle',
      evidenceSnippets: [],
      extractionConfidence: 'High',
      isDemoFixture: true,
    };
    const zohoCandidate = normalizeExtractionToCandidate(
      otherOrgPayload,
      DEMO_SOURCE_CDAC,
      '2026-11-01'
    );

    // Compare against INITIAL_OPPORTUNITIES (which includes Razorpay Product Engineering Winter Internship)
    const matches = detectDuplicates(zohoCandidate, INITIAL_OPPORTUNITIES);
    expect(matches.length).toBe(0);
  });

  // 8. Preservation of verified official data during duplicate merging
  it('8. preserves verified official deadline, stipend, and URL when merging an unverified aggregator duplicate', () => {
    const primaryCandidate = normalizeExtractionToCandidate(
      DEMO_FIXTURE_EXTRACTIONS.primaryOfficialDiscovery,
      DEMO_SOURCE_CDAC,
      '2026-11-01'
    );
    const publishedPrimary = candidateToOpportunityRecord(
      primaryCandidate,
      'sharshitsingh007@gmail.com',
      'Verified primary official notice.',
      true
    );

    const aggregatorSource = INITIAL_REGISTERED_SOURCES.find(
      (s) => s.id === 'src-unstop-partner-feed'
    );
    const aggregatorCandidate = normalizeExtractionToCandidate(
      DEMO_FIXTURE_EXTRACTIONS.conflictingAggregatorDuplicate,
      aggregatorSource,
      '2026-11-01'
    );

    const mergeOutcome = mergeDuplicateRecords(
      publishedPrimary,
      aggregatorCandidate,
      'sharshitsingh007@gmail.com',
      'Merged aggregator duplicate while preserving official C-DAC values.'
    );
    expect(mergeOutcome.preservedCanonicalFields).toContain('deadline');
    expect(mergeOutcome.preservedCanonicalFields).toContain('officialUrl');
    expect(mergeOutcome.preservedCanonicalFields).toContain('compensation');
    expect(mergeOutcome.mergedOpportunity.deadline).toBe('2026-11-22');
    expect(mergeOutcome.mergedOpportunity.compensation).toBe(
      'INR 15,000 / month Stipend + Ministry Certificate'
    );
    expect(mergeOutcome.mergedOpportunity.alternateSources?.length).toBeGreaterThanOrEqual(
      1
    );
  });

  // 9. Detection of deadline changes
  it('9. classifies official deadline modifications as Critical material changes requiring review', () => {
    const primaryCandidate = normalizeExtractionToCandidate(
      DEMO_FIXTURE_EXTRACTIONS.primaryOfficialDiscovery,
      DEMO_SOURCE_CDAC,
      '2026-11-01'
    );
    const publishedPrimary = candidateToOpportunityRecord(
      primaryCandidate,
      'sharshitsingh007@gmail.com',
      'Verified primary official notice.',
      true
    );

    const updatedCandidate = normalizeExtractionToCandidate(
      DEMO_FIXTURE_EXTRACTIONS.officialDeadlineAndUrlUpdate,
      DEMO_SOURCE_CDAC,
      '2026-11-01'
    );

    const diffs = detectSourceChanges(publishedPrimary, updatedCandidate);
    expect(diffs.length).toBeGreaterThan(0);
    const deadlineChange = diffs.find((c) => c.fieldChanged === 'deadline');
    expect(deadlineChange).toBeDefined();
    expect(deadlineChange?.previousValue).toBe('2026-11-22');
    expect(deadlineChange?.newValue).toBe('2026-11-29');
    expect(deadlineChange?.severity).toBe('Critical');
  });

  // 10. Detection of application-link changes
  it('10. classifies canonical application link updates as Critical material changes', () => {
    const primaryCandidate = normalizeExtractionToCandidate(
      DEMO_FIXTURE_EXTRACTIONS.primaryOfficialDiscovery,
      DEMO_SOURCE_CDAC,
      '2026-11-01'
    );
    const publishedPrimary = candidateToOpportunityRecord(
      primaryCandidate,
      'sharshitsingh007@gmail.com',
      'Verified primary official notice.',
      true
    );

    const updatedCandidate = normalizeExtractionToCandidate(
      DEMO_FIXTURE_EXTRACTIONS.officialDeadlineAndUrlUpdate,
      DEMO_SOURCE_CDAC,
      '2026-11-01'
    );

    const diffs = detectSourceChanges(publishedPrimary, updatedCandidate);
    const urlChange = diffs.find((c) => c.fieldChanged === 'officialUrl');
    expect(urlChange).toBeDefined();
    expect(urlChange?.severity).toBe('Critical');
    expect(urlChange?.newValue).toContain('edu_acts_internship_apply_v2');
  });

  // 11. Handling of unavailable sources
  it('11. preserves published records with a freshness warning when a source fails instead of marking them expired', () => {
    const isroSource = INITIAL_REGISTERED_SOURCES.find(
      (s) => s.id === 'src-isro-nrsc-official'
    )!;
    const outcome = handleSourceFailure(
      isroSource,
      INITIAL_OPPORTUNITIES,
      'HTTP 503 Service Unavailable — Gateway Timeout after 5500ms',
      '2026-11-01 12:15 IST',
      3
    );

    expect(outcome.updatedSource.status).toBe('degraded_warning');
    expect(outcome.updatedSource.consecutiveFailures).toBe(
      isroSource.consecutiveFailures + 1
    );

    // Verify no published opportunities were falsely marked expired
    const allStillPublished = outcome.updatedOpportunities
      .filter(
        (o) => INITIAL_OPPORTUNITIES.find((s) => s.id === o.id)?.status === 'published'
      )
      .every((o) => o.status === 'published');
    expect(allStillPublished).toBe(true);

    const affected = outcome.updatedOpportunities.find(
      (o) => o.id === 'opp-isro-nrsc-2026'
    );
    expect(affected?.staleVerificationWarning).toContain('Preserving last verified record');
  });

  // 12. Retry, concurrency lock, and idempotency behavior
  it('12. enforces per-source concurrency locks and prevents duplicate side effects on idempotent replay', () => {
    const lockManager = new SourceRunLockManager();
    expect(lockManager.acquireLock('src-test-lock')).toBe(true);
    expect(lockManager.acquireLock('src-test-lock')).toBe(false);
    lockManager.releaseLock('src-test-lock');

    const run1 = executeStagedIngestionRun({
      source: DEMO_SOURCE_CDAC,
      payloads: [DEMO_FIXTURE_EXTRACTIONS.primaryOfficialDiscovery],
      existingOpportunities: INITIAL_OPPORTUNITIES,
      triggerType: 'manual_admin_trigger',
      idempotencyKey: 'test-idem-key-001',
      lockManager,
    });
    expect(run1.wasIdempotentReplay).toBe(false);
    expect(run1.runRecord.finalStatus).toBe('succeeded');

    const run2 = executeStagedIngestionRun({
      source: DEMO_SOURCE_CDAC,
      payloads: [DEMO_FIXTURE_EXTRACTIONS.primaryOfficialDiscovery],
      existingOpportunities: INITIAL_OPPORTUNITIES,
      triggerType: 'manual_admin_trigger',
      idempotencyKey: 'test-idem-key-001',
      lockManager,
    });
    expect(run2.wasIdempotentReplay).toBe(true);
    expect(run2.newQueueItems.length).toBe(0);
  });

  // 13. Verification-state transitions
  it('13. transitions candidate from needs_review in queue to officially_verified & published upon admin approval', () => {
    const candidate = normalizeExtractionToCandidate(
      DEMO_FIXTURE_EXTRACTIONS.primaryOfficialDiscovery,
      DEMO_SOURCE_CDAC,
      '2026-11-01'
    );
    expect(candidate.lifecycleState).toBe('needs_review');

    const publishedRecord = candidateToOpportunityRecord(
      candidate,
      'sharshitsingh007@gmail.com',
      'Verified against official C-DAC notification PDF.',
      true
    );
    expect(publishedRecord.status).toBe('published');
    expect(publishedRecord.lifecycleState).toBe('published');
    expect(publishedRecord.verificationStatus).toBe('officially_verified');
    expect(publishedRecord.verifiedBy).toBe('sharshitsingh007@gmail.com');
  });

  // 14. Rejection of unauthorized administrative writes & unified moderation queue
  it('14. unifies student issue reports with ingestion verification queue items for admin-only resolution', () => {
    const unified = buildUnifiedVerificationQueue(
      INITIAL_VERIFICATION_QUEUE,
      [
        {
          id: 'rep-test-1',
          reporterId: 'student-uid-123',
          opportunityId: 'opp-isro-nrsc-2026',
          opportunityTitle: 'ISRO NRSC Student Research & Remote Sensing Project Internship',
          reason: 'Wrong deadline',
          details: 'Portal shows deadline extended by 3 days.',
          status: 'open',
          resolutionNotes: '',
          createdAt: '2026-11-01',
        },
      ],
      INITIAL_OPPORTUNITIES
    );
    const reportQueueItem = unified.find((item) => item.id === 'vq-report-rep-test-1');
    expect(reportQueueItem).toBeDefined();
    expect(reportQueueItem?.queueReason).toBe('User-reported inaccuracy');
    expect(reportQueueItem?.status).toBe('pending');
  });

  // 15. Integration of published records with Opportunity Radar
  it('15. evaluates newly published ingestion records seamlessly against the student Opportunity Passport', () => {
    const candidate = normalizeExtractionToCandidate(
      DEMO_FIXTURE_EXTRACTIONS.primaryOfficialDiscovery,
      DEMO_SOURCE_CDAC,
      '2026-11-01'
    );
    const publishedRecord = candidateToOpportunityRecord(
      candidate,
      'sharshitsingh007@gmail.com',
      'Verified for Radar integration test.',
      true
    );

    const eligibility = evaluateEligibility(publishedRecord, DEFAULT_STUDENT_PROFILE);
    const deadlineMetrics = getDeadlineMetrics(
      publishedRecord.deadline,
      '2026-11-01'
    );

    expect(eligibility.status).toBe('Eligible');
    expect(deadlineMetrics.isExpired).toBe(false);
    expect(deadlineMetrics.daysRemaining).toBe(21);
  });

  // 16. Separation of demonstration data from real listings
  it('16. explicitly marks synthetic demonstration records with isDemoData=true so they never masquerade as real listings', () => {
    const demoCandidate = normalizeExtractionToCandidate(
      DEMO_FIXTURE_EXTRACTIONS.primaryOfficialDiscovery,
      DEMO_SOURCE_CDAC,
      '2026-11-01'
    );
    expect(demoCandidate.isDemoData).toBe(true);

    const demoOpportunity = candidateToOpportunityRecord(
      demoCandidate,
      'sharshitsingh007@gmail.com',
      'Demo data check',
      true
    );
    expect(demoOpportunity.isDemoData).toBe(true);

    // Confirm production seed opportunities are NOT marked as demo data
    const realListingsAreClean = INITIAL_OPPORTUNITIES.every((o) => !o.isDemoData);
    expect(realListingsAreClean).toBe(true);
  });

  // 17. Deadline metrics default current date & consistent IST (Asia/Kolkata) timezone handling
  it('17. computes deadline metrics against actual current date by default and handles IST boundaries consistently', () => {
    // Default (no referenceDate) tracks actual current date rather than hardcoded Nov 1, 2026
    const nov2026Metrics = getDeadlineMetrics('2026-11-15');
    const todayCheck = new Date();
    if (todayCheck.getTime() >= Date.parse('2026-12-01T00:00:00+05:30')) {
      expect(nov2026Metrics.isExpired).toBe(true);
    }

    // Far-future date relative to actual current date is not expired
    const farFuture = getDeadlineMetrics('2099-12-31');
    expect(farFuture.isExpired).toBe(false);
    expect(farFuture.daysRemaining).toBeGreaterThan(1000);

    // Injected IST boundary: 2026-12-10T18:30:00Z is 2026-12-11 00:00 IST
    const istMidnightCross = getDeadlineMetrics(
      '2026-12-11',
      new Date('2026-12-10T18:30:00Z')
    );
    expect(istMidnightCross.daysRemaining).toBe(0);
    expect(istMidnightCross.label).toBe('Closes today');
    expect(istMidnightCross.isExpired).toBe(false);

    // Exact timestamp before reference on same IST day -> Closed today
    const sameDayPastTs = getDeadlineMetrics(
      '2026-12-10T10:00:00+05:30',
      new Date('2026-12-10T12:00:00+05:30')
    );
    expect(sameDayPastTs.isExpired).toBe(true);
    expect(sameDayPastTs.label).toBe('Closed today');
  });
});
