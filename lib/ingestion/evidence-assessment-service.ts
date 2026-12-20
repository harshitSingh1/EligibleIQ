/**
 * EligibleIQ — Trusted Server Evidence Assessment & Live Verification Service (C02.03C.02A.02)
 *
 * Connects the pure verification core (`lib/ingestion/evidence-verification.ts`) to:
 * - Authoritative Firestore staging items (`/ingestionStagingItems`)
 * - Private raw captures (`/ingestionRawRecords`)
 * - Canonical opportunities (`/opportunities`)
 * - Source registry records (`/sources`)
 * - ATS eligibility extraction (`analyzeAtsPosting`)
 * - Official ATS & portal live revalidation (`revalidateSingleOpportunityEvidence` + `secureExternalFetch`)
 *
 * Security & Governance Guarantees:
 * - Server-only module: builds all `VerificationInput` records exclusively on the trusted server.
 *   Never accepts client-provided evidence findings, readiness overrides, or fabricated timestamps.
 * - Keeps `evidenceCapturedAt` strictly separate from live `verifiedAt` and `assessedAt`.
 * - Defaults strictly to offline assessment (`verifyLive: false`) with zero outbound HTTP requests.
 * - Authorized live verification requires explicit `authorizeLiveVerification: true`,
 *   validates source ownership/permissions, groups Greenhouse/Lever/Ashby board requests
 *   to <= 1 fetch per board per batch, enforces batch <= 25, concurrency <= 2,
 *   and bounded HTTP request budgets.
 * - HTTP 200 alone never proves availability; timeouts, 429s, 5xx, partial responses, and
 *   network failures resolve to `unavailable` / `unknown` and NEVER establish closure.
 * - Persists versioned private verification assessments under
 *   `/evidenceVerificationAssessments/{targetKind}__{targetId}` (+ immutable `/revisions/v{N}`)
 *   and NEVER mutates `/opportunities`, `/publicOpportunities`, `verificationStatus`, or `lifecycleState`.
 */

import { hasExactDegreeReconciliationNeeded } from '../passport/degree-qualifications';
import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { assertActiveWorkerLeaseInTransaction, authorizeScheduler, type WorkerLease } from '@/lib/backend/workers/durable-worker-lease';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import { hasAdminPermission, PRIMARY_SUPER_ADMIN_EMAIL } from '@/lib/admin/admin-engine';
import {
  analyzeAtsPosting,
  MAX_EARLY_CAREER_REQUIRED_EXPERIENCE_MONTHS,
  type AtsPostingAnalysisResult,
  resolveCapturedAtsWorkMode,
} from '@/lib/ingestion/ats-eligibility-and-relevance';
import { computeTokenJaccardSimilarity } from '@/lib/ingestion/deduplication';
import {
  canonicalizeUrl,
  cleanText,
  isCompensationDisclosedText,
  normalizeDeadline,
  normalizeOrganizationKey,
  normalizeTitleKey,
} from '@/lib/ingestion/normalization';
import {
  validateApprovedSourceForFetch,
  type SourceRegistryRecord,
} from '@/lib/ingestion/source-registry';
import {
  validateSafeIngestionUrl,
} from '@/lib/ingestion/connectors/ssrf-and-robots-guard';
import {
  assertValidFirestoreDocId,
  DurableIngestionStoreError,
  getRawRecordsByIdentitiesFromFirestore,
  getSourceFromFirestore,
  getStagingItemFromFirestore,
  listStagingItemsFromFirestore,
  type DurableIngestionStagingItem,
  type DurableRawRecordDocument,
} from '@/lib/ingestion/durable-firestore-store';
import {
  assessEvidence,
  auditMaterialEligibilityProposal,
  buildBoundedExcerpt,
  DEFAULT_EVIDENCE_FRESHNESS_HOURS,
  DEFAULT_EVIDENCE_MAX_AGE_MS,
  EVIDENCE_VERIFICATION_SCHEMA_VERSION,
  evaluateAssessmentFreshness,
  getCategoryMetadataPolicy,
  VERIFICATION_CRITERION_LABELS,
  type AvailabilityObservation,
  type CriterionId,
  type EvidenceExcerptEntry,
  type EvidenceFinding,
  type EvidenceResult,
  type PersistedVerificationAssessment,
  type VerificationCheckDetail,
  type VerificationInput,
  type VerificationReadiness,
} from '@/lib/ingestion/evidence-verification';
import {
  assessOpportunityUrlSpecificity,
  hasExplicitRollingEvidence,
} from '@/lib/catalogue/bulk-import-and-review';
import {
  isSafePublicHttpUrl,
  isValidIsoCalendarDate,
  readCatalogueRecord,
} from '@/lib/catalogue/records';
import {
  resolveAtsApiEndpoint,
  revalidateSingleOpportunityEvidence,
  type AtsBoardCacheEntry,
  type OpportunityRevalidationItemReport,
  type RevalidationFetcherFn,
} from '@/lib/catalogue/evidence-revalidation';
import {
  detectContradictoryDeadlineFields,
  getIstCalendarDateKey,
  isOpportunityDeadlineExpired,
  type OpportunityCategory,
  type OpportunityRecord,
} from '@/lib/opportunities-data';

export const FIRESTORE_EVIDENCE_VERIFICATION_COLLECTION = 'evidenceVerificationAssessments';
export const EVIDENCE_VERIFICATION_REVISIONS_SUBCOLLECTION = 'revisions';
export const EVIDENCE_ASSESSMENT_BATCH_HARD_CAP = 25;
export const EVIDENCE_ASSESSMENT_CONCURRENCY_CAP = 2;
export const EVIDENCE_ASSESSMENT_HTTP_BUDGET_DEFAULT = 30;
export const EVIDENCE_ASSESSMENT_HTTP_BUDGET_MAX = 50;

const VALID_MAUKALOOP_CATEGORIES = new Set<OpportunityCategory>([
  'Internships',
  'Jobs',
  'Government',
  'Exam-based recruitment',
  'Hackathons',
  'Competitions',
  'Scholarships',
  'Fellowships',
  'Open source',
  'Student programs',
  'Virtual experiences',
  'Research',
  'Apprenticeships',
]);

export interface LiveAvailabilityEvaluationResult {
  observation: AvailabilityObservation;
  httpStatus: number | null;
  finalUrl: string | null;
  redirectedToGeneric: boolean;
  atsPostingAlive: boolean | null;
  softClosedDetected: boolean;
  closedReason: string | null;
  employerNameMatched: boolean | null;
  titleMatched: boolean | null;
  extractedDeadline: string | null;
  warnings: string[];
  materialDifferences: string[];
  checkedUrl: string;
}

export interface ServerVerificationBuildParams {
  stagingItem: DurableIngestionStagingItem;
  rawRecord: DurableRawRecordDocument | null;
  canonicalOpportunity: OpportunityRecord | null;
  sourceRecord: SourceRegistryRecord | null;
  publishedOpportunities: OpportunityRecord[];
  previousAssessment?: PersistedVerificationAssessment | null;
  liveEvaluation?: LiveAvailabilityEvaluationResult | null;
  nowIso?: string;
  maxAgeMs?: number;
}

export interface ServerVerificationOpportunityBuildParams {
  opportunity: OpportunityRecord;
  rawRecord?: DurableRawRecordDocument | null;
  sourceRecord?: SourceRegistryRecord | null;
  publishedOpportunities: OpportunityRecord[];
  previousAssessment?: PersistedVerificationAssessment | null;
  liveEvaluation?: LiveAvailabilityEvaluationResult | null;
  nowIso?: string;
  maxAgeMs?: number;
}

export interface RunEvidenceAssessmentOptions {
  targetKind?: 'staging_item' | 'opportunity';
  stagingIds?: string[];
  opportunityIds?: string[];
  scope?: 'pending_review' | 'staging' | 'opportunities' | 'all';
  sourceId?: string;
  verifyLive?: boolean;
  authorizeLiveVerification?: boolean;
  mode?: 'dry_run' | 'apply';
  persist?: boolean;
  maxRecords?: number;
  maxHttpRequests?: number;
  maxAgeHours?: number;
  expectedUpdatedAt?: string | null;
  expectedContentHash?: string | null;
  expectedMaterialChangeHash?: string | null;
  /** Internal automation guard: never spend HTTP on a proposal changed after planning. */
  expectedPendingStagingRevisions?: Readonly<Record<string, string>>;
  /** Internal scheduler guard for exact current published records. */
  expectedPublishedOpportunityRevisions?: Readonly<Record<string, string>>;
  db?: Firestore | null;
  /** Internal scheduler-only fence for persistence. */
  schedulerLease?: WorkerLease;
  fetcher?: RevalidationFetcherFn;
  nowIso?: string;
  /** Preloaded records for offline/dry-run batch tests or in-memory execution. */
  preloadedStagingItems?: DurableIngestionStagingItem[];
  preloadedRawRecords?: DurableRawRecordDocument[];
  preloadedSources?: SourceRegistryRecord[];
  preloadedOpportunities?: OpportunityRecord[];
  preloadedAssessments?: PersistedVerificationAssessment[];
}

export interface EvidenceAssessmentBatchSummary {
  schemaVersion: number;
  mode: 'dry_run' | 'apply';
  verifyLive: boolean;
  assessedAt: string;
  totalEvaluated: number;
  persistedCount: number;
  httpRequestsExecuted: number;
  httpRequestBudget: number;
  countsByReadiness: Record<VerificationReadiness, number>;
  assessments: PersistedVerificationAssessment[];
}

function stripUndefined<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

function parseIsoMs(iso: string | null | undefined): number {
  if (!iso || typeof iso !== 'string') return NaN;
  return Date.parse(iso);
}

export function buildEvidenceAssessmentDocId(
  targetKind: 'staging_item' | 'opportunity',
  targetId: string
): string {
  const prefix = targetKind === 'staging_item' ? 'staging_item' : 'opportunity';
  const cleanId = assertValidFirestoreDocId(targetId, 'targetId');
  return `${prefix}__${cleanId}`;
}

export function computeStagingInputRevision(
  item: DurableIngestionStagingItem,
  rawRecord: DurableRawRecordDocument | null
): string {
  return sha256Hex(
    JSON.stringify({
      id: item.id,
      proposalKind: item.proposalKind,
      status: item.status,
      updatedAt: item.updatedAt,
      contentHashSha256: item.contentHashSha256,
      materialChangeHash: item.materialChangeHash || '',
      rawContentHashSha256: rawRecord?.contentHashSha256 || '',
      rawLastSeenAt: rawRecord?.lastSeenAt || '',
    })
  ).slice(0, 24);
}

export function computeOpportunityInputRevision(
  opp: OpportunityRecord,
  rawRecord: DurableRawRecordDocument | null
): string {
  return sha256Hex(
    JSON.stringify({
      id: opp.id,
      status: opp.status,
      lifecycleState: opp.lifecycleState || '',
      revisionCount: opp.revisionCount ?? 0,
      deadline: opp.deadline,
      deadlineType: opp.deadlineType,
      officialUrl: opp.officialUrl,
      applicationUrl: opp.applicationUrl || '',
      rawHash: rawRecord?.contentHashSha256 || '',
    })
  ).slice(0, 24);
}

function assertAuthorizedVerificationActor(
  actor: VerifiedServerIdentity | null | undefined,
  options: { verifyLive: boolean; authorizeLiveVerification: boolean }
): VerifiedServerIdentity {
  if (!actor || !actor.uid || !actor.email) {
    throw new DurableIngestionStoreError(
      'UNAUTHENTICATED',
      'Verified administrative authentication is required for automated evidence verification.',
      401
    );
  }
  if (!actor.emailVerified && actor.email.toLowerCase() !== PRIMARY_SUPER_ADMIN_EMAIL) {
    throw new DurableIngestionStoreError(
      'FORBIDDEN',
      'Verified account email is required for automated evidence verification.',
      403
    );
  }
  if (!hasAdminPermission(actor.adminRole, 'approve_reject_opportunity')) {
    throw new DurableIngestionStoreError(
      'FORBIDDEN',
      'Your administrative role does not have permission to run moderation evidence assessments.',
      403
    );
  }
  if (options.verifyLive) {
    if (!hasAdminPermission(actor.adminRole, 'verify_source_url')) {
      throw new DurableIngestionStoreError(
        'FORBIDDEN',
        'Your administrative role does not have permission to run live source verification.',
        403
      );
    }
    if (options.authorizeLiveVerification !== true) {
      throw new DurableIngestionStoreError(
        'FORBIDDEN',
        'Live source verification requires explicit server authorization (authorizeLiveVerification=true). Offline assessment remains available without outbound requests.',
        403
      );
    }
  }
  return actor;
}

/**
 * For public ATS adapters the fetch target is the API board, not the outbound
 * employer application page. Keep the API path restriction intact, and check
 * that the resolved board belongs to this exact approved source.
 */
function assessRegisteredSourceGovernance(
  sourceRecord: SourceRegistryRecord | null,
  sourceId: string,
  target: Parameters<typeof resolveAtsApiEndpoint>[0] & { canonicalUrl: string },
  capturedPermissionStatus?: string
): { allowed: boolean; reasons: string[]; atsBoard: boolean } {
  if (!sourceRecord) {
    return { allowed: false, reasons: [`Source "${sourceId}" is missing from /sources.`], atsBoard: false };
  }
  const ats = resolveAtsApiEndpoint(target);
  const reasons: string[] = [];
  if (sourceRecord.id !== sourceId) {
    reasons.push(`Source registry identity mismatch: expected "${sourceId}", found "${sourceRecord.id}".`);
  }
  if (!['explicit_api_terms', 'partner_agreement', 'public_rss_feed', 'robots_txt_permitted', 'organization_self_submitted'].includes(sourceRecord.permissionStatus)) {
    reasons.push(`Source permissionStatus "${sourceRecord.permissionStatus}" does not explicitly authorize ingestion.`);
  }
  if (capturedPermissionStatus === 'prohibited_or_unverified') {
    reasons.push('The original capture was not authorized; recapture from the approved source before review.');
  }

  if (ats && sourceRecord.ingestionMethod === 'official_api') {
    // Query parameters (e.g. content=true) may vary, but the exact API board
    // origin and path must match the registered endpoint.
    const endpointKey = (url: string) => {
      try {
        const parsed = new URL(url);
        return parsed.origin + parsed.pathname.replace(/\/+$/, '');
      } catch {
        return '';
      }
    };
    const boardKey = endpointKey(ats.boardUrl);
    if (!boardKey || endpointKey(sourceRecord.sourceEndpointUrl) !== boardKey) {
      reasons.push(`Resolved ATS board "${ats.boardUrl}" does not match registered source endpoint "${sourceRecord.sourceEndpointUrl}".`);
    }
    reasons.push(...validateApprovedSourceForFetch(sourceRecord, ats.boardUrl, { requireHttps: true }).reasons);

    // The public listing/application URLs are attribution links, not API fetch
    // targets. Validate their domains without broadening the API path allowlist.
    for (const url of new Set([target.canonicalUrl, target.officialUrl, target.applicationUrl].filter((value): value is string => Boolean(value)))) {
      const safety = validateSafeIngestionUrl(url, { allowedDomains: sourceRecord.allowedDomains });
      if (!safety.safe) reasons.push(`Posting link "${url}" failed source domain validation: ${safety.blockedReason}`);
      const linkAts = resolveAtsApiEndpoint({ officialUrl: url });
      if (linkAts && (endpointKey(linkAts.boardUrl) !== boardKey || linkAts.apiUrl !== ats.apiUrl ||
        (linkAts.kind === 'ashby_api' && ats.kind === 'ashby_api' && linkAts.postingId !== ats.postingId))) {
        reasons.push('Posting link does not identify the same ATS vacancy as the live verification target.');
      }
    }
    const idAts = resolveAtsApiEndpoint({ officialUrl: '', externalRecordId: target.externalRecordId });
    if (idAts && (idAts.apiUrl !== ats.apiUrl ||
      (idAts.kind === 'ashby_api' && ats.kind === 'ashby_api' && idAts.postingId !== ats.postingId))) {
      reasons.push('Captured ATS external identity does not match the live verification target.');
    }
    return { allowed: reasons.length === 0, reasons, atsBoard: true };
  }

  // Do not let ATS resolution bypass registry governance for non-API sources.
  if (ats) reasons.push('This source is not approved for official ATS API ingestion.');
  for (const url of new Set([target.canonicalUrl, target.officialUrl, target.applicationUrl].filter((value): value is string => Boolean(value)))) {
    reasons.push(...validateApprovedSourceForFetch(sourceRecord, url).reasons);
  }
  if (!target.canonicalUrl && !target.officialUrl && !target.applicationUrl) {
    reasons.push('No source URL is available for governance validation.');
  }
  return { allowed: reasons.length === 0, reasons: [...new Set(reasons)], atsBoard: false };
}

function stagingSourceTarget(item: DurableIngestionStagingItem) {
  const proposed = item.proposedOpportunity;
  return {
    officialUrl: proposed.applicationUrl || proposed.officialUrl || item.canonicalUrl,
    applicationUrl: proposed.applicationUrl,
    canonicalUrl: cleanText(item.canonicalUrl || proposed.canonicalUrl || proposed.officialUrl || ''),
    sourceName: proposed.sourceName,
    externalRecordId: item.externalRecordId,
  };
}

function opportunitySourceTarget(opp: OpportunityRecord) {
  return {
    officialUrl: opp.officialUrl,
    applicationUrl: opp.applicationUrl,
    canonicalUrl: cleanText(opp.canonicalUrl || opp.officialUrl),
    sourceName: opp.sourceName,
    supportingEvidence: opp.supportingEvidence,
    verificationMethod: opp.verificationMethod,
    externalRecordId: (opp as OpportunityRecord & { externalRecordId?: string }).externalRecordId,
  };
}

/** Explain canonical source permission checks without making an outbound request. */
export function assessPublishedOpportunitySourceGovernance(opp: OpportunityRecord, source: SourceRegistryRecord | null) {
  return assessRegisteredSourceGovernance(source, opp.primarySourceId || '', opportunitySourceTarget(opp));
}

function blockedSourceObservation(sourceId: string, externalId: string, checkedUrl: string, observedAt: string, reasons: string[]): LiveAvailabilityEvaluationResult {
  return {
    observation: { sourceId, externalId, observedAt, evidenceRef: `source-blocked:${sourceId}`, state: 'unavailable' },
    httpStatus: null,
    finalUrl: null,
    redirectedToGeneric: false,
    atsPostingAlive: null,
    softClosedDetected: false,
    closedReason: null,
    employerNameMatched: null,
    titleMatched: null,
    extractedDeadline: null,
    warnings: reasons,
    materialDifferences: [],
    checkedUrl,
  };
}

function mapRevalidationReportToLiveObservation(params: {
  report: OpportunityRevalidationItemReport;
  sourceId: string;
  externalId: string;
  observedAt: string;
}): LiveAvailabilityEvaluationResult {
  const { report, sourceId, externalId, observedAt } = params;
  const rev = report.revalidationStatus;

  let state: AvailabilityObservation['state'] = 'unknown';
  if (
    (rev === 'verified_open' || rev === 'open_deadline_unspecified') &&
    !report.redirectedToGeneric &&
    !report.softClosedDetected &&
    report.atsPostingAlive !== false
  ) {
    state = 'open';
  } else if (rev === 'closed_or_deleted' || rev === 'soft_closed_http_200') {
    state = 'closed';
  } else if (
    report.extractedAvailabilityStatus === 'upcoming_window' ||
    report.recommendedReviewStatus === 'upcoming_not_yet_open'
  ) {
    state = 'upcoming';
  } else if (rev === 'unreachable_or_blocked' || rev === 'skipped_policy') {
    state = 'unavailable';
  } else if (rev === 'material_change_detected' && report.atsPostingAlive === true) {
    state = 'open';
  } else {
    state = 'unknown';
  }

  const httpTag = report.httpStatus !== null ? `http:${report.httpStatus}` : 'http:none';
  const evidenceRef = `live:${report.checkStrategy}:${httpTag}:${report.checkedUrl}`;
  // A failed request is not a verification, but its bounded diagnostic is useful
  // in the private moderation queue and CLI report (e.g. 429 vs payload limit).
  const diagnostic = state === 'unavailable' || state === 'unknown'
    ? buildBoundedExcerpt(report.warnings.join('; '), 320)
    : '';

  return {
    observation: {
      sourceId,
      externalId,
      observedAt,
      evidenceRef,
      state,
      ...(diagnostic ? { diagnostic } : {}),
    },
    httpStatus: report.httpStatus,
    finalUrl: report.finalUrl,
    redirectedToGeneric: report.redirectedToGeneric,
    atsPostingAlive: report.atsPostingAlive,
    softClosedDetected: report.softClosedDetected,
    closedReason: report.closedReason,
    employerNameMatched: report.employerNameMatched,
    titleMatched: report.titleMatched,
    extractedDeadline: report.extractedDeadline,
    warnings: report.warnings,
    materialDifferences: report.materialDifferences,
    checkedUrl: report.checkedUrl,
  };
}

function createBudgetedFetcher(
  baseFetcher: RevalidationFetcherFn | undefined,
  maxHttpRequests: number,
  counter: { count: number }
): RevalidationFetcherFn {
  const effectiveFetcher: RevalidationFetcherFn =
    baseFetcher ??
    (async (url, opts) => {
      const { secureExternalFetch } = await import('@/lib/ingestion/secure-external-fetch');
      const res = await secureExternalFetch(url, {
        method: opts?.method ?? 'GET',
        headers: opts?.headers,
        timeoutMs: opts?.timeoutMs ?? 12_000,
        maxResponseBytes: opts?.maxResponseBytes ?? 512 * 1024,
        maxRedirects: opts?.maxRedirects ?? 5,
        requireHttps: opts?.requireHttps ?? false,
        approvedSource: opts?.approvedSource,
      });
      return {
        ok: res.ok,
        statusCode: res.statusCode,
        initialUrl: res.initialUrl,
        finalUrl: res.finalUrl,
        headers: res.headers,
        bodyText: res.bodyText,
        accessRestrictionDetected: res.accessRestrictionDetected,
        accessRestrictionReason: res.accessRestrictionReason,
      };
    });

  return async (url, opts) => {
    if (counter.count >= maxHttpRequests) {
      return {
        ok: false,
        statusCode: 429,
        initialUrl: url,
        finalUrl: url,
        headers: {},
        bodyText: '',
        accessRestrictionDetected: true,
        accessRestrictionReason: `Bounded HTTP request budget (${maxHttpRequests}) reached for live verification batch.`,
      };
    }
    counter.count += 1;
    return effectiveFetcher(url, opts);
  };
}

async function runWithConcurrencyCap<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const cap = Math.max(1, Math.min(concurrency, EVIDENCE_ASSESSMENT_CONCURRENCY_CAP));
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function next(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await worker(items[idx], idx);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(cap, Math.max(1, items.length)) }, () => next())
  );
  return results;
}

function finalizeAssessmentRecord(params: {
  input: VerificationInput;
  targetKind: 'staging_item' | 'opportunity';
  targetId: string;
  canonicalUrl: string;
  contentHashSha256: string;
  evidenceCapturedAt: string | null;
  verifiedAt: string | null;
  assessedAt: string;
  verificationMode: 'offline_cached' | 'live_revalidated';
  maxAgeMs: number;
  categoryPolicyNotes: string[];
  excerptsByCriterion: Partial<Record<CriterionId, EvidenceExcerptEntry[]>>;
  previousVersion: number;
  assessedByUid: string;
  assessedByEmail: string;
}): PersistedVerificationAssessment {
  const core = assessEvidence(params.input);

  const checks: VerificationCheckDetail[] = core.checks.map((c) => {
    const meta = VERIFICATION_CRITERION_LABELS[c.id];
    const excerpts = (params.excerptsByCriterion[c.id] || [])
      .map((e) => e.excerpt)
      .filter(Boolean);
    return {
      id: c.id,
      label: meta.label,
      mandatory: c.mandatory,
      result: c.result,
      reason: c.reason,
      evidenceRefs: [...c.evidenceRefs],
      ...(excerpts.length > 0 ? { excerpts } : {}),
    };
  });

  const blockingConflicts: string[] = [];
  const missingEvidence: string[] = [];
  const allRefs = new Set<string>();
  const supportingExcerpts: EvidenceExcerptEntry[] = [];

  for (const check of checks) {
    for (const ref of check.evidenceRefs) {
      if (ref.trim()) allRefs.add(ref.trim());
    }
    const critExcerpts = params.excerptsByCriterion[check.id] || [];
    for (const ex of critExcerpts) {
      if (ex.excerpt.trim()) supportingExcerpts.push(ex);
    }
    if (check.result === 'failed' || check.result === 'conflict') {
      blockingConflicts.push(`${check.label}: ${check.reason}`);
    } else if (check.result === 'unknown' || check.result === 'unavailable') {
      missingEvidence.push(`${check.label}: ${check.reason}`);
    }
  }

  const verifiedAt = params.input.sourceApproved ? params.verifiedAt : null;
  const freshness = evaluateAssessmentFreshness({
    assessedAt: params.assessedAt,
    verifiedAt,
    evidenceCapturedAt: params.evidenceCapturedAt,
    currentRevision: params.input.revision,
    assessedRevision: params.input.revision,
    currentContentHash: params.contentHashSha256,
    assessedContentHash: params.contentHashSha256,
    nowMs: params.input.nowMs,
    maxAgeMs: params.maxAgeMs,
  });

  const maxAgeHours = Math.max(1, Math.round(params.maxAgeMs / (60 * 60 * 1000)));
  const passedCount = checks.filter((c) => c.result === 'passed').length;
  const waivableCount = checks.filter((c) => !c.mandatory && c.result === 'not_applicable').length;
  const readinessLabel =
    core.readiness === 'ready_for_human_review'
      ? 'Ready for human review'
      : core.readiness === 'blocked'
        ? 'Blocked'
        : 'Needs evidence';

  const assessmentSummary = `${readinessLabel} (${passedCount}/10 passed${
    waivableCount > 0 ? `, ${waivableCount} category-optional` : ''
  }). ${
    blockingConflicts.length > 0
      ? `Blocked by: ${blockingConflicts[0]}`
      : missingEvidence.length > 0
        ? `Missing evidence: ${missingEvidence[0]}`
        : 'All mandatory evidence criteria verified; human approval required before publish.'
  }`;

  return {
    id: buildEvidenceAssessmentDocId(params.targetKind, params.targetId),
    schemaVersion: EVIDENCE_VERIFICATION_SCHEMA_VERSION,
    version: Math.max(1, params.previousVersion + 1),
    targetKind: params.targetKind,
    targetId: params.targetId,
    sourceId: params.input.sourceId,
    externalId: params.input.externalId,
    canonicalUrl: params.canonicalUrl,
    inputRevision: params.input.revision,
    contentHashSha256: params.contentHashSha256,
    evidenceCapturedAt: params.evidenceCapturedAt,
    verifiedAt,
    assessedAt: params.assessedAt,
    verificationMode: params.verificationMode,
    observationFresh: core.observationFresh,
    freshnessStatus: freshness.status,
    maxAgeHours,
    expiresAt: freshness.expiresAt,
    readiness: core.readiness,
    requiresHumanApproval: core.requiresHumanApproval,
    checks,
    missingEvidence,
    blockingConflicts,
    evidenceRefs: Array.from(allRefs),
    supportingExcerpts,
    optionalCriteriaApplied: [...(params.input.optionalCriteria || [])],
    categoryPolicyNotes: params.categoryPolicyNotes,
    assessmentSummary,
    reassessRecommended: freshness.reassessRecommended,
    reassessReasons: freshness.reasons,
    assessedByUid: params.assessedByUid,
    assessedByEmail: params.assessedByEmail,
  };
}

/**
 * Pure trusted-server assessment builder for a durable staging item.
 * Reads ONLY server-supplied records, never accepts client findings.
 */
export function assessStagingItemOnServer(
  params: ServerVerificationBuildParams,
  actor: { uid: string; email: string }
): PersistedVerificationAssessment {
  const nowIso = params.nowIso || new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  const maxAgeMs =
    params.maxAgeMs && params.maxAgeMs > 0 ? params.maxAgeMs : DEFAULT_EVIDENCE_MAX_AGE_MS;
  const item = params.stagingItem;
  const raw = params.rawRecord;
  const proposed = item.proposedOpportunity;
  const canonicalTarget = params.canonicalOpportunity;
  const sourceRecord = params.sourceRecord;
  const canonicalUrl = cleanText(
    item.canonicalUrl || proposed.canonicalUrl || proposed.officialUrl || ''
  );
  const applicationUrl = cleanText(
    proposed.applicationUrl || proposed.officialUrl || canonicalUrl
  );
  const externalId = cleanText(item.externalRecordId || canonicalUrl || item.ingestionIdentityId);
  const revision = computeStagingInputRevision(item, raw);

  const evidenceCapturedAt =
    cleanText(raw?.lastSeenAt || item.provenance?.lastSeenAt || raw?.firstDiscoveredAt || '') ||
    null;

  const liveEval = params.liveEvaluation || null;
  let reusableObservation: AvailabilityObservation | undefined;
  let verifiedAt: string | null = null;
  let verificationMode: 'offline_cached' | 'live_revalidated' = 'offline_cached';

  if (liveEval) {
    reusableObservation = liveEval.observation;
    verificationMode = 'live_revalidated';
    verifiedAt =
      liveEval.observation.state !== 'unavailable' && liveEval.observation.state !== 'unknown'
        ? liveEval.observation.observedAt
        : null;
  } else if (
    params.previousAssessment &&
    params.previousAssessment.verifiedAt &&
    params.previousAssessment.observationFresh &&
    params.previousAssessment.inputRevision === revision &&
    params.previousAssessment.contentHashSha256 === item.contentHashSha256
  ) {
    const prevAvail = params.previousAssessment.checks.find((c) => c.id === 'availability');
    const prevVerifiedMs = parseIsoMs(params.previousAssessment.verifiedAt);
    if (
      prevAvail &&
      (prevAvail.result === 'passed' || prevAvail.result === 'failed') &&
      Number.isFinite(prevVerifiedMs) &&
      nowMs - prevVerifiedMs >= 0 &&
      nowMs - prevVerifiedMs <= maxAgeMs &&
      prevAvail.evidenceRefs.length > 0
    ) {
      verifiedAt = params.previousAssessment.verifiedAt;
      reusableObservation = {
        sourceId: item.sourceId,
        externalId,
        observedAt: params.previousAssessment.verifiedAt,
        evidenceRef: prevAvail.evidenceRefs[0],
        state: prevAvail.result === 'passed' ? 'open' : 'closed',
      };
    }
  }

  const excerptsByCriterion: Partial<Record<CriterionId, EvidenceExcerptEntry[]>> = {};
  const addExcerpt = (criterionId: CriterionId, evidenceRef: string, rawText: string) => {
    const bounded = buildBoundedExcerpt(rawText, 220);
    if (!bounded) return;
    const list = excerptsByCriterion[criterionId] || [];
    if (list.length < 3) {
      list.push({ criterionId, evidenceRef, excerpt: bounded });
      excerptsByCriterion[criterionId] = list;
    }
  };

  const rawRef = raw ? `raw:${raw.ingestionIdentityId}` : '';
  const stagingRef = `staging:${item.id}`;
  const rawCombinedText = cleanText(
    [
      raw?.rawDescription || '',
      raw?.rawEligibilityText || '',
      raw?.minimalSnippetText || '',
      item.evidenceSummary?.eligibilityEvidence || '',
      (item.evidenceSummary?.eligibilityEvidenceExcerpts || []).join(' '),
      (item.audienceRelevance?.eligibilityEvidenceExcerpts || []).join(' '),
    ]
      .filter(Boolean)
      .join(' ')
  );

  const atsEndpoint = resolveAtsApiEndpoint({
    officialUrl: proposed.officialUrl,
    applicationUrl: proposed.applicationUrl,
    sourceName: proposed.sourceName,
    externalRecordId: item.externalRecordId,
  });
  const atsProvider = atsEndpoint?.kind === 'greenhouse_api' ? 'greenhouse'
    : atsEndpoint?.kind === 'lever_api' ? 'lever'
    : atsEndpoint?.kind === 'ashby_api' ? 'ashby' : null;
  // Do not use generated staging metadata as proof of its own eligibility claims.
  const capturedEligibilityText = cleanText([raw?.rawDescription, raw?.rawEligibilityText]
    .filter(Boolean).join(' '));
  const capturedEligibilityWithTitle = cleanText([raw?.rawTitle, capturedEligibilityText]
    .filter(Boolean).join(' '));
  const atsAnalysis: AtsPostingAnalysisResult | null = capturedEligibilityText && atsProvider
    ? analyzeAtsPosting({
        provider: atsProvider,
        title: raw?.rawTitle || proposed.title,
        descriptionText: capturedEligibilityText,
        primaryLocation: raw?.rawLocationText || proposed.location,
        fallbackCategory: proposed.category,
      })
    : null;

  const isUndisclosedComp = !isCompensationDisclosedText(proposed.compensation);
  const rawCompDisclosed = raw ? isCompensationDisclosedText(raw.rawCompensationText) : !isUndisclosedComp;
  const isOfficialAtsOrOpenProgram = Boolean(
    resolveAtsApiEndpoint({
      officialUrl: proposed.officialUrl,
      applicationUrl: proposed.applicationUrl,
      sourceName: proposed.sourceName,
      externalRecordId: item.externalRecordId,
    }) ||
      proposed.availabilityStatus === 'open_deadline_unspecified' ||
      proposed.deadlineType === 'Deadline unspecified'
  );
  const hasExplicitUnspecifiedOpenPolicy =
    (proposed.deadline === 'Unspecified' ||
      proposed.deadlineType === 'Deadline unspecified' ||
      proposed.availabilityStatus === 'open_deadline_unspecified') &&
    isOfficialAtsOrOpenProgram;

  const categoryPolicy = getCategoryMetadataPolicy(proposed.category, {
    hasExplicitUnspecifiedOpenPolicy,
    hasUndisclosedCompensation: isUndisclosedComp && !rawCompDisclosed,
    title: proposed.title,
  });

  // 1. Source authority & permission validation
  const sourceGate = assessRegisteredSourceGovernance(
    sourceRecord, item.sourceId, stagingSourceTarget(item), item.sourcePermissionStatus
  );
  const sourceApproved = sourceGate.allowed;
  const sourceFinding: EvidenceFinding = sourceApproved
    ? {
        result: 'passed',
        reason: `Approved ${sourceRecord?.sourceCategory || 'source'} (${sourceRecord?.permissionStatus || 'verified'}) owns the ${sourceGate.atsBoard ? 'exact ATS API board for ' : 'posting '}${canonicalUrl}.`,
        evidenceRefs: [`source:${item.sourceId}`, sourceRecord!.officialWebsiteUrl, sourceRecord!.sourceEndpointUrl].filter(Boolean),
      }
    : {
        result: 'failed',
        reason: sourceGate.reasons.join(' ') || 'Source failed governance validation.',
        evidenceRefs: [`source:${item.sourceId}`],
      };

  // 2. Identity
  let identityFinding: EvidenceFinding;
  const hasOrgAndTitle = Boolean(cleanText(proposed.title) && cleanText(proposed.organization));
  const hasExactExtId = Boolean(externalId);
  if (!hasOrgAndTitle || !hasExactExtId) {
    identityFinding = {
      result: 'unknown',
      reason: 'Missing organization, title, or exact external vacancy identifier.',
      evidenceRefs: [stagingRef],
    };
  } else if (liveEval && (liveEval.titleMatched === false || liveEval.employerNameMatched === false)) {
    identityFinding = {
      result: 'conflict',
      reason:
        liveEval.materialDifferences[0] ||
        'Live posting identity does not match staged title or employer.',
      evidenceRefs: [liveEval.observation.evidenceRef, stagingRef],
    };
  } else if (
    raw &&
    raw.rawTitle &&
    normalizeTitleKey(raw.rawTitle) &&
    computeTokenJaccardSimilarity(normalizeTitleKey(raw.rawTitle), normalizeTitleKey(proposed.title)) < 0.35
  ) {
    identityFinding = {
      result: 'conflict',
      reason: `Staged title ("${proposed.title}") diverges from raw captured title ("${raw.rawTitle}").`,
      evidenceRefs: [rawRef, stagingRef],
    };
  } else {
    identityFinding = {
      result: 'passed',
      reason: `Verified exact identity (${proposed.organization} / externalId=${externalId}).`,
      evidenceRefs: [rawRef || stagingRef, canonicalUrl].filter(Boolean),
    };
    if (raw?.rawTitle) {
      addExcerpt('identity', rawRef || stagingRef, `${proposed.organization} — ${raw.rawTitle}`);
    }
  }

  // 3. Application URL
  let appUrlFinding: EvidenceFinding;
  const appSafety = validateSafeIngestionUrl(applicationUrl);
  const urlSpec = assessOpportunityUrlSpecificity(applicationUrl);
  if (!applicationUrl || !isSafePublicHttpUrl(applicationUrl) || !appSafety.safe) {
    appUrlFinding = {
      result: 'failed',
      reason:
        appSafety.blockedReason ||
        'Application URL is missing or failed public HTTP(S) / SSRF validation.',
      evidenceRefs: [],
    };
  } else if (liveEval?.redirectedToGeneric) {
    appUrlFinding = {
      result: 'failed',
      reason: `Live URL redirected to generic portal homepage (${liveEval.finalUrl || applicationUrl}).`,
      evidenceRefs: [liveEval.observation.evidenceRef],
    };
  } else if (!urlSpec.isSpecific) {
    appUrlFinding = {
      result: 'failed',
      reason:
        urlSpec.reason ||
        'Application URL points to a generic homepage/root directory instead of a specific notice or apply link.',
      evidenceRefs: [applicationUrl],
    };
  } else {
    appUrlFinding = {
      result: 'passed',
      reason: `Specific public application URL passed safety and specificity checks (${applicationUrl}); availability is assessed separately.`,
      evidenceRefs: [applicationUrl, ...(liveEval && liveEval.observation.state !== 'unavailable' && liveEval.observation.state !== 'unknown' ? [liveEval.observation.evidenceRef] : [])],
    };
  }

  // 4. Deadline & timezone validity
  let deadlineFinding: EvidenceFinding;
  const refDateIst = getIstCalendarDateKey(nowIso) || nowIso.slice(0, 10);
  const deadlineContradiction = detectContradictoryDeadlineFields(
    {
      deadline: proposed.deadline,
      deadlineExactAt: proposed.deadlineExactAt,
      deadlineType: proposed.deadlineType,
      availabilityStatus: proposed.availabilityStatus,
    },
    nowIso
  );
  const isClosedProposal = item.proposalKind === 'closure_detected_proposal';
  const expiredCalendar =
    !isClosedProposal &&
    isOpportunityDeadlineExpired(
      {
        deadline: proposed.deadline,
        deadlineExactAt: proposed.deadlineExactAt,
        deadlineType: proposed.deadlineType,
        availabilityStatus: proposed.availabilityStatus,
        status: 'pending_review',
      },
      nowIso
    );
  const normDeadline = normalizeDeadline(
    proposed.deadline === 'Unspecified' || proposed.deadline === 'Deadline unspecified'
      ? 'Deadline unspecified'
      : proposed.deadline,
    refDateIst
  );
  const claimsRolling =
    proposed.deadlineType === 'Rolling applications' ||
    proposed.availabilityStatus === 'explicit_rolling' ||
    /^rolling$/i.test(cleanText(proposed.deadline));
  const rollingSupported = hasExplicitRollingEvidence(
    [rawCombinedText, item.evidenceSummary?.availabilityEvidence || ''].join(' '),
    raw?.rawDeadlineText
  );
  const deadlineIsUnspecified =
    normDeadline.deadlineType === 'Deadline unspecified' ||
    cleanText(proposed.deadline).toLowerCase() === 'unspecified' ||
    proposed.deadlineType === 'Deadline unspecified' ||
    proposed.availabilityStatus === 'open_deadline_unspecified';

  if (deadlineContradiction.isContradictory) {
    deadlineFinding = {
      result: 'conflict',
      reason: deadlineContradiction.reasons[0] || 'Contradictory deadline fields detected.',
      evidenceRefs: [stagingRef, rawRef].filter(Boolean),
    };
  } else if (expiredCalendar) {
    deadlineFinding = {
      result: 'failed',
      reason: `Deadline (${proposed.deadlineExactAt || proposed.deadline}) has already passed relative to ${refDateIst} IST.`,
      evidenceRefs: [stagingRef, rawRef].filter(Boolean),
    };
  } else if (claimsRolling && !rollingSupported) {
    deadlineFinding = {
      result: 'conflict',
      reason:
        'Record claims "Rolling applications", but source evidence contains no explicit rolling intake wording.',
      evidenceRefs: [rawRef || stagingRef],
    };
  } else if (deadlineIsUnspecified) {
    if (categoryPolicy.optionalCriteria.includes('deadline')) {
      deadlineFinding = {
        result: 'not_applicable',
        reason:
          'Deadline is explicitly Unspecified under an allowed category/ATS policy; availability must be verified separately without treating it as Rolling.',
        evidenceRefs: [rawRef || stagingRef],
      };
    } else {
      deadlineFinding = {
        result: 'unknown',
        reason:
          'Closing deadline is Unspecified (never treated as Rolling or invalid calendar date); confirm fixed IST closing date or official rolling policy.',
        evidenceRefs: [rawRef || stagingRef].filter(Boolean),
      };
    }
  } else if (
    isValidIsoCalendarDate(normDeadline.deadline) ||
    (claimsRolling && rollingSupported) ||
    (isClosedProposal && proposed.deadlineType === 'Closed')
  ) {
    const ref = rawRef || liveEval?.observation.evidenceRef || stagingRef;
    deadlineFinding = {
      result: 'passed',
      reason: claimsRolling
        ? 'Explicit rolling intake confirmed by source evidence.'
        : isClosedProposal
          ? 'Closure proposal explicitly records closed status.'
          : `Confirmed IST deadline ${normDeadline.deadline} (${proposed.deadlineType}).`,
      evidenceRefs: [ref],
    };
    if (raw?.rawDeadlineText) {
      addExcerpt('deadline', ref, raw.rawDeadlineText);
    }
  } else {
    deadlineFinding = {
      result: 'unknown',
      reason:
        normDeadline.reviewReason ||
        `Deadline "${proposed.deadline || 'missing'}" is tentative, incomplete, or unconfirmed.`,
      evidenceRefs: [rawRef || stagingRef].filter(Boolean),
    };
  }

  // 5. Eligibility & experience (preferred vs mandatory + material audit + undisclosed experience)
  let eligibilityFinding: EvidenceFinding;
  const eligibilityAudit = auditMaterialEligibilityProposal({
    proposalKind: item.proposalKind,
    canonicalDegrees: canonicalTarget?.eligibleDegrees || [],
    canonicalStages: canonicalTarget?.eligibleStages || [],
    canonicalBatches: canonicalTarget?.eligibleBatches || [],
    canonicalMaxExperienceMonths: canonicalTarget?.maxExperienceMonths ?? null,
    proposedDegrees: proposed.eligibleDegrees || [],
    proposedStages: proposed.eligibleStages || [],
    proposedBatches: proposed.eligibleBatches || [],
    proposedMaxExperienceMonths: proposed.maxExperienceMonths ?? null,
    rawEvidenceText: capturedEligibilityWithTitle,
    extractedMandatoryDegrees: atsAnalysis?.eligibleDegrees || [],
    extractedPreferredQualifications: atsAnalysis?.preferredQualifications || [],
  });

  const sourceMinimum = atsAnalysis?.minExperienceMonths;
  const sourceMaximum = atsAnalysis?.maxExperienceMonths ?? null;
  const sourceHasExplicitExperience = atsAnalysis !== null &&
    atsAnalysis.experienceRequirementStatus !== 'unknown' &&
    atsAnalysis.experienceRequirementLevel !== 'preferred' &&
    sourceMinimum !== undefined;
  const proposedHasExplicitExperience =
    (proposed.experienceRequirementStatus === 'explicit_range' ||
      proposed.experienceRequirementStatus === 'zero_experience_explicit') &&
    !(proposed.unknownEligibilityFields || []).includes('experience');
  const eligibilityRef = rawRef || stagingRef;
  // Prefer exact requirement snippets over a generic opening/company introduction.
  const exactEligibilityExcerpts = atsAnalysis?.eligibilityEvidenceExcerpts || [];
  for (const excerpt of exactEligibilityExcerpts.slice(0, 3)) {
    addExcerpt('eligibility', eligibilityRef, excerpt);
  }
  if (exactEligibilityExcerpts.length === 0 && capturedEligibilityText) {
    const heading = capturedEligibilityText.match(/\b(?:minimum requirements|minimum qualifications|qualifications|requirements|what you bring|what you'll need|what we are looking for|who you are|eligibility)\b/i);
    const requirementText = heading?.index !== undefined
      ? capturedEligibilityText.slice(heading.index)
      : raw?.rawEligibilityText || capturedEligibilityText;
    addExcerpt('eligibility', eligibilityRef, requirementText);
  }

  const observedWorkMode = atsProvider ? resolveCapturedAtsWorkMode(raw) : null;
  const unsupportedModeChange = Boolean(atsProvider && item.proposalKind === 'material_change_proposal' &&
    canonicalTarget && proposed.workMode !== canonicalTarget.workMode && observedWorkMode !== proposed.workMode);
  const contradictsModeEvidence = Boolean(atsProvider && observedWorkMode && observedWorkMode !== proposed.workMode);
  if (unsupportedModeChange || contradictsModeEvidence) {
    eligibilityFinding = {
      result: 'conflict',
      reason: unsupportedModeChange
        ? `Work-mode change "${canonicalTarget!.workMode}" to "${proposed.workMode}" is not supported by explicit official workplace evidence${observedWorkMode ? ' (observed "' + observedWorkMode + '")' : ''}.`
        : `Staged work mode "${proposed.workMode}" contradicts explicit official workplace evidence ("${observedWorkMode}").`,
      evidenceRefs: [eligibilityRef, ...(canonicalTarget ? [`opp:${canonicalTarget.id}`] : [])],
    };
  } else if (atsAnalysis?.ambiguousDegreeGroups?.length) {
    eligibilityFinding = {
      result: 'conflict',
      reason: `Official degree requirements cannot be faithfully represented by grouped Passport qualifications (${atsAnalysis.ambiguousDegreeGroups.join('; ')}). Exact degree review is required; do not assume other group members are eligible.`,
      evidenceRefs: [eligibilityRef],
    };
  } else if (atsAnalysis && hasExactDegreeReconciliationNeeded(proposed.eligibleDegrees || [], atsAnalysis.eligibleDegrees)) {
    eligibilityFinding = {
      result: 'conflict',
      reason: 'Official exact degree requirements differ from staged qualifications. Exact degree review or evidence-backed staging repair is required.',
      evidenceRefs: [eligibilityRef],
    };
  } else if (eligibilityAudit.hasUnsupportedRestriction) {
    eligibilityFinding = {
      result: 'conflict',
      reason: eligibilityAudit.conflictReasons.join(' '),
      evidenceRefs: [eligibilityRef, ...(canonicalTarget ? [`opp:${canonicalTarget.id}`] : [])],
    };
  } else if (
    item.audienceRelevance?.audienceRelevance === 'experienced_excluded' ||
    item.audienceRelevance?.audienceRelevance === 'non_india_excluded' ||
    item.audienceRelevance?.audienceRelevance === 'experienced_only' ||
    (sourceHasExplicitExperience && sourceMinimum! > MAX_EARLY_CAREER_REQUIRED_EXPERIENCE_MONTHS) ||
    (typeof proposed.minExperienceMonths === 'number' &&
      proposed.minExperienceMonths > MAX_EARLY_CAREER_REQUIRED_EXPERIENCE_MONTHS)
  ) {
    eligibilityFinding = {
      result: 'failed',
      reason:
        sourceHasExplicitExperience && sourceMinimum! > MAX_EARLY_CAREER_REQUIRED_EXPERIENCE_MONTHS
          ? `Official posting requires a minimum of ${sourceMinimum} months of prior experience, above the ${MAX_EARLY_CAREER_REQUIRED_EXPERIENCE_MONTHS}-month early-career limit.`
          : item.audienceRelevance?.reasons?.[0] ||
            'Posting classification or required minimum experience falls outside the early-career catalogue.',
      evidenceRefs: [stagingRef, rawRef].filter(Boolean),
    };
  } else if (atsProvider && atsAnalysis?.experienceRequirementLevel === 'preferred' &&
    !sourceHasExplicitExperience && proposedHasExplicitExperience) {
    eligibilityFinding = {
      result: 'conflict',
      reason: 'Staged mandatory experience is only preferred in the official notice; no required experience range is substantiated.',
      evidenceRefs: [eligibilityRef],
    };
  } else if (atsProvider && sourceHasExplicitExperience &&
    (proposed.minExperienceMonths !== sourceMinimum ||
      (proposed.maxExperienceMonths ?? null) !== sourceMaximum ||
      !proposedHasExplicitExperience)) {
    eligibilityFinding = {
      result: 'conflict',
      reason: `Captured official experience requirement is minimum ${sourceMinimum} months, maximum ${sourceMaximum === null ? 'not disclosed' : sourceMaximum + ' months'}. Update the staged requirement from this evidence before review.`,
      evidenceRefs: [eligibilityRef],
    };
  } else if (capturedEligibilityText.length > 0 && proposedHasExplicitExperience &&
    (!atsProvider || sourceHasExplicitExperience)) {
    eligibilityFinding = {
      result: 'passed',
      reason: atsProvider && sourceMinimum! > 0
        ? `Official experience requirement: minimum ${sourceMinimum} months${sourceMaximum === null ? ', maximum not disclosed' : `, maximum ${sourceMaximum} months`}. Early-career, not fresher-eligible; proposed eligibility aligns with captured evidence.`
        : 'Proposed degrees, academic stages, batches, and experience constraints align with raw source evidence.',
      evidenceRefs: [eligibilityRef],
    };
  } else if (categoryPolicy.isNonEmploymentTrack && capturedEligibilityText.length > 0) {
    eligibilityFinding = {
      result: 'passed',
      reason: 'Skill simulation track aligns with non-employment learning audience.',
      evidenceRefs: [eligibilityRef],
    };
  } else {
    eligibilityFinding = {
      result: 'unknown',
      reason: capturedEligibilityText
        ? 'Experience or core academic eligibility fields remain unstated or cannot be substantiated in captured official text; confirm before publication.'
        : 'Raw eligibility text is unavailable to verify structured degree/batch/experience fields.',
      evidenceRefs: [eligibilityRef].filter(Boolean),
    };
  }

  // 6. Summary & enrichment completeness
  let summaryFinding: EvidenceFinding;
  const summaryText = cleanText(proposed.summary || '');
  const isStubSummary =
    raw?.noticeCaptureComplete === false ||
    item.enrichmentStatus === 'incomplete_title_summary_only' ||
    proposed.enrichmentStatus === 'incomplete_title_summary_only' ||
    summaryText.length < 30 ||
    /^description requires curator extraction/i.test(summaryText) ||
    /official greenhouse job board listing; review full role requirements on the employer application page/i.test(summaryText) ||
    (Boolean(atsProvider) && (!raw || !cleanText(raw.rawDescription)));
  if (isStubSummary) {
    summaryFinding = {
      result: 'failed',
      reason:
        raw?.noticeCaptureComplete === false
          ? 'Official ATS notice capture is incomplete or truncated; obtain complete source detail before approval.'
          : 'Summary or detail enrichment is incomplete (title/summary stub only); complete detail extraction before review.',
      evidenceRefs: [stagingRef],
    };
  } else {
    const ref = rawRef || stagingRef;
    summaryFinding = {
      result: 'passed',
      reason: 'Full notice summary is populated from captured source details.',
      evidenceRefs: [ref],
    };
    addExcerpt('summary', ref, raw?.rawDescription || summaryText);
  }

  // 7. Compensation honesty
  let compensationFinding: EvidenceFinding;
  const misclassifiedUnpaid =
    !rawCompDisclosed && proposed.compensationType === 'Unpaid / Academic';
  if (misclassifiedUnpaid) {
    compensationFinding = {
      result: 'conflict',
      reason:
        'Source did not disclose compensation, but staged record labeled it "Unpaid / Academic". Correct to "Not specified" / undisclosed.',
      evidenceRefs: [rawRef || stagingRef],
    };
  } else if (isUndisclosedComp) {
    if (categoryPolicy.optionalCriteria.includes('compensation')) {
      compensationFinding = {
        result: 'not_applicable',
        reason:
          'Compensation was not disclosed by the source and is honestly recorded as undisclosed rather than Unpaid / Academic.',
        evidenceRefs: [rawRef || stagingRef].filter(Boolean),
      };
    } else {
      compensationFinding = {
        result: 'unknown',
        reason:
          'Compensation is not disclosed on this notice; confirm whether stipend, grant, or salary applies.',
        evidenceRefs: [rawRef || stagingRef].filter(Boolean),
      };
    }
  } else {
    const ref = rawRef || stagingRef;
    compensationFinding = {
      result: 'passed',
      reason: `Disclosed compensation "${proposed.compensation}" (${proposed.compensationType}) matches evidence.`,
      evidenceRefs: [ref],
    };
    addExcerpt('compensation', ref, raw?.rawCompensationText || proposed.compensation);
  }

  // 8. Duplicate & merge safety
  let duplicateFinding: EvidenceFinding;
  const isMaterialOrClosure =
    item.proposalKind === 'material_change_proposal' ||
    item.proposalKind === 'closure_detected_proposal';
  const normOrg = normalizeOrganizationKey(proposed.canonicalOrganization || proposed.organization);
  const normTitle = normalizeTitleKey(proposed.title);
  const canonNormUrl = canonicalizeUrl(canonicalUrl).canonicalUrl;

  let conflictingDuplicateId: string | null = null;
  let conflictingDuplicateReason = '';

  if (
    !isMaterialOrClosure &&
    (item.validation.duplicateMatchType === 'exact_canonical_url' ||
      item.validation.duplicateMatchType === 'exact_identity' ||
      item.validation.duplicateMatchType === 'high_similarity_match') &&
    item.validation.matchedOpportunityId
  ) {
    conflictingDuplicateId = item.validation.matchedOpportunityId;
    conflictingDuplicateReason = `New discovery matches existing opportunity "${item.validation.matchedOpportunityId}" (${item.validation.duplicateMatchType}, score ${item.validation.duplicateSimilarityScore}). Merge or resolve duplicate instead of creating a second canonical record.`;
  } else {
    for (const pub of params.publishedOpportunities) {
      if (isMaterialOrClosure && item.targetOpportunityId === pub.id) continue;
      if (item.publishedOpportunityId === pub.id) continue;
      const pubUrl = canonicalizeUrl(pub.canonicalUrl || pub.officialUrl).canonicalUrl;
      if (canonNormUrl && pubUrl && canonNormUrl === pubUrl && assessOpportunityUrlSpecificity(pub.officialUrl).isSpecific) {
        conflictingDuplicateId = pub.id;
        conflictingDuplicateReason = `Canonical URL already exists on published opportunity "${pub.id}" (${pub.title}).`;
        break;
      }
      if (
        normOrg &&
        normalizeOrganizationKey(pub.organization) === normOrg &&
        computeTokenJaccardSimilarity(normalizeTitleKey(pub.title), normTitle) >= 0.88
      ) {
        conflictingDuplicateId = pub.id;
        conflictingDuplicateReason = `High title & organization overlap with published opportunity "${pub.id}" (${pub.title}).`;
        break;
      }
    }
  }

  if (conflictingDuplicateId) {
    duplicateFinding = {
      result: 'conflict',
      reason: conflictingDuplicateReason,
      evidenceRefs: [`opp:${conflictingDuplicateId}`, stagingRef],
    };
  } else {
    duplicateFinding = {
      result: 'passed',
      reason: isMaterialOrClosure
        ? `Proposal cleanly targets canonical opportunity "${item.targetOpportunityId || 'unknown'}" without external duplicate collision.`
        : 'No conflicting canonical duplicate detected across published opportunities.',
      evidenceRefs: [
        isMaterialOrClosure && item.targetOpportunityId ? `opp:${item.targetOpportunityId}` : stagingRef,
      ],
    };
  }

  // 9. Category, hash & metadata integrity
  let metadataFinding: EvidenceFinding;
  const hashMismatch = Boolean(
    raw &&
      item.contentHashSha256 &&
      raw.contentHashSha256 &&
      raw.contentHashSha256 !== item.contentHashSha256
  );
  const validCat = VALID_MAUKALOOP_CATEGORIES.has(proposed.category);
  const nonEmploymentConflict =
    categoryPolicy.isNonEmploymentTrack &&
    proposed.classification.toLowerCase().includes('full-time job');

  if (!raw) {
    metadataFinding = {
      result: 'unknown',
      reason: `Authoritative raw capture "${item.ingestionIdentityId}" is missing; provenance hash could not be cross-checked.`,
      evidenceRefs: [stagingRef],
    };
  } else if (hashMismatch) {
    metadataFinding = {
      result: 'conflict',
      reason: `Staging contentHashSha256 (${item.contentHashSha256.slice(0, 12)}) disagrees with raw capture hash (${raw.contentHashSha256.slice(0, 12)}).`,
      evidenceRefs: [rawRef, stagingRef],
    };
  } else if (!item.validation.schemaValid || !validCat || nonEmploymentConflict) {
    metadataFinding = {
      result: 'failed',
      reason: !validCat
        ? `Unsupported category "${proposed.category}".`
        : nonEmploymentConflict
          ? 'Virtual experiences cannot be classified as an employment/job offer.'
          : item.validation.issues[0] || 'Staging payload failed schema validation.',
      evidenceRefs: [rawRef, stagingRef],
    };
  } else if (
    item.qualityReport.blockingIssues.some((b) =>
      /\b(?:injection|script|unsafe|xss|malformed)\b/i.test(b)
    )
  ) {
    metadataFinding = {
      result: 'failed',
      reason: item.qualityReport.blockingIssues[0],
      evidenceRefs: [rawRef, stagingRef],
    };
  } else {
    metadataFinding = {
      result: 'passed',
      reason: `Category "${proposed.category}", schema, and SHA-256 content hash (${item.contentHashSha256.slice(0, 12)}) verified.`,
      evidenceRefs: [rawRef, stagingRef],
    };
  }

  // Note on recurring-program existence vs open cycle:
  if (
    categoryPolicy.requiresProgramCycleDisclosure &&
    reusableObservation &&
    reusableObservation.state === 'open' &&
    liveEval &&
    !/\b(apply|open|2026|2027|deadline|closing|registration|cohort|cycle)\b/i.test(
      `${rawCombinedText} ${liveEval.extractedDeadline || ''}`
    )
  ) {
    reusableObservation = {
      ...reusableObservation,
      state: 'unknown',
    };
  }

  const input: VerificationInput = {
    sourceId: item.sourceId,
    externalId,
    revision,
    sourceApproved,
    nowMs,
    maxAgeMs,
    ...(reusableObservation ? { observation: reusableObservation } : {}),
    optionalCriteria: categoryPolicy.optionalCriteria,
    findings: {
      identity: identityFinding,
      source: sourceFinding,
      application_url: appUrlFinding,
      deadline: deadlineFinding,
      eligibility: eligibilityFinding,
      summary: summaryFinding,
      compensation: compensationFinding,
      duplicate: duplicateFinding,
      metadata: metadataFinding,
    },
  };

  return finalizeAssessmentRecord({
    input,
    targetKind: 'staging_item',
    targetId: item.id,
    canonicalUrl,
    contentHashSha256: item.contentHashSha256 || raw?.contentHashSha256 || sha256Hex(canonicalUrl),
    evidenceCapturedAt,
    verifiedAt,
    assessedAt: nowIso,
    verificationMode,
    maxAgeMs,
    categoryPolicyNotes: categoryPolicy.policyNotes,
    excerptsByCriterion,
    previousVersion: params.previousAssessment?.version ?? 0,
    assessedByUid: actor.uid,
    assessedByEmail: actor.email,
  });
}

/**
 * Pure trusted-server assessment builder for a canonical pending/published opportunity.
 */
export function assessOpportunityOnServer(
  params: ServerVerificationOpportunityBuildParams,
  actor: { uid: string; email: string }
): PersistedVerificationAssessment {
  const nowIso = params.nowIso || new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  const maxAgeMs =
    params.maxAgeMs && params.maxAgeMs > 0 ? params.maxAgeMs : DEFAULT_EVIDENCE_MAX_AGE_MS;
  const opp = params.opportunity;
  const raw = params.rawRecord || null;
  const sourceRecord = params.sourceRecord || null;
  const sourceId = opp.primarySourceId || opp.sourceName || 'catalogue';
  const canonicalUrl = cleanText(opp.canonicalUrl || opp.officialUrl);
  const applicationUrl = cleanText(opp.applicationUrl || opp.officialUrl);
  const externalId = cleanText((opp as OpportunityRecord & { externalRecordId?: string }).externalRecordId || canonicalUrl || opp.id);
  const revision = computeOpportunityInputRevision(opp, raw);
  const evidenceCapturedAt =
    cleanText(raw?.lastSeenAt || opp.firstDiscoveredAt || '') || null;

  const liveEval = params.liveEvaluation || null;
  let reusableObservation: AvailabilityObservation | undefined;
  let verifiedAt: string | null = null;
  let verificationMode: 'offline_cached' | 'live_revalidated' = 'offline_cached';

  if (liveEval) {
    reusableObservation = liveEval.observation;
    verificationMode = 'live_revalidated';
    verifiedAt =
      liveEval.observation.state !== 'unavailable' && liveEval.observation.state !== 'unknown'
        ? liveEval.observation.observedAt
        : null;
  } else if (
    params.previousAssessment &&
    params.previousAssessment.verifiedAt &&
    params.previousAssessment.observationFresh &&
    params.previousAssessment.inputRevision === revision
  ) {
    const prevAvail = params.previousAssessment.checks.find((c) => c.id === 'availability');
    if (prevAvail && (prevAvail.result === 'passed' || prevAvail.result === 'failed') && prevAvail.evidenceRefs.length > 0) {
      verifiedAt = params.previousAssessment.verifiedAt;
      reusableObservation = {
        sourceId,
        externalId,
        observedAt: params.previousAssessment.verifiedAt,
        evidenceRef: prevAvail.evidenceRefs[0],
        state: prevAvail.result === 'passed' ? 'open' : 'closed',
      };
    }
  }

  const excerptsByCriterion: Partial<Record<CriterionId, EvidenceExcerptEntry[]>> = {};
  const oppRef = `opp:${opp.id}`;
  const isUndisclosedComp = !isCompensationDisclosedText(opp.compensation);
  const hasExplicitUnspecifiedOpenPolicy =
    (opp.deadline === 'Unspecified' ||
      opp.deadlineType === 'Deadline unspecified' ||
      opp.availabilityStatus === 'open_deadline_unspecified') &&
    Boolean(
      resolveAtsApiEndpoint({
        officialUrl: opp.officialUrl,
        applicationUrl: opp.applicationUrl,
        sourceName: opp.sourceName,
        externalRecordId: (opp as OpportunityRecord & { externalRecordId?: string }).externalRecordId,
      }) || opp.availabilityStatus === 'open_deadline_unspecified'
    );

  const categoryPolicy = getCategoryMetadataPolicy(opp.category, {
    hasExplicitUnspecifiedOpenPolicy,
    hasUndisclosedCompensation: isUndisclosedComp,
    title: opp.title,
  });

  const sourceGate = sourceRecord || opp.primarySourceId
    ? assessRegisteredSourceGovernance(sourceRecord, opp.primarySourceId || sourceRecord!.id, opportunitySourceTarget(opp))
    : null;
  // Preserve the manual canonical review workflow for records with no registry ID.
  // A record claiming a registry source must never fall back to that manual path.
  const sourceApproved = sourceGate ? sourceGate.allowed : opp.sourceType === 'Official source';
  const sourceFinding: EvidenceFinding = sourceApproved
    ? {
        result: 'passed',
        reason: `Source "${sourceRecord?.name || opp.sourceName}" verified for ${opp.sourceType}.`,
        evidenceRefs: [sourceRecord ? `source:${sourceRecord.id}` : oppRef],
      }
    : {
        result: 'failed',
        reason: sourceGate?.reasons.join(' ') || 'Manual canonical record has no approved official source.',
        evidenceRefs: [opp.primarySourceId ? `source:${opp.primarySourceId}` : oppRef],
      };

  const identityFinding: EvidenceFinding =
    opp.title && opp.organization && externalId
      ? {
          result:
            liveEval && (liveEval.titleMatched === false || liveEval.employerNameMatched === false)
              ? 'conflict'
              : 'passed',
          reason:
            liveEval && (liveEval.titleMatched === false || liveEval.employerNameMatched === false)
              ? liveEval.materialDifferences[0] || 'Live title or employer mismatch.'
              : `Canonical identity verified (${opp.organization} / ${opp.title}).`,
          evidenceRefs: [oppRef, canonicalUrl].filter(Boolean),
        }
      : {
          result: 'unknown',
          reason: 'Missing title, organization, or external identifier.',
          evidenceRefs: [oppRef],
        };

  const appSafety = validateSafeIngestionUrl(applicationUrl);
  const urlSpec = assessOpportunityUrlSpecificity(applicationUrl);
  const appUrlFinding: EvidenceFinding =
    !applicationUrl || !isSafePublicHttpUrl(applicationUrl) || !appSafety.safe || !urlSpec.isSpecific || liveEval?.redirectedToGeneric
      ? {
          result: 'failed',
          reason:
            liveEval?.redirectedToGeneric
              ? 'Live check redirected to generic portal homepage.'
              : urlSpec.reason || appSafety.blockedReason || 'Invalid or generic application URL.',
          evidenceRefs: [oppRef],
        }
      : {
          result: 'passed',
          reason: `Specific public official/apply URL verified (${applicationUrl}).`,
          evidenceRefs: [applicationUrl],
        };

  const refDateIst = getIstCalendarDateKey(nowIso) || nowIso.slice(0, 10);
  const normDeadline = normalizeDeadline(
    opp.deadline === 'Unspecified' ? 'Deadline unspecified' : opp.deadline,
    refDateIst
  );
  const expired = isOpportunityDeadlineExpired(opp, nowIso);
  let deadlineFinding: EvidenceFinding;
  if (expired) {
    deadlineFinding = {
      result: 'failed',
      reason: `Deadline (${opp.deadlineExactAt || opp.deadline}) has expired.`,
      evidenceRefs: [oppRef],
    };
  } else if (opp.deadline === 'Unspecified' || opp.deadlineType === 'Deadline unspecified') {
    deadlineFinding = categoryPolicy.optionalCriteria.includes('deadline')
      ? {
          result: 'not_applicable',
          reason: 'Deadline Unspecified allowed under category/ATS policy; availability tracked separately.',
          evidenceRefs: [oppRef],
        }
      : {
          result: 'unknown',
          reason: 'Closing deadline is Unspecified and requires confirmation.',
          evidenceRefs: [oppRef],
        };
  } else if (isValidIsoCalendarDate(normDeadline.deadline) || opp.deadlineType === 'Rolling applications') {
    deadlineFinding = {
      result: 'passed',
      reason: `Deadline (${opp.deadline}, ${opp.deadlineType}) verified.`,
      evidenceRefs: [oppRef],
    };
  } else {
    deadlineFinding = {
      result: 'unknown',
      reason: normDeadline.reviewReason || `Unconfirmed deadline "${opp.deadline}".`,
      evidenceRefs: [oppRef],
    };
  }

  const rawSupportText = [opp.supportingEvidence || '', raw?.rawEligibilityText || '', raw?.rawDescription || ''].join(' ').trim();
  const eligibilityFinding: EvidenceFinding =
    opp.ambiguousEligibilityNote
      ? {
          result: 'unknown',
          reason: opp.ambiguousEligibilityNote,
          evidenceRefs: [oppRef],
        }
      : (opp.experienceRequirementStatus === 'explicit_range' ||
          opp.experienceRequirementStatus === 'zero_experience_explicit') && rawSupportText
        ? {
            result: 'passed',
            reason: 'Structured eligibility & experience rules match supporting evidence.',
            evidenceRefs: [oppRef],
          }
        : {
            result: 'unknown',
            reason: 'Eligibility/experience confirmation requires raw source evidence review.',
            evidenceRefs: [oppRef],
          };

  const summaryFinding: EvidenceFinding =
    opp.summary && opp.summary.trim().length >= 30
      ? { result: 'passed', reason: 'Complete opportunity summary present.', evidenceRefs: [oppRef] }
      : { result: 'failed', reason: 'Opportunity summary is too brief or incomplete.', evidenceRefs: [oppRef] };

  let compensationFinding: EvidenceFinding;
  if (isUndisclosedComp && opp.compensationType === 'Unpaid / Academic') {
    compensationFinding = {
      result: 'conflict',
      reason: 'Undisclosed compensation was labeled Unpaid / Academic.',
      evidenceRefs: [oppRef],
    };
  } else if (isUndisclosedComp) {
    compensationFinding = categoryPolicy.optionalCriteria.includes('compensation')
      ? {
          result: 'not_applicable',
          reason: 'Compensation omitted by official source under optional policy.',
          evidenceRefs: [oppRef],
        }
      : {
          result: 'unknown',
          reason: 'Compensation undisclosed on official notice.',
          evidenceRefs: [oppRef],
        };
  } else {
    compensationFinding = {
      result: 'passed',
      reason: `Compensation "${opp.compensation}" (${opp.compensationType}) documented.`,
      evidenceRefs: [oppRef],
    };
  }

  const dupMatch = params.publishedOpportunities.find(
    (p) =>
      p.id !== opp.id &&
      (canonicalizeUrl(p.canonicalUrl || p.officialUrl).canonicalUrl === canonicalUrl ||
        (normalizeOrganizationKey(p.organization) === normalizeOrganizationKey(opp.organization) &&
          computeTokenJaccardSimilarity(normalizeTitleKey(p.title), normalizeTitleKey(opp.title)) >= 0.88))
  );

  const duplicateFinding: EvidenceFinding = dupMatch
    ? {
        result: 'conflict',
        reason: `Potential duplicate with published opportunity "${dupMatch.id}" (${dupMatch.title}).`,
        evidenceRefs: [`opp:${dupMatch.id}`, oppRef],
      }
    : {
        result: 'passed',
        reason: 'No conflicting duplicate among published catalogue listings.',
        evidenceRefs: [oppRef],
      };

  const metadataFinding: EvidenceFinding = VALID_MAUKALOOP_CATEGORIES.has(opp.category)
    ? {
        result: 'passed',
        reason: `Valid category "${opp.category}" and canonical schema integrity confirmed.`,
        evidenceRefs: [oppRef],
      }
    : {
        result: 'failed',
        reason: `Unsupported category "${opp.category}".`,
        evidenceRefs: [oppRef],
      };

  const input: VerificationInput = {
    sourceId,
    externalId,
    revision,
    sourceApproved,
    nowMs,
    maxAgeMs,
    ...(reusableObservation ? { observation: reusableObservation } : {}),
    optionalCriteria: categoryPolicy.optionalCriteria,
    findings: {
      identity: identityFinding,
      source: sourceFinding,
      application_url: appUrlFinding,
      deadline: deadlineFinding,
      eligibility: eligibilityFinding,
      summary: summaryFinding,
      compensation: compensationFinding,
      duplicate: duplicateFinding,
      metadata: metadataFinding,
    },
  };

  return finalizeAssessmentRecord({
    input,
    targetKind: 'opportunity',
    targetId: opp.id,
    canonicalUrl,
    contentHashSha256: raw?.contentHashSha256 || sha256Hex(`${opp.id}|${opp.officialUrl}|${opp.deadline}`),
    evidenceCapturedAt,
    verifiedAt,
    assessedAt: nowIso,
    verificationMode,
    maxAgeMs,
    categoryPolicyNotes: categoryPolicy.policyNotes,
    excerptsByCriterion,
    previousVersion: params.previousAssessment?.version ?? 0,
    assessedByUid: actor.uid,
    assessedByEmail: actor.email,
  });
}

/**
 * Loads existing private evidence assessments using single-doc lookups (`getAll`),
 * requiring ZERO composite Firestore indexes.
 */
export async function loadEvidenceAssessmentsByTargets(
  targets: Array<{ targetKind: 'staging_item' | 'opportunity'; targetId: string }>,
  options: { db?: Firestore | null } = {}
): Promise<Record<string, PersistedVerificationAssessment>> {
  const result: Record<string, PersistedVerificationAssessment> = {};
  if (targets.length === 0) return result;
  const db = options.db === undefined ? getFirebaseAdminFirestore() : options.db;
  if (!db) return result;

  const uniqueDocIds: string[] = [];
  const seen = new Set<string>();
  for (const t of targets) {
    try {
      const docId = buildEvidenceAssessmentDocId(t.targetKind, t.targetId);
      if (!seen.has(docId)) {
        seen.add(docId);
        uniqueDocIds.push(docId);
      }
    } catch {
      // Skip malformed IDs safely
    }
  }
  if (uniqueDocIds.length === 0) return result;

  const col = db.collection(FIRESTORE_EVIDENCE_VERIFICATION_COLLECTION);
  const CHUNK = 100;
  for (let i = 0; i < uniqueDocIds.length; i += CHUNK) {
    const chunk = uniqueDocIds.slice(i, i + CHUNK);
    const refs = chunk.map((id) => col.doc(id));
    const snaps =
      typeof (db as { getAll?: unknown }).getAll === 'function'
        ? await db.getAll(...refs)
        : await Promise.all(refs.map((r) => r.get()));
    for (const snap of snaps) {
      if (snap.exists) {
        const data = snap.data() as PersistedVerificationAssessment;
        if (data && data.targetId) {
          result[data.targetId] = data;
          result[snap.id] = data;
        }
      }
    }
  }
  return result;
}

/**
 * Lists recent private verification assessments using bounded `.limit()` + in-memory sort.
 * Zero composite Firestore index dependencies.
 */
export async function listRecentEvidenceAssessments(options: {
  db?: Firestore | null;
  limit?: number;
} = {}): Promise<PersistedVerificationAssessment[]> {
  const db = options.db === undefined ? getFirebaseAdminFirestore() : options.db;
  if (!db) return [];
  const limit = Math.max(1, Math.min(options.limit ?? 300, 500));
  const snap = await db
    .collection(FIRESTORE_EVIDENCE_VERIFICATION_COLLECTION)
    .limit(limit)
    .get();
  const docs = snap.docs.map((d) => d.data() as PersistedVerificationAssessment);
  docs.sort((a, b) => (b.assessedAt || '').localeCompare(a.assessedAt || ''));
  return docs;
}

async function persistAssessmentsVersioned(params: {
  db: Firestore;
  assessments: PersistedVerificationAssessment[];
  schedulerLease?: WorkerLease;
}): Promise<number> {
  if (params.assessments.length === 0) return 0;
  const col = params.db.collection(FIRESTORE_EVIDENCE_VERIFICATION_COLLECTION);
  let persisted = 0;
  const BATCH_CAP = 200;

  if (params.schedulerLease) {
    const lease = params.schedulerLease;
    for (const item of params.assessments) {
      const written = await params.db.runTransaction(async tx => {
        const ref = col.doc(item.id);
        const prior = await tx.get(ref);
        await assertActiveWorkerLeaseInTransaction(tx, params.db, lease);
        // Do not overwrite a concurrent human assessment or an equal version.
        if (prior.exists && Number(prior.data()?.version) >= item.version) return false;
        const clean = stripUndefined(item);
        tx.set(ref, clean);
        tx.set(ref.collection(EVIDENCE_VERIFICATION_REVISIONS_SUBCOLLECTION).doc(`v${item.version}`), clean);
        return true;
      });
      if (written) persisted++;
    }
    return persisted;
  }

  for (let i = 0; i < params.assessments.length; i += BATCH_CAP) {
    const chunk = params.assessments.slice(i, i + BATCH_CAP);
    const batch = params.db.batch();
    for (const item of chunk) {
      const clean = stripUndefined(item);
      const docRef = col.doc(item.id);
      const revRef = docRef
        .collection(EVIDENCE_VERIFICATION_REVISIONS_SUBCOLLECTION)
        .doc(`v${item.version}`);
      batch.set(docRef, clean);
      batch.set(revRef, clean);
      persisted += 1;
    }
    await batch.commit();
  }
  return persisted;
}

/**
 * Trusted server batch runner for automated offline assessment and optional
 * explicitly-authorized live ATS/portal verification.
 */
export async function runEvidenceAssessmentBatchServer(
  actorInput: VerifiedServerIdentity | null | undefined,
  options: RunEvidenceAssessmentOptions = {}
): Promise<EvidenceAssessmentBatchSummary> {
  const verifyLive = Boolean(options.verifyLive);
  const authorizeLiveVerification = Boolean(options.authorizeLiveVerification);
  const actor = assertAuthorizedVerificationActor(actorInput, {
    verifyLive,
    authorizeLiveVerification,
  });

  return runEvidenceAssessmentForPrincipal(actor, options);
}

/**
 * Narrow scheduler capability: authentication is independent of admin identities.
 * It can persist bounded assessments only, for explicitly planned current records.
 * No moderator decisions, canonical edits, injected fetchers or publication are exposed.
 */
export async function runScheduledEvidenceAssessmentBatchServer(
  authorization: string | null,
  options: { db: Firestore; lease: WorkerLease; nowIso: string; verifyLive: boolean; maxHttpRequests: number;
    stagingRevisions?: Readonly<Record<string, string>>;
    publishedRevisions?: Readonly<Record<string, string>> }
): Promise<EvidenceAssessmentBatchSummary> {
  if (!authorizeScheduler(authorization, process.env.CRON_WORKER_SECRET)) {
    throw new DurableIngestionStoreError('FORBIDDEN', 'Scheduler authentication required.', 403);
  }
  const staging = options.stagingRevisions;
  const published = options.publishedRevisions;
  const ids = Object.keys(staging || published || {});
  if (Boolean(staging) === Boolean(published) || ids.length < 1 || ids.length > 12 ||
      (published && !options.verifyLive)) {
    throw new DurableIngestionStoreError('VALIDATION_ERROR', 'Expected one bounded current-record assessment plan.', 400);
  }
  return runEvidenceAssessmentForPrincipal({ uid: 'cron-worker', email: 'scheduler' }, {
    db: options.db, schedulerLease: options.lease, nowIso: options.nowIso, verifyLive: options.verifyLive,
    authorizeLiveVerification: options.verifyLive, maxHttpRequests: Math.min(30, options.maxHttpRequests),
    maxRecords: ids.length, mode: 'apply', persist: true,
    ...(staging ? { targetKind: 'staging_item' as const, scope: 'pending_review' as const,
      stagingIds: ids, expectedPendingStagingRevisions: staging } :
      { targetKind: 'opportunity' as const, scope: 'opportunities' as const,
        opportunityIds: ids, expectedPublishedOpportunityRevisions: published }),
  });
}

async function runEvidenceAssessmentForPrincipal(
  actor: { uid: string; email?: string | null }, options: RunEvidenceAssessmentOptions
): Promise<EvidenceAssessmentBatchSummary> {
  const verifyLive = Boolean(options.verifyLive);
  const mode: 'dry_run' | 'apply' =
    options.persist === true || options.mode === 'apply' ? 'apply' : 'dry_run';

  const maxRecordsRequested = options.maxRecords ?? EVIDENCE_ASSESSMENT_BATCH_HARD_CAP;
  if (
    !Number.isInteger(maxRecordsRequested) ||
    maxRecordsRequested < 1 ||
    maxRecordsRequested > EVIDENCE_ASSESSMENT_BATCH_HARD_CAP
  ) {
    throw new DurableIngestionStoreError(
      'VALIDATION_ERROR',
      `maxRecords must be an integer between 1 and ${EVIDENCE_ASSESSMENT_BATCH_HARD_CAP}.`,
      400
    );
  }

  const maxHttpRequestsRequested =
    options.maxHttpRequests ?? EVIDENCE_ASSESSMENT_HTTP_BUDGET_DEFAULT;
  if (
    !Number.isInteger(maxHttpRequestsRequested) ||
    maxHttpRequestsRequested < 1 ||
    maxHttpRequestsRequested > EVIDENCE_ASSESSMENT_HTTP_BUDGET_MAX
  ) {
    throw new DurableIngestionStoreError(
      'VALIDATION_ERROR',
      `maxHttpRequests must be an integer between 1 and ${EVIDENCE_ASSESSMENT_HTTP_BUDGET_MAX}.`,
      400
    );
  }

  const requestedIdsCount =
    (options.stagingIds?.length || 0) + (options.opportunityIds?.length || 0);
  if (requestedIdsCount > EVIDENCE_ASSESSMENT_BATCH_HARD_CAP) {
    throw new DurableIngestionStoreError(
      'VALIDATION_ERROR',
      `Requested batch size (${requestedIdsCount}) exceeds the hard safety cap of ${EVIDENCE_ASSESSMENT_BATCH_HARD_CAP} items per run.`,
      400
    );
  }

  const db = options.db === undefined ? getFirebaseAdminFirestore() : options.db;
  if (!db && (!options.preloadedStagingItems && !options.preloadedOpportunities)) {
    throw new DurableIngestionStoreError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      'Authoritative Firestore storage is unavailable.',
      503
    );
  }

  const nowIso = options.nowIso || new Date().toISOString();
  const maxAgeHours =
    options.maxAgeHours && options.maxAgeHours > 0
      ? options.maxAgeHours
      : DEFAULT_EVIDENCE_FRESHNESS_HOURS;
  const maxAgeMs = maxAgeHours * 60 * 60 * 1000;

  // Load authoritative records
  let stagingItems: DurableIngestionStagingItem[] = [];
  if (options.preloadedStagingItems) {
    stagingItems = options.preloadedStagingItems;
  } else if (options.stagingIds && options.stagingIds.length > 0 && db) {
    const loaded = await Promise.all(
      options.stagingIds.map((id) => getStagingItemFromFirestore(id, { db }))
    );
    stagingItems = loaded.filter((x): x is DurableIngestionStagingItem => Boolean(x));
    if (stagingItems.length !== options.stagingIds.length) {
      throw new DurableIngestionStoreError(
        'NOT_FOUND',
        'One or more requested staging items were not found.',
        404
      );
    }
  } else if (db && options.targetKind !== 'opportunity' && options.scope !== 'opportunities') {
    stagingItems = await listStagingItemsFromFirestore({
      db,
      status: options.scope === 'pending_review' ? 'pending_review' : undefined,
      sourceId: options.sourceId,
      limit: maxRecordsRequested,
    });
  }

  if (options.stagingIds && options.stagingIds.length > 0 && options.preloadedStagingItems) {
    const idSet = new Set(options.stagingIds);
    stagingItems = stagingItems.filter((s) => idSet.has(s.id));
  }
  if (options.sourceId) {
    stagingItems = stagingItems.filter((s) => s.sourceId === options.sourceId);
  }
  stagingItems = stagingItems.slice(0, maxRecordsRequested);

  // Optimistic concurrency precondition checks for single-item or targeted updates
  if (stagingItems.length === 1 && (options.expectedUpdatedAt || options.expectedContentHash || options.expectedMaterialChangeHash)) {
    const target = stagingItems[0];
    if (options.expectedUpdatedAt && target.updatedAt !== options.expectedUpdatedAt) {
      throw new DurableIngestionStoreError(
        'CONFLICT',
        `Staging item "${target.id}" was modified (expected updatedAt=${options.expectedUpdatedAt}, actual=${target.updatedAt}). Refresh before re-assessing.`,
        409
      );
    }
    if (options.expectedContentHash && target.contentHashSha256 !== options.expectedContentHash) {
      throw new DurableIngestionStoreError(
        'CONFLICT',
        `Staging item "${target.id}" content hash changed since last read.`,
        409
      );
    }
    if (
      options.expectedMaterialChangeHash !== undefined &&
      (target.materialChangeHash || null) !== (options.expectedMaterialChangeHash || null)
    ) {
      throw new DurableIngestionStoreError(
        'CONFLICT',
        `Staging item "${target.id}" material change hash changed since last read.`,
        409
      );
    }
  }

  let rawRecords: DurableRawRecordDocument[] = options.preloadedRawRecords || [];
  if (!options.preloadedRawRecords && db && stagingItems.length > 0) {
    rawRecords = await getRawRecordsByIdentitiesFromFirestore(
      stagingItems.map((s) => s.ingestionIdentityId),
      { db }
    );
  }
  const rawMap = new Map(rawRecords.map((r) => [r.ingestionIdentityId, r]));

  if (options.expectedPendingStagingRevisions) {
    const expected = options.expectedPendingStagingRevisions;
    if (stagingItems.length !== Object.keys(expected).length || stagingItems.some(item =>
      item.status !== 'pending_review' ||
      expected[item.id] !== computeStagingInputRevision(item, rawMap.get(item.ingestionIdentityId) || null))) {
      throw new DurableIngestionStoreError('CONFLICT', 'A planned pending staging revision changed before evidence assessment. Re-plan the batch.', 409);
    }
  }

  let opportunities: OpportunityRecord[] = options.preloadedOpportunities || [];
  if (!options.preloadedOpportunities && db) {
    const snap = await db.collection('opportunities').limit(400).get();
    opportunities = snap.docs.map((d) => ({ ...(d.data() as OpportunityRecord), id: d.id }));
  }
  if (options.expectedPublishedOpportunityRevisions && db) {
    // Exact reads avoid the general canonical scan's 400-record cap. Re-check
    // status and revision before any HTTP request.
    const exact = await Promise.all(Object.keys(options.expectedPublishedOpportunityRevisions)
      .map(id => db.collection('opportunities').doc(id).get()));
    const exactById = new Map<string, OpportunityRecord>();
    for (const doc of exact) {
      if (!doc.exists) continue;
      const raw = doc.data()!;
      const parsed = readCatalogueRecord(doc.id, raw, { allowDraftStatus: false });
      if (parsed) exactById.set(doc.id, { ...raw, ...parsed, id: doc.id });
    }
    for (const [id, revision] of Object.entries(options.expectedPublishedOpportunityRevisions)) {
      const opp = exactById.get(id);
      if (!opp || opp.status !== 'published' || !opp.primarySourceId ||
          computeOpportunityInputRevision(opp, null) !== revision ||
          !resolveAtsApiEndpoint(opp)) {
        throw new DurableIngestionStoreError('CONFLICT', 'A planned published ATS record changed before evidence assessment. Re-plan the batch.', 409);
      }
    }
    opportunities = [...opportunities.filter(opp => !exactById.has(opp.id)), ...exactById.values()];
  }
  const oppMap = new Map(opportunities.map((o) => [o.id, o]));
  const publishedOpps = opportunities.filter((o) => o.status === 'published');

  let targetOpportunities: OpportunityRecord[] = [];
  if (options.opportunityIds && options.opportunityIds.length > 0) {
    targetOpportunities = options.opportunityIds
      .map((id) => oppMap.get(id))
      .filter((o): o is OpportunityRecord => Boolean(o))
      .slice(0, maxRecordsRequested);
  } else if (options.targetKind === 'opportunity' || options.scope === 'opportunities') {
    targetOpportunities = opportunities
      .filter((o) => o.status === 'pending_review')
      .slice(0, maxRecordsRequested);
  }

  // Fetch exact source IDs only, including canonical targets. No capped
  // registry scan: a large registry must not falsely block a valid source.
  let sources: SourceRegistryRecord[] = options.preloadedSources || [];
  if (!options.preloadedSources && db) {
    const neededSourceIds = Array.from(new Set([
      ...stagingItems.map((item) => item.sourceId),
      ...targetOpportunities.map((opp) => opp.primarySourceId).filter((id): id is string => Boolean(id)),
    ]));
    const fetched = await Promise.all(neededSourceIds.map((sid) => getSourceFromFirestore(sid, { db })));
    sources = fetched.filter((source): source is NonNullable<typeof source> => Boolean(source));
  }
  const sourceMap = new Map(sources.map((source) => [source.id, source]));

  // Load previous assessments for versioning & fresh-observation continuity
  const prevMap: Record<string, PersistedVerificationAssessment> = {};
  if (options.preloadedAssessments) {
    for (const prev of options.preloadedAssessments) {
      prevMap[prev.id] = prev;
      prevMap[prev.targetId] = prev;
    }
  } else if (db) {
    const loadedPrev = await loadEvidenceAssessmentsByTargets(
      [
        ...stagingItems.map((s) => ({ targetKind: 'staging_item' as const, targetId: s.id })),
        ...targetOpportunities.map((o) => ({ targetKind: 'opportunity' as const, targetId: o.id })),
      ],
      { db }
    );
    Object.assign(prevMap, loadedPrev);
  }

  // Shared live-verification context with board grouping & HTTP budget
  const httpCounter = { count: 0 };
  const atsBoardCache = new Map<string, Promise<AtsBoardCacheEntry>>();
  const robotsCache = new Map<string, string | null>();
  const budgetedFetcher = verifyLive
    ? createBudgetedFetcher(options.fetcher, maxHttpRequestsRequested, httpCounter)
    : undefined;

  const stagingAssessments = await runWithConcurrencyCap(
    stagingItems,
    EVIDENCE_ASSESSMENT_CONCURRENCY_CAP,
    async (item): Promise<PersistedVerificationAssessment> => {
      const rawRecord = rawMap.get(item.ingestionIdentityId) || null;
      const sourceRecord = sourceMap.get(item.sourceId) || null;
      const canonicalOpportunity = item.targetOpportunityId
        ? oppMap.get(item.targetOpportunityId) || null
        : null;

      let liveEvaluation: LiveAvailabilityEvaluationResult | null = null;
      if (verifyLive && budgetedFetcher) {
        const sourceGate = assessRegisteredSourceGovernance(
          sourceRecord, item.sourceId, stagingSourceTarget(item), item.sourcePermissionStatus
        );

        if (!sourceGate.allowed) {
          liveEvaluation = blockedSourceObservation(item.sourceId,
            cleanText(item.externalRecordId || item.canonicalUrl || item.ingestionIdentityId),
            item.proposedOpportunity.officialUrl || item.canonicalUrl, nowIso, sourceGate.reasons);
        } else {
          const proxyOpp: OpportunityRecord & { externalRecordId?: string } = {
            id: item.id,
            title: item.proposedOpportunity.title,
            organization: item.proposedOpportunity.organization,
            category: item.proposedOpportunity.category,
            classification: item.proposedOpportunity.classification,
            summary: item.proposedOpportunity.summary,
            location: item.proposedOpportunity.location,
            workMode: item.proposedOpportunity.workMode,
            compensation: item.proposedOpportunity.compensation,
            compensationType: item.proposedOpportunity.compensationType,
            deadline: item.proposedOpportunity.deadline,
            deadlineExactAt: item.proposedOpportunity.deadlineExactAt,
            deadlineType: item.proposedOpportunity.deadlineType,
            availabilityStatus: item.proposedOpportunity.availabilityStatus,
            eligibleStages: item.proposedOpportunity.eligibleStages,
            eligibleDegrees: item.proposedOpportunity.eligibleDegrees,
            eligibleBatches: item.proposedOpportunity.eligibleBatches,
            maxExperienceMonths: item.proposedOpportunity.maxExperienceMonths,
            requiredSkills: item.proposedOpportunity.requiredSkills,
            requiredExam: item.proposedOpportunity.requiredExam,
            officialUrl:
              item.proposedOpportunity.applicationUrl ||
              item.proposedOpportunity.officialUrl ||
              item.canonicalUrl,
            canonicalUrl: item.canonicalUrl,
            applicationUrl: item.proposedOpportunity.applicationUrl,
            externalRecordId: item.externalRecordId || undefined,
            sourceType: item.proposedOpportunity.sourceType,
            sourceName: item.proposedOpportunity.sourceName,
            primarySourceId: item.sourceId,
            lastChecked: nowIso,
            status: 'pending_review',
            verificationStatus: 'needs_review',
            createdBy: 'evidence-assessment',
          };

          const report = await revalidateSingleOpportunityEvidence(proxyOpp, {
            fetcher: sourceGate.atsBoard && sourceRecord
              ? (url, opts) => budgetedFetcher(url, { ...opts, approvedSource: sourceRecord })
              : budgetedFetcher,
            nowIso,
            respectRobotsTxt: true,
            robotsCache,
            groupAtsByBoard: true,
            atsBoardCache,
          });
          liveEvaluation = mapRevalidationReportToLiveObservation({
            report,
            sourceId: item.sourceId,
            externalId: cleanText(
              item.externalRecordId || item.canonicalUrl || item.ingestionIdentityId
            ),
            observedAt: nowIso,
          });
        }
      }

      return assessStagingItemOnServer(
        {
          stagingItem: item,
          rawRecord,
          canonicalOpportunity,
          sourceRecord,
          publishedOpportunities: publishedOpps,
          previousAssessment:
            prevMap[buildEvidenceAssessmentDocId('staging_item', item.id)] ||
            prevMap[item.id] ||
            null,
          liveEvaluation,
          nowIso,
          maxAgeMs,
        },
        { uid: actor.uid, email: actor.email || actor.uid }
      );
    }
  );

  const opportunityAssessments = await runWithConcurrencyCap(
    targetOpportunities,
    EVIDENCE_ASSESSMENT_CONCURRENCY_CAP,
    async (opp): Promise<PersistedVerificationAssessment> => {
      const sourceRecord = opp.primarySourceId ? sourceMap.get(opp.primarySourceId) || null : null;
      let liveEvaluation: LiveAvailabilityEvaluationResult | null = null;
      if (verifyLive && budgetedFetcher) {
        const sourceGate = sourceRecord || opp.primarySourceId
          ? assessRegisteredSourceGovernance(sourceRecord, opp.primarySourceId || sourceRecord!.id, opportunitySourceTarget(opp))
          : null;
        if (sourceGate && !sourceGate.allowed) {
          liveEvaluation = blockedSourceObservation(
            opp.primarySourceId || opp.sourceName || 'catalogue',
            cleanText((opp as OpportunityRecord & { externalRecordId?: string }).externalRecordId || opp.canonicalUrl || opp.officialUrl || opp.id),
            opp.officialUrl, nowIso, sourceGate.reasons
          );
        } else if (sourceGate || opp.sourceType === 'Official source') {
          const report = await revalidateSingleOpportunityEvidence(opp, {
            fetcher: sourceGate?.atsBoard && sourceRecord
              ? (url, opts) => budgetedFetcher(url, { ...opts, approvedSource: sourceRecord })
              : budgetedFetcher,
            nowIso,
            respectRobotsTxt: true,
            robotsCache,
            groupAtsByBoard: true,
            atsBoardCache,
          });
          liveEvaluation = mapRevalidationReportToLiveObservation({
            report,
            sourceId: opp.primarySourceId || opp.sourceName || 'catalogue',
            externalId: cleanText((opp as OpportunityRecord & { externalRecordId?: string }).externalRecordId || opp.canonicalUrl || opp.officialUrl || opp.id),
            observedAt: nowIso,
          });
        }
      }
      return assessOpportunityOnServer(
        {
          opportunity: opp,
          sourceRecord,
          publishedOpportunities: publishedOpps,
          previousAssessment:
            prevMap[buildEvidenceAssessmentDocId('opportunity', opp.id)] ||
            prevMap[opp.id] ||
            null,
          liveEvaluation,
          nowIso,
          maxAgeMs,
        },
        { uid: actor.uid, email: actor.email || actor.uid }
      );
    }
  );

  const assessments = [...stagingAssessments, ...opportunityAssessments];
  let persistedCount = 0;
  if (mode === 'apply' && db && assessments.length > 0) {
    persistedCount = await persistAssessmentsVersioned({ db, assessments, schedulerLease: options.schedulerLease });
  }

  const countsByReadiness: Record<VerificationReadiness, number> = {
    ready_for_human_review: 0,
    needs_evidence: 0,
    blocked: 0,
  };
  for (const a of assessments) {
    countsByReadiness[a.readiness] += 1;
  }

  return {
    schemaVersion: EVIDENCE_VERIFICATION_SCHEMA_VERSION,
    mode,
    verifyLive,
    assessedAt: nowIso,
    totalEvaluated: assessments.length,
    persistedCount,
    httpRequestsExecuted: httpCounter.count,
    httpRequestBudget: verifyLive ? maxHttpRequestsRequested : 0,
    countsByReadiness,
    assessments,
  };
}

export interface VerificationAssessmentSummaryCounts {
  total: number;
  readyForHumanReview: number;
  needsEvidence: number;
  blocked: number;
  fresh: number;
  stale: number;
  capturedOnly: number;
  notVerified: number;
}

export function summarizeEvidenceAssessments(
  assessments: PersistedVerificationAssessment[]
): VerificationAssessmentSummaryCounts {
  const summary: VerificationAssessmentSummaryCounts = {
    total: assessments.length,
    readyForHumanReview: 0,
    needsEvidence: 0,
    blocked: 0,
    fresh: 0,
    stale: 0,
    capturedOnly: 0,
    notVerified: 0,
  };
  for (const a of assessments) {
    if (a.readiness === 'ready_for_human_review') summary.readyForHumanReview += 1;
    else if (a.readiness === 'blocked') summary.blocked += 1;
    else summary.needsEvidence += 1;

    if (a.freshnessStatus === 'fresh') summary.fresh += 1;
    else if (a.freshnessStatus === 'stale') summary.stale += 1;
    else if (a.freshnessStatus === 'captured_only') summary.capturedOnly += 1;
    else summary.notVerified += 1;
  }
  return summary;
}

export function formatEvidenceAssessmentsAsCsv(
  assessments: PersistedVerificationAssessment[]
): string {
  const esc = (val: unknown): string => {
    const s = val === null || val === undefined ? '' : String(val);
    return `"${s.replace(/"/g, '""')}"`;
  };
  const headers = [
    'id',
    'targetKind',
    'targetId',
    'version',
    'sourceId',
    'externalId',
    'readiness',
    'freshnessStatus',
    'observationFresh',
    'verificationMode',
    'evidenceCapturedAt',
    'verifiedAt',
    'assessedAt',
    'optionalCriteriaApplied',
    'blockingConflicts',
    'missingEvidence',
    'evidenceRefs',
    'assessmentSummary',
  ];
  const lines = [headers.join(',')];
  for (const a of assessments) {
    lines.push(
      [
        esc(a.id),
        esc(a.targetKind),
        esc(a.targetId),
        esc(a.version),
        esc(a.sourceId),
        esc(a.externalId),
        esc(a.readiness),
        esc(a.freshnessStatus),
        esc(a.observationFresh),
        esc(a.verificationMode),
        esc(a.evidenceCapturedAt || ''),
        esc(a.verifiedAt || ''),
        esc(a.assessedAt),
        esc(a.optionalCriteriaApplied.join('; ')),
        esc(a.blockingConflicts.join(' | ')),
        esc(a.missingEvidence.join(' | ')),
        esc(a.evidenceRefs.join(' | ')),
        esc(a.assessmentSummary),
      ].join(',')
    );
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
