/**
 * MaukaLoop — Student Dashboard & Opportunity Radar Shared Selectors (Prompt 12)
 *
 * Centralizes deterministic, data-honest selectors for:
 * 1. Upcoming deadlines ("Closing Soon") — strictly valid, non-expired, fixed upcoming dates.
 * 2. Personalized recommendations — separates Interest Relevance from Eligibility Assessment
 *    and Application Status, with truthful explanation bullets and missing-field links.
 * 3. Newly discovered opportunities — strictly backed by genuine verification/discovery timestamps.
 * 4. Priority actions — computed from real deadlines, saved items, tracker stages, and missing Passport fields.
 * 5. Upcoming timeline items — explicitly distinguishes Application Deadlines, Opportunity Start Dates,
 *    Personal Reminders, and Annual Program Cycles.
 * 6. Application tracker progress summary — uses canonical ApplicationStage values.
 * 7. Cloud + Local Profile Merge — prevents partial 20-field Firestore profiles from overwriting
 *    richer local Extended Passport fields while isolating guest vs. authenticated user data.
 */

import {
  OpportunityRecord,
  StudentProfile,
  TrackedApplication,
  RecurringProgram,
  EligibilityAssessment,
  PassportEligibilityState,
  ApplicationStage,
  OpportunityCategory,
  EMPTY_STUDENT_PROFILE, withoutDemoPassport,
  RECURRING_PROGRAMS,
  evaluateEligibility,
  getDeadlineMetrics,
} from '@/lib/opportunities-data';
import {
  isOpportunityUnknownDeadline,
  isOpportunityRollingDeadline,
} from '@/lib/discovery/filters';
import { parseVerificationTimestampScore } from '@/lib/discovery/sorting';
import {
  PassportSectionId,
  calculatePassportCompleteness,
  mapOpportunityTypesToCategories,
  normalizeStudentPassport,
  buildUnifiedOpportunityRecommendations,
  evaluateOpportunityRelevanceAndExplanation,
  type CanonicalEligibilityOutcome,
  type RecommendationGroupBucket,
  type UnifiedRecommendationCatalogSummary,
} from '@/lib/passport/passport-engine';
import type { PersonalReminder } from '@/lib/tracker/tracker-calendar-engine';

// ============================================================================
// 1. CLOUD VS. LOCAL PROFILE SYNCHRONIZATION & MERGE GOVERNANCE
// ============================================================================

/**
 * The 20 fields explicitly permitted by `/users/{userId}` in `firestore.rules`.
 */
export const CLOUD_SYNCHRONIZED_PROFILE_FIELDS = [
  'uid',
  'displayName',
  'email',
  'academicStage',
  'degree',
  'branch',
  'institution',
  'graduationYear',
  'experienceMonths',
  'skills',
  'interests',
  'preferredLocations',
  'preferredWorkModes',
  'qualifiedExams',
  'digestFrequency',
  'quietHours',
  'followedPrograms',
  'hiddenOpportunityIds',
  'onboardingCompleted',
] as const;

/**
 * Extended Eligibility Passport fields stored locally in `localStorage` (`maukaloop_v2_guest_profile`
 * and user-scoped storage) because `firestore.rules` enforces a strict 20-key `hasOnly` whitelist.
 */
export const LOCAL_ONLY_EXTENDED_PROFILE_FIELDS = [
  'educationStatus',
  'highestQualification',
  'courseName',
  'currentSemester',
  'academicScore',
  'academicScoreType',
  'academicAchievements',
  'nonTechnicalSkills',
  'programmingLanguages',
  'toolsAndTechnologies',
  'areasOfInterest',
  'skillsToLearn',
  'portfolioUrl',
  'githubUrl',
  'linkedInUrl',
  'experienceSummary',
  'certifications',
  'opportunityTypesOfInterest',
  'preferredIndustries',
  'preferredRoles',
  'careerGoals',
  'willingToRelocate',
  'graduationTimeline',
  'experienceLevel',
  'deadlineReminderPreferences',
  'nationalityEligibility',
  'ageRangeEligibility',
  'genderEligibility',
  'incomeBracketEligibility',
  'lastUpdatedAt',
  'headline',
  'homeState',
  'country',
  'timezone',
  'dateFormat',
  'timeFormat',
  'quietHoursEnabled',
  'quietHoursStart',
  'quietHoursEnd',
  'browserAlertsState',
  'notificationCategories',
  'profileVisibility',
  'publicProfileFields',
  'activeBacklogsCount',
  'ageYears',
] as const;

/**
 * Safely merges a partial 20-field cloud profile from Firestore with a richer local StudentProfile.
 * - Never associates guest or another user's local data with a different authenticated user.
 * - Never overwrites richer local extended Passport fields (`academicScore`, `skillsToLearn`,
 *   `preferredRoles`, `opportunityTypesOfInterest`, etc.) with undefined when Firestore snapshot arrives.
 * - Preserves non-empty local arrays/strings if the cloud document has empty defaults.
 */
export function mergeCloudAndLocalProfile(
  cloudData: Partial<StudentProfile> | null | undefined,
  localProfile: StudentProfile | null | undefined,
  authenticatedUid: string
): StudentProfile {
  if (!cloudData && !localProfile) {
    return { ...EMPTY_STUDENT_PROFILE, uid: authenticatedUid };
  }

  // Guard: If localProfile belongs to a DIFFERENT authenticated user (not 'guest' and not authenticatedUid),
  // discard localProfile so User A's local data never leaks into User B's account.
  const canUseLocalExtended =
    Boolean(localProfile) &&
    (!localProfile?.uid ||
      localProfile.uid === 'guest' ||
      localProfile.uid === authenticatedUid);

  const safeLocal = canUseLocalExtended && localProfile ? withoutDemoPassport(localProfile) : null;

  if (!cloudData) {
    return normalizeStudentPassport({
      ...(safeLocal || EMPTY_STUDENT_PROFILE),
      uid: authenticatedUid,
    });
  }

  // Start with safe local extended fields (if allowed for this user), then overlay cloud fields,
  // while protecting non-empty local values from being wiped by blank cloud fallbacks.
  const merged: StudentProfile = normalizeStudentPassport({
    ...(safeLocal || {}),
    ...cloudData,
    uid: authenticatedUid,
  });

  if (safeLocal) {
    for (const key of LOCAL_ONLY_EXTENDED_PROFILE_FIELDS) {
      const localVal = safeLocal[key];
      const cloudVal = cloudData[key];
      if (cloudVal === undefined && localVal !== undefined) {
        (merged as unknown as Record<string, unknown>)[key] = localVal;
      }
    }

    // If cloud skills or interests are empty but local has richer entries from the same user/guest migration
    if (
      (!cloudData.skills || cloudData.skills.length === 0) &&
      safeLocal.skills &&
      safeLocal.skills.length > 0
    ) {
      merged.skills = safeLocal.skills;
    }
    if (
      (!cloudData.interests || cloudData.interests.length === 0) &&
      safeLocal.interests &&
      safeLocal.interests.length > 0
    ) {
      merged.interests = safeLocal.interests;
    }
  }

  return merged;
}

// ============================================================================
// 2. CANONICAL PUBLISHED OPPORTUNITY FILTER
// ============================================================================

/**
 * Returns strictly published, non-demo, deduplicated public opportunities.
 */
export function getCanonicalPublishedOpportunities(
  opportunities: OpportunityRecord[]
): OpportunityRecord[] {
  const seenIds = new Set<string>();
  const result: OpportunityRecord[] = [];

  for (const opp of opportunities) {
    if (!opp || !opp.id) continue;
    if (opp.status !== 'published') continue;
    if (opp.isDemoData) continue;
    if (seenIds.has(opp.id)) continue;
    seenIds.add(opp.id);
    result.push(opp);
  }

  return result;
}

// ============================================================================
// 3. OPPORTUNITIES CLOSING SOON SELECTOR
// ============================================================================

export interface ClosingSoonOpportunityItem {
  opp: OpportunityRecord;
  deadlineMetrics: {
    daysRemaining: number;
    label: string;
    isClosingSoon: boolean;
    isExpired: boolean;
  };
  eligibility: EligibilityAssessment;
  passportState: PassportEligibilityState;
  savedStage?: ApplicationStage;
  hasVerifiedCompensation: boolean;
}

/**
 * Identifies opportunities with valid, upcoming fixed deadlines.
 * - Excludes expired opportunities.
 * - Excludes rolling deadlines and unknown/tentative/historically estimated deadlines.
 * - Sorts by closest valid upcoming deadline (`daysRemaining` ascending).
 */
export function selectClosingSoonOpportunities(params: {
  opportunities: OpportunityRecord[];
  profile: StudentProfile;
  applications: TrackedApplication[];
  maxDaysWindow?: number;
  limit?: number;
  referenceDate?: Date | string;
}): ClosingSoonOpportunityItem[] {
  const {
    opportunities,
    profile,
    applications,
    maxDaysWindow = 30,
    limit = 6,
    referenceDate,
  } = params;

  const published = getCanonicalPublishedOpportunities(opportunities);
  const items: ClosingSoonOpportunityItem[] = [];

  for (const opp of published) {
    if (isOpportunityUnknownDeadline(opp) || isOpportunityRollingDeadline(opp)) {
      continue;
    }
    if (
      opp.deadlineType === 'Closed' ||
      opp.deadlineType === 'Historically estimated' ||
      String(opp.deadlineType || '')
        .toLowerCase()
        .includes('estimated') ||
      opp.lifecycleState === 'closed' ||
      opp.lifecycleState === 'expired'
    ) {
      continue;
    }

    const metrics = getDeadlineMetrics(opp.deadline, referenceDate);
    if (
      metrics.isExpired ||
      metrics.daysRemaining === null ||
      metrics.daysRemaining < 0 ||
      metrics.daysRemaining > maxDaysWindow
    ) {
      continue;
    }

    const eligibility = evaluateEligibility(opp, profile);
    const passportState: PassportEligibilityState =
      eligibility.passportState ||
      (eligibility.status === 'Eligible'
        ? 'Likely eligible'
        : eligibility.status === 'Not eligible'
        ? 'Potential mismatch'
        : 'More information needed');

    const savedApp = applications.find((a) => a.opportunityId === opp.id);
    const rawComp = (opp.compensation || '').trim();
    const hasVerifiedCompensation = Boolean(
      rawComp.length > 0 &&
        !rawComp.toLowerCase().includes('unknown') &&
        !rawComp.toLowerCase().includes('not specified')
    );

    items.push({
      opp,
      deadlineMetrics: {
        daysRemaining: metrics.daysRemaining,
        label: metrics.label,
        isClosingSoon: metrics.isClosingSoon,
        isExpired: metrics.isExpired,
      },
      eligibility,
      passportState,
      savedStage: savedApp?.stage,
      hasVerifiedCompensation,
    });
  }

  items.sort((a, b) => {
    if (a.deadlineMetrics.daysRemaining !== b.deadlineMetrics.daysRemaining) {
      return a.deadlineMetrics.daysRemaining - b.deadlineMetrics.daysRemaining;
    }
    const rankState = (s: PassportEligibilityState) =>
      s === 'Likely eligible'
        ? 0
        : s === 'More information needed'
        ? 1
        : s === 'Not evaluated'
        ? 2
        : 3;
    const stateDiff = rankState(a.passportState) - rankState(b.passportState);
    if (stateDiff !== 0) return stateDiff;
    return a.opp.id.localeCompare(b.opp.id);
  });

  return items.slice(0, limit);
}

// ============================================================================
// 4. PERSONALIZED RECOMMENDATIONS SELECTOR
// ============================================================================

export interface PersonalizedRecommendationItem {
  opp: OpportunityRecord;
  /**
   * 1. Interest relevance: Why this opportunity matches the student's goals/interests/preferences.
   *    Never conflated with eligibility assessment.
   */
  interestRelevanceReasons: string[];
  interestRelevanceLevel: 'High interest fit' | 'Moderate interest fit' | 'General discovery';
  relevanceScore?: number;
  relevanceBand?: 'Strong Match' | 'Relevant Fit' | 'General Track';
  /**
   * 2. Eligibility assessment: Evaluated strictly against the saved Passport using evaluateEligibility.
   */
  eligibility: EligibilityAssessment;
  passportState: PassportEligibilityState;
  eligibilityOutcome?: CanonicalEligibilityOutcome;
  groupBucket?: RecommendationGroupBucket;
  matchingReasons?: string[];
  mismatchReasons?: string[];
  missingInformationReasons?: string[];
  /**
   * Truthful explanation bullets combining interest fit and eligibility verification notes.
   */
  whyRecommended: string[];
  /**
   * If a missing Passport field prevents full eligibility assessment, links to the exact section.
   */
  missingFieldPrompt?: {
    message: string;
    sectionId: PassportSectionId;
  };
  /**
   * 3. Application status: The student's own progress toward applying.
   */
  savedStage?: ApplicationStage;
  deadlineMetrics: ReturnType<typeof getDeadlineMetrics>;
}

export interface PersonalizedRecommendationsResult {
  items: PersonalizedRecommendationItem[];
  potentialMismatchItems?: PersonalizedRecommendationItem[];
  catalogSummary?: UnifiedRecommendationCatalogSummary;
  hasSufficientProfileForPersonalization: boolean;
  personalizationStatusMessage: string | null;
}

/**
 * Computes personalized opportunity recommendations while strictly separating:
 * 1. Interest Relevance
 * 2. Eligibility Assessment ('Likely eligible' | 'More information needed' | 'Potential mismatch' | 'Not evaluated')
 * 3. Application Status
 */
export function selectPersonalizedRecommendations(params: {
  opportunities: OpportunityRecord[];
  profile: StudentProfile;
  applications: TrackedApplication[];
  limit?: number;
  referenceDate?: Date | string;
}): PersonalizedRecommendationsResult {
  const { opportunities, profile, applications, limit = 6, referenceDate } = params;
  const published = getCanonicalPublishedOpportunities(opportunities);

  const hasCoreEducation = Boolean(
    profile.degree &&
      profile.degree.trim() &&
      profile.branch &&
      profile.branch.trim() &&
      profile.graduationYear
  );
  const allUserSkills = Array.from(
    new Set([
      ...(profile.skills || []),
      ...(profile.programmingLanguages || []),
      ...(profile.toolsAndTechnologies || []),
    ])
  );
  const mappedCategoryInterests: OpportunityCategory[] = Array.from(
    new Set([
      ...(profile.interests || []),
      ...mapOpportunityTypesToCategories(
        profile.opportunityTypesOfInterest || []
      ),
    ])
  );

  const hasInterestsOrSkills =
    allUserSkills.length > 0 || mappedCategoryInterests.length > 0;
  const hasSufficientProfileForPersonalization =
    Boolean(profile.onboardingCompleted) &&
    hasCoreEducation &&
    hasInterestsOrSkills;

  let personalizationStatusMessage: string | null = null;
  if (!hasCoreEducation || !profile.onboardingCompleted) {
    personalizationStatusMessage =
      'Personalization is limited until your profile is complete. Add your education, skills, and goals in your Eligibility Passport.';
  } else if (!hasInterestsOrSkills) {
    personalizationStatusMessage =
      'Add your skills and opportunity interests in your Eligibility Passport to sharpen recommendations.';
  }

  const candidateItems: {
    item: PersonalizedRecommendationItem;
    interestPoints: number;
    eligRank: number;
    daysRemaining: number;
  }[] = [];

  for (const opp of published) {
    const deadlineMetrics = getDeadlineMetrics(opp.deadline, referenceDate);
    if (
      deadlineMetrics.isExpired ||
      opp.deadlineType === 'Closed' ||
      opp.lifecycleState === 'closed' ||
      opp.lifecycleState === 'expired'
    ) {
      continue;
    }

    const savedApp = applications.find((a) => a.opportunityId === opp.id);
    // Prompt 24 Section 7: Do not recommend opportunities already marked Withdrawn or Rejected by the student as new recommendations
    if (savedApp?.stage === 'Withdrawn' || savedApp?.stage === 'Rejected') {
      continue;
    }

    const eligibility = evaluateEligibility(opp, profile);
    const passportState: PassportEligibilityState =
      eligibility.passportState ||
      (eligibility.status === 'Eligible'
        ? 'Likely eligible'
        : eligibility.status === 'Not eligible'
        ? 'Potential mismatch'
        : 'More information needed');

    // Exclude hard eligibility mismatches from primary "Recommended for you"
    if (passportState === 'Potential mismatch') {
      continue;
    }

    const interestRelevanceReasons: string[] = [];
    const whyRecommended: string[] = [];
    let interestPoints = 0;

    // A. Category / Opportunity Type Interest Match
    if (mappedCategoryInterests.includes(opp.category)) {
      interestPoints += 30;
      const reason = `Matches your interest in ${opp.category.toLowerCase()}.`;
      interestRelevanceReasons.push(reason);
      whyRecommended.push(reason);
    }

    // B. Preferred Roles / Areas of Interest Match
    const preferredRolesAndAreas = [
      ...(profile.preferredRoles || []),
      ...(profile.areasOfInterest || []),
      ...(profile.preferredIndustries || []),
    ];
    const oppTextLower = `${opp.title} ${opp.summary} ${opp.classification}`.toLowerCase();
    for (const roleOrArea of preferredRolesAndAreas) {
      const keywords = roleOrArea
        .toLowerCase()
        .split(/[\s/&,-]+/)
        .filter((k) => k.length >= 4 && !['intern', 'with', 'roles'].includes(k));
      if (keywords.some((kw) => oppTextLower.includes(kw))) {
        interestPoints += 20;
        const reason = `Matches your interest in ${roleOrArea.toLowerCase()}.`;
        if (!interestRelevanceReasons.includes(reason)) {
          interestRelevanceReasons.push(reason);
          whyRecommended.push(reason);
        }
        break;
      }
    }

    // C. Skills User Has Match
    const matchedSkills = (opp.requiredSkills || []).filter((reqSkill) =>
      allUserSkills.some((us) => us.toLowerCase() === reqSkill.toLowerCase())
    );
    if (matchedSkills.length > 0) {
      interestPoints += Math.min(25, matchedSkills.length * 10);
      const reason = `Aligns with your skills in ${matchedSkills.slice(0, 3).join(', ')}.`;
      interestRelevanceReasons.push(reason);
      whyRecommended.push(reason);
    }

    // D. Skills User Wants to Learn Match (kept strictly distinct from eligibility!)
    const matchedLearningSkills = (opp.requiredSkills || []).filter((reqSkill) =>
      (profile.skillsToLearn || []).some(
        (learn) => learn.toLowerCase() === reqSkill.toLowerCase()
      )
    );
    if (matchedLearningSkills.length > 0) {
      interestPoints += 12;
      const reason = `Features ${matchedLearningSkills.slice(0, 2).join(', ')}, which you marked as skills to learn.`;
      interestRelevanceReasons.push(reason);
      whyRecommended.push(reason);
    }

    // E. Graduation Year & Stage Verification Explanations (from actual Passport & opportunity data)
    if (
      profile.graduationYear &&
      (opp.eligibleBatches || []).includes(profile.graduationYear)
    ) {
      whyRecommended.push(
        `Your graduation year (${profile.graduationYear}) matches the stated requirement.`
      );
    }

    // F. Work Mode & Location Preferences Match
    if (
      profile.preferredWorkModes &&
      profile.preferredWorkModes.includes(opp.workMode)
    ) {
      interestPoints += 10;
      const modeReason = `Matches your preferred ${opp.workMode.toLowerCase()} work mode.`;
      interestRelevanceReasons.push(modeReason);
      if (whyRecommended.length < 3) {
        whyRecommended.push(modeReason);
      }
    } else if (
      profile.preferredLocations &&
      profile.preferredLocations.some((city) =>
        opp.location.toLowerCase().includes(city.toLowerCase())
      )
    ) {
      interestPoints += 10;
      const locReason = `Located in your preferred location (${opp.location}).`;
      interestRelevanceReasons.push(locReason);
      if (whyRecommended.length < 3) {
        whyRecommended.push(locReason);
      }
    }

    // G. Missing Passport field check (when passportState === 'More information needed' or 'Not evaluated')
    let missingFieldPrompt: PersonalizedRecommendationItem['missingFieldPrompt'];
    const confirmReason = eligibility.reasons.find((r) => r.passed === 'confirm');
    if (confirmReason) {
      let sectionId: PassportSectionId = 'education';
      let conciseMissingMsg = confirmReason.explanation;

      if (confirmReason.fieldKey === 'academicScore') {
        sectionId = 'education';
        conciseMissingMsg =
          'Could be relevant, but your academic score is missing.';
      } else if (confirmReason.fieldKey === 'academicStage') {
        sectionId = 'education';
        conciseMissingMsg =
          'Could be relevant, but your academic year is missing.';
      } else if (confirmReason.fieldKey === 'graduationYear') {
        sectionId = 'education';
        conciseMissingMsg =
          'Could be relevant, but your graduation year is missing.';
      } else if (confirmReason.fieldKey === 'degree' || confirmReason.fieldKey === 'branch') {
        sectionId = 'education';
        conciseMissingMsg =
          'Could be relevant, but your degree or branch is missing.';
      } else if (
        confirmReason.fieldKey === 'skills' ||
        confirmReason.fieldKey === 'qualifiedExams' ||
        confirmReason.fieldKey === 'experienceMonths'
      ) {
        sectionId = 'skills';
        conciseMissingMsg = confirmReason.explanation;
      }

      missingFieldPrompt = {
        message: conciseMissingMsg,
        sectionId,
      };
      if (!whyRecommended.includes(conciseMissingMsg)) {
        whyRecommended.push(conciseMissingMsg);
      }
    }

    if (whyRecommended.length === 0) {
      whyRecommended.push(
        'Open, source-verified opportunity accepting applications now.'
      );
    }

    const interestRelevanceLevel: PersonalizedRecommendationItem['interestRelevanceLevel'] =
      interestPoints >= 35
        ? 'High interest fit'
        : interestPoints >= 15
        ? 'Moderate interest fit'
        : 'General discovery';

    const eligRank =
      passportState === 'Likely eligible'
        ? 0
        : passportState === 'More information needed'
        ? 1
        : 2;

    const unifiedEval = evaluateOpportunityRelevanceAndExplanation({
      opp,
      profile,
      savedStage: savedApp?.stage,
      referenceDate,
    });

    candidateItems.push({
      item: {
        opp,
        interestRelevanceReasons,
        interestRelevanceLevel,
        relevanceScore: unifiedEval.relevanceScore,
        relevanceBand: unifiedEval.relevanceBand,
        eligibility,
        passportState,
        eligibilityOutcome: unifiedEval.eligibilityOutcome,
        groupBucket: unifiedEval.groupBucket,
        matchingReasons: unifiedEval.matchingReasons,
        mismatchReasons: unifiedEval.mismatchReasons,
        missingInformationReasons: unifiedEval.missingInformationReasons,
        whyRecommended: whyRecommended.slice(0, 3),
        missingFieldPrompt,
        savedStage: savedApp?.stage,
        deadlineMetrics,
      },
      interestPoints: Math.max(interestPoints, unifiedEval.relevanceScore),
      eligRank,
      daysRemaining: deadlineMetrics.daysRemaining ?? 999,
    });
  }

  candidateItems.sort((a, b) => {
    // Sort primarily by eligibility state (Eligible first, then More Info Needed) + relevance + upcoming deadline
    if (a.eligRank !== b.eligRank) return a.eligRank - b.eligRank;
    if (b.interestPoints !== a.interestPoints) {
      return b.interestPoints - a.interestPoints;
    }
    if (a.daysRemaining !== b.daysRemaining) {
      return a.daysRemaining - b.daysRemaining;
    }
    return a.item.opp.id.localeCompare(b.item.opp.id);
  });

  const catalogSummary = buildUnifiedOpportunityRecommendations({
    opportunities: published,
    profile,
    applications,
    hiddenOpportunityIds: profile.hiddenOpportunityIds || [],
    referenceDate,
  });

  const potentialMismatchItems: PersonalizedRecommendationItem[] =
    catalogSummary.groups.potentialMismatch.slice(0, 4).map((m) => ({
      opp: m.opp,
      interestRelevanceReasons: m.matchingReasons,
      interestRelevanceLevel:
        m.relevanceBand === 'Strong Match'
          ? 'High interest fit'
          : m.relevanceBand === 'Relevant Fit'
          ? 'Moderate interest fit'
          : 'General discovery',
      relevanceScore: m.relevanceScore,
      relevanceBand: m.relevanceBand,
      eligibility: evaluateEligibility(m.opp, profile),
      passportState: 'Potential mismatch',
      eligibilityOutcome: 'potential_mismatch',
      groupBucket: 'potential_mismatch',
      matchingReasons: m.matchingReasons,
      mismatchReasons: m.mismatchReasons,
      missingInformationReasons: m.missingInformationReasons,
      whyRecommended: m.mismatchReasons.slice(0, 2),
      savedStage: m.savedStage,
      deadlineMetrics: m.deadlineMetrics,
    }));

  return {
    items: candidateItems.slice(0, limit).map((c) => c.item),
    potentialMismatchItems,
    catalogSummary,
    hasSufficientProfileForPersonalization,
    personalizationStatusMessage,
  };
}

// ============================================================================
// 5. NEWLY DISCOVERED OPPORTUNITIES SELECTOR
// ============================================================================

export interface NewlyDiscoveredOpportunityItem {
  opp: OpportunityRecord;
  verifiedTimestampMs: number;
  verifiedTimestampLabel: string;
  discoveryDelayHours: number | null;
  eligibility: EligibilityAssessment;
  passportState: PassportEligibilityState;
  savedStage?: ApplicationStage;
  deadlineMetrics: ReturnType<typeof getDeadlineMetrics>;
}

export interface NewlyDiscoveredResult {
  items: NewlyDiscoveredOpportunityItem[];
  hasReliableTimestamps: boolean;
  sectionTitle: 'Newly discovered opportunities' | 'Explore opportunities';
  sectionSubtitle: string;
}

/**
 * Identifies recently added/verified opportunities strictly from genuine timestamps
 * (`firstDiscoveredAt`, `lastVerifiedAt`, `lastChecked`).
 * Never manufactures timestamps. If no reliable timestamps exist, returns
 * `hasReliableTimestamps: false` and a neutral `"Explore opportunities"` title.
 */
export function selectNewlyDiscoveredOpportunities(params: {
  opportunities: OpportunityRecord[];
  profile: StudentProfile;
  applications: TrackedApplication[];
  limit?: number;
  referenceDate?: Date | string;
}): NewlyDiscoveredResult {
  const { opportunities, profile, applications, limit = 4, referenceDate } = params;
  const published = getCanonicalPublishedOpportunities(opportunities);

  const withTimestamps: NewlyDiscoveredOpportunityItem[] = [];

  for (const opp of published) {
    const deadlineMetrics = getDeadlineMetrics(opp.deadline, referenceDate);
    if (
      deadlineMetrics.isExpired ||
      opp.deadlineType === 'Closed' ||
      opp.lifecycleState === 'closed' ||
      opp.lifecycleState === 'expired'
    ) {
      continue;
    }

    const tsScore = parseVerificationTimestampScore(
      opp.firstDiscoveredAt || opp.lastVerifiedAt,
      opp.lastChecked
    );

    if (tsScore <= 0) {
      continue;
    }

    const eligibility = evaluateEligibility(opp, profile);
    const passportState: PassportEligibilityState =
      eligibility.passportState ||
      (eligibility.status === 'Eligible'
        ? 'Likely eligible'
        : eligibility.status === 'Not eligible'
        ? 'Potential mismatch'
        : 'More information needed');
    const savedApp = applications.find((a) => a.opportunityId === opp.id);

    withTimestamps.push({
      opp,
      verifiedTimestampMs: tsScore,
      verifiedTimestampLabel:
        opp.firstDiscoveredAt || opp.lastVerifiedAt || opp.lastChecked,
      discoveryDelayHours:
        typeof opp.discoveryDelayHours === 'number'
          ? opp.discoveryDelayHours
          : null,
      eligibility,
      passportState,
      savedStage: savedApp?.stage,
      deadlineMetrics,
    });
  }

  if (withTimestamps.length === 0) {
    // Fallback when no records have reliable timestamps: do not falsely label as newly discovered
    const fallbackItems: NewlyDiscoveredOpportunityItem[] = published
      .filter((opp) => !getDeadlineMetrics(opp.deadline, referenceDate).isExpired)
      .slice(0, limit)
      .map((opp) => {
        const eligibility = evaluateEligibility(opp, profile);
        const passportState: PassportEligibilityState =
          eligibility.passportState ||
          (eligibility.status === 'Eligible'
            ? 'Likely eligible'
            : eligibility.status === 'Not eligible'
            ? 'Potential mismatch'
            : 'More information needed');
        return {
          opp,
          verifiedTimestampMs: 0,
          verifiedTimestampLabel: 'Timestamp not listed',
          discoveryDelayHours: null,
          eligibility,
          passportState,
          savedStage: applications.find((a) => a.opportunityId === opp.id)
            ?.stage,
          deadlineMetrics: getDeadlineMetrics(opp.deadline, referenceDate),
        };
      });

    return {
      items: fallbackItems,
      hasReliableTimestamps: false,
      sectionTitle: 'Explore opportunities',
      sectionSubtitle:
        'Browse verified opportunities across internships, research, scholarships, and fellowships.',
    };
  }

  withTimestamps.sort((a, b) => {
    if (b.verifiedTimestampMs !== a.verifiedTimestampMs) {
      return b.verifiedTimestampMs - a.verifiedTimestampMs;
    }
    const delayA = a.discoveryDelayHours ?? 999;
    const delayB = b.discoveryDelayHours ?? 999;
    if (delayA !== delayB) return delayA - delayB;
    return a.opp.id.localeCompare(b.opp.id);
  });

  return {
    items: withTimestamps.slice(0, limit),
    hasReliableTimestamps: true,
    sectionTitle: 'Newly discovered opportunities',
    sectionSubtitle:
      'Recently verified listings ordered by official source check timestamp.',
  };
}

// ============================================================================
// 6. PRIORITY ACTIONS SELECTOR
// ============================================================================

export type PriorityActionType =
  | 'urgent_tracked_deadline'
  | 'approaching_matching_deadline'
  | 'saved_not_applied'
  | 'missing_passport_field'
  | 'application_status_update'
  | 'newly_discovered_match';

export interface DashboardPriorityAction {
  id: string;
  type: PriorityActionType;
  urgency: 'high' | 'medium' | 'normal';
  title: string;
  description: string;
  ctaLabel: string;
  targetOpportunityId?: string;
  targetPassportSection?: PassportSectionId;
  targetNavTab?: 'discover' | 'tracker' | 'passport';
}

/**
 * Generates compact, genuine priority actions strictly supported by underlying data.
 * Never fabricates tasks or notifications.
 */
export function selectPriorityActions(params: {
  opportunities: OpportunityRecord[];
  profile: StudentProfile;
  applications: TrackedApplication[];
  maxActions?: number;
  referenceDate?: Date | string;
}): DashboardPriorityAction[] {
  const { opportunities, profile, applications, maxActions = 4, referenceDate } = params;
  const actions: DashboardPriorityAction[] = [];
  const published = getCanonicalPublishedOpportunities(opportunities);

  // 1. Saved / In-Progress opportunity with an approaching deadline (<= 10 days) not yet applied
  const preSubmissionStages: ApplicationStage[] = [
    'Saved',
    'Interested',
    'Preparing',
  ];
  const urgentSaved = applications
    .filter((app) => preSubmissionStages.includes(app.stage))
    .map((app) => ({
      app,
      metrics: getDeadlineMetrics(app.deadline, referenceDate),
    }))
    .filter(
      (item) =>
        !item.metrics.isExpired &&
        item.metrics.daysRemaining !== null &&
        item.metrics.daysRemaining <= 14
    )
    .sort(
      (a, b) =>
        (a.metrics.daysRemaining ?? 99) - (b.metrics.daysRemaining ?? 99)
    );

  if (urgentSaved.length > 0) {
    const first = urgentSaved[0];
    actions.push({
      id: `prio-saved-deadline-${first.app.opportunityId}`,
      type: 'urgent_tracked_deadline',
      urgency: (first.metrics.daysRemaining ?? 99) <= 5 ? 'high' : 'medium',
      title: `Saved opportunity closing in ${first.metrics.daysRemaining}d`,
      description: `"${first.app.opportunityTitle}" (${first.app.organization}) is marked as ${first.app.stage} and closes on ${first.app.deadline}.`,
      ctaLabel: 'Review & Apply',
      targetOpportunityId: first.app.opportunityId,
    });
  }

  // 2. Saved opportunity that has not been applied to (even if deadline is further out or rolling)
  const otherSaved = applications.find(
    (app) =>
      preSubmissionStages.includes(app.stage) &&
      (!urgentSaved[0] || app.opportunityId !== urgentSaved[0].app.opportunityId) &&
      !getDeadlineMetrics(app.deadline, referenceDate).isExpired
  );
  if (otherSaved) {
    actions.push({
      id: `prio-saved-unapplied-${otherSaved.opportunityId}`,
      type: 'saved_not_applied',
      urgency: 'normal',
      title: `Continue preparing "${otherSaved.opportunityTitle}"`,
      description: `Saved in your tracker under "${otherSaved.stage}" (${otherSaved.organization}). Check required documents before applying.`,
      ctaLabel: 'Open Details',
      targetOpportunityId: otherSaved.opportunityId,
    });
  }

  // 3. Approaching deadline for a Likely Eligible opportunity not yet saved/tracked
  const closingSoonCatalog = selectClosingSoonOpportunities({
    opportunities: published,
    profile,
    applications,
    maxDaysWindow: 14,
    limit: 6,
    referenceDate,
  });
  const untrackedUrgentEligible = closingSoonCatalog.find(
    (item) =>
      item.passportState === 'Likely eligible' && !item.savedStage
  );
  if (untrackedUrgentEligible) {
    actions.push({
      id: `prio-closing-match-${untrackedUrgentEligible.opp.id}`,
      type: 'approaching_matching_deadline',
      urgency:
        untrackedUrgentEligible.deadlineMetrics.daysRemaining <= 7
          ? 'high'
          : 'medium',
      title: `${untrackedUrgentEligible.opp.organization} closes in ${untrackedUrgentEligible.deadlineMetrics.daysRemaining}d`,
      description: `${untrackedUrgentEligible.opp.title} matches your Passport criteria and closes on ${untrackedUrgentEligible.opp.deadline}.`,
      ctaLabel: 'Inspect Opportunity',
      targetOpportunityId: untrackedUrgentEligible.opp.id,
    });
  }

  // 4. Missing Passport field that prevents an eligibility assessment on an active opportunity
  const completeness = calculatePassportCompleteness(profile);
  const oppNeedingInfo = published
    .filter((o) => !getDeadlineMetrics(o.deadline, referenceDate).isExpired)
    .map((opp) => ({ opp, elig: evaluateEligibility(opp, profile) }))
    .find(
      (x) =>
        x.elig.passportState === 'More information needed' ||
        x.elig.passportState === 'Not evaluated'
    );

  if (oppNeedingInfo) {
    const confirmReason = oppNeedingInfo.elig.reasons.find(
      (r) => r.passed === 'confirm'
    );
    const targetSection: PassportSectionId =
      confirmReason?.fieldKey === 'skills' ||
      confirmReason?.fieldKey === 'qualifiedExams' ||
      confirmReason?.fieldKey === 'experienceMonths'
        ? 'skills'
        : 'education';

    actions.push({
      id: `prio-missing-passport-${targetSection}`,
      type: 'missing_passport_field',
      urgency: 'normal',
      title:
        oppNeedingInfo.elig.passportState === 'Not evaluated'
          ? 'Complete your Eligibility Passport'
          : `Add missing detail to check "${oppNeedingInfo.opp.organization}"`,
      description:
        confirmReason?.explanation ||
        completeness.missingRecommendations[0]?.whyItHelps ||
        'Update your Passport to unlock rule-by-rule eligibility checks.',
      ctaLabel: 'Update Passport',
      targetPassportSection: targetSection,
      targetNavTab: 'passport',
    });
  }

  // 5. Application whose status may require an update (e.g., in Applied / Assessment / Interview stage)
  const activeStageApp = applications.find((app) =>
    ['Applied', 'Assessment', 'Interview'].includes(app.stage)
  );
  if (activeStageApp && actions.length < maxActions) {
    actions.push({
      id: `prio-status-update-${activeStageApp.opportunityId}`,
      type: 'application_status_update',
      urgency: 'normal',
      title: `Update status for ${activeStageApp.organization}`,
      description: `"${activeStageApp.opportunityTitle}" is currently in the "${activeStageApp.stage}" stage. Log any assessment or interview updates.`,
      ctaLabel: 'Update Tracker',
      targetNavTab: 'tracker',
    });
  }

  return actions.slice(0, maxActions);
}

// ============================================================================
// 7. UPCOMING OPPORTUNITIES, DEADLINES, REMINDERS & CYCLES SELECTOR
// ============================================================================

export type UpcomingTimelineItemType =
  | 'application_deadline'
  | 'personal_reminder'
  | 'opportunity_start'
  | 'program_cycle';

export interface UpcomingTimelineItem {
  id: string;
  itemType: UpcomingTimelineItemType;
  typeBadgeLabel:
    | 'Application Deadline'
    | 'Personal Reminder'
    | 'Opening Date'
    | 'Annual Program Cycle';
  title: string;
  organization: string;
  dateLabel: string;
  daysRemaining: number | null;
  opportunityId?: string;
  programId?: string;
  savedStage?: ApplicationStage;
}

/**
 * Builds a structured upcoming timeline that explicitly distinguishes between:
 * - An application deadline (`application_deadline`)
 * - A user's personal reminder (`personal_reminder`)
 * - An opportunity start/opening date (`opportunity_start`)
 * - A scheduled annual program cycle (`program_cycle`)
 */
export function selectUpcomingTimelineItems(params: {
  opportunities: OpportunityRecord[];
  profile: StudentProfile;
  applications: TrackedApplication[];
  reminders?: PersonalReminder[];
  recurringPrograms?: RecurringProgram[];
  limit?: number;
  referenceDate?: Date | string;
}): UpcomingTimelineItem[] {
  const {
    opportunities,
    profile,
    applications,
    reminders = [],
    recurringPrograms = RECURRING_PROGRAMS,
    limit = 6,
    referenceDate,
  } = params;

  const items: UpcomingTimelineItem[] = [];
  const published = getCanonicalPublishedOpportunities(opportunities);

  // 1a. Explicit PersonalReminder records created by the student (excluding completed reminders)
  for (const rem of reminders) {
    if (rem.completed) continue;
    const remMetrics = getDeadlineMetrics(rem.reminderDate, referenceDate);
    if (!remMetrics.isExpired && remMetrics.daysRemaining !== null) {
      items.push({
        id: `timeline-pers-rem-${rem.id}`,
        itemType: 'personal_reminder',
        typeBadgeLabel: 'Personal Reminder',
        title: rem.title,
        organization:
          rem.organization || rem.opportunityTitle || rem.reminderType,
        dateLabel: `Reminder: ${rem.reminderDate}${
          rem.reminderTime ? ` · ${rem.reminderTime}` : ''
        } (${remMetrics.label})`,
        daysRemaining: remMetrics.daysRemaining,
        opportunityId: rem.opportunityId,
      });
    }
  }

  // 1b. Personal reminders set by the student on a TrackedApplication (when distinct from deadline)
  for (const app of applications) {
    if (
      app.reminderDate &&
      app.reminderDate.trim() &&
      app.reminderDate !== app.deadline
    ) {
      const remMetrics = getDeadlineMetrics(app.reminderDate, referenceDate);
      if (!remMetrics.isExpired && remMetrics.daysRemaining !== null) {
        items.push({
          id: `timeline-reminder-${app.id}`,
          itemType: 'personal_reminder',
          typeBadgeLabel: 'Personal Reminder',
          title: app.opportunityTitle,
          organization: app.organization,
          dateLabel: `Reminder: ${app.reminderDate} (${remMetrics.label})`,
          daysRemaining: remMetrics.daysRemaining,
          opportunityId: app.opportunityId,
          savedStage: app.stage,
        });
      }
    }
  }

  // 2. Upcoming application deadlines for saved/in-progress applications and key catalog items
  for (const app of applications) {
    const dlMetrics = getDeadlineMetrics(app.deadline, referenceDate);
    if (!dlMetrics.isExpired && dlMetrics.daysRemaining !== null) {
      items.push({
        id: `timeline-app-deadline-${app.id}`,
        itemType: 'application_deadline',
        typeBadgeLabel: 'Application Deadline',
        title: app.opportunityTitle,
        organization: app.organization,
        dateLabel: `Deadline: ${app.deadline} (${dlMetrics.label})`,
        daysRemaining: dlMetrics.daysRemaining,
        opportunityId: app.opportunityId,
        savedStage: app.stage,
      });
    }
  }

  // 3. Opportunity start / opening dates when present and in the future
  for (const opp of published) {
    if (opp.openingDate) {
      const openMetrics = getDeadlineMetrics(opp.openingDate, referenceDate);
      if (!openMetrics.isExpired && openMetrics.daysRemaining !== null && openMetrics.daysRemaining > 0) {
        items.push({
          id: `timeline-start-${opp.id}`,
          itemType: 'opportunity_start',
          typeBadgeLabel: 'Opening Date',
          title: opp.title,
          organization: opp.organization,
          dateLabel: `Opens: ${opp.openingDate}`,
          daysRemaining: openMetrics.daysRemaining,
          opportunityId: opp.id,
        });
      }
    }
  }

  // 4. Followed Annual Flagship Program Cycles from Calendar
  const followedIds = profile.followedPrograms || [];
  for (const prog of recurringPrograms) {
    if (followedIds.includes(prog.id)) {
      items.push({
        id: `timeline-cycle-${prog.id}`,
        itemType: 'program_cycle',
        typeBadgeLabel: 'Annual Program Cycle',
        title: prog.name,
        organization: prog.organization,
        dateLabel: `${prog.typicalWindow} · ${prog.nextExpectedStatus}`,
        daysRemaining: null,
        programId: prog.id,
      });
    }
  }

  // Sort dated items by daysRemaining ascending, followed by annual cycles
  items.sort((a, b) => {
    const aHasDays = a.daysRemaining !== null;
    const bHasDays = b.daysRemaining !== null;
    if (aHasDays !== bHasDays) return aHasDays ? -1 : 1;
    if (aHasDays && bHasDays) {
      return (a.daysRemaining ?? 999) - (b.daysRemaining ?? 999);
    }
    return a.id.localeCompare(b.id);
  });

  return items.slice(0, limit);
}

// ============================================================================
// 8. APPLICATION TRACKER PROGRESS SUMMARY SELECTOR
// ============================================================================

export interface DashboardTrackerSummary {
  totalTracked: number;
  savedCount: number; // 'Saved' + 'Interested'
  inProgressCount: number; // 'Preparing'
  submittedCount: number; // 'Applied'
  activeStageCount: number; // 'Assessment' + 'Interview'
  completedCount: number; // 'Selected' + 'Rejected' + 'Withdrawn'
  byStage: Record<ApplicationStage, number>;
  recentApplications: TrackedApplication[];
}

/**
 * Computes concise, truthful application progress metrics from canonical ApplicationStage records.
 */
export function selectTrackerSummary(
  applications: TrackedApplication[]
): DashboardTrackerSummary {
  const byStage: Record<ApplicationStage, number> = {
    Saved: 0,
    Interested: 0,
    Preparing: 0,
    Applied: 0,
    Assessment: 0,
    Interview: 0,
    Selected: 0,
    Rejected: 0,
    Withdrawn: 0,
  };

  for (const app of applications) {
    if (app.stage in byStage) {
      byStage[app.stage] += 1;
    }
  }

  return {
    totalTracked: applications.length,
    savedCount: byStage.Saved + byStage.Interested,
    inProgressCount: byStage.Preparing,
    submittedCount: byStage.Applied,
    activeStageCount: byStage.Assessment + byStage.Interview,
    completedCount: byStage.Selected + byStage.Rejected + byStage.Withdrawn,
    byStage,
    recentApplications: applications.slice(0, 4),
  };
}
