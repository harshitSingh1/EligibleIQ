import { afterEach, describe, expect, it } from 'bun:test';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import { NextRequest } from 'next/server';
import { setFirebaseAdminOverridesForTesting } from '@/lib/backend/firebase-admin';
import { collectCatalogueDiagnostics } from '@/lib/admin/catalogue-diagnostics';
import { GET as getCatalogueDiagnosticsRoute } from '@/app/api/v1/admin/catalogue-diagnostics/route';
import { GET as getPublicOpportunitiesRoute } from '@/app/api/v1/opportunities/route';
import { GET as getPublicOpportunityDetailRoute } from '@/app/api/v1/opportunities/[id]/route';
import {
  loadPublishedOpportunityCatalogue,
  upsertAdminOpportunityServer,
} from '@/lib/catalogue/server';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import { invalidateAllPublicCaches } from '@/lib/backend/core/api-utils';
import {
  VERIFIED_FIRST_OPPORTUNITY_ID,
  VERIFIED_FIRST_OPPORTUNITY_INPUT,
} from '@/scripts/activate-first-opportunity';

function makeAdminActor(overrides: Partial<VerifiedServerIdentity> = {}): VerifiedServerIdentity {
  return {
    uid: 'uid-super-owner',
    email: 'sharshitsingh007@gmail.com',
    emailVerified: true,
    displayName: 'Harshit',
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
    ],
    issuedAtSec: 1700000000,
    expiresAtSec: 2100000000,
    tokenHash: 'tok-hash',
    roleStorageAvailable: true,
    ...overrides,
  };
}

function createMockDiagnosticsDb(options?: {
  failCollections?: string[];
  initial?: Array<[string, Record<string, unknown>]>;
}) {
  const store = new Map<string, Record<string, unknown>>(
    (options?.initial ?? []).map(([k, v]) => [k, structuredClone(v)])
  );
  const failing = new Set(options?.failCollections ?? []);

  const queryCollection = (
    colName: string,
    filters: Array<{ field: string; value: unknown }> = [],
    max?: number
  ) => {
    const getEntries = () => {
      if (failing.has(colName)) {
        throw new Error(`Simulated failure reading ${colName}`);
      }
      let entries = Array.from(store.entries()).filter(([k, v]) => {
        if (!k.startsWith(`${colName}/`)) return false;
        const rest = k.slice(colName.length + 1);
        if (rest.includes('/')) return false;
        return filters.every((f) => v[f.field] === f.value);
      });
      if (typeof max === 'number') {
        entries = entries.slice(0, max);
      }
      return entries;
    };

    return {
      where(field: string, _op: string, value: unknown) {
        return queryCollection(colName, [...filters, { field, value }], max);
      },
      limit(n: number) {
        return queryCollection(colName, filters, n);
      },
      count() {
        return {
          async get() {
            const entries = getEntries();
            return { data: () => ({ count: entries.length }) };
          },
        };
      },
      async get() {
        const entries = getEntries();
        return {
          size: entries.length,
          empty: entries.length === 0,
          docs: entries.map(([k, v]) => ({
            id: k.slice(colName.length + 1),
            ref: { path: k },
            data: () => structuredClone(v),
          })),
        };
      },
      doc(id: string) {
        const path = `${colName}/${id}`;
        return {
          path,
          async get() {
            const found = store.get(path);
            return {
              id,
              exists: Boolean(found),
              data: () => (found ? structuredClone(found) : undefined),
            };
          },
          async set(data: Record<string, unknown>) {
            store.set(path, structuredClone(data));
          },
        };
      },
    };
  };

  const db = {
    collection(colName: string) {
      return queryCollection(colName);
    },
    async runTransaction<T>(fn: (tx: {
      get: (ref: { path: string }) => Promise<{ exists: boolean; data: () => Record<string, unknown> | undefined }>;
      set: (ref: { path: string }, data: Record<string, unknown>) => void;
      create: (ref: { path: string }, data: Record<string, unknown>) => void;
      delete: (ref: { path: string }) => void;
    }) => Promise<T>): Promise<T> {
      const tx = {
        async get(ref: { path: string }) {
          const found = store.get(ref.path);
          return {
            exists: Boolean(found),
            data: () => (found ? structuredClone(found) : undefined),
          };
        },
        set(ref: { path: string }, data: Record<string, unknown>) {
          store.set(ref.path, structuredClone(data));
        },
        create(ref: { path: string }, data: Record<string, unknown>) {
          store.set(ref.path, structuredClone(data));
        },
        delete(ref: { path: string }) {
          store.delete(ref.path);
        },
      };
      return fn(tx);
    },
  };

  return { db: db as unknown as Firestore, store };
}

function makeJwtEnvelope(sub: string): string {
  const b64 = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  return `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    sub,
    iss: 'https://securetoken.google.com/maukaloop',
    iat: 1700000000,
    exp: 2100000000,
  })}.mock_rsa_signature_bytes`;
}

function makeMockAuth(opts: {
  uid?: string;
  email?: string;
  emailVerified?: boolean;
}): Auth {
  return {
    async verifyIdToken() {
      return {
        uid: opts.uid ?? 'uid-super-owner',
        email: opts.email ?? 'sharshitsingh007@gmail.com',
        email_verified: opts.emailVerified ?? true,
        iat: 1700000000,
        exp: 2100000000,
        firebase: { sign_in_provider: 'google.com' },
      };
    },
  } as unknown as Auth;
}

afterEach(() => {
  setFirebaseAdminOverridesForTesting(null);
  invalidateAllPublicCaches();
});

describe('admin catalogue diagnostics & first opportunity activation', () => {
  it('enforces RBAC fail-closed on GET /api/v1/admin/catalogue-diagnostics', async () => {
    const unauthReq = new NextRequest('http://127.0.0.1:3000/api/v1/admin/catalogue-diagnostics');
    const unauthRes = await getCatalogueDiagnosticsRoute(unauthReq);
    expect(unauthRes.status).toBe(401);

    // Authenticated non-admin student must receive 403
    const { db } = createMockDiagnosticsDb({
      initial: [
        [
          'admins/uid-student-1',
          {
            uid: 'uid-student-1',
            email: 'student@example.edu',
            role: 'none',
            status: 'revoked',
          },
        ],
      ],
    });
    setFirebaseAdminOverridesForTesting({
      auth: makeMockAuth({ uid: 'uid-student-1', email: 'student@example.edu' }),
      firestore: db,
    });

    const studentReq = new NextRequest('http://127.0.0.1:3000/api/v1/admin/catalogue-diagnostics', {
      headers: { Authorization: `Bearer ${makeJwtEnvelope('uid-student-1')}` },
    });
    const studentRes = await getCatalogueDiagnosticsRoute(studentReq);
    expect(studentRes.status).toBe(403);
  });

  it('reports unavailable (never 0) when individual Firestore collection queries fail', async () => {
    const { db } = createMockDiagnosticsDb({
      failCollections: ['publicOpportunities', 'sources'],
    });
    const diag = await collectCatalogueDiagnostics({ db });

    expect(diag.collections.opportunities.status).toBe('available');
    expect(diag.collections.opportunities.total).toBe(0);
    expect(diag.collections.publicOpportunities.status).toBe('unavailable');
    expect(diag.collections.publicOpportunities.total).toBeNull();
    expect(diag.collections.sources.status).toBe('unavailable');
    expect(diag.collections.sources.total).toBeNull();
    expect(diag.diagnosis.emptyOpportunitiesCollection).toBe(true);
    expect(diag.diagnosis.publicProjectionOutOfSync).toBeNull();
  });

  it('computes accurate breakdowns and activates JNCASR SRFP 2027 end-to-end through authorized server workflow', async () => {
    const { db, store } = createMockDiagnosticsDb({
      initial: [
        [
          'admins/uid-super-owner',
          {
            uid: 'uid-super-owner',
            email: 'sharshitsingh007@gmail.com',
            role: 'super_admin',
            status: 'active',
            assignedByUid: 'uid-super-owner',
            assignedByEmail: 'sharshitsingh007@gmail.com',
            assignedAt: '2026-12-01T00:00:00.000Z',
            updatedAt: '2026-12-01T00:00:00.000Z',
          },
        ],
        [
          'sources/src-jncasr',
          {
            id: 'src-jncasr',
            name: 'JNCASR Official Announcements',
            lifecycleState: 'Active',
            verificationStatus: 'verified',
            ingestionMethod: 'permitted_public_web_crawler',
          },
        ],
      ],
    });
    setFirebaseAdminOverridesForTesting({
      auth: makeMockAuth({
        uid: 'uid-super-owner',
        email: 'sharshitsingh007@gmail.com',
      }),
      firestore: db,
    });

    // 1. Before activation: diagnostics accurately show 0 opportunities and 1 approved source
    const beforeReq = new NextRequest('http://127.0.0.1:3000/api/v1/admin/catalogue-diagnostics', {
      headers: { Authorization: `Bearer ${makeJwtEnvelope('uid-super-owner')}` },
    });
    const beforeRes = await getCatalogueDiagnosticsRoute(beforeReq);
    expect(beforeRes.status).toBe(200);
    const beforeBody = (await beforeRes.json()) as {
      success: boolean;
      data: Awaited<ReturnType<typeof collectCatalogueDiagnostics>>;
    };
    expect(beforeBody.success).toBe(true);
    expect(beforeBody.data.collections.opportunities.total).toBe(0);
    expect(beforeBody.data.collections.sources.breakdown?.approved).toBe(1);
    expect(beforeBody.data.diagnosis.emptyOpportunitiesCollection).toBe(true);

    // 2. Authorized owner publishes JNCASR SRFP 2027 through upsertAdminOpportunityServer
    const result = await upsertAdminOpportunityServer(
      makeAdminActor(),
      {
        ...VERIFIED_FIRST_OPPORTUNITY_INPUT,
        targetStatus: 'published',
      },
      { db, nowIso: '2026-12-14T15:30:00.000Z' }
    );

    expect(result.opportunity.id).toBe(VERIFIED_FIRST_OPPORTUNITY_ID);
    expect(result.opportunity.status).toBe('published');
    expect(result.publicProjectionSynced).toBe(true);
    expect(store.has(`opportunities/${VERIFIED_FIRST_OPPORTUNITY_ID}`)).toBe(true);
    expect(store.has(`publicOpportunities/${VERIFIED_FIRST_OPPORTUNITY_ID}`)).toBe(true);

    // 3. Public projection strips private verification evidence/notes
    const publicDoc = store.get(`publicOpportunities/${VERIFIED_FIRST_OPPORTUNITY_ID}`);
    expect(publicDoc?.verificationNotes).toBeUndefined();
    expect(publicDoc?.supportingEvidence).toBeUndefined();
    expect(publicDoc?.verifiedBy).toBeUndefined();

    // 4. Published catalogue and public GET /api/v1/opportunities + detail return it cleanly
    const liveList = await loadPublishedOpportunityCatalogue({ db });
    expect(liveList).toHaveLength(1);
    expect(liveList[0].id).toBe(VERIFIED_FIRST_OPPORTUNITY_ID);

    const listRes = await getPublicOpportunitiesRoute(
      new NextRequest('http://127.0.0.1:3000/api/v1/opportunities?page=1&pageSize=20')
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      success: boolean;
      data: { opportunities: Array<{ id: string; title: string; verificationNotes?: string }> };
      meta: { pagination: { totalItems: number } };
    };
    expect(listJson.success).toBe(true);
    expect(listJson.meta.pagination.totalItems).toBe(1);
    expect(listJson.data.opportunities[0].id).toBe(VERIFIED_FIRST_OPPORTUNITY_ID);
    expect(listJson.data.opportunities[0].verificationNotes).toBeUndefined();

    const detailRes = await getPublicOpportunityDetailRoute(
      new NextRequest(`http://127.0.0.1:3000/api/v1/opportunities/${VERIFIED_FIRST_OPPORTUNITY_ID}`),
      { params: Promise.resolve({ id: VERIFIED_FIRST_OPPORTUNITY_ID }) }
    );
    expect(detailRes.status).toBe(200);
    const detailJson = (await detailRes.json()) as {
      success: boolean;
      data: { opportunity: { id: string; officialUrl: string; applicationUrl?: string } };
    };
    expect(detailJson.data.opportunity.id).toBe(VERIFIED_FIRST_OPPORTUNITY_ID);
    expect(detailJson.data.opportunity.officialUrl).toBe(
      'https://www.jncasr.ac.in/announcements/applications-srfp-2027-opened'
    );
    expect(detailJson.data.opportunity.applicationUrl).toBe('https://srfp.aitchnu.tech/landing');

    // 5. After activation: diagnostics confirm 1 published & livePublicEligible and 1 publicOpportunities
    const afterDiag = await collectCatalogueDiagnostics({ db });
    expect(afterDiag.collections.opportunities.total).toBe(1);
    expect(afterDiag.collections.opportunities.breakdown?.published).toBe(1);
    expect(afterDiag.collections.opportunities.breakdown?.livePublicEligible).toBe(1);
    expect(afterDiag.collections.publicOpportunities.total).toBe(1);
    expect(afterDiag.diagnosis.emptyOpportunitiesCollection).toBe(false);
    expect(afterDiag.diagnosis.publicProjectionOutOfSync).toBe(false);
  });
});
