import { describe, expect, it } from 'bun:test';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/v1/users/me/delete/route';
import { setRequestAuthOverridesForTesting } from '@/lib/backend/auth/request-auth';
import { executeDurableAccountDeletion } from '@/lib/backend/services/account-deletion-service';

function encodeSegment(obj: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(obj), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function makeJwt(sub: string): string {
  return `${encodeSegment({ alg: 'RS256', typ: 'JWT' })}.${encodeSegment({
    iss: 'https://securetoken.google.com/maukaloop',
    sub,
    iat: 1_760_000_000,
    exp: 2_000_000_000,
    email: `${sub}@example.com`,
    email_verified: true,
  })}.signature`;
}

function createMockFirestoreForDeletion() {
  const store = new Map<string, any>();
  return {
    collection(name: string) {
      return {
        doc(id: string) {
          const path = `${name}/${id}`;
          return {
            id,
            path,
            async get() {
              const val = store.get(path);
              return { exists: val !== undefined, data: () => val };
            },
            async delete() {
              store.delete(path);
            },
            async set(data: any) {
              store.set(path, data);
            },
          };
        },
        where(field: string, op: string, value: any) {
          const queryObj = {
            limit(limitCount: number) {
              return queryObj;
            },
            startAfter(doc: any) {
              return queryObj;
            },
            async get() {
              const docs: any[] = [];
              for (const [k, v] of store.entries()) {
                if (k.startsWith(`${name}/`) && v && v[field] === value) {
                  docs.push({
                    id: k.split('/')[1],
                    ref: {
                      path: k,
                      delete: async () => {
                        store.delete(k);
                      },
                    },
                    data: () => v,
                  });
                }
              }
              return { empty: docs.length === 0, docs };
            },
          };
          return queryObj;
        },
      };
    },
    batch() {
      const deletes: Array<() => Promise<void>> = [];
      return {
        delete(ref: any) {
          deletes.push(ref.delete);
        },
        async commit() {
          for (const d of deletes) {
            await d();
          }
        },
      };
    },
    async runTransaction(fn: any) {
      const tx = {
        async get(ref: any) {
          const val = store.get(ref.path);
          return { exists: val !== undefined, data: () => val };
        },
        set(ref: any, data: any) {
          store.set(ref.path, data);
        },
      };
      return await fn(tx);
    },
  };
}

describe('EligibleIQ 01B.08A: Secure Account Lifecycle & Durable Deletion', () => {
  it('rejects unauthenticated account deletion requests', async () => {
    setRequestAuthOverridesForTesting({
      firebaseAuth: {
        verifyIdToken: async () => { throw new Error('Invalid token'); },
      } as any,
    });

    const req = new NextRequest('http://localhost/api/v1/users/me/delete', {
      method: 'POST',
      body: JSON.stringify({ confirmationText: 'DELETE MY ACCOUNT' }),
    });

    const res = await POST(req);
    const json = await res.json();
    expect(res.status).toBe(401);
    expect(json.error.code).toBe('UNAUTHENTICATED');

    setRequestAuthOverridesForTesting(null);
  });

  it('rejects deletion when confirmation text is missing or incorrect', async () => {
    setRequestAuthOverridesForTesting({
      nowSec: 1_760_000_100,
      firebaseAuth: {
        verifyIdToken: async (token: string) => {
          const payloadJson = Buffer.from(token.split('.')[1], 'base64url').toString('utf8');
          const parsed = JSON.parse(payloadJson) as { sub: string };
          return {
            uid: parsed.sub,
            email: `${parsed.sub}@example.com`,
            email_verified: true,
            iat: 1_760_000_000,
            exp: 2_000_000_000,
          } as any;
        },
      } as any,
    });

    const token = makeJwt('user-1');
    const req = new NextRequest('http://localhost/api/v1/users/me/delete', {
      method: 'POST',
      body: JSON.stringify({ confirmationText: 'WRONG PHRASE', targetUid: 'user-1' }),
      headers: {
        Authorization: `Bearer ${token}`,
        'x-expected-account-uid': 'user-1',
      },
    });

    const res = await POST(req);
    const json = await res.json();
    expect(res.status).toBe(400);
    expect(json.error.message).toContain('DELETE MY ACCOUNT');

    setRequestAuthOverridesForTesting(null);
  });

  it('executes durable account deletion and cleans up store domains successfully', async () => {
    const db = createMockFirestoreForDeletion();
    await db.collection('users').doc('user-1').set({ uid: 'user-1', name: 'Test Student' });
    await db.collection('applications').doc('app-1').set({ id: 'app-1', studentUid: 'user-1' });

    const job = await executeDurableAccountDeletion({
      db,
      uid: 'user-1',
      email: 'user1@example.com',
      skipAuthProviderDeletion: true,
    });

    expect(job.status).toBe('completed');
    expect(job.firestorePurge.executed).toBe(true);
    expect(job.firestorePurge.documentsDeleted).toBeGreaterThanOrEqual(2);
  });
});
