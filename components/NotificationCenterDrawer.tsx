'use client';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Bell,
  CheckCheck,
  Clock,
  ExternalLink,
  Mail,
  SlidersHorizontal,
  Trash2,
  X,
  AlertTriangle,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import {
  StudentNotificationItem,
  NotificationCenterTabId,
  filterNotificationsByTab,
  PersonalizedDigestPayload,
  getHonestDeliveryCapabilitiesReport,
} from '@/lib/tracker/deadline-notification-engine';
import { Button } from '@/components/ui/design-system';
import { NotificationInboxArtwork } from '@/components/D04Illustrations';
import ExperienceState, { sanitizeUserFacingError } from '@/components/ExperienceState';

export interface NotificationCenterDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  notifications: StudentNotificationItem[];
  unreadCount: number;
  criticalCount: number;
  quietHoursActive: boolean;
  quietHoursSummary: string;
  digest: PersonalizedDigestPayload;
  digestOutboxStatusLabel: string | null;
  onQueueDigestToOutbox: () => void;
  onToggleRead: (idempotencyKey: string, nextRead: boolean) => void;
  onDismissNotification: (idempotencyKey: string) => void;
  onMarkAllRead: () => void;
  onNavigateDeepLink: (target: StudentNotificationItem['deepLinkTarget']) => void;
  onOpenNotificationSettings: () => void;
  browserPermission: NotificationPermission | 'unsupported';
  isLoading?: boolean;
  isOffline?: boolean;
  errorMessage?: string | null;
  onRefresh?: () => void;
}

const NOTIFICATION_TABS: {
  id: NotificationCenterTabId;
  label: string;
}[] = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'deadlines', label: 'Deadlines' },
  { id: 'applications', label: 'Applications' },
  { id: 'updates', label: 'Matches & Programs' },
];

function getPriorityStyle(priority: StudentNotificationItem['priority']): {
  badgeTextClass: string;
  unreadSurfaceClass: string;
} {
  switch (priority) {
    case 'critical':
      return {
        badgeTextClass: 'text-[var(--sw-coral)]',
        unreadSurfaceClass: 'border-[var(--sw-coral-border)] bg-[var(--sw-surface)]',
      };
    case 'high':
      return {
        badgeTextClass: 'text-[var(--sw-amber)]',
        unreadSurfaceClass: 'border-[var(--sw-border-strong)] bg-[var(--sw-surface)]',
      };
    case 'normal':
      return {
        badgeTextClass: 'text-[var(--sw-sky)]',
        unreadSurfaceClass: 'border-[var(--sw-border-strong)] bg-[var(--sw-surface)]',
      };
    case 'informational':
      return {
        badgeTextClass: 'text-[var(--sw-muted)]',
        unreadSurfaceClass: 'border-[var(--sw-border)] bg-[var(--sw-surface)]',
      };
  }
}

function getCategoryLabel(tab: StudentNotificationItem['categoryTab']): string {
  switch (tab) {
    case 'deadlines':
      return 'Deadline reminder';
    case 'applications':
      return 'Application update';
    case 'updates':
      return 'Match & program alert';
    default:
      return 'Update';
  }
}

export function NotificationCenterDrawer({
  isOpen,
  onClose,
  notifications,
  unreadCount,
  criticalCount,
  quietHoursActive,
  quietHoursSummary,
  digest,
  digestOutboxStatusLabel,
  onQueueDigestToOutbox,
  onToggleRead,
  onDismissNotification,
  onMarkAllRead,
  onNavigateDeepLink,
  onOpenNotificationSettings,
  browserPermission,
  isLoading = false,
  isOffline = false,
  errorMessage = null,
  onRefresh,
}: NotificationCenterDrawerProps) {
  const [activeTab, setActiveTab] = useState<NotificationCenterTabId>('all');
  const [showDigestPreview, setShowDigestPreview] = useState(false);
  const prefersReducedMotion = useReducedMotion();

  const visibleItems = useMemo(
    () => filterNotificationsByTab(notifications, activeTab),
    [notifications, activeTab]
  );

  const { priorityItems, standardItems } = useMemo(() => {
    const priority: StudentNotificationItem[] = [];
    const standard: StudentNotificationItem[] = [];
    for (const item of visibleItems) {
      if (item.priority === 'critical' || item.priority === 'high') {
        priority.push(item);
      } else {
        standard.push(item);
      }
    }
    return { priorityItems: priority, standardItems: standard };
  }, [visibleItems]);

  const capabilities = useMemo(
    () =>
      getHonestDeliveryCapabilitiesReport({
        browserSupported: browserPermission !== 'unsupported',
        browserPermission,
        emailProviderConfigured: false,
      }),
    [browserPermission]
  );

  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const previous =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.getClientRects().length > 0 && el.tabIndex >= 0);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        event.preventDefault();
        return;
      }
      if (
        event.shiftKey &&
        (document.activeElement === first ||
          !dialogRef.current.contains(document.activeElement))
      ) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last ||
          !dialogRef.current.contains(document.activeElement))
      ) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previous?.isConnected) previous.focus();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const renderNotificationCard = (item: StudentNotificationItem) => {
    const pStyle = getPriorityStyle(item.priority);
    return (
      <article
        key={item.idempotencyKey}
        data-testid={`notif-item-${item.id}`}
        data-unread={!item.isRead}
        className={`support-notification-item rounded-2xl border p-4 sm:p-5 transition-colors space-y-3 ${
          !item.isRead ? pStyle.unreadSurfaceClass : ''
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[var(--sw-muted)]">
            <span className={`font-semibold ${pStyle.badgeTextClass}`}>
              {item.priorityBadgeLabel} Priority
            </span>
            <span aria-hidden="true">·</span>
            <span>{getCategoryLabel(item.categoryTab)}</span>
            {item.organization && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[var(--sw-ink)] font-medium">
                  {item.organization}
                </span>
              </>
            )}
            {!item.isRead && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[var(--sw-accent)] font-semibold">Unread</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-auto">
            <button
              type="button"
              onClick={() => onToggleRead(item.idempotencyKey, !item.isRead)}
              title={item.isRead ? 'Mark as unread' : 'Mark as read'}
              className="px-3 py-1.5 min-h-[44px] sm:min-h-[36px] rounded-lg text-xs font-medium text-[var(--sw-muted)] hover:text-[var(--sw-ink)] hover:bg-[var(--sw-soft)] transition-colors cursor-pointer whitespace-nowrap"
            >
              {item.isRead ? 'Mark unread' : 'Mark read'}
            </button>
            <button
              type="button"
              onClick={() => onDismissNotification(item.idempotencyKey)}
              title="Dismiss notification"
              aria-label={`Dismiss ${item.title}`}
              className="p-2 min-w-[44px] min-h-[44px] rounded-xl text-[var(--sw-muted)] hover:text-[var(--sw-coral)] hover:bg-[var(--sw-coral-bg)] transition-colors cursor-pointer grid place-items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sw-accent)]"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <h3 className="font-display font-bold text-[15px] text-[var(--sw-ink)] leading-snug">
            {item.title}
          </h3>
          <p className="text-sm text-[var(--sw-muted)] leading-relaxed">
            {item.message}
          </p>
        </div>

        <div className="pt-3 border-t border-[var(--sw-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[var(--sw-muted)]">
          <div className="space-y-1 min-w-0">
            <p className="leading-relaxed">
              <strong className="text-[var(--sw-ink)] font-semibold">
                Why alerted:
              </strong>{' '}
              {item.whyAlerted}
            </p>
            {item.deadlineLabel && (
              <p className="font-mono tabular-nums text-[var(--sw-sky)] font-medium">
                Target date: {item.deadlineLabel}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              onToggleRead(item.idempotencyKey, true);
              onNavigateDeepLink(item.deepLinkTarget);
            }}
            className="px-3.5 py-2 min-h-[40px] w-full sm:w-auto justify-center rounded-xl text-xs font-semibold bg-[var(--sw-soft)] text-[var(--sw-accent)] border border-[var(--sw-border)] hover:bg-[var(--sw-action)] hover:text-white transition-colors inline-flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sw-accent)]"
          >
            <span>{item.nextActionLabel}</span>
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </article>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs"
      ref={dialogRef}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="notification-center-title"
      data-testid="notification-center-drawer"
    >
      <motion.div
        initial={prefersReducedMotion ? false : { x: 36, opacity: 0.92 }}
        animate={{ x: 0, opacity: 1 }}
        transition={
          prefersReducedMotion
            ? { duration: 0 }
            : { duration: 0.22, ease: [0.22, 1, 0.36, 1] }
        }
        className="support-workspace support-notification-panel w-full max-w-xl h-dvh min-h-0 flex flex-col shadow-2xl overscroll-contain"
      >
        <header className="support-notification-header px-4 sm:px-6 py-3.5 sm:py-5 border-b flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
              <h2
                id="notification-center-title"
                className="font-display font-extrabold text-2xl sm:text-[26px] text-[var(--sw-ink)] tracking-tight leading-tight"
              >
                Notifications{' '}
                <em
                  className="font-normal italic text-[var(--sw-accent)]"
                  style={{ fontFamily: 'var(--eiq-serif)' }}
                >
                  inbox.
                </em>
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-[var(--sw-muted)] flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-mono tabular-nums font-semibold text-[var(--sw-accent)]">
                {unreadCount} unread
              </span>
              {criticalCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums font-semibold text-[var(--sw-coral)]">
                    {criticalCount} urgent
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>Deadlines, matches &amp; followed programs</span>
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                disabled={isLoading || Boolean(errorMessage)}
                data-testid="notif-mark-all-read"
                className="px-3.5 py-2 min-h-[44px] rounded-xl text-xs font-semibold bg-[var(--sw-soft)] text-[var(--sw-accent)] border border-[var(--sw-border)] hover:bg-[var(--sw-action)] hover:text-white transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <CheckCheck className="w-4 h-4" aria-hidden="true" />
                <span>Mark all read</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenNotificationSettings}
              title="Notification & Quiet Hours Settings"
              aria-label="Notification settings"
              className="p-2 min-w-[44px] min-h-[44px] rounded-xl text-[var(--sw-muted)] hover:text-[var(--sw-ink)] hover:bg-[var(--sw-soft)] border border-[var(--sw-border)] transition-colors cursor-pointer grid place-items-center"
            >
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onClose}
              ref={closeRef}
              aria-label="Close Notification Center"
              className="p-2 min-w-[44px] min-h-[44px] rounded-xl text-[var(--sw-muted)] hover:text-[var(--sw-ink)] hover:bg-[var(--sw-soft)] border border-[var(--sw-border)] transition-colors cursor-pointer grid place-items-center"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="px-4 sm:px-6 py-3 bg-[var(--sw-bg)] border-b border-[var(--sw-border)] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-[var(--sw-muted)]">
            <Clock
              className="w-4 h-4 text-[var(--sw-accent)] shrink-0"
              aria-hidden="true"
            />
            <span>
              Quiet hours:{' '}
              <strong className="text-[var(--sw-ink)] font-semibold">
                {quietHoursSummary}
              </strong>
            </span>
            {quietHoursActive && (
              <span className="text-[var(--sw-amber)] font-semibold">
                · Active (non-urgent deferred)
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowDigestPreview((prev) => !prev)}
            data-testid="notif-toggle-digest-preview"
            aria-expanded={showDigestPreview}
            className="text-xs font-semibold text-[var(--sw-accent)] hover:underline transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 py-1"
          >
            <Mail className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {showDigestPreview
                ? 'Hide digest preview'
                : `${digest.cadence} digest (${digest.totalEntriesCount})`}
            </span>
          </button>
        </div>

        {showDigestPreview && (
          <div
            className="px-4 sm:px-6 py-4 bg-[var(--sw-soft)] border-b border-[var(--sw-border)] space-y-3"
            data-testid="notif-digest-preview-panel"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="font-display font-bold text-sm text-[var(--sw-ink)]">
                  {digest.windowLabel}
                </h3>
                <p className="text-xs text-[var(--sw-muted)] leading-relaxed">
                  {digest.deliveryReadiness.honestCapabilityNotice}
                </p>
              </div>
              {!digest.isDisabled && digest.totalEntriesCount > 0 && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={onQueueDigestToOutbox}
                  iconLeft={<Mail className="w-3.5 h-3.5" />}
                >
                  Request email digest
                </Button>
              )}
            </div>

            {digestOutboxStatusLabel && (
              <p className="text-xs font-mono text-[var(--sw-sky)] bg-[var(--sw-surface)] px-3 py-2 rounded-xl border border-[var(--sw-border)]">
                Outbox status: {digestOutboxStatusLabel}
              </p>
            )}

            {digest.isDisabled ? (
              <p className="text-xs text-[var(--sw-muted)]">
                Your digest preference is set to <strong>Paused</strong>. Enable
                Daily or Weekly summaries in Notification Settings.
              </p>
            ) : digest.totalEntriesCount === 0 ? (
              <p className="text-xs text-[var(--sw-muted)]">
                No upcoming deadlines or pending follow-ups in this digest window.
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[var(--sw-muted)] pt-1">
                <span>
                  <strong className="font-mono tabular-nums text-sm text-[var(--sw-ink)]">
                    {digest.sections.upcomingDeadlines.length}
                  </strong>{' '}
                  upcoming deadlines
                </span>
                <span>
                  <strong className="font-mono tabular-nums text-sm text-[var(--sw-amber)]">
                    {digest.sections.deadlineChanges.length}
                  </strong>{' '}
                  deadline changes
                </span>
                <span>
                  <strong className="font-mono tabular-nums text-sm text-[var(--sw-accent)]">
                    {digest.sections.newRelevantOpportunities.length}
                  </strong>{' '}
                  eligible matches
                </span>
                <span>
                  <strong className="font-mono tabular-nums text-sm text-[var(--sw-sky)]">
                    {digest.sections.pendingFollowUps.length +
                      digest.sections.preparationTasks.length}
                  </strong>{' '}
                  follow-ups &amp; tasks
                </span>
              </div>
            )}
          </div>
        )}

        <div
          className="px-4 sm:px-6 py-3 bg-[var(--sw-surface)] border-b border-[var(--sw-border)] flex items-center gap-2 overflow-x-auto"
          role="tablist"
          aria-label="Notification Center filter views"
          onKeyDown={(e) => {
            const idx = NOTIFICATION_TABS.findIndex((t) => t.id === activeTab);
            if (idx < 0) return;
            let nextIdx: number | null = null;
            if (e.key === 'ArrowRight') nextIdx = (idx + 1) % NOTIFICATION_TABS.length;
            else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + NOTIFICATION_TABS.length) % NOTIFICATION_TABS.length;
            else if (e.key === 'Home') nextIdx = 0;
            else if (e.key === 'End') nextIdx = NOTIFICATION_TABS.length - 1;
            if (nextIdx === null) return;
            e.preventDefault();
            setActiveTab(NOTIFICATION_TABS[nextIdx].id);
            const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
            buttons[nextIdx]?.focus();
          }}
        >
          {NOTIFICATION_TABS.map((t) => {
            const count = filterNotificationsByTab(notifications, t.id).length;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                data-testid={`notif-tab-${t.id}`}
                onClick={() => setActiveTab(t.id)}
                className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sw-accent)] ${
                  active
                    ? 'bg-[var(--sw-action)] text-white shadow-xs'
                    : 'bg-[var(--sw-bg)] text-[var(--sw-muted)] hover:text-[var(--sw-ink)] border border-[var(--sw-border)]'
                }`}
              >
                <span>{t.label}</span>
                <span className="font-mono text-xs tabular-nums opacity-85">
                  ({count})
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5 space-y-6">
          {(errorMessage || isOffline) && notifications.length === 0 ? (
            <ExperienceState
              kind={isOffline ? 'offline' : 'unavailable'}
              variant="section"
              headingLevel="h3"
              compact={true}
              title={
                isOffline
                  ? 'You appear to be offline'
                  : 'Unable to load notifications'
              }
              description={sanitizeUserFacingError(
                errorMessage,
                'Live deadline alerts could not be refreshed right now.'
              )}
              onRetry={onRefresh}
              retryLabel="Retry"
            />
          ) : isLoading ? (
            <ExperienceState
              kind="loading"
              variant="section"
              headingLevel="h3"
              skeleton="list"
              skeletonCount={3}
              title="Checking notifications"
              description="Syncing upcoming deadlines and saved reminders."
            />
          ) : visibleItems.length === 0 ? (
            <div
              className="rounded-2xl border border-[var(--sw-border)] bg-[var(--sw-surface)] px-6 py-9 text-center flex flex-col items-center gap-4"
              data-testid="notif-empty-state"
            >
              <div className="w-36 sm:w-44">
                <NotificationInboxArtwork />
              </div>
              <div className="space-y-1.5 max-w-sm">
                <h3 className="font-display font-bold text-lg text-[var(--sw-ink)]">
                  {activeTab === 'unread'
                    ? 'You are all caught up.'
                    : 'Nothing waiting in this view.'}
                </h3>
                <p className="text-sm text-[var(--sw-muted)] leading-relaxed">
                  {activeTab === 'unread'
                    ? 'Every deadline alert, application follow-up, and verified program update has been reviewed.'
                    : 'Save opportunities, follow recurring programs, or add personal reminders to receive timely alerts here.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                {activeTab !== 'all' && notifications.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('all')}
                    className="px-4 py-2 min-h-[40px] rounded-xl text-xs font-semibold bg-[var(--sw-action)] text-white hover:opacity-95 transition-opacity cursor-pointer"
                  >
                    Show all ({notifications.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenNotificationSettings}
                  className="px-4 py-2 min-h-[40px] rounded-xl text-xs font-semibold bg-[var(--sw-soft)] text-[var(--sw-accent)] border border-[var(--sw-border)] hover:bg-[var(--sw-surface)] transition-colors cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Manage alert preferences</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {priorityItems.length > 0 && (
                <section
                  aria-label="Needs attention"
                  data-testid="notif-group-priority"
                  className="space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 px-1">
                    <h3 className="font-display font-bold text-xs uppercase tracking-[0.09em] text-[var(--sw-coral)]">
                      Needs attention
                    </h3>
                    <span className="font-mono text-xs tabular-nums text-[var(--sw-muted)]">
                      {priorityItems.length}
                    </span>
                  </div>
                  <div className="space-y-3">
                    {priorityItems.map(renderNotificationCard)}
                  </div>
                </section>
              )}

              {standardItems.length > 0 && (
                <section
                  aria-label="Matches and updates"
                  data-testid="notif-group-updates"
                  className="space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 px-1">
                    <h3 className="font-display font-bold text-xs uppercase tracking-[0.09em] text-[var(--sw-muted)]">
                      Matches &amp; updates
                    </h3>
                    <span className="font-mono text-xs tabular-nums text-[var(--sw-muted)]">
                      {standardItems.length}
                    </span>
                  </div>
                  <div className="space-y-3">
                    {standardItems.map(renderNotificationCard)}
                  </div>
                </section>
              )}
            </>
          )}
        </div>

        <footer
          data-testid="notif-delivery-status-footer"
          className="px-4 sm:px-6 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] border-t border-[var(--sw-border)] bg-[var(--sw-surface)] text-xs text-[var(--sw-muted)] space-y-1.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[var(--sw-ink)]">
              Delivery status
            </span>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs">
              {capabilities.map((cap) => {
                const label =
                  cap.channel === 'in_app'
                    ? 'In-App: Active'
                    : cap.channel === 'browser_notifications'
                      ? `Browser: ${cap.badgeLabel}`
                      : cap.channel === 'email_digests'
                        ? `Email: ${cap.badgeLabel}`
                        : 'SMS/Push: Not configured';
                return (
                  <span key={cap.channel} title={cap.description}>
                    {label}
                  </span>
                );
              })}
            </div>
          </div>
          <p className="text-xs text-[var(--sw-muted)]">
            External email or push delivery is never claimed unless backend dispatch is confirmed.
          </p>
        </footer>
      </motion.div>
    </div>
  );
}
