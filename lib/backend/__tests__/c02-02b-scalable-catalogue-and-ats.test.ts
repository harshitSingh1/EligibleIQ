import { describe, expect, test } from 'bun:test';
import { FieldPath, type Firestore } from 'firebase-admin/firestore';
import {
  CatalogueServiceError,
  loadAdminOpportunityCatalogue,
  loadPublishedOpportunityCatalogue,
  loadRelatedPublicOpportunitiesServer,
  lookupPublicOpportunityByIdOrSlugServer,
  queryAdminOpportunityCataloguePage,
} from '@/lib/catalogue/server';
import { queryPublicOpportunities } from '@/lib/backend/services/domain-services';
import {
  globalConnectorRegistry,
  PermittedWebCrawlerConnector,
  type SourceConnectorConfig,
} from '@/lib/ingestion/connectors/connector-registry';
import {
  buildGreenhouseSourceRegistrationDraft,
  GreenhouseJobBoardConnector,
  parseGreenhouseBoardTokenFromUrl,
  READY_TO_APPROVE_GREENHOUSE_SOURCE_DRAFT,
} from '@/lib/ingestion/connectors/greenhouse-connector';
import { runDurableIngestionBatch } from '@/lib/ingestion/durable-ingestion-orchestrator';
import type { DurableSourceDocument } from '@/lib/ingestion/durable-firestore-store';
import type { OpportunityRecord } from '@/lib/opportunities-data';

interface CursorMockDbStats {
  docsRead: number;
  queriesExecuted: number;
}

/**
 * Cursor-capable in-memory Firestore mock supporting FieldPath.documentId() ordering,
 * .startAfter(), .where(), .limit(), and runTransaction().
 */
function createCursorMockFirestore(
  initialCollections: Record<string, Record<string, Record<string, unknown>>> = {}
): {
  db: Firestore;
  store: Map<string, Map<string, Record<string, unknown>>>;
  stats: CursorMockDbStats;
} {
  const store = new Map<string, Map<string, Record<string, unknown>>>();
  const stats: CursorMockDbStats = { docsRead: 0, queriesExecuted: 0 };

  for (const [col, docs] of Object.entries(initialCollections)) {
    const colMap = new Map<string, Record<string, unknown>>();
    for (const [id, data] of Object.entries(docs)) {
      colMap.set(id, structuredClone(data));
    }
    store.set(col, colMap);
  }

  const getCol = (name: string) => {
    let col = store.get(name);
    if (!col) {
      col = new Map();
      store.set(name, col);
    }
    return col;
  };

  type QuerySpec = {
    colName: string;
    filters: Array<{ field: string; op: string; value: unknown }>;
    orderByField: string | FieldPath | null;
    orderByDir: 'asc' | 'desc';
    startAfterCursor: string | null;
    limitVal: number | null;
  };

  const makeQuery = (spec: QuerySpec): Record<string, unknown> => ({
    where(field: string, op: string, value: unknown) {
      return makeQuery({
        ...spec,
        filters: [...spec.filters, { field, op, value }],
      });
    },
    orderBy(field: string | FieldPath, dir: 'asc' | 'desc' = 'asc') {
      return makeQuery({
        ...spec,
        orderByField: field,
        orderByDir: dir,
      });
    },
    startAfter(cursor: unknown) {
      return makeQuery({
        ...spec,
        startAfterCursor: typeof cursor === 'string' ? cursor : String(cursor ?? ''),
      });
    },
    limit(n: number) {
      return makeQuery({ ...spec, limitVal: n });
    },
    async get() {
      stats.queriesExecuted += 1;
      const col = getCol(spec.colName);
      let entries = Array.from(col.entries()).filter(([, data]) =>
        spec.filters.every((f) => {
          if (f.op === '==') return data[f.field] === f.value;
          if (f.op === 'in' && Array.isArray(f.value)) {
            return f.value.includes(data[f.field]);
          }
          return true;
        })
      );

      if (spec.orderByField !== null) {
        const isDocId =
          spec.orderByField === '__name__' ||
          spec.orderByField instanceof FieldPath ||
          (typeof spec.orderByField === 'object' && spec.orderByField !== null);
        entries.sort((a, b) => {
          const av = isDocId ? a[0] : String(a[1][String(spec.orderByField)] ?? '');
          const bv = isDocId ? b[0] : String(b[1][String(spec.orderByField)] ?? '');
          const cmp = av.localeCompare(bv);
          return spec.orderByDir === 'desc' ? -cmp : cmp;
        });
      }

      if (spec.startAfterCursor !== null) {
        const cursor = spec.startAfterCursor;
        const isDocId =
          spec.orderByField === null ||
          spec.orderByField === '__name__' ||
          spec.orderByField instanceof FieldPath ||
          (typeof spec.orderByField === 'object' && spec.orderByField !== null);
        entries = entries.filter(([id, data]) => {
          const val = isDocId ? id : String(data[String(spec.orderByField)] ?? '');
          return spec.orderByDir === 'desc'
            ? val.localeCompare(cursor) < 0
            : val.localeCompare(cursor) > 0;
        });
      }

      if (spec.limitVal !== null) {
        entries = entries.slice(0, spec.limitVal);
      }

      stats.docsRead += entries.length;
      const docs = entries.map(([id, data]) => ({
        id,
        exists: true,
        data: () => structuredClone(data),
      }));
      return {
        empty: docs.length === 0,
        size: docs.length,
        docs,
      };
    },
  });

  const makeDocRef = (colName: string, docId: string) => ({
    id: docId,
    _colName: colName,
    async get() {
      stats.docsRead += 1;
      const val = getCol(colName).get(docId);
      return {
        id: docId,
        exists: val !== undefined,
        data: () => (val !== undefined ? structuredClone(val) : undefined),
      };
    },
    async set(data: Record<string, unknown>, opts?: { merge?: boolean }) {
      const col = getCol(colName);
      if (opts?.merge && col.has(docId)) {
        col.set(docId, { ...col.get(docId), ...structuredClone(data) });
      } else {
        col.set(docId, structuredClone(data));
      }
    },
    async update(data: Record<string, unknown>) {
      const col = getCol(colName);
      if (!col.has(docId)) {
        throw new Error(`Document ${colName}/${docId} does not exist`);
      }
      col.set(docId, { ...col.get(docId), ...structuredClone(data) });
    },
    async delete() {
      getCol(colName).delete(docId);
    },
  });

  const db = {
    collection(colName: string) {
      return {
        doc(docId: string) {
          return makeDocRef(colName, docId);
        },
        ...makeQuery({
          colName,
          filters: [],
          orderByField: null,
          orderByDir: 'asc',
          startAfterCursor: null,
          limitVal: null,
        }),
      };
    },
    async runTransaction<T>(
      fn: (tx: {
        get: (ref: ReturnType<typeof makeDocRef>) => Promise<unknown>;
        set: (
          ref: ReturnType<typeof makeDocRef>,
          data: Record<string, unknown>,
          opts?: { merge?: boolean }
        ) => void;
      }) => Promise<T>
    ): Promise<T> {
      const tx = {
        get: (ref: ReturnType<typeof makeDocRef>) => ref.get(),
        set: (
          ref: ReturnType<typeof makeDocRef>,
          data: Record<string, unknown>,
          opts?: { merge?: boolean }
        ) => {
          void ref.set(data, opts);
        },
      };
      return fn(tx);
    },
  } as unknown as Firestore;

  return { db, store, stats };
}

function buildCanonicalOpportunity(
  index: number,
  overrides: Partial<OpportunityRecord> = {}
): OpportunityRecord {
  const padded = String(index).padStart(4, '0');
  const day = String(((index % 20) + 5)).padStart(2, '0');
  const month = index % 2 === 0 ? '03' : '04';
  return {
    id: `opp-scale-${padded}`,
    slug: `scale-opportunity-${padded}`,
    title: `Verified Research Fellowship Program ${padded}`,
    organization: `National Institute ${index % 15}`,
    category: index % 3 === 0 ? 'Fellowships' : index % 3 === 1 ? 'Internships' : 'Scholarships',
    classification: 'Fellowship',
    summary: `Official student research fellowship listing #${padded} for Indian undergraduates and postgraduates.`,
    location: index % 2 === 0 ? 'Bengaluru, Karnataka' : 'Pan-India',
    workMode: index % 2 === 0 ? 'On-site' : 'Hybrid',
    compensation: 'INR 12,000 / month',
    compensationType: 'Stipend',
    deadline: `2027-${month}-${day}`,
    deadlineType: 'Officially announced',
    eligibleStages: ['Third Year', 'Final Year'],
    eligibleDegrees: ['B.Tech', 'B.Sc', 'M.Sc'],
    eligibleBatches: [2027, 2028],
    maxExperienceMonths: 0,
    requiredSkills: ['Research'],
    requiredExam: 'None',
    officialUrl: `https://institute${index % 15}.ac.in/programs/${padded}`,
    applicationUrl: `https://institute${index % 15}.ac.in/apply/${padded}`,
    sourceType: 'Official source',
    sourceName: `Institute ${index % 15} Portal`,
    lastChecked: '2026-12-01T10:00:00Z',
    lastVerifiedAt: '2026-12-01T10:00:00Z',
    verifiedBy: 'admin@eligibleiq.in',
    verificationStatus: 'officially_verified',
    status: 'published',
    isDemoData: false,
    ...overrides,
  };
}

describe('C02.02B — Scalable Catalogue Retrieval (>500 Records, O(1) Lookups & Pagination)', () => {
  test('loads >500 verified records via bounded cursor batches without 500-record 503 failure and filters across the full result set', async () => {
    const opportunitiesCol: Record<string, Record<string, unknown>> = {};
    const publicOpportunitiesCol: Record<string, Record<string, unknown>> = {};

    // 1. 540 valid, verified, open published opportunities (spanning >500 & >200 thresholds)
    for (let i = 1; i <= 540; i++) {
      const isSpecialTarget = i >= 285 && i <= 294; // 10 items positioned past index 200
      const opp = buildCanonicalOpportunity(i, {
        ...(isSpecialTarget
          ? {
              title: `Quantum Photonics DeepMatch Fellowship ${i}`,
              category: 'Fellowships',
              deadline: '2027-04-18', // intentionally tied deadline to test deterministic ID tie-breaking
            }
          : {}),
      });
      opportunitiesCol[opp.id] = opp as unknown as Record<string, unknown>;
      publicOpportunitiesCol[opp.id] = opp as unknown as Record<string, unknown>;
    }

    // 2. 40 expired verified opportunities (must be excluded from active public listing)
    for (let i = 541; i <= 580; i++) {
      const opp = buildCanonicalOpportunity(i, {
        deadline: '2026-11-01',
      });
      opportunitiesCol[opp.id] = opp as unknown as Record<string, unknown>;
      publicOpportunitiesCol[opp.id] = opp as unknown as Record<string, unknown>;
    }

    // 3. 35 unverified legacy published opportunities (missing verifiedBy / verificationStatus)
    for (let i = 581; i <= 615; i++) {
      const opp = buildCanonicalOpportunity(i, {
        verificationStatus: 'needs_review',
        verifiedBy: undefined,
        lastVerifiedAt: undefined,
      });
      opportunitiesCol[opp.id] = opp as unknown as Record<string, unknown>;
      publicOpportunitiesCol[opp.id] = opp as unknown as Record<string, unknown>;
    }

    // 4. 20 demo records (must never appear in public or admin live listings)
    for (let i = 616; i <= 635; i++) {
      const opp = buildCanonicalOpportunity(i, { isDemoData: true });
      opportunitiesCol[opp.id] = opp as unknown as Record<string, unknown>;
      publicOpportunitiesCol[opp.id] = opp as unknown as Record<string, unknown>;
    }

    // 5. 15 quarantined records (admin only, never public)
    for (let i = 636; i <= 650; i++) {
      const opp = buildCanonicalOpportunity(i, {
        status: 'pending_review',
        quarantinedForReview: true,
        quarantineReason: 'Missing primary official proof',
      });
      opportunitiesCol[opp.id] = opp as unknown as Record<string, unknown>;
    }

    const { db, stats } = createCursorMockFirestore({
      opportunities: opportunitiesCol,
      publicOpportunities: publicOpportunitiesCol,
    });

    const referenceNowIso = '2026-12-10T10:00:00Z';

    // Load all verified active public records (>500 records succeed across 250-doc bounded batches!)
    const livePublic = await loadPublishedOpportunityCatalogue({
      db,
      strictVerifiedOnly: true,
      excludeExpired: true,
      nowIso: referenceNowIso,
    });
    expect(livePublic.length).toBe(540);
    expect(stats.queriesExecuted).toBeGreaterThanOrEqual(3); // 635 docs across 250-doc chunks

    // Bounded safety cap still fails closed if exceeded
    await expect(
      loadPublishedOpportunityCatalogue({
        db,
        strictVerifiedOnly: true,
        excludeExpired: true,
        maxRecords: 500,
        nowIso: referenceNowIso,
      })
    ).rejects.toBeInstanceOf(CatalogueServiceError);

    const referenceNowMs = Date.parse(referenceNowIso);

    // Public filtering works across the ENTIRE 540-record result set (including records >200)
    const deepFilterRes = queryPublicOpportunities(
      {
        search: 'Quantum Photonics DeepMatch',
        page: 1,
        pageSize: 20,
        sortBy: 'deadlineDate',
        sortOrder: 'asc',
      },
      livePublic,
      referenceNowMs
    );
    expect(deepFilterRes.pagination.totalItems).toBe(10);
    expect(deepFilterRes.opportunities.map((o) => o.id)).toEqual([
      'opp-scale-0285',
      'opp-scale-0286',
      'opp-scale-0287',
      'opp-scale-0288',
      'opp-scale-0289',
      'opp-scale-0290',
      'opp-scale-0291',
      'opp-scale-0292',
      'opp-scale-0293',
      'opp-scale-0294',
    ]);

    // Traverse ALL 540 items by page number with zero duplicates
    const seenByPage = new Set<string>();
    const pageOrderIds: string[] = [];
    for (let p = 1; p <= 6; p++) {
      const pageRes = queryPublicOpportunities(
        {
          page: p,
          pageSize: 100,
          sortBy: 'deadlineDate',
          sortOrder: 'asc',
        },
        livePublic,
        referenceNowMs
      );
      expect(pageRes.pagination.totalItems).toBe(540);
      expect(pageRes.pagination.totalPages).toBe(6);
      for (const item of pageRes.opportunities) {
        expect(seenByPage.has(item.id)).toBe(false);
        seenByPage.add(item.id);
        pageOrderIds.push(item.id);
      }
      if (p < 6) {
        expect(pageRes.pagination.hasNextPage).toBe(true);
        expect(typeof pageRes.pagination.nextCursor).toBe('string');
      } else {
        expect(pageRes.pagination.hasNextPage).toBe(false);
        expect(pageRes.pagination.nextCursor).toBeNull();
      }
    }
    expect(seenByPage.size).toBe(540);

    // Out-of-range page returns empty array instead of duplicating the last page
    const beyondLastPage = queryPublicOpportunities(
      {
        page: 99,
        pageSize: 100,
      },
      livePublic,
      referenceNowMs
    );
    expect(beyondLastPage.opportunities).toEqual([]);
    expect(beyondLastPage.pagination.hasNextPage).toBe(false);

    // Traverse ALL 540 items using opaque cursor pagination -> exact same order, zero duplicates
    const cursorOrderIds: string[] = [];
    let cursor: string | null | undefined = null;
    for (let guard = 0; guard < 10; guard++) {
      const cursorRes = queryPublicOpportunities(
        {
          pageSize: 100,
          cursor,
          sortBy: 'deadlineDate',
          sortOrder: 'asc',
        },
        livePublic,
        referenceNowMs
      );
      for (const item of cursorRes.opportunities) {
        cursorOrderIds.push(item.id);
      }
      if (!cursorRes.pagination.hasNextPage || !cursorRes.pagination.nextCursor) {
        break;
      }
      cursor = cursorRes.pagination.nextCursor;
    }
    expect(cursorOrderIds).toEqual(pageOrderIds);

    // O(1) direct document ID lookup (no 650-record scan!)
    stats.docsRead = 0;
    const directLookup = await lookupPublicOpportunityByIdOrSlugServer('opp-scale-0535', {
      db,
      nowIso: referenceNowIso,
    });
    expect(directLookup.state).toBe('active');
    if (directLookup.state === 'active') {
      expect(directLookup.opportunity.id).toBe('opp-scale-0535');
    }
    expect(stats.docsRead).toBeLessThanOrEqual(2);

    // Indexed slug lookup (no full-catalogue scan!)
    stats.docsRead = 0;
    const slugLookup = await lookupPublicOpportunityByIdOrSlugServer('scale-opportunity-0535', {
      db,
      nowIso: referenceNowIso,
    });
    expect(slugLookup.state).toBe('active');
    expect(stats.docsRead).toBeLessThanOrEqual(4);

    // Expired verified opportunity resolves as state='expired'
    const expiredLookup = await lookupPublicOpportunityByIdOrSlugServer('opp-scale-0550', {
      db,
      nowIso: referenceNowIso,
    });
    expect(expiredLookup.state).toBe('expired');

    // Unverified, demo, and quarantined records remain hidden ('not_found')
    expect(
      (await lookupPublicOpportunityByIdOrSlugServer('opp-scale-0590', { db, nowIso: referenceNowIso }))
        .state
    ).toBe('not_found');
    expect(
      (await lookupPublicOpportunityByIdOrSlugServer('opp-scale-0620', { db, nowIso: referenceNowIso }))
        .state
    ).toBe('not_found');
    expect(
      (await lookupPublicOpportunityByIdOrSlugServer('opp-scale-0640', { db, nowIso: referenceNowIso }))
        .state
    ).toBe('not_found');

    // Bounded related-opportunity query does not scan all 650 docs
    stats.docsRead = 0;
    const related = await loadRelatedPublicOpportunitiesServer(livePublic[0], {
      db,
      maxResults: 3,
      nowIso: referenceNowIso,
    });
    expect(related.length).toBe(3);
    expect(related.every((r) => r.id !== livePublic[0].id)).toBe(true);
    expect(stats.docsRead).toBeLessThanOrEqual(40);

    const adminActor = {
      uid: 'uid_super_admin_c0202b',
      email: 'admin@eligibleiq.in',
      displayName: 'Test Super Admin',
      isAuthenticated: true,
      isAnonymous: false,
      emailVerified: true,
      role: 'super_admin' as const,
      adminRole: 'super_admin' as const,
      accountType: 'admin' as const,
      isAdmin: true,
      isSuperAdmin: true,
      source: 'server_verified' as const,
      claims: { role: 'super_admin' },
    };

    // Separate Admin Pagination over all 650 records (readCatalogueRecord preserves all valid docs; FirebaseProvider strips demo)
    const adminAll = await loadAdminOpportunityCatalogue(adminActor, { db });
    expect(adminAll.opportunities.length).toBe(650);

    const adminPendingReview = await queryAdminOpportunityCataloguePage(
      adminActor,
      {
        status: 'pending_review',
        page: 1,
        pageSize: 50,
      },
      { db }
    );
    expect(adminPendingReview.pagination.totalItems).toBe(15);
    expect(adminPendingReview.opportunities.length).toBe(15);

    const adminPage1 = await queryAdminOpportunityCataloguePage(
      adminActor,
      { page: 1, pageSize: 200 },
      { db }
    );
    const adminPage2 = await queryAdminOpportunityCataloguePage(
      adminActor,
      { page: 2, pageSize: 200 },
      { db }
    );
    expect(adminPage1.opportunities.length).toBe(200);
    expect(adminPage2.opportunities.length).toBe(200);
    expect(adminPage1.pagination.hasNextPage).toBe(true);
    const p1Ids = new Set(adminPage1.opportunities.map((o) => o.id));
    expect(adminPage2.opportunities.every((o) => !p1Ids.has(o.id))).toBe(true);

    // Database unavailability fails loudly (503) instead of pretending catalogue is empty
    await expect(loadPublishedOpportunityCatalogue({ db: null })).rejects.toBeInstanceOf(
      CatalogueServiceError
    );
    await expect(
      lookupPublicOpportunityByIdOrSlugServer('opp-scale-0001', { db: null })
    ).rejects.toBeInstanceOf(CatalogueServiceError);
    await expect(
      queryAdminOpportunityCataloguePage(adminActor, { page: 1, pageSize: 50 }, { db: null })
    ).rejects.toBeInstanceOf(CatalogueServiceError);
  });
});

describe('C02.02B — ICTS-TIFR Real HTML Extraction & Closed-Cycle Handling', () => {
  const ictsSource: DurableSourceDocument = {
    id: 'src_icts_tifr_summer',
    name: 'ICTS-TIFR Summer Research Program',
    slug: 'icts-tifr-summer-research-program',
    sourceType: 'official_university_research_institute',
    sourceCategory: 'official_university_research_institute',
    ingestionMethod: 'permitted_public_web_crawler',
    ownerOrganizationId: null,
    officialWebsiteUrl: 'https://www.icts.res.in',
    sourceEndpointUrl: 'https://www.icts.res.in/academic/summer-research-program',
    canonicalDomain: 'icts.res.in',
    allowedDomains: ['icts.res.in'],
    allowedPaths: ['/academic/summer-research-program'],
    countryOrRegionScope: 'Pan-India',
    opportunityCategoriesSupported: ['Internships', 'Fellowships'],
    educationLevelsSupported: ['Undergraduate', 'Postgraduate'],
    permissionStatus: 'public_permitted_crawl',
    permissionBasis: 'Public institutional fellowship page permitted under robots.txt.',
    robotsTxtStatus: 'permitted',
    termsNotes: 'Public research fellowship notice.',
    attributionRequirement: 'Cite ICTS-TIFR.',
    evidenceUrls: ['https://www.icts.res.in/academic/summer-research-program'],
    verificationStatus: 'verified',
    lifecycleState: 'Active',
    healthStatus: 'healthy',
    freshnessStatus: 'fresh',
    pollingIntervalMinutes: 720,
    rateLimitPerMinute: 6,
    timeoutMs: 8000,
    maxRecordsPerRun: 10,
    lastSyncAt: null,
    lastSuccessAt: null,
    lastErrorAt: null,
    lastErrorSummary: null,
    consecutiveFailures: 0,
    createdBy: 'admin@eligibleiq.in',
    verifiedBy: 'admin@eligibleiq.in',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    connectorConfig: {
      id: 'cfg-icts',
      sourceId: 'src_icts_tifr_summer',
      connectorType: 'permitted_web_crawler',
      authMode: 'none',
      endpointUrl: 'https://www.icts.res.in/academic/summer-research-program',
      httpMethod: 'GET',
      crawlPolicy: {
        maxDepth: 1,
        maxResponseBytes: 512 * 1024,
        requireRobotsTxt: true,
      },
      geminiExtractionEnabled: false,
      isEnabled: true,
    },
  };

  test('strips navigation chrome, prioritizes Application deadline over Referee deadline, and resolves allowlisted Apply Online URL', () => {
    const connector = new PermittedWebCrawlerConnector();
    const html = `
      <!doctype html>
      <html>
        <head><title>Summer Research Program | ICTS</title></head>
        <body>
          <header><nav>Skip to main content Home About People Research Programs Events Contact</nav></header>
          <main>
            <h1>ICTS - S. N. Bhatt Memorial Excellence Fellowship Program</h1>
            <p>The International Centre for Theoretical Sciences (ICTS-TIFR) invites applications for its annual summer research fellowship in Bengaluru.</p>
            <p>Eligibility: Undergraduate students in their 3rd, 4th, or 5th year of B.Sc, B.Tech, BS-MS, or Masters students in physics, mathematics, and engineering.</p>
            <p>Application deadline: 15 December 2026, 5:00 PM IST. Referee deadline: 31 December 2026, 5:00 PM IST.</p>
            <p>Selected candidates will be provided stipends and accommodation during this program.</p>
            <a href="/program/snbhatt2027/apply">Apply Online</a>
          </main>
          <footer>Copyright ICTS-TIFR Bengaluru</footer>
        </body>
      </html>
    `;

    const records = connector.extractRawRecords(
      {
        notModified: false,
        statusCode: 200,
        rawBodyOrItems: html,
        nextCheckpoint: {},
        rateLimitRemaining: null,
        errorClassification: null,
        errorMessage: null,
      },
      {
        source: ictsSource,
        config: ictsSource.connectorConfig!,
        checkpoint: null,
      }
    );

    expect(records.length).toBe(1);
    expect(records[0].rawTitle).toBe('ICTS - S. N. Bhatt Memorial Excellence Fellowship Program');
    expect(records[0].rawDeadlineText).toContain('15 December 2026');
    expect(records[0].rawDeadlineText).not.toContain('31 December 2026');
    expect(records[0].rawDescription).not.toContain('Skip to main content');
    expect(records[0].rawCompensationText.toLowerCase()).toContain('stipend');
    expect(records[0].rawEligibilityText).toContain('Undergraduate students');
    expect(records[0].rawApplicationUrl).toBe('https://www.icts.res.in/program/snbhatt2027/apply');
  });

  test('closed recurring program page records a successful durable ingestion run with 0 fabricated candidates and advances checkpoint', async () => {
    const { db, store } = createCursorMockFirestore({
      sources: {
        [ictsSource.id]: ictsSource as unknown as Record<string, unknown>,
      },
    });

    const closedHtml = `
      <html>
        <body>
          <main>
            <h1>ICTS Summer Research Fellowship</h1>
            <p>Applications are currently closed for the 2026 cycle. Details for the next cohort will be announced later in the year.</p>
          </main>
        </body>
      </html>
    `;

    const run = await runDurableIngestionBatch({
      db,
      sourceIds: [ictsSource.id],
      triggeredBy: 'admin@eligibleiq.in',
      triggerType: 'manual_admin',
      robotsTxtBySourceId: {
        [ictsSource.id]: 'User-agent: *\nAllow: /\n',
      },
      secureFetcher: async () => ({
        statusCode: 200,
        headers: { 'content-type': 'text/html' },
        bodyText: closedHtml,
      }),
    });

    expect(run.sourcesSucceeded).toBe(1);
    expect(run.sourcesFailed).toBe(0);
    expect(run.sourceOutcomes.length).toBe(1);
    expect(run.sourceOutcomes[0].status).toBe('succeeded');
    expect(run.sourceOutcomes[0].fetchedCount).toBe(0);
    expect(run.sourceOutcomes[0].stagedNewCount).toBe(0);
    expect(run.sourceOutcomes[0].checkpointAdvanced).toBe(true);
    expect((store.get('ingestionStagingItems')?.size ?? 0)).toBe(0);
    expect((store.get('opportunities')?.size ?? 0)).toBe(0);
    expect((store.get('ingestionCheckpoints')?.has(ictsSource.id))).toBe(true);
  });
});

describe('C02.02B — Greenhouse Public Job Board ATS Connector Contract & Zero-Fabrication', () => {
  test('validates strict Greenhouse API URL allowlist and keeps registration drafts unapproved by default', () => {
    expect(
      parseGreenhouseBoardTokenFromUrl(
        'https://boards-api.greenhouse.io/v1/boards/stripe/jobs?content=true'
      )
    ).toEqual({ valid: true, boardToken: 'stripe' });

    expect(
      parseGreenhouseBoardTokenFromUrl('http://boards-api.greenhouse.io/v1/boards/stripe/jobs')
        .valid
    ).toBe(false);
    expect(
      parseGreenhouseBoardTokenFromUrl('https://evil.example.com/v1/boards/stripe/jobs').valid
    ).toBe(false);
    expect(
      parseGreenhouseBoardTokenFromUrl('https://169.254.169.254/latest/meta-data').valid
    ).toBe(false);
    expect(
      parseGreenhouseBoardTokenFromUrl('https://boards-api.greenhouse.io/v1/boards/stripe/offices')
        .valid
    ).toBe(false);

    // Connector is registered in the global registry
    const registered = globalConnectorRegistry.getConnector('greenhouse_job_board');
    expect(registered).toBeInstanceOf(GreenhouseJobBoardConnector);

    // Ready-to-approve draft starts strictly unverified and disabled
    expect(READY_TO_APPROVE_GREENHOUSE_SOURCE_DRAFT.permissionStatus).toBe(
      'prohibited_or_unverified'
    );
    expect(READY_TO_APPROVE_GREENHOUSE_SOURCE_DRAFT.connectorConfig.isEnabled).toBe(false);
    expect(READY_TO_APPROVE_GREENHOUSE_SOURCE_DRAFT.connectorConfig.connectorType).toBe(
      'greenhouse_job_board'
    );

    const customDraft = buildGreenhouseSourceRegistrationDraft({
      boardToken: 'razorpay',
      organizationName: 'Razorpay',
      officialWebsiteUrl: 'https://razorpay.com/jobs',
    });
    expect(customDraft.sourceEndpointUrl).toBe(
      'https://boards-api.greenhouse.io/v1/boards/razorpay/jobs'
    );
    expect(customDraft.allowedDomains).toContain('boards-api.greenhouse.io');
    expect(customDraft.allowedDomains).toContain('razorpay.com');

    const fullContentDraft = buildGreenhouseSourceRegistrationDraft({
      boardToken: 'razorpay',
      organizationName: 'Razorpay',
      officialWebsiteUrl: 'https://razorpay.com/jobs',
      includeFullContent: true,
    });
    expect(fullContentDraft.sourceEndpointUrl).toBe(
      'https://boards-api.greenhouse.io/v1/boards/razorpay/jobs?content=true'
    );
  });

  test('blocks unapproved Draft sources and ingests approved Greenhouse jobs into private staging without fabricating missing fields', async () => {
    const connector = new GreenhouseJobBoardConnector();
    const draftSource: DurableSourceDocument = {
      id: 'src_gh_stripe',
      name: 'Stripe Official Careers (Greenhouse)',
      slug: 'stripe-official-careers-greenhouse',
      sourceType: 'official_corporate_foundation_csr',
      sourceCategory: 'official_corporate_foundation_csr',
      ingestionMethod: 'official_api',
      ownerOrganizationId: null,
      officialWebsiteUrl: 'https://stripe.com/jobs',
      sourceEndpointUrl: 'https://boards-api.greenhouse.io/v1/boards/stripe/jobs?content=true',
      canonicalDomain: 'stripe.com',
      allowedDomains: [
        'stripe.com',
        'boards-api.greenhouse.io',
        'boards.greenhouse.io',
        'job-boards.greenhouse.io',
      ],
      allowedPaths: ['/v1/boards/stripe/jobs'],
      countryOrRegionScope: 'Global (Open to India)',
      opportunityCategoriesSupported: ['Internships', 'Jobs'],
      educationLevelsSupported: ['Undergraduate', 'Postgraduate'],
      permissionStatus: 'prohibited_or_unverified',
      permissionBasis: 'Draft awaiting admin verification.',
      robotsTxtStatus: 'permitted',
      termsNotes: '',
      attributionRequirement: 'Cite Stripe.',
      evidenceUrls: ['https://developers.greenhouse.io/job-board.html'],
      verificationStatus: 'unverified',
      lifecycleState: 'Draft',
      healthStatus: 'never_checked',
      freshnessStatus: 'unchecked',
      pollingIntervalMinutes: 720,
      rateLimitPerMinute: 6,
      timeoutMs: 8000,
      maxRecordsPerRun: 2,
      lastSyncAt: null,
      lastSuccessAt: null,
      lastErrorAt: null,
      lastErrorSummary: null,
      consecutiveFailures: 0,
      createdBy: 'admin@eligibleiq.in',
      verifiedBy: null,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
      connectorConfig: {
        id: 'cfg-gh-stripe',
        sourceId: 'src_gh_stripe',
        connectorType: 'greenhouse_job_board',
        authMode: 'none',
        endpointUrl: 'https://boards-api.greenhouse.io/v1/boards/stripe/jobs?content=true',
        httpMethod: 'GET',
        crawlPolicy: {
          maxDepth: 1,
          maxResponseBytes: 4 * 1024 * 1024,
          requireRobotsTxt: false,
        },
        geminiExtractionEnabled: false,
        isEnabled: false,
      },
    };

    // Unapproved Draft source must be denied
    const draftPerm = connector.checkPermissions(draftSource, draftSource.connectorConfig!);
    expect(draftPerm.permitted).toBe(false);

    // Approved Active source
    const approvedSource: DurableSourceDocument = {
      ...draftSource,
      permissionStatus: 'explicit_api_terms',
      verificationStatus: 'verified',
      lifecycleState: 'Active',
      verifiedBy: 'admin@eligibleiq.in',
      connectorConfig: {
        ...(draftSource.connectorConfig as SourceConnectorConfig),
        isEnabled: true,
      },
    };

    const greenhouseApiResponse = JSON.stringify({
      jobs: [
        {
          id: 7490001,
          internal_job_id: 3200001,
          requisition_id: 'REQ-IND-001',
          title: 'Software Engineering Intern',
          company_name: 'Stripe',
          location: { name: 'Bengaluru, India' },
          absolute_url: 'https://stripe.com/jobs/listing/software-engineering-intern/7490001',
          updated_at: '2026-12-12T08:00:00-05:00',
          first_published: '2026-12-10T08:00:00-05:00',
          application_deadline: null,
          content:
            '&lt;p&gt;Join Stripe Engineering in Bengaluru to build reliable financial infrastructure.&lt;/p&gt;&lt;script&gt;alert(1)&lt;/script&gt;',
        },
        {
          id: 7490002,
          internal_job_id: 3200002,
          requisition_id: 'REQ-IND-002',
          title: 'Backend Engineer I, Payments (New Grad)',
          company_name: 'Stripe',
          location: { name: 'Remote - India' },
          absolute_url: 'https://boards.greenhouse.io/stripe/jobs/7490002',
          updated_at: '2026-12-12T09:00:00-05:00',
          application_deadline: null,
          content: '&lt;div&gt;Entry-level role open to freshers and 2027 graduates working on distributed payment ledger APIs.&lt;/div&gt;',
        },
        {
          // 3rd job must be capped out by maxRecordsPerRun=2
          id: 7490003,
          title: 'Overflow Role Beyond Cap',
          company_name: 'Stripe',
          location: { name: 'Bengaluru, India' },
          absolute_url: 'https://boards.greenhouse.io/stripe/jobs/7490003',
          content: '&lt;p&gt;Should be truncated by maxRecordsPerRun.&lt;/p&gt;',
        },
      ],
    });

    const { db, store } = createCursorMockFirestore({
      sources: {
        [approvedSource.id]: approvedSource as unknown as Record<string, unknown>,
      },
    });

    const run1 = await runDurableIngestionBatch({
      db,
      sourceIds: [approvedSource.id],
      triggeredBy: 'admin@eligibleiq.in',
      triggerType: 'manual_admin',
      secureFetcher: async () => ({
        statusCode: 200,
        headers: { etag: '"gh-etag-1"', 'content-type': 'application/json' },
        bodyText: greenhouseApiResponse,
      }),
    });

    expect(run1.sourcesSucceeded).toBe(1);
    expect(run1.sourcesFailed).toBe(0);
    expect(run1.sourceOutcomes[0].fetchedCount).toBe(2); // capped by maxRecordsPerRun=2
    expect(run1.sourceOutcomes[0].stagedNewCount).toBe(2);
    expect((store.get('opportunities')?.size ?? 0)).toBe(0); // NEVER auto-publishes
    expect((store.get('publicOpportunities')?.size ?? 0)).toBe(0);

    const stagedItems = Array.from(store.get('ingestionStagingItems')?.values() ?? []);
    expect(stagedItems.length).toBe(2);

    const internItem = stagedItems.find(
      (item) => (item.proposedOpportunity as Record<string, unknown>)?.title === 'Software Engineering Intern'
    );
    expect(internItem).toBeDefined();
    expect(internItem?.status).toBe('pending_review');
    expect(internItem?.connectorType).toBe('greenhouse_job_board');

    const proposed = internItem?.proposedOpportunity as Record<string, unknown>;
    expect(proposed.organization).toBe('Stripe');
    expect(proposed.location).toBe('Bengaluru, India');
    expect(proposed.category).toBe('Internships');
    expect(proposed.applicationUrl).toBe(
      'https://stripe.com/jobs/listing/software-engineering-intern/7490001'
    );
    expect(String(proposed.summary)).toContain('reliable financial infrastructure');
    expect(String(proposed.summary)).not.toContain('<script>');
    // Strict zero-fabrication assertions:
    expect(proposed.eligibleBatches).toEqual([]);
    expect(proposed.eligibleStages).toEqual([]);
    expect(proposed.eligibleDegrees).toEqual([]);
    expect(proposed.maxExperienceMonths).toBeNull();
    expect(proposed.experienceRequirementStatus).toBe('unknown');
    expect(proposed.compensation).toBe('Not specified');
    expect(proposed.deadline).toBe('Unspecified');
    expect(proposed.deadlineType).toBe('Deadline unspecified');

    // Run 2 drains deferred item 7490003 (excluded as experience_unknown) to reach snapshotComplete=true,
    // and Run 3 with HTTP 304 Not Modified advances cleanly via conditional ETag without creating duplicates.
    const run2 = await runDurableIngestionBatch({
      db,
      sourceIds: [approvedSource.id],
      triggeredBy: 'admin@eligibleiq.in',
      triggerType: 'manual_admin',
      secureFetcher: async (_url, opts) => {
        expect(opts.headers?.['if-none-match']).toBeUndefined();
        return {
          statusCode: 200,
          headers: { etag: '"gh-etag-1"', 'content-type': 'application/json' },
          bodyText: greenhouseApiResponse,
        };
      },
    });
    expect(run2.sourcesSucceeded).toBe(1);
    expect(run2.sourceOutcomes[0].snapshotComplete).toBe(true);
    expect((store.get('ingestionStagingItems')?.size ?? 0)).toBe(2);

    const run3 = await runDurableIngestionBatch({
      db,
      sourceIds: [approvedSource.id],
      triggeredBy: 'admin@eligibleiq.in',
      triggerType: 'manual_admin',
      secureFetcher: async (_url, opts) => {
        expect(opts.headers?.['if-none-match']).toBe('"gh-etag-1"');
        return {
          statusCode: 304,
          headers: { etag: '"gh-etag-1"' },
          bodyText: '',
        };
      },
    });
    expect(run3.sourcesSucceeded).toBe(1);
    expect(run3.sourcesFailed).toBe(0);
    expect(run3.sourceOutcomes[0].status).toBe('not_modified');
    expect((store.get('ingestionStagingItems')?.size ?? 0)).toBe(2);
  });
});
