/**
 * MaukaLoop — Settings, Notifications & Account Management Engine (Prompt 15)
 *
 * Provides pure, deterministic, unit-testable domain logic for:
 * 1. Settings navigation and section metadata (Account, Profile & Visibility, Notifications,
 *    Preferences, Security, Privacy & Data).
 * 2. Account & Personal Information validation and non-destructive StudentProfile updates.
 * 3. Notification channel capability auditing, category filtering, digest frequency explanations,
 *    and overnight-safe Quiet Hours parsing/validation/evaluation.
 * 4. Public Student Profile visibility & field-level privacy filtering (guaranteeing sensitive
 *    fields like email, phone, academic scores, tracker notes, applications, and reminders are
 *    NEVER exposed publicly).
 * 5. Security & Authentication provider capability inspection, password change validation,
 *    and password reset validation.
 * 6. Complete user data export (JSON & CSV), safe local storage clearing, and multi-step
 *    Account Deletion confirmation validation.
 */

import {
  StudentProfile,
  TrackedApplication,
  DEFAULT_STUDENT_PROFILE,
  OpportunityCategory,
  WorkMode,
} from '@/lib/opportunities-data';
import { PersonalReminder } from '@/lib/tracker/tracker-calendar-engine';
import { AuthenticatedUserSummary } from '@/lib/auth/auth-types';
import {
  isValidOptionalUrl,
  normalizeStudentPassport,
} from '@/lib/passport/passport-engine';
import { AppTheme } from '@/lib/theme/theme-manager';

// ============================================================================
// 1. SETTINGS NAVIGATION & SECTION METADATA (PHASE 2)
// ============================================================================

export type SettingsSectionId =
  | 'account'
  | 'profile_visibility'
  | 'notifications'
  | 'preferences'
  | 'security'
  | 'privacy_data';

export interface SettingsSectionMeta {
  id: SettingsSectionId;
  label: string;
  shortLabel: string;
  title: string;
  description: string;
}

export const SETTINGS_SECTIONS: SettingsSectionMeta[] = [
  {
    id: 'account',
    label: 'Account',
    shortLabel: 'Account',
    title: 'Account & Personal Information',
    description:
      'View your account status, manage personal academic details, and keep your Student Profile synchronized with your Opportunity Passport.',
  },
  {
    id: 'profile_visibility',
    label: 'Profile & Visibility',
    shortLabel: 'Visibility',
    title: 'Profile Visibility & Privacy Controls',
    description:
      'Control whether your Student Profile is private or visible in preview, choose which sections appear publicly, and verify what stays strictly private.',
  },
  {
    id: 'notifications',
    label: 'Notifications',
    shortLabel: 'Notifications',
    title: 'Notifications, Reminders & Quiet Hours',
    description:
      'Manage in-app deadline alerts, opt-in browser notifications, reminder categories, digest cadence, and Quiet Hours.',
  },
  {
    id: 'preferences',
    label: 'Preferences',
    shortLabel: 'Preferences',
    title: 'Application & Opportunity Preferences',
    description:
      'Customize Light or Dark appearance, Indian regional and date/time formats, and default opportunity discovery preferences.',
  },
  {
    id: 'security',
    label: 'Security',
    shortLabel: 'Security',
    title: 'Security & Sign-In Management',
    description:
      'Inspect your active authentication providers, manage password and email verification, and control your current session.',
  },
  {
    id: 'privacy_data',
    label: 'Privacy & Data',
    shortLabel: 'Privacy & Data',
    title: 'Data Export, Local Storage & Account Deletion',
    description:
      'Download a structured backup of your EligibleIQ data, inspect cloud vs. local storage behavior, clear local browser data, or permanently delete your account.',
  },
];

// ============================================================================
// 2. ACCOUNT & PERSONAL INFORMATION ENGINE (PHASE 3)
// ============================================================================

export interface AccountAuthCapabilities {
  accountType: 'guest' | 'registered';
  hasGoogleProvider: boolean;
  hasPasswordProvider: boolean;
  canChangePasswordInApp: boolean;
  canSendPasswordReset: boolean;
  canResendVerificationEmail: boolean;
  emailVerified: boolean;
  primaryEmail: string | null;
  providerLabels: string[];
  passwordManagementExplanation: string;
  emailChangeExplanation: string;
}

/**
 * Inspects the actual authenticated user summary to determine supported authentication
 * and security actions without inventing metadata.
 */
export function inspectAccountAuthCapabilities(
  user: AuthenticatedUserSummary | null | undefined
): AccountAuthCapabilities {
  if (!user || !user.uid) {
    return {
      accountType: 'guest',
      hasGoogleProvider: false,
      hasPasswordProvider: false,
      canChangePasswordInApp: false,
      canSendPasswordReset: false,
      canResendVerificationEmail: false,
      emailVerified: false,
      primaryEmail: null,
      providerLabels: ['Guest Session (Local Browser Storage)'],
      passwordManagementExplanation:
        'You are currently browsing as a Guest. Sign in or create an account to manage account security.',
      emailChangeExplanation:
        'No account email is linked to this guest session. Sign up with Google or Email/Password to link an email address.',
    };
  }

  const providers = Array.isArray(user.providerIds) ? user.providerIds : [];
  const hasGoogleProvider = providers.includes('google.com');
  const hasPasswordProvider = providers.includes('password');

  const providerLabels: string[] = [];
  if (hasGoogleProvider) providerLabels.push('Google OAuth');
  if (hasPasswordProvider) providerLabels.push('Email & Password');
  if (providerLabels.length === 0) providerLabels.push('Authenticated Account');

  const passwordManagementExplanation = hasPasswordProvider
    ? 'Your account uses Email & Password authentication. You can update your password using your current password or request a password reset email.'
    : hasGoogleProvider
      ? 'You signed in with Google OAuth. Your password and 2-Step Verification are managed directly through your Google Account security settings.'
      : 'Password management is handled by your authentication provider.';

  const emailChangeExplanation =
    'Primary authentication email changes are locked in client-only mode to prevent orphaned Firestore security records and unverified identity states. To use a different email address, export your data JSON backup and sign in with your new account.';

  return {
    accountType: 'registered',
    hasGoogleProvider,
    hasPasswordProvider,
    canChangePasswordInApp: hasPasswordProvider,
    canSendPasswordReset: Boolean(user.email && hasPasswordProvider),
    canResendVerificationEmail: Boolean(user.email && !user.emailVerified),
    emailVerified: Boolean(user.emailVerified),
    primaryEmail: user.email || null,
    providerLabels,
    passwordManagementExplanation,
    emailChangeExplanation,
  };
}

export interface AccountPersonalInfoInput {
  displayName: string;
  headline?: string;
  institution?: string;
  degree?: string;
  branch?: string;
  graduationYear?: number | string;
  homeState?: string;
  portfolioUrl?: string;
  githubUrl?: string;
  linkedInUrl?: string;
}

export function validateAccountPersonalInfo(
  input: AccountPersonalInfoInput
): {
  valid: boolean;
  errors: Record<string, string>;
} {
  const errors: Record<string, string> = {};

  const trimmedName = (input.displayName || '').trim();
  if (trimmedName.length < 2) {
    errors.displayName = 'Full name must be at least 2 characters.';
  } else if (trimmedName.length > 100) {
    errors.displayName = 'Full name must be 100 characters or fewer.';
  }

  if (input.headline && input.headline.trim().length > 140) {
    errors.headline = 'Professional headline must be 140 characters or fewer.';
  }

  if (input.institution && input.institution.trim().length > 140) {
    errors.institution = 'Institution name must be 140 characters or fewer.';
  }

  if (
    input.graduationYear !== undefined &&
    input.graduationYear !== '' &&
    input.graduationYear !== null
  ) {
    const yr = Number(input.graduationYear);
    if (!Number.isInteger(yr) || yr < 2015 || yr > 2032) {
      errors.graduationYear =
        'Graduation year must be between 2015 and 2032.';
    }
  }

  if (!isValidOptionalUrl(input.portfolioUrl)) {
    errors.portfolioUrl = 'Please enter a valid http:// or https:// URL.';
  }
  if (!isValidOptionalUrl(input.githubUrl)) {
    errors.githubUrl = 'Please enter a valid http:// or https:// GitHub URL.';
  }
  if (!isValidOptionalUrl(input.linkedInUrl)) {
    errors.linkedInUrl =
      'Please enter a valid http:// or https:// LinkedIn URL.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Updates personal information fields in StudentProfile without overwriting
 * richer existing Passport fields with blank values.
 */
export function applyAccountPersonalInfoUpdate(
  existingProfile: StudentProfile,
  input: AccountPersonalInfoInput,
  nowIso = new Date().toISOString()
): StudentProfile {
  const normalized = normalizeStudentPassport(existingProfile);

  const nextDegree =
    input.degree && input.degree.trim().length > 0
      ? input.degree.trim()
      : normalized.degree;
  const nextBranch =
    input.branch && input.branch.trim().length > 0
      ? input.branch.trim()
      : normalized.branch;
  const nextInstitution =
    input.institution !== undefined
      ? input.institution.trim() || normalized.institution
      : normalized.institution;

  const parsedYear = Number(input.graduationYear);
  const nextGradYear =
    Number.isInteger(parsedYear) && parsedYear >= 2015 && parsedYear <= 2032
      ? parsedYear
      : normalized.graduationYear;

  return {
    ...normalized,
    displayName: input.displayName.trim() || normalized.displayName,
    headline:
      input.headline !== undefined
        ? input.headline.trim()
        : normalized.headline,
    institution: nextInstitution,
    degree: nextDegree,
    courseName: nextDegree,
    branch: nextBranch,
    graduationYear: nextGradYear,
    homeState:
      input.homeState !== undefined
        ? input.homeState.trim()
        : normalized.homeState,
    portfolioUrl:
      input.portfolioUrl !== undefined
        ? input.portfolioUrl.trim()
        : normalized.portfolioUrl,
    githubUrl:
      input.githubUrl !== undefined
        ? input.githubUrl.trim()
        : normalized.githubUrl,
    linkedInUrl:
      input.linkedInUrl !== undefined
        ? input.linkedInUrl.trim()
        : normalized.linkedInUrl,
    lastUpdatedAt: nowIso,
  };
}

// ============================================================================
// 3. NOTIFICATION CHANNELS, CATEGORIES & QUIET HOURS ENGINE (PHASE 4)
// ============================================================================

export interface NotificationChannelCapability {
  id: 'in_app' | 'browser_web' | 'email';
  label: string;
  status: 'active' | 'opt_in_supported' | 'not_configured' | 'awaiting_credentials';
  statusBadge: string;
  summary: string;
  limitationNote: string;
}

/**
 * Checks whether optional Browser Web Push (VAPID public key) is configured in client env.
 * When absent, browser notification permission prompts are skipped and Web Push is reported as not configured.
 */
export function isClientWebPushConfigured(
  vapidPublicKey: string | undefined = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
): boolean {
  if (!vapidPublicKey) return false;
  const trimmed = vapidPublicKey.trim();
  if (!trimmed) return false;
  if (
    trimmed.startsWith('MY_') ||
    trimmed.startsWith('YOUR_') ||
    trimmed.startsWith('REPLACE_') ||
    trimmed === 'placeholder' ||
    trimmed === 'changeme'
  ) {
    return false;
  }
  return true;
}

export function getNotificationChannelCapabilities(options?: {
  webPushConfigured?: boolean;
  emailConfigured?: boolean;
}): NotificationChannelCapability[] {
  const webPushConfigured =
    options?.webPushConfigured ?? isClientWebPushConfigured();
  const emailConfigured = options?.emailConfigured ?? false;

  return [
    {
      id: 'in_app',
      label: 'In-App Notification Center & Timeline',
      status: 'active',
      statusBadge: 'Active',
      summary:
        'Surfaces due-today reminders, overdue follow-ups, closing-soon deadlines, and interview dates inside your Dashboard, Tracker, and Notification Drawer.',
      limitationNote:
        'Always active across both guest and authenticated sessions.',
    },
    {
      id: 'browser_web',
      label: 'Web Push Notifications (VAPID)',
      status: webPushConfigured ? 'opt_in_supported' : 'not_configured',
      statusBadge: webPushConfigured ? 'Opt-In Supported' : 'Not Configured',
      summary:
        'Optional browser push alerts for opted-in students using VAPID subscriptions.',
      limitationNote: webPushConfigured
        ? 'Requires explicit user browser permission and an active push subscription.'
        : 'Optional Web Push is not configured in this environment. In-app notifications and your saved preferences remain active.',
    },
    {
      id: 'email',
      label: 'Transactional Email Notifications (Optional)',
      status: emailConfigured ? 'active' : 'not_configured',
      statusBadge: emailConfigured
        ? 'Configured (Unverified)'
        : 'Not Configured',
      summary:
        'Optional external reminder and digest emails via Resend or SendGrid (separate from passwordless sign-in verification emails).',
      limitationNote: emailConfigured
        ? 'External transactional email provider is configured; delivery verification depends on provider setup.'
        : 'External transactional email dispatch is disabled when no provider is configured. In-app notifications and account sign-in emails remain active.',
    },
  ];
}

export const NOTIFICATION_CHANNEL_CAPABILITIES: NotificationChannelCapability[] =
  getNotificationChannelCapabilities();

export interface NotificationCategoryPreferences {
  applicationDeadlines: boolean;
  applicationFollowUps: boolean;
  assessmentPrep: boolean;
  interviewPrep: boolean;
  personalReminders: boolean;
  opportunityUpdates: boolean;
}

export const DEFAULT_NOTIFICATION_CATEGORIES: NotificationCategoryPreferences = {
  applicationDeadlines: true,
  applicationFollowUps: true,
  assessmentPrep: true,
  interviewPrep: true,
  personalReminders: true,
  opportunityUpdates: true,
};

export const NOTIFICATION_CATEGORY_META: {
  key: keyof NotificationCategoryPreferences;
  label: string;
  description: string;
  eventSourceLabel: string;
}[] = [
  {
    key: 'applicationDeadlines',
    label: 'Application deadlines',
    description:
      'Confirmed official deadlines for your saved and tracked opportunities.',
    eventSourceLabel: 'Tracked Applications & Saved Deadlines',
  },
  {
    key: 'applicationFollowUps',
    label: 'Application follow-ups',
    description:
      'Scheduled follow-up dates and recruiter check-in reminders.',
    eventSourceLabel: 'Tracker Follow-Up Dates & Follow-Up Reminders',
  },
  {
    key: 'assessmentPrep',
    label: 'Assessment preparation',
    description:
      'Online coding test, aptitude round, and assessment preparation reminders.',
    eventSourceLabel: 'Assessment Stage & Assessment Reminders',
  },
  {
    key: 'interviewPrep',
    label: 'Interview preparation',
    description:
      'Scheduled interview rounds and technical/HR interview preparation tasks.',
    eventSourceLabel: 'Interview Stage & Interview Reminders',
  },
  {
    key: 'personalReminders',
    label: 'Personal reminders',
    description:
      'Custom and standalone personal reminders you schedule in your workspace.',
    eventSourceLabel: 'Personal & Custom Reminders',
  },
  {
    key: 'opportunityUpdates',
    label: 'Opportunity & program cycle updates',
    description:
      'Opening dates and followed annual flagship program cycle windows in your timeline.',
    eventSourceLabel: 'Followed Recurring Programs & Opening Dates',
  },
];

export const DIGEST_FREQUENCY_OPTIONS: {
  value: StudentProfile['digestFrequency'];
  label: string;
  explanation: string;
}[] = [
  {
    value: 'Daily',
    label: 'Daily Summary',
    explanation:
      'Prioritizes all upcoming deadlines (within 14 days) and due-today reminders in your in-app Notification Center and Dashboard.',
  },
  {
    value: 'Weekly',
    label: 'Weekly Digest',
    explanation:
      'Focuses your in-app digest summary on the next 7 days of deadlines, follow-ups, and followed program cycles.',
  },
  {
    value: 'Closing Soon Only',
    label: 'Closing Soon Only (≤ 7 Days)',
    explanation:
      'Highlights only high-urgency deadlines closing within 7 days and overdue/due-today personal reminders.',
  },
  {
    value: 'Paused',
    label: 'Paused',
    explanation:
      'Pauses automated in-app digest banners while keeping your manual reminders and calendar accessible.',
  },
];

const TIME_24H_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export interface ParsedQuietHours {
  enabled: boolean;
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  timezone: string;
  isOvernight: boolean;
  formattedSummary: string;
}

/**
 * Validates Quiet Hours start and end times (`HH:mm` 24-hour format).
 * Supports overnight windows (e.g., `22:00` to `07:00`) and rejects identical start/end times.
 */
export function validateQuietHours(
  startTime: string,
  endTime: string
): {
  valid: boolean;
  error?: string;
  isOvernight: boolean;
} {
  const s = (startTime || '').trim();
  const e = (endTime || '').trim();

  if (!TIME_24H_PATTERN.test(s)) {
    return {
      valid: false,
      error: 'Start time must be a valid 24-hour time (HH:mm), e.g., 22:00.',
      isOvernight: false,
    };
  }
  if (!TIME_24H_PATTERN.test(e)) {
    return {
      valid: false,
      error: 'End time must be a valid 24-hour time (HH:mm), e.g., 07:00.',
      isOvernight: false,
    };
  }
  if (s === e) {
    return {
      valid: false,
      error:
        'Quiet Hours start and end times cannot be identical. To mute all day, set Digest Frequency to Paused.',
      isOvernight: false,
    };
  }

  const [sh, sm] = s.split(':').map(Number);
  const [eh, em] = e.split(':').map(Number);
  const startMinutes = sh * 60 + sm;
  const endMinutes = eh * 60 + em;

  return {
    valid: true,
    isOvernight: startMinutes > endMinutes,
  };
}

/**
 * Evaluates whether a given `HH:mm` local time falls inside the configured Quiet Hours window.
 * Correctly handles both same-day windows (e.g. `13:00` to `15:00`) and overnight windows
 * across midnight (e.g. `22:00` to `07:00`).
 */
export function isTimeWithinQuietHours(
  currentTimeHHmm: string,
  startTimeHHmm: string,
  endTimeHHmm: string,
  enabled = true
): boolean {
  if (!enabled) return false;
  if (
    !TIME_24H_PATTERN.test(currentTimeHHmm) ||
    !TIME_24H_PATTERN.test(startTimeHHmm) ||
    !TIME_24H_PATTERN.test(endTimeHHmm)
  ) {
    return false;
  }

  const toMins = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
  };

  const cur = toMins(currentTimeHHmm);
  const start = toMins(startTimeHHmm);
  const end = toMins(endTimeHHmm);

  if (start === end) return false;
  if (start < end) {
    // Same-day window (e.g., 09:00 to 17:00)
    return cur >= start && cur < end;
  }
  // Overnight window across midnight (e.g., 22:00 to 07:00)
  return cur >= start || cur < end;
}

export function formatQuietHoursString(
  enabled: boolean,
  startTime: string,
  endTime: string,
  timezone = 'IST'
): string {
  if (!enabled) return 'Disabled';
  const cleanStart = TIME_24H_PATTERN.test(startTime) ? startTime : '22:00';
  const cleanEnd = TIME_24H_PATTERN.test(endTime) ? endTime : '08:00';
  const shortTz = timezone.includes('Kolkata') ? 'IST' : timezone || 'IST';
  return `${cleanStart} - ${cleanEnd} ${shortTz}`;
}

export function parseQuietHoursFromProfile(
  profile: StudentProfile
): ParsedQuietHours {
  const rawStr = (profile.quietHours || '').trim();
  const explicitlyDisabled =
    profile.quietHoursEnabled === false ||
    rawStr.toLowerCase() === 'disabled' ||
    rawStr.toLowerCase() === 'off';

  const rangeMatch = /(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})/.exec(rawStr);
  const startTime =
    profile.quietHoursStart && TIME_24H_PATTERN.test(profile.quietHoursStart)
      ? profile.quietHoursStart
      : rangeMatch?.[1] || '22:00';
  const endTime =
    profile.quietHoursEnd && TIME_24H_PATTERN.test(profile.quietHoursEnd)
      ? profile.quietHoursEnd
      : rangeMatch?.[2] || '08:00';

  const enabled =
    profile.quietHoursEnabled !== undefined
      ? profile.quietHoursEnabled
      : !explicitlyDisabled;

  const timezone = profile.timezone || 'Asia/Kolkata (IST)';
  const validation = validateQuietHours(startTime, endTime);

  return {
    enabled,
    startTime,
    endTime,
    timezone,
    isOvernight: validation.isOvernight,
    formattedSummary: formatQuietHoursString(enabled, startTime, endTime, 'IST'),
  };
}

// ============================================================================
// 4. PROFILE VISIBILITY & PRIVACY ENGINE (PHASE 5)
// ============================================================================

export interface PublicProfileFieldVisibility {
  showAvatar: boolean;
  showDisplayName: boolean;
  showHeadline: boolean;
  showEducation: boolean;
  showSkills: boolean;
  showProjectsAndExperience: boolean;
  showCertifications: boolean;
  showAchievements: boolean;
  showProfessionalLinks: boolean;
  showCareerGoals: boolean;
}

export const DEFAULT_PUBLIC_PROFILE_FIELDS: PublicProfileFieldVisibility = {
  showAvatar: true,
  showDisplayName: true,
  showHeadline: true,
  showEducation: true,
  showSkills: true,
  showProjectsAndExperience: true,
  showCertifications: true,
  showAchievements: true,
  showProfessionalLinks: true,
  showCareerGoals: false,
};

/**
 * Exhaustive list of sensitive student & account fields that are GUARANTEED never to be included
 * in any public profile representation, regardless of user toggles.
 */
export const PROTECTED_NEVER_PUBLIC_FIELDS = [
  'email',
  'uid',
  'phoneNumber',
  'academicScore',
  'academicScoreType',
  'nationalityEligibility',
  'ageRangeEligibility',
  'genderEligibility',
  'incomeBracketEligibility',
  'digestFrequency',
  'quietHours',
  'followedPrograms',
  'hiddenOpportunityIds',
  'applications',
  'notes',
  'reminders',
  'notificationCategories',
  'browserAlertsState',
] as const;

export interface SafePublicStudentProfileView {
  isPublic: boolean;
  visibilityMode: 'private' | 'public_preview';
  avatarInitials?: string;
  displayName?: string;
  headline?: string;
  educationSummary?: {
    degree: string;
    branch: string;
    institution: string;
    graduationYear: number;
    academicStage: string;
  };
  skills?: string[];
  experienceSummary?: string;
  certifications?: string[];
  academicAchievements?: string;
  professionalLinks?: {
    portfolioUrl?: string;
    githubUrl?: string;
    linkedInUrl?: string;
  };
  careerGoals?: string;
  interests?: string[];
}

/**
 * Builds a strictly sanitized public student profile representation:
 * - Defaults to `'private'` (`isPublic: false`) if `profile.profileVisibility` is not `'public_preview'`.
 * - Respects field-level visibility switches when `'public_preview'` is enabled.
 * - NEVER exposes email, UID, phone number, private application notes, tracker records,
 *   reminders, academic scores (CGPA/%), or demographic eligibility fields.
 */
export function buildSafePublicProfileRepresentation(
  profile: StudentProfile
): SafePublicStudentProfileView {
  const normalized = normalizeStudentPassport(profile);
  const visibilityMode = normalized.profileVisibility || 'private';

  if (visibilityMode !== 'public_preview') {
    return {
      isPublic: false,
      visibilityMode: 'private',
    };
  }

  const flags: PublicProfileFieldVisibility = {
    ...DEFAULT_PUBLIC_PROFILE_FIELDS,
    ...(normalized.publicProfileFields || {}),
  };

  const initials = (normalized.displayName || 'Student')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  const view: SafePublicStudentProfileView = {
    isPublic: true,
    visibilityMode: 'public_preview',
  };

  if (flags.showAvatar) {
    view.avatarInitials = initials || 'ML';
  }
  if (flags.showDisplayName) {
    view.displayName = normalized.displayName || 'EligibleIQ Student';
  }
  if (flags.showHeadline) {
    view.headline =
      normalized.headline ||
      `${normalized.degree} (${normalized.branch}) · Class of ${normalized.graduationYear}`;
  }
  if (flags.showEducation) {
    view.educationSummary = {
      degree: normalized.degree,
      branch: normalized.branch,
      institution: normalized.institution,
      graduationYear: normalized.graduationYear,
      academicStage: normalized.academicStage,
    };
  }
  if (flags.showSkills) {
    view.skills = [...(normalized.skills || [])];
    view.interests = [...(normalized.interests || [])];
  }
  if (flags.showProjectsAndExperience && normalized.experienceSummary) {
    view.experienceSummary = normalized.experienceSummary;
  }
  if (
    flags.showCertifications &&
    normalized.certifications &&
    normalized.certifications.length > 0
  ) {
    view.certifications = [...normalized.certifications];
  }
  if (flags.showAchievements && normalized.academicAchievements) {
    view.academicAchievements = normalized.academicAchievements;
  }
  if (flags.showProfessionalLinks) {
    view.professionalLinks = {
      portfolioUrl: normalized.portfolioUrl || undefined,
      githubUrl: normalized.githubUrl || undefined,
      linkedInUrl: normalized.linkedInUrl || undefined,
    };
  }
  if (flags.showCareerGoals && normalized.careerGoals) {
    view.careerGoals = normalized.careerGoals;
  }

  return view;
}

// ============================================================================
// 5. SECURITY & PASSWORD VALIDATION ENGINE (PHASE 6)
// ============================================================================

export interface PasswordChangeInput {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export function validatePasswordChangeInput(input: PasswordChangeInput): {
  valid: boolean;
  errors: Record<string, string>;
} {
  const errors: Record<string, string> = {};

  if (!input.currentPassword || input.currentPassword.length === 0) {
    errors.currentPassword =
      'Please enter your current password to verify your identity.';
  }

  if (!input.newPassword || input.newPassword.length < 8) {
    errors.newPassword = 'New password must be at least 8 characters long.';
  } else if (input.newPassword === input.currentPassword) {
    errors.newPassword =
      'New password must be different from your current password.';
  }

  if (input.confirmPassword !== input.newPassword) {
    errors.confirmPassword = 'Password confirmation does not match.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

// ============================================================================
// 6. DATA EXPORT, LOCAL CLEARING & ACCOUNT DELETION ENGINE (PHASE 7 & 9)
// ============================================================================

export interface DataSyncCategoryDescriptor {
  id: string;
  categoryName: string;
  localPersistence: string;
  cloudPersistence: string;
  crossDeviceSync: 'Full Cloud Sync' | 'Local + Cloud Reconciled' | 'This Browser Only';
  exportable: boolean;
  remotelyDeletable: boolean;
}

export const DATA_SYNC_TRANSPARENCY_MATRIX: DataSyncCategoryDescriptor[] = [
  {
    id: 'core_profile',
    categoryName: 'Core Student Profile & Opportunity Passport (20 core fields)',
    localPersistence: 'maukaloop_v2_guest_profile',
    cloudPersistence: 'Firestore /users/{uid}',
    crossDeviceSync: 'Full Cloud Sync',
    exportable: true,
    remotelyDeletable: true,
  },
  {
    id: 'extended_passport_settings',
    categoryName:
      'Extended Passport, Visibility Controls & Notification Category Toggles',
    localPersistence: 'maukaloop_v2_guest_profile',
    cloudPersistence: 'Reconciled with /users/{uid} (20-key rule schema)',
    crossDeviceSync: 'Local + Cloud Reconciled',
    exportable: true,
    remotelyDeletable: false,
  },
  {
    id: 'applications_tracker',
    categoryName: 'Saved Opportunities, Application Tracker, Notes & History',
    localPersistence: 'maukaloop_v2_guest_applications',
    cloudPersistence: 'Reconciled with /users/{uid}/applications',
    crossDeviceSync: 'Local + Cloud Reconciled',
    exportable: true,
    remotelyDeletable: true,
  },
  {
    id: 'personal_reminders',
    categoryName: 'Personal Reminders & Follow-Up Schedule',
    localPersistence: 'maukaloop_v2_reminders',
    cloudPersistence: 'Local Browser Storage (Reconciled in Timeline)',
    crossDeviceSync: 'This Browser Only',
    exportable: true,
    remotelyDeletable: false,
  },
  {
    id: 'theme_and_browser_notif',
    categoryName: 'Theme Appearance & Browser Notification Permission State',
    localPersistence: 'maukaloop_theme_preference, maukaloop_v2_browser_notif',
    cloudPersistence: 'Device / Browser Specific',
    crossDeviceSync: 'This Browser Only',
    exportable: true,
    remotelyDeletable: false,
  },
];

export const MAUKALOOP_LOCAL_STORAGE_KEYS = [
  'maukaloop_v2_guest_profile',
  'maukaloop_v2_guest_applications',
  'maukaloop_v2_reminders',
  'maukaloop_v2_browser_notif',
  'maukaloop_v2_opportunities',
  'maukaloop_v2_reports',
  'or_profile_v1',
  'or_apps_v1',
  'maukaloop_migration_ledger_v1',
  'maukaloop_last_uid_v1',
] as const;

export interface MaukaLoopDataExportBundle {
  schemaVersion: 'maukaloop-export-v1';
  exportedAt: string;
  exportDateKey: string;
  accountSummary: {
    accountType: 'guest' | 'registered';
    uid: string;
    email: string | null;
    displayName: string;
    emailVerified: boolean;
    providerIds: string[];
  };
  studentProfileAndPassport: Omit<StudentProfile, 'uid'> & { uid: string };
  publicProfilePreview: SafePublicStudentProfileView;
  savedOpportunities: TrackedApplication[];
  applicationTrackerRecords: TrackedApplication[];
  applicationStageHistory: {
    opportunityId: string;
    opportunityTitle: string;
    currentStage: string;
    history: NonNullable<TrackedApplication['history']>;
  }[];
  personalReminders: PersonalReminder[];
  preferencesAndNotifications: {
    theme: AppTheme;
    digestFrequency: StudentProfile['digestFrequency'];
    quietHours: ParsedQuietHours;
    browserNotificationsEnabled: boolean;
    notificationCategories: NotificationCategoryPreferences;
    preferredCategories: OpportunityCategory[];
    preferredWorkModes: WorkMode[];
    preferredLocations: string[];
  };
}

/**
 * Builds a complete, structured, sanitized JSON export of the user's MaukaLoop data.
 * - Filters records strictly to the current user or guest session.
 * - Never exports authentication tokens, passwords, or secrets.
 */
export function buildUserDataExportPayload(params: {
  profile: StudentProfile;
  applications: TrackedApplication[];
  reminders: PersonalReminder[];
  authenticatedUser: AuthenticatedUserSummary | null;
  theme: AppTheme;
  browserNotificationsEnabled: boolean;
  nowIso?: string;
}): {
  filename: string;
  jsonString: string;
  bundle: MaukaLoopDataExportBundle;
} {
  const {
    profile,
    applications,
    reminders,
    authenticatedUser,
    theme,
    browserNotificationsEnabled,
    nowIso = new Date().toISOString(),
  } = params;

  const dateKey = nowIso.slice(0, 10);
  const activeUid = authenticatedUser?.uid || 'guest';

  // Ensure only records belonging to the current user or guest session are exported
  const userApps = applications.filter(
    (app) => !app.userId || app.userId === 'guest' || app.userId === activeUid
  );
  const userReminders = reminders.filter(
    (rem) => !rem.userId || rem.userId === 'guest' || rem.userId === activeUid
  );

  const normalizedProfile = normalizeStudentPassport({
    ...profile,
    uid: activeUid,
  });

  const savedOpportunities = userApps.filter(
    (app) => app.isSavedBookmark !== false
  );

  const applicationStageHistory = userApps.map((app) => ({
    opportunityId: app.opportunityId,
    opportunityTitle: app.opportunityTitle,
    currentStage: app.stage,
    history: Array.isArray(app.history) ? app.history : [],
  }));

  const bundle: MaukaLoopDataExportBundle = {
    schemaVersion: 'maukaloop-export-v1',
    exportedAt: nowIso,
    exportDateKey: dateKey,
    accountSummary: {
      accountType: authenticatedUser ? 'registered' : 'guest',
      uid: activeUid,
      email: authenticatedUser?.email || normalizedProfile.email || null,
      displayName:
        authenticatedUser?.displayName || normalizedProfile.displayName,
      emailVerified: Boolean(authenticatedUser?.emailVerified),
      providerIds: authenticatedUser?.providerIds || [],
    },
    studentProfileAndPassport: normalizedProfile,
    publicProfilePreview: buildSafePublicProfileRepresentation(normalizedProfile),
    savedOpportunities,
    applicationTrackerRecords: userApps,
    applicationStageHistory,
    personalReminders: userReminders,
    preferencesAndNotifications: {
      theme,
      digestFrequency: normalizedProfile.digestFrequency,
      quietHours: parseQuietHoursFromProfile(normalizedProfile),
      browserNotificationsEnabled,
      notificationCategories: {
        ...DEFAULT_NOTIFICATION_CATEGORIES,
        ...(normalizedProfile.notificationCategories || {}),
      },
      preferredCategories: normalizedProfile.interests || [],
      preferredWorkModes: normalizedProfile.preferredWorkModes || [],
      preferredLocations: normalizedProfile.preferredLocations || [],
    },
  };

  return {
    filename: `maukaloop-data-export-${dateKey}.json`,
    jsonString: JSON.stringify(bundle, null, 2),
    bundle,
  };
}

function escapeCsvCell(val: string | number | boolean | undefined | null): string {
  const str = val === undefined || val === null ? '' : String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generates a valid RFC-4180 CSV export of the user's tracked applications and reminders.
 */
export function buildApplicationsAndRemindersCsvExport(params: {
  applications: TrackedApplication[];
  reminders: PersonalReminder[];
  authenticatedUid?: string;
  nowIso?: string;
}): {
  filename: string;
  csvString: string;
  rowCount: number;
} {
  const {
    applications,
    reminders,
    authenticatedUid = 'guest',
    nowIso = new Date().toISOString(),
  } = params;

  const dateKey = nowIso.slice(0, 10);
  const safeApps = applications.filter(
    (a) =>
      !a.userId || a.userId === 'guest' || a.userId === authenticatedUid
  );
  const safeReminders = reminders.filter(
    (r) =>
      !r.userId || r.userId === 'guest' || r.userId === authenticatedUid
  );

  const headers = [
    'RecordType',
    'Title',
    'Organization',
    'CategoryOrReminderType',
    'StageOrStatus',
    'DateOrDeadline',
    'Time',
    'SavedBookmark',
    'FollowUpDate',
    'InterviewOrAssessmentDate',
    'ReferenceId',
    'OfficialUrl',
    'Notes',
  ];

  const rows: string[][] = [headers];

  for (const app of safeApps) {
    rows.push([
      'Application',
      app.opportunityTitle,
      app.organization,
      app.category,
      app.stage,
      app.deadline,
      '',
      app.isSavedBookmark !== false ? 'Yes' : 'No',
      app.nextFollowUpDate || '',
      app.interviewOrAssessmentDate || '',
      app.referenceId || '',
      app.officialUrl,
      app.notes || '',
    ]);
  }

  for (const rem of safeReminders) {
    rows.push([
      'Reminder',
      rem.title,
      rem.organization || rem.opportunityTitle || '',
      rem.reminderType,
      rem.completed ? 'Completed' : 'Active',
      rem.reminderDate,
      rem.reminderTime || '',
      '',
      '',
      '',
      '',
      '',
      rem.description || '',
    ]);
  }

  const csvString = rows
    .map((r) => r.map((cell) => escapeCsvCell(cell)).join(','))
    .join('\n');

  return {
    filename: `maukaloop-applications-export-${dateKey}.csv`,
    csvString,
    rowCount: rows.length - 1,
  };
}

/**
 * Safely clears only MaukaLoop-owned local storage keys without touching unrelated browser storage
 * or deleting authenticated cloud Firestore data.
 */
export function clearMaukaLoopLocalData(
  storage?: Pick<Storage, 'removeItem'> | null
): {
  clearedKeys: string[];
  resetProfile: StudentProfile;
} {
  const targetStorage =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined' && window.localStorage
        ? window.localStorage
        : null;

  const clearedKeys: string[] = [];
  if (targetStorage) {
    for (const key of MAUKALOOP_LOCAL_STORAGE_KEYS) {
      try {
        targetStorage.removeItem(key);
        clearedKeys.push(key);
      } catch {
        // Ignore storage errors
      }
    }
  }

  return {
    clearedKeys,
    resetProfile: { ...DEFAULT_STUDENT_PROFILE },
  };
}

export const ACCOUNT_DELETION_CONFIRMATION_PHRASE = 'DELETE MY ACCOUNT';

export function validateAccountDeletionConfirmation(
  typedPhrase: string,
  confirmedIrreversible: boolean
): {
  valid: boolean;
  error?: string;
} {
  if ((typedPhrase || '').trim() !== ACCOUNT_DELETION_CONFIRMATION_PHRASE) {
    return {
      valid: false,
      error: `Please type "${ACCOUNT_DELETION_CONFIRMATION_PHRASE}" exactly to confirm.`,
    };
  }
  if (!confirmedIrreversible) {
    return {
      valid: false,
      error:
        'Please check the confirmation box acknowledging that account deletion is permanent.',
    };
  }
  return { valid: true };
}
