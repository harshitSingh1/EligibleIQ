'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Clock,
  CopyCheck,
  GitCompare,
  Layers,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  DurableIngestionCheckpoint,
  DurableIngestionRunRecord,
  DurableIngestionStagingItem,
  DurableRawRecordDocument,
  DurableSourceDocument,
} from '@/lib/ingestion/durable-firestore-store';
import type {
  DurableWorkerActiveLeaseDocument,
  DurableWorkerCheckpointDocument,
  DurableWorkerDeadLetterDocument,
  DurableWorkerItemIdempotencyDocument,
  DurableWorkerRunDocument,
  WorkerDeadLetterRecoveryStatus,
} from '@/lib/backend/workers/durable-worker-engine';
import {
  buildDuplicateOpportunityRecords,
  buildDuplicateWorkerExecutions,
  buildMaterialChangeRecords,
  buildSourceFreshnessRows,
  computeMonitoringOverviewCounts,
  filterIngestionRuns,
  filterMaterialChangeRecords,
  filterSourceFreshnessRows,
  filterWorkerDeadLetters,
  filterWorkerRuns,
  getWorkerJobLabel,
  SCHEDULED_WORKER_JOB_META,
  type IngestionRunDerivedStatus,
  type MaterialChangeCategory,
  type MonitoringFeedState,
  type MonitoringTabId,
  type SourceFreshnessClassification,
} from '@/lib/admin/worker-monitoring';
import { WorkerMonitoringHeroArtwork } from './AdminD06Artwork';
import {
  DeadLetterQueuePanel,
  DuplicateDetectionPanel,
  IngestionRunHistoryPanel,
  MaterialChangesPanel,
  SourceFreshnessPanel,
  WorkerExecutionHistoryPanel,
} from './AdminMonitoringPanels';
import { RefreshFreshnessBar, sanitizeUserFacingError } from './ExperienceState';
import styles from './AdminD06WorkerMonitoring.module.css';

interface AdminIngestionMonitoringWorkspaceProps {
  canManageSources: boolean;
  getToken: () => Promise<string>;
  onOpenSources: () => void;
  onOpenModeration: () => void;
  onRefreshParentOverview?: () => void;
  initialTab?: MonitoringTabId;
}

type AvailabilityTask = {taskId: string; opportunityId: string; opportunityTitle: string; summary: string; createdAtIso: string; reviewUrl?: string};

interface ParsedFeedResult<T> {
  state: MonitoringFeedState;
  data: T | null;
}

async function fetchAuthoritativeFeed<T>(
  url: string,
  token: string,
  fallbackError: string,
  signal?: AbortSignal
): Promise<ParsedFeedResult<T>> {
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      cache: 'no-store',
      signal,
    });

    const json = await res.json().catch(() => null);
    if (res.ok && json?.success && json?.data) {
      return {
        state: { status: 'available' },
        data: json.data as T,
      };
    }

    const errorCode = json?.error?.code || '';
    const message = json?.error?.message || fallbackError;
    if (res.status === 503 || errorCode === 'EXTERNAL_PROVIDER_UNCONFIGURED') {
      return {
        state: { status: 'storage_unavailable', message },
        data: null,
      };
    }

    return {
      state: { status: 'unavailable', message: sanitizeUserFacingError(message, fallbackError) },
      data: null,
    };
  } catch (err) {
    return {
      state: {
        status: 'unavailable',
        message: sanitizeUserFacingError(
          err instanceof Error ? err.message : null,
          fallbackError
        ),
      },
      data: null,
    };
  }
}

export default function AdminIngestionMonitoringWorkspace({
  canManageSources,
  getToken,
  onOpenSources,
  onOpenModeration,
  onRefreshParentOverview,
  initialTab = 'ingestion_runs',
}: AdminIngestionMonitoringWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<MonitoringTabId>(initialTab);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [lastRefreshedIso, setLastRefreshedIso] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );
  const [actionNotice, setActionNotice] = useState<{
    tone: 'info' | 'warn';
    text: string;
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

  // Per-feed authoritative states (tracked independently so partial outages stay truthful)
  const [sourcesFeed, setSourcesFeed] = useState<MonitoringFeedState>({ status: 'loading' });
  const [ingestionFeed, setIngestionFeed] = useState<MonitoringFeedState>({ status: 'loading' });
  const [workersFeed, setWorkersFeed] = useState<MonitoringFeedState>({ status: 'loading' });

  // Authoritative server records
  const [sources, setSources] = useState<DurableSourceDocument[]>([]);
  const [sourceCheckpoints, setSourceCheckpoints] = useState<DurableIngestionCheckpoint[]>([]);
  const [ingestionRuns, setIngestionRuns] = useState<DurableIngestionRunRecord[]>([]);
  const [rawRecords, setRawRecords] = useState<DurableRawRecordDocument[]>([]);
  const [stagingItems, setStagingItems] = useState<DurableIngestionStagingItem[]>([]);
  const [availabilityTasks, setAvailabilityTasks] = useState<AvailabilityTask[] | null>(null);
  const [availabilityTasksTruncated, setAvailabilityTasksTruncated] = useState(false);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [busyAvailabilityTask, setBusyAvailabilityTask] = useState<string | null>(null);
  const [workerRuns, setWorkerRuns] = useState<DurableWorkerRunDocument[]>([]);
  const [deadLetters, setDeadLetters] = useState<DurableWorkerDeadLetterDocument[]>([]);
  const [workerCheckpoints, setWorkerCheckpoints] = useState<DurableWorkerCheckpointDocument[]>([]);
  const [activeLeases, setActiveLeases] = useState<DurableWorkerActiveLeaseDocument[]>([]);
  const [itemIdempotency, setItemIdempotency] = useState<DurableWorkerItemIdempotencyDocument[]>(
    []
  );
  const [deliverySemantics, setDeliverySemantics] = useState<string | null>(null);

  // Search and tab-specific filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [ingestionStatusFilter, setIngestionStatusFilter] = useState<
    'all' | IngestionRunDerivedStatus
  >('all');
  const [workerStatusFilter, setWorkerStatusFilter] = useState<
    'all' | DurableWorkerRunDocument['status']
  >('all');
  const [workerJobFilter, setWorkerJobFilter] = useState<'all' | string>('all');
  const [deadLetterStatusFilter, setDeadLetterStatusFilter] = useState<
    'all' | WorkerDeadLetterRecoveryStatus
  >('all');
  const [freshnessFilter, setFreshnessFilter] = useState<'all' | SourceFreshnessClassification>(
    'all'
  );
  const [materialCategoryFilter, setMaterialCategoryFilter] = useState<
    'all' | MaterialChangeCategory
  >('all');
  const [materialStatusFilter, setMaterialStatusFilter] = useState<
    'all' | DurableIngestionStagingItem['status']
  >('all');

  const [busyDeadLetterId, setBusyDeadLetterId] = useState<string | null>(null);
  const getTokenRef = useRef(getToken);
  useEffect(() => {
    getTokenRef.current = getToken;
  }, [getToken]);

  const hydrateAll = useCallback(async (signal?: AbortSignal) => {
    setRefreshing(true);
    try {
      const token = await getTokenRef.current();
      if (signal?.aborted) return;
      const [sourcesRes, ingestionRes, workersRes] = await Promise.all([
        fetchAuthoritativeFeed<{
          sources: DurableSourceDocument[];
          checkpoints: DurableIngestionCheckpoint[];
        }>(
          '/api/v1/admin/sources?mode=durable',
          token,
          'Durable source registry is currently unavailable.',
          signal
        ),
        fetchAuthoritativeFeed<{
          runs: DurableIngestionRunRecord[];
          rawRecords: DurableRawRecordDocument[];
          stagingItems: DurableIngestionStagingItem[];
          checkpoints: DurableIngestionCheckpoint[];
        }>(
          '/api/v1/admin/ingestion?mode=durable',
          token,
          'Durable ingestion history is currently unavailable.',
          signal
        ),
        fetchAuthoritativeFeed<{
          availabilityTasks?: AvailabilityTask[] | null;
          availabilityTasksTruncated?: boolean;
          deliverySemantics?: string;
          runs: DurableWorkerRunDocument[];
          deadLetters: DurableWorkerDeadLetterDocument[];
          checkpoints: DurableWorkerCheckpointDocument[];
          activeLeases?: DurableWorkerActiveLeaseDocument[];
          itemIdempotency?: DurableWorkerItemIdempotencyDocument[];
        }>(
          '/api/v1/admin/workers',
          token,
          'Durable worker telemetry is currently unavailable.',
          signal
        ),
      ]);

      if (signal?.aborted) return;

      setSourcesFeed(sourcesRes.state);
      if (sourcesRes.data) {
        setSources(Array.isArray(sourcesRes.data.sources) ? sourcesRes.data.sources : []);
        setSourceCheckpoints(
          Array.isArray(sourcesRes.data.checkpoints) ? sourcesRes.data.checkpoints : []
        );
      }

      setIngestionFeed(ingestionRes.state);
      if (ingestionRes.data) {
        setIngestionRuns(Array.isArray(ingestionRes.data.runs) ? ingestionRes.data.runs : []);
        setRawRecords(
          Array.isArray(ingestionRes.data.rawRecords) ? ingestionRes.data.rawRecords : []
        );
        setStagingItems(
          Array.isArray(ingestionRes.data.stagingItems) ? ingestionRes.data.stagingItems : []
        );
        if (!sourcesRes.data && Array.isArray(ingestionRes.data.checkpoints)) {
          setSourceCheckpoints(ingestionRes.data.checkpoints);
        }
      }

      setWorkersFeed(workersRes.state);
      setAvailabilityTasks(Array.isArray(workersRes.data?.availabilityTasks) ? workersRes.data.availabilityTasks : null);
      setAvailabilityTasksTruncated(workersRes.data?.availabilityTasksTruncated === true);
      if (workersRes.data) {
        setWorkerRuns(Array.isArray(workersRes.data.runs) ? workersRes.data.runs : []);
        setDeadLetters(
          Array.isArray(workersRes.data.deadLetters) ? workersRes.data.deadLetters : []
        );
        setWorkerCheckpoints(
          Array.isArray(workersRes.data.checkpoints) ? workersRes.data.checkpoints : []
        );
        setActiveLeases(
          Array.isArray(workersRes.data.activeLeases) ? workersRes.data.activeLeases : []
        );
        setItemIdempotency(
          Array.isArray(workersRes.data.itemIdempotency)
            ? workersRes.data.itemIdempotency
            : []
        );
        setDeliverySemantics(workersRes.data.deliverySemantics || null);
      }

      setLastRefreshedIso(new Date().toISOString());
    } catch (err) {
      if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) return;
      const msg = sanitizeUserFacingError(
        err instanceof Error ? err.message : null,
        'Unable to authenticate monitoring request.'
      );
      setSourcesFeed({ status: 'unavailable', message: msg });
      setIngestionFeed({ status: 'unavailable', message: msg });
      setWorkersFeed({ status: 'unavailable', message: msg });
    } finally {
      if (!signal?.aborted) {
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => { void hydrateAll(controller.signal); }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [hydrateAll]);

  // Derived deterministic operational views from authoritative server records
  const freshnessRows = useMemo(
    () => buildSourceFreshnessRows(sources, sourceCheckpoints),
    [sources, sourceCheckpoints]
  );

  const duplicateOpportunities = useMemo(
    () => buildDuplicateOpportunityRecords(stagingItems, rawRecords),
    [stagingItems, rawRecords]
  );

  const duplicateWorkerExecutions = useMemo(
    () => buildDuplicateWorkerExecutions(workerRuns, itemIdempotency),
    [workerRuns, itemIdempotency]
  );

  const materialChanges = useMemo(
    () => buildMaterialChangeRecords(stagingItems),
    [stagingItems]
  );

  const overviewCounts = useMemo(
    () =>
      computeMonitoringOverviewCounts({
        sourcesAvailable: sourcesFeed.status === 'available',
        ingestionAvailable: ingestionFeed.status === 'available',
        workersAvailable: workersFeed.status === 'available',
        ingestionRuns,
        workerRuns,
        activeLeases,
        deadLetters,
        freshnessRows,
        duplicateOpportunities,
        duplicateWorkerExecutions,
        materialChanges,
      }),
    [
      sourcesFeed.status,
      ingestionFeed.status,
      workersFeed.status,
      ingestionRuns,
      workerRuns,
      activeLeases,
      deadLetters,
      freshnessRows,
      duplicateOpportunities,
      duplicateWorkerExecutions,
      materialChanges,
    ]
  );

  // Filtered datasets per tab
  const filteredIngestionRuns = useMemo(
    () => filterIngestionRuns(ingestionRuns, searchQuery, ingestionStatusFilter),
    [ingestionRuns, searchQuery, ingestionStatusFilter]
  );

  const filteredWorkerRuns = useMemo(
    () => filterWorkerRuns(workerRuns, searchQuery, workerStatusFilter, workerJobFilter),
    [workerRuns, searchQuery, workerStatusFilter, workerJobFilter]
  );

  const filteredDeadLetters = useMemo(
    () => filterWorkerDeadLetters(deadLetters, searchQuery, deadLetterStatusFilter),
    [deadLetters, searchQuery, deadLetterStatusFilter]
  );

  const filteredFreshnessRows = useMemo(
    () => filterSourceFreshnessRows(freshnessRows, searchQuery, freshnessFilter),
    [freshnessRows, searchQuery, freshnessFilter]
  );

  const filteredMaterialChanges = useMemo(
    () =>
      filterMaterialChangeRecords(
        materialChanges,
        searchQuery,
        materialCategoryFilter,
        materialStatusFilter
      ),
    [materialChanges, searchQuery, materialCategoryFilter, materialStatusFilter]
  );

  const availableJobNames = useMemo(() => {
    const set = new Set<string>(Object.keys(SCHEDULED_WORKER_JOB_META));
    for (const run of workerRuns) set.add(run.jobName);
    return Array.from(set).sort();
  }, [workerRuns]);

  const handleRecoverDeadLetter = async (payload: {
    deadLetterId: string;
    action: 'acknowledge_dead_letter' | 'requeue_dead_letter_item';
    reason: string;
  }) => {
    if (!canManageSources || busyDeadLetterId !== null) return;
    setBusyDeadLetterId(payload.deadLetterId);
    setActionNotice(null);
    try {
      const token = await getTokenRef.current();
      const res = await fetch('/api/v1/admin/workers', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error?.message || 'Dead-letter recovery request failed.');
      }

      setActionNotice({
        tone: 'info',
        text:
          payload.action === 'requeue_dead_letter_item'
            ? `Requeued dead-letter item ${payload.deadLetterId} for the next scheduled worker window (audit ${json.data?.auditEventId || 'recorded'}).`
            : `Acknowledged dead-letter record ${payload.deadLetterId} (audit ${json.data?.auditEventId || 'recorded'}).`,
      });
      await hydrateAll();
      onRefreshParentOverview?.();
    } catch (err) {
      setActionNotice({
        tone: 'warn',
        text: sanitizeUserFacingError(
          err instanceof Error ? err.message : null,
          'Dead-letter recovery failed.'
        ),
      });
    } finally {
      setBusyDeadLetterId(null);
    }
  };

  const resolveAvailabilityTask = async (taskId: string) => {
    const reason = (reviewNotes[taskId] || '').trim();
    if (!canManageSources || busyAvailabilityTask || reason.length < 5) return;
    setBusyAvailabilityTask(taskId);
    setActionNotice(null);
    try {
      const token = await getTokenRef.current();
      const response = await fetch('/api/v1/admin/workers', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ action: 'resolve_availability_task', taskId, reason }),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok || !json?.success) throw new Error(json?.error?.message || 'Availability task review failed.');
      setActionNotice({ tone: 'info', text: 'Review task resolved. No publication status was changed.' });
      await hydrateAll();
    } catch (error) {
      setActionNotice({ tone: 'warn', text: sanitizeUserFacingError(error instanceof Error ? error.message : null, 'Availability task review failed.') });
    } finally {
      setBusyAvailabilityTask(null);
    }
  };

  const resetActiveTabFilters = () => {
    setSearchQuery('');
    setIngestionStatusFilter('all');
    setWorkerStatusFilter('all');
    setWorkerJobFilter('all');
    setDeadLetterStatusFilter('all');
    setFreshnessFilter('all');
    setMaterialCategoryFilter('all');
    setMaterialStatusFilter('all');
  };

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    ingestionStatusFilter !== 'all' ||
    workerStatusFilter !== 'all' ||
    workerJobFilter !== 'all' ||
    deadLetterStatusFilter !== 'all' ||
    freshnessFilter !== 'all' ||
    materialCategoryFilter !== 'all' ||
    materialStatusFilter !== 'all';

  const partialFeedWarnings: { key: string; label: string; state: MonitoringFeedState }[] = [
    { key: 'sources', label: 'Source Registry', state: sourcesFeed },
    { key: 'ingestion', label: 'Durable Ingestion Store', state: ingestionFeed },
    { key: 'workers', label: 'Worker Telemetry Store', state: workersFeed },
  ].filter((entry) => entry.state.status === 'unavailable' || entry.state.status === 'storage_unavailable');

  const formatMetricCell = (
    feed: MonitoringFeedState,
    value: number | null,
    hasLoaded: boolean
  ): string => {
    if (feed.status === 'loading' && !hasLoaded) return '--';
    if (feed.status !== 'available' && !hasLoaded) return '--';
    if (value === null) return '--';
    return String(value);
  };

  return (
    <div className={styles.shell}>
      {/* Hero Banner */}
      <section className={styles.heroCard}>
        <div className={styles.heroCopy}>
          <span className={styles.eyebrow}>
            <Activity className="w-3.5 h-3.5" />
            Authoritative Ingestion &amp; Worker Operations
          </span>
          <h1 className={styles.heroTitle}>Ingestion &amp; Worker Monitoring</h1>
          <p className={styles.heroLead}>
            Inspect recorded durable ingestion runs, background worker execution windows,
            resumable checkpoints, dead-letter isolation, source freshness, duplicate guards,
            and staged material changes from one authoritative operations console.
          </p>
          <div className={styles.heroActions}>
            <button
              type="button"
              className={styles.btnPrimary}
              disabled={refreshing}
              onClick={() => void hydrateAll()}
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              {refreshing ? 'Refreshing Telemetry...' : 'Refresh Telemetry'}
            </button>
            <button type="button" className={styles.btnSecondary} onClick={onOpenSources}>
              <Server className="w-4 h-4" />
              Source Management Studio
              <ArrowUpRight className="w-4 h-4" />
            </button>
            <button type="button" className={styles.btnSecondary} onClick={onOpenModeration}>
              <ShieldCheck className="w-4 h-4" />
              Moderation Hub
              <ArrowUpRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className={styles.heroArtworkWrap}>
          <WorkerMonitoringHeroArtwork className={styles.heroArtworkSvg} />
          <span className={styles.artworkCaption}>
            Scheduled Windows -&gt; Lease &amp; Idempotency Guard -&gt; Dead-Letter &amp; Diff Ledger
          </span>
        </div>
      </section>

      {/* Governance Safeguard Strip */}
      <div className={styles.governanceBar}>
        <div className={styles.governanceText}>
          <ShieldCheck className={`w-4 h-4 ${styles.governanceIcon}`} />
          <span>
            <strong>Runtime Safeguards Active:</strong> Worker leases, per-item idempotency
            keys, bounded batch caps, exponential backoff, rate limits, DNS-pinned SSRF
            validation, robots.txt policies, source quarantine, and mandatory human moderation
            are enforced server-side. Unrestricted force-run controls are intentionally disabled.
            {deliverySemantics ? ` Delivery semantics: ${deliverySemantics.replace(/_/g, ' ')}.` : ''}
          </span>
        </div>
        {lastRefreshedIso && (
          <span className={styles.recordMeta}>
            Synced: {new Date(lastRefreshedIso).toLocaleTimeString('en-IN')}
          </span>
        )}
      </div>

      {/* Action Feedback & Partial Outage Notices */}
      {(actionNotice || partialFeedWarnings.length > 0) && (
        <div className={styles.feedNoticeList}>
          {actionNotice && (
            <div
              className={`${styles.noticeBanner} ${
                actionNotice.tone === 'warn' ? styles.noticeWarn : styles.noticeInfo
              }`}
              role="status"
            >
              <span>{actionNotice.text}</span>
              <button
                type="button"
                className={styles.btnGhost}
                onClick={() => setActionNotice(null)}
                aria-label="Dismiss status message"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {partialFeedWarnings.length > 0 && (
            <div className={`${styles.noticeBanner} ${styles.noticeViolet}`} role="status">
              <div>
                <strong>Authoritative Feed Status:</strong>{' '}
                {partialFeedWarnings
                  .map(
                    (w) =>
                      `${w.label} (${
                        w.state.status === 'storage_unavailable'
                          ? 'Firestore storage unconfigured'
                          : 'temporarily unavailable'
                      })`
                  )
                  .join(' | ')}
                . Available feeds continue to display real recorded data without synthetic
                fallbacks.
              </div>
            </div>
          )}
        </div>
      )}

      {(lastRefreshedIso || refreshing || isOffline) && (
        <RefreshFreshnessBar
          isRefreshing={refreshing}
          isOffline={isOffline}
          errorMessage={
            partialFeedWarnings.length > 0 && lastRefreshedIso
              ? `${partialFeedWarnings.map((w) => w.label).join(', ')} failed to refresh.`
              : null
          }
          lastUpdatedAt={lastRefreshedIso}
          onRefresh={() => void hydrateAll()}
          label="Monitoring telemetry"
        />
      )}

      {/* Truthful 6-Card Operational Snapshot */}
      <section
        className={styles.summaryGrid}
        aria-label="Authoritative ingestion and worker monitoring overview"
      >
        <button
          type="button"
          className={`${styles.summaryCard} ${
            activeTab === 'ingestion_runs' ? styles.summaryCardActive : ''
          }`}
          onClick={() => setActiveTab('ingestion_runs')}
        >
          <span className={styles.summaryLabel}>Ingestion Runs</span>
          <span className={styles.summaryValue}>
            {formatMetricCell(
              ingestionFeed,
              overviewCounts.ingestionRunsCount,
              ingestionRuns.length > 0 || Boolean(lastRefreshedIso)
            )}
          </span>
          <span className={styles.summarySub}>
            {ingestionFeed.status === 'available'
              ? `${overviewCounts.ingestionRunsWithFailures ?? 0} with source errors`
              : 'Authoritative feed status shown below'}
          </span>
        </button>

        <button
          type="button"
          className={`${styles.summaryCard} ${
            activeTab === 'worker_runs' ? styles.summaryCardActive : ''
          }`}
          onClick={() => setActiveTab('worker_runs')}
        >
          <span className={styles.summaryLabel}>Worker Executions</span>
          <span className={`${styles.summaryValue} ${styles.summaryValueCobalt}`}>
            {formatMetricCell(
              workersFeed,
              overviewCounts.workerRunsCount,
              workerRuns.length > 0 || Boolean(lastRefreshedIso)
            )}
          </span>
          <span className={styles.summarySub}>
            {workersFeed.status === 'available'
              ? `${overviewCounts.activeLeasesCount ?? 0} active lease${
                  (overviewCounts.activeLeasesCount ?? 0) === 1 ? '' : 's'
                }`
              : 'Worker telemetry unavailable'}
          </span>
        </button>

        <button
          type="button"
          className={`${styles.summaryCard} ${
            activeTab === 'dead_letters' ? styles.summaryCardActive : ''
          }`}
          onClick={() => setActiveTab('dead_letters')}
        >
          <span className={styles.summaryLabel}>Open Dead Letters</span>
          <span
            className={`${styles.summaryValue} ${
              (overviewCounts.openDeadLettersCount ?? 0) > 0 ? styles.summaryValueCoral : ''
            }`}
          >
            {formatMetricCell(
              workersFeed,
              overviewCounts.openDeadLettersCount,
              deadLetters.length > 0 || Boolean(lastRefreshedIso)
            )}
          </span>
          <span className={styles.summarySub}>
            {workersFeed.status === 'available'
              ? `${deadLetters.length} total recorded`
              : 'Dead-letter feed unavailable'}
          </span>
        </button>

        <button
          type="button"
          className={`${styles.summaryCard} ${
            activeTab === 'freshness' ? styles.summaryCardActive : ''
          }`}
          onClick={() => setActiveTab('freshness')}
        >
          <span className={styles.summaryLabel}>Sources Needing Attention</span>
          <span
            className={`${styles.summaryValue} ${
              (overviewCounts.staleOrFailingSourcesCount ?? 0) > 0 ? styles.summaryValueCoral : ''
            }`}
          >
            {formatMetricCell(
              sourcesFeed,
              overviewCounts.staleOrFailingSourcesCount,
              sources.length > 0 || Boolean(lastRefreshedIso)
            )}
          </span>
          <span className={styles.summarySub}>
            {sourcesFeed.status === 'available'
              ? `${sources.length} registered durable source${sources.length === 1 ? '' : 's'}`
              : 'Source registry unavailable'}
          </span>
        </button>

        <button
          type="button"
          className={`${styles.summaryCard} ${
            activeTab === 'duplicates' ? styles.summaryCardActive : ''
          }`}
          onClick={() => setActiveTab('duplicates')}
        >
          <span className={styles.summaryLabel}>Duplicate Guards</span>
          <span className={styles.summaryValue}>
            {ingestionFeed.status === 'available' || workersFeed.status === 'available'
              ? `${overviewCounts.duplicateOpportunityCount ?? 0} / ${
                  overviewCounts.duplicateWorkerCount ?? 0
                }`
              : '--'}
          </span>
          <span className={styles.summarySub}>Records / Worker executions</span>
        </button>

        <button
          type="button"
          className={`${styles.summaryCard} ${
            activeTab === 'material_changes' ? styles.summaryCardActive : ''
          }`}
          onClick={() => setActiveTab('material_changes')}
        >
          <span className={styles.summaryLabel}>Pending Material Diffs</span>
          <span
            className={`${styles.summaryValue} ${
              (overviewCounts.pendingMaterialChangesCount ?? 0) > 0
                ? styles.summaryValueCobalt
                : ''
            }`}
          >
            {formatMetricCell(
              ingestionFeed,
              overviewCounts.pendingMaterialChangesCount,
              materialChanges.length > 0 || Boolean(lastRefreshedIso)
            )}
          </span>
          <span className={styles.summarySub}>
            {ingestionFeed.status === 'available'
              ? `${materialChanges.length} total staged diffs`
              : 'Staging feed unavailable'}
          </span>
        </button>
      </section>

      {/* Main Operational Tabs & Filterable Ledger */}
      <section className={styles.workspacePanel}>
        <div
          className={styles.tabBar}
          role="tablist"
          aria-label="Monitoring views"
          onKeyDown={(e) => {
            const order: Array<'ingestion_runs' | 'worker_runs' | 'dead_letters' | 'freshness' | 'duplicates' | 'material_changes'> = [
              'ingestion_runs',
              'worker_runs',
              'dead_letters',
              'freshness',
              'duplicates',
              'material_changes',
            ];
            const idx = order.indexOf(activeTab);
            if (idx < 0) return;
            let nextIdx: number | null = null;
            if (e.key === 'ArrowRight') nextIdx = (idx + 1) % order.length;
            else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + order.length) % order.length;
            else if (e.key === 'Home') nextIdx = 0;
            else if (e.key === 'End') nextIdx = order.length - 1;
            if (nextIdx === null) return;
            e.preventDefault();
            setActiveTab(order[nextIdx]);
            const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
            buttons[nextIdx]?.focus();
          }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'ingestion_runs'}
            tabIndex={activeTab === 'ingestion_runs' ? 0 : -1}
            className={`${styles.tabBtn} ${
              activeTab === 'ingestion_runs' ? styles.tabBtnActive : ''
            }`}
            onClick={() => setActiveTab('ingestion_runs')}
          >
            <Layers className="w-4 h-4" aria-hidden="true" />
            Ingestion Runs
            {ingestionFeed.status === 'available' && (
              <span className={styles.tabCount}>{ingestionRuns.length}</span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'worker_runs'}
            tabIndex={activeTab === 'worker_runs' ? 0 : -1}
            className={`${styles.tabBtn} ${
              activeTab === 'worker_runs' ? styles.tabBtnActive : ''
            }`}
            onClick={() => setActiveTab('worker_runs')}
          >
            <Clock className="w-4 h-4" aria-hidden="true" />
            Worker Executions
            {workersFeed.status === 'available' && (
              <span className={styles.tabCount}>{workerRuns.length}</span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'dead_letters'}
            tabIndex={activeTab === 'dead_letters' ? 0 : -1}
            className={`${styles.tabBtn} ${
              activeTab === 'dead_letters' ? styles.tabBtnActive : ''
            }`}
            onClick={() => setActiveTab('dead_letters')}
          >
            <ShieldAlert className="w-4 h-4" aria-hidden="true" />
            Dead-Letter Queue
            {workersFeed.status === 'available' && (
              <span className={styles.tabCount}>
                {overviewCounts.openDeadLettersCount ?? 0}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'freshness'}
            tabIndex={activeTab === 'freshness' ? 0 : -1}
            className={`${styles.tabBtn} ${
              activeTab === 'freshness' ? styles.tabBtnActive : ''
            }`}
            onClick={() => setActiveTab('freshness')}
          >
            <AlertTriangle className="w-4 h-4" aria-hidden="true" />
            Source Freshness
            {sourcesFeed.status === 'available' && (
              <span className={styles.tabCount}>{freshnessRows.length}</span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'duplicates'}
            tabIndex={activeTab === 'duplicates' ? 0 : -1}
            className={`${styles.tabBtn} ${
              activeTab === 'duplicates' ? styles.tabBtnActive : ''
            }`}
            onClick={() => setActiveTab('duplicates')}
          >
            <CopyCheck className="w-4 h-4" aria-hidden="true" />
            Duplicate Detection
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'material_changes'}
            tabIndex={activeTab === 'material_changes' ? 0 : -1}
            className={`${styles.tabBtn} ${
              activeTab === 'material_changes' ? styles.tabBtnActive : ''
            }`}
            onClick={() => setActiveTab('material_changes')}
          >
            <GitCompare className="w-4 h-4" aria-hidden="true" />
            Material Changes
            {ingestionFeed.status === 'available' && (
              <span className={styles.tabCount}>{materialChanges.length}</span>
            )}
          </button>
        </div>

        {/* Search & Tab-Specific Filters */}
        <div className={styles.filterBar}>
          <div className={styles.searchWrap}>
            <Search className={`w-4 h-4 ${styles.searchIcon}`} />
            <input
              type="search"
              className={styles.searchInput}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search run IDs, sources, worker jobs, window keys, error codes, or listing titles..."
              aria-label="Search operational monitoring records"
            />
          </div>

          {activeTab === 'ingestion_runs' && (
            <select
              className={styles.selectInput}
              value={ingestionStatusFilter}
              onChange={(e) =>
                setIngestionStatusFilter(e.target.value as 'all' | IngestionRunDerivedStatus)
              }
              aria-label="Filter ingestion runs by outcome"
            >
              <option value="all">All Run Outcomes</option>
              <option value="succeeded">Succeeded</option>
              <option value="partial_failure">Partial Failure</option>
              <option value="failed">Failed</option>
              <option value="skipped">Skipped Only</option>
            </select>
          )}

          {activeTab === 'worker_runs' && (
            <>
              <select
                className={styles.selectInput}
                value={workerJobFilter}
                onChange={(e) => setWorkerJobFilter(e.target.value)}
                aria-label="Filter worker runs by job"
              >
                <option value="all">All Worker Jobs</option>
                {availableJobNames.map((jobName) => (
                  <option key={jobName} value={jobName}>
                    {getWorkerJobLabel(jobName)}
                  </option>
                ))}
              </select>
              <select
                className={styles.selectInput}
                value={workerStatusFilter}
                onChange={(e) =>
                  setWorkerStatusFilter(
                    e.target.value as 'all' | DurableWorkerRunDocument['status']
                  )
                }
                aria-label="Filter worker runs by status"
              >
                <option value="all">All Execution Statuses</option>
                <option value="completed">Completed</option>
                <option value="running">Running</option>
                <option value="partial">Partial</option>
                <option value="failed">Failed</option>
              </select>
            </>
          )}

          {activeTab === 'dead_letters' && (
            <select
              className={styles.selectInput}
              value={deadLetterStatusFilter}
              onChange={(e) =>
                setDeadLetterStatusFilter(
                  e.target.value as 'all' | WorkerDeadLetterRecoveryStatus
                )
              }
              aria-label="Filter dead-letter records by recovery status"
            >
              <option value="all">All Recovery States</option>
              <option value="open">Open</option>
              <option value="requeued_for_next_window">Requeued for Next Window</option>
              <option value="acknowledged">Acknowledged</option>
            </select>
          )}

          {activeTab === 'freshness' && (
            <select
              className={styles.selectInput}
              value={freshnessFilter}
              onChange={(e) =>
                setFreshnessFilter(e.target.value as 'all' | SourceFreshnessClassification)
              }
              aria-label="Filter sources by freshness state"
            >
              <option value="all">All Freshness States</option>
              <option value="failing">Failing</option>
              <option value="in_backoff">In Backoff</option>
              <option value="stale">Stale</option>
              <option value="never_synced">Never Synced</option>
              <option value="paused_or_quarantined">Paused / Quarantined</option>
              <option value="healthy">Healthy</option>
            </select>
          )}

          {activeTab === 'material_changes' && (
            <>
              <select
                className={styles.selectInput}
                value={materialCategoryFilter}
                onChange={(e) =>
                  setMaterialCategoryFilter(e.target.value as 'all' | MaterialChangeCategory)
                }
                aria-label="Filter material changes by field category"
              >
                <option value="all">All Change Categories</option>
                <option value="deadline">Deadlines &amp; Dates</option>
                <option value="compensation">Compensation &amp; Fees</option>
                <option value="eligibility">Eligibility</option>
                <option value="application_links">Application &amp; Official Links</option>
                <option value="closure_and_listing">Closure &amp; Listing Notices</option>
              </select>
              <select
                className={styles.selectInput}
                value={materialStatusFilter}
                onChange={(e) =>
                  setMaterialStatusFilter(
                    e.target.value as 'all' | DurableIngestionStagingItem['status']
                  )
                }
                aria-label="Filter material changes by moderation status"
              >
                <option value="all">All Review Statuses</option>
                <option value="pending_review">Pending Review</option>
                <option value="approved_published">Approved &amp; Published</option>
                <option value="rejected">Rejected</option>
                <option value="superseded">Superseded</option>
              </select>
            </>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              className={styles.btnGhost}
              onClick={resetActiveTabFilters}
            >
              Reset Filters
            </button>
          )}
        </div>

        <section className="support-surface rounded-xl p-4 space-y-3" aria-label="Published availability review">
          <h2 className="font-display font-bold text-xl">Published availability review</h2>
          <p className="text-sm">ATS closure signals, identity conflicts, missing notices and sources without approved automated access require human review. Check the current official application window and edit or expire the listing only when supported. Resolving a task does not change publication.</p>
          {workersFeed.status !== 'available' || availabilityTasks === null ? <p>Availability task feed unavailable.</p> :
            availabilityTasks.length === 0 ? <p>No open source availability tasks in the scanned records.</p> :
            availabilityTasks.map(task => <article key={task.taskId} className="border rounded-lg p-3 space-y-2">
              <h3 className="font-semibold">{task.opportunityTitle}</h3>
              <p className="text-sm break-words">{task.summary}</p>
              <p className="text-xs break-words">{task.opportunityId} · {task.createdAtIso}</p>
              {task.reviewUrl && task.reviewUrl.startsWith('https://') && <a href={task.reviewUrl} target="_blank" rel="noopener noreferrer" className="text-sm underline">Open official review source</a>}
              {canManageSources && <><label className="grid gap-1 text-sm">Factual review note
                <textarea className="support-surface rounded-lg p-2" rows={2} maxLength={500} value={reviewNotes[task.taskId] || ''}
                  onChange={e => setReviewNotes(notes => ({ ...notes, [task.taskId]: e.target.value }))}/>
              </label><button type="button" className={styles.btnSecondary}
                disabled={isOffline || busyAvailabilityTask !== null || (reviewNotes[task.taskId] || '').trim().length < 5}
                onClick={() => void resolveAvailabilityTask(task.taskId)}>Resolve review task</button></>}
            </article>)}
          {availabilityTasksTruncated && <p className="text-sm">Only the first 100 open worker tasks were scanned; more may remain.</p>}
        </section>

        {/* Active Monitoring Panel */}
        {activeTab === 'ingestion_runs' && (
          <IngestionRunHistoryPanel
            feed={ingestionFeed}
            runs={filteredIngestionRuns}
            totalRecordedCount={ingestionRuns.length}
            isOffline={isOffline}
            onRetry={() => void hydrateAll()}
            onResetFilters={hasActiveFilters ? resetActiveTabFilters : undefined}
            onOpenSources={onOpenSources}
          />
        )}

        {activeTab === 'worker_runs' && (
          <WorkerExecutionHistoryPanel
            feed={workersFeed}
            runs={filteredWorkerRuns}
            totalRecordedCount={workerRuns.length}
            activeLeases={activeLeases}
            checkpoints={workerCheckpoints}
            isOffline={isOffline}
            onRetry={() => void hydrateAll()}
            onResetFilters={hasActiveFilters ? resetActiveTabFilters : undefined}
          />
        )}

        {activeTab === 'dead_letters' && (
          <DeadLetterQueuePanel
            feed={workersFeed}
            deadLetters={filteredDeadLetters}
            totalRecordedCount={deadLetters.length}
            activeLeases={activeLeases}
            canManageSources={canManageSources}
            busyDeadLetterId={busyDeadLetterId}
            isOffline={isOffline}
            onRetry={() => void hydrateAll()}
            onResetFilters={hasActiveFilters ? resetActiveTabFilters : undefined}
            onRecoverDeadLetter={handleRecoverDeadLetter}
          />
        )}

        {activeTab === 'freshness' && (
          <SourceFreshnessPanel
            feed={sourcesFeed}
            rows={filteredFreshnessRows}
            totalRecordedCount={freshnessRows.length}
            isOffline={isOffline}
            onRetry={() => void hydrateAll()}
            onResetFilters={hasActiveFilters ? resetActiveTabFilters : undefined}
            onOpenSources={onOpenSources}
          />
        )}

        {activeTab === 'duplicates' && (
          <DuplicateDetectionPanel
            ingestionFeed={ingestionFeed}
            workersFeed={workersFeed}
            duplicateOpportunities={duplicateOpportunities}
            duplicateWorkerExecutions={duplicateWorkerExecutions}
            query={searchQuery}
            isOffline={isOffline}
            onRetry={() => void hydrateAll()}
            onOpenModeration={onOpenModeration}
          />
        )}

        {activeTab === 'material_changes' && (
          <MaterialChangesPanel
            feed={ingestionFeed}
            items={filteredMaterialChanges}
            totalRecordedCount={materialChanges.length}
            isOffline={isOffline}
            onRetry={() => void hydrateAll()}
            onResetFilters={hasActiveFilters ? resetActiveTabFilters : undefined}
            onOpenModeration={onOpenModeration}
          />
        )}
      </section>
    </div>
  );
}
