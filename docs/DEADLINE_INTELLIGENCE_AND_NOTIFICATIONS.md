# MaukaLoop — Deadline Intelligence & Personalized Notification Engine (Prompt 25)

**Product Promise:** *"Never find out too late."*

This document describes MaukaLoop's canonical deadline intelligence, personalized reminder scheduling, explainable notification prioritization, Notification Center UI, personalized digests, and student-scoped database & Row-Level Security (RLS) architecture.

---

## 1. Canonical Deadline Intelligence (`evaluateCanonicalDeadlineIntelligence`)

Located in `/lib/tracker/deadline-notification-engine.ts` (re-exported via `/lib/tracker/tracker-calendar-engine.ts`), the canonical deadline evaluator processes verified opportunity records alongside Prompt 23 freshness/quality signals:

- **Supported Lifecycle Milestones**:
  - Application opening date (`openingDate`)
  - Application closing deadline (`deadline`)
  - Registration, submission, assessment (`assessmentDate`), interview (`interviewDate`), results (`resultsDate`), and student follow-up dates (`nextFollowUpDate`) when explicitly provided.
- **Precision & Timezone Semantics**:
  - Distinguishes `date_only` (`YYYY-MM-DD`, interpreted as `23:59 IST` on that calendar date), `exact_timestamp` (ISO-8601 timestamp with explicit timezone offset, formatted to IST `+05:30`), `rolling`, and `unspecified`.
  - Calendar-day calculations (`calendarDaysRemaining`) use UTC midnight anchors of IST calendar dates (`YYYY-MM-DD`) to prevent timezone off-by-one errors across midnight boundaries.
- **Canonical Deadline States**:
  - `upcoming`: Confirmed deadline > 14 calendar days away.
  - `approaching`: Confirmed deadline 4–14 calendar days away.
  - `closing_soon`: Confirmed deadline 1–3 calendar days away.
  - `today`: Confirmed deadline is today (`0` calendar days remaining) and not yet past the exact cutoff timestamp.
  - `extended`: Confirmed future deadline where `previousDeadline` is present and distinct from the current deadline.
  - `expired`: Confirmed deadline has passed.
  - `rolling`: Applications reviewed on a rolling basis.
  - `unknown`: Unspecified or unverified deadline.
- **Strict Truthfulness Guardrail**:
  - MaukaLoop **never** invents a deadline and **never** assumes an unspecified/unknown deadline means applications are open (`isApplicationsOpen: false` when unspecified).

---

## 2. Personalized Reminder Schedules (`generateDeterministicOpportunityReminders`)

Students can configure selectable reminder offsets for saved, tracked, followed, and eligible opportunities:

- **Selectable Offsets**:
  - `14d` (14 days before)
  - `7d` (7 days before)
  - `3d` (3 days before)
  - `1d` (1 day before)
  - `0d` (Deadline day)
  - `custom` (Custom date & IST time)
- **Deterministic Idempotency Key**:
  ```text
  rem_sched::<studentUid>::<opportunityId>::<cycleYear>::<deadlineVersion>::<offsetKey>
  ```
- **Individual Student Controls**:
  - Enable / Disable (`toggleScheduledReminderEnabled`)
  - Snooze (`snoozeScheduledReminder`)
  - Reschedule (`rescheduleScheduledReminder`)
  - Dismiss (`dismissScheduledReminder`)
- **Deadline Change Reconciliation (`reconcileRemindersOnDeadlineChange`)**:
  - When an opportunity's deadline changes (e.g., extended or corrected), obsolete scheduled reminders tied to the old `deadlineVersion` are marked `superseded`, and only future offsets for the new `deadlineVersion` are generated.
  - Reminders whose target date/time has already passed are never generated or sent as if the deadline were still upcoming.

---

## 3. Intelligent Notification Prioritization & Anti-Spam Consolidation (`buildPrioritizedStudentNotifications`)

Every notification generated for a student carries an explainable priority level and reason:

| Priority | Trigger Criteria |
| --- | --- |
| `critical` | Confirmed deadline is today or tomorrow (`<= 1` day) for a saved/tracked opportunity, a tracked opportunity's deadline changed, or an interview/assessment round is today/tomorrow. |
| `high` | Approaching deadline (`2–7` days) for a saved/tracked opportunity, or a personal reminder / follow-up is due today or overdue. |
| `normal` | Newly verified opportunity where Prompt 24 hard eligibility (`evaluateHardOpportunityEligibility`) is `eligible`, or an upcoming preparation milestone. |
| `informational` | Digest summaries and non-urgent updates. |

### Eligibility & Anti-Spam Guardrails
- **Hard Eligibility Enforcement**: Uses Prompt 24's `evaluateHardOpportunityEligibility`. Opportunities with `potential_mismatch` are never recommended as relevant new alerts, and opportunities with `more_information_needed` or `not_evaluated` are never labeled "eligible".
- **Student Exclusion Controls**: Never generates alerts for hidden opportunities (`hiddenOpportunityIds`), `Withdrawn` or `Rejected` tracker stages, unpublished/archived listings, or muted recurring programs.
- **Quiet Hours (`isTimestampWithinQuietHours`)**: Supports both overnight (`22:00 - 08:00 IST`) and same-day quiet windows. Alerts generated during quiet hours remain accessible in the in-app Notification Center with `deferredByQuietHours: true` so external push/browser alerts are deferred until the quiet window ends.

---

## 4. Notification Center & Honest Delivery Capabilities

- **Notification Center Drawer (`/components/NotificationCenterDrawer.tsx`)**:
  - Accessible from the header Notification Bell with live unread count badge.
  - Views: `All`, `Unread`, `Deadlines`, `Applications`, `Updates`.
  - Supports individual mark read/unread, dismiss, bulk "Mark all read", deep links to the Opportunity Detail Drawer (`/?opp=<id>`) or Tracker/Calendar workspaces, and an interactive Digest Preview & Outbox Queue panel.
- **Dashboard & Tracker "What Needs Attention?" Summary (`buildDeadlineAttentionSummary`)**:
  - Surfaces closing-today/soon opportunities, upcoming assessments/interviews, deadline extensions, and **explicitly separates** overdue personal student tasks (`overdueTasks`) from expired opportunity deadlines (`expiredOpportunities`).
- **Honest Delivery Status**:
  - **In-App Notification Center**: Active and persisted locally + in Supabase (`public.student_notifications`).
  - **Browser Notifications**: Opt-in for active browser sessions when permission is granted.
  - **Email / Digest Outbox**: Enqueued via `enqueueTransactionalNotification` with status `queued`. Never claims an email was `sent` unless an external SMTP/API provider confirms delivery.

---

## 5. Database Schema & Row-Level Security (Migration `0016`)

Migration `/supabase/migrations/0016_deadline_intelligence_and_notifications.sql`:
1. Additively extends `public.application_reminders` with `offset_key`, `cycle_year`, `deadline_version`, `idempotency_key`, `enabled`, `snoozed_until`, `dismissed_at`, and `superseded_by_deadline`.
2. Additively extends `public.user_notification_preferences` with `default_reminder_offsets`, `application_milestone_alerts`, and `deadline_change_alerts`.
3. Creates `public.student_notifications` (table #53) with `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` using `public.app_current_firebase_uid()` so students can only read, insert, update, or delete their own notifications.
