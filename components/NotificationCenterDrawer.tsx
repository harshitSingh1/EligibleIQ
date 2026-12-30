'use client';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Bell,
  CheckCheck,
  Clock, BriefcaseBusiness, Bookmark, ArrowUpRight, MailOpen, Settings2, ChevronDown,
  Mail,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import {
  StudentNotificationItem,
  NotificationCenterTabId,
  filterNotificationsByTab,
  PersonalizedDigestPayload,
  getHonestDeliveryCapabilitiesReport,
} from '@/lib/tracker/deadline-notification-engine';
import styles from './NotificationCenterDrawer.module.css';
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

export function NotificationCenterDrawer({
  isOpen,
  onClose,
  notifications,
  unreadCount,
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

  const [category, setCategory] = useState<NotificationCenterTabId>('all');
  const visibleItems = useMemo(
    () => filterNotificationsByTab(filterNotificationsByTab(notifications, category), activeTab),
    [notifications, category, activeTab]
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
          'button:not([disabled]), a[href], summary, input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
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
    const Icon = item.categoryTab === 'deadlines' ? Clock : item.categoryTab === 'applications' ? BriefcaseBusiness : Bookmark;
    const readLabel = item.isRead ? 'Mark unread' : 'Mark read';
    const urgent = ['critical','high'].includes(item.priority);
    return (
      <article key={item.idempotencyKey} data-testid={`notif-item-${item.id}`}
        data-unread={!item.isRead} className={styles.item}>
        <span className={styles.icon} data-tone={urgent?'urgent':item.categoryTab}><Icon size={18}/></span>
        <div className={styles.copy}>
          <h3>{item.title}</h3>
          {item.organization && !item.title.includes(item.organization) && <small>{item.organization}</small>}
          {item.message !== item.title && <p>{item.message}</p>}
          {item.deadlineLabel && !item.message.includes(item.deadlineLabel) &&
            <time>{item.deadlineLabel}</time>}
          <div className={styles.actions}>
            <button className={styles.link} onClick={()=>{
              if(!item.isRead) onToggleRead(item.idempotencyKey,true);
              onNavigateDeepLink(item.deepLinkTarget);
            }}>{item.nextActionLabel}<ArrowUpRight size={14}/></button>
            <button title={readLabel} aria-label={readLabel+' — '+item.title}
              onClick={()=>onToggleRead(item.idempotencyKey,!item.isRead)}>
              {item.isRead?<Mail size={16}/>:<MailOpen size={16}/>}
            </button>
            <button title="Dismiss" aria-label={'Dismiss '+item.title}
              onClick={()=>onDismissNotification(item.idempotencyKey)}><Trash2 size={16}/></button>
          </div>
          {item.whyAlerted && item.whyAlerted!==item.message &&
            <details><summary>Why this alert?</summary><p>{item.whyAlerted}</p></details>}
        </div>
      </article>
    );
  };

  return (
    <div
      className={styles.scrim}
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
        className={`support-workspace ${styles.panel}`}
      >
        <header className={styles.header}>
          <div className={styles.row}>
            <h2 id="notification-center-title">Notifications</h2>
            {unreadCount>0&&<span className={styles.count} aria-label={unreadCount+' unread'}>{unreadCount}</span>}
            <button onClick={onOpenNotificationSettings} title="Notification settings" aria-label="Notification settings"><Settings2 size={19}/></button>
            <button onClick={onClose} ref={closeRef} aria-label="Close Notification Center"><X size={21}/></button>
          </div>
          <div className={styles.filters}>
            {NOTIFICATION_TABS.slice(0,2).map(t=>
              <button key={t.id} data-testid={`notif-tab-${t.id}`} aria-pressed={activeTab===t.id}
                onClick={()=>setActiveTab(t.id)}>{t.label}</button>)}
            <label><SlidersHorizontal size={14}/>
              <select aria-label="Filter by category" value={category} onChange={e=>setCategory(e.target.value as NotificationCenterTabId)}>
                <option value="all">All types</option>
                {NOTIFICATION_TABS.slice(2).map(t=><option key={t.id} value={t.id}>{t.label}</option>)}
              </select><ChevronDown size={14}/>
            </label>
          </div>
        </header>
        <div className={styles.list} key={activeTab+category}>
          {unreadCount>0&&<button className={styles.mark} onClick={onMarkAllRead} data-testid="notif-mark-all-read"><CheckCheck size={16}/>Mark all read</button>}
          {(errorMessage||isOffline)&&!notifications.length?
            <ExperienceState kind={isOffline?'offline':'unavailable'} variant="section" headingLevel="h3" compact
              title={isOffline?'You’re offline':'Unable to load notifications'}
              description={sanitizeUserFacingError(errorMessage,'Please try again in a moment.')} onRetry={onRefresh} retryLabel="Retry"/>
          :isLoading&&!notifications.length?
            <ExperienceState kind="loading" variant="section" skeleton="list" skeletonCount={3} title="Checking notifications" description="Loading your latest alerts."/>
          :!visibleItems.length?
            <div data-testid="notif-empty-state" className={styles.empty}>
              <span><Bell size={29}/></span>
              <h3>{activeTab==='unread'?'You’re all caught up':'No notifications yet'}</h3>
              {notifications.length?<button className={styles.link} onClick={()=>{setActiveTab('all');setCategory('all')}}>Show all notifications</button>:
              <p>Save an opportunity to get deadline reminders here.</p>}
            </div>
          :<>
            {priorityItems.length>0&&<section data-testid="notif-group-priority"><h4>Needs attention</h4>{priorityItems.map(renderNotificationCard)}</section>}
            {standardItems.length>0&&<section aria-label="Matches and updates" data-testid="notif-group-updates">{priorityItems.length>0&&<h4>Other updates</h4>}{standardItems.map(renderNotificationCard)}</section>}
          </>}
        </div>
        <footer className={styles.footer} data-testid="notif-delivery-status-footer">
          <button className={styles.toggle} data-testid="notif-toggle-digest-preview" aria-expanded={showDigestPreview}
            onClick={()=>setShowDigestPreview(v=>!v)}>
            <Mail size={16}/>Digest &amp; delivery <ChevronDown size={16}/>
          </button>
          <div hidden={!showDigestPreview} className={styles.info} data-testid="notif-digest-preview-panel">
            <strong>{digest.cadence} digest · {digest.windowLabel}</strong>
            <p>{digest.isDisabled?'Paused in notification settings.':!digest.totalEntriesCount?'Nothing scheduled yet.':
              [digest.sections.upcomingDeadlines.length+' deadlines',digest.sections.deadlineChanges.length+' changes',digest.sections.newRelevantOpportunities.length+' matches',(digest.sections.pendingFollowUps.length+digest.sections.preparationTasks.length)+' follow-ups & tasks'].join(' · ')}</p>
            {!digest.isDisabled&&digest.totalEntriesCount>0&&<button className={styles.link} onClick={onQueueDigestToOutbox}>Request email digest</button>}
            {digestOutboxStatusLabel&&<p role="status">{digestOutboxStatusLabel}</p>}
            <p>{digest.deliveryReadiness.honestCapabilityNotice}</p>
            <p>Quiet hours · {quietHoursSummary}{quietHoursActive?' (active)':''}</p>
            <div className={styles.channels}>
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
            <p>External email or push delivery is never claimed unless backend dispatch is confirmed.</p>
          </div>
        </footer>
      </motion.div>
    </div>
  );
}
