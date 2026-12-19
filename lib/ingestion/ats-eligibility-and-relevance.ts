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

/** Owner-approved scope: explicit prior experience above this minimum is outside the catalogue. */
export const MAX_EARLY_CAREER_REQUIRED_EXPERIENCE_MONTHS = 24;

export type AtsAudienceRelevanceCategory =
  | 'explicitly_accepts_freshers'
  | 'explicit_internship_or_student'
  | 'explicit_new_grad'
  | 'early_career'
  | 'experience_unknown'
  | 'experienced_excluded'
  | 'geographic_eligibility_uncertain';

export type AtsC0203bAudienceRelevanceCategory =
  | 'student_internship'
  | 'explicit_fresher'
  | 'new_grad'
  | 'early_career_0_to_2_years'
  | 'early_career_experience_required'
  | 'experience_unknown'
  | 'experienced_only'
  | 'geographic_eligibility_uncertain';

export type AtsRelevanceConfidence = 'high' | 'medium' | 'low';

export type AtsGeographicEligibilityStatus =
  | 'india_explicit'
  | 'india_remote_eligible'
  | 'non_india_excluded'
  | 'geographic_uncertain';

export type AtsGranularIndiaRelevance =
  | 'india_based'
  | 'remote_india'
  | 'global_remote_india_eligible'
  | 'international_india_eligible'
  | 'geographic_eligibility_unknown'
  | 'not_india_relevant';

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
  /** null means no unambiguous official work-mode evidence; never proves on-site. */
  observedWorkMode?: WorkMode | null;
  geographicStatus: AtsGeographicEligibilityStatus;
  granularIndiaRelevance: AtsGranularIndiaRelevance;
  geographicReasons: string[];
  /** Backward-compatible coarse ATS relevance bucket. */
  audienceCategory: AtsAudienceRelevanceCategory;
  /** C02.03B.01 granular 8-state student/early-career audience relevance category. */
  audienceRelevance: AtsC0203bAudienceRelevanceCategory;
  relevanceConfidence: AtsRelevanceConfidence;
  eligibleForStudentStaging: boolean;
  audienceReasons: string[];
  eligibilityEvidenceExcerpts: string[];
  explicitlyAcceptsFreshers: boolean;
  minExperienceMonths?: number;
  maxExperienceMonths: number | null;
  experienceRequirementStatus: NonNullable<OpportunityRecord['experienceRequirementStatus']>;
  experienceRequirementLevel: 'required' | 'preferred' | 'unknown';
  availabilityVerificationStatus: 'verified_open_explicit_deadline' | 'open_deadline_unspecified';
  eligibilityVerificationStatus:
    | 'verified_explicit'
    | 'needs_eligibility_verification'
    | 'excluded_experienced'
    | 'excluded_geography';
  eligibleDegrees: string[];
  /** Heterogeneous profile groups cannot prove their unlisted degree members. */
  ambiguousDegreeGroups?: string[];
  preferredQualifications: string[];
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

/** Full official notice budget, separate from the short catalogue summary.
 * 32k UTF-16 code units remain comfortably below Firestore's document limit.
 * Preserve the fact of any truncation or failed sanitization; never equate
 * a prefix with a complete notice.
 */
export const ATS_NOTICE_CAPTURE_MAX_CHARS = 32000;
export type AtsNoticeCapture = { text: string; complete: boolean };

export function captureAtsNoticePlain(input: string | null | undefined): AtsNoticeCapture {
  const text = cleanText(input || '');
  return { text: text.slice(0, ATS_NOTICE_CAPTURE_MAX_CHARS), complete: text.length <= ATS_NOTICE_CAPTURE_MAX_CHARS };
}

export function captureAtsNoticeHtml(input: string | null | undefined): AtsNoticeCapture {
  if (!input) return { text: '', complete: true };
  if (typeof input !== 'string') return { text: '', complete: false };
  const sanitized = sanitizeUntrustedHtmlToText(decodeHtmlEntities(input), {
    maxBytes: 1024 * 1024, maxTextChars: ATS_NOTICE_CAPTURE_MAX_CHARS,
  });
  return sanitized.ok
    ? { text: cleanText(sanitized.text), complete: !sanitized.truncated }
    : { text: '', complete: false };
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
  /\b(?:remote[\s\-–—,/(]*(?:global|worldwide|anywhere|international)|(?:global|worldwide)[\s\-–—,/(]*remote|work\s+from\s+anywhere|anywhere\s+in\s+the\s+world)\b/i;

const NON_INDIA_REGION_RE =
  /\b(?:united\s+states|\busa\b|\bu\.s\.a\.?\b|\bu\.s\.?\b|\bamerica\b|north\s+america|latin\s+america|\blatam\b|\bemea\b|\beurope\b|\buk\b|united\s+kingdom|london|england|scotland|ireland|dublin|germany|berlin|munich|france|paris|netherlands|amsterdam|spain|madrid|barcelona|italy|milan|poland|warsaw|krakow|sweden|stockholm|switzerland|zurich|denmark|copenhagen|norway|finland|austria|vienna|belgium|portugal|lisbon|czech|prague|romania|canada|toronto|vancouver|montreal|ottawa|australia|sydney|melbourne|new\s+zealand|singapore|japan|tokyo|korea|seoul|china|beijing|shanghai|hong\s+kong|taiwan|taipei|brazil|sao\s+paulo|mexico|argentina|colombia|israel|tel\s+aviv|uae|dubai|abu\s+dhabi|saudi\s+arabia|riyadh|san\s+francisco|new\s+york|nyc|seattle|austin|boston|chicago|los\s+angeles|denver|atlanta|miami|dallas|washington,?\s*d\.?c\.?|california|texas|florida|virginia|massachusetts|washington\s+state|illinois|georgia|colorado|north\s+carolina|remote\s+(?:in\s+(?:the\s+)?)?[-–—,/(]*\s*(?:us|usa|uk|eu|europe|emea|amer|namer|na|canada|latam|anz|us\s+only|uk\s+only|eu\s+only))\b/i;

const EXPLICIT_WORK_AUTH_NON_INDIA_RE =
  /\b(?:must\s+be\s+(?:located|residing|authorized\s+to\s+work)\s+in\s+(?:the\s+)?(?:united\s+states|us|usa|uk|canada|europe|eu|australia)|us\s+work\s+authorization\s+required|candidates\s+must\s+be\s+based\s+in\s+(?:the\s+)?(?:us|usa|uk|europe|canada)|no\s+visa\s+sponsorship|unable\s+to\s+sponsor\s+visas)\b/i;

const INTERNATIONAL_INDIA_ELIGIBLE_RE =
  /\b(?:visa\s+sponsorship\s+(?:provided|available|offered)|relocation\s+(?:support|assistance|package)\s+(?:provided|available)|open\s+to\s+international\s+(?:applicants|candidates|students)|open\s+to\s+candidates\s+from\s+(?:india|worldwide|any\s+country)|sponsors?\s+work\s+visas?)\b/i;

/**
 * Exact workplace evidence is separate from the legacy display fallback.
 * A city, an on-site interview, remote tools, or a generic hybrid benefit
 * does not establish where the employee will work.
 */
export function resolveAtsObservedWorkMode(params: {
  primaryLocation?: string | null;
  secondaryLocations?: string[];
  title?: string | null;
  descriptionText?: string | null;
  workplaceTypeHint?: string | null;
  isRemoteHint?: boolean | null;
}): WorkMode | null {
  const modes = new Set<WorkMode>();
  const hint = cleanText(params.workplaceTypeHint || '').toLowerCase();
  if (hint === 'hybrid') modes.add('Hybrid');
  if (hint === 'remote' || params.isRemoteHint === true) modes.add('Remote');
  if (/^(?:on[ -]?site|in[ -]?office)$/.test(hint)) modes.add('On-site');

  const locations = [params.primaryLocation, ...(params.secondaryLocations || [])]
    .map((value) => cleanText(value || ''));
  // Location fields and explicit parenthetical title labels are ATS metadata,
  // unlike arbitrary occurrences of these words in role responsibilities.
  for (const location of [...locations, ...(cleanText(params.title || '').match(/\((?:hybrid|remote|on[ -]?site)\)/gi) || [])]) {
    if (/\bhybrid\b/i.test(location)) modes.add('Hybrid');
    if (/\bremote\b/i.test(location)) modes.add('Remote');
    if (/\b(?:on[ -]?site|in[ -]office)\b/i.test(location)) modes.add('On-site');
  }
  const description = cleanText(params.descriptionText || '');
  for (const clause of description.split(/[.!?;\n]+/)) {
    // Recruiting logistics and customer-site visits aren't workplace policy.
    if (/\b(?:interview|interviews|candidate visit|customer site|client site)\b/i.test(clause)) continue;
    if (/\b(?:work(?:ing)?\s+(?:mode|model|arrangement|location|policy)|workplace\s+type)\s*[:–-]\s*hybrid\b|\b(?:this\s+(?:role|position|job)\s+is|we\s+(?:offer|follow|operate))\s+(?:a\s+)?hybrid\b|\bhybrid\s+work(?:ing)?\s+(?:model|arrangement|policy)\b/i.test(clause)) modes.add('Hybrid');
    if (/\b(?:work(?:ing)?\s+(?:mode|model|arrangement|location|policy)|workplace\s+type)\s*[:–-]\s*remote\b|\b(?:this\s+(?:role|position|job)\s+is|work)\s+(?:fully\s+)?remote\b|\b100%\s+remote\b/i.test(clause)) modes.add('Remote');
    if (/\b(?:work(?:ing)?\s+(?:mode|model|arrangement|location|policy)|workplace\s+type)\s*[:–-]\s*(?:on[ -]?site|in[ -]office)\b|\bthis\s+(?:role|position|job)\s+is\s+(?:an?\s+)?(?:on[ -]?site|in[ -]office)\b|\b(?:full[ -]time|5\s+days(?:\s+a\s+week)?)\s+(?:work(?:ing)?\s+)?(?:from|in)\s+(?:the\s+)?office\b/i.test(clause)) modes.add('On-site');
  }
  return modes.size === 1 ? [...modes][0] : null;
}

/** Old captures have no structured workplace observation; use only raw text. */
export function resolveCapturedAtsWorkMode(raw: {
  observedWorkMode?: WorkMode | null;
  rawTitle?: string;
  rawLocationText?: string;
  rawDescription?: string;
} | null | undefined): WorkMode | null {
  if (!raw) return null;
  if (raw.observedWorkMode !== undefined) return raw.observedWorkMode;
  return resolveAtsObservedWorkMode({
    title: raw.rawTitle, primaryLocation: raw.rawLocationText, descriptionText: raw.rawDescription,
  });
}

export function evaluateAtsGeographicEligibility(params: {
  primaryLocation?: string | null;
  secondaryLocations?: string[];
  title?: string | null;
  descriptionText?: string | null;
  workplaceTypeHint?: string | null;
  isRemoteHint?: boolean | null;
}): {
  status: AtsGeographicEligibilityStatus;
  granularIndiaRelevance: AtsGranularIndiaRelevance;
  workMode: WorkMode;
  reasons: string[];
} {
  const primary = cleanText(params.primaryLocation || '');
  const secondaries = (params.secondaryLocations || []).map((l) => cleanText(l)).filter(Boolean);
  const title = cleanText(params.title || '');
  const desc = cleanText(params.descriptionText || '');

  const allLocationText = [primary, ...secondaries].filter(Boolean).join(' | ');
  const combinedLocAndTitle = `${allLocationText} ${title}`.trim();
  const reasons: string[] = [];

  // Retain the legacy display fallback, but never mistake it for evidence.
  const workMode: WorkMode = resolveAtsObservedWorkMode(params) ?? 'On-site';

  const hasIndiaInLocations = INDIA_LOCATION_RE.test(allLocationText);
  const hasIndiaInTitle = INDIA_LOCATION_RE.test(title);
  const hasIndiaRemote =
    INDIA_REMOTE_RE.test(combinedLocAndTitle) ||
    INDIA_REMOTE_CODE_CASE_SENSITIVE_RE.test(combinedLocAndTitle) ||
    INDIA_REMOTE_RE.test(desc.slice(0, 1500));
  const hasGlobalRemote =
    GLOBAL_REMOTE_RE.test(combinedLocAndTitle) || GLOBAL_REMOTE_RE.test(desc.slice(0, 1200));
  const hasNonIndiaWorkAuthRestriction = EXPLICIT_WORK_AUTH_NON_INDIA_RE.test(desc);
  const hasInternationalSponsorship =
    INTERNATIONAL_INDIA_ELIGIBLE_RE.test(desc) && !hasNonIndiaWorkAuthRestriction;

  if (hasIndiaInLocations || hasIndiaInTitle) {
    if (workMode === 'Remote' || hasIndiaRemote) {
      reasons.push(`India-eligible remote location matched ("${primary || allLocationText || title}").`);
      return {
        status: 'india_remote_eligible',
        granularIndiaRelevance: 'remote_india',
        workMode: 'Remote',
        reasons,
      };
    }
    reasons.push(`Explicit India location matched ("${primary || allLocationText || title}").`);
    return {
      status: 'india_explicit',
      granularIndiaRelevance: 'india_based',
      workMode,
      reasons,
    };
  }

  if (hasIndiaRemote && !hasNonIndiaWorkAuthRestriction) {
    reasons.push(`Explicit India/APAC remote eligibility matched ("${primary || title}").`);
    return {
      status: 'india_remote_eligible',
      granularIndiaRelevance: 'remote_india',
      workMode: 'Remote',
      reasons,
    };
  }

  if (hasGlobalRemote && !hasNonIndiaWorkAuthRestriction && !NON_INDIA_REGION_RE.test(allLocationText)) {
    reasons.push(`Explicit global/worldwide remote eligibility with no non-India residency restriction.`);
    return {
      status: 'india_remote_eligible',
      granularIndiaRelevance: 'global_remote_india_eligible',
      workMode: 'Remote',
      reasons,
    };
  }

  if (NON_INDIA_REGION_RE.test(allLocationText) && hasInternationalSponsorship) {
    reasons.push(
      `International role ("${primary || allLocationText}") explicitly mentions visa sponsorship, relocation support, or international applicant eligibility.`
    );
    return {
      status: 'india_remote_eligible',
      granularIndiaRelevance: 'international_india_eligible',
      workMode,
      reasons,
    };
  }

  if (NON_INDIA_REGION_RE.test(allLocationText) || hasNonIndiaWorkAuthRestriction) {
    reasons.push(
      `Location "${primary || allLocationText || 'unspecified'}" indicates non-India region or restricted work authorization.`
    );
    return {
      status: 'non_india_excluded',
      granularIndiaRelevance: 'not_india_relevant',
      workMode,
      reasons,
    };
  }

  // Bare "Remote" or unspecified location MUST NEVER be assumed India-eligible
  if (workMode === 'Remote' || !allLocationText) {
    reasons.push(
      `Location "${primary || 'unspecified'}" is bare remote or omits country; not assumed India-eligible.`
    );
    return {
      status: 'geographic_uncertain',
      granularIndiaRelevance: 'geographic_eligibility_unknown',
      workMode,
      reasons,
    };
  }

  reasons.push(`Location "${primary}" could not be confirmed as India-eligible.`);
  return {
    status: 'geographic_uncertain',
    granularIndiaRelevance: 'geographic_eligibility_unknown',
    workMode,
    reasons,
  };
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
  /\b(?:senior|sr\.?|staff|principal|distinguished|director|vice\s+president|\bvp\b|\bsvp\b|\bevp\b|head\s+of|chief\s+\w+\s+officer|\bcto\b|\bcfo\b|\bcoo\b|\bceo\b|\bcio\b|\bciso\b|engineering\s+manager|product\s+manager\s+(?:ii|iii|iv|2|3|4)|software\s+engineer\s+(?:ii|iii|iv|v|2|3|4|5)\b|sde[\s-]*(?:2|3|4|ii|iii|iv)\b|swe[\s-]*(?:2|3|4|ii|iii|iv)\b|engineer\s+(?:ii|iii|iv|v|2|3|4)\b|analyst\s+(?:ii|iii|iv|2|3)\b|designer\s+(?:ii|iii|iv|2|3)\b|specialist\s+(?:ii|iii|iv|2|3)\b|consultant\s+(?:ii|iii|iv|2|3)\b|\blead\b|architect\b|manager\b|controller\b|business\s+partner\b|relations\s+partner\b|systems?\s+administrator\b|general\s+counsel|enterprise\s+account\s+executive|enterprise\s+sales|regional\s+sales|sales\s+director|solutions\s+architect|partner\s+manager|program\s+manager\s+(?:ii|iii|iv)|technical\s+program\s+manager|strategic\s+deployment|database\s+reliability\s+engineer|account\s+executive)\b/i;

// Exceptions where "manager" or "associate" is explicitly entry-level/student
const ENTRY_MANAGER_EXCEPTION_RE =
  /\b(?:associate\s+product\s+manager|associate\s+account\s+executive|apm\s+(?:intern|program|rotational)|management\s+trainee|graduate\s+management|intern\b|internship\b|new\s+grad|campus)\b/i;

const WRITTEN_NUMBER_MAP: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

function parseNumericOrWordToken(raw: string): number | null {
  const trimmed = raw.trim().toLowerCase();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) return Number.parseFloat(trimmed);
  if (trimmed in WRITTEN_NUMBER_MAP) return WRITTEN_NUMBER_MAP[trimmed];
  return null;
}

function addEvidenceExcerpt(list: string[], snippet: string | undefined | null): void {
  const cleaned = cleanText(snippet || '');
  if (!cleaned || cleaned.length < 6) return;
  const bounded = cleaned.slice(0, 180);
  if (!list.some((existing) => existing.toLowerCase() === bounded.toLowerCase())) {
    if (list.length < 4) list.push(bounded);
  }
}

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


/** Flattened ATS notices often retain section headings but lose paragraph boundaries.
 * Keep explicitly preferred blocks out of mandatory filters; resume at a recognized
 * required or non-qualification heading. Preserve the original notice for evidence.
 */
function separatePreferredAtsSections(description: string): { mandatory: string; preferred: string[] } {
  const heading = /\b(?:good\s+to\s+have(?=\s*[:–—\-•●])|nice\s+to\s+have(?=\s*[:–—\-•●])|preferred\s+(?:skills\s*(?:&amp;|&|and)\s*experience|qualifications|skills)(?=\s*[:–—\-•●]))/gi;
  const endHeading = /\b(?:minimum\s+(?:requirements|qualifications)|required\s+qualifications|what\s+you\s+will\s+need|what\s+we\s+are\s+looking\s+for|why\s+(?:join\s+us|work\s+with\s+us)|about\s+us|equal\s+opportunity|additional\s+information|benefits)\b/i;
  const preferred: string[] = [];
  const mandatoryParts: string[] = [];
  let remaining = description;
  for (;;) {
    heading.lastIndex = 0;
    const start = heading.exec(remaining);
    if (!start) {
      mandatoryParts.push(remaining);
      break;
    }
    mandatoryParts.push(remaining.slice(0, start.index));
    const tail = remaining.slice(start.index + start[0].length);
    const end = endHeading.exec(tail);
    preferred.push(tail.slice(0, end?.index ?? tail.length).trim());
    if (!end) break;
    remaining = tail.slice(end.index);
  }
  return { mandatory: mandatoryParts.join(' '), preferred };
}

/**
 * Full ATS posting analysis evaluating title + description + structured fields.
 */
export function analyzeAtsPosting(input: AtsPostingAnalysisInput): AtsPostingAnalysisResult {
  const title = cleanText(input.title || '');
  const description = cleanText(input.descriptionText || '');
  const qualificationSections = separatePreferredAtsSections(description);
  const mandatoryDescription = qualificationSections.mandatory;
  const lowerDesc = mandatoryDescription.toLowerCase();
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

  // 3. Experience extraction (strictly from explicit statements in JD or explicit numeric/word ranges)
  let minExperienceMonths: number | undefined;
  let maxExperienceMonths: number | null = null;
  let experienceRequirementStatus: AtsPostingAnalysisResult['experienceRequirementStatus'] = 'unknown';
  let experienceRequirementLevel: AtsPostingAnalysisResult['experienceRequirementLevel'] = 'unknown';
  let explicitlyAcceptsFreshers = false;
  const eligibilityEvidenceExcerpts: string[] = [];

  const WORD_OR_NUM = '(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|\\d{1,2}(?:\\.\\d+)?)';

  // Employer ATS headings often precede rather than follow the numeric range
  // (e.g. "EXPERIENCE - 3 to 12 years"). Require a real heading separator.
  const labelledDescriptionYears = mandatoryDescription.match(
    /\b(?:work\s+)?experience\s*[:–—-]\s*(\d{1,2}(?:\.\d+)?)\s*(?:(?:-|–|—|to)\s*(\d{1,2}(?:\.\d+)?)\s*)?(\+)?\s*years?\b/i
  );
  const labelledYears = labelledDescriptionYears || title.match(
    /\bexperience\s*[:–—-]?\s*(\d{1,2}(?:\.\d+)?)\s*(?:-|–|—|to)\s*(\d{1,2}(?:\.\d+)?)\s*years?\b/i
  );
  if (labelledYears) {
    const minY = Number(labelledYears[1]);
    const maxY = labelledYears[2] ? Number(labelledYears[2]) : null;
    if (minY >= 0 && minY <= 20 &&
        (maxY === null || (maxY >= minY && maxY <= 20))) {
      minExperienceMonths = Math.round(minY * 12);
      maxExperienceMonths = maxY === null ? null : Math.round(maxY * 12);
      experienceRequirementStatus = minY === 0 && maxY === 0
        ? 'zero_experience_explicit' : 'explicit_range';
      const evidenceContext = labelledDescriptionYears?.index !== undefined
        ? mandatoryDescription.slice(Math.max(0, labelledDescriptionYears.index - 35), labelledDescriptionYears.index + labelledYears[0].length + 25)
        : labelledYears[0];
      experienceRequirementLevel = /\b(?:preferred|desired|desirable|nice\s+to\s+have|bonus)\b/i.test(evidenceContext)
        ? 'preferred' : 'required';
      explicitlyAcceptsFreshers = minY === 0 && experienceRequirementLevel === 'required';
      addEvidenceExcerpt(eligibilityEvidenceExcerpts, labelledYears[0]);
    }
  }

  // 3a. Numeric month range (e.g. "0-18 months", "no more than 18 months", "up to 24 months")
  const maxMonthsMatch = mandatoryDescription.match(
    new RegExp(
      `\\b(?:no\\s+more\\s+than|up\\s+to|maximum(?:\\s+of)?|max\\.?|less\\s+than|0\\s*(?:-|–|—|to))\\s*(${WORD_OR_NUM})\\s*months?\\s+(?:of\\s+)?(?:relevant\\s+|full[\\s-]*time\\s+|professional\\s+|industry\\s+|work\\s+)?experience\\b`,
      'i'
    )
  );
  if (experienceRequirementStatus === 'unknown' && maxMonthsMatch) {
    const m = parseNumericOrWordToken(maxMonthsMatch[1]);
    if (m !== null && m >= 0 && m <= 36) {
      minExperienceMonths = 0;
      maxExperienceMonths = Math.round(m);
      experienceRequirementStatus = m === 0 ? 'zero_experience_explicit' : 'explicit_range';
      explicitlyAcceptsFreshers = true;
      experienceRequirementLevel = /\b(?:preferred|desired|good\s+to\s+have)\b/i.test(maxMonthsMatch[0])
        ? 'preferred'
        : 'required';
      const excludedInternships = mandatoryDescription.slice((maxMonthsMatch.index ?? 0) + maxMonthsMatch[0].length)
        .match(/^\s*\(excluding\s+internships?(?:\s+experience)?\)/i);
      addEvidenceExcerpt(eligibilityEvidenceExcerpts, maxMonthsMatch[0] + (excludedInternships?.[0] || ''));
    }
  }

  // 3b. Numeric or written year range (e.g. "0-2 years", "zero to two years", "1-3 years", "3-5 years of experience")
  if (experienceRequirementStatus === 'unknown') {
    const yearRangeRe = new RegExp(
      `([^.;]{0,35})\\b(${WORD_OR_NUM})\\s*(?:-|–|—|to)\\s*(${WORD_OR_NUM})\\s*\\+?\\s*years?\\s+(?:of\\s+)?(?:[a-z0-9/+&-]+\\s+){0,6}experience(?:[^.;]{0,35})`,
      'i'
    );
    const yearRangeMatch = mandatoryDescription.match(yearRangeRe);
    if (yearRangeMatch) {
      const minY = parseNumericOrWordToken(yearRangeMatch[2]);
      const maxY = parseNumericOrWordToken(yearRangeMatch[3]);
      if (minY !== null && maxY !== null && minY >= 0 && maxY >= minY && maxY <= 20) {
        const isPreferredClause = /\b(?:preferred|desired|nice\s+to\s+have|plus|bonus)\b/i.test(
          yearRangeMatch[0]
        );
        const excludesInternships = /\bexcluding\s+internships?\b/i.test(yearRangeMatch[0]);
        minExperienceMonths = Math.round(minY * 12);
        maxExperienceMonths = Math.round(maxY * 12);
        experienceRequirementLevel = isPreferredClause ? 'preferred' : 'required';
        if (minY === 0 && maxY === 0 && !excludesInternships) {
          experienceRequirementStatus = 'zero_experience_explicit';
          explicitlyAcceptsFreshers = true;
        } else {
          experienceRequirementStatus = 'explicit_range';
          if (minY === 0 && !excludesInternships) {
            explicitlyAcceptsFreshers = true;
          }
        }
        addEvidenceExcerpt(eligibilityEvidenceExcerpts, yearRangeMatch[0]);
      }
    }
  }

  // 3c. Explicit minimum years (e.g. "3+ years of experience", "two+ years of experience", "minimum 4+ years")
  if (experienceRequirementStatus === 'unknown') {
    const minYearRe1 = new RegExp(
      `([^.;]{0,30})\\b(?:at\\s+least|minimum(?:\\s+of)?|min\\.?|requires?)\\s*(${WORD_OR_NUM})\\s*\\+?\\s*years?\\s+(?:of\\s+)?(?:[a-z0-9/+&-]+\\s+){0,6}experience(?:[^.;]{0,30})`,
      'i'
    );
    const minYearRe2 = new RegExp(
      `([^.;]{0,30})\\b(${WORD_OR_NUM})\\+\\s*years?\\s+(?:of\\s+)?(?:[a-z0-9/+&-]+\\s+){0,6}experience(?:[^.;]{0,30})`,
      'i'
    );
    const minYearMatch = mandatoryDescription.match(minYearRe1) || mandatoryDescription.match(minYearRe2);
    if (minYearMatch) {
      const minY = parseNumericOrWordToken(minYearMatch[2]);
      if (minY !== null && minY > 0 && minY <= 20) {
        const isPreferredClause = /\b(?:preferred|desired|nice\s+to\s+have|plus|bonus)\b/i.test(
          minYearMatch[0]
        );
        minExperienceMonths = Math.round(minY * 12);
        maxExperienceMonths = null;
        experienceRequirementStatus = 'explicit_range';
        experienceRequirementLevel = isPreferredClause ? 'preferred' : 'required';
        addEvidenceExcerpt(eligibilityEvidenceExcerpts, minYearMatch[0]);
      } else if (minY === 0) {
        minExperienceMonths = 0;
        maxExperienceMonths = null;
        experienceRequirementStatus = 'zero_experience_explicit';
        experienceRequirementLevel = 'required';
        explicitlyAcceptsFreshers = true;
        addEvidenceExcerpt(eligibilityEvidenceExcerpts, minYearMatch[0]);
      }
    }
  }

  // 3d. Explicit maximum years (e.g. "up to 2 years of experience", "less than 1 year of experience")
  if (experienceRequirementStatus === 'unknown') {
    const maxYearMatch = mandatoryDescription.match(
      new RegExp(
        `\\b(?:up\\s+to|maximum(?:\\s+of)?|max\\.?|less\\s+than|under)\\s*(${WORD_OR_NUM})\\s*years?\\s+(?:of\\s+)?(?:[a-z0-9/+&-]+\\s+){0,5}experience\\b`,
        'i'
      )
    );
    if (maxYearMatch) {
      const maxY = parseNumericOrWordToken(maxYearMatch[1]);
      if (maxY !== null && maxY >= 0 && maxY <= 10) {
        minExperienceMonths = 0;
        maxExperienceMonths = Math.round(maxY * 12);
        experienceRequirementStatus = maxY === 0 ? 'zero_experience_explicit' : 'explicit_range';
        experienceRequirementLevel = 'required';
        explicitlyAcceptsFreshers = true;
        addEvidenceExcerpt(eligibilityEvidenceExcerpts, maxYearMatch[0]);
      }
    }
  }

  // Preferred experience is not a mandatory eligibility boundary. Keep its
  // evidence for a curator but do not publish it as a required range.
  if (experienceRequirementLevel === 'preferred') {
    minExperienceMonths = undefined;
    maxExperienceMonths = null;
    experienceRequirementStatus = 'unknown';
    explicitlyAcceptsFreshers = false;
  }

  if (experienceRequirementStatus === 'unknown' &&
      qualificationSections.preferred.some((section) => /\b(?:years?|months?)\s+(?:of\s+)?(?:[a-z0-9/+&-]+\s+){0,6}experience\b/i.test(section))) {
    experienceRequirementLevel = 'preferred';
  }

  // 3e. Explicit zero-experience / fresher wording in JD
  const fresherPhraseMatch = mandatoryDescription.match(
    /\b(?:no\s+(?:prior\s+)?(?:work\s+|industry\s+|professional\s+)?experience\s+(?:required|needed|necessary)|freshers?\s+(?:are\s+)?(?:welcome|eligible|encouraged|may\s+apply|can\s+apply)|0\s*years?\s+(?:of\s+)?experience|fresher\s+or\s+previous|entry[\s-]level\s+role\s+(?:for|open\s+to)\s+(?:fresh\s+)?graduates?)\b/i
  );
  if (fresherPhraseMatch && (minExperienceMonths === undefined || minExperienceMonths === 0)) {
    explicitlyAcceptsFreshers = true;
    addEvidenceExcerpt(eligibilityEvidenceExcerpts, fresherPhraseMatch[0]);
    if (experienceRequirementStatus === 'unknown' || minExperienceMonths === 0) {
      if (minExperienceMonths === undefined) minExperienceMonths = 0;
      experienceRequirementStatus = 'zero_experience_explicit';
      experienceRequirementLevel = 'required';
    }
  }

  // 4. Degrees, disciplines, graduation batches & academic stages (STRICTLY explicit & mandatory vs preferred)
  const PREFERRED_QUAL_RE =
    /\b(?:preferred|desirable|added\s+advantage|bonus|nice\s+to\s+have|good\s+to\s+have|preferable|plus)\b/i;
  const preferredQualifications: string[] = qualificationSections.preferred.flatMap((section) =>
    section.split(/(?:\.\s+|[;•●]|\s+-\s+)/).map((clause) => cleanText(clause).slice(0, 220)).filter(Boolean)
  ).slice(0, 8);
  const mandatoryDescClauses: string[] = [];
  const protectedDegreeText = mandatoryDescription.replace(/\b[BM]\.(?:E|Sc|Tech|Com|A)\./gi,
    (abbr) => abbr.replace(/\./g, '\u2024'));
  for (const rawClause of protectedDegreeText.split(/(?:\.\s+|\.(?=$)|[;|\n]+)/)) {
    const clause = cleanText(rawClause.replace(/\u2024/g, '.'));
    if (!clause) continue;
    if (PREFERRED_QUAL_RE.test(clause)) {
      if (
        /\b(?:degree|b\.?\s*tech|b\.?\s*e\.?|m\.?\s*tech|mba|pgdm|bca|mca|experience|years?|skill|cgpa|knowledge)\b/i.test(
          clause
        ) &&
        preferredQualifications.length < 8
      ) {
        preferredQualifications.push(clause.slice(0, 220));
      }
    } else {
      mandatoryDescClauses.push(clause);
    }
  }
  const mandatoryDegreeText = mandatoryDescClauses.join('. ');

  const degrees = new Set<string>();
  const degreeMatchBtech = mandatoryDegreeText.match(
    /\b(?:b\.?\s*tech\b|b\s*\.\s*e\b\.?|bachelor(?:'s)?\s+(?:of\s+)?(?:technology|engineering)\b)/i
  );
  if (degreeMatchBtech && !/\b(?:any\s+(?:graduate|degree|discipline|stream)|all\s+streams)\b/i.test(mandatoryDegreeText)) {
    degrees.add('B.Tech / B.E.');
    addEvidenceExcerpt(eligibilityEvidenceExcerpts, degreeMatchBtech[0]);
  }
  const degreeMatchMtech = mandatoryDegreeText.match(
    /\b(?:m\.?\s*tech|m\s*\.\s*e\b\.?|m\.?\s*s\.?\s+in|master(?:'s)?\s+(?:of\s+)?(?:technology|science|engineering)|mca\b)\b/i
  );
  if (degreeMatchMtech) {
    degrees.add('M.Tech / M.E. / MCA');
    addEvidenceExcerpt(eligibilityEvidenceExcerpts, degreeMatchMtech[0]);
  }
  if (/\b(?:b\.?\s*sc\.?|bca\b|bachelor\s+of\s+science)\b/i.test(mandatoryDegreeText)) {
    degrees.add('B.Sc / BCA');
  }
  if (/\b(?:mba\b|pgdm\b|master\s+of\s+business)\b/i.test(mandatoryDegreeText)) {
    degrees.add('MBA / PGDM');
  }
  if (/\b(?:b\.?\s*com\b|bba\b|chartered\s+accountant|\bca\s+inter|cfa\b)\b/i.test(mandatoryDegreeText)) {
    degrees.add('B.Com / BBA / Finance');
  }
  if (/\b(?:b\.?\s*des\b|m\.?\s*des\b|bachelor.*design|master.*design)\b/i.test(mandatoryDegreeText)) {
    degrees.add('B.Des / M.Des');
  }
  if (/\b(?:ph\.?\s*d\.?|doctoral|doctorate)\b/i.test(mandatoryDegreeText)) {
    degrees.add('PhD / Doctoral');
  }

  // The legacy Passport stores grouped qualifications. Preserve the original
  // explicit names in evidence and flag heterogeneous groups that would admit
  // degrees the employer never named. Do not silently equate BCA and B.Sc,
  // MCA and M.Tech, or undergraduate and postgraduate design qualifications.
  const groupedDegreeEvidence: Array<{ group: string; members: RegExp[] }> = [
    { group: 'B.Sc / BCA', members: [/\b(?:b\.?\s*sc\b|bachelor\s+of\s+science)\b/i, /\b(?:bca|bachelor\s+of\s+computer\s+applications)\b/i] },
    { group: 'M.Tech / M.E. / MCA', members: [/\b(?:m\.?\s*tech\b|master\s+of\s+technology)\b/i, /\b(?:m\s*\.\s*e\b|master\s+of\s+engineering)\b/i, /\b(?:mca|master\s+of\s+computer\s+applications)\b/i] },
    { group: 'MBA / PGDM', members: [/\b(?:mba|master\s+of\s+business\s+administration)\b/i, /\b(?:pgdm|postgraduate\s+diploma\s+in\s+management)\b/i] },
    { group: 'B.Des / M.Des', members: [/\b(?:b\.?\s*des\b|bachelor\s+of\s+design)\b/i, /\b(?:m\.?\s*des\b|master\s+of\s+design)\b/i] },
  ];
  const ambiguousDegreeGroups = groupedDegreeEvidence
    .filter(({ group, members }) => degrees.has(group) && !members.every((member) => member.test(mandatoryDegreeText)))
    .map(({ group }) => group);
  for (const { group, members } of groupedDegreeEvidence) {
    if (!ambiguousDegreeGroups.includes(group)) continue;
    for (const member of members) {
      const clause = mandatoryDescClauses.find((value) => member.test(value));
      if (clause) addEvidenceExcerpt(eligibilityEvidenceExcerpts, clause);
    }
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
    /\b(?:class\s+of|batch\s+of|graduating(?:\s+in)?|graduation(?:\s+(?:in|year))?)\s+(202[5-9]|203[0-2])\b/gi,
    /\b(202[5-9]|203[0-2])\s*(?:graduates?|batch|passouts?|pass[\s-]*outs?)\b/gi,
  ];
  for (const bp of batchPatterns) {
    for (const m of mandatoryDescription.matchAll(bp)) {
      batches.add(Number(m[1]));
      addEvidenceExcerpt(eligibilityEvidenceExcerpts, m[0]);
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
    !/\bobtained\s+by\s+(?:(?:summer|winter|spring|fall|autumn)\s+)?20\d{2}\b/i.test(mandatoryDescription) &&
    /\b(?:recent\s+graduate|new\s+grad|university\s+graduate|fresh\s+graduate)\b/i.test(
      `${lowerDesc} ${lowerTitle}`
    )
  ) {
    stages.add('Recent Graduate');
  }
  // Generic enrollment and a work-experience range do not establish a specific academic year.

  // Graduation requirements excerpt if explicitly stated
  const gradReqMatch = mandatoryDescription.match(
    /(?:graduate\s*\/\s*post[\s-]*graduation\s+required|bachelor['’]?s\s+or\s+master['’]?s\s+degree[^.;]{5,180}(?:[.;]|$))/i
  ) || mandatoryDescription.match(
    /(?:currently\s+(?:enrolled|pursuing)[^.]{10,180}\.|cgpa[^.]{3,100}\.|bachelor['’]?s[^.]{10,180}\.|graduating\s+in[^.]{5,120}\.)/i
  );
  const graduationRequirementsSummary = gradReqMatch ? cleanText(gradReqMatch[0]).slice(0, 240) : null;
  if (graduationRequirementsSummary) {
    addEvidenceExcerpt(eligibilityEvidenceExcerpts, graduationRequirementsSummary);
  }

  // 5. Skills (matched strictly from description + title)
  const skillsSource = `${title} ${description}`;
  const requiredSkills: string[] = [];
  for (const matcher of CANONICAL_SKILLS_MATCHERS) {
    if (matcher.re.test(skillsSource)) {
      requiredSkills.push(matcher.label);
      if (requiredSkills.length >= 12) break;
    }
  }

  // 6. Disclosed compensation & explicit deadline (never fabricated; missing compensation is NOT unpaid)
  const disclosedCompensation =
    (input.explicitCompensationText && cleanText(input.explicitCompensationText)) ||
    extractExplicitCompensationFromText(description);
  const compLower = (disclosedCompensation || '').toLowerCase();
  const compensationType: OpportunityRecord['compensationType'] =
    disclosedCompensation &&
    /\b(?:unpaid|no\s+stipend|zero\s+stipend|volunteer|academic\s+credit)\b/.test(compLower)
      ? 'Unpaid / Academic'
      : emp.employmentType === 'Fellowship' || /\b(?:scholarship|grant)\b/.test(compLower)
        ? 'Grant / Scholarship'
        : emp.employmentType === 'Internship' || emp.employmentType === 'Apprenticeship'
          ? 'Stipend'
          : 'Salary';

  const explicitDeadlineText =
    (input.explicitDeadlineText && cleanText(input.explicitDeadlineText)) ||
    extractExplicitDeadlineFromText(description);

  // 7. Audience Relevance Classification (combining geo + title + JD)
  // Strict anti-over-inclusion: generic titles ("Performance Engineer", "Data Scientist",
  // "Solutions Engineer", "Database Reliability Engineer", "Sales Specialist") with omitted
  // experience NEVER auto-qualify for student staging without positive student/fresher/0-2yr proof!
  const audienceReasons: string[] = [];
  const isSeniorTitle =
    SENIOR_OR_EXPERIENCED_TITLE_RE.test(title) && !ENTRY_MANAGER_EXCEPTION_RE.test(title);
  const isInternshipOrStudent =
    emp.employmentType === 'Internship' ||
    INTERNSHIP_TITLE_RE.test(title) ||
    /\bcurrently\s+enrolled\s+in\s+a\s+(?:bachelor|undergraduate|master|ph\.?d|degree)\b/i.test(lowerDesc);
  const isNewGrad = NEW_GRAD_TITLE_RE.test(title) || /\bnew\s+grad\s+(?:program|candidates|cohort)\b/i.test(lowerDesc);
  const hasExplicitEntryTitle =
    /\b(?:fresher|entry[\s-]level|trainee)\b/i.test(title) ||
    emp.employmentType === 'Apprenticeship' ||
    emp.employmentType === 'Fellowship';

  const requires3PlusYears = minExperienceMonths !== undefined && minExperienceMonths >= 36;
  const exceedsEarlyCareerLimit = minExperienceMonths !== undefined &&
    minExperienceMonths > MAX_EARLY_CAREER_REQUIRED_EXPERIENCE_MONTHS;
  const is0To2Years =
    (minExperienceMonths === 0 && maxExperienceMonths !== null && maxExperienceMonths > 0 && maxExperienceMonths <= 24) ||
    (minExperienceMonths !== undefined &&
      minExperienceMonths > 0 &&
      minExperienceMonths <= 12 &&
      maxExperienceMonths !== null &&
      maxExperienceMonths <= 24 &&
      !explicitlyAcceptsFreshers);
  const requiresEarlyCareerExperience =
    minExperienceMonths !== undefined &&
    minExperienceMonths > 0 &&
    minExperienceMonths <= MAX_EARLY_CAREER_REQUIRED_EXPERIENCE_MONTHS &&
    !is0To2Years;

  let audienceCategory: AtsAudienceRelevanceCategory;
  let audienceRelevance: AtsC0203bAudienceRelevanceCategory;
  let relevanceConfidence: AtsRelevanceConfidence = 'low';
  let eligibleForStudentStaging = false;
  let eligibilityVerificationStatus: AtsPostingAnalysisResult['eligibilityVerificationStatus'] =
    'needs_eligibility_verification';
  let recommendedModerationAction: AtsPostingAnalysisResult['recommendedModerationAction'];

  if (geo.status === 'non_india_excluded' || geo.status === 'geographic_uncertain') {
    audienceCategory = 'geographic_eligibility_uncertain';
    audienceRelevance = 'geographic_eligibility_uncertain';
    relevanceConfidence = 'high';
    eligibleForStudentStaging = false;
    eligibilityVerificationStatus = 'excluded_geography';
    recommendedModerationAction = 'exclude_non_india_or_uncertain_geo';
    audienceReasons.push(...geo.reasons);
  } else if (isSeniorTitle || exceedsEarlyCareerLimit) {
    audienceCategory = 'experienced_excluded';
    audienceRelevance = 'experienced_only';
    relevanceConfidence = 'high';
    eligibleForStudentStaging = false;
    eligibilityVerificationStatus = 'excluded_experienced';
    recommendedModerationAction = 'exclude_experienced';
    if (isSeniorTitle) {
      audienceReasons.push(`Title "${title}" indicates senior, specialist, enterprise, or management seniority.`);
    }
    if (requires3PlusYears) {
      audienceReasons.push(
        `Job description explicitly requires at least ${Math.round((minExperienceMonths ?? 36) / 12)}+ years of experience (excluded even if title uses Associate/Junior).`
      );
    } else if (exceedsEarlyCareerLimit) {
      audienceReasons.push(`Required minimum experience (${minExperienceMonths} months) exceeds the ${MAX_EARLY_CAREER_REQUIRED_EXPERIENCE_MONTHS}-month early-career limit.`);
    }
  } else if (isInternshipOrStudent) {
    audienceCategory = 'explicit_internship_or_student';
    audienceRelevance = 'student_internship';
    relevanceConfidence = 'high';
    eligibleForStudentStaging = true;
    eligibilityVerificationStatus =
      degrees.size > 0 || batches.size > 0 || explicitlyAcceptsFreshers
        ? 'verified_explicit'
        : 'needs_eligibility_verification';
    recommendedModerationAction = 'stage_for_review';
    audienceReasons.push('Explicit internship / student enrollment role in India-eligible location.');
  } else if (requiresEarlyCareerExperience && minExperienceMonths !== undefined) {
    audienceCategory = 'early_career';
    audienceRelevance = 'early_career_experience_required';
    relevanceConfidence = 'high';
    eligibleForStudentStaging = true;
    eligibilityVerificationStatus = 'needs_eligibility_verification';
    recommendedModerationAction = 'stage_with_unknown_fields_review';
    audienceReasons.push(
      `Prior experience explicitly required: ${minExperienceMonths} months minimum${maxExperienceMonths !== null ? `, ${maxExperienceMonths} months maximum` : ', no maximum disclosed'}. Early-career only, not fresher-eligible.`
    );
  } else if (isNewGrad && (minExperienceMonths === undefined || minExperienceMonths === 0)) {
    audienceCategory = 'explicit_new_grad';
    audienceRelevance = 'new_grad';
    relevanceConfidence = 'high';
    eligibleForStudentStaging = true;
    eligibilityVerificationStatus =
      degrees.size > 0 || batches.size > 0 || explicitlyAcceptsFreshers
        ? 'verified_explicit'
        : 'needs_eligibility_verification';
    recommendedModerationAction = 'stage_for_review';
    audienceReasons.push('Explicit new graduate / campus / university grad role in India-eligible location.');
  } else if ((explicitlyAcceptsFreshers || experienceRequirementStatus === 'zero_experience_explicit') && (minExperienceMonths === undefined || minExperienceMonths === 0)) {
    audienceCategory = 'explicitly_accepts_freshers';
    audienceRelevance = 'explicit_fresher';
    relevanceConfidence = 'high';
    eligibleForStudentStaging = true;
    eligibilityVerificationStatus = 'verified_explicit';
    recommendedModerationAction = 'stage_for_review';
    audienceReasons.push('Job description explicitly accepts freshers or 0 years of experience.');
  } else if (is0To2Years) {
    audienceCategory = 'early_career';
    audienceRelevance = 'early_career_0_to_2_years';
    relevanceConfidence = 'medium';
    eligibleForStudentStaging = true;
    eligibilityVerificationStatus = 'needs_eligibility_verification';
    recommendedModerationAction = 'stage_with_unknown_fields_review';
    audienceReasons.push(
      `Early-career 0–2 years experience range explicitly stated (${Math.round((minExperienceMonths ?? 0) / 12)}–${Math.round((maxExperienceMonths ?? 24) / 12)} years).`
    );
  } else {
    audienceCategory = 'experience_unknown';
    audienceRelevance = 'experience_unknown';
    relevanceConfidence = hasExplicitEntryTitle ? 'medium' : 'low';
    // Only stage unknown-experience listings when title explicitly states Trainee/Fresher/Entry-level/Apprenticeship/Fellowship!
    // Never stage generic "Performance Engineer", "Data Scientist", "Solutions Engineer", "Associate" without JD experience proof.
    eligibleForStudentStaging = hasExplicitEntryTitle;
    eligibilityVerificationStatus = 'needs_eligibility_verification';
    recommendedModerationAction = hasExplicitEntryTitle
      ? 'stage_with_unknown_fields_review'
      : 'exclude_experienced';
    audienceReasons.push(
      hasExplicitEntryTitle
        ? 'Explicit entry-level/trainee/apprenticeship title in India-eligible location with omitted JD experience; staged strictly with unknown-experience hold.'
        : 'Experience requirement is omitted in job description and title does not explicitly confirm student, internship, new-grad, or fresher eligibility; excluded to prevent experienced-role noise.'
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

  const availabilityVerificationStatus: AtsPostingAnalysisResult['availabilityVerificationStatus'] =
    explicitDeadlineText ? 'verified_open_explicit_deadline' : 'open_deadline_unspecified';

  return {
    category: emp.category,
    roleDomain,
    employmentType: emp.employmentType,
    internshipTypeAndDuration: emp.internshipTypeAndDuration,
    workMode: geo.workMode,
    observedWorkMode: resolveAtsObservedWorkMode({ ...input, descriptionText: description }),
    geographicStatus: geo.status,
    granularIndiaRelevance: geo.granularIndiaRelevance,
    geographicReasons: geo.reasons,
    audienceCategory,
    audienceRelevance,
    relevanceConfidence,
    eligibleForStudentStaging,
    audienceReasons,
    eligibilityEvidenceExcerpts,
    explicitlyAcceptsFreshers,
    ...(minExperienceMonths !== undefined ? { minExperienceMonths } : {}),
    maxExperienceMonths,
    experienceRequirementStatus,
    experienceRequirementLevel,
    availabilityVerificationStatus,
    eligibilityVerificationStatus,
    eligibleDegrees,
    ambiguousDegreeGroups,
    preferredQualifications,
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
  granularIndiaRelevance: AtsGranularIndiaRelevance;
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
    granularIndiaRelevance: geo.granularIndiaRelevance,
    isExplicitlySeniorTitle,
    isEntryOrStudentTitle,
    reasons,
  };
}

export function mapAtsRelevanceConfidenceToScore(
  confidence: AtsRelevanceConfidence | number | null | undefined,
  audienceRelevance?: AtsC0203bAudienceRelevanceCategory | string | null
): number {
  if (typeof confidence === 'number' && Number.isFinite(confidence)) {
    return Math.min(1, Math.max(0, confidence));
  }
  switch (confidence) {
    case 'high':
      if (
        audienceRelevance === 'student_internship' ||
        audienceRelevance === 'explicit_fresher' ||
        audienceRelevance === 'new_grad'
      ) {
        return 0.95;
      }
      return 0.9;
    case 'medium':
      return 0.72;
    case 'low':
    default:
      return 0.35;
  }
}

export function analyzeAtsOpportunityRelevance(params: {
  title: string;
  summary?: string | null;
  location?: string | null;
  employmentTypeHint?: string | null;
  officialUrl?: string | null;
  applicationUrl?: string | null;
  compensationText?: string | null;
  rawDeadlineText?: string | null;
}): AtsPostingAnalysisResult {
  const combinedUrl = `${params.officialUrl || ''} ${params.applicationUrl || ''}`.toLowerCase();
  const provider: AtsProviderSlug = combinedUrl.includes('lever.co')
    ? 'lever'
    : combinedUrl.includes('ashbyhq.com')
      ? 'ashby'
      : 'greenhouse';

  return analyzeAtsPosting({
    provider,
    title: params.title,
    descriptionText: params.summary || '',
    primaryLocation: params.location || '',
    employmentTypeHint: params.employmentTypeHint ?? null,
    explicitCompensationText: params.compensationText ?? null,
    explicitDeadlineText: params.rawDeadlineText ?? null,
  });
}

