'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  Search,
} from 'lucide-react';
import {
  type AdminActorIdentity,
  type AdminAuditEvent,
} from '@/lib/admin/admin-engine';
import {
  buildUnifiedModerationInbox,
  computeModerationInboxCounts,
  filterAndSortModerationInbox,
  type ModerationInboxFilters,
  type ModerationQueueKind,
  type ModerationSeverity,
} from '@/lib/admin/moderation-hub';
import type {
  DurableIngestionStagingItem,
  DurableRawRecordDocument,
} from '@/lib/ingestion/durable-firestore-store';
import type { PersistedVerificationAssessment } from '@/lib/ingestion/evidence-verification';
import type { BulkReviewReport } from '@/lib/catalogue/bulk-import-and-review';
import type { IssueReportRecord, OpportunityRecord } from '@/lib/opportunities-data';
import type {
  AdminOrgVerificationDecision,
  OrganizationAccount,
  OrganizationCampaignRecord,
  OrganizationOpportunitySubmission,
} from '@/lib/organizations/organization-engine';
import {
  ModerationHubHeroArtwork,
  ModerationQueueTypeArtwork,
} from './AdminD06Artwork';
import AdminModerationOpportunityReview from './AdminModerationOpportunityReview';
import {
  AdminModerationCampaignInspector,
  AdminModerationOrganizationInspector,
  AdminModerationReportInspector,
  AdminModerationStagingInspector,
} from './AdminModerationEntityInspectors';
import ExperienceState, {
  RefreshFreshnessBar,
  sanitizeUserFacingError,
} from './ExperienceState';
import styles from './AdminD06ModerationHub.module.css';

interface InboxPayload {
  opportunities: OpportunityRecord[];
  stagingItems: DurableIngestionStagingItem[];
  rawRecords: DurableRawRecordDocument[];
  evidenceAssessmentByStagingId?: Record<string, PersistedVerificationAssessment>;
  organizations: OrganizationAccount[];
  submissions: OrganizationOpportunitySubmission[];
  campaigns: OrganizationCampaignRecord[];
  reports: IssueReportRecord[];
  auditLogs: AdminAuditEvent[];
  reviewReport?: BulkReviewReport | null;
  availability: {
    opportunities: boolean;
    staging: boolean;
    organizations: boolean;
    campaigns: boolean;
    reports: boolean;
    auditLogs: boolean;
  };
}

interface AdminModerationHubWorkspaceProps {
  actor: AdminActorIdentity;
  getToken: () => Promise<string>;
  initialQueueKind?: ModerationQueueKind | 'all';
  initialOpportunityId?: string | null;
  preventSelfApproval: boolean;
  onRefreshParentOverview?: () => void;
}

const QUEUE_TABS: Array<{ id: ModerationQueueKind | 'all'; label: string }> = [
  { id: 'all', label: 'All Queues' },
  { id: 'opportunity', label: 'Opportunities' },
  { id: 'staging', label: 'Ingestion Staging' },
  { id: 'organization', label: 'Organizations' },
  { id: 'campaign', label: 'Campaigns' },
  { id: 'report', label: 'Student Reports' },
];

export default function AdminModerationHubWorkspace({
  actor,
  getToken,
  initialQueueKind = 'all',
  initialOpportunityId = null,
  preventSelfApproval,
  onRefreshParentOverview,
}: AdminModerationHubWorkspaceProps) {
  const [data, setData] = useState<InboxPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );
  const [feedbackBanner, setFeedbackBanner] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);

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

  const [filters, setFilters] = useState<ModerationInboxFilters>({
    query: '',
    kind: initialQueueKind,
    severity: 'all',
    scope: 'actionable',
    sort: 'priority_desc',
  });

  const [selectedKey, setSelectedKey] = useState<string | null>(
    initialOpportunityId ? `opportunity:${initialOpportunityId}` : null
  );

  const loadInbox = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const token = await getToken();
      const res = await fetch('/api/v1/admin/moderation?include=inbox', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        cache: 'no-store',
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json?.data?.inbox) {
        throw new Error(
          json?.error?.message || 'Unable to load authoritative moderation queues.'
        );
      }
      setData(json.data.inbox as InboxPayload);
      setLastSyncedAt(new Date().toISOString());
    } catch (err) {
      setLoadError(
        sanitizeUserFacingError(
          err instanceof Error ? err.message : null,
          'Unable to load authoritative moderation queues.'
        )
      );
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  const [exportingFormat, setExportingFormat] = useState<'csv' | 'json' | null>(null);

  const handleExportReview = useCallback(
    async (format: 'csv' | 'json') => {
      if (exportingFormat) return;
      setExportingFormat(format);
      setFeedbackBanner(null);
      try {
        const token = await getToken();
        const res = await fetch(`/api/v1/admin/moderation?export=${format}`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          cache: 'no-store',
        });
        if (!res.ok) {
          throw new Error(`Unable to export ${format.toUpperCase()} candidate review report.`);
        }
        const blob = await res.blob();
        const objectUrl = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download =
          format === 'csv'
            ? 'eligibleiq-moderation-review.csv'
            : 'eligibleiq-moderation-review.json';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(objectUrl);
        setFeedbackBanner({
          kind: 'success',
          message: `Downloaded candidate review export (${format.toUpperCase()}).`,
        });
      } catch (err) {
        setFeedbackBanner({
          kind: 'error',
          message: sanitizeUserFacingError(
            err instanceof Error ? err.message : null,
            `Unable to export ${format.toUpperCase()} candidate review report.`
          ),
        });
      } finally {
        setExportingFormat(null);
      }
    },
    [exportingFormat, getToken]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadInbox(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadInbox]);

  const allInboxItems = useMemo(() => {
    if (!data) return [];
    return buildUnifiedModerationInbox({
      opportunities: data.opportunities,
      stagingItems: data.stagingItems,
      organizations: data.organizations,
      submissions: data.submissions,
      campaigns: data.campaigns,
      reports: data.reports,
    });
  }, [data]);

  const counts = useMemo(() => computeModerationInboxCounts(allInboxItems), [allInboxItems]);

  const filteredItems = useMemo(
    () => filterAndSortModerationInbox(allInboxItems, filters),
    [allInboxItems, filters]
  );

  // Keep active selection coherent with the currently visible inbox list
  const effectiveSelectedItem = useMemo(() => {
    if (selectedKey) {
      const exact = filteredItems.find((item) => item.key === selectedKey);
      if (exact) return exact;
      const inAll = allInboxItems.find((item) => item.key === selectedKey);
      if (inAll && filters.scope === 'all') return inAll;
    }
    return filteredItems[0] || null;
  }, [selectedKey, filteredItems, allInboxItems, filters.scope]);

  const unavailableDomains = useMemo(() => {
    if (!data?.availability) return [];
    const labels: Array<[keyof InboxPayload['availability'], string]> = [
      ['opportunities', 'Opportunities'],
      ['staging', 'Ingestion Staging'],
      ['organizations', 'Organizations'],
      ['campaigns', 'Campaigns'],
      ['reports', 'Student Reports'],
      ['auditLogs', 'Audit Logs'],
    ];
    return labels
      .filter(([key]) => !data.availability[key])
      .map(([, label]) => label);
  }, [data]);

  const postModerationAction = async (
    endpoint: '/api/v1/admin/moderation' | '/api/v1/admin/ingestion',
    payload: Record<string, unknown>,
    successMessage: string
  ) => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setFeedbackBanner(null);
    try {
      const token = await getToken();
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error?.message || 'We couldn’t confirm your changes. Refresh the queue and check the current status before trying again.');
      }
      setFeedbackBanner({ kind: 'success', message: successMessage });
      await loadInbox();
      onRefreshParentOverview?.();
    } catch (err) {
      setFeedbackBanner({
        kind: 'error',
        message: sanitizeUserFacingError(
          err instanceof Error ? err.message : null,
          'Moderation action could not be saved.'
        ),
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpportunityDecision = async (params: {
    opportunityId: string;
    decision: 'approve' | 'approve_and_publish' | 'request_changes' | 'reject' | 'archive';
    reason: string;
    reviewNotes: string;
    verificationStatus: OpportunityRecord['verificationStatus'];
    verificationMethod: string;
  }) => {
    await postModerationAction(
      '/api/v1/admin/moderation',
      {
        action: 'moderate_opportunity_review',
        ...params,
        preventSelfApproval,
      },
      `Opportunity decision "${params.decision.replace(/_/g, ' ')}" recorded and audited.`
    );
  };

  const handleStagingDecision = async (params: {
    stagingId: string;
    decision: 'approve_and_publish' | 'reject';
    reason: string;
    verificationStatus: OpportunityRecord['verificationStatus'];
    verificationMethod: string;
    verificationNotes: string;
  }) => {
    await postModerationAction(
      '/api/v1/admin/ingestion',
      {
        action: 'review_durable_staging_item',
        ...params,
      },
      params.decision === 'approve_and_publish'
        ? 'Staged ingestion record verified and published.'
        : 'Staged ingestion record rejected and logged.'
    );
  };

  const handleOrganizationDecision = async (params: {
    organizationId: string;
    decision: AdminOrgVerificationDecision;
    reason: string;
    internalReviewerNotes: string;
  }) => {
    await postModerationAction(
      '/api/v1/admin/moderation',
      {
        action: 'moderate_organization_verification',
        ...params,
      },
      `Organization verification updated (${params.decision.replace(/_/g, ' ')}).`
    );
  };

  const handleCampaignDecision = async (params: {
    campaignId: string;
    decision: 'approve_and_publish' | 'request_changes' | 'pause' | 'reject' | 'archive';
    reason: string;
  }) => {
    await postModerationAction(
      '/api/v1/admin/moderation',
      {
        action: 'moderate_campaign',
        ...params,
      },
      `Campaign moderation updated (${params.decision.replace(/_/g, ' ')}).`
    );
  };

  const handleResolveReport = async (params: {
    reportId: string;
    resolution: 'resolved' | 'dismissed';
    reason: string;
  }) => {
    await postModerationAction(
      '/api/v1/admin/moderation',
      {
        action: 'resolve_student_report',
        ...params,
      },
      `Student report marked as ${params.resolution}.`
    );
  };

  const handleOpenOpportunityFromReport = (opportunityId: string) => {
    setFilters((prev) => ({
      ...prev,
      kind: 'opportunity',
      scope: 'all',
    }));
    setSelectedKey(`opportunity:${opportunityId}`);
  };

  const severityClass = (severity: ModerationSeverity) => {
    if (severity === 'critical') return styles.sevCritical;
    if (severity === 'high') return styles.sevHigh;
    if (severity === 'medium') return styles.sevMedium;
    return styles.sevLow;
  };

  // Resolve detail entity for active selection
  const selectedOpportunity =
    effectiveSelectedItem?.kind === 'opportunity' && data
      ? data.opportunities.find((o) => o.id === effectiveSelectedItem.entityId) || null
      : null;

  const selectedOpportunitySubmission =
    selectedOpportunity && data
      ? data.submissions.find((s) => s.id === selectedOpportunity.id) || null
      : null;

  const selectedOpportunityRaw =
    selectedOpportunity && data
      ? data.rawRecords.find(
          (r) =>
            r.canonicalUrl === selectedOpportunity.officialUrl ||
            r.sourceUrl === selectedOpportunity.officialUrl
        ) || null
      : null;

  const selectedStaging =
    effectiveSelectedItem?.kind === 'staging' && data
      ? data.stagingItems.find((s) => s.id === effectiveSelectedItem.entityId) || null
      : null;

  const selectedStagingRaw =
    selectedStaging && data
      ? data.rawRecords.find(
          (r) => r.ingestionIdentityId === selectedStaging.ingestionIdentityId
        ) || null
      : null;

  const selectedOrg =
    effectiveSelectedItem?.kind === 'organization' && data
      ? data.organizations.find((o) => o.id === effectiveSelectedItem.entityId) || null
      : null;

  const selectedCampaign =
    effectiveSelectedItem?.kind === 'campaign' && data
      ? data.campaigns.find((c) => c.id === effectiveSelectedItem.entityId) || null
      : null;

  const selectedCampaignOrg =
    selectedCampaign && data
      ? data.organizations.find((o) => o.id === selectedCampaign.organizationId) || null
      : null;

  const selectedReport =
    effectiveSelectedItem?.kind === 'report' && data
      ? data.reports.find((r) => r.id === effectiveSelectedItem.entityId) || null
      : null;

  const selectedReportOpp =
    selectedReport && data
      ? data.opportunities.find((o) => o.id === selectedReport.opportunityId) || null
      : null;

  return (
    <div className={styles.hubRoot} data-testid="admin-moderation-hub">
      {/* Hero Banner */}
      <header className={styles.heroCard}>
        <div className={styles.heroCopy}>
          <span className={styles.kicker}>
            <span className={styles.kickerDot} aria-hidden="true" />
            Unified Evidence-First Governance
          </span>
          <h1 className={styles.heroTitle}>Moderation &amp; Verification Hub</h1>
          <p className={styles.heroLead}>
            Review opportunity submissions, durable ingestion proposals, organization identity
            checks, campaigns, and student issue reports in one authoritative workspace. Every
            publication requires verified evidence and writes an immutable audit trail.
          </p>
          <div className={styles.heroMetaRow}>
            <span>
              Actionable items: <strong>{data ? counts.totalActionable : '--'}</strong>
            </span>
            <span>
              Critical severity: <strong>{data ? counts.criticalCount : '--'}</strong>
            </span>
            <span>
              High priority: <strong>{data ? counts.highCount : '--'}</strong>
            </span>
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={loading}
              onClick={() => void loadInbox()}
            >
              <RefreshCw size={14} aria-hidden="true" />
              {loading ? 'Refreshing...' : 'Refresh queues'}
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={loading || exportingFormat !== null}
              onClick={() => void handleExportReview('csv')}
            >
              <Download size={14} aria-hidden="true" />
              {exportingFormat === 'csv' ? 'Exporting CSV...' : 'Export Review CSV'}
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={loading || exportingFormat !== null}
              onClick={() => void handleExportReview('json')}
            >
              <Download size={14} aria-hidden="true" />
              {exportingFormat === 'json' ? 'Exporting JSON...' : 'Export Review JSON'}
            </button>
          </div>
        </div>
        <div className={styles.heroArtworkWrap}>
          <ModerationHubHeroArtwork className={styles.heroArtwork} />
        </div>
      </header>

      {/* Feedback & Availability Banners */}
      {feedbackBanner && (
        <div
          className={
            feedbackBanner.kind === 'success' ? styles.calloutInfo : styles.calloutWarn
          }
          role="status"
        >
          {feedbackBanner.kind === 'success' ? (
            <CheckCircle2 size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
          )}
          <span>{feedbackBanner.message}</span>
        </div>
      )}

      {data && (
        <RefreshFreshnessBar
          isRefreshing={loading}
          isOffline={isOffline}
          errorMessage={loadError}
          lastUpdatedAt={lastSyncedAt}
          onRefresh={() => void loadInbox()}
          label="Moderation queues"
        />
      )}

      {unavailableDomains.length > 0 && (
        <div className={styles.calloutWarn} role="status">
          <AlertTriangle size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
          <span>
            Partial server availability: {unavailableDomains.join(', ')} could not be loaded in
            this refresh. Unavailable queues are never substituted with cached or fabricated items.
          </span>
        </div>
      )}

      {/* Queue Selector Tabs */}
      <nav className={styles.queueBar} aria-label="Moderation queues">
        <div
          className={styles.queueTabs}
          role="tablist"
          aria-label="Moderation queue filter tabs"
          onKeyDown={(e) => {
            const idx = QUEUE_TABS.findIndex((t) => t.id === filters.kind);
            if (idx < 0) return;
            let nextIdx: number | null = null;
            if (e.key === 'ArrowRight') nextIdx = (idx + 1) % QUEUE_TABS.length;
            else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + QUEUE_TABS.length) % QUEUE_TABS.length;
            else if (e.key === 'Home') nextIdx = 0;
            else if (e.key === 'End') nextIdx = QUEUE_TABS.length - 1;
            if (nextIdx === null) return;
            e.preventDefault();
            setFilters((prev) => ({ ...prev, kind: QUEUE_TABS[nextIdx!].id }));
            const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
            buttons[nextIdx]?.focus();
          }}
        >
          {QUEUE_TABS.map((tab) => {
            const active = filters.kind === tab.id;
            const count = !data
              ? '--'
              : tab.id === 'all'
                ? counts.totalActionable
                : counts.byKind[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                className={`${styles.queueTab} ${active ? styles.queueTabActive : ''}`}
                onClick={() => setFilters((prev) => ({ ...prev, kind: tab.id }))}
              >
                <span>{tab.label}</span>
                <span className={styles.queueCount}>{count}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Search, Severity, Scope & Sort Controls */}
      <section className={styles.filterRow} aria-label="Filter moderation inbox">
        <div className={styles.searchWrap}>
          <Search size={15} aria-hidden="true" className={styles.searchIcon} />
          <input
            type="search"
            aria-label="Search moderation inbox"
            className={`${styles.input} ${styles.searchInput}`}
            value={filters.query}
            onChange={(e) => setFilters((prev) => ({ ...prev, query: e.target.value }))}
            placeholder="Search by title, organization, ID, source, or reason..."
          />
        </div>

        <select
          aria-label="Filter by severity"
          className={styles.select}
          value={filters.severity}
          onChange={(e) =>
            setFilters((prev) => ({
              ...prev,
              severity: e.target.value as ModerationSeverity | 'all',
            }))
          }
        >
          <option value="all">All Severities</option>
          <option value="critical">Critical Only</option>
          <option value="high">High Priority</option>
          <option value="medium">Medium Priority</option>
          <option value="low">Low Priority</option>
        </select>

        <select
          aria-label="Filter by review scope"
          className={styles.select}
          value={filters.scope}
          onChange={(e) =>
            setFilters((prev) => ({
              ...prev,
              scope: e.target.value as ModerationInboxFilters['scope'],
            }))
          }
        >
          <option value="actionable">Actionable Queue</option>
          <option value="all">All Records</option>
          <option value="resolved">Reviewed / History</option>
        </select>

        <select
          aria-label="Sort inbox"
          className={styles.select}
          value={filters.sort}
          onChange={(e) =>
            setFilters((prev) => ({
              ...prev,
              sort: e.target.value as ModerationInboxFilters['sort'],
            }))
          }
        >
          <option value="priority_desc">Sort: Highest Priority</option>
          <option value="oldest_first">Sort: Oldest Waiting</option>
          <option value="newest_first">Sort: Most Recent</option>
        </select>
      </section>

      {/* Candidate Review & Staging Quality Overview Table */}
      {data?.reviewReport &&
        data.reviewReport.items.length > 0 &&
        (filters.kind === 'all' || filters.kind === 'staging' || filters.kind === 'opportunity') && (
          <section
            className={styles.reviewTablePanel}
            data-testid="moderation-candidate-review-table"
            aria-label="Candidate review and staging quality summary"
          >
            <div className={styles.panelHeader}>
              <div>
                <h2 className={styles.panelTitle}>
                  Candidate Review &amp; Staging Quality Queue ({data.reviewReport.totalPendingCandidates})
                </h2>
                <p className={styles.panelSub}>
                  Ready: <strong>{data.reviewReport.readyForApprovalCount}</strong> · Material Changes (
                  <code>chg_*</code>):{' '}
                  <strong>{data.reviewReport.materialChangeReviewCount}</strong> · Held / Needs Check:{' '}
                  <strong>{data.reviewReport.holdNeedsVerificationCount}</strong> · Closed / Duplicate:{' '}
                  <strong>
                    {data.reviewReport.rejectExpiredCount + data.reviewReport.rejectDuplicateCount}
                  </strong>
                </p>
              </div>
            </div>
            <div className={styles.reviewTableWrap}>
              <table className={styles.reviewTable}>
                <thead>
                  <tr>
                    <th>Candidate &amp; Proposal</th>
                    <th>Employer</th>
                    <th>Relevance &amp; Experience</th>
                    <th>Enrichment &amp; Availability</th>
                    <th>Changes / Blocking Reasons</th>
                    <th>Review Action</th>
                  </tr>
                </thead>
                <tbody>
                  {data.reviewReport.items.slice(0, 40).map((row) => {
                    const targetKey =
                      row.sourceKind === 'ingestion_staging'
                        ? `staging:${row.candidateId}`
                        : `opportunity:${row.candidateId}`;
                    const evidenceUrl = row.officialEvidenceLinks[0];
                    return (
                      <tr key={row.candidateId}>
                        <td>
                          <strong>{row.title}</strong>
                          <div className="text-[11px] opacity-80">
                            <code>{row.candidateId}</code> · {row.proposalKind.replace(/_/g, ' ')}
                            {row.targetOpportunityId ? ` -> ${row.targetOpportunityId}` : ''}
                          </div>
                        </td>
                        <td>
                          <div>{row.canonicalOrganization || row.organization}</div>
                          <div className="text-[11px] opacity-75">
                            {row.location} ({row.geographicEligibilityStatus})
                          </div>
                        </td>
                        <td>
                          <div>
                            {row.audienceRelevanceCategory} (
                            {Math.round((row.relevanceConfidence || 0) * 100)}%)
                          </div>
                          <div className="text-[11px] opacity-75">
                            Exp: {row.experienceRequirementStatus}
                            {row.eligibleDegrees.length > 0
                              ? ` · ${row.eligibleDegrees.join(', ')}`
                              : ''}
                          </div>
                        </td>
                        <td>
                          <div>{row.availabilityStatus}</div>
                          <div className="text-[11px] opacity-75">
                            Enrichment: {row.enrichmentStatus}
                          </div>
                        </td>
                        <td>
                          <div className="font-semibold">{row.reviewStatus.replace(/_/g, ' ')}</div>
                          <div className="text-[11px] opacity-85">
                            {row.materialChangeSummary ||
                              row.blockingReasons.slice(0, 2).join('; ') ||
                              row.reviewReasons.slice(0, 1).join('; ')}
                          </div>
                        </td>
                        <td>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              className={styles.ghostBtn}
                              onClick={() => {
                                setFilters((prev) => ({
                                  ...prev,
                                  kind:
                                    row.sourceKind === 'ingestion_staging'
                                      ? 'staging'
                                      : 'opportunity',
                                  scope: 'all',
                                }));
                                setSelectedKey(targetKey);
                              }}
                            >
                              Inspect
                            </button>
                            {evidenceUrl && (
                              <a
                                href={evidenceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={styles.ghostBtn}
                              >
                                Source
                                <ExternalLink size={12} aria-hidden="true" />
                              </a>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

      {/* Main Split Workbench */}
      {loading && !data ? (
        <ExperienceState
          kind="loading"
          variant="section"
          skeleton="list"
          skeletonCount={4}
          title="Loading authoritative moderation queues..."
          description="Fetching verified server records for opportunities, ingestion staging, organizations, campaigns, and student reports."
        />
      ) : loadError && !data ? (
        <ExperienceState
          kind={isOffline ? 'offline' : 'unavailable'}
          variant="section"
          title={
            isOffline
              ? 'You appear to be offline'
              : 'Moderation queues temporarily unavailable'
          }
          description={
            isOffline
              ? 'Reconnect to load authoritative moderation queues.'
              : loadError
          }
          onRetry={() => void loadInbox()}
        />
      ) : filteredItems.length === 0 ? (
        (() => {
          const hasSearchOrFilter =
            Boolean(filters.query.trim()) ||
            filters.severity !== 'all' ||
            filters.kind !== 'all';
          return (
            <ExperienceState
              kind={hasSearchOrFilter ? 'no-search-results' : 'empty'}
              variant="section"
              title={
                hasSearchOrFilter
                  ? 'No items match the current queue filters'
                  : filters.scope === 'actionable'
                    ? 'Actionable moderation queue is clear'
                    : 'No moderation records in this view'
              }
              description={
                hasSearchOrFilter
                  ? 'Try broadening your search query, switching queues, or selecting another severity level.'
                  : filters.scope === 'actionable'
                    ? 'All actionable items in this queue have been processed. Switch scope to "All Records" or "Reviewed / History" to audit past decisions.'
                    : 'No historical review records match the current scope.'
              }
              onSecondaryAction={
                hasSearchOrFilter
                  ? () =>
                      setFilters((prev) => ({
                        ...prev,
                        query: '',
                        kind: 'all',
                        severity: 'all',
                      }))
                  : filters.scope === 'actionable' && allInboxItems.length > 0
                    ? () => setFilters((prev) => ({ ...prev, scope: 'all' }))
                    : undefined
              }
              secondaryActionLabel={
                hasSearchOrFilter
                  ? 'Reset filters'
                  : filters.scope === 'actionable' && allInboxItems.length > 0
                    ? 'View all records'
                    : undefined
              }
            />
          );
        })()
      ) : (
        <div className={styles.workbench}>
          {/* Left Rail: Prioritized Inbox Cards */}
          <aside className={styles.inboxRail} aria-label="Prioritized review inbox">
            <div className={styles.inboxRailHeader}>
              <span>Prioritized Inbox</span>
              <span>{filteredItems.length} shown</span>
            </div>

            {filteredItems.map((item) => {
              const selected = effectiveSelectedItem?.key === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  className={`${styles.inboxCard} ${selected ? styles.inboxCardSelected : ''}`}
                  onClick={() => setSelectedKey(item.key)}
                >
                  <div className={styles.inboxCardTop}>
                    <ModerationQueueTypeArtwork
                      kind={item.kind}
                      className={styles.inboxGlyph}
                    />
                    <div className={styles.inboxText}>
                      <h3 className={styles.inboxTitle}>{item.title}</h3>
                      <p className={styles.inboxSubtitle}>{item.subtitle}</p>
                    </div>
                  </div>
                  <div className={styles.inboxMeta}>
                    <span className={severityClass(item.severity)}>
                      {item.severity.toUpperCase()} · {item.statusLabel}
                    </span>
                    <span>{item.reviewAgeLabel}</span>
                  </div>
                  <p className={styles.inboxReason}>
                    {item.attentionReasons.slice(0, 2).join(' · ')}
                  </p>
                </button>
              );
            })}
          </aside>

          {/* Right Stage: Active Entity Evidence Inspector */}
          <div className={styles.reviewStage}>
            {selectedOpportunity && data && (
              <AdminModerationOpportunityReview
                key={selectedOpportunity.id}
                actor={actor}
                opportunity={selectedOpportunity}
                allOpportunities={data.opportunities}
                auditLogs={data.auditLogs}
                linkedSubmission={selectedOpportunitySubmission}
                linkedRawRecord={selectedOpportunityRaw}
                preventSelfApproval={preventSelfApproval}
                isSubmitting={isSubmitting}
                onSubmitDecision={handleOpportunityDecision}
              />
            )}

            {selectedStaging && (
              <AdminModerationStagingInspector
                key={selectedStaging.id}
                actor={actor}
                item={selectedStaging}
                rawRecord={selectedStagingRaw}
                evidenceAssessment={
                  data?.evidenceAssessmentByStagingId?.[selectedStaging.id] ?? null
                }
                isSubmitting={isSubmitting}
                onSubmitDecision={handleStagingDecision}
              />
            )}

            {selectedOrg && data && (
              <AdminModerationOrganizationInspector
                key={selectedOrg.id}
                actor={actor}
                organization={selectedOrg}
                auditLogs={data.auditLogs}
                isSubmitting={isSubmitting}
                onSubmitDecision={handleOrganizationDecision}
              />
            )}

            {selectedCampaign && data && (
              <AdminModerationCampaignInspector
                key={selectedCampaign.id}
                actor={actor}
                campaign={selectedCampaign}
                parentOrganization={selectedCampaignOrg}
                allOpportunities={data.opportunities}
                isSubmitting={isSubmitting}
                onSubmitDecision={handleCampaignDecision}
              />
            )}

            {selectedReport && (
              <AdminModerationReportInspector
                key={selectedReport.id}
                actor={actor}
                report={selectedReport}
                linkedOpportunity={selectedReportOpp}
                isSubmitting={isSubmitting}
                onOpenOpportunityInInbox={handleOpenOpportunityFromReport}
                onResolveReport={handleResolveReport}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
