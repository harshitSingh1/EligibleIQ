import {
  OpportunityRecord,
  StudentProfile,
  TrackedApplication,
  evaluateEligibility,
  getDeadlineMetrics,
  resolveExperienceRequirement,
} from '@/lib/opportunities-data';
import {
  isOpportunityUnknownDeadline,
  isOpportunityRollingDeadline,
} from '@/lib/discovery/filters';
import {
  inferEducationLevels,
  inferOpportunityBranches,
} from '@/lib/discovery/search';
import {
  CATEGORY_DISCOVERY_CONFIGS,
} from '@/lib/discovery/category-config';
import { canonicalizeUrl } from '@/lib/ingestion/normalization';
import { computeStudentTrustIndicators } from '@/lib/ingestion/verification-engine';
import {
  evaluateHardOpportunityEligibility,
  evaluateOpportunityRelevanceAndExplanation,
} from '@/lib/passport/eligibility-recommendation-engine';
import {
  ResolvedOpportunityDetail,
  DetailedDeadlineStatus,
  PrimaryActionResolution,
  ComprehensiveEligibilityBreakdown,
  EligibilityRequirementRow,
  BenefitsOverviewResolution,
  ApplicationStepItem,
  DocumentChecklistItem,
  DocumentReadinessStatus,
  TrustAndVerificationSummary,
  RelatedOpportunitiesResult,
  ScoredRelatedOpportunity,
} from '@/lib/detail/detail-types';

/**
 * 1. Resolves an opportunity ID for the detail view while enforcing public publication
 * and synthetic demo data boundaries.
 */
export function resolveOpportunityDetailTarget(
  opportunities: OpportunityRecord[],
  requestedId: string | null | undefined,
  options?: {
    isAdmin?: boolean;
    allowDemoData?: boolean;
  }
): ResolvedOpportunityDetail {
  const cleanId = (requestedId || '').trim();
  if (!cleanId) {
    return {
      status: 'not_found',
      requestedId: '',
      opp: null,
      message: 'No opportunity ID was specified.',
    };
  }

  const found = opportunities.find((o) => o.id === cleanId || o.slug === cleanId);
  if (!found) {
    return {
      status: 'not_found',
      requestedId: cleanId,
      opp: null,
      message:
        'This opportunity could not be found. It may have been removed or the link may be incomplete.',
    };
  }

  // Enforce synthetic demo data isolation on public detail views
  if (found.isDemoData && !options?.allowDemoData && !options?.isAdmin) {
    return {
      status: 'demo_excluded',
      requestedId: cleanId,
      opp: null,
      message:
        'This identifier belongs to an isolated ingestion demonstration fixture and is not a public opportunity listing.',
    };
  }

  // Enforce unpublished record protection on public detail views (do not leak moderation notes)
  const isUnpublished =
    found.status !== 'published' ||
    found.lifecycleState === 'rejected' ||
    found.lifecycleState === 'needs_review' ||
    found.lifecycleState === 'discovered' ||
    found.lifecycleState === 'extracted';

  if (isUnpublished && !options?.isAdmin) {
    return {
      status: 'unpublished',
      requestedId: cleanId,
      opp: null,
      message:
        'This opportunity is currently unavailable for public viewing while verification is in progress.',
    };
  }

  return {
    status: 'available',
    requestedId: found.id,
    opp: found,
    message: 'Opportunity resolved.',
  };
}

/**
 * 2. Evaluates deadline certainty, countdowns, and lifecycle status without
 * ever converting a tentative or unknown deadline into a confirmed countdown.
 */
export function evaluateDetailedDeadlineStatus(
  opp: OpportunityRecord,
  referenceDate?: Date | string
): DetailedDeadlineStatus {
  const metrics = getDeadlineMetrics(opp.deadline, referenceDate);
  const isUnknown = isOpportunityUnknownDeadline(opp);
  const isRolling = isOpportunityRollingDeadline(opp);

  const isClosedLifecycle =
    metrics.isExpired ||
    opp.deadlineType === 'Closed' ||
    opp.status === 'expired' ||
    opp.lifecycleState === 'closed' ||
    opp.lifecycleState === 'expired';

  const openingDateLabel = opp.openingDate
    ? opp.openingDate
    : 'Not specified in official notice';

  const materialWarning = opp.materialChangePending
    ? `Material change awaiting verification: ${opp.materialChangePending.summary}`
    : null;

  if (isClosedLifecycle) {
    return {
      kind: 'closed_expired',
      headline:
        opp.deadlineType === 'Closed' || opp.lifecycleState === 'closed'
          ? 'Applications closed'
          : `Application period ended (${metrics.label})`,
      sublabel:
        'The application window for this cycle has passed. You can still review requirements or follow recurring cycles for future alerts.',
      openingDateLabel,
      deadlineDateLabel:
        opp.deadline && !isUnknown ? opp.deadline : 'Closed for current cycle',
      daysRemaining: metrics.daysRemaining,
      isClosingSoon: false,
      isExpiredOrClosed: true,
      canApply: false,
      warningBanner: materialWarning,
    };
  }

  const rawDlLower = (opp.deadline || '').trim().toLowerCase();
  const hasTentativeDate =
    opp.deadlineType === 'Historically estimated' &&
    rawDlLower.length > 0 &&
    !rawDlLower.includes('unknown') &&
    !rawDlLower.includes('tbd');

  if (hasTentativeDate) {
    return {
      kind: 'tentative',
      headline: `Tentative / estimated window around ${opp.deadline}`,
      sublabel:
        'This date is estimated from historical program cycles and is NOT a confirmed official deadline. Never rely on an estimated window without checking the official portal.',
      openingDateLabel,
      deadlineDateLabel: `${opp.deadline} (Estimated window: not confirmed)`,
      daysRemaining: null, // Never present a fabricated countdown for tentative dates
      isClosingSoon: false,
      isExpiredOrClosed: false,
      canApply: true,
      warningBanner:
        materialWarning ||
        'Tentative timeline based on prior cycle; official dates for this cycle are not yet confirmed.',
    };
  }

  if (isUnknown) {
    return {
      kind: 'unknown',
      headline: 'Deadline not confirmed in available source information',
      sublabel:
        'The official source has not published a confirmed closing date yet, or the extracted date requires human review. Check the official notification before applying.',
      openingDateLabel,
      deadlineDateLabel: 'Not confirmed (Check official notice)',
      daysRemaining: null,
      isClosingSoon: false,
      isExpiredOrClosed: false,
      canApply: true,
      warningBanner:
        materialWarning ||
        'Exact closing date is unconfirmed. Verify directly on the official portal.',
    };
  }

  if (isRolling) {
    return {
      kind: 'rolling',
      headline: 'Rolling applications: open now',
      sublabel:
        'Applications are reviewed continuously as they arrive rather than on a single fixed cutoff date. Applying early is recommended.',
      openingDateLabel,
      deadlineDateLabel: 'Rolling applications',
      daysRemaining: null,
      isClosingSoon: false,
      isExpiredOrClosed: false,
      canApply: true,
      warningBanner: materialWarning,
    };
  }

  // Confirmed deadline ('Officially announced' or 'Extended')
  const extendedNote =
    opp.deadlineType === 'Extended' ? ' (Extended official deadline)' : '';
  return {
    kind: 'confirmed',
    headline:
      metrics.daysRemaining !== null
        ? `${metrics.label}: Confirmed deadline ${opp.deadline}${extendedNote}`
        : `Confirmed deadline: ${opp.deadline}${extendedNote}`,
    sublabel:
      metrics.daysRemaining !== null && metrics.daysRemaining <= 7
        ? `Urgent: Only ${metrics.daysRemaining} day(s) remaining before the official cutoff.`
        : 'Officially announced closing date verified from source notice.',
    openingDateLabel,
    deadlineDateLabel: `${opp.deadline} (Confirmed IST)`,
    daysRemaining: metrics.daysRemaining,
    isClosingSoon: metrics.isClosingSoon,
    isExpiredOrClosed: false,
    canApply: true,
    warningBanner: materialWarning,
  };
}

/**
 * 3. Resolves the primary external CTA and optional secondary official notification link
 * based on opportunity lifecycle and URL validity.
 */
export function resolvePrimaryAction(
  opp: OpportunityRecord,
  deadlineStatus: DetailedDeadlineStatus
): PrimaryActionResolution {
  const rawAppUrl = (opp.applicationUrl || opp.officialUrl || '').trim();
  const rawDetailUrl = (opp.canonicalUrl || opp.officialUrl || '').trim();

  const appUrlCheck = canonicalizeUrl(rawAppUrl);
  const detailUrlCheck = canonicalizeUrl(rawDetailUrl);

  const validAppUrl = appUrlCheck.isValid ? rawAppUrl : null;
  const validDetailUrl = detailUrlCheck.isValid ? rawDetailUrl : null;

  let externalDomain: string | null = null;
  const primaryCandidate = validAppUrl || validDetailUrl;
  if (primaryCandidate) {
    try {
      externalDomain = new URL(primaryCandidate).hostname.replace(/^www\./, '');
    } catch {
      externalDomain = null;
    }
  }

  const secondaryNotificationUrl =
    validAppUrl &&
    validDetailUrl &&
    appUrlCheck.canonicalUrl !== detailUrlCheck.canonicalUrl
      ? validDetailUrl
      : null;

  if (!validAppUrl && !validDetailUrl) {
    return {
      kind: 'missing_url_disabled',
      label: 'Direct application link unavailable',
      targetUrl: null,
      secondaryNotificationUrl: null,
      disabled: true,
      helperText:
        'A verified official application URL is currently missing or failed safety validation. Do not use unverified third-party links.',
      externalDomain: null,
    };
  }

  if (deadlineStatus.isExpiredOrClosed) {
    return {
      kind: 'closed_opportunity',
      label: 'View closed opportunity notification',
      targetUrl: validDetailUrl || validAppUrl,
      secondaryNotificationUrl,
      disabled: false,
      helperText:
        'Applications for this cycle are closed. You may still visit the official page to read past cycle details.',
      externalDomain,
    };
  }

  if (!opp.applicationUrl && validDetailUrl && opp.deadlineType === 'Historically estimated') {
    return {
      kind: 'view_notification',
      label: 'View official program portal',
      targetUrl: validDetailUrl,
      secondaryNotificationUrl: null,
      disabled: false,
      helperText: `Opens ${externalDomain || 'official website'} in a new tab. You will leave MaukaLoop.`,
      externalDomain,
    };
  }

  const isRegistrationCategory =
    opp.category === 'Hackathons' ||
    opp.category === 'Competitions' ||
    opp.category === 'Exam-based recruitment';

  return {
    kind: isRegistrationCategory ? 'register_official' : 'apply_official',
    label: isRegistrationCategory
      ? 'Register through official portal'
      : 'Apply through official website',
    targetUrl: validAppUrl || validDetailUrl,
    secondaryNotificationUrl,
    disabled: false,
    helperText: `Opens ${externalDomain || 'official portal'} in a new tab. EligibleIQ never auto-submits forms or shares your Passport data externally.`,
    externalDomain,
  };
}

/**
 * 4. Builds the comprehensive requirement-by-requirement eligibility breakdown
 * by reusing evaluateEligibility(opp, profile) and mapping each real criterion
 * with source evidence and missing-profile guidance.
 */
export function buildComprehensiveEligibilityBreakdown(
  opp: OpportunityRecord,
  profile: StudentProfile
): ComprehensiveEligibilityBreakdown {
  const baseAssessment = evaluateEligibility(opp, profile);

  const missingProfileFields: string[] = [];
  if (!profile.academicStage) missingProfileFields.push('Academic Stage');
  if (!profile.graduationYear) missingProfileFields.push('Graduation Year');
  if (!profile.degree || !profile.degree.trim()) missingProfileFields.push('Degree');
  if (!profile.branch || !profile.branch.trim()) missingProfileFields.push('Branch / Discipline');
  if (!profile.skills || profile.skills.length === 0) missingProfileFields.push('Skills');

  const isCoreProfileMissing =
    !profile.academicStage ||
    !profile.graduationYear ||
    !profile.degree ||
    !profile.degree.trim();

  const rows: EligibilityRequirementRow[] = [];

  // Row 1: Education Level & Degree Stream
  const inferredEdu = inferEducationLevels(opp);
  const oppDegrees = opp.eligibleDegrees || [];
  if (oppDegrees.length === 0) {
    rows.push({
      id: 'req-degree',
      requirementLabel: 'Degree & Education Level',
      opportunityRequirementText: 'Not explicitly specified in source notice',
      userProfileText: profile.degree || 'Not specified in profile',
      outcome: 'unknown_in_source',
      outcomeLabel: 'Unknown: check official notice',
      explanation:
        'The available source record does not list specific degree restrictions. Confirm eligible degrees in the official notification.',
      evidenceBasis: 'Needs human review',
      evidenceExcerpt: 'Degree list omitted in source summary; requires official notice check.',
    });
  } else {
    const degreeReason = baseAssessment.reasons.find(
      (r) =>
        r.criterion === 'Degree Stream' ||
        r.criterion === 'Degree & Education Level'
    );
    const hasProfileDegree = Boolean(profile.degree && profile.degree.trim());
    const outcome = !hasProfileDegree
      ? 'not_specified_in_profile'
      : degreeReason?.passed === 'yes'
      ? 'matches'
      : 'conflicts';

    rows.push({
      id: 'req-degree',
      requirementLabel: 'Degree & Education Level',
      opportunityRequirementText: `${oppDegrees.join(', ')}${
        inferredEdu.length > 0 ? ` (${inferredEdu.join(', ')})` : ''
      }`,
      userProfileText: hasProfileDegree ? profile.degree : 'Not specified in profile',
      outcome,
      outcomeLabel:
        outcome === 'matches'
          ? 'Matches'
          : outcome === 'not_specified_in_profile'
          ? 'Needs profile details'
          : 'Does not match',
      explanation: !hasProfileDegree
        ? 'Add your degree stream in your Opportunity Passport to check degree compatibility.'
        : degreeReason?.explanation || 'Compared against published degree criteria.',
      evidenceBasis: 'Explicitly stated by source',
      evidenceExcerpt: `Eligible degrees listed by ${opp.sourceName}: ${oppDegrees.join(', ')}.`,
      missingProfileAction: !hasProfileDegree
        ? { label: 'Update degree details', fieldKey: 'degree' }
        : undefined,
    });
  }

  // Row 2: Current Academic Stage (Year of Study)
  const oppStages = opp.eligibleStages || [];
  if (oppStages.length === 0) {
    rows.push({
      id: 'req-stage',
      requirementLabel: 'Current Academic Stage',
      opportunityRequirementText: 'Not specified in source notice',
      userProfileText: profile.academicStage || 'Not specified in profile',
      outcome: 'unknown_in_source',
      outcomeLabel: 'Unknown: check official notice',
      explanation:
        'Academic year of study is not specified in the extracted criteria. Check the official circular.',
      evidenceBasis: 'Needs human review',
      evidenceExcerpt: 'Academic stage not specified in extracted listing.',
    });
  } else {
    const stageReason = baseAssessment.reasons.find((r) => r.criterion === 'Academic Stage');
    const outcome = !profile.academicStage
      ? 'not_specified_in_profile'
      : stageReason?.passed === 'yes'
      ? 'matches'
      : 'conflicts';

    rows.push({
      id: 'req-stage',
      requirementLabel: 'Current Academic Stage',
      opportunityRequirementText: oppStages.join(', '),
      userProfileText: profile.academicStage || 'Not specified in profile',
      outcome,
      outcomeLabel:
        outcome === 'matches'
          ? 'Matches'
          : outcome === 'not_specified_in_profile'
          ? 'Needs profile details'
          : 'Does not match',
      explanation:
        stageReason?.explanation || `Requires ${oppStages.join(' or ')}.`,
      evidenceBasis: 'Explicitly stated by source',
      evidenceExcerpt: `Target academic stages: ${oppStages.join(', ')}.`,
      missingProfileAction: !profile.academicStage
        ? { label: 'Set academic stage', fieldKey: 'academicStage' }
        : undefined,
    });
  }

  // Row 3: Graduation Year / Batch
  const oppBatches = opp.eligibleBatches || [];
  if (oppBatches.length === 0) {
    rows.push({
      id: 'req-batch',
      requirementLabel: 'Graduation Year',
      opportunityRequirementText: 'Not specified in source notice',
      userProfileText: profile.graduationYear
        ? String(profile.graduationYear)
        : 'Not specified in profile',
      outcome: 'unknown_in_source',
      outcomeLabel: 'Unknown: check official notice',
      explanation:
        'Specific graduation years are not listed in the structured record. Check the official notification.',
      evidenceBasis: 'Needs human review',
      evidenceExcerpt: 'Graduation batch cohort not specified in source.',
    });
  } else {
    const batchReason = baseAssessment.reasons.find((r) => r.criterion === 'Graduation Batch');
    const outcome = !profile.graduationYear
      ? 'not_specified_in_profile'
      : batchReason?.passed === 'yes'
      ? 'matches'
      : 'conflicts';

    rows.push({
      id: 'req-batch',
      requirementLabel: 'Graduation Year',
      opportunityRequirementText: oppBatches.join(', '),
      userProfileText: profile.graduationYear
        ? String(profile.graduationYear)
        : 'Not specified in profile',
      outcome,
      outcomeLabel:
        outcome === 'matches'
          ? 'Matches'
          : outcome === 'not_specified_in_profile'
          ? 'Needs profile details'
          : 'Does not match',
      explanation:
        batchReason?.explanation || `Eligible graduation batches: ${oppBatches.join(', ')}.`,
      evidenceBasis: 'Normalized from source',
      evidenceExcerpt: `Normalized cohort eligibility: Class of ${oppBatches.join(', ')}.`,
      missingProfileAction: !profile.graduationYear
        ? { label: 'Add graduation year', fieldKey: 'graduationYear' }
        : undefined,
    });
  }

  // Row 4: Branch / Discipline
  const inferredBranches = inferOpportunityBranches(opp);
  const hasProfileBranch = Boolean(profile.branch && profile.branch.trim());
  const isAllDisciplines = inferredBranches.includes('Open to All Disciplines');
  const branchText =
    inferredBranches.length > 0
      ? inferredBranches.join(', ')
      : 'Check official notification for branch rules';

  let branchOutcome: EligibilityRequirementRow['outcome'] = 'needs_confirmation';
  let branchOutcomeLabel = 'Verify branch on official notice';
  let branchExplanation =
    'Branch eligibility is inferred from degree and skill descriptions. Always verify your exact department code on the official notice.';

  if (!hasProfileBranch) {
    branchOutcome = 'not_specified_in_profile';
    branchOutcomeLabel = 'Not specified in profile';
    branchExplanation = 'Add your academic branch in Opportunity Passport to compare against discipline requirements.';
  } else if (isAllDisciplines) {
    branchOutcome = 'matches';
    branchOutcomeLabel = 'Matches (All streams)';
    branchExplanation = `Open across disciplines; your branch (${profile.branch}) is compatible.`;
  } else if (
    inferredBranches.includes('Computer Science & IT') &&
    /computer|cse|software|information technology|\bit\b|ai|data/i.test(profile.branch)
  ) {
    branchOutcome = 'matches';
    branchOutcomeLabel = 'Matches';
    branchExplanation = `Your branch (${profile.branch}) aligns with ${branchText}.`;
  } else if (
    inferredBranches.includes('Electronics & Electrical') &&
    /electronics|ece|electrical|eee|instrumentation/i.test(profile.branch)
  ) {
    branchOutcome = 'matches';
    branchOutcomeLabel = 'Matches';
    branchExplanation = `Your branch (${profile.branch}) aligns with ${branchText}.`;
  } else if (
    inferredBranches.includes('Mechanical, Aerospace & Civil') &&
    /mechanical|aerospace|civil|production|chemical/i.test(profile.branch)
  ) {
    branchOutcome = 'matches';
    branchOutcomeLabel = 'Matches';
    branchExplanation = `Your branch (${profile.branch}) aligns with ${branchText}.`;
  }

  rows.push({
    id: 'req-branch',
    requirementLabel: 'Branch / Discipline',
    opportunityRequirementText: branchText,
    userProfileText: hasProfileBranch ? profile.branch : 'Not specified in profile',
    outcome: branchOutcome,
    outcomeLabel: branchOutcomeLabel,
    explanation: branchExplanation,
    evidenceBasis: isAllDisciplines
      ? 'Explicitly stated by source'
      : 'Inferred: verify on official notice',
    evidenceExcerpt: isAllDisciplines
      ? 'Source summary states open across undergraduate streams.'
      : `Derived from role domain and degree list (${oppDegrees.slice(0, 2).join(', ') || 'STEM'}).`,
    missingProfileAction: !hasProfileBranch
      ? { label: 'Check required branch or degree', fieldKey: 'branch' }
      : undefined,
  });

  // Row 5: Required Skills
  const reqSkills = opp.requiredSkills || [];
  const userSkills = profile.skills || [];
  const matchedSkills = reqSkills.filter((sk) =>
    userSkills.some((ps) => ps.toLowerCase() === sk.toLowerCase())
  );
  const missingSkills = reqSkills.filter(
    (sk) => !userSkills.some((ps) => ps.toLowerCase() === sk.toLowerCase())
  );

  if (reqSkills.length === 0) {
    rows.push({
      id: 'req-skills',
      requirementLabel: 'Required Skills',
      opportunityRequirementText: 'No specific technical stack mandated',
      userProfileText:
        userSkills.length > 0 ? userSkills.join(', ') : 'Not specified in profile',
      outcome: 'matches',
      outcomeLabel: 'Matches',
      explanation: 'No specific programming language or technical skill restriction is listed.',
      evidenceBasis: 'Normalized from source',
      evidenceExcerpt: 'General academic/aptitude evaluation.',
    });
  } else if (userSkills.length === 0) {
    rows.push({
      id: 'req-skills',
      requirementLabel: 'Required Skills',
      opportunityRequirementText: reqSkills.join(', '),
      userProfileText: 'Not specified in profile',
      outcome: 'not_specified_in_profile',
      outcomeLabel: 'Needs confirmation',
      explanation: `Opportunity lists ${reqSkills.join(', ')}. Add your skills to your Opportunity Passport to check overlap.`,
      evidenceBasis: 'Explicitly stated by source',
      evidenceExcerpt: `Skills highlighted in notice: ${reqSkills.join(', ')}.`,
      missingProfileAction: { label: 'Add skills to Passport', fieldKey: 'skills' },
    });
  } else if (matchedSkills.length > 0) {
    rows.push({
      id: 'req-skills',
      requirementLabel: 'Required Skills',
      opportunityRequirementText: reqSkills.join(', '),
      userProfileText: `Matched: ${matchedSkills.join(', ')}${
        missingSkills.length > 0 ? ` (Also lists: ${missingSkills.join(', ')})` : ''
      }`,
      outcome: 'matches',
      outcomeLabel: 'Matches',
      explanation: `Your profile matches ${matchedSkills.length} of ${reqSkills.length} listed skill(s): ${matchedSkills.join(', ')}.`,
      evidenceBasis: 'Explicitly stated by source',
      evidenceExcerpt: `Listed skills: ${reqSkills.join(', ')}.`,
    });
  } else {
    rows.push({
      id: 'req-skills',
      requirementLabel: 'Required Skills',
      opportunityRequirementText: reqSkills.join(', '),
      userProfileText: userSkills.join(', '),
      outcome: 'needs_confirmation',
      outcomeLabel: 'Needs confirmation',
      explanation: `None of ${reqSkills.join(', ')} are currently listed in your Passport. Confirm if you have working familiarity before applying.`,
      evidenceBasis: 'Explicitly stated by source',
      evidenceExcerpt: `Listed skills: ${reqSkills.join(', ')}.`,
      missingProfileAction: { label: 'Update skills in Passport', fieldKey: 'skills' },
    });
  }

  // Row 6: Experience Requirement
  const expReason = baseAssessment.reasons.find(
    (r) => r.criterion === 'Experience Requirement'
  );
  const resolvedExp = resolveExperienceRequirement(opp);
  rows.push({
    id: 'req-experience',
    requirementLabel: 'Prior Experience Requirement',
    opportunityRequirementText: resolvedExp.displayLabel,
    userProfileText: `${profile.experienceMonths} months`,
    outcome:
      resolvedExp.kind === 'unknown'
        ? 'unknown_in_source'
        : expReason?.passed === 'yes'
          ? 'matches'
          : expReason?.passed === 'confirm'
            ? 'needs_confirmation'
            : 'conflicts',
    outcomeLabel:
      resolvedExp.kind === 'unknown'
        ? 'Not specified in source'
        : expReason?.passed === 'yes'
          ? 'Matches'
          : expReason?.passed === 'confirm'
            ? 'Needs confirmation'
            : 'Does not match',
    explanation:
      resolvedExp.kind === 'unknown'
        ? 'The official notice did not explicitly specify a minimum or maximum experience requirement. Verify on the official application page before applying.'
        : expReason?.explanation || resolvedExp.displayLabel,
    evidenceBasis:
      resolvedExp.kind === 'unknown' ? 'Needs human review' : 'Normalized from source',
    evidenceExcerpt:
      resolvedExp.kind === 'unknown'
        ? 'Experience requirement omitted in official listing.'
        : `Experience requirement: ${resolvedExp.displayLabel}.`,
  });

    // Row 7: Academic Score / Minimum CGPA or Percentage (when specified on opportunity)
  if (typeof opp.minCgpa === 'number' || typeof opp.minPercentage === 'number') {
    const scoreReason = baseAssessment.reasons.find((r) => r.criterion === 'Academic Score');
    const hasScore = Boolean(profile.academicScore && profile.academicScore.trim());
    const minRequirementLabel =
      opp.minCgpa && opp.minPercentage
        ? `Min ${opp.minCgpa} CGPA or ${opp.minPercentage}%`
        : opp.minCgpa
        ? `Minimum ${opp.minCgpa} CGPA`
        : `Minimum ${opp.minPercentage}%`;

    const outcome: EligibilityRequirementRow['outcome'] = !hasScore
      ? 'not_specified_in_profile'
      : scoreReason?.passed === 'yes'
      ? 'matches'
      : 'conflicts';

    rows.push({
      id: 'req-score',
      requirementLabel: 'Minimum Academic Score',
      opportunityRequirementText: minRequirementLabel,
      userProfileText: hasScore
        ? `${profile.academicScore}${
            profile.academicScoreType && profile.academicScoreType !== 'Not provided'
              ? ` (${profile.academicScoreType})`
              : ''
          }`
        : 'Not provided in Passport',
      outcome,
      outcomeLabel:
        outcome === 'matches'
          ? 'Matches'
          : outcome === 'not_specified_in_profile'
          ? 'More information needed'
          : 'Potential mismatch',
      explanation: !hasScore
        ? "The opportunity lists a minimum score, but you haven't provided your academic score."
        : scoreReason?.explanation || `Compared against ${minRequirementLabel}.`,
      evidenceBasis: 'Explicitly stated by source',
      evidenceExcerpt: `Minimum academic threshold listed by ${opp.sourceName}: ${minRequirementLabel}.`,
      missingProfileAction: !hasScore
        ? { label: 'Add academic score in Passport', fieldKey: 'academicScore' }
        : undefined,
    });
  }

  // Row 8: Competitive Exam Qualification (only shown prominently when requiredExam is relevant or present)
  if (opp.requiredExam && opp.requiredExam !== 'None') {
    const examReason = baseAssessment.reasons.find(
      (r) => r.criterion === 'Exam Qualification'
    );
    const hasExam = (profile.qualifiedExams || []).includes(opp.requiredExam);
    rows.push({
      id: 'req-exam',
      requirementLabel: 'Competitive Examination',
      opportunityRequirementText: `Valid ${opp.requiredExam} qualification`,
      userProfileText:
        profile.qualifiedExams && profile.qualifiedExams.length > 0
          ? profile.qualifiedExams.join(', ')
          : 'None recorded in profile',
      outcome: hasExam ? 'matches' : 'needs_confirmation',
      outcomeLabel: hasExam ? 'Matches' : 'Needs confirmation',
      explanation:
        examReason?.explanation ||
        `Requires ${opp.requiredExam}. Confirm whether you hold a valid score card.`,
      evidenceBasis: 'Explicitly stated by source',
      evidenceExcerpt: `Mandatory exam criterion from ${opp.sourceName}: ${opp.requiredExam}.`,
      missingProfileAction: !hasExam
        ? { label: `Add ${opp.requiredExam} if qualified`, fieldKey: 'qualifiedExams' }
        : undefined,
    });
  }

  // Row 9: Work Mode & Location Restriction
  rows.push({
    id: 'req-location',
    requirementLabel: 'Location & Work Mode',
    opportunityRequirementText: `${opp.location || 'India'} (${opp.workMode})`,
    userProfileText:
      profile.preferredWorkModes && profile.preferredWorkModes.length > 0
        ? `Prefers ${profile.preferredWorkModes.join(', ')}`
        : 'Open to all work modes',
    outcome:
      !profile.preferredWorkModes ||
      profile.preferredWorkModes.length === 0 ||
      profile.preferredWorkModes.includes(opp.workMode)
        ? 'matches'
        : 'needs_confirmation',
    outcomeLabel:
      !profile.preferredWorkModes ||
      profile.preferredWorkModes.length === 0 ||
      profile.preferredWorkModes.includes(opp.workMode)
        ? 'Matches'
        : 'Check work mode',
    explanation:
      opp.workMode === 'On-site'
        ? `Requires on-site presence at ${opp.location}. Confirm travel/relocation feasibility.`
        : `${opp.workMode} arrangement (${opp.location}).`,
    evidenceBasis: 'Explicitly stated by source',
    evidenceExcerpt: `Location & mode: ${opp.location} · ${opp.workMode}.`,
  });

  // Build concise, truthful summary bullets for the Opportunity Detail view (Prompt 11 Section 6.3)
  const conciseSummaryBullets: ComprehensiveEligibilityBreakdown['conciseSummaryBullets'] = [];

  if (oppBatches.length > 0) {
    if (!profile.graduationYear) {
      conciseSummaryBullets.push({
        id: 'bullet-batch',
        text: 'Add your graduation year to check this requirement.',
        outcome: 'not_specified_in_profile',
        fieldKey: 'graduationYear',
        actionLabel: 'Add graduation year',
      });
    } else if (oppBatches.includes(profile.graduationYear)) {
      conciseSummaryBullets.push({
        id: 'bullet-batch',
        text: 'Your graduation year matches the stated requirement.',
        outcome: 'matches',
        fieldKey: 'graduationYear',
      });
    } else {
      conciseSummaryBullets.push({
        id: 'bullet-batch',
        text: `Restricted to ${oppBatches.join(', ')} graduation year(s); your Passport is set to ${profile.graduationYear}.`,
        outcome: 'conflicts',
        fieldKey: 'graduationYear',
        actionLabel: 'Update graduation year',
      });
    }
  }

  if (oppStages.length > 0) {
    if (!profile.academicStage) {
      conciseSummaryBullets.push({
        id: 'bullet-stage',
        text: 'Add your current academic year to check this requirement.',
        outcome: 'not_specified_in_profile',
        fieldKey: 'academicStage',
        actionLabel: 'Set academic stage',
      });
    } else if (oppStages.includes(profile.academicStage)) {
      conciseSummaryBullets.push({
        id: 'bullet-stage',
        text: `Your current academic stage (${profile.academicStage}) matches the stated requirement.`,
        outcome: 'matches',
        fieldKey: 'academicStage',
      });
    } else {
      conciseSummaryBullets.push({
        id: 'bullet-stage',
        text: `Requires ${oppStages.join(' or ')}; your Passport lists ${profile.academicStage}.`,
        outcome: 'conflicts',
        fieldKey: 'academicStage',
        actionLabel: 'Update academic stage',
      });
    }
  }

  if (typeof opp.minCgpa === 'number' || typeof opp.minPercentage === 'number') {
    const scoreReason = baseAssessment.reasons.find((r) => r.criterion === 'Academic Score');
    const hasScore = Boolean(profile.academicScore && profile.academicScore.trim());
    if (!hasScore) {
      conciseSummaryBullets.push({
        id: 'bullet-score',
        text: "The opportunity lists a minimum score, but you haven't provided your academic score.",
        outcome: 'not_specified_in_profile',
        fieldKey: 'academicScore',
        actionLabel: 'Add academic score',
      });
    } else if (scoreReason?.passed === 'yes') {
      conciseSummaryBullets.push({
        id: 'bullet-score',
        text: 'Your academic score meets the stated minimum requirement.',
        outcome: 'matches',
        fieldKey: 'academicScore',
      });
    } else {
      conciseSummaryBullets.push({
        id: 'bullet-score',
        text:
          scoreReason?.explanation ||
          'Your recorded academic score is below the stated minimum requirement.',
        outcome: 'conflicts',
        fieldKey: 'academicScore',
        actionLabel: 'Update academic score',
      });
    }
  }

  conciseSummaryBullets.push({
    id: 'bullet-official-check',
    text: 'Check the official eligibility rules before applying.',
    outcome: 'needs_confirmation',
  });

  let overallStatus: ComprehensiveEligibilityBreakdown['overallStatus'] =
    baseAssessment.status;
  let passportState: ComprehensiveEligibilityBreakdown['passportState'] =
    baseAssessment.passportState || 'Likely eligible';
  let plainHeading = 'Eligible based on your profile';
  let plainSummary = baseAssessment.headlineReason;

  if (baseAssessment.passportState === 'Not evaluated') {
    overallStatus = 'Potential match / Needs confirmation';
    passportState = 'Not evaluated';
    plainHeading = 'Not evaluated: check official eligibility rules';
    plainSummary =
      'This opportunity does not have enough structured eligibility rules to evaluate automatically. Check the official eligibility rules before applying.';
  } else if (isCoreProfileMissing) {
    overallStatus = 'Complete your profile to check eligibility';
    passportState = 'More information needed';
    plainHeading = 'Complete your profile to check eligibility';
    plainSummary = `Your Opportunity Passport is missing ${missingProfileFields.join(', ')}. You can read the full opportunity below or update your profile anytime.`;
  } else if (baseAssessment.status === 'Eligible') {
    passportState = 'Likely eligible';
    plainHeading = 'Eligible based on your profile';
  } else if (baseAssessment.status === 'Potential match / Needs confirmation') {
    passportState = 'More information needed';
    plainHeading = 'Potential match: check one or more requirements';
  } else {
    passportState = 'Potential mismatch';
    plainHeading = 'Not eligible based on the available requirements';
  }

  const hardEval = evaluateHardOpportunityEligibility(opp, profile);
  const relEval = evaluateOpportunityRelevanceAndExplanation({
    opp,
    profile,
    eligibilityResult: hardEval,
  });

  return {
    overallStatus,
    passportState,
    canonicalOutcome: hardEval.outcome,
    plainHeading,
    plainSummary,
    isProfileIncomplete: missingProfileFields.length > 0,
    missingProfileFields,
    conciseSummaryBullets,
    rows,
    explainableEvaluations: hardEval.requirementEvaluations,
    relevanceScore: relEval.relevanceScore,
    relevanceBand: relEval.relevanceBand,
    matchingReasons: relEval.matchingReasons,
    mismatchReasons: relEval.mismatchReasons,
    missingInformationReasons: relEval.missingInformationReasons,
    disclaimer:
      'This assessment is an aid to understanding the published requirements based on your Opportunity Passport, not an official eligibility decision or guarantee of selection.',
  };
}

/**
 * 5. Resolves monetary vs non-monetary benefits clearly.
 * Never implies an opportunity is unpaid when compensation is merely unspecified.
 */
export function resolveBenefitsOverview(
  opp: OpportunityRecord
): BenefitsOverviewResolution {
  const rawComp = (opp.compensation || '').trim();
  const lower = rawComp.toLowerCase();

  const isCompensationUnspecified =
    !rawComp ||
    lower.includes('unknown') ||
    lower.includes('needs review') ||
    lower.includes('not specified') ||
    lower.includes('refer to official');

  const isMonetaryType =
    !isCompensationUnspecified &&
    (opp.compensationType === 'Stipend' ||
      opp.compensationType === 'Salary' ||
      opp.compensationType === 'Grant / Scholarship' ||
      opp.compensationType === 'Prize Pool');

  const monetaryHeadline = isCompensationUnspecified
    ? 'Not specified in the available information'
    : rawComp;

  const compensationTypeLabel = isCompensationUnspecified
    ? 'Compensation not specified (check official notification)'
    : opp.compensationType;

  const nonMonetaryHighlights: string[] = [];
  if (opp.ppoAvailable) {
    nonMonetaryHighlights.push(
      'Pre-Placement Offer (PPO) / Pre-Placement Interview (PPI) pathway explicitly stated'
    );
  }
  if (opp.firstYearFriendly) {
    nonMonetaryHighlights.push('Beginner & first-year undergraduate friendly');
  }
  if (lower.includes('certificate')) {
    nonMonetaryHighlights.push('Official completion certificate from organizing institution');
  }
  if (lower.includes('mentorship') || opp.summary.toLowerCase().includes('mentoring')) {
    nonMonetaryHighlights.push('Structured mentorship from program reviewers / engineers');
  }
  if (lower.includes('hra')) {
    nonMonetaryHighlights.push('House Rent Allowance (HRA) included per government norms');
  }

  return {
    hasMonetaryBenefit: isMonetaryType,
    monetaryHeadline,
    compensationTypeLabel,
    isCompensationUnspecified,
    workArrangementSummary: `${opp.workMode} · ${opp.location || 'India'} (${opp.classification})`,
    nonMonetaryHighlights,
  };
}

/**
 * 6. Builds numbered application process steps from real opportunity selectionProcess
 * or provides a clearly labeled general preparation checklist when unspecified.
 */
export function buildApplicationSteps(opp: OpportunityRecord): {
  isSourceSpecific: boolean;
  steps: ApplicationStepItem[];
} {
  const rawProcess = (opp.selectionProcess || '').trim();
  if (!rawProcess) {
    return {
      isSourceSpecific: false,
      steps: [
        {
          stepNumber: 1,
          title: 'Read the official notification',
          description: `Open the official ${opp.sourceName} page and review the complete eligibility and schedule notice.`,
          sourceBasis: 'general_guidance',
        },
        {
          stepNumber: 2,
          title: 'Confirm eligibility and prepare required documents',
          description:
            'Verify your degree, graduation year, and required supporting documents before starting the external form.',
          sourceBasis: 'general_guidance',
        },
        {
          stepNumber: 3,
          title: 'Complete and submit on the official portal',
          description: `Submit your application directly on ${opp.organization}'s official portal and save your confirmation reference.`,
          sourceBasis: 'general_guidance',
        },
      ],
    };
  }

  const parsedSegments = rawProcess
    .split(/->|→|\n|;/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const steps: ApplicationStepItem[] = [
    {
      stepNumber: 1,
      title: 'Verify official notification & eligibility rules',
      description: `Review the official notice on ${opp.sourceName} and confirm your ${opp.eligibleStages.join('/')} cohort eligibility.`,
      sourceBasis: 'source_specific',
    },
    ...parsedSegments.map((seg, idx) => ({
      stepNumber: idx + 2,
      title: `Stage ${idx + 1}: ${seg}`,
      description: `Published evaluation step from ${opp.organization}: ${seg}.`,
      sourceBasis: 'source_specific' as const,
    })),
    {
      stepNumber: parsedSegments.length + 2,
      title: 'Submit on official portal & record reference in Tracker',
      description:
        'After submitting on the official website, save your confirmation ID or notes in your MaukaLoop Application Tracker.',
      sourceBasis: 'source_specific',
    },
  ];

  return {
    isSourceSpecific: true,
    steps,
  };
}

/**
 * Helper providing practical, honest preparation guidance for a document name.
 */
function getDocumentPreparationGuidance(docName: string): {
  requirementLevel: 'Required' | 'Conditionally required' | 'Recommended';
  guidance: string;
} {
  const lower = docName.toLowerCase();
  if (lower.includes('resume') || lower.includes('cv')) {
    return {
      requirementLevel: 'Required',
      guidance:
        'Keep to 1 page; highlight relevant projects, skills aligned with this role, clear graduation year, and working GitHub/portfolio links.',
    };
  }
  if (lower.includes('noc') || lower.includes('bonafide') || lower.includes('endorsement')) {
    return {
      requirementLevel: 'Required',
      guidance:
        'Request signatures from your Head of Department (HoD) or Training & Placement Office at least 5–7 working days before the deadline.',
    };
  }
  if (lower.includes('transcript') || lower.includes('marksheet')) {
    return {
      requirementLevel: 'Required',
      guidance:
        'Combine clean, legible PDF scans of semester transcripts or Class 10/12 marksheets; ensure CGPA/percentage is clearly visible.',
    };
  }
  if (lower.includes('income') || lower.includes('category')) {
    return {
      requirementLevel: 'Conditionally required',
      guidance:
        'Required for merit-cum-means or reserved category schemes; ensure the certificate is issued by a competent authority for the current financial year.',
    };
  }
  if (lower.includes('github') || lower.includes('portfolio') || lower.includes('repository')) {
    return {
      requirementLevel: 'Required',
      guidance:
        'Ensure repositories are public, include a clear README with setup instructions, and verify all live demo links open without errors.',
    };
  }
  if (lower.includes('proposal') || lower.includes('statement') || lower.includes('deck')) {
    return {
      requirementLevel: 'Required',
      guidance:
        'Structure problem statement, architecture diagram, implementation milestones, and deliverables clearly in PDF format.',
    };
  }
  return {
    requirementLevel: 'Required',
    guidance:
      'Prepare a clean PDF or verified reference matching the exact format specified in the official notification.',
  };
}

/**
 * 7. Builds the interactive Document Readiness Checklist for an opportunity,
 * merging persisted user statuses and notes without requiring document uploads.
 */
export function buildDocumentReadinessChecklist(
  opp: OpportunityRecord,
  savedChecklistForOpp?: Record<
    string,
    { status: DocumentReadinessStatus; personalNote: string; updatedAt: string }
  >
): {
  isSupportedBySource: boolean;
  items: DocumentChecklistItem[];
} {
  const rawDocs = opp.requiredDocuments || [];
  if (rawDocs.length === 0) {
    return {
      isSupportedBySource: false,
      items: [],
    };
  }

  const items: DocumentChecklistItem[] = rawDocs.map((docName, index) => {
    const docId = `doc-${index}-${docName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')}`;
    const meta = getDocumentPreparationGuidance(docName);
    const saved = savedChecklistForOpp?.[docId];

    return {
      id: docId,
      name: docName,
      requirementLevel: meta.requirementLevel,
      evidenceSource: `Specified in ${opp.sourceName} requirements`,
      preparationGuidance: meta.guidance,
      status: saved?.status || 'not_started',
      personalNote: saved?.personalNote || '',
    };
  });

  return {
    isSupportedBySource: true,
    items,
  };
}

/**
 * 8. Builds the Trust, Provenance & Verification Summary using Prompt 7 provenance metadata.
 */
export function buildTrustAndVerificationSummary(
  opp: OpportunityRecord
): TrustAndVerificationSummary {
  const isUnknownDl = isOpportunityUnknownDeadline(opp);
  const hasMaterialChange = Boolean(opp.materialChangePending);
  const isStale = Boolean(opp.staleVerificationWarning);
  const isTemporarilyUnavailable = opp.lifecycleState === 'temporarily_unavailable';

  let plainTrustLabel: TrustAndVerificationSummary['plainTrustLabel'] = 'Official source';
  let trustTone: TrustAndVerificationSummary['trustTone'] = 'emerald';
  let trustExplanation =
    'Published directly by the offering institution or its official recruitment portal.';

  if (hasMaterialChange) {
    plainTrustLabel = 'Important changes awaiting confirmation';
    trustTone = 'amber';
    trustExplanation =
      'A recent source check detected a material update (such as a deadline or URL change) that is awaiting human reviewer confirmation.';
  } else if (isStale || isTemporarilyUnavailable) {
    plainTrustLabel = 'Information may be outdated';
    trustTone = 'amber';
    trustExplanation =
      opp.staleVerificationWarning ||
      'The source page could not be re-verified recently. Last known verified details are preserved below; please confirm on the official portal.';
  } else if (
    opp.verificationStatus === 'needs_review' ||
    opp.lifecycleState === 'needs_review' ||
    isUnknownDl
  ) {
    plainTrustLabel = 'Needs verification';
    trustTone = 'amber';
    trustExplanation =
      'One or more extracted fields (such as exact closing date or compensation) require manual verification against the official notification.';
  } else if (opp.sourceType === 'Community submission') {
    plainTrustLabel = 'Community submitted';
    trustTone = 'slate';
    trustExplanation =
      'Submitted by a community member. Verify all dates and requirements on the official host portal before applying.';
  } else if (opp.sourceType === 'Trusted third-party source') {
    plainTrustLabel =
      opp.verificationStatus === 'officially_verified' ||
      opp.verificationStatus === 'verified_third_party'
        ? 'Verified against an official source'
        : 'Third-party listing';
    trustTone = 'teal';
    trustExplanation =
      'Discovered via a third-party listing and cross-checked against the primary organization URL.';
  } else if (opp.sourceType === 'Authorized partner source') {
    plainTrustLabel = 'Verified against an official source';
    trustTone = 'teal';
    trustExplanation =
      'Published on an authorized campus/competition partner platform with verified official host attribution.';
  }

  const officialDetailUrl = opp.canonicalUrl || opp.officialUrl || null;
  const officialApplicationUrl = opp.applicationUrl || opp.officialUrl || null;
  const urlsAreDistinct = Boolean(
    officialDetailUrl &&
      officialApplicationUrl &&
      officialDetailUrl !== officialApplicationUrl
  );

  const uncertainFields: string[] = [];
  if (isUnknownDl) uncertainFields.push('Exact application closing date is unconfirmed');
  if (opp.deadlineType === 'Historically estimated') {
    uncertainFields.push('Deadline is estimated from prior annual cycle (not yet officially announced)');
  }
  const rawComp = (opp.compensation || '').toLowerCase();
  if (!rawComp || rawComp.includes('unknown') || rawComp.includes('needs review')) {
    uncertainFields.push('Monetary stipend/compensation is not specified in available notice');
  }
  if (hasMaterialChange && opp.materialChangePending) {
    uncertainFields.push(opp.materialChangePending.summary);
  }

  const studentTrust = computeStudentTrustIndicators(opp);

  return {
    plainTrustLabel,
    trustTone,
    trustExplanation,
    sourceOrganization: opp.sourceName || opp.organization,
    sourceClassification: opp.sourceType,
    officialDetailUrl,
    officialApplicationUrl,
    urlsAreDistinct,
    lastCheckedLabel: opp.lastChecked || 'Recently checked',
    lastVerifiedLabel: opp.lastVerifiedAt || opp.lastChecked || 'Verified on publication',
    isStale,
    staleExplanation: opp.staleVerificationWarning || null,
    isTemporarilyUnavailable,
    unavailableExplanation: isTemporarilyUnavailable
      ? 'The upstream source URL was temporarily unreachable during the most recent check. MaukaLoop preserves the last verified listing instead of falsely marking it expired.'
      : null,
    materialChangeNotice: opp.materialChangePending || null,
    alternateSources: opp.alternateSources || [],
    uncertainFields,
    trustIndicators: studentTrust.indicators,
  };
}

/**
 * 9. Recommends genuinely related, active, published opportunities using a deterministic,
 * explainable scoring method. Never ranks closed/expired, unpublished, or demo records.
 */
export function getRelatedOpportunities(params: {
  currentOpp: OpportunityRecord;
  allOpportunities: OpportunityRecord[];
  profile: StudentProfile;
  applications: TrackedApplication[];
  maxResults?: number;
  referenceDate?: Date | string;
}): RelatedOpportunitiesResult {
  const {
    currentOpp,
    allOpportunities,
    profile,
    applications,
    maxResults = 3,
    referenceDate,
  } = params;

  const currentCatConfig = CATEGORY_DISCOVERY_CONFIGS[currentOpp.category];
  const relatedCategories = currentCatConfig?.relatedCategories || [];
  const currentSkills = new Set(
    (currentOpp.requiredSkills || []).map((s) => s.toLowerCase())
  );

  const scored: ScoredRelatedOpportunity[] = [];

  for (const candidate of allOpportunities) {
    // Exclude current opportunity, unpublished records, and synthetic demo data
    if (candidate.id === currentOpp.id) continue;
    if (candidate.status !== 'published') continue;
    if (candidate.isDemoData) continue;
    if (
      candidate.lifecycleState === 'rejected' ||
      candidate.lifecycleState === 'needs_review' ||
      candidate.lifecycleState === 'closed' ||
      candidate.lifecycleState === 'expired'
    ) {
      continue;
    }

    const deadlineMetrics = getDeadlineMetrics(candidate.deadline, referenceDate);
    // Exclude closed or expired opportunities by default
    if (deadlineMetrics.isExpired || candidate.deadlineType === 'Closed') {
      continue;
    }

    let similarityScore = 0;
    const similarityReasons: string[] = [];

    // 1. Same or related category
    if (candidate.category === currentOpp.category) {
      similarityScore += 35;
      similarityReasons.push(`Same category (${candidate.category})`);
    } else if (relatedCategories.includes(candidate.category)) {
      similarityScore += 18;
      similarityReasons.push(`Related category (${candidate.category})`);
    }

    // 2. Overlapping required skills
    const sharedSkills = (candidate.requiredSkills || []).filter((sk) =>
      currentSkills.has(sk.toLowerCase())
    );
    if (sharedSkills.length > 0) {
      similarityScore += Math.min(24, sharedSkills.length * 8);
      similarityReasons.push(`Shared skills: ${sharedSkills.slice(0, 2).join(', ')}`);
    }

    // 3. Compatible academic stage & graduation batch with current opportunity
    const sharedStages = (candidate.eligibleStages || []).filter((st) =>
      (currentOpp.eligibleStages || []).includes(st)
    );
    if (sharedStages.length > 0) {
      similarityScore += 12;
    }

    const sharedBatches = (candidate.eligibleBatches || []).filter((b) =>
      (currentOpp.eligibleBatches || []).includes(b)
    );
    if (sharedBatches.length > 0) {
      similarityScore += 12;
      similarityReasons.push(`Open to ${sharedBatches.slice(0, 2).join(', ')} batch`);
    }

    // 4. Similar work mode
    if (candidate.workMode === currentOpp.workMode) {
      similarityScore += 6;
    }

    // 5. Realistic eligibility for current user
    const eligibility = evaluateEligibility(candidate, profile);
    if (eligibility.status === 'Eligible') {
      similarityScore += 20;
      similarityReasons.push('Eligible based on your Passport');
    } else if (eligibility.status === 'Potential match / Needs confirmation') {
      similarityScore += 8;
    }

    // 6. Upcoming deadline urgency bonus
    if (deadlineMetrics.isClosingSoon) {
      similarityScore += 6;
    }

    // Require a meaningful similarity threshold so unrelated listings are never shown
    if (similarityScore >= 25) {
      scored.push({
        opp: candidate,
        eligibility,
        deadlineMetrics,
        savedRecord: applications.find((a) => a.opportunityId === candidate.id),
        similarityScore,
        similarityReasons,
      });
    }
  }

  // Deterministic sort: highest similarityScore -> Eligible first -> soonest deadline -> ID tie-breaker
  scored.sort((a, b) => {
    if (b.similarityScore !== a.similarityScore) {
      return b.similarityScore - a.similarityScore;
    }
    const eligRank = (s: typeof a.eligibility.status) =>
      s === 'Eligible' ? 0 : s === 'Potential match / Needs confirmation' ? 1 : 2;
    const rankDiff = eligRank(a.eligibility.status) - eligRank(b.eligibility.status);
    if (rankDiff !== 0) return rankDiff;
    const daysA = a.deadlineMetrics.daysRemaining ?? 999;
    const daysB = b.deadlineMetrics.daysRemaining ?? 999;
    if (daysA !== daysB) return daysA - daysB;
    return a.opp.id.localeCompare(b.opp.id);
  });

  return {
    items: scored.slice(0, maxResults),
    fallbackCategories:
      relatedCategories.length > 0
        ? relatedCategories
        : ['Internships', 'Scholarships', 'Hackathons', 'Open source'],
  };
}
