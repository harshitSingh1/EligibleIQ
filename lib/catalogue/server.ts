import {excludedPosting} from './closed-postings';
import {suppressImport} from './job-maintenance';
import { randomUUID } from 'node:crypto';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import type { ApiErrorCode, PaginationMeta } from '@/lib/backend/core/api-utils';
import { invalidateCacheNamespace } from '@/lib/backend/core/api-utils';
import {revalidateTag} from 'next/cache';

function invalidatePublicSnapshot(){
  invalidateCacheNamespace('public_opportunities');
  // Maintenance scripts run outside Next's request scope.
  try { revalidateTag('public-catalogue'); }
  catch { console.warn('Catalogue will refresh on its next scheduled revalidation'); }
}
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
  PUBLIC_CATALOGUE_ALLOWLIST_FIELDS,
  VERIFIED_STATUSES,
  assessPublicAvailabilityEligibility,
  buildLegacyReconciliationPlan,
  coerceIsoTimestampLike,
  hasRecordedVerificationEvidence,
  isActionablePublicRecord,
  isLivePublicRecord,
  isSafeMetadataText,
  isSafePublicHttpUrl,
  isValidIsoCalendarDate,
  isValidIsoTimestamp,
  parseCatalogueRecordWithDiagnostics,
  publicCatalogueRecord,
  readCatalogueRecord,
  type CatalogueRecordRepairIssue,
  type LegacyReconciliationPlanSummary,
} from './records';

const opportunityIdValid=(id:string)=>DOC_ID_REGEX.test(id)||/^feed-[\w.-]{1,175}$/.test(id);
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

  const { FieldPath } = await import('firebase-admin/firestore');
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
  if (value === undefined || value === null) {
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

  const rawBatches = input.eligibleBatches === undefined || input.eligibleBatches === null
    ? []
    : input.eligibleBatches;
  if (!Array.isArray(rawBatches) || rawBatches.length > 10) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      'eligibleBatches must be an array of up to 10 graduation years.',
      400
    );
  }
  const eligibleBatches: number[] = [];
  for (const year of rawBatches) {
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
  if (rawExpStatus !== undefined && rawExpStatus !== null && rawExpStatus !== '') {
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

  if (opportunityIdValid(cleanId)) {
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

  if (opportunityIdValid(cleanId)) {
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

export interface AdminCatalogueRejectedDocument {
  id: string;
  rawStatus: string | null;
  rawLifecycleState: string | null;
  reasons: string[];
}

export interface AdminCatalogueRepairableDocumentSummary {
  id: string;
  rawStatus: string | null;
  issues: CatalogueRecordRepairIssue[];
}

/**
 * Loads full administrative catalogue view (including drafts, pending_review, expired,
 * rejected, quarantined, and verification metadata) strictly for verified admins.
 *
 * Also returns raw-vs-parsed diagnostics so callers can never silently treat schema-rejected
 * records as an empty collection.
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
  rawOpportunityCount: number;
  rawStatusDistribution: Record<string, number>;
  rawLifecycleDistribution: Record<string, number>;
  rawPendingReviewCount: number;
  parsedPendingReviewCount: number;
  rejectedDocuments: AdminCatalogueRejectedDocument[];
  documentsWithRepairableIssues: AdminCatalogueRepairableDocumentSummary[];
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
  const rawStatusDistribution: Record<string, number> = {};
  const rawLifecycleDistribution: Record<string, number> = {};
  const rejectedDocuments: AdminCatalogueRejectedDocument[] = [];
  const documentsWithRepairableIssues: AdminCatalogueRepairableDocumentSummary[] = [];
  let rawPendingReviewCount = 0;

  for (const docSnap of opportunityDocs) {
    const raw = (docSnap.data() ?? {}) as Record<string, unknown>;
    const parsed = parseCatalogueRecordWithDiagnostics(docSnap.id, raw, {
      allowDraftStatus: true,
    });
    const statusKey = parsed.rawStatus ?? '(missing)';
    const lifecycleKey = parsed.rawLifecycleState ?? '(unset)';
    rawStatusDistribution[statusKey] = (rawStatusDistribution[statusKey] ?? 0) + 1;
    rawLifecycleDistribution[lifecycleKey] = (rawLifecycleDistribution[lifecycleKey] ?? 0) + 1;
    if (parsed.rawStatus === 'pending_review') {
      rawPendingReviewCount += 1;
    }

    if (parsed.record) {
      opportunities.push(parsed.record);
      if (parsed.repairableIssues.length > 0) {
        documentsWithRepairableIssues.push({
          id: docSnap.id,
          rawStatus: parsed.rawStatus,
          issues: parsed.repairableIssues,
        });
      }
    } else {
      rejectedDocuments.push({
        id: docSnap.id,
        rawStatus: parsed.rawStatus,
        rawLifecycleState: parsed.rawLifecycleState,
        reasons: parsed.errors,
      });
    }
  }

  const parsedPendingReviewCount = opportunities.filter((o) => o.status === 'pending_review').length;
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
    rawOpportunityCount: opportunityDocs.length,
    rawStatusDistribution,
    rawLifecycleDistribution,
    rawPendingReviewCount,
    parsedPendingReviewCount,
    rejectedDocuments,
    documentsWithRepairableIssues,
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
  /** Set true ONLY when an external source/evidence check was actually performed during this write. */
  externalVerificationPerformed?: boolean;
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
  options: {
    db?: Firestore | null;
    nowIso?: string;
    requirePublicProjectionOnPublish?: boolean;
    extraOppFields?: Record<string, unknown>;
    withinTransaction?: {
      readBeforeWrite?: (ctx: {
        tx: Transaction;
        existingData: Record<string, unknown> | null;
        oppId: string;
      }) => Promise<void>;
      writeWithOpportunity?: (ctx: {
        tx: Transaction;
        opportunity: OpportunityRecord;
        auditEventId: string;
      }) => void;
    };
  } = {}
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
  if (requestedId && !opportunityIdValid(requestedId)) {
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

    if (options.withinTransaction?.readBeforeWrite) {
      await options.withinTransaction.readBeforeWrite({ tx, existingData, oppId });
    }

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

    const existingVerifiedIso = coerceIsoTimestampLike(existingData?.lastVerifiedAt).iso;
    const existingLastCheckedIso = coerceIsoTimestampLike(existingData?.lastChecked).iso;
    const wasAlreadyPublished = existingSnap.exists && existingData?.status === 'published';
    const shouldAdvanceVerificationTimestamp =
      targetStatus === 'published' &&
      (input.externalVerificationPerformed === true || !wasAlreadyPublished || !existingVerifiedIso);
    const effectiveLastCheckedIso =
      input.externalVerificationPerformed === true || !wasAlreadyPublished || !existingLastCheckedIso
        ? nowIso
        : existingLastCheckedIso;

    const canonicalDoc: OpportunityRecord & {
      createdAt: string;
      updatedAt: string;
    } = {
      id: oppId,
      ...validated,
      lastChecked: effectiveLastCheckedIso,
      status: mappedStatus,
      lifecycleState: mappedLifecycle,
      verificationStatus: mappedVerification,
      ...(targetStatus === 'published'
        ? {
            lastVerifiedAt: shouldAdvanceVerificationTimestamp
              ? nowIso
              : (existingVerifiedIso as string),
            verifiedBy:
              shouldAdvanceVerificationTimestamp
                ? verified.uid
                : typeof existingData?.verifiedBy === 'string' && existingData.verifiedBy
                  ? existingData.verifiedBy
                  : verified.uid,
            quarantinedForReview: false,
          }
        : existingVerifiedIso
          ? { lastVerifiedAt: existingVerifiedIso }
          : {}),
      ...(verificationMethod ? { verificationMethod } : {}),
      ...(verificationNotes ? { verificationNotes } : {}),
      ...(supportingEvidence ? { supportingEvidence } : {}),
      ...(primarySourceId ? { primarySourceId } : {}),
      ...(options.extraOppFields ? options.extraOppFields : {}),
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

    if (targetStatus === 'published' && excludedPosting(canonicalDoc)) {
      throw new CatalogueServiceError('VALIDATION_ERROR', 'This posting has closed. Use a new posting for a new hiring cycle.', 400);
    }
    tx.set(oppRef, stripUndefined(canonicalDoc));

    let publicProjectionSynced = false;
    if (
      targetStatus === 'published' &&
      isActionablePublicRecord(canonicalDoc, nowIso) &&
      hasRecordedVerificationEvidence(canonicalDoc)
    ) {
      const safePublic = publicCatalogueRecord(canonicalDoc);
      tx.set(publicRef, stripUndefined({ ...safePublic, publishedAt: nowIso }));
      suppressImport(db,tx,oppId);
      publicProjectionSynced = true;
    } else {
      if (targetStatus === 'published' && options.requirePublicProjectionOnPublish) {
        throw new CatalogueServiceError(
          'VALIDATION_ERROR',
          'Published listing failed public catalogue eligibility or verification projection checks; publish aborted without partial writes.',
          400
        );
      }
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

    if (options.withinTransaction?.writeWithOpportunity) {
      options.withinTransaction.writeWithOpportunity({
        tx,
        opportunity: canonicalDoc,
        auditEventId,
      });
    }

    return { opportunity: canonicalDoc, publicProjectionSynced };
  });

  invalidatePublicSnapshot();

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
  /** Set true ONLY when an external source/evidence check was actually performed during this moderation step. */
  externalVerificationPerformed?: boolean;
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
  if (!oppId || !opportunityIdValid(oppId)) {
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

    const wasAlreadyPublished = existingRecord.status === 'published';
    const existingVerifiedIso = coerceIsoTimestampLike(existingRecord.lastVerifiedAt).iso;
    const shouldAdvanceVerificationTimestamp =
      input.targetStatus === 'published' &&
      (input.externalVerificationPerformed === true || !wasAlreadyPublished || !existingVerifiedIso);
    const effectiveLastCheckedIso =
      input.externalVerificationPerformed === true || !wasAlreadyPublished || !existingRecord.lastChecked
        ? nowIso
        : existingRecord.lastChecked;

    const updatedRecord: OpportunityRecord & { updatedAt: string } = {
      ...existingRecord,
      status: mappedStatus,
      lifecycleState: mappedLifecycle,
      verificationStatus: effectiveVerificationStatus,
      lastChecked: effectiveLastCheckedIso,
      lastContentChangeAt: nowIso,
      ...(input.targetStatus === 'published'
        ? {
            lastVerifiedAt: shouldAdvanceVerificationTimestamp
              ? nowIso
              : (existingVerifiedIso as string),
            verifiedBy:
              shouldAdvanceVerificationTimestamp
                ? verified.uid
                : existingRecord.verifiedBy || verified.uid,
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

    if (input.targetStatus === 'published') {
      const availability = assessPublicAvailabilityEligibility(updatedRecord, nowIso);
      if (!availability.actionable) {
        throw new CatalogueServiceError(
          'VALIDATION_ERROR',
          `Cannot publish opportunity "${oppId}": failed strict public availability gate (${availability.reasons.join(' | ')}).`,
          400
        );
      }
    }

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
      suppressImport(db,tx,oppId);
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

  invalidatePublicSnapshot();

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

  invalidatePublicSnapshot();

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

// =============================================================================
// C02.03A.02 — Read-Only Raw Catalogue Diagnostics & Non-Destructive Schema Repair
// =============================================================================

export type CatalogueDiagnosticOutcome =
  | 'ok'
  | 'genuinely_empty_collection'
  | 'no_matching_statuses'
  | 'invalid_persisted_records'
  | 'parser_incompatibility';

export interface CandidatePresenceCheckRow {
  id: string;
  existsInRawFirestore: boolean;
  rawStatus: string | null;
  rawLifecycleState: string | null;
  parsesCleanly: boolean;
  hasRepairableSchemaIssues: boolean;
  repairableIssueFields: string[];
  rejectionReasons: string[];
}

export interface RawCatalogueDiagnosticsReport {
  readOnly: true;
  evaluatedAt: string;
  diagnosticStatus: CatalogueDiagnosticOutcome;
  opportunities: {
    rawDocumentCount: number;
    rawStatusDistribution: Record<string, number>;
    rawLifecycleDistribution: Record<string, number>;
    rawPendingReviewCount: number;
    parsedOpportunityCount: number;
    parsedStatusDistribution: Record<string, number>;
    parsedPendingReviewCount: number;
    rejectedDocumentCount: number;
    rejectedDocumentIds: string[];
    rejectedDocuments: AdminCatalogueRejectedDocument[];
    documentsWithRepairableIssuesCount: number;
    documentsWithRepairableIssues: AdminCatalogueRepairableDocumentSummary[];
  };
  publicOpportunities: {
    rawDocumentCount: number | null;
  };
  ingestionStagingItems: {
    rawDocumentCount: number;
    rawStatusDistribution: Record<string, number>;
    parsedValidCount: number;
    parsedPendingReviewCount: number;
    rejectedDocumentCount: number;
    rejectedDocuments: Array<{ id: string; reasons: string[] }>;
  };
  expectedCandidatesCheck: {
    expectedTotalCount: number;
    presentInRawFirestoreCount: number;
    missingFromRawFirestoreCount: number;
    missingCandidateIds: string[];
    presentButRejectedCount: number;
    presentWithRepairableIssuesCount: number;
    items: CandidatePresenceCheckRow[];
  };
  warnings: string[];
}

/**
 * Strictly read-only raw Firestore diagnostics (C02.03A.02).
 *
 * Inspects raw `/opportunities`, `/publicOpportunities`, and `/ingestionStagingItems`
 * without executing any writes and without printing credentials, user PII, or full raw
 * document contents.
 */
export async function diagnoseRawCatalogueRecordsServer(
  actor: VerifiedServerIdentity | null | undefined,
  options: {
    db?: Firestore | null;
    expectedCandidateIds?: string[];
    nowIso?: string;
    batchSize?: number;
    maxRecords?: number;
  } = {}
): Promise<RawCatalogueDiagnosticsReport> {
  requireAdminPerm(actor, 'view_opportunities_cms');
  const db = getDbOrThrow(options.db);
  const nowIso = options.nowIso ?? new Date().toISOString();

  const [opportunityDocs, publicDocs, stagingDocs] = await Promise.all([
    scanFirestoreQueryInBoundedBatches(
      db.collection('opportunities') as unknown as CursorCapableQuery,
      {
        batchSize: options.batchSize,
        maxRecords: options.maxRecords,
        label: 'Raw opportunities diagnostic scan',
      }
    ),
    scanFirestoreQueryInBoundedBatches(
      db.collection('publicOpportunities') as unknown as CursorCapableQuery,
      {
        batchSize: options.batchSize,
        maxRecords: options.maxRecords,
        label: 'Raw publicOpportunities diagnostic scan',
      }
    ).catch(() => null),
    scanFirestoreQueryInBoundedBatches(
      db.collection('ingestionStagingItems') as unknown as CursorCapableQuery,
      {
        batchSize: options.batchSize,
        maxRecords: options.maxRecords,
        label: 'Raw ingestionStagingItems diagnostic scan',
      }
    ).catch(() => []),
  ]);

  const rawStatusDistribution: Record<string, number> = {};
  const rawLifecycleDistribution: Record<string, number> = {};
  const parsedStatusDistribution: Record<string, number> = {};
  const rejectedDocuments: AdminCatalogueRejectedDocument[] = [];
  const documentsWithRepairableIssues: AdminCatalogueRepairableDocumentSummary[] = [];
  const rawById = new Map<
    string,
    {
      rawStatus: string | null;
      rawLifecycleState: string | null;
      parsesCleanly: boolean;
      repairableIssueFields: string[];
      rejectionReasons: string[];
    }
  >();

  let rawPendingReviewCount = 0;
  let parsedOpportunityCount = 0;
  let parsedPendingReviewCount = 0;

  for (const docSnap of opportunityDocs) {
    const raw = (docSnap.data() ?? {}) as Record<string, unknown>;
    const diag = parseCatalogueRecordWithDiagnostics(docSnap.id, raw, {
      allowDraftStatus: true,
    });

    const statusKey = diag.rawStatus ?? '(missing)';
    const lifecycleKey = diag.rawLifecycleState ?? '(unset)';
    rawStatusDistribution[statusKey] = (rawStatusDistribution[statusKey] ?? 0) + 1;
    rawLifecycleDistribution[lifecycleKey] = (rawLifecycleDistribution[lifecycleKey] ?? 0) + 1;
    if (diag.rawStatus === 'pending_review') {
      rawPendingReviewCount += 1;
    }

    if (diag.record) {
      parsedOpportunityCount += 1;
      const pStatus = diag.record.status;
      parsedStatusDistribution[pStatus] = (parsedStatusDistribution[pStatus] ?? 0) + 1;
      if (pStatus === 'pending_review') {
        parsedPendingReviewCount += 1;
      }
      if (diag.repairableIssues.length > 0) {
        documentsWithRepairableIssues.push({
          id: docSnap.id,
          rawStatus: diag.rawStatus,
          issues: diag.repairableIssues,
        });
      }
    } else {
      rejectedDocuments.push({
        id: docSnap.id,
        rawStatus: diag.rawStatus,
        rawLifecycleState: diag.rawLifecycleState,
        reasons: diag.errors,
      });
    }

    rawById.set(docSnap.id, {
      rawStatus: diag.rawStatus,
      rawLifecycleState: diag.rawLifecycleState,
      parsesCleanly: diag.record !== null,
      repairableIssueFields: diag.repairableIssues.map((i) => i.field),
      rejectionReasons: diag.errors,
    });
  }

  // Inspect raw vs parsed staging items without leaking raw payload text
  const stagingStatusDistribution: Record<string, number> = {};
  const rejectedStaging: Array<{ id: string; reasons: string[] }> = [];
  let parsedStagingValidCount = 0;
  let parsedStagingPendingCount = 0;

  for (const docSnap of stagingDocs) {
    const raw = (docSnap.data() ?? {}) as Record<string, unknown>;
    const st = typeof raw.status === 'string' && raw.status.trim() ? raw.status.trim() : '(missing)';
    stagingStatusDistribution[st] = (stagingStatusDistribution[st] ?? 0) + 1;

    const reasons: string[] = [];
    if (!['pending_review', 'approved_published', 'rejected'].includes(st)) {
      reasons.push(`Unsupported staging status "${st}".`);
    }
    const proposed = raw.proposedOpportunity;
    if (!proposed || typeof proposed !== 'object' || Array.isArray(proposed)) {
      reasons.push('Missing or malformed proposedOpportunity object.');
    } else {
      const p = proposed as Record<string, unknown>;
      if (typeof p.title !== 'string' || !p.title.trim()) {
        reasons.push('proposedOpportunity.title is missing or empty.');
      }
      if (typeof p.officialUrl !== 'string' || !isSafePublicHttpUrl(p.officialUrl)) {
        reasons.push('proposedOpportunity.officialUrl is missing or unsafe.');
      }
    }

    if (reasons.length === 0) {
      parsedStagingValidCount += 1;
      if (st === 'pending_review') parsedStagingPendingCount += 1;
    } else {
      rejectedStaging.push({ id: docSnap.id, reasons });
    }
  }

  // Check expected imported candidate IDs (e.g., the 29 dataset candidates)
  const uniqueExpectedIds = Array.from(
    new Set((options.expectedCandidateIds ?? []).map((s) => s.trim()).filter(Boolean))
  );
  const candidateRows: CandidatePresenceCheckRow[] = [];
  const missingCandidateIds: string[] = [];
  let presentButRejectedCount = 0;
  let presentWithRepairableIssuesCount = 0;

  for (const expectedId of uniqueExpectedIds) {
    const found = rawById.get(expectedId);
    if (!found) {
      missingCandidateIds.push(expectedId);
      candidateRows.push({
        id: expectedId,
        existsInRawFirestore: false,
        rawStatus: null,
        rawLifecycleState: null,
        parsesCleanly: false,
        hasRepairableSchemaIssues: false,
        repairableIssueFields: [],
        rejectionReasons: ['Document ID not found in raw Firestore opportunities collection.'],
      });
    } else {
      if (!found.parsesCleanly) presentButRejectedCount += 1;
      if (found.repairableIssueFields.length > 0) presentWithRepairableIssuesCount += 1;
      candidateRows.push({
        id: expectedId,
        existsInRawFirestore: true,
        rawStatus: found.rawStatus,
        rawLifecycleState: found.rawLifecycleState,
        parsesCleanly: found.parsesCleanly,
        hasRepairableSchemaIssues: found.repairableIssueFields.length > 0,
        repairableIssueFields: found.repairableIssueFields,
        rejectionReasons: found.rejectionReasons,
      });
    }
  }

  const warnings: string[] = [];
  let diagnosticStatus: CatalogueDiagnosticOutcome = 'ok';

  if (opportunityDocs.length === 0) {
    diagnosticStatus = 'genuinely_empty_collection';
    warnings.push(
      'Raw Firestore "opportunities" collection contains 0 documents. Confirm target Firebase project and named database ID.'
    );
  } else if (rejectedDocuments.length > 0) {
    diagnosticStatus =
      rawPendingReviewCount > 0 && parsedPendingReviewCount === 0
        ? 'parser_incompatibility'
        : 'invalid_persisted_records';
    warnings.push(
      `${rejectedDocuments.length} of ${opportunityDocs.length} raw opportunity document(s) failed readCatalogueRecord validation (raw pending_review=${rawPendingReviewCount}, parsed pending_review=${parsedPendingReviewCount}). Run repair-records (dry-run first) to inspect safe schema repairs.`
    );
  } else if (parsedPendingReviewCount === 0) {
    diagnosticStatus = 'no_matching_statuses';
    warnings.push(
      `Raw Firestore contains ${opportunityDocs.length} valid opportunity document(s), but 0 have status="pending_review". Raw status distribution: ${JSON.stringify(rawStatusDistribution)}.`
    );
  }

  if (documentsWithRepairableIssues.length > 0) {
    warnings.push(
      `${documentsWithRepairableIssues.length} parsed document(s) contain legacy/nullable schema anomalies (such as null optional fields, undefined maxExperienceMonths, or Firestore Timestamp values) that can be cleanly normalized via repair-records.`
    );
  }
  if (missingCandidateIds.length > 0) {
    warnings.push(
      `${missingCandidateIds.length} of ${uniqueExpectedIds.length} expected dataset candidate ID(s) are not present in raw Firestore.`
    );
  }

  return {
    readOnly: true,
    evaluatedAt: nowIso,
    diagnosticStatus,
    opportunities: {
      rawDocumentCount: opportunityDocs.length,
      rawStatusDistribution,
      rawLifecycleDistribution,
      rawPendingReviewCount,
      parsedOpportunityCount,
      parsedStatusDistribution,
      parsedPendingReviewCount,
      rejectedDocumentCount: rejectedDocuments.length,
      rejectedDocumentIds: rejectedDocuments.map((d) => d.id),
      rejectedDocuments,
      documentsWithRepairableIssuesCount: documentsWithRepairableIssues.length,
      documentsWithRepairableIssues,
    },
    publicOpportunities: {
      rawDocumentCount: publicDocs ? publicDocs.length : null,
    },
    ingestionStagingItems: {
      rawDocumentCount: stagingDocs.length,
      rawStatusDistribution: stagingStatusDistribution,
      parsedValidCount: parsedStagingValidCount,
      parsedPendingReviewCount: parsedStagingPendingCount,
      rejectedDocumentCount: rejectedStaging.length,
      rejectedDocuments: rejectedStaging,
    },
    expectedCandidatesCheck: {
      expectedTotalCount: uniqueExpectedIds.length,
      presentInRawFirestoreCount: uniqueExpectedIds.length - missingCandidateIds.length,
      missingFromRawFirestoreCount: missingCandidateIds.length,
      missingCandidateIds,
      presentButRejectedCount,
      presentWithRepairableIssuesCount,
      items: candidateRows,
    },
    warnings,
  };
}

export interface CatalogueFieldRepairDiff {
  field: string;
  before: unknown;
  after: unknown;
  reason: string;
}

export interface CatalogueRecordRepairItemResult {
  id: string;
  rawStatus: string | null;
  preservedStatus: string | null;
  outcome:
    | 'repaired'
    | 'dry_run_would_repair'
    | 'no_repair_needed'
    | 'unrepairable_retained_privately';
  fieldDiffs: CatalogueFieldRepairDiff[];
  remainingErrors: string[];
  auditEventId: string | null;
  message: string;
}

export interface RepairIncompatibleCatalogueResult {
  mode: 'dry_run' | 'apply';
  destructiveDeletesPermitted: false;
  autoPublishedCount: 0;
  deletedCount: 0;
  evaluatedCount: number;
  repairableCount: number;
  repairedCount: number;
  noRepairNeededCount: number;
  unrepairableRetainedCount: number;
  results: CatalogueRecordRepairItemResult[];
}

const REPAIRABLE_NULLABLE_FIELDS = [
  'deadlineExactAt',
  'availabilityStatus',
  'applicationCycleType',
  'experienceRequirementStatus',
  'unknownEligibilityFields',
  'canonicalUrl',
  'applicationUrl',
  'assessmentDate',
  'applicationFee',
  'applicationInstructions',
  'importantDates',
  'sourceEvidenceConflict',
  'evidenceFingerprint',
  'lastRevalidatedAt',
  'openingDate',
  'selectionProcess',
  'ambiguousEligibilityNote',
  'minExperienceMonths',
  'minCgpa',
  'minPercentage',
  'lastVerifiedAt',
  'verificationMethod',
  'verificationNotes',
  'supportingEvidence',
  'primarySourceId',
] as const;

const REPAIRABLE_CONTROL_CHAR_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/**
 * Computes a deterministic, strictly non-destructive schema repair for a single raw
 * Firestore opportunity document without fabricating deadlines, URLs, or verification evidence.
 */
function buildNonDestructiveSchemaRepair(
  id: string,
  raw: Record<string, unknown>
): {
  repairedDoc: Record<string, unknown>;
  fieldDiffs: CatalogueFieldRepairDiff[];
} {
  const repairedDoc: Record<string, unknown> = { ...raw };
  const fieldDiffs: CatalogueFieldRepairDiff[] = [];

  // 1. Remove incompatible null / empty-string values on optional fields (never fabricates values)
  for (const field of REPAIRABLE_NULLABLE_FIELDS) {
    if (!(field in repairedDoc)) continue;
    const val = repairedDoc[field];
    if (val === null || val === '') {
      fieldDiffs.push({
        field,
        before: val,
        after: '(removed)',
        reason: `Removed incompatible ${val === null ? 'null' : 'empty string'} from optional field "${field}".`,
      });
      delete repairedDoc[field];
    }
  }

  // 2. Convert Firestore Timestamp-like objects on timestamp fields to ISO-8601 strings
  for (const tsField of ['lastChecked', 'lastVerifiedAt', 'deadlineExactAt', 'lastRevalidatedAt'] as const) {
    if (!(tsField in repairedDoc) || repairedDoc[tsField] === undefined) continue;
    const coerced = coerceIsoTimestampLike(repairedDoc[tsField]);
    if (coerced.iso && coerced.wasTimestampObject) {
      fieldDiffs.push({
        field: tsField,
        before: '(Firestore Timestamp)',
        after: coerced.iso,
        reason: `Converted Firestore Timestamp object in "${tsField}" to ISO-8601 string.`,
      });
      repairedDoc[tsField] = coerced.iso;
    }
  }

  // 3. Ensure omitted maxExperienceMonths is explicitly null (unknown — NEVER fabricated as 0)
  if (repairedDoc.maxExperienceMonths === undefined) {
    fieldDiffs.push({
      field: 'maxExperienceMonths',
      before: '(undefined)',
      after: null,
      reason: 'Normalized missing maxExperienceMonths to null (unknown; never fabricated as 0).',
    });
    repairedDoc.maxExperienceMonths = null;
  }

  // 4. Normalize missing/null optional eligibility arrays to []
  for (const arrField of ['eligibleStages', 'eligibleDegrees', 'requiredSkills', 'eligibleBatches'] as const) {
    if (repairedDoc[arrField] === undefined || repairedDoc[arrField] === null) {
      fieldDiffs.push({
        field: arrField,
        before: repairedDoc[arrField] === null ? null : '(undefined)',
        after: [],
        reason: `Normalized missing/null optional array "${arrField}" to [].`,
      });
      repairedDoc[arrField] = [];
    }
  }

  // 5. Normalize missing/blank requiredExam safely to "None"
  if (
    repairedDoc.requiredExam === undefined ||
    repairedDoc.requiredExam === null ||
    (typeof repairedDoc.requiredExam === 'string' && repairedDoc.requiredExam.trim() === '')
  ) {
    fieldDiffs.push({
      field: 'requiredExam',
      before: repairedDoc.requiredExam === undefined ? '(undefined)' : repairedDoc.requiredExam,
      after: 'None',
      reason: 'Normalized missing/blank requiredExam to "None".',
    });
    repairedDoc.requiredExam = 'None';
  }

  // 6. Normalize empty deadline ONLY when deadlineType already unambiguously specifies a non-date window
  if (
    repairedDoc.deadline === undefined ||
    repairedDoc.deadline === null ||
    (typeof repairedDoc.deadline === 'string' && repairedDoc.deadline.trim() === '')
  ) {
    const dt = typeof repairedDoc.deadlineType === 'string' ? repairedDoc.deadlineType.trim() : '';
    const unambiguousMap: Record<string, string> = {
      'Deadline unspecified': 'Unspecified',
      'Unknown availability': 'Unspecified',
      'Rolling applications': 'Rolling',
      Upcoming: 'Upcoming',
      Closed: 'Closed',
    };
    if (dt && unambiguousMap[dt]) {
      fieldDiffs.push({
        field: 'deadline',
        before: repairedDoc.deadline === undefined ? '(undefined)' : repairedDoc.deadline,
        after: unambiguousMap[dt],
        reason: `Normalized empty deadline to "${unambiguousMap[dt]}" matching existing deadlineType="${dt}" (no date fabricated).`,
      });
      repairedDoc.deadline = unambiguousMap[dt];
    }
  }

  // 7. Normalize legacy non-public status values safely into canonical private status + lifecycleState
  if (repairedDoc.status === 'quarantined') {
    fieldDiffs.push({
      field: 'status',
      before: 'quarantined',
      after: 'pending_review',
      reason: 'Normalized legacy status="quarantined" to canonical private status="pending_review" with quarantinedForReview=true.',
    });
    repairedDoc.status = 'pending_review';
    repairedDoc.quarantinedForReview = true;
    if (!repairedDoc.lifecycleState) {
      repairedDoc.lifecycleState = 'needs_review';
    }
  } else if (repairedDoc.status === 'rejected' || repairedDoc.status === 'archived') {
    const prev = String(repairedDoc.status);
    fieldDiffs.push({
      field: 'status',
      before: prev,
      after: 'expired',
      reason: `Normalized legacy non-public status="${prev}" to status="expired" with lifecycleState="${prev}".`,
    });
    repairedDoc.status = 'expired';
    if (!repairedDoc.lifecycleState) {
      repairedDoc.lifecycleState = prev;
    }
  }

  // 8. Strip non-printable ASCII control characters (preserving newlines/tabs) from metadata text fields
  for (const textField of ['applicationFee', 'applicationInstructions', 'importantDates'] as const) {
    const val = repairedDoc[textField];
    if (typeof val === 'string' && REPAIRABLE_CONTROL_CHAR_RE.test(val)) {
      const cleaned = val.replace(REPAIRABLE_CONTROL_CHAR_RE, '').trim();
      fieldDiffs.push({
        field: textField,
        before: '(string with control chars)',
        after: cleaned ? '(sanitized string)' : '(removed)',
        reason: `Removed non-printable control characters from "${textField}".`,
      });
      if (cleaned) {
        repairedDoc[textField] = cleaned;
      } else {
        delete repairedDoc[textField];
      }
    }
  }

  // Ensure document ID field matches Firestore doc ID
  repairedDoc.id = id;

  return { repairedDoc, fieldDiffs };
}

/**
 * Authorized, non-destructive schema repair service for persisted `/opportunities` records (C02.03A.02).
 *
 * Guarantees:
 * - Dry-run by default (`mode: 'dry_run'`, zero Firestore writes); explicit `mode: 'apply'` required.
 * - Preserves document IDs, provenance, verification evidence, audit history, and private `pending_review` status.
 * - NEVER auto-publishes records, NEVER writes to `/publicOpportunities`, NEVER deletes records,
 *   and NEVER creates duplicate records.
 * - Retains unrepairable records privately untouched with exact per-document failure reasons.
 */
export async function repairIncompatibleCatalogueRecordsServer(
  actor: VerifiedServerIdentity | null | undefined,
  options: {
    db?: Firestore | null;
    mode?: 'dry_run' | 'apply';
    ids?: string[];
    nowIso?: string;
    reason?: string;
    batchSize?: number;
    maxRecords?: number;
  } = {}
): Promise<RepairIncompatibleCatalogueResult> {
  const mode = options.mode ?? 'dry_run';
  const verified = requireAdminPerm(actor, mode === 'apply' ? 'edit_opportunity' : 'view_opportunities_cms');
  const db = getDbOrThrow(options.db);
  const nowIso = options.nowIso ?? new Date().toISOString();
  const baseReason =
    cleanOptionalText(options.reason, 'reason', 300) ||
    'C02.03A.02 non-destructive schema compatibility repair for persisted opportunity records.';
  const idFilter =
    Array.isArray(options.ids) && options.ids.length > 0
      ? new Set(options.ids.map((s) => s.trim()).filter(Boolean))
      : null;

  const rawDocs = await scanFirestoreQueryInBoundedBatches(
    db.collection('opportunities') as unknown as CursorCapableQuery,
    {
      batchSize: options.batchSize,
      maxRecords: options.maxRecords,
      label: 'Catalogue schema repair scan',
    }
  );

  const results: CatalogueRecordRepairItemResult[] = [];
  let evaluatedCount = 0;
  let repairableCount = 0;
  let repairedCount = 0;
  let noRepairNeededCount = 0;
  let unrepairableRetainedCount = 0;

  for (const docSnap of rawDocs) {
    if (idFilter && !idFilter.has(docSnap.id)) continue;
    evaluatedCount += 1;

    const raw = (docSnap.data() ?? {}) as Record<string, unknown>;
    const beforeDiag = parseCatalogueRecordWithDiagnostics(docSnap.id, raw, {
      allowDraftStatus: true,
    });

    const needsRepair =
      beforeDiag.record === null || beforeDiag.repairableIssues.length > 0;

    if (!needsRepair) {
      noRepairNeededCount += 1;
      results.push({
        id: docSnap.id,
        rawStatus: beforeDiag.rawStatus,
        preservedStatus: beforeDiag.rawStatus,
        outcome: 'no_repair_needed',
        fieldDiffs: [],
        remainingErrors: [],
        auditEventId: null,
        message: 'Record already conforms to canonical catalogue schema.',
      });
      continue;
    }

    const { repairedDoc, fieldDiffs } = buildNonDestructiveSchemaRepair(docSnap.id, raw);
    const afterDiag = parseCatalogueRecordWithDiagnostics(docSnap.id, repairedDoc, {
      allowDraftStatus: true,
    });

    if (!afterDiag.record) {
      unrepairableRetainedCount += 1;
      results.push({
        id: docSnap.id,
        rawStatus: beforeDiag.rawStatus,
        preservedStatus: beforeDiag.rawStatus,
        outcome: 'unrepairable_retained_privately',
        fieldDiffs,
        remainingErrors: afterDiag.errors,
        auditEventId: null,
        message: `Retained privately untouched: record still fails validation after safe schema normalization (${afterDiag.errors.join(' | ')}).`,
      });
      continue;
    }

    if (fieldDiffs.length === 0) {
      noRepairNeededCount += 1;
      results.push({
        id: docSnap.id,
        rawStatus: beforeDiag.rawStatus,
        preservedStatus: afterDiag.record.status,
        outcome: 'no_repair_needed',
        fieldDiffs: [],
        remainingErrors: [],
        auditEventId: null,
        message: 'No persisted field modifications required.',
      });
      continue;
    }

    // Safety invariant: repair NEVER promotes a non-published record to published!
    if (beforeDiag.rawStatus !== 'published' && repairedDoc.status === 'published') {
      repairedDoc.status = 'pending_review';
      repairedDoc.lifecycleState = 'needs_review';
    }

    repairableCount += 1;

    if (mode === 'dry_run') {
      results.push({
        id: docSnap.id,
        rawStatus: beforeDiag.rawStatus,
        preservedStatus: String(repairedDoc.status ?? beforeDiag.rawStatus ?? ''),
        outcome: 'dry_run_would_repair',
        fieldDiffs,
        remainingErrors: [],
        auditEventId: null,
        message: `Dry-run: would repair ${fieldDiffs.length} field(s) non-destructively while preserving status="${String(repairedDoc.status)}".`,
      });
      continue;
    }

    const auditEventId = `aud-${randomUUID()}`;
    const docToPersist = stripUndefined({
      ...repairedDoc,
      updatedAt: nowIso,
      revisionCount:
        typeof raw.revisionCount === 'number' && Number.isFinite(raw.revisionCount)
          ? raw.revisionCount + 1
          : 1,
    });

    await db.runTransaction(async (tx) => {
      const oppRef = db.collection('opportunities').doc(docSnap.id);
      const latestSnap = await tx.get(oppRef);
      if (!latestSnap.exists) {
        throw new CatalogueServiceError(
          'NOT_FOUND',
          `Opportunity "${docSnap.id}" no longer exists during repair transaction.`,
          404
        );
      }
      // Replace persisted doc with cleaned schema fields while preserving provenance & non-public status;
      // NEVER touch /publicOpportunities and NEVER delete records.
      tx.set(oppRef, docToPersist);
      tx.create(db.collection('adminAuditLogs').doc(auditEventId), {
        id: auditEventId,
        actorUid: verified.uid,
        actorEmail: verified.email,
        actorRole: verified.adminRole,
        action: 'opportunity_schema_repaired',
        targetEntityType: 'opportunity',
        targetEntityId: docSnap.id,
        targetLabel: `${afterDiag.record!.title} (${afterDiag.record!.organization})`,
        previousState: beforeDiag.rawLifecycleState ?? beforeDiag.rawStatus ?? 'unknown',
        newState: String(repairedDoc.lifecycleState ?? repairedDoc.status ?? 'pending_review'),
        repairedFields: fieldDiffs.map((d) => d.field),
        reason: `${baseReason} Repaired fields: ${fieldDiffs.map((d) => d.field).join(', ')}.`,
        timestamp: nowIso,
      });
    });

    repairedCount += 1;
    results.push({
      id: docSnap.id,
      rawStatus: beforeDiag.rawStatus,
      preservedStatus: String(repairedDoc.status ?? beforeDiag.rawStatus ?? ''),
      outcome: 'repaired',
      fieldDiffs,
      remainingErrors: [],
      auditEventId,
      message: `Repaired ${fieldDiffs.length} schema field(s) non-destructively; preserved status="${String(repairedDoc.status)}" and recorded audit event ${auditEventId}.`,
    });
  }

  return {
    mode,
    destructiveDeletesPermitted: false,
    autoPublishedCount: 0,
    deletedCount: 0,
    evaluatedCount,
    repairableCount,
    repairedCount,
    noRepairNeededCount,
    unrepairableRetainedCount,
    results,
  };
}

// =============================================================================
// C02.03A.03 — PUBLICATION HISTORY AUDIT, PROJECTION RECONCILIATION &
// AUTHORIZED PUBLISHED CATALOGUE CORRECTION MUTATIONS
// =============================================================================

const PUBLICATION_AUDIT_RELEVANT_ACTIONS = new Set([
  'opportunity_published',
  'staging_approved_and_published',
  'opportunity_submitted',
  'opportunity_created',
  'opportunity_edited',
  'opportunity_expired',
  'opportunity_quarantined',
  'opportunity_rejected',
  'opportunity_archived',
  'opportunity_changes_requested',
  'opportunity_schema_repaired',
  'published_opportunity_reconciled',
  'public_projection_synced',
  'public_projection_removed',
]);

const PUBLICATION_TRANSITION_ACTIONS = new Set([
  'opportunity_published',
  'staging_approved_and_published',
]);

export interface PublicationAuditEventEntry {
  auditEventId: string;
  timestamp: string;
  operationType: string;
  actorRole: string;
  targetEntityType: string;
  targetEntityId: string;
  targetLabel: string | null;
  previousState: string | null;
  newState: string | null;
  reason: string | null;
}

export interface PublicationAuditBatchSummary {
  operationType: string;
  actorRole: string;
  earliestTimestamp: string;
  latestTimestamp: string;
  eventCount: number;
  affectedCandidateIds: string[];
  auditEventIds: string[];
  sampleReason: string | null;
}

export interface CataloguePublicationAuditReport {
  readOnly: true;
  auditedAt: string;
  totalAuditLogsScanned: number;
  relevantLifecycleEventsCount: number;
  publicationEventsCount: number;
  countsByOperationType: Record<string, number>;
  countsByActorRole: Record<string, number>;
  currentlyPublishedCount: number;
  publishedWithAuditTrailIds: string[];
  publishedWithoutPublicationAuditLogIds: string[];
  publicationBatches: PublicationAuditBatchSummary[];
  publicationEvents: PublicationAuditEventEntry[];
  recentLifecycleEvents: PublicationAuditEventEntry[];
  warnings: string[];
}

/**
 * Strictly read-only publication history audit across `/adminAuditLogs` and canonical `/opportunities`.
 * Reports publication timestamps, operation types, actor roles, affected candidate IDs, and
 * audit event IDs without leaking personal emails, UIDs, credentials, or speculative claims.
 */
export async function auditCataloguePublicationsServer(
  actor: VerifiedServerIdentity | null | undefined,
  options: {
    db?: Firestore | null;
    ids?: string[];
    limit?: number;
    nowIso?: string;
    batchSize?: number;
    maxRecords?: number;
  } = {}
): Promise<CataloguePublicationAuditReport> {
  requireAdminPerm(actor, 'view_opportunities_cms');
  const db = getDbOrThrow(options.db);
  const nowIso = options.nowIso ?? new Date().toISOString();
  const idFilter =
    Array.isArray(options.ids) && options.ids.length > 0
      ? new Set(options.ids.map((s) => s.trim()).filter(Boolean))
      : null;

  const rawLogs = await scanFirestoreQueryInBoundedBatches(
    db.collection('adminAuditLogs') as unknown as CursorCapableQuery,
    {
      batchSize: options.batchSize,
      maxRecords: options.maxRecords,
      label: 'Publication audit log scan',
    }
  );

  const adminCat = await loadAdminOpportunityCatalogue(actor, { db, referenceDate: nowIso });
  const currentlyPublished = adminCat.opportunities.filter((o) => {
    if (o.status !== 'published') return false;
    if (idFilter && !idFilter.has(o.id)) return false;
    return true;
  });

  const relevantEvents: PublicationAuditEventEntry[] = [];
  const publicationEvents: PublicationAuditEventEntry[] = [];
  const countsByOperationType: Record<string, number> = {};
  const countsByActorRole: Record<string, number> = {};
  const publishedIdsSeenInAudit = new Set<string>();

  for (const docSnap of rawLogs) {
    const raw = (docSnap.data() ?? {}) as Record<string, unknown>;
    const action = typeof raw.action === 'string' ? raw.action.trim() : '';
    const targetEntityType =
      typeof raw.targetEntityType === 'string' ? raw.targetEntityType.trim() : '';
    const targetEntityId =
      typeof raw.targetEntityId === 'string' ? raw.targetEntityId.trim() : '';

    if (
      !PUBLICATION_AUDIT_RELEVANT_ACTIONS.has(action) &&
      targetEntityType !== 'opportunity' &&
      targetEntityType !== 'staging_item'
    ) {
      continue;
    }
    if (idFilter && targetEntityId && !idFilter.has(targetEntityId)) {
      continue;
    }

    const timestamp =
      coerceIsoTimestampLike(raw.timestamp).iso ||
      (typeof raw.timestamp === 'string' ? raw.timestamp : '');
    const actorRole =
      typeof raw.actorRole === 'string' && raw.actorRole.trim()
        ? raw.actorRole.trim()
        : 'unknown_role';

    const entry: PublicationAuditEventEntry = {
      auditEventId: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : docSnap.id,
      timestamp,
      operationType: action || 'unknown_operation',
      actorRole,
      targetEntityType: targetEntityType || 'unknown',
      targetEntityId: targetEntityId || 'unknown',
      targetLabel: typeof raw.targetLabel === 'string' ? raw.targetLabel : null,
      previousState: typeof raw.previousState === 'string' ? raw.previousState : null,
      newState: typeof raw.newState === 'string' ? raw.newState : null,
      reason: typeof raw.reason === 'string' ? raw.reason : null,
    };

    relevantEvents.push(entry);
    countsByOperationType[entry.operationType] =
      (countsByOperationType[entry.operationType] ?? 0) + 1;
    countsByActorRole[entry.actorRole] = (countsByActorRole[entry.actorRole] ?? 0) + 1;

    if (PUBLICATION_TRANSITION_ACTIONS.has(entry.operationType) || entry.newState === 'published') {
      publicationEvents.push(entry);
      if (targetEntityId) {
        publishedIdsSeenInAudit.add(targetEntityId);
      }
    }
  }

  relevantEvents.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  publicationEvents.sort((a, b) => a.timestamp.localeCompare(b.timestamp));

  // Group publication events by (operationType, actorRole, 10-minute window) for clear batch visibility
  const batchMap = new Map<string, PublicationAuditBatchSummary>();
  for (const ev of publicationEvents) {
    const minuteBucket = ev.timestamp.slice(0, 15); // YYYY-MM-DDTHH:M (10-minute bucket)
    const key = `${ev.operationType}|${ev.actorRole}|${minuteBucket}`;
    const existing = batchMap.get(key);
    if (!existing) {
      batchMap.set(key, {
        operationType: ev.operationType,
        actorRole: ev.actorRole,
        earliestTimestamp: ev.timestamp,
        latestTimestamp: ev.timestamp,
        eventCount: 1,
        affectedCandidateIds: ev.targetEntityId ? [ev.targetEntityId] : [],
        auditEventIds: [ev.auditEventId],
        sampleReason: ev.reason,
      });
    } else {
      existing.eventCount += 1;
      if (ev.timestamp < existing.earliestTimestamp) existing.earliestTimestamp = ev.timestamp;
      if (ev.timestamp > existing.latestTimestamp) existing.latestTimestamp = ev.timestamp;
      if (ev.targetEntityId && !existing.affectedCandidateIds.includes(ev.targetEntityId)) {
        existing.affectedCandidateIds.push(ev.targetEntityId);
      }
      existing.auditEventIds.push(ev.auditEventId);
    }
  }

  const publishedWithAuditTrailIds: string[] = [];
  const publishedWithoutPublicationAuditLogIds: string[] = [];
  for (const pub of currentlyPublished) {
    if (publishedIdsSeenInAudit.has(pub.id)) {
      publishedWithAuditTrailIds.push(pub.id);
    } else {
      publishedWithoutPublicationAuditLogIds.push(pub.id);
    }
  }

  const warnings: string[] = [];
  if (publishedWithoutPublicationAuditLogIds.length > 0) {
    warnings.push(
      `${publishedWithoutPublicationAuditLogIds.length} currently published opportunity record(s) have no matching publication event in /adminAuditLogs.`
    );
  }
  if (rawLogs.length === 0) {
    warnings.push('No documents were found in /adminAuditLogs.');
  }

  const maxEvents =
    typeof options.limit === 'number' && options.limit >= 1 ? Math.min(options.limit, 500) : 200;

  return {
    readOnly: true,
    auditedAt: nowIso,
    totalAuditLogsScanned: rawLogs.length,
    relevantLifecycleEventsCount: relevantEvents.length,
    publicationEventsCount: publicationEvents.length,
    countsByOperationType,
    countsByActorRole,
    currentlyPublishedCount: currentlyPublished.length,
    publishedWithAuditTrailIds: publishedWithAuditTrailIds.sort(),
    publishedWithoutPublicationAuditLogIds: publishedWithoutPublicationAuditLogIds.sort(),
    publicationBatches: Array.from(batchMap.values()).sort((a, b) =>
      a.earliestTimestamp.localeCompare(b.earliestTimestamp)
    ),
    publicationEvents: publicationEvents.slice(-maxEvents),
    recentLifecycleEvents: relevantEvents.slice(-maxEvents),
    warnings,
  };
}

export interface OutdatedProjectionMetadataItem {
  id: string;
  title: string;
  changedFields: Array<{ field: string; projectedValue: unknown; canonicalValue: unknown }>;
  leakedDisallowedFields: string[];
}

export interface PublicProjectionAuditReport {
  readOnly: true;
  auditedAt: string;
  canonicalOpportunityCount: number;
  canonicalPublishedCount: number;
  canonicalActionablePublishedCount: number;
  publicProjectionCount: number;
  totalAnomalyCount: number;
  publishedMissingProjectionIds: string[];
  expiredRetainingProjectionIds: string[];
  quarantinedRetainingProjectionIds: string[];
  unverifiedOrNonActionableRetainingProjectionIds: Array<{
    id: string;
    status: string;
    reasons: string[];
  }>;
  outdatedProjectionMetadataItems: OutdatedProjectionMetadataItem[];
  orphanedProjectionIds: string[];
  invalidProjectionDocIds: string[];
}

const PUBLIC_PROJECTION_EXTRA_ALLOWED_KEYS = new Set(['id', 'createdBy', 'publishedAt']);

function stableProjectionValueSignature(value: unknown): string {
  if (value === undefined || value === null) return '__UNSET__';
  if (Array.isArray(value)) {
    return JSON.stringify(value);
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return JSON.stringify(Object.fromEntries(entries));
  }
  return JSON.stringify(value);
}

/**
 * Strictly read-only audit comparing canonical `/opportunities` against `/publicOpportunities`.
 * Checks all 6 projection integrity invariants:
 *  1. Published actionable records missing projections
 *  2. Expired records retaining projections
 *  3. Quarantined / non-public records retaining projections
 *  4. Unverified or non-actionable published records retaining projections
 *  5. Outdated projected metadata or leaked non-allowlisted fields
 *  6. Orphaned projections with no canonical opportunity
 */
export async function auditPublicProjectionsServer(
  actor: VerifiedServerIdentity | null | undefined,
  options: {
    db?: Firestore | null;
    nowIso?: string;
    batchSize?: number;
    maxRecords?: number;
  } = {}
): Promise<PublicProjectionAuditReport> {
  requireAdminPerm(actor, 'view_opportunities_cms');
  const db = getDbOrThrow(options.db);
  const nowIso = options.nowIso ?? new Date().toISOString();

  const [canonicalDocs, projectionDocs] = await Promise.all([
    scanFirestoreQueryInBoundedBatches(
      db.collection('opportunities') as unknown as CursorCapableQuery,
      {
        batchSize: options.batchSize,
        maxRecords: options.maxRecords,
        label: 'Projection audit canonical scan',
      }
    ),
    scanFirestoreQueryInBoundedBatches(
      db.collection('publicOpportunities') as unknown as CursorCapableQuery,
      {
        batchSize: options.batchSize,
        maxRecords: options.maxRecords,
        label: 'Projection audit publicOpportunities scan',
      }
    ),
  ]);

  const canonicalById = new Map<
    string,
    { raw: Record<string, unknown>; parsed: OpportunityRecord | null; errors: string[] }
  >();
  let canonicalPublishedCount = 0;
  let canonicalActionablePublishedCount = 0;

  for (const docSnap of canonicalDocs) {
    const raw = (docSnap.data() ?? {}) as Record<string, unknown>;
    const diag = parseCatalogueRecordWithDiagnostics(docSnap.id, raw, { allowDraftStatus: true });
    canonicalById.set(docSnap.id, { raw, parsed: diag.record, errors: diag.errors });
    if (diag.record?.status === 'published') {
      canonicalPublishedCount += 1;
      if (isActionablePublicRecord(diag.record, nowIso)) {
        canonicalActionablePublishedCount += 1;
      }
    }
  }

  const projectionById = new Map<string, Record<string, unknown>>();
  for (const docSnap of projectionDocs) {
    projectionById.set(docSnap.id, (docSnap.data() ?? {}) as Record<string, unknown>);
  }

  const publishedMissingProjectionIds: string[] = [];
  const expiredRetainingProjectionIds: string[] = [];
  const quarantinedRetainingProjectionIds: string[] = [];
  const unverifiedOrNonActionableRetainingProjectionIds: Array<{
    id: string;
    status: string;
    reasons: string[];
  }> = [];
  const outdatedProjectionMetadataItems: OutdatedProjectionMetadataItem[] = [];
  const orphanedProjectionIds: string[] = [];
  const invalidProjectionDocIds: string[] = [];

  const allowlistSet = new Set<string>([
    ...PUBLIC_CATALOGUE_ALLOWLIST_FIELDS,
    ...PUBLIC_PROJECTION_EXTRA_ALLOWED_KEYS,
  ]);

  // Check every canonical document against projection
  for (const [id, entry] of canonicalById.entries()) {
    const projectedRaw = projectionById.get(id);
    const hasProjection = projectedRaw !== undefined;

    if (!entry.parsed) {
      if (hasProjection) {
        unverifiedOrNonActionableRetainingProjectionIds.push({
          id,
          status: typeof entry.raw.status === 'string' ? entry.raw.status : 'schema_invalid',
          reasons: [`Canonical record failed schema validation: ${entry.errors.join(' | ')}`],
        });
      }
      continue;
    }

    const opp = entry.parsed;
    const availability = assessPublicAvailabilityEligibility(opp, nowIso);
    const isActionable = availability.actionable;

    if (opp.status === 'published' && isActionable) {
      if (!hasProjection) {
        publishedMissingProjectionIds.push(id);
        continue;
      }

      // Check projection schema + field drift + allowlist leaks
      const parsedProj = readCatalogueRecord(id, projectedRaw);
      if (!parsedProj) {
        invalidProjectionDocIds.push(id);
        continue;
      }

      const expectedPublic = publicCatalogueRecord(opp) as unknown as Record<string, unknown>;
      const changedFields: Array<{
        field: string;
        projectedValue: unknown;
        canonicalValue: unknown;
      }> = [];

      for (const field of PUBLIC_CATALOGUE_ALLOWLIST_FIELDS) {
        const expectedVal = expectedPublic[field];
        const actualVal = projectedRaw[field];
        if (
          stableProjectionValueSignature(expectedVal) !== stableProjectionValueSignature(actualVal)
        ) {
          changedFields.push({
            field,
            projectedValue: actualVal ?? null,
            canonicalValue: expectedVal ?? null,
          });
        }
      }

      const leakedDisallowedFields = Object.keys(projectedRaw).filter(
        (k) => !allowlistSet.has(k)
      );

      if (changedFields.length > 0 || leakedDisallowedFields.length > 0) {
        outdatedProjectionMetadataItems.push({
          id,
          title: opp.title,
          changedFields,
          leakedDisallowedFields,
        });
      }
      continue;
    }

    // Non-actionable canonical record MUST NOT have a public projection
    if (!hasProjection) continue;

    if (
      opp.status === 'expired' ||
      opp.lifecycleState === 'expired' ||
      opp.lifecycleState === 'rejected' ||
      opp.lifecycleState === 'archived' ||
      availability.isExpiredOrClosed
    ) {
      expiredRetainingProjectionIds.push(id);
    } else if (opp.quarantinedForReview === true || opp.status === 'pending_review') {
      quarantinedRetainingProjectionIds.push(id);
    } else {
      unverifiedOrNonActionableRetainingProjectionIds.push({
        id,
        status: opp.status,
        reasons: availability.reasons,
      });
    }
  }

  // Check for orphaned projections (present in /publicOpportunities without canonical /opportunities/{id})
  for (const projId of projectionById.keys()) {
    if (!canonicalById.has(projId)) {
      orphanedProjectionIds.push(projId);
    }
  }

  publishedMissingProjectionIds.sort();
  expiredRetainingProjectionIds.sort();
  quarantinedRetainingProjectionIds.sort();
  unverifiedOrNonActionableRetainingProjectionIds.sort((a, b) => a.id.localeCompare(b.id));
  outdatedProjectionMetadataItems.sort((a, b) => a.id.localeCompare(b.id));
  orphanedProjectionIds.sort();
  invalidProjectionDocIds.sort();

  const totalAnomalyCount =
    publishedMissingProjectionIds.length +
    expiredRetainingProjectionIds.length +
    quarantinedRetainingProjectionIds.length +
    unverifiedOrNonActionableRetainingProjectionIds.length +
    outdatedProjectionMetadataItems.length +
    orphanedProjectionIds.length +
    invalidProjectionDocIds.length;

  return {
    readOnly: true,
    auditedAt: nowIso,
    canonicalOpportunityCount: canonicalDocs.length,
    canonicalPublishedCount,
    canonicalActionablePublishedCount,
    publicProjectionCount: projectionDocs.length,
    totalAnomalyCount,
    publishedMissingProjectionIds,
    expiredRetainingProjectionIds,
    quarantinedRetainingProjectionIds,
    unverifiedOrNonActionableRetainingProjectionIds,
    outdatedProjectionMetadataItems,
    orphanedProjectionIds,
    invalidProjectionDocIds,
  };
}

export interface ReconcileProjectionOutcome {
  id: string;
  action:
    | 'removed_stale_projection'
    | 'dry_run_would_remove_projection'
    | 'synced_projection'
    | 'dry_run_would_sync_projection';
  category:
    | 'expired_retaining_projection'
    | 'quarantined_retaining_projection'
    | 'unverified_or_non_actionable_projection'
    | 'orphaned_projection'
    | 'missing_projection_for_published'
    | 'outdated_projection_metadata'
    | 'invalid_projection_schema';
  auditEventId: string | null;
  message: string;
}

export interface ReconcilePublicProjectionsResult {
  mode: 'dry_run' | 'apply';
  newlyPublishedRecordsCount: 0;
  canonicalDeletesCount: 0;
  auditBefore: PublicProjectionAuditReport;
  auditAfter: PublicProjectionAuditReport;
  removedProjectionCount: number;
  syncedProjectionCount: number;
  outcomes: ReconcileProjectionOutcome[];
}

/**
 * Reconciles `/publicOpportunities` projections to match canonical `/opportunities` strictly.
 *
 * Guarantees:
 * - Dry-run by default (`mode: 'dry_run'`, zero Firestore writes); requires `mode: 'apply'`.
 * - Removes expired, quarantined, unverified, non-actionable, and orphaned projections.
 * - Syncs/refreshes projections ONLY for canonical records that are ALREADY `status === 'published'`
 *   AND pass `isActionablePublicRecord(opp, nowIso)`.
 * - NEVER publishes previously unpublished records merely to make counts match.
 * - NEVER modifies or deletes canonical `/opportunities` documents.
 */
export async function reconcilePublicProjectionsServer(
  actor: VerifiedServerIdentity | null | undefined,
  options: {
    db?: Firestore | null;
    mode?: 'dry_run' | 'apply';
    ids?: string[];
    nowIso?: string;
    reason?: string;
  } = {}
): Promise<ReconcilePublicProjectionsResult> {
  const mode = options.mode ?? 'dry_run';
  const verified = requireAdminPerm(
    actor,
    mode === 'apply' ? 'approve_reject_opportunity' : 'view_opportunities_cms'
  );
  const db = getDbOrThrow(options.db);
  const nowIso = options.nowIso ?? new Date().toISOString();
  const baseReason =
    cleanOptionalText(options.reason, 'reason', 300) ||
    'C02.03A.03 publicOpportunities projection reconciliation.';
  const idFilter =
    Array.isArray(options.ids) && options.ids.length > 0
      ? new Set(options.ids.map((s) => s.trim()).filter(Boolean))
      : null;

  const auditBefore = await auditPublicProjectionsServer(actor, { db, nowIso });

  const removalTargets: Array<{
    id: string;
    category: ReconcileProjectionOutcome['category'];
    reason: string;
  }> = [];

  for (const id of auditBefore.expiredRetainingProjectionIds) {
    if (idFilter && !idFilter.has(id)) continue;
    removalTargets.push({
      id,
      category: 'expired_retaining_projection',
      reason: 'Removed stale public projection for expired/closed canonical opportunity.',
    });
  }
  for (const id of auditBefore.quarantinedRetainingProjectionIds) {
    if (idFilter && !idFilter.has(id)) continue;
    removalTargets.push({
      id,
      category: 'quarantined_retaining_projection',
      reason: 'Removed stale public projection for quarantined/pending_review canonical opportunity.',
    });
  }
  for (const item of auditBefore.unverifiedOrNonActionableRetainingProjectionIds) {
    if (idFilter && !idFilter.has(item.id)) continue;
    removalTargets.push({
      id: item.id,
      category: 'unverified_or_non_actionable_projection',
      reason: `Removed stale public projection for non-actionable/unverified record (${item.reasons.join(' | ')}).`,
    });
  }
  for (const id of auditBefore.orphanedProjectionIds) {
    if (idFilter && !idFilter.has(id)) continue;
    removalTargets.push({
      id,
      category: 'orphaned_projection',
      reason: 'Removed orphaned publicOpportunities document with no matching canonical opportunity.',
    });
  }

  const syncTargets: Array<{
    id: string;
    category: ReconcileProjectionOutcome['category'];
    reason: string;
  }> = [];

  for (const id of auditBefore.publishedMissingProjectionIds) {
    if (idFilter && !idFilter.has(id)) continue;
    syncTargets.push({
      id,
      category: 'missing_projection_for_published',
      reason: 'Synced missing publicOpportunities projection for already-published actionable opportunity.',
    });
  }
  for (const item of auditBefore.outdatedProjectionMetadataItems) {
    if (idFilter && !idFilter.has(item.id)) continue;
    syncTargets.push({
      id: item.id,
      category: 'outdated_projection_metadata',
      reason: `Refreshed drifted publicOpportunities projection fields (${item.changedFields.map((f) => f.field).join(', ')}${item.leakedDisallowedFields.length ? `; stripped disallowed fields: ${item.leakedDisallowedFields.join(', ')}` : ''}).`,
    });
  }
  for (const id of auditBefore.invalidProjectionDocIds) {
    if (idFilter && !idFilter.has(id)) continue;
    syncTargets.push({
      id,
      category: 'invalid_projection_schema',
      reason: 'Rebuilt schema-invalid publicOpportunities projection from valid published canonical record.',
    });
  }

  const outcomes: ReconcileProjectionOutcome[] = [];
  let removedProjectionCount = 0;
  let syncedProjectionCount = 0;

  if (mode === 'dry_run') {
    for (const t of removalTargets) {
      outcomes.push({
        id: t.id,
        action: 'dry_run_would_remove_projection',
        category: t.category,
        auditEventId: null,
        message: `Dry-run: ${t.reason}`,
      });
    }
    for (const t of syncTargets) {
      outcomes.push({
        id: t.id,
        action: 'dry_run_would_sync_projection',
        category: t.category,
        auditEventId: null,
        message: `Dry-run: ${t.reason}`,
      });
    }
    return {
      mode: 'dry_run',
      newlyPublishedRecordsCount: 0,
      canonicalDeletesCount: 0,
      auditBefore,
      auditAfter: auditBefore,
      removedProjectionCount: 0,
      syncedProjectionCount: 0,
      outcomes,
    };
  }

  for (const t of removalTargets) {
    const auditEventId = `aud-${randomUUID()}`;
    await db.runTransaction(async (tx) => {
      const publicRef = db.collection('publicOpportunities').doc(t.id);
      const canonicalSnap = await tx.get(db.collection('opportunities').doc(t.id));
      const canonicalRaw = canonicalSnap.exists
        ? (canonicalSnap.data() as Record<string, unknown>)
        : null;
      const canonicalParsed = canonicalRaw
        ? readCatalogueRecord(t.id, canonicalRaw, { allowDraftStatus: true })
        : null;

      // Double-check inside transaction: never remove if record became actionable published concurrently
      if (canonicalParsed && canonicalParsed.status === 'published' && isActionablePublicRecord(canonicalParsed, nowIso)) {
        return;
      }

      tx.delete(publicRef);
      tx.create(db.collection('adminAuditLogs').doc(auditEventId), {
        id: auditEventId,
        actorUid: verified.uid,
        actorEmail: verified.email,
        actorRole: verified.adminRole,
        action: 'public_projection_removed',
        targetEntityType: 'opportunity',
        targetEntityId: t.id,
        targetLabel: canonicalParsed
          ? `${canonicalParsed.title} (${canonicalParsed.organization})`
          : `Orphaned projection (${t.id})`,
        previousState: 'projected_in_publicOpportunities',
        newState: 'removed_from_publicOpportunities',
        reason: `${baseReason} ${t.reason}`,
        timestamp: nowIso,
      });
    });

    removedProjectionCount += 1;
    outcomes.push({
      id: t.id,
      action: 'removed_stale_projection',
      category: t.category,
      auditEventId,
      message: t.reason,
    });
  }

  for (const t of syncTargets) {
    const auditEventId = `aud-${randomUUID()}`;
    let actuallySynced = false;
    await db.runTransaction(async (tx) => {
      const canonicalRef = db.collection('opportunities').doc(t.id);
      const publicRef = db.collection('publicOpportunities').doc(t.id);
      const canonicalSnap = await tx.get(canonicalRef);
      if (!canonicalSnap.exists) return;

      const canonicalParsed = readCatalogueRecord(
        t.id,
        canonicalSnap.data() as Record<string, unknown>,
        { allowDraftStatus: true }
      );
      // STRICT INVARIANT: ONLY sync projections for ALREADY published, strictly actionable records.
      if (
        !canonicalParsed ||
        canonicalParsed.status !== 'published' ||
        !isActionablePublicRecord(canonicalParsed, nowIso)
      ) {
        return;
      }

      tx.set(
        publicRef,
        stripUndefined({
          ...publicCatalogueRecord(canonicalParsed),
          publishedAt: nowIso,
        })
      );
      tx.create(db.collection('adminAuditLogs').doc(auditEventId), {
        id: auditEventId,
        actorUid: verified.uid,
        actorEmail: verified.email,
        actorRole: verified.adminRole,
        action: 'public_projection_synced',
        targetEntityType: 'opportunity',
        targetEntityId: t.id,
        targetLabel: `${canonicalParsed.title} (${canonicalParsed.organization})`,
        previousState: 'projection_missing_or_drifted',
        newState: 'projection_synced',
        reason: `${baseReason} ${t.reason}`,
        timestamp: nowIso,
      });
      actuallySynced = true;
    });

    if (actuallySynced) {
      syncedProjectionCount += 1;
      outcomes.push({
        id: t.id,
        action: 'synced_projection',
        category: t.category,
        auditEventId,
        message: t.reason,
      });
    }
  }

  invalidatePublicSnapshot();
  const auditAfter = await auditPublicProjectionsServer(actor, { db, nowIso });

  return {
    mode: 'apply',
    newlyPublishedRecordsCount: 0,
    canonicalDeletesCount: 0,
    auditBefore,
    auditAfter,
    removedProjectionCount,
    syncedProjectionCount,
    outcomes,
  };
}

export interface ApplyPublishedReconciliationMutationInput {
  opportunityId: string;
  transition:
    | 'safe_metadata_update_keep_published'
    | 'transition_to_expired'
    | 'transition_to_pending_review_quarantined';
  updatedFields: Partial<OpportunityRecord>;
  quarantineReason?: string;
  reason: string;
}

/**
 * Atomic transactional writer for C02.03A.03 published-catalogue correction.
 *
 * Guarantees:
 * - Only mutates an EXISTING canonical `/opportunities/{id}` document that is currently `published`.
 * - NEVER deletes canonical docs, NEVER creates duplicates, NEVER promotes unpublished records,
 *   and NEVER fabricates verificationNotes.
 * - Atomically updates `/opportunities/{id}`, refreshes or deletes `/publicOpportunities/{id}`,
 *   and creates an immutable `/adminAuditLogs/{eventId}` entry inside a single transaction.
 */
export async function applyPublishedReconciliationMutationServer(
  actor: VerifiedServerIdentity | null | undefined,
  input: ApplyPublishedReconciliationMutationInput,
  options: { db?: Firestore | null; nowIso?: string } = {}
): Promise<{
  opportunity: OpportunityRecord;
  publicProjectionSynced: boolean;
  auditEventId: string;
}> {
  const requiredPerm: AdminPermission =
    input.transition === 'transition_to_expired'
      ? 'archive_expire_opportunity'
      : input.transition === 'transition_to_pending_review_quarantined'
        ? 'approve_reject_opportunity'
        : 'edit_opportunity';
  const verified = requireAdminPerm(actor, requiredPerm);
  const db = getDbOrThrow(options.db);
  const nowIso = options.nowIso ?? new Date().toISOString();
  const auditEventId = `aud-${randomUUID()}`;

  const result = await db.runTransaction(async (tx) => {
    const oppRef = db.collection('opportunities').doc(input.opportunityId);
    const publicRef = db.collection('publicOpportunities').doc(input.opportunityId);
    const snap = await tx.get(oppRef);
    if (!snap.exists) {
      throw new CatalogueServiceError(
        'NOT_FOUND',
        `Opportunity "${input.opportunityId}" was not found.`,
        404
      );
    }

    const raw = (snap.data() ?? {}) as Record<string, unknown>;
    const existing = readCatalogueRecord(input.opportunityId, raw, { allowDraftStatus: true });
    if (!existing) {
      throw new CatalogueServiceError(
        'VALIDATION_ERROR',
        `Opportunity "${input.opportunityId}" failed schema validation.`,
        400
      );
    }
    if (existing.status !== 'published') {
      throw new CatalogueServiceError(
        'VALIDATION_ERROR',
        `Published reconciliation mutation only targets status="published" records (found "${existing.status}").`,
        400
      );
    }

    const mergedBase: Record<string, unknown> = {
      ...existing,
      ...input.updatedFields,
      // Strictly preserve canonical identity, provenance, history, and existing verification notes (never fabricate!)
      id: existing.id,
      createdBy: existing.createdBy,
      firstDiscoveredAt:
        existing.firstDiscoveredAt ||
        (typeof raw.firstDiscoveredAt === 'string' ? raw.firstDiscoveredAt : nowIso),
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : nowIso,
      lastChecked: nowIso,
      lastContentChangeAt: nowIso,
      updatedAt: nowIso,
      revisionCount:
        typeof existing.revisionCount === 'number' && Number.isFinite(existing.revisionCount)
          ? existing.revisionCount + 1
          : 1,
    };

    if (input.transition === 'safe_metadata_update_keep_published') {
      mergedBase.status = 'published';
      mergedBase.lifecycleState = 'published';
      mergedBase.verificationStatus = existing.verificationStatus;
      mergedBase.lastVerifiedAt = existing.lastVerifiedAt;
      if (existing.verifiedBy) mergedBase.verifiedBy = existing.verifiedBy;
      if (existing.verificationNotes) mergedBase.verificationNotes = existing.verificationNotes;
      mergedBase.quarantinedForReview = false;
      delete mergedBase.quarantineReason;
      delete mergedBase.sourceEvidenceConflict;
    } else if (input.transition === 'transition_to_expired') {
      mergedBase.status = 'expired';
      mergedBase.lifecycleState = 'expired';
      mergedBase.deadlineType = 'Closed';
      mergedBase.availabilityStatus = 'closed_window';
    } else {
      mergedBase.status = 'pending_review';
      mergedBase.lifecycleState = 'needs_review';
      mergedBase.verificationStatus = 'needs_review';
      mergedBase.quarantinedForReview = true;
      mergedBase.quarantineReason =
        input.quarantineReason || 'published_reconciliation_requires_renewed_approval';
      // Preserve existing verificationNotes if any, never fabricate new approval notes
      if (existing.verificationNotes) {
        mergedBase.verificationNotes = existing.verificationNotes;
      } else {
        delete mergedBase.verificationNotes;
      }
    }

    // Strip any undefined or empty-string optional fields
    for (const [k, v] of Object.entries(mergedBase)) {
      if (v === undefined) delete mergedBase[k];
      if (v === null && k !== 'maxExperienceMonths') delete mergedBase[k];
    }

    const parsedNext = readCatalogueRecord(input.opportunityId, mergedBase, {
      allowDraftStatus: true,
    });
    if (!parsedNext) {
      throw new CatalogueServiceError(
        'VALIDATION_ERROR',
        `Merged reconciliation document for "${input.opportunityId}" failed schema validation.`,
        400
      );
    }

    if (
      input.transition === 'safe_metadata_update_keep_published' &&
      !isActionablePublicRecord(parsedNext, nowIso)
    ) {
      const avail = assessPublicAvailabilityEligibility(parsedNext, nowIso);
      throw new CatalogueServiceError(
        'VALIDATION_ERROR',
        `Refused to keep "${input.opportunityId}" published because updated record failed strict public availability gate: ${avail.reasons.join(' | ')}`,
        400
      );
    }

    tx.set(oppRef, stripUndefined(mergedBase));

    let publicProjectionSynced = false;
    if (
      input.transition === 'safe_metadata_update_keep_published' &&
      isActionablePublicRecord(parsedNext, nowIso)
    ) {
      tx.set(
        publicRef,
        stripUndefined({
          ...publicCatalogueRecord(parsedNext),
          publishedAt: nowIso,
        })
      );

      publicProjectionSynced = true;
    } else {
      tx.delete(publicRef);
    }

    const auditAction =
      input.transition === 'transition_to_expired'
        ? 'opportunity_expired'
        : input.transition === 'transition_to_pending_review_quarantined'
          ? 'opportunity_quarantined'
          : 'published_opportunity_reconciled';

    const newState =
      input.transition === 'transition_to_expired'
        ? 'expired'
        : input.transition === 'transition_to_pending_review_quarantined'
          ? 'quarantined_pending_review'
          : 'published';

    tx.create(db.collection('adminAuditLogs').doc(auditEventId), {
      id: auditEventId,
      actorUid: verified.uid,
      actorEmail: verified.email,
      actorRole: verified.adminRole,
      action: auditAction,
      targetEntityType: 'opportunity',
      targetEntityId: existing.id,
      targetLabel: `${parsedNext.title} (${parsedNext.organization})`,
      previousState: existing.lifecycleState ?? existing.status,
      newState,
      reason: input.reason,
      timestamp: nowIso,
    });

    return { opportunity: parsedNext, publicProjectionSynced };
  });

  invalidatePublicSnapshot();

  return {
    opportunity: result.opportunity,
    publicProjectionSynced: result.publicProjectionSynced,
    auditEventId,
  };
}

