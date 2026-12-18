import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { FieldPath, type Firestore } from 'firebase-admin/firestore';
import {
  CURATED_COLLECTIONS,
  getDeadlineMetrics,
  isOpportunityDeadlineExpired,
  parseExactOfficialDeadlineTimestamp,
  resolveExperienceRequirement,
  type OpportunityRecord,
  type StudentProfile,
} from '@/lib/opportunities-data';
import { evaluateHardOpportunityEligibility } from '@/lib/passport/eligibility-recommendation-engine';
import { buildComprehensiveEligibilityBreakdown } from '@/lib/detail/detail-engine';
import { analyzeCatalogueCoverage } from '@/lib/catalogue/coverage-audit';
import {
  loadAdminOpportunityCatalogue,
  loadPublishedOpportunityCatalogue,
  validateOpportunityPayloadInput,
} from '@/lib/catalogue/server';
import {
  buildGreenhouseJobDetailEndpointUrl,
  buildGreenhouseSourceRegistrationDraft,
  evaluateGreenhouseJobRelevance,
  extractExplicitGreenhouseEligibility,
  GreenhouseJobBoardConnector,
  validateGreenhouseJobDetailUrl,
} from '@/lib/ingestion/connectors/greenhouse-connector';
import {
  buildBulkReviewReport,
  importPortableCandidatesServer,
  parsePortableCandidatesContent,
  PORTABLE_CANDIDATE_SCHEMA_VERSION,
  publishApprovedCandidatesServer,
  validateAndEvaluatePortableCandidates,
  type BulkPublishApprovalManifestV1,
  type PortableOpportunityCandidateV1,
} from '@/lib/catalogue/bulk-import-and-review';
import {
  EXPECTED_PRODUCTION_DATABASE_ID,
  EXPECTED_PRODUCTION_PROJECT_ID,
  classifyStagingRawRevision,
  parseCatalogueCliArgs,
  validateProductionTargetEnvironment,
  verifyOwnerSuperAdminIdentity,
} from '@/scripts/catalogue-operations';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';

function createMockFirestore(
  initialCollections: Record<string, Record<string, Record<string, unknown>>> = {}
): {
  db: Firestore;
  store: Map<string, Map<string, Record<string, unknown>>>;
} {
  const store = new Map<string, Map<string, Record<string, unknown>>>();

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

  const makeDocRef = (colName: string, docId: string) => ({
    id: docId,
    path: `${colName}/${docId}`,
    async get() {
      const data = getCol(colName).get(docId);
      return {
        id: docId,
        exists: data !== undefined,
        data: () => (data ? structuredClone(data) : undefined),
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
      const existing = col.get(docId) ?? {};
      col.set(docId, { ...existing, ...structuredClone(data) });
    },
    async delete() {
      getCol(colName).delete(docId);
    },
  });

  const makeQuery = (spec: QuerySpec): Record<string, unknown> => ({
    where(field: string, op: string, value: unknown) {
      return makeQuery({
        ...spec,
        filters: [...spec.filters, { field, op, value }],
      });
    },
    orderBy(field: string | FieldPath, dir: 'asc' | 'desc' = 'asc') {
      return makeQuery({ ...spec, orderByField: field, orderByDir: dir });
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
      const col = getCol(spec.colName);
      let entries = Array.from(col.entries()).filter(([, data]) =>
        spec.filters.every((f) => {
          if (f.op === '==') return data[f.field] === f.value;
          if (f.op === 'in' && Array.isArray(f.value)) return f.value.includes(data[f.field]);
          return true;
        })
      );

      if (spec.orderByField) {
        const isDocId =
          spec.orderByField instanceof FieldPath ||
          String(spec.orderByField) === '__name__';
        entries.sort((a, b) => {
          const av = isDocId ? a[0] : String(a[1][String(spec.orderByField)] ?? '');
          const bv = isDocId ? b[0] : String(b[1][String(spec.orderByField)] ?? '');
          return spec.orderByDir === 'desc' ? bv.localeCompare(av) : av.localeCompare(bv);
        });
      }

      if (spec.startAfterCursor !== null) {
        const idx = entries.findIndex(([id]) => id === spec.startAfterCursor);
        if (idx >= 0) entries = entries.slice(idx + 1);
      }
      if (spec.limitVal !== null) {
        entries = entries.slice(0, spec.limitVal);
      }

      const docs = entries.map(([id, data]) => ({
        id,
        exists: true,
        ref: makeDocRef(spec.colName, id),
        data: () => structuredClone(data),
      }));

      return {
        empty: docs.length === 0,
        size: docs.length,
        docs,
        forEach(cb: (d: (typeof docs)[number]) => void) {
          docs.forEach(cb);
        },
      };
    },
  });

  let autoCounter = 0;

  const db = {
    collection(colName: string) {
      return {
        ...makeQuery({
          colName,
          filters: [],
          orderByField: null,
          orderByDir: 'asc',
          startAfterCursor: null,
          limitVal: null,
        }),
        doc(docId?: string) {
          const id = docId ?? `auto_${++autoCounter}`;
          return makeDocRef(colName, id);
        },
        async add(data: Record<string, unknown>) {
          const id = `auto_${++autoCounter}`;
          const ref = makeDocRef(colName, id);
          await ref.set(data);
          return ref;
        },
      };
    },
    async runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      const tx = {
        async get(ref: ReturnType<typeof makeDocRef>) {
          return ref.get();
        },
        create(ref: ReturnType<typeof makeDocRef>, data: Record<string, unknown>) {
          void ref.set(data);
          return tx;
        },
        set(ref: ReturnType<typeof makeDocRef>, data: Record<string, unknown>, opts?: { merge?: boolean }) {
          void ref.set(data, opts);
          return tx;
        },
        update(ref: ReturnType<typeof makeDocRef>, data: Record<string, unknown>) {
          void ref.update(data);
          return tx;
        },
        delete(ref: ReturnType<typeof makeDocRef>) {
          void ref.delete();
          return tx;
        },
      };
      return fn(tx);
    },
    batch() {
      const ops: Array<() => Promise<void>> = [];
      return {
        set(ref: ReturnType<typeof makeDocRef>, data: Record<string, unknown>, opts?: { merge?: boolean }) {
          ops.push(() => ref.set(data, opts));
        },
        update(ref: ReturnType<typeof makeDocRef>, data: Record<string, unknown>) {
          ops.push(() => ref.update(data));
        },
        delete(ref: ReturnType<typeof makeDocRef>) {
          ops.push(() => ref.delete());
        },
        async commit() {
          for (const op of ops) await op();
        },
      };
    },
  } as unknown as Firestore;

  return { db, store };
}

const NOW_SEC = Math.floor(Date.parse('2026-12-15T07:30:00Z') / 1000);

const OWNER_IDENTITY: VerifiedServerIdentity = {
  uid: 'owner-uid-001',
  email: 'sharshitsingh007@gmail.com',
  emailVerified: true,
  displayName: 'Harshit Singh',
  issuedAtSec: NOW_SEC,
  expiresAtSec: NOW_SEC + 3600,
  adminRole: 'super_admin',
  adminRecordId: 'owner-uid-001',
  roleStorageAvailable: true,
};

const FRESHER_PROFILE: StudentProfile = {
  fullName: 'Aarav Sharma',
  institution: 'IIT Madras',
  degree: 'B.Tech / B.E.',
  branch: 'Computer Science',
  graduationYear: 2027,
  academicStage: 'Final Year',
  academicScore: '8.5 CGPA',
  experienceMonths: 0,
  skills: ['TypeScript', 'React', 'Python'],
  preferredCategories: ['Internships', 'Jobs'],
  preferredWorkModes: ['Hybrid', 'On-site'],
  preferredLocations: ['Bengaluru'],
  qualifiedExams: [],
  targetRole: 'Software Engineer',
  activeBacklogs: 0,
};

function makeBaseOpportunity(overrides: Partial<OpportunityRecord> = {}): OpportunityRecord {
  return {
    id: 'opp-sample-verified-001',
    title: 'Sample Verified Opportunity',
    organization: 'Sample Organization',
    category: 'Internships',
    classification: 'Engineering Internship',
    summary: 'Verified engineering internship for students in Bengaluru.',
    location: 'Bengaluru, Karnataka',
    workMode: 'On-site',
    compensation: 'Not disclosed in official listing',
    compensationType: 'Stipend',
    deadline: '2027-01-31',
    deadlineType: 'Officially announced',
    eligibleStages: ['Third Year', 'Final Year'],
    eligibleDegrees: ['B.Tech / B.E.'],
    eligibleBatches: [2027],
    maxExperienceMonths: null,
    experienceRequirementStatus: 'unknown',
    unknownEligibilityFields: ['experience'],
    requiredSkills: ['TypeScript'],
    requiredExam: 'None',
    officialUrl: 'https://example.org/careers/intern-2027',
    sourceType: 'Official source',
    sourceName: 'Sample Official Board',
    lastChecked: '2026-12-15T07:00:00Z',
    status: 'published',
    verificationStatus: 'officially_verified',
    verifiedAt: '2026-12-15T07:00:00Z',
    verifiedBy: 'owner-uid-001',
    ...overrides,
  };
}

function makeBaseCandidate(
  overrides: Partial<PortableOpportunityCandidateV1> = {}
): PortableOpportunityCandidateV1 {
  return {
    id: 'opp-cand-valid-001',
    title: 'Software Engineer Intern 2027',
    organization: 'Acme India Technologies',
    category: 'Internships',
    classification: 'Engineering Internship',
    summary: 'Verified summer internship in Bengaluru for final-year B.Tech students.',
    location: 'Bengaluru, Karnataka',
    workMode: 'Hybrid',
    officialUrl: 'https://careers.acme-india.example.com/jobs/1001',
    applicationUrl: 'https://careers.acme-india.example.com/jobs/1001/apply',
    sourceIdentifier: 'src-acme-careers',
    sourceType: 'Official source',
    sourceName: 'Acme India Official Careers',
    availabilityEvidence: 'Verified live on 2026-12-15 via official careers page.',
    eligibilityEvidence: 'Final-year B.Tech Computer Science students graduating in 2027.',
    deadlineEvidence: 'Official portal states applications close 31 January 2027.',
    compensationEvidence: 'Stipend not disclosed in official listing.',
    verifiedAt: '2026-12-15T07:00:00Z',
    verificationStatus: 'officially_verified',
    compensation: 'Not disclosed in official listing',
    compensationType: 'Stipend',
    deadline: '2027-01-31',
    deadlineType: 'Officially announced',
    eligibleStages: ['Final Year'],
    eligibleDegrees: ['B.Tech / B.E.'],
    eligibleBatches: [2027],
    maxExperienceMonths: null,
    experienceRequirementStatus: 'unknown',
    unknownFields: ['experience', 'compensation'],
    requiredSkills: ['TypeScript', 'Data Structures'],
    requiredExam: 'None',
    ...overrides,
  };
}

describe('C02.03A — 1. Exact official closing timestamps vs IST calendar deadlines', () => {
  test('parses exact IST closing timestamp from official notice text', () => {
    expect(parseExactOfficialDeadlineTimestamp('15 December 2026, 5:00 PM IST')?.isoTimestamp).toBe(
      '2026-12-15T17:00:00+05:30'
    );
    expect(parseExactOfficialDeadlineTimestamp('2026-12-15 17:00 IST')?.isoTimestamp).toBe(
      '2026-12-15T17:00:00+05:30'
    );
    expect(parseExactOfficialDeadlineTimestamp('2026-12-15T17:00:00+05:30')?.isoTimestamp).toBe(
      '2026-12-15T17:00:00+05:30'
    );
    expect(parseExactOfficialDeadlineTimestamp('2026-12-15')).toBeNull();
  });

  test('enforces ICTS-TIFR 15 Dec 2026 5:00 PM IST exact cutoff without extending to midnight', () => {
    const ictsOpp = makeBaseOpportunity({
      id: 'opp-icts-sn-bhatt-2027',
      deadline: '2026-12-15',
      deadlineExactAt: '2026-12-15T17:00:00+05:30',
    });

    const oneSecBefore = new Date('2026-12-15T16:59:59+05:30');
    expect(isOpportunityDeadlineExpired(ictsOpp, oneSecBefore)).toBe(false);
    expect(
      getDeadlineMetrics(ictsOpp.deadline, oneSecBefore, ictsOpp.deadlineExactAt).isExpired
    ).toBe(false);

    const exactClosing = new Date('2026-12-15T17:00:00+05:30');
    expect(isOpportunityDeadlineExpired(ictsOpp, exactClosing)).toBe(true);
    expect(
      getDeadlineMetrics(ictsOpp.deadline, exactClosing, ictsOpp.deadlineExactAt).isExpired
    ).toBe(true);

    const eveningSameDay = new Date('2026-12-15T18:30:00+05:30');
    expect(isOpportunityDeadlineExpired(ictsOpp, eveningSameDay)).toBe(true);
  });

  test('keeps date-only YYYY-MM-DD deadlines open until 23:59:59 IST and closes at 00:00:00 IST next day', () => {
    const dateOnlyOpp = makeBaseOpportunity({
      deadline: '2026-12-15',
      deadlineExactAt: undefined,
    });

    expect(isOpportunityDeadlineExpired(dateOnlyOpp, new Date('2026-12-15T23:59:59+05:30'))).toBe(
      false
    );
    expect(isOpportunityDeadlineExpired(dateOnlyOpp, new Date('2026-12-16T00:00:00+05:30'))).toBe(
      true
    );
  });
});

describe('C02.03A — 2. Unknown experience & ambiguous eligibility integrity', () => {
  test('never represents unknown experience as 0 or fresher-eligible', () => {
    const unknownExpOpp = makeBaseOpportunity({
      maxExperienceMonths: null,
      experienceRequirementStatus: 'unknown',
      unknownEligibilityFields: ['experience', 'degrees', 'batches'],
      eligibleDegrees: [],
      eligibleBatches: [],
    });

    const resolved = resolveExperienceRequirement(unknownExpOpp);
    expect(resolved.kind).toBe('unknown');
    expect(resolved.acceptsZeroExperience).toBe(false);

    // Hard eligibility engine MUST mark experience, degrees, and batches as Unknown (never Pass)
    const hardEval = evaluateHardOpportunityEligibility(unknownExpOpp, FRESHER_PROFILE);
    const expReq = hardEval.requirementEvaluations.find((r) => r.fieldKey === 'experienceMonths');
    const degReq = hardEval.requirementEvaluations.find((r) => r.fieldKey === 'degree');
    const batchReq = hardEval.requirementEvaluations.find((r) => r.fieldKey === 'graduationYear');
    expect(expReq?.result).toBe('Unknown');
    expect(degReq?.result).toBe('Unknown');
    expect(batchReq?.result).toBe('Unknown');
    expect(hardEval.outcome).not.toBe('Eligible');

    // Detail engine MUST render unknown_in_source / Not specified in source
    const breakdown = buildComprehensiveEligibilityBreakdown(unknownExpOpp, FRESHER_PROFILE);
    const detailExp = breakdown.rows.find((c) => c.id === 'req-experience');
    expect(detailExp?.outcome).toBe('unknown_in_source');
    expect(detailExp?.outcomeLabel).toBe('Not specified in source');

    // Curated "No-Experience / Fresher" collection MUST exclude unknown-experience listings
    const noExpCollection = CURATED_COLLECTIONS.find((c) => c.id === 'col-no-experience-jobs');
    expect(noExpCollection).toBeDefined();
    expect(noExpCollection!.filterPredicate(unknownExpOpp)).toBe(false);

    // Coverage audit MUST NOT count unknown experience under fresher_zero_experience
    const audit = analyzeCatalogueCoverage({
      opportunities: [unknownExpOpp],
    });
    const fresherBucket = audit.segments.find((b) => b.key === 'fresher_zero_experience');
    expect(fresherBucket?.total).toBe(0);
  });

  test('explicit zero-experience passes for freshers while explicit minimum experience rejects 0-month freshers', () => {
    const explicitFresherOpp = makeBaseOpportunity({
      category: 'Jobs',
      minExperienceMonths: 0,
      maxExperienceMonths: 18,
      experienceRequirementStatus: 'zero_experience_explicit',
      unknownEligibilityFields: [],
    });
    expect(resolveExperienceRequirement(explicitFresherOpp).acceptsZeroExperience).toBe(true);
    const passEval = evaluateHardOpportunityEligibility(explicitFresherOpp, FRESHER_PROFILE);
    expect(
      passEval.requirementEvaluations.find((r) => r.fieldKey === 'experienceMonths')?.result
    ).toBe('Pass');

    const minExpOpp = makeBaseOpportunity({
      category: 'Jobs',
      minExperienceMonths: 36,
      maxExperienceMonths: null,
      experienceRequirementStatus: 'explicit_range',
      unknownEligibilityFields: [],
    });
    expect(resolveExperienceRequirement(minExpOpp).acceptsZeroExperience).toBe(false);
    const failEval = evaluateHardOpportunityEligibility(minExpOpp, FRESHER_PROFILE);
    expect(
      failEval.requirementEvaluations.find((r) => r.fieldKey === 'experienceMonths')?.result
    ).toBe('Fail');
  });

  test('server payload validation rejects conflicting experience claims', () => {
    const base = makeBaseOpportunity();
    expect(() =>
      validateOpportunityPayloadInput({
        ...base,
        experienceRequirementStatus: 'unknown',
        maxExperienceMonths: 0,
      })
    ).toThrow(/unknown/i);

    expect(() =>
      validateOpportunityPayloadInput({
        ...base,
        experienceRequirementStatus: 'zero_experience_explicit',
        minExperienceMonths: 24,
        maxExperienceMonths: 48,
      })
    ).toThrow(/zero_experience_explicit/i);
  });
});

describe('C02.03A — 3. Greenhouse bounded job-detail retrieval & India/entry-level filtering', () => {
  test('validates Greenhouse detail URLs strictly and rejects off-host/query tampering', () => {
    const goodUrl = buildGreenhouseJobDetailEndpointUrl('stripe', '8130876');
    expect(goodUrl).toBe('https://boards-api.greenhouse.io/v1/boards/stripe/jobs/8130876');
    expect(validateGreenhouseJobDetailUrl(goodUrl, 'stripe').valid).toBe(true);
    expect(validateGreenhouseJobDetailUrl(goodUrl, 'rubrik').valid).toBe(false);
    expect(
      validateGreenhouseJobDetailUrl('https://evil.example.com/v1/boards/stripe/jobs/8130876').valid
    ).toBe(false);
    expect(
      validateGreenhouseJobDetailUrl(
        'https://boards-api.greenhouse.io/v1/boards/stripe/jobs/8130876?content=true'
      ).valid
    ).toBe(false);
  });

  test('filters out non-India and senior roles while admitting India intern/new-grad roles', () => {
    expect(
      evaluateGreenhouseJobRelevance({
        title: 'Senior Account Executive',
        location: { name: 'San Francisco, CA' },
      }).isPromisingForIndiaStudentCatalogue
    ).toBe(false);

    expect(
      evaluateGreenhouseJobRelevance({
        title: 'Staff Software Engineer',
        location: { name: 'Bengaluru, India' },
      }).isPromisingForIndiaStudentCatalogue
    ).toBe(false);

    expect(
      evaluateGreenhouseJobRelevance({
        title: 'Software Engineer, New Grad',
        location: { name: 'Bangalore' },
      }).isPromisingForIndiaStudentCatalogue
    ).toBe(true);

    expect(
      evaluateGreenhouseJobRelevance({
        title: 'Software Engineer (UI) - Winter Intern',
        location: { name: 'Bangalore' },
      }).isPromisingForIndiaStudentCatalogue
    ).toBe(true);
  });

  test('extracts explicit experience when present and preserves unknown as null when omitted', () => {
    const explicit = extractExplicitGreenhouseEligibility(
      'Minimum requirements: Bachelor degree in Computer Science graduating in 2027. 0-2 years of experience. Freshers welcome.',
      'Software Engineer, New Grad'
    );
    expect(explicit.experienceRequirementStatus).toBe('zero_experience_explicit');
    expect(explicit.minExperienceMonths).toBe(0);
    expect(explicit.maxExperienceMonths).toBe(24);
    expect(explicit.eligibleBatches).toContain(2027);

    const omitted = extractExplicitGreenhouseEligibility(
      'Join our Bengaluru team for a 2-month product management internship owning a core PRD.',
      'Product Management Intern'
    );
    expect(omitted.experienceRequirementStatus).toBe('unknown');
    expect(omitted.maxExperienceMonths).toBeNull();
    expect(omitted.unknownEligibilityFields).toContain('experience');
  });

  test('fetchBatch enforces maxDetailFetchesPerRun ceiling and only fetches detail JSON for India entry-level candidates', async () => {
    const connector = new GreenhouseJobBoardConnector();
    const draft = buildGreenhouseSourceRegistrationDraft({
      id: 'src-gh-test-stripe',
      name: 'Stripe Careers',
      boardToken: 'stripe',
      officialWebsiteUrl: 'https://stripe.com/jobs',
      countryOrRegionScope: 'Regional (India)',
    });
    const activeSource = {
      ...draft,
      id: 'src-gh-test-stripe',
      ownerOrganizationId: null,
      lifecycleState: 'Active' as const,
      verificationStatus: 'verified' as const,
      robotsTxtStatus: 'permitted' as const,
      permissionStatus: 'explicit_api_terms' as const,
      healthStatus: 'healthy' as const,
      freshnessStatus: 'fresh' as const,
      pollingIntervalMinutes: 720,
      rateLimitPerMinute: 10,
      timeoutMs: 8000,
      maxRecordsPerRun: 10,
      lastSyncAt: null,
      lastSuccessAt: null,
      lastErrorAt: null,
      lastErrorSummary: null,
      consecutiveFailures: 0,
      createdBy: 'owner-uid-001',
      createdAt: '2026-12-15T00:00:00Z',
      updatedAt: '2026-12-15T00:00:00Z',
      verifiedBy: 'owner-uid-001',
      verifiedAt: '2026-12-15T00:00:00Z',
      isSampleConfiguration: false,
    };

    const fetchedUrls: string[] = [];
    const mockSecureFetcher = async (url: string) => {
      fetchedUrls.push(url);

      if (url.endsWith('/jobs')) {
        return {
          status: 200,
          contentType: 'application/json',
          headers: {},
          bodyText: JSON.stringify({
            jobs: [
              {
                id: 1001,
                title: 'Senior Account Executive',
                location: { name: 'San Francisco, CA' },
                absolute_url: 'https://stripe.com/jobs/1001',
              },
              {
                id: 1002,
                title: 'Software Engineer, New Grad',
                location: { name: 'Bangalore' },
                absolute_url: 'https://stripe.com/jobs/1002',
              },
              {
                id: 1003,
                title: 'Product Intern',
                location: { name: 'Bengaluru, India' },
                absolute_url: 'https://stripe.com/jobs/1003',
              },
              {
                id: 1004,
                title: 'University Graduate Analyst',
                location: { name: 'Hyderabad, India' },
                absolute_url: 'https://stripe.com/jobs/1004',
              },
            ],
          }),
        };
      }

      const idMatch = url.match(/\/jobs\/(\d+)$/);
      const jobId = idMatch ? Number(idMatch[1]) : 0;
      const bodyByJob: Record<number, Record<string, unknown>> = {
        1002: {
          id: 1002,
          title: 'Software Engineer, New Grad',
          company_name: 'Stripe',
          location: { name: 'Bangalore' },
          absolute_url: 'https://stripe.com/jobs/1002',
          updated_at: '2026-12-14T10:00:00Z',
          content: '<p>Bachelor degree in CS. 0-1 years of experience.</p>',
        },
        1003: {
          id: 1003,
          title: 'Product Intern',
          company_name: 'Stripe',
          location: { name: 'Bengaluru, India' },
          absolute_url: 'https://stripe.com/jobs/1003',
          updated_at: '2026-12-14T10:00:00Z',
          content: '<p>Exciting product internship in Bengaluru without numeric experience criteria.</p>',
        },
      };
      return {
        status: 200,
        contentType: 'application/json',
        headers: {},
        bodyText: JSON.stringify(bodyByJob[jobId] || {}),
      };
    };

    const batch = await connector.fetchBatch({
      source: activeSource,
      config: {
        sourceId: activeSource.id,
        connectorType: 'greenhouse_job_board_api',
        authMode: 'none',
        endpointUrl: 'https://boards-api.greenhouse.io/v1/boards/stripe/jobs',
        httpMethod: 'GET',
        isEnabled: true,
        fieldMapping: {
          maxDetailFetchesPerRun: 2,
        },
      },
      checkpoint: null,
      secureFetcher: mockSecureFetcher,
    });

    // 1 list fetch + 2 bounded detail fetches (job 1001 filtered out, job 1004 capped by maxDetailFetchesPerRun=2)
    expect(fetchedUrls).toEqual([
      'https://boards-api.greenhouse.io/v1/boards/stripe/jobs',
      'https://boards-api.greenhouse.io/v1/boards/stripe/jobs/1002',
      'https://boards-api.greenhouse.io/v1/boards/stripe/jobs/1003',
    ]);
    const extracted = connector.extractRawRecords(batch, {
      source: activeSource,
      config: {
        sourceId: activeSource.id,
        connectorType: 'greenhouse_job_board_api',
        authMode: 'none',
        endpointUrl: 'https://boards-api.greenhouse.io/v1/boards/stripe/jobs',
        httpMethod: 'GET',
        isEnabled: true,
      },
      checkpoint: null,
    });
    expect(extracted.length).toBe(3);

    const normalizedIntern = await connector.normalizeRecord(extracted[1], activeSource);
    expect(normalizedIntern?.experienceRequirementStatus).toBe('unknown');
    expect(normalizedIntern?.maxExperienceMonths).toBeNull();
  });
});

describe('C02.03A — 4 & 5. Portable JSON/JSONL import, bulk review report, and explicit approval publication', () => {
  test('parses both JSON envelope and JSONL, validates URLs/expiry/duplicates, and stages strictly into pending_review', async () => {
    const valid = makeBaseCandidate();
    const expiredExact = makeBaseCandidate({
      id: 'opp-expired-exact-icts',
      title: 'ICTS Exact Cutoff Expired',
      officialUrl: 'https://www.icts.res.in/program/expired-test',
      deadline: '2026-12-15',
      deadlineExactAt: '2026-12-15T17:00:00+05:30',
    });
    const unsafeUrl = makeBaseCandidate({
      id: 'opp-unsafe-url',
      title: 'Unsafe Link Opportunity',
      officialUrl: 'javascript:alert(1)',
    });
    const dupUrl = makeBaseCandidate({
      id: 'opp-dup-url',
      title: 'Duplicate Link Opportunity',
      officialUrl: valid.officialUrl,
    });

    const jsonlText = [valid, expiredExact, unsafeUrl, dupUrl]
      .map((item) => JSON.stringify(item))
      .join('\n');
    const parsed = parsePortableCandidatesContent(jsonlText, 'jsonl');
    expect(parsed.format).toBe('jsonl');
    expect(parsed.parseErrors.length).toBe(0);
    expect(parsed.candidates.length).toBe(4);

    // Evaluate at 2026-12-15T17:05:00+05:30 (5 minutes after ICTS exact cutoff)
    const nowIso = '2026-12-15T17:05:00+05:30';
    const evalRes = validateAndEvaluatePortableCandidates(parsed.candidates, [], nowIso);
    expect(evalRes.validNewCount).toBe(1);
    expect(evalRes.expiredRejectedCount).toBe(1);
    expect(evalRes.invalidRejectedCount).toBe(1);
    expect(evalRes.duplicateCount).toBe(1);

    const parsedSingle = parsePortableCandidatesContent(
      JSON.stringify({
        schemaVersion: PORTABLE_CANDIDATE_SCHEMA_VERSION,
        candidates: [valid],
      }),
      'json'
    );

    // Dry-run writes ZERO documents
    const { db, store } = createMockFirestore();
    const dryRunRes = await importPortableCandidatesServer(
      OWNER_IDENTITY,
      parsedSingle.candidates,
      { db, mode: 'dry_run', nowIso }
    );
    expect(dryRunRes.persistedPendingReviewIds.length).toBe(0);
    expect(dryRunRes.validationReport.validNewCount).toBe(1);
    expect(dryRunRes.autoPublishedCount).toBe(0);
    expect(store.get('opportunities')?.size ?? 0).toBe(0);
    expect(store.get('publicOpportunities')?.size ?? 0).toBe(0);

    // Apply stages strictly into pending_review and NEVER auto-publishes to publicOpportunities
    const applyRes = await importPortableCandidatesServer(
      OWNER_IDENTITY,
      parsedSingle.candidates,
      { db, mode: 'apply', nowIso }
    );
    expect(applyRes.persistenceErrors).toEqual([]);
    expect(applyRes.persistedPendingReviewIds).toEqual([valid.id!]);
    expect(applyRes.autoPublishedCount).toBe(0);
    expect(store.get('opportunities')?.get(valid.id!)?.status).toBe('pending_review');
    expect(store.get('publicOpportunities')?.size ?? 0).toBe(0);
  });

  test('refuses unreviewed bulk publish and publishes ONLY explicitly approved items through canonical services', async () => {
    const { db, store } = createMockFirestore();
    const candA = makeBaseCandidate({
      id: 'opp-bulk-a',
      title: 'Software Engineering Intern 2027',
      officialUrl: 'https://careers.acme-india.example.com/jobs/a',
    });
    const candB = makeBaseCandidate({
      id: 'opp-bulk-b',
      title: 'Product Analytics Fellowship 2027',
      officialUrl: 'https://careers.acme-india.example.com/jobs/b',
    });

    const nowIso = '2026-12-15T07:30:00Z';
    const parsedBatch = parsePortableCandidatesContent(
      JSON.stringify({
        schemaVersion: PORTABLE_CANDIDATE_SCHEMA_VERSION,
        candidates: [candA, candB],
      }),
      'json'
    );

    await importPortableCandidatesServer(OWNER_IDENTITY, parsedBatch.candidates, {
      db,
      mode: 'apply',
      nowIso,
    });

    const adminBefore = await loadAdminOpportunityCatalogue(OWNER_IDENTITY, {
      db,
      referenceDate: nowIso,
    });
    const report = buildBulkReviewReport({
      pendingOpportunities: adminBefore.opportunities.filter((o) => o.status === 'pending_review'),
      pendingStagingItems: [],
      publishedOpportunities: [],
      referenceNowIso: nowIso,
    });
    expect(report.totalPendingCandidates).toBe(2);
    expect(report.approvalManifestTemplate.entries.every((e) => e.approved === false)).toBe(true);

    // 1. Refuse publish without --approve-publish
    await expect(
      publishApprovedCandidatesServer(
        OWNER_IDENTITY,
        {
          mode: 'apply',
          approvePublish: false,
          candidateIds: ['opp-bulk-a'],
        },
        { db, nowIso }
      )
    ).rejects.toThrow(/--approve-publish/i);

    // 2. Refuse unreviewed blanket publish (no explicit IDs or manifest)
    await expect(
      publishApprovedCandidatesServer(
        OWNER_IDENTITY,
        {
          mode: 'apply',
          approvePublish: true,
        },
        { db, nowIso }
      )
    ).rejects.toThrow(/refusing unreviewed bulk publication/i);

    // 3. Approve ONLY opp-bulk-a via reviewed manifest
    const reviewedManifest: BulkPublishApprovalManifestV1 = {
      ...report.approvalManifestTemplate,
      entries: report.approvalManifestTemplate.entries.map((entry) => ({
        ...entry,
        approved: entry.candidateId === 'opp-bulk-a',
        verificationNotes:
          entry.candidateId === 'opp-bulk-a' ? 'Verified official link' : 'Hold for later',
      })),
    };

    const pubRes = await publishApprovedCandidatesServer(
      OWNER_IDENTITY,
      {
        mode: 'apply',
        approvePublish: true,
        manifest: reviewedManifest,
        reason: 'Owner reviewed batch A',
      },
      { db, nowIso }
    );

    expect(pubRes.outcomes[0]?.outcome).toBe('published');
    expect(pubRes.publishedCount).toBe(1);
    expect(
      pubRes.outcomes
        .filter((o) => o.outcome === 'published')
        .map((o) => o.publishedOpportunityId)
    ).toEqual(['opp-bulk-a']);

    // Verify opp-bulk-a is live in publicOpportunities while opp-bulk-b remains pending_review
    const publicCatalog = await loadPublishedOpportunityCatalogue({
      db,
      strictVerifiedOnly: true,
      referenceDate: nowIso,
    });
    expect(publicCatalog.map((o) => o.id)).toEqual(['opp-bulk-a']);
    expect(store.get('opportunities')?.get('opp-bulk-b')?.status).toBe('pending_review');
    expect((store.get('adminAuditLogs')?.size ?? 0) >= 1).toBe(true);

    const adminCatalog = await loadAdminOpportunityCatalogue(OWNER_IDENTITY, {
      db,
      referenceDate: nowIso,
    });
    expect(adminCatalog.opportunities.length).toBe(2);
  });
});

describe('C02.03A — 6. Unified Production Activation CLI safety guards', () => {
  test('CLI argument parser defaults to dry-run and parses explicit flags', () => {
    const parsed = parseCatalogueCliArgs([
      'publish-approved',
      '--email=sharshitsingh007@gmail.com',
      '--manifest=tmp-approved.json',
      '--ids=opp-1,opp-2',
      '--max-records=20',
    ]);
    expect(parsed.operation).toBe('publish-approved');
    expect(parsed.email).toBe('sharshitsingh007@gmail.com');
    expect(parsed.apply).toBe(false);
    expect(parsed.approvePublish).toBe(false);
    expect(parsed.ids).toEqual(['opp-1', 'opp-2']);
    expect(parsed.maxRecords).toBe(20);
  });

  test('rejects wrong Firebase project or Firestore database target', () => {
    expect(
      validateProductionTargetEnvironment({
        projectId: EXPECTED_PRODUCTION_PROJECT_ID,
        databaseId: EXPECTED_PRODUCTION_DATABASE_ID,
      }).valid
    ).toBe(true);

    const wrongProj = validateProductionTargetEnvironment({
      projectId: 'wrong-project',
      databaseId: EXPECTED_PRODUCTION_DATABASE_ID,
    });
    expect(wrongProj.valid).toBe(false);

    const wrongDb = validateProductionTargetEnvironment({
      projectId: EXPECTED_PRODUCTION_PROJECT_ID,
      databaseId: '(default)',
    });
    expect(wrongDb.valid).toBe(false);
  });

  test('verifies active super_admin role and verified email before execution', async () => {
    const mockAuth = {
      async getUserByEmail(email: string) {
        if (email === 'unverified@example.com') {
          return { uid: 'u-unv', email, emailVerified: false, disabled: false };
        }
        if (email === 'reviewer@example.com') {
          return { uid: 'u-rev', email, emailVerified: true, disabled: false };
        }
        return {
          uid: 'owner-uid-001',
          email: 'sharshitsingh007@gmail.com',
          emailVerified: true,
          disabled: false,
          displayName: 'Harshit Singh',
        };
      },
      async getUser(uid: string) {
        return this.getUserByEmail(uid === 'owner-uid-001' ? 'sharshitsingh007@gmail.com' : '');
      },
    };
    const mockRoleRepo = {
      async getRoleByUid(uid: string) {
        if (uid === 'owner-uid-001') {
          return {
            uid,
            email: 'sharshitsingh007@gmail.com',
            role: 'super_admin',
            status: 'active' as const,
          };
        }
        if (uid === 'u-rev') {
          return {
            uid,
            email: 'reviewer@example.com',
            role: 'moderator',
            status: 'active' as const,
          };
        }
        return null;
      },
    };

    const verified = await verifyOwnerSuperAdminIdentity({
      email: 'sharshitsingh007@gmail.com',
      uid: null,
      auth: mockAuth,
      roleRepo: mockRoleRepo,
    });
    expect(verified.adminRole).toBe('super_admin');
    expect(verified.uid).toBe('owner-uid-001');

    await expect(
      verifyOwnerSuperAdminIdentity({
        email: 'unverified@example.com',
        uid: null,
        auth: mockAuth,
        roleRepo: mockRoleRepo,
      })
    ).rejects.toThrow(/verified/i);

    await expect(
      verifyOwnerSuperAdminIdentity({
        email: 'reviewer@example.com',
        uid: null,
        auth: mockAuth,
        roleRepo: mockRoleRepo,
      })
    ).rejects.toThrow(/super_admin/i);
  });
});

describe('C02.03A — 7. Prepared live-verified Indian opportunity dataset integrity', () => {
  test('data/verified-opportunity-candidates-c02-03a.json parses, validates, and stages cleanly into pending_review with zero errors', async () => {
    const datasetPath = path.resolve(
      process.cwd(),
      'data/verified-opportunity-candidates-c02-03a.json'
    );
    const raw = fs.readFileSync(datasetPath, 'utf8');
    const parsed = parsePortableCandidatesContent(raw, 'json');

    expect(parsed.parseErrors).toEqual([]);
    expect(parsed.candidates.length).toBe(29);

    const nowIso = '2026-12-15T07:30:00Z';
    const evaluation = validateAndEvaluatePortableCandidates(parsed.candidates, [], nowIso);

    expect(evaluation.invalidRejectedCount).toBe(0);
    expect(evaluation.expiredRejectedCount).toBe(0);
    expect(evaluation.duplicateCount).toBe(0);
    expect(evaluation.validNewCount).toBe(parsed.candidates.length);

    for (const entry of parsed.candidates) {
      if (entry.candidate.experienceRequirementStatus === 'unknown') {
        expect(entry.candidate.maxExperienceMonths).toBeNull();
      }
      expect(entry.candidate.officialUrl.startsWith('https://')).toBe(true);
    }

    // End-to-end staging check against mock Firestore: all 29 stage into pending_review with 0 persistence errors and 0 auto-publishes
    const { db, store } = createMockFirestore();
    const staged = await importPortableCandidatesServer(OWNER_IDENTITY, parsed.candidates, {
      db,
      mode: 'apply',
      nowIso,
    });
    expect(staged.persistenceErrors).toEqual([]);
    expect(staged.persistedPendingReviewIds.length).toBe(29);
    expect(staged.autoPublishedCount).toBe(0);
    expect(store.get('publicOpportunities')?.size ?? 0).toBe(0);
  });
});


describe('C02 staging inventory raw-revision classification', () => {
  const staged = {
    ingestionIdentityId: 'ing-test',
    sourceId: 'src-test',
    externalRecordId: 'ats:board:1',
    contentHashSha256: 'a'.repeat(64),
  };

  test('only the exact same raw identity and content hash match', () => {
    expect(classifyStagingRawRevision(staged, { ...staged })).toBe('matches_current_raw');
    expect(classifyStagingRawRevision(staged, {
      ...staged, contentHashSha256: 'b'.repeat(64),
    })).toBe('stale_raw_revision');
    expect(classifyStagingRawRevision(staged, {
      ...staged, sourceId: 'another-source',
    })).toBe('identity_conflict');
    expect(classifyStagingRawRevision(staged, {
      ...staged, externalRecordId: 'ats:board:2',
    })).toBe('identity_conflict');
    expect(classifyStagingRawRevision(staged, {
      ...staged, ingestionIdentityId: 'ing-other',
    })).toBe('identity_conflict');
  });

  test('missing capture or hash never looks current', () => {
    expect(classifyStagingRawRevision(staged, null)).toBe('raw_missing');
    expect(classifyStagingRawRevision(staged, {
      ...staged, contentHashSha256: '',
    })).toBe('hash_missing');
  });
});
