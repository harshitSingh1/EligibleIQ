import { describe, expect, it } from 'bun:test';
import { authorizeDurableOrganizationAccess, normalizeOrganizationMembership } from '@/lib/backend/auth/organization-access';
import type { TokenVerificationResult } from '@/lib/backend/auth/auth-service';

const identity = { uid: 'user-a', email: 'owner@example.org', emailVerified: true, displayName: null, issuedAtSec: 1, expiresAtSec: 200, adminRole: 'none' as const, adminRecordId: null };
const authResult = { authenticated: true, identity } as TokenVerificationResult;
const raw = { organizationId: 'org-a', uid: 'user-a', email: identity.email, role: 'organization_owner', status: 'active' };
const storage = (record: Record<string, unknown> | null) => ({
  collection: (name: string) => ({ doc: (id: string) => ({ get: async () => name === 'organizations'
    ? { exists: true, id, data: () => ({ id, organizationStatus: 'Draft' }) }
    : { id, exists: !!record, data: () => record } }) })
}) as unknown as NonNullable<Parameters<typeof authorizeDurableOrganizationAccess>[0]['firestore']>;
describe('durable tenant access', () => {
  it('rejects mismatched document ID, tenant, UID alias and unknown roles', () => {
    expect(normalizeOrganizationMembership('org-b_user-a', raw)).toBeNull();
    expect(normalizeOrganizationMembership('org-a_user-a', { ...raw, userId: 'other' })).toBeNull();
    expect(normalizeOrganizationMembership('org-a_user-a', { ...raw, role: 'super_admin' })).toBeNull();
    expect(normalizeOrganizationMembership('org-a_user-a', { ...raw, status: 'Revoked' })?.status).toBe('revoked');
  });
  it('permits the correct owner and rejects a cross-tenant or revoked record', async () => {
    const p = { authResult, targetOrganizationId: 'org-a', resource: 'campaigns' as const, action: 'create' as const };
    expect((await authorizeDurableOrganizationAccess({ ...p, firestore: storage(raw) })).allowed).toBe(true);
    expect((await authorizeDurableOrganizationAccess({ ...p, targetOrganizationId: 'org-b', firestore: storage(raw) })).allowed).toBe(false);
    expect((await authorizeDurableOrganizationAccess({ ...p, firestore: storage({ ...raw, status: 'revoked' }) })).allowed).toBe(false);
    expect((await authorizeDurableOrganizationAccess({ ...p, firestore: storage({ ...raw, role: 'viewer' }) })).allowed).toBe(false);
    expect((await authorizeDurableOrganizationAccess({ ...p, firestore: null })).allowed).toBe(false);
    expect((await authorizeDurableOrganizationAccess({ ...p, authResult: { ...authResult, identity: { ...identity, emailVerified: false } }, firestore: storage(raw) })).allowed).toBe(false);
  });
});
