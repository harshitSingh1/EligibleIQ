import {
  ACADEMIC_STAGES,
  INITIAL_OPPORTUNITIES,
  OPPORTUNITY_CATEGORIES,
  type OpportunityRecord,
} from '@/lib/opportunities-data';

const fixtureIds = new Set(INITIAL_OPPORTUNITIES.map((o) => o.id));
const DOC_ID_REGEX = /^[A-Za-z0-9_-]{1,128}$/;

const requiredStrings = [
  'title',
  'organization',
  'category',
  'classification',
  'summary',
  'location',
  'workMode',
  'compensation',
  'compensationType',
  'deadline',
  'deadlineType',
  'requiredExam',
  'officialUrl',
  'sourceType',
  'sourceName',
  'lastChecked',
  'status',
] as const;

const stringArrays = [
  'eligibleStages',
  'eligibleDegrees',
  'requiredSkills',
] as const;

export const ALLOWED_WORK_MODES = ['Remote', 'Hybrid', 'On-site'] as const;
export const ALLOWED_COMPENSATION_TYPES = [
  'Stipend',
  'Salary',
  'Grant / Scholarship',
  'Prize Pool',
  'Unpaid / Academic',
] as const;
export const ALLOWED_DEADLINE_TYPES = [
  'Officially announced',
  'Historically estimated',
  'Rolling applications',
  'Extended',
  'Closed',
] as const;
export const ALLOWED_SOURCE_TYPES = [
  'Official source',
  'Authorized partner source',
  'Trusted third-party source',
  'Community submission',
] as const;

export const VERIFIED_STATUSES = [
  'officially_verified',
  'verified_third_party',
] as const;

/**
 * Explicit allowlist of public discovery fields.
 * Private metadata (createdBy, verifiedBy, verificationNotes, verificationMethod,
 * primarySourceId, alternateSources, materialChangePending, staleVerificationWarning,
 * privateReviewerNotes, internalModerationChecklist, submittedByMemberUid,
 * submittedByMemberEmail, organizationId, isDemoData, quarantinedForReview,
 * quarantineReason, internal timestamps/audit refs) MUST NEVER appear in public projections.
 */
export const PUBLIC_CATALOGUE_ALLOWLIST_FIELDS = [
  ...requiredStrings,
  ...stringArrays,
  'eligibleBatches',
  'maxExperienceMonths',
  'slug',
  'canonicalUrl',
  'applicationUrl',
  'openingDate',
  'assessmentDate',
  'applicationFee',
  'applicationInstructions',
  'importantDates',
  'firstDiscoveredAt',
  'lastContentChangeAt',
  'lastVerifiedAt',
  'verificationStatus',
  'lifecycleState',
  'selectionProcess',
  'requiredDocuments',
  'ppoAvailable',
  'firstYearFriendly',
  'minCgpa',
  'minPercentage',
  'eligibleBranches',
  'graduationYearRange',
  'minExperienceMonths',
  'preferredSkills',
  'skillsAreMandatory',
  'scoreConversionRule',
  'noActiveBacklogsRequired',
  'maxAllowedBacklogs',
  'minAge',
  'maxAge',
  'nationalityRestrictions',
  'compositeEligibilityRules',
  'ambiguousEligibilityNote',
] as const;

function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  // IPv6 loopback / link-local / unique-local
  if (
    lower.startsWith('fe80:') ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('::ffff:127.') ||
    lower.startsWith('::ffff:10.') ||
    lower.startsWith('::ffff:169.254.') ||
    lower.startsWith('::ffff:192.168.')
  ) {
    return true;
  }
  // IPv4 private, loopback, link-local, metadata ranges
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((n) => Number(n));
    if (octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return true;
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

/**
 * Validates that a URL is a safe public http(s) URL without credentials,
 * control characters, unsafe schemes (javascript:, data:, file:), or loopback/private hosts.
 */
export function isSafePublicHttpUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length < 8 || trimmed.length > 2048) return false;
  if (/[\u0000-\u001F\u007F\s]/.test(trimmed)) return false;
  try {
    const url = new URL(trimmed);
    if (!['https:', 'http:'].includes(url.protocol)) return false;
    if (!url.hostname || url.username || url.password) return false;
    if (isPrivateOrLocalHostname(url.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

export function isValidIsoTimestamp(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length < 10 || trimmed.length > 64) return false;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) && ms > 0;
}

const ISO_CALENDAR_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const UNSAFE_METADATA_TEXT_RE =
  /[\u0000-\u001F\u007F]|<\s*script\b|javascript\s*:|data\s*:\s*text\/html|on(?:error|load|click|focus|mouseover)\s*=/i;

export function isValidIsoCalendarDate(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  const match = ISO_CALENDAR_DATE_RE.exec(trimmed);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 2015 || year > 2040 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() + 1 === month &&
    dt.getUTCDate() === day
  );
}

export function isSafeMetadataText(value: unknown, maxLength = 160): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) return false;
  return !UNSAFE_METADATA_TEXT_RE.test(trimmed);
}

export function isFixtureOpportunityId(id: string): boolean {
  return fixtureIds.has(id);
}

/** Reject malformed catalogue records rather than filling gaps with sample data. */
export function readCatalogueRecord(
  id: string,
  raw: Record<string, unknown>,
  options: { allowDraftStatus?: boolean } = {}
): OpportunityRecord | null {
  if (
    !DOC_ID_REGEX.test(id) ||
    !requiredStrings.every(
      (k) => typeof raw[k] === 'string' && (raw[k] as string).trim().length > 0
    )
  ) {
    return null;
  }
  if (
    !stringArrays.every(
      (k) =>
        Array.isArray(raw[k]) &&
        (raw[k] as unknown[]).every((v) => typeof v === 'string')
    )
  ) {
    return null;
  }
  if (
    !Array.isArray(raw.eligibleBatches) ||
    !raw.eligibleBatches.every((v) => typeof v === 'number' && Number.isFinite(v))
  ) {
    return null;
  }
  if (
    typeof raw.maxExperienceMonths !== 'number' ||
    !Number.isFinite(raw.maxExperienceMonths) ||
    raw.maxExperienceMonths < 0
  ) {
    return null;
  }
  if (!OPPORTUNITY_CATEGORIES.includes(raw.category as OpportunityRecord['category'])) {
    return null;
  }
  if (!ALLOWED_WORK_MODES.includes(String(raw.workMode) as (typeof ALLOWED_WORK_MODES)[number])) {
    return null;
  }
  if (
    !ALLOWED_COMPENSATION_TYPES.includes(
      String(raw.compensationType) as (typeof ALLOWED_COMPENSATION_TYPES)[number]
    )
  ) {
    return null;
  }
  if (
    !ALLOWED_DEADLINE_TYPES.includes(
      String(raw.deadlineType) as (typeof ALLOWED_DEADLINE_TYPES)[number]
    )
  ) {
    return null;
  }
  if (
    !ALLOWED_SOURCE_TYPES.includes(
      String(raw.sourceType) as (typeof ALLOWED_SOURCE_TYPES)[number]
    )
  ) {
    return null;
  }
  const eligibleStages = raw.eligibleStages as string[];
  if (
    eligibleStages.some(
      (stage) => !ACADEMIC_STAGES.includes(stage as OpportunityRecord['eligibleStages'][number])
    )
  ) {
    return null;
  }

  const rawStatus = String(raw.status);
  const allowedStatuses = options.allowDraftStatus
    ? ['published', 'pending_review', 'expired', 'draft']
    : ['published', 'pending_review', 'expired'];
  if (!allowedStatuses.includes(rawStatus)) return null;

  if (!isSafePublicHttpUrl(raw.officialUrl)) return null;
  for (const field of ['canonicalUrl', 'applicationUrl'] as const) {
    if (raw[field] === undefined || raw[field] === '') continue;
    if (typeof raw[field] !== 'string' || !isSafePublicHttpUrl(raw[field])) {
      return null;
    }
  }

  if (raw.assessmentDate !== undefined && raw.assessmentDate !== '') {
    if (!isValidIsoCalendarDate(raw.assessmentDate)) {
      return null;
    }
  }
  if (raw.applicationFee !== undefined && raw.applicationFee !== '') {
    if (!isSafeMetadataText(raw.applicationFee, 160)) {
      return null;
    }
  }
  if (raw.applicationInstructions !== undefined && raw.applicationInstructions !== '') {
    if (!isSafeMetadataText(raw.applicationInstructions, 1500)) {
      return null;
    }
  }
  if (raw.importantDates !== undefined && raw.importantDates !== '') {
    if (!isSafeMetadataText(raw.importantDates, 800)) {
      return null;
    }
  }

  const normalizedStatus: OpportunityRecord['status'] =
    rawStatus === 'draft' ? 'pending_review' : (rawStatus as OpportunityRecord['status']);
  const normalizedLifecycle =
    rawStatus === 'draft' && !raw.lifecycleState ? 'discovered' : raw.lifecycleState;

  const cleanAssessmentDate =
    typeof raw.assessmentDate === 'string' && isValidIsoCalendarDate(raw.assessmentDate)
      ? raw.assessmentDate.trim()
      : undefined;
  const cleanApplicationFee =
    typeof raw.applicationFee === 'string' && isSafeMetadataText(raw.applicationFee, 160)
      ? raw.applicationFee.trim()
      : undefined;
  const cleanApplicationInstructions =
    typeof raw.applicationInstructions === 'string' &&
    isSafeMetadataText(raw.applicationInstructions, 1500)
      ? raw.applicationInstructions.trim()
      : undefined;
  const cleanImportantDates =
    typeof raw.importantDates === 'string' && isSafeMetadataText(raw.importantDates, 800)
      ? raw.importantDates.trim()
      : undefined;

  return {
    ...raw,
    id,
    status: normalizedStatus,
    ...(normalizedLifecycle !== undefined ? { lifecycleState: normalizedLifecycle } : {}),
    ...(cleanAssessmentDate ? { assessmentDate: cleanAssessmentDate } : {}),
    ...(cleanApplicationFee ? { applicationFee: cleanApplicationFee } : {}),
    ...(cleanApplicationInstructions
      ? { applicationInstructions: cleanApplicationInstructions }
      : {}),
    ...(cleanImportantDates ? { importantDates: cleanImportantDates } : {}),
    createdBy: typeof raw.createdBy === 'string' ? raw.createdBy : '',
  } as unknown as OpportunityRecord;
}

/**
 * Returns true only when an opportunity has recorded, non-fabricated verification evidence:
 * explicit verified status, valid verification timestamp, provenance, and safe public URL(s).
 */
export function hasRecordedVerificationEvidence(opp: OpportunityRecord): boolean {
  if (opp.isDemoData || opp.quarantinedForReview) return false;
  if (
    !VERIFIED_STATUSES.includes(
      (opp.verificationStatus ?? '') as (typeof VERIFIED_STATUSES)[number]
    )
  ) {
    return false;
  }
  if (!isValidIsoTimestamp(opp.lastVerifiedAt)) return false;
  if (!opp.sourceName || !opp.sourceName.trim()) return false;
  if (!ALLOWED_SOURCE_TYPES.includes(opp.sourceType)) return false;
  if (!isSafePublicHttpUrl(opp.officialUrl)) return false;
  if (opp.applicationUrl && !isSafePublicHttpUrl(opp.applicationUrl)) return false;
  if (opp.canonicalUrl && !isSafePublicHttpUrl(opp.canonicalUrl)) return false;
  return true;
}

/**
 * Public discovery gate:
 * - Excludes drafts, pending_review, expired, rejected, archived, closed, and demo records.
 * - Excludes quarantined records and explicitly unverified submissions (`needs_review`, `community_unverified`).
 * - Excludes unverified community submissions and previously auto-seeded fixture IDs lacking recorded verification evidence.
 * - Rejects records with unsafe URLs.
 */
export function isLivePublicRecord(opp: OpportunityRecord): boolean {
  if (opp.status !== 'published') return false;
  if (opp.isDemoData === true) return false;
  if (opp.quarantinedForReview === true) return false;
  if (
    opp.verificationStatus === 'rejected' ||
    opp.verificationStatus === 'needs_review' ||
    opp.verificationStatus === 'community_unverified'
  ) {
    return false;
  }
  if (opp.lifecycleState && !['published', 'verified'].includes(opp.lifecycleState)) {
    return false;
  }
  if (!isSafePublicHttpUrl(opp.officialUrl)) return false;
  if (opp.applicationUrl && !isSafePublicHttpUrl(opp.applicationUrl)) return false;
  if (opp.canonicalUrl && !isSafePublicHttpUrl(opp.canonicalUrl)) return false;
  if (
    opp.sourceType === 'Community submission' &&
    (!isValidIsoTimestamp(opp.lastVerifiedAt) ||
      !VERIFIED_STATUSES.includes(
        (opp.verificationStatus ?? '') as (typeof VERIFIED_STATUSES)[number]
      ))
  ) {
    return false;
  }
  if (
    fixtureIds.has(opp.id) &&
    (!isValidIsoTimestamp(opp.lastVerifiedAt) ||
      !VERIFIED_STATUSES.includes(
        (opp.verificationStatus ?? '') as (typeof VERIFIED_STATUSES)[number]
      ))
  ) {
    return false;
  }
  return true;
}

export function publicCatalogueRecord(opp: OpportunityRecord): OpportunityRecord {
  // Strict allowlist: admin metadata, reviewer notes, and submitter identities are never exposed publicly.
  const result: Record<string, unknown> = { id: opp.id, createdBy: '' };
  for (const key of PUBLIC_CATALOGUE_ALLOWLIST_FIELDS) {
    const val = opp[key];
    if (key === 'assessmentDate') {
      if (isValidIsoCalendarDate(val)) result[key] = (val as string).trim();
      continue;
    }
    if (key === 'applicationFee') {
      if (isSafeMetadataText(val, 160)) result[key] = (val as string).trim();
      continue;
    }
    if (val !== undefined) {
      result[key] = val;
    }
  }
  return result as unknown as OpportunityRecord;
}

// ============================================================================
// LEGACY CATALOGUE COMPATIBILITY & NON-DESTRUCTIVE QUARANTINE POLICY (01B.06A)
// ============================================================================

export type LegacyCatalogueClassification =
  | 'verified_live'
  | 'legacy_published_missing_verification'
  | 'fixture_without_evidence'
  | 'quarantined_or_unverified'
  | 'demo_excluded'
  | 'private_lifecycle';

export interface LegacyCatalogueAssessment {
  id: string;
  classification: LegacyCatalogueClassification;
  publiclyDiscoverable: boolean;
  hasVerificationEvidence: boolean;
  verificationMetadataMissing: boolean;
  requiresReview: boolean;
  shouldQuarantineNonDestructively: boolean;
  reasons: string[];
  /** Non-destructive metadata-only quarantine proposal. Never deletes records or fabricates verification evidence. */
  suggestedNonDestructivePatch: Record<string, unknown> | null;
}

/**
 * Evaluates a catalogue record under the 01B.06A legacy reconciliation policy.
 * Never fabricates verification evidence or labels legacy records as verified.
 * Never deletes records; instead produces a non-destructive quarantine recommendation.
 */
export function classifyCatalogueRecordForLegacyReconciliation(
  opp: OpportunityRecord
): LegacyCatalogueAssessment {
  const reasons: string[] = [];

  if (opp.isDemoData === true) {
    reasons.push('Demo/synthetic opportunity is strictly excluded from production discovery.');
    return {
      id: opp.id,
      classification: 'demo_excluded',
      publiclyDiscoverable: false,
      hasVerificationEvidence: false,
      verificationMetadataMissing: false,
      requiresReview: false,
      shouldQuarantineNonDestructively: false,
      reasons,
      suggestedNonDestructivePatch: null,
    };
  }

  if (
    opp.status !== 'published' ||
    opp.verificationStatus === 'rejected' ||
    (opp.lifecycleState && !['published', 'verified'].includes(opp.lifecycleState))
  ) {
    reasons.push(
      `Record is in non-public lifecycle state (status=${opp.status}, lifecycleState=${opp.lifecycleState ?? 'unset'}).`
    );
    return {
      id: opp.id,
      classification: 'private_lifecycle',
      publiclyDiscoverable: false,
      hasVerificationEvidence: hasRecordedVerificationEvidence(opp),
      verificationMetadataMissing: !opp.verificationStatus || !opp.lastVerifiedAt,
      requiresReview: opp.status === 'pending_review',
      shouldQuarantineNonDestructively: false,
      reasons,
      suggestedNonDestructivePatch: null,
    };
  }

  if (
    opp.quarantinedForReview === true ||
    opp.verificationStatus === 'needs_review' ||
    opp.verificationStatus === 'community_unverified'
  ) {
    reasons.push(
      opp.quarantinedForReview
        ? `Record is already quarantined for review (${opp.quarantineReason || 'unspecified reason'}).`
        : `Record verificationStatus="${opp.verificationStatus}" is not verified for public discovery.`
    );
    return {
      id: opp.id,
      classification: 'quarantined_or_unverified',
      publiclyDiscoverable: false,
      hasVerificationEvidence: false,
      verificationMetadataMissing: !opp.lastVerifiedAt,
      requiresReview: true,
      shouldQuarantineNonDestructively: !opp.quarantinedForReview,
      reasons,
      suggestedNonDestructivePatch: opp.quarantinedForReview
        ? null
        : {
            quarantinedForReview: true,
            quarantineReason: 'unverified_published_record_requires_review',
            status: 'pending_review',
            lifecycleState: 'needs_review',
            verificationStatus: 'needs_review',
          },
    };
  }

  const hasEvidence = hasRecordedVerificationEvidence(opp);

  if (fixtureIds.has(opp.id) && !hasEvidence) {
    reasons.push(
      'Record matches a legacy auto-seeded fixture ID and lacks recorded verification evidence.'
    );
    return {
      id: opp.id,
      classification: 'fixture_without_evidence',
      publiclyDiscoverable: false,
      hasVerificationEvidence: false,
      verificationMetadataMissing: true,
      requiresReview: true,
      shouldQuarantineNonDestructively: true,
      reasons,
      suggestedNonDestructivePatch: {
        quarantinedForReview: true,
        quarantineReason: 'legacy_fixture_missing_verification_evidence',
        status: 'pending_review',
        lifecycleState: 'needs_review',
        verificationStatus: 'needs_review',
      },
    };
  }

  if (hasEvidence && isLivePublicRecord(opp)) {
    return {
      id: opp.id,
      classification: 'verified_live',
      publiclyDiscoverable: true,
      hasVerificationEvidence: true,
      verificationMetadataMissing: false,
      requiresReview: false,
      shouldQuarantineNonDestructively: false,
      reasons: [],
      suggestedNonDestructivePatch: null,
    };
  }

  // Legacy published record without verificationStatus and/or valid lastVerifiedAt (or unsafe URL)
  if (!opp.verificationStatus) {
    reasons.push('Missing verificationStatus metadata on legacy published record.');
  }
  if (!isValidIsoTimestamp(opp.lastVerifiedAt)) {
    reasons.push('Missing or non-ISO lastVerifiedAt timestamp on legacy published record.');
  }
  if (!isSafePublicHttpUrl(opp.officialUrl)) {
    reasons.push('Official URL failed safe public URL validation.');
  }
  if (opp.applicationUrl && !isSafePublicHttpUrl(opp.applicationUrl)) {
    reasons.push('Application URL failed safe public URL validation.');
  }
  if (opp.sourceType === 'Community submission') {
    reasons.push('Community submission requires explicit verification before publication.');
  }

  return {
    id: opp.id,
    classification: 'legacy_published_missing_verification',
    publiclyDiscoverable: isLivePublicRecord(opp),
    hasVerificationEvidence: false,
    verificationMetadataMissing: true,
    requiresReview: true,
    shouldQuarantineNonDestructively: true,
    reasons,
    suggestedNonDestructivePatch: {
      quarantinedForReview: true,
      quarantineReason: 'legacy_missing_verification_evidence',
      status: 'pending_review',
      lifecycleState: 'needs_review',
      verificationStatus: 'needs_review',
    },
  };
}

export interface LegacyReconciliationPlanSummary {
  dryRunOnly: true;
  destructiveDeletesPermitted: false;
  fabricatesVerificationEvidence: false;
  totalEvaluated: number;
  counts: Record<LegacyCatalogueClassification, number>;
  quarantineCandidateIds: string[];
  reviewRequiredIds: string[];
}

/**
 * Pure read-only inventory/reconciliation planner for legacy published records.
 * Never executes writes, never deletes documents, and never fabricates verification evidence.
 */
export function buildLegacyReconciliationPlan(
  records: OpportunityRecord[]
): LegacyReconciliationPlanSummary {
  const counts: Record<LegacyCatalogueClassification, number> = {
    verified_live: 0,
    legacy_published_missing_verification: 0,
    fixture_without_evidence: 0,
    quarantined_or_unverified: 0,
    demo_excluded: 0,
    private_lifecycle: 0,
  };
  const quarantineCandidateIds: string[] = [];
  const reviewRequiredIds: string[] = [];

  for (const record of records) {
    const assessment = classifyCatalogueRecordForLegacyReconciliation(record);
    counts[assessment.classification] += 1;
    if (assessment.shouldQuarantineNonDestructively) {
      quarantineCandidateIds.push(record.id);
    }
    if (assessment.requiresReview) {
      reviewRequiredIds.push(record.id);
    }
  }

  return {
    dryRunOnly: true,
    destructiveDeletesPermitted: false,
    fabricatesVerificationEvidence: false,
    totalEvaluated: records.length,
    counts,
    quarantineCandidateIds,
    reviewRequiredIds,
  };
}
