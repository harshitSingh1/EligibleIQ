import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'bun:test';
import { NextRequest } from 'next/server';
import type { Auth, DecodedIdToken, UserRecord } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import {
  setFirebaseAdminOverridesForTesting,
} from '@/lib/backend/firebase-admin';
import {
  setRequestAuthOverridesForTesting,
} from '@/lib/backend/auth/request-auth';
import {
  setAdminRoleRegistryOverrideForTesting,
  type DurableAdminRoleRecord,
} from '@/lib/backend/auth/admin-role-registry';
import {
  acceptOrganizationInvitation,
  createOrganizationInvitation,
  type OrganizationAccount,
  type OrganizationInvitationRecord,
  type OrganizationMemberRecord,
} from '@/lib/organizations/organization-engine';
import { PRIMARY_SUPER_ADMIN_EMAIL } from '@/lib/admin/admin-engine';
import {
  GET as adminRolesGet,
  POST as adminRolesPost,
} from '@/app/api/v1/admin/roles/route';
import {
  GET as orgsPublicGet,
  POST as orgsRegisterPost,
} from '@/app/api/v1/organizations/route';
import { GET as orgWorkspaceGet } from '@/app/api/v1/organizations/workspace/route';
import { POST as orgMembershipsPost } from '@/app/api/v1/organizations/[id]/memberships/route';
import {
  GET as orgOppsGet,
  POST as orgOppsPost,
} from '@/app/api/v1/organizations/[id]/opportunities/route';
import {
  GET as orgCampaignsGet,
  POST as orgCampaignsPost,
} from '@/app/api/v1/organizations/[id]/campaigns/route';
import {
  DELETE as orgVerifDelete,
  GET as orgVerifGet,
  POST as orgVerifPost,
} from '@/app/api/v1/organizations/[id]/verification/route';
import { GET as orgAnalyticsGet } from '@/app/api/v1/analytics/organization/route';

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
    exp: 1_760_003_600,
  })}.validFirebaseSig01b03`;
}

interface MockDocRecord {
  id: string;
  data: Record<string, unknown>;
}

interface QueryFilter {
  field: string;
  value: unknown;
}

class MockFirestore {
  collections = new Map<string, Map<string, Record<string, unknown>>>();
  private autoIdCounter = 0;
  onBeforeTxCommit: ((ops: Array<{ kind: 'set' | 'create'; col: string; id: string }>) => void) | null =
    null;
  onBeforeRunTransaction: (() => void) | null = null;

  seed(col: string, id: string, data: Record<string, unknown>): void {
    const map = this.getOrCreateCol(col);
    map.set(id, structuredClone(data));
  }

  getDocData(col: string, id: string): Record<string, unknown> | null {
    const doc = this.getOrCreateCol(col).get(id);
    return doc ? structuredClone(doc) : null;
  }

  listCol(col: string): MockDocRecord[] {
    return Array.from(this.getOrCreateCol(col).entries()).map(([id, data]) => ({
      id,
      data: structuredClone(data),
    }));
  }

  private getOrCreateCol(name: string): Map<string, Record<string, unknown>> {
    let col = this.collections.get(name);
    if (!col) {
      col = new Map();
      this.collections.set(name, col);
    }
    return col;
  }

  private makeSnap(col: string, id: string, data: Record<string, unknown> | undefined) {
    const cloned = data ? structuredClone(data) : undefined;
    return {
      id,
      exists: Boolean(cloned),
      data: () => (cloned ? structuredClone(cloned) : undefined),
      get: (field: string) => (cloned ? cloned[field] : undefined),
      ref: { __col: col, id },
    };
  }

  private makeQuerySnap(col: string, docs: Array<[string, Record<string, unknown>]>) {
    return {
      size: docs.length,
      empty: docs.length === 0,
      docs: docs.map(([id, data]) => this.makeSnap(col, id, data)),
    };
  }

  private queryDocs(col: string, filters: QueryFilter[], limitCount?: number) {
    const map = this.getOrCreateCol(col);
    let entries = Array.from(map.entries()).filter(([, data]) =>
      filters.every((f) => data[f.field] === f.value)
    );
    if (typeof limitCount === 'number') {
      entries = entries.slice(0, limitCount);
    }
    return this.makeQuerySnap(col, entries);
  }

  collection(name: string) {
    const buildQuery = (filters: QueryFilter[], limitCount?: number) => ({
      __kind: 'query' as const,
      __col: name,
      __filters: filters,
      __limit: limitCount,
      where: (field: string, _op: string, value: unknown) =>
        buildQuery([...filters, { field, value }], limitCount),
      limit: (n: number) => buildQuery(filters, n),
      get: async () => this.queryDocs(name, filters, limitCount),
    });

    return {
      __kind: 'collection' as const,
      __col: name,
      doc: (id?: string) => {
        const docId = id ?? `auto_${++this.autoIdCounter}`;
        return {
          __kind: 'doc' as const,
          __col: name,
          id: docId,
          get: async () => this.makeSnap(name, docId, this.getOrCreateCol(name).get(docId)),
          set: async (data: Record<string, unknown>) => {
            this.getOrCreateCol(name).set(docId, structuredClone(data));
          },
          create: async (data: Record<string, unknown>) => {
            const colMap = this.getOrCreateCol(name);
            if (colMap.has(docId)) {
              throw new Error(`Document ${name}/${docId} already exists`);
            }
            colMap.set(docId, structuredClone(data));
          },
        };
      },
      where: (field: string, _op: string, value: unknown) =>
        buildQuery([{ field, value }]),
      limit: (n: number) => buildQuery([], n),
      get: async () => this.queryDocs(name, []),
    };
  }

  async runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
    if (this.onBeforeRunTransaction) {
      const hook = this.onBeforeRunTransaction;
      this.onBeforeRunTransaction = null;
      hook();
    }
    const staged: Array<{ kind: 'set' | 'create'; col: string; id: string; data: Record<string, unknown> }> = [];

    const tx = {
      get: async (target: {
        __kind?: string;
        __col: string;
        id?: string;
        __filters?: QueryFilter[];
        __limit?: number;
      }) => {
        if (target.__kind === 'doc' && target.id) {
          return this.makeSnap(
            target.__col,
            target.id,
            this.getOrCreateCol(target.__col).get(target.id)
          );
        }
        return this.queryDocs(
          target.__col,
          target.__filters ?? [],
          target.__limit
        );
      },
      set: (ref: { __col: string; id: string }, data: Record<string, unknown>) => {
        staged.push({ kind: 'set', col: ref.__col, id: ref.id, data: structuredClone(data) });
      },
      create: (ref: { __col: string; id: string }, data: Record<string, unknown>) => {
        staged.push({ kind: 'create', col: ref.__col, id: ref.id, data: structuredClone(data) });
      },
    };

    const result = await fn(tx);

    if (this.onBeforeTxCommit) {
      this.onBeforeTxCommit(
        staged.map((s) => ({ kind: s.kind, col: s.col, id: s.id }))
      );
    }

    // Validate all creates before committing any write (atomic rollback semantics)
    for (const op of staged) {
      if (op.kind === 'create' && this.getOrCreateCol(op.col).has(op.id)) {
        throw new Error(`Transaction conflict: ${op.col}/${op.id} already exists`);
      }
    }

    for (const op of staged) {
      this.getOrCreateCol(op.col).set(op.id, structuredClone(op.data));
    }

    return result;
  }
}

interface MockUserDirectoryEntry {
  uid: string;
  email: string;
  emailVerified: boolean;
  disabled?: boolean;
  displayName?: string;
  adminRoleClaim?: string;
}

function configureMocks(db: MockFirestore | null, users: MockUserDirectoryEntry[]) {
  const userMap = new Map(users.map((u) => [u.uid, u]));

  const mockAuth = {
    verifyIdToken: async (token: string) => {
      const payloadJson = Buffer.from(token.split('.')[1], 'base64url').toString('utf8');
      const parsed = JSON.parse(payloadJson) as { sub: string };
      const u = userMap.get(parsed.sub);
      if (!u) {
        throw Object.assign(new Error('User not found'), { code: 'auth/user-not-found' });
      }
      return {
        uid: u.uid,
        email: u.email,
        email_verified: u.emailVerified,
        name: u.displayName ?? u.email,
        iat: 1_760_000_000,
        exp: 1_760_003_600,
        ...(u.adminRoleClaim ? { adminRole: u.adminRoleClaim } : {}),
      } as unknown as DecodedIdToken;
    },
    getUser: async (uid: string) => {
      const u = userMap.get(uid);
      if (!u) {
        throw Object.assign(new Error('User not found'), { code: 'auth/user-not-found' });
      }
      return {
        uid: u.uid,
        email: u.email,
        emailVerified: u.emailVerified,
        disabled: Boolean(u.disabled),
        displayName: u.displayName ?? u.email,
      } as unknown as UserRecord;
    },
  } as unknown as Auth;

  setFirebaseAdminOverridesForTesting({
    auth: mockAuth,
    firestore: db as unknown as Firestore | null,
  });

  setRequestAuthOverridesForTesting({
    nowSec: 1_760_000_100,
    firebaseAuth: mockAuth,
    supabaseAuth: null,
  });
}

function makeAdminDoc(
  uid: string,
  email: string,
  role: DurableAdminRoleRecord['role'],
  status: 'active' | 'revoked' = 'active'
): Record<string, unknown> {
  return {
    uid,
    email,
    displayName: email,
    role,
    status,
    permissions: [],
    provisionedVia: 'super_admin_assignment',
    assignedByUid: 'uid-super-1',
    assignedByEmail: PRIMARY_SUPER_ADMIN_EMAIL,
    assignedAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  };
}

function makeOrgDoc(
  id: string,
  overrides: Partial<OrganizationAccount> = {}
): OrganizationAccount {
  return {
    id,
    slug: id,
    displayName: `Org ${id}`,
    legalName: `Org ${id} Pvt Ltd`,
    organizationType: 'Startup',
    officialWebsite: `https://${id}.example.org`,
    description: 'Verified test organization workspace account.',
    country: 'India',
    stateRegion: 'Karnataka',
    city: 'Bengaluru',
    officialContactEmail: `contact@${id}.example.org`,
    publicContactInfo: `contact@${id}.example.org`,
    industryDomain: 'Research & AI',
    representativeName: 'Primary Owner',
    representativeDesignation: 'Director',
    representativeWorkEmail: `owner@${id}.example.org`,
    representativePhone: '+91-9000000000',
    registrationIdentifier: 'CIN-TEST-001',
    authorityProofSummary: 'Official registrar certificate',
    supportingReferences: '',
    internalReviewerNotes: 'SENSITIVE_INTERNAL_REVIEW_NOTE',
    verificationStatus: 'Verified',
    organizationStatus: 'Verified',
    createdByUid: 'uid-owner-a',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    verifiedAt: '2026-10-02T00:00:00.000Z',
    verifiedByUid: 'uid-super-1',
    ...overrides,
  };
}

function makeMembershipDoc(
  orgId: string,
  uid: string,
  role: OrganizationMemberRecord['role'],
  status: 'active' | 'revoked' = 'active',
  email?: string
): OrganizationMemberRecord {
  return {
    id: `${orgId}_${uid}`,
    organizationId: orgId,
    uid,
    email: email ?? `${uid}@example.org`,
    displayName: uid,
    role,
    status,
    joinedAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    invitedByUid: 'uid-owner-a',
  };
}

describe('Prompt 01B.03 — Focused RBAC & Organization Integration Verification', () => {
  afterEach(() => {
    setFirebaseAdminOverridesForTesting(null);
    setRequestAuthOverridesForTesting(null);
    setAdminRoleRegistryOverrideForTesting(null);
  });

  // =========================================================================
  // 1. Transactional Admin Role Changes
  // =========================================================================
  describe('1. Transactional Admin Role Changes & Audit Atomicity', () => {
    it('commits admin role and audit log atomically via Firestore transaction and verifies target Firebase identity', async () => {
      const db = new MockFirestore();
      db.seed('admins', 'uid-super-1', makeAdminDoc('uid-super-1', PRIMARY_SUPER_ADMIN_EMAIL, 'super_admin'));

      configureMocks(db, [
        { uid: 'uid-super-1', email: PRIMARY_SUPER_ADMIN_EMAIL, emailVerified: true },
        { uid: 'uid-target-mod', email: 'mod@eligibleiq.in', emailVerified: true, displayName: 'Moderator Target' },
        { uid: 'uid-unverified', email: 'unverified@eligibleiq.in', emailVerified: false },
        { uid: 'uid-disabled', email: 'disabled@eligibleiq.in', emailVerified: true, disabled: true },
      ]);

      // Rejects unverified Firebase target identity before transaction commit
      const unverifiedRes = await adminRolesPost(
        new NextRequest('http://localhost:3000/api/v1/admin/roles', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${makeJwt('uid-super-1')}`,
          },
          body: JSON.stringify({
            targetUid: 'uid-unverified',
            targetEmail: 'unverified@eligibleiq.in',
            newRole: 'moderator',
            reason: 'Should fail for unverified user',
          }),
        })
      );
      expect(unverifiedRes.status).toBe(400);
      expect(db.getDocData('admins', 'uid-unverified')).toBeNull();
      expect(db.listCol('adminAuditLogs')).toHaveLength(0);

      // Rejects disabled Firebase target identity
      const disabledRes = await adminRolesPost(
        new NextRequest('http://localhost:3000/api/v1/admin/roles', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${makeJwt('uid-super-1')}`,
          },
          body: JSON.stringify({
            targetUid: 'uid-disabled',
            targetEmail: 'disabled@eligibleiq.in',
            newRole: 'moderator',
            reason: 'Should fail for disabled user',
          }),
        })
      );
      expect(disabledRes.status).toBe(400);
      expect(db.getDocData('admins', 'uid-disabled')).toBeNull();

      // Atomic commit succeeds for verified active target
      const successRes = await adminRolesPost(
        new NextRequest('http://localhost:3000/api/v1/admin/roles', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${makeJwt('uid-super-1')}`,
          },
          body: JSON.stringify({
            targetUid: 'uid-target-mod',
            targetEmail: 'mod@eligibleiq.in',
            newRole: 'moderator',
            reason: 'Verified reviewer onboarding',
          }),
        })
      );
      expect(successRes.status).toBe(200);
      const successJson = await successRes.json();
      expect(successJson.data.record.role).toBe('moderator');
      expect(successJson.data.audit.action).toBe('ADMIN_ROLE_ASSIGNED');

      const storedRole = db.getDocData('admins', 'uid-target-mod');
      expect(storedRole?.role).toBe('moderator');
      expect(storedRole?.status).toBe('active');
      const auditLogs = db.listCol('adminAuditLogs');
      expect(auditLogs).toHaveLength(1);
      expect(auditLogs[0]?.data.targetUid).toBe('uid-target-mod');
      expect(auditLogs[0]?.data.newRole).toBe('moderator');
    });

    it('rolls back completely on audit failure or concurrency conflict and never grants partial privileges', async () => {
      const db = new MockFirestore();
      db.seed('admins', 'uid-super-1', makeAdminDoc('uid-super-1', PRIMARY_SUPER_ADMIN_EMAIL, 'super_admin'));
      db.seed('admins', 'uid-super-2', makeAdminDoc('uid-super-2', 'super2@eligibleiq.in', 'super_admin'));

      configureMocks(db, [
        { uid: 'uid-super-1', email: PRIMARY_SUPER_ADMIN_EMAIL, emailVerified: true },
        { uid: 'uid-super-2', email: 'super2@eligibleiq.in', emailVerified: true },
        { uid: 'uid-target-admin', email: 'admin2@eligibleiq.in', emailVerified: true },
      ]);

      // Simulate audit write failure during commit
      db.onBeforeTxCommit = () => {
        throw new Error('Simulated audit log write failure');
      };

      const failedCommitRes = await adminRolesPost(
        new NextRequest('http://localhost:3000/api/v1/admin/roles', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${makeJwt('uid-super-1')}`,
          },
          body: JSON.stringify({
            targetUid: 'uid-target-admin',
            targetEmail: 'admin2@eligibleiq.in',
            newRole: 'admin',
            reason: 'Atomic failure test',
          }),
        })
      );
      expect(failedCommitRes.status).toBe(500);
      expect(db.getDocData('admins', 'uid-target-admin')).toBeNull();
      expect(db.listCol('adminAuditLogs')).toHaveLength(0);

      // Simulate concurrent mutation detected inside transaction read
      db.onBeforeTxCommit = null;
      db.onBeforeRunTransaction = () => {
        db.seed(
          'admins',
          'uid-target-admin',
          makeAdminDoc('uid-target-admin', 'admin2@eligibleiq.in', 'viewer')
        );
      };

      const conflictRes = await adminRolesPost(
        new NextRequest('http://localhost:3000/api/v1/admin/roles', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${makeJwt('uid-super-1')}`,
          },
          body: JSON.stringify({
            targetUid: 'uid-target-admin',
            targetEmail: 'admin2@eligibleiq.in',
            newRole: 'admin',
            reason: 'Concurrent modification test',
          }),
        })
      );
      expect(conflictRes.status).toBe(500);
      // Concurrent viewer role was preserved, not overwritten with admin
      expect(db.getDocData('admins', 'uid-target-admin')?.role).toBe('viewer');
      expect(db.listCol('adminAuditLogs')).toHaveLength(0);
    });

    it('protects last active Super Admin and ensures revoked users cannot rely on signed custom claim hints', async () => {
      const db = new MockFirestore();
      db.seed('admins', 'uid-super-1', makeAdminDoc('uid-super-1', PRIMARY_SUPER_ADMIN_EMAIL, 'super_admin'));
      db.seed('admins', 'uid-super-2', makeAdminDoc('uid-super-2', 'super2@eligibleiq.in', 'super_admin'));
      db.seed(
        'admins',
        'uid-revoked-claim',
        makeAdminDoc('uid-revoked-claim', 'revoked@eligibleiq.in', 'super_admin', 'revoked')
      );

      configureMocks(db, [
        { uid: 'uid-super-1', email: PRIMARY_SUPER_ADMIN_EMAIL, emailVerified: true },
        { uid: 'uid-super-2', email: 'super2@eligibleiq.in', emailVerified: true },
        {
          uid: 'uid-revoked-claim',
          email: 'revoked@eligibleiq.in',
          emailVerified: true,
          adminRoleClaim: 'super_admin',
        },
      ]);

      // Revoked record with stale Firebase custom claim still gets 'none'
      const revokedSelfRes = await adminRolesGet(
        new NextRequest('http://localhost:3000/api/v1/admin/roles?self=1', {
          headers: { Authorization: `Bearer ${makeJwt('uid-revoked-claim')}` },
        })
      );
      expect(revokedSelfRes.status).toBe(200);
      expect((await revokedSelfRes.json()).data.role).toBe('none');

      // Super Admin 1 can demote Super Admin 2 (2 active Super Admins -> 1 left)
      const demoteSecondRes = await adminRolesPost(
        new NextRequest('http://localhost:3000/api/v1/admin/roles', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${makeJwt('uid-super-1')}`,
          },
          body: JSON.stringify({
            targetUid: 'uid-super-2',
            targetEmail: 'super2@eligibleiq.in',
            newRole: 'admin',
            reason: 'Demote second super admin',
          }),
        })
      );
      expect(demoteSecondRes.status).toBe(200);

      // Self-demotion by last Super Admin is blocked (403)
      const selfDemoteRes = await adminRolesPost(
        new NextRequest('http://localhost:3000/api/v1/admin/roles', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${makeJwt('uid-super-1')}`,
          },
          body: JSON.stringify({
            targetUid: 'uid-super-1',
            targetEmail: PRIMARY_SUPER_ADMIN_EMAIL,
            newRole: 'none',
            reason: 'Attempt self revoke',
          }),
        })
      );
      expect(selfDemoteRes.status).toBe(403);
    });
  });

  // =========================================================================
  // 2. Invitation Replay & Revoked Inviters
  // =========================================================================
  describe('2. Invitation Replay & Revoked Inviter Protection', () => {
    it('allows single acceptance of a valid invitation and rejects replay attacks', async () => {
      const db = new MockFirestore();
      const org = makeOrgDoc('org-alpha');
      db.seed('organizations', org.id, org as unknown as Record<string, unknown>);
      db.seed(
        'organizationMemberships',
        'org-alpha_uid-owner-a',
        makeMembershipDoc('org-alpha', 'uid-owner-a', 'organization_owner', 'active', 'owner@alpha.org') as unknown as Record<string, unknown>
      );

      configureMocks(db, [
        { uid: 'uid-owner-a', email: 'owner@alpha.org', emailVerified: true },
        { uid: 'uid-invitee', email: 'opp.mgr@alpha.org', emailVerified: true, displayName: 'Opp Manager' },
      ]);

      // Owner creates invitation via transactional route
      const inviteRes = await orgMembershipsPost(
        new NextRequest('http://localhost:3000/api/v1/organizations/org-alpha/memberships', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${makeJwt('uid-owner-a')}`,
          },
          body: JSON.stringify({
            action: 'invite',
            invitedEmail: 'opp.mgr@alpha.org',
            assignedRole: 'opportunity_manager',
          }),
        }),
        { params: Promise.resolve({ id: 'org-alpha' }) }
      );
      expect(inviteRes.status).toBe(200);
      const inviteJson = await inviteRes.json();
      const invitationId = inviteJson.data.invitation.id as string;

      // Invitee accepts once
      const firstAccept = await orgMembershipsPost(
        new NextRequest('http://localhost:3000/api/v1/organizations/org-alpha/memberships', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${makeJwt('uid-invitee')}`,
          },
          body: JSON.stringify({
            action: 'accept',
            invitationId,
          }),
        }),
        { params: Promise.resolve({ id: 'org-alpha' }) }
      );
      expect(firstAccept.status).toBe(200);
      const acceptedMember = db.getDocData('organizationMemberships', 'org-alpha_uid-invitee');
      expect(acceptedMember?.role).toBe('opportunity_manager');
      expect(acceptedMember?.status).toBe('active');
      expect(db.getDocData('organizationInvitations', invitationId)?.status).toBe('accepted');

      // Replaying the exact same invitationId is blocked
      const replayAccept = await orgMembershipsPost(
        new NextRequest('http://localhost:3000/api/v1/organizations/org-alpha/memberships', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${makeJwt('uid-invitee')}`,
          },
          body: JSON.stringify({
            action: 'accept',
            invitationId,
          }),
        }),
        { params: Promise.resolve({ id: 'org-alpha' }) }
      );
      expect(replayAccept.status).toBe(403);
      const replayJson = await replayAccept.json();
      expect(replayJson.error.message).toContain('invalid or expired');
    });

    it('rejects pending invitations when inviter has been revoked, demoted, or lacks privileged invite rights', async () => {
      const db = new MockFirestore();
      const org = makeOrgDoc('org-beta');
      db.seed('organizations', org.id, org as unknown as Record<string, unknown>);

      const revokedInviter = makeMembershipDoc('org-beta', 'uid-revoked-admin', 'organization_admin', 'revoked', 'revoked-admin@beta.org');
      const demotedInviter = makeMembershipDoc('org-beta', 'uid-demoted-viewer', 'viewer', 'active', 'demoted@beta.org');
      const orgAdminInviter = makeMembershipDoc('org-beta', 'uid-org-admin', 'organization_admin', 'active', 'orgadmin@beta.org');
      const owner = makeMembershipDoc('org-beta', 'uid-owner-b', 'organization_owner', 'active', 'owner@beta.org');

      for (const m of [revokedInviter, demotedInviter, orgAdminInviter, owner]) {
        db.seed('organizationMemberships', m.id, m as unknown as Record<string, unknown>);
      }

      const futureIso = new Date(Date.now() + 86_400_000).toISOString();
      const inviteFromRevoked: OrganizationInvitationRecord = {
        id: 'inv-revoked-inviter',
        organizationId: 'org-beta',
        invitedEmail: 'candidate@beta.org',
        assignedRole: 'analyst',
        status: 'pending',
        invitedByUid: 'uid-revoked-admin',
        invitedByEmail: 'revoked-admin@beta.org',
        createdAt: '2026-10-01T00:00:00.000Z',
        expiresAt: futureIso,
      };
      const inviteFromDemoted: OrganizationInvitationRecord = {
        ...inviteFromRevoked,
        id: 'inv-demoted-inviter',
        invitedByUid: 'uid-demoted-viewer',
        invitedByEmail: 'demoted@beta.org',
      };
      const privilegedInviteFromAdmin: OrganizationInvitationRecord = {
        ...inviteFromRevoked,
        id: 'inv-admin-privileged',
        assignedRole: 'organization_owner',
        invitedByUid: 'uid-org-admin',
        invitedByEmail: 'orgadmin@beta.org',
      };

      db.seed('organizationInvitations', inviteFromRevoked.id, inviteFromRevoked as unknown as Record<string, unknown>);
      db.seed('organizationInvitations', inviteFromDemoted.id, inviteFromDemoted as unknown as Record<string, unknown>);
      db.seed('organizationInvitations', privilegedInviteFromAdmin.id, privilegedInviteFromAdmin as unknown as Record<string, unknown>);

      configureMocks(db, [
        { uid: 'uid-candidate', email: 'candidate@beta.org', emailVerified: true, displayName: 'Candidate' },
      ]);

      for (const invitationId of ['inv-revoked-inviter', 'inv-demoted-inviter', 'inv-admin-privileged']) {
        const res = await orgMembershipsPost(
          new NextRequest('http://localhost:3000/api/v1/organizations/org-beta/memberships', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${makeJwt('uid-candidate')}`,
            },
            body: JSON.stringify({ action: 'accept', invitationId }),
          }),
          { params: Promise.resolve({ id: 'org-beta' }) }
        );
        expect(res.status).toBe(403);
        const json = await res.json();
        expect(json.error.message).toContain('Inviter no longer authorized');
      }
      expect(db.getDocData('organizationMemberships', 'org-beta_uid-candidate')).toBeNull();

      // Domain helper also enforces inviter status & emailVerified checks when memberships provided
      const domainRevokedCheck = acceptOrganizationInvitation({
        invitation: inviteFromRevoked,
        authenticatedUser: { uid: 'uid-candidate', email: 'candidate@beta.org', emailVerified: true },
        memberships: [revokedInviter, owner],
      });
      expect(domainRevokedCheck.success).toBe(false);
      expect(domainRevokedCheck.error).toContain('Inviter');

      const domainUnverifiedCheck = acceptOrganizationInvitation({
        invitation: {
          ...inviteFromRevoked,
          invitedByUid: 'uid-owner-b',
        },
        authenticatedUser: { uid: 'uid-candidate', email: 'candidate@beta.org', emailVerified: false },
        memberships: [owner],
      });
      expect(domainUnverifiedCheck.success).toBe(false);
      expect(domainUnverifiedCheck.error).toContain('Verified');
    });
  });

  // =========================================================================
  // 3. Last-Owner Protection & Membership Mutation Safeguards
  // =========================================================================
  describe('3. Last-Owner Protection & Membership Authority Boundaries', () => {
    it('prevents demoting or revoking the sole active organization_owner and blocks privilege escalation by organization_admin', async () => {
      const db = new MockFirestore();
      const org = makeOrgDoc('org-gamma');
      db.seed('organizations', org.id, org as unknown as Record<string, unknown>);

      const soleOwner = makeMembershipDoc('org-gamma', 'uid-owner-1', 'organization_owner', 'active', 'owner1@gamma.org');
      const orgAdmin = makeMembershipDoc('org-gamma', 'uid-admin-1', 'organization_admin', 'active', 'admin1@gamma.org');
      const analyst = makeMembershipDoc('org-gamma', 'uid-analyst-1', 'analyst', 'active', 'analyst1@gamma.org');
      for (const m of [soleOwner, orgAdmin, analyst]) {
        db.seed('organizationMemberships', m.id, m as unknown as Record<string, unknown>);
      }

      configureMocks(db, [
        { uid: 'uid-owner-1', email: 'owner1@gamma.org', emailVerified: true },
        { uid: 'uid-admin-1', email: 'admin1@gamma.org', emailVerified: true },
        { uid: 'uid-analyst-1', email: 'analyst1@gamma.org', emailVerified: true },
      ]);

      // Self-demotion/revocation by sole owner fails (403)
      const ownerSelfRevoke = await orgMembershipsPost(
        new NextRequest('http://localhost:3000/api/v1/organizations/org-gamma/memberships', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${makeJwt('uid-owner-1')}`,
          },
          body: JSON.stringify({
            action: 'update',
            memberId: 'org-gamma_uid-owner-1',
            newRole: 'revoke',
          }),
        }),
        { params: Promise.resolve({ id: 'org-gamma' }) }
      );
      expect(ownerSelfRevoke.status).toBe(403);

      // organization_admin cannot demote or revoke organization_owner
      const adminMutateOwner = await orgMembershipsPost(
        new NextRequest('http://localhost:3000/api/v1/organizations/org-gamma/memberships', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${makeJwt('uid-admin-1')}`,
          },
          body: JSON.stringify({
            action: 'update',
            memberId: 'org-gamma_uid-owner-1',
            newRole: 'viewer',
          }),
        }),
        { params: Promise.resolve({ id: 'org-gamma' }) }
      );
      expect(adminMutateOwner.status).toBe(403);

      // organization_admin cannot promote analyst to organization_admin or organization_owner
      const adminEscalate = await orgMembershipsPost(
        new NextRequest('http://localhost:3000/api/v1/organizations/org-gamma/memberships', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${makeJwt('uid-admin-1')}`,
          },
          body: JSON.stringify({
            action: 'update',
            memberId: 'org-gamma_uid-analyst-1',
            newRole: 'organization_owner',
          }),
        }),
        { params: Promise.resolve({ id: 'org-gamma' }) }
      );
      expect(adminEscalate.status).toBe(403);

      // When a second active owner exists, Owner 1 CAN demote Owner 2, leaving Owner 1 protected
      const secondOwner = makeMembershipDoc('org-gamma', 'uid-owner-2', 'organization_owner', 'active', 'owner2@gamma.org');
      db.seed('organizationMemberships', secondOwner.id, secondOwner as unknown as Record<string, unknown>);

      const demoteSecondOwner = await orgMembershipsPost(
        new NextRequest('http://localhost:3000/api/v1/organizations/org-gamma/memberships', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${makeJwt('uid-owner-1')}`,
          },
          body: JSON.stringify({
            action: 'update',
            memberId: 'org-gamma_uid-owner-2',
            newRole: 'organization_admin',
          }),
        }),
        { params: Promise.resolve({ id: 'org-gamma' }) }
      );
      expect(demoteSecondOwner.status).toBe(200);
      expect(db.getDocData('organizationMemberships', 'org-gamma_uid-owner-2')?.role).toBe(
        'organization_admin'
      );

      // Verify invitation revocation & revocation replay guard
      const pendingInviteRes = createOrganizationInvitation({
        organization: org,
        actorUser: { uid: 'uid-owner-1', email: 'owner1@gamma.org' },
        memberships: [soleOwner, orgAdmin],
        existingInvitations: [],
        invitedEmail: 'new.reviewer@gamma.org',
        assignedRole: 'analyst',
      });
      expect(pendingInviteRes.success).toBe(true);
      const pendingInv = { ...pendingInviteRes.invitation!, id: 'inv-gamma-1' };
      db.seed('organizationInvitations', pendingInv.id, pendingInv as unknown as Record<string, unknown>);

      const revokeInvRes = await orgMembershipsPost(
        new NextRequest('http://localhost:3000/api/v1/organizations/org-gamma/memberships', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${makeJwt('uid-owner-1')}`,
          },
          body: JSON.stringify({
            action: 'revoke_invitation',
            invitationId: 'inv-gamma-1',
          }),
        }),
        { params: Promise.resolve({ id: 'org-gamma' }) }
      );
      expect(revokeInvRes.status).toBe(200);
      expect(db.getDocData('organizationInvitations', 'inv-gamma-1')?.status).toBe('revoked');

      const reRevokeInvRes = await orgMembershipsPost(
        new NextRequest('http://localhost:3000/api/v1/organizations/org-gamma/memberships', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${makeJwt('uid-owner-1')}`,
          },
          body: JSON.stringify({
            action: 'revoke_invitation',
            invitationId: 'inv-gamma-1',
          }),
        }),
        { params: Promise.resolve({ id: 'org-gamma' }) }
      );
      expect(reRevokeInvRes.status).toBe(403);
    });
  });

  // =========================================================================
  // 4. Cross-Tenant Resource Access, Workspace Isolation & Truthful 503 States
  // =========================================================================
  describe('4. Cross-Tenant Isolation & Truthful Unavailable Endpoints', () => {
    it('blocks cross-tenant access across opportunities, campaigns, verification, analytics, and memberships', async () => {
      const db = new MockFirestore();
      const orgA = makeOrgDoc('org-a');
      const orgB = makeOrgDoc('org-b');
      const orgSuspended = makeOrgDoc('org-suspended', { organizationStatus: 'Suspended' });

      db.seed('organizations', orgA.id, orgA as unknown as Record<string, unknown>);
      db.seed('organizations', orgB.id, orgB as unknown as Record<string, unknown>);
      db.seed('organizations', orgSuspended.id, orgSuspended as unknown as Record<string, unknown>);

      db.seed(
        'organizationMemberships',
        'org-a_uid-owner-a',
        makeMembershipDoc('org-a', 'uid-owner-a', 'organization_owner', 'active', 'ownera@org-a.org') as unknown as Record<string, unknown>
      );
      db.seed(
        'organizationMemberships',
        'org-b_uid-owner-b',
        makeMembershipDoc('org-b', 'uid-owner-b', 'organization_owner', 'active', 'ownerb@org-b.org') as unknown as Record<string, unknown>
      );
      db.seed(
        'organizationMemberships',
        'org-suspended_uid-owner-a',
        makeMembershipDoc('org-suspended', 'uid-owner-a', 'organization_owner', 'active', 'ownera@org-a.org') as unknown as Record<string, unknown>
      );

      db.seed('organizationOpportunitySubmissions', 'sub-a-1', {
        organizationId: 'org-a',
        title: 'Org A Fellowship',
        internalReviewerNotes: 'PRIVATE_ORG_A_ADMIN_NOTE',
      });
      db.seed('organizationOpportunitySubmissions', 'sub-b-1', {
        organizationId: 'org-b',
        title: 'Org B Secret Draft',
        internalReviewerNotes: 'PRIVATE_ORG_B_ADMIN_NOTE',
      });
      db.seed('campaigns', 'camp-a-1', {
        organizationId: 'org-a',
        title: 'Org A Campaign',
        internalReviewerNotes: 'PRIVATE_CAMP_NOTE',
      });
      db.seed('campaigns', 'camp-b-1', {
        organizationId: 'org-b',
        title: 'Org B Campaign',
      });

      configureMocks(db, [
        { uid: 'uid-owner-a', email: 'ownera@org-a.org', emailVerified: true },
        { uid: 'uid-owner-b', email: 'ownerb@org-b.org', emailVerified: true },
        { uid: 'uid-unverified', email: 'unverified@org-a.org', emailVerified: false },
      ]);

      const ownerAToken = makeJwt('uid-owner-a');

      // Cross-tenant attempts by Owner A targeting org-b MUST return 403
      const crossOppsGet = await orgOppsGet(
        new NextRequest('http://localhost:3000/api/v1/organizations/org-b/opportunities', {
          headers: { Authorization: `Bearer ${ownerAToken}` },
        }),
        { params: Promise.resolve({ id: 'org-b' }) }
      );
      expect(crossOppsGet.status).toBe(403);

      const crossOppsPost = await orgOppsPost(
        new NextRequest('http://localhost:3000/api/v1/organizations/org-b/opportunities', {
          method: 'POST',
          headers: { Authorization: `Bearer ${ownerAToken}` },
        }),
        { params: Promise.resolve({ id: 'org-b' }) }
      );
      expect(crossOppsPost.status).toBe(403);

      const crossCampaignsGet = await orgCampaignsGet(
        new NextRequest('http://localhost:3000/api/v1/organizations/org-b/campaigns', {
          headers: { Authorization: `Bearer ${ownerAToken}` },
        }),
        { params: Promise.resolve({ id: 'org-b' }) }
      );
      expect(crossCampaignsGet.status).toBe(403);

      const crossVerifGet = await orgVerifGet(
        new NextRequest('http://localhost:3000/api/v1/organizations/org-b/verification', {
          headers: { Authorization: `Bearer ${ownerAToken}` },
        }),
        { params: Promise.resolve({ id: 'org-b' }) }
      );
      expect(crossVerifGet.status).toBe(403);

      const crossAnalyticsGet = await orgAnalyticsGet(
        new NextRequest('http://localhost:3000/api/v1/analytics/organization?organizationId=org-b', {
          headers: { Authorization: `Bearer ${ownerAToken}` },
        })
      );
      expect(crossAnalyticsGet.status).toBe(403);

      const crossMembershipsPost = await orgMembershipsPost(
        new NextRequest('http://localhost:3000/api/v1/organizations/org-b/memberships', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ownerAToken}`,
          },
          body: JSON.stringify({
            action: 'invite',
            invitedEmail: 'attacker@evil.org',
            assignedRole: 'organization_owner',
          }),
        }),
        { params: Promise.resolve({ id: 'org-b' }) }
      );
      expect(crossMembershipsPost.status).toBe(403);

      // Suspended organization blocks membership mutations even for active owner
      const suspendedMutRes = await orgMembershipsPost(
        new NextRequest('http://localhost:3000/api/v1/organizations/org-suspended/memberships', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${ownerAToken}`,
          },
          body: JSON.stringify({
            action: 'invite',
            invitedEmail: 'someone@org.org',
            assignedRole: 'viewer',
          }),
        }),
        { params: Promise.resolve({ id: 'org-suspended' }) }
      );
      expect(suspendedMutRes.status).toBe(403);

      // Unverified email fails closed on workspace & registration
      const unverifiedWorkspaceRes = await orgWorkspaceGet(
        new NextRequest('http://localhost:3000/api/v1/organizations/workspace', {
          headers: { Authorization: `Bearer ${makeJwt('uid-unverified')}` },
        })
      );
      expect(unverifiedWorkspaceRes.status).toBe(403);

      // Owner A workspace returns only org-a + org-suspended (Owner A's memberships) and never org-b,
      // and strips internalReviewerNotes from organizations, submissions, and campaigns.
      const workspaceRes = await orgWorkspaceGet(
        new NextRequest('http://localhost:3000/api/v1/organizations/workspace', {
          headers: { Authorization: `Bearer ${ownerAToken}` },
        })
      );
      expect(workspaceRes.status).toBe(200);
      const wsJson = await workspaceRes.json();
      const orgIds = (wsJson.data.organizations as Array<{ id: string }>).map((o) => o.id);
      expect(orgIds).toContain('org-a');
      expect(orgIds).not.toContain('org-b');
      expect((wsJson.data.submissions as Array<{ id: string }>).map((s) => s.id)).toEqual(['sub-a-1']);
      expect((wsJson.data.campaigns as Array<{ id: string }>).map((c) => c.id)).toEqual(['camp-a-1']);
      expect('internalReviewerNotes' in wsJson.data.organizations[0]).toBe(false);
      expect('internalReviewerNotes' in wsJson.data.submissions[0]).toBe(false);
      expect('internalReviewerNotes' in wsJson.data.campaigns[0]).toBe(false);

      // Authorized tenant reads strip private notes; empty draft requests fail validation, unavailable integrations return 503
      const authOppsGet = await orgOppsGet(
        new NextRequest('http://localhost:3000/api/v1/organizations/org-a/opportunities', {
          headers: { Authorization: `Bearer ${ownerAToken}` },
        }),
        { params: Promise.resolve({ id: 'org-a' }) }
      );
      expect(authOppsGet.status).toBe(200);
      const authOppsJson = await authOppsGet.json();
      expect('internalReviewerNotes' in authOppsJson.data.submissions[0]).toBe(false);

      const authOppsPost = await orgOppsPost(
        new NextRequest('http://localhost:3000/api/v1/organizations/org-a/opportunities', {
          method: 'POST',
          headers: { Authorization: `Bearer ${ownerAToken}` },
        }),
        { params: Promise.resolve({ id: 'org-a' }) }
      );
      expect(authOppsPost.status).toBe(400);

      const authCampPost = await orgCampaignsPost(
        new NextRequest('http://localhost:3000/api/v1/organizations/org-a/campaigns', {
          method: 'POST',
          headers: { Authorization: `Bearer ${ownerAToken}` },
        }),
        { params: Promise.resolve({ id: 'org-a' }) }
      );
      expect(authCampPost.status).toBe(400);

      const authVerifPost = await orgVerifPost(
        new NextRequest('http://localhost:3000/api/v1/organizations/org-a/verification', {
          method: 'POST',
          headers: { Authorization: `Bearer ${ownerAToken}` },
        }),
        { params: Promise.resolve({ id: 'org-a' }) }
      );
      expect(authVerifPost.status).toBe(503);

      const authVerifDel = await orgVerifDelete(
        new NextRequest('http://localhost:3000/api/v1/organizations/org-a/verification', {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${ownerAToken}` },
        }),
        { params: Promise.resolve({ id: 'org-a' }) }
      );
      expect(authVerifDel.status).toBe(503);

      const authAnalyticsGet = await orgAnalyticsGet(
        new NextRequest('http://localhost:3000/api/v1/analytics/organization?organizationId=org-a', {
          headers: { Authorization: `Bearer ${ownerAToken}` },
        })
      );
      expect(authAnalyticsGet.status).toBe(503);
    });

    it('creates organizations atomically in Pending Verification, exposes sanitized public profiles, and returns 503 when Firestore is unavailable', async () => {
      const db = new MockFirestore();
      db.seed('organizationPublicProfiles', 'org-verified-pub', {
        slug: 'org-verified-pub',
        displayName: 'Public Verified Org',
        status: 'Verified',
        verificationStatus: 'Verified',
        registrationIdentifier: 'PRIVATE_CIN_SHOULD_STRIP',
        internalReviewerNotes: 'PRIVATE_NOTE_SHOULD_STRIP',
      });
      db.seed('organizationPublicProfiles', 'org-unverified-pub', {
        slug: 'org-unverified-pub',
        displayName: 'Pending Org',
        status: 'Verified',
        verificationStatus: 'Pending Verification',
      });

      configureMocks(db, [
        { uid: 'uid-founder', email: 'founder@cosmos.in', emailVerified: true, displayName: 'Founder' },
      ]);

      const publicRes = await orgsPublicGet(
        new NextRequest('http://localhost:3000/api/v1/organizations')
      );
      expect(publicRes.status).toBe(200);
      const publicJson = await publicRes.json();
      expect(publicJson.data.organizations).toHaveLength(1);
      expect(publicJson.data.organizations[0].id).toBe('org-verified-pub');
      expect('registrationIdentifier' in publicJson.data.organizations[0]).toBe(false);
      expect('internalReviewerNotes' in publicJson.data.organizations[0]).toBe(false);

      const regRes = await orgsRegisterPost(
        new NextRequest('http://localhost:3000/api/v1/organizations', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${makeJwt('uid-founder')}`,
          },
          body: JSON.stringify({
            displayName: 'Cosmos Aerospace Lab',
            legalName: 'Cosmos Aerospace Lab Pvt Ltd',
            organizationType: 'Startup',
            officialWebsite: 'https://cosmosaero.in',
            country: 'India',
            stateRegion: 'Tamil Nadu',
            city: 'Chennai',
            description: 'Small satellite propulsion and orbital engineering lab for students.',
            industryDomain: 'Aerospace',
            officialContactEmail: 'careers@cosmosaero.in',
            representativeName: 'Founder',
            representativeDesignation: 'CEO',
            representativeWorkEmail: 'founder@cosmos.in',
            registrationIdentifier: 'CIN-COSMOS-01',
            authorityProofSummary: 'MCA certificate verified',
          }),
        })
      );
      expect(regRes.status).toBe(201);
      const regJson = await regRes.json();
      expect(regJson.data.organization.verificationStatus).toBe('Pending Verification');
      expect(regJson.data.ownerMembership.role).toBe('organization_owner');
      expect(db.listCol('organizationAuditEvents').length).toBeGreaterThanOrEqual(1);

      // Unavailable Firestore fails closed truthfully with 503
      configureMocks(null, [
        { uid: 'uid-founder', email: 'founder@cosmos.in', emailVerified: true },
      ]);
      const unavailablePublic = await orgsPublicGet(
        new NextRequest('http://localhost:3000/api/v1/organizations')
      );
      expect(unavailablePublic.status).toBe(503);
    });
  });

  // =========================================================================
  // 5. Workspace UI Integration Safeguards Check
  // =========================================================================
  describe('5. Admin & Organization Workspace UI Integration Guards', () => {
    it('maintains UID-scoped isolation, permission visibility, last-owner UI guard, and emailVerified gate', () => {
      const adminSource = readFileSync(
        join(process.cwd(), 'components/AdminDashboardWorkspace.tsx'),
        'utf8'
      );
      expect(adminSource).toContain('prevAdminUidRef');
      expect(adminSource).toContain('roleRegistryErrorState');
      expect(adminSource).toContain('isPendingAdminVerification');
      expect(adminSource).toContain('visibleNavItems');
      expect(adminSource).toContain('payload.data.audit');
      expect(adminSource).not.toContain('appendAuditEvent({');

      const orgSource = readFileSync(
        join(process.cwd(), 'components/OrganizationPortalWorkspace.tsx'),
        'utf8'
      );
      expect(orgSource).toContain('Verified Email Required for Organization Dashboard');
      expect(orgSource).toContain("action: 'revoke_invitation'");
      expect(orgSource).toContain('Last Owner Protected');
      expect(orgSource).toContain('setEditingSubmissionId(null)');
      expect(orgSource).toContain('setWizardStep(1)');
    });
  });
});
