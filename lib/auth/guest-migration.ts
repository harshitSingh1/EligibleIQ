import {
  ApplicationStage,
  EMPTY_STUDENT_PROFILE, withoutDemoPassport,
  StudentProfile,
  TrackedApplication,
} from '@/lib/opportunities-data';
import {
  AuthenticatedUserSummary,
  CanonicalAppIdentity,
  GuestMigrationReport,
} from '@/lib/auth/auth-types';
import { normalizeNotAppliedReason } from '@/lib/tracker/application-feedback';
import type { PersonalReminder } from '@/lib/tracker/tracker-calendar-engine';
import type { ScheduledOpportunityReminder } from '@/lib/tracker/deadline-notification-engine';
import {
  mergeExamQualifications,
  sanitizeExamQualifications,
} from '@/lib/passport/exam-passport';

function sanitizeString(
  val: string | undefined | null,
  maxLength: number,
  fallback = ''
): string {
  const cleaned = (val ?? fallback).trim();
  if (!cleaned && fallback) return fallback.slice(0, maxLength);
  return cleaned.slice(0, maxLength);
}

function sanitizeOptionalString(
  val: string | undefined | null,
  maxLength: number
): string | undefined {
  if (typeof val !== 'string') return undefined;
  const cleaned = val.trim();
  return cleaned ? cleaned.slice(0, maxLength) : undefined;
}

function sanitizeId(val: string): string {
  return val.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
}

function sanitizeStringArray(
  arr: string[] | undefined | null,
  maxItems: number,
  maxItemLength = 50
): string[] {
  if (!Array.isArray(arr)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const rawItem of arr) {
    const cleaned = String(rawItem).trim().slice(0, maxItemLength);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    result.push(cleaned);
    if (result.length >= maxItems) break;
  }
  return result;
}

function parseTimestampMs(
  ...candidates: Array<string | number | null | undefined>
): number {
  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0) {
      return candidate;
    }
    if (typeof candidate === 'string' && candidate.trim()) {
      const parsed = Date.parse(candidate.trim());
      if (Number.isFinite(parsed) && parsed > 0) {
        return parsed;
      }
    }
  }
  return 0;
}

export const GUEST_PROFILE_STORAGE_KEY = 'or_profile_v1';
export const GUEST_APPS_STORAGE_KEY = 'or_apps_v1';
export const GUEST_COLLECTIONS_STORAGE_KEY = 'maukaloop_guest_collections_v1';
export const GUEST_REMINDERS_STORAGE_KEY = 'maukaloop_v2_reminders';
export const GUEST_SCHEDULED_REMINDERS_STORAGE_KEY = 'maukaloop_v2_scheduled_reminders';
export const GUEST_PREFERENCES_STORAGE_KEY = 'maukaloop_guest_preferences_v1';
export const GUEST_STORAGE_OWNERSHIP_KEY = 'maukaloop_guest_storage_ownership_v1';
export const MIGRATION_LEDGER_STORAGE_KEY = 'maukaloop_migration_ledger_v1';
export const LAST_AUTHENTICATED_UID_KEY = 'maukaloop_last_uid_v1';
export const PENDING_MIGRATION_VAULT_KEY = 'maukaloop_pending_migration_vault_v1';

// Additional legacy/UI local storage keys wiped when explicitly clearing all user caches on sign-out
const EXTRA_USER_CACHE_STORAGE_KEYS = [
  'maukaloop_v2_guest_profile',
  'maukaloop_v2_guest_applications',
  'maukaloop_v2_notif_read_state',
  'maukaloop_v2_browser_notif',
];

export const ADMIN_AND_ORG_CACHE_STORAGE_KEYS = [
  'maukaloop_v2_reports',
  'maukaloop_v2_admin_sources',
  'maukaloop_v2_admin_reviews',
  'maukaloop_v2_admin_audit_logs',
  'maukaloop_v2_admin_roles',
  'maukaloop_v2_admin_categories',
  'maukaloop_v2_admin_organizations',
  'maukaloop_v2_admin_tags',
  'maukaloop_v2_admin_settings',
  'maukaloop_v2_org_accounts',
  'maukaloop_v2_org_memberships',
  'maukaloop_v2_org_invitations',
  'maukaloop_v2_org_submissions',
  'maukaloop_v2_org_campaigns',
  'maukaloop_v2_org_verification_docs',
  'maukaloop_v2_org_notifications',
  'maukaloop_v2_org_activities',
  'maukaloop_v2_active_org_id',
];

export interface PendingMigrationVaultBundle {
  uid: string;
  savedAtMs: number;
  profile?: StudentProfile;
  apps?: TrackedApplication[];
  collections?: GuestSavedCollection[];
  personalReminders?: PersonalReminder[];
  scheduledReminders?: ScheduledOpportunityReminder[];
  preferences?: GuestUserPreferences | null;
}

export type LocalStorageOwnerType = 'anonymous_guest' | 'authenticated_cache';

export interface LocalStorageOwnershipMeta {
  ownerType: LocalStorageOwnerType;
  ownerUid: string | null;
  updatedAtMs: number;
}

export interface GuestStorageWriteOptions {
  ownerType?: LocalStorageOwnerType;
  ownerUid?: string | null;
  updatedAtMs?: number;
}

export interface GuestSavedCollection {
  id: string;
  name: string;
  description?: string;
  opportunityIds: string[];
  ownerUid?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface NotificationReadStateEntry {
  isRead?: boolean;
  readAtIso?: string | null;
  isDismissed?: boolean;
  dismissedAtIso?: string | null;
}

export interface GuestUserPreferences {
  digestFrequency?: StudentProfile['digestFrequency'];
  quietHours?: string;
  quietHoursEnabled?: boolean;
  quietHoursStart?: string;
  quietHoursEnd?: string;
  browserAlertsState?: StudentProfile['browserAlertsState'];
  browserNotificationsEnabled?: boolean;
  notificationCategories?: StudentProfile['notificationCategories'];
  notificationReadState?: Record<string, NotificationReadStateEntry>;
  dateFormat?: StudentProfile['dateFormat'];
  timeFormat?: StudentProfile['timeFormat'];
  timezone?: string;
  ownerUid?: string | null;
  updatedAt?: string;
}

export interface GuestMigrationPersistConfirmation {
  profilePersisted?: boolean;
  persistedApplicationIds?: string[];
  persistedCollectionIds?: string[];
  persistedPersonalReminderIds?: string[];
  persistedScheduledReminderKeys?: string[];
  preferencesPersisted?: boolean;
  partialErrors?: string[];
}

export class MigrationPartialFailureError extends Error {
  public readonly partialConfirmation: GuestMigrationPersistConfirmation;

  constructor(
    message: string,
    partialConfirmation: GuestMigrationPersistConfirmation
  ) {
    super(message);
    this.name = 'MigrationPartialFailureError';
    this.partialConfirmation = partialConfirmation;
  }
}

interface MigrationLedgerCheckpoint {
  status: 'in_progress' | 'partial' | 'completed';
  fingerprint: string;
  updatedAtMs: number;
  confirmedProfile: boolean;
  confirmedAppIds: string[];
  confirmedCollectionIds: string[];
  confirmedPersonalReminderIds: string[];
  confirmedScheduledReminderKeys: string[];
  confirmedPreferences: boolean;
}

type RawMigrationLedgerEntry = string | MigrationLedgerCheckpoint;

// Extended Eligibility Passport fields preserved across guest storage & deterministic merge
const EXTENDED_PASSPORT_STRING_FIELDS = [
  'highestQualification',
  'courseName',
  'currentSemester',
  'dateOfBirth',
  'academicScore',
  'academicAchievements',
  'portfolioUrl',
  'githubUrl',
  'linkedInUrl',
  'experienceSummary',
  'careerGoals',
  'graduationTimeline',
  'headline',
  'homeState',
  'country',
  'timezone',
  'quietHoursStart',
  'quietHoursEnd',
] as const;

const EXTENDED_PASSPORT_ENUM_FIELDS = [
  'educationStatus',
  'academicScoreType',
  'willingToRelocate',
  'experienceLevel',
  'nationalityEligibility',
  'ageRangeEligibility',
  'genderEligibility',
  'incomeBracketEligibility',
  'dateFormat',
  'timeFormat',
  'browserAlertsState',
  'profileVisibility',
] as const;

const EXTENDED_PASSPORT_ARRAY_FIELDS = [
  'nonTechnicalSkills',
  'programmingLanguages',
  'toolsAndTechnologies',
  'areasOfInterest',
  'skillsToLearn',
  'certifications',
  'opportunityTypesOfInterest',
  'preferredIndustries',
  'preferredRoles',
  'deadlineReminderPreferences',
] as const;

// In-memory fallback stores for non-DOM test environments (e.g. bun test)
let memoryGuestProfile: StudentProfile | null = null;
let memoryGuestApps: TrackedApplication[] = [];
let memoryGuestCollections: GuestSavedCollection[] = [];
let memoryGuestPersonalReminders: PersonalReminder[] = [];
let memoryGuestScheduledReminders: ScheduledOpportunityReminder[] = [];
let memoryGuestPreferences: GuestUserPreferences | null = null;
let memoryStorageOwnership: LocalStorageOwnershipMeta | null = null;
let memoryMigrationLedger: Record<string, RawMigrationLedgerEntry> = {};
let memoryLastAuthUid: string | null = null;
let memoryPendingMigrationVault: Record<string, PendingMigrationVaultBundle> = {};

// Single-flight concurrency lock per canonical UID to prevent duplicate concurrent writes
interface InFlightMigrationEntry {
  fingerprint: string;
  promise: Promise<GuestMigrationExecutionResult>;
}
const inFlightMigrationsByUid = new Map<string, InFlightMigrationEntry>();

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

function isForeignOwnerUid(
  ownerUid: string | null | undefined,
  targetUid: string
): boolean {
  if (!ownerUid) return false;
  const trimmed = ownerUid.trim();
  if (!trimmed || trimmed === 'guest') return false;
  return trimmed !== targetUid;
}

function sanitizeExtendedPassportFields(
  source: Partial<StudentProfile>
): Partial<StudentProfile> {
  const result: Partial<StudentProfile> = {};

  for (const field of EXTENDED_PASSPORT_STRING_FIELDS) {
    const val = source[field];
    const maxLen = field === 'experienceSummary' || field === 'academicAchievements' || field === 'careerGoals'
      ? 500
      : 160;
    const cleaned = sanitizeOptionalString(val, maxLen);
    if (cleaned !== undefined) {
      (result as Record<string, unknown>)[field] = cleaned;
    }
  }

  for (const field of EXTENDED_PASSPORT_ENUM_FIELDS) {
    const val = source[field];
    if (typeof val === 'string' && val.trim().length > 0) {
      (result as Record<string, unknown>)[field] = val.trim();
    }
  }

  for (const field of EXTENDED_PASSPORT_ARRAY_FIELDS) {
    const val = source[field];
    if (Array.isArray(val) && val.length > 0) {
      (result as Record<string, unknown>)[field] = sanitizeStringArray(val, 20, 60);
    }
  }

  if (Array.isArray(source.examQualifications)) {
    result.examQualifications = sanitizeExamQualifications(source.examQualifications);
  }
  if (typeof source.activeBacklogsCount === 'number' && Number.isFinite(source.activeBacklogsCount)) {
    result.activeBacklogsCount = Math.max(0, Math.min(50, Math.floor(source.activeBacklogsCount)));
  }
  if (typeof source.ageYears === 'number' && Number.isFinite(source.ageYears)) {
    result.ageYears = Math.max(13, Math.min(80, Math.floor(source.ageYears)));
  }
  if (typeof source.quietHoursEnabled === 'boolean') {
    result.quietHoursEnabled = source.quietHoursEnabled;
  }
  if (source.notificationCategories && typeof source.notificationCategories === 'object') {
    result.notificationCategories = {
      applicationDeadlines: Boolean(source.notificationCategories.applicationDeadlines),
      applicationFollowUps: Boolean(source.notificationCategories.applicationFollowUps),
      assessmentPrep: Boolean(source.notificationCategories.assessmentPrep),
      interviewPrep: Boolean(source.notificationCategories.interviewPrep),
      personalReminders: Boolean(source.notificationCategories.personalReminders),
      opportunityUpdates: Boolean(source.notificationCategories.opportunityUpdates),
    };
  }
  if (source.publicProfileFields && typeof source.publicProfileFields === 'object') {
    result.publicProfileFields = { ...source.publicProfileFields };
  }
  if (typeof source.lastUpdatedAt === 'string' && source.lastUpdatedAt.trim()) {
    result.lastUpdatedAt = source.lastUpdatedAt.trim().slice(0, 64);
  }
  if (typeof source.onboardingDismissedAt === 'string' && source.onboardingDismissedAt.trim()) {
    result.onboardingDismissedAt = source.onboardingDismissedAt.trim().slice(0, 64);
  }

  return result;
}

/**
 * Resets in-memory test stores and localStorage keys (used in automated unit tests).
 */
export function resetGuestMigrationMemoryStores(): void {
  memoryGuestProfile = null;
  memoryGuestApps = [];
  memoryGuestCollections = [];
  memoryGuestPersonalReminders = [];
  memoryGuestScheduledReminders = [];
  memoryGuestPreferences = null;
  memoryStorageOwnership = null;
  memoryMigrationLedger = {};
  memoryLastAuthUid = null;
  memoryPendingMigrationVault = {};
  inFlightMigrationsByUid.clear();

  if (hasLocalStorage()) {
    try {
      const keys = [
        GUEST_PROFILE_STORAGE_KEY,
        GUEST_APPS_STORAGE_KEY,
        GUEST_COLLECTIONS_STORAGE_KEY,
        GUEST_REMINDERS_STORAGE_KEY,
        GUEST_SCHEDULED_REMINDERS_STORAGE_KEY,
        GUEST_PREFERENCES_STORAGE_KEY,
        GUEST_STORAGE_OWNERSHIP_KEY,
        MIGRATION_LEDGER_STORAGE_KEY,
        LAST_AUTHENTICATED_UID_KEY,
        PENDING_MIGRATION_VAULT_KEY,
        ...EXTRA_USER_CACHE_STORAGE_KEYS,
        ...ADMIN_AND_ORG_CACHE_STORAGE_KEYS,
      ];
      for (const key of keys) {
        window.localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage access errors
    }
  }
}

export function getGuestStorageOwnership(): LocalStorageOwnershipMeta | null {
  if (hasLocalStorage()) {
    try {
      const raw = window.localStorage.getItem(GUEST_STORAGE_OWNERSHIP_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<LocalStorageOwnershipMeta>;
        if (
          parsed &&
          (parsed.ownerType === 'anonymous_guest' ||
            parsed.ownerType === 'authenticated_cache')
        ) {
          const normalized: LocalStorageOwnershipMeta = {
            ownerType: parsed.ownerType,
            ownerUid:
              typeof parsed.ownerUid === 'string' && parsed.ownerUid.trim()
                ? parsed.ownerUid.trim()
                : null,
            updatedAtMs:
              typeof parsed.updatedAtMs === 'number' && Number.isFinite(parsed.updatedAtMs)
                ? parsed.updatedAtMs
                : 0,
          };
          memoryStorageOwnership = normalized;
          return normalized;
        }
      }
    } catch {
      // Fallback to memory
    }
  }
  return memoryStorageOwnership ? { ...memoryStorageOwnership } : null;
}

export function setGuestStorageOwnership(
  meta: LocalStorageOwnershipMeta | null
): void {
  memoryStorageOwnership = meta ? { ...meta } : null;
  if (hasLocalStorage()) {
    try {
      if (meta) {
        window.localStorage.setItem(
          GUEST_STORAGE_OWNERSHIP_KEY,
          JSON.stringify(meta)
        );
      } else {
        window.localStorage.removeItem(GUEST_STORAGE_OWNERSHIP_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }
}

function recordStorageOwnershipOnWrite(options?: GuestStorageWriteOptions): void {
  const ownerType: LocalStorageOwnerType = options?.ownerType ?? 'anonymous_guest';
  const ownerUid =
    ownerType === 'authenticated_cache' && options?.ownerUid
      ? options.ownerUid.trim()
      : null;
  setGuestStorageOwnership({
    ownerType,
    ownerUid,
    updatedAtMs: options?.updatedAtMs ?? Date.now(),
  });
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
        const extended = sanitizeExtendedPassportFields(parsed);
        const profile: StudentProfile = {
          ...EMPTY_STUDENT_PROFILE,
          ...parsed,
          ...extended,
          uid:
            typeof parsed.uid === 'string' && parsed.uid.trim()
              ? parsed.uid.trim()
              : 'guest',
          skills: Array.isArray(parsed.skills)
            ? parsed.skills
            : EMPTY_STUDENT_PROFILE.skills,
          interests: Array.isArray(parsed.interests)
            ? parsed.interests
            : EMPTY_STUDENT_PROFILE.interests,
          preferredLocations: Array.isArray(parsed.preferredLocations)
            ? parsed.preferredLocations
            : EMPTY_STUDENT_PROFILE.preferredLocations,
          preferredWorkModes: Array.isArray(parsed.preferredWorkModes)
            ? parsed.preferredWorkModes
            : EMPTY_STUDENT_PROFILE.preferredWorkModes,
          qualifiedExams: Array.isArray(parsed.qualifiedExams)
            ? parsed.qualifiedExams
            : EMPTY_STUDENT_PROFILE.qualifiedExams,
          followedPrograms: Array.isArray(parsed.followedPrograms)
            ? parsed.followedPrograms
            : EMPTY_STUDENT_PROFILE.followedPrograms,
          hiddenOpportunityIds: Array.isArray(parsed.hiddenOpportunityIds)
            ? parsed.hiddenOpportunityIds
            : EMPTY_STUDENT_PROFILE.hiddenOpportunityIds,
        };
        memoryGuestProfile = profile;
        return withoutDemoPassport(profile);
      }
    } catch {
      // Fallback to memory store
    }
  }
  return memoryGuestProfile
    ? { ...memoryGuestProfile }
    : { ...EMPTY_STUDENT_PROFILE };
}

/**
 * Persists guest Opportunity Passport to localStorage and memory.
 * Preserves extended Eligibility Passport fields and records explicit storage ownership.
 * Never persists sensitive credentials, passwords, or OTPs.
 */
export function saveGuestProfileToStorage(
  profile: StudentProfile,
  options?: GuestStorageWriteOptions
): void {
  const ownerType = options?.ownerType ?? 'anonymous_guest';
  const storedUid =
    ownerType === 'authenticated_cache' && options?.ownerUid
      ? options.ownerUid.trim()
      : 'guest';
  const updatedAtIso =
    profile.lastUpdatedAt ||
    new Date(options?.updatedAtMs ?? Date.now()).toISOString();

  const extended = sanitizeExtendedPassportFields(profile);
  const safeGuestProfile: StudentProfile = {
    ...extended,
    uid: storedUid,
    displayName: sanitizeString(
      profile.displayName,
      100,
      EMPTY_STUDENT_PROFILE.displayName
    ),
    email: EMPTY_STUDENT_PROFILE.email,
    academicStage: profile.academicStage,
    degree: sanitizeString(profile.degree, 60, EMPTY_STUDENT_PROFILE.degree),
    branch: sanitizeString(profile.branch, 80, EMPTY_STUDENT_PROFILE.branch),
    institution: sanitizeString(
      profile.institution,
      140,
      EMPTY_STUDENT_PROFILE.institution
    ),
    graduationYear: profile.graduationYear,
    experienceMonths: profile.experienceMonths,
    skills: sanitizeStringArray(profile.skills, 100, 50),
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
    quietHours: sanitizeString(
      profile.quietHours,
      40,
      EMPTY_STUDENT_PROFILE.quietHours
    ),
    followedPrograms: sanitizeStringArray(profile.followedPrograms, 20, 80),
    hiddenOpportunityIds: sanitizeStringArray(
      profile.hiddenOpportunityIds,
      50,
      128
    ),
    onboardingCompleted: Boolean(profile.onboardingCompleted),
    lastUpdatedAt: updatedAtIso,
  };

  memoryGuestProfile = safeGuestProfile;
  recordStorageOwnershipOnWrite(options);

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
 * Persists guest Tracked Applications to localStorage and memory with explicit ownership.
 */
export function saveGuestApplicationsToStorage(
  apps: TrackedApplication[],
  options?: GuestStorageWriteOptions
): void {
  const ownerType = options?.ownerType ?? 'anonymous_guest';
  const storedOwnerUid =
    ownerType === 'authenticated_cache' && options?.ownerUid
      ? options.ownerUid.trim()
      : 'guest';

  const dedupedByOpp = new Map<string, TrackedApplication>();
  for (const app of apps) {
    if (!app || !app.opportunityId) continue;
    const cleanOppId = sanitizeId(app.opportunityId);
    const sanitizedApp: TrackedApplication = {
      ...app,
      ...(app.notAppliedReason !== undefined ? { notAppliedReason: normalizeNotAppliedReason(app.notAppliedReason, app.stage, app.appliedAt) } : {}),
      id: sanitizeId(`${storedOwnerUid}_${cleanOppId}`),
      userId: storedOwnerUid,
      opportunityId: cleanOppId,
      opportunityTitle: sanitizeString(app.opportunityTitle, 160, 'Opportunity'),
      organization: sanitizeString(app.organization, 120, 'Organization'),
      category: sanitizeString(app.category, 40, 'Internships'),
      deadline: sanitizeString(app.deadline, 40, 'Rolling'),
      officialUrl: sanitizeString(app.officialUrl, 300, 'https://india.gov.in'),
      notes: sanitizeString(app.notes, 1000, ''),
      reminderDate: sanitizeString(app.reminderDate, 40, ''),
    };
    const prev = dedupedByOpp.get(cleanOppId);
    if (!prev) {
      dedupedByOpp.set(cleanOppId, sanitizedApp);
    } else {
      const prevTs = parseTimestampMs(prev.updatedAt, prev.lastClientModifiedMs, prev.savedAt);
      const nextTs = parseTimestampMs(
        sanitizedApp.updatedAt,
        sanitizedApp.lastClientModifiedMs,
        sanitizedApp.savedAt
      );
      const prevRank = STAGE_PROGRESSION_RANK[prev.stage] ?? 1;
      const nextRank = STAGE_PROGRESSION_RANK[sanitizedApp.stage] ?? 1;
      if (nextTs > prevTs || (nextTs === prevTs && nextRank > prevRank)) {
        dedupedByOpp.set(cleanOppId, sanitizedApp);
      }
    }
  }

  const safeApps = Array.from(dedupedByOpp.values());
  memoryGuestApps = safeApps;
  recordStorageOwnershipOnWrite(options);

  if (hasLocalStorage()) {
    try {
      window.localStorage.setItem(GUEST_APPS_STORAGE_KEY, JSON.stringify(safeApps));
    } catch {
      // Ignore quota errors
    }
  }
}

export function loadGuestCollectionsFromStorage(): GuestSavedCollection[] {
  if (hasLocalStorage()) {
    try {
      const raw = window.localStorage.getItem(GUEST_COLLECTIONS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const valid = parsed.filter(
            (item): item is GuestSavedCollection =>
              Boolean(item && typeof item.id === 'string' && typeof item.name === 'string')
          );
          memoryGuestCollections = valid;
          return valid.map((c) => ({ ...c, opportunityIds: [...c.opportunityIds] }));
        }
      }
    } catch {
      // Fallback
    }
  }
  return memoryGuestCollections.map((c) => ({
    ...c,
    opportunityIds: [...c.opportunityIds],
  }));
}

export function saveGuestCollectionsToStorage(
  collections: GuestSavedCollection[],
  options?: GuestStorageWriteOptions
): void {
  const ownerType = options?.ownerType ?? 'anonymous_guest';
  const storedOwnerUid =
    ownerType === 'authenticated_cache' && options?.ownerUid
      ? options.ownerUid.trim()
      : 'guest';

  const safeCollections: GuestSavedCollection[] = collections
    .filter((c) => Boolean(c && c.id && c.name))
    .slice(0, 50)
    .map((c) => ({
      id: sanitizeId(c.id),
      name: sanitizeString(c.name, 80, 'Saved Collection'),
      description: sanitizeOptionalString(c.description, 240),
      opportunityIds: sanitizeStringArray(c.opportunityIds, 100, 128).map(sanitizeId),
      ownerUid: storedOwnerUid,
      createdAt: c.createdAt || new Date().toISOString(),
      updatedAt: c.updatedAt || new Date().toISOString(),
    }));

  memoryGuestCollections = safeCollections;
  recordStorageOwnershipOnWrite(options);

  if (hasLocalStorage()) {
    try {
      window.localStorage.setItem(
        GUEST_COLLECTIONS_STORAGE_KEY,
        JSON.stringify(safeCollections)
      );
    } catch {
      // Ignore quota errors
    }
  }
}

export function loadGuestPersonalRemindersFromStorage(): PersonalReminder[] {
  if (hasLocalStorage()) {
    try {
      const raw = window.localStorage.getItem(GUEST_REMINDERS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const valid = parsed.filter(
            (item): item is PersonalReminder =>
              Boolean(item && typeof item.id === 'string' && typeof item.title === 'string')
          );
          memoryGuestPersonalReminders = valid;
          return [...valid];
        }
      }
    } catch {
      // Fallback
    }
  }
  return [...memoryGuestPersonalReminders];
}

export function saveGuestPersonalRemindersToStorage(
  reminders: PersonalReminder[],
  options?: GuestStorageWriteOptions
): void {
  const ownerType = options?.ownerType ?? 'anonymous_guest';
  const storedOwnerUid =
    ownerType === 'authenticated_cache' && options?.ownerUid
      ? options.ownerUid.trim()
      : 'guest';

  const safeReminders = reminders
    .filter((r) => Boolean(r && r.id && r.title))
    .slice(0, 100)
    .map((r) => ({
      ...r,
      id: sanitizeId(r.id),
      userId: storedOwnerUid,
      title: sanitizeString(r.title, 160, 'Reminder'),
      description: sanitizeString(r.description, 500, ''),
      reminderDate: sanitizeString(r.reminderDate, 40, ''),
    }));

  memoryGuestPersonalReminders = safeReminders;
  recordStorageOwnershipOnWrite(options);

  if (hasLocalStorage()) {
    try {
      window.localStorage.setItem(
        GUEST_REMINDERS_STORAGE_KEY,
        JSON.stringify(safeReminders)
      );
    } catch {
      // Ignore quota errors
    }
  }
}

export function loadGuestScheduledRemindersFromStorage(): ScheduledOpportunityReminder[] {
  if (hasLocalStorage()) {
    try {
      const raw = window.localStorage.getItem(GUEST_SCHEDULED_REMINDERS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const valid = parsed.filter(
            (item): item is ScheduledOpportunityReminder =>
              Boolean(
                item &&
                  typeof item.idempotencyKey === 'string' &&
                  typeof item.opportunityId === 'string'
              )
          );
          memoryGuestScheduledReminders = valid;
          return [...valid];
        }
      }
    } catch {
      // Fallback
    }
  }
  return [...memoryGuestScheduledReminders];
}

export function saveGuestScheduledRemindersToStorage(
  reminders: ScheduledOpportunityReminder[],
  options?: GuestStorageWriteOptions
): void {
  const ownerType = options?.ownerType ?? 'anonymous_guest';
  const storedOwnerUid =
    ownerType === 'authenticated_cache' && options?.ownerUid
      ? options.ownerUid.trim()
      : 'guest';

  const safeReminders = reminders
    .filter((r) => Boolean(r && r.opportunityId && r.idempotencyKey))
    .slice(0, 200)
    .map((r) => ({
      ...r,
      studentUid: storedOwnerUid,
    }));

  memoryGuestScheduledReminders = safeReminders;
  recordStorageOwnershipOnWrite(options);

  if (hasLocalStorage()) {
    try {
      window.localStorage.setItem(
        GUEST_SCHEDULED_REMINDERS_STORAGE_KEY,
        JSON.stringify(safeReminders)
      );
    } catch {
      // Ignore quota errors
    }
  }
}

export function loadGuestPreferencesFromStorage(): GuestUserPreferences | null {
  if (hasLocalStorage()) {
    try {
      const raw = window.localStorage.getItem(GUEST_PREFERENCES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as GuestUserPreferences;
        if (parsed && typeof parsed === 'object') {
          memoryGuestPreferences = parsed;
          return { ...parsed };
        }
      }
    } catch {
      // Fallback
    }
  }
  return memoryGuestPreferences ? { ...memoryGuestPreferences } : null;
}

export function saveGuestPreferencesToStorage(
  prefs: GuestUserPreferences,
  options?: GuestStorageWriteOptions
): void {
  const ownerType = options?.ownerType ?? 'anonymous_guest';
  const storedOwnerUid =
    ownerType === 'authenticated_cache' && options?.ownerUid
      ? options.ownerUid.trim()
      : 'guest';

  const safePrefs: GuestUserPreferences = {
    ...prefs,
    quietHours:
      prefs.quietHours !== undefined
        ? sanitizeString(prefs.quietHours, 40, EMPTY_STUDENT_PROFILE.quietHours)
        : undefined,
    timezone: sanitizeOptionalString(prefs.timezone, 64),
    ownerUid: storedOwnerUid,
    updatedAt: prefs.updatedAt || new Date(options?.updatedAtMs ?? Date.now()).toISOString(),
  };

  memoryGuestPreferences = safePrefs;
  recordStorageOwnershipOnWrite(options);

  if (hasLocalStorage()) {
    try {
      window.localStorage.setItem(
        GUEST_PREFERENCES_STORAGE_KEY,
        JSON.stringify(safePrefs)
      );
    } catch {
      // Ignore quota errors
    }
  }
}

export type GuestStorageDomain =
  | 'profile'
  | 'applications'
  | 'collections'
  | 'personalReminders'
  | 'scheduledReminders'
  | 'preferences';

export function clearGuestDataFromStorage(options?: {
  includeAllDomains?: boolean;
  domains?: GuestStorageDomain[];
}): void {
  const clearAll =
    options?.includeAllDomains ?? (!options?.domains || options.domains.length === 0);
  const domainsToClear = new Set<GuestStorageDomain>(
    clearAll
      ? [
          'profile',
          'applications',
          'collections',
          'personalReminders',
          'scheduledReminders',
          'preferences',
        ]
      : options?.domains || ['profile', 'applications']
  );

  if (domainsToClear.has('profile')) {
    memoryGuestProfile = null;
  }
  if (domainsToClear.has('applications')) {
    memoryGuestApps = [];
  }
  if (domainsToClear.has('collections')) {
    memoryGuestCollections = [];
  }
  if (domainsToClear.has('personalReminders')) {
    memoryGuestPersonalReminders = [];
  }
  if (domainsToClear.has('scheduledReminders')) {
    memoryGuestScheduledReminders = [];
  }
  if (domainsToClear.has('preferences')) {
    memoryGuestPreferences = null;
  }
  if (clearAll) {
    memoryStorageOwnership = null;
  }

  if (hasLocalStorage()) {
    try {
      if (domainsToClear.has('profile')) {
        window.localStorage.removeItem(GUEST_PROFILE_STORAGE_KEY);
        window.localStorage.removeItem('maukaloop_v2_guest_profile');
      }
      if (domainsToClear.has('applications')) {
        window.localStorage.removeItem(GUEST_APPS_STORAGE_KEY);
        window.localStorage.removeItem('maukaloop_v2_guest_applications');
      }
      if (domainsToClear.has('collections')) {
        window.localStorage.removeItem(GUEST_COLLECTIONS_STORAGE_KEY);
      }
      if (domainsToClear.has('personalReminders')) {
        window.localStorage.removeItem(GUEST_REMINDERS_STORAGE_KEY);
      }
      if (domainsToClear.has('scheduledReminders')) {
        window.localStorage.removeItem(GUEST_SCHEDULED_REMINDERS_STORAGE_KEY);
      }
      if (domainsToClear.has('preferences')) {
        window.localStorage.removeItem(GUEST_PREFERENCES_STORAGE_KEY);
        window.localStorage.removeItem('maukaloop_v2_notif_read_state');
      }
      if (clearAll) {
        window.localStorage.removeItem(GUEST_STORAGE_OWNERSHIP_KEY);
        window.localStorage.removeItem(LAST_AUTHENTICATED_UID_KEY);
        for (const key of EXTRA_USER_CACHE_STORAGE_KEYS) {
          window.localStorage.removeItem(key);
        }
        for (const key of ADMIN_AND_ORG_CACHE_STORAGE_KEYS) {
          window.localStorage.removeItem(key);
        }
      }
    } catch {
      // Ignore
    }
  }
}

function getPendingMigrationVaultMap(): Record<string, PendingMigrationVaultBundle> {
  if (hasLocalStorage()) {
    try {
      const raw = window.localStorage.getItem(PENDING_MIGRATION_VAULT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, PendingMigrationVaultBundle>;
        if (parsed && typeof parsed === 'object') {
          memoryPendingMigrationVault = parsed;
          return parsed;
        }
      }
    } catch {
      // Fallback to memory
    }
  }
  return { ...memoryPendingMigrationVault };
}

function savePendingMigrationVaultMap(
  vault: Record<string, PendingMigrationVaultBundle>
): void {
  memoryPendingMigrationVault = { ...vault };
  if (hasLocalStorage()) {
    try {
      if (Object.keys(vault).length === 0) {
        window.localStorage.removeItem(PENDING_MIGRATION_VAULT_KEY);
      } else {
        window.localStorage.setItem(PENDING_MIGRATION_VAULT_KEY, JSON.stringify(vault));
      }
    } catch {
      // Ignore quota errors
    }
  }
}

/**
 * Safely stores pending unsynced records strictly under a specific canonical user UID
 * so they remain preserved for that account across sign-out/re-login without exposing them
 * to guests or any other account.
 */
export function savePendingMigrationRecordsForUser(
  uid: string,
  bundle: Omit<PendingMigrationVaultBundle, 'uid' | 'savedAtMs'>
): void {
  const cleanUid = uid.trim();
  if (!cleanUid || cleanUid === 'guest') return;

  const vault = getPendingMigrationVaultMap();
  const safeProfile =
    bundle.profile && !isForeignOwnerUid(bundle.profile.uid, cleanUid)
      ? { ...bundle.profile, uid: cleanUid, email: EMPTY_STUDENT_PROFILE.email }
      : undefined;

  const safeApps = (bundle.apps || [])
    .filter((a) => a && a.opportunityId && !isForeignOwnerUid(a.userId, cleanUid))
    .map((a) => ({ ...a, userId: cleanUid }));

  const safeCollections = (bundle.collections || [])
    .filter((c) => c && c.id && c.name && !isForeignOwnerUid(c.ownerUid, cleanUid))
    .map((c) => ({ ...c, ownerUid: cleanUid }));

  const safePersonalReminders = (bundle.personalReminders || [])
    .filter((r) => r && r.id && r.title && !isForeignOwnerUid(r.userId, cleanUid))
    .map((r) => ({ ...r, userId: cleanUid }));

  const safeScheduledReminders = (bundle.scheduledReminders || [])
    .filter((r) => r && r.idempotencyKey && !isForeignOwnerUid(r.studentUid, cleanUid))
    .map((r) => ({ ...r, studentUid: cleanUid }));

  const safePrefs =
    bundle.preferences && !isForeignOwnerUid(bundle.preferences.ownerUid, cleanUid)
      ? { ...bundle.preferences, ownerUid: cleanUid }
      : null;

  vault[cleanUid] = {
    uid: cleanUid,
    savedAtMs: Date.now(),
    ...(safeProfile ? { profile: safeProfile } : {}),
    ...(safeApps.length > 0 ? { apps: safeApps } : {}),
    ...(safeCollections.length > 0 ? { collections: safeCollections } : {}),
    ...(safePersonalReminders.length > 0
      ? { personalReminders: safePersonalReminders }
      : {}),
    ...(safeScheduledReminders.length > 0
      ? { scheduledReminders: safeScheduledReminders }
      : {}),
    ...(safePrefs ? { preferences: safePrefs } : {}),
  };

  savePendingMigrationVaultMap(vault);
}

/**
 * Returns pending migration records strictly belonging to `uid`, filtering out any mismatched UIDs.
 */
export function getPendingMigrationRecordsForUser(
  uid: string
): PendingMigrationVaultBundle | null {
  const cleanUid = uid.trim();
  if (!cleanUid || cleanUid === 'guest') return null;

  const vault = getPendingMigrationVaultMap();
  const entry = vault[cleanUid];
  if (!entry || entry.uid !== cleanUid) return null;

  return {
    uid: cleanUid,
    savedAtMs: entry.savedAtMs || 0,
    profile:
      entry.profile && !isForeignOwnerUid(entry.profile.uid, cleanUid)
        ? { ...entry.profile, uid: cleanUid }
        : undefined,
    apps: (entry.apps || []).filter((a) => !isForeignOwnerUid(a.userId, cleanUid)),
    collections: (entry.collections || []).filter(
      (c) => !isForeignOwnerUid(c.ownerUid, cleanUid)
    ),
    personalReminders: (entry.personalReminders || []).filter(
      (r) => !isForeignOwnerUid(r.userId, cleanUid)
    ),
    scheduledReminders: (entry.scheduledReminders || []).filter(
      (r) => !isForeignOwnerUid(r.studentUid, cleanUid)
    ),
    preferences:
      entry.preferences && !isForeignOwnerUid(entry.preferences.ownerUid, cleanUid)
        ? { ...entry.preferences, ownerUid: cleanUid }
        : null,
  };
}

export function clearPendingMigrationRecordsForUser(uid: string): void {
  const cleanUid = uid.trim();
  if (!cleanUid || cleanUid === 'guest') return;
  const vault = getPendingMigrationVaultMap();
  if (cleanUid in vault) {
    delete vault[cleanUid];
    savePendingMigrationVaultMap(vault);
  }
}

/**
 * Evicts a deleted application from all local guest/account caches and pending migration
 * vault entries so stale local state cannot resurrect a deleted application.
 */
export function evictDeletedApplicationFromLocalCaches(
  uid: string | null,
  opportunityId: string
): void {
  const cleanOppId = sanitizeId(opportunityId);
  if (!cleanOppId) return;

  memoryGuestApps = memoryGuestApps.filter(
    (app) => sanitizeId(app.opportunityId) !== cleanOppId
  );

  if (uid && uid.trim() && uid.trim() !== 'guest') {
    const cleanUid = uid.trim();
    const vault = getPendingMigrationVaultMap();
    const entry = vault[cleanUid];
    if (entry && Array.isArray(entry.apps)) {
      entry.apps = entry.apps.filter(
        (app) => sanitizeId(app.opportunityId) !== cleanOppId
      );
      savePendingMigrationVaultMap(vault);
    }
  }

  if (hasLocalStorage()) {
    try {
      for (const storageKey of [
        GUEST_APPS_STORAGE_KEY,
        'maukaloop_v2_guest_applications',
      ]) {
        const raw = window.localStorage.getItem(storageKey);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const filtered = parsed.filter(
            (item) =>
              item &&
              typeof item.opportunityId === 'string' &&
              sanitizeId(item.opportunityId) !== cleanOppId
          );
          window.localStorage.setItem(storageKey, JSON.stringify(filtered));
        }
      }
    } catch {
      // Ignore storage access errors
    }
  }
}

/**
 * Reads guest local domains across both legacy `or_*_v1` keys and workspace
 * `maukaloop_v2_*` keys while strictly excluding foreign authenticated caches.
 */
export function loadGuestDomainsForMigration(targetUid: string): {
  profile: StudentProfile;
  applications: TrackedApplication[];
  collections: GuestSavedCollection[];
  personalReminders: PersonalReminder[];
  scheduledReminders: ScheduledOpportunityReminder[];
  preferences: GuestUserPreferences | null;
} {
  const ownership = getGuestStorageOwnership();
  const isForeignCache = Boolean(
    ownership?.ownerType === 'authenticated_cache' &&
      isForeignOwnerUid(ownership.ownerUid, targetUid)
  );
  if (isForeignCache) {
    return {
      profile: { ...EMPTY_STUDENT_PROFILE },
      applications: [],
      collections: [],
      personalReminders: [],
      scheduledReminders: [],
      preferences: null,
    };
  }

  let profile = loadGuestProfileFromStorage();
  const appsByOpp = new Map<string, TrackedApplication>();
  for (const app of loadGuestApplicationsFromStorage()) {
    if (!app?.opportunityId || isForeignOwnerUid(app.userId, targetUid)) continue;
    appsByOpp.set(sanitizeId(app.opportunityId), app);
  }
  const collections = loadGuestCollectionsFromStorage().filter(
    (c) => !isForeignOwnerUid(c.ownerUid, targetUid)
  );
  const personalReminders = loadGuestPersonalRemindersFromStorage().filter(
    (r) => !isForeignOwnerUid(r.userId, targetUid)
  );
  const scheduledReminders = loadGuestScheduledRemindersFromStorage().filter(
    (r) => !isForeignOwnerUid(r.studentUid, targetUid)
  );
  let preferences = loadGuestPreferencesFromStorage();
  if (preferences && isForeignOwnerUid(preferences.ownerUid, targetUid)) {
    preferences = null;
  }

  if (hasLocalStorage()) {
    try {
      const rawV2Profile = window.localStorage.getItem('maukaloop_v2_guest_profile');
      if (rawV2Profile) {
        const parsedV2Profile = JSON.parse(rawV2Profile) as Partial<StudentProfile>;
        if (
          parsedV2Profile &&
          !isForeignOwnerUid(parsedV2Profile.uid, targetUid)
        ) {
          const normalizedV2: StudentProfile = {
            ...EMPTY_STUDENT_PROFILE,
            ...parsedV2Profile,
            ...sanitizeExtendedPassportFields(parsedV2Profile),
          };
          const v1Custom = isGuestProfileCustomized(profile);
          const v2Custom = isGuestProfileCustomized(normalizedV2);
          const v1Ts = parseTimestampMs(profile.lastUpdatedAt);
          const v2Ts = parseTimestampMs(normalizedV2.lastUpdatedAt);
          if ((!v1Custom && v2Custom) || (v2Custom && v2Ts > v1Ts)) {
            profile = normalizedV2;
          }
        }
      }

      const rawV2Apps = window.localStorage.getItem('maukaloop_v2_guest_applications');
      if (rawV2Apps) {
        const parsedV2Apps = JSON.parse(rawV2Apps);
        if (Array.isArray(parsedV2Apps)) {
          for (const item of parsedV2Apps) {
            if (
              !item ||
              typeof item.opportunityId !== 'string' ||
              isForeignOwnerUid(item.userId, targetUid)
            ) {
              continue;
            }
            const cleanOppId = sanitizeId(item.opportunityId);
            const prev = appsByOpp.get(cleanOppId);
            if (!prev) {
              appsByOpp.set(cleanOppId, item as TrackedApplication);
            } else {
              const prevTs = parseTimestampMs(
                prev.updatedAt,
                prev.lastClientModifiedMs,
                prev.savedAt
              );
              const nextTs = parseTimestampMs(
                item.updatedAt,
                item.lastClientModifiedMs,
                item.savedAt
              );
              if (nextTs > prevTs) {
                appsByOpp.set(cleanOppId, item as TrackedApplication);
              }
            }
          }
        }
      }

      const rawV2NotifState = window.localStorage.getItem(
        'maukaloop_v2_notif_read_state'
      );
      if (rawV2NotifState) {
        const parsedReadState = JSON.parse(rawV2NotifState) as Record<
          string,
          NotificationReadStateEntry
        >;
        if (
          parsedReadState &&
          typeof parsedReadState === 'object' &&
          !Array.isArray(parsedReadState) &&
          Object.keys(parsedReadState).length > 0
        ) {
          preferences = {
            ...(preferences ?? { ownerUid: 'guest' }),
            notificationReadState: {
              ...parsedReadState,
              ...(preferences?.notificationReadState ?? {}),
            },
          };
        }
      }
    } catch {
      // Ignore malformed storage entries
    }
  }

  return {
    profile,
    applications: Array.from(appsByOpp.values()),
    collections,
    personalReminders,
    scheduledReminders,
    preferences,
  };
}

/**
 * Isolates account-specific active caches on sign-out or account switch:
 * - Safely vaults unsynced pending records belonging strictly to `uid` (e.g. Supabase-only or partial migrations).
 * - Preserves genuine `anonymous_guest` data cleanly if no authenticated user data contaminated it.
 * - Wipes all active account, notification, report, admin, and organization caches so User B
 *   and public guests can never inspect User A's records.
 */
export function isolateAccountCachesOnLogout(
  uid: string | null,
  options?: {
    preserveAnonymousGuestData?: boolean;
    vaultPendingRecords?: boolean;
  }
): {
  vaultedPendingForUid: string | null;
  preservedAnonymousGuestData: boolean;
} {
  const cleanUid = uid && uid.trim() && uid.trim() !== 'guest' ? uid.trim() : null;
  const ownership = getGuestStorageOwnership();
  const storedProfile = loadGuestProfileFromStorage();
  const storedApps = loadGuestApplicationsFromStorage();
  const storedCollections = loadGuestCollectionsFromStorage();
  const storedPersonalReminders = loadGuestPersonalRemindersFromStorage();
  const storedScheduledReminders = loadGuestScheduledRemindersFromStorage();
  const storedPrefs = loadGuestPreferencesFromStorage();

  const hasNonDefaultProfile = isGuestProfileCustomized(storedProfile);
  const hasAnyStoredRecords =
    hasNonDefaultProfile ||
    storedApps.length > 0 ||
    storedCollections.length > 0 ||
    storedPersonalReminders.length > 0 ||
    storedScheduledReminders.length > 0 ||
    Boolean(storedPrefs);

  let vaultedPendingForUid: string | null = null;
  let preservedAnonymousGuestData = false;

  // 1. Check whether active storage holds genuine, uncontaminated anonymous guest records
  const hasForeignRecordMarkers =
    (storedProfile.uid && storedProfile.uid !== 'guest') ||
    storedApps.some((a) => Boolean(a.userId && a.userId !== 'guest')) ||
    storedCollections.some((c) => Boolean(c.ownerUid && c.ownerUid !== 'guest')) ||
    storedPersonalReminders.some((r) => Boolean(r.userId && r.userId !== 'guest')) ||
    storedScheduledReminders.some((r) => Boolean(r.studentUid && r.studentUid !== 'guest')) ||
    Boolean(storedPrefs?.ownerUid && storedPrefs.ownerUid !== 'guest');

  const isPureAnonymousGuest =
    options?.preserveAnonymousGuestData !== false &&
    (!ownership
      ? !cleanUid
      : ownership.ownerType === 'anonymous_guest' && !ownership.ownerUid) &&
    !hasForeignRecordMarkers &&
    hasAnyStoredRecords;

  // 2. Vault pending unsynced records strictly for `cleanUid` when appropriate
  const ledgerEntry = cleanUid ? normalizeLedgerEntry(getMigrationLedger()[cleanUid]) : null;
  const shouldVaultForUid = Boolean(
    cleanUid &&
      hasAnyStoredRecords &&
      (options?.vaultPendingRecords === true ||
        ledgerEntry?.status === 'partial' ||
        ledgerEntry?.status === 'in_progress') &&
      (!ownership ||
        ownership.ownerType === 'anonymous_guest' ||
        (ownership.ownerType === 'authenticated_cache' && ownership.ownerUid === cleanUid))
  );

  if (shouldVaultForUid && cleanUid) {
    const ownApps = storedApps.filter((a) => !isForeignOwnerUid(a.userId, cleanUid));
    const ownCols = storedCollections.filter(
      (c) => !isForeignOwnerUid(c.ownerUid, cleanUid)
    );
    const ownPersonalRems = storedPersonalReminders.filter(
      (r) => !isForeignOwnerUid(r.userId, cleanUid)
    );
    const ownSchedRems = storedScheduledReminders.filter(
      (r) => !isForeignOwnerUid(r.studentUid, cleanUid)
    );
    const ownProfile = !isForeignOwnerUid(storedProfile.uid, cleanUid)
      ? storedProfile
      : undefined;
    const ownPrefs =
      storedPrefs && !isForeignOwnerUid(storedPrefs.ownerUid, cleanUid)
        ? storedPrefs
        : null;

    savePendingMigrationRecordsForUser(cleanUid, {
      ...(ownProfile && isGuestProfileCustomized(ownProfile) ? { profile: ownProfile } : {}),
      apps: ownApps,
      collections: ownCols,
      personalReminders: ownPersonalRems,
      scheduledReminders: ownSchedRems,
      preferences: ownPrefs,
    });
    vaultedPendingForUid = cleanUid;
  }

  // 3. Wipe ALL active workspace, admin, org, report, and legacy user caches
  clearGuestDataFromStorage({ includeAllDomains: true });
  setLastAuthenticatedUid(null);

  // 4. Restore ONLY genuine anonymous guest data if it was never owned by any account
  if (isPureAnonymousGuest) {
    if (hasNonDefaultProfile) {
      saveGuestProfileToStorage(storedProfile, { ownerType: 'anonymous_guest' });
    }
    if (storedApps.length > 0) {
      saveGuestApplicationsToStorage(storedApps, { ownerType: 'anonymous_guest' });
    }
    if (storedCollections.length > 0) {
      saveGuestCollectionsToStorage(storedCollections, {
        ownerType: 'anonymous_guest',
      });
    }
    if (storedPersonalReminders.length > 0) {
      saveGuestPersonalRemindersToStorage(storedPersonalReminders, {
        ownerType: 'anonymous_guest',
      });
    }
    if (storedScheduledReminders.length > 0) {
      saveGuestScheduledRemindersToStorage(storedScheduledReminders, {
        ownerType: 'anonymous_guest',
      });
    }
    if (storedPrefs) {
      saveGuestPreferencesToStorage(storedPrefs, { ownerType: 'anonymous_guest' });
    }
    preservedAnonymousGuestData = true;
  }

  return {
    vaultedPendingForUid,
    preservedAnonymousGuestData,
  };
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

function getMigrationLedger(): Record<string, RawMigrationLedgerEntry> {
  if (hasLocalStorage()) {
    try {
      const raw = window.localStorage.getItem(MIGRATION_LEDGER_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, RawMigrationLedgerEntry>;
        if (parsed && typeof parsed === 'object') {
          memoryMigrationLedger = parsed;
          return parsed;
        }
      }
    } catch {
      // Fallback
    }
  }
  return { ...memoryMigrationLedger };
}

function saveMigrationLedger(ledger: Record<string, RawMigrationLedgerEntry>): void {
  memoryMigrationLedger = { ...ledger };
  if (hasLocalStorage()) {
    try {
      window.localStorage.setItem(MIGRATION_LEDGER_STORAGE_KEY, JSON.stringify(ledger));
    } catch {
      // Ignore
    }
  }
}

function normalizeLedgerEntry(
  raw: RawMigrationLedgerEntry | undefined
): MigrationLedgerCheckpoint | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    return {
      status: 'completed',
      fingerprint: raw,
      updatedAtMs: 0,
      confirmedProfile: true,
      confirmedAppIds: [],
      confirmedCollectionIds: [],
      confirmedPersonalReminderIds: [],
      confirmedScheduledReminderKeys: [],
      confirmedPreferences: true,
    };
  }
  if (typeof raw === 'object' && typeof raw.fingerprint === 'string') {
    return {
      status: raw.status || 'in_progress',
      fingerprint: raw.fingerprint,
      updatedAtMs: typeof raw.updatedAtMs === 'number' ? raw.updatedAtMs : 0,
      confirmedProfile: Boolean(raw.confirmedProfile),
      confirmedAppIds: Array.isArray(raw.confirmedAppIds) ? [...raw.confirmedAppIds] : [],
      confirmedCollectionIds: Array.isArray(raw.confirmedCollectionIds)
        ? [...raw.confirmedCollectionIds]
        : [],
      confirmedPersonalReminderIds: Array.isArray(raw.confirmedPersonalReminderIds)
        ? [...raw.confirmedPersonalReminderIds]
        : [],
      confirmedScheduledReminderKeys: Array.isArray(raw.confirmedScheduledReminderKeys)
        ? [...raw.confirmedScheduledReminderKeys]
        : [],
      confirmedPreferences: Boolean(raw.confirmedPreferences),
    };
  }
  return null;
}

/**
 * Checks whether a guest profile (including Eligibility Passport & preference fields)
 * differs meaningfully from EMPTY_STUDENT_PROFILE.
 */
export function isGuestProfileCustomized(
  guest: StudentProfile,
  defaults: StudentProfile = EMPTY_STUDENT_PROFILE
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
    JSON.stringify(sanitizeExamQualifications(guest.examQualifications)) !==
    JSON.stringify(sanitizeExamQualifications(defaults.examQualifications))
  ) {
    return true;
  }
  if (
    JSON.stringify(guest.followedPrograms) !==
    JSON.stringify(defaults.followedPrograms)
  ) {
    return true;
  }
  if (guest.hiddenOpportunityIds.length > 0) return true;

  // Extended Eligibility Passport fields
  for (const field of EXTENDED_PASSPORT_STRING_FIELDS) {
    const gv = guest[field];
    const dv = defaults[field];
    if (typeof gv === 'string' && gv.trim() !== '' && gv !== dv) return true;
  }
  for (const field of EXTENDED_PASSPORT_ENUM_FIELDS) {
    const gv = guest[field];
    const dv = defaults[field];
    if (
      gv !== undefined &&
      gv !== dv &&
      gv !== 'Not provided' &&
      gv !== 'Not specified'
    ) {
      return true;
    }
  }
  for (const field of EXTENDED_PASSPORT_ARRAY_FIELDS) {
    const gv = guest[field];
    const dv = defaults[field] ?? [];
    if (Array.isArray(gv) && gv.length > 0 && JSON.stringify(gv) !== JSON.stringify(dv)) {
      return true;
    }
  }
  if (
    typeof guest.activeBacklogsCount === 'number' &&
    guest.activeBacklogsCount !== defaults.activeBacklogsCount
  ) {
    return true;
  }
  if (typeof guest.ageYears === 'number' && guest.ageYears !== defaults.ageYears) {
    return true;
  }
  if (
    typeof guest.quietHoursEnabled === 'boolean' &&
    guest.quietHoursEnabled !== defaults.quietHoursEnabled
  ) {
    return true;
  }
  if (
    guest.notificationCategories &&
    JSON.stringify(guest.notificationCategories) !==
      JSON.stringify(defaults.notificationCategories)
  ) {
    return true;
  }

  return false;
}

/**
 * Deterministic Profile & Eligibility Passport Merge Policy:
 * - Never overwrites richer or newer cloud account data with empty, default, or stale guest values.
 * - If account profile does not exist yet (new user), seeds from guest profile + auth user identity.
 * - If account profile exists, keeps account scalar values whenever cloud has non-default values
 *   or a newer timestamp (`accountUpdatedAtMs >= guestUpdatedAtMs`), filling only missing/default
 *   cloud fields from customized guest Passport fields.
 * - Unions non-default guest array items deterministically within schema bounds.
 */
export function mergeGuestAndAccountProfile(
  guest: StudentProfile,
  account: StudentProfile | null,
  authUser: Pick<AuthenticatedUserSummary, 'uid' | 'displayName' | 'email'>,
  defaults: StudentProfile = EMPTY_STUDENT_PROFILE,
  options?: {
    guestUpdatedAtMs?: number | null;
    accountUpdatedAtMs?: number | null;
  }
): {
  mergedProfile: StudentProfile;
  hadGuestChanges: boolean;
  conflictsResolved: number;
} {
  const guestCustomized = isGuestProfileCustomized(guest, defaults);
  const resolvedDisplayName = sanitizeString(
    account?.displayName &&
      account.displayName !== 'Student' &&
      account.displayName !== defaults.displayName
      ? account.displayName
      : authUser.displayName ||
          (guest.displayName !== defaults.displayName ? guest.displayName : 'Student'),
    100,
    'Student'
  );
  const resolvedEmail = sanitizeString(
    account?.email && account.email !== 'student@campus.ac.in'
      ? account.email
      : authUser.email || '',
    150,
    ''
  );

  // Case A: Brand-new account with no existing cloud profile document
  if (!account) {
    const mergedNew: StudentProfile = {
      ...guest,
      uid: authUser.uid,
      displayName: resolvedDisplayName,
      email: resolvedEmail,
      onboardingCompleted: Boolean(guest.onboardingCompleted && guest.degree && guest.graduationYear),
    };
    return {
      mergedProfile: mergedNew,
      hadGuestChanges: guestCustomized,
      conflictsResolved: 0,
    };
  }

  // Case B: Existing account profile exists — protect richer/newer cloud fields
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

  const accountTs = parseTimestampMs(
    options?.accountUpdatedAtMs,
    account.lastUpdatedAt
  );
  const guestTs = parseTimestampMs(
    options?.guestUpdatedAtMs,
    guest.lastUpdatedAt
  );
  const cloudIsNewer = accountTs > 0 && guestTs > 0 && accountTs > guestTs;

  let conflictsResolved = 0;

  const pickScalar = <T>(
    accountVal: T,
    guestVal: T,
    defaultVal: T,
    isEmpty?: (val: T) => boolean
  ): T => {
    const guestChanged = guestVal !== defaultVal && !(isEmpty && isEmpty(guestVal));
    const accountChanged =
      accountVal !== defaultVal && !(isEmpty && isEmpty(accountVal));

    if (accountChanged && guestChanged && accountVal !== guestVal) {
      conflictsResolved += 1;
      // Preserve existing/newer cloud account value deterministically
      return accountVal;
    }
    if (!accountChanged && guestChanged) {
      // Fill missing/default cloud field from customized guest value
      return guestVal;
    }
    return accountVal;
  };

  // Merge arrays by preserving all account items and adding only explicitly added (non-default) guest items
  const mergeLists = (
    accountList: string[] | undefined,
    guestList: string[] | undefined,
    defaultList: string[] | undefined,
    maxItems: number,
    maxItemLen: number
  ): string[] => {
    const acct = Array.isArray(accountList) ? accountList : [];
    const gst = Array.isArray(guestList) ? guestList : [];
    const def = Array.isArray(defaultList) ? defaultList : [];
    const guestAdded = gst.filter((item) => !def.includes(item));
    const combined = Array.from(new Set([...acct, ...guestAdded]));
    return sanitizeStringArray(combined, maxItems, maxItemLen);
  };

  const mergedProfile: StudentProfile = {
    ...account,
    uid: authUser.uid,
    displayName: resolvedDisplayName,
    email: resolvedEmail,
    academicStage: pickScalar(
      account.academicStage,
      guest.academicStage,
      defaults.academicStage
    ),
    degree: pickScalar(
      account.degree,
      guest.degree,
      defaults.degree,
      (v) => !v.trim()
    ),
    branch: pickScalar(
      account.branch,
      guest.branch,
      defaults.branch,
      (v) => !v.trim()
    ),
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
    skills: mergeLists(account.skills, guest.skills, defaults.skills, 100, 50),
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
    onboardingCompleted: Boolean(account.onboardingCompleted || guest.onboardingCompleted),
  };

  if (
    (Array.isArray(account.examQualifications) && account.examQualifications.length > 0) ||
    (Array.isArray(guest.examQualifications) && guest.examQualifications.length > 0) ||
    mergedProfile.qualifiedExams.length > 0
  ) {
    mergedProfile.examQualifications = mergeExamQualifications(
      account.examQualifications,
      guest.examQualifications,
      mergedProfile.qualifiedExams
    );
    mergedProfile.qualifiedExams = mergedProfile.examQualifications.map((e) => e.exam);
  }

  // Deterministically merge extended Eligibility Passport fields (preserving cloud when present or newer)
  for (const field of EXTENDED_PASSPORT_STRING_FIELDS) {
    const acctVal = account[field];
    const guestVal = guest[field];
    const acctSet = typeof acctVal === 'string' && acctVal.trim().length > 0;
    const guestSet = typeof guestVal === 'string' && guestVal.trim().length > 0;
    if (acctSet && guestSet && acctVal !== guestVal) {
      conflictsResolved += 1;
      (mergedProfile as unknown as Record<string, unknown>)[field] = acctVal;
    } else if (!acctSet && guestSet) {
      (mergedProfile as unknown as Record<string, unknown>)[field] = guestVal;
    }
  }

  for (const field of EXTENDED_PASSPORT_ENUM_FIELDS) {
    const acctVal = account[field];
    const guestVal = guest[field];
    const isEmptyEnum = (v: unknown) =>
      v === undefined || v === null || v === '' || v === 'Not provided' || v === 'Not specified';
    const acctSet = !isEmptyEnum(acctVal);
    const guestSet = !isEmptyEnum(guestVal);
    if (acctSet && guestSet && acctVal !== guestVal) {
      conflictsResolved += 1;
      (mergedProfile as unknown as Record<string, unknown>)[field] = acctVal;
    } else if (!acctSet && guestSet) {
      (mergedProfile as unknown as Record<string, unknown>)[field] = guestVal;
    }
  }

  for (const field of EXTENDED_PASSPORT_ARRAY_FIELDS) {
    const acctArr = account[field];
    const guestArr = guest[field];
    const defArr = defaults[field] ?? [];
    if (
      (Array.isArray(acctArr) && acctArr.length > 0) ||
      (Array.isArray(guestArr) && guestArr.length > 0)
    ) {
      (mergedProfile as unknown as Record<string, unknown>)[field] = mergeLists(
        acctArr,
        guestArr,
        defArr,
        20,
        60
      );
    }
  }

  if (account.activeBacklogsCount !== undefined && guest.activeBacklogsCount !== undefined) {
    if (account.activeBacklogsCount !== guest.activeBacklogsCount) {
      conflictsResolved += 1;
    }
    mergedProfile.activeBacklogsCount = account.activeBacklogsCount;
  } else if (account.activeBacklogsCount === undefined && guest.activeBacklogsCount !== undefined) {
    mergedProfile.activeBacklogsCount = guest.activeBacklogsCount;
  }

  if (account.ageYears !== undefined && guest.ageYears !== undefined) {
    if (account.ageYears !== guest.ageYears) {
      conflictsResolved += 1;
    }
    mergedProfile.ageYears = account.ageYears;
  } else if (account.ageYears === undefined && guest.ageYears !== undefined) {
    mergedProfile.ageYears = guest.ageYears;
  }

  if (account.quietHoursEnabled !== undefined && guest.quietHoursEnabled !== undefined) {
    if (account.quietHoursEnabled !== guest.quietHoursEnabled) {
      conflictsResolved += 1;
    }
    mergedProfile.quietHoursEnabled = account.quietHoursEnabled;
  } else if (account.quietHoursEnabled === undefined && guest.quietHoursEnabled !== undefined) {
    mergedProfile.quietHoursEnabled = guest.quietHoursEnabled;
  }

  if (!account.notificationCategories && guest.notificationCategories) {
    mergedProfile.notificationCategories = { ...guest.notificationCategories };
  } else if (
    account.notificationCategories &&
    guest.notificationCategories &&
    JSON.stringify(account.notificationCategories) !==
      JSON.stringify(guest.notificationCategories)
  ) {
    conflictsResolved += 1;
    mergedProfile.notificationCategories = { ...account.notificationCategories };
  }

  // Preserve the newer timestamp on the merged profile
  if (cloudIsNewer && account.lastUpdatedAt) {
    mergedProfile.lastUpdatedAt = account.lastUpdatedAt;
  } else if (guestTs > accountTs && guest.lastUpdatedAt) {
    mergedProfile.lastUpdatedAt = guest.lastUpdatedAt;
  } else if (account.lastUpdatedAt) {
    mergedProfile.lastUpdatedAt = account.lastUpdatedAt;
  }

  const baselineAccount: StudentProfile = {
    ...account,
    uid: authUser.uid,
    displayName: resolvedDisplayName,
    email: resolvedEmail,
  };
  const didChangeFromAccount =
    JSON.stringify(mergedProfile) !== JSON.stringify(baselineAccount);

  return {
    mergedProfile,
    hadGuestChanges: didChangeFromAccount,
    conflictsResolved,
  };
}

/**
 * Deterministic Application Tracker & Saved Opportunities Merge Policy:
 * - Matches duplicates by canonical `opportunityId` (preventing duplicate records).
 * - Preserves newer cloud records when `cloudUpdatedAt > guestUpdatedAt`.
 * - Never regresses a more advanced account stage (`Applied`, `Interview`, etc.) with a basic guest stage (`Saved`).
 * - Preserves private preparation notes, saved bookmarks, and timeline history without data loss.
 */
export function mergeGuestAndAccountApplications(
  guestApps: TrackedApplication[],
  accountApps: TrackedApplication[],
  uid: string,
  deletedAppTombstones?: Array<{ opportunityId: string; deletedAtMs: number }>
): {
  mergedApps: TrackedApplication[];
  toUpsert: TrackedApplication[];
  conflictsResolved: number;
} {
  const tombstoneByOppId = new Map<string, number>();
  for (const t of deletedAppTombstones || []) {
    if (!t || !t.opportunityId) continue;
    const cleanOppId = sanitizeId(t.opportunityId);
    const ts = typeof t.deletedAtMs === 'number' && Number.isFinite(t.deletedAtMs) ? t.deletedAtMs : 0;
    const prev = tombstoneByOppId.get(cleanOppId);
    if (prev === undefined || ts > prev) {
      tombstoneByOppId.set(cleanOppId, ts);
    }
  }

  const accountByOppId = new Map<string, TrackedApplication>();
  for (const app of accountApps || []) {
    if (!app || !app.opportunityId) continue;
    const cleanOppId = sanitizeId(app.opportunityId);
    accountByOppId.set(cleanOppId, {
      ...app,
      opportunityId: cleanOppId,
      userId: uid,
    });
  }

  if (!guestApps || guestApps.length === 0) {
    return {
      mergedApps: Array.from(accountByOppId.values()),
      toUpsert: [],
      conflictsResolved: 0,
    };
  }

  // Deduplicate incoming guest apps by canonical opportunityId first
  const dedupedGuestByOppId = new Map<string, TrackedApplication>();
  for (const item of guestApps) {
    if (!item || !item.opportunityId) continue;
    const cleanOppId = sanitizeId(item.opportunityId);
    const prev = dedupedGuestByOppId.get(cleanOppId);
    if (!prev) {
      dedupedGuestByOppId.set(cleanOppId, item);
    } else {
      const prevTs = parseTimestampMs(prev.updatedAt, prev.lastClientModifiedMs, prev.savedAt);
      const itemTs = parseTimestampMs(item.updatedAt, item.lastClientModifiedMs, item.savedAt);
      const prevRank = STAGE_PROGRESSION_RANK[prev.stage] ?? 1;
      const itemRank = STAGE_PROGRESSION_RANK[item.stage] ?? 1;
      if (itemTs > prevTs || (itemTs === prevTs && itemRank > prevRank)) {
        dedupedGuestByOppId.set(cleanOppId, item);
      }
    }
  }

  const toUpsert: TrackedApplication[] = [];
  let conflictsResolved = 0;

  for (const [cleanOppId, guestItem] of dedupedGuestByOppId.entries()) {
    const canonicalId = sanitizeId(`${uid}_${cleanOppId}`);
    const existingAccountApp = accountByOppId.get(cleanOppId);

    // Server deletion tombstone check: never resurrect a deleted app from stale local caches
    if (!existingAccountApp && tombstoneByOppId.has(cleanOppId)) {
      const tombstoneMs = tombstoneByOppId.get(cleanOppId)!;
      const guestTs = parseTimestampMs(
        guestItem.updatedAt,
        guestItem.lastClientModifiedMs,
        guestItem.savedAt
      );
      if (tombstoneMs === 0 || guestTs === 0 || guestTs <= tombstoneMs) {
        conflictsResolved += 1;
        continue;
      }
    }

    if (!existingAccountApp) {
      const migratedApp: TrackedApplication = {
        ...guestItem,
        ...(guestItem.notAppliedReason !== undefined ? { notAppliedReason: normalizeNotAppliedReason(guestItem.notAppliedReason, guestItem.stage, guestItem.appliedAt) } : {}),
        id: canonicalId,
        userId: uid,
        opportunityId: cleanOppId,
        opportunityTitle: sanitizeString(guestItem.opportunityTitle, 160, 'Opportunity'),
        organization: sanitizeString(guestItem.organization, 120, 'Organization'),
        category: sanitizeString(guestItem.category, 40, 'Internships'),
        deadline: sanitizeString(guestItem.deadline, 40, 'Rolling'),
        officialUrl: sanitizeString(guestItem.officialUrl, 300, 'https://india.gov.in'),
        notes: sanitizeString(guestItem.notes, 1000, ''),
        reminderDate: sanitizeString(guestItem.reminderDate, 40, ''),
      };
      accountByOppId.set(cleanOppId, migratedApp);
      toUpsert.push(migratedApp);
    } else {
      conflictsResolved += 1;

      const accountTs = parseTimestampMs(
        existingAccountApp.updatedAt,
        existingAccountApp.lastClientModifiedMs
      );
      const guestTs = parseTimestampMs(
        guestItem.updatedAt,
        guestItem.lastClientModifiedMs
      );
      const cloudIsStrictlyNewer =
        accountTs > 0 && guestTs > 0 && accountTs > guestTs;

      const acctRank = STAGE_PROGRESSION_RANK[existingAccountApp.stage] ?? 1;
      const guestRank = STAGE_PROGRESSION_RANK[guestItem.stage] ?? 1;

      // Preserve newer cloud stage when cloud is strictly newer; otherwise monotonic higher stage wins
      const winningStage = cloudIsStrictlyNewer
        ? existingAccountApp.stage
        : guestRank > acctRank
          ? guestItem.stage
          : existingAccountApp.stage;

      const acctNotes = (existingAccountApp.notes || '').trim();
      const guestNotes = (guestItem.notes || '').trim();
      let mergedNotes = acctNotes;
      if (!acctNotes && guestNotes) {
        mergedNotes = guestNotes;
      } else if (
        acctNotes &&
        guestNotes &&
        acctNotes !== guestNotes &&
        !acctNotes.includes(guestNotes)
      ) {
        mergedNotes = sanitizeString(`${acctNotes} | ${guestNotes}`, 1000, acctNotes);
      }

      const mergedReminder =
        existingAccountApp.reminderDate?.trim() ||
        guestItem.reminderDate?.trim() ||
        '';

      // Merge history entries without duplicates
      const combinedHistoryMap = new Map<
        string,
        NonNullable<TrackedApplication['history']>[number]
      >();
      for (const h of existingAccountApp.history || []) {
        if (h?.id) combinedHistoryMap.set(h.id, h);
      }
      for (const h of guestItem.history || []) {
        if (h?.id && !combinedHistoryMap.has(h.id)) {
          combinedHistoryMap.set(h.id, h);
        }
      }
      const mergedHistory =
        combinedHistoryMap.size > 0
          ? Array.from(combinedHistoryMap.values()).sort((a, b) =>
              a.timestamp.localeCompare(b.timestamp)
            )
          : existingAccountApp.history;

      const mergedIsSaved =
        existingAccountApp.isSavedBookmark !== undefined ||
        guestItem.isSavedBookmark !== undefined
          ? Boolean(existingAccountApp.isSavedBookmark || guestItem.isSavedBookmark)
          : undefined;

      const mergedReferenceId =
        existingAccountApp.referenceId || guestItem.referenceId;
      const mergedNextFollowUp =
        existingAccountApp.nextFollowUpDate || guestItem.nextFollowUpDate;
      const mergedInterviewDate =
        existingAccountApp.interviewOrAssessmentDate ||
        guestItem.interviewOrAssessmentDate;
      const mergedSavedAt = existingAccountApp.savedAt || guestItem.savedAt;
      const mergedAppliedAt = existingAccountApp.appliedAt || guestItem.appliedAt;
      const mergedReason = normalizeNotAppliedReason(
        cloudIsStrictlyNewer || guestItem.notAppliedReason === undefined ? existingAccountApp.notAppliedReason : guestItem.notAppliedReason,
        winningStage, mergedAppliedAt
      );

      const changed =
        mergedReason !== (existingAccountApp.notAppliedReason ?? null) ||
        winningStage !== existingAccountApp.stage ||
        mergedNotes !== acctNotes ||
        mergedReminder !== (existingAccountApp.reminderDate || '') ||
        mergedIsSaved !== existingAccountApp.isSavedBookmark ||
        mergedReferenceId !== existingAccountApp.referenceId ||
        mergedNextFollowUp !== existingAccountApp.nextFollowUpDate ||
        mergedInterviewDate !== existingAccountApp.interviewOrAssessmentDate ||
        (mergedHistory?.length ?? 0) !== (existingAccountApp.history?.length ?? 0);

      if (changed) {
        const updatedApp: TrackedApplication = {
          ...existingAccountApp,
          id: existingAccountApp.id || canonicalId,
          userId: uid,
          opportunityId: cleanOppId,
          stage: winningStage,
          notes: mergedNotes,
          reminderDate: mergedReminder,
          savedAt: mergedSavedAt,
          appliedAt: mergedAppliedAt,
          ...(mergedReason !== null || existingAccountApp.notAppliedReason !== undefined || guestItem.notAppliedReason !== undefined ? { notAppliedReason: mergedReason } : {}),
          nextFollowUpDate: mergedNextFollowUp,
          interviewOrAssessmentDate: mergedInterviewDate,
          referenceId: mergedReferenceId,
          ...(mergedIsSaved !== undefined ? { isSavedBookmark: mergedIsSaved } : {}),
          ...(mergedHistory ? { history: mergedHistory } : {}),
          updatedAt:
            cloudIsStrictlyNewer && existingAccountApp.updatedAt
              ? existingAccountApp.updatedAt
              : existingAccountApp.updatedAt || guestItem.updatedAt,
        };
        accountByOppId.set(cleanOppId, updatedApp);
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

/**
 * Deterministic Saved Collections Merge Policy:
 * - Deduplicates by collection id or case-insensitive trimmed name.
 * - Unions opportunityIds deterministically without duplicates.
 * - Preserves newer cloud metadata (`name`, `description`) when cloud is newer.
 */
export function mergeGuestAndAccountCollections(
  guestCollections: GuestSavedCollection[],
  accountCollections: GuestSavedCollection[],
  uid: string
): {
  mergedCollections: GuestSavedCollection[];
  toUpsert: GuestSavedCollection[];
  conflictsResolved: number;
} {
  const byId = new Map<string, GuestSavedCollection>();
  const idByNormalizedName = new Map<string, string>();

  for (const acct of accountCollections || []) {
    if (!acct || !acct.id || !acct.name) continue;
    const cleanId = sanitizeId(acct.id);
    const normalized: GuestSavedCollection = {
      ...acct,
      id: cleanId,
      name: sanitizeString(acct.name, 80, 'Saved Collection'),
      description: sanitizeOptionalString(acct.description, 240),
      opportunityIds: sanitizeStringArray(acct.opportunityIds, 100, 128).map(sanitizeId),
      ownerUid: uid,
    };
    byId.set(cleanId, normalized);
    idByNormalizedName.set(normalized.name.toLowerCase(), cleanId);
  }

  if (!guestCollections || guestCollections.length === 0) {
    return {
      mergedCollections: Array.from(byId.values()),
      toUpsert: [],
      conflictsResolved: 0,
    };
  }

  const toUpsert: GuestSavedCollection[] = [];
  let conflictsResolved = 0;

  for (const guestCol of guestCollections) {
    if (!guestCol || !guestCol.id || !guestCol.name) continue;
    const cleanGuestId = sanitizeId(guestCol.id);
    const cleanGuestName = sanitizeString(guestCol.name, 80, 'Saved Collection');
    const cleanGuestOpps = sanitizeStringArray(guestCol.opportunityIds, 100, 128).map(
      sanitizeId
    );

    const existingId =
      (byId.has(cleanGuestId) ? cleanGuestId : null) ??
      idByNormalizedName.get(cleanGuestName.toLowerCase()) ??
      null;

    if (!existingId) {
      const canonicalId = sanitizeId(`${uid}_${cleanGuestId}`);
      const migratedCol: GuestSavedCollection = {
        id: canonicalId,
        name: cleanGuestName,
        description: sanitizeOptionalString(guestCol.description, 240),
        opportunityIds: cleanGuestOpps,
        ownerUid: uid,
        createdAt: guestCol.createdAt || new Date().toISOString(),
        updatedAt: guestCol.updatedAt || new Date().toISOString(),
      };
      byId.set(canonicalId, migratedCol);
      idByNormalizedName.set(cleanGuestName.toLowerCase(), canonicalId);
      toUpsert.push(migratedCol);
    } else {
      conflictsResolved += 1;
      const existing = byId.get(existingId)!;
      const acctTs = parseTimestampMs(existing.updatedAt, existing.createdAt);
      const guestTs = parseTimestampMs(guestCol.updatedAt, guestCol.createdAt);
      const cloudNewerOrEqual = acctTs >= guestTs;

      const mergedOppIds = sanitizeStringArray(
        [...existing.opportunityIds, ...cleanGuestOpps],
        100,
        128
      );
      const mergedDesc = cloudNewerOrEqual
        ? existing.description || sanitizeOptionalString(guestCol.description, 240)
        : sanitizeOptionalString(guestCol.description, 240) || existing.description;

      const changed =
        mergedOppIds.length !== existing.opportunityIds.length ||
        mergedDesc !== existing.description;

      if (changed) {
        const updatedCol: GuestSavedCollection = {
          ...existing,
          description: mergedDesc,
          opportunityIds: mergedOppIds,
          ownerUid: uid,
          updatedAt:
            cloudNewerOrEqual && existing.updatedAt
              ? existing.updatedAt
              : guestCol.updatedAt || existing.updatedAt,
        };
        byId.set(existingId, updatedCol);
        toUpsert.push(updatedCol);
      }
    }
  }

  return {
    mergedCollections: Array.from(byId.values()),
    toUpsert,
    conflictsResolved,
  };
}

/**
 * Deterministic Personal Reminders Merge Policy:
 * - Deduplicates by canonical id or logical key (`opportunityId|title|date|type`).
 * - Preserves newer cloud records when `cloud.updatedAt >= guest.updatedAt`.
 */
export function mergeGuestAndAccountPersonalReminders(
  guestReminders: PersonalReminder[],
  accountReminders: PersonalReminder[],
  uid: string
): {
  mergedReminders: PersonalReminder[];
  toUpsert: PersonalReminder[];
  conflictsResolved: number;
} {
  const buildLogicalKey = (r: PersonalReminder) =>
    `${sanitizeId(r.opportunityId || 'general')}::${r.title.trim().toLowerCase()}::${r.reminderDate.trim()}::${r.reminderType}`;

  const byId = new Map<string, PersonalReminder>();
  const idByLogicalKey = new Map<string, string>();

  for (const acct of accountReminders || []) {
    if (!acct || !acct.id || !acct.title) continue;
    const normalized: PersonalReminder = { ...acct, userId: uid };
    byId.set(acct.id, normalized);
    idByLogicalKey.set(buildLogicalKey(normalized), acct.id);
  }

  if (!guestReminders || guestReminders.length === 0) {
    return {
      mergedReminders: Array.from(byId.values()),
      toUpsert: [],
      conflictsResolved: 0,
    };
  }

  const toUpsert: PersonalReminder[] = [];
  let conflictsResolved = 0;

  for (const guestRem of guestReminders) {
    if (!guestRem || !guestRem.id || !guestRem.title) continue;
    const logicalKey = buildLogicalKey(guestRem);
    const existingId =
      (byId.has(guestRem.id) ? guestRem.id : null) ??
      idByLogicalKey.get(logicalKey) ??
      null;

    if (!existingId) {
      const migratedId = guestRem.id.startsWith(`${uid}_`)
        ? sanitizeId(guestRem.id)
        : sanitizeId(`${uid}_${guestRem.id}`);
      const migrated: PersonalReminder = {
        ...guestRem,
        id: migratedId,
        userId: uid,
        title: sanitizeString(guestRem.title, 160, 'Reminder'),
        description: sanitizeString(guestRem.description, 500, ''),
      };
      byId.set(migratedId, migrated);
      idByLogicalKey.set(logicalKey, migratedId);
      toUpsert.push(migrated);
    } else {
      conflictsResolved += 1;
      const existing = byId.get(existingId)!;
      const acctTs = parseTimestampMs(existing.updatedAt, existing.createdAt);
      const guestTs = parseTimestampMs(guestRem.updatedAt, guestRem.createdAt);

      // Preserve newer cloud record when cloud is newer or equal
      if (acctTs >= guestTs && acctTs > 0) {
        continue;
      }

      const mergedCompleted = Boolean(existing.completed || guestRem.completed);
      const mergedDesc = existing.description?.trim()
        ? existing.description
        : sanitizeString(guestRem.description, 500, '');

      const changed =
        mergedCompleted !== existing.completed ||
        mergedDesc !== existing.description ||
        (guestTs > acctTs && guestRem.reminderDate !== existing.reminderDate);

      if (changed) {
        const updated: PersonalReminder = {
          ...existing,
          userId: uid,
          completed: mergedCompleted,
          completedAt: existing.completedAt || guestRem.completedAt,
          description: mergedDesc,
          reminderDate:
            guestTs > acctTs ? guestRem.reminderDate : existing.reminderDate,
          updatedAt:
            guestTs > acctTs ? guestRem.updatedAt : existing.updatedAt,
        };
        byId.set(existingId, updated);
        toUpsert.push(updated);
      }
    }
  }

  return {
    mergedReminders: Array.from(byId.values()),
    toUpsert,
    conflictsResolved,
  };
}

/**
 * Deterministic Scheduled Opportunity Reminders Merge Policy:
 * - Re-keys guest reminders to canonical `uid` without duplicates.
 * - Preserves newer cloud records (`cloud.updatedAtIso >= guest.updatedAtIso`).
 */
export function mergeGuestAndAccountScheduledReminders(
  guestReminders: ScheduledOpportunityReminder[],
  accountReminders: ScheduledOpportunityReminder[],
  uid: string
): {
  mergedReminders: ScheduledOpportunityReminder[];
  toUpsert: ScheduledOpportunityReminder[];
  conflictsResolved: number;
} {
  const buildCanonicalKey = (r: ScheduledOpportunityReminder) =>
    r.idempotencyKey
      .replace(/^guest::/, `${uid}::`)
      .replace(/::guest::/, `::${uid}::`);

  const byKey = new Map<string, ScheduledOpportunityReminder>();
  for (const acct of accountReminders || []) {
    if (!acct || !acct.idempotencyKey) continue;
    if (isForeignOwnerUid(acct.studentUid, uid)) continue;
    const key = buildCanonicalKey(acct);
    byKey.set(key, { ...acct, studentUid: uid, idempotencyKey: key });
  }

  if (!guestReminders || guestReminders.length === 0) {
    return {
      mergedReminders: Array.from(byKey.values()),
      toUpsert: [],
      conflictsResolved: 0,
    };
  }

  const toUpsert: ScheduledOpportunityReminder[] = [];
  let conflictsResolved = 0;

  for (const guestRem of guestReminders) {
    if (!guestRem || !guestRem.idempotencyKey) continue;
    if (isForeignOwnerUid(guestRem.studentUid, uid)) continue;
    const canonicalKey = buildCanonicalKey(guestRem);
    const existing = byKey.get(canonicalKey);

    if (!existing) {
      const migrated: ScheduledOpportunityReminder = {
        ...guestRem,
        studentUid: uid,
        idempotencyKey: canonicalKey,
      };
      byKey.set(canonicalKey, migrated);
      toUpsert.push(migrated);
    } else {
      conflictsResolved += 1;
      const acctTs = parseTimestampMs(existing.updatedAtIso, existing.createdAtIso);
      const guestTs = parseTimestampMs(guestRem.updatedAtIso, guestRem.createdAtIso);
      // Preserve newer or equal cloud reminder state (including snooze/dismiss/disable)
      if (acctTs >= guestTs && acctTs > 0) {
        continue;
      }
      if (guestTs > acctTs) {
        const updated: ScheduledOpportunityReminder = {
          ...existing,
          ...guestRem,
          studentUid: uid,
          idempotencyKey: canonicalKey,
        };
        byKey.set(canonicalKey, updated);
        toUpsert.push(updated);
      }
    }
  }

  return {
    mergedReminders: Array.from(byKey.values()),
    toUpsert,
    conflictsResolved,
  };
}

/**
 * Deterministic User Preferences Merge Policy:
 * - Preserves newer or existing cloud preference values.
 * - Re-keys `::guest::` notification read/dismiss state while stripping any foreign-user keys.
 */
export function mergeGuestAndAccountPreferences(
  guestPrefs: GuestUserPreferences | null | undefined,
  accountPrefs: GuestUserPreferences | null | undefined,
  uid: string
): {
  mergedPreferences: GuestUserPreferences | null;
  hadGuestChanges: boolean;
  conflictsResolved: number;
} {
  if (!guestPrefs && !accountPrefs) {
    return { mergedPreferences: null, hadGuestChanges: false, conflictsResolved: 0 };
  }

  if (!guestPrefs) {
    return {
      mergedPreferences: accountPrefs ? { ...accountPrefs, ownerUid: uid } : null,
      hadGuestChanges: false,
      conflictsResolved: 0,
    };
  }

  // Filter notificationReadState keys to exclude any foreign user's keys
  const filterReadState = (
    raw: Record<string, NotificationReadStateEntry> | undefined
  ): Record<string, NotificationReadStateEntry> => {
    const out: Record<string, NotificationReadStateEntry> = {};
    if (!raw) return out;
    for (const [k, v] of Object.entries(raw)) {
      const match = k.match(/::([^:]+)::/);
      if (match && match[1] && match[1] !== 'guest' && match[1] !== uid) {
        continue; // Block foreign user read state
      }
      const migratedKey = k.replace('::guest::', `::${uid}::`);
      out[migratedKey] = {
        isRead: Boolean(v.isRead),
        readAtIso: v.readAtIso ?? null,
        isDismissed: Boolean(v.isDismissed),
        dismissedAtIso: v.dismissedAtIso ?? null,
      };
    }
    return out;
  };

  if (!accountPrefs) {
    const migrated: GuestUserPreferences = {
      ...guestPrefs,
      ownerUid: uid,
      ...(guestPrefs.notificationReadState
        ? { notificationReadState: filterReadState(guestPrefs.notificationReadState) }
        : {}),
    };
    return { mergedPreferences: migrated, hadGuestChanges: true, conflictsResolved: 0 };
  }

  const acctTs = parseTimestampMs(accountPrefs.updatedAt);
  const guestTs = parseTimestampMs(guestPrefs.updatedAt);
  const cloudNewerOrEqual = acctTs >= guestTs;

  let conflictsResolved = 0;

  const pickPref = <T>(acctVal: T | undefined, guestVal: T | undefined): T | undefined => {
    if (acctVal !== undefined && guestVal !== undefined && acctVal !== guestVal) {
      conflictsResolved += 1;
      return cloudNewerOrEqual ? acctVal : guestVal;
    }
    return acctVal !== undefined ? acctVal : guestVal;
  };

  const mergedReadState: Record<string, NotificationReadStateEntry> = {
    ...filterReadState(accountPrefs.notificationReadState),
  };
  const safeGuestReadState = filterReadState(guestPrefs.notificationReadState);
  for (const [k, v] of Object.entries(safeGuestReadState)) {
    const existing = mergedReadState[k];
    mergedReadState[k] = {
      isRead: Boolean(existing?.isRead || v.isRead),
      readAtIso: existing?.readAtIso || v.readAtIso || null,
      isDismissed: Boolean(existing?.isDismissed || v.isDismissed),
      dismissedAtIso: existing?.dismissedAtIso || v.dismissedAtIso || null,
    };
  }

  const merged: GuestUserPreferences = {
    ownerUid: uid,
    digestFrequency: pickPref(accountPrefs.digestFrequency, guestPrefs.digestFrequency),
    quietHours: pickPref(accountPrefs.quietHours, guestPrefs.quietHours),
    quietHoursEnabled: pickPref(
      accountPrefs.quietHoursEnabled,
      guestPrefs.quietHoursEnabled
    ),
    quietHoursStart: pickPref(accountPrefs.quietHoursStart, guestPrefs.quietHoursStart),
    quietHoursEnd: pickPref(accountPrefs.quietHoursEnd, guestPrefs.quietHoursEnd),
    browserAlertsState: pickPref(
      accountPrefs.browserAlertsState,
      guestPrefs.browserAlertsState
    ),
    browserNotificationsEnabled: pickPref(
      accountPrefs.browserNotificationsEnabled,
      guestPrefs.browserNotificationsEnabled
    ),
    notificationCategories:
      accountPrefs.notificationCategories && guestPrefs.notificationCategories
        ? (() => {
            if (
              JSON.stringify(accountPrefs.notificationCategories) !==
              JSON.stringify(guestPrefs.notificationCategories)
            ) {
              conflictsResolved += 1;
            }
            return cloudNewerOrEqual
              ? { ...accountPrefs.notificationCategories }
              : { ...guestPrefs.notificationCategories };
          })()
        : accountPrefs.notificationCategories ?? guestPrefs.notificationCategories,
    ...(Object.keys(mergedReadState).length > 0
      ? { notificationReadState: mergedReadState }
      : {}),
    dateFormat: pickPref(accountPrefs.dateFormat, guestPrefs.dateFormat),
    timeFormat: pickPref(accountPrefs.timeFormat, guestPrefs.timeFormat),
    timezone: pickPref(accountPrefs.timezone, guestPrefs.timezone),
    updatedAt: cloudNewerOrEqual
      ? accountPrefs.updatedAt || guestPrefs.updatedAt
      : guestPrefs.updatedAt || accountPrefs.updatedAt,
  };

  const baselineAccount: GuestUserPreferences = {
    ...accountPrefs,
    ownerUid: uid,
    ...(accountPrefs.notificationReadState
      ? { notificationReadState: filterReadState(accountPrefs.notificationReadState) }
      : {}),
  };

  return {
    mergedPreferences: merged,
    hadGuestChanges: JSON.stringify(merged) !== JSON.stringify(baselineAccount),
    conflictsResolved,
  };
}

export function computeGuestMigrationFingerprint(
  uid: string,
  guestProfile: StudentProfile,
  guestApps: TrackedApplication[],
  extras?: {
    guestCollections?: GuestSavedCollection[];
    guestPersonalReminders?: PersonalReminder[];
    guestScheduledReminders?: ScheduledOpportunityReminder[];
    guestPreferences?: GuestUserPreferences | null;
  }
): string {
  const profileCustomized = isGuestProfileCustomized(guestProfile);
  const dedupedApps = new Map<string, TrackedApplication>();
  for (const a of guestApps || []) {
    if (!a || !a.opportunityId) continue;
    const cleanOppId = sanitizeId(a.opportunityId);
    const prev = dedupedApps.get(cleanOppId);
    if (!prev) {
      dedupedApps.set(cleanOppId, a);
    } else {
      const prevTs = parseTimestampMs(prev.updatedAt, prev.lastClientModifiedMs, prev.savedAt);
      const nextTs = parseTimestampMs(a.updatedAt, a.lastClientModifiedMs, a.savedAt);
      const prevRank = STAGE_PROGRESSION_RANK[prev.stage] ?? 1;
      const nextRank = STAGE_PROGRESSION_RANK[a.stage] ?? 1;
      if (nextTs > prevTs || (nextTs === prevTs && nextRank > prevRank)) {
        dedupedApps.set(cleanOppId, a);
      }
    }
  }
  const appPart = Array.from(dedupedApps.values())
    .map((a) => `${sanitizeId(a.opportunityId)}:${a.stage}:${(a.notes || '').trim()}:${(a.reminderDate || '').trim()}:${a.isSavedBookmark ?? ''}`)
    .sort()
    .join('|');
  const profilePart = profileCustomized
    ? `${guestProfile.academicStage}:${guestProfile.graduationYear}:${guestProfile.degree}:${guestProfile.branch}:${guestProfile.institution}:${guestProfile.skills.join(',')}:${guestProfile.qualifiedExams.join(',')}:${JSON.stringify(sanitizeExamQualifications(guestProfile.examQualifications))}:${guestProfile.followedPrograms.join(',')}:${guestProfile.academicScore ?? ''}:${guestProfile.digestFrequency}:${guestProfile.quietHours}`
    : 'default';

  const colPart = (extras?.guestCollections || [])
    .map(
      (c) =>
        `${sanitizeId(c.id)}:${c.name.trim()}:${Array.from(new Set(c.opportunityIds.map(sanitizeId))).sort().join(',')}`
    )
    .sort()
    .join('|');
  const remPart = (extras?.guestPersonalReminders || [])
    .map((r) => `${r.id}:${r.title}:${r.reminderDate}:${r.completed}`)
    .sort()
    .join('|');
  const schedPart = (extras?.guestScheduledReminders || [])
    .map((r) => `${r.idempotencyKey}:${r.status}:${r.enabled}:${r.updatedAtIso}`)
    .sort()
    .join('|');
  const prefPart = extras?.guestPreferences
    ? JSON.stringify({
        d: extras.guestPreferences.digestFrequency,
        q: extras.guestPreferences.quietHours,
        qe: extras.guestPreferences.quietHoursEnabled,
        b: extras.guestPreferences.browserAlertsState,
        tz: extras.guestPreferences.timezone,
        rs: Object.keys(extras.guestPreferences.notificationReadState || {}).sort(),
      })
    : '';

  const extraSuffix =
    colPart || remPart || schedPart || prefPart
      ? `::${colPart}::${remPart}::${schedPart}::${prefPart}`
      : '';

  return `${uid}::${profilePart}::${appPart}${extraSuffix}`;
}

export interface GuestMigrationExecutionParams {
  authUser: AuthenticatedUserSummary;
  canonicalIdentity?: CanonicalAppIdentity | null;
  /**
   * Explicit indicator of whether a working durable cloud persistence bridge exists
   * for this authenticated session. Set to `false` for Supabase-only sessions without
   * a server/Firestore persistence bridge so pending guest data is retained honestly.
   */
  syncBridgeAvailable?: boolean;
  guestProfile: StudentProfile;
  guestApps: TrackedApplication[];
  accountProfile: StudentProfile | null;
  accountApps: TrackedApplication[];
  /** Optional server deletion tombstones preventing stale local caches from resurrecting deleted items */
  accountDeletedAppTombstones?: Array<{ opportunityId: string; deletedAtMs: number }>;
  /** Optional timestamps for deterministic newer-cloud-wins conflict resolution */
  guestProfileUpdatedAtMs?: number | null;
  accountProfileUpdatedAtMs?: number | null;
  /** Optional extended migration domains */
  guestCollections?: GuestSavedCollection[];
  accountCollections?: GuestSavedCollection[];
  guestPersonalReminders?: PersonalReminder[];
  accountPersonalReminders?: PersonalReminder[];
  guestScheduledReminders?: ScheduledOpportunityReminder[];
  accountScheduledReminders?: ScheduledOpportunityReminder[];
  guestPreferences?: GuestUserPreferences | null;
  accountPreferences?: GuestUserPreferences | null;
  persistAccountData: (payload: {
    mergedProfile: StudentProfile;
    shouldWriteProfile: boolean;
    appsToUpsert: TrackedApplication[];
    collectionsToUpsert?: GuestSavedCollection[];
    personalRemindersToUpsert?: PersonalReminder[];
    scheduledRemindersToUpsert?: ScheduledOpportunityReminder[];
    mergedPreferences?: GuestUserPreferences | null;
    shouldWritePreferences?: boolean;
  }) => Promise<void | GuestMigrationPersistConfirmation>;
}

export interface GuestMigrationExecutionResult {
  mergedProfile: StudentProfile;
  mergedApps: TrackedApplication[];
  mergedCollections: GuestSavedCollection[];
  mergedPersonalReminders: PersonalReminder[];
  mergedScheduledReminders: ScheduledOpportunityReminder[];
  mergedPreferences: GuestUserPreferences | null;
  report: GuestMigrationReport;
}

function resolveSyncBridgeAvailability(
  params: Pick<
    GuestMigrationExecutionParams,
    'authUser' | 'canonicalIdentity' | 'syncBridgeAvailable'
  >
): boolean {
  if (params.syncBridgeAvailable === false) return false;
  // When an explicit working bridge (such as the verified server API bridge) is confirmed,
  // allow both verified Firebase and verified Supabase sessions to migrate cleanly.
  if (params.syncBridgeAvailable === true) {
    return Boolean(params.authUser?.emailVerified);
  }
  if (params.canonicalIdentity) {
    if (params.canonicalIdentity.bridgeStatus === 'supabase_session_no_firebase_bridge') {
      return false;
    }
    if (
      params.canonicalIdentity.kind === 'supabase' &&
      !params.canonicalIdentity.capabilities.canAccessFirestoreDirectly
    ) {
      return false;
    }
  }
  if (params.authUser.canAccessFirestoreDirectly === false) return false;
  if (
    params.authUser.authProvider === 'supabase' &&
    params.authUser.hasFirebaseAuth === false
  ) {
    return false;
  }
  return true;
}

/**
 * Executes a safe, idempotent, single-flight, checkpointed guest-to-account migration:
 * - Migrates only after verified authentication to the correct canonical user identity.
 * - Distinguishes genuine anonymous guest data from previous authenticated users' cached data
 *   and never imports another user's private records.
 * - Resolves conflicts deterministically and preserves newer cloud records.
 * - Retains pending guest data when cloud sync is unavailable (e.g. Supabase-only without bridge)
 *   or when partial/full persistence failures occur — NEVER deletes guest data before confirmed
 *   durable persistence.
 * - Coalesces concurrent sign-in / duplicate listener executions safely per UID.
 */
export async function executeGuestToAccountMigration(
  params: GuestMigrationExecutionParams
): Promise<GuestMigrationExecutionResult> {
  const targetUid = params.authUser?.uid?.trim() || '';

  // Guard 1: Must have a valid non-guest authenticated identity matching canonicalIdentity (if provided)
  const canonicalMismatch = Boolean(
    params.canonicalIdentity &&
      (!params.canonicalIdentity.authenticated ||
        params.canonicalIdentity.kind === 'guest' ||
        params.canonicalIdentity.canonicalUid !== targetUid)
  );
  if (!targetUid || targetUid === 'guest' || canonicalMismatch) {
    return {
      mergedProfile: params.accountProfile || { ...EMPTY_STUDENT_PROFILE },
      mergedApps: [...(params.accountApps || [])],
      mergedCollections: [...(params.accountCollections || [])],
      mergedPersonalReminders: [...(params.accountPersonalReminders || [])],
      mergedScheduledReminders: [...(params.accountScheduledReminders || [])],
      mergedPreferences: params.accountPreferences ?? null,
      report: {
        migrated: false,
        uid: targetUid && targetUid !== 'guest' ? targetUid : null,
        profileMerged: false,
        applicationsMergedCount: 0,
        collectionsMergedCount: 0,
        remindersMergedCount: 0,
        preferencesMerged: false,
        conflictsResolvedCount: 0,
        syncAvailable: false,
        pendingSync: true,
        syncStatusMessage:
          'Guest migration requires a verified authenticated session. Your guest data remains stored on this device.',
        timestamp: new Date().toISOString(),
        error: 'Unauthenticated or mismatched canonical identity.',
      },
    };
  }

  // Compute early fingerprint for single-flight coalescing
  const preFlightFingerprint = computeGuestMigrationFingerprint(
    targetUid,
    params.guestProfile,
    params.guestApps,
    {
      guestCollections: params.guestCollections,
      guestPersonalReminders: params.guestPersonalReminders,
      guestScheduledReminders: params.guestScheduledReminders,
      guestPreferences: params.guestPreferences,
    }
  );

  const existingInFlight = inFlightMigrationsByUid.get(targetUid);
  if (existingInFlight) {
    if (existingInFlight.fingerprint === preFlightFingerprint) {
      // Exact same concurrent migration for same UID -> coalesce to single flight!
      return existingInFlight.promise;
    }
    // Different payload arrived concurrently for same UID -> serialize cleanly after first finishes
    try {
      await existingInFlight.promise;
    } catch {
      // Proceed to evaluate cleanly after prior run settled
    }
  }

  const runPromise = executeGuestToAccountMigrationInternal(params);
  inFlightMigrationsByUid.set(targetUid, {
    fingerprint: preFlightFingerprint,
    promise: runPromise,
  });

  try {
    return await runPromise;
  } finally {
    const current = inFlightMigrationsByUid.get(targetUid);
    if (current?.promise === runPromise) {
      inFlightMigrationsByUid.delete(targetUid);
    }
  }
}

async function executeGuestToAccountMigrationInternal(
  params: GuestMigrationExecutionParams
): Promise<GuestMigrationExecutionResult> {
  const {
    authUser,
    guestProfile,
    guestApps,
    accountProfile,
    accountApps,
    guestCollections = [],
    accountCollections = [],
    guestPersonalReminders = [],
    accountPersonalReminders = [],
    guestScheduledReminders = [],
    accountScheduledReminders = [],
    guestPreferences = null,
    accountPreferences = null,
    persistAccountData,
  } = params;

  const targetUid = authUser.uid;
  const previousUid = getLastAuthenticatedUid();
  const storageOwnership = getGuestStorageOwnership();

  // Strict cross-user isolation:
  // 1. Account switch from another authenticated UID
  const isAccountSwitch = Boolean(previousUid && previousUid !== targetUid);
  // 2. Local storage envelope explicitly belongs to a different authenticated user's cache
  const isForeignStorageCache = Boolean(
    storageOwnership?.ownerType === 'authenticated_cache' &&
      isForeignOwnerUid(storageOwnership.ownerUid, targetUid)
  );

  let skippedForeignUserData = isAccountSwitch || isForeignStorageCache;

  // 3. Per-record ownership filtering even if global markers were cleared
  const profileOwnedByForeignUser = isForeignOwnerUid(guestProfile?.uid, targetUid);
  if (profileOwnedByForeignUser) {
    skippedForeignUserData = true;
  }

  const vaultedForTarget = getPendingMigrationRecordsForUser(targetUid);

  const effectiveGuestProfile =
    vaultedForTarget?.profile &&
    (isAccountSwitch ||
      isForeignStorageCache ||
      profileOwnedByForeignUser ||
      !isGuestProfileCustomized(guestProfile))
      ? vaultedForTarget.profile
      : isAccountSwitch || isForeignStorageCache || profileOwnedByForeignUser
        ? { ...EMPTY_STUDENT_PROFILE }
        : guestProfile;

  const baseGuestApps =
    isAccountSwitch || isForeignStorageCache
      ? []
      : (guestApps || []).filter((app) => {
          if (isForeignOwnerUid(app?.userId, targetUid)) {
            skippedForeignUserData = true;
            return false;
          }
          return true;
        });
  const effectiveGuestApps = [
    ...baseGuestApps,
    ...(vaultedForTarget?.apps || []),
  ];

  const baseGuestCollections =
    isAccountSwitch || isForeignStorageCache
      ? []
      : guestCollections.filter((col) => {
          if (isForeignOwnerUid(col?.ownerUid, targetUid)) {
            skippedForeignUserData = true;
            return false;
          }
          return true;
        });
  const effectiveGuestCollections = [
    ...baseGuestCollections,
    ...(vaultedForTarget?.collections || []),
  ];

  const baseGuestPersonalReminders =
    isAccountSwitch || isForeignStorageCache
      ? []
      : guestPersonalReminders.filter((rem) => {
          if (isForeignOwnerUid(rem?.userId, targetUid)) {
            skippedForeignUserData = true;
            return false;
          }
          return true;
        });
  const effectiveGuestPersonalReminders = [
    ...baseGuestPersonalReminders,
    ...(vaultedForTarget?.personalReminders || []),
  ];

  const baseGuestScheduledReminders =
    isAccountSwitch || isForeignStorageCache
      ? []
      : guestScheduledReminders.filter((rem) => {
          if (isForeignOwnerUid(rem?.studentUid, targetUid)) {
            skippedForeignUserData = true;
            return false;
          }
          return true;
        });
  const effectiveGuestScheduledReminders = [
    ...baseGuestScheduledReminders,
    ...(vaultedForTarget?.scheduledReminders || []),
  ];

  const prefsOwnedByForeignUser = isForeignOwnerUid(
    guestPreferences?.ownerUid,
    targetUid
  );
  if (prefsOwnedByForeignUser) {
    skippedForeignUserData = true;
  }
  const effectiveGuestPreferences =
    isAccountSwitch || isForeignStorageCache || prefsOwnedByForeignUser
      ? vaultedForTarget?.preferences ?? null
      : guestPreferences ?? vaultedForTarget?.preferences ?? null;

  const fingerprint = computeGuestMigrationFingerprint(
    targetUid,
    effectiveGuestProfile,
    effectiveGuestApps,
    {
      guestCollections: effectiveGuestCollections,
      guestPersonalReminders: effectiveGuestPersonalReminders,
      guestScheduledReminders: effectiveGuestScheduledReminders,
      guestPreferences: effectiveGuestPreferences,
    }
  );

  const profileMerge = mergeGuestAndAccountProfile(
    withoutDemoPassport(effectiveGuestProfile),
    accountProfile ? withoutDemoPassport(accountProfile) : null,
    authUser,
    EMPTY_STUDENT_PROFILE,
    {
      guestUpdatedAtMs:
        params.guestProfileUpdatedAtMs ?? storageOwnership?.updatedAtMs ?? null,
      accountUpdatedAtMs: params.accountProfileUpdatedAtMs ?? null,
    }
  );
  const appsMerge = mergeGuestAndAccountApplications(
    effectiveGuestApps,
    accountApps,
    targetUid,
    params.accountDeletedAppTombstones
  );
  const collectionsMerge = mergeGuestAndAccountCollections(
    effectiveGuestCollections,
    accountCollections,
    targetUid
  );
  const personalRemMerge = mergeGuestAndAccountPersonalReminders(
    effectiveGuestPersonalReminders,
    accountPersonalReminders,
    targetUid
  );
  const scheduledRemMerge = mergeGuestAndAccountScheduledReminders(
    effectiveGuestScheduledReminders,
    accountScheduledReminders,
    targetUid
  );
  const prefsMerge = mergeGuestAndAccountPreferences(
    effectiveGuestPreferences,
    accountPreferences,
    targetUid
  );

  const totalConflicts =
    profileMerge.conflictsResolved +
    appsMerge.conflictsResolved +
    collectionsMerge.conflictsResolved +
    personalRemMerge.conflictsResolved +
    scheduledRemMerge.conflictsResolved +
    prefsMerge.conflictsResolved;

  const baseShouldWriteProfile =
    accountProfile === null || profileMerge.hadGuestChanges;
  const totalPendingWorkCount =
    (baseShouldWriteProfile ? 1 : 0) +
    appsMerge.toUpsert.length +
    collectionsMerge.toUpsert.length +
    personalRemMerge.toUpsert.length +
    scheduledRemMerge.toUpsert.length +
    (prefsMerge.hadGuestChanges ? 1 : 0);

  // Gate 2: Require verified email before any durable cloud persistence
  if (!authUser.emailVerified) {
    return {
      mergedProfile: profileMerge.mergedProfile,
      mergedApps: appsMerge.mergedApps,
      mergedCollections: collectionsMerge.mergedCollections,
      mergedPersonalReminders: personalRemMerge.mergedReminders,
      mergedScheduledReminders: scheduledRemMerge.mergedReminders,
      mergedPreferences: prefsMerge.mergedPreferences,
      report: {
        migrated: false,
        uid: targetUid,
        profileMerged: false,
        applicationsMergedCount: 0,
        collectionsMergedCount: 0,
        remindersMergedCount: 0,
        preferencesMerged: false,
        conflictsResolvedCount: totalConflicts,
        syncAvailable: false,
        pendingSync: true,
        skippedForeignUserData,
        remainingPendingCount: totalPendingWorkCount,
        syncStatusMessage:
          'Signed in. Cloud sync requires a verified email address; your data remains safely stored in this browser session.',
        timestamp: new Date().toISOString(),
      },
    };
  }

  // Gate 3: For Supabase-only sessions without a working persistence bridge, retain ALL pending guest data
  // and honestly report synchronization as unavailable. NEVER simulate successful cloud migration.
  const hasWorkingSyncBridge = resolveSyncBridgeAvailability(params);
  if (!hasWorkingSyncBridge) {
    return {
      mergedProfile: profileMerge.mergedProfile,
      mergedApps: appsMerge.mergedApps,
      mergedCollections: collectionsMerge.mergedCollections,
      mergedPersonalReminders: personalRemMerge.mergedReminders,
      mergedScheduledReminders: scheduledRemMerge.mergedReminders,
      mergedPreferences: prefsMerge.mergedPreferences,
      report: {
        migrated: false,
        uid: targetUid,
        profileMerged: false,
        applicationsMergedCount: 0,
        collectionsMergedCount: 0,
        remindersMergedCount: 0,
        preferencesMerged: false,
        conflictsResolvedCount: totalConflicts,
        syncAvailable: false,
        pendingSync: true,
        skippedForeignUserData,
        remainingPendingCount: totalPendingWorkCount,
        syncStatusMessage:
          'Signed in, but cloud synchronization is unavailable for this session without an active persistence bridge. Your pending guest data is safely retained on this device.',
        timestamp: new Date().toISOString(),
      },
    };
  }

  const ledger = getMigrationLedger();
  const existingCheckpoint = normalizeLedgerEntry(ledger[targetUid]);

  // Idempotency check: if this exact guest fingerprint was already durably completed for this UID, skip duplicate writes
  if (
    existingCheckpoint &&
    existingCheckpoint.status === 'completed' &&
    existingCheckpoint.fingerprint === fingerprint &&
    accountProfile !== null
  ) {
    setLastAuthenticatedUid(targetUid);
    return {
      mergedProfile: profileMerge.mergedProfile,
      mergedApps: appsMerge.mergedApps,
      mergedCollections: collectionsMerge.mergedCollections,
      mergedPersonalReminders: personalRemMerge.mergedReminders,
      mergedScheduledReminders: scheduledRemMerge.mergedReminders,
      mergedPreferences: prefsMerge.mergedPreferences,
      report: {
        migrated: true,
        uid: targetUid,
        profileMerged: false,
        applicationsMergedCount: 0,
        collectionsMergedCount: 0,
        remindersMergedCount: 0,
        preferencesMerged: false,
        conflictsResolvedCount: 0,
        syncAvailable: true,
        pendingSync: false,
        skippedForeignUserData,
        remainingPendingCount: 0,
        syncStatusMessage: 'Account synchronized across devices.',
        timestamp: new Date().toISOString(),
      },
    };
  }

  // Resume cleanly from a partial checkpoint for the same (uid, fingerprint) without duplicating already-persisted records
  const priorPartial =
    existingCheckpoint &&
    existingCheckpoint.fingerprint === fingerprint &&
    existingCheckpoint.status === 'partial'
      ? existingCheckpoint
      : null;

  const confirmedProfileSoFar = Boolean(priorPartial?.confirmedProfile);
  const confirmedAppIdsSet = new Set(priorPartial?.confirmedAppIds || []);
  const confirmedCollectionIdsSet = new Set(
    priorPartial?.confirmedCollectionIds || []
  );
  const confirmedPersonalRemIdsSet = new Set(
    priorPartial?.confirmedPersonalReminderIds || []
  );
  const confirmedScheduledRemKeysSet = new Set(
    priorPartial?.confirmedScheduledReminderKeys || []
  );
  const confirmedPreferencesSoFar = Boolean(priorPartial?.confirmedPreferences);

  const shouldWriteProfile = baseShouldWriteProfile && !confirmedProfileSoFar;
  const remainingAppsToUpsert = appsMerge.toUpsert.filter(
    (a) =>
      !confirmedAppIdsSet.has(a.opportunityId) && !confirmedAppIdsSet.has(a.id)
  );
  const remainingCollectionsToUpsert = collectionsMerge.toUpsert.filter(
    (c) => !confirmedCollectionIdsSet.has(c.id)
  );
  const remainingPersonalRemToUpsert = personalRemMerge.toUpsert.filter(
    (r) => !confirmedPersonalRemIdsSet.has(r.id)
  );
  const remainingScheduledRemToUpsert = scheduledRemMerge.toUpsert.filter(
    (r) => !confirmedScheduledRemKeysSet.has(r.idempotencyKey)
  );
  const shouldWritePreferences =
    prefsMerge.hadGuestChanges && !confirmedPreferencesSoFar;

  const hasRemainingWrites =
    shouldWriteProfile ||
    remainingAppsToUpsert.length > 0 ||
    remainingCollectionsToUpsert.length > 0 ||
    remainingPersonalRemToUpsert.length > 0 ||
    remainingScheduledRemToUpsert.length > 0 ||
    shouldWritePreferences;

  // Record in_progress checkpoint before invoking persistence
  if (hasRemainingWrites) {
    saveMigrationLedger({
      ...ledger,
      [targetUid]: {
        status: priorPartial ? 'partial' : 'in_progress',
        fingerprint,
        updatedAtMs: Date.now(),
        confirmedProfile: confirmedProfileSoFar,
        confirmedAppIds: Array.from(confirmedAppIdsSet),
        confirmedCollectionIds: Array.from(confirmedCollectionIdsSet),
        confirmedPersonalReminderIds: Array.from(confirmedPersonalRemIdsSet),
        confirmedScheduledReminderKeys: Array.from(confirmedScheduledRemKeysSet),
        confirmedPreferences: confirmedPreferencesSoFar,
      },
    });
  }

  const applyConfirmation = (
    confirmation: GuestMigrationPersistConfirmation | void
  ) => {
    let profileConfirmed = confirmedProfileSoFar || !shouldWriteProfile;
    let prefsConfirmed = confirmedPreferencesSoFar || !shouldWritePreferences;

    if (!confirmation) {
      // Void return = all requested items in this call succeeded durably
      profileConfirmed = true;
      prefsConfirmed = true;
      for (const a of remainingAppsToUpsert) {
        confirmedAppIdsSet.add(a.opportunityId);
      }
      for (const c of remainingCollectionsToUpsert) {
        confirmedCollectionIdsSet.add(c.id);
      }
      for (const r of remainingPersonalRemToUpsert) {
        confirmedPersonalRemIdsSet.add(r.id);
      }
      for (const r of remainingScheduledRemToUpsert) {
        confirmedScheduledRemKeysSet.add(r.idempotencyKey);
      }
      return {
        profileConfirmed,
        prefsConfirmed,
        partialErrors: [] as string[],
      };
    }

    if (confirmation.profilePersisted) {
      profileConfirmed = true;
    }
    if (confirmation.preferencesPersisted) {
      prefsConfirmed = true;
    }
    for (const appId of confirmation.persistedApplicationIds || []) {
      confirmedAppIdsSet.add(appId);
    }
    for (const colId of confirmation.persistedCollectionIds || []) {
      confirmedCollectionIdsSet.add(colId);
    }
    for (const remId of confirmation.persistedPersonalReminderIds || []) {
      confirmedPersonalRemIdsSet.add(remId);
    }
    for (const schedKey of confirmation.persistedScheduledReminderKeys || []) {
      confirmedScheduledRemKeysSet.add(schedKey);
    }

    return {
      profileConfirmed,
      prefsConfirmed,
      partialErrors: confirmation.partialErrors || [],
    };
  };

  try {
    let confirmation: GuestMigrationPersistConfirmation | void = undefined;
    if (hasRemainingWrites) {
      confirmation = await persistAccountData({
        mergedProfile: profileMerge.mergedProfile,
        shouldWriteProfile,
        appsToUpsert: remainingAppsToUpsert,
        collectionsToUpsert: remainingCollectionsToUpsert,
        personalRemindersToUpsert: remainingPersonalRemToUpsert,
        scheduledRemindersToUpsert: remainingScheduledRemToUpsert,
        mergedPreferences: prefsMerge.mergedPreferences,
        shouldWritePreferences,
      });
    }

    const { profileConfirmed, prefsConfirmed, partialErrors } =
      applyConfirmation(confirmation);

    // Verify 100% of requested writes are durably confirmed BEFORE clearing guest storage!
    const unconfirmedApps = appsMerge.toUpsert.filter(
      (a) =>
        !confirmedAppIdsSet.has(a.opportunityId) && !confirmedAppIdsSet.has(a.id)
    );
    const unconfirmedCols = collectionsMerge.toUpsert.filter(
      (c) => !confirmedCollectionIdsSet.has(c.id)
    );
    const unconfirmedPersonalRems = personalRemMerge.toUpsert.filter(
      (r) => !confirmedPersonalRemIdsSet.has(r.id)
    );
    const unconfirmedScheduledRems = scheduledRemMerge.toUpsert.filter(
      (r) => !confirmedScheduledRemKeysSet.has(r.idempotencyKey)
    );

    const remainingUnconfirmedCount =
      (baseShouldWriteProfile && !profileConfirmed ? 1 : 0) +
      unconfirmedApps.length +
      unconfirmedCols.length +
      unconfirmedPersonalRems.length +
      unconfirmedScheduledRems.length +
      (prefsMerge.hadGuestChanges && !prefsConfirmed ? 1 : 0);

    if (remainingUnconfirmedCount > 0 || partialErrors.length > 0) {
      // Partial failure: checkpoint confirmed items and RETAIN guest storage untouched until 100% confirmed!
      saveMigrationLedger({
        ...getMigrationLedger(),
        [targetUid]: {
          status: 'partial',
          fingerprint,
          updatedAtMs: Date.now(),
          confirmedProfile: profileConfirmed,
          confirmedAppIds: Array.from(confirmedAppIdsSet),
          confirmedCollectionIds: Array.from(confirmedCollectionIdsSet),
          confirmedPersonalReminderIds: Array.from(confirmedPersonalRemIdsSet),
          confirmedScheduledReminderKeys: Array.from(confirmedScheduledRemKeysSet),
          confirmedPreferences: prefsConfirmed,
        },
      });

      const confirmedRemindersCount =
        confirmedPersonalRemIdsSet.size + confirmedScheduledRemKeysSet.size;
      const errDetail =
        partialErrors.length > 0
          ? partialErrors.join('; ')
          : `${remainingUnconfirmedCount} item(s) not yet confirmed in cloud storage.`;

      return {
        mergedProfile: profileMerge.mergedProfile,
        mergedApps: appsMerge.mergedApps,
        mergedCollections: collectionsMerge.mergedCollections,
        mergedPersonalReminders: personalRemMerge.mergedReminders,
        mergedScheduledReminders: scheduledRemMerge.mergedReminders,
        mergedPreferences: prefsMerge.mergedPreferences,
        report: {
          migrated: false,
          uid: targetUid,
          profileMerged: profileMerge.hadGuestChanges && profileConfirmed,
          applicationsMergedCount: appsMerge.toUpsert.length - unconfirmedApps.length,
          collectionsMergedCount:
            collectionsMerge.toUpsert.length - unconfirmedCols.length,
          remindersMergedCount: confirmedRemindersCount,
          preferencesMerged: prefsMerge.hadGuestChanges && prefsConfirmed,
          conflictsResolvedCount: totalConflicts,
          syncAvailable: false,
          pendingSync: true,
          partialFailure: true,
          skippedForeignUserData,
          remainingPendingCount: remainingUnconfirmedCount,
          syncStatusMessage:
            'Some guest items could not be confirmed in cloud storage yet. Remaining guest data has been preserved on this device for safe retry.',
          timestamp: new Date().toISOString(),
          error: errDetail,
        },
      };
    }

    // All writes durably confirmed -> mark ledger completed, THEN clear anonymous guest storage
    saveMigrationLedger({
      ...getMigrationLedger(),
      [targetUid]: {
        status: 'completed',
        fingerprint,
        updatedAtMs: Date.now(),
        confirmedProfile: true,
        confirmedAppIds: appsMerge.toUpsert.map((a) => a.opportunityId),
        confirmedCollectionIds: collectionsMerge.toUpsert.map((c) => c.id),
        confirmedPersonalReminderIds: personalRemMerge.toUpsert.map((r) => r.id),
        confirmedScheduledReminderKeys: scheduledRemMerge.toUpsert.map(
          (r) => r.idempotencyKey
        ),
        confirmedPreferences: true,
      },
    });
    const confirmedDomainsToClear: GuestStorageDomain[] = [
      'profile',
      'applications',
    ];
    if (params.guestCollections !== undefined) {
      confirmedDomainsToClear.push('collections');
    }
    if (params.guestPersonalReminders !== undefined) {
      confirmedDomainsToClear.push('personalReminders');
    }
    if (params.guestScheduledReminders !== undefined) {
      confirmedDomainsToClear.push('scheduledReminders');
    }
    if (params.guestPreferences !== undefined) {
      confirmedDomainsToClear.push('preferences');
    }

    clearGuestDataFromStorage({
      includeAllDomains: false,
      domains: confirmedDomainsToClear,
    });
    clearPendingMigrationRecordsForUser(targetUid);
    setLastAuthenticatedUid(targetUid);

    const totalRemindersMerged =
      personalRemMerge.toUpsert.length + scheduledRemMerge.toUpsert.length;

    return {
      mergedProfile: profileMerge.mergedProfile,
      mergedApps: appsMerge.mergedApps,
      mergedCollections: collectionsMerge.mergedCollections,
      mergedPersonalReminders: personalRemMerge.mergedReminders,
      mergedScheduledReminders: scheduledRemMerge.mergedReminders,
      mergedPreferences: prefsMerge.mergedPreferences,
      report: {
        migrated: true,
        uid: targetUid,
        profileMerged: profileMerge.hadGuestChanges,
        applicationsMergedCount: appsMerge.toUpsert.length,
        collectionsMergedCount: collectionsMerge.toUpsert.length,
        remindersMergedCount: totalRemindersMerged,
        preferencesMerged: prefsMerge.hadGuestChanges,
        conflictsResolvedCount: totalConflicts,
        syncAvailable: true,
        pendingSync: false,
        partialFailure: false,
        skippedForeignUserData,
        remainingPendingCount: 0,
        syncStatusMessage:
          appsMerge.toUpsert.length > 0 ||
          profileMerge.hadGuestChanges ||
          collectionsMerge.toUpsert.length > 0 ||
          totalRemindersMerged > 0 ||
          prefsMerge.hadGuestChanges
            ? `Synced your guest Passport and ${appsMerge.toUpsert.length} tracked application${
                appsMerge.toUpsert.length === 1 ? '' : 's'
              } to your account.`
            : 'Account synchronized across devices.',
        timestamp: new Date().toISOString(),
      },
    };
  } catch (err) {
    // Preserve existing guest data in localStorage when offline or when partial sync fails
    const errMsg =
      err instanceof Error ? err.message : 'Cloud synchronization failed.';

    let isPartial = Boolean(priorPartial);
    if (err instanceof MigrationPartialFailureError) {
      const { profileConfirmed, prefsConfirmed } = applyConfirmation(
        err.partialConfirmation
      );
      isPartial = true;
      saveMigrationLedger({
        ...getMigrationLedger(),
        [targetUid]: {
          status: 'partial',
          fingerprint,
          updatedAtMs: Date.now(),
          confirmedProfile: profileConfirmed,
          confirmedAppIds: Array.from(confirmedAppIdsSet),
          confirmedCollectionIds: Array.from(confirmedCollectionIdsSet),
          confirmedPersonalReminderIds: Array.from(confirmedPersonalRemIdsSet),
          confirmedScheduledReminderKeys: Array.from(confirmedScheduledRemKeysSet),
          confirmedPreferences: prefsConfirmed,
        },
      });
    }

    const unconfirmedAppsCount = appsMerge.toUpsert.filter(
      (a) =>
        !confirmedAppIdsSet.has(a.opportunityId) && !confirmedAppIdsSet.has(a.id)
    ).length;

    return {
      mergedProfile: profileMerge.mergedProfile,
      mergedApps: appsMerge.mergedApps,
      mergedCollections: collectionsMerge.mergedCollections,
      mergedPersonalReminders: personalRemMerge.mergedReminders,
      mergedScheduledReminders: scheduledRemMerge.mergedReminders,
      mergedPreferences: prefsMerge.mergedPreferences,
      report: {
        migrated: false,
        uid: targetUid,
        profileMerged: false,
        applicationsMergedCount: appsMerge.toUpsert.length - unconfirmedAppsCount,
        collectionsMergedCount: confirmedCollectionIdsSet.size,
        remindersMergedCount:
          confirmedPersonalRemIdsSet.size + confirmedScheduledRemKeysSet.size,
        preferencesMerged: false,
        conflictsResolvedCount: totalConflicts,
        syncAvailable: false,
        pendingSync: true,
        partialFailure: isPartial,
        skippedForeignUserData,
        remainingPendingCount: Math.max(1, unconfirmedAppsCount),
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
