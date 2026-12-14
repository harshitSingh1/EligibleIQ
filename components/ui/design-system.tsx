'use client';

import React, { useId, useEffect, useRef } from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';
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
  Columns3,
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
      'inline-flex items-center justify-center font-semibold whitespace-nowrap transition-all duration-150 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--eiq-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--eiq-canvas)] disabled:opacity-50 disabled:cursor-not-allowed select-none cursor-pointer';

    const variantStyles: Record<ButtonVariant, string> = {
      primary:
        'bg-[var(--eiq-action)] hover:bg-[var(--eiq-action-hover)] text-white shadow-[var(--eiq-shadow-glow)] border border-transparent',
      secondary:
        'bg-[var(--eiq-surface)] text-[var(--eiq-ink)] hover:bg-[var(--eiq-soft-alt)] border border-[var(--eiq-border)] hover:border-[var(--eiq-border-strong)] shadow-[var(--eiq-shadow-sm)]',
      outline:
        'bg-transparent text-[var(--eiq-ink)] border border-[var(--eiq-border-strong)] hover:bg-[var(--eiq-soft-alt)]',
      ghost:
        'bg-transparent text-[var(--eiq-muted)] hover:bg-[var(--eiq-soft-alt)] hover:text-[var(--eiq-ink)]',
      danger:
        'bg-[var(--color-error-bg)] text-[var(--color-error)] border border-[var(--color-error-border)] hover:opacity-90',
      destructive:
        'bg-[var(--color-error-bg)] text-[var(--color-error)] border border-[var(--color-error-border)] hover:opacity-90',
      link: 'bg-transparent text-[var(--eiq-primary)] hover:underline px-1',
      teal: 'bg-[var(--eiq-ice)] text-[var(--eiq-blue)] border border-[var(--eiq-blue)]/30 hover:opacity-90',
    };

    const sizeStyles: Record<ButtonSize, string> = {
      sm: 'text-sm px-3.5 py-2 min-h-[38px] gap-1.5',
      md: 'text-sm px-4 py-2.5 min-h-[42px] gap-2',
      lg: 'text-base px-5 py-3 min-h-[48px] gap-2.5',
    };

    const resolvedLeftIcon = iconLeft ?? leftIcon;
    const resolvedRightIcon = iconRight ?? rightIcon;

    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || busy}
        className={cn(
          baseStyles,
          variantStyles[variant],
          sizeStyles[size],
          className
        )}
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
        badgeClass:
          'bg-[var(--eiq-soft)] text-[var(--eiq-primary)] border-[var(--eiq-border)]',
        accentColor: 'var(--eiq-primary)',
      };
    case 'Scholarships':
      return {
        icon: Award,
        badgeClass:
          'bg-[var(--eiq-rose)] text-[var(--eiq-coral)] border-[var(--eiq-coral)]/25',
        accentColor: 'var(--eiq-coral)',
      };
    case 'Fellowships':
    case 'Research':
      return {
        icon: FlaskConical,
        badgeClass:
          'bg-[var(--eiq-soft-alt)] text-[var(--eiq-primary)] border-[var(--eiq-border)]',
        accentColor: 'var(--eiq-primary)',
      };
    case 'Hackathons':
    case 'Competitions':
    case 'Open source':
      return {
        icon: Code2,
        badgeClass:
          'bg-[var(--eiq-ice)] text-[var(--eiq-blue)] border-[var(--eiq-blue)]/25',
        accentColor: 'var(--eiq-blue)',
      };
    case 'Government':
    case 'Exam-based recruitment':
      return {
        icon: Landmark,
        badgeClass:
          'bg-[var(--color-warning-bg)] text-[var(--color-warning-text)] border-[var(--color-warning-border)]',
        accentColor: 'var(--eiq-sun)',
      };
    case 'Student programs':
    case 'Virtual experiences':
      return {
        icon: GraduationCap,
        badgeClass:
          'bg-[var(--eiq-rose)] text-[var(--eiq-coral)] border-[var(--eiq-coral)]/25',
        accentColor: 'var(--eiq-coral)',
      };
    default:
      return {
        icon: Sparkles,
        badgeClass:
          'bg-[var(--eiq-soft)] text-[var(--eiq-primary)] border-[var(--eiq-border)]',
        accentColor: 'var(--eiq-primary)',
      };
  }
}

// ============================================================================
// 3. ELIGIBILITY STATUS INDICATOR (Semantic green only for verified Eligible)
// ============================================================================
export function EligibilityIndicator({
  status,
  passportState,
}: {
  status:
    | EligibilityAssessment['status']
    | 'ELIGIBLE'
    | 'CHECK_NEEDED'
    | 'INELIGIBLE';
  passportState?: EligibilityAssessment['passportState'];
  headlineReason?: string;
  confirmCount?: number;
  showNonGuaranteeNote?: boolean;
}) {
  if (passportState === 'Not evaluated') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--eiq-muted)] bg-[var(--eiq-soft-alt)] border border-[var(--eiq-border)] px-3 py-1 rounded-lg">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Not evaluated</span>
      </span>
    );
  }
  if (passportState === 'More information needed') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--color-warning-text)] bg-[var(--color-warning-bg)] border border-[var(--color-warning-border)] px-3 py-1 rounded-lg">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>More info needed</span>
      </span>
    );
  }
  if (
    status === 'Eligible' ||
    status === 'ELIGIBLE' ||
    passportState === 'Likely eligible'
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--color-success)] bg-[var(--color-success-bg)] border border-[var(--color-success-border)] px-3 py-1 rounded-lg">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>
          {passportState === 'Likely eligible' ? 'Likely eligible' : 'Eligible'}
        </span>
      </span>
    );
  }
  if (
    status === 'Potential match / Needs confirmation' ||
    status === 'CHECK_NEEDED'
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--color-warning-text)] bg-[var(--color-warning-bg)] border border-[var(--color-warning-border)] px-3 py-1 rounded-lg">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Needs Profile Check</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--color-error)] bg-[var(--color-error-bg)] border border-[var(--color-error-border)] px-3 py-1 rounded-lg">
      <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>
        {passportState === 'Potential mismatch'
          ? 'Potential mismatch'
          : 'Check Criteria'}
      </span>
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
        className="inline-flex items-center gap-1.5 text-sm font-mono tabular-nums text-[var(--eiq-muted)]"
        title="No official deadline listed"
      >
        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>No deadline listed</span>
      </span>
    );
  }

  const metrics = getDeadlineMetrics(trimmed);

  let colorStyles = 'text-[var(--eiq-muted)]';
  if (metrics.isExpired) {
    colorStyles = 'text-[var(--eiq-muted)] opacity-75 line-through';
  } else if (metrics.daysRemaining !== null && metrics.daysRemaining <= 3) {
    colorStyles = 'text-[var(--color-error)] font-semibold';
  } else if (metrics.isClosingSoon) {
    colorStyles = 'text-[var(--color-warning-text)] font-semibold';
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-sm font-mono tabular-nums ${colorStyles}`}
      title={`Official Deadline: ${trimmed}`}
    >
      <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{metrics.label}</span>
    </span>
  );
}

// ============================================================================
// 5. SOURCE PROVENANCE LINE & STUDENT-FACING TRUST INDICATORS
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
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[var(--eiq-muted)]">
        {visibleIndicators.map((ind, idx) => (
          <React.Fragment key={ind.slug}>
            {idx > 0 && (
              <span aria-hidden="true" className="text-[var(--eiq-border-strong)]">
                ·
              </span>
            )}
            <span
              title={ind.meaning}
              className={`inline-flex items-center gap-1 font-medium ${
                ind.tone === 'emerald' || ind.tone === 'teal'
                  ? 'text-[var(--eiq-primary)]'
                  : ind.tone === 'amber'
                    ? 'text-[var(--color-warning-text)]'
                    : 'text-[var(--eiq-muted)]'
              }`}
            >
              {ind.slug === 'official_source' ||
              ind.slug === 'source_checked' ? (
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              ) : ind.slug === 'information_needs_review' ? (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              ) : null}
              <span>{ind.label}</span>
            </span>
          </React.Fragment>
        ))}
        <span aria-hidden="true" className="text-[var(--eiq-border-strong)]">
          ·
        </span>
        <span className="truncate max-w-[200px] text-[var(--eiq-ink)] font-medium">
          {trust.sourceAttributionLabel}
        </span>
        {trust.lastVerifiedDisplay && (
          <>
            <span aria-hidden="true" className="text-[var(--eiq-border-strong)]">
              ·
            </span>
            <span
              className="font-mono text-xs text-[var(--eiq-muted)]"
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
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[var(--eiq-muted)]">
      <span className="inline-flex items-center gap-1 font-medium text-[var(--eiq-primary)]">
        <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{isVerified ? 'Source checked' : verificationStatus}</span>
      </span>
      <span aria-hidden="true" className="text-[var(--eiq-border-strong)]">
        ·
      </span>
      <span className="truncate max-w-[220px] text-[var(--eiq-ink)] font-medium">
        {sourceName}
      </span>
      {lastChecked && (
        <>
          <span aria-hidden="true" className="text-[var(--eiq-border-strong)]">
            ·
          </span>
          <span className="font-mono text-xs text-[var(--eiq-muted)]">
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
    <div className="space-y-2">
      <label
        htmlFor={id}
        className="block text-sm font-semibold text-[var(--eiq-ink)]"
      >
        {label}
        {required && (
          <span className="text-[var(--color-error)] ml-0.5" aria-hidden="true">
            *
          </span>
        )}
        {optionalLabel && !required && (
          <span className="text-xs font-normal text-[var(--eiq-muted)] ml-1.5">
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
        <p id={hintId} className="text-xs text-[var(--eiq-muted)]">
          {resolvedHint}
        </p>
      )}
      {resolvedError && (
        <p
          id={errorId}
          role="alert"
          className="text-sm font-medium text-[var(--color-error)] flex items-center gap-1.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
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
    className={`w-full text-base bg-[var(--eiq-canvas)] border rounded-xl px-3.5 py-2.5 text-[var(--eiq-ink)] placeholder:text-[var(--eiq-muted)]/75 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--eiq-primary)] focus-visible:border-transparent ${
      props['aria-invalid'] || hasError
        ? 'border-[var(--color-error)] bg-[var(--color-error-bg)]'
        : 'border-[var(--eiq-border)] hover:border-[var(--eiq-border-strong)]'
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
    className={`w-full text-base bg-[var(--eiq-canvas)] border rounded-xl px-3.5 py-2.5 text-[var(--eiq-ink)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--eiq-primary)] focus-visible:border-transparent ${
      props['aria-invalid']
        ? 'border-[var(--color-error)] bg-[var(--color-error-bg)]'
        : 'border-[var(--eiq-border)] hover:border-[var(--eiq-border-strong)]'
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
    className={`w-full text-base bg-[var(--eiq-canvas)] border rounded-xl px-3.5 py-2.5 text-[var(--eiq-ink)] placeholder:text-[var(--eiq-muted)]/75 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--eiq-primary)] focus-visible:border-transparent ${
      props['aria-invalid']
        ? 'border-[var(--color-error)] bg-[var(--color-error-bg)]'
        : 'border-[var(--eiq-border)] hover:border-[var(--eiq-border-strong)]'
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
        <div className="text-sm font-medium text-[var(--eiq-ink)] group-hover:text-[var(--eiq-primary)] transition-colors">
          {label}
        </div>
        {description && (
          <div className="text-xs text-[var(--eiq-muted)] mt-0.5 leading-relaxed">
            {description}
          </div>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--eiq-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--eiq-canvas)] ${
          checked ? 'bg-[var(--eiq-action)]' : 'bg-[var(--eiq-border-strong)]'
        }`}
      >
        <span
          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-150 ${
            checked ? 'translate-x-5' : 'translate-x-0'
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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#100D20]/70 backdrop-blur-md"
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
        className={`bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-t-2xl sm:rounded-2xl w-full ${maxWidthClass} max-h-[94dvh] sm:max-h-[90dvh] overflow-y-auto overscroll-contain shadow-[var(--shadow-drawer)] text-[var(--eiq-ink)]`}
      >
        <div className="sticky top-0 z-10 bg-[var(--eiq-surface)]/95 backdrop-blur-md border-b border-[var(--eiq-border)] px-4 sm:px-6 py-3.5 sm:py-4 flex items-start justify-between gap-3">
          <div className="space-y-1 flex-1 min-w-0">
            {headerKicker && <div className="mb-1.5">{headerKicker}</div>}
            <h2
              id={titleId}
              className="font-display text-lg sm:text-2xl font-bold text-[var(--eiq-ink)] leading-snug"
            >
              {title}
            </h2>
            {subtitle && (
              <p id={subtitleId} className="text-xs sm:text-sm text-[var(--eiq-muted)]">
                {subtitle}
              </p>
            )}
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-w-[44px] min-h-[44px] shrink-0 grid place-items-center rounded-xl text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] hover:bg-[var(--eiq-soft-alt)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--eiq-primary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{children}</div>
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
    info: 'bg-[var(--eiq-soft-alt)] border-[var(--eiq-border)] text-[var(--eiq-ink)]',
    warning:
      'bg-[var(--color-warning-bg)] border-[var(--color-warning-border)] text-[var(--color-warning-text)]',
    error:
      'bg-[var(--color-error-bg)] border-[var(--color-error-border)] text-[var(--color-error)]',
    success:
      'bg-[var(--color-success-bg)] border-[var(--color-success-border)] text-[var(--color-success)]',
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
      className={`border rounded-xl px-4 py-3.5 text-sm flex items-start justify-between gap-3 ${styles}`}
    >
      <div className="flex items-start gap-2.5 flex-1">
        <Icon className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-2 flex-1">
          <div>
            {title && <div className="font-semibold mb-0.5">{title}</div>}
            <div className="leading-relaxed opacity-95">{resolvedMessage}</div>
          </div>
          {action && <div>{action}</div>}
        </div>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss alert"
          className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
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
    <div className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-2xl p-10 text-center max-w-lg mx-auto my-6 shadow-[var(--eiq-shadow-sm)]">
      {icon && (
        <div className="w-12 h-12 rounded-2xl bg-[var(--eiq-soft-alt)] border border-[var(--eiq-border)] text-[var(--eiq-primary)] flex items-center justify-center mx-auto mb-4">
          {icon}
        </div>
      )}
      <h3 className="font-display text-lg font-bold text-[var(--eiq-ink)] mb-2">
        {title}
      </h3>
      {description && (
        <p className="text-sm sm:text-base text-[var(--eiq-muted)] leading-relaxed mb-6">
          {description}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-center gap-3">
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
      className="bg-[var(--eiq-surface)] border border-[var(--eiq-border)] rounded-2xl p-6 space-y-4 animate-pulse"
    >
      <div className="flex items-center justify-between gap-4">
        <div className="h-5 bg-[var(--eiq-soft-alt)] rounded-lg w-32" />
        <div className="h-5 bg-[var(--eiq-soft-alt)] rounded-lg w-24" />
      </div>
      <div className="h-6 bg-[var(--eiq-soft-alt)] rounded-lg w-3/4" />
      <div className="space-y-2">
        <div className="h-3.5 bg-[var(--eiq-soft-alt)] rounded w-full" />
        <div className="h-3.5 bg-[var(--eiq-soft-alt)] rounded w-5/6" />
      </div>
      <div className="pt-3 border-t border-[var(--eiq-border)] flex items-center justify-between">
        <div className="h-4 bg-[var(--eiq-soft-alt)] rounded w-28" />
        <div className="h-8 bg-[var(--eiq-soft-alt)] rounded-xl w-32" />
      </div>
    </div>
  );
}

// ============================================================================
// 9. OPPORTUNITY CARD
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
      className={`group relative eiq-bento-card rounded-2xl p-4 sm:p-6 min-w-0 transition-all duration-200 flex flex-col justify-between gap-4 ${
        deadlineMetrics.isExpired
          ? 'opacity-80'
          : 'hover:border-[var(--eiq-primary)]/50'
      }`}
    >
      <div className="space-y-3.5 min-w-0">
        {/* TOP ROW: Category, Organization, Save/Bookmark */}
        <div className="flex flex-wrap items-start justify-between gap-2.5 sm:gap-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border ${catMeta.badgeClass}`}
            >
              <CategoryIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{record.category}</span>
            </span>

            <span className="text-sm font-medium text-[var(--eiq-muted)] truncate max-w-full sm:max-w-[220px]">
              {record.organization}
            </span>

            {record.isDemoData && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-mono uppercase tracking-wider bg-[var(--color-warning-bg)] text-[var(--color-warning-text)] border border-[var(--color-warning-border)]">
                Demo Data
              </span>
            )}
          </div>

          {/* Save / Stage Control */}
          {(onSaveToggle || onSaveOrUpdateStage) && (
            <div className="flex items-center gap-1.5 shrink-0">
              {resolvedSavedStage ? (
                <div className="inline-flex items-center bg-[var(--eiq-soft-alt)] border border-[var(--eiq-primary)]/40 rounded-xl px-2.5 min-h-[44px] sm:min-h-[38px] gap-1.5">
                  <Bookmark
                    className="w-3.5 h-3.5 text-[var(--eiq-primary)] fill-[var(--eiq-primary)] shrink-0"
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
                    className="text-base sm:text-sm font-semibold text-[var(--eiq-ink)] bg-transparent focus:outline-none cursor-pointer pr-1"
                  >
                    {APPLICATION_STAGES.map((st) => (
                      <option
                        key={st}
                        value={st}
                        className="bg-[var(--eiq-surface)] text-[var(--eiq-ink)]"
                      >
                        {st}
                      </option>
                    ))}
                    <option
                      value="Remove"
                      className="bg-[var(--eiq-surface)] text-[var(--color-error)]"
                    >
                      Remove from Tracker
                    </option>
                  </select>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSave(record.id, 'Saved')}
                  aria-label={`Save ${record.title}`}
                  className="inline-flex items-center gap-1.5 px-3 min-h-[44px] sm:min-h-[38px] rounded-xl text-sm font-medium bg-[var(--eiq-soft-alt)] text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] hover:border-[var(--eiq-primary)]/40 border border-[var(--eiq-border)] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Bookmark className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Save</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* MAIN CONTENT: Opportunity Title & Summary */}
        <div className="space-y-1.5 min-w-0">
          <h3 className="font-display text-lg sm:text-xl font-bold text-[var(--eiq-ink)] leading-snug tracking-tight break-words">
            <button
              type="button"
              onClick={() => onInspect(record.id)}
              className="text-left hover:text-[var(--eiq-primary)] transition-colors focus-visible:outline-none focus-visible:underline cursor-pointer"
            >
              {record.title}
            </button>
          </h3>

          <p className="text-sm sm:text-base text-[var(--eiq-muted)] leading-relaxed line-clamp-2">
            {record.summary}
          </p>
        </div>

        {/* KEY FACTS ROW */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1">
          <EligibilityIndicator
            status={eligibility.status}
            passportState={eligibility.passportState}
          />

          <div className="inline-flex items-center gap-1.5 text-sm text-[var(--eiq-muted)]">
            <DeadlineIndicator deadline={record.deadline} />
          </div>

          <span className="inline-flex items-center gap-1.5 text-sm text-[var(--eiq-muted)]">
            <MapPin
              className="w-3.5 h-3.5 text-[var(--eiq-blue)] shrink-0"
              aria-hidden="true"
            />
            <span className="truncate max-w-[190px]">
              {record.workMode === 'Remote'
                ? 'Remote'
                : `${record.location} (${record.workMode})`}
            </span>
          </span>

          {hasKnownCompensation && (
            <span className="inline-flex items-center gap-1.5 text-sm font-mono text-[var(--eiq-ink)]">
              <Wallet
                className="w-3.5 h-3.5 text-[var(--eiq-primary)] shrink-0"
                aria-hidden="true"
              />
              <span className="truncate max-w-[200px]">
                {record.compensation}
              </span>
            </span>
          )}
        </div>

        {/* Match explanation line */}
        {((matchedFields && matchedFields.length > 0) ||
          (matchReasons && matchReasons.length > 0)) && (
          <div className="text-xs text-[var(--eiq-blue)] flex items-center gap-1.5 font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--eiq-blue)]" />
            <span className="truncate">
              {matchedFields && matchedFields.length > 0
                ? `Matched on: ${matchedFields.slice(0, 3).join(', ')}`
                : matchReasons?.slice(0, 2).join(' · ')}
            </span>
          </div>
        )}
      </div>

      {/* FOOTER ROW */}
      <div className="pt-3.5 border-t border-[var(--eiq-border)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <SourceProvenanceLine
            sourceName={record.sourceName}
            verificationStatus={record.verificationStatus}
            lastChecked={record.lastVerifiedAt || record.lastChecked}
            opportunity={record}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 ml-auto w-full sm:w-auto justify-end">
          {onHide && (
            <button
              type="button"
              onClick={() => onHide(record.id)}
              title="Hide this opportunity from feed"
              aria-label={`Hide ${record.title}`}
              className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] grid place-items-center rounded-lg text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] hover:bg-[var(--eiq-soft-alt)] transition-colors cursor-pointer"
            >
              <EyeOff className="w-4 h-4" />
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
              className={`min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] grid place-items-center rounded-lg transition-colors cursor-pointer ${
                isReported
                  ? 'text-[var(--color-warning-text)] bg-[var(--color-warning-bg)]'
                  : 'text-[var(--eiq-muted)] hover:text-[var(--color-error)] hover:bg-[var(--eiq-soft-alt)]'
              }`}
            >
              <Flag className="w-4 h-4" />
            </button>
          )}

          <Link
            href={`/opportunity-comparison?compare=${encodeURIComponent(record.id)}`}
            aria-label={`Compare ${record.title}`}
            className="inline-flex items-center gap-1.5 px-3 min-h-[44px] sm:min-h-[38px] rounded-xl text-sm font-medium text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] bg-[var(--eiq-canvas)] hover:bg-[var(--eiq-soft-alt)] border border-[var(--eiq-border)] transition-colors whitespace-nowrap"
          >
            <Columns3 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Compare</span>
          </Link>

          {record.officialUrl && (
            <a
              href={record.officialUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 min-h-[44px] sm:min-h-[38px] rounded-xl text-sm font-medium text-[var(--eiq-muted)] hover:text-[var(--eiq-ink)] bg-[var(--eiq-canvas)] hover:bg-[var(--eiq-soft-alt)] border border-[var(--eiq-border)] transition-colors whitespace-nowrap"
            >
              <span>Official Portal</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          )}

          <Button
            variant="primary"
            size="sm"
            className="min-h-[44px] sm:min-h-[38px] flex-1 sm:flex-initial justify-center"
            onClick={() => onInspect(record.id)}
          >
            View opportunity
          </Button>
        </div>
      </div>
    </article>
  );
}
