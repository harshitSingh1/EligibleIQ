import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import type { Firestore } from 'firebase-admin/firestore';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import {
  CatalogueServiceError,
} from '@/lib/catalogue/server';
import {
  secureExternalFetch,
  type PinnedHttpTransportFn,
} from '@/lib/ingestion/secure-external-fetch';
import type { ConnectorSecureFetcherFn } from '@/lib/ingestion/connectors/connector-registry';
import {
  DurableSourceDocument,
  FIRESTORE_INGESTION_CHECKPOINTS_COLLECTION,
  FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION,
  FIRESTORE_INGESTION_RUNS_COLLECTION,
  FIRESTORE_INGESTION_STAGING_COLLECTION,
  FIRESTORE_SOURCES_COLLECTION,
  computeDeterministicIngestionIdentity,
  getIngestionCheckpointFromFirestore,
  getRawRecordFromFirestore,
  listRawRecordsFromFirestore,
  listStagingItemsFromFirestore,
  upsertSourceInFirestore,
} from '@/lib/ingestion/durable-firestore-store';
import {
  reviewAndPublishStagingItemServer,
  runDurableIngestionBatch,
} from '@/lib/ingestion/durable-ingestion-orchestrator';

const ROOT = resolve(import.meta.dir, '../../..');

// =============================================================================
// Transactional In-Memory Mock Firestore with Failure Injection
// =============================================================================

interface MockDbControls {
  failPrefix?: string | null;
  failRemaining?: number;
}

function createMockFirestore(
  initialEntries: Array<[string, Record<string, unknown>]> = [],
  controls: MockDbControls = {}
) {
  const store = new Map<string, Record<string, unknown>>(
    initialEntries.map(([k, v]) => [k, structuredClone(v)])
  );

  const maybeFail = (path: string) => {
    if (controls.failPrefix && path.startsWith(controls.failPrefix)) {
      if (controls.failRemaining === undefined || controls.failRemaining > 0) {
        if (typeof controls.failRemaining === 'number') {
          controls.failRemaining -= 1;
        }
        throw new Error(`Simulated Firestore persistence failure on ${path}`);
      }
    }
  };

  const makeSnap = (
    colName: string,
    filterFn?: (d: Record<string, unknown>) => boolean,
    max?: number
  ) => {
    let entries = Array.from(store.entries()).filter(([k, v]) => {
      if (!k.startsWith(`${colName}/`)) return false;
      const rest = k.slice(colName.length + 1);
      if (rest.includes('/')) return false;
      return filterFn ? filterFn(v) : true;
    });
    if (typeof max === 'number') {
      entries = entries.slice(0, max);
    }
    return {
      size: entries.length,
      docs: entries.map(([k, v]) => ({
        id: k.slice(colName.length + 1),
        ref: { path: k },
        data: () => structuredClone(v),
      })),
    };
  };

  const makeDocRef = (path: string) => ({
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
      maybeFail(path);
      if (opts?.merge && store.has(path)) {
        store.set(path, { ...structuredClone(store.get(path)!), ...structuredClone(data) });
      } else {
        store.set(path, structuredClone(data));
      }
    },
    delete: async () => {
      maybeFail(path);
      store.delete(path);
    },
  });

  const makeQuery = (
    colName: string,
    filters: Array<(d: Record<string, unknown>) => boolean> = [],
    max?: number
  ) => {
    const applyFilters = (d: Record<string, unknown>) => filters.every((fn) => fn(d));
    return {
      where: (field: string, op: string, value: unknown) => {
        const nextFilter = (d: Record<string, unknown>) => {
          if (op === '==') return d[field] === value;
          if (op === 'in' && Array.isArray(value)) return value.includes(d[field]);
          return true;
        };
        return makeQuery(colName, [...filters, nextFilter], max);
      },
      limit: (n: number) => makeQuery(colName, filters, n),
      get: async () => makeSnap(colName, applyFilters, max),
    };
  };

  const db = {
    collection: (colName: string) => ({
      doc: (id: string) => makeDocRef(`${colName}/${id}`),
      ...makeQuery(colName),
    }),
    runTransaction: async <T>(
      fn: (tx: {
        get: (ref: { path: string }) => Promise<{
          id: string;
          exists: boolean;
          ref: { path: string };
          data: () => Record<string, unknown> | undefined;
        }>;
        set: (
          ref: { path: string },
          data: Record<string, unknown>,
          opts?: { merge?: boolean }
        ) => void;
        delete: (ref: { path: string }) => void;
      }) => Promise<T>
    ): Promise<T> => {
      const stagedWrites: Array<{
        type: 'set' | 'delete';
        path: string;
        data?: Record<string, unknown>;
        merge?: boolean;
      }> = [];

      const tx = {
        get: async (ref: { path: string }) => {
          const val = store.get(ref.path);
          return {
            id: ref.path.split('/').pop()!,
            exists: val !== undefined,
            ref,
            data: () => (val !== undefined ? structuredClone(val) : undefined),
          };
        },
        create: (ref: { path: string }, data: Record<string, unknown>) => {
          stagedWrites.push({
            type: 'set',
            path: ref.path,
            data: structuredClone(data),
          });
        },
        set: (
          ref: { path: string },
          data: Record<string, unknown>,
          opts?: { merge?: boolean }
        ) => {
          stagedWrites.push({
            type: 'set',
            path: ref.path,
            data: structuredClone(data),
            merge: opts?.merge,
          });
        },
        delete: (ref: { path: string }) => {
          stagedWrites.push({ type: 'delete', path: ref.path });
        },
      };

      const result = await fn(tx);

      // Atomic commit check: verify all writes before applying any (simulates rollback on failure)
      for (const op of stagedWrites) {
        maybeFail(op.path);
      }
      for (const op of stagedWrites) {
        if (op.type === 'delete') {
          store.delete(op.path);
        } else if (op.merge && store.has(op.path)) {
          store.set(op.path, {
            ...structuredClone(store.get(op.path)!),
            ...structuredClone(op.data!),
          });
        } else {
          store.set(op.path, structuredClone(op.data!));
        }
      }

      return result;
    },
  } as unknown as Firestore;

  return { db, store };
}

// =============================================================================
// Fixture Builders
// =============================================================================

function makeApprovedSource(overrides: Partial<DurableSourceDocument> = {}): DurableSourceDocument {
  const id = overrides.id ?? 'src-dst-fellowships';
  return {
    id,
    name: 'DST India Official Fellowships API',
    sourceCategory: 'official_government_ministry',
    sourceType: 'Official source',
    ingestionMethod: 'official_api',
    officialWebsiteUrl: 'https://dst.gov.in',
    sourceEndpointUrl: 'https://dst.gov.in/api/v1/opportunities',
    ownerOrganizationId: 'org-dst-india',
    allowedDomains: ['dst.gov.in'],
    countryOrRegionScope: 'Pan-India',
    opportunityCategoriesSupported: ['Fellowships', 'Research', 'Scholarships'],
    educationLevelsSupported: ['Third Year', 'Final Year', 'Recent Graduate'],
    permissionStatus: 'explicit_api_terms',
    permissionBasis: 'Public Government Open API Circular 2026-DST-11.',
    robotsTxtStatus: 'not_applicable',
    termsNotes: 'Attribution required.',
    attributionRequirement: 'Source: DST India',
    evidenceUrls: ['https://dst.gov.in/api/terms'],
    lifecycleState: 'Active',
    verificationStatus: 'verified',
    verifiedByUid: 'admin-super-1',
    verifiedByEmail: 'super@eligibleiq.in',
    verifiedAt: '2026-12-01T10:00:00.000Z',
    verificationNotes: 'Verified official ministry JSON API.',
    pollingIntervalMinutes: 360,
    rateLimitPerMinute: 30,
    timeoutMs: 8000,
    maxRecordsPerRun: 25,
    health: {
      lastAttemptAt: null,
      lastSuccessAt: null,
      consecutiveFailures: 0,
      lastErrorSummary: null,
      totalRecordsDiscovered: 0,
    },
    createdByUid: 'admin-super-1',
    createdAt: '2026-12-01T09:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    connectorConfig: {
      id: `cfg-${id}`,
      sourceId: id,
      connectorType: 'official_api',
      authMode: 'none',
      secretEnvVarName: null,
      endpointUrl: overrides.sourceEndpointUrl ?? 'https://dst.gov.in/api/v1/opportunities',
      httpMethod: 'GET',
      geminiExtractionEnabled: false,
      isEnabled: true,
    },
    ...overrides,
  };
}

function makeActor(overrides: Partial<VerifiedServerIdentity> = {}): VerifiedServerIdentity {
  return {
    uid: 'uid-admin-1',
    email: 'admin@eligibleiq.in',
    emailVerified: true,
    displayName: 'Platform Admin',
    provider: 'firebase',
    authMethod: 'google',
    adminRole: 'admin',
    adminPermissions: [
      'view_admin_dashboard',
      'view_opportunities_cms',
      'create_opportunity',
      'edit_opportunity',
      'publish_opportunity',
      'approve_reject_opportunity',
      'manage_sources',
    ],
    issuedAtSec: 1700000000,
    expiresAtSec: 1999999999,
    tokenHash: 'tok-hash',
    roleStorageAvailable: true,
    ...overrides,
  };
}

function makeDeterministicSecureFetcher(
  routes: Record<
    string,
    (req: {
      url: string;
      headers: Record<string, string>;
    }) => {
      status: number;
      body: string;
      contentType?: string;
      headers?: Record<string, string>;
    }
  >
): {
  secureFetcher: ConnectorSecureFetcherFn;
  requestedUrls: string[];
} {
  const requestedUrls: string[] = [];

  const transport: PinnedHttpTransportFn = async (request) => {
    const urlStr = request.url.href;
    requestedUrls.push(urlStr);
    const handler = routes[urlStr];
    if (!handler) {
      return {
        statusCode: 404,
        headers: { 'content-type': 'text/plain' },
        bodyStream: Readable.from([Buffer.from('Not found', 'utf8')]),
        destroy: () => {},
      };
    }
    const res = handler({ url: urlStr, headers: request.headers });
    return {
      statusCode: res.status,
      headers: {
        'content-type': res.contentType || 'application/json',
        ...(res.headers || {}),
      },
      bodyStream: Readable.from([Buffer.from(res.body, 'utf8')]),
      destroy: () => {},
    };
  };

  const secureFetcher: ConnectorSecureFetcherFn = (url, opts) =>
    secureExternalFetch(url, {
      ...opts,
      dnsResolver: async () => [{ address: '93.184.216.34', family: 4 }],
      transport,
    });

  return { secureFetcher, requestedUrls };
}

// =============================================================================
// 01B.07B Deterministic Regression Test Suite
// =============================================================================

describe('Prompt 01B.07B — Durable Opportunity Ingestion & Private Review Staging', () => {
  it('1. executes full 9-stage lifecycle from authoritative Firestore /sources via 01B.07A transport into private pending_review staging with ZERO auto-publication', async () => {
    const { db, store } = createMockFirestore();
    const activeSource = makeApprovedSource();
    const unapprovedDraftSource = makeApprovedSource({
      id: 'src-unapproved-draft',
      name: 'Unverified Draft Portal',
      lifecycleState: 'Draft',
      verificationStatus: 'pending_verification',
      sourceEndpointUrl: 'https://draft.example.org/api/items',
      allowedDomains: ['draft.example.org'],
    });

    await upsertSourceInFirestore(activeSource, { db });
    await upsertSourceInFirestore(unapprovedDraftSource, { db });

    const { secureFetcher, requestedUrls } = makeDeterministicSecureFetcher({
      'https://dst.gov.in/api/v1/opportunities': () => ({
        status: 200,
        headers: { etag: '"dst-etag-v1"' },
        body: JSON.stringify({
          nextCursor: 'cursor-page-2',
          items: [
            {
              id: 'DST-2027-INSPIRE-01',
              title: 'DST INSPIRE Innovation Research Fellowship 2027',
              organization: 'Department of Science and Technology',
              description:
                'National research fellowship supporting undergraduate and graduate engineering innovators across India.',
              url: 'https://dst.gov.in/fellowships/inspire-2027?utm_source=feed',
              applicationUrl: 'https://dst.gov.in/fellowships/inspire-2027/apply',
              deadline: '2027-05-20',
              compensation: 'INR 40,000 / month',
              eligibility: 'Third Year and Final Year B.Tech students from 2027 and 2028 batches',
              location: 'New Delhi',
              category: 'Fellowships',
            },
          ],
        }),
      }),
    });

    const run = await runDurableIngestionBatch({
      db,
      triggeredBy: 'admin-super-1',
      triggerType: 'manual_admin',
      nowMs: Date.parse('2026-12-09T12:00:00.000Z'),
      secureFetcher,
    });

    // Only approved Active source was fetched; unapproved Draft source was skipped
    expect(requestedUrls).toEqual(['https://dst.gov.in/api/v1/opportunities']);
    expect(run.sourcesEvaluated).toBe(2);
    expect(run.sourcesSucceeded).toBe(1);
    expect(run.sourcesSkipped).toBe(1);
    expect(run.sourcesFailed).toBe(0);
    expect(run.totalStagedNew).toBe(1);

    const draftOutcome = run.sourceOutcomes.find((o) => o.sourceId === 'src-unapproved-draft');
    expect(draftOutcome?.status).toBe('skipped_unapproved');

    // Deterministic ingestion identity preserved across raw & staging
    const expectedIdentity = computeDeterministicIngestionIdentity({
      sourceId: activeSource.id,
      externalRecordId: 'DST-2027-INSPIRE-01',
    });
    const rawDoc = await getRawRecordFromFirestore(expectedIdentity.ingestionIdentityId, { db });
    expect(rawDoc).not.toBeNull();
    expect(rawDoc?.extractionValidationStatus).toBe('valid');
    expect(rawDoc?.observationCount).toBe(1);
    expect(rawDoc?.firstDiscoveredAt).toBe('2026-12-09T12:00:00.000Z');
    expect(rawDoc?.contentHashSha256).toMatch(/^[a-f0-9]{64}$/);

    const stagingItems = await listStagingItemsFromFirestore({ db });
    expect(stagingItems).toHaveLength(1);
    expect(stagingItems[0].proposalKind).toBe('new_discovery');
    expect(stagingItems[0].status).toBe('pending_review');
    expect(stagingItems[0].ingestionIdentityId).toBe(expectedIdentity.ingestionIdentityId);
    expect(stagingItems[0].provenance.extractionVersion).toBeTruthy();
    expect(stagingItems[0].validation.schemaValid).toBe(true);
    expect(stagingItems[0].validation.linkVerificationStatus).toBe('awaiting_verification');

    // Checkpoint advanced durably after persistence
    const cp = await getIngestionCheckpointFromFirestore(activeSource.id, { db });
    expect(cp?.lastCursor).toBe('cursor-page-2');
    expect(cp?.lastEtag).toBe('"dst-etag-v1"');
    expect(cp?.consecutiveFailures).toBe(0);

    // CRITICAL INVARIANT: ZERO writes to /opportunities or /publicOpportunities during ingestion!
    const oppKeys = Array.from(store.keys()).filter(
      (k) => k.startsWith('opportunities/') || k.startsWith('publicOpportunities/')
    );
    expect(oppKeys).toHaveLength(0);
  });

  it('2. prevents repeated ingestion of unchanged content from creating duplicate opportunities or staging records and supports HTTP 304 not_modified', async () => {
    const { db } = createMockFirestore();
    const source = makeApprovedSource();
    await upsertSourceInFirestore(source, { db });

    const payloadBody = JSON.stringify({
      items: [
        {
          id: 'DST-STABLE-01',
          title: 'DST Quantum Computing Research Grant 2027',
          organization: 'DST India',
          description: 'Official undergraduate research grant for quantum algorithms and systems.',
          url: 'https://dst.gov.in/grants/quantum-2027',
          applicationUrl: 'https://dst.gov.in/grants/quantum-2027/apply',
          deadline: '2027-06-15',
          compensation: 'INR 30,000 / month',
          eligibility: 'Final Year B.Tech students graduating in 2027',
          location: 'Bengaluru',
          category: 'Research',
        },
      ],
    });

    // Run 1: initial discovery
    const fetcher1 = makeDeterministicSecureFetcher({
      'https://dst.gov.in/api/v1/opportunities': () => ({
        status: 200,
        body: payloadBody,
      }),
    });
    const run1 = await runDurableIngestionBatch({
      db,
      nowMs: Date.parse('2026-12-09T10:00:00.000Z'),
      secureFetcher: fetcher1.secureFetcher,
    });
    expect(run1.totalStagedNew).toBe(1);
    expect(run1.totalSkippedUnchanged).toBe(0);

    // Run 2: exact same payload re-fetched 2 hours later -> NO duplicate staging record
    const run2 = await runDurableIngestionBatch({
      db,
      nowMs: Date.parse('2026-12-09T12:00:00.000Z'),
      secureFetcher: fetcher1.secureFetcher,
    });
    expect(run2.totalStagedNew).toBe(0);
    expect(run2.totalSkippedUnchanged).toBe(1);

    const stagingItems = await listStagingItemsFromFirestore({ db });
    expect(stagingItems).toHaveLength(1);
    expect(stagingItems[0].provenance.firstDiscoveredAt).toBe('2026-12-09T10:00:00.000Z');

    const rawRecords = await listRawRecordsFromFirestore({ db });
    expect(rawRecords).toHaveLength(1);
    expect(rawRecords[0].firstDiscoveredAt).toBe('2026-12-09T10:00:00.000Z');
    expect(rawRecords[0].lastSeenAt).toBe('2026-12-09T12:00:00.000Z');
    expect(rawRecords[0].observationCount).toBe(2);

    // Run 3: server honors conditional ETag / 304 Not Modified
    let observedIfNoneMatch: string | undefined;
    const fetcher3 = makeDeterministicSecureFetcher({
      'https://dst.gov.in/api/v1/opportunities': ({ headers }) => {
        observedIfNoneMatch = headers['If-None-Match'] || headers['if-none-match'];
        if (observedIfNoneMatch === '"etag-stable"') {
          return { status: 304, body: '' };
        }
        return {
          status: 200,
          headers: { etag: '"etag-stable"' },
          body: payloadBody,
        };
      },
    });
    await runDurableIngestionBatch({
      db,
      nowMs: Date.parse('2026-12-09T13:00:00.000Z'),
      secureFetcher: fetcher3.secureFetcher,
    });
    const run4 = await runDurableIngestionBatch({
      db,
      nowMs: Date.parse('2026-12-09T14:00:00.000Z'),
      secureFetcher: fetcher3.secureFetcher,
    });
    expect(observedIfNoneMatch).toBe('"etag-stable"');
    expect(run4.sourceOutcomes[0].status).toBe('not_modified');
    expect(await listStagingItemsFromFirestore({ db })).toHaveLength(1);
  });

  it('3. quarantines malformed extractions and unsafe/out-of-domain URLs into raw diagnostics without creating staging items or opportunities', async () => {
    const { db, store } = createMockFirestore();
    const source = makeApprovedSource();
    await upsertSourceInFirestore(source, { db });

    const { secureFetcher } = makeDeterministicSecureFetcher({
      'https://dst.gov.in/api/v1/opportunities': () => ({
        status: 200,
        body: JSON.stringify({
          items: [
            {
              id: 'MALFORMED-XSS-1',
              title: '<script>alert(1)</script> Fellowship',
              organization: 'DST India',
              description: 'Contains prohibited script payload that must be rejected.',
              url: 'https://dst.gov.in/bad-1',
              applicationUrl: 'https://dst.gov.in/bad-1/apply',
            },
            {
              id: 'MALFORMED-URL-2',
              title: 'Unsafe JavaScript URL Opportunity',
              organization: 'DST India',
              description: 'Valid description text but dangerous application URL scheme.',
              url: 'https://dst.gov.in/bad-2',
              applicationUrl: 'javascript:alert(document.cookie)',
            },
            {
              id: 'MALFORMED-DOMAIN-3',
              title: 'Out Of Scope Domain Opportunity',
              organization: 'Unknown Portal',
              description: 'Official URL points outside approved source allowedDomains.',
              url: 'https://evil-phishing.test/steal',
              applicationUrl: 'https://evil-phishing.test/apply',
            },
          ],
        }),
      }),
    });

    const run = await runDurableIngestionBatch({
      db,
      nowMs: Date.parse('2026-12-09T12:00:00.000Z'),
      secureFetcher,
    });

    expect(run.sourcesSucceeded).toBe(1);
    expect(run.totalRejectedMalformed).toBe(3);
    expect(run.totalStagedNew).toBe(0);

    const rawRecords = await listRawRecordsFromFirestore({ db });
    expect(rawRecords).toHaveLength(3);
    for (const r of rawRecords) {
      expect(r.extractionValidationStatus).toBe('rejected_malformed');
      expect(r.extractionValidationErrors.length).toBeGreaterThan(0);
    }

    // Zero staging items and zero opportunities created
    expect(await listStagingItemsFromFirestore({ db })).toHaveLength(0);
    expect(
      Array.from(store.keys()).filter(
        (k) => k.startsWith('opportunities/') || k.startsWith('publicOpportunities/')
      )
    ).toHaveLength(0);
  });

  it('4. turns material changes in deadline, compensation, eligibility, and applicationUrl into private review proposals and NEVER overwrites published opportunities', async () => {
    const existingPublishedOpp = {
      id: 'opp-dst-existing-1',
      title: 'DST INSPIRE Research Fellowship 2027',
      organization: 'DST India',
      category: 'Fellowships',
      classification: 'Fellowship',
      summary: 'Published official ministry research fellowship for Indian engineering undergraduates.',
      location: 'New Delhi',
      workMode: 'Hybrid',
      compensation: 'INR 35,000 / month',
      compensationType: 'Stipend',
      deadline: '2027-03-31',
      deadlineType: 'Officially announced',
      eligibleStages: ['Final Year'],
      eligibleDegrees: ['B.Tech'],
      eligibleBatches: [2027],
      maxExperienceMonths: 0,
      requiredSkills: ['Research'],
      requiredExam: 'None',
      officialUrl: 'https://dst.gov.in/fellowships/inspire-2027',
      applicationUrl: 'https://dst.gov.in/fellowships/inspire-2027/apply-v1',
      canonicalUrl: 'https://dst.gov.in/fellowships/inspire-2027',
      sourceType: 'Official source',
      sourceName: 'DST India Official Fellowships API',
      lastChecked: '2026-12-01T10:00:00.000Z',
      status: 'published',
      verificationStatus: 'officially_verified',
      lastVerifiedAt: '2026-12-01T10:00:00.000Z',
      verifiedBy: 'uid-admin-1',
      verificationMethod: 'official_portal_check',
      verificationNotes: 'Verified against circular #101',
    };

    const { db, store } = createMockFirestore([
      ['opportunities/opp-dst-existing-1', existingPublishedOpp],
      [
        'publicOpportunities/opp-dst-existing-1',
        {
          id: 'opp-dst-existing-1',
          title: existingPublishedOpp.title,
          organization: existingPublishedOpp.organization,
          deadline: existingPublishedOpp.deadline,
          compensation: existingPublishedOpp.compensation,
          applicationUrl: existingPublishedOpp.applicationUrl,
          status: 'published',
          verificationStatus: 'officially_verified',
        },
      ],
    ]);

    const source = makeApprovedSource();
    await upsertSourceInFirestore(source, { db });

    const { secureFetcher } = makeDeterministicSecureFetcher({
      'https://dst.gov.in/api/v1/opportunities': () => ({
        status: 200,
        body: JSON.stringify({
          items: [
            {
              id: 'DST-INSPIRE-2027',
              title: 'DST INSPIRE Research Fellowship 2027',
              organization: 'DST India',
              description:
                'Published official ministry research fellowship for Indian engineering undergraduates.',
              url: 'https://dst.gov.in/fellowships/inspire-2027',
              applicationUrl: 'https://dst.gov.in/fellowships/inspire-2027/apply-v2',
              deadline: '2027-04-30',
              compensation: 'INR 45,000 / month',
              eligibility: 'Third Year and Final Year B.Tech and M.Tech students of 2027 and 2028',
              location: 'New Delhi',
              category: 'Fellowships',
            },
          ],
        }),
      }),
    });

    const run1 = await runDurableIngestionBatch({
      db,
      nowMs: Date.parse('2026-12-09T12:00:00.000Z'),
      secureFetcher,
    });

    expect(run1.totalStagedMaterialChanges).toBe(1);
    expect(run1.totalStagedNew).toBe(0);

    const stagingItems = await listStagingItemsFromFirestore({ db });
    expect(stagingItems).toHaveLength(1);
    const proposal = stagingItems[0];
    expect(proposal.proposalKind).toBe('material_change_proposal');
    expect(proposal.status).toBe('pending_review');
    expect(proposal.targetOpportunityId).toBe('opp-dst-existing-1');

    const changedFields = proposal.materialChanges.map((c) => c.field).sort();
    expect(changedFields).toEqual([
      'applicationUrl',
      'compensation',
      'deadline',
      'eligibility',
      'experience',
      'workMode',
    ]);

    // CRITICAL INVARIANT: Published /opportunities and /publicOpportunities remain 100% UNCHANGED!
    const storedOpp = store.get('opportunities/opp-dst-existing-1')!;
    const storedPub = store.get('publicOpportunities/opp-dst-existing-1')!;
    expect(storedOpp.deadline).toBe('2027-03-31');
    expect(storedOpp.compensation).toBe('INR 35,000 / month');
    expect(storedOpp.applicationUrl).toBe('https://dst.gov.in/fellowships/inspire-2027/apply-v1');
    expect(storedPub.deadline).toBe('2027-03-31');
    expect(storedPub.compensation).toBe('INR 35,000 / month');

    // Re-running with the exact same material change creates ZERO duplicate review proposals
    const run2 = await runDurableIngestionBatch({
      db,
      nowMs: Date.parse('2026-12-09T13:00:00.000Z'),
      secureFetcher,
    });
    expect(run2.totalStagedMaterialChanges).toBe(0);
    expect(run2.totalSkippedUnchanged).toBe(1);
    expect(await listStagingItemsFromFirestore({ db })).toHaveLength(1);
  });

  it('5. integrates human moderation with 01B.06A publication API, enforces strict RBAC & verification evidence, and prevents private metadata leaks into /publicOpportunities', async () => {
    const { db, store } = createMockFirestore();
    const source = makeApprovedSource();
    await upsertSourceInFirestore(source, { db });

    const { secureFetcher } = makeDeterministicSecureFetcher({
      'https://dst.gov.in/api/v1/opportunities': () => ({
        status: 200,
        body: JSON.stringify({
          items: [
            {
              id: 'DST-PUB-01',
              title: 'DST AI Systems Fellowship 2027',
              organization: 'DST India',
              description: 'Verified fellowship for students working on trustworthy AI infrastructure.',
              url: 'https://dst.gov.in/fellowships/ai-systems-2027',
              applicationUrl: 'https://dst.gov.in/fellowships/ai-systems-2027/apply',
              deadline: '2027-07-10',
              compensation: 'INR 50,000 / month',
              eligibility: 'Third Year and Final Year B.Tech students of 2027 and 2028',
              location: 'Bengaluru',
              category: 'Fellowships',
            },
            {
              id: 'DST-REJ-02',
              title: 'DST Preliminary Workshop Notice 2027',
              organization: 'DST India',
              description: 'Short informational seminar notice not suitable for main opportunity catalogue.',
              url: 'https://dst.gov.in/workshops/prelim-2027',
              applicationUrl: 'https://dst.gov.in/workshops/prelim-2027/register',
              deadline: '2027-05-01',
              compensation: 'Unpaid',
              eligibility: 'Third Year B.Tech students',
              location: 'Delhi',
              category: 'Student programs',
            },
          ],
        }),
      }),
    });

    await runDurableIngestionBatch({
      db,
      nowMs: Date.parse('2026-12-09T12:00:00.000Z'),
      secureFetcher,
    });

    const staged = await listStagingItemsFromFirestore({ db });
    expect(staged).toHaveLength(2);
    const toPublish = staged.find((s) => s.externalRecordId === 'DST-PUB-01')!;
    const toReject = staged.find((s) => s.externalRecordId === 'DST-REJ-02')!;

    // Guest/unauthenticated -> 401
    await expect(
      reviewAndPublishStagingItemServer(null, {
        stagingId: toPublish.id,
        decision: 'approve_and_publish',
      }, { db })
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED', statusCode: 401 });

    // Student -> 403
    const studentActor = makeActor({
      uid: 'student-1',
      adminRole: 'none',
      adminPermissions: [],
    });
    await expect(
      reviewAndPublishStagingItemServer(studentActor, {
        stagingId: toPublish.id,
        decision: 'approve_and_publish',
      }, { db })
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });

    // Moderator (has approve_reject_opportunity, lacks publish_opportunity) -> 403 on approve_and_publish
    const moderatorActor = makeActor({
      uid: 'mod-1',
      email: 'mod@eligibleiq.in',
      adminRole: 'moderator',
      adminPermissions: ['view_admin_dashboard', 'approve_reject_opportunity'],
    });
    await expect(
      reviewAndPublishStagingItemServer(moderatorActor, {
        stagingId: toPublish.id,
        decision: 'approve_and_publish',
        verificationStatus: 'officially_verified',
        verificationMethod: 'official_portal_check',
      }, { db })
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });

    // Admin missing verification evidence -> 400 (enforced by 01B.06A upsertAdminOpportunityServer)
    const adminActor = makeActor();
    await expect(
      reviewAndPublishStagingItemServer(adminActor, {
        stagingId: toPublish.id,
        decision: 'approve_and_publish',
        verificationStatus: 'officially_verified',
      }, { db })
    ).rejects.toBeInstanceOf(CatalogueServiceError);

    // Admin with verified evidence -> publishes cleanly via 01B.06A
    const publishResult = await reviewAndPublishStagingItemServer(
      adminActor,
      {
        stagingId: toPublish.id,
        decision: 'approve_and_publish',
        verificationStatus: 'officially_verified',
        verificationMethod: 'official_portal_check',
        verificationNotes: 'Cross-checked DST official portal circular 2027-AI-01.',
        reason: 'Verified official ministry fellowship listing.',
      },
      { db, nowIso: '2026-12-09T14:00:00.000Z' }
    );

    expect(publishResult.stagingItem.status).toBe('approved_published');
    expect(publishResult.publicProjectionSynced).toBe(true);
    expect(publishResult.publishedOpportunity?.status).toBe('published');
    expect(publishResult.publishedOpportunity?.verificationStatus).toBe('officially_verified');

    const oppId = publishResult.publishedOpportunity!.id;
    const rawOppDoc = store.get(`opportunities/${oppId}`)!;
    const publicOppDoc = store.get(`publicOpportunities/${oppId}`)!;

    // Authoritative /opportunities stores ingestionIdentityId for future deduplication
    expect(rawOppDoc.ingestionIdentityId).toBe(toPublish.ingestionIdentityId);
    // Allowlisted /publicOpportunities NEVER leaks private/admin/ingestion provenance fields
    expect(publicOppDoc).toBeDefined();
    expect(publicOppDoc.createdBy).toBe('');
    for (const forbidden of [
      'ingestionIdentityId',
      'lastIngestionStagingId',
      'verifiedBy',
      'verificationMethod',
      'verificationNotes',
      'primarySourceId',
      'sourceProvenance',
      'qualityScore',
      'moderationReason',
      'quarantinedForReview',
      'isDemoData',
    ]) {
      expect(forbidden in publicOppDoc).toBe(false);
    }

    // Moderator CAN reject the second staging item with a valid reason, leaving catalogue untouched
    const rejectResult = await reviewAndPublishStagingItemServer(
      moderatorActor,
      {
        stagingId: toReject.id,
        decision: 'reject',
        reason: 'Informational seminar notice is out of scope for opportunity directory.',
      },
      { db, nowIso: '2026-12-09T14:05:00.000Z' }
    );
    expect(rejectResult.stagingItem.status).toBe('rejected');
    expect(rejectResult.publishedOpportunity).toBeNull();
    expect(rejectResult.publicProjectionSynced).toBe(false);
    expect(
      Array.from(store.keys()).filter((k) => k.startsWith('opportunities/'))
    ).toHaveLength(1);
  });

  it('6. enforces bounded batches, source-level error isolation, failed persistence rollback without checkpoint advance, backoff cooldown, and resumable retry', async () => {
    const controls: MockDbControls = {
      failPrefix: `${FIRESTORE_INGESTION_STAGING_COLLECTION}/`,
      failRemaining: 1, // First source's transactional persistence fails once
    };
    const { db } = createMockFirestore([], controls);

    const sourceA = makeApprovedSource({
      id: 'src-a-fails-once',
      name: 'Source A (Transient Persistence Failure)',
      officialWebsiteUrl: 'https://a.dst.gov.in',
      sourceEndpointUrl: 'https://a.dst.gov.in/api/items',
      allowedDomains: ['a.dst.gov.in'],
    });
    const sourceB = makeApprovedSource({
      id: 'src-b-healthy',
      name: 'Source B (Healthy)',
      officialWebsiteUrl: 'https://b.dst.gov.in',
      sourceEndpointUrl: 'https://b.dst.gov.in/api/items',
      allowedDomains: ['b.dst.gov.in'],
    });
    const sourceC = makeApprovedSource({
      id: 'src-c-beyond-batch-cap',
      name: 'Source C (Beyond Batch Cap)',
      officialWebsiteUrl: 'https://c.dst.gov.in',
      sourceEndpointUrl: 'https://c.dst.gov.in/api/items',
      allowedDomains: ['c.dst.gov.in'],
    });

    await upsertSourceInFirestore(sourceA, { db });
    await upsertSourceInFirestore(sourceB, { db });
    await upsertSourceInFirestore(sourceC, { db });

    const { secureFetcher } = makeDeterministicSecureFetcher({
      'https://a.dst.gov.in/api/items': () => ({
        status: 200,
        headers: { etag: '"etag-a-new"' },
        body: JSON.stringify({
          nextCursor: 'cursor-a-2',
          items: [
            {
              id: 'A-1',
              title: 'Source A Research Fellowship 2027',
              organization: 'DST Lab A',
              description: 'Research fellowship from Source A for Indian undergraduate students.',
              url: 'https://a.dst.gov.in/items/a-1',
              applicationUrl: 'https://a.dst.gov.in/items/a-1/apply',
              deadline: '2027-08-01',
              compensation: 'INR 25,000 / month',
              category: 'Research',
            },
          ],
        }),
      }),
      'https://b.dst.gov.in/api/items': () => ({
        status: 200,
        headers: { etag: '"etag-b-1"' },
        body: JSON.stringify({
          nextCursor: 'cursor-b-2',
          items: [
            {
              id: 'B-1',
              title: 'Source B Engineering Internship 2027',
              organization: 'DST Lab B',
              description: 'Summer internship from Source B for B.Tech students across India.',
              url: 'https://b.dst.gov.in/items/b-1',
              applyUrl: 'https://b.dst.gov.in/items/b-1/apply',
              deadline: '2027-08-15',
              compensation: 'INR 30,000 / month',
              category: 'Internships',
            },
            {
              id: 'B-2',
              title: 'Source B Second Internship (Exceeds Per-Source Cap)',
              organization: 'DST Lab B',
              description: 'Second internship capped by maxRecordsPerSource=1.',
              url: 'https://b.dst.gov.in/items/b-2',
              applyUrl: 'https://b.dst.gov.in/items/b-2/apply',
              deadline: '2027-08-20',
              compensation: 'INR 30,000 / month',
              category: 'Internships',
            },
          ],
        }),
      }),
    });

    const t0 = Date.parse('2026-12-09T12:00:00.000Z');
    const run1 = await runDurableIngestionBatch({
      db,
      sourceIds: [sourceA.id, sourceB.id, sourceC.id],
      maxSourcesPerBatch: 2, // Bounded: Source C not processed in this batch
      maxRecordsPerSource: 1, // Bounded: only B-1 processed from Source B
      nowMs: t0,
      secureFetcher,
    });

    expect(run1.sourcesEvaluated).toBe(2);
    expect(run1.sourcesFailed).toBe(1);
    expect(run1.sourcesSucceeded).toBe(1);

    const outcomeA = run1.sourceOutcomes.find((o) => o.sourceId === sourceA.id)!;
    const outcomeB = run1.sourceOutcomes.find((o) => o.sourceId === sourceB.id)!;
    expect(outcomeA.status).toBe('failed');
    expect(outcomeA.checkpointAdvanced).toBe(false);
    expect(outcomeA.retryAfterIso).toBeTruthy();

    // Source B succeeded independently despite Source A failure (error isolation) and honored maxRecordsPerSource=1
    expect(outcomeB.status).toBe('succeeded');
    expect(outcomeB.fetchedCount).toBe(1);
    expect(outcomeB.stagedNewCount).toBe(1);
    expect(outcomeB.checkpointAdvanced).toBe(true);

    // Source A checkpoint MUST NOT have advanced cursor or etag on failed persistence
    const cpA = await getIngestionCheckpointFromFirestore(sourceA.id, { db });
    expect(cpA?.lastCursor).toBeNull();
    expect(cpA?.lastEtag).toBeNull();
    expect(cpA?.consecutiveFailures).toBe(1);
    expect(cpA?.retryAfterIso).toBeTruthy();

    // Retrying Source A immediately during backoff window is skipped cleanly
    const runDuringBackoff = await runDurableIngestionBatch({
      db,
      sourceIds: [sourceA.id],
      nowMs: t0 + 5_000, // 5s < 30s backoff
      secureFetcher,
    });
    expect(runDuringBackoff.sourceOutcomes[0].status).toBe('skipped_backoff');

    // Retrying Source A after backoff expires succeeds cleanly and advances checkpoint!
    const runAfterBackoff = await runDurableIngestionBatch({
      db,
      sourceIds: [sourceA.id],
      nowMs: t0 + 60_000, // 60s > 30s backoff
      secureFetcher,
    });
    expect(runAfterBackoff.sourceOutcomes[0].status).toBe('succeeded');
    expect(runAfterBackoff.sourceOutcomes[0].stagedNewCount).toBe(1);
    expect(runAfterBackoff.sourceOutcomes[0].checkpointAdvanced).toBe(true);

    const cpAAfter = await getIngestionCheckpointFromFirestore(sourceA.id, { db });
    expect(cpAAfter?.lastCursor).toBe('cursor-a-2');
    expect(cpAAfter?.lastEtag).toBe('"etag-a-new"');
    expect(cpAAfter?.consecutiveFailures).toBe(0);
    expect(cpAAfter?.retryAfterIso).toBeNull();
  });

  it('7. verifies private Firestore rules isolation and zero competing Supabase persistence in 01B.07B modules', () => {
    const rulesText = readFileSync(resolve(ROOT, 'firestore.rules'), 'utf8');
    for (const col of [
      FIRESTORE_SOURCES_COLLECTION,
      FIRESTORE_INGESTION_CHECKPOINTS_COLLECTION,
      FIRESTORE_INGESTION_RUNS_COLLECTION,
      FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION,
      FIRESTORE_INGESTION_STAGING_COLLECTION,
    ]) {
      expect(rulesText).toContain(`match /${col}/`);
    }

    const storeCode = readFileSync(
      resolve(ROOT, 'lib/ingestion/durable-firestore-store.ts'),
      'utf8'
    );
    const orchestratorCode = readFileSync(
      resolve(ROOT, 'lib/ingestion/durable-ingestion-orchestrator.ts'),
      'utf8'
    );

    expect(storeCode.toLowerCase()).not.toContain('supabase');
    expect(orchestratorCode.toLowerCase()).not.toContain('supabase');
    expect(storeCode).not.toContain("'opportunities'");
    expect(storeCode).not.toContain("'publicOpportunities'");
  });

  it('8. Normalizes and propagates explicit assessmentDate & applicationFee, quarantines unsafe fees, rejects tentative exam dates, and never infers defaults from GATE', async () => {
    const { db, store } = createMockFirestore();
    const source = makeApprovedSource();
    await upsertSourceInFirestore(source, { db });

    const { secureFetcher } = makeDeterministicSecureFetcher({
      'https://dst.gov.in/api/v1/opportunities': () => ({
        status: 200,
        body: JSON.stringify({
          items: [
            {
              id: 'DST-META-VALID-01',
              title: 'GATE 2027 COAP & Research Fellowship Cycle',
              organization: 'DST India',
              description:
                'Confirmed fellowship cycle accepting GATE scores with official exam date and application fee disclosure.',
              url: 'https://dst.gov.in/meta/valid-01',
              applicationUrl: 'https://dst.gov.in/meta/valid-01/apply',
              deadline: '2027-04-15',
              assessmentDate: '2027-02-14',
              applicationFee: 'INR 1,000',
              eligibility: 'GATE qualified B.Tech graduates from 2027 batch',
              compensation: 'INR 37,000 / month',
              category: 'Fellowships',
            },
            {
              id: 'DST-META-OMITTED-02',
              title: 'GATE Fellowship With Tentative Exam Date Only',
              organization: 'DST India',
              description:
                'GATE-based fellowship whose exact exam date is only tentative and whose application fee is omitted.',
              url: 'https://dst.gov.in/meta/omitted-02',
              applicationUrl: 'https://dst.gov.in/meta/omitted-02/apply',
              deadline: '2027-05-01',
              assessmentDate: 'Tentative Feb 2027',
              eligibility: 'GATE qualified Final Year B.Tech students',
              compensation: 'INR 35,000 / month',
              category: 'Fellowships',
            },
            {
              id: 'DST-META-XSS-03',
              title: 'Malicious Fee Payload Record',
              organization: 'DST India',
              description: 'Contains script tags inside applicationFee field that must be quarantined.',
              url: 'https://dst.gov.in/meta/xss-03',
              applicationUrl: 'https://dst.gov.in/meta/xss-03/apply',
              deadline: '2027-05-10',
              applicationFee: '<script>alert(1)</script> INR 500',
              eligibility: 'Final Year B.Tech students',
              compensation: 'INR 25,000 / month',
              category: 'Fellowships',
            },
          ],
        }),
      }),
    });

    const run = await runDurableIngestionBatch({
      db,
      nowMs: Date.parse('2026-12-10T10:00:00.000Z'),
      secureFetcher,
    });

    expect(run.totalStagedNew).toBe(2);
    expect(run.totalRejectedMalformed).toBe(1);

    const staged = await listStagingItemsFromFirestore({ db });
    const validStaged = staged.find((s) => s.externalRecordId === 'DST-META-VALID-01')!;
    const omittedStaged = staged.find((s) => s.externalRecordId === 'DST-META-OMITTED-02')!;

    expect(validStaged.proposedOpportunity.assessmentDate).toBe('2027-02-14');
    expect(validStaged.proposedOpportunity.applicationFee).toBe('INR 1,000');

    // Tentative exam date never promoted; absent fee never defaulted despite requiredExam='GATE'
    expect(omittedStaged.proposedOpportunity.requiredExam).toBe('GATE');
    expect(omittedStaged.proposedOpportunity.assessmentDate).toBeUndefined();
    expect(omittedStaged.proposedOpportunity.applicationFee).toBeUndefined();

    // Unsafe <script> fee record was rejected & quarantined in raw records only
    const rawRecords = await listRawRecordsFromFirestore({ db });
    const xssRaw = rawRecords.find((r) => r.externalRecordId === 'DST-META-XSS-03')!;
    expect(xssRaw.extractionValidationStatus).toBe('rejected_malformed');
    expect(staged.find((s) => s.externalRecordId === 'DST-META-XSS-03')).toBeUndefined();

    // Admin approval projects assessmentDate & applicationFee publicly when present
    const admin = makeActor();
    const pub1 = await reviewAndPublishStagingItemServer(
      admin,
      {
        stagingId: validStaged.id,
        decision: 'approve_and_publish',
        verificationStatus: 'officially_verified',
        verificationMethod: 'official_portal_check',
        verificationNotes: 'Verified official exam date and application fee disclosure.',
      },
      { db, nowIso: '2026-12-10T11:00:00.000Z' }
    );

    const publicOpp1 = store.get(`publicOpportunities/${pub1.publishedOpportunity!.id}`)!;
    expect(publicOpp1.assessmentDate).toBe('2027-02-14');
    expect(publicOpp1.applicationFee).toBe('INR 1,000');
  });
});
