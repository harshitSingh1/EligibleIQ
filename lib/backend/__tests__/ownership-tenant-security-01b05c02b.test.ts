import { afterEach, describe, expect, it } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NextRequest } from 'next/server';
import type { DecodedIdToken } from 'firebase-admin/auth';
import {
  acceptOrganizationInvitation,
  createOrganizationInvitation,
  type OrganizationAccount,
  type OrganizationInvitationRecord,
  type OrganizationMemberRecord,
} from '@/lib/organizations/organization-engine';
import {
  setRequestAuthOverridesForTesting,
  verifyRequestAuthToken,
} from '@/lib/backend/auth/request-auth';
import { verifyStudentRequest } from '@/lib/backend/auth/student-request-auth';
import {
  createInMemoryAdminRoleRepositoryForTesting,
  setAdminRoleRegistryOverrideForTesting,
} from '@/lib/backend/auth/admin-role-registry';
import {
  resetServerAuthMemoryState,
  resolveOrLinkUserIdentity,
  setAuthPersistenceOverrideForTesting,
} from '@/lib/auth/supabase-auth-server';
import { createDeterministicAuthPersistenceRepository } from '@/lib/auth/__tests__/test-auth-persistence';
import { GET as usersMeGet } from '@/app/api/v1/users/me/route';

const ROOT = process.cwd();
const MIGRATION_0023_PATH = join(
  ROOT,
  'supabase',
  'migrations',
  '0023_identity_and_admin_security.sql'
);
const MIGRATION_0024_PATH = join(
  ROOT,
  'supabase',
  'migrations',
  '0024_ownership_and_tenant_security.sql'
);

function encodeSegment(obj: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(obj), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function makeJwt(sub: string, extraPayload: Record<string, unknown> = {}): string {
  return `${encodeSegment({ alg: 'RS256', typ: 'JWT' })}.${encodeSegment({
    iss: 'https://securetoken.google.com/maukaloop',
    sub,
    iat: 1_760_000_000,
    exp: 1_760_003_600,
    ...extraPayload,
  })}.validSig01b05c02b`;
}

describe('Prompt 01B.05C.02B — Static SQL Migration Verification (Not Live PostgreSQL Execution)', () => {
  it('adds forward-only transactional migration 0024 while keeping historical migrations 0001-0023 intact', () => {
    expect(existsSync(MIGRATION_0023_PATH)).toBe(true);
    expect(existsSync(MIGRATION_0024_PATH)).toBe(true);

    const sql = readFileSync(MIGRATION_0024_PATH, 'utf8');
    const sqlExecutableOnly = sql
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n');

    expect(sql.trimStart()).toContain('BEGIN;');
    expect(sql.trimEnd()).toMatch(/COMMIT;\s*$/);
    // Must never drop or truncate tables or execute destructive DELETE FROM statements
    expect(sqlExecutableOnly).not.toMatch(/DROP\s+TABLE/i);
    expect(sqlExecutableOnly).not.toMatch(/TRUNCATE\s+/i);
    expect(sqlExecutableOnly).not.toMatch(/^\s*DELETE\s+FROM\s+/im);
  });

  it('removes every superseded unsafe FOR ALL policy identified in SB-CRIT-04, SB-CRIT-03, SB-HIGH-01, and SB-MED-05', () => {
    const sql = readFileSync(MIGRATION_0024_PATH, 'utf8');
    const sqlExecutableOnly = sql
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n');

    const supersededForAllPolicies = [
      // Student & preferences FOR ALL policies (0009, 0015, 0016, 0018)
      'user_preferences_self_policy',
      'user_notification_preferences_self_policy',
      'applications_student_policy',
      'application_status_history_student_policy',
      'application_notes_student_policy',
      'application_reminders_student_policy',
      'saved_opportunities_student_policy',
      'collection_items_policy',
      'student_eligibility_evaluations_owner_all',
      'student_notifications_owner_all',
      'student_channel_consents_student_policy',
      'student_push_subscriptions_student_policy',
      // Organization, invitations & campaigns FOR ALL policies (0009)
      'org_memberships_write_policy',
      'org_invitations_policy',
      'campaigns_write_policy',
      'campaign_opportunities_policy',
      'opportunity_categories_admin_write_policy',
      'opportunity_sources_policy',
      'opportunity_eligibility_write_policy',
      'opportunity_tags_write_policy',
      'opportunity_cycles_write_policy',
      'opportunity_freshness_write_policy',
      // Ingestion, extraction, quality & moderation FOR ALL policies (0009, 0012, 0013, 0014)
      'moderation_queue_write_policy',
      'source_connector_configs_admin_policy',
      'source_sync_jobs_admin_policy',
      'source_sync_checkpoints_admin_policy',
      'source_raw_records_admin_policy',
      'ingestion_review_items_admin_policy',
      'opportunity_provenance_write_admin',
      'source_extraction_cache_admin_policy',
      'opportunity_cross_source_links_write_admin',
      'opportunity_link_verifications_admin_all',
      'opportunity_quality_assessments_admin_all',
    ];

    for (const policyName of supersededForAllPolicies) {
      expect(sqlExecutableOnly).toContain(`DROP POLICY IF EXISTS ${policyName} ON`);
    }

    // No new FOR ALL TO authenticated policy may be created in 0024 (FOR ALL is allowed ONLY TO service_role)
    expect(sqlExecutableOnly).not.toMatch(/FOR\s+ALL\s+TO\s+authenticated/i);
    expect(sqlExecutableOnly).not.toMatch(/FOR\s+ALL\s+TO\s+anon/i);
  });

  it('SB-CRIT-04 & SB-MED-05: protects student-owned records, collection parent-child ownership, active account status, and ownership immutability', () => {
    const sql = readFileSync(MIGRATION_0024_PATH, 'utf8');

    // 1. collection_items: public visibility is restricted strictly to FOR SELECT;
    //    INSERT/UPDATE/DELETE require active student owning parent collections.id
    const collectionSelectMatch = sql.match(
      /CREATE POLICY collection_items_select_policy ON public\.collection_items[\s\S]*?FOR SELECT TO authenticated[\s\S]*?USING \(([\s\S]*?)\);/
    );
    expect(collectionSelectMatch).not.toBeNull();
    expect(collectionSelectMatch![1]).toContain("c.visibility = 'public'");

    for (const writePolicy of [
      'collection_items_insert_policy',
      'collection_items_update_policy',
      'collection_items_delete_policy',
    ]) {
      const match = sql.match(
        new RegExp(`CREATE POLICY ${writePolicy} ON public\\.collection_items([\\s\\S]*?);`)
      );
      expect(match).not.toBeNull();
      expect(match![1]).toContain('public.is_active_student_account()');
      expect(match![1]).toContain('c.student_uid = public.app_current_firebase_uid()');
      expect(match![1]).not.toContain('visibility');
      expect(match![1]).not.toContain('support_readonly');
    }

    // 2. Child application tables validate parent applications.student_uid = app_current_firebase_uid()
    for (const childTable of [
      'application_status_history',
      'application_notes',
      'application_reminders',
    ]) {
      expect(sql).toContain(`WHERE a.id = ${childTable}.application_id`);
      expect(sql).toContain('AND a.student_uid = public.app_current_firebase_uid()');
    }

    // 3. Student DELETE policies never grant DELETE to support_readonly or other platform admins
    for (const studentDeletePolicy of [
      'user_preferences_delete_policy',
      'user_notification_preferences_delete_policy',
      'applications_delete_policy',
      'application_status_history_delete_policy',
      'application_notes_delete_policy',
      'application_reminders_delete_policy',
      'saved_opportunities_delete_policy',
      'collection_items_delete_policy',
      'student_eligibility_evaluations_delete_policy',
      'student_notifications_delete_policy',
      'student_channel_consents_delete_policy',
      'student_push_subscriptions_delete_policy',
    ]) {
      const match = sql.match(
        new RegExp(`CREATE POLICY ${studentDeletePolicy}[\\s\\S]*?USING \\(([\\s\\S]*?)\\);`)
      );
      expect(match).not.toBeNull();
      expect(match![1]).toContain('public.is_active_student_account()');
      expect(match![1]).not.toContain('is_active_platform_admin');
      expect(match![1]).not.toContain('support_readonly');
    }

    // 4. Trigger blocks ownership & parent-reference reassignment on UPDATE
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.trigger_protect_student_record_ownership()');
    expect(sql).toContain("RAISE EXCEPTION 'Cannot reassign firebase_uid ownership on %'");
    expect(sql).toContain("RAISE EXCEPTION 'Cannot reassign student_uid ownership on %'");
    expect(sql).toContain("RAISE EXCEPTION 'Cannot reassign parent application_id on %'");
    expect(sql).toContain("RAISE EXCEPTION 'Cannot reassign collection_id or opportunity_id on collection_items'");

    // 5. Revokes anon DML grants on 0015/0016/0018 student tables
    expect(sql).toContain('REVOKE ALL PRIVILEGES ON TABLE public.student_eligibility_evaluations FROM PUBLIC, anon;');
    expect(sql).toContain('REVOKE ALL PRIVILEGES ON TABLE public.student_notifications FROM PUBLIC, anon;');
    expect(sql).toContain('REVOKE ALL PRIVILEGES ON TABLE public.student_channel_consents FROM PUBLIC, anon;');
    expect(sql).toContain('REVOKE ALL PRIVILEGES ON TABLE public.student_push_subscriptions FROM PUBLIC, anon;');
  });

  it('SB-HIGH-01, SB-MED-02 & SB-LOW-03: enforces organization tenant isolation, active parent org checks, membership role hierarchy, and last-owner protection', () => {
    const sql = readFileSync(MIGRATION_0024_PATH, 'utf8');

    // 1. is_active_org_member joins organizations (o.status = 'active') and profiles (p.account_status = 'active')
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.is_active_org_member');
    expect(sql).toContain('JOIN public.organizations o ON o.id = om.organization_id');
    expect(sql).toContain('JOIN public.profiles p ON p.firebase_uid = om.firebase_uid');
    expect(sql).toContain("AND om.status = 'active'");
    expect(sql).toContain("AND o.status = 'active'");
    expect(sql).toContain("AND p.account_status = 'active'");
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.is_active_org_member(TEXT, TEXT[]) FROM PUBLIC;');

    // 2. organization_memberships policies + trigger block org_admin privilege escalation & last-owner deletion
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.trigger_protect_org_memberships_authority()');
    expect(sql).toContain(
      "RAISE EXCEPTION 'Cannot remove, revoke, or demote the last active owner of organization %'"
    );
    expect(sql).toContain(
      "RAISE EXCEPTION 'Only organization owners or platform admins may assign owner or admin roles'"
    );
    expect(sql).toContain(
      "RAISE EXCEPTION 'Members cannot self-mutate their own organization role or status'"
    );
    expect(sql).toContain('CREATE POLICY org_memberships_insert_policy ON public.organization_memberships');
    expect(sql).toContain('CREATE POLICY org_memberships_update_policy ON public.organization_memberships');
    expect(sql).toContain('CREATE POLICY org_memberships_delete_policy ON public.organization_memberships');
    expect(sql).toContain("AND org_role IN ('editor', 'viewer')");
    expect(sql).toContain('AND firebase_uid <> public.app_current_firebase_uid()');

    // 3. campaign_opportunities & opportunity_sources prevent org viewer & support_readonly from deleting
    const campOppDelete = sql.match(
      /CREATE POLICY campaign_opportunities_delete_policy[\s\S]*?USING \(([\s\S]*?)\);/
    );
    expect(campOppDelete).not.toBeNull();
    expect(campOppDelete![1]).toContain("ARRAY['owner', 'admin', 'editor']");
    expect(campOppDelete![1]).not.toContain('viewer');
    expect(campOppDelete![1]).not.toContain('support_readonly');

    const oppSourcesDelete = sql.match(
      /CREATE POLICY opportunity_sources_delete_policy[\s\S]*?USING \(([\s\S]*?)\);/
    );
    expect(oppSourcesDelete).not.toBeNull();
    expect(oppSourcesDelete![1]).toContain("public.is_active_platform_admin(ARRAY['super_admin', 'admin'])");
    expect(oppSourcesDelete![1]).not.toContain('viewer');
    expect(oppSourcesDelete![1]).not.toContain('support_readonly');

    // 4. Unifies organization_id / owner_organization_id tenant check on opportunity_sources
    expect(sql).toContain('COALESCE(organization_id, owner_organization_id) IS NOT NULL');
    expect(sql).toContain('OR organization_id = owner_organization_id');

    // 5. Adds tenant-isolated policy on organization_subscriptions and locks org_id/attribution columns
    expect(sql).toContain('CREATE POLICY p_org_subscriptions_select ON public.organization_subscriptions');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.trigger_protect_org_tenant_and_attribution()');
    expect(sql).toContain("RAISE EXCEPTION 'Cannot reassign organization_id or firebase_uid on organization_memberships'");
    expect(sql).toContain("RAISE EXCEPTION 'Unauthorized modification of opportunity publication or verification attribution'");
    expect(sql).toContain("RAISE EXCEPTION 'Unauthorized modification of opportunity_submissions review or publication fields'");
  });

  it('SB-CRIT-03: secures organization_invitations against token_hash leaks, unverified email reads, invitee DELETE, and client-side acceptance tampering', () => {
    const sql = readFileSync(MIGRATION_0024_PATH, 'utf8');

    // 1. Revokes table-level and all column privileges from PUBLIC/anon/authenticated
    expect(sql).toContain(
      'REVOKE ALL PRIVILEGES ON TABLE public.organization_invitations FROM PUBLIC, anon, authenticated;'
    );
    expect(sql).toContain(
      "'REVOKE ALL PRIVILEGES (%I) ON TABLE public.organization_invitations FROM PUBLIC, anon, authenticated'"
    );

    // 2. Column-level GRANT SELECT excludes token_hash
    const selectGrantMatch = sql.match(
      /GRANT SELECT \(([\s\S]*?)\) ON TABLE public\.organization_invitations TO authenticated;/
    );
    expect(selectGrantMatch).not.toBeNull();
    expect(selectGrantMatch![1]).not.toContain('token_hash');
    expect(selectGrantMatch![1]).toContain('invited_email');
    expect(selectGrantMatch![1]).toContain('org_role');

    // 3. Column-level GRANT UPDATE allows ONLY status (revocation)
    const updateGrantMatch = sql.match(
      /GRANT UPDATE \(([\s\S]*?)\) ON TABLE public\.organization_invitations TO authenticated;/
    );
    expect(updateGrantMatch).not.toBeNull();
    expect(updateGrantMatch![1].trim()).toBe('status');

    // 4. Invitee SELECT requires pending status, non-expired expires_at > NOW(), verified active profile, and active org
    const inviteSelectMatch = sql.match(
      /CREATE POLICY org_invitations_select_policy ON public\.organization_invitations[\s\S]*?USING \(([\s\S]*?)\);/
    );
    expect(inviteSelectMatch).not.toBeNull();
    expect(inviteSelectMatch![1]).toContain("status = 'pending'");
    expect(inviteSelectMatch![1]).toContain('AND expires_at > NOW()');
    expect(inviteSelectMatch![1]).toContain('AND p.email_verified = TRUE');
    expect(inviteSelectMatch![1]).toContain("AND p.account_status = 'active'");
    expect(inviteSelectMatch![1]).toContain('AND lower(trim(p.email)) = lower(trim(organization_invitations.invited_email))');
    expect(inviteSelectMatch![1]).toContain("AND o.status = 'active'");

    // 5. UPDATE policy & trigger restrict authenticated updates strictly to pending -> revoked by authorized org owner/admin
    expect(sql).toContain('CREATE POLICY org_invitations_update_policy ON public.organization_invitations');
    expect(sql).toContain("status = 'revoked'");
    expect(sql).toContain(
      "RAISE EXCEPTION 'Invitation acceptance and non-revocation state transitions are server-owned'"
    );
    // No authenticated DELETE policy exists on organization_invitations
    expect(sql).not.toContain('CREATE POLICY org_invitations_delete_policy');
  });

  it('SB-CRIT-04 & Section 6: restricts destructive DELETE policies on ingestion, verification, and server-owned tables to super_admin/admin or service_role', () => {
    const sql = readFileSync(MIGRATION_0024_PATH, 'utf8');

    for (const adminDeletePolicy of [
      'moderation_queue_delete_policy',
      'source_connector_configs_delete_policy',
      'source_sync_jobs_delete_policy',
      'source_sync_checkpoints_delete_policy',
      'source_raw_records_delete_policy',
      'ingestion_review_items_delete_policy',
      'opportunity_provenance_delete_admin',
      'source_extraction_cache_delete_policy',
      'opportunity_cross_source_links_delete_admin',
      'opportunity_link_verifications_delete_policy',
      'opportunity_quality_assessments_delete_policy',
    ]) {
      const match = sql.match(
        new RegExp(`CREATE POLICY ${adminDeletePolicy}[\\s\\S]*?USING \\(([\\s\\S]*?)\\);`)
      );
      expect(match).not.toBeNull();
      expect(match![1].trim()).toBe(
        "public.is_active_platform_admin(ARRAY['super_admin', 'admin'])"
      );
    }

    // Protected verification, submission history, audit, and worker tables have client DELETE revoked
    expect(sql).toContain('REVOKE UPDATE, DELETE ON TABLE public.user_data_exports, public.account_deletion_jobs FROM PUBLIC, anon, authenticated;');
    expect(sql).toContain('REVOKE DELETE ON TABLE public.opportunity_submissions, public.submission_review_history FROM PUBLIC, anon, authenticated;');
    expect(sql).toContain('REVOKE UPDATE, DELETE ON TABLE public.source_audit_history FROM PUBLIC, anon, authenticated;');
  });
});

describe('Prompt 01B.05C.02B — Mocked Runtime Ownership, Tenant Isolation & Invitation Guards', () => {
  afterEach(() => {
    resetServerAuthMemoryState();
    setRequestAuthOverridesForTesting(null);
    setAdminRoleRegistryOverrideForTesting(null);
  });

  it('enforces invitation verification, email normalization, expiration, replay rejection, and revoked/unauthorized inviter checks', () => {
    const orgAlpha: OrganizationAccount = {
      id: 'org-alpha',
      displayName: 'Alpha Research Labs',
      slug: 'alpha-research-labs',
      type: 'Research Lab / Think Tank',
      officialWebsite: 'https://alpha.in',
      officialEmailDomain: 'alpha.in',
      primaryContactName: 'Dr. Rao',
      primaryContactEmail: 'owner@alpha.in',
      description: 'Verified research institute',
      organizationStatus: 'Verified',
      verificationChecklist: {
        domainMatchVerified: true,
        officialWebsiteReachable: true,
        authenticContactConfirmed: true,
        noDuplicateOrgConflict: true,
      },
      createdAt: '2026-10-01',
      updatedAt: '2026-10-01',
    };

    const ownerMember: OrganizationMemberRecord = {
      id: 'org-alpha_uid-owner',
      organizationId: 'org-alpha',
      uid: 'uid-owner',
      email: 'owner@alpha.in',
      displayName: 'Alpha Owner',
      role: 'organization_owner',
      status: 'active',
      invitedByUid: 'uid-owner',
      joinedAt: '2026-10-01',
      updatedAt: '2026-10-01',
    };

    const editorMember: OrganizationMemberRecord = {
      id: 'org-alpha_uid-editor',
      organizationId: 'org-alpha',
      uid: 'uid-editor',
      email: 'editor@alpha.in',
      displayName: 'Alpha Editor',
      role: 'opportunity_manager',
      status: 'active',
      invitedByUid: 'uid-owner',
      joinedAt: '2026-10-01',
      updatedAt: '2026-10-01',
    };

    // 1. Read-only / opportunity_manager role cannot issue team invitations
    const deniedInvite = createOrganizationInvitation({
      organization: orgAlpha,
      actorUser: { uid: 'uid-editor', email: 'editor@alpha.in' },
      memberships: [ownerMember, editorMember],
      existingInvitations: [],
      invitedEmail: 'NewMember@Alpha.in',
      assignedRole: 'analyst',
      nowIso: '2026-10-10',
      expiresAtIso: '2026-10-17',
    });
    expect(deniedInvite.success).toBe(false);
    expect(deniedInvite.error).toMatch(/permission/i);

    // 2. Owner creates invitation with normalized email
    const created = createOrganizationInvitation({
      organization: orgAlpha,
      actorUser: { uid: 'uid-owner', email: 'owner@alpha.in' },
      memberships: [ownerMember, editorMember],
      existingInvitations: [],
      invitedEmail: '  NewMember@Alpha.IN ',
      assignedRole: 'opportunity_manager',
      nowIso: '2026-10-10',
      expiresAtIso: '2026-10-17',
    });
    expect(created.success).toBe(true);
    expect(created.invitation?.invitedEmail).toBe('newmember@alpha.in');
    expect(created.invitation?.status).toBe('pending');
    const pendingInvitation = created.invitation as OrganizationInvitationRecord;

    // 3. Unverified email identity cannot accept invitation
    const unverifiedAccept = acceptOrganizationInvitation({
      invitation: pendingInvitation,
      authenticatedUser: {
        uid: 'uid-invitee',
        email: 'newmember@alpha.in',
        displayName: 'Invitee',
        emailVerified: false,
      },
      memberships: [ownerMember],
      nowIso: '2026-10-11',
    });
    expect(unverifiedAccept.success).toBe(false);
    expect(unverifiedAccept.error).toMatch(/verified email/i);

    // 4. Different account email cannot accept invitation
    const mismatchedEmailAccept = acceptOrganizationInvitation({
      invitation: pendingInvitation,
      authenticatedUser: {
        uid: 'uid-other',
        email: 'impersonator@alpha.in',
        displayName: 'Impersonator',
        emailVerified: true,
      },
      memberships: [ownerMember],
      nowIso: '2026-10-11',
    });
    expect(mismatchedEmailAccept.success).toBe(false);
    expect(mismatchedEmailAccept.error).toMatch(/email mismatch/i);

    // 5. Expired invitation is rejected
    const expiredAccept = acceptOrganizationInvitation({
      invitation: pendingInvitation,
      authenticatedUser: {
        uid: 'uid-invitee',
        email: 'newmember@alpha.in',
        displayName: 'Invitee',
        emailVerified: true,
      },
      memberships: [ownerMember],
      nowIso: '2026-10-25',
    });
    expect(expiredAccept.success).toBe(false);
    expect(expiredAccept.error).toMatch(/expired/i);

    // 6. Revoked inviter blocks acceptance of previously issued pending invitation
    const revokedOwner: OrganizationMemberRecord = {
      ...ownerMember,
      status: 'revoked',
    };
    const revokedInviterAccept = acceptOrganizationInvitation({
      invitation: pendingInvitation,
      authenticatedUser: {
        uid: 'uid-invitee',
        email: 'newmember@alpha.in',
        displayName: 'Invitee',
        emailVerified: true,
      },
      memberships: [revokedOwner],
      nowIso: '2026-10-11',
    });
    expect(revokedInviterAccept.success).toBe(false);
    expect(revokedInviterAccept.error).toMatch(/inviter/i);

    // 7. Legitimate verified acceptance succeeds once and cannot be replayed
    const accepted = acceptOrganizationInvitation({
      invitation: pendingInvitation,
      authenticatedUser: {
        uid: 'uid-invitee',
        email: 'NewMember@Alpha.in',
        displayName: 'Invitee',
        emailVerified: true,
      },
      memberships: [ownerMember],
      nowIso: '2026-10-11',
    });
    expect(accepted.success).toBe(true);
    expect(accepted.updatedInvitation?.status).toBe('accepted');
    expect(accepted.newMembership?.role).toBe('opportunity_manager');

    const replayAccept = acceptOrganizationInvitation({
      invitation: accepted.updatedInvitation as OrganizationInvitationRecord,
      authenticatedUser: {
        uid: 'uid-invitee',
        email: 'newmember@alpha.in',
        displayName: 'Invitee',
        emailVerified: true,
      },
      memberships: [ownerMember, accepted.newMembership as OrganizationMemberRecord],
      nowIso: '2026-10-12',
    });
    expect(replayAccept.success).toBe(false);
    expect(replayAccept.error).toMatch(/cannot be accepted/i);
  });

  it('fails closed on missing canonical identity mappings and cross-account UID mismatches while preserving verified student and admin compatibility with migration 0023', async () => {
    const supaUuid = '22222222-3333-4444-8555-666666666666';
    const unmappedSupaToken = makeJwt(supaUuid, {
      iss: 'https://proj.supabase.co/auth/v1',
      role: 'authenticated',
    });

    // 1. Missing canonical identity bridge fails closed (never falls back to raw Supabase UUID)
    const unmappedRes = await verifyRequestAuthToken(`Bearer ${unmappedSupaToken}`, {
      nowSec: 1_760_000_100,
      customEnv: { SUPABASE_URL: 'https://proj.supabase.co' },
      firebaseAuth: null,
      supabaseAuth: {
        getUser: async () => ({
          data: {
            user: {
              id: supaUuid,
              email: 'student@iitb.ac.in',
              email_confirmed_at: '2026-10-01T00:00:00.000Z',
            },
          },
          error: null,
        }),
      },
      resolveSupabaseSession: async () => ({
        ok: false,
        reason: 'missing_identity_link',
      }),
    });
    expect(unmappedRes.authenticated).toBe(false);

    // 2. Verified linked Supabase session resolves canonical supa_<32hex> UID, and cross-account X-Expected-Account-Uid mismatch is rejected
    setRequestAuthOverridesForTesting({
      nowSec: 1_760_000_100,
      customEnv: { SUPABASE_URL: 'https://proj.supabase.co' },
      firebaseAuth: null,
      supabaseAuth: {
        getUser: async () => ({
          data: {
            user: {
              id: supaUuid,
              email: 'student@iitb.ac.in',
              email_confirmed_at: '2026-10-01T00:00:00.000Z',
            },
          },
          error: null,
        }),
      },
      resolveSupabaseSession: async () => ({
        ok: true,
        firebaseUid: 'supa_22222222333344448555666666666666',
        displayName: 'Bridged Student',
        sessionExpiresAtSec: 1_760_003_600,
      }),
    });

    const mismatchReq = new NextRequest('http://localhost:3000/api/v1/users/me', {
      headers: {
        Authorization: `Bearer ${unmappedSupaToken}`,
        'x-expected-account-uid': 'supa_different_account_uid',
      },
    });
    const studentCheck = await verifyStudentRequest(mismatchReq);
    expect(studentCheck.authenticated).toBe(false);
    expect(studentCheck.errorMessage).toBe('Account changed.');

    const mismatchRes = await usersMeGet(mismatchReq);
    expect(mismatchRes.status).toBe(401);

    // 3. Compatible with 0023: server-verified identity linking and authoritative admin role registry continue to work
    const persistence = createDeterministicAuthPersistenceRepository();
    setAuthPersistenceOverrideForTesting(persistence);
    const linked = await resolveOrLinkUserIdentity({
      supabaseUserId: supaUuid,
      email: 'student@iitb.ac.in',
      emailVerified: true,
      authMethod: 'email_otp',
    });
    expect(linked.profile.firebase_uid).toBe('supa_22222222333344448555666666666666');

    const roleRepo = createInMemoryAdminRoleRepositoryForTesting([
      {
        uid: 'fb_support_readonly',
        email: 'support@eligibleiq.in',
        displayName: 'Support Analyst',
        role: 'viewer',
        status: 'active',
        permissions: [],
        source: 'in_memory_test',
        provisionedVia: 'super_admin_assignment',
        assignedByUid: 'fb_super',
        assignedByEmail: 'super@eligibleiq.in',
        assignedAt: '2026-10-01T00:00:00.000Z',
        updatedAt: '2026-10-01T00:00:00.000Z',
      },
    ]);
    setAdminRoleRegistryOverrideForTesting(roleRepo);

    const viewerAuth = await verifyRequestAuthToken(
      `Bearer ${makeJwt('fb_support_readonly')}`,
      {
        nowSec: 1_760_000_100,
        firebaseAuth: {
          verifyIdToken: async () =>
            ({
              uid: 'fb_support_readonly',
              email: 'support@eligibleiq.in',
              email_verified: true,
              iat: 1_760_000_000,
              exp: 1_760_003_600,
            }) as unknown as DecodedIdToken,
        },
        roleRegistryRepository: roleRepo,
        supabaseAuth: null,
      }
    );
    expect(viewerAuth.authenticated).toBe(true);
    expect(viewerAuth.identity?.adminRole).toBe('viewer');
    expect(viewerAuth.identity?.adminPermissions).toContain('view_admin_dashboard');
    expect(viewerAuth.identity?.adminPermissions).not.toContain('publish_opportunity');
    expect(viewerAuth.identity?.adminPermissions).not.toContain('manage_admin_roles');
  });
});

