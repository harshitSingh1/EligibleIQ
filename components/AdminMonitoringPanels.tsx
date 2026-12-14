'use client';

import React, { useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CopyCheck,
  ExternalLink,
  GitCompare,
  Lock,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import type {
  DurableIngestionRunRecord,
} from '@/lib/ingestion/durable-firestore-store';
import type {
  DurableWorkerActiveLeaseDocument,
  DurableWorkerCheckpointDocument,
  DurableWorkerDeadLetterDocument,
  DurableWorkerRunDocument,
} from '@/lib/backend/workers/durable-worker-engine';
import {
  deriveIngestionRunStatus,
  formatDurationMs,
  formatElapsedMinutes,
  formatEpochMs,
  formatFailureCategoryLabel,
  formatIsoTimestamp,
  formatMaterialChangeCategoryLabel,
  formatMaterialChangeFieldLabel,
  getDeadLetterRecoveryStatus,
  getWorkerJobLabel,
  isDeadLetterRequeueSupported,
  summarizeIngestionRunCounts,
  type DuplicateOpportunityRecordItem,
  type DuplicateWorkerExecutionItem,
  type MaterialChangeMonitoringItem,
  type MonitoringFeedState,
  type SourceFreshnessRow,
} from '@/lib/admin/worker-monitoring';
import { isSafePublicHttpUrl } from '@/lib/catalogue/records';
import ExperienceState, { sanitizeUserFacingError } from './ExperienceState';
import styles from './AdminD06WorkerMonitoring.module.css';

function FeedStateGate({
  feed,
  hasRecords = false,
  isOffline = false,
  onRetry,
  unavailableTitle,
  storageUnavailableTitle,
  children,
}: {
  feed: MonitoringFeedState;
  hasRecords?: boolean;
  isOffline?: boolean;
  onRetry?: () => void;
  unavailableTitle: string;
  storageUnavailableTitle: string;
  children: React.ReactNode;
}) {
  if (feed.status === 'loading' && !hasRecords) {
    return (
      <ExperienceState
        kind="loading"
        variant="section"
        skeleton="list"
        skeletonCount={3}
        title="Loading monitoring telemetry..."
        description="Retrieving durable runs, worker checkpoints, and source sync metrics."
      />
    );
  }

  if (feed.status === 'storage_unavailable' && !hasRecords) {
    return (
      <ExperienceState
        kind="unavailable"
        variant="section"
        title={storageUnavailableTitle}
        description={sanitizeUserFacingError(
          feed.message,
          'Durable server-side Firestore credentials are not configured in this environment. No synthetic records are shown.'
        )}
        onRetry={onRetry}
      />
    );
  }

  if (feed.status === 'unavailable' && !hasRecords) {
    return (
      <ExperienceState
        kind={isOffline ? 'offline' : 'unavailable'}
        variant="section"
        title={isOffline ? 'You appear to be offline' : unavailableTitle}
        description={
          isOffline
            ? 'Reconnect to load authoritative monitoring records.'
            : sanitizeUserFacingError(
                feed.message,
                'Unable to retrieve authoritative records right now. Try refreshing to reconnect.'
              )
        }
        onRetry={onRetry}
      />
    );
  }

  return <>{children}</>;
}

function getToneForIngestionStatus(status: string): string {
  switch (status) {
    case 'succeeded':
      return styles.toneCobalt;
    case 'partial_failure':
      return styles.toneViolet;
    case 'failed':
      return styles.toneCoral;
    default:
      return styles.toneNeutral;
  }
}

function getToneForWorkerStatus(status: DurableWorkerRunDocument['status']): string {
  switch (status) {
    case 'completed':
      return styles.toneCobalt;
    case 'running':
    case 'partial':
      return styles.toneViolet;
    case 'failed':
      return styles.toneCoral;
    default:
      return styles.toneNeutral;
  }
}

function getToneForFreshness(
  classification: SourceFreshnessRow['freshnessClassification']
): string {
  switch (classification) {
    case 'healthy':
      return styles.toneCobalt;
    case 'stale':
    case 'in_backoff':
      return styles.toneViolet;
    case 'failing':
      return styles.toneCoral;
    default:
      return styles.toneNeutral;
  }
}

function formatFreshnessLabel(
  classification: SourceFreshnessRow['freshnessClassification']
): string {
  switch (classification) {
    case 'healthy':
      return 'Healthy';
    case 'stale':
      return 'Stale';
    case 'in_backoff':
      return 'In Backoff';
    case 'failing':
      return 'Failing';
    case 'paused_or_quarantined':
      return 'Paused / Quarantined';
    case 'never_synced':
      return 'Never Synced';
  }
}

/* ============================================================================
   1. RECORDED INGESTION RUN HISTORY PANEL
   ============================================================================ */

export function IngestionRunHistoryPanel({
  feed,
  runs,
  totalRecordedCount,
  isOffline = false,
  onRetry,
  onResetFilters,
  onOpenSources,
}: {
  feed: MonitoringFeedState;
  runs: DurableIngestionRunRecord[];
  totalRecordedCount: number;
  isOffline?: boolean;
  onRetry?: () => void;
  onResetFilters?: () => void;
  onOpenSources: () => void;
}) {
  const [expandedRunIds, setExpandedRunIds] = useState<Record<string, boolean>>({});

  const toggleRun = (id: string) => {
    setExpandedRunIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <FeedStateGate
      feed={feed}
      hasRecords={totalRecordedCount > 0}
      isOffline={isOffline}
      onRetry={onRetry}
      unavailableTitle="Ingestion run history is temporarily unavailable"
      storageUnavailableTitle="Durable ingestion storage is not configured"
    >
      {runs.length === 0 ? (
        <ExperienceState
          kind={totalRecordedCount === 0 ? 'empty' : 'no-search-results'}
          variant="section"
          title={
            totalRecordedCount === 0
              ? 'No durable ingestion runs recorded yet'
              : 'No ingestion runs match your current filters'
          }
          description={
            totalRecordedCount === 0
              ? 'Approved sources run through bounded, DNS-pinned batches and record every source outcome here. No synthetic runs are generated.'
              : 'Adjust your search query or status filter to inspect recorded ingestion batches.'
          }
          onSecondaryAction={
            totalRecordedCount === 0
              ? onOpenSources
              : onResetFilters
          }
          secondaryActionLabel={
            totalRecordedCount === 0
              ? 'Open Source Management Studio'
              : onResetFilters
                ? 'Reset filters'
                : undefined
          }
        />
      ) : (
        <div className={styles.recordList}>
          {runs.map((run) => {
            const derivedStatus = deriveIngestionRunStatus(run);
            const metrics = summarizeIngestionRunCounts(run);
            const isExpanded = Boolean(expandedRunIds[run.id]);
            const outcomes = Array.isArray(run.sourceOutcomes) ? run.sourceOutcomes : [];
            const failedOutcomes = outcomes.filter((o) => o.status === 'failed');

            return (
              <article key={run.id} className={styles.recordCard}>
                <div className={styles.recordHeader}>
                  <div className={styles.recordHeaderMain}>
                    <div className={styles.recordTitleRow}>
                      <h3 className={styles.recordTitle}>
                        {run.triggerType === 'scheduled_worker'
                          ? 'Scheduled Ingestion Batch'
                          : 'Authorized Admin Batch'}
                      </h3>
                      <span
                        className={`${styles.statusTag} ${getToneForIngestionStatus(derivedStatus)}`}
                      >
                        {derivedStatus.replace(/_/g, ' ')}
                      </span>
                      <span className={styles.monoCode}>{run.id}</span>
                    </div>
                    <div className={styles.recordMeta}>
                      <span>Started: {formatIsoTimestamp(run.startedAt)}</span>
                      <span>Duration: {formatDurationMs(metrics.durationMs)}</span>
                      <span>Actor: {run.triggeredBy || 'system'}</span>
                      <span>
                        Bounds: {run.maxSourcesPerBatch} sources / {run.maxRecordsPerSource} records
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    className={styles.btnSecondary}
                    onClick={() => toggleRun(run.id)}
                    aria-expanded={isExpanded}
                  >
                    {isExpanded ? 'Hide Source Outcomes' : `Inspect ${outcomes.length} Source Outcomes`}
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>
                </div>

                <div className={styles.metricRow}>
                  <div className={styles.metricCell}>
                    <span className={styles.metricCellLabel}>Discovered</span>
                    <span className={styles.metricCellValue}>{metrics.discoveredCount}</span>
                  </div>
                  <div className={styles.metricCell}>
                    <span className={styles.metricCellLabel}>Staged (New / Diff)</span>
                    <span className={styles.metricCellValue}>
                      {metrics.totalStagedCount} ({metrics.stagedNewCount} / {metrics.stagedMaterialChangeCount})
                    </span>
                  </div>
                  <div className={styles.metricCell}>
                    <span className={styles.metricCellLabel}>Rejected Malformed</span>
                    <span className={styles.metricCellValue}>{metrics.rejectedCount}</span>
                  </div>
                  <div className={styles.metricCell}>
                    <span className={styles.metricCellLabel}>Unchanged</span>
                    <span className={styles.metricCellValue}>{metrics.unchangedCount}</span>
                  </div>
                  <div className={styles.metricCell}>
                    <span className={styles.metricCellLabel}>Sources Succeeded</span>
                    <span className={styles.metricCellValue}>
                      {run.sourcesSucceeded} / {run.sourcesEvaluated}
                    </span>
                  </div>
                  <div className={styles.metricCell}>
                    <span className={styles.metricCellLabel}>Sources Failed / Skipped</span>
                    <span className={styles.metricCellValue}>
                      {run.sourcesFailed} / {run.sourcesSkipped}
                    </span>
                  </div>
                </div>

                {failedOutcomes.length > 0 && !isExpanded && (
                  <div className={styles.errorBox}>
                    <strong>
                      {failedOutcomes.length} source failure{failedOutcomes.length === 1 ? '' : 's'}:
                    </strong>{' '}
                    {failedOutcomes
                      .map((o) => `${o.sourceName} (${o.errorCode || 'error'})`)
                      .join(', ')}
                    . Expand source outcomes to inspect full failure details.
                  </div>
                )}

                {isExpanded && (
                  <div className={styles.expandSection}>
                    <div className={styles.sectionHeadingRow}>
                      <h4 className={styles.sectionHeading}>Per-Source Execution Outcomes</h4>
                      <span className={styles.recordMeta}>
                        Completed: {formatIsoTimestamp(run.completedAt)}
                      </span>
                    </div>

                    {outcomes.length === 0 ? (
                      <p className={styles.recoveryHint}>
                        No individual source outcomes were recorded on this run document.
                      </p>
                    ) : (
                      <div className={styles.outcomeList}>
                        {outcomes.map((outcome) => (
                          <div
                            key={`${run.id}_${outcome.sourceId}`}
                            className={styles.outcomeRow}
                          >
                            <div className={styles.outcomeTop}>
                              <div className={styles.recordTitleRow}>
                                <strong>{outcome.sourceName}</strong>
                                <span
                                  className={`${styles.statusTag} ${
                                    outcome.status === 'failed'
                                      ? styles.toneCoral
                                      : outcome.status === 'succeeded'
                                        ? styles.toneCobalt
                                        : styles.toneNeutral
                                  }`}
                                >
                                  {outcome.status.replace(/_/g, ' ')}
                                </span>
                                <span className={styles.monoCode}>{outcome.sourceId}</span>
                              </div>
                              <span className={styles.recordMeta}>
                                Duration: {formatDurationMs(outcome.durationMs)}
                              </span>
                            </div>

                            <div className={styles.outcomeCounts}>
                              <span>Discovered: {outcome.fetchedCount}</span>
                              <span>Raw Captured: {outcome.capturedRawCount}</span>
                              <span>Staged New: {outcome.stagedNewCount}</span>
                              <span>Material Diffs: {outcome.stagedMaterialChangeCount}</span>
                              <span>Unchanged: {outcome.skippedUnchangedCount}</span>
                              <span>Rejected: {outcome.rejectedMalformedCount}</span>
                              <span>
                                Checkpoint: {outcome.checkpointAdvanced ? 'Advanced' : 'Unchanged'}
                              </span>
                            </div>

                            {(outcome.errorCode || outcome.errorMessage || outcome.retryAfterIso) && (
                              <div className={styles.errorBox}>
                                {outcome.errorCode && (
                                  <div>
                                    <strong>Error code:</strong>{' '}
                                    <span className={styles.monoCode}>{outcome.errorCode}</span>
                                  </div>
                                )}
                                {outcome.errorMessage && <div>{outcome.errorMessage}</div>}
                                {outcome.retryAfterIso && (
                                  <div>
                                    <strong>Backoff retry after:</strong>{' '}
                                    {formatIsoTimestamp(outcome.retryAfterIso)}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </FeedStateGate>
  );
}

/* ============================================================================
   2. WORKER EXECUTION HISTORY, LEASES & CHECKPOINTS PANEL
   ============================================================================ */

export function WorkerExecutionHistoryPanel({
  feed,
  runs,
  totalRecordedCount,
  activeLeases,
  checkpoints,
  isOffline = false,
  onRetry,
  onResetFilters,
}: {
  feed: MonitoringFeedState;
  runs: DurableWorkerRunDocument[];
  totalRecordedCount: number;
  activeLeases: DurableWorkerActiveLeaseDocument[];
  checkpoints: DurableWorkerCheckpointDocument[];
  isOffline?: boolean;
  onRetry?: () => void;
  onResetFilters?: () => void;
}) {
  const [expandedRunIds, setExpandedRunIds] = useState<Record<string, boolean>>({});

  const toggleRun = (id: string) => {
    setExpandedRunIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <FeedStateGate
      feed={feed}
      hasRecords={totalRecordedCount > 0}
      isOffline={isOffline}
      onRetry={onRetry}
      unavailableTitle="Worker execution records are temporarily unavailable"
      storageUnavailableTitle="Durable worker storage is not configured"
    >
      {/* Active Leases & Resumable Checkpoints */}
      {(activeLeases.length > 0 || checkpoints.length > 0) && (
        <div className={styles.expandSection}>
          {activeLeases.length > 0 && (
            <>
              <div className={styles.sectionHeadingRow}>
                <h4 className={styles.sectionHeading}>
                  Active Worker Leases ({activeLeases.length})
                </h4>
                <span className={styles.recordMeta}>
                  Leases prevent overlapping runs for the same job.
                </span>
              </div>
              <div className={styles.subSectionGrid}>
                {activeLeases.map((lease) => (
                  <div key={lease.job} className={styles.subSectionCard}>
                    <div className={styles.recordTitleRow}>
                      <strong>{getWorkerJobLabel(lease.job)}</strong>
                      <span className={`${styles.statusTag} ${styles.toneViolet}`}>
                        <Lock className="w-3 h-3" />
                        Lease Active
                      </span>
                    </div>
                    <div className={styles.recordMeta}>
                      <span>Window: {lease.windowKey}</span>
                      <span>Expires: {formatEpochMs(lease.expiresAtMs)}</span>
                    </div>
                    <span className={styles.monoCode}>
                      Token: {lease.token.slice(0, 18)}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}

          {checkpoints.length > 0 && (
            <>
              <div className={styles.sectionHeadingRow}>
                <h4 className={styles.sectionHeading}>
                  Resumable Job Checkpoints ({checkpoints.length})
                </h4>
                <span className={styles.recordMeta}>
                  Recorded batch cursors stored in workerCheckpoints.
                </span>
              </div>
              <div className={styles.subSectionGrid}>
                {checkpoints.map((cp) => (
                  <div key={cp.jobName} className={styles.subSectionCard}>
                    <div className={styles.recordTitleRow}>
                      <strong>{getWorkerJobLabel(cp.jobName)}</strong>
                      <span
                        className={`${styles.statusTag} ${
                          cp.hasMoreItems ? styles.toneViolet : styles.toneCobalt
                        }`}
                      >
                        {cp.hasMoreItems ? 'More Items Pending' : 'Batch Caught Up'}
                      </span>
                    </div>
                    <div className={styles.recordMeta}>
                      <span>Last window: {cp.lastWindowKey}</span>
                      <span>Updated: {formatIsoTimestamp(cp.updatedAtIso)}</span>
                    </div>
                    <div className={styles.recordMeta}>
                      <span>
                        Cursor:{' '}
                        {cp.cursor ? (
                          <span className={styles.monoCode}>{cp.cursor}</span>
                        ) : (
                          'Start of stream'
                        )}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {runs.length === 0 ? (
        <ExperienceState
          kind={totalRecordedCount === 0 ? 'empty' : 'no-search-results'}
          variant="section"
          title={
            totalRecordedCount === 0
              ? 'No durable worker executions recorded yet'
              : 'No worker runs match your current filters'
          }
          description={
            totalRecordedCount === 0
              ? 'Scheduled background jobs record their execution windows, attempts, retry eligibility, and resumable checkpoints in Firestore. No synthetic worker runs are generated.'
              : 'Adjust your search query, job filter, or status filter to inspect recorded worker executions.'
          }
          onSecondaryAction={totalRecordedCount > 0 ? onResetFilters : undefined}
          secondaryActionLabel={totalRecordedCount > 0 && onResetFilters ? 'Reset filters' : undefined}
        />
      ) : (
        <div className={styles.recordList}>
          {runs.map((run) => {
            const isExpanded = Boolean(expandedRunIds[run.id]);
            const durationMs =
              run.finishedAtMs && run.startedAtMs && run.finishedAtMs >= run.startedAtMs
                ? run.finishedAtMs - run.startedAtMs
                : null;
            const hasDiagnostics = Boolean(
              run.lastErrorMessage || run.failureCategory || run.nextRetryAtMs || run.checkpointCursor
            );

            return (
              <article key={run.id} className={styles.recordCard}>
                <div className={styles.recordHeader}>
                  <div className={styles.recordHeaderMain}>
                    <div className={styles.recordTitleRow}>
                      <h3 className={styles.recordTitle}>{getWorkerJobLabel(run.jobName)}</h3>
                      <span className={`${styles.statusTag} ${getToneForWorkerStatus(run.status)}`}>
                        {run.status}
                      </span>
                      {run.recoveredExpiredLease && (
                        <span className={`${styles.statusTag} ${styles.toneViolet}`}>
                          Recovered Expired Lease
                        </span>
                      )}
                      {run.retryEligible && (
                        <span className={`${styles.statusTag} ${styles.toneCobalt}`}>
                          Retry Eligible
                        </span>
                      )}
                    </div>
                    <div className={styles.recordMeta}>
                      <span>
                        Window: <span className={styles.monoCode}>{run.windowKey}</span>
                      </span>
                      <span>Attempts: {run.attemptCount}</span>
                      <span>Started: {formatEpochMs(run.startedAtMs)}</span>
                      <span>Duration: {formatDurationMs(durationMs)}</span>
                      <span>Batch cap: {run.batchSizeLimit}</span>
                    </div>
                  </div>

                  {hasDiagnostics && (
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      onClick={() => toggleRun(run.id)}
                      aria-expanded={isExpanded}
                    >
                      {isExpanded ? 'Hide Diagnostics' : 'Inspect Checkpoints & Errors'}
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>
                  )}
                </div>

                <div className={styles.metricRow}>
                  <div className={styles.metricCell}>
                    <span className={styles.metricCellLabel}>Processed</span>
                    <span className={styles.metricCellValue}>{run.processedCount}</span>
                  </div>
                  <div className={styles.metricCell}>
                    <span className={styles.metricCellLabel}>Succeeded</span>
                    <span className={styles.metricCellValue}>{run.succeededCount}</span>
                  </div>
                  <div className={styles.metricCell}>
                    <span className={styles.metricCellLabel}>Failed</span>
                    <span className={styles.metricCellValue}>{run.failedCount}</span>
                  </div>
                  <div className={styles.metricCell}>
                    <span className={styles.metricCellLabel}>Dead-Lettered</span>
                    <span className={styles.metricCellValue}>{run.deadLetteredCount}</span>
                  </div>
                  <div className={styles.metricCell}>
                    <span className={styles.metricCellLabel}>Skipped Duplicates</span>
                    <span className={styles.metricCellValue}>{run.skippedDuplicateCount}</span>
                  </div>
                  <div className={styles.metricCell}>
                    <span className={styles.metricCellLabel}>Checkpoint</span>
                    <span className={styles.metricCellValue}>
                      {run.checkpointCursor ? run.checkpointCursor.slice(0, 12) : 'None'}
                    </span>
                  </div>
                </div>

                {run.lastErrorMessage && !isExpanded && (
                  <div className={styles.errorBox}>
                    <strong>{formatFailureCategoryLabel(run.failureCategory)}:</strong>{' '}
                    {run.lastErrorMessage}
                  </div>
                )}

                {isExpanded && (
                  <div className={styles.expandSection}>
                    <div className={styles.recordMeta}>
                      <span>
                        Run ID: <span className={styles.monoCode}>{run.id}</span>
                      </span>
                      <span>
                        Job Key: <span className={styles.monoCode}>{run.jobName}</span>
                      </span>
                      <span>Finished: {formatEpochMs(run.finishedAtMs)}</span>
                      <span>Has More Items: {run.hasMoreItems ? 'Yes' : 'No'}</span>
                      <span>
                        Retry Eligible: {run.retryEligible ? 'Yes' : 'No'}
                      </span>
                      {run.nextRetryAtMs && (
                        <span>Next Eligible Retry: {formatEpochMs(run.nextRetryAtMs)}</span>
                      )}
                    </div>

                    {run.checkpointCursor && (
                      <div className={styles.recordMeta}>
                        <span>
                          Checkpoint Cursor:{' '}
                          <span className={styles.monoCode}>{run.checkpointCursor}</span>
                        </span>
                      </div>
                    )}

                    {run.lastErrorMessage && (
                      <div className={styles.errorBox}>
                        <div>
                          <strong>Failure Category:</strong>{' '}
                          {formatFailureCategoryLabel(run.failureCategory)}
                        </div>
                        <div>{run.lastErrorMessage}</div>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </FeedStateGate>
  );
}

/* ============================================================================
   3. DEAD-LETTER QUEUE & AUTHORIZED RECOVERY PANEL
   ============================================================================ */

export function DeadLetterQueuePanel({
  feed,
  deadLetters,
  totalRecordedCount,
  activeLeases,
  canManageSources,
  busyDeadLetterId,
  isOffline = false,
  onRetry,
  onResetFilters,
  onRecoverDeadLetter,
}: {
  feed: MonitoringFeedState;
  deadLetters: DurableWorkerDeadLetterDocument[];
  totalRecordedCount: number;
  activeLeases: DurableWorkerActiveLeaseDocument[];
  canManageSources: boolean;
  busyDeadLetterId: string | null;
  isOffline?: boolean;
  onRetry?: () => void;
  onResetFilters?: () => void;
  onRecoverDeadLetter: (payload: {
    deadLetterId: string;
    action: 'acknowledge_dead_letter' | 'requeue_dead_letter_item';
    reason: string;
  }) => Promise<void>;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [reasonById, setReasonById] = useState<Record<string, string>>({});

  const activeLeaseByJob = new Map<string, DurableWorkerActiveLeaseDocument>();
  for (const lease of activeLeases) {
    activeLeaseByJob.set(lease.job, lease);
  }

  return (
    <FeedStateGate
      feed={feed}
      hasRecords={totalRecordedCount > 0}
      isOffline={isOffline}
      onRetry={onRetry}
      unavailableTitle="Dead-letter queue is temporarily unavailable"
      storageUnavailableTitle="Durable worker storage is not configured"
    >
      {deadLetters.length === 0 ? (
        <ExperienceState
          kind={totalRecordedCount === 0 ? 'empty' : 'no-search-results'}
          variant="section"
          title={
            totalRecordedCount === 0
              ? 'No worker dead-letter records in queue'
              : 'No dead-letter items match your current filters'
          }
          description={
            totalRecordedCount === 0
              ? 'Items that exhaust their bounded worker retry budget are isolated here with full error diagnostics and idempotency keys.'
              : 'Adjust your search or recovery-status filter to inspect recorded dead-letter entries.'
          }
          onSecondaryAction={totalRecordedCount > 0 ? onResetFilters : undefined}
          secondaryActionLabel={totalRecordedCount > 0 && onResetFilters ? 'Reset filters' : undefined}
        />
      ) : (
        <div className={styles.recordList}>
          {deadLetters.map((item) => {
            const recoveryStatus = getDeadLetterRecoveryStatus(item);
            const requeueSupported = isDeadLetterRequeueSupported(item.failureCategory);
            const activeLease = activeLeaseByJob.get(item.jobName);
            const isExpanded = expandedId === item.deadLetterId;
            const reasonValue = reasonById[item.deadLetterId] || '';
            const isBusy = busyDeadLetterId === item.deadLetterId;
            const reasonValid = reasonValue.trim().length >= 5;

            return (
              <article key={item.deadLetterId} className={styles.recordCard}>
                <div className={styles.recordHeader}>
                  <div className={styles.recordHeaderMain}>
                    <div className={styles.recordTitleRow}>
                      <h3 className={styles.recordTitle}>
                        {getWorkerJobLabel(item.jobName)}
                      </h3>
                      <span
                        className={`${styles.statusTag} ${
                          recoveryStatus === 'open'
                            ? styles.toneCoral
                            : recoveryStatus === 'requeued_for_next_window'
                              ? styles.toneCobalt
                              : styles.toneNeutral
                        }`}
                      >
                        {recoveryStatus.replace(/_/g, ' ')}
                      </span>
                      <span className={`${styles.statusTag} ${styles.toneViolet}`}>
                        {formatFailureCategoryLabel(item.failureCategory)}
                      </span>
                    </div>

                    <div className={styles.recordMeta}>
                      <span>
                        Failed Item: <span className={styles.monoCode}>{item.failedItemId}</span>
                      </span>
                      <span>
                        Window: <span className={styles.monoCode}>{item.windowKey}</span>
                      </span>
                      <span>Attempts Exhausted: {item.attemptsExhausted}</span>
                      <span>Recorded: {formatIsoTimestamp(item.recordedAtIso)}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    className={styles.btnSecondary}
                    onClick={() =>
                      setExpandedId(isExpanded ? null : item.deadLetterId)
                    }
                    aria-expanded={isExpanded}
                  >
                    {isExpanded ? 'Hide Details' : 'Details & Recovery'}
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>
                </div>

                <div className={styles.errorBox}>
                  <strong>Error Reason:</strong> {item.errorReason}
                </div>

                {isExpanded && (
                  <div className={styles.expandSection}>
                    <div className={styles.recordMeta}>
                      <span>
                        Dead-Letter ID: <span className={styles.monoCode}>{item.deadLetterId}</span>
                      </span>
                      <span>
                        Run Doc: <span className={styles.monoCode}>{item.runDocId}</span>
                      </span>
                      <span>
                        Downstream Key:{' '}
                        <span className={styles.monoCode}>{item.downstreamIdempotencyKey}</span>
                      </span>
                    </div>

                    {recoveryStatus !== 'open' ? (
                      <div className={styles.recoveryPanel}>
                        <div className={styles.recordTitleRow}>
                          <CheckCircle2 className="w-4 h-4 text-[#2e5bff]" />
                          <strong>
                            {recoveryStatus === 'requeued_for_next_window'
                              ? 'Item reset to retry_pending for the next scheduled window'
                              : 'Dead-letter acknowledged and closed'}
                          </strong>
                        </div>
                        <div className={styles.recordMeta}>
                          <span>By: {item.recoveredByEmail || 'Admin operator'}</span>
                          <span>At: {formatIsoTimestamp(item.recoveredAtIso)}</span>
                          {item.recoveryAuditEventId && (
                            <span>
                              Audit ID:{' '}
                              <span className={styles.monoCode}>{item.recoveryAuditEventId}</span>
                            </span>
                          )}
                        </div>
                        {item.recoveryReason && (
                          <p className={styles.recoveryHint}>
                            <strong>Recorded reason:</strong> {item.recoveryReason}
                          </p>
                        )}
                      </div>
                    ) : !canManageSources ? (
                      <div className={styles.recoveryPanel}>
                        <p className={styles.recoveryHint}>
                          Read-only view. Dead-letter recovery requires the{' '}
                          <span className={styles.monoCode}>manage_sources</span> permission.
                        </p>
                      </div>
                    ) : (
                      <div className={styles.recoveryPanel}>
                        <div className={styles.sectionHeadingRow}>
                          <h4 className={styles.sectionHeading}>Authorized Recovery Actions</h4>
                          <span className={styles.recordMeta}>
                            Every action writes an immutable admin audit log.
                          </span>
                        </div>

                        {!requeueSupported && (
                          <p className={styles.recoveryHint}>
                            Automatic requeue is disabled for permanent failure categories (
                            {formatFailureCategoryLabel(item.failureCategory)}). Resolve the
                            underlying source permissions or validation error first, then
                            acknowledge this dead-letter entry.
                          </p>
                        )}

                        {requeueSupported && activeLease && (
                          <p className={styles.recoveryHint}>
                            Requeue is paused while an active worker lease holds{' '}
                            <strong>{getWorkerJobLabel(item.jobName)}</strong> (expires{' '}
                            {formatEpochMs(activeLease.expiresAtMs)}). Wait for the active
                            window to finish so lease guarantees remain intact.
                          </p>
                        )}

                        <input
                          type="text"
                          className={styles.reasonInput}
                          value={reasonValue}
                          onChange={(e) =>
                            setReasonById((prev) => ({
                              ...prev,
                              [item.deadLetterId]: e.target.value,
                            }))
                          }
                          placeholder="Enter recovery or acknowledgement reason (minimum 5 characters)..."
                          aria-label={`Recovery reason for ${item.deadLetterId}`}
                          disabled={isBusy}
                        />

                        <div className={styles.recoveryRow}>
                          {requeueSupported && (
                            <button
                              type="button"
                              className={styles.btnCobalt}
                              disabled={!reasonValid || isBusy || Boolean(activeLease)}
                              onClick={() =>
                                void onRecoverDeadLetter({
                                  deadLetterId: item.deadLetterId,
                                  action: 'requeue_dead_letter_item',
                                  reason: reasonValue.trim(),
                                })
                              }
                            >
                              <RotateCcw className="w-4 h-4" />
                              {isBusy ? 'Processing...' : 'Requeue Item for Next Window'}
                            </button>
                          )}

                          <button
                            type="button"
                            className={styles.btnSecondary}
                            disabled={!reasonValid || isBusy}
                            onClick={() =>
                              void onRecoverDeadLetter({
                                deadLetterId: item.deadLetterId,
                                action: 'acknowledge_dead_letter',
                                reason: reasonValue.trim(),
                              })
                            }
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            {isBusy ? 'Processing...' : 'Acknowledge & Close'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </FeedStateGate>
  );
}

/* ============================================================================
   4. SOURCE FRESHNESS, BACKOFF & STALE MONITORING PANEL
   ============================================================================ */

export function SourceFreshnessPanel({
  feed,
  rows,
  totalRecordedCount,
  isOffline = false,
  onRetry,
  onResetFilters,
  onOpenSources,
}: {
  feed: MonitoringFeedState;
  rows: SourceFreshnessRow[];
  totalRecordedCount: number;
  isOffline?: boolean;
  onRetry?: () => void;
  onResetFilters?: () => void;
  onOpenSources: () => void;
}) {
  const [expandedSourceIds, setExpandedSourceIds] = useState<Record<string, boolean>>({});

  return (
    <FeedStateGate
      feed={feed}
      hasRecords={totalRecordedCount > 0}
      isOffline={isOffline}
      onRetry={onRetry}
      unavailableTitle="Source freshness records are temporarily unavailable"
      storageUnavailableTitle="Durable source registry storage is not configured"
    >
      {rows.length === 0 ? (
        <ExperienceState
          kind={totalRecordedCount === 0 ? 'empty' : 'no-search-results'}
          variant="section"
          title={
            totalRecordedCount === 0
              ? 'No durable sources registered yet'
              : 'No sources match your current freshness filter'
          }
          description={
            totalRecordedCount === 0
              ? 'Register approved official sources in the Source Management Studio to monitor last successful sync, consecutive failures, exponential backoff, and staleness.'
              : 'Adjust your search or freshness classification filter to view registered sources.'
          }
          onSecondaryAction={
            totalRecordedCount === 0 ? onOpenSources : onResetFilters
          }
          secondaryActionLabel={
            totalRecordedCount === 0
              ? 'Open Source Management Studio'
              : onResetFilters
                ? 'Reset filters'
                : undefined
          }
        />
      ) : (
        <div className={styles.recordList}>
          {rows.map((row) => {
            const hasErrorDetails = Boolean(row.lastErrorCode || row.lastErrorSummary);
            const isExpanded = Boolean(expandedSourceIds[row.sourceId]);

            return (
              <article key={row.sourceId} className={styles.recordCard}>
                <div className={styles.recordHeader}>
                  <div className={styles.recordHeaderMain}>
                    <div className={styles.recordTitleRow}>
                      <h3 className={styles.recordTitle}>{row.sourceName}</h3>
                      <span
                        className={`${styles.statusTag} ${getToneForFreshness(row.freshnessClassification)}`}
                      >
                        {formatFreshnessLabel(row.freshnessClassification)}
                      </span>
                      <span className={`${styles.statusTag} ${styles.toneNeutral}`}>
                        {row.lifecycleState.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <div className={styles.recordMeta}>
                      <span>{row.freshnessDetail}</span>
                    </div>
                  </div>

                  <div className={styles.recoveryRow}>
                    {hasErrorDetails && (
                      <button
                        type="button"
                        className={styles.btnGhost}
                        onClick={() =>
                          setExpandedSourceIds((prev) => ({
                            ...prev,
                            [row.sourceId]: !prev[row.sourceId],
                          }))
                        }
                        aria-expanded={isExpanded}
                      >
                        {isExpanded ? 'Hide Error' : 'Inspect Error'}
                      </button>
                    )}
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      onClick={onOpenSources}
                    >
                      Source Studio
                      <ArrowUpRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className={styles.metricRow}>
                  <div className={styles.metricCell}>
                    <span className={styles.metricCellLabel}>Last Successful Sync</span>
                    <span className={styles.metricCellValue}>
                      {row.lastSuccessAt ? formatIsoTimestamp(row.lastSuccessAt) : 'Never'}
                    </span>
                  </div>
                  <div className={styles.metricCell}>
                    <span className={styles.metricCellLabel}>Polling Cadence</span>
                    <span className={styles.metricCellValue}>
                      {formatElapsedMinutes(row.pollingIntervalMinutes)}
                    </span>
                  </div>
                  <div className={styles.metricCell}>
                    <span className={styles.metricCellLabel}>Consecutive Failures</span>
                    <span className={styles.metricCellValue}>{row.consecutiveFailures}</span>
                  </div>
                  <div className={styles.metricCell}>
                    <span className={styles.metricCellLabel}>Backoff Window</span>
                    <span className={styles.metricCellValue}>
                      {row.isBackoffActive && row.retryAfterIso
                        ? formatIsoTimestamp(row.retryAfterIso)
                        : 'Not in backoff'}
                    </span>
                  </div>
                </div>

                {isExpanded && hasErrorDetails && (
                  <div className={styles.errorBox}>
                    {row.lastErrorCode && (
                      <div>
                        <strong>Error Code:</strong>{' '}
                        <span className={styles.monoCode}>{row.lastErrorCode}</span>
                      </div>
                    )}
                    {row.lastErrorSummary && <div>{row.lastErrorSummary}</div>}
                    <div className={styles.recordMeta}>
                      <span>Method: {row.ingestionMethod.replace(/_/g, ' ')}</span>
                      {row.lastRunId && (
                        <span>
                          Last Run: <span className={styles.monoCode}>{row.lastRunId}</span>
                        </span>
                      )}
                      {row.lastCursor && (
                        <span>
                          Cursor: <span className={styles.monoCode}>{row.lastCursor}</span>
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </FeedStateGate>
  );
}

/* ============================================================================
   5. DUPLICATE DETECTION PANEL (OPPORTUNITY RECORDS VS WORKER EXECUTIONS)
   ============================================================================ */

export function DuplicateDetectionPanel({
  ingestionFeed,
  workersFeed,
  duplicateOpportunities,
  duplicateWorkerExecutions,
  query,
  isOffline = false,
  onRetry,
  onOpenModeration,
}: {
  ingestionFeed: MonitoringFeedState;
  workersFeed: MonitoringFeedState;
  duplicateOpportunities: DuplicateOpportunityRecordItem[];
  duplicateWorkerExecutions: DuplicateWorkerExecutionItem[];
  query: string;
  isOffline?: boolean;
  onRetry?: () => void;
  onOpenModeration: () => void;
}) {
  const normalizedQuery = query.trim().toLowerCase();

  const filteredOpportunityDuplicates = duplicateOpportunities.filter((item) => {
    if (!normalizedQuery) return true;
    return [
      item.title,
      item.organization,
      item.sourceName,
      item.canonicalUrl,
      item.matchType,
      item.matchedOpportunityId || '',
      item.detail,
    ].some((v) => v.toLowerCase().includes(normalizedQuery));
  });

  const filteredWorkerDuplicates = duplicateWorkerExecutions.filter((item) => {
    if (!normalizedQuery) return true;
    return [
      item.jobName,
      getWorkerJobLabel(item.jobName),
      item.windowKey,
      item.downstreamIdempotencyKey || '',
      item.itemId || '',
      item.detail,
    ].some((v) => v.toLowerCase().includes(normalizedQuery));
  });

  return (
    <div className={styles.splitGrid}>
      {/* Left Column: Duplicate Opportunity Records */}
      <section className={styles.splitColumn} aria-label="Duplicate opportunity records">
        <div className={styles.splitColumnHeader}>
          <div>
            <h3 className={styles.splitTitle}>Duplicate Opportunity Records</h3>
            <p className={styles.splitSub}>
              Content, canonical URL, and fingerprint matches detected during ingestion so
              duplicate listings are never published to students.
            </p>
          </div>
          <span className={`${styles.statusTag} ${styles.toneViolet}`}>
            <CopyCheck className="w-3.5 h-3.5" />
            {ingestionFeed.status === 'available'
              ? filteredOpportunityDuplicates.length
              : '--'}
          </span>
        </div>

        <FeedStateGate
          feed={ingestionFeed}
          hasRecords={duplicateOpportunities.length > 0}
          isOffline={isOffline}
          onRetry={onRetry}
          unavailableTitle="Ingestion duplicate records unavailable"
          storageUnavailableTitle="Durable ingestion storage not configured"
        >
          {filteredOpportunityDuplicates.length === 0 ? (
            <ExperienceState
              kind={duplicateOpportunities.length === 0 ? 'empty' : 'no-search-results'}
              variant="section"
              compact
              title={
                duplicateOpportunities.length === 0
                  ? 'No duplicate opportunity matches recorded'
                  : 'No duplicate opportunity matches for this query'
              }
              description="Matching canonical URLs, repeated raw captures, and high-similarity staging candidates appear here when observed."
            />
          ) : (
            <div className={styles.recordList}>
              {filteredOpportunityDuplicates.map((item) => (
                <article key={item.id} className={styles.outcomeRow}>
                  <div className={styles.outcomeTop}>
                    <div className={styles.recordTitleRow}>
                      <strong>{item.title}</strong>
                      <span
                        className={`${styles.statusTag} ${
                          item.detectionKind === 'staging_duplicate_match'
                            ? styles.toneCoral
                            : styles.toneCobalt
                        }`}
                      >
                        {item.detectionKind === 'staging_duplicate_match'
                          ? 'Staging Match'
                          : `Seen ${item.observationCount}x`}
                      </span>
                    </div>
                  </div>
                  <p className={styles.recoveryHint}>{item.detail}</p>
                  <div className={styles.recordMeta}>
                    <span>Source: {item.sourceName}</span>
                    <span>Match: {item.matchType.replace(/_/g, ' ')}</span>
                    {item.similarityScore !== null && (
                      <span>Similarity: {Math.round(item.similarityScore * 100)}%</span>
                    )}
                    {item.matchedOpportunityId && (
                      <span>
                        Matched ID:{' '}
                        <span className={styles.monoCode}>{item.matchedOpportunityId}</span>
                      </span>
                    )}
                  </div>
                  <div className={styles.recoveryRow}>
                    {isSafePublicHttpUrl(item.canonicalUrl) && (
                      <a
                        href={item.canonicalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={styles.externalLink}
                      >
                        Official Source URL
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                    {item.detectionKind === 'staging_duplicate_match' && (
                      <button
                        type="button"
                        className={styles.btnGhost}
                        onClick={onOpenModeration}
                      >
                        Inspect in Moderation
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </FeedStateGate>
      </section>

      {/* Right Column: Duplicate Worker Executions */}
      <section className={styles.splitColumn} aria-label="Duplicate worker executions">
        <div className={styles.splitColumnHeader}>
          <div>
            <h3 className={styles.splitTitle}>Duplicate Worker Executions</h3>
            <p className={styles.splitSub}>
              Idempotent window replays, item retries, and expired-lease recoveries prevented
              from producing duplicate side effects.
            </p>
          </div>
          <span className={`${styles.statusTag} ${styles.toneCobalt}`}>
            <RefreshCw className="w-3.5 h-3.5" />
            {workersFeed.status === 'available' ? filteredWorkerDuplicates.length : '--'}
          </span>
        </div>

        <FeedStateGate
          feed={workersFeed}
          hasRecords={duplicateWorkerExecutions.length > 0}
          isOffline={isOffline}
          onRetry={onRetry}
          unavailableTitle="Worker execution records unavailable"
          storageUnavailableTitle="Durable worker storage not configured"
        >
          {filteredWorkerDuplicates.length === 0 ? (
            <ExperienceState
              kind={duplicateWorkerExecutions.length === 0 ? 'empty' : 'no-search-results'}
              variant="section"
              compact
              title={
                duplicateWorkerExecutions.length === 0
                  ? 'No duplicate worker executions recorded'
                  : 'No duplicate worker executions match this query'
              }
              description="Replayed execution windows, multi-attempt item deliveries, and recovered leases will appear here with their idempotency keys."
            />
          ) : (
            <div className={styles.recordList}>
              {filteredWorkerDuplicates.map((item) => (
                <article key={item.id} className={styles.outcomeRow}>
                  <div className={styles.outcomeTop}>
                    <div className={styles.recordTitleRow}>
                      <strong>{getWorkerJobLabel(item.jobName)}</strong>
                      <span
                        className={`${styles.statusTag} ${
                          item.recoveredExpiredLease ? styles.toneViolet : styles.toneCobalt
                        }`}
                      >
                        {item.executionKind === 'run_idempotent_replay_or_retry'
                          ? 'Window Replay / Retry'
                          : 'Item Idempotency'}
                      </span>
                    </div>
                  </div>
                  <p className={styles.recoveryHint}>{item.detail}</p>
                  <div className={styles.recordMeta}>
                    <span>
                      Window: <span className={styles.monoCode}>{item.windowKey}</span>
                    </span>
                    <span>Attempts: {item.attemptCount}</span>
                    <span>Skipped: {item.skippedDuplicateCount}</span>
                    <span>Status: {item.statusLabel}</span>
                    <span>Recorded: {formatEpochMs(item.recordedAtMs)}</span>
                  </div>
                  {item.downstreamIdempotencyKey && (
                    <div className={styles.recordMeta}>
                      <span>
                        Downstream Key:{' '}
                        <span className={styles.monoCode}>{item.downstreamIdempotencyKey}</span>
                      </span>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </FeedStateGate>
      </section>
    </div>
  );
}

/* ============================================================================
   6. MATERIAL-CHANGE MONITORING PANEL
   ============================================================================ */

export function MaterialChangesPanel({
  feed,
  items,
  totalRecordedCount,
  isOffline = false,
  onRetry,
  onResetFilters,
  onOpenModeration,
}: {
  feed: MonitoringFeedState;
  items: MaterialChangeMonitoringItem[];
  totalRecordedCount: number;
  isOffline?: boolean;
  onRetry?: () => void;
  onResetFilters?: () => void;
  onOpenModeration: () => void;
}) {
  return (
    <FeedStateGate
      feed={feed}
      hasRecords={totalRecordedCount > 0}
      isOffline={isOffline}
      onRetry={onRetry}
      unavailableTitle="Material-change staging records are temporarily unavailable"
      storageUnavailableTitle="Durable ingestion storage is not configured"
    >
      {items.length === 0 ? (
        <ExperienceState
          kind={totalRecordedCount === 0 ? 'empty' : 'no-search-results'}
          variant="section"
          title={
            totalRecordedCount === 0
              ? 'No material-change proposals staged'
              : 'No material changes match your current filters'
          }
          description={
            totalRecordedCount === 0
              ? 'When an approved source changes deadlines, compensation, eligibility, application links, or posts closure notices, diffs are staged here for moderator review without silently altering live listings.'
              : 'Adjust your search query, change category, or review status filter to inspect staged diffs.'
          }
          onSecondaryAction={totalRecordedCount > 0 ? onResetFilters : undefined}
          secondaryActionLabel={totalRecordedCount > 0 && onResetFilters ? 'Reset filters' : undefined}
        />
      ) : (
        <div className={styles.recordList}>
          {items.map((item) => (
            <article key={item.stagingId} className={styles.recordCard}>
              <div className={styles.recordHeader}>
                <div className={styles.recordHeaderMain}>
                  <div className={styles.recordTitleRow}>
                    <h3 className={styles.recordTitle}>{item.title}</h3>
                    <span
                      className={`${styles.statusTag} ${
                        item.highestSeverity === 'critical'
                          ? styles.toneCoral
                          : item.highestSeverity === 'high'
                            ? styles.toneViolet
                            : styles.toneCobalt
                      }`}
                    >
                      <GitCompare className="w-3 h-3" />
                      {item.highestSeverity} severity
                    </span>
                    <span
                      className={`${styles.statusTag} ${
                        item.status === 'pending_review' ? styles.toneCoral : styles.toneNeutral
                      }`}
                    >
                      {item.status.replace(/_/g, ' ')}
                    </span>
                    {item.hasClosureSignal && (
                      <span className={`${styles.statusTag} ${styles.toneCoral}`}>
                        Closure Notice Detected
                      </span>
                    )}
                  </div>

                  <div className={styles.recordMeta}>
                    <span>Organization: {item.organization}</span>
                    <span>Source: {item.sourceName}</span>
                    <span>
                      Categories:{' '}
                      {item.categories.map(formatMaterialChangeCategoryLabel).join(', ')}
                    </span>
                    {item.targetOpportunityId && (
                      <span>
                        Target Listing:{' '}
                        <span className={styles.monoCode}>{item.targetOpportunityId}</span>
                      </span>
                    )}
                    <span>Detected: {formatIsoTimestamp(item.createdAt)}</span>
                  </div>
                </div>

                <div className={styles.recoveryRow}>
                  {isSafePublicHttpUrl(item.canonicalUrl) && (
                    <a
                      href={item.canonicalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={styles.btnGhost}
                    >
                      Official Source
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                  <button
                    type="button"
                    className={styles.btnCobalt}
                    onClick={onOpenModeration}
                  >
                    Review in Moderation Hub
                    <ArrowUpRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {item.changes.length > 0 && (
                <div className={styles.diffList}>
                  {item.changes.map((change, idx) => (
                    <div
                      key={`${item.stagingId}_${change.field}_${idx}`}
                      className={styles.diffRow}
                    >
                      <div className={styles.diffFieldLabel}>
                        <span>{formatMaterialChangeFieldLabel(change.field)}</span>
                        <span
                          className={`${styles.statusTag} ${
                            change.severity === 'critical'
                              ? styles.toneCoral
                              : change.severity === 'high'
                                ? styles.toneViolet
                                : styles.toneNeutral
                          }`}
                        >
                          {change.severity}
                        </span>
                      </div>

                      <div className={styles.diffBoxPrev}>
                        <span className={styles.diffBoxHeading}>Published Value</span>
                        <span className={styles.diffValuePrev}>
                          {change.previousValue || 'Not previously set'}
                        </span>
                      </div>

                      <div className={styles.diffBoxNext}>
                        <span className={styles.diffBoxHeading}>Detected Source Value</span>
                        <span className={styles.diffValueNext}>
                          {change.proposedValue || 'Removed or empty at source'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </FeedStateGate>
  );
}
