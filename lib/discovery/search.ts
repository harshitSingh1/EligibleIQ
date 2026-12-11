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
 * Canonical degree & acronym equivalents strictly used for query matching
 * against real opportunity fields (never invents records).
 */
const QUERY_ALIAS_GROUPS: ReadonlyArray<ReadonlyArray<string>> = [
  ['b.tech', 'btech', 'b.e.', 'be', 'engineering'],
  ['m.tech', 'mtech', 'm.e.', 'postgraduate engineering'],
  ['b.sc', 'bsc'],
  ['m.sc', 'msc'],
  ['b.com', 'bcom'],
  ['b.a.', 'ba', 'humanities'],
  ['phd', 'doctoral', 'doctorate'],
  ['gsoc', 'google summer of code'],
  ['nqt', 'tcs nqt', 'national qualifier test'],
  ['isro', 'indian space research organisation', 'nrsc'],
  ['drdo', 'defence research and development organisation'],
  ['sih', 'smart india hackathon'],
  ['jrf', 'junior research fellowship'],
  ['ppo', 'pre placement offer'],
];

function buildCompactToken(input: string): string {
  return normalizeSearchText(input).replace(/[.\s-]+/g, '');
}

function queryMatchesTextOrAlias(normQuery: string, targetRaw: string): boolean {
  const normTarget = normalizeSearchText(targetRaw);
  if (!normQuery || !normTarget) return false;
  if (normTarget.includes(normQuery)) return true;

  const compactQuery = buildCompactToken(normQuery);
  const compactTarget = buildCompactToken(normTarget);
  if (compactQuery.length >= 2 && compactTarget.includes(compactQuery)) {
    return true;
  }

  for (const group of QUERY_ALIAS_GROUPS) {
    const queryInGroup = group.some(
      (alias) => alias === normQuery || buildCompactToken(alias) === compactQuery
    );
    if (queryInGroup) {
      if (
        group.some(
          (alias) =>
            normTarget.includes(alias) ||
            compactTarget.includes(buildCompactToken(alias))
        )
      ) {
        return true;
      }
    }
  }

  return false;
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
  const normSelection = normalizeSearchText(opp.selectionProcess);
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
  } else if (queryMatchesTextOrAlias(normQuery, opp.title)) {
    textScore += 75;
    matchedFields.push('title');
    matchReasons.push(`Title contains "${query.trim()}"`);
  }

  // 2. Organization Match
  if (normOrg === normQuery || normOrg.startsWith(normQuery)) {
    textScore += 85;
    matchedFields.push('organization');
    matchReasons.push(`Organization match (${opp.organization})`);
  } else if (queryMatchesTextOrAlias(normQuery, opp.organization)) {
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

  // 6. Education / Batch / Stage / Exam Match (supports dotless degree & exam aliases)
  if (
    (opp.eligibleDegrees || []).some((d) => queryMatchesTextOrAlias(normQuery, d)) ||
    normDegrees.some((d) => d.includes(normQuery)) ||
    normStages.some((s) => s.includes(normQuery)) ||
    normBatches.some((b) => b === normQuery) ||
    (normExam && normExam !== 'none' && queryMatchesTextOrAlias(normQuery, opp.requiredExam))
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

  // 8. Summary / Selection Process Match
  if (normSummary.includes(normQuery) || normSelection.includes(normQuery)) {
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
    normSelection,
    normLocation,
    normWorkMode,
    normComp,
    normSkills.join(' '),
    normDegrees.join(' '),
    normDegrees.map((d) => buildCompactToken(d)).join(' '),
    normStages.join(' '),
    normBatches.join(' '),
    normExam,
  ].join(' ');

  let matchedTokenCount = 0;
  for (const token of queryTokens) {
    if (
      searchableCorpus.includes(token) ||
      buildCompactToken(searchableCorpus).includes(buildCompactToken(token))
    ) {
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

const RECOGNIZED_EXAM_KEYWORDS: ReadonlyArray<{
  code: string;
  label: string;
  aliases: ReadonlyArray<string>;
}> = [
  { code: 'GATE', label: 'GATE Exam', aliases: ['gate'] },
  { code: 'TCS NQT', label: 'TCS NQT', aliases: ['nqt', 'tcs nqt', 'national qualifier test'] },
  { code: 'JEE Advanced', label: 'JEE Advanced', aliases: ['jee', 'jee advanced'] },
  { code: 'CAT', label: 'CAT Exam', aliases: ['cat'] },
  { code: 'UGC NET', label: 'UGC / CSIR NET', aliases: ['net', 'ugc net', 'csir net'] },
  { code: 'UPSC', label: 'UPSC', aliases: ['upsc'] },
];

function extractAcronymsFromRecord(opp: OpportunityRecord): Array<{
  acronym: string;
  expansion: string;
}> {
  const results: Array<{ acronym: string; expansion: string }> = [];
  const parenRegex = /\(([A-Z][A-Za-z0-9]{1,9})\)/g;
  const combinedSource = `${opp.title} · ${opp.organization}`;
  let match: RegExpExecArray | null;
  while ((match = parenRegex.exec(combinedSource)) !== null) {
    const token = match[1];
    if (/^\d+$/.test(token)) continue;
    results.push({
      acronym: token,
      expansion: `${opp.organization} · ${opp.category}`,
    });
  }

  // Standalone uppercase institutional acronyms (>=3 uppercase letters like ISRO, DRDO, IIT, NRSC, FOSSEE)
  const wordRegex = /\b([A-Z]{3,8})\b/g;
  while ((match = wordRegex.exec(`${opp.title} ${opp.organization}`)) !== null) {
    const token = match[1];
    if (['THE', 'AND', 'FOR', 'WITH', 'INDIA', 'PPP', 'INR', 'USD', 'HRA'].includes(token)) {
      continue;
    }
    results.push({
      acronym: token,
      expansion: `${opp.title}`,
    });
  }

  return results;
}

/**
 * Generates keyboard-navigable search suggestions exclusively from real opportunity data.
 * Covers actual exams, degrees, acronyms, programs, companies, categories, and skills.
 * Never invents organizations or opportunities.
 */
export function generateSearchSuggestions(
  opportunities: OpportunityRecord[],
  rawQuery: string,
  maxSuggestions = 8
): SearchSuggestionItem[] {
  const norm = normalizeSearchText(rawQuery);
  const publicOpps = opportunities.filter(
    (o) => o.status === 'published' && !o.isDemoData
  );

  const suggestions: SearchSuggestionItem[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (dedupKey: string, item: SearchSuggestionItem) => {
    if (seenKeys.has(dedupKey)) return;
    seenKeys.add(dedupKey);
    suggestions.push(item);
  };

  if (!norm) {
    // Focused empty state: balanced real suggestions from published catalogue
    const seenExams = new Set<string>();
    for (const opp of publicOpps) {
      if (opp.requiredExam && opp.requiredExam !== 'None' && !seenExams.has(opp.requiredExam)) {
        seenExams.add(opp.requiredExam);
        const count = publicOpps.filter((o) => o.requiredExam === opp.requiredExam).length;
        pushUnique(`exam:${opp.requiredExam.toLowerCase()}`, {
          id: `sug-exam-${opp.requiredExam}`,
          type: 'exam',
          label: opp.requiredExam,
          sublabel: `Exam · ${count} active ${count === 1 ? 'listing' : 'listings'}`,
          queryValue: opp.requiredExam,
        });
      }
    }

    for (const cat of OPPORTUNITY_CATEGORIES.slice(0, 4)) {
      const count = publicOpps.filter((o) => o.category === cat).length;
      if (count > 0) {
        pushUnique(`cat:${cat.toLowerCase()}`, {
          id: `sug-cat-${cat}`,
          type: 'category',
          label: cat,
          sublabel: `Program track · ${count} active ${count === 1 ? 'listing' : 'listings'}`,
          queryValue: cat,
          category: cat,
        });
      }
    }

    for (const opp of publicOpps.slice(0, 3)) {
      pushUnique(`opp:${opp.id}`, {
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

  // 1. Matching Acronyms grounded in actual opportunity titles/organizations (e.g., GSoC, NQT, ISRO, DRDO)
  for (const opp of publicOpps) {
    for (const entry of extractAcronymsFromRecord(opp)) {
      const normAcr = normalizeSearchText(entry.acronym);
      if (
        normAcr.includes(norm) ||
        norm.includes(normAcr) ||
        queryMatchesTextOrAlias(norm, entry.acronym)
      ) {
        const matchCount = publicOpps.filter((o) =>
          queryMatchesTextOrAlias(normAcr, `${o.title} ${o.organization} ${o.requiredExam}`)
        ).length;
        pushUnique(`acr:${normAcr}`, {
          id: `sug-acr-${entry.acronym}`,
          type: 'acronym',
          label: entry.acronym,
          sublabel: `Acronym · ${matchCount} active ${matchCount === 1 ? 'listing' : 'listings'}`,
          queryValue: entry.acronym,
        });
      }
    }
  }

  // 2. Matching Exams grounded in requiredExam or published exam criteria
  const examCounts = new Map<string, { label: string; count: number; query: string }>();
  for (const opp of publicOpps) {
    if (opp.requiredExam && opp.requiredExam !== 'None') {
      const existing = examCounts.get(opp.requiredExam.toLowerCase()) || {
        label: opp.requiredExam,
        count: 0,
        query: opp.requiredExam,
      };
      existing.count += 1;
      examCounts.set(opp.requiredExam.toLowerCase(), existing);
    }
    for (const knownExam of RECOGNIZED_EXAM_KEYWORDS) {
      const haystack = normalizeSearchText(
        `${opp.requiredExam} ${opp.title} ${opp.selectionProcess || ''}`
      );
      if (
        knownExam.aliases.some((al) => new RegExp(`\\b${al}\\b`, 'i').test(haystack))
      ) {
        const k = knownExam.code.toLowerCase();
        const existing = examCounts.get(k) || {
          label: knownExam.label,
          count: 0,
          query: knownExam.code === 'TCS NQT' ? 'NQT' : knownExam.code,
        };
        existing.count += 1;
        examCounts.set(k, existing);
      }
    }
  }
  for (const exam of examCounts.values()) {
    if (
      queryMatchesTextOrAlias(norm, exam.label) ||
      queryMatchesTextOrAlias(norm, exam.query)
    ) {
      pushUnique(`exam:${exam.label.toLowerCase()}`, {
        id: `sug-exam-${exam.query}`,
        type: 'exam',
        label: exam.label,
        sublabel: `Exam · ${exam.count} active ${exam.count === 1 ? 'listing' : 'listings'}`,
        queryValue: exam.query,
      });
    }
  }

  // 3. Matching Degrees grounded in eligibleDegrees
  const degreeCounts = new Map<string, { label: string; count: number }>();
  for (const opp of publicOpps) {
    for (const deg of opp.eligibleDegrees || []) {
      const key = deg.toLowerCase();
      const existing = degreeCounts.get(key) || { label: deg, count: 0 };
      existing.count += 1;
      degreeCounts.set(key, existing);
    }
  }
  for (const deg of degreeCounts.values()) {
    if (queryMatchesTextOrAlias(norm, deg.label)) {
      const primaryToken = deg.label.split('/')[0].trim();
      pushUnique(`deg:${deg.label.toLowerCase()}`, {
        id: `sug-deg-${deg.label}`,
        type: 'degree',
        label: deg.label,
        sublabel: `Degree · ${deg.count} active ${deg.count === 1 ? 'listing' : 'listings'}`,
        queryValue: primaryToken,
      });
    }
  }

  // 4. Matching Categories & Classifications (Programs)
  for (const cat of OPPORTUNITY_CATEGORIES) {
    if (normalizeSearchText(cat).includes(norm)) {
      const count = publicOpps.filter((o) => o.category === cat).length;
      if (count > 0) {
        pushUnique(`cat:${cat.toLowerCase()}`, {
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

  const programCounts = new Map<string, { label: string; count: number }>();
  for (const opp of publicOpps) {
    if (!opp.classification) continue;
    const key = opp.classification.toLowerCase();
    const existing = programCounts.get(key) || {
      label: opp.classification,
      count: 0,
    };
    existing.count += 1;
    programCounts.set(key, existing);
  }
  for (const prog of programCounts.values()) {
    if (queryMatchesTextOrAlias(norm, prog.label)) {
      pushUnique(`prog:${prog.label.toLowerCase()}`, {
        id: `sug-prog-${prog.label}`,
        type: 'program',
        label: prog.label,
        sublabel: `Program · ${prog.count} active ${prog.count === 1 ? 'listing' : 'listings'}`,
        queryValue: prog.label,
      });
    }
  }

  // 5. Matching Companies / Organizations
  for (const opp of publicOpps) {
    if (queryMatchesTextOrAlias(norm, opp.organization)) {
      const count = publicOpps.filter(
        (o) => o.organization.toLowerCase() === opp.organization.toLowerCase()
      ).length;
      pushUnique(`org:${opp.organization.toLowerCase()}`, {
        id: `sug-org-${opp.id}`,
        type: 'organization',
        label: opp.organization,
        sublabel: `Company / Org · ${count} active ${count === 1 ? 'listing' : 'listings'}`,
        queryValue: opp.organization,
      });
    }
  }

  // 6. Matching Skills
  const allSkills = new Set<string>();
  publicOpps.forEach((o) => (o.requiredSkills || []).forEach((s) => allSkills.add(s)));
  for (const skill of allSkills) {
    if (normalizeSearchText(skill).includes(norm)) {
      pushUnique(`skill:${skill.toLowerCase()}`, {
        id: `sug-skill-${skill}`,
        type: 'skill',
        label: skill,
        sublabel: 'Skill keyword',
        queryValue: skill,
      });
    }
  }

  // 7. Matching Opportunity Titles
  for (const opp of publicOpps) {
    if (queryMatchesTextOrAlias(norm, opp.title)) {
      pushUnique(`opp:${opp.id}`, {
        id: `sug-opp-${opp.id}`,
        type: 'opportunity',
        label: opp.title,
        sublabel: `${opp.organization} · ${opp.category}`,
        queryValue: opp.title,
        opportunityId: opp.id,
      });
    }
  }

  return suggestions.slice(0, maxSuggestions);
}
