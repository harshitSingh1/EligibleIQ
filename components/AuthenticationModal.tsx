'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Chrome,
  Clock,
  Info,
  Loader2,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import BrandLogo from '@/components/BrandLogo';
import {
  AuthenticatedUserSummary,
  AuthMachineState,
  AuthMethodTab,
  AuthReturnContext,
  AuthViewMode,
  GuestMigrationReport,
  ProviderConfigurationRequirement,
} from '@/lib/auth/auth-types';
import {
  AuthFlowController,
  isAuthStateBusy,
} from '@/lib/auth/auth-state-machine';
import { firebaseAuthAdapter } from '@/lib/auth/firebase-auth-adapter';
import { trapDialogFocusKeyDown } from '@/components/ui/design-system';

interface AuthenticationModalProps {
  isOpen: boolean;
  onClose: () => void;
  controller?: AuthFlowController;
  returnContext?: AuthReturnContext | string | null;
  currentUser?: AuthenticatedUserSummary | null;
  authenticatedUser?: AuthenticatedUserSummary | null;
  providerCapabilities?: Record<string, ProviderConfigurationRequirement>;
  lastMigrationReport?: GuestMigrationReport | null;
  migrationReport?: GuestMigrationReport | null;
  isProfileIncomplete?: boolean;
  trackedAppsCount?: number;
  initialMode?: AuthViewMode;
  initialMethod?: AuthMethodTab;
  onUserAuthenticated?: (
    user: AuthenticatedUserSummary,
    returnContext: AuthReturnContext | null
  ) => Promise<void> | void;
  onUserSignedOut?: () => Promise<void> | void;
  onSignOut?: () => Promise<void> | void;
  onNavigateToPassport?: () => void;
  onNavigateToTracker?: () => void;
}

export default function AuthenticationModal({
  isOpen,
  onClose,
  controller: externalController,
  returnContext: rawReturnContext = null,
  currentUser: currentUserProp,
  authenticatedUser,
  lastMigrationReport: lastMigrationReportProp,
  migrationReport,
  initialMode,
  onUserAuthenticated,
  onUserSignedOut,
  onSignOut,
  onNavigateToPassport,
  onNavigateToTracker,
}: AuthenticationModalProps) {
  const currentUser = currentUserProp ?? authenticatedUser ?? null;
  const lastMigrationReport = lastMigrationReportProp ?? migrationReport ?? null;
  const returnContext: AuthReturnContext | null = useMemo(() => {
    if (!rawReturnContext) return null;
    if (typeof rawReturnContext === 'string') {
      return { intentLabel: rawReturnContext };
    }
    return rawReturnContext;
  }, [rawReturnContext]);

  const [fallbackController] = useState(
    () =>
      new AuthFlowController(firebaseAuthAdapter, {
        user: currentUser,
        status: currentUser ? 'authenticated' : 'idle',
        mode: initialMode || (currentUser ? 'account_summary' : 'login'),
        returnContext,
      })
  );
  const controller = externalController ?? fallbackController;

  const [machineState, setMachineState] = useState<AuthMachineState>(() =>
    controller.getState()
  );

  // Controlled form inputs for strictly Email confirmation link + OTP (no password or phone fields)
  const [emailInput, setEmailInput] = useState(
    () => controller.getState().email || ''
  );
  const [otpCodeInput, setOtpCodeInput] = useState('');
  const [cooldownLeft, setCooldownLeft] = useState(0);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const otpInputRef = useRef<HTMLInputElement | null>(null);
  const prevMachineEmailRef = useRef<string>(controller.getState().email || '');
  const prevIsOpenRef = useRef<boolean>(false);
  const prevInitialModeRef = useRef<AuthViewMode | undefined>(initialMode);

  // Subscribe to AuthFlowController state updates once per controller instance
  useEffect(() => {
    const unsubscribe = controller.subscribe((next) => {
      setMachineState(next);
      if (next.email && next.email !== prevMachineEmailRef.current) {
        prevMachineEmailRef.current = next.email;
        setEmailInput(next.email);
      }
    });
    return () => {
      unsubscribe();
    };
  }, [controller]);

  // Sync external user changes
  useEffect(() => {
    controller.syncExternalAuthUser(currentUser);
  }, [controller, currentUser]);

  // Sync returnContext
  useEffect(() => {
    controller.setReturnContext(returnContext);
  }, [controller, returnContext]);

  // Sync modal mode on open/close transitions and explicit initialMode changes
  useEffect(() => {
    const wasOpen = prevIsOpenRef.current;
    const prevInitialMode = prevInitialModeRef.current;
    prevIsOpenRef.current = isOpen;
    prevInitialModeRef.current = initialMode;

    if (isOpen && !wasOpen) {
      if (initialMode) {
        controller.setMode(initialMode);
      } else if (currentUser) {
        const currentMode = controller.getState().mode;
        if (currentMode !== 'verification_success') {
          controller.setMode('account_summary');
        }
      } else {
        const currentMode = controller.getState().mode;
        if (currentMode !== 'link_expired' && currentMode !== 'resend_link') {
          controller.setMode('login');
        }
      }
    } else if (isOpen && initialMode && initialMode !== prevInitialMode) {
      controller.setMode(initialMode);
    } else if (!isOpen && wasOpen) {
      controller.cancelCurrentOperation();
    }
  }, [isOpen, currentUser, initialMode, controller]);

  // Focus management when switching between email entry and Check Your Email / OTP entry
  useEffect(() => {
    if (!isOpen) return;
    if (machineState.mode === 'otp_entry') {
      const timer = window.setTimeout(() => otpInputRef.current?.focus(), 60);
      return () => window.clearTimeout(timer);
    }
    if (
      machineState.mode === 'link_expired' ||
      machineState.mode === 'resend_link'
    ) {
      const timer = window.setTimeout(() => emailInputRef.current?.focus(), 60);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen, machineState.mode]);

  // 1-second ticker for OTP resend cooldown timer
  useEffect(() => {
    if (!machineState.resendAvailableAt) {
      const resetTimer = window.setTimeout(() => setCooldownLeft(0), 0);
      return () => window.clearTimeout(resetTimer);
    }

    const updateTimer = () => {
      const remainingMs = machineState.resendAvailableAt! - Date.now();
      if (remainingMs <= 0) {
        setCooldownLeft(0);
      } else {
        setCooldownLeft(Math.ceil(remainingMs / 1000));
      }
    };

    const immediateTimer = window.setTimeout(updateTimer, 0);
    const interval = window.setInterval(updateTimer, 500);
    return () => {
      window.clearTimeout(immediateTimer);
      window.clearInterval(interval);
    };
  }, [machineState.resendAvailableAt]);

  // Close on Escape key, trap Tab/Shift+Tab focus, and restore trigger focus on close
  useEffect(() => {
    if (!isOpen) return;
    const previousActive =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    if (
      machineState.mode !== 'otp_entry' &&
      machineState.mode !== 'link_expired' &&
      machineState.mode !== 'resend_link'
    ) {
      closeButtonRef.current?.focus();
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (isAuthStateBusy(controller.getState().status)) {
          controller.cancelCurrentOperation();
        }
        onClose();
        return;
      }
      trapDialogFocusKeyDown(dialogRef.current, e);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (previousActive?.isConnected) {
        previousActive.focus();
      }
    };
  }, [isOpen, controller, onClose, machineState.mode]);

  const isBusy = isAuthStateBusy(machineState.status);

  const intentBannerText = useMemo(() => {
    if (!returnContext?.intentLabel) {
      return 'Sign in to sync your tracked applications, saved opportunities, and deadline alerts across devices.';
    }
    return returnContext.intentLabel;
  }, [returnContext]);

  if (!isOpen) return null;

  const handleDismissModal = () => {
    if (isAuthStateBusy(controller.getState().status)) {
      controller.cancelCurrentOperation();
    }
    onClose();
  };

  const handleCancelInFlight = () => {
    controller.cancelCurrentOperation();
  };

  const handleGoogleSignIn = async () => {
    if (isBusy) return;
    const user = await controller.signInWithGoogle();
    if (user && user.uid && user.emailVerified === true) {
      await onUserAuthenticated?.(user, returnContext);
    }
  };

  const handleSendEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    setOtpCodeInput('');
    await controller.requestEmailOtp(emailInput || machineState.email);
  };

  const handleResendEmailOtp = async () => {
    if (cooldownLeft > 0 || isBusy) return;
    setOtpCodeInput('');
    await controller.requestEmailOtp(emailInput || machineState.email);
  };

  const handleVerifyEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    const user = await controller.verifyEmailOtp(otpCodeInput);
    if (user && user.uid && user.emailVerified === true) {
      await onUserAuthenticated?.(user, returnContext);
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text') || '';
    const digitsOnly = pasted.replace(/\D/g, '').slice(0, 6);
    if (digitsOnly.length > 0) {
      e.preventDefault();
      setOtpCodeInput(digitsOnly);
      if (machineState.error) {
        controller.clearError();
      }
    }
  };

  const handleSignOut = async () => {
    if (isBusy) return;
    const ok = await controller.signOut();
    if (ok) {
      await (onUserSignedOut ?? onSignOut)?.();
    }
  };

  const isVerifiedAccountView =
    (machineState.mode === 'account_summary' ||
      machineState.mode === 'verification_success') &&
    Boolean(machineState.user);

  const isExpiredOrResendView =
    machineState.mode === 'link_expired' || machineState.mode === 'resend_link';

  return (
    <div
      ref={dialogRef}
      className="eiq-auth-dialog student-journey fixed inset-0 z-50 flex items-center justify-center bg-[#100d20]/70 backdrop-blur-sm p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="maukaloop-auth-modal-title"
    >
      <div className="eiq-auth-panel relative w-full max-w-md rounded-2xl border border-[#e9e2f5] dark:border-[#403653] bg-[#fffcf8] dark:bg-[#1b1630] text-[#17132d] dark:text-[#f8f5ff] shadow-2xl overflow-hidden my-auto">
        {/* Top Accent Line */}
        <div className="h-1 w-full bg-gradient-to-r from-[#5835dc] via-[#68c7ff] to-[#ff6686]" />

        {/* Header */}
        <div className="flex items-start justify-between px-6 pt-5 pb-4 border-b border-[#e9e2f5] dark:border-[#403653]">
          <div className="flex items-start gap-3">
            <BrandLogo size="md" showWordmark={false} />
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-[#5835dc] dark:text-[#b7a2ff]">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>
                  {isVerifiedAccountView
                    ? 'Verification Successful'
                    : machineState.mode === 'otp_entry'
                      ? 'Check Your Email'
                      : isExpiredOrResendView
                        ? 'Email Link Recovery'
                        : 'Your career starts here'}
                </span>
              </div>
              <h2
                id="maukaloop-auth-modal-title"
                className="sj-title mt-1 text-lg font-bold text-[#17132d] dark:text-[#f8f5ff] tracking-tight flex items-center gap-1.5"
              >
                {machineState.mode === 'verification_success' && machineState.user ? (
                  'Verification Successful'
                ) : machineState.mode === 'account_summary' && machineState.user ? (
                  <>
                    <span>Your EligibleIQ</span>
                    <em className="sj-serif-accent text-[#5835dc] dark:text-[#b7a2ff]">Account</em>
                  </>
                ) : machineState.mode === 'otp_entry' ? (
                  'Check Your Email'
                ) : machineState.mode === 'link_expired' ? (
                  'Verification Link Expired'
                ) : machineState.mode === 'resend_link' ? (
                  'Resend Confirmation Link'
                ) : (
                  'Welcome to EligibleIQ'
                )}
              </h2>
            </div>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={handleDismissModal}
            aria-label="Close authentication dialog"
            className="rounded-xl p-1.5 text-[#7c7491] dark:text-[#a69cc2] hover:text-[#17132d] dark:hover:text-[#f8f5ff] hover:bg-[#f5f0ff] dark:hover:bg-[#27203e] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          {/* Context / Intent Banner */}
          {!isVerifiedAccountView && !isExpiredOrResendView && (
            <div className="rounded-xl border border-[#e9e2f5] dark:border-[#403653] bg-[#f5f0ff] dark:bg-[#27203e] px-3.5 py-2.5 text-xs text-[#4b4460] dark:text-[#d0c7e8] flex items-start gap-2.5">
              <Sparkles className="w-4 h-4 text-[#5835dc] dark:text-[#b7a2ff] shrink-0 mt-0.5" />
              <div>
                <p className="font-medium text-[#17132d] dark:text-[#f8f5ff]">
                  {intentBannerText}
                </p>
                <p className="text-[11px] text-[#7c7491] dark:text-[#a69cc2] mt-0.5">
                  No password needed. Guest progress is synced when your account connection succeeds.
                </p>
              </div>
            </div>
          )}

          {/* Error Banner */}
          {machineState.error && (
            <div
              role="alert"
              className="rounded-xl border border-[#ff6686]/40 bg-[#ff6686]/10 p-3.5 text-xs text-[#a11d42] dark:text-[#ffb4c4] space-y-2"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-[#e11d48] dark:text-[#ff6686] shrink-0 mt-0.5" />
                <div className="space-y-1 flex-1">
                  <p className="font-medium text-[#17132d] dark:text-[#f8f5ff]">
                    {machineState.error.message}
                  </p>
                  <p className="text-[11px] text-[#a11d42]/80 dark:text-[#ffb4c4]/80 font-mono">
                    Code: {machineState.error.code}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Info / Status Message Banner (never shown simultaneously with error) */}
          {!machineState.error && machineState.infoMessage && (
            <div
              role="status"
              className="rounded-xl border border-[#68c7ff]/40 bg-[#68c7ff]/10 px-3.5 py-2.5 text-xs text-[#0369a1] dark:text-[#68c7ff] flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 text-[#0284c7] dark:text-[#68c7ff] shrink-0" />
              <span>{machineState.infoMessage}</span>
            </div>
          )}

          {/* =================================================================
              VIEW 1: VERIFICATION SUCCESSFUL & AUTHENTICATED ACCOUNT SUMMARY
          ================================================================== */}
          {isVerifiedAccountView && machineState.user ? (
            <div
              className="space-y-4"
              data-testid="auth-verification-successful-screen"
            >
              <div className="rounded-xl border border-[#68c7ff]/35 bg-[#f5f0ff] dark:bg-[#27203e] p-4 flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-[#5835dc]/15 border border-[#5835dc]/35 flex items-center justify-center text-[#5835dc] dark:text-[#b7a2ff] shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div className="space-y-0.5">
                  <p className="text-sm font-semibold text-[#17132d] dark:text-[#f8f5ff]">
                    Verification Successful
                  </p>
                  <p className="text-xs text-[#4b4460] dark:text-[#d0c7e8]">
                    {machineState.user.canAccessFirestoreDirectly
                      ? 'Your EligibleIQ identity is verified and your Opportunity Passport, saved collections, and application tracker are synced.'
                      : 'Your EligibleIQ identity is verified and your authenticated session is active.'}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-[#e9e2f5] dark:border-[#403653] bg-[#f5f0ff]/60 dark:bg-[#27203e]/70 p-4 space-y-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-[#5835dc]/15 border border-[#5835dc]/30 flex items-center justify-center text-[#5835dc] dark:text-[#b7a2ff] font-semibold text-sm">
                    {(
                      machineState.user.displayName ||
                      machineState.user.email ||
                      'U'
                    )
                      .slice(0, 2)
                      .toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-[#17132d] dark:text-[#f8f5ff] truncate">
                      {machineState.user.displayName || 'EligibleIQ Scholar'}
                    </p>
                    <p className="text-xs text-[#4b4460] dark:text-[#a69cc2] truncate">
                      {machineState.user.email || 'Verified Account'}
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-[#68c7ff]/15 text-[#0284c7] dark:text-[#68c7ff] border border-[#68c7ff]/35">
                    Verified
                  </span>
                </div>

                <div className="pt-2 border-t border-[#e9e2f5] dark:border-[#403653] grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-[#fffcf8] dark:bg-[#17122a] p-2.5 border border-[#e9e2f5] dark:border-[#403653]">
                    <span className="text-[#7c7491] dark:text-[#a69cc2] block text-[11px]">
                      Identity ID
                    </span>
                    <span className="font-mono text-[#17132d] dark:text-[#d0c7e8] text-[11px] truncate block mt-0.5">
                      {machineState.user.uid.slice(0, 14)}...
                    </span>
                  </div>
                  <div className="rounded-lg bg-[#fffcf8] dark:bg-[#17122a] p-2.5 border border-[#e9e2f5] dark:border-[#403653]">
                    <span className="text-[#7c7491] dark:text-[#a69cc2] block text-[11px]">
                      Sign-In Method
                    </span>
                    <span className="font-mono text-[#17132d] dark:text-[#d0c7e8] text-[11px] truncate block mt-0.5">
                      {machineState.user.providerIds.includes('email_otp')
                        ? 'Passwordless Email'
                        : 'Google OAuth'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Guest-to-Account Migration Summary */}
              {lastMigrationReport && (
                <div className="rounded-xl border border-[#e9e2f5] dark:border-[#403653] bg-[#f5f0ff]/50 dark:bg-[#27203e]/50 p-3.5 text-xs space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[#17132d] dark:text-[#f8f5ff] flex items-center gap-1.5">
                      <UserCheck className="w-3.5 h-3.5 text-[#5835dc] dark:text-[#b7a2ff]" />
                      Guest Data &amp; Cloud Sync Status
                    </span>
                    <span
                      className={`text-[11px] font-mono px-1.5 py-0.5 rounded ${
                        lastMigrationReport.syncAvailable
                          ? 'bg-[#68c7ff]/15 text-[#0284c7] dark:text-[#68c7ff]'
                          : 'bg-[#ff6686]/15 text-[#e11d48] dark:text-[#ff6686]'
                      }`}
                    >
                      {lastMigrationReport.syncAvailable
                        ? 'Cloud Synced'
                        : 'Local + Queued'}
                    </span>
                  </div>
                  <p className="text-[#4b4460] dark:text-[#a69cc2] text-[11px]">
                    {lastMigrationReport.syncStatusMessage}
                  </p>
                  <div className="flex items-center gap-4 pt-1 text-[11px] font-mono text-[#7c7491] dark:text-[#a69cc2]">
                    <span>
                      Applications: {lastMigrationReport.applicationsMergedCount}
                    </span>
                    <span>
                      Conflicts Resolved: {lastMigrationReport.conflictsResolvedCount}
                    </span>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 pt-1">
                {onNavigateToPassport && (
                  <button
                    type="button"
                    onClick={() => {
                      onNavigateToPassport();
                      onClose();
                    }}
                    className="rounded-xl border border-[#e9e2f5] dark:border-[#403653] bg-[#f5f0ff] dark:bg-[#27203e] hover:border-[#5835dc]/50 px-3 py-2 text-xs font-semibold text-[#17132d] dark:text-[#f8f5ff] transition-colors"
                  >
                    Open My Profile
                  </button>
                )}
                {onNavigateToTracker && (
                  <button
                    type="button"
                    onClick={() => {
                      onNavigateToTracker();
                      onClose();
                    }}
                    className="rounded-xl border border-[#e9e2f5] dark:border-[#403653] bg-[#f5f0ff] dark:bg-[#27203e] hover:border-[#5835dc]/50 px-3 py-2 text-xs font-semibold text-[#17132d] dark:text-[#f8f5ff] transition-colors"
                  >
                    Open Tracker
                  </button>
                )}
              </div>

              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 rounded-xl bg-[#5835dc] hover:bg-[#4928c4] text-white font-semibold py-2.5 px-4 text-sm transition-colors"
                >
                  Continue to Dashboard
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={isBusy}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#e9e2f5] dark:border-[#403653] hover:border-[#ff6686]/50 hover:bg-[#ff6686]/10 text-[#4b4460] dark:text-[#d0c7e8] hover:text-[#e11d48] dark:hover:text-[#ff6686] py-2.5 px-4 text-sm font-medium transition-colors disabled:opacity-50"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          ) : isExpiredOrResendView ? (
            /* =================================================================
               VIEW 2: LINK EXPIRED & RESEND CONFIRMATION LINK SCREEN
            ================================================================== */
            <div
              className="space-y-4"
              data-testid="auth-link-expired-screen"
            >
              <div
                className="rounded-xl border border-[#ff6686]/35 bg-[#ff6686]/10 p-4 space-y-2"
                data-testid="auth-resend-link-screen"
              >
                <div className="flex items-center gap-2 text-[#e11d48] dark:text-[#ff6686] font-semibold text-sm">
                  <Clock className="w-4 h-4 shrink-0" />
                  <span>
                    {machineState.error?.code === 'AUTH_EMAIL_LINK_ALREADY_USED'
                      ? 'Confirmation Link Already Used'
                      : 'Confirmation Link Expired or Invalid'}
                  </span>
                </div>
                <p className="text-xs text-[#4b4460] dark:text-[#d0c7e8] leading-relaxed">
                  For your security, EligibleIQ email confirmation links are single-use and expire after 10 minutes. Enter your email below to receive a fresh confirmation link and 6-digit backup code.
                </p>
              </div>

              <form onSubmit={handleSendEmailOtp} className="space-y-3" noValidate>
                <div>
                  <label
                    htmlFor="eligibleiq-resend-email-input"
                    className="block text-xs font-medium text-[#4b4460] dark:text-[#d0c7e8] mb-1"
                  >
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#7c7491] dark:text-[#a69cc2] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      ref={emailInputRef}
                      id="eligibleiq-resend-email-input"
                      type="email"
                      autoComplete="email"
                      value={emailInput}
                      onChange={(e) => {
                        setEmailInput(e.target.value);
                        if (machineState.error) {
                          controller.clearError();
                        }
                      }}
                      disabled={isBusy}
                      placeholder="you@example.com"
                      className="w-full rounded-xl border border-[#e9e2f5] dark:border-[#403653] bg-[#f5f0ff]/60 dark:bg-[#17122a] pl-10 pr-3.5 py-2.5 text-sm text-[#17132d] dark:text-[#f8f5ff] placeholder:text-[#7c7491] dark:placeholder:text-[#a69cc2] focus:border-[#5835dc] dark:focus:border-[#b7a2ff] focus:outline-none"
                    />
                  </div>
                  {machineState.error?.fieldErrors?.email && (
                    <p className="mt-1 text-xs text-[#e11d48] dark:text-[#ff6686]">
                      {machineState.error.fieldErrors.email}
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={
                    isBusy ||
                    (cooldownLeft > 0 &&
                      emailInput.trim().toLowerCase() ===
                        machineState.email.trim().toLowerCase())
                  }
                  className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#5835dc] hover:bg-[#4928c4] text-white font-semibold py-2.5 px-4 text-sm transition-colors disabled:opacity-50"
                >
                  {machineState.status === 'requesting_otp' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Sending fresh confirmation link...</span>
                    </>
                  ) : cooldownLeft > 0 ? (
                    <>
                      <Clock className="w-4 h-4" />
                      <span>Resend available in {cooldownLeft}s</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-4 h-4" />
                      <span>Send New Confirmation Link</span>
                    </>
                  )}
                </button>
              </form>

              <div className="flex items-center justify-between pt-1 text-xs">
                <button
                  type="button"
                  onClick={() => controller.setMode('login')}
                  disabled={isBusy}
                  className="inline-flex items-center gap-1 font-medium text-[#5835dc] dark:text-[#b7a2ff] hover:underline"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to all sign-in options</span>
                </button>
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={isBusy}
                  className="font-medium text-[#4b4460] dark:text-[#d0c7e8] hover:text-[#17132d] dark:hover:text-[#f8f5ff] underline underline-offset-2"
                >
                  Continue with Google instead
                </button>
              </div>
            </div>
          ) : machineState.mode === 'otp_entry' ? (
            /* =================================================================
               VIEW 3: CHECK YOUR EMAIL + 6-DIGIT BACKUP CODE VERIFICATION
            ================================================================== */
            <form
              onSubmit={handleVerifyEmailOtp}
              className="space-y-4"
              noValidate
              data-testid="auth-check-your-email-screen"
            >
              <div className="rounded-xl border border-[#e9e2f5] dark:border-[#403653] bg-[#f5f0ff] dark:bg-[#27203e] p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg bg-[#5835dc]/15 border border-[#5835dc]/30 flex items-center justify-center text-[#5835dc] dark:text-[#b7a2ff] shrink-0">
                      <Mail className="w-4 h-4" />
                    </div>
                    <div className="text-xs">
                      <span className="text-[#7c7491] dark:text-[#a69cc2] block">
                        Check your inbox at
                      </span>
                      <span className="font-mono font-semibold text-[#17132d] dark:text-[#f8f5ff]">
                        {machineState.maskedIdentifier ||
                          machineState.email ||
                          emailInput}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setOtpCodeInput('');
                      controller.editEmailOtpAddress();
                    }}
                    disabled={isBusy}
                    className="text-xs font-medium text-[#5835dc] dark:text-[#b7a2ff] hover:underline inline-flex items-center gap-1 shrink-0"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Change email</span>
                  </button>
                </div>

                <p className="text-xs text-[#4b4460] dark:text-[#d0c7e8] leading-relaxed">
                  Click the <strong>Confirm Email &amp; Sign In</strong> link in the email we just sent, or enter the 6-digit verification code from the same email below.
                </p>
              </div>

              <div>
                <label
                  htmlFor="maukaloop-email-otp-code"
                  className="block text-xs font-medium text-[#4b4460] dark:text-[#d0c7e8] mb-1.5"
                >
                  6-Digit Verification Code
                </label>
                <input
                  ref={otpInputRef}
                  id="maukaloop-email-otp-code"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={otpCodeInput}
                  onChange={(e) => {
                    setOtpCodeInput(
                      e.target.value.replace(/\D/g, '').slice(0, 6)
                    );
                    if (machineState.error) {
                      controller.clearError();
                    }
                  }}
                  onPaste={handleOtpPaste}
                  disabled={isBusy}
                  placeholder="000000"
                  aria-describedby="maukaloop-otp-helper"
                  className="w-full rounded-xl border border-[#e9e2f5] dark:border-[#403653] bg-[#f5f0ff]/60 dark:bg-[#17122a] px-4 py-3 text-center text-xl font-mono tracking-[0.4em] tabular-nums text-[#17132d] dark:text-[#f8f5ff] placeholder:text-[#7c7491] dark:placeholder:text-[#a69cc2] focus:border-[#5835dc] dark:focus:border-[#b7a2ff] focus:outline-none"
                />
                <p
                  id="maukaloop-otp-helper"
                  className="mt-1.5 text-[11px] text-[#7c7491] dark:text-[#a69cc2]"
                >
                  Either click the confirmation link in your email or paste the 6-digit code above.
                </p>
                {machineState.error?.fieldErrors?.otpCode && (
                  <p className="mt-1.5 text-xs text-[#e11d48] dark:text-[#ff6686]">
                    {machineState.error.fieldErrors.otpCode}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={isBusy || otpCodeInput.length !== 6}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#5835dc] hover:bg-[#4928c4] text-white font-semibold py-2.5 px-4 text-sm transition-colors disabled:opacity-50"
              >
                {machineState.status === 'verifying_otp' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Verifying code...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Verify and continue</span>
                  </>
                )}
              </button>

              <div className="flex items-center justify-between pt-1 text-xs text-[#7c7491] dark:text-[#a69cc2]">
                <span className="inline-flex items-center gap-1 font-mono">
                  <Clock className="w-3.5 h-3.5" />
                  {cooldownLeft > 0
                    ? `Resend available in ${cooldownLeft}s`
                    : "Didn't receive the email?"}
                </span>

                <button
                  type="button"
                  onClick={handleResendEmailOtp}
                  disabled={cooldownLeft > 0 || isBusy}
                  className="inline-flex items-center gap-1 font-medium text-[#5835dc] dark:text-[#b7a2ff] hover:underline disabled:text-[#7c7491] dark:disabled:text-[#a69cc2] disabled:cursor-not-allowed"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>
                    {cooldownLeft > 0
                      ? `Resend (${cooldownLeft}s)`
                      : 'Resend link & code'}
                  </span>
                </button>
              </div>
            </form>
          ) : (
            /* =================================================================
               VIEW 4: PRIMARY SIGN-IN SCREEN (GOOGLE OAUTH + PASSWORDLESS EMAIL)
               Strictly two methods:
               1. Continue with Google
               2. Continue with email (confirmation link + 6-digit code)
               Zero password fields, zero phone number fields.
            ================================================================== */
            <div className="space-y-4">
              <div className="eiq-auth-art" aria-hidden="true">
                <svg viewBox="0 0 340 110" fill="none">
                  <ellipse cx="170" cy="88" rx="90" ry="12" fill="#5030d5" opacity=".12"/>
                  <path d="M92 68L170 20L248 68L170 106Z" fill="#a78bff"/>
                  <path d="M92 68L170 106V91L92 53Z" fill="#5030d5"/>
                  <path d="M170 106L248 68V53L170 91Z" fill="#7955ff"/>
                  <path d="M92 53L170 6L248 53L170 91Z" fill="#e8dfff"/>
                  <rect x="146" y="24" width="48" height="40" rx="10" fill="#643cff"/>
                  <path d="M158 45L167 54L183 36" stroke="white" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/>
                  <circle cx="65" cy="25" r="9" fill="#ffc857"/><circle cx="276" cy="79" r="6" fill="#ff527d"/>
                  <path d="M276 16V32M268 24H284" stroke="#4263ff" strokeWidth="3" strokeLinecap="round"/>
                </svg>
                <span>Small step. Big possibilities.</span>
              </div>
              {/* Primary Option: Continue with Google */}
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={isBusy}
                className="w-full flex items-center justify-center gap-2.5 rounded-xl bg-[#17132d] dark:bg-[#f8f5ff] hover:bg-[#27203e] dark:hover:bg-[#ede5ff] text-[#fffcf8] dark:text-[#17132d] font-semibold py-2.5 px-4 text-sm shadow-sm transition-colors disabled:opacity-60"
              >
                {machineState.status === 'authenticating_google' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[#b7a2ff] dark:text-[#5835dc]" />
                    <span>Connecting to Google...</span>
                  </>
                ) : (
                  <>
                    <Chrome className="w-4 h-4 text-[#b7a2ff] dark:text-[#5835dc]" />
                    <span>Continue with Google</span>
                  </>
                )}
              </button>

              {/* Divider with "OR" */}
              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-[#e9e2f5] dark:border-[#403653]" />
                <span className="flex-shrink mx-3 text-[11px] font-mono uppercase tracking-wider text-[#7c7491] dark:text-[#a69cc2]">
                  or use email
                </span>
                <div className="flex-grow border-t border-[#e9e2f5] dark:border-[#403653]" />
              </div>

              {/* Alternative Option: Passwordless Email Confirmation Link + OTP */}
              <form onSubmit={handleSendEmailOtp} className="space-y-3" noValidate>
                <div>
                  <label
                    htmlFor="maukaloop-auth-email-otp"
                    className="block text-xs font-medium text-[#4b4460] dark:text-[#d0c7e8] mb-1"
                  >
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#7c7491] dark:text-[#a69cc2] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      ref={emailInputRef}
                      id="maukaloop-auth-email-otp"
                      type="email"
                      autoComplete="email"
                      value={emailInput}
                      onChange={(e) => {
                        setEmailInput(e.target.value);
                        if (machineState.error) {
                          controller.clearError();
                        }
                      }}
                      disabled={isBusy}
                      placeholder="you@university.edu.in"
                      className="w-full rounded-xl border border-[#e9e2f5] dark:border-[#403653] bg-[#f5f0ff]/60 dark:bg-[#17122a] pl-10 pr-3.5 py-2.5 text-sm text-[#17132d] dark:text-[#f8f5ff] placeholder:text-[#7c7491] dark:placeholder:text-[#a69cc2] focus:border-[#5835dc] dark:focus:border-[#b7a2ff] focus:outline-none"
                    />
                  </div>
                  {machineState.error?.fieldErrors?.email && (
                    <p className="mt-1 text-xs text-[#e11d48] dark:text-[#ff6686]">
                      {machineState.error.fieldErrors.email}
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={isBusy}
                  className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#5835dc] hover:bg-[#4928c4] text-white font-semibold py-2.5 px-4 text-sm transition-colors disabled:opacity-50"
                >
                  {machineState.status === 'requesting_otp' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Sending verification link &amp; code...</span>
                    </>
                  ) : (
                    <>
                      <Mail className="w-4 h-4" />
                      <span>Send verification link &amp; code</span>
                    </>
                  )}
                </button>
              </form>
            </div>
          )}

          {isBusy && !isVerifiedAccountView && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={handleCancelInFlight}
                className="text-xs font-medium text-[#7c7491] dark:text-[#a69cc2] hover:text-[#17132d] dark:hover:text-[#f8f5ff] underline underline-offset-2"
              >
                Cancel sign-in attempt
              </button>
            </div>
          )}

          {/* Footer · Guest Browsing Continuity Guarantee */}
          {!isVerifiedAccountView && (
            <div className="pt-3 border-t border-[#e9e2f5] dark:border-[#403653] flex items-center justify-between text-[11px] text-[#7c7491] dark:text-[#a69cc2]">
              <span className="inline-flex items-center gap-1">
                <Info className="w-3.5 h-3.5 text-[#5835dc] dark:text-[#b7a2ff]" />
                <span>Public discovery requires no login</span>
              </span>
              <button
                type="button"
                onClick={handleDismissModal}
                className="text-[#4b4460] dark:text-[#d0c7e8] hover:text-[#17132d] dark:hover:text-[#f8f5ff] font-medium underline underline-offset-2"
              >
                Continue browsing without signing in
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
