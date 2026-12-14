import { randomUUID } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import type { ApiErrorCode } from '@/lib/backend/core/api-utils';
import { invalidateCacheNamespace } from '@/lib/backend/core/api-utils';
import { hasAdminPermission, type AdminPermission } from '@/lib/admin/admin-engine';
import {
  ACADEMIC_STAGES,
  OPPORTUNITY_CATEGORIES,
  type OpportunityRecord,
} from '@/lib/opportunities-data';
import {
  ALLOWED_COMPENSATION_TYPES,
  ALLOWED_DEADLINE_TYPES,
  ALLOWED_SOURCE_TYPES,
  ALLOWED_WORK_MODES,
  VERIFIED_STATUSES,
  buildLegacyReconciliationPlan,
  hasRecordedVerificationEvidence,
  isLivePublicRecord,
  isSafeMetadataText,
  isSafePublicHttpUrl,
  isValidIsoCalendarDate,
  publicCatalogueRecord,
  readCatalogueRecord,
  type LegacyReconciliationPlanSummary,
} from './records';

const DOC_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const CATALOGUE_SCAN_LIMIT = 500;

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

function validateOpportunityPayloadInput(input: Record<string, unknown>): {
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
  deadlineType: OpportunityRecord['deadlineType'];
  eligibleStages: OpportunityRecord['eligibleStages'];
  eligibleDegrees: string[];
  eligibleBatches: number[];
  maxExperienceMonths: number;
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
  const deadlineType = input.deadlineType as OpportunityRecord['deadlineType'];
  if (!ALLOWED_DEADLINE_TYPES.includes(deadlineType)) {
    throw new CatalogueServiceError('VALIDATION_ERROR', 'Invalid deadline type.', 400);
  }

  const eligibleStages = cleanStringList(input.eligibleStages, 'eligibleStages', 10, 40, true);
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

  if (
    typeof input.maxExperienceMonths !== 'number' ||
    !Number.isFinite(input.maxExperienceMonths) ||
    !Number.isInteger(input.maxExperienceMonths) ||
    input.maxExperienceMonths < 0 ||
    input.maxExperienceMonths > 120
  ) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      'maxExperienceMonths must be an integer between 0 and 120.',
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
    deadlineType,
    eligibleStages: eligibleStages as OpportunityRecord['eligibleStages'],
    eligibleDegrees,
    eligibleBatches,
    maxExperienceMonths: input.maxExperienceMonths,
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
 * Never substitutes static fixtures or exposes private administrative metadata.
 */
export async function loadPublishedOpportunityCatalogue(
  options: { db?: Firestore | null; strictVerifiedOnly?: boolean } = {}
): Promise<OpportunityRecord[]> {
  const db = getDbOrThrow(options.db);
  const snapshot = await db
    .collection('opportunities')
    .where('status', '==', 'published')
    .limit(CATALOGUE_SCAN_LIMIT + 1)
    .get();
  if (snapshot.size > CATALOGUE_SCAN_LIMIT) {
    throw new CatalogueServiceError(
      'UPSTREAM_UNAVAILABLE',
      'Opportunity catalogue exceeds bounded single-page scan and requires pagination.',
      503
    );
  }
  const results: OpportunityRecord[] = [];
  for (const docSnap of snapshot.docs) {
    const record = readCatalogueRecord(docSnap.id, docSnap.data());
    if (!record || !isLivePublicRecord(record)) continue;
    if (options.strictVerifiedOnly && !hasRecordedVerificationEvidence(record)) continue;
    results.push(publicCatalogueRecord(record));
  }
  return results;
}

/**
 * Checks whether a non-published ID/slug corresponds to an expired opportunity
 * without exposing draft, pending_review, rejected, or synthetic demo listings.
 */
export async function checkPublicOpportunityStatus(
  idOrSlug: string,
  options: { db?: Firestore | null } = {}
): Promise<{
  state: 'expired' | 'not_found';
  title?: string;
  organization?: string;
  category?: string;
}> {
  const cleanId = (idOrSlug || '').trim();
  if (!cleanId) return { state: 'not_found' };
  const db = getDbOrThrow(options.db);

  if (DOC_ID_REGEX.test(cleanId)) {
    const snap = await db.collection('opportunities').doc(cleanId).get();
    if (snap.exists) {
      const data = snap.data() as Record<string, unknown>;
      const isExpired =
        data?.isDemoData !== true &&
        (data?.status === 'expired' || data?.lifecycleState === 'expired');
      if (isExpired) {
        return {
          state: 'expired',
          title: typeof data.title === 'string' ? data.title : undefined,
          organization: typeof data.organization === 'string' ? data.organization : undefined,
          category: typeof data.category === 'string' ? data.category : undefined,
        };
      }
    }
  }

  const slugSnap = await db
    .collection('opportunities')
    .where('slug', '==', cleanId)
    .where('status', '==', 'expired')
    .limit(1)
    .get();
  if (!slugSnap.empty) {
    const data = slugSnap.docs[0].data() as Record<string, unknown>;
    if (data?.isDemoData !== true) {
      return {
        state: 'expired',
        title: typeof data.title === 'string' ? data.title : undefined,
        organization: typeof data.organization === 'string' ? data.organization : undefined,
        category: typeof data.category === 'string' ? data.category : undefined,
      };
    }
  }

  return { state: 'not_found' };
}

/**
 * Loads full administrative catalogue view (including drafts, pending_review, expired,
 * rejected, quarantined, and verification metadata) strictly for verified admins.
 */
export async function loadAdminOpportunityCatalogue(
  actor: VerifiedServerIdentity | null | undefined,
  options: { db?: Firestore | null } = {}
): Promise<{
  opportunities: OpportunityRecord[];
  legacyReconciliationPlan: LegacyReconciliationPlanSummary;
}> {
  requireAdminPerm(actor, 'view_opportunities_cms');
  const db = getDbOrThrow(options.db);
  const snapshot = await db
    .collection('opportunities')
    .limit(CATALOGUE_SCAN_LIMIT + 1)
    .get();
  if (snapshot.size > CATALOGUE_SCAN_LIMIT) {
    throw new CatalogueServiceError(
      'UPSTREAM_UNAVAILABLE',
      'Admin opportunity catalogue exceeds bounded scan limit and requires pagination.',
      503
    );
  }
  const opportunities: OpportunityRecord[] = [];
  for (const docSnap of snapshot.docs) {
    const record = readCatalogueRecord(docSnap.id, docSnap.data(), {
      allowDraftStatus: true,
    });
    if (record) {
      opportunities.push(record);
    }
  }
  return {
    opportunities,
    legacyReconciliationPlan: buildLegacyReconciliationPlan(opportunities),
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
      isLivePublicRecord(updatedRecord) &&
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
