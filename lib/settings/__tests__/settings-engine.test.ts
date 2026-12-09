import { describe, expect, it } from 'bun:test';
import {
  DEFAULT_STUDENT_PROFILE,
  StudentProfile,
  TrackedApplication,
} from '@/lib/opportunities-data';
import { PersonalReminder } from '@/lib/tracker/tracker-calendar-engine';
import {
  ACCOUNT_DELETION_CONFIRMATION_PHRASE,
  applyAccountPersonalInfoUpdate,
  buildApplicationsAndRemindersCsvExport,
  buildSafePublicProfileRepresentation,
  buildUserDataExportPayload,
  clearMaukaLoopLocalData,
  DEFAULT_NOTIFICATION_CATEGORIES,
  DEFAULT_PUBLIC_PROFILE_FIELDS,
  formatQuietHoursString,
  getNotificationChannelCapabilities,
  inspectAccountAuthCapabilities,
  isTimeWithinQuietHours,
  MAUKALOOP_LOCAL_STORAGE_KEYS,
  NOTIFICATION_CHANNEL_CAPABILITIES,
  parseQuietHoursFromProfile,
  validateAccountDeletionConfirmation,
  validateAccountPersonalInfo,
  validatePasswordChangeInput,
  validateQuietHours,
} from '../settings-engine';

function createBaseProfile(
  overrides: Partial<StudentProfile> = {}
): StudentProfile {
  return {
    ...DEFAULT_STUDENT_PROFILE,
    uid: 'user-101',
    displayName: 'Ananya Verma',
    email: 'ananya.verma@iitb.ac.in',
    headline: 'CS Undergrad | Systems & Distributed Computing',
    academicStage: 'Third Year',
    degree: 'B.Tech / B.E.',
    branch: 'Computer Science',
    institution: 'IIT Bombay',
    graduationYear: 2027,
    homeState: 'Maharashtra',
    academicScore: '9.4 CGPA',
    incomeBracketEligibility: 'Below ₹5 LPA',
    genderEligibility: 'Women / Non-binary',
    ageRangeEligibility: '18–22 years',
    nationalityEligibility: 'Indian Citizen',
    skills: ['TypeScript', 'Rust', 'Distributed Systems'],
    experienceSummary: 'Summer Research Intern at Systems Lab.',
    certifications: ['AWS Certified Cloud Practitioner'],
    academicAchievements: 'ICPC Regionalist 2025',
    portfolioUrl: 'https://ananya.dev',
    githubUrl: 'https://github.com/ananyaverma',
    linkedInUrl: 'https://linkedin.com/in/ananyaverma',
    careerGoals: 'Research internship in distributed systems.',
    ...overrides,
  };
}

const SAMPLE_APPLICATIONS: TrackedApplication[] = [
  {
    id: 'user-101_opp-1',
    userId: 'user-101',
    opportunityId: 'opp-1',
    opportunityTitle: 'Google STEP Internship India 2027',
    organization: 'Google India',
    category: 'Internships',
    stage: 'Shortlisted',
    deadline: '2026-11-20',
    officialUrl: 'https://buildyourfuture.withgoogle.com',
    notes: 'Private referral note: spoke with campus recruiter.',
    updatedAt: '2026-11-01',
    isSavedBookmark: true,
    appliedDate: '2026-10-25',
    nextFollowUpDate: '2026-11-10',
  },
  {
    id: 'other-user_opp-2',
    userId: 'other-user-999',
    opportunityId: 'opp-2',
    opportunityTitle: 'Other User Secret Application',
    organization: 'Stealth Corp',
    category: 'Hackathons',
    stage: 'Applied',
    deadline: '2026-12-01',
    officialUrl: 'https://example.com',
    notes: 'Should never leak into user-101 export',
    updatedAt: '2026-11-01',
  },
];

const SAMPLE_REMINDERS: PersonalReminder[] = [
  {
    id: 'rem-101',
    userId: 'user-101',
    opportunityId: 'opp-1',
    opportunityTitle: 'Google STEP Internship India 2027',
    organization: 'Google India',
    reminderType: 'Assessment Prep',
    title: 'Revise graphs and DP before STEP round',
    reminderDate: '2026-11-08',
    reminderTime: '19:00',
    description: 'Private study plan note',
    completed: false,
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-01T10:00:00.000Z',
  },
  {
    id: 'rem-999',
    userId: 'other-user-999',
    opportunityId: 'opp-2',
    opportunityTitle: 'Other User Reminder',
    organization: 'Stealth Corp',
    reminderType: 'Custom Reminder',
    title: 'Other user private reminder',
    reminderDate: '2026-11-09',
    completed: false,
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-01T10:00:00.000Z',
  },
];

describe('Settings Engine — 1. Account Capabilities & Non-Destructive Profile Updates', () => {
  it('accurately distinguishes Guest vs Registered Google vs Email/Password capabilities', () => {
    const guestCap = inspectAccountAuthCapabilities(null);
    expect(guestCap.accountType).toBe('guest');
    expect(guestCap.canChangePasswordInApp).toBe(false);

    const googleOnlyCap = inspectAccountAuthCapabilities({
      uid: 'u1',
      email: 'student@iitb.ac.in',
      displayName: 'Ananya',
      photoURL: null,
      emailVerified: true,
      providerIds: ['google.com'],
      isAnonymous: false,
    });
    expect(googleOnlyCap.accountType).toBe('registered');
    expect(googleOnlyCap.hasGoogleProvider).toBe(true);
    expect(googleOnlyCap.hasPasswordProvider).toBe(false);
    expect(googleOnlyCap.canChangePasswordInApp).toBe(false);

    const passwordCap = inspectAccountAuthCapabilities({
      uid: 'u2',
      email: 'student@nitk.edu.in',
      displayName: 'Rohan',
      photoURL: null,
      emailVerified: false,
      providerIds: ['password'],
      isAnonymous: false,
    });
    expect(passwordCap.hasPasswordProvider).toBe(true);
    expect(passwordCap.canChangePasswordInApp).toBe(true);
    expect(passwordCap.canSendPasswordReset).toBe(true);
    expect(passwordCap.canResendVerificationEmail).toBe(true);
  });

  it('validates personal & academic info and blocks invalid URLs or graduation years', () => {
    const invalid = validateAccountPersonalInfo({
      displayName: 'A',
      headline: 'x'.repeat(145),
      institution: 'IIT Bombay',
      degree: 'B.Tech / B.E.',
      branch: 'CS',
      graduationYear: 2045,
      homeState: 'Maharashtra',
      portfolioUrl: 'ftp://bad-url',
      githubUrl: 'not-a-url',
      linkedInUrl: 'https://linkedin.com/in/valid',
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.errors.displayName).toBeDefined();
    expect(invalid.errors.headline).toBeDefined();
    expect(invalid.errors.graduationYear).toBeDefined();
    expect(invalid.errors.portfolioUrl).toBeDefined();
    expect(invalid.errors.githubUrl).toBeDefined();
    expect(invalid.errors.linkedInUrl).toBeUndefined();
  });

  it('applies account personal info updates without overwriting existing Passport fields with blanks', () => {
    const existing = createBaseProfile({
      academicScore: '9.4 CGPA',
      skills: ['TypeScript', 'Rust'],
      portfolioUrl: 'https://ananya.dev',
      githubUrl: 'https://github.com/ananyaverma',
    });

    const updated = applyAccountPersonalInfoUpdate(existing, {
      displayName: 'Ananya V.',
      headline: 'Systems & Compilers Researcher',
      institution: '', // blank input must not wipe existing 'IIT Bombay'
      degree: 'B.Tech / B.E.',
      branch: '', // blank input must not wipe 'Computer Science'
      graduationYear: 2027,
      homeState: 'Karnataka',
      portfolioUrl: undefined, // undefined preserves existing portfolioUrl
      githubUrl: 'https://github.com/ananyav-new',
    });

    expect(updated.displayName).toBe('Ananya V.');
    expect(updated.headline).toBe('Systems & Compilers Researcher');
    expect(updated.institution).toBe('IIT Bombay');
    expect(updated.branch).toBe('Computer Science');
    expect(updated.homeState).toBe('Karnataka');
    expect(updated.portfolioUrl).toBe('https://ananya.dev');
    expect(updated.githubUrl).toBe('https://github.com/ananyav-new');
    // Unrelated Opportunity Passport fields remain untouched
    expect(updated.academicScore).toBe('9.4 CGPA');
    expect(updated.skills).toEqual(['TypeScript', 'Rust']);
  });
});

describe('Settings Engine — 2. Profile Visibility & Strict Public Privacy Filtering', () => {
  it('defaults to Private profile visibility and exposes zero fields when private', () => {
    const profile = createBaseProfile({
      profileVisibility: 'private',
    });
    const publicRep = buildSafePublicProfileRepresentation(profile);
    expect(publicRep.isPublic).toBe(false);
    expect(publicRep.visibilityMode).toBe('private');
    expect(publicRep.displayName).toBeUndefined();
    expect(publicRep.educationSummary).toBeUndefined();
  });

  it('respects field-level toggles in Public Showcase Preview and never leaks sensitive Passport or Tracker data', () => {
    const profile = createBaseProfile({
      profileVisibility: 'public_preview',
      publicProfileFields: {
        ...DEFAULT_PUBLIC_PROFILE_FIELDS,
        showEducation: true,
        showSkills: true,
        showProjectsAndExperience: false, // explicitly hidden
        showProfessionalLinks: true,
      },
    });

    const publicRep = buildSafePublicProfileRepresentation(profile);
    expect(publicRep.isPublic).toBe(true);
    expect(publicRep.displayName).toBe('Ananya Verma');
    expect(publicRep.educationSummary?.institution).toBe('IIT Bombay');
    expect(publicRep.skills).toEqual([
      'TypeScript',
      'Rust',
      'Distributed Systems',
    ]);
    // Explicitly toggled off field is omitted
    expect(publicRep.experienceSummary).toBeUndefined();

    // Verify sensitive Opportunity Passport, auth, and tracker fields are NEVER present in serialized output
    const serialized = JSON.stringify(publicRep);
    expect(serialized).not.toContain('ananya.verma@iitb.ac.in');
    expect(serialized).not.toContain('user-101');
    expect(serialized).not.toContain('9.4 CGPA');
    expect(serialized).not.toContain('Below ₹5 LPA');
    expect(serialized).not.toContain('Women / Non-binary');
    expect(serialized).not.toContain('Indian Citizen');
  });
});

describe('Settings Engine — 3. Notification Channels & Overnight Quiet Hours', () => {
  it('reports honest channel capabilities for supported low-cost channels (in_app, browser_web, email) and decommissions SMS/WhatsApp', () => {
    const inApp = NOTIFICATION_CHANNEL_CAPABILITIES.find(
      (c) => c.id === 'in_app'
    );
    const browser = NOTIFICATION_CHANNEL_CAPABILITIES.find(
      (c) => c.id === 'browser_web'
    );
    const email = NOTIFICATION_CHANNEL_CAPABILITIES.find(
      (c) => c.id === 'email'
    );
    const sms = (NOTIFICATION_CHANNEL_CAPABILITIES as Array<{ id: string }>).find(
      (c) => c.id === 'sms'
    );
    const whatsapp = (NOTIFICATION_CHANNEL_CAPABILITIES as Array<{ id: string }>).find(
      (c) => c.id === 'whatsapp'
    );

    expect(inApp?.status).toBe('active');
    expect(browser?.status).toBe('not_configured');
    expect(email?.status).toBe('not_configured');
    expect(sms).toBeUndefined();
    expect(whatsapp).toBeUndefined();

    const configured = getNotificationChannelCapabilities({
      webPushConfigured: true,
      emailConfigured: true,
    });
    expect(configured.find((c) => c.id === 'browser_web')?.status).toBe(
      'opt_in_supported'
    );
    expect(configured.find((c) => c.id === 'email')?.status).toBe('active');
  });

  it('validates Quiet Hours and accurately evaluates overnight and daytime windows', () => {
    const invalidSame = validateQuietHours('22:00', '22:00');
    expect(invalidSame.valid).toBe(false);

    const validOvernight = validateQuietHours('22:00', '07:00');
    expect(validOvernight.valid).toBe(true);
    expect(validOvernight.isOvernight).toBe(true);

    // Overnight window: 22:00 -> 07:00
    expect(isTimeWithinQuietHours('23:15', '22:00', '07:00', true)).toBe(true);
    expect(isTimeWithinQuietHours('02:30', '22:00', '07:00', true)).toBe(true);
    expect(isTimeWithinQuietHours('06:59', '22:00', '07:00', true)).toBe(true);
    expect(isTimeWithinQuietHours('07:00', '22:00', '07:00', true)).toBe(false);
    expect(isTimeWithinQuietHours('14:00', '22:00', '07:00', true)).toBe(false);

    // Disabled quiet hours never suppress alerts
    expect(isTimeWithinQuietHours('23:15', '22:00', '07:00', false)).toBe(
      false
    );
  });

  it('parses and formats quiet hours strings losslessly', () => {
    const formatted = formatQuietHoursString(true, '22:30', '07:15');
    expect(formatted).toBe('22:30 - 07:15 IST');

    const parsed = parseQuietHoursFromProfile({
      ...DEFAULT_STUDENT_PROFILE,
      quietHours: formatted,
    });
    expect(parsed.enabled).toBe(true);
    expect(parsed.startTime).toBe('22:30');
    expect(parsed.endTime).toBe('07:15');
  });
});

describe('Settings Engine — 4. Security & Password Validation', () => {
  it('enforces current password, minimum length, confirmation match, and change-from-current', () => {
    expect(
      validatePasswordChangeInput({
        currentPassword: '',
        newPassword: 'NewPass123!',
        confirmPassword: 'NewPass123!',
      }).valid
    ).toBe(false);
    expect(
      validatePasswordChangeInput({
        currentPassword: 'OldPass123',
        newPassword: 'short',
        confirmPassword: 'short',
      }).valid
    ).toBe(false);
    expect(
      validatePasswordChangeInput({
        currentPassword: 'OldPass123',
        newPassword: 'NewPass123!',
        confirmPassword: 'Mismatch123!',
      }).valid
    ).toBe(false);
    expect(
      validatePasswordChangeInput({
        currentPassword: 'SamePass123',
        newPassword: 'SamePass123',
        confirmPassword: 'SamePass123',
      }).valid
    ).toBe(false);
    expect(
      validatePasswordChangeInput({
        currentPassword: 'OldPass123',
        newPassword: 'StrongNewPass99!',
        confirmPassword: 'StrongNewPass99!',
      }).valid
    ).toBe(true);
  });
});

describe('Settings Engine — 5. Data Export, Local Wipe & Account Deletion Validation', () => {
  it('exports structured JSON and CSV containing only the active user data and zero tokens/secrets', () => {
    const profile = createBaseProfile({
      notificationCategories: DEFAULT_NOTIFICATION_CATEGORIES,
    });
    const exportPayload = buildUserDataExportPayload({
      profile,
      applications: SAMPLE_APPLICATIONS,
      reminders: SAMPLE_REMINDERS,
      authenticatedUser: {
        uid: 'user-101',
        email: 'ananya.verma@iitb.ac.in',
        displayName: 'Ananya Verma',
        photoURL: null,
        emailVerified: true,
        providerIds: ['google.com'],
        isAnonymous: false,
      },
      theme: 'light',
      browserNotificationsEnabled: true,
      nowIso: '2026-11-03T12:00:00.000Z',
    });

    expect(exportPayload.bundle.schemaVersion).toBe('maukaloop-export-v1');
    expect(exportPayload.bundle.savedOpportunities.length).toBe(1);
    expect(exportPayload.bundle.applicationTrackerRecords.length).toBe(1);
    expect(exportPayload.bundle.personalReminders.length).toBe(1);
    // Other user's data is strictly excluded
    expect(exportPayload.jsonString).not.toContain('other-user-999');
    expect(exportPayload.jsonString).not.toContain('Stealth Corp');
    expect(exportPayload.jsonString).not.toContain('idToken');
    expect(exportPayload.jsonString).not.toContain('refreshToken');

    const csv = buildApplicationsAndRemindersCsvExport({
      applications: SAMPLE_APPLICATIONS,
      reminders: SAMPLE_REMINDERS,
      authenticatedUid: 'user-101',
      nowIso: '2026-11-03T12:00:00.000Z',
    });
    expect(csv.csvString).toContain('Google STEP Internship India 2027');
    expect(csv.csvString).toContain('Revise graphs and DP before STEP round');
    expect(csv.csvString).not.toContain('Stealth Corp');
  });

  it('clears only MaukaLoop localStorage keys without touching unrelated origin keys', () => {
    const store = new Map<string, string>([
      ['maukaloop_v2_guest_profile', '{"displayName":"Test"}'],
      ['maukaloop_v2_reminders', '[]'],
      ['unrelated_third_party_key', 'keep-me'],
    ]);
    const mockStorage = {
      removeItem: (key: string) => {
        store.delete(key);
      },
    };

    const outcome = clearMaukaLoopLocalData(mockStorage);
    expect(outcome.clearedKeys.length).toBe(MAUKALOOP_LOCAL_STORAGE_KEYS.length);
    expect(store.has('maukaloop_v2_guest_profile')).toBe(false);
    expect(store.has('maukaloop_v2_reminders')).toBe(false);
    expect(store.get('unrelated_third_party_key')).toBe('keep-me');
  });

  it('requires exact DELETE MY ACCOUNT phrase and irreversible checkbox for account deletion', () => {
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
  });
});
