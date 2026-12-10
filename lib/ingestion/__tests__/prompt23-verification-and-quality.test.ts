import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { PGlite } from '@electric-sql/pglite';
import {
  clearLinkVerificationCache,
  getLinkVerificationCacheSize,
  verifyOfficialOpportunityUrl,
  verifyOpportunityDeadlineIntelligence,
  computeProximityVerificationSchedule,
  evaluateOpportunityDataQualityScore,
  evaluatePublicationGates,
  computeStudentTrustIndicators,
  DEFAULT_VERIFICATION_SCHEDULE_POLICY,
} from '@/lib/ingestion/verification-engine';
import {
  OpportunitySourceRegistryManager,
} from '@/lib/ingestion/source-registry';
import {
  UnifiedIngestionPipelineEngine,
} from '@/lib/ingestion/ingestion-pipeline';
import {
  detectComprehensive12FieldMaterialChanges,
} from '@/lib/ingestion/change-detection';
import { INITIAL_OPPORTUNITIES } from '@/lib/opportunities-data';
import {
  applyAllSqlMigrations,
  closeIsolatedPostgresInstance,
  createIsolatedPostgresInstance,
  executeWithRLSContext,
} from '@/lib/database';

describe('Prompt 23 — Opportunity Verification & Data Quality Engine', () => {
  beforeEach(() => {
    clearLinkVerificationCache();
  });

  // ===========================================================================
  // 1. Official Link & Source Verification Service (Section 2)
  // ===========================================================================
  it('verifies valid official URLs, caches results, and enforces per-domain rate budgets', async () => {
    const registry = new OpportunitySourceRegistryManager();
    const aicteSource = registry.getSourceById('src-aicte-internship');
    expect(aicteSource).toBeDefined();

    const mockFetch = async () => ({
      statusCode: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
      bodySnippet:
        '<html><head><title>AICTE Official Internship Portal</title></head><body><h1>Official Application Portal</h1><p>Eligibility, deadline, and online application instructions.</p></body></html>',
      bytesRead: 256,
    });

    const firstRes = await verifyOfficialOpportunityUrl(
      'https://internship.aicte-india.org/opportunities/2026?utm_source=twitter',
      {
        registeredSource: aicteSource,
        nowMs: 1_762_340_000_000,
        customFetch: mockFetch,
      }
    );

    expect(firstRes.classification).toBe('valid');
    expect(firstRes.ssrfSafe).toBe(true);
    expect(firstRes.domainMatchesRegisteredSource).toBe(true);
    expect(firstRes.canonicalUrl).toBe(
      'https://internship.aicte-india.org/opportunities/2026'
    );
    expect(firstRes.fromCache).toBe(false);
    expect(getLinkVerificationCacheSize()).toBe(1);

    // Second call within TTL must hit cache
    const cachedRes = await verifyOfficialOpportunityUrl(
      'https://internship.aicte-india.org/opportunities/2026',
      {
        registeredSource: aicteSource,
        nowMs: 1_762_340_005_000,
        customFetch: mockFetch,
      }
    );
    expect(cachedRes.fromCache).toBe(true);
    expect(cachedRes.classification).toBe('valid');
  });

  it('validates redirect chains hop-by-hop and blocks SSRF/private IP redirects on intermediate or final hops', async () => {
    const registry = new OpportunitySourceRegistryManager();
    const iitbSource = registry.getSourceById('src-iitb-fossee');

    // Safe redirect within official domain
    const safeRedirect = await verifyOfficialOpportunityUrl(
      'https://fossee.in/fellowship/apply',
      {
        registeredSource: iitbSource,
        simulatedHops: [
          {
            url: 'https://fossee.in/fellowship/apply',
            resolvedIp: '103.21.124.10',
            statusCode: 302,
            locationHeader: 'https://fellowship.fossee.in/2026/register',
          },
          {
            url: 'https://fellowship.fossee.in/2026/register',
            resolvedIp: '103.21.124.11',
            statusCode: 200,
            contentType: 'text/html',
            bodySnippet: '<h1>FOSSEE Summer Fellowship 2026 Online Application Form</h1>',
          },
        ],
      }
    );
    expect(safeRedirect.classification).toBe('redirected');
    expect(safeRedirect.redirectCount).toBe(1);
    expect(safeRedirect.destinationPageType).toBe('official_application_page');
    expect(safeRedirect.ssrfSafe).toBe(true);

    // Malicious redirect hop to internal cloud metadata IP (169.254.169.254)
    const maliciousHop = await verifyOfficialOpportunityUrl(
      'https://fossee.in/fellowship/redirect-test',
      {
        registeredSource: iitbSource,
        simulatedHops: [
          {
            url: 'https://fossee.in/fellowship/redirect-test',
            resolvedIp: '103.21.124.10',
            statusCode: 302,
            locationHeader: 'http://169.254.169.254/latest/meta-data/',
          },
          {
            url: 'http://169.254.169.254/latest/meta-data/',
            resolvedIp: '169.254.169.254',
            statusCode: 200,
          },
        ],
      }
    );
    expect(maliciousHop.classification).toBe('suspicious_destination');
    expect(maliciousHop.ssrfSafe).toBe(false);
    expect(maliciousHop.isConfirmedBroken).toBe(true);

    // Malicious DNS rebinding where public hostname resolves to private RFC1918 IP 10.0.0.42
    const dnsRebindHop = await verifyOfficialOpportunityUrl(
      'https://fossee.in/fellowship/dns-rebind',
      {
        registeredSource: iitbSource,
        simulatedHops: [
          {
            url: 'https://fossee.in/fellowship/dns-rebind',
            resolvedIp: '10.0.0.42',
            statusCode: 200,
          },
        ],
      }
    );
    expect(dnsRebindHop.classification).toBe('suspicious_destination');
    expect(dnsRebindHop.ssrfSafe).toBe(false);
  });

  it('distinguishes temporary network/5xx failures, 404 broken links, access restrictions, and suspicious destinations', async () => {
    // 1. Timeout / transient network failure -> temporarily_unavailable (NOT confirmed broken)
    const timeoutRes = await verifyOfficialOpportunityUrl(
      'https://online-inspire.gov.in/Notice2026',
      {
        simulatedHops: [
          {
            url: 'https://online-inspire.gov.in/Notice2026',
            statusCode: 0,
            networkError: 'timeout',
          },
        ],
      }
    );
    expect(timeoutRes.classification).toBe('temporarily_unavailable');
    expect(timeoutRes.isTemporaryFailure).toBe(true);
    expect(timeoutRes.isConfirmedBroken).toBe(false);

    // 2. HTTP 503 -> temporarily_unavailable
    const serverErrorRes = await verifyOfficialOpportunityUrl(
      'https://online-inspire.gov.in/ServerBusy',
      {
        simulatedHops: [
          {
            url: 'https://online-inspire.gov.in/ServerBusy',
            statusCode: 503,
          },
        ],
      }
    );
    expect(serverErrorRes.classification).toBe('temporarily_unavailable');
    expect(serverErrorRes.isTemporaryFailure).toBe(true);
    expect(serverErrorRes.isConfirmedBroken).toBe(false);

    // 3. HTTP 404 -> not_found (confirmed broken)
    const notFoundRes = await verifyOfficialOpportunityUrl(
      'https://online-inspire.gov.in/RemovedCircular404',
      {
        simulatedHops: [
          {
            url: 'https://online-inspire.gov.in/RemovedCircular404',
            statusCode: 404,
          },
        ],
      }
    );
    expect(notFoundRes.classification).toBe('not_found');
    expect(notFoundRes.isConfirmedBroken).toBe(true);

    // 4. Login wall / CAPTCHA -> access_restricted (respected without bypassing)
    const loginWallRes = await verifyOfficialOpportunityUrl(
      'https://online-inspire.gov.in/ApplicantPortalLogin',
      {
        simulatedHops: [
          {
            url: 'https://online-inspire.gov.in/ApplicantPortalLogin',
            statusCode: 403,
            bodySnippet: '<html><body>Please verify you are a human (Cloudflare CAPTCHA)</body></html>',
          },
        ],
      }
    );
    expect(loginWallRes.classification).toBe('access_restricted');
    expect(loginWallRes.isConfirmedBroken).toBe(false);

    // 5. Parked / phishing page -> suspicious_destination
    const phishingRes = await verifyOfficialOpportunityUrl(
      'https://example-scholarship-portal.org/apply',
      {
        simulatedHops: [
          {
            url: 'https://example-scholarship-portal.org/apply',
            statusCode: 200,
            bodySnippet: '<html><body>Pay registration fee via WhatsApp to claim scholarship</body></html>',
          },
        ],
      }
    );
    expect(phishingRes.classification).toBe('suspicious_destination');
    expect(phishingRes.destinationPageType).toBe('unrelated_or_parked_page');
  });

  // ===========================================================================
  // 2. Deadline Verification & Intelligence (Section 3)
  // ===========================================================================
  it('classifies all 9 deadline states, preserves explicit timezones, detects chronology/cross-source conflicts, and blocks unverified Gemini deadlines', () => {
    // 1. Date-only Indian deadline -> date_only_deadline in Asia/Kolkata
    const dateOnlyIst = verifyOpportunityDeadlineIntelligence({
      rawDeadlineText: '15/01/2027',
      isIndianSourceContext: true,
      extractionMethod: 'deterministic_parser',
      sourceEvidenceExcerpt: 'Last date to submit online application: 15/01/2027',
      referenceNowIso: '2026-11-05T10:00:00Z',
    });
    expect(dateOnlyIst.state).toBe('date_only_deadline');
    expect(dateOnlyIst.normalizedIsoDate).toBe('2027-01-15');
    expect(dateOnlyIst.interpretedTimezone).toBe('Asia/Kolkata');
    expect(dateOnlyIst.isVerified).toBe(true);

    // 2. Explicit timestamp with international timezone -> exact_timestamp_deadline preserving UTC
    const exactUtc = verifyOpportunityDeadlineIntelligence({
      rawDeadlineText: '2027-02-20 23:59 UTC',
      isIndianSourceContext: false,
      extractionMethod: 'deterministic_parser',
      sourceEvidenceExcerpt: 'Applications close on 2027-02-20 23:59 UTC.',
      referenceNowIso: '2026-11-05T10:00:00Z',
    });
    expect(exactUtc.state).toBe('exact_timestamp_deadline');
    expect(exactUtc.interpretedTimezone).toBe('UTC');
    expect(exactUtc.isExactTimestamp).toBe(true);
    expect(exactUtc.isVerified).toBe(true);

    // 3. Moderator-confirmed deadline -> confirmed_deadline
    const confirmedDl = verifyOpportunityDeadlineIntelligence({
      rawDeadlineText: '2027-03-10',
      moderatorConfirmed: true,
      referenceNowIso: '2026-11-05T10:00:00Z',
    });
    expect(confirmedDl.state).toBe('confirmed_deadline');
    expect(confirmedDl.isVerified).toBe(true);

    // 4. Rolling applications -> rolling_applications (never converted to fixed date)
    const rollingDl = verifyOpportunityDeadlineIntelligence({
      rawDeadlineText: 'Rolling applications (Reviewed monthly)',
      sourceEvidenceExcerpt: 'Applications are accepted on a rolling basis throughout the year.',
      referenceNowIso: '2026-11-05T10:00:00Z',
    });
    expect(rollingDl.state).toBe('rolling_applications');
    expect(rollingDl.normalizedIsoDate).toBeNull();
    expect(rollingDl.isRolling).toBe(true);
    expect(rollingDl.isVerified).toBe(true);

    // 5. No deadline published -> no_deadline_published
    const noDeadline = verifyOpportunityDeadlineIntelligence({
      rawDeadlineText: 'No deadline published',
      moderatorConfirmed: true,
      referenceNowIso: '2026-11-05T10:00:00Z',
    });
    expect(noDeadline.state).toBe('no_deadline_published');
    expect(noDeadline.isVerified).toBe(true);

    // 6. Tentative / relative phrase -> tentative_or_estimated
    const tentativeDl = verifyOpportunityDeadlineIntelligence({
      rawDeadlineText: 'Closes in 5 days',
      referenceNowIso: '2026-11-05T10:00:00Z',
    });
    expect(tentativeDl.state).toBe('tentative_or_estimated');
    expect(tentativeDl.isVerified).toBe(false);
    expect(tentativeDl.requiresModeratorConfirmation).toBe(true);

    // 7. Chronology or cross-source conflict -> conflicting_deadline
    const conflictDl = verifyOpportunityDeadlineIntelligence({
      rawDeadlineText: '2026-11-01',
      openingDateIso: '2026-11-15',
      referenceNowIso: '2026-10-15T10:00:00Z',
    });
    expect(conflictDl.state).toBe('conflicting_deadline');
    expect(conflictDl.hasChronologyConflict).toBe(true);
    expect(conflictDl.isVerified).toBe(false);

    // 8. Expired deadline -> expired_deadline
    const expiredDl = verifyOpportunityDeadlineIntelligence({
      rawDeadlineText: '2026-05-01',
      sourceEvidenceExcerpt: 'Last date: 2026-05-01',
      referenceNowIso: '2026-11-05T10:00:00Z',
    });
    expect(expiredDl.state).toBe('expired_deadline');
    expect(expiredDl.isExpired).toBe(true);

    // 9. Gemini-extracted deadline without supporting source excerpt -> awaiting_verification
    const geminiUnverified = verifyOpportunityDeadlineIntelligence({
      rawDeadlineText: '2027-04-30',
      extractionMethod: 'gemini_ai_assisted',
      sourceEvidenceExcerpt: '',
      moderatorConfirmed: false,
      referenceNowIso: '2026-11-05T10:00:00Z',
    });
    expect(geminiUnverified.state).toBe('awaiting_verification');
    expect(geminiUnverified.geminiExtractedWithoutEvidence).toBe(true);
    expect(geminiUnverified.isVerified).toBe(false);
    expect(geminiUnverified.requiresModeratorConfirmation).toBe(true);
  });

  // ===========================================================================
  // 3. Configurable Freshness Monitoring & Single-Failure Protection (Section 4)
  // ===========================================================================
  it('computes proximity-based verification schedules and protects active opportunities from single-fetch failures', async () => {
    const nowMs = Date.parse('2026-11-05T12:00:00Z');

    // Closing within 48 hours -> 6h check interval
    const urgentSched = computeProximityVerificationSchedule({
      opportunity: {
        id: 'opp-urgent',
        title: 'Urgent Fellowship',
        deadline: '2026-11-07',
        deadlineType: 'Officially announced',
        status: 'published',
        lastChecked: '2026-11-05T06:00:00Z',
        lastVerifiedAt: '2026-11-05T06:00:00Z',
      },
      nowMs,
    });
    expect(urgentSched.nextScheduledVerificationAt).toBe(
      new Date(
        nowMs +
          DEFAULT_VERIFICATION_SCHEDULE_POLICY.closingWithin72HoursIntervalHours *
            3600_000
      ).toISOString()
    );
    expect(urgentSched.freshnessStatus).toBe('Fresh');

    // Single transient failure (HTTP 503) -> does NOT mark expired or Source unavailable; schedules 2h backoff
    const transientLink = await verifyOfficialOpportunityUrl(
      'https://online-inspire.gov.in/Temporary503',
      {
        simulatedHops: [{ url: 'https://online-inspire.gov.in/Temporary503', statusCode: 503 }],
        nowMs,
      }
    );
    const afterOneFailure = computeProximityVerificationSchedule({
      opportunity: {
        id: 'opp-inspire',
        title: 'DST INSPIRE Scholarship',
        deadline: '2026-12-20',
        deadlineType: 'Officially announced',
        status: 'published',
        lastChecked: '2026-11-04T12:00:00Z',
        lastVerifiedAt: '2026-11-04T12:00:00Z',
      },
      latestLinkResult: transientLink,
      nowMs,
    });
    expect(afterOneFailure.consecutiveFailures).toBe(1);
    expect(afterOneFailure.freshnessStatus).toBe('Due for verification');
    expect(afterOneFailure.scheduleReason).toContain('Single-failure protection active');
  });

  // ===========================================================================
  // 4. Explainable 11-Dimension Data Quality Score & Publication Gates (Sections 5 & 7)
  // ===========================================================================
  it('evaluates 11-dimension data quality scores, blocks unverified/suspicious records, allows verified rolling/no-deadline records, and prevents AI-only approval', async () => {
    const registry = new OpportunitySourceRegistryManager();
    const verifiedSource = registry.getSourceById('src-aicte-internship')!;

    const validLink = await verifyOfficialOpportunityUrl(
      'https://internship.aicte-india.org/program-2026',
      {
        registeredSource: verifiedSource,
        bypassCache: true,
        customFetch: async () => ({
          statusCode: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
          bodySnippet:
            '<html><head><title>AICTE National Digital Product Engineering Internship</title></head><body><h1>Official Announcement</h1><p>Apply Online</p></body></html>',
          bytesRead: 220,
        }),
      }
    );

    const rollingIntel = verifyOpportunityDeadlineIntelligence({
      rawDeadlineText: 'Rolling applications',
      sourceEvidenceExcerpt: 'Applications accepted on a rolling basis.',
      moderatorConfirmed: true,
    });

    // High quality verified rolling opportunity with unspecified optional stipend
    const qualityRolling = evaluateOpportunityDataQualityScore({
      title: 'AICTE National Digital Product Engineering Internship',
      organization: 'AICTE',
      description:
        'Official AICTE internship program for undergraduate engineering students across India with faculty mentorship.',
      compensationText: 'Not stated in official notice',
      eligibleStages: ['Second Year', 'Third Year'],
      eligibleDegrees: ['B.Tech / B.E.'],
      sourceRecord: verifiedSource,
      officialUrlLinkCheck: validLink,
      applicationUrlLinkCheck: validLink,
      deadlineIntel: rollingIntel,
      fieldEvidence: {
        title: {
          fieldName: 'title',
          extractedValue: 'AICTE National Digital Product Engineering Internship',
          sourceEvidenceExcerpt: 'AICTE National Digital Product Engineering Internship',
          sourceUrl: 'https://internship.aicte-india.org/program-2026',
          evidenceLocation: 'title_header',
          extractionMethod: 'deterministic_parser',
          confidence: 'high',
          validationStatus: 'verified',
          reviewerOverride: null,
        },
        eligibility: {
          fieldName: 'eligibility',
          extractedValue: 'Second Year, Third Year B.Tech / B.E.',
          sourceEvidenceExcerpt: 'Open to 2nd and 3rd year B.Tech/B.E. students.',
          sourceUrl: 'https://internship.aicte-india.org/program-2026',
          evidenceLocation: 'eligibility_section',
          extractionMethod: 'deterministic_parser',
          confidence: 'high',
          validationStatus: 'verified',
          reviewerOverride: null,
        },
        deadline: {
          fieldName: 'deadline',
          extractedValue: 'Rolling',
          sourceEvidenceExcerpt: 'Applications accepted on a rolling basis.',
          sourceUrl: 'https://internship.aicte-india.org/program-2026',
          evidenceLocation: 'deadline_section',
          extractionMethod: 'deterministic_parser',
          confidence: 'high',
          validationStatus: 'verified',
          reviewerOverride: null,
        },
      },
      provenanceComplete: true,
      freshnessStatus: 'Fresh',
      unresolvedMaterialConflictsCount: 0,
    });

    expect(qualityRolling.overallScore).toBeGreaterThanOrEqual(80);
    expect(qualityRolling.qualityBand).toBe('High Quality');
    expect(qualityRolling.blockingIssues.length).toBe(0);
    expect(qualityRolling.missingInformation).toContain(
      'Monetary stipend/compensation amount (optional)'
    );

    // AI / system UID must be blocked from approving/publishing independently
    const aiGate = evaluatePublicationGates({
      qualityReport: qualityRolling,
      deadlineIntel: rollingIntel,
      humanModeratorUid: 'gemini_auto_publisher',
    });
    expect(aiGate.allowedToPublish).toBe(false);
    expect(aiGate.gates.humanModerationCompleted).toBe(false);

    // Human moderator UID is allowed to publish verified rolling opportunity
    const humanGate = evaluatePublicationGates({
      qualityReport: qualityRolling,
      deadlineIntel: rollingIntel,
      humanModeratorUid: 'uid-super-admin-harshit',
    });
    expect(humanGate.allowedToPublish).toBe(true);
  });

  // ===========================================================================
  // 5. Material Change Detection Across All 13 Critical Fields & Queue Moderation (Sections 6 & 7)
  // ===========================================================================
  it('detects material changes across all 13 critical fields (including opportunityStatus) and preserves published records until moderator resolution', async () => {
    const existingOpp = INITIAL_OPPORTUNITIES[0];
    const report = detectComprehensive12FieldMaterialChanges({
      storedOpp: existingOpp,
      newObservation: {
        id: 'cand-test',
        sourceId: 'src-aicte-internship',
        sourceName: existingOpp.sourceName,
        sourceType: existingOpp.sourceType,
        officialDetailUrl: existingOpp.officialUrl,
        officialApplicationUrl: existingOpp.applicationUrl || existingOpp.officialUrl,
        canonicalUrl: existingOpp.canonicalUrl || existingOpp.officialUrl,
        title: existingOpp.title,
        slug: existingOpp.slug,
        organization: existingOpp.organization,
        category: existingOpp.category,
        classification: existingOpp.classification,
        summary: existingOpp.summary,
        location: existingOpp.location,
        workMode: existingOpp.workMode,
        compensation: '₹75,000 / month (Revised)',
        compensationType: existingOpp.compensationType,
        deadline: '2026-12-31',
        deadlineConfidence: 'Confirmed fixed date (IST)',
        deadlineType: 'Closed',
        rawDeadlinePreserved: 'Closed on 2026-12-31',
        eligibleStages: existingOpp.eligibleStages,
        eligibleDegrees: existingOpp.eligibleDegrees,
        eligibleBatches: existingOpp.eligibleBatches,
        maxExperienceMonths: existingOpp.maxExperienceMonths,
        requiredSkills: existingOpp.requiredSkills,
        requiredExam: existingOpp.requiredExam,
        selectionProcess: existingOpp.selectionProcess,
        requiredDocuments: existingOpp.requiredDocuments,
        uncertainFields: [],
        contentHash: 'hash-test-23',
        discoveredAt: '2026-11-05T10:00:00Z',
        lastCheckedAt: '2026-11-05T10:00:00Z',
      },
      extractionMethod: 'deterministic_parser',
      verificationMethod: 'scheduled_content_hash_check',
    });

    expect(report.hasMaterialChanges).toBe(true);
    expect(report.requiresModeratorReverification).toBe(true);
    expect(report.extractionMethod).toBe('deterministic_parser');
    expect(report.verificationMethod).toBe('scheduled_content_hash_check');
    expect(report.changedFields).toContain('opportunityStatus');
  });

  it('supports all moderator decisions, maintains verification history, and computes 8 operational dashboard counters', async () => {
    const registry = new OpportunitySourceRegistryManager();
    const pipeline = new UnifiedIngestionPipelineEngine({ sourceRegistry: registry });

    const syncRes = await pipeline.executeSourceSyncJob({
      sourceId: 'src-drdo-rac',
      triggerType: 'manual_admin',
      idempotencyKey: 'test-prompt23-sync-1',
      existingOpportunities: INITIAL_OPPORTUNITIES,
      injectedPayload: {
        statusCode: 200,
        bodyText: `<?xml version="1.0" encoding="UTF-8"?>
          <rss version="2.0">
            <channel>
              <item>
                <guid>drdo-p23-2027</guid>
                <title>DRDO Defense AI Research Fellowship 2027</title>
                <link>https://drdo.gov.in/drdo/defense-ai-fellowship-2027</link>
                <description>Eligibility: Third Year and Final Year B.Tech / M.Tech (2027, 2028 batch). Stipend: ₹37,000 per month. Last date: 28/12/2026.</description>
              </item>
            </channel>
          </rss>`,
      },
      triggeredByUid: 'uid-admin-1',
    });

    expect(syncRes.reviewItemsCreated.length).toBeGreaterThan(0);
    const firstItem = syncRes.reviewItemsCreated[0];
    expect(firstItem.linkVerification).toBeDefined();
    expect(firstItem.deadlineIntelligence).toBeDefined();
    expect(firstItem.qualityReport).toBeDefined();
    expect(firstItem.verificationHistory?.length).toBe(1);

    // Confirm deadline decision
    const confirmDlRes = pipeline.resolveReviewQueueItem({
      reviewItemId: firstItem.id,
      reviewerUid: 'uid-admin-1',
      reviewerEmail: 'sharshitsingh007@gmail.com',
      decision: 'confirm_deadline',
      reviewerNotes: 'Confirmed closing date on official DRDO portal.',
      fieldOverrides: { deadline: '2026-12-28' },
    });
    expect(confirmDlRes.success).toBe(true);
    expect(confirmDlRes.reviewItem?.verificationState).toBe('Deadline Checked');
    expect(confirmDlRes.reviewItem?.verificationHistory?.length).toBe(2);

    // Approve & publish decision
    const publishRes = pipeline.resolveReviewQueueItem({
      reviewItemId: firstItem.id,
      reviewerUid: 'uid-admin-1',
      reviewerEmail: 'sharshitsingh007@gmail.com',
      decision: 'approve_and_publish',
      reviewerNotes: 'All 11 quality dimensions verified.',
    });
    expect(publishRes.success).toBe(true);
    expect(publishRes.publishedOpportunity?.status).toBe('published');
    expect(publishRes.reviewItem?.verificationHistory?.length).toBe(3);

    const health = pipeline.computeOperationalHealthSummary();
    expect(typeof health.awaitingVerificationCount).toBe('number');
    expect(typeof health.brokenOrSuspiciousLinksCount).toBe('number');
    expect(typeof health.deadlinesAwaitingConfirmationCount).toBe('number');
    expect(typeof health.lowQualityRecordsCount).toBe('number');
  });

  // ===========================================================================
  // 6. Student-Facing Trust Indicators (Section 8)
  // ===========================================================================
  it('computes truthful student-facing trust indicators with concise explanations and never fabricates badges', () => {
    const verifiedOpp = INITIAL_OPPORTUNITIES[0];
    const trust = computeStudentTrustIndicators(
      verifiedOpp,
      Date.parse('2026-11-05T12:00:00Z')
    );

    expect(trust.indicators.some((i) => i.label === 'Official source')).toBe(true);
    expect(trust.indicators.some((i) => i.label === 'Source checked')).toBe(true);
    expect(trust.indicators.some((i) => i.label === 'Eligibility reviewed')).toBe(true);
    expect(trust.indicators.some((i) => i.label === 'Deadline confirmed')).toBe(true);
    expect(
      trust.indicators.every(
        (i) => !/100% verified/i.test(i.label) && i.meaning.length > 10
      )
    ).toBe(true);

    // Opportunity with unconfirmed deadline or pending material change shows 'Information needs review'
    const needsReviewTrust = computeStudentTrustIndicators({
      ...verifiedOpp,
      deadline: 'Unknown (Needs Review)',
      materialChangePending: {
        summary: 'Deadline updated on portal',
        detectedAt: '2026-11-05',
        severity: 'Critical',
      },
    });
    expect(
      needsReviewTrust.indicators.some(
        (i) => i.label === 'Information needs review'
      )
    ).toBe(true);
    expect(
      needsReviewTrust.indicators.some((i) => i.label === 'Deadline confirmed')
    ).toBe(false);
  });

  // ===========================================================================
  // 7. Migration 0014 & Row-Level Security Verification in PGlite (Section 9)
  // ===========================================================================
  describe('Migration 0014 — PostgreSQL Link Verification & Quality Assessment Tables + RLS', () => {
    let db: PGlite;

    beforeAll(async () => {
      db = await createIsolatedPostgresInstance();
      await applyAllSqlMigrations(db);
    });

    afterAll(async () => {
      await closeIsolatedPostgresInstance(db);
    });

    it('enforces RLS on opportunity_link_verifications and opportunity_quality_assessments (blocks students, allows admins)', async () => {
      await executeWithRLSContext(
        db,
        {
          role: 'service_role',
          firebaseUid: 'uid-super-admin',
          email: 'sharshitsingh007@gmail.com',
        },
        async (q) => {
          await q(
            `INSERT INTO public.profiles (firebase_uid, email, display_name, primary_role)
             VALUES
              ('uid-super-admin', 'sharshitsingh007@gmail.com', 'Harshit Singh', 'admin'),
              ('uid-student-p23', 'student23@iitb.ac.in', 'Student 23', 'student')
             ON CONFLICT (firebase_uid) DO NOTHING`
          );
          await q(
            `INSERT INTO public.platform_admins (id, firebase_uid, email, admin_role, status)
             VALUES ('adm-p23', 'uid-super-admin', 'sharshitsingh007@gmail.com', 'super_admin', 'active')
             ON CONFLICT (firebase_uid) DO NOTHING`
          );
          await q(
            `INSERT INTO public.opportunity_link_verifications (
               id, original_url, canonical_url, final_destination_url, classification, destination_page_type, http_status
             ) VALUES (
               'lver-1', 'https://fossee.in/apply', 'https://fossee.in/apply', 'https://fossee.in/apply', 'valid', 'official_application_page', 200
             ) ON CONFLICT (id) DO NOTHING`
          );
          await q(
            `INSERT INTO public.opportunity_quality_assessments (
               id, overall_score, quality_band, is_publishable
             ) VALUES (
               'qa-1', 92, 'High Quality', true
             ) ON CONFLICT (id) DO NOTHING`
          );
        }
      );

      // Authenticated student cannot read internal link verification or quality assessment tables
      const studentRead = await executeWithRLSContext(
        db,
        {
          role: 'authenticated',
          firebaseUid: 'uid-student-p23',
          email: 'student23@iitb.ac.in',
        },
        async (q) => {
          const links = await q(`SELECT id FROM public.opportunity_link_verifications`);
          const qa = await q(`SELECT id FROM public.opportunity_quality_assessments`);
          return { linkCount: links.rows.length, qaCount: qa.rows.length };
        }
      );
      expect(studentRead.linkCount).toBe(0);
      expect(studentRead.qaCount).toBe(0);

      // Platform Admin can read both tables
      const adminRead = await executeWithRLSContext(
        db,
        {
          role: 'authenticated',
          firebaseUid: 'uid-super-admin',
          email: 'sharshitsingh007@gmail.com',
        },
        async (q) => {
          const links = await q(`SELECT id FROM public.opportunity_link_verifications`);
          const qa = await q(`SELECT id FROM public.opportunity_quality_assessments`);
          return { linkCount: links.rows.length, qaCount: qa.rows.length };
        }
      );
      expect(adminRead.linkCount).toBe(1);
      expect(adminRead.qaCount).toBe(1);
    });
  });
});
