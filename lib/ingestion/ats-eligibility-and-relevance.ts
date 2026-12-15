/**
 * EligibleIQ — Shared ATS Eligibility Extraction & Student/Early-Career Audience Relevance Engine (C02.03B)
 *
 * Used uniformly across Greenhouse, Lever, and Ashby public Job Board connectors.
 *
 * Core Accuracy & Anti-Fabrication Guarantees:
 * - Evaluates BOTH job titles AND full sanitized job descriptions (never titles alone).
 * - Never interprets omitted/unknown experience requirements as 0 years or fresher-eligible.
 * - Never blindly treats "Associate" or "Junior" titles as fresher-eligible when the JD requires 3+ years.
 * - Never treats bare "Remote" as automatically India-eligible; distinguishes India explicit,
 *   India/global-remote eligible, non-India excluded, and geographically uncertain listings.
 * - Never assumes internships fit all graduation batches; only populates degrees/batches/stages
 *   when explicitly stated in the official posting.
 * - Never treats `updated_at`, `createdAt`, or `publishedAt` as an application deadline.
 * - Never classifies an omitted closing date as "Rolling applications" (records "Unspecified" / "Deadline unspecified").
 * - Covers both technical (SWE, AI/ML, Data, Security, Cloud, Research) and non-CSE roles
 *   (Product Management, Design, Finance, Operations, HR, Marketing, Support).
 */

import { cleanText } from '@/lib/ingestion/normalization';
import { sanitizeUntrustedHtmlToText } from '@/lib/ingestion/connectors/ssrf-and-robots-guard';
import type {
  AcademicStage,
  OpportunityCategory,
  OpportunityRecord,
  WorkMode,
} from '@/lib/opportunities-data';

export type AtsProviderSlug = 'greenhouse' | 'lever' | 'ashby';

export type AtsAudienceRelevanceCategory =
  | 'explicitly_accepts_freshers'
  | 'explicit_internship_or_student'
  | 'explicit_new_grad'
  | 'early_career'
  | 'experience_unknown'
  | 'experienced_excluded'
  | 'geographic_eligibility_uncertain';

export type AtsGeographicEligibilityStatus =
  | 'india_explicit'
  | 'india_remote_eligible'
  | 'non_india_excluded'
  | 'geographic_uncertain';

export type AtsRoleDomain =
  | 'Software Engineering'
  | 'AI / ML'
  | 'Data & Analytics'
  | 'Security'
  | 'Cloud & Infrastructure'
  | 'Product Management'
  | 'Design & UX'
  | 'Finance & Accounting'
  | 'Operations'
  | 'HR & People'
  | 'Marketing & Growth'
  | 'Customer Support & Success'
  | 'Research'
  | 'General Early Career';

export interface AtsPostingAnalysisInput {
  provider: AtsProviderSlug;
  title: string;
  descriptionText?: string | null;
  primaryLocation?: string | null;
  secondaryLocations?: string[];
  workplaceTypeHint?: string | null;
  isRemoteHint?: boolean | null;
  employmentTypeHint?: string | null;
  department?: string | null;
  team?: string | null;
  explicitDeadlineText?: string | null;
  explicitCompensationText?: string | null;
  fallbackCategory?: OpportunityCategory;
}

export interface AtsPostingAnalysisResult {
  category: OpportunityCategory;
  roleDomain: AtsRoleDomain;
  employmentType: 'Full-time' | 'Internship' | 'Apprenticeship' | 'Fellowship' | 'Part-time' | 'Contract';
  internshipTypeAndDuration: string | null;
  workMode: WorkMode;
  geographicStatus: AtsGeographicEligibilityStatus;
  geographicReasons: string[];
  audienceCategory: AtsAudienceRelevanceCategory;
  eligibleForStudentStaging: boolean;
  audienceReasons: string[];
  explicitlyAcceptsFreshers: boolean;
  minExperienceMonths?: number;
  maxExperienceMonths: number | null;
  experienceRequirementStatus: NonNullable<OpportunityRecord['experienceRequirementStatus']>;
  eligibleDegrees: string[];
  academicDisciplines: string[];
  eligibleBatches: number[];
  eligibleStages: AcademicStage[];
  graduationRequirementsSummary: string | null;
  requiredSkills: string[];
  disclosedCompensation: string | null;
  compensationType: OpportunityRecord['compensationType'];
  explicitDeadlineText: string | null;
  unknownEligibilityFields: string[];
  unknownMetadataFields: string[];
  recommendedModerationAction:
    | 'stage_for_review'
    | 'stage_with_unknown_fields_review'
    | 'exclude_experienced'
    | 'exclude_non_india_or_uncertain_geo';
}

// =============================================================================
// HTML Decoding & Sanitization (Zero Script Execution)
// =============================================================================

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#8211;|&ndash;/gi, '–')
    .replace(/&#8212;|&mdash;/gi, '—')
    .replace(/&#8377;/gi, '₹')
    .replace(/&amp;/gi, '&');
}

export function sanitizeAtsHtmlToPlainText(
  rawHtmlOrText: string | null | undefined,
  maxTextChars = 8000
): string {
  if (!rawHtmlOrText || typeof rawHtmlOrText !== 'string') return '';
  const decoded = decodeHtmlEntities(rawHtmlOrText);
  const sanitized = sanitizeUntrustedHtmlToText(decoded, {
    maxBytes: 1024 * 1024,
    maxTextChars,
  });
  return sanitized.ok ? cleanText(sanitized.text) : cleanText(decoded).slice(0, maxTextChars);
}

// =============================================================================
// Geographic & Remote Eligibility Evaluation
// =============================================================================

const INDIA_LOCATION_RE =
  /\b(?:india|bengaluru|bangalore|hyderabad|mumbai|navi\s+mumbai|thane|pune|chennai|new\s+delhi|delhi|ncr|noida|greater\s+noida|gurgaon|gurugram|kolkata|ahmedabad|gandhinagar|kochi|cochin|trivandrum|thiruvananthapuram|jaipur|chandigarh|mohali|indore|coimbatore|mysuru|mysore|nagpur|bhubaneswar|visakhapatnam|vizag|vadodara|surat|lucknow|patna|mangalore|mangaluru|karnataka|maharashtra|telangana|tamil\s+nadu|uttar\s+pradesh|haryana|west\s+bengal|gujarat|kerala|rajasthan|madhya\s+pradesh|pan[\s-]*india)\b/i;

const INDIA_REMOTE_RE =
  /\b(?:remote[\s\-–—,/(]*(?:india|apac|asia[\s-]*pacific)|(?:india|apac)[\s\-–—,/(]*remote|work\s+from\s+home[\s\-–—,/]*india)\b/i;

// Case-sensitive ISO country code match (e.g. "Remote - IN", "Remote, IN", "IN-Remote") so English "Remote in the US" never matches!
const INDIA_REMOTE_CODE_CASE_SENSITIVE_RE =
  /\b(?:Remote\s*[-–—,/(]\s*IN\b|\bIN\s*[-–—,/(]\s*Remote\b)/;

const GLOBAL_REMOTE_RE =
  /\b(?:remote[\s\-–—,/(]*(?:global|worldwide|anywhere|international)|global\s+remote|work\s+from\s+anywhere|anywhere\s+in\s+the\s+world)\b/i;

const NON_INDIA_REGION_RE =
  /\b(?:united\s+states|\busa\b|\bu\.s\.a\.?\b|\bu\.s\.?\b|\bamerica\b|north\s+america|latin\s+america|\blatam\b|\bemea\b|\beurope\b|\buk\b|united\s+kingdom|london|england|scotland|ireland|dublin|germany|berlin|munich|france|paris|netherlands|amsterdam|spain|madrid|barcelona|italy|milan|poland|warsaw|krakow|sweden|stockholm|switzerland|zurich|denmark|copenhagen|norway|finland|austria|vienna|belgium|portugal|lisbon|czech|prague|romania|canada|toronto|vancouver|montreal|ottawa|australia|sydney|melbourne|new\s+zealand|singapore|japan|tokyo|korea|seoul|china|beijing|shanghai|hong\s+kong|taiwan|taipei|brazil|sao\s+paulo|mexico|argentina|colombia|israel|tel\s+aviv|uae|dubai|abu\s+dhabi|saudi\s+arabia|riyadh|san\s+francisco|new\s+york|nyc|seattle|austin|boston|chicago|los\s+angeles|denver|atlanta|miami|dallas|washington,?\s*d\.?c\.?|california|texas|florida|virginia|massachusetts|washington\s+state|illinois|georgia|colorado|north\s+carolina|remote\s+(?:in\s+(?:the\s+)?)?[-–—,/(]*\s*(?:us|usa|uk|eu|europe|emea|amer|namer|na|canada|latam|anz|us\s+only|uk\s+only|eu\s+only))\b/i;

const EXPLICIT_WORK_AUTH_NON_INDIA_RE =
  /\b(?:must\s+be\s+(?:located|residing|authorized\s+to\s+work)\s+in\s+(?:the\s+)?(?:united\s+states|us|usa|uk|canada|europe|eu|australia)|us\s+work\s+authorization\s+required|candidates\s+must\s+be\s+based\s+in\s+(?:the\s+)?(?:us|usa|uk|europe|canada))\b/i;

export function evaluateAtsGeographicEligibility(params: {
  primaryLocation?: string | null;
  secondaryLocations?: string[];
  title?: string | null;
  descriptionText?: string | null;
  workplaceTypeHint?: string | null;
  isRemoteHint?: boolean | null;
}): {
  status: AtsGeographicEligibilityStatus;
  workMode: WorkMode;
  reasons: string[];
} {
  const primary = cleanText(params.primaryLocation || '');
  const secondaries = (params.secondaryLocations || []).map((l) => cleanText(l)).filter(Boolean);
  const title = cleanText(params.title || '');
  const desc = cleanText(params.descriptionText || '');
  const workplaceHint = cleanText(params.workplaceTypeHint || '').toLowerCase();

  const allLocationText = [primary, ...secondaries].filter(Boolean).join(' | ');
  const combinedLocAndTitle = `${allLocationText} ${title}`.trim();
  const reasons: string[] = [];

  // Determine WorkMode conservatively
  let workMode: WorkMode = 'On-site';
  if (
    workplaceHint === 'hybrid' ||
    /\bhybrid\b/i.test(combinedLocAndTitle)
  ) {
    workMode = 'Hybrid';
  } else if (
    workplaceHint === 'remote' ||
    params.isRemoteHint === true ||
    /\bremote\b/i.test(combinedLocAndTitle)
  ) {
    workMode = 'Remote';
  } else if (workplaceHint === 'onsite' || workplaceHint === 'on-site') {
    workMode = 'On-site';
  } else if (/\bhybrid\b/i.test(desc.slice(0, 1200))) {
    workMode = 'Hybrid';
  }

  const hasIndiaInLocations = INDIA_LOCATION_RE.test(allLocationText);
  const hasIndiaInTitle = INDIA_LOCATION_RE.test(title);
  const hasIndiaRemote =
    INDIA_REMOTE_RE.test(combinedLocAndTitle) ||
    INDIA_REMOTE_CODE_CASE_SENSITIVE_RE.test(combinedLocAndTitle) ||
    INDIA_REMOTE_RE.test(desc.slice(0, 1500));
  const hasGlobalRemote =
    GLOBAL_REMOTE_RE.test(combinedLocAndTitle) || GLOBAL_REMOTE_RE.test(desc.slice(0, 1200));
  const hasNonIndiaWorkAuthRestriction = EXPLICIT_WORK_AUTH_NON_INDIA_RE.test(desc);

  if (hasIndiaInLocations || hasIndiaInTitle) {
    if (workMode === 'Remote' || hasIndiaRemote) {
      reasons.push(`India-eligible remote location matched ("${primary || allLocationText || title}").`);
      return { status: 'india_remote_eligible', workMode: 'Remote', reasons };
    }
    reasons.push(`Explicit India location matched ("${primary || allLocationText || title}").`);
    return { status: 'india_explicit', workMode, reasons };
  }

  if (hasIndiaRemote && !hasNonIndiaWorkAuthRestriction) {
    reasons.push(`Explicit India/APAC remote eligibility matched ("${primary || title}").`);
    return { status: 'india_remote_eligible', workMode: 'Remote', reasons };
  }

  if (hasGlobalRemote && !hasNonIndiaWorkAuthRestriction && !NON_INDIA_REGION_RE.test(allLocationText)) {
    reasons.push(`Explicit global/worldwide remote eligibility with no non-India residency restriction.`);
    return { status: 'india_remote_eligible', workMode: 'Remote', reasons };
  }

  if (NON_INDIA_REGION_RE.test(allLocationText) || hasNonIndiaWorkAuthRestriction) {
    reasons.push(
      `Location "${primary || allLocationText || 'unspecified'}" indicates non-India region or work authorization.`
    );
    return { status: 'non_india_excluded', workMode, reasons };
  }

  // Bare "Remote" or unspecified location MUST NEVER be assumed India-eligible
  if (workMode === 'Remote' || !allLocationText) {
    reasons.push(
      `Location "${primary || 'unspecified'}" is bare remote or omits country; not assumed India-eligible.`
    );
    return { status: 'geographic_uncertain', workMode, reasons };
  }

  reasons.push(`Location "${primary}" could not be confirmed as India-eligible.`);
  return { status: 'geographic_uncertain', workMode, reasons };
}

// =============================================================================
// Role Domain, Category & Employment Classification (CSE + Non-CSE)
// =============================================================================

const INTERNSHIP_TITLE_RE =
  /\b(?:intern|internship|co-op|coop|summer\s+analyst|winter\s+analyst|research\s+intern|student\s+worker|industrial\s+trainee|vacation\s+trainee)\b/i;

const APPRENTICE_TITLE_RE = /\b(?:apprentice|apprenticeship)\b/i;
const FELLOWSHIP_TITLE_RE = /\b(?:fellow|fellowship)\b/i;

const NEW_GRAD_TITLE_RE =
  /\b(?:new\s+grad(?:uate)?|university\s+grad(?:uate)?|campus\s+(?:hire|hiring|recruit|graduate)|graduate\s+(?:engineer|developer|software|analyst|trainee|program|programme|associate|researcher)|fresh\s+graduate|grad\s+program)\b/i;

const ENTRY_TRACK_TITLE_RE =
  /\b(?:fresher|entry[\s-]level|trainee|sde[\s-]*1\b|sde[\s-]*i\b|swe[\s-]*1\b|swe[\s-]*i\b|software\s+engineer\s+(?:i|1)\b|engineer\s+(?:i|1)\b|developer\s+(?:i|1)\b|analyst\s+(?:i|1)\b|designer\s+(?:i|1)\b|junior\b|jr\.?\b|associate\b|coordinator\b|graduate\b)\b/i;

const SENIOR_OR_EXPERIENCED_TITLE_RE =
  /\b(?:senior|sr\.?|staff|principal|distinguished|director|vice\s+president|\bvp\b|\bsvp\b|\bevp\b|head\s+of|chief\s+\w+\s+officer|\bcto\b|\bcfo\b|\bcoo\b|\bceo\b|\bcio\b|\bciso\b|engineering\s+manager|product\s+manager\s+(?:ii|iii|iv|2|3|4)|software\s+engineer\s+(?:ii|iii|iv|v|2|3|4|5)\b|sde[\s-]*(?:2|3|4|ii|iii|iv)\b|swe[\s-]*(?:2|3|4|ii|iii|iv)\b|engineer\s+(?:ii|iii|iv|v|2|3|4)\b|analyst\s+(?:ii|iii|iv|2|3)\b|designer\s+(?:ii|iii|iv|2|3)\b|specialist\s+(?:ii|iii|iv|2|3)\b|consultant\s+(?:ii|iii|iv|2|3)\b|\blead\b|architect\b|manager\b|controller\b|business\s+partner\b|relations\s+partner\b|systems?\s+administrator\b|general\s+counsel|enterprise\s+account\s+executive|regional\s+sales|sales\s+director|solutions\s+architect|partner\s+manager|program\s+manager\s+(?:ii|iii|iv)|technical\s+program\s+manager)\b/i;

// Exceptions where "manager" or "associate" is explicitly entry-level/student
const ENTRY_MANAGER_EXCEPTION_RE =
  /\b(?:associate\s+product\s+manager|apm\s+(?:intern|program|rotational)|management\s+trainee|graduate\s+management|intern\b|internship\b|new\s+grad|campus)\b/i;

export function classifyAtsRoleDomain(
  title: string,
  department?: string | null,
  team?: string | null
): AtsRoleDomain {
  const combined = `${title} ${department || ''} ${team || ''}`.toLowerCase();
  if (/\b(?:ai|ml|machine\s+learning|deep\s+learning|llm|nlp|computer\s+vision|generative\s+ai|applied\s+scientist|research\s+scientist)\b/.test(combined)) {
    return 'AI / ML';
  }
  if (/\b(?:security|infosec|appsec|cyber|soc\s+analyst|penetration|threat|vulnerability|trust\s+&\s+safety)\b/.test(combined)) {
    return 'Security';
  }
  if (/\b(?:data\s+(?:scientist|analyst|engineer|analytics)|business\s+intelligence|\bbi\s+analyst|analytics\s+engineer|decision\s+science)\b/.test(combined)) {
    return 'Data & Analytics';
  }
  if (/\b(?:cloud|devops|sre|site\s+reliability|infrastructure|platform\s+engineer|kubernetes|systems\s+engineer|network\s+engineer)\b/.test(combined)) {
    return 'Cloud & Infrastructure';
  }
  if (/\b(?:research\s+intern|research\s+fellow|research\s+associate|research\s+assistant|r&d)\b/.test(combined)) {
    return 'Research';
  }
  if (/\b(?:product\s+manager|associate\s+product|apm\b|product\s+analyst|product\s+ops|product\s+management)\b/.test(combined)) {
    return 'Product Management';
  }
  if (/\b(?:design|designer|ux\b|ui\/ux|ui\s+designer|product\s+design|visual\s+design|graphic\s+design|brand\s+design|motion\s+design|user\s+research)\b/.test(combined)) {
    return 'Design & UX';
  }
  if (/\b(?:finance|financial|accounting|accountant|audit|tax\b|treasury|fp&a|investment|risk\s+analyst|actuarial|chartered\s+accountant)\b/.test(combined)) {
    return 'Finance & Accounting';
  }
  if (/\b(?:people\s+support|people\s+ops|human\s+resources|\bhr\b|talent\s+acquisition|recruit(?:ing|er|ment)|campus\s+recruiting)\b/.test(combined)) {
    return 'HR & People';
  }
  if (/\b(?:marketing|growth|seo\b|social\s+media|content\s+(?:writer|strategist|marketing)|brand\s+marketing|communications|public\s+relations|\bpr\b|demand\s+gen)\b/.test(combined)) {
    return 'Marketing & Growth';
  }
  if (/\b(?:customer\s+support|technical\s+support|support\s+engineer|customer\s+success|client\s+support|helpdesk|service\s+desk|solutions\s+specialist)\b/.test(combined)) {
    return 'Customer Support & Success';
  }
  if (/\b(?:operations|business\s+ops|bizops|supply\s+chain|logistics|procurement|program\s+coordinator|project\s+coordinator|strategy\s+&\s+operations|catalog|category\s+associate)\b/.test(combined)) {
    return 'Operations';
  }
  if (/\b(?:software|developer|engineer|sde|swe|frontend|front-end|backend|back-end|fullstack|full-stack|mobile|ios|android|qa\b|sdet|test\s+engineer|embedded|firmware)\b/.test(combined)) {
    return 'Software Engineering';
  }
  return 'General Early Career';
}

function inferEmploymentTypeAndCategory(params: {
  title: string;
  employmentTypeHint?: string | null;
  descriptionText: string;
  fallbackCategory?: OpportunityCategory;
}): {
  category: OpportunityCategory;
  employmentType: AtsPostingAnalysisResult['employmentType'];
  internshipTypeAndDuration: string | null;
} {
  const title = params.title;
  const hint = cleanText(params.employmentTypeHint || '').toLowerCase();
  const combinedHint = `${title} ${hint}`;

  let employmentType: AtsPostingAnalysisResult['employmentType'] = 'Full-time';
  // Never default a non-internship full-time ATS posting to "Internships" just because
  // the source's first supported category happens to be "Internships".
  let category: OpportunityCategory =
    params.fallbackCategory && params.fallbackCategory !== 'Internships'
      ? params.fallbackCategory
      : 'Jobs';
  let internshipTypeAndDuration: string | null = null;

  if (INTERNSHIP_TITLE_RE.test(title) || /\bintern\b|\binternship\b/.test(hint)) {
    employmentType = 'Internship';
    category = 'Internships';

    const seasonMatch = title.match(/\b(summer|winter|spring|fall|autumn|research|industrial|6[\s-]*month|3[\s-]*month)\b/i);
    const durationMatch = params.descriptionText.match(
      /\b(\d{1,2}\s*(?:-|–|to)\s*\d{1,2}\s*(?:weeks?|months?)|\d{1,2}\s*(?:weeks?|months?)\s*(?:internship|duration|program|engagement)|(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+202\d\s*(?:-|–|to)\s*(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+202\d)\b/i
    );
    const parts: string[] = [];
    if (seasonMatch) parts.push(`${seasonMatch[1]} internship`);
    if (durationMatch) parts.push(cleanText(durationMatch[1]));
    internshipTypeAndDuration = parts.length > 0 ? parts.join(' — ') : 'Internship (duration unspecified)';
  } else if (APPRENTICE_TITLE_RE.test(combinedHint)) {
    employmentType = 'Apprenticeship';
    category = 'Apprenticeships';
  } else if (FELLOWSHIP_TITLE_RE.test(combinedHint)) {
    employmentType = 'Fellowship';
    category = 'Fellowships';
  } else if (/\bpart[\s-]*time\b/.test(hint)) {
    employmentType = 'Part-time';
    category = 'Jobs';
  } else if (/\bcontract\b|\btemporary\b|\bfreelance\b/.test(hint)) {
    employmentType = 'Contract';
    category = 'Jobs';
  } else if (NEW_GRAD_TITLE_RE.test(title)) {
    employmentType = 'Full-time';
    category = 'Jobs';
  }

  return { category, employmentType, internshipTypeAndDuration };
}

// =============================================================================
// Experience, Degree, Discipline, Batch, Skills & Compensation Extraction
// =============================================================================

const CANONICAL_SKILLS_MATCHERS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: 'Python', re: /\bpython\b/i },
  { label: 'Java', re: /\bjava\b(?!script)/i },
  { label: 'JavaScript', re: /\bjavascript\b|\bjs\b/i },
  { label: 'TypeScript', re: /\btypescript\b/i },
  { label: 'C++', re: /\bc\+\+\b/i },
  { label: 'Go', re: /\bgolang\b|\bgo\s+(?:programming|language|services|backend)\b/i },
  { label: 'Rust', re: /\brust\b/i },
  { label: 'React', re: /\breact(?:\.js|js)?\b/i },
  { label: 'Node.js', re: /\bnode(?:\.js|js)\b/i },
  { label: 'SQL', re: /\bsql\b|\bpostgresql\b|\bmysql\b/i },
  { label: 'Machine Learning', re: /\bmachine\s+learning\b|\bdeep\s+learning\b|\bpytorch\b|\btensorflow\b/i },
  { label: 'Data Structures & Algorithms', re: /\bdata\s+structures?\b|\balgorithms?\b|\bdsa\b/i },
  { label: 'AWS / Cloud', re: /\baws\b|\bgcp\b|\bazure\b|\bkubernetes\b|\bdocker\b/i },
  { label: 'Linux / Networking', re: /\blinux\b|\btcp\/ip\b|\bnetworking\b/i },
  { label: 'Cybersecurity', re: /\bcybersecurity\b|\bowasp\b|\bsiem\b|\bappsec\b/i },
  { label: 'Figma / UX Design', re: /\bfigma\b|\bwirefram|\bprototyp|\buser\s+research\b/i },
  { label: 'Product Strategy', re: /\bproduct\s+roadmap\b|\bproduct\s+strategy\b|\bprd\b|\buser\s+stories\b/i },
  { label: 'Excel / Financial Modeling', re: /\bfinancial\s+model|\bexcel\b|\btally\b|\baccounting\b/i },
  { label: 'Data Analytics / BI', re: /\btableau\b|\bpower\s*bi\b|\blooker\b|\bdata\s+visuali[sz]ation\b/i },
  { label: 'Communication & Stakeholder Management', re: /\bstakeholder\s+management\b|\bwritten\s+and\s+verbal\s+communication\b/i },
  { label: 'Digital Marketing / SEO', re: /\bseo\b|\bsem\b|\bgoogle\s+analytics\b|\bperformance\s+marketing\b/i },
  { label: 'Recruitment / HR Operations', re: /\brecruitment\s+coordination\b|\binterview\s+scheduling\b|\bhris\b/i },
  { label: 'Operations & Process Analysis', re: /\bprocess\s+improvement\b|\broot\s+cause\b|\bsupply\s+chain\b|\boperations\b/i },
];

function extractExplicitCompensationFromText(text: string): string | null {
  if (!text) return null;
  // INR stipend / CTC ranges (only when explicitly written with currency symbol/code)
  const inrMatch = text.match(
    /(?:₹|INR|Rs\.?)\s*\d[\d,.]*(?:\s*(?:k|K|L|LPA|Lakhs?|lakhs?|per\s+month|\/month|pm|p\.m\.|per\s+annum|\/year))?(?:\s*(?:-|–|—|to)\s*(?:₹|INR|Rs\.?)?\s*\d[\d,.]*(?:\s*(?:k|K|L|LPA|Lakhs?|lakhs?|per\s+month|\/month|pm|p\.m\.|per\s+annum|\/year))?)?/i
  );
  if (inrMatch && inrMatch[0].trim().length >= 4) {
    return cleanText(inrMatch[0]).slice(0, 90);
  }
  const lpaMatch = text.match(
    /\b\d{1,2}(?:\.\d+)?\s*(?:-|–|to)\s*\d{1,2}(?:\.\d+)?\s*LPA\b/i
  );
  if (lpaMatch) {
    return cleanText(lpaMatch[0]);
  }
  return null;
}

function extractExplicitDeadlineFromText(text: string): string | null {
  if (!text) return null;
  const match = text.match(
    /(?:application\s+deadline|apply\s+by|closing\s+date|last\s+date\s+to\s+apply|applications?\s+close\s+on)[:\s]+([A-Za-z0-9,\-\/ ]{6,32})/i
  );
  if (!match) return null;
  const candidate = cleanText(match[1]).replace(/[.;].*$/, '').trim();
  // Must contain a digit/year/month to avoid capturing generic prose like "as soon as possible"
  if (/\b(?:202[5-9]|203\d|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b/i.test(candidate)) {
    return candidate.slice(0, 40);
  }
  return null;
}

/**
 * Full ATS posting analysis evaluating title + description + structured fields.
 */
export function analyzeAtsPosting(input: AtsPostingAnalysisInput): AtsPostingAnalysisResult {
  const title = cleanText(input.title || '');
  const description = cleanText(input.descriptionText || '');
  const lowerDesc = description.toLowerCase();
  const lowerTitle = title.toLowerCase();

  // 1. Geographic & remote analysis
  const geo = evaluateAtsGeographicEligibility({
    primaryLocation: input.primaryLocation,
    secondaryLocations: input.secondaryLocations,
    title,
    descriptionText: description,
    workplaceTypeHint: input.workplaceTypeHint,
    isRemoteHint: input.isRemoteHint,
  });

  // 2. Employment type, category & domain
  const emp = inferEmploymentTypeAndCategory({
    title,
    employmentTypeHint: input.employmentTypeHint,
    descriptionText: description,
    fallbackCategory: input.fallbackCategory,
  });
  const roleDomain = classifyAtsRoleDomain(title, input.department, input.team);

  // 3. Experience extraction (strictly from explicit statements in JD or explicit numeric ranges)
  let minExperienceMonths: number | undefined;
  let maxExperienceMonths: number | null = null;
  let experienceRequirementStatus: AtsPostingAnalysisResult['experienceRequirementStatus'] = 'unknown';
  let explicitlyAcceptsFreshers = false;

  // 3a. Numeric month range (e.g. "0-18 months", "no more than 18 months", "0-6 months")
  const maxMonthsMatch = description.match(
    /\b(?:no\s+more\s+than|up\s+to|maximum(?:\s+of)?|max\.?|less\s+than)\s*(\d{1,2})\s*months?\s+(?:of\s+)?(?:relevant\s+|full[\s-]*time\s+|professional\s+|industry\s+|work\s+)?experience\b/i
  );
  if (maxMonthsMatch) {
    const m = Number(maxMonthsMatch[1]);
    if (m >= 0 && m <= 36) {
      minExperienceMonths = 0;
      maxExperienceMonths = m;
      experienceRequirementStatus = 'zero_experience_explicit';
      explicitlyAcceptsFreshers = true;
    }
  }

  // 3b. Numeric year range (e.g. "0-2 years", "1-3 years", "3-5 years of product management experience")
  if (experienceRequirementStatus === 'unknown') {
    const yearRangeMatch = description.match(
      /\b(\d{1,2})\s*(?:-|–|—|to)\s*(\d{1,2})\s*\+?\s*years?\s+(?:of\s+)?(?:[a-z0-9/+&-]+\s+){0,5}experience\b/i
    );
    if (yearRangeMatch) {
      const minY = Number(yearRangeMatch[1]);
      const maxY = Number(yearRangeMatch[2]);
      if (minY >= 0 && maxY >= minY && maxY <= 20) {
        minExperienceMonths = minY * 12;
        maxExperienceMonths = maxY * 12;
        experienceRequirementStatus = minY === 0 ? 'zero_experience_explicit' : 'explicit_range';
        if (minY === 0) explicitlyAcceptsFreshers = true;
      }
    }
  }

  // 3c. Explicit minimum years (e.g. "3+ years of experience", "Minimum 4+ years of production backend engineering experience")
  if (experienceRequirementStatus === 'unknown') {
    const minYearMatch =
      description.match(
        /\b(?:at\s+least|minimum(?:\s+of)?|min\.?)\s*(\d{1,2})\s*\+?\s*years?\s+(?:of\s+)?(?:[a-z0-9/+&-]+\s+){0,5}experience\b/i
      ) ||
      description.match(
        /\b(\d{1,2})\+\s*years?\s+(?:of\s+)?(?:[a-z0-9/+&-]+\s+){0,5}experience\b/i
      );
    if (minYearMatch) {
      const minY = Number(minYearMatch[1]);
      if (minY > 0 && minY <= 20) {
        minExperienceMonths = minY * 12;
        maxExperienceMonths = null;
        experienceRequirementStatus = 'explicit_range';
      } else if (minY === 0) {
        minExperienceMonths = 0;
        maxExperienceMonths = 0;
        experienceRequirementStatus = 'zero_experience_explicit';
        explicitlyAcceptsFreshers = true;
      }
    }
  }

  // 3d. Explicit maximum years (e.g. "up to 2 years of experience", "less than 1 year of experience")
  if (experienceRequirementStatus === 'unknown') {
    const maxYearMatch = description.match(
      /\b(?:up\s+to|maximum(?:\s+of)?|max\.?|less\s+than|under)\s*(\d{1,2})\s*years?\s+(?:of\s+)?(?:[a-z0-9/+&-]+\s+){0,5}experience\b/i
    );
    if (maxYearMatch) {
      const maxY = Number(maxYearMatch[1]);
      if (maxY >= 0 && maxY <= 10) {
        minExperienceMonths = 0;
        maxExperienceMonths = maxY * 12;
        experienceRequirementStatus = 'zero_experience_explicit';
        explicitlyAcceptsFreshers = true;
      }
    }
  }

  // 3e. Explicit zero-experience / fresher wording in JD
  if (
    /\b(?:no\s+prior\s+(?:work\s+|industry\s+|professional\s+)?experience\s+(?:required|needed|necessary)|freshers?\s+(?:are\s+)?(?:welcome|eligible|encouraged|may\s+apply|can\s+apply)|0\s*years?\s+(?:of\s+)?experience|fresher\s+or\s+previous)\b/i.test(
      lowerDesc
    )
  ) {
    explicitlyAcceptsFreshers = true;
    if (experienceRequirementStatus === 'unknown') {
      minExperienceMonths = 0;
      maxExperienceMonths = 0;
      experienceRequirementStatus = 'zero_experience_explicit';
    }
  }

  // 4. Degrees, disciplines, graduation batches & academic stages (STRICTLY explicit)
  const degrees = new Set<string>();
  if (/\b(?:b\.?\s*tech|b\.?\s*e\.?|bachelor(?:'s)?\s+(?:of\s+)?(?:technology|engineering|science|arts|degree)|bs\/ba|b\.?s\.?\s+in\b)\b/i.test(description)) {
    degrees.add('B.Tech / B.E.');
  }
  if (/\b(?:m\.?\s*tech|m\.?\s*e\.?|m\.?\s*s\.?\s+in|master(?:'s)?\s+(?:of\s+)?(?:technology|science|engineering|degree)|mca\b)\b/i.test(description)) {
    degrees.add('M.Tech / M.E. / MCA');
  }
  if (/\b(?:b\.?\s*sc\.?|bca\b|bachelor\s+of\s+science)\b/i.test(description)) {
    degrees.add('B.Sc / BCA');
  }
  if (/\b(?:mba\b|pgdm\b|master\s+of\s+business)\b/i.test(description)) {
    degrees.add('MBA / PGDM');
  }
  if (/\b(?:b\.?\s*com\b|bba\b|chartered\s+accountant|\bca\s+inter|cfa\b)\b/i.test(description)) {
    degrees.add('B.Com / BBA / Finance');
  }
  if (/\b(?:b\.?\s*des\b|m\.?\s*des\b|bachelor.*design|master.*design)\b/i.test(description)) {
    degrees.add('B.Des / M.Des');
  }
  if (/\b(?:ph\.?\s*d\.?|doctoral|doctorate)\b/i.test(description)) {
    degrees.add('PhD / Doctoral');
  }

  const disciplines = new Set<string>();
  if (/\b(?:computer\s+science|cse\b|cs\b\s+or\s+related)\b/i.test(description)) disciplines.add('Computer Science');
  if (/\b(?:information\s+technology|\bit\b\s+or\s+related|software\s+engineering)\b/i.test(description)) disciplines.add('Information Technology');
  if (/\b(?:electronics|ece\b|electrical\s+engineering|circuital)\b/i.test(description)) disciplines.add('Electronics & Electrical');
  if (/\b(?:data\s+science|statistics|mathematics|applied\s+math)\b/i.test(description)) disciplines.add('Data Science & Mathematics');
  if (/\b(?:human[\s-]computer\s+interaction|hci\b|interaction\s+design|graphic\s+design|product\s+design)\b/i.test(description)) disciplines.add('Design / HCI');
  if (/\b(?:finance|accounting|economics|commerce)\b/i.test(description)) disciplines.add('Finance & Economics');
  if (/\b(?:business\s+administration|management|marketing|human\s+resources)\b/i.test(description)) disciplines.add('Business & Management');

  const batches = new Set<number>();
  const batchPatterns = [
    /\b(?:class\s+of|batch\s+of|graduating\s+(?:in\s+)?|graduation\s+(?:in|year)?\s*|obtained\s+by\s+(?:summer|winter|spring|fall)?\s*)(202[5-9]|203[0-2])\b/gi,
    /\b(202[5-9]|203[0-2])\s*(?:graduates?|batch|passouts?|pass[\s-]*outs?)\b/gi,
  ];
  for (const bp of batchPatterns) {
    for (const m of description.matchAll(bp)) {
      batches.add(Number(m[1]));
    }
  }

  const stages = new Set<AcademicStage>();
  if (/\b(?:penultimate|pre-final|third\s+year|3rd\s+year)\b/i.test(lowerDesc)) {
    stages.add('Third Year');
  }
  if (/\b(?:final\s+year|4th\s+year|graduating\s+student|currently\s+pursuing.*final)\b/i.test(lowerDesc)) {
    stages.add('Final Year');
  }
  if (
    /\b(?:recent\s+graduate|new\s+grad|university\s+graduate|fresh\s+graduate)\b/i.test(
      `${lowerDesc} ${lowerTitle}`
    )
  ) {
    stages.add('Recent Graduate');
  }
  if (
    /\b(?:currently\s+enrolled|currently\s+pursuing)\b/i.test(lowerDesc) &&
    stages.size === 0 &&
    /\b(?:bachelor|undergraduate|b\.?\s*tech)\b/i.test(lowerDesc)
  ) {
    stages.add('Third Year');
    stages.add('Final Year');
  }
  if (
    experienceRequirementStatus === 'explicit_range' &&
    minExperienceMonths !== undefined &&
    minExperienceMonths <= 24 &&
    (maxExperienceMonths === null || maxExperienceMonths <= 36)
  ) {
    stages.add('Early Career (0-3 Yrs)');
  }

  // Graduation requirements excerpt if explicitly stated
  const gradReqMatch = description.match(
    /(?:currently\s+(?:enrolled|pursuing)[^.]{10,180}\.|cgpa[^.]{3,100}\.|bachelor'?s[^.]{10,180}\.|graduating\s+in[^.]{5,120}\.)/i
  );
  const graduationRequirementsSummary = gradReqMatch ? cleanText(gradReqMatch[0]).slice(0, 240) : null;

  // 5. Skills (matched strictly from description + title)
  const skillsSource = `${title} ${description}`;
  const requiredSkills: string[] = [];
  for (const matcher of CANONICAL_SKILLS_MATCHERS) {
    if (matcher.re.test(skillsSource)) {
      requiredSkills.push(matcher.label);
      if (requiredSkills.length >= 12) break;
    }
  }

  // 6. Disclosed compensation & explicit deadline (never fabricated)
  const disclosedCompensation =
    (input.explicitCompensationText && cleanText(input.explicitCompensationText)) ||
    extractExplicitCompensationFromText(description);
  const compensationType: OpportunityRecord['compensationType'] =
    emp.employmentType === 'Internship' || emp.employmentType === 'Fellowship' || emp.employmentType === 'Apprenticeship'
      ? 'Stipend'
      : 'Salary';

  const explicitDeadlineText =
    (input.explicitDeadlineText && cleanText(input.explicitDeadlineText)) ||
    extractExplicitDeadlineFromText(description);

  // 7. Audience Relevance Classification (combining geo + title + JD)
  const audienceReasons: string[] = [];
  const isSeniorTitle =
    SENIOR_OR_EXPERIENCED_TITLE_RE.test(title) && !ENTRY_MANAGER_EXCEPTION_RE.test(title);
  const isInternshipOrStudent =
    emp.employmentType === 'Internship' ||
    INTERNSHIP_TITLE_RE.test(title) ||
    /\bcurrently\s+enrolled\s+in\s+a\s+(?:bachelor|undergraduate|master|ph\.?d|degree)\b/i.test(lowerDesc);
  const isNewGrad = NEW_GRAD_TITLE_RE.test(title) || /\bnew\s+grad\s+(?:program|candidates|cohort)\b/i.test(lowerDesc);
  const isEntryTrackTitle = ENTRY_TRACK_TITLE_RE.test(title);
  const requires3PlusYears = minExperienceMonths !== undefined && minExperienceMonths >= 36;
  const requiresEarlyCareerRange =
    minExperienceMonths !== undefined &&
    minExperienceMonths > 0 &&
    minExperienceMonths < 36 &&
    (maxExperienceMonths === null || maxExperienceMonths <= 48);

  let audienceCategory: AtsAudienceRelevanceCategory;
  let eligibleForStudentStaging = false;
  let recommendedModerationAction: AtsPostingAnalysisResult['recommendedModerationAction'];

  if (geo.status === 'non_india_excluded' || geo.status === 'geographic_uncertain') {
    audienceCategory = 'geographic_eligibility_uncertain';
    eligibleForStudentStaging = false;
    recommendedModerationAction = 'exclude_non_india_or_uncertain_geo';
    audienceReasons.push(...geo.reasons);
  } else if (isSeniorTitle || requires3PlusYears) {
    audienceCategory = 'experienced_excluded';
    eligibleForStudentStaging = false;
    recommendedModerationAction = 'exclude_experienced';
    if (isSeniorTitle) {
      audienceReasons.push(`Title "${title}" indicates senior, lead, or management seniority.`);
    }
    if (requires3PlusYears) {
      audienceReasons.push(
        `Job description explicitly requires at least ${Math.round((minExperienceMonths ?? 36) / 12)}+ years of experience (excluded even if title uses Associate/Junior).`
      );
    }
  } else if (isInternshipOrStudent) {
    audienceCategory = 'explicit_internship_or_student';
    eligibleForStudentStaging = true;
    recommendedModerationAction = 'stage_for_review';
    audienceReasons.push('Explicit internship / student enrollment role in India-eligible location.');
  } else if (isNewGrad) {
    audienceCategory = 'explicit_new_grad';
    eligibleForStudentStaging = true;
    recommendedModerationAction = 'stage_for_review';
    audienceReasons.push('Explicit new graduate / campus / university grad role in India-eligible location.');
  } else if (explicitlyAcceptsFreshers || experienceRequirementStatus === 'zero_experience_explicit') {
    audienceCategory = 'explicitly_accepts_freshers';
    eligibleForStudentStaging = true;
    recommendedModerationAction = 'stage_for_review';
    audienceReasons.push('Job description explicitly accepts freshers or 0 years of experience.');
  } else if (requiresEarlyCareerRange) {
    audienceCategory = 'early_career';
    eligibleForStudentStaging = true;
    recommendedModerationAction = 'stage_for_review';
    audienceReasons.push(
      `Early-career experience range explicitly stated (${Math.round((minExperienceMonths ?? 12) / 12)}${
        maxExperienceMonths !== null ? `–${Math.round(maxExperienceMonths / 12)}` : '+'
      } years); NOT marked fresher-eligible.`
    );
  } else {
    audienceCategory = 'experience_unknown';
    // Non-senior India-eligible role where experience is omitted from JD.
    // Stage for human moderation (never auto-publish) ONLY if title is an entry/contributor role
    // without seniority markers (`Senior`/`Staff`/`Lead`/`Manager`/`II`/`III`/etc.), AND flag
    // explicitly for human review of unknown experience.
    const hasEntryOrContributorTrackCue =
      isEntryTrackTitle ||
      emp.employmentType === 'Apprenticeship' ||
      emp.employmentType === 'Fellowship' ||
      /\b(?:engineer|developer|designer|scientist|researcher|analyst|associate|coordinator|specialist|trainee|graduate|technologist)\b/i.test(
        title
      );
    eligibleForStudentStaging = hasEntryOrContributorTrackCue;
    recommendedModerationAction = hasEntryOrContributorTrackCue
      ? 'stage_with_unknown_fields_review'
      : 'exclude_experienced';
    audienceReasons.push(
      hasEntryOrContributorTrackCue
        ? 'India-eligible non-senior contributor title with unspecified experience requirement; staged for manual eligibility confirmation (experience preserved as unknown).'
        : 'Experience requirement is unspecified and title does not clearly indicate student, fresher, or entry-level contributor track; excluded from automated staging to prevent experienced-role pollution.'
    );
  }

  const eligibleDegrees = Array.from(degrees);
  const academicDisciplines = Array.from(disciplines);
  const eligibleBatches = Array.from(batches).sort((a, b) => a - b);
  const eligibleStages = Array.from(stages);

  const unknownEligibilityFields: string[] = [];
  if (experienceRequirementStatus === 'unknown') unknownEligibilityFields.push('experience');
  if (eligibleDegrees.length === 0) unknownEligibilityFields.push('degrees');
  if (eligibleBatches.length === 0) unknownEligibilityFields.push('batches');
  if (eligibleStages.length === 0) unknownEligibilityFields.push('stages');

  const unknownMetadataFields: string[] = [...unknownEligibilityFields];
  if (!disclosedCompensation) unknownMetadataFields.push('compensation');
  if (!explicitDeadlineText) unknownMetadataFields.push('deadline');

  return {
    category: emp.category,
    roleDomain,
    employmentType: emp.employmentType,
    internshipTypeAndDuration: emp.internshipTypeAndDuration,
    workMode: geo.workMode,
    geographicStatus: geo.status,
    geographicReasons: geo.reasons,
    audienceCategory,
    eligibleForStudentStaging,
    audienceReasons,
    explicitlyAcceptsFreshers,
    ...(minExperienceMonths !== undefined ? { minExperienceMonths } : {}),
    maxExperienceMonths,
    experienceRequirementStatus,
    eligibleDegrees,
    academicDisciplines,
    eligibleBatches,
    eligibleStages,
    graduationRequirementsSummary,
    requiredSkills,
    disclosedCompensation,
    compensationType,
    explicitDeadlineText,
    unknownEligibilityFields,
    unknownMetadataFields,
    recommendedModerationAction,
  };
}

/**
 * Lightweight pre-filter used on listing-only endpoints (such as Greenhouse `/jobs`
 * before bounded individual detail fetches) to avoid wasting HTTP calls on non-India
 * or clearly senior/executive listings while keeping all potentially relevant India
 * entry/student/associate/early-career postings for full JD evaluation.
 */
export function evaluateLightweightAtsListingPromising(params: {
  title?: string | null;
  primaryLocation?: string | null;
  secondaryLocations?: string[];
  workplaceTypeHint?: string | null;
  isRemoteHint?: boolean | null;
}): {
  promising: boolean;
  priorityScore: number;
  geographicStatus: AtsGeographicEligibilityStatus;
  isExplicitlySeniorTitle: boolean;
  isEntryOrStudentTitle: boolean;
  reasons: string[];
} {
  const title = cleanText(params.title || '');
  const geo = evaluateAtsGeographicEligibility({
    primaryLocation: params.primaryLocation,
    secondaryLocations: params.secondaryLocations,
    title,
    workplaceTypeHint: params.workplaceTypeHint,
    isRemoteHint: params.isRemoteHint,
  });

  const isIndiaEligible =
    geo.status === 'india_explicit' || geo.status === 'india_remote_eligible';
  const isExplicitlySeniorTitle =
    SENIOR_OR_EXPERIENCED_TITLE_RE.test(title) && !ENTRY_MANAGER_EXCEPTION_RE.test(title);
  const isIntern = INTERNSHIP_TITLE_RE.test(title);
  const isNewGrad = NEW_GRAD_TITLE_RE.test(title);
  const isEntry = ENTRY_TRACK_TITLE_RE.test(title);
  const isEntryOrStudentTitle = isIntern || isNewGrad || isEntry;

  const reasons = [...geo.reasons];
  if (isExplicitlySeniorTitle) {
    reasons.push(`Title "${title}" indicates senior/leadership role.`);
  }
  if (isEntryOrStudentTitle) {
    reasons.push(`Title "${title}" indicates student, intern, new-grad, or early-career track.`);
  }

  const priorityScore = !isIndiaEligible || isExplicitlySeniorTitle
    ? 0
    : isIntern
      ? 100
      : isNewGrad
        ? 95
        : isEntry
          ? 85
          : 40;

  return {
    promising: isIndiaEligible && !isExplicitlySeniorTitle,
    priorityScore,
    geographicStatus: geo.status,
    isExplicitlySeniorTitle,
    isEntryOrStudentTitle,
    reasons,
  };
}
