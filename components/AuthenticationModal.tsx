'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Chrome,
  Clock,
  Loader2,
  LogOut,
  Mail,
  RefreshCw,
  UserCheck,
  X,
} from 'lucide-react';
import BrandLogo from '@/components/BrandLogo';
import {
  AuthVerifiedArtwork,
} from '@/components/D04Illustrations';
import page from './Access.module.css';
import styles from '@/components/StudentJourneyD04.module.css';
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

export default function AuthenticationModal(props: AuthenticationModalProps) {
  return <AccountDialog key={String(props.isOpen)+props.initialMode} {...props}/>;
}

function AccountDialog({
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
  const prefersReducedMotion = useReducedMotion();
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

  const [recover,setRecover]=useState(false);
  const [confirming,setConfirming]=useState(false);
  const [submitting,setSubmitting]=useState(false);
  const [notice,setNotice]=useState('');
  const signup=machineState.mode==='signup';

  const [emailInput, setEmailInput] = useState(
    () => controller.getState().email || ''
  );
  const [otpCodeInput, setOtpCodeInput] = useState('');
  const [emailAvailable, setEmailAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    if (!isOpen) return;
    const request = new AbortController();
    const timer = window.setTimeout(() => request.abort(), 6000);
    let active = true;
    fetch('/api/v1/health', { cache: 'no-store', signal: request.signal })
      .then(async response => response.ok && (await response.json()).data?.subsystems?.authenticationAndRbac?.emailSignInConfigured === true)
      .then(ok => { if (active) setEmailAvailable(ok); })
      .catch(() => { if (active) setEmailAvailable(false); })
      .finally(() => window.clearTimeout(timer));
    return () => { active = false; request.abort(); window.clearTimeout(timer); };
  }, [isOpen]);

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

  const isBusy = submitting || isAuthStateBusy(machineState.status);

  useEffect(() => {
    if (!isOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, [isOpen]);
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

  const submitAccount = async (e:React.FormEvent<HTMLFormElement>)=>{
    e.preventDefault();
    if(isBusy)return;
    const form=new FormData(e.currentTarget);
    setSubmitting(true);
    setNotice('');
    try{
      const response=await fetch(confirming?'/api/v1/auth/otp/verify':'/api/v1/auth/password',{
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify(confirming?{email:emailInput,token:form.get('code')}:
          {action:signup?'signup':'login',name:form.get('name'),email:emailInput,password:form.get('password')})
      });
      const data=await response.json();
      if(!response.ok){setNotice(data.message||'Please try again.');return}
      if(confirming || !signup){window.location.assign(confirming?'/?tab=passport':data.next);return}
      setConfirming(true);
    }catch{setNotice('Unable to connect. Please try again.')}
    finally{setSubmitting(false)}
  };
  const handleSendEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    setOtpCodeInput('');
    await controller.requestEmailOtp(emailInput);
  };

  const handleResendEmailOtp = async () => {
    if (cooldownLeft > 0 || isBusy) return;
    setOtpCodeInput('');
    await controller.requestEmailOtp(machineState.email);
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
    const digitsOnly = pasted.replace(/[\s-]/g, '');
    if (!/^\d{6}$/.test(digitsOnly)) { e.preventDefault(); return; }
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

  const activeModeKey = isVerifiedAccountView
    ? 'verified'
    : isExpiredOrResendView
      ? 'expired'
      : machineState.mode === 'otp_entry'
        ? 'otp'
        : 'login';

  return (
    <div
      ref={dialogRef}
      className={`student-journey ${page.screen}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="maukaloop-auth-modal-title"
    >
      <motion.div
        initial={prefersReducedMotion ? false : { opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: [0.2, 0.75, 0.25, 1] }}
        className={page.layout}
      >
        <aside aria-hidden="true" className={page.scene}>
          <div className={page.orbit} />
          <div className={page.envelope}>
            <div className={page.letter}><Mail size={42} strokeWidth={1.5} /><i /><i /></div>
          </div>
          <span className={page.star}>✦</span><span className={page.spark}>✦</span>
        </aside>
        <section className={page.content}>
        {/* Studio Header */}
        <header className={page.header}>
          <button type="button" onClick={handleDismissModal} aria-label="Return to EligibleIQ"><BrandLogo /></button>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={handleDismissModal}
            aria-label="Close authentication dialog"
            className="min-w-[44px] min-h-[44px] grid place-items-center rounded-xl p-2 text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] hover:bg-[var(--eiq-soft-alt)] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </header>

        {/* Body */}
        <motion.div
          key={activeModeKey}
          initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.16 }}
          className={page.form}
        >
          <h2 id="maukaloop-auth-modal-title" aria-live="polite">
            {isVerifiedAccountView ? (machineState.mode === 'verification_success' ? 'Verification Successful' : 'Your account')
              : isExpiredOrResendView ? 'Verification Link Expired'
              : confirming || activeModeKey === 'otp' ? 'Check Your Email'
              : machineState.mode === 'signup' ? <>Get <em>started.</em></> : <>Welcome <em>back.</em></>}
          </h2>
          {activeModeKey === 'login' && !confirming && <p className={page.subtitle}>Sign in or create your account.</p>}
          {/* Loading Banner when in-flight */}
          {isBusy && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-2xl border border-[var(--eiq-primary)]/35 bg-[var(--eiq-soft-alt)] px-4 py-3 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 text-sm font-medium text-[var(--eiq-ink)]">
                <Loader2 className="w-4 h-4 animate-spin text-[var(--eiq-primary)] shrink-0" aria-hidden="true" />
                <span>
                  {machineState.status === 'authenticating_google'
                    ? 'Connecting with Google...'
                    : machineState.status === 'verifying_otp'
                      ? 'Checking verification code...'
                      : 'Sending email…'}
                </span>
              </div>
              <button
                type="button"
                onClick={handleCancelInFlight}
                className="text-xs font-semibold text-[var(--eiq-primary)] hover:underline shrink-0 cursor-pointer"
              >
                Cancel sign-in attempt
              </button>
            </div>
          )}

          {/* Error Banner */}
          {machineState.error && (
            <div
              role="alert"
              className="rounded-2xl border border-[var(--color-error-border)] bg-[var(--color-error-bg)] p-4 text-sm text-[var(--color-error)] space-y-1.5"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1 flex-1">
                  <p className="font-semibold text-[var(--eiq-ink)]">
                    {machineState.error.message}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Info / Status Message Banner */}
          {isVerifiedAccountView && !machineState.error && machineState.infoMessage && (
            <div
              role="status"
              className="rounded-2xl border border-[var(--eiq-blue)]/35 bg-[var(--color-accent-info-bg)] px-4 py-3 text-sm text-[var(--eiq-blue)] flex items-center gap-2.5"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="font-medium">{machineState.infoMessage}</span>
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
              <div className={styles.authArtStage} aria-hidden="true">
                <AuthVerifiedArtwork className={styles.authArtSvg} />
                <span className={styles.authArtCaption}>Identity verified &amp; synced.</span>
              </div>

              <div className="rounded-2xl border border-[var(--color-success-border)] bg-[var(--color-success-bg)] p-4 flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-white/70 dark:bg-black/20 border border-[var(--color-success-border)] flex items-center justify-center text-[var(--color-success)] shrink-0">
                  <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="space-y-0.5">
                  <p className="text-sm font-bold text-[var(--eiq-ink)]">
                    Verification Successful
                  </p>
                  <p className="text-xs text-[var(--eiq-muted)] leading-relaxed">
                    {machineState.user.canAccessFirestoreDirectly
                      ? 'Your EligibleIQ account is active and synced across your Passport, saved collections, and tracker.'
                      : 'Your EligibleIQ identity is verified and your session is active.'}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] p-4 space-y-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-[var(--eiq-soft)] border border-[var(--eiq-border-strong)] flex items-center justify-center text-[var(--eiq-primary)] font-display font-bold text-base">
                    {(
                      machineState.user.displayName ||
                      machineState.user.email ||
                      'U'
                    )
                      .slice(0, 2)
                      .toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-[var(--eiq-ink)] truncate">
                      {machineState.user.displayName || 'EligibleIQ Scholar'}
                    </p>
                    <p className="text-xs text-[var(--eiq-muted)] truncate">
                      {machineState.user.email || 'Verified Account'}
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg text-xs font-mono font-semibold bg-[var(--color-success-bg)] text-[var(--color-success)] border border-[var(--color-success-border)]">
                    Verified
                  </span>
                </div>

                <div className="pt-3 border-t border-[var(--eiq-border)] grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-xl bg-[var(--eiq-surface)] p-3 border border-[var(--eiq-border)]">
                    <span className="text-[var(--eiq-muted)] block">
                      Identity ID
                    </span>
                    <span className="font-mono font-medium text-[var(--eiq-ink)] truncate block mt-0.5">
                      {machineState.user.uid.slice(0, 14)}...
                    </span>
                  </div>
                  <div className="rounded-xl bg-[var(--eiq-surface)] p-3 border border-[var(--eiq-border)]">
                    <span className="text-[var(--eiq-muted)] block">
                      Sign-In Method
                    </span>
                    <span className="font-mono font-medium text-[var(--eiq-ink)] truncate block mt-0.5">
                      {machineState.user.providerIds.includes('email_otp')
                        ? 'Passwordless Email'
                        : 'Google OAuth'}
                    </span>
                  </div>
                </div>
              </div>

              {lastMigrationReport && (
                <div className="rounded-2xl border border-[var(--eiq-border)] bg-[var(--eiq-soft-alt)] p-4 text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--eiq-ink)] flex items-center gap-1.5">
                      <UserCheck className="w-4 h-4 text-[var(--eiq-primary)]" aria-hidden="true" />
                      Guest Data &amp; Cloud Sync
                    </span>
                    <span
                      className={`text-xs font-mono px-2 py-0.5 rounded-md font-semibold ${
                        lastMigrationReport.syncAvailable
                          ? 'bg-[var(--color-success-bg)] text-[var(--color-success)]'
                          : 'bg-[var(--color-warning-bg)] text-[var(--color-warning-text)]'
                      }`}
                    >
                      {lastMigrationReport.syncAvailable
                        ? 'Cloud Synced'
                        : 'Local + Queued'}
                    </span>
                  </div>
                  <p className="text-[var(--eiq-muted)]">
                    {lastMigrationReport.syncStatusMessage}
                  </p>
                  <div className="flex items-center gap-4 pt-1 font-mono text-[var(--eiq-muted)]">
                    <span>
                      Applications: {lastMigrationReport.applicationsMergedCount}
                    </span>
                    <span>
                      Resolved: {lastMigrationReport.conflictsResolvedCount}
                    </span>
                  </div>
                </div>
              )}

              {(onNavigateToPassport || onNavigateToTracker) && (
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  {onNavigateToPassport && (
                    <button
                      type="button"
                      onClick={() => {
                        onNavigateToPassport();
                        onClose();
                      }}
                      className="rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] hover:bg-[var(--eiq-soft-alt)] hover:border-[var(--eiq-primary)] px-3.5 py-2.5 text-sm font-semibold text-[var(--eiq-ink)] transition-colors cursor-pointer"
                    >
                      Open My Passport
                    </button>
                  )}
                  {onNavigateToTracker && (
                    <button
                      type="button"
                      onClick={() => {
                        onNavigateToTracker();
                        onClose();
                      }}
                      className="rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] hover:bg-[var(--eiq-soft-alt)] hover:border-[var(--eiq-primary)] px-3.5 py-2.5 text-sm font-semibold text-[var(--eiq-ink)] transition-colors cursor-pointer"
                    >
                      Open Tracker
                    </button>
                  )}
                </div>
              )}

              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 rounded-xl bg-[var(--eiq-action)] hover:bg-[var(--eiq-action-hover)] text-white font-semibold py-3 px-4 text-sm transition-colors cursor-pointer"
                >
                  Continue to Dashboard
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={isBusy}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--eiq-border)] hover:border-[var(--color-error-border)] hover:bg-[var(--color-error-bg)] text-[var(--eiq-muted)] hover:text-[var(--color-error)] py-3 px-4 text-sm font-semibold transition-colors disabled:opacity-50 cursor-pointer"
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
              <p data-testid="auth-resend-link-screen" className="text-sm text-[var(--eiq-muted)]">Request a new email and use it once.</p>
              <form onSubmit={handleSendEmailOtp} className="space-y-3.5" noValidate>
                <div>
                  <label
                    htmlFor="eligibleiq-resend-email-input"
                    className="block text-xs font-semibold text-[var(--eiq-ink)] mb-1.5"
                  >
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[var(--eiq-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                      aria-invalid={Boolean(machineState.error?.fieldErrors?.email)}
                      aria-describedby={
                        machineState.error?.fieldErrors?.email
                          ? 'eligibleiq-resend-email-error'
                          : undefined
                      }
                      placeholder="you@university.edu.in"
                      className="w-full rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] pl-10 pr-3.5 py-2.5 text-sm text-[var(--eiq-ink)] placeholder:text-[var(--eiq-muted)]/70 focus:border-[var(--eiq-primary)] focus:outline-none"
                    />
                  </div>
                  {machineState.error?.fieldErrors?.email && (
                    <p
                      id="eligibleiq-resend-email-error"
                      role="alert"
                      className="mt-1.5 text-xs font-medium text-[var(--color-error)]"
                    >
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
                  className="w-full flex items-center justify-center gap-2 rounded-xl bg-[var(--eiq-action)] hover:bg-[var(--eiq-action-hover)] text-white font-semibold py-3 px-4 text-sm transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {machineState.status === 'requesting_otp' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Sending…</span>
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

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <button
                  type="button"
                  onClick={() => controller.setMode('login')}
                  disabled={isBusy}
                  className="inline-flex items-center gap-1 font-semibold text-[var(--eiq-primary)] hover:underline cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to sign-in options</span>
                </button>
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={isBusy}
                  className="font-semibold text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] underline underline-offset-2 cursor-pointer"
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
              <div className={page.destination}>
                <strong>{machineState.maskedIdentifier || machineState.email || emailInput}</strong>
                  <button
                    type="button"
                    onClick={() => {
                      setOtpCodeInput('');
                      controller.editEmailOtpAddress();
                    }}
                    disabled={isBusy}
                    className="text-xs font-semibold text-[var(--eiq-primary)] hover:underline inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Change email</span>
                  </button>
                </div>

              <p className="text-sm text-[var(--eiq-muted)]">Open the email link on this device or enter your 6-digit code below.</p>

              <div>
                <label
                  htmlFor="maukaloop-email-otp-code"
                  className="block text-xs font-semibold text-[var(--eiq-ink)] mb-1.5"
                >
                  6-digit code (optional if using email link)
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
                  aria-invalid={Boolean(machineState.error?.fieldErrors?.otpCode)}
                  aria-describedby={
                    machineState.error?.fieldErrors?.otpCode
                      ? 'maukaloop-otp-helper maukaloop-otp-error'
                      : 'maukaloop-otp-helper'
                  }
                  className="w-full rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] px-4 py-3 text-center text-2xl font-mono font-bold tracking-[0.42em] tabular-nums text-[var(--eiq-ink)] placeholder:text-[var(--eiq-muted)]/50 focus:border-[var(--eiq-primary)] focus:outline-none"
                />
                <span id="maukaloop-otp-helper" className="sr-only">Enter the six digits from your email.</span>
                {machineState.error?.fieldErrors?.otpCode && (
                  <p
                    id="maukaloop-otp-error"
                    role="alert"
                    className="mt-1.5 text-xs font-medium text-[var(--color-error)]"
                  >
                    {machineState.error.fieldErrors.otpCode}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={isBusy || otpCodeInput.length !== 6}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-[var(--eiq-action)] hover:bg-[var(--eiq-action-hover)] text-white font-semibold py-3 px-4 text-sm transition-colors disabled:opacity-50 cursor-pointer"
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

              <div className="flex items-center justify-between pt-1 text-xs text-[var(--eiq-muted)]">
                <span className="inline-flex items-center gap-1.5 font-mono">
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  {cooldownLeft > 0
                    ? 'Check spam too'
                    : "Didn't receive it?"}
                </span>

                <button
                  type="button"
                  onClick={handleResendEmailOtp}
                  disabled={cooldownLeft > 0 || isBusy}
                  className="inline-flex items-center gap-1 font-semibold text-[var(--eiq-primary)] hover:underline disabled:text-[var(--eiq-muted)] disabled:cursor-not-allowed cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>
                    {cooldownLeft > 0
                      ? `Resend (${cooldownLeft}s)`
                      : 'Resend email'}
                  </span>
                </button>
              </div>
            </form>
          ) : (
/* Account access */
            <div className="space-y-4">

              {confirming ? <form className="space-y-4" onSubmit={submitAccount}>
                <p>Use the link or code sent to {emailInput}.</p>
                <label className="block">Verification code
                  <input required autoFocus inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" name="code" className="mt-2 w-full rounded-xl border bg-transparent p-3 text-center text-xl tracking-widest"/>
                </label>
                {notice && <p role="alert">{notice}</p>}
                <button disabled={isBusy} className="w-full rounded-xl bg-[var(--eiq-action)] p-3 text-white">Verify and complete profile</button>
                <a className="block text-center text-sm underline" href="/sign-in">Back to sign in</a>
              </form> : <>
              {/* Primary Option: Continue with Google */}
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={isBusy}
                className="w-full flex items-center justify-center gap-2.5 rounded-xl bg-[var(--eiq-ink)] text-[var(--eiq-surface)] hover:opacity-90 font-semibold py-3 px-4 text-sm shadow-[var(--eiq-shadow-sm)] transition-opacity disabled:opacity-60 cursor-pointer"
              >
                {machineState.status === 'authenticating_google' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Connecting to Google...</span>
                  </>
                ) : (
                  <>
                    <Chrome className="w-4 h-4" />
                    <span>Continue with Google</span>
                  </>
                )}
              </button>

              {emailAvailable ? <>
              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-[var(--eiq-border)]" />
                <span className="flex-shrink mx-3 text-xs font-mono uppercase tracking-wider text-[var(--eiq-muted)]">
                  or
                </span>
                <div className="flex-grow border-t border-[var(--eiq-border)]" />
              </div>

              <form key={recover?'recover':signup?'signup':'login'} onSubmit={recover?handleSendEmailOtp:submitAccount} className="space-y-3.5">
                {signup && <label className="block text-xs font-semibold">Full name
                  <input required name="name" maxLength={120} autoComplete="name" placeholder="Your name" className="mt-1.5 w-full rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] p-3 text-sm"/>
                </label>}
                <div>
                  <label
                    htmlFor="maukaloop-auth-email-otp"
                    className="block text-xs font-semibold text-[var(--eiq-ink)] mb-1.5"
                  >
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[var(--eiq-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      ref={emailInputRef}
                      required name="email" id="maukaloop-auth-email-otp"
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
                      aria-invalid={Boolean(machineState.error?.fieldErrors?.email)}
                      aria-describedby={
                        machineState.error?.fieldErrors?.email
                          ? 'maukaloop-auth-email-otp-error'
                          : undefined
                      }
                      placeholder="you@university.edu.in"
                      className="w-full rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] pl-10 pr-3.5 py-2.5 text-sm text-[var(--eiq-ink)] placeholder:text-[var(--eiq-muted)]/70 focus:border-[var(--eiq-primary)] focus:outline-none"
                    />
                  </div>
                  {machineState.error?.fieldErrors?.email && (
                    <p
                      id="maukaloop-auth-email-otp-error"
                      role="alert"
                      className="mt-1.5 text-xs font-medium text-[var(--color-error)]"
                    >
                      {machineState.error.fieldErrors.email}
                    </p>
                  )}
                </div>
                {!recover && <label className="block text-xs font-semibold">Password
                  <input required name="password" type="password" minLength={signup?10:1} maxLength={256} autoComplete={signup?'new-password':'current-password'} placeholder={signup?'At least 10 characters':'Your password'} className="mt-1.5 w-full rounded-xl border border-[var(--eiq-border)] bg-[var(--eiq-canvas)] p-3 text-sm"/>
                </label>}
                {notice && <p role="alert" className="text-sm">{notice}</p>}
                <button disabled={isBusy} type="submit" className="w-full rounded-xl bg-[var(--eiq-action)] p-3 text-sm font-semibold text-white disabled:opacity-60">
                  {recover?'Continue with email':signup?'Create account':'Sign in'}
                </button>
                <div className="flex justify-between gap-2 text-sm">
                  {!signup && <button type="button" disabled={isBusy} onClick={()=>{setRecover(!recover);setNotice('');controller.clearError()}}>{recover?'Use password':'Forgot password?'}</button>}
                  <a className="font-semibold underline" href={signup?'/sign-in':'/sign-up'}>{signup?'Already registered? Sign in':'Create account'}</a>
                </div>
              </form>
              </> : (
                <p role="status" className="text-sm text-center text-[var(--eiq-muted)]">
                  {emailAvailable === null ? 'Checking email sign-in…' : 'Email sign-in is unavailable. Use Google or keep browsing as a guest.'}
                </p>
              )}
            </>}
            </div>
          )}

          {/* Footer · Guest Browsing Continuity Guarantee */}
          {!isVerifiedAccountView && (
            <div className="text-center text-sm">
              <button
                type="button"
                onClick={handleDismissModal}
                className="text-[var(--eiq-ink)] hover:text-[var(--eiq-primary)] font-semibold underline underline-offset-2 cursor-pointer"
              >
                Continue browsing without signing in
              </button>
            </div>
          )}
        </motion.div>
        </section>
      </motion.div>
    </div>
  );
}
