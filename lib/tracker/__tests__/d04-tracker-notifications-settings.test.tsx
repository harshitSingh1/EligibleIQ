import { describe, expect, mock, test } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import { SavedTrackerCalendarWorkspace } from '@/components/SavedTrackerCalendarWorkspace';
import { NotificationCenterDrawer } from '@/components/NotificationCenterDrawer';

mock.module('@/lib/firebase', () => ({
  auth: { currentUser: null },
  db: null,
  googleProvider: {},
  resolvedFirebaseClientConfig: {
    apiKey: '',
    authDomain: 'test.firebaseapp.com',
    projectId: 'test',
    storageBucket: 'test.firebasestorage.app',
    messagingSenderId: '0',
    appId: '0',
    firestoreDatabaseId: '(default)',
  },
}));
import {
  APPLICATION_STAGES,
  DEFAULT_STUDENT_PROFILE,
  RECURRING_PROGRAMS,
  type ApplicationStage,
  type OpportunityRecord,
  type PersonalReminder,
  type StudentProfile,
  type TrackedApplication,
} from '@/lib/opportunities-data';
import {
  APPLICATION_STAGE_GROUPS,
  mergeCloudAndLocalApplications,
  unsaveOpportunityPreservingHistory,
  upsertCanonicalApplication,
  upsertPersonalReminder,
} from '@/lib/tracker/tracker-calendar-engine';
import {
  buildPrioritizedStudentNotifications,
  filterNotificationsByTab,
  generatePersonalizedStudentDigest,
  getHonestDeliveryCapabilitiesReport,
  type StudentNotificationItem,
} from '@/lib/tracker/deadline-notification-engine';
import {
  ACCOUNT_DELETION_CONFIRMATION_PHRASE,
  SETTINGS_SECTIONS,
  applyAccountPersonalInfoUpdate,
  buildUserDataExportPayload,
  clearMaukaLoopLocalData,
  getNotificationChannelCapabilities,
  isTimeWithinQuietHours,
  parseQuietHoursFromProfile,
  validateAccountDeletionConfirmation,
  validateQuietHours,
} from '@/lib/settings/settings-engine';
import { mergeCloudAndLocalProfile } from '@/lib/dashboard/dashboard-selectors';
import { normalizeStudentPassport } from '@/lib/passport/passport-engine';

const NOOP = () => {};

function makeVerifiedOpportunity(
  overrides: Partial<OpportunityRecord> & Pick<OpportunityRecord, 'id' | 'title'>
): OpportunityRecord {
  return {
    id: overrides.id,
    slug: overrides.slug || overrides.id,
    title: overrides.title,
    organization: overrides.organization || 'National Engineering Research Labs',
    category: overrides.category || 'Internship',
    classification: overrides.classification || 'Summer Research',
    summary: overrides.summary || 'Official verified student opportunity.',
    location: overrides.location || 'Bengaluru',
    workMode: overrides.workMode || 'Hybrid',
    compensation: overrides.compensation || '₹45,000 / month',
    compensationType: overrides.compensationType || 'Stipend',
    deadline: overrides.deadline || '2026-12-16',
    deadlineType: overrides.deadlineType || 'Officially announced',
    eligibleDegrees: overrides.eligibleDegrees || ['B.Tech', 'B.E.'],
    eligibleBatches: overrides.eligibleBatches || [2027],
    eligibleStages: overrides.eligibleStages || ['Third Year', 'Final Year'],
    minExperienceMonths: overrides.minExperienceMonths ?? 0,
    maxExperienceMonths: overrides.maxExperienceMonths ?? 12,
    requiredSkills: overrides.requiredSkills || ['Python', 'TypeScript'],
    preferredSkills: overrides.preferredSkills || ['SQL'],
    officialUrl: overrides.officialUrl || 'https://example.org/official',
    applicationUrl: overrides.applicationUrl || 'https://example.org/apply',
    sourceType: overrides.sourceType || 'Official source',
    sourceName: overrides.sourceName || 'Official Portal',
    lastChecked: overrides.lastChecked || '2026-12-10',
    lastVerifiedAt: overrides.lastVerifiedAt || '2026-12-10T00:00:00.000Z',
    verificationStatus: overrides.verificationStatus || 'officially_verified',
    status: overrides.status || 'published',
    isDemoData: overrides.isDemoData ?? false,
    ...overrides,
  } as OpportunityRecord;
}

const STUDENT_A_PROFILE: StudentProfile = normalizeStudentPassport({
  ...DEFAULT_STUDENT_PROFILE,
  uid: 'uid-student-a',
  displayName: 'Ananya Verma',
  degree: 'B.Tech',
  branch: 'Computer Science & Engineering',
  graduationYear: 2027,
  skills: ['Python', 'TypeScript', 'SQL'],
  interests: ['Internship', 'Fellowship'],
  preferredWorkModes: ['Remote', 'Hybrid'],
  followedPrograms: [RECURRING_PROGRAMS[0].id],
  digestFrequency: 'Weekly',
  quietHours: '22:00 - 08:00 IST',
});

describe('D04.07 Application Tracker — All 9 Canonical Stages, Filtering, Notes, Follow-ups & History', () => {
  test('preserves all nine canonical stages in engine progression, timeline, and tracker cards', () => {
    expect(APPLICATION_STAGES).toEqual([
      'Saved',
      'Interested',
      'Preparing',
      'Applied',
      'Assessment',
      'Interview',
      'Selected',
      'Rejected',
      'Withdrawn',
    ]);

    const groupedStages = APPLICATION_STAGE_GROUPS.flatMap((g) => g.stages);
    expect(groupedStages).toEqual([...APPLICATION_STAGES]);

    const opp = makeVerifiedOpportunity({
      id: 'opp-isro-summer',
      title: 'ISRO Summer Research Fellowship',
      organization: 'ISRO NRSC',
    });

    let apps: TrackedApplication[] = [];
    for (const stage of APPLICATION_STAGES) {
      const res = upsertCanonicalApplication({
        existingApplications: apps,
        opportunity: opp,
        userId: 'uid-student-a',
        stage: stage as ApplicationStage,
        notes:
          stage === 'Interview'
            ? 'Prepare orbital mechanics and Python profiling notes.'
            : undefined,
        interviewOrAssessmentDate:
          stage === 'Interview' ? '2026-12-18' : undefined,
        nextFollowUpDate: stage === 'Interview' ? '2026-12-20' : undefined,
        nowIso: '2026-12-12T09:00:00.000Z',
      });
      apps = res.applications;
    }

    expect(apps).toHaveLength(1);
    const tracked = apps[0];
    expect(tracked.stage).toBe('Withdrawn');
    expect(tracked.appliedAt).toBe('2026-12-12');
    expect(tracked.notes).toBe(
      'Prepare orbital mechanics and Python profiling notes.'
    );
    expect(tracked.interviewOrAssessmentDate).toBe('2026-12-18');
    expect(tracked.nextFollowUpDate).toBe('2026-12-20');
    expect((tracked.history || []).length).toBeGreaterThanOrEqual(
      APPLICATION_STAGES.length
    );

    const html = renderToStaticMarkup(
      React.createElement(SavedTrackerCalendarWorkspace, {
        opportunities: [opp],
        profile: STUDENT_A_PROFILE,
        applications: [tracked],
        reminders: [],
        isAuthenticated: true,
        activeSubTab: 'applications',
        onChangeSubTab: NOOP,
        onInspectOpportunity: NOOP,
        onExploreRadar: NOOP,
        onOpenSignIn: NOOP,
        onUpdateApplication: NOOP,
        onUnsaveFromSavedList: NOOP,
        onDeleteApplicationRecord: NOOP,
        onSaveReminder: () => ({ valid: true, errors: {} }),
        onToggleReminderComplete: NOOP,
        onDeleteReminder: NOOP,
        onToggleFollowProgram: NOOP,
        onUpdateDigestPreferences: NOOP,
        browserNotificationsEnabled: false,
        browserNotificationPermission: 'default',
        onRequestBrowserNotifications: NOOP,
        onDisableBrowserNotifications: NOOP,
      })
    );

    expect(html).toContain('data-testid="application-tracker-workspace"');
    expect(html).toContain('data-testid="tracker-stage-timeline"');
    expect(html).toContain('data-testid="tracker-view-list"');
    expect(html).toContain('data-testid="tracker-view-board"');
    expect(html).toContain(`data-testid="tracker-card-${opp.id}"`);
    for (const stage of APPLICATION_STAGES) {
      expect(html).toContain(`value="${stage}"`);
    }
    expect(html).toContain('Prepare orbital mechanics and Python profiling notes.');
    expect(html).toContain('Notes, Dates &amp; History');
  });

  test('supports stage filtering, private notes, follow-ups, and preserves application history on unbookmark', () => {
    const oppA = makeVerifiedOpportunity({
      id: 'opp-alpha',
      title: 'Systems Engineering Intern',
      organization: 'C-DAC',
    });
    const oppB = makeVerifiedOpportunity({
      id: 'opp-beta',
      title: 'Quantum Computing Fellowship',
      organization: 'IISc Bengaluru',
    });

    const savedOnly = upsertCanonicalApplication({
      existingApplications: [],
      opportunity: oppA,
      userId: 'uid-student-a',
      stage: 'Saved',
      isSavedBookmark: true,
      nowIso: '2026-12-10T10:00:00.000Z',
    }).applications;

    const withApplied = upsertCanonicalApplication({
      existingApplications: savedOnly,
      opportunity: oppB,
      userId: 'uid-student-a',
      stage: 'Applied',
      isSavedBookmark: true,
      notes: 'Submitted SOP and academic transcript.',
      nextFollowUpDate: '2026-12-22',
      nowIso: '2026-12-11T10:00:00.000Z',
    }).applications;

    const filteredApplied = withApplied.filter((a) => a.stage === 'Applied');
    expect(filteredApplied.map((a) => a.opportunityId)).toEqual(['opp-beta']);

    // Unbookmarking Saved-only removes it cleanly
    const removedSaved = unsaveOpportunityPreservingHistory(
      withApplied,
      'opp-alpha'
    );
    expect(removedSaved.action).toBe('removed');
    expect(removedSaved.applications.map((a) => a.opportunityId)).toEqual([
      'opp-beta',
    ]);

    // Unbookmarking Applied keeps full stage, notes, follow-up date, and history
    const unbookmarkedApplied = unsaveOpportunityPreservingHistory(
      removedSaved.applications,
      'opp-beta'
    );
    expect(unbookmarkedApplied.action).toBe('unbookmarked_kept_history');
    const kept = unbookmarkedApplied.applications[0];
    expect(kept.isSavedBookmark).toBe(false);
    expect(kept.stage).toBe('Applied');
    expect(kept.notes).toBe('Submitted SOP and academic transcript.');
    expect(kept.nextFollowUpDate).toBe('2026-12-22');
    expect((kept.history || []).length).toBeGreaterThanOrEqual(1);
  });
});

describe('D04.08 Notifications & Alerts — Read State, Dismissal, Quiet Hours, Digest & Honest Delivery', () => {
  test('computes read/dismissed states, priority grouping, and renders honest delivery footer without claiming external send', () => {
    const closingOpp = makeVerifiedOpportunity({
      id: 'opp-closing-soon',
      title: 'National AI Summer Fellowship',
      organization: 'IIT Madras',
      deadline: '2026-12-13',
    });

    const trackedApp: TrackedApplication = {
      id: 'app-closing',
      opportunityId: closingOpp.id,
      userId: 'uid-student-a',
      stage: 'Preparing',
      isSavedBookmark: true,
      notes: 'Draft SOP ready.',
      nextFollowUpDate: '2026-12-12',
      updatedAt: '2026-12-11T10:00:00.000Z',
    };

    const reminderRes = upsertPersonalReminder([], {
      title: 'Submit IIT Madras faculty reference',
      reminderType: 'Application deadline',
      reminderDate: '2026-12-11',
      reminderTime: '17:00',
      opportunityId: closingOpp.id,
      opportunityTitle: closingOpp.title,
    });
    expect(reminderRes.valid).toBe(true);

    const firstPass = buildPrioritizedStudentNotifications({
      opportunities: [closingOpp],
      applications: [trackedApp],
      personalReminders: reminderRes.reminders,
      scheduledReminders: [],
      profile: STUDENT_A_PROFILE,
      referenceDateKey: '2026-12-12',
      currentTimeHhMm: '10:00',
      nowIso: '2026-12-12T10:00:00.000Z',
    });

    expect(firstPass.notifications.length).toBeGreaterThan(0);
    expect(firstPass.unreadCount).toBe(firstPass.notifications.length);

    const firstKey = firstPass.notifications[0].idempotencyKey;
    const secondKey = firstPass.notifications[1]?.idempotencyKey;

    const existingNotificationState: Record<
      string,
      { isRead?: boolean; readAtIso?: string | null; isDismissed?: boolean; dismissedAtIso?: string | null }
    > = {
      [firstKey]: { isRead: true, readAtIso: '2026-12-12T10:05:00.000Z' },
    };
    if (secondKey) {
      existingNotificationState[secondKey] = {
        isDismissed: true,
        dismissedAtIso: '2026-12-12T10:06:00.000Z',
      };
    }

    const afterReadAndDismiss = buildPrioritizedStudentNotifications({
      opportunities: [closingOpp],
      applications: [trackedApp],
      personalReminders: reminderRes.reminders,
      scheduledReminders: [],
      profile: STUDENT_A_PROFILE,
      existingNotificationState,
      referenceDateKey: '2026-12-12',
      currentTimeHhMm: '10:00',
      nowIso: '2026-12-12T10:00:00.000Z',
    });

    const readItem = afterReadAndDismiss.notifications.find(
      (n) => n.idempotencyKey === firstKey
    );
    expect(readItem?.isRead).toBe(true);
    if (secondKey) {
      expect(
        afterReadAndDismiss.notifications.some(
          (n) => n.idempotencyKey === secondKey
        )
      ).toBe(false);
    }

    const unreadOnly = filterNotificationsByTab(
      afterReadAndDismiss.notifications,
      'unread'
    );
    expect(unreadOnly.every((n) => !n.isRead)).toBe(true);

    // Honest delivery capabilities never fabricate email or push delivery
    const capabilities = getHonestDeliveryCapabilitiesReport({
      browserPermission: 'default',
      emailProviderConfigured: false,
    });
    const inApp = capabilities.find((c) => c.channel === 'in_app');
    const browser = capabilities.find(
      (c) => c.channel === 'browser_notifications'
    );
    const email = capabilities.find((c) => c.channel === 'email_digests');
    expect(inApp?.operationalStatus).toBe('operational_now');
    expect(browser?.operationalStatus).toBe('permission_gated_browser');
    expect(email?.operationalStatus).toBe('queued_in_outbox_awaiting_provider');

    const digest = generatePersonalizedStudentDigest({
      opportunities: [closingOpp],
      applications: [trackedApp],
      personalReminders: reminderRes.reminders,
      profile: STUDENT_A_PROFILE,
      referenceDateKey: '2026-12-12',
      nowIso: '2026-12-12T10:00:00.000Z',
    });

    const sampleItems: StudentNotificationItem[] = [
      ...afterReadAndDismiss.notifications,
    ];
    const drawerHtml = renderToStaticMarkup(
      React.createElement(NotificationCenterDrawer, {
        isOpen: true,
        onClose: NOOP,
        notifications: sampleItems,
        unreadCount: afterReadAndDismiss.unreadCount,
        criticalCount: afterReadAndDismiss.criticalCount,
        quietHoursActive: true,
        quietHoursSummary: '22:00 - 08:00 IST',
        digest,
        digestOutboxStatusLabel: null,
        onQueueDigestToOutbox: NOOP,
        onToggleRead: NOOP,
        onDismissNotification: NOOP,
        onMarkAllRead: NOOP,
        onNavigateDeepLink: NOOP,
        onOpenNotificationSettings: NOOP,
        browserPermission: 'default',
      })
    );

    expect(drawerHtml).toContain('data-testid="notification-center-drawer"');
    expect(drawerHtml).toContain('data-testid="notif-delivery-status-footer"');
    expect(drawerHtml).toContain('In-App: Active');
    expect(drawerHtml).toContain('SMS/Push: Not configured');
    expect(drawerHtml).toContain(
      'External email or push delivery is never claimed unless backend dispatch is confirmed.'
    );
    expect(drawerHtml).not.toContain('Reserved for Prompt 27');
  });

  test('validates overnight quiet hours and digest preference modes accurately', () => {
    const validOvernight = validateQuietHours('22:00', '08:00');
    expect(validOvernight.valid).toBe(true);
    expect(validOvernight.isOvernight).toBe(true);
    expect(isTimeWithinQuietHours('23:30', '22:00', '08:00', true)).toBe(true);
    expect(isTimeWithinQuietHours('06:15', '22:00', '08:00', true)).toBe(true);
    expect(isTimeWithinQuietHours('14:00', '22:00', '08:00', true)).toBe(false);

    const invalidIdentical = validateQuietHours('22:00', '22:00');
    expect(invalidIdentical.valid).toBe(false);

    const parsed = parseQuietHoursFromProfile(STUDENT_A_PROFILE);
    expect(parsed.enabled).toBe(true);
    expect(parsed.startTime).toBe('22:00');
    expect(parsed.endTime).toBe('08:00');

    const pausedDigest = generatePersonalizedStudentDigest({
      opportunities: [],
      applications: [],
      personalReminders: [],
      profile: { ...STUDENT_A_PROFILE, digestFrequency: 'Paused' },
      referenceDateKey: '2026-12-12',
      nowIso: '2026-12-12T10:00:00.000Z',
    });
    expect(pausedDigest.cadence).toBe('Paused');
  });
});

describe('D04.09 Settings — Persistence, Account Switching Isolation, Honest Channels & Destructive Confirmations', () => {
  test('renders all six Settings sections cleanly with EligibleIQ branding, progressive disclosure, and isolated Danger Zone', async () => {
    const { SettingsWorkspace } = await import('@/components/SettingsWorkspace');
    expect(SETTINGS_SECTIONS.map((s) => s.id)).toEqual([
      'account',
      'profile_visibility',
      'notifications',
      'preferences',
      'security',
      'privacy_data',
    ]);

    const privacyHtml = renderToStaticMarkup(
      React.createElement(SettingsWorkspace, {
        user: null,
        db: null,
        authenticatedUserSummary: {
          uid: 'uid-student-a',
          email: 'ananya.verma@iit.edu.in',
          displayName: 'Ananya Verma',
          phoneNumber: null,
          emailVerified: true,
          providerIds: ['email_otp'],
          authProvider: 'supabase',
          hasFirebaseAuth: false,
          hasSupabaseSession: true,
          canAccessFirestoreDirectly: false,
        },
        profile: STUDENT_A_PROFILE,
        applications: [],
        reminders: [],
        initialSection: 'privacy_data',
        browserNotificationsEnabled: false,
        browserNotificationPermission: 'default',
        onRequestBrowserNotifications: NOOP,
        onDisableBrowserNotifications: NOOP,
        onSaveProfile: NOOP,
        onClearLocalData: NOOP,
        onAccountDeleted: NOOP,
        onSignOut: NOOP,
        onOpenSignIn: NOOP,
        onOpenPassport: NOOP,
        onShowToast: NOOP,
      })
    );

    expect(privacyHtml).toContain('data-testid="settings-workspace"');
    expect(privacyHtml).toContain('data-testid="settings-danger-zone"');
    expect(privacyHtml).toContain('Backup · JSON');
    expect(privacyHtml).toContain('Clear browser data');
    expect(privacyHtml).toContain('Your account stays active.');
    expect(privacyHtml).not.toContain('MaukaLoop data');

    const notifHtml = renderToStaticMarkup(
      React.createElement(SettingsWorkspace, {
        user: null,
        db: null,
        authenticatedUserSummary: null,
        profile: STUDENT_A_PROFILE,
        applications: [],
        reminders: [],
        initialSection: 'notifications',
        browserNotificationsEnabled: false,
        browserNotificationPermission: 'default',
        onRequestBrowserNotifications: NOOP,
        onDisableBrowserNotifications: NOOP,
        onSaveProfile: NOOP,
        onClearLocalData: NOOP,
        onAccountDeleted: NOOP,
        onSignOut: NOOP,
        onOpenSignIn: NOOP,
        onOpenPassport: NOOP,
        onShowToast: NOOP,
      })
    );
    expect(notifHtml).toContain('In-app digest');
    expect(notifHtml).not.toContain('Web Push Not Configured');
    expect(notifHtml).not.toContain('Send test alert');

    const channelCaps = getNotificationChannelCapabilities({
      webPushConfigured: false,
      emailConfigured: false,
    });
    expect(channelCaps.find((c) => c.id === 'in_app')?.status).toBe('active');
    expect(channelCaps.find((c) => c.id === 'browser_web')?.status).toBe(
      'not_configured'
    );
    expect(channelCaps.find((c) => c.id === 'email')?.status).toBe(
      'not_configured'
    );
  });

  test('persists account settings updates, exports sanitized data, isolates accounts on switch, and enforces destructive confirmations', () => {
    const updatedProfile = applyAccountPersonalInfoUpdate(STUDENT_A_PROFILE, {
      displayName: 'Ananya Verma',
      headline: 'Pre-Final Year CSE · Systems',
      institution: 'IIT Madras',
      homeState: 'Tamil Nadu',
      degree: 'B.Tech',
      branch: 'Computer Science & Engineering',
      graduationYear: 2027,
      portfolioUrl: 'https://ananya.dev',
      githubUrl: 'https://github.com/ananya',
      linkedInUrl: 'https://linkedin.com/in/ananya',
    });
    expect(updatedProfile.displayName).toBe('Ananya Verma');
    expect(updatedProfile.headline).toBe('Pre-Final Year CSE · Systems');
    expect(updatedProfile.institution).toBe('IIT Madras');

    const exportRes = buildUserDataExportPayload({
      profile: updatedProfile,
      applications: [],
      reminders: [] as PersonalReminder[],
      authenticatedUser: {
        uid: 'uid-student-a',
        email: 'ananya.verma@iit.edu.in',
        displayName: 'Ananya Verma',
        phoneNumber: null,
        emailVerified: true,
        providerIds: ['email_otp'],
        authProvider: 'supabase',
        hasFirebaseAuth: false,
        hasSupabaseSession: true,
        canAccessFirestoreDirectly: false,
      },
      theme: 'light',
      browserNotificationsEnabled: false,
    });
    expect(exportRes.bundle.accountSummary.email).toBe('ananya.verma@iit.edu.in');
    expect(exportRes.jsonString).not.toContain('access_token');
    expect(exportRes.jsonString).not.toContain('refresh_token');

    // Account switching isolation: User A private data never leaks into User B
    const mergedUserBProfile = mergeCloudAndLocalProfile(
      {
        uid: 'uid-student-b',
        displayName: 'Rohan Kulkarni',
        digestFrequency: 'Daily',
        quietHours: 'Disabled',
      },
      updatedProfile,
      'uid-student-b'
    );
    expect(mergedUserBProfile.uid).toBe('uid-student-b');
    expect(mergedUserBProfile.displayName).toBe('Rohan Kulkarni');
    expect(mergedUserBProfile.digestFrequency).toBe('Daily');

    const userAApps: TrackedApplication[] = [
      {
        id: 'app-private-a',
        opportunityId: 'opp-private-a',
        userId: 'uid-student-a',
        stage: 'Interview',
        notes: 'Confidential User A interview prep notes',
        updatedAt: '2026-12-12T08:00:00.000Z',
      },
    ];
    const mergedUserBApps = mergeCloudAndLocalApplications(
      [],
      userAApps,
      'uid-student-b'
    );
    expect(mergedUserBApps).toHaveLength(0);

    // Destructive confirmations: Clear Local Data isolates keys & Delete Account requires exact phrase + checkbox
    const storageMap = new Map<string, string>([
      ['maukaloop_v2_guest_profile', '{"fullName":"Guest"}'],
      ['maukaloop_v2_reminders', '[]'],
      ['unrelated_origin_key', 'keep-me'],
    ]);
    const mockStorage = {
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storageMap.set(k, v);
      },
      removeItem: (k: string) => {
        storageMap.delete(k);
      },
      key: (i: number) => Array.from(storageMap.keys())[i] ?? null,
      get length() {
        return storageMap.size;
      },
      clear: () => storageMap.clear(),
    } as Storage;

    const cleared = clearMaukaLoopLocalData(mockStorage);
    expect(cleared.clearedKeys).toContain('maukaloop_v2_guest_profile');
    expect(storageMap.get('unrelated_origin_key')).toBe('keep-me');

    expect(
      validateAccountDeletionConfirmation('delete my account', true).valid
    ).toBe(false);
    expect(
      validateAccountDeletionConfirmation(
        ACCOUNT_DELETION_CONFIRMATION_PHRASE,
        false
      ).valid
    ).toBe(false);
    expect(
      validateAccountDeletionConfirmation(
        ACCOUNT_DELETION_CONFIRMATION_PHRASE,
        true
      ).valid
    ).toBe(true);

    // Self-service deletion is disabled. Only offer the support path.
    const settingsSource = fs.readFileSync(
      path.join(process.cwd(), 'components', 'SettingsWorkspace.tsx'),
      'utf8'
    );
    expect(settingsSource).not.toContain('/api/v1/users/me/delete');
    expect(settingsSource).toContain('Get help with account deletion');
    expect(settingsSource).not.toContain('deleteDoc(');
  });
});
