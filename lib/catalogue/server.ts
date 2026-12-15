import { randomUUID } from 'node:crypto';
import { FieldPath, type Firestore } from 'firebase-admin/firestore';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import type { ApiErrorCode, PaginationMeta } from '@/lib/backend/core/api-utils';
import { invalidateCacheNamespace } from '@/lib/backend/core/api-utils';
import { hasAdminPermission, type AdminPermission } from '@/lib/admin/admin-engine';
import {
  ACADEMIC_STAGES,
  OPPORTUNITY_CATEGORIES,
  isOpportunityDeadlineExpired,
  type OpportunityRecord,
} from '@/lib/opportunities-data';
import {
  ALLOWED_APPLICATION_CYCLE_TYPES,
  ALLOWED_AVAILABILITY_STATUSES,
  ALLOWED_COMPENSATION_TYPES,
  ALLOWED_DEADLINE_TYPES,
  ALLOWED_SOURCE_TYPES,
  ALLOWED_WORK_MODES,
  VERIFIED_STATUSES,
  buildLegacyReconciliationPlan,
  hasRecordedVerificationEvidence,
  isActionablePublicRecord,
  isLivePublicRecord,
  isSafeMetadataText,
  isSafePublicHttpUrl,
  isValidIsoCalendarDate,
  isValidIsoTimestamp,
  publicCatalogueRecord,
  readCatalogueRecord,
  type LegacyReconciliationPlanSummary,
} from './records';

const DOC_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
export const CATALOGUE_FIRESTORE_BATCH_SIZE = 250;
export const CATALOGUE_MAX_SCAN_RECORDS = 5000;
const LEGACY_MOCK_SCAN_LIMIT = 500;

interface BoundedQueryDoc {
  id: string;
  data: () => Record<string, unknown>;
}

interface CursorCapableQuery {
  orderBy?: (field: unknown, direction?: 'asc' | 'desc') => CursorCapableQuery;
  startAfter?: (...values: unknown[]) => CursorCapableQuery;
  limit: (n: number) => CursorCapableQuery;
  get: () => Promise<{ size: number; docs: BoundedQueryDoc[] }>;
}

/**
 * Reads a Firestore collection/query in deterministic, bounded cursor chunks ordered by
 * `FieldPath.documentId()` so catalogues larger than 500 records never fail while still
 * strictly prohibiting unbounded single reads or runaway memory growth.
 */
async function scanFirestoreQueryInBoundedBatches(
  baseQuery: CursorCapableQuery,
  options: {
    batchSize?: number;
    maxRecords?: number;
    label: string;
  }
): Promise<BoundedQueryDoc[]> {
  const batchSize = Math.max(25, Math.min(500, options.batchSize ?? CATALOGUE_FIRESTORE_BATCH_SIZE));
  const maxRecords = Math.max(batchSize, options.maxRecords ?? CATALOGUE_MAX_SCAN_RECORDS);

  const supportsCursorOrdering =
    typeof baseQuery.orderBy === 'function' &&
    typeof baseQuery.startAfter === 'function';

  if (!supportsCursorOrdering) {
    // Fallback strictly for minimal legacy mock DBs in tests that omit orderBy/startAfter
    const snap = await baseQuery.limit(LEGACY_MOCK_SCAN_LIMIT + 1).get();
    if (snap.size > LEGACY_MOCK_SCAN_LIMIT) {
      throw new CatalogueServiceError(
        'UPSTREAM_UNAVAILABLE',
        `${options.label} exceeds bounded single-page scan and requires cursor pagination.`,
        503
      );
    }
    return snap.docs;
  }

  const collected: BoundedQueryDoc[] = [];
  const seenIds = new Set<string>();
  let lastDocId: string | null = null;
  const maxChunks = Math.ceil(maxRecords / batchSize) + 1;

  for (let chunk = 0; chunk < maxChunks; chunk += 1) {
    let orderedQuery = baseQuery.orderBy!(FieldPath.documentId(), 'asc');
    if (lastDocId !== null) {
      orderedQuery = orderedQuery.startAfter!(lastDocId);
    }
    const snap = await orderedQuery.limit(batchSize).get();
    if (!snap.docs || snap.docs.length === 0) {
      break;
    }

    for (const docSnap of snap.docs) {
      if (seenIds.has(docSnap.id)) continue;
      seenIds.add(docSnap.id);
      collected.push(docSnap);
      if (collected.length > maxRecords) {
        throw new CatalogueServiceError(
          'UPSTREAM_UNAVAILABLE',
          `${options.label} exceeds bounded safety cap (${maxRecords} records); narrow query filters or enable indexed cursor partitioning.`,
          503
        );
      }
    }

    const nextCursorId = snap.docs[snap.docs.length - 1]?.id ?? null;
    if (!nextCursorId || nextCursorId === lastDocId || snap.docs.length < batchSize) {
      break;
    }
    lastDocId = nextCursorId;
  }

  return collected;
}

export class CatalogueServiceError extends Error {
  constructor(
    public readonly code: ApiErrorCode,
    message: string,
    public readonly statusCode?: number
  ) {
    super(message);
  }
}

function getDbOrThrow(dbOverride?: Firestore | null): Firestore {
  const db = dbOverride === undefined ? getFirebaseAdminFirestore() : dbOverride;
  if (!db) {
    throw new CatalogueServiceError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      'Opportunity catalogue storage is temporarily unavailable.',
      503
    );
  }
  return db;
}

function requireVerifiedActor(actor: VerifiedServerIdentity | null | undefined): VerifiedServerIdentity {
  if (!actor || !actor.uid || !DOC_ID_REGEX.test(actor.uid)) {
    throw new CatalogueServiceError('UNAUTHENTICATED', 'Authentication is required.', 401);
  }
  if (!actor.emailVerified || !actor.email) {
    throw new CatalogueServiceError(
      'FORBIDDEN',
      'A verified email identity is required for catalogue operations.',
      403
    );
  }
  return actor;
}

function requireAdminPerm(
  actor: VerifiedServerIdentity | null | undefined,
  permission: AdminPermission
): VerifiedServerIdentity {
  const verified = requireVerifiedActor(actor);
  if (verified.roleStorageAvailable === false) {
    throw new CatalogueServiceError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      'Administrative role verification storage is unavailable.',
      503
    );
  }
  if (verified.adminRole === 'none' || !hasAdminPermission(verified.adminRole, permission)) {
    throw new CatalogueServiceError(
      'FORBIDDEN',
      `Administrative permission "${permission}" is required.`,
      403
    );
  }
  return verified;
}

function cleanText(value: unknown, field: string, min: number, max: number): string {
  if (typeof value !== 'string') {
    throw new CatalogueServiceError('VALIDATION_ERROR', `Field "${field}" must be a string.`, 400);
  }
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      `Field "${field}" must be between ${min} and ${max} characters.`,
      400
    );
  }
  return trimmed;
}

function cleanOptionalText(value: unknown, field: string, max: number): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') {
    throw new CatalogueServiceError('VALIDATION_ERROR', `Field "${field}" must be a string.`, 400);
  }
  const trimmed = value.trim();
  if (trimmed.length > max) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      `Field "${field}" exceeds maximum length (${max}).`,
      400
    );
  }
  return trimmed || undefined;
}

function cleanStringList(
  value: unknown,
  field: string,
  maxItems: number,
  maxItemLen: number,
  required = false
): string[] {
  if (value === undefined) {
    if (required) {
      throw new CatalogueServiceError('VALIDATION_ERROR', `Field "${field}" is required.`, 400);
    }
    return [];
  }
  if (!Array.isArray(value) || value.length > maxItems) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      `Field "${field}" must be an array of at most ${maxItems} strings.`,
      400
    );
  }
  const normalized: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') {
      throw new CatalogueServiceError('VALIDATION_ERROR', `Field "${field}" must contain strings.`, 400);
    }
    const trimmed = item.trim();
    if (trimmed.length > maxItemLen) {
      throw new CatalogueServiceError(
        'VALIDATION_ERROR',
        `Entry in "${field}" exceeds ${maxItemLen} characters.`,
        400
      );
    }
    if (trimmed.length > 0 && !normalized.includes(trimmed)) {
      normalized.push(trimmed);
    }
  }
  if (required && normalized.length === 0) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      `Field "${field}" must contain at least one value.`,
      400
    );
  }
  return normalized;
}

function stripUndefined<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

export function validateOpportunityPayloadInput(input: Record<string, unknown>): {
  title: string;
  organization: string;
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
  applicationCycleType?: OpportunityRecord['applicationCycleType'];
  sourceEvidenceConflict?: string;
  evidenceFingerprint?: string;
  lastRevalidatedAt?: string;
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
  selectionProcess?: string;
  requiredDocuments?: string[];
  openingDate?: string;
  assessmentDate?: string;
  applicationFee?: string;
  applicationInstructions?: string;
  importantDates?: string;
  eligibleBranches?: string[];
  minCgpa?: number;
  minPercentage?: number;
  noActiveBacklogsRequired?: boolean;
  ambiguousEligibilityNote?: string;
} {
  if (input.isDemoData === true) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      'Synthetic demo opportunities cannot be persisted to the production catalogue.',
      400
    );
  }

  const title = cleanText(input.title, 'title', 3, 160);
  const organization = cleanText(input.organization, 'organization', 2, 120);
  const category = input.category as OpportunityRecord['category'];
  if (!OPPORTUNITY_CATEGORIES.includes(category)) {
    throw new CatalogueServiceError('VALIDATION_ERROR', 'Invalid opportunity category.', 400);
  }
  const classification = cleanText(input.classification || category, 'classification', 2, 40);
  const summary = cleanText(input.summary, 'summary', 10, 600);
  const location = cleanText(input.location, 'location', 2, 80);

  const workMode = input.workMode as OpportunityRecord['workMode'];
  if (!ALLOWED_WORK_MODES.includes(workMode)) {
    throw new CatalogueServiceError('VALIDATION_ERROR', 'Invalid work mode.', 400);
  }
  const compensation = cleanText(input.compensation, 'compensation', 1, 100);
  const compensationType = input.compensationType as OpportunityRecord['compensationType'];
  if (!ALLOWED_COMPENSATION_TYPES.includes(compensationType)) {
    throw new CatalogueServiceError('VALIDATION_ERROR', 'Invalid compensation type.', 400);
  }
  const deadline = cleanText(input.deadline, 'deadline', 2, 40);
  const deadlineExactAt = cleanOptionalText(input.deadlineExactAt, 'deadlineExactAt', 64);
  if (deadlineExactAt !== undefined && !isValidIsoTimestamp(deadlineExactAt)) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      'deadlineExactAt must be a valid ISO-8601 timestamp with timezone offset.',
      400
    );
  }
  const deadlineType = input.deadlineType as OpportunityRecord['deadlineType'];
  if (!ALLOWED_DEADLINE_TYPES.includes(deadlineType)) {
    throw new CatalogueServiceError('VALIDATION_ERROR', 'Invalid deadline type.', 400);
  }
  const rawAvailabilityStatus = cleanOptionalText(input.availabilityStatus, 'availabilityStatus', 64);
  let availabilityStatus: OpportunityRecord['availabilityStatus'];
  if (rawAvailabilityStatus !== undefined) {
    if (
      !ALLOWED_AVAILABILITY_STATUSES.includes(
        rawAvailabilityStatus as (typeof ALLOWED_AVAILABILITY_STATUSES)[number]
      )
    ) {
      throw new CatalogueServiceError('VALIDATION_ERROR', 'Invalid availabilityStatus.', 400);
    }
    availabilityStatus = rawAvailabilityStatus as OpportunityRecord['availabilityStatus'];
  }
  const rawCycleType = cleanOptionalText(input.applicationCycleType, 'applicationCycleType', 40);
  let applicationCycleType: OpportunityRecord['applicationCycleType'];
  if (rawCycleType !== undefined) {
    if (
      !ALLOWED_APPLICATION_CYCLE_TYPES.includes(
        rawCycleType as (typeof ALLOWED_APPLICATION_CYCLE_TYPES)[number]
      )
    ) {
      throw new CatalogueServiceError('VALIDATION_ERROR', 'Invalid applicationCycleType.', 400);
    }
    applicationCycleType = rawCycleType as OpportunityRecord['applicationCycleType'];
  }
  const sourceEvidenceConflict = cleanOptionalText(
    input.sourceEvidenceConflict,
    'sourceEvidenceConflict',
    600
  );
  const evidenceFingerprint = cleanOptionalText(
    input.evidenceFingerprint,
    'evidenceFingerprint',
    128
  );
  const lastRevalidatedAt = cleanOptionalText(input.lastRevalidatedAt, 'lastRevalidatedAt', 64);
  if (lastRevalidatedAt !== undefined && !isValidIsoTimestamp(lastRevalidatedAt)) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      'lastRevalidatedAt must be a valid ISO-8601 timestamp.',
      400
    );
  }

  const unknownEligibilityFields = cleanStringList(
    input.unknownEligibilityFields,
    'unknownEligibilityFields',
    12,
    40,
    false
  );
  const stagesMarkedUnknown = unknownEligibilityFields.some(
    (f) => f.toLowerCase() === 'stages' || f.toLowerCase() === 'eligiblestages'
  );

  const eligibleStages = cleanStringList(
    input.eligibleStages,
    'eligibleStages',
    10,
    40,
    !stagesMarkedUnknown && Array.isArray(input.eligibleStages) && input.eligibleStages.length > 0
  );
  if (
    eligibleStages.some(
      (s) => !ACADEMIC_STAGES.includes(s as OpportunityRecord['eligibleStages'][number])
    )
  ) {
    throw new CatalogueServiceError('VALIDATION_ERROR', 'Invalid academic stage value.', 400);
  }

  const eligibleDegrees = cleanStringList(input.eligibleDegrees, 'eligibleDegrees', 10, 60, false);

  if (!Array.isArray(input.eligibleBatches) || input.eligibleBatches.length > 10) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      'eligibleBatches must be an array of up to 10 graduation years.',
      400
    );
  }
  const eligibleBatches: number[] = [];
  for (const year of input.eligibleBatches) {
    if (typeof year !== 'number' || !Number.isInteger(year) || year < 2015 || year > 2040) {
      throw new CatalogueServiceError(
        'VALIDATION_ERROR',
        'eligibleBatches entries must be valid graduation years (2015-2040).',
        400
      );
    }
    if (!eligibleBatches.includes(year)) eligibleBatches.push(year);
  }

  let minExperienceMonths: number | undefined;
  if (
    input.minExperienceMonths !== undefined &&
    input.minExperienceMonths !== null &&
    input.minExperienceMonths !== ''
  ) {
    if (
      typeof input.minExperienceMonths !== 'number' ||
      !Number.isFinite(input.minExperienceMonths) ||
      !Number.isInteger(input.minExperienceMonths) ||
      input.minExperienceMonths < 0 ||
      input.minExperienceMonths > 120
    ) {
      throw new CatalogueServiceError(
        'VALIDATION_ERROR',
        'minExperienceMonths must be an integer between 0 and 120.',
        400
      );
    }
    minExperienceMonths = input.minExperienceMonths;
  }

  let maxExperienceMonths: number | null;
  if (input.maxExperienceMonths === null || input.maxExperienceMonths === undefined) {
    maxExperienceMonths = null;
  } else if (
    typeof input.maxExperienceMonths !== 'number' ||
    !Number.isFinite(input.maxExperienceMonths) ||
    !Number.isInteger(input.maxExperienceMonths) ||
    input.maxExperienceMonths < 0 ||
    input.maxExperienceMonths > 120
  ) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      'maxExperienceMonths must be null or an integer between 0 and 120.',
      400
    );
  } else {
    maxExperienceMonths = input.maxExperienceMonths;
  }

  const rawExpStatus = input.experienceRequirementStatus;
  let experienceRequirementStatus: OpportunityRecord['experienceRequirementStatus'];
  if (rawExpStatus !== undefined && rawExpStatus !== '') {
    if (!['zero_experience_explicit', 'explicit_range', 'unknown'].includes(String(rawExpStatus))) {
      throw new CatalogueServiceError(
        'VALIDATION_ERROR',
        'experienceRequirementStatus must be zero_experience_explicit, explicit_range, or unknown.',
        400
      );
    }
    experienceRequirementStatus = rawExpStatus as OpportunityRecord['experienceRequirementStatus'];
  } else if (maxExperienceMonths === null && minExperienceMonths === undefined) {
    experienceRequirementStatus = 'unknown';
  }

  if (
    minExperienceMonths !== undefined &&
    maxExperienceMonths !== null &&
    minExperienceMonths > maxExperienceMonths
  ) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      'minExperienceMonths cannot exceed maxExperienceMonths.',
      400
    );
  }
  if (
    experienceRequirementStatus === 'zero_experience_explicit' &&
    minExperienceMonths !== undefined &&
    minExperienceMonths > 0
  ) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      'Conflicting experience claim: zero_experience_explicit cannot be combined with minExperienceMonths > 0.',
      400
    );
  }
  if (experienceRequirementStatus === 'unknown' && maxExperienceMonths !== null) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      'Conflicting experience claim: unknown experience must set maxExperienceMonths to null (never 0).',
      400
    );
  }

  const requiredSkills = cleanStringList(input.requiredSkills, 'requiredSkills', 15, 50, false);
  const requiredExam = cleanOptionalText(input.requiredExam, 'requiredExam', 40) ?? 'None';

  const officialUrl = cleanText(input.officialUrl, 'officialUrl', 8, 300);
  if (!isSafePublicHttpUrl(officialUrl)) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      'A valid public http(s) officialUrl without credentials or private hostnames is required.',
      400
    );
  }

  const applicationUrl = cleanOptionalText(input.applicationUrl, 'applicationUrl', 300);
  if (applicationUrl && !isSafePublicHttpUrl(applicationUrl)) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      'applicationUrl must be a valid public http(s) URL.',
      400
    );
  }

  const canonicalUrl = cleanOptionalText(input.canonicalUrl, 'canonicalUrl', 300);
  if (canonicalUrl && !isSafePublicHttpUrl(canonicalUrl)) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      'canonicalUrl must be a valid public http(s) URL.',
      400
    );
  }

  const sourceType = input.sourceType as OpportunityRecord['sourceType'];
  if (!ALLOWED_SOURCE_TYPES.includes(sourceType)) {
    throw new CatalogueServiceError('VALIDATION_ERROR', 'Invalid sourceType.', 400);
  }
  const sourceName = cleanText(input.sourceName, 'sourceName', 2, 100);

  const selectionProcess = cleanOptionalText(input.selectionProcess, 'selectionProcess', 500);
  const requiredDocuments = cleanStringList(
    input.requiredDocuments,
    'requiredDocuments',
    15,
    100,
    false
  );
  const openingDate = cleanOptionalText(input.openingDate, 'openingDate', 40);
  const assessmentDate = cleanOptionalText(input.assessmentDate, 'assessmentDate', 20);
  if (assessmentDate !== undefined && !isValidIsoCalendarDate(assessmentDate)) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      'assessmentDate must be a valid YYYY-MM-DD calendar date.',
      400
    );
  }
  const applicationFee = cleanOptionalText(input.applicationFee, 'applicationFee', 160);
  if (applicationFee !== undefined && !isSafeMetadataText(applicationFee, 160)) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      'applicationFee contains unsupported or unsafe characters.',
      400
    );
  }
  const applicationInstructions = cleanOptionalText(
    input.applicationInstructions,
    'applicationInstructions',
    1500
  );
  if (
    applicationInstructions !== undefined &&
    !isSafeMetadataText(applicationInstructions, 1500)
  ) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      'applicationInstructions contains unsupported or unsafe characters.',
      400
    );
  }
  const importantDates = cleanOptionalText(input.importantDates, 'importantDates', 800);
  if (importantDates !== undefined && !isSafeMetadataText(importantDates, 800)) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      'importantDates contains unsupported or unsafe characters.',
      400
    );
  }
  const eligibleBranches = cleanStringList(
    input.eligibleBranches,
    'eligibleBranches',
    15,
    60,
    false
  );
  let minCgpa: number | undefined;
  if (input.minCgpa !== undefined && input.minCgpa !== null && input.minCgpa !== '') {
    if (typeof input.minCgpa !== 'number' || !Number.isFinite(input.minCgpa) || input.minCgpa < 0 || input.minCgpa > 10) {
      throw new CatalogueServiceError(
        'VALIDATION_ERROR',
        'minCgpa must be a number between 0 and 10.',
        400
      );
    }
    minCgpa = Number(input.minCgpa.toFixed(2));
  }
  let minPercentage: number | undefined;
  if (input.minPercentage !== undefined && input.minPercentage !== null && input.minPercentage !== '') {
    if (
      typeof input.minPercentage !== 'number' ||
      !Number.isFinite(input.minPercentage) ||
      input.minPercentage < 0 ||
      input.minPercentage > 100
    ) {
      throw new CatalogueServiceError(
        'VALIDATION_ERROR',
        'minPercentage must be a number between 0 and 100.',
        400
      );
    }
    minPercentage = Number(input.minPercentage.toFixed(2));
  }
  const noActiveBacklogsRequired =
    typeof input.noActiveBacklogsRequired === 'boolean'
      ? input.noActiveBacklogsRequired
      : undefined;
  const ambiguousEligibilityNote = cleanOptionalText(
    input.ambiguousEligibilityNote,
    'ambiguousEligibilityNote',
    400
  );

  return {
    title,
    organization,
    category,
    classification,
    summary,
    location,
    workMode,
    compensation,
    compensationType,
    deadline,
    ...(deadlineExactAt ? { deadlineExactAt } : {}),
    deadlineType,
    ...(availabilityStatus ? { availabilityStatus } : {}),
    ...(applicationCycleType ? { applicationCycleType } : {}),
    ...(sourceEvidenceConflict ? { sourceEvidenceConflict } : {}),
    ...(evidenceFingerprint ? { evidenceFingerprint } : {}),
    ...(lastRevalidatedAt ? { lastRevalidatedAt } : {}),
    eligibleStages: eligibleStages as OpportunityRecord['eligibleStages'],
    eligibleDegrees,
    eligibleBatches,
    ...(minExperienceMonths !== undefined ? { minExperienceMonths } : {}),
    maxExperienceMonths,
    ...(experienceRequirementStatus ? { experienceRequirementStatus } : {}),
    ...(unknownEligibilityFields.length > 0 ? { unknownEligibilityFields } : {}),
    requiredSkills,
    requiredExam,
    officialUrl,
    ...(applicationUrl ? { applicationUrl } : {}),
    ...(canonicalUrl ? { canonicalUrl } : {}),
    sourceType,
    sourceName,
    ...(selectionProcess ? { selectionProcess } : {}),
    ...(requiredDocuments.length > 0 ? { requiredDocuments } : {}),
    ...(openingDate ? { openingDate } : {}),
    ...(assessmentDate ? { assessmentDate } : {}),
    ...(applicationFee ? { applicationFee } : {}),
    ...(applicationInstructions ? { applicationInstructions } : {}),
    ...(importantDates ? { importantDates } : {}),
    ...(eligibleBranches.length > 0 ? { eligibleBranches } : {}),
    ...(minCgpa !== undefined ? { minCgpa } : {}),
    ...(minPercentage !== undefined ? { minPercentage } : {}),
    ...(noActiveBacklogsRequired !== undefined ? { noActiveBacklogsRequired } : {}),
    ...(ambiguousEligibilityNote ? { ambiguousEligibilityNote } : {}),
  };
}

/**
 * Loads the live public opportunity catalogue from authoritative Firestore.
 * Defaults to strict verification (`strictVerifiedOnly = true`) and excludes IST-expired
 * listings (`excludeExpired = true`) so student-facing discovery only returns verified,
 * currently actionable opportunities.
 * Never substitutes static fixtures or exposes private administrative metadata.
 */
export async function loadPublishedOpportunityCatalogue(
  options: {
    db?: Firestore | null;
    strictVerifiedOnly?: boolean;
    excludeExpired?: boolean;
    referenceDate?: Date | string;
    batchSize?: number;
    maxRecords?: number;
  } = {}
): Promise<OpportunityRecord[]> {
  const db = getDbOrThrow(options.db);
  const strictVerifiedOnly = options.strictVerifiedOnly !== false;
  const excludeExpired = options.excludeExpired !== false;
  const docs = await scanFirestoreQueryInBoundedBatches(
    db
      .collection('opportunities')
      .where('status', '==', 'published') as unknown as CursorCapableQuery,
    {
      batchSize: options.batchSize,
      maxRecords: options.maxRecords,
      label: 'Public opportunity catalogue',
    }
  );
  const results: OpportunityRecord[] = [];
  for (const docSnap of docs) {
    const record = readCatalogueRecord(docSnap.id, docSnap.data());
    if (!record || !isLivePublicRecord(record)) continue;
    if (strictVerifiedOnly && !hasRecordedVerificationEvidence(record)) continue;
    if (excludeExpired && isOpportunityDeadlineExpired(record, options.referenceDate)) {
      continue;
    }
    results.push(publicCatalogueRecord(record));
  }
  return results;
}

export type PublicOpportunityLookupResult =
  | { state: 'active'; opportunity: OpportunityRecord }
  | { state: 'expired'; title?: string; organization?: string; category?: string }
  | { state: 'not_found' };

/**
 * Efficient O(1) document-ID or indexed slug lookup for individual public opportunity views.
 * Never scans the full catalogue. Checks the allowlisted `publicOpportunities` projection first,
 * falls back to authoritative `opportunities` with identical strict verification & IST expiry gates,
 * and distinguishes expired verified listings (`state: 'expired'`) from hidden/draft/unverified ones.
 */
export async function lookupPublicOpportunityByIdOrSlugServer(
  idOrSlug: string,
  options: { db?: Firestore | null; referenceDate?: Date | string } = {}
): Promise<PublicOpportunityLookupResult> {
  const cleanId = (idOrSlug || '').trim();
  if (!cleanId) return { state: 'not_found' };
  const db = getDbOrThrow(options.db);

  const evaluateCandidate = (
    docId: string,
    data: Record<string, unknown>
  ): PublicOpportunityLookupResult | null => {
    if (data?.isDemoData === true || data?.quarantinedForReview === true) {
      return null;
    }
    const parsed = readCatalogueRecord(docId, data);
    if (parsed && isLivePublicRecord(parsed) && hasRecordedVerificationEvidence(parsed)) {
      if (isOpportunityDeadlineExpired(parsed, options.referenceDate)) {
        return {
          state: 'expired',
          title: parsed.title,
          organization: parsed.organization,
          category: parsed.category,
        };
      }
      return {
        state: 'active',
        opportunity: publicCatalogueRecord(parsed),
      };
    }
    if (data?.status === 'expired' || data?.lifecycleState === 'expired') {
      return {
        state: 'expired',
        title: typeof data.title === 'string' ? data.title : undefined,
        organization: typeof data.organization === 'string' ? data.organization : undefined,
        category: typeof data.category === 'string' ? data.category : undefined,
      };
    }
    return null;
  };

  if (DOC_ID_REGEX.test(cleanId)) {
    const publicDocRef = db.collection('publicOpportunities').doc(cleanId);
    if (typeof publicDocRef.get === 'function') {
      const pubSnap = await publicDocRef.get().catch(() => null);
      if (pubSnap?.exists) {
        const res = evaluateCandidate(pubSnap.id, pubSnap.data() as Record<string, unknown>);
        if (res?.state === 'active') return res;
      }
    }

    const oppDocRef = db.collection('opportunities').doc(cleanId);
    if (typeof oppDocRef.get === 'function') {
      const oppSnap = await oppDocRef.get();
      if (oppSnap.exists) {
        const res = evaluateCandidate(oppSnap.id, oppSnap.data() as Record<string, unknown>);
        if (res) return res;
      }
    }
  }

  const publicSlugSnap = await db
    .collection('publicOpportunities')
    .where('slug', '==', cleanId)
    .limit(2)
    .get()
    .catch(() => null);
  if (publicSlugSnap) {
    for (const docSnap of publicSlugSnap.docs) {
      const res = evaluateCandidate(docSnap.id, docSnap.data() as Record<string, unknown>);
      if (res?.state === 'active') return res;
    }
  }

  const oppSlugSnap = await db
    .collection('opportunities')
    .where('slug', '==', cleanId)
    .limit(2)
    .get();
  for (const docSnap of oppSlugSnap.docs) {
    const res = evaluateCandidate(docSnap.id, docSnap.data() as Record<string, unknown>);
    if (res) return res;
  }

  return { state: 'not_found' };
}

/**
 * Loads up to `maxResults` related verified, actionable opportunities in the same category
 * using a tightly bounded single-field query (zero composite index required, never scans full catalogue).
 */
export async function loadRelatedPublicOpportunitiesServer(
  target: Pick<OpportunityRecord, 'id' | 'category'>,
  options: {
    db?: Firestore | null;
    maxResults?: number;
    referenceDate?: Date | string;
  } = {}
): Promise<OpportunityRecord[]> {
  const db = getDbOrThrow(options.db);
  const maxResults = Math.max(1, Math.min(10, options.maxResults ?? 3));
  const scanCap = Math.min(40, Math.max(15, maxResults * 8));

  const snapshot = await db
    .collection('opportunities')
    .where('status', '==', 'published')
    .limit(scanCap)
    .get();

  const related: OpportunityRecord[] = [];
  for (const docSnap of snapshot.docs) {
    if (docSnap.id === target.id) continue;
    const record = readCatalogueRecord(docSnap.id, docSnap.data());
    if (!record || record.category !== target.category) continue;
    if (!isActionablePublicRecord(record, options.referenceDate)) continue;
    related.push(publicCatalogueRecord(record));
    if (related.length >= maxResults) break;
  }
  return related;
}

/**
 * Checks whether a non-active ID/slug corresponds to an expired opportunity
 * without exposing draft, pending_review, unverified legacy, rejected, or synthetic demo listings.
 */
export async function checkPublicOpportunityStatus(
  idOrSlug: string,
  options: { db?: Firestore | null; referenceDate?: Date | string } = {}
): Promise<{
  state: 'expired' | 'not_found';
  title?: string;
  organization?: string;
  category?: string;
}> {
  const cleanId = (idOrSlug || '').trim();
  if (!cleanId) return { state: 'not_found' };
  const db = getDbOrThrow(options.db);

  const evaluateDocForExpired = (
    docId: string,
    data: Record<string, unknown>
  ): {
    state: 'expired' | 'not_found';
    title?: string;
    organization?: string;
    category?: string;
  } | null => {
    if (data?.isDemoData === true || data?.quarantinedForReview === true) {
      return null;
    }
    const explicitlyExpired =
      data?.status === 'expired' || data?.lifecycleState === 'expired';
    if (explicitlyExpired) {
      return {
        state: 'expired',
        title: typeof data.title === 'string' ? data.title : undefined,
        organization: typeof data.organization === 'string' ? data.organization : undefined,
        category: typeof data.category === 'string' ? data.category : undefined,
      };
    }
    // Also detect verified published records whose IST deadline has passed
    const parsed = readCatalogueRecord(docId, data);
    if (
      parsed &&
      isLivePublicRecord(parsed) &&
      hasRecordedVerificationEvidence(parsed) &&
      isOpportunityDeadlineExpired(parsed, options.referenceDate)
    ) {
      return {
        state: 'expired',
        title: parsed.title,
        organization: parsed.organization,
        category: parsed.category,
      };
    }
    return null;
  };

  if (DOC_ID_REGEX.test(cleanId)) {
    const snap = await db.collection('opportunities').doc(cleanId).get();
    if (snap.exists) {
      const evaluated = evaluateDocForExpired(
        snap.id,
        snap.data() as Record<string, unknown>
      );
      if (evaluated) return evaluated;
    }
  }

  const slugSnap = await db
    .collection('opportunities')
    .where('slug', '==', cleanId)
    .limit(2)
    .get();
  for (const docSnap of slugSnap.docs) {
    const evaluated = evaluateDocForExpired(
      docSnap.id,
      docSnap.data() as Record<string, unknown>
    );
    if (evaluated) return evaluated;
  }

  return { state: 'not_found' };
}

/**
 * Loads full administrative catalogue view (including drafts, pending_review, expired,
 * rejected, quarantined, and verification metadata) strictly for verified admins.
 */
export async function loadAdminOpportunityCatalogue(
  actor: VerifiedServerIdentity | null | undefined,
  options: {
    db?: Firestore | null;
    referenceDate?: Date | string;
    batchSize?: number;
    maxRecords?: number;
  } = {}
): Promise<{
  opportunities: OpportunityRecord[];
  legacyReconciliationPlan: LegacyReconciliationPlanSummary;
  publicProjectionCount: number | null;
}> {
  requireAdminPerm(actor, 'view_opportunities_cms');
  const db = getDbOrThrow(options.db);
  const [opportunityDocs, publicProjectionDocs] = await Promise.all([
    scanFirestoreQueryInBoundedBatches(
      db.collection('opportunities') as unknown as CursorCapableQuery,
      {
        batchSize: options.batchSize,
        maxRecords: options.maxRecords,
        label: 'Admin opportunity catalogue',
      }
    ),
    scanFirestoreQueryInBoundedBatches(
      db.collection('publicOpportunities') as unknown as CursorCapableQuery,
      {
        batchSize: options.batchSize,
        maxRecords: options.maxRecords,
        label: 'Public opportunity projections',
      }
    ).catch(() => null),
  ]);

  const opportunities: OpportunityRecord[] = [];
  for (const docSnap of opportunityDocs) {
    const record = readCatalogueRecord(docSnap.id, docSnap.data(), {
      allowDraftStatus: true,
    });
    if (record) {
      opportunities.push(record);
    }
  }
  const publicProjectionIds = publicProjectionDocs
    ? new Set(publicProjectionDocs.map((d) => d.id))
    : null;
  return {
    opportunities,
    legacyReconciliationPlan: buildLegacyReconciliationPlan(opportunities, {
      referenceDate: options.referenceDate,
      publicProjectionIds,
    }),
    publicProjectionCount: publicProjectionDocs ? publicProjectionDocs.length : null,
  };
}

export interface AdminCataloguePageFilters {
  page?: number;
  pageSize?: number;
  status?: string;
  category?: string;
  search?: string;
}

/**
 * Separate, bounded administrative catalogue pagination with deterministic ordering
 * (updatedAt/lastChecked descending, id ascending tie-breaker) and filter support.
 */
export async function queryAdminOpportunityCataloguePage(
  actor: VerifiedServerIdentity | null | undefined,
  filters: AdminCataloguePageFilters = {},
  options: { db?: Firestore | null; referenceDate?: Date | string } = {}
): Promise<{
  opportunities: OpportunityRecord[];
  pagination: PaginationMeta;
  legacyReconciliationPlan: LegacyReconciliationPlanSummary;
  publicProjectionCount: number | null;
}> {
  const loaded = await loadAdminOpportunityCatalogue(actor, options);
  let filtered = [...loaded.opportunities];

  if (filters.status && filters.status !== 'all') {
    const st = filters.status.trim().toLowerCase();
    filtered = filtered.filter(
      (o) =>
        (o.status || '').toLowerCase() === st ||
        (o.lifecycleState || '').toLowerCase() === st
    );
  }
  if (filters.category && filters.category !== 'All' && filters.category !== 'all') {
    filtered = filtered.filter((o) => o.category === filters.category);
  }
  if (filters.search && filters.search.trim()) {
    const q = filters.search.trim().toLowerCase();
    filtered = filtered.filter(
      (o) =>
        o.title.toLowerCase().includes(q) ||
        o.organization.toLowerCase().includes(q) ||
        o.id.toLowerCase().includes(q)
    );
  }

  filtered.sort((a, b) => {
    const aMs = Date.parse(a.lastVerifiedAt || a.lastChecked || '') || 0;
    const bMs = Date.parse(b.lastVerifiedAt || b.lastChecked || '') || 0;
    if (bMs !== aMs) return bMs - aMs;
    return a.id.localeCompare(b.id);
  });

  const pageSize = Math.max(1, Math.min(200, Math.floor(filters.pageSize ?? 50)));
  const totalItems = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const requestedPage = Math.max(1, Math.floor(filters.page ?? 1));
  const startIndex = (requestedPage - 1) * pageSize;
  const sliced =
    requestedPage > totalPages && totalItems > 0
      ? []
      : filtered.slice(startIndex, startIndex + pageSize);
  const lastItem = sliced[sliced.length - 1];
  const hasNextPage = startIndex + sliced.length < totalItems;
  const nextCursor =
    hasNextPage && lastItem
      ? Buffer.from(JSON.stringify({ afterId: lastItem.id }), 'utf8').toString('base64url')
      : null;

  return {
    opportunities: sliced,
    pagination: {
      page: requestedPage,
      pageSize,
      totalItems,
      totalPages,
      hasNextPage,
      hasPrevPage: requestedPage > 1,
      nextCursor,
    },
    legacyReconciliationPlan: loaded.legacyReconciliationPlan,
    publicProjectionCount: loaded.publicProjectionCount,
  };
}

/**
 * Authoritative server submission pathway for verified students/users.
 * Submissions ALWAYS enter the private moderation queue (`pending_review` / `community_unverified`)
 * and NEVER publish directly to public discovery.
 */
export async function submitOpportunityForReviewServer(
  actor: VerifiedServerIdentity | null | undefined,
  input: Record<string, unknown>,
  options: { db?: Firestore | null; nowIso?: string } = {}
): Promise<{ opportunity: OpportunityRecord; auditEventId: string }> {
  const verified = requireVerifiedActor(actor);
  const validated = validateOpportunityPayloadInput(input);
  const db = getDbOrThrow(options.db);
  const nowIso = options.nowIso ?? new Date().toISOString();
  const oppId = `opp-${Date.now()}-${randomUUID().slice(0, 8)}`;
  const auditEventId = `aud-${randomUUID()}`;

  const canonicalDoc: OpportunityRecord & {
    createdAt: string;
    updatedAt: string;
  } = {
    id: oppId,
    ...validated,
    lastChecked: nowIso,
    status: 'pending_review',
    lifecycleState: 'needs_review',
    verificationStatus: 'community_unverified',
    createdBy: verified.uid,
    firstDiscoveredAt: nowIso,
    lastContentChangeAt: nowIso,
    revisionCount: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await db.runTransaction(async (tx) => {
    const oppRef = db.collection('opportunities').doc(oppId);
    const existing = await tx.get(oppRef);
    if (existing.exists) {
      throw new CatalogueServiceError('CONFLICT', 'Opportunity ID conflict; please retry.', 409);
    }
    tx.set(oppRef, stripUndefined(canonicalDoc));
    tx.create(db.collection('adminAuditLogs').doc(auditEventId), {
      id: auditEventId,
      actorUid: verified.uid,
      actorEmail: verified.email,
      actorRole: verified.adminRole,
      action: 'opportunity_submitted',
      targetEntityType: 'opportunity',
      targetEntityId: oppId,
      targetLabel: `${validated.title} (${validated.organization})`,
      previousState: 'none',
      newState: 'pending_review',
      timestamp: nowIso,
    });
  });

  return {
    opportunity: publicCatalogueRecord(canonicalDoc),
    auditEventId,
  };
}

export interface AdminUpsertOpportunityInput extends Record<string, unknown> {
  id?: string;
  targetStatus?: 'draft' | 'pending_review' | 'published' | 'expired' | 'rejected' | 'archived';
  verificationStatus?: OpportunityRecord['verificationStatus'];
  verificationMethod?: string;
  verificationNotes?: string;
  supportingEvidence?: string;
  primarySourceId?: string;
  reason?: string;
  preventSelfApproval?: boolean;
}

/**
 * Authoritative server create/edit/publish pathway for verified admins.
 * - Requires `publish_opportunity` (admin/super_admin) for publication.
 * - Enforces explicit source provenance, safe URLs, and verification evidence on publish.
 * - Atomically maintains `/opportunities/{id}`, allowlisted `/publicOpportunities/{id}`,
 *   and immutable `/adminAuditLogs/{eventId}` inside one transaction.
 */
export async function upsertAdminOpportunityServer(
  actor: VerifiedServerIdentity | null | undefined,
  input: AdminUpsertOpportunityInput,
  options: { db?: Firestore | null; nowIso?: string } = {}
): Promise<{
  opportunity: OpportunityRecord;
  publicProjectionSynced: boolean;
  auditEventId: string;
}> {
  const targetStatus = input.targetStatus ?? 'pending_review';
  if (
    !['draft', 'pending_review', 'published', 'expired', 'rejected', 'archived'].includes(
      targetStatus
    )
  ) {
    throw new CatalogueServiceError('VALIDATION_ERROR', 'Invalid targetStatus.', 400);
  }

  const requiredPermission: AdminPermission =
    targetStatus === 'published'
      ? 'publish_opportunity'
      : targetStatus === 'expired' || targetStatus === 'archived'
        ? 'archive_expire_opportunity'
        : targetStatus === 'rejected'
          ? 'approve_reject_opportunity'
          : input.id
            ? 'edit_opportunity'
            : 'create_opportunity';

  const verified = requireAdminPerm(actor, requiredPermission);
  const validated = validateOpportunityPayloadInput(input);
  const requestedId = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : null;
  if (requestedId && !DOC_ID_REGEX.test(requestedId)) {
    throw new CatalogueServiceError('VALIDATION_ERROR', 'Invalid opportunity ID format.', 400);
  }

  const verificationNotes = cleanOptionalText(input.verificationNotes, 'verificationNotes', 1000);
  const supportingEvidence = cleanOptionalText(
    input.supportingEvidence,
    'supportingEvidence',
    1200
  );
  const verificationMethod = cleanOptionalText(
    input.verificationMethod,
    'verificationMethod',
    160
  );
  const primarySourceId = cleanOptionalText(input.primarySourceId, 'primarySourceId', 128);
  const reason = cleanOptionalText(input.reason, 'reason', 500);

  if (targetStatus === 'published') {
    const requestedVerification = input.verificationStatus;
    if (
      !VERIFIED_STATUSES.includes(
        (requestedVerification ?? '') as (typeof VERIFIED_STATUSES)[number]
      )
    ) {
      throw new CatalogueServiceError(
        'VALIDATION_ERROR',
        'Publishing requires explicit verificationStatus ("officially_verified" or "verified_third_party").',
        400
      );
    }
    if (!verificationMethod && !verificationNotes && !supportingEvidence) {
      throw new CatalogueServiceError(
        'VALIDATION_ERROR',
        'Publishing requires explicit verification evidence (verificationMethod, supportingEvidence, or verificationNotes).',
        400
      );
    }
  }

  const db = getDbOrThrow(options.db);
  const nowIso = options.nowIso ?? new Date().toISOString();
  const oppId = requestedId ?? `opp-${Date.now()}-${randomUUID().slice(0, 8)}`;
  const auditEventId = `aud-${randomUUID()}`;

  const result = await db.runTransaction(async (tx) => {
    const oppRef = db.collection('opportunities').doc(oppId);
    const publicRef = db.collection('publicOpportunities').doc(oppId);
    const existingSnap = await tx.get(oppRef);
    const existingData = existingSnap.exists
      ? (existingSnap.data() as Record<string, unknown>)
      : null;

    if (
      targetStatus === 'published' &&
      existingData &&
      existingData.status === 'pending_review' &&
      existingData.createdBy === verified.uid &&
      input.preventSelfApproval !== false
    ) {
      throw new CatalogueServiceError(
        'FORBIDDEN',
        'Self-approval policy: submitters cannot directly publish their own pending_review submission.',
        403
      );
    }

    const mappedStatus: OpportunityRecord['status'] =
      targetStatus === 'published'
        ? 'published'
        : targetStatus === 'expired' || targetStatus === 'rejected' || targetStatus === 'archived'
          ? 'expired'
          : 'pending_review';

    const mappedLifecycle: OpportunityRecord['lifecycleState'] =
      targetStatus === 'published'
        ? 'published'
        : targetStatus === 'draft'
          ? 'discovered'
          : targetStatus === 'rejected'
            ? 'rejected'
            : targetStatus === 'archived'
              ? 'archived'
              : targetStatus === 'expired'
                ? 'expired'
                : 'needs_review';

    const mappedVerification: OpportunityRecord['verificationStatus'] =
      targetStatus === 'published'
        ? (input.verificationStatus as 'officially_verified' | 'verified_third_party')
        : targetStatus === 'rejected'
          ? 'rejected'
          : ((existingData?.verificationStatus as OpportunityRecord['verificationStatus']) ??
            'needs_review');

    const previousState =
      typeof existingData?.lifecycleState === 'string'
        ? existingData.lifecycleState
        : typeof existingData?.status === 'string'
          ? existingData.status
          : 'none';

    const nextRevision =
      typeof existingData?.revisionCount === 'number' && Number.isFinite(existingData.revisionCount)
        ? existingData.revisionCount + 1
        : 1;

    const canonicalDoc: OpportunityRecord & {
      createdAt: string;
      updatedAt: string;
    } = {
      id: oppId,
      ...validated,
      lastChecked: nowIso,
      status: mappedStatus,
      lifecycleState: mappedLifecycle,
      verificationStatus: mappedVerification,
      ...(targetStatus === 'published'
        ? {
            lastVerifiedAt: nowIso,
            verifiedBy: verified.uid,
            quarantinedForReview: false,
          }
        : existingData?.lastVerifiedAt
          ? { lastVerifiedAt: String(existingData.lastVerifiedAt) }
          : {}),
      ...(verificationMethod ? { verificationMethod } : {}),
      ...(verificationNotes ? { verificationNotes } : {}),
      ...(supportingEvidence ? { supportingEvidence } : {}),
      ...(primarySourceId ? { primarySourceId } : {}),
      createdBy:
        typeof existingData?.createdBy === 'string' && existingData.createdBy
          ? existingData.createdBy
          : verified.uid,
      firstDiscoveredAt:
        typeof existingData?.firstDiscoveredAt === 'string'
          ? existingData.firstDiscoveredAt
          : nowIso,
      lastContentChangeAt: nowIso,
      revisionCount: nextRevision,
      createdAt:
        typeof existingData?.createdAt === 'string' ? existingData.createdAt : nowIso,
      updatedAt: nowIso,
    };

    tx.set(oppRef, stripUndefined(canonicalDoc));

    let publicProjectionSynced = false;
    if (
      targetStatus === 'published' &&
      isLivePublicRecord(canonicalDoc) &&
      hasRecordedVerificationEvidence(canonicalDoc)
    ) {
      const safePublic = publicCatalogueRecord(canonicalDoc);
      tx.set(publicRef, stripUndefined({ ...safePublic, publishedAt: nowIso }));
      publicProjectionSynced = true;
    } else {
      tx.delete(publicRef);
    }

    const actionMap: Record<NonNullable<AdminUpsertOpportunityInput['targetStatus']>, string> = {
      draft: existingSnap.exists ? 'opportunity_edited' : 'opportunity_created',
      pending_review: 'opportunity_submitted',
      published: 'opportunity_published',
      rejected: 'opportunity_rejected',
      archived: 'opportunity_archived',
      expired: 'opportunity_expired',
    };

    tx.create(db.collection('adminAuditLogs').doc(auditEventId), {
      id: auditEventId,
      actorUid: verified.uid,
      actorEmail: verified.email,
      actorRole: verified.adminRole,
      action: actionMap[targetStatus],
      targetEntityType: 'opportunity',
      targetEntityId: oppId,
      targetLabel: `${validated.title} (${validated.organization})`,
      previousState,
      newState: targetStatus,
      ...(reason ? { reason } : {}),
      timestamp: nowIso,
    });

    return { opportunity: canonicalDoc, publicProjectionSynced };
  });

  invalidateCacheNamespace('public_opportunities');

  return {
    opportunity: result.opportunity,
    publicProjectionSynced: result.publicProjectionSynced,
    auditEventId,
  };
}

export interface ModerateOpportunityServerInput {
  opportunityId: string;
  targetStatus:
    | 'published'
    | 'pending_review'
    | 'expired'
    | 'rejected'
    | 'archived'
    | 'quarantined';
  reason?: string;
  verificationStatus?: OpportunityRecord['verificationStatus'];
  verificationMethod?: string;
  verificationNotes?: string;
  preventSelfApproval?: boolean;
}

/**
 * Authoritative transactional moderation & lifecycle transition service.
 * Enforces RBAC, provenance/evidence checks on publish, self-approval protection,
 * non-destructive quarantine, public projection sync/removal, and immutable audit logs.
 */
export async function moderateOpportunityServer(
  actor: VerifiedServerIdentity | null | undefined,
  input: ModerateOpportunityServerInput,
  options: { db?: Firestore | null; nowIso?: string } = {}
): Promise<{
  opportunity: OpportunityRecord;
  publicProjectionSynced: boolean;
  auditEventId: string;
}> {
  const oppId = typeof input.opportunityId === 'string' ? input.opportunityId.trim() : '';
  if (!oppId || !DOC_ID_REGEX.test(oppId)) {
    throw new CatalogueServiceError('VALIDATION_ERROR', 'Valid opportunityId is required.', 400);
  }
  if (
    ![
      'published',
      'pending_review',
      'expired',
      'rejected',
      'archived',
      'quarantined',
    ].includes(input.targetStatus)
  ) {
    throw new CatalogueServiceError('VALIDATION_ERROR', 'Invalid moderation targetStatus.', 400);
  }

  const requiredPermission: AdminPermission =
    input.targetStatus === 'published'
      ? 'publish_opportunity'
      : input.targetStatus === 'expired' || input.targetStatus === 'archived'
        ? 'archive_expire_opportunity'
        : 'approve_reject_opportunity';

  const verified = requireAdminPerm(actor, requiredPermission);
  const reason = cleanOptionalText(input.reason, 'reason', 500);
  const verificationMethod = cleanOptionalText(
    input.verificationMethod,
    'verificationMethod',
    160
  );
  const verificationNotes = cleanOptionalText(
    input.verificationNotes,
    'verificationNotes',
    1000
  );

  if (
    (input.targetStatus === 'rejected' || input.targetStatus === 'quarantined') &&
    (!reason || reason.length < 5)
  ) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      `Transition to "${input.targetStatus}" requires an explicit reason (at least 5 characters).`,
      400
    );
  }

  const db = getDbOrThrow(options.db);
  const nowIso = options.nowIso ?? new Date().toISOString();
  const auditEventId = `aud-${randomUUID()}`;

  const result = await db.runTransaction(async (tx) => {
    const oppRef = db.collection('opportunities').doc(oppId);
    const publicRef = db.collection('publicOpportunities').doc(oppId);
    const snap = await tx.get(oppRef);
    if (!snap.exists) {
      throw new CatalogueServiceError(
        'NOT_FOUND',
        `Opportunity "${oppId}" was not found.`,
        404
      );
    }

    const raw = snap.data() as Record<string, unknown>;
    const existingRecord = readCatalogueRecord(oppId, raw, { allowDraftStatus: true });
    if (!existingRecord) {
      throw new CatalogueServiceError(
        'VALIDATION_ERROR',
        'Stored opportunity failed schema or URL validation and cannot be transitioned without repair.',
        400
      );
    }

    if (existingRecord.isDemoData && input.targetStatus === 'published') {
      throw new CatalogueServiceError(
        'VALIDATION_ERROR',
        'Synthetic demo opportunities cannot be published to production discovery.',
        400
      );
    }

    if (
      input.targetStatus === 'published' &&
      existingRecord.status === 'pending_review' &&
      existingRecord.createdBy === verified.uid &&
      input.preventSelfApproval !== false
    ) {
      throw new CatalogueServiceError(
        'FORBIDDEN',
        'Self-approval policy: submitters cannot publish their own pending_review submission.',
        403
      );
    }

    const effectiveVerificationStatus =
      input.targetStatus === 'published'
        ? input.verificationStatus ?? existingRecord.verificationStatus
        : input.targetStatus === 'rejected'
          ? 'rejected'
          : input.targetStatus === 'quarantined' || input.targetStatus === 'pending_review'
            ? 'needs_review'
            : existingRecord.verificationStatus;

    const effectiveMethod = verificationMethod ?? existingRecord.verificationMethod;
    const effectiveNotes = verificationNotes ?? existingRecord.verificationNotes;
    const effectiveSupportingEvidence = existingRecord.supportingEvidence;

    if (input.targetStatus === 'published') {
      if (
        !VERIFIED_STATUSES.includes(
          (effectiveVerificationStatus ?? '') as (typeof VERIFIED_STATUSES)[number]
        )
      ) {
        throw new CatalogueServiceError(
          'VALIDATION_ERROR',
          'Publishing requires verified status ("officially_verified" or "verified_third_party").',
          400
        );
      }
      if (!effectiveMethod && !effectiveNotes && !effectiveSupportingEvidence) {
        throw new CatalogueServiceError(
          'VALIDATION_ERROR',
          'Publishing requires recorded verification evidence (verificationMethod, supportingEvidence, or verificationNotes).',
          400
        );
      }
      if (!isSafePublicHttpUrl(existingRecord.officialUrl)) {
        throw new CatalogueServiceError(
          'VALIDATION_ERROR',
          'Opportunity officialUrl is not a valid public http(s) URL.',
          400
        );
      }
      if (existingRecord.applicationUrl && !isSafePublicHttpUrl(existingRecord.applicationUrl)) {
        throw new CatalogueServiceError(
          'VALIDATION_ERROR',
          'Opportunity applicationUrl is not a valid public http(s) URL.',
          400
        );
      }
    }

    const mappedStatus: OpportunityRecord['status'] =
      input.targetStatus === 'published'
        ? 'published'
        : input.targetStatus === 'expired' ||
            input.targetStatus === 'rejected' ||
            input.targetStatus === 'archived'
          ? 'expired'
          : 'pending_review';

    const mappedLifecycle: OpportunityRecord['lifecycleState'] =
      input.targetStatus === 'published'
        ? 'published'
        : input.targetStatus === 'rejected'
          ? 'rejected'
          : input.targetStatus === 'archived'
            ? 'archived'
            : input.targetStatus === 'expired'
              ? 'expired'
              : 'needs_review';

    const updatedRecord: OpportunityRecord & { updatedAt: string } = {
      ...existingRecord,
      status: mappedStatus,
      lifecycleState: mappedLifecycle,
      verificationStatus: effectiveVerificationStatus,
      lastChecked: nowIso,
      lastContentChangeAt: nowIso,
      ...(input.targetStatus === 'published'
        ? {
            lastVerifiedAt: nowIso,
            verifiedBy: verified.uid,
            quarantinedForReview: false,
          }
        : {}),
      ...(input.targetStatus === 'quarantined'
        ? {
            quarantinedForReview: true,
            quarantineReason: reason ?? 'quarantined_for_verification_review',
          }
        : {}),
      ...(effectiveMethod ? { verificationMethod: effectiveMethod } : {}),
      ...(effectiveNotes ? { verificationNotes: effectiveNotes } : {}),
      revisionCount: (existingRecord.revisionCount ?? 0) + 1,
      updatedAt: nowIso,
    };

    tx.set(oppRef, stripUndefined(updatedRecord), { merge: true });

    let publicProjectionSynced = false;
    if (
      input.targetStatus === 'published' &&
      isActionablePublicRecord(updatedRecord, nowIso) &&
      hasRecordedVerificationEvidence(updatedRecord)
    ) {
      tx.set(
        publicRef,
        stripUndefined({
          ...publicCatalogueRecord(updatedRecord),
          publishedAt: nowIso,
        })
      );
      publicProjectionSynced = true;
    } else {
      tx.delete(publicRef);
    }

    const actionMap: Record<ModerateOpportunityServerInput['targetStatus'], string> = {
      published: 'opportunity_published',
      pending_review: 'opportunity_changes_requested',
      expired: 'opportunity_expired',
      rejected: 'opportunity_rejected',
      archived: 'opportunity_archived',
      quarantined: 'opportunity_quarantined',
    };

    tx.create(db.collection('adminAuditLogs').doc(auditEventId), {
      id: auditEventId,
      actorUid: verified.uid,
      actorEmail: verified.email,
      actorRole: verified.adminRole,
      action: actionMap[input.targetStatus],
      targetEntityType: 'opportunity',
      targetEntityId: oppId,
      targetLabel: `${existingRecord.title} (${existingRecord.organization})`,
      previousState: existingRecord.lifecycleState ?? existingRecord.status,
      newState: input.targetStatus,
      ...(reason ? { reason } : {}),
      timestamp: nowIso,
    });

    return { opportunity: updatedRecord, publicProjectionSynced };
  });

  invalidateCacheNamespace('public_opportunities');

  return {
    opportunity: result.opportunity,
    publicProjectionSynced: result.publicProjectionSynced,
    auditEventId,
  };
}

export interface ReconcileLegacyCatalogueInput {
  mode: 'dry_run' | 'apply';
  opportunityIds?: string[];
  reason?: string;
}

export interface ReconcileLegacyActionResult {
  opportunityId: string;
  title: string;
  previousStatus: string;
  action: 'expired' | 'quarantined' | 'removed_stale_projection' | 'skipped' | 'failed';
  auditEventId?: string;
  message: string;
}

export interface ReconcileLegacyCatalogueResult {
  mode: 'dry_run' | 'apply';
  destructiveDeletesPermitted: false;
  fabricatesVerificationEvidence: false;
  planBefore: LegacyReconciliationPlanSummary;
  planAfter: LegacyReconciliationPlanSummary;
  summary: {
    evaluated: number;
    expiredCount: number;
    quarantinedCount: number;
    staleProjectionsRemovedCount: number;
    skippedCount: number;
    failedCount: number;
  };
  results: ReconcileLegacyActionResult[];
}

/**
 * Authorized, non-destructive reconciliation for legacy published records (C02.02A.02 Task 3):
 * - Evaluates every record using strict verification evidence + IST deadline expiration.
 * - In `dry_run` mode, performs zero writes and returns the exact reconciliation plan.
 * - In `apply` mode, transitions past-deadline records to `expired` and unverified legacy
 *   records to `quarantined` atomically via `moderateOpportunityServer`, removing stale
 *   `/publicOpportunities` projections and recording immutable `/adminAuditLogs`.
 * - NEVER deletes `/opportunities` records and NEVER fabricates verification evidence.
 */
export async function reconcileLegacyCatalogueServer(
  actor: VerifiedServerIdentity | null | undefined,
  input: ReconcileLegacyCatalogueInput,
  options: { db?: Firestore | null; nowIso?: string } = {}
): Promise<ReconcileLegacyCatalogueResult> {
  requireAdminPerm(actor, 'view_opportunities_cms');
  if (input.mode === 'apply') {
    requireAdminPerm(actor, 'archive_expire_opportunity');
    requireAdminPerm(actor, 'approve_reject_opportunity');
  }

  const db = getDbOrThrow(options.db);
  const nowIso = options.nowIso ?? new Date().toISOString();
  const baseReason =
    cleanOptionalText(input.reason, 'reason', 300) ||
    'C02.02A.02 legacy catalogue reconciliation (non-destructive verification & IST deadline audit).';

  const beforeLoad = await loadAdminOpportunityCatalogue(actor, {
    db,
    referenceDate: nowIso,
  });

  const targetIdFilter =
    Array.isArray(input.opportunityIds) && input.opportunityIds.length > 0
      ? new Set(input.opportunityIds.map((id) => String(id).trim()).filter(Boolean))
      : null;

  const candidateAssessments = beforeLoad.legacyReconciliationPlan.items.filter((item) => {
    if (targetIdFilter && !targetIdFilter.has(item.id)) return false;
    return (
      item.recommendedAction === 'transition_to_expired' ||
      item.recommendedAction === 'quarantine_for_verification' ||
      item.recommendedAction === 'remove_stale_projection'
    );
  });

  const results: ReconcileLegacyActionResult[] = [];
  let expiredCount = 0;
  let quarantinedCount = 0;
  let staleProjectionsRemovedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  if (input.mode === 'dry_run') {
    for (const item of candidateAssessments) {
      results.push({
        opportunityId: item.id,
        title: item.title,
        previousStatus: item.status,
        action:
          item.recommendedAction === 'transition_to_expired'
            ? 'expired'
            : item.recommendedAction === 'quarantine_for_verification'
              ? 'quarantined'
              : 'removed_stale_projection',
        message: `Dry run: would ${item.recommendedAction.replace(/_/g, ' ')} (${item.reasons.join(' ') || 'policy rule'}).`,
      });
    }
    return {
      mode: 'dry_run',
      destructiveDeletesPermitted: false,
      fabricatesVerificationEvidence: false,
      planBefore: beforeLoad.legacyReconciliationPlan,
      planAfter: beforeLoad.legacyReconciliationPlan,
      summary: {
        evaluated: candidateAssessments.length,
        expiredCount: candidateAssessments.filter(
          (i) => i.recommendedAction === 'transition_to_expired'
        ).length,
        quarantinedCount: candidateAssessments.filter(
          (i) => i.recommendedAction === 'quarantine_for_verification'
        ).length,
        staleProjectionsRemovedCount: candidateAssessments.filter(
          (i) => i.recommendedAction === 'remove_stale_projection'
        ).length,
        skippedCount: 0,
        failedCount: 0,
      },
      results,
    };
  }

  for (const item of candidateAssessments) {
    try {
      if (item.recommendedAction === 'transition_to_expired') {
        const res = await moderateOpportunityServer(
          actor,
          {
            opportunityId: item.id,
            targetStatus: 'expired',
            reason: `${baseReason} Deadline (${item.deadline}) passed in IST.`,
          },
          { db, nowIso }
        );
        expiredCount += 1;
        results.push({
          opportunityId: item.id,
          title: item.title,
          previousStatus: item.status,
          action: 'expired',
          auditEventId: res.auditEventId,
          message: 'Transitioned to expired and removed any public projection.',
        });
      } else if (item.recommendedAction === 'quarantine_for_verification') {
        const res = await moderateOpportunityServer(
          actor,
          {
            opportunityId: item.id,
            targetStatus: 'quarantined',
            reason: `${baseReason} Missing recorded verification evidence.`,
          },
          { db, nowIso }
        );
        quarantinedCount += 1;
        results.push({
          opportunityId: item.id,
          title: item.title,
          previousStatus: item.status,
          action: 'quarantined',
          auditEventId: res.auditEventId,
          message: 'Quarantined for verification review and removed any public projection.',
        });
      } else if (item.recommendedAction === 'remove_stale_projection') {
        const verified = requireAdminPerm(actor, 'approve_reject_opportunity');
        const auditEventId = `aud-${randomUUID()}`;
        await db.runTransaction(async (tx) => {
          tx.delete(db.collection('publicOpportunities').doc(item.id));
          tx.create(db.collection('adminAuditLogs').doc(auditEventId), {
            id: auditEventId,
            actorUid: verified.uid,
            actorEmail: verified.email,
            actorRole: verified.adminRole,
            action: 'opportunity_stale_projection_removed',
            targetEntityType: 'opportunity',
            targetEntityId: item.id,
            targetLabel: `${item.title} (${item.organization})`,
            previousState: item.status,
            newState: item.status,
            reason: `${baseReason} Removed stale public projection for non-actionable record.`,
            timestamp: nowIso,
          });
        });
        staleProjectionsRemovedCount += 1;
        results.push({
          opportunityId: item.id,
          title: item.title,
          previousStatus: item.status,
          action: 'removed_stale_projection',
          auditEventId,
          message: 'Removed stale /publicOpportunities projection while preserving canonical record.',
        });
      } else {
        skippedCount += 1;
      }
    } catch (err) {
      failedCount += 1;
      results.push({
        opportunityId: item.id,
        title: item.title,
        previousStatus: item.status,
        action: 'failed',
        message: err instanceof Error ? err.message : 'Failed to reconcile record.',
      });
    }
  }

  invalidateCacheNamespace('public_opportunities');

  const afterLoad = await loadAdminOpportunityCatalogue(actor, {
    db,
    referenceDate: nowIso,
  });

  return {
    mode: 'apply',
    destructiveDeletesPermitted: false,
    fabricatesVerificationEvidence: false,
    planBefore: beforeLoad.legacyReconciliationPlan,
    planAfter: afterLoad.legacyReconciliationPlan,
    summary: {
      evaluated: candidateAssessments.length,
      expiredCount,
      quarantinedCount,
      staleProjectionsRemovedCount,
      skippedCount,
      failedCount,
    },
    results,
  };
}
