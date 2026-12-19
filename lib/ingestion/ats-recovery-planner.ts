/**
 * Bounded automatic recovery of incomplete private ATS notices.
 * Read-only planning. Running recovery only uses the existing governed ingestion
 * transaction and never grants evidence readiness or publishes an opportunity.
 */
import type { Firestore } from 'firebase-admin/firestore';
import {
  getRawRecordsByIdentitiesFromFirestore, getSourceFromFirestore,
  getIngestionCheckpointFromFirestore, listStagingItemsFromFirestore,
  type DurableIngestionCheckpoint, type DurableIngestionStagingItem,
  type DurableRawRecordDocument,
} from '@/lib/ingestion/durable-firestore-store';
import { ATS_NOTICE_CAPTURE_MAX_CHARS } from '@/lib/ingestion/ats-eligibility-and-relevance';
import { cleanText } from '@/lib/ingestion/normalization';
import { computeStagingInputRevision, loadEvidenceAssessmentsByTargets } from '@/lib/ingestion/evidence-assessment-service';
import type { PersistedVerificationAssessment } from '@/lib/ingestion/evidence-verification';
import { validateApprovedSourceForFetch } from '@/lib/ingestion/source-registry';
import { resolveConnectorTypeForSource, runDurableIngestionBatch } from '@/lib/ingestion/durable-ingestion-orchestrator';

export const ATS_RECOVERY_SCAN_LIMIT = 250;
const MAX_TARGETS = 12;
const MAX_SOURCES = 4;
const PER_SOURCE = 3;
const COOLDOWN_MS = 5 * 60_000;

export type AtsRecoveryTarget = {
  id: string; sourceId: string; externalRecordId: string; title: string; reason: string;
};

function providerOf(item: DurableIngestionStagingItem) {
  return item.connectorType === 'greenhouse_job_board' ? 'greenhouse'
    : item.connectorType === 'lever_job_board' ? 'lever'
    : item.connectorType === 'ashby_job_board' ? 'ashby' : null;
}

export function classifyAtsRecoveryCandidate(
  item: DurableIngestionStagingItem, raw: DurableRawRecordDocument | undefined,
  assessment?: PersistedVerificationAssessment
): string | null {
  const provider = providerOf(item);
  const parts = (item.externalRecordId || '').split(':');
  if (item.status !== 'pending_review' || item.proposalKind === 'closure_detected_proposal' ||
    !provider || parts.length !== 3 || parts[0] !== provider ||
    !/^[a-z0-9][a-z0-9._-]{0,80}$/.test(parts[1] || '') ||
    !(provider === 'greenhouse' ? /^[0-9]{1,20}$/ : /^[a-zA-Z0-9_-]{1,128}$/).test(parts[2] || '')) return null;
  if (!raw || raw.ingestionIdentityId !== item.ingestionIdentityId ||
    raw.sourceId !== item.sourceId || raw.externalRecordId !== item.externalRecordId ||
    !raw.contentHashSha256 || raw.contentHashSha256 !== item.contentHashSha256) return null;
  if (assessment?.inputRevision === computeStagingInputRevision(item, raw) &&
    assessment?.checks?.some((check) => (check.id === 'availability' || check.id === 'deadline') && check.result === 'failed')) return null;
  if (item.proposedOpportunity.availabilityStatus === 'closed_window' ||
    item.proposedOpportunity.deadlineType === 'Closed') return null;
  const length = (raw.rawDescription || '').length;
  // Re-fetching a notice already at the current hard capture ceiling cannot
  // make it complete. Keep it in curator review rather than loop forever.
  if (raw.noticeCaptureComplete === false && length >= ATS_NOTICE_CAPTURE_MAX_CHARS) return null;
  if (item.enrichmentStatus === 'incomplete_title_summary_only' ||
    item.proposedOpportunity.enrichmentStatus === 'incomplete_title_summary_only' ||
    !cleanText(raw.rawDescription || '')) return 'Incomplete title/summary-only capture';
  if (raw.noticeCaptureComplete === false) return 'Explicit incomplete notice capture';
  const legacyLimit = provider === 'greenhouse' ? 6000 : 4000;
  if (raw.noticeCaptureComplete === undefined && length >= legacyLimit) return 'Legacy notice may be truncated at the old capture limit';
  return null;
}

/** Source fairness and cursor rotation prevent one permanently unavailable posting
 * from occupying every subsequent scheduled recovery batch. */
export function selectAtsRecoveryTargets(
  candidates: AtsRecoveryTarget[], checkpoints: ReadonlyMap<string, DurableIngestionCheckpoint | null>,
  options: { nowMs: number; maxTargets?: number; maxSources?: number; sourceRecordCaps?: ReadonlyMap<string, number> }
): AtsRecoveryTarget[] {
  const bound = (value: number | undefined, ceiling: number) => typeof value === 'number' && Number.isFinite(value)
    ? Math.min(ceiling, Math.max(1, Math.floor(value))) : ceiling;
  const total = bound(options.maxTargets, MAX_TARGETS);
  const sources = bound(options.maxSources, MAX_SOURCES);
  const groups = new Map<string, AtsRecoveryTarget[]>();
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const key = candidate.sourceId + '|' + candidate.externalRecordId;
    if (seen.has(key)) continue;
    seen.add(key);
    const checkpoint = checkpoints.get(candidate.sourceId);
    const last = Date.parse(checkpoint?.atsRecovery?.lastAttemptAt || '');
    const backoff = Date.parse(checkpoint?.retryAfterIso || '');
    const breaker = Date.parse(checkpoint?.circuitBreakerOpenUntilIso || '');
    const daily = checkpoint?.dailyRequestDateUtc === new Date(options.nowMs).toISOString().slice(0, 10)
      ? checkpoint.dailyRequestCount || 0 : 0;
    if (daily >= 60 || backoff > options.nowMs || breaker > options.nowMs ||
      (Number.isFinite(last) && options.nowMs - last < COOLDOWN_MS)) continue;
    const group = groups.get(candidate.sourceId) || [];
    group.push(candidate);
    groups.set(candidate.sourceId, group);
  }
  const ordered = [...groups.entries()].sort(([a], [b]) =>
    (Date.parse(checkpoints.get(a)?.atsRecovery?.lastAttemptAt || '') || 0) -
    (Date.parse(checkpoints.get(b)?.atsRecovery?.lastAttemptAt || '') || 0) || a.localeCompare(b));
  const result: AtsRecoveryTarget[] = [];
  for (const [sourceId, group] of ordered.slice(0, sources)) {
    if (result.length >= total) break;
    const cursor = checkpoints.get(sourceId)?.atsRecovery?.afterExternalId || '';
    group.sort((a, b) => a.externalRecordId.localeCompare(b.externalRecordId) || a.id.localeCompare(b.id));
    const orderedGroup = [...group.filter((row) => row.externalRecordId.localeCompare(cursor) > 0),
      ...group.filter((row) => row.externalRecordId.localeCompare(cursor) <= 0)];
    const limit = Math.min(PER_SOURCE, options.sourceRecordCaps?.get(sourceId) ?? PER_SOURCE, total - result.length);
    result.push(...orderedGroup.slice(0, Math.max(0, limit)));
  }
  return result;
}

export async function planAutomaticAtsRecovery(options: {
  db: Firestore; nowMs: number; sourceIds?: string[]; maxTargets?: number; maxSources?: number;
}) {
  const rows = await listStagingItemsFromFirestore({ db: options.db, status: 'pending_review', limit: ATS_RECOVERY_SCAN_LIMIT });
  const scoped = rows.filter(row => providerOf(row) && (!options.sourceIds?.length || options.sourceIds.includes(row.sourceId)));
  const rawRecords = await getRawRecordsByIdentitiesFromFirestore(scoped.map(row => row.ingestionIdentityId), { db: options.db });
  const rawById = new Map(rawRecords.map(raw => [raw.ingestionIdentityId, raw]));
  const possible = scoped.filter(row => classifyAtsRecoveryCandidate(row, rawById.get(row.ingestionIdentityId)));
  const assessments = await loadEvidenceAssessmentsByTargets(possible.map(row => ({ targetKind: 'staging_item', targetId: row.id })), { db: options.db });
  const candidates: AtsRecoveryTarget[] = possible.flatMap(row => {
    const reason = classifyAtsRecoveryCandidate(row, rawById.get(row.ingestionIdentityId), assessments[row.id]);
    return reason ? [{ id: row.id, sourceId: row.sourceId, externalRecordId: row.externalRecordId!, title: row.proposedOpportunity.title, reason }] : [];
  });
  const sourceIds = [...new Set(candidates.map(row => row.sourceId))];
  const checkpoints = new Map<string, DurableIngestionCheckpoint | null>();
  const sourceRecordCaps = new Map<string, number>();
  const approvedSources = new Map<string, string>();
  // Source records and checkpoint documents are loaded once per candidate source.
  for (const id of sourceIds) {
    const source = await getSourceFromFirestore(id, { db: options.db });
    const connector = source ? resolveConnectorTypeForSource(source) : null;
    if (!source || !connector || !['greenhouse_job_board', 'lever_job_board', 'ashby_job_board'].includes(connector) ||
      !validateApprovedSourceForFetch(source, source.sourceEndpointUrl, { expectedConnectorType: connector, allowDegraded: true }).allowed) continue;
    approvedSources.set(id, connector.split('_')[0]);
    sourceRecordCaps.set(id, source.maxRecordsPerRun);
    checkpoints.set(id, await getIngestionCheckpointFromFirestore(id, { db: options.db }));
  }
  const targets = selectAtsRecoveryTargets(candidates.filter(row => approvedSources.get(row.sourceId) === row.externalRecordId.split(':')[0]), checkpoints,
    { nowMs: options.nowMs, maxTargets: options.maxTargets, maxSources: options.maxSources, sourceRecordCaps });
  return {
    scannedPending: rows.length, scanLimit: ATS_RECOVERY_SCAN_LIMIT,
    scanMayBeTruncated: rows.length >= ATS_RECOVERY_SCAN_LIMIT,
    recoverableCandidatesInScan: candidates.length, selectedCount: targets.length,
    targets, autoPublishedCount: 0 as const,
  };
}

export async function runAutomaticAtsRecovery(options: {
  db: Firestore; nowMs: number; sourceIds?: string[]; maxTargets?: number; maxSources?: number;
  triggeredBy: string; triggerType: 'manual_admin' | 'scheduled_worker'; mode: 'dry_run' | 'apply';
}) {
  const plan = await planAutomaticAtsRecovery(options);
  const run = options.mode === 'apply' && plan.targets.length ? await runDurableIngestionBatch({
    db: options.db, targetStagingIds: plan.targets.map(row => row.id), automaticRecovery: true,
    triggeredBy: options.triggeredBy, triggerType: options.triggerType, nowMs: options.nowMs,
    maxSourcesPerBatch: new Set(plan.targets.map(row => row.sourceId)).size,
    maxRecordsPerSource: PER_SOURCE, retryLimit: 0, enableGeminiAssist: false,
  }) : null;
  return { operation: 'recover-incomplete-ats', mode: options.mode, ...plan, run };
}
