import { describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import type { Firestore } from 'firebase-admin/firestore';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import {
  ALLOWED_APPLICATION_CYCLE_TYPES,
  ALLOWED_AVAILABILITY_STATUSES,
  ALLOWED_DEADLINE_TYPES,
  parseCatalogueRecordWithDiagnostics,
  readCatalogueRecord,
} from '@/lib/catalogue/records';
import {
  diagnoseRawCatalogueRecordsServer,
  loadAdminOpportunityCatalogue,
  loadPublishedOpportunityCatalogue,
  repairIncompatibleCatalogueRecordsServer,
  upsertAdminOpportunityServer,
} from '@/lib/catalogue/server';
import {
  buildBulkReviewReport,
  importPortableCandidatesServer,
  parsePortableCandidatesContent,
  reconcilePendingCandidatesFromDatasetServer,
} from '@/lib/catalogue/bulk-import-and-review';
import {
  revalidateCatalogueEvidenceServer,
  type RevalidationFetcherFn,
} from '@/lib/catalogue/evidence-revalidation';
import {
  SUPPORTED_CLI_OPERATIONS,
  parseCatalogueCliArgs,
} from '@/scripts/catalogue-operations';

// =============================================================================
// Persistent In-Memory Firestore Mock Harness (supports orderBy/startAfter/tx)
// =============================================================================

interface StoredCollections {
  [collectionName: string]: Map<string, Record<string, unknown>>;
}

function createPersistentMockFirestore(initial?: Record<string, Record<string, Record<string, unknown>>>) {
  const collections: StoredCollections = {};
  const writeLog: Array<{ op: 'set' | 'create' | 'delete'; collection: string; id: string }> = [];

  if (initial) {
    for (const [col, docs] of Object.entries(initial)) {
      collections[col] = new Map(
        Object.entries(docs).map(([id, data]) => [id, JSON.parse(JSON.stringify(data))])
      );
    }
  }

  function ensureCol(name: string): Map<string, Record<string, unknown>> {
    if (!collections[name]) collections[name] = new Map();
    return collections[name];
  }

  function buildQuery(
    colName: string,
    opts: {
      orderedAsc?: boolean;
      afterId?: string | null;
      limitCount?: number | null;
      whereFilters?: Array<{ field: string; op: string; value: unknown }>;
    } = {}
  ) {
    const queryObj = {
      where(field: string, op: string, value: unknown) {
        return buildQuery(colName, {
          ...opts,
          whereFilters: [...(opts.whereFilters ?? []), { field, op, value }],
        });
      },
      orderBy(_field: unknown, _dir?: 'asc' | 'desc') {
        return buildQuery(colName, { ...opts, orderedAsc: true });
      },
      startAfter(afterId: string) {
        return buildQuery(colName, { ...opts, afterId });
      },
      limit(n: number) {
        return buildQuery(colName, { ...opts, limitCount: n });
      },
      async get() {
        const col = ensureCol(colName);
        let entries = Array.from(col.entries());
        if (opts.whereFilters && opts.whereFilters.length > 0) {
          entries = entries.filter(([, data]) =>
            opts.whereFilters!.every((f) => {
              if (f.op === '==') return data[f.field] === f.value;
              return true;
            })
          );
        }
        if (opts.orderedAsc) {
          entries.sort(([a], [b]) => a.localeCompare(b));
        }
        if (opts.afterId) {
          entries = entries.filter(([id]) => id > opts.afterId!);
        }
        if (typeof opts.limitCount === 'number') {
          entries = entries.slice(0, opts.limitCount);
        }
        const docs = entries.map(([id, data]) => ({
          id,
          exists: true,
          data: () => data,
        }));
        return { size: docs.length, empty: docs.length === 0, docs };
      },
    };
    return queryObj;
  }

  const db = {
    collection(colName: string) {
      const col = ensureCol(colName);
      const baseQuery = buildQuery(colName);
      return {
        ...baseQuery,
        doc(id: string) {
          return {
            id,
            __col: colName,
            async get() {
              const found = col.get(id);
              return {
                id,
                exists: found !== undefined,
                data: () => (found ? found : undefined),
              };
            },
            async set(data: Record<string, unknown>) {
              col.set(id, data);
              writeLog.push({ op: 'set', collection: colName, id });
            },
            async delete() {
              col.delete(id);
              writeLog.push({ op: 'delete', collection: colName, id });
            },
          };
        },
      };
    },
    async runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      const tx = {
        async get(ref: { __col: string; id: string }) {
          const col = ensureCol(ref.__col);
          const found = col.get(ref.id);
          return {
            id: ref.id,
            exists: found !== undefined,
            data: () => (found ? found : undefined),
          };
        },
        set(ref: { __col: string; id: string }, data: Record<string, unknown>) {
          ensureCol(ref.__col).set(ref.id, data);
          writeLog.push({ op: 'set', collection: ref.__col, id: ref.id });
        },
        create(ref: { __col: string; id: string }, data: Record<string, unknown>) {
          ensureCol(ref.__col).set(ref.id, data);
          writeLog.push({ op: 'create', collection: ref.__col, id: ref.id });
        },
        delete(ref: { __col: string; id: string }) {
          ensureCol(ref.__col).delete(ref.id);
          writeLog.push({ op: 'delete', collection: ref.__col, id: ref.id });
        },
      };
      return fn(tx);
    },
  };

  return {
    db: db as unknown as Firestore,
    collections,
    ensureCol,
    writeLog,
  };
}

const OWNER_ACTOR: VerifiedServerIdentity = {
  uid: 'owner-super-admin-uid',
  email: 'sharshitsingh007@gmail.com',
  emailVerified: true,
  displayName: 'EligibleIQ Owner',
  issuedAtSec: Math.floor(Date.now() / 1000) - 60,
  expiresAtSec: Math.floor(Date.now() / 1000) + 3600,
  adminRole: 'super_admin',
  adminRecordId: 'owner-super-admin-uid',
  roleStorageAvailable: true,
};

const REFERENCE_NOW = '2026-12-15T09:00:00Z';

function buildSeedRecords(): Record<string, Record<string, unknown>> {
  const liveJncasr: Record<string, unknown> = {
    id: 'opp-jncasr-srfp-2027',
    title: 'JNCASR Summer Research Fellowship Programme 2027',
    organization: 'Jawaharlal Nehru Centre for Advanced Scientific Research',
    category: 'Research',
    classification: 'Summer Research Fellowship',
    summary:
      'National two-month summer research fellowship in sciences and engineering hosted by JNCASR Bengaluru.',
    location: 'Bengaluru, Karnataka',
    workMode: 'On-site',
    compensation: 'INR 10,000/month stipend',
    compensationType: 'Stipend',
    deadline: '2027-01-31',
    deadlineType: 'Officially announced',
    availabilityStatus: 'official_fixed_deadline',
    eligibleStages: ['Second Year', 'Third Year', 'Final Year'],
    eligibleDegrees: ['B.Tech / B.E.', 'B.Sc', 'M.Sc'],
    eligibleBatches: [2027, 2028],
    maxExperienceMonths: null,
    experienceRequirementStatus: 'unknown',
    requiredSkills: ['Scientific Research', 'Laboratory Analysis'],
    requiredExam: 'None',
    officialUrl: 'https://www.jncasr.ac.in/academic/fep/srfp',
    sourceType: 'Official source',
    sourceName: 'JNCASR Official Portal',
    lastChecked: REFERENCE_NOW,
    lastVerifiedAt: REFERENCE_NOW,
    verificationStatus: 'officially_verified',
    verificationMethod: 'Direct official portal verification',
    status: 'published',
    lifecycleState: 'published',
    createdBy: 'owner-super-admin-uid',
  };

  const gsocPrep: Record<string, unknown> = {
    id: 'opp-gsoc-2027-prep',
    title: 'Google Summer of Code 2027 Preparation Guide',
    organization: 'Google Open Source',
    category: 'Internships',
    classification: 'Open Source Program Prep',
    summary:
      'Preparation timeline for Google Summer of Code 2027 ahead of official mentor organization announcement.',
    location: 'Remote (Global)',
    workMode: 'Remote',
    compensation: 'Stipend (PPP adjusted)',
    compensationType: 'Stipend',
    deadline: '2026-12-18',
    deadlineType: 'Historically estimated',
    eligibleStages: ['Second Year', 'Third Year', 'Final Year'],
    eligibleDegrees: ['B.Tech / B.E.', 'B.Sc'],
    eligibleBatches: [2027, 2028],
    maxExperienceMonths: null,
    experienceRequirementStatus: 'unknown',
    requiredSkills: ['Open Source', 'Git'],
    requiredExam: 'None',
    officialUrl: 'https://summerofcode.withgoogle.com/',
    sourceType: 'Official source',
    sourceName: 'Google Summer of Code Homepage',
    lastChecked: REFERENCE_NOW,
    verificationStatus: 'needs_review',
    status: 'pending_review',
    lifecycleState: 'needs_review',
    createdBy: 'legacy-seed-uid',
  };

  const fosseeExpiredRolling: Record<string, unknown> = {
    id: 'opp-iitb-fossee-2026',
    title: 'IIT Bombay FOSSEE Semester-Long Internship 2026',
    organization: 'IIT Bombay FOSSEE',
    category: 'Research',
    classification: 'Academic Open Source Internship',
    summary:
      'FOSSEE semester-long open-source scientific computing internship at IIT Bombay.',
    location: 'Mumbai / Remote',
    workMode: 'Remote',
    compensation: 'Honorarium + Certificate',
    compensationType: 'Stipend',
    deadline: '2026-11-28',
    deadlineType: 'Rolling applications',
    eligibleStages: ['Second Year', 'Third Year', 'Final Year'],
    eligibleDegrees: ['B.Tech / B.E.'],
    eligibleBatches: [2026, 2027],
    maxExperienceMonths: null,
    experienceRequirementStatus: 'unknown',
    requiredSkills: ['Python', 'Scilab'],
    requiredExam: 'None',
    officialUrl: 'https://fossee.in/fellowship/2026',
    sourceType: 'Official source',
    sourceName: 'IIT Bombay FOSSEE Portal',
    lastChecked: REFERENCE_NOW,
    verificationStatus: 'needs_review',
    status: 'pending_review',
    lifecycleState: 'needs_review',
    createdBy: 'legacy-seed-uid',
  };

  const jpmForageGeneric: Record<string, unknown> = {
    id: 'opp-jpmorgan-virtual-sim',
    title: 'JPMorgan Chase Software Engineering Virtual Experience',
    organization: 'JPMorgan Chase & Co.',
    category: 'Competitions',
    classification: 'Virtual Job Simulation',
    summary:
      'Self-paced virtual software engineering task simulation hosted on Forage.',
    location: 'Remote',
    workMode: 'Remote',
    compensation: 'Unpaid / Certificate',
    compensationType: 'Unpaid / Academic',
    deadline: 'Unspecified',
    deadlineType: 'Deadline unspecified',
    availabilityStatus: 'open_deadline_unspecified',
    eligibleStages: ['First Year', 'Second Year', 'Third Year', 'Final Year'],
    eligibleDegrees: ['B.Tech / B.E.'],
    eligibleBatches: [2027, 2028],
    maxExperienceMonths: null,
    experienceRequirementStatus: 'unknown',
    requiredSkills: ['Python', 'React'],
    requiredExam: 'None',
    officialUrl: 'https://www.theforage.com/simulations',
    sourceType: 'Trusted third-party source',
    sourceName: 'Forage Simulations Directory',
    lastChecked: REFERENCE_NOW,
    verificationStatus: 'needs_review',
    status: 'pending_review',
    lifecycleState: 'needs_review',
    createdBy: 'legacy-seed-uid',
  };

  return {
    'opp-jncasr-srfp-2027': liveJncasr,
    'opp-gsoc-2027-prep': gsocPrep,
    'opp-iitb-fossee-2026': fosseeExpiredRolling,
    'opp-jpmorgan-virtual-sim': jpmForageGeneric,
  };
}

describe('C02.03A.02 — Pending Catalogue Disappearance Root-Cause Fix & Recovery Suite', () => {
  it('accepts nullable optional fields, all new C02.03A.01 enums, and Firestore Timestamps without weakening public gates', () => {
    const baseValid: Record<string, unknown> = {
      id: 'opp-compat-roundtrip-check',
      title: 'Software Engineer, New Grad',
      organization: 'Stripe',
      category: 'Jobs',
      classification: 'New Grad Role',
      summary: 'Full-time new grad engineering role in Bengaluru with clean optional nulls.',
      location: 'Bengaluru, Karnataka',
      workMode: 'Hybrid',
      compensation: 'Not disclosed',
      compensationType: 'Salary',
      deadline: 'Unspecified',
      deadlineExactAt: null,
      deadlineType: 'Deadline unspecified',
      availabilityStatus: null,
      applicationCycleType: null,
      experienceRequirementStatus: null,
      unknownEligibilityFields: null,
      canonicalUrl: null,
      applicationUrl: null,
      assessmentDate: null,
      applicationFee: null,
      applicationInstructions: 'Step 1: Apply online.\nStep 2: Complete assessment.',
      importantDates: null,
      eligibleStages: ['Final Year'],
      eligibleDegrees: ['B.Tech / B.E.'],
      eligibleBatches: [2027],
      requiredSkills: ['TypeScript'],
      requiredExam: 'None',
      officialUrl: 'https://stripe.com/jobs/search?gh_jid=8130876',
      sourceType: 'Official source',
      sourceName: 'Stripe Greenhouse',
      // Firestore Timestamp-like object
      lastChecked: { toDate: () => new Date('2026-12-15T08:00:00Z') },
      status: 'pending_review',
      lifecycleState: 'needs_review',
      // maxExperienceMonths intentionally omitted (undefined)
    };

    const diag = parseCatalogueRecordWithDiagnostics(
      'opp-compat-roundtrip-check',
      baseValid,
      { allowDraftStatus: true }
    );
    expect(diag.errors).toEqual([]);
    expect(diag.record).not.toBeNull();
    expect(diag.record!.deadlineExactAt).toBeUndefined();
    expect(diag.record!.availabilityStatus).toBeUndefined();
    expect(diag.record!.applicationCycleType).toBeUndefined();
    expect(diag.record!.maxExperienceMonths).toBeNull(); // normalized safely to null, NEVER 0
    expect(diag.record!.lastChecked).toBe('2026-12-15T08:00:00.000Z');
    expect(diag.repairableIssues.some((i) => i.field === 'deadlineExactAt')).toBe(true);
    expect(diag.repairableIssues.some((i) => i.field === 'maxExperienceMonths')).toBe(true);
    expect(diag.repairableIssues.some((i) => i.field === 'lastChecked')).toBe(true);

    // Confirm EVERY newly introduced deadlineType, availabilityStatus, and applicationCycleType round-trips
    for (const dt of ALLOWED_DEADLINE_TYPES) {
      const r = readCatalogueRecord('opp-enum-dt', { ...baseValid, deadlineType: dt }, { allowDraftStatus: true });
      expect(r?.deadlineType).toBe(dt);
    }
    for (const av of ALLOWED_AVAILABILITY_STATUSES) {
      const r = readCatalogueRecord('opp-enum-av', { ...baseValid, availabilityStatus: av }, { allowDraftStatus: true });
      expect(r?.availabilityStatus).toBe(av);
    }
    for (const cyc of ALLOWED_APPLICATION_CYCLE_TYPES) {
      const r = readCatalogueRecord('opp-enum-cyc', { ...baseValid, applicationCycleType: cyc }, { allowDraftStatus: true });
      expect(r?.applicationCycleType).toBe(cyc);
    }

    // Strict public security gates remain enforced
    expect(
      readCatalogueRecord('opp-bad-url', { ...baseValid, officialUrl: 'javascript:alert(1)' })
    ).toBeNull();
    expect(
      readCatalogueRecord('opp-bad-exact', { ...baseValid, deadlineExactAt: 'not-a-timestamp' })
    ).toBeNull();
    expect(
      readCatalogueRecord('opp-bad-exp', { ...baseValid, maxExperienceMonths: -3 })
    ).toBeNull();
    expect(
      readCatalogueRecord('opp-bad-xss', { ...baseValid, applicationFee: '<script>alert(1)</script>' })
    ).toBeNull();
  });

  it('reproduces the full 12-step C02.03A -> C02.03A.01 -> C02.03A.02 recovery workflow on the real 29-candidate dataset + 3 existing pending records', async () => {
    const datasetPath = path.resolve(process.cwd(), 'data/verified-opportunity-candidates-c02-03a.json');
    const rawDataset = fs.readFileSync(datasetPath, 'utf8');
    const parsedDataset = parsePortableCandidatesContent(rawDataset, 'json');
    expect(parsedDataset.parseErrors).toEqual([]);
    expect(parsedDataset.candidates.length).toBe(29);
    const expected29Ids = parsedDataset.candidates.map((c) => String(c.candidate.id));

    // Step 1: Seed 1 live verified opportunity + 3 pre-existing pending records
    const seeded = buildSeedRecords();
    const harness = createPersistentMockFirestore({
      opportunities: seeded,
      publicOpportunities: {
        'opp-jncasr-srfp-2027': seeded['opp-jncasr-srfp-2027'],
      },
      ingestionStagingItems: {},
      adminAuditLogs: {},
    });

    // Step 2: Simulate C02.03A initial bulk import of the 29 candidates (with pre-correction Rolling on ATS)
    const preCorrectionCandidates = parsedDataset.candidates.map(({ index, candidate }) => {
      if (candidate.category === 'Jobs' || candidate.category === 'Internships') {
        return {
          index,
          candidate: {
            ...candidate,
            deadline: 'Rolling',
            deadlineType: 'Rolling applications' as const,
            availabilityStatus: undefined,
          },
        };
      }
      return { index, candidate };
    });

    const importRes = await importPortableCandidatesServer(OWNER_ACTOR, preCorrectionCandidates, {
      db: harness.db,
      mode: 'apply',
      nowIso: REFERENCE_NOW,
      reason: 'Simulated C02.03A initial 29-candidate bulk import',
    });
    expect(importRes.persistedPendingReviewIds.length).toBe(29);
    expect(importRes.persistenceErrors).toEqual([]);
    expect(importRes.autoPublishedCount).toBe(0);

    // Verify 32 pending records exist right after import
    const initialLoad = await loadAdminOpportunityCatalogue(OWNER_ACTOR, {
      db: harness.db,
      referenceDate: REFERENCE_NOW,
    });
    expect(initialLoad.rawPendingReviewCount).toBe(32);
    expect(initialLoad.parsedPendingReviewCount).toBe(32);
    expect(initialLoad.rejectedDocuments).toEqual([]);

    // Step 3: Simulate persisted Firestore schema incompatibilities on existing pending docs
    // (nullable deadlineExactAt/availabilityStatus/applicationCycleType, undefined maxExperienceMonths,
    // Firestore Timestamp lastChecked, missing requiredExam, empty deadline with Deadline unspecified)
    // PLUS 1 genuinely unrepairable corrupt private record (unsafe URL) to prove it is retained privately.
    const oppCol = harness.ensureCol('opportunities');
    const stripeRaw = oppCol.get('opp-stripe-swe-new-grad-blr-2027')!;
    stripeRaw.deadlineExactAt = null;
    stripeRaw.availabilityStatus = null;
    stripeRaw.applicationCycleType = null;
    stripeRaw.canonicalUrl = null;
    stripeRaw.lastChecked = { seconds: Math.floor(Date.parse(REFERENCE_NOW) / 1000), nanoseconds: 0 };

    const rubrikRaw = oppCol.get('opp-rubrik-pm-intern-blr-2027')!;
    delete rubrikRaw.maxExperienceMonths;
    rubrikRaw.deadlineExactAt = null;
    rubrikRaw.requiredExam = '';
    rubrikRaw.deadline = '';
    rubrikRaw.deadlineType = 'Deadline unspecified';

    const corruptPrivateId = 'opp-corrupt-private-unrepairable';
    oppCol.set(corruptPrivateId, {
      id: corruptPrivateId,
      title: 'Corrupt Pending Entry',
      organization: 'Unknown Org',
      category: 'Jobs',
      classification: 'Role',
      summary: 'Record with unsafe URL that cannot be auto-repaired safely.',
      location: 'Remote',
      workMode: 'Remote',
      compensation: 'Unspecified',
      compensationType: 'Salary',
      deadline: 'Unspecified',
      deadlineType: 'Deadline unspecified',
      eligibleStages: [],
      eligibleDegrees: [],
      eligibleBatches: [],
      maxExperienceMonths: null,
      requiredSkills: [],
      requiredExam: 'None',
      officialUrl: 'http://127.0.0.1:8080/internal-admin',
      sourceType: 'Official source',
      sourceName: 'Invalid Source',
      lastChecked: REFERENCE_NOW,
      status: 'pending_review',
      lifecycleState: 'needs_review',
      createdBy: 'secret-submitter-uid',
    });

    // Step 4: Run strictly read-only diagnose-records (confirm 0 writes and zero PII leaks)
    const writesBeforeDiagnose = harness.writeLog.length;
    const diagReport = await diagnoseRawCatalogueRecordsServer(OWNER_ACTOR, {
      db: harness.db,
      expectedCandidateIds: expected29Ids,
      nowIso: REFERENCE_NOW,
    });
    expect(harness.writeLog.length).toBe(writesBeforeDiagnose); // strictly read-only!
    expect(diagReport.readOnly).toBe(true);
    expect(diagReport.opportunities.rawDocumentCount).toBe(34); // 1 live + 3 pre-existing + 29 imported + 1 corrupt
    expect(diagReport.opportunities.rawPendingReviewCount).toBe(33);
    expect(diagReport.opportunities.rejectedDocumentCount).toBe(2); // rubrik (empty deadline) + corruptPrivateId (unsafe URL)
    expect(diagReport.opportunities.rejectedDocumentIds).toContain('opp-rubrik-pm-intern-blr-2027');
    expect(diagReport.opportunities.rejectedDocumentIds).toContain(corruptPrivateId);
    expect(diagReport.opportunities.documentsWithRepairableIssuesCount).toBeGreaterThanOrEqual(1); // stripe nulls + Timestamp
    expect(diagReport.expectedCandidatesCheck.expectedTotalCount).toBe(29);
    expect(diagReport.expectedCandidatesCheck.presentInRawFirestoreCount).toBe(29);
    expect(diagReport.expectedCandidatesCheck.missingFromRawFirestoreCount).toBe(0);
    // Confirm zero PII/credentials leaked in serialized diagnostic report
    const diagSerialized = JSON.stringify(diagReport);
    expect(diagSerialized).not.toContain('secret-submitter-uid');
    expect(diagSerialized).not.toContain('sharshitsingh007@gmail.com');

    // Step 5: Run repair-records in dry-run mode (0 writes)
    const writesBeforeRepairDry = harness.writeLog.length;
    const repairDry = await repairIncompatibleCatalogueRecordsServer(OWNER_ACTOR, {
      db: harness.db,
      mode: 'dry_run',
      nowIso: REFERENCE_NOW,
    });
    expect(harness.writeLog.length).toBe(writesBeforeRepairDry);
    expect(repairDry.mode).toBe('dry_run');
    expect(repairDry.autoPublishedCount).toBe(0);
    expect(repairDry.deletedCount).toBe(0);
    expect(repairDry.repairableCount).toBe(2); // stripe + rubrik
    expect(repairDry.unrepairableRetainedCount).toBe(1); // corruptPrivateId

    const rubrikDry = repairDry.results.find((r) => r.id === 'opp-rubrik-pm-intern-blr-2027');
    expect(rubrikDry?.outcome).toBe('dry_run_would_repair');
    expect(rubrikDry?.fieldDiffs.some((d) => d.field === 'maxExperienceMonths' && d.after === null)).toBe(true);
    expect(rubrikDry?.fieldDiffs.some((d) => d.field === 'deadline' && d.after === 'Unspecified')).toBe(true);

    const corruptDry = repairDry.results.find((r) => r.id === corruptPrivateId);
    expect(corruptDry?.outcome).toBe('unrepairable_retained_privately');
    expect(corruptDry?.remainingErrors.some((e) => e.includes('officialUrl'))).toBe(true);

    // Step 6: Run repair-records with --apply
    const repairApply = await repairIncompatibleCatalogueRecordsServer(OWNER_ACTOR, {
      db: harness.db,
      mode: 'apply',
      nowIso: REFERENCE_NOW,
      reason: 'C02.03A.02 test schema repair',
    });
    expect(repairApply.mode).toBe('apply');
    expect(repairApply.repairedCount).toBe(2);
    expect(repairApply.unrepairableRetainedCount).toBe(1);
    expect(repairApply.autoPublishedCount).toBe(0);
    expect(repairApply.deletedCount).toBe(0);
    // Corrupt doc still exists privately untouched (never deleted!)
    expect(oppCol.has(corruptPrivateId)).toBe(true);
    // Repaired docs preserve pending_review status and have clean schema + audit logs
    expect(oppCol.get('opp-stripe-swe-new-grad-blr-2027')?.status).toBe('pending_review');
    expect('deadlineExactAt' in oppCol.get('opp-stripe-swe-new-grad-blr-2027')!).toBe(false);
    expect(oppCol.get('opp-rubrik-pm-intern-blr-2027')?.maxExperienceMonths).toBeNull();
    expect(oppCol.get('opp-rubrik-pm-intern-blr-2027')?.deadline).toBe('Unspecified');
    expect(harness.ensureCol('publicOpportunities').size).toBe(1); // NEVER auto-published!

    // Remove the synthetic corrupt record before verifying the exact 32-record production count
    oppCol.delete(corruptPrivateId);

    // Step 7: Reload via loadAdminOpportunityCatalogue -> all 32 pending records parse cleanly
    const postRepairLoad = await loadAdminOpportunityCatalogue(OWNER_ACTOR, {
      db: harness.db,
      referenceDate: REFERENCE_NOW,
    });
    expect(postRepairLoad.rawPendingReviewCount).toBe(32);
    expect(postRepairLoad.parsedPendingReviewCount).toBe(32);
    expect(postRepairLoad.rejectedDocuments).toEqual([]);
    expect(postRepairLoad.documentsWithRepairableIssues).toEqual([]);

    // Step 8: Run correct-pending (--apply) using the ACTUAL C02.03A.01 corrected 29-candidate dataset
    const corrDry = await reconcilePendingCandidatesFromDatasetServer(
      OWNER_ACTOR,
      parsedDataset.candidates,
      { db: harness.db, mode: 'dry_run', nowIso: REFERENCE_NOW }
    );
    expect(corrDry.autoPublishedCount).toBe(0);
    expect(corrDry.invalidCount).toBe(0);
    expect(corrDry.skippedCount).toBe(0);
    expect(corrDry.wouldUpdateOrUpdatedCount).toBeGreaterThanOrEqual(13);

    const corrApply = await reconcilePendingCandidatesFromDatasetServer(
      OWNER_ACTOR,
      parsedDataset.candidates,
      {
        db: harness.db,
        mode: 'apply',
        nowIso: REFERENCE_NOW,
        reason: 'C02.03A.02 full round-trip dataset correction test',
      }
    );
    expect(corrApply.invalidCount).toBe(0);
    expect(corrApply.skippedCount).toBe(0);
    expect(corrApply.autoPublishedCount).toBe(0);

    // Reload after correct-pending --apply -> STILL 32 pending records (ZERO disappearance!)
    const postCorrectLoad = await loadAdminOpportunityCatalogue(OWNER_ACTOR, {
      db: harness.db,
      referenceDate: REFERENCE_NOW,
    });
    expect(postCorrectLoad.rawPendingReviewCount).toBe(32);
    expect(postCorrectLoad.parsedPendingReviewCount).toBe(32);
    expect(postCorrectLoad.rejectedDocuments).toEqual([]);

    // Step 9: Run revalidate-evidence on all 32 pending records (dry-run and apply)
    const mockFetcher: RevalidationFetcherFn = async (url) => {
      if (url.includes('boards-api.greenhouse.io')) {
        return {
          ok: true,
          statusCode: 200,
          initialUrl: url,
          finalUrl: url,
          headers: { 'content-type': 'application/json' },
          bodyText: JSON.stringify({
            title: 'Software Engineer Role',
            content: '<p>We are hiring in Bengaluru, India.</p>',
          }),
        };
      }
      if (url.includes('api.lever.co')) {
        return {
          ok: true,
          statusCode: 200,
          initialUrl: url,
          finalUrl: url,
          headers: { 'content-type': 'application/json' },
          bodyText: JSON.stringify({
            text: 'Early Career Role',
            descriptionPlain: 'Applications are open for India graduates.',
          }),
        };
      }
      if (url.endsWith('.pdf')) {
        return {
          ok: true,
          statusCode: 206,
          initialUrl: url,
          finalUrl: url,
          headers: { 'content-type': 'application/pdf' },
          bodyText: '%PDF-1.7 mock specification',
        };
      }
      return {
        ok: true,
        statusCode: 200,
        initialUrl: url,
        finalUrl: url,
        headers: { 'content-type': 'text/html' },
        bodyText: '<html><body>Official portal listing</body></html>',
      };
    };

    const revalApply = await revalidateCatalogueEvidenceServer(OWNER_ACTOR, {
      db: harness.db,
      scope: 'pending',
      mode: 'apply',
      maxRecords: 50,
      nowIso: REFERENCE_NOW,
      fetcher: mockFetcher,
      respectRobotsTxt: false,
    });
    expect(revalApply.diagnosticStatus).toBe('ok');
    expect(revalApply.totalEvaluated).toBe(32);
    expect(revalApply.autoPublishedCount).toBe(0);
    expect(revalApply.catalogueDiagnostics.rejectedDocumentsCount).toBe(0);

    // Reload after revalidate-evidence --apply -> STILL 32 pending records!
    const postRevalLoad = await loadAdminOpportunityCatalogue(OWNER_ACTOR, {
      db: harness.db,
      referenceDate: REFERENCE_NOW,
    });
    expect(postRevalLoad.parsedPendingReviewCount).toBe(32);
    expect(postRevalLoad.rejectedDocuments).toEqual([]);

    // Step 10: Run review-candidates -> confirm 32 entries, 26 ready_for_approval, 6 blocked!
    const reviewReport = buildBulkReviewReport({
      pendingOpportunities: postRevalLoad.opportunities.filter((o) => o.status === 'pending_review'),
      pendingStagingItems: [],
      publishedOpportunities: postRevalLoad.opportunities.filter((o) => o.status === 'published'),
      referenceNowIso: REFERENCE_NOW,
    });
    expect(reviewReport.totalPendingCandidates).toBe(32);
    expect(reviewReport.approvalManifestTemplate.entries.length).toBe(32);
    expect(reviewReport.approvalManifestTemplate.entries.every((e) => e.approved === false)).toBe(true);
    expect(reviewReport.readyForApprovalCount).toBe(26);

    const blockedIds = [
      'opp-gsoc-2027-prep',
      'opp-iitb-fossee-2026',
      'opp-jpmorgan-virtual-sim',
      'opp-nsp-depwd-top-class-disabilities-2026-27',
      'opp-nsp-pm-usp-sss-jkl-2026-27',
      'opp-nsp-mnre-nref-fellowship-2026-27',
    ];
    for (const blockedId of blockedIds) {
      const item = reviewReport.items.find((it) => it.candidateId === blockedId);
      expect(item).toBeDefined();
      expect(item!.reviewStatus).not.toBe('ready_for_approval');
    }

    // Step 11: Public catalogue verification boundary remains strictly enforced (only 1 live verified opp)
    const publicCatalogue = await loadPublishedOpportunityCatalogue({
      db: harness.db,
      strictVerifiedOnly: true,
      excludeExpired: true,
      referenceDate: REFERENCE_NOW,
    });
    expect(publicCatalogue.length).toBe(1);
    expect(publicCatalogue[0].id).toBe('opp-jncasr-srfp-2027');
  });

  it('distinguishes genuinely empty collection, no matching statuses, and parser incompatibility clearly', async () => {
    // Case A: Genuinely empty Firestore collection
    const emptyHarness = createPersistentMockFirestore({
      opportunities: {},
      publicOpportunities: {},
      ingestionStagingItems: {},
    });
    const emptyDiag = await diagnoseRawCatalogueRecordsServer(OWNER_ACTOR, {
      db: emptyHarness.db,
      nowIso: REFERENCE_NOW,
    });
    expect(emptyDiag.diagnosticStatus).toBe('genuinely_empty_collection');

    const emptyReval = await revalidateCatalogueEvidenceServer(OWNER_ACTOR, {
      db: emptyHarness.db,
      scope: 'pending',
      mode: 'dry_run',
      nowIso: REFERENCE_NOW,
    });
    expect(emptyReval.diagnosticStatus).toBe('genuinely_empty_collection');
    expect(emptyReval.catalogueDiagnostics.warnings.length).toBeGreaterThan(0);

    // Case B: Valid docs exist, but 0 have pending_review status
    const seeded = buildSeedRecords();
    const publishedOnlyHarness = createPersistentMockFirestore({
      opportunities: { 'opp-jncasr-srfp-2027': seeded['opp-jncasr-srfp-2027'] },
      publicOpportunities: { 'opp-jncasr-srfp-2027': seeded['opp-jncasr-srfp-2027'] },
      ingestionStagingItems: {},
    });
    const noPendingReval = await revalidateCatalogueEvidenceServer(OWNER_ACTOR, {
      db: publishedOnlyHarness.db,
      scope: 'pending',
      mode: 'dry_run',
      nowIso: REFERENCE_NOW,
    });
    expect(noPendingReval.diagnosticStatus).toBe('no_matching_statuses');
    expect(noPendingReval.catalogueDiagnostics.rawOpportunityCount).toBe(1);
    expect(noPendingReval.catalogueDiagnostics.rawPendingReviewCount).toBe(0);

    // Case C: Raw Firestore HAS pending_review documents, but ALL fail readCatalogueRecord
    const brokenPendingHarness = createPersistentMockFirestore({
      opportunities: {
        'opp-broken-pending-1': {
          ...seeded['opp-gsoc-2027-prep'],
          deadlineExactAt: 'invalid-timestamp-format',
        },
      },
      publicOpportunities: {},
      ingestionStagingItems: {},
    });
    const incompatReval = await revalidateCatalogueEvidenceServer(OWNER_ACTOR, {
      db: brokenPendingHarness.db,
      scope: 'pending',
      mode: 'dry_run',
      nowIso: REFERENCE_NOW,
    });
    expect(incompatReval.diagnosticStatus).toBe('parser_incompatibility');
    expect(incompatReval.catalogueDiagnostics.rawPendingReviewCount).toBe(1);
    expect(incompatReval.catalogueDiagnostics.parsedPendingReviewCount).toBe(0);
    expect(incompatReval.catalogueDiagnostics.rejectedDocumentsCount).toBe(1);
    expect(incompatReval.catalogueDiagnostics.rejectedDocuments[0].reasons[0]).toContain(
      'deadlineExactAt'
    );
  });

  it('guarantees upsertAdminOpportunityServer round-trips nullable inputs cleanly without persisting incompatible nulls', async () => {
    const harness = createPersistentMockFirestore({
      opportunities: {},
      publicOpportunities: {},
      adminAuditLogs: {},
    });

    const upsertRes = await upsertAdminOpportunityServer(
      OWNER_ACTOR,
      {
        id: 'opp-upsert-null-roundtrip',
        title: 'Associate Software Engineer',
        organization: 'Acme India',
        category: 'Jobs',
        classification: 'Entry-Level Engineering Role',
        summary: 'Verified entry-level software engineering role with nullable optional fields.',
        location: 'Bengaluru, Karnataka',
        workMode: 'Hybrid',
        compensation: 'Not disclosed',
        compensationType: 'Salary',
        deadline: 'Unspecified',
        deadlineExactAt: null,
        deadlineType: 'Deadline unspecified',
        availabilityStatus: 'open_deadline_unspecified',
        applicationCycleType: null,
        eligibleStages: ['Final Year'],
        eligibleDegrees: null,
        eligibleBatches: null,
        maxExperienceMonths: null,
        experienceRequirementStatus: null,
        unknownEligibilityFields: null,
        requiredSkills: null,
        requiredExam: 'None',
        officialUrl: 'https://boards.greenhouse.io/acme/jobs/123456',
        applicationUrl: null,
        canonicalUrl: null,
        sourceType: 'Official source',
        sourceName: 'Acme Greenhouse Board',
        targetStatus: 'pending_review',
        verificationStatus: 'needs_review',
      },
      { db: harness.db, nowIso: REFERENCE_NOW }
    );

    expect(upsertRes.opportunity.id).toBe('opp-upsert-null-roundtrip');
    const persisted = harness.ensureCol('opportunities').get('opp-upsert-null-roundtrip')!;
    expect('deadlineExactAt' in persisted).toBe(false);
    expect('applicationCycleType' in persisted).toBe(false);
    expect('applicationUrl' in persisted).toBe(false);
    expect('canonicalUrl' in persisted).toBe(false);
    expect(persisted.maxExperienceMonths).toBeNull();

    const parsed = parseCatalogueRecordWithDiagnostics(
      'opp-upsert-null-roundtrip',
      persisted,
      { allowDraftStatus: true }
    );
    expect(parsed.errors).toEqual([]);
    expect(parsed.repairableIssues).toEqual([]);
    expect(parsed.record?.status).toBe('pending_review');
  });

  it('registers diagnose-records and repair-records in CLI operations and parses flags safely', () => {
    expect(SUPPORTED_CLI_OPERATIONS).toContain('diagnose-records');
    expect(SUPPORTED_CLI_OPERATIONS).toContain('repair-records');

    const diagArgs = parseCatalogueCliArgs([
      'diagnose-records',
      '--email=sharshitsingh007@gmail.com',
      '--out=tmp-diag.json',
    ]);
    expect(diagArgs.operation).toBe('diagnose-records');
    expect(diagArgs.email).toBe('sharshitsingh007@gmail.com');
    expect(diagArgs.out).toBe('tmp-diag.json');
    expect(diagArgs.apply).toBe(false);

    const repairArgs = parseCatalogueCliArgs([
      'repair-records',
      '--email=sharshitsingh007@gmail.com',
      '--ids=opp-a,opp-b',
      '--apply',
      '--reason=Schema repair',
    ]);
    expect(repairArgs.operation).toBe('repair-records');
    expect(repairArgs.ids).toEqual(['opp-a', 'opp-b']);
    expect(repairArgs.apply).toBe(true);
    expect(repairArgs.reason).toBe('Schema repair');
  });
});
