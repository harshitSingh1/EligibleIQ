/**
 * EligibleIQ — C02.03B.01 Production Candidate Quality, Intelligent Moderation & Incremental Ingestion Tests
 *
 * Covers:
 *  1. Experienced/senior rejection (AI Research Engineer, Performance Engineer, Data Scientist - Evaluations, Enterprise Sales Specialist)
 *  2. Geographic uncertainty holding (Machine Learning Research Engineer US -> held as geographic_eligibility_uncertain)
 *  3. Explicit fresher/intern/0-2y positive matching & eligibility evidence excerpts
 *  4. Employer alias canonicalization (Rubrik Job Board -> Rubrik, Fam (FamPay) -> FamPay)
 *  5. Availability vs deadline honesty (open_deadline_unspecified vs verified_open, zero fabrication)
 *  6. Incomplete Greenhouse detail deferral (incomplete_title_summary_only held out of ready_for_approval + queued & enriched on next run)
 *  7. chg_* material-change classification (material_change_requires_review, NEVER duplicate)
 *  8. Noise-tolerant detectMaterialProposalChanges (formatting/whitespace/punctuation noise vs real updates)
 *  9. Approving chg_* updates /opportunities/{id} + /publicOpportunities/{id} + /adminAuditLogs in place
 * 10. Incremental continuation queue (pendingBatchExternalIds drains across bounded runs, skips 304 while pending remain)
 * 11. Closure safety (cls_* blocked whenever deferredBatchExternalIds or deferredEnrichmentExternalIds remain; allowed on full HTTP 200 drain)
 * 12. Transient retry/backoff/jitter honoring Retry-After + Meesho 20000ms default timeout
 * 13. Source permission governance (HTTP 200 without docs/terms NEVER upgrades to explicit_api_terms; audit & pause non-compliant)
 * 14. UTF-8 BOM tolerance in parseJsonWithOptionalBom, parsePortableCandidatesContent, and CSV export
 * 15. auditOrReconcileStagingServer dry-run vs non-destructive normalization & noisy chg_* superseding
 * 16. All 10 truthful run metrics persisted accurately in DurableIngestionRunRecord
 */

import { describe, expect, it } from 'bun:test';
import type { Firestore } from 'firebase-admin/firestore';
import {
  analyzeAtsOpportunityRelevance,
  analyzeAtsPosting,
} from '@/lib/ingestion/ats-eligibility-and-relevance';
import { canonicalizeEmployerName } from '@/lib/ingestion/normalization';
import {
  globalConnectorRegistry,
  type ConnectorSecureFetcherFn,
} from '@/lib/ingestion/connectors/connector-registry';
import { GreenhouseJobBoardConnector } from '@/lib/ingestion/connectors/greenhouse-connector';
import { LeverJobBoardConnector } from '@/lib/ingestion/connectors/lever-connector';
import {
  MASTER_SOURCE_CANDIDATES,
} from '@/lib/ingestion/master-source-library';
import {
  FIRESTORE_INGESTION_CHECKPOINTS_COLLECTION,
  FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION,
  FIRESTORE_INGESTION_STAGING_COLLECTION,
  FIRESTORE_SOURCES_COLLECTION,
  listStagingItemsFromFirestore,
  computeDeterministicIngestionIdentity,
  computeDeterministicStagingId,
  type DurableIngestionCheckpoint,
  type DurableRawRecordDocument,
  type DurableIngestionStagingItem,
  type DurableSourceDocument,
} from '@/lib/ingestion/durable-firestore-store';
import {
  detectMaterialProposalChanges,
  reviewAndPublishStagingItemServer,
  runDurableIngestionBatch,
} from '@/lib/ingestion/durable-ingestion-orchestrator';
import {
  auditSourcePermissionComplianceServer,
  evaluateSourceGovernance,
} from '@/lib/ingestion/durable-source-governance';
import {
  auditOrReconcileStagingServer,
  buildBulkReviewReport,
  formatBulkReviewReportAsCsv,
  parseJsonWithOptionalBom,
  parsePortableCandidatesContent,
  publishApprovedCandidatesServer,
} from '@/lib/catalogue/bulk-import-and-review';
import { loadAdminOpportunityCatalogue } from '@/lib/catalogue/server';
import { loadAtsPublicationGates } from '@/lib/ingestion/ats-publication-gate';
import { assessStagingItemOnServer, FIRESTORE_EVIDENCE_VERIFICATION_COLLECTION } from '@/lib/ingestion/evidence-assessment-service';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import type { SourceRegistryRecord } from '@/lib/ingestion/source-registry';
import type { OpportunityRecord } from '@/lib/opportunities-data';
import { parseCatalogueCliArgs, SUPPORTED_CLI_OPERATIONS } from '../../../scripts/catalogue-operations';

function createMockFirestore(initialEntries: Array<[string, Record<string, unknown>]> = []) {
  const store = new Map<string, Record<string, unknown>>(
    initialEntries.map(([k, v]) => [k, structuredClone(v)])
  );

  const makeSnap = (
    colName: string,
    filters: Array<(d: Record<string, unknown>) => boolean> = [],
    max?: number
  ) => {
    let entries = Array.from(store.entries()).filter(([k, v]) => {
      if (!k.startsWith(`${colName}/`)) return false;
      const rest = k.slice(colName.length + 1);
      if (rest.includes('/')) return false;
      return filters.every((fn) => fn(v));
    });
    if (typeof max === 'number') entries = entries.slice(0, max);
    return {
      empty: entries.length === 0,
      size: entries.length,
      docs: entries.map(([k, v]) => ({
        id: k.slice(colName.length + 1),
        ref: { path: k },
        data: () => structuredClone(v),
      })),
    };
  };

  const makeDocRef = (path: string): any => ({
    id: path.split('/').pop()!,
    path,
    get: async () => {
      const val = store.get(path);
      return {
        id: path.split('/').pop()!,
        exists: val !== undefined,
        ref: { path },
        data: () => (val !== undefined ? structuredClone(val) : undefined),
      };
    },
    set: async (data: Record<string, unknown>, opts?: { merge?: boolean }) => {
      if (opts?.merge && store.has(path)) {
        store.set(path, { ...structuredClone(store.get(path)!), ...structuredClone(data) });
      } else {
        store.set(path, structuredClone(data));
      }
    },
    update: async (data: Record<string, unknown>) => {
      const prev = store.get(path) || {};
      store.set(path, { ...structuredClone(prev), ...structuredClone(data) });
    },
    create: async (data: Record<string, unknown>) => {
      if (store.has(path)) {
        const err = new Error(`Document already exists: ${path}`) as Error & { code?: number };
        err.code = 6;
        throw err;
      }
      store.set(path, structuredClone(data));
    },
    delete: async () => {
      store.delete(path);
    },
  });

  const makeQuery = (
    colName: string,
    filters: Array<(d: Record<string, unknown>) => boolean> = [],
    max?: number
  ): any => ({
    where: (field: string, op: string, value: unknown) => {
      const next = [...filters];
      if (op === '==') next.push((d) => d[field] === value);
      if (op === 'in' && Array.isArray(value)) next.push((d) => value.includes(d[field]));
      return makeQuery(colName, next, max);
    },
    orderBy: () => makeQuery(colName, filters, max),
    limit: (n: number) => makeQuery(colName, filters, n),
    get: async () => makeSnap(colName, filters, max),
  });

  const db = {
    collection: (colName: string) => ({
      doc: (id?: string) => {
        const docId = id || `auto-${Math.random().toString(36).slice(2, 10)}`;
        return makeDocRef(`${colName}/${docId}`);
      },
      where: (field: string, op: string, value: unknown) =>
        makeQuery(colName, []).where(field, op, value),
      orderBy: () => makeQuery(colName, []),
      limit: (n: number) => makeQuery(colName, [], n),
      get: async () => makeSnap(colName, []),
    }),
    batch: () => {
      const ops: Array<() => Promise<void>> = [];
      const b: any = {
        set: (ref: any, data: Record<string, unknown>, opts?: { merge?: boolean }) => {
          ops.push(() => ref.set(data, opts));
          return b;
        },
        update: (ref: any, data: Record<string, unknown>) => {
          ops.push(() => ref.update(data));
          return b;
        },
        delete: (ref: any) => {
          ops.push(() => ref.delete());
          return b;
        },
        commit: async () => {
          for (const op of ops) await op();
        },
      };
      return b;
    },
    runTransaction: async <T>(fn: (tx: any) => Promise<T>): Promise<T> => {
      const tx = {
        get: async (ref: any) => ref.get(),
        set: (ref: any, data: Record<string, unknown>, opts?: { merge?: boolean }) => {
          if (opts?.merge && store.has(ref.path)) {
            store.set(ref.path, {
              ...structuredClone(store.get(ref.path)!),
              ...structuredClone(data),
            });
          } else {
            store.set(ref.path, structuredClone(data));
          }
          return tx;
        },
        update: (ref: any, data: Record<string, unknown>) => {
          const prev = store.get(ref.path) || {};
          store.set(ref.path, { ...structuredClone(prev), ...structuredClone(data) });
          return tx;
        },
        create: (ref: any, data: Record<string, unknown>) => {
          if (store.has(ref.path)) {
            const err = new Error(`Already exists: ${ref.path}`) as Error & { code?: number };
            err.code = 6;
            throw err;
          }
          store.set(ref.path, structuredClone(data));
          return tx;
        },
        delete: (ref: any) => {
          store.delete(ref.path);
          return tx;
        },
      };
      return fn(tx);
    },
  } as unknown as Firestore;

  return { db, store };
}

const OWNER_ACTOR: VerifiedServerIdentity = {
  uid: 'uid-owner-c02-03b01',
  email: 'sharshitsingh007@gmail.com',
  emailVerified: true,
  displayName: 'EligibleIQ Owner',
  issuedAtSec: Math.floor(Date.now() / 1000) - 60,
  expiresAtSec: Math.floor(Date.now() / 1000) + 3600,
  adminRole: 'super_admin',
  adminRecordId: 'uid-owner-c02-03b01',
  roleStorageAvailable: true,
};

function makeActiveAtsSource(
  overrides: Partial<DurableSourceDocument> & {
    id: string;
    name: string;
    sourceEndpointUrl: string;
    officialWebsiteUrl: string;
    allowedDomains: string[];
    connectorType: 'greenhouse_job_board' | 'lever_job_board' | 'ashby_job_board';
  }
): DurableSourceDocument {
  const now = '2026-12-15T06:00:00.000Z';
  return {
    id: overrides.id,
    name: overrides.name,
    sourceCategory: 'company_careers',
    ingestionMethod: 'official_api',
    officialWebsiteUrl: overrides.officialWebsiteUrl,
    sourceEndpointUrl: overrides.sourceEndpointUrl,
    allowedDomains: overrides.allowedDomains,
    allowedPaths: ['/'],
    countryOrRegionScope: 'Pan-India',
    opportunityCategoriesSupported: ['Jobs', 'Internships'],
    educationLevelsSupported: ['Undergraduate', 'Postgraduate'],
    permissionStatus: overrides.permissionStatus ?? 'explicit_api_terms',
    permissionBasis: 'Official public employer ATS API.',
    robotsTxtStatus: 'permitted',
    termsNotes: 'Public ATS job board API verified by owner.',
    attributionRequirement: 'Link directly to employer posting URL.',
    evidenceUrls: overrides.evidenceUrls ?? [overrides.officialWebsiteUrl, overrides.sourceEndpointUrl],
    officialApiDocsUrl:
      overrides.officialApiDocsUrl !== undefined
        ? overrides.officialApiDocsUrl
        : 'https://developers.greenhouse.io/job-board.html',
    usageTermsUrl:
      overrides.usageTermsUrl !== undefined
        ? overrides.usageTermsUrl
        : 'https://www.greenhouse.io/legal',
    employerRestrictions: 'Read-only job discovery with canonical attribution.',
    permittedAcquisitionScope: 'Public job postings JSON API only.',
    permittedDisplayScope: 'Metadata, eligibility summary, and canonical apply link.',
    permissionReviewedAt: now,
    ownerReviewNotes: 'Verified public ATS job board terms.',
    lifecycleState: overrides.lifecycleState ?? 'Active',
    verificationStatus: overrides.verificationStatus ?? 'verified',
    verifiedBy: 'owner-super-admin',
    verifiedAt: now,
    healthStatus: 'healthy',
    pollingIntervalMinutes: 720,
    rateLimitPerMinute: 30,
    timeoutMs: overrides.timeoutMs ?? 12_000,
    maxRecordsPerRun: overrides.maxRecordsPerRun ?? 25,
    lastRunStatus: 'never_run',
    lastRunAt: null,
    consecutiveFailures: 0,
    createdAt: now,
    updatedAt: now,
    connectorConfig: {
      id: `cfg-${overrides.id}`,
      sourceId: overrides.id,
      connectorType: overrides.connectorType,
      authMode: 'none',
      isEnabled: true,
      endpointUrl: overrides.sourceEndpointUrl,
      httpMethod: 'GET',
      rateLimitPerMinute: 30,
      maxRecordsPerRun: overrides.maxRecordsPerRun ?? 25,
      defaultCategory: 'Jobs',
      defaultSourceType: 'company_careers',
      crawlPolicy: {
        maxDepth: 1,
        maxResponseBytes: 4 * 1024 * 1024,
        requireRobotsTxt: false,
      },
    } as any,
    ...overrides,
  };
}

function makePublishedOpportunity(overrides: Partial<OpportunityRecord> = {}): OpportunityRecord {
  return {
    id: 'opp-sarvam-intern-1',
    title: 'Software Engineering Intern',
    organization: 'Sarvam AI',
    category: 'Internships',
    classification: 'Internship',
    location: 'Bengaluru, Karnataka, India',
    workMode: 'On-site',
    deadline: 'Unspecified',
    deadlineType: 'Deadline unspecified',
    availabilityStatus: 'open_deadline_unspecified',
    applicationCycleType: 'unknown',
    eligibleStages: ['Third Year', 'Final Year'],
    eligibleDegrees: ['B.Tech', 'B.E.'],
    eligibleBatches: [2026, 2027],
    requiredSkills: ['TypeScript', 'Distributed Systems'],
    requiredExam: 'None',
    minExperienceMonths: 0,
    maxExperienceMonths: 0,
    experienceRequirementStatus: 'zero_experience_explicit',
    compensation: 'Rs. 45,000/month',
    compensationType: 'Stipend',
    status: 'published',
    lifecycleState: 'published',
    verificationStatus: 'officially_verified',
    lastChecked: '2026-12-14',
    lastVerifiedAt: '2026-12-14T10:00:00.000Z',
    verifiedBy: OWNER_ACTOR.email!,
    verificationMethod: 'Manual official source verification from governed ingestion',
    verificationNotes: 'Verified live official Ashby job board listing for Sarvam AI.',
    officialUrl: 'https://jobs.ashbyhq.com/sarvam/role-intern-1',
    applicationUrl: 'https://jobs.ashbyhq.com/sarvam/role-intern-1/application',
    sourceName: 'Sarvam AI Ashby Board',
    sourceType: 'Official source',
    summary: 'Open Software Engineering Intern role in Bengaluru for undergraduate engineering students.',
    applicationProcess: 'Submit online application on official Sarvam AI Ashby portal',
    selectionProcess: 'Technical interview',
    sourceConfidence: 0.94,
    eligibilityVerificationStatus: 'verified_from_source',
    availabilityVerificationStatus: 'open_unspecified',
    primarySourceId: 'src-ats-ashby-sarvam',
    ...overrides,
  };
}

describe('C02.03B.01 Production Candidate Quality, Moderation & Incremental Ingestion', () => {
  it('1. rejects experienced/senior/unknown-experience ATS roles reported in production', () => {
    const cases = [
      {
        title: 'AI Research Engineer',
        summary: 'Work on foundational speech and reasoning models across voice pipelines in Bengaluru.',
        location: 'Bengaluru, India',
        expectedRelevance: 'experience_unknown',
      },
      {
        title: 'Performance Engineer',
        summary: 'Benchmark low-latency inference kernels and CUDA throughput for enterprise workloads.',
        location: 'Bengaluru, India',
        expectedRelevance: 'experience_unknown',
      },
      {
        title: 'Data Scientist - Evaluations',
        summary: 'Requires 3+ years of experience building LLM evaluation benchmarks in production.',
        location: 'Bengaluru, India',
        expectedRelevance: 'experienced_only',
      },
      {
        title: 'Enterprise Sales Specialist',
        summary: 'Lead enterprise B2B SaaS quota carrying sales deals with 5+ years enterprise account experience.',
        location: 'Mumbai, India',
        expectedRelevance: 'experienced_only',
      },
    ];

    for (const c of cases) {
      const res = analyzeAtsOpportunityRelevance({
        title: c.title,
        summary: c.summary,
        location: c.location,
        officialUrl: 'https://jobs.ashbyhq.com/sarvam/test-role',
      });
      expect(res.audienceRelevance).toBe(c.expectedRelevance as any);
      expect(res.eligibleForStudentStaging).toBe(false);
    }
  });

  it('2. holds uncertain US/non-India listings instead of silently auto-staging them', () => {
    const mlResearchUs = analyzeAtsOpportunityRelevance({
      title: 'Machine Learning Research Engineer (New Grad)',
      summary: 'Recent BS/MS graduates in machine learning welcome to apply.',
      location: 'San Francisco, CA',
      officialUrl: 'https://boards.greenhouse.io/rubrik/jobs/9911',
    });

    expect(mlResearchUs.geographicStatus).toBe('non_india_excluded');
    expect(mlResearchUs.audienceRelevance).toBe('geographic_eligibility_uncertain');
    expect(mlResearchUs.eligibleForStudentStaging).toBe(false);

    const bareRemote = analyzeAtsOpportunityRelevance({
      title: 'Software Engineer (New Grad)',
      summary: 'Recent B.Tech graduates welcome to apply.',
      location: 'Remote',
      officialUrl: 'https://boards.greenhouse.io/rubrik/jobs/9912',
    });
    expect(bareRemote.geographicStatus).toBe('geographic_uncertain');
    expect(bareRemote.audienceRelevance).toBe('geographic_eligibility_uncertain');
    expect(bareRemote.eligibleForStudentStaging).toBe(false);
  });

  it('3. matches explicit student internships, freshers, new grads, and 0-2 year early career roles with evidence excerpts', () => {
    const intern = analyzeAtsOpportunityRelevance({
      title: 'Software Engineering Intern',
      summary: '6 month summer internship for B.Tech / B.E. 2027 batch students in Bengaluru, India.',
      location: 'Bengaluru, India',
      officialUrl: 'https://jobs.ashbyhq.com/sarvam/intern-role',
    });
    expect(intern.audienceRelevance).toBe('student_internship');
    expect(intern.eligibleForStudentStaging).toBe(true);
    expect(intern.eligibilityEvidenceExcerpts.length).toBeGreaterThan(0);

    const newGrad = analyzeAtsPosting({
      provider: 'lever',
      title: 'Graduate Software Engineer',
      descriptionText: 'Open to 2026 graduates in backend systems.',
      primaryLocation: 'Bengaluru, Karnataka, India',
    });
    expect(newGrad.audienceRelevance).toBe('new_grad');
    expect(newGrad.eligibleForStudentStaging).toBe(true);

    const fresher = analyzeAtsPosting({
      provider: 'lever',
      title: 'Backend Software Engineer',
      descriptionText: 'Open to freshers with 0-1 years of experience in backend systems.',
      primaryLocation: 'Bengaluru, Karnataka, India',
    });
    expect(fresher.audienceRelevance).toBe('explicit_fresher');
    expect(fresher.eligibleForStudentStaging).toBe(true);
    expect(fresher.maxExperienceMonths).toBe(12);
    expect(fresher.experienceRequirementStatus).toBe('explicit_range');
  });

  it('4. canonicalizes employer display aliases cleanly', () => {
    expect(canonicalizeEmployerName('Rubrik Job Board').displayName).toBe('Rubrik');
    expect(canonicalizeEmployerName('Fam (FamPay)').displayName).toBe('FamPay');
    expect(canonicalizeEmployerName('Sarvam AI  Careers').displayName).toBe('Sarvam AI');
    expect(canonicalizeEmployerName('Razorpay Careers Page').displayName).toBe('Razorpay');
  });

  it('5. distinguishes open_deadline_unspecified vs verified_open honestly without fabricating closing dates', async () => {
    const rubrikSource = makeActiveAtsSource({
      id: 'src-master-ats-rubrik',
      name: 'Rubrik Job Board',
      sourceEndpointUrl: 'https://boards-api.greenhouse.io/v1/boards/rubrik/jobs',
      officialWebsiteUrl: 'https://boards.greenhouse.io/rubrik',
      allowedDomains: ['boards-api.greenhouse.io', 'boards.greenhouse.io', 'job-boards.greenhouse.io'],
      connectorType: 'greenhouse_job_board',
    });

    const mockFetch: ConnectorSecureFetcherFn = async (url) => {
      if (url.includes('/jobs/2001')) {
        return {
          statusCode: 200,
          headers: {},
          bodyText: JSON.stringify({
            id: 2001,
            title: 'Software Engineer Intern - Bengaluru',
            content: '<p>6 month internship for undergraduate B.Tech CS students in Bengaluru, India.</p>',
            absolute_url: 'https://boards.greenhouse.io/rubrik/jobs/2001',
            location: { name: 'Bengaluru, India' },
            updated_at: '2026-12-10T10:00:00Z',
          }),
          finalUrl: url,
        };
      }
      return {
        statusCode: 200,
        headers: {},
        bodyText: JSON.stringify({
          jobs: [
            {
              id: 2001,
              title: 'Software Engineer Intern - Bengaluru',
              absolute_url: 'https://boards.greenhouse.io/rubrik/jobs/2001',
              location: { name: 'Bengaluru, India' },
              updated_at: '2026-12-10T10:00:00Z',
            },
          ],
        }),
        finalUrl: url,
      };
    };

    const connector = new GreenhouseJobBoardConnector();
    const res = await connector.fetchBatch({
      source: rubrikSource,
      config: rubrikSource.connectorConfig!,
      checkpoint: null,
      secureFetcher: mockFetch,
    });

    expect(Array.isArray(res.rawBodyOrItems)).toBe(true);
    const rawList = connector.extractRawRecords(res, {
      source: rubrikSource,
      config: rubrikSource.connectorConfig!,
      checkpoint: null,
    });
    expect(rawList).toHaveLength(1);
    const normalized = connector.normalizeRecord(rawList[0], rubrikSource, '2026-12-15T06:00:00.000Z');
    expect(normalized.organization).toBe('Rubrik');
    expect(normalized.availabilityStatus).toBe('open_deadline_unspecified');
    expect(normalized.deadlineType).toBe('Deadline unspecified');
    expect(normalized.deadlineExactAt).toBeUndefined();
    expect(normalized.enrichmentStatus).toBe('complete');
  });

  it('6. marks detail-deferred Greenhouse jobs as incomplete_title_summary_only, queues them, and enriches cleanly without duplicates', async () => {
    const job1Summary = {
      id: 3001,
      title: 'Software Intern - Backend',
      absolute_url: 'https://boards.greenhouse.io/paytm/jobs/3001',
      location: { name: 'Noida, India' },
      updated_at: '2026-12-12T08:00:00Z',
    };
    const job2Summary = {
      id: 3002,
      title: 'Product Intern - Payments',
      absolute_url: 'https://boards.greenhouse.io/paytm/jobs/3002',
      location: { name: 'Bengaluru, India' },
      updated_at: '2026-12-12T09:00:00Z',
    };

    let callRound = 1;
    const detailFetcher: ConnectorSecureFetcherFn = async (url) => {
      if (url.endsWith('/jobs/3001')) {
        return {
          statusCode: 200,
          headers: {},
          bodyText: JSON.stringify({
            ...job1Summary,
            content: '<p>Paid 6 month internship for 2027 B.Tech CS students in Noida, India. Stipend Rs 30000/month.</p>',
          }),
          finalUrl: url,
        };
      }
      if (url.endsWith('/jobs/3002')) {
        return {
          statusCode: 200,
          headers: {},
          bodyText: JSON.stringify({
            ...job2Summary,
            content: '<p>Internship for final year undergraduates in Bengaluru, India with Rs 25000 stipend.</p>',
          }),
          finalUrl: url,
        };
      }
      if (callRound === 2) {
        return {
          statusCode: 200,
          headers: { etag: '"v1"' },
          bodyText: JSON.stringify({ jobs: [job1Summary, job2Summary] }),
          finalUrl: url,
        };
      }
      return {
        statusCode: 200,
        headers: { etag: '"v1"' },
        bodyText: JSON.stringify({ jobs: [job1Summary, job2Summary] }),
        finalUrl: url,
      };
    };

    const paytmSource = makeActiveAtsSource({
      id: 'src-master-ats-paytm',
      name: 'Paytm Job Board',
      sourceEndpointUrl: 'https://boards-api.greenhouse.io/v1/boards/paytm/jobs',
      officialWebsiteUrl: 'https://jobs.paytm.com',
      allowedDomains: ['boards-api.greenhouse.io', 'boards.greenhouse.io', 'jobs.paytm.com'],
      connectorType: 'greenhouse_job_board',
      maxRecordsPerRun: 2,
    });
    paytmSource.connectorConfig = {
      ...paytmSource.connectorConfig!,
      maxDetailFetchesPerRun: 1,
    };

    // A successful HTTP response for a different job must not be merged or
    // advance its checkpoint; the exact vacancy remains queued for retry.
    const connector = new GreenhouseJobBoardConnector();
    const wrongDetailBatch = await connector.fetchBatch({
      source: paytmSource, config: paytmSource.connectorConfig!, checkpoint: null,
      secureFetcher: async (url) => url.endsWith('/jobs/3001')
        ? { statusCode: 200, headers: {}, finalUrl: url,
            bodyText: JSON.stringify({ id: 9999, content: '<p>Unrelated description</p>' }) }
        : detailFetcher(url),
    });
    expect(wrongDetailBatch.deferredEnrichmentExternalIds).toContain('greenhouse:paytm:3001');
    expect(wrongDetailBatch.snapshotComplete).toBe(false);
    expect(wrongDetailBatch.nextCheckpoint?.seenExternalPostingMarkers?.['greenhouse:paytm:3001']).toBeUndefined();

    // Round 1: only 1 detail fetch allowed
    const batch1 = await connector.fetchBatch({
      source: paytmSource,
      config: paytmSource.connectorConfig!,
      checkpoint: null,
      secureFetcher: detailFetcher,
    });

    const rawBatch1 = connector.extractRawRecords(batch1, {
      source: paytmSource,
      config: paytmSource.connectorConfig!,
      checkpoint: null,
    });
    expect(rawBatch1).toHaveLength(2);
    const enrichedOne = connector.normalizeRecord(
      rawBatch1.find((r) => r.externalRecordId?.endsWith(':3001'))!,
      paytmSource,
      '2026-12-15T06:00:00.000Z'
    );
    const deferredOne = connector.normalizeRecord(
      rawBatch1.find((r) => r.externalRecordId?.endsWith(':3002'))!,
      paytmSource,
      '2026-12-15T06:00:00.000Z'
    );
    expect(enrichedOne.enrichmentStatus).toBe('complete');
    expect(deferredOne.enrichmentStatus).toBe('incomplete_title_summary_only');
    expect(batch1.deferredEnrichmentExternalIds).toEqual(['greenhouse:paytm:3002']);
    expect(batch1.snapshotComplete).toBe(false);

    // Check bulk review holds incomplete_title_summary_only out of ready_for_approval
    const fakeStagedIncomplete: DurableIngestionStagingItem = {
      id: 'stg_paytm_3002',
      ingestionIdentityId: 'ing_paytm_3002',
      sourceId: paytmSource.id,
      sourceName: paytmSource.name,
      connectorType: 'greenhouse_job_board',
      status: 'pending_review',
      proposalKind: 'new_discovery',
      targetOpportunityId: null,
      canonicalUrl: deferredOne.canonicalUrl || deferredOne.officialUrl,
      contentHashSha256: 'hash1',
      enrichmentStatus: 'incomplete_title_summary_only',
      proposedOpportunity: {
        title: deferredOne.title,
        organization: 'Paytm',
        canonicalOrganization: 'Paytm',
        category: 'Internships',
        classification: 'Internship',
        location: 'Bengaluru, India',
        workMode: 'On-site',
        deadline: 'Unspecified',
        deadlineType: 'Deadline unspecified',
        availabilityStatus: 'open_deadline_unspecified',
        enrichmentStatus: 'incomplete_title_summary_only',
        eligibleStages: ['Third Year', 'Final Year'],
        eligibleDegrees: [],
        eligibleBatches: [],
        requiredSkills: [],
        requiredExam: 'None',
        minExperienceMonths: undefined,
        maxExperienceMonths: null,
        experienceRequirementStatus: 'unknown',
        unknownEligibilityFields: ['degrees', 'experience', 'batches'],
        officialUrl: deferredOne.officialUrl,
        summary: deferredOne.summary,
        applicationProcess: ['Apply online'],
        selectionProcess: ['Interview'],
      },
      materialChanges: [],
      validation: {
        schemaValid: true,
        schemaErrors: [],
        duplicateMatchType: 'none',
        duplicateSimilarityScore: 0,
        linkVerificationStatus: 'reachable_not_verified',
      },
      qualityReport: {
        overallScore: 60,
        qualityTier: 'Needs Verification',
        blockingIssues: ['Detail enrichment pending (title/summary only).'],
        warningIssues: [],
      },
      provenance: {
        sourceId: paytmSource.id,
        sourceName: paytmSource.name,
        sourceCategory: 'company_careers',
        ingestionMethod: 'official_api',
        canonicalUrl: deferredOne.canonicalUrl || deferredOne.officialUrl,
        fetchedAt: '2026-12-15T06:00:00.000Z',
        firstDiscoveredAt: '2026-12-15T06:00:00.000Z',
        lastSeenAt: '2026-12-15T06:00:00.000Z',
        rawRecordId: 'raw_3002',
        contentHashSha256: 'hash1',
        geminiAssisted: false,
      },
      createdAt: '2026-12-15T06:00:00.000Z',
      updatedAt: '2026-12-15T06:00:00.000Z',
    };

    const reviewReport = buildBulkReviewReport({
      pendingOpportunities: [],
      pendingStagingItems: [fakeStagedIncomplete],
      publishedOpportunities: [],
      referenceNowIso: '2026-12-15T06:00:00.000Z',
    });
    expect(reviewReport.items[0].enrichmentStatus).toBe('incomplete_title_summary_only');
    expect(reviewReport.items[0].reviewStatus).not.toBe('ready_for_approval');

    // Now test round 2 continuation prioritizing 3002
    callRound = 2;
    const batch2 = await connector.fetchBatch({
      source: paytmSource,
      config: paytmSource.connectorConfig!,
      checkpoint: {
        sourceId: paytmSource.id,
        ...batch1.nextCheckpoint,
        updatedAt: '2026-12-15T06:00:00.000Z',
      },
      secureFetcher: detailFetcher,
    });
    const rawBatch2 = connector.extractRawRecords(batch2, {
      source: paytmSource,
      config: paytmSource.connectorConfig!,
      checkpoint: null,
    });
    const completed3002 = connector.normalizeRecord(
      rawBatch2.find((r) => r.externalRecordId?.endsWith(':3002'))!,
      paytmSource,
      '2026-12-15T06:05:00.000Z'
    );
    expect(completed3002.enrichmentStatus).toBe('complete');
    expect(completed3002.summary).toContain('25000 stipend');
    expect(batch2.deferredEnrichmentExternalIds).toEqual([]);

    // Exact pending repair must not fetch the board, infer disappearances,
    // or replace previously committed board checkpoint/snapshot queues.
    const selectedRaw = rawBatch1.find((r) => r.externalRecordId?.endsWith(':3002'))!;
    const identity = computeDeterministicIngestionIdentity({ sourceId: paytmSource.id,
      externalRecordId: selectedRaw.externalRecordId, canonicalUrl: selectedRaw.canonicalUrl,
      rawTitle: selectedRaw.rawTitle, rawOrganization: selectedRaw.rawOrganization });
    const stubId = computeDeterministicStagingId({ proposalKind: 'new_discovery', ingestionIdentityId: identity.ingestionIdentityId });
    const selectedStub = { ...fakeStagedIncomplete, id: stubId, ingestionIdentityId: identity.ingestionIdentityId,
      externalRecordId: selectedRaw.externalRecordId, contentHashSha256: selectedRaw.contentHashSha256 };
    const { db, store } = createMockFirestore([
      [`${FIRESTORE_SOURCES_COLLECTION}/${paytmSource.id}`, paytmSource as unknown as Record<string, unknown>],
      [`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${stubId}`, selectedStub as unknown as Record<string, unknown>],
      [`${FIRESTORE_INGESTION_CHECKPOINTS_COLLECTION}/${paytmSource.id}`, { sourceId: paytmSource.id,
        lastRecordHash: 'full-board-hash', pendingBatchExternalIds: ['greenhouse:paytm:3999'],
        pendingEnrichmentExternalIds: ['greenhouse:paytm:3002'], lastSnapshotExternalIds: ['greenhouse:paytm:3999'],
        updatedAt: '2026-12-15T06:00:00.000Z' }],
    ]);
    const exactUrls: string[] = [];
    const targetedRun = await runDurableIngestionBatch({ db, targetStagingIds: [stubId], triggerType: 'manual_admin',
      triggeredBy: OWNER_ACTOR.email!, nowMs: Date.parse('2026-12-15T06:07:00.000Z'), maxRecordsPerSource: 3,
      secureFetcher: async (url) => {
        exactUrls.push(url);
        return { ...await detailFetcher(url, {} as Parameters<ConnectorSecureFetcherFn>[1]), finalUrl: url };
      } });
    expect(exactUrls).toEqual(['https://boards-api.greenhouse.io/v1/boards/paytm/jobs/3002']);
    expect(targetedRun.sourceOutcomes[0].fetchedCount).toBe(1);
    expect(targetedRun.sourceOutcomes[0].snapshotComplete).toBe(false);
    expect(targetedRun.sourceOutcomes[0].checkpointAdvanced).toBe(false);
    expect(targetedRun.totalFlaggedClosed).toBe(0);
    const enrichedStage = store.get(`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${stubId}`) as unknown as DurableIngestionStagingItem;
    expect(enrichedStage.enrichmentStatus).toBe('complete');
    expect(enrichedStage.status).toBe('pending_review');
    const preserved = store.get(`${FIRESTORE_INGESTION_CHECKPOINTS_COLLECTION}/${paytmSource.id}`) as unknown as DurableIngestionCheckpoint;
    expect(preserved.lastRecordHash).toBe('full-board-hash');
    expect(preserved.pendingBatchExternalIds).toEqual(['greenhouse:paytm:3999']);
    expect(preserved.lastSnapshotExternalIds).toEqual(['greenhouse:paytm:3999']);
    expect(Array.from(store.keys()).some((key) => key.startsWith('opportunities/') || key.startsWith('publicOpportunities/'))).toBe(false);

    const invalidDetail = await connector.fetchBatch({ source: paytmSource, config: paytmSource.connectorConfig!, checkpoint: null,
      targetExternalRecordIds: ['greenhouse:paytm:3002'],
      secureFetcher: async (url) => ({ statusCode: 200, headers: {}, finalUrl: url,
        bodyText: JSON.stringify({ ...job2Summary, id: 9999, content: '<p>Unrelated vacancy</p>' }) }),
    });
    expect(invalidDetail.rawBodyOrItems).toEqual([]);
    expect(invalidDetail.deferredEnrichmentExternalIds).toEqual(['greenhouse:paytm:3002']);
    expect(invalidDetail.snapshotComplete).toBe(false);
  });

  it('7. classifies chg_* material_change_proposal as material_change_requires_review (NEVER duplicate)', () => {
    const existingPub = makePublishedOpportunity();
    const chgStaging: DurableIngestionStagingItem = {
      id: 'chg_sarvam_intern_update',
      ingestionIdentityId: 'ing_sarvam_1',
      sourceId: 'src-master-ats-sarvam',
      sourceName: 'Sarvam AI Ashby Board',
      connectorType: 'ashby_job_board',
      status: 'pending_review',
      proposalKind: 'material_change_proposal',
      targetOpportunityId: existingPub.id,
      canonicalUrl: existingPub.officialUrl,
      contentHashSha256: 'hash_chg_1',
      enrichmentStatus: 'complete',
      proposedOpportunity: {
        title: existingPub.title,
        organization: 'Sarvam AI',
        canonicalOrganization: 'Sarvam AI',
        category: existingPub.category,
        classification: 'Internship',
        location: 'Bengaluru, India',
        workMode: 'On-site',
        deadline: '2027-01-15',
        deadlineExactAt: '2027-01-15T23:59:59+05:30',
        deadlineType: 'Officially announced',
        availabilityStatus: 'official_fixed_deadline',
        enrichmentStatus: 'complete',
        eligibleStages: ['Third Year', 'Final Year'],
        eligibleDegrees: ['B.Tech', 'B.E.'],
        eligibleBatches: [2026, 2027],
        requiredSkills: ['TypeScript', 'Distributed Systems'],
        requiredExam: 'None',
        minExperienceMonths: 0,
        maxExperienceMonths: 0,
        experienceRequirementStatus: 'zero_experience_explicit',
        compensation: 'Rs. 55,000/month',
        compensationType: 'Stipend',
        sourceType: 'Official source',
        sourceName: 'Sarvam AI Ashby Board',
        officialUrl: existingPub.officialUrl,
        applicationUrl: existingPub.applicationUrl,
        summary: 'Open Software Engineering Intern role in Bengaluru with updated deadline and stipend.',
        applicationProcess: ['Submit online application on official Sarvam AI Ashby portal'],
        selectionProcess: ['Technical interview'],
      },
      materialChanges: [
        {
          field: 'deadline',
          previousValue: 'Deadline unspecified',
          proposedValue: '2027-01-15',
          severity: 'high',
        },
        {
          field: 'compensation',
          previousValue: 'Rs. 45,000/month',
          proposedValue: 'Rs. 55,000/month',
          severity: 'medium',
        },
      ],
      audienceRelevance: {
        category: 'student_internship',
        audienceRelevance: 'student_internship',
        relevanceConfidence: 0.96,
        eligibleForStudentStaging: true,
        geographicStatus: 'india_explicit',
        roleDomain: 'software_engineering',
        employmentType: 'internship',
        explicitlyAcceptsFreshers: true,
        availabilityVerificationStatus: 'verified_date',
        eligibilityVerificationStatus: 'verified_from_source',
        eligibilityEvidenceExcerpts: ['Software Engineering Intern'],
        reasons: ['Matched internship title'],
      },
      validation: {
        schemaValid: true,
        schemaErrors: [],
        duplicateMatchType: 'exact_url',
        duplicateSimilarityScore: 1,
        matchedOpportunityId: existingPub.id,
        linkVerificationStatus: 'reachable_not_verified',
      },
      qualityReport: {
        overallScore: 95,
        qualityTier: 'High Quality',
        blockingIssues: [],
        warningIssues: [],
      },
      provenance: {
        sourceId: 'src-master-ats-sarvam',
        sourceName: 'Sarvam AI Ashby Board',
        sourceCategory: 'company_careers',
        ingestionMethod: 'official_api',
        canonicalUrl: existingPub.officialUrl,
        fetchedAt: '2026-12-15T06:00:00.000Z',
        firstDiscoveredAt: '2026-12-14T06:00:00.000Z',
        lastSeenAt: '2026-12-15T06:00:00.000Z',
        rawRecordId: 'raw_sarvam_chg',
        contentHashSha256: 'hash_chg_1',
        geminiAssisted: false,
      },
      createdAt: '2026-12-15T06:00:00.000Z',
      updatedAt: '2026-12-15T06:00:00.000Z',
    };

    const report = buildBulkReviewReport({
      pendingOpportunities: [],
      pendingStagingItems: [chgStaging],
      publishedOpportunities: [existingPub],
      referenceNowIso: '2026-12-15T06:00:00.000Z',
    });

    expect(report.totalPendingCandidates).toBe(1);
    expect(report.rejectDuplicateCount).toBe(0);
    expect(report.materialChangeReviewCount).toBe(1);
    expect(report.items[0].reviewStatus).toBe('material_change_requires_review');
    expect(report.items[0].proposalKind).toBe('material_change_proposal');
    expect(report.items[0].targetOpportunityId).toBe(existingPub.id);
    expect(report.items[0].materialChangeSummary).toContain('deadline');
    expect(report.items[0].duplicateWarnings).toEqual([]);
  });

  it('8. detectMaterialProposalChanges suppresses formatting/whitespace noise while catching real field changes', () => {
    const existing = makePublishedOpportunity({
      location: 'Bengaluru, Karnataka',
      officialUrl: 'https://jobs.ashbyhq.com/sarvam/role-intern-1/',
      applicationUrl: 'https://jobs.ashbyhq.com/sarvam/role-intern-1/application?utm_source=feed',
      eligibleDegrees: ['B.Tech', 'B.E.'],
    });

    const noisyProposed = {
      title: existing.title,
      organization: 'Sarvam AI  Careers',
      category: existing.category,
      location: '  Bengaluru ,  Karnataka ',
      workMode: existing.workMode,
      deadline: 'Deadline unspecified',
      deadlineType: 'Deadline unspecified' as const,
      eligibleStages: ['Final Year', 'Third Year'],
      eligibleDegrees: ['B.E.', 'B.Tech'],
      eligibleBranches: ['Computer Science'],
      eligibleBatches: ['2026', '2027'],
      requiredExam: 'None',
      minExperienceMonths: 0,
      maxExperienceMonths: 0,
      experienceRequirementStatus: 'zero_experience_explicit' as const,
      compensation: 'Rs 45,000/month',
      officialUrl: 'https://jobs.ashbyhq.com/sarvam/role-intern-1',
      applicationUrl: 'https://jobs.ashbyhq.com/sarvam/role-intern-1/application',
      summary: existing.summary,
      applicationProcess: existing.applicationProcess,
      selectionProcess: existing.selectionProcess,
    };

    const noisyDiffs = detectMaterialProposalChanges(existing, noisyProposed as any);
    expect(noisyDiffs).toEqual([]);

    const substantiveProposed = {
      ...noisyProposed,
      deadline: '2027-01-20',
      compensation: 'Rs. 60,000/month',
      applicationUrl: 'https://jobs.ashbyhq.com/sarvam/role-intern-v2/apply',
    };
    const realDiffs = detectMaterialProposalChanges(existing, substantiveProposed as any);
    expect(realDiffs.map((d) => d.field)).toContain('deadline');
    expect(realDiffs.map((d) => d.field)).toContain('compensation');
    expect(realDiffs.map((d) => d.field)).toContain('applicationUrl');
  });

  it('9. approving chg_* via manifest or console updates /opportunities/{id} + /publicOpportunities/{id} cleanly without creating duplicates', async () => {
    const nowIso = '2026-12-15T06:00:00.000Z';
    const existingPub = makePublishedOpportunity({ primarySourceId: 'src-master-ats-sarvam', maxExperienceMonths: null });
    const chgStaging: DurableIngestionStagingItem = {
      id: 'chg_sarvam_update_apply',
      ingestionIdentityId: 'ing_sarvam_1',
      sourceId: 'src-master-ats-sarvam',
      sourceName: 'Sarvam AI Ashby Board',
      connectorType: 'ashby_job_board',
      status: 'pending_review',
      proposalKind: 'material_change_proposal',
      targetOpportunityId: existingPub.id,
      canonicalUrl: existingPub.officialUrl,
      externalRecordId: 'ashby:sarvam:role-intern-1',
      contentHashSha256: 'a'.repeat(64),
      enrichmentStatus: 'complete',
      proposedOpportunity: {
        title: existingPub.title,
        organization: 'Sarvam AI',
        canonicalOrganization: 'Sarvam AI',
        category: existingPub.category,
        classification: 'Internship',
        location: 'Bengaluru, Karnataka, India',
        workMode: 'On-site',
        deadline: '2027-02-01',
        deadlineExactAt: '2027-02-01T23:59:59+05:30',
        deadlineType: 'Officially announced',
        availabilityStatus: 'official_fixed_deadline',
        enrichmentStatus: 'complete',
        eligibleStages: ['Third Year', 'Final Year'],
        eligibleDegrees: ['B.Tech', 'B.E.'],
        eligibleBatches: [2026, 2027],
        requiredSkills: ['TypeScript', 'Distributed Systems'],
        requiredExam: 'None',
        minExperienceMonths: 0,
        // No prior experience required does not specify a maximum.
        maxExperienceMonths: null,
        experienceRequirementStatus: 'zero_experience_explicit',
        compensation: 'Rs. 60,000/month',
        compensationType: 'Stipend',
        sourceType: 'Official source',
        sourceName: 'Sarvam AI Ashby Board',
        officialUrl: existingPub.officialUrl,
        applicationUrl: existingPub.applicationUrl,
        summary: existingPub.summary,
        applicationProcess: existingPub.applicationProcess,
        selectionProcess: existingPub.selectionProcess,
      },
      materialChanges: [
        {
          field: 'deadline',
          previousValue: 'Deadline unspecified',
          proposedValue: '2027-02-01',
          severity: 'high',
        },
      ],
      audienceRelevance: {
        category: 'student_internship',
        audienceRelevance: 'student_internship',
        relevanceConfidence: 0.95,
        eligibleForStudentStaging: true,
        geographicStatus: 'india_explicit',
        roleDomain: 'software_engineering',
        employmentType: 'internship',
        explicitlyAcceptsFreshers: true,
        availabilityVerificationStatus: 'verified_date',
        eligibilityVerificationStatus: 'verified_from_source',
        eligibilityEvidenceExcerpts: ['Software Engineering Intern'],
        reasons: ['Intern role'],
      },
      validation: {
        schemaValid: true,
        schemaErrors: [],
        duplicateMatchType: 'exact_url',
        duplicateSimilarityScore: 1,
        matchedOpportunityId: existingPub.id,
        linkVerificationStatus: 'reachable_not_verified',
      },
      qualityReport: {
        overallScore: 95,
        qualityTier: 'High Quality',
        blockingIssues: [],
        warningIssues: [],
      },
      provenance: {
        sourceId: 'src-master-ats-sarvam',
        sourceName: 'Sarvam AI Ashby Board',
        sourceCategory: 'company_careers',
        ingestionMethod: 'official_api',
        canonicalUrl: existingPub.officialUrl,
        fetchedAt: '2026-12-15T06:00:00.000Z',
        firstDiscoveredAt: '2026-12-14T06:00:00.000Z',
        lastSeenAt: '2026-12-15T06:00:00.000Z',
        rawRecordId: 'raw_chg_apply',
        contentHashSha256: 'a'.repeat(64),
        geminiAssisted: false,
      },
      createdAt: '2026-12-15T06:00:00.000Z',
      updatedAt: '2026-12-15T06:00:00.000Z',
    };

    const { db, store } = createMockFirestore([
      [`opportunities/${existingPub.id}`, existingPub as unknown as Record<string, unknown>],
      [`publicOpportunities/${existingPub.id}`, existingPub as unknown as Record<string, unknown>],
      [
        `${FIRESTORE_INGESTION_STAGING_COLLECTION}/${chgStaging.id}`,
        chgStaging as unknown as Record<string, unknown>,
      ],
    ]);

    const adminCatalogue = await loadAdminOpportunityCatalogue(OWNER_ACTOR, { db, referenceDate: nowIso });
    const published = adminCatalogue.opportunities.filter((opp) => opp.status === 'published');
    expect(published).toHaveLength(1);
    const reviewArgs = {
      pendingOpportunities: [],
      pendingStagingItems: [chgStaging],
      publishedOpportunities: published,
      referenceNowIso: nowIso,
    };

    // The old fixture had no current source, raw capture or live observation.
    // Verify that an otherwise owner-approved manifest cannot bypass the ATS gate.
    const legacyManifest = buildBulkReviewReport(reviewArgs).approvalManifestTemplate;
    legacyManifest.entries[0].approved = true;
    legacyManifest.entries[0].verificationNotes = 'Confirmed updated Feb 2027 deadline & stipend on Ashby.';
    const rejected = await publishApprovedCandidatesServer(OWNER_ACTOR, {
      mode: 'apply', approvePublish: true, manifest: legacyManifest,
      reason: 'Attempt to apply legacy manifest without evidence',
    }, { db, nowIso });
    expect(rejected.publishedCount).toBe(0);
    expect(rejected.blockedCount).toBe(1);
    expect(store.get(`opportunities/${existingPub.id}`)).toEqual(existingPub);
    expect(store.get(`publicOpportunities/${existingPub.id}`)).toEqual(existingPub);
    expect(store.get(`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${chgStaging.id}`)?.status).toBe('pending_review');

    const source = makeActiveAtsSource({
      id: chgStaging.sourceId,
      name: chgStaging.sourceName,
      sourceEndpointUrl: 'https://api.ashbyhq.com/posting-api/job-board/sarvam?includeCompensation=true',
      officialWebsiteUrl: 'https://jobs.ashbyhq.com/sarvam',
      allowedDomains: ['api.ashbyhq.com', 'jobs.ashbyhq.com'],
      connectorType: 'ashby_job_board',
      officialApiDocsUrl: 'https://developers.ashbyhq.com/docs/public-job-posting-api',
      usageTermsUrl: 'https://www.ashbyhq.com/terms',
    });
    const raw: DurableRawRecordDocument = {
      ingestionIdentityId: chgStaging.ingestionIdentityId,
      sourceId: source.id,
      sourceName: source.name,
      externalRecordId: chgStaging.externalRecordId,
      sourceUrl: existingPub.officialUrl,
      canonicalUrl: existingPub.officialUrl,
      canonicalFingerprint: 'fixture-canonical-fingerprint',
      contentHashSha256: chgStaging.contentHashSha256,
      firstDiscoveredAt: nowIso,
      lastSeenAt: nowIso,
      lastContentChangedAt: nowIso,
      observationCount: 1,
      rawTitle: existingPub.title,
      rawOrganization: existingPub.organization,
      rawDeadlineText: '2027-02-01',
      rawDescription: 'Software Engineering Intern role in Bengaluru. Build and test distributed systems with mentoring. No prior experience required. Third year or final year B.Tech / B.E. students graduating in 2026 or 2027 are eligible. Apply by 1 February 2027. Stipend Rs. 60,000/month.',
      noticeCaptureComplete: true,
      rawApplicationUrl: existingPub.applicationUrl!,
      rawEligibilityText: 'No prior experience required. Third year or final year B.Tech / B.E. students graduating in 2026 or 2027 are eligible.',
      rawCompensationText: 'Rs. 60,000/month',
      rawLocationText: existingPub.location,
      rawCategoryHint: 'Internships',
      minimalSnippetText: existingPub.title,
      extractionVersion: 'fixture-v1',
      schemaVersion: 'fixture-v1',
      taxonomyVersion: 'fixture-v1',
      geminiAssisted: false,
      extractionValidationStatus: 'valid',
      extractionValidationErrors: [],
      lastRunId: 'fixture-run',
      updatedAt: nowIso,
    };
    const gateActor = { uid: OWNER_ACTOR.uid, email: OWNER_ACTOR.email! };
    const assessment = assessStagingItemOnServer({
      stagingItem: chgStaging, rawRecord: raw, sourceRecord: source,
      canonicalOpportunity: published[0], publishedOpportunities: published, nowIso,
      liveEvaluation: {
        observation: {
          sourceId: source.id, externalId: chgStaging.externalRecordId!, observedAt: nowIso,
          evidenceRef: 'live:ashby_api:http:200:' + source.sourceEndpointUrl, state: 'open',
        },
        httpStatus: 200, finalUrl: existingPub.officialUrl, redirectedToGeneric: false,
        atsPostingAlive: true, softClosedDetected: false, closedReason: null,
        employerNameMatched: true, titleMatched: true, extractedDeadline: '2027-02-01',
        warnings: [], materialDifferences: [], checkedUrl: existingPub.officialUrl,
      },
    }, gateActor);
    expect(assessment.blockingConflicts).toEqual([]);
    expect(assessment.missingEvidence).toEqual([]);
    expect(assessment.readiness).toBe('ready_for_human_review');
    store.set(`${FIRESTORE_SOURCES_COLLECTION}/${source.id}`, source as unknown as Record<string, unknown>);
    store.set(`${FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION}/${raw.ingestionIdentityId}`, raw as unknown as Record<string, unknown>);
    store.set(`${FIRESTORE_EVIDENCE_VERIFICATION_COLLECTION}/${assessment.id}`, assessment as unknown as Record<string, unknown>);

    const gates = await loadAtsPublicationGates([chgStaging], published, gateActor, { db, nowIso });
    expect(gates[chgStaging.id].allowed).toBe(true);
    const reviewReport = buildBulkReviewReport({ ...reviewArgs, atsPublicationGatesById: gates });
    expect(reviewReport.items[0].atsPublicationGate).toBe('passed');

    const manifest = structuredClone(reviewReport.approvalManifestTemplate);
    manifest.entries[0].approved = true;
    manifest.entries[0].verificationNotes = 'Confirmed updated Feb 2027 deadline & stipend on Ashby.';

    expect(manifest.entries[0].atsEvidenceToken).toBe(gates[chgStaging.id].token);
    const noToken = structuredClone(manifest);
    delete noToken.entries[0].atsEvidenceToken;
    const deniedWithoutToken = await publishApprovedCandidatesServer(OWNER_ACTOR, {
      mode: 'dry_run', approvePublish: true, manifest: noToken,
    }, { db, nowIso });
    expect(deniedWithoutToken.dryRunReadyCount).toBe(0);
    expect(deniedWithoutToken.blockedCount).toBe(1);

    const pubRes = await publishApprovedCandidatesServer(
      OWNER_ACTOR,
      {
        mode: 'apply',
        approvePublish: true,
        manifest,
        reason: 'Apply reviewed chg_* material update',
      },
      { db, nowIso: '2026-12-15T06:10:00.000Z' }
    );

    expect(pubRes.outcomes.map((o) => o.message)).toEqual([`Approved staging item and published "${existingPub.title}".`]);
    expect(pubRes.publishedCount).toBe(1);
    expect(pubRes.outcomes.map((o) => o.publishedOpportunityId)).toEqual([existingPub.id]);
    const oppDocs = Array.from(store.keys()).filter((k) => k.startsWith('opportunities/'));
    const pubDocs = Array.from(store.keys()).filter((k) => k.startsWith('publicOpportunities/'));
    expect(oppDocs).toEqual([`opportunities/${existingPub.id}`]);
    expect(pubDocs).toEqual([`publicOpportunities/${existingPub.id}`]);
    expect((store.get(`opportunities/${existingPub.id}`) as any).deadline).toBe('2027-02-01');
    expect((store.get(`publicOpportunities/${existingPub.id}`) as any).compensation).toBe('Rs. 60,000/month');
    expect((store.get(`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${chgStaging.id}`) as any).status).toBe(
      'approved_published'
    );
  });

  it('10 & 11. incremental continuation drains pendingBatchExternalIds across runs, skips 304 while pending remain, and blocks premature cls_* closure', async () => {
    const existingClosedPub = makePublishedOpportunity({
      id: 'opp-lever-old-intern',
      title: 'Backend Engineering Intern (Removed)',
      organization: 'Hevo Data',
      officialUrl: 'https://jobs.lever.co/hevodata/job-removed-999',
      applicationUrl: 'https://jobs.lever.co/hevodata/job-removed-999/apply',
      sourceName: 'Hevo Data Lever Board',
      primarySourceId: 'src-master-ats-hevodata',
      ingestionIdentityId: 'ing_old_999',
    });

    const makeLeverPosting = (id: string, title: string) => ({
      id,
      text: title,
      categories: { location: 'Bengaluru, India', commitment: 'Internship' },
      hostedUrl: `https://jobs.lever.co/hevodata/${id}`,
      applyUrl: `https://jobs.lever.co/hevodata/${id}/apply`,
      descriptionPlain: '6 month student internship for final year B.Tech CS graduates in Bengaluru, India.',
      createdAt: Date.parse('2026-12-10T00:00:00.000Z'),
    });

    const feedPostings = [
      makeLeverPosting('job-1', 'Software Intern - Alpha'),
      makeLeverPosting('job-2', 'Software Intern - Beta'),
      makeLeverPosting('job-3', 'Software Intern - Gamma'),
    ];

    let sawIfNoneMatchOnRun2 = false;
    const leverFetcher: ConnectorSecureFetcherFn = async (_url, opts) => {
      const hdrs = opts?.headers || {};
      if ('if-none-match' in hdrs || 'if-modified-since' in hdrs || 'If-None-Match' in hdrs || 'If-Modified-Since' in hdrs) {
        sawIfNoneMatchOnRun2 = true;
      }
      return {
        statusCode: 200,
        headers: { etag: '"lever-etag-v1"' },
        bodyText: JSON.stringify(feedPostings),
        finalUrl: 'https://api.lever.co/v0/postings/hevodata?mode=json',
      };
    };

    const hevoSource = makeActiveAtsSource({
      id: 'src-master-ats-hevodata',
      name: 'Hevo Data Lever Board',
      sourceEndpointUrl: 'https://api.lever.co/v0/postings/hevodata?mode=json',
      officialWebsiteUrl: 'https://jobs.lever.co/hevodata',
      allowedDomains: ['api.lever.co', 'jobs.lever.co'],
      connectorType: 'lever_job_board',
      maxRecordsPerRun: 2,
    });

    const { db, store } = createMockFirestore([
      [`${FIRESTORE_SOURCES_COLLECTION}/${hevoSource.id}`, hevoSource as unknown as Record<string, unknown>],
      [`opportunities/${existingClosedPub.id}`, existingClosedPub as unknown as Record<string, unknown>],
      [`publicOpportunities/${existingClosedPub.id}`, existingClosedPub as unknown as Record<string, unknown>],
    ]);

    const run1 = await runDurableIngestionBatch({
      db,
      sourceIds: [hevoSource.id],
      maxRecordsPerSource: 2,
      triggeredBy: OWNER_ACTOR.email!,
      secureFetcher: leverFetcher,
      nowMs: Date.parse('2026-12-15T06:00:00.000Z'),
    });

    expect(run1.sourceOutcomes[0].fetchedCount).toBe(2);
    expect(run1.sourceOutcomes[0].deferredBatchCount).toBe(1);
    expect(run1.sourceOutcomes[0].snapshotComplete).toBe(false);
    expect(run1.sourceOutcomes[0].flaggedClosedCount).toBe(0); // MUST block premature closure because 1 item deferred!
    expect(run1.totalFlaggedClosed).toBe(0);

    const stagingAfterRun1 = await listStagingItemsFromFirestore({ db });
    expect(stagingAfterRun1.some((s) => s.proposalKind === 'closure_detected_proposal')).toBe(false);

    const cpAfterRun1 = store.get(
      `${FIRESTORE_INGESTION_CHECKPOINTS_COLLECTION}/${hevoSource.id}`
    ) as unknown as DurableIngestionCheckpoint;
    expect(cpAfterRun1.pendingBatchExternalIds).toEqual(['lever:hevodata:job-3']);

    // Run 2: drains job-3, skips conditional 304, reaches snapshotComplete=true, and NOW safely proposes cls_*!
    const run2 = await runDurableIngestionBatch({
      db,
      sourceIds: [hevoSource.id],
      maxRecordsPerSource: 2,
      triggeredBy: OWNER_ACTOR.email!,
      secureFetcher: leverFetcher,
      nowMs: Date.parse('2026-12-15T06:05:00.000Z'),
    });

    expect(sawIfNoneMatchOnRun2).toBe(false);
    expect(run2.sourceOutcomes[0].snapshotComplete).toBe(true);
    expect(run2.sourceOutcomes[0].deferredBatchCount).toBe(0);
    expect(run2.sourceOutcomes[0].flaggedClosedCount).toBe(1);
    expect(run2.totalFlaggedClosed).toBe(1);

    const stagingAfterRun2 = await listStagingItemsFromFirestore({ db });
    expect(stagingAfterRun2.some((s) => s.proposalKind === 'closure_detected_proposal')).toBe(true);
    expect(stagingAfterRun2.some((s) => s.proposedOpportunity.title.includes('Gamma'))).toBe(true);
  });

  it('12. bounded transient retry/backoff/jitter recovers 503/timeout while Meesho defaults to 20000ms', async () => {
    const meeshoCandidate = MASTER_SOURCE_CANDIDATES.find(
      (c) => c.deterministicSourceId === 'src-ats-lever-meesho'
    );
    expect(meeshoCandidate?.defaultTimeoutMs).toBe(20_000);

    let attempt = 0;
    const sleepCalls: number[] = [];
    const flakyFetcher: ConnectorSecureFetcherFn = async () => {
      attempt += 1;
      if (attempt === 1) {
        const timeoutErr = new Error('Network timeout after 20000ms') as Error & { code?: string };
        timeoutErr.code = 'NETWORK_TIMEOUT';
        throw timeoutErr;
      }
      if (attempt === 2) {
        return {
          statusCode: 429,
          headers: { 'retry-after': '1' },
          bodyText: 'Rate limited',
          finalUrl: 'https://api.lever.co/v0/postings/meesho?mode=json',
        };
      }
      return {
        statusCode: 200,
        headers: {},
        bodyText: JSON.stringify([
          {
            id: 'meesho-intern-1',
            text: 'Product Analytics Intern',
            categories: { location: 'Bengaluru, India', commitment: 'Internship' },
            hostedUrl: 'https://jobs.lever.co/meesho/meesho-intern-1',
            applyUrl: 'https://jobs.lever.co/meesho/meesho-intern-1/apply',
            descriptionPlain: 'Open 6-month internship for 2027 undergraduate students in Bengaluru.',
            createdAt: Date.parse('2026-12-10T00:00:00.000Z'),
          },
        ]),
        finalUrl: 'https://api.lever.co/v0/postings/meesho?mode=json',
      };
    };

    const meeshoSource = makeActiveAtsSource({
      id: 'src-master-ats-meesho',
      name: 'Meesho Lever Board',
      sourceEndpointUrl: 'https://api.lever.co/v0/postings/meesho?mode=json',
      officialWebsiteUrl: 'https://jobs.lever.co/meesho',
      allowedDomains: ['api.lever.co', 'jobs.lever.co'],
      connectorType: 'lever_job_board',
      timeoutMs: 20_000,
    });

    const { db } = createMockFirestore([
      [`${FIRESTORE_SOURCES_COLLECTION}/${meeshoSource.id}`, meeshoSource as unknown as Record<string, unknown>],
    ]);

    const runRes = await runDurableIngestionBatch({
      db,
      sourceIds: [meeshoSource.id],
      triggeredBy: OWNER_ACTOR.email!,
      secureFetcher: flakyFetcher,
      retryLimit: 2,
      retrySleepMsFn: async (ms) => {
        sleepCalls.push(ms);
      },
      retryJitterFn: () => 0.99,
      nowMs: Date.parse('2026-12-15T06:00:00.000Z'),
    });

    expect(attempt).toBe(3);
    expect(sleepCalls.length).toBe(2);
    expect(sleepCalls[1]).toBe(998); // Honored Retry-After: 1s (1000ms) with bounded jitter!
    expect(runRes.sourceOutcomes[0].status).toBe('succeeded');
    expect(runRes.sourceOutcomes[0].retryCount).toBe(2);
    expect(runRes.totalRetryCount).toBe(2);
    expect(runRes.totalStagedNew).toBe(1);
  });

  it('13. source permission governance never grants explicit_api_terms on HTTP 200 alone and audits/pauses non-compliant active sources', async () => {
    const undocumentedSource: SourceRegistryRecord = {
      id: 'src-undocumented-board',
      name: 'Undocumented Scraper Candidate',
      sourceCategory: 'company_careers',
      ingestionMethod: 'official_api',
      officialWebsiteUrl: 'https://example.com',
      sourceEndpointUrl: 'https://boards-api.greenhouse.io/v1/boards/example/jobs',
      allowedDomains: ['boards-api.greenhouse.io'],
      allowedPaths: ['/'],
      countryOrRegionScope: 'Pan-India',
      opportunityCategoriesSupported: ['Jobs'],
      educationLevelsSupported: ['Undergraduate'],
      permissionStatus: 'prohibited_or_unverified',
      permissionBasis: '',
      robotsTxtStatus: 'unknown',
      termsNotes: '',
      attributionRequirement: '',
      evidenceUrls: ['https://boards-api.greenhouse.io/v1/boards/example/jobs'],
      lifecycleState: 'Pending Verification',
      verificationStatus: 'pending_verification',
      verifiedBy: null,
      verifiedAt: null,
      healthStatus: 'unknown',
      pollingIntervalMinutes: 720,
      rateLimitPerMinute: 10,
      timeoutMs: 10_000,
      maxRecordsPerRun: 10,
      lastRunStatus: 'never_run',
      lastRunAt: null,
      consecutiveFailures: 0,
      createdAt: '2026-12-15T06:00:00.000Z',
      updatedAt: '2026-12-15T06:00:00.000Z',
    };

    const govCheck = evaluateSourceGovernance(undocumentedSource, {
      httpReachable200: true,
    });
    expect(govCheck.recommendedPermissionStatus).toBe('prohibited_or_unverified');
    expect(govCheck.allowedToActivate).toBe(false);

    // Active source lacking permission evidence -> flagged & paused on audit --apply
    const nonCompliantActive = makeActiveAtsSource({
      id: 'src-non-compliant-active',
      name: 'Non Compliant Active Source',
      sourceEndpointUrl: 'https://api.lever.co/v0/postings/noncompliant?mode=json',
      officialWebsiteUrl: 'https://example.org',
      allowedDomains: ['api.lever.co'],
      connectorType: 'lever_job_board',
      officialApiDocsUrl: '',
      usageTermsUrl: '',
      employerRestrictions: '',
      permittedAcquisitionScope: '',
      permittedDisplayScope: '',
      evidenceUrls: [],
    });

    const sarvamVerified = makeActiveAtsSource({
      id: 'src-ats-ashby-sarvam',
      name: 'Sarvam AI Official Careers (Ashby Public ATS API)',
      sourceEndpointUrl: 'https://api.ashbyhq.com/posting-api/job-board/sarvam',
      officialWebsiteUrl: 'https://jobs.ashbyhq.com/sarvam',
      allowedDomains: ['api.ashbyhq.com', 'jobs.ashbyhq.com'],
      connectorType: 'ashby_job_board',
      officialApiDocsUrl: undefined,
      usageTermsUrl: undefined,
      employerRestrictions: undefined,
      permittedAcquisitionScope: undefined,
      permittedDisplayScope: undefined,
    });
    delete sarvamVerified.officialApiDocsUrl;
    delete sarvamVerified.usageTermsUrl;
    delete sarvamVerified.permittedAcquisitionScope;
    delete sarvamVerified.permittedDisplayScope;

    const { db, store } = createMockFirestore([
      [
        `${FIRESTORE_SOURCES_COLLECTION}/${nonCompliantActive.id}`,
        nonCompliantActive as unknown as Record<string, unknown>,
      ],
      [
        `${FIRESTORE_SOURCES_COLLECTION}/${sarvamVerified.id}`,
        sarvamVerified as unknown as Record<string, unknown>,
      ],
    ]);

    const auditApplied = await auditSourcePermissionComplianceServer(
      { uid: OWNER_ACTOR.uid, email: OWNER_ACTOR.email!, adminRole: 'super_admin' },
      {
        backfillVerifiedMasterMetadata: true,
        pauseNonCompliant: true,
        apply: true,
      },
      { db, nowIso: '2026-12-15T06:00:00.000Z' }
    );

    expect(auditApplied.backfilledCount).toBe(1);
    expect(auditApplied.pausedCount).toBe(1);
    expect((store.get(`${FIRESTORE_SOURCES_COLLECTION}/${nonCompliantActive.id}`) as any).lifecycleState).toBe(
      'Paused'
    );
    expect((store.get(`${FIRESTORE_SOURCES_COLLECTION}/${sarvamVerified.id}`) as any).officialApiDocsUrl).toContain(
      'ashby'
    );
  });

  it('14. handles Windows UTF-8 BOM in JSON/JSONL imports and manifests and generates complete RFC-4180 CSV review output', () => {
    const bomManifestRaw = `\uFEFF${JSON.stringify({
      schemaVersion: 'eligibleiq.approval-manifest.v1',
      generatedAt: '2026-12-15T06:00:00.000Z',
      manifestExpiresAt: '2026-12-22T06:00:00.000Z',
      entries: [{ candidateId: 'opp-test-1', approved: true, expectedEvidenceFingerprint: 'fp-1' }],
    })}`;
    const parsedManifest = parseJsonWithOptionalBom<{ entries: Array<{ candidateId: string }> }>(bomManifestRaw);
    expect(parsedManifest.entries[0].candidateId).toBe('opp-test-1');

    const bomPortable = `\uFEFF{"title":"Test Intern, Phase 1","organization":"Rubrik Job Board"}\n\uFEFF{"title":"Graduate Engineer","organization":"Fam (FamPay)"}`;
    const portableParsed = parsePortableCandidatesContent(bomPortable, 'jsonl');
    expect(portableParsed.parseErrors).toEqual([]);
    expect(portableParsed.candidates).toHaveLength(2);

    const samplePub = makePublishedOpportunity({ id: 'opp-csv-check' });
    const sampleChg: DurableIngestionStagingItem = {
      id: 'chg_csv_test',
      ingestionIdentityId: 'ing_csv',
      sourceId: 'src-master-ats-rubrik',
      sourceName: 'Rubrik Job Board',
      connectorType: 'greenhouse_job_board',
      status: 'pending_review',
      proposalKind: 'material_change_proposal',
      targetOpportunityId: samplePub.id,
      canonicalUrl: samplePub.officialUrl,
      contentHashSha256: 'hash_csv',
      enrichmentStatus: 'complete',
      proposedOpportunity: {
        title: 'Software Intern, Platform "Core"',
        organization: 'Rubrik',
        canonicalOrganization: 'Rubrik',
        category: 'Internships',
        classification: 'Internship',
        location: 'Bengaluru, Karnataka',
        workMode: 'On-site',
        deadline: 'Unspecified',
        deadlineType: 'Deadline unspecified',
        availabilityStatus: 'open_deadline_unspecified',
        enrichmentStatus: 'complete',
        eligibleStages: ['Final Year'],
        eligibleDegrees: ['B.Tech'],
        eligibleBatches: [2027],
        requiredSkills: ['TypeScript'],
        requiredExam: 'None',
        minExperienceMonths: 0,
        maxExperienceMonths: 0,
        experienceRequirementStatus: 'zero_experience_explicit',
        sourceType: 'Official source',
        sourceName: 'Rubrik Job Board',
        officialUrl: samplePub.officialUrl,
        summary: 'Paid undergraduate internship in Bengaluru, India.',
        applicationProcess: ['Apply online'],
        selectionProcess: ['Interview'],
      },
      materialChanges: [
        {
          field: 'location',
          previousValue: 'Bengaluru, Karnataka, India',
          proposedValue: 'Bengaluru, Karnataka',
          severity: 'low',
        },
      ],
      validation: {
        schemaValid: true,
        schemaErrors: [],
        duplicateMatchType: 'exact_url',
        duplicateSimilarityScore: 1,
        matchedOpportunityId: samplePub.id,
        linkVerificationStatus: 'reachable_not_verified',
      },
      qualityReport: {
        overallScore: 90,
        qualityTier: 'High Quality',
        blockingIssues: [],
        warningIssues: [],
      },
      provenance: {
        sourceId: 'src-master-ats-rubrik',
        sourceName: 'Rubrik Job Board',
        sourceCategory: 'company_careers',
        ingestionMethod: 'official_api',
        canonicalUrl: samplePub.officialUrl,
        fetchedAt: '2026-12-15T06:00:00.000Z',
        firstDiscoveredAt: '2026-12-15T06:00:00.000Z',
        lastSeenAt: '2026-12-15T06:00:00.000Z',
        rawRecordId: 'raw_csv',
        contentHashSha256: 'hash_csv',
        geminiAssisted: false,
      },
      createdAt: '2026-12-15T06:00:00.000Z',
      updatedAt: '2026-12-15T06:00:00.000Z',
    };

    const report = buildBulkReviewReport({
      pendingOpportunities: [],
      pendingStagingItems: [sampleChg],
      publishedOpportunities: [samplePub],
      referenceNowIso: '2026-12-15T06:00:00.000Z',
    });
    const csv = formatBulkReviewReportAsCsv(report);
    const lines = csv.split('\n');
    expect(lines.length).toBe(2);
    expect(lines[0]).toContain('candidateId,sourceKind,proposalKind,targetOpportunityId');
    expect(lines[0]).toContain('enrichmentStatus,officialEvidenceLinks,eligibilityEvidenceExcerpts');
    expect(lines[1]).toContain('"Software Intern, Platform ""Core"""');
  });

  it('15. auditOrReconcileStagingServer dry-run writes nothing, while --apply normalizes aliases/relevance/enrichment and supersedes noisy chg_* non-destructively', async () => {
    const existingSarvam = makePublishedOpportunity({
      id: 'opp-sarvam-existing-1',
      title: 'Software Engineering Intern',
      organization: 'Sarvam AI',
      location: 'Bengaluru, India',
      // Fresher permission establishes a minimum, not a maximum.
      maxExperienceMonths: null,
    });

    const noisyChgItem: DurableIngestionStagingItem = {
      id: 'chg_noisy_whitespace',
      ingestionIdentityId: 'ing_sarvam_noisy',
      sourceId: 'src-master-ats-sarvam',
      sourceName: 'Sarvam AI Ashby Board',
      connectorType: 'ashby_job_board',
      status: 'pending_review',
      proposalKind: 'material_change_proposal',
      targetOpportunityId: existingSarvam.id,
      canonicalUrl: existingSarvam.officialUrl,
      contentHashSha256: 'hash_noisy',
      proposedOpportunity: {
        title: existingSarvam.title,
        organization: 'Sarvam AI Careers',
        category: existingSarvam.category,
        classification: 'Internship',
        location: 'Bengaluru ,  India',
        workMode: 'On-site',
        deadline: 'Unspecified',
        deadlineType: 'Deadline unspecified',
        eligibleStages: ['Third Year', 'Final Year'],
        eligibleDegrees: ['B.E.', 'B.Tech'],
        eligibleBatches: [2027, 2026],
        requiredSkills: ['TypeScript', 'Distributed Systems'],
        requiredExam: 'None',
        minExperienceMonths: 0,
        maxExperienceMonths: null,
        experienceRequirementStatus: 'zero_experience_explicit',
        compensation: 'Rs 45,000/month',
        compensationType: 'Stipend',
        sourceType: 'Official source',
        sourceName: 'Sarvam AI Ashby Board',
        officialUrl: existingSarvam.officialUrl,
        applicationUrl: `${existingSarvam.applicationUrl}?utm_source=ashby`,
        summary:
          'Open Software Engineering Intern role in Bengaluru for freshers (0 years experience) and undergraduate engineering students.',
        applicationProcess: existingSarvam.applicationProcess,
        selectionProcess: existingSarvam.selectionProcess,
      },
      materialChanges: [
        {
          field: 'location',
          previousValue: 'Bengaluru, India',
          proposedValue: 'Bengaluru ,  India',
          severity: 'low',
        },
      ],
      validation: {
        schemaValid: true,
        schemaErrors: [],
        duplicateMatchType: 'exact_url',
        duplicateSimilarityScore: 1,
        matchedOpportunityId: existingSarvam.id,
        linkVerificationStatus: 'reachable_not_verified',
      },
      qualityReport: {
        overallScore: 90,
        qualityTier: 'High Quality',
        blockingIssues: [],
        warningIssues: [],
      },
      provenance: {
        sourceId: 'src-ats-ashby-sarvam',
        sourceName: 'Sarvam AI Ashby Board',
        sourceCategory: 'company_careers',
        ingestionMethod: 'official_api',
        canonicalUrl: existingSarvam.officialUrl,
        fetchedAt: '2026-12-15T06:00:00.000Z',
        firstDiscoveredAt: '2026-12-15T06:00:00.000Z',
        lastSeenAt: '2026-12-15T06:00:00.000Z',
        rawRecordId: 'raw_noisy',
        contentHashSha256: 'hash_noisy',
        geminiAssisted: false,
      },
      createdAt: '2026-12-15T06:00:00.000Z',
      updatedAt: '2026-12-15T06:00:00.000Z',
    };

    const aliasNewItem: DurableIngestionStagingItem = {
      ...noisyChgItem,
      id: 'stg_rubrik_alias_unknown',
      ingestionIdentityId: 'ing_rubrik_unknown',
      proposalKind: 'new_discovery',
      targetOpportunityId: null,
      proposedOpportunity: {
        ...noisyChgItem.proposedOpportunity,
        title: 'AI Research Engineer',
        organization: 'Rubrik Job Board',
        category: 'Jobs',
        classification: 'Full-time Job',
        location: 'Bengaluru, India',
        officialUrl: 'https://boards.greenhouse.io/rubrik/jobs/999',
        applicationUrl: 'https://boards.greenhouse.io/rubrik/jobs/999',
        minExperienceMonths: undefined,
        maxExperienceMonths: null,
        experienceRequirementStatus: 'unknown',
        summary: 'Work on foundational models in Bengaluru.',
      },
      materialChanges: [],
      validation: {
        schemaValid: true,
        schemaErrors: [],
        duplicateMatchType: 'none',
        duplicateSimilarityScore: 0,
        linkVerificationStatus: 'reachable_not_verified',
      },
    };

    const { db, store } = createMockFirestore([
      [`opportunities/${existingSarvam.id}`, existingSarvam as unknown as Record<string, unknown>],
      [
        `${FIRESTORE_INGESTION_STAGING_COLLECTION}/${noisyChgItem.id}`,
        noisyChgItem as unknown as Record<string, unknown>,
      ],
      [
        `${FIRESTORE_INGESTION_STAGING_COLLECTION}/${aliasNewItem.id}`,
        aliasNewItem as unknown as Record<string, unknown>,
      ],
    ]);

    const dryRun = await auditOrReconcileStagingServer(OWNER_ACTOR, {
      db,
      mode: 'dry_run',
      supersedeNoisyMaterialChanges: true,
      nowIso: '2026-12-15T06:00:00.000Z',
    });
    expect(dryRun.mode).toBe('dry_run');
    expect(dryRun.autoPublishedCount).toBe(0);
    expect(dryRun.destructiveDeletesPermitted).toBe(false);
    expect(dryRun.supersededNoisyChgCount).toBe(1);
    expect(dryRun.normalizedOrWouldNormalizeCount).toBe(1);
    expect((store.get(`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${aliasNewItem.id}`) as any).proposedOpportunity.organization).toBe(
      'Rubrik Job Board'
    );

    const applied = await auditOrReconcileStagingServer(OWNER_ACTOR, {
      db,
      mode: 'apply',
      supersedeNoisyMaterialChanges: true,
      nowIso: '2026-12-15T06:05:00.000Z',
    });
    expect(applied.autoPublishedCount).toBe(0);
    expect((store.get(`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${noisyChgItem.id}`) as any).status).toBe(
      'superseded'
    );
    const updatedAlias = store.get(`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${aliasNewItem.id}`) as any;
    expect(updatedAlias.proposedOpportunity.organization).toBe('Rubrik');
    expect(updatedAlias.audienceRelevance.audienceRelevance).toBe('experience_unknown');
    expect(updatedAlias.audienceRelevance.eligibilityVerificationStatus).toBe(
      'needs_eligibility_verification'
    );
    const refreshedAliasItem = applied.refreshedReport.items.find(
      (it) => it.candidateId === aliasNewItem.id
    );
    expect(refreshedAliasItem?.reviewStatus).toBe('needs_availability_verification');
    expect(refreshedAliasItem?.eligibilityVerificationStatus).toBe('needs_eligibility_verification');
  });

  it('16. records all 10 truthful metrics in runDurableIngestionBatch and parses new CLI flags', async () => {
    expect(SUPPORTED_CLI_OPERATIONS).toContain('audit-staging-quality');
    expect(SUPPORTED_CLI_OPERATIONS).toContain('reconcile-staging');
    expect(SUPPORTED_CLI_OPERATIONS).toContain('audit-source-permissions');

    const parsedCli = parseCatalogueCliArgs([
      'review-candidates',
      '--email=owner@example.com',
      '--out=manifest.json',
      '--csv-out=review.csv',
      '--supersede-noisy-chg',
      '--pause-non-compliant',
      '--backfill-verified-metadata',
    ]);
    expect(parsedCli.operation).toBe('review-candidates');
    expect(parsedCli.csvOut).toBe('review.csv');
    expect(parsedCli.supersedeNoisyChg).toBe(true);
    expect(parsedCli.pauseNonCompliant).toBe(true);
    expect(parsedCli.backfillVerifiedMetadata).toBe(true);

    const feedPostings = [
      {
        id: 'ok-intern',
        text: 'Software Engineering Intern',
        categories: { location: 'Bengaluru, India', commitment: 'Internship' },
        hostedUrl: 'https://jobs.lever.co/hevodata/ok-intern',
        applyUrl: 'https://jobs.lever.co/hevodata/ok-intern/apply',
        descriptionPlain: 'Open 6-month student internship for final year B.Tech CS students in India.',
      },
      {
        id: 'excl-senior',
        text: 'Staff Data Scientist - Evaluations',
        categories: { location: 'Bengaluru, India', commitment: 'Full-Time' },
        hostedUrl: 'https://jobs.lever.co/hevodata/excl-senior',
        applyUrl: 'https://jobs.lever.co/hevodata/excl-senior/apply',
        descriptionPlain: 'Requires 6+ years of industry experience in production ML systems.',
      },
      {
        id: 'excl-us',
        text: 'Junior Product Intern',
        categories: { location: 'New York, NY', commitment: 'Internship' },
        hostedUrl: 'https://jobs.lever.co/hevodata/excl-us',
        applyUrl: 'https://jobs.lever.co/hevodata/excl-us/apply',
        descriptionPlain: 'Summer internship for US university students in New York.',
      },
    ];

    const fetcher: ConnectorSecureFetcherFn = async () => ({
      statusCode: 200,
      headers: {},
      bodyText: JSON.stringify(feedPostings),
      finalUrl: 'https://api.lever.co/v0/postings/hevodata?mode=json',
    });

    const source = makeActiveAtsSource({
      id: 'src-master-ats-hevodata',
      name: 'Hevo Data Lever Board',
      sourceEndpointUrl: 'https://api.lever.co/v0/postings/hevodata?mode=json',
      officialWebsiteUrl: 'https://jobs.lever.co/hevodata',
      allowedDomains: ['api.lever.co', 'jobs.lever.co'],
      connectorType: 'lever_job_board',
      maxRecordsPerRun: 10,
    });

    const { db } = createMockFirestore([
      [`${FIRESTORE_SOURCES_COLLECTION}/${source.id}`, source as unknown as Record<string, unknown>],
    ]);

    const runRes = await runDurableIngestionBatch({
      db,
      sourceIds: [source.id],
      triggeredBy: OWNER_ACTOR.email!,
      secureFetcher: fetcher,
      nowMs: Date.parse('2026-12-15T06:00:00.000Z'),
    });

    expect(runRes.totalDiscoveredInFeed).toBe(3);
    expect(runRes.totalExcludedForAudience).toBe(2);
    expect(runRes.totalExcludedForGeography).toBe(1);
    expect(runRes.totalExcludedForExperience).toBe(1);
    expect(runRes.totalDeduplicatedExisting).toBe(0);
    expect(runRes.totalFlaggedClosed).toBe(0);
    expect(runRes.totalDeferredBatch).toBe(0);
    expect(runRes.totalDeferredEnrichment).toBe(0);
    expect(runRes.totalIncompleteEnrichment).toBe(0);
    expect(runRes.totalRetryCount).toBe(0);
    expect(runRes.sourceOutcomes[0].excludedForAudienceCount).toBe(2);
    expect(runRes.sourceOutcomes[0].excludedForGeographyCount).toBe(1);
    expect(runRes.sourceOutcomes[0].excludedForExperienceCount).toBe(1);
    expect(runRes.totalStagedNew).toBe(1);
  });
});
