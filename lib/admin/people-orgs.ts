/**
 * EligibleIQ Users & Organizations Client Helpers (D06.07)
 *
 * Client-safe types, canonical RBAC permission matrix derivation,
 * formatting helpers, and status labels operating exclusively over
 * authoritative server payloads. Never fabricates users, orgs, or roles.
 */

import {
  ADMIN_ROLE_DESCRIPTIONS,
  ADMIN_ROLE_LABELS,
  ROLE_PERMISSIONS_MAP,
  type AdminPermission,
  type AdminRole,
} from '@/lib/admin/admin-engine';
import type {
  AdminStudentLifecycleStatus,
  AuthorizedStudentDirectoryRecord,
} from '@/app/api/v1/admin/users/route';
import type {
  AuthorizedOrgDirectoryItem,
  AuthorizedOrgInspectorDetail,
} from '@/app/api/v1/admin/organizations/route';
import type {
  AccessHistoryCategory,
  UnifiedAccessHistoryEvent,
} from '@/app/api/v1/admin/access-history/route';
import type {
  DurableAdminRoleAuditRecord,
  DurableAdminRoleRecord,
} from '@/lib/backend/auth/admin-role-registry';

export type {
  AccessHistoryCategory,
  AdminStudentLifecycleStatus,
  AuthorizedOrgDirectoryItem,
  AuthorizedOrgInspectorDetail,
  AuthorizedStudentDirectoryRecord,
  DurableAdminRoleAuditRecord,
  DurableAdminRoleRecord,
  UnifiedAccessHistoryEvent,
};

export type PeopleOrgsTabId =
  | 'students'
  | 'organizations'
  | 'admins'
  | 'history';

export type DirectoryFeedStatus =
  | 'loading'
  | 'available'
  | 'unavailable'
  | 'storage_unavailable';

export interface DirectoryFeedState {
  status: DirectoryFeedStatus;
  message?: string;
}

export const CANONICAL_ADMIN_ROLE_ORDER: Array<Exclude<AdminRole, 'none'>> = [
  'super_admin',
  'admin',
  'moderator',
  'viewer',
];

export interface PermissionMatrixGroup {
  groupLabel: string;
  permissions: Array<{
    key: AdminPermission;
    label: string;
  }>;
}

/**
 * Human-readable permission matrix grouped directly from the canonical
 * `AdminPermission` union and resolved against `ROLE_PERMISSIONS_MAP`.
 */
export const ADMIN_PERMISSION_MATRIX_GROUPS: PermissionMatrixGroup[] = [
  {
    groupLabel: 'Workspace & Analytics',
    permissions: [
      { key: 'view_admin_dashboard', label: 'Access Admin Console' },
      { key: 'view_analytics', label: 'View Platform Analytics' },
      { key: 'view_audit_log', label: 'Inspect Audit History' },
    ],
  },
  {
    groupLabel: 'Opportunities & Moderation',
    permissions: [
      { key: 'view_opportunities_cms', label: 'View Opportunities CMS' },
      { key: 'create_opportunity', label: 'Create Opportunities' },
      { key: 'edit_opportunity', label: 'Edit Opportunities' },
      { key: 'submit_opportunity_for_review', label: 'Submit for Moderation' },
      { key: 'approve_reject_opportunity', label: 'Approve / Reject & Verify Orgs' },
      { key: 'publish_opportunity', label: 'Publish Live Listings' },
      { key: 'archive_expire_opportunity', label: 'Archive / Suspend & Expire' },
      { key: 'delete_opportunity', label: 'Delete Listings & Account Lifecycle' },
      { key: 'manage_moderation_flags', label: 'Resolve Student Reports' },
    ],
  },
  {
    groupLabel: 'Sources, Taxonomy & Governance',
    permissions: [
      { key: 'manage_sources', label: 'Manage Sources & Dead Letters' },
      { key: 'verify_source_url', label: 'Verify Source URLs' },
      { key: 'manage_taxonomy', label: 'Manage Programs, Exams & Taxonomy' },
      { key: 'view_users_and_roles', label: 'View People & Organizations Directory' },
      { key: 'manage_admin_roles', label: 'Assign & Revoke Admin Roles' },
      { key: 'manage_admin_settings', label: 'Manage Platform Security Settings' },
    ],
  },
];

export function roleHasCanonicalPermission(
  role: Exclude<AdminRole, 'none'>,
  permission: AdminPermission
): boolean {
  return (ROLE_PERMISSIONS_MAP[role] || []).includes(permission);
}

export function getCanonicalAdminRoleSummary(role: Exclude<AdminRole, 'none'>): {
  label: string;
  description: string;
  permissionCount: number;
} {
  return {
    label: ADMIN_ROLE_LABELS[role],
    description: ADMIN_ROLE_DESCRIPTIONS[role],
    permissionCount: (ROLE_PERMISSIONS_MAP[role] || []).length,
  };
}

export function formatPeopleTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Not recorded';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(parsed));
}

export function formatPeopleDateOnly(iso: string | null | undefined): string {
  if (!iso) return 'Not recorded';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
  }).format(new Date(parsed));
}

export function formatStudentLifecycleLabel(status: AdminStudentLifecycleStatus): string {
  switch (status) {
    case 'active':
      return 'Active';
    case 'restricted':
      return 'Restricted';
    case 'deletion_requested':
      return 'Deletion Requested';
    case 'deletion_blocked':
      return 'Deletion Blocked';
    case 'deletion_completed':
      return 'Deletion Completed';
    case 'unverified':
      return 'Unverified Email';
  }
}

export function formatAuthProviderLabel(providerId: string): string {
  switch (providerId) {
    case 'google.com':
      return 'Google';
    case 'password':
      return 'Email & Password';
    case 'phone':
      return 'Phone';
    default:
      return providerId;
  }
}

export function formatAccessHistoryCategoryLabel(category: AccessHistoryCategory): string {
  switch (category) {
    case 'admin_roles':
      return 'Admin Roles';
    case 'student_lifecycle':
      return 'Student Lifecycle';
    case 'org_lifecycle':
      return 'Organization Lifecycle';
    case 'org_memberships':
      return 'Organization Memberships';
  }
}

export function formatAccessHistoryActionLabel(action: string): string {
  return action
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatOrganizationRoleLabel(role: string): string {
  switch (role) {
    case 'organization_owner':
      return 'Organization Owner';
    case 'organization_admin':
      return 'Organization Admin';
    case 'opportunity_manager':
      return 'Opportunity Manager';
    case 'campaign_manager':
      return 'Campaign Manager';
    case 'analyst':
      return 'Analyst';
    case 'viewer':
      return 'Viewer';
    default:
      return role;
  }
}

export function countActiveSuperAdmins(roles: DurableAdminRoleRecord[]): number {
  return roles.filter((r) => r.status === 'active' && r.role === 'super_admin').length;
}

export function canDemoteOrRevokeAdminRecord(params: {
  actorUid: string;
  actorRole: AdminRole;
  target: DurableAdminRoleRecord;
  allRoles: DurableAdminRoleRecord[];
  proposedRole: AdminRole;
}): { allowed: boolean; reason?: string } {
  if (params.actorRole !== 'super_admin') {
    return {
      allowed: false,
      reason: 'Only an active Super Admin can assign, change, or revoke administrative roles.',
    };
  }
  if (params.actorUid === params.target.uid) {
    return {
      allowed: false,
      reason: 'Self-modification is blocked. Administrators cannot change or revoke their own role.',
    };
  }
  if (
    params.target.status === 'active' &&
    params.target.role === 'super_admin' &&
    params.proposedRole !== 'super_admin' &&
    countActiveSuperAdmins(params.allRoles) <= 1
  ) {
    return {
      allowed: false,
      reason: 'Last Super Admin protection: assign another active Super Admin before demoting or revoking this account.',
    };
  }
  return { allowed: true };
}
