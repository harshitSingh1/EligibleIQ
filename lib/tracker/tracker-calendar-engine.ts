import {trackerDay} from './application-dates';
/**
 * MaukaLoop — Saved Opportunities, Application Tracker, Reminders & Calendar Engine (Prompt 14)
 *
 * Provides pure, deterministic, timezone-safe domain logic for:
 * 1. Canonical TrackedApplication management, Saved vs. Applied semantics, and ApplicationStageHistory.
 * 2. Grouping of the 9 canonical ApplicationStages into 4 scannable buckets without renaming or merging stages.
 * 3. Saved Opportunities filtering, searching, sorting, Curated Collection matching, and summary metrics.
 * 4. Personal Reminders & Follow-Ups CRUD, validation, urgency classification (Upcoming, Due today, Overdue, Completed),
 *    and duplicate prevention.
 * 5. Timezone-safe Calendar Month Grid and Chronological Upcoming Timeline across 6 distinct event types:
 *    - Application Deadline (confirmed only)
 *    - Personal Reminder
 *    - Opportunity Opening Date
 *    - Recurring Program Cycle (estimated / historical cycles — never shown as confirmed deadlines)
 *    - Application Follow-Up
 *    - Interview / Assessment Date
 * 6. Cloud + Local Persistence reconciliation so stale snapshots never overwrite newer local edits
 *    and private notes/history/reminders are never exposed on public student profiles.
 */

import {
  OpportunityRecord,
  StudentProfile,
  TrackedApplication,
  ApplicationStage,
  APPLICATION_STAGES,
  CURATED_COLLECTIONS,
  RECURRING_PROGRAMS,
  RecurringProgram,
  evaluateEligibility,
  getDeadlineMetrics,
} from '@/lib/opportunities-data';
import { normalizeNotAppliedReason, type NotAppliedReason } from '@/lib/tracker/application-feedback';
import {
  isOpportunityRollingDeadline,
  isOpportunityUnknownDeadline,
} from '@/lib/discovery/filters';

// ============================================================================
// 1. CANONICAL TYPES & STAGE GROUPINGS
// ============================================================================

export type TrackerWorkspaceSubTab =
  | 'saved'
  | 'applications'
  | 'reminders'
  | 'calendar';

export type TrackerDisplayMode = 'list' | 'board' | 'calendar';

export type ApplicationStageGroupKey =
  | 'considering'
  | 'preparing'
  | 'in_progress'
  | 'outcomes';

export interface ApplicationStageGroupMeta {
  key: ApplicationStageGroupKey;
  label: string;
  description: string;
  stages: ApplicationStage[];
}

/**
 * Groups the 9 canonical ApplicationStages visually for scannability while preserving
 * every underlying canonical stage name.
 */
export const APPLICATION_STAGE_GROUPS: ApplicationStageGroupMeta[] = [
  {
    key: 'considering',
    label: 'Considering',
    description: 'Saved and bookmarked opportunities you are evaluating.',
    stages: ['Saved', 'Interested'],
  },
  {
    key: 'preparing',
    label: 'Preparing',
    description: 'Opportunities where you are preparing documents or referrals.',
    stages: ['Preparing'],
  },
  {
    key: 'in_progress',
    label: 'In Progress',
    description: 'Submitted applications and active assessment or interview rounds.',
    stages: ['Applied', 'Assessment', 'Interview'],
  },
  {
    key: 'outcomes',
    label: 'Outcomes',
    description: 'Final application decisions or withdrawn applications.',
    stages: ['Selected', 'Rejected', 'Withdrawn'],
  },
];

export type ApplicationHistoryEventType =
  | 'saved'
  | 'stage_updated'
  | 'submitted'
  | 'reminder_added'
  | 'followup_completed'
  | 'notes_updated';

export interface ApplicationStageHistoryEntry {
  id: string;
  type: ApplicationHistoryEventType;
  label: string;
  fromStage?: ApplicationStage;
  toStage?: ApplicationStage;
  timestamp: string; // ISO string or YYYY-MM-DD
}

export type ReminderType =
  | 'Application deadline'
  | 'Submit application'
  | 'Complete application'
  | 'Prepare for assessment'
  | 'Prepare for interview'
  | 'Follow up with recruiter'
  | 'Review application status'
  | 'Personal reminder'
  | 'Custom reminder';

export const REMINDER_TYPES: ReminderType[] = [
  'Application deadline',
  'Submit application',
  'Complete application',
  'Prepare for assessment',
  'Prepare for interview',
  'Follow up with recruiter',
  'Review application status',
  'Personal reminder',
  'Custom reminder',
];

export type ReminderUrgencyState =
  | 'upcoming'
  | 'due_today'
  | 'overdue'
  | 'completed';

export interface PersonalReminder {
  id: string;
  userId: string;
  opportunityId?: string;
  applicationId?: string;
  opportunityTitle?: string;
  organization?: string;
  title: string;
  description: string;
  reminderDate: string; // YYYY-MM-DD
  reminderTime?: string; // HH:mm (optional, local time)
  reminderType: ReminderType;
  completed: boolean;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type CalendarEventType =
  | 'application_deadline'
  | 'personal_reminder'
  | 'opportunity_opening'
  | 'program_cycle'
  | 'application_followup'
  | 'interview_or_assessment';

export interface CalendarEventItem {
  id: string;
  eventType: CalendarEventType;
  typeBadgeLabel:
    | 'Application Deadline'
    | 'Personal Reminder'
    | 'Opening Date'
    | 'Recurring Program Cycle'
    | 'Application Follow-Up'
    | 'Interview / Assessment';
  title: string;
  organization: string;
  dateKey: string; // YYYY-MM-DD (timezone-safe local calendar date)
  timeLabel?: string; // Formatted local time if time-specific, undefined if date-only
  isDateOnly: boolean;
  isEstimatedCycle: boolean;
  daysDifference: number | null; // Relative to reference today (0 = today, <0 = past/overdue, >0 = upcoming)
  temporalStatus:
    | 'upcoming'
    | 'due_today'
    | 'overdue_reminder'
    | 'completed_reminder'
    | 'past_deadline'
    | 'estimated_cycle';
  opportunityId?: string;
  applicationId?: string;
  reminderId?: string;
  programId?: string;
  applicationStage?: ApplicationStage;
  description?: string;
}

// ============================================================================
// 2. TIMEZONE-SAFE DATE & TIME UTILITIES (SECTION 6.D)
// ============================================================================

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_24H_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export interface ParsedCalendarDate {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  dateKey: string; // YYYY-MM-DD
}

/**
 * Parses a `YYYY-MM-DD` date string without UTC offset shifting.
 * Rejects invalid calendar dates (e.g., 2026-02-30 or malformed strings).
 */
export function parseLocalCalendarDate(
  dateStr: string | undefined | null
): ParsedCalendarDate | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim();
  const match = DATE_ONLY_REGEX.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  // Verify day overflow (e.g., Feb 30) using local Date constructor
  const check = new Date(year, month - 1, day);
  if (
    check.getFullYear() !== year ||
    check.getMonth() !== month - 1 ||
    check.getDate() !== day
  ) {
    return null;
  }

  return {
    year,
    month,
    day,
    dateKey: formatCalendarDateKey(year, month, day),
  };
}

export function formatCalendarDateKey(
  year: number,
  month: number,
  day: number
): string {
  const yyyy = String(year).padStart(4, '0');
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Validates an optional 24-hour time string (`HH:mm`), including `00:00` (midnight).
 */
export function isValidReminderTime(timeStr: string | undefined | null): boolean {
  if (!timeStr || timeStr.trim() === '') return true; // Optional
  return TIME_24H_REGEX.test(timeStr.trim());
}

/**
 * Formats a `HH:mm` string into a readable 12-hour local time label.
 * Handles midnight (`00:00` -> `12:00 AM`) and noon (`12:00` -> `12:00 PM`) accurately.
 */
export function formatReminderTimeLocal(
  timeStr: string | undefined | null
): string | undefined {
  if (!timeStr || !timeStr.trim()) return undefined;
  const match = TIME_24H_REGEX.exec(timeStr.trim());
  if (!match) return undefined;

  const hours24 = Number(match[1]);
  const minutes = match[2];
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${minutes} ${period}`;
}

/**
 * Formats a `YYYY-MM-DD` date key into a readable human date (e.g., `Nov 12, 2026`)
 * without timezone drift.
 */
export function formatHumanCalendarDate(dateKey: string): string {
  const parsed = parseLocalCalendarDate(trackerDay(dateKey));
  if (!parsed) return 'Date not listed';
  const monthNames = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${monthNames[parsed.month - 1]} ${parsed.day}, ${parsed.year}`;
}

/**
 * Computes exact calendar day difference (`targetDate - referenceDate`) using integer UTC noon
 * of the parsed `YYYY-MM-DD` components so daylight saving time (DST) transitions and local
 * UTC offsets never shift a date by 1 day.
 */
export function computeCalendarDaysDifference(
  targetDateKey: string,
  referenceDateKey = '2026-11-01'
): number | null {
  const target = parseLocalCalendarDate(targetDateKey);
  const ref = parseLocalCalendarDate(referenceDateKey);
  if (!target || !ref) return null;

  const targetUtcNoon = Date.UTC(target.year, target.month - 1, target.day, 12, 0, 0);
  const refUtcNoon = Date.UTC(ref.year, ref.month - 1, ref.day, 12, 0, 0);
  return Math.round((targetUtcNoon - refUtcNoon) / (1000 * 60 * 60 * 24));
}

// ============================================================================
// 3. CANONICAL APPLICATION RECORD & HISTORY MANAGEMENT (SECTIONS 3 & 4)
// ============================================================================

export interface UpsertApplicationOptions {
  existingApplications: TrackedApplication[];
  opportunity: OpportunityRecord;
  userId: string;
  stage?: ApplicationStage;
  notes?: string;
  reminderDate?: string;
  nextFollowUpDate?: string;
  interviewOrAssessmentDate?: string;
  referenceId?: string;
  isSavedBookmark?: boolean;
  notAppliedReason?: NotAppliedReason | null;
  nowIso?: string;
}

/**
 * Creates or updates a canonical TrackedApplication without creating duplicates.
 * - Saving an opportunity defaults to `'Saved'` and never automatically marks it as `'Applied'`.
 * - Changing an application stage preserves existing `reminderDate`, `notes`, `nextFollowUpDate`,
 *   `interviewOrAssessmentDate`, and `history`.
 * - Records genuine chronological `ApplicationStageHistoryEntry` items without fabricating history
 *   for legacy records.
 */
export function upsertCanonicalApplication(
  options: UpsertApplicationOptions
): {
  updatedApplication: TrackedApplication;
  applications: TrackedApplication[];
} {
  const {
    existingApplications,
    opportunity,
    userId,
    stage,
    notes,
    reminderDate,
    nextFollowUpDate,
    interviewOrAssessmentDate,
    referenceId,
    isSavedBookmark,
    notAppliedReason,
    nowIso = new Date().toISOString(),
  } = options;

  const dateKey = nowIso.slice(0, 10);
  const existing = existingApplications.find(
    (a) => a.opportunityId === opportunity.id
  );

  const nextStage: ApplicationStage = stage ?? existing?.stage ?? 'Saved';
  const prevHistory: ApplicationStageHistoryEntry[] = Array.isArray(
    existing?.history
  )
    ? [...existing.history]
    : [];

  if (!existing) {
    prevHistory.push({
      id: `hist-${opportunity.id}-saved-${Date.now()}`,
      type: nextStage === 'Applied' ? 'submitted' : 'saved',
      label:
        nextStage === 'Applied'
          ? 'Application marked as Applied'
          : `Opportunity saved (${nextStage})`,
      toStage: nextStage,
      timestamp: dateKey,
    });
  } else {
    if (stage && stage !== existing.stage) {
      prevHistory.push({
        id: `hist-${opportunity.id}-stage-${Date.now()}`,
        type: stage === 'Applied' ? 'submitted' : 'stage_updated',
        label:
          stage === 'Applied'
            ? `Application submitted (moved from ${existing.stage} to Applied)`
            : `Stage updated from ${existing.stage} to ${stage}`,
        fromStage: existing.stage,
        toStage: stage,
        timestamp: dateKey,
      });
    }
    if (
      notes !== undefined &&
      notes.trim() !== (existing.notes || '').trim() &&
      notes.trim().length > 0
    ) {
      prevHistory.push({
        id: `hist-${opportunity.id}-notes-${Date.now()}`,
        type: 'notes_updated',
        label: 'Personal application notes updated',
        timestamp: dateKey,
      });
    }
  }

  const nextAppliedAt =
    nextStage === 'Applied'
      ? existing?.appliedAt || dateKey
      : existing?.appliedAt;

  const updatedApplication: TrackedApplication = {
    id: existing?.id || `app-${opportunity.id}`,
    userId: userId || existing?.userId || 'guest',
    opportunityId: opportunity.id,
    opportunityTitle: opportunity.title,
    organization: opportunity.organization,
    category: opportunity.category,
    deadline: opportunity.deadline,
    officialUrl: opportunity.officialUrl,
    stage: nextStage,
    notes: notes !== undefined ? notes : existing?.notes ?? '',
    reminderDate:
      reminderDate !== undefined
        ? reminderDate
        : existing?.reminderDate ?? opportunity.deadline,
    updatedAt: dateKey,
    savedAt: existing?.savedAt || dateKey,
    appliedAt: nextAppliedAt,
    ...(notAppliedReason !== undefined || existing?.notAppliedReason !== undefined ? { notAppliedReason: normalizeNotAppliedReason(notAppliedReason === undefined ? existing?.notAppliedReason : notAppliedReason, nextStage, nextAppliedAt) } : {}),
    nextFollowUpDate:
      nextFollowUpDate !== undefined
        ? nextFollowUpDate
        : existing?.nextFollowUpDate,
    interviewOrAssessmentDate:
      interviewOrAssessmentDate !== undefined
        ? interviewOrAssessmentDate
        : existing?.interviewOrAssessmentDate,
    referenceId:
      referenceId !== undefined ? referenceId : existing?.referenceId,
    isSavedBookmark:
      isSavedBookmark !== undefined
        ? isSavedBookmark
        : existing?.isSavedBookmark ?? true,
    history: prevHistory,
    lastClientModifiedMs: Date.now(),
  };

  // Deduplicate by opportunityId
  const seen = new Set<string>([opportunity.id]);
  const remaining = existingApplications.filter((a) => {
    if (seen.has(a.opportunityId)) return false;
    seen.add(a.opportunityId);
    return true;
  });

  return {
    updatedApplication,
    applications: [updatedApplication, ...remaining],
  };
}

/**
 * Unbookmarks a saved opportunity from the Saved list without deleting an active/submitted
 * application history record (`Applied`, `Assessment`, `Interview`, `Selected`, `Rejected`, `Withdrawn`).
 * If the record was only in `'Saved'` or `'Interested'` with no submitted stage, removes it cleanly.
 */
export function unsaveOpportunityPreservingHistory(
  existingApplications: TrackedApplication[],
  opportunityId: string
): {
  action: 'removed' | 'unbookmarked_kept_history' | 'noop';
  applications: TrackedApplication[];
  updatedRecord?: TrackedApplication;
} {
  const target = existingApplications.find(
    (a) => a.opportunityId === opportunityId
  );
  if (!target) {
    return { action: 'noop', applications: existingApplications };
  }

  const submittedOrActiveStages: ApplicationStage[] = [
    'Preparing',
    'Applied',
    'Assessment',
    'Interview',
    'Selected',
    'Rejected',
    'Withdrawn',
  ];

  const hasSubmittedProgress =
    submittedOrActiveStages.includes(target.stage) ||
    Boolean(target.appliedAt) ||
    Boolean(target.notAppliedReason) ||
    Boolean(target.notes && target.notes.trim().length > 0);

  if (hasSubmittedProgress) {
    const updatedRecord: TrackedApplication = {
      ...target,
      isSavedBookmark: false,
      lastClientModifiedMs: Date.now(),
    };
    return {
      action: 'unbookmarked_kept_history',
      updatedRecord,
      applications: existingApplications.map((a) =>
        a.opportunityId === opportunityId ? updatedRecord : a
      ),
    };
  }

  return {
    action: 'removed',
    applications: existingApplications.filter(
      (a) => a.opportunityId !== opportunityId
    ),
  };
}

/**
 * Reconciles cloud Firestore application snapshots with local application state:
 * - Preserves local extended fields (`savedAt`, `appliedAt`, `nextFollowUpDate`,
 *   `interviewOrAssessmentDate`, `referenceId`, `history`, `isSavedBookmark`).
 * - Never overwrites a newer local edit with a stale cloud snapshot.
 * - Isolates records by `authenticatedUid`.
 */
export function mergeCloudAndLocalApplications(
  cloudApps: TrackedApplication[],
  localApps: TrackedApplication[],
  authenticatedUid: string
): TrackedApplication[] {
  const safeLocal = localApps.filter(
    (a) => !a.userId || a.userId === 'guest' || a.userId === authenticatedUid
  );

  const localByOppId = new Map<string, TrackedApplication>();
  for (const loc of safeLocal) {
    localByOppId.set(loc.opportunityId, loc);
  }

  const mergedMap = new Map<string, TrackedApplication>();

  for (const cloud of cloudApps) {
    if (!cloud || !cloud.opportunityId) continue;
    const localMatch = localByOppId.get(cloud.opportunityId);
    if (!localMatch) {
      mergedMap.set(cloud.opportunityId, {
        ...cloud,
        userId: authenticatedUid,
        isSavedBookmark: cloud.isSavedBookmark ?? true,
      });
      continue;
    }

    // Protect newer local edits from stale cloud snapshots
    const cloudUpdatedStr =
      typeof cloud.updatedAt === 'string' ? cloud.updatedAt : '';
    const localUpdatedStr =
      typeof localMatch.updatedAt === 'string' ? localMatch.updatedAt : '';
    const preferLocalCore =
      Boolean(localMatch.lastClientModifiedMs) &&
      localUpdatedStr >= cloudUpdatedStr;

    const mergedRecord: TrackedApplication = {
      ...localMatch,
      ...cloud,
      userId: authenticatedUid,
      stage: preferLocalCore ? localMatch.stage : cloud.stage,
      ...(localMatch.notAppliedReason !== undefined || cloud.notAppliedReason !== undefined ? { notAppliedReason: normalizeNotAppliedReason(
        preferLocalCore && localMatch.notAppliedReason !== undefined ? localMatch.notAppliedReason : cloud.notAppliedReason,
        preferLocalCore ? localMatch.stage : cloud.stage,
        cloud.appliedAt || localMatch.appliedAt
      ) } : {}),
      notes: preferLocalCore ? localMatch.notes : cloud.notes,
      reminderDate: preferLocalCore
        ? localMatch.reminderDate
        : cloud.reminderDate,
      updatedAt:
        preferLocalCore && localUpdatedStr
          ? localUpdatedStr
          : cloudUpdatedStr || localUpdatedStr,
      savedAt: localMatch.savedAt || cloud.savedAt,
      appliedAt:
        localMatch.appliedAt ||
        (cloud.stage === 'Applied' ? cloudUpdatedStr : undefined),
      nextFollowUpDate: localMatch.nextFollowUpDate,
      interviewOrAssessmentDate: localMatch.interviewOrAssessmentDate,
      referenceId: localMatch.referenceId,
      isSavedBookmark: localMatch.isSavedBookmark ?? true,
      history: localMatch.history,
      lastClientModifiedMs: localMatch.lastClientModifiedMs,
    };

    mergedMap.set(cloud.opportunityId, mergedRecord);
  }

  // Also retain any newly created local records not yet echoed by the snapshot
  for (const loc of safeLocal) {
    if (!mergedMap.has(loc.opportunityId)) {
      mergedMap.set(loc.opportunityId, {
        ...loc,
        userId: authenticatedUid,
      });
    }
  }

  return Array.from(mergedMap.values());
}

/**
 * Strips all private tracker data (applications, private notes, reminders, hidden IDs)
 * when building a public-safe Student Profile view.
 */
export function buildPublicSafeStudentProfileView(profile: StudentProfile): {
  displayName: string;
  degree: string;
  branch: string;
  institution: string;
  graduationYear: number;
  academicStage: string;
  skills: string[];
  interests: string[];
  portfolioUrl?: string;
  githubUrl?: string;
  linkedInUrl?: string;
} {
  return {
    displayName: profile.displayName,
    degree: profile.degree,
    branch: profile.branch,
    institution: profile.institution,
    graduationYear: profile.graduationYear,
    academicStage: profile.academicStage,
    skills: [...(profile.skills || [])],
    interests: [...(profile.interests || [])],
    portfolioUrl: profile.portfolioUrl,
    githubUrl: profile.githubUrl,
    linkedInUrl: profile.linkedInUrl,
  };
}

// ============================================================================
// 4. SAVED OPPORTUNITIES SELECTORS & ORGANIZER (SECTION 3)
// ============================================================================

export type SavedSortOption =
  | 'deadline_asc'
  | 'recently_saved'
  | 'title_asc';

export type SavedDeadlineFilter =
  | 'all'
  | 'upcoming_only'
  | 'within_7d'
  | 'within_30d';

export interface SavedOpportunitiesFilterState {
  query: string;
  category: string; // 'All' or OpportunityCategory
  stageFilter: 'All' | ApplicationStageGroupKey | ApplicationStage;
  deadlineFilter: SavedDeadlineFilter;
  collectionId: string; // 'all' or CuratedCollection.id
  sortBy: SavedSortOption;
}

export const DEFAULT_SAVED_FILTERS: SavedOpportunitiesFilterState = {
  query: '',
  category: 'All',
  stageFilter: 'All',
  deadlineFilter: 'all',
  collectionId: 'all',
  sortBy: 'deadline_asc',
};

export interface EnrichedSavedOpportunityItem {
  application: TrackedApplication;
  opportunity: OpportunityRecord | null;
  title: string;
  organization: string;
  category: string;
  summary: string;
  location: string;
  workMode: string;
  deadline: string;
  deadlineMetrics: ReturnType<typeof getDeadlineMetrics>;
  verifiedCompensation: string | null;
  eligibility: ReturnType<typeof evaluateEligibility> | null;
  matchingCollectionIds: string[];
}

export interface SavedOpportunitiesOverviewMetrics {
  totalSavedCount: number;
  upcomingDeadlinesCount: number;
  preparingCount: number;
  submittedCount: number;
}

export function computeSavedOpportunitiesOverview(
  applications: TrackedApplication[],
  referenceDate?: Date | string
): SavedOpportunitiesOverviewMetrics {
  const savedList = applications.filter((a) => a.isSavedBookmark !== false);

  let upcomingDeadlinesCount = 0;
  let preparingCount = 0;
  let submittedCount = 0;

  const submittedStages: ApplicationStage[] = [
    'Applied',
    'Assessment',
    'Interview',
    'Selected',
  ];

  for (const app of savedList) {
    const metrics = getDeadlineMetrics(app.deadline, referenceDate);
    if (!metrics.isExpired && metrics.daysRemaining !== null && metrics.daysRemaining >= 0) {
      upcomingDeadlinesCount += 1;
    }
    if (app.stage === 'Preparing') {
      preparingCount += 1;
    }
    if (submittedStages.includes(app.stage)) {
      submittedCount += 1;
    }
  }

  return {
    totalSavedCount: savedList.length,
    upcomingDeadlinesCount,
    preparingCount,
    submittedCount,
  };
}

export function selectAndFilterSavedOpportunities(params: {
  applications: TrackedApplication[];
  opportunities: OpportunityRecord[];
  profile: StudentProfile;
  filters: SavedOpportunitiesFilterState;
  referenceDate?: Date | string;
}): EnrichedSavedOpportunityItem[] {
  const { applications, opportunities, profile, filters, referenceDate } = params;
  const oppMap = new Map<string, OpportunityRecord>();
  for (const o of opportunities) {
    oppMap.set(o.id, o);
  }

  const bookmarked = applications.filter((a) => a.isSavedBookmark !== false);

  const enriched: EnrichedSavedOpportunityItem[] = bookmarked.map((app) => {
    const opp = oppMap.get(app.opportunityId) || null;
    const deadline = opp?.deadline || app.deadline || '';
    const deadlineMetrics = getDeadlineMetrics(deadline, referenceDate);

    const rawComp = (opp?.compensation || '').trim();
    const verifiedCompensation =
      rawComp &&
      !rawComp.toLowerCase().includes('unknown') &&
      !rawComp.toLowerCase().includes('not specified')
        ? rawComp
        : null;

    const matchingCollectionIds = opp
      ? CURATED_COLLECTIONS.filter((col) => col.filterPredicate(opp)).map(
          (col) => col.id
        )
      : [];

    return {
      application: app,
      opportunity: opp,
      title: opp?.title || app.opportunityTitle || 'Untitled Opportunity',
      organization: opp?.organization || app.organization || 'Organization',
      category: opp?.category || app.category || 'Internships',
      summary:
        opp?.summary ||
        'Saved opportunity record. Inspect details or open the official portal for full criteria.',
      location: opp?.location || 'India',
      workMode: opp?.workMode || 'Remote',
      deadline,
      deadlineMetrics,
      verifiedCompensation,
      eligibility: opp ? evaluateEligibility(opp, profile) : null,
      matchingCollectionIds,
    };
  });

  // Apply filters
  const q = filters.query.trim().toLowerCase();
  const filtered = enriched.filter((item) => {
    if (q) {
      const hay =
        `${item.title} ${item.organization} ${item.category} ${item.application.notes || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }

    if (filters.category !== 'All' && item.category !== filters.category) {
      return false;
    }

    if (filters.collectionId !== 'all') {
      if (!item.matchingCollectionIds.includes(filters.collectionId)) {
        return false;
      }
    }

    if (filters.stageFilter !== 'All') {
      const groupMatch = APPLICATION_STAGE_GROUPS.find(
        (g) => g.key === filters.stageFilter
      );
      if (groupMatch) {
        if (!groupMatch.stages.includes(item.application.stage)) return false;
      } else if (item.application.stage !== filters.stageFilter) {
        return false;
      }
    }

    if (filters.deadlineFilter !== 'all') {
      const days = item.deadlineMetrics.daysRemaining;
      const isExpired = item.deadlineMetrics.isExpired;
      if (filters.deadlineFilter === 'upcoming_only') {
        if (isExpired || days === null || days < 0) return false;
      } else if (filters.deadlineFilter === 'within_7d') {
        if (isExpired || days === null || days < 0 || days > 7) return false;
      } else if (filters.deadlineFilter === 'within_30d') {
        if (isExpired || days === null || days < 0 || days > 30) return false;
      }
    }

    return true;
  });

  // Sort
  filtered.sort((a, b) => {
    if (filters.sortBy === 'title_asc') {
      return a.title.localeCompare(b.title);
    }
    if (filters.sortBy === 'recently_saved') {
      const aDate = a.application.savedAt || a.application.updatedAt || '';
      const bDate = b.application.savedAt || b.application.updatedAt || '';
      if (bDate !== aDate) return bDate.localeCompare(aDate);
      return a.title.localeCompare(b.title);
    }

    // Default: 'deadline_asc' (valid non-expired upcoming deadlines first)
    const aValid =
      !a.deadlineMetrics.isExpired &&
      a.deadlineMetrics.daysRemaining !== null &&
      a.deadlineMetrics.daysRemaining >= 0;
    const bValid =
      !b.deadlineMetrics.isExpired &&
      b.deadlineMetrics.daysRemaining !== null &&
      b.deadlineMetrics.daysRemaining >= 0;

    if (aValid !== bValid) return aValid ? -1 : 1;
    if (aValid && bValid) {
      const diff =
        (a.deadlineMetrics.daysRemaining ?? 999) -
        (b.deadlineMetrics.daysRemaining ?? 999);
      if (diff !== 0) return diff;
    }
    return a.title.localeCompare(b.title);
  });

  return filtered;
}

// ============================================================================
// 5. PERSONAL REMINDERS & FOLLOW-UPS ENGINE (SECTION 5)
// ============================================================================

export interface CreateOrUpdateReminderInput {
  id?: string;
  userId: string;
  opportunityId?: string;
  applicationId?: string;
  opportunityTitle?: string;
  organization?: string;
  title: string;
  description?: string;
  reminderDate: string; // YYYY-MM-DD
  reminderTime?: string; // HH:mm
  reminderType: ReminderType;
}

export function validateReminderInput(input: CreateOrUpdateReminderInput): {
  valid: boolean;
  errors: Record<string, string>;
} {
  const errors: Record<string, string> = {};

  if (!input.title || input.title.trim().length < 2) {
    errors.title = 'Please enter a reminder title (at least 2 characters).';
  } else if (input.title.trim().length > 140) {
    errors.title = 'Reminder title must be 140 characters or fewer.';
  }

  const parsedDate = parseLocalCalendarDate(input.reminderDate);
  if (!parsedDate) {
    errors.reminderDate = 'Please enter a valid date in YYYY-MM-DD format.';
  }

  if (input.reminderTime && !isValidReminderTime(input.reminderTime)) {
    errors.reminderTime = 'Please enter a valid time in 24-hour HH:mm format.';
  }

  if (!REMINDER_TYPES.includes(input.reminderType)) {
    errors.reminderType = 'Please select a valid reminder type.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Evaluates a reminder's urgency state (`upcoming` | `due_today` | `overdue` | `completed`)
 * relative to a reference date (`YYYY-MM-DD`).
 * Never confuses an overdue personal reminder with an expired opportunity deadline.
 */
export function getReminderUrgencyState(
  reminder: PersonalReminder,
  referenceDateKey = '2026-11-01'
): ReminderUrgencyState {
  if (reminder.completed) return 'completed';
  const diff = computeCalendarDaysDifference(
    reminder.reminderDate,
    referenceDateKey
  );
  if (diff === null) return 'upcoming';
  if (diff < 0) return 'overdue';
  if (diff === 0) return 'due_today';
  return 'upcoming';
}

/**
 * Upserts a PersonalReminder with validation and duplicate prevention.
 * If an identical active reminder (same title, date, time, and opportunityId) already exists
 * when creating a new reminder, updates the existing one instead of creating a duplicate.
 */
export function upsertPersonalReminder(
  existingReminders: PersonalReminder[],
  input: CreateOrUpdateReminderInput,
  nowIso = new Date().toISOString()
): {
  valid: boolean;
  errors: Record<string, string>;
  reminder?: PersonalReminder;
  reminders: PersonalReminder[];
  wasDuplicateMerged?: boolean;
} {
  const validation = validateReminderInput(input);
  if (!validation.valid) {
    return {
      valid: false,
      errors: validation.errors,
      reminders: existingReminders,
    };
  }

  const cleanTitle = input.title.trim();
  const cleanDesc = (input.description || '').trim();
  const cleanDate = input.reminderDate.trim();
  const cleanTime = input.reminderTime?.trim() || undefined;

  if (input.id) {
    const target = existingReminders.find((r) => r.id === input.id);
    if (target) {
      const updated: PersonalReminder = {
        ...target,
        title: cleanTitle,
        description: cleanDesc,
        reminderDate: cleanDate,
        reminderTime: cleanTime,
        reminderType: input.reminderType,
        opportunityId: input.opportunityId ?? target.opportunityId,
        applicationId: input.applicationId ?? target.applicationId,
        opportunityTitle: input.opportunityTitle ?? target.opportunityTitle,
        organization: input.organization ?? target.organization,
        updatedAt: nowIso,
      };
      return {
        valid: true,
        errors: {},
        reminder: updated,
        reminders: existingReminders.map((r) =>
          r.id === input.id ? updated : r
        ),
      };
    }
  }

  // Check for accidental duplicate click (same opportunityId + title + date + time + not completed)
  const duplicate = existingReminders.find(
    (r) =>
      !r.completed &&
      (r.opportunityId || '') === (input.opportunityId || '') &&
      r.title.toLowerCase() === cleanTitle.toLowerCase() &&
      r.reminderDate === cleanDate &&
      (r.reminderTime || '') === (cleanTime || '')
  );

  if (duplicate) {
    const merged: PersonalReminder = {
      ...duplicate,
      description: cleanDesc || duplicate.description,
      reminderType: input.reminderType,
      updatedAt: nowIso,
    };
    return {
      valid: true,
      errors: {},
      reminder: merged,
      reminders: existingReminders.map((r) =>
        r.id === duplicate.id ? merged : r
      ),
      wasDuplicateMerged: true,
    };
  }

  const created: PersonalReminder = {
    id: `rem-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    userId: input.userId || 'guest',
    opportunityId: input.opportunityId,
    applicationId: input.applicationId,
    opportunityTitle: input.opportunityTitle,
    organization: input.organization,
    title: cleanTitle,
    description: cleanDesc,
    reminderDate: cleanDate,
    reminderTime: cleanTime,
    reminderType: input.reminderType,
    completed: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return {
    valid: true,
    errors: {},
    reminder: created,
    reminders: [created, ...existingReminders],
  };
}

export function togglePersonalReminderCompletion(
  existingReminders: PersonalReminder[],
  reminderId: string,
  completed: boolean,
  nowIso = new Date().toISOString()
): PersonalReminder[] {
  return existingReminders.map((r) =>
    r.id === reminderId
      ? {
          ...r,
          completed,
          completedAt: completed ? nowIso : undefined,
          updatedAt: nowIso,
        }
      : r
  );
}

export function deletePersonalReminder(
  existingReminders: PersonalReminder[],
  reminderId: string
): PersonalReminder[] {
  return existingReminders.filter((r) => r.id !== reminderId);
}

// ============================================================================
// 6. CALENDAR EVENTS & MONTH GRID ENGINE (SECTION 6)
// ============================================================================

export interface CalendarGridDayCell {
  dateKey: string; // YYYY-MM-DD
  year: number;
  month: number; // 1-12
  dayOfMonth: number; // 1-31
  isCurrentMonth: boolean;
  isToday: boolean;
  events: CalendarEventItem[];
}

/**
 * Generates unified, non-duplicated CalendarEventItems across all supported sources:
 * 1. Confirmed Application Deadlines (`application_deadline`)
 * 2. Personal Reminders (`personal_reminder`)
 * 3. Opportunity Opening Dates (`opportunity_opening`)
 * 4. Recurring Program Cycles & Historically Estimated Deadlines (`program_cycle`)
 * 5. Application Follow-Up Dates (`application_followup`)
 * 6. Interview or Assessment Dates (`interview_or_assessment`)
 */
export function buildAllCalendarEvents(params: {
  opportunities: OpportunityRecord[];
  applications: TrackedApplication[];
  reminders: PersonalReminder[];
  profile: StudentProfile;
  recurringPrograms?: RecurringProgram[];
  referenceDateKey?: string;
}): CalendarEventItem[] {
  const {
    opportunities,
    applications,
    reminders,
    profile,
    recurringPrograms = RECURRING_PROGRAMS,
    referenceDateKey = '2026-11-01',
  } = params;

  const events: CalendarEventItem[] = [];
  const oppById = new Map<string, OpportunityRecord>();
  for (const opp of opportunities) {
    if (opp && opp.id) {
      oppById.set(opp.id, opp);
    }
  }

  const seenDeadlineOppIds = new Set<string>();

  // 1. Tracked / Saved Applications -> Deadlines, Follow-ups, Interview/Assessment Dates
  for (const app of applications) {
    const linkedOpp = oppById.get(app.opportunityId);
    const rawDeadline = linkedOpp?.deadline || app.deadline;
    const parsedDeadline = parseLocalCalendarDate(rawDeadline);

    const isHistoricalEstimate =
      linkedOpp?.deadlineType === 'Historically estimated' ||
      String(linkedOpp?.deadlineType || '')
        .toLowerCase()
        .includes('estimated');

    if (
      parsedDeadline &&
      (!linkedOpp ||
        isHistoricalEstimate ||
        (!isOpportunityRollingDeadline(linkedOpp) &&
          !isOpportunityUnknownDeadline(linkedOpp)))
    ) {
      seenDeadlineOppIds.add(app.opportunityId);
      const diff = computeCalendarDaysDifference(
        parsedDeadline.dateKey,
        referenceDateKey
      );

      if (isHistoricalEstimate) {
        // Never represent an estimated recurring date as a confirmed deadline!
        events.push({
          id: `cal-est-cycle-${app.opportunityId}`,
          eventType: 'program_cycle',
          typeBadgeLabel: 'Recurring Program Cycle',
          title: `${app.opportunityTitle} (Estimated Cycle)`,
          organization: app.organization,
          dateKey: parsedDeadline.dateKey,
          isDateOnly: true,
          isEstimatedCycle: true,
          daysDifference: diff,
          temporalStatus: 'estimated_cycle',
          opportunityId: app.opportunityId,
          applicationId: app.id,
          applicationStage: app.stage,
          description:
            'Historically estimated program cycle window; official deadline not yet confirmed.',
        });
      } else {
        events.push({
          id: `cal-deadline-${app.opportunityId}`,
          eventType: 'application_deadline',
          typeBadgeLabel: 'Application Deadline',
          title: app.opportunityTitle,
          organization: app.organization,
          dateKey: parsedDeadline.dateKey,
          isDateOnly: true,
          isEstimatedCycle: false,
          daysDifference: diff,
          temporalStatus:
            diff !== null && diff < 0
              ? 'past_deadline'
              : diff === 0
              ? 'due_today'
              : 'upcoming',
          opportunityId: app.opportunityId,
          applicationId: app.id,
          applicationStage: app.stage,
          description: `Tracked application (${app.stage}): official application deadline.`,
        });
      }
    }

    // Application Follow-Up Date
    const parsedFollowUp = parseLocalCalendarDate(app.nextFollowUpDate);
    if (parsedFollowUp) {
      const diff = computeCalendarDaysDifference(
        parsedFollowUp.dateKey,
        referenceDateKey
      );
      events.push({
        id: `cal-followup-${app.id}`,
        eventType: 'application_followup',
        typeBadgeLabel: 'Application Follow-Up',
        title: `Follow up: ${app.opportunityTitle}`,
        organization: app.organization,
        dateKey: parsedFollowUp.dateKey,
        isDateOnly: true,
        isEstimatedCycle: false,
        daysDifference: diff,
        temporalStatus:
          diff !== null && diff < 0
            ? 'overdue_reminder'
            : diff === 0
            ? 'due_today'
            : 'upcoming',
        opportunityId: app.opportunityId,
        applicationId: app.id,
        applicationStage: app.stage,
        description: app.notes || 'Scheduled application follow-up.',
      });
    }

    // Interview or Assessment Date
    const parsedInterview = parseLocalCalendarDate(
      app.interviewOrAssessmentDate
    );
    if (parsedInterview) {
      const diff = computeCalendarDaysDifference(
        parsedInterview.dateKey,
        referenceDateKey
      );
      events.push({
        id: `cal-interview-${app.id}`,
        eventType: 'interview_or_assessment',
        typeBadgeLabel: 'Interview / Assessment',
        title: `${
          app.stage === 'Assessment' ? 'Assessment' : 'Interview'
        }: ${app.opportunityTitle}`,
        organization: app.organization,
        dateKey: parsedInterview.dateKey,
        isDateOnly: true,
        isEstimatedCycle: false,
        daysDifference: diff,
        temporalStatus:
          diff !== null && diff < 0
            ? 'past_deadline'
            : diff === 0
            ? 'due_today'
            : 'upcoming',
        opportunityId: app.opportunityId,
        applicationId: app.id,
        applicationStage: app.stage,
        description: `Recorded ${app.stage.toLowerCase()} date for ${app.organization}.`,
      });
    }
  }

  // 2. Published Opportunities (Opening Dates + Active Confirmed Deadlines + Estimated Cycles)
  for (const opp of opportunities) {
    if (!opp || opp.status !== 'published' || opp.isDemoData) continue;

    // Opening date
    const parsedOpening = parseLocalCalendarDate(opp.openingDate);
    if (parsedOpening) {
      const diff = computeCalendarDaysDifference(
        parsedOpening.dateKey,
        referenceDateKey
      );
      events.push({
        id: `cal-opening-${opp.id}`,
        eventType: 'opportunity_opening',
        typeBadgeLabel: 'Opening Date',
        title: `Applications open: ${opp.title}`,
        organization: opp.organization,
        dateKey: parsedOpening.dateKey,
        isDateOnly: true,
        isEstimatedCycle: false,
        daysDifference: diff,
        temporalStatus:
          diff !== null && diff < 0
            ? 'past_deadline'
            : diff === 0
            ? 'due_today'
            : 'upcoming',
        opportunityId: opp.id,
        description: `Official application opening date for ${opp.title}.`,
      });
    }

    // If not already added via tracked applications, add published opportunity deadline/cycle
    if (!seenDeadlineOppIds.has(opp.id)) {
      const parsedDl = parseLocalCalendarDate(opp.deadline);
      const isEst =
        opp.deadlineType === 'Historically estimated' ||
        String(opp.deadlineType || '')
          .toLowerCase()
          .includes('estimated');

      if (
        parsedDl &&
        !isOpportunityRollingDeadline(opp) &&
        (isEst || !isOpportunityUnknownDeadline(opp))
      ) {
        const diff = computeCalendarDaysDifference(
          parsedDl.dateKey,
          referenceDateKey
        );

        if (isEst) {
          events.push({
            id: `cal-est-cycle-${opp.id}`,
            eventType: 'program_cycle',
            typeBadgeLabel: 'Recurring Program Cycle',
            title: `${opp.title} (Estimated Cycle)`,
            organization: opp.organization,
            dateKey: parsedDl.dateKey,
            isDateOnly: true,
            isEstimatedCycle: true,
            daysDifference: diff,
            temporalStatus: 'estimated_cycle',
            opportunityId: opp.id,
            description:
              'Historically estimated program cycle window; check official notice when announced.',
          });
        } else if (diff !== null && diff >= 0) {
          // Only include non-expired public deadlines in calendar (do not show expired public deadlines as upcoming)
          events.push({
            id: `cal-deadline-${opp.id}`,
            eventType: 'application_deadline',
            typeBadgeLabel: 'Application Deadline',
            title: opp.title,
            organization: opp.organization,
            dateKey: parsedDl.dateKey,
            isDateOnly: true,
            isEstimatedCycle: false,
            daysDifference: diff,
            temporalStatus: diff === 0 ? 'due_today' : 'upcoming',
            opportunityId: opp.id,
            description: `Confirmed official deadline (${opp.category}).`,
          });
        }
      }
    }
  }

  // 3. Personal Reminders (Strictly validated date & time)
  for (const rem of reminders) {
    const parsedRemDate = parseLocalCalendarDate(rem.reminderDate);
    if (!parsedRemDate) continue;

    const diff = computeCalendarDaysDifference(
      parsedRemDate.dateKey,
      referenceDateKey
    );
    const urgency = getReminderUrgencyState(rem, referenceDateKey);
    const formattedTime = formatReminderTimeLocal(rem.reminderTime);

    events.push({
      id: `cal-reminder-${rem.id}`,
      eventType: 'personal_reminder',
      typeBadgeLabel: 'Personal Reminder',
      title: rem.title,
      organization:
        rem.organization || rem.opportunityTitle || rem.reminderType,
      dateKey: parsedRemDate.dateKey,
      timeLabel: formattedTime,
      isDateOnly: !formattedTime,
      isEstimatedCycle: false,
      daysDifference: diff,
      temporalStatus:
        urgency === 'completed'
          ? 'completed_reminder'
          : urgency === 'overdue'
          ? 'overdue_reminder'
          : urgency === 'due_today'
          ? 'due_today'
          : 'upcoming',
      opportunityId: rem.opportunityId,
      applicationId: rem.applicationId,
      reminderId: rem.id,
      description: rem.description || rem.reminderType,
    });
  }

  // Sort chronologically by dateKey ascending, then timeLabel if present, then id
  events.sort((a, b) => {
    if (a.dateKey !== b.dateKey) return a.dateKey.localeCompare(b.dateKey);
    const aTime = a.timeLabel || '99:99';
    const bTime = b.timeLabel || '99:99';
    if (aTime !== bTime) return aTime.localeCompare(bTime);
    return a.id.localeCompare(b.id);
  });

  // Ensure recurringPrograms parameter is referenced for cycle metadata lookups if needed
  void recurringPrograms;

  if (profile?.notificationCategories) {
    return filterEventsByNotificationCategories(
      events,
      profile.notificationCategories
    );
  }

  return events;
}

/**
 * Filters calendar/notification events according to the student's configured
 * `notificationCategories` preferences (Prompt 15 / Prompt 16 Phase 13.4).
 */
export function filterEventsByNotificationCategories(
  events: CalendarEventItem[],
  categories?: StudentProfile['notificationCategories']
): CalendarEventItem[] {
  if (!categories) return events;
  return events.filter((ev) => {
    if (
      ev.eventType === 'application_deadline' &&
      categories.applicationDeadlines === false
    ) {
      return false;
    }
    if (
      ev.eventType === 'application_followup' &&
      categories.applicationFollowUps === false
    ) {
      return false;
    }
    if (ev.eventType === 'interview_or_assessment') {
      const isAssessment =
        ev.applicationStage === 'Assessment' ||
        ev.title.toLowerCase().includes('assessment');
      if (isAssessment && categories.assessmentPrep === false) return false;
      if (!isAssessment && categories.interviewPrep === false) return false;
    }
    if (ev.eventType === 'personal_reminder') {
      const desc = (ev.description || '').toLowerCase();
      if (desc.includes('assessment prep') && categories.assessmentPrep === false) {
        return false;
      }
      if (desc.includes('interview prep') && categories.interviewPrep === false) {
        return false;
      }
      if (categories.personalReminders === false) {
        return false;
      }
    }
    if (
      (ev.eventType === 'opportunity_opening' ||
        ev.eventType === 'program_cycle') &&
      categories.opportunityUpdates === false
    ) {
      return false;
    }
    return true;
  });
}

/**
 * Selects the upcoming chronological timeline (Section 6.E):
 * - Excludes completed reminders (`completed_reminder`) so they never clutter upcoming events.
 * - Excludes past application deadlines (`past_deadline`).
 * - Includes `due_today`, `upcoming`, `overdue_reminder` (clearly badged as Overdue Reminder),
 *   and `estimated_cycle` (clearly badged as Recurring Program Cycle).
 */
export function selectCalendarUpcomingEvents(
  allEvents: CalendarEventItem[],
  options?: {
    includeOverdueReminders?: boolean;
    includeEstimatedCycles?: boolean;
  }
): CalendarEventItem[] {
  const {
    includeOverdueReminders = true,
    includeEstimatedCycles = true,
  } = options || {};

  return allEvents.filter((ev) => {
    if (ev.temporalStatus === 'completed_reminder') return false;
    if (ev.temporalStatus === 'past_deadline') return false;
    if (!includeOverdueReminders && ev.temporalStatus === 'overdue_reminder') {
      return false;
    }
    if (!includeEstimatedCycles && ev.temporalStatus === 'estimated_cycle') {
      return false;
    }
    return true;
  });
}

/**
 * Builds a 42-cell (6-week, Sunday-to-Saturday) calendar month grid for `year` and `month` (1-12).
 * Completely immune to UTC timezone offsets.
 */
export function buildCalendarMonthGrid(params: {
  year: number;
  month: number; // 1-12
  events: CalendarEventItem[];
  todayDateKey?: string;
}): CalendarGridDayCell[] {
  const { year, month, events, todayDateKey = '2026-11-01' } = params;

  const eventsByDate = new Map<string, CalendarEventItem[]>();
  for (const ev of events) {
    // Do not clutter month grid with completed reminders unless user inspects them
    const list = eventsByDate.get(ev.dateKey) || [];
    list.push(ev);
    eventsByDate.set(ev.dateKey, list);
  }

  const firstDayOfMonth = new Date(year, month - 1, 1);
  const startWeekday = firstDayOfMonth.getDay(); // 0 (Sun) - 6 (Sat)
  const daysInMonth = new Date(year, month, 0).getDate();

  const prevMonthYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const daysInPrevMonth = new Date(prevMonthYear, prevMonth, 0).getDate();

  const cells: CalendarGridDayCell[] = [];

  // Leading days from previous month
  for (let i = startWeekday - 1; i >= 0; i--) {
    const d = daysInPrevMonth - i;
    const dateKey = formatCalendarDateKey(prevMonthYear, prevMonth, d);
    cells.push({
      dateKey,
      year: prevMonthYear,
      month: prevMonth,
      dayOfMonth: d,
      isCurrentMonth: false,
      isToday: dateKey === todayDateKey,
      events: eventsByDate.get(dateKey) || [],
    });
  }

  // Current month days
  for (let d = 1; d <= daysInMonth; d++) {
    const dateKey = formatCalendarDateKey(year, month, d);
    cells.push({
      dateKey,
      year,
      month,
      dayOfMonth: d,
      isCurrentMonth: true,
      isToday: dateKey === todayDateKey,
      events: eventsByDate.get(dateKey) || [],
    });
  }

  // Trailing days for next month to complete 6 rows (42 cells) or 5 rows (35 cells)
  const totalCells = cells.length > 35 ? 42 : 35;
  const nextMonthYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  let nextDay = 1;
  while (cells.length < totalCells) {
    const dateKey = formatCalendarDateKey(nextMonthYear, nextMonth, nextDay);
    cells.push({
      dateKey,
      year: nextMonthYear,
      month: nextMonth,
      dayOfMonth: nextDay,
      isCurrentMonth: false,
      isToday: dateKey === todayDateKey,
      events: eventsByDate.get(dateKey) || [],
    });
    nextDay++;
  }

  return cells;
}

export function navigateCalendarMonth(
  year: number,
  month: number,
  direction: 'prev' | 'next'
): { year: number; month: number } {
  if (direction === 'prev') {
    return month === 1
      ? { year: year - 1, month: 12 }
      : { year, month: month - 1 };
  }
  return month === 12
    ? { year: year + 1, month: 1 }
    : { year, month: month + 1 };
}

export { APPLICATION_STAGES };

export * from '@/lib/tracker/deadline-notification-engine';

