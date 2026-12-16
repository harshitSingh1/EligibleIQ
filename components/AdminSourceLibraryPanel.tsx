'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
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
  EMPLOYER_DISCOVERY_SEGMENTS,
  getAtsProviderDisplayLabel,
  getDiscoveryLifecycleLabel,
  getDiscoverySegmentLabel,
  isSupportedAutomatedAtsProvider,
  type DiscoveryIndiaRelevanceHint,
  type DiscoveryLifecycleState,
  type EmployerDiscoverySegment,
} from '@/lib/ingestion/employer-ats-discovery';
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

export const DEFAULT_LIBRARY_PAGE_SIZE = 24;

export type RegistrationStatusFilter =
  | 'all'
  | 'unregistered'
  | 'registered_verified_active'
  | 'registered_draft_or_pending'
  | 'registered_other';

export interface MasterLibraryFilterCriteria {
  groupFilter: 'all' | MasterSourceCandidateGroup;
  segmentFilter: 'all' | EmployerDiscoverySegment;
  providerFilter: 'all' | string;
  indiaRelevanceFilter: 'all' | DiscoveryIndiaRelevanceHint;
  lifecycleFilter: 'all' | DiscoveryLifecycleState;
  categoryFilter: 'all' | OpportunityCategory;
  orgTypeFilter: 'all' | SourceTaxonomyCategorySlug;
  geoFilter: 'all' | MasterSourceGeographicScope;
  methodFilter: 'all' | SourceAcquisitionClassification;
  statusFilter: RegistrationStatusFilter;
  search: string;
}

export interface EnrichedLibraryCandidate {
  candidate: MasterSourceCandidate;
  match: ReturnType<typeof matchMasterCandidateToDurableSources>;
}

const INDIA_RELEVANCE_OPTIONS: ReadonlyArray<{
  value: DiscoveryIndiaRelevanceHint;
  label: string;
}> = [
  { value: 'india_based', label: 'India-based office / hybrid / onsite' },
  { value: 'remote_india', label: 'Remote - India' },
  { value: 'global_remote_india_eligible', label: 'Global Remote (India Eligible)' },
  { value: 'international_india_eligible', label: 'International (Explicit India / Relocation Eligible)' },
  { value: 'geographic_eligibility_unknown', label: 'Geographic Eligibility Unknown' },
  { value: 'not_india_relevant', label: 'Not India Relevant' },
];

export function filterMasterLibraryCandidates(
  candidates: readonly MasterSourceCandidate[],
  durableSources: DurableSourceDocument[],
  sourcesAvailable: boolean,
  filters: MasterLibraryFilterCriteria
): EnrichedLibraryCandidate[] {
  const query = filters.search.trim().toLowerCase();

  return candidates
    .map((candidate) => ({
      candidate,
      match: sourcesAvailable
        ? matchMasterCandidateToDurableSources(candidate, durableSources)
        : ({ status: 'unregistered', matchedSource: null, matchBasis: null } as const),
    }))
    .filter(({ candidate, match }) => {
      if (filters.groupFilter !== 'all' && candidate.candidateGroup !== filters.groupFilter) {
        return false;
      }
      if (filters.segmentFilter !== 'all' && candidate.employerSegment !== filters.segmentFilter) {
        return false;
      }
      if (filters.providerFilter !== 'all') {
        const providerSlug = (candidate.atsProviderName || candidate.atsProvider || '').toLowerCase();
        if (providerSlug !== filters.providerFilter.toLowerCase()) return false;
      }
      if (
        filters.indiaRelevanceFilter !== 'all' &&
        candidate.indiaRelevanceHint !== filters.indiaRelevanceFilter
      ) {
        return false;
      }
      if (
        filters.lifecycleFilter !== 'all' &&
        candidate.discoveryLifecycleState !== filters.lifecycleFilter
      ) {
        return false;
      }
      if (
        filters.categoryFilter !== 'all' &&
        !candidate.supportedOpportunityCategories.includes(filters.categoryFilter)
      ) {
        return false;
      }
      if (filters.orgTypeFilter !== 'all' && candidate.sourceCategory !== filters.orgTypeFilter) {
        return false;
      }
      if (filters.geoFilter !== 'all' && candidate.geographicScope !== filters.geoFilter) {
        return false;
      }
      if (
        filters.methodFilter !== 'all' &&
        candidate.acquisitionClassification !== filters.methodFilter
      ) {
        return false;
      }
      if (filters.statusFilter !== 'all' && match.status !== filters.statusFilter) {
        return false;
      }

      if (query) {
        const hay = [
          candidate.sourceName,
          candidate.organization,
          ...(candidate.aliases || []),
          candidate.id,
          candidate.deterministicSourceId,
          candidate.atsBoardId || '',
          candidate.atsProviderName || candidate.atsProvider || '',
          candidate.employerSegment || '',
          candidate.officialDiscoveryUrl,
          candidate.officialWebsiteUrl,
          candidate.earlyCareerHiringEvidence || '',
          candidate.onboardingNotes,
          candidate.accessRestrictions,
          ...(candidate.evidenceUrls || []),
          ...candidate.supportedOpportunityCategories,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
}

export function paginateLibraryCandidates<T>(
  items: readonly T[],
  page: number,
  pageSize: number = DEFAULT_LIBRARY_PAGE_SIZE
): {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
} {
  const safeSize = Math.max(1, pageSize);
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const safePage = Math.max(1, Math.min(page, totalPages));
  const startIndex = (safePage - 1) * safeSize;
  const endIndex = Math.min(totalItems, startIndex + safeSize);
  return {
    items: items.slice(startIndex, endIndex),
    page: safePage,
    pageSize: safeSize,
    totalItems,
    totalPages,
    startIndex,
    endIndex,
  };
}

function getIndiaRelevanceLabel(hint: DiscoveryIndiaRelevanceHint | undefined): string {
  if (!hint) return 'Not specified';
  return INDIA_RELEVANCE_OPTIONS.find((o) => o.value === hint)?.label || hint.replace(/_/g, ' ');
}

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
  const [segmentFilter, setSegmentFilter] = useState<'all' | EmployerDiscoverySegment>('all');
  const [providerFilter, setProviderFilter] = useState<'all' | string>('all');
  const [indiaRelevanceFilter, setIndiaRelevanceFilter] = useState<'all' | DiscoveryIndiaRelevanceHint>('all');
  const [lifecycleFilter, setLifecycleFilter] = useState<'all' | DiscoveryLifecycleState>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | OpportunityCategory>('all');
  const [orgTypeFilter, setOrgTypeFilter] = useState<'all' | SourceTaxonomyCategorySlug>('all');
  const [geoFilter, setGeoFilter] = useState<'all' | MasterSourceGeographicScope>('all');
  const [methodFilter, setMethodFilter] = useState<'all' | SourceAcquisitionClassification>('all');
  const [statusFilter, setStatusFilter] = useState<RegistrationStatusFilter>('all');
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const summary = useMemo(
    () =>
      computeMasterLibraryCoverageSummary(durableSources, {
        sourcesAvailable,
      }),
    [durableSources, sourcesAvailable]
  );

  const enrichedCandidates = useMemo(
    () =>
      filterMasterLibraryCandidates(MASTER_SOURCE_CANDIDATES, durableSources, sourcesAvailable, {
        groupFilter,
        segmentFilter,
        providerFilter,
        indiaRelevanceFilter,
        lifecycleFilter,
        categoryFilter,
        orgTypeFilter,
        geoFilter,
        methodFilter,
        statusFilter,
        search,
      }),
    [
      durableSources,
      sourcesAvailable,
      groupFilter,
      segmentFilter,
      providerFilter,
      indiaRelevanceFilter,
      lifecycleFilter,
      categoryFilter,
      orgTypeFilter,
      geoFilter,
      methodFilter,
      statusFilter,
      search,
    ]
  );

  const paginated = useMemo(
    () => paginateLibraryCandidates(enrichedCandidates, currentPage, DEFAULT_LIBRARY_PAGE_SIZE),
    [enrichedCandidates, currentPage]
  );

  const hasActiveFilters = Boolean(
    groupFilter !== 'all' ||
      segmentFilter !== 'all' ||
      providerFilter !== 'all' ||
      indiaRelevanceFilter !== 'all' ||
      lifecycleFilter !== 'all' ||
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

  const toggleExpandCandidate = (candidateId: string) => {
    setExpandedIds((prev) => ({
      ...prev,
      [candidateId]: !prev[candidateId],
    }));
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
    setSegmentFilter('all');
    setProviderFilter('all');
    setIndiaRelevanceFilter('all');
    setLifecycleFilter('all');
    setCategoryFilter('all');
    setOrgTypeFilter('all');
    setGeoFilter('all');
    setMethodFilter('all');
    setStatusFilter('all');
    setSearch('');
    setCurrentPage(1);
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
          Endpoint Unresolved
        </span>
      );
    }
    return (
      <span className={`${styles.statusTag} ${styles.statusActive}`}>
        <Globe className="w-3.5 h-3.5" />
        Official URL Confirmed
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
          Firestore Sync Unavailable
        </span>
      );
    }
    switch (match.status) {
      case 'registered_verified_active':
        return (
          <span className={`${styles.statusTag} ${styles.statusActive}`}>
            <CheckCircle2 className="w-3.5 h-3.5" />
            Registered: {match.matchedSource.lifecycleState}
          </span>
        );
      case 'registered_draft_or_pending':
        return (
          <span className={`${styles.statusTag} ${styles.statusPending}`}>
            <Clock className="w-3.5 h-3.5" />
            In Governance: {match.matchedSource.lifecycleState}
          </span>
        );
      case 'registered_other':
        return (
          <span className={`${styles.statusTag} ${styles.statusAttention}`}>
            <ShieldAlert className="w-3.5 h-3.5" />
            Registered: {match.matchedSource.lifecycleState}
          </span>
        );
      default:
        return (
          <span className={`${styles.statusTag} ${styles.statusMuted}`}>
            <PlusCircle className="w-3.5 h-3.5" />
            Unregistered Lead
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
    const isExpanded = Boolean(expandedIds[candidate.id]);
    const providerSlug = candidate.atsProviderName || candidate.atsProvider || null;
    const supportedConnector = isSupportedAutomatedAtsProvider(providerSlug);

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
            <div className={styles.libraryTypoMeta}>
              <span>{candidate.organization}</span>
              <span>·</span>
              <span>{getMasterGroupLabel(candidate.candidateGroup)}</span>
              {candidate.employerSegment && (
                <>
                  <span>·</span>
                  <span>{getDiscoverySegmentLabel(candidate.employerSegment)}</span>
                </>
              )}
              <span>·</span>
              <span>{candidate.geographicScope}</span>
            </div>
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
            {providerSlug && (
              <span className={styles.categoryChip}>
                {getAtsProviderDisplayLabel(providerSlug)} (
                {supportedConnector ? 'Supported Connector' : 'Unsupported / Manual'})
              </span>
            )}
          </div>

          <div className={styles.libraryMetaPair}>
            <div className={styles.metaCell}>
              <span className={styles.metaLabel}>Lifecycle &amp; India Eligibility</span>
              <span className={styles.metaValue}>
                {getDiscoveryLifecycleLabel(candidate.discoveryLifecycleState)} ·{' '}
                {getIndiaRelevanceLabel(candidate.indiaRelevanceHint)}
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

          {candidate.unsupportedProviderReason && (
            <div className={styles.libraryRestrictionNote}>
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                <strong>Connector status:</strong> {candidate.unsupportedProviderReason}
              </span>
            </div>
          )}

          {!candidate.unsupportedProviderReason && (
            <div className={styles.libraryRestrictionNote}>
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                <strong>Access &amp; safety posture:</strong> {candidate.accessRestrictions} (
                {getEndpointConfidenceLabel(candidate.endpointConfidence)}).
              </span>
            </div>
          )}

          {isExpanded && (
            <div className={styles.libraryInspectorDrawer} data-testid={`inspector-${candidate.id}`}>
              <div>
                <strong>Acquisition method:</strong>{' '}
                {getAcquisitionClassificationLabel(candidate.acquisitionClassification)} ·{' '}
                <strong>Org type:</strong> {getSourceCategoryLabel(candidate.sourceCategory)}
              </div>
              <div>
                <strong>Supported categories:</strong>{' '}
                {candidate.supportedOpportunityCategories.join(', ')}
              </div>
              {candidate.aliases && candidate.aliases.length > 0 && (
                <div>
                  <strong>Known aliases:</strong> {candidate.aliases.join(', ')}
                </div>
              )}
              <div>
                <strong>Discovery provenance:</strong> Discovered {candidate.discoveredOn || '2026-12-16'}{' '}
                via {candidate.discoveryMethod || 'curated_library'} · Outcome:{' '}
                <code>{candidate.verificationOutcome || 'not_run'}</code>
              </div>
              <div>
                <strong>Live probe timestamps:</strong> Attempt:{' '}
                {candidate.lastVerificationAttemptAt || 'Not run yet'} · Verified API:{' '}
                {candidate.lastSuccessfulApiVerificationAt ||
                  candidate.liveVerifiedSnapshot?.verifiedOn ||
                  'Not run yet'}
                {candidate.liveVerifiedSnapshot
                  ? ` (${candidate.liveVerifiedSnapshot.totalOpenJobs} total / ${candidate.liveVerifiedSnapshot.indiaRelevantJobs} India-relevant on snapshot date)`
                  : ''}
              </div>
              {candidate.earlyCareerHiringEvidence && (
                <div>
                  <strong>Early-career evidence:</strong> {candidate.earlyCareerHiringEvidence}
                </div>
              )}
              {candidate.failureReason && (
                <div>
                  <strong>Last failure reason:</strong> {candidate.failureReason}
                </div>
              )}
              {candidate.migrationNotes && candidate.migrationNotes.length > 0 && (
                <div>
                  <strong>ATS migration notes:</strong> {candidate.migrationNotes.join(' ')}
                </div>
              )}
              <div>
                <strong>Evidence links ({candidate.evidenceUrls.length}):</strong>
                <ul className={styles.libraryEvidenceList}>
                  {candidate.evidenceUrls.map((url) => (
                    <li key={url}>
                      <a href={url} target="_blank" rel="noopener noreferrer" className={styles.sourceDomain}>
                        {url}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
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

          <div className={styles.actionRow}>
            <button
              type="button"
              className={`${styles.btnGhost} ${styles.btnSmall}`}
              onClick={() => toggleExpandCandidate(candidate.id)}
              aria-expanded={isExpanded}
            >
              {isExpanded ? (
                <>
                  Hide Details <ChevronUp className="w-3.5 h-3.5" />
                </>
              ) : (
                <>
                  Inspect Evidence <ChevronDown className="w-3.5 h-3.5" />
                </>
              )}
            </button>
            <a
              href={candidate.officialWebsiteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`${styles.btnGhost} ${styles.btnSmall}`}
            >
              Official Domain <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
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
              Master Official Source Library ({summary.totalCandidates} Catalogued Candidates)
            </h2>
            <p className={styles.sectionSubtext}>
              Governed catalog separating previously verified candidates from new discovery leads,
              API probe status from owner permission approval, and supported ATS feeds from
              unsupported portals. Every newly onboarded lead enters Firestore{' '}
              <code>/sources</code> in <strong>Draft</strong> or{' '}
              <strong>Pending Verification</strong> and never auto-enables ingestion.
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
                  'Authoritative Firestore /sources registry is currently unavailable; live registration counts are omitted and quick onboarding is paused to prevent duplicate writes.'}
            </span>
          </div>
        )}

        <div className={styles.libraryStatsRow}>
          <div className={styles.libraryStatBox}>
            <span className={styles.metaLabel}>Catalogued vs Discovered</span>
            <span className={styles.metaValue}>
              {summary.totalCandidates} total ({summary.previouslyCataloguedCount} baseline ·{' '}
              {summary.newlyDiscoveredCount} new leads)
            </span>
            <span className={styles.fieldHint}>
              {summary.uniqueEmployersCount} unique employers · {summary.uniqueAtsBoardsCount} ATS/career entries
            </span>
          </div>
          <div className={styles.libraryStatBox}>
            <span className={styles.metaLabel}>API Verification &amp; Connectors</span>
            <span className={styles.metaValue}>
              {summary.apiVerifiedCount} API-verified · {summary.supportedAtsConnectorsCount}{' '}
              supported ATS
            </span>
            <span className={styles.fieldHint}>
              {summary.unsupportedProviderCount} unsupported ATS/portals tracked link-only
            </span>
          </div>
          <div className={styles.libraryStatBox}>
            <span className={styles.metaLabel}>Permissions &amp; Active Registry</span>
            <span className={styles.metaValue}>
              {sourcesAvailable
                ? `${summary.permissionApprovedCount ?? 0} permission-approved · ${summary.activeSourcesCount ?? 0} active`
                : 'Firestore status unavailable'}
            </span>
            <span className={styles.fieldHint}>
              {sourcesAvailable
                ? `${summary.registeredVerifiedActiveCount} verified/active · ${summary.registeredDraftPendingCount} draft/pending · ${summary.unregisteredCount} unregistered`
                : 'Live Firestore approval counts require registry sync'}
            </span>
          </div>
          <div className={styles.libraryStatBox}>
            <span className={styles.metaLabel}>India &amp; Early-Career Scope</span>
            <span className={styles.metaValue}>
              {summary.indiaRelevantCount} India-relevant · {summary.earlyCareerEvidenceCount}{' '}
              early-career evidenced
            </span>
            <span className={styles.fieldHint}>
              {summary.unresolvedEndpointCount} unresolved endpoints ·{' '}
              {summary.ownershipVerifiedCount} confirmed official URLs
            </span>
          </div>
        </div>

        {/* Group Filter Strip */}
        <div className={styles.libraryGroupStrip} role="group" aria-label="Filter by source group">
          <button
            type="button"
            className={`${styles.libraryGroupPill} ${
              groupFilter === 'all' ? styles.libraryGroupPillActive : ''
            }`}
            onClick={() => {
              setGroupFilter('all');
              setCurrentPage(1);
            }}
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
              onClick={() => {
                setGroupFilter(grp.group);
                setCurrentPage(1);
              }}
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
          onChange={(e) => {
            setSearch(e.target.value);
            setCurrentPage(1);
          }}
          placeholder="Search employer, alias, board ID, provider, domain..."
          aria-label="Search master source library"
        />
        <select
          className={styles.selectField}
          value={segmentFilter}
          onChange={(e) => {
            setSegmentFilter(e.target.value as 'all' | EmployerDiscoverySegment);
            setCurrentPage(1);
          }}
          aria-label="Filter by employer segment"
        >
          <option value="all">All employer segments</option>
          {EMPLOYER_DISCOVERY_SEGMENTS.map((seg) => (
            <option key={seg.id} value={seg.id}>
              {seg.label}
            </option>
          ))}
        </select>
        <select
          className={styles.selectField}
          value={providerFilter}
          onChange={(e) => {
            setProviderFilter(e.target.value);
            setCurrentPage(1);
          }}
          aria-label="Filter by ATS provider"
        >
          <option value="all">All ATS &amp; portal providers</option>
          {summary.byProvider.map((p) => (
            <option key={p.provider} value={p.provider}>
              {p.label} ({p.total}) {p.supportedConnector ? '· Supported' : '· Link-only'}
            </option>
          ))}
        </select>
        <select
          className={styles.selectField}
          value={indiaRelevanceFilter}
          onChange={(e) => {
            setIndiaRelevanceFilter(e.target.value as 'all' | DiscoveryIndiaRelevanceHint);
            setCurrentPage(1);
          }}
          aria-label="Filter by India relevance classification"
        >
          <option value="all">All India relevance levels</option>
          {INDIA_RELEVANCE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <select
          className={styles.selectField}
          value={lifecycleFilter}
          onChange={(e) => {
            setLifecycleFilter(e.target.value as 'all' | DiscoveryLifecycleState);
            setCurrentPage(1);
          }}
          aria-label="Filter by discovery verification lifecycle"
        >
          <option value="all">All verification lifecycles</option>
          {summary.byDiscoveryLifecycle.map((lc) => (
            <option key={lc.state} value={lc.state}>
              {lc.label} ({lc.total})
            </option>
          ))}
        </select>
        <select
          className={styles.selectField}
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as RegistrationStatusFilter);
            setCurrentPage(1);
          }}
          aria-label="Filter by Firestore registration status"
        >
          <option value="all">All registration states</option>
          <option value="unregistered">Unregistered leads only</option>
          <option value="registered_verified_active">Registered &amp; verified/active</option>
          <option value="registered_draft_or_pending">In Draft / Pending Verification</option>
          <option value="registered_other">Paused / Degraded / Disabled</option>
        </select>
        <select
          className={styles.selectField}
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value as 'all' | OpportunityCategory);
            setCurrentPage(1);
          }}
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
          onChange={(e) => {
            setOrgTypeFilter(e.target.value as 'all' | SourceTaxonomyCategorySlug);
            setCurrentPage(1);
          }}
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
          onChange={(e) => {
            setGeoFilter(e.target.value as 'all' | MasterSourceGeographicScope);
            setCurrentPage(1);
          }}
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
          onChange={(e) => {
            setMethodFilter(e.target.value as 'all' | SourceAcquisitionClassification);
            setCurrentPage(1);
          }}
          aria-label="Filter by acquisition method"
        >
          <option value="all">All acquisition methods</option>
          {ACQUISITION_CLASSIFICATION_META.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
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
                {batchPreview.totalSelected} candidate(s):{' '}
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
          Showing {paginated.totalItems === 0 ? 0 : paginated.startIndex + 1} to{' '}
          {paginated.endIndex} of {paginated.totalItems} matching candidates (
          {MASTER_SOURCE_CANDIDATES.length} total catalogued)
        </span>
      </div>

      {paginated.items.length === 0 ? (
        <ExperienceState
          kind="no-search-results"
          variant="section"
          title="No master library candidates match these filters"
          description="Clear one or more filters or search terms to inspect the full candidate directory."
          secondaryActionLabel={hasActiveFilters ? 'Reset library filters' : undefined}
          onSecondaryAction={hasActiveFilters ? resetFilters : undefined}
        />
      ) : (
        <>
          <div className={styles.libraryCardsGrid}>
            {paginated.items.map(({ candidate, match }) =>
              renderCandidateCard(candidate, match)
            )}
          </div>

          {paginated.totalPages > 1 && (
            <div className={styles.libraryPaginationBar} aria-label="Library pagination">
              <span className={styles.fieldHint}>
                Page {paginated.page} of {paginated.totalPages} · {paginated.pageSize} per page
              </span>
              <div className={styles.actionRow}>
                <button
                  type="button"
                  className={`${styles.btnSecondary} ${styles.btnSmall}`}
                  disabled={paginated.page <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Previous
                </button>
                <button
                  type="button"
                  className={`${styles.btnSecondary} ${styles.btnSmall}`}
                  disabled={paginated.page >= paginated.totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(paginated.totalPages, p + 1))}
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
