import {
  ApplicationStage,
  DEFAULT_STUDENT_PROFILE,
  StudentProfile,
  TrackedApplication,
} from '@/lib/opportunities-data';
import {
  AuthenticatedUserSummary,
  GuestMigrationReport,
} from '@/lib/auth/auth-types';
import {
  sanitizeId,
  sanitizeString,
  sanitizeStringArray,
} from '@/lib/firebase';

export const GUEST_PROFILE_STORAGE_KEY = 'or_profile_v1';
export const GUEST_APPS_STORAGE_KEY = 'or_apps_v1';
export const MIGRATION_LEDGER_STORAGE_KEY = 'maukaloop_migration_ledger_v1';
export const LAST_AUTHENTICATED_UID_KEY = 'maukaloop_last_uid_v1';

// In-memory fallback stores for non-DOM test environments (e.g. bun test)
let memoryGuestProfile: StudentProfile | null = null;
let memoryGuestApps: TrackedApplication[] = [];
let memoryMigrationLedger: Record<string, string> = {};
let memoryLastAuthUid: string | null = null;

const STAGE_PROGRESSION_RANK: Record<ApplicationStage, number> = {
  Saved: 1,
  Interested: 2,
  Preparing: 3,
  Applied: 4,
  Assessment: 5,
  Interview: 6,
  Selected: 7,
  Rejected: 7,
  Withdrawn: 7,
};

function hasLocalStorage(): boolean {
  try {
    return typeof window !== 'undefined' && Boolean(window.localStorage);
  } catch {
    return false;
  }
}

/**
 * Resets in-memory test stores (used in automated unit tests).
 */
export function resetGuestMigrationMemoryStores(): void {
  memoryGuestProfile = null;
  memoryGuestApps = [];
  memoryMigrationLedger = {};
  memoryLastAuthUid = null;
  if (hasLocalStorage()) {
    try {
      window.localStorage.removeItem(GUEST_PROFILE_STORAGE_KEY);
      window.localStorage.removeItem(GUEST_APPS_STORAGE_KEY);
      window.localStorage.removeItem(MIGRATION_LEDGER_STORAGE_KEY);
      window.localStorage.removeItem(LAST_AUTHENTICATED_UID_KEY);
    } catch {
      // Ignore storage access errors
    }
  }
}

/**
 * Loads guest Opportunity Passport from localStorage or memory fallback.
 */
export function loadGuestProfileFromStorage(): StudentProfile {
  if (hasLocalStorage()) {
    try {
      const raw = window.localStorage.getItem(GUEST_PROFILE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StudentProfile>;
        const profile: StudentProfile = {
          ...DEFAULT_STUDENT_PROFILE,
          ...parsed,
          uid: 'guest',
          skills: Array.isArray(parsed.skills)
            ? parsed.skills
            : DEFAULT_STUDENT_PROFILE.skills,
          interests: Array.isArray(parsed.interests)
            ? parsed.interests
            : DEFAULT_STUDENT_PROFILE.interests,
          preferredLocations: Array.isArray(parsed.preferredLocations)
            ? parsed.preferredLocations
            : DEFAULT_STUDENT_PROFILE.preferredLocations,
          preferredWorkModes: Array.isArray(parsed.preferredWorkModes)
            ? parsed.preferredWorkModes
            : DEFAULT_STUDENT_PROFILE.preferredWorkModes,
          qualifiedExams: Array.isArray(parsed.qualifiedExams)
            ? parsed.qualifiedExams
            : DEFAULT_STUDENT_PROFILE.qualifiedExams,
          followedPrograms: Array.isArray(parsed.followedPrograms)
            ? parsed.followedPrograms
            : DEFAULT_STUDENT_PROFILE.followedPrograms,
          hiddenOpportunityIds: Array.isArray(parsed.hiddenOpportunityIds)
            ? parsed.hiddenOpportunityIds
            : DEFAULT_STUDENT_PROFILE.hiddenOpportunityIds,
        };
        memoryGuestProfile = profile;
        return profile;
      }
    } catch {
      // Fallback to memory store
    }
  }
  return memoryGuestProfile
    ? { ...memoryGuestProfile }
    : { ...DEFAULT_STUDENT_PROFILE };
}

/**
 * Persists guest Opportunity Passport to localStorage and memory.
 * Never persists sensitive credentials, passwords, or OTPs.
 */
export function saveGuestProfileToStorage(profile: StudentProfile): void {
  const safeGuestProfile: StudentProfile = {
    uid: 'guest',
    displayName: sanitizeString(profile.displayName, 100, DEFAULT_STUDENT_PROFILE.displayName),
    email: DEFAULT_STUDENT_PROFILE.email,
    academicStage: profile.academicStage,
    degree: sanitizeString(profile.degree, 60, DEFAULT_STUDENT_PROFILE.degree),
    branch: sanitizeString(profile.branch, 80, DEFAULT_STUDENT_PROFILE.branch),
    institution: sanitizeString(profile.institution, 140, DEFAULT_STUDENT_PROFILE.institution),
    graduationYear: profile.graduationYear,
    experienceMonths: profile.experienceMonths,
    skills: sanitizeStringArray(profile.skills, 20, 50),
    interests: sanitizeStringArray(
      profile.interests,
      15,
      50
    ) as StudentProfile['interests'],
    preferredLocations: sanitizeStringArray(profile.preferredLocations, 10, 50),
    preferredWorkModes: sanitizeStringArray(
      profile.preferredWorkModes,
      5,
      20
    ) as StudentProfile['preferredWorkModes'],
    qualifiedExams: sanitizeStringArray(profile.qualifiedExams, 10, 40),
    digestFrequency: profile.digestFrequency,
    quietHours: sanitizeString(profile.quietHours, 40, DEFAULT_STUDENT_PROFILE.quietHours),
    followedPrograms: sanitizeStringArray(profile.followedPrograms, 20, 80),
    hiddenOpportunityIds: sanitizeStringArray(profile.hiddenOpportunityIds, 50, 128),
    onboardingCompleted: Boolean(profile.onboardingCompleted),
  };

  memoryGuestProfile = safeGuestProfile;
  if (hasLocalStorage()) {
    try {
      window.localStorage.setItem(
        GUEST_PROFILE_STORAGE_KEY,
        JSON.stringify(safeGuestProfile)
      );
    } catch {
      // Ignore storage quota errors
    }
  }
}

/**
 * Loads guest Tracked Applications from localStorage or memory fallback.
 */
export function loadGuestApplicationsFromStorage(): TrackedApplication[] {
  if (hasLocalStorage()) {
    try {
      const raw = window.localStorage.getItem(GUEST_APPS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const validApps = parsed.filter(
            (item): item is TrackedApplication =>
              Boolean(item && typeof item.opportunityId === 'string')
          );
          memoryGuestApps = validApps;
          return [...validApps];
        }
      }
    } catch {
      // Fallback to memory store
    }
  }
  return [...memoryGuestApps];
}

/**
 * Persists guest Tracked Applications to localStorage and memory.
 */
export function saveGuestApplicationsToStorage(apps: TrackedApplication[]): void {
  const safeApps = apps.map((app) => ({
    ...app,
    id: sanitizeId(`guest_${app.opportunityId}`),
    userId: 'guest',
    opportunityId: sanitizeId(app.opportunityId),
    opportunityTitle: sanitizeString(app.opportunityTitle, 160, 'Opportunity'),
    organization: sanitizeString(app.organization, 120, 'Organization'),
    category: sanitizeString(app.category, 40, 'Internships'),
    deadline: sanitizeString(app.deadline, 40, 'Rolling'),
    officialUrl: sanitizeString(app.officialUrl, 300, 'https://india.gov.in'),
    notes: sanitizeString(app.notes, 1000, ''),
    reminderDate: sanitizeString(app.reminderDate, 40, ''),
  }));

  memoryGuestApps = safeApps;
  if (hasLocalStorage()) {
    try {
      window.localStorage.setItem(GUEST_APPS_STORAGE_KEY, JSON.stringify(safeApps));
    } catch {
      // Ignore quota errors
    }
  }
}

export function clearGuestDataFromStorage(): void {
  memoryGuestProfile = null;
  memoryGuestApps = [];
  if (hasLocalStorage()) {
    try {
      window.localStorage.removeItem(GUEST_PROFILE_STORAGE_KEY);
      window.localStorage.removeItem(GUEST_APPS_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }
}

export function getLastAuthenticatedUid(): string | null {
  if (hasLocalStorage()) {
    try {
      return window.localStorage.getItem(LAST_AUTHENTICATED_UID_KEY) || memoryLastAuthUid;
    } catch {
      return memoryLastAuthUid;
    }
  }
  return memoryLastAuthUid;
}

export function setLastAuthenticatedUid(uid: string | null): void {
  memoryLastAuthUid = uid;
  if (hasLocalStorage()) {
    try {
      if (uid) {
        window.localStorage.setItem(LAST_AUTHENTICATED_UID_KEY, uid);
      } else {
        window.localStorage.removeItem(LAST_AUTHENTICATED_UID_KEY);
      }
    } catch {
      // Ignore
    }
  }
}

function getMigrationLedger(): Record<string, string> {
  if (hasLocalStorage()) {
    try {
      const raw = window.localStorage.getItem(MIGRATION_LEDGER_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, string>;
        memoryMigrationLedger = parsed;
        return parsed;
      }
    } catch {
      // Fallback
    }
  }
  return { ...memoryMigrationLedger };
}

function saveMigrationLedger(ledger: Record<string, string>): void {
  memoryMigrationLedger = { ...ledger };
  if (hasLocalStorage()) {
    try {
      window.localStorage.setItem(MIGRATION_LEDGER_STORAGE_KEY, JSON.stringify(ledger));
    } catch {
      // Ignore
    }
  }
}

/**
 * Checks whether a guest profile differs meaningfully from DEFAULT_STUDENT_PROFILE.
 */
export function isGuestProfileCustomized(
  guest: StudentProfile,
  defaults: StudentProfile = DEFAULT_STUDENT_PROFILE
): boolean {
  if (guest.academicStage !== defaults.academicStage) return true;
  if (guest.degree !== defaults.degree) return true;
  if (guest.branch !== defaults.branch) return true;
  if (guest.institution !== defaults.institution) return true;
  if (guest.graduationYear !== defaults.graduationYear) return true;
  if (guest.experienceMonths !== defaults.experienceMonths) return true;
  if (guest.digestFrequency !== defaults.digestFrequency) return true;
  if (guest.quietHours !== defaults.quietHours) return true;
  if (JSON.stringify(guest.skills) !== JSON.stringify(defaults.skills)) return true;
  if (JSON.stringify(guest.interests) !== JSON.stringify(defaults.interests)) return true;
  if (
    JSON.stringify(guest.preferredLocations) !==
    JSON.stringify(defaults.preferredLocations)
  ) {
    return true;
  }
  if (
    JSON.stringify(guest.preferredWorkModes) !==
    JSON.stringify(defaults.preferredWorkModes)
  ) {
    return true;
  }
  if (JSON.stringify(guest.qualifiedExams) !== JSON.stringify(defaults.qualifiedExams)) {
    return true;
  }
  if (
    JSON.stringify(guest.followedPrograms) !==
    JSON.stringify(defaults.followedPrograms)
  ) {
    return true;
  }
  if (guest.hiddenOpportunityIds.length > 0) return true;
  return false;
}

/**
 * Deterministic Profile Merge Policy (Prompt 10 Section 9):
 * - Never overwrites richer account data with empty or default guest values.
 * - If account profile does not exist yet (new user), seeds from guest profile + auth user identity.
 * - If account profile exists, keeps account scalar values unless account is still at default and guest was customized.
 * - Unions non-default guest array items (skills, exams, followedPrograms, hiddenOpportunityIds) into account arrays within schema bounds.
 */
export function mergeGuestAndAccountProfile(
  guest: StudentProfile,
  account: StudentProfile | null,
  authUser: Pick<AuthenticatedUserSummary, 'uid' | 'displayName' | 'email'>,
  defaults: StudentProfile = DEFAULT_STUDENT_PROFILE
): {
  mergedProfile: StudentProfile;
  hadGuestChanges: boolean;
  conflictsResolved: number;
} {
  const guestCustomized = isGuestProfileCustomized(guest, defaults);
  const resolvedDisplayName = sanitizeString(
    account?.displayName && account.displayName !== 'Student' && account.displayName !== defaults.displayName
      ? account.displayName
      : authUser.displayName ||
          (guest.displayName !== defaults.displayName ? guest.displayName : 'Student'),
    100,
    'Student'
  );
  const resolvedEmail = sanitizeString(
    account?.email && account.email !== 'student@campus.ac.in'
      ? account.email
      : authUser.email || 'student@campus.ac.in',
    150,
    'student@campus.ac.in'
  );

  // Case A: Brand-new account with no existing Firestore profile document
  if (!account) {
    const mergedNew: StudentProfile = {
      ...guest,
      uid: authUser.uid,
      displayName: resolvedDisplayName,
      email: resolvedEmail,
      onboardingCompleted: true,
    };
    return {
      mergedProfile: mergedNew,
      hadGuestChanges: guestCustomized,
      conflictsResolved: 0,
    };
  }

  // Case B: Existing account profile exists — protect richer account fields from default/empty guest values
  if (!guestCustomized) {
    return {
      mergedProfile: {
        ...account,
        uid: authUser.uid,
        displayName: resolvedDisplayName,
        email: resolvedEmail,
      },
      hadGuestChanges: false,
      conflictsResolved: 0,
    };
  }

  let conflictsResolved = 0;

  const pickScalar = <T>(
    accountVal: T,
    guestVal: T,
    defaultVal: T,
    isEmpty?: (val: T) => boolean
  ): T => {
    const guestChanged = guestVal !== defaultVal && !(isEmpty && isEmpty(guestVal));
    const accountChanged = accountVal !== defaultVal && !(isEmpty && isEmpty(accountVal));

    if (accountChanged && guestChanged && accountVal !== guestVal) {
      conflictsResolved += 1;
      // Preserve existing richer account value
      return accountVal;
    }
    if (!accountChanged && guestChanged) {
      return guestVal;
    }
    return accountVal;
  };

  // Merge arrays by preserving all account items and adding only explicitly added (non-default) guest items
  const mergeLists = (
    accountList: string[],
    guestList: string[],
    defaultList: string[],
    maxItems: number,
    maxItemLen: number
  ): string[] => {
    const guestAdded = guestList.filter((item) => !defaultList.includes(item));
    const combined = Array.from(new Set([...accountList, ...guestAdded]));
    return sanitizeStringArray(combined, maxItems, maxItemLen);
  };

  const mergedProfile: StudentProfile = {
    uid: authUser.uid,
    displayName: resolvedDisplayName,
    email: resolvedEmail,
    academicStage: pickScalar(
      account.academicStage,
      guest.academicStage,
      defaults.academicStage
    ),
    degree: pickScalar(account.degree, guest.degree, defaults.degree, (v) => !v.trim()),
    branch: pickScalar(account.branch, guest.branch, defaults.branch, (v) => !v.trim()),
    institution: pickScalar(
      account.institution,
      guest.institution,
      defaults.institution,
      (v) => !v.trim()
    ),
    graduationYear: pickScalar(
      account.graduationYear,
      guest.graduationYear,
      defaults.graduationYear
    ),
    experienceMonths: pickScalar(
      account.experienceMonths,
      guest.experienceMonths,
      defaults.experienceMonths
    ),
    skills: mergeLists(account.skills, guest.skills, defaults.skills, 20, 50),
    interests: mergeLists(
      account.interests,
      guest.interests,
      defaults.interests,
      15,
      50
    ) as StudentProfile['interests'],
    preferredLocations: mergeLists(
      account.preferredLocations,
      guest.preferredLocations,
      defaults.preferredLocations,
      10,
      50
    ),
    preferredWorkModes: mergeLists(
      account.preferredWorkModes,
      guest.preferredWorkModes,
      defaults.preferredWorkModes,
      5,
      20
    ) as StudentProfile['preferredWorkModes'],
    qualifiedExams: mergeLists(
      account.qualifiedExams,
      guest.qualifiedExams,
      defaults.qualifiedExams,
      10,
      40
    ),
    digestFrequency: pickScalar(
      account.digestFrequency,
      guest.digestFrequency,
      defaults.digestFrequency
    ),
    quietHours: pickScalar(
      account.quietHours,
      guest.quietHours,
      defaults.quietHours,
      (v) => !v.trim()
    ),
    followedPrograms: mergeLists(
      account.followedPrograms,
      guest.followedPrograms,
      defaults.followedPrograms,
      20,
      80
    ),
    hiddenOpportunityIds: mergeLists(
      account.hiddenOpportunityIds,
      guest.hiddenOpportunityIds,
      defaults.hiddenOpportunityIds,
      50,
      128
    ),
    onboardingCompleted: true,
  };

  const didChangeFromAccount =
    JSON.stringify(mergedProfile) !==
    JSON.stringify({
      ...account,
      uid: authUser.uid,
      displayName: resolvedDisplayName,
      email: resolvedEmail,
    });

  return {
    mergedProfile,
    hadGuestChanges: didChangeFromAccount,
    conflictsResolved,
  };
}

/**
 * Deterministic Application Tracker Merge Policy (Prompt 10 Section 9):
 * - Matches duplicates by canonical `opportunityId`.
 * - Never overwrites a more advanced account stage (`Applied`, `Interview`, etc.) with a basic guest stage (`Saved`).
 * - Preserves private preparation notes from both guest and account without data loss.
 */
export function mergeGuestAndAccountApplications(
  guestApps: TrackedApplication[],
  accountApps: TrackedApplication[],
  uid: string
): {
  mergedApps: TrackedApplication[];
  toUpsert: TrackedApplication[];
  conflictsResolved: number;
} {
  if (!guestApps || guestApps.length === 0) {
    return {
      mergedApps: [...accountApps],
      toUpsert: [],
      conflictsResolved: 0,
    };
  }

  const accountByOppId = new Map<string, TrackedApplication>();
  accountApps.forEach((app) => {
    accountByOppId.set(app.opportunityId, app);
  });

  const toUpsert: TrackedApplication[] = [];
  let conflictsResolved = 0;

  for (const guestItem of guestApps) {
    if (!guestItem.opportunityId) continue;

    const canonicalId = sanitizeId(`${uid}_${guestItem.opportunityId}`);
    const existingAccountApp = accountByOppId.get(guestItem.opportunityId);

    if (!existingAccountApp) {
      const migratedApp: TrackedApplication = {
        ...guestItem,
        id: canonicalId,
        userId: uid,
        opportunityId: sanitizeId(guestItem.opportunityId),
        opportunityTitle: sanitizeString(guestItem.opportunityTitle, 160, 'Opportunity'),
        organization: sanitizeString(guestItem.organization, 120, 'Organization'),
        category: sanitizeString(guestItem.category, 40, 'Internships'),
        deadline: sanitizeString(guestItem.deadline, 40, 'Rolling'),
        officialUrl: sanitizeString(guestItem.officialUrl, 300, 'https://india.gov.in'),
        notes: sanitizeString(guestItem.notes, 1000, ''),
        reminderDate: sanitizeString(guestItem.reminderDate, 40, ''),
      };
      accountByOppId.set(guestItem.opportunityId, migratedApp);
      toUpsert.push(migratedApp);
    } else {
      conflictsResolved += 1;
      const acctRank = STAGE_PROGRESSION_RANK[existingAccountApp.stage] ?? 1;
      const guestRank = STAGE_PROGRESSION_RANK[guestItem.stage] ?? 1;
      const winningStage =
        guestRank > acctRank ? guestItem.stage : existingAccountApp.stage;

      const acctNotes = (existingAccountApp.notes || '').trim();
      const guestNotes = (guestItem.notes || '').trim();
      let mergedNotes = acctNotes;
      if (!acctNotes && guestNotes) {
        mergedNotes = guestNotes;
      } else if (acctNotes && guestNotes && acctNotes !== guestNotes && !acctNotes.includes(guestNotes)) {
        mergedNotes = sanitizeString(`${acctNotes} | ${guestNotes}`, 1000, acctNotes);
      }

      const mergedReminder =
        existingAccountApp.reminderDate?.trim() ||
        guestItem.reminderDate?.trim() ||
        '';

      const changed =
        winningStage !== existingAccountApp.stage ||
        mergedNotes !== acctNotes ||
        mergedReminder !== (existingAccountApp.reminderDate || '');

      if (changed) {
        const updatedApp: TrackedApplication = {
          ...existingAccountApp,
          id: existingAccountApp.id || canonicalId,
          userId: uid,
          stage: winningStage,
          notes: mergedNotes,
          reminderDate: mergedReminder,
        };
        accountByOppId.set(guestItem.opportunityId, updatedApp);
        toUpsert.push(updatedApp);
      }
    }
  }

  return {
    mergedApps: Array.from(accountByOppId.values()),
    toUpsert,
    conflictsResolved,
  };
}

export function computeGuestMigrationFingerprint(
  uid: string,
  guestProfile: StudentProfile,
  guestApps: TrackedApplication[]
): string {
  const profileCustomized = isGuestProfileCustomized(guestProfile);
  const appPart = guestApps
    .map((a) => `${a.opportunityId}:${a.stage}:${a.notes}:${a.reminderDate}`)
    .sort()
    .join('|');
  const profilePart = profileCustomized
    ? `${guestProfile.academicStage}:${guestProfile.graduationYear}:${guestProfile.degree}:${guestProfile.branch}:${guestProfile.skills.join(',')}:${guestProfile.qualifiedExams.join(',')}:${guestProfile.followedPrograms.join(',')}`
    : 'default';
  return `${uid}::${profilePart}::${appPart}`;
}

/**
 * Executes a safe, idempotent guest-to-account migration (Prompt 10 Section 9).
 * - Preserves guest data if synchronization fails or is unavailable.
 * - Avoids repeated migration when auth listeners fire multiple times.
 * - Prevents cross-user data leakage during account switching.
 */
export async function executeGuestToAccountMigration(params: {
  authUser: AuthenticatedUserSummary;
  guestProfile: StudentProfile;
  guestApps: TrackedApplication[];
  accountProfile: StudentProfile | null;
  accountApps: TrackedApplication[];
  persistAccountData: (payload: {
    mergedProfile: StudentProfile;
    shouldWriteProfile: boolean;
    appsToUpsert: TrackedApplication[];
  }) => Promise<void>;
}): Promise<{
  mergedProfile: StudentProfile;
  mergedApps: TrackedApplication[];
  report: GuestMigrationReport;
}> {
  const {
    authUser,
    guestProfile,
    guestApps,
    accountProfile,
    accountApps,
    persistAccountData,
  } = params;

  const previousUid = getLastAuthenticatedUid();
  // Prevent merging data if switching directly from another authenticated account
  const isAccountSwitch = Boolean(previousUid && previousUid !== authUser.uid);

  const effectiveGuestProfile = isAccountSwitch
    ? { ...DEFAULT_STUDENT_PROFILE }
    : guestProfile;
  const effectiveGuestApps = isAccountSwitch ? [] : guestApps;

  const fingerprint = computeGuestMigrationFingerprint(
    authUser.uid,
    effectiveGuestProfile,
    effectiveGuestApps
  );
  const ledger = getMigrationLedger();

  const profileMerge = mergeGuestAndAccountProfile(
    effectiveGuestProfile,
    accountProfile,
    authUser
  );
  const appsMerge = mergeGuestAndAccountApplications(
    effectiveGuestApps,
    accountApps,
    authUser.uid
  );

  // If account email is not verified, Firestore rules restrict cloud writes; keep data safe in memory & local storage
  if (!authUser.emailVerified) {
    return {
      mergedProfile: profileMerge.mergedProfile,
      mergedApps: appsMerge.mergedApps,
      report: {
        migrated: false,
        uid: authUser.uid,
        profileMerged: false,
        applicationsMergedCount: 0,
        conflictsResolvedCount:
          profileMerge.conflictsResolved + appsMerge.conflictsResolved,
        syncAvailable: false,
        syncStatusMessage:
          'Signed in. Cloud sync requires a verified email address; your data remains safely stored in this browser session.',
        timestamp: new Date().toISOString(),
      },
    };
  }

  // Idempotency check: if this exact guest fingerprint was already migrated for this UID, skip duplicate writes
  if (ledger[authUser.uid] === fingerprint && accountProfile !== null) {
    setLastAuthenticatedUid(authUser.uid);
    return {
      mergedProfile: profileMerge.mergedProfile,
      mergedApps: appsMerge.mergedApps,
      report: {
        migrated: true,
        uid: authUser.uid,
        profileMerged: false,
        applicationsMergedCount: 0,
        conflictsResolvedCount: 0,
        syncAvailable: true,
        syncStatusMessage: 'Account synchronized across devices.',
        timestamp: new Date().toISOString(),
      },
    };
  }

  const shouldWriteProfile = accountProfile === null || profileMerge.hadGuestChanges;

  try {
    if (shouldWriteProfile || appsMerge.toUpsert.length > 0) {
      await persistAccountData({
        mergedProfile: profileMerge.mergedProfile,
        shouldWriteProfile,
        appsToUpsert: appsMerge.toUpsert,
      });
    }

    // Confirm synchronization succeeded BEFORE clearing guest storage and recording ledger
    saveMigrationLedger({
      ...ledger,
      [authUser.uid]: fingerprint,
    });
    clearGuestDataFromStorage();
    setLastAuthenticatedUid(authUser.uid);

    return {
      mergedProfile: profileMerge.mergedProfile,
      mergedApps: appsMerge.mergedApps,
      report: {
        migrated: true,
        uid: authUser.uid,
        profileMerged: profileMerge.hadGuestChanges,
        applicationsMergedCount: appsMerge.toUpsert.length,
        conflictsResolvedCount:
          profileMerge.conflictsResolved + appsMerge.conflictsResolved,
        syncAvailable: true,
        syncStatusMessage:
          appsMerge.toUpsert.length > 0 || profileMerge.hadGuestChanges
            ? `Synced your guest Passport and ${appsMerge.toUpsert.length} tracked application${
                appsMerge.toUpsert.length === 1 ? '' : 's'
              } to your account.`
            : 'Account synchronized across devices.',
        timestamp: new Date().toISOString(),
      },
    };
  } catch (err) {
    // Preserve existing guest data in localStorage when offline or when partial sync fails
    const errMsg = err instanceof Error ? err.message : 'Cloud synchronization failed.';
    return {
      mergedProfile: profileMerge.mergedProfile,
      mergedApps: appsMerge.mergedApps,
      report: {
        migrated: false,
        uid: authUser.uid,
        profileMerged: false,
        applicationsMergedCount: 0,
        conflictsResolvedCount:
          profileMerge.conflictsResolved + appsMerge.conflictsResolved,
        syncAvailable: false,
        syncStatusMessage:
          'Cloud sync is temporarily unavailable. Your guest Passport and saved applications are preserved on this device.',
        timestamp: new Date().toISOString(),
        error: errMsg,
      },
    };
  }
}

/**
 * Verifies that no sensitive credentials, passwords, or OTP codes exist in localStorage or sessionStorage.
 */
export function verifyZeroSensitiveCredentialsInStorage(): {
  clean: boolean;
  violatingKeys: string[];
} {
  const violatingKeys: string[] = [];
  if (!hasLocalStorage()) {
    return { clean: true, violatingKeys };
  }

  const checkStorage = (storage: Storage) => {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key) continue;
      const lowerKey = key.toLowerCase();
      if (
        lowerKey.includes('password') ||
        lowerKey.includes('otp_code') ||
        lowerKey.includes('plaintext_secret')
      ) {
        violatingKeys.push(key);
      }
    }
  };

  try {
    checkStorage(window.localStorage);
    if (typeof window.sessionStorage !== 'undefined') {
      checkStorage(window.sessionStorage);
    }
  } catch {
    // Ignore restricted storage environments
  }

  return {
    clean: violatingKeys.length === 0,
    violatingKeys,
  };
}
