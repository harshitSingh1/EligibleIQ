import React from 'react';
import Link from 'next/link';
import { RefreshCw, WifiOff, AlertTriangle, Clock } from 'lucide-react';
import styles from './ExperienceState.module.css';

export type ExperienceStateKind =
  | 'loading'
  | 'refreshing'
  | 'empty'
  | 'no-search-results'
  | 'no-matches'
  | 'unavailable'
  | 'offline'
  | 'error'
  | 'auth-required'
  | 'permission-denied'
  | 'restricted'
  | 'expired'
  | 'missing-profile'
  | 'not-found';

export type ExperienceStateVariant = 'page' | 'section' | 'inline';
export type ExperienceSkeletonLayout = 'none' | 'cards' | 'list' | 'table' | 'detail';
export type ExperienceHeadingLevel = 'h1' | 'h2' | 'h3' | 'h4';

export interface ExperienceStateProps {
  kind: ExperienceStateKind;
  title: string;
  description: string;
  eyebrow?: string;
  variant?: ExperienceStateVariant;
  headingLevel?: ExperienceHeadingLevel;
  skeleton?: ExperienceSkeletonLayout;
  skeletonCount?: number;
  compact?: boolean;
  actionHref?: string;
  actionLabel?: string;
  secondaryActionHref?: string;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  onRetry?: () => void;
  retryLabel?: string;
  retryDisabled?: boolean;
  className?: string;
  focusOnMount?: boolean;
  testId?: string;
  children?: React.ReactNode;
}

/**
 * Strips raw stack traces, internal codes, or secret-like strings from error messages
 * before displaying them to end users or administrators.
 */
export function sanitizeUserFacingError(
  rawMessage: string | null | undefined,
  fallback = 'This request could not be completed right now. Please try again.'
): string {
  if (!rawMessage || typeof rawMessage !== 'string') return fallback;
  const trimmed = rawMessage.trim();
  if (!trimmed) return fallback;
  const unsafePatterns = [
    /\bat\s+[A-Za-z0-9_$.]+\s*\(/i,
    /FirebaseError:/i,
    /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|getaddrinfo/i,
    /AIza[0-9A-Za-z_-]{15,}/,
    /Bearer\s+[A-Za-z0-9._-]+/i,
    /eyJ[A-Za-z0-9_-]{10,}\./,
    /serviceAccount|private_key|BEGIN PRIVATE KEY/i,
    /SELECT\s+.*\s+FROM\s+/i,
  ];
  if (unsafePatterns.some((pattern) => pattern.test(trimmed)) || trimmed.length > 260) {
    return fallback;
  }
  return trimmed;
}

function getToneClass(kind: ExperienceStateKind): string {
  switch (kind) {
    case 'error':
    case 'unavailable':
    case 'permission-denied':
    case 'restricted':
      return styles.toneDanger;
    case 'offline':
    case 'expired':
    case 'missing-profile':
      return styles.toneWarning;
    case 'loading':
    case 'refreshing':
    case 'auth-required':
    case 'no-matches':
      return styles.toneAccent;
    default:
      return '';
  }
}

function getLiveRole(kind: ExperienceStateKind): 'status' | 'alert' | undefined {
  switch (kind) {
    case 'error':
    case 'unavailable':
    case 'offline':
    case 'permission-denied':
    case 'restricted':
      return 'alert';
    case 'loading':
    case 'refreshing':
      return 'status';
    default:
      return undefined;
  }
}

function StateArtwork({
  kind,
  compact,
}: {
  kind: ExperienceStateKind;
  compact?: boolean;
}) {
  const sizeClass = compact ? `${styles.art} ${styles.artCompact}` : styles.art;

  if (kind === 'loading' || kind === 'refreshing') {
    return (
      <svg viewBox="0 0 180 120" className={sizeClass} aria-hidden="true" focusable="false">
        <ellipse cx="90" cy="102" rx="54" ry="8" fill="#643CFF" opacity=".12" />
        <path d="M36 42L90 16 144 42 90 68Z" fill="#E8DFFF" />
        <path d="M36 42V80L90 106V68Z" fill="#9D85FF" />
        <path d="M90 68L144 42V80L90 106Z" fill="#643CFF" />
        <g className={styles.signal}>
          <circle
            cx="90"
            cy="48"
            r="14"
            fill="none"
            stroke="#22D3EE"
            strokeWidth="4"
            strokeDasharray="54 26"
            strokeLinecap="round"
          />
        </g>
      </svg>
    );
  }

  if (kind === 'offline') {
    return (
      <svg viewBox="0 0 180 120" className={sizeClass} aria-hidden="true" focusable="false">
        <ellipse cx="90" cy="104" rx="54" ry="7" fill="#F59E0B" opacity=".14" />
        <path
          d="M52 56C72 38 108 38 128 56"
          fill="none"
          stroke="#9D85FF"
          strokeWidth="5"
          strokeLinecap="round"
          opacity=".45"
        />
        <path
          d="M68 70C80 59 100 59 112 70"
          fill="none"
          stroke="#F59E0B"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <circle cx="90" cy="84" r="6" fill="#F59E0B" />
        <path d="M54 34L126 88" stroke="#E11D48" strokeWidth="5" strokeLinecap="round" />
      </svg>
    );
  }

  if (kind === 'error' || kind === 'unavailable') {
    return (
      <svg viewBox="0 0 180 120" className={sizeClass} aria-hidden="true" focusable="false">
        <ellipse cx="90" cy="104" rx="54" ry="7" fill="#E11D48" opacity=".12" />
        <path d="M90 22L134 90H46L90 22Z" fill="#FFF1F2" stroke="#E11D48" strokeWidth="3.5" strokeLinejoin="round" />
        <path d="M90 46V66" stroke="#E11D48" strokeWidth="5" strokeLinecap="round" />
        <circle cx="90" cy="77" r="3.5" fill="#E11D48" />
      </svg>
    );
  }

  if (kind === 'auth-required' || kind === 'permission-denied' || kind === 'restricted') {
    return (
      <svg viewBox="0 0 180 120" className={sizeClass} aria-hidden="true" focusable="false">
        <ellipse cx="90" cy="104" rx="52" ry="7" fill="#643CFF" opacity=".12" />
        <path
          d="M90 20L128 34V62C128 82 111 96 90 103C69 96 52 82 52 62V34L90 20Z"
          fill="#EDE9FE"
          stroke="#643CFF"
          strokeWidth="3.5"
          strokeLinejoin="round"
        />
        <rect x="76" y="54" width="28" height="22" rx="5" fill="#643CFF" />
        <path
          d="M82 54V48C82 43.6 85.6 40 90 40C94.4 40 98 43.6 98 48V54"
          fill="none"
          stroke="#643CFF"
          strokeWidth="4"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (kind === 'expired') {
    return (
      <svg viewBox="0 0 180 120" className={sizeClass} aria-hidden="true" focusable="false">
        <ellipse cx="90" cy="104" rx="52" ry="7" fill="#F59E0B" opacity=".14" />
        <circle cx="90" cy="58" r="32" fill="#FEF3C7" stroke="#D97706" strokeWidth="3.5" />
        <path d="M90 40V60L104 68" fill="none" stroke="#92400E" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (kind === 'no-matches' || kind === 'missing-profile') {
    return (
      <svg viewBox="0 0 180 120" className={sizeClass} aria-hidden="true" focusable="false">
        <ellipse cx="90" cy="104" rx="54" ry="7" fill="#643CFF" opacity=".12" />
        <rect x="46" y="26" width="88" height="68" rx="12" fill="#F5F3FF" stroke="#643CFF" strokeWidth="3.5" />
        <circle cx="72" cy="52" r="9" fill="#9D85FF" />
        <path d="M90 48H120M90 60H114M62 76H118" stroke="#643CFF" strokeWidth="4" strokeLinecap="round" />
      </svg>
    );
  }

  if (kind === 'no-search-results' || kind === 'not-found') {
    return (
      <svg viewBox="0 0 180 120" className={sizeClass} aria-hidden="true" focusable="false">
        <ellipse cx="90" cy="104" rx="54" ry="7" fill="#643CFF" opacity=".12" />
        <circle cx="82" cy="54" r="24" fill="#F5F3FF" stroke="#643CFF" strokeWidth="4" />
        <path d="M100 72L122 92" stroke="#643CFF" strokeWidth="6" strokeLinecap="round" />
        <path d="M73 54H91" stroke="#9D85FF" strokeWidth="4" strokeLinecap="round" />
      </svg>
    );
  }

  // Genuine empty horizon
  return (
    <svg viewBox="0 0 180 120" className={sizeClass} aria-hidden="true" focusable="false">
      <ellipse cx="90" cy="104" rx="54" ry="7" fill="#643CFF" opacity=".12" />
      <rect x="44" y="34" width="92" height="58" rx="12" fill="#F5F3FF" stroke="#9D85FF" strokeWidth="3.5" />
      <path d="M44 68H70L78 78H102L110 68H136" fill="none" stroke="#643CFF" strokeWidth="3.5" strokeLinejoin="round" />
    </svg>
  );
}

function SkeletonView({
  layout,
  count,
  title,
  description,
  headingLevel,
  testId,
}: {
  testId?: string;
  layout: Exclude<ExperienceSkeletonLayout, 'none'>;
  count: number;
  title: string;
  description: string;
  headingLevel: ExperienceHeadingLevel;
}) {
  const HeadingTag = headingLevel;
  const items = Array.from({ length: Math.max(1, Math.min(8, count)) });

  return (
    <section
      className={styles.skeletonWrapper}
      data-testid={testId}
      aria-busy="true"
      aria-label={title}
      role="status"
      aria-live="polite"
    >
      <div className={styles.skeletonStatusHeader}>
        <div className={styles.skeletonStatusCopy}>
          <RefreshCw className={`w-4 h-4 ${styles.spinIcon}`} aria-hidden="true" />
          <HeadingTag className="text-sm font-semibold m-0">{title}</HeadingTag>
        </div>
        <span className={styles.skeletonSub}>{description}</span>
      </div>

      {layout === 'cards' && (
        <div className={styles.skeletonGridCards}>
          {items.map((_, idx) => (
            <div key={idx} className={styles.skeletonCard} aria-hidden="true">
              <div className={`${styles.shimmerLine} ${styles.shimmerSm} w-1/3`} />
              <div className={`${styles.shimmerLine} ${styles.shimmerTall} w-5/6`} />
              <div className={`${styles.shimmerLine} w-full`} />
              <div className={`${styles.shimmerLine} w-2/3`} />
              <div className="flex gap-2 pt-2">
                <div className={`${styles.shimmerLine} w-20 h-6`} />
                <div className={`${styles.shimmerLine} w-24 h-6`} />
              </div>
            </div>
          ))}
        </div>
      )}

      {layout === 'list' && (
        <div className={styles.skeletonList}>
          {items.map((_, idx) => (
            <div key={idx} className={styles.skeletonListItem} aria-hidden="true">
              <div className={`${styles.shimmerLine} ${styles.shimmerTall} w-2/3`} />
              <div className={`${styles.shimmerLine} w-full`} />
              <div className={`${styles.shimmerLine} ${styles.shimmerSm} w-1/2`} />
            </div>
          ))}
        </div>
      )}

      {layout === 'table' && (
        <div className={styles.skeletonTable} aria-hidden="true">
          {items.map((_, idx) => (
            <div key={idx} className={styles.skeletonTableRow}>
              <div className={`${styles.shimmerLine} w-4/5`} />
              <div className={`${styles.shimmerLine} w-2/3`} />
              <div className={`${styles.shimmerLine} w-1/2`} />
              <div className={`${styles.shimmerLine} w-full`} />
            </div>
          ))}
        </div>
      )}

      {layout === 'detail' && (
        <div className={styles.skeletonDetail} aria-hidden="true">
          <div className={styles.skeletonCard}>
            <div className={`${styles.shimmerLine} ${styles.shimmerSm} w-1/4`} />
            <div className={`${styles.shimmerLine} ${styles.shimmerTall} w-3/4`} />
            <div className={`${styles.shimmerLine} w-full`} />
            <div className={`${styles.shimmerLine} w-5/6`} />
            <div className={`${styles.shimmerLine} w-2/3`} />
          </div>
          <div className={styles.skeletonCard}>
            <div className={`${styles.shimmerLine} ${styles.shimmerTall} w-1/2`} />
            <div className={`${styles.shimmerLine} w-full`} />
            <div className={`${styles.shimmerLine} w-4/5`} />
          </div>
        </div>
      )}
    </section>
  );
}

export default function ExperienceState({
  kind,
  title,
  description,
  eyebrow,
  variant = 'page',
  headingLevel = variant === 'page' ? 'h1' : 'h2',
  skeleton = 'none',
  skeletonCount = 4,
  compact = false,
  actionHref,
  actionLabel,
  secondaryActionHref,
  secondaryActionLabel,
  onSecondaryAction,
  onRetry,
  retryLabel = 'Try again',
  retryDisabled = false,
  className = '',
  focusOnMount = false,
  testId,
  children,
}: ExperienceStateProps) {
  if (kind === 'loading' && skeleton !== 'none') {
    return (
      <SkeletonView
        layout={skeleton}
        count={skeletonCount}
        title={title}
        description={description}
        headingLevel={headingLevel}
        testId={testId}
      />
    );
  }

  const HeadingTag = headingLevel;
  const variantClass =
    variant === 'inline'
      ? styles.variantInline
      : variant === 'section'
        ? styles.variantSection
        : styles.variantPage;
  const toneClass = getToneClass(kind);
  const liveRole = getLiveRole(kind);

  const hasActions = Boolean(
    onRetry ||
      (actionHref && actionLabel) ||
      (secondaryActionHref && secondaryActionLabel) ||
      (onSecondaryAction && secondaryActionLabel) ||
      children
  );

  const content = (
    <div className={styles.textGroup} role={liveRole} aria-live={liveRole === 'status' ? 'polite' : undefined}>
      {eyebrow ? <span className={styles.eyebrow}>{eyebrow}</span> : null}
      <HeadingTag className={styles.title}>{title}</HeadingTag>
      <p className={styles.description}>{description}</p>
    </div>
  );

  return (
    <section
      className={`${styles.state} ${variantClass} ${toneClass} ${compact ? styles.compact : ''} ${className}`.trim()}
      aria-busy={kind === 'loading' || kind === 'refreshing' ? true : undefined}
      tabIndex={focusOnMount ? -1 : undefined}
      data-testid={testId}
    >
      {variant === 'inline' ? (
        <>
          <div className={styles.inlineMain}>
            <div className={styles.inlineArtWrap}>
              <StateArtwork kind={kind} compact={true} />
            </div>
            {content}
          </div>
          {hasActions ? (
            <div className={styles.actions}>
              {onRetry ? (
                <button
                  type="button"
                  className={styles.primaryBtn}
                  onClick={onRetry}
                  disabled={retryDisabled}
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{retryLabel}</span>
                </button>
              ) : null}
              {children}
              {actionHref && actionLabel ? (
                <Link className={onRetry ? styles.secondaryLink : styles.primaryBtn} href={actionHref}>
                  {actionLabel}
                </Link>
              ) : null}
              {onSecondaryAction && secondaryActionLabel ? (
                <button type="button" onClick={onSecondaryAction}>
                  {secondaryActionLabel}
                </button>
              ) : null}
              {secondaryActionHref && secondaryActionLabel ? (
                <Link className={styles.secondaryLink} href={secondaryActionHref}>
                  {secondaryActionLabel}
                </Link>
              ) : null}
            </div>
          ) : null}
        </>
      ) : (
        <>
          <StateArtwork kind={kind} compact={compact} />
          {content}
          {hasActions ? (
            <div className={styles.actions}>
              {onRetry ? (
                <button
                  type="button"
                  className={styles.primaryBtn}
                  onClick={onRetry}
                  disabled={retryDisabled}
                >
                  <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  <span>{retryLabel}</span>
                </button>
              ) : null}
              {children}
              {actionHref && actionLabel ? (
                <Link className={onRetry ? styles.secondaryLink : styles.primaryBtn} href={actionHref}>
                  {actionLabel}
                </Link>
              ) : null}
              {onSecondaryAction && secondaryActionLabel ? (
                <button type="button" onClick={onSecondaryAction}>
                  {secondaryActionLabel}
                </button>
              ) : null}
              {secondaryActionHref && secondaryActionLabel ? (
                <Link className={styles.secondaryLink} href={secondaryActionHref}>
                  {secondaryActionLabel}
                </Link>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

/**
 * Non-blocking freshness & background refresh bar for data views that already hold loaded records.
 */
export function RefreshFreshnessBar({
  isRefreshing,
  isOffline = false,
  errorMessage = null,
  lastUpdatedAt,
  onRefresh,
  label = 'Catalogue',
  className = '',
}: {
  isRefreshing: boolean;
  isOffline?: boolean;
  errorMessage?: string | null;
  lastUpdatedAt?: string | null;
  onRefresh?: () => void;
  label?: string;
  className?: string;
}) {
  if (!isRefreshing && !isOffline && !errorMessage && !lastUpdatedAt) {
    return null;
  }

  let formattedTime = '';
  if (lastUpdatedAt) {
    const parsed = Date.parse(lastUpdatedAt);
    if (Number.isFinite(parsed)) {
      formattedTime = new Date(parsed).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });
    }
  }

  const barTone = isOffline
    ? styles.freshnessOffline
    : errorMessage
      ? styles.freshnessError
      : '';

  return (
    <div
      className={`${styles.freshnessBar} ${barTone} ${className}`.trim()}
      role={isOffline || errorMessage ? 'alert' : 'status'}
      aria-live="polite"
    >
      <div className={styles.freshnessStatus}>
        {isOffline ? (
          <>
            <WifiOff className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span>
              <strong>Offline connection.</strong> Showing previously loaded {label.toLowerCase()} records until connection returns.
            </span>
          </>
        ) : errorMessage ? (
          <>
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
            <span>
              <strong>Background refresh failed.</strong> {sanitizeUserFacingError(errorMessage, `Showing the last confirmed ${label.toLowerCase()} snapshot.`)}
            </span>
          </>
        ) : isRefreshing ? (
          <>
            <RefreshCw className={`w-4 h-4 shrink-0 text-[var(--eiq-primary,#643cff)] ${styles.spinIcon}`} aria-hidden="true" />
            <span>
              <strong>Refreshing {label.toLowerCase()}...</strong> Checking for new verified updates without interrupting your view.
            </span>
          </>
        ) : (
          <>
            <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>
              {label} synced{formattedTime ? ` at ${formattedTime}` : ''}
            </span>
          </>
        )}
      </div>

      {onRefresh ? (
        <div className={styles.freshnessActions}>
          <button
            type="button"
            className={styles.refreshAction}
            onClick={onRefresh}
            disabled={isRefreshing || isOffline}
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isRefreshing ? styles.spinIcon : ''}`}
              aria-hidden="true"
            />
            <span>{isRefreshing ? 'Refreshing' : errorMessage ? 'Retry refresh' : 'Refresh'}</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
