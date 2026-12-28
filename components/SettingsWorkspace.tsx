'use client';
import {SharingControls} from './StudentInsights';

import React, { useState, useMemo, useEffect } from 'react';
import { User as UserIcon, Bell, Eye, Sliders, Lock, Database, Sun, Moon, Check, Download, LogOut, ArrowUpRight, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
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
  TrackedApplication, WorkMode, OpportunityCategory,
  OPPORTUNITY_CATEGORIES,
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
  buildUserDataExportPayload,
  buildApplicationsAndRemindersCsvExport,
} from '@/lib/settings/settings-engine';
import {
  Button,
  AccessibleModal,
  FormField,
  SelectInput,
} from '@/components/ui/design-system';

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
  'Andaman and Nicobar Islands',
  'Arunachal Pradesh',
  'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu',
  'Ladakh',
  'Lakshadweep',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Puducherry',
  'Sikkim',
  'Tripura',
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

  onSaveProfile: persist,
  onClearLocalData,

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


  const values = {
    displayName: profile.displayName || authenticatedUserSummary?.displayName || '',
    headline: profile.headline || '',
    homeState: profile.homeState || 'Not specified',
    portfolioUrl: profile.portfolioUrl || '',
    githubUrl: profile.githubUrl || '',
    linkedInUrl: profile.linkedInUrl || '',
  };
  const [edits, setEdits] = useState<Partial<typeof values>>({});
  const accountDraft = {...values, ...edits};
  const hasUnsavedAccountChanges = Object.keys(edits).some(k => accountDraft[k as keyof typeof values] !== values[k as keyof typeof values]);
  const [accountErrors, setAccountErrors] = useState<Record<string,string>>({});
  const [failure, setFailure] = useState('');
  const onSaveProfile = async (next: StudentProfile) => {
    setFailure('');
    try {
      await persist(next);
      onShowToast(authenticatedUserSummary ? 'Settings saved.' : 'Saved on this device.');
      return true;
    } catch {
      setFailure(authenticatedUserSummary && !authenticatedUserSummary.emailVerified
        ? 'Verify your email before saving changes.'
        : 'Couldn’t save your changes. Please try again.');
      return false;
    }
  };
  async function saveAccount(e: React.FormEvent) {
    e.preventDefault();
    const result = validateAccountPersonalInfo(accountDraft);
    setAccountErrors(result.errors);
    if (!result.valid) return;
    const clean = Object.fromEntries(Object.entries(accountDraft).map(([key,value])=>[key,value.trim()]));
    if (await onSaveProfile({...profile,...clean})) setEdits({});
  }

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
  const [showUnsavedSignOutModal, setShowUnsavedSignOutModal] = useState(false);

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
        'Couldn’t show a test alert. Check your browser permissions.'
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
      const msg = 'Try again later to reset your password.';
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
      onShowToast(`Exported ${filename}`);
    } catch {
      onShowToast('Failed to generate CSV export. Please try again.');
    }
  };

  const initials = useMemo(() => {
    const name =
      profile.displayName || authenticatedUserSummary?.displayName || 'Student';
    return (
      name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || '')
        .join('') || 'EQ'
    );
  }, [authenticatedUserSummary?.displayName, profile.displayName]);

  const preview = publicProfilePreview;
  const guest = !authenticatedUserSummary;
  const percent = passportCompleteness.overallPercentage;
  const panel = "rounded-3xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] shadow-sm";
  const muted = "text-sm text-[var(--eiq-muted)]";
  const input = "mt-1.5 w-full rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-surface)] px-3 py-2.5 font-normal focus:outline-2 focus:outline-indigo-500";
  const button = "inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold motion-safe:transition hover:shadow-md motion-safe:active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed";
  const primary = button+" bg-indigo-700 text-white hover:bg-indigo-800";
  const secondary = button+" border border-[var(--eiq-border)] hover:bg-indigo-400/10";
  function toggle(label:string, checked:boolean, change:()=>void) {
    return <button type="button" role="switch" aria-checked={checked} onClick={change} className="flex w-full items-center justify-between gap-3 py-3 text-left text-sm font-semibold">
      {label}<span className={"flex h-6 w-11 shrink-0 items-center rounded-full p-1 transition-colors "+(checked?'bg-indigo-600':'bg-slate-500')}>
      <span className={"size-4 rounded-full bg-white shadow motion-safe:transition-transform "+(checked?'translate-x-5':'')}/></span>
    </button>;
  }
  function choice(label:string, selected:boolean, change:()=>void) {
    return <button key={label} type="button" aria-pressed={selected} onClick={change} className={selected?primary:secondary}>{selected && <Check size={15}/>}{label}</button>;
  }

  return (<div data-testid="settings-workspace" className="mx-auto max-w-5xl space-y-5 text-[var(--eiq-ink)]">
    <header className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-gradient-to-br from-indigo-950 via-indigo-800 to-violet-600 p-5 text-white shadow-lg sm:p-7">
      <div className="flex min-w-0 items-center gap-4">
        <span className="grid size-14 shrink-0 place-items-center rounded-2xl border border-white/40 bg-white/15 text-xl font-bold shadow-lg">{initials}</span>
        <div className="min-w-0"><h1 className="font-display text-3xl font-extrabold tracking-tight">Settings</h1>
        <p className="mt-1 break-all text-sm text-indigo-100">{authenticatedUserSummary?.email || 'Guest · This device only'}</p></div>
      </div>
      <button onClick={()=>onOpenPassport()} className={button+" border border-white/25 bg-white/10 hover:bg-white/20"}>
        <span className="rounded-full p-1" style={{background:'conic-gradient(#5eead4 '+percent+'%, #ffffff33 0)'}}>
          <span className="grid size-10 place-items-center rounded-full bg-indigo-950 text-xs">{percent}%</span>
        </span> Edit Passport <ArrowUpRight size={16}/>
      </button>
    </header>
    <div className="grid items-start gap-4 md:grid-cols-[215px_minmax(0,1fr)]">
      <nav aria-label="Settings" className={panel+" grid grid-cols-3 gap-1 p-2 md:grid-cols-1"}>
        {SETTINGS_SECTIONS.map(({id,shortLabel})=><button type="button" key={id} aria-current={activeSection===id?'page':undefined}
          onClick={()=>setActiveSection(id)}
          className={"flex flex-col items-center gap-2 rounded-2xl px-1 py-3 text-xs font-bold motion-safe:transition motion-safe:active:scale-95 md:flex-row md:px-4 md:text-sm "+(activeSection===id?'bg-indigo-700 text-white shadow-md':'hover:bg-indigo-400/10')}>
          {SECTION_ICONS[id]}{shortLabel}</button>)}
      </nav>
      <section className={panel+" min-w-0 p-5 sm:p-7"}>
        <div className="mb-5 flex items-center justify-between gap-2">
          <h2 className="font-display text-2xl font-bold tracking-tight">{activeSectionMeta.shortLabel}</h2>
          <span role="status" className={muted}>{isSavingProfile?'Saving…':''}</span>
        </div>
        {failure && <p role="alert" className="mb-4 rounded-xl bg-rose-400/15 p-3 text-sm">{failure}</p>}
        <fieldset disabled={isSavingProfile} key={activeSection} className="min-w-0 space-y-5 motion-safe:animate-[settingsIn_.24s_ease-out]">
          <style>{'@keyframes settingsIn{from{opacity:0;transform:translateY(5px)}}'}</style>
          {activeSection==='account' && <>
            {guest && <button className={secondary} onClick={()=>onOpenSignIn('login')}>Sign in to save across devices</button>}
            <form onSubmit={saveAccount} className="grid gap-4 sm:grid-cols-2">
              {([['displayName','Full name'],['homeState','Home state'],['headline','Professional headline'],['portfolioUrl','Portfolio'],['githubUrl','GitHub'],['linkedInUrl','LinkedIn']] as const).map(([key,label])=>{
                const props={className:input,value:accountDraft[key],onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLSelectElement>)=>{
                  setEdits({...edits,[key]:e.target.value});
                  setAccountErrors({...accountErrors,[key]:''});
                }};
                return <label key={key} className="min-w-0 text-sm font-semibold">{label}
                  {key==='homeState'?<select {...props}>{Array.from(new Set([...INDIAN_STATES_AND_REGIONS,accountDraft.homeState])).map(st=><option key={st}>{st}</option>)}</select>:
                  <input {...props} placeholder={key.endsWith('Url')?'https://…':key==='headline'?'e.g. Design student at NID':'Your name'}/>}
                  {accountErrors[key] && <span role="alert" className="block pt-1 text-xs text-rose-600">{accountErrors[key]}</span>}
                </label>;
              })}
              <div className="flex gap-2 sm:col-span-2">
                <button className={primary} disabled={!hasUnsavedAccountChanges}>Save changes</button>
                {hasUnsavedAccountChanges && <button type="button" className={secondary} onClick={()=>{setEdits({});setAccountErrors({});setFailure('')}}>Discard</button>}
              </div>
            </form>
            <p className={muted}>Edit your education, skills and goals in your Passport.</p>
          </>}
          {activeSection==='profile_visibility' && <>
            <p className={muted}>Choose what to include in your preview. Nothing is published.</p>
            {toggle('Show profile preview',preview.isPublic,()=>handleSetVisibilityMode(preview.isPublic?'private':'public_preview'))}
            {preview.isPublic && <>
              <div className="space-y-1 break-words rounded-2xl bg-indigo-400/10 p-4 text-sm">
                <h3 className="font-bold">{preview.avatarInitials} {preview.displayName}</h3>
                {[preview.headline, Object.values(preview.educationSummary||{}).filter(Boolean).join(' · '),preview.skills?.join(', '),preview.experienceSummary,preview.certifications?.join(', '),preview.academicAchievements, ...Object.values(preview.professionalLinks||{}),preview.careerGoals,preview.interests?.join(', ')].filter(Boolean).map((value,i)=><p key={i}>{value}</p>)}
              </div>
              <div className="grid gap-x-6 sm:grid-cols-2">{(                        [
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
).map(({key,label})=><div key={key}>{toggle(label,activePublicFields[key],()=>handleTogglePublicField(key))}</div>)}</div>
            </>}
          </>}

          {activeSection==='notifications' && <>
            <div className="divide-y divide-[var(--eiq-border)]">
              {NOTIFICATION_CATEGORY_META.map(cat=><div key={cat.key}>{toggle(cat.label,activeNotificationCategories[cat.key],()=>handleToggleNotificationCategory(cat.key))}</div>)}
            </div>
            <label className="block text-sm font-semibold">In-app digest
              <select className={input} value={profile.digestFrequency} onChange={e=>void onSaveProfile({...profile,digestFrequency:e.target.value as StudentProfile['digestFrequency']})}>
                {DIGEST_FREQUENCY_OPTIONS.map(opt=><option key={opt.value} value={opt.value}>{opt.label}</option>)}
              </select>
            </label>
            <form className="rounded-2xl bg-indigo-400/10 px-4" onSubmit={handleSaveQuietHours}>
              {toggle('Quiet hours · '+(profile.timezone||'IST'),quietEnabled,()=>{setQuietEnabled(!quietEnabled);setQuietError(null)})}
              {quietEnabled && <div className="grid grid-cols-2 gap-3 pb-3 text-sm">
                <label>From<input required className={input} type="time" value={quietStart} onChange={e=>setQuietStart(e.target.value)}/></label>
                <label>Until<input required className={input} type="time" value={quietEnd} onChange={e=>setQuietEnd(e.target.value)}/></label>
              </div>}
              {quietError && <p role="alert">{quietError}</p>}
              {(quietEnabled || parsedQuietHours.enabled) && <button className={primary+' mb-4'}>{quietEnabled?'Save hours':'Turn off quiet hours'}</button>}
            </form>
            {isClientWebPushConfigured() && browserNotificationPermission!=='unsupported' && <>
              {browserNotificationPermission==='denied'?<p className={muted}>Allow notifications in your browser to receive alerts here.</p>:
                toggle('Browser alerts',browserNotificationsEnabled,browserNotificationsEnabled?onDisableBrowserNotifications:onRequestBrowserNotifications)}
              {browserNotificationsEnabled && browserNotificationPermission==='granted' && <button className={secondary} onClick={handleSendTestBrowserNotification}>Send test alert</button>}
            </>}
          </>}
          {activeSection==='preferences' && <>
            <h3 className="font-bold">Appearance</h3>
            <div className="grid grid-cols-2 gap-3">
              {(['light','dark'] as const).map(mode=><button key={mode} aria-pressed={currentTheme===mode} className={currentTheme===mode?primary:secondary} onClick={()=>handleThemeSelection(mode)}>
                {mode==='light'?<><Sun size={18}/> Light</>:<><Moon size={18}/> Dark</>}</button>)}
            </div>
            <h3 className="font-bold">Work mode</h3>
            <div className="flex flex-wrap gap-2">{(['Remote','Hybrid','On-site'] as WorkMode[]).map(mode=>{
              const list=profile.preferredWorkModes||[];
              return choice(mode,list.includes(mode),()=>onSaveProfile({...profile,preferredWorkModes:list.includes(mode)?list.filter(x=>x!==mode):[...list,mode]}));
            })}</div>
            <details><summary className="cursor-pointer font-bold">Opportunity types · {profile.interests?.length||0}</summary>
              <div className="mt-3 flex flex-wrap gap-2">{OPPORTUNITY_CATEGORIES.map((cat:OpportunityCategory)=>{
                const list=profile.interests||[];
                return choice(cat,list.includes(cat),()=>onSaveProfile({...profile,interests:list.includes(cat)?list.filter(x=>x!==cat):[...list,cat]}));
              })}</div>
            </details>
            <details><summary className="cursor-pointer font-bold">Locations · {profile.preferredLocations?.length||0}</summary>
              <div className="mt-3 flex flex-wrap gap-2">{Array.from(new Set([...INDIAN_LOCATION_OPTIONS,...(profile.preferredLocations||[])])).map(loc=>{
                const list=profile.preferredLocations||[];
                return choice(loc,list.includes(loc),()=>onSaveProfile({...profile,preferredLocations:list.includes(loc)?list.filter(x=>x!==loc):[...list,loc]}));
              })}</div>
            </details>
            <div className="grid gap-3 sm:grid-cols-2">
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


            </div>
          </>}
          {activeSection==='security' && (guest?<button className={primary} onClick={()=>onOpenSignIn('login')}>Sign in</button>:<>
            <p className="flex items-center gap-2 font-bold"><ShieldCheck size={20}/>{authenticatedUserSummary.emailVerified?'Email verified':'Email verification pending'}</p>
            {user && !user.emailVerified && <button className={secondary} disabled={isSendingVerification||verificationCooldown>0} onClick={handleResendVerificationEmail}>{verificationCooldown?'Retry in '+verificationCooldown+'s':'Send verification email'}</button>}
            {user && authCapabilities.canChangePasswordInApp ? <form onSubmit={handlePasswordChange} className="space-y-3">
              {([['currentPassword','Current password',currentPassword,setCurrentPassword],['newPassword','New password',newPassword,setNewPassword],['confirmPassword','Confirm password',confirmPassword,setConfirmPassword]] as const).map(([key,label,value,set])=>
                <label key={key} className="block text-sm">{label}<input className={input} type={showPasswords?'text':'password'} autoComplete={key==='currentPassword'?'current-password':'new-password'} value={value} onChange={e=>set(e.target.value)}/>{passwordErrors[key]}</label>)}
              {toggle('Show passwords',showPasswords,()=>setShowPasswords(!showPasswords))}
              <button className={primary} disabled={isUpdatingPassword}>Change password</button>
              {auth && authCapabilities.canSendPasswordReset && <button type="button" className={secondary} disabled={isSendingReset} onClick={handleSendPasswordReset}>Email reset link</button>}
            </form>:authCapabilities.hasGoogleProvider?<a className={secondary} href="https://myaccount.google.com/security" target="_blank" rel="noopener noreferrer">Google account security <ArrowUpRight size={16}/></a>:
            <p className={muted}>Forgot your password? Choose “Forgot password” at sign-in to get a one-time code by email.</p>}
            {passwordFeedback && <p role="status">{passwordFeedback.message}</p>}
            <button className={button+' bg-rose-700 text-white'} onClick={()=>hasUnsavedAccountChanges?setShowUnsavedSignOutModal(true):onSignOut()}><LogOut size={16}/> Sign out</button>
          </>)}
          {activeSection==='privacy_data' && <>
            <SharingControls/>
            <h3 className="font-bold">Download your data</h3>
            <p className={muted}>{applications.length} tracked applications · {reminders.length} reminders</p>
            <div className="flex flex-wrap gap-2">
              <button className={primary} onClick={handleExportJson}><Download size={16}/> Backup · JSON</button>
              <button className={secondary} onClick={handleExportCsv}><Download size={16}/> Tracker · CSV</button>
            </div>
            <div data-testid="settings-danger-zone" className="space-y-3 rounded-2xl bg-rose-400/10 p-4">
              <p className={muted}>Remove saved data from this browser. Your account stays active.</p>
              <button className={button+' bg-rose-700 text-white'} onClick={()=>setShowClearLocalModal(true)}>Clear browser data</button>
            </div>
            {!guest && <Link className={secondary} href="/help">Get help with account deletion <ArrowUpRight size={16}/></Link>}
          </>}
        </fieldset>
      </section>
    </div>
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
                setEdits({});
                setAccountErrors({});
                if (guest) setQuietEnabled(false);
                setShowClearLocalModal(false);
              }}
            >
              Confirm &amp; Clear Local Data
            </Button>
          </div>
        </div>
      </AccessibleModal>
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
              Keep editing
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
