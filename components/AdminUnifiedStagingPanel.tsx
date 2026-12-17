'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import AdminSourceStagingQueue, {
  type ResolveStagingItemPayload,
} from './AdminSourceStagingQueue';
import { indexRawRecordsByIdentity } from '@/lib/admin/source-studio';
import {
  buildUnifiedStagingQueryParams,
  classifyModerationApiFailure,
  summarizeAvailabilityGaps,
  type ModerationApiFailureSummary,
  type ModerationInboxAvailability,
} from '@/lib/admin/moderation-staging-ui';
import type {
  PersistedVerificationAssessment,
  VerificationReadiness,
} from '@/lib/ingestion/evidence-verification';
import type {
  DurableIngestionStagingItem,
  DurableRawRecordDocument,
  DurableStagingProposalKind,
  DurableStagingStatus,
  StagingCountsSummary,
} from '@/lib/ingestion/durable-firestore-store';

interface StagingPaginationPayload {
  pageSize: number;
  hasMore: boolean;
  nextCursor: string | null;
  truncated: boolean;
  counts: StagingCountsSummary;
}

interface VerificationSummaryCounts {
  total: number;
  readyForHumanReview: number;
  needsEvidence: number;
  blocked: number;
  fresh: number;
  stale: number;
  capturedOnly: number;
  notVerified: number;
}

interface StagingSnapshotState {
  stagingItems: DurableIngestionStagingItem[];
  rawRecords: DurableRawRecordDocument[];
  evidenceAssessmentByStagingId?: Record<string, PersistedVerificationAssessment>;
  verificationSummary?: VerificationSummaryCounts | null;
  pagination: StagingPaginationPayload | null;
  availability: ModerationInboxAvailability | null;
}

interface CursorNavigationState {
  filterKey: string;
  cursor: string | null;
  cursorStack: Array<string | null>;
}

export default function AdminUnifiedStagingPanel({
  getToken,
  canModerate,
  canPublish,
  onReviewed,
  proposalKindFilter,
  sources = [],
  onCountsUpdated,
}: {
  getToken: () => Promise<string>;
  canModerate: boolean;
  canPublish: boolean;
  onReviewed: () => void;
  proposalKindFilter?: 'all' | DurableStagingProposalKind;
  sources?: Array<{ id: string; name: string }>;
  onCountsUpdated?: (
    counts: StagingCountsSummary | null,
    availability?: ModerationInboxAvailability | null
  ) => void;
}) {
  const callbacks = useRef({ getToken, onReviewed, onCountsUpdated });
  useEffect(() => {
    callbacks.current = { getToken, onReviewed, onCountsUpdated };
  }, [getToken, onReviewed, onCountsUpdated]);

  const [statusFilter, setStatusFilter] = useState<'all' | DurableStagingStatus>('pending_review');
  const [localProposalKind, setLocalProposalKind] = useState<
    'all' | DurableStagingProposalKind
  >(proposalKindFilter ?? 'all');
  const [readinessFilter, setReadinessFilter] = useState<'all' | VerificationReadiness>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [searchInput, setSearchInput] = useState<string>('');
  const [appliedSearch, setAppliedSearch] = useState<string>('');
  const [pageSize, setPageSize] = useState<number>(20);
  const [refreshTick, setRefreshTick] = useState<number>(0);

  const effectiveProposalKind: 'all' | DurableStagingProposalKind =
    proposalKindFilter ?? localProposalKind;
  const isLockedProposalKind =
    proposalKindFilter !== undefined && proposalKindFilter !== 'all';

  const currentFilterKey = `${effectiveProposalKind}|${statusFilter}|${readinessFilter}|${sourceFilter}|${appliedSearch}|${pageSize}`;

  const [cursorNav, setCursorNav] = useState<CursorNavigationState>({
    filterKey: currentFilterKey,
    cursor: null,
    cursorStack: [],
  });

  const activeCursor =
    cursorNav.filterKey === currentFilterKey ? cursorNav.cursor : null;
  const activeCursorStack =
    cursorNav.filterKey === currentFilterKey ? cursorNav.cursorStack : [];

  const [snapshot, setSnapshot] = useState<StagingSnapshotState | null>(null);
  const [isFetching, setIsFetching] = useState<boolean>(false);
  const [failureBanner, setFailureBanner] = useState<ModerationApiFailureSummary | null>(null);
  const [notice, setNotice] = useState<string>('');
  const [busy, setBusy] = useState<string | null>(null);
  const [assessingId, setAssessingId] = useState<string | null>(null);

  const reviewLock = useRef(false);
  const mounted = useRef(false);
  const latestRequestIdRef = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const requestId = ++latestRequestIdRef.current;

    const queryParams = buildUnifiedStagingQueryParams({
      status: statusFilter,
      proposalKind: effectiveProposalKind,
      verificationReadiness: readinessFilter,
      sourceId: sourceFilter,
      search: appliedSearch,
      cursor: activeCursor,
      pageSize,
    });

    void (async () => {
      try {
        await Promise.resolve();
        if (controller.signal.aborted || requestId !== latestRequestIdRef.current) return;
        setIsFetching(true);
        setFailureBanner(null);

        const token = await callbacks.current.getToken();
        const response = await fetch(`/api/v1/admin/moderation?${queryParams.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
          signal: controller.signal,
        });
        const json = await response.json().catch(() => null);
        if (controller.signal.aborted || requestId !== latestRequestIdRef.current) return;

        if (!response.ok) {
          const failure = classifyModerationApiFailure(response.status, json?.error);
          setFailureBanner(failure);
          return;
        }

        const inbox = json?.data?.inbox;
        const availability: ModerationInboxAvailability | null = inbox?.availability ?? null;
        if (!inbox || !availability?.staging || !Array.isArray(inbox.stagingItems)) {
          setFailureBanner({
            kind: 'unavailable',
            title: 'Authoritative staging records unavailable',
            message:
              'The server could not load private staging records. Previously displayed records remain unchanged.',
            allowRetry: true,
            shouldReloadQueue: false,
          });
          return;
        }

        const nextSnapshot: StagingSnapshotState = {
          stagingItems: inbox.stagingItems,
          rawRecords: Array.isArray(inbox.rawRecords) ? inbox.rawRecords : [],
          evidenceAssessmentByStagingId:
            inbox.evidenceAssessmentByStagingId &&
            typeof inbox.evidenceAssessmentByStagingId === 'object'
              ? inbox.evidenceAssessmentByStagingId
              : {},
          verificationSummary: inbox.verificationSummary ?? null,
          pagination: inbox.stagingPagination ?? null,
          availability,
        };
        setSnapshot(nextSnapshot);
        callbacks.current.onCountsUpdated?.(
          inbox.stagingPagination?.counts ?? null,
          availability
        );
      } catch {
        if (controller.signal.aborted || requestId !== latestRequestIdRef.current) return;
        setFailureBanner({
          kind: 'unknown',
          title: 'Unable to load the staging queue',
          message:
            'Network or authorization failure while fetching staged records. No records have been changed.',
          allowRetry: true,
          shouldReloadQueue: false,
        });
      } finally {
        if (!controller.signal.aborted && requestId === latestRequestIdRef.current) {
          setIsFetching(false);
        }
      }
    })();

    return () => controller.abort();
  }, [
    statusFilter,
    effectiveProposalKind,
    readinessFilter,
    sourceFilter,
    appliedSearch,
    activeCursor,
    pageSize,
    refreshTick,
  ]);

  const rawRecordsByIdentity = useMemo(
    () => indexRawRecordsByIdentity(snapshot?.rawRecords ?? []),
    [snapshot]
  );

  const availabilityGap = useMemo(
    () => summarizeAvailabilityGaps(snapshot?.availability),
    [snapshot?.availability]
  );

  const resetToFirstPage = (nextFilterKey = currentFilterKey) => {
    setCursorNav({
      filterKey: nextFilterKey,
      cursor: null,
      cursorStack: [],
    });
  };

  async function resolve(payload: ResolveStagingItemPayload): Promise<boolean> {
    if (
      reviewLock.current ||
      !canModerate ||
      (payload.decision === 'approve_and_publish' && !canPublish)
    ) {
      return false;
    }

    reviewLock.current = true;
    setBusy(payload.stagingId);
    setNotice('');
    setFailureBanner(null);

    try {
      const token = await callbacks.current.getToken();
      const response = await fetch('/api/v1/admin/ingestion', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'review_durable_staging_item', ...payload }),
      });
      const json = await response.json().catch(() => null);

      if (!response.ok || !(json?.success || json?.ok)) {
        const failure = classifyModerationApiFailure(response.status, json?.error);
        if (mounted.current) {
          setFailureBanner(failure);
          if (failure.shouldReloadQueue) {
            setRefreshTick((n) => n + 1);
            callbacks.current.onReviewed();
          }
        }
        return false;
      }

      if (mounted.current) {
        setNotice(
          payload.decision === 'approve_and_publish'
            ? 'Approved and published staged record to the verified catalogue. Refreshing queue.'
            : 'Rejection recorded in audit log. Refreshing queue.'
        );
        setRefreshTick((n) => n + 1);
        callbacks.current.onReviewed();
      }
      return true;
    } catch {
      if (mounted.current) {
        setFailureBanner({
          kind: 'unknown',
          title: 'Review outcome could not be confirmed',
          message:
            'Unable to confirm the moderation response from Firestore. Refresh before retrying.',
          allowRetry: true,
          shouldReloadQueue: false,
        });
      }
      return false;
    } finally {
      reviewLock.current = false;
      if (mounted.current) setBusy(null);
    }
  }

  async function assessEvidence(params: {
    stagingId?: string;
    stagingIds?: string[];
    verifyLive: boolean;
    persist: boolean;
    expectedUpdatedAt?: string | null;
    expectedContentHash?: string | null;
    expectedMaterialChangeHash?: string | null;
  }): Promise<boolean> {
    if (!canModerate || assessingId !== null || busy !== null) {
      return false;
    }
    const targetIds = params.stagingIds?.length
      ? params.stagingIds.slice(0, 25)
      : params.stagingId
        ? [params.stagingId]
        : [];
    if (targetIds.length === 0) return false;

    const busyKey = params.stagingIds?.length ? '__batch__' : targetIds[0];
    setAssessingId(busyKey);
    setNotice('');
    setFailureBanner(null);

    try {
      const token = await callbacks.current.getToken();
      const response = await fetch('/api/v1/admin/moderation', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'assess_evidence_verification',
          targetKind: 'staging_item',
          ...(params.stagingIds?.length
            ? { stagingIds: targetIds }
            : { stagingId: targetIds[0] }),
          verifyLive: params.verifyLive,
          authorizeLiveVerification: params.verifyLive,
          persist: params.persist,
          mode: params.persist ? 'apply' : 'dry_run',
          expectedUpdatedAt: params.expectedUpdatedAt ?? undefined,
          expectedContentHash: params.expectedContentHash ?? undefined,
          expectedMaterialChangeHash: params.expectedMaterialChangeHash ?? undefined,
        }),
      });
      const json = await response.json().catch(() => null);

      if (!response.ok || !(json?.success || json?.ok)) {
        const failure = classifyModerationApiFailure(response.status, json?.error);
        if (mounted.current) {
          setFailureBanner(failure);
          if (failure.shouldReloadQueue) {
            setRefreshTick((n) => n + 1);
          }
        }
        return false;
      }

      const returnedAssessments: PersistedVerificationAssessment[] = Array.isArray(
        json?.data?.assessments
      )
        ? json.data.assessments
        : [];

      if (mounted.current) {
        setSnapshot((prev) => {
          if (!prev) return prev;
          const merged = { ...(prev.evidenceAssessmentByStagingId ?? {}) };
          for (const assessment of returnedAssessments) {
            if (assessment.targetId) {
              merged[assessment.targetId] = assessment;
            }
          }
          return {
            ...prev,
            evidenceAssessmentByStagingId: merged,
          };
        });
        const evaluatedCount = returnedAssessments.length;
        const persistedCount = Number(json?.data?.persistedCount ?? 0);
        setNotice(
          params.verifyLive
            ? `Live source check audited ${evaluatedCount} record(s) (${persistedCount} private assessment(s) saved).`
            : `Offline 10-point evidence audit evaluated ${evaluatedCount} record(s) (${persistedCount} private assessment(s) saved).`
        );
      }
      return true;
    } catch {
      if (mounted.current) {
        setFailureBanner({
          kind: 'unknown',
          title: 'Evidence verification request did not complete',
          message:
            'Unable to confirm the automated evidence assessment response. No catalogue records were changed.',
          allowRetry: true,
          shouldReloadQueue: false,
        });
      }
      return false;
    } finally {
      if (mounted.current) setAssessingId(null);
    }
  }

  const initialLoading = snapshot === null && failureBanner === null;
  const refreshing = isFetching && snapshot !== null;
  const counts = snapshot?.pagination?.counts ?? null;
  const pageNumber = activeCursorStack.length + 1;

  return (
    <section className="support-surface p-4 space-y-4" aria-label="Staged ingestion moderation">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-sm text-[var(--sw-ink)]">
            Staged ingestion review
          </h2>
          <p className="text-xs text-[var(--sw-muted)] mt-0.5">
            Cursor-paginated private staging candidates and material changes. Publication updates
            the authoritative catalogue and public projection inside a single Firestore transaction.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-[11px] text-[var(--sw-muted)] flex items-center gap-1.5">
            <span>Per page</span>
            <select
              value={pageSize}
              onChange={(e) => {
                const nextSize = Number(e.target.value) || 20;
                setPageSize(nextSize);
                resetToFirstPage(
                  `${effectiveProposalKind}|${statusFilter}|${readinessFilter}|${sourceFilter}|${appliedSearch}|${nextSize}`
                );
              }}
              className="rounded-lg border border-[var(--sw-border)] bg-[var(--sw-surface)] px-2 py-1 text-xs text-[var(--sw-ink)]"
              aria-label="Staging records per page"
            >
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </label>
          {canModerate && snapshot && snapshot.stagingItems.length > 0 && (
            <button
              type="button"
              disabled={initialLoading || refreshing || busy !== null || assessingId !== null}
              onClick={() =>
                void assessEvidence({
                  stagingIds: snapshot.stagingItems.slice(0, 25).map((item) => item.id),
                  verifyLive: false,
                  persist: true,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sw-border)] bg-[var(--sw-surface)] hover:bg-[var(--sw-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--sw-ink)] cursor-pointer disabled:opacity-50"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {assessingId === '__batch__' ? 'Assessing...' : 'Assess visible offline'}
            </button>
          )}
          <button
            type="button"
            disabled={initialLoading || refreshing || busy !== null || assessingId !== null}
            onClick={() => setRefreshTick((n) => n + 1)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sw-border)] bg-[var(--sw-surface)] hover:bg-[var(--sw-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--sw-ink)] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Refreshing...' : 'Refresh queue'}
          </button>
        </div>
      </div>

      {/* Server-side query filters */}
      <form
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          const trimmed = searchInput.trim();
          setAppliedSearch(trimmed);
          resetToFirstPage(
            `${effectiveProposalKind}|${statusFilter}|${readinessFilter}|${sourceFilter}|${trimmed}|${pageSize}`
          );
        }}
      >
        <div className="sm:col-span-2 flex items-center gap-1.5">
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Filter title, organization, URL, or ID..."
            aria-label="Search server staging records"
            className="w-full rounded-lg border border-[var(--sw-border)] bg-[var(--sw-bg)] px-3 py-1.5 text-xs text-[var(--sw-ink)]"
          />
          <button
            type="submit"
            disabled={refreshing || initialLoading}
            className="rounded-lg border border-[var(--sw-border)] bg-[var(--sw-surface)] hover:bg-[var(--sw-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--sw-ink)] shrink-0 cursor-pointer"
          >
            Search
          </button>
        </div>

        <select
          value={statusFilter}
          onChange={(e) => {
            const nextStatus = e.target.value as 'all' | DurableStagingStatus;
            setStatusFilter(nextStatus);
            resetToFirstPage(
              `${effectiveProposalKind}|${nextStatus}|${readinessFilter}|${sourceFilter}|${appliedSearch}|${pageSize}`
            );
          }}
          aria-label="Server filter by staging status"
          className="rounded-lg border border-[var(--sw-border)] bg-[var(--sw-bg)] px-2.5 py-1.5 text-xs text-[var(--sw-ink)]"
        >
          <option value="pending_review">
            Pending review{counts ? ` (${counts.pendingReview})` : ''}
          </option>
          <option value="approved_published">Approved &amp; published</option>
          <option value="rejected">Rejected</option>
          <option value="superseded">Superseded</option>
          <option value="all">All staging states</option>
        </select>

        <select
          value={effectiveProposalKind}
          disabled={isLockedProposalKind}
          onChange={(e) => {
            const nextKind = e.target.value as 'all' | DurableStagingProposalKind;
            setLocalProposalKind(nextKind);
            resetToFirstPage(
              `${nextKind}|${statusFilter}|${readinessFilter}|${sourceFilter}|${appliedSearch}|${pageSize}`
            );
          }}
          aria-label="Server filter by proposal kind"
          className="rounded-lg border border-[var(--sw-border)] bg-[var(--sw-bg)] px-2.5 py-1.5 text-xs text-[var(--sw-ink)] disabled:opacity-60"
        >
          <option value="all">All proposal kinds</option>
          <option value="new_discovery">New discoveries</option>
          <option value="material_change_proposal">Material changes</option>
          <option value="closure_detected_proposal">Closure proposals</option>
        </select>

        <select
          value={readinessFilter}
          onChange={(e) => {
            const nextReadiness = e.target.value as 'all' | VerificationReadiness;
            setReadinessFilter(nextReadiness);
            resetToFirstPage(
              `${effectiveProposalKind}|${statusFilter}|${nextReadiness}|${sourceFilter}|${appliedSearch}|${pageSize}`
            );
          }}
          aria-label="Server filter by verification readiness"
          className="rounded-lg border border-[var(--sw-border)] bg-[var(--sw-bg)] px-2.5 py-1.5 text-xs text-[var(--sw-ink)]"
        >
          <option value="all">All evidence readiness</option>
          <option value="ready_for_human_review">Ready for human review</option>
          <option value="needs_evidence">Needs evidence</option>
          <option value="blocked">Blocked</option>
        </select>

        <select
          value={sourceFilter}
          onChange={(e) => {
            const nextSrc = e.target.value;
            setSourceFilter(nextSrc);
            resetToFirstPage(
              `${effectiveProposalKind}|${statusFilter}|${readinessFilter}|${nextSrc}|${appliedSearch}|${pageSize}`
            );
          }}
          aria-label="Server filter by source"
          className="rounded-lg border border-[var(--sw-border)] bg-[var(--sw-bg)] px-2.5 py-1.5 text-xs text-[var(--sw-ink)]"
        >
          <option value="all">All registered sources</option>
          {sources.map((src) => (
            <option key={src.id} value={src.id}>
              {src.name}
            </option>
          ))}
        </select>
      </form>

      {counts && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--sw-muted)] border-b border-[var(--sw-border)] pb-2">
          <div className="flex flex-col gap-0.5">
            <span>
              Pending totals (
              {counts.countMode === 'aggregation' ? 'live Firestore count' : 'bounded scan'}
              {counts.truncated ? ', ceiling reached' : ''}):{' '}
              <strong className="text-[var(--sw-ink)]">{counts.pendingReview}</strong> pending (
              {counts.newDiscoveryPending} new discoveries ·{' '}
              {counts.materialChangePending + counts.closurePending} material changes &amp; closures)
            </span>
            {snapshot?.verificationSummary && (
              <span>
                Evidence readiness (separate from quality score):{' '}
                <strong className="text-[var(--sw-ink)]">
                  {snapshot.verificationSummary.readyForHumanReview}
                </strong>{' '}
                ready ·{' '}
                <strong className="text-[var(--sw-ink)]">
                  {snapshot.verificationSummary.needsEvidence}
                </strong>{' '}
                needs evidence ·{' '}
                <strong className="text-[var(--sw-ink)]">
                  {snapshot.verificationSummary.blocked}
                </strong>{' '}
                blocked ({snapshot.verificationSummary.fresh} fresh ·{' '}
                {snapshot.verificationSummary.capturedOnly} captured only ·{' '}
                {snapshot.verificationSummary.stale} stale)
              </span>
            )}
          </div>
          <span>
            Page {pageNumber} · Showing {snapshot?.stagingItems.length ?? 0} item(s)
          </span>
        </div>
      )}

      {notice && (
        <p role="status" className="rounded-lg px-3 py-2 text-xs support-status-ok">
          {notice}
        </p>
      )}

      {failureBanner && (
        <div
          role="alert"
          className="rounded-lg px-3 py-2.5 text-xs support-status-err flex flex-wrap items-center justify-between gap-2"
        >
          <div>
            <strong>{failureBanner.title}:</strong> {failureBanner.message}
          </div>
          {failureBanner.allowRetry && (
            <button
              type="button"
              onClick={() => setRefreshTick((n) => n + 1)}
              className="underline font-semibold cursor-pointer"
            >
              Retry load
            </button>
          )}
        </div>
      )}

      {availabilityGap.isPartial && (
        <div
          role="status"
          className="rounded-lg px-3 py-2 text-xs support-status-warn flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <strong>Partial availability:</strong> {availabilityGap.messages.join(' ')}
          </div>
        </div>
      )}

      {initialLoading ? (
        <p role="status" className="text-xs text-[var(--sw-muted)] py-6 text-center">
          Loading authoritative staging records...
        </p>
      ) : snapshot ? (
        <>
          <AdminSourceStagingQueue
            stagingItems={snapshot.stagingItems}
            rawRecordsByIdentity={rawRecordsByIdentity}
            rawRecordsAvailable={!availabilityGap.rawRecordsUnavailable}
            assessmentsByStagingId={snapshot.evidenceAssessmentByStagingId}
            assessingStagingId={assessingId}
            onAssessEvidence={canModerate ? (p) => assessEvidence(p) : undefined}
            hideInternalFilters
            canModerate={canModerate && failureBanner?.kind !== 'unavailable'}
            canPublish={canPublish && failureBanner?.kind !== 'unavailable'}
            busyStagingId={busy}
            onResolveStagingItem={resolve}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--sw-border)]">
            <span className="text-xs text-[var(--sw-muted)]">
              Page {pageNumber}
              {snapshot.pagination?.counts.totalMatching != null
                ? ` · ${snapshot.pagination.counts.totalMatching} matching filter`
                : ''}
              {snapshot.pagination?.hasMore ? ' · More records available' : ' · End of matching results'}
            </span>
            <div className="flex items-center gap-2">
              {activeCursorStack.length > 0 && (
                <>
                  <button
                    type="button"
                    disabled={refreshing || initialLoading}
                    onClick={() => resetToFirstPage()}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--sw-border)] bg-[var(--sw-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--sw-ink)] cursor-pointer disabled:opacity-50"
                  >
                    First page
                  </button>
                  <button
                    type="button"
                    disabled={refreshing || initialLoading}
                    onClick={() => {
                      const prevCursor = activeCursorStack[activeCursorStack.length - 1] ?? null;
                      setCursorNav({
                        filterKey: currentFilterKey,
                        cursor: prevCursor,
                        cursorStack: activeCursorStack.slice(0, -1),
                      });
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--sw-border)] bg-[var(--sw-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--sw-ink)] cursor-pointer disabled:opacity-50"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Previous
                  </button>
                </>
              )}
              {snapshot.pagination?.hasMore && snapshot.pagination.nextCursor && (
                <button
                  type="button"
                  disabled={refreshing || initialLoading}
                  onClick={() => {
                    const nextCur = snapshot.pagination?.nextCursor || null;
                    if (!nextCur) return;
                    setCursorNav({
                      filterKey: currentFilterKey,
                      cursor: nextCur,
                      cursorStack: [...activeCursorStack, activeCursor],
                    });
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--sw-border)] bg-[var(--sw-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--sw-ink)] cursor-pointer disabled:opacity-50"
                >
                  Next page
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}
