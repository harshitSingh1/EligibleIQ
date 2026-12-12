'use client';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Bell,
  Check,
  CheckCheck,
  Clock,
  ExternalLink,
  Mail,
  SlidersHorizontal,
  Trash2,
  X,
  AlertTriangle,
  Calendar,
  Sparkles,
} from 'lucide-react';
import {
  StudentNotificationItem,
  NotificationCenterTabId,
  filterNotificationsByTab,
  PersonalizedDigestPayload,
  getHonestDeliveryCapabilitiesReport,
} from '@/lib/tracker/deadline-notification-engine';
import { Button } from '@/components/ui/design-system';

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
  errorMessage?: string | null;
}

const NOTIFICATION_TABS: {
  id: NotificationCenterTabId;
  label: string;
}[] = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'deadlines', label: 'Deadlines' },
  { id: 'applications', label: 'Applications' },
  { id: 'updates', label: 'Updates' },
];

function getPriorityStyle(priority: StudentNotificationItem['priority']): {
  badgeTextClass: string;
} {
  switch (priority) {
    case 'critical':
      return { badgeTextClass: 'text-[var(--sw-coral)]' };
    case 'high':
      return { badgeTextClass: 'text-[var(--sw-amber)]' };
    case 'normal':
      return { badgeTextClass: 'text-[var(--sw-sky)]' };
    case 'informational':
      return { badgeTextClass: 'text-[var(--sw-muted)]' };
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
  errorMessage = null,
}: NotificationCenterDrawerProps) {
  const [activeTab, setActiveTab] = useState<NotificationCenterTabId>('all');
  const [showDigestPreview, setShowDigestPreview] = useState(false);

  const visibleItems = useMemo(
    () => filterNotificationsByTab(notifications, activeTab),
    [notifications, activeTab]
  );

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

  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  useEffect(() => {
    if (!isOpen) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )).filter(el => el.getClientRects().length > 0 && el.tabIndex >= 0);
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (!first || !last) { event.preventDefault(); return; }
      if (event.shiftKey && (document.activeElement === first || !dialogRef.current.contains(document.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (previous?.isConnected) previous.focus();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs"
      ref={dialogRef}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="notification-center-title"
      data-testid="notification-center-drawer"
    >
      <div className="support-workspace support-notification-panel w-full max-w-xl h-full min-h-0 flex flex-col shadow-2xl">
        {/* Header */}
        <div className="support-notification-header px-4 sm:px-5 py-3.5 border-b flex flex-wrap items-start sm:items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Bell className="w-4 h-4 text-[var(--sw-accent)] shrink-0" aria-hidden="true" />
              <h2
                id="notification-center-title"
                className="font-display font-bold text-xl text-[var(--sw-ink)] tracking-tight"
              >
                Notifications
              </h2>
              <span className="text-xs font-mono tabular-nums text-[var(--sw-accent)]">
                · {unreadCount} unread
              </span>
              {criticalCount > 0 && (
                <span className="text-xs font-mono tabular-nums text-[var(--sw-coral)]">
                  · {criticalCount} critical
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--sw-muted)]">
              Deadlines, new matches and followed program updates.
            </p>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                disabled={isLoading || Boolean(errorMessage)}
                data-testid="notif-mark-all-read"
                className="px-3 py-1.5 min-h-[38px] rounded-lg text-xs font-semibold bg-[var(--sw-soft)] text-[var(--sw-accent)] border border-[var(--sw-border)] hover:bg-[var(--sw-action)] hover:text-white transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Mark all read</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenNotificationSettings}
              title="Notification & Quiet Hours Settings"
              aria-label="Notification settings"
              className="p-2 min-w-[38px] min-h-[38px] rounded-lg text-[var(--sw-muted)] hover:text-[var(--sw-ink)] hover:bg-[var(--sw-soft)] border border-[var(--sw-border)] transition-colors cursor-pointer grid place-items-center"
            >
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onClose}
              ref={closeRef}
              aria-label="Close Notification Center"
              className="p-2 min-w-[38px] min-h-[38px] rounded-lg text-[var(--sw-muted)] hover:text-[var(--sw-ink)] hover:bg-[var(--sw-soft)] border border-[var(--sw-border)] transition-colors cursor-pointer grid place-items-center"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 px-4 sm:px-5 py-3 border-b border-[var(--sw-border)]">
          <button type="button" aria-pressed={activeTab==='unread'} onClick={()=>setActiveTab('unread')} className="rounded-xl bg-[var(--sw-soft)] p-3 text-left text-[var(--sw-ink)]"><span className="block text-2xl font-bold">{unreadCount}</span><span className="text-sm">Unread updates</span></button>
          <button type="button" aria-pressed={activeTab==='deadlines'} onClick={()=>setActiveTab('deadlines')} className="rounded-xl border border-[var(--sw-border)] p-3 text-left text-[var(--sw-ink)]"><span className="block text-2xl font-bold">{filterNotificationsByTab(notifications,'deadlines').length}</span><span className="text-sm">Deadline alerts</span></button>
        </div>
        {/* Quiet Hours & Digest Bar */}
        <div className="px-4 sm:px-5 py-2.5 bg-[var(--sw-bg)] border-b border-[var(--sw-border)] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5 text-[var(--sw-muted)]">
            <Clock className="w-3.5 h-3.5 text-[var(--sw-accent)] shrink-0" aria-hidden="true" />
            <span>
              Quiet Hours: <strong className="text-[var(--sw-ink)]">{quietHoursSummary}</strong>
            </span>
            {quietHoursActive && (
              <span className="text-[var(--sw-amber)] font-medium">
                · Active (alerts deferred)
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowDigestPreview((prev) => !prev)}
            data-testid="notif-toggle-digest-preview"
            className="text-xs font-semibold text-[var(--sw-accent)] hover:underline transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Mail className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {showDigestPreview
                ? 'Hide Digest Summary'
                : `${digest.cadence} Digest (${digest.totalEntriesCount})`}
            </span>
          </button>
        </div>

        {/* Collapsible Personalized Digest Panel */}
        {showDigestPreview && (
          <div
            className="px-4 sm:px-5 py-4 bg-[var(--sw-soft)] border-b border-[var(--sw-border)] space-y-3"
            data-testid="notif-digest-preview-panel"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h3 className="font-display font-bold text-xs text-[var(--sw-ink)]">
                  {digest.windowLabel}
                </h3>
                <p className="text-[11px] text-[var(--sw-muted)]">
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
              <p className="text-xs font-mono text-[var(--sw-sky)] bg-[var(--sw-surface)] px-3 py-2 rounded-lg border border-[var(--sw-border)]">
                Outbox Status: {digestOutboxStatusLabel}
              </p>
            )}

            {digest.isDisabled ? (
              <p className="text-xs text-[var(--sw-muted)]">
                Your digest preference is set to <strong>Paused</strong>. Enable
                Daily or Weekly digests in Notification Settings.
              </p>
            ) : digest.totalEntriesCount === 0 ? (
              <p className="text-xs text-[var(--sw-muted)]">
                No upcoming deadlines or pending follow-ups in this digest window.
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="p-2.5 rounded-xl bg-[var(--sw-surface)] border border-[var(--sw-border)]">
                  <span className="text-[var(--sw-muted)] block text-[11px]">
                    Upcoming Deadlines
                  </span>
                  <span className="font-mono font-bold text-sm text-[var(--sw-ink)] tabular-nums">
                    {digest.sections.upcomingDeadlines.length}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--sw-surface)] border border-[var(--sw-border)]">
                  <span className="text-[var(--sw-muted)] block text-[11px]">
                    Deadline Changes
                  </span>
                  <span className="font-mono font-bold text-sm text-[var(--sw-amber)] tabular-nums">
                    {digest.sections.deadlineChanges.length}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--sw-surface)] border border-[var(--sw-border)]">
                  <span className="text-[var(--sw-muted)] block text-[11px]">
                    Eligible Matches
                  </span>
                  <span className="font-mono font-bold text-sm text-[var(--sw-accent)] tabular-nums">
                    {digest.sections.newRelevantOpportunities.length}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--sw-surface)] border border-[var(--sw-border)]">
                  <span className="text-[var(--sw-muted)] block text-[11px]">
                    Follow-Ups &amp; Tasks
                  </span>
                  <span className="font-mono font-bold text-sm text-[var(--sw-sky)] tabular-nums">
                    {digest.sections.pendingFollowUps.length +
                      digest.sections.preparationTasks.length}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Filter Tabs: All, Unread, Deadlines, Applications, Updates */}
        <div
          className="px-4 sm:px-5 py-2.5 bg-[var(--sw-surface)] border-b border-[var(--sw-border)] flex items-center gap-1.5 overflow-x-auto"
          role="tablist"
          aria-label="Notification Center filter views"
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
                data-testid={`notif-tab-${t.id}`}
                onClick={() => setActiveTab(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                  active
                    ? 'bg-[var(--sw-action)] text-white'
                    : 'bg-[var(--sw-bg)] text-[var(--sw-muted)] hover:text-[var(--sw-ink)] border border-[var(--sw-border)]'
                }`}
              >
                <span>{t.label}</span>
                <span className="font-mono text-[11px] tabular-nums opacity-85">
                  ({count})
                </span>
              </button>
            );
          })}
        </div>

        {/* Main Notification Feed */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2.5">
          {errorMessage ? (
            <div className="rounded-xl border border-[var(--sw-coral-border)] bg-[var(--sw-coral-bg)] p-4 text-xs text-[var(--sw-ink)] space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-[var(--sw-coral)]">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Unable to synchronize notifications</span>
              </div>
              <p className="text-[var(--sw-muted)]">{errorMessage}</p>
            </div>
          ) : isLoading ? (
            <div className="space-y-3" aria-busy="true">
              {[1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-28 rounded-xl border border-[var(--sw-border)] bg-[var(--sw-surface)] animate-pulse p-4"
                />
              ))}
            </div>
          ) : visibleItems.length === 0 ? (
            <div
              className="rounded-xl border border-[var(--sw-border)] bg-[var(--sw-surface)] p-8 text-center space-y-2.5"
              data-testid="notif-empty-state"
            >
              <Bell
                className="w-6 h-6 text-[var(--sw-accent)] mx-auto"
                aria-hidden="true"
              />
              <h3 className="font-display font-bold text-sm text-[var(--sw-ink)]">
                {activeTab === 'unread'
                  ? 'You are all caught up'
                  : 'No notifications in this view'}
              </h3>
              <p className="text-xs text-[var(--sw-muted)] max-w-sm mx-auto">
                {activeTab === 'unread'
                  ? 'All deadline alerts, application follow-ups, and verified matches have been reviewed.'
                  : 'Save opportunities or schedule reminders in your Application Tracker to receive deadline updates.'}
              </p>
            </div>
          ) : (
            visibleItems.map((item) => {
              const pStyle = getPriorityStyle(item.priority);
              return (
                <article
                  key={item.idempotencyKey}
                  data-testid={`notif-item-${item.id}`}
                  data-unread={!item.isRead}
                  className="support-notification-item rounded-xl border p-3.5 transition-colors space-y-2"
                >
                  {/* Top metadata line (unboxed typography with · separators) */}
                  <div className="flex items-start sm:items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5 text-[var(--sw-muted)]">
                      <span className={`font-semibold ${pStyle.badgeTextClass}`}>
                        {item.priorityBadgeLabel} Priority
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{item.categoryTab}</span>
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
                          <span className="text-[var(--sw-accent)] font-semibold">
                            Unread
                          </span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onToggleRead(item.idempotencyKey, !item.isRead)
                        }
                        title={item.isRead ? 'Mark as unread' : 'Mark as read'}
                        className="px-2.5 py-1 min-h-[32px] rounded-md text-[11px] font-medium text-[var(--sw-muted)] hover:text-[var(--sw-ink)] hover:bg-[var(--sw-soft)] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        {item.isRead ? 'Mark unread' : 'Mark read'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onDismissNotification(item.idempotencyKey)
                        }
                        title="Dismiss notification"
                        aria-label={`Dismiss ${item.title}`}
                        className="p-1.5 min-w-[32px] min-h-[32px] rounded-md text-[var(--sw-muted)] hover:text-[var(--sw-coral)] hover:bg-[var(--sw-coral-bg)] transition-colors cursor-pointer grid place-items-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Title & Message */}
                  <div className="space-y-1">
                    <h3 className="font-display font-bold text-sm text-[var(--sw-ink)] leading-snug">
                      {item.title}
                    </h3>
                    <p className="text-xs text-[var(--sw-muted)] leading-relaxed">
                      {item.message}
                    </p>
                  </div>

                  {/* Reason & Deadline Metadata */}
                  <div className="pt-2 border-t border-[var(--sw-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-[var(--sw-muted)]">
                    <div className="space-y-0.5 min-w-0">
                      <p>
                        <strong className="text-[var(--sw-ink)]">Why alerted:</strong>{' '}
                        {item.whyAlerted}
                      </p>
                      {item.deadlineLabel && (
                        <p className="font-mono tabular-nums text-[var(--sw-sky)]">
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
                      className="px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold bg-[var(--sw-soft)] text-[var(--sw-accent)] border border-[var(--sw-border)] hover:bg-[var(--sw-action)] hover:text-white transition-colors inline-flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap self-start sm:self-auto"
                    >
                      <span>{item.nextActionLabel}</span>
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </div>

        {/* Footer: Honest Delivery Capabilities Disclosure */}
        <div className="px-4 sm:px-5 py-3 border-t border-[var(--sw-border)] bg-[var(--sw-surface)] text-[11px] text-[var(--sw-muted)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[var(--sw-ink)]">
              Delivery Channels:
            </span>
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
              {capabilities.map((cap) => (
                <span key={cap.channel} title={cap.description}>
                  {cap.channel === 'in_app'
                    ? 'In-App: Active'
                    : cap.channel === 'browser_notifications'
                      ? `Browser: ${cap.badgeLabel}`
                      : cap.channel === 'email_digests'
                        ? 'Email: ' + cap.badgeLabel
                        : cap.badgeLabel}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
