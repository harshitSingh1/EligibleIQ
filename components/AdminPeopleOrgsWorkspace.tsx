'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUpRight,
  Building2,
  History,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  hasAdminPermission,
  type AdminActorIdentity,
  type AdminRole,
} from '@/lib/admin/admin-engine';
import type {
  AccessHistoryCategory,
  AdminStudentLifecycleStatus,
  AuthorizedOrgDirectoryItem,
  AuthorizedOrgInspectorDetail,
  AuthorizedStudentDirectoryRecord,
  DirectoryFeedState,
  DurableAdminRoleRecord,
  PeopleOrgsTabId,
  UnifiedAccessHistoryEvent,
} from '@/lib/admin/people-orgs';
import { PeopleOrgsHeroArtwork } from './AdminD06Artwork';
import {
  AccessHistoryPanel,
  AdminAccountsPanel,
  OrganizationDirectoryPanel,
  StudentDirectoryPanel,
} from './AdminPeopleOrgsPanels';
import { RefreshFreshnessBar, sanitizeUserFacingError } from './ExperienceState';
import styles from './AdminD06PeopleOrgs.module.css';

interface ApiEnvelope<T> {
  success?: boolean;
  data?: T;
  error?: {
    code?: string;
    message?: string;
  };
}

interface UsersApiPayload {
  users: AuthorizedStudentDirectoryRecord[];
  pagination: {
    pageSize: number;
    nextPageToken: string | null;
    hasMore: boolean;
    lookupMode: string;
  };
  capabilities: {
    authProviderAvailable: boolean;
    firestoreAvailable: boolean;
    canManageAccountLifecycle: boolean;
    accountDeletionExecutionEnabled: boolean;
  };
}

interface OrgsListApiPayload {
  organizations: AuthorizedOrgDirectoryItem[];
  pagination: {
    pageSize: number;
    nextCursor: string | null;
    hasMore: boolean;
  };
  capabilities: {
    canManageOrganizationLifecycle: boolean;
  };
}

interface OrgInspectApiPayload {
  detail: AuthorizedOrgInspectorDetail;
  capabilities: {
    canManageOrganizationLifecycle: boolean;
  };
}

interface AdminRolesApiPayload {
  backend: string;
  roles: DurableAdminRoleRecord[];
}

interface AccessHistoryApiPayload {
  events: UnifiedAccessHistoryEvent[];
  pagination: {
    pageSize: number;
    offset: number;
    nextOffset: number | null;
    hasMore: boolean;
    boundedTotalLoaded: number;
  };
  availability: {
    roleRegistryAudit: boolean;
    adminAuditLogs: boolean;
    organizationAuditEvents: boolean;
  };
}

function classifyFeedFailure(
  status: number,
  errorCode?: string,
  fallbackMessage?: string
): DirectoryFeedState {
  if (status === 503 || errorCode === 'EXTERNAL_PROVIDER_UNCONFIGURED') {
    return {
      status: 'storage_unavailable',
      message:
        fallbackMessage ||
        'Authoritative server storage is not configured in this environment.',
    };
  }
  return {
    status: 'unavailable',
    message: fallbackMessage || 'Unable to reach authoritative server records right now.',
  };
}

export interface AdminPeopleOrgsWorkspaceProps {
  actor: AdminActorIdentity;
  getToken: () => Promise<string>;
  onOpenOrganizationVerification: () => void;
  onRefreshParentOverview?: () => void;
  onRoleRegistryChanged?: () => void;
  initialTab?: PeopleOrgsTabId;
}

export function AdminPeopleOrgsWorkspace({
  actor,
  getToken,
  onOpenOrganizationVerification,
  onRefreshParentOverview,
  onRoleRegistryChanged,
  initialTab = 'students',
}: AdminPeopleOrgsWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<PeopleOrgsTabId>(initialTab);
  const [statusNotice, setStatusNotice] = useState<{
    tone: 'blue' | 'coral';
    text: string;
  } | null>(null);

  const getTokenRef = useRef(getToken);
  useEffect(() => {
    getTokenRef.current = getToken;
  }, [getToken]);

  const canManageAdminRoles = hasAdminPermission(actor.role, 'manage_admin_roles');
  const canViewAuditHistory = hasAdminPermission(actor.role, 'view_audit_log');

  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // --------------------------------------------------------------------------
  // 1. Student Accounts state (bounded token pagination)
  // --------------------------------------------------------------------------
  const [studentFeed, setStudentFeed] = useState<DirectoryFeedState>({ status: 'loading' });
  const [students, setStudents] = useState<AuthorizedStudentDirectoryRecord[]>([]);
  const [studentSyncedAt, setStudentSyncedAt] = useState<string | null>(null);
  const loadedStudentQueryRef = useRef<string | null>(null);
  const [studentSearchDraft, setStudentSearchDraft] = useState('');
  const [studentSearchApplied, setStudentSearchApplied] = useState('');
  const [studentStatusFilter, setStudentStatusFilter] = useState<
    'all' | AdminStudentLifecycleStatus
  >('all');
  const [studentTokenStack, setStudentTokenStack] = useState<Array<string | null>>([null]);
  const [studentPageIndex, setStudentPageIndex] = useState(0);
  const [studentNextToken, setStudentNextToken] = useState<string | null>(null);
  const [studentHasMore, setStudentHasMore] = useState(false);
  const [studentLookupMode, setStudentLookupMode] = useState('');
  const [authProviderAvailable, setAuthProviderAvailable] = useState(false);
  const [canManageStudentLifecycle, setCanManageStudentLifecycle] = useState(false);
  const [busyStudentUid, setBusyStudentUid] = useState<string | null>(null);
  const [studentRefreshTick, setStudentRefreshTick] = useState(0);

  // --------------------------------------------------------------------------
  // 2. Organizations state (bounded doc-ID cursor pagination + inspector)
  // --------------------------------------------------------------------------
  const [orgFeed, setOrgFeed] = useState<DirectoryFeedState>({ status: 'loading' });
  const [organizations, setOrganizations] = useState<AuthorizedOrgDirectoryItem[]>([]);
  const [orgSyncedAt, setOrgSyncedAt] = useState<string | null>(null);
  const loadedOrgQueryRef = useRef<string | null>(null);
  const [orgSearchDraft, setOrgSearchDraft] = useState('');
  const [orgSearchApplied, setOrgSearchApplied] = useState('');
  const [orgVerificationFilter, setOrgVerificationFilter] = useState('all');
  const [orgLifecycleFilter, setOrgLifecycleFilter] = useState('all');
  const [orgCursorStack, setOrgCursorStack] = useState<Array<string | null>>([null]);
  const [orgPageIndex, setOrgPageIndex] = useState(0);
  const [orgNextCursor, setOrgNextCursor] = useState<string | null>(null);
  const [orgHasMore, setOrgHasMore] = useState(false);
  const [canManageOrgLifecycle, setCanManageOrgLifecycle] = useState(false);
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null);
  const [orgInspectorDetail, setOrgInspectorDetail] =
    useState<AuthorizedOrgInspectorDetail | null>(null);
  const [orgInspectorLoading, setOrgInspectorLoading] = useState(false);
  const [orgInspectorError, setOrgInspectorError] = useState<string | null>(null);
  const [orgInspectorRetryTick, setOrgInspectorRetryTick] = useState(0);
  const [busyOrgId, setBusyOrgId] = useState<string | null>(null);
  const [orgRefreshTick, setOrgRefreshTick] = useState(0);

  // --------------------------------------------------------------------------
  // 3. Administrative Accounts state (authoritative /api/v1/admin/roles)
  // --------------------------------------------------------------------------
  const [adminFeed, setAdminFeed] = useState<DirectoryFeedState>({ status: 'loading' });
  const [adminBackendName, setAdminBackendName] = useState<string | null>(null);
  const [adminRoles, setAdminRoles] = useState<DurableAdminRoleRecord[]>([]);
  const [adminSyncedAt, setAdminSyncedAt] = useState<string | null>(null);
  const hasLoadedAdminsRef = useRef(false);
  const [busyAdminMutation, setBusyAdminMutation] = useState(false);
  const [adminRefreshTick, setAdminRefreshTick] = useState(0);

  // --------------------------------------------------------------------------
  // 4. Access & Membership History state (bounded offset pagination)
  // --------------------------------------------------------------------------
  const [historyFeed, setHistoryFeed] = useState<DirectoryFeedState>({ status: 'loading' });
  const [historyEvents, setHistoryEvents] = useState<UnifiedAccessHistoryEvent[]>([]);
  const [historySyncedAt, setHistorySyncedAt] = useState<string | null>(null);
  const loadedHistoryQueryRef = useRef<string | null>(null);
  const [historySearchDraft, setHistorySearchDraft] = useState('');
  const [historySearchApplied, setHistorySearchApplied] = useState('');
  const [historyCategory, setHistoryCategory] = useState<'all' | AccessHistoryCategory>('all');
  const [historyPageIndex, setHistoryPageIndex] = useState(0);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [historyBoundedTotal, setHistoryBoundedTotal] = useState(0);
  const [historyAvailability, setHistoryAvailability] = useState<{
    roleRegistryAudit: boolean;
    adminAuditLogs: boolean;
    organizationAuditEvents: boolean;
  } | null>(null);
  const [historyRefreshTick, setHistoryRefreshTick] = useState(0);

  const currentStudentPageToken = studentTokenStack[studentPageIndex] ?? null;
  const currentOrgCursor = orgCursorStack[orgPageIndex] ?? null;
  const historyPageSize = 20;

  // Fetch Student Accounts (on mount / when students tab active or parameters change)
  useEffect(() => {
    if (activeTab !== 'students') return;
    let cancelled = false;
    const queryKey = JSON.stringify([currentStudentPageToken, studentSearchApplied, studentStatusFilter]);
    const isSameQueryRefresh = loadedStudentQueryRef.current === queryKey;

    (async () => {
      setStudentFeed({ status: 'loading' });
      try {
        const token = await getTokenRef.current();
        const params = new URLSearchParams();
        params.set('pageSize', '15');
        if (currentStudentPageToken) params.set('pageToken', currentStudentPageToken);
        if (studentSearchApplied) params.set('q', studentSearchApplied);
        if (studentStatusFilter !== 'all') params.set('status', studentStatusFilter);

        const res = await fetch(`/api/v1/admin/users?${params.toString()}`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
          credentials: 'same-origin',
        });
        const body = (await res.json().catch(() => ({}))) as ApiEnvelope<UsersApiPayload>;
        if (cancelled) return;

        if (!res.ok || !body.success || !body.data) {
          if (!isSameQueryRefresh) {
            setStudents([]);
            loadedStudentQueryRef.current = null;
          }
          setStudentFeed(classifyFeedFailure(res.status, body.error?.code, body.error?.message));
          return;
        }

        setStudents(body.data.users || []);
        loadedStudentQueryRef.current = queryKey;
        setStudentSyncedAt(new Date().toISOString());
        setStudentNextToken(body.data.pagination?.nextPageToken || null);
        setStudentHasMore(Boolean(body.data.pagination?.hasMore));
        setStudentLookupMode(body.data.pagination?.lookupMode || '');
        setAuthProviderAvailable(Boolean(body.data.capabilities?.authProviderAvailable));
        setCanManageStudentLifecycle(Boolean(body.data.capabilities?.canManageAccountLifecycle));
        setStudentFeed({ status: 'available' });
      } catch (err) {
        if (!cancelled) {
          if (!isSameQueryRefresh) {
            setStudents([]);
            loadedStudentQueryRef.current = null;
          }
          setStudentFeed({
            status: 'unavailable',
            message: sanitizeUserFacingError(
              err instanceof Error ? err.message : null,
              'Unable to reach the student directory service.'
            ),
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    activeTab,
    currentStudentPageToken,
    studentSearchApplied,
    studentStatusFilter,
    studentRefreshTick,
  ]);

  // Fetch Organizations Directory
  useEffect(() => {
    if (activeTab !== 'organizations') return;
    let cancelled = false;
    const queryKey = JSON.stringify([
      currentOrgCursor,
      orgSearchApplied,
      orgVerificationFilter,
      orgLifecycleFilter,
    ]);
    const isSameQueryRefresh = loadedOrgQueryRef.current === queryKey;

    (async () => {
      setOrgFeed({ status: 'loading' });
      try {
        const token = await getTokenRef.current();
        const params = new URLSearchParams();
        params.set('pageSize', '15');
        if (currentOrgCursor) params.set('cursor', currentOrgCursor);
        if (orgSearchApplied) params.set('q', orgSearchApplied);
        if (orgVerificationFilter !== 'all') {
          params.set('verificationStatus', orgVerificationFilter);
        }
        if (orgLifecycleFilter !== 'all') {
          params.set('organizationStatus', orgLifecycleFilter);
        }

        const res = await fetch(`/api/v1/admin/organizations?${params.toString()}`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
          credentials: 'same-origin',
        });
        const body = (await res.json().catch(() => ({}))) as ApiEnvelope<OrgsListApiPayload>;
        if (cancelled) return;

        if (!res.ok || !body.success || !body.data) {
          if (!isSameQueryRefresh) {
            setOrganizations([]);
            setSelectedOrgId(null);
            setOrgInspectorDetail(null);
            loadedOrgQueryRef.current = null;
          }
          setOrgFeed(classifyFeedFailure(res.status, body.error?.code, body.error?.message));
          return;
        }

        const rows = body.data.organizations || [];
        setOrganizations(rows);
        loadedOrgQueryRef.current = queryKey;
        setOrgSyncedAt(new Date().toISOString());
        setOrgNextCursor(body.data.pagination?.nextCursor || null);
        setOrgHasMore(Boolean(body.data.pagination?.hasMore));
        setCanManageOrgLifecycle(Boolean(body.data.capabilities?.canManageOrganizationLifecycle));
        setOrgFeed({ status: 'available' });

        setSelectedOrgId((prev) => {
          if (prev && rows.some((o) => o.id === prev)) return prev;
          return rows.length > 0 ? rows[0].id : null;
        });
      } catch (err) {
        if (!cancelled) {
          if (!isSameQueryRefresh) {
            setOrganizations([]);
            setSelectedOrgId(null);
            setOrgInspectorDetail(null);
            loadedOrgQueryRef.current = null;
          }
          setOrgFeed({
            status: 'unavailable',
            message: sanitizeUserFacingError(
              err instanceof Error ? err.message : null,
              'Unable to reach the organizations directory service.'
            ),
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    activeTab,
    currentOrgCursor,
    orgSearchApplied,
    orgVerificationFilter,
    orgLifecycleFilter,
    orgRefreshTick,
  ]);

  // Fetch Single Organization Inspector Detail on selection
  useEffect(() => {
    if (activeTab !== 'organizations' || !selectedOrgId) {
      const timer = window.setTimeout(() => {
        setOrgInspectorDetail(null);
        setOrgInspectorError(null);
        setOrgInspectorLoading(false);
      }, 0);
      return () => window.clearTimeout(timer);
    }

    let cancelled = false;
    (async () => {
      setOrgInspectorLoading(true);
      setOrgInspectorError(null);
      try {
        const token = await getTokenRef.current();
        const params = new URLSearchParams({ inspectOrgId: selectedOrgId });
        const res = await fetch(`/api/v1/admin/organizations?${params.toString()}`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
          credentials: 'same-origin',
        });
        const body = (await res.json().catch(() => ({}))) as ApiEnvelope<OrgInspectApiPayload>;
        if (cancelled) return;

        if (!res.ok || !body.success || !body.data?.detail) {
          setOrgInspectorDetail(null);
          setOrgInspectorError(
            sanitizeUserFacingError(
              body.error?.message,
              'Unable to load authorized details for this organization.'
            )
          );
          return;
        }
        setOrgInspectorDetail(body.data.detail);
      } catch (err) {
        if (!cancelled) {
          setOrgInspectorDetail(null);
          setOrgInspectorError(
            sanitizeUserFacingError(
              err instanceof Error ? err.message : null,
              'Failed to inspect the selected organization.'
            )
          );
        }
      } finally {
        if (!cancelled) setOrgInspectorLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeTab, selectedOrgId, orgRefreshTick, orgInspectorRetryTick]);

  // Fetch Administrative Accounts Role Registry
  useEffect(() => {
    if (activeTab !== 'admins') return;
    let cancelled = false;

    (async () => {
      setAdminFeed({ status: 'loading' });
      try {
        const token = await getTokenRef.current();
        const res = await fetch('/api/v1/admin/roles', {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
          credentials: 'same-origin',
        });
        const body = (await res.json().catch(() => ({}))) as ApiEnvelope<AdminRolesApiPayload>;
        if (cancelled) return;

        if (!res.ok || !body.success || !body.data) {
          if (!hasLoadedAdminsRef.current) {
            setAdminRoles([]);
            setAdminBackendName(null);
          }
          setAdminFeed(classifyFeedFailure(res.status, body.error?.code, body.error?.message));
          return;
        }

        setAdminRoles(body.data.roles || []);
        hasLoadedAdminsRef.current = true;
        setAdminSyncedAt(new Date().toISOString());
        setAdminBackendName(body.data.backend || null);
        setAdminFeed({ status: 'available' });
      } catch (err) {
        if (!cancelled) {
          if (!hasLoadedAdminsRef.current) {
            setAdminRoles([]);
            setAdminBackendName(null);
          }
          setAdminFeed({
            status: 'unavailable',
            message: sanitizeUserFacingError(
              err instanceof Error ? err.message : null,
              'Unable to load authoritative administrative accounts.'
            ),
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeTab, adminRefreshTick]);

  // Fetch Access & Membership History
  useEffect(() => {
    if (activeTab !== 'history') return;
    if (!canViewAuditHistory) {
      const timer = window.setTimeout(() => {
        setHistoryEvents([]);
        setHistoryAvailability(null);
        loadedHistoryQueryRef.current = null;
        setHistoryFeed({
          status: 'unavailable',
          message:
            'Your current administrative role does not include audit log inspection permissions.',
        });
      }, 0);
      return () => window.clearTimeout(timer);
    }

    let cancelled = false;
    const queryKey = JSON.stringify([historyPageIndex, historyCategory, historySearchApplied]);
    const isSameQueryRefresh = loadedHistoryQueryRef.current === queryKey;

    (async () => {
      setHistoryFeed({ status: 'loading' });
      try {
        const token = await getTokenRef.current();
        const params = new URLSearchParams();
        params.set('pageSize', String(historyPageSize));
        params.set('offset', String(historyPageIndex * historyPageSize));
        if (historyCategory !== 'all') params.set('category', historyCategory);
        if (historySearchApplied) params.set('q', historySearchApplied);

        const res = await fetch(`/api/v1/admin/access-history?${params.toString()}`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
          credentials: 'same-origin',
        });
        const body = (await res.json().catch(() => ({}))) as ApiEnvelope<AccessHistoryApiPayload>;
        if (cancelled) return;

        if (!res.ok || !body.success || !body.data) {
          if (!isSameQueryRefresh) {
            setHistoryEvents([]);
            setHistoryAvailability(null);
            loadedHistoryQueryRef.current = null;
          }
          setHistoryFeed(classifyFeedFailure(res.status, body.error?.code, body.error?.message));
          return;
        }

        setHistoryEvents(body.data.events || []);
        loadedHistoryQueryRef.current = queryKey;
        setHistorySyncedAt(new Date().toISOString());
        setHistoryHasMore(Boolean(body.data.pagination?.hasMore));
        setHistoryBoundedTotal(Number(body.data.pagination?.boundedTotalLoaded || 0));
        setHistoryAvailability(body.data.availability || null);
        setHistoryFeed({ status: 'available' });
      } catch (err) {
        if (!cancelled) {
          if (!isSameQueryRefresh) {
            setHistoryEvents([]);
            setHistoryAvailability(null);
            loadedHistoryQueryRef.current = null;
          }
          setHistoryFeed({
            status: 'unavailable',
            message: sanitizeUserFacingError(
              err instanceof Error ? err.message : null,
              'Unable to load access and membership history.'
            ),
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    activeTab,
    canViewAuditHistory,
    historyPageIndex,
    historyCategory,
    historySearchApplied,
    historyRefreshTick,
  ]);

  const handleRefreshActive = useCallback(() => {
    setStatusNotice(null);
    if (activeTab === 'students') {
      setStudentRefreshTick((n) => n + 1);
    } else if (activeTab === 'organizations') {
      setOrgRefreshTick((n) => n + 1);
    } else if (activeTab === 'admins') {
      setAdminRefreshTick((n) => n + 1);
    } else {
      setHistoryRefreshTick((n) => n + 1);
    }
  }, [activeTab]);

  // Student lifecycle mutation
  const handleStudentLifecycleAction = useCallback(
    async (payload: {
      action: 'restrict_account' | 'restore_account' | 'review_deletion_request';
      targetUid: string;
      reason: string;
      deletionResolution?: 'reevaluate_blockers' | 'mark_blocked' | 'dismiss_request';
    }): Promise<boolean> => {
      if (busyStudentUid) return false;
      setBusyStudentUid(payload.targetUid);
      setStatusNotice(null);
      try {
        const token = await getTokenRef.current();
        const res = await fetch('/api/v1/admin/users', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          cache: 'no-store',
          credentials: 'same-origin',
          body: JSON.stringify({
            ...payload,
            confirmed: true,
          }),
        });
        const body = (await res.json().catch(() => ({}))) as ApiEnvelope<{
          auditEventId?: string;
        }>;

        if (!res.ok || !body.success) {
          setStatusNotice({
            tone: 'coral',
            text: sanitizeUserFacingError(
              body.error?.message,
              'Account lifecycle action was rejected by the server.'
            ),
          });
          return false;
        }

        const label =
          payload.action === 'restrict_account'
            ? 'Account restricted and refresh tokens revoked.'
            : payload.action === 'restore_account'
              ? 'Account restored to active sign-in status.'
              : 'Deletion request blockers re-evaluated and recorded.';

        setStatusNotice({
          tone: 'blue',
          text: body.data?.auditEventId
            ? `${label} Audit ID: ${body.data.auditEventId}.`
            : label,
        });
        setStudentRefreshTick((n) => n + 1);
        setHistoryRefreshTick((n) => n + 1);
        onRefreshParentOverview?.();
        return true;
      } catch (err) {
        setStatusNotice({
          tone: 'coral',
          text: sanitizeUserFacingError(
            err instanceof Error ? err.message : null,
            'Network failure while executing account lifecycle action.'
          ),
        });
        return false;
      } finally {
        setBusyStudentUid(null);
      }
    },
    [busyStudentUid, onRefreshParentOverview]
  );

  // Organization lifecycle mutation
  const handleOrgLifecycleAction = useCallback(
    async (payload: {
      action: 'suspend_organization' | 'archive_organization' | 'restore_to_review';
      organizationId: string;
      reason: string;
    }): Promise<boolean> => {
      if (busyOrgId) return false;
      setBusyOrgId(payload.organizationId);
      setStatusNotice(null);
      try {
        const token = await getTokenRef.current();
        const res = await fetch('/api/v1/admin/organizations', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          cache: 'no-store',
          credentials: 'same-origin',
          body: JSON.stringify({
            ...payload,
            confirmed: true,
          }),
        });
        const body = (await res.json().catch(() => ({}))) as ApiEnvelope<{
          auditEventId?: string;
        }>;

        if (!res.ok || !body.success) {
          setStatusNotice({
            tone: 'coral',
            text: sanitizeUserFacingError(
              body.error?.message,
              'Organization lifecycle update was rejected by the server.'
            ),
          });
          return false;
        }

        const label =
          payload.action === 'suspend_organization'
            ? 'Organization suspended and public profile projection removed.'
            : payload.action === 'archive_organization'
              ? 'Organization archived and public profile projection removed.'
              : 'Organization restored to Verification Needs Attention for moderator review.';

        setStatusNotice({
          tone: 'blue',
          text: body.data?.auditEventId
            ? `${label} Audit ID: ${body.data.auditEventId}.`
            : label,
        });
        setOrgRefreshTick((n) => n + 1);
        setHistoryRefreshTick((n) => n + 1);
        onRefreshParentOverview?.();
        return true;
      } catch (err) {
        setStatusNotice({
          tone: 'coral',
          text: sanitizeUserFacingError(
            err instanceof Error ? err.message : null,
            'Network failure while updating organization lifecycle.'
          ),
        });
        return false;
      } finally {
        setBusyOrgId(null);
      }
    },
    [busyOrgId, onRefreshParentOverview]
  );

  // Administrative role mutation via existing authoritative /api/v1/admin/roles
  const handleAdminRoleMutation = useCallback(
    async (payload: {
      targetUid: string;
      targetEmail: string;
      targetDisplayName?: string;
      newRole: AdminRole;
      reason: string;
    }): Promise<boolean> => {
      if (busyAdminMutation) return false;
      setBusyAdminMutation(true);
      setStatusNotice(null);
      try {
        const token = await getTokenRef.current();
        const res = await fetch('/api/v1/admin/roles', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          cache: 'no-store',
          credentials: 'same-origin',
          body: JSON.stringify(payload),
        });
        const body = (await res.json().catch(() => ({}))) as ApiEnvelope<{
          audit?: { id?: string };
        }>;

        if (!res.ok || !body.success) {
          setStatusNotice({
            tone: 'coral',
            text: sanitizeUserFacingError(
              body.error?.message,
              'Administrative role mutation was rejected by the server.'
            ),
          });
          return false;
        }

        const summary =
          payload.newRole === 'none'
            ? `Administrative access revoked for ${payload.targetEmail}.`
            : `Administrative role updated to ${payload.newRole} for ${payload.targetEmail}.`;

        setStatusNotice({
          tone: 'blue',
          text: body.data?.audit?.id
            ? `${summary} Audit ID: ${body.data.audit.id}.`
            : summary,
        });
        setAdminRefreshTick((n) => n + 1);
        setHistoryRefreshTick((n) => n + 1);
        onRefreshParentOverview?.();
        onRoleRegistryChanged?.();
        return true;
      } catch (err) {
        setStatusNotice({
          tone: 'coral',
          text: sanitizeUserFacingError(
            err instanceof Error ? err.message : null,
            'Network failure while updating administrative role.'
          ),
        });
        return false;
      } finally {
        setBusyAdminMutation(false);
      }
    },
    [busyAdminMutation, onRefreshParentOverview, onRoleRegistryChanged]
  );

  const tabs: Array<{
    id: PeopleOrgsTabId;
    label: string;
    icon: React.ReactNode;
    countLabel?: string;
  }> = [
    {
      id: 'students',
      label: 'Student Accounts',
      icon: <Users className="w-4 h-4" />,
      countLabel: studentFeed.status === 'available' ? String(students.length) : undefined,
    },
    {
      id: 'organizations',
      label: 'Organizations',
      icon: <Building2 className="w-4 h-4" />,
      countLabel: orgFeed.status === 'available' ? String(organizations.length) : undefined,
    },
    {
      id: 'admins',
      label: 'Administrative Accounts',
      icon: <ShieldCheck className="w-4 h-4" />,
      countLabel: adminFeed.status === 'available' ? String(adminRoles.length) : undefined,
    },
    {
      id: 'history',
      label: 'Access & Membership History',
      icon: <History className="w-4 h-4" />,
      countLabel:
        canViewAuditHistory && historyFeed.status === 'available' ? String(historyBoundedTotal) : undefined,
    },
  ];

  return (
    <div className={styles.shell}>
      <section className={styles.heroBand} aria-label="Users and Organizations header">
        <div className={styles.heroCopy}>
          <span className={styles.heroKicker}>People, Tenants &amp; Access Governance</span>
          <h1 className={styles.heroTitle}>Users &amp; Organizations</h1>
          <p className={styles.heroLead}>
            Inspect student operational lifecycles, verified partner organizations, durable
            administrative role assignments, and immutable access history from authoritative
            server records.
          </p>
          <div className={styles.heroActions}>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={handleRefreshActive}
            >
              <RefreshCw className="w-4 h-4" />
              Refresh Directory
            </button>
            <button
              type="button"
              className={styles.btnBlue}
              onClick={onOpenOrganizationVerification}
            >
              Organization Verification Queue
              <ArrowUpRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className={styles.heroArtworkWrap}>
          <PeopleOrgsHeroArtwork className={styles.heroArtworkSvg} />
          <span className={styles.artworkCaption}>
            Bounded server pages · Strict student privacy boundary · Server-enforced RBAC
          </span>
        </div>
      </section>

      <section className={styles.workspaceSurface} aria-label="People and Organizations directory">
        <div
          className={styles.sectionNav}
          role="tablist"
          aria-label="People and Organizations sections"
          onKeyDown={(e) => {
            const idx = tabs.findIndex((t) => t.id === activeTab);
            if (idx < 0) return;
            let nextIdx: number | null = null;
            if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
            else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
            else if (e.key === 'Home') nextIdx = 0;
            else if (e.key === 'End') nextIdx = tabs.length - 1;
            if (nextIdx === null) return;
            e.preventDefault();
            setActiveTab(tabs[nextIdx].id);
            setStatusNotice(null);
            const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
            buttons[nextIdx]?.focus();
          }}
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                className={`${styles.sectionTab} ${isActive ? styles.sectionTabActive : ''}`}
                onClick={() => {
                  setActiveTab(tab.id);
                  setStatusNotice(null);
                }}
              >
                {tab.icon}
                <span>{tab.label}</span>
                {tab.countLabel !== undefined && (
                  <span className={styles.tabCounter}>{tab.countLabel}</span>
                )}
              </button>
            );
          })}
        </div>

        {statusNotice && (
          <div
            role={statusNotice.tone === 'coral' ? 'alert' : 'status'}
            className={`${styles.noticeStrip} ${
              statusNotice.tone === 'coral' ? styles.noticeCoral : styles.noticeBlue
            }`}
          >
            <span>{statusNotice.text}</span>
            <button
              type="button"
              className={styles.btnGhost}
              onClick={() => setStatusNotice(null)}
            >
              Dismiss
            </button>
          </div>
        )}

        {(() => {
          const activeFeed =
            activeTab === 'students'
              ? studentFeed
              : activeTab === 'organizations'
                ? orgFeed
                : activeTab === 'admins'
                  ? adminFeed
                  : historyFeed;
          const activeHasRecords =
            activeTab === 'students'
              ? students.length > 0
              : activeTab === 'organizations'
                ? organizations.length > 0
                : activeTab === 'admins'
                  ? adminRoles.length > 0
                  : historyEvents.length > 0;
          const activeSyncedAt =
            activeTab === 'students'
              ? studentSyncedAt
              : activeTab === 'organizations'
                ? orgSyncedAt
                : activeTab === 'admins'
                  ? adminSyncedAt
                  : historySyncedAt;
          const activeLabel =
            activeTab === 'students'
              ? 'Student directory'
              : activeTab === 'organizations'
                ? 'Organization directory'
                : activeTab === 'admins'
                  ? 'Admin registry'
                  : 'Access history';
          if (!activeHasRecords) return null;
          return (
            <RefreshFreshnessBar
              isRefreshing={activeFeed.status === 'loading'}
              isOffline={isOffline}
              errorMessage={
                activeFeed.status === 'unavailable' || activeFeed.status === 'storage_unavailable'
                  ? activeFeed.message || 'Refresh failed.'
                  : null
              }
              lastUpdatedAt={activeSyncedAt}
              onRefresh={handleRefreshActive}
              label={activeLabel}
            />
          );
        })()}

        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
          >
            {activeTab === 'students' && (
              <StudentDirectoryPanel getToken={getToken}
                actor={actor}
                feed={studentFeed}
                users={students}
                searchQuery={studentSearchDraft}
                onSearchQueryChange={setStudentSearchDraft}
                onSubmitSearch={() => {
                  setStudentTokenStack([null]);
                  setStudentPageIndex(0);
                  setStudentSearchApplied(studentSearchDraft.trim());
                }}
                statusFilter={studentStatusFilter}
                onStatusFilterChange={(val) => {
                  setStudentTokenStack([null]);
                  setStudentPageIndex(0);
                  setStudentStatusFilter(val);
                }}
                pageIndex={studentPageIndex}
                hasMore={studentHasMore && Boolean(studentNextToken)}
                lookupMode={studentLookupMode}
                onPrevPage={() => {
                  setStudentPageIndex((idx) => Math.max(0, idx - 1));
                }}
                onNextPage={() => {
                  if (!studentNextToken) return;
                  setStudentTokenStack((prev) => {
                    const next = prev.slice(0, studentPageIndex + 1);
                    next.push(studentNextToken);
                    return next;
                  });
                  setStudentPageIndex((idx) => idx + 1);
                }}
                authProviderAvailable={authProviderAvailable}
                canManageLifecycle={canManageStudentLifecycle}
                busyActionUid={busyStudentUid}
                isOffline={isOffline}
                hasActiveFilters={Boolean(studentSearchApplied) || studentStatusFilter !== 'all'}
                onRetry={handleRefreshActive}
                onResetFilters={() => {
                  setStudentSearchDraft('');
                  setStudentSearchApplied('');
                  setStudentStatusFilter('all');
                  setStudentTokenStack([null]);
                  setStudentPageIndex(0);
                }}
                onExecuteLifecycleAction={handleStudentLifecycleAction}
              />
            )}

            {activeTab === 'organizations' && (
              <OrganizationDirectoryPanel
                feed={orgFeed}
                organizations={organizations}
                searchQuery={orgSearchDraft}
                onSearchQueryChange={setOrgSearchDraft}
                onSubmitSearch={() => {
                  setOrgCursorStack([null]);
                  setOrgPageIndex(0);
                  setOrgSearchApplied(orgSearchDraft.trim());
                }}
                verificationFilter={orgVerificationFilter}
                onVerificationFilterChange={(val) => {
                  setOrgCursorStack([null]);
                  setOrgPageIndex(0);
                  setOrgVerificationFilter(val);
                }}
                lifecycleFilter={orgLifecycleFilter}
                onLifecycleFilterChange={(val) => {
                  setOrgCursorStack([null]);
                  setOrgPageIndex(0);
                  setOrgLifecycleFilter(val);
                }}
                pageIndex={orgPageIndex}
                hasMore={orgHasMore && Boolean(orgNextCursor)}
                onPrevPage={() => {
                  setOrgPageIndex((idx) => Math.max(0, idx - 1));
                }}
                onNextPage={() => {
                  if (!orgNextCursor) return;
                  setOrgCursorStack((prev) => {
                    const next = prev.slice(0, orgPageIndex + 1);
                    next.push(orgNextCursor);
                    return next;
                  });
                  setOrgPageIndex((idx) => idx + 1);
                }}
                selectedOrgId={selectedOrgId}
                onSelectOrg={setSelectedOrgId}
                inspectorDetail={orgInspectorDetail?.organization.id === selectedOrgId ? orgInspectorDetail : null}
                inspectorLoading={orgInspectorLoading}
                inspectorError={orgInspectorError}
                canManageLifecycle={canManageOrgLifecycle}
                busyOrgId={busyOrgId}
                isOffline={isOffline}
                hasActiveFilters={
                  Boolean(orgSearchApplied) ||
                  orgVerificationFilter !== 'all' ||
                  orgLifecycleFilter !== 'all'
                }
                onRetry={handleRefreshActive}
                onRetryInspector={() => setOrgInspectorRetryTick((n) => n + 1)}
                onResetFilters={() => {
                  setOrgSearchDraft('');
                  setOrgSearchApplied('');
                  setOrgVerificationFilter('all');
                  setOrgLifecycleFilter('all');
                  setOrgCursorStack([null]);
                  setOrgPageIndex(0);
                }}
                onExecuteOrgLifecycle={handleOrgLifecycleAction}
                onOpenVerificationWorkspace={onOpenOrganizationVerification}
              />
            )}

            {activeTab === 'admins' && (
              <AdminAccountsPanel
                actor={actor}
                feed={adminFeed}
                backendName={adminBackendName}
                roles={adminRoles}
                canManageAdminRoles={canManageAdminRoles}
                busyMutation={busyAdminMutation}
                isOffline={isOffline}
                onRetry={handleRefreshActive}
                onMutateRole={handleAdminRoleMutation}
              />
            )}

            {activeTab === 'history' && (
              <AccessHistoryPanel
                feed={canViewAuditHistory ? historyFeed : { status: 'unavailable', message: 'Your current role does not include audit log inspection permissions.' }}
                events={canViewAuditHistory ? historyEvents : []}
                searchQuery={historySearchDraft}
                onSearchQueryChange={setHistorySearchDraft}
                onSubmitSearch={() => {
                  setHistoryPageIndex(0);
                  setHistorySearchApplied(historySearchDraft.trim());
                }}
                categoryFilter={historyCategory}
                onCategoryFilterChange={(val) => {
                  setHistoryPageIndex(0);
                  setHistoryCategory(val);
                }}
                pageIndex={historyPageIndex}
                hasMore={historyHasMore}
                boundedTotalLoaded={historyBoundedTotal}
                availability={canViewAuditHistory ? historyAvailability : null}
                isOffline={isOffline}
                isPermissionDenied={!canViewAuditHistory}
                hasActiveFilters={Boolean(historySearchApplied) || historyCategory !== 'all'}
                onRetry={handleRefreshActive}
                onResetFilters={() => {
                  setHistorySearchDraft('');
                  setHistorySearchApplied('');
                  setHistoryCategory('all');
                  setHistoryPageIndex(0);
                }}
                onPrevPage={() => setHistoryPageIndex((idx) => Math.max(0, idx - 1))}
                onNextPage={() => {
                  if (historyHasMore) setHistoryPageIndex((idx) => idx + 1);
                }}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </section>
    </div>
  );
}
export default AdminPeopleOrgsWorkspace;
