import { describe, expect, it } from 'bun:test';
import type { Firestore } from 'firebase-admin/firestore';
import {
  acquireWorkerLease,
  assertActiveWorkerLeaseInTransaction,
} from '@/lib/backend/workers/durable-worker-lease';
import { runDurableWorkerJob } from '@/lib/backend/workers/durable-worker-engine';
import { OpportunitySourceRegistryManager } from '@/lib/ingestion/source-registry';

type DocData = Record<string, unknown>;

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function createMockTransactionalFirestore() {
  const store = new Map<string, DocData>();
  let txChain = Promise.resolve();

  const db = {
    collection(name: string) {
      return {
        doc(id: string) {
          const path = `${name}/${id}`;
          return {
            id,
            path,
            async get() {
              const val = store.get(path);
              return {
                id,
                exists: val !== undefined,
                data: () => (val ? deepClone(val) : undefined),
              };
            },
          };
        },
      };
    },
    async runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      const execute = async (): Promise<T> => {
        const pendingSets = new Map<string, { data: DocData; merge?: boolean }>();
        const pendingDeletes = new Set<string>();

        const tx = {
          async get(ref: { id: string; path: string }) {
            const val = store.get(ref.path);
            return {
              id: ref.id,
              exists: val !== undefined,
              data: () => (val ? deepClone(val) : undefined),
            };
          },
          set(ref: { path: string }, data: DocData, opts?: { merge?: boolean }) {
            pendingDeletes.delete(ref.path);
            pendingSets.set(ref.path, { data: deepClone(data), merge: opts?.merge });
          },
          create(ref: { path: string }, data: DocData) {
            if (store.has(ref.path)) {
              throw new Error(`ALREADY_EXISTS: ${ref.path}`);
            }
            pendingDeletes.delete(ref.path);
            pendingSets.set(ref.path, { data: deepClone(data), merge: false });
          },
          delete(ref: { path: string }) {
            pendingSets.delete(ref.path);
            pendingDeletes.add(ref.path);
          },
        };

        const result = await fn(tx);

        for (const delPath of pendingDeletes) {
          store.delete(delPath);
        }
        for (const [setPath, entry] of pendingSets.entries()) {
          if (entry.merge) {
            const prev = store.get(setPath) ?? {};
            store.set(setPath, { ...deepClone(prev), ...entry.data });
          } else {
            store.set(setPath, entry.data);
          }
        }
        return result;
      };

      const next = txChain.then(execute, execute);
      txChain = next.then(
        () => undefined,
        () => undefined
      );
      return next;
    },
  } as unknown as Firestore;

  return { db, store };
}

describe('EligibleIQ 01B.07E: Secure Ingestion and Worker Integration Verification', () => {
  it('prevents worker race conditions and enforces execution fencing', async () => {
    const { db } = createMockTransactionalFirestore();
    const now = 1_700_000_000_000;

    const [res1, res2] = await Promise.all([
      acquireWorkerLease(db, 'upcoming_deadline_check', '2026-12-09T15', now, 30_000),
      acquireWorkerLease(db, 'upcoming_deadline_check', '2026-12-09T15', now, 30_000),
    ]);

    const acquired = [res1, res2].filter((r) => r.state === 'acquired');
    const busy = [res1, res2].filter((r) => r.state === 'busy');
    expect(acquired.length).toBe(1);
    expect(busy.length).toBe(1);

    if (res1.state === 'acquired') {
      let fencedSuccess = false;
      await db.runTransaction(async (tx: any) => {
        await assertActiveWorkerLeaseInTransaction(tx, db, res1.lease, now);
        fencedSuccess = true;
      });
      expect(fencedSuccess).toBe(true);

      let fencedFailed = false;
      try {
        await db.runTransaction(async (tx: any) => {
          await assertActiveWorkerLeaseInTransaction(tx, db, {
            ...res1.lease,
            token: 'forged-token',
          }, now);
        });
      } catch {
        fencedFailed = true;
      }
      expect(fencedFailed).toBe(true);
    }
  });

  it('validates source governance and blocks unapproved sources from ingestion', () => {
    const registry = new OpportunitySourceRegistryManager([]);
    const created = registry.registerSource({
      name: 'Test Ministry Feed',
      sourceCategory: 'official_government_ministry',
      ingestionMethod: 'rss_atom_feed',
      officialWebsiteUrl: 'https://example.gov.in',
      sourceEndpointUrl: 'https://example.gov.in/rss.xml',
      opportunityCategoriesSupported: ['Scholarships'],
      permissionStatus: 'public_rss_feed',
      permissionBasis: 'Public syndication',
      robotsTxtStatus: 'permitted',
      actorUid: 'admin-uid',
      actorEmail: 'admin@eligibleiq.com',
      submitForVerificationImmediately: true,
    });

    expect(created.success).toBe(true);
    const canRun = registry.canSourceRunAutomatedIngestion(created.source!.id);
    expect(canRun.allowed).toBe(false);
  });

  it('maintains idempotency and partial batch resumability in durable workers', async () => {
    const { db } = createMockTransactionalFirestore();
    let now = 1_700_000_000_000;

    const result = await runDurableWorkerJob({
      db,
      jobName: 'stale_listing_identification',
      windowKey: '2026-12-09T16',
      items: [{ id: 'item-1' }, { id: 'item-fail' }, { id: 'item-2' }],
      batchSizeLimit: 2,
      nowMs: () => (now += 100),
      processItem: (item) => {
        if (item.id === 'item-fail') {
          throw new Error('Temporary failure');
        }
        return { outcome: 'succeeded', detail: 'ok' };
      },
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state).toBe('partial');
      expect(result.batchProcessedCount).toBe(2);
    }
  });
});
