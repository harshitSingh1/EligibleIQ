import {excludedPosting} from './closed-postings';
import {
  ACADEMIC_STAGES,
  INITIAL_OPPORTUNITIES,
  OPPORTUNITY_CATEGORIES,
  detectContradictoryDeadlineFields,
  getDeadlineMetrics,
  getIstCalendarDateKey,
  isExplicitRollingDeadline,
  isOpportunityDeadlineExpired,
  type OpportunityRecord,
} from '@/lib/opportunities-data';

export const fixtureIds = new Set(INITIAL_OPPORTUNITIES.map((o) => o.id));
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
  'Deadline unspecified',
  'Upcoming',
  'Unknown availability',
  'Extended',
  'Closed',
] as const;
export const ALLOWED_AVAILABILITY_STATUSES = [
  'official_fixed_deadline',
  'exact_official_closing_timestamp',
  'explicit_rolling',
  'open_deadline_unspecified',
  'upcoming_window',
  'closed_window',
  'unknown_availability',
] as const;
export const ALLOWED_APPLICATION_CYCLE_TYPES = [
  'fresh_and_renewal',
  'fresh_only',
  'renewal_only',
  'unknown',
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
  'experienceRequirementStatus',
  'unknownEligibilityFields',
  'deadlineExactAt',
  'availabilityStatus',
  'applicationCycleType',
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
// Block NUL/non-whitespace control chars and script/event payloads while allowing benign \t, \n, \r in multiline notes.
const UNSAFE_METADATA_TEXT_RE =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]|<\s*script\b|javascript\s*:|data\s*:\s*text\/html|on(?:error|load|click|focus|mouseover)\s*=/i;

export function coerceIsoTimestampLike(value: unknown): {
  iso: string | null;
  wasTimestampObject: boolean;
} {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (isValidIsoTimestamp(trimmed)) {
      return { iso: trimmed, wasTimestampObject: false };
    }
    return { iso: null, wasTimestampObject: false };
  }
  if (value && typeof value === 'object') {
    const obj = value as {
      toDate?: unknown;
      seconds?: unknown;
      _seconds?: unknown;
      nanoseconds?: unknown;
      _nanoseconds?: unknown;
    };
    if (typeof obj.toDate === 'function') {
      try {
        const dt = (obj.toDate as () => Date)();
        if (dt instanceof Date && Number.isFinite(dt.getTime()) && dt.getTime() > 0) {
          return { iso: dt.toISOString(), wasTimestampObject: true };
        }
      } catch {
        return { iso: null, wasTimestampObject: true };
      }
    }
    const sec =
      typeof obj.seconds === 'number'
        ? obj.seconds
        : typeof obj._seconds === 'number'
          ? obj._seconds
          : null;
    if (sec !== null && Number.isFinite(sec) && sec > 0) {
      const nanos =
        typeof obj.nanoseconds === 'number'
          ? obj.nanoseconds
          : typeof obj._nanoseconds === 'number'
            ? obj._nanoseconds
            : 0;
      const dt = new Date(sec * 1000 + Math.floor((Number.isFinite(nanos) ? nanos : 0) / 1e6));
      if (Number.isFinite(dt.getTime()) && dt.getTime() > 0) {
        return { iso: dt.toISOString(), wasTimestampObject: true };
      }
    }
  }
  return { iso: null, wasTimestampObject: false };
}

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

export interface CatalogueRecordRepairIssue {
  field: string;
  code:
    | 'nullable_optional_field'
    | 'missing_max_experience_months'
    | 'firestore_timestamp_field'
    | 'missing_optional_array'
    | 'missing_required_exam'
    | 'blank_optional_string'
    | 'legacy_admin_status_value';
  description: string;
}

export interface CatalogueRecordParseDiagnostics {
  record: OpportunityRecord | null;
  errors: string[];
  repairableIssues: CatalogueRecordRepairIssue[];
  rawStatus: string | null;
  rawLifecycleState: string | null;
}

const NULLABLE_OPTIONAL_METADATA_FIELDS = [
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
  'verificationMethod',
  'verificationNotes',
  'supportingEvidence',
  'primarySourceId',
] as const;

/**
 * Validates and normalizes a raw Firestore catalogue document while returning exact
 * per-field failure reasons and non-destructive schema-compatibility findings.
 *
 * - Accepts legitimate optional `null` / `''` values without losing records, normalizing them
 *   out of the returned `OpportunityRecord` (while recording a repairable issue for cleanup).
 * - Accepts omitted `maxExperienceMonths` (`undefined`) by normalizing safely to `null`
 *   (never fabricating `0`).
 * - Accepts Firestore Timestamp objects for `lastChecked`, `lastVerifiedAt`, and `deadlineExactAt`.
 * - Preserves strict public publication gates (`isLivePublicRecord`, `hasRecordedVerificationEvidence`,
 *   `isActionablePublicRecord`) untouched.
 */
export function parseCatalogueRecordWithDiagnostics(
  id: string,
  raw: Record<string, unknown>,
  options: { allowDraftStatus?: boolean } = {}
): CatalogueRecordParseDiagnostics {
  const errors: string[] = [];
  const repairableIssues: CatalogueRecordRepairIssue[] = [];
  const rawStatus =
    typeof raw.status === 'string' && raw.status.trim() ? raw.status.trim() : null;
  const rawLifecycleState =
    typeof raw.lifecycleState === 'string' && raw.lifecycleState.trim()
      ? raw.lifecycleState.trim()
      : null;

  if (!DOC_ID_REGEX.test(id)) {
    errors.push(`Invalid document ID format "${id}".`);
  }

  // Coerce `lastChecked` if stored as Firestore Timestamp
  let normalizedLastChecked: string | null = null;
  if (typeof raw.lastChecked === 'string' && raw.lastChecked.trim().length > 0) {
    normalizedLastChecked = raw.lastChecked.trim();
  } else {
    const coerced = coerceIsoTimestampLike(raw.lastChecked);
    if (coerced.iso) {
      normalizedLastChecked = coerced.iso;
      if (coerced.wasTimestampObject) {
        repairableIssues.push({
          field: 'lastChecked',
          code: 'firestore_timestamp_field',
          description: 'lastChecked is stored as a Firestore Timestamp object instead of an ISO string.',
        });
      }
    } else {
      errors.push('Missing or invalid required string field "lastChecked".');
    }
  }

  // Coerce optional `lastVerifiedAt` if stored as Firestore Timestamp
  let normalizedLastVerifiedAt: string | undefined;
  if (raw.lastVerifiedAt !== undefined && raw.lastVerifiedAt !== null && raw.lastVerifiedAt !== '') {
    const coerced = coerceIsoTimestampLike(raw.lastVerifiedAt);
    if (coerced.iso) {
      normalizedLastVerifiedAt = coerced.iso;
      if (coerced.wasTimestampObject) {
        repairableIssues.push({
          field: 'lastVerifiedAt',
          code: 'firestore_timestamp_field',
          description: 'lastVerifiedAt is stored as a Firestore Timestamp object instead of an ISO string.',
        });
      }
    } else if (typeof raw.lastVerifiedAt === 'string') {
      normalizedLastVerifiedAt = raw.lastVerifiedAt.trim();
    }
  } else if (raw.lastVerifiedAt === null) {
    repairableIssues.push({
      field: 'lastVerifiedAt',
      code: 'nullable_optional_field',
      description: 'Optional field "lastVerifiedAt" is persisted as null.',
    });
  }

  // Check remaining required strings (handle missing/blank requiredExam explicitly for admin diagnostics)
  let normalizedRequiredExam: string | null = null;
  for (const k of requiredStrings) {
    if (k === 'lastChecked') continue;
    if (k === 'requiredExam') {
      if (typeof raw.requiredExam === 'string' && raw.requiredExam.trim().length > 0) {
        normalizedRequiredExam = raw.requiredExam.trim();
      } else if (
        options.allowDraftStatus &&
        (raw.requiredExam === undefined || raw.requiredExam === null || raw.requiredExam === '')
      ) {
        normalizedRequiredExam = 'None';
        repairableIssues.push({
          field: 'requiredExam',
          code: 'missing_required_exam',
          description: 'Field "requiredExam" is missing or empty; defaults safely to "None".',
        });
      } else {
        errors.push('Missing or invalid required string field "requiredExam".');
      }
      continue;
    }
    const val = raw[k];
    if (typeof val !== 'string' || val.trim().length === 0) {
      const valueDesc =
        val === undefined ? 'undefined' : val === null ? 'null' : val === '' ? 'empty string' : typeof val;
      errors.push(`Missing or invalid required string field "${k}" (${valueDesc}).`);
    }
  }

  // Track nullable optional metadata fields that were persisted as `null`
  for (const field of NULLABLE_OPTIONAL_METADATA_FIELDS) {
    if (raw[field] === null) {
      repairableIssues.push({
        field,
        code: 'nullable_optional_field',
        description: `Optional field "${field}" is persisted as null instead of omitted.`,
      });
    }
  }

  // Validate string arrays (eligibleStages, eligibleDegrees, requiredSkills)
  const normalizedArrays: Record<(typeof stringArrays)[number], string[]> = {
    eligibleStages: [],
    eligibleDegrees: [],
    requiredSkills: [],
  };
  for (const k of stringArrays) {
    const val = raw[k];
    if ((val === undefined || val === null) && options.allowDraftStatus) {
      normalizedArrays[k] = [];
      repairableIssues.push({
        field: k,
        code: 'missing_optional_array',
        description: `Optional array field "${k}" is ${val === null ? 'null' : 'missing'}; normalized to [].`,
      });
    } else if (!Array.isArray(val) || !val.every((v) => typeof v === 'string')) {
      errors.push(`Field "${k}" must be an array of strings.`);
    } else {
      normalizedArrays[k] = val as string[];
    }
  }

  // Validate eligibleBatches
  let normalizedEligibleBatches: number[] = [];
  if ((raw.eligibleBatches === undefined || raw.eligibleBatches === null) && options.allowDraftStatus) {
    normalizedEligibleBatches = [];
    repairableIssues.push({
      field: 'eligibleBatches',
      code: 'missing_optional_array',
      description: `Optional array field "eligibleBatches" is ${raw.eligibleBatches === null ? 'null' : 'missing'}; normalized to [].`,
    });
  } else if (
    !Array.isArray(raw.eligibleBatches) ||
    !raw.eligibleBatches.every((v) => typeof v === 'number' && Number.isFinite(v))
  ) {
    errors.push('Field "eligibleBatches" must be an array of finite numbers.');
  } else {
    normalizedEligibleBatches = raw.eligibleBatches as number[];
  }

  // Validate maxExperienceMonths: null or finite >= 0 (if omitted/undefined, safely normalize to null, never 0!)
  let normalizedMaxExperienceMonths: number | null = null;
  if (raw.maxExperienceMonths === undefined) {
    normalizedMaxExperienceMonths = null;
    repairableIssues.push({
      field: 'maxExperienceMonths',
      code: 'missing_max_experience_months',
      description: 'Field "maxExperienceMonths" is undefined; normalized safely to null (unknown).',
    });
  } else if (raw.maxExperienceMonths === null) {
    normalizedMaxExperienceMonths = null;
  } else if (
    typeof raw.maxExperienceMonths === 'number' &&
    Number.isFinite(raw.maxExperienceMonths) &&
    raw.maxExperienceMonths >= 0
  ) {
    normalizedMaxExperienceMonths = raw.maxExperienceMonths;
  } else {
    errors.push(
      `Invalid "maxExperienceMonths" value (${String(raw.maxExperienceMonths)}); expected null or non-negative finite number.`
    );
  }

  // Validate optional experienceRequirementStatus (skip undefined, null, '')
  let normalizedExpStatus: OpportunityRecord['experienceRequirementStatus'] | undefined;
  if (
    raw.experienceRequirementStatus !== undefined &&
    raw.experienceRequirementStatus !== null &&
    raw.experienceRequirementStatus !== ''
  ) {
    if (
      !['zero_experience_explicit', 'explicit_range', 'unknown'].includes(
        String(raw.experienceRequirementStatus)
      )
    ) {
      errors.push(
        `Invalid "experienceRequirementStatus" value "${String(raw.experienceRequirementStatus)}".`
      );
    } else {
      normalizedExpStatus = raw.experienceRequirementStatus as OpportunityRecord['experienceRequirementStatus'];
    }
  } else if (raw.experienceRequirementStatus === '') {
    repairableIssues.push({
      field: 'experienceRequirementStatus',
      code: 'blank_optional_string',
      description: 'Optional field "experienceRequirementStatus" is an empty string.',
    });
  }

  // Validate optional unknownEligibilityFields (skip undefined, null)
  let normalizedUnknownFields: string[] | undefined;
  if (raw.unknownEligibilityFields !== undefined && raw.unknownEligibilityFields !== null) {
    if (
      !Array.isArray(raw.unknownEligibilityFields) ||
      !raw.unknownEligibilityFields.every((v) => typeof v === 'string' && v.trim().length > 0)
    ) {
      errors.push('Field "unknownEligibilityFields" must be an array of non-empty strings.');
    } else {
      normalizedUnknownFields = raw.unknownEligibilityFields as string[];
    }
  }

  // Validate optional deadlineExactAt (skip undefined, null, ''; coerce Firestore Timestamp)
  let normalizedDeadlineExactAt: string | undefined;
  if (raw.deadlineExactAt !== undefined && raw.deadlineExactAt !== null && raw.deadlineExactAt !== '') {
    const coerced = coerceIsoTimestampLike(raw.deadlineExactAt);
    if (!coerced.iso) {
      errors.push(`Invalid ISO-8601 timestamp in "deadlineExactAt": "${String(raw.deadlineExactAt)}".`);
    } else {
      normalizedDeadlineExactAt = coerced.iso;
      if (coerced.wasTimestampObject) {
        repairableIssues.push({
          field: 'deadlineExactAt',
          code: 'firestore_timestamp_field',
          description: 'deadlineExactAt is stored as a Firestore Timestamp object instead of an ISO string.',
        });
      }
    }
  } else if (raw.deadlineExactAt === '') {
    repairableIssues.push({
      field: 'deadlineExactAt',
      code: 'blank_optional_string',
      description: 'Optional field "deadlineExactAt" is an empty string.',
    });
  }

  // Validate enums
  if (
    typeof raw.category === 'string' &&
    !OPPORTUNITY_CATEGORIES.includes(raw.category as OpportunityRecord['category'])
  ) {
    errors.push(`Invalid "category" value "${raw.category}".`);
  }
  if (
    typeof raw.workMode === 'string' &&
    !ALLOWED_WORK_MODES.includes(raw.workMode as (typeof ALLOWED_WORK_MODES)[number])
  ) {
    errors.push(`Invalid "workMode" value "${raw.workMode}".`);
  }
  if (
    typeof raw.compensationType === 'string' &&
    !ALLOWED_COMPENSATION_TYPES.includes(
      raw.compensationType as (typeof ALLOWED_COMPENSATION_TYPES)[number]
    )
  ) {
    errors.push(`Invalid "compensationType" value "${raw.compensationType}".`);
  }
  if (
    typeof raw.deadlineType === 'string' &&
    !ALLOWED_DEADLINE_TYPES.includes(raw.deadlineType as (typeof ALLOWED_DEADLINE_TYPES)[number])
  ) {
    errors.push(`Invalid "deadlineType" value "${raw.deadlineType}".`);
  }

  let normalizedAvailabilityStatus: OpportunityRecord['availabilityStatus'] | undefined;
  if (
    raw.availabilityStatus !== undefined &&
    raw.availabilityStatus !== null &&
    raw.availabilityStatus !== ''
  ) {
    if (
      !ALLOWED_AVAILABILITY_STATUSES.includes(
        String(raw.availabilityStatus) as (typeof ALLOWED_AVAILABILITY_STATUSES)[number]
      )
    ) {
      errors.push(`Invalid "availabilityStatus" value "${String(raw.availabilityStatus)}".`);
    } else {
      normalizedAvailabilityStatus = raw.availabilityStatus as OpportunityRecord['availabilityStatus'];
    }
  } else if (raw.availabilityStatus === '') {
    repairableIssues.push({
      field: 'availabilityStatus',
      code: 'blank_optional_string',
      description: 'Optional field "availabilityStatus" is an empty string.',
    });
  }

  let normalizedApplicationCycleType: OpportunityRecord['applicationCycleType'] | undefined;
  if (
    raw.applicationCycleType !== undefined &&
    raw.applicationCycleType !== null &&
    raw.applicationCycleType !== ''
  ) {
    if (
      !ALLOWED_APPLICATION_CYCLE_TYPES.includes(
        String(raw.applicationCycleType) as (typeof ALLOWED_APPLICATION_CYCLE_TYPES)[number]
      )
    ) {
      errors.push(`Invalid "applicationCycleType" value "${String(raw.applicationCycleType)}".`);
    } else {
      normalizedApplicationCycleType = raw.applicationCycleType as OpportunityRecord['applicationCycleType'];
    }
  } else if (raw.applicationCycleType === '') {
    repairableIssues.push({
      field: 'applicationCycleType',
      code: 'blank_optional_string',
      description: 'Optional field "applicationCycleType" is an empty string.',
    });
  }

  if (
    typeof raw.sourceType === 'string' &&
    !ALLOWED_SOURCE_TYPES.includes(raw.sourceType as (typeof ALLOWED_SOURCE_TYPES)[number])
  ) {
    errors.push(`Invalid "sourceType" value "${raw.sourceType}".`);
  }

  if (
    normalizedArrays.eligibleStages.some(
      (stage) => !ACADEMIC_STAGES.includes(stage as OpportunityRecord['eligibleStages'][number])
    )
  ) {
    errors.push(
      `Invalid stage value in "eligibleStages": [${normalizedArrays.eligibleStages.join(', ')}].`
    );
  }

  // Validate status (admin reads also recognize legacy non-public statuses safely without losing records)
  const rawStatusValue = typeof raw.status === 'string' ? raw.status.trim() : '';
  const allowedStatuses = options.allowDraftStatus
    ? ['published', 'pending_review', 'expired', 'draft', 'rejected', 'archived', 'quarantined']
    : ['published', 'pending_review', 'expired'];
  if (rawStatusValue && !allowedStatuses.includes(rawStatusValue)) {
    errors.push(`Unsupported "status" value "${rawStatusValue}".`);
  }
  if (
    options.allowDraftStatus &&
    ['rejected', 'archived', 'quarantined'].includes(rawStatusValue)
  ) {
    repairableIssues.push({
      field: 'status',
      code: 'legacy_admin_status_value',
      description: `Legacy non-public status "${rawStatusValue}" normalized for admin inspection.`,
    });
  }

  // Validate URLs
  if (typeof raw.officialUrl === 'string' && raw.officialUrl.trim() && !isSafePublicHttpUrl(raw.officialUrl)) {
    errors.push(`Unsafe or invalid public URL in "officialUrl".`);
  }
  let normalizedCanonicalUrl: string | undefined;
  let normalizedApplicationUrl: string | undefined;
  for (const field of ['canonicalUrl', 'applicationUrl'] as const) {
    const val = raw[field];
    if (val === undefined || val === null || val === '') continue;
    if (typeof val !== 'string' || !isSafePublicHttpUrl(val)) {
      errors.push(`Unsafe or invalid public URL in "${field}".`);
    } else if (field === 'canonicalUrl') {
      normalizedCanonicalUrl = val.trim();
    } else {
      normalizedApplicationUrl = val.trim();
    }
  }

  // Validate optional metadata text & date fields (skip undefined, null, '')
  let cleanAssessmentDate: string | undefined;
  if (raw.assessmentDate !== undefined && raw.assessmentDate !== null && raw.assessmentDate !== '') {
    if (!isValidIsoCalendarDate(raw.assessmentDate)) {
      errors.push(`Invalid YYYY-MM-DD date in "assessmentDate": "${String(raw.assessmentDate)}".`);
    } else {
      cleanAssessmentDate = (raw.assessmentDate as string).trim();
    }
  }

  let cleanApplicationFee: string | undefined;
  if (raw.applicationFee !== undefined && raw.applicationFee !== null && raw.applicationFee !== '') {
    if (!isSafeMetadataText(raw.applicationFee, 160)) {
      errors.push('Field "applicationFee" exceeds 160 chars or contains unsafe characters.');
    } else {
      cleanApplicationFee = (raw.applicationFee as string).trim();
    }
  }

  let cleanApplicationInstructions: string | undefined;
  if (
    raw.applicationInstructions !== undefined &&
    raw.applicationInstructions !== null &&
    raw.applicationInstructions !== ''
  ) {
    if (!isSafeMetadataText(raw.applicationInstructions, 1500)) {
      errors.push('Field "applicationInstructions" exceeds 1500 chars or contains unsafe characters.');
    } else {
      cleanApplicationInstructions = (raw.applicationInstructions as string).trim();
    }
  }

  let cleanImportantDates: string | undefined;
  if (raw.importantDates !== undefined && raw.importantDates !== null && raw.importantDates !== '') {
    if (!isSafeMetadataText(raw.importantDates, 800)) {
      errors.push('Field "importantDates" exceeds 800 chars or contains unsafe characters.');
    } else {
      cleanImportantDates = (raw.importantDates as string).trim();
    }
  }

  if (errors.length > 0) {
    return {
      record: null,
      errors,
      repairableIssues,
      rawStatus,
      rawLifecycleState,
    };
  }

  const normalizedStatus: OpportunityRecord['status'] =
    rawStatusValue === 'draft' || rawStatusValue === 'quarantined'
      ? 'pending_review'
      : rawStatusValue === 'rejected' || rawStatusValue === 'archived'
        ? 'expired'
        : (rawStatusValue as OpportunityRecord['status']);

  const normalizedLifecycle =
    rawStatusValue === 'draft' && !raw.lifecycleState
      ? 'discovered'
      : rawStatusValue === 'quarantined' && !raw.lifecycleState
        ? 'needs_review'
        : rawStatusValue === 'rejected' && !raw.lifecycleState
          ? 'rejected'
          : rawStatusValue === 'archived' && !raw.lifecycleState
            ? 'archived'
            : raw.lifecycleState;

  // Build normalized record without leaking persisted `null` values onto optional properties
  const cleanedRaw: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (val === null && key !== 'maxExperienceMonths') continue;
    cleanedRaw[key] = val;
  }

  const record = {
    ...cleanedRaw,
    id,
    lastChecked: normalizedLastChecked!,
    requiredExam: normalizedRequiredExam!,
    eligibleStages: normalizedArrays.eligibleStages,
    eligibleDegrees: normalizedArrays.eligibleDegrees,
    requiredSkills: normalizedArrays.requiredSkills,
    eligibleBatches: normalizedEligibleBatches,
    maxExperienceMonths: normalizedMaxExperienceMonths,
    status: normalizedStatus,
    ...(normalizedLifecycle !== undefined ? { lifecycleState: normalizedLifecycle } : {}),
    ...(rawStatusValue === 'quarantined' ? { quarantinedForReview: true } : {}),
    ...(normalizedLastVerifiedAt !== undefined ? { lastVerifiedAt: normalizedLastVerifiedAt } : {}),
    ...(normalizedExpStatus !== undefined
      ? { experienceRequirementStatus: normalizedExpStatus }
      : {}),
    ...(normalizedUnknownFields !== undefined
      ? { unknownEligibilityFields: normalizedUnknownFields }
      : {}),
    ...(normalizedDeadlineExactAt !== undefined
      ? { deadlineExactAt: normalizedDeadlineExactAt }
      : {}),
    ...(normalizedAvailabilityStatus !== undefined
      ? { availabilityStatus: normalizedAvailabilityStatus }
      : {}),
    ...(normalizedApplicationCycleType !== undefined
      ? { applicationCycleType: normalizedApplicationCycleType }
      : {}),
    ...(normalizedCanonicalUrl !== undefined ? { canonicalUrl: normalizedCanonicalUrl } : {}),
    ...(normalizedApplicationUrl !== undefined ? { applicationUrl: normalizedApplicationUrl } : {}),
    ...(cleanAssessmentDate !== undefined ? { assessmentDate: cleanAssessmentDate } : {}),
    ...(cleanApplicationFee !== undefined ? { applicationFee: cleanApplicationFee } : {}),
    ...(cleanApplicationInstructions !== undefined
      ? { applicationInstructions: cleanApplicationInstructions }
      : {}),
    ...(cleanImportantDates !== undefined ? { importantDates: cleanImportantDates } : {}),
    createdBy: typeof raw.createdBy === 'string' ? raw.createdBy : '',
  } as unknown as OpportunityRecord;

  // Explicitly delete empty-string optional fields so callers see clean `undefined`
  for (const optKey of [
    'deadlineExactAt',
    'availabilityStatus',
    'applicationCycleType',
    'experienceRequirementStatus',
    'canonicalUrl',
    'applicationUrl',
    'assessmentDate',
    'applicationFee',
    'applicationInstructions',
    'importantDates',
  ] as const) {
    if ((record as unknown as Record<string, unknown>)[optKey] === '') {
      delete (record as unknown as Record<string, unknown>)[optKey];
    }
  }

  return {
    record,
    errors: [],
    repairableIssues,
    rawStatus,
    rawLifecycleState,
  };
}

/** Reject malformed catalogue records rather than filling gaps with sample data. */
export function readCatalogueRecord(
  id: string,
  raw: Record<string, unknown>,
  options: { allowDraftStatus?: boolean } = {}
): OpportunityRecord | null {
  return parseCatalogueRecordWithDiagnostics(id, raw, options).record;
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
 * - Excludes quarantined records and any record lacking recorded verification evidence
 *   (including legacy published records, community submissions, and fixture IDs).
 * - Rejects records with unsafe URLs.
 */
export function isLivePublicRecord(opp: OpportunityRecord): boolean {
  if (excludedPosting(opp)) return false;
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
  if (!hasRecordedVerificationEvidence(opp)) {
    return false;
  }
  return true;
}

export interface PublicAvailabilityAssessment {
  actionable: boolean;
  isExpiredOrClosed: boolean;
  isUpcomingOrPrepGuide: boolean;
  isHistoricallyEstimated: boolean;
  hasContradictoryDeadline: boolean;
  hasUnsupportedRollingDeadline: boolean;
  hasSourceEvidenceConflict: boolean;
  hasGenericPortalUrl: boolean;
  hasUnknownAvailability: boolean;
  hasUndisclosedRenewalOnly: boolean;
  recommendedLifecycle:
    | 'keep_live'
    | 'transition_to_expired'
    | 'quarantine_for_verification'
    | 'move_to_recurring_programs';
  reasons: string[];
}

const GENERIC_NON_SPECIFIC_PORTAL_HOSTS = new Set([
  'summerofcode.withgoogle.com',
  'theforage.com',
  'forage.com',
]);

const GENERIC_NON_SPECIFIC_QUERY_ID_KEYS = [
  'gh_jid',
  'jobid',
  'job_id',
  'jid',
  'postingid',
  'reqid',
  'requisition',
  'opportunityid',
  'schemeid',
  'id',
];

function detectGenericPortalHomepageForPublicGate(rawUrl: string): {
  isGeneric: boolean;
  reason: string | null;
} {
  if (!isSafePublicHttpUrl(rawUrl)) {
    return { isGeneric: true, reason: 'Official URL failed safe public http(s) URL validation.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { isGeneric: true, reason: 'Official URL is malformed.' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const normalizedPath =
    parsed.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '').toLowerCase() || '/';
  const hasIndividualQueryId = GENERIC_NON_SPECIFIC_QUERY_ID_KEYS.some((key) => {
    const val = parsed.searchParams.get(key);
    return typeof val === 'string' && val.trim().length >= 2;
  });
  if (hasIndividualQueryId) {
    return { isGeneric: false, reason: null };
  }

  if (GENERIC_NON_SPECIFIC_PORTAL_HOSTS.has(host)) {
    const segments = normalizedPath.split('/').filter(Boolean);
    if (
      segments.length === 0 ||
      (segments.length === 1 &&
        ['simulations', 'programs', 'about', 'rules', 'how-it-works', 'virtual-internships'].includes(
          segments[0]
        ))
    ) {
      return {
        isGeneric: true,
        reason: `Generic program homepage "${rawUrl}" does not point to an individual open opportunity or simulation page.`,
      };
    }
  }

  if (
    host === 'scholarships.gov.in' &&
    (normalizedPath === '/' ||
      normalizedPath === '/all-scholarships' ||
      normalizedPath === '/applicationform')
  ) {
    return {
      isGeneric: true,
      reason: `Generic NSP portal URL "${rawUrl}" lacks a scheme-specific guideline or specification document.`,
    };
  }

  if (normalizedPath === '/') {
    return {
      isGeneric: true,
      reason: `Root homepage URL "${rawUrl}" does not point to an individual opportunity notice.`,
    };
  }

  return { isGeneric: false, reason: null };
}

function hasVerifiedRollingBasis(opp: OpportunityRecord): boolean {
  const evidenceText = `${opp.supportingEvidence || ''} ${opp.verificationNotes || ''}`;
  const hasOmittedDeadlineDisclaimer =
    /no\s+fixed\s+closing\s+date\s+published|deadline\s+(?:is\s+)?(?:omitted|not\s+published|not\s+specified|unspecified)/i.test(
      evidenceText
    );
  if (hasOmittedDeadlineDisclaimer) {
    return false;
  }
  if (opp.availabilityStatus === 'explicit_rolling') {
    return true;
  }
  return /\b(official(?:ly)?\s+(?:states?|says?|confirms?)\s+.*rolling|explicit(?:ly)?\s+rolling|rolling\s+admissions|accepted\s+on\s+a\s+rolling\s+basis|open\s+year[- ]round|continuous\s+intake)\b/i.test(
    evidenceText
  );
}

/**
 * Evaluates whether a published record satisfies EligibleIQ's strict public availability gate.
 * Verified provenance alone NEVER establishes that student applications are currently open.
 */
export function assessPublicAvailabilityEligibility(
  opp: OpportunityRecord,
  referenceDate?: Date | string
): PublicAvailabilityAssessment {
  const reasons: string[] = [];

  if (!isLivePublicRecord(opp)) {
    reasons.push('Record failed baseline live publication/verification evidence gate.');
  }

  const contradiction = detectContradictoryDeadlineFields(
    {
      deadline: opp.deadline,
      deadlineExactAt: opp.deadlineExactAt,
      deadlineType: opp.deadlineType,
      availabilityStatus: opp.availabilityStatus,
    },
    referenceDate
  );
  if (contradiction.isContradictory) {
    reasons.push(...contradiction.reasons);
  }

  const isExpiredOrClosed =
    opp.deadlineType === 'Closed' ||
    opp.availabilityStatus === 'closed_window' ||
    isOpportunityDeadlineExpired(opp, referenceDate);
  if (isExpiredOrClosed) {
    reasons.push(
      `Opportunity deadline (${opp.deadlineExactAt || opp.deadline}) is closed or expired under IST evaluation.`
    );
  }

  const isHistoricallyEstimated = opp.deadlineType === 'Historically estimated';
  if (isHistoricallyEstimated) {
    reasons.push(
      `Deadline "${opp.deadline}" is historically estimated rather than officially announced for the current cycle.`
    );
  }

  const combinedPrepText = `${opp.title} ${opp.classification || ''}`;
  const isPrepGuide =
    /-prep(?:$|[-_])/i.test(opp.id) ||
    /\b(prep(?:aration)?\s+guide|prep\s+tracker|program\s+prep|readiness\s+guide|application\s+prep)\b/i.test(
      combinedPrepText
    );
  const todayIst = getIstCalendarDateKey(referenceDate);
  const hasFutureOpeningDate =
    typeof opp.openingDate === 'string' &&
    isValidIsoCalendarDate(opp.openingDate) &&
    opp.openingDate.trim() > todayIst;
  const isUpcomingOrPrepGuide =
    isPrepGuide ||
    opp.deadlineType === 'Upcoming' ||
    opp.availabilityStatus === 'upcoming_window' ||
    hasFutureOpeningDate;
  if (isPrepGuide) {
    reasons.push(
      'Preparation guide belongs in the recurring program directory until a current official application window opens.'
    );
  } else if (opp.deadlineType === 'Upcoming' || opp.availabilityStatus === 'upcoming_window') {
    reasons.push('Opportunity is marked as an upcoming window that is not yet open.');
  } else if (hasFutureOpeningDate) {
    reasons.push(
      `Application opening date (${opp.openingDate!.trim()}) is in the future relative to ${todayIst} IST.`
    );
  }

  const hasUnknownAvailability =
    opp.deadlineType === 'Unknown availability' || opp.availabilityStatus === 'unknown_availability';
  if (hasUnknownAvailability) {
    reasons.push('Opportunity availability status is unknown and requires official confirmation.');
  }

  const hasSourceEvidenceConflict =
    typeof opp.sourceEvidenceConflict === 'string' && opp.sourceEvidenceConflict.trim().length > 0;
  if (hasSourceEvidenceConflict) {
    reasons.push(`Unresolved source evidence conflict: ${opp.sourceEvidenceConflict!.trim()}`);
  }

  const hasUndisclosedRenewalOnly =
    opp.applicationCycleType === 'renewal_only' && !/\brenewal\b/i.test(opp.title);
  if (hasUndisclosedRenewalOnly) {
    reasons.push(
      'Renewal-only scholarship window must not be shown without explicit Renewal-only disclosure.'
    );
  }

  const genericUrlCheck = detectGenericPortalHomepageForPublicGate(opp.officialUrl);
  if (genericUrlCheck.isGeneric && genericUrlCheck.reason) {
    reasons.push(genericUrlCheck.reason);
  }

  const hasUnsupportedRollingDeadline =
    !isExpiredOrClosed &&
    opp.deadlineType === 'Rolling applications' &&
    !hasVerifiedRollingBasis(opp);
  if (hasUnsupportedRollingDeadline) {
    reasons.push(
      'Unsupported "Rolling applications" classification without explicit rolling evidence; use "Deadline unspecified" (open_deadline_unspecified) or provide official rolling confirmation.'
    );
  }

  const actionable =
    isLivePublicRecord(opp) &&
    !isExpiredOrClosed &&
    !contradiction.isContradictory &&
    !isHistoricallyEstimated &&
    !isUpcomingOrPrepGuide &&
    !hasUnknownAvailability &&
    !hasSourceEvidenceConflict &&
    !hasUndisclosedRenewalOnly &&
    !genericUrlCheck.isGeneric &&
    !hasUnsupportedRollingDeadline;

  const recommendedLifecycle: PublicAvailabilityAssessment['recommendedLifecycle'] = actionable
    ? 'keep_live'
    : isExpiredOrClosed
      ? 'transition_to_expired'
      : isPrepGuide
        ? 'move_to_recurring_programs'
        : 'quarantine_for_verification';

  return {
    actionable,
    isExpiredOrClosed,
    isUpcomingOrPrepGuide,
    isHistoricallyEstimated,
    hasContradictoryDeadline: contradiction.isContradictory,
    hasUnsupportedRollingDeadline,
    hasSourceEvidenceConflict,
    hasGenericPortalUrl: genericUrlCheck.isGeneric,
    hasUnknownAvailability,
    hasUndisclosedRenewalOnly,
    recommendedLifecycle,
    reasons,
  };
}

/**
 * Strict student-facing actionable opportunity gate:
 * - Must satisfy `isLivePublicRecord(opp)` (published, non-demo, non-quarantined, safe URLs,
 *   and recorded verification evidence).
 * - Must satisfy `assessPublicAvailabilityEligibility(opp, referenceDate)` (open window, not expired,
 *   not historically estimated, not upcoming/prep-guide, no contradictory dates, no unsupported rolling,
 *   no unresolved source conflict, no generic homepage URL).
 */
export function isActionablePublicRecord(
  opp: OpportunityRecord,
  referenceDate?: Date | string
): boolean {
  return assessPublicAvailabilityEligibility(opp, referenceDate).actionable;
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

export type LegacyRecommendedAction =
  | 'keep_live'
  | 'transition_to_expired'
  | 'quarantine_for_verification'
  | 'sync_public_projection'
  | 'remove_stale_projection'
  | 'no_action';

export interface LegacyCatalogueAssessment {
  id: string;
  title: string;
  organization: string;
  status: OpportunityRecord['status'];
  category: OpportunityRecord['category'];
  opportunityTypeClassification: string;
  officialUrl: string;
  deadline: string;
  deadlineLabel: string;
  isPastDeadline: boolean;
  isMissingDeadline: boolean;
  isExplicitRolling: boolean;
  classification: LegacyCatalogueClassification;
  publiclyDiscoverable: boolean;
  actionablePublicly: boolean;
  hasVerificationEvidence: boolean;
  verificationMetadataMissing: boolean;
  publicProjectionExists: boolean | null;
  publicProjectionInconsistent: boolean;
  requiresReview: boolean;
  shouldQuarantineNonDestructively: boolean;
  shouldTransitionToExpired: boolean;
  recommendedAction: LegacyRecommendedAction;
  reasons: string[];
  /** Non-destructive metadata-only reconciliation proposal. Never deletes records or fabricates verification evidence. */
  suggestedNonDestructivePatch: Record<string, unknown> | null;
}

export interface LegacyReconciliationOptions {
  referenceDate?: Date | string;
  publicProjectionIds?: ReadonlySet<string> | null;
}

/**
 * Evaluates a catalogue record under the 01B.06A / C02.02A.02 legacy reconciliation policy.
 * Never fabricates verification evidence or labels legacy records as verified.
 * Never deletes records; instead produces a non-destructive expiration or quarantine recommendation.
 */
export function classifyCatalogueRecordForLegacyReconciliation(
  opp: OpportunityRecord,
  options?: LegacyReconciliationOptions
): LegacyCatalogueAssessment {
  const reasons: string[] = [];
  const deadlineMetrics = getDeadlineMetrics(
    opp.deadline || '',
    options?.referenceDate,
    opp.deadlineExactAt
  );
  const isPastDeadline = isOpportunityDeadlineExpired(opp, options?.referenceDate);
  const isExplicitRolling = isExplicitRollingDeadline(opp.deadline, opp.deadlineType);
  const isMissingDeadline = deadlineMetrics.isMissingDeadline && !isExplicitRolling;
  const publicProjectionExists =
    options?.publicProjectionIds != null ? options.publicProjectionIds.has(opp.id) : null;

  const baseMeta = {
    id: opp.id,
    title: opp.title,
    organization: opp.organization,
    status: opp.status,
    category: opp.category,
    opportunityTypeClassification: opp.classification || opp.category,
    officialUrl: opp.officialUrl,
    deadline: opp.deadline,
    deadlineLabel: isExplicitRolling ? 'Rolling window' : deadlineMetrics.label,
    isPastDeadline,
    isMissingDeadline,
    isExplicitRolling,
    publicProjectionExists,
  };

  if (opp.isDemoData === true) {
    reasons.push('Demo/synthetic opportunity is strictly excluded from production discovery.');
    const inconsistent = publicProjectionExists === true;
    return {
      ...baseMeta,
      classification: 'demo_excluded',
      publiclyDiscoverable: false,
      actionablePublicly: false,
      hasVerificationEvidence: false,
      verificationMetadataMissing: false,
      publicProjectionInconsistent: inconsistent,
      requiresReview: false,
      shouldQuarantineNonDestructively: false,
      shouldTransitionToExpired: false,
      recommendedAction: inconsistent ? 'remove_stale_projection' : 'no_action',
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
    const inconsistent = publicProjectionExists === true;
    return {
      ...baseMeta,
      classification: 'private_lifecycle',
      publiclyDiscoverable: false,
      actionablePublicly: false,
      hasVerificationEvidence: hasRecordedVerificationEvidence(opp),
      verificationMetadataMissing: !opp.verificationStatus || !opp.lastVerifiedAt,
      publicProjectionInconsistent: inconsistent,
      requiresReview: opp.status === 'pending_review',
      shouldQuarantineNonDestructively: false,
      shouldTransitionToExpired: false,
      recommendedAction: inconsistent ? 'remove_stale_projection' : 'no_action',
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
    if (isPastDeadline) {
      reasons.push(`Deadline (${opp.deadline}) is past under IST evaluation.`);
    }
    const inconsistent = publicProjectionExists === true;
    const shouldExpire = isPastDeadline;
    return {
      ...baseMeta,
      classification: 'quarantined_or_unverified',
      publiclyDiscoverable: false,
      actionablePublicly: false,
      hasVerificationEvidence: false,
      verificationMetadataMissing: !opp.lastVerifiedAt,
      publicProjectionInconsistent: inconsistent,
      requiresReview: !shouldExpire,
      shouldQuarantineNonDestructively: !opp.quarantinedForReview && !shouldExpire,
      shouldTransitionToExpired: shouldExpire,
      recommendedAction: shouldExpire
        ? 'transition_to_expired'
        : !opp.quarantinedForReview
          ? 'quarantine_for_verification'
          : inconsistent
            ? 'remove_stale_projection'
            : 'no_action',
      reasons,
      suggestedNonDestructivePatch: shouldExpire
        ? {
            status: 'expired',
            lifecycleState: 'expired',
            deadlineType: 'Closed',
          }
        : opp.quarantinedForReview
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
    if (isPastDeadline) {
      reasons.push(`Deadline (${opp.deadline}) is already past under IST evaluation.`);
    }
    const inconsistent = publicProjectionExists === true;
    return {
      ...baseMeta,
      classification: 'fixture_without_evidence',
      publiclyDiscoverable: false,
      actionablePublicly: false,
      hasVerificationEvidence: false,
      verificationMetadataMissing: true,
      publicProjectionInconsistent: inconsistent,
      requiresReview: true,
      shouldQuarantineNonDestructively: true,
      shouldTransitionToExpired: isPastDeadline,
      recommendedAction: isPastDeadline
        ? 'transition_to_expired'
        : 'quarantine_for_verification',
      reasons,
      suggestedNonDestructivePatch: isPastDeadline
        ? {
            status: 'expired',
            lifecycleState: 'expired',
            deadlineType: 'Closed',
          }
        : {
            quarantinedForReview: true,
            quarantineReason: 'legacy_fixture_missing_verification_evidence',
            status: 'pending_review',
            lifecycleState: 'needs_review',
            verificationStatus: 'needs_review',
          },
    };
  }

  if (hasEvidence && isLivePublicRecord(opp)) {
    const availability = assessPublicAvailabilityEligibility(opp, options?.referenceDate);
    const actionable = availability.actionable;
    if (!actionable) {
      reasons.push(...availability.reasons);
    }
    const shouldExpire = isPastDeadline || availability.isExpiredOrClosed;
    const shouldQuarantine = !actionable && !shouldExpire;
    const inconsistent =
      publicProjectionExists !== null &&
      ((actionable && !publicProjectionExists) || (!actionable && publicProjectionExists));
    return {
      ...baseMeta,
      classification: 'verified_live',
      publiclyDiscoverable: actionable,
      actionablePublicly: actionable,
      hasVerificationEvidence: true,
      verificationMetadataMissing: false,
      publicProjectionInconsistent: inconsistent,
      requiresReview: !actionable,
      shouldQuarantineNonDestructively: shouldQuarantine,
      shouldTransitionToExpired: shouldExpire,
      recommendedAction: shouldExpire
        ? 'transition_to_expired'
        : shouldQuarantine
          ? 'quarantine_for_verification'
          : publicProjectionExists === false
            ? 'sync_public_projection'
            : 'keep_live',
      reasons,
      suggestedNonDestructivePatch: shouldExpire
        ? {
            status: 'expired',
            lifecycleState: 'expired',
            deadlineType: 'Closed',
            availabilityStatus: 'closed_window',
          }
        : shouldQuarantine
          ? {
              quarantinedForReview: true,
              quarantineReason: 'public_availability_gate_failed',
              status: 'pending_review',
              lifecycleState: 'needs_review',
              verificationStatus: 'needs_review',
            }
          : null,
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
  if (isPastDeadline) {
    reasons.push(`Deadline (${opp.deadline}) has already passed under IST evaluation.`);
  }

  const inconsistent = publicProjectionExists === true;
  return {
    ...baseMeta,
    classification: 'legacy_published_missing_verification',
    publiclyDiscoverable: false,
    actionablePublicly: false,
    hasVerificationEvidence: false,
    verificationMetadataMissing: true,
    publicProjectionInconsistent: inconsistent,
    requiresReview: true,
    shouldQuarantineNonDestructively: true,
    shouldTransitionToExpired: isPastDeadline,
    recommendedAction: isPastDeadline
      ? 'transition_to_expired'
      : 'quarantine_for_verification',
    reasons,
    suggestedNonDestructivePatch: isPastDeadline
      ? {
          status: 'expired',
          lifecycleState: 'expired',
          deadlineType: 'Closed',
        }
      : {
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
  pastDeadlinePublishedCount: number;
  actionableVerifiedCount: number;
  publicProjectionInconsistentCount: number;
  quarantineCandidateIds: string[];
  expiredCandidateIds: string[];
  staleProjectionIds: string[];
  missingProjectionIds: string[];
  reviewRequiredIds: string[];
  items: LegacyCatalogueAssessment[];
}

/**
 * Pure read-only inventory/reconciliation planner for legacy published records.
 * Never executes writes, never deletes documents, and never fabricates verification evidence.
 */
export function buildLegacyReconciliationPlan(
  records: OpportunityRecord[],
  options?: LegacyReconciliationOptions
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
  const expiredCandidateIds: string[] = [];
  const staleProjectionIds: string[] = [];
  const missingProjectionIds: string[] = [];
  const reviewRequiredIds: string[] = [];
  const items: LegacyCatalogueAssessment[] = [];
  let pastDeadlinePublishedCount = 0;
  let actionableVerifiedCount = 0;
  let publicProjectionInconsistentCount = 0;

  for (const record of records) {
    const assessment = classifyCatalogueRecordForLegacyReconciliation(record, options);
    items.push(assessment);
    counts[assessment.classification] += 1;
    if (assessment.actionablePublicly) {
      actionableVerifiedCount += 1;
    }
    if (record.status === 'published' && assessment.isPastDeadline) {
      pastDeadlinePublishedCount += 1;
    }
    if (assessment.publicProjectionInconsistent) {
      publicProjectionInconsistentCount += 1;
      if (assessment.publicProjectionExists === true && !assessment.actionablePublicly) {
        staleProjectionIds.push(record.id);
      } else if (assessment.publicProjectionExists === false && assessment.actionablePublicly) {
        missingProjectionIds.push(record.id);
      }
    }
    if (assessment.shouldTransitionToExpired) {
      expiredCandidateIds.push(record.id);
    }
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
    pastDeadlinePublishedCount,
    actionableVerifiedCount,
    publicProjectionInconsistentCount,
    quarantineCandidateIds,
    expiredCandidateIds,
    staleProjectionIds,
    missingProjectionIds,
    reviewRequiredIds,
    items,
  };
}
