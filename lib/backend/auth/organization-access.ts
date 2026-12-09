import type { Firestore } from 'firebase-admin/firestore';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { verifyOrganizationResourceAccess, type TokenVerificationResult, type OrganizationResourceType, type ResourceActionType } from '@/lib/backend/auth/auth-service';
import { ORGANIZATION_ROLE_LABELS, type OrganizationMemberRecord, type OrganizationMemberRole } from '@/lib/organizations/organization-engine';

export const isTenantId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
export const isOrganizationRole = (value: unknown): value is OrganizationMemberRole =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(ORGANIZATION_ROLE_LABELS, value);

/** Read the canonical UID and tenant from the stored document, never from email or a request body. */
export function normalizeOrganizationMembership(id: string, raw: Record<string, unknown>): OrganizationMemberRecord | null {
  const uid = raw.uid ?? raw.userId;
  const organizationId = raw.organizationId;
  if (!isTenantId(uid) || !isTenantId(organizationId) || id !== organizationId + '_' + uid ||
      (raw.uid !== undefined && raw.uid !== uid) || (raw.userId !== undefined && raw.userId !== uid) ||
      (raw.id !== undefined && raw.id !== id) || !isOrganizationRole(raw.role)) return null;
  const status = raw.status === 'active' || raw.status === 'Active' ? 'active' : 'revoked';
  const str = (value: unknown) => typeof value === 'string' ? value : '';
  return { id, uid, organizationId, role: raw.role, status, email: str(raw.email), displayName: str(raw.displayName),
    joinedAt: str(raw.joinedAt), updatedAt: str(raw.updatedAt), invitedByUid: str(raw.invitedByUid),
    ...(typeof raw.designation === 'string' ? { designation: raw.designation } : {}) };
}

export async function authorizeDurableOrganizationAccess(params: {
  authResult: TokenVerificationResult;
  targetOrganizationId: string;
  resource: OrganizationResourceType;
  action: ResourceActionType;
  allowMaukaLoopAdminRead?: boolean;
  firestore?: Pick<Firestore, 'collection'> | null;
}): Promise<ReturnType<typeof verifyOrganizationResourceAccess>> {
  const { authResult, targetOrganizationId } = params;
  if (!authResult.authenticated || !authResult.identity) return verifyOrganizationResourceAccess({ ...params, memberships: [] });
  if (!authResult.identity.emailVerified || !isTenantId(targetOrganizationId) || !isTenantId(authResult.identity.uid)) {
    return { allowed: false, errorCode: 'FORBIDDEN', message: 'Verified identity and valid tenant are required.' };
  }
  try {
    const db = params.firestore !== undefined ? params.firestore : getFirebaseAdminFirestore();
    if (!db) return { allowed: false, errorCode: 'EXTERNAL_PROVIDER_UNCONFIGURED', message: 'Organization membership storage unavailable.' };
    const uid = authResult.identity.uid;
    const memberId = targetOrganizationId + '_' + uid;
    const snap = await db.collection('organizationMemberships').doc(memberId).get();
    const membership = snap.exists ? normalizeOrganizationMembership(snap.id, snap.data() ?? {}) : null;
    const access = verifyOrganizationResourceAccess({ ...params, memberships: membership ? [membership] : [] });
    if (!access.allowed) return access;
    const org = await db.collection('organizations').doc(targetOrganizationId).get();
    if (!org.exists || (org.data()?.id !== undefined && org.data()?.id !== targetOrganizationId)) {
      return { allowed: false, errorCode: 'FORBIDDEN', message: 'Organization unavailable.' };
    }
    if (params.action !== 'view' && ['Suspended', 'Archived', 'Rejected'].includes(String(org.data()?.organizationStatus ?? org.data()?.status))) {
      return { allowed: false, errorCode: 'FORBIDDEN', message: 'Organization is not permitted to make changes.' };
    }
    return access;
  } catch {
    return { allowed: false, errorCode: 'UPSTREAM_UNAVAILABLE', message: 'Organization membership lookup failed. Access denied.' };
  }
}
