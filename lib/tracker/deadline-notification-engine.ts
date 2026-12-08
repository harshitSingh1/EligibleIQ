/**
 * MaukaLoop — Deadline Intelligence & Personalized Notification Engine (Prompt 25)
 *
 * Product Promise: "Never find out too late."
 *
 * Implements:
 * 1. Canonical Deadline Intelligence Layer (Section 2):
 *    - Application opening & closing dates, registration, submission, assessment, interview,
 *      and follow-up dates when explicitly provided.
 *    - Date-only deadlines vs. exact timestamps, explicit timezone preservation, and IST display.
 *    - Rolling applications, unspecified deadlines, extensions, and multiple application rounds.
 *    - Canonical 8 deadline states: `upcoming`, `approaching`, `closing_soon`, `today`,
 *      `expired`, `extended`, `unknown`, and `rolling`.
 *    - Calendar-day vs. exact-time calculations without timezone off-by-one errors.
 *    - Integrates Prompt 23 verification/freshness signals and never invents deadlines.
 *
 * 2. Personalized Reminder Schedules (Section 3):
 *    - Selectable reminder offsets: `14d` (14 days before), `7d` (7 days before),
 *      `3d` (3 days before), `1d` (1 day before), `0d` (Deadline day), and `custom`.
 *    - Deterministic reminder generation (`opportunityId`, `cycleYear`, `deadlineVersion`,
 *      `studentUid`, `offsetKey`) preventing duplicates.
 *    - Individual enable, disable, snooze, reschedule, and dismiss controls.
 *    - Automatic superseding/cancellation of obsolete reminders when a deadline changes,
 *      regenerating only non-expired future reminders.
 *
 * 3. Intelligent Notification Prioritization & Anti-Spam Consolidation (Section 4):
 *    - Explainable priorities: `critical`, `high`, `normal`, `informational`.
 *    - Uses Prompt 24 hard eligibility results (`evaluateHardOpportunityEligibility`) and
 *      never labels an uncertain opportunity as "eligible" or lets relevance override a
 *      mandatory eligibility mismatch.
 *    - Respects `hiddenOpportunityIds`, `Withdrawn`/`Rejected` tracker states, muted programs,
 *      quiet hours, and notification-category preferences.
 *
 * 4. Deadline Attention Summary & Personalized Digests (Sections 6 & 7):
 *    - "What needs attention?" summary clearly distinguishing overdue student tasks/reminders
 *      from expired opportunity deadlines.
 *    - Daily, Weekly, and Disabled/Paused digest generation integrated with the transactional
 *      notification outbox while honestly reporting provider readiness.
 *
 * 5. Backend Reliability, Guest-to-Account Reconciliation & Lifecycle Events (Sections 8 & 9):
 *    - Safe guest-to-account reminder & notification reconciliation.
 *    - Event handlers for deadline changes, opportunity expiry, application stage transitions,
 *      and account deletion.
 */

import {
  OpportunityRecord,
  StudentProfile,
  TrackedApplication,
  ApplicationStage,
} from '@/lib/opportunities-data';
import {
  evaluateHardOpportunityEligibility,
  evaluateOpportunityRelevanceAndExplanation,
  CanonicalEligibilityOutcome,
} from '@/lib/passport/eligibility-recommendation-engine';
import {
  parseLocalCalendarDate,
  computeCalendarDaysDifference,
  formatHumanCalendarDate,
  PersonalReminder,
} from '@/lib/tracker/tracker-calendar-engine';
import {
  DEFAULT_NOTIFICATION_CATEGORIES,
  NotificationCategoryPreferences,
  parseQuietHoursFromProfile,
  isTimeWithinQuietHours,
} from '@/lib/settings/settings-engine';
import {
  enqueueTransactionalNotification,
  NotificationOutboxRecord,
} from '@/lib/backend/notifications/notification-service';

// ============================================================================
// 1. CANONICAL DEADLINE INTELLIGENCE LAYER (SECTION 2)
// ============================================================================

export type CanonicalDeadlineState =
  | 'upcoming'
  | 'approaching'
  | 'closing_soon'
  | 'today'
  | 'expired'
  | 'extended'
  | 'unknown'
  | 'rolling';

export const CANONICAL_DEADLINE_STATES: CanonicalDeadlineState[] = [
  'upcoming',
  'approaching',
  'closing_soon',
  'today',
  'expired',
  'extended',
  'unknown',
  'rolling',
];

export type MilestoneDateKind =
  | 'opening'
  | 'registration'
  | 'submission'
  | 'assessment'
  | 'interview'
  | 'followup'
  | 'results';

export interface OpportunityMilestoneDate {
  kind: MilestoneDateKind;
  label: string;
  dateKey: string; // YYYY-MM-DD
  exactTimestampIso?: string;
  timezone: string;
  isDateOnly: boolean;
  daysDifference: number | null;
  status: 'upcoming' | 'today' | 'past';
  sourceNote?: string;
}

export interface OpportunityRoundWindow {
  roundNumber: number;
  roundLabel: string; // e.g., "Round 1 — Early Applications", "Round 2 — Final Cohort"
  opensAtDateKey?: string;
  closesAtDateKey: string;
  status: 'upcoming' | 'open' | 'today' | 'closed';
}

export interface CanonicalDeadlineIntelligence {
  opportunityId: string;
  state: CanonicalDeadlineState;
  stateBadgeLabel: string;
  isApplicationsOpen: boolean;
  isDateOnly: boolean;
  hasExactTimestamp: boolean;
  normalizedDateKey: string | null; // YYYY-MM-DD in target timezone
  exactTimestampIso: string | null;
  sourceTimezone: string;
  istDisplayLabel: string;
  countdownLabel: string;
  daysRemaining: number | null;
  hoursRemaining: number | null;
  openingDateKey: string | null;
  isNotYetOpen: boolean;
  previousDeadlineDateKey: string | null;
  isExtended: boolean;
  extensionDeltaDays: number | null;
  deadlineVersion: string;
  cycleYear: number;
  milestones: OpportunityMilestoneDate[];
  rounds: OpportunityRoundWindow[];
  verificationTimestampLabel: string;
  freshnessStatusLabel: string;
  hasUncertainty: boolean;
  uncertaintyExplanation: string | null;
}

const EXACT_ISO_TIMESTAMP_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/i;

/**
 * Converts an ISO timestamp or date string into its calendar `YYYY-MM-DD` and `HH:mm`
 * in Indian Standard Time (`Asia/Kolkata`, UTC+05:30) without browser-locale drift.
 */
export function toIstCalendarComponents(isoOrDateStr: string): {
  dateKey: string;
  timeHhMm: string;
  utcMs: number;
} | null {
  const trimmed = (isoOrDateStr || '').trim();
  const dateOnly = parseLocalCalendarDate(trimmed);
  if (dateOnly) {
    // Date-only deadline represents 23:59:59 IST on that calendar day
    const istEndOfDayUtcMs =
      Date.UTC(dateOnly.year, dateOnly.month - 1, dateOnly.day, 23, 59, 59) -
      (5 * 60 + 30) * 60 * 1000;
    return {
      dateKey: dateOnly.dateKey,
      timeHhMm: '23:59',
      utcMs: istEndOfDayUtcMs,
    };
  }

  const parsedMs = Date.parse(trimmed);
  if (!Number.isFinite(parsedMs)) return null;

  // Shift UTC ms by +05:30 (19,800,000 ms) and read UTC getters for exact IST components
  const istShifted = new Date(parsedMs + (5 * 60 + 30) * 60 * 1000);
  const yyyy = String(istShifted.getUTCFullYear()).padStart(4, '0');
  const mm = String(istShifted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(istShifted.getUTCDate()).padStart(2, '0');
  const hh = String(istShifted.getUTCHours()).padStart(2, '0');
  const min = String(istShifted.getUTCMinutes()).padStart(2, '0');

  return {
    dateKey: `${yyyy}-${mm}-${dd}`,
    timeHhMm: `${hh}:${min}`,
    utcMs: parsedMs,
  };
}

/**
 * Computes a deterministic version token for an opportunity's deadline state so
 * reminder schedules know when a deadline has changed or been extended.
 */
export function computeOpportunityDeadlineVersion(
  opp: Pick<
    OpportunityRecord,
    'id' | 'deadline' | 'deadlineType' | 'openingDate'
  > & {
    previousDeadline?: string;
    exactDeadlineTimestamp?: string;
  }
): string {
  const rawDl = (opp.exactDeadlineTimestamp || opp.deadline || '').trim();
  const rawType = (opp.deadlineType || '').trim();
  const rawOpen = (opp.openingDate || '').trim();
  const rawPrev = (opp.previousDeadline || '').trim();
  const payload = `${opp.id}::${rawDl}::${rawType}::${rawOpen}::${rawPrev}`;
  let hash = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `dlv_${(hash >>> 0).toString(16)}`;
}

export interface EvaluateDeadlineIntelligenceOptions {
  opportunity: OpportunityRecord & {
    previousDeadline?: string;
    exactDeadlineTimestamp?: string;
    sourceTimezone?: string;
    registrationDeadline?: string;
    assessmentDate?: string;
    interviewDate?: string;
    resultsDate?: string;
    applicationRounds?: OpportunityRoundWindow[];
    deadlineConfidence?: string;
    freshnessStatus?: string;
  };
  trackedApplication?: TrackedApplication | null;
  referenceDateKey?: string; // Default: '2026-11-01'
  referenceNowIso?: string;
}

/**
 * Evaluates canonical deadline intelligence for an opportunity:
 * - Never invents a deadline or assumes an unspecified deadline means applications are open.
 * - Handles date-only vs. exact timestamp semantics without timezone off-by-one errors.
 * - Surfaces extensions, multiple rounds, milestone dates, and Prompt 23 freshness/uncertainty.
 */
export function evaluateCanonicalDeadlineIntelligence(
  options: EvaluateDeadlineIntelligenceOptions
): CanonicalDeadlineIntelligence {
  const {
    opportunity,
    trackedApplication,
    referenceDateKey = '2026-11-01',
    referenceNowIso,
  } = options;

  const rawDeadline = (opportunity.deadline || '').trim();
  const rawExact = (opportunity.exactDeadlineTimestamp || '').trim();
  const rawType = (opportunity.deadlineType || '').trim().toLowerCase();
  const rawConfidence = (opportunity.deadlineConfidence || '').trim().toLowerCase();
  const sourceTimezone = opportunity.sourceTimezone || 'Asia/Kolkata';

  const cycleMatch = /\b(202[4-9]|203\d)\b/.exec(
    `${opportunity.title} ${rawDeadline}`
  );
  const cycleYear = cycleMatch ? Number(cycleMatch[1]) : 2027;

  const deadlineVersion = computeOpportunityDeadlineVersion(opportunity);
  const verificationTimestampLabel =
    opportunity.lastVerifiedAt ||
    opportunity.lastChecked ||
    'Verification timestamp pending';
  const freshnessStatusLabel =
    opportunity.freshnessStatus || 'Fresh';

  // Helper to build milestones list
  const buildMilestones = (
    closingDateKey: string | null,
    isDateOnlyClosing: boolean,
    exactIso: string | null
  ): OpportunityMilestoneDate[] => {
    const list: OpportunityMilestoneDate[] = [];
    const addMilestone = (
      kind: MilestoneDateKind,
      label: string,
      rawDate: string | undefined,
      note?: string
    ) => {
      if (!rawDate) return;
      const parsed = parseLocalCalendarDate(rawDate);
      if (!parsed) return;
      const diff = computeCalendarDaysDifference(
        parsed.dateKey,
        referenceDateKey
      );
      list.push({
        kind,
        label,
        dateKey: parsed.dateKey,
        timezone: sourceTimezone,
        isDateOnly: true,
        daysDifference: diff,
        status:
          diff !== null && diff < 0
            ? 'past'
            : diff === 0
              ? 'today'
              : 'upcoming',
        sourceNote: note,
      });
    };

    addMilestone(
      'opening',
      'Applications Open',
      opportunity.openingDate,
      'Official opening date'
    );
    addMilestone(
      'registration',
      'Registration Deadline',
      opportunity.registrationDeadline,
      'Explicit registration cutoff'
    );
    if (closingDateKey) {
      const diff = computeCalendarDaysDifference(
        closingDateKey,
        referenceDateKey
      );
      list.push({
        kind: 'submission',
        label: 'Application Submission Deadline',
        dateKey: closingDateKey,
        exactTimestampIso: exactIso || undefined,
        timezone: sourceTimezone,
        isDateOnly: isDateOnlyClosing,
        daysDifference: diff,
        status:
          diff !== null && diff < 0
            ? 'past'
            : diff === 0
              ? 'today'
              : 'upcoming',
        sourceNote: 'Official closing deadline',
      });
    }
    addMilestone(
      'assessment',
      'Assessment / Online Test',
      opportunity.assessmentDate ||
        (trackedApplication?.stage === 'Assessment'
          ? trackedApplication.interviewOrAssessmentDate
          : undefined),
      'Scheduled assessment date'
    );
    addMilestone(
      'interview',
      'Interview Round',
      opportunity.interviewDate ||
        (trackedApplication?.stage === 'Interview'
          ? trackedApplication.interviewOrAssessmentDate
          : undefined),
      'Scheduled interview date'
    );
    addMilestone(
      'followup',
      'Application Follow-Up',
      trackedApplication?.nextFollowUpDate,
      'Personal tracker follow-up'
    );
    addMilestone(
      'results',
      'Results / Cohort Announcement',
      opportunity.resultsDate,
      'Official announcement schedule'
    );

    return list.sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  };

  // Opening date check
  const parsedOpening = parseLocalCalendarDate(opportunity.openingDate);
  const openingDiff = parsedOpening
    ? computeCalendarDaysDifference(parsedOpening.dateKey, referenceDateKey)
    : null;
  const isNotYetOpen = openingDiff !== null && openingDiff > 0;

  // 1. Check Rolling Applications
  const isRolling =
    rawType === 'rolling' ||
    rawType.includes('rolling') ||
    rawConfidence.includes('rolling') ||
    /^rolling\b/i.test(rawDeadline);

  if (isRolling) {
    const needsReconfirmation =
      freshnessStatusLabel === 'Deadline needs confirmation' ||
      freshnessStatusLabel === 'Stale';
    return {
      opportunityId: opportunity.id,
      state: 'rolling',
      stateBadgeLabel: 'Rolling Applications',
      isApplicationsOpen: !isNotYetOpen,
      isDateOnly: true,
      hasExactTimestamp: false,
      normalizedDateKey: null,
      exactTimestampIso: null,
      sourceTimezone,
      istDisplayLabel: 'Rolling admissions (reviewed as received)',
      countdownLabel: isNotYetOpen
        ? `Opens in ${openingDiff}d`
        : 'Rolling applications',
      daysRemaining: null,
      hoursRemaining: null,
      openingDateKey: parsedOpening?.dateKey || null,
      isNotYetOpen,
      previousDeadlineDateKey: null,
      isExtended: false,
      extensionDeltaDays: null,
      deadlineVersion,
      cycleYear,
      milestones: buildMilestones(null, true, null),
      rounds: opportunity.applicationRounds || [],
      verificationTimestampLabel,
      freshnessStatusLabel,
      hasUncertainty: needsReconfirmation,
      uncertaintyExplanation: needsReconfirmation
        ? 'Rolling admissions status is due for periodic source re-verification.'
        : 'Applications are evaluated on a rolling basis until cohort capacity is filled.',
    };
  }

  // 2. Check Unspecified / Unknown / Historical Estimate (never treat estimated or missing as confirmed open deadline!)
  const isHistoricalOrTentative =
    rawType === 'historically estimated' ||
    rawType.includes('estimated') ||
    rawType.includes('tentative') ||
    rawConfidence.includes('estimated') ||
    rawConfidence.includes('tentative') ||
    rawConfidence.includes('unknown');

  const parsedDateOnly = parseLocalCalendarDate(rawDeadline);
  const exactMatch = EXACT_ISO_TIMESTAMP_REGEX.exec(rawExact || rawDeadline);

  if (
    !rawDeadline ||
    rawType === 'unknown' ||
    /^(tba|tbd|unspecified|unknown|not specified|none)$/i.test(rawDeadline) ||
    isHistoricalOrTentative ||
    (!parsedDateOnly && !exactMatch)
  ) {
    return {
      opportunityId: opportunity.id,
      state: 'unknown',
      stateBadgeLabel: isHistoricalOrTentative
        ? 'Tentative / Unconfirmed Cycle'
        : 'Deadline Unspecified',
      isApplicationsOpen: false, // Never assume an unspecified deadline means applications are open
      isDateOnly: true,
      hasExactTimestamp: false,
      normalizedDateKey: null,
      exactTimestampIso: null,
      sourceTimezone,
      istDisplayLabel: isHistoricalOrTentative
        ? `Estimated cycle window (${rawDeadline || 'Unconfirmed'}) — not an active confirmed deadline`
        : 'Official deadline not published by source',
      countdownLabel: isHistoricalOrTentative
        ? 'Unconfirmed cycle'
        : 'Deadline unknown',
      daysRemaining: null,
      hoursRemaining: null,
      openingDateKey: parsedOpening?.dateKey || null,
      isNotYetOpen,
      previousDeadlineDateKey: null,
      isExtended: false,
      extensionDeltaDays: null,
      deadlineVersion,
      cycleYear,
      milestones: buildMilestones(null, true, null),
      rounds: opportunity.applicationRounds || [],
      verificationTimestampLabel,
      freshnessStatusLabel,
      hasUncertainty: true,
      uncertaintyExplanation: isHistoricalOrTentative
        ? 'This date is a tentative or historical cycle estimate. Do not treat as a confirmed open deadline until verified on the official portal.'
        : 'The official source has not published a fixed closing date. Verify directly on the organizer portal before preparing an application.',
    };
  }

  // 3. Determine Date-Only vs. Exact Timestamp Deadline
  let normalizedDateKey: string;
  let isDateOnly = true;
  let exactTimestampIso: string | null = null;
  let istTimeLabel = '11:59 PM IST (End of Day)';
  let hoursRemaining: number | null = null;
  let expiredByExactTimestamp = false;

  if (exactMatch && (rawExact || rawDeadline.includes('T') || rawDeadline.includes(':'))) {
    isDateOnly = false;
    const rawTargetIso = rawExact || rawDeadline;
    exactTimestampIso = rawTargetIso;
    const istComp = toIstCalendarComponents(rawTargetIso);
    normalizedDateKey =
      istComp?.dateKey ||
      `${exactMatch[1]}-${exactMatch[2]}-${exactMatch[3]}`;
    istTimeLabel = istComp ? `${istComp.timeHhMm} IST` : 'Exact timestamp';

    if (referenceNowIso && istComp) {
      const refNowMs = Date.parse(referenceNowIso);
      if (Number.isFinite(refNowMs)) {
        const diffMs = istComp.utcMs - refNowMs;
        hoursRemaining = Math.floor(diffMs / (1000 * 60 * 60));
        if (diffMs < 0) {
          expiredByExactTimestamp = true;
        }
      }
    }
  } else {
    normalizedDateKey = parsedDateOnly!.dateKey;
  }

  const daysRemaining = computeCalendarDaysDifference(
    normalizedDateKey,
    referenceDateKey
  );

  // Check if extended compared to previousDeadline
  const parsedPrev = parseLocalCalendarDate(opportunity.previousDeadline);
  const extensionDeltaDays =
    parsedPrev && normalizedDateKey
      ? computeCalendarDaysDifference(normalizedDateKey, parsedPrev.dateKey)
      : null;
  const isExtended =
    extensionDeltaDays !== null &&
    extensionDeltaDays > 0 &&
    daysRemaining !== null &&
    daysRemaining >= 0 &&
    !expiredByExactTimestamp;

  // Determine Canonical State
  let state: CanonicalDeadlineState;
  let stateBadgeLabel: string;
  let countdownLabel: string;

  if (
    rawType === 'closed' ||
    (daysRemaining !== null && daysRemaining < 0) ||
    expiredByExactTimestamp
  ) {
    state = 'expired';
    stateBadgeLabel = 'Expired';
    countdownLabel =
      daysRemaining !== null && daysRemaining < 0
        ? `Closed ${Math.abs(daysRemaining)}d ago`
        : 'Closed';
  } else if (daysRemaining === 0) {
    state = 'today';
    stateBadgeLabel = isExtended ? 'Closes Today (Extended)' : 'Closes Today';
    countdownLabel =
      hoursRemaining !== null && hoursRemaining >= 0
        ? `Closes today (${hoursRemaining}h left)`
        : 'Closes today (11:59 PM IST)';
  } else if (isExtended) {
    state = 'extended';
    stateBadgeLabel = `Extended (+${extensionDeltaDays}d)`;
    countdownLabel = `Extended · ${daysRemaining}d left`;
  } else if (daysRemaining !== null && daysRemaining <= 7) {
    state = 'closing_soon';
    stateBadgeLabel = 'Closing Soon';
    countdownLabel = `${daysRemaining}d left`;
  } else if (daysRemaining !== null && daysRemaining <= 14) {
    state = 'approaching';
    stateBadgeLabel = 'Approaching';
    countdownLabel = `${daysRemaining}d left`;
  } else {
    state = 'upcoming';
    stateBadgeLabel = isNotYetOpen ? 'Opens Soon' : 'Upcoming';
    countdownLabel = isNotYetOpen
      ? `Opens ${formatHumanCalendarDate(parsedOpening!.dateKey)}`
      : `${daysRemaining}d left`;
  }

  const humanDate = formatHumanCalendarDate(normalizedDateKey);
  const tzNote =
    sourceTimezone !== 'Asia/Kolkata' && sourceTimezone !== 'IST'
      ? ` (Source TZ: ${sourceTimezone})`
      : '';
  const istDisplayLabel = `${humanDate} · ${istTimeLabel}${tzNote}`;

  const hasUncertainty =
    freshnessStatusLabel === 'Stale' ||
    freshnessStatusLabel === 'Source unavailable' ||
    freshnessStatusLabel === 'Manual review required' ||
    freshnessStatusLabel === 'Deadline needs confirmation';

  const uncertaintyExplanation = hasUncertainty
    ? `Source freshness is currently marked "${freshnessStatusLabel}" (last checked ${verificationTimestampLabel}). Confirm on the official portal.`
    : isExtended && parsedPrev
      ? `Official deadline was extended from ${formatHumanCalendarDate(parsedPrev.dateKey)} to ${humanDate}.`
      : null;

  return {
    opportunityId: opportunity.id,
    state,
    stateBadgeLabel,
    isApplicationsOpen: state !== 'expired' && !isNotYetOpen,
    isDateOnly,
    hasExactTimestamp: !isDateOnly,
    normalizedDateKey,
    exactTimestampIso,
    sourceTimezone,
    istDisplayLabel,
    countdownLabel,
    daysRemaining,
    hoursRemaining,
    openingDateKey: parsedOpening?.dateKey || null,
    isNotYetOpen,
    previousDeadlineDateKey: parsedPrev?.dateKey || null,
    isExtended,
    extensionDeltaDays,
    deadlineVersion,
    cycleYear,
    milestones: buildMilestones(normalizedDateKey, isDateOnly, exactTimestampIso),
    rounds: opportunity.applicationRounds || [],
    verificationTimestampLabel,
    freshnessStatusLabel,
    hasUncertainty,
    uncertaintyExplanation,
  };
}

// ============================================================================
// 2. PERSONALIZED REMINDER SCHEDULES & DETERMINISTIC IDEMPOTENCY (SECTION 3)
// ============================================================================

export type ReminderOffsetKey = '14d' | '7d' | '3d' | '1d' | '0d' | 'custom';

export interface ReminderOffsetMeta {
  key: ReminderOffsetKey;
  daysBefore: number | null;
  label: string;
  shortLabel: string;
  defaultTimeHhMm: string;
}

export const SELECTABLE_REMINDER_OFFSETS: ReminderOffsetMeta[] = [
  {
    key: '14d',
    daysBefore: 14,
    label: '14 days before deadline',
    shortLabel: '14d before',
    defaultTimeHhMm: '09:00',
  },
  {
    key: '7d',
    daysBefore: 7,
    label: '7 days before deadline',
    shortLabel: '7d before',
    defaultTimeHhMm: '09:00',
  },
  {
    key: '3d',
    daysBefore: 3,
    label: '3 days before deadline',
    shortLabel: '3d before',
    defaultTimeHhMm: '09:00',
  },
  {
    key: '1d',
    daysBefore: 1,
    label: '1 day before deadline',
    shortLabel: '1d before',
    defaultTimeHhMm: '09:00',
  },
  {
    key: '0d',
    daysBefore: 0,
    label: 'On deadline day (Morning alert)',
    shortLabel: 'Deadline day',
    defaultTimeHhMm: '08:30',
  },
  {
    key: 'custom',
    daysBefore: null,
    label: 'Custom reminder date & time',
    shortLabel: 'Custom',
    defaultTimeHhMm: '10:00',
  },
];

export const DEFAULT_SELECTED_REMINDER_OFFSETS: ReminderOffsetKey[] = [
  '7d',
  '3d',
  '1d',
];

export type ScheduledReminderStatus =
  | 'scheduled'
  | 'snoozed'
  | 'sent'
  | 'dismissed'
  | 'disabled'
  | 'superseded_by_deadline_change'
  | 'cancelled_stage_terminal';

export interface ScheduledOpportunityReminder {
  id: string;
  idempotencyKey: string;
  studentUid: string;
  opportunityId: string;
  opportunityTitle: string;
  organization: string;
  cycleYear: number;
  deadlineVersion: string;
  targetDeadlineDateKey: string;
  offsetKey: ReminderOffsetKey;
  scheduledDateKey: string; // YYYY-MM-DD
  scheduledTimeHhMm: string; // HH:mm IST
  status: ScheduledReminderStatus;
  enabled: boolean;
  snoozedUntilDateKey?: string | null;
  snoozedUntilTimeHhMm?: string | null;
  dismissedAtIso?: string | null;
  supersededByDeadlineVersion?: string | null;
  title: string;
  reason: string;
  createdAtIso: string;
  updatedAtIso: string;
}

/**
 * Shifts a `YYYY-MM-DD` date key by `deltaDays` (can be negative or positive)
 * using UTC noon math so timezone transitions never cause off-by-one errors.
 */
export function shiftCalendarDateKey(
  dateKey: string,
  deltaDays: number
): string | null {
  const parsed = parseLocalCalendarDate(dateKey);
  if (!parsed) return null;
  const utcNoon = Date.UTC(parsed.year, parsed.month - 1, parsed.day, 12, 0, 0);
  const shifted = new Date(utcNoon + deltaDays * 24 * 60 * 60 * 1000);
  const yyyy = String(shifted.getUTCFullYear()).padStart(4, '0');
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(shifted.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Computes a deterministic idempotency key for a student's reminder on an opportunity cycle/deadline version.
 */
export function buildReminderIdempotencyKey(params: {
  studentUid: string;
  opportunityId: string;
  cycleYear: number;
  deadlineVersion: string;
  offsetKey: ReminderOffsetKey;
  customDateKey?: string;
}): string {
  const cleanUid = (params.studentUid || 'guest').trim();
  const suffix =
    params.offsetKey === 'custom' && params.customDateKey
      ? `custom_${params.customDateKey}`
      : params.offsetKey;
  return `rem_sched::${cleanUid}::${params.opportunityId}::${params.cycleYear}::${params.deadlineVersion}::${suffix}`;
}

/**
 * Generates deterministic reminder schedules for an opportunity and merges them idempotently
 * with existing reminders:
 * - Never generates reminders for expired, unknown, or rolling deadlines (unless a custom date is set).
 * - Never generates a reminder whose scheduled trigger date is already in the past (`< referenceDateKey`).
 * - Preserves existing user overrides (`disabled`, `snoozed`, `dismissed`, `sent`) when the
 *   `idempotencyKey` matches.
 */
export function generateDeterministicOpportunityReminders(params: {
  opportunity: OpportunityRecord & {
    previousDeadline?: string;
    exactDeadlineTimestamp?: string;
  };
  studentUid: string;
  selectedOffsets?: ReminderOffsetKey[];
  customReminder?: {
    dateKey: string;
    timeHhMm?: string;
    note?: string;
  };
  existingScheduledReminders?: ScheduledOpportunityReminder[];
  referenceDateKey?: string;
  nowIso?: string;
}): {
  generatedOrActive: ScheduledOpportunityReminder[];
  allReminders: ScheduledOpportunityReminder[];
  skippedPastOffsets: ReminderOffsetKey[];
} {
  const {
    opportunity,
    studentUid,
    selectedOffsets = DEFAULT_SELECTED_REMINDER_OFFSETS,
    customReminder,
    existingScheduledReminders = [],
    referenceDateKey = '2026-11-01',
    nowIso = new Date().toISOString(),
  } = params;

  const intel = evaluateCanonicalDeadlineIntelligence({
    opportunity,
    referenceDateKey,
  });

  const byIdempotencyKey = new Map<string, ScheduledOpportunityReminder>();
  for (const rem of existingScheduledReminders) {
    byIdempotencyKey.set(rem.idempotencyKey, rem);
  }

  const skippedPastOffsets: ReminderOffsetKey[] = [];
  const generatedOrActive: ScheduledOpportunityReminder[] = [];

  // Only generate offset-based deadline reminders when there is a confirmed non-expired deadline
  if (
    intel.normalizedDateKey &&
    intel.state !== 'expired' &&
    intel.state !== 'unknown' &&
    intel.state !== 'rolling'
  ) {
    for (const offsetKey of selectedOffsets) {
      if (offsetKey === 'custom') continue;
      const meta = SELECTABLE_REMINDER_OFFSETS.find((m) => m.key === offsetKey);
      if (!meta || meta.daysBefore === null) continue;

      const scheduledDateKey = shiftCalendarDateKey(
        intel.normalizedDateKey,
        -meta.daysBefore
      );
      if (!scheduledDateKey) continue;

      const diffFromToday = computeCalendarDaysDifference(
        scheduledDateKey,
        referenceDateKey
      );
      // Never generate or send an already-expired reminder as if it were still upcoming
      if (diffFromToday === null || diffFromToday < 0) {
        skippedPastOffsets.push(offsetKey);
        continue;
      }

      const idempotencyKey = buildReminderIdempotencyKey({
        studentUid,
        opportunityId: opportunity.id,
        cycleYear: intel.cycleYear,
        deadlineVersion: intel.deadlineVersion,
        offsetKey,
      });

      const existing = byIdempotencyKey.get(idempotencyKey);
      if (existing) {
        generatedOrActive.push(existing);
        continue;
      }

      const created: ScheduledOpportunityReminder = {
        id: `srem_${opportunity.id}_${intel.cycleYear}_${offsetKey}`,
        idempotencyKey,
        studentUid: studentUid || 'guest',
        opportunityId: opportunity.id,
        opportunityTitle: opportunity.title,
        organization: opportunity.organization,
        cycleYear: intel.cycleYear,
        deadlineVersion: intel.deadlineVersion,
        targetDeadlineDateKey: intel.normalizedDateKey,
        offsetKey,
        scheduledDateKey,
        scheduledTimeHhMm: meta.defaultTimeHhMm,
        status: 'scheduled',
        enabled: true,
        title:
          meta.daysBefore === 0
            ? `Closes Today: ${opportunity.title}`
            : `${meta.daysBefore} day(s) left: ${opportunity.title}`,
        reason: `Scheduled ${meta.shortLabel} alert for ${opportunity.organization} (closes ${formatHumanCalendarDate(intel.normalizedDateKey)}).`,
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
      };

      byIdempotencyKey.set(idempotencyKey, created);
      generatedOrActive.push(created);
    }
  }

  // Handle explicit custom reminder date/time
  if (customReminder && parseLocalCalendarDate(customReminder.dateKey)) {
    const diffFromToday = computeCalendarDaysDifference(
      customReminder.dateKey,
      referenceDateKey
    );
    if (diffFromToday !== null && diffFromToday >= 0) {
      const idempotencyKey = buildReminderIdempotencyKey({
        studentUid,
        opportunityId: opportunity.id,
        cycleYear: intel.cycleYear,
        deadlineVersion: intel.deadlineVersion,
        offsetKey: 'custom',
        customDateKey: customReminder.dateKey,
      });

      const existing = byIdempotencyKey.get(idempotencyKey);
      if (existing) {
        generatedOrActive.push(existing);
      } else {
        const createdCustom: ScheduledOpportunityReminder = {
          id: `srem_${opportunity.id}_custom_${customReminder.dateKey}`,
          idempotencyKey,
          studentUid: studentUid || 'guest',
          opportunityId: opportunity.id,
          opportunityTitle: opportunity.title,
          organization: opportunity.organization,
          cycleYear: intel.cycleYear,
          deadlineVersion: intel.deadlineVersion,
          targetDeadlineDateKey:
            intel.normalizedDateKey || customReminder.dateKey,
          offsetKey: 'custom',
          scheduledDateKey: customReminder.dateKey,
          scheduledTimeHhMm: customReminder.timeHhMm || '10:00',
          status: 'scheduled',
          enabled: true,
          title: `Custom Reminder: ${opportunity.title}`,
          reason:
            customReminder.note ||
            `Custom reminder for ${opportunity.title} (${opportunity.organization}).`,
          createdAtIso: nowIso,
          updatedAtIso: nowIso,
        };
        byIdempotencyKey.set(idempotencyKey, createdCustom);
        generatedOrActive.push(createdCustom);
      }
    } else {
      skippedPastOffsets.push('custom');
    }
  }

  return {
    generatedOrActive,
    allReminders: Array.from(byIdempotencyKey.values()),
    skippedPastOffsets,
  };
}

/**
 * When an opportunity's deadline changes (or is extended/expired), supersedes obsolete
 * unsent reminders from older deadline versions and regenerates only future reminders
 * for the updated deadline.
 */
export function reconcileRemindersOnDeadlineChange(params: {
  opportunity: OpportunityRecord & {
    previousDeadline?: string;
    exactDeadlineTimestamp?: string;
  };
  studentUid: string;
  existingReminders: ScheduledOpportunityReminder[];
  selectedOffsets?: ReminderOffsetKey[];
  referenceDateKey?: string;
  nowIso?: string;
}): {
  supersededReminders: ScheduledOpportunityReminder[];
  activeFutureReminders: ScheduledOpportunityReminder[];
  allReminders: ScheduledOpportunityReminder[];
} {
  const {
    opportunity,
    studentUid,
    existingReminders,
    selectedOffsets = DEFAULT_SELECTED_REMINDER_OFFSETS,
    referenceDateKey = '2026-11-01',
    nowIso = new Date().toISOString(),
  } = params;

  const newIntel = evaluateCanonicalDeadlineIntelligence({
    opportunity,
    referenceDateKey,
  });

  const supersededReminders: ScheduledOpportunityReminder[] = [];
  const updatedExisting: ScheduledOpportunityReminder[] = existingReminders.map(
    (rem) => {
      if (
        rem.opportunityId === opportunity.id &&
        rem.studentUid === studentUid &&
        rem.deadlineVersion !== newIntel.deadlineVersion &&
        (rem.status === 'scheduled' || rem.status === 'snoozed')
      ) {
        const superseded: ScheduledOpportunityReminder = {
          ...rem,
          status: 'superseded_by_deadline_change',
          enabled: false,
          supersededByDeadlineVersion: newIntel.deadlineVersion,
          updatedAtIso: nowIso,
        };
        supersededReminders.push(superseded);
        return superseded;
      }
      return rem;
    }
  );

  // Generate only appropriate future reminders for the new deadline version
  const regen = generateDeterministicOpportunityReminders({
    opportunity,
    studentUid,
    selectedOffsets,
    existingScheduledReminders: updatedExisting,
    referenceDateKey,
    nowIso,
  });

  return {
    supersededReminders,
    activeFutureReminders: regen.generatedOrActive.filter(
      (r) =>
        r.deadlineVersion === newIntel.deadlineVersion &&
        r.status === 'scheduled' &&
        r.enabled
    ),
    allReminders: regen.allReminders,
  };
}

/**
 * Individual reminder controls: enable/disable, snooze, reschedule, and dismiss.
 */
export function toggleScheduledReminderEnabled(
  reminders: ScheduledOpportunityReminder[],
  reminderId: string,
  enabled: boolean,
  nowIso = new Date().toISOString()
): ScheduledOpportunityReminder[] {
  return reminders.map((r) =>
    r.id === reminderId
      ? {
          ...r,
          enabled,
          status: enabled ? 'scheduled' : 'disabled',
          updatedAtIso: nowIso,
        }
      : r
  );
}

export function snoozeScheduledReminder(
  reminders: ScheduledOpportunityReminder[],
  reminderId: string,
  snoozeUntilDateKey: string,
  snoozeUntilTimeHhMm = '09:00',
  nowIso = new Date().toISOString()
): ScheduledOpportunityReminder[] {
  const parsed = parseLocalCalendarDate(snoozeUntilDateKey);
  if (!parsed) return reminders;
  return reminders.map((r) =>
    r.id === reminderId
      ? {
          ...r,
          status: 'snoozed',
          enabled: true,
          scheduledDateKey: parsed.dateKey,
          scheduledTimeHhMm: snoozeUntilTimeHhMm,
          snoozedUntilDateKey: parsed.dateKey,
          snoozedUntilTimeHhMm: snoozeUntilTimeHhMm,
          updatedAtIso: nowIso,
        }
      : r
  );
}

export function rescheduleScheduledReminder(
  reminders: ScheduledOpportunityReminder[],
  reminderId: string,
  newDateKey: string,
  newTimeHhMm = '09:00',
  nowIso = new Date().toISOString()
): ScheduledOpportunityReminder[] {
  const parsed = parseLocalCalendarDate(newDateKey);
  if (!parsed) return reminders;
  return reminders.map((r) =>
    r.id === reminderId
      ? {
          ...r,
          status: 'scheduled',
          enabled: true,
          offsetKey: 'custom',
          scheduledDateKey: parsed.dateKey,
          scheduledTimeHhMm: newTimeHhMm,
          snoozedUntilDateKey: null,
          snoozedUntilTimeHhMm: null,
          updatedAtIso: nowIso,
        }
      : r
  );
}

export function dismissScheduledReminder(
  reminders: ScheduledOpportunityReminder[],
  reminderId: string,
  nowIso = new Date().toISOString()
): ScheduledOpportunityReminder[] {
  return reminders.map((r) =>
    r.id === reminderId
      ? {
          ...r,
          status: 'dismissed',
          enabled: false,
          dismissedAtIso: nowIso,
          updatedAtIso: nowIso,
        }
      : r
  );
}

// ============================================================================
// 3. INTELLIGENT NOTIFICATION PRIORITIZATION & NOTIFICATION CENTER (SECTIONS 4 & 5)
// ============================================================================

export type NotificationPriorityLevel =
  | 'critical'
  | 'high'
  | 'normal'
  | 'informational';

export type NotificationCenterTabId =
  | 'all'
  | 'unread'
  | 'deadlines'
  | 'applications'
  | 'updates';

export interface StudentNotificationItem {
  id: string;
  idempotencyKey: string;
  studentUid: string;
  priority: NotificationPriorityLevel;
  priorityBadgeLabel: 'Critical' | 'High' | 'Normal' | 'Informational';
  categoryTab: Exclude<NotificationCenterTabId, 'all' | 'unread'>;
  opportunityId?: string;
  opportunityTitle?: string;
  organization?: string;
  title: string;
  message: string;
  whyAlerted: string;
  nextActionLabel: string;
  deepLinkTarget: {
    workspaceTab: 'discover' | 'tracker' | 'dashboard' | 'passport' | 'settings';
    trackerSubTab?: 'saved' | 'applications' | 'reminders' | 'calendar';
    inspectOpportunityId?: string;
  };
  deadlineLabel?: string;
  eligibilityOutcome?: CanonicalEligibilityOutcome;
  isRead: boolean;
  readAtIso?: string | null;
  isDismissed: boolean;
  dismissedAtIso?: string | null;
  deferredByQuietHours: boolean;
  deliveryChannels: {
    inApp: 'delivered';
    browserNotification: 'eligible_if_permitted' | 'suppressed_quiet_hours' | 'not_permitted';
    emailOutbox: 'queued_in_outbox' | 'awaiting_provider_credentials' | 'suppressed_by_preference' | 'not_applicable';
  };
  createdAtIso: string;
}

const PRIORITY_RANK_WEIGHT: Record<NotificationPriorityLevel, number> = {
  critical: 4,
  high: 3,
  normal: 2,
  informational: 1,
};

/**
 * Generates prioritized, deduplicated, explainable notifications for the student's
 * Notification Center:
 * - Critical: confirmed deadline closing today or within 48h (`<= 2d`) for a saved/tracked
 *   opportunity, overdue due-today personal task, or a deadline change/extension affecting
 *   a tracked application.
 * - High: approaching/closing-soon deadline (`3–7d`) for a saved or actively tracked
 *   opportunity, or scheduled interview/assessment within 3 days.
 * - Normal: relevant new opportunity where Prompt 24 hard eligibility is strictly `eligible`
 *   (never labels `more_information_needed` as eligible, never recommends `potential_mismatch`),
 *   upcoming preparation milestone (`8–14d`), or routine follow-up.
 * - Informational: digest summary and non-urgent updates.
 * - Respects `hiddenOpportunityIds`, `Withdrawn`/`Rejected` stages, muted programs,
 *   `notificationCategories`, and `Quiet Hours`.
 */
export function buildPrioritizedStudentNotifications(params: {
  opportunities: (OpportunityRecord & {
    previousDeadline?: string;
    exactDeadlineTimestamp?: string;
  })[];
  profile: StudentProfile & {
    mutedProgramIds?: string[];
  };
  applications: TrackedApplication[];
  personalReminders?: PersonalReminder[];
  scheduledReminders?: ScheduledOpportunityReminder[];
  existingNotificationState?: Record<
    string,
    { isRead?: boolean; readAtIso?: string | null; isDismissed?: boolean; dismissedAtIso?: string | null }
  >;
  referenceDateKey?: string;
  currentTimeHhMm?: string;
  browserPermissionGranted?: boolean;
  nowIso?: string;
}): {
  notifications: StudentNotificationItem[];
  unreadCount: number;
  criticalCount: number;
  quietHoursActive: boolean;
} {
  const {
    opportunities,
    profile,
    applications,
    personalReminders = [],
    scheduledReminders = [],
    existingNotificationState = {},
    referenceDateKey = '2026-11-01',
    currentTimeHhMm = '10:30',
    browserPermissionGranted = false,
    nowIso = '2026-11-01T05:00:00.000Z',
  } = params;

  const studentUid = profile.uid || 'guest';
  const hiddenSet = new Set(profile.hiddenOpportunityIds || []);
  const mutedSet = new Set(profile.mutedProgramIds || []);
  const prefs: NotificationCategoryPreferences = {
    ...DEFAULT_NOTIFICATION_CATEGORIES,
    ...(profile.notificationCategories || {}),
  };

  const quietHours = parseQuietHoursFromProfile(profile);
  const quietHoursActive = isTimeWithinQuietHours(
    currentTimeHhMm,
    quietHours.startTime,
    quietHours.endTime,
    quietHours.enabled
  );

  const oppMap = new Map<string, OpportunityRecord & { previousDeadline?: string; exactDeadlineTimestamp?: string }>();
  for (const opp of opportunities) {
    if (opp && opp.id) {
      oppMap.set(opp.id, opp);
    }
  }

  // Track applications by opportunityId and filter out Withdrawn/Rejected
  const activeAppsByOppId = new Map<string, TrackedApplication>();
  const terminalOppIds = new Set<string>();
  for (const app of applications) {
    if (!app || !app.opportunityId) continue;
    if (
      app.stage === 'Withdrawn' ||
      app.stage === 'Rejected' ||
      app.stage === 'Selected'
    ) {
      terminalOppIds.add(app.opportunityId);
      continue;
    }
    activeAppsByOppId.set(app.opportunityId, app);
  }

  // Consolidate notifications by deterministic key so related updates don't spam
  const notificationMap = new Map<string, StudentNotificationItem>();

  const registerNotification = (
    item: Omit<
      StudentNotificationItem,
      | 'isRead'
      | 'readAtIso'
      | 'isDismissed'
      | 'dismissedAtIso'
      | 'deferredByQuietHours'
      | 'deliveryChannels'
    >
  ) => {
    const savedState = existingNotificationState[item.idempotencyKey];
    if (savedState?.isDismissed) {
      return;
    }

    // If an alert for the same opportunity + categoryTab already exists, keep the higher-priority one
    const existing = notificationMap.get(item.idempotencyKey);
    if (
      existing &&
      PRIORITY_RANK_WEIGHT[existing.priority] >=
        PRIORITY_RANK_WEIGHT[item.priority]
    ) {
      return;
    }

    notificationMap.set(item.idempotencyKey, {
      ...item,
      isRead: Boolean(savedState?.isRead),
      readAtIso: savedState?.readAtIso ?? null,
      isDismissed: false,
      dismissedAtIso: null,
      deferredByQuietHours: quietHoursActive,
      deliveryChannels: {
        inApp: 'delivered',
        browserNotification: quietHoursActive
          ? 'suppressed_quiet_hours'
          : browserPermissionGranted
            ? 'eligible_if_permitted'
            : 'not_permitted',
        emailOutbox:
          item.priority === 'critical' || item.priority === 'high'
            ? 'awaiting_provider_credentials'
            : 'not_applicable',
      },
    });
  };

  // 1. Evaluate Tracked & Saved Applications (Deadlines, Extensions, Follow-Ups, Interviews)
  for (const [oppId, app] of activeAppsByOppId.entries()) {
    if (hiddenSet.has(oppId) || mutedSet.has(oppId)) continue;
    const opp = oppMap.get(oppId);
    const syntheticOpp: OpportunityRecord & { previousDeadline?: string } =
      opp || {
        id: app.opportunityId,
        title: app.opportunityTitle,
        organization: app.organization,
        category: (app.category || 'Internships') as OpportunityRecord['category'],
        classification: 'Tracked Opportunity',
        summary: '',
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
        officialUrl: app.officialUrl || 'https://maukaloop.in',
        sourceType: 'Official source',
        sourceName: app.organization,
        lastChecked: referenceDateKey,
        status: 'published',
        createdBy: 'system',
      };

    const dlIntel = evaluateCanonicalDeadlineIntelligence({
      opportunity: syntheticOpp,
      trackedApplication: app,
      referenceDateKey,
    });

    // A. Meaningful deadline change / extension on a tracked application -> CRITICAL
    if (dlIntel.isExtended && prefs.applicationDeadlines) {
      const key = `notif::deadline_change::${studentUid}::${oppId}::${dlIntel.deadlineVersion}`;
      registerNotification({
        id: `notif-ext-${oppId}`,
        idempotencyKey: key,
        studentUid,
        priority: 'critical',
        priorityBadgeLabel: 'Critical',
        categoryTab: 'deadlines',
        opportunityId: oppId,
        opportunityTitle: syntheticOpp.title,
        organization: syntheticOpp.organization,
        title: `Deadline Extended: ${syntheticOpp.title}`,
        message: `Official deadline for your tracked application (${app.stage}) was extended by ${dlIntel.extensionDeltaDays} day(s) to ${formatHumanCalendarDate(dlIntel.normalizedDateKey!)}.`,
        whyAlerted: `You are tracking "${syntheticOpp.title}" in stage "${app.stage}" and the verified deadline changed.`,
        nextActionLabel: 'Review updated deadline',
        deepLinkTarget: {
          workspaceTab: 'discover',
          inspectOpportunityId: oppId,
        },
        deadlineLabel: dlIntel.istDisplayLabel,
        createdAtIso: nowIso,
      });
    }

    // B. Unsubmitted tracked application (`Saved`, `Interested`, `Preparing`) approaching deadline
    const isUnsubmitted =
      app.stage === 'Saved' ||
      app.stage === 'Interested' ||
      app.stage === 'Preparing';

    if (
      isUnsubmitted &&
      prefs.applicationDeadlines &&
      dlIntel.daysRemaining !== null &&
      dlIntel.daysRemaining >= 0 &&
      dlIntel.state !== 'expired'
    ) {
      if (dlIntel.daysRemaining <= 2) {
        // Critical: <= 48 hours
        const key = `notif::deadline_urgent::${studentUid}::${oppId}::${dlIntel.deadlineVersion}`;
        registerNotification({
          id: `notif-crit-dl-${oppId}`,
          idempotencyKey: key,
          studentUid,
          priority: 'critical',
          priorityBadgeLabel: 'Critical',
          categoryTab: 'deadlines',
          opportunityId: oppId,
          opportunityTitle: syntheticOpp.title,
          organization: syntheticOpp.organization,
          title:
            dlIntel.daysRemaining === 0
              ? `Closes Today: ${syntheticOpp.title}`
              : `Closes in ${dlIntel.daysRemaining} day(s): ${syntheticOpp.title}`,
          message: `Your ${app.stage.toLowerCase()} application for ${syntheticOpp.organization} closes on ${dlIntel.istDisplayLabel}. Complete and submit your application now.`,
          whyAlerted: `Confirmed deadline is within 48 hours and your tracker stage is "${app.stage}".`,
          nextActionLabel: 'Complete submission',
          deepLinkTarget: {
            workspaceTab: 'discover',
            inspectOpportunityId: oppId,
          },
          deadlineLabel: dlIntel.istDisplayLabel,
          createdAtIso: nowIso,
        });
      } else if (dlIntel.daysRemaining <= 7) {
        // High: 3 to 7 days
        const key = `notif::deadline_high::${studentUid}::${oppId}::${dlIntel.deadlineVersion}`;
        registerNotification({
          id: `notif-high-dl-${oppId}`,
          idempotencyKey: key,
          studentUid,
          priority: 'high',
          priorityBadgeLabel: 'High',
          categoryTab: 'deadlines',
          opportunityId: oppId,
          opportunityTitle: syntheticOpp.title,
          organization: syntheticOpp.organization,
          title: `Approaching Deadline (${dlIntel.daysRemaining}d left): ${syntheticOpp.title}`,
          message: `Official deadline is ${dlIntel.istDisplayLabel}. Finalize your resume and required documents before the portal closes.`,
          whyAlerted: `Saved/tracked opportunity ("${app.stage}") closing within 7 days.`,
          nextActionLabel: 'Open application checklist',
          deepLinkTarget: {
            workspaceTab: 'discover',
            inspectOpportunityId: oppId,
          },
          deadlineLabel: dlIntel.istDisplayLabel,
          createdAtIso: nowIso,
        });
      } else if (dlIntel.daysRemaining <= 14) {
        // Normal: 8 to 14 days preparation milestone
        const key = `notif::deadline_prep::${studentUid}::${oppId}::${dlIntel.deadlineVersion}`;
        registerNotification({
          id: `notif-norm-dl-${oppId}`,
          idempotencyKey: key,
          studentUid,
          priority: 'normal',
          priorityBadgeLabel: 'Normal',
          categoryTab: 'deadlines',
          opportunityId: oppId,
          opportunityTitle: syntheticOpp.title,
          organization: syntheticOpp.organization,
          title: `Preparation Window (${dlIntel.daysRemaining}d left): ${syntheticOpp.title}`,
          message: `Closes on ${dlIntel.istDisplayLabel}. Start preparing your application materials early.`,
          whyAlerted: `Saved opportunity entering the 14-day preparation window.`,
          nextActionLabel: 'Review requirements',
          deepLinkTarget: {
            workspaceTab: 'discover',
            inspectOpportunityId: oppId,
          },
          deadlineLabel: dlIntel.istDisplayLabel,
          createdAtIso: nowIso,
        });
      }
    }

    // C. Interview / Assessment Dates on Tracked Applications
    if (app.interviewOrAssessmentDate) {
      const roundDiff = computeCalendarDaysDifference(
        app.interviewOrAssessmentDate,
        referenceDateKey
      );
      const isAssessment = app.stage === 'Assessment';
      const prefAllowed = isAssessment
        ? prefs.assessmentPrep
        : prefs.interviewPrep;

      if (prefAllowed && roundDiff !== null && roundDiff >= 0 && roundDiff <= 7) {
        const isImmediate = roundDiff <= 1;
        const key = `notif::round::${studentUid}::${oppId}::${app.interviewOrAssessmentDate}`;
        registerNotification({
          id: `notif-round-${oppId}`,
          idempotencyKey: key,
          studentUid,
          priority: isImmediate ? 'critical' : 'high',
          priorityBadgeLabel: isImmediate ? 'Critical' : 'High',
          categoryTab: 'applications',
          opportunityId: oppId,
          opportunityTitle: syntheticOpp.title,
          organization: syntheticOpp.organization,
          title: `${isAssessment ? 'Assessment' : 'Interview'} ${
            roundDiff === 0 ? 'Today' : `in ${roundDiff}d`
          }: ${syntheticOpp.title}`,
          message: `Your scheduled ${
            isAssessment ? 'assessment' : 'interview'
          } with ${syntheticOpp.organization} is on ${formatHumanCalendarDate(
            app.interviewOrAssessmentDate
          )}.`,
          whyAlerted: `Recorded ${app.stage} date in your Application Tracker.`,
          nextActionLabel: 'Open tracker notes',
          deepLinkTarget: {
            workspaceTab: 'tracker',
            trackerSubTab: 'applications',
            inspectOpportunityId: oppId,
          },
          deadlineLabel: formatHumanCalendarDate(app.interviewOrAssessmentDate),
          createdAtIso: nowIso,
        });
      }
    }

    // D. Application Follow-Up Dates
    if (app.nextFollowUpDate && prefs.applicationFollowUps) {
      const followDiff = computeCalendarDaysDifference(
        app.nextFollowUpDate,
        referenceDateKey
      );
      if (followDiff !== null && followDiff <= 3) {
        const isOverdueOrToday = followDiff <= 0;
        const key = `notif::followup::${studentUid}::${oppId}::${app.nextFollowUpDate}`;
        registerNotification({
          id: `notif-followup-${oppId}`,
          idempotencyKey: key,
          studentUid,
          priority: isOverdueOrToday ? 'high' : 'normal',
          priorityBadgeLabel: isOverdueOrToday ? 'High' : 'Normal',
          categoryTab: 'applications',
          opportunityId: oppId,
          opportunityTitle: syntheticOpp.title,
          organization: syntheticOpp.organization,
          title: `${
            followDiff < 0
              ? `Overdue Follow-Up (${Math.abs(followDiff)}d overdue)`
              : followDiff === 0
                ? 'Follow-Up Due Today'
                : `Upcoming Follow-Up (${followDiff}d)`
          }: ${syntheticOpp.title}`,
          message: `Check application status or follow up for ${syntheticOpp.title} (${app.stage}).`,
          whyAlerted: `Scheduled follow-up date (${formatHumanCalendarDate(app.nextFollowUpDate)}) in your Application Tracker.`,
          nextActionLabel: 'Update tracker status',
          deepLinkTarget: {
            workspaceTab: 'tracker',
            trackerSubTab: 'applications',
          },
          deadlineLabel: formatHumanCalendarDate(app.nextFollowUpDate),
          createdAtIso: nowIso,
        });
      }
    }
  }

  // 2. Evaluate Personal Reminders (Overdue or Due Today / Within 3 Days)
  if (prefs.personalReminders) {
    for (const rem of personalReminders) {
      if (rem.completed) continue;
      if (rem.opportunityId && (hiddenSet.has(rem.opportunityId) || terminalOppIds.has(rem.opportunityId))) {
        continue;
      }
      const diff = computeCalendarDaysDifference(
        rem.reminderDate,
        referenceDateKey
      );
      if (diff === null || diff > 3) continue;

      const isUrgent = diff <= 0;
      const key = `notif::personal_rem::${studentUid}::${rem.id}::${rem.reminderDate}`;
      registerNotification({
        id: `notif-prem-${rem.id}`,
        idempotencyKey: key,
        studentUid,
        priority: diff === 0 ? 'critical' : isUrgent ? 'high' : 'normal',
        priorityBadgeLabel:
          diff === 0 ? 'Critical' : isUrgent ? 'High' : 'Normal',
        categoryTab: 'deadlines',
        opportunityId: rem.opportunityId,
        opportunityTitle: rem.opportunityTitle,
        organization: rem.organization,
        title:
          diff < 0
            ? `Overdue Task (${Math.abs(diff)}d ago): ${rem.title}`
            : diff === 0
              ? `Due Today: ${rem.title}`
              : `Reminder in ${diff}d: ${rem.title}`,
        message:
          rem.description ||
          `${rem.reminderType} scheduled for ${formatHumanCalendarDate(rem.reminderDate)}.`,
        whyAlerted: `Personal reminder scheduled for ${formatHumanCalendarDate(rem.reminderDate)}.`,
        nextActionLabel: 'Manage reminder',
        deepLinkTarget: {
          workspaceTab: 'tracker',
          trackerSubTab: 'reminders',
        },
        deadlineLabel: formatHumanCalendarDate(rem.reminderDate),
        createdAtIso: nowIso,
      });
    }
  }

  // 3. Evaluate Scheduled Offset Reminders that are due today or within 1 day
  if (prefs.applicationDeadlines) {
    for (const srem of scheduledReminders) {
      if (!srem.enabled || srem.status !== 'scheduled') continue;
      if (
        hiddenSet.has(srem.opportunityId) ||
        mutedSet.has(srem.opportunityId) ||
        terminalOppIds.has(srem.opportunityId)
      ) {
        continue;
      }
      const diff = computeCalendarDaysDifference(
        srem.scheduledDateKey,
        referenceDateKey
      );
      if (diff === null || diff < 0 || diff > 1) continue;

      const key = `notif::sched_rem::${srem.idempotencyKey}`;
      registerNotification({
        id: `notif-srem-${srem.id}`,
        idempotencyKey: key,
        studentUid,
        priority: srem.offsetKey === '0d' || srem.offsetKey === '1d' ? 'critical' : 'high',
        priorityBadgeLabel:
          srem.offsetKey === '0d' || srem.offsetKey === '1d' ? 'Critical' : 'High',
        categoryTab: 'deadlines',
        opportunityId: srem.opportunityId,
        opportunityTitle: srem.opportunityTitle,
        organization: srem.organization,
        title: srem.title,
        message: srem.reason,
        whyAlerted: `Automatic ${srem.offsetKey} reminder schedule triggered on ${formatHumanCalendarDate(srem.scheduledDateKey)}.`,
        nextActionLabel: 'Inspect opportunity',
        deepLinkTarget: {
          workspaceTab: 'discover',
          inspectOpportunityId: srem.opportunityId,
        },
        deadlineLabel: formatHumanCalendarDate(srem.targetDeadlineDateKey),
        createdAtIso: nowIso,
      });
    }
  }

  // 4. Evaluate Relevant Untracked Opportunities Using Prompt 24 Hard Eligibility Engine
  //    NEVER label an uncertain opportunity as "eligible" or let relevance override a mismatch!
  if (prefs.opportunityUpdates) {
    const candidateMatches: {
      opp: OpportunityRecord;
      dlIntel: CanonicalDeadlineIntelligence;
      relevanceScore: number;
      matchingReason: string;
    }[] = [];

    for (const opp of opportunities) {
      if (!opp || opp.status !== 'published' || opp.isDemoData) continue;
      if (
        hiddenSet.has(opp.id) ||
        mutedSet.has(opp.id) ||
        activeAppsByOppId.has(opp.id) ||
        terminalOppIds.has(opp.id)
      ) {
        continue;
      }

      const dlIntel = evaluateCanonicalDeadlineIntelligence({
        opportunity: opp,
        referenceDateKey,
      });
      if (
        dlIntel.state === 'expired' ||
        dlIntel.state === 'unknown' ||
        dlIntel.freshnessStatusLabel === 'Stale' ||
        dlIntel.freshnessStatusLabel === 'Source unavailable'
      ) {
        continue;
      }

      const hardElig = evaluateHardOpportunityEligibility(opp, profile);
      // Strict Prompt 24 / Prompt 25 rule: Only notify as an eligible match when hardElig.outcome === 'eligible'
      if (hardElig.outcome !== 'eligible') continue;

      const relEval = evaluateOpportunityRelevanceAndExplanation({
        opp,
        profile,
        eligibilityResult: hardElig,
      });

      if (relEval.relevanceScore >= 60) {
        candidateMatches.push({
          opp,
          dlIntel,
          relevanceScore: relEval.relevanceScore,
          matchingReason:
            relEval.matchingReasons[0] ||
            'Satisfies all confirmed mandatory eligibility requirements for your Passport.',
        });
      }
    }

    candidateMatches.sort((a, b) => b.relevanceScore - a.relevanceScore);

    for (const match of candidateMatches.slice(0, 2)) {
      const { opp, dlIntel, matchingReason } = match;
      const key = `notif::eligible_match::${studentUid}::${opp.id}::${dlIntel.deadlineVersion}`;
      registerNotification({
        id: `notif-match-${opp.id}`,
        idempotencyKey: key,
        studentUid,
        priority: 'normal',
        priorityBadgeLabel: 'Normal',
        categoryTab: 'updates',
        opportunityId: opp.id,
        opportunityTitle: opp.title,
        organization: opp.organization,
        title: `Verified Eligible Match: ${opp.title}`,
        message: `${opp.organization} · ${dlIntel.countdownLabel}. ${matchingReason}`,
        whyAlerted: `Confirmed eligible against your Student Passport (${profile.degree || 'Profile'} · ${profile.graduationYear || ''}).`,
        nextActionLabel: 'View eligibility & save',
        deepLinkTarget: {
          workspaceTab: 'discover',
          inspectOpportunityId: opp.id,
        },
        deadlineLabel: dlIntel.istDisplayLabel,
        eligibilityOutcome: 'eligible',
        createdAtIso: nowIso,
      });
    }
  }

  // Sort notifications deterministically:
  // 1. Unread before read
  // 2. Priority rank (Critical > High > Normal > Informational)
  // 3. Title alphabetical tie-breaker
  const notifications = Array.from(notificationMap.values()).sort((a, b) => {
    if (a.isRead !== b.isRead) return a.isRead ? 1 : -1;
    const prioDiff =
      PRIORITY_RANK_WEIGHT[b.priority] - PRIORITY_RANK_WEIGHT[a.priority];
    if (prioDiff !== 0) return prioDiff;
    return a.title.localeCompare(b.title);
  });

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const criticalCount = notifications.filter(
    (n) => !n.isRead && n.priority === 'critical'
  ).length;

  return {
    notifications,
    unreadCount,
    criticalCount,
    quietHoursActive,
  };
}

export function filterNotificationsByTab(
  notifications: StudentNotificationItem[],
  tab: NotificationCenterTabId
): StudentNotificationItem[] {
  if (tab === 'all') return notifications;
  if (tab === 'unread') return notifications.filter((n) => !n.isRead);
  return notifications.filter((n) => n.categoryTab === tab);
}

// ============================================================================
// 4. DEADLINE DASHBOARD & "WHAT NEEDS ATTENTION?" SUMMARY (SECTION 6)
// ============================================================================

export interface AttentionSummaryItem {
  id: string;
  kind:
    | 'closing_today_or_48h'
    | 'overdue_student_task'
    | 'deadline_changed_or_extended'
    | 'upcoming_round_or_interview'
    | 'approaching_saved_deadline';
  urgencyBadge: 'Critical' | 'High' | 'Normal';
  title: string;
  subtitle: string;
  opportunityId?: string;
  actionLabel: string;
  targetWorkspace: 'discover' | 'tracker';
  targetSubTab?: 'saved' | 'applications' | 'reminders' | 'calendar';
}

export interface DeadlineAttentionSummary {
  whatNeedsAttention: AttentionSummaryItem[];
  groupedDeadlines: {
    closingTodayOr48h: CanonicalDeadlineIntelligence[];
    closingWithin7d: CanonicalDeadlineIntelligence[];
    approachingWithin14d: CanonicalDeadlineIntelligence[];
    extendedOrChanged: CanonicalDeadlineIntelligence[];
    expiredOpportunityDeadlines: CanonicalDeadlineIntelligence[];
  };
  overdueStudentTasks: {
    id: string;
    title: string;
    organization?: string;
    dueDateKey: string;
    daysOverdue: number;
    sourceType: 'personal_reminder' | 'application_followup';
    opportunityId?: string;
  }[];
}

/**
 * Computes the personalized "What needs attention?" summary and urgency-grouped deadlines:
 * - Clearly distinguishes **overdue student tasks/reminders** (actionable tasks the student missed)
 *   from **expired opportunity deadlines** (opportunities whose official application window closed).
 */
export function buildDeadlineAttentionSummary(params: {
  opportunities: (OpportunityRecord & {
    previousDeadline?: string;
    exactDeadlineTimestamp?: string;
  })[];
  applications: TrackedApplication[];
  personalReminders: PersonalReminder[];
  referenceDateKey?: string;
}): DeadlineAttentionSummary {
  const {
    opportunities,
    applications,
    personalReminders,
    referenceDateKey = '2026-11-01',
  } = params;

  const oppMap = new Map<string, OpportunityRecord & { previousDeadline?: string }>();
  for (const opp of opportunities) {
    if (opp && opp.id) oppMap.set(opp.id, opp);
  }

  const closingTodayOr48h: CanonicalDeadlineIntelligence[] = [];
  const closingWithin7d: CanonicalDeadlineIntelligence[] = [];
  const approachingWithin14d: CanonicalDeadlineIntelligence[] = [];
  const extendedOrChanged: CanonicalDeadlineIntelligence[] = [];
  const expiredOpportunityDeadlines: CanonicalDeadlineIntelligence[] = [];

  const whatNeedsAttention: AttentionSummaryItem[] = [];
  const overdueStudentTasks: DeadlineAttentionSummary['overdueStudentTasks'] = [];

  // 1. Overdue personal reminders (student tasks — NEVER confused with expired opportunity deadlines!)
  for (const rem of personalReminders) {
    if (rem.completed) continue;
    const diff = computeCalendarDaysDifference(rem.reminderDate, referenceDateKey);
    if (diff !== null && diff < 0) {
      const daysOverdue = Math.abs(diff);
      overdueStudentTasks.push({
        id: rem.id,
        title: rem.title,
        organization: rem.organization,
        dueDateKey: rem.reminderDate,
        daysOverdue,
        sourceType: 'personal_reminder',
        opportunityId: rem.opportunityId,
      });
      whatNeedsAttention.push({
        id: `attn-rem-${rem.id}`,
        kind: 'overdue_student_task',
        urgencyBadge: 'High',
        title: `Overdue personal task (${daysOverdue}d overdue): ${rem.title}`,
        subtitle: `Personal reminder was scheduled for ${formatHumanCalendarDate(rem.reminderDate)}. Mark complete or reschedule.`,
        opportunityId: rem.opportunityId,
        actionLabel: 'Resolve task',
        targetWorkspace: 'tracker',
        targetSubTab: 'reminders',
      });
    }
  }

  // 2. Tracked applications: deadlines, extensions, overdue follow-ups
  for (const app of applications) {
    if (app.stage === 'Withdrawn' || app.stage === 'Rejected') continue;

    // Overdue follow-up task on an active application
    if (app.nextFollowUpDate) {
      const fDiff = computeCalendarDaysDifference(
        app.nextFollowUpDate,
        referenceDateKey
      );
      if (fDiff !== null && fDiff < 0) {
        const daysOverdue = Math.abs(fDiff);
        overdueStudentTasks.push({
          id: `fup-${app.id}`,
          title: `Follow up: ${app.opportunityTitle}`,
          organization: app.organization,
          dueDateKey: app.nextFollowUpDate,
          daysOverdue,
          sourceType: 'application_followup',
          opportunityId: app.opportunityId,
        });
        whatNeedsAttention.push({
          id: `attn-fup-${app.id}`,
          kind: 'overdue_student_task',
          urgencyBadge: 'High',
          title: `Overdue follow-up (${daysOverdue}d overdue): ${app.opportunityTitle}`,
          subtitle: `Scheduled application follow-up (${app.stage}) for ${app.organization}.`,
          opportunityId: app.opportunityId,
          actionLabel: 'Update follow-up',
          targetWorkspace: 'tracker',
          targetSubTab: 'applications',
        });
      }
    }

    const opp = oppMap.get(app.opportunityId);
    const syntheticOpp: OpportunityRecord & { previousDeadline?: string } =
      opp || {
        id: app.opportunityId,
        title: app.opportunityTitle,
        organization: app.organization,
        category: (app.category || 'Internships') as OpportunityRecord['category'],
        classification: 'Tracked',
        summary: '',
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
        officialUrl: app.officialUrl || 'https://maukaloop.in',
        sourceType: 'Official source',
        sourceName: app.organization,
        lastChecked: referenceDateKey,
        status: 'published',
        createdBy: 'system',
      };

    const intel = evaluateCanonicalDeadlineIntelligence({
      opportunity: syntheticOpp,
      trackedApplication: app,
      referenceDateKey,
    });

    if (intel.isExtended) {
      extendedOrChanged.push(intel);
      whatNeedsAttention.push({
        id: `attn-ext-${app.opportunityId}`,
        kind: 'deadline_changed_or_extended',
        urgencyBadge: 'Critical',
        title: `Deadline Extended: ${syntheticOpp.title}`,
        subtitle: `Extended to ${formatHumanCalendarDate(intel.normalizedDateKey!)} (${intel.countdownLabel}).`,
        opportunityId: app.opportunityId,
        actionLabel: 'Inspect extension',
        targetWorkspace: 'discover',
      });
    }

    if (intel.state === 'expired') {
      // Only unsubmitted applications with expired deadlines go into expiredOpportunityDeadlines
      if (
        app.stage === 'Saved' ||
        app.stage === 'Interested' ||
        app.stage === 'Preparing'
      ) {
        expiredOpportunityDeadlines.push(intel);
      }
      continue;
    }

    if (intel.daysRemaining !== null && intel.daysRemaining >= 0) {
      if (intel.daysRemaining <= 2) {
        closingTodayOr48h.push(intel);
        if (
          app.stage === 'Saved' ||
          app.stage === 'Interested' ||
          app.stage === 'Preparing'
        ) {
          whatNeedsAttention.push({
            id: `attn-crit-${app.opportunityId}`,
            kind: 'closing_today_or_48h',
            urgencyBadge: 'Critical',
            title: `${intel.countdownLabel}: ${syntheticOpp.title}`,
            subtitle: `Your tracked application is still in "${app.stage}" and closes ${intel.istDisplayLabel}.`,
            opportunityId: app.opportunityId,
            actionLabel: 'Complete application',
            targetWorkspace: 'discover',
          });
        }
      } else if (intel.daysRemaining <= 7) {
        closingWithin7d.push(intel);
        if (
          app.stage === 'Saved' ||
          app.stage === 'Interested' ||
          app.stage === 'Preparing'
        ) {
          whatNeedsAttention.push({
            id: `attn-7d-${app.opportunityId}`,
            kind: 'approaching_saved_deadline',
            urgencyBadge: 'High',
            title: `Closes in ${intel.daysRemaining}d: ${syntheticOpp.title}`,
            subtitle: `${syntheticOpp.organization} · Current stage: ${app.stage}.`,
            opportunityId: app.opportunityId,
            actionLabel: 'Prepare submission',
            targetWorkspace: 'discover',
          });
        }
      } else if (intel.daysRemaining <= 14) {
        approachingWithin14d.push(intel);
      }
    }
  }

  // Sort attention items by urgency (Critical > High > Normal)
  const badgeRank = { Critical: 3, High: 2, Normal: 1 };
  whatNeedsAttention.sort(
    (a, b) => badgeRank[b.urgencyBadge] - badgeRank[a.urgencyBadge]
  );

  return {
    whatNeedsAttention: whatNeedsAttention.slice(0, 6),
    groupedDeadlines: {
      closingTodayOr48h,
      closingWithin7d,
      approachingWithin14d,
      extendedOrChanged,
      expiredOpportunityDeadlines,
    },
    overdueStudentTasks,
  };
}

// ============================================================================
// 5. PERSONALIZED DIGEST GENERATION & OUTBOX INTEGRATION (SECTION 7)
// ============================================================================

export type DigestCadencePreference =
  | 'Daily'
  | 'Weekly'
  | 'Closing Soon Only'
  | 'Paused';

export interface DigestSectionEntry {
  id: string;
  section:
    | 'upcoming_deadlines'
    | 'deadline_changes'
    | 'new_relevant_opportunities'
    | 'pending_followups'
    | 'preparation_tasks';
  title: string;
  organization: string;
  summaryLine: string;
  deadlineOrDateLabel: string;
  deepLinkPath: string;
  opportunityId?: string;
}

export interface PersonalizedDigestPayload {
  digestId: string;
  idempotencyKey: string;
  studentUid: string;
  studentEmail: string | null;
  cadence: DigestCadencePreference;
  isDisabled: boolean;
  windowLabel: string;
  generatedAtIso: string;
  totalEntriesCount: number;
  sections: {
    upcomingDeadlines: DigestSectionEntry[];
    deadlineChanges: DigestSectionEntry[];
    newRelevantOpportunities: DigestSectionEntry[];
    pendingFollowUps: DigestSectionEntry[];
    preparationTasks: DigestSectionEntry[];
  };
  deliveryReadiness: {
    inAppDigestReady: true;
    emailOutboxQueued: boolean;
    emailDeliveryStatus:
      | 'disabled_by_user'
      | 'queued_awaiting_provider_credentials'
      | 'sent_via_provider'
      | 'deferred_quiet_hours';
    honestCapabilityNotice: string;
  };
}

/**
 * Generates a concise, deduplicated personalized digest for `Daily`, `Weekly`,
 * `Closing Soon Only`, or `Paused` preferences:
 * - Uses only real canonical published records and Prompt 24 hard eligibility evidence.
 * - Strictly excludes stale, unpublished, synthetic/demo, expired, and ineligible records.
 */
export function generatePersonalizedStudentDigest(params: {
  opportunities: (OpportunityRecord & {
    previousDeadline?: string;
    exactDeadlineTimestamp?: string;
  })[];
  profile: StudentProfile;
  applications: TrackedApplication[];
  personalReminders?: PersonalReminder[];
  referenceDateKey?: string;
  nowIso?: string;
}): PersonalizedDigestPayload {
  const {
    opportunities,
    profile,
    applications,
    personalReminders = [],
    referenceDateKey = '2026-11-01',
    nowIso = '2026-11-01T05:00:00.000Z',
  } = params;

  const studentUid = profile.uid || 'guest';
  const cadence: DigestCadencePreference = profile.digestFrequency || 'Weekly';
  const isDisabled = cadence === 'Paused';
  const maxDaysWindow =
    cadence === 'Daily' ? 14 : cadence === 'Weekly' ? 7 : 7;

  const idempotencyKey = `digest::${studentUid}::${cadence.toLowerCase().replace(/\s+/g, '_')}::${referenceDateKey}`;

  if (isDisabled) {
    return {
      digestId: `dig_${studentUid}_${referenceDateKey}`,
      idempotencyKey,
      studentUid,
      studentEmail: profile.email || null,
      cadence,
      isDisabled: true,
      windowLabel: 'Digest paused by user preference',
      generatedAtIso: nowIso,
      totalEntriesCount: 0,
      sections: {
        upcomingDeadlines: [],
        deadlineChanges: [],
        newRelevantOpportunities: [],
        pendingFollowUps: [],
        preparationTasks: [],
      },
      deliveryReadiness: {
        inAppDigestReady: true,
        emailOutboxQueued: false,
        emailDeliveryStatus: 'disabled_by_user',
        honestCapabilityNotice:
          'Automated digests are currently paused in your Notification Settings.',
      },
    };
  }

  const hiddenSet = new Set(profile.hiddenOpportunityIds || []);
  const seenEntryIds = new Set<string>();

  const upcomingDeadlines: DigestSectionEntry[] = [];
  const deadlineChanges: DigestSectionEntry[] = [];
  const newRelevantOpportunities: DigestSectionEntry[] = [];
  const pendingFollowUps: DigestSectionEntry[] = [];
  const preparationTasks: DigestSectionEntry[] = [];

  const oppMap = new Map<string, OpportunityRecord & { previousDeadline?: string }>();
  for (const opp of opportunities) {
    if (opp && opp.id) oppMap.set(opp.id, opp);
  }

  const trackedOppIds = new Set<string>();

  // 1. Tracked applications: upcoming deadlines, deadline changes, pending follow-ups, prep tasks
  for (const app of applications) {
    if (!app || !app.opportunityId) continue;
    trackedOppIds.add(app.opportunityId);
    if (
      app.stage === 'Withdrawn' ||
      app.stage === 'Rejected' ||
      app.stage === 'Selected' ||
      hiddenSet.has(app.opportunityId)
    ) {
      continue;
    }

    const opp = oppMap.get(app.opportunityId);
    if (opp && (opp.status !== 'published' || opp.isDemoData)) continue;

    const targetOpp: OpportunityRecord & { previousDeadline?: string } =
      opp || {
        id: app.opportunityId,
        title: app.opportunityTitle,
        organization: app.organization,
        category: (app.category || 'Internships') as OpportunityRecord['category'],
        classification: 'Tracked',
        summary: '',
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
        officialUrl: app.officialUrl || 'https://maukaloop.in',
        sourceType: 'Official source',
        sourceName: app.organization,
        lastChecked: referenceDateKey,
        status: 'published',
        createdBy: 'system',
      };

    const intel = evaluateCanonicalDeadlineIntelligence({
      opportunity: targetOpp,
      trackedApplication: app,
      referenceDateKey,
    });

    if (intel.isExtended && !seenEntryIds.has(`chg-${targetOpp.id}`)) {
      seenEntryIds.add(`chg-${targetOpp.id}`);
      deadlineChanges.push({
        id: `dig-chg-${targetOpp.id}`,
        section: 'deadline_changes',
        title: targetOpp.title,
        organization: targetOpp.organization,
        summaryLine: `Official deadline extended to ${formatHumanCalendarDate(intel.normalizedDateKey!)} (${intel.countdownLabel}).`,
        deadlineOrDateLabel: intel.istDisplayLabel,
        deepLinkPath: `/?tab=discover&opportunityId=${encodeURIComponent(targetOpp.id)}`,
        opportunityId: targetOpp.id,
      });
    }

    if (
      intel.daysRemaining !== null &&
      intel.daysRemaining >= 0 &&
      intel.daysRemaining <= maxDaysWindow &&
      (app.stage === 'Saved' ||
        app.stage === 'Interested' ||
        app.stage === 'Preparing') &&
      !seenEntryIds.has(`dl-${targetOpp.id}`)
    ) {
      seenEntryIds.add(`dl-${targetOpp.id}`);
      upcomingDeadlines.push({
        id: `dig-dl-${targetOpp.id}`,
        section: 'upcoming_deadlines',
        title: targetOpp.title,
        organization: targetOpp.organization,
        summaryLine: `Tracked (${app.stage}) — closes in ${intel.daysRemaining} day(s).`,
        deadlineOrDateLabel: intel.istDisplayLabel,
        deepLinkPath: `/?tab=discover&opportunityId=${encodeURIComponent(targetOpp.id)}`,
        opportunityId: targetOpp.id,
      });
    }

    if (app.nextFollowUpDate && !seenEntryIds.has(`fup-${app.id}`)) {
      const fDiff = computeCalendarDaysDifference(
        app.nextFollowUpDate,
        referenceDateKey
      );
      if (fDiff !== null && fDiff <= maxDaysWindow) {
        seenEntryIds.add(`fup-${app.id}`);
        pendingFollowUps.push({
          id: `dig-fup-${app.id}`,
          section: 'pending_followups',
          title: app.opportunityTitle,
          organization: app.organization,
          summaryLine:
            fDiff < 0
              ? `Follow-up overdue by ${Math.abs(fDiff)} day(s) (${app.stage}).`
              : fDiff === 0
                ? `Follow-up due today (${app.stage}).`
                : `Scheduled follow-up in ${fDiff} day(s).`,
          deadlineOrDateLabel: formatHumanCalendarDate(app.nextFollowUpDate),
          deepLinkPath: `/?tab=tracker&subTab=applications`,
          opportunityId: app.opportunityId,
        });
      }
    }
  }

  // 2. Personal preparation tasks
  for (const rem of personalReminders) {
    if (rem.completed) continue;
    const rDiff = computeCalendarDaysDifference(
      rem.reminderDate,
      referenceDateKey
    );
    if (rDiff !== null && rDiff <= maxDaysWindow && !seenEntryIds.has(`rem-${rem.id}`)) {
      seenEntryIds.add(`rem-${rem.id}`);
      preparationTasks.push({
        id: `dig-task-${rem.id}`,
        section: 'preparation_tasks',
        title: rem.title,
        organization: rem.organization || 'Personal Reminder',
        summaryLine: `${rem.reminderType} (${
          rDiff < 0
            ? `${Math.abs(rDiff)}d overdue`
            : rDiff === 0
              ? 'Due today'
              : `In ${rDiff}d`
        })`,
        deadlineOrDateLabel: formatHumanCalendarDate(rem.reminderDate),
        deepLinkPath: `/?tab=tracker&subTab=reminders`,
        opportunityId: rem.opportunityId,
      });
    }
  }

  // 3. New relevant opportunities (only for Daily and Weekly cadences; excluded if stale/unpublished/synthetic/ineligible)
  if (cadence === 'Daily' || cadence === 'Weekly') {
    for (const opp of opportunities) {
      if (!opp || opp.status !== 'published' || opp.isDemoData) continue;
      if (hiddenSet.has(opp.id) || trackedOppIds.has(opp.id)) continue;

      const dlIntel = evaluateCanonicalDeadlineIntelligence({
        opportunity: opp,
        referenceDateKey,
      });
      if (
        dlIntel.state === 'expired' ||
        dlIntel.state === 'unknown' ||
        dlIntel.freshnessStatusLabel === 'Stale' ||
        dlIntel.freshnessStatusLabel === 'Source unavailable' ||
        dlIntel.freshnessStatusLabel === 'Manual review required'
      ) {
        continue;
      }

      const hardElig = evaluateHardOpportunityEligibility(opp, profile);
      if (hardElig.outcome !== 'eligible') continue;

      const relEval = evaluateOpportunityRelevanceAndExplanation({
        opp,
        profile,
        eligibilityResult: hardElig,
      });

      if (relEval.relevanceScore >= 55 && !seenEntryIds.has(`new-${opp.id}`)) {
        seenEntryIds.add(`new-${opp.id}`);
        newRelevantOpportunities.push({
          id: `dig-new-${opp.id}`,
          section: 'new_relevant_opportunities',
          title: opp.title,
          organization: opp.organization,
          summaryLine:
            relEval.matchingReasons[0] ||
            'Confirmed eligible match for your Student Passport.',
          deadlineOrDateLabel: dlIntel.istDisplayLabel,
          deepLinkPath: `/?tab=discover&opportunityId=${encodeURIComponent(opp.id)}`,
          opportunityId: opp.id,
        });
      }
    }
  }

  const cappedNewRelevant = newRelevantOpportunities.slice(0, 4);
  const totalEntriesCount =
    upcomingDeadlines.length +
    deadlineChanges.length +
    cappedNewRelevant.length +
    pendingFollowUps.length +
    preparationTasks.length;

  return {
    digestId: `dig_${studentUid}_${referenceDateKey}`,
    idempotencyKey,
    studentUid,
    studentEmail: profile.email || null,
    cadence,
    isDisabled: false,
    windowLabel:
      cadence === 'Daily'
        ? 'Daily Deadline & Opportunity Digest (Next 14 Days)'
        : cadence === 'Weekly'
          ? 'Weekly Deadline & Opportunity Digest (Next 7 Days)'
          : 'Closing Soon Alert Summary (≤ 7 Days)',
    generatedAtIso: nowIso,
    totalEntriesCount,
    sections: {
      upcomingDeadlines,
      deadlineChanges,
      newRelevantOpportunities: cappedNewRelevant,
      pendingFollowUps,
      preparationTasks,
    },
    deliveryReadiness: {
      inAppDigestReady: true,
      emailOutboxQueued: false,
      emailDeliveryStatus: 'queued_awaiting_provider_credentials',
      honestCapabilityNotice:
        'In-app digest is active now. Email digest is queued in the transactional outbox; external email delivery requires a configured Resend or SendGrid API key.',
    },
  };
}

/**
 * Enqueues a generated student digest into the existing transactional notification outbox
 * (`enqueueTransactionalNotification`) idempotently without claiming external email delivery
 * succeeded unless a provider is configured and confirms acceptance.
 */
export function enqueueStudentDigestToOutbox(params: {
  digest: PersonalizedDigestPayload;
  profile: StudentProfile;
  currentTimeHhMm?: string;
  nowIso?: string;
  customEnv?: Record<string, string | undefined>;
}): {
  queued: boolean;
  deduplicated: boolean;
  outboxRecord: NotificationOutboxRecord | null;
  honestStatusLabel: string;
} {
  const { digest, profile, currentTimeHhMm, nowIso, customEnv } = params;
  if (digest.isDisabled || digest.totalEntriesCount === 0) {
    return {
      queued: false,
      deduplicated: false,
      outboxRecord: null,
      honestStatusLabel: digest.isDisabled
        ? 'Digest paused by user preference'
        : 'No actionable items to enqueue for this digest window',
    };
  }

  const recipientEmail = (
    digest.studentEmail ||
    profile.email ||
    'student@maukaloop.local'
  ).trim();

  const quietHours = parseQuietHoursFromProfile(profile);
  const enq = enqueueTransactionalNotification({
    idempotencyKey: digest.idempotencyKey,
    templateType: 'deadline_reminder_student',
    recipientUid: digest.studentUid === 'guest' ? null : digest.studentUid,
    recipientEmail,
    variables: {
      displayName: profile.displayName || 'Student',
      opportunityTitle: `${digest.cadence} Digest (${digest.totalEntriesCount} item(s))`,
      organizationName: 'MaukaLoop Deadline Intelligence',
      daysRemaining: `${digest.sections.upcomingDeadlines.length} upcoming deadline(s)`,
      deadlineDate: digest.windowLabel,
      applicationUrl: 'https://maukaloop.in/?tab=dashboard',
    },
    preferences: {
      emailNotificationsEnabled: true,
      deadlineRemindersEnabled: true,
      trackerAlertsEnabled: true,
      organizationUpdatesEnabled: true,
      securityAndAccountAlertsEnabled: true,
      quietHours: {
        enabled: quietHours.enabled,
        startTime: quietHours.startTime,
        endTime: quietHours.endTime,
      },
    },
    currentTimeHhMm,
    nowIso,
    customEnv,
  });

  const honestStatusLabel =
    enq.record.status === 'deferred_quiet_hours'
      ? `Queued in outbox — deferred until Quiet Hours (${quietHours.startTime}–${quietHours.endTime} IST) end`
      : enq.record.providerReadinessNote.includes('awaiting credentials')
        ? 'Queued in transactional outbox (awaiting external email provider credentials — not marked sent)'
        : `Queued for delivery (${enq.record.status})`;

  return {
    queued: enq.enqueued,
    deduplicated: enq.deduplicated,
    outboxRecord: enq.record,
    honestStatusLabel,
  };
}

// ============================================================================
// 6. GUEST-TO-ACCOUNT RECONCILIATION, LIFECYCLE EVENTS & HONEST CAPABILITIES (SECTIONS 8 & 9)
// ============================================================================

/**
 * Safely reconciles guest-mode local scheduled reminders and notification read/dismiss states
 * into an authenticated student's account upon sign-in without losing snoozed/dismissed states
 * or leaking records across different authenticated accounts.
 */
export function reconcileGuestRemindersAndNotifications(params: {
  guestScheduledReminders: ScheduledOpportunityReminder[];
  cloudScheduledReminders: ScheduledOpportunityReminder[];
  guestNotificationState: Record<
    string,
    { isRead?: boolean; readAtIso?: string | null; isDismissed?: boolean; dismissedAtIso?: string | null }
  >;
  cloudNotificationState: Record<
    string,
    { isRead?: boolean; readAtIso?: string | null; isDismissed?: boolean; dismissedAtIso?: string | null }
  >;
  authenticatedUid: string;
}): {
  mergedReminders: ScheduledOpportunityReminder[];
  mergedNotificationState: Record<
    string,
    { isRead?: boolean; readAtIso?: string | null; isDismissed?: boolean; dismissedAtIso?: string | null }
  >;
} {
  const {
    guestScheduledReminders,
    cloudScheduledReminders,
    guestNotificationState,
    cloudNotificationState,
    authenticatedUid,
  } = params;

  const remByKey = new Map<string, ScheduledOpportunityReminder>();

  // 1. Seed cloud reminders owned by authenticatedUid
  for (const crem of cloudScheduledReminders) {
    if (crem.studentUid !== authenticatedUid) continue;
    remByKey.set(crem.idempotencyKey, crem);
  }

  // 2. Reconcile guest reminders (or same-user local reminders) re-keyed to authenticatedUid
  for (const grem of guestScheduledReminders) {
    if (grem.studentUid !== 'guest' && grem.studentUid !== authenticatedUid) {
      continue; // Never leak another authenticated student's local reminders!
    }
    const migratedKey = buildReminderIdempotencyKey({
      studentUid: authenticatedUid,
      opportunityId: grem.opportunityId,
      cycleYear: grem.cycleYear,
      deadlineVersion: grem.deadlineVersion,
      offsetKey: grem.offsetKey,
      customDateKey:
        grem.offsetKey === 'custom' ? grem.scheduledDateKey : undefined,
    });

    const existingCloud = remByKey.get(migratedKey);
    if (!existingCloud) {
      remByKey.set(migratedKey, {
        ...grem,
        studentUid: authenticatedUid,
        idempotencyKey: migratedKey,
      });
    } else if (grem.updatedAtIso > existingCloud.updatedAtIso) {
      remByKey.set(migratedKey, {
        ...existingCloud,
        ...grem,
        studentUid: authenticatedUid,
        idempotencyKey: migratedKey,
      });
    }
  }

  // 3. Reconcile notification read/dismiss state
  const mergedNotificationState: Record<
    string,
    { isRead?: boolean; readAtIso?: string | null; isDismissed?: boolean; dismissedAtIso?: string | null }
  > = { ...cloudNotificationState };

  for (const [rawKey, state] of Object.entries(guestNotificationState)) {
    const migratedKey = rawKey.replace('::guest::', `::${authenticatedUid}::`);
    const existing = mergedNotificationState[migratedKey];
    mergedNotificationState[migratedKey] = {
      isRead: Boolean(existing?.isRead || state.isRead),
      readAtIso: existing?.readAtIso || state.readAtIso || null,
      isDismissed: Boolean(existing?.isDismissed || state.isDismissed),
      dismissedAtIso: existing?.dismissedAtIso || state.dismissedAtIso || null,
    };
  }

  return {
    mergedReminders: Array.from(remByKey.values()),
    mergedNotificationState,
  };
}

/**
 * Handles lifecycle events for:
 * - `application_stage_changed`: cancels pending submission-deadline reminders when a student
 *   submits (`Applied`), withdraws (`Withdrawn`), or is rejected (`Rejected`).
 * - `opportunity_expired`: marks any unsent scheduled reminders for that opportunity as superseded.
 * - `account_deleted`: purges all student reminders and notification states for that UID.
 */
export function handleDeadlineLifecycleEvent(params: {
  event:
    | {
        type: 'application_stage_changed';
        studentUid: string;
        opportunityId: string;
        newStage: ApplicationStage;
      }
    | {
        type: 'opportunity_expired';
        opportunityId: string;
      }
    | {
        type: 'account_deleted';
        studentUid: string;
      };
  scheduledReminders: ScheduledOpportunityReminder[];
  personalReminders: PersonalReminder[];
  nowIso?: string;
}): {
  scheduledReminders: ScheduledOpportunityReminder[];
  personalReminders: PersonalReminder[];
  affectedCount: number;
} {
  const {
    event,
    scheduledReminders,
    personalReminders,
    nowIso = new Date().toISOString(),
  } = params;

  if (event.type === 'account_deleted') {
    const nextSched = scheduledReminders.filter(
      (r) => r.studentUid !== event.studentUid
    );
    const nextPersonal = personalReminders.filter(
      (r) => r.userId !== event.studentUid
    );
    return {
      scheduledReminders: nextSched,
      personalReminders: nextPersonal,
      affectedCount:
        scheduledReminders.length -
        nextSched.length +
        (personalReminders.length - nextPersonal.length),
    };
  }

  if (event.type === 'opportunity_expired') {
    let affected = 0;
    const nextSched = scheduledReminders.map((r) => {
      if (
        r.opportunityId === event.opportunityId &&
        (r.status === 'scheduled' || r.status === 'snoozed')
      ) {
        affected++;
        return {
          ...r,
          status: 'superseded_by_deadline_change' as const,
          enabled: false,
          updatedAtIso: nowIso,
        };
      }
      return r;
    });
    return {
      scheduledReminders: nextSched,
      personalReminders,
      affectedCount: affected,
    };
  }

  // application_stage_changed
  const terminalOrSubmittedStages: ApplicationStage[] = [
    'Applied',
    'Assessment',
    'Interview',
    'Selected',
    'Rejected',
    'Withdrawn',
  ];
  if (!terminalOrSubmittedStages.includes(event.newStage)) {
    return {
      scheduledReminders,
      personalReminders,
      affectedCount: 0,
    };
  }

  let affected = 0;
  const nextSched = scheduledReminders.map((r) => {
    if (
      r.studentUid === event.studentUid &&
      r.opportunityId === event.opportunityId &&
      (r.status === 'scheduled' || r.status === 'snoozed')
    ) {
      affected++;
      return {
        ...r,
        status: 'cancelled_stage_terminal' as const,
        enabled: false,
        updatedAtIso: nowIso,
      };
    }
    return r;
  });

  return {
    scheduledReminders: nextSched,
    personalReminders,
    affectedCount: affected,
  };
}

export interface HonestDeliveryChannelReport {
  channel: 'in_app' | 'browser_notifications' | 'email_digests' | 'sms_whatsapp_mobile_push';
  label: string;
  operationalStatus:
    | 'operational_now'
    | 'permission_gated_browser'
    | 'queued_in_outbox_awaiting_provider'
    | 'reserved_for_prompt_27';
  badgeLabel: string;
  description: string;
}

/**
 * Returns the truthful delivery capability matrix required by Section 9 of Prompt 25.
 * Never claims email/SMS/push is "sent" without actual provider confirmation.
 */
export function getHonestDeliveryCapabilitiesReport(params?: {
  browserSupported?: boolean;
  browserPermission?: NotificationPermission | 'unsupported';
  emailProviderConfigured?: boolean;
}): HonestDeliveryChannelReport[] {
  const perm = params?.browserPermission || 'default';
  const emailConfigured = Boolean(params?.emailProviderConfigured);

  return [
    {
      channel: 'in_app',
      label: 'In-App Notification Center & Deadline Attention Feed',
      operationalStatus: 'operational_now',
      badgeLabel: 'Active & Operational',
      description:
        'Full real-time priority feed, unread bell counter, category tabs, snooze/dismiss controls, and deep links across Dashboard, Tracker, and Calendar.',
    },
    {
      channel: 'browser_notifications',
      label: 'Browser Desktop / Web Notifications',
      operationalStatus: 'permission_gated_browser',
      badgeLabel:
        perm === 'granted'
          ? 'Permitted in Browser'
          : perm === 'denied'
            ? 'Blocked by Browser Permission'
            : perm === 'unsupported'
              ? 'Unsupported in Environment'
              : 'Opt-In Permission Required',
      description:
        'Uses the standard Web Notification API only when explicitly permitted by the student and outside Quiet Hours.',
    },
    {
      channel: 'email_digests',
      label: 'Email Digests & Transactional Deadline Alerts',
      operationalStatus: 'queued_in_outbox_awaiting_provider',
      badgeLabel: emailConfigured
        ? 'Provider Configured'
        : 'Outbox Queued — Awaiting Provider Credentials',
      description:
        'Digests and critical alerts are deterministically generated and enqueued in the transactional outbox. Never marked "sent" unless a configured email provider (Resend/SendGrid) confirms delivery.',
    },
    {
      channel: 'sms_whatsapp_mobile_push',
      label: 'SMS, WhatsApp & Native Mobile Push',
      operationalStatus: 'reserved_for_prompt_27',
      badgeLabel: 'Reserved for Prompt 27',
      description:
        'External SMS, WhatsApp, and FCM mobile push provider infrastructure is intentionally not claimed in this milestone and is reserved for Prompt 27.',
    },
  ];
}
