import {
  OpportunityRecord,
  StudentProfile,
  EligibilityAssessment,
  OPPORTUNITY_CATEGORIES,
} from '@/lib/opportunities-data';
import {
  EducationLevelFilter,
  BranchFilter,
  SearchMatchResult,
  SearchSuggestionItem,
} from '@/lib/discovery/discovery-types';

/**
 * Normalizes text for case-insensitive, punctuation-tolerant search.
 */
export function normalizeSearchText(input: string | undefined | null): string {
  if (!input) return '';
  return String(input)
    .toLowerCase()
    .replace(/[\u2018\u2019\u201C\u201D]/g, "'")
    .replace(/[^a-z0-9+.#\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Tokenizes a search query into distinct normalized tokens.
 */
export function tokenizeQuery(query: string): string[] {
  const norm = normalizeSearchText(query);
  if (!norm) return [];
  return norm.split(' ').filter((t) => t.length > 0);
}

/**
 * Extracts a comparable monthly INR numerical value from a compensation string when genuinely present.
 * Returns null if compensation is missing, unknown, non-monetary, or purely a certificate.
 * Never treats missing compensation as 0.
 */
export function extractNumericalStipendInr(opp: OpportunityRecord): number | null {
  const raw = (opp.compensation || '').trim();
  if (!raw) return null;

  const lower = raw.toLowerCase();
  if (
    lower.includes('unknown') ||
    lower.includes('needs review') ||
    lower.includes('unpaid') ||
    lower.includes('honorarium + ministry') ||
    lower.includes('event sponsorship')
  ) {
    return null;
  }

  // Match USD amounts (e.g., "USD 1,500 – 3,300") -> convert using conservative 1 USD = 83 INR across 3 months
  const usdMatch = raw.match(/USD\s*([\d,]+)/i);
  if (usdMatch) {
    const usdVal = Number(usdMatch[1].replace(/,/g, ''));
    if (!Number.isNaN(usdVal) && usdVal > 0) {
      return Math.round((usdVal * 83) / 3);
    }
  }

  // Match INR amounts (e.g., "INR 65,000 / month", "INR 7,00,000 – 11,50,000 / year", "Up to INR 2,00,000")
  const inrMatch = raw.match(/(?:INR|Rs\.?|₹)\s*([\d,]+)/i);
  if (inrMatch) {
    const numVal = Number(inrMatch[1].replace(/,/g, ''));
    if (!Number.isNaN(numVal) && numVal > 0) {
      if (lower.includes('/ year') || lower.includes('per annum') || lower.includes('lpa')) {
        return Math.round(numVal / 12);
      }
      if (lower.includes('over degree') || lower.includes('prize pool')) {
        return numVal;
      }
      return numVal;
    }
  }

  return null;
}

/**
 * Infers applicable education levels from an opportunity's eligibleDegrees and eligibleStages.
 */
export function inferEducationLevels(opp: OpportunityRecord): EducationLevelFilter[] {
  const levels = new Set<EducationLevelFilter>();
  const degrees = opp.eligibleDegrees || [];
  const stages = opp.eligibleStages || [];

  if (
    degrees.some((d) => d.includes('B.Tech') || d.includes('B.Sc') || d.includes('B.Com') || d.includes('B.A.')) ||
    stages.some((s) => ['First Year', 'Second Year', 'Third Year', 'Final Year'].includes(s))
  ) {
    levels.add('Undergraduate');
  }

  if (degrees.some((d) => d.includes('M.Tech') || d.includes('M.Sc') || d.includes('MBA') || d.includes('MCA'))) {
    levels.add('Postgraduate');
  }

  if (stages.includes('Recent Graduate') || stages.includes('Early Career (0-3 Yrs)')) {
    levels.add('Recent graduate');
  }

  if (degrees.some((d) => d.includes('PhD') || d.includes('Doctoral'))) {
    levels.add('Doctoral / PhD');
  }

  return Array.from(levels);
}

/**
 * Infers applicable academic branches/disciplines from real opportunity fields.
 * Never assumes every opportunity is open to every branch unless degrees/summary indicate broad eligibility.
 */
export function inferOpportunityBranches(opp: OpportunityRecord): BranchFilter[] {
  const branches = new Set<BranchFilter>();
  const combined = `${opp.title} ${opp.summary} ${(opp.requiredSkills || []).join(' ')} ${(opp.eligibleDegrees || []).join(' ')}`.toLowerCase();

  const hasNonStemDegrees = (opp.eligibleDegrees || []).some(
    (d) => d.includes('B.Com') || d.includes('B.A.') || d.includes('Humanities')
  );

  if (hasNonStemDegrees || combined.includes('all streams') || combined.includes('no branch restriction')) {
    branches.add('Open to All Disciplines');
  }

  if (
    /\b(computer science|software|typescript|react|java|python|c\+\+|data structures|node\.js|sql|go|rust|coding|developer|ai|machine learning)\b/i.test(
      combined
    )
  ) {
    branches.add('Computer Science & IT');
  }

  if (
    /\b(electronics|embedded|signal processing|robotics|electrical|communications|hardware|vlsi|drdo|isro)\b/i.test(
      combined
    )
  ) {
    branches.add('Electronics & Electrical');
  }

  if (
    /\b(mechanical|aerospace|civil|cfd|scilab|remote sensing|geospatial|robotics|isro|fossee)\b/i.test(
      combined
    )
  ) {
    branches.add('Mechanical, Aerospace & Civil');
  }

  if (
    (opp.eligibleDegrees || []).some(
      (d) => d.includes('B.Tech') || d.includes('B.Sc') || d.includes('M.Tech') || d.includes('M.Sc')
    )
  ) {
    branches.add('All STEM & Science');
  }

  return Array.from(branches);
}

/**
 * Deterministic, explainable search & relevance scoring engine across real OpportunityRecord fields.
 */
export function scoreOpportunitySearch(params: {
  opp: OpportunityRecord;
  query: string;
  eligibility: EligibilityAssessment;
  deadlineMetrics: {
    daysRemaining: number | null;
    isClosingSoon: boolean;
    isExpired: boolean;
  };
  profile?: StudentProfile;
  personalizationEnabled?: boolean;
}): SearchMatchResult {
  const {
    opp,
    query,
    eligibility,
    deadlineMetrics,
    profile,
    personalizationEnabled = true,
  } = params;

  const normQuery = normalizeSearchText(query);
  const queryTokens = tokenizeQuery(query);

  const matchedFields: string[] = [];
  const matchReasons: string[] = [];
  let textScore = 0;

  const normTitle = normalizeSearchText(opp.title);
  const normOrg = normalizeSearchText(opp.organization);
  const normCat = normalizeSearchText(opp.category);
  const normClass = normalizeSearchText(opp.classification);
  const normSummary = normalizeSearchText(opp.summary);
  const normLocation = normalizeSearchText(opp.location);
  const normWorkMode = normalizeSearchText(opp.workMode);
  const normComp = normalizeSearchText(`${opp.compensation} ${opp.compensationType}`);
  const normSkills = (opp.requiredSkills || []).map((s) => normalizeSearchText(s));
  const normDegrees = (opp.eligibleDegrees || []).map((d) => normalizeSearchText(d));
  const normStages = (opp.eligibleStages || []).map((s) => normalizeSearchText(s));
  const normBatches = (opp.eligibleBatches || []).map((b) => String(b));
  const normExam = normalizeSearchText(opp.requiredExam);

  // If no search query is entered, every active record matches the empty query
  // and its relevance score is driven transparently by eligibility + personalization + deadline urgency
  if (!normQuery || queryTokens.length === 0) {
    let eligibilityScoreBoost = 0;
    let urgencyScoreBoost = 0;

    if (personalizationEnabled) {
      if (eligibility.status === 'Eligible') {
        eligibilityScoreBoost = 35;
        matchReasons.push('Eligible based on your Opportunity Passport');
      } else if (eligibility.status === 'Potential match / Needs confirmation') {
        eligibilityScoreBoost = 15;
        matchReasons.push('Potential match (check 1 requirement)');
      }

      if (profile) {
        if (profile.interests?.includes(opp.category)) {
          eligibilityScoreBoost += 10;
          matchReasons.push(`Matches preferred category (${opp.category})`);
        }
        const skillOverlap = (opp.requiredSkills || []).filter((sk) =>
          (profile.skills || []).some((ps) => ps.toLowerCase() === sk.toLowerCase())
        );
        if (skillOverlap.length > 0) {
          eligibilityScoreBoost += Math.min(12, skillOverlap.length * 4);
        }
      }
    }

    if (!deadlineMetrics.isExpired && deadlineMetrics.daysRemaining !== null) {
      if (deadlineMetrics.daysRemaining <= 7) {
        urgencyScoreBoost = 12;
      } else if (deadlineMetrics.daysRemaining <= 14) {
        urgencyScoreBoost = 8;
      } else if (deadlineMetrics.daysRemaining <= 30) {
        urgencyScoreBoost = 4;
      }
    }

    return {
      matched: true,
      score: eligibilityScoreBoost + urgencyScoreBoost,
      matchedFields: [],
      matchReasons,
      eligibilityScoreBoost,
      urgencyScoreBoost,
    };
  }

  // 1. Exact or Prefix or Full Substring Match on Title
  if (normTitle === normQuery) {
    textScore += 120;
    matchedFields.push('title');
    matchReasons.push(`Exact title match ("${opp.title}")`);
  } else if (normTitle.startsWith(normQuery)) {
    textScore += 90;
    matchedFields.push('title');
    matchReasons.push(`Title prefix match ("${opp.title}")`);
  } else if (normTitle.includes(normQuery)) {
    textScore += 75;
    matchedFields.push('title');
    matchReasons.push(`Title contains "${query.trim()}"`);
  }

  // 2. Organization Match
  if (normOrg === normQuery || normOrg.startsWith(normQuery)) {
    textScore += 85;
    matchedFields.push('organization');
    matchReasons.push(`Organization match (${opp.organization})`);
  } else if (normOrg.includes(normQuery)) {
    textScore += 65;
    matchedFields.push('organization');
    matchReasons.push(`Organization matches "${query.trim()}"`);
  }

  // 3. Category & Classification Match
  if (normCat.includes(normQuery) || normClass.includes(normQuery)) {
    textScore += 60;
    matchedFields.push('category');
    matchReasons.push(`Category match (${opp.category})`);
  }

  // 4. Skills Match
  const exactSkillHit = normSkills.find((sk) => sk === normQuery || sk.includes(normQuery));
  if (exactSkillHit) {
    textScore += 55;
    matchedFields.push('requiredSkills');
    matchReasons.push(`Required skill match (${exactSkillHit})`);
  }

  // 5. Location / WorkMode Match
  if (normLocation.includes(normQuery) || normWorkMode.includes(normQuery)) {
    textScore += 40;
    matchedFields.push('location');
    matchReasons.push(`Location / work mode match (${opp.location} · ${opp.workMode})`);
  }

  // 6. Education / Batch / Stage / Exam Match
  if (
    normDegrees.some((d) => d.includes(normQuery)) ||
    normStages.some((s) => s.includes(normQuery)) ||
    normBatches.some((b) => b === normQuery) ||
    (normExam && normExam !== 'none' && normExam.includes(normQuery))
  ) {
    textScore += 45;
    matchedFields.push('eligibility');
    matchReasons.push('Matches academic stage, degree, batch, or exam criterion');
  }

  // 7. Compensation / Benefit Match
  if (normComp.includes(normQuery)) {
    textScore += 30;
    matchedFields.push('compensation');
    matchReasons.push(`Compensation / benefit match (${opp.compensation})`);
  }

  // 8. Summary / Description Match
  if (normSummary.includes(normQuery)) {
    textScore += 30;
    matchedFields.push('summary');
    matchReasons.push('Description matches query');
  }

  // Multi-token partial evaluation (when user types multiple words like "isro python" or "bengaluru intern")
  const searchableCorpus = [
    normTitle,
    normOrg,
    normCat,
    normClass,
    normSummary,
    normLocation,
    normWorkMode,
    normComp,
    normSkills.join(' '),
    normDegrees.join(' '),
    normStages.join(' '),
    normBatches.join(' '),
    normExam,
  ].join(' ');

  let matchedTokenCount = 0;
  for (const token of queryTokens) {
    if (searchableCorpus.includes(token)) {
      matchedTokenCount += 1;
      if (normTitle.includes(token) && !matchedFields.includes('title')) {
        textScore += 25;
        matchedFields.push('title');
      } else if (normOrg.includes(token) && !matchedFields.includes('organization')) {
        textScore += 25;
        matchedFields.push('organization');
      } else if (
        normSkills.some((s) => s.includes(token)) &&
        !matchedFields.includes('requiredSkills')
      ) {
        textScore += 20;
        matchedFields.push('requiredSkills');
      } else if (
        (normCat.includes(token) || normClass.includes(token)) &&
        !matchedFields.includes('category')
      ) {
        textScore += 20;
        matchedFields.push('category');
      } else {
        textScore += 10;
      }
    }
  }

  // Require all tokens to match for multi-word queries, or at least 1 strong field match
  const allTokensMatched =
    queryTokens.length > 0 && matchedTokenCount === queryTokens.length;
  const matched = textScore > 0 && allTokensMatched;

  if (!matched) {
    return {
      matched: false,
      score: 0,
      matchedFields: [],
      matchReasons: [],
      eligibilityScoreBoost: 0,
      urgencyScoreBoost: 0,
    };
  }

  // Eligibility & Urgency Secondary Ranking Factors (transparent & bounded so keyword mismatch isn't fabricated,
  // and unverified sources never receive a ranking boost)
  let eligibilityScoreBoost = 0;
  if (personalizationEnabled) {
    if (eligibility.status === 'Eligible') {
      eligibilityScoreBoost = 18;
    } else if (eligibility.status === 'Potential match / Needs confirmation') {
      eligibilityScoreBoost = 8;
    }
  }

  let urgencyScoreBoost = 0;
  if (!deadlineMetrics.isExpired && deadlineMetrics.daysRemaining !== null) {
    if (deadlineMetrics.daysRemaining <= 7) {
      urgencyScoreBoost = 6;
    } else if (deadlineMetrics.daysRemaining <= 14) {
      urgencyScoreBoost = 3;
    }
  }

  return {
    matched: true,
    score: textScore + eligibilityScoreBoost + urgencyScoreBoost,
    matchedFields: Array.from(new Set(matchedFields)),
    matchReasons:
      matchReasons.length > 0
        ? Array.from(new Set(matchReasons))
        : [`Matched all query terms (${queryTokens.join(', ')})`],
    eligibilityScoreBoost,
    urgencyScoreBoost,
  };
}

/**
 * Generates keyboard-navigable search suggestions exclusively from real opportunity data.
 * Never invents organizations or opportunities.
 */
export function generateSearchSuggestions(
  opportunities: OpportunityRecord[],
  rawQuery: string,
  maxSuggestions = 7
): SearchSuggestionItem[] {
  const norm = normalizeSearchText(rawQuery);
  const publicOpps = opportunities.filter(
    (o) => o.status === 'published' && !o.isDemoData
  );

  const suggestions: SearchSuggestionItem[] = [];
  const seenKeys = new Set<string>();

  if (!norm) {
    // When input is focused with empty query, surface top real categories & organizations
    for (const cat of OPPORTUNITY_CATEGORIES.slice(0, 4)) {
      const count = publicOpps.filter((o) => o.category === cat).length;
      if (count > 0) {
        suggestions.push({
          id: `sug-cat-${cat}`,
          type: 'category',
          label: cat,
          sublabel: `${count} active ${count === 1 ? 'listing' : 'listings'}`,
          queryValue: cat,
          category: cat,
        });
      }
    }
    for (const opp of publicOpps.slice(0, 3)) {
      suggestions.push({
        id: `sug-opp-${opp.id}`,
        type: 'opportunity',
        label: opp.title,
        sublabel: `${opp.organization} · ${opp.category}`,
        queryValue: opp.title,
        opportunityId: opp.id,
      });
    }
    return suggestions.slice(0, maxSuggestions);
  }

  // 1. MatchingCategories
  for (const cat of OPPORTUNITY_CATEGORIES) {
    if (normalizeSearchText(cat).includes(norm)) {
      const count = publicOpps.filter((o) => o.category === cat).length;
      const key = `cat:${cat.toLowerCase()}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        suggestions.push({
          id: `sug-cat-${cat}`,
          type: 'category',
          label: cat,
          sublabel: `Category · ${count} active ${count === 1 ? 'listing' : 'listings'}`,
          queryValue: cat,
          category: cat,
        });
      }
    }
  }

  // 2. Matching Organizations
  for (const opp of publicOpps) {
    if (normalizeSearchText(opp.organization).includes(norm)) {
      const key = `org:${opp.organization.toLowerCase()}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        suggestions.push({
          id: `sug-org-${opp.id}`,
          type: 'organization',
          label: opp.organization,
          sublabel: `Organization · ${opp.category}`,
          queryValue: opp.organization,
        });
      }
    }
  }

  // 3. Matching Opportunity Titles
  for (const opp of publicOpps) {
    if (normalizeSearchText(opp.title).includes(norm)) {
      const key = `opp:${opp.id}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        suggestions.push({
          id: `sug-opp-${opp.id}`,
          type: 'opportunity',
          label: opp.title,
          sublabel: `${opp.organization} · ${opp.category}`,
          queryValue: opp.title,
          opportunityId: opp.id,
        });
      }
    }
  }

  // 4. Matching Skills
  const allSkills = new Set<string>();
  publicOpps.forEach((o) => (o.requiredSkills || []).forEach((s) => allSkills.add(s)));
  for (const skill of allSkills) {
    if (normalizeSearchText(skill).includes(norm)) {
      const key = `skill:${skill.toLowerCase()}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        suggestions.push({
          id: `sug-skill-${skill}`,
          type: 'skill',
          label: skill,
          sublabel: 'Skill keyword',
          queryValue: skill,
        });
      }
    }
  }

  return suggestions.slice(0, maxSuggestions);
}
