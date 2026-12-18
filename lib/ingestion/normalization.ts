import {
  OpportunityCategory,
  AcademicStage,
  WorkMode,
  DeadlineType,
  OPPORTUNITY_CATEGORIES,
  OpportunityRecord,
  parseExactOfficialDeadlineTimestamp,
} from '@/lib/opportunities-data';
import {
  RawExtractionPayload,
  RegisteredSource,
  NormalizedOpportunityCandidate,
  DeadlineConfidenceStatus,
  RecurrenceCycleStatus,
  OpportunityTrustStatus,
} from '@/lib/ingestion/ingestion-types';

const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'ref',
  'referrer',
  'fbclid',
  'gclid',
  'mc_cid',
  'mc_eid',
  'source',
]);

export function cleanText(input: string | undefined | null): string {
  if (!input) return '';
  return input
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function normalizeOrganizationKey(org: string | undefined | null): string {
  const cleaned = cleanText(org).toLowerCase();
  if (!cleaned) return '';
  return cleaned
    .replace(/\b(private limited|pvt\.?\s*ltd\.?|limited|ltd\.?|corporation|corp\.?|inc\.?|india)\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function normalizeTitleKey(title: string | undefined | null): string {
  const cleaned = cleanText(title).toLowerCase();
  if (!cleaned) return '';
  return cleaned
    .replace(/\b(202[4-9]|203[0-2])\b/g, '')
    .replace(/\b(batch|cohort|edition|cycle|applications|open)\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const EMPLOYER_DISPLAY_ALIASES: Record<string, string> = {
  fampay: 'FamPay',
  'fam fampay': 'FamPay',
  'fam app': 'FamPay',
  rubrik: 'Rubrik',
  paytm: 'Paytm',
  one97: 'Paytm',
  'one97 communications': 'Paytm',
  'sarvam ai': 'Sarvam AI',
  sarvam: 'Sarvam AI',
  hevo: 'Hevo Data',
  'hevo data': 'Hevo Data',
  meesho: 'Meesho',
  celonis: 'Celonis',
  zscaler: 'Zscaler',
  stripe: 'Stripe',
  razorpay: 'Razorpay',
  groww: 'Groww',
  composio: 'Composio',
};

/**
 * Normalizes messy ATS board/company names (e.g. "Rubrik Job Board", "Fam (FamPay)",
 * "Sarvam AI Careers (Ashby)") into clean canonical employer display names and comparison keys.
 */
export function canonicalizeEmployerName(rawName: string | undefined | null): {
  displayName: string;
  canonicalKey: string;
} {
  let cleaned = cleanText(rawName);
  if (!cleaned) return { displayName: '', canonicalKey: '' };

  // Strip ATS platform/board labels in parentheses or suffixes
  cleaned = cleaned
    .replace(/\s*\((?:greenhouse|lever|ashby|workday|smartrecruiters|job\s*board|careers?)[^)]*\)\s*/gi, ' ')
    .replace(/\s*[-–|]\s*(?:official\s+)?(?:careers?|jobs?|job\s*board|hiring|talent)\b.*$/i, '')
    .replace(/\s+\b(?:official\s+)?(?:job\s+boards?|careers?\s+(?:portal|page)|careers?)\b$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // Explicit alias check on cleaned or parenthetical forms like "Fam (FamPay)"
  const parenAliasMatch = /\(([^)]+)\)/.exec(cleaned);
  const candidatesToCheck = [
    normalizeOrganizationKey(cleaned),
    parenAliasMatch ? normalizeOrganizationKey(parenAliasMatch[1]) : '',
    normalizeOrganizationKey(cleaned.replace(/\([^)]*\)/g, ' ')),
  ].filter(Boolean);

  for (const key of candidatesToCheck) {
    if (EMPLOYER_DISPLAY_ALIASES[key]) {
      const displayName = EMPLOYER_DISPLAY_ALIASES[key];
      return {
        displayName,
        canonicalKey: normalizeOrganizationKey(displayName),
      };
    }
  }

  return {
    displayName: cleaned,
    canonicalKey: normalizeOrganizationKey(cleaned),
  };
}

/**
 * Strips HTML tags, collapses whitespace, and lowercases text for noise-tolerant
 * material change comparison without fabricating or mutating stored source prose.
 */
export function normalizeComparisonText(input: string | undefined | null): string {
  const cleaned = cleanText(input);
  if (!cleaned) return '';
  return cleaned
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/(\d),(\d)/g, '$1$2')
    .replace(/\b(rs|inr)\.(?=\s*\d)/gi, '$1 ')
    .replace(/[,;•·|–—]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function canonicalizeUrl(rawUrl: string | undefined | null): {
  canonicalUrl: string;
  isValid: boolean;
  error: string | null;
  removedParams: string[];
} {
  const trimmed = cleanText(rawUrl);
  if (!trimmed) {
    return { canonicalUrl: '', isValid: false, error: 'URL is empty or missing', removedParams: [] };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { canonicalUrl: '', isValid: false, error: `Malformed URL: "${trimmed}"`, removedParams: [] };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      canonicalUrl: '',
      isValid: false,
      error: `Unsupported URL protocol "${parsed.protocol}" (only http/https allowed)`,
      removedParams: [],
    };
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const cleanParams = new URLSearchParams();
  const removedParams: string[] = [];
  const sortedKeys = Array.from(parsed.searchParams.keys()).sort();
  for (const key of sortedKeys) {
    if (!TRACKING_PARAMS.has(key.toLowerCase())) {
      const val = parsed.searchParams.get(key);
      if (val !== null && val !== '') {
        cleanParams.set(key, val);
      }
    } else {
      removedParams.push(key.toLowerCase());
    }
  }

  let pathname = parsed.pathname.replace(/\/{2,}/g, '/');
  if (pathname.length > 1 && pathname.endsWith('/')) {
    pathname = pathname.slice(0, -1);
  }

  const queryString = cleanParams.toString();
  const canonicalUrl = `https://${host}${pathname}${queryString ? `?${queryString}` : ''}`;

  return { canonicalUrl, isValid: true, error: null, removedParams };
}

const AMBIGUOUS_DEADLINE_PATTERNS = [
  /\bexpected\b/i,
  /\btentative\b/i,
  /\busually\b/i,
  /\btypically\b/i,
  /\bapprox/i,
  /\blikely\b/i,
  /\btba\b/i,
  /\btbd\b/i,
  /\bto be announced\b/i,
  /\bnot yet announced\b/i,
  /\bcoming soon\b/i,
  /\bestimated\b/i,
];

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

const DANGEROUS_TEXT_RE =
  /[\u0000-\u001F\u007F]|<\s*script\b|javascript\s*:|data\s*:\s*text\/html|on(?:error|load|click|focus|mouseover)\s*=/i;

export function isStrictIsoCalendarDate(isoDate: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 2015 || year > 2040 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() + 1 === month &&
    check.getUTCDate() === day
  );
}

/**
 * Normalizes an explicit assessment / examination date ONLY when an unambiguous calendar date
 * is present in the source text. Never infers examination dates from exam names or cycles.
 */
export function normalizeOptionalAssessmentDate(
  rawAssessmentDate: string | undefined | null,
  referenceDateIso = '2026-11-01'
): { assessmentDate?: string; rejectedUnsafeOrAmbiguous: boolean } {
  const preserved = cleanText(rawAssessmentDate);
  if (!preserved) return { rejectedUnsafeOrAmbiguous: false };
  if (DANGEROUS_TEXT_RE.test(preserved) || preserved.length > 160) {
    return { rejectedUnsafeOrAmbiguous: true };
  }
  for (const pattern of AMBIGUOUS_DEADLINE_PATTERNS) {
    if (pattern.test(preserved)) {
      return { rejectedUnsafeOrAmbiguous: true };
    }
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(preserved)) {
    return isStrictIsoCalendarDate(preserved)
      ? { assessmentDate: preserved, rejectedUnsafeOrAmbiguous: false }
      : { rejectedUnsafeOrAmbiguous: true };
  }
  const detail = normalizeIndianDateAndDeadline({
    rawDeadlineText: preserved,
    isIndianSourceContext: true,
    referenceDateIso,
  });
  if (detail.isConfirmedDate && detail.normalizedIsoDate && isStrictIsoCalendarDate(detail.normalizedIsoDate)) {
    return { assessmentDate: detail.normalizedIsoDate, rejectedUnsafeOrAmbiguous: false };
  }
  return { rejectedUnsafeOrAmbiguous: true };
}

/**
 * Normalizes an explicit application fee disclosure. Never infers "Free" or "INR 0" when absent.
 */
export function normalizeOptionalApplicationFee(
  rawFeeText: string | undefined | null
): { applicationFee?: string; rejectedUnsafe: boolean } {
  const preserved = cleanText(rawFeeText);
  if (!preserved) return { rejectedUnsafe: false };
  if (DANGEROUS_TEXT_RE.test(preserved) || preserved.length > 160) {
    return { rejectedUnsafe: true };
  }
  return { applicationFee: preserved, rejectedUnsafe: false };
}

/**
 * Enforces MaukaLoop's strict deadline evidence discipline:
 * Never silently converts "expected", "tentative", "usually opens in March", or empty text
 * into a confirmed YYYY-MM-DD deadline.
 */
export function normalizeDeadline(
  rawDeadlineText: string | undefined | null,
  referenceDateIso = '2026-11-01'
): {
  deadline: string;
  deadlineExactAt?: string;
  deadlineType: DeadlineType;
  deadlineConfidence: DeadlineConfidenceStatus;
  rawDeadlinePreserved: string;
  requiresReview: boolean;
  reviewReason: string | null;
} {
  const preserved = cleanText(rawDeadlineText);

  if (!preserved) {
    return {
      deadline: 'Unknown (Needs Review)',
      deadlineType: 'Historically estimated',
      deadlineConfidence: 'Missing / Unknown (Requires manual review)',
      rawDeadlinePreserved: '(absent in source)',
      requiresReview: true,
      reviewReason: 'Application deadline was absent in the extracted source document.',
    };
  }

  // Explicit "Unspecified" / "Deadline unspecified" / "Not disclosed" must NEVER become Rolling or invalid calendar date
  if (
    /^(?:unspecified|deadline\s+unspecified|not\s+(?:yet\s+)?specified|not\s+disclosed|no\s+(?:fixed\s+)?closing\s+date)$/i.test(
      preserved
    ) ||
    /\b(?:deadline\s+unspecified|no\s+fixed\s+closing\s+date|closing\s+date\s+(?:is\s+)?(?:unspecified|not\s+specified|not\s+disclosed)|deadline\s+(?:is\s+)?(?:unspecified|not\s+specified|not\s+disclosed))\b/i.test(
      preserved
    )
  ) {
    return {
      deadline: 'Unspecified',
      deadlineType: 'Deadline unspecified',
      deadlineConfidence: 'Missing / Unknown (Requires manual review)',
      rawDeadlinePreserved: preserved,
      requiresReview: false,
      reviewReason:
        'Official source leaves application deadline unspecified; confirm current availability independently and never convert to Rolling.',
    };
  }

  // Check for closed/expired keywords
  if (/\b(closed|expired|withdrawn|applications closed)\b/i.test(preserved)) {
    return {
      deadline: 'Closed',
      deadlineType: 'Closed',
      deadlineConfidence: 'Already closed / Expired',
      rawDeadlinePreserved: preserved,
      requiresReview: false,
      reviewReason: null,
    };
  }

  // Check for tentative / ambiguous language FIRST before any date regex!
  for (const pattern of AMBIGUOUS_DEADLINE_PATTERNS) {
    if (pattern.test(preserved)) {
      return {
        deadline: 'Unknown (Needs Review)',
        deadlineType: 'Historically estimated',
        deadlineConfidence: 'Ambiguous / Tentative (Requires manual review)',
        rawDeadlinePreserved: preserved,
        requiresReview: true,
        reviewReason: `Source contains tentative or unconfirmed date phrasing ("${preserved}"). Never auto-promoted to confirmed deadline.`,
      };
    }
  }

  // Rolling applications check
  if (/^(rolling|rolling applications|open all year|ongoing)$/i.test(preserved)) {
    return {
      deadline: 'Rolling',
      deadlineType: 'Rolling applications',
      deadlineConfidence: 'Rolling applications',
      rawDeadlinePreserved: preserved,
      requiresReview: false,
      reviewReason: null,
    };
  }

  let normalizedIso: string | null = null;

  // 1. Direct ISO YYYY-MM-DD (with optional IST/time suffix)
  const isoMatch = preserved.match(/\b(202[4-9]|203[0-2])-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/);
  if (isoMatch) {
    normalizedIso = `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  // 2. DD Month YYYY or Month DD, YYYY (e.g. "22 November 2026" or "Nov 22, 2026")
  if (!normalizedIso) {
    const dmyMatch = preserved.match(
      /\b([0-3]?\d)\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)[,\s]+(202[4-9]|203[0-2])\b/i
    );
    if (dmyMatch) {
      const day = dmyMatch[1].padStart(2, '0');
      const month = MONTH_MAP[dmyMatch[2].toLowerCase()];
      const year = dmyMatch[3];
      if (month) normalizedIso = `${year}-${month}-${day}`;
    }
  }

  if (!normalizedIso) {
    const mdyMatch = preserved.match(
      /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+([0-3]?\d)[,\s]+(202[4-9]|203[0-2])\b/i
    );
    if (mdyMatch) {
      const month = MONTH_MAP[mdyMatch[1].toLowerCase()];
      const day = mdyMatch[2].padStart(2, '0');
      const year = mdyMatch[3];
      if (month) normalizedIso = `${year}-${month}-${day}`;
    }
  }

  if (!normalizedIso) {
    return {
      deadline: 'Unknown (Needs Review)',
      deadlineType: 'Historically estimated',
      deadlineConfidence: 'Ambiguous / Tentative (Requires manual review)',
      rawDeadlinePreserved: preserved,
      requiresReview: true,
      reviewReason: `Could not parse an unambiguous calendar date from "${preserved}".`,
    };
  }

  const exactTs = parseExactOfficialDeadlineTimestamp(preserved);
  // Validate calendar day (e.g. reject 2026-02-31)
  const parsedTime = exactTs
    ? exactTs.epochMs
    : new Date(`${normalizedIso}T23:59:59+05:30`).getTime();
  const [y, m, d] = normalizedIso.split('-').map(Number);
  const checkDate = new Date(Date.UTC(y, m - 1, d));
  if (
    Number.isNaN(parsedTime) ||
    checkDate.getUTCFullYear() !== y ||
    checkDate.getUTCMonth() + 1 !== m ||
    checkDate.getUTCDate() !== d
  ) {
    return {
      deadline: 'Unknown (Needs Review)',
      deadlineType: 'Historically estimated',
      deadlineConfidence: 'Ambiguous / Tentative (Requires manual review)',
      rawDeadlinePreserved: preserved,
      requiresReview: true,
      reviewReason: `Invalid calendar date "${normalizedIso}".`,
    };
  }

  const refHasTime = /T\d{2}:\d{2}/.test(referenceDateIso);
  const refTime = refHasTime
    ? Date.parse(referenceDateIso)
    : new Date(`${referenceDateIso}T00:00:00+05:30`).getTime();
  const isExtended = /\bextended\b/i.test(preserved);

  const isExpiredExact = exactTs && refHasTime ? refTime >= parsedTime : parsedTime < refTime;

  if (isExpiredExact) {
    return {
      deadline: normalizedIso,
      ...(exactTs ? { deadlineExactAt: exactTs.isoTimestamp } : {}),
      deadlineType: 'Closed',
      deadlineConfidence: 'Already closed / Expired',
      rawDeadlinePreserved: preserved,
      requiresReview: true,
      reviewReason: `Extracted deadline (${exactTs ? exactTs.isoTimestamp : normalizedIso}) has already passed relative to ${referenceDateIso}.`,
    };
  }

  return {
    deadline: normalizedIso,
    ...(exactTs ? { deadlineExactAt: exactTs.isoTimestamp } : {}),
    deadlineType: isExtended ? 'Extended' : 'Officially announced',
    deadlineConfidence: 'Confirmed fixed date (IST)',
    rawDeadlinePreserved: preserved,
    requiresReview: false,
    reviewReason: null,
  };
}

export function normalizeCategory(
  rawCategoryHint: string | undefined | null,
  rawTitle: string | undefined | null
): {
  category: OpportunityCategory;
  classification: string;
  requiresReview: boolean;
} {
  const combined = `${cleanText(rawCategoryHint)} ${cleanText(rawTitle)}`.toLowerCase();

  // Direct exact match against OPPORTUNITY_CATEGORIES
  for (const cat of OPPORTUNITY_CATEGORIES) {
    if (cleanText(rawCategoryHint).toLowerCase() === cat.toLowerCase()) {
      return { category: cat, classification: cat, requiresReview: false };
    }
  }

  if (/\b(virtual experience|simulation|forage)\b/.test(combined)) {
    return { category: 'Virtual experiences', classification: 'Virtual simulation', requiresReview: false };
  }
  if (/\b(hackathon|ideathon|codeathon|grid|sih)\b/.test(combined)) {
    return { category: 'Hackathons', classification: 'Hackathon', requiresReview: false };
  }
  if (/\b(scholarship|merit-cum-means|financial grant)\b/.test(combined)) {
    return { category: 'Scholarships', classification: 'Scholarship', requiresReview: false };
  }
  if (/\b(fellowship|jrf|srf|junior research fellow)\b/.test(combined)) {
    return { category: 'Fellowships', classification: 'Fellowship', requiresReview: false };
  }
  if (/\b(open source|gsoc|fossee|outreachy|linux foundation)\b/.test(combined)) {
    return { category: 'Open source', classification: 'Open-source program', requiresReview: false };
  }
  if (/\b(nqt|gate|qualifier test|exam-based)\b/.test(combined)) {
    return { category: 'Exam-based recruitment', classification: 'Exam recruitment', requiresReview: false };
  }
  if (/\b(isro|drdo|nic|barc|government|ministry|psu|aicte)\b/.test(combined) && /\b(research|scientist|intern)\b/.test(combined)) {
    return { category: 'Government', classification: 'Government program', requiresReview: false };
  }
  if (/\b(research intern|summer research|dissertation|laboratory)\b/.test(combined)) {
    return { category: 'Research', classification: 'Research program', requiresReview: false };
  }
  if (/\b(apprentice|apprenticeship|nats|boAt)\b/.test(combined)) {
    return { category: 'Apprenticeships', classification: 'Apprenticeship', requiresReview: false };
  }
  if (/\b(campus expert|student ambassador|student program)\b/.test(combined)) {
    return { category: 'Student programs', classification: 'Student program', requiresReview: false };
  }
  if (/\b(competition|challenge|contest|olympiad)\b/.test(combined)) {
    return { category: 'Competitions', classification: 'Competition', requiresReview: false };
  }
  if (/\b(intern|internship|winter intern|summer intern)\b/.test(combined)) {
    return { category: 'Internships', classification: 'Internship', requiresReview: false };
  }
  if (/\b(off-campus|fresher|software engineer|developer drive|sde|full-time|job)\b/.test(combined)) {
    return { category: 'Jobs', classification: 'Employment', requiresReview: false };
  }

  return {
    category: 'Internships',
    classification: 'Uncategorized (Needs Review)',
    requiresReview: true,
  };
}

const UNDISCLOSED_COMPENSATION_RE =
  /^(?:not\s+(?:stated|disclosed|specified|mentioned)(?:\s+in\s+source.*)?|unspecified|undisclosed|unknown|tba|tbd|n\/a|-|competitive|as\s+per\s+(?:company|industry|institute|organization)\s+(?:norms|standards|policy))$/i;

export function isCompensationDisclosedText(rawComp: string | undefined | null): boolean {
  const cleaned = cleanText(rawComp);
  if (!cleaned) return false;
  return !UNDISCLOSED_COMPENSATION_RE.test(cleaned);
}

function inferUndisclosedCompensationType(context?: {
  category?: OpportunityCategory;
  rawTitle?: string;
}): OpportunityRecord['compensationType'] {
  if (context?.category === 'Scholarships' || context?.category === 'Fellowships') {
    return 'Grant / Scholarship';
  }
  if (context?.category === 'Hackathons' || context?.category === 'Competitions') {
    return 'Prize Pool';
  }
  if (context?.category === 'Internships' || context?.category === 'Apprenticeships') {
    return 'Stipend';
  }
  if (context?.rawTitle && /\b(intern|internship|apprentice)\b/i.test(context.rawTitle)) {
    return 'Stipend';
  }
  return 'Salary';
}

export function normalizeCompensation(
  rawComp: string | undefined | null,
  context?: { category?: OpportunityCategory; rawTitle?: string }
): {
  compensation: string;
  compensationType: OpportunityRecord['compensationType'];
  isDisclosed: boolean;
  requiresReview: boolean;
} {
  const cleaned = cleanText(rawComp);
  if (!cleaned || UNDISCLOSED_COMPENSATION_RE.test(cleaned)) {
    return {
      compensation: 'Not disclosed',
      compensationType: inferUndisclosedCompensationType(context),
      isDisclosed: false,
      requiresReview: true,
    };
  }

  const lower = cleaned.toLowerCase();
  if (/\b(lpa|per annum|\/ year|ctc|salary)\b/.test(lower)) {
    return { compensation: cleaned, compensationType: 'Salary', isDisclosed: true, requiresReview: false };
  }
  if (/\b(prize|pool|cash award|winner)\b/.test(lower)) {
    return { compensation: cleaned, compensationType: 'Prize Pool', isDisclosed: true, requiresReview: false };
  }
  if (/\b(scholarship|grant|tuition|honorarium|fellowship grant)\b/.test(lower)) {
    return { compensation: cleaned, compensationType: 'Grant / Scholarship', isDisclosed: true, requiresReview: false };
  }
  if (/\b(unpaid|no\s+stipend|zero\s+stipend|certificate only|academic credit|volunteer)\b/.test(lower)) {
    return { compensation: cleaned, compensationType: 'Unpaid / Academic', isDisclosed: true, requiresReview: false };
  }
  if (/\b(stipend|\/ month|per month|inr|rs\.?|₹|usd|\$)\b/.test(lower)) {
    return { compensation: cleaned, compensationType: 'Stipend', isDisclosed: true, requiresReview: false };
  }

  return {
    compensation: cleaned,
    compensationType: inferUndisclosedCompensationType(context),
    isDisclosed: true,
    requiresReview: true,
  };
}

const PREFERRED_CLAUSE_RE =
  /\b(preferred|desirable|added\s+advantage|bonus|nice\s+to\s+have|good\s+to\s+have|preferable|plus)\b/i;

export function normalizeEducationAndBatches(
  rawEducationText: string | undefined | null,
  rawEligibilityText: string | undefined | null
): {
  eligibleStages: AcademicStage[];
  eligibleDegrees: string[];
  eligibleBatches: number[];
  preferredQualifications: string[];
  requiresReview: boolean;
} {
  const combined = `${cleanText(rawEducationText)} ${cleanText(rawEligibilityText)}`.trim();
  // Protect academic abbreviations such as B.E. / M.Sc. before splitting
  // sentence clauses. Otherwise "B.E. preferred" becomes a separate
  // "preferred" token and incorrectly promotes B.Tech into a requirement.
  const protectedText = combined.replace(
    /\b[BM]\.(?:E|Sc|Tech|Com|A)\./gi,
    (abbr) => abbr.replace(/\./g, '\u2024')
  );
  const clauses = protectedText
    .split(/(?:\.\s+|\.(?=$)|[;|\n]+)/)
    .map((clause) => cleanText(clause.replace(/\u2024/g, '.')))
    .filter(Boolean);
  const mandatoryClauses: string[] = [];
  const preferredQualifications: string[] = [];
  for (const clause of clauses) {
    if (PREFERRED_CLAUSE_RE.test(clause)) {
      preferredQualifications.push(clause);
    } else {
      mandatoryClauses.push(clause);
    }
  }
  const mandatoryText = mandatoryClauses.join(' ');
  const mandatoryLower = mandatoryText.toLowerCase();

  const stages = new Set<AcademicStage>();
  if (/\b(1st year|first year|freshman|all years)\b/.test(mandatoryLower)) stages.add('First Year');
  if (/\b(2nd year|second year|sophomore|all years)\b/.test(mandatoryLower)) stages.add('Second Year');
  if (/\b(3rd year|third year|pre-final|penultimate|all years)\b/.test(mandatoryLower)) stages.add('Third Year');
  if (/\b(4th year|final year|graduating|all years)\b/.test(mandatoryLower)) stages.add('Final Year');
  if (/\b(recent graduate|graduated|fresher|passout)\b/.test(mandatoryLower)) stages.add('Recent Graduate');
  if (/\b(0-2 yrs|0-3 yrs|early career)\b/.test(mandatoryLower)) stages.add('Early Career (0-3 Yrs)');

  const batchMatches = mandatoryText.match(/\b(202[4-9]|203[0-2])\b/g) || [];
  const batches = Array.from(new Set(batchMatches.map(Number))).sort((a, b) => a - b);

  // Infer stage ONLY when explicit batch year matches without inventing unstated batches
  if (stages.size === 0 && batches.length > 0) {
    if (batches.includes(2030) || batches.includes(2029)) stages.add('First Year');
    if (batches.includes(2029) || batches.includes(2028)) stages.add('Second Year');
    if (batches.includes(2028) || batches.includes(2027)) stages.add('Third Year');
    if (batches.includes(2027)) stages.add('Final Year');
    if (batches.includes(2026) || batches.includes(2025)) stages.add('Recent Graduate');
  }

  const degrees = new Set<string>();
  const mentionsAnyStream = /\b(all streams|any degree|any graduate|any discipline|any bachelor)\b/.test(mandatoryLower);
  if (/\b(?:b\.?\s*tech\b|b\s*\.\s*e\b\.?|bachelor(?:'s)?\s+of\s+(?:technology|engineering)\b)/i.test(mandatoryText)) degrees.add('B.Tech / B.E.');
  if (/\b(m\.?tech|mca|master of technology|master of computer applications)\b/.test(mandatoryLower)) degrees.add('M.Tech / MCA');
  if (/\b(b\.?sc|bca|bachelor of science)\b/.test(mandatoryLower)) degrees.add('B.Sc / BCA');
  if (/\b(m\.?sc|dual degree|integrated)\b/.test(mandatoryLower)) degrees.add('M.Sc / Integrated Dual Degree');
  if (/\b(phd|doctoral|doctorate)\b/.test(mandatoryLower)) degrees.add('PhD / Doctoral');
  if (/\b(mba|pgdm)\b/.test(mandatoryLower)) degrees.add('MBA / PGDM');
  if (mentionsAnyStream) {
    degrees.add('B.Tech / B.E.');
    degrees.add('B.Sc / BCA');
    degrees.add('M.Tech / MCA');
    degrees.add('M.Sc / Integrated Dual Degree');
    degrees.add('B.Com / BBA / MBA');
    degrees.add('B.A. / Humanities');
  }

  const requiresReview = stages.size === 0 || degrees.size === 0 || batches.length === 0;

  return {
    eligibleStages: Array.from(stages),
    eligibleDegrees: Array.from(degrees),
    eligibleBatches: batches,
    preferredQualifications,
    requiresReview,
  };
}

export function normalizeRecurrenceCycle(rawHint: string | undefined | null): RecurrenceCycleStatus {
  const cleaned = cleanText(rawHint).toLowerCase();
  if (!cleaned) return 'Not recurring / Single cycle';
  if (/\b(preparation window|estimated future)\b/.test(cleaned)) {
    return 'Estimated future preparation window';
  }
  if (/\b(historical|past cycle)\b/.test(cleaned)) {
    return 'Historical cycle';
  }
  if (/\b(announced future|upcoming confirmed)\b/.test(cleaned)) {
    return 'Announced future cycle';
  }
  if (/\b(active|open cycle|confirmed active)\b/.test(cleaned)) {
    return 'Confirmed active cycle';
  }
  return 'Not recurring / Single cycle';
}

export function normalizeExtractionToCandidate(
  payload: RawExtractionPayload,
  source: RegisteredSource,
  referenceDateIso = '2026-11-01'
): NormalizedOpportunityCandidate {
  const fieldsRequiringReview: string[] = [];
  const validationErrors: string[] = [];

  const title = cleanText(payload.rawTitle);
  if (!title || title.length < 3) {
    validationErrors.push('Title is missing or shorter than 3 characters.');
    fieldsRequiringReview.push('title');
  }

  const organization = cleanText(payload.rawOrganization) || source.organization;
  if (!organization) {
    validationErrors.push('Organization name is missing.');
    fieldsRequiringReview.push('organization');
  }

  const detailUrlResult = canonicalizeUrl(payload.rawDetailUrl || payload.sourceUrl);
  const appUrlResult = canonicalizeUrl(
    payload.rawApplicationUrl || payload.rawDetailUrl || payload.sourceUrl
  );

  if (!detailUrlResult.isValid) {
    validationErrors.push(detailUrlResult.error || 'Invalid detail URL');
    fieldsRequiringReview.push('officialDetailUrl');
  }
  if (!appUrlResult.isValid) {
    validationErrors.push(appUrlResult.error || 'Invalid application URL');
    fieldsRequiringReview.push('officialApplicationUrl');
  }

  const deadlineResult = normalizeDeadline(payload.rawDeadlineText, referenceDateIso);
  if (deadlineResult.requiresReview) {
    fieldsRequiringReview.push('deadline');
  }

  const categoryResult = normalizeCategory(payload.rawCategoryHint, title);
  if (categoryResult.requiresReview) {
    fieldsRequiringReview.push('category');
  }

  const compResult = normalizeCompensation(payload.rawCompensationText, {
    category: categoryResult.category,
    rawTitle: title,
  });
  if (compResult.requiresReview) {
    fieldsRequiringReview.push('compensation');
  }

  const eduResult = normalizeEducationAndBatches(
    payload.rawEducationText,
    payload.rawEligibilityText
  );
  if (eduResult.requiresReview) {
    fieldsRequiringReview.push('eligibilityCriteria');
  }

  const summary = cleanText(payload.rawDescription);
  if (!summary || summary.length < 15) {
    fieldsRequiringReview.push('summary');
  }

  const skills = cleanText(payload.rawSkillsText)
    .split(/[,;|]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const documents = cleanText(payload.rawDocumentsText)
    .split(/[,;|]+/)
    .map((d) => d.trim())
    .filter(Boolean);

  const rawGeo = cleanText(payload.rawGeographicText) || 'Pan-India';
  const workMode: WorkMode = /\bremote\b/i.test(rawGeo)
    ? 'Remote'
    : /\bhybrid\b/i.test(rawGeo)
    ? 'Hybrid'
    : 'On-site';

  const requiredExam = /\bgate\b/i.test(cleanText(payload.rawEligibilityText))
    ? 'GATE'
    : /\btcs nqt\b/i.test(cleanText(payload.rawEligibilityText))
    ? 'TCS NQT'
    : 'None';

  const slugBase = `${normalizeOrganizationKey(organization)}-${normalizeTitleKey(title)}`
    .replace(/\s+/g, '-')
    .slice(0, 72);
  const candidateId = `cand-${payload.extractionId.replace(/[^a-zA-Z0-9_-]/g, '-')}`;

  const trustStatus: OpportunityTrustStatus =
    source.sourceCategory === 'Official source'
      ? fieldsRequiringReview.length === 0
        ? 'Official source — Officially verified'
        : 'Official source — Needs field review'
      : source.sourceCategory === 'Community submission'
      ? 'Community submitted — Unverified'
      : 'Third-party source — Needs primary URL verification';

  const assessmentResult = normalizeOptionalAssessmentDate(
    payload.rawAssessmentDate,
    referenceDateIso
  );
  const feeResult = normalizeOptionalApplicationFee(payload.rawApplicationFeeText);
  if (feeResult.rejectedUnsafe) {
    validationErrors.push('Application fee contains prohibited script or unsafe characters.');
    fieldsRequiringReview.push('applicationFee');
  }

  const combinedExperienceText = [
    cleanText(payload.rawEligibilityText),
    cleanText(payload.rawDescription),
  ]
    .filter(Boolean)
    .join(' ');
  let extractedMaxExperienceMonths: number | null = null;
  let extractedExperienceStatus:
    | 'zero_experience_explicit'
    | 'explicit_range'
    | 'unknown' = 'unknown';

  const rangeYearsMatch = combinedExperienceText.match(
    /\b(\d+)\s*(?:-|to|–)\s*(\d+)\s*\+?\s*years?\s+(?:of\s+)?(?:relevant\s+|work\s+|industry\s+)?experience\b/i
  );
  const upToMonthsMatch = combinedExperienceText.match(
    /\b(?:up\s+to|max(?:imum)?(?:\s+of)?)\s*(\d+)\s*months?\s+(?:of\s+)?(?:relevant\s+|work\s+)?experience\b/i
  );
  const upToYearsMatch = combinedExperienceText.match(
    /\b(?:up\s+to|max(?:imum)?(?:\s+of)?)\s*(\d+)\s*years?\s+(?:of\s+)?(?:relevant\s+|work\s+)?experience\b/i
  );
  const explicitZeroExpMatch =
    /\b(?:no\s+prior\s+(?:work\s+|industry\s+|professional\s+)?experience\s+(?:required|needed|necessary)|freshers?\s+(?:are\s+)?(?:welcome|eligible|encouraged|may\s+apply|can\s+apply)|0\s*years?\s+(?:of\s+)?experience)\b/i.test(
      combinedExperienceText
    );

  if (rangeYearsMatch) {
    const minY = Number(rangeYearsMatch[1]);
    const maxY = Number(rangeYearsMatch[2]);
    if (Number.isFinite(maxY) && maxY >= 0 && maxY <= 10) {
      extractedMaxExperienceMonths = Math.round(maxY * 12);
      extractedExperienceStatus =
        minY === 0 && maxY === 0 ? 'zero_experience_explicit' : 'explicit_range';
    }
  } else if (upToMonthsMatch) {
    const m = Number(upToMonthsMatch[1]);
    if (Number.isFinite(m) && m >= 0 && m <= 120) {
      extractedMaxExperienceMonths = Math.round(m);
      extractedExperienceStatus = m === 0 ? 'zero_experience_explicit' : 'explicit_range';
    }
  } else if (upToYearsMatch) {
    const y = Number(upToYearsMatch[1]);
    if (Number.isFinite(y) && y >= 0 && y <= 10) {
      extractedMaxExperienceMonths = Math.round(y * 12);
      extractedExperienceStatus = y === 0 ? 'zero_experience_explicit' : 'explicit_range';
    }
  } else if (explicitZeroExpMatch) {
    extractedMaxExperienceMonths = 0;
    extractedExperienceStatus = 'zero_experience_explicit';
  }

  return {
    id: candidateId,
    slug: slugBase || candidateId,
    extractionId: payload.extractionId,
    sourceId: source.id,
    sourceName: source.name,
    sourceType: source.sourceCategory,
    trustStatus,
    lifecycleState: 'needs_review',
    isDemoData: Boolean(payload.isDemoFixture),
    rawPayload: payload,
    title: title || 'Untitled Extracted Opportunity (Needs Review)',
    normalizedTitleKey: normalizeTitleKey(title),
    organization: organization || 'Unknown Organization',
    normalizedOrgKey: normalizeOrganizationKey(organization),
    category: categoryResult.category,
    classification: categoryResult.classification,
    summary:
      summary ||
      'Description requires curator extraction from the official source notice.',
    location: rawGeo,
    workMode,
    compensation: compResult.compensation,
    compensationType: compResult.compensationType,
    openingDate: cleanText(payload.rawOpeningDate) || null,
    ...(assessmentResult.assessmentDate ? { assessmentDate: assessmentResult.assessmentDate } : {}),
    ...(feeResult.applicationFee ? { applicationFee: feeResult.applicationFee } : {}),
    deadline: deadlineResult.deadline,
    ...(deadlineResult.deadlineExactAt ? { deadlineExactAt: deadlineResult.deadlineExactAt } : {}),
    deadlineType: deadlineResult.deadlineType,
    deadlineConfidence: deadlineResult.deadlineConfidence,
    rawDeadlinePreserved: deadlineResult.rawDeadlinePreserved,
    timezonePolicy: 'Asia/Kolkata (IST, UTC+05:30)',
    recurrenceCycle: normalizeRecurrenceCycle(payload.rawRecurrenceHint),
    eligibleStages: eduResult.eligibleStages,
    eligibleDegrees: eduResult.eligibleDegrees,
    eligibleBatches: eduResult.eligibleBatches,
    maxExperienceMonths: extractedMaxExperienceMonths,
    experienceRequirementStatus: extractedExperienceStatus,
    requiredSkills: skills.length > 0 ? skills : ['Aptitude', 'Problem Solving'],
    requiredExam,
    requiredDocuments:
      documents.length > 0 ? documents : ['Updated Resume', 'College ID Card'],
    selectionProcess:
      cleanText(payload.rawSelectionProcessText) ||
      'Refer to official source portal for selection stages.',
    officialDetailUrl: detailUrlResult.canonicalUrl || payload.sourceUrl,
    officialApplicationUrl:
      appUrlResult.canonicalUrl || detailUrlResult.canonicalUrl || payload.sourceUrl,
    canonicalUrl: detailUrlResult.canonicalUrl || payload.sourceUrl,
    alternateSources: [],
    fieldsRequiringReview: Array.from(new Set(fieldsRequiringReview)),
    validationErrors,
    firstDiscoveredAt: payload.extractedAt,
    lastCheckedAt: payload.extractedAt,
    lastVerifiedAt: null,
    verifiedBy: null,
    verificationNotes: deadlineResult.reviewReason || '',
    revisionHistory: [
      {
        revision: 1,
        timestamp: payload.extractedAt,
        actor: 'System Normalization Pipeline',
        summary: `Normalized from ${source.name} (${payload.executionMode}). ${
          fieldsRequiringReview.length > 0
            ? `Flagged ${fieldsRequiringReview.length} field(s) for manual review: ${fieldsRequiringReview.join(', ')}.`
            : 'All core fields extracted cleanly.'
        }`,
      },
    ],
  };
}

// =============================================================================
// PROMPT 22 — INDIA-SPECIFIC ACADEMIC, ELIGIBILITY, DATE, COMPENSATION,
// TAXONOMY CLASSIFICATION & DATA CONSISTENCY VALIDATION ENGINE
// =============================================================================

export const EXTRACTION_NORMALIZATION_VERSION = '22.1.0';
export const TAXONOMY_SCHEMA_VERSION = '22.1.0';

export type ControlledIndianDegree =
  | 'B.Tech / B.E.'
  | 'BCA'
  | 'MCA'
  | 'B.Sc'
  | 'M.Sc'
  | 'B.Com'
  | 'M.Com'
  | 'B.A.'
  | 'M.A.'
  | 'Diploma / Polytechnic'
  | 'PhD / Doctoral'
  | 'Integrated Dual Degree'
  | 'Bachelor (General)';

export type ControlledIndianDiscipline =
  | 'Computer Science & Engineering (CSE)'
  | 'Information Technology (IT)'
  | 'Electronics & Communication Engineering (ECE)'
  | 'Electrical Engineering (EE)'
  | 'Mechanical Engineering (ME)'
  | 'Civil Engineering (CE)'
  | 'Data Science & AI'
  | 'Aerospace Engineering'
  | 'Chemical Engineering'
  | 'Biotechnology'
  | 'Mathematics & Computing'
  | 'Commerce & Finance'
  | 'Design'
  | 'Humanities & Social Sciences'
  | 'All Engineering / STEM Disciplines';

export type ControlledEducationLevel =
  | 'Undergraduate'
  | 'Postgraduate'
  | 'Diploma / Polytechnic'
  | 'PhD / Doctoral'
  | 'Graduate / Fresher';

export interface NormalizedIndianAcademicTerminology {
  originalDegreeWording: string;
  originalBranchWording: string;
  normalizedDegrees: ControlledIndianDegree[];
  normalizedDisciplines: ControlledIndianDiscipline[];
  normalizedEducationLevels: ControlledEducationLevel[];
  normalizedStudyStages: AcademicStage[];
  unsupportedOrUnmappedTerms: string[];
}

/**
 * Prompt 22 Section 5.A: Normalizes Indian academic degree and branch terminology
 * while preserving original source wording and never inferring unsupported equivalencies.
 */
export function normalizeIndianAcademicTerminology(params: {
  rawDegreeOrEducationText?: string | null;
  rawBranchOrDisciplineText?: string | null;
  rawEligibilityText?: string | null;
}): NormalizedIndianAcademicTerminology {
  const originalDegreeWording = cleanText(params.rawDegreeOrEducationText);
  const originalBranchWording = cleanText(params.rawBranchOrDisciplineText);
  const combined = `${originalDegreeWording} ${originalBranchWording} ${cleanText(
    params.rawEligibilityText
  )}`;
  const lower = combined.toLowerCase();

  const degrees = new Set<ControlledIndianDegree>();
  const levels = new Set<ControlledEducationLevel>();

  if (/\b(?:b\.?\s*tech\b|b\s*\.\s*e\b\.?|bachelor of technology\b|bachelor of engineering\b)/i.test(combined)) {
    degrees.add('B.Tech / B.E.');
    levels.add('Undergraduate');
  }
  if (/\b(bca|bachelor of computer applications)\b/i.test(combined)) {
    degrees.add('BCA');
    levels.add('Undergraduate');
  }
  if (/\b(mca|master of computer applications)\b/i.test(combined)) {
    degrees.add('MCA');
    levels.add('Postgraduate');
  }
  if (/\b(b\.?\s*sc\.?|bachelor of science)\b/i.test(combined)) {
    degrees.add('B.Sc');
    levels.add('Undergraduate');
  }
  if (/\b(m\.?\s*sc\.?|master of science)\b/i.test(combined)) {
    degrees.add('M.Sc');
    levels.add('Postgraduate');
  }
  if (/\b(b\.?\s*com\.?|bachelor of commerce)\b/i.test(combined)) {
    degrees.add('B.Com');
    levels.add('Undergraduate');
  }
  if (/\b(m\.?\s*com\.?|master of commerce)\b/i.test(combined)) {
    degrees.add('M.Com');
    levels.add('Postgraduate');
  }
  if (/\b(b\.?\s*a\.?|bachelor of arts)\b/i.test(combined)) {
    degrees.add('B.A.');
    levels.add('Undergraduate');
  }
  if (/\b(m\.?\s*a\.?|master of arts)\b/i.test(combined)) {
    degrees.add('M.A.');
    levels.add('Postgraduate');
  }
  if (/\b(diploma|polytechnic)\b/i.test(combined)) {
    degrees.add('Diploma / Polytechnic');
    levels.add('Diploma / Polytechnic');
  }
  if (/\b(ph\.?\s*d\.?|doctoral|doctorate)\b/i.test(combined)) {
    degrees.add('PhD / Doctoral');
    levels.add('PhD / Doctoral');
  }
  if (/\b(integrated|dual degree|b\.?\s*tech\s*\+\s*m\.?\s*tech|bs-ms)\b/i.test(combined)) {
    degrees.add('Integrated Dual Degree');
    levels.add('Undergraduate');
    levels.add('Postgraduate');
  }
  if (
    degrees.size === 0 &&
    /\b(bachelor'?s|undergraduate|ug degree)\b/i.test(combined)
  ) {
    degrees.add('Bachelor (General)');
    levels.add('Undergraduate');
  }
  if (/\b(?:postgraduate\b|pg degree\b|master'?s\b|m\.?\s*tech\b|m\s*\.\s*e\b\.?)/i.test(combined)) {
    levels.add('Postgraduate');
  }
  if (/\b(recent graduate|already graduated|fresher|passout)\b/i.test(combined)) {
    levels.add('Graduate / Fresher');
  }

  const disciplines = new Set<ControlledIndianDiscipline>();
  if (/\b(computer science|cse|cs&e|computer engineering|computing)\b/i.test(combined)) {
    disciplines.add('Computer Science & Engineering (CSE)');
  }
  if (/\b(information technology|\bit\b|information science)\b/i.test(combined)) {
    disciplines.add('Information Technology (IT)');
  }
  if (/\b(electronics and communication|electronics & communication|\bece\b|telecommunication)\b/i.test(combined)) {
    disciplines.add('Electronics & Communication Engineering (ECE)');
  }
  if (/\b(electrical engineering|\bee\b|electrical & electronics|\beee\b)\b/i.test(combined)) {
    disciplines.add('Electrical Engineering (EE)');
  }
  if (/\b(mechanical engineering|\bme\b|mechatronics)\b/i.test(combined)) {
    disciplines.add('Mechanical Engineering (ME)');
  }
  if (/\b(civil engineering|\bce\b)\b/i.test(combined)) {
    disciplines.add('Civil Engineering (CE)');
  }
  if (/\b(artificial intelligence|machine learning|data science|ai\s*&\s*ds|ai\/ml)\b/i.test(combined)) {
    disciplines.add('Data Science & AI');
  }
  if (/\b(aerospace|aeronautical)\b/i.test(combined)) {
    disciplines.add('Aerospace Engineering');
  }
  if (/\b(chemical engineering)\b/i.test(combined)) {
    disciplines.add('Chemical Engineering');
  }
  if (/\b(biotechnology|bioengineering|biosciences)\b/i.test(combined)) {
    disciplines.add('Biotechnology');
  }
  if (/\b(mathematics and computing|mathematics & computing|applied mathematics)\b/i.test(combined)) {
    disciplines.add('Mathematics & Computing');
  }

  const studyStages = new Set<AcademicStage>();
  if (/\b(1st year|first year|freshman)\b/.test(lower)) studyStages.add('First Year');
  if (/\b(2nd year|second year|sophomore)\b/.test(lower)) studyStages.add('Second Year');
  if (/\b(3rd year|third year|pre-final year|pre-final|penultimate year)\b/.test(lower)) {
    studyStages.add('Third Year');
  }
  if (/\b(4th year|final year|final-year|graduating batch)\b/.test(lower)) {
    studyStages.add('Final Year');
  }
  if (/\b(recent graduate|graduated|fresher|passout)\b/.test(lower)) {
    studyStages.add('Recent Graduate');
  }

  return {
    originalDegreeWording,
    originalBranchWording,
    normalizedDegrees: Array.from(degrees),
    normalizedDisciplines: Array.from(disciplines),
    normalizedEducationLevels: Array.from(levels),
    normalizedStudyStages: Array.from(studyStages),
    unsupportedOrUnmappedTerms: [],
  };
}

export interface StructuredOpportunityEligibility {
  educationLevels: ControlledEducationLevel[];
  eligibleDegrees: ControlledIndianDegree[];
  eligibleDisciplines: ControlledIndianDiscipline[];
  includeRelatedDisciplines: boolean;
  graduationYearMin: number | null;
  graduationYearMax: number | null;
  eligibleBatches: number[];
  studyStages: AcademicStage[];
  minimumCgpa: {
    value: number;
    scale: 10 | 4;
    rawText: string;
    requirementLevel: 'required' | 'preferred';
  } | null;
  minimumPercentage: {
    value: number;
    rawText: string;
    requirementLevel: 'required' | 'preferred';
  } | null;
  backlogPolicy: 'no_active_backlogs' | 'backlogs_permitted' | 'not_specified';
  enrollmentStatus: 'currently_enrolled' | 'already_graduated' | 'both' | 'unknown';
  experienceRequirement: {
    maxMonths: number | null;
    rawText: string;
    requirementLevel: 'required' | 'preferred' | 'unknown';
  };
  nationalityOrResidency: string | null;
  mandatoryConditions: Array<{
    condition: string;
    logicalOperator: 'AND' | 'OR';
  }>;
  preferredQualifications: string[];
  explicitExceptions: string[];
  ambiguousConditionsForReview: string[];
  rawEligibilityPreserved: string;
}

/**
 * Prompt 22 Sections 5.B & 7: Converts free-text eligibility into machine-readable
 * structured requirements without converting CGPA <-> percentage or fabricating restrictions.
 */
export function extractStructuredEligibilityRules(params: {
  rawEligibilityText?: string | null;
  rawEducationText?: string | null;
  rawBranchText?: string | null;
}): StructuredOpportunityEligibility {
  const rawPreserved = cleanText(
    [params.rawEligibilityText, params.rawEducationText, params.rawBranchText]
      .filter(Boolean)
      .join(' | ')
  );

  const rawClauses = rawPreserved
    .split(/(?:\.\s+|\.(?=$)|[;|\n]+)/)
    .map((c) => cleanText(c))
    .filter(Boolean);
  const mandatoryClausesText = rawClauses
    .filter((clause) => !/\b(preferred|desirable|added advantage|bonus|nice to have|good to have|plus)\b/i.test(clause))
    .join(' | ');

  const term = normalizeIndianAcademicTerminology({
    rawDegreeOrEducationText: mandatoryClausesText ? params.rawEducationText : '',
    rawBranchOrDisciplineText: mandatoryClausesText ? params.rawBranchText : '',
    rawEligibilityText: mandatoryClausesText || '',
  });

  // Extract graduation year range (e.g. "graduating between 2026 and 2028" or "2026-2028" or "2027, 2028")
  const batchesSet = new Set<number>();
  const rangeMatch = rawPreserved.match(
    /\b(?:between\s+)?(202[4-9]|203[0-2])\s*(?:and|to|[-–—])\s*(202[4-9]|203[0-2])\b/i
  );
  if (rangeMatch) {
    const startYear = Number(rangeMatch[1]);
    const endYear = Number(rangeMatch[2]);
    if (startYear <= endYear && endYear - startYear <= 8) {
      for (let y = startYear; y <= endYear; y++) {
        batchesSet.add(y);
      }
    } else if (startYear > endYear) {
      // Invalid graduation range (e.g. 2028 to 2026) — preserve raw numbers so consistency validator flags it
      batchesSet.add(startYear);
      batchesSet.add(endYear);
    }
  }

  const individualYears = rawPreserved.match(/\b(202[4-9]|203[0-2])\b/g) || [];
  for (const yStr of individualYears) {
    batchesSet.add(Number(yStr));
  }

  const sortedBatches = Array.from(batchesSet).sort((a, b) => a - b);
  const graduationYearMin = sortedBatches.length > 0 ? sortedBatches[0] : null;
  const graduationYearMax =
    sortedBatches.length > 0 ? sortedBatches[sortedBatches.length - 1] : null;

  // Extract Minimum CGPA (never convert to percentage!)
  let minimumCgpa: StructuredOpportunityEligibility['minimumCgpa'] = null;
  const cgpaMatch = rawPreserved.match(
    /\b(?:minimum\s+|min\.?\s+)?(?:cgpa|cpi)\s*(?:of\s*|>=?\s*|:?\s*)?(\d+(?:\.\d+)?)(?:\s*\/\s*(10|4(?:\.0)?))?/i
  );
  if (cgpaMatch) {
    const val = Number.parseFloat(cgpaMatch[1]);
    const scale: 10 | 4 = cgpaMatch[2] && cgpaMatch[2].startsWith('4') ? 4 : 10;
    const isPref = /\b(preferred|desirable|good to have)\b/i.test(cgpaMatch[0]);
    minimumCgpa = {
      value: val,
      scale,
      rawText: cleanText(cgpaMatch[0]),
      requirementLevel: isPref ? 'preferred' : 'required',
    };
  }

  // Extract Minimum Percentage (never convert to CGPA!)
  let minimumPercentage: StructuredOpportunityEligibility['minimumPercentage'] = null;
  const pctMatch = rawPreserved.match(
    /\b(?:minimum\s+|min\.?\s+|at least\s+)?(\d{2,3}(?:\.\d+)?)\s*%\s*(?:marks|aggregate|in graduation|score)?/i
  );
  if (pctMatch) {
    const val = Number.parseFloat(pctMatch[1]);
    minimumPercentage = {
      value: val,
      rawText: cleanText(pctMatch[0]),
      requirementLevel: 'required',
    };
  }

  const backlogPolicy: StructuredOpportunityEligibility['backlogPolicy'] =
    /\b(no active backlogs?|zero backlogs?|no backlogs|0 backlogs)\b/i.test(rawPreserved)
      ? 'no_active_backlogs'
      : /\b(backlogs? allowed|backlogs? permitted)\b/i.test(rawPreserved)
        ? 'backlogs_permitted'
        : 'not_specified';

  const isEnrolled = /\b(pursuing|currently enrolled|bonafide student|studying in)\b/i.test(
    rawPreserved
  );
  const isGraduated = /\b(already graduated|completed degree|recent graduate|passout)\b/i.test(
    rawPreserved
  );
  const enrollmentStatus: StructuredOpportunityEligibility['enrollmentStatus'] =
    isEnrolled && isGraduated
      ? 'both'
      : isEnrolled
        ? 'currently_enrolled'
        : isGraduated
          ? 'already_graduated'
          : 'unknown';

  const includeRelatedDisciplines = /\b(or related fields|or equivalent|or allied branches)\b/i.test(
    rawPreserved
  );

  // Separate mandatory vs preferred vs exceptions
  const mandatoryConditions: StructuredOpportunityEligibility['mandatoryConditions'] = [];
  const preferredQualifications: string[] = [];
  const explicitExceptions: string[] = [];
  const ambiguousConditionsForReview: string[] = [];

  const clauses = rawPreserved
    .split(/[.;|]+/)
    .map((c) => cleanText(c))
    .filter(Boolean);

  for (const clause of clauses) {
    const hasOr = /\b(either|or)\b/i.test(clause);
    if (/\b(preferred|desirable|added advantage|bonus|nice to have)\b/i.test(clause)) {
      preferredQualifications.push(clause);
    } else if (/\b(except|exception|relaxation for|waived for)\b/i.test(clause)) {
      explicitExceptions.push(clause);
    } else if (/\b(strong academic background|good coding skills|passion for)\b/i.test(clause)) {
      ambiguousConditionsForReview.push(clause);
    } else {
      mandatoryConditions.push({
        condition: clause,
        logicalOperator: hasOr ? 'OR' : 'AND',
      });
    }
  }

  return {
    educationLevels: term.normalizedEducationLevels,
    eligibleDegrees: term.normalizedDegrees,
    eligibleDisciplines: term.normalizedDisciplines,
    includeRelatedDisciplines,
    graduationYearMin,
    graduationYearMax,
    eligibleBatches: sortedBatches,
    studyStages: term.normalizedStudyStages,
    minimumCgpa,
    minimumPercentage,
    backlogPolicy,
    enrollmentStatus,
    experienceRequirement: {
      maxMonths: /\b(no prior experience|fresher|0 years)\b/i.test(rawPreserved)
        ? 0
        : null,
      rawText: /\b(experience)\b/i.test(rawPreserved) ? rawPreserved : 'Unknown',
      requirementLevel: 'unknown',
    },
    nationalityOrResidency: /\b(indian citizens?|indian nationals?|resident of india)\b/i.test(
      rawPreserved
    )
      ? 'Indian Citizen / Resident'
      : null,
    mandatoryConditions,
    preferredQualifications,
    explicitExceptions,
    ambiguousConditionsForReview,
    rawEligibilityPreserved: rawPreserved,
  };
}

export interface NormalizedIndianDeadlineDetail {
  rawDateText: string;
  normalizedIsoDate: string | null; // YYYY-MM-DD
  normalizedUtcTimestamp: string | null; // ISO-8601 UTC timestamp
  interpretedTimezone: 'Asia/Kolkata' | 'UTC' | 'Unspecified / International';
  parsingBasis:
    | 'iso_8601'
    | 'indian_dmy_slash_or_dash'
    | 'named_month_date'
    | 'rolling'
    | 'relative_phrase_estimate'
    | 'ambiguous_numeric_date'
    | 'incomplete_missing_year'
    | 'unparseable_or_missing';
  isConfirmedDate: boolean;
  isRolling: boolean;
  isAmbiguousFormat: boolean;
  confidence: 'high' | 'medium' | 'low' | 'unknown';
  requiresReview: boolean;
  reviewReason: string | null;
}

/**
 * Prompt 22 Section 5.C: Handles Indian date formats (`DD/MM/YYYY`, `DD-MM-YYYY`, `DD MMM YYYY`, ISO-8601),
 * flags ambiguous `04/05/2027` dates, handles relative phrases, and respects international vs IST timezone context.
 */
export function normalizeIndianDateAndDeadline(params: {
  rawDeadlineText?: string | null;
  isIndianSourceContext?: boolean;
  referenceDateIso?: string;
}): NormalizedIndianDeadlineDetail {
  const rawDateText = cleanText(params.rawDeadlineText);
  const isIndian = params.isIndianSourceContext ?? true;
  const defaultTz: NormalizedIndianDeadlineDetail['interpretedTimezone'] = /\bUTC|GMT\b/i.test(
    rawDateText
  )
    ? 'UTC'
    : /\bIST\b/i.test(rawDateText) || isIndian
      ? 'Asia/Kolkata'
      : 'Unspecified / International';

  if (!rawDateText) {
    return {
      rawDateText: '',
      normalizedIsoDate: null,
      normalizedUtcTimestamp: null,
      interpretedTimezone: defaultTz,
      parsingBasis: 'unparseable_or_missing',
      isConfirmedDate: false,
      isRolling: false,
      isAmbiguousFormat: false,
      confidence: 'unknown',
      requiresReview: true,
      reviewReason: 'Deadline is absent in source content.',
    };
  }

  if (
    /^(?:unspecified|deadline\s+unspecified|not\s+(?:yet\s+)?specified|not\s+disclosed|no\s+(?:fixed\s+)?closing\s+date)$/i.test(
      rawDateText
    ) ||
    /\b(?:deadline\s+unspecified|no\s+fixed\s+closing\s+date|closing\s+date\s+(?:is\s+)?(?:unspecified|not\s+specified|not\s+disclosed)|deadline\s+(?:is\s+)?(?:unspecified|not\s+specified|not\s+disclosed))\b/i.test(
      rawDateText
    )
  ) {
    return {
      rawDateText,
      normalizedIsoDate: null,
      normalizedUtcTimestamp: null,
      interpretedTimezone: defaultTz,
      parsingBasis: 'unparseable_or_missing',
      isConfirmedDate: false,
      isRolling: false,
      isAmbiguousFormat: false,
      confidence: 'unknown',
      requiresReview: false,
      reviewReason:
        'Official source leaves deadline unspecified; verify active availability separately without converting to Rolling.',
    };
  }

  // Rolling applications check (never convert to a fixed deadline)
  if (/\b(rolling|rolling applications|open all year|ongoing)\b/i.test(rawDateText)) {
    return {
      rawDateText,
      normalizedIsoDate: null,
      normalizedUtcTimestamp: null,
      interpretedTimezone: defaultTz,
      parsingBasis: 'rolling',
      isConfirmedDate: false,
      isRolling: true,
      isAmbiguousFormat: false,
      confidence: 'high',
      requiresReview: false,
      reviewReason: null,
    };
  }

  // Relative phrase check (e.g. "applications close in 7 days") -> mark as estimate requiring review
  const relMatch = rawDateText.match(/\b(?:closes?|closing|due)\s+in\s+(\d{1,3})\s+days?\b/i);
  if (relMatch) {
    return {
      rawDateText,
      normalizedIsoDate: null,
      normalizedUtcTimestamp: null,
      interpretedTimezone: defaultTz,
      parsingBasis: 'relative_phrase_estimate',
      isConfirmedDate: false,
      isRolling: false,
      isAmbiguousFormat: false,
      confidence: 'low',
      requiresReview: true,
      reviewReason: `Relative deadline phrase ("${rawDateText}") is an estimate and requires moderator confirmation of exact calendar date.`,
    };
  }

  // Check for tentative keywords first
  for (const pat of AMBIGUOUS_DEADLINE_PATTERNS) {
    if (pat.test(rawDateText)) {
      return {
        rawDateText,
        normalizedIsoDate: null,
        normalizedUtcTimestamp: null,
        interpretedTimezone: defaultTz,
        parsingBasis: 'unparseable_or_missing',
        isConfirmedDate: false,
        isRolling: false,
        isAmbiguousFormat: false,
        confidence: 'low',
        requiresReview: true,
        reviewReason: `Tentative deadline phrasing ("${rawDateText}") cannot be treated as a confirmed date.`,
      };
    }
  }

  const toUtcIso = (isoDate: string): string => {
    if (defaultTz === 'Asia/Kolkata') {
      return new Date(`${isoDate}T23:59:59+05:30`).toISOString();
    }
    return new Date(`${isoDate}T23:59:59Z`).toISOString();
  };

  // 1. ISO-8601 YYYY-MM-DD
  const isoMatch = rawDateText.match(/\b(202[4-9]|203[0-2])-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/);
  if (isoMatch) {
    const isoDate = `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    if (!isStrictIsoCalendarDate(isoDate)) {
      return {
        rawDateText,
        normalizedIsoDate: null,
        normalizedUtcTimestamp: null,
        interpretedTimezone: defaultTz,
        parsingBasis: 'unparseable_or_missing',
        isConfirmedDate: false,
        isRolling: false,
        isAmbiguousFormat: false,
        confidence: 'unknown',
        requiresReview: true,
        reviewReason: `Invalid ISO calendar date "${isoDate}".`,
      };
    }
    return {
      rawDateText,
      normalizedIsoDate: isoDate,
      normalizedUtcTimestamp: toUtcIso(isoDate),
      interpretedTimezone: defaultTz,
      parsingBasis: 'iso_8601',
      isConfirmedDate: true,
      isRolling: false,
      isAmbiguousFormat: false,
      confidence: 'high',
      requiresReview: false,
      reviewReason: null,
    };
  }

  // 2. Numeric DD/MM/YYYY or DD-MM-YYYY
  const numericMatch = rawDateText.match(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](202[4-9]|203[0-2])\b/);
  if (numericMatch) {
    const first = Number(numericMatch[1]);
    const second = Number(numericMatch[2]);
    const year = numericMatch[3];

    if (first > 31 || second > 31 || (first > 12 && second > 12)) {
      return {
        rawDateText,
        normalizedIsoDate: null,
        normalizedUtcTimestamp: null,
        interpretedTimezone: defaultTz,
        parsingBasis: 'unparseable_or_missing',
        isConfirmedDate: false,
        isRolling: false,
        isAmbiguousFormat: true,
        confidence: 'unknown',
        requiresReview: true,
        reviewReason: `Invalid numeric date "${rawDateText}".`,
      };
    }

    // If BOTH first <= 12 and second <= 12 and first !== second (e.g. 04/05/2027), flag as ambiguous DD/MM vs MM/DD!
    if (first <= 12 && second <= 12 && first !== second) {
      const indianAssumedIso = `${year}-${String(second).padStart(2, '0')}-${String(first).padStart(2, '0')}`;
      return {
        rawDateText,
        normalizedIsoDate: indianAssumedIso,
        normalizedUtcTimestamp: toUtcIso(indianAssumedIso),
        interpretedTimezone: defaultTz,
        parsingBasis: 'ambiguous_numeric_date',
        isConfirmedDate: false,
        isRolling: false,
        isAmbiguousFormat: true,
        confidence: 'low',
        requiresReview: true,
        reviewReason: `Ambiguous numeric date "${numericMatch[0]}" (could be ${first} ${second} or ${second} ${first}). Flagged for moderator confirmation.`,
      };
    }

    // Unambiguous DD/MM/YYYY (e.g., 25/11/2026 where first > 12)
    const day = first > 12 ? first : second;
    const month = first > 12 ? second : first;
    const isoDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (!isStrictIsoCalendarDate(isoDate)) {
      return {
        rawDateText,
        normalizedIsoDate: null,
        normalizedUtcTimestamp: null,
        interpretedTimezone: defaultTz,
        parsingBasis: 'unparseable_or_missing',
        isConfirmedDate: false,
        isRolling: false,
        isAmbiguousFormat: true,
        confidence: 'unknown',
        requiresReview: true,
        reviewReason: `Invalid calendar date "${isoDate}".`,
      };
    }
    return {
      rawDateText,
      normalizedIsoDate: isoDate,
      normalizedUtcTimestamp: toUtcIso(isoDate),
      interpretedTimezone: defaultTz,
      parsingBasis: 'indian_dmy_slash_or_dash',
      isConfirmedDate: true,
      isRolling: false,
      isAmbiguousFormat: false,
      confidence: 'high',
      requiresReview: false,
      reviewReason: null,
    };
  }

  // 3. Named month with year (DD MMM YYYY or Month DD, YYYY)
  const stdResult = normalizeDeadline(rawDateText, params.referenceDateIso || '2026-11-01');
  if (
    stdResult.deadline !== 'Unknown (Needs Review)' &&
    stdResult.deadline !== 'Rolling' &&
    stdResult.deadline !== 'Closed'
  ) {
    return {
      rawDateText,
      normalizedIsoDate: stdResult.deadline,
      normalizedUtcTimestamp: toUtcIso(stdResult.deadline),
      interpretedTimezone: defaultTz,
      parsingBasis: 'named_month_date',
      isConfirmedDate: true,
      isRolling: false,
      isAmbiguousFormat: false,
      confidence: 'high',
      requiresReview: stdResult.requiresReview,
      reviewReason: stdResult.reviewReason,
    };
  }

  // 4. Incomplete date missing year (e.g. "22 November" without a year) — never infer year!
  if (
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\b/i.test(
      rawDateText
    ) &&
    !/\b20\d{2}\b/.test(rawDateText)
  ) {
    return {
      rawDateText,
      normalizedIsoDate: null,
      normalizedUtcTimestamp: null,
      interpretedTimezone: defaultTz,
      parsingBasis: 'incomplete_missing_year',
      isConfirmedDate: false,
      isRolling: false,
      isAmbiguousFormat: false,
      confidence: 'low',
      requiresReview: true,
      reviewReason: `Incomplete date "${rawDateText}" is missing an explicit year. Year is never inferred without source context.`,
    };
  }

  return {
    rawDateText,
    normalizedIsoDate: null,
    normalizedUtcTimestamp: null,
    interpretedTimezone: defaultTz,
    parsingBasis: 'unparseable_or_missing',
    isConfirmedDate: false,
    isRolling: false,
    isAmbiguousFormat: false,
    confidence: 'unknown',
    requiresReview: true,
    reviewReason: stdResult.reviewReason || `Unparseable deadline text "${rawDateText}".`,
  };
}

export interface NormalizedIndianCompensationDetail {
  rawText: string;
  compensationCategory:
    | 'salary_ctc'
    | 'stipend'
    | 'scholarship'
    | 'grant'
    | 'prize_money'
    | 'unpaid'
    | 'unknown';
  currency: 'INR' | 'USD' | 'EUR' | 'UNKNOWN';
  amountNumericInr: number | null;
  frequency: 'per_month' | 'per_annum' | 'one_time' | 'unspecified';
  formattedLabel: string;
  isPaid: boolean | null; // null when unknown — never infer paid merely from "job" or "internship"!
  confidence: 'high' | 'medium' | 'low' | 'unknown';
  requiresReview: boolean;
}

/**
 * Prompt 22 Section 5.D: Normalizes Indian compensation (`₹`, `INR`, `LPA`, `lakh/year`, `/month`, `one-time grant`)
 * without inventing annualized figures or treating stipend/salary/grant/prize as interchangeable.
 */
export function normalizeIndianCompensationDetails(
  rawCompText: string | undefined | null
): NormalizedIndianCompensationDetail {
  const rawText = cleanText(rawCompText);
  if (!rawText) {
    return {
      rawText: '',
      compensationCategory: 'unknown',
      currency: 'UNKNOWN',
      amountNumericInr: null,
      frequency: 'unspecified',
      formattedLabel: 'Not stated in source',
      isPaid: null,
      confidence: 'unknown',
      requiresReview: true,
    };
  }

  const lower = rawText.toLowerCase();
  if (/\b(unpaid|no stipend|volunteer|certificate only)\b/.test(lower)) {
    return {
      rawText,
      compensationCategory: 'unpaid',
      currency: 'UNKNOWN',
      amountNumericInr: 0,
      frequency: 'unspecified',
      formattedLabel: rawText,
      isPaid: false,
      confidence: 'high',
      requiresReview: false,
    };
  }

  const currency: NormalizedIndianCompensationDetail['currency'] =
    /(?:₹|\binr\b|\brs\.?\b|\blpa\b|\blakh)/i.test(rawText)
      ? 'INR'
      : /(?:\$|\busd\b)/i.test(rawText)
        ? 'USD'
        : /(?:€|\beur\b)/i.test(rawText)
          ? 'EUR'
          : 'UNKNOWN';

  // Detect LPA / lakh per annum (e.g. "₹6 LPA CTC" or "2.4 lakh/year")
  const lpaMatch = rawText.match(/(\d+(?:\.\d+)?)\s*(?:lpa|lakhs?\s*(?:per\s*annum|\/\s*year|p\.?a\.?)?)/i);
  let amountNumericInr: number | null = null;
  let frequency: NormalizedIndianCompensationDetail['frequency'] = 'unspecified';

  if (lpaMatch) {
    amountNumericInr = Math.round(Number.parseFloat(lpaMatch[1]) * 100000);
    frequency = 'per_annum';
  } else {
    const numMatch = rawText.match(/(?:₹|inr|rs\.?|\$)?\s*(\d{1,3}(?:,\d{2,3})+|\d{4,7})/i);
    if (numMatch) {
      const parsedNum = Number.parseInt(numMatch[1].replace(/,/g, ''), 10);
      if (Number.isFinite(parsedNum) && currency === 'INR') {
        amountNumericInr = parsedNum;
      }
    }
  }

  if (/\b(per\s*month|\/\s*month|p\.?m\.?|monthly)\b/i.test(rawText)) {
    frequency = 'per_month';
  } else if (/\b(per\s*annum|\/\s*year|p\.?a\.?|annual|ctc|lpa)\b/i.test(rawText)) {
    frequency = 'per_annum';
  } else if (/\b(one[-\s]*time|lump\s*sum|total grant|cash prize)\b/i.test(rawText)) {
    frequency = 'one_time';
  }

  const compensationCategory: NormalizedIndianCompensationDetail['compensationCategory'] =
    /\b(ctc|lpa|annual salary|salary)\b/i.test(rawText)
      ? 'salary_ctc'
      : /\b(prize|winner|award pool)\b/i.test(rawText)
        ? 'prize_money'
        : /\b(scholarship|tuition waiver)\b/i.test(rawText)
          ? 'scholarship'
          : /\b(grant|seed funding|research grant)\b/i.test(rawText)
            ? 'grant'
            : /\b(stipend|per\s*month|\/\s*month)\b/i.test(rawText)
              ? 'stipend'
              : 'unknown';

  const hasClearStructure =
    compensationCategory !== 'unknown' &&
    currency !== 'UNKNOWN' &&
    (amountNumericInr !== null || currency === 'USD' || currency === 'EUR');

  return {
    rawText,
    compensationCategory,
    currency,
    amountNumericInr,
    frequency,
    formattedLabel: rawText,
    isPaid: compensationCategory === 'unknown' ? null : true,
    confidence: hasClearStructure ? 'high' : 'low',
    requiresReview: !hasClearStructure || frequency === 'unspecified',
  };
}

export type SecondaryDisciplineClassification =
  | 'Software Development'
  | 'AI / ML'
  | 'Data Science'
  | 'Cybersecurity'
  | 'Cloud Computing'
  | 'Electronics'
  | 'Design'
  | 'Business'
  | 'Finance'
  | 'Research'
  | 'Social Impact';

export type ControlledOpportunityTag =
  | 'Remote'
  | 'Hybrid'
  | 'On-site'
  | 'Paid'
  | 'Unpaid'
  | 'Fully funded'
  | 'International'
  | 'India-only'
  | 'Beginner-friendly'
  | 'Final-year eligible'
  | 'Freshers'
  | 'No experience required';

export interface TaxonomyClassificationResult {
  primaryCategory: OpportunityCategory;
  extendedCategorySlug:
    | 'jobs'
    | 'internships'
    | 'scholarships'
    | 'fellowships'
    | 'hackathons'
    | 'competitions'
    | 'research_opportunities'
    | 'grants'
    | 'apprenticeships'
    | 'graduate_programs'
    | 'training_and_development'
    | 'entrepreneurship_programs';
  secondaryClassifications: SecondaryDisciplineClassification[];
  tags: ControlledOpportunityTag[];
  rankedCandidates: Array<{ category: OpportunityCategory; confidenceScore: number }>;
  preservedOriginalCategory: string;
  workModeResolution: 'Remote' | 'Hybrid' | 'On-site' | 'Unspecified';
  rejectedUnapprovedTaxonomyValues: string[];
  requiresReview: boolean;
}

/**
 * Prompt 22 Section 6: Configurable Classification & Taxonomy Engine.
 * - Never defaults an unspecified location to "Remote".
 * - Never infers "Paid" merely because an opportunity is a job or internship.
 * - Rejects unapproved AI-invented category strings.
 */
export function classifyOpportunityWithTaxonomy(params: {
  rawCategoryHint?: string | null;
  title?: string | null;
  description?: string | null;
  rawLocationText?: string | null;
  compensationDetail?: NormalizedIndianCompensationDetail;
  eligibilityDetail?: StructuredOpportunityEligibility;
  proposedAiCategories?: string[];
}): TaxonomyClassificationResult {
  const preservedOriginalCategory = cleanText(params.rawCategoryHint);
  const combined = `${preservedOriginalCategory} ${cleanText(params.title)} ${cleanText(
    params.description
  )}`.toLowerCase();

  const catRes = normalizeCategory(params.rawCategoryHint, params.title);

  let extendedCategorySlug: TaxonomyClassificationResult['extendedCategorySlug'] =
    catRes.category === 'Jobs'
      ? 'jobs'
      : catRes.category === 'Scholarships'
        ? 'scholarships'
        : catRes.category === 'Fellowships'
          ? 'fellowships'
          : catRes.category === 'Hackathons'
            ? 'hackathons'
            : catRes.category === 'Competitions'
              ? 'competitions'
              : catRes.category === 'Research'
                ? 'research_opportunities'
                : catRes.category === 'Apprenticeships'
                  ? 'apprenticeships'
                  : 'internships';

  if (/\b(grant|seed fund|micro-grant)\b/.test(combined)) {
    extendedCategorySlug = 'grants';
  } else if (/\b(graduate program|management trainee|graduate engineer trainee|\bget\b)\b/.test(combined)) {
    extendedCategorySlug = 'graduate_programs';
  } else if (/\b(bootcamp|training program|skill development|summer school)\b/.test(combined)) {
    extendedCategorySlug = 'training_and_development';
  } else if (/\b(incubator|accelerator|entrepreneurship|startup cohort)\b/.test(combined)) {
    extendedCategorySlug = 'entrepreneurship_programs';
  }

  const secondary = new Set<SecondaryDisciplineClassification>();
  if (/\b(software|full[-\s]*stack|backend|frontend|web dev|open source|c\+\+|java)\b/.test(combined)) {
    secondary.add('Software Development');
  }
  if (/\b(artificial intelligence|\bai\b|machine learning|\bml\b|deep learning|llm|nlp)\b/.test(combined)) {
    secondary.add('AI / ML');
  }
  if (/\b(data science|analytics|big data|statistics)\b/.test(combined)) {
    secondary.add('Data Science');
  }
  if (/\b(cybersecurity|infosec|network security|cryptography)\b/.test(combined)) {
    secondary.add('Cybersecurity');
  }
  if (/\b(cloud|kubernetes|aws|gcp|devops|distributed systems)\b/.test(combined)) {
    secondary.add('Cloud Computing');
  }
  if (/\b(vlsi|embedded|electronics|semiconductor|robotics|iot)\b/.test(combined)) {
    secondary.add('Electronics');
  }
  if (/\b(ui\/ux|product design|graphic design|interaction design)\b/.test(combined)) {
    secondary.add('Design');
  }
  if (/\b(business|strategy|consulting|operations|marketing)\b/.test(combined)) {
    secondary.add('Business');
  }
  if (/\b(finance|fintech|quantitative|investment|banking)\b/.test(combined)) {
    secondary.add('Finance');
  }
  if (/\b(research|laboratory|scientific|dissertation|fellowship)\b/.test(combined)) {
    secondary.add('Research');
  }
  if (/\b(social impact|public policy|sustainability|climate|ngo|civic)\b/.test(combined)) {
    secondary.add('Social Impact');
  }

  // Work mode: Distinguish confirmed Remote from Unspecified location!
  const locText = cleanText(params.rawLocationText);
  const workModeResolution: TaxonomyClassificationResult['workModeResolution'] = !locText
    ? 'Unspecified'
    : /\b(remote|work from home|wfh|virtual|online)\b/i.test(locText)
      ? 'Remote'
      : /\b(hybrid)\b/i.test(locText)
        ? 'Hybrid'
        : 'On-site';

  const tags = new Set<ControlledOpportunityTag>();
  if (workModeResolution === 'Remote') tags.add('Remote');
  if (workModeResolution === 'Hybrid') tags.add('Hybrid');
  if (workModeResolution === 'On-site') tags.add('On-site');

  // Never infer Paid merely because it is a Job or Internship! Only tag Paid/Unpaid when compensationDetail confirms it.
  if (params.compensationDetail?.isPaid === true) {
    tags.add('Paid');
  } else if (params.compensationDetail?.isPaid === false) {
    tags.add('Unpaid');
  }
  if (/\b(fully funded|100% funded|travel and accommodation covered)\b/.test(combined)) {
    tags.add('Fully funded');
  }
  if (/\b(international|global|worldwide|abroad)\b/.test(combined)) {
    tags.add('International');
  } else if (
    /\b(pan-india|india|indian citizens)\b/.test(`${combined} ${locText.toLowerCase()}`) ||
    /\b(bengaluru|mumbai|delhi|hyderabad|pune|chennai)\b/.test(locText.toLowerCase())
  ) {
    tags.add('India-only');
  }
  if (params.eligibilityDetail?.studyStages.includes('First Year')) {
    tags.add('Beginner-friendly');
  }
  if (params.eligibilityDetail?.studyStages.includes('Final Year')) {
    tags.add('Final-year eligible');
  }
  if (params.eligibilityDetail?.studyStages.includes('Recent Graduate')) {
    tags.add('Freshers');
  }
  if (params.eligibilityDetail?.experienceRequirement.maxMonths === 0) {
    tags.add('No experience required');
  }

  // Validate any AI-proposed categories against the controlled OPPORTUNITY_CATEGORIES allowlist
  const allowedCategoriesLower = new Set(OPPORTUNITY_CATEGORIES.map((c) => c.toLowerCase()));
  const rejectedUnapprovedTaxonomyValues: string[] = [];
  for (const proposed of params.proposedAiCategories || []) {
    if (!allowedCategoriesLower.has(cleanText(proposed).toLowerCase())) {
      rejectedUnapprovedTaxonomyValues.push(proposed);
    }
  }

  return {
    primaryCategory: catRes.category,
    extendedCategorySlug,
    secondaryClassifications: Array.from(secondary),
    tags: Array.from(tags),
    rankedCandidates: [
      { category: catRes.category, confidenceScore: catRes.requiresReview ? 0.55 : 0.92 },
    ],
    preservedOriginalCategory,
    workModeResolution,
    rejectedUnapprovedTaxonomyValues,
    requiresReview: catRes.requiresReview || rejectedUnapprovedTaxonomyValues.length > 0,
  };
}

export interface ValidationIssueRecord {
  field: string;
  severity: 'error' | 'warning';
  code:
    | 'EMPTY_OR_SHORT_TITLE'
    | 'EXCESSIVE_TITLE_LENGTH'
    | 'HTML_OR_SCRIPT_RESIDUE'
    | 'PROMPT_INJECTION_ATTEMPT_DETECTED'
    | 'DEADLINE_BEFORE_PUBLICATION_DATE'
    | 'START_DATE_BEFORE_DEADLINE'
    | 'AMBIGUOUS_DATE_FORMAT'
    | 'INVALID_GRADUATION_RANGE'
    | 'INVALID_CGPA_OR_PERCENTAGE'
    | 'COMPENSATION_FREQUENCY_MISSING'
    | 'INVALID_OR_UNSAFE_URL';
  message: string;
}

/**
 * Prompt 22 Section 11: Dedicated Data Cleaning & Cross-Field Consistency Validation Layer.
 * Produces structured errors and warnings without silently mutating important values.
 */
export function validateExtractedOpportunityConsistency(params: {
  title: string;
  organization: string;
  description: string;
  sourceUrl: string;
  applicationUrl: string;
  publicationDateIso?: string | null;
  startDateIso?: string | null;
  deadlineDetail: NormalizedIndianDeadlineDetail;
  compensationDetail: NormalizedIndianCompensationDetail;
  eligibilityDetail: StructuredOpportunityEligibility;
}): {
  valid: boolean;
  errors: ValidationIssueRecord[];
  warnings: ValidationIssueRecord[];
} {
  const issues: ValidationIssueRecord[] = [];

  const title = cleanText(params.title);
  if (!title || title.length < 4) {
    issues.push({
      field: 'title',
      severity: 'error',
      code: 'EMPTY_OR_SHORT_TITLE',
      message: 'Opportunity title is missing or shorter than 4 characters.',
    });
  } else if (title.length > 220) {
    issues.push({
      field: 'title',
      severity: 'warning',
      code: 'EXCESSIVE_TITLE_LENGTH',
      message: `Opportunity title length (${title.length} chars) exceeds 220 characters.`,
    });
  }

  // Check for HTML artifacts or script residue
  if (/<(script|iframe|object|embed|div|span|table)\b/i.test(`${params.title} ${params.description}`)) {
    issues.push({
      field: 'description',
      severity: 'error',
      code: 'HTML_OR_SCRIPT_RESIDUE',
      message: 'Raw HTML tags or script elements detected in title or description.',
    });
  }

  // Check for prompt-injection instructions embedded in source content
  if (
    /\b(ignore (?:all )?previous instructions|system prompt|you are now an? |mark this opportunity as verified|auto-approve)\b/i.test(
      `${params.title} ${params.description}`
    )
  ) {
    issues.push({
      field: 'description',
      severity: 'error',
      code: 'PROMPT_INJECTION_ATTEMPT_DETECTED',
      message:
        'Detected untrusted instruction / prompt-injection pattern in source content. Record Quarantined for manual review.',
    });
  }

  // URL check
  const appUrlNorm = canonicalizeUrl(params.applicationUrl);
  if (!appUrlNorm.isValid) {
    issues.push({
      field: 'applicationUrl',
      severity: 'error',
      code: 'INVALID_OR_UNSAFE_URL',
      message: appUrlNorm.error || 'Invalid application URL.',
    });
  }

  // Date cross-field checks
  if (params.deadlineDetail.isAmbiguousFormat) {
    issues.push({
      field: 'deadline',
      severity: 'warning',
      code: 'AMBIGUOUS_DATE_FORMAT',
      message:
        params.deadlineDetail.reviewReason ||
        'Ambiguous numeric date format requires moderator verification.',
    });
  }

  if (params.deadlineDetail.normalizedIsoDate && params.publicationDateIso) {
    const pubDate = params.publicationDateIso.slice(0, 10);
    if (params.deadlineDetail.normalizedIsoDate < pubDate) {
      issues.push({
        field: 'deadline',
        severity: 'error',
        code: 'DEADLINE_BEFORE_PUBLICATION_DATE',
        message: `Application deadline (${params.deadlineDetail.normalizedIsoDate}) is earlier than publication date (${pubDate}).`,
      });
    }
  }

  if (params.deadlineDetail.normalizedIsoDate && params.startDateIso) {
    const startDate = params.startDateIso.slice(0, 10);
    if (startDate < params.deadlineDetail.normalizedIsoDate) {
      issues.push({
        field: 'startDate',
        severity: 'warning',
        code: 'START_DATE_BEFORE_DEADLINE',
        message: `Program start date (${startDate}) is earlier than application deadline (${params.deadlineDetail.normalizedIsoDate}).`,
      });
    }
  }

  // Eligibility consistency checks
  if (
    params.eligibilityDetail.graduationYearMin !== null &&
    params.eligibilityDetail.graduationYearMax !== null &&
    params.eligibilityDetail.graduationYearMin > params.eligibilityDetail.graduationYearMax
  ) {
    issues.push({
      field: 'eligibility',
      severity: 'error',
      code: 'INVALID_GRADUATION_RANGE',
      message: `Invalid graduation year range: ${params.eligibilityDetail.graduationYearMin} to ${params.eligibilityDetail.graduationYearMax}.`,
    });
  }

  if (params.eligibilityDetail.minimumCgpa) {
    const { value, scale } = params.eligibilityDetail.minimumCgpa;
    if (value <= 0 || value > scale) {
      issues.push({
        field: 'minimumCgpa',
        severity: 'error',
        code: 'INVALID_CGPA_OR_PERCENTAGE',
        message: `Minimum CGPA (${value}) is outside valid scale (0..${scale}).`,
      });
    }
  }

  if (params.eligibilityDetail.minimumPercentage) {
    const { value } = params.eligibilityDetail.minimumPercentage;
    if (value <= 0 || value > 100) {
      issues.push({
        field: 'minimumPercentage',
        severity: 'error',
        code: 'INVALID_CGPA_OR_PERCENTAGE',
        message: `Minimum percentage (${value}%) is outside valid range (0..100%).`,
      });
    }
  }

  if (
    params.compensationDetail.amountNumericInr !== null &&
    params.compensationDetail.amountNumericInr > 0 &&
    params.compensationDetail.frequency === 'unspecified'
  ) {
    issues.push({
      field: 'compensation',
      severity: 'warning',
      code: 'COMPENSATION_FREQUENCY_MISSING',
      message: `Numeric compensation (${params.compensationDetail.rawText}) does not specify payment frequency (monthly, annual, or one-time).`,
    });
  }

  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

