/**
 * Conservative reachability monitor for exact, already-published non-ATS notices.
 * A reachable notice is NOT proof of an open application. No catalogue writes.
 */
import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { assertActiveWorkerLeaseInTransaction, type WorkerLease } from '@/lib/backend/workers/durable-worker-lease';
import { MODERATION_ESCALATION_TASKS_COLLECTION } from '@/lib/backend/workers/durable-worker-engine';
import { assessOpportunityUrlSpecificity } from '@/lib/catalogue/bulk-import-and-review';
import { resolveAtsApiEndpoint } from '@/lib/catalogue/evidence-revalidation';
import { readCatalogueRecord } from '@/lib/catalogue/records';
import { isOpportunityDeadlineExpired, type OpportunityRecord } from '@/lib/opportunities-data';
import { evaluateRobotsTxtPermission } from '@/lib/ingestion/connectors/ssrf-and-robots-guard';
import { secureExternalFetch, type SecureExternalFetchOptions, type SecureExternalFetchResult } from '@/lib/ingestion/secure-external-fetch';
import { validateApprovedSourceForFetch, type SourceRegistryRecord } from '@/lib/ingestion/source-registry';
import { computeOpportunityInputRevision } from '@/lib/ingestion/evidence-assessment-service';

export const OFFICIAL_WEB_OBSERVATIONS = 'catalogueOfficialWebObservations';
export const OFFICIAL_WEB_TARGET_LIMIT = 3;
export const MANUAL_REVIEW_TARGET_LIMIT = 15;
const MANUAL_REVIEW_INTERVAL_MS = 7 * 24 * 60 * 60_000;
const DAY = 24 * 60 * 60_000;
const REPORTED_RETRY = 6 * 60 * 60_000;
const BOT = 'MaukaLoopBot';

export interface OfficialWebObservation {
  opportunityId: string;
  inputRevision: string;
  sourceId: string;
  sourceUpdatedAt: string | null;
  checkedUrl: string;
  checkedAt: string;
  status: 'reachable_not_verified_open' | 'missing_notice' | 'unavailable' | 'policy_hold';
  httpStatus: number | null;
  reason: string;
  requests: number;
}

type Fetcher = (url: string, options: SecureExternalFetchOptions) => Promise<Pick<SecureExternalFetchResult,
  'statusCode' | 'bodyText' | 'finalUrl' | 'accessRestrictionDetected'>>;

export function isPublishedOfficialWebCandidate(opp: OpportunityRecord, nowIso: string): boolean {
  return opp.status === 'published' && Boolean(opp.primarySourceId) &&
    !resolveAtsApiEndpoint(opp) && !isOpportunityDeadlineExpired(opp, nowIso) &&
    Boolean(opp.officialUrl?.startsWith('https://')) &&
    assessOpportunityUrlSpecificity(opp.officialUrl).isSpecific;
}

export function selectPublishedOfficialWebChecks(
  rows: OpportunityRecord[],
  previous: ReadonlyMap<string, OfficialWebObservation>,
  reports: ReadonlyMap<string, { distinctReporters: number }>,
  nowMs: number,
): OpportunityRecord[] {
  const due = rows.filter(opp => {
    if (!isPublishedOfficialWebCandidate(opp, new Date(nowMs).toISOString())) return false;
    const prior = previous.get(opp.id);
    const age = nowMs - Date.parse(prior?.checkedAt || '');
    return !prior || prior.inputRevision !== computeOpportunityInputRevision(opp, null) ||
      !Number.isFinite(age) || age < 0 || age >= (reports.has(opp.id) ? REPORTED_RETRY : DAY);
  });
  return due.sort((a, b) => (reports.get(b.id)?.distinctReporters || 0) - (reports.get(a.id)?.distinctReporters || 0) ||
    (Date.parse(previous.get(a.id)?.checkedAt || '') || 0) - (Date.parse(previous.get(b.id)?.checkedAt || '') || 0) ||
    a.id.localeCompare(b.id));
}

/** Explain the same pre-network policy gate used by the official notice monitor. */
export function assessPublishedOfficialWebPolicy(opp: OpportunityRecord, source: SourceRegistryRecord | null, nowIso: string) {
  const reasons: string[] = [];
  if (!isPublishedOfficialWebCandidate(opp, nowIso)) reasons.push('Not an eligible exact HTTPS published non-ATS notice.');
  if (!source) {
    reasons.push('Registered source missing.');
  } else {
    if (source.id !== opp.primarySourceId) reasons.push('Registered source identity mismatch.');
    if (source.ingestionMethod !== 'permitted_public_web_crawler') reasons.push('Source ingestion method is not an approved public web crawler: ' + source.ingestionMethod + '.');
    if (source.permissionStatus !== 'robots_txt_permitted') reasons.push('Recorded source permission is not robots_txt_permitted: ' + source.permissionStatus + '.');
    if (source.robotsTxtStatus !== 'permitted') reasons.push('Recorded robots permission is not permitted: ' + source.robotsTxtStatus + '.');
    if (!source.allowedPaths?.length) reasons.push('No approved notice paths.');
    const validation = validateApprovedSourceForFetch(source, opp.officialUrl, { requireHttps: true });
    if (!validation.allowed) reasons.push(...validation.reasons);
  }
  return { allowed: reasons.length === 0, reasons: [...new Set(reasons)] };
}


/** A policy hold is a review obligation, not evidence of closure or invalidity. */
export function publishedManualReviewReason(opp: OpportunityRecord, source: SourceRegistryRecord | null, nowIso: string): string | null {
  if (opp.status !== 'published' || resolveAtsApiEndpoint(opp) || isOpportunityDeadlineExpired(opp, nowIso)) return null;
  if (!opp.primarySourceId) return 'No registered primary source. Review the exact official notice and current student application window manually.';
  const policy = assessPublishedOfficialWebPolicy(opp, source, nowIso);
  return policy.allowed ? null : 'Automated source check held: ' + policy.reasons.join(' ');
}

export function publishedManualReviewUrl(opp: OpportunityRecord): string {
  // Guidelines PDFs describe eligibility; the current-cycle NSP directory is
  // where a human checks the student application deadline for an exact scheme.
  try {
    const url = new URL(opp.officialUrl);
    if (opp.primarySourceId === 'src-nsp-gov-in' && url.origin === 'https://scholarships.gov.in' &&
        url.pathname.startsWith('/public/schemeGuidelines/')) return 'https://scholarships.gov.in/All-Scholarships';
  } catch { /* The canonical record parser separately validates the URL. */ }
  return opp.officialUrl;
}

export function publishedManualReviewTaskId(opp: OpportunityRecord): string {
  return 'mod_manual_' + createHash('sha256').update(
    opp.id + ':' + computeOpportunityInputRevision(opp, null) + ':' + (opp.primarySourceId || '')
  ).digest('hex').slice(0, 24);
}

export function publishedManualReviewDue(task: { status?: unknown; resolvedAtIso?: unknown } | undefined, nowMs: number): boolean {
  if (!task) return true;
  if (task.status !== 'resolved') return false;
  const resolvedAt = typeof task.resolvedAtIso === 'string' ? Date.parse(task.resolvedAtIso) : NaN;
  return !Number.isFinite(resolvedAt) || nowMs - resolvedAt >= MANUAL_REVIEW_INTERVAL_MS;
}

/** Recheck the current vacancy, source policy and task under the worker fence.
 * Never fetch a URL or modify a canonical/public record. A resolved task can
 * become due again, but an open task is never duplicated.
 */
export async function persistPublishedManualReviewTask(
  db: Firestore, lease: WorkerLease, planned: OpportunityRecord, nowIso: string,
): Promise<boolean> {
  const taskId = publishedManualReviewTaskId(planned);
  return db.runTransaction(async tx => {
    const canonicalRef = db.collection('opportunities').doc(planned.id);
    const taskRef = db.collection(MODERATION_ESCALATION_TASKS_COLLECTION).doc(taskId);
    const [canonical, task] = await Promise.all([tx.get(canonicalRef), tx.get(taskRef)]);
    const raw = canonical.data();
    const parsed = raw ? readCatalogueRecord(canonical.id, raw, { allowDraftStatus: false }) : null;
    const current = parsed ? { ...raw, ...parsed, id: canonical.id } as OpportunityRecord : null;
    if (!current || publishedManualReviewTaskId(current) !== taskId ||
        !publishedManualReviewDue(task.data(), Date.parse(nowIso))) return false;
    const sourceSnap = current.primarySourceId ? await tx.get(db.collection('sources').doc(current.primarySourceId)) : null;
    const source = sourceSnap?.exists
      ? { ...sourceSnap.data(), id: sourceSnap.data()?.id || sourceSnap.id } as SourceRegistryRecord : null;
    const reason = publishedManualReviewReason(current, source, nowIso);
    if (!reason) return false;
    await assertActiveWorkerLeaseInTransaction(tx, db, lease);
    const record = {
      taskId, opportunityId: current.id, opportunityTitle: current.title, createdAtIso: nowIso,
      triggerType: 'SOURCE_POLICY_REVIEW_REQUIRED',
      summary: ('Manual availability review required (not a closure finding). ' + reason).slice(0, 500),
      status: 'open_for_human_review', jobName: lease.job, windowKey: lease.windowKey,
      inputRevision: computeOpportunityInputRevision(current, null),
      reviewUrl: publishedManualReviewUrl(current),
    };
    if (task.exists) {
      tx.update(taskRef, { ...record, resolvedAtIso: null, resolvedBy: null, resolutionNote: null });
    } else {
      tx.create(taskRef, record);
    }
    return true;
  });
}

export async function observePublishedOfficialWebNotice(
  opp: OpportunityRecord, source: SourceRegistryRecord | null, nowIso: string,
  fetcher: Fetcher = secureExternalFetch,
): Promise<OfficialWebObservation> {
  let requests = 0;
  const result = (status: OfficialWebObservation['status'], reason: string, httpStatus: number | null = null): OfficialWebObservation => ({
    opportunityId: opp.id, inputRevision: computeOpportunityInputRevision(opp, null),
    sourceId: opp.primarySourceId || '', sourceUpdatedAt: source?.updatedAt || null, checkedUrl: opp.officialUrl, checkedAt: nowIso,
    status, httpStatus, reason, requests,
  });
  const policy = assessPublishedOfficialWebPolicy(opp, source, nowIso);
  if (!policy.allowed || !source) {
    return result('policy_hold', policy.reasons.join(' '));
  }
  try {
    const target = new URL(opp.officialUrl);
    // Robots is itself policy metadata, not an expansion of the approved notice path.
    // Pin it to the exact same origin and forbid redirects. Never fetch a notice
    // when the current robots policy cannot be established.
    const robotsUrl = new URL('/robots.txt', target.origin).href;
    requests++;
    const robots = await fetcher(robotsUrl, {
      requireHttps: true, maxRedirects: 0, allowedDomains: [target.hostname],
      allowedPaths: ['/robots.txt'], timeoutMs: 6000, maxResponseBytes: 64 * 1024,
      userAgent: BOT,
    });
    if (robots.statusCode !== 200 || robots.finalUrl !== robotsUrl ||
        robots.accessRestrictionDetected || robots.bodyText.split(/\r?\n/).length > 1000 || (robots.bodyText.trim() && !/^\s*user-agent\s*:/im.test(robots.bodyText))) {
      return result('policy_hold', 'Current robots policy could not be confirmed; notice was not fetched.');
    }
    const permission = evaluateRobotsTxtPermission(robots.bodyText, target.href, BOT);
    if (!permission.allowed) return result('policy_hold', 'Current robots policy disallows this exact notice.');
    // Do not compress a published crawl-delay into the scheduler's short request window.
    const delay = permission.crawlDelaySeconds || 0;
    if (delay > 3) return result('policy_hold', 'Current crawl-delay exceeds this bounded monitor window.');
    if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay * 1000));
    requests++;
    const response = await fetcher(target.href, {
      approvedSource: source, requireHttps: true, maxRedirects: 0, timeoutMs: 8000,
      maxResponseBytes: 512 * 1024, userAgent: BOT, crawlDelaySeconds: permission.crawlDelaySeconds,
    });
    if (response.finalUrl !== target.href || response.accessRestrictionDetected) {
      return result('unavailable', 'Redirect or access restriction; application availability is unknown.', response.statusCode);
    }
    if (response.statusCode === 404 || response.statusCode === 410) {
      return result('missing_notice', 'Exact official notice returned HTTP ' + response.statusCode + '; human review required. Application closure is not established.', response.statusCode);
    }
    if (response.statusCode === 200) {
      return result('reachable_not_verified_open', 'Official notice reachable; current application availability is not established.', 200);
    }
    return result('unavailable', 'HTTP ' + response.statusCode + '; application availability is unknown.', response.statusCode);
  } catch {
    return result('unavailable', 'Bounded source or robots request failed; application availability is unknown.');
  }
}

/** Save a private observation and, only for exact missing-page signals, a review task. */
export async function persistOfficialWebObservation(
  db: Firestore, lease: WorkerLease, observation: OfficialWebObservation,
): Promise<{ persisted: boolean; flagged: boolean }> {
  return db.runTransaction(async tx => {
    const canonicalRef = db.collection('opportunities').doc(observation.opportunityId);
    const observationRef = db.collection(OFFICIAL_WEB_OBSERVATIONS).doc(observation.opportunityId);
    const taskId = 'mod_web_' + createHash('sha256').update(observation.opportunityId + ':' + observation.inputRevision).digest('hex').slice(0, 24);
    const taskRef = db.collection(MODERATION_ESCALATION_TASKS_COLLECTION).doc(taskId);
    const [canonical, prior, task, source] = await Promise.all([
      tx.get(canonicalRef), tx.get(observationRef), tx.get(taskRef),
      tx.get(db.collection('sources').doc(observation.sourceId)),
    ]);
    await assertActiveWorkerLeaseInTransaction(tx, db, lease);
    const data = canonical.data();
    const parsed = data ? readCatalogueRecord(canonical.id, data, { allowDraftStatus: false }) : null;
    const opp = parsed ? { ...data, ...parsed, id: canonical.id } as OpportunityRecord : null;
    if (!opp || opp.status !== 'published' || opp.primarySourceId !== observation.sourceId ||
        opp.officialUrl !== observation.checkedUrl || computeOpportunityInputRevision(opp, null) !== observation.inputRevision ||
        (prior.data()?.checkedAt && prior.data()!.checkedAt >= observation.checkedAt)) {
      return { persisted: false, flagged: false };
    }
    tx.set(observationRef, observation);
    const currentSource = source.exists ? { ...source.data(), id: source.id } as SourceRegistryRecord : null;
    if (observation.status !== 'missing_notice' || task.exists || !currentSource ||
        currentSource.updatedAt !== observation.sourceUpdatedAt ||
        currentSource.permissionStatus !== 'robots_txt_permitted' || currentSource.robotsTxtStatus !== 'permitted' ||
        !validateApprovedSourceForFetch(currentSource, observation.checkedUrl, { requireHttps: true }).allowed) {
      return { persisted: true, flagged: false };
    }
    tx.create(taskRef, {
      taskId, opportunityId: opp.id, opportunityTitle: opp.title, createdAtIso: observation.checkedAt,
      triggerType: 'SOURCE_UNAVAILABLE_404_OR_5XX', summary: observation.reason,
      status: 'open_for_human_review', jobName: lease.job, windowKey: lease.windowKey,
      evidenceObservationId: observation.opportunityId,
    });
    return { persisted: true, flagged: true };
  });
}
