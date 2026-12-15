import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { FieldPath, type Firestore } from 'firebase-admin/firestore';
import {
  detectContradictoryDeadlineFields,
  getDeadlineMetrics,
  isOpportunityDeadlineExpired,
  type OpportunityRecord,
} from '@/lib/opportunities-data';
import {
  assessOpportunityUrlSpecificity,
  buildBulkReviewReport,
  computeOpportunityEvidenceFingerprint,
  detectScholarshipDeadlineAndCycleAnomalies,
  evaluateCandidateForBulkReview,
  importPortableCandidatesServer,
  parsePortableCandidatesContent,
  publishApprovedCandidatesServer,
  reconcilePendingCandidatesFromDatasetServer,
  validateAndEvaluatePortableCandidates,
} from '@/lib/catalogue/bulk-import-and-review';
import {
  detectSoftClosedOrSoft404Text,
  parseNspAllScholarshipsHtml,
  revalidateCatalogueEvidenceServer,
  revalidateSingleOpportunityEvidence,
  type RevalidationFetcherFn,
} from '@/lib/catalogue/evidence-revalidation';
import { parseCatalogueCliArgs } from '@/scripts/catalogue-operations';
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
        entries.sort(([idA, a], [idB, b]) => {
          const isDocId =
            spec.orderByField instanceof FieldPath ||
            String(spec.orderByField) === '__name__';
          const va = isDocId ? idA : String(a[String(spec.orderByField)] ?? '');
          const vb = isDocId ? idB : String(b[String(spec.orderByField)] ?? '');
          return spec.orderByDir === 'desc' ? vb.localeCompare(va) : va.localeCompare(vb);
        });
      }
      if (spec.startAfterCursor) {
        const idx = entries.findIndex(([id]) => id === spec.startAfterCursor);
        if (idx >= 0) entries = entries.slice(idx + 1);
      }
      if (spec.limitVal !== null) {
        entries = entries.slice(0, spec.limitVal);
      }
      const docs = entries.map(([id, data]) => ({
        id,
        exists: true,
        data: () => structuredClone(data),
      }));
      return { docs, size: docs.length, empty: docs.length === 0 };
    },
  });

  let autoCounter = 0;

  const db = {
    collection(colName: string) {
      return {
        doc(docId?: string) {
          const id = docId || `auto-${++autoCounter}`;
          return makeDocRef(colName, id);
        },
        async add(data: Record<string, unknown>) {
          const id = `auto-${++autoCounter}`;
          const ref = makeDocRef(colName, id);
          await ref.set(data);
          return ref;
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
    async runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      const tx = {
        async get(ref: ReturnType<typeof makeDocRef>) {
          return ref.get();
        },
        create(ref: ReturnType<typeof makeDocRef>, data: Record<string, unknown>) {
          void ref.set(data);
          return tx;
        },
        set(
          ref: ReturnType<typeof makeDocRef>,
          data: Record<string, unknown>,
          opts?: { merge?: boolean }
        ) {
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
        set(ref: { set: (d: Record<string, unknown>, o?: { merge?: boolean }) => Promise<void> }, data: Record<string, unknown>, opts?: { merge?: boolean }) {
          ops.push(() => ref.set(data, opts));
        },
        update(ref: { update: (d: Record<string, unknown>) => Promise<void> }, data: Record<string, unknown>) {
          ops.push(() => ref.update(data));
        },
        delete(ref: { delete: () => Promise<void> }) {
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

const SUPER_ADMIN: VerifiedServerIdentity = {
  uid: 'owner-uid-001',
  email: 'sharshitsingh007@gmail.com',
  emailVerified: true,
  displayName: 'EligibleIQ Owner',
  issuedAtSec: 1797320000,
  expiresAtSec: 1797323600,
  adminRole: 'super_admin',
  adminRecordId: 'owner-uid-001',
  roleStorageAvailable: true,
};

const NOW_ISO = '2026-12-15T09:00:00Z';

function makeBaseOpportunity(overrides: Partial<OpportunityRecord> = {}): OpportunityRecord {
  return {
    id: 'opp-test-base',
    title: 'Software Engineer, New Grad',
    organization: 'Stripe',
    category: 'Jobs',
    classification: 'New Grad Software Engineering Role',
    summary: 'Full-time new grad engineering role in Bengaluru.',
    location: 'Bengaluru, Karnataka',
    workMode: 'Hybrid',
    compensation: 'Not disclosed in official listing',
    compensationType: 'Salary',
    deadline: 'Unspecified',
    deadlineType: 'Deadline unspecified',
    availabilityStatus: 'open_deadline_unspecified',
    officialUrl: 'https://stripe.com/jobs/search?gh_jid=8130876',
    applicationUrl: 'https://stripe.com/jobs/search?gh_jid=8130876',
    sourceType: 'Official source',
    sourceName: 'Stripe Official Greenhouse Job Board (Job 8130876)',
    eligibleStages: ['Final Year', 'Recent Graduate'],
    eligibleDegrees: ['B.Tech / B.E.'],
    eligibleBatches: [2027],
    maxExperienceMonths: 18,
    minExperienceMonths: 0,
    experienceRequirementStatus: 'zero_experience_explicit',
    requiredSkills: ['TypeScript'],
    status: 'pending_review',
    lifecycleState: 'pending_review',
    verificationStatus: 'needs_review',
    verificationMethod:
      'Live HTTPS fetch of official Greenhouse Job Detail API (boards-api.greenhouse.io/v1/boards/stripe/jobs/8130876)',
    supportingEvidence:
      'Re-verified live HTTP 200 via https://boards-api.greenhouse.io/v1/boards/stripe/jobs/8130876 on 2026-12-15T08:40Z.',
    ...overrides,
  };
}

describe('C02.03A.01 — Verification Engine Accuracy, False-Positive Fixes & Automated Revalidation', () => {
  test('1. Blocks historically estimated deadlines & recurring program prep guides (opp-gsoc-2027-prep)', () => {
    const gsocPrep = makeBaseOpportunity({
      id: 'opp-gsoc-2027-prep',
      title: 'Google Summer of Code 2027 Preparation Guide',
      organization: 'Google',
      category: 'Open Source',
      classification: 'Recurring Program Prep Guide',
      deadline: '2026-12-18',
      deadlineType: 'Historically estimated',
      availabilityStatus: undefined,
      officialUrl: 'https://summerofcode.withgoogle.com/',
      applicationUrl: 'https://summerofcode.withgoogle.com/',
      sourceName: 'Google Summer of Code',
      supportingEvidence: 'Estimated timeline based on prior GSoC cycles.',
    });

    const report = buildBulkReviewReport({
      pendingOpportunities: [gsocPrep],
      publishedOpportunities: [],
      referenceNowIso: NOW_ISO,
    });

    expect(report.readyForApprovalCount).toBe(0);
    expect(report.items[0].reviewStatus).toBe('upcoming_not_yet_open');
    expect(report.items[0].reviewGroup).toBe('closed_or_invalid_candidates');
    expect(report.items[0].verificationWarnings.some((w) => /historically estimated/i.test(w))).toBe(true);
    expect(report.items[0].verificationWarnings.some((w) => /generic/i.test(w))).toBe(true);
    expect(report.items[0].verificationWarnings.some((w) => /preparation guide/i.test(w))).toBe(true);
  });

  test('2. Detects past calendar deadline + Rolling applications contradiction (opp-iitb-fossee-2026) and never bypasses expiry', () => {
    const fossee = makeBaseOpportunity({
      id: 'opp-iitb-fossee-2026',
      title: 'IIT Bombay FOSSEE Summer Fellowship 2026',
      organization: 'IIT Bombay FOSSEE',
      category: 'Fellowships',
      classification: 'Academic Research Fellowship',
      deadline: '2026-11-28',
      deadlineType: 'Rolling applications',
      availabilityStatus: undefined,
      officialUrl: 'https://fossee.in/fellowship/2026',
      sourceName: 'IIT Bombay FOSSEE',
      supportingEvidence: 'Historical FOSSEE 2026 notice.',
    });

    const contradiction = detectContradictoryDeadlineFields(fossee, NOW_ISO);
    expect(contradiction.isContradictory).toBe(true);
    expect(contradiction.hasPastCalendarDate).toBe(true);

    // Must NEVER silently pass expiry checks just because deadlineType says Rolling applications
    expect(isOpportunityDeadlineExpired(fossee, NOW_ISO)).toBe(true);
    expect(getDeadlineMetrics(fossee.deadline, NOW_ISO).isExpired).toBe(true);

    const report = buildBulkReviewReport({
      pendingOpportunities: [fossee],
      publishedOpportunities: [],
      referenceNowIso: NOW_ISO,
    });

    expect(report.readyForApprovalCount).toBe(0);
    expect(report.rejectExpiredCount).toBe(1);
    expect(report.items[0].reviewStatus).toBe('closed_or_expired');
    expect(report.items[0].isExpired).toBe(true);
  });

  test('3. Rejects generic program/career homepages (opp-jpmorgan-virtual-sim, generic /careers)', () => {
    const jpmSim = makeBaseOpportunity({
      id: 'opp-jpmorgan-virtual-sim',
      title: 'JPMorgan Chase Software Engineering Virtual Job Simulation',
      organization: 'JPMorgan Chase & Co.',
      category: 'Internships',
      classification: 'Virtual Experience Program',
      deadline: 'Unspecified',
      deadlineType: 'Deadline unspecified',
      availabilityStatus: 'open_deadline_unspecified',
      officialUrl: 'https://www.theforage.com/',
      sourceName: 'Forage',
    });

    expect(assessOpportunityUrlSpecificity('https://www.theforage.com/').isSpecific).toBe(false);
    expect(assessOpportunityUrlSpecificity('https://example.com/careers').isSpecific).toBe(false);
    expect(assessOpportunityUrlSpecificity('https://scholarships.gov.in/All-Scholarships').isSpecific).toBe(false);
    expect(assessOpportunityUrlSpecificity('https://stripe.com/jobs/search?gh_jid=8130876').isSpecific).toBe(true);

    const report = buildBulkReviewReport({
      pendingOpportunities: [jpmSim],
      publishedOpportunities: [],
      referenceNowIso: NOW_ISO,
    });

    expect(report.readyForApprovalCount).toBe(0);
    expect(report.items[0].reviewStatus).toBe('generic_source_url');
    expect(report.items[0].reviewGroup).toBe('manual_review_required');
  });

  test('4. Catches scholarship institute/defective/DNO verification deadline mistaken for student application deadline', () => {
    const mistakenDeadline = makeBaseOpportunity({
      id: 'opp-nsp-mistaken-verification-date',
      title: 'Central Sector Merit Scholarship 2026-27',
      organization: 'Ministry of Education',
      category: 'Scholarships',
      classification: 'Central Merit Scholarship',
      deadline: '2027-01-15',
      deadlineType: 'Officially announced',
      availabilityStatus: 'official_fixed_deadline',
      officialUrl: 'https://scholarships.gov.in/public/schemeGuidelines/CSSS_GUIDLINES_07022024_updated.pdf',
      importantDates:
        'Student Application Open till: 31-12-2026 | Defective Verification Open till: 15-01-2027 | Institute Verification Open till: 15-01-2027 | DNO/SNO/MNO Verification Open till: 31-01-2027',
    });

    const anomaly = detectScholarshipDeadlineAndCycleAnomalies({
      category: mistakenDeadline.category,
      title: mistakenDeadline.title,
      deadline: mistakenDeadline.deadline,
      importantDates: mistakenDeadline.importantDates,
    });
    expect(anomaly.verificationDeadlineMistaken).toBe(true);
    expect(anomaly.hasConflict).toBe(true);

    const evalRes = evaluateCandidateForBulkReview(
      {
        candidateId: mistakenDeadline.id,
        sourceKind: 'opportunity_pending_review',
        title: mistakenDeadline.title,
        organization: mistakenDeadline.organization,
        category: mistakenDeadline.category,
        classification: mistakenDeadline.classification,
        deadline: mistakenDeadline.deadline,
        deadlineType: mistakenDeadline.deadlineType,
        availabilityStatus: mistakenDeadline.availabilityStatus,
        importantDates: mistakenDeadline.importantDates,
        officialUrl: mistakenDeadline.officialUrl,
        sourceType: mistakenDeadline.sourceType,
        sourceName: mistakenDeadline.sourceName,
        eligibleStages: mistakenDeadline.eligibleStages,
        eligibleDegrees: mistakenDeadline.eligibleDegrees,
        eligibleBatches: mistakenDeadline.eligibleBatches,
        maxExperienceMonths: null,
        compensation: mistakenDeadline.compensation,
      },
      [],
      NOW_ISO
    );
    expect(evalRes.reviewStatus).toBe('conflicting_source_evidence');
  });

  test('5. Flags renewal-only scholarship windows & conflicting portal closure dates (2026-12-11 vs 2026-12-31)', () => {
    const renewalOnly = makeBaseOpportunity({
      id: 'opp-nsp-renewal-only-test',
      title: 'PM-USP Special Scholarship Scheme for Jammu, Kashmir and Ladakh 2026-27',
      organization: 'AICTE',
      category: 'Scholarships',
      classification: 'Regional Merit Scholarship',
      deadline: '2026-12-31',
      deadlineType: 'Officially announced',
      availabilityStatus: 'official_fixed_deadline',
      applicationCycleType: 'renewal_only',
      officialUrl: 'https://scholarships.gov.in/public/schemeGuidelines/AICTE/PM_USPY(SSSJKL)SchemeSpecifications.pdf',
    });

    const closedConflict = makeBaseOpportunity({
      id: 'opp-nsp-depwd-conflict-test',
      title: 'Scholarship for Top Class Education for Students with Disabilities 2026-27',
      organization: 'DEPwD',
      category: 'Scholarships',
      classification: 'Central Welfare Scholarship',
      deadline: '2026-12-31',
      deadlineType: 'Officially announced',
      availabilityStatus: 'unknown_availability',
      officialUrl: 'https://scholarships.gov.in/public/schemeGuidelines/DEPDGuidelines_1.pdf',
      sourceEvidenceConflict:
        'Live portal search reports Student Application Closed on : 11-12-2026 whereas All-Scholarships lists 31-12-2026.',
    });

    const report = buildBulkReviewReport({
      pendingOpportunities: [renewalOnly, closedConflict],
      publishedOpportunities: [],
      referenceNowIso: NOW_ISO,
    });

    expect(report.readyForApprovalCount).toBe(0);
    const renewalItem = report.items.find((i) => i.candidateId === renewalOnly.id)!;
    const conflictItem = report.items.find((i) => i.candidateId === closedConflict.id)!;
    expect(renewalItem.reviewStatus).toBe('unsupported_classification');
    expect(conflictItem.reviewStatus).toBe('conflicting_source_evidence');
  });

  test('6. Missing employer deadline is classified as Deadline unspecified (NOT Rolling applications) and flags undocumented rolling', () => {
    const undocumentedRollingEmployer = makeBaseOpportunity({
      id: 'opp-employer-undoc-rolling',
      deadline: 'Rolling',
      deadlineType: 'Rolling applications',
      availabilityStatus: undefined,
      supportingEvidence:
        'No fixed closing date published in official Greenhouse listing; open on rolling basis as of 2026-12-15.',
    });

    const properlyUnspecifiedEmployer = makeBaseOpportunity({
      id: 'opp-employer-unspecified',
      deadline: 'Unspecified',
      deadlineType: 'Deadline unspecified',
      availabilityStatus: 'open_deadline_unspecified',
      supportingEvidence:
        'Re-verified live HTTP 200 via https://boards-api.greenhouse.io/v1/boards/stripe/jobs/8130876. No closing date published.',
    });

    const report = buildBulkReviewReport({
      pendingOpportunities: [undocumentedRollingEmployer, properlyUnspecifiedEmployer],
      publishedOpportunities: [],
      referenceNowIso: NOW_ISO,
    });

    const bad = report.items.find((i) => i.candidateId === 'opp-employer-undoc-rolling')!;
    const good = report.items.find((i) => i.candidateId === 'opp-employer-unspecified')!;

    expect(bad.reviewStatus).toBe('needs_deadline_verification');
    expect(bad.reviewGroup).toBe('metadata_correction_required');
    expect(bad.proposedCorrections).toMatchObject({
      deadline: 'Unspecified',
      deadlineType: 'Deadline unspecified',
      availabilityStatus: 'open_deadline_unspecified',
    });

    expect(good.reviewStatus).toBe('ready_for_approval');
    expect(good.reviewGroup).toBe('evidence_backed_candidates');
    expect(good.deadlineType).toBe('Deadline unspecified');
    expect(good.availabilityStatus).toBe('open_deadline_unspecified');
  });

  test('7. Automated revalidation detects closed/deleted ATS postings (Greenhouse 404 & Lever JSON Not found)', async () => {
    const ghOpp = makeBaseOpportunity({
      id: 'opp-gh-deleted',
      officialUrl: 'https://stripe.com/jobs/search?gh_jid=9999999',
      supportingEvidence:
        'Fetched via https://boards-api.greenhouse.io/v1/boards/stripe/jobs/9999999',
    });

    const leverOpp = makeBaseOpportunity({
      id: 'opp-lever-deleted',
      organization: 'Hevo Data',
      officialUrl: 'https://jobs.lever.co/hevodata/11111111-2222-3333-4444-555555555555',
      applicationUrl: 'https://jobs.lever.co/hevodata/11111111-2222-3333-4444-555555555555/apply',
    });

    const mockFetcher: RevalidationFetcherFn = async (url) => {
      if (url.includes('boards-api.greenhouse.io')) {
        return {
          ok: false,
          statusCode: 404,
          initialUrl: url,
          finalUrl: url,
          headers: { 'content-type': 'application/json' },
          bodyText: JSON.stringify({ status: 404, error: 'No job found' }),
        };
      }
      return {
        ok: true,
        statusCode: 200,
        initialUrl: url,
        finalUrl: url,
        headers: { 'content-type': 'application/json' },
        bodyText: JSON.stringify({ error: 'Not found' }),
      };
    };

    const ghRes = await revalidateSingleOpportunityEvidence(ghOpp, {
      fetcher: mockFetcher,
      nowIso: NOW_ISO,
    });
    expect(ghRes.revalidationStatus).toBe('closed_or_deleted');
    expect(ghRes.atsPostingAlive).toBe(false);
    expect(ghRes.recommendedReviewStatus).toBe('closed_or_expired');

    const leverRes = await revalidateSingleOpportunityEvidence(leverOpp, {
      fetcher: mockFetcher,
      nowIso: NOW_ISO,
    });
    expect(leverRes.revalidationStatus).toBe('closed_or_deleted');
    expect(leverRes.atsPostingAlive).toBe(false);
    expect(leverRes.recommendedReviewStatus).toBe('closed_or_expired');
  });

  test('8. Automated revalidation detects HTTP 200 soft-closed pages, redirects to generic /careers, NSP closed schemes, and respects robots.txt', async () => {
    expect(
      detectSoftClosedOrSoft404Text('Thank you for your interest. This position has been filled.').detected
    ).toBe(true);

    const softClosedOpp = makeBaseOpportunity({
      id: 'opp-soft-closed',
      title: 'Winter Research Fellowship 2026',
      organization: 'Acme Institute',
      officialUrl: 'https://acme-research.edu.in/fellowships/winter-2026',
      applicationUrl: 'https://acme-research.edu.in/fellowships/winter-2026',
      supportingEvidence: 'Official fellowship page.',
      verificationMethod: 'Direct fetch',
    });

    const redirectedOpp = makeBaseOpportunity({
      id: 'opp-redirect-generic',
      title: 'Backend Engineer Intern',
      organization: 'Example Tech',
      officialUrl: 'https://example-tech.in/jobs/backend-intern-2026',
      applicationUrl: 'https://example-tech.in/jobs/backend-intern-2026',
      supportingEvidence: 'Official job page.',
      verificationMethod: 'Direct fetch',
    });

    const robotsBlockedOpp = makeBaseOpportunity({
      id: 'opp-robots-blocked',
      title: 'Private Portal Listing',
      organization: 'Restricted Org',
      officialUrl: 'https://restricted.example.org/private-jobs/role-99',
      applicationUrl: 'https://restricted.example.org/private-jobs/role-99',
      supportingEvidence: 'Official page.',
      verificationMethod: 'Direct fetch',
    });

    const nspClosedHtml = `
      <div>
        <h3>Scholarship For Top Class Education For SC Students</h3>
        <p>Scheme Open from : 01-06-2026</p>
        <p>Student Application Closed on : 11-12-2026</p>
        <p>Defective Verification Open till : 15-01-2027</p>
        <a href="/public/schemeGuidelines/Top_Class_Education_Scheme_2018.pdf">Specifications</a>
      </div>
    `;
    const parsedNsp = parseNspAllScholarshipsHtml(nspClosedHtml);
    expect(parsedNsp.length).toBe(1);
    expect(parsedNsp[0].studentClosedOnIso).toBe('2026-12-11');
    expect(parsedNsp[0].instituteVerificationTillIso).toBe('2027-01-15');

    const mockFetcher: RevalidationFetcherFn = async (url) => {
      if (url.endsWith('/robots.txt')) {
        if (url.includes('restricted.example.org')) {
          return {
            ok: true,
            statusCode: 200,
            initialUrl: url,
            finalUrl: url,
            headers: { 'content-type': 'text/plain' },
            bodyText: 'User-agent: *\nDisallow: /private-jobs/',
          };
        }
        return {
          ok: false,
          statusCode: 404,
          initialUrl: url,
          finalUrl: url,
          headers: {},
          bodyText: '',
        };
      }
      if (url.includes('acme-research.edu.in')) {
        return {
          ok: true,
          statusCode: 200,
          initialUrl: url,
          finalUrl: url,
          headers: { 'content-type': 'text/html' },
          bodyText: '<html><body><h1>Winter Research Fellowship</h1><p>We are no longer accepting applications for this cycle.</p></body></html>',
        };
      }
      if (url.includes('example-tech.in')) {
        return {
          ok: true,
          statusCode: 200,
          initialUrl: url,
          finalUrl: 'https://example-tech.in/careers',
          headers: { 'content-type': 'text/html' },
          bodyText: '<html><body><h1>Example Tech Careers</h1></body></html>',
        };
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    const softRes = await revalidateSingleOpportunityEvidence(softClosedOpp, {
      fetcher: mockFetcher,
      nowIso: NOW_ISO,
    });
    expect(softRes.revalidationStatus).toBe('soft_closed_http_200');
    expect(softRes.softClosedDetected).toBe(true);

    const redirRes = await revalidateSingleOpportunityEvidence(redirectedOpp, {
      fetcher: mockFetcher,
      nowIso: NOW_ISO,
    });
    expect(redirRes.revalidationStatus).toBe('redirected_to_generic_page');
    expect(redirRes.redirectedToGeneric).toBe(true);

    const robotsRes = await revalidateSingleOpportunityEvidence(robotsBlockedOpp, {
      fetcher: mockFetcher,
      nowIso: NOW_ISO,
    });
    expect(robotsRes.revalidationStatus).toBe('skipped_policy');
  });

  test('9. Rejects expired approval manifests, rejects fingerprint drift (material change), and emits ZERO premature human-approval text', async () => {
    const opp = makeBaseOpportunity({
      id: 'opp-manifest-guard-test',
    });
    const { db } = createMockFirestore();
    const { upsertAdminOpportunityServer } = await import('@/lib/catalogue/server');
    const staged = await upsertAdminOpportunityServer(
      SUPER_ADMIN,
      {
        ...opp,
        id: opp.id,
        targetStatus: 'pending_review',
        verificationStatus: 'needs_review',
      },
      { db, nowIso: NOW_ISO }
    );

    const reviewReport = buildBulkReviewReport({
      pendingOpportunities: [staged.opportunity],
      publishedOpportunities: [],
      referenceNowIso: NOW_ISO,
    });

    // Manifest template MUST NOT contain premature "Owner reviewed and approved" text!
    const entry = reviewReport.approvalManifestTemplate.entries[0];
    expect(entry.approved).toBe(false);
    expect(entry.verificationNotes).toBe('');
    expect(/owner\s+reviewed\s+and\s+approved/i.test(JSON.stringify(entry))).toBe(false);
    expect(entry.evidenceFingerprint).toBe(computeOpportunityEvidenceFingerprint(staged.opportunity));
    expect(reviewReport.approvalManifestTemplate.manifestExpiresAt > NOW_ISO).toBe(true);

    // 9A. Expired manifest must be rejected
    const expiredManifest = {
      ...reviewReport.approvalManifestTemplate,
      manifestExpiresAt: '2026-12-14T00:00:00Z',
      entries: [
        {
          ...entry,
          approved: true,
          verificationNotes: 'Owner verified live on 2026-12-15.',
        },
      ],
    };
    await expect(
      publishApprovedCandidatesServer(
        SUPER_ADMIN,
        {
          mode: 'dry_run',
          approvePublish: true,
          manifest: expiredManifest,
        },
        { db, nowIso: NOW_ISO }
      )
    ).rejects.toThrow(/expired/i);

    // 9B. Tampered / drifted underlying record after review must be blocked via evidenceFingerprint mismatch
    const driftedManifest = {
      ...reviewReport.approvalManifestTemplate,
      entries: [
        {
          ...entry,
          approved: true,
          evidenceFingerprint: '0000000000000000000000000000000000000000000000000000000000000000',
          verificationNotes: 'Owner verified live on 2026-12-15.',
        },
      ],
    };
    const driftRes = await publishApprovedCandidatesServer(
      SUPER_ADMIN,
      {
        mode: 'dry_run',
        approvePublish: true,
        manifest: driftedManifest,
      },
      { db, nowIso: NOW_ISO }
    );
    expect(driftRes.publishedCount).toBe(0);
    expect(driftRes.blockedCount).toBe(1);
    expect(driftRes.outcomes[0].outcome).toBe('blocked_material_change');
  });

  test('10. Repaired 29-candidate dataset passes strict validation, non-destructive correct-pending updates staged records, and CLI parses new flags', async () => {
    const datasetPath = path.resolve(
      process.cwd(),
      'data/verified-opportunity-candidates-c02-03a.json'
    );
    const raw = fs.readFileSync(datasetPath, 'utf8');
    const parsed = parsePortableCandidatesContent(raw, 'json');
    expect(parsed.parseErrors).toEqual([]);
    expect(parsed.candidates.length).toBe(29);

    // Zero candidates in the repaired dataset may use undocumented 'Rolling applications'
    for (const item of parsed.candidates) {
      expect(item.candidate.deadlineType).not.toBe('Rolling applications');
    }

    const validation = validateAndEvaluatePortableCandidates(parsed.candidates, [], NOW_ISO);
    expect(validation.invalidRejectedCount).toBe(0);
    expect(validation.expiredRejectedCount).toBe(0);
    expect(validation.validNewCount).toBe(29);

    // Stage all 29 into mock Firestore and run bulk review alongside the 3 known problematic legacy pending records
    const { db, store } = createMockFirestore({
      opportunities: {
        'opp-gsoc-2027-prep': makeBaseOpportunity({
          id: 'opp-gsoc-2027-prep',
          title: 'Google Summer of Code 2027 Preparation Guide',
          organization: 'Google',
          category: 'Open Source',
          classification: 'Program Prep Guide',
          deadline: '2026-12-18',
          deadlineType: 'Historically estimated',
          availabilityStatus: undefined,
          officialUrl: 'https://summerofcode.withgoogle.com/',
        }) as unknown as Record<string, unknown>,
        'opp-iitb-fossee-2026': makeBaseOpportunity({
          id: 'opp-iitb-fossee-2026',
          title: 'IIT Bombay FOSSEE Summer Fellowship 2026',
          organization: 'IIT Bombay',
          category: 'Fellowships',
          deadline: '2026-11-28',
          deadlineType: 'Rolling applications',
          availabilityStatus: undefined,
          officialUrl: 'https://fossee.in/fellowship/2026',
        }) as unknown as Record<string, unknown>,
        'opp-jpmorgan-virtual-sim': makeBaseOpportunity({
          id: 'opp-jpmorgan-virtual-sim',
          title: 'JPMorgan Software Engineering Job Simulation',
          organization: 'JPMorgan Chase',
          category: 'Internships',
          deadline: 'Unspecified',
          deadlineType: 'Deadline unspecified',
          availabilityStatus: 'open_deadline_unspecified',
          officialUrl: 'https://www.theforage.com/',
        }) as unknown as Record<string, unknown>,
      },
    });

    const importRes = await importPortableCandidatesServer(SUPER_ADMIN, parsed.candidates, {
      db,
      mode: 'apply',
      nowIso: NOW_ISO,
    });
    expect(importRes.autoPublishedCount).toBe(0);
    expect(importRes.persistedPendingReviewIds.length).toBe(29);

    // Simulate an already-staged outdated record (old Rolling deadline) and verify non-destructive correct-pending
    const stripeDoc = store.get('opportunities')!.get('opp-stripe-swe-new-grad-blr-2027')!;
    stripeDoc.deadline = 'Rolling';
    stripeDoc.deadlineType = 'Rolling applications';
    stripeDoc.availabilityStatus = undefined;

    const corrDry = await reconcilePendingCandidatesFromDatasetServer(
      SUPER_ADMIN,
      parsed.candidates,
      { db, mode: 'dry_run', nowIso: NOW_ISO, onlyIds: ['opp-stripe-swe-new-grad-blr-2027'] }
    );
    expect(corrDry.wouldUpdateOrUpdatedCount).toBe(1);
    expect(corrDry.autoPublishedCount).toBe(0);
    expect(store.get('opportunities')!.get('opp-stripe-swe-new-grad-blr-2027')!.deadlineType).toBe(
      'Rolling applications'
    );

    const corrApply = await reconcilePendingCandidatesFromDatasetServer(
      SUPER_ADMIN,
      parsed.candidates,
      { db, mode: 'apply', nowIso: NOW_ISO, onlyIds: ['opp-stripe-swe-new-grad-blr-2027'] }
    );
    expect(corrApply.wouldUpdateOrUpdatedCount).toBe(1);
    expect(corrApply.autoPublishedCount).toBe(0);
    const fixedStripe = store.get('opportunities')!.get('opp-stripe-swe-new-grad-blr-2027')!;
    expect(fixedStripe.deadlineType).toBe('Deadline unspecified');
    expect(fixedStripe.availabilityStatus).toBe('open_deadline_unspecified');
    expect(fixedStripe.status).toBe('pending_review');

    // Run full 32-candidate review report and verify exact classification breakdown
    const allPending = Array.from(store.get('opportunities')!.values()) as unknown as OpportunityRecord[];
    expect(allPending.length).toBe(32);

    const fullReport = buildBulkReviewReport({
      pendingOpportunities: allPending,
      publishedOpportunities: [],
      referenceNowIso: NOW_ISO,
    });

    // 26 evidence-backed ready_for_approval (13 ATS + 13 live NSP)
    // 3 NSP held (DEPwD conflict, PM-USP SSS-JKL renewal conflict, MNRE NREF null PDF)
    // 3 legacy pending blocked (GSoC prep -> upcoming, FOSSEE -> expired, JPMorgan -> generic URL)
    expect(fullReport.readyForApprovalCount).toBe(26);
    expect(fullReport.countsByGroup.evidence_backed_candidates).toBe(26);

    const statusById = new Map(fullReport.items.map((i) => [i.candidateId, i.reviewStatus]));
    expect(statusById.get('opp-gsoc-2027-prep')).toBe('upcoming_not_yet_open');
    expect(statusById.get('opp-iitb-fossee-2026')).toBe('closed_or_expired');
    expect(statusById.get('opp-jpmorgan-virtual-sim')).toBe('generic_source_url');
    expect(statusById.get('opp-nsp-depwd-top-class-disabilities-2026-27')).toBe('conflicting_source_evidence');
    expect(statusById.get('opp-nsp-pm-usp-sss-jkl-2026-27')).toBe('conflicting_source_evidence');
    expect(statusById.get('opp-nsp-mnre-nref-fellowship-2026-27')).toBe('generic_source_url');

    // Verify batch revalidation server respects dry-run default
    const batchReval = await revalidateCatalogueEvidenceServer(SUPER_ADMIN, {
      db,
      scope: 'pending',
      mode: 'dry_run',
      ids: ['opp-stripe-swe-new-grad-blr-2027'],
      nowIso: NOW_ISO,
      fetcher: async (url) => ({
        ok: true,
        statusCode: 200,
        initialUrl: url,
        finalUrl: url,
        headers: { 'content-type': 'application/json' },
        bodyText: JSON.stringify({
          id: 8130876,
          title: 'Software Engineer, New Grad',
          content: '<p>Full-time New Grad role in Bangalore.</p>',
        }),
      }),
    });
    expect(batchReval.mode).toBe('dry_run');
    expect(batchReval.appliedUpdatesCount).toBe(0);
    expect(batchReval.autoPublishedCount).toBe(0);
    expect(batchReval.items[0].revalidationStatus).toBe('open_deadline_unspecified');

    // Verify CLI parses new operations and --scope
    const cliReval = parseCatalogueCliArgs([
      'revalidate-evidence',
      '--email=sharshitsingh007@gmail.com',
      '--scope=all',
      '--max-records=30',
    ]);
    expect(cliReval.operation).toBe('revalidate-evidence');
    expect(cliReval.scope).toBe('all');
    expect(cliReval.maxRecords).toBe(30);

    const cliCorrect = parseCatalogueCliArgs([
      'correct-pending',
      '--email=sharshitsingh007@gmail.com',
      '--file=data/verified-opportunity-candidates-c02-03a.json',
      '--apply',
    ]);
    expect(cliCorrect.operation).toBe('correct-pending');
    expect(cliCorrect.apply).toBe(true);
  });
});
