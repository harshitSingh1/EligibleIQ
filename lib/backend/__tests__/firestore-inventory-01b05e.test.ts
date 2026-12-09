import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'bun:test';
import {
  EXPECTED_FIRESTORE_DATABASE_ID,
  EXPECTED_FIRESTORE_PROJECT_ID,
  inspectFirestoreInventory,
  runReadOnlyOperatorInventory,
  type InventoryReader,
  type ReadOnlyFirestoreClient,
  type ReadOnlyQuery,
} from '../services/firestore-inventory';

function createInstrumentedReadOnlyMockFirestore(
  collections: Record<string, Array<{ id: string; data: Record<string, unknown> }>>
) {
  let writeAttempts = 0;
  let readCalls = 0;

  const makeQuery = (
    colPath: string,
    cursor: string | null = null,
    limitCount = 100
  ): ReadOnlyQuery => ({
    orderBy: () => makeQuery(colPath, cursor, limitCount),
    startAfter: (nextCursor: string) => makeQuery(colPath, nextCursor, limitCount),
    limit: (n: number) => makeQuery(colPath, cursor, n),
    get: async () => {
      readCalls += 1;
      const all = [...(collections[colPath] ?? [])].sort((a, b) =>
        a.id.localeCompare(b.id)
      );
      const filtered = cursor ? all.filter((d) => d.id > cursor) : all;
      const sliced = filtered.slice(0, limitCount);
      return {
        docs: sliced.map((d) => ({
          id: d.id,
          data: () => structuredClone(d.data),
        })),
      };
    },
  });

  const client = {
    collection: (colPath: string) => ({
      ...makeQuery(colPath),
      doc: (id: string) => ({
        collection: (sub: string) => makeQuery(`${colPath}/${id}/${sub}`),
        set: () => {
          writeAttempts += 1;
          throw new Error('Write prohibited in read-only inventory');
        },
        update: () => {
          writeAttempts += 1;
          throw new Error('Write prohibited in read-only inventory');
        },
        delete: () => {
          writeAttempts += 1;
          throw new Error('Write prohibited in read-only inventory');
        },
      }),
    }),
    batch: () => {
      writeAttempts += 1;
      throw new Error('Batch write prohibited in read-only inventory');
    },
    runTransaction: () => {
      writeAttempts += 1;
      throw new Error('Transaction prohibited in read-only inventory');
    },
  };

  return {
    client: client as unknown as ReadOnlyFirestoreClient,
    getWriteAttempts: () => writeAttempts,
    getReadCalls: () => readCalls,
  };
}

describe('01B.05E/F read-only inventory and deployment readiness', () => {
  it('reports ownership conflicts and tombstones without exposing document payloads', async () => {
    const reader: InventoryReader = async (domain) => ({
      documents:
        domain === 'studentApplicationDetails'
          ? [
              {
                id: 'legacy',
                data: {
                  userId: 'student_a',
                  opportunityId: 'opp_a',
                  deleted: true,
                  notes: 'private note',
                },
              },
            ]
          : domain === 'legacyApplications'
            ? [
                {
                  id: 'app-opp_a',
                  parentUid: 'student_a',
                  data: { userId: 'student_b', opportunityId: 'opp_a' },
                },
              ]
            : [],
      nextCursor: null,
    });
    const result = await inspectFirestoreInventory(reader);
    expect(result.complete).toBe(true);
    expect(result.mode).toBe('read-only');
    expect(
      result.reports.find((r) => r.domain === 'studentApplicationDetails')
    ).toMatchObject({ count: 1, noncanonicalIds: 1, tombstones: 1 });
    expect(
      result.reports.find((r) => r.domain === 'legacyApplications')
        ?.ownershipIssues
    ).toBe(1);
    expect(JSON.stringify(result)).not.toContain('private note');
    expect(JSON.stringify(result)).not.toContain('student_a');
  });

  it('marks bounded scans incomplete and rejects repeated cursors', async () => {
    const reader: InventoryReader = async () => ({
      documents: [],
      nextCursor: 'same',
    });
    expect((await inspectFirestoreInventory(reader, 1, 1)).complete).toBe(false);
    await expect(inspectFirestoreInventory(reader, 1, 2)).rejects.toThrow(
      'cursor did not advance'
    );
    await expect(inspectFirestoreInventory(reader, 501)).rejects.toThrow(
      'Invalid inventory bounds'
    );
  });

  it('detects duplicate applications, invalid timestamps, inconsistent opportunity IDs, malformed memberships, and legacy schema differences without leaking PII', async () => {
    const reader: InventoryReader = async (domain) => {
      if (domain === 'applications') {
        return {
          documents: [
            {
              id: 'student_1_opp_1',
              data: {
                userId: 'student_1',
                opportunityId: 'opp_1',
                updatedAt: 'not-a-timestamp',
                notes: 'super secret student note',
              },
            },
            {
              id: 'legacy_dup_app',
              data: {
                userId: 'student_1',
                opportunityId: 'opp_1',
                savedAt: '2026-10-10T10:00:00.000Z',
              },
            },
            {
              id: 'student_1_opp_mismatch',
              data: {
                userId: 'student_1',
                opportunityId: 'opp_different',
                updatedAt: '2026-10-10T10:00:00.000Z',
              },
            },
          ],
          nextCursor: null,
        };
      }
      if (domain === 'legacyApplications') {
        return {
          documents: [
            {
              id: 'app-opp_1',
              parentUid: 'student_1',
              data: {
                userId: 'student_1',
                opportunityId: 'opp_1',
                updatedAt: '2026-10-09T10:00:00.000Z',
              },
            },
          ],
          nextCursor: null,
        };
      }
      if (domain === 'organizationMemberships') {
        return {
          documents: [
            {
              id: 'org_a_user_1',
              data: {
                organizationId: 'org_a',
                userId: 'user_1',
                role: 'invalid_role',
                status: 'unknown_status',
                joinedAt: 'invalid-date',
              },
            },
          ],
          nextCursor: null,
        };
      }
      if (domain === 'opportunities') {
        return {
          documents: [
            {
              id: 'opp_1',
              data: { id: 'opp_wrong_id', lastVerifiedAt: 'bad-ts' },
            },
          ],
          nextCursor: null,
        };
      }
      return { documents: [], nextCursor: null };
    };

    const summary = await inspectFirestoreInventory(reader);
    expect(summary.complete).toBe(true);
    expect(summary.crossDomainDuplicateApplications).toBe(1);

    const appsReport = summary.reports.find((r) => r.domain === 'applications')!;
    expect(appsReport.duplicateApplications).toBe(1);
    expect(appsReport.invalidTimestamps).toBe(1);
    expect(appsReport.inconsistentOpportunityIds).toBe(1);
    expect(appsReport.noncanonicalIds).toBe(2);
    expect(appsReport.legacySchemaDifferences).toBeGreaterThanOrEqual(2);

    const orgReport = summary.reports.find(
      (r) => r.domain === 'organizationMemberships'
    )!;
    expect(orgReport.malformedMemberships).toBe(1);
    expect(orgReport.invalidTimestamps).toBe(1);
    expect(orgReport.legacySchemaDifferences).toBe(1);

    const oppReport = summary.reports.find((r) => r.domain === 'opportunities')!;
    expect(oppReport.inconsistentOpportunityIds).toBe(1);
    expect(oppReport.invalidTimestamps).toBe(1);

    const serialized = JSON.stringify(summary);
    expect(serialized).not.toContain('super secret student note');
    expect(serialized).not.toContain('student_1');
    expect(serialized).not.toContain('org_a');
  });

  it('validates explicit project/database identity, supports zero-read dry-run, paginates boundedly, and executes zero database writes', async () => {
    const mock = createInstrumentedReadOnlyMockFirestore({
      users: [
        { id: 'u1', data: { uid: 'u1', email: 'u1@example.edu' } },
        { id: 'u2', data: { uid: 'u2', email: 'u2@example.edu' } },
      ],
      'users/u1/applications': [
        { id: 'app-opp1', data: { userId: 'u1', opportunityId: 'opp1' } },
      ],
      'users/u2/applications': [
        { id: 'app-opp2', data: { userId: 'u2', opportunityId: 'opp2' } },
      ],
      applications: [
        { id: 'u1_opp1', data: { userId: 'u1', opportunityId: 'opp1' } },
      ],
    });

    // Rejects wrong project or database IDs
    await expect(
      runReadOnlyOperatorInventory(mock.client, {
        projectId: 'wrong-project',
        databaseId: EXPECTED_FIRESTORE_DATABASE_ID,
      })
    ).rejects.toThrow('projectId');

    await expect(
      runReadOnlyOperatorInventory(mock.client, {
        projectId: EXPECTED_FIRESTORE_PROJECT_ID,
        databaseId: '(default)',
      })
    ).rejects.toThrow('databaseId');

    // Default / explicit dry-run performs zero reads and zero writes
    const dryPlan = await runReadOnlyOperatorInventory(mock.client, {
      projectId: EXPECTED_FIRESTORE_PROJECT_ID,
      databaseId: EXPECTED_FIRESTORE_DATABASE_ID,
      dryRun: true,
      pageSize: 1,
      maxPages: 10,
    });
    expect(dryPlan.dryRun).toBe(true);
    expect(dryPlan.mode).toBe('read-only');
    if (dryPlan.dryRun) {
      expect(dryPlan.executedReads).toBe(0);
    }
    expect(mock.getReadCalls()).toBe(0);
    expect(mock.getWriteAttempts()).toBe(0);

    // Non-dry-run bounded paginated scan performs reads only and zero writes
    const liveDryMockScan = await runReadOnlyOperatorInventory(mock.client, {
      projectId: EXPECTED_FIRESTORE_PROJECT_ID,
      databaseId: EXPECTED_FIRESTORE_DATABASE_ID,
      dryRun: false,
      pageSize: 1,
      maxPages: 10,
    });
    expect(liveDryMockScan.dryRun).toBe(false);
    expect(mock.getReadCalls()).toBeGreaterThan(0);
    expect(mock.getWriteAttempts()).toBe(0);
    if (!liveDryMockScan.dryRun) {
      expect(liveDryMockScan.complete).toBe(true);
      expect(liveDryMockScan.crossDomainDuplicateApplications).toBe(1);
      expect(
        liveDryMockScan.reports.find((r) => r.domain === 'users')?.count
      ).toBe(2);
      expect(
        liveDryMockScan.reports.find((r) => r.domain === 'legacyApplications')
          ?.count
      ).toBe(2);
      expect(JSON.stringify(liveDryMockScan)).not.toContain('u1@example.edu');
    }
  });

  it('verifies firebase.json named-database index wiring, firestore.indexes.json validity, and CI workflow invariants (01B.05F)', () => {
    const firebaseJson = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), 'firebase.json'), 'utf8')
    ) as {
      firestore: Array<{ database: string; rules: string; indexes: string }>;
    };
    expect(firebaseJson.firestore[0]).toEqual({
      database: EXPECTED_FIRESTORE_DATABASE_ID,
      rules: 'firestore.rules',
      indexes: 'firestore.indexes.json',
    });

    const indexesJson = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), 'firestore.indexes.json'), 'utf8')
    ) as { indexes: unknown[]; fieldOverrides: unknown[] };
    expect(Array.isArray(indexesJson.indexes)).toBe(true);
    expect(Array.isArray(indexesJson.fieldOverrides)).toBe(true);

    const pgWorkflow = fs.readFileSync(
      path.join(process.cwd(), '.github', 'workflows', 'postgres-security.yml'),
      'utf8'
    );
    expect(pgWorkflow).toContain("-f - <<'SQL'");
    expect(pgWorkflow).toContain("VALUES (:'mig_version', :'mig_name', :'mig_checksum', 0);");

    const rulesWorkflow = fs.readFileSync(
      path.join(process.cwd(), '.github', 'workflows', 'firestore-rules.yml'),
      'utf8'
    );
    expect(rulesWorkflow).toContain('firestore.indexes.json');
    expect(rulesWorkflow).toContain('demo-eligibleiq-rules-test');
  });
});

