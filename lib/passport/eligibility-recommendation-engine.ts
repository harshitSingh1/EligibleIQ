import {withListingTerms,experienceLabel} from './listing-terms';
import {ageAt} from '@/lib/passport/profile-preferences';
/**
 * MaukaLoop — Unified Hard Eligibility & Explainable Recommendation Engine (Prompt 24)
 *
 * Implements:
 * 1. Deterministic Hard Eligibility Engine (`eligible`, `potential_mismatch`, `more_information_needed`, `not_evaluated`)
 *    across 11 requirement dimensions with support for AND/OR composite rules, degree/branch synonyms,
 *    graduation year ranges, strict CGPA vs. percentage separation (no silent conversion without an explicit rule),
 *    backlog restrictions, age limits, experience caps/minimums, nationality restrictions, and mandatory vs. preferred rules.
 * 2. Explainable Requirement-by-Requirement Results (`Pass`, `Fail`, `Unknown`, `Not Applicable`) with student value,
 *    required value, importance (`mandatory` | `preferred`), and missing Passport field links.
 * 3. Two-Stage Relevance Ranking & Recommendation Grouping (`eligible_and_relevant`, `eligible_lower_relevance`,
 *    `more_information_needed`, `potential_mismatch`) where hard eligibility failures are NEVER overridden by relevance scores.
 * 4. Deterministic Recommendation & Mismatch Explanations (zero private Passport data sent to external LLMs).
 * 5. Version-Hashed Evaluation & Recommendation Cache with automatic invalidation when Passport or Opportunity fields change.
 */

import { evaluateDegreeRequirement, isAmbiguousDegreeLabel } from './degree-qualifications';
import {
  AcademicStage,
  ApplicationStage,
  EligibilityAssessment,
  OpportunityCategory,
  OpportunityRecord,
  PassportEligibilityState,
  StudentProfile,
  TrackedApplication,
  WorkMode,
  getDeadlineMetrics,
  resolveExperienceRequirement,
} from '@/lib/opportunities-data';
import {
  isOpportunityRollingDeadline,
  isOpportunityUnknownDeadline,
} from '@/lib/discovery/filters';

// =============================================================================
// SECTION 1: Canonical Types & Interfaces
// =============================================================================

export type CanonicalEligibilityOutcome =
  | 'eligible'
  | 'potential_mismatch'
  | 'more_information_needed'
  | 'not_evaluated';

export type RequirementEvaluationResultStatus =
  | 'Pass'
  | 'Fail'
  | 'Unknown'
  | 'Not Applicable';

export type RequirementImportance = 'mandatory' | 'preferred';

export type EligibilityFieldKey =
  | 'degree'
  | 'branch'
  | 'graduationYear'
  | 'academicStage'
  | 'academicScore'
  | 'backlogs'
  | 'age'
  | 'experienceMonths'
  | 'nationality'
  | 'skills'
  | 'qualifiedExams'
  | 'compositeRule'
  | 'ambiguousRequirement';

export type PassportSectionLinkId =
  | 'education'
  | 'skills'
  | 'goals'
  | 'preferences';

export interface ExplainableRequirementEvaluation {
  id: string;
  sourceGap?: boolean;
  requirement: string;
  importance: RequirementImportance;
  studentValue: string;
  requiredValue: string;
  result: RequirementEvaluationResultStatus;
  explanation: string;
  missingInformation: string | null;
  fieldKey?: EligibilityFieldKey;
  passportSectionId?: PassportSectionLinkId;
}

export interface MissingPassportInformationItem {
  fieldKey: EligibilityFieldKey;
  label: string;
  sectionId: PassportSectionLinkId;
  explanation: string;
}

export interface CompositeEligibilityCondition {
  field:
    | 'degree'
    | 'branch'
    | 'graduationYear'
    | 'academicStage'
    | 'skill'
    | 'exam'
    | 'minCgpa';
  allowedValues?: Array<string | number>;
  minValue?: number;
}

export interface CompositeEligibilityRuleGroup {
  id?: string;
  operator: 'AND' | 'OR';
  importance?: RequirementImportance;
  description: string;
  conditions: CompositeEligibilityCondition[];
}

export interface HardEligibilityEvaluationResult {
  outcome: CanonicalEligibilityOutcome;
  passportState: PassportEligibilityState;
  legacyStatus: EligibilityAssessment['status'];
  headlineReason: string;
  requirementEvaluations: ExplainableRequirementEvaluation[];
  mandatoryPassedCount: number;
  mandatoryFailedCount: number;
  mandatoryUnknownCount: number;
  preferredPassedCount: number;
  preferredTotalCount: number;
  missingInformation: MissingPassportInformationItem[];
  failedMandatoryRequirements: ExplainableRequirementEvaluation[];
  legacyReasons: EligibilityAssessment['reasons'];
  profileVersionHash: string;
  opportunityVersionHash: string;
  evaluatedAtIso: string;
}

// =============================================================================
// SECTION 2: Degree & Branch Normalization Helpers (Deterministic, Non-Inferential)
// =============================================================================

const BRANCH_SYNONYM_GROUPS: Record<string, string[]> = {
  cs_it: [
    'computer science',
    'cse',
    'cs',
    'information technology',
    'it',
    'software engineering',
    'artificial intelligence',
    'ai & ml',
    'ai/ml',
    'data science',
    'mathematics and computing',
    'mnc',
    'computer applications',
  ],
  ece_ee: [
    'electronics',
    'ece',
    'electronics and communication',
    'electrical',
    'eee',
    'ee',
    'electrical and electronics',
    'instrumentation',
    'vlsi',
    'telecommunication',
  ],
  mech_aero_civil: [
    'mechanical',
    'me',
    'aerospace',
    'aeronautical',
    'civil',
    'production',
    'automobile',
    'mechatronics',
  ],
  chem_bio_mat: [
    'chemical',
    'biotechnology',
    'biotech',
    'metallurgy',
    'materials science',
    'biosciences',
  ],
  basic_sciences: [
    'physics',
    'chemistry',
    'mathematics',
    'statistics',
    'earth sciences',
  ],
};

/**
 * Checks whether a student's degree string matches a required degree string.
 * Supports canonical Indian degree abbreviations (e.g., "B.Tech Computer Science" matches "B.Tech / B.E." or "B.Tech")
 * while strictly refusing to match unrelated qualifications (e.g., "B.Tech" never matches "M.Tech" or "PhD").
 */
export function doesStudentDegreeMatchRequirement(
  studentDegreeRaw: string,
  requiredDegreesRaw: string[]
): boolean {
  return evaluateDegreeRequirement(studentDegreeRaw, requiredDegreesRaw) === 'Pass';
}

/**
 * Checks whether a student's branch/discipline matches an opportunity's required branches.
 * Never infers branch eligibility when the opportunity requires an explicitly different discipline.
 */
export function doesStudentBranchMatchRequirement(
  studentBranchRaw: string,
  requiredBranchesRaw: string[]
): boolean {
  const sNorm = studentBranchRaw.trim().toLowerCase();
  if (!sNorm) return false;

  if (
    requiredBranchesRaw.some((b) =>
      /\b(all branches|all disciplines|open to all|any branch|all streams|any stream)\b/i.test(
        b
      )
    )
  ) {
    return true;
  }

  const getBranchGroups = (text: string): Set<string> => {
    const low = text.toLowerCase();
    const groups = new Set<string>();
    for (const [groupKey, keywords] of Object.entries(BRANCH_SYNONYM_GROUPS)) {
      for (const kw of keywords) {
        const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(low)) {
          groups.add(groupKey);
        }
      }
    }
    // Check umbrella STEM label
    if (/\b(all stem|stem|engineering & science)\b/i.test(low)) {
      groups.add('cs_it');
      groups.add('ece_ee');
      groups.add('mech_aero_civil');
      groups.add('chem_bio_mat');
      groups.add('basic_sciences');
    }
    return groups;
  };

  const studentGroups = getBranchGroups(sNorm);

  for (const reqBranch of requiredBranchesRaw) {
    const rNorm = reqBranch.trim().toLowerCase();
    if (!rNorm) continue;
    if (sNorm === rNorm) return true;

    // Direct token match (e.g. "Computer Science" in "B.Tech in Computer Science or IT")
    const reqGroups = getBranchGroups(rNorm);
    if (studentGroups.size > 0 && reqGroups.size > 0) {
      for (const sg of studentGroups) {
        if (reqGroups.has(sg)) return true;
      }
    } else if (sNorm.includes(rNorm) || rNorm.includes(sNorm)) {
      return true;
    }
  }

  return false;
}

/**
 * Extracts branch restrictions when explicitly stated inside degree strings
 * (e.g. "B.Tech in Computer Science or IT") or `opp.eligibleBranches`.
 */
export function extractExplicitBranchRequirements(
  opp: OpportunityRecord
): string[] {
  if (Array.isArray(opp.eligibleBranches) && opp.eligibleBranches.length > 0) {
    return opp.eligibleBranches;
  }

  const explicitFromDegrees: string[] = [];
  for (const deg of opp.eligibleDegrees || []) {
    const match = deg.match(/\bin\s+(.+)$/i);
    if (match && match[1]) {
      const parts = match[1]
        .split(/\s*(?:,|\/|\bor\b)\s*/i)
        .map((p) => p.trim())
        .filter(Boolean);
      explicitFromDegrees.push(...parts);
    }
  }
  return explicitFromDegrees;
}

// =============================================================================
// SECTION 3: Version Hashing & Evaluation Cache (Prompt 24 Sections 7 & 8)
// =============================================================================

/**
 * Computes a deterministic version hash of the student's eligibility-relevant
 * and recommendation-relevant Passport fields.
 * Never includes sensitive PII like email or display name.
 */
export function computeStudentProfileEligibilityVersion(
  profile: Partial<StudentProfile> | null | undefined
): string {
  if (!profile) return 'guest-empty-v1';
  const payload = JSON.stringify({
    educationStatus: profile.educationStatus || '',
    academicStage: profile.academicStage || '',
    degree: (profile.degree || '').trim().toLowerCase(),
    branch: (profile.branch || '').trim().toLowerCase(),
    graduationYear: profile.graduationYear || 0,
    academicScore: (profile.academicScore || '').trim(),
    academicScoreType: profile.academicScoreType || 'Not provided',
    activeBacklogsCount: profile.activeBacklogsCount ?? null,
    ageYears: (ageAt(profile.dateOfBirth) ?? profile.ageYears) ?? null,
    ageRangeEligibility: profile.ageRangeEligibility || 'Not provided',
    nationalityEligibility: profile.nationalityEligibility || 'Not provided',
    experienceMonths: Number.isFinite(profile.experienceMonths) ? profile.experienceMonths : null,
    nonTechnicalSkills: [...(profile.nonTechnicalSkills || [])].map(s=>s.toLowerCase()).sort(),
    skills: [...(profile.skills || [])].map((s) => s.toLowerCase()).sort(),
    programmingLanguages: [...(profile.programmingLanguages || [])]
      .map((s) => s.toLowerCase())
      .sort(),
    toolsAndTechnologies: [...(profile.toolsAndTechnologies || [])]
      .map((s) => s.toLowerCase())
      .sort(),
    skillsToLearn: [...(profile.skillsToLearn || [])]
      .map((s) => s.toLowerCase())
      .sort(),
    qualifiedExams: [...(profile.qualifiedExams || [])]
      .map((s) => s.toLowerCase())
      .sort(),
    examQualifications: [...(profile.examQualifications || [])]
      .map((e) => `${e.exam}|${e.paper || ''}|${e.score || ''}|${e.year || ''}|${e.validity || ''}`.toLowerCase())
      .sort(),
    interests: [...(profile.interests || [])].sort(),
    opportunityTypesOfInterest: [
      ...(profile.opportunityTypesOfInterest || []),
    ].sort(),
    preferredRoles: [...(profile.preferredRoles || [])].sort(),
    areasOfInterest: [...(profile.areasOfInterest || [])].sort(),
    preferredIndustries: [...(profile.preferredIndustries || [])].sort(),
    preferredLocations: [...(profile.preferredLocations || [])].sort(),
    preferredWorkModes: [...(profile.preferredWorkModes || [])].sort(),
    careerGoals: (profile.careerGoals || '').trim().toLowerCase(),
  });

  let hash = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `pver_${(hash >>> 0).toString(16)}`;
}

/**
 * Computes a deterministic version hash of an opportunity's eligibility and ranking fields.
 */
export function computeOpportunityEligibilityVersion(
  opp: OpportunityRecord
): string {
  const payload = JSON.stringify({
    id: opp.id,
    status: opp.status,
    lifecycleState: opp.lifecycleState || '',
    deadline: opp.deadline,
    deadlineType: opp.deadlineType,
    eligibleStages: opp.eligibleStages || [],
    eligibleDegrees: opp.eligibleDegrees || [],
    eligibleBranches: opp.eligibleBranches || [],
    eligibleBatches: opp.eligibleBatches || [],
    graduationYearRange: opp.graduationYearRange || null,
    experienceRequirementStatus:opp.experienceRequirementStatus,
    experiencePreferred:opp.experiencePreferred,
    internshipAlternative:opp.internshipAlternative,
    unknownEligibilityFields:opp.unknownEligibilityFields,
    minExperienceMonths: opp.minExperienceMonths ?? null,
    maxExperienceMonths: opp.maxExperienceMonths ?? null,
    minCgpa: opp.minCgpa ?? null,
    minPercentage: opp.minPercentage ?? null,
    scoreConversionRule: opp.scoreConversionRule ?? null,
    noActiveBacklogsRequired: opp.noActiveBacklogsRequired ?? null,
    maxAllowedBacklogs: opp.maxAllowedBacklogs ?? null,
    minAge: opp.minAge ?? null,
    maxAge: opp.maxAge ?? null,
    nationalityRestrictions: opp.nationalityRestrictions || [],
    requiredSkills: opp.requiredSkills || [],
    preferredSkills: opp.preferredSkills || [],
    skillsAreMandatory: opp.skillsAreMandatory ?? false,
    requiredExam: opp.requiredExam || 'None',
    compositeEligibilityRules: opp.compositeEligibilityRules || [],
    ambiguousEligibilityNote: opp.ambiguousEligibilityNote || null,
    revisionCount: opp.revisionCount ?? 0,
  });

  let hash = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `over_${(hash >>> 0).toString(16)}`;
}

interface CachedEvaluationEntry {
  profileVersionHash: string;
  opportunityVersionHash: string;
  evaluation: HardEligibilityEvaluationResult;
}

const evaluationMemoCache = new Map<string, CachedEvaluationEntry>();

export function clearEligibilityEvaluationCache(): void {
  evaluationMemoCache.clear();
}

export function getEligibilityEvaluationCacheStats(): {
  size: number;
  keys: string[];
} {
  return {
    size: evaluationMemoCache.size,
    keys: Array.from(evaluationMemoCache.keys()),
  };
}

// =============================================================================
// SECTION 4: Deterministic Hard Eligibility Engine (Prompt 24 Sections 2 & 3)
// =============================================================================

/**
 * Evaluates a single condition inside an AND/OR composite eligibility rule group.
 */
function evaluateSingleCompositeCondition(
  cond: CompositeEligibilityCondition,
  profile: StudentProfile
): { status: 'Pass' | 'Fail' | 'Unknown'; detail: string } {
  if (cond.field === 'degree') {
    if (!profile.degree || !profile.degree.trim()) {
      return { status: 'Unknown', detail: 'Degree is missing in Passport' };
    }
    const allowed = (cond.allowedValues || []).map(String);
    const status = evaluateDegreeRequirement(profile.degree, allowed);
    return {
      status,
      detail: status === 'Unknown'
        ? 'Confirm the exact qualification against the official source.'
        : status === 'Pass'
          ? `Degree (${profile.degree}) matches (${allowed.join(' / ')})`
          : `Degree (${profile.degree}) does not match (${allowed.join(' / ')})`,
    };
  }

  if (cond.field === 'branch') {
    if (!profile.branch || !profile.branch.trim()) {
      return { status: 'Unknown', detail: 'Branch is missing in Passport' };
    }
    const allowed = (cond.allowedValues || []).map(String);
    const matched = doesStudentBranchMatchRequirement(profile.branch, allowed);
    return {
      status: matched ? 'Pass' : 'Fail',
      detail: matched
        ? `Branch (${profile.branch}) matches (${allowed.join(' / ')})`
        : `Branch (${profile.branch}) does not match (${allowed.join(' / ')})`,
    };
  }

  if (cond.field === 'graduationYear') {
    if (!profile.graduationYear) {
      return { status: 'Unknown', detail: 'Graduation year is missing in Passport' };
    }
    const allowed = (cond.allowedValues || []).map(Number);
    const matched = allowed.includes(Number(profile.graduationYear));
    return {
      status: matched ? 'Pass' : 'Fail',
      detail: matched
        ? `Graduation year (${profile.graduationYear}) matches (${allowed.join(', ')})`
        : `Graduation year (${profile.graduationYear}) not in (${allowed.join(', ')})`,
    };
  }

  if (cond.field === 'academicStage') {
    if (!profile.academicStage) {
      return { status: 'Unknown', detail: 'Academic stage is missing in Passport' };
    }
    const allowed = (cond.allowedValues || []).map(String);
    const matched = allowed.includes(profile.academicStage);
    return {
      status: matched ? 'Pass' : 'Fail',
      detail: matched
        ? `Academic stage (${profile.academicStage}) matches`
        : `Academic stage (${profile.academicStage}) not in (${allowed.join(', ')})`,
    };
  }

  if (cond.field === 'skill') {
    const allUserSkills = [
      ...(profile.skills || []),
      ...(profile.nonTechnicalSkills || []),
      ...(profile.programmingLanguages || []),
      ...(profile.toolsAndTechnologies || []),
    ];
    if (allUserSkills.length === 0) {
      return { status: 'Unknown', detail: 'Skills are missing in Passport' };
    }
    const allowed = (cond.allowedValues || []).map((s) => String(s).toLowerCase());
    const matched = allUserSkills.some((us) => allowed.includes(us.toLowerCase()));
    return {
      status: matched ? 'Pass' : 'Fail',
      detail: matched
        ? `Has required skill from (${(cond.allowedValues || []).join(' / ')})`
        : `Missing skill from (${(cond.allowedValues || []).join(' / ')})`,
    };
  }

  if (cond.field === 'exam') {
    const exams = profile.qualifiedExams || [];
    const allowed = (cond.allowedValues || []).map((s) => String(s).toLowerCase());
    const matched = exams.some((ex) => allowed.includes(ex.toLowerCase()));
    return {
      status: matched ? 'Pass' : 'Unknown',
      detail: matched
        ? `Qualified in (${(cond.allowedValues || []).join(' / ')})`
        : `Confirm qualification in (${(cond.allowedValues || []).join(' / ')})`,
    };
  }

  if (cond.field === 'minCgpa') {
    const rawScore = (profile.academicScore || '').trim().replace(/%/g, '');
    const num = rawScore ? Number(rawScore) : NaN;
    if (!rawScore || Number.isNaN(num)) {
      return { status: 'Unknown', detail: 'CGPA is missing in Passport' };
    }
    if (profile.academicScoreType === 'Percentage (%)' || num > 10) {
      return {
        status: 'Unknown',
        detail: 'Score recorded as Percentage; CGPA conversion rule not specified',
      };
    }
    const minVal = cond.minValue ?? 0;
    return {
      status: num >= minVal ? 'Pass' : 'Fail',
      detail:
        num >= minVal
          ? `CGPA (${num}) meets minimum ${minVal}`
          : `CGPA (${num}) is below minimum ${minVal}`,
    };
  }

  return { status: 'Unknown', detail: 'Condition could not be evaluated' };
}

/**
 * Evaluates an opportunity against a student's Passport deterministically (Prompt 24 Sections 2 & 3).
 *
 * Non-negotiable guarantees:
 * - Unknown information is NEVER classified as a failure (`Fail`).
 * - A missing CGPA in the Passport NEVER makes a student ineligible or `more_information_needed`
 *   when the opportunity has no CGPA requirement (`Not Applicable`).
 * - Never converts CGPA to percentage or vice versa without an explicitly documented `scoreConversionRule`.
 * - Never infers eligibility from skills, degree, or graduation year when the opportunity requires
 *   an explicitly different qualification.
 * - Caches evaluation keyed by `(uid, opp.id)` and automatically invalidates when either version hash changes.
 */
export function evaluateHardOpportunityEligibility(
  opp: OpportunityRecord,
  profile: StudentProfile,
  options?: { bypassCache?: boolean }
): HardEligibilityEvaluationResult {
  opp=withListingTerms(opp);
  const profileVersionHash = computeStudentProfileEligibilityVersion(profile);
  const opportunityVersionHash = computeOpportunityEligibilityVersion(opp);
  const cacheKey = `${profile.uid || 'guest'}::${opp.id}`;

  if (!options?.bypassCache) {
    const cached = evaluationMemoCache.get(cacheKey);
    if (
      cached &&
      cached.profileVersionHash === profileVersionHash &&
      cached.opportunityVersionHash === opportunityVersionHash
    ) {
      return cached.evaluation;
    }
  }

  const evaluations: ExplainableRequirementEvaluation[] = [];
  const missingInformation: MissingPassportInformationItem[] = [];
  const addMissingInfo = (item: MissingPassportInformationItem) => {
    if (!missingInformation.some((m) => m.fieldKey === item.fieldKey)) {
      missingInformation.push(item);
    }
  };

  const hasStructuredStages =
    Array.isArray(opp.eligibleStages) && opp.eligibleStages.length > 0;
  const hasStructuredBatches =
    (Array.isArray(opp.eligibleBatches) && opp.eligibleBatches.length > 0) ||
    Boolean(
      opp.graduationYearRange &&
        (opp.graduationYearRange.minYear || opp.graduationYearRange.maxYear)
    );
  const hasStructuredDegrees =
    Array.isArray(opp.eligibleDegrees) && opp.eligibleDegrees.length > 0;
  const explicitBranches = extractExplicitBranchRequirements(opp);
  const hasStructuredBranches = explicitBranches.length > 0;
  const hasStructuredSkills =
    Array.isArray(opp.requiredSkills) && opp.requiredSkills.length > 0;
  const hasStructuredExam = Boolean(
    opp.requiredExam && opp.requiredExam !== 'None'
  );
  const hasStructuredScore =
    typeof opp.minCgpa === 'number' || typeof opp.minPercentage === 'number';
  const hasStructuredBacklogs =
    opp.noActiveBacklogsRequired === true ||
    typeof opp.maxAllowedBacklogs === 'number';
  const hasStructuredAge =
    typeof opp.minAge === 'number' || typeof opp.maxAge === 'number';
  const hasStructuredNationality =
    Array.isArray(opp.nationalityRestrictions) &&
    opp.nationalityRestrictions.length > 0;
  const hasCompositeRules =
    Array.isArray(opp.compositeEligibilityRules) &&
    opp.compositeEligibilityRules.length > 0;

  const resolvedExperience = resolveExperienceRequirement(opp);
  const unknownFieldsSet = new Set(
    (opp.unknownEligibilityFields || []).map((f) => f.trim().toLowerCase())
  );

  const hasAnyStructuredOpportunityRule =
    hasStructuredStages ||
    hasStructuredBatches ||
    hasStructuredDegrees ||
    hasStructuredBranches ||
    hasStructuredSkills ||
    hasStructuredExam ||
    hasStructuredScore ||
    hasStructuredBacklogs ||
    hasStructuredAge ||
    hasStructuredNationality ||
    hasCompositeRules ||
    resolvedExperience.kind !== 'unknown';

  const hasNoCorePassportData =
    !profile.academicStage &&
    (!profile.degree || !profile.degree.trim()) &&
    !profile.graduationYear;

  // Outcome 4: `not_evaluated` when there is insufficient data on the profile or the opportunity has no structured criteria
  if (hasNoCorePassportData || !hasAnyStructuredOpportunityRule) {
    const notEvaluatedResult: HardEligibilityEvaluationResult = {
      outcome: 'not_evaluated',
      passportState: 'Not evaluated',
      legacyStatus: 'Potential match / Needs confirmation',
      headlineReason: hasNoCorePassportData
        ? 'Complete your Eligibility Passport to evaluate requirements.'
        : 'Check the official eligibility rules before applying.',
      requirementEvaluations: [
        {
          id: 'eval-not-evaluated',
          requirement: 'Official Eligibility Rules',
          importance: 'mandatory',
          studentValue: hasNoCorePassportData
            ? 'Core education profile not yet provided'
            : `${profile.degree || 'Unspecified'} · ${profile.graduationYear || 'Unspecified'}`,
          requiredValue: hasAnyStructuredOpportunityRule
            ? 'Structured opportunity criteria'
            : 'No structured eligibility criteria extracted from source',
          result: 'Unknown',
          explanation: hasNoCorePassportData
            ? 'Complete your Education section in the Eligibility Passport to evaluate this opportunity.'
            : 'Insufficient structured requirements in source summary; check the official notification before applying.',
          missingInformation: hasNoCorePassportData
            ? 'Degree, academic year, and graduation year'
            : null,
          fieldKey: hasNoCorePassportData ? 'degree' : undefined,
          passportSectionId: hasNoCorePassportData ? 'education' : undefined,
        },
      ],
      mandatoryPassedCount: 0,
      mandatoryFailedCount: 0,
      mandatoryUnknownCount: 1,
      preferredPassedCount: 0,
      preferredTotalCount: 0,
      missingInformation: hasNoCorePassportData
        ? [
            {
              fieldKey: 'degree',
              label: 'Degree & Graduation Year',
              sectionId: 'education',
              explanation:
                'Add your degree, current academic stage, and graduation year in your Eligibility Passport.',
            },
          ]
        : [],
      failedMandatoryRequirements: [],
      legacyReasons: [
        {
          criterion: 'Official Eligibility Rules',
          passed: 'confirm',
          explanation: hasNoCorePassportData
            ? 'Complete your Education section in the Eligibility Passport to evaluate this opportunity.'
            : 'Check the official eligibility rules before applying.',
        },
      ],
      profileVersionHash,
      opportunityVersionHash,
      evaluatedAtIso: new Date().toISOString(),
    };

    evaluationMemoCache.set(cacheKey, {
      profileVersionHash,
      opportunityVersionHash,
      evaluation: notEvaluatedResult,
    });
    return notEvaluatedResult;
  }

  // ---------------------------------------------------------------------------
  // 1. Education Level & Degree (Mandatory when specified)
  // ---------------------------------------------------------------------------
  if (hasStructuredDegrees) {
    const studentDeg = (profile.degree || '').trim();
    const reqDegText = opp.eligibleDegrees.join(', ');
    const degreeMatch = evaluateDegreeRequirement(studentDeg, opp.eligibleDegrees);
    if (!studentDeg) {
      evaluations.push({
        id: 'req-degree',
        requirement: 'Degree & Education Level',
        importance: 'mandatory',
        studentValue: 'Not provided in Passport',
        requiredValue: reqDegText,
        result: 'Unknown',
        explanation:
          'Add your current qualification or degree to check this requirement.',
        missingInformation: 'Degree / qualification in Passport',
        fieldKey: 'degree',
        passportSectionId: 'education',
      });
      addMissingInfo({
        fieldKey: 'degree',
        label: 'Degree / Qualification',
        sectionId: 'education',
        explanation: 'Add your current degree in Education to verify degree eligibility.',
      });
    } else if (degreeMatch === 'Unknown') {
      const ambiguousProfile = isAmbiguousDegreeLabel(studentDeg);
      evaluations.push({
        id: 'req-degree',
        requirement: 'Degree & Education Level',
        importance: 'mandatory',
        studentValue: studentDeg,
        requiredValue: reqDegText,
        result: 'Unknown',
        explanation: ambiguousProfile
          ? 'Choose your exact qualification in Passport; a grouped degree does not establish eligibility.'
          : 'Exact degree eligibility is uncertain. Confirm the qualification in the official notice.',
        missingInformation: ambiguousProfile ? 'Exact degree / qualification in Passport' : null,
        fieldKey: 'degree',
        passportSectionId: 'education',
      });
      if (ambiguousProfile) addMissingInfo({
        fieldKey: 'degree',
        label: 'Exact degree / qualification',
        sectionId: 'education',
        explanation: 'Replace the legacy grouped degree with your actual qualification.',
      });
    } else if (degreeMatch === 'Pass') {
      evaluations.push({
        id: 'req-degree',
        requirement: 'Degree & Education Level',
        importance: 'mandatory',
        studentValue: studentDeg,
        requiredValue: reqDegText,
        result: 'Pass',
        explanation: `${studentDeg} is accepted (${reqDegText}).`,
        missingInformation: null,
        fieldKey: 'degree',
        passportSectionId: 'education',
      });
    } else {
      evaluations.push({
        id: 'req-degree',
        requirement: 'Degree & Education Level',
        importance: 'mandatory',
        studentValue: studentDeg,
        requiredValue: reqDegText,
        result: 'Fail',
        explanation: `Requires ${opp.eligibleDegrees.slice(0, 3).join(', ')}; your degree is ${studentDeg}.`,
        missingInformation: null,
        fieldKey: 'degree',
        passportSectionId: 'education',
      });
    }
  } else if (unknownFieldsSet.has('degrees') || unknownFieldsSet.has('eligibledegrees')) {
    evaluations.push({
      id: 'req-degree',
      requirement: 'Degree & Education Level',
      importance: 'mandatory',
      studentValue: (profile.degree || '').trim() || 'Not provided in Passport',
      sourceGap: true,
      requiredValue: 'Not specified in official notice',
      result: 'Unknown',
      explanation:
        'Degree eligibility was not explicitly specified in the official listing. Verify directly on the official notice before applying.',
      missingInformation: null,
      fieldKey: 'degree',
      passportSectionId: 'education',
    });
  }

  // ---------------------------------------------------------------------------
  // 2. Branch / Discipline (Mandatory when explicitly specified on opportunity)
  // ---------------------------------------------------------------------------
  if (hasStructuredBranches) {
    // Attempt to read branch from profile.branch or embedded in profile.degree (e.g., "B.Tech Computer Science")
    const rawBranch = (profile.branch || '').trim();
    const degreeEmbeddedBranch = !rawBranch && profile.degree
      ? profile.degree
          .replace(/^(b\.?tech|b\.?e\.?|m\.?tech|b\.?sc|m\.?sc)\s*(in)?\s*/i, '')
          .trim()
      : '';
    const effectiveBranch = rawBranch || degreeEmbeddedBranch;
    const reqBranchText = explicitBranches.join(' or ');

    if (!effectiveBranch) {
      evaluations.push({
        id: 'req-branch',
        requirement: 'Branch / Discipline',
        importance: 'mandatory',
        studentValue: 'Not provided in Passport',
        requiredValue: reqBranchText,
        result: 'Unknown',
        explanation:
          'Add your academic branch or specialization in your Passport to check discipline compatibility.',
        missingInformation: 'Branch / specialization in Passport',
        fieldKey: 'branch',
        passportSectionId: 'education',
      });
      addMissingInfo({
        fieldKey: 'branch',
        label: 'Branch / Discipline',
        sectionId: 'education',
        explanation:
          'Add your engineering or academic branch in Education to check discipline restrictions.',
      });
    } else if (doesStudentBranchMatchRequirement(effectiveBranch, explicitBranches)) {
      evaluations.push({
        id: 'req-branch',
        requirement: 'Branch / Discipline',
        importance: 'mandatory',
        studentValue: effectiveBranch,
        requiredValue: reqBranchText,
        result: 'Pass',
        explanation: `Your branch (${effectiveBranch}) matches the required discipline (${reqBranchText}).`,
        missingInformation: null,
        fieldKey: 'branch',
        passportSectionId: 'education',
      });
    } else {
      evaluations.push({
        id: 'req-branch',
        requirement: 'Branch / Discipline',
        importance: 'mandatory',
        studentValue: effectiveBranch,
        requiredValue: reqBranchText,
        result: 'Fail',
        explanation: `Restricted to ${reqBranchText}; your Passport lists ${effectiveBranch}.`,
        missingInformation: null,
        fieldKey: 'branch',
        passportSectionId: 'education',
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Graduation Year & Eligible Batches / Ranges (Mandatory when specified)
  // ---------------------------------------------------------------------------
  if (hasStructuredBatches) {
    const gradYear = Number(profile.graduationYear);
    const hasValidGradYear = Boolean(gradYear && !Number.isNaN(gradYear));
    const batches = opp.eligibleBatches || [];
    const range = opp.graduationYearRange;

    const reqBatchLabel = range
      ? `${range.minYear ?? 'Any'}–${range.maxYear ?? 'Any'} batch`
      : batches.join(', ');

    if (!hasValidGradYear) {
      evaluations.push({
        id: 'req-batch',
        requirement: 'Graduation Batch',
        importance: 'mandatory',
        studentValue: 'Not provided in Passport',
        requiredValue: reqBatchLabel,
        result: 'Unknown',
        explanation: 'Add your graduation year to check this requirement.',
        missingInformation: 'Graduation year in Passport',
        fieldKey: 'graduationYear',
        passportSectionId: 'education',
      });
      addMissingInfo({
        fieldKey: 'graduationYear',
        label: 'Graduation Year',
        sectionId: 'education',
        explanation: 'Add your expected or completed graduation year in Education.',
      });
    } else {
      const inList = batches.length > 0 ? batches.includes(gradYear) : false;
      const inRange = range
        ? (range.minYear === undefined || gradYear >= range.minYear) &&
          (range.maxYear === undefined || gradYear <= range.maxYear)
        : false;
      const batchMatches = batches.length > 0 && range
        ? inList || inRange
        : batches.length > 0
        ? inList
        : inRange;

      if (batchMatches) {
        evaluations.push({
          id: 'req-batch',
          requirement: 'Graduation Batch',
          importance: 'mandatory',
          studentValue: String(gradYear),
          requiredValue: reqBatchLabel,
          result: 'Pass',
          explanation: `Your graduation year (${gradYear}) matches the stated requirement.`,
          missingInformation: null,
          fieldKey: 'graduationYear',
          passportSectionId: 'education',
        });
      } else {
        evaluations.push({
          id: 'req-batch',
          requirement: 'Graduation Batch',
          importance: 'mandatory',
          studentValue: String(gradYear),
          requiredValue: reqBatchLabel,
          result: 'Fail',
          explanation: `Restricted to ${reqBatchLabel} batches (your batch: ${gradYear}).`,
          missingInformation: null,
          fieldKey: 'graduationYear',
          passportSectionId: 'education',
        });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 4. Current Academic Stage / Year of Study (Mandatory when specified)
  // ---------------------------------------------------------------------------
  if (hasStructuredStages) {
    const reqStageText = opp.eligibleStages.join(' or ');
    if (!profile.academicStage) {
      evaluations.push({
        id: 'req-stage',
        requirement: 'Academic Stage',
        importance: 'mandatory',
        studentValue: 'Not provided in Passport',
        requiredValue: reqStageText,
        result: 'Unknown',
        explanation: 'Add your current academic year to check this requirement.',
        missingInformation: 'Current academic year in Passport',
        fieldKey: 'academicStage',
        passportSectionId: 'education',
      });
      addMissingInfo({
        fieldKey: 'academicStage',
        label: 'Current Academic Stage',
        sectionId: 'education',
        explanation: 'Select your current academic year (e.g., Third Year, Final Year) in Education.',
      });
    } else if (opp.eligibleStages.includes(profile.academicStage)) {
      evaluations.push({
        id: 'req-stage',
        requirement: 'Academic Stage',
        importance: 'mandatory',
        studentValue: profile.academicStage,
        requiredValue: reqStageText,
        result: 'Pass',
        explanation: `Open to ${profile.academicStage} candidates.`,
        missingInformation: null,
        fieldKey: 'academicStage',
        passportSectionId: 'education',
      });
    } else {
      evaluations.push({
        id: 'req-stage',
        requirement: 'Academic Stage',
        importance: 'mandatory',
        studentValue: profile.academicStage,
        requiredValue: reqStageText,
        result: 'Fail',
        explanation: `Requires ${reqStageText}; your profile is set to ${profile.academicStage}.`,
        missingInformation: null,
        fieldKey: 'academicStage',
        passportSectionId: 'education',
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 5. Minimum CGPA or Percentage (Prompt 24 Section 2:
  //    - Missing CGPA must NOT make a student ineligible when opportunity has NO CGPA requirement.
  //    - Do NOT convert CGPA to percentage or vice versa without a documented conversion rule.)
  // ---------------------------------------------------------------------------
  if (hasStructuredScore) {
    const rawScore = (profile.academicScore || '').trim().replace(/%/g, '');
    const parsedScore = rawScore ? Number(rawScore) : NaN;
    const reqLabel =
      typeof opp.minCgpa === 'number' && typeof opp.minPercentage === 'number'
        ? `Min ${opp.minCgpa} CGPA or ${opp.minPercentage}%`
        : typeof opp.minCgpa === 'number'
        ? `Min ${opp.minCgpa} CGPA`
        : `Min ${opp.minPercentage}%`;

    if (!rawScore || Number.isNaN(parsedScore)) {
      evaluations.push({
        id: 'req-score',
        requirement: 'Academic Score',
        importance: 'mandatory',
        studentValue: 'Not provided in Passport',
        requiredValue: reqLabel,
        result: 'Unknown',
        explanation:
          "The opportunity lists a minimum score, but you haven't provided your academic score.",
        missingInformation: 'Academic score (CGPA or Percentage) in Passport',
        fieldKey: 'academicScore',
        passportSectionId: 'education',
      });
      addMissingInfo({
        fieldKey: 'academicScore',
        label: 'Academic Score / CGPA',
        sectionId: 'education',
        explanation: `Add your CGPA or percentage in Education to verify the ${reqLabel} requirement.`,
      });
    } else {
      const studentIsPercentage =
        profile.academicScoreType === 'Percentage (%)' || parsedScore > 10;
      const studentIsCgpa10 =
        !studentIsPercentage &&
        (profile.academicScoreType === 'CGPA (10-point)' ||
          profile.academicScoreType === 'Not provided' ||
          profile.academicScoreType === 'Other') &&
        parsedScore <= 10;

      let canCompareDirectly = false;
      let comparisonTarget = 0;
      let conversionNote = '';

      if (studentIsCgpa10 && typeof opp.minCgpa === 'number') {
        canCompareDirectly = true;
        comparisonTarget = opp.minCgpa;
      } else if (studentIsPercentage && typeof opp.minPercentage === 'number') {
        canCompareDirectly = true;
        comparisonTarget = opp.minPercentage;
      } else if (
        studentIsPercentage &&
        typeof opp.minCgpa === 'number' &&
        opp.scoreConversionRule?.cgpaToPercentageMultiplier
      ) {
        canCompareDirectly = true;
        comparisonTarget =
          opp.minCgpa * opp.scoreConversionRule.cgpaToPercentageMultiplier;
        conversionNote = ` (converted using documented ${opp.scoreConversionRule.ruleSource} multiplier ×${opp.scoreConversionRule.cgpaToPercentageMultiplier})`;
      } else if (
        studentIsCgpa10 &&
        typeof opp.minPercentage === 'number' &&
        opp.scoreConversionRule?.cgpaToPercentageMultiplier
      ) {
        canCompareDirectly = true;
        comparisonTarget =
          opp.minPercentage / opp.scoreConversionRule.cgpaToPercentageMultiplier;
        conversionNote = ` (converted using documented ${opp.scoreConversionRule.ruleSource} divisor ÷${opp.scoreConversionRule.cgpaToPercentageMultiplier})`;
      }

      if (!canCompareDirectly) {
        // Prompt 24: Do not convert CGPA to percentage or vice versa without a documented conversion rule.
        evaluations.push({
          id: 'req-score',
          requirement: 'Academic Score',
          importance: 'mandatory',
          studentValue: `${profile.academicScore} (${
            studentIsPercentage ? 'Percentage' : 'CGPA'
          })`,
          requiredValue: reqLabel,
          result: 'Unknown',
          explanation: `Opportunity specifies ${reqLabel}, while your Passport lists ${profile.academicScore} (${
            studentIsPercentage ? 'Percentage' : 'CGPA'
          }) and no official CGPA-to-percentage conversion formula is stated on this notice.`,
          missingInformation: `Score in ${
            typeof opp.minCgpa === 'number' ? '10-point CGPA' : 'Percentage (%)'
          } format or official university conversion rule`,
          fieldKey: 'academicScore',
          passportSectionId: 'education',
        });
        addMissingInfo({
          fieldKey: 'academicScore',
          label: 'Matching Academic Score Scale',
          sectionId: 'education',
          explanation: `This opportunity requires ${reqLabel} without a cross-scale conversion rule.`,
        });
      } else if (parsedScore >= comparisonTarget) {
        evaluations.push({
          id: 'req-score',
          requirement: 'Academic Score',
          importance: 'mandatory',
          studentValue: `${profile.academicScore}`,
          requiredValue: reqLabel,
          result: 'Pass',
          explanation: `Your academic score (${profile.academicScore}) meets the minimum requirement (${reqLabel})${conversionNote}.`,
          missingInformation: null,
          fieldKey: 'academicScore',
          passportSectionId: 'education',
        });
      } else {
        evaluations.push({
          id: 'req-score',
          requirement: 'Academic Score',
          importance: 'mandatory',
          studentValue: `${profile.academicScore}`,
          requiredValue: reqLabel,
          result: 'Fail',
          explanation: `Requires minimum score of ${
            typeof opp.minCgpa === 'number'
              ? `${opp.minCgpa} CGPA`
              : `${opp.minPercentage}%`
          }; your recorded score is ${profile.academicScore}${conversionNote}.`,
          missingInformation: null,
          fieldKey: 'academicScore',
          passportSectionId: 'education',
        });
      }
    }
  } else {
    // Missing CGPA must NOT make a student ineligible when opportunity has no CGPA requirement
    evaluations.push({
      id: 'req-score-na',
      requirement: 'Academic Score',
      importance: 'preferred',
      studentValue:
        profile.academicScore && profile.academicScore.trim()
          ? profile.academicScore
          : 'Not provided',
      requiredValue: 'No minimum CGPA or percentage cutoff required',
      result: 'Not Applicable',
      explanation:
        'This opportunity does not enforce a minimum CGPA or percentage threshold.',
      missingInformation: null,
      fieldKey: 'academicScore',
      passportSectionId: 'education',
    });
  }

  // ---------------------------------------------------------------------------
  // 6. Backlog Restrictions (when explicitly specified on opportunity)
  // ---------------------------------------------------------------------------
  if (hasStructuredBacklogs) {
    const maxAllowed =
      opp.noActiveBacklogsRequired === true ? 0 : (opp.maxAllowedBacklogs ?? 0);
    const reqBacklogText =
      maxAllowed === 0
        ? 'No active backlogs permitted (0 backlogs)'
        : `At most ${maxAllowed} active backlog(s) permitted`;

    if (
      profile.activeBacklogsCount === undefined ||
      profile.activeBacklogsCount === null
    ) {
      evaluations.push({
        id: 'req-backlogs',
        requirement: 'Backlog Restriction',
        importance: 'mandatory',
        studentValue: 'Not specified in Passport',
        requiredValue: reqBacklogText,
        result: 'Unknown',
        explanation: `This opportunity requires: ${reqBacklogText}. Confirm your active backlog count before applying.`,
        missingInformation: 'Active backlog status in Passport',
        fieldKey: 'backlogs',
        passportSectionId: 'education',
      });
      addMissingInfo({
        fieldKey: 'backlogs',
        label: 'Active Backlog Status',
        sectionId: 'education',
        explanation: `Confirm that you meet "${reqBacklogText}".`,
      });
    } else if (profile.activeBacklogsCount <= maxAllowed) {
      evaluations.push({
        id: 'req-backlogs',
        requirement: 'Backlog Restriction',
        importance: 'mandatory',
        studentValue: `${profile.activeBacklogsCount} active backlog(s)`,
        requiredValue: reqBacklogText,
        result: 'Pass',
        explanation: `Your backlog count (${profile.activeBacklogsCount}) satisfies the requirement (${reqBacklogText}).`,
        missingInformation: null,
        fieldKey: 'backlogs',
        passportSectionId: 'education',
      });
    } else {
      evaluations.push({
        id: 'req-backlogs',
        requirement: 'Backlog Restriction',
        importance: 'mandatory',
        studentValue: `${profile.activeBacklogsCount} active backlog(s)`,
        requiredValue: reqBacklogText,
        result: 'Fail',
        explanation: `Requires ${reqBacklogText}; your profile lists ${profile.activeBacklogsCount} active backlog(s).`,
        missingInformation: null,
        fieldKey: 'backlogs',
        passportSectionId: 'education',
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 7. Age Limits (when explicitly specified on opportunity)
  // ---------------------------------------------------------------------------
  if (hasStructuredAge) {
    const minAge = opp.minAge;
    const maxAge = opp.maxAge;
    const reqAgeText =
      minAge !== undefined && maxAge !== undefined
        ? `${minAge}–${maxAge} years`
        : minAge !== undefined
        ? `Minimum ${minAge} years`
        : `Maximum ${maxAge} years`;

    const exactAge = (ageAt(profile.dateOfBirth) ?? profile.ageYears);
    if (typeof exactAge === 'number' && !Number.isNaN(exactAge)) {
      const passesMin = minAge === undefined || exactAge >= minAge;
      const passesMax = maxAge === undefined || exactAge <= maxAge;
      if (passesMin && passesMax) {
        evaluations.push({
          id: 'req-age',
          requirement: 'Age Limit',
          importance: 'mandatory',
          studentValue: `${exactAge} years`,
          requiredValue: reqAgeText,
          result: 'Pass',
          explanation: `Your age (${exactAge}) meets the ${reqAgeText} requirement.`,
          missingInformation: null,
          fieldKey: 'age',
          passportSectionId: 'preferences',
        });
      } else {
        evaluations.push({
          id: 'req-age',
          requirement: 'Age Limit',
          importance: 'mandatory',
          studentValue: `${exactAge} years`,
          requiredValue: reqAgeText,
          result: 'Fail',
          explanation: `Age requirement (${reqAgeText}) not satisfied (your age: ${exactAge}).`,
          missingInformation: null,
          fieldKey: 'age',
          passportSectionId: 'preferences',
        });
      }
    } else {
      evaluations.push({
        id: 'req-age',
        requirement: 'Age Limit',
        importance: 'mandatory',
        studentValue:
          profile.ageRangeEligibility &&
          profile.ageRangeEligibility !== 'Not provided'
            ? profile.ageRangeEligibility
            : 'Not provided in Passport',
        requiredValue: reqAgeText,
        result: 'Unknown',
        explanation: `Opportunity specifies age limit of ${reqAgeText}. Confirm your exact age eligibility on the official notice.`,
        missingInformation: 'Age eligibility confirmation',
        fieldKey: 'age',
        passportSectionId: 'preferences',
      });
      addMissingInfo({
        fieldKey: 'age',
        label: 'Age Limit Confirmation',
        sectionId: 'preferences',
        explanation: `Confirm that your age satisfies the ${reqAgeText} limit.`,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 8. Prior Experience Requirement (explicit vs unknown — NEVER assume fresher when unknown)
  // ---------------------------------------------------------------------------
  if (resolvedExperience.kind === 'unknown') {
    evaluations.push({
      id: 'req-experience',
      requirement: 'Experience Requirement',
      importance: 'mandatory',
      studentValue:
        typeof profile.experienceMonths === 'number' && Number.isFinite(profile.experienceMonths)
          ? `${profile.experienceMonths} months`
          : 'Not specified',
      sourceGap: true,
      requiredValue: 'Not specified in official notice',
      result: 'Unknown',
      explanation:
        'Experience requirement was not explicitly stated in the official listing. Do not assume fresher eligibility; verify on the official notice before applying.',
      missingInformation: null,
      fieldKey: 'experienceMonths',
      passportSectionId: 'skills',
    });
  } else {
    const minExp = resolvedExperience.minMonths ?? 0;
    const maxExp = resolvedExperience.maxMonths ?? Infinity;
    const isExperienceUnspecified =
      !Number.isFinite(profile.experienceMonths) || profile.experienceMonths < 0;
    const userExp =
      typeof profile.experienceMonths === 'number' &&
      Number.isFinite(profile.experienceMonths)
        ? profile.experienceMonths
        : 0;
    const reqExpText = opp.internshipAlternative ? experienceLabel(opp) : resolvedExperience.displayLabel;

    if (isExperienceUnspecified) {
      evaluations.push({
        id: 'req-experience',
        requirement: 'Experience Requirement',
        importance: 'mandatory',
        studentValue: 'Not specified',
        requiredValue: reqExpText,
        result: 'Unknown',
        explanation: `Experience not specified. Confirm that you meet the ${reqExpText} requirement.`,
        missingInformation: 'Formal work experience (months)',
        fieldKey: 'experienceMonths',
        passportSectionId: 'skills',
      });
      addMissingInfo({
        fieldKey: 'experienceMonths',
        label: 'Work Experience (Months)',
        sectionId: 'skills',
        explanation: `Add your formal experience in months to confirm the ${reqExpText} rule.`,
      });
    } else if (opp.internshipAlternative && (userExp < minExp || userExp > maxExp)) {
      evaluations.push({
        id:'req-experience',requirement:'Experience Requirement',importance:'mandatory',
        studentValue:userExp+' months',requiredValue:reqExpText,result:'Unknown',
        explanation:'The full-time range is '+minExp+'–'+maxExp+' months. You may also qualify through '+opp.internshipAlternative+'. Confirm this with the employer.',
        missingInformation:null,fieldKey:'experienceMonths',passportSectionId:'skills'
      });
    } else if (userExp >= minExp && userExp <= maxExp) {
      evaluations.push({
        id: 'req-experience',
        requirement: 'Experience Requirement',
        importance: 'mandatory',
        studentValue: `${userExp} months`,
        requiredValue: reqExpText,
        result: 'Pass',
        explanation:
          userExp === 0 && resolvedExperience.acceptsZeroExperience
            ? 'Official listing explicitly accepts zero prior work experience.'
            : `Your ${userExp} months experience is within the ${reqExpText} requirement.`,
        missingInformation: null,
        fieldKey: 'experienceMonths',
        passportSectionId: 'skills',
      });
    } else {
      evaluations.push({
        id: 'req-experience',
        requirement: 'Experience Requirement',
        importance: 'mandatory',
        studentValue: `${userExp} months`,
        requiredValue: reqExpText,
        result: 'Fail',
        explanation:
          userExp < minExp
            ? `Requires at least ${minExp} months experience; profile shows ${userExp} months.`
            : `Capped at ${maxExp} months experience; profile shows ${userExp} months.`,
        missingInformation: null,
        fieldKey: 'experienceMonths',
        passportSectionId: 'skills',
      });
    }
  }

  // Flag unknown graduation batch or academic stage explicitly when omitted on source
  if (!hasStructuredBatches && (unknownFieldsSet.has('batches') || unknownFieldsSet.has('eligiblebatches'))) {
    evaluations.push({
      id: 'req-batch',
      requirement: 'Graduation Batch',
      importance: 'mandatory',
      studentValue: profile.graduationYear ? String(profile.graduationYear) : 'Not provided',
      sourceGap: true,
      requiredValue: 'Not specified in official notice',
      result: 'Unknown',
      explanation:
        'Eligible graduation batches were not specified in the official listing. Confirm directly before applying.',
      missingInformation: null,
      fieldKey: 'graduationYear',
      passportSectionId: 'education',
    });
  }
  if (!hasStructuredStages && (unknownFieldsSet.has('stages') || unknownFieldsSet.has('eligiblestages'))) {
    evaluations.push({
      id: 'req-stage',
      requirement: 'Academic Stage',
      importance: 'mandatory',
      studentValue: profile.academicStage || 'Not provided',
      sourceGap: true,
      requiredValue: 'Not specified in official notice',
      result: 'Unknown',
      explanation:
        'Eligible academic stages were not specified in the official listing. Confirm directly before applying.',
      missingInformation: null,
      fieldKey: 'academicStage',
      passportSectionId: 'education',
    });
  }

  // ---------------------------------------------------------------------------
  // 9. Nationality / Residency Restrictions (when explicitly specified)
  // ---------------------------------------------------------------------------
  if (hasStructuredNationality) {
    const reqNat = opp.nationalityRestrictions!.join(' or ');
    const userNat = profile.nationalityEligibility || 'Not provided';
    if (!userNat || userNat === 'Not provided') {
      evaluations.push({
        id: 'req-nationality',
        requirement: 'Nationality / Residency',
        importance: 'mandatory',
        studentValue: 'Not provided in Passport',
        requiredValue: reqNat,
        result: 'Unknown',
        explanation: `Requires ${reqNat}. Confirm your citizenship/residency eligibility in Preferences.`,
        missingInformation: 'Citizenship / residency status in Passport',
        fieldKey: 'nationality',
        passportSectionId: 'preferences',
      });
      addMissingInfo({
        fieldKey: 'nationality',
        label: 'Citizenship / Residency',
        sectionId: 'preferences',
        explanation: `Confirm citizenship requirement (${reqNat}).`,
      });
    } else {
      const matched = opp.nationalityRestrictions!.some(
        (allowed) =>
          userNat.toLowerCase().includes(allowed.toLowerCase()) ||
          allowed.toLowerCase().includes(userNat.toLowerCase().split('/')[0].trim())
      );
      evaluations.push({
        id: 'req-nationality',
        requirement: 'Nationality / Residency',
        importance: 'mandatory',
        studentValue: userNat,
        requiredValue: reqNat,
        result: matched ? 'Pass' : 'Fail',
        explanation: matched
          ? `Your citizenship status (${userNat}) satisfies ${reqNat}.`
          : `Restricted to ${reqNat}; your Passport lists ${userNat}.`,
        missingInformation: null,
        fieldKey: 'nationality',
        passportSectionId: 'preferences',
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 10. Competitive Exam Qualification (Mandatory when requiredExam !== 'None')
  // ---------------------------------------------------------------------------
  if (hasStructuredExam) {
    const userExams = profile.qualifiedExams || [];
    const matchedExam = userExams.some(
      (ex) => ex.toLowerCase() === opp.requiredExam.toLowerCase()
    );
    if (matchedExam) {
      evaluations.push({
        id: 'req-exam',
        requirement: 'Exam Qualification',
        importance: 'mandatory',
        studentValue: userExams.join(', '),
        requiredValue: opp.requiredExam,
        result: 'Pass',
        explanation: `Requires ${opp.requiredExam}, recorded (self-reported) in your Exam Passport. Confirm official score and validity cutoffs.`,
        missingInformation: null,
        fieldKey: 'qualifiedExams',
        passportSectionId: 'skills',
      });
    } else {
      evaluations.push({
        id: 'req-exam',
        requirement: 'Exam Qualification',
        importance: 'mandatory',
        studentValue:
          userExams.length > 0 ? userExams.join(', ') : 'None recorded in Passport',
        requiredValue: opp.requiredExam,
        result: 'Unknown',
        explanation: `Requires valid ${opp.requiredExam} qualification. Confirm whether you hold a valid ${opp.requiredExam} score.`,
        missingInformation: `${opp.requiredExam} qualification status`,
        fieldKey: 'qualifiedExams',
        passportSectionId: 'skills',
      });
      addMissingInfo({
        fieldKey: 'qualifiedExams',
        label: `${opp.requiredExam} Exam Qualification`,
        sectionId: 'skills',
        explanation: `Confirm whether you hold a valid ${opp.requiredExam} score in Skills & Exams.`,
      });
    }
  } else {
    evaluations.push({
      id: 'req-exam',
      requirement: 'Exam Qualification',
      importance: 'preferred',
      studentValue:
        profile.qualifiedExams && profile.qualifiedExams.length > 0
          ? profile.qualifiedExams.join(', ')
          : 'Not required',
      requiredValue: 'None',
      result: 'Pass',
      explanation: 'No national entrance exam (GATE/NET) required to apply.',
      missingInformation: null,
      fieldKey: 'qualifiedExams',
      passportSectionId: 'skills',
    });
  }

  // ---------------------------------------------------------------------------
  // 11. Skills & Qualifications (Distinguishes Mandatory vs Preferred Skills)
  // ---------------------------------------------------------------------------
  const allUserSkills = Array.from(
    new Set([
      ...(profile.skills || []),
      ...(profile.nonTechnicalSkills || []),
      ...(profile.programmingLanguages || []),
      ...(profile.toolsAndTechnologies || []),
    ])
  );
  if (hasStructuredSkills) {
    const matchedSkills = opp.requiredSkills.filter((skill) =>
      allUserSkills.some((ps) => ps.toLowerCase() === skill.toLowerCase())
    );
    const isHardMandatorySkills = opp.skillsAreMandatory === true;
    const skillImportance: RequirementImportance = isHardMandatorySkills
      ? 'mandatory'
      : 'preferred';

    if (matchedSkills.length > 0) {
      evaluations.push({
        id: 'req-skills',
        requirement: 'Skills Alignment',
        importance: skillImportance,
        studentValue: matchedSkills.join(', '),
        requiredValue: opp.requiredSkills.join(', '),
        result: 'Pass',
        explanation: `Matches your profile skills: ${matchedSkills.join(', ')}.`,
        missingInformation: null,
        fieldKey: 'skills',
        passportSectionId: 'skills',
      });
    } else if (allUserSkills.length === 0) {
      evaluations.push({
        id: 'req-skills',
        requirement: 'Skills Alignment',
        importance: skillImportance,
        studentValue: 'No skills listed in Passport',
        requiredValue: opp.requiredSkills.join(', '),
        result: 'Unknown',
        explanation: `Lists ${opp.requiredSkills.slice(0, 3).join(', ')}. Verify if you want to add these to your Passport.`,
        missingInformation: 'Technical or domain skills in Passport',
        fieldKey: 'skills',
        passportSectionId: 'skills',
      });
      if (isHardMandatorySkills) addMissingInfo({
        fieldKey: 'skills',
        label: 'Technical & Domain Skills',
        sectionId: 'skills',
        explanation: `Add your skills in the Skills section to check overlap with ${opp.requiredSkills.slice(0, 3).join(', ')}.`,
      });
    } else if (isHardMandatorySkills) {
      evaluations.push({
        id: 'req-skills',
        requirement: 'Skills Alignment',
        importance: 'mandatory',
        studentValue: allUserSkills.join(', '),
        requiredValue: opp.requiredSkills.join(', '),
        result: 'Fail',
        explanation: `Explicitly mandates at least one of ${opp.requiredSkills.join(', ')}; your Passport lists ${allUserSkills.join(', ')}.`,
        missingInformation: null,
        fieldKey: 'skills',
        passportSectionId: 'skills',
      });
    } else {
      evaluations.push({
        id: 'req-skills',
        requirement: 'Skills Alignment',
        importance: 'preferred',
        studentValue: allUserSkills.join(', '),
        requiredValue: opp.requiredSkills.join(', '),
        result: 'Unknown',
        explanation: `Lists ${opp.requiredSkills.slice(0, 3).join(', ')}. Verify if you want to add these to your Passport.`,
        missingInformation: `Confirmation of familiarity with ${opp.requiredSkills.slice(0, 2).join(', ')}`,
        fieldKey: 'skills',
        passportSectionId: 'skills',
      });
    }
  } else {
    evaluations.push({
      id: 'req-skills',
      requirement: 'Skills Alignment',
      importance: 'preferred',
      studentValue:
        allUserSkills.length > 0 ? allUserSkills.join(', ') : 'General profile',
      requiredValue: 'No specific programming stack mandated',
      result: 'Pass',
      explanation:
        'General aptitude evaluation; no specific programming stack mandated.',
      missingInformation: null,
      fieldKey: 'skills',
      passportSectionId: 'skills',
    });
  }

  // Optional preferredSkills check (never causes a hard failure)
  if (Array.isArray(opp.preferredSkills) && opp.preferredSkills.length > 0) {
    const matchedPref = opp.preferredSkills.filter((sk) =>
      allUserSkills.some((us) => us.toLowerCase() === sk.toLowerCase())
    );
    evaluations.push({
      id: 'req-preferred-skills',
      requirement: 'Preferred Bonus Skills',
      importance: 'preferred',
      studentValue:
        matchedPref.length > 0
          ? matchedPref.join(', ')
          : allUserSkills.join(', ') || 'None listed',
      requiredValue: `${opp.preferredSkills.join(', ')} (Preferred, not mandatory)`,
      result: matchedPref.length > 0 ? 'Pass' : 'Not Applicable',
      explanation:
        matchedPref.length > 0
          ? `Bonus match on preferred skill(s): ${matchedPref.join(', ')}.`
          : `Optional preferred skills (${opp.preferredSkills.join(', ')}) are not mandatory for eligibility.`,
      missingInformation: null,
      fieldKey: 'skills',
      passportSectionId: 'skills',
    });
  }

  // ---------------------------------------------------------------------------
  // 12. Composite AND / OR Eligibility Rule Groups
  // ---------------------------------------------------------------------------
  if (hasCompositeRules) {
    for (let idx = 0; idx < opp.compositeEligibilityRules!.length; idx++) {
      const group = opp.compositeEligibilityRules![idx];
      const subResults = group.conditions.map((c) =>
        evaluateSingleCompositeCondition(c, profile)
      );
      const importance = group.importance || 'mandatory';

      let groupResult: RequirementEvaluationResultStatus = 'Unknown';
      if (group.operator === 'OR') {
        if (subResults.some((r) => r.status === 'Pass')) {
          groupResult = 'Pass';
        } else if (subResults.every((r) => r.status === 'Fail')) {
          groupResult = 'Fail';
        } else {
          groupResult = 'Unknown';
        }
      } else {
        // AND operator
        if (subResults.some((r) => r.status === 'Fail')) {
          groupResult = 'Fail';
        } else if (subResults.every((r) => r.status === 'Pass')) {
          groupResult = 'Pass';
        } else {
          groupResult = 'Unknown';
        }
      }

      evaluations.push({
        id: group.id || `req-composite-${idx + 1}`,
        requirement: group.description || `Composite Rule (${group.operator})`,
        importance,
        studentValue: subResults.map((r) => r.detail).join(' · '),
        requiredValue: `${group.operator} rule: ${group.description}`,
        result: groupResult,
        explanation:
          groupResult === 'Pass'
            ? `Satisfied ${group.operator} requirement: ${group.description}.`
            : groupResult === 'Fail'
            ? `Did not satisfy ${group.operator} requirement: ${group.description}.`
            : `Additional Passport details needed to verify ${group.operator} rule: ${group.description}.`,
        missingInformation:
          groupResult === 'Unknown' ? group.description : null,
        fieldKey: 'compositeRule',
        passportSectionId: 'education',
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 13. Conflicting or Ambiguous Opportunity Requirements Guard
  // ---------------------------------------------------------------------------
  if (opp.ambiguousEligibilityNote && opp.ambiguousEligibilityNote.trim()) {
    evaluations.push({
      id: 'req-ambiguous-source',
      requirement: 'Source Eligibility Clarification',
      importance: 'mandatory',
      studentValue: 'Awaiting official notice clarification',
      requiredValue: opp.ambiguousEligibilityNote.trim(),
      result: 'Unknown',
      explanation: `Source contains ambiguous or conflicting requirement notes: ${opp.ambiguousEligibilityNote.trim()}`,
      missingInformation: opp.ambiguousEligibilityNote.trim(),
      fieldKey: 'ambiguousRequirement',
    });
  }

  // ---------------------------------------------------------------------------
  // Aggregate Mandatory vs Preferred Outcomes
  // ---------------------------------------------------------------------------
  // Only published requirements can block a match. Keep omissions visible for transparency.
  if (opp.experiencePreferred) {
    const experience=evaluations.find(e=>e.id==='req-experience');
    if(experience) experience.importance='preferred';
  }
  const mandatoryEvals = evaluations.filter((e) => e.importance === 'mandatory' && !e.sourceGap);
  const preferredEvals = evaluations.filter((e) => e.importance === 'preferred');

  const failedMandatoryRequirements = mandatoryEvals.filter(
    (e) => e.result === 'Fail'
  );
  const unknownMandatoryRequirements = mandatoryEvals.filter(
    (e) => e.result === 'Unknown'
  );
  const passedMandatoryRequirements = mandatoryEvals.filter(
    (e) => e.result === 'Pass'
  );

  const preferredPassedCount = preferredEvals.filter(
    (e) => e.result === 'Pass'
  ).length;

  let outcome: CanonicalEligibilityOutcome = 'eligible';
  let passportState: PassportEligibilityState = 'Likely eligible';
  let legacyStatus: EligibilityAssessment['status'] = 'Eligible';
  let headlineReason = '';

  if (failedMandatoryRequirements.length > 0) {
    outcome = 'potential_mismatch';
    passportState = 'Potential mismatch';
    legacyStatus = 'Not eligible';
    headlineReason = failedMandatoryRequirements[0].explanation;
  } else if (unknownMandatoryRequirements.length > 0 || passedMandatoryRequirements.length === 0) {
    outcome = 'more_information_needed';
    passportState = 'More information needed';
    legacyStatus = 'Potential match / Needs confirmation';
    headlineReason = unknownMandatoryRequirements[0]?.explanation ?? 'No mandatory requirements could be confirmed. Check the employer’s notice.';
  } else {
    outcome = 'eligible';
    passportState = 'Likely eligible';
    legacyStatus = 'Eligible';
    const matchedSkills = (opp.requiredSkills || []).filter((skill) =>
      allUserSkills.some((ps) => ps.toLowerCase() === skill.toLowerCase())
    );
    headlineReason = `Matches ${profile.academicStage} (${profile.graduationYear} batch, ${profile.degree})${
      matchedSkills.length > 0
        ? ` · Skills: ${matchedSkills.slice(0, 2).join(', ')}`
        : ''
    }`;
  }

  // Build backward-compatible legacyReasons array for existing callers
  const legacyReasons: EligibilityAssessment['reasons'] = evaluations
    .filter((e) => e.result !== 'Not Applicable')
    .map((e) => {
      const legacyFieldKey =
        e.fieldKey &&
        [
          'academicStage',
          'graduationYear',
          'degree',
          'branch',
          'academicScore',
          'skills',
          'qualifiedExams',
          'experienceMonths',
        ].includes(e.fieldKey)
          ? (e.fieldKey as EligibilityAssessment['reasons'][number]['fieldKey'])
          : undefined;

      return {
        criterion: e.requirement,
        passed:
          e.result === 'Pass'
            ? 'yes'
            : e.result === 'Fail'
            ? 'no'
            : 'confirm',
        explanation: e.explanation,
        fieldKey: legacyFieldKey,
      };
    });

  const result: HardEligibilityEvaluationResult = {
    outcome,
    passportState,
    legacyStatus,
    headlineReason,
    requirementEvaluations: evaluations,
    mandatoryPassedCount: passedMandatoryRequirements.length,
    mandatoryFailedCount: failedMandatoryRequirements.length,
    mandatoryUnknownCount: unknownMandatoryRequirements.length,
    preferredPassedCount,
    preferredTotalCount: preferredEvals.length,
    missingInformation,
    failedMandatoryRequirements,
    legacyReasons,
    profileVersionHash,
    opportunityVersionHash,
    evaluatedAtIso: new Date().toISOString(),
  };

  evaluationMemoCache.set(cacheKey, {
    profileVersionHash,
    opportunityVersionHash,
    evaluation: result,
  });

  return result;
}

// =============================================================================
// SECTION 5: Two-Stage Relevance Ranking & Recommendation Engine (Prompt 24 Sections 4, 5, 6, 7)
// =============================================================================

export interface RelevanceRankingWeights {
  categoryPreferenceWeight: number; // default 20
  careerRolesAndInterestsWeight: number; // default 15
  skillsAlignmentWeight: number; // default 20
  academicAndStageRelevanceWeight: number; // default 15
  locationPreferenceWeight: number; // default 8
  workModePreferenceWeight: number; // default 8
  experienceAlignmentWeight: number; // default 6
  careerGoalsAlignmentWeight: number; // default 4
  deadlineProximityMaxBoost: number; // default 4 (strictly capped so expiring items never rank high solely due to expiry)
  highRelevanceThreshold: number; // default 35
}

export const DEFAULT_RELEVANCE_RANKING_WEIGHTS: RelevanceRankingWeights = {
  categoryPreferenceWeight: 20,
  careerRolesAndInterestsWeight: 15,
  skillsAlignmentWeight: 20,
  academicAndStageRelevanceWeight: 15,
  locationPreferenceWeight: 8,
  workModePreferenceWeight: 8,
  experienceAlignmentWeight: 6,
  careerGoalsAlignmentWeight: 4,
  deadlineProximityMaxBoost: 4,
  highRelevanceThreshold: 35,
};

export type RecommendationGroupBucket =
  | 'eligible_and_relevant'
  | 'eligible_lower_relevance'
  | 'more_information_needed'
  | 'potential_mismatch';

export interface RelevanceSignalScore {
  signal:
    | 'category_preference'
    | 'career_roles_and_interests'
    | 'skills_alignment'
    | 'academic_and_stage'
    | 'location_preference'
    | 'work_mode_preference'
    | 'experience_alignment'
    | 'career_goals'
    | 'deadline_proximity';
  label: string;
  score: number;
  maxScore: number;
  matchedEvidence: string | null;
}

export interface EvaluatedOpportunityRecommendation {
  opp: OpportunityRecord;
  eligibilityOutcome: CanonicalEligibilityOutcome;
  eligibilityResult: HardEligibilityEvaluationResult;
  groupBucket: RecommendationGroupBucket;
  relevanceScore: number; // 0 - 100 operational relevance score (never presented as selection probability)
  relevanceBand: 'Strong Match' | 'Relevant Fit' | 'General Track';
  signalBreakdown: RelevanceSignalScore[];
  /**
   * Deterministic, evidence-based explanations (Prompt 24 Section 5)
   */
  matchingReasons: string[];
  mismatchReasons: string[];
  missingInformationReasons: string[];
  savedStage?: ApplicationStage;
  isStudentRejectedOrWithdrawn: boolean;
  deadlineMetrics: ReturnType<typeof getDeadlineMetrics>;
}

export interface UnifiedRecommendationCatalogSummary {
  totalEvaluated: number;
  eligibleCount: number;
  strongMatchesCount: number;
  eligibleLowerRelevanceCount: number;
  moreInformationNeededCount: number;
  potentialMismatchCount: number;
  notEvaluatedCount: number;
  closingSoonEligibleCount: number;
  recentlyAddedEligibleCount: number;
  groups: {
    eligibleAndRelevant: EvaluatedOpportunityRecommendation[];
    eligibleLowerRelevance: EvaluatedOpportunityRecommendation[];
    moreInformationNeeded: EvaluatedOpportunityRecommendation[];
    potentialMismatch: EvaluatedOpportunityRecommendation[];
  };
  allRankedItems: EvaluatedOpportunityRecommendation[];
  isGuestOrIncompleteProfile: boolean;
  profileCompletenessMessage: string | null;
}

function mapOpportunityTypesOfInterestLocal(
  types: string[]
): OpportunityCategory[] {
  const mapped = new Set<OpportunityCategory>();
  for (const item of types) {
    const lower = item.toLowerCase();
    if (lower.includes('internship') && !lower.includes('research')) {
      mapped.add('Internships');
    }
    if (
      lower.includes('job') ||
      lower.includes('fresher') ||
      lower.includes('graduate')
    ) {
      mapped.add('Jobs');
      mapped.add('Apprenticeships');
    }
    if (lower.includes('scholarship')) mapped.add('Scholarships');
    if (lower.includes('fellowship')) mapped.add('Fellowships');
    if (lower.includes('hackathon')) mapped.add('Hackathons');
    if (lower.includes('competition')) mapped.add('Competitions');
    if (lower.includes('research')) mapped.add('Research');
    if (lower.includes('training') || lower.includes('entrepreneurship')) {
      mapped.add('Student programs');
      mapped.add('Virtual experiences');
      mapped.add('Open source');
    }
    if (lower.includes('government') || lower.includes('public-sector')) {
      mapped.add('Government');
      mapped.add('Exam-based recruitment');
    }
  }
  return Array.from(mapped);
}

/**
 * Computes Stage-2 Relevance Score and deterministic explanations for a single opportunity
 * after Stage-1 Hard Eligibility Evaluation has completed (Prompt 24 Sections 4 & 5).
 *
 * Non-negotiable:
 * - Never lets a high relevance score override a failed mandatory requirement (`potential_mismatch`).
 * - Never ranks an opportunity highly merely because it is about to expire (`deadlineProximityMaxBoost <= 4`).
 * - Never uses sensitive personal characteristics (`genderEligibility`, `incomeBracketEligibility`, `ageRangeEligibility`, `nationalityEligibility`) for relevance ranking.
 */
export function evaluateOpportunityRelevanceAndExplanation(params: {
  opp: OpportunityRecord;
  profile: StudentProfile;
  eligibilityResult?: HardEligibilityEvaluationResult;
  savedStage?: ApplicationStage;
  weights?: Partial<RelevanceRankingWeights>;
  referenceDate?: Date | string;
}): EvaluatedOpportunityRecommendation {
  const { opp, profile, savedStage, referenceDate } = params;
  const weights: RelevanceRankingWeights = {
    ...DEFAULT_RELEVANCE_RANKING_WEIGHTS,
    ...(params.weights || {}),
  };

  const eligibilityResult =
    params.eligibilityResult || evaluateHardOpportunityEligibility(opp, profile);
  const deadlineMetrics = getDeadlineMetrics(opp.deadline, referenceDate);

  const signalBreakdown: RelevanceSignalScore[] = [];
  const matchingReasons: string[] = [];
  const mismatchReasons: string[] = [];
  const missingInformationReasons: string[] = [];

  // Populate deterministic eligibility match / mismatch / missing reasons first
  const degreeEval = eligibilityResult.requirementEvaluations.find(
    (e) => e.id === 'req-degree'
  );
  const batchEval = eligibilityResult.requirementEvaluations.find(
    (e) => e.id === 'req-batch'
  );
  const branchEval = eligibilityResult.requirementEvaluations.find(
    (e) => e.id === 'req-branch'
  );
  const stageEval = eligibilityResult.requirementEvaluations.find(
    (e) => e.id === 'req-stage'
  );
  const scoreEval = eligibilityResult.requirementEvaluations.find(
    (e) => e.id === 'req-score'
  );
  const expEval = eligibilityResult.requirementEvaluations.find(
    (e) => e.id === 'req-experience'
  );

  if (degreeEval?.result === 'Pass' && batchEval?.result === 'Pass') {
    matchingReasons.push(
      `Matches your degree (${profile.degree}) and graduation year (${profile.graduationYear}).`
    );
  } else if (degreeEval?.result === 'Pass') {
    matchingReasons.push(`Matches your degree (${profile.degree}).`);
  } else if (batchEval?.result === 'Pass') {
    matchingReasons.push(
      `Matches your graduation year (${profile.graduationYear}).`
    );
  }

  if (branchEval?.result === 'Pass') {
    matchingReasons.push(
      `Matches your academic branch (${profile.branch || branchEval.studentValue}).`
    );
  }

  if (scoreEval?.result === 'Pass') {
    matchingReasons.push(
      `Your CGPA/academic score (${profile.academicScore}) meets the stated minimum (${scoreEval.requiredValue}).`
    );
  }

  // Record explicit mismatch explanations for failed mandatory conditions (Prompt 24 Section 5)
  for (const failed of eligibilityResult.failedMandatoryRequirements) {
    if (failed.fieldKey === 'graduationYear') {
      mismatchReasons.push(
        `Required graduation year (${failed.requiredValue}) not satisfied (your Passport lists ${failed.studentValue}).`
      );
    } else if (failed.fieldKey === 'degree') {
      mismatchReasons.push(
        `Degree restriction (${failed.requiredValue}) does not match your degree (${failed.studentValue}).`
      );
    } else if (failed.fieldKey === 'branch') {
      mismatchReasons.push(
        `Discipline restriction (${failed.requiredValue}) does not match your branch (${failed.studentValue}).`
      );
    } else if (failed.fieldKey === 'academicScore') {
      mismatchReasons.push(
        `Minimum CGPA/score (${failed.requiredValue}) not met (your recorded score is ${failed.studentValue}).`
      );
    } else if (failed.fieldKey === 'experienceMonths') {
      mismatchReasons.push(
        `Experience requirement (${failed.requiredValue}) not satisfied (your Passport lists ${failed.studentValue}).`
      );
    } else {
      mismatchReasons.push(failed.explanation);
    }
  }

  // Record missing-information explanations when outcome is `more_information_needed` or `not_evaluated`
  for (const unk of eligibilityResult.requirementEvaluations.filter(
    (e) => e.importance === 'mandatory' && !e.sourceGap && e.result === 'Unknown'
  )) {
    missingInformationReasons.push(unk.explanation);
  }

  // ---------------------------------------------------------------------------
  // Signal 1: Opportunity Category Preference
  // ---------------------------------------------------------------------------
  const mappedCategories = Array.from(
    new Set([
      ...(profile.interests || []),
      ...mapOpportunityTypesOfInterestLocal(
        profile.opportunityTypesOfInterest || []
      ),
    ])
  );
  const catMatched = mappedCategories.includes(opp.category);
  const catScore = catMatched ? weights.categoryPreferenceWeight : 0;
  signalBreakdown.push({
    signal: 'category_preference',
    label: 'Opportunity Category Fit',
    score: catScore,
    maxScore: weights.categoryPreferenceWeight,
    matchedEvidence: catMatched ? opp.category : null,
  });
  if (catMatched) {
    matchingReasons.push(
      `Relevant to your selected opportunity interest in ${opp.category.toLowerCase()}.`
    );
  }

  // ---------------------------------------------------------------------------
  // Signal 2: Career Roles, Domains & Areas of Interest
  // ---------------------------------------------------------------------------
  const rolesAndInterests = [
    ...(profile.preferredRoles || []),
    ...(profile.areasOfInterest || []),
    ...(profile.preferredIndustries || []),
  ];
  const oppCorpus = `${opp.title} ${opp.summary} ${opp.classification} ${opp.organization}`.toLowerCase();
  let matchedRoleLabel: string | null = null;
  for (const roleOrArea of rolesAndInterests) {
    const tokens = roleOrArea
      .toLowerCase()
      .split(/[\s/&,-]+/)
      .filter((t) => t.length >= 4 && !['intern', 'with', 'roles', 'and'].includes(t));
    if (tokens.some((tok) => oppCorpus.includes(tok))) {
      matchedRoleLabel = roleOrArea;
      break;
    }
  }
  const roleScore = matchedRoleLabel ? weights.careerRolesAndInterestsWeight : 0;
  signalBreakdown.push({
    signal: 'career_roles_and_interests',
    label: 'Preferred Career Role & Domain',
    score: roleScore,
    maxScore: weights.careerRolesAndInterestsWeight,
    matchedEvidence: matchedRoleLabel,
  });
  if (matchedRoleLabel) {
    matchingReasons.push(
      `Relevant to your selected career interests (${matchedRoleLabel}).`
    );
  }

  // ---------------------------------------------------------------------------
  // Signal 3: Skills Alignment (Current Skills + Skills to Learn)
  // ---------------------------------------------------------------------------
  const allUserSkills = Array.from(
    new Set([
      ...(profile.skills || []),
      ...(profile.nonTechnicalSkills || []),
      ...(profile.programmingLanguages || []),
      ...(profile.toolsAndTechnologies || []),
    ])
  );
  const reqAndPrefSkills = Array.from(
    new Set([...(opp.requiredSkills || []), ...(opp.preferredSkills || [])])
  );
  const matchedUserSkills = reqAndPrefSkills.filter((sk) =>
    allUserSkills.some((us) => us.toLowerCase() === sk.toLowerCase())
  );
  const matchedLearningSkills = reqAndPrefSkills.filter((sk) =>
    (profile.skillsToLearn || []).some(
      (ls) => ls.toLowerCase() === sk.toLowerCase()
    )
  );

  let skillScore = 0;
  if (reqAndPrefSkills.length > 0 && matchedUserSkills.length > 0) {
    const ratio = matchedUserSkills.length / reqAndPrefSkills.length;
    skillScore = Math.min(
      weights.skillsAlignmentWeight,
      Math.round(weights.skillsAlignmentWeight * Math.max(0.5, ratio))
    );
    matchingReasons.push(
      `Your skills (${matchedUserSkills.slice(0, 3).join(', ')}) align with the opportunity requirements.`
    );
  } else if (matchedLearningSkills.length > 0) {
    skillScore = Math.round(weights.skillsAlignmentWeight * 0.45);
    matchingReasons.push(
      `Features ${matchedLearningSkills.slice(0, 2).join(', ')}, which you marked as skills to learn.`
    );
  }
  signalBreakdown.push({
    signal: 'skills_alignment',
    label: 'Skills Alignment',
    score: skillScore,
    maxScore: weights.skillsAlignmentWeight,
    matchedEvidence:
      matchedUserSkills.length > 0
        ? matchedUserSkills.join(', ')
        : matchedLearningSkills.length > 0
        ? `Learning: ${matchedLearningSkills.join(', ')}`
        : null,
  });

  // ---------------------------------------------------------------------------
  // Signal 4: Academic & Education-Stage Relevance
  // ---------------------------------------------------------------------------
  let academicScore = 0;
  if (degreeEval?.result === 'Pass') {
    academicScore += Math.round(weights.academicAndStageRelevanceWeight * 0.4);
  }
  if (batchEval?.result === 'Pass') {
    academicScore += Math.round(weights.academicAndStageRelevanceWeight * 0.35);
  }
  if (stageEval?.result === 'Pass') {
    academicScore += Math.round(weights.academicAndStageRelevanceWeight * 0.25);
  }
  academicScore = Math.min(weights.academicAndStageRelevanceWeight, academicScore);
  signalBreakdown.push({
    signal: 'academic_and_stage',
    label: 'Academic & Stage Fit',
    score: academicScore,
    maxScore: weights.academicAndStageRelevanceWeight,
    matchedEvidence:
      academicScore > 0
        ? `${profile.degree || 'Degree'} · ${profile.academicStage || 'Stage'} · ${profile.graduationYear || ''}`
        : null,
  });

  // ---------------------------------------------------------------------------
  // Signal 5: Preferred Location
  // ---------------------------------------------------------------------------
  const prefLocations = profile.preferredLocations || [];
  const matchedCity = prefLocations.find(
    (city) =>
      opp.location.toLowerCase().includes(city.toLowerCase()) ||
      (city.toLowerCase().includes('pan-india') && opp.location.length > 0)
  );
  const locScore = matchedCity ? weights.locationPreferenceWeight : 0;
  signalBreakdown.push({
    signal: 'location_preference',
    label: 'Preferred Location',
    score: locScore,
    maxScore: weights.locationPreferenceWeight,
    matchedEvidence: matchedCity || null,
  });
  if (matchedCity) {
    matchingReasons.push(
      `Matches your preferred location (${opp.location}).`
    );
  }

  // ---------------------------------------------------------------------------
  // Signal 6: Work Mode Preference (Remote / Hybrid / On-site)
  // ---------------------------------------------------------------------------
  const prefModes: WorkMode[] = profile.preferredWorkModes || [];
  const modeMatched = prefModes.includes(opp.workMode);
  const modeScore = modeMatched ? weights.workModePreferenceWeight : 0;
  signalBreakdown.push({
    signal: 'work_mode_preference',
    label: 'Work Mode Preference',
    score: modeScore,
    maxScore: weights.workModePreferenceWeight,
    matchedEvidence: modeMatched ? opp.workMode : null,
  });
  if (modeMatched) {
    matchingReasons.push(
      `Matches your preferred ${opp.workMode.toLowerCase()} work mode.`
    );
  }

  // ---------------------------------------------------------------------------
  // Signal 7: Experience Level Fit
  // ---------------------------------------------------------------------------
  const expPassed = expEval?.result === 'Pass';
  const expScore = expPassed ? weights.experienceAlignmentWeight : 0;
  signalBreakdown.push({
    signal: 'experience_alignment',
    label: 'Experience Level Alignment',
    score: expScore,
    maxScore: weights.experienceAlignmentWeight,
    matchedEvidence: expPassed ? `${profile.experienceMonths} months` : null,
  });

  // ---------------------------------------------------------------------------
  // Signal 8: Career Goals & Followed Programs Alignment
  // ---------------------------------------------------------------------------
  const goalTokens = (profile.careerGoals || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 5);
  const goalMatched =
    goalTokens.some((tok) => oppCorpus.includes(tok)) ||
    (profile.followedPrograms || []).some((fp) =>
      opp.id.toLowerCase().includes(fp.replace(/^prog-/, '').toLowerCase())
    );
  const goalScore = goalMatched ? weights.careerGoalsAlignmentWeight : 0;
  signalBreakdown.push({
    signal: 'career_goals',
    label: 'Career Goals Alignment',
    score: goalScore,
    maxScore: weights.careerGoalsAlignmentWeight,
    matchedEvidence: goalMatched ? 'Aligned with stated career goals' : null,
  });

  // ---------------------------------------------------------------------------
  // Signal 9: Deadline Proximity Gentle Boost (Strictly Capped)
  // Prompt 24 Section 4: Do not rank opportunities highly merely because they are about to expire.
  // ---------------------------------------------------------------------------
  let deadlineScore = 0;
  const daysRem = deadlineMetrics.daysRemaining;
  if (
    !deadlineMetrics.isExpired &&
    daysRem !== null &&
    daysRem >= 0 &&
    daysRem <= 21 &&
    !isOpportunityUnknownDeadline(opp)
  ) {
    deadlineScore =
      daysRem <= 7
        ? weights.deadlineProximityMaxBoost
        : Math.max(1, Math.round(weights.deadlineProximityMaxBoost * 0.5));
  }
  signalBreakdown.push({
    signal: 'deadline_proximity',
    label: 'Upcoming Deadline Window',
    score: deadlineScore,
    maxScore: weights.deadlineProximityMaxBoost,
    matchedEvidence:
      deadlineScore > 0 && daysRem !== null ? `Closes in ${daysRem}d` : null,
  });

  const rawTotalScore = signalBreakdown.reduce((sum, s) => sum + s.score, 0);
  const relevanceScore = Math.max(0, Math.min(100, rawTotalScore));

  const relevanceBand: EvaluatedOpportunityRecommendation['relevanceBand'] =
    relevanceScore >= 60
      ? 'Strong Match'
      : relevanceScore >= weights.highRelevanceThreshold
      ? 'Relevant Fit'
      : 'General Track';

  // Ensure at least one truthful matching reason when eligible
  if (
    eligibilityResult.outcome === 'eligible' &&
    matchingReasons.length === 0
  ) {
    matchingReasons.push(
      'Satisfies all stated academic and eligibility requirements in your Passport.'
    );
  }

  // Determine the 4 distinct recommendation buckets (Prompt 24 Section 4):
  // Hard eligibility failures NEVER enter eligible_and_relevant or eligible_lower_relevance!
  let groupBucket: RecommendationGroupBucket = 'more_information_needed';
  if (eligibilityResult.outcome === 'potential_mismatch') {
    groupBucket = 'potential_mismatch';
  } else if (
    eligibilityResult.outcome === 'more_information_needed' ||
    eligibilityResult.outcome === 'not_evaluated'
  ) {
    groupBucket = 'more_information_needed';
  } else if (relevanceScore >= weights.highRelevanceThreshold) {
    groupBucket = 'eligible_and_relevant';
  } else {
    groupBucket = 'eligible_lower_relevance';
  }

  const isStudentRejectedOrWithdrawn =
    savedStage === 'Rejected' || savedStage === 'Withdrawn';

  return {
    opp,
    eligibilityOutcome: eligibilityResult.outcome,
    eligibilityResult,
    groupBucket,
    relevanceScore,
    relevanceBand,
    signalBreakdown,
    matchingReasons,
    mismatchReasons,
    missingInformationReasons,
    savedStage,
    isStudentRejectedOrWithdrawn,
    deadlineMetrics,
  };
}

/**
 * Evaluates and ranks an entire catalog of opportunities for a student or guest profile
 * with full safeguards (Prompt 24 Sections 4, 6, 7):
 * - Excludes rejected, archived, closed, unpublished, demo, and expired opportunities from active recommendations.
 * - Deduplicates across sources by canonical URL or normalized title+organization.
 * - Excludes opportunities marked `Withdrawn` or `Rejected` by the student from active new recommendations.
 * - Preserves `Saved` / `Preparing` / `Applied` opportunities with their accurate `savedStage`.
 * - Separates the 4 buckets (`eligibleAndRelevant`, `eligibleLowerRelevance`, `moreInformationNeeded`, `potentialMismatch`)
 *   so a high relevance score NEVER overrides a hard eligibility failure.
 */
export function buildUnifiedOpportunityRecommendations(params: {
  opportunities: OpportunityRecord[];
  profile: StudentProfile;
  applications?: TrackedApplication[];
  hiddenOpportunityIds?: string[];
  weights?: Partial<RelevanceRankingWeights>;
  referenceDate?: Date | string;
}): UnifiedRecommendationCatalogSummary {
  const {
    opportunities,
    profile,
    applications = [],
    hiddenOpportunityIds = [],
    weights,
    referenceDate,
  } = params;

  const seenCanonicalKeys = new Set<string>();
  const evaluatedItems: EvaluatedOpportunityRecommendation[] = [];

  for (const opp of opportunities) {
    if (!opp || !opp.id) continue;
    // Safeguard 1: Exclude unpublished, rejected, archived, closed, demo, and user-hidden records
    if (opp.status !== 'published') continue;
    if (opp.isDemoData) continue;
    if (hiddenOpportunityIds.includes(opp.id)) continue;
    if (
      opp.verificationStatus === 'rejected' ||
      opp.lifecycleState === 'rejected' ||
      opp.lifecycleState === 'archived' ||
      opp.lifecycleState === 'closed' ||
      opp.lifecycleState === 'expired' ||
      opp.deadlineType === 'Closed'
    ) {
      continue;
    }

    const dlMetrics = getDeadlineMetrics(opp.deadline, referenceDate);
    if (dlMetrics.isExpired) continue;

    // Safeguard 2: Avoid duplicate recommendations across sources
    const dedupKey = `${(opp.organization || '').trim().toLowerCase()}::${(
      opp.title || ''
    )
      .trim()
      .toLowerCase()}`;
    if (seenCanonicalKeys.has(opp.id) || seenCanonicalKeys.has(dedupKey)) {
      continue;
    }
    seenCanonicalKeys.add(opp.id);
    seenCanonicalKeys.add(dedupKey);

    const trackedApp = applications.find((a) => a.opportunityId === opp.id);

    const rec = evaluateOpportunityRelevanceAndExplanation({
      opp,
      profile,
      savedStage: trackedApp?.stage,
      weights,
      referenceDate,
    });

    evaluatedItems.push(rec);
  }

  // Deterministic comparator within each bucket:
  // 1. Relevance score descending
  // 2. Mandatory passed count descending
  // 3. Valid upcoming deadline ascending (without letting expiring items jump ahead of higher relevance)
  // 4. Lexical opportunity ID tie-breaker
  const compareRecommendations = (
    a: EvaluatedOpportunityRecommendation,
    b: EvaluatedOpportunityRecommendation
  ): number => {
    if (b.relevanceScore !== a.relevanceScore) {
      return b.relevanceScore - a.relevanceScore;
    }
    if (
      b.eligibilityResult.mandatoryPassedCount !==
      a.eligibilityResult.mandatoryPassedCount
    ) {
      return (
        b.eligibilityResult.mandatoryPassedCount -
        a.eligibilityResult.mandatoryPassedCount
      );
    }
    const daysA = a.deadlineMetrics.daysRemaining ?? 999;
    const daysB = b.deadlineMetrics.daysRemaining ?? 999;
    if (daysA !== daysB) return daysA - daysB;
    return a.opp.id.localeCompare(b.opp.id);
  };

  // Safeguard 3: Do not recommend opportunities already marked Withdrawn or Rejected by the student as active recommendations
  const activeRecommendations = evaluatedItems.filter(
    (item) => !item.isStudentRejectedOrWithdrawn
  );

  const eligibleAndRelevant = activeRecommendations
    .filter((i) => i.groupBucket === 'eligible_and_relevant')
    .sort(compareRecommendations);

  const eligibleLowerRelevance = activeRecommendations
    .filter((i) => i.groupBucket === 'eligible_lower_relevance')
    .sort(compareRecommendations);

  const moreInformationNeeded = activeRecommendations
    .filter((i) => i.groupBucket === 'more_information_needed')
    .sort(compareRecommendations);

  const potentialMismatch = activeRecommendations
    .filter((i) => i.groupBucket === 'potential_mismatch')
    .sort(compareRecommendations);

  const allRankedItems = [
    ...eligibleAndRelevant,
    ...eligibleLowerRelevance,
    ...moreInformationNeeded,
    ...potentialMismatch,
  ];

  const isGuestOrIncompleteProfile =
    !profile.uid ||
    profile.uid === 'guest' ||
    !profile.onboardingCompleted ||
    !profile.degree ||
    !profile.graduationYear;

  let profileCompletenessMessage: string | null = null;
  if (!profile.degree || !profile.graduationYear || !profile.academicStage) {
    profileCompletenessMessage =
      'Complete your Education section in the Eligibility Passport to unlock deterministic eligibility checks.';
  } else if (moreInformationNeeded.length > 0) {
    const firstMissing = moreInformationNeeded[0]?.eligibilityResult.missingInformation[0];
    if (firstMissing) {
      profileCompletenessMessage = `Add your ${firstMissing.label.toLowerCase()} in the Eligibility Passport to verify ${moreInformationNeeded.length} additional opportunity requirement(s).`;
    }
  }

  const eligibleItems = [...eligibleAndRelevant, ...eligibleLowerRelevance];
  const closingSoonEligibleCount = eligibleItems.filter(
    (i) =>
      i.deadlineMetrics.daysRemaining !== null &&
      i.deadlineMetrics.daysRemaining >= 0 &&
      i.deadlineMetrics.daysRemaining <= 14 &&
      !isOpportunityRollingDeadline(i.opp) &&
      !isOpportunityUnknownDeadline(i.opp)
  ).length;

  const recentlyAddedEligibleCount = eligibleItems.filter(
    (i) => (i.opp.discoveryDelayHours ?? 5) <= 2.5 || Boolean(i.opp.firstDiscoveredAt)
  ).length;

  return {
    totalEvaluated: activeRecommendations.length,
    eligibleCount: eligibleItems.length,
    strongMatchesCount: eligibleAndRelevant.length,
    eligibleLowerRelevanceCount: eligibleLowerRelevance.length,
    moreInformationNeededCount: moreInformationNeeded.length,
    potentialMismatchCount: potentialMismatch.length,
    notEvaluatedCount: activeRecommendations.filter(
      (i) => i.eligibilityOutcome === 'not_evaluated'
    ).length,
    closingSoonEligibleCount,
    recentlyAddedEligibleCount,
    groups: {
      eligibleAndRelevant,
      eligibleLowerRelevance,
      moreInformationNeeded,
      potentialMismatch,
    },
    allRankedItems,
    isGuestOrIncompleteProfile,
    profileCompletenessMessage,
  };
}
