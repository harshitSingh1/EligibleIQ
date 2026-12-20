'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  User as UserIcon,
  Shield,
  Bell,
  Sliders,
  Lock,
  Database,
  CheckCircle2,
  AlertTriangle,
  Download,
  Trash2,
  LogOut,
  ExternalLink,
  Eye,
  EyeOff,
  Sun,
  Moon,
  Mail,
  KeyRound,
  RefreshCw,
  FileJson,
  FileSpreadsheet,
  Sparkles,
  Check,
  BellRing,
  BellOff,
  PauseCircle,
  Globe,
  Compass,
  ChevronDown,
} from 'lucide-react';
import {
  User,
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  sendPasswordResetEmail,
  sendEmailVerification,
} from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import { auth } from '@/lib/firebase';
import {
  StudentProfile,
  TrackedApplication,
  OPPORTUNITY_CATEGORIES,
  DEGREE_OPTIONS,
  OpportunityCategory,
  WorkMode,
} from '@/lib/opportunities-data';
import { PersonalReminder } from '@/lib/tracker/tracker-calendar-engine';
import { AuthenticatedUserSummary } from '@/lib/auth/auth-types';
import {
  PassportSectionId,
  calculatePassportCompleteness,
  INDIAN_LOCATION_OPTIONS,
} from '@/lib/passport/passport-engine';
import {
  AppTheme,
  getStoredThemePreference,
  setThemePreference,
} from '@/lib/theme/theme-manager';
import {
  SettingsSectionId,
  SETTINGS_SECTIONS,
  inspectAccountAuthCapabilities,
  validateAccountPersonalInfo,
  applyAccountPersonalInfoUpdate,
  NOTIFICATION_CHANNEL_CAPABILITIES,
  isClientWebPushConfigured,
  DEFAULT_NOTIFICATION_CATEGORIES,
  NOTIFICATION_CATEGORY_META,
  NotificationCategoryPreferences,
  DIGEST_FREQUENCY_OPTIONS,
  parseQuietHoursFromProfile,
  validateQuietHours,
  formatQuietHoursString,
  DEFAULT_PUBLIC_PROFILE_FIELDS,
  PublicProfileFieldVisibility,
  buildSafePublicProfileRepresentation,
  validatePasswordChangeInput,
  DATA_SYNC_TRANSPARENCY_MATRIX,
  MAUKALOOP_LOCAL_STORAGE_KEYS,
  buildUserDataExportPayload,
  buildApplicationsAndRemindersCsvExport,
  ACCOUNT_DELETION_CONFIRMATION_PHRASE,
  validateAccountDeletionConfirmation,
} from '@/lib/settings/settings-engine';
import {
  Button,
  AccessibleModal,
  FormField,
  TextInput,
  SelectInput,
} from '@/components/ui/design-system';
import { SettingsControlArtwork } from '@/components/D04Illustrations';
import workspaceStyles from './StudentWorkspaceD04.module.css';

export interface SettingsWorkspaceProps {
  user: User | null;
  db: Firestore | null;
  authenticatedUserSummary: AuthenticatedUserSummary | null;
  profile: StudentProfile;
  applications: TrackedApplication[];
  reminders: PersonalReminder[];
  isSavingProfile?: boolean;
  initialSection?: SettingsSectionId;
  browserNotificationsEnabled: boolean;
  browserNotificationPermission: NotificationPermission | 'unsupported';
  onRequestBrowserNotifications: () => Promise<void> | void;
  onDisableBrowserNotifications: () => void;
  onPauseBrowserNotifications?: () => void;
  onSaveProfile: (updatedProfile: StudentProfile) => Promise<void> | void;
  onClearLocalData: () => void;
  onAccountDeleted: () => Promise<void> | void;
  onSignOut: () => Promise<void> | void;
  onOpenSignIn: (mode?: 'login' | 'signup') => void;
  onOpenPassport: (section?: PassportSectionId) => void;
  onShowToast: (msg: string) => void;
}

const INDIAN_STATES_AND_REGIONS = [
  'Not specified',
  'Andhra Pradesh',
  'Assam',
  'Bihar',
  'Chandigarh',
  'Chhattisgarh',
  'Delhi NCR',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jammu & Kashmir',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Madhya Pradesh',
  'Maharashtra',
  'Odisha',
  'Punjab',
  'Rajasthan',
  'Tamil Nadu',
  'Telangana',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
];

const SECTION_ICONS: Record<SettingsSectionId, React.ReactNode> = {
  account: <UserIcon className="w-4 h-4 shrink-0" aria-hidden="true" />,
  profile_visibility: <Eye className="w-4 h-4 shrink-0" aria-hidden="true" />,
  notifications: <Bell className="w-4 h-4 shrink-0" aria-hidden="true" />,
  preferences: <Sliders className="w-4 h-4 shrink-0" aria-hidden="true" />,
  security: <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />,
  privacy_data: <Database className="w-4 h-4 shrink-0" aria-hidden="true" />,
};

export function SettingsWorkspace({
  user,
  authenticatedUserSummary,
  profile,
  applications,
  reminders,
  isSavingProfile = false,
  initialSection = 'account',
  browserNotificationsEnabled,
  browserNotificationPermission,
  onRequestBrowserNotifications,
  onDisableBrowserNotifications,
  onPauseBrowserNotifications,
  onSaveProfile,
  onClearLocalData,
  onAccountDeleted,
  onSignOut,
  onOpenSignIn,
  onOpenPassport,
  onShowToast,
}: SettingsWorkspaceProps) {
  const [activeSection, setActiveSection] =
    useState<SettingsSectionId>(initialSection);

  // Sync theme state with document and ThemeToggle
  const [currentTheme, setCurrentTheme] = useState<AppTheme>('light');
  useEffect(() => {
    queueMicrotask(() => {
      setCurrentTheme(getStoredThemePreference());
    });
    if (typeof document === 'undefined') return;
    const observer = new MutationObserver(() => {
      const attr = document.documentElement.getAttribute('data-theme');
      if (attr === 'dark' || attr === 'light') {
        setCurrentTheme(attr);
      }
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    });
    return () => observer.disconnect();
  }, []);

  // 1. Account & Personal Info Draft State
  const [accountDraft, setAccountDraft] = useState({
    displayName: profile.displayName || '',
    headline: profile.headline || '',
    institution: profile.institution || '',
    degree: profile.degree || 'B.Tech / B.E.',
    branch: profile.branch || '',
    graduationYear: String(profile.graduationYear || 2027),
    homeState: profile.homeState || 'Not specified',
    portfolioUrl: profile.portfolioUrl || '',
    githubUrl: profile.githubUrl || '',
    linkedInUrl: profile.linkedInUrl || '',
  });
  const [accountErrors, setAccountErrors] = useState<Record<string, string>>(
    {}
  );
  const [accountSavedBanner, setAccountSavedBanner] = useState<string | null>(
    null
  );

  const hasUnsavedAccountChanges = useMemo(() => {
    return (
      accountDraft.displayName.trim() !== (profile.displayName || '').trim() ||
      accountDraft.headline.trim() !== (profile.headline || '').trim() ||
      accountDraft.institution.trim() !== (profile.institution || '').trim() ||
      accountDraft.degree.trim() !== (profile.degree || '').trim() ||
      accountDraft.branch.trim() !== (profile.branch || '').trim() ||
      Number(accountDraft.graduationYear) !== Number(profile.graduationYear) ||
      accountDraft.homeState !== (profile.homeState || 'Not specified') ||
      accountDraft.portfolioUrl.trim() !== (profile.portfolioUrl || '').trim() ||
      accountDraft.githubUrl.trim() !== (profile.githubUrl || '').trim() ||
      accountDraft.linkedInUrl.trim() !== (profile.linkedInUrl || '').trim()
    );
  }, [accountDraft, profile]);

  // 2. Quiet Hours State
  const parsedQuietHours = useMemo(
    () => parseQuietHoursFromProfile(profile),
    [profile]
  );
  const [quietEnabled, setQuietEnabled] = useState<boolean>(
    parsedQuietHours.enabled
  );
  const [quietStart, setQuietStart] = useState<string>(
    parsedQuietHours.startTime
  );
  const [quietEnd, setQuietEnd] = useState<string>(parsedQuietHours.endTime);
  const [quietError, setQuietError] = useState<string | null>(null);

  // 3. Security & Password State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [passwordErrors, setPasswordErrors] = useState<Record<string, string>>(
    {}
  );
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [isSendingReset, setIsSendingReset] = useState(false);
  const [isSendingVerification, setIsSendingVerification] = useState(false);
  const [verificationCooldown, setVerificationCooldown] = useState(0);

  useEffect(() => {
    if (verificationCooldown <= 0) return;
    const t = setInterval(() => {
      setVerificationCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [verificationCooldown]);

  // 4. Modals for Destructive / Significant Actions
  const [showClearLocalModal, setShowClearLocalModal] = useState(false);
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);
  const [showUnsavedSignOutModal, setShowUnsavedSignOutModal] = useState(false);
  const [deletePhraseInput, setDeletePhraseInput] = useState('');
  const [deleteConfirmedCheckbox, setDeleteConfirmedCheckbox] = useState(false);
  const [deletePasswordReauth, setDeletePasswordReauth] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [exportStatusBanner, setExportStatusBanner] = useState<string | null>(
    null
  );

  // Derived capabilities and completeness
  const authCapabilities = useMemo(
    () => inspectAccountAuthCapabilities(authenticatedUserSummary),
    [authenticatedUserSummary]
  );

  const passportCompleteness = useMemo(
    () => calculatePassportCompleteness(profile),
    [profile]
  );

  const publicProfilePreview = useMemo(
    () => buildSafePublicProfileRepresentation(profile),
    [profile]
  );

  const activeNotificationCategories: NotificationCategoryPreferences = useMemo(
    () => ({
      ...DEFAULT_NOTIFICATION_CATEGORIES,
      ...(profile.notificationCategories || {}),
    }),
    [profile.notificationCategories]
  );

  const activePublicFields: PublicProfileFieldVisibility = useMemo(
    () => ({
      ...DEFAULT_PUBLIC_PROFILE_FIELDS,
      ...(profile.publicProfileFields || {}),
    }),
    [profile.publicProfileFields]
  );

  const activeSectionMeta = useMemo(
    () =>
      SETTINGS_SECTIONS.find((s) => s.id === activeSection) ||
      SETTINGS_SECTIONS[0],
    [activeSection]
  );

  // Handlers
  const handleSavePersonalInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateAccountPersonalInfo(accountDraft);
    if (!validation.valid) {
      setAccountErrors(validation.errors);
      return;
    }
    setAccountErrors({});
    const nextProfile = applyAccountPersonalInfoUpdate(profile, accountDraft);
    await onSaveProfile(nextProfile);
    setAccountSavedBanner(
      'Personal information saved and synchronized with your Opportunity Passport.'
    );
    setTimeout(() => setAccountSavedBanner(null), 5000);
  };

  const handleToggleNotificationCategory = async (
    key: keyof NotificationCategoryPreferences
  ) => {
    const nextCategories: NotificationCategoryPreferences = {
      ...activeNotificationCategories,
      [key]: !activeNotificationCategories[key],
    };
    await onSaveProfile({
      ...profile,
      notificationCategories: nextCategories,
    });
  };

  const handleSaveQuietHours = async (e: React.FormEvent) => {
    e.preventDefault();
    if (quietEnabled) {
      const validation = validateQuietHours(quietStart, quietEnd);
      if (!validation.valid) {
        setQuietError(validation.error || 'Invalid Quiet Hours window.');
        return;
      }
    }
    setQuietError(null);
    const formatted = formatQuietHoursString(
      quietEnabled,
      quietStart,
      quietEnd,
      profile.timezone || 'IST'
    );
    await onSaveProfile({
      ...profile,
      quietHoursEnabled: quietEnabled,
      quietHoursStart: quietStart,
      quietHoursEnd: quietEnd,
      quietHours: formatted,
    });
    onShowToast(
      quietEnabled
        ? `Quiet Hours saved (${formatted}).`
        : 'Quiet Hours disabled.'
    );
  };

  const handleSendTestBrowserNotification = () => {
    if (typeof window === 'undefined' || typeof Notification === 'undefined') {
      onShowToast('Browser notifications are not supported in this browser.');
      return;
    }
    if (Notification.permission !== 'granted') {
      onShowToast(
        'Please enable browser notification permission first before sending a test.'
      );
      return;
    }
    try {
      new Notification('EligibleIQ: Test Browser Alert', {
        body: 'Test notification only: Your browser alerts are working while EligibleIQ is open. No tracker records were modified.',
      });
      onShowToast('Test browser notification sent.');
    } catch {
      onShowToast(
        'Test notification verified (in-app fallback used in this preview environment).'
      );
    }
  };

  const handleSetVisibilityMode = async (
    mode: 'private' | 'public_preview'
  ) => {
    await onSaveProfile({
      ...profile,
      profileVisibility: mode,
      publicProfileFields: activePublicFields,
    });
    onShowToast(
      mode === 'private'
        ? 'Student Profile set to Private.'
        : 'Public Profile Preview enabled.'
    );
  };

  const handleTogglePublicField = async (
    fieldKey: keyof PublicProfileFieldVisibility
  ) => {
    const nextFlags: PublicProfileFieldVisibility = {
      ...activePublicFields,
      [fieldKey]: !activePublicFields[fieldKey],
    };
    await onSaveProfile({
      ...profile,
      publicProfileFields: nextFlags,
    });
  };

  const handleThemeSelection = (nextTheme: AppTheme) => {
    setThemePreference(nextTheme);
    setCurrentTheme(nextTheme);
    onShowToast(
      nextTheme === 'light'
        ? 'Switched to Light Mode (Default).'
        : 'Switched to Dark Mode.'
    );
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordFeedback(null);
    const validation = validatePasswordChangeInput({
      currentPassword,
      newPassword,
      confirmPassword,
    });
    if (!validation.valid) {
      setPasswordErrors(validation.errors);
      return;
    }
    setPasswordErrors({});

    if (!user || !user.email) {
      setPasswordFeedback({
        type: 'error',
        message: 'You must be signed in with an email/password account.',
      });
      return;
    }

    setIsUpdatingPassword(true);
    try {
      const credential = EmailAuthProvider.credential(
        user.email,
        currentPassword
      );
      await reauthenticateWithCredential(user, credential);
      await updatePassword(user, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordFeedback({
        type: 'success',
        message: 'Your password has been updated.',
      });
      onShowToast('Password updated.');
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      const msg =
        code === 'auth/wrong-password' || code === 'auth/invalid-credential'
          ? 'The current password you entered is incorrect.'
          : code === 'auth/weak-password'
            ? 'Please choose a stronger password (at least 8 characters).'
            : code === 'auth/too-many-requests'
              ? 'Too many attempts. Please wait a few minutes and try again.'
              : 'Could not update password. Please verify your current password and try again.';
      setPasswordFeedback({
        type: 'error',
        message: msg,
      });
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  const handleSendPasswordReset = async () => {
    if (!user?.email) {
      setPasswordFeedback({
        type: 'error',
        message: 'A signed-in account email is required to send password reset instructions.',
      });
      return;
    }
    if (!auth) {
      const msg = 'Password reset is not configured in this environment.';
      setPasswordFeedback({
        type: 'error',
        message: msg,
      });
      onShowToast(msg);
      return;
    }
    setIsSendingReset(true);
    setPasswordFeedback(null);
    try {
      await sendPasswordResetEmail(auth, user.email);
      setPasswordFeedback({
        type: 'success',
        message: `Password reset instructions sent to ${user.email}.`,
      });
      onShowToast(`Password reset email sent to ${user.email}.`);
    } catch {
      setPasswordFeedback({
        type: 'error',
        message:
          'Could not send password reset email right now. Please try again shortly.',
      });
    } finally {
      setIsSendingReset(false);
    }
  };

  const handleResendVerificationEmail = async () => {
    if (!user || user.emailVerified || verificationCooldown > 0) return;
    setIsSendingVerification(true);
    try {
      await sendEmailVerification(user);
      setVerificationCooldown(60);
      onShowToast(`Verification email sent to ${user.email}.`);
    } catch {
      onShowToast(
        'Could not send verification email right now. Please wait a moment and retry.'
      );
    } finally {
      setIsSendingVerification(false);
    }
  };

  const handleExportJson = () => {
    try {
      const { filename, jsonString } = buildUserDataExportPayload({
        profile,
        applications,
        reminders,
        authenticatedUser: authenticatedUserSummary,
        theme: currentTheme,
        browserNotificationsEnabled,
      });
      if (typeof window !== 'undefined') {
        const blob = new Blob([jsonString], {
          type: 'application/json;charset=utf-8',
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      }
      setExportStatusBanner(`Downloaded structured backup: ${filename}`);
      onShowToast(`Exported ${filename}`);
    } catch {
      onShowToast('Failed to generate JSON export. Please try again.');
    }
  };

  const handleExportCsv = () => {
    try {
      const { filename, csvString } = buildApplicationsAndRemindersCsvExport({
        applications,
        reminders,
        authenticatedUid: authenticatedUserSummary?.uid || 'guest',
      });
      if (typeof window !== 'undefined') {
        const blob = new Blob([csvString], {
          type: 'text/csv;charset=utf-8',
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      }
      setExportStatusBanner(`Downloaded CSV table: ${filename}`);
      onShowToast(`Exported ${filename}`);
    } catch {
      onShowToast('Failed to generate CSV export. Please try again.');
    }
  };

  const handleExecuteAccountDeletion = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteError(null);
    const confirmation = validateAccountDeletionConfirmation(deletePhraseInput, deleteConfirmedCheckbox);
    if (!confirmation.valid) {
      setDeleteError(confirmation.error || 'Please confirm account deletion.');
      return;
    }
    if (!user && !authenticatedUserSummary) {
      setDeleteError('No authenticated account is currently signed in.');
      return;
    }
    setIsDeletingAccount(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (user) headers.Authorization = `Bearer ${await user.getIdToken()}`;
      const response = await fetch('/api/v1/users/me/delete', {
        method: 'POST', headers, credentials: 'same-origin', cache: 'no-store',
        body: JSON.stringify({ confirmationText: deletePhraseInput }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.success !== true ||
          payload?.data?.deletionJob?.status !== 'completed' ||
          payload?.data?.firestorePurge?.executed !== true ||
          payload?.data?.providerDeletion?.completed !== true) {
        setDeleteError(payload?.error?.message || 'Account deletion has not been confirmed by the server.');
        return;
      }
      setShowDeleteAccountModal(false);
      await onAccountDeleted();
    } catch {
      setDeleteError('Account deletion could not be confirmed. No client-side removal was attempted.');
    } finally {
      setIsDeletingAccount(false);
    }
  };

  const initials = useMemo(() => {
    const name =
      authenticatedUserSummary?.displayName || profile.displayName || 'Student';
    return (
      name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || '')
        .join('') || 'EQ'
    );
  }, [authenticatedUserSummary?.displayName, profile.displayName]);

  const hasOptionalLinkErrors = Boolean(
    accountErrors.portfolioUrl ||
      accountErrors.githubUrl ||
      accountErrors.linkedInUrl
  );
  const hasPasswordActivity = Boolean(
    passwordFeedback || Object.keys(passwordErrors).length > 0
  );

  return (
    <div className="support-workspace space-y-8" data-testid="settings-workspace">
      {/* Top Page Header with Dimensional Control Illustration */}
      <header className="support-page-heading flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6">
        <div className="space-y-2.5 max-w-2xl">
          <div className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--sw-accent)]">
            Workspace settings
          </div>
          <h1 className="font-display font-extrabold text-3xl sm:text-5xl text-[var(--sw-ink)] tracking-tight leading-[1.06]">
            Settings &amp;{' '}
            <em
              className="font-normal italic text-[var(--sw-accent)]"
              style={{ fontFamily: 'var(--eiq-serif)' }}
            >
              control.
            </em>
          </h1>
          <p className="text-sm sm:text-base text-[var(--sw-muted)] leading-relaxed">
            Your account, appearance, alerts, and data ownership - organized clearly with advanced options tucked away until you need them.
          </p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1 text-xs text-[var(--sw-muted)]">
            <span className="font-semibold text-[var(--sw-ink)]">
              {authCapabilities.accountType === 'registered'
                ? 'Registered account'
                : 'Guest session'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {authCapabilities.primaryEmail || 'Local browser workspace'}
            </span>
            {hasUnsavedAccountChanges && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[var(--sw-amber)]">
                  Unsaved account edits
                </span>
              </>
            )}
          </div>
        </div>

        <div className={`${workspaceStyles.settingsArtCard} hidden md:flex items-center gap-4 shrink-0`}>
          <div className="w-28 lg:w-32 shrink-0">
            <SettingsControlArtwork />
          </div>
          <div className="space-y-1 pr-2">
            <div className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--sw-accent)]">
              Passport readiness
            </div>
            <div className="font-display font-extrabold text-2xl text-[var(--sw-ink)] tabular-nums">
              {passportCompleteness.overallPercentage}%
            </div>
            <button
              type="button"
              onClick={() => onOpenPassport()}
              className="text-xs font-semibold text-[var(--sw-accent)] hover:underline cursor-pointer"
            >
              Open Opportunity Passport &rarr;
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Horizontal Section Switcher */}
      <nav
        aria-label="Settings sections mobile navigation"
        className="support-mobile-nav lg:hidden flex items-center gap-2 overflow-x-auto py-2.5 px-1 max-w-full"
        onKeyDown={(e) => {
          const idx = SETTINGS_SECTIONS.findIndex((s) => s.id === activeSection);
          if (idx < 0) return;
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            setActiveSection(
              SETTINGS_SECTIONS[(idx + 1) % SETTINGS_SECTIONS.length].id
            );
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            setActiveSection(
              SETTINGS_SECTIONS[
                (idx - 1 + SETTINGS_SECTIONS.length) % SETTINGS_SECTIONS.length
              ].id
            );
          }
        }}
      >
        {SETTINGS_SECTIONS.map((sec) => {
          const active = activeSection === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => setActiveSection(sec.id)}
              aria-current={active ? 'page' : undefined}
              data-testid={`settings-mobile-nav-${sec.id}`}
              className={`px-3.5 py-2 min-h-[44px] rounded-xl text-sm font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-2 border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sw-accent)] ${
                active
                  ? 'bg-[var(--sw-action)] text-white border-[var(--sw-action)]'
                  : 'bg-[var(--sw-surface)] text-[var(--sw-muted)] border-[var(--sw-border)] hover:text-[var(--sw-ink)]'
              }`}
            >
              {SECTION_ICONS[sec.id]}
              <span>{sec.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Main 2-Column Settings Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Desktop Left Sidebar */}
        <aside
          aria-label="Settings sections"
          className="support-sidebar hidden lg:block lg:col-span-3 space-y-1.5 sticky top-20"
          onKeyDown={(e) => {
            const idx = SETTINGS_SECTIONS.findIndex((s) => s.id === activeSection);
            if (idx < 0) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActiveSection(
                SETTINGS_SECTIONS[(idx + 1) % SETTINGS_SECTIONS.length].id
              );
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveSection(
                SETTINGS_SECTIONS[
                  (idx - 1 + SETTINGS_SECTIONS.length) % SETTINGS_SECTIONS.length
                ].id
              );
            }
          }}
        >
          {SETTINGS_SECTIONS.map((sec) => {
            const active = activeSection === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveSection(sec.id)}
                aria-current={active ? 'page' : undefined}
                data-testid={`settings-nav-${sec.id}`}
                className={`w-full text-left px-4 py-3 min-h-[46px] rounded-xl text-sm font-semibold transition-all flex items-center justify-between gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sw-accent)] ${
                  active
                    ? 'bg-[var(--sw-action)] text-white'
                    : 'text-[var(--sw-muted)] hover:text-[var(--sw-ink)] hover:bg-[var(--sw-soft)]'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  {SECTION_ICONS[sec.id]}
                  <span>{sec.label}</span>
                </span>
                {sec.id === 'account' && hasUnsavedAccountChanges && (
                  <span
                    className={`text-xs font-semibold ${
                      active ? 'text-white/90' : 'text-[var(--sw-amber)]'
                    }`}
                  >
                    Unsaved
                  </span>
                )}
              </button>
            );
          })}

          <div className="pt-4 mt-4 border-t border-[var(--sw-border)] px-3 space-y-2.5">
            <div className="text-xs font-medium text-[var(--sw-muted)]">
              Passport Completeness
            </div>
            <div className="flex items-center justify-between text-xs font-mono font-bold text-[var(--sw-ink)] tabular-nums">
              <span>{passportCompleteness.overallPercentage}%</span>
              <button
                type="button"
                onClick={() => onOpenPassport()}
                className="text-[var(--sw-accent)] hover:underline font-sans font-semibold cursor-pointer"
              >
                Edit Passport
              </button>
            </div>
            <div className="w-full h-2 rounded-full bg-[var(--sw-soft)] overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#643CFF] to-[#4263FF]"
                style={{ width: `${passportCompleteness.overallPercentage}%` }}
              />
            </div>
          </div>
        </aside>

        {/* Main Section Content */}
        <div className="lg:col-span-9 space-y-6 min-w-0">
          <div className="space-y-1 pb-2 border-b border-[var(--sw-border)]">
            <h2 className="font-display font-bold text-2xl text-[var(--sw-ink)] tracking-tight">
              {activeSectionMeta.title}
            </h2>
            <p className="text-sm text-[var(--sw-muted)] leading-relaxed">
              {activeSectionMeta.description}
            </p>
          </div>

          {/* SECTION 1: ACCOUNT */}
          {activeSection === 'account' && (
            <div className="space-y-6">
              <div className="support-surface p-6 sm:p-7 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[var(--sw-border)]">
                  <div className="flex items-center gap-4 min-w-0">
                    <div
                      className="w-14 h-14 rounded-2xl bg-[var(--sw-action)] text-white flex items-center justify-center font-display font-extrabold text-lg shrink-0 shadow-sm"
                      aria-hidden="true"
                    >
                      {initials}
                    </div>
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                        <h3 className="font-display font-bold text-xl text-[var(--sw-ink)]">
                          {authenticatedUserSummary?.displayName ||
                            profile.displayName ||
                            'EligibleIQ Student'}
                        </h3>
                        <span className="text-xs font-semibold text-[var(--sw-accent)]">
                          {authCapabilities.accountType === 'registered'
                            ? 'Registered Account'
                            : 'Guest Session'}
                        </span>
                      </div>
                      <p className="text-sm text-[var(--sw-muted)] truncate">
                        {authCapabilities.primaryEmail ||
                          'No account email linked (browsing in Guest Mode)'}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--sw-muted)] pt-0.5">
                        <span>
                          Sign-in:{' '}
                          <strong className="text-[var(--sw-ink)] font-semibold">
                            {authCapabilities.providerLabels.join(', ')}
                          </strong>
                        </span>
                        {authCapabilities.accountType === 'registered' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              Email:{' '}
                              <strong
                                className={
                                  authCapabilities.emailVerified
                                    ? 'text-[var(--sw-sky)]'
                                    : 'text-[var(--sw-amber)]'
                                }
                              >
                                {authCapabilities.emailVerified
                                  ? 'Verified'
                                  : 'Pending verification'}
                              </strong>
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onOpenPassport()}
                    >
                      Edit Opportunity Passport ({passportCompleteness.overallPercentage}%)
                    </Button>
                  </div>
                </div>

                {authCapabilities.accountType === 'guest' && (
                  <div className="support-soft-panel p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="font-display font-bold text-base text-[var(--sw-ink)]">
                        Browsing as a Guest
                      </div>
                      <p className="text-sm text-[var(--sw-muted)] leading-relaxed">
                        Your {applications.length} tracked opportunity record(s),{' '}
                        {reminders.length} reminder(s), and Passport live in this browser. Sign in to sync across devices and keep your progress backed up.
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onOpenSignIn('login')}
                      >
                        Sign In
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => onOpenSignIn('signup')}
                      >
                        Create Account
                      </Button>
                    </div>
                  </div>
                )}

                <form
                  onSubmit={handleSavePersonalInfo}
                  className="space-y-5"
                  noValidate
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-display font-bold text-base text-[var(--sw-ink)]">
                      Personal &amp; Academic Identity
                    </h4>
                    <span className="text-xs text-[var(--sw-muted)]">
                      Synced with your Eligibility Passport
                    </span>
                  </div>

                  {accountSavedBanner && (
                    <div
                      role="status"
                      className="rounded-xl p-3.5 text-sm support-status-ok flex items-center gap-2.5"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{accountSavedBanner}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <FormField
                      label="Full Name"
                      required
                      error={accountErrors.displayName}
                    >
                      {(props) => (
                        <TextInput
                          {...props}
                          value={accountDraft.displayName}
                          onChange={(e) =>
                            setAccountDraft({
                              ...accountDraft,
                              displayName: e.target.value,
                            })
                          }
                          placeholder="e.g., Aarav Sharma"
                        />
                      )}
                    </FormField>

                    <FormField
                      label="Professional Headline"
                      error={accountErrors.headline}
                      hint="Shown on your Student Profile preview when enabled."
                    >
                      {(props) => (
                        <TextInput
                          {...props}
                          value={accountDraft.headline}
                          onChange={(e) =>
                            setAccountDraft({
                              ...accountDraft,
                              headline: e.target.value,
                            })
                          }
                          placeholder="e.g., Pre-Final Year CSE Undergraduate · Systems & AI"
                        />
                      )}
                    </FormField>

                    <FormField
                      label="College / University / Institution"
                      error={accountErrors.institution}
                    >
                      {(props) => (
                        <TextInput
                          {...props}
                          value={accountDraft.institution}
                          onChange={(e) =>
                            setAccountDraft({
                              ...accountDraft,
                              institution: e.target.value,
                            })
                          }
                          placeholder="e.g., NIT Tiruchirappalli"
                        />
                      )}
                    </FormField>

                    <FormField label="Course / Degree">
                      {(props) => (
                        <SelectInput
                          {...props}
                          value={accountDraft.degree}
                          onChange={(e) =>
                            setAccountDraft({
                              ...accountDraft,
                              degree: e.target.value,
                            })
                          }
                        >
                          {accountDraft.degree && !DEGREE_OPTIONS.includes(accountDraft.degree) && (
                            <option value={accountDraft.degree} disabled>
                              {accountDraft.degree} (confirm exact qualification)
                            </option>
                          )}
                          {DEGREE_OPTIONS.map((deg) => (
                            <option key={deg} value={deg}>
                              {deg}
                            </option>
                          ))}
                        </SelectInput>
                      )}
                    </FormField>

                    <FormField label="Branch / Specialization">
                      {(props) => (
                        <TextInput
                          {...props}
                          value={accountDraft.branch}
                          onChange={(e) =>
                            setAccountDraft({
                              ...accountDraft,
                              branch: e.target.value,
                            })
                          }
                          placeholder="e.g., Computer Science & Engineering"
                        />
                      )}
                    </FormField>

                    <FormField
                      label="Graduation Year (Batch)"
                      error={accountErrors.graduationYear}
                    >
                      {(props) => (
                        <TextInput
                          {...props}
                          type="number"
                          min={2015}
                          max={2032}
                          mono
                          value={accountDraft.graduationYear}
                          onChange={(e) =>
                            setAccountDraft({
                              ...accountDraft,
                              graduationYear: e.target.value,
                            })
                          }
                        />
                      )}
                    </FormField>

                    <FormField label="Home State / Region (India)">
                      {(props) => (
                        <SelectInput
                          {...props}
                          value={accountDraft.homeState}
                          onChange={(e) =>
                            setAccountDraft({
                              ...accountDraft,
                              homeState: e.target.value,
                            })
                          }
                        >
                          {INDIAN_STATES_AND_REGIONS.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </SelectInput>
                      )}
                    </FormField>
                  </div>

                  <details
                    className="support-disclosure"
                    open={hasOptionalLinkErrors}
                  >
                    <summary>
                      <span>Optional portfolio, GitHub &amp; LinkedIn links</span>
                      <ChevronDown className="w-4 h-4 text-[var(--sw-muted)] shrink-0" />
                    </summary>
                    <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <FormField
                        label="Portfolio Website URL"
                        error={accountErrors.portfolioUrl}
                      >
                        {(props) => (
                          <TextInput
                            {...props}
                            type="url"
                            value={accountDraft.portfolioUrl}
                            onChange={(e) =>
                              setAccountDraft({
                                ...accountDraft,
                                portfolioUrl: e.target.value,
                              })
                            }
                            placeholder="https://yourportfolio.dev"
                          />
                        )}
                      </FormField>

                      <FormField
                        label="GitHub Profile URL"
                        error={accountErrors.githubUrl}
                      >
                        {(props) => (
                          <TextInput
                            {...props}
                            type="url"
                            value={accountDraft.githubUrl}
                            onChange={(e) =>
                              setAccountDraft({
                                ...accountDraft,
                                githubUrl: e.target.value,
                              })
                            }
                            placeholder="https://github.com/username"
                          />
                        )}
                      </FormField>

                      <div className="sm:col-span-2">
                        <FormField
                          label="LinkedIn Profile URL"
                          error={accountErrors.linkedInUrl}
                        >
                          {(props) => (
                            <TextInput
                              {...props}
                              type="url"
                              value={accountDraft.linkedInUrl}
                              onChange={(e) =>
                                setAccountDraft({
                                  ...accountDraft,
                                  linkedInUrl: e.target.value,
                                })
                              }
                              placeholder="https://linkedin.com/in/username"
                            />
                          )}
                        </FormField>
                      </div>
                    </div>
                  </details>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[var(--sw-border)]">
                    <span className="text-xs sm:text-sm text-[var(--sw-muted)]">
                      Need to update exam scores, CGPA, or skills?{' '}
                      <button
                        type="button"
                        onClick={() => onOpenPassport('skills')}
                        className="text-[var(--sw-accent)] hover:underline font-semibold cursor-pointer"
                      >
                        Edit in Opportunity Passport
                      </button>
                    </span>
                    <Button
                      type="submit"
                      variant="primary"
                      size="md"
                      disabled={isSavingProfile}
                    >
                      {isSavingProfile ? 'Saving...' : 'Save Personal Info'}
                    </Button>
                  </div>
                </form>
              </div>

              <details className="support-disclosure">
                <summary>
                  <span className="inline-flex items-center gap-2">
                    <Mail className="w-4 h-4 text-[var(--sw-accent)]" />
                    <span>Email address management</span>
                  </span>
                  <span className="text-xs font-mono text-[var(--sw-muted)] font-normal">
                    {authCapabilities.primaryEmail || 'Guest Session'}
                  </span>
                </summary>
                <div className="p-5 text-sm text-[var(--sw-muted)] leading-relaxed">
                  {authCapabilities.emailChangeExplanation}
                </div>
              </details>
            </div>
          )}

          {/* SECTION 2: PROFILE & VISIBILITY */}
          {activeSection === 'profile_visibility' && (
            <div className="space-y-6">
              <div className="support-surface p-6 sm:p-7 space-y-6">
                <div className="space-y-1.5">
                  <h3 className="font-display font-bold text-lg text-[var(--sw-ink)]">
                    Student Profile Visibility
                  </h3>
                  <p className="text-sm text-[var(--sw-muted)] leading-relaxed">
                    Your <strong>Opportunity Passport</strong> always stays private for eligibility matching. Choose whether your sanitized Student Profile showcase is private or previewable.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <button
                    type="button"
                    onClick={() => handleSetVisibilityMode('private')}
                    className={`text-left p-5 rounded-2xl border transition-all cursor-pointer space-y-2 ${
                      (profile.profileVisibility || 'private') === 'private'
                        ? 'bg-[var(--sw-soft)] border-[var(--sw-accent)]'
                        : 'bg-[var(--sw-bg)] border-[var(--sw-border)] hover:border-[var(--sw-accent)]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-display font-bold text-base text-[var(--sw-ink)] flex items-center gap-2">
                        <EyeOff className="w-4 h-4 text-[var(--sw-accent)]" />
                        <span>Private Profile (Default)</span>
                      </span>
                      {(profile.profileVisibility || 'private') === 'private' && (
                        <Check className="w-4 h-4 text-[var(--sw-accent)]" />
                      )}
                    </div>
                    <p className="text-sm text-[var(--sw-muted)] leading-relaxed">
                      Visible only to you inside your workspace. Nothing is exposed publicly.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSetVisibilityMode('public_preview')}
                    className={`text-left p-5 rounded-2xl border transition-all cursor-pointer space-y-2 ${
                      profile.profileVisibility === 'public_preview'
                        ? 'bg-[var(--sw-soft)] border-[var(--sw-accent)]'
                        : 'bg-[var(--sw-bg)] border-[var(--sw-border)] hover:border-[var(--sw-accent)]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-display font-bold text-base text-[var(--sw-ink)] flex items-center gap-2">
                        <Eye className="w-4 h-4 text-[var(--sw-sky)]" />
                        <span>Public Showcase Preview</span>
                      </span>
                      {profile.profileVisibility === 'public_preview' && (
                        <Check className="w-4 h-4 text-[var(--sw-accent)]" />
                      )}
                    </div>
                    <p className="text-sm text-[var(--sw-muted)] leading-relaxed">
                      Enables a sanitized Student Profile preview using only the fields you explicitly toggle on.
                    </p>
                  </button>
                </div>

                <div className="support-soft-panel p-5 space-y-1.5">
                  <div className="text-sm font-semibold text-[var(--sw-accent)] flex items-center gap-2">
                    <Shield className="w-4 h-4 shrink-0" />
                    <span>Always private - never publicly exposed</span>
                  </div>
                  <p className="text-sm text-[var(--sw-muted)] leading-relaxed">
                    Regardless of visibility mode, EligibleIQ strips and protects your email address, phone number, private application notes, Application Tracker records, saved opportunities, personal reminders, CGPA/percentage, income or demographic fields, and internal account UID.
                  </p>
                </div>
              </div>

              <details
                className="support-disclosure"
                open={profile.profileVisibility === 'public_preview'}
              >
                <summary>
                  <span>Field-level showcase controls &amp; live preview</span>
                  <span className="text-xs font-mono font-normal text-[var(--sw-accent)]">
                    {publicProfilePreview.isPublic ? 'Public Preview Active' : 'Private'}
                  </span>
                </summary>
                <div className="p-6 space-y-6">
                  <div className="space-y-3">
                    <p className="text-sm text-[var(--sw-muted)]">
                      Choose which fields appear when Public Showcase Preview is enabled:
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {(
                        [
                          { key: 'showAvatar', label: 'Profile avatar / initials' },
                          { key: 'showDisplayName', label: 'Display name' },
                          { key: 'showHeadline', label: 'Professional headline' },
                          { key: 'showEducation', label: 'Education (Degree, Branch, Batch)' },
                          { key: 'showSkills', label: 'Technical & domain skills' },
                          { key: 'showProjectsAndExperience', label: 'Projects & experience summary' },
                          { key: 'showCertifications', label: 'Certifications' },
                          { key: 'showAchievements', label: 'Academic achievements' },
                          { key: 'showProfessionalLinks', label: 'Portfolio, GitHub & LinkedIn links' },
                          { key: 'showCareerGoals', label: 'Career goals statement' },
                        ] as const
                      ).map((item) => {
                        const checked = activePublicFields[item.key];
                        return (
                          <label
                            key={item.key}
                            className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[var(--sw-bg)] border border-[var(--sw-border)] cursor-pointer"
                          >
                            <span className="text-sm font-medium text-[var(--sw-ink)]">
                              {item.label}
                            </span>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => handleTogglePublicField(item.key)}
                              className="w-4 h-4 accent-[#643CFF] rounded cursor-pointer shrink-0"
                            />
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="pt-5 border-t border-[var(--sw-border)] space-y-3">
                    <h4 className="font-display font-bold text-sm text-[var(--sw-ink)]">
                      Live Sanitized Preview
                    </h4>
                    {!publicProfilePreview.isPublic ? (
                      <div className="rounded-xl border border-[var(--sw-border)] bg-[var(--sw-bg)] p-4 text-sm text-[var(--sw-muted)]">
                        Your profile is set to <strong>Private</strong>. Switch to{' '}
                        <strong>Public Showcase Preview</strong> above to inspect how selected fields appear.
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-[var(--sw-border)] bg-[var(--sw-bg)] p-5 space-y-3">
                        <div className="flex items-center gap-3.5">
                          {publicProfilePreview.avatarInitials && (
                            <div className="w-11 h-11 rounded-xl bg-[var(--sw-action)] text-white flex items-center justify-center font-display font-bold text-sm">
                              {publicProfilePreview.avatarInitials}
                            </div>
                          )}
                          <div>
                            {publicProfilePreview.displayName && (
                              <div className="font-display font-bold text-base text-[var(--sw-ink)]">
                                {publicProfilePreview.displayName}
                              </div>
                            )}
                            {publicProfilePreview.headline && (
                              <div className="text-sm text-[var(--sw-muted)]">
                                {publicProfilePreview.headline}
                              </div>
                            )}
                          </div>
                        </div>

                        {publicProfilePreview.educationSummary && (
                          <div className="text-sm text-[var(--sw-ink)]">
                            <span className="text-[var(--sw-muted)]">Education: </span>
                            {publicProfilePreview.educationSummary.degree} ·{' '}
                            {publicProfilePreview.educationSummary.branch} ·{' '}
                            {publicProfilePreview.educationSummary.institution ||
                              'Institution not listed'}{' '}
                            (Class of {publicProfilePreview.educationSummary.graduationYear})
                          </div>
                        )}

                        {publicProfilePreview.skills &&
                          publicProfilePreview.skills.length > 0 && (
                            <div className="text-sm text-[var(--sw-ink)]">
                              <span className="text-[var(--sw-muted)]">Skills: </span>
                              {publicProfilePreview.skills.join(' · ')}
                            </div>
                          )}

                        {publicProfilePreview.professionalLinks &&
                          (publicProfilePreview.professionalLinks.portfolioUrl ||
                            publicProfilePreview.professionalLinks.githubUrl ||
                            publicProfilePreview.professionalLinks.linkedInUrl) && (
                            <div className="flex flex-wrap items-center gap-4 text-sm text-[var(--sw-accent)]">
                              {publicProfilePreview.professionalLinks.portfolioUrl && (
                                <a
                                  href={publicProfilePreview.professionalLinks.portfolioUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="hover:underline inline-flex items-center gap-1 font-medium"
                                >
                                  <span>Portfolio</span>
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              )}
                              {publicProfilePreview.professionalLinks.githubUrl && (
                                <a
                                  href={publicProfilePreview.professionalLinks.githubUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="hover:underline inline-flex items-center gap-1 font-medium"
                                >
                                  <span>GitHub</span>
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              )}
                              {publicProfilePreview.professionalLinks.linkedInUrl && (
                                <a
                                  href={publicProfilePreview.professionalLinks.linkedInUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="hover:underline inline-flex items-center gap-1 font-medium"
                                >
                                  <span>LinkedIn</span>
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              )}
                            </div>
                          )}
                      </div>
                    )}
                  </div>
                </div>
              </details>
            </div>
          )}

          {/* SECTION 3: NOTIFICATIONS */}
          {activeSection === 'notifications' && (
            <div className="space-y-6">
              <div className="support-surface p-6 sm:p-7 space-y-7">
                <div className="space-y-4">
                  <div className="space-y-1">
                    <h3 className="font-display font-bold text-lg text-[var(--sw-ink)]">
                      Alert Categories
                    </h3>
                    <p className="text-sm text-[var(--sw-muted)]">
                      Choose which deadline reminders, match alerts, and program updates appear in your Notification Center.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {NOTIFICATION_CATEGORY_META.map((cat) => {
                      const checked = activeNotificationCategories[cat.key];
                      return (
                        <label
                          key={cat.key}
                          className="p-4 rounded-2xl bg-[var(--sw-bg)] border border-[var(--sw-border)] flex items-start justify-between gap-3 cursor-pointer hover:border-[var(--sw-accent)] transition-colors"
                        >
                          <div className="space-y-1">
                            <div className="text-sm font-semibold text-[var(--sw-ink)]">
                              {cat.label}
                            </div>
                            <p className="text-xs text-[var(--sw-muted)] leading-relaxed">
                              {cat.description}
                            </p>
                            <div className="text-xs font-mono text-[var(--sw-sky)] pt-0.5">
                              {cat.eventSourceLabel}
                            </div>
                          </div>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              handleToggleNotificationCategory(cat.key)
                            }
                            className="w-4 h-4 accent-[#643CFF] rounded mt-1 cursor-pointer shrink-0"
                          />
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="support-section-divider grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-3">
                    <h3 className="font-display font-bold text-base text-[var(--sw-ink)]">
                      In-App Digest Cadence
                    </h3>
                    <div className="space-y-2.5">
                      {DIGEST_FREQUENCY_OPTIONS.map((opt) => {
                        const active = profile.digestFrequency === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() =>
                              onSaveProfile({
                                ...profile,
                                digestFrequency: opt.value,
                              })
                            }
                            className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer space-y-1 ${
                              active
                                ? 'bg-[var(--sw-soft)] border-[var(--sw-accent)]'
                                : 'bg-[var(--sw-bg)] border-[var(--sw-border)] hover:border-[var(--sw-accent)]'
                            }`}
                          >
                            <div className="flex items-center justify-between text-sm font-semibold text-[var(--sw-ink)]">
                              <span>{opt.label}</span>
                              {active && (
                                <Check className="w-4 h-4 text-[var(--sw-accent)]" />
                              )}
                            </div>
                            <p className="text-xs text-[var(--sw-muted)] leading-relaxed">
                              {opt.explanation}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <form
                    onSubmit={handleSaveQuietHours}
                    className="space-y-4 flex flex-col justify-start"
                    noValidate
                  >
                    <div className="space-y-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-display font-bold text-base text-[var(--sw-ink)]">
                          Quiet Hours
                        </h3>
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--sw-ink)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={quietEnabled}
                            onChange={(e) => setQuietEnabled(e.target.checked)}
                            className="w-4 h-4 accent-[#643CFF] rounded cursor-pointer"
                          />
                          <span>Enable Quiet Hours</span>
                        </label>
                      </div>

                      <p className="text-sm text-[var(--sw-muted)] leading-relaxed">
                        Defers non-urgent alerts during study or sleep windows. Supports overnight ranges across midnight (e.g., 22:00 to 07:00 IST).
                      </p>

                      {quietError && (
                        <div className="rounded-xl support-status-err p-3 text-xs">
                          {quietError}
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-3">
                        <FormField label="Start Time (24h)">
                          {(props) => (
                            <TextInput
                              {...props}
                              type="time"
                              mono
                              disabled={!quietEnabled}
                              value={quietStart}
                              onChange={(e) => setQuietStart(e.target.value)}
                            />
                          )}
                        </FormField>

                        <FormField label="End Time (24h)">
                          {(props) => (
                            <TextInput
                              {...props}
                              type="time"
                              mono
                              disabled={!quietEnabled}
                              value={quietEnd}
                              onChange={(e) => setQuietEnd(e.target.value)}
                            />
                          )}
                        </FormField>
                      </div>

                      <div className="text-xs font-mono text-[var(--sw-accent)]">
                        Active window:{' '}
                        {formatQuietHoursString(
                          quietEnabled,
                          quietStart,
                          quietEnd,
                          'IST'
                        )}
                      </div>
                    </div>

                    <div className="pt-3 border-t border-[var(--sw-border)] flex justify-end">
                      <Button type="submit" variant="primary" size="sm">
                        Save Quiet Hours
                      </Button>
                    </div>
                  </form>
                </div>

                <div className="support-section-divider space-y-3">
                  {(() => {
                    const webPushConfigured = isClientWebPushConfigured();
                    return (
                      <>
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div className="space-y-1">
                            <h3 className="font-display font-bold text-base text-[var(--sw-ink)]">
                              Browser Alerts
                            </h3>
                            <p className="text-xs sm:text-sm text-[var(--sw-muted)]">
                              Web Push:{' '}
                              <strong className="font-mono text-[var(--sw-accent)]">
                                {webPushConfigured ? 'Configured' : 'Not Configured'}
                              </strong>
                              {webPushConfigured && (
                                <>
                                  {' '}
                                  · Permission:{' '}
                                  <strong className="font-mono text-[var(--sw-accent)]">
                                    {browserNotificationPermission}
                                  </strong>{' '}
                                  · Status:{' '}
                                  <strong className="text-[var(--sw-ink)]">
                                    {browserNotificationsEnabled
                                      ? profile.browserAlertsState === 'paused'
                                        ? 'Paused'
                                        : 'Enabled'
                                      : 'Disabled'}
                                  </strong>
                                </>
                              )}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {!webPushConfigured ? (
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled
                                iconLeft={<BellOff className="w-3.5 h-3.5" />}
                              >
                                Web Push Not Configured
                              </Button>
                            ) : !browserNotificationsEnabled ? (
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={onRequestBrowserNotifications}
                                iconLeft={<BellRing className="w-3.5 h-3.5" />}
                              >
                                Enable Browser Alerts
                              </Button>
                            ) : (
                              <>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={async () => {
                                    const nextState =
                                      profile.browserAlertsState === 'paused'
                                        ? 'enabled'
                                        : 'paused';
                                    await onSaveProfile({
                                      ...profile,
                                      browserAlertsState: nextState,
                                    });
                                    if (onPauseBrowserNotifications) {
                                      onPauseBrowserNotifications();
                                    }
                                    onShowToast(
                                      nextState === 'paused'
                                        ? 'Browser alerts paused temporarily.'
                                        : 'Browser alerts resumed.'
                                    );
                                  }}
                                  iconLeft={<PauseCircle className="w-3.5 h-3.5" />}
                                >
                                  {profile.browserAlertsState === 'paused'
                                    ? 'Resume Alerts'
                                    : 'Pause Alerts'}
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={onDisableBrowserNotifications}
                                  iconLeft={<BellOff className="w-3.5 h-3.5" />}
                                >
                                  Disable Alerts
                                </Button>
                              </>
                            )}

                            {webPushConfigured &&
                              browserNotificationPermission === 'granted' && (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={handleSendTestBrowserNotification}
                                >
                                  Send Test Alert
                                </Button>
                              )}
                          </div>
                        </div>

                        {webPushConfigured &&
                          browserNotificationPermission === 'denied' && (
                            <div className="rounded-xl support-status-warn p-3.5 text-xs">
                              Notifications are currently blocked by your browser
                              settings for this site. Allow Notifications next to the address bar, then click{' '}
                              <strong>Enable Browser Alerts</strong>.
                            </div>
                          )}

                        <p className="text-xs text-[var(--sw-muted)] leading-relaxed">
                          {webPushConfigured ? (
                            <>
                              Browser permission is requested only when you click{' '}
                              <strong>Enable Browser Alerts</strong>. Alerts fire while EligibleIQ is open in your browser.
                            </>
                          ) : (
                            'Optional Browser Web Push is not configured in this environment, so browser permission is not requested. Your in-app notifications and reminders remain active.'
                          )}
                        </p>
                      </>
                    );
                  })()}
                </div>
              </div>

              <details className="support-disclosure">
                <summary>
                  <span>Delivery channels &amp; honest capability disclosure</span>
                  <span className="text-xs font-mono font-normal text-[var(--sw-sky)]">
                    In-App Active
                  </span>
                </summary>
                <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
                  {NOTIFICATION_CHANNEL_CAPABILITIES.map((chan) => {
                    const isAvailable =
                      chan.status === 'active' ||
                      chan.status === 'opt_in_supported';
                    return (
                      <div
                        key={chan.id}
                        className="rounded-xl border border-[var(--sw-border)] bg-[var(--sw-bg)] p-4 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-display font-bold text-sm text-[var(--sw-ink)]">
                              {chan.label}
                            </span>
                            <span
                              className={`text-xs font-semibold ${
                                isAvailable
                                  ? 'text-[var(--sw-sky)]'
                                  : 'text-[var(--sw-amber)]'
                              }`}
                            >
                              {chan.statusBadge}
                            </span>
                          </div>
                          <p className="text-xs text-[var(--sw-muted)] leading-relaxed">
                            {chan.summary}
                          </p>
                        </div>
                        <p className="text-xs text-[var(--sw-muted)] pt-2.5 border-t border-[var(--sw-border)]">
                          {chan.limitationNote}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </details>
            </div>
          )}

          {/* SECTION 4: PREFERENCES */}
          {activeSection === 'preferences' && (
            <div className="space-y-6">
              <div className="support-surface p-6 sm:p-7 space-y-7">
                <div className="space-y-4">
                  <div className="space-y-1">
                    <h3 className="font-display font-bold text-lg text-[var(--sw-ink)]">
                      Appearance &amp; Theme
                    </h3>
                    <p className="text-sm text-[var(--sw-muted)]">
                      Choose your preferred reading surface. Changes apply immediately and stay saved on this device.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <button
                      type="button"
                      onClick={() => handleThemeSelection('light')}
                      className={`text-left p-5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                        currentTheme === 'light'
                          ? 'bg-[var(--sw-soft)] border-[var(--sw-accent)]'
                          : 'bg-[var(--sw-bg)] border-[var(--sw-border)] hover:border-[var(--sw-accent)]'
                      }`}
                    >
                      <div className="flex items-center gap-3.5">
                        <div
                          className="w-11 h-11 rounded-xl border border-[#DDDDF0] bg-[#FAF9FF] flex items-center justify-center shrink-0"
                          aria-hidden="true"
                        >
                          <Sun className="w-5 h-5 text-[#9A4A04]" />
                        </div>
                        <div>
                          <div className="font-display font-bold text-base text-[var(--sw-ink)]">
                            Light Mode (Default)
                          </div>
                          <div className="text-xs text-[var(--sw-muted)]">
                            Crisp daylight paper &amp; ink contrast
                          </div>
                        </div>
                      </div>
                      {currentTheme === 'light' && (
                        <Check className="w-5 h-5 text-[var(--sw-accent)] shrink-0" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleThemeSelection('dark')}
                      className={`text-left p-5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                        currentTheme === 'dark'
                          ? 'bg-[var(--sw-soft)] border-[var(--sw-accent)]'
                          : 'bg-[var(--sw-bg)] border-[var(--sw-border)] hover:border-[var(--sw-accent)]'
                      }`}
                    >
                      <div className="flex items-center gap-3.5">
                        <div
                          className="w-11 h-11 rounded-xl border border-[#2A2B48] bg-[#141428] flex items-center justify-center shrink-0"
                          aria-hidden="true"
                        >
                          <Moon className="w-5 h-5 text-[#B7A2FF]" />
                        </div>
                        <div>
                          <div className="font-display font-bold text-base text-[var(--sw-ink)]">
                            Dark Mode
                          </div>
                          <div className="text-xs text-[var(--sw-muted)]">
                            Low-glare midnight indigo studio
                          </div>
                        </div>
                      </div>
                      {currentTheme === 'dark' && (
                        <Check className="w-5 h-5 text-[var(--sw-accent)] shrink-0" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="support-section-divider space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <h3 className="font-display font-bold text-lg text-[var(--sw-ink)] flex items-center gap-2">
                        <Compass className="w-4 h-4 text-[var(--sw-accent)]" />
                        <span>Opportunity Discovery Preferences</span>
                      </h3>
                      <p className="text-sm text-[var(--sw-muted)]">
                        Directly shapes your Dashboard, My Matches, and Passport recommendations.
                      </p>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onOpenPassport('preferences')}
                    >
                      Open Full Passport Preferences
                    </Button>
                  </div>

                  <div className="space-y-2.5">
                    <div className="text-sm font-semibold text-[var(--sw-ink)]">
                      Preferred Work Modes
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {(['Remote', 'Hybrid', 'On-site'] as WorkMode[]).map((mode) => {
                        const selected = (profile.preferredWorkModes || []).includes(
                          mode
                        );
                        return (
                          <button
                            key={mode}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => {
                              const current = profile.preferredWorkModes || [];
                              const next = selected
                                ? current.filter((m) => m !== mode)
                                : [...current, mode];
                              onSaveProfile({
                                ...profile,
                                preferredWorkModes:
                                  next.length > 0 ? next : ['Remote'],
                              });
                            }}
                            className={`px-4 py-2 min-h-[44px] rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                              selected
                                ? 'bg-[var(--sw-action)] text-white border-[var(--sw-action)]'
                                : 'bg-[var(--sw-bg)] text-[var(--sw-muted)] border-[var(--sw-border)] hover:text-[var(--sw-ink)]'
                            }`}
                          >
                            {mode}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div className="text-sm font-semibold text-[var(--sw-ink)]">
                      Preferred Opportunity Categories
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {OPPORTUNITY_CATEGORIES.map((cat) => {
                        const selected = (profile.interests || []).includes(cat);
                        return (
                          <button
                            key={cat}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => {
                              const current = profile.interests || [];
                              const next: OpportunityCategory[] = selected
                                ? current.filter((c) => c !== cat)
                                : [...current, cat];
                              onSaveProfile({
                                ...profile,
                                interests:
                                  next.length > 0 ? next : ['Internships'],
                              });
                            }}
                            className={`px-4 py-2 min-h-[44px] rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                              selected
                                ? 'bg-[var(--sw-action)] text-white border-[var(--sw-action)]'
                                : 'bg-[var(--sw-bg)] text-[var(--sw-muted)] border-[var(--sw-border)] hover:text-[var(--sw-ink)]'
                            }`}
                          >
                            {cat}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div className="text-sm font-semibold text-[var(--sw-ink)]">
                      Preferred Cities &amp; Locations
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {INDIAN_LOCATION_OPTIONS.map((loc) => {
                        const selected = (profile.preferredLocations || []).includes(
                          loc
                        );
                        return (
                          <button
                            key={loc}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => {
                              const current = profile.preferredLocations || [];
                              const next = selected
                                ? current.filter((l) => l !== loc)
                                : [...current, loc];
                              onSaveProfile({
                                ...profile,
                                preferredLocations:
                                  next.length > 0 ? next : ['Remote'],
                              });
                            }}
                            className={`px-3.5 py-2 min-h-[44px] rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                              selected
                                ? 'bg-[var(--sw-action)] text-white border-[var(--sw-action)]'
                                : 'bg-[var(--sw-bg)] text-[var(--sw-muted)] border-[var(--sw-border)] hover:text-[var(--sw-ink)]'
                            }`}
                          >
                            {loc}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              <details className="support-disclosure">
                <summary>
                  <span className="inline-flex items-center gap-2">
                    <Globe className="w-4 h-4 text-[var(--sw-accent)]" />
                    <span>Regional, timezone &amp; date formatting</span>
                  </span>
                  <span className="text-xs font-mono font-normal text-[var(--sw-muted)]">
                    {profile.timezone || 'Asia/Kolkata (IST)'} · {profile.dateFormat || 'DD MMM YYYY'}
                  </span>
                </summary>
                <div className="p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <FormField label="Country">
                    {(props) => <TextInput {...props} value="India" disabled />}
                  </FormField>

                  <FormField label="Timezone">
                    {(props) => (
                      <SelectInput
                        {...props}
                        value={profile.timezone || 'Asia/Kolkata (IST)'}
                        onChange={(e) =>
                          onSaveProfile({
                            ...profile,
                            timezone: e.target.value,
                          })
                        }
                      >
                        <option value="Asia/Kolkata (IST)">
                          Asia/Kolkata (IST, UTC+05:30)
                        </option>
                        <option value="UTC">UTC (Coordinated Universal Time)</option>
                      </SelectInput>
                    )}
                  </FormField>

                  <FormField label="Date Display Format">
                    {(props) => (
                      <SelectInput
                        {...props}
                        value={profile.dateFormat || 'DD MMM YYYY'}
                        onChange={(e) =>
                          onSaveProfile({
                            ...profile,
                            dateFormat: e.target.value as StudentProfile['dateFormat'],
                          })
                        }
                      >
                        <option value="DD MMM YYYY">
                          DD MMM YYYY (e.g., 15 Nov 2026)
                        </option>
                        <option value="YYYY-MM-DD">
                          YYYY-MM-DD (e.g., 2026-11-15)
                        </option>
                        <option value="MM/DD/YYYY">
                          MM/DD/YYYY (e.g., 11/15/2026)
                        </option>
                      </SelectInput>
                    )}
                  </FormField>

                  <FormField label="Time Display Format">
                    {(props) => (
                      <SelectInput
                        {...props}
                        value={profile.timeFormat || '12h'}
                        onChange={(e) =>
                          onSaveProfile({
                            ...profile,
                            timeFormat: e.target.value as StudentProfile['timeFormat'],
                          })
                        }
                      >
                        <option value="12h">12-hour (e.g., 9:00 AM)</option>
                        <option value="24h">24-hour (e.g., 09:00)</option>
                      </SelectInput>
                    )}
                  </FormField>

                  <div className="sm:col-span-2">
                    <FormField
                      label="Interface Language"
                      hint="English (India) is currently supported across all workspaces."
                    >
                      {(props) => (
                        <TextInput
                          {...props}
                          value="English (India) · Supported"
                          disabled
                        />
                      )}
                    </FormField>
                  </div>
                </div>
              </details>
            </div>
          )}

          {/* SECTION 5: SECURITY */}
          {activeSection === 'security' && (
            <div className="space-y-6">
              <div className="support-surface p-6 sm:p-7 space-y-6">
                <div className="space-y-3.5">
                  <h3 className="font-display font-bold text-lg text-[var(--sw-ink)]">
                    Sign-In Methods
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="rounded-2xl border border-[var(--sw-border)] bg-[var(--sw-bg)] p-4 space-y-1.5">
                      <div className="flex items-center justify-between text-sm font-semibold text-[var(--sw-ink)]">
                        <span>Google Sign-In</span>
                        <span
                          className={
                            authCapabilities.hasGoogleProvider
                              ? 'text-[var(--sw-sky)]'
                              : 'text-[var(--sw-muted)]'
                          }
                        >
                          {authCapabilities.hasGoogleProvider
                            ? 'Connected'
                            : 'Available'}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--sw-muted)] leading-relaxed">
                        One-click Google sign-in via Firebase Authentication.
                      </p>
                    </div>

                    <div className="rounded-2xl border border-[var(--sw-border)] bg-[var(--sw-bg)] p-4 space-y-1.5">
                      <div className="flex items-center justify-between text-sm font-semibold text-[var(--sw-ink)]">
                        <span>Email Authentication</span>
                        <span
                          className={
                            authCapabilities.hasPasswordProvider
                              ? 'text-[var(--sw-sky)]'
                              : 'text-[var(--sw-muted)]'
                          }
                        >
                          {authCapabilities.hasPasswordProvider
                            ? 'Connected'
                            : 'Available'}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--sw-muted)] leading-relaxed">
                        Verified email access with recovery support.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="support-section-divider space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--sw-border)]">
                    <div className="space-y-1">
                      <h3 className="font-display font-bold text-base text-[var(--sw-ink)]">
                        Email Verification &amp; Active Session
                      </h3>
                      <p className="text-sm text-[var(--sw-muted)]">
                        {authCapabilities.accountType === 'registered'
                          ? authCapabilities.emailVerified
                            ? `Your email (${authCapabilities.primaryEmail}) is verified.`
                            : `Your email (${authCapabilities.primaryEmail}) is pending verification. Verify to unlock full cloud sync.`
                          : 'You are currently using a local Guest Session.'}
                      </p>
                    </div>

                    {authCapabilities.canResendVerificationEmail && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={
                          isSendingVerification || verificationCooldown > 0
                        }
                        onClick={handleResendVerificationEmail}
                      >
                        {verificationCooldown > 0
                          ? `Resend available in ${verificationCooldown}s`
                          : isSendingVerification
                            ? 'Sending...'
                            : 'Resend Verification Email'}
                      </Button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <span className="text-sm text-[var(--sw-muted)]">
                      {authCapabilities.accountType === 'registered'
                        ? 'Sign out of your account on this browser.'
                        : 'Sign in to back up and sync your guest workspace.'}
                    </span>
                    {authCapabilities.accountType === 'registered' ? (
                      <Button
                        variant="danger"
                        size="sm"
                        iconLeft={<LogOut className="w-3.5 h-3.5" />}
                        onClick={() => {
                          if (hasUnsavedAccountChanges) {
                            setShowUnsavedSignOutModal(true);
                          } else {
                            onSignOut();
                          }
                        }}
                      >
                        Sign Out
                      </Button>
                    ) : (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => onOpenSignIn('login')}
                      >
                        Sign In
                      </Button>
                    )}
                  </div>
                </div>
              </div>

              <details className="support-disclosure" open={hasPasswordActivity}>
                <summary>
                  <span className="inline-flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[var(--sw-accent)]" />
                    <span>Password management &amp; recovery</span>
                  </span>
                  <ChevronDown className="w-4 h-4 text-[var(--sw-muted)] shrink-0" />
                </summary>
                <div className="p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="text-sm text-[var(--sw-muted)] leading-relaxed">
                      {authCapabilities.passwordManagementExplanation}
                    </p>
                    {authCapabilities.primaryEmail && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={isSendingReset}
                        onClick={handleSendPasswordReset}
                      >
                        {isSendingReset
                          ? 'Sending...'
                          : 'Send Password Reset Email'}
                      </Button>
                    )}
                  </div>

                  {passwordFeedback && (
                    <div
                      role="status"
                      className={`rounded-xl p-3.5 text-sm flex items-center gap-2 ${
                        passwordFeedback.type === 'success'
                          ? 'support-status-ok'
                          : 'support-status-err'
                      }`}
                    >
                      {passwordFeedback.type === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                      )}
                      <span>{passwordFeedback.message}</span>
                    </div>
                  )}

                  {authCapabilities.canChangePasswordInApp && (
                    <form
                      onSubmit={handlePasswordChange}
                      className="space-y-4 pt-4 border-t border-[var(--sw-border)]"
                      noValidate
                    >
                      <div className="flex items-center justify-between">
                        <h4 className="font-display font-bold text-sm text-[var(--sw-ink)]">
                          Change Password
                        </h4>
                        <button
                          type="button"
                          onClick={() => setShowPasswords((prev) => !prev)}
                          className="text-xs font-semibold text-[var(--sw-accent)] hover:underline cursor-pointer"
                        >
                          {showPasswords ? 'Hide passwords' : 'Show passwords'}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <FormField
                          label="Current Password"
                          required
                          error={passwordErrors.currentPassword}
                        >
                          {(props) => (
                            <TextInput
                              {...props}
                              type={showPasswords ? 'text' : 'password'}
                              value={currentPassword}
                              onChange={(e) => setCurrentPassword(e.target.value)}
                              autoComplete="current-password"
                            />
                          )}
                        </FormField>

                        <FormField
                          label="New Password (8+ chars)"
                          required
                          error={passwordErrors.newPassword}
                        >
                          {(props) => (
                            <TextInput
                              {...props}
                              type={showPasswords ? 'text' : 'password'}
                              value={newPassword}
                              onChange={(e) => setNewPassword(e.target.value)}
                              autoComplete="new-password"
                            />
                          )}
                        </FormField>

                        <FormField
                          label="Confirm New Password"
                          required
                          error={passwordErrors.confirmPassword}
                        >
                          {(props) => (
                            <TextInput
                              {...props}
                              type={showPasswords ? 'text' : 'password'}
                              value={confirmPassword}
                              onChange={(e) => setConfirmPassword(e.target.value)}
                              autoComplete="new-password"
                            />
                          )}
                        </FormField>
                      </div>

                      <div className="flex justify-end">
                        <Button
                          type="submit"
                          variant="primary"
                          size="sm"
                          disabled={isUpdatingPassword}
                        >
                          {isUpdatingPassword
                            ? 'Updating Password...'
                            : 'Update Password'}
                        </Button>
                      </div>
                    </form>
                  )}
                </div>
              </details>

              <details className="support-disclosure">
                <summary>
                  <span>Session scope &amp; multi-device disclosure</span>
                  <ChevronDown className="w-4 h-4 text-[var(--sw-muted)] shrink-0" />
                </summary>
                <div className="p-5 text-sm text-[var(--sw-muted)] leading-relaxed">
                  Firebase client authentication manages your current browser session token locally. Listing remote active devices, IP addresses, or login locations requires a server-side session registry and is not fabricated here.
                </div>
              </details>
            </div>
          )}

          {/* SECTION 6: PRIVACY & DATA */}
          {activeSection === 'privacy_data' && (
            <div className="space-y-6">
              <div className="support-surface p-6 sm:p-7 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <h3 className="font-display font-bold text-lg text-[var(--sw-ink)] flex items-center gap-2">
                      <Download className="w-4 h-4 text-[var(--sw-accent)]" />
                      <span>Export Your EligibleIQ Data</span>
                    </h3>
                    <p className="text-sm text-[var(--sw-muted)] leading-relaxed">
                      Download a structured copy of your Student Profile, Opportunity Passport, {applications.length} tracked application(s), stage history, and {reminders.length} personal reminder(s). Authentication tokens and passwords are never included.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto sm:shrink-0">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={handleExportJson}
                      iconLeft={<FileJson className="w-3.5 h-3.5" />}
                    >
                      Export JSON Backup
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={handleExportCsv}
                      iconLeft={<FileSpreadsheet className="w-3.5 h-3.5" />}
                    >
                      Export Applications CSV
                    </Button>
                  </div>
                </div>

                {exportStatusBanner && (
                  <div
                    role="status"
                    className="rounded-xl support-status-ok p-3.5 text-sm flex items-center gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{exportStatusBanner}</span>
                  </div>
                )}
              </div>

              <details className="support-disclosure">
                <summary>
                  <span>Storage &amp; synchronization transparency matrix</span>
                  <ChevronDown className="w-4 h-4 text-[var(--sw-muted)] shrink-0" />
                </summary>
                <div className="p-5 space-y-3">
                  <p className="text-sm text-[var(--sw-muted)]">
                    Exact breakdown of how each category of your data is stored, synchronized, exported, and removed.
                  </p>
                  <div className="support-table-wrap">
                    <table className="support-table">
                      <caption className="sr-only">
                        Student data sync, export, and cloud deletion matrix
                      </caption>
                      <thead>
                        <tr>
                          <th scope="col">Data Category</th>
                          <th scope="col">Sync Scope</th>
                          <th scope="col">Exportable</th>
                          <th scope="col">Cloud Deletable</th>
                        </tr>
                      </thead>
                      <tbody>
                        {DATA_SYNC_TRANSPARENCY_MATRIX.map((row) => (
                          <tr key={row.id}>
                            <td className="font-semibold">{row.categoryName}</td>
                            <td className="text-[var(--sw-sky)] font-mono text-xs">
                              {row.crossDeviceSync}
                            </td>
                            <td className="text-[var(--sw-accent)] font-medium">
                              {row.exportable ? 'Yes (JSON/CSV)' : 'No'}
                            </td>
                            <td className="text-[var(--sw-muted)]">
                              {row.remotelyDeletable
                                ? 'Yes (/users/{uid})'
                                : 'Local Browser Clear'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </details>

              <section
                aria-labelledby="settings-danger-zone-title"
                data-testid="settings-danger-zone"
                className={`${workspaceStyles.dangerZone} space-y-5`}
              >
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-[var(--sw-coral)]">
                    <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                    <span>Danger zone</span>
                  </div>
                  <h3
                    id="settings-danger-zone-title"
                    className="font-display font-bold text-lg text-[var(--sw-ink)]"
                  >
                    Destructive &amp; irreversible actions
                  </h3>
                  <p className="text-sm text-[var(--sw-muted)]">
                    Export a JSON backup above before clearing local storage or requesting permanent account removal.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-2xl border border-[var(--sw-border)] bg-[var(--sw-surface)] p-5 flex flex-col justify-between gap-4">
                    <div className="space-y-1.5">
                      <h4 className="font-display font-bold text-base text-[var(--sw-ink)]">
                        Clear Local Browser Data
                      </h4>
                      <p className="text-xs sm:text-sm text-[var(--sw-muted)] leading-relaxed">
                        Removes EligibleIQ data saved in this browser (
                        <code className="font-mono text-xs text-[var(--sw-accent)]">
                          {MAUKALOOP_LOCAL_STORAGE_KEYS.slice(0, 4).join(', ')}
                        </code>
                        ). Does not delete authenticated Cloud Firestore records.
                      </p>
                    </div>
                    <div className="pt-1">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setShowClearLocalModal(true)}
                        iconLeft={<RefreshCw className="w-3.5 h-3.5" />}
                      >
                        Clear Local Data...
                      </Button>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-[var(--sw-coral-border)] bg-[var(--sw-surface)] p-5 flex flex-col justify-between gap-4">
                    <div className="space-y-1.5">
                      <h4 className="font-display font-bold text-base text-[var(--sw-coral)]">
                        Delete Account Permanently
                      </h4>
                      <p className="text-xs sm:text-sm text-[var(--sw-muted)] leading-relaxed">
                        {authCapabilities.accountType === 'registered'
                          ? 'Account deletion is temporarily unavailable while secure server-side account cleanup is being verified. No data is removed until the server confirms completion.'
                          : 'You are currently using a local Guest Session (no registered cloud account exists). Use Clear Local Browser Data to reset your guest session.'}
                      </p>
                    </div>
                    <div className="pt-1">
                      {authCapabilities.accountType === 'registered' ? (
                        <Button
                          variant="danger"
                          disabled
                          size="sm"
                          onClick={() => {
                            setDeletePhraseInput('');
                            setDeleteConfirmedCheckbox(false);
                            setDeletePasswordReauth('');
                            setDeleteError(null);
                            setShowDeleteAccountModal(true);
                          }}
                          iconLeft={<Trash2 className="w-3.5 h-3.5" />}
                        >
                          Delete Account...
                        </Button>
                      ) : (
                        <span className="text-xs font-mono text-[var(--sw-muted)]">
                          No registered cloud account to delete
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </section>
            </div>
          )}
        </div>
      </div>

      {/* MODAL 1: CLEAR LOCAL BROWSER DATA CONFIRMATION */}
      <AccessibleModal
        isOpen={showClearLocalModal}
        onClose={() => setShowClearLocalModal(false)}
        title="Clear Local EligibleIQ Data?"
        subtitle="This action resets EligibleIQ data stored in this browser."
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4 text-sm text-[var(--sw-muted)]">
          <p className="leading-relaxed">
            Clearing local data will remove your locally stored guest profile,
            local saved opportunities, personal reminders, and browser alert
            preferences from this browser.
          </p>
          {authCapabilities.accountType === 'guest' && (
            <div className="rounded-xl support-status-warn p-3.5 text-xs leading-relaxed">
              Warning: Because you are browsing as a Guest, your{' '}
              {applications.length} saved/tracked opportunity record(s) and{' '}
              {reminders.length} reminder(s) are not backed up to an account and
              will be permanently lost unless you export a JSON backup first.
            </div>
          )}
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--sw-border)]">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowClearLocalModal(false)}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                onClearLocalData();
                setShowClearLocalModal(false);
              }}
            >
              Confirm &amp; Clear Local Data
            </Button>
          </div>
        </div>
      </AccessibleModal>

      {/* MODAL 2: DELETE ACCOUNT CONFIRMATION */}
      <AccessibleModal
        isOpen={showDeleteAccountModal}
        onClose={() => setShowDeleteAccountModal(false)}
        title="Permanently Delete Your EligibleIQ Account"
        subtitle="This action is permanent and cannot be undone."
        maxWidthClass="max-w-lg"
      >
        <form
          onSubmit={handleExecuteAccountDeletion}
          className="space-y-4 text-sm"
          noValidate
        >
          <div className="rounded-xl border border-[var(--sw-coral-border)] bg-[var(--sw-coral-bg)] p-4 text-[var(--sw-ink)] space-y-2">
            <div className="font-semibold text-[var(--sw-coral)] flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>What will be permanently deleted:</span>
            </div>
            <ul className="list-disc pl-5 space-y-1 text-xs text-[var(--sw-muted)]">
              <li>
                Your Firestore Student Profile &amp; Opportunity Passport (
                <code className="font-mono">/users/{user?.uid}</code>)
              </li>
              <li>
                Your local saved opportunities, application tracker history, and
                personal reminders in this browser
              </li>
              <li>
                Your Firebase Authentication account (
                {authCapabilities.primaryEmail})
              </li>
            </ul>
          </div>

          {deleteError && (
            <div className="rounded-xl support-status-err p-3.5 text-xs">
              {deleteError}
            </div>
          )}

          <FormField
            label={`Type "${ACCOUNT_DELETION_CONFIRMATION_PHRASE}" to confirm`}
            required
          >
            {(props) => (
              <TextInput
                {...props}
                mono
                value={deletePhraseInput}
                onChange={(e) => setDeletePhraseInput(e.target.value)}
                placeholder={ACCOUNT_DELETION_CONFIRMATION_PHRASE}
              />
            )}
          </FormField>

          {authCapabilities.hasPasswordProvider && (
            <FormField
              label="Current Password (for security re-authentication)"
              hint="Required by Firebase Authentication to verify recent sign-in."
            >
              {(props) => (
                <TextInput
                  {...props}
                  type="password"
                  value={deletePasswordReauth}
                  onChange={(e) => setDeletePasswordReauth(e.target.value)}
                  placeholder="Enter your current password"
                />
              )}
            </FormField>
          )}

          <label className="flex items-start gap-2.5 text-xs text-[var(--sw-muted)] cursor-pointer">
            <input
              type="checkbox"
              checked={deleteConfirmedCheckbox}
              onChange={(e) => setDeleteConfirmedCheckbox(e.target.checked)}
              className="w-4 h-4 accent-[#D92652] rounded mt-0.5 cursor-pointer"
            />
            <span>
              I understand that deleting my account is permanent and cannot be
              undone.
            </span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--sw-border)]">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowDeleteAccountModal(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="danger"
              size="sm"
              disabled={isDeletingAccount}
            >
              {isDeletingAccount
                ? 'Deleting Account...'
                : 'Permanently Delete Account'}
            </Button>
          </div>
        </form>
      </AccessibleModal>

      {/* MODAL 3: SIGN OUT WITH UNSAVED CHANGES CONFIRMATION */}
      <AccessibleModal
        isOpen={showUnsavedSignOutModal}
        onClose={() => setShowUnsavedSignOutModal(false)}
        title="Sign Out with Unsaved Changes?"
        subtitle="You have unsaved edits in your Personal Information form."
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4 text-sm text-[var(--sw-muted)]">
          <p>
            If you sign out now, your unsaved personal information edits will be
            discarded.
          </p>
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--sw-border)]">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowUnsavedSignOutModal(false)}
            >
              Stay &amp; Save
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                setShowUnsavedSignOutModal(false);
                onSignOut();
              }}
            >
              Discard &amp; Sign Out
            </Button>
          </div>
        </div>
      </AccessibleModal>
    </div>
  );
}
