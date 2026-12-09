import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { isTenantId, isOrganizationRole, normalizeOrganizationMembership } from '@/lib/backend/auth/organization-access';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { generateRequestId, jsonError, jsonSuccess, parseBoundedJsonBody } from '@/lib/backend/core/api-utils';
import { createOrganizationInvitation, acceptOrganizationInvitation, updateOrRevokeOrganizationMember, hasOrganizationPermission, type OrganizationAccount, type OrganizationInvitationRecord } from '@/lib/organizations/organization-engine';

const privileged = (role: unknown) => role === 'organization_owner' || role === 'organization_admin';

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('org_team');
  const { id: organizationId } = await context.params;
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));
  const user = authResult.identity;
  if (!authResult.authenticated || !user) return jsonError(authResult.errorCode || 'UNAUTHENTICATED', 'Authentication required.', { requestId });
  if (!user.emailVerified || !user.email || !isTenantId(user.uid) || !isTenantId(organizationId)) return jsonError('FORBIDDEN', 'Verified identity and valid tenant required.', { requestId });
  const actor = { uid: user.uid, email: user.email, displayName: user.displayName };
  const parsed = await parseBoundedJsonBody<Record<string, unknown>>(req, 16 * 1024);
  if (!parsed.ok) return jsonError(parsed.code, parsed.message, { requestId });
  const input = parsed.data;
  const action = input.action;
  if (!['invite', 'accept', 'update', 'revoke_invitation'].includes(String(action))) return jsonError('VALIDATION_ERROR', 'Unsupported membership action.', { requestId });
  const now = new Date();
  const nowIso = now.toISOString();
  const fail = (message: string) => ({ ok: false as const, message });
  try {
    const db = getFirebaseAdminFirestore();
    if (!db) return jsonError('EXTERNAL_PROVIDER_UNCONFIGURED', 'Organization role storage unavailable.', { requestId });
    const result = await db.runTransaction(async tx => {
      const orgRef = db.collection('organizations').doc(organizationId);
      const members = db.collection('organizationMemberships');
      const invites = db.collection('organizationInvitations');
      const orgDoc = await tx.get(orgRef);
      if (!orgDoc.exists || (orgDoc.data()?.id !== undefined && orgDoc.data()?.id !== organizationId)) return fail('Organization unavailable.');
      const organization = { ...orgDoc.data(), id: organizationId } as OrganizationAccount;
      if (['Suspended','Archived','Rejected'].includes(organization.organizationStatus)) return fail('Organization cannot manage memberships.');
      const memberDocs = await tx.get(members.where('organizationId', '==', organizationId).limit(501));
      if (memberDocs.size > 500) return fail('Membership set exceeds supported transaction size.');
      const memberships = memberDocs.docs.flatMap(d => {
        const row = normalizeOrganizationMembership(d.id, d.data());
        return row && row.organizationId === organizationId ? [row] : [];
      });
      const current = memberships.find(m => m.uid === actor.uid && m.status === 'active');
      const audit = (event: string, target: string) => tx.create(db.collection('organizationAuditEvents').doc(randomUUID()), { organizationId, actorUid: actor.uid, action: event, targetId: target, timestamp: nowIso });
      if (action === 'accept') {
        if (!isTenantId(input.invitationId)) return fail('Invalid invitation.');
        const inviteRef = invites.doc(input.invitationId);
        const inviteDoc = await tx.get(inviteRef);
        if (!inviteDoc.exists) return fail('Invitation unavailable.');
        const invitation = { ...inviteDoc.data(), id: inviteDoc.id } as OrganizationInvitationRecord;
        if (invitation.organizationId !== organizationId || !isOrganizationRole(invitation.assignedRole) ||
            typeof invitation.invitedEmail !== 'string' || invitation.invitedEmail.trim().toLowerCase() !== actor.email.trim().toLowerCase() ||
            invitation.status !== 'pending' || !Number.isFinite(Date.parse(invitation.expiresAt)) || Date.parse(invitation.expiresAt) <= now.getTime()) return fail('Invitation invalid or expired.');
        const inviter = memberships.find(m => m.uid === invitation.invitedByUid && m.status === 'active');
        if (!inviter || !hasOrganizationPermission(inviter.role, 'invite_team_members') || (privileged(invitation.assignedRole) && inviter.role !== 'organization_owner')) return fail('Inviter no longer authorized.');
        const memberRef = members.doc(organizationId + '_' + actor.uid);
        const memberDoc = await tx.get(memberRef);
        if (memberDoc.exists) return fail('Existing membership must be managed by an authorized owner; invitation cannot overwrite it.');
        const accepted = acceptOrganizationInvitation({ invitation, authenticatedUser: actor, nowIso });
        if (!accepted.success || !accepted.newMembership || !accepted.updatedInvitation) return fail('Invitation could not be accepted.');
        tx.create(memberRef, accepted.newMembership);
        tx.set(inviteRef, accepted.updatedInvitation);
        audit('INVITATION_ACCEPTED', inviteRef.id);
        return { ok: true as const, membership: accepted.newMembership, invitation: accepted.updatedInvitation };
      }
      if (!current) return fail('Active organization membership required.');
      if (action === 'invite') {
        if (typeof input.invitedEmail !== 'string' || input.invitedEmail.length > 254 || !isOrganizationRole(input.assignedRole)) return fail('Invalid invitation data.');
        if (!hasOrganizationPermission(current.role, 'invite_team_members') || (privileged(input.assignedRole) && current.role !== 'organization_owner')) return fail('Invitation permission denied.');
        const pendingDocs = await tx.get(invites.where('organizationId', '==', organizationId).limit(501));
        if (pendingDocs.size > 500) return fail('Invitation set exceeds supported transaction size.');
        const existingInvitations = pendingDocs.docs.map(d => ({ ...d.data(), id: d.id }) as OrganizationInvitationRecord).filter(i => i.organizationId === organizationId && typeof i.invitedEmail === 'string' && Date.parse(i.expiresAt) > now.getTime());
        const created = createOrganizationInvitation({ organization, actorUser: actor, memberships, existingInvitations, invitedEmail: input.invitedEmail, assignedRole: input.assignedRole, nowIso, expiresAtIso: new Date(now.getTime() + 7 * 86400000).toISOString() });
        if (!created.success || !created.invitation) return fail(created.error || 'Invitation rejected.');
        const invitation = { ...created.invitation, id: randomUUID() };
        tx.create(invites.doc(invitation.id), invitation);
        audit('INVITATION_CREATED', invitation.id);
        return { ok: true as const, invitation };
      }
      if (action === 'revoke_invitation') {
        if (!hasOrganizationPermission(current.role, 'invite_team_members') || !isTenantId(input.invitationId)) return fail('Invitation permission denied.');
        const inviteRef = invites.doc(input.invitationId);
        const snap = await tx.get(inviteRef);
        const invitation = { ...snap.data(), id: snap.id } as OrganizationInvitationRecord;
        if (!snap.exists || invitation.organizationId !== organizationId || invitation.status !== 'pending' || (privileged(invitation.assignedRole) && current.role !== 'organization_owner')) return fail('Invitation unavailable.');
        const revoked = { ...invitation, status: 'revoked' as const };
        tx.set(inviteRef, revoked);
        audit('INVITATION_REVOKED', invitation.id);
        return { ok: true as const, invitation: revoked };
      }
      if (typeof input.memberId !== 'string' || (input.newRole !== 'revoke' && !isOrganizationRole(input.newRole))) return fail('Invalid member role update.');
      const target = memberships.find(m => m.id === input.memberId);
      if (!target || target.uid === actor.uid || !hasOrganizationPermission(current.role, 'manage_member_roles') || (current.role !== 'organization_owner' && (privileged(target.role) || privileged(input.newRole)))) return fail('Membership role change denied.');
      const updated = updateOrRevokeOrganizationMember({ organizationId, actorUser: actor, targetMemberId: target.id, newRoleOrRevoke: input.newRole, memberships, nowIso });
      if (!updated.success || !updated.updatedMembership) return fail(updated.error || 'Membership role change rejected.');
      tx.set(members.doc(target.id), updated.updatedMembership);
      audit('MEMBERSHIP_UPDATED', target.id);
      return { ok: true as const, membership: updated.updatedMembership };
    });
    if (!result.ok) return jsonError('FORBIDDEN', result.message, { requestId });
    return jsonSuccess(result, { requestId });
  } catch {
    return jsonError('UPSTREAM_UNAVAILABLE', 'Membership transaction did not complete.', { requestId });
  }
}
