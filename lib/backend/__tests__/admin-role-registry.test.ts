import { afterEach, describe, expect, it } from 'bun:test';
import { NextRequest } from 'next/server';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { PRIMARY_SUPER_ADMIN_EMAIL } from '@/lib/admin/admin-engine';
import {
  createInMemoryAdminRoleRepositoryForTesting,
  listDurableAdminRoles,
  migrateLegacyAdminsToCanonicalRegistry,
  mutateDurableAdminRole,
  resolveAuthoritativeAdminRole,
  setAdminRoleRegistryOverrideForTesting,
  type AdminRoleRegistryRepository,
  type DurableAdminRoleRecord,
} from '@/lib/backend/auth/admin-role-registry';
import {
  setRequestAuthOverridesForTesting,
  verifyRequestAuthToken,
} from '@/lib/backend/auth/request-auth';
import {
  GET as rolesGet,
  POST as rolesPost,
} from '@/app/api/v1/admin/roles/route';
import {
  GET as moderationGet,
  POST as moderationPost,
} from '@/app/api/v1/admin/moderation/route';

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
  })}.validFirebaseSig123`;
}

function makeRecord(
  overrides: Partial<DurableAdminRoleRecord> & {
    uid: string;
    email: string;
    role: DurableAdminRoleRecord['role'];
  }
): DurableAdminRoleRecord {
  return {
    displayName: overrides.displayName || overrides.email,
    status: overrides.status || 'active',
    permissions: overrides.permissions || [],
    source: overrides.source || 'in_memory_test',
    provisionedVia: overrides.provisionedVia || 'super_admin_assignment',
    assignedByUid: overrides.assignedByUid || 'uid-super-1',
    assignedByEmail: overrides.assignedByEmail || PRIMARY_SUPER_ADMIN_EMAIL,
    assignedAt: overrides.assignedAt || '2026-10-01T00:00:00.000Z',
    updatedAt: overrides.updatedAt || '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('Canonical Persistent Administrative Role Registry', () => {
  afterEach(() => {
    setAdminRoleRegistryOverrideForTesting(null);
    setRequestAuthOverridesForTesting(null);
  });

  it('supports Super Admin, Admin, Moderator, and Viewer roles with explicit permissions and active/revoked status', async () => {
    const repo = createInMemoryAdminRoleRepositoryForTesting([
      makeRecord({
        uid: 'uid-super',
        email: 'super@eligibleiq.in',
        role: 'super_admin',
      }),
      makeRecord({
        uid: 'uid-admin',
        email: 'admin@eligibleiq.in',
        role: 'admin',
      }),
      makeRecord({
        uid: 'uid-mod',
        email: 'mod@eligibleiq.in',
        role: 'moderator',
      }),
      makeRecord({
        uid: 'uid-viewer',
        email: 'viewer@eligibleiq.in',
        role: 'viewer',
      }),
      makeRecord({
        uid: 'uid-revoked-admin',
        email: 'revoked@eligibleiq.in',
        role: 'admin',
        status: 'revoked',
      }),
    ]);

    const superRes = await resolveAuthoritativeAdminRole({
      uid: 'uid-super',
      emailVerified: true,
      options: { roleRegistryRepository: repo },
    });
    expect(superRes.role).toBe('super_admin');
    expect(superRes.permissions).toContain('manage_admin_roles');

    const adminRes = await resolveAuthoritativeAdminRole({
      uid: 'uid-admin',
      emailVerified: true,
      options: { roleRegistryRepository: repo },
    });
    expect(adminRes.role).toBe('admin');
    expect(adminRes.permissions).toContain('publish_opportunity');
    expect(adminRes.permissions).not.toContain('manage_admin_roles');

    const modRes = await resolveAuthoritativeAdminRole({
      uid: 'uid-mod',
      emailVerified: true,
      options: { roleRegistryRepository: repo },
    });
    expect(modRes.role).toBe('moderator');
    expect(modRes.permissions).toContain('approve_reject_opportunity');
    expect(modRes.permissions).not.toContain('publish_opportunity');

    const viewerRes = await resolveAuthoritativeAdminRole({
      uid: 'uid-viewer',
      emailVerified: true,
      options: { roleRegistryRepository: repo },
    });
    expect(viewerRes.role).toBe('viewer');
    expect(viewerRes.permissions).toContain('view_admin_dashboard');
    expect(viewerRes.permissions).not.toContain('edit_opportunity');

    const revokedRes = await resolveAuthoritativeAdminRole({
      uid: 'uid-revoked-admin',
      emailVerified: true,
      options: { roleRegistryRepository: repo },
    });
    expect(revokedRes.role).toBe('none');
    expect(revokedRes.permissions).toEqual([]);
    expect(revokedRes.reason).toBe('revoked_registry_record');
  });

  it('treats verified custom claims strictly as non-authoritative hints and never bypasses missing or revoked assignments', async () => {
    const repo = createInMemoryAdminRoleRepositoryForTesting([
      makeRecord({
        uid: 'uid-revoked-super',
        email: PRIMARY_SUPER_ADMIN_EMAIL,
        role: 'super_admin',
        status: 'revoked',
      }),
      makeRecord({
        uid: 'uid-real-viewer',
        email: 'analyst@eligibleiq.in',
        role: 'viewer',
        status: 'active',
      }),
    ]);

    const verifyMissingClaim = await verifyRequestAuthToken(
      `Bearer ${makeJwt('uid-unassigned-claim-user')}`,
      {
        nowSec: 1_760_000_100,
        firebaseAuth: {
          verifyIdToken: async () =>
            ({
              uid: 'uid-unassigned-claim-user',
              email: PRIMARY_SUPER_ADMIN_EMAIL,
              email_verified: true,
              iat: 1_760_000_000,
              exp: 1_760_003_600,
              adminRole: 'super_admin',
            }) as unknown as DecodedIdToken,
        },
        roleRegistryRepository: repo,
        supabaseAuth: null,
      }
    );
    expect(verifyMissingClaim.authenticated).toBe(true);
    expect(verifyMissingClaim.identity?.adminRole).toBe('none');
    expect(verifyMissingClaim.identity?.adminPermissions).toEqual([]);

    const verifyRevokedClaim = await verifyRequestAuthToken(
      `Bearer ${makeJwt('uid-revoked-super')}`,
      {
        nowSec: 1_760_000_100,
        firebaseAuth: {
          verifyIdToken: async () =>
            ({
              uid: 'uid-revoked-super',
              email: PRIMARY_SUPER_ADMIN_EMAIL,
              email_verified: true,
              iat: 1_760_000_000,
              exp: 1_760_003_600,
              adminRole: 'super_admin',
            }) as unknown as DecodedIdToken,
        },
        roleRegistryRepository: repo,
        supabaseAuth: null,
      }
    );
    expect(verifyRevokedClaim.authenticated).toBe(true);
    expect(verifyRevokedClaim.identity?.adminRole).toBe('none');
    expect(verifyRevokedClaim.identity?.adminPermissions).toEqual([]);

    // Signed claim hinting super_admin cannot escalate an active viewer
    const viewerHintRes = await resolveAuthoritativeAdminRole({
      uid: 'uid-real-viewer',
      emailVerified: true,
      customClaimHint: 'super_admin',
      options: { roleRegistryRepository: repo },
    });
    expect(viewerHintRes.role).toBe('viewer');
    expect(viewerHintRes.claimHintIgnored).toBe(true);
  });

  it('fails closed when role storage is unavailable or throws, and never simulates successful persistence', async () => {
    const unavailableRes = await resolveAuthoritativeAdminRole({
      uid: 'uid-any',
      emailVerified: true,
      customClaimHint: 'super_admin',
      options: { roleRegistryRepository: null },
    });
    expect(unavailableRes.role).toBe('none');
    expect(unavailableRes.storageAvailable).toBe(false);
    expect(unavailableRes.failedClosed).toBe(true);

    const throwingRepo: AdminRoleRegistryRepository = {
      backend: 'in_memory_test',
      async getRoleByUid() {
        throw new Error('Firestore connection timed out');
      },
      async listRoles() {
        throw new Error('Firestore connection timed out');
      },
      async upsertRole() {
        throw new Error('Write failed');
      },
      async appendAuditEvent() {
        throw new Error('Audit write failed');
      },
      async listAuditEvents() {
        throw new Error('Audit list failed');
      },
    };

    const errorRes = await resolveAuthoritativeAdminRole({
      uid: 'uid-any',
      emailVerified: true,
      customClaimHint: 'admin',
      options: { roleRegistryRepository: throwingRepo },
    });
    expect(errorRes.role).toBe('none');
    expect(errorRes.storageAvailable).toBe(false);
    expect(errorRes.failedClosed).toBe(true);

    const listUnavailable = await listDurableAdminRoles({
      roleRegistryRepository: null,
    });
    expect(listUnavailable.ok).toBe(false);

    // Durable write failure during mutation must return error and NOT mutate state
    const baseRepo = createInMemoryAdminRoleRepositoryForTesting([
      makeRecord({
        uid: 'uid-super-1',
        email: 'super1@eligibleiq.in',
        role: 'super_admin',
      }),
    ]);
    const writeFailRepo: AdminRoleRegistryRepository = {
      backend: 'in_memory_test',
      getRoleByUid: (uid) => baseRepo.getRoleByUid(uid),
      listRoles: () => baseRepo.listRoles(),
      async upsertRole() {
        throw new Error('Simulated persistent write failure');
      },
      appendAuditEvent: (ev) => baseRepo.appendAuditEvent(ev),
      listAuditEvents: (limit) => baseRepo.listAuditEvents(limit),
    };

    const failMutation = await mutateDurableAdminRole({
      actor: {
        uid: 'uid-super-1',
        email: 'super1@eligibleiq.in',
        emailVerified: true,
        adminRole: 'super_admin',
      },
      targetUid: 'uid-new-admin',
      targetEmail: 'newadmin@eligibleiq.in',
      newRole: 'admin',
      reason: 'Should fail on write error',
      options: { roleRegistryRepository: writeFailRepo },
    });
    expect(failMutation.ok).toBe(false);
    if (!failMutation.ok) {
      expect(failMutation.errorCode).toBe('ROLE_PERSISTENCE_FAILED');
    }
    expect(await baseRepo.getRoleByUid('uid-new-admin')).toBeNull();
  });

  it('enforces Super Admin API authorization, protects any last active Super Admin, and fails closed on /api/v1/admin/roles and /moderation', async () => {
    const repo = createInMemoryAdminRoleRepositoryForTesting([
      makeRecord({
        uid: 'uid-super-1',
        email: 'super1@eligibleiq.in',
        role: 'super_admin',
      }),
      makeRecord({
        uid: 'uid-viewer-1',
        email: 'viewer1@eligibleiq.in',
        role: 'viewer',
      }),
    ]);

    setAdminRoleRegistryOverrideForTesting(repo);
    setRequestAuthOverridesForTesting({
      nowSec: 1_760_000_100,
      firebaseAuth: {
        verifyIdToken: async (token) => {
          const payloadJson = Buffer.from(token.split('.')[1], 'base64url').toString('utf8');
          const parsed = JSON.parse(payloadJson) as { sub: string };
          return {
            uid: parsed.sub,
            email: `${parsed.sub}@eligibleiq.in`,
            email_verified: true,
            iat: 1_760_000_000,
            exp: 1_760_003_600,
            adminRole: 'super_admin', // ignored hint
          } as unknown as DecodedIdToken;
        },
      },
      supabaseAuth: null,
    });

    // Self role lookup for active viewer returns 'viewer' (ignores custom claim hint 'super_admin')
    const selfViewerRes = await rolesGet(
      new NextRequest('http://localhost:3000/api/v1/admin/roles?self=1', {
        headers: { Authorization: `Bearer ${makeJwt('uid-viewer-1')}` },
      })
    );
    expect(selfViewerRes.status).toBe(200);
    const selfViewerJson = await selfViewerRes.json();
    expect(selfViewerJson.data.role).toBe('viewer');

    // Viewer cannot mutate roles (403 FORBIDDEN)
    const viewerMutateRes = await rolesPost(
      new NextRequest('http://localhost:3000/api/v1/admin/roles', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${makeJwt('uid-viewer-1')}`,
        },
        body: JSON.stringify({
          targetUid: 'uid-target',
          targetEmail: 'target@eligibleiq.in',
          newRole: 'admin',
          reason: 'Unauthorized promotion',
        }),
      })
    );
    expect(viewerMutateRes.status).toBe(403);

    // Super Admin assigns Moderator role durably
    const assignRes = await rolesPost(
      new NextRequest('http://localhost:3000/api/v1/admin/roles', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${makeJwt('uid-super-1')}`,
        },
        body: JSON.stringify({
          targetUid: 'uid-mod-2',
          targetEmail: 'mod2@eligibleiq.in',
          targetDisplayName: 'Mod Two',
          newRole: 'moderator',
          reason: 'Assign moderator through durable registry',
        }),
      })
    );
    expect(assignRes.status).toBe(200);
    expect((await repo.getRoleByUid('uid-mod-2'))?.role).toBe('moderator');

    // Moderation GET reflects durable records & audit events
    const modGetRes = await moderationGet(
      new NextRequest('http://localhost:3000/api/v1/admin/moderation', {
        headers: { Authorization: `Bearer ${makeJwt('uid-super-1')}` },
      })
    );
    expect(modGetRes.status).toBe(200);
    const modGetJson = await modGetRes.json();
    expect(modGetJson.data.activeAdminRoleRecords.length).toBe(3);

    // Moderation POST revoke persists durably and immediately invalidates access
    const revokeRes = await moderationPost(
      new NextRequest('http://localhost:3000/api/v1/admin/moderation', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${makeJwt('uid-super-1')}`,
        },
        body: JSON.stringify({
          action: 'mutate_admin_role',
          targetUid: 'uid-mod-2',
          targetEmail: 'mod2@eligibleiq.in',
          newRole: 'none',
          reason: 'Revoke moderator access',
        }),
      })
    );
    expect(revokeRes.status).toBe(200);
    expect((await repo.getRoleByUid('uid-mod-2'))?.status).toBe('revoked');

    const revokedSelfCheck = await rolesGet(
      new NextRequest('http://localhost:3000/api/v1/admin/roles?self=1', {
        headers: { Authorization: `Bearer ${makeJwt('uid-mod-2')}` },
      })
    );
    const revokedSelfJson = await revokedSelfCheck.json();
    expect(revokedSelfJson.data.role).toBe('none');

    // Cannot self-demote or remove the last active Super Admin
    const selfDemoteRes = await rolesPost(
      new NextRequest('http://localhost:3000/api/v1/admin/roles', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${makeJwt('uid-super-1')}`,
        },
        body: JSON.stringify({
          targetUid: 'uid-super-1',
          targetEmail: 'uid-super-1@eligibleiq.in',
          newRole: 'viewer',
          reason: 'Attempt self demote',
        }),
      })
    );
    expect(selfDemoteRes.status).toBe(403);

    // When role storage is unavailable, API fails closed with 503
    setAdminRoleRegistryOverrideForTesting(null);
    const unavailableSelf = await rolesGet(
      new NextRequest('http://localhost:3000/api/v1/admin/roles?self=1', {
        headers: { Authorization: `Bearer ${makeJwt('uid-super-1')}` },
      })
    );
    expect(unavailableSelf.status).toBe(503);
  });

  it('provides an idempotent non-destructive legacy admin migration path that preserves active and revoked records', async () => {
    const repo = createInMemoryAdminRoleRepositoryForTesting([
      makeRecord({
        uid: 'uid-existing-active',
        email: 'existing@eligibleiq.in',
        role: 'admin',
        status: 'active',
      }),
      makeRecord({
        uid: 'uid-existing-revoked',
        email: 'revoked-legacy@eligibleiq.in',
        role: 'admin',
        status: 'revoked',
      }),
    ]);

    const dryRun = await migrateLegacyAdminsToCanonicalRegistry({
      mode: 'dry_run',
      candidates: [
        {
          uid: 'uid-primary-super',
          email: PRIMARY_SUPER_ADMIN_EMAIL,
          displayName: 'Primary Super Admin',
          role: 'super_admin',
          emailVerified: true,
        },
        {
          uid: 'uid-existing-active',
          email: 'existing@eligibleiq.in',
          role: 'super_admin',
          emailVerified: true,
        },
        {
          uid: 'uid-existing-revoked',
          email: 'revoked-legacy@eligibleiq.in',
          role: 'admin',
          emailVerified: true,
        },
      ],
      options: { roleRegistryRepository: repo },
    });

    expect(dryRun.ok).toBe(true);
    expect(dryRun.entries.map((e) => e.outcome)).toEqual([
      'would_migrate',
      'skipped_existing_active',
      'skipped_existing_revoked',
    ]);
    expect(await repo.getRoleByUid('uid-primary-super')).toBeNull();

    const applied = await migrateLegacyAdminsToCanonicalRegistry({
      mode: 'apply',
      candidates: [
        {
          uid: 'uid-primary-super',
          email: PRIMARY_SUPER_ADMIN_EMAIL,
          displayName: 'Primary Super Admin',
          role: 'super_admin',
          emailVerified: true,
        },
        {
          uid: 'uid-existing-active',
          email: 'existing@eligibleiq.in',
          role: 'super_admin',
          emailVerified: true,
        },
        {
          uid: 'uid-existing-revoked',
          email: 'revoked-legacy@eligibleiq.in',
          role: 'admin',
          emailVerified: true,
        },
      ],
      options: { roleRegistryRepository: repo },
    });

    expect(applied.ok).toBe(true);
    expect(applied.entries.map((e) => e.outcome)).toEqual([
      'migrated',
      'skipped_existing_active',
      'skipped_existing_revoked',
    ]);
    expect((await repo.getRoleByUid('uid-primary-super'))?.role).toBe(
      'super_admin'
    );
    expect((await repo.getRoleByUid('uid-existing-active'))?.role).toBe(
      'admin'
    );
    expect((await repo.getRoleByUid('uid-existing-revoked'))?.status).toBe(
      'revoked'
    );
  });

  it('rejects test overrides outside NODE_ENV=test and maps relational viewer/support_readonly cleanly', async () => {
    const originalEnv = process.env.NODE_ENV;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
      expect(() =>
        setAdminRoleRegistryOverrideForTesting(
          createInMemoryAdminRoleRepositoryForTesting([])
        )
      ).toThrow();
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = originalEnv;
    }

    const {
      normalizeAdminRoleValue,
      createSupabasePlatformAdminsRepository,
    } = await import('@/lib/backend/auth/admin-role-registry');

    expect(normalizeAdminRoleValue('support_readonly')).toBe('viewer');
    expect(normalizeAdminRoleValue('verification_reviewer')).toBe('moderator');

    let upsertedRole = '';
    const fakeSupabase = {
      from: (table: string) => {
        if (table === 'platform_admins') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: 'uid-supa-viewer',
                    firebase_uid: 'uid-supa-viewer',
                    email: 'viewer@eligibleiq.in',
                    admin_role: 'support_readonly',
                    status: 'active',
                    granted_at: '2026-10-01T00:00:00.000Z',
                    updated_at: '2026-10-01T00:00:00.000Z',
                  },
                  error: null,
                }),
              }),
            }),
            upsert: async (row: { admin_role: string }) => {
              upsertedRole = row.admin_role;
              return { error: null };
            },
          };
        }
        return {};
      },
    } as unknown as Parameters<typeof createSupabasePlatformAdminsRepository>[0];

    const supaRepo = createSupabasePlatformAdminsRepository(fakeSupabase);
    const loaded = await supaRepo.getRoleByUid('uid-supa-viewer');
    expect(loaded?.role).toBe('viewer');
    expect(loaded?.permissions).toContain('view_admin_dashboard');

    await supaRepo.upsertRole(
      makeRecord({
        uid: 'uid-supa-viewer',
        email: 'viewer@eligibleiq.in',
        role: 'viewer',
      })
    );
    expect(upsertedRole).toBe('support_readonly');
  });
});
