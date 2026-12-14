'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Inbox,
  Lock,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import {
  ADMIN_ROLE_LABELS,
  hasAdminPermission,
  type AdminActorIdentity,
} from '@/lib/admin/admin-engine';
import {
  SUPPORT_CATEGORIES,
  SUPPORT_TICKET_STATUSES,
  type AdminSupportTicketView,
  type SupportCategory,
  type SupportEmailDispatchOutcome,
  type SupportTicketStatus,
} from '@/lib/support/support-ticket-types';
import ExperienceState, {
  RefreshFreshnessBar,
  sanitizeUserFacingError,
} from './ExperienceState';

interface AdminSupportInboxWorkspaceProps {
  actor: AdminActorIdentity;
  getToken: () => Promise<string | null>;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Not recorded';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'Not recorded';
  return parsed.toLocaleString([], {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function getStatusBadgeClass(status: SupportTicketStatus): string {
  switch (status) {
    case 'Open':
      return 'bg-[#FF527D]/12 text-[#C4254D] dark:text-[#FF85A3] border border-[#FF527D]/30';
    case 'In Review':
      return 'bg-[#643CFF]/12 text-[#5030D5] dark:text-[#B9A7FF] border border-[#643CFF]/30';
    case 'Awaiting Response':
      return 'bg-[#FFC857]/20 text-[#7A5200] dark:text-[#FFE08C] border border-[#FFC857]/40';
    case 'Resolved':
      return 'bg-[#4263FF]/12 text-[#2944BF] dark:text-[#98ACFF] border border-[#4263FF]/30';
    case 'Closed':
      return 'bg-[var(--sw-soft)] text-[var(--sw-muted)] border border-[var(--sw-border)]';
  }
}

export default function AdminSupportInboxWorkspace({
  actor,
  getToken,
}: AdminSupportInboxWorkspaceProps) {
  const canView = hasAdminPermission(actor.role, 'view_support_tickets');
  const canManage = hasAdminPermission(actor.role, 'manage_support_tickets');

  const getTokenRef = useRef(getToken);
  useEffect(() => {
    getTokenRef.current = getToken;
  }, [getToken]);

  const [tickets, setTickets] = useState<AdminSupportTicketView[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [permissionDeniedError, setPermissionDeniedError] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );
  const [statusFilter, setStatusFilter] = useState<SupportTicketStatus | 'all'>('all');
  const [categoryFilter, setCategoryFilter] = useState<SupportCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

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

  const [draftStatus, setDraftStatus] = useState<SupportTicketStatus>('Open');
  const [draftCategory, setDraftCategory] = useState<SupportCategory>('General question');
  const [draftResolution, setDraftResolution] = useState('');
  const [publicReplyText, setPublicReplyText] = useState('');
  const [internalNoteText, setInternalNoteText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const loadTickets = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setError(null);
    setPermissionDeniedError(false);
    try {
      const token = await getTokenRef.current();
      if (!token) {
        throw new Error('Verified administrative session unavailable.');
      }
      const res = await fetch('/api/v1/admin/support/tickets', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        cache: 'no-store',
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: { tickets?: AdminSupportTicketView[] };
        error?: { message?: string };
      } | null;

      if (res.status === 403) {
        setPermissionDeniedError(true);
      }

      if (!res.ok || !json?.success) {
        throw new Error(
          json?.error?.message || 'Unable to load support inbox from Firestore.'
        );
      }
      const list = json.data?.tickets || [];
      setTickets(list);
      setLastSyncedAt(new Date().toISOString());
      setSelectedId((prev) => {
        if (prev && list.some((t) => t.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      setError(
        sanitizeUserFacingError(
          err instanceof Error ? err.message : null,
          'Support inbox is temporarily unavailable.'
        )
      );
    } finally {
      setLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadTickets(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadTickets]);

  const filteredTickets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tickets.filter((ticket) => {
      if (statusFilter !== 'all' && ticket.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && ticket.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        ticket.referenceCode.toLowerCase().includes(q) ||
        ticket.subject.toLowerCase().includes(q) ||
        (ticket.contactEmail || '').toLowerCase().includes(q) ||
        ticket.requesterDisplayName.toLowerCase().includes(q) ||
        (ticket.opportunityId || '').toLowerCase().includes(q)
      );
    });
  }, [tickets, statusFilter, categoryFilter, searchQuery]);

  const selectedTicket = useMemo(() => {
    return (
      filteredTickets.find((t) => t.id === selectedId) ||
      tickets.find((t) => t.id === selectedId) ||
      filteredTickets[0] ||
      null
    );
  }, [filteredTickets, tickets, selectedId]);

  // Reset the editor before rendering a different ticket or revision.
  // A delayed effect could briefly associate a previous ticket's reply with the new selection.
  const editorKey = selectedTicket ? JSON.stringify([selectedTicket.id, selectedTicket.updatedAt]) : null;
  const [previousEditorKey, setPreviousEditorKey] = useState<string | null>(null);
  if (previousEditorKey !== editorKey) {
    setPreviousEditorKey(editorKey);
    setDraftStatus(selectedTicket?.status ?? 'Open');
    setDraftCategory(selectedTicket?.category ?? 'General question');
    setDraftResolution(selectedTicket?.resolutionSummary ?? '');
    setPublicReplyText('');
    setInternalNoteText('');
  }

  const summaryCounts = useMemo(() => {
    return {
      total: tickets.length,
      open: tickets.filter((t) => t.status === 'Open').length,
      inReview: tickets.filter((t) => t.status === 'In Review').length,
      awaiting: tickets.filter((t) => t.status === 'Awaiting Response').length,
      resolved: tickets.filter((t) => t.status === 'Resolved' || t.status === 'Closed')
        .length,
    };
  }, [tickets]);

  async function handleSubmitUpdate(claimOnly = false) {
    if (!selectedTicket || !canManage || submitting) return;
    setSubmitting(true);
    setActionFeedback(null);
    try {
      const token = await getTokenRef.current();
      if (!token) {
        throw new Error('Administrative authentication required.');
      }

      const payload: Record<string, unknown> = {
        ticketId: selectedTicket.id,
      };

      if (claimOnly) {
        payload.claimTicket = true;
      } else {
        if (draftStatus !== selectedTicket.status) {
          payload.status = draftStatus;
        }
        if (draftCategory !== selectedTicket.category) {
          payload.category = draftCategory;
        }
        if (
          draftResolution.trim() !== (selectedTicket.resolutionSummary || '').trim()
        ) {
          payload.resolutionSummary = draftResolution.trim();
        }
        if (publicReplyText.trim()) {
          payload.publicReply = publicReplyText.trim();
        }
        if (internalNoteText.trim()) {
          payload.internalNote = internalNoteText.trim();
        }
      }

      const res = await fetch('/api/v1/admin/support/tickets', {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: {
          ticket?: AdminSupportTicketView;
          emailOutcome?: SupportEmailDispatchOutcome | null;
        };
        error?: { message?: string };
      } | null;

      if (!res.ok || !json?.success || !json.data?.ticket) {
        throw new Error(
          json?.error?.message || 'Unable to update support ticket.'
        );
      }

      const updatedTicket = json.data.ticket;
      setTickets((prev) =>
        prev.map((item) => (item.id === updatedTicket.id ? updatedTicket : item))
      );
      setPublicReplyText('');
      setInternalNoteText('');

      let emailNote = '';
      if (json.data.emailOutcome?.dispatched) {
        emailNote = ' Email notification dispatched.';
      } else if (json.data.emailOutcome?.statusLabel === 'provider_unconfigured') {
        emailNote =
          ' Email notification skipped because transactional email credentials are not configured; reply is saved on the ticket thread.';
      }

      setActionFeedback({
        type: 'success',
        text: `Updated ${updatedTicket.referenceCode} (${updatedTicket.status}).${emailNote}`,
      });
    } catch (err) {
      setActionFeedback({
        type: 'error',
        text: sanitizeUserFacingError(
          err instanceof Error ? err.message : null,
          'Failed to update support ticket.'
        ),
      });
    } finally {
      setSubmitting(false);
    }
  }

  if (!canView) {
    return (
      <ExperienceState
        kind="permission-denied"
        variant="section"
        title="Support inbox access restricted"
        description={`Your administrative role (${ADMIN_ROLE_LABELS[actor.role]}) does not include support inbox permissions.`}
      />
    );
  }

  return (
    <div className="space-y-5" data-testid="admin-support-inbox">
      <div className="support-surface p-6 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--sw-accent)]">
            <Inbox className="w-4 h-4" />
            <span>Help & Support Inbox</span>
          </div>
          <h1 className="font-display font-bold text-2xl text-[var(--sw-ink)]">
            Support Tickets & Staff Triage
          </h1>
          <p className="text-sm text-[var(--sw-muted)] max-w-2xl">
            Inspect student and guest support inquiries, reply on the public thread,
            and keep internal staff triage notes strictly separated from requester views.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadTickets()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--sw-soft)] hover:bg-[var(--sw-border)] text-[var(--sw-ink)] border border-[var(--sw-border)] transition-colors cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{loading ? 'Refreshing...' : 'Refresh inbox'}</span>
        </button>
      </div>

      {/* Summary Metrics */}
      {(() => {
        const countsUnavailable = tickets.length === 0 && (loading || Boolean(error) || !lastSyncedAt);
        return (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="support-surface p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--sw-muted)]">
                Total recorded
              </p>
              <p className="font-display font-bold text-2xl text-[var(--sw-ink)] mt-1 tabular-nums">
                {countsUnavailable ? '--' : summaryCounts.total}
              </p>
            </div>
            <div className="support-surface p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#C4254D] dark:text-[#FF85A3]">
                Open
              </p>
              <p className="font-display font-bold text-2xl text-[var(--sw-ink)] mt-1 tabular-nums">
                {countsUnavailable ? '--' : summaryCounts.open}
              </p>
            </div>
            <div className="support-surface p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--sw-accent)]">
                In Review
              </p>
              <p className="font-display font-bold text-2xl text-[var(--sw-ink)] mt-1 tabular-nums">
                {countsUnavailable ? '--' : summaryCounts.inReview}
              </p>
            </div>
            <div className="support-surface p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9A6700] dark:text-[#FFC857]">
                Awaiting Response
              </p>
              <p className="font-display font-bold text-2xl text-[var(--sw-ink)] mt-1 tabular-nums">
                {countsUnavailable ? '--' : summaryCounts.awaiting}
              </p>
            </div>
            <div className="support-surface p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#2944BF] dark:text-[#98ACFF]">
                Resolved / Closed
              </p>
              <p className="font-display font-bold text-2xl text-[var(--sw-ink)] mt-1 tabular-nums">
                {countsUnavailable ? '--' : summaryCounts.resolved}
              </p>
            </div>
          </div>
        );
      })()}

      {tickets.length > 0 && (
        <RefreshFreshnessBar
          isRefreshing={loading}
          isOffline={isOffline}
          errorMessage={error}
          lastUpdatedAt={lastSyncedAt}
          onRefresh={() => void loadTickets()}
          label="Support inbox"
        />
      )}

      {actionFeedback && (
        <div
          role="status"
          className={`rounded-xl px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
            actionFeedback.type === 'success'
              ? 'support-status-ok'
              : 'support-status-err'
          }`}
        >
          <span className="flex items-center gap-2">
            {actionFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <ShieldAlert className="w-4 h-4 shrink-0" />
            )}
            <span>{actionFeedback.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            className="underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Search & Filters */}
      <div className="support-surface p-4 grid grid-cols-1 md:grid-cols-4 gap-3">
        <div className="md:col-span-2 relative">
          <Search className="w-4 h-4 text-[var(--sw-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search reference code, subject, requester email, or listing ID..."
            aria-label="Search support tickets"
            className="w-full pl-9 pr-3 py-2 rounded-xl text-xs bg-[var(--sw-soft)] border border-[var(--sw-border)] text-[var(--sw-ink)] focus:outline-none focus:border-[var(--sw-accent)]"
          />
        </div>
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as SupportTicketStatus | 'all')
          }
          className="px-3 py-2 rounded-xl text-xs bg-[var(--sw-soft)] border border-[var(--sw-border)] text-[var(--sw-ink)]"
        >
          <option value="all">All statuses</option>
          {SUPPORT_TICKET_STATUSES.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(e) =>
            setCategoryFilter(e.target.value as SupportCategory | 'all')
          }
          className="px-3 py-2 rounded-xl text-xs bg-[var(--sw-soft)] border border-[var(--sw-border)] text-[var(--sw-ink)]"
        >
          <option value="all">All categories</option>
          {SUPPORT_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Queue */}
        <div className="lg:col-span-5 space-y-2.5">
          {loading && tickets.length === 0 ? (
            <ExperienceState
              kind="loading"
              variant="section"
              skeleton="list"
              skeletonCount={4}
              title="Loading authoritative support queue..."
              description="Retrieving student and guest support inquiries."
            />
          ) : error && tickets.length === 0 ? (
            <ExperienceState
              kind={permissionDeniedError ? 'permission-denied' : isOffline ? 'offline' : 'unavailable'}
              variant="section"
              title={
                permissionDeniedError
                  ? 'Support inbox permission denied'
                  : isOffline
                    ? 'You appear to be offline'
                    : 'Support inbox unavailable'
              }
              description={
                isOffline
                  ? 'Reconnect to load support tickets.'
                  : error
              }
              onRetry={permissionDeniedError ? undefined : () => void loadTickets()}
            />
          ) : filteredTickets.length === 0 ? (
            (() => {
              const hasActiveFilters =
                Boolean(searchQuery.trim()) ||
                statusFilter !== 'all' ||
                categoryFilter !== 'all';
              return (
                <ExperienceState
                  kind={hasActiveFilters ? 'no-search-results' : 'empty'}
                  variant="section"
                  compact
                  title={
                    hasActiveFilters
                      ? 'No support tickets match the current filter'
                      : 'No support tickets recorded yet'
                  }
                  description={
                    hasActiveFilters
                      ? 'Reset search or status/category filters to view recorded support requests.'
                      : 'Support inquiries submitted from the Help Center will appear here.'
                  }
                  onSecondaryAction={
                    hasActiveFilters
                      ? () => {
                          setSearchQuery('');
                          setStatusFilter('all');
                          setCategoryFilter('all');
                        }
                      : undefined
                  }
                  secondaryActionLabel={hasActiveFilters ? 'Reset filters' : undefined}
                />
              );
            })()
          ) : (
            filteredTickets.map((ticket) => {
              const active = selectedTicket?.id === ticket.id;
              return (
                <button
                  key={ticket.id}
                  type="button"
                  onClick={() => setSelectedId(ticket.id)}
                  disabled={submitting}
                  className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer space-y-2 ${
                    active
                      ? 'bg-[var(--sw-surface)] border-[var(--sw-accent)] shadow-sm'
                      : 'bg-[var(--sw-surface)] border-[var(--sw-border)] hover:border-[var(--sw-accent)]/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-[var(--sw-accent)]">
                      {ticket.referenceCode}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${getStatusBadgeClass(
                        ticket.status
                      )}`}
                    >
                      {ticket.status}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-[var(--sw-ink)] line-clamp-1">
                    {ticket.subject}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--sw-muted)]">
                    <span>
                      {ticket.category} · {ticket.requesterType === 'authenticated' ? 'Signed-in' : 'Guest'}
                    </span>
                    <span>{formatDateTime(ticket.updatedAt)}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right Detail Inspector */}
        <div className="lg:col-span-7">
          {!selectedTicket ? (
            <ExperienceState
              kind={error && tickets.length === 0 ? (isOffline ? 'offline' : 'unavailable') : 'empty'}
              variant="section"
              compact
              title={
                error && tickets.length === 0
                  ? 'Ticket inspector unavailable'
                  : 'Select a support ticket'
              }
              description={
                error && tickets.length === 0
                  ? 'Retry loading the support queue to inspect ticket conversations.'
                  : 'Choose a support ticket from the queue to inspect messages, internal notes, and resolution controls.'
              }
            />
          ) : (
            <div className="support-surface p-6 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--sw-border)] pb-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[var(--sw-accent)]">
                      {selectedTicket.referenceCode}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${getStatusBadgeClass(
                        selectedTicket.status
                      )}`}
                    >
                      {selectedTicket.status}
                    </span>
                    <span className="text-xs text-[var(--sw-muted)]">
                      {selectedTicket.category}
                    </span>
                  </div>
                  <h2 className="font-display font-bold text-lg text-[var(--sw-ink)]">
                    {selectedTicket.subject}
                  </h2>
                  <p className="text-xs text-[var(--sw-muted)]">
                    Requester: <strong className="text-[var(--sw-ink)]">{selectedTicket.requesterDisplayName}</strong>
                    {selectedTicket.contactEmail ? ` (${selectedTicket.contactEmail})` : ''}
                    {selectedTicket.opportunityId
                      ? ` · Opportunity ID: ${selectedTicket.opportunityId}`
                      : ''}
                  </p>
                  <p className="text-[11px] text-[var(--sw-muted)]">
                    Opened {formatDateTime(selectedTicket.createdAt)} · Updated{' '}
                    {formatDateTime(selectedTicket.updatedAt)}
                    {selectedTicket.assignedToEmail
                      ? ` · Assigned to ${selectedTicket.assignedToEmail}`
                      : ''}
                  </p>
                </div>

                {canManage && !selectedTicket.assignedToUid && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleSubmitUpdate(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--sw-soft)] hover:bg-[var(--sw-border)] text-[var(--sw-ink)] border border-[var(--sw-border)] cursor-pointer disabled:opacity-50"
                  >
                    <UserCheck className="w-3.5 h-3.5 text-[var(--sw-accent)]" />
                    <span>Claim ticket</span>
                  </button>
                )}
              </div>

              {/* Public Thread */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--sw-ink)] flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5 text-[var(--sw-accent)]" />
                    <span>Requester Conversation (Visible to User)</span>
                  </h3>
                </div>
                <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                  {selectedTicket.messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                        msg.authorRole === 'support'
                          ? 'bg-[#643CFF]/8 border-[#643CFF]/25'
                          : 'bg-[var(--sw-soft)] border-[var(--sw-border)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[var(--sw-muted)]">
                        <span className="text-[var(--sw-ink)]">{msg.authorLabel}</span>
                        <span>{formatDateTime(msg.createdAt)}</span>
                      </div>
                      <p className="text-[var(--sw-ink)] whitespace-pre-wrap leading-relaxed">
                        {msg.body}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Separate Private Internal Staff Notes */}
              <div className="space-y-3 rounded-2xl border border-[#FFC857]/40 bg-[#FFC857]/8 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--sw-ink)] flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-[#9A6700] dark:text-[#FFC857]" />
                    <span>Internal Admin Notes (Staff-Only, Never Exposed to User)</span>
                  </h3>
                  <span className="text-[11px] text-[var(--sw-muted)]">
                    {selectedTicket.internalNotes.length} recorded
                  </span>
                </div>
                {selectedTicket.internalNotes.length === 0 ? (
                  <p className="text-xs text-[var(--sw-muted)]">
                    No internal notes recorded yet.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {selectedTicket.internalNotes.map((note) => (
                      <div
                        key={note.id}
                        className="p-3 rounded-xl bg-[var(--sw-surface)] border border-[var(--sw-border)] text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--sw-muted)]">
                          <span className="font-semibold text-[var(--sw-ink)]">
                            {note.authorEmail || note.authorUid} ({note.authorRole})
                          </span>
                          <span>{formatDateTime(note.createdAt)}</span>
                        </div>
                        <p className="text-[var(--sw-ink)] whitespace-pre-wrap">
                          {note.body}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Management Controls */}
              {canManage ? (
                <div className="space-y-4 border-t border-[var(--sw-border)] pt-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="space-y-1 text-xs">
                      <span className="font-semibold text-[var(--sw-ink)]">Status</span>
                      <select
                        value={draftStatus}
                        onChange={(e) =>
                          setDraftStatus(e.target.value as SupportTicketStatus)
                        }
                        className="w-full px-3 py-2 rounded-xl bg-[var(--sw-soft)] border border-[var(--sw-border)] text-[var(--sw-ink)]"
                      >
                        {SUPPORT_TICKET_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1 text-xs">
                      <span className="font-semibold text-[var(--sw-ink)]">Category</span>
                      <select
                        value={draftCategory}
                        onChange={(e) =>
                          setDraftCategory(e.target.value as SupportCategory)
                        }
                        className="w-full px-3 py-2 rounded-xl bg-[var(--sw-soft)] border border-[var(--sw-border)] text-[var(--sw-ink)]"
                      >
                        {SUPPORT_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <label className="block space-y-1 text-xs">
                    <span className="font-semibold text-[var(--sw-ink)]">
                      Public reply to requester (optional)
                    </span>
                    <textarea
                      rows={3}
                      value={publicReplyText}
                      onChange={(e) => setPublicReplyText(e.target.value)}
                      placeholder="Write a concise, helpful response visible to the ticket requester..."
                      className="w-full px-3 py-2 rounded-xl bg-[var(--sw-soft)] border border-[var(--sw-border)] text-[var(--sw-ink)] focus:outline-none focus:border-[var(--sw-accent)]"
                    />
                  </label>

                  <label className="block space-y-1 text-xs">
                    <span className="font-semibold text-[var(--sw-ink)]">
                      Internal staff note (private, never shown to user)
                    </span>
                    <textarea
                      rows={2}
                      value={internalNoteText}
                      onChange={(e) => setInternalNoteText(e.target.value)}
                      placeholder="Add internal triage context or investigation steps..."
                      className="w-full px-3 py-2 rounded-xl bg-[var(--sw-soft)] border border-[var(--sw-border)] text-[var(--sw-ink)] focus:outline-none focus:border-[var(--sw-accent)]"
                    />
                  </label>

                  <label className="block space-y-1 text-xs">
                    <span className="font-semibold text-[var(--sw-ink)]">
                      Resolution summary (recorded on ticket when resolved/closed)
                    </span>
                    <input
                      type="text"
                      value={draftResolution}
                      onChange={(e) => setDraftResolution(e.target.value)}
                      placeholder="Summary of resolution or action taken..."
                      className="w-full px-3 py-2 rounded-xl bg-[var(--sw-soft)] border border-[var(--sw-border)] text-[var(--sw-ink)] focus:outline-none focus:border-[var(--sw-accent)]"
                    />
                  </label>

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleSubmitUpdate(false)}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-[var(--sw-action)] text-white hover:opacity-95 transition-opacity cursor-pointer disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{submitting ? 'Saving update...' : 'Save ticket update'}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="text-xs text-[var(--sw-muted)] border-t border-[var(--sw-border)] pt-4">
                  Read-only mode ({ADMIN_ROLE_LABELS[actor.role]}). Ticket replies and
                  status updates require support management permissions.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
