import { NextRequest } from 'next/server';
import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { authorizeDurableOrganizationAccess } from '@/lib/backend/auth/organization-access';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { generateRequestId, jsonError, jsonSuccess } from '@/lib/backend/core/api-utils';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('org_campaigns');
  const { id: organizationId } = await context.params;
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));
  const access = await authorizeDurableOrganizationAccess({ authResult, targetOrganizationId: organizationId, resource: 'campaigns', action: 'view', allowMaukaLoopAdminRead: true });
  if (!access.allowed) return jsonError(access.errorCode, access.message, { requestId });
  try {
    const db = getFirebaseAdminFirestore();
    if (!db) return jsonError('EXTERNAL_PROVIDER_UNCONFIGURED', 'Organization storage unavailable.', { requestId });
    const snapshot = await db.collection('campaigns').where('organizationId', '==', organizationId).limit(201).get();
    if (snapshot.size > 200) return jsonError('UPSTREAM_UNAVAILABLE', 'Organization data requires pagination.', { requestId });
    const records = snapshot.docs.filter(doc => doc.data().organizationId === organizationId).map(doc => {
      const data = doc.data();
      const { internalReviewerNotes: _privateNotes, ...visible } = data;
      void _privateNotes;
      return { ...visible, id: doc.id };
    });
    return jsonSuccess({ organizationId, campaigns: records }, { requestId, cacheStatus: 'BYPASS' });
  } catch {
    return jsonError('UPSTREAM_UNAVAILABLE', 'Organization records unavailable.', { requestId });
  }
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('org_campaigns_write');
  const { id: organizationId } = await context.params;
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));
  const access = await authorizeDurableOrganizationAccess({ authResult, targetOrganizationId: organizationId, resource: 'campaigns', action: 'create' });
  if (!access.allowed) return jsonError(access.errorCode, access.message, { requestId });
  // Never acknowledge a fictional record while the full domain repository is pending.
  return jsonError('EXTERNAL_PROVIDER_UNCONFIGURED', 'Durable campaigns submission is not yet available.', { requestId });
}
