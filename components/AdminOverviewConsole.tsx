'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CalendarClock,
  CheckSquare,
  FileWarning,
  Flag,
  Globe,
  History,
  Lock,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  ADMIN_ROLE_LABELS,
  hasAdminPermission,
  type AdminRole,
} from '@/lib/admin/admin-engine';
import {
  buildAdminPriorityQueue,
  computeAuthoritativeCatalogueHealth,
  type AdminOverviewPayload,
  type AdminOverviewSectionId,
  type AdminPriorityActionId,
  type AdminPriorityNavigationTarget,
} from '@/lib/admin/admin-overview';
import {
  AdminCatalogueHealthArtwork,
  AdminOverviewHeroArtwork,
} from '@/components/AdminD06Artwork';
import ExperienceState, {
  RefreshFreshnessBar,
  sanitizeUserFacingError,
} from '@/components/ExperienceState';
import type {
  CatalogueDiagnosticsPayload,
  CollectionCountSummary,
} from '@/lib/admin/catalogue-diagnostics-types';
import styles from './AdminD06.module.css';

interface AdminOverviewConsoleProps {
  actorRole: AdminRole;
  visibleSectionIds: readonly AdminOverviewSectionId[];
  overviewStatus: 'idle' | 'loading' | 'ready' | 'unavailable';
  overviewError: string | null;
  overviewPayload: AdminOverviewPayload | null;
  diagnosticsStatus?: 'idle' | 'loading' | 'ready' | 'unavailable';
  diagnosticsError?: string | null;
  catalogueDiagnostics?: CatalogueDiagnosticsPayload | null;
  referenceTimeMs: number;
  onRefresh: () => void;
  onNavigate: (target: AdminPriorityNavigationTarget) => void;
  onCreateOpportunity: () => void;
}

function getPriorityIcon(id: AdminPriorityActionId) {
  switch (id) {
    case 'pending_opportunity_approvals':
      return <CheckSquare className="w-4 h-4" />;
    case 'requested_changes':
      return <FileWarning className="w-4 h-4" />;
    case 'organization_verification':
      return <Building2 className="w-4 h-4" />;
    case 'campaign_approvals':
      return <Sparkles className="w-4 h-4" />;
    case 'student_reports':
      return <Flag className="w-4 h-4" />;
    case 'expiring_listings':
      return <CalendarClock className="w-4 h-4" />;
    case 'stale_sources':
      return <Globe className="w-4 h-4" />;
    case 'ingestion_failures':
      return <AlertTriangle className="w-4 h-4" />;
  }
}

function formatSyncTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Awaiting server sync';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'Awaiting server sync';
  return `Synced ${parsed.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

export function AdminOverviewConsole({
  actorRole,
  visibleSectionIds,
  overviewStatus,
  overviewError,
  overviewPayload,
  diagnosticsStatus = 'idle',
  diagnosticsError = null,
  catalogueDiagnostics = null,
  referenceTimeMs,
  onRefresh,
  onNavigate,
  onCreateOpportunity,
}: AdminOverviewConsoleProps) {
  const prefersReducedMotion = useReducedMotion();
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const priorityItems = useMemo(() => {
    if (!overviewPayload) return [];
    return buildAdminPriorityQueue({
      payload: overviewPayload,
      actorRole,
      visibleSectionIds,
      referenceTimeMs,
    });
  }, [overviewPayload, actorRole, visibleSectionIds, referenceTimeMs]);

  const catalogueHealth = useMemo(() => {
    if (!overviewPayload) return null;
    return computeAuthoritativeCatalogueHealth({
      opportunities: overviewPayload.records.opportunities,
      availability: overviewPayload.domains.catalogue.status,
      unavailableReason: overviewPayload.domains.catalogue.message,
      referenceTimeMs,
      closingSoonWindowDays:
        overviewPayload.policyThresholds?.closingSoonWindowDays,
      staleThresholdDays: overviewPayload.policyThresholds?.staleThresholdDays,
    });
  }, [overviewPayload, referenceTimeMs]);

  const unavailableDomains = useMemo(() => {
    if (!overviewPayload) return [];
    const labels: Record<keyof AdminOverviewPayload['domains'], string> = {
      catalogue: 'Opportunity catalogue',
      reports: 'Student reports',
      organizations: 'Organizations',
      submissions: 'Organization submissions',
      campaigns: 'Campaigns',
      sources: 'Durable sources',
      ingestion: 'Ingestion telemetry',
      auditLogs: 'Audit logs',
    };
    return (
      Object.entries(overviewPayload.domains) as [
        keyof AdminOverviewPayload['domains'],
        { status: 'available' | 'unavailable'; message?: string },
      ][]
    )
      .filter(([, state]) => state.status === 'unavailable')
      .map(([key]) => labels[key]);
  }, [overviewPayload]);

  const totalOpenActions = useMemo(() => {
    return priorityItems.reduce(
      (sum, item) => sum + (typeof item.count === 'number' ? item.count : 0),
      0
    );
  }, [priorityItems]);

  const queuesRequiringAction = useMemo(() => {
    return priorityItems.filter((item) => (item.count ?? 0) > 0).length;
  }, [priorityItems]);

  const canCreateOpportunity = hasAdminPermission(actorRole, 'create_opportunity');
  const canOpenOpportunitiesCms =
    visibleSectionIds.includes('opportunities') &&
    hasAdminPermission(actorRole, 'view_opportunities_cms');
  const canViewAuditLog =
    visibleSectionIds.includes('audit_log') &&
    hasAdminPermission(actorRole, 'view_audit_log');

  const isLoading = overviewStatus === 'loading' || overviewStatus === 'idle';
  const isFullUnavailable =
    overviewStatus === 'unavailable' && overviewPayload === null;

  return (
    <div className={styles.console} data-testid="admin-overview-d06">
      {/* Editorial Console Header */}
      <motion.section
        className={styles.heroBand}
        initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: 'easeOut' }}
      >
        <div className={styles.heroCopy}>
          <div className={styles.eyebrowRow}>
            <span className={styles.eyebrow}>Platform Operations</span>
            <span className={styles.freshnessTag}>
              {isLoading
                ? 'Loading authoritative records...'
                : overviewPayload
                  ? formatSyncTimestamp(overviewPayload.generatedAt)
                  : 'Server sync unavailable'}
            </span>
          </div>

          <h1 className={styles.heroTitle}>Admin Operations Console</h1>
          <p className={styles.heroSubtitle}>
            Prioritize moderation approvals, organization reviews, student flags,
            expiring listings, and source health directly from live server records.
          </p>

          <div className={styles.heroActions}>
            {canCreateOpportunity && (
              <button
                type="button"
                onClick={onCreateOpportunity}
                className={styles.primaryActionBtn}
              >
                <PlusCircle className="w-4 h-4" />
                <span>New opportunity</span>
              </button>
            )}
            <button
              type="button"
              onClick={onRefresh}
              disabled={overviewStatus === 'loading'}
              className={styles.secondaryActionBtn}
            >
              <RefreshCw
                className={`w-4 h-4 ${overviewStatus === 'loading' ? 'animate-spin' : ''}`}
              />
              <span>
                {overviewStatus === 'loading' ? 'Refreshing...' : 'Refresh live data'}
              </span>
            </button>
          </div>
        </div>

        <div className={styles.heroVisual}>
          <AdminOverviewHeroArtwork className={styles.heroArtwork} />
        </div>
      </motion.section>

      {overviewPayload && (
        <RefreshFreshnessBar
          isRefreshing={overviewStatus === 'loading'}
          isOffline={isOffline}
          errorMessage={overviewStatus === 'unavailable' ? overviewError : null}
          lastUpdatedAt={overviewPayload.generatedAt}
          onRefresh={onRefresh}
          label="Operations console"
        />
      )}

      {/* Truthful Operational Readiness Strip */}
      {isFullUnavailable ? (
        <ExperienceState
          kind={isOffline ? 'offline' : 'unavailable'}
          variant="section"
          testId="admin-overview-unavailable"
          title={
            isOffline
              ? 'You appear to be offline'
              : 'Authoritative server data is currently unavailable'
          }
          description={
            isOffline
              ? 'Reconnect to load live operational queues from the server. No cached or seeded counts are shown.'
              : sanitizeUserFacingError(
                  overviewError,
                  'Could not load live operational queues from the server. No cached or seeded counts are shown.'
                )
          }
          onRetry={onRefresh}
          retryLabel="Retry connection"
        />
      ) : unavailableDomains.length > 0 && overviewPayload ? (
        <section
          className={`${styles.statusNotice} ${styles.statusNoticeWarning}`}
          role="status"
          data-testid="admin-overview-partial-unavailable"
        >
          <div className={styles.statusNoticeContent}>
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-[var(--d06-coral)]" />
            <div>
              <h2 className={styles.statusNoticeTitle}>
                Some operational domains could not be loaded
              </h2>
              <p className={styles.statusNoticeBody}>
                Unavailable right now: {unavailableDomains.join(', ')}. All other
                queues reflect live server records.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className={styles.secondaryActionBtn}
          >
            <RefreshCw className="w-4 h-4" />
            <span>Retry sync</span>
          </button>
        </section>
      ) : overviewPayload && !isLoading ? (
        <section
          className={`${styles.statusNotice} ${
            totalOpenActions > 0 ? styles.statusNoticeInfo : ''
          }`}
          role="status"
        >
          <div className={styles.statusNoticeContent}>
            <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5 text-[var(--d06-violet)]" />
            <div>
              <h2 className={styles.statusNoticeTitle}>
                {totalOpenActions === 0
                  ? 'All priority queues are currently clear'
                  : `${totalOpenActions} operational ${totalOpenActions === 1 ? 'item' : 'items'} across ${queuesRequiringAction} ${queuesRequiringAction === 1 ? 'queue' : 'queues'}`}
              </h2>
              <p className={styles.statusNoticeBody}>
                {totalOpenActions === 0
                  ? 'Authoritative server records show no pending approvals, open reports, expiring listings, or source failures.'
                  : 'Select any queue below to open its operational workspace directly with your current role permissions.'}
              </p>
            </div>
          </div>
          <span className={styles.summaryMeta}>
            Role: {ADMIN_ROLE_LABELS[actorRole]}
          </span>
        </section>
      ) : null}

      {/* Section 1: Action-First Priority Queue */}
      <section className={styles.sectionBlock} aria-labelledby="d06-priority-heading">
        <div className={styles.sectionHeader}>
          <div>
            <h2 id="d06-priority-heading" className={styles.sectionTitle}>
              Priority operational queues
            </h2>
            <p className={styles.sectionLead}>
              Direct entry points to every review, verification, reporting, expiry,
              and ingestion workflow.
            </p>
          </div>
          {overviewPayload && (
            <span className={styles.summaryMeta}>
              8 live operational areas
            </span>
          )}
        </div>

        {isLoading && !overviewPayload ? (
          <div
            className={styles.skeletonGrid}
            aria-label="Loading priority operational queues"
            data-testid="admin-overview-loading"
          >
            {Array.from({ length: 8 }).map((_, idx) => (
              <div key={idx} className={styles.skeletonCard} />
            ))}
          </div>
        ) : isFullUnavailable ? (
          <div className={styles.stateCard}>
            <h3 className={styles.priorityTitle}>Priority queues paused</h3>
            <p className={styles.priorityDetail}>
              Operational queue counts are hidden until the authoritative server
              endpoint responds cleanly. Retry once connectivity is restored.
            </p>
          </div>
        ) : (
          <div className={styles.priorityGrid} data-testid="admin-priority-queue-grid">
            {priorityItems.map((item, idx) => {
              const cardVariantClass =
                item.availability === 'unavailable'
                  ? styles.priorityCardUnavailable
                  : item.urgency === 'critical'
                    ? styles.priorityCardCritical
                    : item.urgency === 'attention'
                      ? styles.priorityCardAttention
                      : item.urgency === 'routine'
                        ? styles.priorityCardRoutine
                        : '';

              const iconVariantClass =
                item.availability === 'unavailable'
                  ? styles.priorityIconMuted
                  : item.urgency === 'critical'
                    ? styles.priorityIconCritical
                    : item.urgency === 'attention'
                      ? styles.priorityIconAttention
                      : '';

              const countVariantClass =
                item.urgency === 'critical'
                  ? styles.priorityCountCritical
                  : item.urgency === 'attention'
                    ? styles.priorityCountAttention
                    : '';

              const stateText =
                item.availability === 'unavailable'
                  ? 'Unavailable'
                  : item.urgency === 'critical'
                    ? 'Immediate review'
                    : item.urgency === 'attention'
                      ? 'Needs attention'
                      : item.urgency === 'routine'
                        ? 'Upcoming window'
                        : 'All clear';

              const stateClass =
                item.availability === 'unavailable' || item.urgency === 'critical'
                  ? styles.stateLabelCritical
                  : item.urgency === 'attention'
                    ? styles.stateLabelAttention
                    : item.urgency === 'routine'
                      ? styles.stateLabelViolet
                      : '';

              return (
                <motion.article
                  key={item.id}
                  data-testid={`priority-item-${item.id}`}
                  className={`${styles.priorityCard} ${cardVariantClass}`}
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.22,
                    delay: prefersReducedMotion ? 0 : Math.min(idx * 0.03, 0.2),
                  }}
                >
                  <div className={styles.priorityTop}>
                    <div className={styles.priorityIdentity}>
                      <div className={`${styles.priorityIcon} ${iconVariantClass}`}>
                        {getPriorityIcon(item.id)}
                      </div>
                      <div className="min-w-0">
                        <h3 className={styles.priorityTitle}>{item.title}</h3>
                        <p className={styles.priorityDetail}>{item.detail}</p>
                      </div>
                    </div>

                    {item.availability === 'unavailable' || item.count === null ? (
                      <span className={styles.priorityCountUnavailable}>
                        Unavailable
                      </span>
                    ) : (
                      <span className={`${styles.priorityCount} ${countVariantClass}`}>
                        {item.count}
                      </span>
                    )}
                  </div>

                  {item.previewItems.length > 0 && (
                    <div className={styles.previewList}>
                      {item.previewItems.map((preview) => (
                        <div key={preview.id} className={styles.previewItem}>
                          <span className={styles.previewLabel}>{preview.label}</span>
                          <span className={styles.previewMeta}>{preview.meta}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className={styles.priorityFooter}>
                    <span className={`${styles.stateLabel} ${stateClass}`}>
                      {stateText}
                    </span>

                    {item.canNavigate ? (
                      <button
                        type="button"
                        onClick={() => onNavigate(item.target)}
                        className={styles.navActionBtn}
                      >
                        <span>{item.actionLabel}</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <span className={styles.restrictedNote}>
                        <Lock className="w-3.5 h-3.5" />
                        <span>Role restricted</span>
                      </span>
                    )}
                  </div>
                </motion.article>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2: Understandable Catalogue Health */}
      <section className={styles.healthShell} aria-labelledby="d06-health-heading" data-testid="admin-catalogue-health">
        <div className={styles.healthHeader}>
          <div className={styles.healthHeaderLeft}>
            <AdminCatalogueHealthArtwork className={styles.healthArtwork} />
            <div>
              <h2 id="d06-health-heading" className={styles.sectionTitle}>
                Catalogue health
              </h2>
              <p className={styles.sectionLead}>
                Authoritative coverage, verification freshness, metadata completeness,
                and source verification status across canonical listings.
              </p>
            </div>
          </div>

          {canOpenOpportunitiesCms && (
            <button
              type="button"
              onClick={() =>
                onNavigate({ section: 'opportunities', cmsStatusFilter: 'all' })
              }
              className={styles.secondaryActionBtn}
            >
              <span>Open opportunities CMS</span>
              <ArrowUpRight className="w-4 h-4" />
            </button>
          )}
        </div>

        {isLoading && !catalogueHealth ? (
          <ExperienceState
            kind="loading"
            variant="section"
            skeleton="cards"
            skeletonCount={2}
            title="Loading catalogue health..."
            description="Analyzing coverage, freshness, metadata gaps, and verification rates."
          />
        ) : !catalogueHealth || catalogueHealth.availability === 'unavailable' ? (
          <ExperienceState
            kind={isOffline ? 'offline' : 'unavailable'}
            variant="section"
            title={isOffline ? 'Offline connection' : 'Catalogue health unavailable'}
            description={
              isOffline
                ? 'Reconnect to inspect catalogue coverage and verification freshness.'
                : sanitizeUserFacingError(
                    catalogueHealth?.unavailableReason,
                    'Live opportunity catalogue records could not be retrieved from Firestore.'
                  )
            }
            onRetry={onRefresh}
          />
        ) : catalogueHealth.totalRecords === 0 ? (
          <ExperienceState
            kind="empty"
            variant="section"
            testId="admin-catalogue-empty"
            title="No canonical opportunities recorded yet"
            description="Coverage, freshness, missing metadata, and verification metrics will appear automatically once real opportunities are created or approved."
            onSecondaryAction={canCreateOpportunity ? onCreateOpportunity : undefined}
            secondaryActionLabel={canCreateOpportunity ? 'Create first opportunity' : undefined}
          />
        ) : (
          <div className={styles.healthGrid}>
            {/* Panel A: Opportunity Coverage */}
            <div className={styles.healthPanel}>
              <div className={styles.healthPanelHeader}>
                <h3 className={styles.healthPanelTitle}>Opportunity coverage</h3>
                <span className={styles.healthPanelValue}>
                  {catalogueHealth.publishedCount} live / {catalogueHealth.totalRecords} total
                </span>
              </div>

              <div className={styles.healthSummaryRow}>
                <span>
                  Categories with live listings:{' '}
                  <strong>
                    {catalogueHealth.coveredCategoriesCount} of{' '}
                    {catalogueHealth.totalCategoriesCount}
                  </strong>
                </span>
                <span>
                  Pending: <strong>{catalogueHealth.pendingReviewCount}</strong>
                </span>
                <span>
                  Draft: <strong>{catalogueHealth.draftCount}</strong>
                </span>
                <span>
                  Expired: <strong>{catalogueHealth.expiredCount}</strong>
                </span>
              </div>

              <div className={styles.breakdownList}>
                {catalogueHealth.coverageByCategory.slice(0, 5).map((cat) => (
                  <div key={cat.category} className={styles.coverageRow}>
                    <div className={styles.coverageMeta}>
                      <span className={styles.coverageName}>{cat.category}</span>
                      <span className={styles.coverageCount}>
                        {cat.published} live ({cat.total} total)
                      </span>
                    </div>
                    <div className={styles.coverageTrack}>
                      <div
                        className={styles.coverageFill}
                        style={{ width: `${Math.max(cat.sharePercent, 4)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Panel B: Freshness */}
            <div className={styles.healthPanel}>
              <div className={styles.healthPanelHeader}>
                <h3 className={styles.healthPanelTitle}>Verification freshness</h3>
                <span className={styles.healthPanelValue}>
                  {catalogueHealth.freshness.freshnessPercent !== null
                    ? `${catalogueHealth.freshness.freshnessPercent}% checked in 30d`
                    : 'Not yet checked'}
                </span>
              </div>

              <div className={styles.segmentedBar} aria-hidden="true">
                {catalogueHealth.freshness.checkedWithin7Days > 0 && (
                  <div
                    className={styles.segViolet}
                    style={{
                      flexGrow: catalogueHealth.freshness.checkedWithin7Days,
                    }}
                  />
                )}
                {catalogueHealth.freshness.checked8To30Days > 0 && (
                  <div
                    className={styles.segBlue}
                    style={{
                      flexGrow: catalogueHealth.freshness.checked8To30Days,
                    }}
                  />
                )}
                {catalogueHealth.freshness.staleOver30Days > 0 && (
                  <div
                    className={styles.segCoral}
                    style={{
                      flexGrow: catalogueHealth.freshness.staleOver30Days,
                    }}
                  />
                )}
                {catalogueHealth.freshness.neverChecked > 0 && (
                  <div
                    className={styles.segNeutral}
                    style={{
                      flexGrow: catalogueHealth.freshness.neverChecked,
                    }}
                  />
                )}
              </div>

              <div className={styles.breakdownList}>
                <div className={styles.breakdownRow}>
                  <span className={styles.breakdownLabelWrap}>
                    <span className={`${styles.legendDot} ${styles.dotViolet}`} />
                    <span>Checked within 7 days</span>
                  </span>
                  <span className={styles.breakdownValue}>
                    {catalogueHealth.freshness.checkedWithin7Days}
                  </span>
                </div>
                <div className={styles.breakdownRow}>
                  <span className={styles.breakdownLabelWrap}>
                    <span className={`${styles.legendDot} ${styles.dotBlue}`} />
                    <span>Checked 8 to 30 days ago</span>
                  </span>
                  <span className={styles.breakdownValue}>
                    {catalogueHealth.freshness.checked8To30Days}
                  </span>
                </div>
                <div className={styles.breakdownRow}>
                  <span className={styles.breakdownLabelWrap}>
                    <span className={`${styles.legendDot} ${styles.dotCoral}`} />
                    <span>Stale (over 30 days)</span>
                  </span>
                  <span className={styles.breakdownValue}>
                    {catalogueHealth.freshness.staleOver30Days}
                  </span>
                </div>
                <div className={styles.breakdownRow}>
                  <span className={styles.breakdownLabelWrap}>
                    <span className={`${styles.legendDot} ${styles.dotNeutral}`} />
                    <span>No verification check date</span>
                  </span>
                  <span className={styles.breakdownValue}>
                    {catalogueHealth.freshness.neverChecked}
                  </span>
                </div>
              </div>
            </div>

            {/* Panel C: Missing Metadata */}
            <div className={styles.healthPanel}>
              <div className={styles.healthPanelHeader}>
                <h3 className={styles.healthPanelTitle}>Missing metadata</h3>
                <span className={styles.healthPanelValue}>
                  {catalogueHealth.missingMetadata.totalWithAnyGap}{' '}
                  {catalogueHealth.missingMetadata.totalWithAnyGap === 1
                    ? 'listing'
                    : 'listings'}
                </span>
              </div>

              <div className={styles.breakdownList}>
                {catalogueHealth.missingMetadata.gaps.map((gap) => (
                  <button
                    key={gap.key}
                    type="button"
                    disabled={!canOpenOpportunitiesCms}
                    onClick={() =>
                      onNavigate({
                        section: 'opportunities',
                        cmsStatusFilter: gap.targetFilter,
                      })
                    }
                    className={styles.gapButton}
                  >
                    <span>{gap.label}</span>
                    <span
                      className={
                        gap.count > 0 ? styles.gapCountAlert : styles.gapCountZero
                      }
                    >
                      {gap.count}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Panel D: Verification Status */}
            <div className={styles.healthPanel}>
              <div className={styles.healthPanelHeader}>
                <h3 className={styles.healthPanelTitle}>Verification status</h3>
                <span className={styles.healthPanelValue}>
                  {catalogueHealth.verification.verifiedRatePercent !== null
                    ? `${catalogueHealth.verification.verifiedRatePercent}% verified`
                    : '0% verified'}
                </span>
              </div>

              <div className={styles.segmentedBar} aria-hidden="true">
                {catalogueHealth.verification.verifiedCount > 0 && (
                  <div
                    className={styles.segViolet}
                    style={{
                      flexGrow: catalogueHealth.verification.verifiedCount,
                    }}
                  />
                )}
                {catalogueHealth.verification.needsReviewCount > 0 && (
                  <div
                    className={styles.segCoral}
                    style={{
                      flexGrow: catalogueHealth.verification.needsReviewCount,
                    }}
                  />
                )}
                {catalogueHealth.verification.unverifiedCount > 0 && (
                  <div
                    className={styles.segNeutral}
                    style={{
                      flexGrow: catalogueHealth.verification.unverifiedCount,
                    }}
                  />
                )}
              </div>

              <div className={styles.breakdownList}>
                <div className={styles.breakdownRow}>
                  <span className={styles.breakdownLabelWrap}>
                    <span className={`${styles.legendDot} ${styles.dotViolet}`} />
                    <span>Verified listings</span>
                  </span>
                  <span className={styles.breakdownValue}>
                    {catalogueHealth.verification.verifiedCount}
                  </span>
                </div>
                <div className={styles.breakdownRow}>
                  <span className={styles.breakdownLabelWrap}>
                    <span className={`${styles.legendDot} ${styles.dotCoral}`} />
                    <span>Needs verification review</span>
                  </span>
                  <span className={styles.breakdownValue}>
                    {catalogueHealth.verification.needsReviewCount}
                  </span>
                </div>
                <div className={styles.breakdownRow}>
                  <span className={styles.breakdownLabelWrap}>
                    <span className={`${styles.legendDot} ${styles.dotNeutral}`} />
                    <span>Unverified</span>
                  </span>
                  <span className={styles.breakdownValue}>
                    {catalogueHealth.verification.unverifiedCount}
                  </span>
                </div>
                <div className={styles.breakdownRow}>
                  <span className={styles.breakdownLabelWrap}>
                    <span className={`${styles.legendDot} ${styles.dotBlue}`} />
                    <span>Official or verified partner sources</span>
                  </span>
                  <span className={styles.breakdownValue}>
                    {catalogueHealth.verification.officialSourceCount}
                  </span>
                </div>
              </div>

              {canOpenOpportunitiesCms &&
                catalogueHealth.verification.needsReviewCount > 0 && (
                  <div>
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate({
                          section: 'opportunities',
                          cmsStatusFilter: 'needs_verification',
                        })
                      }
                      className={styles.navActionBtn}
                    >
                      <span>Review unverified listings</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
            </div>
          </div>
        )}

        {/* Authoritative Firestore Collection Inventory */}
        <div className={styles.diagnosticsPanel} data-testid="admin-collection-diagnostics">
          <div className={styles.healthPanelHeader}>
            <h3 className={styles.healthPanelTitle}>Authoritative collection inventory</h3>
            <span className={styles.healthPanelValue}>
              {catalogueDiagnostics
                ? `${catalogueDiagnostics.firebaseTarget.projectId} · ${catalogueDiagnostics.firebaseTarget.firestoreDatabaseId}`
                : diagnosticsStatus === 'loading'
                  ? 'Querying Firestore...'
                  : 'Diagnostics unavailable'}
            </span>
          </div>

          {diagnosticsStatus === 'loading' && !catalogueDiagnostics ? (
            <p className={styles.priorityDetail}>
              Collecting aggregate counts across canonical catalogue, projection, sources,
              programs/exams, and ingestion collections...
            </p>
          ) : !catalogueDiagnostics ? (
            <p className={styles.priorityDetail}>
              {sanitizeUserFacingError(
                diagnosticsError,
                'Authoritative collection counts could not be retrieved.'
              )}
            </p>
          ) : (
            <>
              <div className={styles.diagnosticsGrid}>
                {(
                  [
                    ['opportunities', catalogueDiagnostics.collections.opportunities],
                    ['publicOpportunities', catalogueDiagnostics.collections.publicOpportunities],
                    ['sources', catalogueDiagnostics.collections.sources],
                    ['recurringPrograms', catalogueDiagnostics.collections.recurringPrograms],
                    ['examDefinitions', catalogueDiagnostics.collections.examDefinitions],
                    ['ingestionRuns', catalogueDiagnostics.collections.ingestionRuns],
                    ['ingestionRawRecords', catalogueDiagnostics.collections.ingestionRawRecords],
                    ['ingestionStagingItems', catalogueDiagnostics.collections.ingestionStagingItems],
                    ['ingestionCheckpoints', catalogueDiagnostics.collections.ingestionCheckpoints],
                  ] as Array<[string, CollectionCountSummary]>
                ).map(([name, summary]) => (
                  <div key={name} className={styles.diagnosticsCell}>
                    <span className={styles.diagnosticsName}>{name}</span>
                    <span
                      className={
                        summary.status === 'available'
                          ? styles.diagnosticsCount
                          : styles.diagnosticsUnavailable
                      }
                    >
                      {summary.status === 'available' && summary.total !== null
                        ? summary.total
                        : 'Unavailable'}
                    </span>
                  </div>
                ))}
              </div>

              {catalogueDiagnostics.collections.opportunities.breakdown && (
                <div className={styles.healthSummaryRow}>
                  <span>
                    Published:{' '}
                    <strong>{catalogueDiagnostics.collections.opportunities.breakdown.published}</strong>
                  </span>
                  <span>
                    Pending review:{' '}
                    <strong>{catalogueDiagnostics.collections.opportunities.breakdown.pending_review}</strong>
                  </span>
                  <span>
                    Draft:{' '}
                    <strong>{catalogueDiagnostics.collections.opportunities.breakdown.draft}</strong>
                  </span>
                  <span>
                    Live public eligible:{' '}
                    <strong>{catalogueDiagnostics.collections.opportunities.breakdown.livePublicEligible}</strong>
                  </span>
                  <span>
                    Missing evidence:{' '}
                    <strong>
                      {catalogueDiagnostics.collections.opportunities.breakdown.missingVerificationEvidence}
                    </strong>
                  </span>
                  <span>
                    Sources active/approved:{' '}
                    <strong>
                      {catalogueDiagnostics.collections.sources.breakdown
                        ? `${catalogueDiagnostics.collections.sources.breakdown.active}/${catalogueDiagnostics.collections.sources.breakdown.approved}`
                        : 'Unavailable'}
                    </strong>
                  </span>
                </div>
              )}

              {catalogueDiagnostics.diagnosis.findings.length > 0 && (
                <ul className={styles.diagnosticsFindings}>
                  {catalogueDiagnostics.diagnosis.findings.map((f) => (
                    <li key={f.code} className={styles.priorityDetail}>
                      {f.message}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </section>

      {/* Section 3: Collapsible Authoritative Audit Activity */}
      {overviewPayload && (
        <details className={styles.activityDisclosure}>
          <summary className={styles.activitySummary}>
            <span className="inline-flex items-center gap-2">
              <History className="w-4 h-4 text-[var(--d06-violet)]" />
              <span>Recent administrative audit trail</span>
            </span>
            <span className={styles.freshnessTag}>
              {overviewPayload.domains.auditLogs.status === 'unavailable'
                ? 'Audit logs unavailable'
                : `${overviewPayload.records.recentAuditLogs.length} recent server ${overviewPayload.records.recentAuditLogs.length === 1 ? 'event' : 'events'}`}
            </span>
          </summary>

          <div className={styles.activityBody}>
            {overviewPayload.domains.auditLogs.status === 'unavailable' ? (
              <p className={styles.priorityDetail}>
                {overviewPayload.domains.auditLogs.message ||
                  'Authoritative audit records are unavailable for this session.'}
              </p>
            ) : overviewPayload.records.recentAuditLogs.length === 0 ? (
              <p className={styles.priorityDetail}>
                No administrative audit events have been recorded in Firestore yet.
              </p>
            ) : (
              <div className={styles.activityList}>
                {overviewPayload.records.recentAuditLogs.slice(0, 6).map((ev) => (
                  <div key={ev.id} className={styles.activityItem}>
                    <div className="min-w-0">
                      <span className={styles.activityActionCode}>{ev.action}</span>
                      <div className="font-semibold text-[var(--d06-ink)] truncate">
                        {ev.targetLabel}
                      </div>
                      <div className="text-xs text-[var(--d06-ink-muted)]">
                        {ev.actorEmail || ev.actorUid} (
                        {ADMIN_ROLE_LABELS[ev.actorRole] || ev.actorRole})
                      </div>
                    </div>
                    <span className={styles.activityTime}>
                      {ev.timestamp.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {canViewAuditLog && (
              <div>
                <button
                  type="button"
                  onClick={() => onNavigate({ section: 'audit_log' })}
                  className={styles.navActionBtn}
                >
                  <span>Open full audit log</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </details>
      )}
    </div>
  );
}
