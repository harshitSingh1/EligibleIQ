/**
 * EligibleIQ — Durable Opportunity Ingestion Orchestrator & Moderation Publication Bridge (Prompt 01B.07B)
 *
 * Implements the end-to-end durable Firestore ingestion lifecycle using the 01B.07A secure
 * external HTTP transport and 01B.06A authoritative publication API:
 *   1. Approved source selection from authoritative Firestore `/sources`
 *   2. Secure external fetch via 01B.07A `secureExternalFetch` + resumable checkpoints
 *   3. Deterministic raw record capture (`/ingestionRawRecords`)
 *   4. Structured extraction (deterministic + optional hardened Gemini assistant)
 *   5. Strict schema & URL validation (malformed extractions quarantined, never promoted)
 *   6. Normalization to 01B.06A catalogue payload shape
 *   7. Duplicate & recurring-cycle detection against authoritative `/opportunities`
 *   8. Data quality evaluation (truthful, non-fabricated verification status)
 *   9. Atomic private `pending_review` moderation staging (`/ingestionStagingItems`)
 *
 * Strict invariants:
 * - NEVER auto-publishes opportunities or writes to `/opportunities` / `/publicOpportunities` during ingestion.
 * - NEVER overwrites published opportunity fields directly from scraped content; material changes
 *   in deadline, compensation, eligibility, or applicationUrl become private review proposals.
 * - Unchanged content creates ZERO duplicate opportunities or moderation staging records.
 * - Bounded batches, source-level error isolation, exponential retry backoff, and checkpoint
 *   advancement ONLY after durable persistence succeeds.
 * - Human publication delegates strictly to `upsertAdminOpportunityServer` (01B.06A).
 */

import { createHash, randomUUID } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import {
  getCanonicalLifecycleStatus,
  hasAdminPermission,
} from '@/lib/admin/admin-engine';
import {
  ACADEMIC_STAGES,
  OPPORTUNITY_CATEGORIES,
  type OpportunityRecord,
} from '@/lib/opportunities-data';
import {
  ALLOWED_COMPENSATION_TYPES,
  ALLOWED_DEADLINE_TYPES,
  ALLOWED_WORK_MODES,
  isSafeMetadataText,
  isSafePublicHttpUrl,
  isValidIsoCalendarDate,
  readCatalogueRecord,
} from '@/lib/catalogue/records';
import {
  CatalogueServiceError,
  upsertAdminOpportunityServer,
} from '@/lib/catalogue/server';
import {
  validateApprovedSourceForFetch,
} from '@/lib/ingestion/source-registry';
import {
  ConnectorSecureFetcherFn,
  ConnectorType,
  RawDiscoveredRecord,
  SourceConnectorConfig,
  SyncCheckpoint,
  globalConnectorRegistry,
} from '@/lib/ingestion/connectors/connector-registry';
import {
  secureExternalFetch,
} from '@/lib/ingestion/secure-external-fetch';
import {
  EXTRACTION_NORMALIZATION_VERSION,
  TAXONOMY_SCHEMA_VERSION,
  canonicalizeEmployerName,
  canonicalizeUrl,
  cleanText,
  normalizeComparisonText,
  normalizeOptionalApplicationFee,
  normalizeOptionalAssessmentDate,
  normalizeOrganizationKey,
  normalizeTitleKey,
} from '@/lib/ingestion/normalization';
import {
  computeWeighted9SignalSimilarity,
} from '@/lib/ingestion/deduplication';
import {
  GEMINI_EXTRACTION_SCHEMA_VERSION,
  executeUnifiedOpportunityExtraction,
} from '@/lib/ingestion/ingestion-pipeline';
import {
  mapAtsRelevanceConfidenceToScore,
  ATS_NOTICE_CAPTURE_MAX_CHARS,
  resolveCapturedAtsWorkMode,
  resolveAtsObservedWorkMode,
} from '@/lib/ingestion/ats-eligibility-and-relevance';
import {
  evaluateOpportunityDataQualityScore,
  verifyOpportunityDeadlineIntelligence,
} from '@/lib/ingestion/verification-engine';
import {
  DurableIngestionCheckpoint,
  DurableIngestionRunRecord,
  DurableIngestionSourceOutcome,
  DurableIngestionStagingItem,
  DurableIngestionStoreError,
  DurableMaterialChangeEntry,
  DurableRawRecordDocument,
  DurableSourceDocument,
  DurableStagedOpportunityPayload,
  FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION,
  FIRESTORE_INGESTION_STAGING_COLLECTION,
  FIRESTORE_SOURCES_COLLECTION,
  computeDeterministicIngestionIdentity,
  computeDeterministicStagingId,
  computeMaterialChangeHash,
  getIngestionCheckpointFromFirestore,
  getSourceFromFirestore,
  getStagingItemFromFirestore,
  listSourcesFromFirestore,
  persistRawAndStagingAtomically,
  saveIngestionCheckpointInFirestore,
  saveIngestionRunInFirestore,
  upsertSourceInFirestore,
} from '@/lib/ingestion/durable-firestore-store';
import { requiresAtsPublicationEvidence, type PersistedVerificationAssessment } from '@/lib/ingestion/evidence-verification';
import { getPlatformSettingsForBackend } from '@/lib/backend/settings/platform-settings-store';

async function syncDurableSourceOutcomeInFirestore(params: {
  db: Firestore;
  source: DurableSourceDocument;
  succeeded: boolean;
  consecutiveFailures: number;
  errorSummary: string | null;
  syncedAtIso: string;
}): Promise<void> {
  const { db, source, succeeded, consecutiveFailures, errorSummary, syncedAtIso } = params;
  const degradeThreshold = 3;
  try {
    if (succeeded) {
      await upsertSourceInFirestore(
        {
          ...source,
          lastSyncAt: syncedAtIso,
          lastSuccessAt: syncedAtIso,
          lastErrorSummary: null,
          consecutiveFailures: 0,
          healthStatus: 'healthy',
          freshnessStatus: 'fresh',
          lifecycleState:
            source.lifecycleState === 'Degraded' ? 'Active' : source.lifecycleState,
          updatedAt: syncedAtIso,
        },
        { db }
      );
      return;
    }

    const shouldDegrade =
      consecutiveFailures >= degradeThreshold && source.lifecycleState === 'Active';
    await upsertSourceInFirestore(
      {
        ...source,
        lastSyncAt: syncedAtIso,
        lastErrorAt: syncedAtIso,
        lastErrorSummary: errorSummary || 'Connector fetch or runtime error',
        consecutiveFailures,
        healthStatus: consecutiveFailures >= degradeThreshold ? 'failing' : 'degraded',
        freshnessStatus: 'stale',
        lifecycleState: shouldDegrade ? 'Degraded' : source.lifecycleState,
        updatedAt: syncedAtIso,
      },
      { db }
    );
  } catch {
    // Best-effort source telemetry update; must not abort sibling sources
  }
}

const HARD_MAX_SOURCES_PER_BATCH = 25;
const HARD_MAX_RECORDS_PER_SOURCE = 100;
const CATALOGUE_DUPLICATE_SCAN_LIMIT = 500;
const DEFAULT_MAX_DAILY_REQUESTS_PER_SOURCE = 60;
const CIRCUIT_BREAKER_FAILURE_THRESHOLD = 5;
const CIRCUIT_BREAKER_COOLDOWN_MS = 6 * 60 * 60_000; // 6 hours
const DANGEROUS_TEXT_RE = /<\s*script\b|javascript\s*:|data\s*:\s*text\/html|on(?:error|load|click)\s*=/i;

/**
 * Policy configuration hook for future auto-publication workflows.
 * Kept strictly disabled (`false`) in C02.03B: all newly ingested records and
 * material/closure changes enter private `ingestionStagingItems` (`pending_review`).
 */
export const INGESTION_AUTO_PUBLISH_POLICY_ENABLED = false as const;

export interface RunDurableIngestionBatchOptions {
  db?: Firestore | null;
  sourceIds?: string[];
  /** Explicit private Greenhouse pending staging IDs, at most 3 per source. */
  targetStagingIds?: string[];
  /** Internal flag used by the bounded, server-planned ATS recovery operation. */
  automaticRecovery?: boolean;
  triggeredBy?: string;
  triggerType?: 'scheduled_worker' | 'manual_admin';
  maxSourcesPerBatch?: number;
  maxRecordsPerSource?: number;
  ignoreBackoff?: boolean;
  enableGeminiAssist?: boolean;
  nowMs?: number;
  /**
   * Maximum bounded in-batch transient retries for network_timeout / 429 / 5xx errors (0..3).
   * Defaults to 2 retries (up to 3 total fetch attempts).
   */
  retryLimit?: number;
  /**
   * Injectable sleep hook for deterministic retry/backoff unit tests.
   */
  retrySleepMsFn?: (ms: number) => Promise<void>;
  /**
   * Injectable jitter hook returning [0, 1) for deterministic tests.
   */
  retryJitterFn?: () => number;
  /**
   * Injectable 01B.07A secure fetcher for deterministic tests.
   * Defaults to `secureExternalFetch`.
   */
  secureFetcher?: ConnectorSecureFetcherFn;
  /**
   * Optional per-source robots.txt override content for deterministic crawler tests.
   */
  robotsTxtBySourceId?: Record<string, string>;
}

function getDbOrThrow(dbOverride?: Firestore | null): Firestore {
  const db = dbOverride === undefined ? getFirebaseAdminFirestore() : dbOverride;
  if (!db) {
    throw new DurableIngestionStoreError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      'Authoritative Firestore ingestion storage is unavailable.',
      503
    );
  }
  return db;
}

type AutomatedConnectorType =
  | 'official_api'
  | 'greenhouse_job_board'
  | 'lever_job_board'
  | 'ashby_job_board'
  | 'rss_atom_feed'
  | 'permitted_web_crawler';

export function resolveConnectorTypeForSource(
  source: DurableSourceDocument
): AutomatedConnectorType | null {
  const ctRaw = source.connectorConfig?.connectorType as string | undefined;
  if (ctRaw) {
    if (ctRaw === 'greenhouse_job_board' || ctRaw === 'greenhouse_job_board_api') {
      return 'greenhouse_job_board';
    }
    if (ctRaw === 'lever_job_board' || ctRaw === 'lever_job_board_api') {
      return 'lever_job_board';
    }
    if (ctRaw === 'ashby_job_board' || ctRaw === 'ashby_job_board_api') {
      return 'ashby_job_board';
    }
    if (
      ctRaw === 'official_api' ||
      ctRaw === 'rss_atom_feed' ||
      ctRaw === 'permitted_web_crawler'
    ) {
      return ctRaw;
    }
    return null;
  }

  // Fallback inference from authoritative ATS API endpoint hostnames
  try {
    const host = new URL(source.sourceEndpointUrl).hostname.toLowerCase();
    if (host === 'boards-api.greenhouse.io') return 'greenhouse_job_board';
    if (host === 'api.lever.co') return 'lever_job_board';
    if (host === 'api.ashbyhq.com') return 'ashby_job_board';
  } catch {
    // ignore URL parse errors
  }

  switch (source.ingestionMethod) {
    case 'official_api':
    case 'authorized_partner_feed':
      return 'official_api';
    case 'rss_atom_feed':
      return 'rss_atom_feed';
    case 'permitted_public_web_crawler':
      return 'permitted_web_crawler';
    default:
      return null;
  }
}

function buildEffectiveConnectorConfig(
  source: DurableSourceDocument,
  connectorType: AutomatedConnectorType,
  robotsOverride?: string
): SourceConnectorConfig {
  const existing = source.connectorConfig;
  const isAtsBoard =
    connectorType === 'greenhouse_job_board' ||
    connectorType === 'lever_job_board' ||
    connectorType === 'ashby_job_board';
  const defaultMaxBytes = isAtsBoard
    ? 4 * 1024 * 1024
    : connectorType === 'permitted_web_crawler'
      ? 512 * 1024
      : 1024 * 1024;
  return {
    id: existing?.id || `cfg-${source.id}`,
    sourceId: source.id,
    connectorType,
    authMode: existing?.authMode || 'none',
    secretEnvVarName: existing?.secretEnvVarName ?? null,
    endpointUrl: existing?.endpointUrl || source.sourceEndpointUrl,
    httpMethod: existing?.httpMethod || 'GET',
    requestHeaders: existing?.requestHeaders,
    paginationConfig: existing?.paginationConfig,
    fieldMapping: existing?.fieldMapping,
    maxRecordsPerRun: existing?.maxRecordsPerRun ?? source.maxRecordsPerRun,
    maxDetailFetchesPerRun: existing?.maxDetailFetchesPerRun,
    crawlPolicy: {
      maxDepth: existing?.crawlPolicy?.maxDepth ?? 1,
      maxResponseBytes: existing?.crawlPolicy?.maxResponseBytes ?? defaultMaxBytes,
      requireRobotsTxt:
        existing?.crawlPolicy?.requireRobotsTxt ?? connectorType === 'permitted_web_crawler',
      robotsTxtOverrideContent: robotsOverride ?? existing?.crawlPolicy?.robotsTxtOverrideContent,
    },
    geminiExtractionEnabled: existing?.geminiExtractionEnabled ?? false,
    isEnabled: existing?.isEnabled ?? true,
  };
}

function mapSourceTypeLabel(source: DurableSourceDocument): OpportunityRecord['sourceType'] {
  if (source.ingestionMethod === 'authorized_partner_feed') {
    return 'Authorized partner source';
  }
  if (
    source.sourceCategory === 'official_government_ministry' ||
    source.sourceCategory === 'official_university_research_institute' ||
    source.sourceCategory === 'official_corporate_foundation_csr' ||
    source.sourceCategory === 'public_rss_structured_feed'
  ) {
    return 'Official source';
  }
  return 'Trusted third-party source';
}

function computeExponentialBackoffMs(consecutiveFailures: number): number {
  const baseMs = 30_000; // 30s
  const maxMs = 60 * 60_000; // 1 hour
  return Math.min(maxMs, baseMs * Math.pow(2, Math.max(0, Math.min(consecutiveFailures - 1, 8))));
}

function computeTransientRetryDelayMs(params: {
  retryIndex: number;
  retryAfterSeconds?: number | null;
  jitterFn?: () => number;
}): number {
  const jitter = Math.max(0, Math.min(0.9999, (params.jitterFn ?? Math.random)()));
  if (typeof params.retryAfterSeconds === 'number' && params.retryAfterSeconds > 0) {
    // Respect server Retry-After bounded inside a single request window
    const clamped = Math.min(5_000, Math.max(100, params.retryAfterSeconds * 1000));
    return Math.round(clamped * (0.75 + jitter * 0.25));
  }
  const baseMs = 400;
  const maxDelayMs = 4_000;
  const ceiling = Math.min(maxDelayMs, baseMs * Math.pow(2, Math.max(0, params.retryIndex)));
  return Math.max(50, Math.round(jitter * ceiling));
}

function isRetryableErrorClassification(code: string | null | undefined): boolean {
  return (
    code === 'network_timeout' ||
    code === 'http_429_rate_limited' ||
    code === 'http_5xx_upstream_error'
  );
}

function normalizeCandidateToStagedPayload(params: {
  source: DurableSourceDocument;
  raw: RawDiscoveredRecord;
  candidate: {
    title: string;
    organization: string;
    category: OpportunityRecord['category'];
    summary: string;
    location: string;
    workMode: OpportunityRecord['workMode'];
    compensation: string;
    compensationType: OpportunityRecord['compensationType'];
    deadline: string;
    deadlineExactAt?: string;
    deadlineType: OpportunityRecord['deadlineType'];
    availabilityStatus?: OpportunityRecord['availabilityStatus'];
    enrichmentStatus?: 'complete' | 'incomplete_title_summary_only';
    eligibleStages: OpportunityRecord['eligibleStages'];
    eligibleDegrees: string[];
    eligibleBatches: number[];
    minExperienceMonths?: number;
    maxExperienceMonths: number | null;
    experienceRequirementStatus?: OpportunityRecord['experienceRequirementStatus'];
    unknownEligibilityFields?: string[];
    requiredSkills: string[];
    requiredExam: string;
    officialDetailUrl: string;
    officialApplicationUrl: string;
    canonicalUrl: string;
    assessmentDate?: string;
    applicationFee?: string;
  };
  eligibilitySummary: string;
  preserveEmptyEligibility?: boolean;
}): DurableStagedOpportunityPayload {
  const { source, raw, candidate, preserveEmptyEligibility } = params;
  const officialUrl = cleanText(candidate.officialDetailUrl || raw.sourceUrl || source.officialWebsiteUrl);
  const applicationUrl = cleanText(candidate.officialApplicationUrl || raw.rawApplicationUrl || '');
  const canonicalUrl = cleanText(candidate.canonicalUrl || raw.canonicalUrl || '');

  const normalizedStages = candidate.eligibleStages.filter((s) =>
    ACADEMIC_STAGES.includes(s)
  );
  const stagesMarkedUnknown = (candidate.unknownEligibilityFields || []).some(
    (f) => f.toLowerCase() === 'stages' || f.toLowerCase() === 'eligiblestages'
  );
  const effectiveStages: OpportunityRecord['eligibleStages'] =
    normalizedStages.length > 0
      ? normalizedStages
      : preserveEmptyEligibility || stagesMarkedUnknown || candidate.experienceRequirementStatus === 'unknown'
        ? []
        : [];

  const effectiveBatches = (candidate.eligibleBatches || []).filter(
    (y) => Number.isInteger(y) && y >= 2015 && y <= 2040
  );

  const normalizedMaxExp =
    candidate.maxExperienceMonths === null || candidate.maxExperienceMonths === undefined
      ? null
      : Number.isInteger(candidate.maxExperienceMonths) &&
          candidate.maxExperienceMonths >= 0 &&
          candidate.maxExperienceMonths <= 120
        ? candidate.maxExperienceMonths
        : null;

  const normalizedMinExp =
    typeof candidate.minExperienceMonths === 'number' &&
    Number.isInteger(candidate.minExperienceMonths) &&
    candidate.minExperienceMonths >= 0 &&
    candidate.minExperienceMonths <= 120
      ? candidate.minExperienceMonths
      : undefined;

  const experienceRequirementStatus: OpportunityRecord['experienceRequirementStatus'] =
    candidate.experienceRequirementStatus ??
    (normalizedMaxExp === null && normalizedMinExp === undefined
      ? 'unknown'
      : normalizedMaxExp === 0 && (normalizedMinExp ?? 0) === 0
        ? 'zero_experience_explicit'
        : 'explicit_range');

  const unknownFieldsSet = new Set<string>(
    (candidate.unknownEligibilityFields || []).map((f) => f.trim().toLowerCase()).filter(Boolean)
  );
  if (experienceRequirementStatus === 'unknown') unknownFieldsSet.add('experience');
  if (effectiveStages.length === 0) unknownFieldsSet.add('stages');
  if ((candidate.eligibleDegrees || []).length === 0) unknownFieldsSet.add('degrees');
  if (effectiveBatches.length === 0) unknownFieldsSet.add('batches');

  const canonicalOrg = canonicalizeEmployerName(candidate.organization || source.name)
    .displayName.slice(0, 120);
  const rawOrCandDeadline = cleanText(candidate.deadline || raw.rawDeadlineText);
  const isUnspecifiedText =
    !rawOrCandDeadline ||
    /^(?:unspecified|deadline\s+unspecified|tba|tbd|not\s+(?:stated|specified|disclosed))$/i.test(
      rawOrCandDeadline
    );
  const effectiveDeadline = (isUnspecifiedText ? 'Unspecified' : rawOrCandDeadline).slice(0, 40);
  const effectiveDeadlineType: OpportunityRecord['deadlineType'] = ALLOWED_DEADLINE_TYPES.includes(
    candidate.deadlineType
  )
    ? candidate.deadlineType
    : isUnspecifiedText
      ? 'Deadline unspecified'
      : 'Unknown availability';
  const effectiveAvailabilityStatus: OpportunityRecord['availabilityStatus'] =
    candidate.availabilityStatus ??
    (effectiveDeadline && /^\d{4}-\d{2}-\d{2}$/.test(effectiveDeadline)
      ? candidate.deadlineExactAt
        ? 'exact_official_closing_timestamp'
        : 'official_fixed_deadline'
      : effectiveDeadlineType === 'Rolling applications'
        ? 'explicit_rolling'
        : 'open_deadline_unspecified');
  const effectiveEnrichmentStatus =
    candidate.enrichmentStatus ?? raw.enrichmentStatus ?? 'complete';
  const resolvedCategory = OPPORTUNITY_CATEGORIES.includes(candidate.category)
    ? candidate.category
    : source.opportunityCategoriesSupported[0] || 'Fellowships';
  const resolvedCompText = cleanText(
    candidate.compensation || raw.rawCompensationText || 'Not specified'
  ).slice(0, 100);
  const compLooksUndisclosed =
    !resolvedCompText ||
    /^(?:not\s+(?:stated|disclosed|specified|mentioned)|unspecified|undisclosed|tba|tbd)/i.test(
      resolvedCompText
    );
  const defaultNonUnpaidCompType: OpportunityRecord['compensationType'] =
    resolvedCategory === 'Scholarships' || resolvedCategory === 'Fellowships'
      ? 'Grant / Scholarship'
      : resolvedCategory === 'Hackathons' || resolvedCategory === 'Competitions'
        ? 'Prize Pool'
        : resolvedCategory === 'Internships' || resolvedCategory === 'Apprenticeships'
          ? 'Stipend'
          : 'Salary';
  const resolvedCompType: OpportunityRecord['compensationType'] =
    compLooksUndisclosed && candidate.compensationType === 'Unpaid / Academic'
      ? defaultNonUnpaidCompType
      : ALLOWED_COMPENSATION_TYPES.includes(candidate.compensationType)
        ? candidate.compensationType
        : defaultNonUnpaidCompType;

  return {
    title: cleanText(candidate.title).slice(0, 160),
    organization: canonicalOrg,
    canonicalOrganization: canonicalOrg,
    category: resolvedCategory,
    classification: OPPORTUNITY_CATEGORIES.includes(candidate.category)
      ? candidate.category
      : 'Fellowship',
    summary: cleanText(candidate.summary || raw.rawDescription || raw.rawTitle).slice(0, 600),
    location: cleanText(candidate.location || source.countryOrRegionScope || 'India').slice(0, 80),
    workMode: ALLOWED_WORK_MODES.includes(candidate.workMode) ? candidate.workMode : 'Hybrid',
    compensation: resolvedCompText,
    compensationType: resolvedCompType,
    deadline: effectiveDeadline,
    ...(candidate.deadlineExactAt ? { deadlineExactAt: candidate.deadlineExactAt } : {}),
    deadlineType: effectiveDeadlineType,
    availabilityStatus: effectiveAvailabilityStatus,
    enrichmentStatus: effectiveEnrichmentStatus,
    eligibleStages: effectiveStages,
    eligibleDegrees: (candidate.eligibleDegrees || [])
      .map((d) => cleanText(d).slice(0, 60))
      .filter(Boolean)
      .slice(0, 10),
    eligibleBatches: effectiveBatches.slice(0, 10),
    ...(normalizedMinExp !== undefined ? { minExperienceMonths: normalizedMinExp } : {}),
    maxExperienceMonths: normalizedMaxExp,
    experienceRequirementStatus,
    ...(unknownFieldsSet.size > 0
      ? { unknownEligibilityFields: Array.from(unknownFieldsSet) }
      : {}),
    requiredSkills: (candidate.requiredSkills || [])
      .map((s) => cleanText(s).slice(0, 50))
      .filter(Boolean)
      .slice(0, 15),
    requiredExam: cleanText(candidate.requiredExam || 'None').slice(0, 40) || 'None',
    officialUrl,
    ...(applicationUrl ? { applicationUrl } : {}),
    ...(canonicalUrl ? { canonicalUrl } : {}),
    sourceType: mapSourceTypeLabel(source),
    sourceName: cleanText(source.name).slice(0, 100),
    eligibilitySummary: cleanText(params.eligibilitySummary || raw.rawEligibilityText || '').slice(0, 500),
    ...(normalizeOptionalAssessmentDate(candidate.assessmentDate ?? raw.rawAssessmentDate)
      .assessmentDate
      ? {
          assessmentDate: normalizeOptionalAssessmentDate(
            candidate.assessmentDate ?? raw.rawAssessmentDate
          ).assessmentDate,
        }
      : {}),
    ...(normalizeOptionalApplicationFee(candidate.applicationFee ?? raw.rawApplicationFeeText)
      .applicationFee
      ? {
          applicationFee: normalizeOptionalApplicationFee(
            candidate.applicationFee ?? raw.rawApplicationFeeText
          ).applicationFee,
        }
      : {}),
  };
}

/**
 * Strict schema validation gate for extracted & normalized opportunity candidates.
 * Rejects missing required fields, malformed/unsafe URLs, and script payloads.
 */
export function validateStagedOpportunityPayload(
  payload: DurableStagedOpportunityPayload,
  source: DurableSourceDocument,
  raw?: Pick<
    RawDiscoveredRecord,
    'rawTitle' | 'rawDescription' | 'sourceUrl' | 'rawApplicationUrl' | 'rawApplicationFeeText'
  >
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!payload.title || payload.title.length < 3 || payload.title.length > 160) {
    errors.push('Extracted title must be between 3 and 160 characters.');
  }
  if (!payload.organization || payload.organization.length < 2 || payload.organization.length > 120) {
    errors.push('Extracted organization must be between 2 and 120 characters.');
  }
  if (!payload.summary || payload.summary.length < 10 || payload.summary.length > 600) {
    errors.push('Extracted summary must be between 10 and 600 characters.');
  }
  if (!OPPORTUNITY_CATEGORIES.includes(payload.category)) {
    errors.push(`Unsupported opportunity category "${String(payload.category)}".`);
  }
  if (!ALLOWED_WORK_MODES.includes(payload.workMode)) {
    errors.push(`Invalid workMode "${String(payload.workMode)}".`);
  }
  if (!ALLOWED_COMPENSATION_TYPES.includes(payload.compensationType)) {
    errors.push(`Invalid compensationType "${String(payload.compensationType)}".`);
  }
  if (!ALLOWED_DEADLINE_TYPES.includes(payload.deadlineType)) {
    errors.push(`Invalid deadlineType "${String(payload.deadlineType)}".`);
  }
  if (!payload.officialUrl || !isSafePublicHttpUrl(payload.officialUrl)) {
    errors.push(`Extracted officialUrl "${payload.officialUrl}" failed public http(s) URL safety check.`);
  }
  if (payload.applicationUrl && !isSafePublicHttpUrl(payload.applicationUrl)) {
    errors.push(`Extracted applicationUrl "${payload.applicationUrl}" failed public http(s) URL safety check.`);
  }
  if (payload.canonicalUrl && !isSafePublicHttpUrl(payload.canonicalUrl)) {
    errors.push(`Extracted canonicalUrl "${payload.canonicalUrl}" failed public http(s) URL safety check.`);
  }
  if (raw?.sourceUrl && !isSafePublicHttpUrl(raw.sourceUrl)) {
    errors.push(`Raw sourceUrl "${raw.sourceUrl}" failed public http(s) URL safety check.`);
  }
  if (raw?.rawApplicationUrl && !isSafePublicHttpUrl(raw.rawApplicationUrl)) {
    errors.push(`Raw applicationUrl "${raw.rawApplicationUrl}" failed public http(s) URL safety check.`);
  }

  // Enforce source allowedDomains on extracted officialUrl when allowedDomains is configured
  if (payload.officialUrl && isSafePublicHttpUrl(payload.officialUrl) && source.allowedDomains.length > 0) {
    try {
      const host = new URL(payload.officialUrl).hostname.toLowerCase().replace(/^www\./, '');
      const allowed = source.allowedDomains.map((d) => d.toLowerCase().replace(/^www\./, ''));
      const inScope = allowed.some((d) => host === d || host.endsWith(`.${d}`));
      if (!inScope) {
        errors.push(
          `Extracted officialUrl host "${host}" is outside source allowedDomains (${allowed.join(', ')}).`
        );
      }
    } catch {
      errors.push('Extracted officialUrl could not be parsed.');
    }
  }

  if (payload.assessmentDate !== undefined && !isValidIsoCalendarDate(payload.assessmentDate)) {
    errors.push(`Extracted assessmentDate "${payload.assessmentDate}" is not a valid YYYY-MM-DD calendar date.`);
  }
  if (payload.applicationFee !== undefined && !isSafeMetadataText(payload.applicationFee, 160)) {
    errors.push('Extracted applicationFee exceeds maximum length or contains unsafe characters.');
  }

  const textFieldsToScan = [
    payload.title,
    payload.organization,
    payload.summary,
    payload.compensation,
    payload.deadline,
    payload.applicationFee || '',
    payload.eligibilitySummary,
    raw?.rawTitle || '',
    raw?.rawDescription || '',
    raw?.rawApplicationFeeText || '',
  ];
  if (textFieldsToScan.some((text) => DANGEROUS_TEXT_RE.test(text))) {
    errors.push('Extracted payload contains prohibited script or HTML event-handler content.');
  }

  return { valid: errors.length === 0, errors };
}

function normalizeEligibilitySignature(params: {
  eligibleStages: string[];
  eligibleDegrees: string[];
  eligibleBatches: number[];
}): string {
  const stages = [...params.eligibleStages].map((s) => s.trim().toLowerCase()).sort().join(',');
  const degrees = [...params.eligibleDegrees].map((d) => d.trim().toLowerCase()).sort().join(',');
  const batches = [...params.eligibleBatches].sort((a, b) => a - b).join(',');
  return `stages:[${stages}]|degrees:[${degrees}]|batches:[${batches}]`;
}

/**
 * Computes material changes between an existing catalogue opportunity and an incoming
 * normalized proposal across deadline, compensation, eligibility, and application URL.
 */
export function detectMaterialProposalChanges(
  existing: OpportunityRecord,
  proposed: DurableStagedOpportunityPayload
): DurableMaterialChangeEntry[] {
  const changes: DurableMaterialChangeEntry[] = [];

  const normStr = (val?: string | null) => normalizeComparisonText(val || '');
  const isUnstatedDeadline = (val?: string | null) => {
    const n = normStr(val);
    return (
      !n ||
      n === 'tba' ||
      n === 'unspecified' ||
      n === 'deadline unspecified' ||
      n === 'rolling applications' ||
      n === 'rolling'
    );
  };

  // 1. Deadline (ignore superficial formatting noise and identical rolling/TBA variants)
  if (
    proposed.deadline &&
    normStr(proposed.deadline) !== 'tba' &&
    normStr(proposed.deadline) !== normStr(existing.deadline) &&
    !(isUnstatedDeadline(proposed.deadline) && isUnstatedDeadline(existing.deadline))
  ) {
    changes.push({
      field: 'deadline',
      previousValue: existing.deadline,
      proposedValue: proposed.deadline,
      severity: 'critical',
    });
  }

  // 2. Compensation (normalized whitespace/punctuation/HTML tolerance)
  if (
    proposed.compensation &&
    normStr(proposed.compensation) !== 'not specified' &&
    normStr(proposed.compensation) !== normStr(existing.compensation)
  ) {
    changes.push({
      field: 'compensation',
      previousValue: existing.compensation,
      proposedValue: proposed.compensation,
      severity: 'high',
    });
  }

  // 3. Eligibility (stages / degrees / batches with normalized tokens)
  const existingEligSig = normalizeEligibilitySignature({
    eligibleStages: existing.eligibleStages || [],
    eligibleDegrees: existing.eligibleDegrees || [],
    eligibleBatches: existing.eligibleBatches || [],
  });
  const proposedEligSig = normalizeEligibilitySignature({
    eligibleStages: proposed.eligibleStages || [],
    eligibleDegrees: proposed.eligibleDegrees || [],
    eligibleBatches: proposed.eligibleBatches || [],
  });
  if (existingEligSig !== proposedEligSig) {
    changes.push({
      field: 'eligibility',
      previousValue: existingEligSig,
      proposedValue: proposedEligSig,
      severity: 'high',
    });
  }

  // 4. Experience range changes. Losing a previously recorded requirement also
  // warrants human review; unknown must never be interpreted as zero experience.
  // Normalize legacy maxExperienceMonths=0 to avoid superficial false changes.
  const buildExpSignature = (rec: {
    minExperienceMonths?: number;
    maxExperienceMonths?: number | null;
    experienceRequirementStatus?: string;
  }) => {
    const effMax = rec.maxExperienceMonths ?? null;
    const effMin =
      rec.minExperienceMonths ??
      (effMax === 0 || rec.experienceRequirementStatus === 'zero_experience_explicit' ? 0 : null);
    const effStatus =
      rec.experienceRequirementStatus ||
      (effMax === 0 ? 'zero_experience_explicit' : effMax !== null ? 'explicit_range' : 'unknown');
    return {
      sig: `min:${effMin ?? 'null'}|max:${effMax ?? 'null'}|status:${effStatus}`,
      isKnown: effStatus !== 'unknown' || effMax !== null || effMin !== null,
    };
  };
  const existingExp = buildExpSignature(existing);
  const proposedExp = buildExpSignature(proposed);
  if (
    existingExp.sig !== proposedExp.sig &&
    (proposedExp.isKnown || existingExp.isKnown)
  ) {
    changes.push({
      field: 'experience',
      previousValue: existingExp.sig,
      proposedValue: proposedExp.sig,
      severity: 'high',
    });
  }

  // 5. Location & WorkMode (normalized comparison to ignore punctuation/HTML noise)
  if (
    proposed.location &&
    normStr(proposed.location) &&
    normStr(existing.location) &&
    normStr(proposed.location) !== normStr(existing.location)
  ) {
    changes.push({
      field: 'location',
      previousValue: existing.location,
      proposedValue: proposed.location,
      severity: 'medium',
    });
  }
  if (
    proposed.workMode &&
    existing.workMode &&
    normStr(proposed.workMode) !== normStr(existing.workMode)
  ) {
    changes.push({
      field: 'workMode',
      previousValue: existing.workMode,
      proposedValue: proposed.workMode,
      severity: 'medium',
    });
  }

  // 6. Category
  if (
    proposed.category &&
    existing.category &&
    normStr(proposed.category) !== normStr(existing.category)
  ) {
    changes.push({
      field: 'category',
      previousValue: existing.category,
      proposedValue: proposed.category,
      severity: 'medium',
    });
  }

  // 7. Application URL (canonicalized, tracking params stripped)
  const existingAppUrl = canonicalizeUrl(existing.applicationUrl || existing.officialUrl).canonicalUrl;
  const proposedAppUrl = canonicalizeUrl(proposed.applicationUrl || proposed.officialUrl).canonicalUrl;
  if (proposedAppUrl && existingAppUrl && proposedAppUrl !== existingAppUrl) {
    changes.push({
      field: 'applicationUrl',
      previousValue: existing.applicationUrl || existing.officialUrl,
      proposedValue: proposed.applicationUrl || proposed.officialUrl,
      severity: 'critical',
    });
  }

  // 8. Optional Assessment Date & Application Fee
  if (
    proposed.assessmentDate &&
    normStr(proposed.assessmentDate) !== normStr(existing.assessmentDate)
  ) {
    changes.push({
      field: 'assessmentDate',
      previousValue: existing.assessmentDate || 'Not specified',
      proposedValue: proposed.assessmentDate,
      severity: 'high',
    });
  }
  if (
    proposed.applicationFee &&
    normStr(proposed.applicationFee) !== normStr(existing.applicationFee)
  ) {
    changes.push({
      field: 'applicationFee',
      previousValue: existing.applicationFee || 'Not specified',
      proposedValue: proposed.applicationFee,
      severity: 'medium',
    });
  }

  return changes;
}

function extractCycleYear(text: string): number | null {
  const match = text.match(/\b(202[4-9]|203\d)\b/);
  return match ? Number(match[1]) : null;
}

export interface ExtractedAtsPostingKey {
  provider: 'greenhouse' | 'lever' | 'ashby';
  board: string | null;
  postingId: string;
  normalizedKey: string;
}

/**
 * Extracts a stable primary key `(provider, postingId)` from either an ingestion
 * `externalRecordId` (`greenhouse:stripe:7644300`, `lever:hevodata:{uuid}`, `ashby:sarvam:{uuid}`)
 * OR from official employer/ATS URLs (`?gh_jid=7644300`, `/jobs/7644300`, `job.7664971`,
 * `jobs.lever.co/{site}/{uuid}`, `jobs.ashbyhq.com/{board}/{uuid}`).
 *
 * Enables deterministic deduplication across repeated runs, career-site URL changes,
 * multiple source records for the same board, and manual imports vs ATS ingestion.
 */
export function extractAtsPostingKeyFromUrlsOrExternalId(params: {
  externalRecordId?: string | null;
  urls?: Array<string | null | undefined>;
}): ExtractedAtsPostingKey | null {
  const extRaw = cleanText(params.externalRecordId || '');
  const extMatch = extRaw.match(/^(greenhouse|lever|ashby):([^:]+):(.+)$/i);
  if (extMatch) {
    const provider = extMatch[1].toLowerCase() as 'greenhouse' | 'lever' | 'ashby';
    const board = extMatch[2].trim().toLowerCase();
    const postingId = extMatch[3].trim().toLowerCase();
    if (postingId) {
      return {
        provider,
        board,
        postingId,
        normalizedKey: `${provider}:${postingId}`,
      };
    }
  }

  for (const rawUrl of params.urls || []) {
    const cleaned = cleanText(rawUrl || '');
    if (!cleaned) continue;
    try {
      const parsed = new URL(cleaned);
      const host = parsed.hostname.toLowerCase();
      const pathname = parsed.pathname;

      // 1. Greenhouse: `?gh_jid=123456`, `boards.greenhouse.io/{board}/jobs/{id}`, `job-boards.greenhouse.io/{board}/jobs/{id}`,
      //    `stripe.com/jobs/listing/.../7644300`, `rubrik.com/.../job.7664971`, `celonis.com/.../jobs/123456`
      const ghJid = parsed.searchParams.get('gh_jid');
      if (ghJid && /^[0-9]{5,20}$/.test(ghJid.trim())) {
        return {
          provider: 'greenhouse',
          board: null,
          postingId: ghJid.trim(),
          normalizedKey: `greenhouse:${ghJid.trim()}`,
        };
      }
      if (
        host === 'boards.greenhouse.io' ||
        host === 'job-boards.greenhouse.io' ||
        host === 'boards-api.greenhouse.io'
      ) {
        const ghPath =
          pathname.match(/^\/(?:v1\/boards\/)?([a-z0-9._-]+)\/jobs\/([0-9]{5,20})/i) ||
          pathname.match(/\/jobs\/([0-9]{5,20})/i);
        if (ghPath) {
          const board = ghPath.length >= 3 ? ghPath[1].toLowerCase() : null;
          const postingId = ghPath.length >= 3 ? ghPath[2] : ghPath[1];
          return {
            provider: 'greenhouse',
            board,
            postingId,
            normalizedKey: `greenhouse:${postingId}`,
          };
        }
      }
      const customGhJobDot = pathname.match(/\/job\.([0-9]{6,20})(?:\/|$)/i);
      if (customGhJobDot) {
        return {
          provider: 'greenhouse',
          board: null,
          postingId: customGhJobDot[1],
          normalizedKey: `greenhouse:${customGhJobDot[1]}`,
        };
      }
      const customGhListingId = pathname.match(/\/jobs\/(?:listing\/[^/]+\/)?([0-9]{6,20})(?:\/|$)/i);
      if (customGhListingId) {
        return {
          provider: 'greenhouse',
          board: null,
          postingId: customGhListingId[1],
          normalizedKey: `greenhouse:${customGhListingId[1]}`,
        };
      }

      // 2. Lever: `jobs.lever.co/{site}/{id}` or `api.lever.co/v0/postings/{site}/{id}`
      if (host === 'jobs.lever.co' || host === 'api.lever.co') {
        const leverMatch =
          pathname.match(/^\/v0\/postings\/([a-z0-9._-]+)\/([a-z0-9_-]{6,64})/i) ||
          pathname.match(/^\/([a-z0-9._-]+)\/([a-z0-9_-]{6,64})/i);
        if (leverMatch) {
          const board = leverMatch[1].toLowerCase();
          const postingId = leverMatch[2].toLowerCase();
          return {
            provider: 'lever',
            board,
            postingId,
            normalizedKey: `lever:${postingId}`,
          };
        }
      }

      // 3. Ashby: `jobs.ashbyhq.com/{board}/{id}`
      if (host === 'jobs.ashbyhq.com') {
        const ashbyMatch = pathname.match(/^\/([a-z0-9._-]+)\/([a-z0-9_-]{6,64})/i);
        if (ashbyMatch) {
          const board = ashbyMatch[1].toLowerCase();
          const postingId = ashbyMatch[2].toLowerCase();
          return {
            provider: 'ashby',
            board,
            postingId,
            normalizedKey: `ashby:${postingId}`,
          };
        }
      }
    } catch {
      // ignore malformed URL
    }
  }

  return null;
}

export function findMatchingExistingOpportunity(params: {
  existingOpportunities: OpportunityRecord[];
  proposed: DurableStagedOpportunityPayload;
  ingestionIdentityId: string;
  externalRecordId?: string | null;
}): {
  matched: OpportunityRecord | null;
  matchType: 'none' | 'exact_canonical_url' | 'exact_identity' | 'high_similarity_match';
  similarityScore: number;
} {
  const { existingOpportunities, proposed, ingestionIdentityId, externalRecordId } = params;
  const proposedCanon = canonicalizeUrl(proposed.canonicalUrl || proposed.officialUrl).canonicalUrl;
  const proposedAppCanon = proposed.applicationUrl
    ? canonicalizeUrl(proposed.applicationUrl).canonicalUrl
    : '';
  const proposedYear = extractCycleYear(`${proposed.title} ${proposed.deadline}`);
  const proposedAtsKey = extractAtsPostingKeyFromUrlsOrExternalId({
    externalRecordId,
    urls: [proposed.applicationUrl, proposed.officialUrl, proposed.canonicalUrl],
  });

  // 1. Primary key `(provider, externalPostingId)`, ingestionIdentityId, or canonical URL match
  for (const opp of existingOpportunities) {
    const oppYear = extractCycleYear(`${opp.title} ${opp.deadline}`);
    const isDifferentCycle =
      proposedYear !== null && oppYear !== null && proposedYear !== oppYear;
    if (isDifferentCycle) continue;

    const oppExtId = (opp as unknown as Record<string, unknown>).externalRecordId;
    const oppAtsKey = extractAtsPostingKeyFromUrlsOrExternalId({
      externalRecordId: typeof oppExtId === 'string' ? oppExtId : null,
      urls: [opp.applicationUrl, opp.officialUrl, opp.canonicalUrl],
    });

    if (
      proposedAtsKey &&
      oppAtsKey &&
      proposedAtsKey.provider === oppAtsKey.provider &&
      proposedAtsKey.postingId === oppAtsKey.postingId
    ) {
      return { matched: opp, matchType: 'exact_identity', similarityScore: 100 };
    }

    const existingIdentity = (opp as unknown as Record<string, unknown>).ingestionIdentityId;
    if (typeof existingIdentity === 'string' && existingIdentity === ingestionIdentityId) {
      return { matched: opp, matchType: 'exact_identity', similarityScore: 100 };
    }

    const oppCanon = canonicalizeUrl(opp.canonicalUrl || opp.officialUrl).canonicalUrl;
    const oppAppCanon = opp.applicationUrl
      ? canonicalizeUrl(opp.applicationUrl).canonicalUrl
      : '';
    if (
      (proposedCanon && oppCanon && proposedCanon === oppCanon) ||
      (proposedAppCanon && oppAppCanon && proposedAppCanon === oppAppCanon) ||
      (proposedAppCanon && oppCanon && proposedAppCanon === oppCanon) ||
      (proposedCanon && oppAppCanon && proposedCanon === oppAppCanon)
    ) {
      return { matched: opp, matchType: 'exact_canonical_url', similarityScore: 100 };
    }
  }

  // 2. Weighted 9-signal similarity match (NEVER merge two postings with distinct external ATS IDs!)
  let bestMatch: OpportunityRecord | null = null;
  let bestScore = 0;

  for (const opp of existingOpportunities) {
    const oppYear = extractCycleYear(`${opp.title} ${opp.deadline}`);
    if (proposedYear !== null && oppYear !== null && proposedYear !== oppYear) {
      continue;
    }

    const oppExtId = (opp as unknown as Record<string, unknown>).externalRecordId;
    const oppAtsKey = extractAtsPostingKeyFromUrlsOrExternalId({
      externalRecordId: typeof oppExtId === 'string' ? oppExtId : null,
      urls: [opp.applicationUrl, opp.officialUrl, opp.canonicalUrl],
    });

    // Hard safeguard: two postings from the same ATS with DIFFERENT posting IDs are
    // distinct openings and must NEVER be falsely merged on similar titles!
    if (
      proposedAtsKey &&
      oppAtsKey &&
      proposedAtsKey.provider === oppAtsKey.provider &&
      proposedAtsKey.postingId !== oppAtsKey.postingId
    ) {
      continue;
    }

    const sim = computeWeighted9SignalSimilarity(
      {
        title: proposed.title,
        normalizedTitleKey: normalizeTitleKey(proposed.title),
        organization: proposed.organization,
        normalizedOrgKey: normalizeOrganizationKey(proposed.organization),
        category: proposed.category,
        location: proposed.location,
        eligibleStages: proposed.eligibleStages,
        eligibleBatches: proposed.eligibleBatches,
        officialApplicationUrl: proposed.applicationUrl || proposed.officialUrl,
        officialDetailUrl: proposed.officialUrl,
        canonicalUrl: proposedCanon || proposed.officialUrl,
        deadline: proposed.deadline,
        summary: proposed.summary,
      },
      opp
    );

    // Require high confidence AND same normalized organization when falling back to similarity
    const sameOrg =
      normalizeOrganizationKey(proposed.organization) ===
      normalizeOrganizationKey(opp.organization);
    const minSimilarityThreshold = proposedAtsKey ? 85 : 75;
    if (sameOrg && sim.totalScore >= minSimilarityThreshold && sim.totalScore > bestScore) {
      bestScore = sim.totalScore;
      bestMatch = opp;
    }
  }

  if (bestMatch) {
    return {
      matched: bestMatch,
      matchType: 'high_similarity_match',
      similarityScore: bestScore,
    };
  }

  return { matched: null, matchType: 'none', similarityScore: 0 };
}

async function loadExistingOpportunitiesBounded(db: Firestore): Promise<OpportunityRecord[]> {
  const snap = await db
    .collection('opportunities')
    .limit(CATALOGUE_DUPLICATE_SCAN_LIMIT)
    .get();
  const list: OpportunityRecord[] = [];
  for (const docSnap of snap.docs) {
    const raw = docSnap.data();
    const record = readCatalogueRecord(docSnap.id, raw, { allowDraftStatus: true });
    if (record) {
      // Preserve optional ingestionIdentityId and externalRecordId for deterministic matching
      if (raw && typeof raw.ingestionIdentityId === 'string') {
        (record as unknown as Record<string, unknown>).ingestionIdentityId = raw.ingestionIdentityId;
      }
      if (raw && typeof raw.externalRecordId === 'string') {
        (record as unknown as Record<string, unknown>).externalRecordId = raw.externalRecordId;
      }
      list.push(record);
    }
  }
  return list;
}

/**
 * Executes a bounded, error-isolated, checkpoint-resumable durable ingestion batch
 * against the authoritative Firestore source registry.
 *
 * - Never writes to `/opportunities` or `/publicOpportunities`.
 * - Persists raw records to `/ingestionRawRecords` and new/changed proposals to `/ingestionStagingItems`.
 * - Advances each source's checkpoint ONLY after durable persistence succeeds.
 */
/** Resolve explicit staging IDs from Firestore before any external request. */
export async function planTargetedAtsEnrichment(
  ids: readonly string[], db: Firestore
): Promise<Array<{ id: string; sourceId: string; externalRecordId: string; title: string }>> {
  const uniqueIds = Array.from(new Set(ids));
  if (uniqueIds.length < 1 || uniqueIds.length > 25) {
    throw new Error('Targeted enrichment requires 1-25 explicit staging IDs.');
  }
  const targets: Array<{ id: string; sourceId: string; externalRecordId: string; title: string }> = [];
  const counts = new Map<string, number>();
  for (const id of uniqueIds) {
    const item = await getStagingItemFromFirestore(id, { db });
    const provider = item?.connectorType === 'greenhouse_job_board' ? 'greenhouse'
      : item?.connectorType === 'lever_job_board' ? 'lever'
      : item?.connectorType === 'ashby_job_board' ? 'ashby' : null;
    const externalKey = item?.externalRecordId || '';
    const parts = externalKey.split(':');
    const validPostingId = provider === 'greenhouse' ? /^[0-9]{1,20}$/.test(parts[2] || '')
      : /^[a-zA-Z0-9_-]{1,128}$/.test(parts[2] || '');
    if (!item || item.status !== 'pending_review' || !provider ||
        item.proposalKind === 'closure_detected_proposal' || !item.externalRecordId ||
        parts.length !== 3 || parts[0] !== provider || !/^[a-z0-9][a-z0-9._-]{0,80}$/.test(parts[1] || '') || !validPostingId) {
      throw new Error(`Cannot enrich ${id}: expected an exact pending ATS staging record (not a closure proposal).`);
    }
    const count = (counts.get(item.sourceId) || 0) + 1;
    if (count > 3) throw new Error('Targeted enrichment is limited to 3 staging records per source per run.');
    counts.set(item.sourceId, count);
    targets.push({ id: item.id, sourceId: item.sourceId, externalRecordId: item.externalRecordId, title: item.proposedOpportunity.title });
  }
  return targets;
}

/** Compatibility alias for earlier owner scripts. */
export const planTargetedGreenhouseEnrichment = planTargetedAtsEnrichment;

export async function runDurableIngestionBatch(
  options: RunDurableIngestionBatchOptions = {}
): Promise<DurableIngestionRunRecord> {
  const db = getDbOrThrow(options.db);
  const nowMs = options.nowMs ?? Date.now();
  const startedAt = new Date(nowMs).toISOString();
  const runId = `run_${nowMs}_${randomUUID().slice(0, 8)}`;

  const { settings: platformSettings } = await getPlatformSettingsForBackend({ db });

  const maxSourcesPerBatch = Math.max(
    1,
    Math.min(
      options.maxSourcesPerBatch ?? platformSettings.ingestion.maxSourcesPerBatch,
      HARD_MAX_SOURCES_PER_BATCH
    )
  );
  const maxRecordsPerSource = Math.max(
    1,
    Math.min(
      options.maxRecordsPerSource ?? platformSettings.ingestion.maxRecordsPerSource,
      HARD_MAX_RECORDS_PER_SOURCE
    )
  );
  const effectiveEnableGeminiAssist =
    options.enableGeminiAssist ?? platformSettings.features.aiExtractionAssistEnabled;

  // 1. Load candidate sources from authoritative Firestore `/sources`
  const targetedMode = options.targetStagingIds !== undefined;
  const targetedBySource = new Map<string, string[]>();
  if (targetedMode) {
    if ((options.triggerType !== 'manual_admin' && !(options.automaticRecovery && options.triggerType === 'scheduled_worker')) || options.sourceIds?.length) {
      throw new Error('Targeted enrichment requires an explicit manual-admin staging selection, not source IDs.');
    }
    for (const target of await planTargetedAtsEnrichment(options.targetStagingIds!, db)) {
      const group = targetedBySource.get(target.sourceId) || [];
      if (!group.includes(target.externalRecordId)) group.push(target.externalRecordId);
      targetedBySource.set(target.sourceId, group);
    }
    if (targetedBySource.size > maxSourcesPerBatch || Array.from(targetedBySource.values()).some((keys) => keys.length > maxRecordsPerSource)) {
      throw new Error('Targeted enrichment selection exceeds configured batch limits.');
    }
  }
  let candidateSources: DurableSourceDocument[] = [];
  if (targetedMode) {
    for (const sid of targetedBySource.keys()) {
      const found = await getSourceFromFirestore(sid, { db });
      const foundType = found ? resolveConnectorTypeForSource(found) : null;
      const expectedProvider = foundType === 'greenhouse_job_board' ? 'greenhouse'
        : foundType === 'lever_job_board' ? 'lever' : foundType === 'ashby_job_board' ? 'ashby' : null;
      if (!found || !expectedProvider || targetedBySource.get(sid)!.some((key) => !key.startsWith(expectedProvider + ':'))) {
        throw new Error(`Targeted enrichment source ${sid} is absent or has a conflicting ATS provider.`);
      }
      candidateSources.push(found);
    }
  } else if (options.sourceIds && options.sourceIds.length > 0) {
    for (const sid of options.sourceIds.slice(0, maxSourcesPerBatch)) {
      const found = await getSourceFromFirestore(sid, { db });
      if (found) candidateSources.push(found);
    }
  } else {
    candidateSources = await listSourcesFromFirestore({ db, limit: maxSourcesPerBatch });
  }
  candidateSources = candidateSources.slice(0, maxSourcesPerBatch);

  // Load existing catalogue opportunities once for duplicate & material-change detection
  const existingOpportunities = await loadExistingOpportunitiesBounded(db);

  const effectiveSecureFetcher: ConnectorSecureFetcherFn =
    options.secureFetcher ??
    ((url, fetchOpts) =>
      secureExternalFetch(url, {
        ...fetchOpts,
        timeoutMs: fetchOpts.timeoutMs ?? platformSettings.ingestion.httpProbeTimeoutMs,
        nowMs,
      }));

  const sourceOutcomes: DurableIngestionSourceOutcome[] = [];
  let sourcesSucceeded = 0;
  let sourcesFailed = 0;
  let sourcesSkipped = 0;
  let totalDiscoveredInFeed = 0;
  let totalExcludedForAudience = 0;
  let totalExcludedForGeography = 0;
  let totalExcludedForExperience = 0;
  let totalDeduplicatedExisting = 0;
  let totalFlaggedClosed = 0;
  let totalDeferredBatch = 0;
  let totalDeferredEnrichment = 0;
  let totalIncompleteEnrichment = 0;
  let totalRetryCount = 0;
  let totalStagedNew = 0;
  let totalStagedMaterialChanges = 0;
  let totalSkippedUnchanged = 0;
  let totalRejectedMalformed = 0;
  const todayUtc = startedAt.slice(0, 10);
  const maxRetriesPerSource = Math.max(0, Math.min(options.retryLimit ?? 2, 3));
  const retrySleep =
    options.retrySleepMsFn ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  for (const source of candidateSources) {
    const sourceStartMs = Date.now();
    const connectorType = resolveConnectorTypeForSource(source);

    // Stage 1: Authoritative source governance check
    const governance = validateApprovedSourceForFetch(source, source.sourceEndpointUrl, {
      expectedConnectorType: connectorType ?? undefined,
      allowDegraded: true,
    });

    if (!connectorType || !governance.allowed) {
      sourcesSkipped += 1;
      sourceOutcomes.push({
        sourceId: source.id,
        sourceName: source.name || source.id,
        connectorType,
        status: 'skipped_unapproved',
        fetchedCount: 0,
        capturedRawCount: 0,
        stagedNewCount: 0,
        stagedMaterialChangeCount: 0,
        skippedUnchangedCount: 0,
        rejectedMalformedCount: 0,
        totalDiscoveredInFeed: 0,
        excludedForAudienceCount: 0,
        deduplicatedExistingCount: 0,
        flaggedClosedCount: 0,
        fetchAttempts: 0,
        httpOutcomes: {},
        snapshotComplete: false,
        snapshotFingerprint: null,
        checkpointAdvanced: false,
        errorCode: 'SOURCE_NOT_APPROVED',
        errorMessage:
          governance.reasons.join('; ') ||
          `Source "${source.id}" does not have a supported automated connector.`,
        retryAfterIso: null,
        durationMs: Math.max(0, Date.now() - sourceStartMs),
      });
      continue;
    }

    // Load resumable checkpoint and enforce retry backoff, circuit breaker, & daily request budget
    const existingCheckpoint = await getIngestionCheckpointFromFirestore(source.id, { db });
    if (
      !options.ignoreBackoff &&
      existingCheckpoint?.circuitBreakerOpenUntilIso &&
      Date.parse(existingCheckpoint.circuitBreakerOpenUntilIso) > nowMs
    ) {
      sourcesSkipped += 1;
      sourceOutcomes.push({
        sourceId: source.id,
        sourceName: source.name,
        connectorType,
        status: 'skipped_backoff',
        fetchedCount: 0,
        capturedRawCount: 0,
        stagedNewCount: 0,
        stagedMaterialChangeCount: 0,
        skippedUnchangedCount: 0,
        rejectedMalformedCount: 0,
        fetchAttempts: 0,
        httpOutcomes: {},
        snapshotComplete: false,
        checkpointAdvanced: false,
        errorCode: 'CIRCUIT_BREAKER_OPEN',
        errorMessage: `Source "${source.id}" circuit breaker is open until ${existingCheckpoint.circuitBreakerOpenUntilIso}.`,
        retryAfterIso: existingCheckpoint.circuitBreakerOpenUntilIso,
        durationMs: Math.max(0, Date.now() - sourceStartMs),
      });
      continue;
    }

    if (
      !options.ignoreBackoff &&
      existingCheckpoint?.retryAfterIso &&
      Date.parse(existingCheckpoint.retryAfterIso) > nowMs
    ) {
      sourcesSkipped += 1;
      sourceOutcomes.push({
        sourceId: source.id,
        sourceName: source.name,
        connectorType,
        status: 'skipped_backoff',
        fetchedCount: 0,
        capturedRawCount: 0,
        stagedNewCount: 0,
        stagedMaterialChangeCount: 0,
        skippedUnchangedCount: 0,
        rejectedMalformedCount: 0,
        fetchAttempts: 0,
        httpOutcomes: {},
        snapshotComplete: false,
        checkpointAdvanced: false,
        errorCode: 'BACKOFF_ACTIVE',
        errorMessage: `Source "${source.id}" is in retry backoff until ${existingCheckpoint.retryAfterIso}.`,
        retryAfterIso: existingCheckpoint.retryAfterIso,
        durationMs: Math.max(0, Date.now() - sourceStartMs),
      });
      continue;
    }

    const priorDailyCount =
      existingCheckpoint?.dailyRequestDateUtc === todayUtc
        ? existingCheckpoint.dailyRequestCount ?? 0
        : 0;
    if (!options.ignoreBackoff && priorDailyCount >= DEFAULT_MAX_DAILY_REQUESTS_PER_SOURCE) {
      sourcesSkipped += 1;
      sourceOutcomes.push({
        sourceId: source.id,
        sourceName: source.name,
        connectorType,
        status: 'skipped_backoff',
        fetchedCount: 0,
        capturedRawCount: 0,
        stagedNewCount: 0,
        stagedMaterialChangeCount: 0,
        skippedUnchangedCount: 0,
        rejectedMalformedCount: 0,
        fetchAttempts: 0,
        httpOutcomes: {},
        snapshotComplete: false,
        checkpointAdvanced: false,
        errorCode: 'DAILY_BUDGET_EXHAUSTED',
        errorMessage: `Source "${source.id}" reached its daily request budget (${priorDailyCount}/${DEFAULT_MAX_DAILY_REQUESTS_PER_SOURCE}).`,
        retryAfterIso: null,
        durationMs: Math.max(0, Date.now() - sourceStartMs),
      });
      continue;
    }

    const requestedTargets = targetedBySource.get(source.id) || [];
    // Limit exact requests to the remaining persisted daily budget.
    const availableTargets = requestedTargets.slice(0, Math.max(0, Math.min(source.maxRecordsPerRun, maxRecordsPerSource, DEFAULT_MAX_DAILY_REQUESTS_PER_SOURCE - priorDailyCount)));
    const atsRecovery = options.automaticRecovery && availableTargets.length
      ? { lastAttemptAt: startedAt, afterExternalId: availableTargets[availableTargets.length - 1] }
      : existingCheckpoint?.atsRecovery;

    let attemptedDailyCount = priorDailyCount;
    // Source-level error isolation
    try {
      const connector = globalConnectorRegistry.getConnector(connectorType);
      const connectorConfig = buildEffectiveConnectorConfig(
        source,
        connectorType,
        options.robotsTxtBySourceId?.[source.id]
      );

      const syncCheckpoint: SyncCheckpoint | null = existingCheckpoint
        ? {
            sourceId: source.id,
            lastSyncJobId: existingCheckpoint.lastRunId,
            lastCursor: existingCheckpoint.lastCursor,
            lastEtag: existingCheckpoint.lastEtag,
            lastModifiedHeader: existingCheckpoint.lastModifiedHeader,
            lastPublishedMarker: existingCheckpoint.lastPublishedMarker,
            lastRecordHash: existingCheckpoint.lastRecordHash,
            seenExternalPostingMarkers: existingCheckpoint.seenExternalPostingMarkers,
            pendingBatchExternalIds: existingCheckpoint.pendingBatchExternalIds,
            pendingEnrichmentExternalIds: existingCheckpoint.pendingEnrichmentExternalIds,
            updatedAt: existingCheckpoint.updatedAt,
          }
        : null;

      // Stage 2: Secure fetch via 01B.07A transport with bounded exponential-backoff retry for transient errors
      const targetContext = targetedMode ? { targetExternalRecordIds: availableTargets } : {};
      let batch = await connector.fetchBatch({
        source,
        config: connectorConfig,
        checkpoint: syncCheckpoint,
        secureFetcher: effectiveSecureFetcher,
        ...targetContext,
      });

      let retriesUsed = 0;
      let cumulativeAttempts = batch.fetchAttempts ?? 1;
      const cumulativeHttpOutcomes: Record<string, number> = { ...(batch.httpOutcomes || {}) };

      while (
        batch.errorClassification &&
        isRetryableErrorClassification(batch.errorClassification) &&
        retriesUsed < maxRetriesPerSource
      ) {
        const delayMs = computeTransientRetryDelayMs({
          retryIndex: retriesUsed,
          retryAfterSeconds: batch.retryAfterSeconds,
          jitterFn: options.retryJitterFn,
        });
        await retrySleep(delayMs);
        retriesUsed += 1;
        batch = await connector.fetchBatch({
          source,
          config: connectorConfig,
          checkpoint: syncCheckpoint,
          secureFetcher: effectiveSecureFetcher,
          ...targetContext,
        });
        cumulativeAttempts += batch.fetchAttempts ?? 1;
        for (const [k, v] of Object.entries(batch.httpOutcomes || {})) {
          cumulativeHttpOutcomes[k] = (cumulativeHttpOutcomes[k] || 0) + (v || 0);
        }
      }

      // A detail-only request cannot treat a 304 as a successful board snapshot.
      if (targetedMode && batch.notModified) {
        batch = { ...batch, notModified: false, errorClassification: 'validation_error', errorMessage: 'Exact ATS recovery returned no fresh notice.' };
      }
      const batchFetchAttempts = cumulativeAttempts;
      const batchRetryCount = retriesUsed + (batch.retryCount ?? 0);
      totalRetryCount += batchRetryCount;
      const updatedDailyCount = priorDailyCount + batchFetchAttempts;
      attemptedDailyCount = updatedDailyCount;

      if (batch.errorClassification) {
        const nextFailures = (existingCheckpoint?.consecutiveFailures ?? 0) + 1;
        const backoffMs =
          typeof batch.retryAfterSeconds === 'number' && batch.retryAfterSeconds > 0
            ? Math.min(24 * 60 * 60_000, batch.retryAfterSeconds * 1000)
            : computeExponentialBackoffMs(nextFailures);
        const retryAfterIso = new Date(nowMs + backoffMs).toISOString();
        const circuitBreakerOpenUntilIso =
          nextFailures >= CIRCUIT_BREAKER_FAILURE_THRESHOLD
            ? new Date(nowMs + CIRCUIT_BREAKER_COOLDOWN_MS).toISOString()
            : existingCheckpoint?.circuitBreakerOpenUntilIso ?? null;

        // Preserve last committed cursor/etag/hash/snapshot/pending queues on failure; only record retry metadata
        await saveIngestionCheckpointInFirestore(
          {
            sourceId: source.id,
            lastRunId: existingCheckpoint?.lastRunId ?? null,
            lastCursor: existingCheckpoint?.lastCursor ?? null,
            lastEtag: existingCheckpoint?.lastEtag ?? null,
            lastModifiedHeader: existingCheckpoint?.lastModifiedHeader ?? null,
            lastPublishedMarker: existingCheckpoint?.lastPublishedMarker ?? null,
            lastRecordHash: existingCheckpoint?.lastRecordHash ?? null,
            seenExternalPostingMarkers: existingCheckpoint?.seenExternalPostingMarkers,
            lastSnapshotExternalIds: existingCheckpoint?.lastSnapshotExternalIds,
            pendingBatchExternalIds: existingCheckpoint?.pendingBatchExternalIds,
            pendingEnrichmentExternalIds: existingCheckpoint?.pendingEnrichmentExternalIds,
            ...(atsRecovery ? { atsRecovery } : {}),
            dailyRequestDateUtc: todayUtc,
            dailyRequestCount: updatedDailyCount,
            circuitBreakerOpenUntilIso,
            consecutiveFailures: nextFailures,
            retryAfterIso,
            lastErrorCode: batch.errorClassification,
            lastErrorSummary: batch.errorMessage || 'Connector fetch failed',
            lastSuccessAt: existingCheckpoint?.lastSuccessAt ?? null,
            updatedAt: startedAt,
          },
          { db }
        );
        if (!targetedMode) await syncDurableSourceOutcomeInFirestore({
          db,
          source,
          succeeded: false,
          consecutiveFailures: nextFailures,
          errorSummary: batch.errorMessage || 'Connector fetch failed',
          syncedAtIso: startedAt,
        });

        sourcesFailed += 1;
        sourceOutcomes.push({
          sourceId: source.id,
          sourceName: source.name,
          connectorType,
          status: 'failed',
          fetchedCount: 0,
          capturedRawCount: 0,
          stagedNewCount: 0,
          stagedMaterialChangeCount: 0,
          skippedUnchangedCount: 0,
          rejectedMalformedCount: 0,
          totalDiscoveredInFeed: batch.totalDiscoveredInFeed ?? 0,
          excludedForAudienceCount: batch.excludedForAudienceCount ?? 0,
          excludedForGeographyCount: batch.excludedForGeographyCount ?? 0,
          excludedForExperienceCount: batch.excludedForExperienceCount ?? 0,
          deduplicatedExistingCount: 0,
          flaggedClosedCount: 0,
          deferredBatchCount: 0,
          deferredEnrichmentCount: 0,
          incompleteEnrichmentCount: 0,
          retryCount: batchRetryCount,
          fetchAttempts: batchFetchAttempts,
          httpOutcomes: cumulativeHttpOutcomes,
          snapshotComplete: false,
          snapshotFingerprint: null,
          checkpointAdvanced: false,
          errorCode: batch.errorClassification,
          errorMessage: batch.errorMessage || 'Connector fetch failed',
          retryAfterIso,
          durationMs: Math.max(0, Date.now() - sourceStartMs),
        });
        continue;
      }

      if (batch.notModified) {
        await saveIngestionCheckpointInFirestore(
          {
            sourceId: source.id,
            lastRunId: runId,
            lastCursor: batch.nextCheckpoint.lastCursor ?? existingCheckpoint?.lastCursor ?? null,
            lastEtag: batch.nextCheckpoint.lastEtag ?? existingCheckpoint?.lastEtag ?? null,
            lastModifiedHeader:
              batch.nextCheckpoint.lastModifiedHeader ??
              existingCheckpoint?.lastModifiedHeader ??
              null,
            lastPublishedMarker: existingCheckpoint?.lastPublishedMarker ?? null,
            lastRecordHash:
              batch.nextCheckpoint.lastRecordHash ?? existingCheckpoint?.lastRecordHash ?? null,
            seenExternalPostingMarkers:
              batch.nextCheckpoint.seenExternalPostingMarkers ??
              existingCheckpoint?.seenExternalPostingMarkers,
            lastSnapshotExternalIds:
              batch.snapshotComplete && batch.snapshotExternalIds
                ? batch.snapshotExternalIds
                : existingCheckpoint?.lastSnapshotExternalIds,
            pendingBatchExternalIds:
              batch.nextCheckpoint.pendingBatchExternalIds ??
              existingCheckpoint?.pendingBatchExternalIds ??
              [],
            pendingEnrichmentExternalIds:
              batch.nextCheckpoint.pendingEnrichmentExternalIds ??
              existingCheckpoint?.pendingEnrichmentExternalIds ??
              [],
            ...(atsRecovery ? { atsRecovery } : {}),
            dailyRequestDateUtc: todayUtc,
            dailyRequestCount: updatedDailyCount,
            circuitBreakerOpenUntilIso: null,
            consecutiveFailures: 0,
            retryAfterIso: null,
            lastErrorCode: null,
            lastErrorSummary: null,
            lastSuccessAt: startedAt,
            updatedAt: startedAt,
          },
          { db }
        );
        if (!targetedMode) await syncDurableSourceOutcomeInFirestore({
          db,
          source,
          succeeded: true,
          consecutiveFailures: 0,
          errorSummary: null,
          syncedAtIso: startedAt,
        });

        sourcesSucceeded += 1;
        totalDiscoveredInFeed += batch.totalDiscoveredInFeed ?? 0;
        sourceOutcomes.push({
          sourceId: source.id,
          sourceName: source.name,
          connectorType,
          status: 'not_modified',
          fetchedCount: 0,
          capturedRawCount: 0,
          stagedNewCount: 0,
          stagedMaterialChangeCount: 0,
          skippedUnchangedCount: batch.skippedDetailFetchUnchangedCount ?? 0,
          rejectedMalformedCount: 0,
          totalDiscoveredInFeed: batch.totalDiscoveredInFeed ?? 0,
          excludedForAudienceCount: batch.excludedForAudienceCount ?? 0,
          excludedForGeographyCount: batch.excludedForGeographyCount ?? 0,
          excludedForExperienceCount: batch.excludedForExperienceCount ?? 0,
          deduplicatedExistingCount: 0,
          flaggedClosedCount: 0,
          deferredBatchCount: 0,
          deferredEnrichmentCount: 0,
          incompleteEnrichmentCount: 0,
          retryCount: batchRetryCount,
          fetchAttempts: batchFetchAttempts,
          httpOutcomes: cumulativeHttpOutcomes,
          snapshotComplete: Boolean(batch.snapshotComplete),
          snapshotFingerprint: batch.snapshotFingerprint ?? null,
          checkpointAdvanced: true,
          errorCode: null,
          errorMessage: null,
          retryAfterIso: null,
          durationMs: Math.max(0, Date.now() - sourceStartMs),
        });
        continue;
      }

      // Stage 3: Raw record capture (bounded)
      const effectiveRecordCap = Math.min(maxRecordsPerSource, source.maxRecordsPerRun);
      const extractedRawAll = connector.extractRawRecords(batch, {
        source,
        config: connectorConfig,
        checkpoint: syncCheckpoint,
      });
      const overflowFromOrchestrator = extractedRawAll
        .slice(effectiveRecordCap)
        .map((r) => r.externalRecordId)
        .filter((id): id is string => Boolean(id));
      const rawRecords = extractedRawAll.slice(0, effectiveRecordCap);

      let capturedRawCount = 0;
      let stagedNewCount = 0;
      let stagedMaterialChangeCount = 0;
      let skippedUnchangedCount = 0;
      let deduplicatedExistingCount = 0;
      let flaggedClosedCount = 0;
      let rejectedMalformedCount = 0;
      let incompleteEnrichmentCount = 0;
      const completedExactRecoveryKeys = new Set<string>();

      for (const raw of rawRecords) {
        // Defence in depth: targeted recovery can never persist a vacancy
        // that was not explicitly selected, even if a connector returns it.
        if (targetedMode && (!raw.externalRecordId || !availableTargets.includes(raw.externalRecordId))) continue;
        // Never replace an existing private capture with another partial notice
        // during the automatic exact-vacancy recovery operation.
        if (options.automaticRecovery && (raw.noticeCaptureComplete !== true || raw.rawDescription.length > ATS_NOTICE_CAPTURE_MAX_CHARS)) continue;
        if (raw.noticeCaptureComplete !== undefined) {
          // Bind the persisted ATS revision to the entire bounded official
          // notice, not the connector's historical short prefix fingerprint.
          if (raw.rawDescription.length > ATS_NOTICE_CAPTURE_MAX_CHARS) {
            raw.rawDescription = raw.rawDescription.slice(0, ATS_NOTICE_CAPTURE_MAX_CHARS);
            raw.noticeCaptureComplete = false;
          }
          raw.contentHashSha256 = createHash('sha256').update(JSON.stringify({
            version: 'ats-notice-v2', providerFingerprint: raw.contentHashSha256,
            externalRecordId: raw.externalRecordId, description: raw.rawDescription,
            noticeCaptureComplete: raw.noticeCaptureComplete, eligibility: raw.rawEligibilityText,
            title: raw.rawTitle, organization: raw.rawOrganization, location: raw.rawLocationText,
            applicationUrl: raw.rawApplicationUrl, canonicalUrl: raw.canonicalUrl,
            deadline: raw.rawDeadlineText, compensation: raw.rawCompensationText,
          })).digest('hex');
        }
        const identity = computeDeterministicIngestionIdentity({
          sourceId: source.id,
          externalRecordId: raw.externalRecordId,
          canonicalUrl: raw.canonicalUrl || raw.sourceUrl,
          rawTitle: raw.rawTitle,
          rawOrganization: raw.rawOrganization,
        });

        // Stage 4: Structured extraction
        const extraction = await executeUnifiedOpportunityExtraction({
          envelope: {
            rawRecordId: identity.ingestionIdentityId,
            sourceId: source.id,
            sourceType: source.sourceCategory,
            acquisitionMethod: source.ingestionMethod,
            sourceUrl: raw.sourceUrl || source.officialWebsiteUrl,
            canonicalUrl: raw.canonicalUrl || raw.sourceUrl || source.officialWebsiteUrl,
            retrievalTimestamp: raw.fetchedAt || startedAt,
            publicationTimestamp: null,
            updateTimestamp: null,
            title: raw.rawTitle,
            content: raw.rawDescription,
            structuredMetadata: {
              rawTitle: raw.rawTitle,
              rawOrganization: raw.rawOrganization,
              rawDescription: raw.rawDescription,
              rawDeadlineText: raw.rawDeadlineText,
              rawApplicationUrl: raw.rawApplicationUrl || raw.sourceUrl,
              rawEligibilityText: raw.rawEligibilityText,
              rawCompensationText: raw.rawCompensationText,
              rawLocationText: raw.rawLocationText,
              rawCategoryHint: raw.rawCategoryHint,
              ...(raw.rawAssessmentDate ? { rawAssessmentDate: raw.rawAssessmentDate } : {}),
              ...(raw.rawApplicationFeeText
                ? { rawApplicationFeeText: raw.rawApplicationFeeText }
                : {}),
            },
            existingOpportunityId: null,
            connectorVersion: '01B.07B-1.0',
            extractionVersion: EXTRACTION_NORMALIZATION_VERSION,
          },
          enableGeminiAssist: Boolean(
            effectiveEnableGeminiAssist && connectorConfig.geminiExtractionEnabled
          ),
          referenceDateIso: startedAt,
        });

        const geminiAssisted =
          extraction.provenance.extractionMethod === 'hybrid_deterministic_and_gemini';

        // Stage 5 & 6: Normalization + strict schema validation
        const normalizedCandidate = connector.normalizeRecord(raw, source, startedAt);
        const isStrictAtsConnector =
          connectorType === 'greenhouse_job_board' ||
          connectorType === 'lever_job_board' ||
          connectorType === 'ashby_job_board';
        const proposedPayload = normalizeCandidateToStagedPayload({
          source,
          raw,
          preserveEmptyEligibility: isStrictAtsConnector,
          candidate: isStrictAtsConnector
            ? normalizedCandidate
            : {
                ...normalizedCandidate,
                title: extraction.identity.title || normalizedCandidate.title,
                organization:
                  extraction.identity.organizationName &&
                  extraction.identity.organizationName !== 'Unknown Organization'
                    ? extraction.identity.organizationName
                    : normalizedCandidate.organization,
                summary:
                  extraction.description.shortSummary ||
                  extraction.description.cleanedDescription ||
                  normalizedCandidate.summary,
                deadline:
                  extraction.opportunityDetails.deadline.normalizedIsoDate ||
                  extraction.opportunityDetails.deadline.rawDateText ||
                  normalizedCandidate.deadline,
                ...(extraction.opportunityDetails.assessmentDate ||
                normalizedCandidate.assessmentDate
                  ? {
                      assessmentDate:
                        extraction.opportunityDetails.assessmentDate ||
                        normalizedCandidate.assessmentDate,
                    }
                  : {}),
                ...(extraction.opportunityDetails.applicationFee ||
                normalizedCandidate.applicationFee
                  ? {
                      applicationFee:
                        extraction.opportunityDetails.applicationFee ||
                        normalizedCandidate.applicationFee,
                    }
                  : {}),
                compensation:
                  extraction.opportunityDetails.compensation.formattedLabel ||
                  extraction.opportunityDetails.compensation.rawText ||
                  normalizedCandidate.compensation,
                eligibleStages:
                  extraction.eligibility.studyStages.length > 0
                    ? (extraction.eligibility.studyStages as OpportunityRecord['eligibleStages'])
                    : normalizedCandidate.eligibleStages,
                eligibleDegrees:
                  extraction.eligibility.eligibleDegrees.length > 0
                    ? extraction.eligibility.eligibleDegrees
                    : normalizedCandidate.eligibleDegrees,
                eligibleBatches:
                  extraction.eligibility.eligibleBatches.length > 0
                    ? extraction.eligibility.eligibleBatches
                    : normalizedCandidate.eligibleBatches,
              },
          eligibilitySummary: raw.rawEligibilityText || '',
        });

        const schemaValidation = validateStagedOpportunityPayload(proposedPayload, source, raw);

        const rawDoc: DurableRawRecordDocument = {
          ingestionIdentityId: identity.ingestionIdentityId,
          sourceId: source.id,
          sourceName: source.name,
          externalRecordId: raw.externalRecordId,
          sourceUrl: raw.sourceUrl,
          canonicalUrl: raw.canonicalUrl,
          canonicalFingerprint: identity.canonicalFingerprint,
          contentHashSha256: raw.contentHashSha256,
          firstDiscoveredAt: startedAt,
          lastSeenAt: startedAt,
          lastContentChangedAt: startedAt,
          observationCount: 1,
          rawTitle: raw.rawTitle.slice(0, 240),
          rawOrganization: raw.rawOrganization.slice(0, 180),
          rawDeadlineText: raw.rawDeadlineText.slice(0, 160),
          rawDescription: raw.rawDescription.slice(0, isStrictAtsConnector ? ATS_NOTICE_CAPTURE_MAX_CHARS : 4000),
          ...(raw.noticeCaptureComplete !== undefined ? { noticeCaptureComplete: raw.noticeCaptureComplete } : {}),
          rawApplicationUrl: raw.rawApplicationUrl.slice(0, 300),
          rawEligibilityText: raw.rawEligibilityText.slice(0, 1500),
          rawCompensationText: raw.rawCompensationText.slice(0, 240),
          rawLocationText: raw.rawLocationText.slice(0, 200),
          ...(isStrictAtsConnector ? { observedWorkMode: raw.atsAnalysis?.observedWorkMode !== undefined
            ? raw.atsAnalysis.observedWorkMode
            : resolveAtsObservedWorkMode({ title: raw.rawTitle, primaryLocation: raw.rawLocationText, descriptionText: raw.rawDescription }) } : {}),
          rawCategoryHint: raw.rawCategoryHint.slice(0, 80),
          minimalSnippetText: raw.minimalSnippetText.slice(0, 280),
          extractionVersion: EXTRACTION_NORMALIZATION_VERSION,
          schemaVersion: GEMINI_EXTRACTION_SCHEMA_VERSION,
          taxonomyVersion: TAXONOMY_SCHEMA_VERSION,
          geminiAssisted,
          extractionValidationStatus: schemaValidation.valid ? 'valid' : 'rejected_malformed',
          extractionValidationErrors: schemaValidation.errors,
          lastRunId: runId,
          updatedAt: startedAt,
        };

        // Malformed extraction: capture raw diagnostics only — NEVER promote to staging or catalogue
        if (!schemaValidation.valid) {
          if (options.automaticRecovery) {
            rejectedMalformedCount += 1;
            continue;
          }
          await persistRawAndStagingAtomically({
            db,
            rawRecord: rawDoc,
            stagingItem: null,
          });
          capturedRawCount += 1;
          rejectedMalformedCount += 1;
          continue;
        }

        if (targetedMode && raw.noticeCaptureComplete === true && raw.externalRecordId) {
          completedExactRecoveryKeys.add(raw.externalRecordId);
        }

        // Stage 7: Duplicate detection & material-change proposal differentiation
        const dupCheck = findMatchingExistingOpportunity({
          existingOpportunities,
          proposed: proposedPayload,
          ingestionIdentityId: identity.ingestionIdentityId,
          externalRecordId: raw.externalRecordId,
        });

        const buildAudienceAndEvidence = (
          dupSummary: string,
          materialSummary: string
        ): Pick<
          DurableIngestionStagingItem,
          'audienceRelevance' | 'evidenceSummary' | 'enrichmentStatus' | 'sourcePermissionStatus'
        > => {
          const a = raw.atsAnalysis;
          return {
            enrichmentStatus: proposedPayload.enrichmentStatus || 'complete',
            sourcePermissionStatus: source.permissionStatus,
            ...(a
              ? {
                  audienceRelevance: {
                    category: a.audienceCategory,
                    audienceRelevance: a.audienceRelevance,
                    relevanceConfidence: mapAtsRelevanceConfidenceToScore(
                      a.relevanceConfidence,
                      a.audienceRelevance
                    ),
                    eligibleForStudentStaging: a.eligibleForStudentStaging,
                    geographicStatus: a.geographicStatus,
                    roleDomain: a.roleDomain,
                    employmentType: a.employmentType,
                    internshipTypeAndDuration: a.internshipTypeAndDuration,
                    explicitlyAcceptsFreshers: a.explicitlyAcceptsFreshers,
                    availabilityVerificationStatus: a.availabilityVerificationStatus,
                    eligibilityVerificationStatus: a.eligibilityVerificationStatus,
                    eligibilityEvidenceExcerpts: a.eligibilityEvidenceExcerpts,
                    reasons: a.audienceReasons,
                  },
                }
              : {}),
            evidenceSummary: {
              officialIdentity: `${proposedPayload.canonicalOrganization || proposedPayload.organization} — ${proposedPayload.title}${
                raw.externalRecordId ? ` (${raw.externalRecordId})` : ''
              }`,
              provenance: `${source.name} (${connectorType}) fetched ${startedAt} [permission=${source.permissionStatus}]`,
              availabilityEvidence: `HTTP 200 public board listing (${proposedPayload.applicationUrl || proposedPayload.officialUrl}); deadline: ${proposedPayload.deadline} (${proposedPayload.deadlineType}); availability=${proposedPayload.availabilityStatus || 'open_deadline_unspecified'}`,
              eligibilityEvidence: a
                ? `${a.audienceRelevance} (${a.geographicStatus}); experience=${a.experienceRequirementStatus}; enrichment=${proposedPayload.enrichmentStatus}; degrees=${a.eligibleDegrees.join(', ') || 'unspecified'}; batches=${a.eligibleBatches.join(', ') || 'unspecified'}`
                : proposedPayload.eligibilitySummary || 'Review official eligibility page.',
              eligibilityEvidenceExcerpts: a?.eligibilityEvidenceExcerpts || [],
              unknownFields: a
                ? a.unknownMetadataFields
                : proposedPayload.unknownEligibilityFields || [],
              duplicateMatchSummary: dupSummary,
              materialChangesSummary: materialSummary,
              recommendedModerationAction: a
                ? a.recommendedModerationAction
                : proposedPayload.enrichmentStatus === 'incomplete_title_summary_only'
                  ? 'hold_incomplete_enrichment'
                  : 'stage_for_review',
            },
          };
        };

        if (proposedPayload.enrichmentStatus === 'incomplete_title_summary_only' || raw.noticeCaptureComplete === false) {
          incompleteEnrichmentCount += 1;
        }

        let stagingItemToPersist: DurableIngestionStagingItem | null = null;
        let isMaterialChangeProposal = false;

        if (dupCheck.matched) {
          deduplicatedExistingCount += 1;
          // A default inferred on-site mode must not overwrite the canonical listing.
          // Only an explicit source observation can introduce a new workplace mode.
          if (isStrictAtsConnector) {
            proposedPayload.workMode = resolveCapturedAtsWorkMode(rawDoc) ?? dupCheck.matched.workMode;
          }
          const materialChanges = detectMaterialProposalChanges(dupCheck.matched, proposedPayload);
          if (materialChanges.length === 0) {
            // Identical to existing published/catalogue opportunity -> update raw lastSeenAt only
            await persistRawAndStagingAtomically({
              db,
              rawRecord: rawDoc,
              stagingItem: null,
            });
            capturedRawCount += 1;
            skippedUnchangedCount += 1;
            continue;
          }

          isMaterialChangeProposal = true;
          const materialChangeHash = computeMaterialChangeHash(materialChanges);
          const stagingId = computeDeterministicStagingId({
            proposalKind: 'material_change_proposal',
            ingestionIdentityId: identity.ingestionIdentityId,
            targetOpportunityId: dupCheck.matched.id,
            materialChangeHash,
          });

          // Stage 8: Data quality evaluation (truthful unverified link status — never fabricated)
          const deadlineIntel = verifyOpportunityDeadlineIntelligence({
            rawDeadlineText: raw.rawDeadlineText || proposedPayload.deadline,
            previousObservedDeadlineIso: dupCheck.matched.deadline,
            isIndianSourceContext: true,
            extractionMethod: geminiAssisted ? 'gemini_ai_assisted' : 'deterministic_parser',
            sourceEvidenceExcerpt: raw.rawDeadlineText || null,
            moderatorConfirmed: false,
            referenceNowIso: startedAt,
          });

          const quality = evaluateOpportunityDataQualityScore({
            title: proposedPayload.title,
            organization: proposedPayload.organization,
            description: proposedPayload.summary,
            compensationText: proposedPayload.compensation,
            eligibleStages: proposedPayload.eligibleStages,
            eligibleDegrees: proposedPayload.eligibleDegrees,
            sourceRecord: source,
            officialUrlLinkCheck: null,
            applicationUrlLinkCheck: null,
            deadlineIntel,
            fieldEvidence: extraction.provenance.fieldEvidence,
            provenanceComplete: true,
            freshnessStatus: 'Fresh',
            unresolvedMaterialConflictsCount: materialChanges.length,
            nowIso: startedAt,
          });

          stagingItemToPersist = {
            id: stagingId,
            ingestionIdentityId: identity.ingestionIdentityId,
            proposalKind: 'material_change_proposal',
            status: 'pending_review',
            targetOpportunityId: dupCheck.matched.id,
            sourceId: source.id,
            sourceName: source.name,
            connectorType,
            externalRecordId: raw.externalRecordId,
            canonicalUrl: proposedPayload.canonicalUrl || proposedPayload.officialUrl,
            contentHashSha256: raw.contentHashSha256,
            materialChangeHash,
            provenance: {
              sourceId: source.id,
              sourceName: source.name,
              sourceCategory: source.sourceCategory,
              officialWebsiteUrl: source.officialWebsiteUrl,
              firstDiscoveredAt: startedAt,
              lastSeenAt: startedAt,
              extractionVersion: EXTRACTION_NORMALIZATION_VERSION,
              schemaVersion: GEMINI_EXTRACTION_SCHEMA_VERSION,
              taxonomyVersion: TAXONOMY_SCHEMA_VERSION,
              geminiAssisted,
              contentHashSha256: raw.contentHashSha256,
            },
            validation: {
              schemaValid: true,
              issues: extraction.provenance.validationIssues.map((v) => v.message),
              linkVerificationStatus: 'awaiting_verification',
              duplicateMatchType: dupCheck.matchType,
              duplicateSimilarityScore: dupCheck.similarityScore,
              matchedOpportunityId: dupCheck.matched.id,
            },
            qualityReport: {
              overallScore: quality.overallScore,
              qualityTier: quality.qualityBand,
              blockingIssues: quality.blockingIssues,
              warningIssues: quality.warnings,
            },
            materialChanges,
            ...buildAudienceAndEvidence(
              `Matched existing opportunity ${dupCheck.matched.id} via ${dupCheck.matchType} (score ${dupCheck.similarityScore})`,
              materialChanges.map((c) => `${c.field}: ${c.previousValue} -> ${c.proposedValue}`).join('; ')
            ),
            proposedOpportunity: proposedPayload,
            reviewedByUid: null,
            reviewedByEmail: null,
            reviewedAt: null,
            reviewDecisionReason: null,
            publishedOpportunityId: null,
            publicationAuditEventId: null,
            createdAt: startedAt,
            updatedAt: startedAt,
          };
        } else {
          // New opportunity discovery -> private pending_review staging item
          const stagingId = computeDeterministicStagingId({
            proposalKind: 'new_discovery',
            ingestionIdentityId: identity.ingestionIdentityId,
          });

          const deadlineIntel = verifyOpportunityDeadlineIntelligence({
            rawDeadlineText: raw.rawDeadlineText || proposedPayload.deadline,
            isIndianSourceContext: true,
            extractionMethod: geminiAssisted ? 'gemini_ai_assisted' : 'deterministic_parser',
            sourceEvidenceExcerpt: raw.rawDeadlineText || null,
            moderatorConfirmed: false,
            referenceNowIso: startedAt,
          });

          const quality = evaluateOpportunityDataQualityScore({
            title: proposedPayload.title,
            organization: proposedPayload.organization,
            description: proposedPayload.summary,
            compensationText: proposedPayload.compensation,
            eligibleStages: proposedPayload.eligibleStages,
            eligibleDegrees: proposedPayload.eligibleDegrees,
            sourceRecord: source,
            officialUrlLinkCheck: null,
            applicationUrlLinkCheck: null,
            deadlineIntel,
            fieldEvidence: extraction.provenance.fieldEvidence,
            provenanceComplete: true,
            freshnessStatus: 'Fresh',
            unresolvedMaterialConflictsCount: 0,
            nowIso: startedAt,
          });

          stagingItemToPersist = {
            id: stagingId,
            ingestionIdentityId: identity.ingestionIdentityId,
            proposalKind: 'new_discovery',
            status: 'pending_review',
            targetOpportunityId: null,
            sourceId: source.id,
            sourceName: source.name,
            connectorType,
            externalRecordId: raw.externalRecordId,
            canonicalUrl: proposedPayload.canonicalUrl || proposedPayload.officialUrl,
            contentHashSha256: raw.contentHashSha256,
            materialChangeHash: null,
            provenance: {
              sourceId: source.id,
              sourceName: source.name,
              sourceCategory: source.sourceCategory,
              officialWebsiteUrl: source.officialWebsiteUrl,
              firstDiscoveredAt: startedAt,
              lastSeenAt: startedAt,
              extractionVersion: EXTRACTION_NORMALIZATION_VERSION,
              schemaVersion: GEMINI_EXTRACTION_SCHEMA_VERSION,
              taxonomyVersion: TAXONOMY_SCHEMA_VERSION,
              geminiAssisted,
              contentHashSha256: raw.contentHashSha256,
            },
            validation: {
              schemaValid: true,
              issues: extraction.provenance.validationIssues.map((v) => v.message),
              linkVerificationStatus: 'awaiting_verification',
              duplicateMatchType: 'none',
              duplicateSimilarityScore: 0,
              matchedOpportunityId: null,
            },
            qualityReport: {
              overallScore: quality.overallScore,
              qualityTier: quality.qualityBand,
              blockingIssues: quality.blockingIssues,
              warningIssues: quality.warnings,
            },
            materialChanges: [],
            ...buildAudienceAndEvidence('No existing catalogue duplicate matched', 'New discovery'),
            proposedOpportunity: proposedPayload,
            reviewedByUid: null,
            reviewedByEmail: null,
            reviewedAt: null,
            reviewDecisionReason: null,
            publishedOpportunityId: null,
            publicationAuditEventId: null,
            createdAt: startedAt,
            updatedAt: startedAt,
          };
        }

        // Stage 9: Atomic transactional persistence of raw record + private staging item
        const persisted = await persistRawAndStagingAtomically({
          db,
          rawRecord: rawDoc,
          stagingItem: stagingItemToPersist,
        });

        capturedRawCount += 1;
        if (persisted.wasUnchangedNoOp) {
          skippedUnchangedCount += 1;
        } else if (isMaterialChangeProposal) {
          stagedMaterialChangeCount += 1;
        } else {
          stagedNewCount += 1;
        }
      }

      // Stage 9B: Safe Complete-Snapshot Closure Detection (ONLY on authoritative HTTP 200 complete snapshot
      // with ZERO deferred batch or enrichment continuations!)
      // Never marks opportunities closed on partial, deferred, failed, rate-limited, or 304 fetches.
      const combinedDeferredBatchIds = Array.from(
        new Set([...(batch.deferredBatchExternalIds || []), ...overflowFromOrchestrator])
      );
      const deferredEnrichmentIds = Array.from(new Set([
        ...(batch.deferredEnrichmentExternalIds || []),
        ...(targetedMode ? requestedTargets.filter((key) => !completedExactRecoveryKeys.has(key)) : []),
      ]));
      const hasDeferredWork =
        combinedDeferredBatchIds.length > 0 || deferredEnrichmentIds.length > 0;

      if (
        !targetedMode &&
        batch.snapshotComplete === true &&
        !hasDeferredWork &&
        Array.isArray(batch.snapshotExternalIds) &&
        batch.statusCode === 200 &&
        !batch.errorClassification
      ) {
        const snapshotFullIds = new Set(batch.snapshotExternalIds.map((id) => id.toLowerCase()));
        const snapshotNormalizedKeys = new Set<string>();
        let boardProvider: 'greenhouse' | 'lever' | 'ashby' | null = null;
        let boardSlug: string | null = null;
        for (const fullId of batch.snapshotExternalIds) {
          const parsed = extractAtsPostingKeyFromUrlsOrExternalId({ externalRecordId: fullId });
          if (parsed) {
            snapshotNormalizedKeys.add(parsed.normalizedKey);
            if (!boardProvider) boardProvider = parsed.provider;
            if (!boardSlug && parsed.board) boardSlug = parsed.board;
          }
        }

        // Compare against previously active/published catalogue records belonging to this source or board
        const priorSnapshotIds = new Set(
          (existingCheckpoint?.lastSnapshotExternalIds || []).map((id) => id.toLowerCase())
        );
        for (const opp of existingOpportunities) {
          const oppLifecycle = getCanonicalLifecycleStatus(opp);
          if (oppLifecycle === 'expired' || oppLifecycle === 'archived' || oppLifecycle === 'rejected') {
            continue;
          }
          const oppExtId = (opp as unknown as Record<string, unknown>).externalRecordId;
          const oppAtsKey = extractAtsPostingKeyFromUrlsOrExternalId({
            externalRecordId: typeof oppExtId === 'string' ? oppExtId : null,
            urls: [opp.applicationUrl, opp.officialUrl, opp.canonicalUrl],
          });
          if (!oppAtsKey || !boardProvider || oppAtsKey.provider !== boardProvider) continue;

          const matchesThisBoard =
            opp.sourceName.toLowerCase() === source.name.toLowerCase() ||
            (boardSlug && oppAtsKey.board && oppAtsKey.board === boardSlug) ||
            (typeof oppExtId === 'string' && priorSnapshotIds.has(oppExtId.toLowerCase()));
          if (!matchesThisBoard) continue;

          const stillPresent =
            snapshotNormalizedKeys.has(oppAtsKey.normalizedKey) ||
            (typeof oppExtId === 'string' && snapshotFullIds.has(oppExtId.toLowerCase()));

          if (!stillPresent) {
            const closureIdentity = computeDeterministicIngestionIdentity({
              sourceId: source.id,
              externalRecordId: `${oppAtsKey.provider}:${boardSlug || source.id}:${oppAtsKey.postingId}`,
              canonicalUrl: opp.canonicalUrl || opp.officialUrl,
            });
            const closureStagingId = computeDeterministicStagingId({
              proposalKind: 'closure_detected_proposal',
              ingestionIdentityId: closureIdentity.ingestionIdentityId,
              targetOpportunityId: opp.id,
            });
            const closureChanges: DurableMaterialChangeEntry[] = [
              {
                field: 'deadline',
                previousValue: opp.deadline,
                proposedValue: 'Closed — absent from complete official ATS board snapshot',
                severity: 'critical',
              },
            ];
            const closureChangeHash = computeMaterialChangeHash(closureChanges);
            const closureRawDoc: DurableRawRecordDocument = {
              ingestionIdentityId: closureIdentity.ingestionIdentityId,
              sourceId: source.id,
              sourceName: source.name,
              externalRecordId: `${oppAtsKey.provider}:${boardSlug || source.id}:${oppAtsKey.postingId}`,
              sourceUrl: opp.officialUrl,
              canonicalUrl: opp.canonicalUrl || opp.officialUrl,
              canonicalFingerprint: closureIdentity.canonicalFingerprint,
              contentHashSha256: closureChangeHash,
              firstDiscoveredAt: startedAt,
              lastSeenAt: startedAt,
              lastContentChangedAt: startedAt,
              observationCount: 1,
              rawTitle: opp.title,
              rawOrganization: opp.organization,
              rawDeadlineText: 'Closed on official ATS board',
              rawDescription: opp.summary,
              rawApplicationUrl: opp.applicationUrl || opp.officialUrl,
              rawEligibilityText: '',
              rawCompensationText: opp.compensation,
              rawLocationText: opp.location,
              rawCategoryHint: opp.category,
              minimalSnippetText: `Closure detected for ${opp.title} (${opp.organization})`.slice(0, 280),
              extractionVersion: EXTRACTION_NORMALIZATION_VERSION,
              schemaVersion: GEMINI_EXTRACTION_SCHEMA_VERSION,
              taxonomyVersion: TAXONOMY_SCHEMA_VERSION,
              geminiAssisted: false,
              extractionValidationStatus: 'valid',
              extractionValidationErrors: [],
              lastRunId: runId,
              updatedAt: startedAt,
            };
            const closureStagingItem: DurableIngestionStagingItem = {
              id: closureStagingId,
              ingestionIdentityId: closureIdentity.ingestionIdentityId,
              proposalKind: 'closure_detected_proposal',
              status: 'pending_review',
              targetOpportunityId: opp.id,
              sourceId: source.id,
              sourceName: source.name,
              connectorType,
              externalRecordId: closureRawDoc.externalRecordId,
              canonicalUrl: opp.canonicalUrl || opp.officialUrl,
              contentHashSha256: closureChangeHash,
              materialChangeHash: closureChangeHash,
              provenance: {
                sourceId: source.id,
                sourceName: source.name,
                sourceCategory: source.sourceCategory,
                officialWebsiteUrl: source.officialWebsiteUrl,
                firstDiscoveredAt: startedAt,
                lastSeenAt: startedAt,
                extractionVersion: EXTRACTION_NORMALIZATION_VERSION,
                schemaVersion: GEMINI_EXTRACTION_SCHEMA_VERSION,
                taxonomyVersion: TAXONOMY_SCHEMA_VERSION,
                geminiAssisted: false,
                contentHashSha256: closureChangeHash,
              },
              validation: {
                schemaValid: true,
                issues: [],
                linkVerificationStatus: 'absent_from_complete_board_snapshot',
                duplicateMatchType: 'exact_identity',
                duplicateSimilarityScore: 100,
                matchedOpportunityId: opp.id,
              },
              qualityReport: {
                overallScore: 100,
                qualityTier: 'Closure Proposal',
                blockingIssues: [],
                warningIssues: ['Posting was absent from a complete HTTP 200 official ATS board snapshot.'],
              },
              materialChanges: closureChanges,
              evidenceSummary: {
                officialIdentity: `${opp.organization} — ${opp.title} (${opp.id})`,
                provenance: `${source.name} (${connectorType}) complete HTTP 200 snapshot (${batch.snapshotExternalIds.length} active postings)`,
                availabilityEvidence: `Posting key "${oppAtsKey.normalizedKey}" not present in complete official board snapshot ${batch.snapshotFingerprint || ''}`,
                eligibilityEvidence: 'Closure review — no automatic expiry without moderation review.',
                unknownFields: [],
                duplicateMatchSummary: `Matches published opportunity ${opp.id}`,
                materialChangesSummary: 'Posting removed from live ATS board; recommend moderating to expired.',
                recommendedModerationAction: 'review_closure_and_expire',
              },
              proposedOpportunity: {
                title: opp.title,
                organization: opp.organization,
                category: opp.category,
                classification: opp.classification || opp.category,
                summary: opp.summary,
                location: opp.location,
                workMode: opp.workMode,
                compensation: opp.compensation,
                compensationType: opp.compensationType,
                deadline: opp.deadline,
                deadlineType: opp.deadlineType,
                eligibleStages: opp.eligibleStages,
                eligibleDegrees: opp.eligibleDegrees,
                eligibleBatches: opp.eligibleBatches,
                maxExperienceMonths: opp.maxExperienceMonths,
                requiredSkills: opp.requiredSkills,
                requiredExam: opp.requiredExam,
                officialUrl: opp.officialUrl,
                applicationUrl: opp.applicationUrl,
                canonicalUrl: opp.canonicalUrl,
                sourceType: opp.sourceType,
                sourceName: opp.sourceName,
                eligibilitySummary:
                  (opp as unknown as { eligibilitySummary?: string }).eligibilitySummary || '',
              },
              reviewedByUid: null,
              reviewedByEmail: null,
              reviewedAt: null,
              reviewDecisionReason: null,
              publishedOpportunityId: null,
              publicationAuditEventId: null,
              createdAt: startedAt,
              updatedAt: startedAt,
            };

            const persistedClosure = await persistRawAndStagingAtomically({
              db,
              rawRecord: closureRawDoc,
              stagingItem: closureStagingItem,
            });
            if (!persistedClosure.wasUnchangedNoOp) {
              flaggedClosedCount += 1;
            }
          }
        }
      }

      // Advance resumable checkpoint ONLY after all records in the source batch persisted durably
      const nextCheckpoint: DurableIngestionCheckpoint = {
        sourceId: source.id,
        lastRunId: targetedMode ? existingCheckpoint?.lastRunId ?? null : runId,
        lastCursor: batch.nextCheckpoint.lastCursor ?? existingCheckpoint?.lastCursor ?? null,
        lastEtag: batch.nextCheckpoint.lastEtag ?? existingCheckpoint?.lastEtag ?? null,
        lastModifiedHeader:
          batch.nextCheckpoint.lastModifiedHeader ??
          existingCheckpoint?.lastModifiedHeader ??
          null,
        lastPublishedMarker:
          batch.nextCheckpoint.lastPublishedMarker ??
          existingCheckpoint?.lastPublishedMarker ??
          null,
        lastRecordHash:
          batch.nextCheckpoint.lastRecordHash ?? existingCheckpoint?.lastRecordHash ?? null,
        seenExternalPostingMarkers:
          batch.nextCheckpoint.seenExternalPostingMarkers ??
          existingCheckpoint?.seenExternalPostingMarkers,
        lastSnapshotExternalIds:
          batch.snapshotComplete && !hasDeferredWork && batch.snapshotExternalIds
            ? batch.snapshotExternalIds.slice(0, 500)
            : existingCheckpoint?.lastSnapshotExternalIds,
        // Detail-only work must preserve the existing board continuation queues.
        // Inconclusive selected jobs remain deferred, never inferred closed.
        pendingBatchExternalIds: targetedMode ? existingCheckpoint?.pendingBatchExternalIds ?? [] : combinedDeferredBatchIds,
        pendingEnrichmentExternalIds: targetedMode
          ? Array.from(new Set([...(existingCheckpoint?.pendingEnrichmentExternalIds || []).filter((key) => !completedExactRecoveryKeys.has(key)), ...deferredEnrichmentIds]))
          : deferredEnrichmentIds,
        ...(atsRecovery ? { atsRecovery } : {}),
        dailyRequestDateUtc: todayUtc,
        dailyRequestCount: updatedDailyCount,
        circuitBreakerOpenUntilIso: targetedMode ? existingCheckpoint?.circuitBreakerOpenUntilIso ?? null : null,
        consecutiveFailures: targetedMode ? existingCheckpoint?.consecutiveFailures ?? 0 : 0,
        retryAfterIso: targetedMode ? existingCheckpoint?.retryAfterIso ?? null : null,
        lastErrorCode: targetedMode ? existingCheckpoint?.lastErrorCode ?? null : null,
        lastErrorSummary: targetedMode ? existingCheckpoint?.lastErrorSummary ?? null : null,
        lastSuccessAt: targetedMode ? existingCheckpoint?.lastSuccessAt ?? null : startedAt,
        updatedAt: startedAt,
      };
      await saveIngestionCheckpointInFirestore(nextCheckpoint, { db });
      // A targeted detail repair is not an authoritative board-health check.
      if (!targetedMode) await syncDurableSourceOutcomeInFirestore({
        db,
        source,
        succeeded: true,
        consecutiveFailures: 0,
        errorSummary: null,
        syncedAtIso: startedAt,
      });

      sourcesSucceeded += 1;
      totalDiscoveredInFeed += batch.totalDiscoveredInFeed ?? rawRecords.length;
      totalExcludedForAudience += batch.excludedForAudienceCount ?? 0;
      totalExcludedForGeography += batch.excludedForGeographyCount ?? 0;
      totalExcludedForExperience += batch.excludedForExperienceCount ?? 0;
      totalDeduplicatedExisting += deduplicatedExistingCount;
      totalFlaggedClosed += flaggedClosedCount;
      totalDeferredBatch += combinedDeferredBatchIds.length;
      totalDeferredEnrichment += deferredEnrichmentIds.length;
      totalIncompleteEnrichment += incompleteEnrichmentCount;
      totalStagedNew += stagedNewCount;
      totalStagedMaterialChanges += stagedMaterialChangeCount;
      totalSkippedUnchanged += skippedUnchangedCount;
      totalRejectedMalformed += rejectedMalformedCount;

      sourceOutcomes.push({
        sourceId: source.id,
        sourceName: source.name,
        connectorType,
        status: 'succeeded',
        fetchedCount: rawRecords.length,
        capturedRawCount,
        stagedNewCount,
        stagedMaterialChangeCount,
        skippedUnchangedCount,
        rejectedMalformedCount,
        totalDiscoveredInFeed: batch.totalDiscoveredInFeed ?? rawRecords.length,
        excludedForAudienceCount: batch.excludedForAudienceCount ?? 0,
        excludedForGeographyCount: batch.excludedForGeographyCount ?? 0,
        excludedForExperienceCount: batch.excludedForExperienceCount ?? 0,
        deduplicatedExistingCount,
        flaggedClosedCount,
        deferredBatchCount: combinedDeferredBatchIds.length,
        deferredEnrichmentCount: deferredEnrichmentIds.length,
        incompleteEnrichmentCount,
        retryCount: batchRetryCount,
        fetchAttempts: batchFetchAttempts,
        httpOutcomes: cumulativeHttpOutcomes,
        snapshotComplete: Boolean(batch.snapshotComplete && !hasDeferredWork),
        snapshotFingerprint: batch.snapshotFingerprint ?? null,
        checkpointAdvanced: !targetedMode,
        errorCode: targetedMode && deferredEnrichmentIds.length ? 'TARGETED_ENRICHMENT_DEFERRED' : null,
        errorMessage: targetedMode && deferredEnrichmentIds.length ? `Exact postings still deferred: ${deferredEnrichmentIds.join(', ')}` : null,
        retryAfterIso: null,
        durationMs: Math.max(0, Date.now() - sourceStartMs),
      });
    } catch (err) {
      // Source-level error isolation: DO NOT advance committed cursor/etag/hash/pending queues on failure
      const nextFailures = (existingCheckpoint?.consecutiveFailures ?? 0) + 1;
      const retryAfterIso = new Date(
        nowMs + computeExponentialBackoffMs(nextFailures)
      ).toISOString();
      const errorMessage = err instanceof Error ? err.message : 'Unexpected ingestion persistence error';

      try {
        await saveIngestionCheckpointInFirestore(
          {
            sourceId: source.id,
            lastRunId: existingCheckpoint?.lastRunId ?? null,
            lastCursor: existingCheckpoint?.lastCursor ?? null,
            lastEtag: existingCheckpoint?.lastEtag ?? null,
            lastModifiedHeader: existingCheckpoint?.lastModifiedHeader ?? null,
            lastPublishedMarker: existingCheckpoint?.lastPublishedMarker ?? null,
            lastRecordHash: existingCheckpoint?.lastRecordHash ?? null,
            seenExternalPostingMarkers: existingCheckpoint?.seenExternalPostingMarkers,
            lastSnapshotExternalIds: existingCheckpoint?.lastSnapshotExternalIds,
            pendingBatchExternalIds: existingCheckpoint?.pendingBatchExternalIds,
            pendingEnrichmentExternalIds: existingCheckpoint?.pendingEnrichmentExternalIds,
            ...(atsRecovery ? { atsRecovery } : {}),
            dailyRequestDateUtc: todayUtc,
            dailyRequestCount: attemptedDailyCount,
            circuitBreakerOpenUntilIso: existingCheckpoint?.circuitBreakerOpenUntilIso,
            consecutiveFailures: nextFailures,
            retryAfterIso,
            lastErrorCode: 'PERSISTENCE_OR_RUNTIME_ERROR',
            lastErrorSummary: errorMessage,
            lastSuccessAt: existingCheckpoint?.lastSuccessAt ?? null,
            updatedAt: startedAt,
          },
          { db }
        );
      } catch {
        // Best-effort failure checkpoint update; do not mask original error or abort sibling sources
      }
      if (!targetedMode) await syncDurableSourceOutcomeInFirestore({
        db,
        source,
        succeeded: false,
        consecutiveFailures: nextFailures,
        errorSummary: errorMessage,
        syncedAtIso: startedAt,
      });

      sourcesFailed += 1;
      sourceOutcomes.push({
        sourceId: source.id,
        sourceName: source.name,
        status: 'failed',
        fetchedCount: 0,
        capturedRawCount: 0,
        stagedNewCount: 0,
        stagedMaterialChangeCount: 0,
        skippedUnchangedCount: 0,
        rejectedMalformedCount: 0,
        checkpointAdvanced: false,
        errorCode: 'PERSISTENCE_OR_RUNTIME_ERROR',
        errorMessage,
        retryAfterIso,
        durationMs: Math.max(0, Date.now() - sourceStartMs),
      });
    }
  }

  const runRecord: DurableIngestionRunRecord = {
    id: runId,
    triggeredBy: options.triggeredBy || 'system-worker',
    triggerType: options.triggerType || 'manual_admin',
    startedAt,
    completedAt: new Date().toISOString(),
    maxSourcesPerBatch,
    maxRecordsPerSource,
    sourcesEvaluated: candidateSources.length,
    sourcesSucceeded,
    sourcesFailed,
    sourcesSkipped,
    totalDiscoveredInFeed,
    totalExcludedForAudience,
    totalExcludedForGeography,
    totalExcludedForExperience,
    totalDeduplicatedExisting,
    totalFlaggedClosed,
    totalDeferredBatch,
    totalDeferredEnrichment,
    totalIncompleteEnrichment,
    totalRetryCount,
    totalStagedNew,
    totalStagedMaterialChanges,
    totalSkippedUnchanged,
    totalRejectedMalformed,
    autoPublishPolicyEnabled: INGESTION_AUTO_PUBLISH_POLICY_ENABLED,
    sourceOutcomes,
  };

  try {
    await saveIngestionRunInFirestore(runRecord, { db });
  } catch {
    // Run log failure must not conceal source outcomes
  }

  return runRecord;
}

// =============================================================================
// Authoritative Moderation Review -> 01B.06A Publication Bridge
// =============================================================================

export interface ReviewStagingItemInput {
  stagingId: string;
  decision: 'approve_and_publish' | 'reject';
  reason?: string;
  verificationStatus?: OpportunityRecord['verificationStatus'];
  verificationMethod?: string;
  verificationNotes?: string;
  expectedUpdatedAt?: string | null;
  expectedMaterialChangeHash?: string | null;
  expectedAtsEvidenceToken?: string;
  fieldOverrides?: Partial<{
    title: string;
    organization: string;
    summary: string;
    deadline: string;
    deadlineExactAt: string;
    compensation: string;
    officialUrl: string;
    applicationUrl: string;
    location: string;
    assessmentDate: string;
    applicationFee: string;
  }>;
}

const SYNTHETIC_VERIFICATION_METHOD_PATTERNS = [
  /^manual official source verification from moderation console$/i,
  /^manual official source verification from governed ingestion$/i,
  /^manual official source check$/i,
];

function deriveCanonicalOppIdForNewDiscovery(ingestionIdentityId: string): string {
  const normalized = ingestionIdentityId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `opp-${normalized}`.slice(0, 120);
}

function assertStagingPreconditions(
  staging: DurableIngestionStagingItem,
  input: ReviewStagingItemInput
): void {
  if (staging.status !== 'pending_review') {
    throw new CatalogueServiceError(
      'CONFLICT',
      `Ingestion staging item "${staging.id}" is already in "${staging.status}" state.`,
      409
    );
  }
  if (
    input.expectedUpdatedAt &&
    staging.updatedAt !== input.expectedUpdatedAt
  ) {
    throw new CatalogueServiceError(
      'CONFLICT',
      `Staging item "${staging.id}" changed since it was loaded. Refresh the moderation queue before acting.`,
      409
    );
  }
  if (
    input.expectedMaterialChangeHash !== undefined &&
    staging.materialChangeHash !== input.expectedMaterialChangeHash
  ) {
    throw new CatalogueServiceError(
      'CONFLICT',
      `Material changes on "${staging.id}" updated since you opened it. Refresh to inspect the latest diff.`,
      409
    );
  }
}

/**
 * Authoritative human moderation bridge between private `/ingestionStagingItems`
 * and the 01B.06A publication API (`upsertAdminOpportunityServer`).
 *
 * - `approve_and_publish` strictly requires `publish_opportunity` (`admin`/`super_admin`),
 *   explicit verificationStatus (`officially_verified` or `verified_third_party`),
 *   non-synthetic `verificationMethod`, and `verificationNotes` (>= 5 chars).
 * - Executes opportunity publish, public projection sync, audit event write, and
 *   staging status transition inside a single atomic Firestore transaction with
 *   optimistic concurrency & duplicate-canonical protection.
 * - `reject` requires `approve_reject_opportunity` (`moderator`/`admin`/`super_admin`)
 *   and an explicit reason (>= 5 chars), leaving `/opportunities` and `/publicOpportunities` untouched.
 */
export async function reviewAndPublishStagingItemServer(
  actor: VerifiedServerIdentity | null | undefined,
  input: ReviewStagingItemInput,
  options: { db?: Firestore | null; nowIso?: string } = {}
): Promise<{
  stagingItem: DurableIngestionStagingItem;
  publishedOpportunity: OpportunityRecord | null;
  publicProjectionSynced: boolean;
  auditEventId: string;
}> {
  if (!actor || !actor.uid || !actor.emailVerified || !actor.email) {
    throw new CatalogueServiceError(
      'UNAUTHENTICATED',
      'Verified administrative authentication is required.',
      401
    );
  }
  if (actor.roleStorageAvailable === false) {
    throw new CatalogueServiceError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      'Administrative role verification storage is unavailable.',
      503
    );
  }

  if (input.decision !== 'approve_and_publish' && input.decision !== 'reject') {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      'Decision must be explicitly "approve_and_publish" or "reject".',
      400
    );
  }

  const requiredPerm =
    input.decision === 'approve_and_publish'
      ? 'publish_opportunity'
      : 'approve_reject_opportunity';

  if (actor.adminRole === 'none' || !hasAdminPermission(actor.adminRole, requiredPerm)) {
    throw new CatalogueServiceError(
      'FORBIDDEN',
      `Administrative permission "${requiredPerm}" is required for staging decision "${input.decision}".`,
      403
    );
  }

  const db = getDbOrThrow(options.db);
  const nowIso = options.nowIso ?? new Date().toISOString();

  const stagingItem = await getStagingItemFromFirestore(input.stagingId, { db });
  if (!stagingItem) {
    throw new CatalogueServiceError(
      'NOT_FOUND',
      `Ingestion staging item "${input.stagingId}" was not found.`,
      404
    );
  }

  assertStagingPreconditions(stagingItem, input);

  if (input.decision === 'reject') {
    const reason = cleanText(input.reason || '');
    if (reason.length < 5) {
      throw new CatalogueServiceError(
        'VALIDATION_ERROR',
        'Rejecting a staged ingestion item requires a reason of at least 5 characters.',
        400
      );
    }

    const auditEventId = `aud-${randomUUID()}`;
    const stagingRef = db.collection(FIRESTORE_INGESTION_STAGING_COLLECTION).doc(stagingItem.id);

    const updatedStaging = await db.runTransaction(async (tx) => {
      const snap = await tx.get(stagingRef);
      if (!snap.exists) {
        throw new CatalogueServiceError(
          'NOT_FOUND',
          `Ingestion staging item "${stagingItem.id}" was not found.`,
          404
        );
      }
      const fresh = snap.data() as DurableIngestionStagingItem;
      assertStagingPreconditions(fresh, input);

      const nextStaging: DurableIngestionStagingItem = {
        ...fresh,
        status: 'rejected',
        reviewedByUid: actor.uid,
        reviewedByEmail: actor.email!,
        reviewedAt: nowIso,
        reviewDecisionReason: reason,
        updatedAt: nowIso,
      };
      tx.set(stagingRef, nextStaging);
      tx.set(db.collection('adminAuditLogs').doc(auditEventId), {
        id: auditEventId,
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.adminRole,
        action: 'ingestion_staging_rejected',
        targetEntityType: 'ingestion_staging_item',
        targetEntityId: stagingItem.id,
        targetLabel: `${fresh.proposedOpportunity.title} (${fresh.sourceName})`,
        previousState: 'pending_review',
        newState: 'rejected',
        reason,
        timestamp: nowIso,
      });
      return nextStaging;
    });

    return {
      stagingItem: updatedStaging,
      publishedOpportunity: null,
      publicProjectionSynced: false,
      auditEventId,
    };
  }

  if (
    input.verificationStatus !== 'officially_verified' &&
    input.verificationStatus !== 'verified_third_party'
  ) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      'Publishing a staged item requires explicit verificationStatus ("officially_verified" or "verified_third_party").',
      400
    );
  }
  const verificationMethod = cleanText(input.verificationMethod || '');
  if (
    verificationMethod.length < 3 ||
    SYNTHETIC_VERIFICATION_METHOD_PATTERNS.some((rx) => rx.test(verificationMethod))
  ) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      'Provide a concrete non-default verificationMethod describing how the official source was checked.',
      400
    );
  }
  const verificationNotes = cleanText(input.verificationNotes || '');
  if (verificationNotes.length < 5) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      'Provide verificationNotes (minimum 5 characters) recording concrete evidence checked.',
      400
    );
  }

  // Approve & publish strictly via 01B.06A `upsertAdminOpportunityServer`
  const mergedProposal = {
    ...stagingItem.proposedOpportunity,
    ...(input.fieldOverrides?.title ? { title: input.fieldOverrides.title } : {}),
    ...(input.fieldOverrides?.organization ? { organization: input.fieldOverrides.organization } : {}),
    ...(input.fieldOverrides?.summary ? { summary: input.fieldOverrides.summary } : {}),
    ...(input.fieldOverrides?.deadline ? { deadline: input.fieldOverrides.deadline } : {}),
    ...(input.fieldOverrides?.deadlineExactAt
      ? { deadlineExactAt: input.fieldOverrides.deadlineExactAt }
      : {}),
    ...(input.fieldOverrides?.compensation ? { compensation: input.fieldOverrides.compensation } : {}),
    ...(input.fieldOverrides?.officialUrl ? { officialUrl: input.fieldOverrides.officialUrl } : {}),
    ...(input.fieldOverrides?.applicationUrl ? { applicationUrl: input.fieldOverrides.applicationUrl } : {}),
    ...(input.fieldOverrides?.location ? { location: input.fieldOverrides.location } : {}),
    ...(input.fieldOverrides?.assessmentDate
      ? { assessmentDate: input.fieldOverrides.assessmentDate }
      : {}),
    ...(input.fieldOverrides?.applicationFee
      ? { applicationFee: input.fieldOverrides.applicationFee }
      : {}),
  };

  const needsAtsEvidence = requiresAtsPublicationEvidence(stagingItem);
  if (needsAtsEvidence && (Object.keys(mergedProposal) as Array<keyof typeof mergedProposal>).some(
    (key) => mergedProposal[key] !== stagingItem.proposedOpportunity[key],
  )) {
    throw new CatalogueServiceError('CONFLICT', 'ATS field overrides must be staged and reassessed before publication.', 409);
  }
  const publishedForAts = needsAtsEvidence
    ? (await loadExistingOpportunitiesBounded(db)).filter((opp) => opp.status === 'published')
    : [];

  const targetOppId =
    stagingItem.targetOpportunityId ||
    deriveCanonicalOppIdForNewDiscovery(stagingItem.ingestionIdentityId);
  const stagingRef = db.collection(FIRESTORE_INGESTION_STAGING_COLLECTION).doc(stagingItem.id);
  let committedStaging: DurableIngestionStagingItem | null = null;
  let latestStagingInTx: DurableIngestionStagingItem = stagingItem;

  const decisionReason =
    cleanText(input.reason || '') ||
    `Approved from durable ingestion staging item ${stagingItem.id} (${stagingItem.proposalKind})`;

  const publishRes = await upsertAdminOpportunityServer(
    actor,
    {
      id: targetOppId,
      ...mergedProposal,
      targetStatus: 'published',
      verificationStatus: input.verificationStatus,
      verificationMethod,
      verificationNotes,
      primarySourceId: stagingItem.sourceId,
      reason: decisionReason,
    },
    {
      db,
      nowIso,
      requirePublicProjectionOnPublish: true,
      extraOppFields: {
        ingestionIdentityId: stagingItem.ingestionIdentityId,
        lastIngestionStagingId: stagingItem.id,
      },
      withinTransaction: {
        readBeforeWrite: async ({ tx, existingData }) => {
          const freshSnap = await tx.get(stagingRef);
          if (!freshSnap.exists) {
            throw new CatalogueServiceError(
              'NOT_FOUND',
              `Ingestion staging item "${stagingItem.id}" was not found.`,
              404
            );
          }
          const fresh = freshSnap.data() as DurableIngestionStagingItem;
          assertStagingPreconditions(fresh, input);

          // The payload was assembled outside this transaction. Even if the client
          // did not send optional revision preconditions, never publish an older
          // payload after ingestion has changed the staged record.
          if (
            fresh.updatedAt !== stagingItem.updatedAt ||
            fresh.contentHashSha256 !== stagingItem.contentHashSha256 ||
            fresh.materialChangeHash !== stagingItem.materialChangeHash
          ) {
            throw new CatalogueServiceError(
              'CONFLICT',
              'The staging revision changed during publication. Reload and review the current proposal.',
              409
            );
          }

          // A newer raw capture can invalidate a material-change proposal without
          // changing that proposal's deterministic ID. Read the raw record in the
          // same transaction so concurrent ingestion cannot bypass this check.
          // Retain the existing explicit-evidence review path for legacy records
          // that have no raw document; automated evidence assessment flags these.
          const rawRef = db.collection(FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION)
            .doc(fresh.ingestionIdentityId);
          const rawSnap = await tx.get(rawRef);
          if (rawSnap.exists) {
            const raw = rawSnap.data() as DurableRawRecordDocument;
            if (
              !raw.contentHashSha256 ||
              !fresh.contentHashSha256 ||
              raw.contentHashSha256 !== fresh.contentHashSha256 ||
              raw.ingestionIdentityId !== fresh.ingestionIdentityId ||
              raw.sourceId !== fresh.sourceId ||
              (raw.externalRecordId ?? null) !== (fresh.externalRecordId ?? null) ||
              raw.extractionValidationStatus === 'rejected_malformed'
            ) {
              throw new CatalogueServiceError(
                'CONFLICT',
                'The staging proposal no longer matches the current valid raw capture. Review the latest ingestion record instead.',
                409
              );
            }
          }

          if (requiresAtsPublicationEvidence(fresh)) {
            const { evaluateAtsPublicationGate } = await import('@/lib/ingestion/ats-publication-gate');
            const { FIRESTORE_EVIDENCE_VERIFICATION_COLLECTION, buildEvidenceAssessmentDocId } =
              await import('@/lib/ingestion/evidence-assessment-service');
            const [sourceSnap, assessmentSnap] = await Promise.all([
              tx.get(db.collection(FIRESTORE_SOURCES_COLLECTION).doc(fresh.sourceId)),
              tx.get(db.collection(FIRESTORE_EVIDENCE_VERIFICATION_COLLECTION).doc(buildEvidenceAssessmentDocId('staging_item', fresh.id))),
            ]);
            const canonical = fresh.targetOpportunityId && existingData
              ? readCatalogueRecord(targetOppId, existingData, { allowDraftStatus: true }) : null;
            const gate = evaluateAtsPublicationGate({
              stagingItem: fresh,
              rawRecord: rawSnap.exists ? rawSnap.data() as DurableRawRecordDocument : null,
              sourceRecord: sourceSnap.exists ? sourceSnap.data() as DurableSourceDocument : null,
              canonicalOpportunity: canonical,
              publishedOpportunities: publishedForAts,
              previousAssessment: assessmentSnap.exists ? assessmentSnap.data() as PersistedVerificationAssessment : null,
              nowIso,
            }, { uid: actor.uid, email: actor.email! });
            if (!gate.allowed || (input.expectedAtsEvidenceToken && input.expectedAtsEvidenceToken !== gate.token)) {
              throw new CatalogueServiceError('CONFLICT', gate.allowed ? 'ATS evidence changed after owner review. Refresh the manifest.' : gate.reason, 409);
            }
          }

          latestStagingInTx = fresh;

          if (
            !fresh.targetOpportunityId &&
            existingData &&
            existingData.status === 'published' &&
            existingData.ingestionIdentityId === fresh.ingestionIdentityId
          ) {
            throw new CatalogueServiceError(
              'CONFLICT',
              `An approved canonical opportunity ("${targetOppId}") already exists for this ingestion identity. Refresh queues instead of creating a duplicate.`,
              409
            );
          }

          if (fresh.proposalKind === 'material_change_proposal' && !fresh.targetOpportunityId) {
            throw new CatalogueServiceError(
              'CONFLICT',
              `Material change proposal "${fresh.id}" is missing targetOpportunityId and cannot be applied safely.`,
              409
            );
          }
        },
        writeWithOpportunity: ({ tx, opportunity, auditEventId }) => {
          const nextStaging: DurableIngestionStagingItem = {
            ...latestStagingInTx,
            status: 'approved_published',
            reviewedByUid: actor.uid,
            reviewedByEmail: actor.email!,
            reviewedAt: nowIso,
            reviewDecisionReason: decisionReason,
            publishedOpportunityId: opportunity.id,
            publicationAuditEventId: auditEventId,
            updatedAt: nowIso,
          };
          tx.set(stagingRef, nextStaging);
          committedStaging = nextStaging;
        },
      },
    }
  );

  return {
    stagingItem: committedStaging || stagingItem,
    publishedOpportunity: publishRes.opportunity,
    publicProjectionSynced: publishRes.publicProjectionSynced,
    auditEventId: publishRes.auditEventId,
  };
}
