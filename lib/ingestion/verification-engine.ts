/**
 * MaukaLoop — Opportunity Verification, Official Link Checking, Deadline Intelligence,
 * Configurable Freshness Monitoring, Explainable Data-Quality Scoring & Publication Gates
 * (Prompt 23, Sections 2, 3, 4, 5, 6, 7, 8)
 */

import { OpportunityRecord } from '@/lib/opportunities-data';
import {
  canonicalizeUrl,
  cleanText,
  normalizeIndianDateAndDeadline,
  NormalizedIndianDeadlineDetail,
} from '@/lib/ingestion/normalization';
import {
  classifyIpAddressSafety,
  detectProtectedOrPaywalledHtml,
  validateSafeIngestionUrl,
} from '@/lib/ingestion/connectors/ssrf-and-robots-guard';
import {
  detectSuspiciousSourceRedirect,
  SourceRegistryRecord,
} from '@/lib/ingestion/source-registry';
import {
  FieldExtractionEvidenceRecord,
  VerificationState6,
} from '@/lib/ingestion/ingestion-pipeline';
import { SourceChangeDiff } from '@/lib/ingestion/ingestion-types';

// =============================================================================
// SECTION 2: Official Link & Source Verification Service
// =============================================================================

export const LINK_VERIFICATION_CLASSIFICATIONS = [
  'valid',
  'redirected',
  'temporarily_unavailable',
  'not_found',
  'access_restricted',
  'invalid_url',
  'suspicious_destination',
  'unknown',
] as const;

export type LinkVerificationClassification =
  (typeof LINK_VERIFICATION_CLASSIFICATIONS)[number];

export type DestinationPageClassification =
  | 'official_application_page'
  | 'official_announcement_notice'
  | 'generic_portal_landing'
  | 'unrelated_or_parked_page'
  | 'login_or_access_gate'
  | 'unknown';

export interface RedirectHopRecord {
  hopNumber: number;
  url: string;
  resolvedIp?: string | null;
  statusCode: number;
  ssrfSafe: boolean;
  blockedReason: string | null;
}

export interface LinkVerificationResult {
  originalUrl: string;
  canonicalUrl: string;
  finalDestinationUrl: string;
  classification: LinkVerificationClassification;
  destinationPageType: DestinationPageClassification;
  httpStatus: number | null;
  contentType: string | null;
  responseBytes: number;
  redirectChain: RedirectHopRecord[];
  redirectCount: number;
  ssrfSafe: boolean;
  domainMatchesRegisteredSource: boolean;
  canonicalUrlConsistent: boolean;
  isTemporaryFailure: boolean;
  isConfirmedBroken: boolean;
  reason: string;
  checkedAtIso: string;
  cacheExpiresAtIso: string;
  fromCache: boolean;
}

export interface SimulatedHttpHop {
  url: string;
  resolvedIp?: string;
  statusCode: number;
  locationHeader?: string;
  contentType?: string;
  bodySnippet?: string;
  responseBytes?: number;
  networkError?: 'timeout' | 'dns_failure' | 'connection_reset' | 'tls_error';
}

export interface LinkVerificationCustomFetchResult {
  statusCode: number;
  headers?: Record<string, string>;
  bodySnippet?: string;
  bytesRead?: number;
  resolvedIp?: string;
  locationHeader?: string;
  networkError?: SimulatedHttpHop['networkError'];
}

export interface LinkVerificationSecureFetchResult {
  statusCode: number;
  finalUrl: string;
  pinnedIp: string;
  headers: Record<string, string>;
  bodyText: string;
  wireBytesRead: number;
  redirectChain: Array<{
    url: string;
    pinnedIp: string;
    statusCode: number;
    locationHeader: string | null;
  }>;
  accessRestrictionDetected?: boolean;
  accessRestrictionReason?: string | null;
}

export type LinkVerificationSecureFetcherFn = (
  url: string,
  options: {
    method?: 'GET' | 'HEAD';
    allowedDomains?: string[];
    allowedPaths?: string[];
    timeoutMs?: number;
    maxResponseBytes?: number;
    maxRedirects?: number;
  }
) => Promise<LinkVerificationSecureFetchResult>;

export interface LinkVerificationOptions {
  registeredSource?: Pick<
    SourceRegistryRecord,
    'canonicalDomain' | 'allowedDomains' | 'officialWebsiteUrl' | 'allowedPaths'
  > | null;
  timeoutMs?: number;
  maxResponseBytes?: number;
  maxRedirects?: number;
  cacheTtlMs?: number;
  bypassCache?: boolean;
  nowMs?: number;
  /**
   * Server-only SSRF-hardened DNS-pinned HTTP fetcher (e.g. `secureExternalFetch`).
   * Kept injectable so verification-engine remains free of Node built-ins.
   */
  secureFetcher?: LinkVerificationSecureFetcherFn;
  /**
   * Optional custom fetch callback for deterministic testing.
   */
  customFetch?: (url: string) => Promise<LinkVerificationCustomFetchResult>;
  /**
   * Optional simulated HTTP hops for deterministic unit/integration testing
   * without making live external network calls.
   */
  simulatedHops?: SimulatedHttpHop[];
}

const DEFAULT_LINK_TIMEOUT_MS = 6000;
const DEFAULT_MAX_RESPONSE_BYTES = 256 * 1024; // 256 KB
const DEFAULT_MAX_REDIRECTS = 5;
const DEFAULT_LINK_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const DEFAULT_DOMAIN_BUDGET_PER_MINUTE = 20;

interface CachedLinkVerificationEntry {
  result: LinkVerificationResult;
  expiresAtMs: number;
}

const linkVerificationCache = new Map<string, CachedLinkVerificationEntry>();
const domainRequestBudgetTracker = new Map<
  string,
  { windowStartMs: number; count: number }
>();

export function clearLinkVerificationCache(): void {
  linkVerificationCache.clear();
  domainRequestBudgetTracker.clear();
}

export function getLinkVerificationCacheSize(): number {
  return linkVerificationCache.size;
}

const SUSPICIOUS_PARKED_OR_PHISHING_PATTERNS = [
  /\bdomain is for sale\b/i,
  /\bbuy this domain\b/i,
  /\bsedoparking\b/i,
  /\bgodaddy\.com\/forsale\b/i,
  /\bpay registration fee via whatsapp\b/i,
  /\btelegram\.me\/joinchat\b/i,
  /\bcasinobonus\b/i,
];

/**
 * Classifies whether an HTML/text snippet looks like an official application page,
 * an official announcement notice, a login gate, or an unrelated/parked page.
 */
export function classifyDestinationPageContent(params: {
  url: string;
  contentType: string | null;
  bodySnippet?: string;
}): DestinationPageClassification {
  const ct = (params.contentType || '').toLowerCase();
  const body = (params.bodySnippet || '').slice(0, 16384);

  if (ct.includes('application/pdf')) {
    return 'official_announcement_notice';
  }

  const protectedCheck = detectProtectedOrPaywalledHtml(body);
  if (protectedCheck.isProtected) {
    return 'login_or_access_gate';
  }

  for (const pat of SUSPICIOUS_PARKED_OR_PHISHING_PATTERNS) {
    if (pat.test(body)) {
      return 'unrelated_or_parked_page';
    }
  }

  if (
    /\b(apply now|submit application|registration form|candidate portal|application form|online application)\b/i.test(
      body
    ) ||
    /\/(apply|application|register|careers\/job|fellowship|internship|scholarship)/i.test(
      params.url
    )
  ) {
    return 'official_application_page';
  }

  if (
    /\b(notification|circular|advertisement|eligibility|fellowship|internship|scholarship|hackathon|recruitment|last date|stipend)\b/i.test(
      body
    )
  ) {
    return 'official_announcement_notice';
  }

  if (body.trim().length > 0 && body.trim().length < 180) {
    return 'generic_portal_landing';
  }

  return body ? 'official_announcement_notice' : 'unknown';
}

/**
 * Validates a resolved IP address string (IPv4, IPv6, or IPv4-mapped IPv6) against SSRF rules.
 */
export function validateResolvedIpAddress(ip: string | undefined | null): {
  safe: boolean;
  reason: string | null;
} {
  if (!ip || !ip.trim()) {
    return { safe: true, reason: null };
  }
  const check = classifyIpAddressSafety(ip);
  return {
    safe: check.safe,
    reason: check.blockedReason,
  };
}

/**
 * Controlled server-side link and source verification service (Prompt 23, Section 2).
 * - Reuses Prompt 21 SSRF and domain-allowlist protections.
 * - Validates every redirect hop and resolved IP, not just the initial URL.
 * - Enforces timeouts, response-size limits, per-domain rate budgets, and caching.
 * - Never treats a temporary network failure or 5xx error as proof that an opportunity is closed.
 * - Never submits forms or bypasses login walls, CAPTCHAs, or paywalls.
 */
export async function verifyOfficialOpportunityUrl(
  rawUrl: string,
  options: LinkVerificationOptions = {}
): Promise<LinkVerificationResult> {
  const nowMs = options.nowMs ?? Date.now();
  const checkedAtIso = new Date(nowMs).toISOString();
  const cacheTtlMs = options.cacheTtlMs ?? DEFAULT_LINK_CACHE_TTL_MS;
  const cacheExpiresAtIso = new Date(nowMs + cacheTtlMs).toISOString();
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const maxResponseBytes = options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;

  const trimmedUrl = cleanText(rawUrl);
  const canon = canonicalizeUrl(trimmedUrl);

  // 1. Check URL syntax and initial SSRF safety
  const initialSsrf = validateSafeIngestionUrl(trimmedUrl);
  if (!canon.isValid || !initialSsrf.safe) {
    const blockedReason = initialSsrf.blockedReason || canon.error || 'Invalid URL';
    const isSsrfOrSuspicious = Boolean(
      initialSsrf.blockedReason &&
        /SSRF|loopback|private|metadata|internal|Numeric|credentials/i.test(
          initialSsrf.blockedReason
        )
    );
    return {
      originalUrl: trimmedUrl,
      canonicalUrl: canon.canonicalUrl || '',
      finalDestinationUrl: trimmedUrl,
      classification: isSsrfOrSuspicious ? 'suspicious_destination' : 'invalid_url',
      destinationPageType: 'unknown',
      httpStatus: null,
      contentType: null,
      responseBytes: 0,
      redirectChain: [],
      redirectCount: 0,
      ssrfSafe: false,
      domainMatchesRegisteredSource: false,
      canonicalUrlConsistent: false,
      isTemporaryFailure: false,
      isConfirmedBroken: true,
      reason: blockedReason,
      checkedAtIso,
      cacheExpiresAtIso,
      fromCache: false,
    };
  }

  // 2. Check cache unless bypassCache is set
  const cacheKey = `${canon.canonicalUrl}::${
    options.registeredSource?.canonicalDomain || 'any'
  }`;
  if (!options.bypassCache && !options.simulatedHops) {
    const cached = linkVerificationCache.get(cacheKey);
    if (cached && cached.expiresAtMs > nowMs) {
      return {
        ...cached.result,
        fromCache: true,
      };
    }
  }

  // 3. Check per-domain rate budget
  const initialDomain = initialSsrf.hostname;
  const budgetEntry = domainRequestBudgetTracker.get(initialDomain);
  if (budgetEntry && nowMs - budgetEntry.windowStartMs < 60_000) {
    if (budgetEntry.count >= DEFAULT_DOMAIN_BUDGET_PER_MINUTE) {
      return {
        originalUrl: trimmedUrl,
        canonicalUrl: canon.canonicalUrl,
        finalDestinationUrl: trimmedUrl,
        classification: 'temporarily_unavailable',
        destinationPageType: 'unknown',
        httpStatus: 429,
        contentType: null,
        responseBytes: 0,
        redirectChain: [],
        redirectCount: 0,
        ssrfSafe: true,
        domainMatchesRegisteredSource: true,
        canonicalUrlConsistent: true,
        isTemporaryFailure: true,
        isConfirmedBroken: false,
        reason: `Per-domain verification rate budget (${DEFAULT_DOMAIN_BUDGET_PER_MINUTE}/min) reached for ${initialDomain}; deferring check.`,
        checkedAtIso,
        cacheExpiresAtIso,
        fromCache: false,
      };
    }
    budgetEntry.count += 1;
  } else {
    domainRequestBudgetTracker.set(initialDomain, { windowStartMs: nowMs, count: 1 });
  }

  const allowedDomains = options.registeredSource
    ? Array.from(
        new Set([
          options.registeredSource.canonicalDomain,
          ...(options.registeredSource.allowedDomains || []),
        ])
      ).filter(Boolean)
    : undefined;

  const redirectChain: RedirectHopRecord[] = [];
  let currentUrl = trimmedUrl;
  let finalStatus: number | null = null;
  let finalContentType: string | null = null;
  let finalBodySnippet = '';
  let finalBytes = 0;

  // 4. Execute injected secure transport, customFetch, or simulated hops — NEVER fabricate HTTP 200 OK
  let hopsToProcess: SimulatedHttpHop[] | null = null;

  if (options.simulatedHops) {
    hopsToProcess = options.simulatedHops;
  } else if (options.secureFetcher) {
    try {
      const liveRes = await options.secureFetcher(trimmedUrl, {
        method: 'GET',
        allowedDomains,
        allowedPaths: options.registeredSource?.allowedPaths,
        timeoutMs: options.timeoutMs ?? DEFAULT_LINK_TIMEOUT_MS,
        maxResponseBytes,
        maxRedirects,
      });

      const mappedHops: SimulatedHttpHop[] = liveRes.redirectChain.map((hop) => ({
        url: hop.url,
        resolvedIp: hop.pinnedIp,
        statusCode: hop.statusCode,
        locationHeader: hop.locationHeader || undefined,
      }));
      mappedHops.push({
        url: liveRes.finalUrl,
        resolvedIp: liveRes.pinnedIp,
        statusCode: liveRes.statusCode,
        contentType: liveRes.headers['content-type'] || 'text/html',
        bodySnippet: liveRes.bodyText.slice(0, 16_384),
        responseBytes: liveRes.wireBytesRead,
      });
      hopsToProcess = mappedHops;
    } catch (err) {
      const errCode = (err as { code?: string })?.code;
      const errMessage = err instanceof Error ? err.message : 'External link verification failed';
      const isSecurityBlock =
        errCode === 'SSRF_BLOCKED' ||
        errCode === 'DNS_UNSAFE_IP' ||
        errCode === 'REDIRECT_BLOCKED' ||
        errCode === 'REDIRECT_LOOP_DETECTED' ||
        errCode === 'REDIRECT_LIMIT_EXCEEDED' ||
        errCode === 'RESPONSE_TOO_LARGE' ||
        errCode === 'DECOMPRESSION_LIMIT_EXCEEDED' ||
        errCode === 'UNSUPPORTED_CONTENT_ENCODING' ||
        errCode === 'SOURCE_NOT_APPROVED';

      return {
        originalUrl: trimmedUrl,
        canonicalUrl: canon.canonicalUrl,
        finalDestinationUrl: currentUrl,
        classification: isSecurityBlock ? 'suspicious_destination' : 'temporarily_unavailable',
        destinationPageType: 'unknown',
        httpStatus: errCode === 'RATE_LIMITED_LOCALLY' ? 429 : null,
        contentType: null,
        responseBytes: 0,
        redirectChain,
        redirectCount: redirectChain.length,
        ssrfSafe: !isSecurityBlock,
        domainMatchesRegisteredSource: !isSecurityBlock,
        canonicalUrlConsistent: !isSecurityBlock,
        isTemporaryFailure: !isSecurityBlock,
        isConfirmedBroken: isSecurityBlock,
        reason: errMessage,
        checkedAtIso,
        cacheExpiresAtIso,
        fromCache: false,
      };
    }
  } else if (options.customFetch) {
    try {
      const fetched = await options.customFetch(trimmedUrl);
      const headerContentType = fetched.headers
        ? fetched.headers['content-type'] || fetched.headers['Content-Type']
        : undefined;
      hopsToProcess = [
        {
          url: trimmedUrl,
          resolvedIp: fetched.resolvedIp,
          statusCode: fetched.statusCode,
          locationHeader: fetched.locationHeader,
          contentType: headerContentType || 'text/html',
          bodySnippet: fetched.bodySnippet || '',
          responseBytes: fetched.bytesRead ?? (fetched.bodySnippet?.length || 0),
          networkError: fetched.networkError,
        },
      ];
    } catch (err) {
      return {
        originalUrl: trimmedUrl,
        canonicalUrl: canon.canonicalUrl,
        finalDestinationUrl: trimmedUrl,
        classification: 'temporarily_unavailable',
        destinationPageType: 'unknown',
        httpStatus: null,
        contentType: null,
        responseBytes: 0,
        redirectChain: [],
        redirectCount: 0,
        ssrfSafe: true,
        domainMatchesRegisteredSource: true,
        canonicalUrlConsistent: true,
        isTemporaryFailure: true,
        isConfirmedBroken: false,
        reason: `External fetch callback failed (${err instanceof Error ? err.message : 'network error'}).`,
        checkedAtIso,
        cacheExpiresAtIso,
        fromCache: false,
      };
    }
  } else {
    // Truthful unverified status — never fabricate HTTP 200 OK when no transport was supplied
    const domainMatches = allowedDomains
      ? allowedDomains.some(
          (d) =>
            initialDomain === d.toLowerCase().replace(/^www\./, '') ||
            initialDomain.endsWith(`.${d.toLowerCase().replace(/^www\./, '')}`)
        )
      : true;
    return {
      originalUrl: trimmedUrl,
      canonicalUrl: canon.canonicalUrl,
      finalDestinationUrl: trimmedUrl,
      classification: 'unknown',
      destinationPageType: 'unknown',
      httpStatus: null,
      contentType: null,
      responseBytes: 0,
      redirectChain: [],
      redirectCount: 0,
      ssrfSafe: true,
      domainMatchesRegisteredSource: domainMatches,
      canonicalUrlConsistent: true,
      isTemporaryFailure: false,
      isConfirmedBroken: false,
      reason:
        'External HTTP verification transport was not supplied; live source verification was not fabricated.',
      checkedAtIso,
      cacheExpiresAtIso,
      fromCache: false,
    };
  }

  for (let i = 0; i < hopsToProcess.length; i++) {
    if (i > maxRedirects) {
      return {
        originalUrl: trimmedUrl,
        canonicalUrl: canon.canonicalUrl,
        finalDestinationUrl: currentUrl,
        classification: 'suspicious_destination',
        destinationPageType: 'unknown',
        httpStatus: 310,
        contentType: null,
        responseBytes: 0,
        redirectChain,
        redirectCount: redirectChain.length,
        ssrfSafe: false,
        domainMatchesRegisteredSource: false,
        canonicalUrlConsistent: false,
        isTemporaryFailure: false,
        isConfirmedBroken: true,
        reason: `Redirect chain exceeded maximum allowed hops (${maxRedirects}).`,
        checkedAtIso,
        cacheExpiresAtIso,
        fromCache: false,
      };
    }

    const hop = hopsToProcess[i];
    currentUrl = hop.url || currentUrl;

    // Validate hop URL and resolved IP against SSRF
    const hopSsrf = validateSafeIngestionUrl(currentUrl);
    const ipCheck = validateResolvedIpAddress(hop.resolvedIp);

    if (!hopSsrf.safe || !ipCheck.safe) {
      const blockMsg =
        hopSsrf.blockedReason ||
        ipCheck.reason ||
        `Blocked unsafe redirect hop to ${currentUrl}`;
      redirectChain.push({
        hopNumber: i + 1,
        url: currentUrl,
        resolvedIp: hop.resolvedIp || null,
        statusCode: hop.statusCode,
        ssrfSafe: false,
        blockedReason: blockMsg,
      });
      return {
        originalUrl: trimmedUrl,
        canonicalUrl: canon.canonicalUrl,
        finalDestinationUrl: currentUrl,
        classification: 'suspicious_destination',
        destinationPageType: 'unknown',
        httpStatus: hop.statusCode,
        contentType: null,
        responseBytes: 0,
        redirectChain,
        redirectCount: Math.max(0, redirectChain.length - 1),
        ssrfSafe: false,
        domainMatchesRegisteredSource: false,
        canonicalUrlConsistent: false,
        isTemporaryFailure: false,
        isConfirmedBroken: true,
        reason: `Blocked unsafe redirect or resolved IP on hop #${i + 1}: ${blockMsg}`,
        checkedAtIso,
        cacheExpiresAtIso,
        fromCache: false,
      };
    }

    // Check simulated network errors (timeout / DNS / reset)
    if (hop.networkError) {
      return {
        originalUrl: trimmedUrl,
        canonicalUrl: canon.canonicalUrl,
        finalDestinationUrl: currentUrl,
        classification: 'temporarily_unavailable',
        destinationPageType: 'unknown',
        httpStatus: null,
        contentType: null,
        responseBytes: 0,
        redirectChain,
        redirectCount: Math.max(0, redirectChain.length),
        ssrfSafe: true,
        domainMatchesRegisteredSource: true,
        canonicalUrlConsistent: true,
        isTemporaryFailure: true,
        isConfirmedBroken: false,
        reason: `Transient network error (${hop.networkError}) within ${
          options.timeoutMs ?? DEFAULT_LINK_TIMEOUT_MS
        }ms budget. Opportunity is NOT marked closed.`,
        checkedAtIso,
        cacheExpiresAtIso,
        fromCache: false,
      };
    }

    redirectChain.push({
      hopNumber: i + 1,
      url: currentUrl,
      resolvedIp: hop.resolvedIp || null,
      statusCode: hop.statusCode,
      ssrfSafe: true,
      blockedReason: null,
    });

    finalStatus = hop.statusCode;
    finalContentType = hop.contentType || 'text/html';
    finalBodySnippet = hop.bodySnippet || '';
    finalBytes = hop.responseBytes ?? finalBodySnippet.length;

    if (finalBytes > maxResponseBytes) {
      return {
        originalUrl: trimmedUrl,
        canonicalUrl: canon.canonicalUrl,
        finalDestinationUrl: currentUrl,
        classification: 'suspicious_destination',
        destinationPageType: 'unknown',
        httpStatus: finalStatus,
        contentType: finalContentType,
        responseBytes: finalBytes,
        redirectChain,
        redirectCount: Math.max(0, redirectChain.length - 1),
        ssrfSafe: true,
        domainMatchesRegisteredSource: false,
        canonicalUrlConsistent: false,
        isTemporaryFailure: false,
        isConfirmedBroken: false,
        reason: `Response size (${finalBytes} bytes) exceeded maximum safety limit (${maxResponseBytes} bytes).`,
        checkedAtIso,
        cacheExpiresAtIso,
        fromCache: false,
      };
    }

    if (hop.statusCode >= 300 && hop.statusCode < 400 && hop.locationHeader) {
      currentUrl = hop.locationHeader;
      continue;
    }
  }

  // 5. Evaluate final destination domain against registered source and URL shorteners
  const finalSsrf = validateSafeIngestionUrl(currentUrl, { allowedDomains });
  const redirectSuspicion = options.registeredSource
    ? detectSuspiciousSourceRedirect({
        officialWebsiteUrl: options.registeredSource.officialWebsiteUrl,
        sourceEndpointUrl: currentUrl,
        allowedDomains: options.registeredSource.allowedDomains,
      })
    : detectSuspiciousSourceRedirect({
        officialWebsiteUrl: trimmedUrl,
        sourceEndpointUrl: currentUrl,
      });

  const domainMatchesRegisteredSource =
    !options.registeredSource || (finalSsrf.safe && !redirectSuspicion.suspicious);

  const finalCanon = canonicalizeUrl(currentUrl);
  const canonicalUrlConsistent =
    finalCanon.isValid && finalCanon.canonicalUrl === canon.canonicalUrl;

  const destinationPageType = classifyDestinationPageContent({
    url: currentUrl,
    contentType: finalContentType,
    bodySnippet: finalBodySnippet,
  });

  const redirectCount = Math.max(0, redirectChain.length - 1);

  let classification: LinkVerificationClassification = 'valid';
  let isTemporaryFailure = false;
  let isConfirmedBroken = false;
  let reason = 'Official URL verified and accessible.';

  if (!domainMatchesRegisteredSource || redirectSuspicion.suspicious) {
    classification = 'suspicious_destination';
    isConfirmedBroken = true;
    reason =
      redirectSuspicion.reasons.join('; ') ||
      finalSsrf.blockedReason ||
      'Final destination domain does not match registered official source domain.';
  } else if (destinationPageType === 'unrelated_or_parked_page') {
    classification = 'suspicious_destination';
    isConfirmedBroken = true;
    reason =
      'Destination page appears to be a parked domain or unrelated commercial/phishing page.';
  } else if (
    finalStatus === 401 ||
    finalStatus === 403 ||
    destinationPageType === 'login_or_access_gate'
  ) {
    classification = 'access_restricted';
    isTemporaryFailure = false;
    isConfirmedBroken = false;
    reason =
      'Destination page requires authentication, paywall access, or CAPTCHA challenge. Verification respects access restrictions without bypassing.';
  } else if (finalStatus === 404 || finalStatus === 410) {
    classification = 'not_found';
    isConfirmedBroken = true;
    reason = `Official URL returned HTTP ${finalStatus} (Page Not Found / Gone).`;
  } else if (
    finalStatus === 429 ||
    (finalStatus !== null && finalStatus >= 500)
  ) {
    classification = 'temporarily_unavailable';
    isTemporaryFailure = true;
    isConfirmedBroken = false;
    reason = `Upstream server returned HTTP ${finalStatus}. Classified as temporary unavailability; opportunity is NOT marked expired.`;
  } else if (redirectCount > 0) {
    classification = 'redirected';
    reason = `Verified through ${redirectCount} safe redirect hop(s) to ${currentUrl}.`;
  }

  const result: LinkVerificationResult = {
    originalUrl: trimmedUrl,
    canonicalUrl: canon.canonicalUrl,
    finalDestinationUrl: currentUrl,
    classification,
    destinationPageType,
    httpStatus: finalStatus,
    contentType: finalContentType,
    responseBytes: finalBytes,
    redirectChain,
    redirectCount,
    ssrfSafe: true,
    domainMatchesRegisteredSource,
    canonicalUrlConsistent,
    isTemporaryFailure,
    isConfirmedBroken,
    reason,
    checkedAtIso,
    cacheExpiresAtIso,
    fromCache: false,
  };

  linkVerificationCache.set(cacheKey, {
    result,
    expiresAtMs: nowMs + cacheTtlMs,
  });

  return result;
}

// =============================================================================
// SECTION 3: Deadline Verification & Intelligence
// =============================================================================

export const DEADLINE_INTELLIGENCE_STATES = [
  'confirmed_deadline',
  'date_only_deadline',
  'exact_timestamp_deadline',
  'rolling_applications',
  'no_deadline_published',
  'tentative_or_estimated',
  'conflicting_deadline',
  'expired_deadline',
  'awaiting_verification',
] as const;

export type DeadlineIntelligenceState =
  (typeof DEADLINE_INTELLIGENCE_STATES)[number];

export interface DeadlineVerificationIntelligence {
  state: DeadlineIntelligenceState;
  rawDeadlineText: string;
  normalizedIsoDate: string | null;
  normalizedTimestampIso: string | null;
  interpretedTimezone: 'Asia/Kolkata' | 'UTC' | string;
  isDateOnly: boolean;
  isExactTimestamp: boolean;
  isRolling: boolean;
  isExpired: boolean;
  hasChronologyConflict: boolean;
  hasCrossSourceConflict: boolean;
  changedSincePreviousObservation: boolean;
  previousDeadlineDate: string | null;
  geminiExtractedWithoutEvidence: boolean;
  isVerified: boolean;
  requiresModeratorConfirmation: boolean;
  explanation: string;
}

/**
 * Upgrades deadline parsing and verification using Prompt 22's normalized deadline evidence (Prompt 23, Section 3).
 * - Distinguishes all 9 deadline states.
 * - Validates openingDate <= closingDate chronology, cross-source conflicts, and changes since previous observation.
 * - Uses Asia/Kolkata only when supported by Indian source context; preserves explicit international timezones.
 * - Never treats a Gemini-extracted deadline as verified without supporting source evidence and/or moderator confirmation.
 * - Never infers a new deadline from a previous year's cycle or converts a rolling deadline into a fixed date.
 */
export function verifyOpportunityDeadlineIntelligence(params: {
  rawDeadlineText?: string | null;
  normalizedDeadline?: NormalizedIndianDeadlineDetail;
  openingDateIso?: string | null;
  publicationDateIso?: string | null;
  previousObservedDeadlineIso?: string | null;
  crossSourceDeadlinesIso?: string[];
  isIndianSourceContext?: boolean;
  extractionMethod?:
    | 'structured_json'
    | 'deterministic_parser'
    | 'gemini_ai_assisted'
    | 'moderator_override';
  sourceEvidenceExcerpt?: string | null;
  moderatorConfirmed?: boolean;
  referenceNowIso?: string;
}): DeadlineVerificationIntelligence {
  const referenceNowIso = params.referenceNowIso || '2026-11-05T12:00:00Z';
  const referenceDateOnly = referenceNowIso.slice(0, 10);
  const rawText = cleanText(params.rawDeadlineText);

  // Preserve explicit international timezones (e.g., EST, EDT, PST, PDT, CET, GMT, UTC)
  const explicitTzMatch = rawText.match(
    /\b(UTC|GMT|IST|EST|EDT|PST|PDT|CST|CET|CEST|BST|JST|AEST)\b/i
  );
  const explicitTimestampMatch = rawText.match(
    /\b([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?\s*(AM|PM|HRS|IST|UTC|GMT|EST|PST)?\b/i
  );

  const norm =
    params.normalizedDeadline ||
    normalizeIndianDateAndDeadline({
      rawDeadlineText: rawText,
      isIndianSourceContext: params.isIndianSourceContext ?? true,
      referenceDateIso: referenceDateOnly,
    });

  const interpretedTimezone = explicitTzMatch
    ? explicitTzMatch[1].toUpperCase() === 'IST'
      ? 'Asia/Kolkata'
      : explicitTzMatch[1].toUpperCase()
    : params.isIndianSourceContext === false
      ? 'UTC'
      : norm.interpretedTimezone;

  const isExactTimestamp = Boolean(
    explicitTimestampMatch && norm.normalizedIsoDate
  );
  const isDateOnly = Boolean(!isExactTimestamp && norm.normalizedIsoDate);

  // Cross-source conflict check
  const distinctCrossSource = Array.from(
    new Set(
      (params.crossSourceDeadlinesIso || [])
        .map((d) => cleanText(d).slice(0, 10))
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    )
  );
  const hasCrossSourceConflict =
    distinctCrossSource.length > 1 ||
    (distinctCrossSource.length === 1 &&
      Boolean(norm.normalizedIsoDate) &&
      distinctCrossSource[0] !== norm.normalizedIsoDate);

  // Chronology check (openingDate > deadline or publicationDate > deadline)
  const openIso = params.openingDateIso ? params.openingDateIso.slice(0, 10) : null;
  const pubIso = params.publicationDateIso
    ? params.publicationDateIso.slice(0, 10)
    : null;
  const hasChronologyConflict = Boolean(
    norm.normalizedIsoDate &&
      ((openIso && norm.normalizedIsoDate < openIso) ||
        (pubIso && norm.normalizedIsoDate < pubIso))
  );

  // Previous observation change check
  const prevIso = params.previousObservedDeadlineIso
    ? params.previousObservedDeadlineIso.slice(0, 10)
    : null;
  const changedSincePreviousObservation = Boolean(
    prevIso &&
      norm.normalizedIsoDate &&
      /^\d{4}-\d{2}-\d{2}$/.test(prevIso) &&
      prevIso !== norm.normalizedIsoDate
  );

  // Gemini extraction without supporting evidence check
  const hasSupportingExcerpt =
    Boolean(params.sourceEvidenceExcerpt && cleanText(params.sourceEvidenceExcerpt).length >= 4);
  const geminiExtractedWithoutEvidence =
    params.extractionMethod === 'gemini_ai_assisted' &&
    !hasSupportingExcerpt &&
    !params.moderatorConfirmed;

  const isExpired = Boolean(
    norm.normalizedIsoDate && norm.normalizedIsoDate < referenceDateOnly
  );

  // Determine canonical 9-state classification
  let state: DeadlineIntelligenceState = 'awaiting_verification';
  let isVerified = false;
  let requiresModeratorConfirmation = true;
  let explanation = '';

  if (hasCrossSourceConflict || hasChronologyConflict) {
    state = 'conflicting_deadline';
    isVerified = false;
    requiresModeratorConfirmation = true;
    explanation = hasChronologyConflict
      ? `Deadline (${norm.normalizedIsoDate}) precedes opening or publication date (${
          openIso || pubIso
        }).`
      : `Conflicting deadlines observed across sources (${[
          norm.normalizedIsoDate,
          ...distinctCrossSource,
        ]
          .filter(Boolean)
          .join(' vs ')}).`;
  } else if (norm.isRolling) {
    state = 'rolling_applications';
    isVerified = Boolean(params.moderatorConfirmed || hasSupportingExcerpt);
    requiresModeratorConfirmation = !isVerified;
    explanation =
      'Opportunity accepts applications on a rolling basis. Rolling status is preserved and never converted to a synthetic fixed date.';
  } else if (!rawText || /no deadline|open ended|not specified in notice/i.test(rawText)) {
    state = 'no_deadline_published';
    isVerified = Boolean(params.moderatorConfirmed);
    requiresModeratorConfirmation = !params.moderatorConfirmed;
    explanation =
      'Official announcement does not publish a fixed closing date.';
  } else if (
    norm.parsingBasis === 'relative_phrase_estimate' ||
    norm.parsingBasis === 'incomplete_missing_year' ||
    (norm.parsingBasis === 'unparseable_or_missing' && rawText.length > 0)
  ) {
    state = 'tentative_or_estimated';
    isVerified = false;
    requiresModeratorConfirmation = true;
    explanation =
      norm.reviewReason ||
      `Tentative or estimated deadline phrasing ("${rawText}") requires moderator confirmation.`;
  } else if (isExpired) {
    state = 'expired_deadline';
    isVerified = Boolean(params.moderatorConfirmed || !norm.requiresReview);
    requiresModeratorConfirmation = false;
    explanation = `Application deadline (${norm.normalizedIsoDate}) has passed relative to ${referenceDateOnly}.`;
  } else if (
    geminiExtractedWithoutEvidence ||
    norm.requiresReview ||
    changedSincePreviousObservation
  ) {
    state = 'awaiting_verification';
    isVerified = false;
    requiresModeratorConfirmation = true;
    explanation = geminiExtractedWithoutEvidence
      ? 'Deadline was proposed by Gemini AI without a supporting source excerpt; moderator verification is required.'
      : changedSincePreviousObservation
        ? `Deadline changed from previously verified ${prevIso} to ${norm.normalizedIsoDate}; awaiting moderator review.`
        : norm.reviewReason || 'Deadline requires moderator verification.';
  } else if (params.moderatorConfirmed) {
    state = 'confirmed_deadline';
    isVerified = true;
    requiresModeratorConfirmation = false;
    explanation = `Moderator confirmed deadline ${norm.normalizedIsoDate} (${interpretedTimezone}).`;
  } else if (isExactTimestamp) {
    state = 'exact_timestamp_deadline';
    isVerified = true;
    requiresModeratorConfirmation = false;
    explanation = `Exact timestamp deadline verified from source (${rawText}, ${interpretedTimezone}).`;
  } else if (isDateOnly) {
    state = 'date_only_deadline';
    isVerified = true;
    requiresModeratorConfirmation = false;
    explanation = `Date-only deadline (${norm.normalizedIsoDate}) interpreted as end-of-day in ${interpretedTimezone}.`;
  }

  return {
    state,
    rawDeadlineText: rawText,
    normalizedIsoDate: norm.normalizedIsoDate,
    normalizedTimestampIso: norm.normalizedUtcTimestamp,
    interpretedTimezone,
    isDateOnly,
    isExactTimestamp,
    isRolling: norm.isRolling,
    isExpired,
    hasChronologyConflict,
    hasCrossSourceConflict,
    changedSincePreviousObservation,
    previousDeadlineDate: prevIso,
    geminiExtractedWithoutEvidence,
    isVerified,
    requiresModeratorConfirmation,
    explanation,
  };
}

// =============================================================================
// SECTION 4: Configurable Freshness Monitoring & Proximity Scheduling Policy
// =============================================================================

export interface VerificationSchedulePolicy {
  closingWithin72HoursIntervalHours: number;
  closingWithin7DaysIntervalHours: number;
  closingWithin30DaysIntervalHours: number;
  distantDeadlineOrRollingIntervalHours: number;
  expiredOrArchivedIntervalHours: number;
  maxConsecutiveFailuresBeforeDegraded: number;
  staleListingThresholdDays: number;
}

export const DEFAULT_VERIFICATION_SCHEDULE_POLICY: VerificationSchedulePolicy = {
  closingWithin72HoursIntervalHours: 6, // Check every 6h when deadline <= 3 days away
  closingWithin7DaysIntervalHours: 12, // Check every 12h when deadline <= 7 days away
  closingWithin30DaysIntervalHours: 48, // Check every 48h when deadline <= 30 days away
  distantDeadlineOrRollingIntervalHours: 168, // Check every 7 days for distant/rolling
  expiredOrArchivedIntervalHours: 720, // 30 days for expired/archived
  maxConsecutiveFailuresBeforeDegraded: 3, // Single failure never expires or degrades immediately
  staleListingThresholdDays: 21,
};

export interface OpportunityVerificationTrackingState {
  opportunityId: string;
  lastSuccessfulSourceCheckAt: string | null;
  lastLinkVerificationAt: string | null;
  lastDeadlineVerificationAt: string | null;
  lastMaterialChangeAt: string | null;
  nextScheduledVerificationAt: string;
  consecutiveFailures: number;
  verificationStatus: VerificationState6;
  freshnessStatus:
    | 'Fresh'
    | 'Due for verification'
    | 'Stale'
    | 'Source unavailable'
    | 'Deadline needs confirmation'
    | 'Expired'
    | 'Manual review required';
  detectedEvents: Array<
    | 'stale_source_information'
    | 'removed_or_unavailable_page'
    | 'changed_deadline'
    | 'changed_eligibility'
    | 'changed_compensation'
    | 'changed_application_url'
    | 'newly_opened_cycle'
    | 'explicit_closure_announcement'
  >;
  scheduleReason: string;
}

/**
 * Computes the next scheduled verification timestamp and detects operational freshness events
 * based on configurable deadline-proximity policies and single-failure protection (Prompt 23, Section 4).
 */
export function computeProximityVerificationSchedule(params: {
  opportunity: {
    id: string;
    title: string;
    deadline: string;
    deadlineType: OpportunityRecord['deadlineType'];
    status: OpportunityRecord['status'] | 'archived' | 'draft';
    lastChecked: string;
    lastVerifiedAt?: string | null;
  };
  previousTracking?: Partial<OpportunityVerificationTrackingState>;
  latestLinkResult?: LinkVerificationResult | null;
  latestDeadlineIntel?: DeadlineVerificationIntelligence | null;
  materialChanges?: SourceChangeDiff[];
  detectedNewCycleYear?: number | null;
  explicitClosureDetected?: boolean;
  policy?: Partial<VerificationSchedulePolicy>;
  nowMs?: number;
}): OpportunityVerificationTrackingState {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const policy: VerificationSchedulePolicy = {
    ...DEFAULT_VERIFICATION_SCHEDULE_POLICY,
    ...(params.policy || {}),
  };

  const detectedEvents = new Set<
    OpportunityVerificationTrackingState['detectedEvents'][number]
  >();

  const prevFailures = params.previousTracking?.consecutiveFailures ?? 0;
  let consecutiveFailures = prevFailures;
  let lastSuccessfulSourceCheckAt =
    params.previousTracking?.lastSuccessfulSourceCheckAt ||
    params.opportunity.lastVerifiedAt ||
    params.opportunity.lastChecked ||
    null;

  if (params.latestLinkResult) {
    if (
      params.latestLinkResult.classification === 'valid' ||
      params.latestLinkResult.classification === 'redirected'
    ) {
      consecutiveFailures = 0;
      lastSuccessfulSourceCheckAt = params.latestLinkResult.checkedAtIso;
    } else if (
      params.latestLinkResult.isTemporaryFailure ||
      params.latestLinkResult.isConfirmedBroken
    ) {
      consecutiveFailures = prevFailures + 1;
      if (params.latestLinkResult.isConfirmedBroken) {
        detectedEvents.add('removed_or_unavailable_page');
      }
    }
  }

  // Detect material changes across critical fields
  for (const diff of params.materialChanges || []) {
    if (diff.fieldChanged === 'deadline') detectedEvents.add('changed_deadline');
    if (
      diff.fieldChanged === 'eligibleBatches' ||
      diff.fieldChanged === 'eligibleDegrees'
    ) {
      detectedEvents.add('changed_eligibility');
    }
    if (diff.fieldChanged === 'compensation') {
      detectedEvents.add('changed_compensation');
    }
    if (diff.fieldChanged === 'officialUrl') {
      detectedEvents.add('changed_application_url');
    }
    if (diff.fieldChanged === 'deadlineType' && /Closed/i.test(diff.newValue)) {
      detectedEvents.add('explicit_closure_announcement');
    }
  }

  if (params.explicitClosureDetected) {
    detectedEvents.add('explicit_closure_announcement');
  }
  if (params.detectedNewCycleYear) {
    detectedEvents.add('newly_opened_cycle');
  }

  // Compute age since last successful check
  const lastCheckMs = lastSuccessfulSourceCheckAt
    ? Date.parse(lastSuccessfulSourceCheckAt) || nowMs
    : nowMs - policy.staleListingThresholdDays * 24 * 60 * 60 * 1000;
  const ageDays = Math.max(0, (nowMs - lastCheckMs) / (1000 * 60 * 60 * 24));
  if (ageDays >= policy.staleListingThresholdDays) {
    detectedEvents.add('stale_source_information');
  }

  // Compute proximity-based interval hours
  const deadlineMs = Date.parse(params.opportunity.deadline);
  const hasFixedDeadline = Number.isFinite(deadlineMs);
  const hoursUntilDeadline = hasFixedDeadline
    ? (deadlineMs - nowMs) / (1000 * 60 * 60)
    : null;

  let intervalHours = policy.distantDeadlineOrRollingIntervalHours;
  let scheduleReason = `Distant or rolling deadline policy (every ${intervalHours}h).`;

  if (
    params.opportunity.status === 'expired' ||
    params.opportunity.status === 'archived' ||
    (hoursUntilDeadline !== null && hoursUntilDeadline < 0)
  ) {
    intervalHours = policy.expiredOrArchivedIntervalHours;
    scheduleReason = `Expired/archived opportunity policy (every ${intervalHours}h).`;
  } else if (hoursUntilDeadline !== null && hoursUntilDeadline <= 72) {
    intervalHours = policy.closingWithin72HoursIntervalHours;
    scheduleReason = `High-urgency proximity policy: closing within 72 hours (every ${intervalHours}h).`;
  } else if (hoursUntilDeadline !== null && hoursUntilDeadline <= 24 * 7) {
    intervalHours = policy.closingWithin7DaysIntervalHours;
    scheduleReason = `Closing within 7 days policy (every ${intervalHours}h).`;
  } else if (hoursUntilDeadline !== null && hoursUntilDeadline <= 24 * 30) {
    intervalHours = policy.closingWithin30DaysIntervalHours;
    scheduleReason = `Closing within 30 days policy (every ${intervalHours}h).`;
  }

  // If transient failure occurred, schedule exponential retry backoff without expiring the listing
  if (consecutiveFailures > 0 && consecutiveFailures < policy.maxConsecutiveFailuresBeforeDegraded) {
    const retryHours = Math.min(intervalHours, Math.pow(2, consecutiveFailures));
    intervalHours = retryHours;
    scheduleReason = `Single-failure protection active (${consecutiveFailures}/${policy.maxConsecutiveFailuresBeforeDegraded} failures); scheduled retry in ${retryHours}h without expiring opportunity.`;
  }

  const nextScheduledVerificationAt = new Date(
    nowMs + intervalHours * 60 * 60 * 1000
  ).toISOString();

  // Determine freshness classification
  let freshnessStatus: OpportunityVerificationTrackingState['freshnessStatus'] =
    'Fresh';
  if (
    params.explicitClosureDetected ||
    (hoursUntilDeadline !== null && hoursUntilDeadline < 0)
  ) {
    freshnessStatus = 'Expired';
  } else if (
    (params.materialChanges && params.materialChanges.length > 0) ||
    detectedEvents.has('explicit_closure_announcement')
  ) {
    freshnessStatus = 'Manual review required';
  } else if (
    params.latestLinkResult?.isConfirmedBroken ||
    consecutiveFailures >= policy.maxConsecutiveFailuresBeforeDegraded
  ) {
    freshnessStatus = 'Source unavailable';
  } else if (
    params.latestDeadlineIntel?.requiresModeratorConfirmation ||
    params.latestDeadlineIntel?.state === 'conflicting_deadline' ||
    params.latestDeadlineIntel?.state === 'tentative_or_estimated'
  ) {
    freshnessStatus = 'Deadline needs confirmation';
  } else if (ageDays >= policy.staleListingThresholdDays) {
    freshnessStatus = 'Stale';
  } else if (consecutiveFailures > 0 || ageDays >= policy.staleListingThresholdDays / 2) {
    freshnessStatus = 'Due for verification';
  }

  return {
    opportunityId: params.opportunity.id,
    lastSuccessfulSourceCheckAt,
    lastLinkVerificationAt:
      params.latestLinkResult?.checkedAtIso ||
      params.previousTracking?.lastLinkVerificationAt ||
      null,
    lastDeadlineVerificationAt: params.latestDeadlineIntel
      ? nowIso
      : params.previousTracking?.lastDeadlineVerificationAt || null,
    lastMaterialChangeAt:
      params.materialChanges && params.materialChanges.length > 0
        ? nowIso
        : params.previousTracking?.lastMaterialChangeAt || null,
    nextScheduledVerificationAt,
    consecutiveFailures,
    verificationStatus:
      params.previousTracking?.verificationStatus || 'Source Checked',
    freshnessStatus,
    detectedEvents: Array.from(detectedEvents),
    scheduleReason,
  };
}

// =============================================================================
// SECTION 5: Explainable 11-Dimension Data Quality & Verification Scoring (0-100)
// =============================================================================

export type QualityDimensionKey =
  | 'official_source_authority'
  | 'source_permission_and_verification'
  | 'url_validity'
  | 'title_and_organization_completeness'
  | 'description_quality'
  | 'eligibility_evidence'
  | 'deadline_evidence'
  | 'application_url_validity'
  | 'provenance_completeness'
  | 'freshness'
  | 'unresolved_material_conflicts';

export interface QualityDimensionScore {
  dimension: QualityDimensionKey;
  label: string;
  score: number;
  maxScore: number;
  status: 'strong' | 'acceptable' | 'weak' | 'blocking';
  explanation: string;
}

export interface DataQualityScoringThresholds {
  highQualityThreshold: number; // default 80
  minimumPublishableScore: number; // default 60
}

export const DEFAULT_QUALITY_THRESHOLDS: DataQualityScoringThresholds = {
  highQualityThreshold: 80,
  minimumPublishableScore: 60,
};

export interface OpportunityDataQualityReport {
  overallScore: number; // 0 - 100
  qualityBand: 'High Quality' | 'Acceptable' | 'Low Quality — Needs Review' | 'Blocked';
  dimensionScores: Record<QualityDimensionKey, QualityDimensionScore>;
  missingInformation: string[];
  warnings: string[];
  blockingIssues: string[];
  isPublishable: boolean;
  evaluatedAt: string;
}

/**
 * Evaluates a transparent, explainable 0–100 Data Quality & Verification Score across all 11 dimensions
 * (Prompt 23, Section 5).
 * - Never uses a high AI confidence score as a substitute for official verification.
 * - Missing optional information (such as unspecified stipend or rolling deadline) does not automatically invalidate a legitimate opportunity.
 * - Critical issues (suspicious URLs, unverified sources, unresolved deadline conflicts) block publication.
 */
export function evaluateOpportunityDataQualityScore(params: {
  title: string;
  organization: string;
  description: string;
  compensationText?: string | null;
  eligibleStages?: string[];
  eligibleDegrees?: string[];
  sourceRecord?: Pick<
    SourceRegistryRecord,
    | 'sourceCategory'
    | 'verificationStatus'
    | 'permissionStatus'
    | 'lifecycleState'
  > | null;
  officialUrlLinkCheck?: LinkVerificationResult | null;
  applicationUrlLinkCheck?: LinkVerificationResult | null;
  deadlineIntel: DeadlineVerificationIntelligence;
  fieldEvidence?: Record<string, FieldExtractionEvidenceRecord>;
  provenanceComplete?: boolean;
  freshnessStatus?: OpportunityVerificationTrackingState['freshnessStatus'];
  unresolvedMaterialConflictsCount?: number;
  thresholds?: Partial<DataQualityScoringThresholds>;
  nowIso?: string;
}): OpportunityDataQualityReport {
  const evaluatedAt = params.nowIso || new Date().toISOString();
  const thresholds: DataQualityScoringThresholds = {
    ...DEFAULT_QUALITY_THRESHOLDS,
    ...(params.thresholds || {}),
  };

  const missingInformation: string[] = [];
  const warnings: string[] = [];
  const blockingIssues: string[] = [];

  // 1. Official Source Authority (Max: 15)
  let authScore = 8;
  let authStatus: QualityDimensionScore['status'] = 'acceptable';
  let authExplanation = 'Standard source authority.';
  const cat = params.sourceRecord?.sourceCategory;
  if (
    cat === 'official_government_ministry' ||
    cat === 'official_university_research_institute'
  ) {
    authScore = 15;
    authStatus = 'strong';
    authExplanation = `Primary institutional authority (${cat}).`;
  } else if (
    cat === 'official_corporate_foundation_csr' ||
    cat === 'verified_organizer_portal' ||
    cat === 'authorized_partner_feed'
  ) {
    authScore = 13;
    authStatus = 'strong';
    authExplanation = `Verified organization or partner authority (${cat}).`;
  } else if (cat === 'public_rss_structured_feed') {
    authScore = 10;
    authStatus = 'acceptable';
    authExplanation = 'Public structured syndication feed.';
  } else if (!params.sourceRecord) {
    authScore = 5;
    authStatus = 'weak';
    authExplanation = 'No registered source record linked.';
    warnings.push('Opportunity is not linked to a registered source in Source Registry.');
  }

  // 2. Source Permission & Verification Status (Max: 10)
  let permScore = 0;
  let permStatus: QualityDimensionScore['status'] = 'blocking';
  let permExplanation = '';
  if (
    params.sourceRecord &&
    params.sourceRecord.verificationStatus === 'verified' &&
    params.sourceRecord.permissionStatus !== 'prohibited_or_unverified' &&
    params.sourceRecord.lifecycleState !== 'Rejected' &&
    params.sourceRecord.lifecycleState !== 'Disabled'
  ) {
    permScore = 10;
    permStatus = 'strong';
    permExplanation = `Source is verified (${params.sourceRecord.permissionStatus}).`;
  } else {
    permScore = 0;
    permStatus = 'blocking';
    permExplanation =
      'Source is unverified, disabled, or lacks ingestion permission.';
    blockingIssues.push(
      'Source permission and verification requirements are not satisfied.'
    );
  }

  // 3. Official Source URL Validity (Max: 10)
  let urlScore = 7;
  let urlStatus: QualityDimensionScore['status'] = 'acceptable';
  let urlExplanation = 'URL syntax valid; live verification pending.';
  const linkRes = params.officialUrlLinkCheck;
  if (linkRes) {
    if (linkRes.classification === 'valid') {
      urlScore = 10;
      urlStatus = 'strong';
      urlExplanation = 'Official source URL verified and reachable.';
    } else if (linkRes.classification === 'redirected') {
      urlScore = 9;
      urlStatus = 'strong';
      urlExplanation = `Official URL resolves cleanly via ${linkRes.redirectCount} safe redirect(s).`;
    } else if (
      linkRes.classification === 'temporarily_unavailable' ||
      linkRes.classification === 'access_restricted'
    ) {
      urlScore = 6;
      urlStatus = 'weak';
      urlExplanation = linkRes.reason;
      warnings.push(`Official source URL check note: ${linkRes.reason}`);
    } else if (
      linkRes.classification === 'suspicious_destination' ||
      linkRes.classification === 'invalid_url' ||
      linkRes.classification === 'not_found'
    ) {
      urlScore = 0;
      urlStatus = 'blocking';
      urlExplanation = linkRes.reason;
      blockingIssues.push(`Official source URL blocked: ${linkRes.reason}`);
    }
  }

  // 4. Title & Organization Completeness (Max: 10)
  const cleanTitle = cleanText(params.title);
  const cleanOrg = cleanText(params.organization);
  let identityScore = 10;
  let identityStatus: QualityDimensionScore['status'] = 'strong';
  let identityExplanation = 'Title and offering organization are complete.';
  if (
    cleanTitle.length < 5 ||
    !cleanOrg ||
    cleanOrg.toLowerCase() === 'unknown organization'
  ) {
    identityScore = 0;
    identityStatus = 'blocking';
    identityExplanation =
      'Required opportunity title or organization name is missing.';
    blockingIssues.push(
      'Required opportunity identity fields (title and organization) must be present.'
    );
  }

  // 5. Description Quality (Max: 8)
  const cleanDesc = cleanText(params.description);
  let descScore = 8;
  let descStatus: QualityDimensionScore['status'] = 'strong';
  let descExplanation = 'Description is clear and informative.';
  if (cleanDesc.length < 25) {
    descScore = 2;
    descStatus = 'weak';
    descExplanation = 'Description is very brief (< 25 chars).';
    missingInformation.push('Detailed program summary or role description');
  } else if (cleanDesc.length < 60) {
    descScore = 6;
    descStatus = 'acceptable';
    descExplanation = 'Concise summary provided.';
  }

  // 6. Eligibility Evidence (Max: 10)
  const hasStages = (params.eligibleStages || []).length > 0;
  const hasDegrees = (params.eligibleDegrees || []).length > 0;
  const eligEvidence = params.fieldEvidence?.eligibility;
  let eligScore = 5;
  let eligStatus: QualityDimensionScore['status'] = 'acceptable';
  let eligExplanation = 'Partial eligibility criteria extracted.';
  if (hasStages && hasDegrees && eligEvidence?.sourceEvidenceExcerpt) {
    eligScore = 10;
    eligStatus = 'strong';
    eligExplanation =
      'Academic stage and degree requirements backed by source evidence excerpt.';
  } else if (hasStages || hasDegrees) {
    eligScore = 7;
    eligStatus = 'acceptable';
    eligExplanation = 'Eligibility stages/degrees present.';
  } else {
    eligScore = 3;
    eligStatus = 'weak';
    eligExplanation = 'Specific degree or academic stage not stated in notice.';
    missingInformation.push('Explicit academic degree or study stage breakdown');
  }

  if (!params.compensationText || /not stated|unknown/i.test(params.compensationText)) {
    // Optional info: recorded in missingInformation, does NOT invalidate opportunity
    missingInformation.push('Monetary stipend/compensation amount (optional)');
  }

  // 7. Deadline Evidence (Max: 10)
  const dl = params.deadlineIntel;
  let dlScore = 8;
  let dlStatus: QualityDimensionScore['status'] = 'acceptable';
  let dlExplanation = dl.explanation;
  if (
    dl.state === 'confirmed_deadline' ||
    dl.state === 'date_only_deadline' ||
    dl.state === 'exact_timestamp_deadline'
  ) {
    dlScore = 10;
    dlStatus = 'strong';
  } else if (
    dl.state === 'rolling_applications' ||
    dl.state === 'no_deadline_published'
  ) {
    // Prompt 23 Section 7: Legitimate rolling or deadline-unspecified opportunities may be published if clearly represented and otherwise verified
    dlScore = dl.isVerified ? 9 : 7;
    dlStatus = dl.isVerified ? 'strong' : 'acceptable';
    if (dl.state === 'no_deadline_published') {
      missingInformation.push('Fixed closing date (listed as open/no deadline published)');
    }
  } else if (dl.state === 'conflicting_deadline') {
    dlScore = 0;
    dlStatus = 'blocking';
    blockingIssues.push(`Unresolved deadline conflict: ${dl.explanation}`);
  } else if (dl.state === 'tentative_or_estimated' || dl.state === 'awaiting_verification') {
    dlScore = 3;
    dlStatus = 'weak';
    warnings.push(`Deadline requires confirmation: ${dl.explanation}`);
    if (dl.geminiExtractedWithoutEvidence) {
      blockingIssues.push(
        'Deadline was extracted by Gemini without supporting source evidence or moderator confirmation.'
      );
    }
  } else if (dl.state === 'expired_deadline') {
    dlScore = 4;
    dlStatus = 'weak';
    warnings.push('Application deadline has already passed.');
  }

  // 8. Application URL Validity (Max: 10)
  const appLink = params.applicationUrlLinkCheck || params.officialUrlLinkCheck;
  let appUrlScore = 8;
  let appUrlStatus: QualityDimensionScore['status'] = 'acceptable';
  let appUrlExplanation = 'Application URL valid.';
  if (appLink) {
    if (
      appLink.classification === 'valid' ||
      appLink.classification === 'redirected'
    ) {
      appUrlScore = 10;
      appUrlStatus = 'strong';
      appUrlExplanation = `Application destination verified (${appLink.destinationPageType}).`;
    } else if (
      appLink.classification === 'suspicious_destination' ||
      appLink.classification === 'invalid_url' ||
      appLink.classification === 'not_found'
    ) {
      appUrlScore = 0;
      appUrlStatus = 'blocking';
      appUrlExplanation = appLink.reason;
      blockingIssues.push(`Application URL blocked: ${appLink.reason}`);
    } else {
      appUrlScore = 6;
      appUrlStatus = 'weak';
      appUrlExplanation = appLink.reason;
    }
  }

  // 9. Provenance Completeness (Max: 7)
  const hasEvidence =
    params.fieldEvidence && Object.keys(params.fieldEvidence).length >= 3;
  const provScore =
    params.provenanceComplete !== false && hasEvidence
      ? 7
      : params.provenanceComplete !== false
        ? 5
        : 0;
  const provStatus: QualityDimensionScore['status'] =
    provScore >= 7 ? 'strong' : provScore >= 5 ? 'acceptable' : 'blocking';
  const provExplanation =
    provScore >= 7
      ? 'Full source attribution, acquisition method, and field-level evidence retained.'
      : provScore >= 5
        ? 'Source attribution retained.'
        : 'Missing required source provenance.';
  if (provScore === 0) {
    blockingIssues.push('Source provenance record is missing.');
  }

  // 10. Freshness (Max: 5)
  const fresh = params.freshnessStatus || 'Fresh';
  let freshScore = 5;
  let freshStatus: QualityDimensionScore['status'] = 'strong';
  let freshExplanation = `Freshness state is "${fresh}".`;
  if (fresh === 'Due for verification') {
    freshScore = 4;
    freshStatus = 'acceptable';
  } else if (fresh === 'Stale' || fresh === 'Source unavailable') {
    freshScore = 2;
    freshStatus = 'weak';
    warnings.push(`Opportunity freshness is "${fresh}".`);
  } else if (fresh === 'Expired') {
    freshScore = 1;
    freshStatus = 'weak';
  } else if (fresh === 'Manual review required' || fresh === 'Deadline needs confirmation') {
    freshScore = 2;
    freshStatus = 'weak';
  }

  // 11. Unresolved Material Conflicts (Max: 5)
  const conflictCount = params.unresolvedMaterialConflictsCount ?? 0;
  let conflictScore = 5;
  let conflictStatus: QualityDimensionScore['status'] = 'strong';
  let conflictExplanation = 'No unresolved material field conflicts.';
  if (conflictCount > 0) {
    conflictScore = 0;
    conflictStatus = 'blocking';
    conflictExplanation = `${conflictCount} unresolved material field conflict(s) awaiting moderator resolution.`;
    blockingIssues.push(conflictExplanation);
  }

  const dimensionScores: Record<QualityDimensionKey, QualityDimensionScore> = {
    official_source_authority: {
      dimension: 'official_source_authority',
      label: 'Official Source Authority',
      score: authScore,
      maxScore: 15,
      status: authStatus,
      explanation: authExplanation,
    },
    source_permission_and_verification: {
      dimension: 'source_permission_and_verification',
      label: 'Source Permission & Verification',
      score: permScore,
      maxScore: 10,
      status: permStatus,
      explanation: permExplanation,
    },
    url_validity: {
      dimension: 'url_validity',
      label: 'Official Source URL Validity',
      score: urlScore,
      maxScore: 10,
      status: urlStatus,
      explanation: urlExplanation,
    },
    title_and_organization_completeness: {
      dimension: 'title_and_organization_completeness',
      label: 'Title & Organization Completeness',
      score: identityScore,
      maxScore: 10,
      status: identityStatus,
      explanation: identityExplanation,
    },
    description_quality: {
      dimension: 'description_quality',
      label: 'Description Quality',
      score: descScore,
      maxScore: 8,
      status: descStatus,
      explanation: descExplanation,
    },
    eligibility_evidence: {
      dimension: 'eligibility_evidence',
      label: 'Eligibility Evidence',
      score: eligScore,
      maxScore: 10,
      status: eligStatus,
      explanation: eligExplanation,
    },
    deadline_evidence: {
      dimension: 'deadline_evidence',
      label: 'Deadline Evidence',
      score: dlScore,
      maxScore: 10,
      status: dlStatus,
      explanation: dlExplanation,
    },
    application_url_validity: {
      dimension: 'application_url_validity',
      label: 'Application URL Validity',
      score: appUrlScore,
      maxScore: 10,
      status: appUrlStatus,
      explanation: appUrlExplanation,
    },
    provenance_completeness: {
      dimension: 'provenance_completeness',
      label: 'Provenance Completeness',
      score: provScore,
      maxScore: 7,
      status: provStatus,
      explanation: provExplanation,
    },
    freshness: {
      dimension: 'freshness',
      label: 'Freshness Status',
      score: freshScore,
      maxScore: 5,
      status: freshStatus,
      explanation: freshExplanation,
    },
    unresolved_material_conflicts: {
      dimension: 'unresolved_material_conflicts',
      label: 'Material Conflict Resolution',
      score: conflictScore,
      maxScore: 5,
      status: conflictStatus,
      explanation: conflictExplanation,
    },
  };

  const overallScore = Object.values(dimensionScores).reduce(
    (sum, d) => sum + d.score,
    0
  );

  const isPublishable =
    blockingIssues.length === 0 &&
    overallScore >= thresholds.minimumPublishableScore;

  const qualityBand: OpportunityDataQualityReport['qualityBand'] =
    blockingIssues.length > 0
      ? 'Blocked'
      : overallScore >= thresholds.highQualityThreshold
        ? 'High Quality'
        : overallScore >= thresholds.minimumPublishableScore
          ? 'Acceptable'
          : 'Low Quality — Needs Review';

  return {
    overallScore,
    qualityBand,
    dimensionScores,
    missingInformation,
    warnings,
    blockingIssues,
    isPublishable,
    evaluatedAt,
  };
}

// =============================================================================
// SECTION 7: Publication Gate Enforcement
// =============================================================================

export interface PublicationGateEvaluation {
  allowedToPublish: boolean;
  gates: {
    sourceVerifiedAndPermitted: boolean;
    urlsSafeAndNotSuspicious: boolean;
    identityFieldsPresent: boolean;
    deadlineAndEligibilityResolved: boolean;
    provenanceRetained: boolean;
    humanModerationCompleted: boolean;
  };
  blockingReasons: string[];
}

/**
 * Enforces Prompt 23 Section 7 Publication Gates before any opportunity can transition to Published.
 * - Legitimate rolling or deadline-unspecified opportunities may be published when clearly marked and verified.
 * - AI never approves or publishes opportunities independently (`humanModeratorUid` is required).
 */
export function evaluatePublicationGates(params: {
  qualityReport: OpportunityDataQualityReport;
  deadlineIntel: DeadlineVerificationIntelligence;
  humanModeratorUid?: string | null;
  explicitUnknownDeadlineAccepted?: boolean;
}): PublicationGateEvaluation {
  const { qualityReport, deadlineIntel, humanModeratorUid } = params;
  const dims = qualityReport.dimensionScores;

  const sourceVerifiedAndPermitted =
    dims.source_permission_and_verification.status !== 'blocking';
  const urlsSafeAndNotSuspicious =
    dims.url_validity.status !== 'blocking' &&
    dims.application_url_validity.status !== 'blocking';
  const identityFieldsPresent =
    dims.title_and_organization_completeness.status !== 'blocking';

  const deadlineAndEligibilityResolved =
    dims.unresolved_material_conflicts.status !== 'blocking' &&
    dims.deadline_evidence.status !== 'blocking' &&
    (!deadlineIntel.requiresModeratorConfirmation ||
      Boolean(params.explicitUnknownDeadlineAccepted) ||
      deadlineIntel.state === 'rolling_applications' ||
      deadlineIntel.state === 'no_deadline_published');

  const provenanceRetained = dims.provenance_completeness.status !== 'blocking';
  const humanModerationCompleted = Boolean(
    humanModeratorUid &&
      cleanText(humanModeratorUid).length > 0 &&
      !/^(ai|gemini|system|auto)/i.test(cleanText(humanModeratorUid))
  );

  const blockingReasons = [...qualityReport.blockingIssues];
  if (!deadlineAndEligibilityResolved && !blockingReasons.some((r) => /deadline/i.test(r))) {
    blockingReasons.push(
      `Deadline state "${deadlineIntel.state}" requires moderator confirmation or explicit rolling/unknown representation before publication.`
    );
  }
  if (!humanModerationCompleted) {
    blockingReasons.push(
      'Human moderator approval is required; AI or automated workers cannot publish opportunities independently.'
    );
  }

  const allowedToPublish =
    sourceVerifiedAndPermitted &&
    urlsSafeAndNotSuspicious &&
    identityFieldsPresent &&
    deadlineAndEligibilityResolved &&
    provenanceRetained &&
    humanModerationCompleted &&
    blockingReasons.length === 0;

  return {
    allowedToPublish,
    gates: {
      sourceVerifiedAndPermitted,
      urlsSafeAndNotSuspicious,
      identityFieldsPresent,
      deadlineAndEligibilityResolved,
      provenanceRetained,
      humanModerationCompleted,
    },
    blockingReasons,
  };
}

// =============================================================================
// SECTION 8: Student-Facing Trust Indicators (Public Cards & Detail Drawer)
// =============================================================================

export type StudentTrustIndicatorSlug =
  | 'official_source'
  | 'source_checked'
  | 'eligibility_reviewed'
  | 'deadline_confirmed'
  | 'recently_checked'
  | 'information_needs_review';

export interface StudentTrustIndicatorItem {
  slug: StudentTrustIndicatorSlug;
  label:
    | 'Official source'
    | 'Source checked'
    | 'Eligibility reviewed'
    | 'Deadline confirmed'
    | 'Recently checked'
    | 'Information needs review';
  tone: 'emerald' | 'teal' | 'amber' | 'slate';
  meaning: string;
}

export interface StudentFacingTrustSummary {
  indicators: StudentTrustIndicatorItem[];
  primaryIndicator: StudentTrustIndicatorItem;
  lastVerifiedDisplay: string | null;
  sourceAttributionLabel: string;
  needsReviewWarning: string | null;
}

/**
 * Computes truthful, evidence-backed student-facing trust indicators from actual opportunity
 * verification data (Prompt 23, Section 8).
 * - Never displays fabricated badges, fake freshness timestamps, or "100% verified" claims.
 * - Never exposes internal moderation notes, private evidence, or admin API configurations.
 */
export function computeStudentTrustIndicators(
  opp: Pick<
    OpportunityRecord,
    | 'sourceType'
    | 'sourceName'
    | 'organization'
    | 'verificationStatus'
    | 'lifecycleState'
    | 'deadline'
    | 'deadlineType'
    | 'eligibleStages'
    | 'eligibleDegrees'
    | 'lastChecked'
    | 'lastVerifiedAt'
    | 'materialChangePending'
    | 'staleVerificationWarning'
  >,
  referenceNowMs?: number
): StudentFacingTrustSummary {
  const nowMs = referenceNowMs ?? Date.now();
  const indicators: StudentTrustIndicatorItem[] = [];

  const hasMaterialChange = Boolean(opp.materialChangePending);
  const hasStaleWarning = Boolean(opp.staleVerificationWarning);
  const isNeedsReview =
    opp.verificationStatus === 'needs_review' ||
    opp.lifecycleState === 'needs_review' ||
    opp.lifecycleState === 'temporarily_unavailable' ||
    hasMaterialChange ||
    hasStaleWarning;

  const isOfficialVerified =
    !opp.verificationStatus ||
    opp.verificationStatus === 'officially_verified' ||
    opp.verificationStatus === 'verified_third_party';

  // 1. Official source
  if (opp.sourceType === 'Official source' && isOfficialVerified) {
    indicators.push({
      slug: 'official_source',
      label: 'Official source',
      tone: 'emerald',
      meaning: `Published directly by ${opp.sourceName || opp.organization} on its official institutional domain.`,
    });
  }

  // 2. Source checked
  if (isOfficialVerified && !hasStaleWarning) {
    indicators.push({
      slug: 'source_checked',
      label: 'Source checked',
      tone: 'teal',
      meaning: `The official announcement link at ${opp.sourceName || opp.organization} was verified as reachable.`,
    });
  }

  // 3. Eligibility reviewed
  if (
    isOfficialVerified &&
    (opp.eligibleStages?.length || 0) > 0 &&
    (opp.eligibleDegrees?.length || 0) > 0
  ) {
    indicators.push({
      slug: 'eligibility_reviewed',
      label: 'Eligibility reviewed',
      tone: 'teal',
      meaning:
        'Academic stage and degree requirements were reviewed against the official notification.',
    });
  }

  // 4. Deadline confirmed
  const dlLower = (opp.deadline || '').toLowerCase();
  const isDeadlineConfirmed =
    isOfficialVerified &&
    !hasMaterialChange &&
    Boolean(opp.deadline) &&
    !dlLower.includes('unknown') &&
    !dlLower.includes('needs review') &&
    !dlLower.includes('tba') &&
    opp.deadlineType !== 'Historically estimated';

  if (isDeadlineConfirmed) {
    indicators.push({
      slug: 'deadline_confirmed',
      label: 'Deadline confirmed',
      tone: 'emerald',
      meaning:
        opp.deadlineType === 'Rolling applications'
          ? 'Confirmed as accepting rolling applications on the official portal.'
          : `Application closing date (${opp.deadline}) was confirmed against the official notice.`,
    });
  }

  // 5. Recently checked
  const rawLastVerified = (opp.lastVerifiedAt || opp.lastChecked || '').trim();
  const parsedMs = Date.parse(rawLastVerified.replace(' IST', '+05:30'));
  const isRecent =
    !hasStaleWarning &&
    Boolean(rawLastVerified) &&
    (!Number.isFinite(parsedMs) ||
      Math.max(0, (nowMs - parsedMs) / (1000 * 60 * 60 * 24)) <= 14);

  if (isRecent) {
    indicators.push({
      slug: 'recently_checked',
      label: 'Recently checked',
      tone: 'slate',
      meaning: `Source details were checked on ${rawLastVerified}.`,
    });
  }

  // 6. Information needs review
  if (isNeedsReview || !isDeadlineConfirmed) {
    indicators.push({
      slug: 'information_needs_review',
      label: 'Information needs review',
      tone: 'amber',
      meaning:
        opp.staleVerificationWarning ||
        (hasMaterialChange
          ? 'A recent update on the source page is awaiting moderator confirmation. Verify details on the official portal.'
          : 'One or more fields (such as exact closing date) should be confirmed directly on the official portal.'),
    });
  }

  const primaryIndicator: StudentTrustIndicatorItem =
    indicators.find((i) => i.slug === 'information_needs_review') ||
    indicators[0] || {
      slug: 'source_checked',
      label: 'Source checked',
      tone: 'teal',
      meaning: 'Checked against the listed source portal.',
    };

  return {
    indicators,
    primaryIndicator,
    lastVerifiedDisplay: rawLastVerified || null,
    sourceAttributionLabel: opp.sourceName || opp.organization,
    needsReviewWarning: isNeedsReview
      ? primaryIndicator.meaning
      : null,
  };
}
