'use client';

import React, { useId, useEffect, useRef } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  XCircle,
  Clock,
  ShieldCheck,
  ExternalLink,
  Bookmark,
  X,
  AlertTriangle,
  Info,
  EyeOff,
  Flag,
  Briefcase,
  Award,
  FlaskConical,
  Code2,
  Landmark,
  GraduationCap,
  Sparkles,
  MapPin,
  Wallet,
} from 'lucide-react';
import {
  OpportunityRecord,
  EligibilityAssessment,
  ApplicationStage,
  APPLICATION_STAGES,
  OpportunityCategory,
  TrackedApplication,
  getDeadlineMetrics,
} from '@/lib/opportunities-data';
import { computeStudentTrustIndicators } from '@/lib/ingestion/verification-engine';

// ============================================================================
// 1. BUTTON COMPONENT
// ============================================================================
export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'outline'
  | 'ghost'
  | 'danger'
  | 'destructive'
  | 'link'
  | 'teal';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  loading?: boolean;
  iconLeft?: React.ReactNode;
  iconRight?: React.ReactNode;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'primary',
      size = 'md',
      isLoading = false,
      loading = false,
      iconLeft,
      iconRight,
      leftIcon,
      rightIcon,
      children,
      className = '',
      disabled,
      type = 'button',
      ...props
    },
    ref
  ) => {
    const busy = isLoading || loading;
    const baseStyles =
      'inline-flex items-center justify-center font-semibold transition-all duration-150 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] dark:focus-visible:ring-[#22D3EE] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--color-bg-canvas)] disabled:opacity-50 disabled:cursor-not-allowed select-none cursor-pointer';

    const variantStyles: Record<ButtonVariant, string> = {
      primary:
        'bg-gradient-to-r from-[#6D4AFF] to-[#7C3AED] text-white hover:from-[#5B37E8] hover:to-[#6D28D9] active:from-[#4C28D9] active:to-[#5B21B6] shadow-[0_4px_16px_rgba(109,74,255,0.28)] hover:shadow-[0_6px_22px_rgba(109,74,255,0.4)] border border-[#8B5CF6]/50',
      secondary:
        'bg-[#F1F5F9] dark:bg-[#18233B] text-[#0F172A] dark:text-[#F8FAFC] hover:bg-[#E2E8F0] dark:hover:bg-[#22304E] hover:text-[#0F172A] dark:hover:text-white active:bg-[#CBD5E1] dark:active:bg-[#1E2B45] border border-[#CBD5E1] dark:border-[#293650]',
      outline:
        'bg-white/90 dark:bg-[#121A2F]/85 text-[#0F172A] dark:text-[#F8FAFC] border border-[#CBD5E1] dark:border-[#293650] hover:bg-[#F1F5F9] dark:hover:bg-[#18233B] hover:text-[#0F172A] dark:hover:text-white hover:border-[#6D4AFF]/50 dark:hover:border-[#3B4C6E]',
      ghost:
        'bg-transparent text-[#334155] dark:text-[#A7B4CC] hover:bg-[#F1F5F9] dark:hover:bg-[#18233B] hover:text-[#0F172A] dark:hover:text-[#F8FAFC]',
      danger:
        'bg-[#DC2626]/12 dark:bg-[#F87171]/15 text-[#DC2626] dark:text-[#F87171] border border-[#DC2626]/35 dark:border-[#F87171]/40 hover:bg-[#DC2626]/20 dark:hover:bg-[#F87171]/25',
      destructive:
        'bg-[#DC2626]/12 dark:bg-[#F87171]/15 text-[#DC2626] dark:text-[#F87171] border border-[#DC2626]/35 dark:border-[#F87171]/40 hover:bg-[#DC2626]/20 dark:hover:bg-[#F87171]/25',
      link: 'bg-transparent text-[#6D4AFF] dark:text-[#22D3EE] hover:underline px-1',
      teal: 'bg-[#0891B2]/12 dark:bg-[#22D3EE]/15 text-[#0E7490] dark:text-[#22D3EE] border border-[#0891B2]/35 dark:border-[#22D3EE]/40 hover:bg-[#0891B2]/20 dark:hover:bg-[#22D3EE]/25',
    };

    const sizeStyles: Record<ButtonSize, string> = {
      sm: 'text-xs px-3 py-1.5 min-h-[34px] gap-1.5',
      md: 'text-xs sm:text-sm px-4 py-2 min-h-[38px] gap-2',
      lg: 'text-sm sm:text-base px-5 py-2.5 min-h-[44px] gap-2.5',
    };

    const resolvedLeftIcon = iconLeft ?? leftIcon;
    const resolvedRightIcon = iconRight ?? rightIcon;

    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || busy}
        className={`${baseStyles} ${variantStyles[variant]} ${sizeStyles[size]} ${className}`}
        {...props}
      >
        {busy ? (
          <span
            className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin shrink-0"
            aria-hidden="true"
          />
        ) : (
          resolvedLeftIcon && (
            <span className="shrink-0">{resolvedLeftIcon}</span>
          )
        )}
        <span>{children}</span>
        {!busy && resolvedRightIcon && (
          <span className="shrink-0">{resolvedRightIcon}</span>
        )}
      </button>
    );
  }
);
Button.displayName = 'Button';

// ============================================================================
// 2. CATEGORY VISUAL METADATA HELPER
// ============================================================================
export function getCategoryVisualMeta(category: OpportunityCategory | string) {
  switch (category) {
    case 'Internships':
    case 'Jobs':
    case 'Apprenticeships':
      return {
        icon: Briefcase,
        badgeClass: 'bg-[#8B5CF6]/15 text-[#C4B5FD] border-[#8B5CF6]/35',
        accentColor: '#8B5CF6',
      };
    case 'Scholarships':
      return {
        icon: Award,
        badgeClass: 'bg-[#22D3EE]/15 text-[#22D3EE] border-[#22D3EE]/35',
        accentColor: '#22D3EE',
      };
    case 'Fellowships':
    case 'Research':
      return {
        icon: FlaskConical,
        badgeClass: 'bg-[#22D3EE]/15 text-[#22D3EE] border-[#22D3EE]/35',
        accentColor: '#22D3EE',
      };
    case 'Hackathons':
    case 'Competitions':
    case 'Open source':
      return {
        icon: Code2,
        badgeClass: 'bg-[#FBBF24]/15 text-[#FBBF24] border-[#FBBF24]/35',
        accentColor: '#FBBF24',
      };
    case 'Government':
    case 'Exam-based recruitment':
      return {
        icon: Landmark,
        badgeClass: 'bg-[#60A5FA]/15 text-[#93C5FD] border-[#60A5FA]/35',
        accentColor: '#60A5FA',
      };
    case 'Student programs':
    case 'Virtual experiences':
      return {
        icon: GraduationCap,
        badgeClass: 'bg-[#F472B6]/15 text-[#F9A8D4] border-[#F472B6]/35',
        accentColor: '#F472B6',
      };
    default:
      return {
        icon: Sparkles,
        badgeClass: 'bg-[#8B5CF6]/15 text-[#C4B5FD] border-[#8B5CF6]/35',
        accentColor: '#8B5CF6',
      };
  }
}

// ============================================================================
// 3. ELIGIBILITY STATUS INDICATOR
// ============================================================================
export function EligibilityIndicator({
  status,
  passportState,
}: {
  status: EligibilityAssessment['status'] | 'ELIGIBLE' | 'CHECK_NEEDED' | 'INELIGIBLE';
  passportState?: EligibilityAssessment['passportState'];
  headlineReason?: string;
  confirmCount?: number;
  showNonGuaranteeNote?: boolean;
}) {
  if (passportState === 'Not evaluated') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#64748B] bg-[#64748B]/12 border border-[#64748B]/30 px-2.5 py-1 rounded-lg">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Not evaluated</span>
      </span>
    );
  }
  if (passportState === 'More information needed') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FBBF24] bg-[#FBBF24]/12 border border-[#FBBF24]/30 px-2.5 py-1 rounded-lg">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>More info needed</span>
      </span>
    );
  }
  if (status === 'Eligible' || status === 'ELIGIBLE' || passportState === 'Likely eligible') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C4B5FD] bg-[#8B5CF6]/15 border border-[#8B5CF6]/35 px-2.5 py-1 rounded-lg">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-[#22D3EE]" aria-hidden="true" />
        <span>{passportState === 'Likely eligible' ? 'Likely eligible' : 'Eligible'}</span>
      </span>
    );
  }
  if (
    status === 'Potential match / Needs confirmation' ||
    status === 'CHECK_NEEDED'
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FBBF24] bg-[#FBBF24]/12 border border-[#FBBF24]/30 px-2.5 py-1 rounded-lg">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Needs Profile Check</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F87171] bg-[#F87171]/12 border border-[#F87171]/30 px-2.5 py-1 rounded-lg">
      <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{passportState === 'Potential mismatch' ? 'Potential mismatch' : 'Check Criteria'}</span>
    </span>
  );
}

// ============================================================================
// 4. DEADLINE URGENCY INDICATOR
// ============================================================================
export function DeadlineIndicator({
  deadline,
}: {
  deadline: string;
  deadlineType?: string;
  label?: string;
  isClosingSoon?: boolean;
  isExpired?: boolean;
}) {
  const trimmed = (deadline || '').trim();
  if (!trimmed) {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-[#64748B]"
        title="No official deadline listed"
      >
        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>No deadline listed</span>
      </span>
    );
  }

  const metrics = getDeadlineMetrics(trimmed);

  let colorStyles = 'text-[#A7B4CC]';
  if (metrics.isExpired) {
    colorStyles = 'text-[#64748B] line-through';
  } else if (metrics.daysRemaining !== null && metrics.daysRemaining <= 3) {
    colorStyles = 'text-[#F87171] font-semibold';
  } else if (metrics.isClosingSoon) {
    colorStyles = 'text-[#FBBF24] font-semibold';
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-mono tabular-nums ${colorStyles}`}
      title={`Official Deadline: ${trimmed}`}
    >
      <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{metrics.label}</span>
    </span>
  );
}

// ============================================================================
// 5. SOURCE PROVENANCE LINE & STUDENT-FACING TRUST INDICATORS (PROMPT 23 SEC 8)
// ============================================================================
export function SourceProvenanceLine({
  sourceName,
  lastChecked,
  verificationStatus,
  opportunity,
}: {
  sourceType?: string;
  sourceName: string;
  lastChecked?: string;
  verificationStatus?: string;
  opportunity?: OpportunityRecord;
}) {
  if (opportunity) {
    const trust = computeStudentTrustIndicators(opportunity);
    const visibleIndicators = trust.indicators.slice(0, 3);
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#A7B4CC]">
        {visibleIndicators.map((ind, idx) => (
          <React.Fragment key={ind.slug}>
            {idx > 0 && (
              <span aria-hidden="true" className="text-[#293650]">
                ·
              </span>
            )}
            <span
              title={ind.meaning}
              className={`inline-flex items-center gap-1 font-medium ${
                ind.tone === 'emerald' || ind.tone === 'teal'
                  ? 'text-[#22D3EE]'
                  : ind.tone === 'amber'
                    ? 'text-[#FBBF24]'
                    : 'text-[#A7B4CC]'
              }`}
            >
              {ind.slug === 'official_source' || ind.slug === 'source_checked' ? (
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              ) : ind.slug === 'information_needs_review' ? (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              ) : null}
              <span>{ind.label}</span>
            </span>
          </React.Fragment>
        ))}
        <span aria-hidden="true" className="text-[#293650]">
          ·
        </span>
        <span className="truncate max-w-[200px] text-[#F8FAFC]">
          {trust.sourceAttributionLabel}
        </span>
        {trust.lastVerifiedDisplay && (
          <>
            <span aria-hidden="true" className="text-[#293650]">
              ·
            </span>
            <span
              className="font-mono text-[11px] text-[#A7B4CC]"
              title={`Last verified / checked: ${trust.lastVerifiedDisplay}`}
            >
              Verified {trust.lastVerifiedDisplay}
            </span>
          </>
        )}
      </div>
    );
  }

  const isVerified =
    !verificationStatus ||
    verificationStatus === 'officially_verified' ||
    verificationStatus === 'verified_third_party' ||
    verificationStatus === 'Verified';
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#A7B4CC]">
      <span className="inline-flex items-center gap-1 font-medium text-[#22D3EE]">
        <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{isVerified ? 'Source checked' : verificationStatus}</span>
      </span>
      <span aria-hidden="true" className="text-[#293650]">
        ·
      </span>
      <span className="truncate max-w-[220px] text-[#F8FAFC]">{sourceName}</span>
      {lastChecked && (
        <>
          <span aria-hidden="true" className="text-[#293650]">
            ·
          </span>
          <span className="font-mono text-[11px] text-[#A7B4CC]">
            Checked {lastChecked}
          </span>
        </>
      )}
    </div>
  );
}

// ============================================================================
// 6. FORM CONTROLS
// ============================================================================
export interface FormFieldProps {
  label: string;
  hint?: string;
  helpText?: string;
  error?: string;
  errorText?: string;
  required?: boolean;
  optionalLabel?: boolean | string;
  children: (props: {
    id: string;
    'aria-describedby'?: string;
    'aria-invalid'?: boolean;
  }) => React.ReactNode;
}

export function FormField({
  label,
  hint,
  helpText,
  error,
  errorText,
  required,
  optionalLabel,
  children,
}: FormFieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;

  const resolvedHint = hint ?? helpText;
  const resolvedError = error ?? errorText;

  const describedBy =
    [resolvedHint ? hintId : null, resolvedError ? errorId : null]
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <div className="space-y-1.5">
      <label
        htmlFor={id}
        className="block text-xs font-semibold text-[#F8FAFC]"
      >
        {label}
        {required && (
          <span className="text-[#F87171] ml-0.5" aria-hidden="true">
            *
          </span>
        )}
        {optionalLabel && !required && (
          <span className="text-[11px] font-normal text-[#A7B4CC] ml-1.5">
            ({typeof optionalLabel === 'string' ? optionalLabel : 'Optional'})
          </span>
        )}
      </label>
      {children({
        id,
        'aria-describedby': describedBy,
        'aria-invalid': Boolean(resolvedError),
      })}
      {resolvedHint && !resolvedError && (
        <p id={hintId} className="text-[11px] text-[#A7B4CC]">
          {resolvedHint}
        </p>
      )}
      {resolvedError && (
        <p
          id={errorId}
          role="alert"
          className="text-xs font-medium text-[#F87171] flex items-center gap-1"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{resolvedError}</span>
        </p>
      )}
    </div>
  );
}

export const TextInput = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement> & {
    mono?: boolean;
    hasError?: boolean;
  }
>(({ className = '', mono = false, hasError = false, ...props }, ref) => (
  <input
    ref={ref}
    className={`w-full text-sm bg-[#0B1020] border rounded-xl px-3.5 py-2.5 text-[#F8FAFC] placeholder:text-[#64748B] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] focus-visible:border-transparent ${
      props['aria-invalid'] || hasError
        ? 'border-[#F87171] bg-[#F87171]/5'
        : 'border-[#293650] hover:border-[#3B4C6E]'
    } ${mono ? 'font-mono tabular-nums' : ''} ${className}`}
    {...props}
  />
));
TextInput.displayName = 'TextInput';

export const SelectInput = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement> & { mono?: boolean }
>(({ className = '', mono = false, children, ...props }, ref) => (
  <select
    ref={ref}
    className={`w-full text-sm bg-[#0B1020] border rounded-xl px-3.5 py-2.5 text-[#F8FAFC] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] focus-visible:border-transparent ${
      props['aria-invalid']
        ? 'border-[#F87171] bg-[#F87171]/5'
        : 'border-[#293650] hover:border-[#3B4C6E]'
    } ${mono ? 'font-mono tabular-nums' : ''} ${className}`}
    {...props}
  >
    {children}
  </select>
));
SelectInput.displayName = 'SelectInput';

export const TextareaInput = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className = '', ...props }, ref) => (
  <textarea
    ref={ref}
    className={`w-full text-sm bg-[#0B1020] border rounded-xl px-3.5 py-2.5 text-[#F8FAFC] placeholder:text-[#64748B] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] focus-visible:border-transparent ${
      props['aria-invalid']
        ? 'border-[#F87171] bg-[#F87171]/5'
        : 'border-[#293650] hover:border-[#3B4C6E]'
    } ${className}`}
    {...props}
  />
));
TextareaInput.displayName = 'TextareaInput';

export function ToggleSwitch({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
}) {
  return (
    <label className="flex items-start justify-between gap-3 cursor-pointer select-none py-1.5 group">
      <div>
        <div className="text-xs font-medium text-[#F8FAFC] group-hover:text-[#22D3EE] transition-colors">
          {label}
        </div>
        {description && (
          <div className="text-[11px] text-[#A7B4CC] mt-0.5">{description}</div>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1020] ${
          checked ? 'bg-[#8B5CF6]' : 'bg-[#293650]'
        }`}
      >
        <span
          className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition duration-150 ${
            checked ? 'translate-x-4' : 'translate-x-0'
          }`}
        />
      </button>
    </label>
  );
}

// ============================================================================
// 7. ACCESSIBLE MODAL / DIALOG
// ============================================================================
export function trapDialogFocusKeyDown(
  container: HTMLElement | null,
  event: KeyboardEvent
) {
  if (event.key !== 'Tab' || !container) return;
  const focusable = Array.from(
    container.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => el.getClientRects().length > 0 && el.tabIndex >= 0);

  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (!first || !last) {
    event.preventDefault();
    return;
  }
  const active = document.activeElement;
  if (event.shiftKey) {
    if (active === first || !container.contains(active)) {
      event.preventDefault();
      last.focus();
    }
  } else if (active === last || !container.contains(active)) {
    event.preventDefault();
    first.focus();
  }
}

export function AccessibleModal({
  isOpen,
  onClose,
  title,
  subtitle,
  headerKicker,
  children,
  maxWidthClass = 'max-w-2xl',
}: {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  headerKicker?: React.ReactNode;
  children: React.ReactNode;
  maxWidthClass?: string;
}) {
  const titleId = useId();
  const subtitleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const previousActive =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      trapDialogFocusKeyDown(dialogRef.current, e);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousActive?.isConnected) {
        previousActive.focus();
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#050811]/80 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
        className={`bg-[#121A2F] border border-[#293650] rounded-2xl w-full ${maxWidthClass} max-h-[90vh] overflow-y-auto shadow-[0_24px_64px_rgba(0,0,0,0.65)] text-[#F8FAFC]`}
      >
        <div className="sticky top-0 z-10 bg-[#121A2F]/95 backdrop-blur-md border-b border-[#293650] px-6 py-4 flex items-start justify-between gap-4">
          <div className="space-y-1 flex-1 min-w-0">
            {headerKicker && <div className="mb-1.5">{headerKicker}</div>}
            <h2
              id={titleId}
              className="font-display text-lg sm:text-xl font-bold text-[#F8FAFC] leading-snug"
            >
              {title}
            </h2>
            {subtitle && (
              <p id={subtitleId} className="text-xs sm:text-sm text-[#A7B4CC]">
                {subtitle}
              </p>
            )}
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 rounded-xl text-[#A7B4CC] hover:text-[#F8FAFC] hover:bg-[#18233B] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22D3EE] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}

// ============================================================================
// 8. INLINE ALERT & EMPTY STATE
// ============================================================================
export function InlineAlert({
  variant,
  tone,
  title,
  message,
  description,
  action,
  onDismiss,
}: {
  variant?: 'info' | 'warning' | 'error' | 'success';
  tone?: 'info' | 'warning' | 'error' | 'success';
  title?: string;
  message?: string;
  description?: string;
  action?: React.ReactNode;
  onDismiss?: () => void;
}) {
  const resolvedVariant = variant ?? tone ?? 'info';
  const resolvedMessage = message ?? description ?? '';

  const styles = {
    info: 'bg-[#18233B] border-[#22D3EE]/35 text-[#F8FAFC]',
    warning: 'bg-[#FBBF24]/10 border-[#FBBF24]/35 text-[#FBBF24]',
    error: 'bg-[#F87171]/10 border-[#F87171]/35 text-[#F87171]',
    success: 'bg-[#22D3EE]/10 border-[#22D3EE]/35 text-[#22D3EE]',
  }[resolvedVariant];

  const Icon = {
    info: Info,
    warning: AlertTriangle,
    error: AlertCircle,
    success: CheckCircle2,
  }[resolvedVariant];

  return (
    <div
      role="status"
      className={`border rounded-xl px-4 py-3 text-xs flex items-start justify-between gap-3 ${styles}`}
    >
      <div className="flex items-start gap-2.5 flex-1">
        <Icon className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-2 flex-1">
          <div>
            {title && <div className="font-semibold mb-0.5">{title}</div>}
            <div className="leading-relaxed text-[#F8FAFC]/90">
              {resolvedMessage}
            </div>
          </div>
          {action && <div>{action}</div>}
        </div>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss alert"
          className="p-0.5 rounded hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

export function EmptyStateCard({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  primaryAction,
  secondaryAction,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  primaryAction?: React.ReactNode;
  secondaryAction?: React.ReactNode;
}) {
  return (
    <div className="bg-[#121A2F] border border-[#293650] rounded-2xl p-10 text-center max-w-lg mx-auto my-6">
      {icon && (
        <div className="w-12 h-12 rounded-2xl bg-[#18233B] border border-[#293650] text-[#22D3EE] flex items-center justify-center mx-auto mb-4">
          {icon}
        </div>
      )}
      <h3 className="font-display text-base font-bold text-[#F8FAFC] mb-1.5">
        {title}
      </h3>
      {description && (
        <p className="text-xs sm:text-sm text-[#A7B4CC] leading-relaxed mb-5">
          {description}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-center gap-2.5">
        {primaryAction ? (
          primaryAction
        ) : (
          actionLabel &&
          onAction && (
            <Button variant="primary" size="md" onClick={onAction}>
              {actionLabel}
            </Button>
          )
        )}
        {secondaryAction}
      </div>
    </div>
  );
}

export function OpportunityCardSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="bg-[#121A2F] border border-[#293650] rounded-2xl p-6 space-y-4 animate-pulse"
    >
      <div className="flex items-center justify-between gap-4">
        <div className="h-5 bg-[#18233B] rounded-lg w-32" />
        <div className="h-5 bg-[#18233B] rounded-lg w-24" />
      </div>
      <div className="h-6 bg-[#18233B] rounded-lg w-3/4" />
      <div className="space-y-2">
        <div className="h-3.5 bg-[#18233B] rounded w-full" />
        <div className="h-3.5 bg-[#18233B] rounded w-5/6" />
      </div>
      <div className="pt-3 border-t border-[#293650] flex items-center justify-between">
        <div className="h-4 bg-[#18233B] rounded w-28" />
        <div className="h-8 bg-[#18233B] rounded-xl w-32" />
      </div>
    </div>
  );
}

// ============================================================================
// 9. REDESIGNED OPPORTUNITY CARD (SECTION 6 OF PROMPT)
// ============================================================================
export interface OpportunityCardProps {
  opportunity?: OpportunityRecord;
  opp?: OpportunityRecord;
  eligibility: EligibilityAssessment;
  deadlineMetrics?: unknown;
  savedStage?: ApplicationStage;
  savedRecord?: Partial<TrackedApplication> | null;
  onSaveToggle?: (oppId: string, stage: ApplicationStage | 'Remove') => void;
  onSaveOrUpdateStage?: (opp: OpportunityRecord, stage: ApplicationStage) => void;
  onRemoveSaved?: (id: string) => void;
  onInspect: (oppId: string) => void;
  matchedFields?: string[];
  matchReasons?: string[];
  onHide?: (oppId: string) => void;
  onReport?: (oppId: string, reason: string) => void;
  isReported?: boolean;
}

export function OpportunityCard({
  opportunity,
  opp,
  eligibility,
  savedStage,
  savedRecord,
  onSaveToggle,
  onSaveOrUpdateStage,
  onRemoveSaved,
  onInspect,
  matchedFields,
  matchReasons,
  onHide,
  onReport,
  isReported = false,
}: OpportunityCardProps) {
  const record = (opportunity ?? opp)!;
  const catMeta = getCategoryVisualMeta(record.category);
  const CategoryIcon = catMeta.icon;
  const deadlineMetrics = getDeadlineMetrics(record.deadline);
  const resolvedSavedStage = savedStage ?? savedRecord?.stage;

  const handleSave = (oppId: string, stage: ApplicationStage | 'Remove') => {
    if (onSaveToggle) {
      onSaveToggle(oppId, stage);
    } else if (stage === 'Remove' && onRemoveSaved) {
      onRemoveSaved(savedRecord?.id || oppId);
    } else if (stage !== 'Remove' && onSaveOrUpdateStage) {
      onSaveOrUpdateStage(record, stage);
    }
  };

  const hasKnownCompensation = Boolean(
    record.compensation &&
      record.compensation.trim().length > 0 &&
      record.compensation.toLowerCase() !== 'unknown' &&
      record.compensation.toLowerCase() !== 'not specified'
  );

  return (
    <article
      className={`group relative eiq-bento-card bg-[#121A2F] hover:bg-[#18233B]/90 border rounded-2xl p-5 sm:p-6 transition-all duration-200 flex flex-col justify-between gap-4 ${
        deadlineMetrics.isExpired
          ? 'border-[#293650]/60 opacity-80'
          : 'border-[#293650] hover:border-[#8B5CF6]/60'
      }`}
    >
      <div className="space-y-3.5">
        {/* 6.1 TOP ROW: Category Icon + Label, Organization, Save/Bookmark */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border ${catMeta.badgeClass}`}
            >
              <CategoryIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{record.category}</span>
            </span>

            <span className="text-xs font-medium text-[#A7B4CC] truncate max-w-[220px]">
              {record.organization}
            </span>

            {record.isDemoData && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-mono uppercase tracking-wider bg-[#FBBF24]/15 text-[#FBBF24] border border-[#FBBF24]/30">
                Demo Data
              </span>
            )}
          </div>

          {/* Save / Stage Control */}
          {(onSaveToggle || onSaveOrUpdateStage) && (
            <div className="flex items-center gap-1.5 shrink-0">
              {resolvedSavedStage ? (
                <div className="inline-flex items-center bg-[#18233B] border border-[#8B5CF6]/50 rounded-xl px-2.5 py-1 gap-1.5">
                  <Bookmark
                    className="w-3.5 h-3.5 text-[#A78BFA] fill-[#A78BFA] shrink-0"
                    aria-hidden="true"
                  />
                  <select
                    aria-label={`Application stage for ${record.title}`}
                    value={resolvedSavedStage}
                    onChange={(e) => {
                      const val = e.target.value;
                      handleSave(
                        record.id,
                        val as ApplicationStage | 'Remove'
                      );
                    }}
                    className="text-xs font-semibold text-[#F8FAFC] bg-transparent focus:outline-none cursor-pointer pr-1"
                  >
                    {APPLICATION_STAGES.map((st) => (
                      <option
                        key={st}
                        value={st}
                        className="bg-[#121A2F] text-[#F8FAFC]"
                      >
                        {st}
                      </option>
                    ))}
                    <option value="Remove" className="bg-[#121A2F] text-[#F87171]">
                      Remove from Tracker
                    </option>
                  </select>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSave(record.id, 'Saved')}
                  aria-label={`Save ${record.title}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-[#18233B] text-[#A7B4CC] hover:text-[#F8FAFC] hover:border-[#8B5CF6]/50 border border-[#293650] transition-colors cursor-pointer"
                >
                  <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Save</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* 6.2 MAIN CONTENT: Opportunity Title & 2-3 Line Summary */}
        <div className="space-y-1.5">
          <h3 className="font-display text-lg sm:text-[20px] font-bold text-[#F8FAFC] leading-snug tracking-tight">
            <button
              type="button"
              onClick={() => onInspect(record.id)}
              className="text-left hover:text-[#C4B5FD] transition-colors focus-visible:outline-none focus-visible:underline cursor-pointer"
            >
              {record.title}
            </button>
          </h3>

          <p className="text-xs sm:text-sm text-[#A7B4CC] leading-relaxed line-clamp-2">
            {record.summary}
          </p>
        </div>

        {/* 6.3 KEY FACTS ROW: Deadline Status, Location/Remote, Compensation (when known), Eligibility */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <EligibilityIndicator
            status={eligibility.status}
            passportState={eligibility.passportState}
          />

          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0B1020]/70 border border-[#293650]">
            <DeadlineIndicator deadline={record.deadline} />
          </div>

          <span className="inline-flex items-center gap-1 text-xs text-[#A7B4CC] bg-[#0B1020]/70 border border-[#293650] px-2.5 py-1 rounded-lg">
            <MapPin
              className="w-3.5 h-3.5 text-[#22D3EE] shrink-0"
              aria-hidden="true"
            />
            <span className="truncate max-w-[160px]">
              {record.workMode === 'Remote'
                ? 'Remote'
                : `${record.location} (${record.workMode})`}
            </span>
          </span>

          {hasKnownCompensation && (
            <span className="inline-flex items-center gap-1 text-xs font-mono text-[#F8FAFC] bg-[#0B1020]/70 border border-[#293650] px-2.5 py-1 rounded-lg">
              <Wallet
                className="w-3.5 h-3.5 text-[#22D3EE] shrink-0"
                aria-hidden="true"
              />
              <span className="truncate max-w-[200px]">{record.compensation}</span>
            </span>
          )}
        </div>

        {/* Match explanation pill if search query / reasons matched */}
        {((matchedFields && matchedFields.length > 0) ||
          (matchReasons && matchReasons.length > 0)) && (
          <div className="text-[11px] text-[#22D3EE] flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-[#22D3EE]" />
            <span className="truncate">
              {matchedFields && matchedFields.length > 0
                ? `Matched on: ${matchedFields.slice(0, 3).join(', ')}`
                : matchReasons?.slice(0, 2).join(' · ')}
            </span>
          </div>
        )}
      </div>

      {/* 6.4 FOOTER ROW: View Opportunity Primary Action + Secondary Official Link & Utility Actions */}
      <div className="pt-3.5 border-t border-[#293650]/80 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <SourceProvenanceLine
            sourceName={record.sourceName}
            verificationStatus={record.verificationStatus}
            lastChecked={record.lastVerifiedAt || record.lastChecked}
            opportunity={record}
          />
        </div>

        <div className="flex items-center gap-2 ml-auto">
          {onHide && (
            <button
              type="button"
              onClick={() => onHide(record.id)}
              title="Hide this opportunity from feed"
              aria-label={`Hide ${record.title}`}
              className="p-2 rounded-lg text-[#64748B] hover:text-[#A7B4CC] hover:bg-[#18233B] transition-colors cursor-pointer"
            >
              <EyeOff className="w-3.5 h-3.5" />
            </button>
          )}
          {onReport && (
            <button
              type="button"
              onClick={() =>
                onReport(record.id, 'Flagged for verification check')
              }
              disabled={isReported}
              title={
                isReported
                  ? 'Reported for review'
                  : 'Report inaccurate details or broken link'
              }
              aria-label={`Report ${record.title}`}
              className={`p-2 rounded-lg transition-colors cursor-pointer ${
                isReported
                  ? 'text-[#FBBF24] bg-[#FBBF24]/10'
                  : 'text-[#64748B] hover:text-[#F87171] hover:bg-[#18233B]'
              }`}
            >
              <Flag className="w-3.5 h-3.5" />
            </button>
          )}

          {record.officialUrl && (
            <a
              href={record.officialUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-[#A7B4CC] hover:text-[#F8FAFC] bg-[#0B1020] hover:bg-[#18233B] border border-[#293650] transition-colors"
            >
              <span>Official Portal</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          )}

          <Button
            variant="primary"
            size="sm"
            onClick={() => onInspect(record.id)}
          >
            View opportunity
          </Button>
        </div>
      </div>
    </article>
  );
}
