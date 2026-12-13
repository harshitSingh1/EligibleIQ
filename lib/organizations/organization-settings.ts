import {
  ORGANIZATION_ROLE_DESCRIPTIONS,
  ORGANIZATION_ROLE_LABELS,
  type OrganizationAccount,
  type OrganizationActivityEvent,
  type OrganizationMemberRecord,
  type OrganizationMemberRole,
  type OrganizationPermission,
  type OrganizationVerificationStatus,
  filterRecordsByTenant,
  hasOrganizationPermission,
} from './organization-engine';

export type OrganizationSettingsSectionId =
  | 'team'
  | 'invitations'
  | 'roles'
  | 'verification'
  | 'identity'
  | 'activity'
  | 'ownership';

export interface OrganizationSettingsSectionMeta {
  id: OrganizationSettingsSectionId;
  label: string;
  shortLabel: string;
  summary: string;
}

export const ORGANIZATION_SETTINGS_SECTIONS: OrganizationSettingsSectionMeta[] = [
  {
    id: 'team',
    label: 'Team Members',
    shortLabel: 'Team',
    summary: 'Active members, role assignments, and revocation controls.',
  },
  {
    id: 'invitations',
    label: 'Invitations',
    shortLabel: 'Invites',
    summary: 'Pending invitations, expiry dates, and role-scoped access grants.',
  },
  {
    id: 'roles',
    label: 'Roles & Permissions',
    shortLabel: 'Roles',
    summary: 'Authoritative role-based access matrix for this workspace.',
  },
  {
    id: 'verification',
    label: 'Verification',
    shortLabel: 'Verification',
    summary: 'Verification timeline, evidence guidance, and private vault.',
  },
  {
    id: 'identity',
    label: 'Public Identity',
    shortLabel: 'Identity',
    summary: 'Public organization profile status and re-verification rules.',
  },
  {
    id: 'activity',
    label: 'Activity History',
    shortLabel: 'Activity',
    summary: 'Organization alerts and tenant-scoped audit trail.',
  },
  {
    id: 'ownership',
    label: 'Organization Ownership',
    shortLabel: 'Ownership',
    summary: 'Owner continuity, isolation guarantees, and deletion safeguards.',
  },
];

export const ORGANIZATION_ROLES_ORDERED: OrganizationMemberRole[] = [
  'organization_owner',
  'organization_admin',
  'opportunity_manager',
  'campaign_manager',
  'analyst',
  'viewer',
];

export const ORGANIZATION_ROLE_SHORT_LABELS: Record<
  OrganizationMemberRole,
  string
> = {
  organization_owner: 'Owner',
  organization_admin: 'Admin',
  opportunity_manager: 'Opportunity Mgr',
  campaign_manager: 'Campaign Mgr',
  analyst: 'Analyst',
  viewer: 'Viewer',
};

export interface PermissionMatrixRow {
  permission: OrganizationPermission;
  label: string;
  scopeNote: string;
  grantedByRole: Record<OrganizationMemberRole, boolean>;
}

export interface PermissionMatrixGroup {
  id: string;
  title: string;
  rows: PermissionMatrixRow[];
}

const CANONICAL_PERMISSION_DEFINITIONS: {
  groupId: string;
  groupTitle: string;
  items: { permission: OrganizationPermission; label: string; scopeNote: string }[];
}[] = [
  {
    groupId: 'workspace_identity',
    groupTitle: 'Workspace & Identity',
    items: [
      {
        permission: 'view_org_workspace',
        label: 'View organization workspace',
        scopeNote: 'Access tenant-scoped dashboard and organization records',
      },
      {
        permission: 'edit_org_profile',
        label: 'Edit public organization profile',
        scopeNote: 'Update public description, logo, contact details, and domain',
      },
      {
        permission: 'submit_org_verification',
        label: 'Submit verification evidence & responses',
        scopeNote: 'Respond to moderator requests and record private evidence',
      },
    ],
  },
  {
    groupId: 'opportunities_campaigns',
    groupTitle: 'Opportunities & Campaigns',
    items: [
      {
        permission: 'create_edit_opportunity',
        label: 'Create & edit opportunity drafts',
        scopeNote: 'Draft and revise listings inside the publishing studio',
      },
      {
        permission: 'submit_opportunity_for_review',
        label: 'Submit opportunities for moderation',
        scopeNote: 'Send listings to moderators (direct publishing is blocked)',
      },
      {
        permission: 'create_edit_campaign',
        label: 'Create & edit campaign drafts',
        scopeNote: 'Group opportunities and record confirmed recurring cycles',
      },
      {
        permission: 'submit_campaign_for_review',
        label: 'Submit campaigns for moderation',
        scopeNote: 'Request review before any campaign becomes public',
      },
    ],
  },
  {
    groupId: 'insights_visibility',
    groupTitle: 'Insights & Directory Visibility',
    items: [
      {
        permission: 'view_org_analytics',
        label: 'View organization analytics',
        scopeNote: 'Inspect tenant-scoped listing and campaign summaries',
      },
      {
        permission: 'view_team_members',
        label: 'View team roster & invitations',
        scopeNote: 'See active teammates and pending invitation status',
      },
    ],
  },
  {
    groupId: 'access_governance',
    groupTitle: 'Access & Governance',
    items: [
      {
        permission: 'invite_team_members',
        label: 'Invite & revoke team invitations',
        scopeNote: 'Admins invite non-privileged roles; Owners invite all roles',
      },
      {
        permission: 'manage_member_roles',
        label: 'Update or remove team members',
        scopeNote: 'Admins manage non-owner/non-admin roles only',
      },
      {
        permission: 'manage_owner_roles',
        label: 'Assign or modify Organization Owners',
        scopeNote: 'Restricted to Owners with Last-Owner Protection enforced',
      },
      {
        permission: 'manage_org_settings',
        label: 'Access organization settings & continuity',
        scopeNote: 'Review ownership continuity and tenant governance controls',
      },
    ],
  },
];

/**
 * Derives the complete RBAC permission matrix strictly from `hasOrganizationPermission`.
 * Never hardcodes or invents role capabilities outside `organization-engine.ts`.
 */
export function buildAuthoritativePermissionMatrix(): PermissionMatrixGroup[] {
  return CANONICAL_PERMISSION_DEFINITIONS.map((group) => ({
    id: group.groupId,
    title: group.groupTitle,
    rows: group.items.map((item) => {
      const grantedByRole = {} as Record<OrganizationMemberRole, boolean>;
      for (const role of ORGANIZATION_ROLES_ORDERED) {
        grantedByRole[role] = hasOrganizationPermission(role, item.permission);
      }
      return {
        permission: item.permission,
        label: item.label,
        scopeNote: item.scopeNote,
        grantedByRole,
      };
    }),
  }));
}

export function getRoleCapabilitySummary(role: OrganizationMemberRole): {
  role: OrganizationMemberRole;
  label: string;
  shortLabel: string;
  description: string;
  grantedCount: number;
  totalPermissions: number;
} {
  const allPerms = CANONICAL_PERMISSION_DEFINITIONS.flatMap((g) =>
    g.items.map((i) => i.permission)
  );
  const grantedCount = allPerms.filter((perm) =>
    hasOrganizationPermission(role, perm)
  ).length;
  return {
    role,
    label: ORGANIZATION_ROLE_LABELS[role],
    shortLabel: ORGANIZATION_ROLE_SHORT_LABELS[role],
    description: ORGANIZATION_ROLE_DESCRIPTIONS[role],
    grantedCount,
    totalPermissions: allPerms.length,
  };
}

/**
 * Returns the exact roles the signed-in actor is authorized to invite or assign,
 * strictly matching server-side RBAC rules.
 */
export function getAssignableRolesForActor(
  actorRole: OrganizationMemberRole
): OrganizationMemberRole[] {
  if (
    !hasOrganizationPermission(actorRole, 'invite_team_members') &&
    !hasOrganizationPermission(actorRole, 'manage_member_roles')
  ) {
    return [];
  }
  if (actorRole === 'organization_owner') {
    return [
      'organization_owner',
      'organization_admin',
      'opportunity_manager',
      'campaign_manager',
      'analyst',
      'viewer',
    ];
  }
  return ['opportunity_manager', 'campaign_manager', 'analyst', 'viewer'];
}

export function evaluateMemberControlCapabilities(params: {
  actorRole: OrganizationMemberRole;
  actorUid: string;
  targetMember: OrganizationMemberRecord;
  activeOwnersCount: number;
}): {
  isSelf: boolean;
  isLastActiveOwner: boolean;
  canMutateTarget: boolean;
  protectedLabel: string | null;
} {
  const { actorRole, actorUid, targetMember, activeOwnersCount } = params;
  const isSelf = targetMember.uid === actorUid;
  const isLastActiveOwner =
    targetMember.role === 'organization_owner' && activeOwnersCount <= 1;
  const actorIsOwner = actorRole === 'organization_owner';
  const canManageRoles = hasOrganizationPermission(
    actorRole,
    'manage_member_roles'
  );
  const targetIsPrivileged =
    targetMember.role === 'organization_owner' ||
    targetMember.role === 'organization_admin';

  const canMutateTarget =
    canManageRoles &&
    !isSelf &&
    !isLastActiveOwner &&
    (actorIsOwner || !targetIsPrivileged);

  let protectedLabel: string | null = null;
  if (isLastActiveOwner) {
    protectedLabel = 'Last Owner Protected';
  } else if (isSelf) {
    protectedLabel = 'Active Session';
  } else if (canManageRoles && !actorIsOwner && targetIsPrivileged) {
    protectedLabel = 'Owner Permission Required';
  }

  return {
    isSelf,
    isLastActiveOwner,
    canMutateTarget,
    protectedLabel,
  };
}

export interface VerificationTimelineStep {
  id: string;
  stepNumber: string;
  title: string;
  detail: string;
  state: 'completed' | 'current' | 'attention' | 'upcoming';
  recordedTimestamp?: string;
}

/**
 * Maps authoritative verification status and recorded timestamps into a
 * clear 4-step visual timeline without inventing unavailable dates.
 */
export function buildVerificationTimeline(
  organization: Pick<
    OrganizationAccount,
    | 'verificationStatus'
    | 'createdAt'
    | 'updatedAt'
    | 'verificationDate'
    | 'verificationDecisionReason'
  >
): VerificationTimelineStep[] {
  const status: OrganizationVerificationStatus = organization.verificationStatus;

  const submittedReached = status !== 'Not Submitted';
  const reviewReached =
    status === 'Under Review' ||
    status === 'Needs More Information' ||
    status === 'Verified' ||
    status === 'Rejected' ||
    status === 'Suspended';
  const decided =
    status === 'Verified' || status === 'Rejected' || status === 'Suspended';

  const decisionStepTitle =
    status === 'Verified'
      ? 'Verified Organization'
      : status === 'Rejected'
        ? 'Verification Rejected'
        : status === 'Suspended'
          ? 'Workspace Suspended'
          : status === 'Needs More Information'
            ? 'Additional Evidence Requested'
            : 'Moderator Decision';

  const decisionStepDetail =
    status === 'Verified'
      ? 'Verified badge active on your public organization profile.'
      : status === 'Needs More Information'
        ? organization.verificationDecisionReason ||
          'Submit requested clarification and evidence below.'
        : status === 'Rejected'
          ? organization.verificationDecisionReason ||
            'Review the moderator reason and submit updated evidence.'
          : status === 'Suspended'
            ? organization.verificationDecisionReason ||
              'Workspace publishing is paused pending Trust & Safety review.'
            : 'Verification requires explicit moderator approval and is never automatic.';

  return [
    {
      id: 'registered',
      stepNumber: '01',
      title: 'Workspace Registered',
      detail: 'Organization identity created and isolated to its tenant record.',
      state: 'completed',
      recordedTimestamp: organization.createdAt || undefined,
    },
    {
      id: 'queued',
      stepNumber: '02',
      title: 'Evidence Queued',
      detail: submittedReached
        ? 'Verification details and proof of authority received.'
        : 'Submit proof of authority to enter the moderator queue.',
      state: !submittedReached
        ? 'current'
        : status === 'Pending Verification'
          ? 'current'
          : 'completed',
      recordedTimestamp:
        status === 'Pending Verification'
          ? organization.updatedAt || undefined
          : undefined,
    },
    {
      id: 'review',
      stepNumber: '03',
      title: 'Moderator Review',
      detail:
        status === 'Under Review'
          ? 'A moderator is checking your domain, registration, and authority.'
          : status === 'Needs More Information'
            ? 'Paused until requested clarification is submitted.'
            : reviewReached
              ? 'Domain and representative credentials reviewed.'
              : 'Moderators inspect official domain and authority proof.',
      state:
        status === 'Under Review'
          ? 'current'
          : status === 'Needs More Information'
            ? 'attention'
            : decided
              ? 'completed'
              : 'upcoming',
      recordedTimestamp:
        status === 'Under Review' || status === 'Needs More Information'
          ? organization.updatedAt || undefined
          : undefined,
    },
    {
      id: 'decision',
      stepNumber: '04',
      title: decisionStepTitle,
      detail: decisionStepDetail,
      state:
        status === 'Verified'
          ? 'completed'
          : status === 'Rejected' ||
              status === 'Suspended' ||
              status === 'Needs More Information'
            ? 'attention'
            : 'upcoming',
      recordedTimestamp:
        status === 'Verified'
          ? organization.verificationDate || organization.updatedAt || undefined
          : decided
            ? organization.updatedAt || undefined
            : undefined,
    },
  ];
}

export function filterOrganizationActivities(params: {
  activities: OrganizationActivityEvent[];
  organizationId: string;
  query?: string;
}): OrganizationActivityEvent[] {
  const { activities, organizationId, query = '' } = params;
  const scoped = filterRecordsByTenant(activities, organizationId);
  const q = query.trim().toLowerCase();
  if (!q) return scoped;
  return scoped.filter((act) =>
    `${act.title} ${act.details} ${act.actorEmail} ${act.actorRole} ${act.eventType}`
      .toLowerCase()
      .includes(q)
  );
}

export function getMemberInitials(displayName?: string, email?: string): string {
  const source = (displayName || email || 'TM').trim();
  const words = source.split(/[\s@._-]+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}
