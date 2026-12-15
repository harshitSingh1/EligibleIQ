/**
 * EligibleIQ — Portable Verified Opportunity Import & Bulk Review/Publication Engine (C02.03A)
 *
 * Bridges researched, provenance-backed opportunity datasets (JSON / JSONL) into EligibleIQ's
 * existing Firestore moderation workflow and supports owner-reviewed bulk publication through
 * the existing 01B.06A / C02.02B authoritative server services.
 *
 * Strict Governance Guarantees:
 * - Dry-run by default; zero Firestore mutations unless `mode === 'apply'`.
 * - Imports ALWAYS enter `pending_review` — never auto-published.
 * - Bulk publication strictly refuses unreviewed/blanket publication; requires explicit
 *   `approvePublish: true` AND explicitly selected candidate IDs or a reviewed approval manifest.
 * - Rejects unsafe URLs, expired deadlines (including exact closing timestamps like 5:00 PM IST),
 *   unsupported verification claims, conflicting experience/eligibility fields, and duplicates.
 * - Never fabricates missing eligibility or treats unknown experience as fresher-eligible.
 */

import type { Firestore } from 'firebase-admin/firestore';
import {
  ACADEMIC_STAGES,
  OPPORTUNITY_CATEGORIES,
  isOpportunityDeadlineExpired,
  parseExactOfficialDeadlineTimestamp,
  resolveExperienceRequirement,
  type ExperienceRequirementStatus,
  type OpportunityRecord,
} from '@/lib/opportunities-data';
import {
  ALLOWED_COMPENSATION_TYPES,
  ALLOWED_DEADLINE_TYPES,
  ALLOWED_SOURCE_TYPES,
  ALLOWED_WORK_MODES,
  isSafeMetadataText,
  isSafePublicHttpUrl,
  isValidIsoCalendarDate,
  isValidIsoTimestamp,
} from '@/lib/catalogue/records';
import {
  CatalogueServiceError,
  loadAdminOpportunityCatalogue,
  upsertAdminOpportunityServer,
} from '@/lib/catalogue/server';
import {
  listStagingItemsFromFirestore,
  type DurableIngestionStagingItem,
} from '@/lib/ingestion/durable-firestore-store';
import { reviewAndPublishStagingItemServer } from '@/lib/ingestion/durable-ingestion-orchestrator';
import {
  canonicalizeUrl,
  cleanText,
  normalizeOrganizationKey,
  normalizeTitleKey,
} from '@/lib/ingestion/normalization';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';

export const PORTABLE_CANDIDATE_SCHEMA_VERSION = 'eligibleiq.opportunity-candidates.v1';
export const BULK_APPROVAL_MANIFEST_SCHEMA_VERSION = 'eligibleiq.bulk-publish-manifest.v1';
export const MAX_PORTABLE_IMPORT_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_PORTABLE_CANDIDATES_PER_BATCH = 250;

const SAFE_CANDIDATE_ID_RE = /^[A-Za-z0-9_-]{3,128}$/;
const UNSAFE_SCRIPT_RE =
  /[\u0000-\u001F\u007F]|<\s*script\b|javascript\s*:|data\s*:\s*text\/html|on(?:error|load|click|focus|mouseover)\s*=/i;

export interface PortableOpportunityCandidateV1 {
  id?: string;
  title: string;
  organization: string;
  category: OpportunityRecord['category'];
  classification: string;
  summary: string;
  location: string;
  workMode: OpportunityRecord['workMode'];
  officialUrl: string;
  applicationUrl?: string;
  canonicalUrl?: string;
  sourceIdentifier: string;
  sourceType: OpportunityRecord['sourceType'];
  sourceName: string;
  /** Evidence explaining why this opportunity is currently verified as open/actionable. */
  availabilityEvidence: string;
  /** Evidence quoted/summarized from the official notice for eligibility requirements. */
  eligibilityEvidence: string;
  /** Evidence quoted/summarized from the official notice for the application deadline. */
  deadlineEvidence: string;
  /** Evidence quoted/summarized from the official notice for stipend/salary/grant/fee. */
  compensationEvidence: string;
  /** ISO-8601 UTC/IST timestamp when the official notice was verified. */
  verifiedAt: string;
  verificationMethod?: string;
  verificationStatus?: 'officially_verified' | 'verified_third_party' | 'needs_review';
  verificationNotes?: string;
  compensation: string;
  compensationType: OpportunityRecord['compensationType'];
  deadline: string; // YYYY-MM-DD or 'Rolling'
  /** Exact closing timestamp when official notice specifies a time (e.g. 2026-12-15T17:00:00+05:30). */
  deadlineExactAt?: string;
  deadlineType: OpportunityRecord['deadlineType'];
  openingDate?: string;
  assessmentDate?: string;
  applicationFee?: string;
  eligibleStages: OpportunityRecord['eligibleStages'];
  eligibleDegrees: string[];
  eligibleBatches: number[];
  eligibleBranches?: string[];
  minExperienceMonths?: number;
  maxExperienceMonths: number | null;
  experienceRequirementStatus?: ExperienceRequirementStatus;
  /** Explicit list of fields omitted or unconfirmed in the official notice. */
  unknownFields: string[];
  requiredSkills?: string[];
  requiredExam?: string;
  selectionProcess?: string;
  applicationInstructions?: string;
  importantDates?: string;
  requiredDocuments?: string[];
  ambiguousEligibilityNote?: string;
  minCgpa?: number;
  minPercentage?: number;
  noActiveBacklogsRequired?: boolean;
  notes?: string;
}

export interface PortableCandidateFileEnvelopeV1 {
  schemaVersion: typeof PORTABLE_CANDIDATE_SCHEMA_VERSION;
  datasetName?: string;
  preparedAt?: string;
  notes?: string;
  candidates: PortableOpportunityCandidateV1[];
}

export interface ParsedPortableCandidatesResult {
  format: 'json' | 'jsonl';
  schemaVersion: string;
  datasetName: string | null;
  candidates: Array<{ index: number; candidate: PortableOpportunityCandidateV1 }>;
  parseErrors: Array<{ index: number; line?: number; error: string }>;
}

/**
 * Parses a portable opportunity candidate dataset from JSON or JSONL with bounded size
 * and per-line error reporting.
 */
export function parsePortableCandidatesContent(
  rawContent: string,
  format: 'json' | 'jsonl' | 'auto' = 'auto'
): ParsedPortableCandidatesResult {
  if (typeof rawContent !== 'string' || !rawContent.trim()) {
    return {
      format: format === 'jsonl' ? 'jsonl' : 'json',
      schemaVersion: PORTABLE_CANDIDATE_SCHEMA_VERSION,
      datasetName: null,
      candidates: [],
      parseErrors: [{ index: 0, error: 'Import file content is empty.' }],
    };
  }
  const byteLength = Buffer.byteLength(rawContent, 'utf8');
  if (byteLength > MAX_PORTABLE_IMPORT_BYTES) {
    return {
      format: format === 'jsonl' ? 'jsonl' : 'json',
      schemaVersion: PORTABLE_CANDIDATE_SCHEMA_VERSION,
      datasetName: null,
      candidates: [],
      parseErrors: [
        {
          index: 0,
          error: `Import payload exceeds maximum allowed size (${MAX_PORTABLE_IMPORT_BYTES} bytes).`,
        },
      ],
    };
  }

  const trimmed = rawContent.trim();
  const effectiveFormat: 'json' | 'jsonl' =
    format !== 'auto'
      ? format
      : trimmed.startsWith('[') || (trimmed.startsWith('{') && !trimmed.includes('\n{'))
        ? 'json'
        : 'jsonl';

  if (effectiveFormat === 'json') {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      let items: unknown[];
      let schemaVersion = PORTABLE_CANDIDATE_SCHEMA_VERSION;
      let datasetName: string | null = null;

      if (Array.isArray(parsed)) {
        items = parsed;
      } else if (
        parsed &&
        typeof parsed === 'object' &&
        Array.isArray((parsed as { candidates?: unknown }).candidates)
      ) {
        const env = parsed as Partial<PortableCandidateFileEnvelopeV1>;
        schemaVersion =
          typeof env.schemaVersion === 'string' && env.schemaVersion.trim()
            ? env.schemaVersion.trim()
            : PORTABLE_CANDIDATE_SCHEMA_VERSION;
        datasetName = typeof env.datasetName === 'string' ? env.datasetName.trim() : null;
        items = env.candidates as unknown[];
      } else {
        return {
          format: 'json',
          schemaVersion,
          datasetName: null,
          candidates: [],
          parseErrors: [
            {
              index: 0,
              error:
                'JSON import must be either an array of candidates or an envelope object with a "candidates" array.',
            },
          ],
        };
      }

      if (items.length > MAX_PORTABLE_CANDIDATES_PER_BATCH) {
        return {
          format: 'json',
          schemaVersion,
          datasetName,
          candidates: [],
          parseErrors: [
            {
              index: 0,
              error: `Batch contains ${items.length} candidates, exceeding the safe batch limit of ${MAX_PORTABLE_CANDIDATES_PER_BATCH}.`,
            },
          ],
        };
      }

      const candidates: Array<{ index: number; candidate: PortableOpportunityCandidateV1 }> = [];
      const parseErrors: Array<{ index: number; line?: number; error: string }> = [];
      items.forEach((item, idx) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          parseErrors.push({ index: idx, error: 'Candidate entry must be a JSON object.' });
          return;
        }
        candidates.push({ index: idx, candidate: item as PortableOpportunityCandidateV1 });
      });

      return { format: 'json', schemaVersion, datasetName, candidates, parseErrors };
    } catch (err) {
      return {
        format: 'json',
        schemaVersion: PORTABLE_CANDIDATE_SCHEMA_VERSION,
        datasetName: null,
        candidates: [],
        parseErrors: [
          {
            index: 0,
            error: `Invalid JSON: ${err instanceof Error ? err.message : 'parse failure'}`,
          },
        ],
      };
    }
  }

  // JSONL format
  const lines = rawContent.split(/\r?\n/);
  const candidates: Array<{ index: number; candidate: PortableOpportunityCandidateV1 }> = [];
  const parseErrors: Array<{ index: number; line?: number; error: string }> = [];
  let recordIdx = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;
    if (recordIdx >= MAX_PORTABLE_CANDIDATES_PER_BATCH) {
      parseErrors.push({
        index: recordIdx,
        line: i + 1,
        error: `JSONL batch exceeded maximum safe batch limit of ${MAX_PORTABLE_CANDIDATES_PER_BATCH} records.`,
      });
      break;
    }
    try {
      const parsed = JSON.parse(line) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        parseErrors.push({
          index: recordIdx,
          line: i + 1,
          error: 'JSONL line must be a JSON object.',
        });
      } else {
        candidates.push({
          index: recordIdx,
          candidate: parsed as PortableOpportunityCandidateV1,
        });
      }
    } catch (err) {
      parseErrors.push({
        index: recordIdx,
        line: i + 1,
        error: `Invalid JSONL line ${i + 1}: ${err instanceof Error ? err.message : 'parse error'}`,
      });
    }
    recordIdx += 1;
  }

  return {
    format: 'jsonl',
    schemaVersion: PORTABLE_CANDIDATE_SCHEMA_VERSION,
    datasetName: null,
    candidates,
    parseErrors,
  };
}

function computeTokenJaccard(a: string, b: string): number {
  const setA = new Set(a.split(/\s+/).filter((t) => t.length >= 2));
  const setB = new Set(b.split(/\s+/).filter((t) => t.length >= 2));
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function deriveDeterministicCandidateId(candidate: {
  id?: string;
  organization: string;
  title: string;
}): string {
  if (candidate.id && SAFE_CANDIDATE_ID_RE.test(candidate.id.trim())) {
    return candidate.id.trim();
  }
  const slug = `${normalizeOrganizationKey(candidate.organization)}-${normalizeTitleKey(
    candidate.title
  )}`
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 88);
  return `opp-${slug || 'candidate'}`;
}

export type PortableCandidateEvaluationStatus =
  | 'valid_new'
  | 'duplicate_skipped'
  | 'rejected_expired'
  | 'rejected_invalid';

export interface PortableCandidateEvaluationItem {
  index: number;
  candidateId: string;
  title: string;
  organization: string;
  officialUrl: string;
  deadline: string;
  deadlineExactAt: string | null;
  status: PortableCandidateEvaluationStatus;
  errors: string[];
  warnings: string[];
  duplicateOfId: string | null;
  duplicateReason: string | null;
  normalizedPayload: Record<string, unknown> | null;
}

export interface PortableImportValidationReport {
  referenceNowIso: string;
  totalEvaluated: number;
  validNewCount: number;
  duplicateCount: number;
  expiredRejectedCount: number;
  invalidRejectedCount: number;
  items: PortableCandidateEvaluationItem[];
}

/**
 * Validates, deduplicates, checks IST / exact-timestamp expiration, and checks evidence/claim
 * consistency for a batch of portable opportunity candidates.
 */
export function validateAndEvaluatePortableCandidates(
  parsedCandidates: Array<{ index: number; candidate: PortableOpportunityCandidateV1 }>,
  existingOpportunities: OpportunityRecord[] = [],
  referenceNowIso: string = new Date().toISOString()
): PortableImportValidationReport {
  const existingById = new Map<string, OpportunityRecord>();
  const existingByCanonUrl = new Map<string, OpportunityRecord>();
  for (const opp of existingOpportunities) {
    existingById.set(opp.id, opp);
    for (const url of [opp.canonicalUrl, opp.officialUrl, opp.applicationUrl]) {
      if (!url) continue;
      const canon = canonicalizeUrl(url).canonicalUrl;
      if (canon) existingByCanonUrl.set(canon, opp);
    }
  }

  const seenBatchIds = new Set<string>();
  const seenBatchCanonUrls = new Set<string>();
  const seenBatchTitleOrg: Array<{ id: string; orgKey: string; titleKey: string }> = [];

  const items: PortableCandidateEvaluationItem[] = [];
  let validNewCount = 0;
  let duplicateCount = 0;
  let expiredRejectedCount = 0;
  let invalidRejectedCount = 0;

  for (const entry of parsedCandidates) {
    const c = entry.candidate;
    const errors: string[] = [];
    const warnings: string[] = [];

    const title = cleanText(c.title);
    const organization = cleanText(c.organization);
    const candidateId = deriveDeterministicCandidateId({
      id: c.id,
      organization: organization || `org-${entry.index}`,
      title: title || `candidate-${entry.index}`,
    });

    if (c.id !== undefined && !SAFE_CANDIDATE_ID_RE.test(String(c.id).trim())) {
      errors.push('Candidate id must match /^[A-Za-z0-9_-]{3,128}$/.');
    }
    if (title.length < 3 || title.length > 160) {
      errors.push('title must be between 3 and 160 characters.');
    }
    if (organization.length < 2 || organization.length > 120) {
      errors.push('organization must be between 2 and 120 characters.');
    }
    if (!OPPORTUNITY_CATEGORIES.includes(c.category)) {
      errors.push(`Invalid category "${String(c.category)}".`);
    }
    const classification = cleanText(c.classification || c.category);
    if (classification.length < 2 || classification.length > 40) {
      errors.push('classification must be between 2 and 40 characters.');
    }
    const summary = cleanText(c.summary);
    if (summary.length < 15 || summary.length > 600) {
      errors.push('summary must be between 15 and 600 characters.');
    }
    const location = cleanText(c.location);
    if (location.length < 2 || location.length > 80) {
      errors.push('location must be between 2 and 80 characters.');
    }
    if (!ALLOWED_WORK_MODES.includes(c.workMode)) {
      errors.push(`Invalid workMode "${String(c.workMode)}".`);
    }
    const compensation = cleanText(c.compensation);
    if (compensation.length < 1 || compensation.length > 100) {
      errors.push('compensation must be between 1 and 100 characters.');
    }
    if (!ALLOWED_COMPENSATION_TYPES.includes(c.compensationType)) {
      errors.push(`Invalid compensationType "${String(c.compensationType)}".`);
    }

    // URL safety checks
    const officialUrl = cleanText(c.officialUrl);
    if (!isSafePublicHttpUrl(officialUrl)) {
      errors.push('officialUrl must be a safe public http(s) URL (no localhost/private IPs/javascript:/credentials).');
    }
    const applicationUrl = cleanText(c.applicationUrl || '') || undefined;
    if (applicationUrl && !isSafePublicHttpUrl(applicationUrl)) {
      errors.push('applicationUrl failed public http(s) URL safety validation.');
    }
    const canonicalUrl = cleanText(c.canonicalUrl || '') || officialUrl;
    if (canonicalUrl && !isSafePublicHttpUrl(canonicalUrl)) {
      errors.push('canonicalUrl failed public http(s) URL safety validation.');
    }

    // Provenance & evidence checks
    const sourceIdentifier = cleanText(c.sourceIdentifier);
    if (!sourceIdentifier || sourceIdentifier.length > 120) {
      errors.push('sourceIdentifier is required (max 120 chars).');
    }
    if (!ALLOWED_SOURCE_TYPES.includes(c.sourceType)) {
      errors.push(`Invalid sourceType "${String(c.sourceType)}".`);
    }
    const sourceName = cleanText(c.sourceName);
    if (sourceName.length < 2 || sourceName.length > 100) {
      errors.push('sourceName must be between 2 and 100 characters.');
    }
    if (!isValidIsoTimestamp(c.verifiedAt)) {
      errors.push('verifiedAt must be a valid ISO-8601 verification timestamp.');
    }
    const availabilityEvidence = cleanText(c.availabilityEvidence);
    const eligibilityEvidence = cleanText(c.eligibilityEvidence);
    const deadlineEvidence = cleanText(c.deadlineEvidence);
    const compensationEvidence = cleanText(c.compensationEvidence);

    if (availabilityEvidence.length < 10) {
      errors.push('availabilityEvidence is required (>= 10 chars) to substantiate open status.');
    }
    if (eligibilityEvidence.length < 8) {
      errors.push('eligibilityEvidence is required (>= 8 chars).');
    }
    if (deadlineEvidence.length < 5) {
      errors.push('deadlineEvidence is required (>= 5 chars).');
    }
    if (compensationEvidence.length < 5) {
      errors.push('compensationEvidence is required (>= 5 chars).');
    }

    // Reject unsupported verification claims
    if (
      c.verificationStatus === 'officially_verified' &&
      c.sourceType === 'Community submission'
    ) {
      errors.push(
        'Unsupported claim: Community submission cannot claim officially_verified without official source provenance.'
      );
    }

    // Scan text fields for unsafe script/event payloads
    const allTextFields = [
      title,
      organization,
      summary,
      location,
      compensation,
      availabilityEvidence,
      eligibilityEvidence,
      deadlineEvidence,
      compensationEvidence,
      cleanText(c.selectionProcess),
      cleanText(c.applicationInstructions),
      cleanText(c.importantDates),
      cleanText(c.applicationFee),
      cleanText(c.ambiguousEligibilityNote),
    ];
    if (allTextFields.some((t) => UNSAFE_SCRIPT_RE.test(t))) {
      errors.push('Candidate contains prohibited control characters, script tags, or inline event handlers.');
    }

    // Deadline & exact closing timestamp validation
    const deadline = cleanText(c.deadline);
    if (!deadline || deadline.length > 40) {
      errors.push('deadline is required (YYYY-MM-DD or Rolling).');
    }
    if (!ALLOWED_DEADLINE_TYPES.includes(c.deadlineType)) {
      errors.push(`Invalid deadlineType "${String(c.deadlineType)}".`);
    }
    if (
      deadline &&
      deadline.toLowerCase() !== 'rolling' &&
      deadline.toLowerCase() !== 'tba' &&
      !isValidIsoCalendarDate(deadline) &&
      !parseExactOfficialDeadlineTimestamp(deadline)
    ) {
      errors.push(
        `deadline "${deadline}" must be a valid YYYY-MM-DD calendar date, ISO timestamp, or "Rolling".`
      );
    }

    let deadlineExactAt: string | null = null;
    if (c.deadlineExactAt !== undefined && c.deadlineExactAt !== '') {
      const parsedExact = parseExactOfficialDeadlineTimestamp(c.deadlineExactAt);
      if (!parsedExact) {
        errors.push(
          `deadlineExactAt "${c.deadlineExactAt}" must be a valid ISO-8601 timestamp with timezone offset.`
        );
      } else {
        deadlineExactAt = parsedExact.isoTimestamp;
        if (isValidIsoCalendarDate(deadline) && parsedExact.calendarDate !== deadline) {
          errors.push(
            `Conflicting deadline fields: deadline="${deadline}" does not match deadlineExactAt calendar date "${parsedExact.calendarDate}".`
          );
        }
      }
    } else {
      const exactFromEvidence = parseExactOfficialDeadlineTimestamp(deadlineEvidence);
      if (exactFromEvidence && isValidIsoCalendarDate(deadline) && exactFromEvidence.calendarDate === deadline) {
        deadlineExactAt = exactFromEvidence.isoTimestamp;
      }
    }

    if (c.assessmentDate !== undefined && c.assessmentDate !== '') {
      if (!isValidIsoCalendarDate(c.assessmentDate)) {
        errors.push('assessmentDate must be a valid YYYY-MM-DD date.');
      }
    }
    if (c.applicationFee !== undefined && c.applicationFee !== '') {
      if (!isSafeMetadataText(c.applicationFee, 160)) {
        errors.push('applicationFee contains unsafe text or exceeds 160 chars.');
      }
    }

    // Unknown fields & experience/eligibility consistency checks
    if (!Array.isArray(c.unknownFields)) {
      errors.push('unknownFields must be explicitly provided as a string array (use [] if none).');
    }
    const unknownFields = Array.isArray(c.unknownFields)
      ? Array.from(new Set(c.unknownFields.map((f) => cleanText(String(f)).toLowerCase()).filter(Boolean)))
      : [];

    const eligibleStages = Array.isArray(c.eligibleStages) ? c.eligibleStages : [];
    if (eligibleStages.some((s) => !ACADEMIC_STAGES.includes(s))) {
      errors.push('eligibleStages contains an unsupported academic stage value.');
    }
    const eligibleDegrees = Array.isArray(c.eligibleDegrees)
      ? c.eligibleDegrees.map((d) => cleanText(d)).filter(Boolean)
      : [];
    const eligibleBatches = Array.isArray(c.eligibleBatches) ? c.eligibleBatches : [];
    if (
      eligibleBatches.some(
        (b) => typeof b !== 'number' || !Number.isInteger(b) || b < 2015 || b > 2040
      )
    ) {
      errors.push('eligibleBatches entries must be integer graduation years between 2015 and 2040.');
    }

    const minExp = c.minExperienceMonths;
    const maxExp = c.maxExperienceMonths;
    if (
      minExp !== undefined &&
      (typeof minExp !== 'number' || !Number.isInteger(minExp) || minExp < 0 || minExp > 120)
    ) {
      errors.push('minExperienceMonths must be an integer between 0 and 120.');
    }
    if (
      maxExp !== null &&
      (typeof maxExp !== 'number' || !Number.isInteger(maxExp) || maxExp < 0 || maxExp > 120)
    ) {
      errors.push('maxExperienceMonths must be null (when unknown/min-only) or an integer between 0 and 120.');
    }
    if (typeof minExp === 'number' && typeof maxExp === 'number' && minExp > maxExp) {
      errors.push('Conflicting experience fields: minExperienceMonths cannot exceed maxExperienceMonths.');
    }

    const expStatus: ExperienceRequirementStatus =
      c.experienceRequirementStatus ??
      (maxExp === null && minExp === undefined
        ? 'unknown'
        : maxExp === 0 && (minExp ?? 0) === 0
          ? 'zero_experience_explicit'
          : 'explicit_range');

    if (expStatus === 'unknown' && maxExp !== null) {
      errors.push(
        'Conflicting experience claim: experienceRequirementStatus="unknown" requires maxExperienceMonths: null (never 0).'
      );
    }
    if (unknownFields.includes('experience') && maxExp !== null) {
      errors.push(
        'Conflicting experience claim: "experience" is listed in unknownFields so maxExperienceMonths must be null.'
      );
    }
    if (expStatus === 'zero_experience_explicit' && typeof minExp === 'number' && minExp > 0) {
      errors.push(
        'Conflicting experience claim: zero_experience_explicit cannot be paired with minExperienceMonths > 0.'
      );
    }

    if (expStatus === 'unknown') {
      if (!unknownFields.includes('experience')) unknownFields.push('experience');
      warnings.push('Experience requirement is unknown/omitted in official notice.');
    }
    if (eligibleDegrees.length === 0) {
      if (!unknownFields.includes('degrees')) unknownFields.push('degrees');
      warnings.push('Eligible degrees not explicitly specified.');
    }
    if (eligibleBatches.length === 0) {
      if (!unknownFields.includes('batches')) unknownFields.push('batches');
      warnings.push('Eligible graduation batches not explicitly specified.');
    }
    if (eligibleStages.length === 0) {
      if (!unknownFields.includes('stages')) unknownFields.push('stages');
      warnings.push('Eligible academic stages not explicitly specified.');
    }

    // Check expiration (including exact closing timestamp!)
    const isExpired =
      errors.length === 0 &&
      isOpportunityDeadlineExpired(
        {
          deadline,
          deadlineExactAt: deadlineExactAt ?? undefined,
          deadlineType: c.deadlineType,
          status: 'published',
          lifecycleState: 'published',
        },
        referenceNowIso
      );

    // Duplicate detection (against existing Firestore catalogue + earlier records in this batch)
    const canonOfficial = officialUrl ? canonicalizeUrl(officialUrl).canonicalUrl : '';
    const canonPrimary = canonicalUrl ? canonicalizeUrl(canonicalUrl).canonicalUrl : '';
    const normOrg = normalizeOrganizationKey(organization);
    const normTitle = normalizeTitleKey(title);

    let duplicateOfId: string | null = null;
    let duplicateReason: string | null = null;

    if (existingById.has(candidateId)) {
      duplicateOfId = candidateId;
      duplicateReason = `Exact opportunity ID "${candidateId}" already exists in catalogue.`;
    } else if (seenBatchIds.has(candidateId)) {
      duplicateOfId = candidateId;
      duplicateReason = `Duplicate candidate ID "${candidateId}" within the same import file.`;
    } else if (canonPrimary && existingByCanonUrl.has(canonPrimary)) {
      const match = existingByCanonUrl.get(canonPrimary)!;
      duplicateOfId = match.id;
      duplicateReason = `Canonical URL matches existing opportunity "${match.id}" (${match.title}).`;
    } else if (canonOfficial && existingByCanonUrl.has(canonOfficial)) {
      const match = existingByCanonUrl.get(canonOfficial)!;
      duplicateOfId = match.id;
      duplicateReason = `Official URL matches existing opportunity "${match.id}" (${match.title}).`;
    } else if (canonPrimary && seenBatchCanonUrls.has(canonPrimary)) {
      duplicateOfId = 'batch_duplicate';
      duplicateReason = `Duplicate canonical URL "${canonPrimary}" within the same import file.`;
    } else if (normOrg && normTitle) {
      for (const opp of existingOpportunities) {
        if (normalizeOrganizationKey(opp.organization) !== normOrg) continue;
        const sim = computeTokenJaccard(normalizeTitleKey(opp.title), normTitle);
        if (sim >= 0.85) {
          duplicateOfId = opp.id;
          duplicateReason = `High title+organization similarity (${Math.round(sim * 100)}%) with existing opportunity "${opp.id}".`;
          break;
        }
      }
      if (!duplicateOfId) {
        for (const prev of seenBatchTitleOrg) {
          if (prev.orgKey !== normOrg) continue;
          const sim = computeTokenJaccard(prev.titleKey, normTitle);
          if (sim >= 0.85) {
            duplicateOfId = prev.id;
            duplicateReason = `High title+organization similarity (${Math.round(sim * 100)}%) with earlier batch candidate "${prev.id}".`;
            break;
          }
        }
      }
    }

    let status: PortableCandidateEvaluationStatus;
    let normalizedPayload: Record<string, unknown> | null = null;

    if (errors.length > 0) {
      status = 'rejected_invalid';
      invalidRejectedCount += 1;
    } else if (isExpired) {
      status = 'rejected_expired';
      expiredRejectedCount += 1;
      errors.push(
        `Opportunity deadline (${deadlineExactAt || deadline}) has already passed relative to ${referenceNowIso}. Rejected from actionable import.`
      );
    } else if (duplicateOfId) {
      status = 'duplicate_skipped';
      duplicateCount += 1;
      warnings.push(duplicateReason || 'Duplicate listing detected.');
    } else {
      status = 'valid_new';
      validNewCount += 1;
      seenBatchIds.add(candidateId);
      if (canonPrimary) seenBatchCanonUrls.add(canonPrimary);
      if (canonOfficial) seenBatchCanonUrls.add(canonOfficial);
      seenBatchTitleOrg.push({ id: candidateId, orgKey: normOrg, titleKey: normTitle });

      const supportingEvidenceParts = [
        `sourceIdentifier=${sourceIdentifier}`,
        `verifiedAt=${c.verifiedAt}`,
        `availability=${availabilityEvidence}`,
        `deadline=${deadlineEvidence}`,
        `eligibility=${eligibilityEvidence}`,
        `compensation=${compensationEvidence}`,
        unknownFields.length > 0 ? `unknownFields=[${unknownFields.join(', ')}]` : '',
      ].filter(Boolean);

      normalizedPayload = {
        id: candidateId,
        title,
        organization,
        category: c.category,
        classification,
        summary,
        location,
        workMode: c.workMode,
        compensation,
        compensationType: c.compensationType,
        deadline,
        ...(deadlineExactAt ? { deadlineExactAt } : {}),
        deadlineType: c.deadlineType,
        eligibleStages,
        eligibleDegrees,
        eligibleBatches,
        ...(minExp !== undefined ? { minExperienceMonths: minExp } : {}),
        maxExperienceMonths: maxExp,
        experienceRequirementStatus: expStatus,
        ...(unknownFields.length > 0 ? { unknownEligibilityFields: unknownFields } : {}),
        requiredSkills: Array.isArray(c.requiredSkills)
          ? c.requiredSkills.map((s) => cleanText(s)).filter(Boolean).slice(0, 15)
          : [],
        requiredExam: cleanText(c.requiredExam) || 'None',
        officialUrl,
        ...(applicationUrl ? { applicationUrl } : {}),
        ...(canonicalUrl ? { canonicalUrl } : {}),
        sourceType: c.sourceType,
        sourceName,
        ...(c.openingDate ? { openingDate: cleanText(c.openingDate) } : {}),
        ...(c.assessmentDate ? { assessmentDate: cleanText(c.assessmentDate) } : {}),
        ...(c.applicationFee ? { applicationFee: cleanText(c.applicationFee) } : {}),
        ...(c.selectionProcess ? { selectionProcess: cleanText(c.selectionProcess) } : {}),
        ...(c.applicationInstructions
          ? { applicationInstructions: cleanText(c.applicationInstructions) }
          : {}),
        ...(c.importantDates ? { importantDates: cleanText(c.importantDates) } : {}),
        ...(Array.isArray(c.requiredDocuments) && c.requiredDocuments.length > 0
          ? { requiredDocuments: c.requiredDocuments.map((d) => cleanText(d)).filter(Boolean) }
          : {}),
        ...(Array.isArray(c.eligibleBranches) && c.eligibleBranches.length > 0
          ? { eligibleBranches: c.eligibleBranches.map((b) => cleanText(b)).filter(Boolean) }
          : {}),
        ...(typeof c.minCgpa === 'number' ? { minCgpa: c.minCgpa } : {}),
        ...(typeof c.minPercentage === 'number' ? { minPercentage: c.minPercentage } : {}),
        ...(typeof c.noActiveBacklogsRequired === 'boolean'
          ? { noActiveBacklogsRequired: c.noActiveBacklogsRequired }
          : {}),
        ...(c.ambiguousEligibilityNote
          ? { ambiguousEligibilityNote: cleanText(c.ambiguousEligibilityNote) }
          : unknownFields.length > 0
            ? {
                ambiguousEligibilityNote: `Official notice did not explicitly specify: ${unknownFields.join(', ')}. Verify directly on the official portal.`,
              }
            : {}),
        primarySourceId: sourceIdentifier,
        verificationMethod:
          cleanText(c.verificationMethod) ||
          `Official notice verification (${sourceIdentifier}) at ${c.verifiedAt}`,
        verificationNotes:
          cleanText(c.verificationNotes) ||
          `Imported into pending_review queue for owner review. Verified at ${c.verifiedAt}. ${
            c.notes ? cleanText(c.notes) : ''
          }`.trim(),
        supportingEvidence: supportingEvidenceParts.join(' | ').slice(0, 1200),
      };
    }

    items.push({
      index: entry.index,
      candidateId,
      title: title || '(missing title)',
      organization: organization || '(missing organization)',
      officialUrl: officialUrl || '',
      deadline: deadline || '',
      deadlineExactAt,
      status,
      errors,
      warnings,
      duplicateOfId,
      duplicateReason,
      normalizedPayload,
    });
  }

  return {
    referenceNowIso,
    totalEvaluated: parsedCandidates.length,
    validNewCount,
    duplicateCount,
    expiredRejectedCount,
    invalidRejectedCount,
    items,
  };
}

export interface PortableImportExecutionResult {
  mode: 'dry_run' | 'apply';
  validationReport: PortableImportValidationReport;
  persistedPendingReviewIds: string[];
  persistenceErrors: Array<{ candidateId: string; error: string }>;
  autoPublishedCount: 0;
}

/**
 * Imports validated portable opportunity candidates strictly into EligibleIQ's existing
 * `pending_review` moderation workflow via `upsertAdminOpportunityServer`.
 * Never auto-publishes candidates to `/publicOpportunities`.
 */
export async function importPortableCandidatesServer(
  actor: VerifiedServerIdentity | null | undefined,
  parsedCandidates: Array<{ index: number; candidate: PortableOpportunityCandidateV1 }>,
  options: {
    db?: Firestore | null;
    mode?: 'dry_run' | 'apply';
    nowIso?: string;
    reason?: string;
  } = {}
): Promise<PortableImportExecutionResult> {
  const mode = options.mode ?? 'dry_run';
  const nowIso = options.nowIso ?? new Date().toISOString();

  const existingLoaded = await loadAdminOpportunityCatalogue(actor, {
    db: options.db,
    referenceDate: nowIso,
  });

  const validationReport = validateAndEvaluatePortableCandidates(
    parsedCandidates,
    existingLoaded.opportunities,
    nowIso
  );

  if (mode === 'dry_run') {
    return {
      mode: 'dry_run',
      validationReport,
      persistedPendingReviewIds: [],
      persistenceErrors: [],
      autoPublishedCount: 0,
    };
  }

  const persistedPendingReviewIds: string[] = [];
  const persistenceErrors: Array<{ candidateId: string; error: string }> = [];

  for (const item of validationReport.items) {
    if (item.status !== 'valid_new' || !item.normalizedPayload) continue;
    try {
      const res = await upsertAdminOpportunityServer(
        actor,
        {
          ...item.normalizedPayload,
          id: item.candidateId,
          // Strictly enforce pending_review moderation state; NEVER auto-publish!
          targetStatus: 'pending_review',
          verificationStatus: 'needs_review',
          reason:
            cleanText(options.reason || '') ||
            `Bulk portable candidate import (${item.candidateId}) staged into pending_review for owner verification`,
        },
        { db: options.db, nowIso }
      );
      persistedPendingReviewIds.push(res.opportunity.id);
    } catch (err) {
      persistenceErrors.push({
        candidateId: item.candidateId,
        error: err instanceof Error ? err.message : 'Failed to persist pending_review candidate.',
      });
    }
  }

  return {
    mode: 'apply',
    validationReport,
    persistedPendingReviewIds,
    persistenceErrors,
    autoPublishedCount: 0,
  };
}

// =============================================================================
// Bulk Moderation Review Report & Explicit Approval Manifest Publication
// =============================================================================

export type BulkReviewCandidateSourceKind = 'opportunity_pending_review' | 'ingestion_staging';

export type BulkReviewProposedAction =
  | 'ready_for_approval'
  | 'hold_needs_verification'
  | 'reject_expired'
  | 'reject_duplicate';

export interface BulkReviewCandidateReportItem {
  candidateId: string;
  sourceKind: BulkReviewCandidateSourceKind;
  title: string;
  organization: string;
  category: OpportunityRecord['category'];
  proposedClassification: string;
  deadline: string;
  deadlineExactAt: string | null;
  deadlineType: OpportunityRecord['deadlineType'];
  isExpired: boolean;
  officialEvidenceLinks: string[];
  eligibilityUncertainty: string[];
  verificationWarnings: string[];
  duplicateWarnings: string[];
  proposedPublicationAction: BulkReviewProposedAction;
  recommendedVerificationStatus: 'officially_verified' | 'verified_third_party';
  recommendedVerificationMethod: string;
}

export interface BulkApprovalManifestEntry {
  candidateId: string;
  sourceKind: BulkReviewCandidateSourceKind;
  title: string;
  organization: string;
  approved: boolean;
  verificationStatus: 'officially_verified' | 'verified_third_party';
  verificationMethod: string;
  verificationNotes: string;
  proposedActionAtReview: BulkReviewProposedAction;
}

export interface BulkPublishApprovalManifestV1 {
  schemaVersion: typeof BULK_APPROVAL_MANIFEST_SCHEMA_VERSION;
  generatedAt: string;
  reviewReferenceNowIso: string;
  instructions: string;
  entries: BulkApprovalManifestEntry[];
}

export interface BulkReviewReport {
  generatedAt: string;
  totalPendingCandidates: number;
  readyForApprovalCount: number;
  holdNeedsVerificationCount: number;
  rejectExpiredCount: number;
  rejectDuplicateCount: number;
  items: BulkReviewCandidateReportItem[];
  approvalManifestTemplate: BulkPublishApprovalManifestV1;
}

/**
 * Generates a structured owner review report across pending `opportunities` and pending
 * `ingestionStagingItems`, highlighting official evidence links, deadline status,
 * eligibility uncertainty, verification warnings, duplicate warnings, and a dry approval manifest.
 */
export function buildBulkReviewReport(params: {
  pendingOpportunities: OpportunityRecord[];
  pendingStagingItems: DurableIngestionStagingItem[];
  publishedOpportunities: OpportunityRecord[];
  referenceNowIso?: string;
}): BulkReviewReport {
  const nowIso = params.referenceNowIso ?? new Date().toISOString();
  const publishedCanonUrls = new Map<string, OpportunityRecord>();
  for (const pub of params.publishedOpportunities) {
    for (const u of [pub.canonicalUrl, pub.officialUrl, pub.applicationUrl]) {
      if (!u) continue;
      const c = canonicalizeUrl(u).canonicalUrl;
      if (c) publishedCanonUrls.set(c, pub);
    }
  }

  const items: BulkReviewCandidateReportItem[] = [];

  const evaluateCommon = (rec: {
    candidateId: string;
    sourceKind: BulkReviewCandidateSourceKind;
    title: string;
    organization: string;
    category: OpportunityRecord['category'];
    classification: string;
    deadline: string;
    deadlineExactAt?: string;
    deadlineType: OpportunityRecord['deadlineType'];
    officialUrl: string;
    applicationUrl?: string;
    canonicalUrl?: string;
    sourceType: OpportunityRecord['sourceType'];
    sourceName: string;
    eligibleStages: OpportunityRecord['eligibleStages'];
    eligibleDegrees: string[];
    eligibleBatches: number[];
    minExperienceMonths?: number;
    maxExperienceMonths: number | null;
    experienceRequirementStatus?: ExperienceRequirementStatus;
    unknownEligibilityFields?: string[];
    ambiguousEligibilityNote?: string;
    compensation: string;
    verificationMethod?: string;
    supportingEvidence?: string;
  }): BulkReviewCandidateReportItem => {
    const links = Array.from(
      new Set(
        [rec.officialUrl, rec.applicationUrl, rec.canonicalUrl].filter(
          (u): u is string => typeof u === 'string' && isSafePublicHttpUrl(u)
        )
      )
    );
    const eligibilityUncertainty: string[] = [];
    const verificationWarnings: string[] = [];
    const duplicateWarnings: string[] = [];

    const exp = resolveExperienceRequirement({
      minExperienceMonths: rec.minExperienceMonths,
      maxExperienceMonths: rec.maxExperienceMonths,
      experienceRequirementStatus: rec.experienceRequirementStatus,
      unknownEligibilityFields: rec.unknownEligibilityFields,
    });
    if (exp.kind === 'unknown') {
      eligibilityUncertainty.push('Experience requirement unknown (not stated in official notice)');
    }
    if (!rec.eligibleDegrees || rec.eligibleDegrees.length === 0) {
      eligibilityUncertainty.push('Eligible degrees unspecified');
    }
    if (!rec.eligibleBatches || rec.eligibleBatches.length === 0) {
      eligibilityUncertainty.push('Eligible graduation batches unspecified');
    }
    if (!rec.eligibleStages || rec.eligibleStages.length === 0) {
      eligibilityUncertainty.push('Eligible academic stages unspecified');
    }
    if (rec.ambiguousEligibilityNote) {
      eligibilityUncertainty.push(rec.ambiguousEligibilityNote);
    }

    if (links.length === 0) {
      verificationWarnings.push('Missing safe public official URL');
    }
    if (!rec.deadline || /^(tba|unknown)/i.test(rec.deadline.trim())) {
      verificationWarnings.push(`Deadline requires confirmation ("${rec.deadline || 'missing'}")`);
    }
    if (!rec.compensation || /not specified|not stated/i.test(rec.compensation)) {
      verificationWarnings.push('Compensation not explicitly specified in source notice');
    }
    if (rec.sourceType === 'Community submission') {
      verificationWarnings.push('Community submission requires direct primary portal check');
    }

    const isExpired = isOpportunityDeadlineExpired(
      {
        deadline: rec.deadline,
        deadlineExactAt: rec.deadlineExactAt,
        deadlineType: rec.deadlineType,
        status: 'published',
        lifecycleState: 'published',
      },
      nowIso
    );
    if (isExpired) {
      verificationWarnings.push(
        `Deadline (${rec.deadlineExactAt || rec.deadline}) has already passed relative to ${nowIso}`
      );
    }

    for (const u of links) {
      const canon = canonicalizeUrl(u).canonicalUrl;
      const existingPub = canon ? publishedCanonUrls.get(canon) : undefined;
      if (existingPub && existingPub.id !== rec.candidateId) {
        duplicateWarnings.push(
          `Canonical URL already live on published opportunity "${existingPub.id}" (${existingPub.title})`
        );
      }
    }
    const normOrg = normalizeOrganizationKey(rec.organization);
    const normTitle = normalizeTitleKey(rec.title);
    for (const pub of params.publishedOpportunities) {
      if (pub.id === rec.candidateId) continue;
      if (normalizeOrganizationKey(pub.organization) !== normOrg) continue;
      const sim = computeTokenJaccard(normalizeTitleKey(pub.title), normTitle);
      if (sim >= 0.85) {
        duplicateWarnings.push(
          `High title+org overlap (${Math.round(sim * 100)}%) with live opportunity "${pub.id}"`
        );
      }
    }

    let proposedPublicationAction: BulkReviewProposedAction = 'ready_for_approval';
    if (isExpired) {
      proposedPublicationAction = 'reject_expired';
    } else if (duplicateWarnings.length > 0) {
      proposedPublicationAction = 'reject_duplicate';
    } else if (
      links.length === 0 ||
      rec.sourceType === 'Community submission' ||
      /^(unknown)/i.test((rec.deadline || '').trim())
    ) {
      proposedPublicationAction = 'hold_needs_verification';
    }

    const recommendedVerificationStatus: 'officially_verified' | 'verified_third_party' =
      rec.sourceType === 'Official source' || rec.sourceType === 'Authorized partner source'
        ? 'officially_verified'
        : 'verified_third_party';

    return {
      candidateId: rec.candidateId,
      sourceKind: rec.sourceKind,
      title: rec.title,
      organization: rec.organization,
      category: rec.category,
      proposedClassification: rec.classification || rec.category,
      deadline: rec.deadline,
      deadlineExactAt: rec.deadlineExactAt ?? null,
      deadlineType: rec.deadlineType,
      isExpired,
      officialEvidenceLinks: links,
      eligibilityUncertainty,
      verificationWarnings,
      duplicateWarnings,
      proposedPublicationAction,
      recommendedVerificationStatus,
      recommendedVerificationMethod:
        rec.verificationMethod ||
        `Owner review of official source notice (${rec.sourceName})`,
    };
  };

  for (const opp of params.pendingOpportunities) {
    if (opp.status !== 'pending_review') continue;
    items.push(
      evaluateCommon({
        candidateId: opp.id,
        sourceKind: 'opportunity_pending_review',
        title: opp.title,
        organization: opp.organization,
        category: opp.category,
        classification: opp.classification,
        deadline: opp.deadline,
        deadlineExactAt: opp.deadlineExactAt,
        deadlineType: opp.deadlineType,
        officialUrl: opp.officialUrl,
        applicationUrl: opp.applicationUrl,
        canonicalUrl: opp.canonicalUrl,
        sourceType: opp.sourceType,
        sourceName: opp.sourceName,
        eligibleStages: opp.eligibleStages,
        eligibleDegrees: opp.eligibleDegrees,
        eligibleBatches: opp.eligibleBatches,
        minExperienceMonths: opp.minExperienceMonths,
        maxExperienceMonths: opp.maxExperienceMonths,
        experienceRequirementStatus: opp.experienceRequirementStatus,
        unknownEligibilityFields: opp.unknownEligibilityFields,
        ambiguousEligibilityNote: opp.ambiguousEligibilityNote,
        compensation: opp.compensation,
        verificationMethod: opp.verificationMethod,
        supportingEvidence: opp.supportingEvidence,
      })
    );
  }

  for (const st of params.pendingStagingItems) {
    if (st.status !== 'pending_review') continue;
    const p = st.proposedOpportunity;
    items.push(
      evaluateCommon({
        candidateId: st.id,
        sourceKind: 'ingestion_staging',
        title: p.title,
        organization: p.organization,
        category: p.category,
        classification: p.classification,
        deadline: p.deadline,
        deadlineExactAt: p.deadlineExactAt,
        deadlineType: p.deadlineType,
        officialUrl: p.officialUrl,
        applicationUrl: p.applicationUrl,
        canonicalUrl: p.canonicalUrl,
        sourceType: p.sourceType,
        sourceName: p.sourceName,
        eligibleStages: p.eligibleStages,
        eligibleDegrees: p.eligibleDegrees,
        eligibleBatches: p.eligibleBatches,
        minExperienceMonths: p.minExperienceMonths,
        maxExperienceMonths: p.maxExperienceMonths,
        experienceRequirementStatus: p.experienceRequirementStatus,
        unknownEligibilityFields: p.unknownEligibilityFields,
        compensation: p.compensation,
        verificationMethod: `Owner review of durable ingestion staging item ${st.id} (${st.sourceName})`,
      })
    );
  }

  const approvalManifestTemplate: BulkPublishApprovalManifestV1 = {
    schemaVersion: BULK_APPROVAL_MANIFEST_SCHEMA_VERSION,
    generatedAt: nowIso,
    reviewReferenceNowIso: nowIso,
    instructions:
      'Review every candidate and official evidence link manually. Set "approved": true ONLY for verified, currently actionable opportunities, then run catalogue-operations.ts publish-approved --apply --approve-publish --manifest=<path>.',
    entries: items.map((item) => ({
      candidateId: item.candidateId,
      sourceKind: item.sourceKind,
      title: item.title,
      organization: item.organization,
      // Always false by default — owner must explicitly approve each item
      approved: false,
      verificationStatus: item.recommendedVerificationStatus,
      verificationMethod: item.recommendedVerificationMethod,
      verificationNotes: `Owner verified official notice (${item.officialEvidenceLinks[0] || 'official portal'}) and confirmed actionable availability.`,
      proposedActionAtReview: item.proposedPublicationAction,
    })),
  };

  return {
    generatedAt: nowIso,
    totalPendingCandidates: items.length,
    readyForApprovalCount: items.filter((i) => i.proposedPublicationAction === 'ready_for_approval')
      .length,
    holdNeedsVerificationCount: items.filter(
      (i) => i.proposedPublicationAction === 'hold_needs_verification'
    ).length,
    rejectExpiredCount: items.filter((i) => i.proposedPublicationAction === 'reject_expired').length,
    rejectDuplicateCount: items.filter((i) => i.proposedPublicationAction === 'reject_duplicate')
      .length,
    items,
    approvalManifestTemplate,
  };
}

export interface PublishApprovedCandidatesInput {
  mode: 'dry_run' | 'apply';
  approvePublish: boolean;
  candidateIds?: string[];
  manifest?: BulkPublishApprovalManifestV1 | null;
  verificationStatus?: 'officially_verified' | 'verified_third_party';
  verificationMethod?: string;
  verificationNotes?: string;
  reason?: string;
}

export interface PublishApprovedCandidateOutcome {
  candidateId: string;
  sourceKind: BulkReviewCandidateSourceKind | 'unknown';
  outcome: 'published' | 'dry_run_ready' | 'blocked_expired' | 'blocked_validation' | 'not_found';
  publishedOpportunityId: string | null;
  publicProjectionSynced: boolean;
  auditEventId: string | null;
  message: string;
}

export interface PublishApprovedCandidatesResult {
  mode: 'dry_run' | 'apply';
  approvePublishConfirmed: boolean;
  requestedCount: number;
  publishedCount: number;
  dryRunReadyCount: number;
  blockedCount: number;
  outcomes: PublishApprovedCandidateOutcome[];
}

/**
 * Publishes ONLY explicitly reviewed and approved candidates via EligibleIQ's authoritative
 * moderation/publication services (`upsertAdminOpportunityServer` and
 * `reviewAndPublishStagingItemServer`), syncing `publicOpportunities` and `adminAuditLogs`.
 *
 * Refuses unreviewed bulk publication (requires explicit IDs or manifest entries with
 * `approved: true`, AND `approvePublish === true` for `--apply`).
 */
export async function publishApprovedCandidatesServer(
  actor: VerifiedServerIdentity | null | undefined,
  input: PublishApprovedCandidatesInput,
  options: { db?: Firestore | null; nowIso?: string } = {}
): Promise<PublishApprovedCandidatesResult> {
  const nowIso = options.nowIso ?? new Date().toISOString();

  // Build explicit selection map (either from manifest approved===true or explicit candidateIds)
  interface SelectedApprovalTarget {
    candidateId: string;
    verificationStatus: 'officially_verified' | 'verified_third_party';
    verificationMethod: string;
    verificationNotes: string;
  }

  const selectedTargets = new Map<string, SelectedApprovalTarget>();

  if (input.manifest) {
    if (input.manifest.schemaVersion !== BULK_APPROVAL_MANIFEST_SCHEMA_VERSION) {
      throw new CatalogueServiceError(
        'VALIDATION_ERROR',
        `Unsupported approval manifest schemaVersion "${String(input.manifest.schemaVersion)}".`,
        400
      );
    }
    for (const entry of input.manifest.entries || []) {
      if (entry.approved !== true) continue;
      const cid = cleanText(entry.candidateId);
      if (!cid) continue;
      selectedTargets.set(cid, {
        candidateId: cid,
        verificationStatus:
          entry.verificationStatus === 'verified_third_party'
            ? 'verified_third_party'
            : 'officially_verified',
        verificationMethod:
          cleanText(entry.verificationMethod) ||
          cleanText(input.verificationMethod) ||
          'Owner-approved bulk manifest verification',
        verificationNotes:
          cleanText(entry.verificationNotes) ||
          cleanText(input.verificationNotes) ||
          'Explicitly reviewed and approved by Super Admin via approval manifest.',
      });
    }
  }

  for (const rawId of input.candidateIds || []) {
    const cid = cleanText(rawId);
    if (!cid || selectedTargets.has(cid)) continue;
    selectedTargets.set(cid, {
      candidateId: cid,
      verificationStatus:
        input.verificationStatus === 'verified_third_party'
          ? 'verified_third_party'
          : 'officially_verified',
      verificationMethod:
        cleanText(input.verificationMethod) ||
        'Owner explicit ID review against official notice',
      verificationNotes:
        cleanText(input.verificationNotes) ||
        'Explicitly reviewed and approved by Super Admin via catalogue-operations CLI.',
    });
  }

  if (selectedTargets.size === 0) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      'Refusing unreviewed bulk publication: provide explicit approved candidate IDs (--ids=...) or an approval manifest with at least one entry set to "approved": true.',
      400
    );
  }

  if (input.mode === 'apply' && input.approvePublish !== true) {
    throw new CatalogueServiceError(
      'VALIDATION_ERROR',
      'Refusing live publication without explicit publication confirmation (--approve-publish).',
      400
    );
  }

  const adminCatalogue = await loadAdminOpportunityCatalogue(actor, {
    db: options.db,
    referenceDate: nowIso,
  });
  const pendingOppsById = new Map<string, OpportunityRecord>();
  for (const opp of adminCatalogue.opportunities) {
    if (opp.status === 'pending_review') {
      pendingOppsById.set(opp.id, opp);
    }
  }

  const stagingItems = await listStagingItemsFromFirestore({
    db: options.db,
    status: 'pending_review',
    limit: 250,
  });
  const stagingById = new Map<string, DurableIngestionStagingItem>();
  for (const st of stagingItems) {
    stagingById.set(st.id, st);
  }

  const outcomes: PublishApprovedCandidateOutcome[] = [];
  let publishedCount = 0;
  let dryRunReadyCount = 0;
  let blockedCount = 0;

  for (const target of selectedTargets.values()) {
    const opp = pendingOppsById.get(target.candidateId);
    const staging = stagingById.get(target.candidateId);

    if (!opp && !staging) {
      blockedCount += 1;
      outcomes.push({
        candidateId: target.candidateId,
        sourceKind: 'unknown',
        outcome: 'not_found',
        publishedOpportunityId: null,
        publicProjectionSynced: false,
        auditEventId: null,
        message: `Candidate "${target.candidateId}" not found in pending_review opportunities or ingestionStagingItems.`,
      });
      continue;
    }

    if (opp) {
      const expired = isOpportunityDeadlineExpired(
        {
          deadline: opp.deadline,
          deadlineExactAt: opp.deadlineExactAt,
          deadlineType: opp.deadlineType,
          status: 'published',
          lifecycleState: 'published',
        },
        nowIso
      );
      if (expired) {
        blockedCount += 1;
        outcomes.push({
          candidateId: opp.id,
          sourceKind: 'opportunity_pending_review',
          outcome: 'blocked_expired',
          publishedOpportunityId: null,
          publicProjectionSynced: false,
          auditEventId: null,
          message: `Blocked publication: deadline (${opp.deadlineExactAt || opp.deadline}) has already passed at ${nowIso}.`,
        });
        continue;
      }
      if (!isSafePublicHttpUrl(opp.officialUrl)) {
        blockedCount += 1;
        outcomes.push({
          candidateId: opp.id,
          sourceKind: 'opportunity_pending_review',
          outcome: 'blocked_validation',
          publishedOpportunityId: null,
          publicProjectionSynced: false,
          auditEventId: null,
          message: 'Blocked publication: officialUrl failed safe public URL check.',
        });
        continue;
      }

      if (input.mode === 'dry_run') {
        dryRunReadyCount += 1;
        outcomes.push({
          candidateId: opp.id,
          sourceKind: 'opportunity_pending_review',
          outcome: 'dry_run_ready',
          publishedOpportunityId: opp.id,
          publicProjectionSynced: false,
          auditEventId: null,
          message: `Dry-run validated: ready to publish "${opp.title}" (${opp.organization}) as ${target.verificationStatus}.`,
        });
        continue;
      }

      try {
        const pubRes = await upsertAdminOpportunityServer(
          actor,
          {
            ...opp,
            id: opp.id,
            targetStatus: 'published',
            verificationStatus: target.verificationStatus,
            verificationMethod: target.verificationMethod,
            verificationNotes: target.verificationNotes,
            preventSelfApproval: actor?.adminRole === 'super_admin' ? false : true,
            reason:
              cleanText(input.reason || '') ||
              `Owner-approved bulk publication for reviewed candidate ${opp.id}`,
          },
          { db: options.db, nowIso }
        );
        publishedCount += 1;
        outcomes.push({
          candidateId: opp.id,
          sourceKind: 'opportunity_pending_review',
          outcome: 'published',
          publishedOpportunityId: pubRes.opportunity.id,
          publicProjectionSynced: pubRes.publicProjectionSynced,
          auditEventId: pubRes.auditEventId,
          message: `Published "${pubRes.opportunity.title}" and synced publicOpportunities projection.`,
        });
      } catch (err) {
        blockedCount += 1;
        outcomes.push({
          candidateId: opp.id,
          sourceKind: 'opportunity_pending_review',
          outcome: 'blocked_validation',
          publishedOpportunityId: null,
          publicProjectionSynced: false,
          auditEventId: null,
          message: err instanceof Error ? err.message : 'Publication failed validation.',
        });
      }
      continue;
    }

    if (staging) {
      const p = staging.proposedOpportunity;
      const expired = isOpportunityDeadlineExpired(
        {
          deadline: p.deadline,
          deadlineExactAt: p.deadlineExactAt,
          deadlineType: p.deadlineType,
          status: 'published',
          lifecycleState: 'published',
        },
        nowIso
      );
      if (expired) {
        blockedCount += 1;
        outcomes.push({
          candidateId: staging.id,
          sourceKind: 'ingestion_staging',
          outcome: 'blocked_expired',
          publishedOpportunityId: null,
          publicProjectionSynced: false,
          auditEventId: null,
          message: `Blocked staging publication: deadline (${p.deadlineExactAt || p.deadline}) has already passed at ${nowIso}.`,
        });
        continue;
      }

      if (input.mode === 'dry_run') {
        dryRunReadyCount += 1;
        outcomes.push({
          candidateId: staging.id,
          sourceKind: 'ingestion_staging',
          outcome: 'dry_run_ready',
          publishedOpportunityId: staging.targetOpportunityId,
          publicProjectionSynced: false,
          auditEventId: null,
          message: `Dry-run validated: ready to approve and publish staging item "${p.title}" (${p.organization}).`,
        });
        continue;
      }

      try {
        const stRes = await reviewAndPublishStagingItemServer(
          actor,
          {
            stagingId: staging.id,
            decision: 'approve_and_publish',
            verificationStatus: target.verificationStatus,
            verificationMethod: target.verificationMethod,
            verificationNotes: target.verificationNotes,
            reason:
              cleanText(input.reason || '') ||
              `Owner-approved bulk staging publication for ${staging.id}`,
          },
          { db: options.db, nowIso }
        );
        publishedCount += 1;
        outcomes.push({
          candidateId: staging.id,
          sourceKind: 'ingestion_staging',
          outcome: 'published',
          publishedOpportunityId: stRes.publishedOpportunity?.id ?? null,
          publicProjectionSynced: stRes.publicProjectionSynced,
          auditEventId: stRes.auditEventId,
          message: `Approved staging item and published "${stRes.publishedOpportunity?.title || p.title}".`,
        });
      } catch (err) {
        blockedCount += 1;
        outcomes.push({
          candidateId: staging.id,
          sourceKind: 'ingestion_staging',
          outcome: 'blocked_validation',
          publishedOpportunityId: null,
          publicProjectionSynced: false,
          auditEventId: null,
          message: err instanceof Error ? err.message : 'Staging publication failed.',
        });
      }
    }
  }

  return {
    mode: input.mode,
    approvePublishConfirmed: input.approvePublish === true,
    requestedCount: selectedTargets.size,
    publishedCount,
    dryRunReadyCount,
    blockedCount,
    outcomes,
  };
}
