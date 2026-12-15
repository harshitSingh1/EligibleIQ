import { describe, expect, it } from 'bun:test';
import type { Firestore } from 'firebase-admin/firestore';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import {
  getDeadlineMetrics,
  getOpportunityDeadlineEndMs,
  isExplicitRollingDeadline,
  isOpportunityDeadlineExpired,
} from '@/lib/opportunities-data';
import {
  buildLegacyReconciliationPlan,
  isActionablePublicRecord,
  isLivePublicRecord,
  readCatalogueRecord,
} from '@/lib/catalogue/records';
import {
  loadPublishedOpportunityCatalogue,
  reconcileLegacyCatalogueServer,
} from '@/lib/catalogue/server';
import { queryPublicOpportunities } from '@/lib/backend/services/domain-services';
import {
  filterPublicPublishedOpportunities,
  type AdminActorIdentity,
} from '@/lib/admin/admin-engine';
import { computeAuthoritativeCatalogueHealth } from '@/lib/admin/admin-overview';
import {
  onboardMasterCandidatesBatchDurableServer,
  previewMasterSourceBatchOnboardingServer,
} from '@/lib/ingestion/durable-source-governance';
import {
  MASTER_SOURCE_CANDIDATES,
  getMasterSourceCandidateById,
} from '@/lib/ingestion/master-source-library';
import { runDurableIngestionBatch } from '@/lib/ingestion/durable-ingestion-orchestrator';
import { upsertSourceInFirestore } from '@/lib/ingestion/durable-firestore-store';
import {
  onboardCanonicalExamsBatchServer,
  onboardCanonicalProgramsBatchServer,
} from '@/lib/programs-exams/server';
import { EXAM_PASSPORT_PRESETS } from '@/lib/passport/exam-passport';

function makeSuperAdmin(overrides: Partial<VerifiedServerIdentity> = {}): VerifiedServerIdentity {
  return {
    uid: 'uid-super-admin-1',
    email: 'owner@eligibleiq.in',
    emailVerified: true,
    displayName: 'EligibleIQ Owner',
    provider: 'firebase',
    authMethod: 'google',
    adminRole: 'super_admin',
    adminPermissions: [
      'view_admin_dashboard',
      'view_opportunities_cms',
      'create_opportunity',
      'edit_opportunity',
      'publish_opportunity',
      'approve_reject_opportunity',
      'archive_expire_opportunity',
      'manage_sources',
      'manage_taxonomy',
    ],
    issuedAtSec: 1700000000,
    expiresAtSec: 1999999999,
    tokenHash: 'tok-super-hash',
    roleStorageAvailable: true,
    ...overrides,
  };
}

function makeAdminActor(): AdminActorIdentity {
  return {
    uid: 'uid-super-admin-1',
    email: 'owner@eligibleiq.in',
    displayName: 'EligibleIQ Owner',
    emailVerified: true,
    role: 'super_admin',
  };
}

function makeVerifiedOppPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: 'JNCASR Summer Research Fellowship Programme 2027',
    organization: 'JNCASR',
    category: 'Research',
    classification: 'Fellowship',
    summary: 'Verified research fellowship program for undergraduate and postgraduate students.',
    location: 'Bengaluru',
    workMode: 'On-site',
    compensation: 'INR 10,000 / month',
    compensationType: 'Stipend',
    deadline: '2027-06-30',
    deadlineType: 'Officially announced',
    eligibleStages: ['Second Year', 'Third Year', 'Final Year'],
    eligibleDegrees: ['B.Tech', 'B.Sc', 'M.Sc'],
    eligibleBatches: [2027, 2028],
    maxExperienceMonths: 12,
    requiredSkills: ['Research'],
    requiredExam: 'None',
    officialUrl: 'https://www.jncasr.ac.in/academic/fellowships/summer-research-fellowship-programme',
    applicationUrl: 'https://www.jncasr.ac.in/academic/fellowships/summer-research-fellowship-programme',
    sourceType: 'Official source',
    sourceName: 'JNCASR Official Portal',
    lastChecked: '2026-12-10T09:00:00.000Z',
    status: 'published',
    lifecycleState: 'published',
    verificationStatus: 'officially_verified',
    lastVerifiedAt: '2026-12-10T09:00:00.000Z',
    verifiedBy: 'uid-super-admin-1',
    verificationMethod: 'official_portal_check',
    verificationNotes: 'Verified directly on jncasr.ac.in official notice.',
    primarySourceId: 'src-jncasr-official',
    createdBy: 'uid-super-admin-1',
    ...overrides,
  };
}

function createFullMockFirestore(
  initialEntries: Array<[string, Record<string, unknown>]> = []
) {
  const store = new Map<string, Record<string, unknown>>(
    initialEntries.map(([k, v]) => [k, structuredClone(v)])
  );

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
      empty: entries.length === 0,
      size: entries.length,
      docs: entries.map(([k, v]) => ({
        id: k.slice(colName.length + 1),
        exists: true,
        ref: { path: k, id: k.slice(colName.length + 1) },
        data: () => structuredClone(v),
      })),
    };
  };

  const makeQuery = (
    colName: string,
    filterFn?: (d: Record<string, unknown>) => boolean,
    max?: number
  ) => {
    const q = {
      __colName: colName,
      __filterFn: filterFn,
      __max: max,
      where: (field: string, op: string, value: unknown) =>
        makeQuery(
          colName,
          (d) => {
            const base = filterFn ? filterFn(d) : true;
            if (!base) return false;
            if (op === '==') return d[field] === value;
            if (op === 'in' && Array.isArray(value)) return value.includes(d[field]);
            return true;
          },
          max
        ),
      orderBy: (_field: string, _dir?: string) => makeQuery(colName, filterFn, max),
      limit: (n: number) => makeQuery(colName, filterFn, n),
      get: async () => makeSnap(colName, filterFn, max),
    };
    return q;
  };

  const makeDocRef = (colName: string, id: string) => {
    const path = `${colName}/${id}`;
    return {
      path,
      id,
      get: async () => {
        const val = store.get(path);
        return {
          id,
          exists: val !== undefined,
          ref: { path, id },
          data: () => (val ? structuredClone(val) : undefined),
        };
      },
      set: async (data: Record<string, unknown>, opts?: { merge?: boolean }) => {
        if (opts?.merge) {
          const prev = store.get(path) ?? {};
          store.set(path, { ...prev, ...structuredClone(data) });
        } else {
          store.set(path, structuredClone(data));
        }
      },
      create: async (data: Record<string, unknown>) => {
        if (store.has(path)) {
          throw new Error(`Document already exists: ${path}`);
        }
        store.set(path, structuredClone(data));
      },
      update: async (data: Record<string, unknown>) => {
        const prev = store.get(path);
        if (!prev) throw new Error(`Document not found: ${path}`);
        store.set(path, { ...prev, ...structuredClone(data) });
      },
      delete: async () => {
        store.delete(path);
      },
    };
  };

  const db = {
    collection: (colName: string) => ({
      __colName: colName,
      doc: (id: string) => makeDocRef(colName, id),
      where: (field: string, op: string, value: unknown) =>
        makeQuery(colName).where(field, op, value),
      orderBy: (field: string, dir?: string) => makeQuery(colName).orderBy(field, dir),
      limit: (n: number) => makeQuery(colName, undefined, n),
      get: async () => makeSnap(colName),
    }),
    runTransaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      const staged: Array<
        | { type: 'set'; path: string; data: Record<string, unknown>; merge: boolean }
        | { type: 'create'; path: string; data: Record<string, unknown> }
        | { type: 'delete'; path: string }
      > = [];

      const tx = {
        get: async (refOrQuery: {
          path?: string;
          __colName?: string;
          __filterFn?: (d: Record<string, unknown>) => boolean;
          __max?: number;
        }) => {
          if (refOrQuery.__colName) {
            return makeSnap(
              refOrQuery.__colName,
              refOrQuery.__filterFn,
              refOrQuery.__max
            );
          }
          const path = refOrQuery.path || '';
          const val = store.get(path);
          return {
            id: path.split('/').pop() || '',
            exists: val !== undefined,
            data: () => (val ? structuredClone(val) : undefined),
          };
        },
        set: (
          ref: { path: string },
          data: Record<string, unknown>,
          opts?: { merge?: boolean }
        ) => {
          staged.push({
            type: 'set',
            path: ref.path,
            data: structuredClone(data),
            merge: Boolean(opts?.merge),
          });
        },
        create: (ref: { path: string }, data: Record<string, unknown>) => {
          if (store.has(ref.path)) {
            throw new Error(`Document already exists: ${ref.path}`);
          }
          staged.push({
            type: 'create',
            path: ref.path,
            data: structuredClone(data),
          });
        },
        delete: (ref: { path: string }) => {
          staged.push({ type: 'delete', path: ref.path });
        },
      };

      const res = await fn(tx);
      for (const op of staged) {
        if (op.type === 'delete') {
          store.delete(op.path);
        } else if (op.type === 'set' && op.merge) {
          const prev = store.get(op.path) ?? {};
          store.set(op.path, { ...prev, ...op.data });
        } else {
          store.set(op.path, op.data);
        }
      }
      return res;
    },
  } as unknown as Firestore;

  return { db, store };
}

describe('C02.02A.02 — Live Catalogue Reconciliation & Source Activation', () => {
  it('1. Enforces strict public verification boundary and excludes demo, unverified, quarantined, unsafe URL, and expired records', async () => {
    const referenceDate = new Date('2026-12-14T12:00:00+05:30');
    const { db } = createFullMockFirestore([
      ['opportunities/opp-valid', makeVerifiedOppPayload({ deadline: '2027-03-15' })],
      [
        'opportunities/opp-legacy-unverified',
        makeVerifiedOppPayload({
          title: 'Legacy Unverified Listing',
          lastVerifiedAt: '',
          verifiedBy: '',
          verificationMethod: '',
          verificationNotes: '',
          deadline: '2027-04-01',
        }),
      ],
      [
        'opportunities/opp-expired-verified',
        makeVerifiedOppPayload({
          title: 'Expired Verified Listing',
          deadline: '2026-12-13',
        }),
      ],
      [
        'opportunities/opp-demo',
        makeVerifiedOppPayload({ title: 'Demo Record', isDemoData: true }),
      ],
      [
        'opportunities/opp-quarantined',
        makeVerifiedOppPayload({ title: 'Quarantined Record', quarantinedForReview: true }),
      ],
      [
        'opportunities/opp-unsafe-url',
        makeVerifiedOppPayload({
          title: 'Unsafe URL Record',
          applicationUrl: 'javascript:alert(1)',
        }),
      ],
    ]);

    // loadPublishedOpportunityCatalogue defaults to strictVerifiedOnly=true and excludeExpired=true
    const liveRecords = await loadPublishedOpportunityCatalogue({
      db,
      referenceDate,
    });
    expect(liveRecords.map((r) => r.id)).toEqual(['opp-valid']);

    // queryPublicOpportunities enforces verifiedOnly + IST deadline expiry even if unverified records were passed in
    const allParsed = [
      readCatalogueRecord('opp-valid', makeVerifiedOppPayload({ deadline: '2027-03-15' }))!,
      readCatalogueRecord(
        'opp-legacy-unverified',
        makeVerifiedOppPayload({
          lastVerifiedAt: '',
          verifiedBy: '',
          verificationMethod: '',
          verificationNotes: '',
        })
      )!,
      readCatalogueRecord(
        'opp-expired-verified',
        makeVerifiedOppPayload({ deadline: '2026-12-13' })
      )!,
      readCatalogueRecord('opp-demo', makeVerifiedOppPayload({ isDemoData: true }))!,
    ];

    const queried = queryPublicOpportunities(
      {
        verifiedOnly: true,
        excludeExpired: true,
      },
      allParsed,
      referenceDate.getTime()
    );
    expect(queried.opportunities.map((r) => r.id)).toEqual(['opp-valid']);

    // filterPublicPublishedOpportunities also enforces strict verification + IST actionability
    const clientFiltered = filterPublicPublishedOpportunities(allParsed);
    expect(clientFiltered.map((r) => r.id)).toEqual(['opp-valid']);

    // isLivePublicRecord itself rejects legacy unverified records without evidence
    expect(isLivePublicRecord(allParsed[1])).toBe(false);
    expect(isActionablePublicRecord(allParsed[2], referenceDate)).toBe(false);
  });

  it('2. Handles IST deadlines accurately and never infers rolling availability from missing deadline strings', () => {
    const deadlineEnd = getOpportunityDeadlineEndMs('2026-12-14');
    expect(deadlineEnd).toBe(Date.parse('2026-12-14T23:59:59.999+05:30'));

    // Still open at 23:58 IST on deadline day
    const beforeMidnightIst = new Date('2026-12-14T23:58:00+05:30');
    expect(
      isOpportunityDeadlineExpired({ deadline: '2026-12-14', deadlineType: 'Officially announced' }, beforeMidnightIst)
    ).toBe(false);

    // Expired at 00:00:01 IST the next day
    const afterMidnightIst = new Date('2026-12-15T00:00:01+05:30');
    expect(
      isOpportunityDeadlineExpired({ deadline: '2026-12-14', deadlineType: 'Officially announced' }, afterMidnightIst)
    ).toBe(true);

    // Missing or empty deadline MUST NOT infer rolling
    expect(isExplicitRollingDeadline('')).toBe(false);
    expect(isExplicitRollingDeadline('   ')).toBe(false);
    const missingMetrics = getDeadlineMetrics('', beforeMidnightIst);
    expect(missingMetrics.isRolling).toBe(false);
    expect(missingMetrics.isMissingDeadline).toBe(true);
    expect(missingMetrics.label).toBe('Deadline unspecified');

    // Explicit rolling wording remains recognized
    expect(isExplicitRollingDeadline('Rolling applications')).toBe(true);
    const rollingMetrics = getDeadlineMetrics('Rolling applications', beforeMidnightIst);
    expect(rollingMetrics.isRolling).toBe(true);
    expect(rollingMetrics.isMissingDeadline).toBe(false);
  });

  it('3. Reconciles 12 legacy records non-destructively (dry-run zero writes, apply expires/quarantines & cleans stale projections)', async () => {
    const referenceDate = new Date('2026-12-14T15:00:00+05:30');
    const entries: Array<[string, Record<string, unknown>]> = [
      // 1 valid verified open opportunity (matches live baseline)
      ['opportunities/opp-valid-1', makeVerifiedOppPayload({ deadline: '2027-03-31' })],
      ['publicOpportunities/opp-valid-1', makeVerifiedOppPayload({ deadline: '2027-03-31' })],
      // 2 open unverified legacy records (no verification evidence)
      [
        'opportunities/opp-legacy-open-1',
        makeVerifiedOppPayload({
          title: 'Legacy Open 1',
          deadline: '2027-05-01',
          lastVerifiedAt: '',
          verifiedBy: '',
          verificationMethod: '',
          verificationNotes: '',
        }),
      ],
      [
        'opportunities/opp-legacy-open-2',
        makeVerifiedOppPayload({
          title: 'Legacy Open 2',
          deadline: '2027-05-15',
          lastVerifiedAt: '',
          verifiedBy: '',
          verificationMethod: '',
          verificationNotes: '',
        }),
      ],
      // Stale public projection for an unverified legacy record
      [
        'publicOpportunities/opp-legacy-open-1',
        makeVerifiedOppPayload({ title: 'Legacy Open 1' }),
      ],
    ];

    // 9 past-deadline unverified legacy records (total = 12)
    for (let i = 1; i <= 9; i++) {
      entries.push([
        `opportunities/opp-legacy-past-${i}`,
        makeVerifiedOppPayload({
          title: `Legacy Past ${i}`,
          deadline: '2026-11-01',
          lastVerifiedAt: '',
          verifiedBy: '',
          verificationMethod: '',
          verificationNotes: '',
        }),
      ]);
    }

    const { db, store } = createFullMockFirestore(entries);
    const actor = makeSuperAdmin();

    // Dry run performs ZERO writes
    const snapshotBeforeDryRun = new Map(store);
    const dryRunResult = await reconcileLegacyCatalogueServer(
      actor,
      { mode: 'dry_run' },
      { db, nowIso: referenceDate.toISOString() }
    );
    expect(dryRunResult.mode).toBe('dry_run');
    // Dry-run projects planned transitions while leaving Firestore completely untouched
    expect(dryRunResult.summary.expiredCount).toBe(9);
    expect(dryRunResult.summary.quarantinedCount).toBe(2);
    expect(dryRunResult.planBefore.totalEvaluated).toBe(12);
    expect(dryRunResult.planBefore.counts.verified_live).toBe(1);
    expect(dryRunResult.planBefore.expiredCandidateIds.length).toBe(9);
    expect(dryRunResult.planBefore.staleProjectionIds).toEqual(['opp-legacy-open-1']);
    expect(store.size).toBe(snapshotBeforeDryRun.size);
    expect(store.get('opportunities/opp-legacy-past-1')?.status).toBe('published');
    expect(store.has('publicOpportunities/opp-legacy-open-1')).toBe(true);

    // Apply reconciles all 11 legacy records non-destructively
    const applyResult = await reconcileLegacyCatalogueServer(
      actor,
      { mode: 'apply', reason: 'C02.02A.02 reconciliation' },
      { db, nowIso: referenceDate.toISOString() }
    );

    expect(applyResult.mode).toBe('apply');
    expect(applyResult.summary.expiredCount).toBe(9);
    expect(applyResult.summary.quarantinedCount).toBe(2);
    expect(applyResult.summary.failedCount).toBe(0);

    // Never deletes canonical /opportunities documents (all 12 remain)
    const canonicalCountAfter = Array.from(store.keys()).filter((k) =>
      k.startsWith('opportunities/')
    ).length;
    expect(canonicalCountAfter).toBe(12);

    // Public projections now contain ONLY the 1 valid verified open opportunity
    const publicProjKeys = Array.from(store.keys()).filter((k) =>
      k.startsWith('publicOpportunities/')
    );
    expect(publicProjKeys).toEqual(['publicOpportunities/opp-valid-1']);

    // Never fabricates verification evidence on reconciled legacy records
    const quarantinedDoc = store.get('opportunities/opp-legacy-open-1')!;
    expect(quarantinedDoc.quarantinedForReview).toBe(true);
    expect(quarantinedDoc.lastVerifiedAt).toBe('');
    expect(quarantinedDoc.verificationStatus).not.toBe('officially_verified');

    const expiredDoc = store.get('opportunities/opp-legacy-past-1')!;
    expect(expiredDoc.status).toBe('expired');
    expect(expiredDoc.lifecycleState).toBe('expired');

    // Audit logs recorded
    const auditLogs = Array.from(store.keys()).filter((k) => k.startsWith('adminAuditLogs/'));
    expect(auditLogs.length).toBeGreaterThanOrEqual(11);
  });

  it('4. Computes truthful Admin Overview counts and reports unavailable (never 0) when Firestore queries fail', () => {
    const referenceDate = new Date('2026-12-14T15:00:00+05:30');
    const records = [
      readCatalogueRecord('opp-valid-1', makeVerifiedOppPayload({ deadline: '2027-03-31' }))!,
      readCatalogueRecord(
        'opp-legacy-open-1',
        makeVerifiedOppPayload({
          deadline: '2027-05-01',
          lastVerifiedAt: '',
          verifiedBy: '',
          verificationMethod: '',
          verificationNotes: '',
        })
      )!,
      readCatalogueRecord(
        'opp-legacy-past-1',
        makeVerifiedOppPayload({
          deadline: '2026-11-01',
          lastVerifiedAt: '',
          verifiedBy: '',
          verificationMethod: '',
          verificationNotes: '',
        })
      )!,
    ];

    const plan = buildLegacyReconciliationPlan(records, {
      publicProjectionIds: new Set(['opp-valid-1']),
      referenceDate,
    });

    const health = computeAuthoritativeCatalogueHealth({
      opportunities: records,
      availability: 'available',
      referenceTimeMs: referenceDate.getTime(),
      publicProjectionCount: 1,
      publicProjectionAvailability: 'available',
      publicProjectionInconsistencyCount: plan.staleProjectionIds.length + plan.missingProjectionIds.length,
    });

    expect(health.totalRecords).toBe(3);
    expect(health.publishedCount).toBe(3);
    expect(health.verification.verifiedCount).toBe(1);
    expect(health.actionableVerifiedCount).toBe(1);
    expect(health.pastDeadlinePublishedCount).toBe(1);
    expect(health.missingVerificationEvidenceCount).toBe(2);
    expect(health.publicProjectionCount).toBe(1);
    expect(health.publicProjectionAvailability).toBe('available');
    expect(health.publicProjectionInconsistencyCount).toBe(0);

    // When publicOpportunities query fails, count must be null (never 0)
    const degraded = computeAuthoritativeCatalogueHealth({
      opportunities: records,
      availability: 'available',
      referenceTimeMs: referenceDate.getTime(),
      publicProjectionCount: null,
      publicProjectionAvailability: 'unavailable',
      publicProjectionInconsistencyCount: null,
    });

    expect(degraded.publicProjectionCount).toBeNull();
    expect(degraded.publicProjectionAvailability).toBe('unavailable');
  });

  it('5. Previews and idempotently batch-onboards Master Official Sources strictly in Draft / Pending Verification without approving', async () => {
    const { db, store } = createFullMockFirestore();
    const actor = makeSuperAdmin();
    const sampleIds = MASTER_SOURCE_CANDIDATES.slice(0, 3).map((c) => c.id);

    // Dry-run preview performs zero writes
    const preview = await previewMasterSourceBatchOnboardingServer(
      { candidateIds: sampleIds, submitForVerificationImmediately: false },
      { db }
    );
    expect(preview.totalSelected).toBe(3);
    expect(preview.willCreateCount).toBe(3);
    expect(preview.duplicateSkippedCount).toBe(0);
    expect(store.size).toBe(0);

    // Apply batch onboarding
    const batch1 = await onboardMasterCandidatesBatchDurableServer(
      actor,
      {
        candidateIds: sampleIds,
        submitForVerificationImmediately: false,
      },
      { db }
    );
    expect(batch1.createdCount).toBe(3);
    expect(batch1.skippedDuplicateCount).toBe(0);
    expect(batch1.createdSourceIds.length).toBe(3);
    for (const sourceId of batch1.createdSourceIds) {
      const doc = store.get(`sources/${sourceId}`) as Record<string, unknown>;
      expect(doc).toBeDefined();
      expect(doc.lifecycleState).toBe('Draft');
      expect(doc.permissionStatus).toBe('prohibited_or_unverified');
      expect((doc.connectorConfig as Record<string, unknown>)?.isEnabled).toBe(false);
    }

    // Re-running is idempotent: skips all 3 existing records without overwriting
    const batch2 = await onboardMasterCandidatesBatchDurableServer(
      actor,
      {
        candidateIds: sampleIds,
        submitForVerificationImmediately: true,
      },
      { db }
    );
    expect(batch2.createdCount).toBe(0);
    expect(batch2.skippedDuplicateCount).toBe(3);
  });

  it('6. Idempotently batch-onboards recurring programs and exam definitions as Draft without auto-publishing', async () => {
    const { db } = createFullMockFirestore();
    const actor = makeAdminActor();

    const progBatch1 = await onboardCanonicalProgramsBatchServer({
      actor,
      canonicalSlugs: ['gsoc', 'jncasr-srfp'],
      db,
    });
    expect(progBatch1.createdCount).toBe(2);
    expect(progBatch1.skippedExistingCount).toBe(0);
    expect(progBatch1.createdPrograms.every((p) => p.lifecycleStatus === 'draft')).toBe(true);
    expect(progBatch1.createdPrograms.every((p) => p.cycles.length === 0)).toBe(true);

    const progBatch2 = await onboardCanonicalProgramsBatchServer({
      actor,
      canonicalSlugs: ['gsoc', 'jncasr-srfp'],
      db,
    });
    expect(progBatch2.createdCount).toBe(0);
    expect(progBatch2.skippedExistingCount).toBe(2);

    const examBatch1 = await onboardCanonicalExamsBatchServer({
      actor,
      db,
    });
    expect(examBatch1.createdCount).toBe(EXAM_PASSPORT_PRESETS.length);
    expect(examBatch1.skippedExistingCount).toBe(0);
    expect(examBatch1.createdExams.every((e) => e.lifecycleStatus === 'draft')).toBe(true);

    const examBatch2 = await onboardCanonicalExamsBatchServer({
      actor,
      db,
    });
    expect(examBatch2.createdCount).toBe(0);
    expect(examBatch2.skippedExistingCount).toBe(EXAM_PASSPORT_PRESETS.length);
  });

  it('7. Blocks ICTS-TIFR ingestion while unapproved, then executes full durable ingestion to private staging once owner-approved', async () => {
    const { db, store } = createFullMockFirestore();
    const actor = makeSuperAdmin();
    const ictsCandidate = getMasterSourceCandidateById('acad-icts-tifr');
    expect(ictsCandidate).toBeDefined();
    expect(ictsCandidate!.officialDiscoveryUrl).toContain('icts.res.in/academic/summer-research-program');
    expect(ictsCandidate!.allowedPaths).toContain('/academic/summer-research-program');

    // Step A: Onboard ICTS-TIFR as Draft (unapproved)
    const onboarded = await onboardMasterCandidatesBatchDurableServer(
      actor,
      { candidateIds: ['acad-icts-tifr'], submitForVerificationImmediately: false },
      { db }
    );
    expect(onboarded.createdCount).toBe(1);
    const createdSourceId = onboarded.createdSourceIds[0];
    const draftSource = store.get(`sources/${createdSourceId}`) as unknown as Parameters<
      typeof upsertSourceInFirestore
    >[0];
    expect(draftSource).toBeDefined();
    expect(draftSource.lifecycleState).toBe('Draft');
    expect(draftSource.permissionStatus).toBe('prohibited_or_unverified');

    // Step B: Ingestion MUST skip unapproved Draft source (0 succeeded, 0 raw/staging created)
    const blockedRun = await runDurableIngestionBatch({
      db,
      sourceIds: [draftSource.id],
      triggeredBy: actor.email,
      triggerType: 'manual_admin',
    });
    expect(blockedRun.sourcesSucceeded).toBe(0);
    expect(blockedRun.totalStagedNew).toBe(0);
    expect(Array.from(store.keys()).filter((k) => k.startsWith('ingestionRawRecords/')).length).toBe(0);

    // Step C: Owner explicitly approves ICTS-TIFR with verified robots.txt & conservative rate limit
    const approvedSource = {
      ...draftSource,
      lifecycleState: 'Active' as const,
      verificationStatus: 'verified' as const,
      permissionStatus: 'permitted_public_access' as const,
      robotsTxtStatus: 'allowed' as const,
      permissionBasis:
        'Public ICTS-TIFR academic noticeboard (HTTP 200) verified against robots.txt (Crawl-delay: 10).',
      rateLimitPerMinute: 4,
      verifiedBy: actor.email,
      connectorConfig: {
        ...draftSource.connectorConfig!,
        connectorType: 'permitted_web_crawler' as const,
        isEnabled: true,
        rateLimitPerMinute: 4,
        crawlPolicy: {
          requireRobotsTxt: true,
          maxDepth: 1,
          maxResponseBytes: 512 * 1024,
        },
      },
    };
    await upsertSourceInFirestore(approvedSource, { db });

    // Step D: Run durable ingestion with deterministic mock HTTP transport (never hits live site in unit test)
    const ictsHtml = `
      <!doctype html>
      <html>
        <head><title>S. N. Bhatt Memorial Excellence Fellowship Program | ICTS</title></head>
        <body>
          <article>
            <h1>S. N. Bhatt Memorial Excellence Fellowship Program 2027</h1>
            <p>Organization: International Centre for Theoretical Sciences (ICTS-TIFR), Bengaluru.</p>
            <p>Application deadline: 2027-02-28. Research fellowship open to undergraduate B.Tech, B.Sc, and M.Sc students with monthly stipend.</p>
            <a href="https://www.icts.res.in/academic/summer-research-program">Apply on official ICTS portal</a>
          </article>
        </body>
      </html>
    `;
    const ictsRobotsTxt = `User-agent: *\nCrawl-delay: 10\nDisallow: /admin/\nAllow: /academic/\n`;

    const runResult = await runDurableIngestionBatch({
      db,
      sourceIds: [approvedSource.id],
      triggeredBy: actor.email,
      triggerType: 'manual_admin',
      enableGeminiAssist: false,
      robotsTxtBySourceId: { [approvedSource.id]: ictsRobotsTxt },
      secureFetcher: async (url) => ({
        ok: true,
        status: 200,
        finalUrl: url,
        contentType: 'text/html; charset=utf-8',
        bodyText: ictsHtml,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        elapsedMs: 42,
        bytesRead: Buffer.byteLength(ictsHtml),
        redirectCount: 0,
      }),
    });

    expect(runResult.sourcesEvaluated).toBe(1);
    expect(runResult.sourcesSucceeded).toBe(1);
    expect(runResult.totalStagedNew).toBeGreaterThanOrEqual(1);

    // Durable collections persisted: runs, rawRecords, stagingItems, checkpoints
    const runKeys = Array.from(store.keys()).filter((k) => k.startsWith('ingestionRuns/'));
    const rawKeys = Array.from(store.keys()).filter((k) => k.startsWith('ingestionRawRecords/'));
    const stagingKeys = Array.from(store.keys()).filter((k) =>
      k.startsWith('ingestionStagingItems/')
    );
    const checkpointKeys = Array.from(store.keys()).filter((k) =>
      k.startsWith('ingestionCheckpoints/')
    );
    expect(runKeys.length).toBeGreaterThanOrEqual(1);
    expect(rawKeys.length).toBeGreaterThanOrEqual(1);
    expect(stagingKeys.length).toBeGreaterThanOrEqual(1);
    expect(checkpointKeys.length).toBe(1);

    // Strict invariant: ingestion NEVER auto-publishes to /opportunities or /publicOpportunities
    const oppKeys = Array.from(store.keys()).filter((k) => k.startsWith('opportunities/'));
    const pubKeys = Array.from(store.keys()).filter((k) => k.startsWith('publicOpportunities/'));
    expect(oppKeys.length).toBe(0);
    expect(pubKeys.length).toBe(0);
  });
});
