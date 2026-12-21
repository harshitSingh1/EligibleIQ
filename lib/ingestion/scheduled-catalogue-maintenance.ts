/**
 * Bounded catalogue maintenance with independent scheduler and verified owner entry points.
 * Neither capability authorizes admin review or publication.
 */
import { createHash, randomUUID } from 'node:crypto';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import { FieldPath, type Firestore } from 'firebase-admin/firestore';
import { invalidateCacheNamespace } from '@/lib/backend/core/api-utils';
import {
  acquireWorkerLease, assertActiveWorkerLeaseInTransaction, authorizeScheduler, finishWorkerLease, type WorkerLease,
} from '@/lib/backend/workers/durable-worker-lease';
import { MODERATION_ESCALATION_TASKS_COLLECTION, normalizeWorkerWindowKey } from '@/lib/backend/workers/durable-worker-engine';
import { countOpenAvailabilityReports, OPEN_AVAILABILITY_REPORT_SCAN_LIMIT } from '@/lib/admin/application-feedback-analytics';
import { resolveAtsApiEndpoint } from '@/lib/catalogue/evidence-revalidation';
import { isValidIsoCalendarDate, readCatalogueRecord } from '@/lib/catalogue/records';
import { detectContradictoryDeadlineFields, isOpportunityDeadlineExpired, parseExactOfficialDeadlineTimestamp, type OpportunityRecord } from '@/lib/opportunities-data';
import { DurableIngestionStoreError } from '@/lib/ingestion/durable-firestore-store';
import { planPendingAtsEvidence } from '@/lib/ingestion/ats-evidence-refresh';
import {
  assessPublishedOpportunitySourceGovernance, computeOpportunityInputRevision, FIRESTORE_EVIDENCE_VERIFICATION_COLLECTION, loadEvidenceAssessmentsByTargets, runScheduledEvidenceAssessmentBatchServer, runEvidenceAssessmentBatchServer,
} from '@/lib/ingestion/evidence-assessment-service';
import { getSourceFromFirestore } from '@/lib/ingestion/durable-firestore-store';
import { OFFICIAL_WEB_OBSERVATIONS, OFFICIAL_WEB_TARGET_LIMIT, isPublishedOfficialWebCandidate,
  selectPublishedOfficialWebChecks, observePublishedOfficialWebNotice, persistOfficialWebObservation, assessPublishedOfficialWebPolicy,
  MANUAL_REVIEW_TARGET_LIMIT, publishedManualReviewReason, publishedManualReviewTaskId,
  publishedManualReviewDue, persistPublishedManualReviewTask, type OfficialWebObservation } from '@/lib/ingestion/published-official-availability';
import type { SourceRegistryRecord } from '@/lib/ingestion/source-registry';
import type { PersistedVerificationAssessment } from '@/lib/ingestion/evidence-verification';

export const CATALOGUE_MAINTENANCE_PHASES = ['offline', 'live', 'published', 'published_web', 'expiry'] as const;
export type CatalogueMaintenancePhase = typeof CATALOGUE_MAINTENANCE_PHASES[number];

const PAGE = 250;
const LIVE_TARGETS = 6;
const EXPIRY_TARGETS = 25;
const DAY = 24 * 60 * 60_000;
const REPORTED_RETRY = 6 * 60 * 60_000;
const CURSORS = 'catalogueMaintenanceState';

export function hasElapsedKnownDeadline(opp: OpportunityRecord, nowIso: string): boolean {
  // Never infer closure from unspecified dates, report counts, HTTP errors,
  // a contradictory rolling flag or a status-only closure marker.
  return opp.status === 'published' && opp.deadlineType === 'Officially announced' &&
    (isValidIsoCalendarDate(opp.deadline) || Boolean(parseExactOfficialDeadlineTimestamp(opp.deadlineExactAt)) || Boolean(parseExactOfficialDeadlineTimestamp(opp.deadline))) &&
    !detectContradictoryDeadlineFields(opp, nowIso).isContradictory &&
    // Ignore status-only closure markers and let the authoritative IST date
    // evaluator determine whether the actual closing instant elapsed.
    isOpportunityDeadlineExpired({
      deadline: opp.deadline, deadlineExactAt: opp.deadlineExactAt,
      status: 'published', deadlineType: 'Officially announced',
    }, nowIso);
}

export function selectPublishedAtsChecks(
  rows: OpportunityRecord[], assessments: Record<string, PersistedVerificationAssessment>,
  reports: ReadonlyMap<string, { distinctReporters: number }>, nowMs: number,
): OpportunityRecord[] {
  const nowIso = new Date(nowMs).toISOString();
  const due = rows.filter(opp => {
    if (opp.status !== 'published' || !opp.primarySourceId || !resolveAtsApiEndpoint(opp) ||
        isOpportunityDeadlineExpired(opp, nowIso)) return false;
    const prev = assessments[opp.id];
    if (!prev || prev.inputRevision !== computeOpportunityInputRevision(opp, null) ||
        prev.verificationMode !== 'live_revalidated') return true;
    const age = nowMs - Date.parse(prev.assessedAt);
    return !Number.isFinite(age) || age < 0 || age >= (reports.has(opp.id) ? REPORTED_RETRY : DAY);
  });
  return due.sort((a, b) => (reports.get(b.id)?.distinctReporters || 0) - (reports.get(a.id)?.distinctReporters || 0) ||
    (Date.parse(assessments[a.id]?.assessedAt || '') || 0) - (Date.parse(assessments[b.id]?.assessedAt || '') || 0) ||
    a.id.localeCompare(b.id));
}

/** Owner-facing, read-only explanation of published monitoring coverage. */
export function describePublishedMonitoring(
  opp: OpportunityRecord, source: SourceRegistryRecord | null,
  assessment: PersistedVerificationAssessment | undefined, observation: OfficialWebObservation | undefined, nowIso: string,
) {
  const ats = resolveAtsApiEndpoint(opp);
  const route = ats ? 'ats_api' : isPublishedOfficialWebCandidate(opp, nowIso) ? 'official_web' : 'manual';
  const expiry = hasElapsedKnownDeadline(opp, nowIso);
  const policy = !opp.primarySourceId ? { allowed: false, reasons: ['No registered primary source on canonical record.'] }
    : isOpportunityDeadlineExpired(opp, nowIso) ? { allowed: false, reasons: ['Record currently excluded from availability monitoring by its deadline or lifecycle.'] }
    : route === 'ats_api' ? assessPublishedOpportunitySourceGovernance(opp, source)
    : route === 'official_web' ? assessPublishedOfficialWebPolicy(opp, source, nowIso)
    : { allowed: false, reasons: ['No supported exact-vacancy or official-notice monitoring route.'] };
  const revision = computeOpportunityInputRevision(opp, null);
  const sourceCheck = assessment?.checks?.find(check => check.id === 'source');
  const availability = assessment?.checks?.find(check => check.id === 'availability');
  return {
    id: opp.id, title: opp.title, organization: opp.organization, category: opp.category,
    sourceId: opp.primarySourceId || null, sourceName: source?.name || null,
    sourceMethod: source?.ingestionMethod || null, sourcePermission: source?.permissionStatus || null,
    sourceVerification: source?.verificationStatus || null, sourceLifecycle: source?.lifecycleState || null,
    sourceEndpoint: source?.sourceEndpointUrl || null, officialUrl: opp.officialUrl,
    route, atsKind: ats?.kind || null, atsBoardUrl: ats?.boardUrl || null,
    policyAllowed: policy.allowed, policyReasons: policy.reasons, recordedDeadlineElapsed: expiry,
    lastAssessment: assessment ? {
      currentRevision: assessment.inputRevision === revision, assessedAt: assessment.assessedAt,
      verifiedAt: assessment.verifiedAt || null, freshness: assessment.freshnessStatus,
      verificationMode: assessment.verificationMode, readiness: assessment.readiness,
      sourceResult: sourceCheck?.result || null, sourceReason: sourceCheck?.reason || null,
      availabilityResult: availability?.result || null, availabilityReason: availability?.reason || null,
      availabilityRefs: availability?.evidenceRefs || [],
    } : null,
    lastOfficialWebObservation: observation ? {
      currentRevision: observation.inputRevision === revision && observation.sourceId === opp.primarySourceId && observation.checkedUrl === opp.officialUrl,
      checkedAt: observation.checkedAt, status: observation.status, reason: observation.reason,
      httpStatus: observation.httpStatus, requests: observation.requests,
    } : null,
  };
}

export async function auditPublishedMonitoring(actor: VerifiedServerIdentity | null | undefined, db: Firestore, nowMs = Date.now()) {
  if (!actor?.uid || !actor.email || !actor.emailVerified || actor.adminRole !== 'super_admin' || !actor.roleStorageAvailable) {
    throw new DurableIngestionStoreError('FORBIDDEN', 'Verified active owner required.', 403);
  }
  const nowIso = new Date(nowMs).toISOString();
  // One bounded independent scan; do not advance the actual maintenance cursors.
  const snap = await db.collection('opportunities').where('status', '==', 'published').orderBy(FieldPath.documentId()).limit(PAGE + 1).get();
  const scanned = snap.docs.slice(0, PAGE);
  const rows = scanned.flatMap(doc => {
    const data = doc.data();
    const parsed = readCatalogueRecord(doc.id, data, { allowDraftStatus: false });
    return parsed ? [{ ...data, ...parsed, id: doc.id } as OpportunityRecord] : [];
  });
  const sourceIds = [...new Set(rows.map(row => row.primarySourceId).filter((id): id is string => Boolean(id)))];
  const sources = new Map(await Promise.all(sourceIds.map(async id => [id, await getSourceFromFirestore(id, { db })] as const)));
  const assessments = await loadEvidenceAssessmentsByTargets(rows.map(row => ({ targetKind: 'opportunity' as const, targetId: row.id })), { db });
  const observations = new Map<string, OfficialWebObservation>();
  for (let offset = 0; offset < rows.length; offset += 100) {
    const docs = await db.getAll(...rows.slice(offset, offset + 100).map(row => db.collection(OFFICIAL_WEB_OBSERVATIONS).doc(row.id)));
    for (const doc of docs) if (doc.exists) observations.set(doc.id, doc.data() as OfficialWebObservation);
  }
  const entries = rows.map(opp => describePublishedMonitoring(opp, sources.get(opp.primarySourceId || '') || null, assessments[opp.id], observations.get(opp.id), nowIso));
  const routeCounts: Record<string, number> = {};
  const policyHoldCounts: Record<string, number> = {};
  for (const entry of entries) {
    routeCounts[entry.route] = (routeCounts[entry.route] || 0) + 1;
    for (const reason of entry.policyReasons) policyHoldCounts[reason] = (policyHoldCounts[reason] || 0) + 1;
  }
  return {
    operation: 'audit-published-monitoring', readOnly: true, externalHttpRequests: 0, auditedAt: nowIso,
    scanned: scanned.length, parsed: entries.length, scanMayBeTruncated: snap.docs.length > PAGE,
    invalidRecordIds: scanned.filter(doc => !rows.some(row => row.id === doc.id)).map(doc => doc.id),
    routeCounts, policyAllowedCount: entries.filter(entry => entry.policyAllowed).length,
    policyHeldCount: entries.filter(entry => !entry.policyAllowed).length, policyHoldCounts, entries,
  };
}

async function readPublishedPage(db: Firestore, phase: 'published' | 'published_web' | 'expiry') {
  const cursorRef = db.collection(CURSORS).doc(phase);
  const cursorDoc = await cursorRef.get();
  const cursor = cursorDoc.data()?.afterId;
  let query = db.collection('opportunities').where('status', '==', 'published').orderBy(FieldPath.documentId());
  if (typeof cursor === 'string' && cursor) query = query.startAfter(cursor);
  const snap = await query.limit(PAGE).get();
  return { cursorRef, next: snap.docs.length === PAGE ? snap.docs[snap.docs.length - 1].id : null,
    rows: snap.docs.flatMap(doc => {
      const data = doc.data();
      const parsed = readCatalogueRecord(doc.id, data, { allowDraftStatus: false });
      return parsed ? [{ ...data, ...parsed, id: doc.id } as OpportunityRecord] : [];
    }), scanned: snap.docs.length };
}

async function expireOne(db: Firestore, lease: WorkerLease, id: string, nowIso: string, principal: MaintenancePrincipal): Promise<boolean> {
  const auditId = 'aud-' + randomUUID();
  return db.runTransaction(async tx => {
    const ref = db.collection('opportunities').doc(id);
    const snap = await tx.get(ref);
    await assertActiveWorkerLeaseInTransaction(tx, db, lease);
    const opp = snap.exists ? readCatalogueRecord(id, snap.data()!, { allowDraftStatus: false }) : null;
    if (!opp || !hasElapsedKnownDeadline(opp, nowIso)) return false;
    tx.update(ref, { status: 'expired', lifecycleState: 'expired', updatedAt: nowIso,
      lastContentChangeAt: nowIso, revisionCount: (opp.revisionCount || 0) + 1 });
    tx.delete(db.collection('publicOpportunities').doc(id));
    tx.create(db.collection('adminAuditLogs').doc(auditId), {
      id: auditId, actorUid: principal.kind === 'owner' ? principal.actor.uid : 'cron-worker',
      actorEmail: principal.kind === 'owner' ? principal.actor.email : 'scheduler',
      actorRole: principal.kind === 'owner' ? 'super_admin' : 'system',
      action: 'opportunity_expired', targetEntityType: 'opportunity', targetEntityId: id,
      targetLabel: opp.title, previousState: opp.lifecycleState || opp.status, newState: 'expired',
      reason: 'Recorded official deadline elapsed under IST evaluation; no external verification claimed.',
      timestamp: nowIso,
    });
    return true;
  });
}

/** One private task per canonical revision and signal; never resolves reports or changes publication. */
async function flagAvailability(db: Firestore, lease: WorkerLease, assessment: PersistedVerificationAssessment, nowIso: string) {
  const availability = assessment.checks.find(check => check.id === 'availability');
  const identity = assessment.checks.find(check => check.id === 'identity');
  const finding = availability?.result === 'failed' ? availability : identity?.result === 'conflict' ? identity : null;
  if (!finding) return false;
  const taskId = 'mod_ats_' + createHash('sha256').update(
    assessment.targetId + ':' + assessment.inputRevision + ':' + finding.id + ':' + finding.result
  ).digest('hex').slice(0, 24);
  return db.runTransaction(async tx => {
    const ref = db.collection(MODERATION_ESCALATION_TASKS_COLLECTION).doc(taskId);
    const [task, canonical, persisted] = await Promise.all([tx.get(ref),
      tx.get(db.collection('opportunities').doc(assessment.targetId)),
      tx.get(db.collection(FIRESTORE_EVIDENCE_VERIFICATION_COLLECTION).doc(assessment.id))]);
    await assertActiveWorkerLeaseInTransaction(tx, db, lease);
    const parsed = canonical.exists ? readCatalogueRecord(canonical.id, canonical.data()!, { allowDraftStatus: false }) : null;
    const opp = parsed ? { ...canonical.data(), ...parsed, id: canonical.id } as OpportunityRecord : null;
    if (task.exists || persisted.data()?.version !== assessment.version || !opp || opp.status !== 'published' ||
        computeOpportunityInputRevision(opp, null) !== assessment.inputRevision) return false;
    tx.create(ref, {
      taskId, opportunityId: opp.id, opportunityTitle: opp.title, createdAtIso: nowIso,
      triggerType: finding.id === 'availability' ? 'SOURCE_UNAVAILABLE_404_OR_5XX' : 'SOURCE_CONTENT_CHANGED',
      summary: 'Exact ATS verification requires human review: ' + finding.reason.slice(0, 300),
      status: 'open_for_human_review', jobName: lease.job, windowKey: lease.windowKey,
      evidenceAssessmentId: assessment.id,
    });
    return true;
  });
}

type MaintenanceOptions = { db: Firestore; phase: CatalogueMaintenancePhase; windowKey: string; nowMs?: number };
type MaintenancePrincipal = { kind: 'scheduler'; authorization: string | null } | { kind: 'owner'; actor: VerifiedServerIdentity };

async function assessMaintenancePlan(principal: MaintenancePrincipal, options: Parameters<typeof runScheduledEvidenceAssessmentBatchServer>[1]) {
  if (principal.kind === 'scheduler') return runScheduledEvidenceAssessmentBatchServer(principal.authorization, options);
  const staging = options.stagingRevisions;
  const published = options.publishedRevisions;
  const ids = Object.keys(staging || published || {});
  if (Boolean(staging) === Boolean(published) || ids.length < 1 || ids.length > 12 ||
      (published && !options.verifyLive)) {
    throw new DurableIngestionStoreError('VALIDATION_ERROR', 'Expected one bounded current-record assessment plan.', 400);
  }
  return runEvidenceAssessmentBatchServer(principal.actor, {
    db: options.db, schedulerLease: options.lease, nowIso: options.nowIso, verifyLive: options.verifyLive,
    authorizeLiveVerification: options.verifyLive, maxHttpRequests: Math.min(30, options.maxHttpRequests),
    maxRecords: ids.length, mode: 'apply', persist: true,
    ...(staging ? { targetKind: 'staging_item' as const, scope: 'pending_review' as const,
      stagingIds: ids, expectedPendingStagingRevisions: staging } :
      { targetKind: 'opportunity' as const, scope: 'opportunities' as const,
        opportunityIds: ids, expectedPublishedOpportunityRevisions: published }),
  });
}

export async function runScheduledCatalogueMaintenance(authorization: string | null, options: MaintenanceOptions) {
  if (!authorizeScheduler(authorization, process.env.CRON_WORKER_SECRET)) {
    throw new DurableIngestionStoreError('FORBIDDEN', 'Scheduler authentication required.', 403);
  }
  return runCatalogueMaintenance({ kind: 'scheduler', authorization }, options, 'apply');
}

/** Trusted local CLI entry point. The CLI resolves an active owner from Firebase Auth and Firestore first. */
export async function runOwnerCatalogueMaintenance(
  actor: VerifiedServerIdentity | null | undefined,
  options: MaintenanceOptions & { mode?: 'dry_run' | 'apply'; verifyLive?: boolean },
) {
  if (!actor?.uid || !actor.email || !actor.emailVerified || actor.adminRole !== 'super_admin' || !actor.roleStorageAvailable) {
    throw new DurableIngestionStoreError('FORBIDDEN', 'Verified active owner required.', 403);
  }
  const mode = options.mode ?? 'dry_run';
  if (mode === 'apply' && ['live', 'published', 'published_web'].includes(options.phase) && !options.verifyLive) {
    throw new DurableIngestionStoreError('VALIDATION_ERROR', 'Explicit live verification authorization required.', 400);
  }
  return runCatalogueMaintenance({ kind: 'owner', actor }, options, mode);
}

async function runCatalogueMaintenance(principal: MaintenancePrincipal, options: MaintenanceOptions, mode: 'dry_run' | 'apply') {
  if (!CATALOGUE_MAINTENANCE_PHASES.includes(options.phase)) {
    throw new DurableIngestionStoreError('VALIDATION_ERROR', 'Unsupported maintenance phase.', 400);
  }
  const { db, phase } = options;
  const nowMs = options.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const windowKey = normalizeWorkerWindowKey('catalogue-' + phase + '_' + normalizeWorkerWindowKey(options.windowKey));
  // A preview performs Firestore reads only, without leases, cursor writes or external fetches.
  const lock = mode === 'apply' ? await acquireWorkerLease(db, 'source_content_change_detection', windowKey, Date.now(), 15 * 60_000) : null;
  const lease = lock?.state === 'acquired' ? lock.lease : null;
  const summary = { phase, mode, windowKey, alreadyCompleted: lock?.state === 'completed',
    scanned: 0, selected: 0, selectedIds: [] as string[], persisted: 0, expired: 0, flagged: 0, httpRequests: 0,
    sweepContinues: false, manualReviewSelected: 0, manualReviewTasks: 0, autoPublishedCount: 0 as const };
  if (lock?.state === 'completed') return summary;
  if (mode === 'apply' && !lease) throw new DurableIngestionStoreError('CONFLICT', 'Another catalogue worker is active.', 409);
  try {
    if (phase === 'offline' || phase === 'live') {
      const plan = await planPendingAtsEvidence({ db, nowMs, verifyLive: phase === 'live', maxTargets: LIVE_TARGETS, maxSources: 3 });
      summary.scanned = plan.scannedPending;
      summary.selected = plan.selected.length;
      summary.selectedIds = plan.selected.map(row => row.id);
      summary.sweepContinues = plan.scanMayBeTruncated || (plan.counts[phase === 'live' ? 'live_due' : 'offline_due'] || 0) > plan.selected.length;
      if (lease && plan.selected.length) {
        const result = await assessMaintenancePlan(principal, {
          db, lease, nowIso, verifyLive: phase === 'live', maxHttpRequests: 20,
          stagingRevisions: Object.fromEntries(plan.selected.map(row => [row.id, row.inputRevision || ''])),
        });
        summary.persisted = result.persistedCount;
        summary.httpRequests = result.httpRequestsExecuted;
      }
    } else {
      const page = await readPublishedPage(db, phase);
      summary.scanned = page.scanned;
      let pageComplete = true;
      let remainingDue = false;
      if (phase === 'expiry') {
        const due = page.rows.filter(opp => hasElapsedKnownDeadline(opp, nowIso));
        const selected = due.slice(0, EXPIRY_TARGETS);
        summary.selected = selected.length;
        summary.selectedIds = selected.map(opp => opp.id);
        pageComplete = due.length <= selected.length;
        for (const opp of lease ? selected : []) {
          if (lease && await expireOne(db, lease, opp.id, nowIso, principal)) {
            summary.expired++;
            invalidateCacheNamespace('public_opportunities');
          }
        }
      } else if (phase === 'published_web') {
        const webRows = page.rows.filter(opp => !resolveAtsApiEndpoint(opp) && !isOpportunityDeadlineExpired(opp, nowIso));
        const sourceIds = [...new Set(webRows.map(opp => opp.primarySourceId).filter((id): id is string => Boolean(id)))];
        const sources = new Map(await Promise.all(sourceIds.map(async id => [id, await getSourceFromFirestore(id, { db })] as const)));
        const held = webRows.filter(opp => Boolean(publishedManualReviewReason(opp, sources.get(opp.primarySourceId || '') || null, nowIso)));
        const taskStates = new Map<string, { status?: unknown; resolvedAtIso?: unknown }>();
        for (let offset = 0; offset < held.length; offset += 100) {
          const docs = await db.getAll(...held.slice(offset, offset + 100).map(row =>
            db.collection(MODERATION_ESCALATION_TASKS_COLLECTION).doc(publishedManualReviewTaskId(row))));
          for (const doc of docs) if (doc.exists) taskStates.set(doc.id, doc.data() || {});
        }
        const manualDue = held.filter(opp => publishedManualReviewDue(taskStates.get(publishedManualReviewTaskId(opp)), nowMs));
        const eligible = webRows.filter(opp => isPublishedOfficialWebCandidate(opp, nowIso) &&
          !publishedManualReviewReason(opp, sources.get(opp.primarySourceId || '') || null, nowIso));
        const prior = new Map<string, OfficialWebObservation>();
        if (eligible.length) {
          const docs = await db.getAll(...eligible.map(opp => db.collection(OFFICIAL_WEB_OBSERVATIONS).doc(opp.id)));
          for (const doc of docs) if (doc.exists) prior.set(doc.id, doc.data() as OfficialWebObservation);
        }
        const reportSnap = await db.collection('reports').where('status', '==', 'open').select('opportunityId', 'reporterId', 'reason', 'status').limit(OPEN_AVAILABILITY_REPORT_SCAN_LIMIT).get();
        const reports = countOpenAvailabilityReports(reportSnap.docs.map(doc => doc.data()));
        // Policy-held records have a separate bounded queue. They do not
        // consume a crawler slot or generate an external request.
        const manualSelected = manualDue.sort((a, b) =>
          (reports.get(b.id)?.distinctReporters || 0) - (reports.get(a.id)?.distinctReporters || 0) ||
          a.id.localeCompare(b.id)).slice(0, MANUAL_REVIEW_TARGET_LIMIT);
        summary.manualReviewSelected = manualSelected.length;
        for (const opp of lease ? manualSelected : []) {
          if (lease && await persistPublishedManualReviewTask(db, lease, opp, nowIso)) {
            summary.manualReviewTasks++;
            summary.persisted++;
            summary.flagged++;
          }
        }
        const due = selectPublishedOfficialWebChecks(eligible, prior, reports, nowMs);
        // At most one notice for each origin per invocation. No full-board crawling.
        const selected: OpportunityRecord[] = [];
        const origins = new Set<string>();
        for (const opp of due) {
          const origin = new URL(opp.officialUrl).origin;
          if (origins.has(origin)) continue;
          origins.add(origin);
          selected.push(opp);
          if (selected.length === OFFICIAL_WEB_TARGET_LIMIT) break;
        }
        summary.selected = selected.length + manualSelected.length;
        summary.selectedIds = [...manualSelected, ...selected].map(opp => opp.id);
        remainingDue = due.length > selected.length || manualDue.length > manualSelected.length;
        for (const opp of lease ? selected : []) {
          if (!lease) break;
          const source = await getSourceFromFirestore(opp.primarySourceId!, { db });
          const observation = await observePublishedOfficialWebNotice(opp, source, nowIso);
          summary.httpRequests += observation.requests;
          const persisted = await persistOfficialWebObservation(db, lease, observation);
          if (persisted.persisted) summary.persisted++;
          if (persisted.flagged) summary.flagged++;
        }
      } else {
        const assessments = await loadEvidenceAssessmentsByTargets(
          page.rows.map(opp => ({ targetKind: 'opportunity' as const, targetId: opp.id })), { db });
        // A report only changes priority. Even a large number of reports
        // cannot suspend a listing or authorize an unapproved source.
        const reportSnap = await db.collection('reports').where('status', '==', 'open').select('opportunityId', 'reporterId', 'reason', 'status').limit(OPEN_AVAILABILITY_REPORT_SCAN_LIMIT).get();
        const reports = countOpenAvailabilityReports(reportSnap.docs.map(doc => doc.data()));
        const due = selectPublishedAtsChecks(page.rows, assessments, reports, nowMs);
        const selected = due.slice(0, LIVE_TARGETS);
        summary.selected = selected.length;
        summary.selectedIds = selected.map(opp => opp.id);
        remainingDue = due.length > selected.length;
        if (lease && selected.length) {
          const result = await assessMaintenancePlan(principal, {
            db, lease, nowIso, verifyLive: true, maxHttpRequests: 20,
            publishedRevisions: Object.fromEntries(selected.map(opp => [opp.id, computeOpportunityInputRevision(opp, null)])),
          });
          summary.persisted = result.persistedCount;
          summary.httpRequests = result.httpRequestsExecuted;
          for (const assessment of result.assessments) {
            if (await flagAvailability(db, lease, assessment, nowIso)) summary.flagged++;
          }
        }
      }
      summary.sweepContinues = remainingDue || !pageComplete || page.next !== null;
      if (lease && pageComplete) {
        await db.runTransaction(async tx => {
          await assertActiveWorkerLeaseInTransaction(tx, db, lease);
          tx.set(page.cursorRef, { afterId: page.next, updatedAt: nowIso });
        });
      }
    }
    if (lease && !await finishWorkerLease(db, lease, 'completed', Date.now(), {
      processedCount: summary.selected, succeededCount: summary.persisted + summary.expired,
      failedCount: 0, hasMoreItems: false,
    })) throw new DurableIngestionStoreError('CONFLICT', 'Maintenance lease expired before finalization.', 409);
    return summary;
  } catch (error) {
    try { if (lease) await finishWorkerLease(db, lease, 'failed', Date.now(), { retryEligible: true,
      lastErrorMessage: error instanceof Error ? error.message.slice(0, 500) : 'Catalogue maintenance failed' }); }
    catch { /* Preserve original failure. */ }
    throw error;
  }
}
