import { OpportunityRecord } from '@/lib/opportunities-data';
import {
  NormalizedOpportunityCandidate,
  DuplicateCandidateMatch,
  DuplicateRecommendedAction,
} from '@/lib/ingestion/ingestion-types';
import {
  canonicalizeUrl,
  normalizeOrganizationKey,
  normalizeTitleKey,
} from '@/lib/ingestion/normalization';

export function computeTokenJaccardSimilarity(strA: string, strB: string): number {
  const tokensA = new Set(
    strA
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 2)
  );
  const tokensB = new Set(
    strB
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 2)
  );

  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let intersection = 0;
  tokensA.forEach((t) => {
    if (tokensB.has(t)) intersection += 1;
  });

  const union = tokensA.size + tokensB.size - intersection;
  return union === 0 ? 0 : Number((intersection / union).toFixed(2));
}

export function detectDuplicates(
  candidate: NormalizedOpportunityCandidate,
  existingOpportunities: OpportunityRecord[]
): DuplicateCandidateMatch[] {
  const matches: DuplicateCandidateMatch[] = [];
  const candCanonical = canonicalizeUrl(candidate.canonicalUrl).canonicalUrl;
  const candAppUrl = canonicalizeUrl(candidate.officialApplicationUrl).canonicalUrl;
  const candOrgKey = candidate.normalizedOrgKey || normalizeOrganizationKey(candidate.organization);
  const candTitleKey = candidate.normalizedTitleKey || normalizeTitleKey(candidate.title);

  for (const existing of existingOpportunities) {
    if (existing.id === candidate.id) continue;

    const existCanonical = canonicalizeUrl(existing.canonicalUrl || existing.officialUrl).canonicalUrl;
    const existAppUrl = canonicalizeUrl(existing.applicationUrl || existing.officialUrl).canonicalUrl;
    const existOrgKey = normalizeOrganizationKey(existing.organization);
    const existTitleKey = normalizeTitleKey(existing.title);

    const canonicalUrlMatch = Boolean(candCanonical && existCanonical && candCanonical === existCanonical);
    const applicationUrlMatch = Boolean(candAppUrl && existAppUrl && candAppUrl === existAppUrl);
    const organizationMatch = Boolean(
      candOrgKey &&
        existOrgKey &&
        (candOrgKey === existOrgKey ||
          candOrgKey.includes(existOrgKey) ||
          existOrgKey.includes(candOrgKey))
    );
    const titleSimilarity = computeTokenJaccardSimilarity(candTitleKey, existTitleKey);
    const batchOrCycleOverlap = candidate.eligibleBatches.some((b) =>
      existing.eligibleBatches.includes(b)
    );
    const categoryMatch = candidate.category === existing.category;

    const reasons: string[] = [];
    let score = 0;

    if (canonicalUrlMatch) {
      score += 55;
      reasons.push(`Identical canonical URL (${candCanonical})`);
    }
    if (applicationUrlMatch && !canonicalUrlMatch) {
      score += 45;
      reasons.push(`Identical application URL (${candAppUrl})`);
    }
    if (organizationMatch) {
      score += 25;
      reasons.push(`Matching normalized organization ("${existing.organization}")`);
    }
    if (titleSimilarity >= 0.5) {
      score += Math.round(titleSimilarity * 25);
      reasons.push(`High normalized title similarity (${Math.round(titleSimilarity * 100)}%)`);
    } else if (titleSimilarity >= 0.35 && organizationMatch) {
      score += 12;
      reasons.push(`Moderate title overlap within same organization (${Math.round(titleSimilarity * 100)}%)`);
    }
    if (batchOrCycleOverlap && organizationMatch) {
      score += 10;
      reasons.push(`Overlapping target graduation batches (${candidate.eligibleBatches.join(', ')})`);
    }
    if (categoryMatch && organizationMatch) {
      score += 5;
      reasons.push(`Same opportunity category (${candidate.category})`);
    }

    // Rule: Similar titles alone across DIFFERENT organizations and DIFFERENT URLs must NOT trigger duplicate merge
    if (!organizationMatch && !canonicalUrlMatch && !applicationUrlMatch) {
      score = Math.min(score, 30);
    }

    score = Math.min(100, score);

    if (score >= 55) {
      const fieldConflicts: DuplicateCandidateMatch['fieldConflicts'] = [];
      const existingVerified =
        existing.sourceType === 'Official source' ||
        existing.verificationStatus === 'officially_verified';

      if (existing.deadline !== candidate.deadline) {
        fieldConflicts.push({
          field: 'deadline',
          existingValue: `${existing.deadline} (${existing.deadlineType})`,
          existingVerified,
          newValue: `${candidate.deadline} (Raw: "${candidate.rawDeadlinePreserved}")`,
          newSource: candidate.sourceName,
        });
      }
      if (existing.compensation !== candidate.compensation) {
        fieldConflicts.push({
          field: 'compensation',
          existingValue: existing.compensation,
          existingVerified,
          newValue: candidate.compensation,
          newSource: candidate.sourceName,
        });
      }
      if (existCanonical !== candCanonical) {
        fieldConflicts.push({
          field: 'officialUrl',
          existingValue: existing.officialUrl,
          existingVerified,
          newValue: candidate.officialDetailUrl,
          newSource: candidate.sourceName,
        });
      }

      let classification: DuplicateCandidateMatch['classification'] =
        'Low-Confidence Partial Overlap';
      let recommendedAction: DuplicateRecommendedAction = 'keep_separate';

      if (canonicalUrlMatch || score >= 85) {
        classification = 'Exact / Canonical URL Match';
        recommendedAction = 'merge_review';
      } else if (organizationMatch && titleSimilarity >= 0.45 && batchOrCycleOverlap) {
        classification = 'Likely Cycle & Title Match';
        recommendedAction =
          candCanonical !== existCanonical ? 'link_alternate_source' : 'merge_review';
      }

      matches.push({
        id: `dup-${candidate.id}-vs-${existing.id}`,
        newCandidateId: candidate.id,
        newCandidateTitle: candidate.title,
        newCandidateOrg: candidate.organization,
        newCandidateSource: candidate.sourceName,
        existingOpportunityId: existing.id,
        existingOpportunityTitle: existing.title,
        existingOpportunityOrg: existing.organization,
        existingOpportunitySource: existing.sourceName,
        score,
        classification,
        reasons,
        signalBreakdown: {
          canonicalUrlMatch,
          applicationUrlMatch,
          organizationMatch,
          titleSimilarity,
          batchOrCycleOverlap,
          categoryMatch,
        },
        fieldConflicts,
        recommendedAction,
        status: 'pending_review',
        isDemoData: candidate.isDemoData || Boolean(existing.isDemoData),
      });
    }
  }

  return matches.sort((a, b) => b.score - a.score);
}

/**
 * Safely merges a duplicate candidate into a canonical OpportunityRecord.
 * INVARIANT: Never overwrites verified Official Source fields (deadline, officialUrl, compensation)
 * with unverified third-party or lower-trust data unless forceOverrideVerified is explicitly true.
 */
export function mergeDuplicateRecords(
  canonicalOpp: OpportunityRecord,
  candidate: NormalizedOpportunityCandidate,
  reviewerEmail: string,
  resolutionNotes: string,
  forceOverrideVerified = false
): {
  mergedOpportunity: OpportunityRecord;
  preservedCanonicalFields: string[];
  updatedFields: string[];
} {
  const existingIsOfficialVerified =
    canonicalOpp.sourceType === 'Official source' ||
    canonicalOpp.verificationStatus === 'officially_verified';
  const candidateIsOfficial = candidate.sourceType === 'Official source';

  const allowOverwrite =
    forceOverrideVerified || (!existingIsOfficialVerified && candidateIsOfficial);

  const preservedCanonicalFields: string[] = [];
  const updatedFields: string[] = [];

  // Deadline preservation check
  let finalDeadline = canonicalOpp.deadline;
  let finalDeadlineType = canonicalOpp.deadlineType;
  if (
    allowOverwrite &&
    candidate.deadlineConfidence === 'Confirmed fixed date (IST)' &&
    candidate.deadline !== 'Unknown (Needs Review)' &&
    candidate.deadline !== canonicalOpp.deadline
  ) {
    finalDeadline = candidate.deadline;
    finalDeadlineType = candidate.deadlineType;
    updatedFields.push('deadline');
  } else {
    preservedCanonicalFields.push('deadline');
  }

  // Official URL preservation check
  let finalOfficialUrl = canonicalOpp.officialUrl;
  if (allowOverwrite && candidateIsOfficial && candidate.officialDetailUrl !== canonicalOpp.officialUrl) {
    finalOfficialUrl = candidate.officialDetailUrl;
    updatedFields.push('officialUrl');
  } else {
    preservedCanonicalFields.push('officialUrl');
  }

  // Compensation preservation check
  let finalCompensation = canonicalOpp.compensation;
  if (
    allowOverwrite &&
    !candidate.fieldsRequiringReview.includes('compensation') &&
    candidate.compensation !== canonicalOpp.compensation
  ) {
    finalCompensation = candidate.compensation;
    updatedFields.push('compensation');
  } else {
    preservedCanonicalFields.push('compensation');
  }

  // Merge skills without losing existing verified skills
  const mergedSkills = Array.from(
    new Set([...canonicalOpp.requiredSkills, ...candidate.requiredSkills])
  ).slice(0, 15);

  const existingAltSources = canonicalOpp.alternateSources || [];
  const alreadyLinked = existingAltSources.some(
    (s) => s.sourceId === candidate.sourceId && s.sourceUrl === candidate.officialDetailUrl
  );

  const nextAltSources = alreadyLinked
    ? existingAltSources
    : [
        ...existingAltSources,
        {
          sourceId: candidate.sourceId,
          sourceName: candidate.sourceName,
          sourceUrl: candidate.officialDetailUrl,
          sourceType: candidate.sourceType,
          discoveredAt: candidate.firstDiscoveredAt,
        },
      ];

  const mergedOpportunity: OpportunityRecord = {
    ...canonicalOpp,
    deadline: finalDeadline,
    deadlineType: finalDeadlineType,
    officialUrl: finalOfficialUrl,
    compensation: finalCompensation,
    requiredSkills: mergedSkills,
    lastChecked: candidate.lastCheckedAt,
    alternateSources: nextAltSources,
    verificationNotes: resolutionNotes,
    verifiedBy: reviewerEmail,
    revisionCount: (canonicalOpp.revisionCount || 1) + 1,
  };

  return {
    mergedOpportunity,
    preservedCanonicalFields,
    updatedFields,
  };
}

// =============================================================================
// PROMPT 22 — SECTION 9 & 10: Weighted 9-Signal Similarity & Cross-Source Entity Resolution
// =============================================================================

export interface Weighted9SignalSimilarityBreakdown {
  tokenSimilarity: number; // 0..1
  titleSimilarity: number; // 0..1
  organizationSimilarity: number; // 0..1
  categoryAgreement: boolean;
  locationAgreement: boolean;
  educationStageOverlap: boolean;
  applicationUrlSimilarity: number; // 0..1
  deadlineProximity: number; // 0..1
  programCycleIdentity: number; // 0..1
  weightedContributions: {
    tokenWeight: number; // max 10
    titleWeight: number; // max 20
    organizationWeight: number; // max 20
    categoryWeight: number; // max 8
    locationWeight: number; // max 6
    educationStageWeight: number; // max 8
    applicationUrlWeight: number; // max 12
    deadlineProximityWeight: number; // max 8
    programCycleWeight: number; // max 8
  };
  cappedForDifferentOrganization: boolean;
  totalScore: number; // 0..100
  explanations: string[];
}

function parseIsoDateDays(dateStr: string | null | undefined): number | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const ms = Date.parse(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(ms)) return null;
  return Math.floor(ms / (1000 * 60 * 60 * 24));
}

function stripCycleYearTokens(text: string): string {
  return text
    .toLowerCase()
    .replace(/\b(202[4-9]|203[0-2])\b/g, ' ')
    .replace(/\b(season|edition|cohort|batch|cycle)\s*\d+\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Prompt 22 Section 9 (Stage 5): Transparent, Explainable 9-Signal Similarity Scoring.
 * Evaluates:
 * 1. Token similarity (full title + summary keywords)
 * 2. Normalized title similarity
 * 3. Normalized organization similarity
 * 4. Category agreement
 * 5. Location agreement
 * 6. Education-stage overlap
 * 7. Application URL similarity
 * 8. Deadline proximity
 * 9. Program / cycle identity
 */
export function computeWeighted9SignalSimilarity(
  candidate: Pick<
    NormalizedOpportunityCandidate,
    | 'title'
    | 'normalizedTitleKey'
    | 'organization'
    | 'normalizedOrgKey'
    | 'category'
    | 'location'
    | 'eligibleStages'
    | 'eligibleBatches'
    | 'officialApplicationUrl'
    | 'officialDetailUrl'
    | 'canonicalUrl'
    | 'deadline'
    | 'summary'
  >,
  existing: Pick<
    OpportunityRecord,
    | 'title'
    | 'organization'
    | 'category'
    | 'location'
    | 'eligibleStages'
    | 'eligibleBatches'
    | 'applicationUrl'
    | 'officialUrl'
    | 'canonicalUrl'
    | 'deadline'
    | 'summary'
  >
): Weighted9SignalSimilarityBreakdown {
  const explanations: string[] = [];

  const candTitleKey = candidate.normalizedTitleKey || normalizeTitleKey(candidate.title);
  const existTitleKey = normalizeTitleKey(existing.title);
  const candOrgKey = candidate.normalizedOrgKey || normalizeOrganizationKey(candidate.organization);
  const existOrgKey = normalizeOrganizationKey(existing.organization);

  // 1. Token similarity across title + summary
  const tokenSimilarity = computeTokenJaccardSimilarity(
    `${candidate.title} ${candidate.summary || ''}`,
    `${existing.title} ${existing.summary || ''}`
  );

  // 2. Normalized title similarity
  const titleSimilarity =
    candTitleKey && existTitleKey && candTitleKey === existTitleKey
      ? 1
      : computeTokenJaccardSimilarity(candTitleKey, existTitleKey);

  // 3. Organization similarity
  let organizationSimilarity = 0;
  if (candOrgKey && existOrgKey) {
    if (candOrgKey === existOrgKey) {
      organizationSimilarity = 1;
    } else if (candOrgKey.includes(existOrgKey) || existOrgKey.includes(candOrgKey)) {
      organizationSimilarity = 0.85;
    } else {
      organizationSimilarity = computeTokenJaccardSimilarity(candOrgKey, existOrgKey);
    }
  }

  // 4. Category agreement
  const categoryAgreement = candidate.category === existing.category;

  // 5. Location agreement
  const candLoc = (candidate.location || '').toLowerCase().trim();
  const existLoc = (existing.location || '').toLowerCase().trim();
  const locationAgreement = Boolean(
    candLoc &&
      existLoc &&
      (candLoc === existLoc || candLoc.includes(existLoc) || existLoc.includes(candLoc))
  );

  // 6. Education-stage overlap
  const educationStageOverlap = candidate.eligibleStages.some((s) =>
    existing.eligibleStages.includes(s)
  );

  // 7. Application URL similarity
  const candAppCanon = canonicalizeUrl(
    candidate.officialApplicationUrl || candidate.officialDetailUrl || candidate.canonicalUrl
  ).canonicalUrl;
  const existAppCanon = canonicalizeUrl(
    existing.applicationUrl || existing.officialUrl || existing.canonicalUrl || ''
  ).canonicalUrl;

  let applicationUrlSimilarity = 0;
  if (candAppCanon && existAppCanon) {
    if (candAppCanon === existAppCanon) {
      applicationUrlSimilarity = 1;
    } else {
      try {
        const uA = new URL(candAppCanon);
        const uB = new URL(existAppCanon);
        if (uA.hostname === uB.hostname) {
          applicationUrlSimilarity = uA.pathname === uB.pathname ? 0.9 : 0.45;
        }
      } catch {
        applicationUrlSimilarity = 0;
      }
    }
  }

  // 8. Deadline proximity
  let deadlineProximity = 0;
  if (candidate.deadline === existing.deadline && candidate.deadline !== 'Unknown (Needs Review)') {
    deadlineProximity = 1;
  } else {
    const daysA = parseIsoDateDays(candidate.deadline);
    const daysB = parseIsoDateDays(existing.deadline);
    if (daysA !== null && daysB !== null) {
      const diffDays = Math.abs(daysA - daysB);
      if (diffDays === 0) deadlineProximity = 1;
      else if (diffDays <= 3) deadlineProximity = 0.85;
      else if (diffDays <= 14) deadlineProximity = 0.5;
      else if (diffDays <= 30) deadlineProximity = 0.25;
      else deadlineProximity = 0;
    }
  }

  // 9. Program / cycle identity
  const baseSeriesA = stripCycleYearTokens(candTitleKey);
  const baseSeriesB = stripCycleYearTokens(existTitleKey);
  const baseSeriesSim = computeTokenJaccardSimilarity(baseSeriesA, baseSeriesB);
  const batchOverlap = candidate.eligibleBatches.some((b) => existing.eligibleBatches.includes(b));
  const programCycleIdentity = Number(
    Math.min(1, baseSeriesSim * 0.75 + (batchOverlap ? 0.25 : 0)).toFixed(2)
  );

  const weightedContributions = {
    tokenWeight: Math.round(tokenSimilarity * 10),
    titleWeight: Math.round(titleSimilarity * 20),
    organizationWeight: Math.round(organizationSimilarity * 20),
    categoryWeight: categoryAgreement ? 8 : 0,
    locationWeight: locationAgreement ? 6 : 0,
    educationStageWeight: educationStageOverlap ? 8 : 0,
    applicationUrlWeight: Math.round(applicationUrlSimilarity * 12),
    deadlineProximityWeight: Math.round(deadlineProximity * 8),
    programCycleWeight: Math.round(programCycleIdentity * 8),
  };

  let totalScore =
    weightedContributions.tokenWeight +
    weightedContributions.titleWeight +
    weightedContributions.organizationWeight +
    weightedContributions.categoryWeight +
    weightedContributions.locationWeight +
    weightedContributions.educationStageWeight +
    weightedContributions.applicationUrlWeight +
    weightedContributions.deadlineProximityWeight +
    weightedContributions.programCycleWeight;

  if (organizationSimilarity >= 0.8) {
    explanations.push(`Organization match (${Math.round(organizationSimilarity * 100)}%)`);
  }
  if (titleSimilarity >= 0.5) {
    explanations.push(`Title similarity (${Math.round(titleSimilarity * 100)}%)`);
  }
  if (applicationUrlSimilarity >= 0.9) {
    explanations.push(`Application URL match (${Math.round(applicationUrlSimilarity * 100)}%)`);
  }
  if (deadlineProximity >= 0.8) {
    explanations.push(`Deadline proximity (${Math.round(deadlineProximity * 100)}%)`);
  }
  if (programCycleIdentity >= 0.65) {
    explanations.push(`Program/cycle identity (${Math.round(programCycleIdentity * 100)}%)`);
  }

  // Anti-false-merge rule: Different organizations with different URLs must never exceed 30/100
  let cappedForDifferentOrganization = false;
  if (organizationSimilarity < 0.5 && applicationUrlSimilarity < 0.9) {
    if (totalScore > 30) {
      totalScore = 30;
      cappedForDifferentOrganization = true;
      explanations.push(
        'Score capped at 30: generic title overlap across distinct organizations and distinct URLs.'
      );
    }
  }

  return {
    tokenSimilarity,
    titleSimilarity,
    organizationSimilarity,
    categoryAgreement,
    locationAgreement,
    educationStageOverlap,
    applicationUrlSimilarity,
    deadlineProximity,
    programCycleIdentity,
    weightedContributions,
    cappedForDifferentOrganization,
    totalScore: Math.min(100, totalScore),
    explanations,
  };
}

export interface CrossSourceObservationInput {
  sourceId: string;
  sourceName: string;
  sourceCategory: string;
  sourceUrl: string;
  canonicalUrl: string;
  discoveredAt: string;
  candidate: NormalizedOpportunityCandidate;
}

export interface CrossSourceResolutionResult {
  canonicalEntityId: string;
  preferredPrimarySourceId: string;
  preferredPrimarySourceName: string;
  preferredOfficialUrl: string;
  preferredCanonicalUrl: string;
  resolvedTitle: string;
  resolvedOrganization: string;
  resolvedDeadline: string;
  resolvedCompensation: string;
  linkedSources: Array<{
    sourceId: string;
    sourceName: string;
    sourceCategory: string;
    sourceUrl: string;
    canonicalUrl: string;
    trustRank: number;
    isPreferredPrimary: boolean;
    discoveredAt: string;
  }>;
  crossSourceDiscrepancies: Array<{
    field: 'deadline' | 'compensation' | 'officialApplicationUrl' | 'eligibility';
    preferredValue: string;
    preferredSourceId: string;
    conflictingValue: string;
    conflictingSourceId: string;
    requiresModeratorReview: boolean;
  }>;
  requiresModeratorReview: boolean;
  resolutionSummary: string;
}

function computeSourceAuthorityRank(sourceCategory: string, sourceId: string): number {
  const lowerCat = sourceCategory.toLowerCase();
  const lowerId = sourceId.toLowerCase();
  if (
    lowerCat.includes('official') ||
    lowerCat.includes('government') ||
    lowerCat.includes('aicte') ||
    lowerCat.includes('ministry') ||
    lowerCat.includes('company_careers') ||
    lowerId.includes('official')
  ) {
    return 100;
  }
  if (
    lowerCat.includes('university') ||
    lowerCat.includes('institute') ||
    lowerCat.includes('research') ||
    lowerCat.includes('hackathon_platform') ||
    lowerCat.includes('partner')
  ) {
    return 80;
  }
  if (lowerCat.includes('rss') || lowerCat.includes('feed')) {
    return 70;
  }
  if (lowerCat.includes('third') || lowerCat.includes('aggregator') || lowerCat.includes('curated')) {
    return 40;
  }
  return 25;
}

/**
 * Prompt 22 Section 10: Cross-Source Entity Resolution.
 * Links the same real-world opportunity discovered across an official website,
 * university noticeboard, RSS feed, and partner listing while:
 * - Preferring the organizer's official primary source,
 * - Preserving all source provenance links,
 * - Never overwriting the official application URL with a third-party aggregator URL,
 * - Routing conflicting field values to moderator review.
 */
export function resolveCrossSourceOpportunityEntity(
  observations: CrossSourceObservationInput[]
): CrossSourceResolutionResult {
  if (observations.length === 0) {
    throw new Error('resolveCrossSourceOpportunityEntity requires at least one observation.');
  }

  const ranked = [...observations]
    .map((obs) => ({
      obs,
      trustRank: computeSourceAuthorityRank(obs.sourceCategory, obs.sourceId),
    }))
    .sort((a, b) => b.trustRank - a.trustRank);

  const primary = ranked[0];
  const primaryCand = primary.obs.candidate;

  const discrepancies: CrossSourceResolutionResult['crossSourceDiscrepancies'] = [];

  for (let i = 1; i < ranked.length; i++) {
    const secondary = ranked[i].obs;
    const secCand = secondary.candidate;

    if (
      primaryCand.deadline !== 'Unknown (Needs Review)' &&
      secCand.deadline !== 'Unknown (Needs Review)' &&
      primaryCand.deadline !== secCand.deadline
    ) {
      discrepancies.push({
        field: 'deadline',
        preferredValue: primaryCand.deadline,
        preferredSourceId: primary.obs.sourceId,
        conflictingValue: secCand.deadline,
        conflictingSourceId: secondary.sourceId,
        requiresModeratorReview: true,
      });
    }

    if (
      !primaryCand.fieldsRequiringReview.includes('compensation') &&
      !secCand.fieldsRequiringReview.includes('compensation') &&
      primaryCand.compensation !== secCand.compensation
    ) {
      discrepancies.push({
        field: 'compensation',
        preferredValue: primaryCand.compensation,
        preferredSourceId: primary.obs.sourceId,
        conflictingValue: secCand.compensation,
        conflictingSourceId: secondary.sourceId,
        requiresModeratorReview: true,
      });
    }

    const primAppCanon = canonicalizeUrl(primaryCand.officialApplicationUrl).canonicalUrl;
    const secAppCanon = canonicalizeUrl(secCand.officialApplicationUrl).canonicalUrl;
    if (primAppCanon && secAppCanon && primAppCanon !== secAppCanon) {
      discrepancies.push({
        field: 'officialApplicationUrl',
        preferredValue: primaryCand.officialApplicationUrl,
        preferredSourceId: primary.obs.sourceId,
        conflictingValue: secCand.officialApplicationUrl,
        conflictingSourceId: secondary.sourceId,
        requiresModeratorReview: true,
      });
    }
  }

  return {
    canonicalEntityId: primaryCand.id,
    preferredPrimarySourceId: primary.obs.sourceId,
    preferredPrimarySourceName: primary.obs.sourceName,
    preferredOfficialUrl: primaryCand.officialDetailUrl,
    preferredCanonicalUrl: primaryCand.canonicalUrl,
    resolvedTitle: primaryCand.title,
    resolvedOrganization: primaryCand.organization,
    resolvedDeadline: primaryCand.deadline,
    resolvedCompensation: primaryCand.compensation,
    linkedSources: ranked.map((r, idx) => ({
      sourceId: r.obs.sourceId,
      sourceName: r.obs.sourceName,
      sourceCategory: r.obs.sourceCategory,
      sourceUrl: r.obs.sourceUrl,
      canonicalUrl: r.obs.canonicalUrl,
      trustRank: r.trustRank,
      isPreferredPrimary: idx === 0,
      discoveredAt: r.obs.discoveredAt,
    })),
    crossSourceDiscrepancies: discrepancies,
    requiresModeratorReview: discrepancies.length > 0,
    resolutionSummary:
      discrepancies.length > 0
        ? `Linked ${ranked.length} sources preferring "${primary.obs.sourceName}" (trust rank ${primary.trustRank}); flagged ${discrepancies.length} cross-source discrepancy(ies) for moderator review.`
        : `Linked ${ranked.length} sources cleanly under primary authority "${primary.obs.sourceName}".`,
  };
}

