'use client';

import { NOT_APPLIED_REASONS, isNotAppliedReason } from '@/lib/tracker/application-feedback';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import Link from 'next/link';
import workspaceStyles from './StudentWorkspaceD04.module.css';
import { TrackerJourneyArtwork } from './D04Illustrations';
import {
  Bookmark,
  Calendar as CalendarIcon,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Trash2,
  Edit3,
  ExternalLink,
  Search,
  LayoutList,
  Kanban,
  ChevronLeft,
  ChevronRight,
  Bell,
  BellOff,
  FileText,
  History,
  Lock,
  Sparkles,
  RotateCcw,
  Check,
  Compass,
  MapPin,
  IndianRupee,
} from 'lucide-react';
import {
  OpportunityRecord,
  StudentProfile,
  TrackedApplication,
  ApplicationStage,
  APPLICATION_STAGES,
  OPPORTUNITY_CATEGORIES,
  CURATED_COLLECTIONS,
  RECURRING_PROGRAMS,
  getIstCalendarDateKey,
} from '@/lib/opportunities-data';
import {
  TrackerWorkspaceSubTab,
  TrackerDisplayMode,
  APPLICATION_STAGE_GROUPS,
  PersonalReminder,
  ReminderType,
  REMINDER_TYPES,
  CreateOrUpdateReminderInput,
  SavedOpportunitiesFilterState,
  DEFAULT_SAVED_FILTERS,
  SavedSortOption,
  SavedDeadlineFilter,
  computeSavedOpportunitiesOverview,
  selectAndFilterSavedOpportunities,
  getReminderUrgencyState,
  buildAllCalendarEvents,
  selectCalendarUpcomingEvents,
  buildCalendarMonthGrid,
  navigateCalendarMonth,
  formatHumanCalendarDate,
  formatReminderTimeLocal,
  CalendarEventItem,
  CalendarEventType,
  ScheduledOpportunityReminder,
  buildDeadlineAttentionSummary,
} from '@/lib/tracker/tracker-calendar-engine';
import {
  Button,
  DeadlineIndicator,
  EligibilityIndicator,
  EmptyStateCard,
  AccessibleModal,
  FormField,
  TextInput,
  SelectInput,
  TextareaInput,
  getCategoryVisualMeta,
} from '@/components/ui/design-system';
import { isClientWebPushConfigured } from '@/lib/settings/settings-engine';
import ExperienceState, {
  RefreshFreshnessBar,
  sanitizeUserFacingError,
} from './ExperienceState';

export interface SavedTrackerCalendarWorkspaceProps {
  opportunities: OpportunityRecord[];
  isCatalogueLoading?: boolean;
  isCatalogueRefreshing?: boolean;
  catalogueLastUpdatedAt?: string | null;
  catalogueError?: string | null;
  isOffline?: boolean;
  onRetryCatalogue?: () => void;
  profile: StudentProfile;
  applications: TrackedApplication[];
  reminders: PersonalReminder[];
  isAuthenticated: boolean;
  activeSubTab: TrackerWorkspaceSubTab;
  onChangeSubTab: (tab: TrackerWorkspaceSubTab) => void;
  onInspectOpportunity: (oppId: string) => void;
  onExploreRadar: () => void;
  onOpenSignIn: () => void;
  onUpdateApplication: (params: {
    opportunity: OpportunityRecord;
    stage?: ApplicationStage;
    notes?: string;
    reminderDate?: string;
    nextFollowUpDate?: string;
    interviewOrAssessmentDate?: string;
    referenceId?: string;
    isSavedBookmark?: boolean;
  }) => Promise<void> | void;
  onUnsaveFromSavedList: (oppId: string) => Promise<void> | void;
  onDeleteApplicationRecord: (oppId: string) => Promise<void> | void;
  onSaveReminder: (input: CreateOrUpdateReminderInput) => {
    valid: boolean;
    errors: Record<string, string>;
  };
  onToggleReminderComplete: (reminderId: string, completed: boolean) => void;
  onDeleteReminder: (reminderId: string) => void;
  onToggleFollowProgram: (programId: string) => Promise<void> | void;
  onUpdateDigestPreferences: (
    digestFrequency: StudentProfile['digestFrequency'],
    quietHours: string
  ) => Promise<void> | void;
  browserNotificationsEnabled: boolean;
  browserNotificationPermission: NotificationPermission | 'unsupported';
  onRequestBrowserNotifications: () => Promise<void> | void;
  onDisableBrowserNotifications: () => void;
  persistenceError?: string | null;
  onRetryPersistence?: () => void;
  scheduledReminders?: ScheduledOpportunityReminder[];
  onToggleScheduledReminderEnabled?: (reminderId: string, enabled: boolean) => void;
  onSnoozeScheduledReminder?: (reminderId: string) => void;
  onDismissScheduledReminder?: (reminderId: string) => void;
}

const MONTH_NAMES_FULL = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAY_HEADERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function getEventTypeVisuals(eventType: CalendarEventType): {
  badgeClass: string;
  dotClass: string;
  shortTag: string;
} {
  switch (eventType) {
    case 'application_deadline':
      return {
        badgeClass:
          'bg-[#F87171]/15 border-[#F87171]/40 text-[#F87171]',
        dotClass: 'bg-[#F87171]',
        shortTag: 'Deadline',
      };
    case 'personal_reminder':
      return {
        badgeClass:
          'bg-[#8B5CF6]/15 border-[#8B5CF6]/40 text-[#C4B5FD]',
        dotClass: 'bg-[#8B5CF6]',
        shortTag: 'Reminder',
      };
    case 'opportunity_opening':
      return {
        badgeClass:
          'bg-[#22D3EE]/15 border-[#22D3EE]/40 text-[#22D3EE]',
        dotClass: 'bg-[#22D3EE]',
        shortTag: 'Opens',
      };
    case 'program_cycle':
      return {
        badgeClass:
          'bg-[#FBBF24]/15 border-[#FBBF24]/40 text-[#FBBF24]',
        dotClass: 'bg-[#FBBF24]',
        shortTag: 'Est. Cycle',
      };
    case 'application_followup':
      return {
        badgeClass:
          'bg-[#22D3EE]/15 border-[#22D3EE]/40 text-[#22D3EE]',
        dotClass: 'bg-[#22D3EE]',
        shortTag: 'Follow-Up',
      };
    case 'interview_or_assessment':
      return {
        badgeClass:
          'bg-[#60A5FA]/15 border-[#60A5FA]/40 text-[#93C5FD]',
        dotClass: 'bg-[#60A5FA]',
        shortTag: 'Round',
      };
  }
}

export function SavedTrackerCalendarWorkspace({
  opportunities,
  isCatalogueLoading = false,
  isCatalogueRefreshing = false,
  catalogueLastUpdatedAt = null,
  catalogueError = null,
  isOffline = false,
  onRetryCatalogue,
  profile,
  applications,
  reminders,
  isAuthenticated,
  activeSubTab,
  onChangeSubTab,
  onInspectOpportunity,
  onExploreRadar,
  onOpenSignIn,
  onUpdateApplication,
  onUnsaveFromSavedList,
  onDeleteApplicationRecord,
  onSaveReminder,
  onToggleReminderComplete,
  onDeleteReminder,
  onToggleFollowProgram,
  onUpdateDigestPreferences,
  browserNotificationsEnabled,
  browserNotificationPermission,
  onRequestBrowserNotifications,
  onDisableBrowserNotifications,
  persistenceError,
  onRetryPersistence,
  scheduledReminders = [],
  onToggleScheduledReminderEnabled,
  onSnoozeScheduledReminder,
  onDismissScheduledReminder,
}: SavedTrackerCalendarWorkspaceProps) {
  // Actual current IST date key (consistent with getDeadlineMetrics)
  const referenceTodayKey = useMemo(() => getIstCalendarDateKey(), []);

  const deadlineAttentionSummary = useMemo(
    () =>
      buildDeadlineAttentionSummary({
        opportunities,
        applications,
        personalReminders: reminders,
        referenceDateKey: referenceTodayKey,
      }),
    [opportunities, applications, reminders, referenceTodayKey]
  );

  // ---------------------------------------------------------------------------
  // 1. SAVED OPPORTUNITIES STATE & SELECTORS
  // ---------------------------------------------------------------------------
  const [savedFilters, setSavedFilters] =
    useState<SavedOpportunitiesFilterState>(DEFAULT_SAVED_FILTERS);

  const savedOverview = useMemo(
    () => computeSavedOpportunitiesOverview(applications),
    [applications]
  );

  const filteredSavedItems = useMemo(
    () =>
      selectAndFilterSavedOpportunities({
        applications,
        opportunities,
        profile,
        filters: savedFilters,
      }),
    [applications, opportunities, profile, savedFilters]
  );

  // ---------------------------------------------------------------------------
  // 2. APPLICATION TRACKER STATE (LIST / BOARD / INLINE DETAILS)
  // ---------------------------------------------------------------------------
  const [trackerViewMode, setTrackerViewMode] =
    useState<TrackerDisplayMode>('list');
  const [trackerStageFilter, setTrackerStageFilter] = useState<
    'All' | ApplicationStage | string
  >('All');
  const [trackerSearchQuery, setTrackerSearchQuery] = useState('');
  const [mobileBoardStage, setMobileBoardStage] =
    useState<ApplicationStage>('Saved');

  // Expanded application card for editing private notes, follow-up dates, and viewing history
  const [expandedAppId, setExpandedAppId] = useState<string | null>(null);
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [draftFollowUp, setDraftFollowUp] = useState<Record<string, string>>(
    {}
  );
  const [draftInterviewDate, setDraftInterviewDate] = useState<
    Record<string, string>
  >({});
  const [draftRefId, setDraftRefId] = useState<Record<string, string>>({});
  const [confirmDeleteAppOppId, setConfirmDeleteAppOppId] = useState<
    string | null
  >(null);

  const stageCounts = useMemo(() => {
    const counts: Record<ApplicationStage, number> = {
      Saved: 0,
      Interested: 0,
      Preparing: 0,
      Applied: 0,
      Assessment: 0,
      Interview: 0,
      Selected: 0,
      Rejected: 0,
      Withdrawn: 0,
    };
    for (const app of applications) {
      if (app.stage in counts) {
        counts[app.stage] += 1;
      }
    }
    return counts;
  }, [applications]);

  const filteredTrackerApplications = useMemo(() => {
    const q = trackerSearchQuery.trim().toLowerCase();
    return applications.filter((app) => {
      if (q) {
        const hay =
          `${app.opportunityTitle} ${app.organization} ${app.category} ${app.stage}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (trackerStageFilter !== 'All') {
        const group = APPLICATION_STAGE_GROUPS.find(
          (g) => g.key === trackerStageFilter
        );
        if (group) {
          if (!group.stages.includes(app.stage)) return false;
        } else if (app.stage !== trackerStageFilter) {
          return false;
        }
      }
      return true;
    });
  }, [applications, trackerSearchQuery, trackerStageFilter]);

  // ---------------------------------------------------------------------------
  // 3. REMINDERS & FOLLOW-UPS MODAL & FILTER STATE
  // ---------------------------------------------------------------------------
  const [reminderFilter, setReminderFilter] = useState<
    'active' | 'due_today' | 'overdue' | 'upcoming' | 'completed'
  >('active');
  const [isReminderModalOpen, setIsReminderModalOpen] = useState(false);
  const [editingReminderId, setEditingReminderId] = useState<
    string | undefined
  >(undefined);
  const [reminderForm, setReminderForm] = useState<{
    opportunityId: string;
    title: string;
    description: string;
    reminderDate: string;
    reminderTime: string;
    reminderType: ReminderType;
  }>({
    opportunityId: '',
    title: '',
    description: '',
    reminderDate: referenceTodayKey,
    reminderTime: '10:00',
    reminderType: 'Submit application',
  });
  const [reminderErrors, setReminderErrors] = useState<Record<string, string>>(
    {}
  );
  const [confirmDeleteReminderId, setConfirmDeleteReminderId] = useState<
    string | null
  >(null);

  const openCreateReminderModal = (prefill?: {
    opportunityId?: string;
    opportunityTitle?: string;
    organization?: string;
    defaultDate?: string;
    defaultType?: ReminderType;
  }) => {
    setEditingReminderId(undefined);
    setReminderErrors({});
    const targetOpp = prefill?.opportunityId
      ? opportunities.find((o) => o.id === prefill.opportunityId)
      : undefined;
    const oppTitle =
      prefill?.opportunityTitle || targetOpp?.title || '';
    const defaultDate =
      prefill?.defaultDate && /^\d{4}-\d{2}-\d{2}$/.test(prefill.defaultDate)
        ? prefill.defaultDate
        : targetOpp?.deadline && /^\d{4}-\d{2}-\d{2}$/.test(targetOpp.deadline)
        ? targetOpp.deadline
        : referenceTodayKey;

    setReminderForm({
      opportunityId: prefill?.opportunityId || '',
      title: oppTitle
        ? `Follow up / Apply: ${oppTitle}`
        : '',
      description: '',
      reminderDate: defaultDate,
      reminderTime: '10:00',
      reminderType: prefill?.defaultType || 'Submit application',
    });
    setIsReminderModalOpen(true);
  };

  const openEditReminderModal = (rem: PersonalReminder) => {
    setEditingReminderId(rem.id);
    setReminderErrors({});
    setReminderForm({
      opportunityId: rem.opportunityId || '',
      title: rem.title,
      description: rem.description || '',
      reminderDate: rem.reminderDate,
      reminderTime: rem.reminderTime || '',
      reminderType: rem.reminderType,
    });
    setIsReminderModalOpen(true);
  };

  const handleReminderFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const linkedOpp = reminderForm.opportunityId
      ? opportunities.find((o) => o.id === reminderForm.opportunityId)
      : undefined;
    const linkedApp = reminderForm.opportunityId
      ? applications.find((a) => a.opportunityId === reminderForm.opportunityId)
      : undefined;

    const result = onSaveReminder({
      id: editingReminderId,
      userId: profile.uid || 'guest',
      opportunityId: reminderForm.opportunityId || undefined,
      applicationId: linkedApp?.id,
      opportunityTitle: linkedOpp?.title || linkedApp?.opportunityTitle,
      organization: linkedOpp?.organization || linkedApp?.organization,
      title: reminderForm.title,
      description: reminderForm.description,
      reminderDate: reminderForm.reminderDate,
      reminderTime: reminderForm.reminderTime || undefined,
      reminderType: reminderForm.reminderType,
    });

    if (!result.valid) {
      setReminderErrors(result.errors);
      return;
    }

    setIsReminderModalOpen(false);
    setEditingReminderId(undefined);
    setReminderErrors({});
  };

  const reminderCounts = useMemo(() => {
    let active = 0;
    let dueToday = 0;
    let overdue = 0;
    let upcoming = 0;
    let completed = 0;

    for (const rem of reminders) {
      const state = getReminderUrgencyState(rem, referenceTodayKey);
      if (state === 'completed') {
        completed += 1;
      } else {
        active += 1;
        if (state === 'due_today') dueToday += 1;
        else if (state === 'overdue') overdue += 1;
        else upcoming += 1;
      }
    }
    return { active, dueToday, overdue, upcoming, completed };
  }, [reminders, referenceTodayKey]);

  const filteredReminders = useMemo(() => {
    return reminders.filter((rem) => {
      const state = getReminderUrgencyState(rem, referenceTodayKey);
      if (reminderFilter === 'active') return state !== 'completed';
      return state === reminderFilter;
    });
  }, [reminders, reminderFilter, referenceTodayKey]);

  // ---------------------------------------------------------------------------
  // 4. CALENDAR & TIMELINE STATE
  // ---------------------------------------------------------------------------
  const [calendarYear, setCalendarYear] = useState(() =>
    Number(referenceTodayKey.slice(0, 4))
  );
  const [calendarMonth, setCalendarMonth] = useState(() =>
    Number(referenceTodayKey.slice(5, 7))
  );
  const [selectedCalendarDateKey, setSelectedCalendarDateKey] =
    useState<string>(referenceTodayKey);
  const [calendarViewMode, setCalendarViewMode] = useState<
    'month' | 'upcoming'
  >('month');
  const hasUserToggledCalendarViewRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined' || hasUserToggledCalendarViewRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      if (!hasUserToggledCalendarViewRef.current && window.matchMedia('(max-width: 767px)').matches) {
        setCalendarViewMode('upcoming');
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const [upcomingEventTypeFilter, setUpcomingEventTypeFilter] = useState<
    'all' | CalendarEventType
  >('all');
  const [showCompletedOrPastInTimeline, setShowCompletedOrPastInTimeline] =
    useState(false);

  const allCalendarEvents = useMemo(
    () =>
      buildAllCalendarEvents({
        opportunities,
        applications,
        reminders,
        profile,
        referenceDateKey: referenceTodayKey,
      }),
    [opportunities, applications, reminders, profile, referenceTodayKey]
  );

  const monthGridCells = useMemo(
    () =>
      buildCalendarMonthGrid({
        year: calendarYear,
        month: calendarMonth,
        events: allCalendarEvents.filter(
          (e) => e.temporalStatus !== 'completed_reminder'
        ),
        todayDateKey: referenceTodayKey,
      }),
    [calendarYear, calendarMonth, allCalendarEvents, referenceTodayKey]
  );

  const selectedDateEvents = useMemo(
    () =>
      allCalendarEvents.filter((ev) => ev.dateKey === selectedCalendarDateKey),
    [allCalendarEvents, selectedCalendarDateKey]
  );

  const upcomingTimelineEvents = useMemo(() => {
    const base = showCompletedOrPastInTimeline
      ? allCalendarEvents
      : selectCalendarUpcomingEvents(allCalendarEvents, {
          includeOverdueReminders: true,
          includeEstimatedCycles: true,
        });
    if (upcomingEventTypeFilter === 'all') return base;
    return base.filter((e) => e.eventType === upcomingEventTypeFilter);
  }, [
    allCalendarEvents,
    showCompletedOrPastInTimeline,
    upcomingEventTypeFilter,
  ]);

  // Helper to resolve OpportunityRecord for a TrackedApplication
  const resolveOpportunityForApp = (
    app: TrackedApplication
  ): OpportunityRecord => {
    const existing = opportunities.find((o) => o.id === app.opportunityId);
    if (existing) return existing;
    return {
      id: app.opportunityId,
      title: app.opportunityTitle,
      organization: app.organization,
      category: (app.category as OpportunityRecord['category']) || 'Internships',
      classification: app.category || 'Opportunity',
      summary: 'Saved opportunity record.',
      location: 'India',
      workMode: 'Remote',
      compensation: '',
      compensationType: 'Stipend',
      deadline: app.deadline,
      deadlineType: 'Officially announced',
      eligibleStages: [],
      eligibleDegrees: [],
      eligibleBatches: [],
      maxExperienceMonths: 24,
      requiredSkills: [],
      requiredExam: 'None',
      officialUrl: app.officialUrl,
      sourceType: 'Official source',
      sourceName: app.organization,
      lastChecked: app.updatedAt || '2026-11-01',
      status: 'published',
      createdBy: 'system',
    };
  };

  return (
    <div className={`student-journey space-y-5 ${activeSubTab === 'saved' ? workspaceStyles.savedTheme : ''}`}>
      {/* =====================================================================
          TOP WORKSPACE HEADER & SUB-NAVIGATION BAR
         ===================================================================== */}
      <section className="student-page-heading space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--eiq-primary)]">
              <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Your journey</span>
            </div>
            <h1 className="font-display font-bold text-2xl sm:text-4xl text-[var(--eiq-ink)] tracking-tight">
              {activeSubTab === 'saved' ? (
                <>
                  Your next chapter,{' '}
                  <em className={workspaceStyles.savedHeadingAccent}>bookmarked.</em>
                </>
              ) : activeSubTab === 'applications' ? (
                <>
                  Every application,{' '}
                  <em className={workspaceStyles.savedHeadingAccent}>one step closer.</em>
                </>
              ) : activeSubTab === 'reminders' ? (
                <>
                  Personal reminders &amp;{' '}
                  <em className={workspaceStyles.savedHeadingAccent}>follow-ups.</em>
                </>
              ) : (
                <>
                  Deadlines &amp;{' '}
                  <em className={workspaceStyles.savedHeadingAccent}>milestones.</em>
                </>
              )}
            </h1>
            <p className="text-sm text-[var(--eiq-muted)]">
              {activeSubTab === 'saved'
                ? `${savedOverview.totalSavedCount} saved ${savedOverview.totalSavedCount === 1 ? 'opportunity' : 'opportunities'} · ${savedOverview.upcomingDeadlinesCount} upcoming ${savedOverview.upcomingDeadlinesCount === 1 ? 'deadline' : 'deadlines'} · ${profile.followedPrograms.length} followed ${profile.followedPrograms.length === 1 ? 'program' : 'programs'}`
                : activeSubTab === 'applications'
                ? `${applications.length} tracked ${applications.length === 1 ? 'application' : 'applications'} · ${(stageCounts['Applied'] || 0) + (stageCounts['Assessment'] || 0) + (stageCounts['Interview'] || 0)} in progress · ${stageCounts['Selected'] || 0} selected`
                : activeSubTab === 'reminders'
                ? `${reminderCounts.active} active ${reminderCounts.active === 1 ? 'reminder' : 'reminders'} · ${reminderCounts.dueToday} due today · ${reminderCounts.overdue} overdue`
                : 'See confirmed application deadlines, personal reminders, opening dates, and recurring flagship cycles in one calendar.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => openCreateReminderModal()}
              iconLeft={<Plus className="w-3.5 h-3.5 text-[var(--eiq-primary)]" />}
            >
              Add Reminder
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={onExploreRadar}
              iconLeft={<Compass className="w-3.5 h-3.5" />}
            >
              Discover opportunities
            </Button>
          </div>
        </div>

        {/* 4 Connected Sub-Workspaces */}
        {(() => {
          const subTabs = [
            {
              id: 'saved' as const,
              label: 'Saved',
              count: savedOverview.totalSavedCount,
            },
            {
              id: 'applications' as const,
              label: 'Tracker',
              count: applications.length,
            },
            {
              id: 'reminders' as const,
              label: 'Reminders',
              count: reminderCounts.active,
              urgentCount: reminderCounts.overdue + reminderCounts.dueToday,
            },
            {
              id: 'calendar' as const,
              label: 'Calendar',
              count: upcomingTimelineEvents.length,
            },
          ];
          return (
            <div
              role="tablist"
              aria-label="Opportunity management sections"
              className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-1 pt-1"
              onKeyDown={(e) => {
                const idx = subTabs.findIndex((t) => t.id === activeSubTab);
                if (idx < 0) return;
                if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  onChangeSubTab(subTabs[(idx + 1) % subTabs.length].id);
                } else if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  onChangeSubTab(
                    subTabs[(idx - 1 + subTabs.length) % subTabs.length].id
                  );
                } else if (e.key === 'Home') {
                  e.preventDefault();
                  onChangeSubTab(subTabs[0].id);
                } else if (e.key === 'End') {
                  e.preventDefault();
                  onChangeSubTab(subTabs[subTabs.length - 1].id);
                }
              }}
            >
              {subTabs.map((tab) => {
                const active = activeSubTab === tab.id;
                const urgentCount = 'urgentCount' in tab ? tab.urgentCount : 0;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`journey-subtab-${tab.id}`}
                    onClick={() => onChangeSubTab(tab.id)}
                    className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs sm:text-sm font-semibold transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--eiq-primary)] ${
                      active
                        ? 'bg-[var(--eiq-action)] text-white'
                        : 'text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] hover:bg-[var(--eiq-soft)]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`font-mono text-xs tabular-nums ${
                        active
                          ? 'text-white/90'
                          : (urgentCount ?? 0) > 0
                            ? 'text-[#BE123C] dark:text-[#FF7395] font-bold'
                            : 'text-[var(--eiq-muted)]'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          );
        })()}
      </section>

      {/* Catalogue freshness / offline status (non-blocking) */}
      {(isCatalogueRefreshing || catalogueError || isOffline) && (
        <RefreshFreshnessBar
          isRefreshing={isCatalogueRefreshing}
          isOffline={isOffline}
          errorMessage={catalogueError}
          lastUpdatedAt={catalogueLastUpdatedAt}
          onRefresh={onRetryCatalogue}
          label="Catalogue deadlines"
        />
      )}

      {/* Persistence Error Recovery Banner (if a cloud write failed) */}
      {persistenceError && (
        <div
          role="alert"
          className="rounded-2xl border border-[#BE123C]/35 dark:border-[#FF7395]/45 bg-[#FFF1F5] dark:bg-[#2F1522] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-[#BE123C] dark:text-[#FF7395] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <div className="font-bold text-[var(--eiq-ink)]">
                Cloud sync needs attention
              </div>
              <p className="text-[var(--eiq-muted)] mt-0.5">{persistenceError}</p>
            </div>
          </div>
          {onRetryPersistence && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onRetryPersistence}
              iconLeft={<RotateCcw className="w-3.5 h-3.5" />}
            >
              Retry Sync
            </Button>
          )}
        </div>
      )}

      {/* Guest Session Honesty Banner */}
      {!isAuthenticated && (
        <div className="rounded-2xl border border-[var(--eiq-border-strong)] bg-[var(--eiq-soft-alt)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="text-xs font-display font-bold text-[var(--eiq-ink)] flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 text-[var(--eiq-primary)]" aria-hidden="true" />
              <span>Stored locally in this browser session</span>
            </div>
            <p className="text-xs text-[var(--eiq-muted)]">
              Your {savedOverview.totalSavedCount} saved opportunity record(s)
              and {reminders.length} personal reminder(s) are saved on this
              device. Sign in to back them up across devices.
            </p>
          </div>
          <Button variant="primary" size="sm" onClick={onOpenSignIn}>
            Sign In to Sync
          </Button>
        </div>
      )}

      {/* =====================================================================
          SUB-WORKSPACE 1: SAVED OPPORTUNITIES (SECTION 3)
         ===================================================================== */}
      {activeSubTab === 'saved' && (
        <div className="space-y-6" data-testid="saved-opportunities-workspace">
          <section
            className={workspaceStyles.programShelf}
            aria-labelledby="saved-programs-heading"
            data-testid="followed-programs-shelf"
          >
            <div className={workspaceStyles.cardTop}>
              <div>
                <h2 id="saved-programs-heading">Followed programs</h2>
                <p className="text-xs text-[var(--eiq-muted)] mt-0.5">
                  Track recurring flagship programs privately. Always verify confirmed dates on official portals.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <Link href="/programs">Program library ↗</Link>
                <button
                  type="button"
                  className={workspaceStyles.inlineLink}
                  onClick={() => onChangeSubTab('calendar')}
                >
                  Open calendar cycles ↗
                </button>
              </div>
            </div>

            {profile.followedPrograms.length === 0 ? (
              <p>
                No recurring programs followed yet. Choose any flagship program below to
                keep it in your library.
              </p>
            ) : (
              <div className={workspaceStyles.programGrid}>
                {profile.followedPrograms.map((id) => {
                  const program = RECURRING_PROGRAMS.find((p) => p.id === id);
                  return (
                    <article
                      className={workspaceStyles.programCard}
                      key={id}
                      data-testid={`followed-program-card-${id}`}
                    >
                      <div>
                        <small>
                          {program?.organization || 'Saved program reference'}
                          {program?.typicalWindow
                            ? ` · Typical cycle: ${program.typicalWindow}`
                            : ''}
                        </small>
                        <h3>{program?.name || id}</h3>
                        <p className="mt-1.5">
                          Check official announcements for confirmed dates.
                        </p>
                      </div>
                      <div className={workspaceStyles.programCardActions}>
                        <button
                          type="button"
                          className={workspaceStyles.unfollowBtn}
                          onClick={() => void onToggleFollowProgram(id)}
                        >
                          Unfollow program
                        </button>
                        <Link href="/programs" className={workspaceStyles.inlineLink}>
                          Guide ↗
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            <details className={workspaceStyles.programPicker}>
              <summary>
                Follow or manage recurring flagship programs ({profile.followedPrograms.length}/
                {RECURRING_PROGRAMS.length})
              </summary>
              <div
                className={workspaceStyles.programPickerGrid}
                role="group"
                aria-label="Toggle followed recurring programs"
              >
                {RECURRING_PROGRAMS.map((prog) => {
                  const isFollowing = profile.followedPrograms.includes(prog.id);
                  return (
                    <button
                      key={prog.id}
                      type="button"
                      aria-pressed={isFollowing}
                      data-testid={`toggle-follow-program-${prog.id}`}
                      className={workspaceStyles.programChip}
                      onClick={() => void onToggleFollowProgram(prog.id)}
                    >
                      {isFollowing ? (
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{prog.name}</span>
                    </button>
                  );
                })}
              </div>
            </details>
          </section>
          {/* C. Organizing Saved Opportunities Controls */}
          <div className="rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {/* Search Saved */}
              <div className="lg:col-span-2 relative flex items-center">
                <Search className="w-4 h-4 text-[var(--eiq-muted)] absolute left-3 pointer-events-none" />
                <input
                  type="search"
                  aria-label="Search saved opportunities"
                  value={savedFilters.query}
                  onChange={(e) =>
                    setSavedFilters((prev) => ({
                      ...prev,
                      query: e.target.value,
                    }))
                  }
                  placeholder="Search saved by title, organization, or notes..."
                  className="w-full bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-xl pl-9 pr-3 py-2 text-xs text-[var(--eiq-ink)] placeholder:text-[var(--eiq-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--eiq-primary)]"
                />
              </div>

              {/* Filter by Category */}
              <div>
                <SelectInput
                  aria-label="Filter saved opportunities by category"
                  value={savedFilters.category}
                  onChange={(e) =>
                    setSavedFilters((prev) => ({
                      ...prev,
                      category: e.target.value,
                    }))
                  }
                >
                  <option value="All">All Categories</option>
                  {OPPORTUNITY_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </SelectInput>
              </div>

              {/* Filter by Application Status */}
              <div>
                <SelectInput
                  aria-label="Filter saved opportunities by status"
                  value={savedFilters.stageFilter}
                  onChange={(e) =>
                    setSavedFilters((prev) => ({
                      ...prev,
                      stageFilter:
                        e.target.value as SavedOpportunitiesFilterState['stageFilter'],
                    }))
                  }
                >
                  <option value="All">All Statuses</option>
                  <optgroup label="Stage Groups">
                    {APPLICATION_STAGE_GROUPS.map((grp) => (
                      <option key={grp.key} value={grp.key}>
                        {grp.label} ({grp.stages.join(', ')})
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Individual Stages">
                    {APPLICATION_STAGES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </optgroup>
                </SelectInput>
              </div>

              {/* Sort Saved */}
              <div>
                <SelectInput
                  aria-label="Sort saved opportunities"
                  value={savedFilters.sortBy}
                  onChange={(e) =>
                    setSavedFilters((prev) => ({
                      ...prev,
                      sortBy: e.target.value as SavedSortOption,
                    }))
                  }
                >
                  <option value="deadline_asc">Sort: Closest Deadline</option>
                  <option value="recently_saved">Sort: Recently Saved</option>
                  <option value="title_asc">Sort: Opportunity Name (A–Z)</option>
                </SelectInput>
              </div>
            </div>

            {/* Secondary Row: Deadline Filter + Curated Collection Filter (Reusing CURATED_COLLECTIONS) */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--eiq-border)]">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-[var(--eiq-muted)] mr-1">
                  Deadlines:
                </span>
                {(
                  [
                    { id: 'all', label: 'All Saved' },
                    { id: 'upcoming_only', label: 'Upcoming Only' },
                    { id: 'within_7d', label: 'Closing ≤ 7d' },
                    { id: 'within_30d', label: 'Closing ≤ 30d' },
                  ] as Array<{ id: SavedDeadlineFilter; label: string }>
                ).map((dl) => {
                  const active = savedFilters.deadlineFilter === dl.id;
                  return (
                    <button
                      key={dl.id}
                      type="button"
                      onClick={() =>
                        setSavedFilters((prev) => ({
                          ...prev,
                          deadlineFilter: dl.id,
                        }))
                      }
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--eiq-primary)]/15 border-[var(--eiq-primary)] text-[var(--eiq-primary)]'
                          : 'bg-[var(--eiq-canvas)] border-[var(--eiq-border)] text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)]'
                      }`}
                    >
                      {dl.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto min-w-0 max-w-full">
                <span className="text-[11px] font-semibold text-[var(--eiq-muted)] shrink-0">
                  Collection:
                </span>
                <select
                  aria-label="Filter saved by Curated Collection"
                  value={savedFilters.collectionId}
                  onChange={(e) =>
                    setSavedFilters((prev) => ({
                      ...prev,
                      collectionId: e.target.value,
                    }))
                  }
                  className="w-full sm:w-auto max-w-full min-w-0 bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--eiq-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--eiq-primary)]"
                >
                  <option value="all">All Collections</option>
                  {CURATED_COLLECTIONS.map((col) => (
                    <option key={col.id} value={col.id}>
                      {col.title}
                    </option>
                  ))}
                </select>

                {(savedFilters.query ||
                  savedFilters.category !== 'All' ||
                  savedFilters.stageFilter !== 'All' ||
                  savedFilters.deadlineFilter !== 'all' ||
                  savedFilters.collectionId !== 'all') && (
                  <button
                    type="button"
                    onClick={() => setSavedFilters(DEFAULT_SAVED_FILTERS)}
                    className="text-xs font-semibold text-[var(--eiq-primary)] hover:underline cursor-pointer"
                  >
                    Reset filters
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* B & E. Saved Opportunity Cards or Empty State */}
          {savedOverview.totalSavedCount === 0 ? (
            <ExperienceState
              kind="empty"
              variant="section"
              headingLevel="h3"
              eyebrow="Saved opportunities"
              title="Your next opportunity could start with a save"
              description="Bookmark internships, scholarships, fellowships, research programs, and hackathons from the Opportunity Radar so you can compare deadlines and prepare your applications."
              onRetry={onExploreRadar}
              retryLabel="Explore opportunities"
            />
          ) : filteredSavedItems.length === 0 ? (
            <ExperienceState
              kind="no-search-results"
              variant="section"
              headingLevel="h3"
              title={
                savedFilters.query.trim()
                  ? `No saved opportunities match "${savedFilters.query.trim()}"`
                  : 'No saved opportunities match these active filters'
              }
              description={`Reset your search or filter selections to view all ${savedOverview.totalSavedCount} saved opportunity record(s).`}
              onRetry={() => setSavedFilters(DEFAULT_SAVED_FILTERS)}
              retryLabel={`Show all saved (${savedOverview.totalSavedCount})`}
              secondaryActionLabel={savedFilters.query.trim() ? 'Clear search' : undefined}
              onSecondaryAction={
                savedFilters.query.trim()
                  ? () => setSavedFilters((prev) => ({ ...prev, query: '' }))
                  : undefined
              }
            />
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
              {filteredSavedItems.map((item) => {
                const { application: app, opportunity: opp } = item;
                const catMeta = getCategoryVisualMeta(item.category);
                const CatIcon = catMeta.icon;
                const targetOpp = opp || resolveOpportunityForApp(app);

                return (
                  <article data-listing={item.category}
                    key={app.id}
                    className="rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] hover:border-[var(--eiq-primary)]/50 p-5 sm:p-6 flex flex-col justify-between gap-4 transition-all"
                  >
                    <div className="space-y-3">
                      {/* Top Meta Row: Category, Eligibility, and Deadline */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border ${catMeta.badgeClass}`}
                          >
                            <CatIcon className="w-3.5 h-3.5 shrink-0" />
                            <span>{item.category}</span>
                          </span>
                          {item.eligibility && (
                            <EligibilityIndicator
                              status={item.eligibility.status}
                              passportState={item.eligibility.passportState}
                            />
                          )}
                        </div>
                        <DeadlineIndicator deadline={item.deadline} />
                      </div>

                      {/* Title & Organization */}
                      <div>
                        <button
                          type="button"
                          onClick={() => onInspectOpportunity(app.opportunityId)}
                          className="font-display font-bold text-lg text-[var(--eiq-ink)] hover:text-[var(--eiq-primary)] text-left transition-colors cursor-pointer"
                        >
                          {item.title}
                        </button>
                        <p className="text-xs font-medium text-[var(--eiq-muted)] mt-0.5">
                          {item.organization}
                        </p>
                      </div>

                      {/* Short Description */}
                      <p className="text-xs text-[var(--eiq-muted)] line-clamp-2 leading-relaxed">
                        {item.summary}
                      </p>

                      {/* Location, Work Mode, Verified Compensation, and Date Saved */}
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--eiq-muted)]">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--eiq-canvas)] border border-[var(--eiq-border)]">
                          <MapPin className="w-3.5 h-3.5 text-[var(--eiq-primary)]" />
                          <span>
                            {item.location} ({item.workMode})
                          </span>
                        </span>
                        {item.verifiedCompensation && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] text-[var(--eiq-primary)] font-medium">
                            <IndianRupee className="w-3.5 h-3.5" />
                            <span>{item.verifiedCompensation}</span>
                          </span>
                        )}
                        {(app.savedAt || app.updatedAt) && (
                          <span className="text-[11px] font-mono text-[var(--eiq-muted)]">
                            Saved:{' '}
                            {formatHumanCalendarDate(
                              app.savedAt || app.updatedAt || ''
                            )}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Action Bar: Stage Update, View Details, Add Reminder, Official Portal, Remove */}
                    <div className="pt-3.5 border-t border-[var(--eiq-border)] flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-h-[44px]">
                        <label
                          htmlFor={`saved-stage-${app.id}`}
                          className="text-xs font-medium text-[var(--eiq-muted)]"
                        >
                          Status:
                        </label>
                        <select
                          id={`saved-stage-${app.id}`}
                          value={app.stage}
                          onChange={(e) =>
                            onUpdateApplication({
                              opportunity: targetOpp,
                              stage: e.target.value as ApplicationStage,
                            })
                          }
                          className="min-h-[44px] sm:min-h-0 bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-lg px-2.5 py-1.5 text-base sm:text-xs font-semibold text-[var(--eiq-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--eiq-primary)] cursor-pointer"
                        >
                          {APPLICATION_STAGES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          className="!min-h-[44px] sm:!min-h-[34px]"
                          onClick={() => onInspectOpportunity(app.opportunityId)}
                        >
                          View details
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          className="!min-h-[44px] sm:!min-h-[34px]"
                          onClick={() =>
                            openCreateReminderModal({
                              opportunityId: app.opportunityId,
                              opportunityTitle: item.title,
                              organization: item.organization,
                              defaultDate: item.deadline,
                            })
                          }
                          iconLeft={<Bell className="w-3.5 h-3.5 text-[var(--eiq-primary)]" />}
                        >
                          Remind
                        </Button>
                        {app.officialUrl && (
                          <a
                            href={app.officialUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[44px] sm:min-h-0 px-3 py-1.5 rounded-lg bg-[var(--eiq-primary)] hover:bg-[#7C3AED] text-white text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                          >
                            <span>Official Page</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onUnsaveFromSavedList(app.opportunityId)
                          }
                          aria-label={`Remove ${item.title} from saved opportunities`}
                          title="Remove from saved opportunities"
                          className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 p-2 rounded-lg text-[var(--eiq-muted)] hover:text-[#F87171] hover:bg-[#F87171]/10 inline-flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          SUB-WORKSPACE 2: APPLICATION TRACKER (SECTION 4)
         ===================================================================== */}
      {activeSubTab === 'applications' && (
        <div className="space-y-6" data-testid="application-tracker-workspace">
          {/* Dimensional Recruitment Journey Banner */}
          <section className={workspaceStyles.trackerHero} aria-label="Application progress">
            <div className="min-w-0">
              <div className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--eiq-primary)]">
                Recruitment journey
              </div>
              <h2 className="font-display font-extrabold text-xl sm:text-2xl text-[var(--eiq-ink)] tracking-tight mt-1">
                From first save to final outcome
              </h2>
              <p className="text-sm text-[var(--eiq-muted)] mt-1.5 leading-relaxed max-w-xl">
                Track your own stages, private notes, interviews, and follow-ups across all nine canonical milestones. Stage counts reflect your recorded updates, not predicted hiring outcomes.
              </p>

              <div className={workspaceStyles.trackerHeroStats}>
                {(['Saved', 'Applied', 'Interview', 'Selected'] as const).map((stage) => (
                  <button
                    type="button"
                    key={stage}
                    aria-pressed={trackerStageFilter === stage}
                    onClick={() =>
                      setTrackerStageFilter((prev) => (prev === stage ? 'All' : stage))
                    }
                    className={workspaceStyles.trackerStatBtn}
                  >
                    <span className={workspaceStyles.trackerStatCount}>
                      {stageCounts[stage] || 0}
                    </span>
                    <span className={workspaceStyles.trackerStatLabel}>{stage}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className={workspaceStyles.trackerArtWrap}>
              <TrackerJourneyArtwork className="w-full max-w-[260px]" />
            </div>
          </section>

          {/* A. Interactive 4-Phase / 9-Stage Recruitment Timeline */}
          <div
            className="rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] p-5 sm:p-6 space-y-4"
            data-testid="tracker-stage-timeline"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display font-bold text-base text-[var(--eiq-ink)]">
                  Interactive stage timeline
                </h2>
                <p className="text-sm text-[var(--eiq-muted)]">
                  Select a phase or any of the nine canonical stages to focus your list.
                </p>
              </div>
              {trackerStageFilter !== 'All' && (
                <button
                  type="button"
                  onClick={() => setTrackerStageFilter('All')}
                  className="text-xs font-semibold text-[var(--eiq-primary)] hover:underline self-start sm:self-auto cursor-pointer"
                >
                  Show all stages ({applications.length})
                </button>
              )}
            </div>

            <div className={workspaceStyles.stageTimelineRail}>
              {APPLICATION_STAGE_GROUPS.map((group, groupIndex) => {
                const groupTotal = group.stages.reduce(
                  (acc, st) => acc + (stageCounts[st] || 0),
                  0
                );
                const isGroupSelected = trackerStageFilter === group.key;
                return (
                  <div
                    key={group.key}
                    data-active={isGroupSelected}
                    className={workspaceStyles.stageGroupNode}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setTrackerStageFilter(isGroupSelected ? 'All' : group.key)
                      }
                      className={workspaceStyles.stageGroupHead}
                    >
                      <span className="inline-flex items-center gap-2.5 min-w-0">
                        <span className={workspaceStyles.stageStepIndex} aria-hidden="true">
                          0{groupIndex + 1}
                        </span>
                        <span className="font-display font-bold text-sm text-[var(--eiq-ink)] truncate">
                          {group.label}
                        </span>
                      </span>
                      <span className="font-mono font-bold text-base text-[var(--eiq-primary)] tabular-nums">
                        {groupTotal}
                      </span>
                    </button>

                    <div className={workspaceStyles.stageChipRow}>
                      {group.stages.map((st) => {
                        const isStageActive = trackerStageFilter === st;
                        return (
                          <button
                            key={st}
                            type="button"
                            aria-pressed={isStageActive}
                            onClick={() =>
                              setTrackerStageFilter(isStageActive ? 'All' : st)
                            }
                            className={workspaceStyles.stageChip}
                          >
                            <span>{st}</span>
                            <strong className="font-mono tabular-nums opacity-85">
                              {stageCounts[st] || 0}
                            </strong>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* B. Tracker Toolbar: Search + View Mode Switcher (List / Board / Calendar) */}
          <div className="rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md flex items-center">
              <Search className="w-4 h-4 text-[var(--eiq-muted)] absolute left-3.5 pointer-events-none" />
              <input
                type="search"
                aria-label="Search tracked applications"
                value={trackerSearchQuery}
                onChange={(e) => setTrackerSearchQuery(e.target.value)}
                placeholder="Search by title, organization, or stage..."
                className="w-full bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-[var(--eiq-ink)] placeholder:text-[var(--eiq-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--eiq-primary)]"
              />
            </div>

            <div className="flex items-center gap-2 overflow-x-auto max-w-full">
              <div
                role="group"
                aria-label="Tracker layout mode"
                className="flex items-center gap-1 bg-[var(--eiq-canvas)] p-1 rounded-xl border border-[var(--eiq-border)] shrink-0"
              >
                <button
                  type="button"
                  aria-pressed={trackerViewMode === 'list'}
                  data-testid="tracker-view-list"
                  onClick={() => setTrackerViewMode('list')}
                  className={`px-3 sm:px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--eiq-primary)] ${
                    trackerViewMode === 'list'
                      ? 'bg-[var(--eiq-action)] text-white'
                      : 'text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)]'
                  }`}
                >
                  <LayoutList className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    List<span className="hidden sm:inline"> View</span>
                  </span>
                </button>
                <button
                  type="button"
                  aria-pressed={trackerViewMode === 'board'}
                  data-testid="tracker-view-board"
                  onClick={() => setTrackerViewMode('board')}
                  className={`px-3 sm:px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--eiq-primary)] ${
                    trackerViewMode === 'board'
                      ? 'bg-[var(--eiq-action)] text-white'
                      : 'text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)]'
                  }`}
                >
                  <Kanban className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Board<span className="hidden sm:inline"> View</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeSubTab('calendar')}
                  className="px-3 sm:px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--eiq-primary)]"
                >
                  <CalendarIcon className="w-3.5 h-3.5 text-[var(--eiq-primary)] shrink-0" aria-hidden="true" />
                  <span>
                    Calendar<span className="hidden sm:inline"> View</span>
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Empty State or Tracker Views */}
          {applications.length === 0 ? (
            <ExperienceState
              kind="empty"
              variant="section"
              headingLevel="h3"
              testId="tracker-empty-state"
              eyebrow="Application tracker"
              title="No tracked applications yet"
              description="Bookmark any verified opportunity to track its progress from Preparing and Applied through Assessments, Interviews, and final outcomes."
              onRetry={onExploreRadar}
              retryLabel="Explore Opportunity Radar"
              actionHref="/programs"
              actionLabel="Recurring programs"
            />
          ) : trackerViewMode === 'list' ? (
            /* 1. LIST VIEW */
            filteredTrackerApplications.length === 0 ? (
              <ExperienceState
                kind="no-search-results"
                variant="section"
                headingLevel="h3"
                title="No applications match this filter"
                description="Clear your tracker search or switch stage filters to review your saved applications."
                onRetry={() => {
                  setTrackerSearchQuery('');
                  setTrackerStageFilter('All');
                }}
                retryLabel="Reset tracker filters"
              />
            ) : (
              <div className="space-y-4">
                {filteredTrackerApplications.map((app) => {
                  const targetOpp = resolveOpportunityForApp(app);
                  const isExpanded = expandedAppId === app.id;
                  const linkedReminders = reminders.filter(
                    (r) => r.opportunityId === app.opportunityId && !r.completed
                  );

                  const phaseIndex = APPLICATION_STAGE_GROUPS.findIndex((g) =>
                    g.stages.includes(app.stage)
                  );
                  const isNegativeOutcome =
                    app.stage === 'Rejected' || app.stage === 'Withdrawn';

                  const notesVal =
                    draftNotes[app.id] !== undefined
                      ? draftNotes[app.id]
                      : app.notes || '';
                  const followUpVal =
                    draftFollowUp[app.id] !== undefined
                      ? draftFollowUp[app.id]
                      : app.nextFollowUpDate || '';
                  const interviewVal =
                    draftInterviewDate[app.id] !== undefined
                      ? draftInterviewDate[app.id]
                      : app.interviewOrAssessmentDate || '';
                  const refVal =
                    draftRefId[app.id] !== undefined
                      ? draftRefId[app.id]
                      : app.referenceId || '';

                  return (
                    <article data-listing={app.category}
                      key={app.id}
                      data-testid={`tracker-card-${app.opportunityId}`}
                      className="rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] p-5 sm:p-6 space-y-4 transition-all"
                    >
                      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                        <div className="space-y-2 min-w-0 flex-1">
                          {/* Unboxed metadata row */}
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--eiq-muted)]">
                            <span className="font-semibold text-[var(--eiq-primary)]">
                              {app.category}
                            </span>
                            <span aria-hidden="true">·</span>
                            <DeadlineIndicator deadline={app.deadline} />
                            {app.appliedAt && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono text-[var(--eiq-primary)]">
                                  Applied {formatHumanCalendarDate(app.appliedAt)}
                                </span>
                              </>
                            )}
                            {app.updatedAt && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">
                                  Updated {formatHumanCalendarDate(app.updatedAt)}
                                </span>
                              </>
                            )}
                          </div>

                          <div>
                            <button
                              type="button"
                              onClick={() => onInspectOpportunity(app.opportunityId)}
                              className="font-display font-bold text-lg sm:text-xl text-[var(--eiq-ink)] hover:text-[var(--eiq-primary)] text-left transition-colors cursor-pointer leading-snug"
                            >
                              {app.opportunityTitle}
                            </button>
                            <p className="text-sm font-medium text-[var(--eiq-muted)] mt-0.5">
                              {app.organization}
                            </p>
                            {isNotAppliedReason(app.notAppliedReason) && <p className="text-xs text-[var(--eiq-muted)] mt-1">Not applied: {NOT_APPLIED_REASONS[app.notAppliedReason]}</p>}
                          </div>

                          {/* 4-Step Inline Mini Journey Bar */}
                          <div className="flex items-center gap-3 pt-0.5">
                            <div
                              className={`${workspaceStyles.miniJourneySteps} flex-1`}
                              aria-label={`Stage progress: ${app.stage}`}
                            >
                              {APPLICATION_STAGE_GROUPS.map((grp, idx) => (
                                <span
                                  key={grp.key}
                                  className={workspaceStyles.miniJourneyBar}
                                  data-filled={idx <= Math.max(0, phaseIndex)}
                                  data-outcome={
                                    isNegativeOutcome && idx === phaseIndex
                                      ? 'negative'
                                      : undefined
                                  }
                                />
                              ))}
                            </div>
                            <span className="text-xs font-semibold text-[var(--eiq-ink)]">
                              {app.stage}
                            </span>
                          </div>
                        </div>

                        {/* Stage Selector & Primary Actions */}
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <div className="flex items-center gap-2 bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-xl px-3 py-1.5 min-h-[44px] sm:min-h-[38px]">
                            <label
                              htmlFor={`tracker-list-stage-${app.id}`}
                              className="text-xs font-medium text-[var(--eiq-muted)]"
                            >
                              Stage:
                            </label>
                            <select
                              id={`tracker-list-stage-${app.id}`}
                              value={app.stage}
                              onChange={(e) =>
                                onUpdateApplication({
                                  opportunity: targetOpp,
                                  stage: e.target.value as ApplicationStage,
                                })
                              }
                              className="bg-transparent text-base sm:text-xs font-bold text-[var(--eiq-ink)] focus:outline-none cursor-pointer"
                            >
                              {APPLICATION_STAGES.map((st) => (
                                <option
                                  key={st}
                                  value={st}
                                  className="bg-[var(--eiq-surface)]"
                                >
                                  {st}
                                </option>
                              ))}
                            </select>
                          </div>

                          <Button
                            variant="secondary"
                            size="sm"
                            className="!min-h-[44px] sm:!min-h-[34px]"
                            onClick={() =>
                              setExpandedAppId(isExpanded ? null : app.id)
                            }
                            iconLeft={<FileText className="w-3.5 h-3.5" />}
                          >
                            {isExpanded
                              ? 'Hide Notes & History'
                              : app.notes ||
                                  app.nextFollowUpDate ||
                                  app.interviewOrAssessmentDate
                                ? 'Notes, Dates & History'
                                : 'Add Notes & Dates'}
                          </Button>

                          <Button
                            variant="secondary"
                            size="sm"
                            className="!min-h-[44px] sm:!min-h-[34px]"
                            onClick={() =>
                              openCreateReminderModal({
                                opportunityId: app.opportunityId,
                                opportunityTitle: app.opportunityTitle,
                                organization: app.organization,
                                defaultDate: app.deadline,
                              })
                            }
                            iconLeft={
                              <Bell className="w-3.5 h-3.5 text-[var(--eiq-primary)]" />
                            }
                          >
                            Add Reminder
                          </Button>

                          {app.officialUrl && (
                            <a
                              href={app.officialUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3.5 py-2 min-h-[44px] sm:min-h-[38px] rounded-xl bg-[var(--eiq-action)] hover:opacity-95 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-opacity"
                            >
                              <span>Official Link</span>
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}

                          <button
                            type="button"
                            onClick={() => setConfirmDeleteAppOppId(app.opportunityId)}
                            aria-label={`Delete application record for ${app.opportunityTitle}`}
                            className="p-2 min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] rounded-xl text-[var(--eiq-muted)] hover:text-[#D92652] hover:bg-[#FF527D]/10 transition-colors cursor-pointer grid place-items-center"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Clean Compact Summary Strip (Notes, Round Date, Follow-up, Ref ID, Reminders) */}
                      {(app.notes ||
                        app.nextFollowUpDate ||
                        app.interviewOrAssessmentDate ||
                        app.referenceId ||
                        linkedReminders.length > 0) &&
                        !isExpanded && (
                          <div className="pt-3.5 border-t border-[var(--eiq-border)] flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[var(--eiq-muted)]">
                            {app.interviewOrAssessmentDate && (
                              <span className="font-mono font-semibold text-[var(--eiq-primary)]">
                                Round: {formatHumanCalendarDate(app.interviewOrAssessmentDate)}
                              </span>
                            )}
                            {app.nextFollowUpDate && (
                              <span className="font-mono font-medium text-[var(--eiq-ink)]">
                                Follow-up: {formatHumanCalendarDate(app.nextFollowUpDate)}
                              </span>
                            )}
                            {app.referenceId && (
                              <span className="font-mono">
                                Ref: {app.referenceId}
                              </span>
                            )}
                            {app.notes && (
                              <span className="inline-flex items-center gap-1.5 text-[var(--eiq-ink)] max-w-lg truncate">
                                <Lock
                                  className="w-3.5 h-3.5 text-[var(--eiq-primary)] shrink-0"
                                  aria-hidden="true"
                                />
                                <span className="truncate">{app.notes}</span>
                              </span>
                            )}
                            {linkedReminders.map((rem) => (
                              <span
                                key={rem.id}
                                className="inline-flex items-center gap-1 text-[var(--eiq-primary)] font-medium"
                              >
                                <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>
                                  {rem.title} ({rem.reminderDate})
                                </span>
                              </span>
                            ))}
                          </div>
                        )}

                      {/* Expanded Editor: Private Notes, Key Dates & Chronological Application History */}
                      {isExpanded && (
                        <div className="pt-5 border-t border-[var(--eiq-border)] grid grid-cols-1 lg:grid-cols-12 gap-5">
                          <div className="lg:col-span-7 rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] p-5 space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-display font-bold text-sm text-[var(--eiq-ink)] flex items-center gap-2">
                                <Lock className="w-4 h-4 text-[var(--eiq-primary)]" />
                                <span>Private Notes, Interviews &amp; Follow-Ups</span>
                              </span>
                              <span className="text-xs text-[var(--eiq-muted)]">
                                Private to your workspace
                              </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                              <div>
                                <label
                                  htmlFor={`followup-date-${app.id}`}
                                  className="block text-xs font-medium text-[var(--eiq-muted)] mb-1.5"
                                >
                                  Next Follow-Up Date
                                </label>
                                <TextInput
                                  id={`followup-date-${app.id}`}
                                  type="date"
                                  value={followUpVal}
                                  onChange={(e) =>
                                    setDraftFollowUp((prev) => ({
                                      ...prev,
                                      [app.id]: e.target.value,
                                    }))
                                  }
                                />
                              </div>

                              <div>
                                <label
                                  htmlFor={`interview-date-${app.id}`}
                                  className="block text-xs font-medium text-[var(--eiq-muted)] mb-1.5"
                                >
                                  Assessment / Interview Date
                                </label>
                                <TextInput
                                  id={`interview-date-${app.id}`}
                                  type="date"
                                  value={interviewVal}
                                  onChange={(e) =>
                                    setDraftInterviewDate((prev) => ({
                                      ...prev,
                                      [app.id]: e.target.value,
                                    }))
                                  }
                                />
                              </div>

                              <div>
                                <label
                                  htmlFor={`ref-id-${app.id}`}
                                  className="block text-xs font-medium text-[var(--eiq-muted)] mb-1.5"
                                >
                                  Portal Reference ID
                                </label>
                                <TextInput
                                  id={`ref-id-${app.id}`}
                                  placeholder="e.g., APP-2026-901"
                                  value={refVal}
                                  onChange={(e) =>
                                    setDraftRefId((prev) => ({
                                      ...prev,
                                      [app.id]: e.target.value,
                                    }))
                                  }
                                />
                              </div>
                            </div>

                            <div>
                              <label
                                htmlFor={`private-notes-${app.id}`}
                                className="block text-xs font-medium text-[var(--eiq-muted)] mb-1.5"
                              >
                                Private Notes
                              </label>
                              <TextareaInput
                                id={`private-notes-${app.id}`}
                                rows={3}
                                placeholder="e.g., Submitted updated resume, recruiter follow-up scheduled, prepare system design notes..."
                                value={notesVal}
                                onChange={(e) =>
                                  setDraftNotes((prev) => ({
                                    ...prev,
                                    [app.id]: e.target.value,
                                  }))
                                }
                              />
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                              {app.notes && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDraftNotes((prev) => ({
                                      ...prev,
                                      [app.id]: '',
                                    }));
                                    onUpdateApplication({
                                      opportunity: targetOpp,
                                      stage: app.stage,
                                      notes: '',
                                      nextFollowUpDate: followUpVal,
                                      interviewOrAssessmentDate: interviewVal,
                                      referenceId: refVal,
                                    });
                                  }}
                                  className="text-xs font-semibold text-[#D92652] hover:underline cursor-pointer"
                                >
                                  Delete private note
                                </button>
                              )}
                              <div className="flex items-center gap-2 ml-auto">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setExpandedAppId(null)}
                                >
                                  Close
                                </Button>
                                <Button
                                  variant="primary"
                                  size="sm"
                                  onClick={() => {
                                    onUpdateApplication({
                                      opportunity: targetOpp,
                                      stage: app.stage,
                                      notes: notesVal,
                                      nextFollowUpDate: followUpVal,
                                      interviewOrAssessmentDate: interviewVal,
                                      referenceId: refVal,
                                    });
                                  }}
                                >
                                  Save Details
                                </Button>
                              </div>
                            </div>
                          </div>

                          {/* Right 5 Cols: Chronological Application History */}
                          <div className="lg:col-span-5 rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] p-5 space-y-3.5">
                            <div className="flex items-center gap-2 font-display font-bold text-sm text-[var(--eiq-ink)]">
                              <History className="w-4 h-4 text-[var(--eiq-primary)]" />
                              <span>Application History</span>
                            </div>

                            {!app.history || app.history.length === 0 ? (
                              <div className="text-sm text-[var(--eiq-muted)] space-y-1.5 py-2">
                                <p>
                                  Current status:{' '}
                                  <strong className="text-[var(--eiq-ink)]">
                                    {app.stage}
                                  </strong>
                                </p>
                                <p className="text-xs text-[var(--eiq-muted)] leading-relaxed">
                                  Stage updates, submissions, and recorded transitions appear here chronologically.
                                </p>
                              </div>
                            ) : (
                              <ol className="space-y-3 border-l-2 border-[var(--eiq-border)] ml-2 pl-4">
                                {app.history.map((h) => (
                                  <li key={h.id} className="text-xs space-y-0.5">
                                    <div className="font-semibold text-[var(--eiq-ink)]">
                                      {h.label}
                                    </div>
                                    <div className="text-xs font-mono text-[var(--eiq-muted)]">
                                      {formatHumanCalendarDate(
                                        h.timestamp.slice(0, 10)
                                      )}
                                    </div>
                                  </li>
                                ))}
                              </ol>
                            )}
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )
          ) : (
            /* 2. RESPONSIVE KANBAN BOARD (Horizontal Snap Rail on Desktop, Accessible Stage Switcher on Mobile/Tablet) */
            <div className="space-y-4" data-testid="tracker-kanban-board">
              <div
                className="lg:hidden flex items-center gap-2 overflow-x-auto bg-[var(--eiq-surface)] p-3 rounded-2xl border border-[var(--eiq-border)]"
                role="tablist"
                aria-label="Kanban stage selector"
                onKeyDown={(e) => {
                  const idx = APPLICATION_STAGES.indexOf(mobileBoardStage);
                  if (idx < 0) return;
                  let nextIdx: number | null = null;
                  if (e.key === 'ArrowRight') nextIdx = (idx + 1) % APPLICATION_STAGES.length;
                  else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + APPLICATION_STAGES.length) % APPLICATION_STAGES.length;
                  else if (e.key === 'Home') nextIdx = 0;
                  else if (e.key === 'End') nextIdx = APPLICATION_STAGES.length - 1;
                  if (nextIdx === null) return;
                  e.preventDefault();
                  setMobileBoardStage(APPLICATION_STAGES[nextIdx]);
                  const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
                  buttons[nextIdx]?.focus();
                }}
              >
                {APPLICATION_STAGES.map((st) => {
                  const active = mobileBoardStage === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      tabIndex={active ? 0 : -1}
                      onClick={() => setMobileBoardStage(st)}
                      className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--eiq-action)] text-white'
                          : 'bg-[var(--eiq-canvas)] text-[var(--eiq-muted)] border border-[var(--eiq-border)]'
                      }`}
                    >
                      {st} ({stageCounts[st] || 0})
                    </button>
                  );
                })}
              </div>

              <div className={workspaceStyles.kanbanRail}>
                {APPLICATION_STAGES.map((stageCol) => {
                  const colApps = filteredTrackerApplications.filter(
                    (a) => a.stage === stageCol
                  );
                  const isHiddenOnMobile = stageCol !== mobileBoardStage;

                  return (
                    <div
                      key={stageCol}
                      data-testid={`kanban-col-${stageCol}`}
                      className={`${workspaceStyles.kanbanColumn} ${
                        isHiddenOnMobile ? 'hidden lg:flex' : 'flex'
                      }`}
                    >
                      <div className="flex items-center justify-between pb-2.5 border-b border-[var(--eiq-border)]">
                        <span className="font-display font-bold text-sm text-[var(--eiq-ink)]">
                          {stageCol}
                        </span>
                        <span className="font-mono text-xs font-bold text-[var(--eiq-primary)] tabular-nums">
                          {colApps.length}
                        </span>
                      </div>

                      {colApps.length === 0 ? (
                        <div className="flex-1 flex items-center justify-center text-center p-4 text-xs text-[var(--eiq-muted)]">
                          No applications in {stageCol}
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {colApps.map((app) => {
                            const targetOpp = resolveOpportunityForApp(app);
                            return (
                              <div
                                key={app.id}
                                className={workspaceStyles.kanbanCard}
                              >
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <span className="font-semibold text-[var(--eiq-primary)] truncate">
                                    {app.organization}
                                  </span>
                                  <DeadlineIndicator deadline={app.deadline} />
                                </div>

                                <button
                                  type="button"
                                  onClick={() =>
                                    onInspectOpportunity(app.opportunityId)
                                  }
                                  className="font-display font-bold text-sm text-[var(--eiq-ink)] hover:text-[var(--eiq-primary)] text-left line-clamp-2 cursor-pointer leading-snug"
                                >
                                  {app.opportunityTitle}
                                </button>

                                {(app.interviewOrAssessmentDate || app.nextFollowUpDate) && (
                                  <div className="text-xs font-mono text-[var(--eiq-muted)] space-y-0.5">
                                    {app.interviewOrAssessmentDate && (
                                      <div>
                                        Round: {formatHumanCalendarDate(app.interviewOrAssessmentDate)}
                                      </div>
                                    )}
                                    {app.nextFollowUpDate && (
                                      <div>
                                        Follow-up: {formatHumanCalendarDate(app.nextFollowUpDate)}
                                      </div>
                                    )}
                                  </div>
                                )}

                                {app.notes && (
                                  <p className="text-xs text-[var(--eiq-muted)] line-clamp-2 bg-[var(--eiq-surface)] px-2.5 py-2 rounded-lg border border-[var(--eiq-border)]">
                                    {app.notes}
                                  </p>
                                )}

                                <div className="pt-2.5 border-t border-[var(--eiq-border)] space-y-2">
                                  <label
                                    htmlFor={`board-stage-${app.id}`}
                                    className="sr-only"
                                  >
                                    Move {app.opportunityTitle} to stage
                                  </label>
                                  <select
                                    id={`board-stage-${app.id}`}
                                    value={app.stage}
                                    onChange={(e) =>
                                      onUpdateApplication({
                                        opportunity: targetOpp,
                                        stage: e.target
                                          .value as ApplicationStage,
                                      })
                                    }
                                    className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-lg px-2.5 py-1.5 min-h-[36px] text-xs font-semibold text-[var(--eiq-ink)] w-full cursor-pointer"
                                  >
                                    {APPLICATION_STAGES.map((st) => (
                                      <option key={st} value={st}>
                                        Move: {st}
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setExpandedAppId(app.id);
                                      setTrackerViewMode('list');
                                    }}
                                    className="text-xs font-semibold text-[var(--eiq-primary)] hover:underline cursor-pointer"
                                  >
                                    Edit notes, dates &amp; history &rarr;
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          SUB-WORKSPACE 3: PERSONAL REMINDERS & FOLLOW-UPS (SECTION 5)
         ===================================================================== */}
      {activeSubTab === 'reminders' && (
        <div className="space-y-6" data-testid="reminders-workspace">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left 8 Cols: Reminder Management List */}
            <div className="lg:col-span-8 space-y-4">
              {/* Filter Tabs */}
              <div className="rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      {
                        id: 'active',
                        label: `All Active (${reminderCounts.active})`,
                      },
                      {
                        id: 'due_today',
                        label: `Due Today (${reminderCounts.dueToday})`,
                      },
                      {
                        id: 'overdue',
                        label: `Overdue (${reminderCounts.overdue})`,
                      },
                      {
                        id: 'upcoming',
                        label: `Upcoming (${reminderCounts.upcoming})`,
                      },
                      {
                        id: 'completed',
                        label: `Completed (${reminderCounts.completed})`,
                      },
                    ] as const
                  ).map((f) => {
                    const active = reminderFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setReminderFilter(f.id)}
                        className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--eiq-primary)] ${
                          active
                            ? 'bg-[var(--eiq-action)] text-white'
                            : 'bg-[var(--eiq-canvas)] text-[var(--eiq-muted)] border border-[var(--eiq-border)] hover:text-[var(--eiq-ink)]'
                        }`}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>

                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => openCreateReminderModal()}
                  iconLeft={<Plus className="w-3.5 h-3.5" />}
                >
                  New Reminder
                </Button>
              </div>

              {/* Reminders List */}
              {filteredReminders.length === 0 ? (
                <ExperienceState
                  kind="empty"
                  variant="section"
                  headingLevel="h3"
                  eyebrow="Personal reminders"
                  title={
                    reminderFilter === 'completed'
                      ? 'No completed reminders yet'
                      : 'No upcoming reminders'
                  }
                  description="Set personal reminders to submit applications, prepare for coding assessments, or follow up with recruiters so you never miss a step."
                  onRetry={() => openCreateReminderModal()}
                  retryLabel="Create a personal reminder"
                />
              ) : (
                <div className="space-y-3">
                  {filteredReminders.map((rem) => {
                    const urgency = getReminderUrgencyState(
                      rem,
                      referenceTodayKey
                    );
                    const formattedTime = formatReminderTimeLocal(
                      rem.reminderTime
                    );

                    return (
                      <article
                        key={rem.id}
                        className="rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="flex items-start gap-3.5 min-w-0">
                          <button
                            type="button"
                            onClick={() =>
                              onToggleReminderComplete(rem.id, !rem.completed)
                            }
                            aria-label={
                              rem.completed
                                ? `Reopen reminder ${rem.title}`
                                : `Mark reminder ${rem.title} complete`
                            }
                            className={`mt-0.5 w-6 h-6 rounded-md border flex items-center justify-center transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--eiq-primary)] ${
                              rem.completed
                                ? 'bg-[var(--eiq-action)] border-[var(--eiq-action)] text-white'
                                : 'bg-[var(--eiq-canvas)] border-[var(--eiq-border)] hover:border-[var(--eiq-primary)]'
                            }`}
                          >
                            {rem.completed && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                          </button>

                          <div className="space-y-1.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                              <span
                                className={`font-semibold ${
                                  urgency === 'overdue'
                                    ? 'text-[#BE123C] dark:text-[#FF7395]'
                                    : urgency === 'due_today'
                                    ? 'text-[#B45309] dark:text-[#FFC857]'
                                    : urgency === 'completed'
                                    ? 'text-[var(--eiq-muted)]'
                                    : 'text-[var(--eiq-primary)]'
                                }`}
                              >
                                {urgency === 'overdue'
                                  ? 'Overdue Reminder'
                                  : urgency === 'due_today'
                                  ? 'Due Today'
                                  : urgency === 'completed'
                                  ? 'Completed'
                                  : 'Upcoming Reminder'}
                              </span>

                              <span aria-hidden="true" className="text-[var(--eiq-muted)]">·</span>

                              <span className="font-medium text-[var(--eiq-muted)]">
                                {rem.reminderType}
                              </span>

                              <span aria-hidden="true" className="text-[var(--eiq-muted)]">·</span>

                              <span className="font-mono tabular-nums font-semibold text-[var(--eiq-ink)]">
                                {formatHumanCalendarDate(rem.reminderDate)}
                                {formattedTime ? ` · ${formattedTime}` : ''}
                              </span>
                            </div>

                            <h3
                              className={`font-display font-bold text-base ${
                                rem.completed
                                  ? 'line-through text-[var(--eiq-muted)]'
                                  : 'text-[var(--eiq-ink)]'
                              }`}
                            >
                              {rem.title}
                            </h3>

                            {rem.description && (
                              <p className="text-sm text-[var(--eiq-muted)] leading-relaxed">
                                {rem.description}
                              </p>
                            )}

                            {rem.opportunityId && (
                              <button
                                type="button"
                                onClick={() =>
                                  onInspectOpportunity(rem.opportunityId!)
                                }
                                className="text-xs font-semibold text-[var(--eiq-primary)] hover:underline inline-flex items-center gap-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--eiq-primary)] rounded"
                              >
                                <span>
                                  Linked:{' '}
                                  {rem.opportunityTitle || rem.organization}
                                </span>
                                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              onToggleReminderComplete(rem.id, !rem.completed)
                            }
                          >
                            {rem.completed ? 'Reopen' : 'Complete'}
                          </Button>
                          <button
                            type="button"
                            onClick={() => openEditReminderModal(rem)}
                            aria-label={`Edit reminder ${rem.title}`}
                            className="p-2.5 min-w-[40px] min-h-[40px] grid place-items-center rounded-xl text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] hover:bg-[var(--eiq-soft)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--eiq-primary)]"
                          >
                            <Edit3 className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteReminderId(rem.id)}
                            aria-label={`Delete reminder ${rem.title}`}
                            className="p-2.5 min-w-[40px] min-h-[40px] grid place-items-center rounded-xl text-[var(--eiq-muted)] hover:text-[#BE123C] dark:hover:text-[#FF7395] hover:bg-[#FFF1F5] dark:hover:bg-[#2F1522] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--eiq-primary)]"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right 4 Cols: Honest Notification & Alert Center */}
            <div className="lg:col-span-4 space-y-4">
              <div className="rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <Bell className="w-5 h-5 text-[var(--eiq-primary)]" aria-hidden="true" />
                  <h2 className="font-display font-bold text-base text-[var(--eiq-ink)]">
                    Reminder Delivery &amp; Notifications
                  </h2>
                </div>

                <p className="text-sm text-[var(--eiq-muted)] leading-relaxed">
                  In-app reminders appear automatically in your Student
                  Dashboard, Application Tracker, and Calendar. You can also
                  enable optional browser notifications when configured.
                </p>

                <div className="rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] p-4 space-y-3">
                  {(() => {
                    const webPushConfigured = isClientWebPushConfigured();
                    return (
                      <>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[var(--eiq-ink)]">
                            Browser Web Push
                          </span>
                          <span
                            className={`font-mono font-semibold ${
                              webPushConfigured &&
                              browserNotificationsEnabled &&
                              browserNotificationPermission === 'granted'
                                ? 'text-[var(--eiq-primary)]'
                                : 'text-[var(--eiq-muted)]'
                            }`}
                          >
                            {!webPushConfigured
                              ? 'Not Configured'
                              : browserNotificationPermission === 'unsupported'
                                ? 'Unsupported in Browser'
                                : browserNotificationsEnabled &&
                                    browserNotificationPermission === 'granted'
                                  ? 'Enabled'
                                  : browserNotificationPermission === 'denied'
                                    ? 'Blocked in Browser'
                                    : 'Off'}
                          </span>
                        </div>

                        <p className="text-xs text-[var(--eiq-muted)] leading-relaxed">
                          {webPushConfigured
                            ? 'Requests permission only when you click enable. In-app reminders remain active regardless of browser push status.'
                            : 'Optional Browser Web Push is not configured in this environment. Browser permission is not requested, and your in-app reminders and preferences remain fully active.'}
                        </p>

                        {!webPushConfigured ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled
                            iconLeft={<BellOff className="w-3.5 h-3.5" />}
                          >
                            Web Push Not Configured
                          </Button>
                        ) : browserNotificationsEnabled &&
                          browserNotificationPermission === 'granted' ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={onDisableBrowserNotifications}
                            iconLeft={<BellOff className="w-3.5 h-3.5" />}
                          >
                            Disable Browser Notifications
                          </Button>
                        ) : (
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={
                              browserNotificationPermission === 'unsupported' ||
                              browserNotificationPermission === 'denied'
                            }
                            onClick={onRequestBrowserNotifications}
                            iconLeft={<Bell className="w-3.5 h-3.5" />}
                          >
                            Enable Browser Notifications
                          </Button>
                        )}
                      </>
                    );
                  })()}
                </div>

                <div className="pt-3 border-t border-[var(--eiq-border)] space-y-3">
                  <FormField label="In-App Alert Digest Preference">
                    {(props) => (
                      <SelectInput
                        {...props}
                        value={profile.digestFrequency}
                        onChange={(e) =>
                          onUpdateDigestPreferences(
                            e.target.value as StudentProfile['digestFrequency'],
                            profile.quietHours
                          )
                        }
                      >
                        <option value="Daily">Daily Summary</option>
                        <option value="Weekly">Weekly Digest</option>
                        <option value="Closing Soon Only">
                          Closing Soon Only (≤7 Days)
                        </option>
                        <option value="Paused">Paused</option>
                      </SelectInput>
                    )}
                  </FormField>
                </div>
              </div>

              {/* Scheduled Opportunity Offset Reminders (Prompt 25 Section 3) */}
              <div
                className="rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] p-5 space-y-3"
                data-testid="scheduled-opportunity-reminders-panel"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display font-bold text-sm text-[var(--eiq-ink)]">
                    Automated Deadline Offset Schedule
                  </h3>
                  <span className="text-xs font-mono tabular-nums text-[var(--eiq-primary)] font-semibold">
                    {
                      scheduledReminders.filter(
                        (r) =>
                          r.status !== 'superseded_by_deadline_change' &&
                          r.status !== 'dismissed' &&
                          r.status !== 'cancelled_stage_terminal'
                      ).length
                    }{' '}
                    active
                  </span>
                </div>
                <p className="text-xs text-[var(--eiq-muted)] leading-relaxed">
                  Deterministic offset reminders (14d, 7d, 3d, 1d, Deadline day).
                  Enable, pause, snooze, or dismiss individually.
                </p>

                {scheduledReminders.filter(
                  (r) =>
                    r.status !== 'superseded_by_deadline_change' &&
                    r.status !== 'dismissed' &&
                    r.status !== 'cancelled_stage_terminal'
                ).length === 0 ? (
                  <div className="text-xs text-[var(--eiq-muted)] bg-[var(--eiq-canvas)] border border-[var(--eiq-border)] rounded-xl p-3.5 leading-relaxed">
                    Save or track an opportunity with an upcoming deadline to
                    configure offset alerts.
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                    {scheduledReminders
                      .filter(
                        (r) =>
                          r.status !== 'superseded_by_deadline_change' &&
                          r.status !== 'dismissed' &&
                          r.status !== 'cancelled_stage_terminal'
                      )
                      .slice(0, 8)
                      .map((sr) => (
                        <div
                          key={sr.id}
                          className="rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] p-3.5 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-[var(--eiq-primary)]">
                              {sr.offsetKey === '0d'
                                ? 'Deadline day'
                                : `${sr.offsetKey} before`}
                            </span>
                            <span className="font-mono tabular-nums text-[var(--eiq-muted)]">
                              {sr.scheduledDateKey} · {sr.scheduledTimeHhMm} IST
                            </span>
                          </div>
                          <div className="text-sm font-semibold text-[var(--eiq-ink)] truncate">
                            {sr.opportunityTitle}
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--eiq-border)] text-xs">
                            <button
                              type="button"
                              onClick={() =>
                                onToggleScheduledReminderEnabled?.(
                                  sr.id,
                                  !sr.enabled
                                )
                              }
                              className="font-semibold text-[var(--eiq-primary)] hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--eiq-primary)] rounded"
                            >
                              {sr.enabled ? 'Disable' : 'Enable'}
                            </button>
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() =>
                                  onSnoozeScheduledReminder?.(sr.id)
                                }
                                className="font-semibold text-[#B45309] dark:text-[#FFC857] hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--eiq-primary)] rounded"
                              >
                                Snooze +24h
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onDismissScheduledReminder?.(sr.id)
                                }
                                className="font-semibold text-[#BE123C] dark:text-[#FF7395] hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--eiq-primary)] rounded"
                              >
                                Dismiss
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                  </div>
                )}

                {/* Clear separation between overdue student tasks vs expired deadlines */}
                <div className="pt-3 border-t border-[var(--eiq-border)] flex items-center justify-between gap-2 text-xs text-[var(--eiq-muted)]">
                  <span>
                    Overdue personal tasks:{' '}
                    <strong className="text-[#BE123C] dark:text-[#FF7395] font-mono tabular-nums">
                      {deadlineAttentionSummary.overdueStudentTasks.length}
                    </strong>
                  </span>
                  <span>
                    Expired deadlines:{' '}
                    <strong className="text-[var(--eiq-ink)] font-mono tabular-nums">
                      {
                        deadlineAttentionSummary.groupedDeadlines
                          .expiredOpportunityDeadlines.length
                      }
                    </strong>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-WORKSPACE 4: CALENDAR & UPCOMING TIMELINE (SECTION 6)
         ===================================================================== */}
      {activeSubTab === 'calendar' && (
        <div className="space-y-6" data-testid="calendar-workspace">
          {/* Calendar Toolbar: Month Navigation, Today Button, View Mode Switcher */}
          <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-3.5 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
              <div className="flex items-center gap-1 bg-[#0B1020] p-1 rounded-xl border border-[#293650]">
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={() => {
                    const prev = navigateCalendarMonth(
                      calendarYear,
                      calendarMonth,
                      'prev'
                    );
                    setCalendarYear(prev.year);
                    setCalendarMonth(prev.month);
                  }}
                  className="min-w-[44px] min-h-[44px] sm:min-w-[34px] sm:min-h-[34px] inline-flex items-center justify-center rounded-lg text-[#A7B4CC] hover:text-[#F8FAFC] hover:bg-[#18233B] cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCalendarYear(Number(referenceTodayKey.slice(0, 4)));
                    setCalendarMonth(Number(referenceTodayKey.slice(5, 7)));
                    setSelectedCalendarDateKey(referenceTodayKey);
                  }}
                  className="min-h-[44px] sm:min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold text-[#22D3EE] hover:bg-[#18233B] cursor-pointer"
                >
                  Today
                </button>
                <button
                  type="button"
                  aria-label="Next month"
                  onClick={() => {
                    const next = navigateCalendarMonth(
                      calendarYear,
                      calendarMonth,
                      'next'
                    );
                    setCalendarYear(next.year);
                    setCalendarMonth(next.month);
                  }}
                  className="min-w-[44px] min-h-[44px] sm:min-w-[34px] sm:min-h-[34px] inline-flex items-center justify-center rounded-lg text-[#A7B4CC] hover:text-[#F8FAFC] hover:bg-[#18233B] cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <h2 className="font-display font-bold text-lg sm:text-xl text-[#F8FAFC]">
                {MONTH_NAMES_FULL[calendarMonth - 1]} {calendarYear}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Calendar display mode"
                className="grid grid-cols-2 sm:flex items-center gap-1 w-full sm:w-auto bg-[#0B1020] p-1 rounded-xl border border-[#293650]"
              >
                <button
                  type="button"
                  onClick={() => {
                    hasUserToggledCalendarViewRef.current = true;
                    setCalendarViewMode('upcoming');
                  }}
                  className={`min-h-[44px] sm:min-h-0 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    calendarViewMode === 'upcoming'
                      ? 'bg-[#8B5CF6] text-white'
                      : 'text-[#A7B4CC] hover:text-[#F8FAFC]'
                  }`}
                >
                  Agenda ({upcomingTimelineEvents.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    hasUserToggledCalendarViewRef.current = true;
                    setCalendarViewMode('month');
                  }}
                  className={`min-h-[44px] sm:min-h-0 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    calendarViewMode === 'month'
                      ? 'bg-[#8B5CF6] text-white'
                      : 'text-[#A7B4CC] hover:text-[#F8FAFC]'
                  }`}
                >
                  Month View
                </button>
              </div>
            </div>
          </div>

          {/* Legend for the 6 Distinct Event Types (Labels + Icons, Not Color Alone) */}
          <div className="rounded-xl border border-[#293650] bg-[#121A2F] px-4 py-3 flex flex-wrap items-center gap-2 sm:gap-3 text-xs">
            <span className="font-semibold text-[#F8FAFC]">Event Types:</span>
            {(
              [
                {
                  type: 'application_deadline',
                  label: 'Application Deadline (Confirmed)',
                },
                { type: 'personal_reminder', label: 'Personal Reminder' },
                { type: 'opportunity_opening', label: 'Opening Date' },
                {
                  type: 'program_cycle',
                  label: 'Recurring Program Cycle (Estimated)',
                },
                { type: 'application_followup', label: 'Application Follow-Up' },
                {
                  type: 'interview_or_assessment',
                  label: 'Interview / Assessment',
                },
              ] as Array<{ type: CalendarEventType; label: string }>
            ).map((item) => {
              const vis = getEventTypeVisuals(item.type);
              return (
                <span
                  key={item.type}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border text-[11px] font-medium ${vis.badgeClass}`}
                >
                  <span className={`w-2 h-2 rounded-full ${vis.dotClass}`} />
                  <span>{item.label}</span>
                </span>
              );
            })}
          </div>

          {calendarViewMode === 'month' ? (
            /* MONTH VIEW + SELECTED DAY INSPECTOR */
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
              {/* Calendar Grid (8 cols on desktop) */}
              <div className="lg:col-span-8 rounded-2xl border border-[#293650] bg-[#121A2F] p-2.5 sm:p-5 space-y-2.5 sm:space-y-3">
                <div className="grid grid-cols-7 gap-1 text-center pb-2 border-b border-[#293650]">
                  {WEEKDAY_HEADERS.map((day) => (
                    <div
                      key={day}
                      className="text-[11px] font-semibold uppercase tracking-wider text-[#A7B4CC]"
                    >
                      <span className="sm:hidden" aria-label={day}>{day.slice(0, 1)}</span>
                      <span className="hidden sm:inline">{day}</span>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                  {monthGridCells.map((cell) => {
                    const isSelected = cell.dateKey === selectedCalendarDateKey;
                    const visibleEvents = cell.events.slice(0, 2);
                    const overflowCount = Math.max(
                      0,
                      cell.events.length - visibleEvents.length
                    );

                    return (
                      <button
                        key={cell.dateKey}
                        type="button"
                        onClick={() => setSelectedCalendarDateKey(cell.dateKey)}
                        aria-label={`${formatHumanCalendarDate(cell.dateKey)}, ${
                          cell.events.length
                        } event(s)`}
                        className={`min-h-[54px] sm:min-h-[96px] rounded-lg sm:rounded-xl border p-1 sm:p-2 flex flex-col justify-between text-left transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-[#18233B] border-[#8B5CF6] ring-1 ring-[#8B5CF6]'
                            : cell.isCurrentMonth
                            ? 'bg-[#0B1020] border-[#293650] hover:border-[#3B4C6E]'
                            : 'bg-[#0B1020]/40 border-[#293650]/40 text-[#64748B]'
                        }`}
                      >
                        <div className="flex items-center justify-between w-full gap-0.5">
                          <span
                            className={`text-[11px] sm:text-xs font-mono font-bold px-1 sm:px-1.5 py-0.5 rounded ${
                              cell.isToday
                                ? 'bg-[#22D3EE] text-[#0B1020]'
                                : cell.isCurrentMonth
                                ? 'text-[#F8FAFC]'
                                : 'text-[#64748B]'
                            }`}
                          >
                            {cell.dayOfMonth}
                          </span>
                          {cell.events.length > 0 && (
                            <span className="sm:hidden text-[9px] font-mono font-bold text-[#22D3EE]">
                              {cell.events.length}
                            </span>
                          )}
                        </div>

                        {/* Compact Event Pills on Desktop / Dots on Mobile */}
                        <div className="space-y-1 w-full mt-1">
                          <div className="hidden sm:flex flex-col gap-1">
                            {visibleEvents.map((ev) => {
                              const vis = getEventTypeVisuals(ev.eventType);
                              return (
                                <div
                                  key={ev.id}
                                  className={`px-1.5 py-0.5 rounded border text-[10px] font-medium truncate ${vis.badgeClass}`}
                                >
                                  <span className="font-bold">
                                    {vis.shortTag}:
                                  </span>{' '}
                                  {ev.title}
                                </div>
                              );
                            })}
                            {overflowCount > 0 && (
                              <div className="text-[10px] font-mono font-semibold text-[#22D3EE] pl-1">
                                +{overflowCount} more
                              </div>
                            )}
                          </div>

                          {/* Mobile dot indicators */}
                          {cell.events.length > 0 && (
                            <div className="flex sm:hidden items-center gap-1 pt-1">
                              {cell.events.slice(0, 4).map((ev) => {
                                const vis = getEventTypeVisuals(ev.eventType);
                                return (
                                  <span
                                    key={ev.id}
                                    className={`w-1.5 h-1.5 rounded-full ${vis.dotClass}`}
                                  />
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Selected Date Event Inspector (4 cols on desktop) */}
              <div className="lg:col-span-4 rounded-2xl border border-[#293650] bg-[#121A2F] p-5 space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-[#293650]">
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#22D3EE]">
                      Selected Date
                    </span>
                    <h3 className="font-display font-bold text-base text-[#F8FAFC]">
                      {formatHumanCalendarDate(selectedCalendarDateKey)}
                    </h3>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      openCreateReminderModal({
                        defaultDate: selectedCalendarDateKey,
                        defaultType: 'Personal reminder',
                      })
                    }
                    iconLeft={<Plus className="w-3.5 h-3.5" />}
                  >
                    Add Reminder
                  </Button>
                </div>

                {selectedDateEvents.length === 0 ? (
                  <div className="py-6 text-center space-y-2 text-xs text-[#A7B4CC]">
                    <p>No deadlines or reminders on this date.</p>
                    <p className="text-[11px] text-[#64748B]">
                      Click &ldquo;Add Reminder&rdquo; above to schedule a
                      personal task on{' '}
                      {formatHumanCalendarDate(selectedCalendarDateKey)}.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {selectedDateEvents.map((ev) => {
                      const vis = getEventTypeVisuals(ev.eventType);
                      return (
                        <div
                          key={ev.id}
                          className="rounded-xl border border-[#293650] bg-[#0B1020] p-3.5 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${vis.badgeClass}`}
                            >
                              {ev.typeBadgeLabel}
                            </span>
                            {ev.timeLabel && (
                              <span className="text-xs font-mono text-[#22D3EE]">
                                {ev.timeLabel}
                              </span>
                            )}
                          </div>

                          <div className="font-display font-bold text-sm text-[#F8FAFC]">
                            {ev.title}
                          </div>

                          <p className="text-xs text-[#A7B4CC]">
                            {ev.organization}
                          </p>

                          {ev.description && (
                            <p className="text-[11px] text-[#64748B]">
                              {ev.description}
                            </p>
                          )}

                          <div className="pt-2 border-t border-[#293650] flex flex-wrap items-center justify-between gap-2">
                            {ev.opportunityId && (
                              <button
                                type="button"
                                onClick={() =>
                                  onInspectOpportunity(ev.opportunityId!)
                                }
                                className="text-xs font-semibold text-[#22D3EE] hover:underline inline-flex items-center gap-1 cursor-pointer"
                              >
                                <span>Inspect Opportunity</span>
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {ev.reminderId && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() =>
                                  onToggleReminderComplete(
                                    ev.reminderId!,
                                    ev.temporalStatus !== 'completed_reminder'
                                  )
                                }
                              >
                                {ev.temporalStatus === 'completed_reminder'
                                  ? 'Reopen'
                                  : 'Complete Reminder'}
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* UPCOMING CHRONOLOGICAL TIMELINE VIEW (SECTION 6.E) */
            <div className="space-y-4">
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: 'All Upcoming' },
                      { id: 'application_deadline', label: 'Deadlines' },
                      { id: 'personal_reminder', label: 'Reminders' },
                      { id: 'opportunity_opening', label: 'Opening Dates' },
                      { id: 'program_cycle', label: 'Estimated Cycles' },
                      { id: 'application_followup', label: 'Follow-Ups' },
                      {
                        id: 'interview_or_assessment',
                        label: 'Interviews / Rounds',
                      },
                    ] as const
                  ).map((f) => {
                    const active = upcomingEventTypeFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setUpcomingEventTypeFilter(f.id)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#8B5CF6] text-white'
                            : 'bg-[#0B1020] text-[#A7B4CC] border border-[#293650] hover:text-[#F8FAFC]'
                        }`}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-[#A7B4CC] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showCompletedOrPastInTimeline}
                    onChange={(e) =>
                      setShowCompletedOrPastInTimeline(e.target.checked)
                    }
                    className="rounded border-[#293650]"
                  />
                  <span>Include completed reminders &amp; past deadlines</span>
                </label>
              </div>

              {isCatalogueLoading && opportunities.length === 0 && upcomingTimelineEvents.length === 0 ? (
                <ExperienceState
                  kind="loading"
                  variant="section"
                  headingLevel="h3"
                  skeleton="list"
                  skeletonCount={3}
                  title="Loading official deadline events"
                  description="Syncing published deadlines and recurring program cycles into your timeline."
                />
              ) : (isOffline || catalogueError) &&
                opportunities.length === 0 &&
                upcomingTimelineEvents.length === 0 ? (
                <ExperienceState
                  kind={isOffline ? 'offline' : 'unavailable'}
                  variant="section"
                  headingLevel="h3"
                  title={
                    isOffline
                      ? 'Offline connection'
                      : 'Catalogue deadlines temporarily unavailable'
                  }
                  description={sanitizeUserFacingError(
                    catalogueError,
                    'Only local personal reminders can be shown until catalogue storage reconnects.'
                  )}
                  onRetry={onRetryCatalogue}
                  retryLabel="Retry catalogue"
                />
              ) : upcomingTimelineEvents.length === 0 ? (
                <EmptyStateCard
                  icon={<CalendarIcon className="w-6 h-6" />}
                  title="No upcoming calendar events match this filter"
                  description="Events appear automatically when you save opportunities, schedule follow-ups, or create personal reminders."
                  actionLabel="Create a personal reminder"
                  onAction={() => openCreateReminderModal()}
                />
              ) : (
                <div className="space-y-3">
                  {upcomingTimelineEvents.map((ev) => {
                    const vis = getEventTypeVisuals(ev.eventType);
                    return (
                      <div
                        key={ev.id}
                        className="rounded-2xl border border-[#293650] bg-[#121A2F] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`px-2.5 py-0.5 rounded-md border text-xs font-semibold ${vis.badgeClass}`}
                            >
                              {ev.typeBadgeLabel}
                            </span>

                            {/* Explicit Temporal Status Badge */}
                            <span className="text-xs font-mono font-semibold text-[#F8FAFC] bg-[#0B1020] border border-[#293650] px-2.5 py-0.5 rounded-md">
                              {formatHumanCalendarDate(ev.dateKey)}
                              {ev.timeLabel ? ` · ${ev.timeLabel}` : ''}
                            </span>

                            {ev.temporalStatus === 'due_today' && (
                              <span className="px-2 py-0.5 rounded bg-[#FBBF24]/15 text-[#FBBF24] text-[11px] font-bold">
                                Due Today
                              </span>
                            )}
                            {ev.temporalStatus === 'overdue_reminder' && (
                              <span className="px-2 py-0.5 rounded bg-[#F87171]/15 text-[#F87171] text-[11px] font-bold">
                                Overdue Reminder
                              </span>
                            )}
                            {ev.temporalStatus === 'estimated_cycle' && (
                              <span className="px-2 py-0.5 rounded bg-[#FBBF24]/15 text-[#FBBF24] text-[11px] font-medium">
                                Historical Estimate (Unconfirmed)
                              </span>
                            )}
                          </div>

                          <h3 className="font-display font-bold text-base text-[#F8FAFC]">
                            {ev.title}
                          </h3>
                          <p className="text-xs text-[#A7B4CC]">
                            {ev.organization}
                            {ev.applicationStage
                              ? ` · Tracker Stage: ${ev.applicationStage}`
                              : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {ev.opportunityId && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() =>
                                onInspectOpportunity(ev.opportunityId!)
                              }
                            >
                              View Opportunity
                            </Button>
                          )}
                          {ev.reminderId && (
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() =>
                                onToggleReminderComplete(
                                  ev.reminderId!,
                                  ev.temporalStatus !== 'completed_reminder'
                                )
                              }
                            >
                              {ev.temporalStatus === 'completed_reminder'
                                ? 'Reopen'
                                : 'Mark Complete'}
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Annual Flagship Program Cycles Section */}
          <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display font-bold text-lg text-[#F8FAFC] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#22D3EE]" />
                  <span>Annual Flagship Program Cycles</span>
                </h2>
                <p className="text-xs text-[#A7B4CC]">
                  Recurring national and global programs. Typical windows are
                  historical cycle estimates, not confirmed current deadlines.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {RECURRING_PROGRAMS.map((prog) => {
                const isFollowing = profile.followedPrograms.includes(prog.id);
                return (
                  <div
                    key={prog.id}
                    className="rounded-xl border border-[#293650] bg-[#0B1020] p-4 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-[#C4B5FD]">
                          {prog.category}
                        </span>
                        <span className="font-mono text-[11px] text-[#FBBF24] bg-[#FBBF24]/10 px-2 py-0.5 rounded border border-[#FBBF24]/30">
                          Typical Window: {prog.typicalWindow}
                        </span>
                      </div>
                      <h3 className="font-display font-bold text-sm text-[#F8FAFC]">
                        {prog.name}
                      </h3>
                      <p className="text-xs text-[#A7B4CC]">
                        {prog.organization}
                      </p>
                    </div>

                    <div className="pt-3 border-t border-[#293650] flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[#22D3EE] font-medium">
                        {prog.nextExpectedStatus}
                      </span>
                      <Button
                        variant={isFollowing ? 'primary' : 'secondary'}
                        size="sm"
                        onClick={() => onToggleFollowProgram(prog.id)}
                      >
                        {isFollowing ? 'Following Cycle' : 'Follow Cycle'}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL: CREATE / EDIT PERSONAL REMINDER
         ===================================================================== */}
      <AccessibleModal
        isOpen={isReminderModalOpen}
        onClose={() => setIsReminderModalOpen(false)}
        title={
          editingReminderId
            ? 'Edit Personal Reminder'
            : 'Create Personal Reminder'
        }
        subtitle="Schedule a personal reminder for an application deadline, assessment, interview, or follow-up."
        maxWidthClass="max-w-lg"
      >
        <form
          onSubmit={handleReminderFormSubmit}
          className="space-y-4"
          noValidate
        >
          <FormField
            label="Reminder Title"
            required
            error={reminderErrors.title}
          >
            {(props) => (
              <TextInput
                {...props}
                value={reminderForm.title}
                onChange={(e) => {
                  setReminderForm((prev) => ({
                    ...prev,
                    title: e.target.value,
                  }));
                  if (reminderErrors.title) setReminderErrors({});
                }}
                placeholder="e.g., Submit ISRO NRSC NOC & Application Form"
              />
            )}
          </FormField>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField
              label="Reminder Type"
              required
              error={reminderErrors.reminderType}
            >
              {(props) => (
                <SelectInput
                  {...props}
                  value={reminderForm.reminderType}
                  onChange={(e) =>
                    setReminderForm((prev) => ({
                      ...prev,
                      reminderType: e.target.value as ReminderType,
                    }))
                  }
                >
                  {REMINDER_TYPES.map((rt) => (
                    <option key={rt} value={rt}>
                      {rt}
                    </option>
                  ))}
                </SelectInput>
              )}
            </FormField>

            <FormField label="Associated Opportunity (Optional)">
              {(props) => (
                <SelectInput
                  {...props}
                  value={reminderForm.opportunityId}
                  onChange={(e) =>
                    setReminderForm((prev) => ({
                      ...prev,
                      opportunityId: e.target.value,
                    }))
                  }
                >
                  <option value="">Personal Reminder (No opportunity)</option>
                  {opportunities
                    .filter((o) => o.status === 'published' && !o.isDemoData)
                    .map((opp) => (
                      <option key={opp.id} value={opp.id}>
                        {opp.title} ({opp.organization})
                      </option>
                    ))}
                </SelectInput>
              )}
            </FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField
              label="Reminder Date"
              required
              error={reminderErrors.reminderDate}
            >
              {(props) => (
                <TextInput
                  {...props}
                  type="date"
                  value={reminderForm.reminderDate}
                  onChange={(e) => {
                    setReminderForm((prev) => ({
                      ...prev,
                      reminderDate: e.target.value,
                    }));
                    if (reminderErrors.reminderDate) setReminderErrors({});
                  }}
                />
              )}
            </FormField>

            <FormField
              label="Reminder Time (Optional, Local)"
              error={reminderErrors.reminderTime}
              hint="Leave blank for an all-day reminder."
            >
              {(props) => (
                <TextInput
                  {...props}
                  type="time"
                  value={reminderForm.reminderTime}
                  onChange={(e) => {
                    setReminderForm((prev) => ({
                      ...prev,
                      reminderTime: e.target.value,
                    }));
                    if (reminderErrors.reminderTime) setReminderErrors({});
                  }}
                />
              )}
            </FormField>
          </div>

          <FormField label="Notes / Preparation Checklist (Optional)">
            {(props) => (
              <TextareaInput
                {...props}
                rows={2}
                value={reminderForm.description}
                onChange={(e) =>
                  setReminderForm((prev) => ({
                    ...prev,
                    description: e.target.value,
                  }))
                }
                placeholder="Add any specific preparation steps or links..."
              />
            )}
          </FormField>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              variant="ghost"
              size="md"
              onClick={() => setIsReminderModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="md">
              {editingReminderId ? 'Save Changes' : 'Create Reminder'}
            </Button>
          </div>
        </form>
      </AccessibleModal>

      {/* =====================================================================
          MODAL: CONFIRM DELETE REMINDER
         ===================================================================== */}
      <AccessibleModal
        isOpen={Boolean(confirmDeleteReminderId)}
        onClose={() => setConfirmDeleteReminderId(null)}
        title="Delete Personal Reminder?"
        subtitle="This reminder will be permanently removed from your reminders list and calendar."
        maxWidthClass="max-w-md"
      >
        <div className="flex items-center justify-end gap-2 pt-2">
          <Button
            variant="ghost"
            size="md"
            onClick={() => setConfirmDeleteReminderId(null)}
          >
            Cancel
          </Button>
          <Button
            variant="danger"
            size="md"
            onClick={() => {
              if (confirmDeleteReminderId) {
                onDeleteReminder(confirmDeleteReminderId);
                setConfirmDeleteReminderId(null);
              }
            }}
          >
            Delete Reminder
          </Button>
        </div>
      </AccessibleModal>

      {/* =====================================================================
          MODAL: CONFIRM DELETE APPLICATION RECORD
         ===================================================================== */}
      <AccessibleModal
        isOpen={Boolean(confirmDeleteAppOppId)}
        onClose={() => setConfirmDeleteAppOppId(null)}
        title="Delete Tracked Application?"
        subtitle="This will remove the application record, private notes, and stage history from your Application Tracker."
        maxWidthClass="max-w-md"
      >
        <div className="flex items-center justify-end gap-2 pt-2">
          <Button
            variant="ghost"
            size="md"
            onClick={() => setConfirmDeleteAppOppId(null)}
          >
            Cancel
          </Button>
          <Button
            variant="danger"
            size="md"
            onClick={() => {
              if (confirmDeleteAppOppId) {
                onDeleteApplicationRecord(confirmDeleteAppOppId);
                setConfirmDeleteAppOppId(null);
              }
            }}
          >
            Delete Application Record
          </Button>
        </div>
      </AccessibleModal>
    </div>
  );
}
