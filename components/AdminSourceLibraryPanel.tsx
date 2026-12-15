'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  ExternalLink,
  Globe,
  Lock,
  PlusCircle,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import type { DurableSourceDocument } from '@/lib/ingestion/durable-firestore-store';
import type {
  SourceAcquisitionClassification,
  SourceEndpointConfidence,
  SourceTaxonomyCategorySlug,
} from '@/lib/ingestion/source-registry';
import {
  ACQUISITION_CLASSIFICATION_META,
  MASTER_SOURCE_CANDIDATES,
  computeMasterLibraryCoverageSummary,
  getAcquisitionClassificationLabel,
  getEndpointConfidenceLabel,
  getMasterGroupLabel,
  matchMasterCandidateToDurableSources,
  toMasterOnboardingPrefill,
  type MasterSourceCandidate,
  type MasterSourceCandidateGroup,
  type MasterSourceGeographicScope,
} from '@/lib/ingestion/master-source-library';
import {
  REGION_SCOPE_OPTIONS,
  SOURCE_CATEGORY_OPTIONS,
  SUPPORTED_OPPORTUNITY_CATEGORIES,
  formatPollingCadence,
  getSourceCategoryLabel,
} from '@/lib/admin/source-studio';
import type { SourceOnboardingPrefill } from '@/lib/catalogue/coverage-audit';
import type { OpportunityCategory } from '@/lib/opportunities-data';
import ExperienceState from './ExperienceState';
import styles from './AdminD06SourceStudio.module.css';

interface BatchPreviewSummary {
  totalSelected: number;
  willCreateCount: number;
  duplicateSkippedCount: number;
  validationFailedCount: number;
  targetLifecycleState: 'Draft' | 'Pending Verification';
}

interface AdminSourceLibraryPanelProps {
  durableSources: DurableSourceDocument[];
  sourcesAvailable: boolean;
  loading: boolean;
  loadError: string | null;
  canManage: boolean;
  busyCandidateId: string | null;
  onQuickOnboard: (
    candidateId: string,
    submitForVerificationImmediately: boolean
  ) => Promise<void>;
  onPreviewBatch?: (params: {
    candidateIds?: string[];
    candidateGroup?: string;
    onboardAllEligible?: boolean;
    submitForVerificationImmediately?: boolean;
  }) => Promise<BatchPreviewSummary>;
  onBatchOnboard?: (params: {
    candidateIds?: string[];
    candidateGroup?: string;
    onboardAllEligible?: boolean;
    submitForVerificationImmediately?: boolean;
  }) => Promise<void>;
  onCustomizeInForm: (prefill: SourceOnboardingPrefill) => void;
  onInspectExistingSource: (sourceId: string) => void;
}

type RegistrationStatusFilter =
  | 'all'
  | 'unregistered'
  | 'registered_verified_active'
  | 'registered_draft_or_pending'
  | 'registered_other';

export default function AdminSourceLibraryPanel({
  durableSources,
  sourcesAvailable,
  loading,
  loadError,
  canManage,
  busyCandidateId,
  onQuickOnboard,
  onPreviewBatch,
  onBatchOnboard,
  onCustomizeInForm,
  onInspectExistingSource,
}: AdminSourceLibraryPanelProps) {
  const [groupFilter, setGroupFilter] = useState<'all' | MasterSourceCandidateGroup>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | OpportunityCategory>('all');
  const [orgTypeFilter, setOrgTypeFilter] = useState<'all' | SourceTaxonomyCategorySlug>('all');
  const [geoFilter, setGeoFilter] = useState<'all' | MasterSourceGeographicScope>('all');
  const [methodFilter, setMethodFilter] = useState<'all' | SourceAcquisitionClassification>('all');
  const [statusFilter, setStatusFilter] = useState<RegistrationStatusFilter>('all');
  const [search, setSearch] = useState('');

  const summary = useMemo(
    () =>
      computeMasterLibraryCoverageSummary(durableSources, {
        sourcesAvailable,
      }),
    [durableSources, sourcesAvailable]
  );

  const enrichedCandidates = useMemo(() => {
    const query = search.trim().toLowerCase();

    return MASTER_SOURCE_CANDIDATES.map((candidate) => ({
      candidate,
      match: sourcesAvailable
        ? matchMasterCandidateToDurableSources(candidate, durableSources)
        : ({ status: 'unregistered', matchedSource: null, matchBasis: null } as const),
    })).filter(({ candidate, match }) => {
      if (groupFilter !== 'all' && candidate.candidateGroup !== groupFilter) return false;
      if (
        categoryFilter !== 'all' &&
        !candidate.supportedOpportunityCategories.includes(categoryFilter)
      ) {
        return false;
      }
      if (orgTypeFilter !== 'all' && candidate.sourceCategory !== orgTypeFilter) return false;
      if (geoFilter !== 'all' && candidate.geographicScope !== geoFilter) return false;
      if (methodFilter !== 'all' && candidate.acquisitionClassification !== methodFilter) {
        return false;
      }
      if (statusFilter !== 'all' && match.status !== statusFilter) return false;

      if (query) {
        const hay = [
          candidate.sourceName,
          candidate.organization,
          candidate.id,
          candidate.deterministicSourceId,
          candidate.officialDiscoveryUrl,
          candidate.onboardingNotes,
          candidate.accessRestrictions,
          ...candidate.supportedOpportunityCategories,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
  }, [
    durableSources,
    sourcesAvailable,
    groupFilter,
    categoryFilter,
    orgTypeFilter,
    geoFilter,
    methodFilter,
    statusFilter,
    search,
  ]);

  const hasActiveFilters = Boolean(
    groupFilter !== 'all' ||
      categoryFilter !== 'all' ||
      orgTypeFilter !== 'all' ||
      geoFilter !== 'all' ||
      methodFilter !== 'all' ||
      statusFilter !== 'all' ||
      search.trim()
  );

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchPreview, setBatchPreview] = useState<BatchPreviewSummary | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const visibleUnregisteredIds = useMemo(
    () =>
      enrichedCandidates
        .filter(({ match }) => match.status === 'unregistered')
        .map(({ candidate }) => candidate.id),
    [enrichedCandidates]
  );

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const activeSelectedIds = useMemo(() => {
    const unregisteredGlobal = new Set(
      MASTER_SOURCE_CANDIDATES.filter(
        (c) =>
          !sourcesAvailable ||
          matchMasterCandidateToDurableSources(c, durableSources).status === 'unregistered'
      ).map((c) => c.id)
    );
    return selectedIds.filter((id) => unregisteredGlobal.has(id));
  }, [selectedIds, durableSources, sourcesAvailable]);

  const toggleSelectCandidate = (candidateId: string) => {
    setBatchPreview(null);
    setPreviewError(null);
    setSelectedIds((prev) =>
      prev.includes(candidateId)
        ? prev.filter((id) => id !== candidateId)
        : [...prev, candidateId]
    );
  };

  const handleSelectAllVisibleUnregistered = () => {
    setBatchPreview(null);
    setPreviewError(null);
    setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleUnregisteredIds])));
  };

  const handleClearSelection = () => {
    setBatchPreview(null);
    setPreviewError(null);
    setSelectedIds([]);
  };

  const runPreview = async (params: {
    candidateIds?: string[];
    candidateGroup?: string;
    onboardAllEligible?: boolean;
    submitForVerificationImmediately?: boolean;
  }) => {
    if (!onPreviewBatch) return;
    setPreviewBusy(true);
    setPreviewError(null);
    try {
      const res = await onPreviewBatch(params);
      setBatchPreview(res);
    } catch (err) {
      setPreviewError(
        err instanceof Error ? err.message : 'Failed to preview duplicates.'
      );
    } finally {
      setPreviewBusy(false);
    }
  };

  const runBatchApply = async (params: {
    candidateIds?: string[];
    candidateGroup?: string;
    onboardAllEligible?: boolean;
    submitForVerificationImmediately?: boolean;
  }) => {
    if (!onBatchOnboard) return;
    setBatchPreview(null);
    setPreviewError(null);
    await onBatchOnboard(params);
    setSelectedIds([]);
  };

  const resetFilters = () => {
    setGroupFilter('all');
    setCategoryFilter('all');
    setOrgTypeFilter('all');
    setGeoFilter('all');
    setMethodFilter('all');
    setStatusFilter('all');
    setSearch('');
  };

  const renderEndpointBadge = (confidence: SourceEndpointConfidence) => {
    if (confidence === 'login_gated_restricted') {
      return (
        <span className={`${styles.statusTag} ${styles.statusError}`}>
          <Lock className="w-3.5 h-3.5" />
          Account / Login Restricted
        </span>
      );
    }
    if (confidence === 'homepage_only_unresolved') {
      return (
        <span className={`${styles.statusTag} ${styles.statusAttention}`}>
          <AlertTriangle className="w-3.5 h-3.5" />
          Sub-Endpoint Unresolved
        </span>
      );
    }
    return (
      <span className={`${styles.statusTag} ${styles.statusActive}`}>
        <Globe className="w-3.5 h-3.5" />
        Established Official URL
      </span>
    );
  };

  const renderRegistrationBadge = (
    match: ReturnType<typeof matchMasterCandidateToDurableSources>
  ) => {
    if (!sourcesAvailable) {
      return (
        <span className={`${styles.statusTag} ${styles.statusMuted}`}>
          <Clock className="w-3.5 h-3.5" />
          Registry Status Unavailable
        </span>
      );
    }
    switch (match.status) {
      case 'registered_verified_active':
        return (
          <span className={`${styles.statusTag} ${styles.statusActive}`}>
            <CheckCircle2 className="w-3.5 h-3.5" />
            Verified / Active ({match.matchedSource.lifecycleState})
          </span>
        );
      case 'registered_draft_or_pending':
        return (
          <span className={`${styles.statusTag} ${styles.statusPending}`}>
            <Clock className="w-3.5 h-3.5" />
            In Governance ({match.matchedSource.lifecycleState})
          </span>
        );
      case 'registered_other':
        return (
          <span className={`${styles.statusTag} ${styles.statusAttention}`}>
            <ShieldAlert className="w-3.5 h-3.5" />
            Registered ({match.matchedSource.lifecycleState})
          </span>
        );
      default:
        return (
          <span className={`${styles.statusTag} ${styles.statusMuted}`}>
            <PlusCircle className="w-3.5 h-3.5" />
            Unregistered Candidate
          </span>
        );
    }
  };

  const renderCandidateCard = (
    candidate: MasterSourceCandidate,
    match: ReturnType<typeof matchMasterCandidateToDurableSources>
  ) => {
    const isBusy = busyCandidateId === candidate.id;
    const isAlreadyRegistered = match.status !== 'unregistered';

    return (
      <article
        key={candidate.id}
        className={`${styles.libraryCard} ${
          isAlreadyRegistered ? styles.libraryCardRegistered : ''
        }`}
      >
        <div className="space-y-3">
          <div className={styles.libraryCardHeader}>
            <div className={styles.libraryCardTitleRow}>
              <div className="flex items-center gap-2 min-w-0">
                {canManage && !isAlreadyRegistered && sourcesAvailable && (
                  <input
                    type="checkbox"
                    checked={selectedIdSet.has(candidate.id)}
                    onChange={() => toggleSelectCandidate(candidate.id)}
                    aria-label={`Select ${candidate.sourceName} for batch onboarding`}
                  />
                )}
                <h3 className={styles.sourceName}>{candidate.sourceName}</h3>
              </div>
              {renderRegistrationBadge(match)}
            </div>
            <span className={styles.fieldHint}>
              {candidate.organization} · {getMasterGroupLabel(candidate.candidateGroup)} ·{' '}
              {candidate.geographicScope}
            </span>
            <a
              href={candidate.officialDiscoveryUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.sourceDomain}
            >
              {candidate.officialDiscoveryUrl} <ExternalLink className="w-3 h-3 inline" />
            </a>
          </div>

          <div className={styles.libraryTagRow}>
            {renderEndpointBadge(candidate.endpointConfidence)}
            <span className={`${styles.statusTag} ${styles.statusMuted}`}>
              <ShieldAlert className="w-3.5 h-3.5" />
              Permission Unverified
            </span>
            <span className={styles.categoryChip}>
              {getAcquisitionClassificationLabel(candidate.acquisitionClassification)}
            </span>
            <span className={styles.categoryChip}>
              {getSourceCategoryLabel(candidate.sourceCategory)}
            </span>
          </div>

          <div className={styles.libraryMetaPair}>
            <div className={styles.metaCell}>
              <span className={styles.metaLabel}>Supported Categories</span>
              <span className={styles.metaValue}>
                {candidate.supportedOpportunityCategories.join(', ')}
              </span>
            </div>
            <div className={styles.metaCell}>
              <span className={styles.metaLabel}>Deterministic ID &amp; Cadence</span>
              <span className={styles.metaValue}>
                <code>{candidate.deterministicSourceId}</code> ·{' '}
                {formatPollingCadence(candidate.recommendedPollingIntervalMinutes)}
              </span>
            </div>
          </div>

          <p className={styles.fieldHint}>
            <strong>Review notes:</strong> {candidate.onboardingNotes}
          </p>

          <div className={styles.libraryRestrictionNote}>
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>Access &amp; safety posture:</strong> {candidate.accessRestrictions}{' '}
              ({getEndpointConfidenceLabel(candidate.endpointConfidence)}).
            </span>
          </div>
        </div>

        <div className={styles.libraryCardFooter}>
          <div className={styles.actionRow}>
            {isAlreadyRegistered ? (
              <button
                type="button"
                className={`${styles.btnCobalt} ${styles.btnSmall}`}
                onClick={() => onInspectExistingSource(match.matchedSource.id)}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Inspect in Registry ({match.matchedSource.lifecycleState})
              </button>
            ) : canManage ? (
              <>
                <button
                  type="button"
                  className={`${styles.btnPrimary} ${styles.btnSmall}`}
                  disabled={busyCandidateId !== null || !sourcesAvailable}
                  onClick={() => void onQuickOnboard(candidate.id, false)}
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  {isBusy ? 'Saving...' : 'Onboard as Draft'}
                </button>
                <button
                  type="button"
                  className={`${styles.btnSecondary} ${styles.btnSmall}`}
                  disabled={busyCandidateId !== null || !sourcesAvailable}
                  onClick={() => void onQuickOnboard(candidate.id, true)}
                >
                  Submit for Verification
                </button>
                <button
                  type="button"
                  className={`${styles.btnGhost} ${styles.btnSmall}`}
                  disabled={busyCandidateId !== null}
                  onClick={() => onCustomizeInForm(toMasterOnboardingPrefill(candidate))}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Customize
                </button>
              </>
            ) : (
              <span className={styles.fieldHint}>
                Read-only view (onboarding requires manage_sources)
              </span>
            )}
          </div>

          <a
            href={candidate.officialWebsiteUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`${styles.btnGhost} ${styles.btnSmall}`}
          >
            Official Domain <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </article>
    );
  };

  return (
    <div className={styles.libraryShell}>
      <section className={styles.libraryIntroCard} aria-label="Master source library governance summary">
        <div className={styles.outcomeTop}>
          <div>
            <h2 className={styles.sectionHeading}>
              <BookOpen className="w-4 h-4" />
              Master Official Source Library ({summary.totalCandidates} Governed Candidates)
            </h2>
            <p className={styles.sectionSubtext}>
              Structured official Indian and global student opportunity candidates across 8
              institutional domains. Onboarded candidates always enter Firestore{' '}
              <code>/sources</code> in <strong>Draft</strong> or{' '}
              <strong>Pending Verification</strong> with unverified permissions and never auto-enable
              scraping. Existing verified records are never overwritten.
            </p>
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              className={`${styles.btnSecondary} ${styles.btnSmall}`}
              onClick={resetFilters}
            >
              Reset library filters
            </button>
          )}
        </div>

        {!sourcesAvailable && (
          <div className={styles.backoffCallout} role="status">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {loading
                ? 'Syncing authoritative Firestore /sources registry before evaluating duplicate matches...'
                : loadError ||
                  'Authoritative Firestore /sources registry is currently unavailable; quick onboarding is paused to prevent duplicate writes.'}
            </span>
          </div>
        )}

        <div className={styles.libraryStatsRow}>
          <div className={styles.libraryStatBox}>
            <span className={styles.metaLabel}>Library Coverage</span>
            <span className={styles.metaValue}>
              {sourcesAvailable
                ? `${summary.registeredVerifiedActiveCount} active · ${summary.registeredDraftPendingCount} draft/pending · ${summary.unregisteredCount} unregistered`
                : `${summary.totalCandidates} catalogued candidates`}
            </span>
          </div>
          <div className={styles.libraryStatBox}>
            <span className={styles.metaLabel}>Manual / Login-Restricted</span>
            <span className={styles.metaValue}>
              {summary.manualOrRestrictedCount} link-only / curator portals
            </span>
          </div>
          <div className={styles.libraryStatBox}>
            <span className={styles.metaLabel}>Homepage Sub-Endpoint Audits Needed</span>
            <span className={styles.metaValue}>
              {summary.unresolvedEndpointCount} require exact listing path verification
            </span>
          </div>
          <div className={styles.libraryStatBox}>
            <span className={styles.metaLabel}>Permission Posture</span>
            <span className={styles.metaValue}>
              100% require explicit review &amp; evidence prior to Active status
            </span>
          </div>
        </div>

        {/* Group Filter Pills */}
        <div className={styles.libraryGroupStrip} role="group" aria-label="Filter by source group">
          <button
            type="button"
            className={`${styles.libraryGroupPill} ${
              groupFilter === 'all' ? styles.libraryGroupPillActive : ''
            }`}
            onClick={() => setGroupFilter('all')}
          >
            All Groups ({summary.totalCandidates})
          </button>
          {summary.byGroup.map((grp) => (
            <button
              key={grp.group}
              type="button"
              className={`${styles.libraryGroupPill} ${
                groupFilter === grp.group ? styles.libraryGroupPillActive : ''
              }`}
              onClick={() => setGroupFilter(grp.group)}
            >
              {grp.label} ({sourcesAvailable ? `${grp.registered}/${grp.total}` : grp.total})
            </button>
          ))}
        </div>
      </section>

      {/* Multi-Facet Filters */}
      <div className={styles.libraryFilterGrid}>
        <input
          type="search"
          className={styles.inputField}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search portal, institute, PSU, ID, or domain..."
          aria-label="Search master source library"
        />
        <select
          className={styles.selectField}
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as 'all' | OpportunityCategory)}
          aria-label="Filter by opportunity category"
        >
          <option value="all">All opportunity categories</option>
          {SUPPORTED_OPPORTUNITY_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
        <select
          className={styles.selectField}
          value={orgTypeFilter}
          onChange={(e) => setOrgTypeFilter(e.target.value as 'all' | SourceTaxonomyCategorySlug)}
          aria-label="Filter by organization type"
        >
          <option value="all">All organization types</option>
          {SOURCE_CATEGORY_OPTIONS.map((opt) => (
            <option key={opt.slug} value={opt.slug}>
              {opt.label}
            </option>
          ))}
        </select>
        <select
          className={styles.selectField}
          value={geoFilter}
          onChange={(e) => setGeoFilter(e.target.value as 'all' | MasterSourceGeographicScope)}
          aria-label="Filter by geographic scope"
        >
          <option value="all">All geographies</option>
          {REGION_SCOPE_OPTIONS.map((scope) => (
            <option key={scope} value={scope}>
              {scope}
            </option>
          ))}
        </select>
        <select
          className={styles.selectField}
          value={methodFilter}
          onChange={(e) =>
            setMethodFilter(e.target.value as 'all' | SourceAcquisitionClassification)
          }
          aria-label="Filter by acquisition method"
        >
          <option value="all">All acquisition methods</option>
          {ACQUISITION_CLASSIFICATION_META.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
        <select
          className={styles.selectField}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as RegistrationStatusFilter)}
          aria-label="Filter by Firestore registration status"
        >
          <option value="all">All registration states</option>
          <option value="unregistered">Unregistered candidates only</option>
          <option value="registered_verified_active">Registered &amp; verified/active</option>
          <option value="registered_draft_or_pending">In Draft / Pending Verification</option>
          <option value="registered_other">Paused / Degraded / Disabled</option>
        </select>
      </div>

      {canManage && sourcesAvailable && onBatchOnboard && (
        <section
          className={styles.libraryIntroCard}
          aria-label="Master source batch onboarding controls"
          data-testid="master-source-batch-toolbar"
        >
          <div className={styles.outcomeTop}>
            <div>
              <h3 className={styles.sectionHeading}>
                Batch Source Onboarding ({summary.unregisteredCount} unregistered of{' '}
                {summary.totalCandidates})
              </h3>
              <p className={styles.sectionSubtext}>
                Select individual sources, all visible sources in a category/group, or onboard all
                eligible missing candidates idempotently. Newly onboarded sources enter{' '}
                <strong>Draft</strong> or <strong>Pending Verification</strong> with unverified
                permissions and never auto-enable crawling.
              </p>
            </div>
            <div className={styles.actionRow}>
              {visibleUnregisteredIds.length > 0 && (
                <button
                  type="button"
                  className={`${styles.btnGhost} ${styles.btnSmall}`}
                  disabled={busyCandidateId !== null}
                  onClick={handleSelectAllVisibleUnregistered}
                >
                  Select visible unregistered ({visibleUnregisteredIds.length})
                </button>
              )}
              {activeSelectedIds.length > 0 && (
                <button
                  type="button"
                  className={`${styles.btnGhost} ${styles.btnSmall}`}
                  disabled={busyCandidateId !== null}
                  onClick={handleClearSelection}
                >
                  Clear selection ({activeSelectedIds.length})
                </button>
              )}
              {onPreviewBatch && (
                <button
                  type="button"
                  className={`${styles.btnSecondary} ${styles.btnSmall}`}
                  disabled={previewBusy || busyCandidateId !== null}
                  onClick={() =>
                    void runPreview(
                      activeSelectedIds.length > 0
                        ? { candidateIds: activeSelectedIds }
                        : groupFilter !== 'all'
                          ? { candidateGroup: groupFilter }
                          : { onboardAllEligible: true }
                    )
                  }
                >
                  {previewBusy
                    ? 'Checking duplicates...'
                    : activeSelectedIds.length > 0
                      ? `Preview ${activeSelectedIds.length} selected`
                      : groupFilter !== 'all'
                        ? `Preview group (${getMasterGroupLabel(groupFilter)})`
                        : 'Preview all missing'}
                </button>
              )}
              {activeSelectedIds.length > 0 ? (
                <>
                  <button
                    type="button"
                    className={`${styles.btnPrimary} ${styles.btnSmall}`}
                    disabled={busyCandidateId !== null}
                    onClick={() =>
                      void runBatchApply({
                        candidateIds: activeSelectedIds,
                        submitForVerificationImmediately: false,
                      })
                    }
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    {busyCandidateId === '__batch__'
                      ? 'Onboarding...'
                      : `Onboard ${activeSelectedIds.length} Selected as Draft`}
                  </button>
                  <button
                    type="button"
                    className={`${styles.btnSecondary} ${styles.btnSmall}`}
                    disabled={busyCandidateId !== null}
                    onClick={() =>
                      void runBatchApply({
                        candidateIds: activeSelectedIds,
                        submitForVerificationImmediately: true,
                      })
                    }
                  >
                    Submit {activeSelectedIds.length} for Verification
                  </button>
                </>
              ) : (
                summary.unregisteredCount > 0 && (
                  <button
                    type="button"
                    className={`${styles.btnPrimary} ${styles.btnSmall}`}
                    disabled={busyCandidateId !== null}
                    onClick={() =>
                      void runBatchApply(
                        groupFilter !== 'all'
                          ? {
                              candidateGroup: groupFilter,
                              submitForVerificationImmediately: false,
                            }
                          : {
                              onboardAllEligible: true,
                              submitForVerificationImmediately: false,
                            }
                      )
                    }
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    {busyCandidateId === '__batch__'
                      ? 'Onboarding...'
                      : groupFilter !== 'all'
                        ? `Onboard All Missing in ${getMasterGroupLabel(groupFilter)}`
                        : `Onboard All Missing (${summary.unregisteredCount}) as Draft`}
                  </button>
                )
              )}
            </div>
          </div>

          {previewError && (
            <div className={styles.backoffCallout} role="alert">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{previewError}</span>
            </div>
          )}

          {batchPreview && (
            <div className={styles.backoffCallout} role="status">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                <strong>Duplicate preview ({batchPreview.targetLifecycleState}):</strong> Evaluated{' '}
                {batchPreview.totalSelected} candidate(s) —{' '}
                <strong>{batchPreview.willCreateCount}</strong> new source(s) will be created,{' '}
                <strong>{batchPreview.duplicateSkippedCount}</strong> existing duplicate(s) will be
                skipped untouched
                {batchPreview.validationFailedCount > 0
                  ? `, ${batchPreview.validationFailedCount} failed validation`
                  : ''}
                .
              </span>
            </div>
          )}
        </section>
      )}

      <div className={styles.actionRow}>
        <span className={styles.fieldHint}>
          Showing {enrichedCandidates.length} of {MASTER_SOURCE_CANDIDATES.length} official source
          candidates
        </span>
      </div>

      {enrichedCandidates.length === 0 ? (
        <ExperienceState
          kind="no-search-results"
          variant="section"
          title="No master library candidates match these filters"
          description="Clear one or more filters or search terms to inspect the full candidate directory."
          secondaryActionLabel={hasActiveFilters ? 'Reset library filters' : undefined}
          onSecondaryAction={hasActiveFilters ? resetFilters : undefined}
        />
      ) : (
        <div className={styles.libraryCardsGrid}>
          {enrichedCandidates.map(({ candidate, match }) =>
            renderCandidateCard(candidate, match)
          )}
        </div>
      )}
    </div>
  );
}
