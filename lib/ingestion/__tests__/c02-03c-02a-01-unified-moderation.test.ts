import { afterEach, describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Firestore } from 'firebase-admin/firestore';
import { NextRequest } from 'next/server';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import { setRequestAuthOverridesForTesting } from '@/lib/backend/auth/request-auth';
import {
  setAdminRoleRegistryOverrideForTesting,
  type AdminRoleRegistryRepository,
  type DurableAdminRoleRecord,
} from '@/lib/backend/auth/admin-role-registry';
import { getPermissionsForAdminRole } from '@/lib/backend/auth/admin-role-registry';
import { setFirebaseAdminOverridesForTesting } from '@/lib/backend/firebase-admin';
import { CatalogueServiceError } from '@/lib/catalogue/server';
import {
  DurableIngestionStoreError,
  FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION,
  FIRESTORE_INGESTION_STAGING_COLLECTION,
  decodeStagingCursor,
  encodeStagingCursor,
  getRawRecordsByIdentitiesFromFirestore,
  getStagingCountsFromFirestore,
  listStagingItemsFromFirestore,
  queryStagingItemsFromFirestore,
  type DurableIngestionStagingItem,
  type DurableRawRecordDocument,
} from '@/lib/ingestion/durable-firestore-store';
import { reviewAndPublishStagingItemServer } from '@/lib/ingestion/durable-ingestion-orchestrator';
import {
  GET as getModerationRoute,
  POST as postModerationRoute,
} from '@/app/api/v1/admin/moderation/route';
import {
  GET as getIngestionRoute,
  POST as postIngestionRoute,
} from '@/app/api/v1/admin/ingestion/route';
import {
  buildUnifiedStagingQueryParams,
  classifyModerationApiFailure,
  computeUnifiedModerationTabCounts,
  summarizeAvailabilityGaps,
} from '@/lib/admin/moderation-staging-ui';

const ROOT = resolve(import.meta.dir, '../../..');

interface MockDbControls {
  failPrefix?: string | null;
  failRemaining?: number;
  simulateMissingCompositeIndex?: boolean;
}

function createTransactionalMockFirestore(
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
        throw new Error(`Simulated Firestore write error on ${path}`);
      }
    }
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
    create: async (data: Record<string, unknown>) => {
      maybeFail(path);
      if (store.has(path)) {
        throw new Error(`Document already exists at ${path}`);
      }
      store.set(path, structuredClone(data));
    },
    update: async (data: Record<string, unknown>) => {
      maybeFail(path);
      if (!store.has(path)) {
        throw new Error(`Document does not exist at ${path}`);
      }
      store.set(path, { ...structuredClone(store.get(path)!), ...structuredClone(data) });
    },
    delete: async () => {
      maybeFail(path);
      store.delete(path);
    },
  });

  interface QueryFilter {
    field: string;
    op: string;
    value: unknown;
  }
  interface OrderClause {
    field: string;
    dir: 'asc' | 'desc';
  }

  const makeQuery = (
    colName: string,
    filters: QueryFilter[] = [],
    orders: OrderClause[] = [],
    startAfterVals: unknown[] | null = null,
    limitCount?: number
  ) => {
    const evaluateRows = () => {
      let rows = Array.from(store.entries())
        .filter(([k]) => {
          if (!k.startsWith(`${colName}/`)) return false;
          const rest = k.slice(colName.length + 1);
          return !rest.includes('/');
        })
        .map(([k, v]) => ({ id: k.slice(colName.length + 1), path: k, data: structuredClone(v) }));

      for (const f of filters) {
        rows = rows.filter((row) => {
          const val = row.data[f.field];
          if (f.op === '==') return val === f.value;
          if (f.op === 'in' && Array.isArray(f.value)) return f.value.includes(val);
          return true;
        });
      }

      if (orders.length > 0) {
        rows.sort((a, b) => {
          for (const o of orders) {
            const av = String(a.data[o.field] ?? '');
            const bv = String(b.data[o.field] ?? '');
            if (av === bv) continue;
            const cmp = av < bv ? -1 : 1;
            return o.dir === 'desc' ? -cmp : cmp;
          }
          return 0;
        });
      }

      if (startAfterVals && startAfterVals.length > 0 && orders.length > 0) {
        const cursorUpdatedAt = String(startAfterVals[0] ?? '');
        const cursorId = String(startAfterVals[1] ?? '');
        rows = rows.filter((row) => {
          const u = String(row.data.updatedAt ?? '');
          const id = String(row.data.id ?? row.id);
          if (u !== cursorUpdatedAt) return u < cursorUpdatedAt;
          return id < cursorId;
        });
      }

      if (typeof limitCount === 'number') {
        rows = rows.slice(0, limitCount);
      }
      return rows;
    };

    const queryObj: Record<string, unknown> = {
      where: (field: string, op: string, value: unknown) =>
        makeQuery(colName, [...filters, { field, op, value }], orders, startAfterVals, limitCount),
      orderBy: (field: string, dir: 'asc' | 'desc' = 'asc') =>
        makeQuery(colName, filters, [...orders, { field, dir }], startAfterVals, limitCount),
      startAfter: (...vals: unknown[]) =>
        makeQuery(colName, filters, orders, vals, limitCount),
      select: () => makeQuery(colName, filters, orders, startAfterVals, limitCount),
      limit: (n: number) =>
        makeQuery(colName, filters, orders, startAfterVals, n),
      count: () => ({
        get: async () => {
          if (controls.simulateMissingCompositeIndex && filters.length >= 2) {
            const err = new Error('9 FAILED_PRECONDITION: The query requires an index.');
            (err as Error & { code?: number }).code = 9;
            throw err;
          }
          const rows = evaluateRows();
          return { data: () => ({ count: rows.length }) };
        },
      }),
      get: async () => {
        if (
          controls.simulateMissingCompositeIndex &&
          (orders.length > 0 || filters.length >= 2)
        ) {
          const err = new Error('9 FAILED_PRECONDITION: The query requires an index.');
          (err as Error & { code?: number }).code = 9;
          throw err;
        }
        const rows = evaluateRows();
        return {
          size: rows.length,
          docs: rows.map((r) => ({
            id: r.id,
            exists: true,
            ref: { path: r.path },
            data: () => r.data,
          })),
        };
      },
    };
    return queryObj;
  };

  const db = {
    collection: (colName: string) => ({
      doc: (id: string) => makeDocRef(`${colName}/${id}`),
      ...makeQuery(colName),
    }),
    runTransaction: async <T>(fn: (tx: Record<string, unknown>) => Promise<T>): Promise<T> => {
      const stagedWrites: Array<{ path: string; val: Record<string, unknown> | null }> = [];
      const tx = {
        get: async (docRef: { path: string }) => {
          const pending = stagedWrites.findLast((w) => w.path === docRef.path);
          const val = pending ? pending.val : store.get(docRef.path);
          return {
            id: docRef.path.split('/').pop()!,
            exists: val !== undefined && val !== null,
            ref: { path: docRef.path },
            data: () => (val ? structuredClone(val) : undefined),
          };
        },
        set: (
          docRef: { path: string },
          data: Record<string, unknown>,
          opts?: { merge?: boolean }
        ) => {
          maybeFail(docRef.path);
          const base =
            opts?.merge && store.has(docRef.path) ? structuredClone(store.get(docRef.path)!) : {};
          stagedWrites.push({
            path: docRef.path,
            val: { ...base, ...structuredClone(data) },
          });
        },
        create: (docRef: { path: string }, data: Record<string, unknown>) => {
          maybeFail(docRef.path);
          stagedWrites.push({ path: docRef.path, val: structuredClone(data) });
        },
        update: (docRef: { path: string }, data: Record<string, unknown>) => {
          maybeFail(docRef.path);
          const base = store.get(docRef.path) ? structuredClone(store.get(docRef.path)!) : {};
          stagedWrites.push({
            path: docRef.path,
            val: { ...base, ...structuredClone(data) },
          });
        },
        delete: (docRef: { path: string }) => {
          maybeFail(docRef.path);
          stagedWrites.push({ path: docRef.path, val: null });
        },
      };
      const result = await fn(tx);
      for (const write of stagedWrites) {
        if (write.val === null) store.delete(write.path);
        else store.set(write.path, write.val);
      }
      return result;
    },
  };

  return {
    db: db as unknown as Firestore,
    store,
  };
}

function makeStagingItem(
  id: string,
  overrides: Partial<DurableIngestionStagingItem> = {}
): DurableIngestionStagingItem {
  const identity = `id_${id}`;
  const updatedAt = overrides.updatedAt || '2026-12-16T08:00:00.000Z';
  const sourceId = overrides.sourceId || 'src_greenhouse_sarvam';
  const sourceName = overrides.sourceName || 'Sarvam AI Careers';
  return {
    id,
    ingestionIdentityId: identity,
    sourceId,
    sourceName,
    connectorType: 'greenhouse_board_api',
    runId: 'run_test_01',
    proposalKind: 'new_discovery',
    targetOpportunityId: null,
    status: 'pending_review',
    canonicalUrl: `https://job-boards.greenhouse.io/sarvamai/jobs/${id}`,
    externalRecordId: `ext-${id}`,
    contentHashSha256: `hash-${id}`,
    materialChangeHash: `mc-${id}`,
    provenance: {
      sourceId,
      sourceName,
      sourceCategory: 'private_company_official_careers',
      connectorType: 'greenhouse_board_api',
      ingestionMethod: 'official_api',
      sourceEndpointUrl: 'https://boards-api.greenhouse.io/v1/boards/sarvamai/jobs',
      fetchedFromUrl: `https://boards-api.greenhouse.io/v1/boards/sarvamai/jobs/${id}`,
      firstDiscoveredAt: '2026-12-15T10:00:00.000Z',
      lastSeenAt: updatedAt,
      runId: 'run_test_01',
      rawRecordId: identity,
      contentHashSha256: `hash-${id}`,
      geminiAssisted: false,
      parserVersion: '2.1.0',
    },
    proposedOpportunity: {
      title: `Software Engineering Intern (${id})`,
      organization: 'Sarvam AI',
      summary:
        'Six-month software engineering internship for final-year B.Tech and M.Tech students across Bengaluru.',
      category: 'Internships',
      classification: 'Software Engineering Internship',
      location: 'Bengaluru, Karnataka',
      workMode: 'On-site',
      compensation: 'INR 50,000 / month',
      compensationType: 'Stipend',
      openingDate: '2026-12-01',
      assessmentDate: '',
      applicationFee: 'None',
      applicationInstructions: 'Apply via the official Greenhouse careers posting.',
      importantDates: 'Apply before 2027-01-31',
      deadline: '2027-01-31',
      deadlineType: 'Officially announced',
      eligibleStages: ['Third Year', 'Final Year'],
      eligibleDegrees: ['B.Tech', 'B.E.', 'M.Tech'],
      eligibleBranches: ['Computer Science', 'Information Technology'],
      eligibleBatches: [2026, 2027],
      maxExperienceMonths: 6,
      minCgpa: undefined,
      minPercentage: undefined,
      noActiveBacklogsRequired: false,
      ambiguousEligibilityNote: '',
      requiredSkills: ['TypeScript', 'Python'],
      requiredExam: '',
      officialUrl: `https://job-boards.greenhouse.io/sarvamai/jobs/${id}`,
      applicationUrl: `https://job-boards.greenhouse.io/sarvamai/jobs/${id}`,
      canonicalUrl: `https://job-boards.greenhouse.io/sarvamai/jobs/${id}`,
      sourceName,
      sourceType: 'Official source',
      selectionProcess: 'Online coding challenge and technical interviews.',
      requiredDocuments: ['Resume'],
      experienceRequirementStatus: 'zero_experience_explicit',
      indiaLocationVerified: true,
      indiaLocationSignal: 'Bengaluru, Karnataka',
      enrichmentStatus: 'complete',
      availabilityStatus: 'official_fixed_deadline',
      availabilityReason: 'Explicit closing date 2027-01-31 announced on posting.',
    },
    validation: {
      schemaValid: true,
      issues: [],
      duplicateMatchType: 'none',
      duplicateSimilarityScore: 0,
      matchedOpportunityId: null,
      linkVerificationStatus: 'verified_reachable',
      linkHttpStatus: 200,
    },
    qualityReport: {
      overallScore: 92,
      qualityTier: 'ready_for_approval',
      blockingIssues: [],
      warningIssues: [],
      fieldCompletenessScore: 95,
      eligibilitySpecificityScore: 90,
      sourceReliabilityScore: 94,
    },
    materialChanges: [],
    createdAt: '2026-12-15T10:00:00.000Z',
    updatedAt,
    reviewedByUid: null,
    reviewedByEmail: null,
    reviewedAt: null,
    reviewDecisionReason: null,
    publishedOpportunityId: null,
    publicationAuditEventId: null,
    ...overrides,
  };
}

function makeRawRecord(staging: DurableIngestionStagingItem): DurableRawRecordDocument {
  return {
    id: staging.ingestionIdentityId,
    ingestionIdentityId: staging.ingestionIdentityId,
    sourceId: staging.sourceId,
    sourceName: staging.sourceName,
    connectorType: staging.connectorType,
    runId: staging.runId,
    fetchedFromUrl: staging.provenance.fetchedFromUrl,
    canonicalUrl: staging.canonicalUrl,
    externalRecordId: staging.externalRecordId,
    contentHashSha256: staging.contentHashSha256,
    rawTitle: staging.proposedOpportunity.title,
    rawOrganization: staging.proposedOpportunity.organization,
    rawDescription: staging.proposedOpportunity.summary,
    minimalSnippetText: `Official careers snippet for ${staging.proposedOpportunity.title}.`,
    rawDeadlineText: staging.proposedOpportunity.deadline,
    rawEligibilityText: 'B.Tech / M.Tech 2026-2027 students, 0-6 months experience.',
    observationCount: 1,
    firstObservedAt: staging.createdAt,
    lastObservedAt: staging.updatedAt,
    validation: staging.validation,
    qualityReport: staging.qualityReport,
  };
}

function makeIdentity(role: 'super_admin' | 'admin' | 'moderator' | 'viewer'): VerifiedServerIdentity {
  return {
    uid: `uid-${role}`,
    email: `${role}@maukaloop.in`,
    displayName: `Test ${role}`,
    emailVerified: true,
    provider: 'firebase',
    authMethod: 'google',
    issuedAtSec: 1_760_000_000,
    expiresAtSec: 1_760_003_600,
    adminRole: role,
    roleStorageAvailable: true,
  };
}

function makeJwtToken(uid: string): string {
  const encode = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj)).toString('base64url');
  return `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({
    iss: 'https://securetoken.google.com/maukaloop',
    sub: uid,
    aud: 'maukaloop',
    iat: 1_760_000_000,
    exp: 1_760_003_600,
  })}.sig_real_mock`;
}

function makeMockRoleRepo(
  rolesByUid: Record<string, 'super_admin' | 'admin' | 'moderator' | 'viewer'>
): AdminRoleRegistryRepository {
  const makeRecord = (uid: string): DurableAdminRoleRecord | null => {
    const role = rolesByUid[uid];
    if (!role) return null;
    return {
      uid,
      email: uid === 'uid-super' ? 'sharshitsingh007@gmail.com' : `${uid}@maukaloop.in`,
      displayName: uid,
      role,
      status: 'active',
      permissions: getPermissionsForAdminRole(role),
      source: 'in_memory_test',
      provisionedVia: 'super_admin_assignment',
      assignedByUid: 'uid-super',
      assignedByEmail: 'sharshitsingh007@gmail.com',
      assignedAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };
  };

  return {
    backend: 'in_memory_test',
    getRoleByUid: async (uid: string) => makeRecord(uid),
    listRoles: async () =>
      Object.keys(rolesByUid)
        .map((uid) => makeRecord(uid))
        .filter((r): r is DurableAdminRoleRecord => r !== null),
    upsertRole: async () => {},
    appendAuditEvent: async () => {},
    listAuditEvents: async () => [],
  };
}

afterEach(() => {
  setRequestAuthOverridesForTesting(null);
  setAdminRoleRegistryOverrideForTesting(null);
  setFirebaseAdminOverridesForTesting(null);
});

describe('C02.03C.02A.01 — Unified Staged Ingestion & Moderation Integration', () => {
  it('1. declares all 6 required composite indexes on ingestionStagingItems in firestore.indexes.json', () => {
    const raw = readFileSync(resolve(ROOT, 'firestore.indexes.json'), 'utf8');
    const parsed = JSON.parse(raw) as {
      indexes: Array<{
        collectionGroup: string;
        fields: Array<{ fieldPath: string; order: string }>;
      }>;
    };
    const stagingIndexes = parsed.indexes.filter(
      (idx) => idx.collectionGroup === 'ingestionStagingItems'
    );
    const signatures = stagingIndexes.map((idx) =>
      idx.fields.map((f) => `${f.fieldPath}:${f.order}`).join('|')
    );

    expect(signatures).toContain('status:ASCENDING|updatedAt:DESCENDING|id:DESCENDING');
    expect(signatures).toContain(
      'status:ASCENDING|proposalKind:ASCENDING|updatedAt:DESCENDING|id:DESCENDING'
    );
    expect(signatures).toContain(
      'status:ASCENDING|sourceId:ASCENDING|updatedAt:DESCENDING|id:DESCENDING'
    );
    expect(signatures).toContain(
      'status:ASCENDING|proposalKind:ASCENDING|sourceId:ASCENDING|updatedAt:DESCENDING|id:DESCENDING'
    );
    expect(signatures).toContain('proposalKind:ASCENDING|updatedAt:DESCENDING|id:DESCENDING');
    expect(signatures).toContain('sourceId:ASCENDING|updatedAt:DESCENDING|id:DESCENDING');
  });

  it('2. encodes/decodes opaque staging cursors cleanly and rejects tampered cursors with 400', () => {
    const item = makeStagingItem('stg_cur_01', { updatedAt: '2026-12-16T07:45:00.000Z' });
    const cursor = encodeStagingCursor(item);
    const decoded = decodeStagingCursor(cursor);
    expect(decoded).toEqual({
      v: 1,
      updatedAt: '2026-12-16T07:45:00.000Z',
      id: 'stg_cur_01',
    });

    expect(() => decodeStagingCursor('not-valid-cursor-!@#')).toThrow(DurableIngestionStoreError);
    try {
      decodeStagingCursor('not-valid-cursor-!@#');
    } catch (err) {
      expect((err as DurableIngestionStoreError).statusCode).toBe(400);
    }
  });

  it('3. paginates staging items using keyset cursor across pages with zero duplicates or gaps', async () => {
    const items = Array.from({ length: 5 }, (_, i) =>
      makeStagingItem(`stg_p_${i + 1}`, {
        updatedAt: `2026-12-16T0${i + 1}:00:00.000Z`,
      })
    );
    const { db } = createTransactionalMockFirestore(
      items.map((item) => [`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${item.id}`, item as unknown as Record<string, unknown>])
    );

    const p1 = await queryStagingItemsFromFirestore({ db, status: 'pending_review', pageSize: 2 });
    expect(p1.items.map((i) => i.id)).toEqual(['stg_p_5', 'stg_p_4']);
    expect(p1.hasMore).toBe(true);
    expect(p1.nextCursor).toBeTruthy();

    const p2 = await queryStagingItemsFromFirestore({
      db,
      status: 'pending_review',
      pageSize: 2,
      cursor: p1.nextCursor,
    });
    expect(p2.items.map((i) => i.id)).toEqual(['stg_p_3', 'stg_p_2']);
    expect(p2.hasMore).toBe(true);

    const p3 = await queryStagingItemsFromFirestore({
      db,
      status: 'pending_review',
      pageSize: 2,
      cursor: p2.nextCursor,
    });
    expect(p3.items.map((i) => i.id)).toEqual(['stg_p_1']);
    expect(p3.hasMore).toBe(false);
    expect(p3.nextCursor).toBeNull();
  });

  it('4. falls back cleanly when Firestore composite index is missing (FAILED_PRECONDITION)', async () => {
    const items = [
      makeStagingItem('stg_idx_1', {
        proposalKind: 'material_change_proposal',
        targetOpportunityId: 'opp-existing-1',
        updatedAt: '2026-12-16T05:00:00.000Z',
      }),
      makeStagingItem('stg_idx_2', {
        proposalKind: 'new_discovery',
        updatedAt: '2026-12-16T06:00:00.000Z',
      }),
    ];
    const { db } = createTransactionalMockFirestore(
      items.map((i) => [`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${i.id}`, i as unknown as Record<string, unknown>]),
      { simulateMissingCompositeIndex: true }
    );

    const res = await queryStagingItemsFromFirestore({
      db,
      status: 'pending_review',
      proposalKind: 'material_change_proposal',
      pageSize: 10,
    });

    expect(res.items.map((i) => i.id)).toEqual(['stg_idx_1']);
    expect(res.counts.countMode).toBe('scan_fallback');
  });

  it('5. listStagingItemsFromFirestore filters status before limit so pending_review is never starved by rejected items', async () => {
    const entries: Array<[string, Record<string, unknown>]> = [];
    for (let i = 0; i < 6; i++) {
      const rej = makeStagingItem(`stg_rej_${i}`, { status: 'rejected' });
      entries.push([`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${rej.id}`, rej as unknown as Record<string, unknown>]);
    }
    const pending = makeStagingItem('stg_pend_survivor', { status: 'pending_review' });
    entries.push([`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${pending.id}`, pending as unknown as Record<string, unknown>]);

    const { db } = createTransactionalMockFirestore(entries);
    const list = await listStagingItemsFromFirestore({ db, status: 'pending_review', limit: 2 });
    expect(list.map((i) => i.id)).toEqual(['stg_pend_survivor']);
  });

  it('6. computes staging summary counts via Firestore aggregation and missing-index scan fallback', async () => {
    const items = [
      makeStagingItem('c1', { proposalKind: 'new_discovery', status: 'pending_review' }),
      makeStagingItem('c2', { proposalKind: 'new_discovery', status: 'pending_review' }),
      makeStagingItem('c3', {
        proposalKind: 'material_change_proposal',
        targetOpportunityId: 'opp-t1',
        status: 'pending_review',
      }),
      makeStagingItem('c4', { proposalKind: 'closure_detected_proposal', status: 'pending_review' }),
      makeStagingItem('c5', { proposalKind: 'new_discovery', status: 'rejected' }),
    ];
    const entries = items.map((i) => [
      `${FIRESTORE_INGESTION_STAGING_COLLECTION}/${i.id}`,
      i as unknown as Record<string, unknown>,
    ]) as Array<[string, Record<string, unknown>]>;

    const { db: aggDb } = createTransactionalMockFirestore(entries);
    const aggCounts = await getStagingCountsFromFirestore({ db: aggDb });
    expect(aggCounts.pendingReview).toBe(4);
    expect(aggCounts.newDiscoveryPending).toBe(2);
    expect(aggCounts.materialChangePending).toBe(1);
    expect(aggCounts.closurePending).toBe(1);
    expect(aggCounts.countMode).toBe('aggregation');

    const { db: fallbackDb } = createTransactionalMockFirestore(entries, {
      simulateMissingCompositeIndex: true,
    });
    const fallbackCounts = await getStagingCountsFromFirestore({ db: fallbackDb });
    expect(fallbackCounts.pendingReview).toBe(4);
    expect(fallbackCounts.newDiscoveryPending).toBe(2);
    expect(fallbackCounts.materialChangePending).toBe(1);
    expect(fallbackCounts.closurePending).toBe(1);
    expect(fallbackCounts.countMode).toBe('scan_fallback');
  });

  it('7. getRawRecordsByIdentitiesFromFirestore batches targeted in-queries for >10 unique identities', async () => {
    const entries: Array<[string, Record<string, unknown>]> = [];
    const targetIds: string[] = [];
    for (let i = 0; i < 15; i++) {
      const stg = makeStagingItem(`raw_${i}`);
      const raw = makeRawRecord(stg);
      entries.push([
        `${FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION}/${raw.id}`,
        raw as unknown as Record<string, unknown>,
      ]);
      targetIds.push(raw.ingestionIdentityId);
    }
    const unrelated = makeRawRecord(makeStagingItem('unrelated_99'));
    entries.push([
      `${FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION}/${unrelated.id}`,
      unrelated as unknown as Record<string, unknown>,
    ]);

    const { db } = createTransactionalMockFirestore(entries);
    const result = await getRawRecordsByIdentitiesFromFirestore(
      [...targetIds, targetIds[0]], // includes duplicate identity
      { db }
    );
    expect(result).toHaveLength(15);
    expect(result.some((r) => r.ingestionIdentityId === unrelated.ingestionIdentityId)).toBe(false);
  });

  it('8. approves and publishes a staged item inside a single Firestore transaction syncing opportunity, public projection, audit log, and staging doc', async () => {
    const item = makeStagingItem('stg_pub_01');
    const { db, store } = createTransactionalMockFirestore([
      [`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${item.id}`, item as unknown as Record<string, unknown>],
    ]);

    const res = await reviewAndPublishStagingItemServer(
      makeIdentity('admin'),
      {
        stagingId: item.id,
        decision: 'approve_and_publish',
        reason: 'Confirmed Sarvam AI official internship posting on Greenhouse.',
        verificationStatus: 'officially_verified',
        verificationMethod: 'Verified live Greenhouse ATS JSON and career domain link.',
        verificationNotes: 'Checked deadline 2027-01-31, B.Tech/M.Tech eligibility, Bengaluru site.',
        expectedUpdatedAt: item.updatedAt,
        expectedMaterialChangeHash: item.materialChangeHash,
      },
      { db, nowIso: '2026-12-16T09:00:00.000Z' }
    );

    expect(res.stagingItem.status).toBe('approved_published');
    expect(res.publicProjectionSynced).toBe(true);
    expect(res.publishedOpportunity?.id).toBe(`opp-${item.ingestionIdentityId}`);
    expect(store.has(`opportunities/opp-${item.ingestionIdentityId}`)).toBe(true);
    expect(store.has(`publicOpportunities/opp-${item.ingestionIdentityId}`)).toBe(true);
    expect(store.has(`adminAuditLogs/${res.auditEventId}`)).toBe(true);
  });

  it('9. rolls back opportunity & public projection writes atomically if staging write fails in transaction', async () => {
    const item = makeStagingItem('stg_rollback_01');
    const { db, store } = createTransactionalMockFirestore(
      [[`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${item.id}`, item as unknown as Record<string, unknown>]],
      { failPrefix: `${FIRESTORE_INGESTION_STAGING_COLLECTION}/`, failRemaining: 1 }
    );

    await expect(
      reviewAndPublishStagingItemServer(
        makeIdentity('admin'),
        {
          stagingId: item.id,
          decision: 'approve_and_publish',
          reason: 'Confirmed Sarvam listing.',
          verificationStatus: 'officially_verified',
          verificationMethod: 'Official Greenhouse board inspection',
          verificationNotes: 'Deadline and stipend verified directly on ATS.',
        },
        { db }
      )
    ).rejects.toThrow(/Simulated Firestore write error/);

    expect(store.has(`opportunities/opp-${item.ingestionIdentityId}`)).toBe(false);
    expect(store.has(`publicOpportunities/opp-${item.ingestionIdentityId}`)).toBe(false);
    expect((store.get(`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${item.id}`) as DurableIngestionStagingItem).status).toBe('pending_review');
  });

  it('10. forbids moderators from approve_and_publish (403) while permitting reject with reason', async () => {
    const item = makeStagingItem('stg_mod_01');
    const { db } = createTransactionalMockFirestore([
      [`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${item.id}`, item as unknown as Record<string, unknown>],
    ]);

    await expect(
      reviewAndPublishStagingItemServer(
        makeIdentity('moderator'),
        {
          stagingId: item.id,
          decision: 'approve_and_publish',
          reason: 'Attempting publish as moderator.',
          verificationStatus: 'officially_verified',
          verificationMethod: 'Official career portal verification',
          verificationNotes: 'Checked portal details thoroughly.',
        },
        { db }
      )
    ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });

    const rejected = await reviewAndPublishStagingItemServer(
      makeIdentity('moderator'),
      {
        stagingId: item.id,
        decision: 'reject',
        reason: 'Role targets senior hires rather than student cohorts.',
      },
      { db }
    );
    expect(rejected.stagingItem.status).toBe('rejected');
    expect(rejected.publishedOpportunity).toBeNull();
  });

  it('11. permits super_admin to approve_and_publish staged records', async () => {
    const item = makeStagingItem('stg_sa_01');
    const { db } = createTransactionalMockFirestore([
      [`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${item.id}`, item as unknown as Record<string, unknown>],
    ]);

    const res = await reviewAndPublishStagingItemServer(
      makeIdentity('super_admin'),
      {
        stagingId: item.id,
        decision: 'approve_and_publish',
        reason: 'Super admin final verification.',
        verificationStatus: 'verified_third_party',
        verificationMethod: 'Verified partner ATS URL and domain header match',
        verificationNotes: 'Confirmed official employer board match.',
      },
      { db }
    );
    expect(res.stagingItem.status).toBe('approved_published');
    expect(res.publishedOpportunity?.verificationStatus).toBe('verified_third_party');
  });

  it('12. blocks synthetic default verification methods and missing verification status/notes (400)', async () => {
    const item = makeStagingItem('stg_synth_01');
    const { db } = createTransactionalMockFirestore([
      [`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${item.id}`, item as unknown as Record<string, unknown>],
    ]);

    await expect(
      reviewAndPublishStagingItemServer(
        makeIdentity('admin'),
        {
          stagingId: item.id,
          decision: 'approve_and_publish',
          reason: 'Testing default rejection.',
          verificationStatus: 'officially_verified',
          verificationMethod: 'Manual official source verification from governed ingestion',
          verificationNotes: 'Valid longer verification note text.',
        },
        { db }
      )
    ).rejects.toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });

    await expect(
      reviewAndPublishStagingItemServer(
        makeIdentity('admin'),
        {
          stagingId: item.id,
          decision: 'approve_and_publish',
          reason: 'Testing short notes rejection.',
          verificationStatus: 'officially_verified',
          verificationMethod: 'Direct official portal inspection',
          verificationNotes: 'ok',
        },
        { db }
      )
    ).rejects.toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
  });

  it('13. returns 409 CONFLICT if staging item was already reviewed concurrently', async () => {
    const item = makeStagingItem('stg_conf_01', { status: 'approved_published' });
    const { db } = createTransactionalMockFirestore([
      [`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${item.id}`, item as unknown as Record<string, unknown>],
    ]);

    await expect(
      reviewAndPublishStagingItemServer(
        makeIdentity('admin'),
        {
          stagingId: item.id,
          decision: 'reject',
          reason: 'Should fail on already published record.',
        },
        { db }
      )
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });
  });

  it('14. returns 409 CONFLICT when expectedUpdatedAt or expectedMaterialChangeHash is stale', async () => {
    const item = makeStagingItem('stg_stale_01', {
      updatedAt: '2026-12-16T08:10:00.000Z',
      materialChangeHash: 'hash_v2',
    });
    const { db } = createTransactionalMockFirestore([
      [`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${item.id}`, item as unknown as Record<string, unknown>],
    ]);

    await expect(
      reviewAndPublishStagingItemServer(
        makeIdentity('admin'),
        {
          stagingId: item.id,
          decision: 'reject',
          reason: 'Stale timestamp check.',
          expectedUpdatedAt: '2026-12-16T07:00:00.000Z',
        },
        { db }
      )
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });

    await expect(
      reviewAndPublishStagingItemServer(
        makeIdentity('admin'),
        {
          stagingId: item.id,
          decision: 'reject',
          reason: 'Stale material hash check.',
          expectedMaterialChangeHash: 'hash_v1',
        },
        { db }
      )
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });
  });

  it('15. prevents duplicate canonical creation on new_discovery when opp-${ingestionIdentityId} is already published', async () => {
    const item = makeStagingItem('stg_dup_01', { targetOpportunityId: null });
    const { db } = createTransactionalMockFirestore([
      [`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${item.id}`, item as unknown as Record<string, unknown>],
      [
        `opportunities/opp-${item.ingestionIdentityId}`,
        {
          id: `opp-${item.ingestionIdentityId}`,
          status: 'published',
          ingestionIdentityId: item.ingestionIdentityId,
          version: 1,
        },
      ],
    ]);

    await expect(
      reviewAndPublishStagingItemServer(
        makeIdentity('admin'),
        {
          stagingId: item.id,
          decision: 'approve_and_publish',
          reason: 'Should detect existing canonical record.',
          verificationStatus: 'officially_verified',
          verificationMethod: 'Checked official Sarvam Greenhouse listing',
          verificationNotes: 'Verified live URL and stipend details.',
        },
        { db }
      )
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });
  });

  it('16. validates targetOpportunityId on material_change_proposal and updates existing canonical record in place', async () => {
    const missingTarget = makeStagingItem('stg_mc_missing', {
      proposalKind: 'material_change_proposal',
      targetOpportunityId: null,
    });
    const validMc = makeStagingItem('stg_mc_valid', {
      proposalKind: 'material_change_proposal',
      targetOpportunityId: 'opp-existing-target',
    });
    const { db, store } = createTransactionalMockFirestore([
      [
        `${FIRESTORE_INGESTION_STAGING_COLLECTION}/${missingTarget.id}`,
        missingTarget as unknown as Record<string, unknown>,
      ],
      [
        `${FIRESTORE_INGESTION_STAGING_COLLECTION}/${validMc.id}`,
        validMc as unknown as Record<string, unknown>,
      ],
      [
        'opportunities/opp-existing-target',
        {
          ...validMc.proposedOpportunity,
          id: 'opp-existing-target',
          status: 'published',
          lifecycleState: 'published',
          revisionCount: 2,
          isDemoData: false,
        },
      ],
    ]);

    await expect(
      reviewAndPublishStagingItemServer(
        makeIdentity('admin'),
        {
          stagingId: missingTarget.id,
          decision: 'approve_and_publish',
          reason: 'Missing target should 409.',
          verificationStatus: 'officially_verified',
          verificationMethod: 'Direct ATS check',
          verificationNotes: 'Deadline updated on ATS posting.',
        },
        { db }
      )
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });

    const res = await reviewAndPublishStagingItemServer(
      makeIdentity('admin'),
      {
        stagingId: validMc.id,
        decision: 'approve_and_publish',
        reason: 'Apply verified deadline update.',
        verificationStatus: 'officially_verified',
        verificationMethod: 'Direct ATS deadline confirmation',
        verificationNotes: 'Confirmed extended deadline 2027-01-31 on Sarvam board.',
      },
      { db }
    );

    expect(res.publishedOpportunity?.id).toBe('opp-existing-target');
    const updatedOpp = store.get('opportunities/opp-existing-target') as {
      revisionCount: number;
      lastIngestionStagingId: string;
    };
    expect(updatedOpp.revisionCount).toBe(3);
    expect(updatedOpp.lastIngestionStagingId).toBe(validMc.id);
  });

  it('17. preserves explicit decision validation (rejects missing or unknown decision)', async () => {
    const item = makeStagingItem('stg_dec_01');
    const { db } = createTransactionalMockFirestore([
      [`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${item.id}`, item as unknown as Record<string, unknown>],
    ]);

    await expect(
      reviewAndPublishStagingItemServer(
        makeIdentity('admin'),
        {
          stagingId: item.id,
          decision: 'approve' as unknown as 'approve_and_publish',
          reason: 'Invalid shortcut decision.',
        },
        { db }
      )
    ).rejects.toBeInstanceOf(CatalogueServiceError);
  });

  it('18. fails closed atomically if publicOpportunities projection write throws during publish', async () => {
    const item = makeStagingItem('stg_proj_fail');
    const { db, store } = createTransactionalMockFirestore(
      [[`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${item.id}`, item as unknown as Record<string, unknown>]],
      { failPrefix: 'publicOpportunities/', failRemaining: 1 }
    );

    await expect(
      reviewAndPublishStagingItemServer(
        makeIdentity('admin'),
        {
          stagingId: item.id,
          decision: 'approve_and_publish',
          reason: 'Publish must abort if projection write fails.',
          verificationStatus: 'officially_verified',
          verificationMethod: 'Official board inspection',
          verificationNotes: 'Verified live board details and stipend.',
        },
        { db }
      )
    ).rejects.toThrow(/Simulated Firestore write error/);

    expect(store.has(`opportunities/opp-${item.ingestionIdentityId}`)).toBe(false);
    expect((store.get(`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${item.id}`) as DurableIngestionStagingItem).status).toBe('pending_review');
  });

  it('blocks publication atomically when the current raw capture has changed', async () => {
    const item = makeStagingItem('stg_stale_raw');
    const raw = {
      ...makeRawRecord(item),
      contentHashSha256: 'newer-content-hash',
    };
    const stagingPath = `${FIRESTORE_INGESTION_STAGING_COLLECTION}/${item.id}`;
    const { db, store } = createTransactionalMockFirestore([
      [stagingPath, item as unknown as Record<string, unknown>],
      [`${FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION}/${item.ingestionIdentityId}`, raw as unknown as Record<string, unknown>],
    ]);

    await expect(
      reviewAndPublishStagingItemServer(
        makeIdentity('super_admin'),
        {
          stagingId: item.id,
          decision: 'approve_and_publish',
          verificationStatus: 'officially_verified',
          verificationMethod: 'Direct official board review',
          verificationNotes: 'Inspected official listing and eligibility evidence.',
        },
        { db }
      )
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });

    expect(store.get(stagingPath)?.status).toBe('pending_review');
    expect([...store.keys()].some((k) => k.startsWith('opportunities/'))).toBe(false);
    expect([...store.keys()].some((k) => k.startsWith('publicOpportunities/'))).toBe(false);
    expect([...store.keys()].some((k) => k.startsWith('adminAuditLogs/'))).toBe(false);

    const rejected = await reviewAndPublishStagingItemServer(
      makeIdentity('super_admin'),
      { stagingId: item.id, decision: 'reject', reason: 'Obsolete raw capture revision.' },
      { db }
    );
    expect(rejected.stagingItem.status).toBe('rejected');
  });

  it('19. GET /api/v1/admin/moderation?include=inbox supports cursor pagination, source/proposal filters, targeted raw records, and rejects invalid stagingPageSize', async () => {
    const stgA = makeStagingItem('route_a', {
      sourceId: 'src_a',
      proposalKind: 'new_discovery',
      updatedAt: '2026-12-16T08:05:00.000Z',
    });
    const stgB = makeStagingItem('route_b', {
      sourceId: 'src_b',
      proposalKind: 'material_change_proposal',
      targetOpportunityId: 'opp-t',
      updatedAt: '2026-12-16T08:04:00.000Z',
    });
    const rawA = makeRawRecord(stgA);
    const { db } = createTransactionalMockFirestore([
      [`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${stgA.id}`, stgA as unknown as Record<string, unknown>],
      [`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${stgB.id}`, stgB as unknown as Record<string, unknown>],
      [`${FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION}/${rawA.id}`, rawA as unknown as Record<string, unknown>],
    ]);

    setFirebaseAdminOverridesForTesting({ firestore: db });
    setAdminRoleRegistryOverrideForTesting(
      makeMockRoleRepo({ 'uid-super': 'super_admin' })
    );
    setRequestAuthOverridesForTesting({
      nowSec: 1_760_000_100,
      supabaseAuth: null,
      firebaseAuth: {
        verifyIdToken: async () => ({
          uid: 'uid-super',
          email: 'sharshitsingh007@gmail.com',
          email_verified: true,
          iat: 1_760_000_000,
          exp: 1_760_003_600,
          firebase: { sign_in_provider: 'google.com' },
        }),
      } as never,
    });

    const badRes = await getModerationRoute(
      new NextRequest(
        'http://localhost:3000/api/v1/admin/moderation?include=inbox&stagingPageSize=150',
        { headers: { authorization: `Bearer ${makeJwtToken('uid-super')}` } }
      )
    );
    expect(badRes.status).toBe(400);

    const okRes = await getModerationRoute(
      new NextRequest(
        'http://localhost:3000/api/v1/admin/moderation?include=inbox&stagingStatus=pending_review&sourceId=src_a&stagingPageSize=1',
        { headers: { authorization: `Bearer ${makeJwtToken('uid-super')}` } }
      )
    );
    expect(okRes.status).toBe(200);
    const body = await okRes.json();
    expect(body.data.inbox.stagingItems).toHaveLength(1);
    expect(body.data.inbox.stagingItems[0].id).toBe('route_a');
    expect(body.data.inbox.rawRecords).toHaveLength(1);
    expect(body.data.inbox.stagingPagination.counts.pendingReview).toBe(1);
    expect(body.data.inbox.availability.staging).toBe(true);
    expect(body.data.inbox.availability.rawRecords).toBe(true);
  });

  it('20. GET /api/v1/admin/moderation?export=csv fails closed with HTTP 503 when staging query throws', async () => {
    const { db } = createTransactionalMockFirestore([], {
      simulateMissingCompositeIndex: false,
    });
    const failingDb = {
      ...db,
      collection: (name: string) => {
        if (name === FIRESTORE_INGESTION_STAGING_COLLECTION) {
          return {
            where: () => ({
              limit: () => ({
                get: async () => {
                  throw new Error('Simulated staging read failure');
                },
              }),
            }),
            limit: () => ({
              get: async () => {
                throw new Error('Simulated staging read failure');
              },
            }),
          };
        }
        return (db as unknown as { collection: (n: string) => unknown }).collection(name);
      },
    } as unknown as Firestore;

    setFirebaseAdminOverridesForTesting({ firestore: failingDb });
    setAdminRoleRegistryOverrideForTesting(
      makeMockRoleRepo({ 'uid-super': 'super_admin' })
    );
    setRequestAuthOverridesForTesting({
      nowSec: 1_760_000_100,
      supabaseAuth: null,
      firebaseAuth: {
        verifyIdToken: async () => ({
          uid: 'uid-super',
          email: 'sharshitsingh007@gmail.com',
          email_verified: true,
          iat: 1_760_000_000,
          exp: 1_760_003_600,
          firebase: { sign_in_provider: 'google.com' },
        }),
      } as never,
    });

    const res = await getModerationRoute(
      new NextRequest('http://localhost:3000/api/v1/admin/moderation?export=csv', {
        headers: { authorization: `Bearer ${makeJwtToken('uid-super')}` },
      })
    );
    expect(res.status).toBe(503);
  });

  it('21. GET /api/v1/admin/moderation?export=csv streams RFC-4180 CSV without synthetic BOM when healthy', async () => {
    const stg = makeStagingItem('csv_01');
    const { db } = createTransactionalMockFirestore([
      [`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${stg.id}`, stg as unknown as Record<string, unknown>],
    ]);

    setFirebaseAdminOverridesForTesting({ firestore: db });
    setAdminRoleRegistryOverrideForTesting(
      makeMockRoleRepo({ 'uid-admin': 'admin' })
    );
    setRequestAuthOverridesForTesting({
      nowSec: 1_760_000_100,
      supabaseAuth: null,
      firebaseAuth: {
        verifyIdToken: async () => ({
          uid: 'uid-admin',
          email: 'admin@maukaloop.in',
          email_verified: true,
          iat: 1_760_000_000,
          exp: 1_760_003_600,
          firebase: { sign_in_provider: 'google.com' },
        }),
      } as never,
    });

    const res = await getModerationRoute(
      new NextRequest('http://localhost:3000/api/v1/admin/moderation?export=csv', {
        headers: { authorization: `Bearer ${makeJwtToken('uid-admin')}` },
      })
    );
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text.charCodeAt(0)).not.toBe(0xfeff);
    expect(text.startsWith('candidateId,sourceKind,proposalKind')).toBe(true);
    expect(text).toContain('csv_01');
  });

  it('22. GET /api/v1/admin/ingestion?mode=durable returns stagingPagination, counts, and targeted rawRecords', async () => {
    const stg = makeStagingItem('ing_get_01');
    const raw = makeRawRecord(stg);
    const { db } = createTransactionalMockFirestore([
      [`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${stg.id}`, stg as unknown as Record<string, unknown>],
      [`${FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION}/${raw.id}`, raw as unknown as Record<string, unknown>],
    ]);

    setFirebaseAdminOverridesForTesting({ firestore: db });
    setAdminRoleRegistryOverrideForTesting(
      makeMockRoleRepo({ 'uid-mod': 'moderator' })
    );
    setRequestAuthOverridesForTesting({
      nowSec: 1_760_000_100,
      supabaseAuth: null,
      firebaseAuth: {
        verifyIdToken: async () => ({
          uid: 'uid-mod',
          email: 'moderator@maukaloop.in',
          email_verified: true,
          iat: 1_760_000_000,
          exp: 1_760_003_600,
          firebase: { sign_in_provider: 'google.com' },
        }),
      } as never,
    });

    const res = await getIngestionRoute(
      new NextRequest(
        'http://localhost:3000/api/v1/admin/ingestion?mode=durable&stagingStatus=pending_review&stagingPageSize=5',
        { headers: { authorization: `Bearer ${makeJwtToken('uid-mod')}` } }
      )
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.stagingItems).toHaveLength(1);
    expect(body.data.rawRecords).toHaveLength(1);
    expect(body.data.stagingPagination.counts.pendingReview).toBe(1);
  });

  it('23. POST /api/v1/admin/ingestion review_durable_staging_item enforces 403 for moderator publish and 409 for concurrency conflict', async () => {
    const stg = makeStagingItem('ing_post_01', { updatedAt: '2026-12-16T08:15:00.000Z' });
    const { db } = createTransactionalMockFirestore([
      [`${FIRESTORE_INGESTION_STAGING_COLLECTION}/${stg.id}`, stg as unknown as Record<string, unknown>],
    ]);

    setFirebaseAdminOverridesForTesting({ firestore: db });
    setAdminRoleRegistryOverrideForTesting(
      makeMockRoleRepo({ 'uid-admin': 'admin', 'uid-mod': 'moderator' })
    );
    setRequestAuthOverridesForTesting({
      nowSec: 1_760_000_100,
      supabaseAuth: null,
      firebaseAuth: {
        verifyIdToken: async (tok) => {
          const payload = JSON.parse(
            Buffer.from(tok.split('.')[1], 'base64url').toString('utf8')
          ) as { sub: string };
          return {
            uid: payload.sub,
            email: `${payload.sub}@maukaloop.in`,
            email_verified: true,
            iat: 1_760_000_000,
            exp: 1_760_003_600,
            firebase: { sign_in_provider: 'google.com' },
          };
        },
      } as never,
    });

    const forbidRes = await postIngestionRoute(
      new NextRequest('http://localhost:3000/api/v1/admin/ingestion', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${makeJwtToken('uid-mod')}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          action: 'review_durable_staging_item',
          stagingId: stg.id,
          decision: 'approve_and_publish',
          verificationStatus: 'officially_verified',
          verificationMethod: 'Direct board check',
          verificationNotes: 'Verified live board details.',
        }),
      })
    );
    expect(forbidRes.status).toBe(403);

    const modPostRes = await postModerationRoute(
      new NextRequest('http://localhost:3000/api/v1/admin/moderation', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${makeJwtToken('uid-admin')}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          action: 'moderate_staging_item',
          stagingId: stg.id,
          decision: 'reject',
          reason: 'Stale conflict verification test',
          expectedUpdatedAt: '2026-12-16T07:00:00.000Z',
        }),
      })
    );
    expect(modPostRes.status).toBe(409);
  });

  it('24. verifies Source Studio RBAC separation and removal of synthetic verification defaults in UI files', () => {
    const sourceStudioTsx = readFileSync(
      resolve(ROOT, 'components/DurableSourceWorkspace.tsx'),
      'utf8'
    );
    const stagingQueueTsx = readFileSync(
      resolve(ROOT, 'components/AdminSourceStagingQueue.tsx'),
      'utf8'
    );
    const inspectorsTsx = readFileSync(
      resolve(ROOT, 'components/AdminModerationEntityInspectors.tsx'),
      'utf8'
    );

    expect(sourceStudioTsx).not.toContain('canModerate={canModerate || canManage}');
    expect(sourceStudioTsx).not.toContain('canPublish={canPublish || canManage}');
    expect(stagingQueueTsx).not.toContain('Verified against ${item.sourceName}');
    expect(inspectorsTsx).not.toContain('Manual official source verification from governed ingestion');
  });

  it('25. verifies client helper functions for query params, error taxonomy, raw availability gating, and tab counts', () => {
    const qs = buildUnifiedStagingQueryParams({
      status: 'pending_review',
      proposalKind: 'material_change_proposal',
      sourceId: 'src_sarvam',
      search: 'Sarvam Intern',
      cursor: 'cur_abc',
      pageSize: 50,
    });
    expect(qs.get('include')).toBe('inbox');
    expect(qs.get('stagingStatus')).toBe('pending_review');
    expect(qs.get('proposalKind')).toBe('material_change_proposal');
    expect(qs.get('sourceId')).toBe('src_sarvam');
    expect(qs.get('stagingSearch')).toBe('Sarvam Intern');
    expect(qs.get('stagingCursor')).toBe('cur_abc');
    expect(qs.get('stagingPageSize')).toBe('50');

    expect(classifyModerationApiFailure(401).kind).toBe('auth_expired');
    expect(classifyModerationApiFailure(403).kind).toBe('forbidden');
    expect(classifyModerationApiFailure(409).shouldReloadQueue).toBe(true);
    expect(classifyModerationApiFailure(503).kind).toBe('unavailable');

    const gaps = summarizeAvailabilityGaps({ staging: true, rawRecords: false, truncated: true });
    expect(gaps.isPartial).toBe(true);
    expect(gaps.rawRecordsUnavailable).toBe(true);
    expect(gaps.truncated).toBe(true);

    const counts = computeUnifiedModerationTabCounts({
      stagingCounts: {
        totalMatching: null,
        pendingReview: 92,
        newDiscoveryPending: 79,
        materialChangePending: 12,
        closurePending: 1,
        countMode: 'aggregation',
        truncated: false,
      },
      canonicalPendingCount: 5,
      openReportsCount: 3,
    });
    expect(counts).toEqual({
      all_pending: 100,
      new_discoveries: 79,
      material_changes: 13,
      canonical_review: 5,
      student_reports: 3,
    });
  });
});
