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

const compactAliases = QUERY_ALIAS_GROUPS.map(group=>group.map(buildCompactToken));

function queryMatchesTextOrAlias(normQuery: string, targetRaw: string): boolean {
  const normTarget = normalizeSearchText(targetRaw);
  if (!normQuery || !normTarget) return false;
  if (normTarget.includes(normQuery)) return true;

  const compactQuery = buildCompactToken(normQuery);
  const compactTarget = buildCompactToken(normTarget);
  if (compactQuery.length >= 2 && compactTarget.includes(compactQuery)) {
    return true;
  }

  if(compactQuery.length<2)return false;
  return compactAliases.some(group=>group.includes(compactQuery)&&group.some(alias=>
    alias.length<=2 ? normTarget.split(' ').includes(alias) : compactTarget.includes(alias)
  ));
}

/**
 * Deterministic, explainable search & relevance scoring engine across real OpportunityRecord fields.
 */

const equivalents:Record<string,RegExp>={
 software:/\b(sde|swe|developer|programmer|frontend|backend|fullstack|full stack|front end|back end)\b/,
 sde:/\b(sde|swe|software (development |developer|engineer)|full stack developer)/,
 intern:/\bintern(ship)?s?\b/,
 job:/\bjobs?\b/,
 fresher:/\b(freshers?|new grad|recent grad|graduate trainee|entry level|0 [12] years)/,
 bengaluru:/\b(bangalore|bengaluru)\b/,
 gurugram:/\b(gurgaon|gurugram)\b/,
 remote:/\b(remote|wfh|work from home)\b/,
 frontend:/\bfront end\b/, backend:/\bback end\b/, fullstack:/\bfull stack\b/,
 ai:/\bartificial intelligence\b/, ml:/\bmachine learning\b/,
 js:/\bjavascript\b/, javascript:/\bjs\b/,
 cse:/\bcomputer science\b/,
 gsoc:/\bgoogle summer of code\b/, sih:/\bsmart india hackathon\b/,
 nqt:/\bnational qualifier test\b/,
};
const vocabulary=['software','developer','internship','internships','engineering','engineer','python','javascript','frontend','backend','scholarship','hackathon','remote','bengaluru','fresher','research','analyst','designer'];
function near(word:string,candidate:string){
 if(Math.abs(word.length-candidate.length)>1)return false;
 let i=0;
 while(i<word.length&&word[i]===candidate[i])i++;
 if(word.length===candidate.length)return word.slice(i+1)===candidate.slice(i+1)||
  (word[i]===candidate[i+1]&&word[i+1]===candidate[i]&&word.slice(i+2)===candidate.slice(i+2));
 return word.length>candidate.length?word.slice(i+1)===candidate.slice(i):word.slice(i)===candidate.slice(i+1);
}
// Reuse the parsed query across all records in one search.
let previousQuery:string|undefined;
let previousTerms:string[]=[];
function intent(query:string){
 if(previousQuery===query)return previousTerms;
 previousTerms=parseIntent(query);
 previousQuery=query;
 return previousTerms;
}
function parseIntent(query:string){
 const words=normalizeSearchText(query).replace(/\b(work from home|wfh)\b/g,'remote')
  .replace(/\b(front|back)[ -]end\b/g,'$1end').replace(/\bfull[ -]stack\b/g,'fullstack')
  .replace(/\bsoftware (engineers?|developers?|development engineers?)\b/g,'sde')
  .replace(/\b(looking for|show me|can i apply for|i want|find me)\b/g,' ')
  .split(/\s+/).filter(Boolean);
 const terms=words.filter(w=>!/^(for|in|at|the|a|an|and|with|near|me|find|show|please|as|to|i|am|using|opportunities|roles?)$/.test(w));
 return Array.from(new Set((terms.length?terms:words).map(w=>{
  const token=w.length>=5&&!vocabulary.includes(w)?vocabulary.find(v=>near(w,v))??w:w;
  switch(token){
   case 'swe':return 'sde';
   case 'interns':case 'internships':case 'internship':return 'intern';
   case 'bangalore':return 'bengaluru';
   case 'gurgaon':return 'gurugram';
   case 'jobs':case 'hiring':return 'job';
   case 'freshers':return 'fresher';
   case 'scholarships':case 'hackathons':case 'fellowships':return token.slice(0,-1);
   default:return token;
  }
 })));
}
function matchesTerm(term:string, text:string, compact:string){
 if(Object.prototype.hasOwnProperty.call(equivalents,term)&&equivalents[term].test(text))return true;
 if(/^(ai|ml|js|sde|job|intern|go|hr|ui|ux|it|c|r)$/.test(term))return text.split(' ').includes(term);
 return text.includes(term)||(term.length>=3&&compact.includes(buildCompactToken(term))&&!!buildCompactToken(term));
}

export function scoreOpportunitySearch(params: {
  opp: OpportunityRecord;
  query: string;
  eligibility?: EligibilityAssessment;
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
  const queryTokens = intent(query);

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
      if (eligibility?.status === 'Eligible') {
        eligibilityScoreBoost = 35;
        matchReasons.push('Eligible based on your Opportunity Passport');
      } else if (eligibility?.status === 'Potential match / Needs confirmation') {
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

  const searchable = searchableCorpus.replace(/-/g,' ');
  const role = [normTitle,normClass,normCat].join(' ').replace(/-/g,' ');
  const compact = buildCompactToken(searchable);
  let matchedTokenCount = 0;
  for (const token of queryTokens) {
    const roleOnly=/^(software|sde|intern|job)$/.test(token);
    if (roleOnly ? matchesTerm(token,role,buildCompactToken(role)) : matchesTerm(token, searchable, compact)) {
      matchedTokenCount += 1;
      if (matchesTerm(token, normTitle.replace(/-/g,' '),buildCompactToken(normTitle)) && !matchedFields.includes('title')) {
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
  const matched = textScore > 0 && (allTokensMatched || normTitle.includes(normQuery) || normOrg === normQuery);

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
    if (eligibility?.status === 'Eligible') {
      eligibilityScoreBoost = 18;
    } else if (eligibility?.status === 'Potential match / Needs confirmation') {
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
    (o) => o.status === 'published' && !o.isDemoData && o.lifecycleState !== 'closed' && o.lifecycleState !== 'expired' && o.deadlineType !== 'Closed'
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

  // Use the same matching rules as Discover, without personal eligibility boosts.
  const ranked=publicOpps.map(opp=>({opp,match:scoreOpportunitySearch({
    opp,query:rawQuery,personalizationEnabled:false,
    deadlineMetrics:{daysRemaining:null,isClosingSoon:false,isExpired:false},
  })})).filter(row=>row.match.matched).sort((a,b)=>b.match.score-a.match.score);
  const offer=(type:SearchSuggestionItem['type'],label:string,sublabel:string,queryValue=label)=>{
    if(!label||!queryMatchesTextOrAlias(norm,label))return;
    const key=type+':'+label.toLowerCase();
    pushUnique(key,{id:key,type,label,sublabel,queryValue});
  };
  for(const {opp} of ranked.slice(0,40)){
    for(const {acronym} of extractAcronymsFromRecord(opp))offer('acronym',acronym,'Acronym');
    if(opp.requiredExam&&opp.requiredExam!=='None')offer('exam',opp.requiredExam,'Exam');
    for(const degree of opp.eligibleDegrees??[])offer('degree',degree,'Degree',degree.split('/')[0].trim());
    for(const skill of opp.requiredSkills??[])offer('skill',skill,'Skill');
    offer('organization',opp.organization,'Company');
    offer('category',opp.category,'Opportunity type');
  }
  suggestions.sort((a,b)=>Number(normalizeSearchText(b.label)===norm)-Number(normalizeSearchText(a.label)===norm));
  suggestions.splice(Math.min(3,maxSuggestions));
  if(ranked.length>1 && norm.length>=3 && !suggestions.some(item=>normalizeSearchText(item.queryValue)===norm)){
    suggestions.unshift({id:'search-all',type:'program',label:rawQuery.trim(),sublabel:'View all matches',queryValue:rawQuery.trim()});
  }
  for(const {opp} of ranked){
    if(suggestions.length>=maxSuggestions)break;
    pushUnique('opening:'+opp.organization+':'+opp.title,{
      id:'opening-'+opp.id,type:'opportunity',label:opp.title,
      sublabel:opp.organization+' · '+(opp.workMode||opp.category),
      queryValue:opp.title,opportunityId:opp.id,
    });
  }
  return suggestions.slice(0,maxSuggestions);
}
