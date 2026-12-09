import type { ProfileRow } from '@/lib/database/types/database-types';
import type {
  AuthCallbackPersistenceRepository,
  SupportedAuthMethod,
  UserIdentityBridgeRecord,
} from '@/lib/auth/supabase-auth-server';

export interface DeterministicSessionRecord {
  sessionId: string;
  supabaseUserId: string;
  firebaseUid: string;
  email: string;
  authMethod: SupportedAuthMethod;
  status: 'active' | 'revoked' | 'expired';
  accessExpiresAtMs: number;
}

export interface DeterministicOrgMembership {
  organization_id: string;
  org_role: string;
  status: 'active' | 'inactive';
}

export interface DeterministicPlatformAdmin {
  admin_role: string;
  status: 'active' | 'inactive';
}

export type DeterministicAuthPersistence = AuthCallbackPersistenceRepository & {
  profilesByUid: Map<string, ProfileRow>;
  linksBySupaId: Map<string, UserIdentityBridgeRecord>;
  linksByFirebaseUid: Map<string, UserIdentityBridgeRecord>;
  sessions: Map<string, DeterministicSessionRecord>;
  seedProfile(
    profile: Partial<ProfileRow> & {
      firebase_uid: string;
      email: string;
    }
  ): void;
  seedOrganizationMembership(
    firebaseUid: string,
    membership: DeterministicOrgMembership
  ): void;
  seedPlatformAdmin(
    firebaseUid: string,
    admin: DeterministicPlatformAdmin
  ): void;
  countProfilesByEmail(email: string): number;
  resolveFirebaseUidFromSupabaseUuid(supabaseUserId: string): string | null;
  simulateRlsQueryForSupabaseUser(params: {
    supabaseUserId: string;
    targetFirebaseUidForUpdate: string;
  }): {
    resolvedFirebaseUid: string | null;
    memberships: Array<{ organization_id: string; org_role: string }>;
    updatedProfileUids: string[];
  };
};

export function createDeterministicAuthPersistenceRepository(): DeterministicAuthPersistence {
  const profilesByUid = new Map<string, ProfileRow>();
  const linksBySupaId = new Map<string, UserIdentityBridgeRecord>();
  const linksByFirebaseUid = new Map<string, UserIdentityBridgeRecord>();
  const orgMembershipsByUid = new Map<string, DeterministicOrgMembership[]>();
  const platformAdminsByUid = new Map<string, DeterministicPlatformAdmin>();
  const sessions = new Map<string, DeterministicSessionRecord>();

  function getEffectiveRoles(firebaseUid: string) {
    const profile = profilesByUid.get(firebaseUid);
    const memberships = orgMembershipsByUid.get(firebaseUid) ?? [];
    const admin = platformAdminsByUid.get(firebaseUid);
    return {
      primaryRole: profile?.primary_role ?? 'student',
      organizationIds: memberships
        .filter((m) => m.status === 'active')
        .map((m) => m.organization_id),
      adminRole: admin?.status === 'active' ? admin.admin_role : null,
    };
  }

  return {
    profilesByUid,
    linksBySupaId,
    linksByFirebaseUid,
    sessions,

    seedProfile(input) {
      const nowIso = '2026-12-08T00:00:00.000Z';
      profilesByUid.set(input.firebase_uid, {
        firebase_uid: input.firebase_uid,
        email: input.email.trim().toLowerCase(),
        email_verified: input.email_verified ?? true,
        display_name: input.display_name ?? 'EligibleIQ Scholar',
        primary_role: input.primary_role ?? 'student',
        account_status: input.account_status ?? 'active',
        education_level: input.education_level ?? 'Undergraduate',
        academic_stream: input.academic_stream ?? 'All Streams',
        graduation_year: input.graduation_year ?? null,
        institution_name: input.institution_name ?? null,
        citizenship: input.citizenship ?? 'Indian',
        state_region: input.state_region ?? null,
        city: input.city ?? null,
        onboarding_completed: input.onboarding_completed ?? false,
        profile_completeness: input.profile_completeness ?? 25,
        firestore_whitelisted_doc: input.firestore_whitelisted_doc ?? {},
        extended_passport_json: input.extended_passport_json ?? {},
        last_seen_at: input.last_seen_at ?? nowIso,
        created_at: input.created_at ?? nowIso,
        updated_at: input.updated_at ?? nowIso,
      });
    },

    seedOrganizationMembership(firebaseUid, membership) {
      const existing = orgMembershipsByUid.get(firebaseUid) ?? [];
      const filtered = existing.filter(
        (m) => m.organization_id !== membership.organization_id
      );
      filtered.push(membership);
      orgMembershipsByUid.set(firebaseUid, filtered);
    },

    seedPlatformAdmin(firebaseUid, admin) {
      platformAdminsByUid.set(firebaseUid, admin);
    },

    countProfilesByEmail(email) {
      const normalized = email.trim().toLowerCase();
      let count = 0;
      for (const profile of profilesByUid.values()) {
        if (profile.email.trim().toLowerCase() === normalized) {
          count += 1;
        }
      }
      return count;
    },

    resolveFirebaseUidFromSupabaseUuid(supabaseUserId) {
      return linksBySupaId.get(supabaseUserId)?.firebase_uid ?? null;
    },

    simulateRlsQueryForSupabaseUser({
      supabaseUserId,
      targetFirebaseUidForUpdate,
    }) {
      const resolvedUid = linksBySupaId.get(supabaseUserId)?.firebase_uid ?? null;
      const memberships = resolvedUid
        ? (orgMembershipsByUid.get(resolvedUid) ?? [])
            .filter((m) => m.status === 'active')
            .map((m) => ({
              organization_id: m.organization_id,
              org_role: m.org_role,
            }))
        : [];
      const updatedProfileUids =
        resolvedUid && resolvedUid === targetFirebaseUidForUpdate
          ? [resolvedUid]
          : [];
      return {
        resolvedFirebaseUid: resolvedUid,
        memberships,
        updatedProfileUids,
      };
    },

    async resolveOrLinkUserIdentity(input) {
      const nowIso = '2026-12-08T00:00:00.000Z';
      const normalizedEmail = input.normalizedEmail.trim().toLowerCase();
      const existingBySupa = linksBySupaId.get(input.supabaseUserId);

      let targetFirebaseUid: string | null = null;
      let linkMethod: UserIdentityBridgeRecord['link_method'] = 'supabase_native';
      let isNewProfile = false;

      if (existingBySupa) {
        if (
          input.verifiedLegacyFirebaseUid &&
          input.verifiedLegacyFirebaseUid !== existingBySupa.firebase_uid
        ) {
          const err = new Error(
            'Identity conflict: Supabase user is already linked to a different MaukaLoop UID.'
          );
          (err as Error & { code?: string }).code = 'AUTH_IDENTITY_CONFLICT';
          throw err;
        }

        if (existingBySupa.verified_email.trim().toLowerCase() !== normalizedEmail) {
          for (const link of linksByFirebaseUid.values()) {
            if (
              link.verified_email.trim().toLowerCase() === normalizedEmail &&
              link.firebase_uid !== existingBySupa.firebase_uid
            ) {
              const err = new Error(
                'Identity conflict: Verified email is already bound to another MaukaLoop account.'
              );
              (err as Error & { code?: string }).code = 'AUTH_IDENTITY_CONFLICT';
              throw err;
            }
          }
          for (const profile of profilesByUid.values()) {
            if (
              profile.email.trim().toLowerCase() === normalizedEmail &&
              profile.firebase_uid !== existingBySupa.firebase_uid
            ) {
              const err = new Error(
                'Identity conflict: Verified email already belongs to a different MaukaLoop profile.'
              );
              (err as Error & { code?: string }).code = 'AUTH_IDENTITY_CONFLICT';
              throw err;
            }
          }
        }

        targetFirebaseUid = existingBySupa.firebase_uid;
        linkMethod = existingBySupa.link_method;
      } else if (input.verifiedLegacyFirebaseUid) {
        const existingLinkForFb = linksByFirebaseUid.get(
          input.verifiedLegacyFirebaseUid
        );
        if (
          existingLinkForFb?.supabase_user_id &&
          existingLinkForFb.supabase_user_id !== input.supabaseUserId
        ) {
          const err = new Error(
            'Identity conflict: Legacy Firebase UID is already linked to another Supabase UUID.'
          );
          (err as Error & { code?: string }).code = 'AUTH_IDENTITY_CONFLICT';
          throw err;
        }

        const existingLegacyProfile = profilesByUid.get(
          input.verifiedLegacyFirebaseUid
        );
        if (existingLegacyProfile) {
          if (existingLegacyProfile.email.trim().toLowerCase() !== normalizedEmail) {
            const err = new Error(
              'Identity conflict: Legacy Firebase UID belongs to a different email address.'
            );
            (err as Error & { code?: string }).code = 'AUTH_IDENTITY_CONFLICT';
            throw err;
          }
          if (existingLegacyProfile.email_verified !== true) {
            const err = new Error(
              'Unsafe account linking blocked: Existing legacy profile email is not verified.'
            );
            (err as Error & { code?: string }).code =
              'AUTH_UNVERIFIED_EXISTING_ACCOUNT_LINK_BLOCKED';
            throw err;
          }
          if (existingLegacyProfile.account_status !== 'active') {
            const err = new Error(
              'Account linking blocked: Existing account is not active.'
            );
            (err as Error & { code?: string }).code = 'AUTH_ACCOUNT_INACTIVE';
            throw err;
          }
        }

        for (const profile of profilesByUid.values()) {
          if (
            profile.email.trim().toLowerCase() === normalizedEmail &&
            profile.firebase_uid !== input.verifiedLegacyFirebaseUid
          ) {
            const err = new Error(
              'Identity conflict: Another MaukaLoop profile already owns this verified email address.'
            );
            (err as Error & { code?: string }).code = 'AUTH_IDENTITY_CONFLICT';
            throw err;
          }
        }

        targetFirebaseUid = input.verifiedLegacyFirebaseUid;
        linkMethod = 'dual_verified_bridge';
      } else {
        for (const link of linksByFirebaseUid.values()) {
          if (
            link.verified_email.trim().toLowerCase() === normalizedEmail &&
            link.supabase_user_id &&
            link.supabase_user_id !== input.supabaseUserId
          ) {
            const err = new Error(
              'Identity conflict: Verified email is already linked to a different Supabase UUID.'
            );
            (err as Error & { code?: string }).code = 'AUTH_IDENTITY_CONFLICT';
            throw err;
          }
        }

        const matchingProfiles = Array.from(profilesByUid.values()).filter(
          (p) => p.email.trim().toLowerCase() === normalizedEmail
        );
        if (matchingProfiles.length > 1) {
          const err = new Error(
            'Identity conflict: Multiple profiles exist for this email address and require manual resolution.'
          );
          (err as Error & { code?: string }).code = 'AUTH_IDENTITY_CONFLICT';
          throw err;
        }

        if (matchingProfiles[0]) {
          const matchedRow = matchingProfiles[0];
          if (matchedRow.email_verified !== true) {
            const err = new Error(
              'Unsafe account linking blocked: Existing account with this email has not verified its email address.'
            );
            (err as Error & { code?: string }).code =
              'AUTH_UNVERIFIED_EXISTING_ACCOUNT_LINK_BLOCKED';
            throw err;
          }
          if (matchedRow.account_status !== 'active') {
            const err = new Error(
              'Account linking blocked: Existing account for this email is not active.'
            );
            (err as Error & { code?: string }).code = 'AUTH_ACCOUNT_INACTIVE';
            throw err;
          }
          const existingLink = linksByFirebaseUid.get(matchedRow.firebase_uid);
          if (
            existingLink?.supabase_user_id &&
            existingLink.supabase_user_id !== input.supabaseUserId
          ) {
            const err = new Error(
              'Identity conflict: Existing profile for this email is already bound to a different Supabase UUID.'
            );
            (err as Error & { code?: string }).code = 'AUTH_IDENTITY_CONFLICT';
            throw err;
          }
          targetFirebaseUid = matchedRow.firebase_uid;
          linkMethod = 'server_verified_email_match';
        }
      }

      if (!targetFirebaseUid) {
        targetFirebaseUid = `supa_${input.supabaseUserId.replace(/-/g, '').toLowerCase()}`;
        linkMethod = 'supabase_native';
      }

      const defaultDisplayName =
        (input.displayName && input.displayName.trim()) ||
        normalizedEmail.split('@')[0] ||
        'MaukaLoop Scholar';

      const existingProfile = profilesByUid.get(targetFirebaseUid);
      let profile: ProfileRow;
      if (!existingProfile) {
        isNewProfile = true;
        profile = {
          firebase_uid: targetFirebaseUid,
          email: normalizedEmail,
          email_verified: true,
          display_name: defaultDisplayName,
          primary_role: 'student',
          account_status: 'active',
          education_level: 'Undergraduate',
          academic_stream: 'All Streams',
          graduation_year: null,
          institution_name: null,
          citizenship: 'Indian',
          state_region: null,
          city: null,
          onboarding_completed: false,
          profile_completeness: 25,
          firestore_whitelisted_doc: {},
          extended_passport_json: {},
          last_seen_at: nowIso,
          created_at: nowIso,
          updated_at: nowIso,
        };
      } else {
        if (existingProfile.account_status !== 'active') {
          const err = new Error(
            'Account access blocked: This MaukaLoop account is not active.'
          );
          (err as Error & { code?: string }).code = 'AUTH_ACCOUNT_INACTIVE';
          throw err;
        }
        const preservedDisplayName =
          existingProfile.display_name &&
          existingProfile.display_name.trim().length > 0
            ? existingProfile.display_name
            : defaultDisplayName;
        profile = {
          ...existingProfile,
          email_verified: true,
          display_name: preservedDisplayName,
          last_seen_at: nowIso,
          updated_at: nowIso,
        };
      }
      profilesByUid.set(targetFirebaseUid, profile);

      const previousLink = linksByFirebaseUid.get(targetFirebaseUid);
      const identityLink: UserIdentityBridgeRecord = {
        id: `link_${targetFirebaseUid}`,
        supabase_user_id: input.supabaseUserId,
        firebase_uid: targetFirebaseUid,
        verified_email: normalizedEmail,
        email_verified: true,
        auth_providers: Array.from(
          new Set([...(previousLink?.auth_providers ?? []), input.authMethod])
        ),
        link_method: previousLink?.link_method ?? linkMethod,
        last_sign_in_method: input.authMethod,
        last_sign_in_at: nowIso,
        created_at: previousLink?.created_at ?? nowIso,
        updated_at: nowIso,
      };
      linksBySupaId.set(input.supabaseUserId, identityLink);
      linksByFirebaseUid.set(targetFirebaseUid, identityLink);

      return {
        profile,
        identityLink,
        isNewProfile,
        effectiveRoles: getEffectiveRoles(targetFirebaseUid),
      };
    },

    async createSessionRecord(params) {
      sessions.set(params.sessionId, {
        ...params,
        status: 'active',
      });
    },

    async inspectCachedSession(params) {
      const sess = sessions.get(params.sessionId);
      const profile = profilesByUid.get(params.firebaseUid);
      const roles = getEffectiveRoles(params.firebaseUid);
      return {
        revokedOrExpired: Boolean(
          sess && (sess.status === 'revoked' || sess.status === 'expired')
        ),
        emailVerified: profile ? Boolean(profile.email_verified) : true,
        accountActive: profile ? profile.account_status === 'active' : true,
        displayName: profile?.display_name ?? 'EligibleIQ Scholar',
        onboardingCompleted: Boolean(profile?.onboarding_completed),
        primaryRole: roles.primaryRole,
        organizationIds: roles.organizationIds,
        adminRole: roles.adminRole,
      };
    },

    async revokeSessionRecord({ sessionId }) {
      const sess = sessions.get(sessionId);
      if (sess) {
        sess.status = 'revoked';
      }
    },
  };
}
