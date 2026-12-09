import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import fs from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type { Auth, DecodedIdToken, UserRecord } from 'firebase-admin/auth';
import {
  GET as usersMeGet,
  PATCH as usersMePatch,
} from '@/app/api/v1/users/me/route';
import {
  DELETE as usersAppsDelete,
  GET as usersAppsGet,
  POST as usersAppsPost,
} from '@/app/api/v1/users/me/applications/route';
import { setFirebaseAdminOverridesForTesting } from '@/lib/backend/firebase-admin';
import {
  setRequestAuthOverridesForTesting,
  type SupabaseAuthVerifier,
} from '@/lib/backend/auth/request-auth';
import { resetAdminRoleRegistryForTests } from '@/lib/backend/auth/auth-service';
import { AUTH_COOKIE_NAMES } from '@/lib/auth/supabase-auth-server';
import {
  DEFAULT_STUDENT_PROFILE,
  type TrackedApplication,
} from '@/lib/opportunities-data';
import {
  clearGuestDataFromStorage,
  evictDeletedApplicationFromLocalCaches,
  executeGuestToAccountMigration,
  getPendingMigrationRecordsForUser,
  GUEST_APPS_STORAGE_KEY,
  GUEST_COLLECTIONS_STORAGE_KEY,
  GUEST_PROFILE_STORAGE_KEY,
  GUEST_REMINDERS_STORAGE_KEY,
  isolateAccountCachesOnLogout,
  loadGuestApplicationsFromStorage,
  loadGuestDomainsForMigration,
  MigrationPartialFailureError,
  resetGuestMigrationMemoryStores,
  saveGuestApplicationsToStorage,
  saveGuestCollectionsToStorage,
  saveGuestPersonalRemindersToStorage,
  saveGuestPreferencesToStorage,
  saveGuestProfileToStorage,
  savePendingMigrationRecordsForUser,
  setLastAuthenticatedUid,
} from '@/lib/auth/guest-migration';

class MockLocalStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

function resolveSentinels(value: unknown, serverIso: string): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => resolveSentinels(item, serverIso));
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown> & {
      constructor?: { name?: string };
      isEqual?: unknown;
    };
    const ctorName = obj.constructor?.name ?? '';
    if (
      value === FieldValue.serverTimestamp() ||
      ctorName.includes('ServerTimestamp') ||
      ctorName.includes('Transform') ||
      (typeof obj.isEqual === 'function' && Object.keys(obj).length <= 2)
    ) {
      return serverIso;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) {
        out[k] = resolveSentinels(v, serverIso);
      }
    }
    return out;
  }
  return value;
}

class MockDocSnapshot {
  constructor(
    public readonly id: string,
    private readonly raw: Record<string, unknown> | undefined
  ) {}
  get exists(): boolean {
    return this.raw !== undefined;
  }
  data(): Record<string, unknown> | undefined {
    return this.raw ? structuredClone(this.raw) : undefined;
  }
  get(field: string): unknown {
    return this.raw?.[field];
  }
}

class MockQuerySnapshot {
  constructor(public readonly docs: MockDocSnapshot[]) {}
  get size(): number {
    return this.docs.length;
  }
  get empty(): boolean {
    return this.docs.length === 0;
  }
}

interface QueryFilter {
  field: string;
  op: '==' | '>=';
  value: unknown;
}

class MockFirestore {
  private readonly cols = new Map<string, Map<string, Record<string, unknown>>>();
  private txCounter = 0;

  colMap(colPath: string): Map<string, Record<string, unknown>> {
    let m = this.cols.get(colPath);
    if (!m) {
      m = new Map();
      this.cols.set(colPath, m);
    }
    return m;
  }

  seed(colPath: string, id: string, data: Record<string, unknown>): void {
    this.colMap(colPath).set(id, structuredClone(data));
  }

  read(colPath: string, id: string): Record<string, unknown> | undefined {
    const val = this.colMap(colPath).get(id);
    return val ? structuredClone(val) : undefined;
  }

  private queryDocs(
    colPath: string,
    filters: QueryFilter[],
    limitCount?: number
  ): MockQuerySnapshot {
    const docs: MockDocSnapshot[] = [];
    for (const [id, raw] of this.colMap(colPath).entries()) {
      const ok = filters.every((f) => {
        if (f.op === '==') return raw[f.field] === f.value;
        return String(raw[f.field] ?? '') >= String(f.value ?? '');
      });
      if (ok) docs.push(new MockDocSnapshot(id, raw));
    }
    const sliced = limitCount !== undefined ? docs.slice(0, limitCount) : docs;
    return new MockQuerySnapshot(sliced);
  }

  private makeDocRef(colPath: string, id: string): Record<string, unknown> {
    return {
      __col: colPath,
      id,
      path: `${colPath}/${id}`,
      get: async () => new MockDocSnapshot(id, this.colMap(colPath).get(id)),
      collection: (sub: string) => this.makeColRef(`${colPath}/${id}/${sub}`),
      set: async (
        data: Record<string, unknown>,
        opts?: { merge?: boolean }
      ) => {
        const nowIso = `2026-10-15T12:00:${String(this.txCounter++).padStart(2, '0')}.000Z`;
        const resolved = resolveSentinels(data, nowIso) as Record<string, unknown>;
        const existing = this.colMap(colPath).get(id);
        this.colMap(colPath).set(
          id,
          opts?.merge && existing ? { ...existing, ...resolved } : resolved
        );
      },
      delete: async () => {
        this.colMap(colPath).delete(id);
      },
    };
  }

  private makeQuery(
    colPath: string,
    filters: QueryFilter[] = [],
    limitCount?: number
  ): Record<string, unknown> {
    return {
      __col: colPath,
      __filters: filters,
      __limit: limitCount,
      where: (field: string, op: '==' | '>=', value: unknown) =>
        this.makeQuery(
          colPath,
          [...filters, { field, op, value }],
          limitCount
        ),
      limit: (n: number) => this.makeQuery(colPath, filters, n),
      get: async () => this.queryDocs(colPath, filters, limitCount),
    };
  }

  private makeColRef(colPath: string): Record<string, unknown> {
    return {
      __col: colPath,
      doc: (id: string) => this.makeDocRef(colPath, id),
      where: (field: string, op: '==' | '>=', value: unknown) =>
        this.makeQuery(colPath, [{ field, op, value }]),
      limit: (n: number) => this.makeQuery(colPath, [], n),
      get: async () => this.queryDocs(colPath, [], undefined),
    };
  }

  collection(colPath: string) {
    return this.makeColRef(colPath);
  }

  async runTransaction<T>(
    fn: (tx: Record<string, unknown>) => Promise<T>
  ): Promise<T> {
    const staged: Array<{
      kind: 'set' | 'delete';
      col: string;
      id: string;
      data?: Record<string, unknown>;
      merge?: boolean;
    }> = [];
    const nowIso = new Date(1_760_100_000_000 + this.txCounter++ * 1000).toISOString();

    const tx = {
      get: async (target: { __col: string; id?: string; __filters?: QueryFilter[]; __limit?: number }) => {
        if (target.id !== undefined) {
          return new MockDocSnapshot(
            target.id,
            this.colMap(target.__col).get(target.id)
          );
        }
        return this.queryDocs(
          target.__col,
          target.__filters ?? [],
          target.__limit
        );
      },
      set: (
        ref: { __col: string; id: string },
        data: Record<string, unknown>,
        opts?: { merge?: boolean }
      ) => {
        staged.push({
          kind: 'set',
          col: ref.__col,
          id: ref.id,
          data: resolveSentinels(structuredClone(data), nowIso) as Record<string, unknown>,
          merge: Boolean(opts?.merge),
        });
      },
      delete: (ref: { __col: string; id: string }) => {
        staged.push({
          kind: 'delete',
          col: ref.__col,
          id: ref.id,
        });
      },
    };

    const result = await fn(tx);

    for (const op of staged) {
      const m = this.colMap(op.col);
      if (op.kind === 'delete') {
        m.delete(op.id);
      } else if (op.kind === 'set' && op.data) {
        const prev = m.get(op.id);
        m.set(op.id, op.merge && prev ? { ...prev, ...op.data } : op.data);
      }
    }

    return result;
  }
}

function encodeSeg(obj: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
}

function makeTestJwt(payload: Record<string, unknown>): string {
  return `${encodeSeg({ alg: 'RS256', typ: 'JWT' })}.${encodeSeg(payload)}.sig_real_test_123456`;
}

const FIXED_NOW_SEC = 1_760_000_100;

interface MockFirebaseIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
}

interface MockSupabaseIdentity {
  supabaseUserId: string;
  canonicalUid: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
}

function configureProviders(
  db: MockFirestore | null,
  options: {
    firebaseUsers?: MockFirebaseIdentity[];
    supabaseUsers?: MockSupabaseIdentity[];
  }
) {
  const fbMap = new Map((options.firebaseUsers ?? []).map((u) => [u.uid, u]));
  const sbMap = new Map(
    (options.supabaseUsers ?? []).map((u) => [u.supabaseUserId, u])
  );

  const mockAuth = {
    verifyIdToken: async (token: string) => {
      const payload = JSON.parse(
        Buffer.from(token.split('.')[1], 'base64url').toString('utf8')
      ) as { sub: string; iss?: string };
      if (!payload.iss?.includes('securetoken.google.com')) {
        throw Object.assign(new Error('Invalid Firebase token'), {
          code: 'auth/argument-error',
        });
      }
      const user = fbMap.get(payload.sub);
      if (!user) {
        throw Object.assign(new Error('Firebase user not found'), {
          code: 'auth/user-not-found',
        });
      }
      return {
        uid: user.uid,
        email: user.email,
        email_verified: user.emailVerified,
        name: user.displayName ?? user.email,
        iat: FIXED_NOW_SEC - 60,
        exp: FIXED_NOW_SEC + 3600,
      } as unknown as DecodedIdToken;
    },
    getUser: async (uid: string) => {
      const user = fbMap.get(uid);
      if (!user) {
        throw Object.assign(new Error('Not found'), { code: 'auth/user-not-found' });
      }
      return {
        uid: user.uid,
        email: user.email,
        emailVerified: user.emailVerified,
        disabled: false,
        displayName: user.displayName ?? user.email,
      } as unknown as UserRecord;
    },
  } as unknown as Auth;

  const mockSupabaseAuth: SupabaseAuthVerifier = {
    getUser: async (token: string) => {
      const payload = JSON.parse(
        Buffer.from(token.split('.')[1], 'base64url').toString('utf8')
      ) as { sub: string };
      const sb = sbMap.get(payload.sub);
      if (!sb) {
        return {
          data: { user: null },
          error: { status: 401, message: 'Invalid Supabase session' },
        };
      }
      return {
        data: {
          user: {
            id: sb.supabaseUserId,
            email: sb.email,
            email_confirmed_at: sb.emailVerified
              ? '2026-10-01T00:00:00.000Z'
              : null,
            app_metadata: { provider: 'email' },
          },
        },
        error: null,
      };
    },
  };

  setFirebaseAdminOverridesForTesting({
    auth: mockAuth,
    firestore: db as unknown as Firestore | null,
  });

  setRequestAuthOverridesForTesting({
    nowSec: FIXED_NOW_SEC,
    firebaseAuth: mockAuth,
    supabaseAuth: mockSupabaseAuth,
    resolveSupabaseSession: async ({ supabaseUserId, emailVerified }) => {
      const sb = sbMap.get(supabaseUserId);
      if (!sb || !emailVerified) {
        return { ok: false, reason: 'invalid' };
      }
      return {
        ok: true,
        firebaseUid: sb.canonicalUid,
        displayName: sb.displayName ?? null,
        sessionExpiresAtSec: FIXED_NOW_SEC + 3600,
      };
    },
  });
}

function seedLiveOpportunity(
  db: MockFirestore,
  id: string,
  title = 'National AI Fellowship'
) {
  db.seed('opportunities', id, {
    id,
    title,
    organization: 'National Science Foundation',
    category: 'Fellowships',
    classification: 'National Research Fellowship',
    summary: 'Funded research fellowship for undergraduate and graduate students.',
    location: 'Bengaluru / Hybrid',
    workMode: 'Hybrid',
    compensation: 'INR 45,000 / month',
    compensationType: 'Stipend',
    deadline: '2026-12-15',
    deadlineType: 'Officially announced',
    eligibleStages: ['Third Year', 'Final Year'],
    eligibleDegrees: ['B.Tech', 'M.Sc'],
    eligibleBatches: [2026, 2027],
    maxExperienceMonths: 24,
    requiredSkills: ['Python', 'Research'],
    requiredExam: 'None',
    officialUrl: 'https://example.org/apply/' + id,
    sourceType: 'Official source',
    sourceName: 'Official Portal',
    lastChecked: '2026-10-10',
    status: 'published',
    lifecycleState: 'published',
    verificationStatus: 'officially_verified',
    lastVerifiedAt: '2026-10-10T00:00:00.000Z',
  });
}

function makeFirebaseReq(
  url: string,
  method: string,
  uid: string,
  body?: unknown
): NextRequest {
  const jwt = makeTestJwt({
    iss: 'https://securetoken.google.com/maukaloop',
    sub: uid,
    iat: FIXED_NOW_SEC - 60,
    exp: FIXED_NOW_SEC + 3600,
  });
  return new NextRequest(url, {
    method,
    headers: {
      authorization: `Bearer ${jwt}`,
      'x-expected-account-uid': uid,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

function makeSupabaseCookieReq(
  url: string,
  method: string,
  supabaseUserId: string,
  expectedCanonicalUid: string,
  options?: {
    body?: unknown;
    origin?: string | null;
    secFetchSite?: string;
    omitExpectedUidHeader?: boolean;
  }
): NextRequest {
  const jwt = makeTestJwt({
    iss: 'https://maukaloop.supabase.co/auth/v1',
    sub: supabaseUserId,
    iat: FIXED_NOW_SEC - 60,
    exp: FIXED_NOW_SEC + 3600,
  });
  const headers: Record<string, string> = {
    cookie: `${AUTH_COOKIE_NAMES.accessToken}=${jwt}`,
    host: 'localhost:3000',
    'x-forwarded-proto': 'http',
  };
  if (!options?.omitExpectedUidHeader) {
    headers['x-expected-account-uid'] = expectedCanonicalUid;
  }
  if (options?.origin !== null) {
    headers['origin'] = options?.origin ?? 'http://localhost:3000';
  }
  if (options?.secFetchSite) {
    headers['sec-fetch-site'] = options.secFetchSite;
  }
  if (options?.body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  return new NextRequest(url, {
    method,
    headers,
    ...(options?.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
}

describe('Prompt 01B.04 Student Persistence Integration Verification', () => {
  let prevWindow: unknown;
  let prevCustomEnvUrl: string | undefined;

  beforeEach(() => {
    resetAdminRoleRegistryForTests();
    resetGuestMigrationMemoryStores();
    prevWindow = (globalThis as { window?: unknown }).window;
    const mockStorage = new MockLocalStorage();
    (globalThis as { window?: unknown }).window = {
      localStorage: mockStorage,
      sessionStorage: new MockLocalStorage(),
    };
    prevCustomEnvUrl = process.env.SUPABASE_URL;
    process.env.SUPABASE_URL = 'https://maukaloop.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'sb_publishable_test_key_01b04';
  });

  afterEach(() => {
    setFirebaseAdminOverridesForTesting(null);
    setRequestAuthOverridesForTesting(null);
    resetAdminRoleRegistryForTests();
    resetGuestMigrationMemoryStores();
    (globalThis as { window?: unknown }).window = prevWindow;
    if (prevCustomEnvUrl === undefined) {
      delete process.env.SUPABASE_URL;
    } else {
      process.env.SUPABASE_URL = prevCustomEnvUrl;
    }
    delete process.env.SUPABASE_ANON_KEY;
  });

  it('supports verified Firebase Bearer and verified Supabase HttpOnly cookie student routes while blocking cross-origin, unverified, and foreign-UID access', async () => {
    const db = new MockFirestore();
    seedLiveOpportunity(db, 'opp-101');
    db.seed('users', 'uid-foreign-slot', {
      uid: 'uid-real-owner',
      displayName: 'Wrong Owner Record',
    });

    configureProviders(db, {
      firebaseUsers: [
        {
          uid: 'fb-student-1',
          email: 'fb1@example.edu',
          emailVerified: true,
          displayName: 'Aarav',
        },
        {
          uid: 'fb-unverified',
          email: 'unverified@example.edu',
          emailVerified: false,
          displayName: 'Unverified',
        },
        {
          uid: 'uid-foreign-slot',
          email: 'slot@example.edu',
          emailVerified: true,
        },
      ],
      supabaseUsers: [
        {
          supabaseUserId: 'sb-uuid-1',
          canonicalUid: 'fb-student-1',
          email: 'fb1@example.edu',
          emailVerified: true,
          displayName: 'Aarav',
        },
        {
          supabaseUserId: 'sb-uuid-unverified',
          canonicalUid: 'sb-unverified-canonical',
          email: 'sbunv@example.edu',
          emailVerified: false,
        },
      ],
    });

    // 1. Verified Firebase Bearer writes profile
    const fbPatchRes = await usersMePatch(
      makeFirebaseReq('http://localhost:3000/api/v1/users/me', 'PATCH', 'fb-student-1', {
        profile: {
          displayName: 'Aarav Sharma',
          skills: ['TypeScript', 'Research'],
          digestFrequency: 'Weekly',
          quietHoursEnabled: true,
          quietHoursStart: '22:00',
          quietHoursEnd: '07:00',
          timezone: 'Asia/Kolkata',
        },
      })
    );
    expect(fbPatchRes.status).toBe(200);

    // 2. Verified Supabase cookie reads the SAME canonical student state via identity bridge
    const sbGetRes = await usersMeGet(
      makeSupabaseCookieReq(
        'http://localhost:3000/api/v1/users/me',
        'GET',
        'sb-uuid-1',
        'fb-student-1'
      )
    );
    expect(sbGetRes.status).toBe(200);
    const sbBody = await sbGetRes.json();
    expect(sbBody.data.profile.uid).toBe('fb-student-1');
    expect(sbBody.data.profile.displayName).toBe('Aarav Sharma');
    expect(sbBody.data.profile.quietHoursEnabled).toBe(true);
    expect(sbBody.data.profile.timezone).toBe('Asia/Kolkata');

    // 3. Verified Supabase cookie mutation requires exact trusted same-origin and rejects cross-site
    const crossOriginPatch = await usersMePatch(
      makeSupabaseCookieReq(
        'http://localhost:3000/api/v1/users/me',
        'PATCH',
        'sb-uuid-1',
        'fb-student-1',
        {
          body: { profile: { displayName: 'Tampered' } },
          origin: 'https://evil.example.com',
        }
      )
    );
    expect(crossOriginPatch.status).toBe(401);

    const secFetchCrossSite = await usersMePatch(
      makeSupabaseCookieReq(
        'http://localhost:3000/api/v1/users/me',
        'PATCH',
        'sb-uuid-1',
        'fb-student-1',
        {
          body: { profile: { displayName: 'Tampered' } },
          secFetchSite: 'cross-site',
        }
      )
    );
    expect(secFetchCrossSite.status).toBe(401);

    // 4. Account-mismatch header (x-expected-account-uid != resolved uid) fails closed
    const mismatchedUidReq = await usersAppsPost(
      makeSupabaseCookieReq(
        'http://localhost:3000/api/v1/users/me/applications',
        'POST',
        'sb-uuid-1',
        'fb-student-2',
        { body: { opportunityId: 'opp-101', stage: 'Saved' } }
      )
    );
    expect(mismatchedUidReq.status).toBe(401);

    // 5. Verified Supabase cookie saves an application durably
    const sbAppSave = await usersAppsPost(
      makeSupabaseCookieReq(
        'http://localhost:3000/api/v1/users/me/applications',
        'POST',
        'sb-uuid-1',
        'fb-student-1',
        {
          body: {
            opportunityId: 'opp-101',
            stage: 'Applied',
            notes: 'Submitted via Supabase session bridge',
            isSavedBookmark: true,
          },
        }
      )
    );
    expect(sbAppSave.status).toBe(200);
    const savedPayload = await sbAppSave.json();
    expect(savedPayload.data.application.stage).toBe('Applied');
    expect(savedPayload.data.skippedDeleted).toBe(false);

    // 6. Unverified email Firebase user cannot persist or read private profile
    const unverifiedRes = await usersMeGet(
      makeFirebaseReq('http://localhost:3000/api/v1/users/me', 'GET', 'fb-unverified')
    );
    expect(unverifiedRes.status).toBe(403);

    // 7. Existing foreign-UID record at target doc blocks read/overwrite
    const foreignSlotRes = await usersMeGet(
      makeFirebaseReq('http://localhost:3000/api/v1/users/me', 'GET', 'uid-foreign-slot')
    );
    expect(foreignSlotRes.status).toBe(403);
  });

  it('reconciles legacy nested applications by timestamp without deleting legacy records and prevents deletion tombstone resurrection', async () => {
    const db = new MockFirestore();
    seedLiveOpportunity(db, 'opp-legacy', 'CERN Summer Student Programme');
    seedLiveOpportunity(db, 'opp-deleted', 'Kishore Vaigyanik Fellowship');

    const uid = 'uid-reconcile';
    configureProviders(db, {
      firebaseUsers: [
        { uid, email: 'student@example.edu', emailVerified: true, displayName: 'Mira' },
      ],
    });

    // Legacy nested subcollection record has newer timestamp and rich note
    db.seed(`users/${uid}/applications`, 'app-opp-legacy', {
      userId: uid,
      opportunityId: 'opp-legacy',
      opportunityTitle: 'CERN Summer Student Programme',
      organization: 'CERN',
      category: 'Research',
      deadline: '2026-12-01',
      officialUrl: 'https://example.org/cern',
      stage: 'Applied',
      notes: 'Uploaded transcript & two LoRs',
      reminderDate: '2026-11-20',
      updatedAt: '2026-10-12T10:00:00.000Z',
    });

    // Stale root application doc for same opportunity
    db.seed('applications', `${uid}_opp-legacy`, {
      userId: uid,
      opportunityId: 'opp-legacy',
      opportunityTitle: 'CERN Summer Student Programme',
      organization: 'CERN',
      category: 'Research',
      deadline: '2026-12-01',
      officialUrl: 'https://example.org/cern',
      stage: 'Saved',
      notes: 'Initial bookmark',
      reminderDate: '',
      updatedAt: '2026-10-01T10:00:00.000Z',
    });

    // Another app ready to test deletion tombstones
    db.seed('applications', `${uid}_opp-deleted`, {
      userId: uid,
      opportunityId: 'opp-deleted',
      opportunityTitle: 'Kishore Vaigyanik Fellowship',
      organization: 'DST',
      category: 'Fellowships',
      deadline: '2026-12-10',
      officialUrl: 'https://example.org/kvp',
      stage: 'Saved',
      notes: 'Saved before removal',
      reminderDate: '',
      updatedAt: '2026-10-05T08:00:00.000Z',
    });

    // Verify timestamp reconciliation picks newer legacy stage & merges notes WITHOUT deleting legacy doc
    const listRes = await usersAppsGet(
      makeFirebaseReq('http://localhost:3000/api/v1/users/me/applications', 'GET', uid)
    );
    expect(listRes.status).toBe(200);
    const listData = await listRes.json();
    const reconciled = (listData.data.applications as TrackedApplication[]).find(
      (a) => a.opportunityId === 'opp-legacy'
    );
    expect(reconciled).toBeDefined();
    expect(reconciled?.stage).toBe('Applied');
    expect(reconciled?.notes).toContain('Uploaded transcript & two LoRs');
    expect(reconciled?.notes).toContain('Initial bookmark');
    expect(reconciled?.reminderDate).toBe('2026-11-20');
    expect(db.read(`users/${uid}/applications`, 'app-opp-legacy')).toBeDefined();

    // Delete opp-deleted via API
    const deleteRes = await usersAppsDelete(
      makeFirebaseReq(
        'http://localhost:3000/api/v1/users/me/applications?opportunityId=opp-deleted',
        'DELETE',
        uid
      )
    );
    expect(deleteRes.status).toBe(200);
    const deleteBody = await deleteRes.json();
    expect(deleteBody.data.removed).toBe(true);
    const tombstoneMs = deleteBody.data.tombstone.deletedAtMs as number;
    expect(tombstoneMs).toBeGreaterThan(0);

    // Root doc removed, sidecar tombstone written, legacy collection not wiped
    expect(db.read('applications', `${uid}_opp-deleted`)).toBeUndefined();
    const detailAfterDelete = db.read('studentApplicationDetails', `${uid}_opp-deleted`);
    expect(detailAfterDelete?.deleted).toBe(true);
    expect(detailAfterDelete?.deletedAtMs).toBe(tombstoneMs);

    // Subsequent GET omits opp-deleted and exposes tombstones
    const listAfterDeleteRes = await usersAppsGet(
      makeFirebaseReq('http://localhost:3000/api/v1/users/me/applications', 'GET', uid)
    );
    const listAfterDelete = await listAfterDeleteRes.json();
    expect(
      (listAfterDelete.data.applications as TrackedApplication[]).some(
        (a) => a.opportunityId === 'opp-deleted'
      )
    ).toBe(false);
    expect(listAfterDelete.data.deletedOpportunityIds).toContain('opp-deleted');
    expect(listAfterDelete.data.deletedApplicationTombstones).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ opportunityId: 'opp-deleted', deletedAtMs: tombstoneMs }),
      ])
    );

    // Stale guest migration replay MUST NOT resurrect deleted application
    const staleMigrationPost = await usersAppsPost(
      makeFirebaseReq('http://localhost:3000/api/v1/users/me/applications', 'POST', uid, {
        opportunityId: 'opp-deleted',
        stage: 'Applied',
        notes: 'Stale local cache',
        fromGuestMigration: true,
        clientUpdatedAtMs: tombstoneMs - 60_000,
      })
    );
    expect(staleMigrationPost.status).toBe(200);
    const stalePostBody = await staleMigrationPost.json();
    expect(stalePostBody.data.skippedDeleted).toBe(true);
    expect(stalePostBody.data.application).toBeNull();
    expect(db.read('applications', `${uid}_opp-deleted`)).toBeUndefined();

    // Client-controlled future timestamps must not defeat a server tombstone.
    const futureReplay = await usersAppsPost(
      makeFirebaseReq('http://localhost:3000/api/v1/users/me/applications', 'POST', uid, {
        opportunityId: 'opp-deleted',
        stage: 'Saved',
        fromGuestMigration: true,
        clientUpdatedAtMs: tombstoneMs + 60_000,
      })
    );
    expect(futureReplay.status).toBe(200);
    expect((await futureReplay.json()).data.skippedDeleted).toBe(true);
    expect(db.read('applications', `${uid}_opp-deleted`)).toBeUndefined();

    // Client-side guest migration engine + local cache eviction also respects deletion tombstones
    const staleLocalApp: TrackedApplication = {
      id: `${uid}_opp-deleted`,
      userId: uid,
      opportunityId: 'opp-deleted',
      opportunityTitle: 'Kishore Vaigyanik Fellowship',
      organization: 'DST',
      category: 'Fellowships',
      deadline: '2026-12-10',
      officialUrl: 'https://example.org/kvp',
      stage: 'Saved',
      notes: 'Stale client cache',
      reminderDate: '',
      updatedAt: new Date(tombstoneMs - 30_000).toISOString(),
    };
    saveGuestApplicationsToStorage([staleLocalApp]);
    window.localStorage.setItem(
      'maukaloop_v2_guest_applications',
      JSON.stringify([staleLocalApp])
    );
    savePendingMigrationRecordsForUser(uid, { apps: [staleLocalApp] });

    const migrationResult = await executeGuestToAccountMigration({
      authUser: {
        uid,
        email: 'student@example.edu',
        emailVerified: true,
        displayName: 'Mira',
        authMethod: 'google',
        provider: 'firebase',
        bridgeStatus: 'not_applicable',
      },
      guestProfile: DEFAULT_STUDENT_PROFILE,
      guestApps: loadGuestDomainsForMigration(uid).applications,
      accountProfile: null,
      accountApps: [],
      accountDeletedAppTombstones: listAfterDelete.data.deletedApplicationTombstones,
      syncBridgeAvailable: true,
      persistAccountData: async () => ({
        profilePersisted: true,
        persistedApplicationIds: [],
      }),
    });
    expect(
      migrationResult.mergedApps.some((a) => a.opportunityId === 'opp-deleted')
    ).toBe(false);
    expect(migrationResult.report.conflictsResolvedCount).toBeGreaterThanOrEqual(1);

    evictDeletedApplicationFromLocalCaches(uid, 'opp-deleted');
    expect(loadGuestApplicationsFromStorage()).toHaveLength(0);
    expect(
      JSON.parse(
        window.localStorage.getItem('maukaloop_v2_guest_applications') || '[]'
      )
    ).toHaveLength(0);
    expect(getPendingMigrationRecordsForUser(uid)).toBeNull();

    // Explicit interactive user re-bookmark (no fromGuestMigration) restores cleanly
    const explicitRestore = await usersAppsPost(
      makeFirebaseReq('http://localhost:3000/api/v1/users/me/applications', 'POST', uid, {
        opportunityId: 'opp-deleted',
        stage: 'Saved',
        notes: 'Re-bookmarked explicitly',
        isSavedBookmark: true,
      })
    );
    expect(explicitRestore.status).toBe(200);
    const restoreBody = await explicitRestore.json();
    expect(restoreBody.data.skippedDeleted).toBe(false);
    expect(restoreBody.data.application.opportunityId).toBe('opp-deleted');
  });

  it('persists workspace domains (reminders, savedCollections, notificationReadState, preferences) in studentPrivateState with owner isolation', async () => {
    const db = new MockFirestore();
    const uid = 'uid-workspace-1';
    configureProviders(db, {
      firebaseUsers: [
        { uid, email: 'ws@example.edu', emailVerified: true, displayName: 'Kabir' },
      ],
    });

    const patchRes = await usersMePatch(
      makeFirebaseReq('http://localhost:3000/api/v1/users/me', 'PATCH', uid, {
        profile: {
          digestFrequency: 'Closing Soon Only',
          quietHoursEnabled: true,
          quietHoursStart: '23:00',
          quietHoursEnd: '06:30',
          notificationCategories: {
            applicationDeadlines: true,
            applicationFollowUps: false,
            personalReminders: true,
          },
          dateFormat: 'YYYY-MM-DD',
          timeFormat: '24h',
          timezone: 'Europe/Berlin',
        },
        workspace: {
          personalReminders: [
            {
              id: 'rem-doc-1',
              userId: 'guest',
              opportunityId: 'opp-900',
              opportunityTitle: 'ETH Fellowship',
              title: 'Prepare motivation letter',
              description: 'Draft two pages before deadline',
              reminderDate: '2026-11-18',
              reminderTime: '18:00',
              reminderType: 'Document prep',
              completed: false,
              createdAt: '2026-10-10T10:00:00.000Z',
              updatedAt: '2026-10-10T10:00:00.000Z',
            },
          ],
          scheduledReminders: [
            {
              id: 'sched-1',
              idempotencyKey: 'guest::opp-900::2026::v1::3d',
              studentUid: 'guest',
              opportunityId: 'opp-900',
              opportunityTitle: 'ETH Fellowship',
              organization: 'ETH Zurich',
              cycleYear: 2026,
              deadlineVersion: 'v1',
              targetDeadlineDateKey: '2026-12-01',
              offsetKey: '3d',
              scheduledDateKey: '2026-11-28',
              scheduledTimeHhMm: '09:00',
              status: 'scheduled',
              enabled: true,
              title: '3 days remaining',
              reason: 'Auto-scheduled deadline alert',
              createdAtIso: '2026-10-10T10:00:00.000Z',
              updatedAtIso: '2026-10-10T10:00:00.000Z',
            },
            {
              id: 'sched-foreign',
              idempotencyKey: 'other-user-uid::opp-999::2026::v1::7d',
              studentUid: 'other-user-uid',
              opportunityId: 'opp-999',
              opportunityTitle: 'Foreign User Alert',
              organization: 'Org',
              cycleYear: 2026,
              deadlineVersion: 'v1',
              targetDeadlineDateKey: '2026-12-05',
              offsetKey: '7d',
              scheduledDateKey: '2026-11-28',
              scheduledTimeHhMm: '09:00',
              status: 'scheduled',
              enabled: true,
              title: 'Should be stripped',
              reason: 'Foreign owner key',
            },
          ],
          savedCollections: [
            {
              id: 'col-shortlist',
              name: 'Europe Research Shortlist',
              description: 'Summer 2027 targets',
              opportunityIds: ['opp-900', 'opp-901'],
              ownerUid: 'guest',
              createdAt: '2026-10-10T10:00:00.000Z',
              updatedAt: '2026-10-10T10:00:00.000Z',
            },
          ],
          notificationReadState: {
            'notif::guest::opp-900::v1': {
              isRead: true,
              readAtIso: '2026-10-10T11:00:00.000Z',
              isDismissed: false,
              dismissedAtIso: null,
            },
            'notif::other-user-uid::opp-999::v1': {
              isRead: true,
              readAtIso: '2026-10-10T11:00:00.000Z',
              isDismissed: true,
              dismissedAtIso: '2026-10-10T11:05:00.000Z',
            },
          },
        },
      })
    );
    expect(patchRes.status).toBe(200);

    const getRes = await usersMeGet(
      makeFirebaseReq('http://localhost:3000/api/v1/users/me', 'GET', uid)
    );
    expect(getRes.status).toBe(200);
    const body = await getRes.json();
    const { profile, workspace } = body.data;

    expect(profile.digestFrequency).toBe('Closing Soon Only');
    expect(profile.dateFormat).toBe('YYYY-MM-DD');
    expect(profile.timeFormat).toBe('24h');
    expect(profile.timezone).toBe('Europe/Berlin');
    expect(profile.notificationCategories).toEqual({
      applicationDeadlines: true,
      applicationFollowUps: false,
      personalReminders: true,
    });

    expect(workspace.personalReminders).toHaveLength(1);
    expect(workspace.personalReminders[0].userId).toBe(uid);
    expect(workspace.savedCollections).toHaveLength(1);
    expect(workspace.savedCollections[0].ownerUid).toBe(uid);
    expect(workspace.savedCollections[0].opportunityIds).toEqual(['opp-900', 'opp-901']);

    // Foreign scheduled reminder and foreign notification read key were stripped; guest keys re-keyed
    expect(workspace.scheduledReminders).toHaveLength(1);
    expect(workspace.scheduledReminders[0].studentUid).toBe(uid);
    expect(workspace.scheduledReminders[0].idempotencyKey).toBe(
      `${uid}::opp-900::2026::v1::3d`
    );
    expect(Object.keys(workspace.notificationReadState)).toEqual([
      `notif::${uid}::opp-900::v1`,
    ]);
  });

  it('migrates verified Supabase guest data (including v2 storage keys) through the server bridge, retains pending items on failure, and isolates accounts on switch', async () => {
    const db = new MockFirestore();
    seedLiveOpportunity(db, 'opp-v2-1', 'INSPIRE Fellowship');

    const supabaseUserA: MockSupabaseIdentity = {
      supabaseUserId: 'sb-user-a',
      canonicalUid: 'canonical-uid-a',
      email: 'studenta@example.edu',
      emailVerified: true,
      displayName: 'Ananya',
    };
    const supabaseUserB: MockSupabaseIdentity = {
      supabaseUserId: 'sb-user-b',
      canonicalUid: 'canonical-uid-b',
      email: 'studentb@example.edu',
      emailVerified: true,
      displayName: 'Vikram',
    };

    configureProviders(db, {
      supabaseUsers: [supabaseUserA, supabaseUserB],
    });

    // Populate both v1 and v2 guest localStorage keys as a real anonymous user
    saveGuestProfileToStorage({
      ...DEFAULT_STUDENT_PROFILE,
      displayName: 'Guest Ananya',
      skills: ['Python', 'Statistics'],
      lastUpdatedAt: '2026-10-14T10:00:00.000Z',
    });
    window.localStorage.setItem(
      'maukaloop_v2_guest_profile',
      JSON.stringify({
        ...DEFAULT_STUDENT_PROFILE,
        uid: 'guest',
        displayName: 'Ananya V2 Passport',
        skills: ['Python', 'Statistics', 'PyTorch'],
        lastUpdatedAt: '2026-10-14T12:00:00.000Z',
      })
    );
    const v2App: TrackedApplication = {
      id: 'guest_opp-v2-1',
      userId: 'guest',
      opportunityId: 'opp-v2-1',
      opportunityTitle: 'INSPIRE Fellowship',
      organization: 'DST',
      category: 'Fellowships',
      deadline: '2026-12-20',
      officialUrl: 'https://example.org/inspire',
      stage: 'Preparing',
      notes: 'Drafting research proposal',
      reminderDate: '2026-11-30',
      updatedAt: '2026-10-14T12:00:00.000Z',
    };
    window.localStorage.setItem(
      'maukaloop_v2_guest_applications',
      JSON.stringify([v2App])
    );
    saveGuestCollectionsToStorage([
      {
        id: 'col-guest-1',
        name: 'Research Tracks',
        opportunityIds: ['opp-v2-1'],
        ownerUid: 'guest',
      },
    ]);
    saveGuestPersonalRemindersToStorage([
      {
        id: 'rem-guest-1',
        userId: 'guest',
        opportunityId: 'opp-v2-1',
        title: 'Get supervisor sign-off',
        description: '',
        reminderDate: '2026-11-15',
        reminderType: 'Personal reminder',
        completed: false,
        createdAt: '2026-10-14T10:00:00.000Z',
        updatedAt: '2026-10-14T10:00:00.000Z',
      },
    ]);
    saveGuestPreferencesToStorage({
      digestFrequency: 'Daily',
      timezone: 'Asia/Kolkata',
    });
    window.localStorage.setItem(
      'maukaloop_v2_notif_read_state',
      JSON.stringify({
        'deadline::guest::opp-v2-1::v1': {
          isRead: true,
          readAtIso: '2026-10-14T12:10:00.000Z',
          isDismissed: false,
          dismissedAtIso: null,
        },
      })
    );

    const domains = loadGuestDomainsForMigration('canonical-uid-a');
    expect(domains.profile.displayName).toBe('Ananya V2 Passport');
    expect(domains.applications.map((a) => a.opportunityId)).toEqual(['opp-v2-1']);
    expect(domains.collections).toHaveLength(1);
    expect(domains.personalReminders).toHaveLength(1);
    expect(domains.preferences?.notificationReadState).toHaveProperty(
      'deadline::guest::opp-v2-1::v1'
    );

    // 1. Simulate temporary partial persistence failure: pending guest items MUST be retained
    const authUserA = {
      uid: supabaseUserA.canonicalUid,
      email: supabaseUserA.email,
      emailVerified: true,
      displayName: supabaseUserA.displayName,
      authMethod: 'email_otp' as const,
      provider: 'supabase' as const,
      supabaseUserId: supabaseUserA.supabaseUserId,
      bridgeStatus: 'linked' as const,
    };

    const failedAttempt = await executeGuestToAccountMigration({
      authUser: authUserA,
      guestProfile: domains.profile,
      guestApps: domains.applications,
      guestCollections: domains.collections,
      guestPersonalReminders: domains.personalReminders,
      guestPreferences: domains.preferences,
      accountProfile: null,
      accountApps: [],
      syncBridgeAvailable: true,
      persistAccountData: async () => {
        throw new MigrationPartialFailureError('Simulated 503 storage failure', {
          profilePersisted: true,
          persistedApplicationIds: [],
        });
      },
    });
    expect(failedAttempt.report.migrated).toBe(false);
    expect(failedAttempt.report.pendingSync).toBe(true);
    expect(failedAttempt.report.partialFailure).toBe(true);
    expect(window.localStorage.getItem('maukaloop_v2_guest_applications')).not.toBeNull();
    expect(window.localStorage.getItem(GUEST_COLLECTIONS_STORAGE_KEY)).not.toBeNull();

    // 2. Retry succeeds via real student HTTP endpoints and clears anonymous guest storage
    const retryAttempt = await executeGuestToAccountMigration({
      authUser: authUserA,
      guestProfile: domains.profile,
      guestApps: domains.applications,
      guestCollections: domains.collections,
      guestPersonalReminders: domains.personalReminders,
      guestPreferences: domains.preferences,
      accountProfile: null,
      accountApps: [],
      syncBridgeAvailable: true,
      persistAccountData: async (payload) => {
        const patchRes = await usersMePatch(
          makeSupabaseCookieReq(
            'http://localhost:3000/api/v1/users/me',
            'PATCH',
            supabaseUserA.supabaseUserId,
            supabaseUserA.canonicalUid,
            {
              body: {
                profile: payload.profile,
                workspace: {
                  personalReminders: payload.personalRemindersToUpsert,
                  scheduledReminders: payload.scheduledRemindersToUpsert,
                  savedCollections: payload.collectionsToUpsert,
                  notificationReadState:
                    payload.preferencesToPersist?.notificationReadState ?? {},
                },
              },
            }
          )
        );
        expect(patchRes.status).toBe(200);

        const persistedApplicationIds: string[] = [];
        for (const app of payload.appsToUpsert) {
          const appRes = await usersAppsPost(
            makeSupabaseCookieReq(
              'http://localhost:3000/api/v1/users/me/applications',
              'POST',
              supabaseUserA.supabaseUserId,
              supabaseUserA.canonicalUid,
              {
                body: {
                  ...app,
                  fromGuestMigration: true,
                },
              }
            )
          );
          expect(appRes.status).toBe(200);
          persistedApplicationIds.push(app.opportunityId);
        }

        return {
          profilePersisted: true,
          preferencesPersisted: true,
          persistedApplicationIds,
          persistedCollectionIds: payload.collectionsToUpsert.map((c) => c.id),
          persistedPersonalReminderIds: payload.personalRemindersToUpsert.map(
            (r) => r.id
          ),
          persistedScheduledReminderKeys: payload.scheduledRemindersToUpsert.map(
            (r) => r.idempotencyKey
          ),
        };
      },
    });
    expect(retryAttempt.report.migrated).toBe(true);
    expect(retryAttempt.report.syncAvailable).toBe(true);
    expect(retryAttempt.report.pendingSync).toBe(false);
    expect(window.localStorage.getItem(GUEST_PROFILE_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(GUEST_APPS_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(GUEST_REMINDERS_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem('maukaloop_v2_guest_applications')).toBeNull();

    // 3. Logout & switch to Account B isolates all of User A's cloud & cache state
    setLastAuthenticatedUid('canonical-uid-a');
    isolateAccountCachesOnLogout('canonical-uid-a', {
      preserveAnonymousGuestData: false,
      vaultPendingRecords: false,
    });
    clearGuestDataFromStorage({ includeAllDomains: true });

    const userBMe = await usersMeGet(
      makeSupabaseCookieReq(
        'http://localhost:3000/api/v1/users/me',
        'GET',
        supabaseUserB.supabaseUserId,
        supabaseUserB.canonicalUid
      )
    );
    const userBApps = await usersAppsGet(
      makeSupabaseCookieReq(
        'http://localhost:3000/api/v1/users/me/applications',
        'GET',
        supabaseUserB.supabaseUserId,
        supabaseUserB.canonicalUid
      )
    );
    const userBMeBody = await userBMe.json();
    const userBAppsBody = await userBApps.json();
    expect(userBMeBody.data.exists).toBe(false);
    expect(userBMeBody.data.workspace.savedCollections).toEqual([]);
    expect(userBMeBody.data.workspace.personalReminders).toEqual([]);
    expect(userBAppsBody.data.applications).toEqual([]);
  });

  it('consolidates client student writes away from direct Firestore client SDK paths', () => {
    const providerSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'components/FirebaseProvider.tsx'),
      'utf8'
    );
    const appSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'components/OpportunityRadarApp.tsx'),
      'utf8'
    );

    expect(providerSrc).not.toContain('userApplications');
    expect(providerSrc).not.toContain('deleteDoc(');
    expect(providerSrc).toContain('/api/v1/users/me');
    expect(providerSrc).toContain('/api/v1/users/me/applications');
    expect(providerSrc).toContain('syncBridgeAvailable: true');

    expect(appSrc).toContain('deletedTombstonesRef');
    expect(appSrc).toContain('evictDeletedApplicationFromLocalCaches');
    expect(appSrc).toContain('persistWorkspaceToCloud');
  });

  it('blocks future-dated guest resurrection against noncanonical legacy tombstones while allowing transactional explicit interactive re-bookmarking and rejecting ownership/catalogue conflicts (01B.05E/F)', async () => {
    const db = new MockFirestore();
    seedLiveOpportunity(db, 'opp-legacy-tomb', 'DAAD WISE Scholarship');
    seedLiveOpportunity(db, 'opp-conflict', 'Fulbright Nehru Fellowship');

    const uid = 'uid-tombstone-edge';
    configureProviders(db, {
      firebaseUsers: [
        { uid, email: 'edge@example.edu', emailVerified: true, displayName: 'Riya' },
      ],
    });

    const deletedAtMs = 1_760_050_000_000;
    // Seed a noncanonical legacy tombstone (doc ID != `${uid}_${oppId}`) + legacy nested app
    db.seed('studentApplicationDetails', 'legacy-sidecar-opp-legacy-tomb', {
      userId: uid,
      opportunityId: 'opp-legacy-tomb',
      deleted: true,
      deletedAtMs,
      notes: 'Historical note prior to deletion',
    });
    db.seed(`users/${uid}/applications`, 'app-opp-legacy-tomb', {
      userId: uid,
      opportunityId: 'opp-legacy-tomb',
      opportunityTitle: 'DAAD WISE Scholarship',
      organization: 'DAAD',
      category: 'Scholarships',
      deadline: '2026-12-10',
      officialUrl: 'https://example.org/daad',
      stage: 'Saved',
      notes: 'Legacy nested bookmark',
      updatedAt: '2026-10-01T00:00:00.000Z',
    });

    // Seed cross-account ownership conflict at canonical root ID
    db.seed('applications', `${uid}_opp-conflict`, {
      userId: 'other-student-uid',
      opportunityId: 'opp-conflict',
      stage: 'Saved',
    });

    // 1. Reconciled GET suppresses opp-legacy-tomb due to noncanonical tombstone
    const initialGet = await usersAppsGet(
      makeFirebaseReq('http://localhost:3000/api/v1/users/me/applications', 'GET', uid)
    );
    expect(initialGet.status).toBe(200);
    const initialBody = await initialGet.json();
    expect(initialBody.data.applications).toEqual([]);
    expect(initialBody.data.deletedOpportunityIds).toContain('opp-legacy-tomb');

    // 2. Future-dated guest migration MUST NOT resurrect an app suppressed by a noncanonical tombstone
    const guestFuturePost = await usersAppsPost(
      makeFirebaseReq('http://localhost:3000/api/v1/users/me/applications', 'POST', uid, {
        opportunityId: 'opp-legacy-tomb',
        stage: 'Applied',
        notes: 'Future guest cache',
        fromGuestMigration: true,
        clientUpdatedAtMs: deletedAtMs + 86_400_000,
      })
    );
    expect(guestFuturePost.status).toBe(200);
    const guestFutureBody = await guestFuturePost.json();
    expect(guestFutureBody.data.skippedDeleted).toBe(true);
    expect(guestFutureBody.data.application).toBeNull();
    expect(db.read('applications', `${uid}_opp-legacy-tomb`)).toBeUndefined();

    // 3. Explicit interactive re-bookmarking clears the owned noncanonical tombstone transactionally
    //    without deleting the legacy doc, and subsequent GET returns the restored application
    const rebookmarkPost = await usersAppsPost(
      makeFirebaseReq('http://localhost:3000/api/v1/users/me/applications', 'POST', uid, {
        opportunityId: 'opp-legacy-tomb',
        stage: 'Saved',
        notes: 'Explicitly re-bookmarked by student',
        isSavedBookmark: true,
      })
    );
    expect(rebookmarkPost.status).toBe(200);
    const rebookmarkBody = await rebookmarkPost.json();
    expect(rebookmarkBody.data.skippedDeleted).toBe(false);
    expect(rebookmarkBody.data.application.opportunityId).toBe('opp-legacy-tomb');

    const preservedLegacyTombstone = db.read(
      'studentApplicationDetails',
      'legacy-sidecar-opp-legacy-tomb'
    );
    expect(preservedLegacyTombstone).toBeDefined();
    expect(preservedLegacyTombstone?.deleted).toBe(false);
    expect(preservedLegacyTombstone?.notes).toBe('Historical note prior to deletion');

    const afterRebookmarkGet = await usersAppsGet(
      makeFirebaseReq('http://localhost:3000/api/v1/users/me/applications', 'GET', uid)
    );
    expect(afterRebookmarkGet.status).toBe(200);
    const afterRebookmarkBody = await afterRebookmarkGet.json();
    expect(
      (afterRebookmarkBody.data.applications as TrackedApplication[]).some(
        (a) => a.opportunityId === 'opp-legacy-tomb'
      )
    ).toBe(true);
    expect(afterRebookmarkBody.data.deletedOpportunityIds).not.toContain(
      'opp-legacy-tomb'
    );

    // 4. Cross-account ownership conflict at target doc returns 403
    const conflictRes = await usersAppsPost(
      makeFirebaseReq('http://localhost:3000/api/v1/users/me/applications', 'POST', uid, {
        opportunityId: 'opp-conflict',
        stage: 'Saved',
      })
    );
    expect(conflictRes.status).toBe(403);

    // 5. Missing/unpublished catalogue opportunity returns 404
    const missingOppRes = await usersAppsPost(
      makeFirebaseReq('http://localhost:3000/api/v1/users/me/applications', 'POST', uid, {
        opportunityId: 'opp-not-in-catalogue',
        stage: 'Saved',
      })
    );
    expect(missingOppRes.status).toBe(404);
  });
});

