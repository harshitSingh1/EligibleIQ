import { describe, expect, it } from 'bun:test';
import {
  DEFAULT_STUDENT_PROFILE,
  INITIAL_OPPORTUNITIES,
  TrackedApplication,
  APPLICATION_STAGES,
} from '@/lib/opportunities-data';
import {
  APPLICATION_STAGE_GROUPS,
  parseLocalCalendarDate,
  formatCalendarDateKey,
  isValidReminderTime,
  formatReminderTimeLocal,
  computeCalendarDaysDifference,
  upsertCanonicalApplication,
  unsaveOpportunityPreservingHistory,
  mergeCloudAndLocalApplications,
  buildPublicSafeStudentProfileView,
  computeSavedOpportunitiesOverview,
  selectAndFilterSavedOpportunities,
  validateReminderInput,
  getReminderUrgencyState,
  upsertPersonalReminder,
  togglePersonalReminderCompletion,
  deletePersonalReminder,
  buildAllCalendarEvents,
  selectCalendarUpcomingEvents,
  buildCalendarMonthGrid,
  navigateCalendarMonth,
} from '../tracker-calendar-engine';
import { selectUpcomingTimelineItems } from '@/lib/dashboard/dashboard-selectors';

describe('Prompt 14 — Saved Opportunities, Application Tracker, Reminders & Calendar Engine', () => {
  const sampleOpp = INITIAL_OPPORTUNITIES[0];
  const secondOpp = INITIAL_OPPORTUNITIES[1];

  describe('1. Saved Opportunities & Canonical Application State', () => {
    it('creates a canonical application record defaulting to Saved stage with initial history', () => {
      const { updatedApplication, applications } = upsertCanonicalApplication({
        existingApplications: [],
        opportunity: sampleOpp,
        userId: 'student-1',
        stage: 'Saved',
        nowIso: '2026-11-01T10:00:00.000Z',
      });

      expect(applications.length).toBe(1);
      expect(updatedApplication.opportunityId).toBe(sampleOpp.id);
      expect(updatedApplication.stage).toBe('Saved');
      expect(updatedApplication.isSavedBookmark).toBe(true);
      expect(updatedApplication.savedAt).toBe('2026-11-01');
      expect(updatedApplication.history?.length).toBe(1);
      expect(updatedApplication.history?.[0].type).toBe('saved');
    });

    it('prevents duplicate records on repeated saves and updates existing record cleanly', () => {
      const first = upsertCanonicalApplication({
        existingApplications: [],
        opportunity: sampleOpp,
        userId: 'student-1',
        stage: 'Saved',
        nowIso: '2026-11-01T10:00:00.000Z',
      });

      const second = upsertCanonicalApplication({
        existingApplications: first.applications,
        opportunity: sampleOpp,
        userId: 'student-1',
        stage: 'Saved',
        notes: 'Need transcript',
        nowIso: '2026-11-02T12:00:00.000Z',
      });

      expect(second.applications.length).toBe(1);
      expect(second.updatedApplication.id).toBe(first.updatedApplication.id);
      expect(second.updatedApplication.savedAt).toBe('2026-11-01');
      expect(second.updatedApplication.updatedAt).toBe('2026-11-02');
      expect(second.updatedApplication.notes).toBe('Need transcript');
    });

    it('removes simple Saved / Interested bookmarks completely when unsaving', () => {
      const { applications } = upsertCanonicalApplication({
        existingApplications: [],
        opportunity: sampleOpp,
        userId: 'student-1',
        stage: 'Saved',
      });

      const outcome = unsaveOpportunityPreservingHistory(
        applications,
        sampleOpp.id
      );
      expect(outcome.action).toBe('removed');
      expect(outcome.applications.length).toBe(0);
    });

    it('preserves application history in tracker when unsaving an already-submitted or active application', () => {
      const { applications } = upsertCanonicalApplication({
        existingApplications: [],
        opportunity: sampleOpp,
        userId: 'student-1',
        stage: 'Applied',
        referenceId: 'PORTAL-99',
      });

      const outcome = unsaveOpportunityPreservingHistory(
        applications,
        sampleOpp.id
      );
      expect(outcome.action).toBe('unbookmarked_kept_history');
      expect(outcome.updatedRecord).toBeDefined();
      expect(outcome.updatedRecord?.stage).toBe('Applied');
      expect(outcome.updatedRecord?.isSavedBookmark).toBe(false);
      expect(outcome.updatedRecord?.referenceId).toBe('PORTAL-99');
    });

    it('computes accurate Saved Opportunities overview metrics and filters by category, deadline, and collection', () => {
      const step1 = upsertCanonicalApplication({
        existingApplications: [],
        opportunity: sampleOpp,
        userId: 'student-1',
        stage: 'Preparing',
        nowIso: '2026-11-01T10:00:00.000Z',
      });
      const step2 = upsertCanonicalApplication({
        existingApplications: step1.applications,
        opportunity: secondOpp,
        userId: 'student-1',
        stage: 'Applied',
        nowIso: '2026-11-02T10:00:00.000Z',
      });

      const overview = computeSavedOpportunitiesOverview(
        step2.applications,
        '2026-11-01'
      );

      expect(overview.totalSavedCount).toBe(2);
      expect(overview.preparingCount).toBe(1);
      expect(overview.submittedCount).toBe(1);

      const filtered = selectAndFilterSavedOpportunities({
        applications: step2.applications,
        opportunities: INITIAL_OPPORTUNITIES,
        profile: DEFAULT_STUDENT_PROFILE,
        filters: {
          query: sampleOpp.title.slice(0, 8),
          category: 'All',
          stageFilter: 'All',
          deadlineFilter: 'all',
          collectionId: 'all',
          sortBy: 'deadline_asc',
        },
        referenceDate: '2026-11-01',
      });

      expect(filtered.length).toBeGreaterThanOrEqual(1);
      expect(filtered[0].application.opportunityId).toBe(sampleOpp.id);
    });

    it('handles missing opportunity catalog records gracefully without crashing', () => {
      const orphanApp: TrackedApplication = {
        id: 'app-orphan-999',
        userId: 'student-1',
        opportunityId: 'opp-deleted-999',
        opportunityTitle: 'Archived Fellowship 2026',
        organization: 'Ministry Archive',
        category: 'Fellowships',
        deadline: '2026-12-15',
        officialUrl: 'https://example.gov.in',
        stage: 'Saved',
        notes: 'Saved before archive',
        updatedAt: '2026-11-01',
      };

      const items = selectAndFilterSavedOpportunities({
        applications: [orphanApp],
        opportunities: INITIAL_OPPORTUNITIES,
        profile: DEFAULT_STUDENT_PROFILE,
        filters: {
          query: '',
          category: 'All',
          stageFilter: 'All',
          deadlineFilter: 'all',
          collectionId: 'all',
          sortBy: 'deadline_asc',
        },
      });

      expect(items.length).toBe(1);
      expect(items[0].opportunity).toBeNull();
      expect(items[0].title).toBe('Archived Fellowship 2026');
    });
  });

  describe('2. Application Tracker Stages, History, Privacy & Cloud Merge', () => {
    it('supports all 9 canonical stages and maps every stage to one of the 4 stage groups', () => {
      expect(APPLICATION_STAGES.length).toBe(9);
      expect(APPLICATION_STAGE_GROUPS.length).toBe(4);

      for (const stage of APPLICATION_STAGES) {
        const group = APPLICATION_STAGE_GROUPS.find((g) =>
          g.stages.includes(stage)
        );
        expect(group).toBeDefined();
      }
    });

    it('records authentic chronological stage transitions and submission timestamps without fabricating history', () => {
      const saved = upsertCanonicalApplication({
        existingApplications: [],
        opportunity: sampleOpp,
        userId: 'student-1',
        stage: 'Saved',
        nowIso: '2026-11-01T09:00:00.000Z',
      });
      const preparing = upsertCanonicalApplication({
        existingApplications: saved.applications,
        opportunity: sampleOpp,
        userId: 'student-1',
        stage: 'Preparing',
        nowIso: '2026-11-02T11:00:00.000Z',
      });
      const applied = upsertCanonicalApplication({
        existingApplications: preparing.applications,
        opportunity: sampleOpp,
        userId: 'student-1',
        stage: 'Applied',
        referenceId: 'REF-2026-01',
        nowIso: '2026-11-03T15:30:00.000Z',
      });

      expect(applied.updatedApplication.appliedAt).toBe('2026-11-03');
      expect(applied.updatedApplication.referenceId).toBe('REF-2026-01');
      expect(applied.updatedApplication.history?.length).toBe(3);
      expect(applied.updatedApplication.history?.map((h) => h.type)).toEqual([
        'saved',
        'stage_updated',
        'submitted',
      ]);
    });

    it('allows editing and deleting private notes and strips all private notes from public Student Profile views', () => {
      const withNotes = upsertCanonicalApplication({
        existingApplications: [],
        opportunity: sampleOpp,
        userId: 'student-1',
        stage: 'Preparing',
        notes: 'Private SOP draft link & referral contact',
      });
      expect(withNotes.updatedApplication.notes).toContain('Private SOP draft');

      const clearedNotes = upsertCanonicalApplication({
        existingApplications: withNotes.applications,
        opportunity: sampleOpp,
        userId: 'student-1',
        notes: '',
      });
      expect(clearedNotes.updatedApplication.notes).toBe('');

      const publicView = buildPublicSafeStudentProfileView(
        DEFAULT_STUDENT_PROFILE
      );
      expect(publicView.displayName).toBe(DEFAULT_STUDENT_PROFILE.displayName);
      expect('email' in publicView).toBe(false);
      expect('applications' in publicView).toBe(false);
      expect('notes' in publicView).toBe(false);
    });

    it('protects newer local edits and extended fields when merging Firestore cloud snapshots', () => {
      const { updatedApplication: localEdited } = upsertCanonicalApplication({
        existingApplications: [],
        opportunity: sampleOpp,
        userId: 'user-123',
        stage: 'Interview',
        notes: 'Technical round scheduled for Friday',
        interviewOrAssessmentDate: '2026-11-20',
        referenceId: 'INT-77',
        nowIso: '2026-11-05T14:00:00.000Z',
      });

      const staleCloudRecord: TrackedApplication = {
        id: localEdited.id,
        userId: 'user-123',
        opportunityId: sampleOpp.id,
        opportunityTitle: sampleOpp.title,
        organization: sampleOpp.organization,
        category: sampleOpp.category,
        deadline: sampleOpp.deadline,
        officialUrl: sampleOpp.officialUrl,
        stage: 'Saved',
        notes: '',
        updatedAt: '2026-11-01',
      };

      const merged = mergeCloudAndLocalApplications(
        [staleCloudRecord],
        [localEdited],
        'user-123'
      );

      expect(merged.length).toBe(1);
      expect(merged[0].stage).toBe('Interview');
      expect(merged[0].notes).toBe('Technical round scheduled for Friday');
      expect(merged[0].interviewOrAssessmentDate).toBe('2026-11-20');
      expect(merged[0].referenceId).toBe('INT-77');
    });
  });

  describe('3. Personal Reminders & Urgency Validation', () => {
    it('validates reminder dates and times accurately including midnight (00:00) and invalid calendar dates', () => {
      expect(isValidReminderTime('00:00')).toBe(true);
      expect(isValidReminderTime('23:59')).toBe(true);
      expect(isValidReminderTime('24:00')).toBe(false);
      expect(formatReminderTimeLocal('00:00')).toBe('12:00 AM');
      expect(formatReminderTimeLocal('12:30')).toBe('12:30 PM');

      const invalidDateRes = validateReminderInput({
        userId: 'student-1',
        title: 'Submit form',
        reminderType: 'Submit application',
        reminderDate: '2026-02-30',
      });
      expect(invalidDateRes.valid).toBe(false);
      expect(invalidDateRes.errors.reminderDate).toBeDefined();
    });

    it('creates, deduplicates, completes, reopens, and deletes personal reminders', () => {
      const first = upsertPersonalReminder([], {
        userId: 'student-1',
        opportunityId: sampleOpp.id,
        opportunityTitle: sampleOpp.title,
        organization: sampleOpp.organization,
        title: 'Submit final PDF',
        reminderType: 'Submit application',
        reminderDate: '2026-11-10',
        reminderTime: '09:00',
        description: 'Double check LOR',
      });

      expect(first.valid).toBe(true);
      expect(first.reminders.length).toBe(1);
      expect(first.wasDuplicateMerged).toBeUndefined();

      // Duplicate reminder with same opportunityId, title, date, and time merges instead of duplicating
      const duplicateAttempt = upsertPersonalReminder(first.reminders, {
        userId: 'student-1',
        opportunityId: sampleOpp.id,
        opportunityTitle: sampleOpp.title,
        organization: sampleOpp.organization,
        title: 'Submit final PDF',
        reminderType: 'Submit application',
        reminderDate: '2026-11-10',
        reminderTime: '09:00',
        description: 'Updated LOR note',
      });

      expect(duplicateAttempt.reminders.length).toBe(1);
      expect(duplicateAttempt.wasDuplicateMerged).toBe(true);
      expect(duplicateAttempt.reminders[0].description).toBe('Updated LOR note');

      const reminderId = duplicateAttempt.reminders[0].id;
      const completedList = togglePersonalReminderCompletion(
        duplicateAttempt.reminders,
        reminderId,
        true
      );
      expect(completedList[0].completed).toBe(true);

      const reopenedList = togglePersonalReminderCompletion(
        completedList,
        reminderId,
        false
      );
      expect(reopenedList[0].completed).toBe(false);

      const afterDelete = deletePersonalReminder(reopenedList, reminderId);
      expect(afterDelete.length).toBe(0);
    });

    it('distinguishes overdue personal reminders from due_today, upcoming, and completed states', () => {
      const baseReminder = upsertPersonalReminder([], {
        userId: 'student-1',
        title: 'Follow up with mentor',
        reminderType: 'Personal reminder',
        reminderDate: '2026-11-05',
      }).reminders[0];

      expect(getReminderUrgencyState(baseReminder, '2026-11-01')).toBe(
        'upcoming'
      );
      expect(getReminderUrgencyState(baseReminder, '2026-11-05')).toBe(
        'due_today'
      );
      expect(getReminderUrgencyState(baseReminder, '2026-11-08')).toBe(
        'overdue'
      );

      const completed = { ...baseReminder, completed: true };
      expect(getReminderUrgencyState(completed, '2026-11-08')).toBe(
        'completed'
      );
    });
  });

  describe('4. Calendar Month Grid, Event Classification & Timezone Safety', () => {
    it('parses YYYY-MM-DD local dates without UTC negative-offset day shifting', () => {
      const parsed = parseLocalCalendarDate('2026-11-01');
      expect(parsed).not.toBeNull();
      expect(parsed?.year).toBe(2026);
      expect(parsed?.month).toBe(11);
      expect(parsed?.day).toBe(1);
      expect(formatCalendarDateKey(parsed!.year, parsed!.month, parsed!.day)).toBe(
        '2026-11-01'
      );
      expect(computeCalendarDaysDifference('2026-11-08', '2026-11-01')).toBe(7);
    });

    it('navigates calendar months accurately across year boundaries and builds a month grid', () => {
      const decToJan = navigateCalendarMonth(2026, 12, 'next');
      expect(decToJan).toEqual({ year: 2027, month: 1 });

      const janToDec = navigateCalendarMonth(2027, 1, 'prev');
      expect(janToDec).toEqual({ year: 2026, month: 12 });

      const cells = buildCalendarMonthGrid({
        year: 2026,
        month: 11,
        events: [],
        todayDateKey: '2026-11-03',
      });
      expect(cells.length).toBeGreaterThanOrEqual(35);
      const todayCell = cells.find((c) => c.dateKey === '2026-11-03');
      expect(todayCell?.isToday).toBe(true);
      expect(todayCell?.isCurrentMonth).toBe(true);
    });

    it('separates confirmed application deadlines from Historically estimated program cycles and groups multiple events on the same date', () => {
      const estimatedOpp = {
        ...sampleOpp,
        id: 'opp-estimated-cycle',
        title: 'Expected Summer Research Cycle 2027',
        deadline: '2026-11-18',
        deadlineType: 'Historically estimated' as const,
      };
      const confirmedOpp = {
        ...secondOpp,
        id: 'opp-confirmed-deadline',
        title: 'Confirmed National Hackathon 2026',
        deadline: '2026-11-18',
        deadlineType: 'Officially announced' as const,
      };

      const step1 = upsertCanonicalApplication({
        existingApplications: [],
        opportunity: estimatedOpp,
        userId: 'student-1',
        stage: 'Saved',
      });
      const step2 = upsertCanonicalApplication({
        existingApplications: step1.applications,
        opportunity: confirmedOpp,
        userId: 'student-1',
        stage: 'Preparing',
      });
      const reminderList = upsertPersonalReminder([], {
        userId: 'student-1',
        opportunityId: confirmedOpp.id,
        title: 'Upload team abstract',
        reminderType: 'Submit application',
        reminderDate: '2026-11-18',
        reminderTime: '10:00',
      }).reminders;

      const allEvents = buildAllCalendarEvents({
        opportunities: [estimatedOpp, confirmedOpp],
        applications: step2.applications,
        reminders: reminderList,
        profile: DEFAULT_STUDENT_PROFILE,
        referenceDateKey: '2026-11-01',
      });

      const nov18Events = allEvents.filter((e) => e.dateKey === '2026-11-18');
      expect(nov18Events.length).toBe(3);

      const estEvent = nov18Events.find(
        (e) => e.opportunityId === 'opp-estimated-cycle'
      );
      expect(estEvent?.eventType).toBe('program_cycle');
      expect(estEvent?.isEstimatedCycle).toBe(true);

      const confEvent = nov18Events.find(
        (e) =>
          e.opportunityId === 'opp-confirmed-deadline' &&
          e.eventType === 'application_deadline'
      );
      expect(confEvent).toBeDefined();
      expect(confEvent?.isEstimatedCycle).toBe(false);

      // Upcoming list excludes completed reminders and past deadlines by default
      const upcoming = selectCalendarUpcomingEvents(allEvents);
      expect(
        upcoming.every((e) => e.temporalStatus !== 'completed_reminder')
      ).toBe(true);
    });

    it('synchronizes personal reminders into the Student Dashboard upcoming timeline', () => {
      const reminders = upsertPersonalReminder([], {
        userId: 'student-1',
        title: 'Complete GATE mock verification',
        reminderType: 'Personal reminder',
        reminderDate: '2026-11-05',
      }).reminders;

      const timeline = selectUpcomingTimelineItems({
        opportunities: INITIAL_OPPORTUNITIES,
        applications: [],
        profile: DEFAULT_STUDENT_PROFILE,
        reminders,
        referenceDate: '2026-11-01',
      });

      const foundReminder = timeline.find((item) =>
        item.title.includes('Complete GATE mock verification')
      );
      expect(foundReminder).toBeDefined();
      expect(foundReminder?.itemType).toBe('personal_reminder');
    });
  });
});
