'use client';

import React, { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  ExternalLink,
  Eye,
  FileSearch,
  History,
  PlusCircle,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  OPPORTUNITY_CATEGORIES,
  type OpportunityCategory,
  type OpportunityRecord,
  type SourceCategory,
} from '@/lib/opportunities-data';
import {
  getCanonicalLifecycleStatus,
  hasAdminPermission,
  OPPORTUNITY_LIFECYCLE_LABELS,
  type AdminActorIdentity,
  type AdminAuditEvent,
  type ModerationReviewRecord,
  type OpportunityLifecycleStatus,
} from '@/lib/admin/admin-engine';
import {
  buildOpportunityReviewHistory,
  getVerificationStatusLabel,
  hasExplicitVerificationEvidence,
  type AdminCmsSortMode,
  type AdminCmsStatusFilter,
} from '@/lib/admin/opportunity-studio';
import { isSafePublicHttpUrl, VERIFIED_STATUSES } from '@/lib/catalogue/records';
import { analyzeCatalogueCoverage } from '@/lib/catalogue/coverage-audit';
import {
  AdminOpportunityStudioArtwork,
  OpportunityCategoryArtwork,
} from './AdminD06Artwork';
import ExperienceState, { sanitizeUserFacingError } from './ExperienceState';
import styles from './AdminD06OpportunityStudio.module.css';

const SOURCE_TYPE_OPTIONS: SourceCategory[] = [
  'Official source',
  'Authorized partner source',
  'Trusted third-party source',
  'Community submission',
];

export interface AdminOpportunityManagerProps {
  actor: AdminActorIdentity;
  opportunities: OpportunityRecord[];
  filteredOpportunities: OpportunityRecord[];
  paginatedOpportunities: OpportunityRecord[];
  auditLogs: AdminAuditEvent[];
  reviews: ModerationReviewRecord[];
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  statusFilter: AdminCmsStatusFilter;
  onStatusFilterChange: (value: AdminCmsStatusFilter) => void;
  categoryFilter: OpportunityCategory | 'All';
  onCategoryFilterChange: (value: OpportunityCategory | 'All') => void;
  sourceTypeFilter: SourceCategory | 'All';
  onSourceTypeFilterChange: (value: SourceCategory | 'All') => void;
  sortBy: AdminCmsSortMode;
  onSortByChange: (value: AdminCmsSortMode) => void;
  page: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
  selectedOppIds: string[];
  onToggleSelectOpp: (id: string) => void;
  onToggleSelectPage: (ids: string[], checked: boolean) => void;
  onClearSelection: () => void;
  preventSelfApproval: boolean;
  referenceTimeMs: number | null;
  onCreateNew: () => void;
  onDeleteOpportunity?: (opp: OpportunityRecord) => Promise<boolean>;
  onEditOpportunity: (opp: OpportunityRecord) => void;
  onPreviewOpportunity: (opp: OpportunityRecord) => void;
  onTransitionOpportunity: (
    opp: OpportunityRecord,
    nextStatus: OpportunityLifecycleStatus,
    reason?: string
  ) => Promise<void> | void;
  onBulkTransition: (
    targetStatus: 'published' | 'archived' | 'expired'
  ) => Promise<void> | void;
  onOpenModerationQueue: (oppId: string) => void;
  isLoading?: boolean;
  isOffline?: boolean;
  loadError?: string | null;
  onRetry?: () => void;
}

function getLifecycleToneClass(status: OpportunityLifecycleStatus): string {
  switch (status) {
    case 'published':
    case 'approved':
      return styles.statusTextPublished;
    case 'pending_review':
    case 'draft':
      return styles.statusTextReview;
    case 'rejected':
    case 'expired':
      return styles.statusTextAlert;
    case 'archived':
    default:
      return styles.statusTextMuted;
  }
}

function formatReadableTimestamp(value?: string): string {
  if (!value) return 'Not recorded';
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return value;
  return new Date(parsed).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function AdminOpportunityManager({
  actor,
  opportunities,
  filteredOpportunities,
  paginatedOpportunities,
  auditLogs,
  reviews,
  searchQuery,
  onSearchQueryChange,
  statusFilter,
  onStatusFilterChange,
  categoryFilter,
  onCategoryFilterChange,
  sourceTypeFilter,
  onSourceTypeFilterChange,
  sortBy,
  onSortByChange,
  page,
  pageSize,
  onPageChange,
  selectedOppIds,
  onToggleSelectOpp,
  onToggleSelectPage,
  onClearSelection,
  preventSelfApproval,
  referenceTimeMs,
  onCreateNew,
  onDeleteOpportunity,
  onEditOpportunity,
  onPreviewOpportunity,
  onTransitionOpportunity,
  onBulkTransition,
  onOpenModerationQueue,
  isLoading = false,
  isOffline = false,
  loadError = null,
  onRetry,
}: AdminOpportunityManagerProps) {
  const prefersReducedMotion = useReducedMotion();
  const [inspectedOppId, setInspectedOppId] = useState<string | null>(null);
  const [transitionReason, setTransitionReason] = useState('');
  const [busyOppId, setBusyOppId] = useState<string | null>(null);
  const [isBulkBusy, setIsBulkBusy] = useState(false);
  const [showCoverageAudit, setShowCoverageAudit] = useState(false);

  const canCreate = hasAdminPermission(actor.role, 'create_opportunity');
  const canEdit = hasAdminPermission(actor.role, 'edit_opportunity');
  const canPublish = hasAdminPermission(actor.role, 'publish_opportunity');
  const canModerate = hasAdminPermission(actor.role, 'approve_reject_opportunity');
  const canArchiveExpire = hasAdminPermission(actor.role, 'archive_expire_opportunity');

  const productionOpportunities = useMemo(
    () => opportunities.filter((o) => !o.isDemoData),
    [opportunities]
  );

  const coverageAudit = useMemo(
    () =>
      analyzeCatalogueCoverage({
        opportunities: productionOpportunities,
        referenceTimeMs: referenceTimeMs ?? undefined,
        availability:
          loadError && productionOpportunities.length === 0 ? 'unavailable' : undefined,
      }),
    [productionOpportunities, referenceTimeMs, loadError]
  );

  const statusCounts = useMemo(() => {
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const counts: Record<AdminCmsStatusFilter, number> = {
      all: productionOpportunities.length,
      published: 0,
      pending_review: 0,
      approved: 0,
      draft: 0,
      rejected: 0,
      archived: 0,
      expired: 0,
      needs_verification: 0,
      closing_soon: 0,
    };

    for (const opp of productionOpportunities) {
      const lc = getCanonicalLifecycleStatus(opp);
      counts[lc] += 1;

      if (
        opp.verificationStatus === 'needs_review' ||
        opp.verificationStatus === 'community_unverified' ||
        lc === 'pending_review'
      ) {
        counts.needs_verification += 1;
      }

      if (lc === 'published' && referenceTimeMs !== null) {
        const dlMs = Date.parse(`${opp.deadline}T23:59:59+05:30`);
        if (!Number.isNaN(dlMs)) {
          const diff = dlMs - referenceTimeMs;
          if (diff >= 0 && diff <= sevenDaysMs) {
            counts.closing_soon += 1;
          }
        }
      }
    }

    return counts;
  }, [productionOpportunities, referenceTimeMs]);

  const filterTabs: Array<{ id: AdminCmsStatusFilter; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'published', label: 'Published' },
    { id: 'pending_review', label: 'Pending Review' },
    { id: 'approved', label: 'Approved' },
    { id: 'draft', label: 'Draft' },
    { id: 'needs_verification', label: 'Needs Verification' },
    { id: 'closing_soon', label: 'Closing Soon' },
    { id: 'rejected', label: 'Rejected' },
    { id: 'archived', label: 'Archived' },
    { id: 'expired', label: 'Expired' },
  ];

  const inspectedOpportunity = useMemo(
    () =>
      inspectedOppId
        ? productionOpportunities.find((o) => o.id === inspectedOppId) || null
        : null,
    [inspectedOppId, productionOpportunities]
  );

  const inspectedHistory = useMemo(() => {
    if (!inspectedOpportunity) {
      return { auditEvents: [], moderationReviews: [] };
    }
    return buildOpportunityReviewHistory({
      opportunityId: inspectedOpportunity.id,
      auditLogs,
      reviews,
    });
  }, [inspectedOpportunity, auditLogs, reviews]);

  const pageIds = useMemo(
    () => paginatedOpportunities.map((o) => o.id),
    [paginatedOpportunities]
  );

  const allOnPageSelected =
    pageIds.length > 0 && pageIds.every((id) => selectedOppIds.includes(id));

  const totalPages = Math.max(1, Math.ceil(filteredOpportunities.length / pageSize));
  const rangeStart =
    filteredOpportunities.length === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(filteredOpportunities.length, page * pageSize);

  const handleRunTransition = async (
    opp: OpportunityRecord,
    nextStatus: OpportunityLifecycleStatus,
    reason?: string
  ) => {
    if (busyOppId !== null || isBulkBusy) return;
    setBusyOppId(opp.id);
    try {
      await onTransitionOpportunity(opp, nextStatus, reason);
      if (reason) {
        setTransitionReason('');
      }
    } finally {
      setBusyOppId(null);
    }
  };

  const handleRunBulk = async (
    targetStatus: 'published' | 'archived' | 'expired'
  ) => {
    if (isBulkBusy || busyOppId !== null) return;
    setIsBulkBusy(true);
    try {
      await onBulkTransition(targetStatus);
    } finally {
      setIsBulkBusy(false);
    }
  };

  const inspectedChecks = useMemo(() => {
    if (!inspectedOpportunity) return null;
    const lifecycle = getCanonicalLifecycleStatus(inspectedOpportunity);
    const hasVerifiedStatus = VERIFIED_STATUSES.includes(
      (inspectedOpportunity.verificationStatus ?? '') as (typeof VERIFIED_STATUSES)[number]
    );
    const hasEvidence = hasExplicitVerificationEvidence({
      verificationMethod: inspectedOpportunity.verificationMethod,
      verificationNotes: inspectedOpportunity.verificationNotes,
      supportingEvidence: inspectedOpportunity.supportingEvidence,
    });
    const selfApprovalBlocked = Boolean(
      preventSelfApproval &&
        lifecycle === 'pending_review' &&
        inspectedOpportunity.createdBy &&
        inspectedOpportunity.createdBy === actor.uid
    );
    return {
      lifecycle,
      hasVerifiedStatus,
      hasEvidence,
      selfApprovalBlocked,
      readyToPublish: hasVerifiedStatus && hasEvidence && !selfApprovalBlocked,
    };
  }, [inspectedOpportunity, preventSelfApproval, actor.uid]);

  return (
    <div className={styles.studioRoot} data-testid="admin-opportunity-studio">
      {/* Editorial Header Band */}
      <section className={styles.headerBand}>
        <div className={styles.headerCopy}>
          <span className={styles.eyebrow}>Opportunity Editorial Studio</span>
          <h1 className={styles.pageTitle}>Manage verified catalogue records</h1>
          <p className={styles.pageSubtitle}>
            Review source evidence, inspect moderation history, manage expiry and archival states,
            and preserve stable opportunity IDs linked to student applications.
          </p>
          <div className={styles.headerActions}>
            {canCreate && (
              <button
                type="button"
                className={styles.primaryBtn}
                onClick={onCreateNew}
                data-testid="cms-create-opportunity-btn"
              >
                <PlusCircle className="w-4 h-4" aria-hidden="true" />
                <span>Create opportunity</span>
              </button>
            )}
            <span className={styles.metaLine}>
              <strong className={styles.metaStrong}>{productionOpportunities.length}</strong>{' '}
              authoritative catalogue records
            </span>
          </div>
        </div>
        <div className={styles.headerVisual}>
          <AdminOpportunityStudioArtwork className={styles.studioArtwork} />
        </div>
      </section>

      {/* C01.01 Collapsible Catalogue Coverage & Metadata Hygiene Audit */}
      <section className={styles.auditCard} aria-label="Catalogue coverage and hygiene audit">
        <button
          type="button"
          className={styles.auditHeaderBtn}
          aria-expanded={showCoverageAudit}
          onClick={() => setShowCoverageAudit((prev) => !prev)}
        >
          <div className={styles.auditTitleBlock}>
            <h2 className={styles.auditTitle}>Catalogue Coverage &amp; Metadata Hygiene Audit</h2>
            <p className={styles.auditSub}>
              {coverageAudit.availability === 'unavailable'
                ? 'Coverage metrics unavailable until authoritative Firestore records load.'
                : `${13 - coverageAudit.zeroPublishedCategories.length} of 13 canonical categories live · ${coverageAudit.publishedCount} published · ${coverageAudit.verificationAndFreshness.missingVerificationEvidence} missing verification evidence`}
            </p>
          </div>
          <span className={styles.iconActionBtn}>
            {showCoverageAudit ? (
              <>
                <ChevronUp className="w-4 h-4" aria-hidden="true" />
                <span>Hide audit</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
                <span>Inspect gaps</span>
              </>
            )}
          </span>
        </button>

        {showCoverageAudit && (
          <div className={styles.auditBody}>
            {coverageAudit.availability === 'unavailable' ? (
              <p className={styles.auditSub}>
                Authoritative catalogue records could not be retrieved, so gap counts are withheld
                instead of displaying zero coverage.
              </p>
            ) : (
              <>
                <div className={styles.auditMetricsGrid}>
                  <div className={styles.auditMetricTile}>
                    <span className={styles.auditMetricLabel}>Categories covered (published)</span>
                    <span className={styles.auditMetricValue}>
                      {13 - coverageAudit.zeroPublishedCategories.length} / 13
                    </span>
                  </div>
                  <div className={styles.auditMetricTile}>
                    <span className={styles.auditMetricLabel}>Fresher (0-exp) published</span>
                    <span className={styles.auditMetricValue}>
                      {coverageAudit.segments.find((s) => s.key === 'fresher_zero_experience')
                        ?.published ?? 0}
                    </span>
                  </div>
                  <div className={styles.auditMetricTile}>
                    <span className={styles.auditMetricLabel}>Research institutions published</span>
                    <span className={styles.auditMetricValue}>
                      {coverageAudit.segments.find((s) => s.key === 'research_institutions')
                        ?.published ?? 0}
                    </span>
                  </div>
                  <div className={styles.auditMetricTile}>
                    <span className={styles.auditMetricLabel}>Missing verification evidence</span>
                    <span
                      className={`${styles.auditMetricValue} ${
                        coverageAudit.verificationAndFreshness.missingVerificationEvidence > 0
                          ? styles.auditMetricValueCoral
                          : ''
                      }`}
                    >
                      {coverageAudit.verificationAndFreshness.missingVerificationEvidence}
                    </span>
                  </div>
                </div>

                {coverageAudit.zeroPublishedCategories.length > 0 && (
                  <div className={styles.auditGapTokens}>
                    <span className={styles.auditMetricLabel}>
                      Zero-published categories (click to filter CMS):
                    </span>
                    {coverageAudit.zeroPublishedCategories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        className={styles.auditGapChip}
                        onClick={() => {
                          onCategoryFilterChange(cat);
                          onStatusFilterChange('all');
                          onPageChange(1);
                        }}
                      >
                        <span>{cat}</span>
                      </button>
                    ))}
                  </div>
                )}

                {coverageAudit.verificationAndFreshness.missingVerificationEvidence > 0 && (
                  <div className={styles.auditGapTokens}>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={() => {
                        onStatusFilterChange('needs_verification');
                        onPageChange(1);
                      }}
                    >
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Filter records needing verification</span>
                    </button>
                  </div>
                )}

                {coverageAudit.missingFields.some((f) => f.totalAffected > 0) && (
                  <div className={styles.detailList}>
                    <strong className={styles.metaStrong}>Metadata gaps detected:</strong>
                    {coverageAudit.missingFields
                      .filter((f) => f.totalAffected > 0)
                      .map((f) => (
                        <div key={f.key} className={styles.metaLine}>
                          <span>{f.label}:</span>
                          <strong className={styles.metaStrong}>
                            {f.publishedAffected} published
                          </strong>
                          <span>/ {f.totalAffected} total</span>
                        </div>
                      ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </section>

      {/* Search, Lifecycle Tabs, Category, Source & Sort Controls */}
      <section className={styles.toolbarCard} aria-label="Catalogue filters and sorting">
        <div
          className={styles.filterTabs}
          role="tablist"
          aria-label="Opportunity lifecycle filter"
          onKeyDown={(e) => {
            const idx = filterTabs.findIndex((t) => t.id === statusFilter);
            if (idx < 0) return;
            let nextIdx: number | null = null;
            if (e.key === 'ArrowRight') nextIdx = (idx + 1) % filterTabs.length;
            else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + filterTabs.length) % filterTabs.length;
            else if (e.key === 'Home') nextIdx = 0;
            else if (e.key === 'End') nextIdx = filterTabs.length - 1;
            if (nextIdx === null) return;
            e.preventDefault();
            onStatusFilterChange(filterTabs[nextIdx].id);
            onPageChange(1);
            const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
            buttons[nextIdx]?.focus();
          }}
        >
          {filterTabs.map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onClick={() => {
                  onStatusFilterChange(tab.id);
                  onPageChange(1);
                }}
                className={`${styles.filterTab} ${active ? styles.filterTabActive : ''}`}
              >
                <span>{tab.label}</span>
                <span className={styles.filterTabCount}>{statusCounts[tab.id]}</span>
              </button>
            );
          })}
        </div>

        <div className={styles.searchControlRow}>
          <div className={styles.searchWrap}>
            <Search className={`w-4 h-4 ${styles.searchIcon}`} aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                onSearchQueryChange(e.target.value);
                onPageChange(1);
              }}
              placeholder="Search title, organizer, source, location, or ID"
              aria-label="Search opportunities"
              className={styles.searchInput}
            />
          </div>

          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => {
              onCategoryFilterChange(e.target.value as OpportunityCategory | 'All');
              onPageChange(1);
            }}
            className={styles.selectControl}
          >
            <option value="All">All categories</option>
            {OPPORTUNITY_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by source tier"
            value={sourceTypeFilter}
            onChange={(e) => {
              onSourceTypeFilterChange(e.target.value as SourceCategory | 'All');
              onPageChange(1);
            }}
            className={styles.selectControl}
          >
            <option value="All">All source tiers</option>
            {SOURCE_TYPE_OPTIONS.map((sourceType) => (
              <option key={sourceType} value={sourceType}>
                {sourceType}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort opportunities"
            value={sortBy}
            onChange={(e) => onSortByChange(e.target.value as AdminCmsSortMode)}
            className={styles.selectControl}
          >
            <option value="deadline_asc">Sort: Deadline soonest</option>
            <option value="updated_desc">Sort: Recently updated</option>
            <option value="title_asc">Sort: Title A to Z</option>
            <option value="revisions_desc">Sort: Most revisions</option>
          </select>
        </div>
      </section>

      {/* Bulk Action Bar */}
      {selectedOppIds.length > 0 && (
        <motion.section
          initial={prefersReducedMotion ? false : { opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18 }}
          className={styles.bulkBar}
          aria-label="Bulk opportunity actions"
        >
          <div className={styles.bulkLeft}>
            <span>
              {selectedOppIds.length}{' '}
              {selectedOppIds.length === 1 ? 'opportunity' : 'opportunities'} selected
            </span>
          </div>
          <div className={styles.bulkActions}>
            {canPublish && (
              <button
                type="button"
                disabled={isBulkBusy}
                onClick={() => handleRunBulk('published')}
                className={styles.primaryBtn}
              >
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                <span>Publish selected</span>
              </button>
            )}
            {canArchiveExpire && (
              <>
                <button
                  type="button"
                  disabled={isBulkBusy}
                  onClick={() => handleRunBulk('archived')}
                  className={styles.secondaryBtn}
                >
                  <Archive className="w-4 h-4" aria-hidden="true" />
                  <span>Archive selected</span>
                </button>
                <button
                  type="button"
                  disabled={isBulkBusy}
                  onClick={() => handleRunBulk('expired')}
                  className={styles.coralBtn}
                >
                  <Clock className="w-4 h-4" aria-hidden="true" />
                  <span>Mark expired</span>
                </button>
              </>
            )}
            <button
              type="button"
              disabled={isBulkBusy}
              onClick={onClearSelection}
              className={styles.secondaryBtn}
            >
              Clear selection
            </button>
          </div>
        </motion.section>
      )}

      {/* Inspection & Review History Panel */}
      {inspectedOpportunity && inspectedChecks && (
        <motion.section
          key={inspectedOpportunity.id}
          initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className={styles.inspectorPanel}
          aria-label="Opportunity review history and lifecycle inspector"
          data-testid="opportunity-inspector-panel"
        >
          <div className={styles.inspectorHeader}>
            <div className={styles.listingMain}>
              <span className={styles.eyebrow}>Record Inspector &amp; Review History</span>
              <h2 className={styles.listingTitle}>{inspectedOpportunity.title}</h2>
              <div className={styles.metaLine}>
                <span className={styles.metaStrong}>{inspectedOpportunity.organization}</span>
                <span>·</span>
                <span className={styles.listingId}>ID: {inspectedOpportunity.id}</span>
                <span>·</span>
                <span className={getLifecycleToneClass(inspectedChecks.lifecycle)}>
                  {OPPORTUNITY_LIFECYCLE_LABELS[inspectedChecks.lifecycle]}
                </span>
                <span>·</span>
                <span>{getVerificationStatusLabel(inspectedOpportunity.verificationStatus)}</span>
              </div>
            </div>
            <div className={styles.listingActions}>
              <button
                type="button"
                className={styles.iconActionBtn}
                onClick={() => onPreviewOpportunity(inspectedOpportunity)}
              >
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Student preview</span>
              </button>
              {canEdit && (
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => onEditOpportunity(inspectedOpportunity)}
                >
                  <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Open in editor</span>
                </button>
              )}
              <button
                type="button"
                className={styles.iconActionBtn}
                onClick={() => setInspectedOppId(null)}
              >
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Close</span>
              </button>
            </div>
          </div>

          <div className={styles.inspectorGrid}>
            {/* Revision & Source Verification Metadata */}
            <div className={styles.inspectorBlock}>
              <h3 className={styles.inspectorBlockTitle}>
                Revision &amp; verification metadata
              </h3>
              <div className={styles.detailList}>
                <div>
                  <strong>Stable opportunity ID:</strong>{' '}
                  <span className={styles.listingId}>{inspectedOpportunity.id}</span>
                </div>
                <div>
                  <strong>Revision count:</strong> {inspectedOpportunity.revisionCount || 1}
                </div>
                <div>
                  <strong>First discovered:</strong>{' '}
                  {formatReadableTimestamp(inspectedOpportunity.firstDiscoveredAt)}
                </div>
                <div>
                  <strong>Last content change:</strong>{' '}
                  {formatReadableTimestamp(inspectedOpportunity.lastContentChangeAt)}
                </div>
                <div>
                  <strong>Last verified:</strong>{' '}
                  {formatReadableTimestamp(inspectedOpportunity.lastVerifiedAt)}
                </div>
                <div>
                  <strong>Verified by:</strong>{' '}
                  {inspectedOpportunity.verifiedBy || 'Not recorded'}
                </div>
                <div>
                  <strong>Authoritative source:</strong> {inspectedOpportunity.sourceName} (
                  {inspectedOpportunity.sourceType})
                </div>
                <div>
                  <strong>Verification method:</strong>{' '}
                  {inspectedOpportunity.verificationMethod || 'Not recorded'}
                </div>
                <div>
                  <strong>Supporting evidence:</strong>{' '}
                  {inspectedOpportunity.supportingEvidence || 'Not recorded'}
                </div>
                <div>
                  <strong>Internal reviewer notes:</strong>{' '}
                  {inspectedOpportunity.verificationNotes || 'None recorded'}
                </div>
              </div>
            </div>

            {/* Genuine Review & Audit History */}
            <div className={styles.inspectorBlock}>
              <h3 className={styles.inspectorBlockTitle}>
                Moderation feedback &amp; audit trail
              </h3>
              {inspectedHistory.moderationReviews.length === 0 &&
              inspectedHistory.auditEvents.length === 0 ? (
                <p className={styles.pageSubtitle}>
                  No moderation reviews or audit events have been recorded for this listing yet.
                </p>
              ) : (
                <div className={styles.historyList}>
                  {inspectedHistory.moderationReviews.map((review) => (
                    <div key={review.id} className={styles.historyRow}>
                      <div>
                        <strong className={styles.metaStrong}>
                          {review.decision.replace(/_/g, ' ')}
                        </strong>{' '}
                        by {review.reviewerEmail || review.reviewerUid || 'Reviewer not recorded'} ({review.reviewerRole})
                        {review.actionReason && (
                          <div className={styles.metaLine}>{review.actionReason}</div>
                        )}
                        {review.reviewNotes && (
                          <div className={styles.metaLine}>{review.reviewNotes}</div>
                        )}
                      </div>
                      <span className={styles.listingId}>
                        {formatReadableTimestamp(review.createdAt)}
                      </span>
                    </div>
                  ))}
                  {inspectedHistory.auditEvents.slice(0, 8).map((ev) => (
                    <div key={ev.id} className={styles.historyRow}>
                      <div>
                        <strong className={styles.metaStrong}>
                          {ev.action.replace(/_/g, ' ')}
                        </strong>{' '}
                        by {ev.actorEmail}
                        {ev.previousState && ev.newState && (
                          <span>
                            {' '}
                            ({ev.previousState} to {ev.newState})
                          </span>
                        )}
                        {ev.reason && <div className={styles.metaLine}>Note: {ev.reason}</div>}
                      </div>
                      <span className={styles.listingId}>
                        {formatReadableTimestamp(ev.timestamp)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Publication, Expiry & Archival Controls */}
          <div className={styles.transitionControlBar}>
            <div className={styles.listingTopLine}>
              <h3 className={styles.inspectorBlockTitle}>
                Publication, expiry &amp; archival controls
              </h3>
              {inspectedOpportunity.officialUrl &&
                isSafePublicHttpUrl(inspectedOpportunity.officialUrl) && (
                  <a
                    href={inspectedOpportunity.officialUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={styles.iconActionBtn}
                  >
                    <span>Open official URL</span>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                )}
            </div>

            {!inspectedChecks.readyToPublish && inspectedChecks.lifecycle !== 'published' && (
              <div className={styles.duplicateAlert}>
                <div className={styles.metaLine}>
                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <strong className={styles.metaStrong}>
                    Publication guard active before live release
                  </strong>
                </div>
                {inspectedChecks.selfApprovalBlocked && (
                  <div>
                    Self-approval protection blocks you from publishing your own pending submission.
                  </div>
                )}
                {!inspectedChecks.hasVerifiedStatus && (
                  <div>
                    Set verification status to Officially verified or Verified third-party in the
                    editor before publishing.
                  </div>
                )}
                {!inspectedChecks.hasEvidence && (
                  <div>
                    Record verification method, supporting evidence, or reviewer notes in the editor
                    before publishing.
                  </div>
                )}
              </div>
            )}

            <input
              type="text"
              value={transitionReason}
              onChange={(e) => setTransitionReason(e.target.value)}
              placeholder="Reason for rejection, expiry, archival, or audit log (required when rejecting)"
              aria-label="Transition reason"
              className={styles.selectControl}
            />

            <div className={styles.bulkActions}>
              {canPublish && inspectedChecks.lifecycle !== 'published' && (
                <button
                  type="button"
                  disabled={busyOppId === inspectedOpportunity.id || !inspectedChecks.readyToPublish}
                  onClick={() =>
                    handleRunTransition(
                      inspectedOpportunity,
                      'published',
                      transitionReason.trim() || undefined
                    )
                  }
                  className={styles.primaryBtn}
                >
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>Publish live</span>
                </button>
              )}

              {canModerate && inspectedChecks.lifecycle !== 'rejected' && (
                <button
                  type="button"
                  disabled={
                    busyOppId === inspectedOpportunity.id ||
                    transitionReason.trim().length < 5
                  }
                  onClick={() =>
                    handleRunTransition(
                      inspectedOpportunity,
                      'rejected',
                      transitionReason.trim()
                    )
                  }
                  className={styles.coralBtn}
                  title="Provide a reason of at least 5 characters to reject"
                >
                  <XCircle className="w-4 h-4" aria-hidden="true" />
                  <span>Reject listing</span>
                </button>
              )}

              {canArchiveExpire && inspectedChecks.lifecycle !== 'expired' && (
                <button
                  type="button"
                  disabled={busyOppId === inspectedOpportunity.id}
                  onClick={() =>
                    handleRunTransition(
                      inspectedOpportunity,
                      'expired',
                      transitionReason.trim() || undefined
                    )
                  }
                  className={styles.secondaryBtn}
                >
                  <Clock className="w-4 h-4" aria-hidden="true" />
                  <span>Mark expired</span>
                </button>
              )}

              {canArchiveExpire && inspectedChecks.lifecycle !== 'archived' && (
                <button
                  type="button"
                  disabled={busyOppId === inspectedOpportunity.id}
                  onClick={() =>
                    handleRunTransition(
                      inspectedOpportunity,
                      'archived',
                      transitionReason.trim() || undefined
                    )
                  }
                  className={styles.secondaryBtn}
                >
                  <Archive className="w-4 h-4" aria-hidden="true" />
                  <span>Archive</span>
                </button>
              )}

              {canModerate && (
                <button
                  type="button"
                  className={styles.iconActionBtn}
                  onClick={() => onOpenModerationQueue(inspectedOpportunity.id)}
                >
                  <FileSearch className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Open 10-point checklist</span>
                </button>
              )}
            </div>
          </div>
        </motion.section>
      )}

      {/* Catalogue Header Strip */}
      <div className={styles.catalogHeaderStrip}>
        <label className={styles.selectPageLabel}>
          <input
            type="checkbox"
            checked={allOnPageSelected}
            onChange={(e) => onToggleSelectPage(pageIds, e.target.checked)}
            className={styles.checkboxControl}
            aria-label="Select all opportunities on this page"
          />
          <span>Select page ({paginatedOpportunities.length})</span>
        </label>
        <span>
          Showing {rangeStart} to {rangeEnd} of {filteredOpportunities.length} matching records
        </span>
      </div>

      {/* Compact Editorial Listing Stream */}
      {isLoading && productionOpportunities.length === 0 ? (
        <ExperienceState
          kind="loading"
          variant="section"
          skeleton="list"
          skeletonCount={4}
          title="Loading authoritative catalogue records"
          description="Fetching opportunities, verification evidence, and moderation history from Firestore."
        />
      ) : loadError && productionOpportunities.length === 0 ? (
        <ExperienceState
          kind={isOffline ? 'offline' : 'unavailable'}
          variant="section"
          title={
            isOffline
              ? 'Offline connection'
              : 'Authoritative catalogue records unavailable'
          }
          description={sanitizeUserFacingError(loadError)}
          onRetry={onRetry}
          retryLabel="Retry loading catalogue"
          retryDisabled={isLoading || isOffline}
        />
      ) : paginatedOpportunities.length === 0 ? (
        <ExperienceState
          kind={productionOpportunities.length === 0 ? 'empty' : 'no-search-results'}
          variant="section"
          title={
            productionOpportunities.length === 0
              ? 'No authoritative opportunities in catalogue yet'
              : 'No matching opportunities found'
          }
          description={
            productionOpportunities.length === 0
              ? 'No authoritative opportunity records are currently stored in this catalogue. Create a record or approve staged ingestion items to begin.'
              : 'Adjust your search query, lifecycle filter, category, or source tier to view records.'
          }
          secondaryActionLabel={
            productionOpportunities.length === 0
              ? canCreate
                ? 'Create opportunity'
                : undefined
              : searchQuery ||
                  statusFilter !== 'all' ||
                  categoryFilter !== 'All' ||
                  sourceTypeFilter !== 'All'
                ? 'Reset all filters'
                : undefined
          }
          onSecondaryAction={
            productionOpportunities.length === 0
              ? canCreate
                ? onCreateNew
                : undefined
              : searchQuery ||
                  statusFilter !== 'all' ||
                  categoryFilter !== 'All' ||
                  sourceTypeFilter !== 'All'
                ? () => {
                    onSearchQueryChange('');
                    onStatusFilterChange('all');
                    onCategoryFilterChange('All');
                    onSourceTypeFilterChange('All');
                    onPageChange(1);
                  }
                : undefined
          }
        />
      ) : (
        <div className={styles.listingStream} role="list">
          {paginatedOpportunities.map((opp) => {
            const lifecycle = getCanonicalLifecycleStatus(opp);
            const isSelected = selectedOppIds.includes(opp.id);
            const isInspected = inspectedOppId === opp.id;
            const hasEvidence = hasExplicitVerificationEvidence({
              verificationMethod: opp.verificationMethod,
              verificationNotes: opp.verificationNotes,
              supportingEvidence: opp.supportingEvidence,
            });
            const hasVerifiedStatus = VERIFIED_STATUSES.includes(
              (opp.verificationStatus ?? '') as (typeof VERIFIED_STATUSES)[number]
            );

            return (
              <article
                key={opp.id}
                role="listitem"
                className={`${styles.listingCard} ${
                  isSelected ? styles.listingCardSelected : ''
                }`}
              >
                <input
                  type="checkbox"
                  checked={isSelected}
                  onChange={() => onToggleSelectOpp(opp.id)}
                  aria-label={`Select ${opp.title}`}
                  className={styles.checkboxControl}
                />

                <OpportunityCategoryArtwork
                  category={opp.category}
                  className={styles.categoryArtwork}
                />

                <div className={styles.listingMain}>
                  <div className={styles.listingTopLine}>
                    <h2 className={styles.listingTitle}>{opp.title}</h2>
                    <span className={styles.listingId}>#{opp.id}</span>
                  </div>

                  <div className={styles.metaLine}>
                    <span className={styles.metaStrong}>{opp.organization}</span>
                    <span>·</span>
                    <span>
                      {opp.category}
                      {opp.classification && opp.classification !== opp.category
                        ? ` (${opp.classification})`
                        : ''}
                    </span>
                    <span>·</span>
                    <span>
                      {opp.workMode} · {opp.location}
                    </span>
                  </div>

                  <div className={styles.metaLine}>
                    <span className={getLifecycleToneClass(lifecycle)}>
                      {OPPORTUNITY_LIFECYCLE_LABELS[lifecycle]}
                    </span>
                    <span>·</span>
                    <span>{getVerificationStatusLabel(opp.verificationStatus)}</span>
                    <span>·</span>
                    <span>
                      Deadline:{' '}
                      <strong className={styles.metaStrong}>{opp.deadline || 'Unset'}</strong> (
                      {opp.deadlineType})
                    </span>
                    <span>·</span>
                    <span>{opp.sourceName}</span>
                    <span>·</span>
                    <span>Rev {opp.revisionCount || 1}</span>
                    {!hasEvidence && lifecycle !== 'published' && (
                      <>
                        <span>·</span>
                        <span className={styles.statusTextAlert}>Evidence required</span>
                      </>
                    )}
                  </div>
                </div>

                <div className={styles.listingActions}>
                  <button
                    type="button"
                    className={styles.iconActionBtn}
                    aria-expanded={isInspected}
                    onClick={() =>
                      setInspectedOppId((curr) => (curr === opp.id ? null : opp.id))
                    }
                  >
                    {isInspected ? (
                      <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <History className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{isInspected ? 'Hide history' : 'Inspect'}</span>
                  </button>

                  <button
                    type="button"
                    className={styles.iconActionBtn}
                    onClick={() => onPreviewOpportunity(opp)}
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Preview</span>
                  </button>

                  {canEdit && (
                    <button
                      type="button"
                      className={styles.iconActionBtn}
                      onClick={() => onEditOpportunity(opp)}
                    >
                      <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Edit</span>
                    </button>
                  )}

                  {onDeleteOpportunity && <button type="button" className={styles.iconActionBtn}
                    onClick={()=>void onDeleteOpportunity(opp)}><span className="text-rose-600">Delete</span></button>}
                  {canPublish && lifecycle !== 'published' && hasVerifiedStatus && hasEvidence && (
                    <button
                      type="button"
                      disabled={busyOppId === opp.id}
                      className={styles.iconActionBtn}
                      onClick={() => handleRunTransition(opp, 'published')}
                    >
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Publish</span>
                    </button>
                  )}

                  {canArchiveExpire && lifecycle !== 'archived' && (
                    <button
                      type="button"
                      disabled={busyOppId === opp.id}
                      className={styles.iconActionBtn}
                      onClick={() => handleRunTransition(opp, 'archived')}
                    >
                      <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Archive</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Pagination Footer */}
      {totalPages > 1 && (
        <div className={styles.paginationRow}>
          <span>
            Page {page} of {totalPages}
          </span>
          <div className={styles.bulkActions}>
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => onPageChange(Math.max(1, page - 1))}
              className={styles.secondaryBtn}
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => onPageChange(Math.min(totalPages, page + 1))}
              className={styles.secondaryBtn}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
