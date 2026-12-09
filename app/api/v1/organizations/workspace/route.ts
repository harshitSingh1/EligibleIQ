import { NextRequest } from 'next/server';
import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { normalizeOrganizationMembership, isTenantId } from '@/lib/backend/auth/organization-access';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { generateRequestId, jsonError, jsonSuccess } from '@/lib/backend/core/api-utils';
import type { OrganizationMemberRecord } from '@/lib/organizations/organization-engine';

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('org_workspace');
  const verified = await verifyRequestAuthToken(req.headers.get('authorization'));
  const user = verified.identity;
  if (!verified.authenticated || !user) return jsonError(verified.errorCode || 'UNAUTHENTICATED', 'Authentication required.', { requestId });
  if (!user.emailVerified || !user.email || !isTenantId(user.uid)) return jsonError('FORBIDDEN', 'Verified identity required.', { requestId });
  try {
    const db = getFirebaseAdminFirestore();
    if (!db) return jsonError('EXTERNAL_PROVIDER_UNCONFIGURED', 'Organization storage unavailable.', { requestId });
    const collection = db.collection('organizationMemberships');
    const [canonical, legacy] = await Promise.all([collection.where('uid','==',user.uid).limit(101).get(), collection.where('userId','==',user.uid).limit(101).get()]);
    if (canonical.size > 100 || legacy.size > 100) return jsonError('UPSTREAM_UNAVAILABLE','Membership pagination required.',{requestId});
    const own = new Map<string, OrganizationMemberRecord>();
    for (const doc of [...canonical.docs, ...legacy.docs]) {
      const membership = normalizeOrganizationMembership(doc.id, doc.data());
      if (membership?.uid === user.uid && membership.status === 'active') own.set(membership.id,membership);
    }
    const organizations: Record<string, unknown>[] = [], memberships = new Map(own), invitations = new Map<string, Record<string, unknown>>();
    const submissions: Record<string, unknown>[] = [], campaigns: Record<string, unknown>[] = [];
    const pending = await db.collection('organizationInvitations').where('invitedEmail','==',user.email.toLowerCase()).limit(101).get();
    if (pending.size > 100) return jsonError('UPSTREAM_UNAVAILABLE','Invitation pagination required.',{requestId});
    for (const doc of pending.docs) { const data = doc.data(); if (data.status === 'pending' && data.invitedEmail === user.email.toLowerCase() && Date.parse(String(data.expiresAt)) > Date.now()) invitations.set(doc.id,{...data,id:doc.id}); }
    for (const membership of own.values()) {
      const tenant = membership.organizationId;
      const org = await db.collection('organizations').doc(tenant).get();
      if (!org.exists || (org.data()?.id !== undefined && org.data()?.id !== tenant)) continue;
      const { internalReviewerNotes: _notes, ...visible } = org.data() ?? {};
      void _notes;
      organizations.push({...visible,id:tenant});
      const records = await collection.where('organizationId','==',tenant).limit(201).get();
      if (records.size > 200) return jsonError('UPSTREAM_UNAVAILABLE','Team pagination required.',{requestId});
      for (const doc of records.docs) { const row = normalizeOrganizationMembership(doc.id, doc.data()); if (row?.organizationId === tenant) memberships.set(row.id,row); }
      if (membership.role === 'organization_owner' || membership.role === 'organization_admin') {
        const inviteDocs = await db.collection('organizationInvitations').where('organizationId','==',tenant).limit(201).get();
        if (inviteDocs.size > 200) return jsonError('UPSTREAM_UNAVAILABLE','Invitation pagination required.',{requestId});
        for (const doc of inviteDocs.docs) if (doc.data().organizationId === tenant) invitations.set(doc.id,{...doc.data(),id:doc.id});
      }
      for (const [name, target] of [['organizationOpportunitySubmissions',submissions],['campaigns',campaigns]] as const) {
        const records = await db.collection(name).where('organizationId','==',tenant).limit(201).get();
        if (records.size > 200) return jsonError('UPSTREAM_UNAVAILABLE','Organization data pagination required.',{requestId});
        for (const doc of records.docs) {
          const { internalReviewerNotes: _privateNotes, ...record } = doc.data();
          void _privateNotes;
          if (record.organizationId === tenant) target.push({...record,id:doc.id});
        }
      }
    }
    return jsonSuccess({ organizations, memberships: [...memberships.values()], invitations: [...invitations.values()], submissions, campaigns }, { requestId });
  } catch { return jsonError('UPSTREAM_UNAVAILABLE', 'Organization workspace unavailable.', { requestId }); }
}
