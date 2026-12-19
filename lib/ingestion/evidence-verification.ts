/** Pure evidence assessment. No network, persistence, or publication side effects.
 * Inputs must be assembled by a trusted server adapter, never accepted from clients.
 */
export type EvidenceResult = 'passed' | 'failed' | 'unknown' | 'conflict' | 'not_applicable' | 'unavailable';
export type CriterionId = 'identity' | 'source' | 'application_url' | 'availability' | 'deadline' | 'eligibility' | 'summary' | 'compensation' | 'duplicate' | 'metadata';
export interface EvidenceFinding {
  result: EvidenceResult;
  reason: string;
  evidenceRefs: readonly string[];
}
export interface AvailabilityObservation {
  sourceId: string;
  externalId: string;
  observedAt: string;
  evidenceRef: string;
  state: 'open' | 'closed' | 'upcoming' | 'unknown' | 'unavailable';
  /** Bounded server-generated explanation for an inconclusive live attempt. */
  diagnostic?: string;
}
export interface VerificationInput {
  sourceId: string;
  externalId: string;
  revision: string;
  sourceApproved: boolean;
  nowMs: number;
  maxAgeMs: number;
  observation?: AvailabilityObservation;
  findings: Partial<Record<Exclude<CriterionId, 'availability'>, EvidenceFinding>>;
  /** Only server category policy may designate optional criteria. */
  optionalCriteria?: readonly ('compensation' | 'deadline')[];
}
const criteria: readonly CriterionId[] = ['identity','source','application_url','availability','deadline','eligibility','summary','compensation','duplicate','metadata'];
const unknown = (reason: string): EvidenceFinding => ({result:'unknown', reason, evidenceRefs:[]});
export function assessEvidence(input: VerificationInput) {
  const o = input.observation;
  const observedMs = o ? Date.parse(o.observedAt) : NaN;
  const matching = Boolean(o && input.sourceId && input.externalId && o.sourceId === input.sourceId && o.externalId === input.externalId && o.evidenceRef.trim());
  const fresh = matching && Number.isFinite(input.nowMs) && Number.isFinite(input.maxAgeMs) && input.maxAgeMs > 0 && Number.isFinite(observedMs) && observedMs <= input.nowMs && input.nowMs - observedMs <= input.maxAgeMs;
  let availability = unknown(!input.sourceApproved ? 'Source governance blocks live availability verification' : 'No fresh exact-vacancy observation');
  if (o && matching && fresh && input.sourceApproved) {
    const diagnostic = o.state === 'unavailable' || o.state === 'unknown'
      ? buildBoundedExcerpt(o.diagnostic, 320) : '';
    availability = {result: o.state === 'open' ? 'passed' : o.state === 'closed' || o.state === 'upcoming' ? 'failed' : o.state === 'unavailable' ? 'unavailable' : 'unknown', reason: 'Observed availability: ' + o.state + (diagnostic ? ` (${diagnostic})` : ''), evidenceRefs:[o.evidenceRef]};
  }
  const checks = criteria.map(id => {
    const mandatory = !(id === 'deadline' || id === 'compensation') || !input.optionalCriteria?.includes(id);
    let finding = id === 'availability' ? availability : input.findings[id] ?? unknown('No supporting assessment');
    // Fail closed, but preserve the trusted server's actionable governance reasons.
    if (id === 'source' && !input.sourceApproved) {
      const denied = input.findings.source;
      finding = { result: 'failed', reason: denied && denied.result !== 'passed' && denied.reason.trim()
        ? denied.reason : 'Source not approved', evidenceRefs: denied?.evidenceRefs ?? [] };
    }
    if (finding.result === 'passed' && !finding.evidenceRefs.some(ref => ref.trim())) finding = unknown('Pass requires evidence reference');
    if (finding.result === 'not_applicable' && (mandatory || !finding.reason.trim())) finding = unknown('Criterion cannot be waived');
    return {id, mandatory, ...finding};
  });
  const blocked = checks.some(c => c.result === 'failed' || c.result === 'conflict');
  const ready = Boolean(input.revision.trim()) && !blocked && checks.every(c => c.result === 'passed' || (!c.mandatory && c.result === 'not_applicable'));
  return {schemaVersion:1 as const, revision:input.revision, checks, readiness: blocked ? 'blocked' as const : ready ? 'ready_for_human_review' as const : 'needs_evidence' as const, observationFresh:Boolean(fresh && input.sourceApproved && o && (o.state === 'open' || o.state === 'closed' || o.state === 'upcoming')), requiresHumanApproval:true as const};
}

export const EVIDENCE_VERIFICATION_SCHEMA_VERSION = 1 as const;
export const DEFAULT_EVIDENCE_FRESHNESS_HOURS = 24;
export const DEFAULT_EVIDENCE_MAX_AGE_MS = DEFAULT_EVIDENCE_FRESHNESS_HOURS * 60 * 60 * 1000;
export const VERIFICATION_CRITERIA_ORDER: readonly CriterionId[] = criteria;

export const VERIFICATION_CRITERION_LABELS: Record<
  CriterionId,
  { label: string; description: string }
> = {
  identity: {
    label: 'Exact vacancy identity',
    description: 'Employer ownership, stable title, and exact source or ATS posting identifier.',
  },
  source: {
    label: 'Source authority & permission',
    description: 'Approved source registry record with verified ownership and allowed domain.',
  },
  application_url: {
    label: 'Safe official / application URL',
    description: 'Valid public HTTP(S) direct notice or apply link without generic homepage redirect.',
  },
  availability: {
    label: 'Current application availability',
    description: 'Fresh exact-vacancy observation confirming applications are currently open.',
  },
  deadline: {
    label: 'Deadline & timezone validity',
    description: 'Confirmed future IST closing date, explicit rolling, or valid category-optional unspecified.',
  },
  eligibility: {
    label: 'Supported eligibility & experience',
    description: 'Degrees, batches, stages, and experience match source text without unsupported additions.',
  },
  summary: {
    label: 'Enrichment & notice completeness',
    description: 'Full description and role details extracted cleanly rather than title-only stubs.',
  },
  compensation: {
    label: 'Compensation honesty',
    description: 'Disclosed compensation classified accurately without marking omitted pay as unpaid.',
  },
  duplicate: {
    label: 'Duplicate & merge safety',
    description: 'No unresolved cross-source duplicate conflict blocking canonical creation.',
  },
  metadata: {
    label: 'Category, hash & metadata integrity',
    description: 'Valid category taxonomy, provenance hash integrity, and no unsafe payload issues.',
  },
};

export type VerificationReadiness = 'ready_for_human_review' | 'needs_evidence' | 'blocked';
export type AssessmentFreshnessStatus = 'fresh' | 'stale' | 'not_verified' | 'captured_only';

export interface EvidenceExcerptEntry {
  criterionId: CriterionId;
  evidenceRef: string;
  excerpt: string;
}

export interface VerificationCheckDetail {
  id: CriterionId;
  label: string;
  mandatory: boolean;
  result: EvidenceResult;
  reason: string;
  evidenceRefs: string[];
  excerpts?: string[];
}

export interface CategoryMetadataPolicy {
  category: string;
  optionalCriteria: ('compensation' | 'deadline')[];
  isNonEmploymentTrack: boolean;
  requiresProgramCycleDisclosure: boolean;
  policyNotes: string[];
}

export interface MaterialEligibilityAuditResult {
  hasUnsupportedRestriction: boolean;
  addedDegrees: string[];
  addedStages: string[];
  addedBatches: number[];
  addedExperienceRestriction: boolean;
  conflictReasons: string[];
}

export interface AssessmentFreshnessEvaluation {
  status: AssessmentFreshnessStatus;
  observationFresh: boolean;
  reassessRecommended: boolean;
  reasons: string[];
  expiresAt: string | null;
}

export interface PersistedVerificationAssessment {
  id: string;
  schemaVersion: number;
  version: number;
  targetKind: 'staging_item' | 'opportunity';
  targetId: string;
  sourceId: string;
  externalId: string;
  canonicalUrl: string;
  inputRevision: string;
  contentHashSha256: string;
  evidenceCapturedAt: string | null;
  verifiedAt: string | null;
  assessedAt: string;
  verificationMode: 'offline_cached' | 'live_revalidated';
  observationFresh: boolean;
  freshnessStatus: AssessmentFreshnessStatus;
  maxAgeHours: number;
  expiresAt: string | null;
  readiness: VerificationReadiness;
  requiresHumanApproval: true;
  checks: VerificationCheckDetail[];
  missingEvidence: string[];
  blockingConflicts: string[];
  evidenceRefs: string[];
  supportingExcerpts: EvidenceExcerptEntry[];
  optionalCriteriaApplied: ('compensation' | 'deadline')[];
  categoryPolicyNotes: string[];
  assessmentSummary: string;
  reassessRecommended: boolean;
  reassessReasons: string[];
  assessedByUid: string;
  assessedByEmail: string;
}

export function buildBoundedExcerpt(
  rawText: string | null | undefined,
  maxLength = 220
): string {
  if (!rawText || typeof rawText !== 'string') return '';
  const collapsed = rawText
    .replace(/<[^>]+>/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!collapsed) return '';
  if (collapsed.length <= maxLength) return collapsed;
  return `${collapsed.slice(0, Math.max(20, maxLength - 3)).trimEnd()}...`;
}

export function getCategoryMetadataPolicy(
  category: string,
  options?: {
    hasExplicitUnspecifiedOpenPolicy?: boolean;
    hasUndisclosedCompensation?: boolean;
    title?: string;
  }
): CategoryMetadataPolicy {
  const normalizedCat = (category || '').trim();
  const policyNotes: string[] = [];
  const optional = new Set<'compensation' | 'deadline'>();
  let isNonEmploymentTrack = false;
  let requiresProgramCycleDisclosure = false;

  if (normalizedCat === 'Virtual experiences') {
    isNonEmploymentTrack = true;
    optional.add('compensation');
    optional.add('deadline');
    policyNotes.push(
      'Virtual experiences are structured skill simulations and never constitute an employment or internship offer.'
    );
  } else if (normalizedCat === 'Open source' || normalizedCat === 'Student programs') {
    requiresProgramCycleDisclosure = true;
    optional.add('compensation');
    if (options?.hasExplicitUnspecifiedOpenPolicy) {
      optional.add('deadline');
    }
    policyNotes.push(
      'Program existence on an official portal does not confirm that current-cycle applications are open.'
    );
  } else if (
    normalizedCat === 'Scholarships' ||
    normalizedCat === 'Fellowships' ||
    normalizedCat === 'Government' ||
    normalizedCat === 'Exam-based recruitment'
  ) {
    requiresProgramCycleDisclosure = true;
    if (normalizedCat === 'Government' || normalizedCat === 'Exam-based recruitment') {
      if (options?.hasUndisclosedCompensation) {
        optional.add('compensation');
      }
    }
    policyNotes.push(
      'Scholarships, fellowships, and exam-based drives require explicit active-window evidence for the current cycle; historical cycle dates or portal homepages cannot pass.'
    );
  } else if (normalizedCat === 'Hackathons' || normalizedCat === 'Competitions') {
    if (options?.hasUndisclosedCompensation) {
      optional.add('compensation');
    }
  } else {
    // Jobs, Internships, Apprenticeships, Research
    if (options?.hasUndisclosedCompensation) {
      optional.add('compensation');
      policyNotes.push(
        'Employer omitted compensation range; treat compensation as undisclosed rather than Unpaid / Academic.'
      );
    }
    if (options?.hasExplicitUnspecifiedOpenPolicy) {
      optional.add('deadline');
      policyNotes.push(
        'Official employer ATS posting does not publish a fixed closing date; deadline may remain Unspecified while current availability is confirmed live.'
      );
    }
  }

  return {
    category: normalizedCat || 'Uncategorized',
    optionalCriteria: Array.from(optional),
    isNonEmploymentTrack,
    requiresProgramCycleDisclosure,
    policyNotes,
  };
}

/**
 * Audits material change proposals (and newly staged eligibility restrictions) so
 * added degree/stage/batch/experience filters that lack supporting mandatory text in
 * raw source evidence are flagged as conflicts and blocked from readiness.
 */
export function auditMaterialEligibilityProposal(params: {
  proposalKind: string;
  canonicalDegrees?: readonly string[];
  canonicalStages?: readonly string[];
  canonicalBatches?: readonly number[];
  canonicalMaxExperienceMonths?: number | null;
  proposedDegrees: readonly string[];
  proposedStages: readonly string[];
  proposedBatches: readonly number[];
  proposedMaxExperienceMonths: number | null;
  rawEvidenceText: string;
  extractedMandatoryDegrees?: readonly string[];
  extractedPreferredQualifications?: readonly string[];
}): MaterialEligibilityAuditResult {
  const isMaterialOrClosure =
    params.proposalKind === 'material_change_proposal' ||
    params.proposalKind === 'closure_detected_proposal';

  const canonicalDegSet = new Set(
    (params.canonicalDegrees || []).map((d) => d.trim().toLowerCase()).filter(Boolean)
  );
  const canonicalStageSet = new Set(
    (params.canonicalStages || []).map((s) => s.trim().toLowerCase()).filter(Boolean)
  );
  const canonicalBatchSet = new Set(params.canonicalBatches || []);
  const mandatoryDegSet = new Set(
    (params.extractedMandatoryDegrees || []).map((d) => d.trim().toLowerCase()).filter(Boolean)
  );
  const rawLower = (params.rawEvidenceText || '').toLowerCase();
  const preferredJoined = (params.extractedPreferredQualifications || []).join(' ').toLowerCase();

  const addedDegrees: string[] = [];
  const addedStages: string[] = [];
  const addedBatches: number[] = [];
  const conflictReasons: string[] = [];
  let addedExperienceRestriction = false;

  const isPreferredOnlyDegree = (degLabel: string): boolean => {
    const key = degLabel.trim().toLowerCase();
    if (mandatoryDegSet.has(key)) return false;
    if (key.includes('mba') || key.includes('pgdm')) return /\b(?:mba|pgdm|master\s+of\s+business)\b/i.test(preferredJoined);
    if (key.includes('b.tech') || key.includes('b.e')) return /\b(?:b\.?\s*tech\b|b\s*\.\s*e\b\.?|bachelor\s+of\s+(?:technology|engineering))\b/i.test(preferredJoined);
    return false;
  };
  const hasDegreeTextEvidence = (degLabel: string): boolean => {
    const key = degLabel.trim().toLowerCase();
    if (mandatoryDegSet.has(key)) return true;
    if (!rawLower || isPreferredOnlyDegree(degLabel)) return false;
    if (key.includes('b.tech') || key.includes('b.e')) {
      return /\b(?:b\.?\s*tech\b|b\s*\.\s*e\b\.?|bachelor\s+of\s+(?:technology|engineering)\b)/i.test(rawLower) &&
        !/\b(?:b\.?\s*tech\b|b\s*\.\s*e\b\.?).{0,40}\b(?:preferred|desirable|advantage|plus)\b/i.test(rawLower) &&
        !preferredJoined.includes('b.tech') &&
        !preferredJoined.includes('b.e');
    }
    if (key.includes('m.tech') || key.includes('mca')) {
      return /\b(?:m\.?\s*tech\b|m\s*\.\s*e\b\.?|mca\b|master\s+of\s+(?:technology|computer\s+applications)\b)/i.test(rawLower);
    }
    if (key.includes('mba')) {
      return /\b(?:mba|pgdm|master\s+of\s+business)\b/i.test(rawLower);
    }
    if (key.includes('b.sc') || key.includes('bca')) {
      return /\b(?:b\.?\s*sc|bca|bachelor\s+of\s+science)\b/i.test(rawLower);
    }
    if (key.includes('phd')) {
      return /\b(?:ph\.?\s*d|doctoral|doctorate)\b/i.test(rawLower);
    }
    return rawLower.includes(key);
  };

  for (const deg of params.proposedDegrees) {
    const norm = deg.trim().toLowerCase();
    const isNewRelToCanonical = isMaterialOrClosure && !canonicalDegSet.has(norm);
    const hasMandatorySupport = hasDegreeTextEvidence(deg);
    const unsupportedDegreeAlternative = !hasMandatorySupport &&
      /\bor\s+equivalent\s+work\s+experience\b/i.test(rawLower);
    if (isPreferredOnlyDegree(deg) || unsupportedDegreeAlternative ||
      (isNewRelToCanonical && !hasMandatorySupport) || (!isMaterialOrClosure && !hasMandatorySupport && norm === 'b.tech / b.e.' && rawLower.length > 0)) {
      addedDegrees.push(deg);
      conflictReasons.push(
        isNewRelToCanonical
          ? `Proposed degree restriction "${deg}" is absent from the canonical opportunity and unsupported by mandatory source evidence.`
          : `Proposed degree restriction "${deg}" is not substantiated as mandatory by the raw source text.`
      );
    }
  }

  for (const stage of params.proposedStages) {
    const norm = stage.trim().toLowerCase();
    const isNewRelToCanonical = isMaterialOrClosure && !canonicalStageSet.has(norm);
    if (norm === 'recent graduate' &&
      /\bobtained\s+by\s+(?:(?:summer|winter|spring|fall|autumn)\s+)?20\d{2}\b/i.test(rawLower) &&
      /\bor\s+equivalent\s+work\s+experience\b/i.test(rawLower) &&
      !/\brecent\s+graduates?\s+(?:only|required)\b/i.test(rawLower)) {
      addedStages.push(stage);
      conflictReasons.push('Proposed academic stage "Recent Graduate" excludes candidates who can complete their degree by the stated cutoff or qualify with equivalent work experience.');
    } else if (isNewRelToCanonical && rawLower.length > 0) {
      const stageEvidenceRe =
        norm === 'first year'
          ? /\b(1st\s*year|first\s*year|freshman)\b/i
          : norm === 'second year'
            ? /\b(2nd\s*year|second\s*year|sophomore)\b/i
            : norm === 'third year'
              ? /\b(3rd\s*year|third\s*year|pre-final|penultimate)\b/i
              : norm === 'final year'
                ? /\b(4th\s*year|final\s*year|graduating)\b/i
                : norm === 'recent graduate'
                  ? /\b(recent\s+grad|new\s+grad|fresher|passout)\b/i
                  : /\b(0-2\s*yr|0-3\s*yr|early\s+career)\b/i;
      if (!stageEvidenceRe.test(rawLower)) {
        addedStages.push(stage);
        conflictReasons.push(
          `Proposed academic stage "${stage}" introduces a canonical difference without matching source text evidence.`
        );
      }
    }
  }

  for (const batch of params.proposedBatches) {
    const isNewRelToCanonical = isMaterialOrClosure && !canonicalBatchSet.has(batch);
    const deadlineOnly = new RegExp(`\\b(?:obtained|completed|awarded)\\s+by\\s+(?:(?:summer|winter|spring|fall|autumn)\\s+)?${batch}\\b`, 'i').test(rawLower) &&
      !new RegExp(`\\b(?:class\\s+of|batch\\s+of|graduating(?:\\s+in)?)\\s+${batch}\\b|\\b${batch}\\s*(?:graduates?|batch|passouts?)\\b`, 'i').test(rawLower);
    if (deadlineOnly) {
      addedBatches.push(batch);
      conflictReasons.push(`Proposed graduation batch "${batch}" treats a degree completion deadline as an exclusive graduation cohort.`);
    } else if (isNewRelToCanonical && rawLower.length > 0 && !new RegExp(`\\b${batch}\\b`).test(rawLower)) {
      addedBatches.push(batch);
      conflictReasons.push(
        `Proposed graduation batch "${batch}" is absent from both the canonical listing and raw source text.`
      );
    }
  }

  if (
    isMaterialOrClosure &&
    params.canonicalMaxExperienceMonths === null &&
    params.proposedMaxExperienceMonths !== null &&
    rawLower.length > 0 &&
    !/\b(0|no\s+prior|fresher|month|year)\b/i.test(rawLower)
  ) {
    addedExperienceRestriction = true;
    conflictReasons.push(
      `Proposed maxExperienceMonths (${params.proposedMaxExperienceMonths}) adds an unverified experience limit missing from raw evidence.`
    );
  }

  return {
    hasUnsupportedRestriction: conflictReasons.length > 0,
    addedDegrees,
    addedStages,
    addedBatches,
    addedExperienceRestriction,
    conflictReasons,
  };
}

export function evaluateAssessmentFreshness(params: {
  assessedAt?: string | null;
  verifiedAt?: string | null;
  evidenceCapturedAt?: string | null;
  currentRevision?: string | null;
  assessedRevision?: string | null;
  currentContentHash?: string | null;
  assessedContentHash?: string | null;
  nowMs?: number;
  maxAgeMs?: number;
}): AssessmentFreshnessEvaluation {
  const nowMs = params.nowMs ?? Date.now();
  const maxAgeMs =
    params.maxAgeMs && params.maxAgeMs > 0 ? params.maxAgeMs : DEFAULT_EVIDENCE_MAX_AGE_MS;
  const reasons: string[] = [];

  const revChanged =
    Boolean(params.currentRevision && params.assessedRevision) &&
    params.currentRevision !== params.assessedRevision;
  const hashChanged =
    Boolean(params.currentContentHash && params.assessedContentHash) &&
    params.currentContentHash !== params.assessedContentHash;

  if (revChanged) reasons.push('Record revision changed since last assessment.');
  if (hashChanged) reasons.push('Source content hash changed since last assessment.');

  const verifiedMs = params.verifiedAt ? Date.parse(params.verifiedAt) : NaN;
  const capturedMs = params.evidenceCapturedAt ? Date.parse(params.evidenceCapturedAt) : NaN;

  if (!Number.isFinite(verifiedMs)) {
    const hasCaptured = Number.isFinite(capturedMs);
    if (!params.assessedAt) {
      reasons.push('No automated evidence assessment recorded yet.');
      return {
        status: 'not_verified',
        observationFresh: false,
        reassessRecommended: true,
        reasons,
        expiresAt: null,
      };
    }
    reasons.push(
      hasCaptured
        ? 'Offline assessment uses stored capture only; no live verification timestamp recorded.'
        : 'Verification observation timestamp is missing.'
    );
    return {
      status: hasCaptured ? 'captured_only' : 'not_verified',
      observationFresh: false,
      reassessRecommended: true,
      reasons,
      expiresAt: null,
    };
  }

  const ageMs = nowMs - verifiedMs;
  const observationFresh = ageMs >= 0 && ageMs <= maxAgeMs && !revChanged && !hashChanged;
  const expiresAt = new Date(verifiedMs + maxAgeMs).toISOString();

  if (ageMs < 0 || ageMs > maxAgeMs) {
    reasons.push('Live verification observation exceeded maximum freshness window.');
  }

  return {
    status: observationFresh ? 'fresh' : 'stale',
    observationFresh,
    reassessRecommended: !observationFresh || revChanged || hashChanged,
    reasons,
    expiresAt,
  };
}


/** Scope the mandatory publication gate to governed ATS job-board staging.
 * Recognize exact provider IDs as well as the current connector enum.
 */
export function requiresAtsPublicationEvidence(item: { connectorType: string; externalRecordId?: string | null }): boolean {
  return ['greenhouse_job_board', 'lever_job_board', 'ashby_job_board'].includes(item.connectorType) ||
    /^(greenhouse|lever|ashby):[^:]+:.+$/i.test(item.externalRecordId || '');
}
