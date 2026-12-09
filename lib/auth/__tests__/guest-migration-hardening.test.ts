import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import {
  DEFAULT_STUDENT_PROFILE,
  StudentProfile,
  TrackedApplication,
} from '@/lib/opportunities-data';
import {
  buildFirebaseIdentity,
  buildGuestIdentity,
  buildSupabaseSessionIdentity,
  toUiUserSummary,
} from '@/lib/auth/canonical-identity';
import {
  executeGuestToAccountMigration,
  GuestMigrationPersistConfirmation,
  GuestSavedCollection,
  GuestUserPreferences,
  loadGuestApplicationsFromStorage,
  loadGuestCollectionsFromStorage,
  loadGuestPersonalRemindersFromStorage,
  loadGuestPreferencesFromStorage,
  loadGuestProfileFromStorage,
  loadGuestScheduledRemindersFromStorage,
  mergeGuestAndAccountApplications,
  mergeGuestAndAccountCollections,
  mergeGuestAndAccountPersonalReminders,
  mergeGuestAndAccountPreferences,
  mergeGuestAndAccountProfile,
  mergeGuestAndAccountScheduledReminders,
  MigrationPartialFailureError,
  resetGuestMigrationMemoryStores,
  saveGuestApplicationsToStorage,
  saveGuestCollectionsToStorage,
  saveGuestPersonalRemindersToStorage,
  saveGuestPreferencesToStorage,
  saveGuestProfileToStorage,
  saveGuestScheduledRemindersToStorage,
  setLastAuthenticatedUid,
  verifyZeroSensitiveCredentialsInStorage,
} from '@/lib/auth/guest-migration';
import type { PersonalReminder } from '@/lib/tracker/tracker-calendar-engine';
import type { ScheduledOpportunityReminder } from '@/lib/tracker/deadline-notification-engine';

function createVerifiedFirebaseActor(uid = 'firebase_uid_ananya', email = 'ananya@iitb.ac.in') {
  const canonicalIdentity = buildFirebaseIdentity({
    uid,
    email,
    displayName: 'Ananya Verma',
    phoneNumber: null,
    emailVerified: true,
    providerData: [{ providerId: 'google.com' }],
  });
  const authUser = toUiUserSummary(canonicalIdentity)!;
  return { canonicalIdentity, authUser };
}

function createSupabaseNoBridgeActor(
  uid = 'supa_11111111222243338444555555555551',
  supabaseUserId = '11111111-2222-4333-8444-555555555551',
  email = 'meera@nitt.edu'
) {
  const canonicalIdentity = buildSupabaseSessionIdentity({
    uid,
    supabaseUserId,
    email,
    displayName: 'Meera Nair',
    phoneNumber: null,
    emailVerified: true,
    providerIds: ['email_otp'],
  });
  const authUser = toUiUserSummary(canonicalIdentity)!;
  return { canonicalIdentity, authUser };
}

function makeApp(overrides: Partial<TrackedApplication>): TrackedApplication {
  return {
    id: 'guest_opp-default',
    userId: 'guest',
    opportunityId: 'opp-default',
    opportunityTitle: 'ISRO Summer Research Fellowship',
    organization: 'ISRO',
    category: 'Research',
    deadline: '2026-12-15',
    officialUrl: 'https://isro.gov.in',
    stage: 'Saved',
    notes: '',
    reminderDate: '2026-12-01',
    isSavedBookmark: true,
    ...overrides,
  };
}

function makePersonalReminder(
  overrides: Partial<PersonalReminder>
): PersonalReminder {
  return {
    id: 'rem-1',
    userId: 'guest',
    opportunityId: 'opp-isro',
    title: 'Submit LOR from faculty advisor',
    description: 'Attach signed PDF before portal closes',
    reminderDate: '2026-12-05',
    reminderType: 'document_prep',
    completed: false,
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-01T10:00:00.000Z',
    ...overrides,
  };
}

function makeScheduledReminder(
  overrides: Partial<ScheduledOpportunityReminder>
): ScheduledOpportunityReminder {
  return {
    id: 'srem-1',
    idempotencyKey: 'guest::opp-isro::2026::v1::7d',
    studentUid: 'guest',
    opportunityId: 'opp-isro',
    opportunityTitle: 'ISRO Summer Research Fellowship',
    organization: 'ISRO',
    cycleYear: 2026,
    deadlineVersion: 'v1',
    targetDeadlineDateKey: '2026-12-15',
    offsetKey: '7d',
    scheduledDateKey: '2026-12-08',
    scheduledTimeHhMm: '09:00',
    status: 'scheduled',
    enabled: true,
    title: '7 days before ISRO deadline',
    reason: 'Tracked saved opportunity',
    createdAtIso: '2026-11-01T10:00:00.000Z',
    updatedAtIso: '2026-11-01T10:00:00.000Z',
    ...overrides,
  };
}

describe('Prompt 01B.02F: Guest-to-Account Data Migration Hardening', () => {
  beforeEach(() => {
    resetGuestMigrationMemoryStores();
  });

  afterEach(() => {
    resetGuestMigrationMemoryStores();
  });

  it(
    '1. migrates guest profile, Eligibility Passport, saved opportunities, collections, tracker entries, reminders, and preferences idempotently without duplicates',
    async () => {
      const { canonicalIdentity, authUser } = createVerifiedFirebaseActor();

      const guestProfile: StudentProfile = {
        ...DEFAULT_STUDENT_PROFILE,
        institution: 'IIT Bombay',
        academicStage: 'Final Year',
        graduationYear: 2026,
        skills: ['Python', 'PyTorch', 'Distributed Systems'],
        academicScore: '9.1',
        academicScoreType: 'CGPA (10-point)',
        programmingLanguages: ['Python', 'Rust'],
        activeBacklogsCount: 0,
        ageYears: 21,
        digestFrequency: 'Weekly',
        quietHours: '23:00 - 07:00 IST',
        followedPrograms: ['opp-isro-2026'],
        lastUpdatedAt: '2026-11-02T10:00:00.000Z',
      };
      const guestApps: TrackedApplication[] = [
        makeApp({
          id: 'guest_opp-isro',
          opportunityId: 'opp-isro',
          stage: 'Preparing',
          notes: 'Draft SOP ready',
          isSavedBookmark: true,
        }),
        // Duplicate opportunityId with lower stage in guest payload must deduplicate cleanly
        makeApp({
          id: 'guest_opp-isro-dup',
          opportunityId: 'opp-isro',
          stage: 'Saved',
          notes: 'Old bookmark',
          isSavedBookmark: true,
        }),
      ];
      const guestCollections: GuestSavedCollection[] = [
        {
          id: 'col-research',
          name: 'Top Research Internships',
          description: 'Core R&D labs',
          opportunityIds: ['opp-isro', 'opp-drdo', 'opp-isro'],
          ownerUid: 'guest',
          updatedAt: '2026-11-02T10:00:00.000Z',
        },
      ];
      const guestPersonalReminders: PersonalReminder[] = [
        makePersonalReminder({ id: 'rem-lor' }),
      ];
      const guestScheduledReminders: ScheduledOpportunityReminder[] = [
        makeScheduledReminder({}),
      ];
      const guestPreferences: GuestUserPreferences = {
        digestFrequency: 'Weekly',
        quietHours: '23:00 - 07:00 IST',
        quietHoursEnabled: true,
        browserAlertsState: 'enabled',
        timezone: 'Asia/Kolkata',
        notificationReadState: {
          'notif::guest::opp-isro': {
            isRead: true,
            readAtIso: '2026-11-02T09:00:00.000Z',
          },
        },
        ownerUid: 'guest',
        updatedAt: '2026-11-02T10:00:00.000Z',
      };

      saveGuestProfileToStorage(guestProfile);
      saveGuestApplicationsToStorage(guestApps);
      saveGuestCollectionsToStorage(guestCollections);
      saveGuestPersonalRemindersToStorage(guestPersonalReminders);
      saveGuestScheduledRemindersToStorage(guestScheduledReminders);
      saveGuestPreferencesToStorage(guestPreferences);

      // Deterministic in-memory cloud repository
      let persistCalls = 0;
      let cloudProfile: StudentProfile | null = null;
      let cloudApps: TrackedApplication[] = [];
      let cloudCollections: GuestSavedCollection[] = [];
      let cloudPersonalReminders: PersonalReminder[] = [];
      let cloudScheduledReminders: ScheduledOpportunityReminder[] = [];
      let cloudPreferences: GuestUserPreferences | null = null;

      const firstRun = await executeGuestToAccountMigration({
        authUser,
        canonicalIdentity,
        syncBridgeAvailable: true,
        guestProfile: loadGuestProfileFromStorage(),
        guestApps: loadGuestApplicationsFromStorage(),
        guestCollections: loadGuestCollectionsFromStorage(),
        guestPersonalReminders: loadGuestPersonalRemindersFromStorage(),
        guestScheduledReminders: loadGuestScheduledRemindersFromStorage(),
        guestPreferences: loadGuestPreferencesFromStorage(),
        accountProfile: cloudProfile,
        accountApps: cloudApps,
        accountCollections: cloudCollections,
        accountPersonalReminders: cloudPersonalReminders,
        accountScheduledReminders: cloudScheduledReminders,
        accountPreferences: cloudPreferences,
        persistAccountData: async (payload) => {
          persistCalls += 1;
          if (payload.shouldWriteProfile) cloudProfile = payload.mergedProfile;
          cloudApps = [...(payload.appsToUpsert || [])];
          cloudCollections = [...(payload.collectionsToUpsert || [])];
          cloudPersonalReminders = [...(payload.personalRemindersToUpsert || [])];
          cloudScheduledReminders = [...(payload.scheduledRemindersToUpsert || [])];
          if (payload.shouldWritePreferences) {
            cloudPreferences = payload.mergedPreferences ?? null;
          }
        },
      });

      expect(firstRun.report.migrated).toBe(true);
      expect(firstRun.report.syncAvailable).toBe(true);
      expect(firstRun.report.pendingSync).toBe(false);
      expect(firstRun.report.uid).toBe(authUser.uid);
      expect(firstRun.report.applicationsMergedCount).toBe(1);
      expect(firstRun.report.collectionsMergedCount).toBe(1);
      expect(firstRun.report.remindersMergedCount).toBe(2);
      expect(firstRun.report.preferencesMerged).toBe(true);
      expect(persistCalls).toBe(1);

      // Extended Eligibility Passport fields preserved
      expect(firstRun.mergedProfile.uid).toBe(authUser.uid);
      expect(firstRun.mergedProfile.academicScore).toBe('9.1');
      expect(firstRun.mergedProfile.programmingLanguages).toEqual(['Python', 'Rust']);
      expect(firstRun.mergedProfile.activeBacklogsCount).toBe(0);
      expect(firstRun.mergedProfile.ageYears).toBe(21);

      // Deduplicated collections & re-keyed reminders/preferences
      expect(firstRun.mergedCollections).toHaveLength(1);
      expect(firstRun.mergedCollections[0]?.opportunityIds).toEqual([
        'opp-isro',
        'opp-drdo',
      ]);
      expect(firstRun.mergedCollections[0]?.ownerUid).toBe(authUser.uid);
      expect(firstRun.mergedPersonalReminders[0]?.userId).toBe(authUser.uid);
      expect(firstRun.mergedScheduledReminders[0]?.studentUid).toBe(authUser.uid);
      expect(firstRun.mergedScheduledReminders[0]?.idempotencyKey).toBe(
        `${authUser.uid}::opp-isro::2026::v1::7d`
      );
      expect(
        firstRun.mergedPreferences?.notificationReadState?.[
          `notif::${authUser.uid}::opp-isro`
        ]?.isRead
      ).toBe(true);

      // Guest storage cleared ONLY after confirmed durable persistence
      expect(loadGuestApplicationsFromStorage()).toHaveLength(0);
      expect(loadGuestCollectionsFromStorage()).toHaveLength(0);
      expect(loadGuestPersonalRemindersFromStorage()).toHaveLength(0);
      expect(loadGuestScheduledRemindersFromStorage()).toHaveLength(0);
      expect(loadGuestPreferencesFromStorage()).toBeNull();

      // Repeated migration with identical payload is completely idempotent (zero duplicate writes or records)
      const secondRun = await executeGuestToAccountMigration({
        authUser,
        canonicalIdentity,
        syncBridgeAvailable: true,
        guestProfile,
        guestApps,
        guestCollections,
        guestPersonalReminders,
        guestScheduledReminders,
        guestPreferences,
        accountProfile: cloudProfile,
        accountApps: cloudApps,
        accountCollections: cloudCollections,
        accountPersonalReminders: cloudPersonalReminders,
        accountScheduledReminders: cloudScheduledReminders,
        accountPreferences: cloudPreferences,
        persistAccountData: async () => {
          persistCalls += 1;
        },
      });

      expect(secondRun.report.migrated).toBe(true);
      expect(persistCalls).toBe(1);
      expect(secondRun.mergedApps).toHaveLength(1);
      expect(secondRun.mergedCollections).toHaveLength(1);
      expect(secondRun.mergedPersonalReminders).toHaveLength(1);
      expect(secondRun.mergedScheduledReminders).toHaveLength(1);
      expect(verifyZeroSensitiveCredentialsInStorage().clean).toBe(true);
    },
    5000
  );

  it(
    '2. resolves conflicts deterministically and preserves newer cloud records across profile, applications, collections, reminders, and preferences',
    () => {
      const { authUser } = createVerifiedFirebaseActor('uid-cloud-newer');

      // Profile: newer cloud institution & CGPA win; non-conflicting guest skill & missing certification merge in
      const olderGuestProfile: StudentProfile = {
        ...DEFAULT_STUDENT_PROFILE,
        institution: 'Old Guest College',
        academicScore: '8.0',
        skills: [...DEFAULT_STUDENT_PROFILE.skills, 'GraphQL'],
        certifications: ['AWS Cloud Practitioner'],
        lastUpdatedAt: '2026-11-01T08:00:00.000Z',
      };
      const newerCloudProfile: StudentProfile = {
        ...DEFAULT_STUDENT_PROFILE,
        uid: authUser.uid,
        displayName: 'Ananya Verma',
        institution: 'IIT Madras',
        academicScore: '9.4',
        skills: ['TypeScript', 'Go'],
        lastUpdatedAt: '2026-11-05T12:00:00.000Z',
      };

      const profMerge = mergeGuestAndAccountProfile(
        olderGuestProfile,
        newerCloudProfile,
        authUser,
        DEFAULT_STUDENT_PROFILE,
        {
          guestUpdatedAtMs: Date.parse('2026-11-01T08:00:00.000Z'),
          accountUpdatedAtMs: Date.parse('2026-11-05T12:00:00.000Z'),
        }
      );
      expect(profMerge.mergedProfile.institution).toBe('IIT Madras');
      expect(profMerge.mergedProfile.academicScore).toBe('9.4');
      expect(profMerge.mergedProfile.skills).toContain('Go');
      expect(profMerge.mergedProfile.skills).toContain('GraphQL');
      expect(profMerge.mergedProfile.certifications).toEqual([
        'AWS Cloud Practitioner',
      ]);
      expect(profMerge.conflictsResolved).toBeGreaterThanOrEqual(2);

      // Applications: newer cloud record preserves cloud stage even if guest had stale higher/different stage
      const olderGuestApp = makeApp({
        opportunityId: 'opp-step',
        stage: 'Interview',
        notes: 'Guest prep checklist',
        updatedAt: '2026-11-01T09:00:00.000Z',
      });
      const newerCloudApp = makeApp({
        id: `${authUser.uid}_opp-step`,
        userId: authUser.uid,
        opportunityId: 'opp-step',
        stage: 'Applied',
        notes: 'Updated on phone after portal reset',
        updatedAt: '2026-11-06T15:00:00.000Z',
      });
      const appMerge = mergeGuestAndAccountApplications(
        [olderGuestApp],
        [newerCloudApp],
        authUser.uid
      );
      expect(appMerge.mergedApps).toHaveLength(1);
      expect(appMerge.mergedApps[0]?.stage).toBe('Applied'); // Newer cloud stage preserved!
      expect(appMerge.mergedApps[0]?.notes).toContain('Updated on phone');
      expect(appMerge.mergedApps[0]?.notes).toContain('Guest prep checklist');

      // Collections: deduplicates by case-insensitive name, preserves newer cloud description, unions opportunity IDs
      const colMerge = mergeGuestAndAccountCollections(
        [
          {
            id: 'guest-col-1',
            name: 'summer internships',
            description: 'Older guest description',
            opportunityIds: ['opp-a', 'opp-b'],
            updatedAt: '2026-11-01T00:00:00.000Z',
          },
        ],
        [
          {
            id: 'cloud-col-1',
            name: 'Summer Internships',
            description: 'Newer cloud curated description',
            opportunityIds: ['opp-b', 'opp-c'],
            ownerUid: authUser.uid,
            updatedAt: '2026-11-05T00:00:00.000Z',
          },
        ],
        authUser.uid
      );
      expect(colMerge.mergedCollections).toHaveLength(1);
      expect(colMerge.mergedCollections[0]?.description).toBe(
        'Newer cloud curated description'
      );
      expect(colMerge.mergedCollections[0]?.opportunityIds).toEqual([
        'opp-b',
        'opp-c',
        'opp-a',
      ]);

      // Personal & Scheduled Reminders: newer cloud reminder state wins (no overwrite of snoozed/completed cloud state)
      const remMerge = mergeGuestAndAccountPersonalReminders(
        [
          makePersonalReminder({
            id: 'rem-1',
            completed: false,
            updatedAt: '2026-11-01T10:00:00.000Z',
          }),
        ],
        [
          makePersonalReminder({
            id: 'rem-1',
            userId: authUser.uid,
            completed: true,
            completedAt: '2026-11-04T10:00:00.000Z',
            updatedAt: '2026-11-04T10:00:00.000Z',
          }),
        ],
        authUser.uid
      );
      expect(remMerge.mergedReminders).toHaveLength(1);
      expect(remMerge.mergedReminders[0]?.completed).toBe(true);
      expect(remMerge.toUpsert).toHaveLength(0);

      const schedMerge = mergeGuestAndAccountScheduledReminders(
        [
          makeScheduledReminder({
            status: 'scheduled',
            enabled: true,
            updatedAtIso: '2026-11-01T10:00:00.000Z',
          }),
        ],
        [
          makeScheduledReminder({
            studentUid: authUser.uid,
            idempotencyKey: `${authUser.uid}::opp-isro::2026::v1::7d`,
            status: 'snoozed',
            snoozedUntilDateKey: '2026-12-10',
            enabled: false,
            updatedAtIso: '2026-11-05T10:00:00.000Z',
          }),
        ],
        authUser.uid
      );
      expect(schedMerge.mergedReminders).toHaveLength(1);
      expect(schedMerge.mergedReminders[0]?.status).toBe('snoozed');
      expect(schedMerge.mergedReminders[0]?.enabled).toBe(false);
      expect(schedMerge.toUpsert).toHaveLength(0);

      // Preferences: newer cloud preferences win
      const prefMerge = mergeGuestAndAccountPreferences(
        {
          digestFrequency: 'Daily',
          quietHours: '21:00 - 06:00 IST',
          updatedAt: '2026-11-01T00:00:00.000Z',
        },
        {
          digestFrequency: 'Closing Soon Only',
          quietHours: '23:30 - 07:30 IST',
          ownerUid: authUser.uid,
          updatedAt: '2026-11-06T00:00:00.000Z',
        },
        authUser.uid
      );
      expect(prefMerge.mergedPreferences?.digestFrequency).toBe(
        'Closing Soon Only'
      );
      expect(prefMerge.mergedPreferences?.quietHours).toBe('23:30 - 07:30 IST');
    },
    5000
  );

  it(
    '3. retains ALL pending guest data and reports sync unavailable for Supabase-only sessions without a persistence bridge (never simulates cloud migration)',
    async () => {
      const { canonicalIdentity, authUser } = createSupabaseNoBridgeActor();

      saveGuestProfileToStorage({
        ...DEFAULT_STUDENT_PROFILE,
        institution: 'NIT Trichy',
        skills: ['C++', 'Embedded Systems'],
      });
      saveGuestApplicationsToStorage([
        makeApp({ opportunityId: 'opp-barc', stage: 'Preparing' }),
      ]);
      saveGuestCollectionsToStorage([
        {
          id: 'col-psu',
          name: 'PSU & Core Engineering',
          opportunityIds: ['opp-barc'],
        },
      ]);

      let persistCalled = false;
      const outcome = await executeGuestToAccountMigration({
        authUser,
        canonicalIdentity,
        guestProfile: loadGuestProfileFromStorage(),
        guestApps: loadGuestApplicationsFromStorage(),
        guestCollections: loadGuestCollectionsFromStorage(),
        accountProfile: null,
        accountApps: [],
        persistAccountData: async () => {
          persistCalled = true;
        },
      });

      expect(persistCalled).toBe(false);
      expect(outcome.report.migrated).toBe(false);
      expect(outcome.report.syncAvailable).toBe(false);
      expect(outcome.report.pendingSync).toBe(true);
      expect(outcome.report.remainingPendingCount).toBeGreaterThan(0);
      expect(outcome.report.syncStatusMessage.toLowerCase()).toContain('unavailable');

      // Pending guest data MUST remain completely untouched in storage!
      expect(loadGuestProfileFromStorage().institution).toBe('NIT Trichy');
      expect(loadGuestApplicationsFromStorage()).toHaveLength(1);
      expect(loadGuestCollectionsFromStorage()).toHaveLength(1);

      // Also verify unauthenticated/mismatched guest identity cannot migrate
      let guestPersistCalled = false;
      const guestOutcome = await executeGuestToAccountMigration({
        authUser: { ...authUser, uid: 'guest' },
        canonicalIdentity: buildGuestIdentity(),
        guestProfile: loadGuestProfileFromStorage(),
        guestApps: loadGuestApplicationsFromStorage(),
        accountProfile: null,
        accountApps: [],
        persistAccountData: async () => {
          guestPersistCalled = true;
        },
      });
      expect(guestPersistCalled).toBe(false);
      expect(guestOutcome.report.migrated).toBe(false);
      expect(guestOutcome.report.syncAvailable).toBe(false);
      expect(loadGuestApplicationsFromStorage()).toHaveLength(1);
    },
    5000
  );

  it(
    '4. preserves unconfirmed guest data on partial failure or interruption and resumes remaining items cleanly on retry without duplicate writes',
    async () => {
      const { canonicalIdentity, authUser } = createVerifiedFirebaseActor('uid-partial');

      const guestProfile: StudentProfile = {
        ...DEFAULT_STUDENT_PROFILE,
        institution: 'IIIT Hyderabad',
        skills: ['Python', 'Compilers'],
      };
      const guestApps: TrackedApplication[] = [
        makeApp({ opportunityId: 'opp-1', stage: 'Preparing' }),
        makeApp({ opportunityId: 'opp-2', stage: 'Saved' }),
      ];

      saveGuestProfileToStorage(guestProfile);
      saveGuestApplicationsToStorage(guestApps);

      const writtenProfileCalls: number[] = [];
      const writtenAppIds: string[] = [];

      // Attempt 1: Profile and opp-1 succeed durably, opp-2 fails mid-flight (partial failure)
      const attempt1 = await executeGuestToAccountMigration({
        authUser,
        canonicalIdentity,
        syncBridgeAvailable: true,
        guestProfile: loadGuestProfileFromStorage(),
        guestApps: loadGuestApplicationsFromStorage(),
        accountProfile: null,
        accountApps: [],
        persistAccountData: async ({
          shouldWriteProfile,
          appsToUpsert,
        }): Promise<GuestMigrationPersistConfirmation> => {
          const confirmation: GuestMigrationPersistConfirmation = {
            profilePersisted: !shouldWriteProfile,
            persistedApplicationIds: [],
            partialErrors: [],
          };
          if (shouldWriteProfile) {
            writtenProfileCalls.push(1);
            confirmation.profilePersisted = true;
          }
          for (const app of appsToUpsert) {
            if (app.opportunityId === 'opp-1') {
              writtenAppIds.push(app.opportunityId);
              confirmation.persistedApplicationIds?.push(app.opportunityId);
            } else {
              throw new MigrationPartialFailureError(
                'Transient Firestore timeout on opp-2',
                confirmation
              );
            }
          }
          return confirmation;
        },
      });

      expect(attempt1.report.migrated).toBe(false);
      expect(attempt1.report.syncAvailable).toBe(false);
      expect(attempt1.report.partialFailure).toBe(true);
      expect(attempt1.report.pendingSync).toBe(true);
      expect(writtenProfileCalls).toHaveLength(1);
      expect(writtenAppIds).toEqual(['opp-1']);

      // CRITICAL: Guest storage MUST NOT be deleted after partial failure!
      expect(loadGuestProfileFromStorage().institution).toBe('IIIT Hyderabad');
      expect(loadGuestApplicationsFromStorage()).toHaveLength(2);

      // Attempt 2 (retry): MUST skip already-confirmed profile and opp-1, and persist ONLY opp-2
      let retrySawShouldWriteProfile = true;
      let retrySawAppIds: string[] = [];
      const attempt2 = await executeGuestToAccountMigration({
        authUser,
        canonicalIdentity,
        syncBridgeAvailable: true,
        guestProfile: loadGuestProfileFromStorage(),
        guestApps: loadGuestApplicationsFromStorage(),
        accountProfile: null,
        accountApps: [],
        persistAccountData: async ({
          shouldWriteProfile,
          appsToUpsert,
        }): Promise<GuestMigrationPersistConfirmation> => {
          retrySawShouldWriteProfile = shouldWriteProfile;
          retrySawAppIds = appsToUpsert.map((a) => a.opportunityId);
          for (const app of appsToUpsert) {
            writtenAppIds.push(app.opportunityId);
          }
          return {
            profilePersisted: true,
            persistedApplicationIds: appsToUpsert.map((a) => a.opportunityId),
          };
        },
      });

      expect(retrySawShouldWriteProfile).toBe(false);
      expect(retrySawAppIds).toEqual(['opp-2']);
      expect(writtenProfileCalls).toHaveLength(1);
      expect(writtenAppIds).toEqual(['opp-1', 'opp-2']); // Zero duplicate writes!
      expect(attempt2.report.migrated).toBe(true);
      expect(attempt2.report.syncAvailable).toBe(true);
      expect(attempt2.report.partialFailure).toBe(false);

      // NOW that 100% of items are durably confirmed, guest storage is safely cleared
      expect(loadGuestApplicationsFromStorage()).toHaveLength(0);
    },
    5000
  );

  it(
    '5. coalesces concurrent sign-in / duplicate listener migrations via single-flight locking without duplicate writes',
    async () => {
      const { canonicalIdentity, authUser } = createVerifiedFirebaseActor('uid-concurrent');

      saveGuestProfileToStorage({
        ...DEFAULT_STUDENT_PROFILE,
        institution: 'IIT Kanpur',
      });
      saveGuestApplicationsToStorage([
        makeApp({ opportunityId: 'opp-gsoc', stage: 'Preparing' }),
      ]);

      let persistCalls = 0;
      const persistAccountData = async () => {
        persistCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 25));
      };

      const guestProf = loadGuestProfileFromStorage();
      const guestApps = loadGuestApplicationsFromStorage();

      // Launch 3 concurrent migrations for the same canonical UID
      const [res1, res2, res3] = await Promise.all([
        executeGuestToAccountMigration({
          authUser,
          canonicalIdentity,
          syncBridgeAvailable: true,
          guestProfile: guestProf,
          guestApps,
          accountProfile: null,
          accountApps: [],
          persistAccountData,
        }),
        executeGuestToAccountMigration({
          authUser,
          canonicalIdentity,
          syncBridgeAvailable: true,
          guestProfile: guestProf,
          guestApps,
          accountProfile: null,
          accountApps: [],
          persistAccountData,
        }),
        executeGuestToAccountMigration({
          authUser,
          canonicalIdentity,
          syncBridgeAvailable: true,
          guestProfile: guestProf,
          guestApps,
          accountProfile: null,
          accountApps: [],
          persistAccountData,
        }),
      ]);

      expect(persistCalls).toBe(1);
      expect(res1.report.migrated).toBe(true);
      expect(res2.report.migrated).toBe(true);
      expect(res3.report.migrated).toBe(true);
      expect(res1.mergedApps).toHaveLength(1);
    },
    5000
  );

  it(
    '6. distinguishes genuine anonymous guest data from previous authenticated users cached data and NEVER imports another users private records',
    async () => {
      // Scenario A: User A (e.g. Supabase-only) cached local records tagged as authenticated_cache.
      // Even if LAST_AUTHENTICATED_UID_KEY is null/cleared, User B must NEVER inherit User A's private records!
      saveGuestProfileToStorage(
        {
          ...DEFAULT_STUDENT_PROFILE,
          institution: 'User A Secret University',
          academicScore: '9.9',
        },
        { ownerType: 'authenticated_cache', ownerUid: 'user-A' }
      );
      saveGuestApplicationsToStorage(
        [
          makeApp({
            opportunityId: 'opp-user-a-private',
            notes: 'User A private fellowship essay',
          }),
        ],
        { ownerType: 'authenticated_cache', ownerUid: 'user-A' }
      );
      saveGuestCollectionsToStorage(
        [
          {
            id: 'col-user-a',
            name: 'User A Private List',
            opportunityIds: ['opp-user-a-private'],
          },
        ],
        { ownerType: 'authenticated_cache', ownerUid: 'user-A' }
      );
      saveGuestPersonalRemindersToStorage(
        [makePersonalReminder({ id: 'rem-user-a', title: 'User A interview prep' })],
        { ownerType: 'authenticated_cache', ownerUid: 'user-A' }
      );
      saveGuestPreferencesToStorage(
        {
          digestFrequency: 'Paused',
          notificationReadState: {
            'notif::user-A::opp-user-a-private': { isRead: true },
          },
        },
        { ownerType: 'authenticated_cache', ownerUid: 'user-A' }
      );
      // Explicitly clear last authenticated UID to prove ownership envelope protects even after key reset
      setLastAuthenticatedUid(null);

      const userB = createVerifiedFirebaseActor('user-B', 'userb@iitd.ac.in');
      const userBMigration = await executeGuestToAccountMigration({
        authUser: userB.authUser,
        canonicalIdentity: userB.canonicalIdentity,
        syncBridgeAvailable: true,
        guestProfile: loadGuestProfileFromStorage(),
        guestApps: loadGuestApplicationsFromStorage(),
        guestCollections: loadGuestCollectionsFromStorage(),
        guestPersonalReminders: loadGuestPersonalRemindersFromStorage(),
        guestPreferences: loadGuestPreferencesFromStorage(),
        accountProfile: null,
        accountApps: [],
        persistAccountData: async () => {},
      });

      expect(userBMigration.report.skippedForeignUserData).toBe(true);
      expect(userBMigration.mergedProfile.institution).toBe(
        DEFAULT_STUDENT_PROFILE.institution
      );
      expect(userBMigration.mergedProfile.academicScore).toBeUndefined();
      expect(userBMigration.mergedApps).toHaveLength(0);
      expect(userBMigration.mergedCollections).toHaveLength(0);
      expect(userBMigration.mergedPersonalReminders).toHaveLength(0);
      expect(userBMigration.mergedPreferences).toBeNull();

      // Scenario B: Mixed records where anonymous guest data coexists with stray foreign-user records
      resetGuestMigrationMemoryStores();
      const userC = createVerifiedFirebaseActor('user-C', 'userc@iisc.ac.in');
      const mixedMigration = await executeGuestToAccountMigration({
        authUser: userC.authUser,
        canonicalIdentity: userC.canonicalIdentity,
        syncBridgeAvailable: true,
        guestProfile: {
          ...DEFAULT_STUDENT_PROFILE,
          uid: 'guest',
          institution: 'IISc Bengaluru',
        },
        guestApps: [
          makeApp({
            userId: 'guest',
            opportunityId: 'opp-anon-guest',
            notes: 'Genuine guest bookmark',
          }),
          makeApp({
            userId: 'user-X-foreign',
            opportunityId: 'opp-foreign-leak',
            notes: 'Should NEVER be imported',
          }),
        ],
        guestCollections: [
          {
            id: 'col-guest',
            name: 'Guest List',
            opportunityIds: ['opp-anon-guest'],
            ownerUid: 'guest',
          },
          {
            id: 'col-foreign',
            name: 'Foreign List',
            opportunityIds: ['opp-foreign-leak'],
            ownerUid: 'user-X-foreign',
          },
        ],
        guestPersonalReminders: [
          makePersonalReminder({
            id: 'rem-guest',
            userId: 'guest',
            title: 'Guest deadline reminder',
          }),
          makePersonalReminder({
            id: 'rem-foreign',
            userId: 'user-X-foreign',
            title: 'Foreign private reminder',
          }),
        ],
        guestScheduledReminders: [
          makeScheduledReminder({ studentUid: 'guest' }),
          makeScheduledReminder({
            id: 'srem-foreign',
            idempotencyKey: 'user-X-foreign::opp-foreign::2026::v1::3d',
            studentUid: 'user-X-foreign',
            opportunityId: 'opp-foreign',
          }),
        ],
        guestPreferences: {
          digestFrequency: 'Weekly',
          ownerUid: 'guest',
          notificationReadState: {
            'notif::guest::opp-anon-guest': { isRead: true },
            'notif::user-X-foreign::opp-foreign-leak': { isRead: true },
          },
        },
        accountProfile: null,
        accountApps: [],
        persistAccountData: async () => {},
      });

      expect(mixedMigration.report.skippedForeignUserData).toBe(true);
      expect(mixedMigration.mergedProfile.institution).toBe('IISc Bengaluru');
      expect(mixedMigration.mergedApps.map((a) => a.opportunityId)).toEqual([
        'opp-anon-guest',
      ]);
      expect(mixedMigration.mergedCollections.map((c) => c.name)).toEqual([
        'Guest List',
      ]);
      expect(mixedMigration.mergedPersonalReminders.map((r) => r.title)).toEqual([
        'Guest deadline reminder',
      ]);
      expect(mixedMigration.mergedScheduledReminders).toHaveLength(1);
      expect(
        Object.keys(mixedMigration.mergedPreferences?.notificationReadState || {})
      ).toEqual([`notif::${userC.authUser.uid}::opp-anon-guest`]);
    },
    5000
  );
});
