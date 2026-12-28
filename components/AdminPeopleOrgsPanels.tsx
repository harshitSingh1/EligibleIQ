'use client';
import AdminStudentInsights from './AdminStudentInsights';

import React, { useState } from 'react';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Lock,
  Search,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import {
  ADMIN_ROLE_LABELS,
  type AdminActorIdentity,
  type AdminRole,
} from '@/lib/admin/admin-engine';
import {
  ADMIN_PERMISSION_MATRIX_GROUPS,
  CANONICAL_ADMIN_ROLE_ORDER,
  canDemoteOrRevokeAdminRecord,
  countActiveSuperAdmins,
  formatAccessHistoryActionLabel,
  formatAccessHistoryCategoryLabel,
  formatAuthProviderLabel,
  formatOrganizationRoleLabel,
  formatPeopleDateOnly,
  formatPeopleTimestamp,
  formatStudentLifecycleLabel,
  getCanonicalAdminRoleSummary,
  roleHasCanonicalPermission,
  type AccessHistoryCategory,
  type AdminStudentLifecycleStatus,
  type AuthorizedOrgDirectoryItem,
  type AuthorizedOrgInspectorDetail,
  type AuthorizedStudentDirectoryRecord,
  type DirectoryFeedState,
  type DurableAdminRoleRecord,
  type UnifiedAccessHistoryEvent,
} from '@/lib/admin/people-orgs';
import { isSafePublicHttpUrl } from '@/lib/catalogue/records';
import ExperienceState, { sanitizeUserFacingError } from './ExperienceState';
import styles from './AdminD06PeopleOrgs.module.css';

function DirectoryStateGate({
  feed,
  hasRecords = false,
  isOffline = false,
  isPermissionDenied = false,
  onRetry,
  storageTitle,
  unavailableTitle,
  children,
}: {
  feed: DirectoryFeedState;
  hasRecords?: boolean;
  isOffline?: boolean;
  isPermissionDenied?: boolean;
  onRetry?: () => void;
  storageTitle: string;
  unavailableTitle: string;
  children: React.ReactNode;
}) {
  if (feed.status === 'loading' && !hasRecords) {
    return (
      <ExperienceState
        kind="loading"
        variant="section"
        skeleton="table"
        skeletonCount={4}
        title="Loading authoritative records..."
        description="Retrieving bounded directory pages from verified server endpoints."
      />
    );
  }

  if (feed.status === 'storage_unavailable' && !hasRecords) {
    return (
      <ExperienceState
        kind="unavailable"
        variant="section"
        title={storageTitle}
        description={sanitizeUserFacingError(
          feed.message,
          'Authoritative server storage is not configured in this environment. No synthetic records are displayed.'
        )}
        onRetry={onRetry}
      />
    );
  }

  if (feed.status === 'unavailable' && !hasRecords) {
    return (
      <ExperienceState
        kind={isPermissionDenied ? 'permission-denied' : isOffline ? 'offline' : 'unavailable'}
        variant="section"
        title={isOffline ? 'You appear to be offline' : unavailableTitle}
        description={
          isOffline
            ? 'Reconnect to load authoritative server records.'
            : sanitizeUserFacingError(
                feed.message,
                'Unable to load authoritative records right now. Try refreshing.'
              )
        }
        onRetry={isPermissionDenied ? undefined : onRetry}
      />
    );
  }

  return <>{children}</>;
}

function getStudentStatusTone(status: AdminStudentLifecycleStatus): string {
  switch (status) {
    case 'active':
      return styles.statusBlue;
    case 'restricted':
    case 'deletion_blocked':
      return styles.statusCoral;
    case 'deletion_requested':
    case 'unverified':
      return styles.statusIris;
    default:
      return styles.statusMuted;
  }
}

function getOrgStatusTone(status: string): string {
  switch (status) {
    case 'Verified':
      return styles.statusBlue;
    case 'Suspended':
    case 'Rejected':
      return styles.statusCoral;
    case 'Pending Verification':
    case 'Under Review':
    case 'Verification Needs Attention':
    case 'Needs More Information':
      return styles.statusIris;
    default:
      return styles.statusMuted;
  }
}

/* ============================================================================
   1. STUDENT ACCOUNTS PANEL
   ============================================================================ */

export function StudentDirectoryPanel({
  actor,getToken,
  feed,
  users,
  searchQuery,
  onSearchQueryChange,
  onSubmitSearch,
  statusFilter,
  onStatusFilterChange,
  pageIndex,
  hasMore,
  lookupMode,
  onPrevPage,
  onNextPage,
  authProviderAvailable,
  canManageLifecycle,
  busyActionUid,
  isOffline = false,
  hasActiveFilters = false,
  onRetry,
  onResetFilters,
  onExecuteLifecycleAction,
}: {
  actor: AdminActorIdentity;
  getToken:()=>Promise<string>;
  feed: DirectoryFeedState;
  users: AuthorizedStudentDirectoryRecord[];
  searchQuery: string;
  onSearchQueryChange: (val: string) => void;
  onSubmitSearch: () => void;
  statusFilter: 'all' | AdminStudentLifecycleStatus;
  onStatusFilterChange: (val: 'all' | AdminStudentLifecycleStatus) => void;
  pageIndex: number;
  hasMore: boolean;
  lookupMode: string;
  onPrevPage: () => void;
  onNextPage: () => void;
  authProviderAvailable: boolean;
  canManageLifecycle: boolean;
  busyActionUid: string | null;
  isOffline?: boolean;
  hasActiveFilters?: boolean;
  onRetry?: () => void;
  onResetFilters?: () => void;
  onExecuteLifecycleAction: (payload: {
    action: 'restrict_account' | 'restore_account' | 'review_deletion_request';
    targetUid: string;
    reason: string;
    deletionResolution?: 'reevaluate_blockers' | 'mark_blocked' | 'dismiss_request';
  }) => Promise<boolean>;
}) {
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<
    'restrict_account' | 'restore_account' | 'review_deletion_request' | null
  >(null);
  const [deletionResolution, setDeletionResolution] = useState<
    'reevaluate_blockers' | 'mark_blocked' | 'dismiss_request'
  >('reevaluate_blockers');
  const [actionReason, setActionReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);

  const selected =
    users.find((u) => u.uid === selectedUid) || (users.length > 0 ? users[0] : null);

  const resetActionDrawer = () => {
    setPendingAction(null);
    setActionReason('');
    setConfirmed(false);
    setDeletionResolution('reevaluate_blockers');
  };

  const handleSelectStudent = (uid: string) => {
    setSelectedUid(uid);
    resetActionDrawer();
  };

  const handleConfirmAction = async () => {
    if (
      !selected ||
      !pendingAction ||
      !confirmed ||
      actionReason.trim().length < 8 ||
      busyActionUid === selected.uid
    ) {
      return;
    }
    const ok = await onExecuteLifecycleAction({
      action: pendingAction,
      targetUid: selected.uid,
      reason: actionReason.trim(),
      ...(pendingAction === 'review_deletion_request' ? { deletionResolution } : {}),
    });
    if (ok) {
      resetActionDrawer();
    }
  };

  return (
    <>
      <div className={styles.noticeStrip}>
        <span>
          <strong>Privacy Boundary:</strong> Only authorized operational metadata is loaded
          through bounded server pages. Student passwords, auth tokens, private notes, saved
          opportunities, personal applications, and academic documents are never
          accessible here, and account impersonation is disabled.
        </span>
      </div>

      <form
        className={styles.filterToolbar}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmitSearch();
        }}
      >
        <div className={styles.searchWrap}>
          <Search className={`w-4 h-4 ${styles.searchIcon}`} />
          <input
            type="search"
            className={`${styles.textInput} ${styles.searchField}`}
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder="Lookup exact verified email, Firebase UID, or filter current page..."
            aria-label="Search student accounts"
          />
        </div>

        <select
          className={styles.selectInput}
          value={statusFilter}
          onChange={(e) =>
            onStatusFilterChange(e.target.value as 'all' | AdminStudentLifecycleStatus)
          }
          aria-label="Filter student accounts by lifecycle status"
        >
          <option value="all">All Lifecycle States</option>
          <option value="active">Active</option>
          <option value="restricted">Restricted</option>
          <option value="deletion_requested">Deletion Requested</option>
          <option value="deletion_blocked">Deletion Blocked</option>
          <option value="unverified">Unverified Email</option>
        </select>

        <button type="submit" className={styles.btnSecondary}>
          Query Directory
        </button>
      </form>

      <DirectoryStateGate
        feed={feed}
        hasRecords={users.length > 0}
        isOffline={isOffline}
        onRetry={onRetry}
        storageTitle="Student directory storage is not configured"
        unavailableTitle="Student account directory is temporarily unavailable"
      >
        {users.length === 0 ? (
          <ExperienceState
            kind={hasActiveFilters ? 'no-search-results' : 'empty'}
            variant="section"
            title={
              hasActiveFilters
                ? 'No matching student accounts on this page'
                : 'No student accounts recorded yet'
            }
            description={
              hasActiveFilters
                ? 'Try searching by exact verified email or Firebase UID, or reset the lifecycle filter.'
                : 'Registered student accounts will appear here from authoritative directory records.'
            }
            onSecondaryAction={hasActiveFilters && onResetFilters ? onResetFilters : undefined}
            secondaryActionLabel={hasActiveFilters && onResetFilters ? 'Reset filters' : undefined}
          />
        ) : (
          <div className={styles.masterDetailGrid}>
            <div className={styles.directoryPane}>
              {users.map((student) => {
                const isSelected = selected?.uid === student.uid;
                return (
                  <button
                    key={student.uid}
                    type="button"
                    className={`${styles.directoryRow} ${
                      isSelected ? styles.directoryRowSelected : ''
                    }`}
                    onClick={() => handleSelectStudent(student.uid)}
                  >
                    <div className={styles.rowPrimary}>
                      <span className={styles.rowTitle}>{student.displayName}</span>
                      <div className={styles.metaLine}>
                        <span>{student.email || 'Email unavailable'}</span>
                        <span className={styles.metaSep} aria-hidden="true">
                          ·
                        </span>
                        <span className={styles.monoId}>{student.uid.slice(0, 14)}</span>
                        <span className={styles.metaSep} aria-hidden="true">
                          ·
                        </span>
                        <span>Joined {formatPeopleDateOnly(student.registeredAt)}</span>
                      </div>
                    </div>

                    <span
                      className={`${styles.statusText} ${getStudentStatusTone(
                        student.lifecycleStatus
                      )}`}
                    >
                      {formatStudentLifecycleLabel(student.lifecycleStatus)}
                    </span>
                  </button>
                );
              })}

              <div className={styles.paginationFooter}>
                <span>
                  Page {pageIndex + 1} · {users.length} account{users.length === 1 ? '' : 's'} shown
                  {lookupMode ? ` (${lookupMode.replace(/_/g, ' ')})` : ''}
                </span>
                <div className={styles.paginationControls}>
                  <button
                    type="button"
                    className={styles.btnGhost}
                    disabled={pageIndex === 0}
                    onClick={onPrevPage}
                  >
                    <ChevronLeft className="w-4 h-4" />
                    Previous
                  </button>
                  <button
                    type="button"
                    className={styles.btnGhost}
                    disabled={!hasMore}
                    onClick={onNextPage}
                  >
                    Next
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {selected && (
              <aside className={styles.inspectorPane} aria-label="Student account inspector">
                <div className={styles.inspectorHeader}>
                  <div>
                    <h3 className={styles.inspectorTitle}>{selected.displayName}</h3>
                    <div className={styles.metaLine}>
                      <span className={styles.monoId}>{selected.uid}</span>
                    </div>
                  </div>
                  <span
                    className={`${styles.statusText} ${getStudentStatusTone(
                      selected.lifecycleStatus
                    )}`}
                  >
                    {formatStudentLifecycleLabel(selected.lifecycleStatus)}
                  </span>
                </div>

                <AdminStudentInsights key={selected.uid} uid={selected.uid} getToken={getToken}/>
                <div className={styles.inspectorSection}>
                  <h4 className={styles.sectionHeading}>Operational Identity</h4>
                  <div className={styles.detailGrid}>
                    <div className={styles.detailField}>
                      <span className={styles.detailLabel}>Email Address</span>
                      <span className={styles.detailValue}>
                        {selected.email || 'Not recorded'}
                      </span>
                    </div>
                    <div className={styles.detailField}>
                      <span className={styles.detailLabel}>Email Verification</span>
                      <span className={styles.detailValue}>
                        {selected.emailVerified ? 'Verified' : 'Unverified'}
                      </span>
                    </div>
                    <div className={styles.detailField}>
                      <span className={styles.detailLabel}>Registered</span>
                      <span className={styles.detailValue}>
                        {formatPeopleTimestamp(selected.registeredAt)}
                      </span>
                    </div>
                    <div className={styles.detailField}>
                      <span className={styles.detailLabel}>Last Sign-In</span>
                      <span className={styles.detailValue}>
                        {formatPeopleTimestamp(selected.lastSignInAt)}
                      </span>
                    </div>
                    <div className={styles.detailField}>
                      <span className={styles.detailLabel}>Sign-In Providers</span>
                      <span className={styles.detailValue}>
                        {selected.authProviders.length > 0
                          ? selected.authProviders.map(formatAuthProviderLabel).join(', ')
                          : 'Not reported'}
                      </span>
                    </div>
                    <div className={styles.detailField}>
                      <span className={styles.detailLabel}>Role &amp; Org Links</span>
                      <span className={styles.detailValue}>
                        {selected.activeAdminRole
                          ? `Admin (${ADMIN_ROLE_LABELS[selected.activeAdminRole as AdminRole] || selected.activeAdminRole})`
                          : 'Standard account'}
                        {selected.organizationMembershipCount !== null
                          ? ` · ${selected.organizationMembershipCount} org${
                              selected.organizationMembershipCount === 1 ? '' : 's'
                            }`
                          : ''}
                      </span>
                    </div>
                  </div>
                </div>

                {selected.restrictionReason && (
                  <div className={styles.inspectorSection}>
                    <h4 className={styles.sectionHeading}>Active Restriction Details</h4>
                    <div className={`${styles.noticeStrip} ${styles.noticeCoral}`}>
                      <div>
                        <div>{selected.restrictionReason}</div>
                        <div className={styles.metaLine}>
                          <span>By: {selected.restrictedByEmail || 'Admin'}</span>
                          <span className={styles.metaSep}>·</span>
                          <span>At: {formatPeopleTimestamp(selected.restrictedAt)}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {selected.deletionRequest && (
                  <div className={styles.inspectorSection}>
                    <h4 className={styles.sectionHeading}>Deletion Request Record</h4>
                    <div className={styles.detailGrid}>
                      <div className={styles.detailField}>
                        <span className={styles.detailLabel}>Request Status</span>
                        <span className={styles.detailValue}>
                          {selected.deletionRequest.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className={styles.detailField}>
                        <span className={styles.detailLabel}>Requested</span>
                        <span className={styles.detailValue}>
                          {formatPeopleTimestamp(selected.deletionRequest.requestedAt)}
                        </span>
                      </div>
                    </div>
                    {selected.deletionRequest.blockingReason && (
                      <div className={`${styles.noticeStrip} ${styles.noticeCoral}`}>
                        <span>{selected.deletionRequest.blockingReason}</span>
                      </div>
                    )}
                  </div>
                )}

                <div className={styles.inspectorSection}>
                  <h4 className={styles.sectionHeading}>Authorized Lifecycle Controls</h4>
                  {!canManageLifecycle ? (
                    <div className={styles.metaLine}>
                      <Lock className="w-3.5 h-3.5" />
                      <span>
                        Read-only directory view. Lifecycle mutations require Admin or Super
                        Admin permissions.
                      </span>
                    </div>
                  ) : selected.uid === actor.uid ? (
                    <div className={styles.metaLine}>
                      <Lock className="w-3.5 h-3.5" />
                      <span>Self-restriction and self-deletion controls are disabled here.</span>
                    </div>
                  ) : selected.activeAdminRole === 'super_admin' ? (
                    <div className={styles.metaLine}>
                      <Lock className="w-3.5 h-3.5" />
                      <span>
                        Active Super Admin accounts are protected. Revoke the role in
                        Administrative Accounts first.
                      </span>
                    </div>
                  ) : (
                    <>
                      <div className={styles.actionRow}>
                        {!selected.disabled ? (
                          <button
                            type="button"
                            className={styles.btnCoral}
                            disabled={!authProviderAvailable || busyActionUid === selected.uid}
                            onClick={() => {
                              setPendingAction('restrict_account');
                              setConfirmed(false);
                              setActionReason('');
                            }}
                          >
                            Restrict Account
                          </button>
                        ) : (
                          <button
                            type="button"
                            className={styles.btnBlue}
                            disabled={!authProviderAvailable || busyActionUid === selected.uid}
                            onClick={() => {
                              setPendingAction('restore_account');
                              setConfirmed(false);
                              setActionReason('');
                            }}
                          >
                            Restore Account
                          </button>
                        )}

                        {selected.deletionRequest &&
                          selected.deletionRequest.status !== 'completed' && (
                            <button
                              type="button"
                              className={styles.btnSecondary}
                              disabled={busyActionUid === selected.uid}
                              onClick={() => {
                                setPendingAction('review_deletion_request');
                                setConfirmed(false);
                                setActionReason('');
                              }}
                            >
                              Review Deletion Request
                            </button>
                          )}
                      </div>

                      {!authProviderAvailable && (
                        <p className={styles.historyReason}>
                          Firebase Auth admin provider is unavailable in this environment, so
                          restriction and restoration actions are disabled.
                        </p>
                      )}

                      {pendingAction && (
                        <div className={styles.confirmBox}>
                          <strong>
                            {pendingAction === 'restrict_account'
                              ? 'Confirm Account Restriction'
                              : pendingAction === 'restore_account'
                                ? 'Confirm Account Restoration'
                                : 'Review Account Deletion Request'}
                          </strong>
                          <p className={styles.historyReason}>
                            {pendingAction === 'restrict_account'
                              ? 'Disables Firebase Auth sign-in, revokes active refresh tokens, and writes an immutable audit log.'
                              : pendingAction === 'restore_account'
                                ? 'Re-enables Firebase Auth sign-in and clears active operational restriction metadata.'
                                : 'Re-evaluates Last Super Admin and Sole Organization Owner blockers and records an audited review state without executing unverified destructive purge.'}
                          </p>

                          {pendingAction === 'review_deletion_request' && (
                            <select
                              className={styles.selectInput}
                              value={deletionResolution}
                              onChange={(e) =>
                                setDeletionResolution(
                                  e.target.value as
                                    | 'reevaluate_blockers'
                                    | 'mark_blocked'
                                    | 'dismiss_request'
                                )
                              }
                              aria-label="Deletion request review action"
                            >
                              <option value="reevaluate_blockers">
                                Re-evaluate Ownership Blockers
                              </option>
                              <option value="mark_blocked">Mark Request Blocked</option>
                              <option value="dismiss_request">Dismiss Request</option>
                            </select>
                          )}

                          <textarea
                            className={styles.textareaInput}
                            value={actionReason}
                            onChange={(e) => setActionReason(e.target.value)}
                            placeholder="Enter operational reason for the audit log (minimum 8 characters)..."
                            aria-label="Operational audit reason"
                          />

                          <label className={styles.checkboxRow}>
                            <input
                              type="checkbox"
                              checked={confirmed}
                              onChange={(e) => setConfirmed(e.target.checked)}
                            />
                            <span>
                              I confirm this audited lifecycle action for account{' '}
                              <span className={styles.monoId}>{selected.uid}</span>.
                            </span>
                          </label>

                          <div className={styles.actionRow}>
                            <button
                              type="button"
                              className={
                                pendingAction === 'restrict_account'
                                  ? styles.btnCoral
                                  : styles.btnPrimary
                              }
                              disabled={
                                !confirmed ||
                                actionReason.trim().length < 8 ||
                                busyActionUid === selected.uid
                              }
                              onClick={() => void handleConfirmAction()}
                            >
                              {busyActionUid === selected.uid ? 'Saving...' : 'Confirm & Record'}
                            </button>
                            <button
                              type="button"
                              className={styles.btnGhost}
                              onClick={resetActionDrawer}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </aside>
            )}
          </div>
        )}
      </DirectoryStateGate>
    </>
  );
}

/* ============================================================================
   2. ORGANIZATIONS DIRECTORY & INSPECTOR PANEL
   ============================================================================ */

export function OrganizationDirectoryPanel({
  feed,
  organizations,
  searchQuery,
  onSearchQueryChange,
  onSubmitSearch,
  verificationFilter,
  onVerificationFilterChange,
  lifecycleFilter,
  onLifecycleFilterChange,
  pageIndex,
  hasMore,
  onPrevPage,
  onNextPage,
  selectedOrgId,
  onSelectOrg,
  inspectorDetail,
  inspectorLoading,
  inspectorError,
  canManageLifecycle,
  busyOrgId,
  isOffline = false,
  hasActiveFilters = false,
  onRetry,
  onRetryInspector,
  onResetFilters,
  onExecuteOrgLifecycle,
  onOpenVerificationWorkspace,
}: {
  feed: DirectoryFeedState;
  organizations: AuthorizedOrgDirectoryItem[];
  searchQuery: string;
  onSearchQueryChange: (val: string) => void;
  onSubmitSearch: () => void;
  verificationFilter: string;
  onVerificationFilterChange: (val: string) => void;
  lifecycleFilter: string;
  onLifecycleFilterChange: (val: string) => void;
  pageIndex: number;
  hasMore: boolean;
  onPrevPage: () => void;
  onNextPage: () => void;
  selectedOrgId: string | null;
  onSelectOrg: (orgId: string) => void;
  inspectorDetail: AuthorizedOrgInspectorDetail | null;
  inspectorLoading: boolean;
  inspectorError: string | null;
  canManageLifecycle: boolean;
  busyOrgId: string | null;
  isOffline?: boolean;
  hasActiveFilters?: boolean;
  onRetry?: () => void;
  onRetryInspector?: () => void;
  onResetFilters?: () => void;
  onExecuteOrgLifecycle: (payload: {
    action: 'suspend_organization' | 'archive_organization' | 'restore_to_review';
    organizationId: string;
    reason: string;
  }) => Promise<boolean>;
  onOpenVerificationWorkspace: () => void;
}) {
  const [pendingAction, setPendingAction] = useState<
    'suspend_organization' | 'archive_organization' | 'restore_to_review' | null
  >(null);
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);

  const resetDrawer = () => {
    setPendingAction(null);
    setReason('');
    setConfirmed(false);
  };

  const handleConfirm = async () => {
    if (
      !inspectorDetail ||
      !pendingAction ||
      !confirmed ||
      reason.trim().length < 10 ||
      busyOrgId === inspectorDetail.organization.id
    ) {
      return;
    }
    const ok = await onExecuteOrgLifecycle({
      action: pendingAction,
      organizationId: inspectorDetail.organization.id,
      reason: reason.trim(),
    });
    if (ok) resetDrawer();
  };

  return (
    <>
      <form
        className={styles.filterToolbar}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmitSearch();
        }}
      >
        <div className={styles.searchWrap}>
          <Search className={`w-4 h-4 ${styles.searchIcon}`} />
          <input
            type="search"
            className={`${styles.textInput} ${styles.searchField}`}
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder="Search organizations by name, domain, slug, type, or city..."
            aria-label="Search organizations"
          />
        </div>

        <select
          className={styles.selectInput}
          value={verificationFilter}
          onChange={(e) => onVerificationFilterChange(e.target.value)}
          aria-label="Filter organizations by verification status"
        >
          <option value="all">All Verification States</option>
          <option value="Verified">Verified</option>
          <option value="Pending Verification">Pending Verification</option>
          <option value="Under Review">Under Review</option>
          <option value="Needs More Information">Needs More Information</option>
          <option value="Not Submitted">Not Submitted</option>
          <option value="Rejected">Rejected</option>
          <option value="Suspended">Suspended</option>
        </select>

        <select
          className={styles.selectInput}
          value={lifecycleFilter}
          onChange={(e) => onLifecycleFilterChange(e.target.value)}
          aria-label="Filter organizations by lifecycle status"
        >
          <option value="all">All Account Lifecycles</option>
          <option value="Verified">Verified</option>
          <option value="Pending Verification">Pending Verification</option>
          <option value="Verification Needs Attention">Needs Attention</option>
          <option value="Draft">Draft</option>
          <option value="Suspended">Suspended</option>
          <option value="Archived">Archived</option>
          <option value="Rejected">Rejected</option>
        </select>

        <button type="submit" className={styles.btnSecondary}>
          Apply Filters
        </button>
      </form>

      <DirectoryStateGate
        feed={feed}
        hasRecords={organizations.length > 0}
        isOffline={isOffline}
        onRetry={onRetry}
        storageTitle="Organization directory storage is not configured"
        unavailableTitle="Organization directory is temporarily unavailable"
      >
        {organizations.length === 0 ? (
          <ExperienceState
            kind={hasActiveFilters ? 'no-search-results' : 'empty'}
            variant="section"
            title={
              hasActiveFilters
                ? 'No matching organizations found'
                : 'No organizations registered yet'
            }
            description={
              hasActiveFilters
                ? 'Adjust filters or search terms to broaden your organization query.'
                : 'Registered partner organizations will appear here from authoritative Firestore records.'
            }
            onSecondaryAction={hasActiveFilters && onResetFilters ? onResetFilters : undefined}
            secondaryActionLabel={hasActiveFilters && onResetFilters ? 'Reset filters' : undefined}
          />
        ) : (
          <div className={styles.masterDetailGrid}>
            <div className={styles.directoryPane}>
              {organizations.map((org) => {
                const isSelected = selectedOrgId === org.id;
                return (
                  <button
                    key={org.id}
                    type="button"
                    className={`${styles.directoryRow} ${
                      isSelected ? styles.directoryRowSelected : ''
                    }`}
                    onClick={() => {
                      resetDrawer();
                      onSelectOrg(org.id);
                    }}
                  >
                    <div className={styles.rowPrimary}>
                      <span className={styles.rowTitle}>{org.displayName}</span>
                      <div className={styles.metaLine}>
                        <span>{org.organizationType}</span>
                        <span className={styles.metaSep}>·</span>
                        <span>{org.metrics.activeMemberCount} members</span>
                        <span className={styles.metaSep}>·</span>
                        <span>{org.metrics.publishedListingCount} live</span>
                        <span className={styles.metaSep}>·</span>
                        <span>{org.metrics.pendingSubmissionCount} pending</span>
                        <span className={styles.metaSep}>·</span>
                        <span>{org.metrics.campaignCount} campaigns</span>
                      </div>
                    </div>

                    <div className={styles.rowPrimary}>
                      <span
                        className={`${styles.statusText} ${getOrgStatusTone(
                          org.verificationStatus
                        )}`}
                      >
                        {org.verificationStatus}
                      </span>
                      <span className={styles.metaLine}>{org.organizationStatus}</span>
                    </div>
                  </button>
                );
              })}

              <div className={styles.paginationFooter}>
                <span>
                  Page {pageIndex + 1} · {organizations.length} organization
                  {organizations.length === 1 ? '' : 's'} shown
                </span>
                <div className={styles.paginationControls}>
                  <button
                    type="button"
                    className={styles.btnGhost}
                    disabled={pageIndex === 0}
                    onClick={onPrevPage}
                  >
                    <ChevronLeft className="w-4 h-4" />
                    Previous
                  </button>
                  <button
                    type="button"
                    className={styles.btnGhost}
                    disabled={!hasMore}
                    onClick={onNextPage}
                  >
                    Next
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            <aside className={styles.inspectorPane} aria-label="Organization inspector">
              {inspectorLoading ? (
                <ExperienceState
                  kind="loading"
                  variant="inline"
                  skeleton="detail"
                  skeletonCount={2}
                  title="Loading organization details..."
                  description="Retrieving memberships, listings, and campaigns."
                />
              ) : inspectorError ? (
                <ExperienceState
                  kind={isOffline ? 'offline' : 'unavailable'}
                  variant="inline"
                  title={isOffline ? 'Offline connection' : 'Organization details unavailable'}
                  description={
                    isOffline
                      ? 'Reconnect to inspect this organization profile.'
                      : sanitizeUserFacingError(
                          inspectorError,
                          'Unable to load authorized details for this organization.'
                        )
                  }
                  onRetry={onRetryInspector}
                />
              ) : !inspectorDetail ? (
                <ExperienceState
                  kind="empty"
                  variant="section"
                  compact
                  title="Select an organization"
                  description="Inspect public identity, active memberships, listings, campaigns, and authorized lifecycle controls."
                />
              ) : (
                <>
                  <div className={styles.inspectorHeader}>
                    <div>
                      <h3 className={styles.inspectorTitle}>
                        {inspectorDetail.organization.displayName}
                      </h3>
                      <div className={styles.metaLine}>
                        <span>{inspectorDetail.organization.organizationType}</span>
                        <span className={styles.metaSep}>·</span>
                        <span className={styles.monoId}>{inspectorDetail.organization.id}</span>
                      </div>
                    </div>
                    <span
                      className={`${styles.statusText} ${getOrgStatusTone(
                        inspectorDetail.organization.verificationStatus
                      )}`}
                    >
                      {inspectorDetail.organization.verificationStatus}
                    </span>
                  </div>

                  {/* Public Identity & Verification Link */}
                  <div className={styles.inspectorSection}>
                    <div className={styles.historyTop}>
                      <h4 className={styles.sectionHeading}>Public Identity &amp; Verification</h4>
                      <button
                        type="button"
                        className={styles.btnBlue}
                        onClick={onOpenVerificationWorkspace}
                      >
                        Open Verification Queue
                        <ArrowUpRight className="w-4 h-4" />
                      </button>
                    </div>

                    <div className={styles.detailGrid}>
                      <div className={styles.detailField}>
                        <span className={styles.detailLabel}>Legal Name</span>
                        <span className={styles.detailValue}>
                          {inspectorDetail.organization.legalName || 'Not recorded'}
                        </span>
                      </div>
                      <div className={styles.detailField}>
                        <span className={styles.detailLabel}>Account Lifecycle</span>
                        <span className={styles.detailValue}>
                          {inspectorDetail.organization.organizationStatus}
                        </span>
                      </div>
                      <div className={styles.detailField}>
                        <span className={styles.detailLabel}>Official Domain</span>
                        <span className={styles.detailValue}>
                          {inspectorDetail.organization.officialDomain || 'Not recorded'}
                        </span>
                      </div>
                      <div className={styles.detailField}>
                        <span className={styles.detailLabel}>Location</span>
                        <span className={styles.detailValue}>
                          {[
                            inspectorDetail.organization.city,
                            inspectorDetail.organization.stateRegion,
                            inspectorDetail.organization.country,
                          ]
                            .filter(Boolean)
                            .join(', ') || 'Not recorded'}
                        </span>
                      </div>
                      <div className={styles.detailField}>
                        <span className={styles.detailLabel}>Representative Summary</span>
                        <span className={styles.detailValue}>
                          {inspectorDetail.organization.representativeSummary.name
                            ? `${inspectorDetail.organization.representativeSummary.name}${
                                inspectorDetail.organization.representativeSummary.roleTitle
                                  ? ` (${inspectorDetail.organization.representativeSummary.roleTitle})`
                                  : ''
                              }`
                            : 'Not recorded'}
                        </span>
                      </div>
                      <div className={styles.detailField}>
                        <span className={styles.detailLabel}>Public Website</span>
                        <span className={styles.detailValue}>
                          {isSafePublicHttpUrl(inspectorDetail.organization.officialWebsite) ? (
                            <a
                              href={inspectorDetail.organization.officialWebsite}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={styles.externalLink}
                            >
                              Visit Website
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          ) : (
                            'Not provided'
                          )}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Authorized Membership Inspection */}
                  <div className={styles.inspectorSection}>
                    <div className={styles.historyTop}>
                      <h4 className={styles.sectionHeading}>
                        Authorized Memberships ({inspectorDetail.memberships.length})
                      </h4>
                      <span className={styles.metaLine}>
                        {inspectorDetail.organization.metrics.activeOwnerCount} active owner
                        {inspectorDetail.organization.metrics.activeOwnerCount === 1 ? '' : 's'} ·{' '}
                        {inspectorDetail.pendingInvitationCount} pending invite
                        {inspectorDetail.pendingInvitationCount === 1 ? '' : 's'}
                      </span>
                    </div>

                    {inspectorDetail.lastOwnerProtected && (
                      <div className={styles.metaLine}>
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>
                          Last-owner protection active: sole organization owner cannot be removed
                          without ownership transfer.
                        </span>
                      </div>
                    )}

                    {inspectorDetail.memberships.length === 0 ? (
                      <p className={styles.historyReason}>
                        No membership documents recorded for this tenant.
                      </p>
                    ) : (
                      <div className={styles.compactList}>
                        {inspectorDetail.memberships.map((m) => (
                          <div key={m.id} className={styles.compactListItem}>
                            <div className={styles.rowPrimary}>
                              <span className={styles.detailValue}>
                                {m.displayName || m.email || m.uid}
                              </span>
                              <span className={styles.metaLine}>
                                {m.email || m.uid} · {formatOrganizationRoleLabel(m.role)}
                              </span>
                            </div>
                            <span
                              className={`${styles.statusText} ${
                                m.status === 'active' ? styles.statusBlue : styles.statusMuted
                              }`}
                            >
                              {m.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Listings, Submissions & Campaigns Summary */}
                  <div className={styles.inspectorSection}>
                    <h4 className={styles.sectionHeading}>Catalogue &amp; Campaign Summary</h4>
                    <div className={styles.detailGrid}>
                      <div className={styles.detailField}>
                        <span className={styles.detailLabel}>Published Listings</span>
                        <span className={styles.detailValue}>
                          {inspectorDetail.publishedListings.length}
                        </span>
                      </div>
                      <div className={styles.detailField}>
                        <span className={styles.detailLabel}>Pending / Draft Submissions</span>
                        <span className={styles.detailValue}>
                          {inspectorDetail.pendingSubmissions.length}
                        </span>
                      </div>
                      <div className={styles.detailField}>
                        <span className={styles.detailLabel}>Total Campaigns</span>
                        <span className={styles.detailValue}>
                          {inspectorDetail.campaigns.length} (
                          {inspectorDetail.organization.metrics.publishedCampaignCount} published)
                        </span>
                      </div>
                      <div className={styles.detailField}>
                        <span className={styles.detailLabel}>Verified Timestamp</span>
                        <span className={styles.detailValue}>
                          {formatPeopleDateOnly(inspectorDetail.organization.verifiedAt)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Authorized Organization Lifecycle Controls */}
                  <div className={styles.inspectorSection}>
                    <h4 className={styles.sectionHeading}>Organization Lifecycle Controls</h4>
                    {!canManageLifecycle ? (
                      <div className={styles.metaLine}>
                        <Lock className="w-3.5 h-3.5" />
                        <span>
                          Read-only view. Organization lifecycle changes require Admin or Super
                          Admin authorization.
                        </span>
                      </div>
                    ) : (
                      <>
                        <div className={styles.actionRow}>
                          {inspectorDetail.organization.organizationStatus !== 'Suspended' && (
                            <button
                              type="button"
                              className={styles.btnCoral}
                              disabled={busyOrgId === inspectorDetail.organization.id}
                              onClick={() => {
                                setPendingAction('suspend_organization');
                                setReason('');
                                setConfirmed(false);
                              }}
                            >
                              Suspend Organization
                            </button>
                          )}

                          {inspectorDetail.organization.organizationStatus !== 'Archived' && (
                            <button
                              type="button"
                              className={styles.btnSecondary}
                              disabled={busyOrgId === inspectorDetail.organization.id}
                              onClick={() => {
                                setPendingAction('archive_organization');
                                setReason('');
                                setConfirmed(false);
                              }}
                            >
                              Archive Organization
                            </button>
                          )}

                          {(inspectorDetail.organization.organizationStatus === 'Suspended' ||
                            inspectorDetail.organization.organizationStatus === 'Archived') && (
                            <button
                              type="button"
                              className={styles.btnBlue}
                              disabled={busyOrgId === inspectorDetail.organization.id}
                              onClick={() => {
                                setPendingAction('restore_to_review');
                                setReason('');
                                setConfirmed(false);
                              }}
                            >
                              Restore for Re-Verification
                            </button>
                          )}
                        </div>

                        {pendingAction && (
                          <div className={styles.confirmBox}>
                            <strong>
                              {pendingAction === 'suspend_organization'
                                ? 'Confirm Organization Suspension'
                                : pendingAction === 'archive_organization'
                                  ? 'Confirm Organization Archival'
                                  : 'Confirm Restoration for Moderator Re-Verification'}
                            </strong>
                            <p className={styles.historyReason}>
                              {pendingAction === 'restore_to_review'
                                ? 'Moves this organization to Verification Needs Attention so moderators can re-verify representative authority in the Organization Verification queue. Never grants Verified status automatically.'
                                : 'Removes any public verified profile projection, pauses tenant writes, and records immutable admin and organization audit events.'}
                            </p>
                            <textarea
                              className={styles.textareaInput}
                              value={reason}
                              onChange={(e) => setReason(e.target.value)}
                              placeholder="Enter governance reason for the audit trail (minimum 10 characters)..."
                              aria-label="Organization lifecycle reason"
                            />
                            <label className={styles.checkboxRow}>
                              <input
                                type="checkbox"
                                checked={confirmed}
                                onChange={(e) => setConfirmed(e.target.checked)}
                              />
                              <span>
                                I confirm this lifecycle update for{' '}
                                <strong>{inspectorDetail.organization.displayName}</strong>.
                              </span>
                            </label>
                            <div className={styles.actionRow}>
                              <button
                                type="button"
                                className={
                                  pendingAction === 'suspend_organization'
                                    ? styles.btnCoral
                                    : styles.btnPrimary
                                }
                                disabled={
                                  !confirmed ||
                                  reason.trim().length < 10 ||
                                  busyOrgId === inspectorDetail.organization.id
                                }
                                onClick={() => void handleConfirm()}
                              >
                                {busyOrgId === inspectorDetail.organization.id
                                  ? 'Updating...'
                                  : 'Confirm & Apply'}
                              </button>
                              <button
                                type="button"
                                className={styles.btnGhost}
                                onClick={resetDrawer}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </>
              )}
            </aside>
          </div>
        )}
      </DirectoryStateGate>
    </>
  );
}

/* ============================================================================
   3. ADMINISTRATIVE ACCOUNTS & PERMISSION MATRIX PANEL
   ============================================================================ */

export function AdminAccountsPanel({
  actor,
  feed,
  backendName,
  roles,
  canManageAdminRoles,
  busyMutation,
  isOffline = false,
  onRetry,
  onMutateRole,
}: {
  actor: AdminActorIdentity;
  feed: DirectoryFeedState;
  backendName: string | null;
  roles: DurableAdminRoleRecord[];
  canManageAdminRoles: boolean;
  busyMutation: boolean;
  isOffline?: boolean;
  onRetry?: () => void;
  onMutateRole: (payload: {
    targetUid: string;
    targetEmail: string;
    targetDisplayName?: string;
    newRole: AdminRole;
    reason: string;
  }) => Promise<boolean>;
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'revoked'>('all');
  const [showMatrix, setShowMatrix] = useState(false);
  const [selectedUid, setSelectedUid] = useState<string | null>(null);

  // Assign new role form state
  const [showAssignForm, setShowAssignForm] = useState(false);
  const [assignUid, setAssignUid] = useState('');
  const [assignEmail, setAssignEmail] = useState('');
  const [assignName, setAssignName] = useState('');
  const [assignRole, setAssignRole] = useState<Exclude<AdminRole, 'none'>>('moderator');
  const [assignReason, setAssignReason] = useState('');
  const [assignConfirmed, setAssignConfirmed] = useState(false);

  // Selected account edit/revoke state
  const [pendingRoleChange, setPendingRoleChange] = useState<AdminRole | null>(null);
  const [changeReason, setChangeReason] = useState('');
  const [changeConfirmed, setChangeConfirmed] = useState(false);

  const normalizedSearch = search.trim().toLowerCase();
  const filteredRoles = roles.filter((r) => {
    if (statusFilter !== 'all' && r.status !== statusFilter) return false;
    if (!normalizedSearch) return true;
    return [r.uid, r.email, r.displayName, r.role, ADMIN_ROLE_LABELS[r.role]].some((v) =>
      String(v || '').toLowerCase().includes(normalizedSearch)
    );
  });

  const selected =
    filteredRoles.find((r) => r.uid === selectedUid) ||
    (filteredRoles.length > 0 ? filteredRoles[0] : null);

  const activeSuperAdminCount = countActiveSuperAdmins(roles);

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      busyMutation ||
      !assignConfirmed ||
      !assignUid.trim() ||
      !assignEmail.trim() ||
      assignReason.trim().length < 5
    ) {
      return;
    }
    const ok = await onMutateRole({
      targetUid: assignUid.trim(),
      targetEmail: assignEmail.trim().toLowerCase(),
      targetDisplayName: assignName.trim() || undefined,
      newRole: assignRole,
      reason: assignReason.trim(),
    });
    if (ok) {
      setAssignUid('');
      setAssignEmail('');
      setAssignName('');
      setAssignReason('');
      setAssignConfirmed(false);
      setShowAssignForm(false);
    }
  };

  const handleRoleChangeSubmit = async () => {
    if (
      busyMutation ||
      !selected ||
      !pendingRoleChange ||
      !changeConfirmed ||
      changeReason.trim().length < 5
    ) {
      return;
    }
    const ok = await onMutateRole({
      targetUid: selected.uid,
      targetEmail: selected.email,
      targetDisplayName: selected.displayName,
      newRole: pendingRoleChange,
      reason: changeReason.trim(),
    });
    if (ok) {
      setPendingRoleChange(null);
      setChangeReason('');
      setChangeConfirmed(false);
    }
  };

  return (
    <>
      <div className={styles.noticeStrip}>
        <span>
          <strong>Authoritative Role Registry:</strong> Permissions resolve server-side from
          verified Firebase identity records and durable role documents
          {backendName ? ` (${backendName})` : ''}. Self-promotion, self-revocation, and removing
          the last active Super Admin ({activeSuperAdminCount} active) are strictly blocked.
        </span>
        <div className={styles.actionRow}>
          <button
            type="button"
            className={styles.btnSecondary}
            onClick={() => setShowMatrix((prev) => !prev)}
          >
            {showMatrix ? 'Hide Permission Matrix' : 'View Permission Matrix'}
          </button>
          {canManageAdminRoles && (
            <button
              type="button"
              className={styles.btnPrimary}
              onClick={() => setShowAssignForm((prev) => !prev)}
            >
              <UserPlus className="w-4 h-4" />
              {showAssignForm ? 'Close Assignment Form' : 'Assign Admin Role'}
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Canonical Permission Matrix */}
      {showMatrix && (
        <div className={styles.matrixWrap}>
          <table className={styles.matrixTable}>
            <caption className="sr-only">
              Administrative capability permissions across roles
            </caption>
            <thead>
              <tr>
                <th scope="col">Authoritative Capability</th>
                {CANONICAL_ADMIN_ROLE_ORDER.map((r) => {
                  const summary = getCanonicalAdminRoleSummary(r);
                  return (
                    <th scope="col" key={r} className={styles.matrixCellCenter}>
                      <div>{summary.label}</div>
                      <div className={styles.detailLabel}>{summary.permissionCount} perms</div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {ADMIN_PERMISSION_MATRIX_GROUPS.map((group) => (
                <React.Fragment key={group.groupLabel}>
                  <tr className={styles.matrixGroupRow}>
                    <td colSpan={CANONICAL_ADMIN_ROLE_ORDER.length + 1}>{group.groupLabel}</td>
                  </tr>
                  {group.permissions.map((perm) => (
                    <tr key={perm.key}>
                      <td>{perm.label}</td>
                      {CANONICAL_ADMIN_ROLE_ORDER.map((r) => {
                        const granted = roleHasCanonicalPermission(r, perm.key);
                        return (
                          <td
                            key={`${perm.key}_${r}`}
                            className={`${styles.matrixCellCenter} ${
                              granted ? styles.statusBlue : styles.statusMuted
                            }`}
                          >
                            {granted ? 'Allowed' : 'Denied'}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Super-Admin-Only Role Assignment Drawer */}
      {showAssignForm && canManageAdminRoles && (
        <form className={styles.confirmBox} onSubmit={(e) => void handleAssignSubmit(e)}>
          <strong>Assign Administrative Role (Verified Firebase Identity Required)</strong>
          <p className={styles.historyReason}>
            The server verifies that the target UID exists in Firebase Auth, is not disabled, and
            has a verified email matching the address entered below.
          </p>
          <div className={styles.formGrid}>
            <label className={styles.fieldLabel}>
              Target Firebase UID
              <input
                type="text"
                className={styles.textInput}
                value={assignUid}
                onChange={(e) => setAssignUid(e.target.value)}
                placeholder="Firebase UID"
                required
              />
            </label>
            <label className={styles.fieldLabel}>
              Verified Email Address
              <input
                type="email"
                className={styles.textInput}
                value={assignEmail}
                onChange={(e) => setAssignEmail(e.target.value)}
                placeholder="operator@domain.com"
                required
              />
            </label>
            <label className={styles.fieldLabel}>
              Display Name
              <input
                type="text"
                className={styles.textInput}
                value={assignName}
                onChange={(e) => setAssignName(e.target.value)}
                placeholder="Full name"
              />
            </label>
            <label className={styles.fieldLabel}>
              Canonical Role
              <select
                className={styles.textInput}
                value={assignRole}
                onChange={(e) =>
                  setAssignRole(e.target.value as Exclude<AdminRole, 'none'>)
                }
              >
                <option value="viewer">Viewer / Analyst</option>
                <option value="moderator">Moderator</option>
                <option value="admin">Admin</option>
                <option value="super_admin">Super Admin</option>
              </select>
            </label>
          </div>

          <label className={styles.fieldLabel}>
            Audit Reason (minimum 5 characters)
            <input
              type="text"
              className={styles.textInput}
              value={assignReason}
              onChange={(e) => setAssignReason(e.target.value)}
              placeholder="Document why this role assignment is authorized..."
              required
            />
          </label>

          <label className={styles.checkboxRow}>
            <input
              type="checkbox"
              checked={assignConfirmed}
              onChange={(e) => setAssignConfirmed(e.target.checked)}
            />
            <span>
              I confirm assigning <strong>{ADMIN_ROLE_LABELS[assignRole]}</strong> to{' '}
              <span className={styles.monoId}>{assignEmail || 'the target account'}</span> and
              recording this change in the immutable audit trail.
            </span>
          </label>

          <div className={styles.actionRow}>
            <button
              type="submit"
              className={styles.btnPrimary}
              disabled={
                busyMutation ||
                !assignConfirmed ||
                !assignUid.trim() ||
                !assignEmail.trim() ||
                assignReason.trim().length < 5
              }
            >
              {busyMutation ? 'Submitting...' : 'Confirm Role Assignment'}
            </button>
            <button
              type="button"
              className={styles.btnGhost}
              onClick={() => setShowAssignForm(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className={styles.filterToolbar}>
        <div className={styles.searchWrap}>
          <Search className={`w-4 h-4 ${styles.searchIcon}`} />
          <input
            type="search"
            className={`${styles.textInput} ${styles.searchField}`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search administrative accounts by name, email, UID, or role..."
            aria-label="Search administrative accounts"
          />
        </div>
        <select
          className={styles.selectInput}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'revoked')}
          aria-label="Filter administrative accounts by status"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="revoked">Revoked</option>
        </select>
      </div>

      <DirectoryStateGate
        feed={feed}
        hasRecords={roles.length > 0}
        isOffline={isOffline}
        onRetry={onRetry}
        storageTitle="Administrative role registry storage is not configured"
        unavailableTitle="Administrative role registry is temporarily unavailable"
      >
        {filteredRoles.length === 0 ? (
          <ExperienceState
            kind={roles.length === 0 ? 'empty' : 'no-search-results'}
            variant="section"
            title={
              roles.length === 0
                ? 'No administrative accounts provisioned'
                : 'No administrative accounts match your filter'
            }
            description={
              roles.length === 0
                ? 'Active administrative role assignments stored in Firestore will appear here.'
                : 'Adjust the search query or status filter to inspect provisioned administrative records.'
            }
            onSecondaryAction={
              roles.length > 0
                ? () => {
                    setSearch('');
                    setStatusFilter('all');
                  }
                : undefined
            }
            secondaryActionLabel={roles.length > 0 ? 'Clear filters' : undefined}
          />
        ) : (
          <div className={styles.masterDetailGrid}>
            <div className={styles.directoryPane}>
              {filteredRoles.map((rec) => {
                const isSelected = selected?.uid === rec.uid;
                return (
                  <button
                    key={rec.uid}
                    type="button"
                    className={`${styles.directoryRow} ${
                      isSelected ? styles.directoryRowSelected : ''
                    }`}
                    onClick={() => {
                      setSelectedUid(rec.uid);
                      setPendingRoleChange(null);
                      setChangeReason('');
                      setChangeConfirmed(false);
                    }}
                  >
                    <div className={styles.rowPrimary}>
                      <span className={styles.rowTitle}>
                        {rec.displayName}
                        {rec.uid === actor.uid ? ' (You)' : ''}
                      </span>
                      <div className={styles.metaLine}>
                        <span>{rec.email}</span>
                        <span className={styles.metaSep}>·</span>
                        <span className={styles.monoId}>{rec.uid.slice(0, 14)}</span>
                        <span className={styles.metaSep}>·</span>
                        <span>{rec.permissions.length} permissions</span>
                      </div>
                    </div>

                    <div className={styles.rowPrimary}>
                      <span
                        className={`${styles.statusText} ${
                          rec.status === 'active' ? styles.statusIris : styles.statusMuted
                        }`}
                      >
                        {ADMIN_ROLE_LABELS[rec.role]}
                      </span>
                      <span className={styles.metaLine}>{rec.status}</span>
                    </div>
                  </button>
                );
              })}
            </div>

            {selected && (
              <aside className={styles.inspectorPane} aria-label="Admin role inspector">
                <div className={styles.inspectorHeader}>
                  <div>
                    <h3 className={styles.inspectorTitle}>{selected.displayName}</h3>
                    <div className={styles.metaLine}>
                      <span>{selected.email}</span>
                      <span className={styles.metaSep}>·</span>
                      <span className={styles.monoId}>{selected.uid}</span>
                    </div>
                  </div>
                  <span
                    className={`${styles.statusText} ${
                      selected.status === 'active' ? styles.statusBlue : styles.statusCoral
                    }`}
                  >
                    {selected.status === 'active' ? ADMIN_ROLE_LABELS[selected.role] : 'Revoked'}
                  </span>
                </div>

                <div className={styles.inspectorSection}>
                  <h4 className={styles.sectionHeading}>Assignment Record</h4>
                  <div className={styles.detailGrid}>
                    <div className={styles.detailField}>
                      <span className={styles.detailLabel}>Status</span>
                      <span className={styles.detailValue}>{selected.status}</span>
                    </div>
                    <div className={styles.detailField}>
                      <span className={styles.detailLabel}>Provisioned Via</span>
                      <span className={styles.detailValue}>
                        {selected.provisionedVia.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <div className={styles.detailField}>
                      <span className={styles.detailLabel}>Assigned By</span>
                      <span className={styles.detailValue}>
                        {selected.assignedByEmail || selected.assignedByUid}
                      </span>
                    </div>
                    <div className={styles.detailField}>
                      <span className={styles.detailLabel}>Last Updated</span>
                      <span className={styles.detailValue}>
                        {formatPeopleTimestamp(selected.updatedAt)}
                      </span>
                    </div>
                  </div>
                  {selected.notes && (
                    <p className={styles.historyReason}>
                      <strong>Recorded note:</strong> {selected.notes}
                    </p>
                  )}
                </div>

                <div className={styles.inspectorSection}>
                  <h4 className={styles.sectionHeading}>Role Governance Actions</h4>
                  {!canManageAdminRoles ? (
                    <div className={styles.metaLine}>
                      <Lock className="w-3.5 h-3.5" />
                      <span>
                        Read-only view. Only an active Super Admin can change or revoke
                        administrative roles.
                      </span>
                    </div>
                  ) : selected.uid === actor.uid ? (
                    <div className={styles.metaLine}>
                      <Lock className="w-3.5 h-3.5" />
                      <span>
                        Self-modification protection: you cannot change or revoke your own role.
                      </span>
                    </div>
                  ) : (
                    <>
                      <div className={styles.actionRow}>
                        {CANONICAL_ADMIN_ROLE_ORDER.filter(
                          (r) => !(selected.status === 'active' && selected.role === r)
                        ).map((candidateRole) => {
                          const guard = canDemoteOrRevokeAdminRecord({
                            actorUid: actor.uid,
                            actorRole: actor.role,
                            target: selected,
                            allRoles: roles,
                            proposedRole: candidateRole,
                          });
                          return (
                            <button
                              key={candidateRole}
                              type="button"
                              className={styles.btnSecondary}
                              disabled={!guard.allowed || busyMutation}
                              title={guard.reason}
                              onClick={() => {
                                setPendingRoleChange(candidateRole);
                                setChangeReason('');
                                setChangeConfirmed(false);
                              }}
                            >
                              Set {ADMIN_ROLE_LABELS[candidateRole]}
                            </button>
                          );
                        })}

                        {selected.status === 'active' && (() => {
                          const revokeGuard = canDemoteOrRevokeAdminRecord({
                            actorUid: actor.uid,
                            actorRole: actor.role,
                            target: selected,
                            allRoles: roles,
                            proposedRole: 'none',
                          });
                          return (
                            <button
                              type="button"
                              className={styles.btnCoral}
                              disabled={!revokeGuard.allowed || busyMutation}
                              title={revokeGuard.reason}
                              onClick={() => {
                                setPendingRoleChange('none');
                                setChangeReason('');
                                setChangeConfirmed(false);
                              }}
                            >
                              Revoke Access
                            </button>
                          );
                        })()}
                      </div>

                      {selected.status === 'active' &&
                        selected.role === 'super_admin' &&
                        activeSuperAdminCount <= 1 && (
                          <p className={styles.historyReason}>
                            Last Super Admin protection is active. Assign another active Super
                            Admin before demoting or revoking this account.
                          </p>
                        )}

                      {pendingRoleChange && (
                        <div className={styles.confirmBox}>
                          <strong>
                            {pendingRoleChange === 'none'
                              ? `Confirm Revoking Access for ${selected.displayName}`
                              : `Confirm Role Change to ${ADMIN_ROLE_LABELS[pendingRoleChange]}`}
                          </strong>
                          <textarea
                            className={styles.textareaInput}
                            value={changeReason}
                            onChange={(e) => setChangeReason(e.target.value)}
                            placeholder="Enter recorded reason for this role mutation (minimum 5 characters)..."
                            aria-label="Role mutation reason"
                          />
                          <label className={styles.checkboxRow}>
                            <input
                              type="checkbox"
                              checked={changeConfirmed}
                              onChange={(e) => setChangeConfirmed(e.target.checked)}
                            />
                            <span>
                              I confirm updating <span className={styles.monoId}>{selected.email}</span>{' '}
                              to <strong>{ADMIN_ROLE_LABELS[pendingRoleChange]}</strong>.
                            </span>
                          </label>
                          <div className={styles.actionRow}>
                            <button
                              type="button"
                              className={
                                pendingRoleChange === 'none' ? styles.btnCoral : styles.btnPrimary
                              }
                              disabled={
                                !changeConfirmed ||
                                changeReason.trim().length < 5 ||
                                busyMutation
                              }
                              onClick={() => void handleRoleChangeSubmit()}
                            >
                              {busyMutation ? 'Updating...' : 'Confirm & Commit'}
                            </button>
                            <button
                              type="button"
                              className={styles.btnGhost}
                              onClick={() => {
                                setPendingRoleChange(null);
                                setChangeReason('');
                                setChangeConfirmed(false);
                              }}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </aside>
            )}
          </div>
        )}
      </DirectoryStateGate>
    </>
  );
}

/* ============================================================================
   4. ACCESS & MEMBERSHIP HISTORY PANEL
   ============================================================================ */

export function AccessHistoryPanel({
  feed,
  events,
  searchQuery,
  onSearchQueryChange,
  onSubmitSearch,
  categoryFilter,
  onCategoryFilterChange,
  pageIndex,
  hasMore,
  boundedTotalLoaded,
  availability,
  isOffline = false,
  isPermissionDenied = false,
  hasActiveFilters = false,
  onRetry,
  onResetFilters,
  onPrevPage,
  onNextPage,
}: {
  feed: DirectoryFeedState;
  events: UnifiedAccessHistoryEvent[];
  searchQuery: string;
  onSearchQueryChange: (val: string) => void;
  onSubmitSearch: () => void;
  categoryFilter: 'all' | AccessHistoryCategory;
  onCategoryFilterChange: (val: 'all' | AccessHistoryCategory) => void;
  pageIndex: number;
  hasMore: boolean;
  boundedTotalLoaded: number;
  availability: {
    roleRegistryAudit: boolean;
    adminAuditLogs: boolean;
    organizationAuditEvents: boolean;
  } | null;
  isOffline?: boolean;
  isPermissionDenied?: boolean;
  hasActiveFilters?: boolean;
  onRetry?: () => void;
  onResetFilters?: () => void;
  onPrevPage: () => void;
  onNextPage: () => void;
}) {
  return (
    <>
      {availability &&
        (!availability.roleRegistryAudit ||
          !availability.adminAuditLogs ||
          !availability.organizationAuditEvents) && (
          <div className={styles.noticeStrip}>
            <span>
              <strong>Partial Audit Sources:</strong>{' '}
              {[
                !availability.roleRegistryAudit ? 'Admin Role Registry Audit' : null,
                !availability.adminAuditLogs ? 'Admin Audit Logs' : null,
                !availability.organizationAuditEvents ? 'Organization Audit Events' : null,
              ]
                .filter(Boolean)
                .join(', ')}{' '}
              unavailable. Showing recorded events from available sources only.
            </span>
          </div>
        )}

      <form
        className={styles.filterToolbar}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmitSearch();
        }}
      >
        <div className={styles.searchWrap}>
          <Search className={`w-4 h-4 ${styles.searchIcon}`} />
          <input
            type="search"
            className={`${styles.textInput} ${styles.searchField}`}
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder="Search actor, target account, organization, action, or reason..."
            aria-label="Search access and membership history"
          />
        </div>

        <select
          className={styles.selectInput}
          value={categoryFilter}
          onChange={(e) =>
            onCategoryFilterChange(e.target.value as 'all' | AccessHistoryCategory)
          }
          aria-label="Filter history by event category"
        >
          <option value="all">All Event Categories</option>
          <option value="admin_roles">Admin Roles</option>
          <option value="student_lifecycle">Student Lifecycle</option>
          <option value="org_lifecycle">Organization Lifecycle</option>
          <option value="org_memberships">Organization Memberships</option>
        </select>

        <button type="submit" className={styles.btnSecondary}>
          Filter History
        </button>
      </form>

      <DirectoryStateGate
        feed={feed}
        hasRecords={events.length > 0}
        isOffline={isOffline}
        isPermissionDenied={isPermissionDenied}
        onRetry={onRetry}
        storageTitle="Access and membership history storage is not configured"
        unavailableTitle="Access and membership history is temporarily unavailable"
      >
        {events.length === 0 ? (
          <ExperienceState
            kind={hasActiveFilters ? 'no-search-results' : 'empty'}
            variant="section"
            title={
              hasActiveFilters
                ? 'No matching access or membership events'
                : 'No access or membership events recorded yet'
            }
            description={
              hasActiveFilters
                ? 'Broaden your search query or select a different event category filter.'
                : 'Role changes, student account restrictions, organization lifecycle updates, and membership invitations appear here as they are recorded on the server.'
            }
            onSecondaryAction={hasActiveFilters && onResetFilters ? onResetFilters : undefined}
            secondaryActionLabel={hasActiveFilters && onResetFilters ? 'Reset filters' : undefined}
          />
        ) : (
          <div className={styles.historyList}>
            {events.map((ev) => (
              <article key={ev.id} className={styles.historyRow}>
                <div className={styles.historyTop}>
                  <div className={styles.metaLine}>
                    <strong className={styles.detailValue}>
                      {formatAccessHistoryActionLabel(ev.action)}
                    </strong>
                    <span className={styles.metaSep}>·</span>
                    <span
                      className={`${styles.statusText} ${
                        ev.category === 'admin_roles'
                          ? styles.statusCoral
                          : ev.category === 'org_memberships'
                            ? styles.statusIris
                            : styles.statusBlue
                      }`}
                    >
                      {formatAccessHistoryCategoryLabel(ev.category)}
                    </span>
                  </div>
                  <span className={styles.metaLine}>
                    {formatPeopleTimestamp(ev.timestamp)}
                  </span>
                </div>

                <div className={styles.metaLine}>
                  <span>
                    Target: <strong>{ev.targetLabel || ev.targetId}</strong>
                  </span>
                  <span className={styles.metaSep}>·</span>
                  <span>Actor: {ev.actorEmail || ev.actorUid}</span>
                  {ev.previousState && ev.newState && (
                    <>
                      <span className={styles.metaSep}>·</span>
                      <span>
                        {ev.previousState} -&gt; {ev.newState}
                      </span>
                    </>
                  )}
                  <span className={styles.metaSep}>·</span>
                  <span className={styles.monoId}>{ev.sourceCollection}</span>
                </div>

                {ev.reason && <p className={styles.historyReason}>{ev.reason}</p>}
              </article>
            ))}

            <div className={styles.paginationFooter}>
              <span>
                Page {pageIndex + 1} · {events.length} shown ({boundedTotalLoaded} in bounded
                window)
              </span>
              <div className={styles.paginationControls}>
                <button
                  type="button"
                  className={styles.btnGhost}
                  disabled={pageIndex === 0}
                  onClick={onPrevPage}
                >
                  <ChevronLeft className="w-4 h-4" />
                  Previous
                </button>
                <button
                  type="button"
                  className={styles.btnGhost}
                  disabled={!hasMore}
                  onClick={onNextPage}
                >
                  Next
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </DirectoryStateGate>
    </>
  );
}
