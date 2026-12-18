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

import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import {
  ACADEMIC_STAGES,
  OPPORTUNITY_CATEGORIES,
  detectContradictoryDeadlineFields,
  getIstCalendarDateKey,
  isMissingOrUnspecifiedDeadlineText,
  isOpportunityDeadlineExpired,
  parseExactOfficialDeadlineTimestamp,
  resolveExperienceRequirement,
  type ApplicationCycleType,
  type ExperienceRequirementStatus,
  type OpportunityAvailabilityStatus,
  type OpportunityRecord,
} from '@/lib/opportunities-data';
import { requiresAtsPublicationEvidence, type PersistedVerificationAssessment } from '@/lib/ingestion/evidence-verification';
import type { AtsPublicationGate } from '@/lib/ingestion/ats-publication-gate';
import {
  ALLOWED_APPLICATION_CYCLE_TYPES,
  ALLOWED_AVAILABILITY_STATUSES,
  ALLOWED_COMPENSATION_TYPES,
  ALLOWED_DEADLINE_TYPES,
  ALLOWED_SOURCE_TYPES,
  ALLOWED_WORK_MODES,
  assessPublicAvailabilityEligibility,
  isSafeMetadataText,
  isSafePublicHttpUrl,
  isValidIsoCalendarDate,
  isValidIsoTimestamp,
} from '@/lib/catalogue/records';
import {
  CatalogueServiceError,
  applyPublishedReconciliationMutationServer,
  auditPublicProjectionsServer,
  loadAdminOpportunityCatalogue,
  upsertAdminOpportunityServer,
} from '@/lib/catalogue/server';
import {
  FIRESTORE_INGESTION_STAGING_COLLECTION,
  listStagingItemsFromFirestore,
  type DurableIngestionStagingItem,
  type DurableMaterialChangeEntry,
} from '@/lib/ingestion/durable-firestore-store';
import {
  detectMaterialProposalChanges,
  reviewAndPublishStagingItemServer,
} from '@/lib/ingestion/durable-ingestion-orchestrator';
import {
  analyzeAtsOpportunityRelevance,
  MAX_EARLY_CAREER_REQUIRED_EXPERIENCE_MONTHS,
  mapAtsRelevanceConfidenceToScore,
} from '@/lib/ingestion/ats-eligibility-and-relevance';
import {
  canonicalizeEmployerName,
  canonicalizeUrl,
  cleanText,
  normalizeOrganizationKey,
  normalizeTitleKey,
} from '@/lib/ingestion/normalization';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import { randomUUID } from 'node:crypto';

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
  deadline: string; // YYYY-MM-DD, 'Rolling', 'Unspecified', 'Upcoming', or 'Closed'
  /** Exact closing timestamp when official notice specifies a time (e.g. 2026-12-15T17:00:00+05:30). */
  deadlineExactAt?: string;
  deadlineType: OpportunityRecord['deadlineType'];
  availabilityStatus?: OpportunityAvailabilityStatus;
  applicationCycleType?: ApplicationCycleType;
  sourceEvidenceConflict?: string;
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

export function stripUtf8Bom(rawContent: string): string {
  if (typeof rawContent !== 'string') return '';
  return rawContent.startsWith('\uFEFF') ? rawContent.slice(1) : rawContent;
}

export function parseJsonWithOptionalBom<T = unknown>(rawContent: string): T {
  const cleaned = stripUtf8Bom(rawContent);
  return JSON.parse(cleaned) as T;
}

/**
 * Parses a portable opportunity candidate dataset from JSON or JSONL with bounded size,
 * Windows UTF-8 BOM tolerance, and per-line error reporting.
 */
export function parsePortableCandidatesContent(
  rawContent: string,
  format: 'json' | 'jsonl' | 'auto' = 'auto'
): ParsedPortableCandidatesResult {
  const bomCleaned = stripUtf8Bom(typeof rawContent === 'string' ? rawContent : '');
  if (!bomCleaned.trim()) {
    return {
      format: format === 'jsonl' ? 'jsonl' : 'json',
      schemaVersion: PORTABLE_CANDIDATE_SCHEMA_VERSION,
      datasetName: null,
      candidates: [],
      parseErrors: [{ index: 0, error: 'Import file content is empty.' }],
    };
  }
  const byteLength = Buffer.byteLength(bomCleaned, 'utf8');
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

  const trimmed = bomCleaned.trim();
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
  const lines = bomCleaned.split(/\r?\n/);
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
      errors.push('deadline is required (YYYY-MM-DD, Unspecified, Rolling, Upcoming, or Closed).');
    }
    if (!ALLOWED_DEADLINE_TYPES.includes(c.deadlineType)) {
      errors.push(`Invalid deadlineType "${String(c.deadlineType)}".`);
    }
    if (
      c.availabilityStatus !== undefined &&
      c.availabilityStatus !== null &&
      !ALLOWED_AVAILABILITY_STATUSES.includes(c.availabilityStatus)
    ) {
      errors.push(`Invalid availabilityStatus "${String(c.availabilityStatus)}".`);
    }
    if (
      c.applicationCycleType !== undefined &&
      c.applicationCycleType !== null &&
      !ALLOWED_APPLICATION_CYCLE_TYPES.includes(c.applicationCycleType)
    ) {
      errors.push(`Invalid applicationCycleType "${String(c.applicationCycleType)}".`);
    }
    if (
      deadline &&
      !['rolling', 'tba', 'tbd', 'unspecified', 'upcoming', 'closed', 'unknown'].includes(
        deadline.toLowerCase()
      ) &&
      !isValidIsoCalendarDate(deadline) &&
      !parseExactOfficialDeadlineTimestamp(deadline)
    ) {
      errors.push(
        `deadline "${deadline}" must be a valid YYYY-MM-DD calendar date, ISO timestamp, "Unspecified", "Rolling", "Upcoming", or "Closed".`
      );
    }
    const contradiction = detectContradictoryDeadlineFields(
      {
        deadline,
        deadlineExactAt: c.deadlineExactAt,
        deadlineType: c.deadlineType,
        availabilityStatus: c.availabilityStatus ?? undefined,
      },
      referenceNowIso
    );
    if (contradiction.isContradictory) {
      for (const reason of contradiction.reasons) {
        errors.push(reason);
      }
    }

    let deadlineExactAt: string | null = null;
    if (c.deadlineExactAt !== undefined && c.deadlineExactAt !== null && c.deadlineExactAt !== '') {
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

    if (c.assessmentDate !== undefined && c.assessmentDate !== null && c.assessmentDate !== '') {
      if (!isValidIsoCalendarDate(c.assessmentDate)) {
        errors.push('assessmentDate must be a valid YYYY-MM-DD date.');
      }
    }
    if (c.applicationFee !== undefined && c.applicationFee !== null && c.applicationFee !== '') {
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
        ...(c.availabilityStatus ? { availabilityStatus: c.availabilityStatus } : {}),
        ...(c.applicationCycleType ? { applicationCycleType: c.applicationCycleType } : {}),
        ...(c.sourceEvidenceConflict
          ? { sourceEvidenceConflict: cleanText(c.sourceEvidenceConflict).slice(0, 600) }
          : {}),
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
          `Staged in pending_review via automated import at ${c.verifiedAt}. Requires manual owner review before publication.${
            c.notes ? ` ${cleanText(c.notes)}` : ''
          }`.trim(),
        supportingEvidence: supportingEvidenceParts.join(' | ').slice(0, 1200),
      };
      normalizedPayload.evidenceFingerprint = computeOpportunityEvidenceFingerprint(
        normalizedPayload as unknown as FingerprintableOpportunityInput
      );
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
// Bulk Moderation Review Engine, Evidence Fingerprinting & Tamper-Proof Manifests (C02.03A.01)
// =============================================================================

export type BulkReviewCandidateSourceKind = 'opportunity_pending_review' | 'ingestion_staging';

export type BulkReviewDecisionStatus =
  | 'ready_for_approval'
  | 'needs_availability_verification'
  | 'needs_deadline_verification'
  | 'conflicting_source_evidence'
  | 'generic_source_url'
  | 'upcoming_not_yet_open'
  | 'closed_or_expired'
  | 'duplicate'
  | 'unsupported_classification'
  | 'material_change_requires_review';

export type BulkReviewProposedAction =
  | 'ready_for_approval'
  | 'hold_needs_verification'
  | 'reject_expired'
  | 'reject_duplicate';

export type BulkReviewGroupKey =
  | 'evidence_backed_candidates'
  | 'manual_review_required'
  | 'metadata_correction_required'
  | 'closed_or_invalid_candidates';

export const DEFAULT_APPROVAL_MANIFEST_TTL_HOURS = 72;

export interface FingerprintableOpportunityInput {
  id?: string;
  candidateId?: string;
  title: string;
  organization: string;
  category: OpportunityRecord['category'];
  classification?: string;
  officialUrl: string;
  applicationUrl?: string;
  canonicalUrl?: string;
  deadline: string;
  deadlineExactAt?: string | null;
  deadlineType: OpportunityRecord['deadlineType'];
  availabilityStatus?: OpportunityAvailabilityStatus;
  applicationCycleType?: ApplicationCycleType;
  openingDate?: string;
  eligibleStages?: OpportunityRecord['eligibleStages'];
  eligibleDegrees?: string[];
  eligibleBatches?: number[];
  minExperienceMonths?: number;
  maxExperienceMonths?: number | null;
  experienceRequirementStatus?: ExperienceRequirementStatus;
  compensation?: string;
  sourceType?: OpportunityRecord['sourceType'];
  sourceName?: string;
  sourceEvidenceConflict?: string;
  supportingEvidence?: string;
}

/**
 * Computes a deterministic SHA-256 evidence fingerprint over all decision-critical
 * opportunity fields so approval manifests are automatically invalidated if the
 * underlying record or evidence changes after owner review.
 */
export function computeOpportunityEvidenceFingerprint(
  input: FingerprintableOpportunityInput
): string {
  const canonicalPayload = {
    id: cleanText(input.id || input.candidateId || ''),
    title: cleanText(input.title),
    organization: cleanText(input.organization),
    category: input.category,
    classification: cleanText(input.classification || input.category),
    officialUrl: canonicalizeUrl(input.officialUrl).canonicalUrl || cleanText(input.officialUrl),
    applicationUrl: input.applicationUrl
      ? canonicalizeUrl(input.applicationUrl).canonicalUrl || cleanText(input.applicationUrl)
      : '',
    canonicalUrl: input.canonicalUrl
      ? canonicalizeUrl(input.canonicalUrl).canonicalUrl || cleanText(input.canonicalUrl)
      : '',
    deadline: cleanText(input.deadline),
    deadlineExactAt: cleanText(input.deadlineExactAt || ''),
    deadlineType: input.deadlineType,
    availabilityStatus: input.availabilityStatus || '',
    applicationCycleType: input.applicationCycleType || '',
    openingDate: cleanText(input.openingDate || ''),
    eligibleStages: [...(input.eligibleStages || [])].sort(),
    eligibleDegrees: [...(input.eligibleDegrees || [])].map((d) => cleanText(d)).sort(),
    eligibleBatches: [...(input.eligibleBatches || [])].sort((a, b) => a - b),
    minExperienceMonths:
      typeof input.minExperienceMonths === 'number' ? input.minExperienceMonths : null,
    maxExperienceMonths:
      typeof input.maxExperienceMonths === 'number' ? input.maxExperienceMonths : null,
    experienceRequirementStatus: input.experienceRequirementStatus || '',
    compensation: cleanText(input.compensation || ''),
    sourceType: input.sourceType || '',
    sourceName: cleanText(input.sourceName || ''),
    sourceEvidenceConflict: cleanText(input.sourceEvidenceConflict || ''),
    supportingEvidence: cleanText(input.supportingEvidence || ''),
  };

  return createHash('sha256').update(JSON.stringify(canonicalPayload)).digest('hex');
}

const GENERIC_CAREER_OR_PORTAL_PATHS = new Set([
  '/',
  '/index.html',
  '/home',
  '/careers',
  '/career',
  '/jobs',
  '/jobs/search',
  '/open-roles',
  '/opportunities',
  '/internships',
  '/scholarships',
  '/fellowships',
  '/programs',
  '/students',
  '/all-scholarships',
  '/applicationform',
  '/simulations',
  '/virtual-experience-programs',
  '/virtual-internships',
  '/about',
]);

const GENERIC_PROGRAM_HOMEPAGE_HOSTS = new Set([
  'summerofcode.withgoogle.com',
  'theforage.com',
  'forage.com',
]);

const INDIVIDUAL_JOB_QUERY_KEYS = [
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

/**
 * Checks whether an opportunity's primary evidence URL points to a generic homepage,
 * generic careers portal, or program overview rather than an individual opportunity notice
 * or scheme specification document.
 */
export function assessOpportunityUrlSpecificity(rawUrl: string): {
  isSpecific: boolean;
  reason: string | null;
} {
  const trimmed = cleanText(rawUrl);
  if (!isSafePublicHttpUrl(trimmed)) {
    return { isSpecific: false, reason: 'Missing or unsafe public official URL.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { isSpecific: false, reason: 'Malformed official URL.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const normalizedPath = parsed.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '').toLowerCase() || '/';
  const hasIndividualQueryId = INDIVIDUAL_JOB_QUERY_KEYS.some((key) => {
    const val = parsed.searchParams.get(key);
    return typeof val === 'string' && val.trim().length >= 2;
  });

  if (hasIndividualQueryId) {
    return { isSpecific: true, reason: null };
  }

  // Known generic program homepages without an individual track/simulation path
  if (GENERIC_PROGRAM_HOMEPAGE_HOSTS.has(host)) {
    const segments = normalizedPath.split('/').filter(Boolean);
    if (
      segments.length === 0 ||
      (segments.length === 1 &&
        ['simulations', 'programs', 'about', 'rules', 'how-it-works', 'virtual-internships'].includes(
          segments[0]
        ))
    ) {
      return {
        isSpecific: false,
        reason: `Generic program homepage "${trimmed}" does not point to an individual open opportunity or simulation page.`,
      };
    }
  }

  if (GENERIC_CAREER_OR_PORTAL_PATHS.has(normalizedPath)) {
    return {
      isSpecific: false,
      reason: `Generic portal/homepage URL "${trimmed}" (path "${normalizedPath}") lacks an individual opportunity notice, job ID, or scheme specification link.`,
    };
  }

  // Flag multi-segment generic landing paths like /en/careers, /company/careers, /in/en/jobs
  if (/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:company|about|campus|university|early-careers?)\/(?:careers?|jobs?)$/i.test(normalizedPath)) {
    return {
      isSpecific: false,
      reason: `Generic employer careers landing page "${trimmed}" does not identify a specific open posting.`,
    };
  }

  return { isSpecific: true, reason: null };
}

function detectPreparationGuideOrUpcomingWindow(
  rec: {
    candidateId: string;
    title: string;
    classification: string;
    summary?: string;
    openingDate?: string;
    deadlineType: OpportunityRecord['deadlineType'];
    availabilityStatus?: OpportunityAvailabilityStatus;
  },
  nowIso: string
): { isUpcomingOrPrep: boolean; reason: string | null } {
  const combined = `${rec.candidateId} ${rec.title} ${rec.classification} ${rec.summary || ''}`;
  if (
    /\b(prep(?:aration)?\s+guide|prep\s+tracker|program\s+prep|readiness\s+guide|application\s+prep)\b/i.test(
      combined
    ) ||
    /-prep(?:$|[-_])/i.test(rec.candidateId)
  ) {
    return {
      isUpcomingOrPrep: true,
      reason:
        'Recurring program preparation guide is not an open application window; keep in pending/upcoming until the official application cycle opens.',
    };
  }

  if (rec.availabilityStatus === 'upcoming_window' || rec.deadlineType === 'Upcoming') {
    return {
      isUpcomingOrPrep: true,
      reason: 'Opportunity is marked as an upcoming window that is not yet open for student applications.',
    };
  }

  if (rec.openingDate && isValidIsoCalendarDate(rec.openingDate)) {
    const todayIst = getIstCalendarDateKey(nowIso);
    if (rec.openingDate.trim() > todayIst) {
      return {
        isUpcomingOrPrep: true,
        reason: `Application opening date (${rec.openingDate.trim()}) is in the future relative to ${todayIst} IST.`,
      };
    }
  }

  return { isUpcomingOrPrep: false, reason: null };
}

function normalizeDateTokenToIso(rawDate: string): string | null {
  const trimmed = rawDate.trim();
  if (isValidIsoCalendarDate(trimmed)) return trimmed;
  const dmy = /^(\d{2})-(\d{2})-(\d{4})$/.exec(trimmed);
  if (dmy) {
    const iso = `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
    return isValidIsoCalendarDate(iso) ? iso : null;
  }
  return null;
}

/**
 * Detects when a scholarship record confuses an Institute / Defective / DNO / SNO / MNO
 * verification deadline with the student application deadline, or when official evidence
 * explicitly reports the student application window as closed.
 */
export function detectScholarshipDeadlineAndCycleAnomalies(rec: {
  category: OpportunityRecord['category'];
  title: string;
  deadline: string;
  applicationCycleType?: ApplicationCycleType;
  importantDates?: string;
  supportingEvidence?: string;
  sourceEvidenceConflict?: string;
}): {
  studentWindowExplicitlyClosed: boolean;
  verificationDeadlineMistaken: boolean;
  isRenewalOnly: boolean;
  hasConflict: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  let studentWindowExplicitlyClosed = false;
  let verificationDeadlineMistaken = false;
  let isRenewalOnly = rec.applicationCycleType === 'renewal_only';
  let hasConflict = Boolean(cleanText(rec.sourceEvidenceConflict));

  const evidenceText = `${rec.importantDates || ''} ${rec.supportingEvidence || ''} ${rec.sourceEvidenceConflict || ''}`;

  if (cleanText(rec.sourceEvidenceConflict)) {
    reasons.push(`Conflicting official source evidence: ${cleanText(rec.sourceEvidenceConflict)}`);
  }

  // Detect explicit student application closed notice in evidence
  const closedMatch = evidenceText.match(
    /student\s+application\s+closed\s+on\s*:?\s*(\d{2}-\d{2}-\d{4}|\d{4}-\d{2}-\d{2})/i
  );
  if (closedMatch) {
    studentWindowExplicitlyClosed = true;
    const closedIso = normalizeDateTokenToIso(closedMatch[1]) || closedMatch[1];
    reasons.push(
      `Official scholarship notice states Student Application Closed on ${closedIso}.`
    );
    if (isValidIsoCalendarDate(rec.deadline) && rec.deadline !== closedIso) {
      hasConflict = true;
      reasons.push(
        `Conflicting dates: record deadline (${rec.deadline}) differs from closed student application date (${closedIso}).`
      );
    }
  }

  // Detect when record.deadline matches an Institute/Defective/DNO/SNO/MNO verification deadline
  // rather than a distinct Student Application deadline
  const verificationDateMatches = Array.from(
    evidenceText.matchAll(
      /(?:defective(?:\s+application)?|institute|dno(?:\/sno\/mno)?|sno|mno|l2)\s+verification\s+(?:open\s+)?(?:till|until|closes?|deadline)\s*:?\s*(\d{2}-\d{2}-\d{4}|\d{4}-\d{2}-\d{2})/gi
    )
  );
  const studentOpenMatch = evidenceText.match(
    /student\s+application\s+(?:open\s+till|closes?|deadline)(?:\s*\([^)]*\))?\s*:?\s*(\d{2}-\d{2}-\d{4}|\d{4}-\d{2}-\d{2})/i
  );
  const studentOpenIso = studentOpenMatch ? normalizeDateTokenToIso(studentOpenMatch[1]) : null;

  if (isValidIsoCalendarDate(rec.deadline) && verificationDateMatches.length > 0) {
    for (const m of verificationDateMatches) {
      const verIso = normalizeDateTokenToIso(m[1]);
      if (verIso && verIso === rec.deadline && studentOpenIso !== rec.deadline) {
        verificationDeadlineMistaken = true;
        hasConflict = true;
        reasons.push(
          `Deadline (${rec.deadline}) matches an institute/defective/nodal verification deadline rather than the student application deadline${
            studentOpenIso ? ` (${studentOpenIso})` : ''
          }.`
        );
        break;
      }
    }
  }

  // Detect renewal-only scholarship windows
  if (
    /\b(?:for\s+renewal|renewal\s+only|renewal\s+applications\s+only)\b/i.test(evidenceText) &&
    !/\bfresh\s+(?:and|&|\/)\s+renewal\b/i.test(evidenceText) &&
    !/\bopen\s+for\s+fresh\b/i.test(evidenceText)
  ) {
    isRenewalOnly = true;
  }
  if (isRenewalOnly && !/\brenewal\b/i.test(rec.title)) {
    reasons.push(
      'Official scholarship window is Renewal-only; title/eligibility must explicitly disclose Renewal-only status so fresh applicants are not misled.'
    );
  }

  return {
    studentWindowExplicitlyClosed,
    verificationDeadlineMistaken,
    isRenewalOnly,
    hasConflict,
    reasons,
  };
}

export function hasExplicitRollingEvidence(supportingEvidence?: string, verificationNotes?: string): boolean {
  const combined = `${supportingEvidence || ''} ${verificationNotes || ''}`;
  // Must NOT be a boilerplate claim generated because no deadline was found!
  if (
    /no\s+fixed\s+closing\s+date\s+published|deadline\s+(?:is\s+)?(?:omitted|not\s+published|not\s+specified|unspecified)/i.test(
      combined
    )
  ) {
    return false;
  }
  return /\b(official(?:ly)?\s+(?:states?|says?|confirms?)\s+.*rolling|explicit(?:ly)?\s+rolling|rolling\s+admissions|accepted\s+on\s+a\s+rolling\s+basis|open\s+year[- ]round|continuous\s+intake)\b/i.test(
    combined
  );
}

export interface BulkReviewCandidateReportItem {
  candidateId: string;
  sourceId: string | null;
  sourceName: string;
  sourceKind: BulkReviewCandidateSourceKind;
  proposalKind:
    | 'new_discovery'
    | 'material_change_proposal'
    | 'closure_detected_proposal'
    | 'opportunity_pending_review';
  targetOpportunityId: string | null;
  title: string;
  organization: string;
  canonicalOrganization: string;
  category: OpportunityRecord['category'];
  proposedClassification: string;
  audienceRelevanceCategory: string | null;
  relevanceConfidence: number | null;
  minExperienceMonths: number | null;
  maxExperienceMonths: number | null;
  experienceRequirementStatus: ExperienceRequirementStatus;
  eligibleBatches: number[];
  eligibleDegrees: string[];
  location: string;
  geographicEligibilityStatus: string | null;
  deadline: string;
  deadlineExactAt: string | null;
  deadlineType: OpportunityRecord['deadlineType'];
  availabilityStatus: OpportunityAvailabilityStatus | null;
  availabilityVerificationStatus: string | null;
  eligibilityVerificationStatus: string | null;
  enrichmentStatus: 'complete' | 'incomplete_title_summary_only' | 'not_applicable';
  applicationCycleType: ApplicationCycleType | null;
  isExpired: boolean;
  officialEvidenceLinks: string[];
  eligibilityEvidenceExcerpts: string[];
  eligibilityUncertainty: string[];
  verificationWarnings: string[];
  duplicateWarnings: string[];
  materialChangeSummary: string | null;
  blockingReasons: string[];
  recommendedAction: BulkReviewProposedAction;
  reviewStatus: BulkReviewDecisionStatus;
  reviewGroup: BulkReviewGroupKey;
  reviewReasons: string[];
  proposedCorrections: Record<string, unknown> | null;
  evidenceFingerprint: string;
  /** Backwards-compatible coarse action derived from `reviewStatus`. */
  proposedPublicationAction: BulkReviewProposedAction;
  recommendedVerificationStatus: 'officially_verified' | 'verified_third_party';
  recommendedVerificationMethod: string;
  verificationReadiness?: string | null;
  verificationFreshness?: string | null;
  verifiedAt?: string | null;
  evidenceMissingSummary?: string | null;
  evidenceBlockingSummary?: string | null;
  atsPublicationGate?: 'passed' | 'held';
  atsPublicationGateReason?: string;
  atsEvidenceToken?: string | null;
}

export interface BulkApprovalManifestEntry {
  candidateId: string;
  sourceKind: BulkReviewCandidateSourceKind;
  proposalKind?:
    | 'new_discovery'
    | 'material_change_proposal'
    | 'closure_detected_proposal'
    | 'opportunity_pending_review';
  targetOpportunityId?: string | null;
  materialChangeSummary?: string | null;
  title: string;
  organization: string;
  approved: boolean;
  verificationStatus: 'officially_verified' | 'verified_third_party';
  verificationMethod: string;
  /** Must be filled in by the reviewing owner when approving — NEVER pre-populated with premature approval claims. */
  verificationNotes: string;
  /** Automated pre-check summary (clearly distinguished from human owner review). */
  automatedPrecheckSummary: string;
  reviewStatusAtGeneration: BulkReviewDecisionStatus;
  evidenceFingerprint: string;
  proposedActionAtReview: BulkReviewProposedAction;
  atsEvidenceToken?: string | null;
}

export interface BulkPublishApprovalManifestV1 {
  schemaVersion: typeof BULK_APPROVAL_MANIFEST_SCHEMA_VERSION;
  generatedAt: string;
  reviewReferenceNowIso: string;
  /** Manifest expires after this ISO-8601 timestamp and must be regenerated before publication. */
  manifestExpiresAt: string;
  instructions: string;
  entries: BulkApprovalManifestEntry[];
}

export interface BulkReviewGroupedSummary {
  evidenceBackedCandidates: BulkReviewCandidateReportItem[];
  manualReviewRequired: BulkReviewCandidateReportItem[];
  metadataCorrectionRequired: BulkReviewCandidateReportItem[];
  closedOrInvalidCandidates: BulkReviewCandidateReportItem[];
}

export interface BulkReviewReport {
  generatedAt: string;
  totalPendingCandidates: number;
  readyForApprovalCount: number;
  holdNeedsVerificationCount: number;
  rejectExpiredCount: number;
  rejectDuplicateCount: number;
  materialChangeReviewCount: number;
  countsByStatus: Record<BulkReviewDecisionStatus, number>;
  countsByGroup: Record<BulkReviewGroupKey, number>;
  grouped: BulkReviewGroupedSummary;
  items: BulkReviewCandidateReportItem[];
  approvalManifestTemplate: BulkPublishApprovalManifestV1;
}

function mapReviewStatusToCoarseAction(status: BulkReviewDecisionStatus): BulkReviewProposedAction {
  switch (status) {
    case 'ready_for_approval':
      return 'ready_for_approval';
    case 'closed_or_expired':
      return 'reject_expired';
    case 'duplicate':
      return 'reject_duplicate';
    default:
      return 'hold_needs_verification';
  }
}

function mapReviewStatusToGroup(
  status: BulkReviewDecisionStatus,
  hasProposedCorrections: boolean
): BulkReviewGroupKey {
  switch (status) {
    case 'ready_for_approval':
      return 'evidence_backed_candidates';
    case 'closed_or_expired':
    case 'duplicate':
    case 'upcoming_not_yet_open':
      return 'closed_or_invalid_candidates';
    case 'needs_deadline_verification':
      return 'metadata_correction_required';
    default:
      return hasProposedCorrections ? 'metadata_correction_required' : 'manual_review_required';
  }
}

/**
 * Evaluates a single pending opportunity or staging candidate using strict C02.03A.01
 * evidence accuracy rules. Used by both `buildBulkReviewReport` and `publishApprovedCandidatesServer`.
 */
export function evaluateCandidateForBulkReview(
  rec: {
    candidateId: string;
    sourceId?: string | null;
    sourceKind: BulkReviewCandidateSourceKind;
    proposalKind?:
      | 'new_discovery'
      | 'material_change_proposal'
      | 'closure_detected_proposal'
      | 'opportunity_pending_review';
    targetOpportunityId?: string | null;
    materialChanges?: DurableMaterialChangeEntry[];
    title: string;
    organization: string;
    canonicalOrganization?: string;
    category: OpportunityRecord['category'];
    classification: string;
    summary?: string;
    location?: string;
    deadline: string;
    deadlineExactAt?: string;
    deadlineType: OpportunityRecord['deadlineType'];
    availabilityStatus?: OpportunityAvailabilityStatus;
    enrichmentStatus?: 'complete' | 'incomplete_title_summary_only';
    applicationCycleType?: ApplicationCycleType;
    openingDate?: string;
    importantDates?: string;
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
    verificationNotes?: string;
    supportingEvidence?: string;
    sourceEvidenceConflict?: string;
    lifecycleState?: OpportunityRecord['lifecycleState'];
    materialChangePending?: OpportunityRecord['materialChangePending'];
    storedEvidenceFingerprint?: string;
    audienceRelevanceCategory?: string | null;
    relevanceConfidence?: number | null;
    geographicEligibilityStatus?: string | null;
    availabilityVerificationStatus?: string | null;
    eligibilityVerificationStatus?: string | null;
    eligibilityEvidenceExcerpts?: string[];
  },
  publishedOpportunities: OpportunityRecord[],
  nowIso: string
): BulkReviewCandidateReportItem {
  const links = Array.from(
    new Set(
      [rec.officialUrl, rec.applicationUrl, rec.canonicalUrl].filter(
        (u): u is string => typeof u === 'string' && isSafePublicHttpUrl(u)
      )
    )
  );

  const canonicalOrganization = canonicalizeEmployerName(
    rec.canonicalOrganization || rec.organization
  ).displayName;
  const effectiveProposalKind =
    rec.proposalKind ??
    (rec.sourceKind === 'ingestion_staging'
      ? rec.candidateId.startsWith('chg_')
        ? 'material_change_proposal'
        : rec.candidateId.startsWith('cls_')
          ? 'closure_detected_proposal'
          : 'new_discovery'
      : 'opportunity_pending_review');
  const effectiveEnrichmentStatus: 'complete' | 'incomplete_title_summary_only' | 'not_applicable' =
    rec.sourceKind === 'ingestion_staging'
      ? rec.enrichmentStatus || 'complete'
      : 'not_applicable';

  const eligibilityUncertainty: string[] = [];
  const verificationWarnings: string[] = [];
  const duplicateWarnings: string[] = [];
  const reviewReasons: string[] = [];
  const proposedCorrections: Record<string, unknown> = {};

  const evidenceFingerprint = computeOpportunityEvidenceFingerprint({
    id: rec.candidateId,
    title: rec.title,
    organization: rec.organization,
    category: rec.category,
    classification: rec.classification,
    officialUrl: rec.officialUrl,
    applicationUrl: rec.applicationUrl,
    canonicalUrl: rec.canonicalUrl,
    deadline: rec.deadline,
    deadlineExactAt: rec.deadlineExactAt,
    deadlineType: rec.deadlineType,
    availabilityStatus: rec.availabilityStatus,
    applicationCycleType: rec.applicationCycleType,
    openingDate: rec.openingDate,
    eligibleStages: rec.eligibleStages,
    eligibleDegrees: rec.eligibleDegrees,
    eligibleBatches: rec.eligibleBatches,
    minExperienceMonths: rec.minExperienceMonths,
    maxExperienceMonths: rec.maxExperienceMonths,
    experienceRequirementStatus: rec.experienceRequirementStatus,
    compensation: rec.compensation,
    sourceType: rec.sourceType,
    sourceName: rec.sourceName,
    sourceEvidenceConflict: rec.sourceEvidenceConflict,
    supportingEvidence: rec.supportingEvidence,
  });

  // 1. Eligibility uncertainty & relevance transparency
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

  // Enrichment completeness check
  if (effectiveEnrichmentStatus === 'incomplete_title_summary_only') {
    const enrichMsg =
      'Detail page enrichment is incomplete (title/summary only); must complete detail fetch before moderation approval.';
    verificationWarnings.push(enrichMsg);
    reviewReasons.push(enrichMsg);
  }

  // Automated staging experience/audience hold checks (keeps C02.03A manual candidates compatible)
  const relCat = rec.audienceRelevanceCategory || null;
  const explicitMinimum = typeof rec.minExperienceMonths === 'number' &&
    Number.isFinite(rec.minExperienceMonths) && rec.minExperienceMonths >= 0 &&
    exp.kind !== 'unknown' ? rec.minExperienceMonths : null;
  const isExperiencedOnlyRelevance =
    relCat === 'experienced_only' ||
    relCat === 'experienced_excluded' ||
    (rec.sourceKind === 'ingestion_staging' &&
      explicitMinimum !== null &&
      explicitMinimum > MAX_EARLY_CAREER_REQUIRED_EXPERIENCE_MONTHS);
  const isUncertainGeographyRelevance =
    relCat === 'geographic_eligibility_uncertain' ||
    relCat === 'non_india_excluded';
  // The early-career catalogue includes explicit minimums up to 24 months.
  // Unknown requirements remain held; positive minimums are never fresher claims.
  const isEarlyCareerExperienceRequired =
    relCat === 'early_career_experience_required' && explicitMinimum === null;
  const isUnknownExperienceStaging =
    rec.sourceKind === 'ingestion_staging' &&
    effectiveProposalKind === 'new_discovery' &&
    (exp.kind === 'unknown' || (relCat === 'experience_unknown' && explicitMinimum === null));

  if (isExperiencedOnlyRelevance) {
    const msg =
      'Posting targets experienced professionals (minimum above 24 months or senior track) outside the early-career catalogue.';
    verificationWarnings.push(msg);
    reviewReasons.push(msg);
  } else if (isUncertainGeographyRelevance) {
    const msg =
      'Geographic eligibility for Indian students/graduates is uncertain or non-India; verify India work authorization.';
    verificationWarnings.push(msg);
    reviewReasons.push(msg);
  } else if (isEarlyCareerExperienceRequired) {
    const msg =
      'Early-career role requires prior industry experience but the explicit minimum is unconfirmed.';
    verificationWarnings.push(msg);
    reviewReasons.push(msg);
  } else if (isUnknownExperienceStaging) {
    const msg =
      'Automated ingestion item has unconfirmed experience requirements (experience_unknown); hold for manual review before approval.';
    verificationWarnings.push(msg);
    reviewReasons.push(msg);
  }

  // 2. URL specificity & safety
  const urlSpec = assessOpportunityUrlSpecificity(rec.officialUrl);
  if (!urlSpec.isSpecific && urlSpec.reason) {
    verificationWarnings.push(urlSpec.reason);
    reviewReasons.push(urlSpec.reason);
  }

  // 3. Contradictory deadline & expiry evaluation (never allow Rolling to hide a past date!)
  const contradiction = detectContradictoryDeadlineFields(
    {
      deadline: rec.deadline,
      deadlineExactAt: rec.deadlineExactAt,
      deadlineType: rec.deadlineType,
      availabilityStatus: rec.availabilityStatus,
    },
    nowIso
  );
  if (contradiction.isContradictory) {
    for (const r of contradiction.reasons) {
      verificationWarnings.push(r);
      reviewReasons.push(r);
    }
  }

  const isClosureProposal = effectiveProposalKind === 'closure_detected_proposal';
  const isExpired =
    isClosureProposal ||
    isOpportunityDeadlineExpired(
      {
        deadline: rec.deadline,
        deadlineExactAt: rec.deadlineExactAt,
        deadlineType: rec.deadlineType,
        availabilityStatus: rec.availabilityStatus,
        status: 'published',
        lifecycleState: 'published',
      },
      nowIso
    );
  if (isExpired) {
    const expMsg = isClosureProposal
      ? 'Closure detected on authoritative source snapshot; review to expire existing opportunity.'
      : `Deadline (${rec.deadlineExactAt || rec.deadline}) has already passed or closed relative to ${nowIso}.`;
    verificationWarnings.push(expMsg);
    reviewReasons.push(expMsg);
    proposedCorrections.status = 'expired';
    proposedCorrections.lifecycleState = 'expired';
    proposedCorrections.deadlineType = 'Closed';
    proposedCorrections.availabilityStatus = 'closed_window';
  }

  // 4. Upcoming / preparation guide detection
  const upcomingCheck = detectPreparationGuideOrUpcomingWindow(rec, nowIso);
  if (upcomingCheck.isUpcomingOrPrep && upcomingCheck.reason) {
    verificationWarnings.push(upcomingCheck.reason);
    reviewReasons.push(upcomingCheck.reason);
    proposedCorrections.availabilityStatus = 'upcoming_window';
  }

  // 5. Historically estimated deadline detection
  const isHistoricallyEstimated = rec.deadlineType === 'Historically estimated';
  if (isHistoricallyEstimated) {
    const estMsg = `Deadline "${rec.deadline}" is historically estimated rather than officially announced for the current cycle.`;
    verificationWarnings.push(estMsg);
    reviewReasons.push(estMsg);
  }

  // 6. Undocumented rolling deadline detection
  const undocumentedRolling =
    !isExpired &&
    (rec.deadlineType === 'Rolling applications' || rec.availabilityStatus === 'explicit_rolling') &&
    !hasExplicitRollingEvidence(rec.supportingEvidence, rec.verificationNotes);
  if (undocumentedRolling) {
    const rollMsg =
      'Marked as "Rolling applications" without explicit official rolling evidence; replace with "Deadline unspecified" (open_deadline_unspecified) unless the official notice explicitly states rolling intake.';
    verificationWarnings.push(rollMsg);
    reviewReasons.push(rollMsg);
    if (!contradiction.hasPastCalendarDate) {
      proposedCorrections.deadline = 'Unspecified';
      proposedCorrections.deadlineType = 'Deadline unspecified';
      proposedCorrections.availabilityStatus = 'open_deadline_unspecified';
    }
  }

  // 7. Scholarship verification deadline mistake & fresh-vs-renewal & conflict detection
  const scholarshipCheck = detectScholarshipDeadlineAndCycleAnomalies({
    category: rec.category,
    title: rec.title,
    deadline: rec.deadline,
    applicationCycleType: rec.applicationCycleType,
    importantDates: rec.importantDates,
    supportingEvidence: rec.supportingEvidence,
    sourceEvidenceConflict: rec.sourceEvidenceConflict,
  });
  for (const r of scholarshipCheck.reasons) {
    verificationWarnings.push(r);
    reviewReasons.push(r);
  }

  // 8. Missing/unknown deadline or availability checks
  const isUnknownAvailability =
    rec.availabilityStatus === 'unknown_availability' ||
    rec.deadlineType === 'Unknown availability';
  if (isUnknownAvailability) {
    const msg = 'Opportunity availability status is unknown and requires live verification.';
    verificationWarnings.push(msg);
    reviewReasons.push(msg);
  }

  const isOpenDeadlineUnspecified =
    rec.availabilityStatus === 'open_deadline_unspecified' ||
    rec.deadlineType === 'Deadline unspecified';
  if (isOpenDeadlineUnspecified) {
    verificationWarnings.push(
      'Official listing is currently open with deadline unspecified (not inferred as rolling).'
    );
  } else if (
    !isExpired &&
    !undocumentedRolling &&
    isMissingOrUnspecifiedDeadlineText(rec.deadline) &&
    rec.deadlineType !== 'Upcoming'
  ) {
    const msg = `Deadline requires confirmation ("${rec.deadline || 'missing'}").`;
    verificationWarnings.push(msg);
    reviewReasons.push(msg);
  }

  if (!rec.compensation || /not specified|not stated|not disclosed/i.test(rec.compensation)) {
    verificationWarnings.push('Compensation not explicitly disclosed in official notice.');
  }
  if (rec.sourceType === 'Community submission') {
    const msg = 'Community submission requires independent primary-source verification.';
    verificationWarnings.push(msg);
    reviewReasons.push(msg);
  }

  // 9. Material change / fingerprint drift detection
  const isExplicitMaterialProposal = effectiveProposalKind === 'material_change_proposal';
  const materialChangeSummary =
    rec.materialChanges && rec.materialChanges.length > 0
      ? rec.materialChanges
          .map((c) => `${c.field}: ${c.previousValue} -> ${c.proposedValue}`)
          .join('; ')
      : rec.materialChangePending?.summary || null;

  const hasMaterialChange =
    isExplicitMaterialProposal ||
    Boolean(rec.materialChangePending) ||
    rec.lifecycleState === 'changes_detected' ||
    (Boolean(rec.storedEvidenceFingerprint) &&
      rec.storedEvidenceFingerprint !== evidenceFingerprint);
  if (hasMaterialChange) {
    const msg = materialChangeSummary
      ? `Material change pending review (${rec.targetOpportunityId || rec.candidateId}): ${materialChangeSummary}`
      : 'Underlying record metadata changed since prior evidence snapshot; fresh owner review required.';
    verificationWarnings.push(msg);
    reviewReasons.push(msg);
  }

  // 10. Duplicate detection against published catalogue
  // Never misclassify explicit material_change_proposal / closure_detected_proposal items
  // as duplicates of their own targetOpportunityId!
  const skipTargetDuplicateIds = new Set<string>([rec.candidateId]);
  if (
    (isExplicitMaterialProposal || isClosureProposal) &&
    rec.targetOpportunityId
  ) {
    skipTargetDuplicateIds.add(rec.targetOpportunityId);
  }

  const publishedCanonUrls = new Map<string, OpportunityRecord>();
  for (const pub of publishedOpportunities) {
    if (skipTargetDuplicateIds.has(pub.id)) continue;
    for (const u of [pub.canonicalUrl, pub.officialUrl]) {
      if (!u || !assessOpportunityUrlSpecificity(u).isSpecific) continue;
      const c = canonicalizeUrl(u).canonicalUrl;
      if (c) publishedCanonUrls.set(c, pub);
    }
  }
  const candidateSpecificUrls = Array.from(
    new Set(
      [rec.canonicalUrl, rec.officialUrl].filter(
        (u): u is string =>
          typeof u === 'string' && isSafePublicHttpUrl(u) && assessOpportunityUrlSpecificity(u).isSpecific
      )
    )
  );
  for (const u of candidateSpecificUrls) {
    const canon = canonicalizeUrl(u).canonicalUrl;
    const existingPub = canon ? publishedCanonUrls.get(canon) : undefined;
    if (existingPub && !skipTargetDuplicateIds.has(existingPub.id)) {
      duplicateWarnings.push(
        `Canonical URL already live on published opportunity "${existingPub.id}" (${existingPub.title})`
      );
    }
  }
  const normOrg = normalizeOrganizationKey(canonicalOrganization);
  const normTitle = normalizeTitleKey(rec.title);
  for (const pub of publishedOpportunities) {
    if (skipTargetDuplicateIds.has(pub.id)) continue;
    if (normalizeOrganizationKey(pub.organization) !== normOrg) continue;
    const sim = computeTokenJaccard(normalizeTitleKey(pub.title), normTitle);
    if (sim >= 0.85) {
      duplicateWarnings.push(
        `High title+org overlap (${Math.round(sim * 100)}%) with live opportunity "${pub.id}"`
      );
    }
  }
  if (duplicateWarnings.length > 0) {
    reviewReasons.push(...duplicateWarnings);
  }

  // Strict priority resolution of reviewStatus (zero false-positive ready_for_approval!)
  const hasExplicitConflict = Boolean(cleanText(rec.sourceEvidenceConflict));
  let reviewStatus: BulkReviewDecisionStatus = 'ready_for_approval';
  if (isExpired || (scholarshipCheck.studentWindowExplicitlyClosed && !hasExplicitConflict)) {
    reviewStatus = 'closed_or_expired';
  } else if (duplicateWarnings.length > 0) {
    reviewStatus = 'duplicate';
  } else if (
    hasExplicitConflict ||
    scholarshipCheck.hasConflict ||
    scholarshipCheck.verificationDeadlineMistaken
  ) {
    reviewStatus = 'conflicting_source_evidence';
  } else if (upcomingCheck.isUpcomingOrPrep) {
    reviewStatus = 'upcoming_not_yet_open';
  } else if (!urlSpec.isSpecific) {
    reviewStatus = 'generic_source_url';
  } else if (isExperiencedOnlyRelevance) {
    reviewStatus = 'unsupported_classification';
  } else if (hasMaterialChange) {
    reviewStatus = 'material_change_requires_review';
  } else if (
    rec.sourceType === 'Community submission' ||
    (scholarshipCheck.isRenewalOnly && !/\brenewal\b/i.test(rec.title))
  ) {
    reviewStatus = 'unsupported_classification';
  } else if (
    isHistoricallyEstimated ||
    contradiction.isContradictory ||
    undocumentedRolling ||
    (!isOpenDeadlineUnspecified && isMissingOrUnspecifiedDeadlineText(rec.deadline))
  ) {
    reviewStatus = 'needs_deadline_verification';
  } else if (
    effectiveEnrichmentStatus === 'incomplete_title_summary_only' ||
    isUncertainGeographyRelevance ||
    isEarlyCareerExperienceRequired ||
    isUnknownExperienceStaging ||
    isUnknownAvailability ||
    scholarshipCheck.isRenewalOnly
  ) {
    reviewStatus = 'needs_availability_verification';
  }

  const hasCorrections = Object.keys(proposedCorrections).length > 0;
  const reviewGroup = mapReviewStatusToGroup(reviewStatus, hasCorrections);
  const proposedPublicationAction = mapReviewStatusToCoarseAction(reviewStatus);

  const recommendedVerificationStatus: 'officially_verified' | 'verified_third_party' =
    rec.sourceType === 'Official source' || rec.sourceType === 'Authorized partner source'
      ? 'officially_verified'
      : 'verified_third_party';

  const blockingReasons =
    reviewStatus === 'ready_for_approval' ? [] : Array.from(new Set(reviewReasons));

  return {
    candidateId: rec.candidateId,
    sourceId: rec.sourceId ?? null,
    sourceName: rec.sourceName,
    sourceKind: rec.sourceKind,
    proposalKind: effectiveProposalKind,
    targetOpportunityId: rec.targetOpportunityId ?? null,
    title: rec.title,
    organization: rec.organization,
    canonicalOrganization,
    category: rec.category,
    proposedClassification: rec.classification || rec.category,
    audienceRelevanceCategory: relCat,
    relevanceConfidence: rec.relevanceConfidence ?? null,
    minExperienceMonths: rec.minExperienceMonths ?? null,
    maxExperienceMonths: rec.maxExperienceMonths ?? null,
    experienceRequirementStatus:
      exp.kind === 'explicit_min_only' || exp.kind === 'explicit_max_only'
        ? 'explicit_range'
        : exp.kind,
    eligibleBatches: rec.eligibleBatches || [],
    eligibleDegrees: rec.eligibleDegrees || [],
    location: rec.location || 'India',
    geographicEligibilityStatus: rec.geographicEligibilityStatus ?? null,
    deadline: rec.deadline,
    deadlineExactAt: rec.deadlineExactAt ?? null,
    deadlineType: rec.deadlineType,
    availabilityStatus: rec.availabilityStatus ?? null,
    availabilityVerificationStatus: rec.availabilityVerificationStatus ?? null,
    eligibilityVerificationStatus: rec.eligibilityVerificationStatus ?? null,
    enrichmentStatus: effectiveEnrichmentStatus,
    applicationCycleType: rec.applicationCycleType ?? null,
    isExpired: isExpired || scholarshipCheck.studentWindowExplicitlyClosed,
    officialEvidenceLinks: links,
    eligibilityEvidenceExcerpts: rec.eligibilityEvidenceExcerpts || [],
    eligibilityUncertainty,
    verificationWarnings,
    duplicateWarnings,
    materialChangeSummary,
    blockingReasons,
    recommendedAction: proposedPublicationAction,
    reviewStatus,
    reviewGroup,
    reviewReasons,
    proposedCorrections: hasCorrections ? proposedCorrections : null,
    evidenceFingerprint,
    proposedPublicationAction,
    recommendedVerificationStatus,
    recommendedVerificationMethod:
      rec.verificationMethod ||
      `Direct verification of official source notice (${rec.sourceName})`,
  };
}

/**
 * Generates a structured, 4-group owner review report across pending `opportunities` and
 * pending `ingestionStagingItems`, paired with an expiring, evidence-fingerprinted approval
 * manifest template that NEVER pre-fills premature human-approval claims.
 */
export function buildBulkReviewReport(params: {
  pendingOpportunities: OpportunityRecord[];
  pendingStagingItems: DurableIngestionStagingItem[];
  publishedOpportunities: OpportunityRecord[];
  evidenceAssessmentsByTargetId?: Record<string, PersistedVerificationAssessment>;
  atsPublicationGatesById?: Record<string, AtsPublicationGate>;
  referenceNowIso?: string;
  manifestTtlHours?: number;
}): BulkReviewReport {
  const nowIso = params.referenceNowIso ?? new Date().toISOString();
  const ttlHours = Math.max(
    1,
    Math.min(params.manifestTtlHours ?? DEFAULT_APPROVAL_MANIFEST_TTL_HOURS, 168)
  );
  const manifestExpiresAt = new Date(
    Date.parse(nowIso) + ttlHours * 60 * 60 * 1000
  ).toISOString();

  const items: BulkReviewCandidateReportItem[] = [];

  for (const opp of params.pendingOpportunities) {
    if (opp.status !== 'pending_review') continue;
    items.push(
      evaluateCandidateForBulkReview(
        {
          candidateId: opp.id,
          sourceId: opp.primarySourceId ?? null,
          sourceKind: 'opportunity_pending_review',
          proposalKind: 'opportunity_pending_review',
          title: opp.title,
          organization: opp.organization,
          category: opp.category,
          classification: opp.classification,
          summary: opp.summary,
          location: opp.location,
          deadline: opp.deadline,
          deadlineExactAt: opp.deadlineExactAt,
          deadlineType: opp.deadlineType,
          availabilityStatus: opp.availabilityStatus,
          applicationCycleType: opp.applicationCycleType,
          openingDate: opp.openingDate,
          importantDates: opp.importantDates,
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
          verificationNotes: opp.verificationNotes,
          supportingEvidence: opp.supportingEvidence,
          sourceEvidenceConflict: opp.sourceEvidenceConflict,
          lifecycleState: opp.lifecycleState,
          materialChangePending: opp.materialChangePending,
          storedEvidenceFingerprint: opp.evidenceFingerprint,
        },
        params.publishedOpportunities,
        nowIso
      )
    );
  }

  for (const st of params.pendingStagingItems ?? []) {
    if (st.status !== 'pending_review') continue;
    const p = st.proposedOpportunity;
    const effectiveAvailabilityStatus: OpportunityAvailabilityStatus =
      st.proposalKind === 'closure_detected_proposal'
        ? 'closed_window'
        : p.availabilityStatus ??
          (isValidIsoCalendarDate(p.deadline)
            ? p.deadlineExactAt
              ? 'exact_official_closing_timestamp'
              : 'official_fixed_deadline'
            : p.deadlineType === 'Rolling applications'
              ? 'explicit_rolling'
              : 'open_deadline_unspecified');
    const effectiveDeadlineType: OpportunityRecord['deadlineType'] =
      effectiveAvailabilityStatus === 'open_deadline_unspecified' &&
      isMissingOrUnspecifiedDeadlineText(p.deadline)
        ? 'Deadline unspecified'
        : p.deadlineType;

    const evidenceExcerpts =
      st.audienceRelevance?.eligibilityEvidenceExcerpts ||
      st.evidenceSummary?.eligibilityEvidenceExcerpts ||
      [];
    const relCategory =
      st.audienceRelevance?.audienceRelevance || st.audienceRelevance?.category || null;

    items.push(
      evaluateCandidateForBulkReview(
        {
          candidateId: st.id,
          sourceId: st.sourceId,
          sourceKind: 'ingestion_staging',
          proposalKind: st.proposalKind,
          targetOpportunityId: st.targetOpportunityId,
          materialChanges: st.materialChanges,
          title: p.title,
          organization: p.organization,
          canonicalOrganization: p.canonicalOrganization,
          category: p.category,
          classification: p.classification,
          summary: p.summary,
          location: p.location,
          deadline: p.deadline,
          deadlineExactAt: p.deadlineExactAt,
          deadlineType: effectiveDeadlineType,
          availabilityStatus: effectiveAvailabilityStatus,
          enrichmentStatus: st.enrichmentStatus || p.enrichmentStatus || 'complete',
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
          supportingEvidence:
            st.evidenceSummary?.availabilityEvidence ||
            evidenceExcerpts.join(' | ') ||
            undefined,
          audienceRelevanceCategory: relCategory,
          relevanceConfidence: st.audienceRelevance?.relevanceConfidence ?? null,
          geographicEligibilityStatus: st.audienceRelevance?.geographicStatus ?? null,
          availabilityVerificationStatus:
            st.audienceRelevance?.availabilityVerificationStatus ?? null,
          eligibilityVerificationStatus:
            st.audienceRelevance?.eligibilityVerificationStatus ?? null,
          eligibilityEvidenceExcerpts: evidenceExcerpts,
          verificationMethod: `Live ingestion staging check for ${st.id} (${st.sourceName})`,
        },
        params.publishedOpportunities,
        nowIso
      )
    );
  }

  const countsByStatus: Record<BulkReviewDecisionStatus, number> = {
    ready_for_approval: 0,
    needs_availability_verification: 0,
    needs_deadline_verification: 0,
    conflicting_source_evidence: 0,
    generic_source_url: 0,
    upcoming_not_yet_open: 0,
    closed_or_expired: 0,
    duplicate: 0,
    unsupported_classification: 0,
    material_change_requires_review: 0,
  };

  const grouped: BulkReviewGroupedSummary = {
    evidenceBackedCandidates: [],
    manualReviewRequired: [],
    metadataCorrectionRequired: [],
    closedOrInvalidCandidates: [],
  };

  if (params.evidenceAssessmentsByTargetId) {
    for (const item of items) {
      const a = params.evidenceAssessmentsByTargetId[item.candidateId];
      if (a) {
        item.verificationReadiness = a.readiness;
        item.verificationFreshness = a.freshnessStatus;
        item.verifiedAt = a.verifiedAt;
        item.evidenceMissingSummary = a.missingEvidence.join(' | ') || null;
        item.evidenceBlockingSummary = a.blockingConflicts.join(' | ') || null;
      }
    }
  }

  // Server-generated gate data, when supplied, may only add a hold; it
  // cannot override an independent legacy expiry/duplicate/metadata safeguard.
  if (params.atsPublicationGatesById) {
    const atsIds = new Set(params.pendingStagingItems.filter(requiresAtsPublicationEvidence).map((st) => st.id));
    for (const item of items) {
      if (item.sourceKind !== 'ingestion_staging' || !atsIds.has(item.candidateId)) continue;
      const gate = params.atsPublicationGatesById[item.candidateId];
      const a = gate?.assessment;
      item.verificationReadiness = a?.readiness || 'needs_evidence';
      item.verificationFreshness = a?.freshnessStatus || 'not_verified';
      item.verifiedAt = a?.verifiedAt || null;
      item.evidenceMissingSummary = a?.missingEvidence.join(' | ') || null;
      item.evidenceBlockingSummary = a?.blockingConflicts.join(' | ') || null;
      item.atsPublicationGate = gate?.allowed ? 'passed' : 'held';
      item.atsPublicationGateReason = gate?.reason || 'Current ATS evidence gate unavailable.';
      item.atsEvidenceToken = gate?.token || null;
      if (!gate?.allowed) {
        item.reviewReasons.push(item.atsPublicationGateReason);
        item.blockingReasons.push(item.atsPublicationGateReason);
        if (item.reviewStatus === 'ready_for_approval' || item.reviewStatus === 'material_change_requires_review') {
          item.reviewStatus = 'needs_availability_verification';
          item.reviewGroup = mapReviewStatusToGroup(item.reviewStatus, Boolean(item.proposedCorrections));
          item.recommendedAction = item.proposedPublicationAction = mapReviewStatusToCoarseAction(item.reviewStatus);
        }
      }
    }
  }

  for (const item of items) {
    countsByStatus[item.reviewStatus] += 1;
    if (item.reviewGroup === 'evidence_backed_candidates') {
      grouped.evidenceBackedCandidates.push(item);
    } else if (item.reviewGroup === 'manual_review_required') {
      grouped.manualReviewRequired.push(item);
    } else if (item.reviewGroup === 'metadata_correction_required') {
      grouped.metadataCorrectionRequired.push(item);
    } else {
      grouped.closedOrInvalidCandidates.push(item);
    }
  }

  const countsByGroup: Record<BulkReviewGroupKey, number> = {
    evidence_backed_candidates: grouped.evidenceBackedCandidates.length,
    manual_review_required: grouped.manualReviewRequired.length,
    metadata_correction_required: grouped.metadataCorrectionRequired.length,
    closed_or_invalid_candidates: grouped.closedOrInvalidCandidates.length,
  };

  const approvalManifestTemplate: BulkPublishApprovalManifestV1 = {
    schemaVersion: BULK_APPROVAL_MANIFEST_SCHEMA_VERSION,
    generatedAt: nowIso,
    reviewReferenceNowIso: nowIso,
    manifestExpiresAt,
    instructions:
      'Review each candidate and its official evidence link manually. Set "approved": true and enter your own factual verificationNotes ONLY for evidence-backed, currently open opportunities. Do not edit evidenceFingerprint; if a record changes or this manifest expires, regenerate via review-candidates before running publish-approved --apply --approve-publish.',
    entries: items.map((item) => ({
      candidateId: item.candidateId,
      sourceKind: item.sourceKind,
      proposalKind: item.proposalKind,
      targetOpportunityId: item.targetOpportunityId,
      materialChangeSummary: item.materialChangeSummary,
      title: item.title,
      organization: item.canonicalOrganization || item.organization,
      // Always false by default — owner must explicitly approve each item
      approved: false,
      verificationStatus: item.recommendedVerificationStatus,
      verificationMethod: item.recommendedVerificationMethod,
      // NEVER pre-fill premature human-approval claims; owner supplies review note upon approval
      verificationNotes: '',
      automatedPrecheckSummary:
        item.reviewStatus === 'ready_for_approval'
          ? `Automated pre-check passed (${item.reviewStatus}). Awaiting manual owner review.`
          : `Automated pre-check flagged "${item.reviewStatus}": ${item.reviewReasons[0] || 'Requires manual review.'}`,
      reviewStatusAtGeneration: item.reviewStatus,
      evidenceFingerprint: item.evidenceFingerprint,
      proposedActionAtReview: item.proposedPublicationAction,
      ...(item.atsPublicationGate ? { atsEvidenceToken: item.atsEvidenceToken || null } : {}),
    })),
  };

  return {
    generatedAt: nowIso,
    totalPendingCandidates: items.length,
    readyForApprovalCount: countsByStatus.ready_for_approval,
    holdNeedsVerificationCount: items.filter(
      (i) => i.proposedPublicationAction === 'hold_needs_verification'
    ).length,
    rejectExpiredCount: countsByStatus.closed_or_expired,
    rejectDuplicateCount: countsByStatus.duplicate,
    materialChangeReviewCount: countsByStatus.material_change_requires_review,
    countsByStatus,
    countsByGroup,
    grouped,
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
  outcome:
    | 'published'
    | 'dry_run_ready'
    | 'blocked_expired'
    | 'blocked_validation'
    | 'blocked_material_change'
    | 'not_found';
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
 * C02.03A.01 Hardened Guarantees:
 * - Refuses expired approval manifests (`now > manifestExpiresAt`).
 * - Refuses entries whose live Firestore `evidenceFingerprint` changed since manifest generation.
 * - Re-evaluates each candidate at publication time and blocks expired, contradictory,
 *   historically estimated, upcoming/prep-guide, generic-URL, or conflicting-evidence records.
 * - Never auto-publishes unreviewed records.
 */
export async function publishApprovedCandidatesServer(
  actor: VerifiedServerIdentity | null | undefined,
  input: PublishApprovedCandidatesInput,
  options: { db?: Firestore | null; nowIso?: string } = {}
): Promise<PublishApprovedCandidatesResult> {
  const nowIso = options.nowIso ?? new Date().toISOString();

  interface SelectedApprovalTarget {
    candidateId: string;
    verificationStatus: 'officially_verified' | 'verified_third_party';
    verificationMethod: string;
    verificationNotes: string;
    expectedEvidenceFingerprint: string | null;
    expectedAtsEvidenceToken: string | null;
    explicitManifestNotes: boolean;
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
    if (input.manifest.manifestExpiresAt) {
      const expiresMs = Date.parse(input.manifest.manifestExpiresAt);
      const nowMs = Date.parse(nowIso);
      if (!Number.isFinite(expiresMs)) {
        throw new CatalogueServiceError(
          'VALIDATION_ERROR',
          `Approval manifest has invalid manifestExpiresAt "${input.manifest.manifestExpiresAt}".`,
          400
        );
      }
      if (Number.isFinite(nowMs) && nowMs >= expiresMs) {
        throw new CatalogueServiceError(
          'VALIDATION_ERROR',
          `Approval manifest expired at ${input.manifest.manifestExpiresAt} (current time ${nowIso}). Re-run review-candidates to generate a fresh manifest before publishing.`,
          400
        );
      }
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
          'Owner manifest verification against official source',
        verificationNotes:
          cleanText(entry.verificationNotes) ||
          cleanText(input.verificationNotes) ||
          cleanText(input.reason || '') ||
          `Owner approved manifest entry on ${nowIso}.`,
        expectedEvidenceFingerprint: cleanText(entry.evidenceFingerprint) || null,
        expectedAtsEvidenceToken: cleanText(entry.atsEvidenceToken || '') || null,
        explicitManifestNotes: cleanText(entry.verificationNotes || '').length >= 10,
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
        cleanText(input.reason || '') ||
        `Owner approved explicit candidate ID on ${nowIso}.`,
      expectedEvidenceFingerprint: null,
      expectedAtsEvidenceToken: null,
      explicitManifestNotes: false,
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
  const publishedOpps: OpportunityRecord[] = [];
  for (const opp of adminCatalogue.opportunities) {
    if (opp.status === 'pending_review') {
      pendingOppsById.set(opp.id, opp);
    } else if (opp.status === 'published') {
      publishedOpps.push(opp);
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

  const selectedAts = stagingItems.filter((st) => selectedTargets.has(st.id) && requiresAtsPublicationEvidence(st));
  if (selectedAts.length && (!actor?.uid || !actor.email)) {
    throw new CatalogueServiceError('UNAUTHENTICATED', 'Verified actor required for ATS evidence checks.', 401);
  }
  const atsGates = selectedAts.length ? await (await import('@/lib/ingestion/ats-publication-gate')).loadAtsPublicationGates(
    selectedAts, publishedOpps, { uid: actor!.uid, email: actor!.email! }, { db: options.db, nowIso },
  ) : {};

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
      const liveEval = evaluateCandidateForBulkReview(
        {
          candidateId: opp.id,
          sourceKind: 'opportunity_pending_review',
          title: opp.title,
          organization: opp.organization,
          category: opp.category,
          classification: opp.classification,
          summary: opp.summary,
          deadline: opp.deadline,
          deadlineExactAt: opp.deadlineExactAt,
          deadlineType: opp.deadlineType,
          availabilityStatus: opp.availabilityStatus,
          applicationCycleType: opp.applicationCycleType,
          openingDate: opp.openingDate,
          importantDates: opp.importantDates,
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
          verificationNotes: opp.verificationNotes,
          supportingEvidence: opp.supportingEvidence,
          sourceEvidenceConflict: opp.sourceEvidenceConflict,
          lifecycleState: opp.lifecycleState,
          materialChangePending: opp.materialChangePending,
        },
        publishedOpps,
        nowIso
      );

      if (
        target.expectedEvidenceFingerprint &&
        target.expectedEvidenceFingerprint !== liveEval.evidenceFingerprint
      ) {
        blockedCount += 1;
        outcomes.push({
          candidateId: opp.id,
          sourceKind: 'opportunity_pending_review',
          outcome: 'blocked_material_change',
          publishedOpportunityId: null,
          publicProjectionSynced: false,
          auditEventId: null,
          message: `Blocked publication: evidence fingerprint changed since manifest generation (expected ${target.expectedEvidenceFingerprint.slice(0, 12)}, current ${liveEval.evidenceFingerprint.slice(0, 12)}). Re-run review-candidates before publishing.`,
        });
        continue;
      }

      if (liveEval.isExpired || liveEval.reviewStatus === 'closed_or_expired') {
        blockedCount += 1;
        outcomes.push({
          candidateId: opp.id,
          sourceKind: 'opportunity_pending_review',
          outcome: 'blocked_expired',
          publishedOpportunityId: null,
          publicProjectionSynced: false,
          auditEventId: null,
          message: `Blocked publication (${liveEval.reviewStatus}): ${liveEval.reviewReasons[0] || `deadline (${opp.deadlineExactAt || opp.deadline}) has passed.`}`,
        });
        continue;
      }

      if (liveEval.reviewStatus !== 'ready_for_approval') {
        blockedCount += 1;
        outcomes.push({
          candidateId: opp.id,
          sourceKind: 'opportunity_pending_review',
          outcome:
            liveEval.reviewStatus === 'material_change_requires_review'
              ? 'blocked_material_change'
              : 'blocked_validation',
          publishedOpportunityId: null,
          publicProjectionSynced: false,
          auditEventId: null,
          message: `Blocked publication (${liveEval.reviewStatus}): ${liveEval.reviewReasons.join(' | ') || 'Candidate is not ready_for_approval.'}`,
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
            evidenceFingerprint: liveEval.evidenceFingerprint,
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
      if (requiresAtsPublicationEvidence(staging)) {
        const gate = atsGates[staging.id];
        const validApproval = target.explicitManifestNotes && !!target.expectedEvidenceFingerprint &&
          !!target.expectedAtsEvidenceToken && gate?.allowed && gate.token === target.expectedAtsEvidenceToken;
        if (!validApproval) {
          blockedCount += 1;
          outcomes.push({
            candidateId: staging.id, sourceKind: 'ingestion_staging', outcome: 'blocked_validation',
            publishedOpportunityId: null, publicProjectionSynced: false, auditEventId: null,
            message: !gate?.allowed ? gate?.reason || 'Current ATS evidence unavailable.'
              : 'ATS publication requires an explicitly approved current manifest, matching evidence token, and owner-written verification notes (10+ characters). Regenerate review-candidates if evidence changed.',
          });
          continue;
        }
      }
      const effectiveAvailabilityStatus: OpportunityAvailabilityStatus =
        staging.proposalKind === 'closure_detected_proposal'
          ? 'closed_window'
          : p.availabilityStatus ??
            (isValidIsoCalendarDate(p.deadline)
              ? p.deadlineExactAt
                ? 'exact_official_closing_timestamp'
                : 'official_fixed_deadline'
              : p.deadlineType === 'Rolling applications'
                ? 'explicit_rolling'
                : 'open_deadline_unspecified');
      const effectiveDeadlineType: OpportunityRecord['deadlineType'] =
        effectiveAvailabilityStatus === 'open_deadline_unspecified' &&
        isMissingOrUnspecifiedDeadlineText(p.deadline)
          ? 'Deadline unspecified'
          : p.deadlineType;
      const liveEval = evaluateCandidateForBulkReview(
        {
          candidateId: staging.id,
          sourceId: staging.sourceId,
          sourceKind: 'ingestion_staging',
          proposalKind: staging.proposalKind,
          targetOpportunityId: staging.targetOpportunityId,
          materialChanges: staging.materialChanges,
          title: p.title,
          organization: p.organization,
          canonicalOrganization: p.canonicalOrganization,
          category: p.category,
          classification: p.classification,
          summary: p.summary,
          location: p.location,
          deadline: p.deadline,
          deadlineExactAt: p.deadlineExactAt,
          deadlineType: effectiveDeadlineType,
          availabilityStatus: effectiveAvailabilityStatus,
          enrichmentStatus: staging.enrichmentStatus || p.enrichmentStatus || 'complete',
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
          supportingEvidence:
            staging.evidenceSummary?.availabilityEvidence ||
            staging.audienceRelevance?.eligibilityEvidenceExcerpts?.join(' | ') ||
            undefined,
          audienceRelevanceCategory:
            staging.audienceRelevance?.audienceRelevance || staging.audienceRelevance?.category || null,
        },
        publishedOpps,
        nowIso
      );

      if (
        target.expectedEvidenceFingerprint &&
        target.expectedEvidenceFingerprint !== liveEval.evidenceFingerprint
      ) {
        blockedCount += 1;
        outcomes.push({
          candidateId: staging.id,
          sourceKind: 'ingestion_staging',
          outcome: 'blocked_material_change',
          publishedOpportunityId: null,
          publicProjectionSynced: false,
          auditEventId: null,
          message: `Blocked staging publication: evidence fingerprint changed since manifest generation. Re-run review-candidates.`,
        });
        continue;
      }

      if (liveEval.isExpired || liveEval.reviewStatus === 'closed_or_expired') {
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

      const explicitlyReviewedMaterialChange =
        staging.proposalKind === 'material_change_proposal' &&
        liveEval.reviewStatus === 'material_change_requires_review' &&
        Boolean(target.expectedEvidenceFingerprint) &&
        target.expectedEvidenceFingerprint === liveEval.evidenceFingerprint &&
        target.verificationNotes.length >= 10 &&
        liveEval.enrichmentStatus !== 'incomplete_title_summary_only';

      if (liveEval.reviewStatus !== 'ready_for_approval' && !explicitlyReviewedMaterialChange) {
        blockedCount += 1;
        outcomes.push({
          candidateId: staging.id,
          sourceKind: 'ingestion_staging',
          outcome:
            liveEval.reviewStatus === 'material_change_requires_review'
              ? 'blocked_material_change'
              : 'blocked_validation',
          publishedOpportunityId: null,
          publicProjectionSynced: false,
          auditEventId: null,
          message: `Blocked staging publication (${liveEval.reviewStatus}): ${liveEval.reviewReasons.join(' | ') || 'Candidate is not ready_for_approval.'}`,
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
            expectedUpdatedAt: staging.updatedAt,
            expectedMaterialChangeHash: staging.materialChangeHash,
            expectedAtsEvidenceToken: target.expectedAtsEvidenceToken || undefined,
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

// =============================================================================
// Non-Destructive Pending Record Correction Workflow (C02.03A.01)
// =============================================================================

export interface PendingRecordCorrectionOutcome {
  candidateId: string;
  title: string;
  action: 'updated_pending' | 'dry_run_would_update' | 'no_changes' | 'skipped_not_pending' | 'invalid';
  changedFields: string[];
  previousFingerprint: string | null;
  nextFingerprint: string | null;
  auditEventId: string | null;
  message: string;
}

export interface ReconcilePendingDatasetResult {
  mode: 'dry_run' | 'apply';
  totalInDataset: number;
  wouldUpdateOrUpdatedCount: number;
  unchangedCount: number;
  skippedCount: number;
  invalidCount: number;
  autoPublishedCount: 0;
  catalogueDiagnostics: {
    rawOpportunityCount: number;
    rawPendingReviewCount: number;
    parsedPendingReviewCount: number;
    rejectedDocumentsCount: number;
    rejectedDocuments: Array<{
      id: string;
      rawStatus: string | null;
      rawLifecycleState: string | null;
      reasons: string[];
    }>;
    warnings: string[];
  };
  outcomes: PendingRecordCorrectionOutcome[];
}

/**
 * Safely reconciles already-staged `pending_review` records in Firestore against a
 * corrected portable candidate dataset (e.g., repairing undocumented `Rolling applications`
 * deadlines, correcting wrong NSP guideline links, adding `sourceEvidenceConflict` or
 * `applicationCycleType`).
 *
 * Guarantees:
 * - Dry-run by default; zero writes unless `mode === 'apply'`.
 * - Non-destructive: preserves existing document IDs and never deletes records.
 * - Strictly updates `pending_review` records ONLY (never modifies published records or auto-publishes).
 * - Updates `evidenceFingerprint` and writes an immutable `adminAuditLogs` entry per change.
 */
export async function reconcilePendingCandidatesFromDatasetServer(
  actor: VerifiedServerIdentity | null | undefined,
  parsedCandidates: Array<{ index: number; candidate: PortableOpportunityCandidateV1 }>,
  options: {
    db?: Firestore | null;
    mode?: 'dry_run' | 'apply';
    nowIso?: string;
    reason?: string;
    onlyIds?: string[];
  } = {}
): Promise<ReconcilePendingDatasetResult> {
  const mode = options.mode ?? 'dry_run';
  const nowIso = options.nowIso ?? new Date().toISOString();
  const idFilter =
    options.onlyIds && options.onlyIds.length > 0 ? new Set(options.onlyIds) : null;

  const existingLoaded = await loadAdminOpportunityCatalogue(actor, {
    db: options.db,
    referenceDate: nowIso,
  });
  const existingById = new Map<string, OpportunityRecord>();
  for (const opp of existingLoaded.opportunities) {
    existingById.set(opp.id, opp);
  }
  const rejectedById = new Map(
    existingLoaded.rejectedDocuments.map((doc) => [doc.id, doc])
  );

  // Validate candidate payloads standalone (against empty existing list so IDs are not rejected as duplicates)
  const standaloneValidation = validateAndEvaluatePortableCandidates(
    parsedCandidates,
    [],
    nowIso
  );

  const outcomes: PendingRecordCorrectionOutcome[] = [];
  let wouldUpdateOrUpdatedCount = 0;
  let unchangedCount = 0;
  let skippedCount = 0;
  let invalidCount = 0;

  const trackedDiffFields = [
    'title',
    'organization',
    'officialUrl',
    'applicationUrl',
    'canonicalUrl',
    'deadline',
    'deadlineExactAt',
    'deadlineType',
    'availabilityStatus',
    'applicationCycleType',
    'sourceEvidenceConflict',
    'openingDate',
    'importantDates',
    'applicationInstructions',
    'supportingEvidence',
    'ambiguousEligibilityNote',
    'verificationMethod',
  ] as const;

  for (const evalItem of standaloneValidation.items) {
    if (idFilter && !idFilter.has(evalItem.candidateId)) continue;

    if (evalItem.status === 'rejected_invalid' || !evalItem.normalizedPayload) {
      invalidCount += 1;
      outcomes.push({
        candidateId: evalItem.candidateId,
        title: evalItem.title,
        action: 'invalid',
        changedFields: [],
        previousFingerprint: null,
        nextFingerprint: null,
        auditEventId: null,
        message: `Dataset entry failed validation: ${evalItem.errors.join(' | ')}`,
      });
      continue;
    }

    const existing = existingById.get(evalItem.candidateId);
    if (!existing || existing.status !== 'pending_review') {
      const rejectedMatch = !existing ? rejectedById.get(evalItem.candidateId) : undefined;
      skippedCount += 1;
      outcomes.push({
        candidateId: evalItem.candidateId,
        title: evalItem.title,
        action: 'skipped_not_pending',
        changedFields: [],
        previousFingerprint: existing ? computeOpportunityEvidenceFingerprint(existing) : null,
        nextFingerprint: null,
        auditEventId: null,
        message: rejectedMatch
          ? `Record "${evalItem.candidateId}" EXISTS in Firestore (rawStatus="${rejectedMatch.rawStatus ?? 'unset'}") but failed readCatalogueRecord validation (${rejectedMatch.reasons.join(' | ')}). Run diagnose-records and repair-records before correct-pending.`
          : !existing
            ? `Record "${evalItem.candidateId}" does not exist in Firestore yet (use import-candidates to stage new records).`
            : `Record "${evalItem.candidateId}" has status "${existing.status}" (only pending_review records are modified by correct-pending).`,
      });
      continue;
    }

    const prevFingerprint = computeOpportunityEvidenceFingerprint(existing);
    const nextPayload = evalItem.normalizedPayload;
    const nextFingerprint = String(
      nextPayload.evidenceFingerprint ||
        computeOpportunityEvidenceFingerprint(
          nextPayload as unknown as FingerprintableOpportunityInput
        )
    );

    const changedFields: string[] = [];
    for (const field of trackedDiffFields) {
      const prevVal = cleanText(String((existing as unknown as Record<string, unknown>)[field] ?? ''));
      const nextVal = cleanText(String(nextPayload[field] ?? ''));
      if (prevVal !== nextVal) {
        changedFields.push(field);
      }
    }

    if (changedFields.length === 0 && prevFingerprint === nextFingerprint) {
      unchangedCount += 1;
      outcomes.push({
        candidateId: existing.id,
        title: existing.title,
        action: 'no_changes',
        changedFields: [],
        previousFingerprint: prevFingerprint,
        nextFingerprint,
        auditEventId: null,
        message: 'Pending record already matches corrected dataset.',
      });
      continue;
    }

    if (mode === 'dry_run') {
      wouldUpdateOrUpdatedCount += 1;
      outcomes.push({
        candidateId: existing.id,
        title: String(nextPayload.title || existing.title),
        action: 'dry_run_would_update',
        changedFields,
        previousFingerprint: prevFingerprint,
        nextFingerprint,
        auditEventId: null,
        message: `Dry-run: would update pending_review record (${changedFields.join(', ') || 'evidenceFingerprint'}).`,
      });
      continue;
    }

    const res = await upsertAdminOpportunityServer(
      actor,
      {
        ...nextPayload,
        id: existing.id,
        evidenceFingerprint: nextFingerprint,
        targetStatus: 'pending_review',
        verificationStatus: 'needs_review',
        reason:
          cleanText(options.reason || '') ||
          `Non-destructive C02.03A.01 metadata correction for staged pending_review record ${existing.id} (${changedFields.join(', ')})`,
      },
      { db: options.db, nowIso }
    );
    wouldUpdateOrUpdatedCount += 1;
    outcomes.push({
      candidateId: existing.id,
      title: res.opportunity.title,
      action: 'updated_pending',
      changedFields,
      previousFingerprint: prevFingerprint,
      nextFingerprint,
      auditEventId: res.auditEventId,
      message: `Updated pending_review record non-destructively (${changedFields.join(', ')}); remains pending owner review.`,
    });
  }

  const diagWarnings: string[] = [];
  if (existingLoaded.rejectedDocuments.length > 0) {
    diagWarnings.push(
      `${existingLoaded.rejectedDocuments.length} raw Firestore opportunity document(s) were rejected by readCatalogueRecord (raw pending_review=${existingLoaded.rawPendingReviewCount}, parsed pending_review=${existingLoaded.parsedPendingReviewCount}). Run diagnose-records and repair-records before re-running correct-pending.`
    );
  }

  return {
    mode,
    totalInDataset: parsedCandidates.length,
    wouldUpdateOrUpdatedCount,
    unchangedCount,
    skippedCount,
    invalidCount,
    autoPublishedCount: 0,
    catalogueDiagnostics: {
      rawOpportunityCount: existingLoaded.rawOpportunityCount,
      rawPendingReviewCount: existingLoaded.rawPendingReviewCount,
      parsedPendingReviewCount: existingLoaded.parsedPendingReviewCount,
      rejectedDocumentsCount: existingLoaded.rejectedDocuments.length,
      rejectedDocuments: existingLoaded.rejectedDocuments,
      warnings: diagWarnings,
    },
    outcomes,
  };
}

// =============================================================================
// C02.03A.03 — Published Catalogue Reconciliation Against Corrected Dataset &
// Strict Public Availability Gates
// =============================================================================

export type PublishedReconciliationClassification =
  | 'safe_metadata_correction'
  | 'material_evidence_change_requires_renewed_approval'
  | 'material_evidence_change_expire'
  | 'no_changes';

export type PublishedReconciliationAction =
  | 'updated_published_metadata'
  | 'dry_run_would_update_published_metadata'
  | 'transitioned_to_expired'
  | 'dry_run_would_expire'
  | 'transitioned_to_pending_review'
  | 'dry_run_would_quarantine_pending_review'
  | 'no_changes';

export interface PublishedFieldDiff {
  field: string;
  before: unknown;
  after: unknown;
}

export interface PublishedRecordReconciliationOutcome {
  opportunityId: string;
  title: string;
  organization: string;
  category: OpportunityRecord['category'];
  matchedInDataset: boolean;
  classification: PublishedReconciliationClassification;
  action: PublishedReconciliationAction;
  previousStatus: OpportunityRecord['status'];
  nextStatus: OpportunityRecord['status'];
  projectionChange: 'none' | 'refresh_projection' | 'sync_missing_projection' | 'remove_projection';
  recurringProgramDirectoryCandidate: boolean;
  reviewStatusAfterMerge: BulkReviewDecisionStatus;
  evidenceConflicts: string[];
  availabilityGateReasons: string[];
  fieldDiffs: PublishedFieldDiff[];
  auditEventId: string | null;
  message: string;
}

export interface ReconcilePublishedCatalogueResult {
  mode: 'dry_run' | 'apply';
  destructiveDeletesPermitted: false;
  duplicateCreationPermitted: false;
  autoPublishedUnpublishedCount: 0;
  evaluatedPublishedCount: number;
  matchedInDatasetCount: number;
  safeMetadataCorrectionCount: number;
  transitionToExpiredCount: number;
  transitionToPendingReviewCount: number;
  noChangesCount: number;
  skippedDatasetIdsNotPublished: Array<{ candidateId: string; currentStatus: string | null }>;
  datasetValidationErrors: Array<{ candidateId: string; errors: string[] }>;
  outcomes: PublishedRecordReconciliationOutcome[];
}

const PUBLISHED_DIFF_FIELDS = [
  'title',
  'organization',
  'category',
  'classification',
  'summary',
  'location',
  'workMode',
  'compensation',
  'compensationType',
  'officialUrl',
  'applicationUrl',
  'canonicalUrl',
  'deadline',
  'deadlineExactAt',
  'deadlineType',
  'availabilityStatus',
  'applicationCycleType',
  'sourceEvidenceConflict',
  'openingDate',
  'importantDates',
  'applicationInstructions',
  'supportingEvidence',
  'ambiguousEligibilityNote',
  'verificationMethod',
  'experienceRequirementStatus',
  'maxExperienceMonths',
  'eligibleStages',
  'eligibleDegrees',
  'eligibleBatches',
  'unknownEligibilityFields',
  'requiredSkills',
  'requiredExam',
  'sourceType',
  'sourceName',
] as const;

function normalizeDiffComparable(val: unknown): string {
  if (val === undefined || val === null || val === '') return '__EMPTY__';
  if (Array.isArray(val)) return JSON.stringify(val);
  return JSON.stringify(val);
}

/**
 * Reconciles ALREADY-PUBLISHED canonical `/opportunities` records against a corrected
 * portable candidate dataset AND EligibleIQ's strict C02.03A.03 public availability gates.
 *
 * Guarantees:
 * - Dry-run by default (`mode: 'dry_run'`, zero Firestore writes); explicit `mode: 'apply'` required.
 * - Matches published records by stable canonical document ID (zero duplicates, zero deletes).
 * - Preserves student bookmarks, application tracker references, canonical provenance, and history.
 * - Distinguishes safe metadata corrections (e.g., employer `Rolling applications` ->
 *   `Deadline unspecified`, corrected NSP evidence links/dates for verified open schemes)
 *   from material evidence conflicts or non-actionable states (expired, upcoming/prep-guide,
 *   generic portal homepage, renewal-only conflict, missing specification evidence) which
 *   transition records out of public discovery into `expired` or non-public `pending_review`
 *   (`quarantinedForReview: true`) and atomically remove their `/publicOpportunities` projection.
 * - Never fabricates verification notes and never promotes unpublished records to published.
 * - Fully idempotent when re-executed after `--apply`.
 */
export async function reconcilePublishedCatalogueFromDatasetServer(
  actor: VerifiedServerIdentity | null | undefined,
  parsedCandidates: Array<{ index: number; candidate: PortableOpportunityCandidateV1 }>,
  options: {
    db?: Firestore | null;
    mode?: 'dry_run' | 'apply';
    onlyIds?: string[];
    nowIso?: string;
    reason?: string;
  } = {}
): Promise<ReconcilePublishedCatalogueResult> {
  const mode = options.mode ?? 'dry_run';
  const nowIso = options.nowIso ?? new Date().toISOString();
  const idFilter =
    Array.isArray(options.onlyIds) && options.onlyIds.length > 0
      ? new Set(options.onlyIds.map((s) => s.trim()).filter(Boolean))
      : null;

  const [existingLoaded, projectionAudit] = await Promise.all([
    loadAdminOpportunityCatalogue(actor, {
      db: options.db,
      referenceDate: nowIso,
    }),
    auditPublicProjectionsServer(actor, {
      db: options.db,
      nowIso,
    }),
  ]);

  const existingById = new Map<string, OpportunityRecord>();
  for (const opp of existingLoaded.opportunities) {
    existingById.set(opp.id, opp);
  }

  const standaloneValidation = validateAndEvaluatePortableCandidates(parsedCandidates, [], nowIso);
  const datasetById = new Map<
    string,
    { candidateId: string; normalizedPayload: Record<string, unknown> }
  >();
  const datasetValidationErrors: Array<{ candidateId: string; errors: string[] }> = [];

  for (const evalItem of standaloneValidation.items) {
    if (evalItem.status === 'rejected_invalid' || !evalItem.normalizedPayload) {
      datasetValidationErrors.push({
        candidateId: evalItem.candidateId,
        errors: evalItem.errors,
      });
      continue;
    }
    datasetById.set(evalItem.candidateId, {
      candidateId: evalItem.candidateId,
      normalizedPayload: evalItem.normalizedPayload,
    });
  }

  const skippedDatasetIdsNotPublished: Array<{ candidateId: string; currentStatus: string | null }> =
    [];
  for (const [candidateId] of datasetById.entries()) {
    if (idFilter && !idFilter.has(candidateId)) continue;
    const existing = existingById.get(candidateId);
    if (!existing || existing.status !== 'published') {
      skippedDatasetIdsNotPublished.push({
        candidateId,
        currentStatus: existing?.status ?? null,
      });
    }
  }
  skippedDatasetIdsNotPublished.sort((a, b) => a.candidateId.localeCompare(b.candidateId));

  const missingProjectionSet = new Set(projectionAudit.publishedMissingProjectionIds);
  const outdatedProjectionSet = new Set(
    projectionAudit.outdatedProjectionMetadataItems.map((i) => i.id)
  );
  const invalidProjectionSet = new Set(projectionAudit.invalidProjectionDocIds);
  const staleProjectionSet = new Set([
    ...projectionAudit.expiredRetainingProjectionIds,
    ...projectionAudit.quarantinedRetainingProjectionIds,
    ...projectionAudit.unverifiedOrNonActionableRetainingProjectionIds.map((i) => i.id),
  ]);

  const publishedOpportunities = existingLoaded.opportunities
    .filter((o) => o.status === 'published' && (!idFilter || idFilter.has(o.id)))
    .sort((a, b) => a.id.localeCompare(b.id));

  const allPublished = existingLoaded.opportunities.filter((o) => o.status === 'published');

  const outcomes: PublishedRecordReconciliationOutcome[] = [];
  let matchedInDatasetCount = 0;
  let safeMetadataCorrectionCount = 0;
  let transitionToExpiredCount = 0;
  let transitionToPendingReviewCount = 0;
  let noChangesCount = 0;

  for (const existing of publishedOpportunities) {
    const datasetMatch = datasetById.get(existing.id);
    const hasProjection =
      !missingProjectionSet.has(existing.id) &&
      (staleProjectionSet.has(existing.id) ||
        outdatedProjectionSet.has(existing.id) ||
        invalidProjectionSet.has(existing.id) ||
        projectionAudit.publicProjectionCount > 0);
    const needsProjectionRefresh =
      missingProjectionSet.has(existing.id) ||
      outdatedProjectionSet.has(existing.id) ||
      invalidProjectionSet.has(existing.id);

    const otherPublished = allPublished.filter((o) => o.id !== existing.id);

    if (datasetMatch) {
      matchedInDatasetCount += 1;
      const payload = datasetMatch.normalizedPayload;

      // Build candidate patch from corrected dataset while preserving canonical provenance & unknown eligibility
      const updatedFields: Partial<OpportunityRecord> = {};
      const fieldDiffs: PublishedFieldDiff[] = [];

      for (const field of PUBLISHED_DIFF_FIELDS) {
        const beforeVal = (existing as unknown as Record<string, unknown>)[field];
        const afterVal = payload[field];
        if (normalizeDiffComparable(beforeVal) !== normalizeDiffComparable(afterVal)) {
          fieldDiffs.push({
            field,
            before: beforeVal ?? null,
            after: afterVal ?? null,
          });
        }
        if (afterVal !== undefined) {
          (updatedFields as Record<string, unknown>)[field] = afterVal;
        } else if (field === 'sourceEvidenceConflict' || field === 'deadlineExactAt') {
          (updatedFields as Record<string, unknown>)[field] = undefined;
        }
      }

      const mergedForEval: OpportunityRecord = {
        ...existing,
        ...updatedFields,
        id: existing.id,
      };
      if (updatedFields.sourceEvidenceConflict === undefined) {
        delete mergedForEval.sourceEvidenceConflict;
      }
      if (updatedFields.deadlineExactAt === undefined) {
        delete mergedForEval.deadlineExactAt;
      }

      const nextFingerprint = computeOpportunityEvidenceFingerprint(mergedForEval);
      updatedFields.evidenceFingerprint = nextFingerprint;
      mergedForEval.evidenceFingerprint = nextFingerprint;

      const liveEval = evaluateCandidateForBulkReview(
        {
          candidateId: mergedForEval.id,
          sourceKind: 'opportunity_pending_review',
          title: mergedForEval.title,
          organization: mergedForEval.organization,
          category: mergedForEval.category,
          classification: mergedForEval.classification,
          summary: mergedForEval.summary,
          deadline: mergedForEval.deadline,
          deadlineExactAt: mergedForEval.deadlineExactAt,
          deadlineType: mergedForEval.deadlineType,
          availabilityStatus: mergedForEval.availabilityStatus,
          applicationCycleType: mergedForEval.applicationCycleType,
          openingDate: mergedForEval.openingDate,
          importantDates: mergedForEval.importantDates,
          officialUrl: mergedForEval.officialUrl,
          applicationUrl: mergedForEval.applicationUrl,
          canonicalUrl: mergedForEval.canonicalUrl,
          sourceType: mergedForEval.sourceType,
          sourceName: mergedForEval.sourceName,
          eligibleStages: mergedForEval.eligibleStages,
          eligibleDegrees: mergedForEval.eligibleDegrees,
          eligibleBatches: mergedForEval.eligibleBatches,
          minExperienceMonths: mergedForEval.minExperienceMonths,
          maxExperienceMonths: mergedForEval.maxExperienceMonths,
          experienceRequirementStatus: mergedForEval.experienceRequirementStatus,
          unknownEligibilityFields: mergedForEval.unknownEligibilityFields,
          ambiguousEligibilityNote: mergedForEval.ambiguousEligibilityNote,
          compensation: mergedForEval.compensation,
          verificationMethod: mergedForEval.verificationMethod,
          verificationNotes: existing.verificationNotes,
          supportingEvidence: mergedForEval.supportingEvidence,
          sourceEvidenceConflict: mergedForEval.sourceEvidenceConflict,
        },
        otherPublished,
        nowIso
      );

      const availability = assessPublicAvailabilityEligibility(mergedForEval, nowIso);
      const evidenceConflicts = [
        ...(mergedForEval.sourceEvidenceConflict ? [mergedForEval.sourceEvidenceConflict] : []),
        ...liveEval.reviewReasons.filter((r) => !availability.reasons.includes(r)),
      ];

      // Decision 1: Closed or expired (when NOT an explicit source conflict awaiting owner resolution) -> expire & remove projection
      if (
        liveEval.reviewStatus === 'closed_or_expired' ||
        availability.isExpiredOrClosed
      ) {
        transitionToExpiredCount += 1;
        const reason =
          cleanText(options.reason || '') ||
          `C02.03A.03 published reconciliation: transitioned closed/expired record ${existing.id} to expired and removed public projection.`;

        if (mode === 'dry_run') {
          outcomes.push({
            opportunityId: existing.id,
            title: mergedForEval.title,
            organization: mergedForEval.organization,
            category: mergedForEval.category,
            matchedInDataset: true,
            classification: 'material_evidence_change_expire',
            action: 'dry_run_would_expire',
            previousStatus: 'published',
            nextStatus: 'expired',
            projectionChange: hasProjection ? 'remove_projection' : 'none',
            recurringProgramDirectoryCandidate: false,
            reviewStatusAfterMerge: liveEval.reviewStatus,
            evidenceConflicts,
            availabilityGateReasons: availability.reasons,
            fieldDiffs,
            auditEventId: null,
            message: `Dry-run: would transition published record "${existing.id}" to expired and remove public projection.`,
          });
          continue;
        }

        const mut = await applyPublishedReconciliationMutationServer(
          actor,
          {
            opportunityId: existing.id,
            transition: 'transition_to_expired',
            updatedFields,
            reason,
          },
          { db: options.db, nowIso }
        );
        outcomes.push({
          opportunityId: existing.id,
          title: mut.opportunity.title,
          organization: mut.opportunity.organization,
          category: mut.opportunity.category,
          matchedInDataset: true,
          classification: 'material_evidence_change_expire',
          action: 'transitioned_to_expired',
          previousStatus: 'published',
          nextStatus: mut.opportunity.status,
          projectionChange: 'remove_projection',
          recurringProgramDirectoryCandidate: false,
          reviewStatusAfterMerge: liveEval.reviewStatus,
          evidenceConflicts,
          availabilityGateReasons: availability.reasons,
          fieldDiffs,
          auditEventId: mut.auditEventId,
          message: `Transitioned "${existing.id}" to expired and removed public projection.`,
        });
        continue;
      }

      // Decision 2: Material evidence conflict / insufficient evidence / non-actionable -> quarantine to pending_review
      if (liveEval.reviewStatus !== 'ready_for_approval' || !availability.actionable) {
        transitionToPendingReviewCount += 1;
        const recurringCandidate = availability.recommendedLifecycle === 'move_to_recurring_programs';
        const reason =
          cleanText(options.reason || '') ||
          `C02.03A.03 published reconciliation: material evidence issue (${liveEval.reviewStatus}) requires renewed owner approval; transitioned ${existing.id} to non-public pending_review and removed public projection.`;

        if (mode === 'dry_run') {
          outcomes.push({
            opportunityId: existing.id,
            title: mergedForEval.title,
            organization: mergedForEval.organization,
            category: mergedForEval.category,
            matchedInDataset: true,
            classification: 'material_evidence_change_requires_renewed_approval',
            action: 'dry_run_would_quarantine_pending_review',
            previousStatus: 'published',
            nextStatus: 'pending_review',
            projectionChange: hasProjection ? 'remove_projection' : 'none',
            recurringProgramDirectoryCandidate: recurringCandidate,
            reviewStatusAfterMerge: liveEval.reviewStatus,
            evidenceConflicts,
            availabilityGateReasons: availability.reasons,
            fieldDiffs,
            auditEventId: null,
            message: `Dry-run: would apply corrected evidence fields, transition "${existing.id}" to non-public pending_review (quarantined) due to ${liveEval.reviewStatus}, and remove public projection.`,
          });
          continue;
        }

        const mut = await applyPublishedReconciliationMutationServer(
          actor,
          {
            opportunityId: existing.id,
            transition: 'transition_to_pending_review_quarantined',
            updatedFields,
            quarantineReason: liveEval.reviewStatus,
            reason,
          },
          { db: options.db, nowIso }
        );
        outcomes.push({
          opportunityId: existing.id,
          title: mut.opportunity.title,
          organization: mut.opportunity.organization,
          category: mut.opportunity.category,
          matchedInDataset: true,
          classification: 'material_evidence_change_requires_renewed_approval',
          action: 'transitioned_to_pending_review',
          previousStatus: 'published',
          nextStatus: mut.opportunity.status,
          projectionChange: 'remove_projection',
          recurringProgramDirectoryCandidate: recurringCandidate,
          reviewStatusAfterMerge: liveEval.reviewStatus,
          evidenceConflicts,
          availabilityGateReasons: availability.reasons,
          fieldDiffs,
          auditEventId: mut.auditEventId,
          message: `Transitioned "${existing.id}" to non-public pending_review (quarantined: ${liveEval.reviewStatus}) and removed public projection.`,
        });
        continue;
      }

      // Decision 3: Evidence-backed & currently open -> safe metadata correction or no_changes
      if (fieldDiffs.length === 0 && !needsProjectionRefresh) {
        noChangesCount += 1;
        outcomes.push({
          opportunityId: existing.id,
          title: existing.title,
          organization: existing.organization,
          category: existing.category,
          matchedInDataset: true,
          classification: 'no_changes',
          action: 'no_changes',
          previousStatus: 'published',
          nextStatus: 'published',
          projectionChange: 'none',
          recurringProgramDirectoryCandidate: false,
          reviewStatusAfterMerge: liveEval.reviewStatus,
          evidenceConflicts: [],
          availabilityGateReasons: [],
          fieldDiffs: [],
          auditEventId: null,
          message: 'Published record and public projection already match corrected dataset.',
        });
        continue;
      }

      safeMetadataCorrectionCount += 1;
      const projectionChange: PublishedRecordReconciliationOutcome['projectionChange'] =
        missingProjectionSet.has(existing.id) ? 'sync_missing_projection' : 'refresh_projection';
      const reason =
        cleanText(options.reason || '') ||
        `C02.03A.03 safe metadata correction for verified open published opportunity ${existing.id} (${fieldDiffs.map((d) => d.field).join(', ') || 'projection refresh'}).`;

      if (mode === 'dry_run') {
        outcomes.push({
          opportunityId: existing.id,
          title: mergedForEval.title,
          organization: mergedForEval.organization,
          category: mergedForEval.category,
          matchedInDataset: true,
          classification: 'safe_metadata_correction',
          action: 'dry_run_would_update_published_metadata',
          previousStatus: 'published',
          nextStatus: 'published',
          projectionChange,
          recurringProgramDirectoryCandidate: false,
          reviewStatusAfterMerge: liveEval.reviewStatus,
          evidenceConflicts: [],
          availabilityGateReasons: [],
          fieldDiffs,
          auditEventId: null,
          message: `Dry-run: would apply safe metadata correction to published record "${existing.id}" (${fieldDiffs.map((d) => d.field).join(', ') || 'projection refresh'}) and refresh public projection.`,
        });
        continue;
      }

      const mut = await applyPublishedReconciliationMutationServer(
        actor,
        {
          opportunityId: existing.id,
          transition: 'safe_metadata_update_keep_published',
          updatedFields,
          reason,
        },
        { db: options.db, nowIso }
      );
      outcomes.push({
        opportunityId: existing.id,
        title: mut.opportunity.title,
        organization: mut.opportunity.organization,
        category: mut.opportunity.category,
        matchedInDataset: true,
        classification: 'safe_metadata_correction',
        action: 'updated_published_metadata',
        previousStatus: 'published',
        nextStatus: mut.opportunity.status,
        projectionChange,
        recurringProgramDirectoryCandidate: false,
        reviewStatusAfterMerge: liveEval.reviewStatus,
        evidenceConflicts: [],
        availabilityGateReasons: [],
        fieldDiffs,
        auditEventId: mut.auditEventId,
        message: `Updated published metadata for "${existing.id}" (${fieldDiffs.map((d) => d.field).join(', ') || 'projection refresh'}) and atomically refreshed public projection.`,
      });
      continue;
    }

    // Published record NOT in the corrected dataset (e.g. opp-jncasr-srfp-2027, opp-gsoc-2027-prep,
    // opp-iitb-fossee-2026, opp-jpmorgan-virtual-sim): evaluate against strict availability gates!
    const availability = assessPublicAvailabilityEligibility(existing, nowIso);
    const liveEval = evaluateCandidateForBulkReview(
      {
        candidateId: existing.id,
        sourceKind: 'opportunity_pending_review',
        title: existing.title,
        organization: existing.organization,
        category: existing.category,
        classification: existing.classification,
        summary: existing.summary,
        deadline: existing.deadline,
        deadlineExactAt: existing.deadlineExactAt,
        deadlineType: existing.deadlineType,
        availabilityStatus: existing.availabilityStatus,
        applicationCycleType: existing.applicationCycleType,
        openingDate: existing.openingDate,
        importantDates: existing.importantDates,
        officialUrl: existing.officialUrl,
        applicationUrl: existing.applicationUrl,
        canonicalUrl: existing.canonicalUrl,
        sourceType: existing.sourceType,
        sourceName: existing.sourceName,
        eligibleStages: existing.eligibleStages,
        eligibleDegrees: existing.eligibleDegrees,
        eligibleBatches: existing.eligibleBatches,
        minExperienceMonths: existing.minExperienceMonths,
        maxExperienceMonths: existing.maxExperienceMonths,
        experienceRequirementStatus: existing.experienceRequirementStatus,
        unknownEligibilityFields: existing.unknownEligibilityFields,
        ambiguousEligibilityNote: existing.ambiguousEligibilityNote,
        compensation: existing.compensation,
        verificationMethod: existing.verificationMethod,
        verificationNotes: existing.verificationNotes,
        supportingEvidence: existing.supportingEvidence,
        sourceEvidenceConflict: existing.sourceEvidenceConflict,
      },
      otherPublished,
      nowIso
    );

    if (availability.actionable && liveEval.reviewStatus === 'ready_for_approval') {
      noChangesCount += 1;
      outcomes.push({
        opportunityId: existing.id,
        title: existing.title,
        organization: existing.organization,
        category: existing.category,
        matchedInDataset: false,
        classification: 'no_changes',
        action: 'no_changes',
        previousStatus: 'published',
        nextStatus: 'published',
        projectionChange: 'none',
        recurringProgramDirectoryCandidate: false,
        reviewStatusAfterMerge: liveEval.reviewStatus,
        evidenceConflicts: [],
        availabilityGateReasons: [],
        fieldDiffs: [],
        auditEventId: null,
        message: 'Published record outside dataset passed strict public availability gates; retained live untouched.',
      });
      continue;
    }

    if (
      availability.isExpiredOrClosed ||
      liveEval.isExpired ||
      liveEval.reviewStatus === 'closed_or_expired'
    ) {
      transitionToExpiredCount += 1;
      const fieldDiffs: PublishedFieldDiff[] = [
        { field: 'status', before: 'published', after: 'expired' },
        { field: 'deadlineType', before: existing.deadlineType, after: 'Closed' },
        {
          field: 'availabilityStatus',
          before: existing.availabilityStatus ?? null,
          after: 'closed_window',
        },
      ];
      const reason =
        cleanText(options.reason || '') ||
        `C02.03A.03 published reconciliation: record "${existing.id}" has expired deadline (${existing.deadlineExactAt || existing.deadline}); transitioned to expired and removed stale public projection.`;

      if (mode === 'dry_run') {
        outcomes.push({
          opportunityId: existing.id,
          title: existing.title,
          organization: existing.organization,
          category: existing.category,
          matchedInDataset: false,
          classification: 'material_evidence_change_expire',
          action: 'dry_run_would_expire',
          previousStatus: 'published',
          nextStatus: 'expired',
          projectionChange: hasProjection ? 'remove_projection' : 'none',
          recurringProgramDirectoryCandidate: false,
          reviewStatusAfterMerge: liveEval.reviewStatus,
          evidenceConflicts: liveEval.reviewReasons,
          availabilityGateReasons: availability.reasons,
          fieldDiffs,
          auditEventId: null,
          message: `Dry-run: would transition expired published record "${existing.id}" to expired and remove stale public projection.`,
        });
        continue;
      }

      const mut = await applyPublishedReconciliationMutationServer(
        actor,
        {
          opportunityId: existing.id,
          transition: 'transition_to_expired',
          updatedFields: {
            deadlineType: 'Closed',
            availabilityStatus: 'closed_window',
          },
          reason,
        },
        { db: options.db, nowIso }
      );
      outcomes.push({
        opportunityId: existing.id,
        title: mut.opportunity.title,
        organization: mut.opportunity.organization,
        category: mut.opportunity.category,
        matchedInDataset: false,
        classification: 'material_evidence_change_expire',
        action: 'transitioned_to_expired',
        previousStatus: 'published',
        nextStatus: mut.opportunity.status,
        projectionChange: 'remove_projection',
        recurringProgramDirectoryCandidate: false,
        reviewStatusAfterMerge: liveEval.reviewStatus,
        evidenceConflicts: liveEval.reviewReasons,
        availabilityGateReasons: availability.reasons,
        fieldDiffs,
        auditEventId: mut.auditEventId,
        message: `Transitioned expired published record "${existing.id}" to expired and removed stale public projection.`,
      });
      continue;
    }

    // Non-dataset published record failing public availability (e.g., opp-gsoc-2027-prep, opp-jpmorgan-virtual-sim)
    transitionToPendingReviewCount += 1;
    const recurringCandidate = availability.recommendedLifecycle === 'move_to_recurring_programs';
    const nextAvailabilityStatus: OpportunityAvailabilityStatus | undefined =
      availability.isUpcomingOrPrepGuide
        ? 'upcoming_window'
        : availability.hasGenericPortalUrl || availability.hasUnknownAvailability
          ? 'unknown_availability'
          : existing.availabilityStatus;

    const updatedFields: Partial<OpportunityRecord> = {
      ...(nextAvailabilityStatus ? { availabilityStatus: nextAvailabilityStatus } : {}),
    };
    const fieldDiffs: PublishedFieldDiff[] = [
      { field: 'status', before: 'published', after: 'pending_review' },
      { field: 'quarantinedForReview', before: Boolean(existing.quarantinedForReview), after: true },
      ...(nextAvailabilityStatus && nextAvailabilityStatus !== existing.availabilityStatus
        ? [
            {
              field: 'availabilityStatus',
              before: existing.availabilityStatus ?? null,
              after: nextAvailabilityStatus,
            },
          ]
        : []),
    ];
    const quarantineReason = recurringCandidate
      ? 'recurring_program_prep_guide_not_open_window'
      : liveEval.reviewStatus;
    const reason =
      cleanText(options.reason || '') ||
      `C02.03A.03 published reconciliation: record "${existing.id}" failed strict public availability gate (${quarantineReason}); transitioned to non-public pending_review and removed public projection.`;

    if (mode === 'dry_run') {
      outcomes.push({
        opportunityId: existing.id,
        title: existing.title,
        organization: existing.organization,
        category: existing.category,
        matchedInDataset: false,
        classification: 'material_evidence_change_requires_renewed_approval',
        action: 'dry_run_would_quarantine_pending_review',
        previousStatus: 'published',
        nextStatus: 'pending_review',
        projectionChange: hasProjection ? 'remove_projection' : 'none',
        recurringProgramDirectoryCandidate: recurringCandidate,
        reviewStatusAfterMerge: liveEval.reviewStatus,
        evidenceConflicts: liveEval.reviewReasons,
        availabilityGateReasons: availability.reasons,
        fieldDiffs,
        auditEventId: null,
        message: `Dry-run: would transition "${existing.id}" to non-public pending_review (${quarantineReason}) and remove public projection.${recurringCandidate ? ' Belongs in recurring program directory until current official window opens.' : ''}`,
      });
      continue;
    }

    const mut = await applyPublishedReconciliationMutationServer(
      actor,
      {
        opportunityId: existing.id,
        transition: 'transition_to_pending_review_quarantined',
        updatedFields,
        quarantineReason,
        reason,
      },
      { db: options.db, nowIso }
    );
    outcomes.push({
      opportunityId: existing.id,
      title: mut.opportunity.title,
      organization: mut.opportunity.organization,
      category: mut.opportunity.category,
      matchedInDataset: false,
      classification: 'material_evidence_change_requires_renewed_approval',
      action: 'transitioned_to_pending_review',
      previousStatus: 'published',
      nextStatus: mut.opportunity.status,
      projectionChange: 'remove_projection',
      recurringProgramDirectoryCandidate: recurringCandidate,
      reviewStatusAfterMerge: liveEval.reviewStatus,
      evidenceConflicts: liveEval.reviewReasons,
      availabilityGateReasons: availability.reasons,
      fieldDiffs,
      auditEventId: mut.auditEventId,
      message: `Transitioned "${existing.id}" to non-public pending_review (quarantined: ${quarantineReason}) and removed public projection.`,
    });
  }

  return {
    mode,
    destructiveDeletesPermitted: false,
    duplicateCreationPermitted: false,
    autoPublishedUnpublishedCount: 0,
    evaluatedPublishedCount: publishedOpportunities.length,
    matchedInDatasetCount,
    safeMetadataCorrectionCount,
    transitionToExpiredCount,
    transitionToPendingReviewCount,
    noChangesCount,
    skippedDatasetIdsNotPublished,
    datasetValidationErrors,
    outcomes,
  };
}

// =============================================================================
// C02.03B.01 Candidate Review CSV Export & Production Staging Reconciliation
// =============================================================================

function escapeCsvCell(value: unknown): string {
  const raw =
    value === null || value === undefined
      ? ''
      : Array.isArray(value)
        ? value.join(' | ')
        : String(value);
  const clean = raw.replace(/\r\n|\r|\n/g, ' ');
  if (/[",]/.test(clean)) {
    return `"${clean.replace(/"/g, '""')}"`;
  }
  return clean;
}

/**
 * Formats a BulkReviewReport into clean RFC-4180 UTF-8 CSV (no BOM) so owners
 * can inspect all staged candidates, experience/relevance/enrichment flags,
 * chg_* material changes, and official evidence links side-by-side.
 */
export function formatBulkReviewReportAsCsv(report: BulkReviewReport): string {
  const headers = [
    'candidateId',
    'sourceKind',
    'proposalKind',
    'targetOpportunityId',
    'sourceId',
    'sourceName',
    'canonicalOrganization',
    'organization',
    'title',
    'category',
    'reviewStatus',
    'recommendedAction',
    'audienceRelevanceCategory',
    'relevanceConfidence',
    'experienceRequirementStatus',
    'minExperienceMonths',
    'maxExperienceMonths',
    'eligibleDegrees',
    'eligibleBatches',
    'location',
    'geographicEligibilityStatus',
    'deadline',
    'deadlineExactAt',
    'deadlineType',
    'availabilityStatus',
    'availabilityVerificationStatus',
    'eligibilityVerificationStatus',
    'enrichmentStatus',
    'officialEvidenceLinks',
    'eligibilityEvidenceExcerpts',
    'duplicateWarnings',
    'materialChangeSummary',
    'blockingReasons',
    'evidenceFingerprint',
    'verificationReadiness',
    'verificationFreshness',
    'verifiedAt',
    'evidenceMissingSummary',
    'evidenceBlockingSummary',
    'atsPublicationGate',
    'atsPublicationGateReason',
  ];

  const rows: string[] = [headers.join(',')];
  for (const item of report.items) {
    rows.push(
      [
        item.candidateId,
        item.sourceKind,
        item.proposalKind,
        item.targetOpportunityId,
        item.sourceId,
        item.sourceName,
        item.canonicalOrganization,
        item.organization,
        item.title,
        item.category,
        item.reviewStatus,
        item.recommendedAction,
        item.audienceRelevanceCategory,
        item.relevanceConfidence,
        item.experienceRequirementStatus,
        item.minExperienceMonths,
        item.maxExperienceMonths,
        item.eligibleDegrees,
        item.eligibleBatches,
        item.location,
        item.geographicEligibilityStatus,
        item.deadline,
        item.deadlineExactAt,
        item.deadlineType,
        item.availabilityStatus,
        item.availabilityVerificationStatus,
        item.eligibilityVerificationStatus,
        item.enrichmentStatus,
        item.officialEvidenceLinks,
        item.eligibilityEvidenceExcerpts,
        item.duplicateWarnings,
        item.materialChangeSummary,
        item.blockingReasons,
        item.evidenceFingerprint,
        item.verificationReadiness ?? null,
        item.verificationFreshness ?? null,
        item.verifiedAt ?? null,
        item.evidenceMissingSummary ?? null,
        item.evidenceBlockingSummary ?? null,
        item.atsPublicationGate ?? null,
        item.atsPublicationGateReason ?? null,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return rows.join('\n');
}

export interface StagingQualityReconciliationItem {
  stagingId: string;
  proposalKind: DurableIngestionStagingItem['proposalKind'];
  targetOpportunityId: string | null;
  title: string;
  previousOrganization: string;
  canonicalOrganization: string;
  previousCategory: string | null;
  recomputedRelevanceCategory: string;
  recomputedConfidence: number;
  enrichmentStatus: 'complete' | 'incomplete_title_summary_only';
  availabilityStatus: OpportunityAvailabilityStatus;
  materialChangesRemainingCount: number;
  action:
    | 'no_changes'
    | 'would_normalize_metadata'
    | 'normalized_metadata'
    | 'would_mark_unchanged_superseded'
    | 'marked_unchanged_superseded';
  changedFields: string[];
  reviewStatusAfterReconciliation: BulkReviewDecisionStatus;
}

export interface AuditOrReconcileStagingResult {
  mode: 'dry_run' | 'apply';
  destructiveDeletesPermitted: false;
  autoPublishedCount: 0;
  totalStagingEvaluated: number;
  normalizedOrWouldNormalizeCount: number;
  supersededNoisyChgCount: number;
  employerAliasesFixedCount: number;
  reclassifiedCount: number;
  readyForApprovalCount: number;
  holdCount: number;
  materialChangeReviewCount: number;
  duplicateCount: number;
  closedCount: number;
  auditEventId: string | null;
  items: StagingQualityReconciliationItem[];
  refreshedReport: BulkReviewReport;
}

export async function auditOrReconcileStagingServer(
  actor: VerifiedServerIdentity | null | undefined,
  options: {
    db?: Firestore | null;
    mode?: 'dry_run' | 'apply';
    nowIso?: string;
    reason?: string;
    supersedeNoisyMaterialChanges?: boolean;
  } = {}
): Promise<AuditOrReconcileStagingResult> {
  if (!actor || !actor.uid || !actor.emailVerified || !actor.email) {
    throw new CatalogueServiceError(
      'UNAUTHENTICATED',
      'Verified administrative authentication is required.',
      401
    );
  }
  const mode: 'dry_run' | 'apply' = options.mode === 'apply' ? 'apply' : 'dry_run';
  if (mode === 'apply' && actor.adminRole !== 'super_admin') {
    throw new CatalogueServiceError(
      'FORBIDDEN',
      'Applying staging reconciliation updates requires super_admin authority.',
      403
    );
  }

  const nowIso = options.nowIso ?? new Date().toISOString();
  const db = options.db ?? null;
  const adminCatalogue = await loadAdminOpportunityCatalogue(actor, {
    db,
    referenceDate: nowIso,
  });
  const allOpportunities = adminCatalogue.opportunities;
  const oppsById = new Map<string, OpportunityRecord>(allOpportunities.map((o) => [o.id, o]));
  const publishedOpportunities = allOpportunities.filter((o) => o.status === 'published');
  const pendingOpportunities = allOpportunities.filter((o) => o.status === 'pending_review');

  const stagingItems = await listStagingItemsFromFirestore({
    db,
    status: 'pending_review',
    limit: 250,
  });

  const reconciliationItems: StagingQualityReconciliationItem[] = [];
  const updatedStagingItems: DurableIngestionStagingItem[] = [];
  let normalizedOrWouldNormalizeCount = 0;
  let supersededNoisyChgCount = 0;
  let employerAliasesFixedCount = 0;
  let reclassifiedCount = 0;

  for (const st of stagingItems) {
    const p = st.proposedOpportunity;
    const canonOrg = canonicalizeEmployerName(p.organization).displayName;
    const analysis = analyzeAtsOpportunityRelevance({
      title: p.title,
      summary: p.summary,
      location: p.location,
      employmentTypeHint: p.category === 'Internships' ? 'Internship' : null,
      officialUrl: p.officialUrl,
      applicationUrl: p.applicationUrl,
      compensationText: p.compensation,
      rawDeadlineText: p.deadline,
    });

    const nextAvailabilityStatus: OpportunityAvailabilityStatus =
      st.proposalKind === 'closure_detected_proposal'
        ? 'closed_window'
        : isValidIsoCalendarDate(p.deadline)
          ? p.deadlineExactAt
            ? 'exact_official_closing_timestamp'
            : 'official_fixed_deadline'
          : p.deadlineType === 'Rolling applications'
            ? 'explicit_rolling'
            : 'open_deadline_unspecified';

    const nextEnrichmentStatus: 'complete' | 'incomplete_title_summary_only' =
      st.enrichmentStatus ||
      p.enrichmentStatus ||
      (!p.summary ||
      p.summary.length < 40 ||
      /complete detail fetch pending|title\/summary only/i.test(p.summary)
        ? 'incomplete_title_summary_only'
        : 'complete');

    const prevRelCategory =
      st.audienceRelevance?.audienceRelevance || st.audienceRelevance?.category || null;
    const changedFields: string[] = [];

    if (canonOrg !== p.organization || p.canonicalOrganization !== canonOrg) {
      changedFields.push('organization');
      employerAliasesFixedCount += 1;
    }
    if (prevRelCategory !== analysis.audienceRelevance) {
      changedFields.push('audienceRelevance');
      reclassifiedCount += 1;
    }
    if (p.availabilityStatus !== nextAvailabilityStatus) {
      changedFields.push('availabilityStatus');
    }
    if (st.enrichmentStatus !== nextEnrichmentStatus || p.enrichmentStatus !== nextEnrichmentStatus) {
      changedFields.push('enrichmentStatus');
    }
    if (
      p.experienceRequirementStatus !== analysis.experienceRequirementStatus ||
      p.maxExperienceMonths !== analysis.maxExperienceMonths ||
      p.minExperienceMonths !== analysis.minExperienceMonths
    ) {
      changedFields.push('experienceRequirement');
    }

    let nextMaterialChanges = st.materialChanges || [];
    let shouldSupersedeAsNoisy = false;
    if (st.proposalKind === 'material_change_proposal' && st.targetOpportunityId) {
      const targetOpp = oppsById.get(st.targetOpportunityId);
      if (targetOpp) {
        const normalizedProposedPayload = {
          ...p,
          organization: canonOrg,
          canonicalOrganization: canonOrg,
          availabilityStatus: nextAvailabilityStatus,
          enrichmentStatus: nextEnrichmentStatus,
          minExperienceMonths: analysis.minExperienceMonths,
          maxExperienceMonths: analysis.maxExperienceMonths,
          experienceRequirementStatus: analysis.experienceRequirementStatus,
        };
        const recomputedDiffs = detectMaterialProposalChanges(targetOpp, normalizedProposedPayload);
        if (recomputedDiffs.length === 0 && options.supersedeNoisyMaterialChanges) {
          shouldSupersedeAsNoisy = true;
          nextMaterialChanges = [];
          changedFields.push('materialChanges');
        } else if (recomputedDiffs.length !== st.materialChanges.length) {
          nextMaterialChanges = recomputedDiffs;
          changedFields.push('materialChanges');
        }
      }
    }

    const updatedDoc: DurableIngestionStagingItem = {
      ...st,
      status: shouldSupersedeAsNoisy ? 'superseded' : 'pending_review',
      enrichmentStatus: nextEnrichmentStatus,
      materialChanges: nextMaterialChanges,
      proposedOpportunity: {
        ...p,
        organization: canonOrg,
        canonicalOrganization: canonOrg,
        availabilityStatus: nextAvailabilityStatus,
        enrichmentStatus: nextEnrichmentStatus,
        minExperienceMonths: analysis.minExperienceMonths,
        maxExperienceMonths: analysis.maxExperienceMonths,
        experienceRequirementStatus: analysis.experienceRequirementStatus,
        eligibleDegrees:
          analysis.eligibleDegrees.length > 0 ? analysis.eligibleDegrees : p.eligibleDegrees,
        eligibleBatches:
          analysis.eligibleBatches.length > 0 ? analysis.eligibleBatches : p.eligibleBatches,
      },
      audienceRelevance: {
        category: analysis.audienceCategory,
        audienceRelevance: analysis.audienceRelevance,
        relevanceConfidence: mapAtsRelevanceConfidenceToScore(
          analysis.relevanceConfidence,
          analysis.audienceRelevance
        ),
        eligibleForStudentStaging: analysis.eligibleForStudentStaging,
        geographicStatus: analysis.geographicStatus,
        roleDomain: analysis.roleDomain,
        employmentType: analysis.employmentType,
        internshipTypeAndDuration: analysis.internshipTypeAndDuration,
        explicitlyAcceptsFreshers: analysis.explicitlyAcceptsFreshers,
        availabilityVerificationStatus: analysis.availabilityVerificationStatus,
        eligibilityVerificationStatus: analysis.eligibilityVerificationStatus,
        eligibilityEvidenceExcerpts: analysis.eligibilityEvidenceExcerpts,
        reasons: analysis.audienceReasons,
      },
      ...(shouldSupersedeAsNoisy
        ? {
            reviewedByUid: actor.uid,
            reviewedByEmail: actor.email,
            reviewedAt: nowIso,
            reviewDecisionReason:
              'Superseded by C02.03B.01 normalized material-change diff audit (no substantive field drift).',
          }
        : {}),
      updatedAt: changedFields.length > 0 ? nowIso : st.updatedAt,
    };

    if (changedFields.length > 0) {
      if (shouldSupersedeAsNoisy) {
        supersededNoisyChgCount += 1;
      } else {
        normalizedOrWouldNormalizeCount += 1;
      }
      if (mode === 'apply' && db) {
        const sanitized = JSON.parse(JSON.stringify(updatedDoc));
        await db.collection(FIRESTORE_INGESTION_STAGING_COLLECTION).doc(st.id).set(sanitized);
      }
    }

    updatedStagingItems.push(updatedDoc);

    const previewEval = buildBulkReviewReport({
      pendingOpportunities: [],
      pendingStagingItems: updatedDoc.status === 'pending_review' ? [updatedDoc] : [],
      publishedOpportunities,
      referenceNowIso: nowIso,
    });

    reconciliationItems.push({
      stagingId: st.id,
      proposalKind: st.proposalKind,
      targetOpportunityId: st.targetOpportunityId,
      title: p.title,
      previousOrganization: p.organization,
      canonicalOrganization: canonOrg,
      previousCategory: prevRelCategory,
      recomputedRelevanceCategory: analysis.audienceRelevance,
      recomputedConfidence: mapAtsRelevanceConfidenceToScore(
        analysis.relevanceConfidence,
        analysis.audienceRelevance
      ),
      enrichmentStatus: nextEnrichmentStatus,
      availabilityStatus: nextAvailabilityStatus,
      materialChangesRemainingCount: nextMaterialChanges.length,
      action:
        changedFields.length === 0
          ? 'no_changes'
          : shouldSupersedeAsNoisy
            ? mode === 'apply'
              ? 'marked_unchanged_superseded'
              : 'would_mark_unchanged_superseded'
            : mode === 'apply'
              ? 'normalized_metadata'
              : 'would_normalize_metadata',
      changedFields,
      reviewStatusAfterReconciliation:
        previewEval.items[0]?.reviewStatus || 'material_change_requires_review',
    });
  }

  let auditEventId: string | null = null;
  if (mode === 'apply' && db && (normalizedOrWouldNormalizeCount > 0 || supersededNoisyChgCount > 0)) {
    auditEventId = `aud-${randomUUID()}`;
    await db.collection('adminAuditLogs').doc(auditEventId).set({
      id: auditEventId,
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorRole: actor.adminRole,
      action: 'staging_quality_reconciled',
      targetEntityType: 'ingestion_staging_batch',
      targetEntityId: `staging_batch_${stagingItems.length}`,
      targetLabel: `Reconciled ${stagingItems.length} staged items (${normalizedOrWouldNormalizeCount} normalized, ${supersededNoisyChgCount} superseded)`,
      previousState: 'raw_staged_items',
      newState: 'normalized_staged_items_pending_review',
      reason:
        cleanText(options.reason || '') ||
        `Non-destructive C02.03B.01 staging quality reconciliation: ${employerAliasesFixedCount} employer aliases canonicalized, ${reclassifiedCount} relevance classifications updated.`,
      timestamp: nowIso,
    });
  }

  const refreshedReport = buildBulkReviewReport({
    pendingOpportunities,
    pendingStagingItems: updatedStagingItems.filter((s) => s.status === 'pending_review'),
    publishedOpportunities,
    referenceNowIso: nowIso,
  });

  return {
    mode,
    destructiveDeletesPermitted: false,
    autoPublishedCount: 0,
    totalStagingEvaluated: stagingItems.length,
    normalizedOrWouldNormalizeCount,
    supersededNoisyChgCount,
    employerAliasesFixedCount,
    reclassifiedCount,
    readyForApprovalCount: refreshedReport.readyForApprovalCount,
    holdCount: refreshedReport.holdNeedsVerificationCount,
    materialChangeReviewCount: refreshedReport.countsByStatus.material_change_requires_review,
    duplicateCount: refreshedReport.countsByStatus.duplicate,
    closedCount: refreshedReport.countsByStatus.closed_or_expired,
    auditEventId,
    items: reconciliationItems,
    refreshedReport,
  };
}


