'use client';

import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  ExternalLink,
  FileJson,
  FileSpreadsheet,
  Info,
  Layers,
  Lock,
  PlusCircle,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import styles from './AdminD06AnalyticsAudit.module.css';
import ExperienceState, { sanitizeUserFacingError } from './ExperienceState';
import {
  CoverageBarChart,
  DiscoveryFunnelChart,
  IngestionOutcomeChart,
  SegmentedDistributionChart,
} from './AdminAnalyticsCharts';
import {
  AUDIT_ACTION_FAMILY_LABELS,
  AUDIT_ENTITY_TYPE_OPTIONS,
  AUDIT_OUTCOME_LABELS,
  AUDIT_SOURCE_COLLECTION_LABELS,
  formatAuditActionLabel,
  formatAuditTimestamp,
  formatHoursDuration,
  formatMetricNumber,
  formatMetricPercent,
  formatSourceTypeLabel,
  NOT_AVAILABLE_LABEL,
  type AuditActionFamily,
  type AuditExportScope,
  type AuditLogsApiResponse,
  type AuditOutcomeCategory,
  type AuthoritativeAuditRecord,
  type BoundedDatasetDisclosure,
  type CatalogueIntelligencePayload,
  type CoverageRoadmapTrack,
  type DataLayerClassificationItem,
  type OperationalHealthPayload,
  type SourceOnboardingCandidateItem,
  type SourceOnboardingPrefill,
  type StudentDiscoveryPayload,
} from '@/lib/admin/analytics-audit';

import type { ApplicationFeedbackAnalytics } from '@/lib/admin/application-feedback-analytics';

function ApplicationFeedbackPanel({ feedback, onOpenModeration }: { feedback: ApplicationFeedbackAnalytics; onOpenModeration?: () => void }) {
  return (
    <section className={styles.surfaceCard} aria-labelledby="application-feedback-heading">
      <div className={styles.cardHeader}>
        <div className={styles.cardTitleGroup}>
          <h3 id="application-feedback-heading" className={styles.cardTitle}>Application outcome feedback</h3>
          <p className={styles.cardSubtitle}>Current tracker snapshot, independent of the date filter. Applied share measures self-reported application outcomes, not external clicks or employer-confirmed applications. Saved-only records are excluded.</p>
        </div>
        {onOpenModeration && <button type="button" className={styles.secondaryCta} onClick={onOpenModeration}>Open moderation <ArrowUpRight size={14} /></button>}
      </div>
      <p className={styles.noticeBody}>Small outcome cohorts below {feedback.privacyThreshold} accounts are hidden. Individual responses are never displayed.{feedback.catalogueScopePartial ? ' Catalogue coverage is bounded; only matched listings are included.' : ''}</p>
      {feedback.outcomeAvailability !== 'available' ? <p className={styles.noticeBody} role="status">{feedback.outcomeAvailability === 'partial' ? 'Bounded tracker scan incomplete; exact counts and rates are withheld.' : 'Tracker outcomes are unavailable from authoritative storage.'}</p> : (
        <>
          {feedback.outcomes.length === 0 ? <p className={styles.noticeBody}>No opportunity has enough recorded outcomes to display a privacy-safe rate.</p> : (
            <div className={styles.tableScroll}><table className={styles.dataTable}>
              <caption className="sr-only">Current self-reported outcomes by opportunity</caption>
              <thead><tr><th scope="col">Opportunity</th><th scope="col">Applied</th><th scope="col">Not applied</th><th scope="col">Applied share</th></tr></thead>
              <tbody>{feedback.outcomes.map((row) => <tr key={row.id}><td>{row.title}<p className={styles.noticeBody}>{row.organization}</p></td><td>{formatMetricNumber(row.appliedCount)}</td><td>{formatMetricNumber(row.notAppliedCount)}</td><td>{formatMetricPercent(row.appliedSharePercent)}</td></tr>)}</tbody>
            </table></div>
          )}
          <h4 className={styles.fieldLabel}>Why accounts did not apply</h4>
          {feedback.reasons.length === 0 ? <p className={styles.noticeBody}>No reason cohort reached the privacy threshold.</p> : (
            <div className={styles.tableScroll}><table className={styles.dataTable}>
              <caption className="sr-only">Distinct accounts per non-application reason</caption>
              <thead><tr><th scope="col">Reason</th><th scope="col">Distinct accounts</th></tr></thead>
              <tbody>{feedback.reasons.map((row) => <tr key={row.reason}><td>{row.label}</td><td>{formatMetricNumber(row.distinctAccounts)}</td></tr>)}</tbody>
            </table><p className={styles.noticeBody}>An account may report different reasons for different opportunities; do not sum these groups.</p></div>
          )}
        </>
      )}
      <h4 className={styles.fieldLabel}>Open availability reports</h4>
      <p className={styles.noticeBody}>Confirmed student reports requiring verification. Distinct accounts are counted once per listing, not once per report. No report automatically closes a listing.</p>
      {feedback.reportAvailability !== 'available' && <p className={styles.noticeBody} role="status">{feedback.reportAvailability === 'partial' ? 'Report scan is bounded; counts are lower bounds, not totals.' : 'Open report data is unavailable.'}</p>}
      {feedback.availabilityReports.length > 0 ? (
        <div className={styles.tableScroll}><table className={styles.dataTable}>
          <caption className="sr-only">Open availability reports by opportunity</caption>
          <thead><tr><th scope="col">Opportunity</th><th scope="col">Broken link</th><th scope="col">Closed / expired</th><th scope="col">Distinct reporters</th></tr></thead>
          <tbody>{feedback.availabilityReports.map((row) => <tr key={row.id}><td>{row.title}<p className={styles.noticeBody}>{row.organization}</p></td><td>{formatMetricNumber(row.brokenLinkReporters)}</td><td>{formatMetricNumber(row.expiredReporters)}</td><td>{formatMetricNumber(row.distinctReporters)}</td></tr>)}</tbody>
        </table></div>
      ) : feedback.reportAvailability === 'available' ? <p className={styles.noticeBody}>No open broken-link or expiry reports for included listings.</p> : null}
    </section>
  );
}

function MetricKpiCard({
  label,
  value,
  subtext,
  accent,
}: {
  label: string;
  value: string;
  subtext: string;
  accent?: 'iris' | 'blue' | 'coral';
}) {
  const isUnavailable = value === NOT_AVAILABLE_LABEL;
  const accentClass = isUnavailable
    ? styles.metricValueUnavailable
    : accent === 'iris'
      ? styles.metricValueAccentIris
      : accent === 'blue'
        ? styles.metricValueAccentBlue
        : accent === 'coral'
          ? styles.metricValueAccentCoral
          : '';

  return (
    <div className={styles.metricCard}>
      <span className={styles.metricLabel}>{label}</span>
      <span className={`${styles.metricValue} ${accentClass}`}>{value}</span>
      <span className={styles.metricSubtext}>{subtext}</span>
    </div>
  );
}

/* ============================================================================
 * 1. CATALOGUE INTELLIGENCE PANEL
 * ========================================================================== */

export function CatalogueIntelligencePanel({
  catalogue,
  disclosures,
  canManageSources = false,
  onOpenOpportunitiesCms,
  onOpenModeration,
  onOpenSources,
  onOnboardSourceCandidate,
}: {
  catalogue: CatalogueIntelligencePayload;
  disclosures: BoundedDatasetDisclosure[];
  canManageSources?: boolean;
  onOpenOpportunitiesCms?: () => void;
  onOpenModeration?: () => void;
  onOpenSources?: () => void;
  onOnboardSourceCandidate?: (prefill: SourceOnboardingPrefill) => void;
}) {
  const [coverageTab, setCoverageTab] = useState<
    'category' | 'degree' | 'branch' | 'stage' | 'batch' | 'qualification'
  >('category');
  const [showDisclosures, setShowDisclosures] = useState(false);
  const [showArchitecture, setShowArchitecture] = useState(false);
  const [onboardingFilter, setOnboardingFilter] = useState<
    'unregistered' | 'manual' | 'registered' | 'all'
  >('unregistered');
  const [onboardingGroup, setOnboardingGroup] = useState<string>('all');

  const onboardingCandidates = useMemo(
    () => catalogue.sourceOnboarding?.candidates || [],
    [catalogue.sourceOnboarding?.candidates]
  );
  const institutionGroups = useMemo(
    () => Array.from(new Set(onboardingCandidates.map((c) => c.institutionGroup))),
    [onboardingCandidates]
  );

  const filteredOnboardingCandidates = useMemo(() => {
    return onboardingCandidates.filter((item) => {
      if (onboardingFilter === 'unregistered' && item.registrationStatus !== 'unregistered_candidate') {
        return false;
      }
      if (onboardingFilter === 'manual' && item.accessPosture !== 'manual_curator_only') {
        return false;
      }
      if (onboardingFilter === 'registered' && item.registrationStatus === 'unregistered_candidate') {
        return false;
      }
      if (onboardingGroup !== 'all' && item.institutionGroup !== onboardingGroup) {
        return false;
      }
      return true;
    });
  }, [onboardingCandidates, onboardingFilter, onboardingGroup]);

  if (catalogue.availability === 'unavailable') {
    return (
      <div className={`${styles.noticeBanner} ${styles.noticeBannerCoral}`}>
        <div className={styles.noticeLead}>
          <AlertTriangle size={18} className={`${styles.noticeIcon} ${styles.noticeIconCoral}`} />
          <div>
            <p className={styles.noticeTitle}>Catalogue intelligence unavailable</p>
            <p className={styles.noticeBody}>
              {catalogue.unavailableReason ||
                'Authoritative catalogue records could not be read from the server.'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const s = catalogue.summary;
  const audit = catalogue.coverageAudit;
  const onboarding = catalogue.sourceOnboarding;
  const roadmap = catalogue.expansionRoadmap || [];
  const architectureLayers: readonly DataLayerClassificationItem[] =
    catalogue.architectureClassification || [];
  const truncatedDisclosures = disclosures.filter((d) => d.possiblyTruncated);

  const categoryItems = catalogue.coverageByCategory.map((item) => ({
    key: item.category,
    label: item.category,
    value: item.total,
    secondaryValue: item.published,
    sharePercent: item.sharePercent,
  }));

  const dimensionItems =
    coverageTab === 'degree'
      ? catalogue.coverageByDegree.map((d) => ({
          key: d.label,
          label: d.label,
          value: d.count,
          secondaryValue: d.publishedCount,
          sharePercent: d.sharePercent,
        }))
      : coverageTab === 'branch'
        ? (audit?.branches || []).map((d) => ({
            key: d.label,
            label: d.label,
            value: d.total,
            secondaryValue: d.publishedCount,
            sharePercent: d.sharePercent,
          }))
        : coverageTab === 'stage'
          ? catalogue.coverageByStage.map((d) => ({
              key: d.label,
              label: d.label,
              value: d.count,
              secondaryValue: d.publishedCount,
              sharePercent: d.sharePercent,
            }))
          : coverageTab === 'batch'
            ? (audit?.batches || []).map((d) => ({
                key: d.label,
                label: d.label,
                value: d.total,
                secondaryValue: d.publishedCount,
                sharePercent: d.sharePercent,
              }))
            : catalogue.coverageByQualification.map((d) => ({
                key: d.label,
                label: d.label,
                value: d.count,
                secondaryValue: d.publishedCount,
                sharePercent: d.sharePercent,
              }));

  const freshnessSegments = catalogue.verificationFreshness
    ? [
        {
          key: '7d',
          label: 'Externally verified within 7 days',
          value: catalogue.verificationFreshness.checkedWithin7Days,
          tone: 'iris' as const,
        },
        {
          key: '30d',
          label: 'Externally verified 8 to 30 days ago',
          value: catalogue.verificationFreshness.checked8To30Days,
          tone: 'blue' as const,
        },
        {
          key: 'stale',
          label: 'Stale external verification (>30 days)',
          value: catalogue.verificationFreshness.staleOver30Days,
          tone: 'coral' as const,
        },
        {
          key: 'never',
          label: 'Not externally verified / quarantined',
          value: catalogue.verificationFreshness.neverChecked,
          tone: 'slate' as const,
        },
      ]
    : [];

  const deadlineSegments = catalogue.deadlineCoverage
    ? [
        {
          key: 'official',
          label: 'Officially announced',
          value: catalogue.deadlineCoverage.officiallyAnnounced,
          tone: 'iris' as const,
        },
        {
          key: 'rolling',
          label: 'Rolling',
          value: catalogue.deadlineCoverage.rolling,
          tone: 'blue' as const,
        },
        {
          key: 'extended',
          label: 'Extended',
          value: catalogue.deadlineCoverage.extended,
          tone: 'irisSoft' as const,
        },
        {
          key: 'estimated',
          label: 'Historically estimated',
          value: catalogue.deadlineCoverage.historicallyEstimated,
          tone: 'slate' as const,
        },
        {
          key: 'closed',
          label: 'Closed or past',
          value: catalogue.deadlineCoverage.closedOrPast,
          tone: 'coral' as const,
        },
        {
          key: 'missing',
          label: 'Missing deadline',
          value: catalogue.deadlineCoverage.missingDeadline,
          tone: 'coral' as const,
        },
      ]
    : [];

  return (
    <div className={styles.panelStack}>
      {truncatedDisclosures.length > 0 && (
        <div className={`${styles.noticeBanner} ${styles.noticeBannerBlue}`}>
          <div className={styles.noticeLead}>
            <Info size={18} className={`${styles.noticeIcon} ${styles.noticeIconBlue}`} />
            <div>
              <p className={styles.noticeTitle}>Bounded server read window active</p>
              <p className={styles.noticeBody}>
                {truncatedDisclosures.map((d) => `${d.label} (${d.recordsScanned}/${d.scanCap})`).join(', ')}{' '}
                reached the server query cap. Percentages and counts reflect the bounded window
                disclosed below.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Primary KPI Strip */}
      <div className={styles.kpiStripFive}>
        <MetricKpiCard
          label="Published opportunities"
          value={formatMetricNumber(s.publishedCount)}
          subtext={`Of ${formatMetricNumber(s.totalRecords)} non-demo catalogue records`}
          accent="iris"
        />
        <MetricKpiCard
          label="Officially verified"
          value={formatMetricNumber(s.officiallyVerifiedCount)}
          subtext={`Share of published: ${formatMetricPercent(s.officiallyVerifiedShareOfPublishedPercent)}`}
          accent="blue"
        />
        <MetricKpiCard
          label="Expired / stale (>30d)"
          value={
            s.expiredCount !== null && s.staleOver30DaysCount !== null
              ? `${formatMetricNumber(s.expiredCount)} / ${formatMetricNumber(s.staleOver30DaysCount)}`
              : NOT_AVAILABLE_LABEL
          }
          subtext={`Never checked: ${formatMetricNumber(s.neverCheckedCount)}`}
          accent={
            (s.staleOver30DaysCount ?? 0) > 0 || (s.expiredCount ?? 0) > 0 ? 'coral' : undefined
          }
        />
        <MetricKpiCard
          label="Missing required metadata"
          value={formatMetricNumber(s.missingMetadataCount)}
          subtext="Published listings missing official URL, deadline, source, or eligibility"
          accent={(s.missingMetadataCount ?? 0) > 0 ? 'coral' : undefined}
        />
        <MetricKpiCard
          label="Closing within 7 days"
          value={formatMetricNumber(s.closingWithin7DaysCount)}
          subtext={`Verified third-party listings: ${formatMetricNumber(s.verifiedThirdPartyCount)}`}
        />
      </div>

      {/* Coverage Chart Card */}
      <div className={styles.surfaceCard}>
        <div className={styles.cardHeader}>
          <div className={styles.cardTitleGroup}>
            <h3 className={styles.cardTitle}>Catalogue coverage breakdown</h3>
            <p className={styles.cardSubtitle}>
              Recorded distribution across all 13 canonical categories, degrees, academic stages, and
              examinations / qualifications.
            </p>
          </div>
          <div className={styles.subTabList} role="tablist" aria-label="Coverage dimension">
            {(
              [
                ['category', 'Category (13)'],
                ['degree', 'Degree'],
                ['branch', 'Branch'],
                ['stage', 'Academic stage'],
                ['batch', 'Batch'],
                ['qualification', 'Qualification'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={coverageTab === key}
                className={`${styles.subTabButton} ${coverageTab === key ? styles.subTabButtonActive : ''}`}
                onClick={() => setCoverageTab(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <CoverageBarChart
          title={`Coverage by ${coverageTab}`}
          items={coverageTab === 'category' ? categoryItems : dimensionItems}
          accent={coverageTab === 'degree' || coverageTab === 'branch' ? 'blue' : 'iris'}
          primarySeriesLabel="Total records"
          secondarySeriesLabel="Published"
          emptyMessage={`No opportunities currently record ${coverageTab} metadata in the bounded catalogue scan.`}
        />

        {coverageTab === 'batch' && audit && (
          <p className={styles.noticeBody}>
            Records missing graduation batch tags:{' '}
            <strong>{formatMetricNumber(audit.recordsWithoutBatches)}</strong> of{' '}
            {formatMetricNumber(audit.scannedRecordsCount)} scanned catalogue records.
          </p>
        )}

        {catalogue.missingCategories.length > 0 && (
          <div className={styles.noticeBanner}>
            <div className={styles.noticeLead}>
              <Info size={16} className={styles.noticeIcon} />
              <div>
                <p className={styles.noticeTitle}>
                  Categories with zero published listings ({catalogue.missingCategories.length})
                </p>
                <div className={styles.gapList}>
                  {catalogue.missingCategories.map((cat) => (
                    <span key={cat} className={`${styles.gapToken} ${styles.gapTokenCoral}`}>
                      {cat}
                    </span>
                  ))}
                </div>
              </div>
            </div>
            {onOpenOpportunitiesCms && (
              <button type="button" className={styles.secondaryCta} onClick={onOpenOpportunitiesCms}>
                Open Opportunity CMS
                <ArrowUpRight size={14} />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Specialized Student Opportunity Segments (C01.01) */}
      {audit && (
        <div className={styles.surfaceCard}>
          <div className={styles.cardHeader}>
            <div className={styles.cardTitleGroup}>
              <h3 className={styles.cardTitle}>
                Specialized student opportunity coverage segments (C01.01)
              </h3>
              <p className={styles.cardSubtitle}>
                Authoritative coverage across non-conventional career tracks, research labs,
                simulations, apprenticeships, and exam pathways. Authoritative Firestore definitions:{' '}
                <strong>
                  {audit.authoritativeProgramsCount !== null
                    ? formatMetricNumber(audit.authoritativeProgramsCount)
                    : NOT_AVAILABLE_LABEL}
                </strong>{' '}
                programs ·{' '}
                <strong>
                  {audit.authoritativeExamsCount !== null
                    ? formatMetricNumber(audit.authoritativeExamsCount)
                    : NOT_AVAILABLE_LABEL}
                </strong>{' '}
                exams.
              </p>
            </div>
          </div>

          <div className={styles.segmentGrid}>
            {audit.segments.map((seg) => {
              const badgeClass =
                seg.gapStatus === 'covered'
                  ? styles.segmentBadgeCovered
                  : seg.gapStatus === 'thin'
                    ? styles.segmentBadgeThin
                    : styles.segmentBadgeZero;
              const badgeLabel =
                seg.gapStatus === 'covered'
                  ? 'Covered'
                  : seg.gapStatus === 'thin'
                    ? 'Thin coverage'
                    : 'Zero published';

              return (
                <div key={seg.key} className={styles.segmentCard}>
                  <div className={styles.segmentTopRow}>
                    <span className={styles.segmentTitle}>{seg.label}</span>
                    <span className={badgeClass}>{badgeLabel}</span>
                  </div>
                  <div className={styles.segmentCountRow}>
                    <span className={styles.segmentPrimaryCount}>
                      {formatMetricNumber(seg.published)}
                    </span>
                    <span className={styles.segmentSubCount}>
                      published · {formatMetricNumber(seg.total)} total ·{' '}
                      {formatMetricNumber(seg.officiallyVerified)} official
                    </span>
                  </div>
                  <p className={styles.segmentDesc}>{seg.description}</p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Freshness & Deadline Coverage */}
      <div className={styles.sectionGridTwo}>
        <div className={styles.surfaceCard}>
          <div className={styles.cardHeader}>
            <div className={styles.cardTitleGroup}>
              <h3 className={styles.cardTitle}>Verification freshness</h3>
              <p className={styles.cardSubtitle}>
                Freshness rate (verified within 30 days):{' '}
                <strong>
                  {formatMetricPercent(catalogue.verificationFreshness?.freshnessPercent)}
                </strong>
              </p>
            </div>
          </div>
          <SegmentedDistributionChart
            title="Verification freshness"
            segments={freshnessSegments}
            emptyMessage="No published listings available to measure verification freshness."
          />
        </div>

        <div className={styles.surfaceCard}>
          <div className={styles.cardHeader}>
            <div className={styles.cardTitleGroup}>
              <h3 className={styles.cardTitle}>Deadline coverage</h3>
              <p className={styles.cardSubtitle}>
                Breakdown of published opportunities by official deadline status and missing dates.
              </p>
            </div>
          </div>
          <SegmentedDistributionChart
            title="Deadline coverage"
            segments={deadlineSegments}
            emptyMessage="No published listings available to measure deadline coverage."
          />
        </div>
      </div>

      {/* Metadata Gaps + Source Coverage & Duplicates */}
      <div className={styles.sectionGridTwo}>
        <div className={styles.surfaceCard}>
          <div className={styles.cardHeader}>
            <div className={styles.cardTitleGroup}>
              <h3 className={styles.cardTitle}>Missing required metadata gaps</h3>
              <p className={styles.cardSubtitle}>
                Published opportunities missing verifiable fields needed for reliable eligibility
                matching.
              </p>
            </div>
          </div>
          {catalogue.missingMetadataGaps.length === 0 ? (
            <p className={styles.noticeBody}>
              No metadata gaps recorded in the current bounded published set.
            </p>
          ) : (
            <div className={styles.tableScroll}>
              <table className={styles.dataTable}>
                <caption className="sr-only">
                  Required metadata gaps across published listings
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Required field gap</th>
                    <th scope="col" className={styles.numCell}>Published listings affected</th>
                  </tr>
                </thead>
                <tbody>
                  {catalogue.missingMetadataGaps.map((gap) => (
                    <tr key={gap.key}>
                      <td>{gap.label}</td>
                      <td className={styles.numCell}>{formatMetricNumber(gap.count)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className={styles.surfaceCard}>
          <div className={styles.cardHeader}>
            <div className={styles.cardTitleGroup}>
              <h3 className={styles.cardTitle}>Source coverage & duplicate detection</h3>
              <p className={styles.cardSubtitle}>
                Origin provenance of catalogue listings alongside recorded duplicate signals.
              </p>
            </div>
          </div>

          <div className={styles.sectionGridThree}>
            <MetricKpiCard
              label="Ingestion duplicates"
              value={formatMetricNumber(catalogue.duplicateDetection.ingestionDuplicatesFlagged)}
              subtext="Flagged across durable runs"
            />
            <MetricKpiCard
              label="Staging duplicates"
              value={formatMetricNumber(catalogue.duplicateDetection.stagingDuplicateCandidates)}
              subtext="Candidates in ingestion staging"
            />
            <MetricKpiCard
              label="Duplicate reports"
              value={formatMetricNumber(catalogue.duplicateDetection.openDuplicateReports)}
              subtext="Open student duplicate flags"
            />
          </div>

          {catalogue.sourceCoverage.length > 0 && (
            <div className={styles.tableScroll}>
              <table className={styles.dataTable}>
                <caption className="sr-only">Published and total opportunity counts by source provenance</caption>
                <thead>
                  <tr>
                    <th scope="col">Source provenance</th>
                    <th scope="col" className={styles.numCell}>Published</th>
                    <th scope="col" className={styles.numCell}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {catalogue.sourceCoverage.map((row) => (
                    <tr key={row.sourceType}>
                      <td>{formatSourceTypeLabel(row.sourceType)}</td>
                      <td className={styles.numCell}>{formatMetricNumber(row.publishedCount)}</td>
                      <td className={styles.numCell}>{formatMetricNumber(row.count)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Detailed Missing Eligibility, Deadline, Compensation & Verification Hygiene (C01.01) */}
      {audit && (
        <div className={styles.surfaceCard}>
          <div className={styles.cardHeader}>
            <div className={styles.cardTitleGroup}>
              <h3 className={styles.cardTitle}>
                Eligibility, deadline, compensation &amp; evidence hygiene audit
              </h3>
              <p className={styles.cardSubtitle}>
                Audits both published and pending/draft records. Verification evidence missing:{' '}
                <strong>{formatMetricNumber(audit.verificationAndFreshness.missingVerificationEvidence)}</strong>{' '}
                · Quarantined for review:{' '}
                <strong>{formatMetricNumber(audit.verificationAndFreshness.quarantinedForReview)}</strong>{' '}
                · Rejected:{' '}
                <strong>{formatMetricNumber(audit.verificationAndFreshness.rejected)}</strong>.
              </p>
            </div>
            {onOpenOpportunitiesCms && (
              <button type="button" className={styles.secondaryCta} onClick={onOpenOpportunitiesCms}>
                Resolve in Opportunity CMS
                <ArrowUpRight size={14} />
              </button>
            )}
          </div>

          <div className={styles.tableScroll}>
            <table className={styles.dataTable}>
              <caption className="sr-only">
                C01.01 metadata hygiene gaps across published and total catalogue records
              </caption>
              <thead>
                <tr>
                  <th scope="col">Metadata / verification check</th>
                  <th scope="col">Severity</th>
                  <th scope="col" className={styles.numCell}>Published affected</th>
                  <th scope="col" className={styles.numCell}>Total catalogue affected</th>
                </tr>
              </thead>
              <tbody>
                {audit.missingFields.map((row) => (
                  <tr key={row.key}>
                    <td>{row.label}</td>
                    <td>
                      <span
                        className={`${styles.statusText} ${
                          row.severity === 'high'
                            ? styles.statusCoral
                            : row.severity === 'medium'
                              ? styles.statusBlue
                              : styles.statusMuted
                        }`}
                      >
                        {row.severity}
                      </span>
                    </td>
                    <td className={styles.numCell}>{formatMetricNumber(row.publishedAffected)}</td>
                    <td className={styles.numCell}>{formatMetricNumber(row.totalAffected)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Source Onboarding Intelligence (Editorial Discovery Resources vs Firestore /sources) */}
      {onboarding && (
        <div className={styles.surfaceCard}>
          <div className={styles.cardHeader}>
            <div className={styles.cardTitleGroup}>
              <h3 className={styles.cardTitle}>
                Source onboarding intelligence (editorial portals vs Firestore registry)
              </h3>
              <p className={styles.cardSubtitle}>
                Cross-references official portals in program directory and career hubs against durable
                Firestore sources. Editorial pointers never become live openings or auto-approved sources.
              </p>
            </div>
            {onOpenSources && (
              <button type="button" className={styles.secondaryCta} onClick={onOpenSources}>
                Open Source Studio
                <ArrowUpRight size={14} />
              </button>
            )}
          </div>

          {onboarding.sourcesAvailability === 'unavailable' ? (
            <div className={`${styles.noticeBanner} ${styles.noticeBannerCoral}`}>
              <div className={styles.noticeLead}>
                <AlertTriangle size={18} className={`${styles.noticeIcon} ${styles.noticeIconCoral}`} />
                <div>
                  <p className={styles.noticeTitle}>Source registry matching unavailable</p>
                  <p className={styles.noticeBody}>
                    Authoritative Firestore /sources could not be read, so registered vs unregistered
                    source status is withheld instead of defaulting to unregistered.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className={styles.kpiStripFive}>
                <MetricKpiCard
                  label="Editorial portals audited"
                  value={formatMetricNumber(onboarding.summary.totalResourcesEvaluated)}
                  subtext="Deduplicated by canonical host & path"
                />
                <MetricKpiCard
                  label="Registered in /sources"
                  value={formatMetricNumber(onboarding.summary.registeredCount)}
                  subtext={`Active: ${formatMetricNumber(onboarding.summary.registeredActiveCount)}`}
                  accent="blue"
                />
                <MetricKpiCard
                  label="Unregistered candidates"
                  value={formatMetricNumber(onboarding.summary.unregisteredCount)}
                  subtext="Not yet registered in durable registry"
                  accent={onboarding.summary.unregisteredCount > 0 ? 'iris' : undefined}
                />
                <MetricKpiCard
                  label="Manual curator only"
                  value={formatMetricNumber(onboarding.summary.manualCuratorOnlyCount)}
                  subtext="Account or portal gated (no crawling)"
                />
                <MetricKpiCard
                  label="Public portal review"
                  value={formatMetricNumber(onboarding.summary.publicReviewCandidateCount)}
                  subtext="Require robots.txt & terms review"
                />
              </div>

              <div className={styles.onboardingFilterRow}>
                <div className={styles.subTabList} role="tablist" aria-label="Onboarding candidate filter">
                  {(
                    [
                      ['unregistered', 'Unregistered only'],
                      ['manual', 'Manual curator only'],
                      ['registered', 'Already registered'],
                      ['all', 'All portals'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={onboardingFilter === key}
                      className={`${styles.subTabButton} ${
                        onboardingFilter === key ? styles.subTabButtonActive : ''
                      }`}
                      onClick={() => setOnboardingFilter(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <label className={styles.fieldGroup}>
                  <span className="sr-only">Filter by institutional group</span>
                  <select
                    aria-label="Filter onboarding candidates by institutional group"
                    className={styles.selectInput}
                    value={onboardingGroup}
                    onChange={(e) => setOnboardingGroup(e.target.value)}
                  >
                    <option value="all">All institutional groups ({onboardingCandidates.length})</option>
                    {institutionGroups.map((grp) => (
                      <option key={grp} value={grp}>
                        {grp}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {filteredOnboardingCandidates.length === 0 ? (
                <p className={styles.noticeBody}>
                  No portal candidates match the selected registration and institutional filters.
                </p>
              ) : (
                <div className={styles.tableScroll}>
                  <table className={styles.dataTable}>
                    <caption className="sr-only">
                      Official portal onboarding candidates matched against Firestore sources
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Portal &amp; organization</th>
                        <th scope="col">Group</th>
                        <th scope="col">Access posture</th>
                        <th scope="col">Firestore status</th>
                        <th scope="col">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredOnboardingCandidates.map((cand: SourceOnboardingCandidateItem) => (
                        <tr key={cand.id}>
                          <td>
                            <div>
                              <strong>{cand.title}</strong>
                            </div>
                            <div className={styles.segmentSubCount}>
                              {cand.organization} · {cand.canonicalDomain} ·{' '}
                              {cand.originType === 'program_directory'
                                ? 'Program directory'
                                : 'Career hub guide'}
                            </div>
                          </td>
                          <td>{cand.institutionGroup}</td>
                          <td>
                            <span
                              className={`${styles.statusText} ${
                                cand.accessPosture === 'manual_curator_only'
                                  ? styles.statusMuted
                                  : styles.statusBlue
                              }`}
                            >
                              {cand.accessPosture === 'manual_curator_only'
                                ? 'Manual curator only'
                                : 'Public portal review'}
                            </span>
                          </td>
                          <td>
                            <span
                              className={`${styles.statusText} ${
                                cand.registrationStatus === 'registered_active'
                                  ? styles.statusIris
                                  : cand.registrationStatus === 'registered_inactive'
                                    ? styles.statusBlue
                                    : styles.statusCoral
                              }`}
                            >
                              {cand.registrationStatus === 'registered_active'
                                ? `Active (${cand.matchedLifecycleState})`
                                : cand.registrationStatus === 'registered_inactive'
                                  ? `${cand.matchedLifecycleState || 'Registered'}`
                                  : 'Unregistered'}
                            </span>
                          </td>
                          <td>
                            <div className={styles.gapList}>
                              {cand.registrationStatus === 'unregistered_candidate' &&
                                canManageSources &&
                                onOnboardSourceCandidate && (
                                  <button
                                    type="button"
                                    className={styles.secondaryCta}
                                    onClick={() => onOnboardSourceCandidate(cand.prefill)}
                                  >
                                    <PlusCircle size={13} />
                                    Pre-fill in Source Studio
                                  </button>
                                )}
                              <a
                                href={cand.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={styles.secondaryCta}
                              >
                                Portal
                                <ExternalLink size={12} />
                              </a>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Actionable Coverage Expansion Roadmap */}
      {roadmap.length > 0 && (
        <div className={styles.surfaceCard}>
          <div className={styles.cardHeader}>
            <div className={styles.cardTitleGroup}>
              <h3 className={styles.cardTitle}>Actionable catalogue expansion roadmap</h3>
              <p className={styles.cardSubtitle}>
                Prioritized tracks derived deterministically from live Firestore gaps and unregistered
                official portals.
              </p>
            </div>
          </div>

          <div className={styles.roadmapList}>
            {roadmap.map((track: CoverageRoadmapTrack) => {
              const targetAction =
                track.targetActionRoute === 'sources'
                  ? { label: 'Open Source Studio', handler: onOpenSources }
                  : track.targetActionRoute === 'moderation'
                    ? { label: 'Open Moderation Inbox', handler: onOpenModeration }
                    : { label: 'Open Opportunity CMS', handler: onOpenOpportunitiesCms };

              return (
                <div key={track.id} className={styles.roadmapCard}>
                  <div className={styles.roadmapBody}>
                    <div className={styles.segmentTopRow}>
                      <span className={styles.segmentTitle}>{track.area}</span>
                      <span
                        className={
                          track.priority === 'high'
                            ? styles.segmentBadgeZero
                            : track.priority === 'medium'
                              ? styles.segmentBadgeThin
                              : styles.segmentBadgeCovered
                        }
                      >
                        {track.priority} priority
                      </span>
                    </div>
                    <p className={styles.segmentDesc}>
                      <strong>Observed gap:</strong> {track.gapSummary}
                    </p>
                    <p className={styles.segmentDesc}>
                      <strong>Next action:</strong> {track.recommendedAction}
                    </p>
                  </div>
                  {targetAction.handler && (
                    <button
                      type="button"
                      className={styles.secondaryCta}
                      onClick={targetAction.handler}
                    >
                      {targetAction.label}
                      <ArrowUpRight size={14} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Moderation Backlog & Turnaround */}
      <div className={styles.surfaceCard}>
        <div className={styles.cardHeader}>
          <div className={styles.cardTitleGroup}>
            <h3 className={styles.cardTitle}>Moderation backlog & turnaround</h3>
            <p className={styles.cardSubtitle}>{catalogue.moderation.turnaroundNote}</p>
          </div>
          {onOpenModeration && (
            <button type="button" className={styles.secondaryCta} onClick={onOpenModeration}>
              Open Moderation Inbox
              <ArrowUpRight size={14} />
            </button>
          )}
        </div>

        <div className={styles.kpiStripFive}>
          <MetricKpiCard
            label="Pending listings"
            value={formatMetricNumber(catalogue.moderation.pendingCatalogueListings)}
            subtext="Drafts / pending review in CMS"
          />
          <MetricKpiCard
            label="Org submissions"
            value={formatMetricNumber(catalogue.moderation.pendingOrgSubmissions)}
            subtext="Awaiting moderation decision"
          />
          <MetricKpiCard
            label="Ingestion staging"
            value={formatMetricNumber(catalogue.moderation.pendingIngestionStaging)}
            subtext="Pending review or updates"
          />
          <MetricKpiCard
            label="Open student reports"
            value={formatMetricNumber(catalogue.moderation.openStudentReports)}
            subtext="Unresolved issue flags"
            accent={(catalogue.moderation.openStudentReports ?? 0) > 0 ? 'coral' : undefined}
          />
          <MetricKpiCard
            label="Median turnaround"
            value={formatHoursDuration(catalogue.moderation.medianTurnaroundHours)}
            subtext={
              catalogue.moderation.turnaroundSampleSize > 0
                ? `Avg ${formatHoursDuration(catalogue.moderation.averageTurnaroundHours)} (n=${catalogue.moderation.turnaroundSampleSize})`
                : 'No completed review timestamps recorded'
            }
            accent="blue"
          />
        </div>
      </div>

      {/* Data Architecture Layer Classification */}
      {architectureLayers.length > 0 && (
        <div className={styles.disclosureBox}>
          <button
            type="button"
            className={styles.disclosureToggle}
            aria-expanded={showArchitecture}
            onClick={() => setShowArchitecture((prev) => !prev)}
          >
            <span className={styles.statusText}>
              <Layers size={15} />
              Data architecture classification ({architectureLayers.length} layers: durable vs
              editorial vs fixtures)
            </span>
            {showArchitecture ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>

          {showArchitecture && (
            <div className={styles.disclosureBody}>
              <div className={styles.architectureGrid}>
                {architectureLayers.map((layer) => (
                  <div key={layer.id} className={styles.architectureCard}>
                    <div className={styles.segmentTopRow}>
                      <span className={styles.segmentTitle}>{layer.name}</span>
                      <span
                        className={
                          layer.layer === 'authoritative_durable'
                            ? styles.segmentBadgeCovered
                            : layer.layer === 'editorial_resource'
                              ? styles.segmentBadgeThin
                              : styles.segmentBadgeZero
                        }
                      >
                        {layer.layerLabel}
                      </span>
                    </div>
                    <span className={styles.segmentSubCount}>{layer.location}</span>
                    <span className={styles.segmentSubCount}>
                      {layer.recordCountNote} ·{' '}
                      {layer.publishableToStudents
                        ? 'Eligible for student publication when verified'
                        : 'Never published directly as live openings'}
                    </span>
                    <p className={styles.segmentDesc}>{layer.purpose}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Dataset Disclosures & Metric Definitions */}
      <div className={styles.disclosureBox}>
        <button
          type="button"
          className={styles.disclosureToggle}
          aria-expanded={showDisclosures}
          onClick={() => setShowDisclosures((prev) => !prev)}
        >
          <span>
            Dataset bounds, metric definitions & denominators ({disclosures.length} authoritative
            collections)
          </span>
          {showDisclosures ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>

        {showDisclosures && (
          <div className={styles.disclosureBody}>
            <div className={styles.tableScroll}>
              <table className={styles.dataTable}>
                <caption className="sr-only">
                  Authoritative dataset bounds and disclosure notes
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Authoritative dataset</th>
                    <th scope="col">Status</th>
                    <th scope="col" className={styles.numCell}>Scanned / Cap</th>
                    <th scope="col">Disclosure note</th>
                  </tr>
                </thead>
                <tbody>
                  {disclosures.map((d) => (
                    <tr key={d.datasetKey}>
                      <td>
                        <strong>{d.label}</strong>
                      </td>
                      <td>
                        <span
                          className={`${styles.statusText} ${
                            d.availability === 'unavailable'
                              ? styles.statusCoral
                              : d.possiblyTruncated
                                ? styles.statusBlue
                                : styles.statusIris
                          }`}
                        >
                          {d.possiblyTruncated ? 'Bounded (capped)' : d.availability}
                        </span>
                      </td>
                      <td className={styles.numCell}>
                        {formatMetricNumber(d.recordsScanned)} / {formatMetricNumber(d.scanCap)}
                      </td>
                      <td>{d.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {catalogue.metricDefinitions.length > 0 && (
              <div className={styles.definitionGrid}>
                {catalogue.metricDefinitions.map((def) => (
                  <div key={def.metric} className={styles.definitionItem}>
                    <span className={styles.definitionTitle}>{def.metric}</span>
                    <span className={styles.definitionCopy}>{def.definition}</span>
                    <span className={styles.definitionCopy}>
                      <strong>Denominator:</strong> {def.denominator}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
 * 2. STUDENT DISCOVERY INTELLIGENCE PANEL
 * ========================================================================== */

export function StudentDiscoveryPanel({
  discovery,
  applicationFeedback,
  onOpenModeration,
}: {
  discovery: StudentDiscoveryPayload;
  applicationFeedback?: ApplicationFeedbackAnalytics;
  onOpenModeration?: () => void;
}) {
  return (
    <div className={styles.panelStack}>
      {/* Privacy & K-Anonymity Banner */}
      <div className={`${styles.noticeBanner} ${styles.noticeBannerBlue}`}>
        <div className={styles.noticeLead}>
          <Lock size={18} className={`${styles.noticeIcon} ${styles.noticeIconBlue}`} />
          <div>
            <p className={styles.noticeTitle}>
              Privacy-preserving first-party analytics (k-anonymity threshold k &gt;= {discovery.kAnonymityThreshold})
            </p>
            <p className={styles.noticeBody}>
              {discovery.privacyNotice} Events analyzed from authoritative server storage:{' '}
              <strong>{formatMetricNumber(discovery.eventsAnalyzedCount)}</strong> (bounded cap{' '}
              {formatMetricNumber(discovery.eventsWindowCap)}
              {discovery.possiblyTruncated ? ', window cap reached' : ''}). Local browser events from
              your current admin session are never included.
            </p>
          </div>
        </div>
      </div>

      {applicationFeedback && <ApplicationFeedbackPanel feedback={applicationFeedback} onOpenModeration={onOpenModeration} />}

      {discovery.availability === 'unavailable' ? (
        <ExperienceState
          kind="unavailable"
          variant="section"
          title="Student discovery telemetry unavailable"
          description={sanitizeUserFacingError(
            discovery.unavailableReason,
            'Server-side first-party discovery events could not be read.'
          )}
        />
      ) : discovery.availability === 'empty' ? (
        <ExperienceState
          kind="empty"
          variant="section"
          title="No server-persisted student discovery events recorded in this window"
          description="Authoritative platform-wide student discovery metrics require server-stored aggregate first-party telemetry. Until non-admin discovery events are stored in the server analytics collection, funnel counts, conversion rates, and cohorts remain truthfully marked as Not available instead of substituting browser-local admin activity."
        />
      ) : (
        <>
          {/* Discovery Funnel */}
          <div className={styles.surfaceCard}>
            <div className={styles.cardHeader}>
              <div className={styles.cardTitleGroup}>
                <h3 className={styles.cardTitle}>
                  Discovery funnel: external clicks vs recorded outcomes
                </h3>
                <p className={styles.cardSubtitle}>
                  External apply-link clicks measure outbound portal clicks only and are kept
                  strictly separate from application starts and student-recorded outcomes.
                </p>
              </div>
            </div>

            <DiscoveryFunnelChart
              opportunityViews={discovery.funnel.opportunityViews}
              opportunitySaves={discovery.funnel.opportunitySaves}
              externalApplyLinkClicks={discovery.funnel.externalApplyLinkClicks}
              applicationStarts={discovery.funnel.applicationStarts}
              recordedOutcomeEvents={discovery.funnel.recordedOutcomeEvents}
              recordedConfirmedSubmissions={discovery.funnel.recordedConfirmedSubmissions}
              viewToSaveRatePercent={discovery.funnel.viewToSaveRatePercent}
              saveToExternalClickRatePercent={discovery.funnel.saveToExternalClickRatePercent}
            />
          </div>

          {/* Search, Eligibility Gaps & Discovery Delay */}
          <div className={styles.kpiStrip}>
            <MetricKpiCard
              label="Recorded searches"
              value={formatMetricNumber(discovery.searchAndGaps.totalSearches)}
              subtext="First-party search queries in window"
              accent="iris"
            />
            <MetricKpiCard
              label="Zero-result searches"
              value={formatMetricNumber(discovery.searchAndGaps.zeroResultSearches)}
              subtext={`Zero-result rate: ${formatMetricPercent(discovery.searchAndGaps.zeroResultRatePercent)}`}
              accent={(discovery.searchAndGaps.zeroResultSearches ?? 0) > 0 ? 'coral' : undefined}
            />
            <MetricKpiCard
              label="Eligibility evaluations"
              value={formatMetricNumber(discovery.searchAndGaps.eligibilityEvaluations)}
              subtext={`Ineligible rate: ${formatMetricPercent(discovery.searchAndGaps.ineligibleRatePercent)}`}
              accent="blue"
            />
            <MetricKpiCard
              label="Median discovery delay"
              value={formatHoursDuration(discovery.discoveryDelay.medianHours)}
              subtext={
                discovery.discoveryDelay.sampleSize > 0
                  ? `Avg ${formatHoursDuration(discovery.discoveryDelay.averageHours)} (n=${discovery.discoveryDelay.sampleSize})`
                  : discovery.discoveryDelay.note
              }
            />
          </div>

          {/* Privacy-Safe Cohorts */}
          <div className={styles.sectionGridTwo}>
            <div className={styles.surfaceCard}>
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <h3 className={styles.cardTitle}>Popular opportunity categories</h3>
                  <p className={styles.cardSubtitle}>
                    Only cohorts with at least {discovery.kAnonymityThreshold} recorded events are
                    displayed.
                    {discovery.cohorts.suppressedCategoryCohorts > 0
                      ? ` ${discovery.cohorts.suppressedCategoryCohorts} small cohort(s) withheld for privacy.`
                      : ''}
                  </p>
                </div>
              </div>
              <CoverageBarChart
                title="Popular categories"
                items={discovery.cohorts.popularCategories.map((c) => ({
                  key: c.label,
                  label: c.label,
                  value: c.count,
                }))}
                accent="iris"
                primarySeriesLabel="Events"
                emptyMessage={`No category cohort reached the k >= ${discovery.kAnonymityThreshold} threshold in this window.`}
              />
            </div>

            <div className={styles.surfaceCard}>
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <h3 className={styles.cardTitle}>Student-recorded application outcomes</h3>
                  <p className={styles.cardSubtitle}>
                    Explicit tracker stage updates recorded by students (distinct from outbound
                    link clicks).
                  </p>
                </div>
              </div>
              <CoverageBarChart
                title="Recorded outcomes by stage"
                items={discovery.recordedOutcomesByStage.map((c) => ({
                  key: c.label,
                  label: c.label,
                  value: c.count,
                }))}
                accent="coral"
                primarySeriesLabel="Recorded outcomes"
                emptyMessage={`No outcome stage reached the k >= ${discovery.kAnonymityThreshold} threshold in this window.`}
              />
            </div>
          </div>

          <div className={styles.sectionGridTwo}>
            <div className={styles.surfaceCard}>
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <h3 className={styles.cardTitle}>Work-mode & location cohorts</h3>
                  <p className={styles.cardSubtitle}>
                    Suppressed small cohorts: {discovery.cohorts.suppressedWorkModeCohorts} work
                    mode, {discovery.cohorts.suppressedLocationCohorts} location.
                  </p>
                </div>
              </div>
              <CoverageBarChart
                title="Popular work modes"
                items={discovery.cohorts.popularWorkModes.map((c) => ({
                  key: c.label,
                  label: c.label,
                  value: c.count,
                }))}
                accent="blue"
                primarySeriesLabel="Events"
                emptyMessage={`No work-mode cohort met k >= ${discovery.kAnonymityThreshold}.`}
              />
              {discovery.cohorts.popularLocations.length > 0 && (
                <CoverageBarChart
                  title="Popular locations"
                  items={discovery.cohorts.popularLocations.map((c) => ({
                    key: c.label,
                    label: c.label,
                    value: c.count,
                  }))}
                  accent="iris"
                  primarySeriesLabel="Events"
                />
              )}
            </div>

            <div className={styles.surfaceCard}>
              <div className={styles.cardHeader}>
                <div className={styles.cardTitleGroup}>
                  <h3 className={styles.cardTitle}>Zero-result categories & catalogue gaps</h3>
                  <p className={styles.cardSubtitle}>
                    Categories where students received zero search results alongside missing
                    published categories.
                  </p>
                </div>
              </div>
              <CoverageBarChart
                title="Zero-result search categories"
                items={discovery.cohorts.zeroResultCategories.map((c) => ({
                  key: c.label,
                  label: c.label,
                  value: c.count,
                }))}
                accent="coral"
                primarySeriesLabel="Zero-result searches"
                emptyMessage={`No zero-result search category met k >= ${discovery.kAnonymityThreshold}.`}
              />
            </div>
          </div>
        </>
      )}

      {/* Catalogue coverage gaps (always shown truthfully even if event stream is empty) */}
      {(discovery.searchAndGaps.missingOpportunityCategories.length > 0 ||
        discovery.searchAndGaps.underrepresentedStages.length > 0) && (
        <div className={styles.surfaceCard}>
          <div className={styles.cardHeader}>
            <div className={styles.cardTitleGroup}>
              <h3 className={styles.cardTitle}>Catalogue supply gaps affecting discovery</h3>
              <p className={styles.cardSubtitle}>
                Derived directly from the authoritative published catalogue (independent of event
                volume).
              </p>
            </div>
          </div>

          <div className={styles.sectionGridTwo}>
            <div>
              <p className={styles.fieldLabel}>
                Missing opportunity categories (0 published listings)
              </p>
              <div className={styles.gapList}>
                {discovery.searchAndGaps.missingOpportunityCategories.length === 0 ? (
                  <span className={styles.noticeBody}>All 13 canonical categories have coverage.</span>
                ) : (
                  discovery.searchAndGaps.missingOpportunityCategories.map((cat) => (
                    <span key={cat} className={`${styles.gapToken} ${styles.gapTokenCoral}`}>
                      {cat}
                    </span>
                  ))
                )}
              </div>
            </div>
            <div>
              <p className={styles.fieldLabel}>Underrepresented academic stages</p>
              <div className={styles.gapList}>
                {discovery.searchAndGaps.underrepresentedStages.length === 0 ? (
                  <span className={styles.noticeBody}>No underrepresented stages flagged.</span>
                ) : (
                  discovery.searchAndGaps.underrepresentedStages.map((stage) => (
                    <span key={stage} className={styles.gapToken}>
                      {stage}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 3. OPERATIONAL HEALTH PANEL
 * ========================================================================== */

export function OperationalHealthPanel({
  operations,
  onOpenIngestionMonitoring,
  onOpenModeration,
}: {
  operations: OperationalHealthPayload;
  onOpenIngestionMonitoring?: () => void;
  onOpenModeration?: () => void;
}) {
  const verdictBannerClass =
    operations.healthVerdict === 'attention_required' ||
    operations.healthVerdict === 'unavailable'
      ? `${styles.noticeBanner} ${styles.noticeBannerCoral}`
      : operations.healthVerdict === 'unconfigured_or_empty'
        ? `${styles.noticeBanner} ${styles.noticeBannerBlue}`
        : styles.noticeBanner;

  const verdictTitle =
    operations.healthVerdict === 'attention_required'
      ? 'Operational attention required'
      : operations.healthVerdict === 'unconfigured_or_empty'
        ? 'No active ingestion or worker telemetry recorded yet'
        : operations.healthVerdict === 'unavailable'
          ? 'Operational telemetry unavailable'
          : 'Recorded operations within expected bounds';

  return (
    <div className={styles.panelStack}>
      {/* Truthful Verdict Banner + Deep-Link to D06.06 */}
      <div className={verdictBannerClass}>
        <div className={styles.noticeLead}>
          {operations.healthVerdict === 'attention_required' ||
          operations.healthVerdict === 'unavailable' ? (
            <AlertTriangle size={18} className={`${styles.noticeIcon} ${styles.noticeIconCoral}`} />
          ) : operations.healthVerdict === 'unconfigured_or_empty' ? (
            <Info size={18} className={`${styles.noticeIcon} ${styles.noticeIconBlue}`} />
          ) : (
            <Activity size={18} className={styles.noticeIcon} />
          )}
          <div>
            <p className={styles.noticeTitle}>{verdictTitle}</p>
            <p className={styles.noticeBody}>{operations.healthVerdictDetail}</p>
          </div>
        </div>

        {onOpenIngestionMonitoring && (
          <button
            type="button"
            className={styles.primaryCta}
            onClick={onOpenIngestionMonitoring}
          >
            Open Ingestion & Workers
            <ArrowUpRight size={15} />
          </button>
        )}
      </div>

      {/* Source Freshness */}
      <div className={styles.surfaceCard}>
        <div className={styles.cardHeader}>
          <div className={styles.cardTitleGroup}>
            <h3 className={styles.cardTitle}>Official source freshness</h3>
            <p className={styles.cardSubtitle}>
              Authoritative durable source registry status ({operations.sources.availability}).
            </p>
          </div>
        </div>

        <div className={styles.kpiStripFive}>
          <MetricKpiCard
            label="Registered sources"
            value={formatMetricNumber(operations.sources.totalRegistered)}
            subtext={`Pending review: ${formatMetricNumber(operations.sources.pendingPermissionReviewCount ?? 0)} · Inactive: ${formatMetricNumber(operations.sources.pausedOrDisabledCount)}`}
          />
          <MetricKpiCard
            label="Active sources"
            value={formatMetricNumber(operations.sources.activeCount)}
            subtext={
              (operations.sources.awaitingFirstRunCount ?? 0) > 0
                ? `${formatMetricNumber(operations.sources.awaitingFirstRunCount)} awaiting first run`
                : 'Approved and enabled for sync'
            }
            accent="iris"
          />
          <MetricKpiCard
            label="Fresh active sources"
            value={formatMetricNumber(operations.sources.freshCount)}
            subtext="Active sources synced within SLA"
            accent="blue"
          />
          <MetricKpiCard
            label="Stale active sources"
            value={formatMetricNumber(operations.sources.staleCount)}
            subtext="Active sources past sync window"
            accent={(operations.sources.staleCount ?? 0) > 0 ? 'coral' : undefined}
          />
          <MetricKpiCard
            label="Failing sources"
            value={formatMetricNumber(operations.sources.failingCount)}
            subtext="Consecutive failures or backoff"
            accent={(operations.sources.failingCount ?? 0) > 0 ? 'coral' : undefined}
          />
        </div>
      </div>

      {/* Ingestion Outcomes */}
      <div className={styles.surfaceCard}>
        <div className={styles.cardHeader}>
          <div className={styles.cardTitleGroup}>
            <h3 className={styles.cardTitle}>Durable ingestion outcomes</h3>
            <p className={styles.cardSubtitle}>
              {operations.ingestion.runsInWindow === 0
                ? 'No ingestion runs yet in selected window.'
                : `Recorded runs in selected window (${operations.ingestion.availability}).`}
            </p>
          </div>
        </div>

        <div className={styles.kpiStripFive}>
          <MetricKpiCard
            label="Runs in window"
            value={formatMetricNumber(operations.ingestion.runsInWindow)}
            subtext={
              operations.ingestion.runsInWindow === 0
                ? 'No ingestion runs yet'
                : `Runs with failures: ${formatMetricNumber(operations.ingestion.runsWithFailures)}`
            }
            accent={(operations.ingestion.runsWithFailures ?? 0) > 0 ? 'coral' : 'iris'}
          />
          <MetricKpiCard
            label="Records discovered"
            value={formatMetricNumber(operations.ingestion.totalDiscovered)}
            subtext="Extracted across evaluated sources"
            accent="blue"
          />
          <MetricKpiCard
            label="Records staged"
            value={formatMetricNumber(operations.ingestion.totalStaged)}
            subtext="Queued for moderation review"
            accent="iris"
          />
          <MetricKpiCard
            label="Records rejected"
            value={formatMetricNumber(operations.ingestion.totalRejected)}
            subtext="Failed schema or policy checks"
            accent={(operations.ingestion.totalRejected ?? 0) > 0 ? 'coral' : undefined}
          />
          <MetricKpiCard
            label="Unchanged records"
            value={formatMetricNumber(operations.ingestion.totalUnchanged)}
            subtext="Matched existing fingerprint"
          />
        </div>

        <IngestionOutcomeChart runs={operations.ingestion.recentRuns} />
      </div>

      {/* Worker Health & Moderation Activity */}
      <div className={styles.sectionGridTwo}>
        <div className={styles.surfaceCard}>
          <div className={styles.cardHeader}>
            <div className={styles.cardTitleGroup}>
              <h3 className={styles.cardTitle}>Worker execution & dead-letter backlog</h3>
              <p className={styles.cardSubtitle}>
                Summary view only. Manage dead-letter recovery and retries in Ingestion & Workers.
              </p>
            </div>
            {onOpenIngestionMonitoring && (
              <button
                type="button"
                className={styles.secondaryCta}
                onClick={onOpenIngestionMonitoring}
              >
                Manage workers
                <ArrowUpRight size={14} />
              </button>
            )}
          </div>

          <div className={styles.sectionGridThree}>
            <MetricKpiCard
              label="Worker runs"
              value={formatMetricNumber(operations.workers.runsInWindow)}
              subtext={`Failed: ${formatMetricNumber(operations.workers.failedRuns)}`}
              accent={(operations.workers.failedRuns ?? 0) > 0 ? 'coral' : 'iris'}
            />
            <MetricKpiCard
              label="Retry backlog"
              value={formatMetricNumber(operations.workers.retryBacklogCount)}
              subtext={`Checkpoints: ${formatMetricNumber(operations.workers.checkpointsRecorded)}`}
              accent={(operations.workers.retryBacklogCount ?? 0) > 0 ? 'coral' : 'blue'}
            />
            <MetricKpiCard
              label="Active dead letters"
              value={formatMetricNumber(operations.workers.activeDeadLetters)}
              subtext={`Exhausted: ${formatMetricNumber(operations.workers.exhaustedDeadLetters)}`}
              accent={(operations.workers.activeDeadLetters ?? 0) > 0 ? 'coral' : undefined}
            />
          </div>
        </div>

        <div className={styles.surfaceCard}>
          <div className={styles.cardHeader}>
            <div className={styles.cardTitleGroup}>
              <h3 className={styles.cardTitle}>Moderation activity in window</h3>
              <p className={styles.cardSubtitle}>
                Recorded moderation decisions from administrative audit history (
                {operations.moderationActivity.availability}).
              </p>
            </div>
            {onOpenModeration && (
              <button type="button" className={styles.secondaryCta} onClick={onOpenModeration}>
                Open Moderation
                <ArrowUpRight size={14} />
              </button>
            )}
          </div>

          <div className={styles.sectionGridThree}>
            <MetricKpiCard
              label="Decisions recorded"
              value={formatMetricNumber(operations.moderationActivity.decisionsInWindow)}
              subtext={`Publications: ${formatMetricNumber(operations.moderationActivity.publicationsInWindow)}`}
              accent="iris"
            />
            <MetricKpiCard
              label="Approvals"
              value={formatMetricNumber(operations.moderationActivity.approvalsInWindow)}
              subtext={`Reports resolved: ${formatMetricNumber(operations.moderationActivity.reportsResolvedInWindow)}`}
              accent="blue"
            />
            <MetricKpiCard
              label="Rejections"
              value={formatMetricNumber(operations.moderationActivity.rejectionsInWindow)}
              subtext="Recorded rejections in window"
              accent={(operations.moderationActivity.rejectionsInWindow ?? 0) > 0 ? 'coral' : undefined}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 4. ADMINISTRATIVE AUDIT STUDIO PANEL
 * ========================================================================== */

export interface AuditFilterState {
  q: string;
  actor: string;
  dateFrom: string;
  dateTo: string;
  entityType: string;
  actionFamily: string;
  outcome: string;
  securityOnly: boolean;
}

export function AuditStudioPanel({
  data,
  loading,
  error,
  isOffline = false,
  isPermissionDenied = false,
  onRetry,
  filters,
  onFiltersChange,
  onResetFilters,
  onPageChange,
  onExport,
  exportingFormat,
  lastExportScope,
}: {
  data: AuditLogsApiResponse | null;
  loading: boolean;
  error: string | null;
  isOffline?: boolean;
  isPermissionDenied?: boolean;
  onRetry?: () => void;
  filters: AuditFilterState;
  onFiltersChange: (next: Partial<AuditFilterState>) => void;
  onResetFilters: () => void;
  onPageChange: (nextOffset: number) => void;
  onExport: (format: 'csv' | 'json') => void;
  exportingFormat: 'csv' | 'json' | null;
  lastExportScope: AuditExportScope | null;
}) {
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);

  const events = data?.events || [];
  const selectedEvent: AuthoritativeAuditRecord | null =
    events.find((e) => e.id === selectedEventId) || events[0] || null;

  const hasActiveFilters = Boolean(
    filters.q ||
      filters.actor ||
      filters.dateFrom ||
      filters.dateTo ||
      filters.entityType !== 'all' ||
      filters.actionFamily !== 'all' ||
      filters.outcome !== 'all' ||
      filters.securityOnly
  );

  const outcomeToneClass = (outcome: AuditOutcomeCategory) => {
    if (outcome === 'denied' || outcome === 'revoked' || outcome === 'rejected') {
      return styles.statusCoral;
    }
    if (outcome === 'blocked' || outcome === 'flagged') {
      return styles.statusBlue;
    }
    return styles.statusIris;
  };

  return (
    <div className={styles.panelStack}>
      {/* Append-Only Policy Notice */}
      <div className={styles.noticeBanner}>
        <div className={styles.noticeLead}>
          <ShieldCheck size={18} className={styles.noticeIcon} />
          <div>
            <p className={styles.noticeTitle}>
              Append-only administrative audit timeline (application level)
            </p>
            <p className={styles.noticeBody}>
              This workspace provides read-only inspection of recorded administrative, role,
              security, and organization governance events. Audit entries cannot be edited or
              deleted through the EligibleIQ application, though privileged cloud infrastructure
              administrators retain platform-level governance controls.
            </p>
          </div>
        </div>
        {data && (
          <span className={`${styles.statusText} ${styles.statusIris}`}>
            <Database size={14} />
            {formatMetricNumber(data.pagination.boundedWindowTotal)} bounded events loaded
          </span>
        )}
      </div>

      {/* Filter & Export Toolbar */}
      <div className={styles.surfaceCard}>
        <div className={styles.auditFilterBar}>
          <div className={styles.fieldGroup}>
            <label htmlFor="audit-search-input" className={styles.fieldLabel}>
              Search event ID, target, action, or reason
            </label>
            <input
              id="audit-search-input"
              type="search"
              className={styles.textInput}
              placeholder="Search event ID, opportunity, role, reason..."
              value={filters.q}
              onChange={(e) => onFiltersChange({ q: e.target.value })}
            />
          </div>

          <div className={styles.fieldGroup}>
            <label htmlFor="audit-actor-input" className={styles.fieldLabel}>
              Actor email, UID, or role
            </label>
            <input
              id="audit-actor-input"
              type="text"
              className={styles.textInput}
              placeholder="admin@domain.org"
              value={filters.actor}
              onChange={(e) => onFiltersChange({ actor: e.target.value })}
            />
          </div>

          <div className={styles.fieldGroup}>
            <label htmlFor="audit-date-from" className={styles.fieldLabel}>
              From date (UTC)
            </label>
            <input
              id="audit-date-from"
              type="date"
              className={styles.textInput}
              value={filters.dateFrom}
              onChange={(e) => onFiltersChange({ dateFrom: e.target.value })}
            />
          </div>

          <div className={styles.fieldGroup}>
            <label htmlFor="audit-date-to" className={styles.fieldLabel}>
              To date (UTC)
            </label>
            <input
              id="audit-date-to"
              type="date"
              className={styles.textInput}
              value={filters.dateTo}
              onChange={(e) => onFiltersChange({ dateTo: e.target.value })}
            />
          </div>
        </div>

        <div className={styles.auditFilterRowTwo}>
          <div className={styles.fieldGroup}>
            <label htmlFor="audit-entity-select" className={styles.fieldLabel}>
              Entity type
            </label>
            <select
              id="audit-entity-select"
              className={styles.selectInput}
              value={filters.entityType}
              onChange={(e) => onFiltersChange({ entityType: e.target.value })}
            >
              {AUDIT_ENTITY_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.fieldGroup}>
            <label htmlFor="audit-family-select" className={styles.fieldLabel}>
              Action family
            </label>
            <select
              id="audit-family-select"
              className={styles.selectInput}
              value={filters.actionFamily}
              onChange={(e) => onFiltersChange({ actionFamily: e.target.value })}
            >
              <option value="all">All action families</option>
              {(Object.keys(AUDIT_ACTION_FAMILY_LABELS) as AuditActionFamily[]).map((fam) => (
                <option key={fam} value={fam}>
                  {AUDIT_ACTION_FAMILY_LABELS[fam]}
                  {data ? ` (${formatMetricNumber(data.summary.familyCounts[fam] ?? 0)})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.fieldGroup}>
            <label htmlFor="audit-outcome-select" className={styles.fieldLabel}>
              Outcome
            </label>
            <select
              id="audit-outcome-select"
              className={styles.selectInput}
              value={filters.outcome}
              onChange={(e) => onFiltersChange({ outcome: e.target.value })}
            >
              <option value="all">All outcomes</option>
              {(Object.keys(AUDIT_OUTCOME_LABELS) as AuditOutcomeCategory[]).map((oc) => (
                <option key={oc} value={oc}>
                  {AUDIT_OUTCOME_LABELS[oc]}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.fieldGroup}>
            <span className={styles.fieldLabel}>Filter controls</span>
            <button
              type="button"
              className={styles.secondaryCta}
              disabled={!hasActiveFilters}
              onClick={onResetFilters}
            >
              Reset filters
            </button>
          </div>
        </div>

        <div className={styles.auditToolbarFooter}>
          <label className={styles.securityToggle}>
            <input
              type="checkbox"
              checked={filters.securityOnly}
              onChange={(e) => onFiltersChange({ securityOnly: e.target.checked })}
            />
            <ShieldAlert size={15} />
            <span>
              Security & access events only
              {data ? ` (${formatMetricNumber(data.summary.securityEventCount)} recorded)` : ''}
            </span>
          </label>

          <div className={styles.exportActions}>
            {data?.capabilities.canExportAuditLogs ? (
              <>
                <button
                  type="button"
                  className={styles.secondaryCta}
                  disabled={exportingFormat !== null || loading}
                  onClick={() => onExport('csv')}
                >
                  <FileSpreadsheet size={15} />
                  {exportingFormat === 'csv' ? 'Preparing CSV...' : 'Export minimized CSV'}
                </button>
                <button
                  type="button"
                  className={styles.secondaryCta}
                  disabled={exportingFormat !== null || loading}
                  onClick={() => onExport('json')}
                >
                  <FileJson size={15} />
                  {exportingFormat === 'json' ? 'Preparing JSON...' : 'Export minimized JSON'}
                </button>
              </>
            ) : (
              <span className={`${styles.statusText} ${styles.statusMuted}`}>
                <Lock size={14} />
                Audit export requires both audit log and analytics permissions
              </span>
            )}
          </div>
        </div>

        {lastExportScope && (
          <div className={`${styles.noticeBanner} ${styles.noticeBannerBlue}`}>
            <div className={styles.noticeLead}>
              <Download size={16} className={`${styles.noticeIcon} ${styles.noticeIconBlue}`} />
              <div>
                <p className={styles.noticeTitle}>
                  Minimized export generated ({formatMetricNumber(lastExportScope.recordsIncluded)}{' '}
                  of {formatMetricNumber(lastExportScope.boundedTotalMatched)} matched, cap{' '}
                  {formatMetricNumber(lastExportScope.exportCap)})
                </p>
                <p className={styles.noticeBody}>
                  Exported at {formatAuditTimestamp(lastExportScope.exportedAt)} by{' '}
                  {lastExportScope.exportedByEmail} ({lastExportScope.exportedByRole}).{' '}
                  {lastExportScope.dataMinimizationApplied}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Availability warning if any backing collection failed */}
      {data &&
        (!data.availability.adminAuditLogs ||
          !data.availability.roleRegistryAudit ||
          !data.availability.organizationAuditEvents) && (
          <div className={`${styles.noticeBanner} ${styles.noticeBannerCoral}`}>
            <div className={styles.noticeLead}>
              <AlertTriangle size={17} className={`${styles.noticeIcon} ${styles.noticeIconCoral}`} />
              <div>
                <p className={styles.noticeTitle}>Partial audit source availability</p>
                <p className={styles.noticeBody}>
                  One or more backing audit collections were unavailable for this read (Admin audit
                  log: {data.availability.adminAuditLogs ? 'available' : 'unavailable'}, Role
                  registry: {data.availability.roleRegistryAudit ? 'available' : 'unavailable'},
                  Organization audit log:{' '}
                  {data.availability.organizationAuditEvents ? 'available' : 'unavailable'}).
                </p>
              </div>
            </div>
          </div>
        )}

      {error && data && (
        <div className={`${styles.noticeBanner} ${styles.noticeBannerCoral}`} role="alert">
          <div className={styles.noticeLead}>
            <AlertTriangle size={17} className={`${styles.noticeIcon} ${styles.noticeIconCoral}`} />
            <div>
              <p className={styles.noticeTitle}>Audit action notice</p>
              <p className={styles.noticeBody}>
                {sanitizeUserFacingError(error, 'Unable to load updated audit records.')}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Timeline + Sticky Inspector */}
      {loading && !data ? (
        <ExperienceState
          kind="loading"
          variant="section"
          skeleton="list"
          skeletonCount={3}
          title="Loading administrative audit timeline..."
          description="Retrieving bounded governance, role, and security audit records."
        />
      ) : error && !data ? (
        <ExperienceState
          kind={isPermissionDenied ? 'permission-denied' : isOffline ? 'offline' : 'unavailable'}
          variant="section"
          title={
            isPermissionDenied
              ? 'Audit log permission denied'
              : isOffline
                ? 'You appear to be offline'
                : 'Unable to load audit records'
          }
          description={
            isOffline
              ? 'Reconnect to load authoritative audit logs.'
              : sanitizeUserFacingError(error, 'Unable to load authoritative audit logs.')
          }
          onRetry={isPermissionDenied ? undefined : onRetry}
        />
      ) : events.length === 0 ? (
        <ExperienceState
          kind={hasActiveFilters ? 'no-search-results' : 'empty'}
          variant="section"
          title={
            hasActiveFilters
              ? 'No matching audit events in this bounded window'
              : 'No audit events recorded yet'
          }
          description={
            filters.securityOnly
              ? 'No recorded security or access-governance events match your active filters. EligibleIQ never invents synthetic historical security events.'
              : hasActiveFilters
                ? 'Adjust your date range, actor query, or category filters to inspect other recorded events.'
                : 'Administrative, moderation, and role governance decisions will appear here once recorded.'
          }
          onSecondaryAction={hasActiveFilters ? onResetFilters : undefined}
          secondaryActionLabel={hasActiveFilters ? 'Reset filters' : undefined}
        />
      ) : (
        <div className={styles.auditSplit}>
          <div className={styles.auditTimelineList}>
            {events.map((ev) => {
              const isSelected = selectedEvent?.id === ev.id;
              return (
                <button
                  key={ev.id}
                  type="button"
                  className={`${styles.auditRowButton} ${isSelected ? styles.auditRowSelected : ''}`}
                  onClick={() => setSelectedEventId(ev.id)}
                >
                  <div className={styles.auditRowMain}>
                    <div className={styles.auditRowAction}>
                      <span>{formatAuditActionLabel(ev.action)}</span>
                      {ev.isSecurityEvent && (
                        <span className={`${styles.statusText} ${styles.statusCoral}`}>
                          Security
                        </span>
                      )}
                    </div>
                    <div className={styles.auditRowTarget}>
                      {ev.targetLabel} ({ev.targetEntityType})
                    </div>
                    <div className={styles.auditRowMeta}>
                      <span>{ev.actorEmail || ev.actorUid}</span>
                      <span>{ev.actorRole}</span>
                      <span>{AUDIT_ACTION_FAMILY_LABELS[ev.actionFamily]}</span>
                    </div>
                  </div>

                  <div className={styles.auditRowRight}>
                    <span className={`${styles.statusText} ${outcomeToneClass(ev.outcome)}`}>
                      {AUDIT_OUTCOME_LABELS[ev.outcome]}
                    </span>
                    <span className={styles.metricSubtext}>
                      {formatAuditTimestamp(ev.timestamp)}
                    </span>
                  </div>
                </button>
              );
            })}

            {data && (
              <div className={styles.paginationBar}>
                <span>
                  Showing {formatMetricNumber(data.pagination.offset + 1)} to{' '}
                  {formatMetricNumber(data.pagination.offset + events.length)} of{' '}
                  {formatMetricNumber(data.pagination.boundedTotalMatched)} matched
                  {data.pagination.possiblyTruncated
                    ? ` (bounded server scan caps: ${data.pagination.scanCaps.adminAuditLogs} admin / ${data.pagination.scanCaps.organizationAuditEvents} org)`
                    : ''}
                </span>
                <div className={styles.paginationButtons}>
                  <button
                    type="button"
                    className={styles.secondaryCta}
                    disabled={data.pagination.offset <= 0 || loading}
                    onClick={() =>
                      onPageChange(Math.max(0, data.pagination.offset - data.pagination.pageSize))
                    }
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryCta}
                    disabled={!data.pagination.hasMore || loading}
                    onClick={() =>
                      data.pagination.nextOffset !== null &&
                      onPageChange(data.pagination.nextOffset)
                    }
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>

          {selectedEvent && (
            <aside className={styles.auditInspector} aria-label="Selected audit event details">
              <div className={styles.cardTitleGroup}>
                <span className={styles.eyebrow}>
                  {AUDIT_ACTION_FAMILY_LABELS[selectedEvent.actionFamily]}
                </span>
                <h3 className={styles.cardTitle}>
                  {formatAuditActionLabel(selectedEvent.action)}
                </h3>
                <p className={styles.cardSubtitle}>
                  {formatAuditTimestamp(selectedEvent.timestamp)}
                </p>
              </div>

              <div className={styles.inspectorSection}>
                <div className={styles.inspectorGrid}>
                  <span className={styles.inspectorKey}>Event ID</span>
                  <span className={`${styles.inspectorVal} ${styles.monoText}`}>
                    {selectedEvent.id}
                  </span>

                  <span className={styles.inspectorKey}>Outcome</span>
                  <span className={`${styles.statusText} ${outcomeToneClass(selectedEvent.outcome)}`}>
                    {AUDIT_OUTCOME_LABELS[selectedEvent.outcome]}
                  </span>

                  <span className={styles.inspectorKey}>Actor</span>
                  <span className={styles.inspectorVal}>
                    {selectedEvent.actorEmail || NOT_AVAILABLE_LABEL}
                  </span>

                  <span className={styles.inspectorKey}>Actor UID</span>
                  <span className={`${styles.inspectorVal} ${styles.monoText}`}>
                    {selectedEvent.actorUid || NOT_AVAILABLE_LABEL}
                  </span>

                  <span className={styles.inspectorKey}>Actor role</span>
                  <span className={styles.inspectorVal}>{selectedEvent.actorRole}</span>

                  <span className={styles.inspectorKey}>Target</span>
                  <span className={styles.inspectorVal}>
                    {selectedEvent.targetLabel} ({selectedEvent.targetEntityType})
                  </span>

                  <span className={styles.inspectorKey}>Target ID</span>
                  <span className={`${styles.inspectorVal} ${styles.monoText}`}>
                    {selectedEvent.targetEntityId || NOT_AVAILABLE_LABEL}
                  </span>

                  <span className={styles.inspectorKey}>Source log</span>
                  <span className={styles.inspectorVal}>
                    {AUDIT_SOURCE_COLLECTION_LABELS[selectedEvent.sourceCollection]}
                  </span>
                </div>
              </div>

              <div className={styles.inspectorSection}>
                <span className={styles.fieldLabel}>Recorded state transition</span>
                <div className={styles.stateDiffBox}>
                  <div className={styles.stateCard}>
                    <span className={styles.stateCardLabel}>Previous state</span>
                    <span className={styles.stateCardValue}>
                      {selectedEvent.previousState || 'Not recorded'}
                    </span>
                  </div>
                  <div className={styles.stateCard}>
                    <span className={styles.stateCardLabel}>New state</span>
                    <span className={styles.stateCardValue}>
                      {selectedEvent.newState || 'Not recorded'}
                    </span>
                  </div>
                </div>
              </div>

              <div className={styles.inspectorSection}>
                <span className={styles.fieldLabel}>Recorded reason / context</span>
                <p className={styles.noticeBody}>
                  {selectedEvent.reason || 'No explicit reason text recorded for this event.'}
                </p>
              </div>
            </aside>
          )}
        </div>
      )}
    </div>
  );
}
