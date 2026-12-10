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
  dotColorClass: string;
} {
  switch (priority) {
    case 'critical':
      return {
        badgeTextClass: 'text-[#F87171]',
        dotColorClass: 'bg-[#F87171]',
      };
    case 'high':
      return {
        badgeTextClass: 'text-[#FBBF24]',
        dotColorClass: 'bg-[#FBBF24]',
      };
    case 'normal':
      return {
        badgeTextClass: 'text-[#22D3EE]',
        dotColorClass: 'bg-[#22D3EE]',
      };
    case 'informational':
      return {
        badgeTextClass: 'text-[#A7B4CC]',
        dotColorClass: 'bg-[#A7B4CC]',
      };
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
      className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs"
      ref={dialogRef}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="notification-center-title"
      data-testid="notification-center-drawer"
    >
      <div className="support-workspace support-notification-panel w-full max-w-xl h-full min-h-0 flex flex-col shadow-2xl">
        {/* Header */}
        <div className="support-notification-header px-4 py-3 border-b flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <Bell className="w-4 h-4 text-[#22D3EE]" aria-hidden="true" />
              <h2
                id="notification-center-title"
                className="font-display font-bold text-base text-[#F8FAFC] tracking-tight"
              >
                Notifications
              </h2>
              <span className="text-xs font-mono tabular-nums text-[#22D3EE]">
                · {unreadCount} unread
              </span>
              {criticalCount > 0 && (
                <span className="text-xs font-mono tabular-nums text-[#F87171]">
                  · {criticalCount} critical
                </span>
              )}
            </div>
            <p className="text-xs text-[#A7B4CC]">
              Deadlines, application updates and matches.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                disabled={isLoading || Boolean(errorMessage)}
                data-testid="notif-mark-all-read"
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#18233B] text-[#22D3EE] border border-[#293650] hover:bg-[#8B5CF6] hover:text-white transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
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
              className="p-2 rounded-lg text-[#A7B4CC] hover:text-[#F8FAFC] hover:bg-[#18233B] border border-[#293650] transition-colors cursor-pointer"
            >
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onClose}
              ref={closeRef}
              aria-label="Close Notification Center"
              className="p-2 rounded-lg text-[#A7B4CC] hover:text-[#F8FAFC] hover:bg-[#18233B] border border-[#293650] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Quiet Hours & Digest Bar */}
        <div className="px-5 py-2.5 bg-[#0B1020] border-b border-[#293650] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-[#A7B4CC]">
            <Clock className="w-3.5 h-3.5 text-[#22D3EE]" aria-hidden="true" />
            <span>
              Quiet Hours: <strong className="text-[#F8FAFC]">{quietHoursSummary}</strong>
            </span>
            {quietHoursActive && (
              <span className="text-[#FBBF24]">
                · Active (browser &amp; outbox alerts deferred)
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowDigestPreview((prev) => !prev)}
            data-testid="notif-toggle-digest-preview"
            className="text-xs font-semibold text-[#C4B5FD] hover:text-[#F8FAFC] transition-colors inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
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
            className="px-5 py-4 bg-[#121A2F]/90 border-b border-[#293650] space-y-3"
            data-testid="notif-digest-preview-panel"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display font-bold text-xs text-[#F8FAFC]">
                  {digest.windowLabel}
                </h3>
                <p className="text-[11px] text-[#A7B4CC]">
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
              <p className="text-xs font-mono text-[#22D3EE] bg-[#0B1020] px-3 py-2 rounded-lg border border-[#293650]">
                Outbox Status: {digestOutboxStatusLabel}
              </p>
            )}

            {digest.isDisabled ? (
              <p className="text-xs text-[#A7B4CC]">
                Your digest preference is set to <strong>Paused</strong>. You can
                enable Daily or Weekly digests in Notification Settings.
              </p>
            ) : digest.totalEntriesCount === 0 ? (
              <p className="text-xs text-[#A7B4CC]">
                No upcoming deadlines or pending follow-ups in this digest window.
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="p-2.5 rounded-lg bg-[#0B1020] border border-[#293650]">
                  <span className="text-[#A7B4CC] block text-[11px]">
                    Upcoming Deadlines
                  </span>
                  <span className="font-mono font-bold text-sm text-[#F8FAFC] tabular-nums">
                    {digest.sections.upcomingDeadlines.length}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-[#0B1020] border border-[#293650]">
                  <span className="text-[#A7B4CC] block text-[11px]">
                    Deadline Changes
                  </span>
                  <span className="font-mono font-bold text-sm text-[#FBBF24] tabular-nums">
                    {digest.sections.deadlineChanges.length}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-[#0B1020] border border-[#293650]">
                  <span className="text-[#A7B4CC] block text-[11px]">
                    Eligible Matches
                  </span>
                  <span className="font-mono font-bold text-sm text-[#34D399] tabular-nums">
                    {digest.sections.newRelevantOpportunities.length}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-[#0B1020] border border-[#293650]">
                  <span className="text-[#A7B4CC] block text-[11px]">
                    Follow-Ups &amp; Tasks
                  </span>
                  <span className="font-mono font-bold text-sm text-[#22D3EE] tabular-nums">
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
          className="px-5 py-2.5 bg-[#121A2F] border-b border-[#293650] flex items-center gap-1.5 overflow-x-auto"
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
                    ? 'bg-[#8B5CF6] text-white'
                    : 'bg-[#0B1020] text-[#A7B4CC] hover:text-[#F8FAFC] border border-[#293650]'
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
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2">
          {errorMessage ? (
            <div className="rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 p-4 text-xs text-[#F8FAFC] space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-[#F87171]">
                <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                <span>Unable to synchronize notifications</span>
              </div>
              <p className="text-[#A7B4CC]">{errorMessage}</p>
            </div>
          ) : isLoading ? (
            <div className="space-y-3" aria-busy="true">
              {[1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-28 rounded-xl border border-[#293650] bg-[#121A2F] animate-pulse p-4"
                />
              ))}
            </div>
          ) : visibleItems.length === 0 ? (
            <div
              className="rounded-xl border border-[#293650] bg-[#121A2F]/60 p-8 text-center space-y-2.5"
              data-testid="notif-empty-state"
            >
              <Bell
                className="w-6 h-6 text-[#22D3EE] mx-auto"
                aria-hidden="true"
              />
              <h3 className="font-display font-bold text-sm text-[#F8FAFC]">
                {activeTab === 'unread'
                  ? 'You are all caught up'
                  : 'No notifications in this view'}
              </h3>
              <p className="text-xs text-[#A7B4CC] max-w-sm mx-auto">
                {activeTab === 'unread'
                  ? 'All deadline alerts, application follow-ups, and verified matches have been reviewed.'
                  : 'Save opportunities or schedule reminders in your Application Tracker to receive personalized deadline intelligence.'}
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
                  className={`support-notification-item rounded-xl border p-3 transition-colors space-y-2 ${
                    item.isRead
                      ? 'bg-[#121A2F]/50 border-[#293650]/70 opacity-85'
                      : 'bg-[#121A2F] border-[#293650]'
                  }`}
                >
                  {/* Top metadata line (unboxed typography with · separators) */}
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5 text-[#A7B4CC]">
                      <span className={`font-semibold ${pStyle.badgeTextClass}`}>
                        {item.priorityBadgeLabel} Priority
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{item.categoryTab}</span>
                      {item.organization && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#F8FAFC] font-medium">
                            {item.organization}
                          </span>
                        </>
                      )}
                      {!item.isRead && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#22D3EE] font-semibold">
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
                        className="px-2 py-1 rounded text-[11px] font-medium text-[#A7B4CC] hover:text-[#F8FAFC] hover:bg-[#18233B] transition-colors cursor-pointer"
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
                        className="p-1 rounded text-[#A7B4CC] hover:text-[#F87171] hover:bg-[#18233B] transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Title & Message */}
                  <div className="space-y-1">
                    <h3 className="font-display font-bold text-sm text-[#F8FAFC] leading-snug">
                      {item.title}
                    </h3>
                    <p className="text-xs text-[#A7B4CC] leading-relaxed">
                      {item.message}
                    </p>
                  </div>

                  {/* Reason & Deadline Metadata */}
                  <div className="pt-1 border-t border-[#293650]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-[#A7B4CC]">
                    <div className="space-y-0.5">
                      <p>
                        <strong className="text-[#F8FAFC]">Why alerted:</strong>{' '}
                        {item.whyAlerted}
                      </p>
                      {item.deadlineLabel && (
                        <p className="font-mono tabular-nums text-[#22D3EE]">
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
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#18233B] text-[#22D3EE] border border-[#293650] hover:bg-[#8B5CF6] hover:text-white transition-colors inline-flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap self-start sm:self-auto"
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

        {/* Footer: Honest Delivery Capabilities Disclosure (Section 9) */}
        <div className="px-5 py-3 border-t border-[#293650] bg-[#121A2F] space-y-1.5 text-[11px] text-[#A7B4CC]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[#F8FAFC]">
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
