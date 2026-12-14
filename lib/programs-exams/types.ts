/**
 * EligibleIQ Authoritative Program & Examination Domain Models (D06.04)
 *
 * Shared client-safe types, domain truthfulness guardrails, explicit cycle validation,
 * and mapping converters bridging Admin Program & Exam Management with the public
 * Program Directory, Student Exam Passport, Career Pathways, and Exam-to-Career Hub.
 *
 * Truthfulness invariants:
 * - Never equate TCS iON NQT with direct TCS company recruitment or guaranteed offers.
 * - Never describe Google Summer of Code (GSoC) as Google employment.
 * - Never equate an examination qualification with guaranteed selection.
 * - Never infer future application cycle dates from historical windows.
 */

import { CAREER_HUBS, type CareerHubId } from '@/lib/discovery/career-hubs';
import type {
  ProgramCondition,
  ProgramEligibilityInfo,
  ProgramHistoricalGuidance,
  ProgramOutcomeClassification,
  ProgramQualificationRelation,
  ProgramSourceProvenance,
  RecurringProgram,
} from '@/lib/discovery/program-directory';
import type { ExamPresetMeta } from '@/lib/passport/exam-passport';

export type ProgramExamLifecycleStatus =
  | 'draft'
  | 'pending_review'
  | 'published'
  | 'archived';

export type ProgramExamVerificationStatus =
  | 'officially_verified'
  | 'verified_third_party'
  | 'needs_review'
  | 'unverified';

export type ExamDefinitionCategory = 'nqt' | 'gate' | 'research' | 'entrance';
export type ExamDefinitionAccent = 'indigo' | 'amber' | 'cobalt' | 'plum';

export const PROGRAM_EXAM_LIFECYCLE_LABELS: Record<ProgramExamLifecycleStatus, string> = {
  draft: 'Draft',
  pending_review: 'Pending Review',
  published: 'Published',
  archived: 'Archived',
};

export const PROGRAM_EXAM_VERIFICATION_LABELS: Record<ProgramExamVerificationStatus, string> = {
  officially_verified: 'Officially Verified',
  verified_third_party: 'Verified Third-Party',
  needs_review: 'Needs Review',
  unverified: 'Unverified',
};

export const EXAM_CATEGORY_LABELS: Record<ExamDefinitionCategory, string> = {
  nqt: 'Employability & NQT',
  gate: 'Engineering & PSU (GATE)',
  research: 'Research & Fellowships',
  entrance: 'National Entrance',
};

export interface ProgramApplicationCycle {
  id: string;
  cycleLabel: string;
  openingDate: string;
  deadline: string;
  assessmentDate?: string;
  applicationUrl: string;
  verificationStatus: ProgramExamVerificationStatus;
  evidenceNote: string;
  notes?: string;
  recordedAt: string;
  recordedBy?: string;
}

export interface ProgramExamRevisionEntry {
  version: number;
  timestamp: string;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  summary: string;
  previousLifecycle?: ProgramExamLifecycleStatus;
  newLifecycle?: ProgramExamLifecycleStatus;
  reason?: string;
}

export interface AuthoritativeProgramRecord {
  id: string;
  slug: string;
  name: string;
  organization: string;
  url: string;
  hub: CareerHubId;
  categoryLabel: string;
  formatNote: string;
  overview: string;
  aliases: string[];
  preparation: string[];
  stepDetails: Array<{ label: string; detail: string }>;
  resources: Array<{ label: string; url: string; note: string }>;
  cycles: ProgramApplicationCycle[];
  supportingEvidence: string;
  programCondition?: ProgramCondition;
  outcomeClassification?: ProgramOutcomeClassification;
  geography?: 'India' | 'International' | 'Global / Remote';
  eligibilityInfo?: ProgramEligibilityInfo;
  qualificationRelationship?: ProgramQualificationRelation;
  possibleOutcomes?: string[];
  historicalGuidance?: ProgramHistoricalGuidance;
  sourceProvenance?: ProgramSourceProvenance;
  lifecycleStatus: ProgramExamLifecycleStatus;
  verificationStatus: ProgramExamVerificationStatus;
  verifiedBy?: string;
  verifiedAt?: string;
  revisionCount: number;
  revisions: ProgramExamRevisionEntry[];
  canonicalBaselineSlug?: string;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExamOpportunityMapping {
  id: string;
  label: string;
  careerHubId: CareerHubId;
  opportunityIds: string[];
  requiredPapers: string[];
  qualificationSummary: string;
  minScoreNote?: string;
  noGuaranteeNotice: string;
}

export interface AuthoritativeExamDefinition {
  id: string;
  slug: string;
  officialName: string;
  shortTitle: string;
  aliases: string[];
  conductingBody: string;
  officialWebsiteUrl: string;
  category: ExamDefinitionCategory;
  accent: ExamDefinitionAccent;
  badge: string;
  subtitle: string;
  papers: string[];
  paperPlaceholder: string;
  acceptedScores: string;
  scorePlaceholder: string;
  qualificationYears: string[];
  validityPeriod: string;
  validityPlaceholder: string;
  disclaimer: string;
  supportingEvidence: string;
  explicitMappings: ExamOpportunityMapping[];
  lifecycleStatus: ProgramExamLifecycleStatus;
  verificationStatus: ProgramExamVerificationStatus;
  verifiedBy?: string;
  verifiedAt?: string;
  revisionCount: number;
  revisions: ProgramExamRevisionEntry[];
  canonicalExamKey?: string;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface PublicRecurringProgram extends RecurringProgram {
  authoritativeId?: string;
  supportingEvidence?: string;
  verifiedAt?: string;
  explicitCycles?: ProgramApplicationCycle[];
}

export interface PublicExamDefinition {
  id: string;
  slug: string;
  officialName: string;
  shortTitle: string;
  aliases: string[];
  conductingBody: string;
  officialWebsiteUrl: string;
  category: ExamDefinitionCategory;
  accent: ExamDefinitionAccent;
  badge: string;
  subtitle: string;
  papers: string[];
  paperPlaceholder: string;
  acceptedScores: string;
  scorePlaceholder: string;
  qualificationYears: string[];
  validityPeriod: string;
  validityPlaceholder: string;
  disclaimer: string;
  explicitMappings: ExamOpportunityMapping[];
  verifiedAt?: string;
}

export interface ProgramUpsertInput {
  id?: string;
  slug?: string;
  name: string;
  organization: string;
  url: string;
  hub: CareerHubId;
  categoryLabel: string;
  formatNote: string;
  overview: string;
  aliases: string[];
  preparation: string[];
  stepDetails: Array<{ label: string; detail: string }>;
  resources: Array<{ label: string; url: string; note: string }>;
  cycles: ProgramApplicationCycle[];
  supportingEvidence: string;
  programCondition?: ProgramCondition;
  outcomeClassification?: ProgramOutcomeClassification;
  geography?: 'India' | 'International' | 'Global / Remote';
  eligibilityInfo?: ProgramEligibilityInfo;
  qualificationRelationship?: ProgramQualificationRelation;
  possibleOutcomes?: string[];
  historicalGuidance?: ProgramHistoricalGuidance;
  sourceProvenance?: ProgramSourceProvenance;
  verificationStatus: ProgramExamVerificationStatus;
  lifecycleStatus?: ProgramExamLifecycleStatus;
  canonicalBaselineSlug?: string;
  changeReason?: string;
}

export interface ExamDefinitionUpsertInput {
  id?: string;
  slug?: string;
  officialName: string;
  shortTitle: string;
  aliases: string[];
  conductingBody: string;
  officialWebsiteUrl: string;
  category: ExamDefinitionCategory;
  accent: ExamDefinitionAccent;
  badge: string;
  subtitle: string;
  papers: string[];
  paperPlaceholder?: string;
  acceptedScores: string;
  scorePlaceholder?: string;
  qualificationYears: string[];
  validityPeriod: string;
  validityPlaceholder?: string;
  disclaimer: string;
  supportingEvidence: string;
  explicitMappings: ExamOpportunityMapping[];
  verificationStatus: ProgramExamVerificationStatus;
  lifecycleStatus?: ProgramExamLifecycleStatus;
  canonicalExamKey?: string;
  changeReason?: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

const VALID_CAREER_HUB_IDS: ReadonlySet<string> = new Set(Object.keys(CAREER_HUBS));

const VALID_EXAM_CATEGORIES: ReadonlySet<ExamDefinitionCategory> = new Set([
  'nqt',
  'gate',
  'research',
  'entrance',
]);

const VALID_EXAM_ACCENTS: ReadonlySet<ExamDefinitionAccent> = new Set([
  'indigo',
  'amber',
  'cobalt',
  'plum',
]);

export function normalizeSlug(raw: string, fallbackPrefix = 'item'): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || `${fallbackPrefix}-${Date.now().toString(36)}`;
}

export function validateSafeHttpsUrl(rawUrl: string): {
  valid: boolean;
  normalizedUrl?: string;
  error?: string;
} {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Official HTTPS URL is required.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Enter a valid full URL starting with https://.' };
  }
  if (parsed.protocol !== 'https:') {
    return { valid: false, error: 'Only official HTTPS URLs are permitted.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    host === 'metadata.google.internal'
  ) {
    return { valid: false, error: 'Internal or loopback hostnames are not permitted.' };
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (
      a === 127 ||
      a === 10 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 192 && b === 168) ||
      (a === 172 && b >= 16 && b <= 31)
    ) {
      return { valid: false, error: 'Private or link-local IP addresses are blocked.' };
    }
  }
  return { valid: true, normalizedUrl: parsed.toString() };
}

export function validateExplicitIsoDate(raw: string): boolean {
  const trimmed = (raw || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  const [y, m, d] = trimmed.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function isVerifiedForPublication(status: ProgramExamVerificationStatus): boolean {
  return status === 'officially_verified' || status === 'verified_third_party';
}

/**
 * Enforces strict domain truthfulness rules for recurring programs:
 * - GSoC must never be described as Google employment or a Google internship.
 * - TCS iON NQT must never be described as guaranteed TCS recruitment.
 * - No program may claim guaranteed selection or assured placement.
 */
export function checkProgramMisrepresentationGuardrails(
  input: Pick<
    ProgramUpsertInput,
    'slug' | 'name' | 'organization' | 'formatNote' | 'overview' | 'outcomeClassification'
  >
): string | null {
  const combined = `${input.name} ${input.formatNote} ${input.overview}`.toLowerCase();
  const slugAndName = `${input.slug || ''} ${input.name} ${input.organization}`.toLowerCase();

  if (/\b(gsoc|google summer of code)\b/.test(slugAndName)) {
    const misrepresentsEmployment =
      /\b(google employment|employed by google|google full-?time job|google internship|official google employee)\b/.test(
        combined
      ) && !/\b(not google employment|not a google internship|not an internship|not employment)\b/.test(combined);
    if (misrepresentsEmployment) {
      return 'Domain guardrail: Google Summer of Code (GSoC) is an open-source mentorship program and must never be presented as Google employment or a Google internship.';
    }
  }

  if (
    /\bforage\b/.test(slugAndName) ||
    input.outcomeClassification === 'virtual_simulation_practice'
  ) {
    const misrepresentsSimulation =
      /\b(paid job|paid employment|guaranteed job|supervised internship|real internship|full-?time job offer)\b/.test(
        combined
      ) &&
      !/\b(not employment|not a job|not an internship|practice simulation|unpaid practice)\b/.test(
        combined
      );
    if (misrepresentsSimulation) {
      return 'Domain guardrail: Virtual job simulations (such as Forage) are practice learning experiences and must never be presented as employment or supervised internships.';
    }
  }

  if (/\b(tcs\s*ion\s*nqt|tcs-ion-nqt)\b/.test(slugAndName)) {
    const conflatesTcsHiring =
      /\b(guaranteed tcs job|direct tcs employment|direct tcs recruitment|assured tcs offer|automatic tcs hiring)\b/.test(
        combined
      );
    if (conflatesTcsHiring) {
      return 'Domain guardrail: TCS iON NQT is an independent assessment scorecard and must never be conflated with direct TCS company recruitment or guaranteed offers.';
    }
  }

  if (
    /\b(guaranteed selection|guaranteed job|assured placement|100%\s*placement|automatic selection)\b/.test(
      combined
    )
  ) {
    return 'Domain guardrail: Program descriptions must never promise guaranteed selection, assured placement, or automatic hiring.';
  }

  return null;
}

/**
 * Enforces strict domain truthfulness rules for examination definitions & mappings:
 * - TCS iON NQT must remain explicitly separated from direct TCS NQT company drives.
 * - No exam definition or mapping may equate an exam score with guaranteed selection.
 */
export function checkExamMisrepresentationGuardrails(
  input: Pick<
    ExamDefinitionUpsertInput,
    'officialName' | 'shortTitle' | 'subtitle' | 'disclaimer' | 'explicitMappings'
  >
): string | null {
  const combined = `${input.officialName} ${input.shortTitle} ${input.subtitle} ${input.disclaimer}`.toLowerCase();
  const examIdentity = `${input.officialName} ${input.shortTitle}`.toLowerCase();

  if (/\btcs\s*ion\s*nqt\b/.test(examIdentity)) {
    const conflates =
      /\b(guaranteed tcs|direct tcs recruitment|direct tcs hiring drive|tcs job guarantee)\b/.test(
        combined
      ) && !/\b(separate|not direct tcs|not a direct tcs|independent|does not guarantee)\b/.test(combined);
    if (conflates) {
      return 'Domain guardrail: TCS iON NQT must never be conflated with direct TCS company hiring drives or guaranteed TCS offers.';
    }
  }

  if (
    /\b(guaranteed selection|guarantees selection|guaranteed shortlist|assured job|automatic selection|guaranteed offer)\b/.test(
      combined
    ) &&
    !/\b(does not guarantee|never guarantees|no guarantee|not a guarantee)\b/.test(combined)
  ) {
    return 'Domain guardrail: Examination definitions must never equate an exam qualification with guaranteed selection.';
  }

  for (let i = 0; i < (input.explicitMappings || []).length; i++) {
    const mapping = input.explicitMappings[i];
    const mappingText = `${mapping.label} ${mapping.qualificationSummary} ${mapping.minScoreNote || ''}`.toLowerCase();
    if (
      /\b(guaranteed selection|guaranteed shortlist|assured offer|automatic hiring)\b/.test(
        mappingText
      )
    ) {
      return `Domain guardrail: Mapping #${i + 1} ("${mapping.label}") must never imply guaranteed selection.`;
    }
  }

  return null;
}

export function validateProgramInput(
  input: ProgramUpsertInput,
  options: { requirePublicationReadiness?: boolean } = {}
): ValidationResult {
  const errors: Record<string, string> = {};

  if (!input.name || input.name.trim().length < 2) {
    errors.name = 'Program name must be at least 2 characters.';
  }
  if (!input.organization || input.organization.trim().length < 2) {
    errors.organization = 'Official organization name is required.';
  }

  const urlCheck = validateSafeHttpsUrl(input.url);
  if (!urlCheck.valid) {
    errors.url = urlCheck.error || 'Valid official HTTPS URL is required.';
  }

  if (!VALID_CAREER_HUB_IDS.has(input.hub)) {
    errors.hub = 'Select a valid Career Hub.';
  }

  if (!input.categoryLabel || input.categoryLabel.trim().length < 2) {
    errors.categoryLabel = 'Category label is required.';
  }

  if (!input.formatNote || input.formatNote.trim().length < 10) {
    errors.formatNote = 'Provide a clear format note (at least 10 characters).';
  }

  if (!input.overview || input.overview.trim().length < 20) {
    errors.overview = 'Provide a truthful overview (at least 20 characters).';
  }

  const guardrailError = checkProgramMisrepresentationGuardrails(input);
  if (guardrailError) {
    errors.guardrail = guardrailError;
  }

  // Validate official resources
  for (let i = 0; i < (input.resources || []).length; i++) {
    const res = input.resources[i];
    if (!res.label || !res.label.trim()) {
      errors[`resource_${i}_label`] = `Resource #${i + 1} needs a clear label.`;
    }
    const resUrl = validateSafeHttpsUrl(res.url);
    if (!resUrl.valid) {
      errors[`resource_${i}_url`] = `Resource #${i + 1}: ${resUrl.error}`;
    }
  }

  // Validate explicitly recorded application cycles (never inferred)
  const seenCycleLabels = new Set<string>();
  for (let i = 0; i < (input.cycles || []).length; i++) {
    const cycle = input.cycles[i];
    const prefix = `cycle_${i}`;
    if (!cycle.cycleLabel || cycle.cycleLabel.trim().length < 3) {
      errors[`${prefix}_label`] = `Cycle #${i + 1} requires an explicit cycle label (e.g. "2026 Cohort").`;
    } else {
      const norm = cycle.cycleLabel.trim().toLowerCase();
      if (seenCycleLabels.has(norm)) {
        errors[`${prefix}_label`] = `Duplicate cycle label "${cycle.cycleLabel}". Each cycle must be distinct.`;
      }
      seenCycleLabels.add(norm);
    }

    if (!validateExplicitIsoDate(cycle.openingDate)) {
      errors[`${prefix}_openingDate`] = `Cycle #${i + 1} requires an explicit opening date (YYYY-MM-DD). Never infer dates.`;
    }
    if (!validateExplicitIsoDate(cycle.deadline)) {
      errors[`${prefix}_deadline`] = `Cycle #${i + 1} requires an explicit deadline (YYYY-MM-DD). Never infer dates.`;
    }
    if (
      validateExplicitIsoDate(cycle.openingDate) &&
      validateExplicitIsoDate(cycle.deadline) &&
      cycle.openingDate > cycle.deadline
    ) {
      errors[`${prefix}_deadline`] = `Cycle #${i + 1} deadline must be on or after the opening date.`;
    }
    if (cycle.assessmentDate && cycle.assessmentDate.trim()) {
      if (!validateExplicitIsoDate(cycle.assessmentDate)) {
        errors[`${prefix}_assessmentDate`] = `Cycle #${i + 1} assessment date must be YYYY-MM-DD when provided.`;
      } else if (
        validateExplicitIsoDate(cycle.openingDate) &&
        cycle.assessmentDate < cycle.openingDate
      ) {
        errors[`${prefix}_assessmentDate`] = `Cycle #${i + 1} assessment date cannot precede the opening date.`;
      }
    }
    const cycleUrlCheck = validateSafeHttpsUrl(cycle.applicationUrl);
    if (!cycleUrlCheck.valid) {
      errors[`${prefix}_applicationUrl`] = `Cycle #${i + 1}: ${cycleUrlCheck.error}`;
    }
    if (
      isVerifiedForPublication(cycle.verificationStatus) &&
      (!cycle.evidenceNote || cycle.evidenceNote.trim().length < 8)
    ) {
      errors[`${prefix}_evidenceNote`] = `Cycle #${i + 1} marked verified requires supporting evidence citing the official announcement.`;
    }
  }

  if (options.requirePublicationReadiness) {
    if (!isVerifiedForPublication(input.verificationStatus)) {
      errors.verificationStatus =
        'Verification status must be Officially Verified or Verified Third-Party before publication.';
    }
    if (!input.supportingEvidence || input.supportingEvidence.trim().length < 10) {
      errors.supportingEvidence =
        'Supporting verification evidence (official announcement URL or citation) is required before publishing.';
    }
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateExamDefinitionInput(
  input: ExamDefinitionUpsertInput,
  options: { requirePublicationReadiness?: boolean } = {}
): ValidationResult {
  const errors: Record<string, string> = {};

  if (!input.officialName || input.officialName.trim().length < 2) {
    errors.officialName = 'Official examination name is required.';
  }
  if (!input.shortTitle || input.shortTitle.trim().length < 2) {
    errors.shortTitle = 'Short display title is required.';
  }
  if (!input.conductingBody || input.conductingBody.trim().length < 2) {
    errors.conductingBody = 'Official conducting body is required.';
  }
  const urlCheck = validateSafeHttpsUrl(input.officialWebsiteUrl);
  if (!urlCheck.valid) {
    errors.officialWebsiteUrl = urlCheck.error || 'Official HTTPS website URL is required.';
  }
  if (!VALID_EXAM_CATEGORIES.has(input.category)) {
    errors.category = 'Select a valid examination category.';
  }
  if (!VALID_EXAM_ACCENTS.has(input.accent)) {
    errors.accent = 'Select a valid visual accent.';
  }
  if (!input.subtitle || input.subtitle.trim().length < 10) {
    errors.subtitle = 'Provide a concise, truthful subtitle (at least 10 characters).';
  }
  if (!input.acceptedScores || input.acceptedScores.trim().length < 4) {
    errors.acceptedScores = 'Describe the official accepted score format.';
  }
  if (!input.validityPeriod || input.validityPeriod.trim().length < 3) {
    errors.validityPeriod = 'Specify the official validity period or state "Per official notice".';
  }
  if (!input.disclaimer || input.disclaimer.trim().length < 15) {
    errors.disclaimer =
      'Provide a truthful disclaimer clarifying that exam qualification does not guarantee selection.';
  }

  // Validate qualification years (4-digit realistic years only)
  for (const yr of input.qualificationYears || []) {
    const cleaned = yr.trim();
    if (!/^(19|20)\d{2}$/.test(cleaned)) {
      errors.qualificationYears = `Invalid qualification year "${yr}". Use 4-digit years (e.g. 2025, 2026).`;
      break;
    }
  }

  const guardrailError = checkExamMisrepresentationGuardrails(input);
  if (guardrailError) {
    errors.guardrail = guardrailError;
  }

  // Validate explicit exam-to-opportunity mappings
  for (let i = 0; i < (input.explicitMappings || []).length; i++) {
    const m = input.explicitMappings[i];
    const prefix = `mapping_${i}`;
    if (!m.label || m.label.trim().length < 3) {
      errors[`${prefix}_label`] = `Mapping #${i + 1} needs a clear pathway label.`;
    }
    if (!VALID_CAREER_HUB_IDS.has(m.careerHubId)) {
      errors[`${prefix}_careerHubId`] = `Mapping #${i + 1} must reference a valid Career Hub.`;
    }
    if (!m.qualificationSummary || m.qualificationSummary.trim().length < 10) {
      errors[`${prefix}_qualificationSummary`] = `Mapping #${i + 1} requires a factual qualification note.`;
    }
    if (!m.noGuaranteeNotice || m.noGuaranteeNotice.trim().length < 10) {
      errors[`${prefix}_noGuaranteeNotice`] = `Mapping #${i + 1} must state clearly that qualification does not guarantee selection.`;
    }
  }

  if (options.requirePublicationReadiness) {
    if (!isVerifiedForPublication(input.verificationStatus)) {
      errors.verificationStatus =
        'Verification status must be Officially Verified or Verified Third-Party before publication.';
    }
    if (!input.supportingEvidence || input.supportingEvidence.trim().length < 10) {
      errors.supportingEvidence =
        'Supporting verification evidence (official brochure or website citation) is required before publishing.';
    }
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

/**
 * Sanitizes an authoritative published program record for public program directory rendering.
 * Only exposes verified application cycles whose dates were explicitly recorded.
 */
export function toPublicRecurringProgram(
  record: AuthoritativeProgramRecord
): PublicRecurringProgram {
  const verifiedExplicitCycles = (record.cycles || []).filter(
    (c) =>
      isVerifiedForPublication(c.verificationStatus) &&
      validateExplicitIsoDate(c.openingDate) &&
      validateExplicitIsoDate(c.deadline) &&
      validateSafeHttpsUrl(c.applicationUrl).valid
  );

  return {
    slug: record.slug,
    name: record.name,
    organization: record.organization,
    url: record.url,
    hub: record.hub,
    categoryLabel: record.categoryLabel,
    formatNote: record.formatNote,
    overview: record.overview,
    aliases: [...(record.aliases || [])],
    preparation: [...(record.preparation || [])],
    stepDetails: (record.stepDetails || []).map((s) => ({ ...s })),
    resources: (record.resources || []).map((r) => ({ ...r })),
    ...(record.programCondition ? { programCondition: record.programCondition } : {}),
    ...(record.outcomeClassification
      ? { outcomeClassification: record.outcomeClassification }
      : {}),
    ...(record.geography ? { geography: record.geography } : {}),
    ...(record.eligibilityInfo ? { eligibilityInfo: record.eligibilityInfo } : {}),
    ...(record.qualificationRelationship
      ? { qualificationRelationship: record.qualificationRelationship }
      : {}),
    ...(record.possibleOutcomes?.length ? { possibleOutcomes: [...record.possibleOutcomes] } : {}),
    ...(record.historicalGuidance ? { historicalGuidance: record.historicalGuidance } : {}),
    ...(record.sourceProvenance ? { sourceProvenance: record.sourceProvenance } : {}),
    authoritativeId: record.id,
    supportingEvidence: record.supportingEvidence,
    verifiedAt: record.verifiedAt,
    explicitCycles: verifiedExplicitCycles,
  };
}

/**
 * Sanitizes an authoritative published examination definition for public student surfaces
 * (Exam Passport, Exam-to-Career Hub, Career Pathways).
 */
export function toPublicExamDefinition(
  record: AuthoritativeExamDefinition
): PublicExamDefinition {
  return {
    id: record.id,
    slug: record.slug,
    officialName: record.officialName,
    shortTitle: record.shortTitle,
    aliases: [...(record.aliases || [])],
    conductingBody: record.conductingBody,
    officialWebsiteUrl: record.officialWebsiteUrl,
    category: record.category,
    accent: record.accent,
    badge: record.badge,
    subtitle: record.subtitle,
    papers: [...(record.papers || [])],
    paperPlaceholder:
      record.paperPlaceholder ||
      (record.papers.length > 0 ? `e.g., ${record.papers.slice(0, 3).join(', ')}` : 'Paper or subject'),
    acceptedScores: record.acceptedScores,
    scorePlaceholder: record.scorePlaceholder || record.acceptedScores,
    qualificationYears: [...(record.qualificationYears || [])],
    validityPeriod: record.validityPeriod,
    validityPlaceholder: record.validityPlaceholder || record.validityPeriod,
    disclaimer: record.disclaimer,
    explicitMappings: (record.explicitMappings || []).map((m) => ({
      ...m,
      opportunityIds: [...(m.opportunityIds || [])],
      requiredPapers: [...(m.requiredPapers || [])],
    })),
    verifiedAt: record.verifiedAt,
  };
}

/**
 * Converts a PublicExamDefinition into the ExamPresetMeta format expected by ExamPassportCards
 * and Exam Passport helpers without breaking existing static presets.
 */
export function toExamPresetMeta(exam: PublicExamDefinition): ExamPresetMeta {
  return {
    exam: exam.officialName,
    shortTitle: exam.shortTitle,
    badge: exam.badge || EXAM_CATEGORY_LABELS[exam.category],
    subtitle: exam.subtitle,
    accent: exam.accent,
    category: exam.category,
    paperLabel: exam.category === 'gate' ? 'Paper Code / Subject' : 'Variant / Subject Paper',
    paperPlaceholder: exam.paperPlaceholder,
    scoreLabel: 'Score / Rank / Percentile',
    scorePlaceholder: exam.scorePlaceholder,
    yearPlaceholder:
      exam.qualificationYears && exam.qualificationYears.length > 0
        ? `e.g., ${exam.qualificationYears[exam.qualificationYears.length - 1]}`
        : 'e.g., 2026',
    validityLabel: 'Score Validity',
    validityPlaceholder: exam.validityPlaceholder,
    disclaimer: exam.disclaimer,
  };
}

/**
 * Converts a canonical baseline RecurringProgram into an editable upsert input
 * when an admin chooses to adopt and manage it in Firestore.
 */
export function canonicalProgramToDraftInput(program: RecurringProgram): ProgramUpsertInput {
  return {
    id: `prog-${program.slug}`,
    slug: program.slug,
    name: program.name,
    organization: program.organization,
    url: program.url,
    hub: program.hub,
    categoryLabel: program.categoryLabel,
    formatNote: program.formatNote,
    overview: program.overview,
    aliases: [...program.aliases],
    preparation: [...program.preparation],
    stepDetails: program.stepDetails.map((s) => ({ ...s })),
    resources: program.resources.map((r) => ({ ...r })),
    ...(program.programCondition ? { programCondition: program.programCondition } : {}),
    ...(program.outcomeClassification
      ? { outcomeClassification: program.outcomeClassification }
      : {}),
    ...(program.geography ? { geography: program.geography } : {}),
    ...(program.eligibilityInfo
      ? {
          eligibilityInfo: {
            stages: [...program.eligibilityInfo.stages],
            stageLabels: [...program.eligibilityInfo.stageLabels],
            degrees: [...program.eligibilityInfo.degrees],
            summary: program.eligibilityInfo.summary,
            ...(program.eligibilityInfo.note ? { note: program.eligibilityInfo.note } : {}),
          },
        }
      : {}),
    ...(program.qualificationRelationship
      ? { qualificationRelationship: { ...program.qualificationRelationship } }
      : {}),
    ...(program.possibleOutcomes?.length
      ? { possibleOutcomes: [...program.possibleOutcomes] }
      : {}),
    ...(program.historicalGuidance
      ? { historicalGuidance: { ...program.historicalGuidance } }
      : {}),
    ...(program.sourceProvenance ? { sourceProvenance: { ...program.sourceProvenance } } : {}),
    cycles: [],
    supportingEvidence:
      program.sourceProvenance?.evidenceSummary || `Official portal verified: ${program.url}`,
    verificationStatus: 'officially_verified',
    lifecycleStatus: 'draft',
    canonicalBaselineSlug: program.slug,
  };
}

/**
 * Converts a canonical baseline ExamPresetMeta into an editable upsert input
 * when an admin chooses to adopt and manage it in Firestore.
 */
export function canonicalExamToDraftInput(preset: ExamPresetMeta): ExamDefinitionUpsertInput {
  const slug = normalizeSlug(preset.exam, 'exam');
  const officialUrlMap: Record<string, string> = {
    'tcs-ion-nqt': 'https://www.tcsion.com/hub/national-qualifier-test/',
    gate: 'https://gate2026.iitg.ac.in/',
    'ugc-net': 'https://ugcnet.nta.ac.in/',
    'csir-net': 'https://csirnet.nta.ac.in/',
    cat: 'https://iimcat.ac.in/',
    'jee-advanced': 'https://jeeadv.ac.in/',
    'tcs-nqt': 'https://www.tcs.com/careers/india',
  };
  const conductingBodyMap: Record<string, string> = {
    'tcs-ion-nqt': 'TCS iON',
    gate: 'IISc & Participating IITs',
    'ugc-net': 'National Testing Agency (NTA) / UGC',
    'csir-net': 'NTA / CSIR-HRDG',
    cat: 'Indian Institutes of Management (IIMs)',
    'jee-advanced': 'Organizing IIT (JAB)',
    'tcs-nqt': 'Tata Consultancy Services (TCS)',
  };

  return {
    id: `exam-${slug}`,
    slug,
    officialName: preset.exam,
    shortTitle: preset.shortTitle,
    aliases: preset.shortTitle !== preset.exam ? [preset.shortTitle] : [],
    conductingBody: conductingBodyMap[slug] || 'Official Conducting Authority',
    officialWebsiteUrl: officialUrlMap[slug] || 'https://www.education.gov.in/',
    category: preset.category,
    accent: preset.accent,
    badge: preset.badge,
    subtitle: preset.subtitle,
    papers: [],
    paperPlaceholder: preset.paperPlaceholder,
    acceptedScores: preset.scorePlaceholder,
    scorePlaceholder: preset.scorePlaceholder,
    qualificationYears: [],
    validityPeriod: preset.validityPlaceholder,
    validityPlaceholder: preset.validityPlaceholder,
    disclaimer: preset.disclaimer,
    supportingEvidence: `Official exam portal: ${officialUrlMap[slug] || 'https://www.education.gov.in/'}`,
    explicitMappings: [],
    verificationStatus: 'officially_verified',
    lifecycleStatus: 'draft',
    canonicalExamKey: preset.exam.trim().toLowerCase(),
  };
}

// =============================================================================
// Client-safe Library Filtering, Sorting & Summary Utilities
// =============================================================================

export interface ProgramLibraryFilters {
  query: string;
  hub: CareerHubId | 'all';
  lifecycle: ProgramExamLifecycleStatus | 'all';
  sort: 'updated_desc' | 'name_asc' | 'cycles_desc';
}

export function filterAndSortPrograms(
  programs: AuthoritativeProgramRecord[],
  filters: ProgramLibraryFilters
): AuthoritativeProgramRecord[] {
  const q = filters.query.trim().toLowerCase();
  const matched = programs.filter((prog) => {
    if (filters.hub !== 'all' && prog.hub !== filters.hub) return false;
    if (filters.lifecycle !== 'all' && prog.lifecycleStatus !== filters.lifecycle) return false;
    if (!q) return true;
    const haystack = [
      prog.name,
      prog.slug,
      prog.organization,
      prog.categoryLabel,
      prog.overview,
      ...(prog.aliases || []),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });

  return [...matched].sort((a, b) => {
    if (filters.sort === 'name_asc') return a.name.localeCompare(b.name);
    if (filters.sort === 'cycles_desc') {
      const diff = (b.cycles?.length || 0) - (a.cycles?.length || 0);
      if (diff !== 0) return diff;
      return a.name.localeCompare(b.name);
    }
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });
}

export interface ExamLibraryFilters {
  query: string;
  category: ExamDefinitionCategory | 'all';
  lifecycle: ProgramExamLifecycleStatus | 'all';
  sort: 'updated_desc' | 'name_asc' | 'mappings_desc';
}

export function filterAndSortExams(
  exams: AuthoritativeExamDefinition[],
  filters: ExamLibraryFilters
): AuthoritativeExamDefinition[] {
  const q = filters.query.trim().toLowerCase();
  const matched = exams.filter((exam) => {
    if (filters.category !== 'all' && exam.category !== filters.category) return false;
    if (filters.lifecycle !== 'all' && exam.lifecycleStatus !== filters.lifecycle) return false;
    if (!q) return true;
    const haystack = [
      exam.officialName,
      exam.shortTitle,
      exam.conductingBody,
      exam.subtitle,
      ...(exam.aliases || []),
      ...(exam.papers || []),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });

  return [...matched].sort((a, b) => {
    if (filters.sort === 'name_asc') return a.officialName.localeCompare(b.officialName);
    if (filters.sort === 'mappings_desc') {
      const diff = (b.explicitMappings?.length || 0) - (a.explicitMappings?.length || 0);
      if (diff !== 0) return diff;
      return a.officialName.localeCompare(b.officialName);
    }
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });
}

export interface ProgramExamStudioSummary {
  totalPrograms: number;
  publishedPrograms: number;
  recordedCycles: number;
  totalExams: number;
  publishedExams: number;
  explicitMappings: number;
  pendingReviewCount: number;
}

export function summarizeProgramExamStudio(
  programs: AuthoritativeProgramRecord[],
  exams: AuthoritativeExamDefinition[]
): ProgramExamStudioSummary {
  let publishedPrograms = 0;
  let recordedCycles = 0;
  let pendingReviewCount = 0;

  for (const p of programs) {
    if (p.lifecycleStatus === 'published') publishedPrograms++;
    if (p.lifecycleStatus === 'pending_review') pendingReviewCount++;
    recordedCycles += (p.cycles || []).length;
  }

  let publishedExams = 0;
  let explicitMappings = 0;

  for (const e of exams) {
    if (e.lifecycleStatus === 'published') publishedExams++;
    if (e.lifecycleStatus === 'pending_review') pendingReviewCount++;
    explicitMappings += (e.explicitMappings || []).length;
  }

  return {
    totalPrograms: programs.length,
    publishedPrograms,
    recordedCycles,
    totalExams: exams.length,
    publishedExams,
    explicitMappings,
    pendingReviewCount,
  };
}
