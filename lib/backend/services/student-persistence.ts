import {feedCachePath,listingForSave} from '@/lib/ingestion/employer-cache';
import {ageAt} from '@/lib/passport/profile-preferences';
import { FieldValue } from 'firebase-admin/firestore';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { isTenantId } from '@/lib/backend/auth/organization-access';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import type { ApiErrorCode } from '@/lib/backend/core/api-utils';
import {
  ACADEMIC_STAGES,
  APPLICATION_STAGES,
  OPPORTUNITY_CATEGORIES,
  type StudentProfile,
  type TrackedApplication,
} from '@/lib/opportunities-data';
import { isLivePublicRecord, readCatalogueRecord } from '@/lib/catalogue/records';
import { isNotAppliedReason, normalizeNotAppliedReason, canRecordNotApplied } from '@/lib/tracker/application-feedback';
import type { PersonalReminder } from '@/lib/tracker/tracker-calendar-engine';
import type { ScheduledOpportunityReminder } from '@/lib/tracker/deadline-notification-engine';
import type {
  GuestSavedCollection,
  NotificationReadStateEntry,
} from '@/lib/auth/guest-migration';
import {
  parseStrictExamQualifications,
  sanitizeExamQualifications,
} from '@/lib/passport/exam-passport';

export class StudentPersistenceError extends Error {
  constructor(public readonly code: ApiErrorCode, message: string) {
    super(message);
  }
}

export interface DeletedApplicationTombstone {
  opportunityId: string;
  deletedAtMs: number;
}

export interface StudentWorkspaceState {
  personalReminders: PersonalReminder[];
  scheduledReminders: ScheduledOpportunityReminder[];
  savedCollections: GuestSavedCollection[];
  notificationReadState: Record<string, NotificationReadStateEntry>;
  updatedAt?: string;
}

const reject = (message: string): never => {
  throw new StudentPersistenceError('VALIDATION_ERROR', message);
};

function checkedDb(user: VerifiedServerIdentity) {
  if (!user.emailVerified || !user.email || !isTenantId(user.uid)) {
    throw new StudentPersistenceError('FORBIDDEN', 'Verified account required.');
  }
  const db = getFirebaseAdminFirestore();
  if (!db) {
    throw new StudentPersistenceError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      'Student data storage unavailable.'
    );
  }
  return db;
}

const coreStrings: Record<string, number> = {
  displayName: 100,
  academicStage: 40,
  degree: 60,
  branch: 80,
  institution: 140,
  digestFrequency: 30,
  quietHours: 40,
};

const coreArrays: Record<string, [number, number]> = {
  skills: [100, 50],
  interests: [15, 50],
  preferredLocations: [10, 50],
  preferredWorkModes: [5, 20],
  qualifiedExams: [10, 40],
  followedPrograms: [20, 80],
  hiddenOpportunityIds: [50, 128],
};

const extendedStrings = [
  'educationStatus',
  'highestQualification',
  'courseName',
  'currentSemester',
  'academicScore',
  'academicScoreType',
  'academicAchievements',
  'portfolioUrl',
  'githubUrl',
  'linkedInUrl',
  'experienceSummary',
  'careerGoals',
  'willingToRelocate',
  'graduationTimeline',
  'experienceLevel',
  'nationalityEligibility',
  'dateOfBirth',
  'ageRangeEligibility',
  'genderEligibility',
  'incomeBracketEligibility',
  'headline',
  'homeState',
  'country',
  'timezone',
  'dateFormat',
  'timeFormat',
  'quietHoursStart',
  'quietHoursEnd',
  'browserAlertsState',
  'profileVisibility',
  'onboardingDismissedAt',
  'lastUpdatedAt',
] as const;

const extendedArrays = [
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

const categoryFlags = [
  'applicationDeadlines',
  'applicationFollowUps',
  'assessmentPrep',
  'interviewPrep',
  'personalReminders',
  'opportunityUpdates',
];

const visibilityFlags = [
  'showAvatar',
  'showDisplayName',
  'showHeadline',
  'showEducation',
  'showSkills',
  'showProjectsAndExperience',
  'showCertifications',
  'showAchievements',
  'showProfessionalLinks',
  'showCareerGoals',
];

function boundedString(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string' || value.length > max) {
    reject('Invalid ' + field);
  }
  return (value as string).trim();
}

function optionalBoundedString(
  value: unknown,
  field: string,
  max: number
): string | undefined {
  if (value === undefined || value === null) return undefined;
  return boundedString(value, field, max);
}

function boundedArray(
  value: unknown,
  field: string,
  max: number,
  length: number
): string[] {
  if (
    !Array.isArray(value) ||
    value.length > max ||
    value.some((x) => typeof x !== 'string' || x.length > length)
  ) {
    reject('Invalid ' + field);
  }
  return [...new Set((value as string[]).map((x) => x.trim()).filter(Boolean))];
}

function boundedInt(
  value: unknown,
  field: string,
  min: number,
  max: number
): number {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  ) {
    reject('Invalid ' + field);
  }
  return value as number;
}

function booleanMap(value: unknown, keys: string[], field: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    reject('Invalid ' + field);
  }
  const obj = value as Record<string, unknown>;
  const result: Record<string, boolean> = {};
  for (const key of keys) {
    if (obj[key] !== undefined) {
      if (typeof obj[key] !== 'boolean') reject('Invalid ' + field);
      result[key] = obj[key] as boolean;
    }
  }
  return result;
}

function parseTimestampMs(...candidates: unknown[]): number {
  for (const candidate of candidates) {
    if (
      typeof candidate === 'number' &&
      Number.isFinite(candidate) &&
      candidate > 0
    ) {
      return candidate;
    }
    if (typeof candidate === 'string' && candidate.trim()) {
      const parsed = Date.parse(candidate.trim());
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    if (candidate && typeof candidate === 'object') {
      if (
        'toMillis' in candidate &&
        typeof (candidate as { toMillis?: unknown }).toMillis === 'function'
      ) {
        try {
          const ms = (candidate as { toMillis: () => number }).toMillis();
          if (Number.isFinite(ms) && ms > 0) return ms;
        } catch {
          // Ignore invalid timestamp
        }
      } else if (
        'toDate' in candidate &&
        typeof (candidate as { toDate?: unknown }).toDate === 'function'
      ) {
        try {
          const ms = (candidate as { toDate: () => Date }).toDate().getTime();
          if (Number.isFinite(ms) && ms > 0) return ms;
        } catch {
          // Ignore invalid timestamp
        }
      }
    }
  }
  return 0;
}

const VALID_SCHEDULED_OFFSETS = new Set(['7d', '3d', '24h', 'custom']);
const VALID_SCHEDULED_STATUSES = new Set([
  'scheduled',
  'snoozed',
  'dismissed',
  'superseded_by_deadline_change',
  'cancelled_stage_terminal',
]);

function sanitizePersonalReminders(
  value: unknown,
  ownerUid?: string
): PersonalReminder[] {
  if (!Array.isArray(value) || value.length > 100) {
    reject('Invalid personalReminders');
  }
  const items = value as unknown[];
  const byId = new Map<string, PersonalReminder>();
  for (const raw of items) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      reject('Invalid personalReminders entry');
    }
    const r = raw as Record<string, unknown>;
    const id = boundedString(r.id, 'personalReminder.id', 128);
    if (!isTenantId(id)) reject('Invalid personalReminder.id');
    const title = boundedString(r.title, 'personalReminder.title', 160);
    if (!title) reject('Invalid personalReminder.title');
    const reminderDate = boundedString(
      r.reminderDate ?? '',
      'personalReminder.reminderDate',
      40
    );
    const reminderType = boundedString(
      r.reminderType ?? 'Personal reminder',
      'personalReminder.reminderType',
      60
    ) as PersonalReminder['reminderType'];
    const opportunityId =
      r.opportunityId !== undefined && r.opportunityId !== null
        ? boundedString(r.opportunityId, 'personalReminder.opportunityId', 128)
        : undefined;
    if (opportunityId && !isTenantId(opportunityId)) {
      reject('Invalid personalReminder.opportunityId');
    }
    const description =
      typeof r.description === 'string'
        ? boundedString(r.description, 'personalReminder.description', 500)
        : '';

    const normalized: PersonalReminder = {
      id,
      userId: ownerUid ?? (typeof r.userId === 'string' ? r.userId.slice(0, 128) : 'guest'),
      ...(opportunityId ? { opportunityId } : {}),
      ...(optionalBoundedString(r.opportunityTitle, 'personalReminder.opportunityTitle', 160)
        ? { opportunityTitle: optionalBoundedString(r.opportunityTitle, 'personalReminder.opportunityTitle', 160) }
        : {}),
      ...(optionalBoundedString(r.organization, 'personalReminder.organization', 120)
        ? { organization: optionalBoundedString(r.organization, 'personalReminder.organization', 120) }
        : {}),
      title,
      description,
      reminderDate,
      ...(optionalBoundedString(r.reminderTime, 'personalReminder.reminderTime', 20)
        ? { reminderTime: optionalBoundedString(r.reminderTime, 'personalReminder.reminderTime', 20) }
        : {}),
      reminderType,
      completed: Boolean(r.completed),
      ...(optionalBoundedString(r.completedAt, 'personalReminder.completedAt', 64)
        ? { completedAt: optionalBoundedString(r.completedAt, 'personalReminder.completedAt', 64) }
        : {}),
      createdAt:
        optionalBoundedString(r.createdAt, 'personalReminder.createdAt', 64) ||
        new Date().toISOString(),
      updatedAt:
        optionalBoundedString(r.updatedAt, 'personalReminder.updatedAt', 64) ||
        new Date().toISOString(),
    };
    byId.set(id, normalized);
  }
  return Array.from(byId.values());
}

function sanitizeScheduledReminders(
  value: unknown,
  ownerUid?: string
): ScheduledOpportunityReminder[] {
  if (!Array.isArray(value) || value.length > 200) {
    reject('Invalid scheduledReminders');
  }
  const byKey = new Map<string, ScheduledOpportunityReminder>();
  for (const raw of value as unknown[]) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      reject('Invalid scheduledReminders entry');
    }
    const r = raw as Record<string, unknown>;
    const rawKey = boundedString(
      r.idempotencyKey,
      'scheduledReminder.idempotencyKey',
      240
    );
    const opportunityId = boundedString(
      r.opportunityId,
      'scheduledReminder.opportunityId',
      128
    );
    if (!isTenantId(opportunityId)) reject('Invalid scheduledReminder.opportunityId');
    const offsetKey = boundedString(
      r.offsetKey,
      'scheduledReminder.offsetKey',
      20
    );
    if (!VALID_SCHEDULED_OFFSETS.has(offsetKey)) {
      reject('Invalid scheduledReminder.offsetKey');
    }
    const status = boundedString(
      r.status ?? 'scheduled',
      'scheduledReminder.status',
      40
    );
    if (!VALID_SCHEDULED_STATUSES.has(status)) {
      reject('Invalid scheduledReminder.status');
    }
    const effectiveUid =
      ownerUid ?? (typeof r.studentUid === 'string' ? r.studentUid.slice(0, 128) : 'guest');
    const canonicalKey = ownerUid
      ? rawKey
          .replace(/^guest::/, `${ownerUid}::`)
          .replace(/::guest::/, `::${ownerUid}::`)
      : rawKey;
    // Block attempts to store keys pointing at another owner UID
    if (ownerUid) {
      const prefix = canonicalKey.split('::')[0];
      if (prefix && prefix !== ownerUid && prefix !== 'guest') {
        continue;
      }
    }

    const normalized: ScheduledOpportunityReminder = {
      id:
        optionalBoundedString(r.id, 'scheduledReminder.id', 160) ||
        canonicalKey.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128),
      idempotencyKey: canonicalKey,
      studentUid: effectiveUid,
      opportunityId,
      opportunityTitle: boundedString(
        r.opportunityTitle ?? 'Opportunity',
        'scheduledReminder.opportunityTitle',
        160
      ),
      organization: boundedString(
        r.organization ?? 'Organization',
        'scheduledReminder.organization',
        120
      ),
      cycleYear:
        typeof r.cycleYear === 'number' && Number.isInteger(r.cycleYear)
          ? Math.max(2020, Math.min(2040, r.cycleYear))
          : 2026,
      deadlineVersion: boundedString(
        r.deadlineVersion ?? 'v1',
        'scheduledReminder.deadlineVersion',
        64
      ),
      targetDeadlineDateKey: boundedString(
        r.targetDeadlineDateKey ?? '',
        'scheduledReminder.targetDeadlineDateKey',
        40
      ),
      offsetKey: offsetKey as ScheduledOpportunityReminder['offsetKey'],
      scheduledDateKey: boundedString(
        r.scheduledDateKey ?? '',
        'scheduledReminder.scheduledDateKey',
        40
      ),
      scheduledTimeHhMm: boundedString(
        r.scheduledTimeHhMm ?? '09:00',
        'scheduledReminder.scheduledTimeHhMm',
        16
      ),
      status: status as ScheduledOpportunityReminder['status'],
      enabled: Boolean(r.enabled),
      title: boundedString(r.title ?? 'Deadline reminder', 'scheduledReminder.title', 160),
      reason: boundedString(r.reason ?? '', 'scheduledReminder.reason', 300),
      ...(optionalBoundedString(r.snoozedUntilDateKey, 'scheduledReminder.snoozedUntilDateKey', 40)
        ? { snoozedUntilDateKey: optionalBoundedString(r.snoozedUntilDateKey, 'scheduledReminder.snoozedUntilDateKey', 40) }
        : {}),
      ...(optionalBoundedString(r.dismissedAtIso, 'scheduledReminder.dismissedAtIso', 64)
        ? { dismissedAtIso: optionalBoundedString(r.dismissedAtIso, 'scheduledReminder.dismissedAtIso', 64) }
        : {}),
      ...(optionalBoundedString(r.supersededReason, 'scheduledReminder.supersededReason', 200)
        ? { supersededReason: optionalBoundedString(r.supersededReason, 'scheduledReminder.supersededReason', 200) }
        : {}),
      createdAtIso:
        optionalBoundedString(r.createdAtIso, 'scheduledReminder.createdAtIso', 64) ||
        new Date().toISOString(),
      updatedAtIso:
        optionalBoundedString(r.updatedAtIso, 'scheduledReminder.updatedAtIso', 64) ||
        new Date().toISOString(),
    };
    byKey.set(canonicalKey, normalized);
  }
  return Array.from(byKey.values());
}

function sanitizeSavedCollections(
  value: unknown,
  ownerUid?: string
): GuestSavedCollection[] {
  if (!Array.isArray(value) || value.length > 50) {
    reject('Invalid savedCollections');
  }
  const byId = new Map<string, GuestSavedCollection>();
  for (const raw of value as unknown[]) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      reject('Invalid savedCollections entry');
    }
    const c = raw as Record<string, unknown>;
    const id = boundedString(c.id, 'savedCollection.id', 128);
    if (!isTenantId(id)) reject('Invalid savedCollection.id');
    const name = boundedString(c.name, 'savedCollection.name', 80);
    if (!name) reject('Invalid savedCollection.name');
    const opportunityIds = boundedArray(
      c.opportunityIds ?? [],
      'savedCollection.opportunityIds',
      100,
      128
    ).filter(isTenantId);
    const desc = optionalBoundedString(
      c.description,
      'savedCollection.description',
      240
    );

    byId.set(id, {
      id,
      name,
      ...(desc ? { description: desc } : {}),
      opportunityIds,
      ownerUid: ownerUid ?? (typeof c.ownerUid === 'string' ? c.ownerUid.slice(0, 128) : 'guest'),
      createdAt:
        optionalBoundedString(c.createdAt, 'savedCollection.createdAt', 64) ||
        new Date().toISOString(),
      updatedAt:
        optionalBoundedString(c.updatedAt, 'savedCollection.updatedAt', 64) ||
        new Date().toISOString(),
    });
  }
  return Array.from(byId.values());
}

function sanitizeNotificationReadState(
  value: unknown,
  ownerUid?: string
): Record<string, NotificationReadStateEntry> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    reject('Invalid notificationReadState');
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > 300) {
    reject('Too many notificationReadState entries');
  }
  const out: Record<string, NotificationReadStateEntry> = {};
  for (const [rawKey, rawEntry] of entries) {
    if (!rawKey || rawKey.length > 240) reject('Invalid notificationReadState key');
    if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) {
      reject('Invalid notificationReadState entry');
    }
    const match = rawKey.match(/::([^:]+)::/);
    if (
      ownerUid &&
      match &&
      match[1] &&
      match[1] !== 'guest' &&
      match[1] !== ownerUid
    ) {
      continue;
    }
    const targetKey = ownerUid
      ? rawKey.replace('::guest::', `::${ownerUid}::`)
      : rawKey;
    const e = rawEntry as Record<string, unknown>;
    out[targetKey] = {
      isRead: Boolean(e.isRead),
      readAtIso: optionalBoundedString(e.readAtIso, 'readAtIso', 64) ?? null,
      isDismissed: Boolean(e.isDismissed),
      dismissedAtIso:
        optionalBoundedString(e.dismissedAtIso, 'dismissedAtIso', 64) ?? null,
    };
  }
  return out;
}

/** Only declared student fields are accepted. No account identifiers or role fields can be written. */
export function partitionStudentPatch(
  body: Record<string, unknown>,
  ownerUid?: string
) {
  const core: Record<string, unknown> = {};
  const extended: Record<string, unknown> = {};
  for (const [field, max] of Object.entries(coreStrings)) {
    if (body[field] !== undefined) {
      core[field] = boundedString(body[field], field, max);
    }
  }
  for (const [field, [max, len]] of Object.entries(coreArrays)) {
    if (body[field] !== undefined) {
      core[field] = boundedArray(body[field], field, max, len);
    }
  }
  if (
    core.academicStage !== undefined &&
    !ACADEMIC_STAGES.includes(core.academicStage as StudentProfile['academicStage'])
  ) {
    reject('Invalid academic stage');
  }
  if (
    core.digestFrequency !== undefined &&
    !['Daily', 'Weekly', 'Closing Soon Only', 'Paused'].includes(
      String(core.digestFrequency)
    )
  ) {
    reject('Invalid digest frequency');
  }
  if (
    Array.isArray(core.interests) &&
    core.interests.some((x) => !OPPORTUNITY_CATEGORIES.includes(x))
  ) {
    reject('Invalid category');
  }
  if (
    Array.isArray(core.preferredWorkModes) &&
    core.preferredWorkModes.some(
      (x) => !['Remote', 'Hybrid', 'On-site'].includes(x)
    )
  ) {
    reject('Invalid preferred work mode');
  }
  for (const [key, min, max] of [
    ['graduationYear', 2015, 2033],
    ['experienceMonths', 0, 120],
  ] as const) {
    if (body[key] !== undefined) {
      core[key] = boundedInt(body[key], key, min, max);
    }
  }
  if (body.onboardingCompleted !== undefined) {
    if (typeof body.onboardingCompleted !== 'boolean') {
      reject('Invalid onboarding state');
    }
    core.onboardingCompleted = body.onboardingCompleted;
  }
  if (body.dateOfBirth!==undefined && body.dateOfBirth!=='' && (typeof body.dateOfBirth!=='string'||(ageAt(body.dateOfBirth)??121)>120)) reject('Invalid date of birth');
  for (const field of extendedStrings) {
    if (body[field] !== undefined) {
      extended[field] = boundedString(
        body[field],
        field,
        field.endsWith('Url') ? 500 : 2000
      );
    }
  }
  for (const field of ['portfolioUrl', 'githubUrl', 'linkedInUrl']) {
    if (extended[field]) {
      try {
        const u = new URL(String(extended[field]));
        if (
          !['http:', 'https:'].includes(u.protocol) ||
          u.username ||
          u.password
        ) {
          reject('Invalid professional URL');
        }
      } catch {
        reject('Invalid professional URL');
      }
    }
  }
  for (const field of extendedArrays) {
    if (body[field] !== undefined) {
      extended[field] = boundedArray(body[field], field, 100, 200);
    }
  }
  for (const [key, min, max] of [
    ['activeBacklogsCount', 0, 100],
    ['ageYears', 13, 120],
  ] as const) {
    if (body[key] !== undefined) {
      extended[key] = boundedInt(body[key], key, min, max);
    }
  }
  if (body.quietHoursEnabled !== undefined) {
    if (typeof body.quietHoursEnabled !== 'boolean') {
      reject('Invalid quiet hours');
    }
    extended.quietHoursEnabled = body.quietHoursEnabled;
  }
  if (body.notificationCategories !== undefined) {
    extended.notificationCategories = booleanMap(
      body.notificationCategories,
      categoryFlags,
      'notificationCategories'
    );
  }
  if (body.publicProfileFields !== undefined) {
    extended.publicProfileFields = booleanMap(
      body.publicProfileFields,
      visibilityFlags,
      'publicProfileFields'
    );
  }
  if (body.examQualifications !== undefined) {
    const parsedExams = parseStrictExamQualifications(
      body.examQualifications,
      reject
    );
    extended.examQualifications = parsedExams;
    if (core.qualifiedExams === undefined) {
      core.qualifiedExams = parsedExams.map((entry) => entry.exam);
    }
  }
  if (body.personalReminders !== undefined) {
    extended.personalReminders = sanitizePersonalReminders(
      body.personalReminders,
      ownerUid
    );
  }
  if (body.scheduledReminders !== undefined) {
    extended.scheduledReminders = sanitizeScheduledReminders(
      body.scheduledReminders,
      ownerUid
    );
  }
  if (body.savedCollections !== undefined) {
    extended.savedCollections = sanitizeSavedCollections(
      body.savedCollections,
      ownerUid
    );
  }
  if (body.notificationReadState !== undefined) {
    extended.notificationReadState = sanitizeNotificationReadState(
      body.notificationReadState,
      ownerUid
    );
  }
  return { core, extended };
}

function pick(raw: Record<string, unknown>, fields: readonly string[]) {
  const out: Record<string, unknown> = {};
  for (const key of fields) {
    if (raw[key] !== undefined) out[key] = raw[key];
  }
  return out;
}

const coreKeys = [
  ...Object.keys(coreStrings),
  ...Object.keys(coreArrays),
  'graduationYear',
  'experienceMonths',
  'onboardingCompleted',
];

const extendedKeys = [
  ...extendedStrings,
  ...extendedArrays,
  'examQualifications',
  'activeBacklogsCount',
  'ageYears',
  'quietHoursEnabled',
  'notificationCategories',
  'publicProfileFields',
];

function iso(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof value.toDate === 'function'
  ) {
    return value.toDate().toISOString();
  }
  return undefined;
}

export async function readStudentProfile(user: VerifiedServerIdentity) {
  const db = checkedDb(user);
  const [core, extended] = await Promise.all([
    db.collection('users').doc(user.uid).get(),
    db.collection('studentPrivateState').doc(user.uid).get(),
  ]);
  if (core.exists && core.data()?.uid !== undefined && core.data()?.uid !== user.uid) {
    throw new StudentPersistenceError('FORBIDDEN', 'Profile ownership mismatch.');
  }
  if (extended.exists && extended.data()?.uid !== user.uid) {
    throw new StudentPersistenceError(
      'FORBIDDEN',
      'Private profile ownership mismatch.'
    );
  }
  const main = core.data() ?? {};
  const extra = extended.data() ?? {};
  const profileUpdatedAt = iso(main.updatedAt) ?? iso(extra.updatedAt);

  const sanitizedExamQualifications = Array.isArray(extra.examQualifications)
    ? sanitizeExamQualifications(extra.examQualifications)
    : undefined;

  const profile = {
    ...pick(main, coreKeys),
    ...pick(extra, extendedKeys),
    ...(sanitizedExamQualifications !== undefined
      ? { examQualifications: sanitizedExamQualifications }
      : {}),
    uid: user.uid,
    email: user.email,
    displayName:
      typeof main.displayName === 'string'
        ? main.displayName
        : user.displayName ?? '',
    onboardingCompleted: main.onboardingCompleted === true,
    ...(profileUpdatedAt ? { lastUpdatedAt: profileUpdatedAt } : {}),
  };

  const personalReminders = Array.isArray(extra.personalReminders)
    ? sanitizePersonalReminders(extra.personalReminders, user.uid)
    : [];
  const scheduledReminders = Array.isArray(extra.scheduledReminders)
    ? sanitizeScheduledReminders(extra.scheduledReminders, user.uid)
    : [];
  const savedCollections = Array.isArray(extra.savedCollections)
    ? sanitizeSavedCollections(extra.savedCollections, user.uid)
    : [];
  const notificationReadState =
    extra.notificationReadState &&
    typeof extra.notificationReadState === 'object' &&
    !Array.isArray(extra.notificationReadState)
      ? sanitizeNotificationReadState(extra.notificationReadState, user.uid)
      : {};

  const workspace: StudentWorkspaceState = {
    personalReminders,
    scheduledReminders,
    savedCollections,
    notificationReadState,
    ...(iso(extra.updatedAt) ? { updatedAt: iso(extra.updatedAt) } : {}),
  };

  return {
    exists: core.exists || extended.exists,
    profile,
    workspace,
    firestoreWhitelistedDoc: {
      ...pick(main, coreKeys),
      uid: user.uid,
      email: user.email,
    },
    extendedLocalPassportFields: pick(extra, extendedKeys),
  };
}

export async function writeStudentProfile(
  user: VerifiedServerIdentity,
  body: Record<string, unknown>
) {
  const db = checkedDb(user);
  const { core, extended } = partitionStudentPatch(body, user.uid);
  const clears = body.clearPassportFields;
  if (Array.isArray(clears)) {
    for (const field of ['ageYears','activeBacklogsCount','educationStatus','experienceLevel','willingToRelocate']) {
      if (clears.includes(field)) extended[field] = FieldValue.delete();
    }
    if (clears.includes('academicStage')) core.academicStage = FieldValue.delete();
  }
  await db.runTransaction(async (tx) => {
    const main = db.collection('users').doc(user.uid);
    const extra = db.collection('studentPrivateState').doc(user.uid);
    const [m, e] = await Promise.all([tx.get(main), tx.get(extra)]);
    if (m.exists && m.data()?.uid !== undefined && m.data()?.uid !== user.uid) {
      throw new StudentPersistenceError('FORBIDDEN', 'Profile ownership mismatch.');
    }
    if (e.exists && e.data()?.uid !== user.uid) {
      throw new StudentPersistenceError(
        'FORBIDDEN',
        'Private profile ownership mismatch.'
      );
    }
    if (!m.exists || Object.keys(core).length > 0) {
      tx.set(
        main,
        {
          ...(!m.exists
            ? { displayName: user.displayName ?? '', onboardingCompleted: false }
            : {}),
          ...core,
          uid: user.uid,
          email: user.email,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    }
    if (Object.keys(extended).length > 0) {
      tx.set(
        extra,
        {
          ...extended,
          uid: user.uid,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    }
  });
  return readStudentProfile(user);
}

const appCoreFields = [
  'userId',
  'opportunityId',
  'opportunityTitle',
  'organization',
  'category',
  'deadline',
  'officialUrl',
  'stage',
  'notes',
  'reminderDate',
];

const appExtendedFields = [
  'savedAt',
  'appliedAt',
  'nextFollowUpDate',
  'interviewOrAssessmentDate',
  'referenceId',
  'isSavedBookmark',
  'history',
  'lastClientModifiedMs',
  'notAppliedReason',
];

const appId = (uid: string, opp: string) => uid + '_' + opp;

export function normalizeOwnedApplication(
  id: string,
  raw: Record<string, unknown>,
  uid: string,
  details?: Record<string, unknown>
): TrackedApplication | null {
  if (
    raw.userId !== uid ||
    !isTenantId(raw.opportunityId) ||
    !APPLICATION_STAGES.includes(raw.stage as TrackedApplication['stage'])
  ) {
    return null;
  }
  if (details?.deleted === true) return null;
  return {
    ...pick(raw, appCoreFields),
    ...pick(raw, appExtendedFields),
    ...pick(details ?? {}, appExtendedFields),
    ...(details?.notAppliedReason !== undefined || raw.notAppliedReason !== undefined ? { notAppliedReason: normalizeNotAppliedReason(details?.notAppliedReason !== undefined ? details.notAppliedReason : raw.notAppliedReason, raw.stage as string, details?.appliedAt ?? raw.appliedAt) } : {}),
    id,
    userId: uid,
    updatedAt: iso(raw.updatedAt) ?? iso(details?.updatedAt),
  } as unknown as TrackedApplication;
}

export async function listStudentApplicationsWithTombstones(
  user: VerifiedServerIdentity
): Promise<{
  applications: TrackedApplication[];
  deletedApplicationTombstones: DeletedApplicationTombstone[];
}> {
  const db = checkedDb(user);
  const uid = user.uid;
  const [root, legacy, details] = await Promise.all([
    db.collection('applications').where('userId', '==', uid).limit(501).get(),
    db
      .collection('users')
      .doc(uid)
      .collection('applications')
      .limit(501)
      .get(),
    db
      .collection('studentApplicationDetails')
      .where('userId', '==', uid)
      .limit(501)
      .get(),
  ]);
  if ([root, legacy, details].some((s) => s.size > 500)) {
    throw new StudentPersistenceError(
      'UPSTREAM_UNAVAILABLE',
      'Application pagination required.'
    );
  }

  const detailMap = new Map(
    details.docs
      .filter((d) => d.data().userId === uid)
      .map((d) => [d.id, d.data()])
  );

  const tombstonesByOppId = new Map<string, DeletedApplicationTombstone>();
  for (const d of details.docs) {
    const data = d.data();
    if (data.userId !== uid || data.deleted !== true) continue;
    const oppId =
      typeof data.opportunityId === 'string' && isTenantId(data.opportunityId)
        ? data.opportunityId
        : d.id.startsWith(`${uid}_`)
          ? d.id.slice(uid.length + 1)
          : '';
    if (!isTenantId(oppId)) continue;
    const deletedAtMs = parseTimestampMs(data.deletedAtMs, data.updatedAt);
    const prev = tombstonesByOppId.get(oppId);
    if (!prev || deletedAtMs > prev.deletedAtMs) {
      tombstonesByOppId.set(oppId, {
        opportunityId: oppId,
        deletedAtMs,
      });
    }
  }

  const candidates: Array<{
    raw: Record<string, unknown>;
    source: 'legacy' | 'root';
    tsMs: number;
  }> = [];

  for (const d of legacy.docs) {
    const raw = d.data();
    if (raw.userId !== undefined && raw.userId !== uid) continue;
    const rawOppId =
      typeof raw.opportunityId === 'string' && isTenantId(raw.opportunityId)
        ? raw.opportunityId
        : d.id.startsWith('app-') && isTenantId(d.id.slice(4))
          ? d.id.slice(4)
          : '';
    if (!isTenantId(rawOppId)) continue;
    candidates.push({
      raw: { ...raw, userId: uid, opportunityId: rawOppId },
      source: 'legacy',
      tsMs: parseTimestampMs(raw.updatedAt, raw.lastClientModifiedMs, raw.savedAt),
    });
  }

  for (const d of root.docs) {
    const raw = d.data();
    if (raw.userId !== uid || !isTenantId(raw.opportunityId)) continue;
    candidates.push({
      raw,
      source: 'root',
      tsMs: parseTimestampMs(raw.updatedAt, raw.lastClientModifiedMs, raw.savedAt),
    });
  }

  const rows = new Map<
    string,
    { app: TrackedApplication; tsMs: number; source: 'legacy' | 'root' }
  >();

  for (const candidate of candidates) {
    const oppId = String(candidate.raw.opportunityId);
    const key = appId(uid, oppId);
    // Noncanonical legacy tombstones also suppress reconciliation results.
    if (tombstonesByOppId.has(oppId)) continue;
    const detail = detailMap.get(key);
    const extra = detail?.opportunityId === oppId ? detail : undefined;
    const normalized = normalizeOwnedApplication(key, candidate.raw, uid, extra);
    if (!normalized) continue;

    const existing = rows.get(oppId);
    if (!existing) {
      rows.set(oppId, {
        app: normalized,
        tsMs: candidate.tsMs,
        source: candidate.source,
      });
      continue;
    }

    const candidateWins =
      candidate.tsMs > existing.tsMs ||
      (candidate.tsMs === existing.tsMs && candidate.source === 'root');

    const winner = candidateWins ? normalized : existing.app;
    const loser = candidateWins ? existing.app : normalized;
    const winnerNotes = (winner.notes || '').trim();
    const loserNotes = (loser.notes || '').trim();
    const mergedNotes =
      !winnerNotes && loserNotes
        ? loserNotes
        : winnerNotes &&
            loserNotes &&
            winnerNotes !== loserNotes &&
            !winnerNotes.includes(loserNotes)
          ? `${winnerNotes} | ${loserNotes}`.slice(0, 1000)
          : winnerNotes;

    const mergedHistoryMap = new Map<
      string,
      NonNullable<TrackedApplication['history']>[number]
    >();
    for (const h of loser.history || []) {
      if (h?.id) mergedHistoryMap.set(h.id, h);
    }
    for (const h of winner.history || []) {
      if (h?.id) mergedHistoryMap.set(h.id, h);
    }

    rows.set(oppId, {
      app: {
        ...loser,
        ...winner,
        id: key,
        userId: uid,
        notes: mergedNotes,
        reminderDate: winner.reminderDate || loser.reminderDate || '',
        savedAt: winner.savedAt || loser.savedAt,
        appliedAt: winner.appliedAt || loser.appliedAt,
        nextFollowUpDate: winner.nextFollowUpDate || loser.nextFollowUpDate,
        interviewOrAssessmentDate:
          winner.interviewOrAssessmentDate || loser.interviewOrAssessmentDate,
        referenceId: winner.referenceId || loser.referenceId,
        ...(mergedHistoryMap.size > 0
          ? {
              history: Array.from(mergedHistoryMap.values()).sort((a, b) =>
                a.timestamp.localeCompare(b.timestamp)
              ),
            }
          : {}),
      },
      tsMs: Math.max(candidate.tsMs, existing.tsMs),
      source: candidateWins ? candidate.source : existing.source,
    });
  }

  return {
    applications: Array.from(rows.values()).map((entry) => entry.app),
    deletedApplicationTombstones: Array.from(tombstonesByOppId.values()),
  };
}

export async function listStudentApplications(user: VerifiedServerIdentity) {
  const { applications } = await listStudentApplicationsWithTombstones(user);
  return applications;
}

export async function saveStudentApplication(
  user: VerifiedServerIdentity,
  body: Record<string, unknown>
): Promise<TrackedApplication | null> {
  const db = checkedDb(user);
  const uid = user.uid;
  if (!isTenantId(body.opportunityId)) reject('Valid opportunity ID required.');
  const oppId = body.opportunityId as string;
  const id = appId(uid, oppId);
  if (
    body.stage !== undefined &&
    !APPLICATION_STAGES.includes(body.stage as TrackedApplication['stage'])
  ) {
    reject('Invalid application stage.');
  }
  const patch: Record<string, unknown> = {};
  const extra: Record<string, unknown> = {};
  for (const [key, max] of [
    ['notes', 1000],
    ['reminderDate', 40],
  ] as const) {
    if (body[key] !== undefined) patch[key] = boundedString(body[key], key, max);
  }
  for (const key of [
    'savedAt',
    'appliedAt',
    'nextFollowUpDate',
    'interviewOrAssessmentDate',
    'referenceId',
  ]) {
    if (body[key] !== undefined) extra[key] = boundedString(body[key], key, 200);
  }
  if (body.isSavedBookmark !== undefined) {
    if (typeof body.isSavedBookmark !== 'boolean') reject('Invalid bookmark state');
    extra.isSavedBookmark = body.isSavedBookmark;
  }

  if (body.notAppliedReason !== undefined && body.notAppliedReason !== null && !isNotAppliedReason(body.notAppliedReason)) {
    reject('Invalid non-application reason.');
  }

  const fromGuestMigration = body.fromGuestMigration === true;
  const clientModifiedMs = parseTimestampMs(
    body.clientUpdatedAtMs,
    body.lastClientModifiedMs,
    body.updatedAt,
    body.savedAt
  );

  return db.runTransaction(async (tx) => {
    const ref = db.collection('applications').doc(id);
    const side = db.collection('studentApplicationDetails').doc(id);
    const fromFeed = oppId.startsWith('feed-');
    const opp = fromFeed ? db.doc(feedCachePath) : db.collection('opportunities').doc(oppId);
    const oldLegacy = db
      .collection('users')
      .doc(uid)
      .collection('applications')
      .doc('app-' + oppId);
    const userDetailsQuery = db
      .collection('studentApplicationDetails')
      .where('userId', '==', uid)
      .limit(501);
    const [existing, detail, source, legacy, userDetails] = await Promise.all([
      tx.get(ref),
      tx.get(side),
      tx.get(opp),
      tx.get(oldLegacy),
      tx.get(userDetailsQuery),
    ]);

    if (userDetails.size > 500) {
      throw new StudentPersistenceError(
        'UPSTREAM_UNAVAILABLE',
        'Application pagination required.'
      );
    }

    if (
      existing.exists &&
      (existing.data()?.userId !== uid || existing.data()?.opportunityId !== oppId)
    ) {
      throw new StudentPersistenceError('FORBIDDEN', 'Application ownership mismatch.');
    }
    if (
      detail.exists &&
      (detail.data()?.userId !== uid || detail.data()?.opportunityId !== oppId)
    ) {
      throw new StudentPersistenceError(
        'FORBIDDEN',
        'Application details ownership mismatch.'
      );
    }

    const ownedNoncanonicalTombstones = userDetails.docs.filter((docSnap) => {
      if (docSnap.id === id) return false;
      const d = docSnap.data();
      if (d?.userId !== uid || d?.deleted !== true) return false;
      const docOppId =
        typeof d.opportunityId === 'string' && isTenantId(d.opportunityId)
          ? d.opportunityId
          : docSnap.id.startsWith(`${uid}_`)
            ? docSnap.id.slice(uid.length + 1)
            : '';
      return docOppId === oppId;
    });

    const hasCanonicalTombstone = detail.exists && detail.data()?.deleted === true;
    const hasAnyTombstone =
      hasCanonicalTombstone || ownedNoncanonicalTombstones.length > 0;

    // Never allow stale or future-dated guest/local migration caches to resurrect
    // an application with an active canonical OR noncanonical server deletion tombstone.
    if (fromGuestMigration && hasAnyTombstone) {
      // Guest timestamps are client-controlled; only explicit interactive saves
      // may clear a server deletion tombstone.
      return null;
    }

    const legacyData: Record<string, unknown> | undefined =
      legacy.exists &&
      (legacy.data()?.userId === undefined || legacy.data()?.userId === uid) &&
      (legacy.data()?.opportunityId === undefined ||
        legacy.data()?.opportunityId === oppId)
        ? { ...(legacy.data() ?? {}), userId: uid, opportunityId: oppId }
        : undefined;

    const existingTs = existing.exists
      ? parseTimestampMs(existing.data()?.updatedAt, detail.data()?.lastClientModifiedMs)
      : 0;
    const legacyTs = legacyData
      ? parseTimestampMs(legacyData.updatedAt, legacyData.savedAt)
      : 0;
    const previous: Record<string, unknown> | undefined =
      existing.data() && existingTs >= legacyTs
        ? existing.data()
        : legacyData ?? existing.data();

    const overridden=fromFeed && source.data()?.hidden?.includes(oppId);
    const record=overridden ? await tx.get(db.collection('opportunities').doc(oppId)) : source;
    const canonical = (!fromFeed || overridden) && record.exists ? readCatalogueRecord(oppId, record.data() ?? {}) : null;
    // Only accept an active ID from the server snapshot. Never use submitted job metadata.
    const sourceRecord = fromFeed && !overridden
      ? await listingForSave(source.data() ?? {},oppId,Date.now(),async path=>
          (await tx.get(db.doc(path))).data()?.payload)
      : canonical && isLivePublicRecord(canonical) ? canonical : null;
    if (!previous && !sourceRecord) {
      throw new StudentPersistenceError(
        'NOT_FOUND',
        'Opportunity is not available in the live catalogue.'
      );
    }
    const metadata =
      sourceRecord
        ? {
            opportunityTitle: sourceRecord.title,
            organization: sourceRecord.organization,
            category: sourceRecord.category,
            deadline: sourceRecord.deadline,
            officialUrl: sourceRecord.officialUrl,
          }
        : pick(previous ?? {}, [
            'opportunityTitle',
            'organization',
            'category',
            'deadline',
            'officialUrl',
          ]);

    const serverIsNewerOnMigration =
      fromGuestMigration && existingTs > 0 && clientModifiedMs > 0 && existingTs > clientModifiedMs;
    let stage = serverIsNewerOnMigration
      ? previous?.stage ?? body.stage ?? 'Saved'
      : body.stage ?? previous?.stage ?? 'Saved';
    const now = new Date().toISOString();
    const oldDetails = detail.data() ?? {};
    const priorAppliedAt = oldDetails.appliedAt || previous?.appliedAt;
    if (!fromGuestMigration && isNotAppliedReason(body.notAppliedReason) &&
        (!canRecordNotApplied(previous?.stage as string | undefined, priorAppliedAt) || !canRecordNotApplied(stage as string))) {
      throw new StudentPersistenceError('CONFLICT', 'Already-submitted applications cannot be marked not applied. Refresh your tracker.');
    }
    if (fromGuestMigration && isNotAppliedReason(body.notAppliedReason) &&
        !canRecordNotApplied(previous?.stage as string | undefined, priorAppliedAt)) {
      stage = previous?.stage ?? stage;
    }
    const previousReason = oldDetails.notAppliedReason !== undefined ? oldDetails.notAppliedReason : previous?.notAppliedReason;
    const nextReason = normalizeNotAppliedReason(
      serverIsNewerOnMigration || body.notAppliedReason === undefined ? previousReason : body.notAppliedReason,
      stage as string, priorAppliedAt || extra.appliedAt
    );

    const data = {
      ...metadata,
      userId: uid,
      opportunityId: oppId,
      stage,
      notes: previous?.notes ?? '',
      reminderDate: previous?.reminderDate ?? '',
      ...(serverIsNewerOnMigration ? {} : patch),
      ...(serverIsNewerOnMigration && previous?.notes ? { notes: previous.notes } : {}),
      ...(serverIsNewerOnMigration && previous?.reminderDate
        ? { reminderDate: previous.reminderDate }
        : {}),
      createdAt: existing.data()?.createdAt ?? FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    const priorHistory = Array.isArray(oldDetails.history)
      ? oldDetails.history.slice(-199)
      : Array.isArray(previous?.history)
        ? previous.history.slice(-199)
        : [];
    const history =
      !previous || previous.stage !== stage
        ? [
            ...priorHistory,
            {
              id: now,
              type: stage === 'Applied' ? 'submitted' : previous ? 'stage_updated' : 'saved',
              label: 'Application stage: ' + stage,
              ...(previous ? { fromStage: previous.stage } : {}),
              toStage: stage,
              timestamp: now,
            },
          ]
        : priorHistory;
    const sideData = {
      ...pick(previous ?? {}, appExtendedFields),
      ...pick(oldDetails, appExtendedFields),
      ...extra,
      ...(body.notAppliedReason !== undefined || previousReason !== undefined ? { notAppliedReason: nextReason } : {}),
      history,
      deleted: false,
      userId: uid,
      opportunityId: oppId,
      lastClientModifiedMs: Date.now(),
    };
    tx.set(ref, data);
    tx.set(side, sideData, { merge: true });
    // Explicit interactive re-bookmarking clears owned noncanonical legacy tombstones
    // transactionally (preserving records with merge: true; never deleting documents).
    for (const legacyTombstone of ownedNoncanonicalTombstones) {
      tx.set(
        db.collection('studentApplicationDetails').doc(legacyTombstone.id),
        {
          deleted: false,
          supersededByCanonicalId: id,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    }
    return normalizeOwnedApplication(id, { ...data, updatedAt: now }, uid, sideData);
  });
}

export async function removeStudentApplication(
  user: VerifiedServerIdentity,
  oppId: string
) {
  const db = checkedDb(user);
  const uid = user.uid;
  if (!isTenantId(oppId)) reject('Valid opportunity ID required.');
  const id = appId(uid, oppId);
  const deletedAtMs = Date.now();
  await db.runTransaction(async (tx) => {
    const ref = db.collection('applications').doc(id);
    const side = db.collection('studentApplicationDetails').doc(id);
    const [existing, detail] = await Promise.all([tx.get(ref), tx.get(side)]);
    if (
      existing.exists &&
      (existing.data()?.userId !== uid || existing.data()?.opportunityId !== oppId)
    ) {
      throw new StudentPersistenceError('FORBIDDEN', 'Application ownership mismatch.');
    }
    if (
      detail.exists &&
      (detail.data()?.userId !== uid || detail.data()?.opportunityId !== oppId)
    ) {
      throw new StudentPersistenceError(
        'FORBIDDEN',
        'Application details ownership mismatch.'
      );
    }
    if (existing.exists) tx.delete(ref);
    // Preserve legacy records until reconciled; tombstone prevents deleted records from reappearing.
    tx.set(
      side,
      {
        userId: uid,
        opportunityId: oppId,
        deleted: true,
        deletedAtMs,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  });
  return { opportunityId: oppId, deletedAtMs };
}

/**
 * Deletes the authenticated user's own student-scoped Firestore documents
 * server-side via Admin SDK during account deletion, replacing conflicting
 * direct client Firestore deletes on locked-down student collections.
 */
export async function purgeStudentFirestoreRecordsOnDeletion(
  user: VerifiedServerIdentity,
  firestoreOverride?: ReturnType<typeof getFirebaseAdminFirestore>
): Promise<{ executed: boolean; deletedDocsCount: number }> {
  if (!user.emailVerified || !isTenantId(user.uid)) {
    throw new StudentPersistenceError(
      'FORBIDDEN',
      'Verified identity required to purge student records.'
    );
  }
  const db =
    firestoreOverride !== undefined
      ? firestoreOverride
      : getFirebaseAdminFirestore();
  if (!db) {
    return { executed: false, deletedDocsCount: 0 };
  }

  const uid = user.uid;
  const [appsSnap, detailsSnap, legacyAppsSnap] = await Promise.all([
    db.collection('applications').where('userId', '==', uid).limit(500).get(),
    db
      .collection('studentApplicationDetails')
      .where('userId', '==', uid)
      .limit(500)
      .get(),
    db.collection('users').doc(uid).collection('applications').limit(500).get(),
  ]);

  const refsToDelete = [
    ...appsSnap.docs
      .filter((d) => d.data()?.userId === uid)
      .map((d) => d.ref),
    ...detailsSnap.docs
      .filter((d) => d.data()?.userId === uid)
      .map((d) => d.ref),
    ...legacyAppsSnap.docs
      .filter(
        (d) =>
          d.data()?.userId === undefined || d.data()?.userId === uid
      )
      .map((d) => d.ref),
    db.collection('studentPrivateState').doc(uid),
    db.collection('users').doc(uid),
  ];

  // Firestore batches hold up to 500 operations.
  let deletedDocsCount = 0;
  for (let i = 0; i < refsToDelete.length; i += 450) {
    const chunk = refsToDelete.slice(i, i + 450);
    const batch = db.batch();
    for (const ref of chunk) {
      batch.delete(ref);
      deletedDocsCount += 1;
    }
    await batch.commit();
  }

  return { executed: true, deletedDocsCount };
}

/** Explicit allowlist. New Passport fields must stay private by default. */
export function verificationPassport(core:Record<string,unknown>,extra:Record<string,unknown>){
 const fields={
  ...pick(core,['displayName','institution','degree','branch','academicStage','graduationYear',
   'experienceMonths','skills','interests']),
  ...pick(extra,['educationStatus','highestQualification','courseName','currentSemester',
   'programmingLanguages','toolsAndTechnologies','nonTechnicalSkills','certifications',
   'experienceSummary','headline','portfolioUrl','githubUrl','linkedInUrl',
   'areasOfInterest','preferredRoles','preferredIndustries','opportunityTypesOfInterest']),
 };
 return Object.fromEntries(Object.entries(fields).filter(([,v])=>
  typeof v==='string'||typeof v==='number'||(Array.isArray(v)&&v.every(item=>typeof item==='string'))
 ));
}
