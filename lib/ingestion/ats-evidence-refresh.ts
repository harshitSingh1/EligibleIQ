/**
 * Read-only triage and bounded owner-authorized refresh of pending ATS evidence.
 * Offline and live work are deliberately separate. Neither changes canonical
 * records, resolves conflicts, approves proposals, or publishes opportunities.
 */
import { randomUUID } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import { acquireWorkerLease, finishWorkerLease } from '@/lib/backend/workers/durable-worker-lease';
import {
  DurableIngestionStoreError,
  getRawRecordsByIdentitiesFromFirestore,
  listStagingItemsFromFirestore,
  type DurableIngestionStagingItem,
  type DurableRawRecordDocument,
} from '@/lib/ingestion/durable-firestore-store';
import {
  computeStagingInputRevision,
  loadEvidenceAssessmentsByTargets,
  runEvidenceAssessmentBatchServer,
} from '@/lib/ingestion/evidence-assessment-service';
import {
  EVIDENCE_VERIFICATION_SCHEMA_VERSION,
  VERIFICATION_CRITERIA_ORDER,
  type PersistedVerificationAssessment,
} from '@/lib/ingestion/evidence-verification';

const SCAN_LIMIT = 250;
const MAX_TARGETS = 12;
const MAX_SOURCES = 4;
const PER_SOURCE = 3;
const OFFLINE_REFRESH_MS = 24 * 60 * 60_000;
const LIVE_RETRY_MS = 6 * 60 * 60_000;
const SOURCE_COOLDOWN_MS = 5 * 60_000;

export type AtsRefreshDisposition =
  | 'not_exact_pending_ats' | 'raw_revision_hold' | 'availability_or_deadline_hold'
  | 'offline_due' | 'non_availability_hold' | 'fresh' | 'live_retry_cooldown' | 'live_due';

export type AtsRefreshRow = {
  id: string; sourceId: string; title: string; externalRecordId: string;
  disposition: AtsRefreshDisposition; lastAssessedAt: string | null;
  lastLiveAt: string | null;
  inputRevision?: string;
};

function isExactPendingAts(item: DurableIngestionStagingItem): boolean {
  const provider = item.connectorType === 'greenhouse_job_board' ? 'greenhouse'
    : item.connectorType === 'lever_job_board' ? 'lever'
    : item.connectorType === 'ashby_job_board' ? 'ashby' : null;
  const parts = (item.externalRecordId || '').split(':');
  return item.status === 'pending_review' && item.proposalKind !== 'closure_detected_proposal' &&
    Boolean(provider && parts.length === 3 && parts[0] === provider &&
      /^[a-z0-9][a-z0-9._-]{0,80}$/.test(parts[1]) &&
      (provider === 'greenhouse' ? /^[0-9]{1,20}$/ : /^[a-zA-Z0-9_-]{1,128}$/).test(parts[2]));
}

function isExactCurrentRaw(item: DurableIngestionStagingItem, raw?: DurableRawRecordDocument): raw is DurableRawRecordDocument {
  return Boolean(raw && raw.ingestionIdentityId === item.ingestionIdentityId &&
    raw.sourceId === item.sourceId && raw.externalRecordId === item.externalRecordId &&
    raw.contentHashSha256 && raw.contentHashSha256 === item.contentHashSha256);
}

function recent(iso: string | null | undefined, nowMs: number, maxAgeMs: number) {
  const ms = Date.parse(iso || '');
  return Number.isFinite(ms) && ms <= nowMs && nowMs - ms < maxAgeMs;
}

function latestLiveAt(a?: PersistedVerificationAssessment): string | null {
  if (!a) return null;
  const values = [a.verifiedAt, a.verificationMode === 'live_revalidated' ? a.assessedAt : null]
    .filter((v): v is string => Boolean(v && Number.isFinite(Date.parse(v))));
  return values.sort((x, y) => Date.parse(y) - Date.parse(x))[0] || null;
}

/** Classify only; no network, writes or optimistic promotion of missing evidence. */
export function classifyPendingAtsEvidence(item: DurableIngestionStagingItem, raw: DurableRawRecordDocument | undefined,
  previous: PersistedVerificationAssessment | undefined, nowMs: number): AtsRefreshDisposition {
  if (!isExactPendingAts(item)) return 'not_exact_pending_ats';
  if (!isExactCurrentRaw(item, raw)) return 'raw_revision_hold';
  const deadline = Date.parse(item.proposedOpportunity.deadlineExactAt || '');
  if (item.proposedOpportunity.availabilityStatus === 'closed_window' ||
      item.proposedOpportunity.deadlineType === 'Closed' ||
      (Number.isFinite(deadline) && deadline <= nowMs)) return 'availability_or_deadline_hold';

  if (!previous || previous.targetKind !== 'staging_item' || previous.targetId !== item.id ||
      previous.sourceId !== item.sourceId ||
      previous.inputRevision !== computeStagingInputRevision(item, raw) ||
      previous.schemaVersion !== EVIDENCE_VERIFICATION_SCHEMA_VERSION) return 'offline_due';

  const checks = previous.checks || [];
  const availability = checks.find(check => check.id === 'availability');
  if (availability?.result === 'failed' || checks.some(check => check.id === 'deadline' && check.result === 'failed')) {
    // Keep explicit closure/upcoming observations held for curator/ingestion review;
    // never retry them as if no fresh evidence existed on the same raw revision.
    return 'availability_or_deadline_hold';
  }
  // Recompute malformed or older offline findings before authorizing live work.
  if (checks.length !== VERIFICATION_CRITERIA_ORDER.length ||
      VERIFICATION_CRITERIA_ORDER.some(id => !checks.some(check => check.id === id)) ||
      !recent(previous.assessedAt, nowMs, OFFLINE_REFRESH_MS)) return 'offline_due';

  // Live HTTP is useful only when every other criterion is actually satisfied.
  if (checks.some(check => check.id !== 'availability' &&
      !(check.result === 'passed' || (!check.mandatory && check.result === 'not_applicable'))) ||
      previous.blockingConflicts?.length) return 'non_availability_hold';
  if (availability?.result === 'passed' && previous.observationFresh &&
      previous.freshnessStatus === 'fresh' && Date.parse(previous.expiresAt || '') > nowMs) return 'fresh';

  if (availability?.result !== 'passed' && availability?.result !== 'unknown' && availability?.result !== 'unavailable') {
    return 'non_availability_hold';
  }
  // Do not keep hammering an unavailable or inconclusive exact vacancy.
  if (availability.result !== 'passed' && recent(latestLiveAt(previous), nowMs, LIVE_RETRY_MS)) return 'live_retry_cooldown';
  return 'live_due';
}

export function selectPendingAtsEvidence(rows: AtsRefreshRow[], options: {
  verifyLive: boolean; nowMs: number; maxTargets?: number; maxSources?: number;
}): AtsRefreshRow[] {
  const bound = (value: number | undefined, limit: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.max(1, Math.min(limit, Math.floor(value))) : limit;
  const cap = bound(options.maxTargets, MAX_TARGETS);
  const sourceCap = bound(options.maxSources, MAX_SOURCES);
  const desired = options.verifyLive ? 'live_due' : 'offline_due';
  const coolingSources = new Set(rows.filter(row => recent(row.lastLiveAt, options.nowMs, SOURCE_COOLDOWN_MS)).map(row => row.sourceId));
  const groups = new Map<string, AtsRefreshRow[]>();
  const seen = new Set<string>();
  const stamp = (iso: string | null) => Date.parse(iso || '') || 0;
  const ordered = rows.filter(row => row.disposition === desired)
    .sort((a, b) => stamp(a.lastAssessedAt) - stamp(b.lastAssessedAt) || a.id.localeCompare(b.id));
  for (const row of ordered) {
    if (options.verifyLive && coolingSources.has(row.sourceId)) continue;
    const key = row.sourceId + '|' + row.externalRecordId;
    if (options.verifyLive && seen.has(key)) continue;
    seen.add(key);
    const group = groups.get(row.sourceId) || [];
    group.push(row);
    groups.set(row.sourceId, group);
  }
  const result: AtsRefreshRow[] = [];
  // Oldest assessed or never assessed first, bounded and spread across sources.
  for (const group of Array.from(groups.values()).slice(0, sourceCap)) {
    result.push(...group.slice(0, Math.min(PER_SOURCE, cap - result.length)));
    if (result.length >= cap) break;
  }
  return result;
}

type RefreshOptions = {
  db: Firestore; nowMs: number; verifyLive: boolean; sourceIds?: string[];
  maxTargets?: number; maxSources?: number; maxHttpRequests?: number;
};

export async function planPendingAtsEvidence(options: RefreshOptions) {
  const rows = await listStagingItemsFromFirestore({
    db: options.db, status: 'pending_review', limit: SCAN_LIMIT,
    ...(options.sourceIds?.length === 1 ? { sourceId: options.sourceIds[0] } : {}),
  });
  const scoped = rows.filter(row => !options.sourceIds?.length || options.sourceIds.includes(row.sourceId));
  const exact = scoped.filter(isExactPendingAts);
  const raw = await getRawRecordsByIdentitiesFromFirestore(exact.map(row => row.ingestionIdentityId), { db: options.db });
  const rawById = new Map(raw.map(row => [row.ingestionIdentityId, row]));
  const assessments = await loadEvidenceAssessmentsByTargets(exact.map(row => ({ targetKind: 'staging_item', targetId: row.id })), { db: options.db });
  const triage: AtsRefreshRow[] = scoped.map(row => ({
    id: row.id, sourceId: row.sourceId, externalRecordId: row.externalRecordId || '',
    title: row.proposedOpportunity.title,
    disposition: classifyPendingAtsEvidence(row, rawById.get(row.ingestionIdentityId), assessments[row.id], options.nowMs),
    lastAssessedAt: assessments[row.id]?.assessedAt || null,
    lastLiveAt: latestLiveAt(assessments[row.id]),
    ...(isExactCurrentRaw(row, rawById.get(row.ingestionIdentityId)) ? {
      inputRevision: computeStagingInputRevision(row, rawById.get(row.ingestionIdentityId)!),
    } : {}),
  }));
  const counts: Record<string, number> = {};
  for (const row of triage) counts[row.disposition] = (counts[row.disposition] || 0) + 1;
  const selected = selectPendingAtsEvidence(triage, options);
  return { scannedPending: rows.length, scopedPending: scoped.length, scanLimit: SCAN_LIMIT,
    scanMayBeTruncated: rows.length >= SCAN_LIMIT, counts, selectedCount: selected.length, selected, triage };
}

/**
 * Same authoritative owner permission checks as assess-evidence. Apply mode
 * serializes automatic refresh runs with the existing ingestion worker lease.
 * The lease is not a grant of admin identity or publication authority.
 */
export async function runPendingAtsEvidenceRefresh(actor: VerifiedServerIdentity, options: RefreshOptions & { mode: 'dry_run' | 'apply' }) {
  const report = (plan: Awaited<ReturnType<typeof planPendingAtsEvidence>>, assessment: Awaited<ReturnType<typeof runEvidenceAssessmentBatchServer>> | null) => ({
    operation: 'refresh-pending-ats', mode: options.mode, phase: options.verifyLive ? 'live' : 'offline',
    ...plan, httpRequestsExecuted: assessment?.httpRequestsExecuted || 0,
    persistedCount: assessment?.persistedCount || 0, autoPublishedCount: 0 as const, assessment,
  });
  if (options.mode === 'dry_run') return report(await planPendingAtsEvidence(options), null);
  const windowKey = 'ats-evidence-' + (options.verifyLive ? 'live-' : 'offline-') + randomUUID();
  const lock = await acquireWorkerLease(options.db, 'source_content_change_detection', windowKey, Date.now(), 15 * 60_000);
  if (lock.state !== 'acquired') throw new DurableIngestionStoreError('CONFLICT', 'Another durable ingestion or evidence refresh worker is active.', 409);
  try {
    const plan = await planPendingAtsEvidence(options);
    const maxHttpRequests = Math.min(30, Math.max(1, Math.floor(options.maxHttpRequests ?? 30)));
    const assessment = plan.selected.length ? await runEvidenceAssessmentBatchServer(actor, {
      db: options.db, scope: 'pending_review', targetKind: 'staging_item',
      stagingIds: plan.selected.map(row => row.id), maxRecords: plan.selected.length,
      expectedPendingStagingRevisions: Object.fromEntries(plan.selected.map(row => [row.id, row.inputRevision || ''])),
      verifyLive: options.verifyLive, authorizeLiveVerification: options.verifyLive,
      maxHttpRequests, mode: 'apply', persist: true, nowIso: new Date(options.nowMs).toISOString(),
    }) : null;
    const finalized = await finishWorkerLease(options.db, lock.lease, 'completed', Date.now(), {
      processedCount: assessment?.totalEvaluated || 0, succeededCount: assessment?.persistedCount || 0,
      failedCount: 0, hasMoreItems: false,
    });
    if (!finalized) throw new DurableIngestionStoreError('CONFLICT', 'Evidence refresh completed but its worker lease expired before finalization. Inspect current assessments.', 409);
    return report(plan, assessment);
  } catch (error) {
    try {
      await finishWorkerLease(options.db, lock.lease, 'failed', Date.now(), {
        retryEligible: true, lastErrorMessage: error instanceof Error ? error.message.slice(0, 500) : 'Evidence refresh failed',
      });
    } catch { /* Preserve the primary error. */ }
    throw error;
  }
}
