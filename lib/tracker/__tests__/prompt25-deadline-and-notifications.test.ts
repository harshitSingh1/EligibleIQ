import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_STUDENT_PROFILE,
  INITIAL_OPPORTUNITIES,
  OpportunityRecord,
  StudentProfile,
  TrackedApplication,
} from '../../opportunities-data';
import {
  evaluateCanonicalDeadlineIntelligence,
  buildReminderIdempotencyKey,
  generateDeterministicOpportunityReminders,
  reconcileRemindersOnDeadlineChange,
  toggleScheduledReminderEnabled,
  snoozeScheduledReminder,
  rescheduleScheduledReminder,
  dismissScheduledReminder,
  buildPrioritizedStudentNotifications,
  buildDeadlineAttentionSummary,
  generatePersonalizedStudentDigest,
  reconcileGuestRemindersAndNotifications,
  handleDeadlineLifecycleEvent,
  getHonestDeliveryCapabilitiesReport,
  PersonalReminder,
} from '../tracker-calendar-engine';
import { enqueueStudentDigestToOutbox } from '../../backend/notifications/notification-service';
import { isTimeWithinQuietHours } from '../../settings/settings-engine';
import {
  runScheduledWorkerJob,
  resetWorkerStateForTests,
} from '../../backend/workers/freshness-worker';
import {
  processNotificationOutboxItem,
  resetNotificationOutboxForTests,
  listNotificationOutboxRecords,
} from '../../backend/notifications/notification-service';
import {
  closeIsolatedPostgresInstance,
  createIsolatedPostgresInstance,
  applyAllSqlMigrations,
  ProfilesRepository,
  StudentNotificationsRepository,
} from '../../database';

describe('Prompt 25 — Deadline Intelligence & Personalized Notification Engine', () => {
  // ---------------------------------------------------------------------------
  // 1. Date-only and timezone boundaries (IST display without off-by-one errors)
  // ---------------------------------------------------------------------------
  test('1. Date-only deadlines vs exact timestamps preserve calendar days and IST display without off-by-one errors', () => {
    const dateOnlyOpp: OpportunityRecord & {
      assessmentDate?: string;
      interviewDate?: string;
    } = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'opp-date-only-test',
      deadline: '2026-11-05',
      deadlineType: 'Officially announced',
      openingDate: '2026-10-15',
      assessmentDate: '2026-11-12',
      interviewDate: '2026-11-20',
    };

    const evalAtMorning = evaluateCanonicalDeadlineIntelligence({
      opportunity: dateOnlyOpp,
      referenceDateKey: '2026-11-01',
      referenceNowIso: '2026-11-01T08:30:00+05:30',
    });
    const evalAtLateNightUtc = evaluateCanonicalDeadlineIntelligence({
      opportunity: dateOnlyOpp,
      referenceDateKey: '2026-11-01',
      referenceNowIso: '2026-11-01T18:00:00Z', // 23:30 IST on 2026-11-01
    });

    expect(evalAtMorning.isDateOnly).toBe(true);
    expect(evalAtMorning.daysRemaining).toBe(4);
    expect(evalAtLateNightUtc.daysRemaining).toBe(4);
    expect(evalAtMorning.state).toBe('closing_soon');
    expect(evalAtMorning.istDisplayLabel).toContain('Nov 5, 2026');
    expect(evalAtMorning.milestones.some((m) => m.kind === 'opening')).toBe(
      true
    );
    expect(evalAtMorning.milestones.some((m) => m.kind === 'assessment')).toBe(
      true
    );
    expect(evalAtMorning.milestones.some((m) => m.kind === 'interview')).toBe(
      true
    );

    // Exact timestamp deadline in UTC converted to IST
    const exactTimestampOpp: OpportunityRecord & {
      exactDeadlineTimestamp?: string;
      sourceTimezone?: string;
    } = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'opp-exact-ts-test',
      deadline: '2026-11-02T12:30:00Z', // 18:00 IST on 2 Nov 2026
      sourceTimezone: 'UTC',
      deadlineType: 'Officially announced',
    };

    const exactEval = evaluateCanonicalDeadlineIntelligence({
      opportunity: exactTimestampOpp,
      referenceDateKey: '2026-11-01',
      referenceNowIso: '2026-11-01T09:00:00+05:30',
    });
    expect(exactEval.hasExactTimestamp).toBe(true);
    expect(exactEval.state).toBe('closing_soon');
    expect(exactEval.istDisplayLabel).toContain('Nov 2, 2026');
    expect(exactEval.istDisplayLabel).toContain('18:00 IST');
  });

  // ---------------------------------------------------------------------------
  // 2. Rolling and unknown deadlines (never invent a deadline or assume open)
  // ---------------------------------------------------------------------------
  test('2. Rolling and unknown deadlines are explicitly classified and never assumed open when unspecified', () => {
    const rollingOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'opp-rolling-test',
      deadline: 'Rolling',
      deadlineType: 'Rolling applications',
    };
    const rollingEval = evaluateCanonicalDeadlineIntelligence({
      opportunity: rollingOpp,
      referenceDateKey: '2026-11-01',
    });
    expect(rollingEval.state).toBe('rolling');
    expect(rollingEval.daysRemaining).toBeNull();

    const unknownOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'opp-unknown-test',
      deadline: '',
      deadlineType: 'Unknown',
    };
    const unknownEval = evaluateCanonicalDeadlineIntelligence({
      opportunity: unknownOpp,
      referenceDateKey: '2026-11-01',
    });
    expect(unknownEval.state).toBe('unknown');
    // Critical guardrail: never assume an unspecified deadline means applications are open
    expect(unknownEval.isApplicationsOpen).toBe(false);
    expect(unknownEval.hasUncertainty).toBe(true);
  });

  // ---------------------------------------------------------------------------
  // 3. Extended, corrected, and expired deadlines
  // ---------------------------------------------------------------------------
  test('3. Extended and expired deadlines are accurately classified', () => {
    const extendedOpp: OpportunityRecord & { previousDeadline?: string } = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'opp-extended-test',
      previousDeadline: '2026-11-02',
      deadline: '2026-11-12',
      deadlineType: 'Officially announced',
    };
    const extEval = evaluateCanonicalDeadlineIntelligence({
      opportunity: extendedOpp,
      referenceDateKey: '2026-11-01',
    });
    expect(extEval.isExtended).toBe(true);
    expect(extEval.state).toBe('extended');
    expect(extEval.previousDeadlineDateKey).toBe('2026-11-02');
    expect(extEval.daysRemaining).toBe(11);

    const expiredOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'opp-expired-test',
      deadline: '2026-10-25',
      deadlineType: 'Officially announced',
    };
    const expEval = evaluateCanonicalDeadlineIntelligence({
      opportunity: expiredOpp,
      referenceDateKey: '2026-11-01',
    });
    expect(expEval.state).toBe('expired');
    expect(expEval.isApplicationsOpen).toBe(false);
  });

  // ---------------------------------------------------------------------------
  // 4. Duplicate prevention and deterministic idempotency keys
  // ---------------------------------------------------------------------------
  test('4. Reminder generation uses deterministic idempotency keys and never creates duplicates or already-expired reminders', () => {
    const opp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'opp-idemp-test',
      deadline: '2026-11-06', // 5 days from 2026-11-01
      deadlineType: 'Officially announced',
    };

    const keyA = buildReminderIdempotencyKey({
      studentUid: 'student-101',
      opportunityId: opp.id,
      cycleYear: 2026,
      deadlineVersion: 'dlv_1',
      offsetKey: '3d',
    });
    const keyB = buildReminderIdempotencyKey({
      studentUid: 'student-101',
      opportunityId: opp.id,
      cycleYear: 2026,
      deadlineVersion: 'dlv_1',
      offsetKey: '3d',
    });
    expect(keyA).toBe(keyB);

    // Request 14d (already in the past), 7d (already in the past), 3d (future), 1d (future), 0d (future)
    const firstRun = generateDeterministicOpportunityReminders({
      opportunity: opp,
      studentUid: 'student-101',
      selectedOffsets: ['14d', '7d', '3d', '1d', '0d'],
      existingScheduledReminders: [],
      referenceDateKey: '2026-11-01',
    });

    // 14d and 7d are before 2026-11-01 -> must be skipped, never generated as active upcoming reminders
    expect(firstRun.skippedPastOffsets).toEqual(['14d', '7d']);
    expect(firstRun.generatedOrActive.length).toBe(3);
    expect(firstRun.generatedOrActive.map((r) => r.offsetKey)).toEqual([
      '3d',
      '1d',
      '0d',
    ]);

    // Second run with the exact same parameters must create 0 duplicates
    const secondRun = generateDeterministicOpportunityReminders({
      opportunity: opp,
      studentUid: 'student-101',
      selectedOffsets: ['14d', '7d', '3d', '1d', '0d'],
      existingScheduledReminders: firstRun.allReminders,
      referenceDateKey: '2026-11-01',
    });
    expect(secondRun.allReminders.length).toBe(3);
  });

  // ---------------------------------------------------------------------------
  // 5. Reminder rescheduling, snoozing, enabling/disabling, dismissal & deadline change superseding
  // ---------------------------------------------------------------------------
  test('5. Students can enable, disable, snooze, reschedule, dismiss reminders, and deadline changes supersede obsolete reminders', () => {
    const initialOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'opp-reconcile-test',
      deadline: '2026-11-06',
      deadlineType: 'Officially announced',
    };

    const generated = generateDeterministicOpportunityReminders({
      opportunity: initialOpp,
      studentUid: 'student-202',
      selectedOffsets: ['3d', '1d', '0d'],
      existingScheduledReminders: [],
      referenceDateKey: '2026-11-01',
    });

    const targetId = generated.allReminders[0].id;

    // Disable & re-enable
    const disabledList = toggleScheduledReminderEnabled(
      generated.allReminders,
      targetId,
      false
    );
    expect(disabledList.find((r) => r.id === targetId)?.enabled).toBe(false);

    const reenabledList = toggleScheduledReminderEnabled(
      disabledList,
      targetId,
      true
    );
    expect(reenabledList.find((r) => r.id === targetId)?.enabled).toBe(true);

    // Snooze
    const snoozedList = snoozeScheduledReminder(
      reenabledList,
      targetId,
      '2026-11-04',
      '10:30'
    );
    expect(snoozedList.find((r) => r.id === targetId)?.status).toBe('snoozed');
    expect(
      snoozedList.find((r) => r.id === targetId)?.snoozedUntilDateKey
    ).toBe('2026-11-04');

    // Reschedule
    const rescheduledList = rescheduleScheduledReminder(
      snoozedList,
      targetId,
      '2026-11-04',
      '14:00'
    );
    expect(
      rescheduledList.find((r) => r.id === targetId)?.scheduledDateKey
    ).toBe('2026-11-04');
    expect(
      rescheduledList.find((r) => r.id === targetId)?.scheduledTimeHhMm
    ).toBe('14:00');

    // Dismiss one reminder
    const secondId = generated.allReminders[1].id;
    const dismissedList = dismissScheduledReminder(rescheduledList, secondId);
    expect(dismissedList.find((r) => r.id === secondId)?.status).toBe(
      'dismissed'
    );

    // Deadline changes from 2026-11-06 to 2026-11-20 -> obsolete active reminders superseded, new future offsets generated
    const updatedOpp: OpportunityRecord & { previousDeadline?: string } = {
      ...initialOpp,
      previousDeadline: '2026-11-06',
      deadline: '2026-11-20',
    };
    const reconciled = reconcileRemindersOnDeadlineChange({
      opportunity: updatedOpp,
      studentUid: 'student-202',
      existingReminders: dismissedList,
      selectedOffsets: ['7d', '3d', '1d', '0d'],
      referenceDateKey: '2026-11-01',
    });

    expect(reconciled.supersededReminders.length).toBeGreaterThan(0);
    expect(reconciled.activeFutureReminders.length).toBe(4);
  });

  // ---------------------------------------------------------------------------
  // 6. Quiet hours and notification prioritization + anti-spam consolidation
  // ---------------------------------------------------------------------------
  test('6. Quiet hours evaluation and intelligent notification prioritization prevent spam and respect student controls', () => {
    // Overnight quiet hours: 22:00 - 08:00 IST
    expect(isTimeWithinQuietHours('23:15', '22:00', '08:00', true)).toBe(true);
    expect(isTimeWithinQuietHours('07:30', '22:00', '08:00', true)).toBe(true);
    expect(isTimeWithinQuietHours('14:00', '22:00', '08:00', true)).toBe(false);

    const profile: StudentProfile = {
      ...DEFAULT_STUDENT_PROFILE,
      uid: 'student-303',
      degree: 'B.Tech / B.E.',
      branch: 'Computer Science',
      graduationYear: 2027,
      academicStage: 'Third Year',
      skills: ['Python', 'TypeScript', 'React'],
      quietHours: '22:00 - 08:00 IST',
    };

    const closingTomorrowOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'opp-crit-1',
      title: 'Critical Closing Tomorrow Fellowship',
      deadline: '2026-11-02',
      deadlineType: 'Officially announced',
      status: 'published',
    };

    const withdrawnOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[1],
      id: 'opp-withdrawn-2',
      title: 'Withdrawn Application Program',
      deadline: '2026-11-02',
      deadlineType: 'Officially announced',
      status: 'published',
    };

    const applications: TrackedApplication[] = [
      {
        id: 'app-1',
        userId: 'student-303',
        opportunityId: closingTomorrowOpp.id,
        opportunityTitle: closingTomorrowOpp.title,
        organization: closingTomorrowOpp.organization,
        category: closingTomorrowOpp.category,
        deadline: closingTomorrowOpp.deadline,
        stage: 'Preparing',
        notes: '',
        updatedAt: '2026-11-01',
        isSavedBookmark: true,
      },
      {
        id: 'app-2',
        userId: 'student-303',
        opportunityId: withdrawnOpp.id,
        opportunityTitle: withdrawnOpp.title,
        organization: withdrawnOpp.organization,
        category: withdrawnOpp.category,
        deadline: withdrawnOpp.deadline,
        stage: 'Withdrawn',
        notes: '',
        updatedAt: '2026-11-01',
        isSavedBookmark: false,
      },
    ];

    const built = buildPrioritizedStudentNotifications({
      profile,
      opportunities: [closingTomorrowOpp, withdrawnOpp],
      applications,
      personalReminders: [],
      scheduledReminders: [],
      referenceDateKey: '2026-11-01',
      currentTimeHhMm: '23:15', // Inside quiet hours
    });

    // Must generate critical alert for closingTomorrowOpp, and must NOT alert for Withdrawn application
    expect(
      built.notifications.some(
        (n) =>
          n.opportunityId === closingTomorrowOpp.id && n.priority === 'critical'
      )
    ).toBe(true);
    expect(
      built.notifications.some((n) => n.opportunityId === withdrawnOpp.id)
    ).toBe(false);
    expect(built.quietHoursActive).toBe(true);
    expect(
      built.notifications.find((n) => n.opportunityId === closingTomorrowOpp.id)
        ?.deferredByQuietHours
    ).toBe(true);
  });

  // ---------------------------------------------------------------------------
  // 7. Personalized digest generation, eligibility filtering & outbox enqueueing
  // ---------------------------------------------------------------------------
  test('7. Personalized digests respect Daily/Weekly/Closing Soon Only/Paused modes, hard eligibility, and transactional outbox', async () => {
    resetNotificationOutboxForTests();

    const profile: StudentProfile = {
      ...DEFAULT_STUDENT_PROFILE,
      uid: 'student-404',
      email: 'student404@campus.ac.in',
      displayName: 'Aarav Sharma',
      degree: 'B.Tech / B.E.',
      branch: 'Computer Science',
      graduationYear: 2027,
      academicStage: 'Third Year',
      skills: ['Python', 'C++', 'Machine Learning'],
      digestFrequency: 'Daily',
    };

    const mismatchOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'opp-mismatch-digest',
      title: 'PhD Only Research Grant',
      eligibleDegrees: ['Ph.D.'],
      eligibleBatches: [2024],
      eligibleStages: ['Postgraduate', 'Recent Graduate'],
      deadline: '2026-11-10',
      deadlineType: 'Officially announced',
      status: 'published',
    };

    const dailyDigest = generatePersonalizedStudentDigest({
      profile,
      opportunities: [...INITIAL_OPPORTUNITIES.slice(0, 5), mismatchOpp],
      applications: [
        {
          id: 'app-dig-1',
          userId: 'student-404',
          opportunityId: INITIAL_OPPORTUNITIES[0].id,
          opportunityTitle: INITIAL_OPPORTUNITIES[0].title,
          organization: INITIAL_OPPORTUNITIES[0].organization,
          category: INITIAL_OPPORTUNITIES[0].category,
          deadline: '2026-11-05',
          stage: 'Saved',
          notes: '',
          updatedAt: '2026-11-01',
          isSavedBookmark: true,
        },
      ],
      personalReminders: [],
      referenceDateKey: '2026-11-01',
    });

    expect(dailyDigest.cadence).toBe('Daily');
    expect(dailyDigest.isDisabled).toBe(false);
    // Mandatory mismatch opportunity must never be included in newRelevantOpportunities
    expect(
      dailyDigest.sections.newRelevantOpportunities.some(
        (i) => i.opportunityId === mismatchOpp.id
      )
    ).toBe(false);

    // Enqueue to transactional outbox
    const enqueueRes = await enqueueStudentDigestToOutbox({
      digest: dailyDigest,
      profile,
      currentTimeHhMm: '10:00',
    });
    expect(enqueueRes.queued).toBe(true);
    // Honest capability check: queued in outbox, never falsely marked 'sent' without provider confirmation
    expect(enqueueRes.outboxRecord?.status).not.toBe('sent');

    // Duplicate enqueue for same digest idempotency key must be deduplicated
    const duplicateEnqueue = await enqueueStudentDigestToOutbox({
      digest: dailyDigest,
      profile,
      currentTimeHhMm: '10:00',
    });
    expect(duplicateEnqueue.deduplicated).toBe(true);
    expect(duplicateEnqueue.outboxRecord?.outboxId).toBe(
      enqueueRes.outboxRecord?.outboxId
    );

    // Paused digest mode
    const pausedDigest = generatePersonalizedStudentDigest({
      profile: { ...profile, digestFrequency: 'Paused' },
      opportunities: INITIAL_OPPORTUNITIES.slice(0, 5),
      applications: [],
      personalReminders: [],
      referenceDateKey: '2026-11-01',
    });
    expect(pausedDigest.isDisabled).toBe(true);
    expect(pausedDigest.totalEntriesCount).toBe(0);
  });

  // ---------------------------------------------------------------------------
  // 8. Guest-to-account transitions, lifecycle events & attention summary separation
  // ---------------------------------------------------------------------------
  test('8. Guest-to-account reconciliation and lifecycle events cleanly migrate or supersede reminders, and overdue tasks are separated from expired deadlines', () => {
    const opp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[0],
      id: 'opp-guest-mig',
      deadline: '2026-11-08',
      deadlineType: 'Officially announced',
    };

    const guestGen = generateDeterministicOpportunityReminders({
      opportunity: opp,
      studentUid: 'guest',
      selectedOffsets: ['3d', '1d'],
      existingScheduledReminders: [],
      referenceDateKey: '2026-11-01',
    });

    const reconciled = reconcileGuestRemindersAndNotifications({
      guestScheduledReminders: guestGen.allReminders,
      cloudScheduledReminders: [],
      guestNotificationState: {},
      cloudNotificationState: {},
      authenticatedUid: 'firebase-uid-999',
    });

    expect(reconciled.mergedReminders.length).toBe(2);
    expect(
      reconciled.mergedReminders.every(
        (r) => r.studentUid === 'firebase-uid-999'
      )
    ).toBe(true);

    // Re-running reconciliation must not duplicate
    const secondReconcile = reconcileGuestRemindersAndNotifications({
      guestScheduledReminders: guestGen.allReminders,
      cloudScheduledReminders: reconciled.mergedReminders,
      guestNotificationState: {},
      cloudNotificationState: {},
      authenticatedUid: 'firebase-uid-999',
    });
    expect(secondReconcile.mergedReminders.length).toBe(2);

    // Lifecycle event: application withdrawn -> cancels pending scheduled reminders
    const afterWithdraw = handleDeadlineLifecycleEvent({
      event: {
        type: 'application_stage_changed',
        studentUid: 'firebase-uid-999',
        opportunityId: opp.id,
        newStage: 'Withdrawn',
      },
      scheduledReminders: secondReconcile.mergedReminders,
      personalReminders: [],
    });
    expect(
      afterWithdraw.scheduledReminders.every(
        (r) => r.status === 'cancelled_stage_terminal'
      )
    ).toBe(true);

    // Attention summary separates overdue personal student tasks from expired opportunity deadlines
    const overdueReminder: PersonalReminder = {
      id: 'rem-overdue-1',
      userId: 'firebase-uid-999',
      opportunityId: opp.id,
      title: 'Request HoD recommendation letter',
      reminderType: 'Personal reminder',
      reminderDate: '2026-10-28',
      completed: false,
      createdAt: '2026-10-20',
      updatedAt: '2026-10-20',
    };
    const expiredOpp: OpportunityRecord = {
      ...INITIAL_OPPORTUNITIES[1],
      id: 'opp-expired-attn',
      deadline: '2026-10-20',
      deadlineType: 'Officially announced',
    };
    const attn = buildDeadlineAttentionSummary({
      opportunities: [opp, expiredOpp],
      applications: [
        {
          id: 'app-exp',
          userId: 'firebase-uid-999',
          opportunityId: expiredOpp.id,
          opportunityTitle: expiredOpp.title,
          organization: expiredOpp.organization,
          category: expiredOpp.category,
          deadline: expiredOpp.deadline,
          stage: 'Saved',
          notes: '',
          updatedAt: '2026-10-15',
          isSavedBookmark: true,
        },
      ],
      personalReminders: [overdueReminder],
      referenceDateKey: '2026-11-01',
    });
    expect(attn.overdueStudentTasks.length).toBe(1);
    expect(attn.groupedDeadlines.expiredOpportunityDeadlines.length).toBe(1);
    expect(attn.overdueStudentTasks[0].title).toBe(
      'Request HoD recommendation letter'
    );
    expect(
      attn.groupedDeadlines.expiredOpportunityDeadlines[0].opportunityId
    ).toBe(expiredOpp.id);
  });

  // ---------------------------------------------------------------------------
  // 9. Student privacy, ownership, and PostgreSQL RLS on student_notifications
  // ---------------------------------------------------------------------------
  test('9. StudentNotificationsRepository enforces strict per-student PostgreSQL RLS ownership and isolation (Migration 0016)', async () => {
    const db = await createIsolatedPostgresInstance();
    try {
      await applyAllSqlMigrations(db);
      const profilesRepo = new ProfilesRepository(db);
      const studentNotificationsRepo = new StudentNotificationsRepository(db);

      const alphaCtx = {
        role: 'authenticated' as const,
        firebaseUid: 'student-alpha-p25',
        email: 'alpha.p25@campus.ac.in',
        actorLabel: 'authenticated_student' as const,
      };
      const betaCtx = {
        role: 'authenticated' as const,
        firebaseUid: 'student-beta-p25',
        email: 'beta.p25@campus.ac.in',
        actorLabel: 'other_student' as const,
      };

      // Create student profiles first
      await profilesRepo.upsertSelfProfile(alphaCtx, {
        firebaseUid: 'student-alpha-p25',
        email: 'alpha.p25@campus.ac.in',
        displayName: 'Alpha Student',
      });
      await profilesRepo.upsertSelfProfile(betaCtx, {
        firebaseUid: 'student-beta-p25',
        email: 'beta.p25@campus.ac.in',
        displayName: 'Beta Student',
      });

      await studentNotificationsRepo.upsertNotification(alphaCtx, {
        id: 'notif-alpha-1',
        studentUid: 'student-alpha-p25',
        idempotencyKey:
          'notif::student-alpha-p25::deadline_closing_soon::opp-1::1d',
        priority: 'critical',
        categoryTab: 'deadlines',
        title: 'Closes Tomorrow: ISRO NRSC',
        message: 'Submit before deadline.',
        whyAlerted: 'Confirmed deadline is tomorrow.',
      });

      await studentNotificationsRepo.upsertNotification(betaCtx, {
        id: 'notif-beta-1',
        studentUid: 'student-beta-p25',
        idempotencyKey:
          'notif::student-beta-p25::deadline_closing_soon::opp-2::1d',
        priority: 'high',
        categoryTab: 'deadlines',
        title: 'Beta Private Alert',
        message: 'Private to student-beta-p25.',
        whyAlerted: 'Approaching deadline.',
      });

      const alphaList = await studentNotificationsRepo.listByStudent(
        alphaCtx,
        'student-alpha-p25'
      );
      const betaList = await studentNotificationsRepo.listByStudent(
        betaCtx,
        'student-beta-p25'
      );

      expect(alphaList.length).toBe(1);
      expect(alphaList[0].title).toBe('Closes Tomorrow: ISRO NRSC');
      expect(betaList.length).toBe(1);
      expect(betaList[0].title).toBe('Beta Private Alert');

      // Cross-student mutation attempt must fail under RLS and leave alpha's notification untouched
      const crossAttempt = await studentNotificationsRepo.markReadState(
        betaCtx,
        'notif-alpha-1',
        true
      );
      expect(crossAttempt).toBeNull();

      const alphaRefetched = await studentNotificationsRepo.listByStudent(
        alphaCtx,
        'student-alpha-p25'
      );
      expect(alphaRefetched[0].is_read).toBe(false);
    } finally {
      await closeIsolatedPostgresInstance(db);
    }
  });

  // ---------------------------------------------------------------------------
  // 10. Worker retries, idempotency, and honest delivery capability reporting
  // ---------------------------------------------------------------------------
  test('10. Scheduled worker runner enforces windowed idempotency and outbox retries transient failures with backoff', async () => {
    resetWorkerStateForTests();
    resetNotificationOutboxForTests();

    const workerRun1 = runScheduledWorkerJob({
      jobName: 'upcoming_deadline_check',
      idempotencyWindowKey: '2026-11-01-09h',
      items: [{ id: 'opp-1' }, { id: 'opp-2' }],
      processItem: (item) => ({
        outcome: 'succeeded',
        detail: `Checked ${item.id}`,
      }),
    });
    expect(workerRun1.ok).toBe(true);
    if (workerRun1.ok) {
      expect(workerRun1.executionLog.processedCount).toBe(2);
      expect(workerRun1.executionLog.status).toBe('completed');
    }

    // Replaying same idempotencyWindowKey returns replayed_idempotent without re-processing
    const workerReplay = runScheduledWorkerJob({
      jobName: 'upcoming_deadline_check',
      idempotencyWindowKey: '2026-11-01-09h',
      items: [{ id: 'opp-1' }, { id: 'opp-2' }],
      processItem: () => ({
        outcome: 'succeeded',
        detail: 'Should not re-run',
      }),
    });
    expect(workerReplay.ok).toBe(true);
    if (workerReplay.ok) {
      expect(workerReplay.executionLog.status).toBe('replayed_idempotent');
    }

    // Outbox retry & honest capability reporting test
    const profile: StudentProfile = {
      ...DEFAULT_STUDENT_PROFILE,
      uid: 'student-retry-test',
      email: 'retry@campus.ac.in',
      digestFrequency: 'Daily',
    };
    const digest = generatePersonalizedStudentDigest({
      profile,
      opportunities: INITIAL_OPPORTUNITIES.slice(0, 3),
      applications: [
        {
          id: 'app-ret-1',
          userId: 'student-retry-test',
          opportunityId: INITIAL_OPPORTUNITIES[0].id,
          opportunityTitle: INITIAL_OPPORTUNITIES[0].title,
          organization: INITIAL_OPPORTUNITIES[0].organization,
          category: INITIAL_OPPORTUNITIES[0].category,
          deadline: '2026-11-05',
          stage: 'Saved',
          notes: '',
          updatedAt: '2026-11-01',
          isSavedBookmark: true,
        },
      ],
      personalReminders: [],
      referenceDateKey: '2026-11-01',
    });
    const enqueued = await enqueueStudentDigestToOutbox({
      digest,
      profile,
      currentTimeHhMm: '10:00',
    });
    expect(enqueued.outboxRecord).not.toBeNull();

    const failedOnce = await processNotificationOutboxItem({
      outboxId: enqueued.outboxRecord!.outboxId,
      simulatedProviderResult: {
        ok: false,
        transientError: 'Transient SMTP 503 timeout',
      },
    });
    expect(failedOnce?.status).toBe('retrying');
    expect(failedOnce?.attemptCount).toBe(1);
    expect(failedOnce?.nextAttemptAtIso).not.toBeNull();
    const allOutbox = await listNotificationOutboxRecords();
    expect(allOutbox.length).toBeGreaterThan(0);

    const capabilities = getHonestDeliveryCapabilitiesReport();
    expect(capabilities.length).toBe(4);
    expect(
      capabilities.find((c) => c.channel === 'in_app')?.operationalStatus
    ).toBe('operational_now');
    expect(
      capabilities.find((c) => c.channel === 'email_digests')?.operationalStatus
    ).toBe('queued_in_outbox_awaiting_provider');
  });
});
