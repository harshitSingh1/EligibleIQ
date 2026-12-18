import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { describe, expect, it } from 'bun:test';
import {
  ALL_ATS_PROVIDER_SLUGS,
  DISCOVERED_ATS_CANDIDATES_STATIC,
  DISCOVERED_EMPLOYER_CANDIDATES,
  DISCOVERED_MANIFEST_ENTRIES,
  EMPLOYER_DISCOVERY_SEGMENTS,
  SUPPORTED_AUTOMATED_ATS_PROVIDERS,
  UNSUPPORTED_ATS_PROVIDERS,
  createDiscoveredAtsCandidate,
  deduplicateDiscoveryCandidates,
  isSupportedAutomatedAtsProvider,
  validateEmployerDiscoveryManifest,
} from '@/lib/ingestion/employer-ats-discovery';
import {
  MASTER_SOURCE_CANDIDATES,
  STARTER_ATS_ACTIVATION_CANDIDATES,
  computeMasterLibraryCoverageSummary,
  createAtsBoardCandidate,
} from '@/lib/ingestion/master-source-library';
import {
  analyzeAtsPosting,
  evaluateAtsGeographicEligibility,
  evaluateLightweightAtsListingPromising,
} from '@/lib/ingestion/ats-eligibility-and-relevance';
import {
  formatDiscoveryVerificationReportAsCsv,
  verifyDiscoveredEmployerSources,
} from '@/lib/ingestion/employer-discovery-verifier';
import {
  parseCatalogueCliArgs,
  runVerifyDiscoveredSourcesOperation,
} from '@/scripts/catalogue-operations';
import {
  filterMasterLibraryCandidates,
  paginateLibraryCandidates,
} from '@/components/AdminSourceLibraryPanel';
import type { DnsResolverFn, PinnedHttpTransportFn } from '@/lib/ingestion/secure-external-fetch';

function makeMockDns(): DnsResolverFn {
  return async () => [{ address: '93.184.216.34', family: 4 }];
}

function makeMockResponse(params: {
  statusCode: number;
  body: string;
  headers?: Record<string, string>;
}) {
  return {
    statusCode: params.statusCode,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      ...(params.headers || {}),
    },
    bodyStream: Readable.from([Buffer.from(params.body, 'utf8')]),
    destroy: () => undefined,
  };
}

describe('C02.03C.01 Large-Scale Official Employer Source Discovery & Intelligence', () => {
  it('1. validates the discovery manifest cleanly, covers all 7 segments, and defaults every entry to unapproved', () => {
    const manifestPath = path.join(process.cwd(), 'data', 'employer-ats-discovery-c02-03c-01.json');
    const raw = fs.readFileSync(manifestPath, 'utf8');
    const parsedWithBom = validateEmployerDiscoveryManifest(`\uFEFF${raw}`);

    expect(parsedWithBom.valid).toBe(true);
    expect(parsedWithBom.errors).toEqual([]);
    expect(parsedWithBom.manifest?.schemaVersion).toBe(1);
    expect(parsedWithBom.manifest?.entries.length).toBeGreaterThanOrEqual(50);

    const segmentsSeen = new Set<string>();
    for (const entry of parsedWithBom.manifest!.entries) {
      expect(entry.permissionStatus).toBe('prohibited_or_unverified');
      expect(entry.ownerApproved).toBe(false);
      expect(entry.apiSmokeTest).toBe('not_run');
      expect(entry.evidenceUrl).toMatch(/^https?:\/\//);
      expect(entry.careersUrl).toMatch(/^https?:\/\//);
      if (entry.employerSegment) segmentsSeen.add(entry.employerSegment);
    }

    for (const seg of EMPLOYER_DISCOVERY_SEGMENTS) {
      expect(segmentsSeen.has(seg.id)).toBe(true);
    }
  });

  it('2. rejects malformed manifests, private/localhost URLs, missing fields, and forces ownerApproved=false', () => {
    expect(validateEmployerDiscoveryManifest('').valid).toBe(false);
    expect(validateEmployerDiscoveryManifest('{ bad json').valid).toBe(false);
    expect(validateEmployerDiscoveryManifest({ schemaVersion: 2, entries: [] }).valid).toBe(false);

    const badEntries = validateEmployerDiscoveryManifest({
      schemaVersion: 1,
      entries: [
        {
          provider: 'not_a_real_ats',
          boardId: 'foo',
          organization: 'Bad ATS Corp',
          evidenceUrl: 'https://example.com/careers',
        },
        {
          provider: 'greenhouse',
          boardId: '',
          organization: 'Missing Board Corp',
          evidenceUrl: 'https://example.com/careers',
        },
        {
          provider: 'lever',
          boardId: 'localtest',
          organization: 'Localhost Corp',
          evidenceUrl: 'http://127.0.0.1:8080/jobs',
        },
      ],
    });
    expect(badEntries.valid).toBe(false);
    expect(badEntries.errors.length).toBe(3);

    const forcedUnapproved = validateEmployerDiscoveryManifest({
      schemaVersion: 1,
      entries: [
        {
          provider: 'greenhouse',
          boardId: 'sampleco',
          organization: 'Sample Co',
          evidenceUrl: 'https://boards.greenhouse.io/sampleco',
          ownerApproved: true,
        },
      ],
    });
    expect(forcedUnapproved.valid).toBe(true);
    expect(forcedUnapproved.manifest?.entries[0].ownerApproved).toBe(false);
    expect(forcedUnapproved.warnings.length).toBeGreaterThanOrEqual(1);
  });

  it('3. eliminates TS/JSON duplication and keeps employer-ats-discovery strictly client-safe', () => {
    expect(DISCOVERED_EMPLOYER_CANDIDATES.length).toBe(DISCOVERED_MANIFEST_ENTRIES.length);
    expect(DISCOVERED_ATS_CANDIDATES_STATIC.length).toBe(DISCOVERED_EMPLOYER_CANDIDATES.length);
    expect(DISCOVERED_ATS_CANDIDATES_STATIC.map((c) => c.id)).toEqual(
      DISCOVERED_EMPLOYER_CANDIDATES.map((c) => c.id)
    );

    const discoveryModuleSource = fs.readFileSync(
      path.join(process.cwd(), 'lib', 'ingestion', 'employer-ats-discovery.ts'),
      'utf8'
    );
    expect(discoveryModuleSource).not.toMatch(/from\s+['"]node:/);
    expect(discoveryModuleSource).not.toMatch(/secure-external-fetch/);
  });

  it('4. does not fabricate verification dates or job counts for unverified ATS boards', () => {
    const unverified = createAtsBoardCandidate({
      provider: 'greenhouse',
      boardId: 'unverifiedboard',
      organization: 'Unverified Board Inc',
      careersUrl: 'https://example.com/careers',
      geographicScope: 'Pan-India',
      roleTracksSummary: 'SWE Intern, New Grad',
    });

    expect(unverified.liveVerifiedSnapshot).toBeUndefined();
    expect(unverified.lastSuccessfulApiVerificationAt).toBeNull();
    expect(unverified.verificationOutcome).toBe('not_run');
    expect(unverified.discoveryLifecycleState).toBe('ownership_confirmed_unverified_api');
    expect(unverified.onboardingNotes).toContain('Pending live ATS smoke verification');
    expect(unverified.onboardingNotes).not.toContain('2026-12-15');
    expect(unverified.permissionStatus).toBe('prohibited_or_unverified');
    expect(unverified.ownerApproved).toBe(false);
    expect(unverified.starterActivationRecommended).toBe(false);

    const withSnapshot = createAtsBoardCandidate({
      provider: 'ashby',
      boardId: 'verifiedboard',
      organization: 'Verified Snapshot Corp',
      careersUrl: 'https://example.org/careers',
      geographicScope: 'Pan-India',
      roleTracksSummary: 'Internships',
      totalOpenJobs: 24,
      indiaRelevantJobs: 5,
    });
    expect(withSnapshot.liveVerifiedSnapshot).toEqual({
      verifiedOn: '2026-12-15',
      totalOpenJobs: 24,
      indiaRelevantJobs: 5,
    });
    expect(withSnapshot.lastSuccessfulApiVerificationAt).toBe('2026-12-15T00:00:00Z');
    expect(withSnapshot.verificationOutcome).toBe('passed_with_openings');
  });

  it('5. merges discovered leads into MASTER_SOURCE_CANDIDATES without expanding the 10-source starter batch', () => {
    expect(STARTER_ATS_ACTIVATION_CANDIDATES.length).toBe(10);

    const idsInMaster = new Set(MASTER_SOURCE_CANDIDATES.map((c) => c.id));
    expect(idsInMaster.size).toBe(MASTER_SOURCE_CANDIDATES.length);

    let matchedDiscoveredCount = 0;
    for (const cand of DISCOVERED_EMPLOYER_CANDIDATES) {
      if (idsInMaster.has(cand.id)) {
        matchedDiscoveredCount += 1;
        const found = MASTER_SOURCE_CANDIDATES.find((m) => m.id === cand.id)!;
        expect(found.permissionStatus).toBe('prohibited_or_unverified');
        expect(found.ownerApproved).toBe(false);
        expect(found.automationEligible).toBe(false);
        expect(found.starterActivationRecommended).toBe(false);
      }
    }
    expect(matchedDiscoveredCount).toBeGreaterThanOrEqual(45);
  });

  it('6. tracks supported automated ATS connectors separately from unsupported providers with explicit reasons', () => {
    for (const p of SUPPORTED_AUTOMATED_ATS_PROVIDERS) {
      expect(isSupportedAutomatedAtsProvider(p)).toBe(true);
    }
    for (const p of UNSUPPORTED_ATS_PROVIDERS) {
      expect(isSupportedAutomatedAtsProvider(p)).toBe(false);
    }
    expect(ALL_ATS_PROVIDER_SLUGS.length).toBe(
      SUPPORTED_AUTOMATED_ATS_PROVIDERS.length + UNSUPPORTED_ATS_PROVIDERS.length
    );

    const workdayLead = DISCOVERED_EMPLOYER_CANDIDATES.find(
      (c) => c.atsProviderName === 'workday'
    );
    expect(workdayLead).toBeDefined();
    expect(workdayLead!.automationEligible).toBe(false);
    expect(workdayLead!.recommendedConnectorType).toBe('manual_and_org_submission');
    expect(workdayLead!.discoveryLifecycleState).toBe('unsupported_provider');
    expect(workdayLead!.unsupportedProviderReason).toBeTruthy();

    const customLead = DISCOVERED_EMPLOYER_CANDIDATES.find(
      (c) => c.atsProviderName === 'custom_portal'
    );
    expect(customLead).toBeDefined();
    expect(customLead!.endpointConfidence).toBe('homepage_only_unresolved');
    expect(customLead!.discoveryLifecycleState).toBe('discovered_endpoint_unresolved');
  });

  it('7. deduplicates across keys, preserves separate graduate boards like zyngaearlycareers, and records ATS migrations', () => {
    const baseMainZynga = createDiscoveredAtsCandidate({
      provider: 'greenhouse',
      boardId: 'zynga',
      organization: 'Zynga',
      careersUrl: 'https://www.zynga.com/careers',
      evidenceUrl: 'https://boards.greenhouse.io/zynga',
    });

    const gradZynga = createDiscoveredAtsCandidate({
      provider: 'greenhouse',
      boardId: 'zyngaearlycareers',
      organization: 'Zynga Early Careers',
      careersUrl: 'https://www.zynga.com/careers',
      evidenceUrl: 'https://job-boards.greenhouse.io/zyngaearlycareers',
    });

    const aliasDuplicate = createDiscoveredAtsCandidate({
      provider: 'greenhouse',
      boardId: 'zynga',
      organization: 'Zynga India Pvt. Ltd.',
      aliases: ['Zynga'],
      careersUrl: 'https://www.zynga.com/india-careers',
      evidenceUrl: 'https://boards.greenhouse.io/zynga',
    });

    const leverOriginal = createDiscoveredAtsCandidate({
      provider: 'lever',
      boardId: 'acmecorp',
      organization: 'Acme Technologies',
      careersUrl: 'https://acme.example.com/careers',
      evidenceUrl: 'https://jobs.lever.co/acmecorp',
    });

    const migratedGreenhouse = createDiscoveredAtsCandidate({
      provider: 'greenhouse',
      boardId: 'acmecorp-gh',
      organization: 'Acme Corp',
      aliases: ['Acme Technologies'],
      careersUrl: 'https://acme.example.com/careers',
      evidenceUrl: 'https://boards.greenhouse.io/acmecorp-gh',
    });

    const dedupResult = deduplicateDiscoveryCandidates(
      [gradZynga, aliasDuplicate, migratedGreenhouse],
      [baseMainZynga, leverOriginal]
    );

    const keptIds = dedupResult.uniqueCandidates.map((c) => c.id);
    expect(keptIds).toContain(gradZynga.id);
    expect(keptIds).toContain(migratedGreenhouse.id);
    expect(dedupResult.duplicatesRemoved.length).toBe(1);
    expect(dedupResult.duplicatesRemoved[0].droppedCandidateId).toBe(aliasDuplicate.id);

    const keptMigrated = dedupResult.uniqueCandidates.find(
      (c) => c.id === migratedGreenhouse.id
    )!;
    expect(keptMigrated.migrationNotes?.length).toBeGreaterThanOrEqual(1);
  });

  it('8. classifies all 6 granular India geographic eligibility tiers accurately and keeps bare Remote excluded', () => {
    expect(
      evaluateAtsGeographicEligibility({
        primaryLocation: 'Bengaluru, Karnataka, India',
      }).granularIndiaRelevance
    ).toBe('india_based');

    expect(
      evaluateAtsGeographicEligibility({
        primaryLocation: 'Remote - India',
      }).granularIndiaRelevance
    ).toBe('remote_india');

    expect(
      evaluateAtsGeographicEligibility({
        primaryLocation: 'Worldwide (Remote)',
        title: 'Backend Engineer',
        descriptionText: 'Fully distributed team open to worldwide applicants without US-only residency restrictions.',
      }).granularIndiaRelevance
    ).toBe('global_remote_india_eligible');

    expect(
      evaluateAtsGeographicEligibility({
        primaryLocation: 'London, United Kingdom',
        descriptionText: 'International relocation and visa sponsorship provided for Indian graduates.',
      }).granularIndiaRelevance
    ).toBe('international_india_eligible');

    const bareRemote = evaluateAtsGeographicEligibility({
      primaryLocation: 'Remote',
    });
    expect(bareRemote.granularIndiaRelevance).toBe('geographic_eligibility_unknown');
    expect(bareRemote.status).toBe('geographic_uncertain');

    expect(
      evaluateAtsGeographicEligibility({
        primaryLocation: 'San Francisco, CA',
        descriptionText: 'Must be authorized to work in the United States without sponsorship.',
      }).granularIndiaRelevance
    ).toBe('not_india_relevant');
  });

  it('9. excludes roles above the 24-month experience limit while allowing explicitly early-career Graduate titles', () => {
    const fresherGrad = analyzeAtsPosting({
      title: 'Graduate Software Engineer - University Grad',
      primaryLocation: 'Bengaluru, India',
      descriptionText: 'Open to 2026 B.Tech graduates and freshers with 0 years of experience.',
    });
    expect(fresherGrad.eligibleForStudentStaging).toBe(true);
    expect(fresherGrad.audienceRelevance).toBe('new_grad');

    const experiencedAssociate = analyzeAtsPosting({
      title: 'Associate Product Manager',
      primaryLocation: 'Bengaluru, India',
      descriptionText: 'Requirements: 3+ years of prior product management experience required.',
    });
    expect(experiencedAssociate.eligibleForStudentStaging).toBe(false);
    expect(experiencedAssociate.recommendedModerationAction).toBe('exclude_experienced');

    const experiencedGraduate = analyzeAtsPosting({
      title: 'Graduate Operations Analyst',
      primaryLocation: 'Hyderabad, India',
      descriptionText: 'Minimum 2 years of industry experience required in supply chain.',
    });
    // Owner-approved early-career scope permits a verified minimum of 24 months.
    expect(experiencedGraduate.eligibleForStudentStaging).toBe(true);
    expect(experiencedGraduate.minExperienceMonths).toBe(24);
    expect(experiencedGraduate.maxExperienceMonths).toBeNull();
    expect(experiencedGraduate.audienceRelevance).toBe('early_career_experience_required');
    expect(experiencedGraduate.explicitlyAcceptsFreshers).toBe(false);

    const experiencedJunior = analyzeAtsPosting({
      title: 'Junior Data Engineer',
      primaryLocation: 'Remote - India',
      descriptionText: 'Requires at least 3 years experience building data pipelines.',
    });
    expect(experiencedJunior.eligibleForStudentStaging).toBe(false);
  });

  it('10. runs verifier offline mode with zero HTTP calls and zero Firestore writes', async () => {
    let fetchCalls = 0;
    const transport: PinnedHttpTransportFn = async () => {
      fetchCalls += 1;
      return makeMockResponse({ statusCode: 200, body: '{"jobs":[]}' });
    };

    const report = await verifyDiscoveredEmployerSources({
      verifyLive: false,
      transport,
      dnsResolver: makeMockDns(),
    });

    expect(fetchCalls).toBe(0);
    expect(report.mode).toBe('offline_manifest_check');
    expect(report.counts.liveHttpRequestsIssued).toBe(0);
    expect(report.firestoreWritesPerformed).toBe(0);
    expect(report.items.length).toBeGreaterThanOrEqual(50);
  });

  it('11. enforces strict batchSize <= 25 and concurrency <= 2 bounds', async () => {
    const candidates = Array.from({ length: 30 }, (_, i) =>
      createDiscoveredAtsCandidate({
        provider: 'greenhouse',
        boardId: `company${i}`,
        organization: `Company ${i}`,
        careersUrl: `https://company${i}.example.com/careers`,
        evidenceUrl: `https://boards.greenhouse.io/company${i}`,
      })
    );

    const transport: PinnedHttpTransportFn = async () =>
      makeMockResponse({ statusCode: 200, body: JSON.stringify({ jobs: [] }) });

    const report = await verifyDiscoveredEmployerSources({
      candidates,
      verifyLive: true,
      batchSize: 100, // deliberately excessive
      concurrency: 10, // deliberately excessive
      maxRequests: 50,
      transport,
      dnsResolver: makeMockDns(),
      sleepFn: async () => undefined,
    });

    expect(report.bounds.batchSize).toBe(25);
    expect(report.bounds.concurrency).toBe(2);
    expect(report.counts.processedInBatch).toBe(25);
    expect(report.counts.deferredAfterBatchCapOrStop).toBe(5);
  });

  it('12. retries transient HTTP 429 honoring Retry-After and succeeds without auto-approving', async () => {
    const candidate = createDiscoveredAtsCandidate({
      provider: 'greenhouse',
      boardId: 'retryco',
      organization: 'Retry Co',
      careersUrl: 'https://retryco.example.com/careers',
      evidenceUrl: 'https://boards.greenhouse.io/retryco',
    });

    const sleepCalls: number[] = [];
    let attempt = 0;
    const transport: PinnedHttpTransportFn = async () => {
      attempt += 1;
      if (attempt === 1) {
        return makeMockResponse({
          statusCode: 429,
          body: '{"error":"rate limited"}',
          headers: { 'retry-after': '2' },
        });
      }
      return makeMockResponse({
        statusCode: 200,
        body: JSON.stringify({
          jobs: [
            { title: 'Software Engineer Intern', location: { name: 'Bengaluru, India' } },
            { title: 'Senior Director', location: { name: 'New York, US' } },
          ],
        }),
      });
    };

    const report = await verifyDiscoveredEmployerSources({
      candidates: [candidate],
      verifyLive: true,
      maxRetriesOnTransient: 2,
      transport,
      dnsResolver: makeMockDns(),
      sleepFn: async (ms) => {
        sleepCalls.push(ms);
      },
      jitterFn: () => 0,
    });

    expect(sleepCalls.length).toBe(1);
    expect(sleepCalls[0]).toBeGreaterThanOrEqual(2000);
    expect(report.items[0].attempts).toBe(2);
    expect(report.items[0].verificationOutcome).toBe('passed_with_openings');
    expect(report.items[0].totalOpenJobs).toBe(2);
    expect(report.items[0].indiaRelevantJobs).toBe(1);
    expect(report.items[0].permissionStatus).toBe('prohibited_or_unverified');
    expect(report.items[0].ownerApproved).toBe(false);
  });

  it('13. uses exponential backoff on repeated transient HTTP 503 responses', async () => {
    const candidate = createDiscoveredAtsCandidate({
      provider: 'lever',
      boardId: 'backoffco',
      organization: 'Backoff Co',
      careersUrl: 'https://backoff.example.com/careers',
      evidenceUrl: 'https://jobs.lever.co/backoffco',
    });

    const sleepCalls: number[] = [];
    let attempt = 0;
    const transport: PinnedHttpTransportFn = async () => {
      attempt += 1;
      if (attempt < 3) {
        return makeMockResponse({ statusCode: 503, body: 'Service Unavailable' });
      }
      return makeMockResponse({
        statusCode: 200,
        body: JSON.stringify([
          {
            text: 'Graduate Engineer',
            categories: { location: 'Hyderabad, India', allLocations: ['Hyderabad, India'] },
          },
        ]),
      });
    };

    const report = await verifyDiscoveredEmployerSources({
      candidates: [candidate],
      verifyLive: true,
      maxRetriesOnTransient: 2,
      transport,
      dnsResolver: makeMockDns(),
      sleepFn: async (ms) => {
        sleepCalls.push(ms);
      },
      jitterFn: () => 0,
    });

    expect(sleepCalls).toEqual([300, 600]);
    expect(report.items[0].verificationOutcome).toBe('passed_with_openings');
    expect(report.items[0].indiaRelevantJobs).toBe(1);
  });

  it('14. stops batch early when repeated upstream 403/429 responses occur', async () => {
    const candidates = Array.from({ length: 5 }, (_, i) =>
      createDiscoveredAtsCandidate({
        provider: 'greenhouse',
        boardId: `blocked${i}`,
        organization: `Blocked ${i}`,
        careersUrl: `https://blocked${i}.example.com/careers`,
        evidenceUrl: `https://boards.greenhouse.io/blocked${i}`,
      })
    );

    const transport: PinnedHttpTransportFn = async () =>
      makeMockResponse({ statusCode: 403, body: 'Forbidden' });

    const report = await verifyDiscoveredEmployerSources({
      candidates,
      verifyLive: true,
      concurrency: 1,
      repeatedBlockThreshold: 2,
      transport,
      dnsResolver: makeMockDns(),
      sleepFn: async () => undefined,
    });

    expect(report.stoppedEarlyReason).toMatch(/403\/429/);
    expect(report.counts.liveHttpRequestsIssued).toBe(2);
    expect(report.items[2].verificationOutcome).toBe('not_run');
    expect(report.items[2].discoveryLifecycleState).toBe('temporarily_unavailable');
  });

  it('15. never retries permanently restricted sources or HTTP 401/403 responses', async () => {
    const restricted = createDiscoveredAtsCandidate({
      provider: 'greenhouse',
      boardId: 'restrictedco',
      organization: 'Restricted Co',
      careersUrl: 'https://restricted.example.com/careers',
      evidenceUrl: 'https://boards.greenhouse.io/restrictedco',
      discoveryLifecycleState: 'restricted_or_prohibited',
    });
    const forbidden = createDiscoveredAtsCandidate({
      provider: 'ashby',
      boardId: 'forbiddenco',
      organization: 'Forbidden Co',
      careersUrl: 'https://forbidden.example.com/careers',
      evidenceUrl: 'https://jobs.ashbyhq.com/forbiddenco',
    });

    let calls = 0;
    const transport: PinnedHttpTransportFn = async () => {
      calls += 1;
      return makeMockResponse({ statusCode: 401, body: 'Unauthorized' });
    };

    const report = await verifyDiscoveredEmployerSources({
      candidates: [restricted, forbidden],
      verifyLive: true,
      concurrency: 1,
      maxRetriesOnTransient: 3,
      repeatedBlockThreshold: 5,
      transport,
      dnsResolver: makeMockDns(),
      sleepFn: async () => undefined,
    });

    expect(calls).toBe(1); // zero calls for restricted, single attempt (no retries) for 401
    expect(report.items[0].attempts).toBe(0);
    expect(report.items[1].attempts).toBe(1);
    expect(report.items[1].verificationOutcome).toBe('failed_blocked_403_429');
  });

  it('16. rejects HTTP 200 HTML pages returned by JSON ATS endpoints as failed_html_unexpected', async () => {
    const candidate = createDiscoveredAtsCandidate({
      provider: 'greenhouse',
      boardId: 'htmlparked',
      organization: 'HTML Parked Co',
      careersUrl: 'https://htmlparked.example.com/careers',
      evidenceUrl: 'https://boards.greenhouse.io/htmlparked',
    });

    const transport: PinnedHttpTransportFn = async () =>
      makeMockResponse({
        statusCode: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        body: '<!doctype html><html><body>Not found</body></html>',
      });

    const report = await verifyDiscoveredEmployerSources({
      candidates: [candidate],
      verifyLive: true,
      transport,
      dnsResolver: makeMockDns(),
    });

    expect(report.items[0].verificationOutcome).toBe('failed_html_unexpected');
    expect(report.items[0].apiSmokeTest).toBe('failed');
    expect(report.items[0].discoveryLifecycleState).toBe('api_smoke_failed');
  });

  it('17. distinguishes valid empty ATS JSON boards (passed_empty_board) from malformed JSON payloads', async () => {
    const emptyCo = createDiscoveredAtsCandidate({
      provider: 'ashby',
      boardId: 'emptyashby',
      organization: 'Empty Ashby Co',
      careersUrl: 'https://emptyashby.example.com/careers',
      evidenceUrl: 'https://jobs.ashbyhq.com/emptyashby',
    });
    const badJsonCo = createDiscoveredAtsCandidate({
      provider: 'greenhouse',
      boardId: 'badgh',
      organization: 'Bad GH Co',
      careersUrl: 'https://badgh.example.com/careers',
      evidenceUrl: 'https://boards.greenhouse.io/badgh',
    });

    const transport: PinnedHttpTransportFn = async (req) => {
      if (req.url.pathname.includes('emptyashby')) {
        return makeMockResponse({ statusCode: 200, body: JSON.stringify({ jobs: [] }) });
      }
      return makeMockResponse({ statusCode: 200, body: JSON.stringify({ notJobs: true }) });
    };

    const report = await verifyDiscoveredEmployerSources({
      candidates: [emptyCo, badJsonCo],
      verifyLive: true,
      transport,
      dnsResolver: makeMockDns(),
    });

    expect(report.items[0].verificationOutcome).toBe('passed_empty_board');
    expect(report.items[0].totalOpenJobs).toBe(0);
    expect(report.items[0].apiSmokeTest).toBe('passed');

    expect(report.items[1].verificationOutcome).toBe('failed_invalid_payload');
    expect(report.items[1].apiSmokeTest).toBe('failed');
  });

  it('18. supports incremental checkpoint save & resume across multiple bounded batches', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eligibleiq-disc-ckpt-'));
    const ckptPath = path.join(tmpDir, 'checkpoint.json');

    try {
      const candidates = ['one', 'two', 'three'].map((slug) =>
        createDiscoveredAtsCandidate({
          provider: 'greenhouse',
          boardId: slug,
          organization: `Org ${slug}`,
          careersUrl: `https://${slug}.example.com/careers`,
          evidenceUrl: `https://boards.greenhouse.io/${slug}`,
        })
      );

      const transport: PinnedHttpTransportFn = async () =>
        makeMockResponse({ statusCode: 200, body: JSON.stringify({ jobs: [] }) });

      const firstRun = await verifyDiscoveredEmployerSources({
        candidates,
        verifyLive: true,
        batchSize: 2,
        checkpointPath: ckptPath,
        resumeFromCheckpoint: false,
        transport,
        dnsResolver: makeMockDns(),
      });
      expect(firstRun.counts.processedInBatch).toBe(2);
      expect(firstRun.counts.deferredAfterBatchCapOrStop).toBe(1);

      const secondRun = await verifyDiscoveredEmployerSources({
        candidates,
        verifyLive: true,
        batchSize: 2,
        checkpointPath: ckptPath,
        resumeFromCheckpoint: true,
        transport,
        dnsResolver: makeMockDns(),
      });
      expect(secondRun.counts.skippedByCheckpoint).toBe(2);
      expect(secondRun.counts.processedInBatch).toBe(1);
      expect(secondRun.items[0].atsBoardId).toBe('three');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('19. exports CSV safely and neutralizes formula injection prefixes', async () => {
    const formulaCand = createDiscoveredAtsCandidate({
      provider: 'greenhouse',
      boardId: 'formulaco',
      organization: '=CMD("calc") Co',
      careersUrl: 'https://formulaco.example.com/careers',
      evidenceUrl: 'https://boards.greenhouse.io/formulaco',
    });
    const report = await verifyDiscoveredEmployerSources({
      candidates: [formulaCand],
      verifyLive: false,
    });
    const csv = formatDiscoveryVerificationReportAsCsv(report);
    expect(csv).toContain(`"'=CMD(""calc"") Co"`);
  });

  it('20. parses verify-discovered-sources CLI flags accurately', () => {
    const parsed = parseCatalogueCliArgs([
      'verify-discovered-sources',
      '--email=sharshitsingh007@gmail.com',
      '--verify-live',
      '--provider=greenhouse',
      '--segment=indian_startups_and_tech',
      '--only-india-relevant',
      '--batch-size=10',
      '--max-requests=20',
      '--checkpoint=tmp/ckpt.json',
      '--resume',
      '--out=tmp/out.json',
      '--csv-out=tmp/out.csv',
    ]);

    expect(parsed.operation).toBe('verify-discovered-sources');
    expect(parsed.verifyLive).toBe(true);
    expect(parsed.provider).toBe('greenhouse');
    expect(parsed.segment).toBe('indian_startups_and_tech');
    expect(parsed.onlyIndiaRelevant).toBe(true);
    expect(parsed.batchSize).toBe(10);
    expect(parsed.maxRequests).toBe(20);
    expect(parsed.checkpoint).toBe('tmp/ckpt.json');
    expect(parsed.resumeCheckpoint).toBe(true);
    expect(parsed.out).toBe('tmp/out.json');
    expect(parsed.csvOut).toBe('tmp/out.csv');
  });

  it('21. executes runVerifyDiscoveredSourcesOperation cleanly in offline mode and saves JSON + CSV reports with zero Firestore writes', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eligibleiq-cli-disc-'));
    const outJson = path.join(tmpDir, 'report.json');
    const outCsv = path.join(tmpDir, 'report.csv');

    try {
      const parsed = parseCatalogueCliArgs([
        'verify-discovered-sources',
        '--provider=workday',
        `--out=${outJson}`,
        `--csv-out=${outCsv}`,
      ]);
      const report = await runVerifyDiscoveredSourcesOperation(parsed);

      expect(report.mode).toBe('offline_manifest_check');
      expect(report.firestoreWritesPerformed).toBe(0);
      expect(report.counts.liveHttpRequestsIssued).toBe(0);
      expect(report.counts.unsupportedProviderCount).toBeGreaterThanOrEqual(3);
      expect(fs.existsSync(outJson)).toBe(true);
      expect(fs.existsSync(outCsv)).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('22. computes honest separated Admin summary metrics and returns null live Firestore metrics when unavailable', () => {
    const offlineSummary = computeMasterLibraryCoverageSummary([], {
      sourcesAvailable: false,
    });
    expect(offlineSummary.totalCandidates).toBe(MASTER_SOURCE_CANDIDATES.length);
    expect(offlineSummary.newlyDiscoveredCount).toBeGreaterThanOrEqual(45);
    expect(offlineSummary.previouslyCataloguedCount).toBeGreaterThanOrEqual(90);
    expect(offlineSummary.supportedAtsConnectorsCount).toBeGreaterThan(
      offlineSummary.unsupportedProviderCount
    );
    expect(offlineSummary.unsupportedProviderCount).toBeGreaterThan(0);
    expect(offlineSummary.permissionApprovedCount).toBeNull();
    expect(offlineSummary.activeSourcesCount).toBeNull();

    const availableEmptySummary = computeMasterLibraryCoverageSummary([], {
      sourcesAvailable: true,
    });
    expect(availableEmptySummary.permissionApprovedCount).toBe(0);
    expect(availableEmptySummary.activeSourcesCount).toBe(0);
  });

  it('23. supports segment/provider/India/lifecycle filtering and client-side pagination in AdminSourceLibraryPanel helpers', () => {
    const filteredWorkday = filterMasterLibraryCandidates(MASTER_SOURCE_CANDIDATES, [], false, {
      groupFilter: 'all',
      segmentFilter: 'all',
      providerFilter: 'workday',
      indiaRelevanceFilter: 'all',
      lifecycleFilter: 'all',
      categoryFilter: 'all',
      orgTypeFilter: 'all',
      geoFilter: 'all',
      methodFilter: 'all',
      statusFilter: 'all',
      search: '',
    });
    expect(filteredWorkday.length).toBeGreaterThanOrEqual(3);
    expect(
      filteredWorkday.every(({ candidate }) => candidate.atsProviderName === 'workday')
    ).toBe(true);

    const paged = paginateLibraryCandidates(MASTER_SOURCE_CANDIDATES, 2, 24);
    expect(paged.page).toBe(2);
    expect(paged.items.length).toBe(24);
    expect(paged.startIndex).toBe(24);
    expect(paged.totalPages).toBeGreaterThanOrEqual(5);
  });

  it('24. enforces clean Admin UI copy without em dashes and preserves Draft / Pending Verification onboarding buttons', () => {
    const uiSource = fs.readFileSync(
      path.join(process.cwd(), 'components', 'AdminSourceLibraryPanel.tsx'),
      'utf8'
    );
    expect(uiSource).not.toMatch(/—|–/);
    expect(uiSource).toContain('Onboard as Draft');
    expect(uiSource).toContain('Submit for Verification');
    expect(uiSource).not.toContain('fetch(');
  });

  it('25. evaluates lightweight ATS listing promises across granular India relevance levels cleanly', () => {
    const campusIndia = evaluateLightweightAtsListingPromising({
      title: 'Software Engineering Intern',
      primaryLocation: 'Pune, India',
    });
    expect(campusIndia.promising).toBe(true);
    expect(campusIndia.granularIndiaRelevance).toBe('india_based');

    const bareRemoteListing = evaluateLightweightAtsListingPromising({
      title: 'Graduate Product Analyst',
      primaryLocation: 'Remote',
      isRemoteHint: true,
    });
    expect(bareRemoteListing.promising).toBe(false);
    expect(bareRemoteListing.granularIndiaRelevance).toBe('geographic_eligibility_unknown');
  });
});
