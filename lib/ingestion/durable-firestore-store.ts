/**
 * EligibleIQ — Durable Firestore Ingestion Store (Prompt 01B.07B)
 *
 * Server-only authoritative Firestore datastore for:
 * - `/sources/{sourceId}` — Authoritative source registry & connector configs
 * - `/ingestionCheckpoints/{sourceId}` — Per-source resumable checkpoints & retry backoff
 * - `/ingestionRuns/{runId}` — Per-batch / per-source diagnostics & error isolation logs
 * - `/ingestionRawRecords/{ingestionIdentityId}` — Private raw capture, content hashes & validation results
 * - `/ingestionStagingItems/{stagingId}` — Private pending_review staging & material-change proposals
 *
 * All collections are strictly private (admin/server-only; never exposed to guests or students).
 * Never writes directly to `/opportunities` or `/publicOpportunities`.
 */

import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import type { ApiErrorCode } from '@/lib/backend/core/api-utils';
import type { OpportunityRecord } from '@/lib/opportunities-data';
import type {
  SourceLifecycleState,
  SourceRegistryRecord,
} from '@/lib/ingestion/source-registry';
import type {
  ConnectorType,
  SourceConnectorConfig,
} from '@/lib/ingestion/connectors/connector-registry';
import {
  canonicalizeUrl,
  cleanText,
  normalizeOrganizationKey,
  normalizeTitleKey,
} from '@/lib/ingestion/normalization';

export const FIRESTORE_SOURCES_COLLECTION = 'sources';
export const FIRESTORE_INGESTION_CHECKPOINTS_COLLECTION = 'ingestionCheckpoints';
export const FIRESTORE_INGESTION_RUNS_COLLECTION = 'ingestionRuns';
export const FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION = 'ingestionRawRecords';
export const FIRESTORE_INGESTION_STAGING_COLLECTION = 'ingestionStagingItems';

const DOC_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const DEFAULT_SCAN_LIMIT = 300;

export class DurableIngestionStoreError extends Error {
  constructor(
    public readonly code: ApiErrorCode,
    message: string,
    public readonly statusCode = 500
  ) {
    super(message);
    this.name = 'DurableIngestionStoreError';
  }
}

export type DurableSourceDocument = SourceRegistryRecord & {
  connectorConfig?: SourceConnectorConfig;
};

export interface DurableIngestionCheckpoint {
  sourceId: string;
  lastRunId: string | null;
  lastCursor: string | null;
  lastEtag: string | null;
  lastModifiedHeader: string | null;
  lastPublishedMarker: string | null;
  lastRecordHash: string | null;
  seenExternalPostingMarkers?: Record<string, string>;
  lastSnapshotExternalIds?: string[];
  pendingBatchExternalIds?: string[];
  pendingEnrichmentExternalIds?: string[];
  dailyRequestDateUtc?: string | null;
  dailyRequestCount?: number;
  circuitBreakerOpenUntilIso?: string | null;
  consecutiveFailures: number;
  retryAfterIso: string | null;
  lastErrorCode: string | null;
  lastErrorSummary: string | null;
  lastSuccessAt: string | null;
  updatedAt: string;
}

export interface DurableIngestionSourceOutcome {
  sourceId: string;
  sourceName: string;
  connectorType?: ConnectorType | null;
  status: 'succeeded' | 'skipped_unapproved' | 'skipped_backoff' | 'not_modified' | 'failed';
  fetchedCount: number;
  capturedRawCount: number;
  stagedNewCount: number;
  stagedMaterialChangeCount: number;
  skippedUnchangedCount: number;
  rejectedMalformedCount: number;
  totalDiscoveredInFeed?: number;
  excludedForAudienceCount?: number;
  excludedForGeographyCount?: number;
  excludedForExperienceCount?: number;
  deduplicatedExistingCount?: number;
  flaggedClosedCount?: number;
  deferredBatchCount?: number;
  deferredEnrichmentCount?: number;
  incompleteEnrichmentCount?: number;
  retryCount?: number;
  fetchAttempts?: number;
  httpOutcomes?: Record<string, number>;
  snapshotComplete?: boolean;
  snapshotFingerprint?: string | null;
  checkpointAdvanced: boolean;
  errorCode: string | null;
  errorMessage: string | null;
  retryAfterIso: string | null;
  durationMs: number;
}

export interface DurableIngestionRunRecord {
  id: string;
  triggeredBy: string;
  triggerType: 'scheduled_worker' | 'manual_admin';
  startedAt: string;
  completedAt: string;
  maxSourcesPerBatch: number;
  maxRecordsPerSource: number;
  sourcesEvaluated: number;
  sourcesSucceeded: number;
  sourcesFailed: number;
  sourcesSkipped: number;
  totalDiscoveredInFeed?: number;
  totalExcludedForAudience?: number;
  totalExcludedForGeography?: number;
  totalExcludedForExperience?: number;
  totalDeduplicatedExisting?: number;
  totalFlaggedClosed?: number;
  totalDeferredBatch?: number;
  totalDeferredEnrichment?: number;
  totalIncompleteEnrichment?: number;
  totalRetryCount?: number;
  totalStagedNew: number;
  totalStagedMaterialChanges: number;
  totalSkippedUnchanged: number;
  totalRejectedMalformed: number;
  autoPublishPolicyEnabled?: false;
  sourceOutcomes: DurableIngestionSourceOutcome[];
}

export interface DurableRawRecordDocument {
  ingestionIdentityId: string;
  sourceId: string;
  sourceName: string;
  externalRecordId: string | null;
  sourceUrl: string;
  canonicalUrl: string;
  canonicalFingerprint: string;
  contentHashSha256: string;
  firstDiscoveredAt: string;
  lastSeenAt: string;
  lastContentChangedAt: string;
  observationCount: number;
  rawTitle: string;
  rawOrganization: string;
  rawDeadlineText: string;
  rawDescription: string;
  rawApplicationUrl: string;
  rawEligibilityText: string;
  rawCompensationText: string;
  rawLocationText: string;
  rawCategoryHint: string;
  minimalSnippetText: string;
  extractionVersion: string;
  schemaVersion: string;
  taxonomyVersion: string;
  geminiAssisted: boolean;
  extractionValidationStatus: 'valid' | 'rejected_malformed';
  extractionValidationErrors: string[];
  lastRunId: string;
  updatedAt: string;
}

export interface DurableMaterialChangeEntry {
  field:
    | 'deadline'
    | 'assessmentDate'
    | 'applicationFee'
    | 'compensation'
    | 'eligibility'
    | 'experience'
    | 'location'
    | 'workMode'
    | 'category'
    | 'applicationUrl'
    | 'officialUrl'
    | 'title'
    | 'summary';
  previousValue: string;
  proposedValue: string;
  severity: 'critical' | 'high' | 'medium';
}

export type DurableStagingProposalKind =
  | 'new_discovery'
  | 'material_change_proposal'
  | 'closure_detected_proposal';
export type DurableStagingStatus = 'pending_review' | 'approved_published' | 'rejected' | 'superseded';

export interface DurableStagedOpportunityPayload {
  title: string;
  organization: string;
  canonicalOrganization?: string;
  category: OpportunityRecord['category'];
  classification: string;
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
  officialUrl: string;
  applicationUrl?: string;
  canonicalUrl?: string;
  sourceType: OpportunityRecord['sourceType'];
  sourceName: string;
  eligibilitySummary: string;
  openingDate?: string;
  assessmentDate?: string;
  applicationFee?: string;
}

export interface DurableIngestionStagingItem {
  id: string;
  ingestionIdentityId: string;
  proposalKind: DurableStagingProposalKind;
  status: DurableStagingStatus;
  targetOpportunityId: string | null;
  sourceId: string;
  sourceName: string;
  connectorType: ConnectorType;
  externalRecordId: string | null;
  canonicalUrl: string;
  contentHashSha256: string;
  materialChangeHash: string | null;
  enrichmentStatus?: 'complete' | 'incomplete_title_summary_only';
  sourcePermissionStatus?: string;
  provenance: {
    sourceId: string;
    sourceName: string;
    sourceCategory: string;
    officialWebsiteUrl: string;
    firstDiscoveredAt: string;
    lastSeenAt: string;
    extractionVersion: string;
    schemaVersion: string;
    taxonomyVersion: string;
    geminiAssisted: boolean;
    contentHashSha256: string;
  };
  validation: {
    schemaValid: boolean;
    issues: string[];
    linkVerificationStatus: string;
    duplicateMatchType: 'none' | 'exact_canonical_url' | 'exact_identity' | 'high_similarity_match';
    duplicateSimilarityScore: number;
    matchedOpportunityId: string | null;
  };
  qualityReport: {
    overallScore: number;
    qualityTier: string;
    blockingIssues: string[];
    warningIssues: string[];
  };
  materialChanges: DurableMaterialChangeEntry[];
  audienceRelevance?: {
    category: string;
    audienceRelevance?: string;
    relevanceConfidence?: number;
    eligibleForStudentStaging: boolean;
    geographicStatus: string;
    roleDomain: string;
    employmentType: string;
    internshipTypeAndDuration: string | null;
    explicitlyAcceptsFreshers: boolean;
    availabilityVerificationStatus?: string;
    eligibilityVerificationStatus?: string;
    eligibilityEvidenceExcerpts?: string[];
    reasons: string[];
  };
  evidenceSummary?: {
    officialIdentity: string;
    provenance: string;
    availabilityEvidence: string;
    eligibilityEvidence: string;
    eligibilityEvidenceExcerpts?: string[];
    unknownFields: string[];
    duplicateMatchSummary: string;
    materialChangesSummary: string;
    recommendedModerationAction: string;
  };
  proposedOpportunity: DurableStagedOpportunityPayload;
  reviewedByUid: string | null;
  reviewedByEmail: string | null;
  reviewedAt: string | null;
  reviewDecisionReason: string | null;
  publishedOpportunityId: string | null;
  publicationAuditEventId: string | null;
  createdAt: string;
  updatedAt: string;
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

function stripUndefined<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

export function assertValidFirestoreDocId(id: string, label: string): string {
  const trimmed = (id || '').trim();
  if (!trimmed || !DOC_ID_REGEX.test(trimmed)) {
    throw new DurableIngestionStoreError(
      'VALIDATION_ERROR',
      `Invalid ${label} identifier "${id}".`,
      400
    );
  }
  return trimmed;
}

/**
 * Generates a deterministic, stable Firestore ingestion identity ID using the source ID
 * and either a stable external record ID or a canonical URL / title+org fingerprint.
 */
export function computeDeterministicIngestionIdentity(params: {
  sourceId: string;
  externalRecordId?: string | null;
  canonicalUrl?: string | null;
  rawTitle?: string | null;
  rawOrganization?: string | null;
}): {
  ingestionIdentityId: string;
  canonicalFingerprint: string;
  identityBasis: 'external_id' | 'canonical_url' | 'title_org_fingerprint';
} {
  const sourceId = cleanText(params.sourceId).toLowerCase();
  const extRaw = cleanText(params.externalRecordId || '');
  const isSyntheticFallbackExtId =
    !extRaw ||
    /^api-item-\d+$/i.test(extRaw) ||
    /^manual-\d+$/i.test(extRaw);

  if (!isSyntheticFallbackExtId) {
    const fingerprint = `ext|${sourceId}|${extRaw.toLowerCase()}`;
    return {
      ingestionIdentityId: `ing_${sha256Hex(fingerprint).slice(0, 24)}`,
      canonicalFingerprint: fingerprint,
      identityBasis: 'external_id',
    };
  }

  const canon = params.canonicalUrl ? canonicalizeUrl(params.canonicalUrl) : null;
  if (canon && canon.isValid && canon.canonicalUrl) {
    const fingerprint = `url|${sourceId}|${canon.canonicalUrl.toLowerCase()}`;
    return {
      ingestionIdentityId: `ing_${sha256Hex(fingerprint).slice(0, 24)}`,
      canonicalFingerprint: fingerprint,
      identityBasis: 'canonical_url',
    };
  }

  const titleKey = normalizeTitleKey(params.rawTitle || '');
  const orgKey = normalizeOrganizationKey(params.rawOrganization || '');
  const fingerprint = `fp|${sourceId}|${orgKey}|${titleKey}`;
  return {
    ingestionIdentityId: `ing_${sha256Hex(fingerprint).slice(0, 24)}`,
    canonicalFingerprint: fingerprint,
    identityBasis: 'title_org_fingerprint',
  };
}

export function computeMaterialChangeHash(changes: DurableMaterialChangeEntry[]): string {
  const canonical = [...changes]
    .sort((a, b) => a.field.localeCompare(b.field))
    .map((c) => `${c.field}|${c.previousValue}=>${c.proposedValue}`)
    .join('\n');
  return sha256Hex(canonical);
}

/**
 * Generates a deterministic private staging document ID so unchanged re-ingestion
 * never creates duplicate moderation records.
 */
export function computeDeterministicStagingId(params: {
  proposalKind: DurableStagingProposalKind;
  ingestionIdentityId: string;
  targetOpportunityId?: string | null;
  materialChangeHash?: string | null;
}): string {
  if (params.proposalKind === 'material_change_proposal') {
    const basis = `chg|${params.targetOpportunityId || 'unknown'}|${params.ingestionIdentityId}|${params.materialChangeHash || ''}`;
    return `chg_${sha256Hex(basis).slice(0, 24)}`;
  }
  if (params.proposalKind === 'closure_detected_proposal') {
    const basis = `cls|${params.targetOpportunityId || 'unknown'}|${params.ingestionIdentityId}`;
    return `cls_${sha256Hex(basis).slice(0, 24)}`;
  }
  return `stg_${params.ingestionIdentityId}`;
}

// =============================================================================
// Authoritative Firestore Source Registry Operations (`/sources/{sourceId}`)
// =============================================================================

export async function listSourcesFromFirestore(options: {
  db?: Firestore | null;
  limit?: number;
  lifecycleState?: SourceLifecycleState;
} = {}): Promise<DurableSourceDocument[]> {
  const db = getDbOrThrow(options.db);
  const limit = Math.max(1, Math.min(options.limit ?? DEFAULT_SCAN_LIMIT, 2000));
  const snapshot = await db
    .collection(FIRESTORE_SOURCES_COLLECTION)
    .limit(limit)
    .get();

  const sources: DurableSourceDocument[] = [];
  for (const docSnap of snapshot.docs) {
    const data = docSnap.data() as Partial<DurableSourceDocument>;
    if (!data || typeof data !== 'object') continue;
    const record = { ...data, id: data.id || docSnap.id } as DurableSourceDocument;
    if (options.lifecycleState && record.lifecycleState !== options.lifecycleState) {
      continue;
    }
    sources.push(record);
  }
  return sources;
}

export async function getSourceFromFirestore(
  sourceId: string,
  options: { db?: Firestore | null } = {}
): Promise<DurableSourceDocument | null> {
  const validId = assertValidFirestoreDocId(sourceId, 'sourceId');
  const db = getDbOrThrow(options.db);
  const snap = await db.collection(FIRESTORE_SOURCES_COLLECTION).doc(validId).get();
  if (!snap.exists) return null;
  const data = snap.data() as Partial<DurableSourceDocument>;
  return { ...data, id: data.id || snap.id } as DurableSourceDocument;
}

export async function upsertSourceInFirestore(
  source: DurableSourceDocument,
  options: { db?: Firestore | null } = {}
): Promise<DurableSourceDocument> {
  const validId = assertValidFirestoreDocId(source.id, 'sourceId');
  const db = getDbOrThrow(options.db);
  const doc = stripUndefined({ ...source, id: validId });
  await db.collection(FIRESTORE_SOURCES_COLLECTION).doc(validId).set(doc);
  return doc;
}

/**
 * Atomically creates a `/sources/{sourceId}` document only if the deterministic ID does
 * not already exist. Guarantees existing verified or configured sources are never overwritten.
 */
export async function createSourceIfAbsentInFirestore(
  source: DurableSourceDocument,
  options: { db?: Firestore | null } = {}
): Promise<{ created: boolean; source: DurableSourceDocument }> {
  const validId = assertValidFirestoreDocId(source.id, 'sourceId');
  const db = getDbOrThrow(options.db);
  const candidateDoc = stripUndefined({ ...source, id: validId });

  return db.runTransaction(async (tx) => {
    const ref = db.collection(FIRESTORE_SOURCES_COLLECTION).doc(validId);
    const snap = await tx.get(ref);
    if (snap.exists) {
      const existingData = snap.data() as Partial<DurableSourceDocument>;
      return {
        created: false,
        source: { ...existingData, id: existingData.id || snap.id } as DurableSourceDocument,
      };
    }
    tx.set(ref, candidateDoc);
    return {
      created: true,
      source: candidateDoc,
    };
  });
}

// =============================================================================
// Resumable Ingestion Checkpoints (`/ingestionCheckpoints/{sourceId}`)
// =============================================================================

export async function getIngestionCheckpointFromFirestore(
  sourceId: string,
  options: { db?: Firestore | null } = {}
): Promise<DurableIngestionCheckpoint | null> {
  const validId = assertValidFirestoreDocId(sourceId, 'sourceId');
  const db = getDbOrThrow(options.db);
  const snap = await db
    .collection(FIRESTORE_INGESTION_CHECKPOINTS_COLLECTION)
    .doc(validId)
    .get();
  if (!snap.exists) return null;
  return snap.data() as DurableIngestionCheckpoint;
}

export async function saveIngestionCheckpointInFirestore(
  checkpoint: DurableIngestionCheckpoint,
  options: { db?: Firestore | null } = {}
): Promise<DurableIngestionCheckpoint> {
  const validId = assertValidFirestoreDocId(checkpoint.sourceId, 'sourceId');
  const db = getDbOrThrow(options.db);
  const sanitized = stripUndefined({ ...checkpoint, sourceId: validId });
  await db
    .collection(FIRESTORE_INGESTION_CHECKPOINTS_COLLECTION)
    .doc(validId)
    .set(sanitized);
  return sanitized;
}

export async function listIngestionCheckpointsFromFirestore(options: {
  db?: Firestore | null;
  limit?: number;
} = {}): Promise<DurableIngestionCheckpoint[]> {
  const db = getDbOrThrow(options.db);
  const limit = Math.max(1, Math.min(options.limit ?? DEFAULT_SCAN_LIMIT, 500));
  const snapshot = await db
    .collection(FIRESTORE_INGESTION_CHECKPOINTS_COLLECTION)
    .limit(limit)
    .get();
  return snapshot.docs.map((d) => {
    const data = d.data() as Partial<DurableIngestionCheckpoint>;
    return { ...data, sourceId: data.sourceId || d.id } as DurableIngestionCheckpoint;
  });
}

// =============================================================================
// Ingestion Runs & Diagnostics (`/ingestionRuns/{runId}`)
// =============================================================================

export async function saveIngestionRunInFirestore(
  run: DurableIngestionRunRecord,
  options: { db?: Firestore | null } = {}
): Promise<DurableIngestionRunRecord> {
  const validId = assertValidFirestoreDocId(run.id, 'runId');
  const db = getDbOrThrow(options.db);
  const sanitized = stripUndefined({ ...run, id: validId });
  await db.collection(FIRESTORE_INGESTION_RUNS_COLLECTION).doc(validId).set(sanitized);
  return sanitized;
}

export async function listIngestionRunsFromFirestore(options: {
  db?: Firestore | null;
  limit?: number;
} = {}): Promise<DurableIngestionRunRecord[]> {
  const db = getDbOrThrow(options.db);
  const limit = Math.max(1, Math.min(options.limit ?? 50, 100));
  const snapshot = await db
    .collection(FIRESTORE_INGESTION_RUNS_COLLECTION)
    .limit(limit)
    .get();
  return snapshot.docs
    .map((d) => d.data() as DurableIngestionRunRecord)
    .sort((a, b) => {
      const aMs = Date.parse(a.completedAt || a.startedAt || '') || 0;
      const bMs = Date.parse(b.completedAt || b.startedAt || '') || 0;
      return bMs - aMs;
    });
}

// =============================================================================
// Private Raw Records & Private Review Staging (`/ingestionRawRecords`, `/ingestionStagingItems`)
// =============================================================================

export async function getRawRecordFromFirestore(
  ingestionIdentityId: string,
  options: { db?: Firestore | null } = {}
): Promise<DurableRawRecordDocument | null> {
  const validId = assertValidFirestoreDocId(ingestionIdentityId, 'ingestionIdentityId');
  const db = getDbOrThrow(options.db);
  const snap = await db
    .collection(FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION)
    .doc(validId)
    .get();
  if (!snap.exists) return null;
  return snap.data() as DurableRawRecordDocument;
}

export async function listRawRecordsFromFirestore(options: {
  db?: Firestore | null;
  sourceId?: string;
  limit?: number;
} = {}): Promise<DurableRawRecordDocument[]> {
  const db = getDbOrThrow(options.db);
  const limit = Math.max(1, Math.min(options.limit ?? 100, 250));
  const snapshot = await db
    .collection(FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION)
    .limit(limit)
    .get();
  const records = snapshot.docs.map((d) => d.data() as DurableRawRecordDocument);
  if (options.sourceId) {
    return records.filter((r) => r.sourceId === options.sourceId);
  }
  return records;
}

export async function getStagingItemFromFirestore(
  stagingId: string,
  options: { db?: Firestore | null } = {}
): Promise<DurableIngestionStagingItem | null> {
  const validId = assertValidFirestoreDocId(stagingId, 'stagingId');
  const db = getDbOrThrow(options.db);
  const snap = await db
    .collection(FIRESTORE_INGESTION_STAGING_COLLECTION)
    .doc(validId)
    .get();
  if (!snap.exists) return null;
  return snap.data() as DurableIngestionStagingItem;
}

export async function listStagingItemsFromFirestore(options: {
  db?: Firestore | null;
  sourceId?: string;
  status?: DurableStagingStatus;
  limit?: number;
} = {}): Promise<DurableIngestionStagingItem[]> {
  const db = getDbOrThrow(options.db);
  const limit = Math.max(1, Math.min(options.limit ?? 100, 250));
  const snapshot = await db
    .collection(FIRESTORE_INGESTION_STAGING_COLLECTION)
    .limit(limit)
    .get();
  return snapshot.docs
    .map((d) => d.data() as DurableIngestionStagingItem)
    .filter((item) => {
      if (options.sourceId && item.sourceId !== options.sourceId) return false;
      if (options.status && item.status !== options.status) return false;
      return true;
    })
    .sort((a, b) => {
      const aMs = Date.parse(a.updatedAt || a.createdAt || '') || 0;
      const bMs = Date.parse(b.updatedAt || b.createdAt || '') || 0;
      return bMs - aMs;
    });
}

/**
 * Atomically persists the raw discovered record and (when applicable) the private
 * pending_review staging item inside a single Firestore transaction.
 *
 * Guarantees:
 * - Preserves `firstDiscoveredAt` and increments `observationCount` across repeated runs.
 * - Unchanged content (`existingRaw.contentHashSha256 === incoming.contentHashSha256`) never
 *   creates duplicate moderation records when a staging record already exists or the published
 *   opportunity already matches.
 * - NEVER writes to `/opportunities` or `/publicOpportunities`.
 */
export async function persistRawAndStagingAtomically(params: {
  db?: Firestore | null;
  rawRecord: DurableRawRecordDocument;
  stagingItem: DurableIngestionStagingItem | null;
}): Promise<{
  rawRecord: DurableRawRecordDocument;
  stagingItem: DurableIngestionStagingItem | null;
  createdNewStaging: boolean;
  wasUnchangedNoOp: boolean;
}> {
  const db = getDbOrThrow(params.db);
  const rawId = assertValidFirestoreDocId(
    params.rawRecord.ingestionIdentityId,
    'ingestionIdentityId'
  );
  const stagingId = params.stagingItem
    ? assertValidFirestoreDocId(params.stagingItem.id, 'stagingId')
    : null;

  return db.runTransaction(async (tx) => {
    const rawRef = db.collection(FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION).doc(rawId);
    const existingRawSnap = await tx.get(rawRef);
    const existingRaw = existingRawSnap.exists
      ? (existingRawSnap.data() as DurableRawRecordDocument)
      : null;

    const stagingRef = stagingId
      ? db.collection(FIRESTORE_INGESTION_STAGING_COLLECTION).doc(stagingId)
      : null;
    const existingStagingSnap = stagingRef ? await tx.get(stagingRef) : null;
    const existingStaging =
      existingStagingSnap && existingStagingSnap.exists
        ? (existingStagingSnap.data() as DurableIngestionStagingItem)
        : null;

    const contentChanged =
      !existingRaw || existingRaw.contentHashSha256 !== params.rawRecord.contentHashSha256;

    const mergedRaw: DurableRawRecordDocument = stripUndefined({
      ...params.rawRecord,
      ingestionIdentityId: rawId,
      firstDiscoveredAt: existingRaw?.firstDiscoveredAt || params.rawRecord.firstDiscoveredAt,
      lastContentChangedAt: contentChanged
        ? params.rawRecord.lastSeenAt
        : existingRaw.lastContentChangedAt,
      observationCount: (existingRaw?.observationCount ?? 0) + 1,
    });

    tx.set(rawRef, mergedRaw);

    // If no staging item should be written (e.g. malformed extraction or unchanged published match)
    if (!params.stagingItem || !stagingRef) {
      return {
        rawRecord: mergedRaw,
        stagingItem: null,
        createdNewStaging: false,
        wasUnchangedNoOp: !contentChanged,
      };
    }

    // If an identical staging item already exists with the same content hash, do NOT duplicate or reset review status
    if (
      existingStaging &&
      existingStaging.contentHashSha256 === params.stagingItem.contentHashSha256 &&
      existingStaging.materialChangeHash === params.stagingItem.materialChangeHash
    ) {
      return {
        rawRecord: mergedRaw,
        stagingItem: existingStaging,
        createdNewStaging: false,
        wasUnchangedNoOp: true,
      };
    }

    // Always force private pending_review status on new or updated staging items — NEVER auto-publish
    const safeStaging: DurableIngestionStagingItem = stripUndefined({
      ...params.stagingItem,
      id: stagingId!,
      status: 'pending_review',
      provenance: {
        ...params.stagingItem.provenance,
        firstDiscoveredAt: mergedRaw.firstDiscoveredAt,
      },
      reviewedByUid: null,
      reviewedByEmail: null,
      reviewedAt: null,
      reviewDecisionReason: null,
      publishedOpportunityId: null,
      publicationAuditEventId: null,
      createdAt: existingStaging?.createdAt || params.stagingItem.createdAt,
    });

    tx.set(stagingRef, safeStaging);

    return {
      rawRecord: mergedRaw,
      stagingItem: safeStaging,
      createdNewStaging: !existingStaging,
      wasUnchangedNoOp: false,
    };
  });
}

export async function updateStagingItemReviewStatusInFirestore(params: {
  db?: Firestore | null;
  stagingId: string;
  status: DurableStagingStatus;
  reviewedByUid: string;
  reviewedByEmail: string;
  reviewedAt: string;
  reviewDecisionReason: string | null;
  publishedOpportunityId?: string | null;
  publicationAuditEventId?: string | null;
}): Promise<DurableIngestionStagingItem> {
  const db = getDbOrThrow(params.db);
  const validId = assertValidFirestoreDocId(params.stagingId, 'stagingId');

  return db.runTransaction(async (tx) => {
    const ref = db.collection(FIRESTORE_INGESTION_STAGING_COLLECTION).doc(validId);
    const snap = await tx.get(ref);
    if (!snap.exists) {
      throw new DurableIngestionStoreError(
        'NOT_FOUND',
        `Ingestion staging item "${validId}" was not found.`,
        404
      );
    }
    const existing = snap.data() as DurableIngestionStagingItem;
    const updated: DurableIngestionStagingItem = stripUndefined({
      ...existing,
      status: params.status,
      reviewedByUid: params.reviewedByUid,
      reviewedByEmail: params.reviewedByEmail,
      reviewedAt: params.reviewedAt,
      reviewDecisionReason: params.reviewDecisionReason,
      publishedOpportunityId:
        params.publishedOpportunityId !== undefined
          ? params.publishedOpportunityId
          : existing.publishedOpportunityId,
      publicationAuditEventId:
        params.publicationAuditEventId !== undefined
          ? params.publicationAuditEventId
          : existing.publicationAuditEventId,
      updatedAt: params.reviewedAt,
    });
    tx.set(ref, updated);
    return updated;
  });
}
