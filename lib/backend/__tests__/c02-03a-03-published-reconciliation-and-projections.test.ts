import { describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import type { Firestore } from 'firebase-admin/firestore';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import type { OpportunityRecord } from '@/lib/opportunities-data';
import {
  assessPublicAvailabilityEligibility,
  isActionablePublicRecord,
  publicCatalogueRecord,
} from '@/lib/catalogue/records';
import {
  auditCataloguePublicationsServer,
  auditPublicProjectionsServer,
  loadPublishedOpportunityCatalogue,
  moderateOpportunityServer,
  reconcilePublicProjectionsServer,
} from '@/lib/catalogue/server';
import {
  buildBulkReviewReport,
  parsePortableCandidatesContent,
  reconcilePublishedCatalogueFromDatasetServer,
} from '@/lib/catalogue/bulk-import-and-review';
import {
  revalidateCatalogueEvidenceServer,
  type RevalidationFetcherFn,
} from '@/lib/catalogue/evidence-revalidation';
import {
  SUPPORTED_CLI_OPERATIONS,
  parseCatalogueCliArgs,
} from '@/scripts/catalogue-operations';

const NOW_ISO = '2026-12-15T10:30:00.000Z';

function makeSuperAdmin(): VerifiedServerIdentity {
  return {
    uid: 'owner-uid-001',
    email: 'sharshitsingh007@gmail.com',
    emailVerified: true,
    displayName: 'EligibleIQ Owner',
    issuedAtSec: Math.floor(Date.parse(NOW_ISO) / 1000),
    expiresAtSec: Math.floor(Date.parse(NOW_ISO) / 1000) + 3600,
    adminRole: 'super_admin',
    adminRecordId: 'owner-uid-001',
    roleStorageAvailable: true,
  };
}

function createInMemoryFirestore(initialDocs: Record<string, Record<string, Record<string, unknown>>> = {}) {
  const collections = new Map<string, Map<string, Record<string, unknown>>>();
  let writeCount = 0;

  for (const [colName, docsObj] of Object.entries(initialDocs)) {
    const colMap = new Map<string, Record<string, unknown>>();
    for (const [id, data] of Object.entries(docsObj)) {
      colMap.set(id, structuredClone(data));
    }
    collections.set(colName, colMap);
  }

  function getColMap(name: string): Map<string, Record<string, unknown>> {
    let m = collections.get(name);
    if (!m) {
      m = new Map<string, Record<string, unknown>>();
      collections.set(name, m);
    }
    return m;
  }

  function makeDocRef(colName: string, id: string) {
    return {
      id,
      path: `${colName}/${id}`,
      async get() {
        const data = getColMap(colName).get(id);
        return {
          id,
          exists: data !== undefined,
          data: () => (data !== undefined ? structuredClone(data) : undefined),
        };
      },
      async set(data: Record<string, unknown>, opts?: { merge?: boolean }) {
        writeCount += 1;
        const m = getColMap(colName);
        if (opts?.merge && m.has(id)) {
          m.set(id, { ...structuredClone(m.get(id)!), ...structuredClone(data) });
        } else {
          m.set(id, structuredClone(data));
        }
      },
      async delete() {
        writeCount += 1;
        getColMap(colName).delete(id);
      },
    };
  }

  function makeQuery(
    colName: string,
    filters: Array<{ field: string; op: string; value: unknown }> = [],
    orderField: string | null = null,
    orderDir: 'asc' | 'desc' = 'asc',
    afterId: string | null = null,
    limitCount: number | null = null
  ) {
    const q = {
      where(field: string, op: string, value: unknown) {
        return makeQuery(colName, [...filters, { field, op, value }], orderField, orderDir, afterId, limitCount);
      },
      orderBy(field: unknown, dir: 'asc' | 'desc' = 'asc') {
        const f = typeof field === 'string' ? field : '__name__';
        return makeQuery(colName, filters, f, dir, afterId, limitCount);
      },
      startAfter(...values: unknown[]) {
        const last = values[0];
        const cursor =
          typeof last === 'string'
            ? last
            : last && typeof last === 'object' && 'id' in last
              ? String((last as { id: string }).id)
              : null;
        return makeQuery(colName, filters, orderField, orderDir, cursor, limitCount);
      },
      limit(n: number) {
        return makeQuery(colName, filters, orderField, orderDir, afterId, n);
      },
      doc(id: string) {
        return makeDocRef(colName, id);
      },
      async get() {
        const m = getColMap(colName);
        let entries = Array.from(m.entries());
        for (const f of filters) {
          entries = entries.filter(([, d]) => {
            if (f.op === '==') return d[f.field] === f.value;
            return true;
          });
        }
        entries.sort(([idA, dA], [idB, dB]) => {
          const cmp =
            !orderField || orderField === '__name__'
              ? idA.localeCompare(idB)
              : String(dA[orderField] ?? '').localeCompare(String(dB[orderField] ?? ''));
          return orderDir === 'desc' ? -cmp : cmp;
        });
        if (afterId !== null) {
          const idx = entries.findIndex(([id]) => id === afterId);
          entries = idx >= 0 ? entries.slice(idx + 1) : entries;
        }
        if (limitCount !== null) {
          entries = entries.slice(0, limitCount);
        }
        const docs = entries.map(([id, data]) => ({
          id,
          exists: true,
          data: () => structuredClone(data),
        }));
        return { size: docs.length, docs };
      },
    };
    return q;
  }

  const db = {
    collection(colName: string) {
      return makeQuery(colName);
    },
    async runTransaction<T>(
      fn: (tx: {
        get: (ref: ReturnType<typeof makeDocRef>) => Promise<{ id: string; exists: boolean; data: () => Record<string, unknown> | undefined }>;
        set: (ref: ReturnType<typeof makeDocRef>, data: Record<string, unknown>, opts?: { merge?: boolean }) => void;
        create: (ref: ReturnType<typeof makeDocRef>, data: Record<string, unknown>) => void;
        delete: (ref: ReturnType<typeof makeDocRef>) => void;
      }) => Promise<T>
    ): Promise<T> {
      const stagedOps: Array<() => void> = [];
      const tx = {
        async get(ref: ReturnType<typeof makeDocRef>) {
          return ref.get();
        },
        set(ref: ReturnType<typeof makeDocRef>, data: Record<string, unknown>, opts?: { merge?: boolean }) {
          stagedOps.push(() => {
            writeCount += 1;
            const [colName, docId] = ref.path.split('/');
            const m = getColMap(colName);
            if (opts?.merge && m.has(docId)) {
              m.set(docId, { ...structuredClone(m.get(docId)!), ...structuredClone(data) });
            } else {
              m.set(docId, structuredClone(data));
            }
          });
        },
        create(ref: ReturnType<typeof makeDocRef>, data: Record<string, unknown>) {
          stagedOps.push(() => {
            writeCount += 1;
            const [colName, docId] = ref.path.split('/');
            const m = getColMap(colName);
            if (m.has(docId)) {
              throw new Error(`Document ${ref.path} already exists`);
            }
            m.set(docId, structuredClone(data));
          });
        },
        delete(ref: ReturnType<typeof makeDocRef>) {
          stagedOps.push(() => {
            writeCount += 1;
            const [colName, docId] = ref.path.split('/');
            getColMap(colName).delete(docId);
          });
        },
      };
      const out = await fn(tx);
      for (const op of stagedOps) op();
      return out;
    },
  } as unknown as Firestore;

  return {
    db,
    collections,
    getWriteCount: () => writeCount,
    resetWriteCount: () => {
      writeCount = 0;
    },
  };
}

function loadCorrectedDataset() {
  const filePath = path.resolve(process.cwd(), 'data/verified-opportunity-candidates-c02-03a.json');
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed = parsePortableCandidatesContent(raw, 'json');
  expect(parsed.parseErrors).toEqual([]);
  expect(parsed.candidates.length).toBe(29);
  return parsed.candidates;
}

/**
 * Reproduces the EXACT confirmed live production state from C02.03A.03:
 * - 41 canonical opportunities (33 published, 0 pending_review, 8 expired)
 * - 33 publicOpportunities projections (including 1 expired projection: opp-iitb-fossee-2026)
 * - 13 employer records retaining old `Rolling applications` metadata
 * - 16 NSP records retaining old uniform 2026-12-31 metadata (including the 3 problematic NSP schemes)
 * - 3 additional problematic published records (opp-gsoc-2027-prep, opp-iitb-fossee-2026, opp-jpmorgan-virtual-sim)
 * - 1 independently verified live record (opp-jncasr-srfp-2027)
 * - Student bookmarks & application trackers referencing canonical IDs
 * - Historical publication adminAuditLogs
 */
function buildProductionStateFixture() {
  // Replay historical employer identities independently of today's closure registry.
  const correctedCandidates = loadCorrectedDataset();
  for (const {candidate} of correctedCandidates) {
    if (candidate.category!=='Jobs' && candidate.category!=='Internships') continue;
    const fixtureUrl=(url:string)=>url.replace(/^(https:\/\/[^/]+)\//,'$1/archive-');
    candidate.officialUrl=fixtureUrl(candidate.officialUrl);
    if(candidate.applicationUrl)candidate.applicationUrl=fixtureUrl(candidate.applicationUrl);
    if(candidate.id==='opp-meesho-trainee-recruitment-coord-blr')candidate.id='opp-archive-meesho-2026';
  }
  const opportunities: Record<string, Record<string, unknown>> = {};
  const publicOpportunities: Record<string, Record<string, unknown>> = {};
  const adminAuditLogs: Record<string, Record<string, unknown>> = {};

  const publishDoc = (doc: OpportunityRecord, verifiedAt = '2026-12-14T10:00:00.000Z', addAudit = true) => {
    opportunities[doc.id] = {
      ...doc,
      createdAt: '2026-12-10T09:00:00.000Z',
      updatedAt: verifiedAt,
    };
    publicOpportunities[doc.id] = {
      ...publicCatalogueRecord(doc),
      publishedAt: verifiedAt,
    };
    if (addAudit) {
      const evId = `aud-pub-${doc.id}`;
      adminAuditLogs[evId] = {
        id: evId,
        actorUid: 'owner-uid-001',
        actorEmail: 'sharshitsingh007@gmail.com',
        actorRole: 'super_admin',
        action: 'opportunity_published',
        targetEntityType: 'opportunity',
        targetEntityId: doc.id,
        targetLabel: `${doc.title} (${doc.organization})`,
        previousState: 'pending_review',
        newState: 'published',
        reason: 'Historical production publication batch',
        timestamp: verifiedAt,
      };
    }
  };

  // 1. Independently verified live opportunity (JNCASR SRFP 2027)
  publishDoc(
    {
      id: 'opp-jncasr-srfp-2027',
      title: 'JNCASR Summer Research Fellowship Programme 2027',
      organization: 'Jawaharlal Nehru Centre for Advanced Scientific Research (JNCASR)',
      category: 'Research',
      classification: 'National Summer Research Fellowship',
      summary: 'Official JNCASR Summer Research Fellowship Programme for undergraduate and postgraduate science/engineering students.',
      location: 'Bengaluru, Karnataka',
      workMode: 'On-site',
      compensation: 'Rs. 10,000/month stipend',
      compensationType: 'Stipend',
      deadline: '2027-01-31',
      deadlineType: 'Officially announced',
      availabilityStatus: 'official_fixed_deadline',
      eligibleStages: ['Second Year', 'Third Year', 'Final Year'],
      eligibleDegrees: ['B.Tech / B.E.', 'B.Sc', 'M.Sc'],
      eligibleBatches: [2027, 2028, 2029],
      maxExperienceMonths: 0,
      experienceRequirementStatus: 'zero_experience_explicit',
      requiredSkills: ['Scientific Research'],
      requiredExam: 'None',
      officialUrl: 'https://www.jncasr.ac.in/academic/fellowships/summer-research-fellowship-programme',
      sourceType: 'Official source',
      sourceName: 'JNCASR Official Portal',
      lastChecked: '2026-12-14T08:00:00.000Z',
      lastVerifiedAt: '2026-12-14T08:00:00.000Z',
      verificationStatus: 'officially_verified',
      verificationMethod: 'Direct verification of JNCASR official notice',
      verificationNotes: 'Owner confirmed official JNCASR SRFP 2027 notice.',
      status: 'published',
      lifecycleState: 'published',
      createdBy: 'owner-uid-001',
      firstDiscoveredAt: '2026-12-10T08:00:00.000Z',
    },
    '2026-12-14T08:00:00.000Z'
  );

  // 2. The 3 non-dataset problematic published records
  publishDoc({
    id: 'opp-gsoc-2027-prep',
    title: 'Google Summer of Code 2027 — Preparation Guide',
    organization: 'Google Open Source',
    category: 'Open source',
    classification: 'Preparation Guide',
    summary: 'Preparation guide for upcoming Google Summer of Code 2027 open-source contributor cycle.',
    location: 'Remote',
    workMode: 'Remote',
    compensation: 'Stipend per official GSoC schedule',
    compensationType: 'Stipend',
    deadline: '2026-12-18',
    deadlineType: 'Historically estimated',
    eligibleStages: ['First Year', 'Second Year', 'Third Year', 'Final Year'],
    eligibleDegrees: [],
    eligibleBatches: [],
    maxExperienceMonths: null,
    experienceRequirementStatus: 'unknown',
    requiredSkills: ['Open Source', 'Git'],
    requiredExam: 'None',
    officialUrl: 'https://summerofcode.withgoogle.com/',
    sourceType: 'Official source',
    sourceName: 'Google Summer of Code',
    lastChecked: '2026-12-14T10:00:00.000Z',
    lastVerifiedAt: '2026-12-14T10:00:00.000Z',
    verificationStatus: 'officially_verified',
    verificationMethod: 'Initial bulk import check',
    status: 'published',
    lifecycleState: 'published',
    createdBy: 'owner-uid-001',
    firstDiscoveredAt: '2026-12-12T08:00:00.000Z',
  });

  publishDoc({
    id: 'opp-iitb-fossee-2026',
    title: 'IIT Bombay FOSSEE Semester-Long Internship 2026',
    organization: 'IIT Bombay FOSSEE',
    category: 'Internships',
    classification: 'Academic Open-Source Internship',
    summary: 'FOSSEE semester-long open-source internship at IIT Bombay.',
    location: 'Remote',
    workMode: 'Remote',
    compensation: 'Certificate and honorarium',
    compensationType: 'Stipend',
    deadline: '2026-11-28',
    deadlineType: 'Rolling applications',
    eligibleStages: ['Second Year', 'Third Year', 'Final Year'],
    eligibleDegrees: ['B.Tech / B.E.'],
    eligibleBatches: [2027, 2028],
    maxExperienceMonths: 0,
    requiredSkills: ['Python', 'Linux'],
    requiredExam: 'None',
    officialUrl: 'https://fossee.in/fellowship/2026',
    sourceType: 'Official source',
    sourceName: 'IIT Bombay FOSSEE',
    lastChecked: '2026-12-14T10:00:00.000Z',
    lastVerifiedAt: '2026-12-14T10:00:00.000Z',
    verificationStatus: 'officially_verified',
    verificationMethod: 'Initial bulk import check',
    status: 'published',
    lifecycleState: 'published',
    createdBy: 'owner-uid-001',
    firstDiscoveredAt: '2026-12-12T08:00:00.000Z',
  });

  publishDoc({
    id: 'opp-jpmorgan-virtual-sim',
    title: 'JPMorgan Chase Software Engineering Virtual Job Simulation',
    organization: 'JPMorgan Chase & Co.',
    category: 'Internships',
    classification: 'Virtual Experience Program',
    summary: 'Self-paced software engineering virtual job simulation hosted on Forage.',
    location: 'Remote',
    workMode: 'Remote',
    compensation: 'Unpaid / Certificate',
    compensationType: 'Unpaid / Academic',
    deadline: 'Unspecified',
    deadlineType: 'Deadline unspecified',
    availabilityStatus: 'open_deadline_unspecified',
    eligibleStages: ['First Year', 'Second Year', 'Third Year', 'Final Year'],
    eligibleDegrees: [],
    eligibleBatches: [],
    maxExperienceMonths: null,
    requiredSkills: ['Java', 'Spring Boot'],
    requiredExam: 'None',
    officialUrl: 'https://www.theforage.com/simulations',
    sourceType: 'Authorized partner source',
    sourceName: 'Forage',
    lastChecked: '2026-12-14T10:00:00.000Z',
    lastVerifiedAt: '2026-12-14T10:00:00.000Z',
    verificationStatus: 'verified_third_party',
    verificationMethod: 'Initial bulk import check',
    status: 'published',
    lifecycleState: 'published',
    createdBy: 'owner-uid-001',
    firstDiscoveredAt: '2026-12-12T08:00:00.000Z',
  });

  // 3. The 29 dataset records currently published with OLD pre-C02.03A.01 metadata
  for (const { candidate } of correctedCandidates) {
    const id = candidate.id!;
    const isEmployer = candidate.category === 'Jobs' || candidate.category === 'Internships';
    const isProblematicMnre = id === 'opp-nsp-mnre-nref-fellowship-2026-27';
    const isProblematicDepwd = id === 'opp-nsp-depwd-top-class-disabilities-2026-27';

    const oldDoc: OpportunityRecord = {
      id,
      title: candidate.title,
      organization: candidate.organization,
      category: candidate.category,
      classification: candidate.classification || candidate.category,
      summary: candidate.summary,
      location: candidate.location,
      workMode: candidate.workMode,
      compensation: candidate.compensation,
      compensationType: candidate.compensationType,
      // Simulate original uncorrected production state:
      // - 13 employers had Rolling / Rolling applications
      // - 16 NSP schemes had uniform 2026-12-31 without sourceEvidenceConflict or renewal_only flags
      deadline: isEmployer ? 'Rolling' : '2026-12-31',
      deadlineType: isEmployer ? 'Rolling applications' : 'Officially announced',
      eligibleStages: candidate.eligibleStages ?? [],
      eligibleDegrees: candidate.eligibleDegrees ?? [],
      eligibleBatches: candidate.eligibleBatches ?? [],
      maxExperienceMonths: candidate.maxExperienceMonths ?? null,
      experienceRequirementStatus: candidate.experienceRequirementStatus ?? 'unknown',
      unknownEligibilityFields: candidate.unknownFields ?? [],
      requiredSkills: candidate.requiredSkills ?? [],
      requiredExam: candidate.requiredExam || 'None',
      officialUrl: isProblematicMnre
        ? 'https://scholarships.gov.in/public/schemeGuidelines/3061_G.pdf'
        : isProblematicDepwd
          ? 'https://scholarships.gov.in/public/schemeGuidelines/Top_Class_Education_Scheme_2018.pdf'
          : candidate.officialUrl,
      applicationUrl: candidate.applicationUrl,
      sourceType: candidate.sourceType,
      sourceName: candidate.sourceName,
      lastChecked: '2026-12-14T10:00:00.000Z',
      lastVerifiedAt: '2026-12-14T10:00:00.000Z',
      verificationStatus: 'officially_verified',
      verificationMethod: 'Initial C02.03A batch verification',
      supportingEvidence: isEmployer
        ? 'Live ATS job posting verified; no fixed closing date published.'
        : 'Initial NSP 2026-27 bulk dataset entry.',
      status: 'published',
      lifecycleState: 'published',
      createdBy: 'owner-uid-001',
      firstDiscoveredAt: '2026-12-12T09:00:00.000Z',
    };

    publishDoc(oldDoc, '2026-12-14T10:05:00.000Z');
  }

  // 4. The 8 already-expired canonical opportunities (no public projections)
  for (let i = 1; i <= 8; i += 1) {
    const id = `opp-legacy-expired-0${i}`;
    opportunities[id] = {
      id,
      title: `Legacy Expired Opportunity ${i}`,
      organization: `Legacy Org ${i}`,
      category: 'Internships',
      classification: 'Internship',
      summary: `Historical expired opportunity record ${i}.`,
      location: 'Pan-India',
      workMode: 'Remote',
      compensation: 'Not disclosed',
      compensationType: 'Stipend',
      deadline: '2026-06-30',
      deadlineType: 'Closed',
      availabilityStatus: 'closed_window',
      eligibleStages: ['Third Year'],
      eligibleDegrees: ['B.Tech / B.E.'],
      eligibleBatches: [2027],
      maxExperienceMonths: 0,
      requiredSkills: ['General'],
      requiredExam: 'None',
      officialUrl: `https://example.org/legacy/expired-${i}`,
      sourceType: 'Official source',
      sourceName: `Legacy Source ${i}`,
      lastChecked: '2026-12-10T08:00:00.000Z',
      status: 'expired',
      lifecycleState: 'expired',
      createdBy: 'legacy-seed',
    };
  }

  // Student bookmarks & application tracker records referencing preserved canonical IDs
  const bookmarks: Record<string, Record<string, unknown>> = {
    'student-1_opp-stripe-swe-new-grad-blr-2027': {
      userId: 'student-1',
      opportunityId: 'opp-stripe-swe-new-grad-blr-2027',
      createdAt: '2026-12-14T12:00:00.000Z',
    },
    'student-1_opp-nsp-pm-usp-csss-2026-27': {
      userId: 'student-1',
      opportunityId: 'opp-nsp-pm-usp-csss-2026-27',
      createdAt: '2026-12-14T12:05:00.000Z',
    },
    'student-2_opp-gsoc-2027-prep': {
      userId: 'student-2',
      opportunityId: 'opp-gsoc-2027-prep',
      createdAt: '2026-12-14T12:10:00.000Z',
    },
  };

  const applications: Record<string, Record<string, unknown>> = {
    'app-1': {
      userId: 'student-1',
      opportunityId: 'opp-stripe-swe-new-grad-blr-2027',
      stage: 'Applied',
      updatedAt: '2026-12-14T13:00:00.000Z',
    },
    'app-2': {
      userId: 'student-1',
      opportunityId: 'opp-nsp-depwd-top-class-disabilities-2026-27',
      stage: 'Saved',
      updatedAt: '2026-12-14T13:05:00.000Z',
    },
  };

  return {
    correctedCandidates,
    initialDocs: {
      opportunities,
      publicOpportunities,
      adminAuditLogs,
      bookmarks,
      applications,
    },
  };
}

describe('C02.03A.03 — Published Catalogue Correction, Publication Audit & Projection Reconciliation', () => {
  it('1. audit-publications is strictly read-only, reports accurate timeline/roles/IDs/batches, and leaks zero PII', async () => {
    const { initialDocs } = buildProductionStateFixture();
    const { db, getWriteCount } = createInMemoryFirestore(initialDocs);
    const owner = makeSuperAdmin();

    const report = await auditCataloguePublicationsServer(owner, {
      db,
      nowIso: NOW_ISO,
    });

    expect(getWriteCount()).toBe(0);
    expect(report.readOnly).toBe(true);
    expect(report.currentlyPublishedCount).toBe(33);
    expect(report.publicationEventsCount).toBe(33);
    expect(report.publishedWithAuditTrailIds.length).toBe(33);
    expect(report.publishedWithoutPublicationAuditLogIds).toEqual([]);
    expect(report.countsByOperationType.opportunity_published).toBe(33);
    expect(report.countsByActorRole.super_admin).toBe(33);
    expect(report.publicationBatches.length).toBeGreaterThanOrEqual(1);

    // Must never leak raw personal email addresses or UIDs in serialized audit output
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain('sharshitsingh007@gmail.com');
    expect(serialized).not.toContain('owner-uid-001');
  });

  it('2. Reproduces exact 41-doc production state -> dry-run (0 writes) -> apply -> preserves IDs/bookmarks/trackers -> idempotent re-run', async () => {
    const { correctedCandidates, initialDocs } = buildProductionStateFixture();
    const mem = createInMemoryFirestore(initialDocs);
    const owner = makeSuperAdmin();

    // Confirm exact pre-reconciliation counts matching live production inventory
    expect(mem.collections.get('opportunities')!.size).toBe(41);
    expect(mem.collections.get('publicOpportunities')!.size).toBe(33);

    // Step A: Dry-run reconciliation MUST perform 0 Firestore writes
    const dryRun = await reconcilePublishedCatalogueFromDatasetServer(owner, correctedCandidates, {
      db: mem.db,
      mode: 'dry_run',
      nowIso: NOW_ISO,
    });

    expect(mem.getWriteCount()).toBe(0);
    expect(dryRun.mode).toBe('dry_run');
    expect(dryRun.evaluatedPublishedCount).toBe(33);
    expect(dryRun.matchedInDatasetCount).toBe(29);
    expect(dryRun.safeMetadataCorrectionCount).toBe(26); // 13 employers + 13 open NSP
    expect(dryRun.transitionToExpiredCount).toBe(1); // opp-iitb-fossee-2026
    expect(dryRun.transitionToPendingReviewCount).toBe(5); // gsoc, jpmorgan, depwd, sss-jkl, mnre-nref
    expect(dryRun.noChangesCount).toBe(1); // opp-jncasr-srfp-2027
    expect(dryRun.autoPublishedUnpublishedCount).toBe(0);

    // Verify opp-gsoc-2027-prep is flagged as recurring program directory candidate
    const gsocPreview = dryRun.outcomes.find((o) => o.opportunityId === 'opp-gsoc-2027-prep');
    expect(gsocPreview?.recurringProgramDirectoryCandidate).toBe(true);
    expect(gsocPreview?.nextStatus).toBe('pending_review');

    // Step B: Apply authorized reconciliation
    const applied = await reconcilePublishedCatalogueFromDatasetServer(owner, correctedCandidates, {
      db: mem.db,
      mode: 'apply',
      nowIso: NOW_ISO,
      reason: 'C02.03A.03 owner-authorized published catalogue correction',
    });

    expect(applied.mode).toBe('apply');
    expect(applied.destructiveDeletesPermitted).toBe(false);
    expect(applied.duplicateCreationPermitted).toBe(false);
    expect(applied.autoPublishedUnpublishedCount).toBe(0);
    expect(applied.safeMetadataCorrectionCount).toBe(26);
    expect(applied.transitionToExpiredCount).toBe(1);
    expect(applied.transitionToPendingReviewCount).toBe(5);
    expect(applied.noChangesCount).toBe(1);

    // Exact canonical document count preserved (zero deletes, zero duplicates)
    const oppMap = mem.collections.get('opportunities')!;
    const pubMap = mem.collections.get('publicOpportunities')!;
    expect(oppMap.size).toBe(41);
    expect(pubMap.size).toBe(27); // 1 JNCASR + 13 employers + 13 open NSP

    // Verify all 6 problematic records transitioned accurately and removed from publicOpportunities
    const fossee = oppMap.get('opp-iitb-fossee-2026')!;
    expect(fossee.status).toBe('expired');
    expect(fossee.lifecycleState).toBe('expired');
    expect(fossee.deadlineType).toBe('Closed');
    expect(fossee.availabilityStatus).toBe('closed_window');
    expect(pubMap.has('opp-iitb-fossee-2026')).toBe(false);

    const quarantinedIds = [
      'opp-gsoc-2027-prep',
      'opp-jpmorgan-virtual-sim',
      'opp-nsp-depwd-top-class-disabilities-2026-27',
      'opp-nsp-pm-usp-sss-jkl-2026-27',
      'opp-nsp-mnre-nref-fellowship-2026-27',
    ];
    for (const qId of quarantinedIds) {
      const rec = oppMap.get(qId)!;
      expect(rec.status).toBe('pending_review');
      expect(rec.quarantinedForReview).toBe(true);
      expect(rec.verificationStatus).toBe('needs_review');
      // Must never fabricate verificationNotes
      expect(rec.verificationNotes).toBeUndefined();
      expect(pubMap.has(qId)).toBe(false);
    }

    // Verify all 13 employer opportunities corrected from Rolling applications -> Deadline unspecified
    const employerCandidates = correctedCandidates.filter(
      (c) => c.candidate.category === 'Jobs' || c.candidate.category === 'Internships'
    );
    expect(employerCandidates.length).toBe(13);
    for (const { candidate } of employerCandidates) {
      const empId = candidate.id!;
      const canonical = oppMap.get(empId)!;
      const projected = pubMap.get(empId)!;
      expect(canonical.status).toBe('published');
      expect(canonical.deadline).toBe('Unspecified');
      expect(canonical.deadlineType).toBe('Deadline unspecified');
      expect(canonical.availabilityStatus).toBe('open_deadline_unspecified');
      if (candidate.experienceRequirementStatus === 'unknown') {
        expect(canonical.maxExperienceMonths).toBeNull();
        expect(canonical.experienceRequirementStatus).toBe('unknown');
      } else {
        expect(canonical.maxExperienceMonths).toBe(candidate.maxExperienceMonths ?? null);
      }
      expect(projected.deadline).toBe('Unspecified');
      expect(projected.deadlineType).toBe('Deadline unspecified');
      expect(projected.availabilityStatus).toBe('open_deadline_unspecified');
    }

    // Verify JNCASR remains live & untouched
    expect(oppMap.get('opp-jncasr-srfp-2027')!.status).toBe('published');
    expect(pubMap.has('opp-jncasr-srfp-2027')).toBe(true);

    // Verify student bookmarks and tracker references still match exact preserved canonical IDs
    for (const bm of mem.collections.get('bookmarks')!.values()) {
      expect(oppMap.has(String(bm.opportunityId))).toBe(true);
    }
    for (const app of mem.collections.get('applications')!.values()) {
      expect(oppMap.has(String(app.opportunityId))).toBe(true);
    }

    // Verify projection audit reports ZERO anomalies after reconciliation
    const postProjAudit = await auditPublicProjectionsServer(owner, {
      db: mem.db,
      nowIso: NOW_ISO,
    });
    expect(postProjAudit.totalAnomalyCount).toBe(0);
    expect(postProjAudit.canonicalActionablePublishedCount).toBe(27);
    expect(postProjAudit.publicProjectionCount).toBe(27);

    // Verify student-facing live catalogue returns strictly the 27 verified open opportunities
    const livePublic = await loadPublishedOpportunityCatalogue({
      db: mem.db,
      strictVerifiedOnly: true,
      excludeExpired: true,
      referenceDate: NOW_ISO,
    });
    expect(livePublic.length).toBe(27);

    // Verify review-candidates now sees the 5 quarantined records and recommends 0 false-positive approvals
    const pendingOpps = Array.from(oppMap.values()).filter(
      (d) => d.status === 'pending_review'
    ) as unknown as OpportunityRecord[];
    const publishedOpps = Array.from(oppMap.values()).filter(
      (d) => d.status === 'published'
    ) as unknown as OpportunityRecord[];
    const reviewReport = buildBulkReviewReport({
      pendingOpportunities: pendingOpps,
      pendingStagingItems: [],
      publishedOpportunities: publishedOpps,
      referenceNowIso: NOW_ISO,
    });
    expect(reviewReport.totalPendingCandidates).toBe(5);
    expect(reviewReport.readyForApprovalCount).toBe(0);

    // Step C: Idempotency — re-running reconcile-published --apply and reconcile-projections --apply performs 0 writes!
    mem.resetWriteCount();
    const secondRun = await reconcilePublishedCatalogueFromDatasetServer(owner, correctedCandidates, {
      db: mem.db,
      mode: 'apply',
      nowIso: NOW_ISO,
    });
    expect(mem.getWriteCount()).toBe(0);
    expect(secondRun.evaluatedPublishedCount).toBe(27);
    expect(secondRun.safeMetadataCorrectionCount).toBe(0);
    expect(secondRun.transitionToExpiredCount).toBe(0);
    expect(secondRun.transitionToPendingReviewCount).toBe(0);
    expect(secondRun.noChangesCount).toBe(27);
    expect(secondRun.skippedDatasetIdsNotPublished.length).toBe(3); // the 3 quarantined NSP schemes

    const secondProjRun = await reconcilePublicProjectionsServer(owner, {
      db: mem.db,
      mode: 'apply',
      nowIso: NOW_ISO,
    });
    expect(mem.getWriteCount()).toBe(0);
    expect(secondProjRun.removedProjectionCount).toBe(0);
    expect(secondProjRun.syncedProjectionCount).toBe(0);
  });

  it('3. audit-projections and reconcile-projections detect and fix all 6 anomaly classes without publishing unpublished records', async () => {
    const owner = makeSuperAdmin();
    const baseValidPublished: OpportunityRecord = {
      id: 'opp-valid-missing-proj',
      title: 'Valid Published Missing Projection',
      organization: 'Verified Institute',
      category: 'Research',
      classification: 'Research Fellowship',
      summary: 'Open verified fellowship missing from publicOpportunities.',
      location: 'Bengaluru',
      workMode: 'On-site',
      compensation: 'Rs. 15,000/month',
      compensationType: 'Stipend',
      deadline: '2027-02-15',
      deadlineType: 'Officially announced',
      availabilityStatus: 'official_fixed_deadline',
      eligibleStages: ['Third Year'],
      eligibleDegrees: ['B.Tech / B.E.'],
      eligibleBatches: [2028],
      maxExperienceMonths: 0,
      requiredSkills: ['Research'],
      requiredExam: 'None',
      officialUrl: 'https://institute.ac.in/fellowships/2027',
      sourceType: 'Official source',
      sourceName: 'Verified Institute Portal',
      lastChecked: NOW_ISO,
      lastVerifiedAt: NOW_ISO,
      verificationStatus: 'officially_verified',
      status: 'published',
      lifecycleState: 'published',
      createdBy: 'owner-uid-001',
    };

    const driftedCanonical: OpportunityRecord = {
      ...baseValidPublished,
      id: 'opp-drifted-meta',
      title: 'Updated Canonical Title 2027',
      deadline: 'Unspecified',
      deadlineType: 'Deadline unspecified',
      availabilityStatus: 'open_deadline_unspecified',
      officialUrl: 'https://jobs.lever.co/example/123456',
    };

    const expiredCanonical: OpportunityRecord = {
      ...baseValidPublished,
      id: 'opp-expired-with-proj',
      deadline: '2026-10-01',
      deadlineType: 'Closed',
      availabilityStatus: 'closed_window',
      status: 'expired',
      lifecycleState: 'expired',
    };

    const quarantinedCanonical: OpportunityRecord = {
      ...baseValidPublished,
      id: 'opp-quarantined-with-proj',
      status: 'pending_review',
      lifecycleState: 'needs_review',
      verificationStatus: 'needs_review',
      quarantinedForReview: true,
    };

    const unverifiedPublishedCanonical: OpportunityRecord = {
      ...baseValidPublished,
      id: 'opp-unverified-published-with-proj',
      verificationStatus: 'community_unverified',
    };

    const unpublishedPendingNeverPublish: OpportunityRecord = {
      ...baseValidPublished,
      id: 'opp-pending-must-stay-unpublished',
      status: 'pending_review',
      lifecycleState: 'needs_review',
      verificationStatus: 'needs_review',
    };

    const mem = createInMemoryFirestore({
      opportunities: {
        [baseValidPublished.id]: baseValidPublished as unknown as Record<string, unknown>,
        [driftedCanonical.id]: driftedCanonical as unknown as Record<string, unknown>,
        [expiredCanonical.id]: expiredCanonical as unknown as Record<string, unknown>,
        [quarantinedCanonical.id]: quarantinedCanonical as unknown as Record<string, unknown>,
        [unverifiedPublishedCanonical.id]: unverifiedPublishedCanonical as unknown as Record<string, unknown>,
        [unpublishedPendingNeverPublish.id]: unpublishedPendingNeverPublish as unknown as Record<string, unknown>,
      },
      publicOpportunities: {
        // Outdated metadata + leaked private field!
        [driftedCanonical.id]: {
          ...publicCatalogueRecord(driftedCanonical),
          title: 'Stale Old Title',
          deadline: 'Rolling',
          deadlineType: 'Rolling applications',
          verificationNotes: 'LEAKED_PRIVATE_NOTE',
        },
        [expiredCanonical.id]: publicCatalogueRecord(expiredCanonical) as unknown as Record<string, unknown>,
        [quarantinedCanonical.id]: publicCatalogueRecord(quarantinedCanonical) as unknown as Record<string, unknown>,
        [unverifiedPublishedCanonical.id]: publicCatalogueRecord(unverifiedPublishedCanonical) as unknown as Record<string, unknown>,
        'opp-orphan-ghost': {
          ...publicCatalogueRecord(baseValidPublished),
          id: 'opp-orphan-ghost',
        },
      },
      adminAuditLogs: {},
    });

    // Dry-run audit detects all 6 anomaly classes with 0 writes
    const dryRun = await reconcilePublicProjectionsServer(owner, {
      db: mem.db,
      mode: 'dry_run',
      nowIso: NOW_ISO,
    });
    expect(mem.getWriteCount()).toBe(0);
    expect(dryRun.auditBefore.publishedMissingProjectionIds).toEqual(['opp-valid-missing-proj']);
    expect(dryRun.auditBefore.expiredRetainingProjectionIds).toEqual(['opp-expired-with-proj']);
    expect(dryRun.auditBefore.quarantinedRetainingProjectionIds).toEqual(['opp-quarantined-with-proj']);
    expect(dryRun.auditBefore.unverifiedOrNonActionableRetainingProjectionIds.map((x) => x.id)).toEqual([
      'opp-unverified-published-with-proj',
    ]);
    expect(dryRun.auditBefore.outdatedProjectionMetadataItems.map((x) => x.id)).toEqual([
      'opp-drifted-meta',
    ]);
    expect(dryRun.auditBefore.outdatedProjectionMetadataItems[0].leakedDisallowedFields).toContain(
      'verificationNotes'
    );
    expect(dryRun.auditBefore.orphanedProjectionIds).toEqual(['opp-orphan-ghost']);
    expect(dryRun.auditBefore.totalAnomalyCount).toBe(6);

    // Apply fixes all 6 anomalies and NEVER publishes opp-pending-must-stay-unpublished
    const applied = await reconcilePublicProjectionsServer(owner, {
      db: mem.db,
      mode: 'apply',
      nowIso: NOW_ISO,
    });

    expect(applied.newlyPublishedRecordsCount).toBe(0);
    expect(applied.canonicalDeletesCount).toBe(0);
    expect(applied.removedProjectionCount).toBe(4);
    expect(applied.syncedProjectionCount).toBe(2);
    expect(applied.auditAfter.totalAnomalyCount).toBe(0);

    const pubMap = mem.collections.get('publicOpportunities')!;
    expect(Array.from(pubMap.keys()).sort()).toEqual([
      'opp-drifted-meta',
      'opp-valid-missing-proj',
    ]);
    expect(pubMap.get('opp-drifted-meta')!.title).toBe('Updated Canonical Title 2027');
    expect(pubMap.get('opp-drifted-meta')!.verificationNotes).toBeUndefined();
    expect(pubMap.has('opp-pending-must-stay-unpublished')).toBe(false);
    expect(mem.collections.get('opportunities')!.get('opp-pending-must-stay-unpublished')!.status).toBe(
      'pending_review'
    );
  });

  it('4. Strengthened public availability gates reject estimated, upcoming, contradictory, conflicting, generic-URL, unsupported-rolling, and PDF-only unconfirmed windows', async () => {
    const base: OpportunityRecord = {
      id: 'opp-gate-test',
      title: 'Test Verified Program',
      organization: 'Test Org',
      category: 'Fellowships',
      classification: 'Fellowship',
      summary: 'Official verified fellowship.',
      location: 'Remote',
      workMode: 'Remote',
      compensation: 'Rs. 10,000',
      compensationType: 'Stipend',
      deadline: '2027-01-31',
      deadlineType: 'Officially announced',
      availabilityStatus: 'official_fixed_deadline',
      eligibleStages: ['Final Year'],
      eligibleDegrees: ['B.Tech / B.E.'],
      eligibleBatches: [2027],
      maxExperienceMonths: 0,
      requiredSkills: ['Research'],
      requiredExam: 'None',
      officialUrl: 'https://official.example.edu/fellowships/2027-cycle',
      sourceType: 'Official source',
      sourceName: 'Official Example Portal',
      lastChecked: NOW_ISO,
      lastVerifiedAt: NOW_ISO,
      verificationStatus: 'officially_verified',
      status: 'published',
      lifecycleState: 'published',
      createdBy: 'owner-uid-001',
    };

    expect(isActionablePublicRecord(base, NOW_ISO)).toBe(true);

    // Historically estimated deadline
    expect(
      isActionablePublicRecord({ ...base, deadlineType: 'Historically estimated' }, NOW_ISO)
    ).toBe(false);

    // Upcoming / prep guide
    expect(
      isActionablePublicRecord({ ...base, id: 'opp-gsoc-2027-prep', title: 'GSoC 2027 Preparation Guide' }, NOW_ISO)
    ).toBe(false);
    expect(
      isActionablePublicRecord({ ...base, availabilityStatus: 'upcoming_window', deadlineType: 'Upcoming' }, NOW_ISO)
    ).toBe(false);

    // Contradictory past date + Rolling applications
    expect(
      isActionablePublicRecord({ ...base, deadline: '2026-11-28', deadlineType: 'Rolling applications' }, NOW_ISO)
    ).toBe(false);

    // Unsupported Rolling applications without explicit rolling evidence
    expect(
      isActionablePublicRecord(
        {
          ...base,
          deadline: 'Rolling',
          deadlineType: 'Rolling applications',
          availabilityStatus: undefined,
          supportingEvidence: 'No fixed closing date published.',
        },
        NOW_ISO
      )
    ).toBe(false);

    // Explicit rolling WITH explicit rolling basis IS allowed
    expect(
      isActionablePublicRecord(
        {
          ...base,
          deadline: 'Rolling',
          deadlineType: 'Rolling applications',
          availabilityStatus: 'explicit_rolling',
          supportingEvidence: 'Official portal explicitly states applications are accepted on a rolling basis.',
        },
        NOW_ISO
      )
    ).toBe(true);

    // Conflicting source evidence
    expect(
      isActionablePublicRecord(
        { ...base, sourceEvidenceConflict: 'Conflicting official closure date.' },
        NOW_ISO
      )
    ).toBe(false);

    // Generic portal homepage URL
    expect(
      isActionablePublicRecord(
        { ...base, officialUrl: 'https://www.theforage.com/simulations' },
        NOW_ISO
      )
    ).toBe(false);

    // moderateOpportunityServer refuses to publish a non-actionable candidate
    const mem = createInMemoryFirestore({
      opportunities: {
        'opp-upcoming-block': {
          ...base,
          id: 'opp-upcoming-block',
          status: 'pending_review',
          lifecycleState: 'needs_review',
          verificationStatus: 'needs_review',
          deadlineType: 'Historically estimated',
          createdBy: 'other-submitter-uid',
        },
      },
      publicOpportunities: {},
      adminAuditLogs: {},
    });
    await expect(
      moderateOpportunityServer(
        makeSuperAdmin(),
        {
          opportunityId: 'opp-upcoming-block',
          targetStatus: 'published',
          verificationStatus: 'officially_verified',
          verificationMethod: 'Manual check',
        },
        { db: mem.db, nowIso: NOW_ISO }
      )
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });

    // Reachable specifications PDF alone must NOT be treated as verified_open / ready_for_approval
    const pdfMem = createInMemoryFirestore({
      opportunities: {
        'opp-pdf-only-scheme': {
          ...base,
          id: 'opp-pdf-only-scheme',
          category: 'Scholarships',
          officialUrl: 'https://scholarships.gov.in/public/schemeGuidelines/Some_Scheme.pdf',
          status: 'pending_review',
          lifecycleState: 'needs_review',
          verificationStatus: 'needs_review',
        },
      },
      publicOpportunities: {},
      adminAuditLogs: {},
    });

    const mockFetcher: RevalidationFetcherFn = async (url) => {
      if (url.includes('All-Scholarships')) {
        return {
          ok: true,
          statusCode: 200,
          initialUrl: url,
          finalUrl: url,
          headers: { 'content-type': 'text/html' },
          bodyText: '<html><body><p>Other unrelated scheme</p></body></html>',
        };
      }
      return {
        ok: true,
        statusCode: 206,
        initialUrl: url,
        finalUrl: url,
        headers: { 'content-type': 'application/pdf' },
        bodyText: '%PDF-1.7 mock specification pdf',
      };
    };

    const reval = await revalidateCatalogueEvidenceServer(makeSuperAdmin(), {
      db: pdfMem.db,
      scope: 'pending',
      mode: 'dry_run',
      fetcher: mockFetcher,
      respectRobotsTxt: false,
      nowIso: NOW_ISO,
    });
    expect(reval.items.length).toBe(1);
    expect(reval.items[0].revalidationStatus).not.toBe('verified_open');
    expect(reval.items[0].recommendedReviewStatus).toBe('needs_availability_verification');
    expect(reval.items[0].warnings.join(' ')).toContain('reachable PDF alone');

    // Direct assessment helper returns clear recommendedLifecycle for prep guides
    const prepAssess = assessPublicAvailabilityEligibility(
      { ...base, id: 'opp-gsoc-2027-prep', deadlineType: 'Historically estimated' },
      NOW_ISO
    );
    expect(prepAssess.actionable).toBe(false);
    expect(prepAssess.recommendedLifecycle).toBe('move_to_recurring_programs');
  });

  it('5. CLI parses all four new C02.03A.03 operations and safety flags cleanly', () => {
    expect(SUPPORTED_CLI_OPERATIONS).toContain('audit-publications');
    expect(SUPPORTED_CLI_OPERATIONS).toContain('reconcile-published');
    expect(SUPPORTED_CLI_OPERATIONS).toContain('audit-projections');
    expect(SUPPORTED_CLI_OPERATIONS).toContain('reconcile-projections');

    const a1 = parseCatalogueCliArgs([
      'audit-publications',
      '--email=sharshitsingh007@gmail.com',
      '--out=tmp-pub-audit.json',
    ]);
    expect(a1.operation).toBe('audit-publications');
    expect(a1.apply).toBe(false);
    expect(a1.out).toBe('tmp-pub-audit.json');

    const a2 = parseCatalogueCliArgs([
      'reconcile-published',
      '--email=sharshitsingh007@gmail.com',
      '--file=data/verified-opportunity-candidates-c02-03a.json',
      '--ids=opp-gsoc-2027-prep,opp-iitb-fossee-2026',
      '--apply',
      '--reason=C02.03A.03 reconciliation',
    ]);
    expect(a2.operation).toBe('reconcile-published');
    expect(a2.apply).toBe(true);
    expect(a2.file).toBe('data/verified-opportunity-candidates-c02-03a.json');
    expect(a2.ids).toEqual(['opp-gsoc-2027-prep', 'opp-iitb-fossee-2026']);

    const a3 = parseCatalogueCliArgs(['audit-projections', '--email=sharshitsingh007@gmail.com']);
    expect(a3.operation).toBe('audit-projections');
    expect(a3.apply).toBe(false);

    const a4 = parseCatalogueCliArgs([
      'reconcile-projections',
      '--email=sharshitsingh007@gmail.com',
      '--apply',
    ]);
    expect(a4.operation).toBe('reconcile-projections');
    expect(a4.apply).toBe(true);
  });
});
