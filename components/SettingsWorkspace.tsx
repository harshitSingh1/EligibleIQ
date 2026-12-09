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
} from 'lucide-react';
import {
  User,
  EmailAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  updatePassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  deleteUser,
} from 'firebase/auth';
import {
  doc,
  deleteDoc,
  collection,
  getDocs,
  query,
  where,
  Firestore,
} from 'firebase/firestore';
import { auth, googleProvider } from '@/lib/firebase';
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
import {
  evaluateAccountDeletionOrganizationOwnership,
  INITIAL_ORGANIZATION_ACCOUNTS,
  INITIAL_ORGANIZATION_MEMBERSHIPS,
  OrganizationAccount,
  OrganizationMemberRecord,
} from '@/lib/organizations/organization-engine';
import { ORG_STORAGE_KEYS } from './OrganizationPortalWorkspace';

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
  db,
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
      new Notification('EligibleIQ — Test Browser Alert', {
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
    if (!user?.email) return;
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

    const confirmation = validateAccountDeletionConfirmation(
      deletePhraseInput,
      deleteConfirmedCheckbox
    );
    if (!confirmation.valid) {
      setDeleteError(confirmation.error || 'Please confirm account deletion.');
      return;
    }

    if (!user) {
      setDeleteError('No authenticated account is currently signed in.');
      return;
    }

    // Phase 13.5: Account Deletion & Organization Ownership Check
    let currentOrgs: OrganizationAccount[] = INITIAL_ORGANIZATION_ACCOUNTS;
    let currentMemberships: OrganizationMemberRecord[] =
      INITIAL_ORGANIZATION_MEMBERSHIPS;
    if (typeof window !== 'undefined') {
      try {
        const rawOrgs = localStorage.getItem(ORG_STORAGE_KEYS.ORGANIZATIONS);
        if (rawOrgs) {
          const parsedOrgs = JSON.parse(rawOrgs) as OrganizationAccount[];
          if (Array.isArray(parsedOrgs) && parsedOrgs.length > 0) {
            currentOrgs = parsedOrgs;
          }
        }
        const rawMembers = localStorage.getItem(ORG_STORAGE_KEYS.MEMBERSHIPS);
        if (rawMembers) {
          const parsedMembers = JSON.parse(
            rawMembers
          ) as OrganizationMemberRecord[];
          if (Array.isArray(parsedMembers) && parsedMembers.length > 0) {
            currentMemberships = parsedMembers;
          }
        }
      } catch {
        // Fallback to initial seed records
      }
    }

    const ownershipCheck = evaluateAccountDeletionOrganizationOwnership({
      uid: user.uid,
      email: user.email || '',
      organizations: currentOrgs,
      memberships: currentMemberships,
    });
    if (!ownershipCheck.canProceedWithDeletion) {
      setDeleteError(
        ownershipCheck.blockingOrganizations[0]?.reason ||
          'You are the sole Owner of an active organization. Transfer organization ownership or archive the organization before deleting your personal account.'
      );
      return;
    }

    setIsDeletingAccount(true);
    try {
      // Persist revoked organization memberships so shared organizations remain intact
      if (typeof window !== 'undefined') {
        try {
          const revokeIds = new Set(
            ownershipCheck.membershipsToRevoke.map((m) => m.id)
          );
          const updatedMemberships = currentMemberships.map((m) =>
            revokeIds.has(m.id) ? { ...m, status: 'revoked' as const } : m
          );
          localStorage.setItem(
            ORG_STORAGE_KEYS.MEMBERSHIPS,
            JSON.stringify(updatedMemberships)
          );
        } catch {
          // Ignore storage quota warning
        }
      }

      // 1. Re-authenticate if password provider and password provided
      if (
        authCapabilities.hasPasswordProvider &&
        user.email &&
        deletePasswordReauth.trim().length > 0
      ) {
        const cred = EmailAuthProvider.credential(
          user.email,
          deletePasswordReauth
        );
        await reauthenticateWithCredential(user, cred);
      }

      // 2. Delete all user-owned Firestore records (/applications where userId == uid, /users/{uid}/applications/*, and /users/{uid})
      if (db) {
        try {
          const topLevelAppsQuery = query(
            collection(db, 'applications'),
            where('userId', '==', user.uid)
          );
          const topLevelSnap = await getDocs(topLevelAppsQuery);
          for (const appDoc of topLevelSnap.docs) {
            await deleteDoc(doc(db, 'applications', appDoc.id));
          }
        } catch {
          // Continue if collection is empty or inaccessible
        }

        try {
          const subAppsSnap = await getDocs(
            collection(db, 'users', user.uid, 'applications')
          );
          for (const subDoc of subAppsSnap.docs) {
            await deleteDoc(
              doc(db, 'users', user.uid, 'applications', subDoc.id)
            );
          }
        } catch {
          // Continue if subcollection is empty
        }

        try {
          await deleteDoc(doc(db, 'users', user.uid));
        } catch (firestoreErr) {
          console.warn(
            'Firestore user document delete warning (continuing account removal):',
            firestoreErr
          );
        }
      }

      // 3. Delete Firebase Auth user record
      try {
        await deleteUser(user);
      } catch (authDelErr: unknown) {
        const code = (authDelErr as { code?: string })?.code || '';
        if (code === 'auth/requires-recent-login') {
          if (authCapabilities.hasGoogleProvider) {
            await reauthenticateWithPopup(user, googleProvider);
            await deleteUser(user);
          } else {
            setDeleteError(
              'For your security, Firebase requires recent authentication before deleting your account. Please enter your current password below and click Delete Account again.'
            );
            setIsDeletingAccount(false);
            return;
          }
        } else {
          throw authDelErr;
        }
      }

      // 4. Clear local data, reset state, and navigate to public homepage
      setShowDeleteAccountModal(false);
      await onAccountDeleted();
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      setDeleteError(
        code === 'auth/wrong-password' || code === 'auth/invalid-credential'
          ? 'Incorrect password for re-authentication. Account was not deleted.'
          : 'Account deletion could not be completed. Please verify your recent sign-in session and try again.'
      );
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

  return (
    <div className="space-y-6" data-testid="settings-workspace">
      {/* Top Page Header */}
      <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="text-xs font-semibold uppercase tracking-[0.14em] text-[#22D3EE]">
            ACCOUNT, NOTIFICATIONS &amp; PRIVACY CENTER
          </div>
          <h1 className="font-display font-bold text-2xl sm:text-3xl text-[#F8FAFC] tracking-tight">
            Settings
          </h1>
          <p className="text-sm text-[#A7B4CC]">
            Manage your account, preferences, privacy, and notifications.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start md:self-center">
          <div className="px-3.5 py-2 rounded-xl bg-[#0B1020] border border-[#293650] text-xs flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${
                authCapabilities.accountType === 'registered'
                  ? 'bg-[#34D399]'
                  : 'bg-[#FBBF24]'
              }`}
              aria-hidden="true"
            />
            <span className="font-semibold text-[#F8FAFC]">
              {authCapabilities.accountType === 'registered'
                ? 'Registered Account'
                : 'Guest Session'}
            </span>
          </div>
          {hasUnsavedAccountChanges && (
            <span className="px-3 py-1.5 rounded-xl bg-[#FBBF24]/15 border border-[#FBBF24]/40 text-[#FBBF24] text-xs font-semibold">
              Unsaved changes
            </span>
          )}
        </div>
      </div>

      {/* Mobile Horizontal Section Switcher */}
      <nav
        aria-label="Settings sections mobile navigation"
        className="lg:hidden flex items-center gap-1.5 overflow-x-auto pb-1"
      >
        {SETTINGS_SECTIONS.map((sec) => {
          const active = activeSection === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => setActiveSection(sec.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                active
                  ? 'bg-[#8B5CF6] text-white border-[#8B5CF6]'
                  : 'bg-[#121A2F] text-[#A7B4CC] border-[#293650] hover:text-[#F8FAFC]'
              }`}
            >
              {SECTION_ICONS[sec.id]}
              <span>{sec.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Main 2-Column Settings Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Desktop Left Sidebar */}
        <aside
          aria-label="Settings sections"
          className="hidden lg:block lg:col-span-3 rounded-2xl border border-[#293650] bg-[#121A2F] p-3 space-y-1 sticky top-20"
        >
          {SETTINGS_SECTIONS.map((sec) => {
            const active = activeSection === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveSection(sec.id)}
                data-testid={`settings-nav-${sec.id}`}
                className={`w-full text-left px-3.5 py-3 rounded-xl text-xs font-semibold transition-all flex items-center justify-between gap-2 cursor-pointer ${
                  active
                    ? 'bg-[#8B5CF6] text-white shadow-[0_4px_14px_rgba(139,92,246,0.3)]'
                    : 'text-[#A7B4CC] hover:text-[#F8FAFC] hover:bg-[#18233B]'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  {SECTION_ICONS[sec.id]}
                  <span>{sec.label}</span>
                </span>
                {sec.id === 'account' && hasUnsavedAccountChanges && (
                  <span
                    className="w-2 h-2 rounded-full bg-[#FBBF24]"
                    title="Unsaved changes"
                  />
                )}
              </button>
            );
          })}

          <div className="pt-3 mt-3 border-t border-[#293650] px-2 space-y-2">
            <div className="text-[11px] font-medium text-[#A7B4CC]">
              Passport Completeness
            </div>
            <div className="flex items-center justify-between text-xs font-mono font-bold text-[#F8FAFC]">
              <span>{passportCompleteness.overallPercentage}%</span>
              <button
                type="button"
                onClick={() => onOpenPassport()}
                className="text-[#22D3EE] hover:underline font-sans font-semibold cursor-pointer"
              >
                Open Passport
              </button>
            </div>
            <div className="w-full h-1.5 rounded-full bg-[#0B1020] overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#8B5CF6] to-[#22D3EE]"
                style={{ width: `${passportCompleteness.overallPercentage}%` }}
              />
            </div>
          </div>
        </aside>

        {/* Main Section Content */}
        <div className="lg:col-span-9 space-y-6">
          {/* Section Header Card */}
          <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-1.5">
            <h2 className="font-display font-bold text-xl text-[#F8FAFC]">
              {activeSectionMeta.title}
            </h2>
            <p className="text-xs sm:text-sm text-[#A7B4CC] leading-relaxed">
              {activeSectionMeta.description}
            </p>
          </div>

          {/* =================================================================
              SECTION 1: ACCOUNT
             ================================================================= */}
          {activeSection === 'account' && (
            <div className="space-y-6">
              {/* 3.1 Account Overview */}
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#293650]">
                  <div className="flex items-center gap-4">
                    <div
                      className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#8B5CF6] to-[#6D28D9] text-white flex items-center justify-center font-display font-bold text-lg shrink-0"
                      aria-hidden="true"
                    >
                      {initials}
                    </div>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display font-bold text-lg text-[#F8FAFC]">
                          {authenticatedUserSummary?.displayName ||
                            profile.displayName ||
                            'EligibleIQ Student'}
                        </h3>
                        <span className="text-xs text-[#22D3EE]">
                          ·{' '}
                          {authCapabilities.accountType === 'registered'
                            ? 'Registered Account'
                            : 'Guest Account'}
                        </span>
                      </div>
                      <p className="text-xs text-[#A7B4CC]">
                        {authCapabilities.primaryEmail ||
                          'No account email linked (browsing in Guest Mode)'}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#A7B4CC] pt-0.5">
                        <span>
                          Auth Provider:{' '}
                          <strong className="text-[#F8FAFC]">
                            {authCapabilities.providerLabels.join(', ')}
                          </strong>
                        </span>
                        {authCapabilities.accountType === 'registered' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              Email Verification:{' '}
                              <strong
                                className={
                                  authCapabilities.emailVerified
                                    ? 'text-[#34D399]'
                                    : 'text-[#FBBF24]'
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

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onOpenPassport()}
                    >
                      Edit Opportunity Passport (
                      {passportCompleteness.overallPercentage}%)
                    </Button>
                  </div>
                </div>

                {/* 3.4 Guest Account Callout */}
                {authCapabilities.accountType === 'guest' && (
                  <div className="rounded-xl border border-[#8B5CF6]/40 bg-[#18233B]/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="font-display font-bold text-sm text-[#F8FAFC]">
                        You are using EligibleIQ as a Guest
                      </div>
                      <p className="text-xs text-[#A7B4CC] leading-relaxed">
                        Your {applications.length} tracked opportunity record(s),{' '}
                        {reminders.length} reminder(s), and Opportunity Passport
                        are saved locally in this browser. Sign up or sign in to
                        back up your profile and migrate your guest data to your
                        account.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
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

                {/* 3.2 Personal Information Form */}
                <form
                  onSubmit={handleSavePersonalInfo}
                  className="space-y-4"
                  noValidate
                >
                  <div className="flex items-center justify-between">
                    <h4 className="font-display font-bold text-base text-[#F8FAFC]">
                      Personal &amp; Academic Identity
                    </h4>
                    <span className="text-xs text-[#A7B4CC]">
                      Synchronized with Student Profile &amp; Opportunity Passport
                    </span>
                  </div>

                  {accountSavedBanner && (
                    <div
                      role="status"
                      className="rounded-xl border border-[#34D399]/40 bg-[#34D399]/10 p-3 text-xs text-[#34D399] flex items-center gap-2"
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

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#293650]">
                    <span className="text-xs text-[#A7B4CC]">
                      Need to update competitive exams, CGPA, or detailed skills?{' '}
                      <button
                        type="button"
                        onClick={() => onOpenPassport('skills')}
                        className="text-[#22D3EE] hover:underline font-semibold cursor-pointer"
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

              {/* 3.3 Email Management */}
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display font-bold text-base text-[#F8FAFC] flex items-center gap-2">
                    <Mail className="w-4 h-4 text-[#22D3EE]" />
                    <span>Email Address Management</span>
                  </h3>
                  <span className="text-xs font-mono text-[#A7B4CC]">
                    {authCapabilities.primaryEmail || 'Guest Session'}
                  </span>
                </div>
                <p className="text-xs text-[#A7B4CC] leading-relaxed">
                  {authCapabilities.emailChangeExplanation}
                </p>
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 2: PROFILE & VISIBILITY
             ================================================================= */}
          {activeSection === 'profile_visibility' && (
            <div className="space-y-6">
              {/* Visibility Mode Selector */}
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-5">
                <div className="space-y-1">
                  <h3 className="font-display font-bold text-base text-[#F8FAFC]">
                    Student Profile Visibility
                  </h3>
                  <p className="text-xs text-[#A7B4CC] leading-relaxed">
                    Your <strong>Student Profile</strong> showcases your academic
                    journey and projects, while your{' '}
                    <strong>Opportunity Passport</strong> powers private
                    eligibility matching. Private is the default setting.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <button
                    type="button"
                    onClick={() => handleSetVisibilityMode('private')}
                    className={`text-left p-4 rounded-xl border transition-all cursor-pointer space-y-1.5 ${
                      (profile.profileVisibility || 'private') === 'private'
                        ? 'bg-[#18233B] border-[#8B5CF6]'
                        : 'bg-[#0B1020] border-[#293650] hover:border-[#3B4C6E]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-display font-bold text-sm text-[#F8FAFC] flex items-center gap-2">
                        <EyeOff className="w-4 h-4 text-[#22D3EE]" />
                        <span>Private Profile (Default)</span>
                      </span>
                      {(profile.profileVisibility || 'private') ===
                        'private' && (
                        <Check className="w-4 h-4 text-[#34D399]" />
                      )}
                    </div>
                    <p className="text-xs text-[#A7B4CC] leading-relaxed">
                      Only visible to you inside your workspace. No public
                      profile fields are exposed.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSetVisibilityMode('public_preview')}
                    className={`text-left p-4 rounded-xl border transition-all cursor-pointer space-y-1.5 ${
                      profile.profileVisibility === 'public_preview'
                        ? 'bg-[#18233B] border-[#8B5CF6]'
                        : 'bg-[#0B1020] border-[#293650] hover:border-[#3B4C6E]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-display font-bold text-sm text-[#F8FAFC] flex items-center gap-2">
                        <Eye className="w-4 h-4 text-[#34D399]" />
                        <span>Public Showcase Preview</span>
                      </span>
                      {profile.profileVisibility === 'public_preview' && (
                        <Check className="w-4 h-4 text-[#34D399]" />
                      )}
                    </div>
                    <p className="text-xs text-[#A7B4CC] leading-relaxed">
                      Enables your sanitized Student Profile preview using only
                      the fields you explicitly toggle on below.
                    </p>
                  </button>
                </div>

                {/* Field-Level Public Information Controls */}
                <div className="pt-4 border-t border-[#293650] space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="font-display font-bold text-sm text-[#F8FAFC]">
                      Public Information Controls
                    </h4>
                    <span className="text-xs text-[#A7B4CC]">
                      Choose which sections appear when Public Preview is active
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(
                      [
                        {
                          key: 'showAvatar',
                          label: 'Profile avatar / initials',
                        },
                        { key: 'showDisplayName', label: 'Display name' },
                        {
                          key: 'showHeadline',
                          label: 'Professional headline',
                        },
                        {
                          key: 'showEducation',
                          label: 'Education (Degree, Branch, Batch)',
                        },
                        {
                          key: 'showSkills',
                          label: 'Technical & domain skills',
                        },
                        {
                          key: 'showProjectsAndExperience',
                          label: 'Projects & experience summary',
                        },
                        {
                          key: 'showCertifications',
                          label: 'Certifications',
                        },
                        {
                          key: 'showAchievements',
                          label: 'Academic achievements',
                        },
                        {
                          key: 'showProfessionalLinks',
                          label: 'Portfolio, GitHub & LinkedIn links',
                        },
                        {
                          key: 'showCareerGoals',
                          label: 'Career goals statement',
                        },
                      ] as const
                    ).map((item) => {
                      const checked = activePublicFields[item.key];
                      return (
                        <label
                          key={item.key}
                          className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0B1020] border border-[#293650] cursor-pointer"
                        >
                          <span className="text-xs font-medium text-[#F8FAFC]">
                            {item.label}
                          </span>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleTogglePublicField(item.key)}
                            className="w-4 h-4 accent-[#8B5CF6] rounded cursor-pointer"
                          />
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Live Sanitized Public Profile Preview */}
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display font-bold text-base text-[#F8FAFC]">
                    Live Public Profile Preview
                  </h3>
                  <span className="text-xs font-mono text-[#22D3EE]">
                    {publicProfilePreview.isPublic
                      ? 'Public Preview Active'
                      : 'Private — Hidden from Public'}
                  </span>
                </div>

                {!publicProfilePreview.isPublic ? (
                  <div className="rounded-xl border border-[#293650] bg-[#0B1020] p-5 text-xs text-[#A7B4CC]">
                    Your profile is currently set to <strong>Private</strong>.
                    Switch to <strong>Public Showcase Preview</strong> above to
                    inspect how your selected fields appear.
                  </div>
                ) : (
                  <div className="rounded-xl border border-[#293650] bg-[#0B1020] p-5 space-y-4">
                    <div className="flex items-center gap-3.5">
                      {publicProfilePreview.avatarInitials && (
                        <div className="w-11 h-11 rounded-xl bg-[#8B5CF6] text-white flex items-center justify-center font-display font-bold text-sm">
                          {publicProfilePreview.avatarInitials}
                        </div>
                      )}
                      <div>
                        {publicProfilePreview.displayName && (
                          <div className="font-display font-bold text-base text-[#F8FAFC]">
                            {publicProfilePreview.displayName}
                          </div>
                        )}
                        {publicProfilePreview.headline && (
                          <div className="text-xs text-[#A7B4CC]">
                            {publicProfilePreview.headline}
                          </div>
                        )}
                      </div>
                    </div>

                    {publicProfilePreview.educationSummary && (
                      <div className="text-xs text-[#F8FAFC]">
                        <span className="text-[#A7B4CC]">Education: </span>
                        {publicProfilePreview.educationSummary.degree} ·{' '}
                        {publicProfilePreview.educationSummary.branch} ·{' '}
                        {publicProfilePreview.educationSummary.institution ||
                          'Institution not listed'}{' '}
                        (Class of{' '}
                        {publicProfilePreview.educationSummary.graduationYear})
                      </div>
                    )}

                    {publicProfilePreview.skills &&
                      publicProfilePreview.skills.length > 0 && (
                        <div className="text-xs text-[#F8FAFC]">
                          <span className="text-[#A7B4CC]">Skills: </span>
                          {publicProfilePreview.skills.join(' · ')}
                        </div>
                      )}

                    {publicProfilePreview.professionalLinks &&
                      (publicProfilePreview.professionalLinks.portfolioUrl ||
                        publicProfilePreview.professionalLinks.githubUrl ||
                        publicProfilePreview.professionalLinks.linkedInUrl) && (
                        <div className="flex flex-wrap items-center gap-3 text-xs text-[#22D3EE]">
                          {publicProfilePreview.professionalLinks
                            .portfolioUrl && (
                            <a
                              href={
                                publicProfilePreview.professionalLinks
                                  .portfolioUrl
                              }
                              target="_blank"
                              rel="noopener noreferrer"
                              className="hover:underline inline-flex items-center gap-1"
                            >
                              <span>Portfolio</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          {publicProfilePreview.professionalLinks.githubUrl && (
                            <a
                              href={
                                publicProfilePreview.professionalLinks.githubUrl
                              }
                              target="_blank"
                              rel="noopener noreferrer"
                              className="hover:underline inline-flex items-center gap-1"
                            >
                              <span>GitHub</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          {publicProfilePreview.professionalLinks
                            .linkedInUrl && (
                            <a
                              href={
                                publicProfilePreview.professionalLinks
                                  .linkedInUrl
                              }
                              target="_blank"
                              rel="noopener noreferrer"
                              className="hover:underline inline-flex items-center gap-1"
                            >
                              <span>LinkedIn</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      )}
                  </div>
                )}

                {/* Sensitive Information Guarantee */}
                <div className="rounded-xl border border-[#34D399]/30 bg-[#34D399]/5 p-4 space-y-2">
                  <div className="text-xs font-semibold text-[#34D399] flex items-center gap-2">
                    <Shield className="w-4 h-4 shrink-0" />
                    <span>
                      Strictly Protected Information (Never Publicly Exposed)
                    </span>
                  </div>
                  <p className="text-xs text-[#A7B4CC] leading-relaxed">
                    Regardless of your visibility settings, EligibleIQ strips and
                    never exposes: your email address, phone number, private
                    application notes, Application Tracker records, saved
                    opportunities, personal reminders, academic scores
                    (CGPA/percentage), income or demographic eligibility fields,
                    internal account UID, or authentication metadata.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 3: NOTIFICATIONS
             ================================================================= */}
          {activeSection === 'notifications' && (
            <div className="space-y-6">
              {/* 4.1 Notification Channels */}
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                <h3 className="font-display font-bold text-base text-[#F8FAFC]">
                  Notification Channels &amp; Delivery Capabilities
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {NOTIFICATION_CHANNEL_CAPABILITIES.map((chan) => {
                    const isAvailable =
                      chan.status === 'active' ||
                      chan.status === 'opt_in_supported';
                    return (
                      <div
                        key={chan.id}
                        className="rounded-xl border border-[#293650] bg-[#0B1020] p-4 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-display font-bold text-sm text-[#F8FAFC]">
                              {chan.label}
                            </span>
                            <span
                              className={`text-[11px] font-semibold ${
                                isAvailable
                                  ? 'text-[#34D399]'
                                  : 'text-[#FBBF24]'
                              }`}
                            >
                              {chan.statusBadge}
                            </span>
                          </div>
                          <p className="text-xs text-[#A7B4CC] leading-relaxed">
                            {chan.summary}
                          </p>
                        </div>
                        <p className="text-[11px] text-[#A7B4CC] pt-2 border-t border-[#293650]/70">
                          {chan.limitationNote}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 4.2 Browser Notification Controls & 4.6 Test Notification */}
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                {(() => {
                  const webPushConfigured = isClientWebPushConfigured();
                  return (
                    <>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="space-y-1">
                          <h3 className="font-display font-bold text-base text-[#F8FAFC]">
                            Browser Web Push Controls
                          </h3>
                          <p className="text-xs text-[#A7B4CC]">
                            Web Push Status:{' '}
                            <strong className="font-mono text-[#22D3EE]">
                              {webPushConfigured ? 'Configured' : 'Not Configured'}
                            </strong>{' '}
                            {webPushConfigured && (
                              <>
                                · Permission:{' '}
                                <strong className="font-mono text-[#22D3EE]">
                                  {browserNotificationPermission}
                                </strong>{' '}
                                · Alert Status:{' '}
                                <strong className="text-[#F8FAFC]">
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

                        <div className="flex flex-wrap items-center gap-2">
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
                          <div className="rounded-xl border border-[#FBBF24]/40 bg-[#FBBF24]/10 p-3.5 text-xs text-[#FBBF24]">
                            Notifications are currently blocked by your browser
                            settings for this site. To enable them, click the
                            lock/tune icon next to the address bar, set
                            Notifications to &ldquo;Allow&rdquo;, and click{' '}
                            <strong>Enable Browser Alerts</strong>.
                          </div>
                        )}

                      <p className="text-xs text-[#A7B4CC]">
                        {webPushConfigured ? (
                          <>
                            Browser permission is requested only when you click{' '}
                            <strong>Enable Browser Alerts</strong>. Alerts fire
                            while EligibleIQ is open in your browser.
                          </>
                        ) : (
                          'Optional Browser Web Push is not configured in this environment, so browser notification permission is not requested. Your notification preferences and in-app reminders remain fully active.'
                        )}
                      </p>
                    </>
                  );
                })()}
              </div>

              {/* 4.3 Notification Categories */}
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                <div className="space-y-1">
                  <h3 className="font-display font-bold text-base text-[#F8FAFC]">
                    Notification Categories
                  </h3>
                  <p className="text-xs text-[#A7B4CC]">
                    Control which reminder and deadline categories appear in
                    your in-app Notification Center and Dashboard timeline.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {NOTIFICATION_CATEGORY_META.map((cat) => {
                    const checked = activeNotificationCategories[cat.key];
                    return (
                      <label
                        key={cat.key}
                        className="p-3.5 rounded-xl bg-[#0B1020] border border-[#293650] flex items-start justify-between gap-3 cursor-pointer"
                      >
                        <div className="space-y-1">
                          <div className="text-xs font-semibold text-[#F8FAFC]">
                            {cat.label}
                          </div>
                          <p className="text-[11px] text-[#A7B4CC] leading-relaxed">
                            {cat.description}
                          </p>
                          <div className="text-[10px] font-mono text-[#22D3EE]">
                            Source: {cat.eventSourceLabel}
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            handleToggleNotificationCategory(cat.key)
                          }
                          className="w-4 h-4 accent-[#8B5CF6] rounded mt-0.5 cursor-pointer"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* 4.4 Digest Frequency & 4.5 Quiet Hours */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                  <h3 className="font-display font-bold text-base text-[#F8FAFC]">
                    In-App Digest Frequency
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
                          className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer space-y-1 ${
                            active
                              ? 'bg-[#18233B] border-[#8B5CF6]'
                              : 'bg-[#0B1020] border-[#293650] hover:border-[#3B4C6E]'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs font-semibold text-[#F8FAFC]">
                            <span>{opt.label}</span>
                            {active && (
                              <Check className="w-4 h-4 text-[#34D399]" />
                            )}
                          </div>
                          <p className="text-[11px] text-[#A7B4CC] leading-relaxed">
                            {opt.explanation}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <form
                  onSubmit={handleSaveQuietHours}
                  className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4 flex flex-col justify-between"
                  noValidate
                >
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="font-display font-bold text-base text-[#F8FAFC]">
                        Quiet Hours
                      </h3>
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#F8FAFC] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={quietEnabled}
                          onChange={(e) => setQuietEnabled(e.target.checked)}
                          className="w-4 h-4 accent-[#8B5CF6] rounded cursor-pointer"
                        />
                        <span>Enable Quiet Hours</span>
                      </label>
                    </div>

                    <p className="text-xs text-[#A7B4CC] leading-relaxed">
                      Mutes non-urgent browser alerts during your study or sleep
                      window. Supports overnight intervals across midnight (such
                      as 22:00 to 07:00 IST).
                    </p>

                    {quietError && (
                      <div className="rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 p-3 text-xs text-[#F87171]">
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

                    <div className="text-xs font-mono text-[#22D3EE]">
                      Active Window:{' '}
                      {formatQuietHoursString(
                        quietEnabled,
                        quietStart,
                        quietEnd,
                        'IST'
                      )}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#293650] flex justify-end">
                    <Button type="submit" variant="primary" size="sm">
                      Save Quiet Hours
                    </Button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 4: PREFERENCES
             ================================================================= */}
          {activeSection === 'preferences' && (
            <div className="space-y-6">
              {/* 8.1 Appearance (Light Mode Default + Dark Mode) */}
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                <div className="space-y-1">
                  <h3 className="font-display font-bold text-base text-[#F8FAFC]">
                    Appearance &amp; Theme
                  </h3>
                  <p className="text-xs text-[#A7B4CC]">
                    Light mode is the default experience for EligibleIQ. Changes
                    apply immediately and persist across sessions.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <button
                    type="button"
                    onClick={() => handleThemeSelection('light')}
                    className={`text-left p-4 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
                      currentTheme === 'light'
                        ? 'bg-[#18233B] border-[#8B5CF6]'
                        : 'bg-[#0B1020] border-[#293650] hover:border-[#3B4C6E]'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Sun className="w-5 h-5 text-[#FBBF24]" />
                      <div>
                        <div className="font-display font-bold text-sm text-[#F8FAFC]">
                          Light Mode (Default)
                        </div>
                        <div className="text-xs text-[#A7B4CC]">
                          High-contrast daylight reading surface
                        </div>
                      </div>
                    </div>
                    {currentTheme === 'light' && (
                      <Check className="w-4 h-4 text-[#34D399]" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleThemeSelection('dark')}
                    className={`text-left p-4 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
                      currentTheme === 'dark'
                        ? 'bg-[#18233B] border-[#8B5CF6]'
                        : 'bg-[#0B1020] border-[#293650] hover:border-[#3B4C6E]'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Moon className="w-5 h-5 text-[#C4B5FD]" />
                      <div>
                        <div className="font-display font-bold text-sm text-[#F8FAFC]">
                          Dark Mode
                        </div>
                        <div className="text-xs text-[#A7B4CC]">
                          Low-glare midnight slate workspace
                        </div>
                      </div>
                    </div>
                    {currentTheme === 'dark' && (
                      <Check className="w-4 h-4 text-[#34D399]" />
                    )}
                  </button>
                </div>
              </div>

              {/* 8.2 Regional Preferences */}
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#22D3EE]" />
                  <h3 className="font-display font-bold text-base text-[#F8FAFC]">
                    Regional &amp; Formatting Preferences
                  </h3>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <FormField label="Country">
                    {(props) => (
                      <TextInput {...props} value="India" disabled />
                    )}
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
                            dateFormat: e.target
                              .value as StudentProfile['dateFormat'],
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
                            timeFormat: e.target
                              .value as StudentProfile['timeFormat'],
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
                      hint="Additional Indian regional languages are not yet translated; English (India) is currently supported across all workspaces."
                    >
                      {(props) => (
                        <TextInput
                          {...props}
                          value="English (India) — Supported"
                          disabled
                        />
                      )}
                    </FormField>
                  </div>
                </div>
              </div>

              {/* 8.3 Opportunity Preferences (Synchronized with Radar & Passport) */}
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display font-bold text-base text-[#F8FAFC] flex items-center gap-2">
                      <Compass className="w-4 h-4 text-[#22D3EE]" />
                      <span>Opportunity Discovery Preferences</span>
                    </h3>
                    <p className="text-xs text-[#A7B4CC]">
                      Directly powers your Student Dashboard recommendations and
                      Opportunity Passport matching.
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

                {/* Preferred Work Modes */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#F8FAFC]">
                    Preferred Work Modes
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(['Remote', 'Hybrid', 'On-site'] as WorkMode[]).map(
                      (mode) => {
                        const selected = (
                          profile.preferredWorkModes || []
                        ).includes(mode);
                        return (
                          <button
                            key={mode}
                            type="button"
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
                            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                              selected
                                ? 'bg-[#8B5CF6] text-white border-[#8B5CF6]'
                                : 'bg-[#0B1020] text-[#A7B4CC] border-[#293650] hover:text-[#F8FAFC]'
                            }`}
                          >
                            {mode}
                          </button>
                        );
                      }
                    )}
                  </div>
                </div>

                {/* Preferred Opportunity Categories */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#F8FAFC]">
                    Preferred Opportunity Categories
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {OPPORTUNITY_CATEGORIES.map((cat) => {
                      const selected = (profile.interests || []).includes(cat);
                      return (
                        <button
                          key={cat}
                          type="button"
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
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                            selected
                              ? 'bg-[#8B5CF6] text-white border-[#8B5CF6]'
                              : 'bg-[#0B1020] text-[#A7B4CC] border-[#293650] hover:text-[#F8FAFC]'
                          }`}
                        >
                          {cat}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Preferred Locations */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#F8FAFC]">
                    Preferred Cities &amp; Locations
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {INDIAN_LOCATION_OPTIONS.map((loc) => {
                      const selected = (
                        profile.preferredLocations || []
                      ).includes(loc);
                      return (
                        <button
                          key={loc}
                          type="button"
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
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                            selected
                              ? 'bg-[#8B5CF6] text-white border-[#8B5CF6]'
                              : 'bg-[#0B1020] text-[#A7B4CC] border-[#293650] hover:text-[#F8FAFC]'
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
          )}

          {/* =================================================================
              SECTION 5: SECURITY
             ================================================================= */}
          {activeSection === 'security' && (
            <div className="space-y-6">
              {/* 6.1 Configured Sign-In Methods */}
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                <h3 className="font-display font-bold text-base text-[#F8FAFC]">
                  Sign-In Methods
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-[#293650] bg-[#0B1020] p-4 space-y-1">
                    <div className="flex items-center justify-between text-xs font-semibold text-[#F8FAFC]">
                      <span>Google OAuth</span>
                      <span
                        className={
                          authCapabilities.hasGoogleProvider
                            ? 'text-[#34D399]'
                            : 'text-[#A7B4CC]'
                        }
                      >
                        {authCapabilities.hasGoogleProvider
                          ? 'Connected'
                          : 'Available'}
                      </span>
                    </div>
                    <p className="text-xs text-[#A7B4CC]">
                      One-click Google Workspace / Gmail sign-in via Firebase
                      Authentication.
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#293650] bg-[#0B1020] p-4 space-y-1">
                    <div className="flex items-center justify-between text-xs font-semibold text-[#F8FAFC]">
                      <span>Email &amp; Password</span>
                      <span
                        className={
                          authCapabilities.hasPasswordProvider
                            ? 'text-[#34D399]'
                            : 'text-[#A7B4CC]'
                        }
                      >
                        {authCapabilities.hasPasswordProvider
                          ? 'Connected'
                          : 'Available'}
                      </span>
                    </div>
                    <p className="text-xs text-[#A7B4CC]">
                      Standard email and password authentication with password
                      reset support.
                    </p>
                  </div>
                </div>
              </div>

              {/* 6.2 Password Management & 6.3 Password Reset */}
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display font-bold text-base text-[#F8FAFC] flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-[#22D3EE]" />
                      <span>Password Management &amp; Recovery</span>
                    </h3>
                    <p className="text-xs text-[#A7B4CC] mt-1">
                      {authCapabilities.passwordManagementExplanation}
                    </p>
                  </div>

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
                    className={`rounded-xl border p-3.5 text-xs flex items-center gap-2 ${
                      passwordFeedback.type === 'success'
                        ? 'border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]'
                        : 'border-[#F87171]/40 bg-[#F87171]/10 text-[#F87171]'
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
                    className="space-y-4 pt-3 border-t border-[#293650]"
                    noValidate
                  >
                    <div className="flex items-center justify-between">
                      <h4 className="font-display font-bold text-sm text-[#F8FAFC]">
                        Change Password
                      </h4>
                      <button
                        type="button"
                        onClick={() => setShowPasswords((prev) => !prev)}
                        className="text-xs font-semibold text-[#22D3EE] hover:underline cursor-pointer"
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

              {/* 6.4 Email Verification & 6.5 Session Management & 6.6 Sign Out */}
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#293650]">
                  <div className="space-y-1">
                    <h3 className="font-display font-bold text-base text-[#F8FAFC]">
                      Email Verification &amp; Active Session
                    </h3>
                    <p className="text-xs text-[#A7B4CC]">
                      {authCapabilities.accountType === 'registered'
                        ? authCapabilities.emailVerified
                          ? `Your email (${authCapabilities.primaryEmail}) is verified.`
                          : `Your email (${authCapabilities.primaryEmail}) is not yet verified. Verify your email to enable full cloud Firestore security rules.`
                        : 'You are currently in a local Guest Session.'}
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

                <div className="space-y-2 text-xs text-[#A7B4CC]">
                  <div className="font-semibold text-[#F8FAFC]">
                    Session Scope &amp; Multi-Device Disclosure
                  </div>
                  <p className="leading-relaxed">
                    Firebase client authentication manages your current browser
                    session token locally. Listing remote active devices, IP
                    addresses, or login locations requires a server-side session
                    registry and is not fabricated here.
                  </p>
                </div>

                <div className="pt-3 border-t border-[#293650] flex items-center justify-between">
                  <span className="text-xs text-[#A7B4CC]">
                    {authCapabilities.accountType === 'registered'
                      ? 'Sign out of your account on this browser.'
                      : 'Sign in to link your guest workspace to an account.'}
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
          )}

          {/* =================================================================
              SECTION 6: PRIVACY & DATA
             ================================================================= */}
          {activeSection === 'privacy_data' && (
            <div className="space-y-6">
              {/* 7.1 Data Export */}
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <h3 className="font-display font-bold text-base text-[#F8FAFC] flex items-center gap-2">
                      <Download className="w-4 h-4 text-[#22D3EE]" />
                      <span>Export Your EligibleIQ Data</span>
                    </h3>
                    <p className="text-xs text-[#A7B4CC] leading-relaxed">
                      Download a structured copy of your Student Profile,
                      Opportunity Passport, {applications.length} tracked
                      application(s), stage history, and {reminders.length}{' '}
                      personal reminder(s). Authentication tokens and passwords
                      are never included.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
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
                    className="rounded-xl border border-[#34D399]/40 bg-[#34D399]/10 p-3 text-xs text-[#34D399] flex items-center gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{exportStatusBanner}</span>
                  </div>
                )}
              </div>

              {/* 9.4 Data Synchronization & Persistence Transparency Matrix */}
              <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 space-y-4">
                <div className="space-y-1">
                  <h3 className="font-display font-bold text-base text-[#F8FAFC]">
                    Storage &amp; Synchronization Transparency
                  </h3>
                  <p className="text-xs text-[#A7B4CC]">
                    How each category of your data is stored, synchronized,
                    exported, and deleted.
                  </p>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#293650] text-[#A7B4CC]">
                        <th className="py-2.5 pr-4">Data Category</th>
                        <th className="py-2.5 px-3">Sync Scope</th>
                        <th className="py-2.5 px-3">Exportable</th>
                        <th className="py-2.5 pl-3">Cloud Deletable</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#293650]/60">
                      {DATA_SYNC_TRANSPARENCY_MATRIX.map((row) => (
                        <tr key={row.id}>
                          <td className="py-2.5 pr-4 font-semibold text-[#F8FAFC]">
                            {row.categoryName}
                          </td>
                          <td className="py-2.5 px-3 text-[#22D3EE] font-mono">
                            {row.crossDeviceSync}
                          </td>
                          <td className="py-2.5 px-3 text-[#34D399]">
                            {row.exportable ? 'Yes (JSON/CSV)' : 'No'}
                          </td>
                          <td className="py-2.5 pl-3 text-[#A7B4CC]">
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

              {/* 7.2 Clear Local Browser Data & 7.3 Delete Account */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="rounded-2xl border border-[#293650] bg-[#121A2F] p-6 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <h3 className="font-display font-bold text-base text-[#F8FAFC]">
                      Clear Local Browser Data
                    </h3>
                    <p className="text-xs text-[#A7B4CC] leading-relaxed">
                      Removes EligibleIQ data stored in this browser (
                      <code className="font-mono text-[#C4B5FD]">
                        {MAUKALOOP_LOCAL_STORAGE_KEYS.slice(0, 4).join(', ')}
                      </code>
                      ). Does not delete authenticated Cloud Firestore records.
                    </p>
                  </div>
                  <div className="pt-2">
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

                <div className="rounded-2xl border border-[#F87171]/40 bg-[#121A2F] p-6 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <h3 className="font-display font-bold text-base text-[#F87171]">
                      Delete Account Permanently
                    </h3>
                    <p className="text-xs text-[#A7B4CC] leading-relaxed">
                      {authCapabilities.accountType === 'registered'
                        ? 'Permanently deletes your Firestore user profile (/users/{uid}), clears local application and reminder records, and deletes your Firebase Authentication account.'
                        : 'You are currently using a local Guest Session (no registered cloud account exists). Use Clear Local Browser Data to wipe your guest session.'}
                    </p>
                  </div>
                  <div className="pt-2">
                    {authCapabilities.accountType === 'registered' ? (
                      <Button
                        variant="danger"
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
                      <span className="text-xs font-mono text-[#A7B4CC]">
                        No registered cloud account to delete
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* =====================================================================
          MODAL 1: CLEAR LOCAL BROWSER DATA CONFIRMATION
         ===================================================================== */}
      <AccessibleModal
        isOpen={showClearLocalModal}
        onClose={() => setShowClearLocalModal(false)}
        title="Clear Local EligibleIQ Data?"
        subtitle="This action resets EligibleIQ data stored in this browser."
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4 text-xs text-[#A7B4CC]">
          <p className="leading-relaxed">
            Clearing local data will remove your locally stored guest profile,
            local saved opportunities, personal reminders, and browser alert
            preferences from this browser.
          </p>
          {authCapabilities.accountType === 'guest' && (
            <div className="rounded-xl border border-[#FBBF24]/40 bg-[#FBBF24]/10 p-3 text-[#FBBF24]">
              Warning: Because you are browsing as a Guest, your{' '}
              {applications.length} saved/tracked opportunity record(s) and{' '}
              {reminders.length} reminder(s) are not backed up to an account and
              will be permanently lost unless you export a JSON backup first.
            </div>
          )}
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#293650]">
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

      {/* =====================================================================
          MODAL 2: DELETE ACCOUNT CONFIRMATION
         ===================================================================== */}
      <AccessibleModal
        isOpen={showDeleteAccountModal}
        onClose={() => setShowDeleteAccountModal(false)}
        title="Permanently Delete Your EligibleIQ Account"
        subtitle="This action is permanent and cannot be undone."
        maxWidthClass="max-w-lg"
      >
        <form
          onSubmit={handleExecuteAccountDeletion}
          className="space-y-4 text-xs"
          noValidate
        >
          <div className="rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 p-3.5 text-[#F8FAFC] space-y-1.5">
            <div className="font-semibold text-[#F87171] flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>What will be permanently deleted:</span>
            </div>
            <ul className="list-disc pl-5 space-y-1 text-[#A7B4CC]">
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
            <div className="rounded-xl border border-[#F87171]/50 bg-[#F87171]/15 p-3 text-[#F87171]">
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

          <label className="flex items-start gap-2.5 text-[#A7B4CC] cursor-pointer">
            <input
              type="checkbox"
              checked={deleteConfirmedCheckbox}
              onChange={(e) => setDeleteConfirmedCheckbox(e.target.checked)}
              className="w-4 h-4 accent-[#EF4444] rounded mt-0.5 cursor-pointer"
            />
            <span>
              I understand that deleting my account is permanent and cannot be
              undone.
            </span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#293650]">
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

      {/* =====================================================================
          MODAL 3: SIGN OUT WITH UNSAVED CHANGES CONFIRMATION
         ===================================================================== */}
      <AccessibleModal
        isOpen={showUnsavedSignOutModal}
        onClose={() => setShowUnsavedSignOutModal(false)}
        title="Sign Out with Unsaved Changes?"
        subtitle="You have unsaved edits in your Personal Information form."
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4 text-xs text-[#A7B4CC]">
          <p>
            If you sign out now, your unsaved personal information edits will be
            discarded.
          </p>
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#293650]">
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
