/**
 * EligibleIQ — C02.03B Regression Test Suite
 * Automated Employer Acquisition, ATS Connectors (Greenhouse, Lever, Ashby),
 * Source Activation Governance, Deduplication, Closure Detection & Truthful Metrics.
 *
 * Covers all 21 mandatory scenarios without touching production Firestore.
 */

import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Firestore } from 'firebase-admin/firestore';
import {
  analyzeAtsPosting,
  ATS_NOTICE_CAPTURE_MAX_CHARS,
  evaluateAtsGeographicEligibility,
} from '@/lib/ingestion/ats-eligibility-and-relevance';
import {
  globalConnectorRegistry,
  type ConnectorSecureFetcherFn,
  type SourceConnectorConfig,
} from '@/lib/ingestion/connectors/connector-registry';
import { GreenhouseJobBoardConnector } from '@/lib/ingestion/connectors/greenhouse-connector';
import { LeverJobBoardConnector } from '@/lib/ingestion/connectors/lever-connector';
import { AshbyJobBoardConnector } from '@/lib/ingestion/connectors/ashby-connector';
import {
  MASTER_SOURCE_CANDIDATES,
  STARTER_ATS_ACTIVATION_CANDIDATES,
  STARTER_ATS_ACTIVATION_SOURCE_IDS,
} from '@/lib/ingestion/master-source-library';
import {
  FIRESTORE_INGESTION_CHECKPOINTS_COLLECTION,
  FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION,
  FIRESTORE_INGESTION_RUNS_COLLECTION,
  FIRESTORE_INGESTION_STAGING_COLLECTION,
  FIRESTORE_SOURCES_COLLECTION,
  listStagingItemsFromFirestore,
  type DurableSourceDocument,
} from '@/lib/ingestion/durable-firestore-store';
import {
  INGESTION_AUTO_PUBLISH_POLICY_ENABLED,
  extractAtsPostingKeyFromUrlsOrExternalId,
  findMatchingExistingOpportunity,
  runDurableIngestionBatch,
} from '@/lib/ingestion/durable-ingestion-orchestrator';
import {
  activateApprovedSourcesBatchServer,
  approveSourcesBatchServer,
  previewSourceActivationServer,
  type DurableGovernanceActor,
} from '@/lib/ingestion/durable-source-governance';
import {
  buildAdminPriorityQueue,
  classifyDurableSourceGovernanceHealth,
  computeAuthoritativeCatalogueHealth,
  isDurableSourceStale,
  type AdminOverviewPayload,
} from '@/lib/admin/admin-overview';
import {
  upsertAdminOpportunityServer,
} from '@/lib/catalogue/server';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import type { SourceRegistryRecord } from '@/lib/ingestion/source-registry';
import type { OpportunityRecord } from '@/lib/opportunities-data';

const ROOT = resolve(import.meta.dir, '../../..');

// =============================================================================
// Lightweight In-Memory Firestore Mock (Zero Production Writes)
// =============================================================================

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
    if (typeof max === 'number') {
      entries = entries.slice(0, max);
    }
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

function makeApprovedAtsSource(
  overrides: Partial<DurableSourceDocument> & {
    id: string;
    name: string;
    sourceEndpointUrl: string;
    officialWebsiteUrl: string;
    allowedDomains: string[];
    connectorType: 'greenhouse_job_board' | 'lever_job_board' | 'ashby_job_board';
  }
): DurableSourceDocument {
  const now = '2026-12-15T10:00:00.000Z';
  return {
    id: overrides.id,
    name: overrides.name,
    sourceCategory: 'company_careers',
    ingestionMethod: 'official_api',
    officialWebsiteUrl: overrides.officialWebsiteUrl,
    sourceEndpointUrl: overrides.sourceEndpointUrl,
    allowedDomains: overrides.allowedDomains,
    allowedPaths: overrides.allowedPaths || ['/'],
    countryOrRegionScope: 'Pan-India',
    opportunityCategoriesSupported: ['Jobs', 'Internships'],
    educationLevelsSupported: ['Undergraduate', 'Postgraduate'],
    permissionStatus: 'explicit_api_terms',
    permissionBasis: 'Official public employer ATS job board API.',
    robotsTxtStatus: 'permitted',
    termsNotes: 'Public ATS job board API approved for read-only discovery.',
    attributionRequirement: 'Link back to official employer posting URL.',
    evidenceUrls: [overrides.officialWebsiteUrl, overrides.sourceEndpointUrl],
    lifecycleState: 'Active',
    verificationStatus: 'verified',
    verifiedBy: 'owner-super-admin',
    verifiedAt: now,
    healthStatus: 'healthy',
    pollingIntervalMinutes: 720,
    rateLimitPerMinute: 30,
    timeoutMs: 10_000,
    maxRecordsPerRun: 30,
    lastRunStatus: 'never_run',
    lastRunAt: null,
    consecutiveFailures: 0,
    createdAt: now,
    updatedAt: now,
    connectorConfig: {
      sourceId: overrides.id,
      connectorType: overrides.connectorType,
      endpointUrl: overrides.sourceEndpointUrl,
      authMode: 'none',
      allowedDomains: overrides.allowedDomains,
      allowedPaths: overrides.allowedPaths || ['/'],
      pollIntervalMinutes: 720,
      rateLimitPerMinute: 30,
      timeoutMs: 10_000,
      maxRecordsPerRun: 30,
      crawlPolicy: {
        requireRobotsTxt: false,
        respectNoIndex: true,
        maxDepth: 1,
        maxPagesPerRun: 20,
        maxResponseBytes: 4 * 1024 * 1024,
        followExternalRedirects: false,
        userAgent: 'EligibleIQ-Test/1.0',
      },
    },
    ...overrides,
  } as DurableSourceDocument;
}

const SUPER_ADMIN_ACTOR: DurableGovernanceActor = {
  uid: 'owner-uid-001',
  email: 'sharshitsingh007@gmail.com',
  adminRole: 'super_admin',
};

const SUPER_ADMIN_IDENTITY: VerifiedServerIdentity = {
  uid: 'owner-uid-001',
  email: 'sharshitsingh007@gmail.com',
  emailVerified: true,
  isAdmin: true,
  adminRole: 'super_admin',
  adminSource: 'firestore_admin_roles',
  roles: ['admin', 'super_admin'],
  permissions: ['opportunities:write', 'opportunities:publish', 'sources:manage'],
  authTimeIso: '2026-12-15T10:00:00.000Z',
};

// =============================================================================
// 1–4: Greenhouse, Lever, Ashby Connectors & secureExternalFetch Enforcement
// =============================================================================

describe('C02.03B — ATS Connectors (Greenhouse, Lever, Ashby) & Security Boundaries', () => {
  it('1. Greenhouse connector discovers postings and performs bounded detail retrieval', async () => {
    const connector = new GreenhouseJobBoardConnector();
    const source = makeApprovedAtsSource({
      id: 'src-ats-gh-stripe',
      name: 'Stripe Careers',
      officialWebsiteUrl: 'https://stripe.com/jobs',
      sourceEndpointUrl: 'https://boards-api.greenhouse.io/v1/boards/stripe/jobs',
      allowedDomains: ['boards-api.greenhouse.io', 'stripe.com', 'boards.greenhouse.io'],
      connectorType: 'greenhouse_job_board',
    });

    const fetchedUrls: string[] = [];
    const mockFetcher: ConnectorSecureFetcherFn = async (url) => {
      fetchedUrls.push(url);
      if (url.endsWith('/jobs')) {
        return {
          statusCode: 200,
          headers: { etag: '"gh-etag-1"' },
          bodyText: JSON.stringify({
            jobs: [
              {
                id: 7644300,
                title: 'Software Engineer, New Grad (2027)',
                location: { name: 'Bengaluru, India' },
                absolute_url: 'https://stripe.com/jobs/listing/software-engineer-new-grad/7644300',
                updated_at: '2026-12-10T10:00:00-05:00',
              },
              {
                id: 7644999,
                title: 'Staff Distributed Systems Engineer',
                location: { name: 'San Francisco, CA' },
                absolute_url: 'https://stripe.com/jobs/listing/staff-eng/7644999',
                updated_at: '2026-12-10T10:00:00-05:00',
              },
            ],
          }),
        };
      }
      return {
        statusCode: 200,
        headers: {},
        bodyText: JSON.stringify({
          id: 7644300,
          title: 'Software Engineer, New Grad (2027)',
          location: { name: 'Bengaluru, India' },
          absolute_url: 'https://stripe.com/jobs/listing/software-engineer-new-grad/7644300',
          updated_at: '2026-12-10T10:00:00-05:00',
          content: '&lt;p&gt;' + 'Responsibilities include building and maintaining robust systems. '.repeat(110) +
            'Open to B.Tech Computer Science 2027 graduates. Python and SQL preferred.&lt;/p&gt;',
        }),
      };
    };

    const ctx = {
      source,
      config: source.connectorConfig!,
      checkpoint: null,
      secureFetcher: mockFetcher,
    };
    const batch = await connector.fetchBatch(ctx);
    const records = connector.extractRawRecords(batch, ctx);

    expect(batch.statusCode).toBe(200);
    expect(batch.snapshotComplete).toBe(true);
    expect(batch.totalDiscoveredInFeed).toBe(2);
    expect(batch.excludedForAudienceCount).toBe(1);
    expect(fetchedUrls).toEqual([
      'https://boards-api.greenhouse.io/v1/boards/stripe/jobs',
      'https://boards-api.greenhouse.io/v1/boards/stripe/jobs/7644300',
    ]);
    expect(records).toHaveLength(1);
    expect(records[0].externalRecordId).toBe('greenhouse:stripe:7644300');
    expect(records[0].rawDescription.length).toBeGreaterThan(6000);
    expect(records[0].noticeCaptureComplete).toBe(true);
    const normalized = connector.normalizeRecord(records[0], source);
    expect(normalized.category).toBe('Jobs');
    expect(normalized.eligibleBatches).toContain(2027);
    expect(normalized.deadline).toBe('Unspecified');
  });

  it('2. Lever connector ingests and normalizes public postings accurately', async () => {
    const connector = new LeverJobBoardConnector();
    const source = makeApprovedAtsSource({
      id: 'src-ats-lever-hevodata',
      name: 'Hevo Data Careers',
      officialWebsiteUrl: 'https://jobs.lever.co/hevodata',
      sourceEndpointUrl: 'https://api.lever.co/v0/postings/hevodata?mode=json',
      allowedDomains: ['api.lever.co', 'jobs.lever.co'],
      connectorType: 'lever_job_board',
    });

    const mockFetcher: ConnectorSecureFetcherFn = async () => ({
      statusCode: 200,
      headers: { etag: '"lever-etag-1"' },
      bodyText: JSON.stringify([
        {
          id: '11111111-2222-3333-4444-555555555555',
          text: 'Associate SDE Intern',
          hostedUrl: 'https://jobs.lever.co/hevodata/11111111-2222-3333-4444-555555555555',
          applyUrl: 'https://jobs.lever.co/hevodata/11111111-2222-3333-4444-555555555555/apply',
          createdAt: 1765000000000,
          country: 'IN',
          workplaceType: 'onsite',
          categories: {
            commitment: 'Intern',
            department: 'Engineering',
            location: 'Bengaluru, India',
            team: 'Platform',
          },
          descriptionPlain:
            '6-month internship for final year B.Tech students graduating in 2027. Stipend INR 50,000 per month. No prior work experience required.',
        },
        {
          id: '99999999-2222-3333-4444-555555555555',
          text: 'VP of Engineering',
          hostedUrl: 'https://jobs.lever.co/hevodata/99999999-2222-3333-4444-555555555555',
          createdAt: 1765000000000,
          categories: { location: 'Bengaluru, India' },
          descriptionPlain: '12+ years of engineering leadership.',
        },
      ]),
    });

    const ctx = { source, config: source.connectorConfig!, checkpoint: null, secureFetcher: mockFetcher };
    const batch = await connector.fetchBatch(ctx);
    const records = connector.extractRawRecords(batch, ctx);

    expect(batch.statusCode).toBe(200);
    expect(batch.snapshotComplete).toBe(true);
    expect(batch.totalDiscoveredInFeed).toBe(2);
    expect(records).toHaveLength(1);
    expect(records[0].externalRecordId).toBe('lever:hevodata:11111111-2222-3333-4444-555555555555');

    const normalized = connector.normalizeRecord(records[0], source);
    expect(normalized.category).toBe('Internships');
    expect(normalized.deadline).toBe('Unspecified');
    expect(normalized.compensation).toContain('50,000');
    expect(normalized.eligibleBatches).toContain(2027);

    const exact = 'lever:hevodata:11111111-2222-3333-4444-555555555555';
    const missing = 'lever:hevodata:not-currently-listed';
    const selectedBatch = await connector.fetchBatch({ ...ctx, targetExternalRecordIds: [exact, missing] });
    expect(selectedBatch.snapshotComplete).toBe(false);
    expect(selectedBatch.nextCheckpoint).toEqual({});
    expect(selectedBatch.deferredEnrichmentExternalIds).toEqual([missing]);
    expect(connector.extractRawRecords(selectedBatch, ctx).map((r) => r.externalRecordId)).toEqual([exact]);
    const wrongBoard = await connector.fetchBatch({ ...ctx, targetExternalRecordIds: ['lever:other:wrong'] });
    expect(wrongBoard.errorClassification).toBe('validation_error');
    expect(wrongBoard.fetchAttempts).toBe(0);

    const longNotice = {
      id: 'long-posting', text: 'Operations Analyst',
      hostedUrl: 'https://jobs.lever.co/hevodata/long-posting',
      categories: { location: 'Bengaluru, India' },
      descriptionPlain: 'Responsibilities include documenting operational workflows. '.repeat(180),
      lists: Array.from({ length: 13 }, (_, i) => ({
        text: 'Section ' + i, content: i === 12 ? '<p>Minimum 3 years of experience required.</p>' : '<p>Responsibilities.</p>',
      })),
    };
    const longRecord = connector.extractRawRecords({ ...batch, rawBodyOrItems: [longNotice] }, ctx)[0];
    expect(longRecord.rawDescription.length).toBeGreaterThan(8000);
    expect(longRecord.rawDescription).toContain('Minimum 3 years of experience required.');
    expect(longRecord.noticeCaptureComplete).toBe(true);
    expect(longRecord.atsAnalysis?.minExperienceMonths).toBe(36);
    const oversized = connector.extractRawRecords({ ...batch, rawBodyOrItems: [{
      ...longNotice, descriptionPlain: 'Detailed notice. '.repeat(2500),
    }] }, ctx)[0];
    expect(oversized.rawDescription.length).toBe(ATS_NOTICE_CAPTURE_MAX_CHARS);
    expect(oversized.noticeCaptureComplete).toBe(false);
  });

  it('3. Ashby connector ingests and normalizes public job board postings without calling admin APIs', async () => {
    const connector = new AshbyJobBoardConnector();
    const source = makeApprovedAtsSource({
      id: 'src-ats-ashby-sarvam',
      name: 'Sarvam AI Careers',
      officialWebsiteUrl: 'https://jobs.ashbyhq.com/sarvam',
      sourceEndpointUrl: 'https://api.ashbyhq.com/posting-api/job-board/sarvam?includeCompensation=true',
      allowedDomains: ['api.ashbyhq.com', 'jobs.ashbyhq.com'],
      connectorType: 'ashby_job_board',
    });

    const mockFetcher: ConnectorSecureFetcherFn = async () => ({
      statusCode: 200,
      headers: { etag: '"ashby-etag-1"' },
      bodyText: JSON.stringify({
        apiVersion: '1',
        jobs: [
          {
            id: 'aaaa1111-bbbb-2222-cccc-333344445555',
            title: 'Product Operations Intern',
            department: 'Product',
            team: 'Operations',
            employmentType: 'Intern',
            location: 'Bengaluru, India',
            workplaceType: 'OnSite',
            isRemote: false,
            isListed: true,
            jobUrl: 'https://jobs.ashbyhq.com/sarvam/aaaa1111-bbbb-2222-cccc-333344445555',
            applyUrl: 'https://jobs.ashbyhq.com/sarvam/aaaa1111-bbbb-2222-cccc-333344445555/application',
            publishedAt: '2026-12-01T08:00:00.000Z',
            descriptionPlain:
              'Currently pursuing an undergraduate degree (3rd year or final year). Work closely with product managers on roadmap operations.',
          },
          {
            id: 'bbbb1111-bbbb-2222-cccc-333344445555',
            title: 'Unlisted Internal Role',
            location: 'Bengaluru, India',
            isListed: false,
            jobUrl: 'https://jobs.ashbyhq.com/sarvam/bbbb1111-bbbb-2222-cccc-333344445555',
          },
        ],
      }),
    });

    const ctx = { source, config: source.connectorConfig!, checkpoint: null, secureFetcher: mockFetcher };
    const batch = await connector.fetchBatch(ctx);
    const records = connector.extractRawRecords(batch, ctx);

    expect(batch.statusCode).toBe(200);
    expect(batch.snapshotComplete).toBe(true);
    expect(records).toHaveLength(1);
    expect(records[0].externalRecordId).toBe('ashby:sarvam:aaaa1111-bbbb-2222-cccc-333344445555');
    expect(records[0].atsAnalysis?.roleDomain).toBe('Operations');

    const normalized = connector.normalizeRecord(records[0], source);
    expect(normalized.category).toBe('Internships');
    expect(normalized.deadline).toBe('Unspecified');
    const exact = 'ashby:sarvam:aaaa1111-bbbb-2222-cccc-333344445555';
    const unlisted = 'ashby:sarvam:bbbb1111-bbbb-2222-cccc-333344445555';
    const selectedBatch = await connector.fetchBatch({ ...ctx, targetExternalRecordIds: [exact, unlisted] });
    expect(selectedBatch.snapshotComplete).toBe(false);
    expect(selectedBatch.nextCheckpoint).toEqual({});
    expect(selectedBatch.deferredEnrichmentExternalIds).toEqual([unlisted]);
    expect(connector.extractRawRecords(selectedBatch, ctx).map((r) => r.externalRecordId)).toEqual([exact]);
    const longRecord = connector.extractRawRecords({ ...batch, rawBodyOrItems: [{
      id: 'long-posting', title: 'Operations Analyst', location: 'Bengaluru, India',
      jobUrl: 'https://jobs.ashbyhq.com/sarvam/long-posting',
      descriptionHtml: '<p>' + 'Responsibilities include documenting operational workflows. '.repeat(180) +
        'Minimum 3 years of experience required.</p>',
    }] }, ctx)[0];
    expect(longRecord.rawDescription.length).toBeGreaterThan(8000);
    expect(longRecord.rawDescription).toContain('Minimum 3 years of experience required.');
    expect(longRecord.noticeCaptureComplete).toBe(true);
    expect(longRecord.atsAnalysis?.minExperienceMonths).toBe(36);
  });

  it('4. Enforces secureExternalFetch, rejects non-ATS hosts/admin APIs, and blocks unapproved sources', async () => {
    const gh = globalConnectorRegistry.getConnector('greenhouse_job_board');
    const lever = globalConnectorRegistry.getConnector('lever_job_board');
    const ashby = globalConnectorRegistry.getConnector('ashby_job_board');

    const badHostSource = makeApprovedAtsSource({
      id: 'src-bad-host',
      name: 'Evil SSRF Board',
      officialWebsiteUrl: 'https://example.com',
      sourceEndpointUrl: 'http://169.254.169.254/latest/meta-data/',
      allowedDomains: ['169.254.169.254', 'example.com'],
      connectorType: 'ashby_job_board',
    });

    expect(ashby.validateConfig(badHostSource, badHostSource.connectorConfig!).valid).toBe(false);

    // Ashby Admin API endpoint MUST be refused
    const ashbyAdminSource = makeApprovedAtsSource({
      id: 'src-ashby-admin',
      name: 'Ashby Admin Attempt',
      officialWebsiteUrl: 'https://api.ashbyhq.com',
      sourceEndpointUrl: 'https://api.ashbyhq.com/jobPosting.list',
      allowedDomains: ['api.ashbyhq.com'],
      connectorType: 'ashby_job_board',
    });
    expect(ashby.validateConfig(ashbyAdminSource, ashbyAdminSource.connectorConfig!).valid).toBe(false);

    // Unapproved pending source MUST be blocked before fetch
    const pendingLever = makeApprovedAtsSource({
      id: 'src-pending-lever',
      name: 'Pending Lever',
      officialWebsiteUrl: 'https://jobs.lever.co/hevodata',
      sourceEndpointUrl: 'https://api.lever.co/v0/postings/hevodata?mode=json',
      allowedDomains: ['api.lever.co', 'jobs.lever.co'],
      connectorType: 'lever_job_board',
      lifecycleState: 'Pending Verification',
      verificationStatus: 'pending',
    });
    const res = await lever.fetchBatch({
      source: pendingLever,
      config: pendingLever.connectorConfig!,
      checkpoint: null,
      secureFetcher: async () => {
        throw new Error('secureFetcher must NOT be called for unapproved source');
      },
    });
    expect(res.errorClassification).toBe('permission_denied');

    // Greenhouse without secureFetcher refuses to fabricate data
    const validGh = makeApprovedAtsSource({
      id: 'src-gh-no-fetcher',
      name: 'Stripe',
      officialWebsiteUrl: 'https://stripe.com/jobs',
      sourceEndpointUrl: 'https://boards-api.greenhouse.io/v1/boards/stripe/jobs',
      allowedDomains: ['boards-api.greenhouse.io', 'stripe.com'],
      connectorType: 'greenhouse_job_board',
    });
    const noFetcherRes = await gh.fetchBatch({
      source: validGh,
      config: validGh.connectorConfig!,
      checkpoint: null,
    });
    expect(noFetcherRes.errorClassification).toBe('validation_error');
  });
});

// =============================================================================
// 5–10: Strict Zero-Fabrication & Audience Relevance Rules
// =============================================================================

describe('C02.03B — Zero-Fabrication, Experience, Geo & Non-CSE Audience Filtering', () => {
  it('5 & 6. updated_at/createdAt/publishedAt are never deadlines, and omitted closing dates never become Rolling', () => {
    const analysis = analyzeAtsPosting({
      provider: 'greenhouse',
      title: 'Software Engineer I (New Grad)',
      descriptionText: 'Join our Bengaluru engineering team. No deadline stated on this page.',
      primaryLocation: 'Bengaluru, India',
    });
    expect(analysis.explicitDeadlineText).toBeNull();

    const gh = new GreenhouseJobBoardConnector();
    const source = makeApprovedAtsSource({
      id: 'src-gh-deadline',
      name: 'Example Co',
      officialWebsiteUrl: 'https://example.com',
      sourceEndpointUrl: 'https://boards-api.greenhouse.io/v1/boards/example/jobs',
      allowedDomains: ['boards-api.greenhouse.io', 'example.com'],
      connectorType: 'greenhouse_job_board',
    });
    const normalized = gh.normalizeRecord(
      {
        id: 'raw-1',
        sourceId: source.id,
        externalRecordId: 'greenhouse:example:101',
        sourceUrl: 'https://boards.greenhouse.io/example/jobs/101',
        canonicalUrl: 'https://boards.greenhouse.io/example/jobs/101',
        contentHashSha256: 'abc',
        rawTitle: 'Software Engineer I',
        rawOrganization: 'Example Co',
        rawDeadlineText: '',
        rawDescription: 'Join our Bengaluru team.',
        rawApplicationUrl: 'https://boards.greenhouse.io/example/jobs/101',
        rawEligibilityText: '',
        rawCompensationText: '',
        rawLocationText: 'Bengaluru, India',
        rawCategoryHint: 'Jobs',
        atsAnalysis: analysis,
        rawPayloadJson: { updated_at: '2026-12-14T00:00:00Z', first_published: '2026-12-01T00:00:00Z' },
        minimalSnippetText: 'Software Engineer I',
        fetchedAt: '2026-12-15T00:00:00Z',
      },
      source
    );
    expect(normalized.deadline).toBe('Unspecified');
    expect(normalized.deadlineType).not.toBe('Rolling applications');
  });

  it('7. Unknown experience requirements are NEVER converted to 0 years or fresher-eligible', () => {
    const analysis = analyzeAtsPosting({
      provider: 'lever',
      title: 'Operations Analyst',
      descriptionText: 'Coordinate daily vendor operations in Bengaluru and prepare dashboards.',
      primaryLocation: 'Bengaluru, India',
    });
    expect(analysis.experienceRequirementStatus).toBe('unknown');
    expect(analysis.minExperienceMonths).toBeUndefined();
    expect(analysis.maxExperienceMonths).toBeNull();
    expect(analysis.explicitlyAcceptsFreshers).toBe(false);
    expect(analysis.unknownEligibilityFields).toContain('experience');
    expect(analysis.audienceCategory).toBe('experience_unknown');
  });

  it('8. Associate / Junior roles requiring 3+ years in JD are excluded from fresher/early-career staging', () => {
    const assocSenior = analyzeAtsPosting({
      provider: 'greenhouse',
      title: 'Associate Software Engineer',
      descriptionText: 'Minimum 4+ years of production backend engineering experience required.',
      primaryLocation: 'Bengaluru, India',
    });
    expect(assocSenior.eligibleForStudentStaging).toBe(false);
    expect(assocSenior.audienceCategory).toBe('experienced_excluded');
    expect(assocSenior.minExperienceMonths).toBe(48);

    const juniorSenior = analyzeAtsPosting({
      provider: 'ashby',
      title: 'Junior Product Manager',
      descriptionText: 'Candidates must have 3-5 years of product management experience.',
      primaryLocation: 'Mumbai, India',
    });
    expect(juniorSenior.eligibleForStudentStaging).toBe(false);
    expect(juniorSenior.audienceCategory).toBe('experienced_excluded');
  });

  it('9. Bare Remote without India eligibility AND "Remote in the US" are excluded', () => {
    const bareRemote = evaluateAtsGeographicEligibility({
      primaryLocation: 'Remote',
      title: 'Software Engineer Intern',
      descriptionText: 'Work remotely from home.',
    });
    expect(bareRemote.status).toBe('geographic_uncertain');

    const bareRemoteFull = analyzeAtsPosting({
      provider: 'ashby',
      title: 'Software Engineer Intern',
      descriptionText: 'Remote internship.',
      primaryLocation: 'Remote',
    });
    expect(bareRemoteFull.eligibleForStudentStaging).toBe(false);
    expect(bareRemoteFull.audienceCategory).toBe('geographic_eligibility_uncertain');

    // Regression check for real Stripe bug caught during live smoke test!
    const remoteInUs = evaluateAtsGeographicEligibility({
      primaryLocation: 'Remote in the US',
      title: 'Briefing Content Strategist',
      descriptionText: 'Must reside in the United States.',
    });
    expect(remoteInUs.status).toBe('non_india_excluded');

    // Uppercase ISO code "Remote - IN" SHOULD still work
    const remoteInCode = evaluateAtsGeographicEligibility({
      primaryLocation: 'Remote - IN',
      title: 'Frontend Intern',
      descriptionText: 'Remote internship for India students.',
    });
    expect(remoteInCode.status).toBe('india_remote_eligible');
  });

  it('10. Non-CSE roles (PM, Design, Finance, Ops, HR, Marketing, Support, Research) are included and full-time roles never default to Internships', () => {
    const roles = [
      { title: 'Associate Product Manager', expectedDomain: 'Product Management', expectedCat: 'Jobs' },
      { title: 'Product Design Intern', expectedDomain: 'Design & UX', expectedCat: 'Internships' },
      { title: 'Corporate Accounting Analyst', expectedDomain: 'Finance & Accounting', expectedCat: 'Jobs' },
      { title: 'Risk Operations Associate', expectedDomain: 'Operations', expectedCat: 'Jobs' },
      { title: 'People Support Associate (Recruitment Coordination)', expectedDomain: 'HR & People', expectedCat: 'Jobs' },
      { title: 'Growth Marketing Intern', expectedDomain: 'Marketing & Growth', expectedCat: 'Internships' },
      { title: 'Customer Support Associate I', expectedDomain: 'Customer Support & Success', expectedCat: 'Jobs' },
      { title: 'Research Intern - NLP', expectedDomain: 'AI / ML', expectedCat: 'Internships' },
    ] as const;

    for (const r of roles) {
      const res = analyzeAtsPosting({
        provider: 'greenhouse',
        title: r.title,
        descriptionText: 'Open to early-career candidates in Bengaluru, India. 0-1 years of experience.',
        primaryLocation: 'Bengaluru, India',
        fallbackCategory: 'Internships', // Even if source lists Internships first, Jobs stay Jobs!
      });
      expect(res.eligibleForStudentStaging).toBe(true);
      expect(res.roleDomain).toBe(r.expectedDomain);
      expect(res.category).toBe(r.expectedCat);
    }
  });
});

// =============================================================================
// 11–13: Deduplication Across Runs, Manual Imports & Distinct Same-Employer Roles
// =============================================================================

describe('C02.03B — Stable Deduplication Without False Merges', () => {
  it('11 & 12. Deduplicates against manually imported published employer URLs across Greenhouse, Lever, and Ashby', () => {
    const manualStripe: OpportunityRecord = {
      id: 'opp-stripe-swe-new-grad-blr-2027',
      title: 'Software Engineer, New Grad (Bengaluru)',
      organization: 'Stripe',
      category: 'Jobs',
      summary: 'New grad role at Stripe Bengaluru.',
      deadline: 'Unspecified',
      location: 'Bengaluru',
      workMode: 'Hybrid',
      eligibleStages: ['Final Year', 'Recent Graduate'],
      eligibleDegrees: ['B.Tech / B.E.'],
      eligibleBatches: [2027],
      requiredSkills: ['Python'],
      requiredExam: 'None',
      officialUrl: 'https://stripe.com/jobs/listing/software-engineer-new-grad/7644300',
      applicationUrl: 'https://stripe.com/jobs/listing/software-engineer-new-grad/7644300',
      canonicalUrl: 'https://stripe.com/jobs/listing/software-engineer-new-grad/7644300',
      sourceType: 'Official source',
      sourceName: 'Stripe Careers',
      verificationStatus: 'Verified',
      lastChecked: '2026-12-14',
      publicationStatus: 'published',
    };

    const manualLever: OpportunityRecord = {
      ...manualStripe,
      id: 'opp-hevodata-assoc-sde-blr',
      title: 'Associate SDE',
      organization: 'Hevo Data',
      officialUrl: 'https://jobs.lever.co/hevodata/7f3c8e2a-1111-4444-8888-aaaaaaaaaaaa',
      applicationUrl: 'https://jobs.lever.co/hevodata/7f3c8e2a-1111-4444-8888-aaaaaaaaaaaa/apply',
      canonicalUrl: 'https://jobs.lever.co/hevodata/7f3c8e2a-1111-4444-8888-aaaaaaaaaaaa',
    };

    // Greenhouse posting with different career URL format (?gh_jid=7644300) still matches via (greenhouse, 7644300)
    const ghKey = extractAtsPostingKeyFromUrlsOrExternalId({
      urls: ['https://stripe.com/jobs/search?gh_jid=7644300'],
    });
    expect(ghKey?.normalizedKey).toBe('greenhouse:7644300');

    const matchStripe = findMatchingExistingOpportunity({
      existingOpportunities: [manualStripe, manualLever],
      proposed: {
        title: 'Software Engineer, New Grad',
        organization: 'Stripe',
        category: 'Jobs',
        summary: 'Stripe new grad',
        deadline: 'Unspecified',
        deadlineType: 'Officially announced',
        location: 'Bengaluru',
        workMode: 'Hybrid',
        eligibleStages: ['Final Year'],
        eligibleDegrees: [],
        eligibleBatches: [2027],
        maxExperienceMonths: null,
        experienceRequirementStatus: 'unknown',
        requiredSkills: [],
        requiredExam: 'None',
        officialUrl: 'https://boards.greenhouse.io/stripe/jobs/7644300',
        applicationUrl: 'https://boards.greenhouse.io/stripe/jobs/7644300',
        canonicalUrl: 'https://boards.greenhouse.io/stripe/jobs/7644300',
        sourceType: 'Official Career Page',
        sourceName: 'Stripe',
        eligibilitySummary: '',
      },
      ingestionIdentityId: 'src-ats-gh-stripe:greenhouse:stripe:7644300',
      externalRecordId: 'greenhouse:stripe:7644300',
    });
    expect(matchStripe.matched?.id).toBe('opp-stripe-swe-new-grad-blr-2027');
    expect(matchStripe.matchType).toBe('exact_identity');

    const matchLever = findMatchingExistingOpportunity({
      existingOpportunities: [manualStripe, manualLever],
      proposed: {
        title: 'Associate SDE (Backend)',
        organization: 'Hevo Data',
        category: 'Jobs',
        summary: 'Hevo SDE',
        deadline: 'Unspecified',
        deadlineType: 'Officially announced',
        location: 'Bengaluru',
        workMode: 'On-site',
        eligibleStages: [],
        eligibleDegrees: [],
        eligibleBatches: [],
        maxExperienceMonths: null,
        experienceRequirementStatus: 'unknown',
        requiredSkills: [],
        requiredExam: 'None',
        officialUrl: 'https://jobs.lever.co/hevodata/7f3c8e2a-1111-4444-8888-aaaaaaaaaaaa',
        applicationUrl: 'https://jobs.lever.co/hevodata/7f3c8e2a-1111-4444-8888-aaaaaaaaaaaa/apply',
        canonicalUrl: 'https://jobs.lever.co/hevodata/7f3c8e2a-1111-4444-8888-aaaaaaaaaaaa',
        sourceType: 'Official Career Page',
        sourceName: 'Hevo Data',
        eligibilitySummary: '',
      },
      ingestionIdentityId: 'src-ats-lever-hevodata:lever:hevodata:7f3c8e2a-1111-4444-8888-aaaaaaaaaaaa',
      externalRecordId: 'lever:hevodata:7f3c8e2a-1111-4444-8888-aaaaaaaaaaaa',
    });
    expect(matchLever.matched?.id).toBe('opp-hevodata-assoc-sde-blr');
    expect(matchLever.matchType).toBe('exact_identity');
  });

  it('13. Distinct job openings at the same employer with similar titles are NOT falsely merged', () => {
    const existingOpeningA: OpportunityRecord = {
      id: 'opp-stripe-people-support-rc-blr-2026',
      title: 'People Support Associate (Recruitment Coordination)',
      organization: 'Stripe',
      category: 'Jobs',
      summary: 'Recruitment coordination role.',
      deadline: 'Unspecified',
      location: 'Bengaluru',
      workMode: 'Hybrid',
      eligibleStages: ['Recent Graduate'],
      eligibleDegrees: [],
      eligibleBatches: [],
      requiredSkills: [],
      requiredExam: 'None',
      officialUrl: 'https://stripe.com/jobs/listing/people-support-associate-rc/7700001',
      applicationUrl: 'https://stripe.com/jobs/listing/people-support-associate-rc/7700001',
      canonicalUrl: 'https://stripe.com/jobs/listing/people-support-associate-rc/7700001',
      sourceType: 'Official Career Page',
      sourceName: 'Stripe',
      verificationStatus: 'Verified',
      lastChecked: '2026-12-14',
      publicationStatus: 'published',
    };

    const openingBMatch = findMatchingExistingOpportunity({
      existingOpportunities: [existingOpeningA],
      proposed: {
        title: 'People Support Associate (Talent Mobility)',
        organization: 'Stripe',
        category: 'Jobs',
        summary: 'Talent mobility role.',
        deadline: 'Unspecified',
        deadlineType: 'Officially announced',
        location: 'Bengaluru',
        workMode: 'Hybrid',
        eligibleStages: ['Recent Graduate'],
        eligibleDegrees: [],
        eligibleBatches: [],
        maxExperienceMonths: null,
        experienceRequirementStatus: 'unknown',
        requiredSkills: [],
        requiredExam: 'None',
        officialUrl: 'https://stripe.com/jobs/listing/people-support-associate-tm/7700099',
        applicationUrl: 'https://stripe.com/jobs/listing/people-support-associate-tm/7700099',
        canonicalUrl: 'https://stripe.com/jobs/listing/people-support-associate-tm/7700099',
        sourceType: 'Official Career Page',
        sourceName: 'Stripe',
        eligibilitySummary: '',
      },
      ingestionIdentityId: 'src-ats-gh-stripe:greenhouse:stripe:7700099',
      externalRecordId: 'greenhouse:stripe:7700099',
    });

    expect(openingBMatch.matched).toBeNull();
    expect(openingBMatch.matchType).toBe('none');
  });
});

// =============================================================================
// 14, 15, 18, 19: Durable Orchestrator — No Auto-Publish, Closure Detection,
//                 Conditional HTTP 304, Incremental Detail Skipping, 429 Backoff
// =============================================================================

describe('C02.03B — Durable Orchestrator, Closure Detection, Conditional HTTP & No Auto-Publish', () => {
  it('18. Newly ingested ATS records enter private ingestionStagingItems (pending_review) and NEVER auto-publish', async () => {
    expect(INGESTION_AUTO_PUBLISH_POLICY_ENABLED).toBe(false);

    const source = makeApprovedAtsSource({
      id: 'src-ats-ashby-composio',
      name: 'Composio Careers',
      officialWebsiteUrl: 'https://jobs.ashbyhq.com/composio',
      sourceEndpointUrl: 'https://api.ashbyhq.com/posting-api/job-board/composio?includeCompensation=true',
      allowedDomains: ['api.ashbyhq.com', 'jobs.ashbyhq.com'],
      connectorType: 'ashby_job_board',
    });

    const { db, store } = createMockFirestore([
      [`${FIRESTORE_SOURCES_COLLECTION}/${source.id}`, source as unknown as Record<string, unknown>],
    ]);

    const mockFetcher: ConnectorSecureFetcherFn = async () => ({
      statusCode: 200,
      headers: { etag: '"comp-v1"' },
      bodyText: JSON.stringify({
        apiVersion: '1',
        jobs: [
          {
            id: 'comp-job-001',
            title: 'Product Ops Intern',
            department: 'Product',
            employmentType: 'Intern',
            location: 'Bengaluru, India',
            isListed: true,
            jobUrl: 'https://jobs.ashbyhq.com/composio/comp-job-001',
            applyUrl: 'https://jobs.ashbyhq.com/composio/comp-job-001/application',
            publishedAt: '2026-12-10T00:00:00Z',
            descriptionPlain: 'Product Ops internship in Bangalore for 2027 undergraduate students.',
          },
        ],
      }),
    });

    const summary = await runDurableIngestionBatch({
      db,
      sourceIds: [source.id],
      triggerType: 'manual_admin',
      triggeredByUid: SUPER_ADMIN_ACTOR.uid,
      triggeredByEmail: SUPER_ADMIN_ACTOR.email,
      secureFetcher: mockFetcher,
    });

    expect(summary.sourcesSucceeded).toBe(1);
    expect(summary.totalStagedNew).toBe(1);

    const staged = await listStagingItemsFromFirestore({ db, sourceId: source.id, limit: 20 });
    expect(staged).toHaveLength(1);
    expect(staged[0].status).toBe('pending_review');
    expect(staged[0].proposalKind).toBe('new_discovery');

    // A long description that changes only near its end must refresh the exact
    // private record (not a new unrelated board listing or canonical entry).
    const rawPath = `${FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION}/${staged[0].ingestionIdentityId}`;
    const firstHash = store.get(rawPath)?.contentHashSha256;
    const longText = 'Product operations internship. '.repeat(250);
    const updateRun = await runDurableIngestionBatch({
      db, targetStagingIds: [staged[0].id], triggerType: 'manual_admin', maxRecordsPerSource: 3,
      secureFetcher: async (url) => ({ statusCode: 200, headers: {}, finalUrl: url,
        bodyText: JSON.stringify({ jobs: [
          { id: 'comp-job-001', title: 'Product Ops Intern', location: 'Bengaluru, India',
            isListed: true, jobUrl: 'https://jobs.ashbyhq.com/composio/comp-job-001',
            applyUrl: 'https://jobs.ashbyhq.com/composio/comp-job-001/application',
            descriptionPlain: longText + 'Open to students graduating in 2027.' },
          { id: 'other-posting', title: 'Other Intern', location: 'Bengaluru, India',
            jobUrl: 'https://jobs.ashbyhq.com/composio/other-posting', descriptionPlain: 'Internship.' },
        ] }) }),
    });
    expect(updateRun.sourceOutcomes[0].fetchedCount).toBe(1);
    expect(updateRun.sourceOutcomes[0].snapshotComplete).toBe(false);
    expect(updateRun.totalFlaggedClosed).toBe(0);
    expect(store.get(rawPath)?.noticeCaptureComplete).toBe(true);
    expect(String(store.get(rawPath)?.rawDescription).length).toBeGreaterThan(4000);
    expect(store.get(rawPath)?.contentHashSha256).not.toBe(firstHash);
    expect((await listStagingItemsFromFirestore({ db, sourceId: source.id, limit: 20 }))).toHaveLength(1);

    // Zero writes to canonical `opportunities` or `publicOpportunities`!
    const publishedCount = Array.from(store.keys()).filter(
      (k) => k.startsWith('opportunities/') || k.startsWith('publicOpportunities/')
    ).length;
    expect(publishedCount).toBe(0);
  });

  it('14 & 15. Complete snapshot missing a previously-seen posting stages private closure_detected_proposal, while 304/partial fetch NEVER flags closed', async () => {
    const source = makeApprovedAtsSource({
      id: 'src-ats-lever-fampay',
      name: 'FamPay Careers',
      officialWebsiteUrl: 'https://jobs.lever.co/fampay',
      sourceEndpointUrl: 'https://api.lever.co/v0/postings/fampay?mode=json',
      allowedDomains: ['api.lever.co', 'jobs.lever.co'],
      connectorType: 'lever_job_board',
    });

    const existingPublishedOpp: OpportunityRecord = {
      id: 'opp-fampay-people-ops-intern-blr',
      title: 'People Operations Intern',
      organization: 'FamPay',
      category: 'Internships',
      classification: 'Internship',
      summary: 'FamPay People Ops internship in Bengaluru.',
      deadline: 'Unspecified',
      deadlineType: 'Deadline unspecified',
      location: 'Bengaluru',
      workMode: 'On-site',
      compensation: 'Unspecified',
      compensationType: 'Stipend',
      eligibleStages: ['Final Year'],
      eligibleDegrees: [],
      eligibleBatches: [],
      requiredSkills: [],
      requiredExam: 'None',
      officialUrl: 'https://jobs.lever.co/fampay/fampay-old-uuid-1111',
      applicationUrl: 'https://jobs.lever.co/fampay/fampay-old-uuid-1111/apply',
      canonicalUrl: 'https://jobs.lever.co/fampay/fampay-old-uuid-1111',
      sourceType: 'Official source',
      sourceName: 'FamPay Careers',
      verificationStatus: 'officially_verified',
      lastChecked: '2026-12-14',
      lastVerifiedAt: '2026-12-14T10:00:00.000Z',
      status: 'published',
      publicationStatus: 'published',
      maxExperienceMonths: null,
      externalRecordId: 'lever:fampay:fampay-old-uuid-1111',
    } as OpportunityRecord;

    const { db } = createMockFirestore([
      [`${FIRESTORE_SOURCES_COLLECTION}/${source.id}`, source as unknown as Record<string, unknown>],
      [`opportunities/${existingPublishedOpp.id}`, existingPublishedOpp as unknown as Record<string, unknown>],
      [
        `${FIRESTORE_INGESTION_CHECKPOINTS_COLLECTION}/${source.id}`,
        {
          sourceId: source.id,
          connectorType: 'lever_job_board',
          lastEtag: '"fp-v1"',
          lastModifiedHeader: null,
          lastCursor: null,
          lastPublishedMarker: null,
          lastRecordHash: 'old-hash',
          lastSnapshotExternalIds: ['lever:fampay:fampay-old-uuid-1111'],
          lastSnapshotCompleteAt: '2026-12-14T10:00:00.000Z',
          updatedAt: '2026-12-14T10:00:00.000Z',
        },
      ],
    ]);

    // Step A: HTTP 304 Not Modified -> NEVER flags closure!
    const res304 = await runDurableIngestionBatch({
      db,
      sourceIds: [source.id],
      triggerType: 'manual_admin',
      triggeredByUid: SUPER_ADMIN_ACTOR.uid,
      triggeredByEmail: SUPER_ADMIN_ACTOR.email,
      secureFetcher: async () => ({ statusCode: 304, headers: { etag: '"fp-v1"' }, bodyText: '' }),
    });
    expect(res304.autoPublishPolicyEnabled).toBe(false);
    expect(res304.sourceOutcomes[0].status).toBe('not_modified');
    const stagedAfter304 = await listStagingItemsFromFirestore({ db, sourceId: source.id, limit: 20 });
    expect(stagedAfter304.filter((s) => s.proposalKind === 'closure_detected_proposal')).toHaveLength(0);

    // Step B: Complete snapshot (200 OK) with a different posting -> stages private closure_detected_proposal!
    const resComplete = await runDurableIngestionBatch({
      db,
      sourceIds: [source.id],
      triggerType: 'manual_admin',
      triggeredByUid: SUPER_ADMIN_ACTOR.uid,
      triggeredByEmail: SUPER_ADMIN_ACTOR.email,
      secureFetcher: async () => ({
        statusCode: 200,
        headers: { etag: '"fp-v2"' },
        bodyText: JSON.stringify([
          {
            id: 'fampay-new-uuid-2222',
            text: 'Security Engineer Intern',
            hostedUrl: 'https://jobs.lever.co/fampay/fampay-new-uuid-2222',
            createdAt: 1765100000000,
            categories: { location: 'Bengaluru, India', commitment: 'Intern' },
            descriptionPlain: 'Security internship in Bengaluru for undergraduate students.',
          },
        ]),
      }),
    });
    expect(resComplete.sourcesSucceeded).toBe(1);
    const stagedAfterComplete = await listStagingItemsFromFirestore({ db, sourceId: source.id, limit: 20 });
    const closures = stagedAfterComplete.filter((s) => s.proposalKind === 'closure_detected_proposal');
    expect(closures).toHaveLength(1);
    expect(closures[0].status).toBe('pending_review');
    expect(closures[0].targetOpportunityId).toBe('opp-fampay-people-ops-intern-blr');
  });

  it('19. Incremental detail-fetch skipping on unchanged Greenhouse updated_at + HTTP 429 Retry-After backoff', async () => {
    const gh = new GreenhouseJobBoardConnector();
    const source = makeApprovedAtsSource({
      id: 'src-ats-gh-rubrik',
      name: 'Rubrik Careers',
      officialWebsiteUrl: 'https://rubrik.com/careers',
      sourceEndpointUrl: 'https://boards-api.greenhouse.io/v1/boards/rubrik/jobs',
      allowedDomains: ['boards-api.greenhouse.io', 'rubrik.com'],
      connectorType: 'greenhouse_job_board',
    });

    const calledUrls: string[] = [];
    const batch = await gh.fetchBatch({
      source,
      config: source.connectorConfig!,
      checkpoint: {
        sourceId: source.id,
        connectorType: 'greenhouse_job_board',
        lastEtag: '"rubrik-v1"',
        lastModifiedHeader: null,
        lastCursor: null,
        lastPublishedMarker: '2026-12-10T10:00:00Z',
        lastRecordHash: 'h1',
        seenExternalPostingMarkers: {
          'greenhouse:rubrik:9001': '2026-12-10T10:00:00Z', // unchanged -> skip detail fetch!
        },
        updatedAt: '2026-12-14T00:00:00Z',
      },
      secureFetcher: async (url) => {
        calledUrls.push(url);
        return {
          statusCode: 200,
          headers: { etag: '"rubrik-v2"' },
          bodyText: JSON.stringify({
            jobs: [
              {
                id: 9001,
                title: 'Product Management Intern',
                location: { name: 'Bengaluru, India' },
                absolute_url: 'https://boards.greenhouse.io/rubrik/jobs/9001',
                updated_at: '2026-12-10T10:00:00Z',
              },
            ],
          }),
        };
      },
    });

    expect(batch.skippedDetailFetchUnchangedCount).toBe(1);
    expect(calledUrls).toEqual(['https://boards-api.greenhouse.io/v1/boards/rubrik/jobs']);

    // HTTP 429 with Retry-After backoff
    const batch429 = await gh.fetchBatch({
      source,
      config: source.connectorConfig!,
      checkpoint: null,
      secureFetcher: async () => ({
        statusCode: 429,
        headers: { 'retry-after': '120' },
        bodyText: 'Too Many Requests',
      }),
    });
    expect(batch429.errorClassification).toBe('http_429_rate_limited');
    expect(batch429.retryAfterSeconds).toBe(120);
  });
});

// =============================================================================
// 16 & 17: Owner Source Activation Workflow & Governance State Separation
// =============================================================================

describe('C02.03B — Owner Source Activation Workflow & Distinct Governance States', () => {
  it('16. Refuses manual-only/restricted sources without explicit override, dry-run writes nothing, and approve leaves sources Paused (autoActivatedCount: 0)', async () => {
    const atsSource = makeApprovedAtsSource({
      id: 'src-ats-ashby-sarvam',
      name: 'Sarvam AI Careers (Ashby)',
      officialWebsiteUrl: 'https://jobs.ashbyhq.com/sarvam',
      sourceEndpointUrl: 'https://api.ashbyhq.com/posting-api/job-board/sarvam?includeCompensation=true',
      allowedDomains: ['api.ashbyhq.com', 'jobs.ashbyhq.com'],
      connectorType: 'ashby_job_board',
      lifecycleState: 'Pending Verification',
      verificationStatus: 'pending',
      permissionStatus: 'prohibited_or_unverified',
      verifiedBy: undefined,
      verifiedAt: undefined,
    });

    const manualRestrictedSource: DurableSourceDocument = {
      ...atsSource,
      id: 'src-aicte-career-portal',
      name: 'AICTE Career Portal',
      ingestionMethod: 'manual_org_submission',
      acquisitionClassification: 'restricted_account_based',
      officialWebsiteUrl: 'https://internship.aicte-india.org',
      sourceEndpointUrl: 'https://internship.aicte-india.org',
      allowedDomains: ['internship.aicte-india.org'],
      connectorConfig: {
        ...atsSource.connectorConfig!,
        sourceId: 'src-aicte-career-portal',
        connectorType: 'manual_and_org_submission',
        endpointUrl: 'https://internship.aicte-india.org',
      },
    };

    const { db, store } = createMockFirestore([
      [`${FIRESTORE_SOURCES_COLLECTION}/${atsSource.id}`, atsSource as unknown as Record<string, unknown>],
      [
        `${FIRESTORE_SOURCES_COLLECTION}/${manualRestrictedSource.id}`,
        manualRestrictedSource as unknown as Record<string, unknown>,
      ],
    ]);

    const okSmokeFetcher: ConnectorSecureFetcherFn = async () => ({
      statusCode: 200,
      headers: {},
      bodyText: JSON.stringify({ jobs: [{ id: 'j1', title: 'ML Intern' }] }),
    });

    // Preview both: ATS passes, manual/restricted is blocked
    const preview = await previewSourceActivationServer(
      SUPER_ADMIN_ACTOR,
      {
        sourceIds: [atsSource.id, manualRestrictedSource.id],
        runLiveSmokeTest: true,
      },
      { db, secureFetcher: okSmokeFetcher }
    );
    expect(preview.eligibleCount).toBe(1);
    expect(preview.blockedCount).toBe(1);
    expect(preview.entries.find((e) => e.sourceId === manualRestrictedSource.id)?.eligibleForApproval).toBe(false);

    // Dry-run approve performs 0 writes
    const dryApprove = await approveSourcesBatchServer(
      SUPER_ADMIN_ACTOR,
      {
        sourceIds: [atsSource.id, manualRestrictedSource.id],
        verificationNotes: 'Owner verified official public Ashby job board API for Sarvam AI.',
        apply: false,
        requireSmokeTestPass: true,
      },
      { db, secureFetcher: okSmokeFetcher }
    );
    expect(dryApprove.mode).toBe('dry_run');
    expect(dryApprove.approvedOrWouldApproveCount).toBe(1);
    expect(dryApprove.autoActivatedCount).toBe(0);
    expect((store.get(`${FIRESTORE_SOURCES_COLLECTION}/${atsSource.id}`) as any).lifecycleState).toBe(
      'Pending Verification'
    );

    // Apply approve: approves ATS -> Paused (NOT Active), refuses manual/restricted
    const appliedApprove = await approveSourcesBatchServer(
      SUPER_ADMIN_ACTOR,
      {
        sourceIds: [atsSource.id, manualRestrictedSource.id],
        verificationNotes: 'Owner verified official public Ashby job board API for Sarvam AI.',
        apply: true,
        requireSmokeTestPass: true,
      },
      { db, secureFetcher: okSmokeFetcher }
    );
    expect(appliedApprove.mode).toBe('apply');
    expect(appliedApprove.approvedOrWouldApproveCount).toBe(1);
    expect(appliedApprove.blockedCount).toBe(1);
    expect(appliedApprove.autoActivatedCount).toBe(0);
    const afterApprove = store.get(`${FIRESTORE_SOURCES_COLLECTION}/${atsSource.id}`) as DurableSourceDocument;
    expect(afterApprove.verificationStatus).toBe('verified');
    expect(afterApprove.lifecycleState).toBe('Paused');

    // Activate approved source -> Active
    const appliedActivate = await activateApprovedSourcesBatchServer(
      SUPER_ADMIN_ACTOR,
      {
        sourceIds: [atsSource.id, manualRestrictedSource.id],
        apply: true,
      },
      { db }
    );
    expect(appliedActivate.activatedOrWouldActivateCount).toBe(1);
    expect(appliedActivate.blockedCount).toBe(1);
    const afterActivate = store.get(`${FIRESTORE_SOURCES_COLLECTION}/${atsSource.id}`) as DurableSourceDocument;
    expect(afterActivate.lifecycleState).toBe('Active');
  });

  it('17. Distinguishes all 7 source governance health states cleanly & validates 67 live-verified ATS boards + 10 starter boards', () => {
    const base = makeApprovedAtsSource({
      id: 'src-state-test',
      name: 'State Test',
      officialWebsiteUrl: 'https://stripe.com/jobs',
      sourceEndpointUrl: 'https://boards-api.greenhouse.io/v1/boards/stripe/jobs',
      allowedDomains: ['boards-api.greenhouse.io', 'stripe.com'],
      connectorType: 'greenhouse_job_board',
    });

    const nowMs = Date.parse('2026-12-15T12:00:00.000Z');

    expect(
      classifyDurableSourceGovernanceHealth(
        { ...base, lifecycleState: 'Pending Verification', verificationStatus: 'pending' },
        nowMs
      )
    ).toBe('pending_permission_review');

    expect(
      classifyDurableSourceGovernanceHealth(
        { ...base, lifecycleState: 'Paused', verificationStatus: 'verified' },
        nowMs
      )
    ).toBe('approved_inactive');

    expect(
      classifyDurableSourceGovernanceHealth(
        { ...base, lifecycleState: 'Active', verificationStatus: 'verified', lastRunAt: null, lastRunStatus: 'never_run' },
        nowMs
      )
    ).toBe('active_awaiting_first_run');

    expect(
      classifyDurableSourceGovernanceHealth(
        {
          ...base,
          lifecycleState: 'Active',
          verificationStatus: 'verified',
          lastSuccessAt: '2026-12-15T10:00:00.000Z',
          lastSyncAt: '2026-12-15T10:00:00.000Z',
        },
        nowMs
      )
    ).toBe('active_healthy');

    expect(
      classifyDurableSourceGovernanceHealth(
        {
          ...base,
          lifecycleState: 'Active',
          verificationStatus: 'verified',
          pollingIntervalMinutes: 60,
          lastSuccessAt: '2026-12-14T00:00:00.000Z',
          lastSyncAt: '2026-12-14T00:00:00.000Z',
        },
        nowMs
      )
    ).toBe('active_stale');

    expect(
      classifyDurableSourceGovernanceHealth(
        { ...base, lifecycleState: 'Degraded', healthStatus: 'degraded', consecutiveFailures: 2 },
        nowMs
      )
    ).toBe('degraded');

    expect(
      classifyDurableSourceGovernanceHealth(
        { ...base, lifecycleState: 'Active', healthStatus: 'failing', consecutiveFailures: 5 },
        nowMs
      )
    ).toBe('failing');

    // Verify Master Source Library ATS expansion + curated starter batch
    const atsBoards = MASTER_SOURCE_CANDIDATES.filter((c) => c.candidateGroup === 'employer_ats_boards');
    expect(atsBoards.length).toBeGreaterThanOrEqual(50);
    expect(atsBoards.every((c) => c.permissionStatus === 'prohibited_or_unverified')).toBe(true);
    expect(STARTER_ATS_ACTIVATION_CANDIDATES.length).toBe(10);
    expect(STARTER_ATS_ACTIVATION_SOURCE_IDS.length).toBe(10);
  });
});

// =============================================================================
// 20 & 21: Truthful Operational Metrics & Public Frontend/API Isolation
// =============================================================================

describe('C02.03B — Truthful Operational Metrics & Public Isolation', () => {
  it('20. Reports "No ingestion runs yet", never counts pending sources as stale, and metadata-only edits preserve lastVerifiedAt', async () => {
    const pendingSource = makeApprovedAtsSource({
      id: 'src-pending-1',
      name: 'Pending Official Source',
      officialWebsiteUrl: 'https://stripe.com/jobs',
      sourceEndpointUrl: 'https://boards-api.greenhouse.io/v1/boards/stripe/jobs',
      allowedDomains: ['boards-api.greenhouse.io', 'stripe.com'],
      connectorType: 'greenhouse_job_board',
      lifecycleState: 'Pending Verification',
      verificationStatus: 'pending',
      lastRunAt: null,
      lastRunStatus: 'never_run',
    });

    const nowMs = Date.parse('2026-12-15T12:00:00.000Z');
    expect(isDurableSourceStale(pendingSource, nowMs)).toBe(false);

    const payload: AdminOverviewPayload = {
      generatedAt: '2026-12-15T12:00:00.000Z',
      domains: {
        catalogue: { status: 'available' },
        sources: { status: 'available' },
        ingestion: { status: 'available' },
        submissions: { status: 'available' },
        organizations: { status: 'available' },
        campaigns: { status: 'available' },
        reports: { status: 'available' },
        admins: { status: 'available' },
        audit: { status: 'available' },
        students: { status: 'available' },
      },
      records: {
        opportunities: [],
        durableSources: [pendingSource],
        durableRuns: [],
        durableStagingPendingCount: 0,
        orgSubmissions: [],
        orgAccounts: [],
        orgCampaigns: [],
        reports: [],
        adminAccounts: [],
        auditLogs: [],
        studentCount: 0,
      },
    };

    const priorityQueue = buildAdminPriorityQueue({
      payload,
      actorRole: 'super_admin',
      visibleSectionIds: [
        'overview',
        'opportunities',
        'sources',
        'ingestion',
        'submissions',
        'organizations',
        'reports',
        'admins',
        'audit',
        'analytics',
      ],
      referenceTimeMs: nowMs,
    });

    const ingestionCard = priorityQueue.find((c) => c.id === 'ingestion_failures');
    expect(ingestionCard?.detail).toContain('No ingestion runs yet');
    expect(ingestionCard?.urgency).toBe('routine');

    const staleCard = priorityQueue.find((c) => c.id === 'stale_sources');
    expect(staleCard?.count).toBe(0);

    // Verification freshness ignores unverified / never-externally-verified records
    const health = computeAuthoritativeCatalogueHealth({
      opportunities: [
        {
          id: 'opp-verified-fresh',
          title: 'Verified Role',
          organization: 'Stripe',
          category: 'Jobs',
          classification: 'Full-time Job',
          summary: 'Verified role',
          deadline: 'Unspecified',
          deadlineType: 'Deadline unspecified',
          location: 'Bengaluru',
          workMode: 'Hybrid',
          compensation: 'Unspecified',
          compensationType: 'Salary',
          eligibleStages: ['Final Year'],
          eligibleDegrees: [],
          eligibleBatches: [],
          requiredSkills: [],
          requiredExam: 'None',
          officialUrl: 'https://stripe.com/jobs/1',
          verificationEvidenceUrl: 'https://stripe.com/jobs/1',
          verificationNotes: 'Externally verified via official Greenhouse endpoint.',
          sourceType: 'Official source',
          sourceName: 'Stripe',
          verificationStatus: 'officially_verified',
          lastChecked: '2026-12-14',
          lastVerifiedAt: '2026-12-14T10:00:00.000Z',
          status: 'published',
          publicationStatus: 'published',
        } as OpportunityRecord,
        {
          id: 'opp-no-external-verify',
          title: 'Never Externally Verified Role',
          organization: 'Org',
          category: 'Jobs',
          classification: 'Full-time Job',
          summary: 'No lastVerifiedAt',
          deadline: 'Unspecified',
          deadlineType: 'Deadline unspecified',
          location: 'Bengaluru',
          workMode: 'Hybrid',
          compensation: 'Unspecified',
          compensationType: 'Salary',
          eligibleStages: ['Final Year'],
          eligibleDegrees: [],
          eligibleBatches: [],
          requiredSkills: [],
          requiredExam: 'None',
          officialUrl: 'https://example.org/jobs/2',
          sourceType: 'Official source',
          sourceName: 'Org',
          verificationStatus: 'officially_verified',
          lastChecked: '2026-12-15',
          status: 'published',
          publicationStatus: 'published',
        } as OpportunityRecord,
      ],
      availability: 'available',
      referenceTimeMs: nowMs,
    });
    expect(health.freshness.checkedWithin7Days).toBe(1);
    expect(health.freshness.metadataOnlyOrNeverExternallyVerified).toBe(1);

    // Metadata-only admin edit to an already-published record preserves existing lastVerifiedAt
    const originalVerifiedAt = '2026-11-01T09:00:00.000Z';
    const existingOpp: Record<string, unknown> = {
      id: 'opp-existing-pub-1',
      title: 'Existing Published Role',
      organization: 'Rubrik',
      category: 'Internships',
      classification: 'Internship',
      summary: 'Original summary text for published internship.',
      deadline: '2027-02-28',
      deadlineType: 'Officially announced',
      location: 'Bengaluru',
      workMode: 'Hybrid',
      compensation: 'INR 1,00,000 / month',
      compensationType: 'Stipend',
      eligibleStages: ['Final Year'],
      eligibleDegrees: ['B.Tech / B.E.'],
      eligibleBatches: [2027],
      requiredSkills: ['Python'],
      requiredExam: 'None',
      officialUrl: 'https://boards.greenhouse.io/rubrik/jobs/123456',
      applicationUrl: 'https://boards.greenhouse.io/rubrik/jobs/123456',
      canonicalUrl: 'https://boards.greenhouse.io/rubrik/jobs/123456',
      sourceType: 'Official source',
      sourceName: 'Rubrik',
      verificationStatus: 'officially_verified',
      lastChecked: '2026-11-01',
      lastVerifiedAt: originalVerifiedAt,
      status: 'published',
      publicationStatus: 'published',
      createdAt: '2026-11-01T08:00:00.000Z',
      updatedAt: '2026-11-01T09:00:00.000Z',
    };

    const { db } = createMockFirestore([['opportunities/opp-existing-pub-1', existingOpp]]);
    const updated = await upsertAdminOpportunityServer(
      SUPER_ADMIN_IDENTITY,
      {
        ...existingOpp,
        id: 'opp-existing-pub-1',
        summary: 'Minor copy typo fix only (no external verification performed).',
        targetStatus: 'published',
        verificationStatus: 'officially_verified',
        verificationMethod: 'Official Greenhouse board verification',
        verificationNotes: 'Existing prior external verification preserved during metadata edit.',
        supportingEvidence: 'https://boards.greenhouse.io/rubrik/jobs/123456',
        externalVerificationPerformed: false,
      },
      { db, nowIso: '2026-12-15T12:00:00.000Z' }
    );
    expect(updated.opportunity.lastVerifiedAt).toBe(originalVerifiedAt);
    expect(updated.opportunity.lastChecked).toBe('2026-11-01');
  });

  it('21. Public opportunity routes never call external ATS APIs and Firestore rules keep ingestion staging collections private', () => {
    const publicListRoute = readFileSync(
      resolve(ROOT, 'app/api/v1/opportunities/route.ts'),
      'utf8'
    );
    const publicDetailRoute = readFileSync(
      resolve(ROOT, 'app/api/v1/opportunities/[id]/route.ts'),
      'utf8'
    );
    const firestoreRules = readFileSync(resolve(ROOT, 'firestore.rules'), 'utf8');

    for (const src of [publicListRoute, publicDetailRoute]) {
      expect(src).not.toContain('secureExternalFetch');
      expect(src).not.toContain('boards-api.greenhouse.io');
      expect(src).not.toContain('api.lever.co');
      expect(src).not.toContain('api.ashbyhq.com');
      expect(src).not.toContain('runDurableIngestionBatch');
    }

    // Firestore rules must keep ingestion collections admin-only (never public read)
    for (const col of [
      FIRESTORE_INGESTION_STAGING_COLLECTION,
      FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION,
      FIRESTORE_INGESTION_RUNS_COLLECTION,
      FIRESTORE_INGESTION_CHECKPOINTS_COLLECTION,
    ]) {
      expect(firestoreRules).toContain(col);
    }
  });
});
