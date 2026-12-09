import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { NextRequest } from 'next/server';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { registerOrganizationAccount, type RegisterOrganizationInput } from '@/lib/organizations/organization-engine';
import { generateRequestId, jsonError, jsonSuccess, parseBoundedJsonBody, paginateArray, parsePaginationParams } from '@/lib/backend/core/api-utils';

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('orgs');
  const pagination = parsePaginationParams(req.nextUrl.searchParams, { defaultPageSize: 20, maxPageSize: 50 });
  try {
    const db = getFirebaseAdminFirestore();
    if (!db) return jsonError('EXTERNAL_PROVIDER_UNCONFIGURED', 'Public organization directory unavailable.', { requestId });
    const snap = await db.collection('organizationPublicProfiles').where('status', '==', 'Verified').limit(501).get();
    if (snap.size > 500) return jsonError('UPSTREAM_UNAVAILABLE', 'Directory requires cursor pagination.', { requestId });
    const publicFields = ['slug','displayName','organizationType','officialWebsite','logoUrl','description','country','stateRegion','city','publicContactInfo','industryDomain','organizationSize','foundedYear','verificationStatus','status','updatedAt'];
    const list = snap.docs.filter(d => d.data().verificationStatus === 'Verified').map(d => {
      const raw = d.data(); const clean: Record<string, unknown> = { id: d.id };
      for (const key of publicFields) if (typeof raw[key] === 'string' || typeof raw[key] === 'number') clean[key] = raw[key];
      return clean;
    });
    const page = paginateArray(list, pagination.page, pagination.pageSize);
    return jsonSuccess({ organizations: page.items }, { requestId, pagination: page.pagination });
  } catch { return jsonError('UPSTREAM_UNAVAILABLE', 'Public organization directory unavailable.', { requestId }); }
}
export async function POST(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('org_reg');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));
  const user = authResult.identity;
  if (!authResult.authenticated || !user) return jsonError(authResult.errorCode || 'UNAUTHENTICATED', 'Authentication required.', { requestId });
  if (!user.emailVerified || !user.email) return jsonError('FORBIDDEN', 'Verified email required.', { requestId });
  const parsed = await parseBoundedJsonBody<Record<string, unknown>>(req, 32 * 1024);
  if (!parsed.ok) return jsonError(parsed.code, parsed.message, { requestId });
  const fields = ['displayName','legalName','organizationType','officialWebsite','country','stateRegion','city','description','industryDomain','organizationSize','officialContactEmail','publicContactInfo','representativeName','representativeDesignation','representativeWorkEmail','representativePhone','registrationIdentifier','authorityProofSummary','supportingReferences','verificationNotesFromOrg'] as const;
  const input: Record<string, unknown> = {};
  for (const field of fields) {
    const value = parsed.data[field];
    if (value !== undefined && (typeof value !== 'string' || value.length > 2000)) return jsonError('VALIDATION_ERROR', 'Invalid organization field: ' + field, { requestId });
    input[field] = typeof value === 'string' ? value.trim() : '';
  }
  if (typeof parsed.data.foundedYear === 'number' && Number.isInteger(parsed.data.foundedYear) && parsed.data.foundedYear >= 1800 && parsed.data.foundedYear <= new Date().getFullYear()) input.foundedYear = parsed.data.foundedYear;
  input.submitForVerificationImmediately = parsed.data.submitForVerificationImmediately !== false;
  const result = registerOrganizationAccount({ input: input as unknown as RegisterOrganizationInput, creatorUser: { uid: user.uid, email: user.email, displayName: user.displayName }, existingOrganizations: [], nowIso: new Date().toISOString() });
  if (!result.success || !result.organization || !result.ownerMembership) return jsonError('VALIDATION_ERROR', 'Invalid organization registration.', { requestId, details: result.errors });
  const organization = result.organization;
  const membership = result.ownerMembership;
  try {
    const db = getFirebaseAdminFirestore();
    if (!db) return jsonError('EXTERNAL_PROVIDER_UNCONFIGURED', 'Organization storage unavailable.', { requestId });
    const orgRef = db.collection('organizations').doc(organization.id);
    const memberRef = db.collection('organizationMemberships').doc(membership.id);
    const auditRef = db.collection('organizationAuditEvents').doc();
    const created = await db.runTransaction(async tx => {
      const [orgSnap, memberSnap] = await Promise.all([tx.get(orgRef), tx.get(memberRef)]);
      if (orgSnap.exists || memberSnap.exists) return false;
      tx.create(orgRef, JSON.parse(JSON.stringify(organization)));
      tx.create(memberRef, membership);
      tx.create(auditRef, { organizationId: organization.id, actorUid: user.uid, action: 'ORGANIZATION_REGISTERED', timestamp: organization.createdAt });
      return true;
    });
    if (!created) return jsonError('CONFLICT', 'Organization already exists. Contact its owner or request a review.', { requestId });
    return jsonSuccess({ organization, ownerMembership: membership, organizationId: organization.id }, { status: 201, requestId });
  } catch { return jsonError('UPSTREAM_UNAVAILABLE', 'Organization registration could not be persisted.', { requestId }); }
}
