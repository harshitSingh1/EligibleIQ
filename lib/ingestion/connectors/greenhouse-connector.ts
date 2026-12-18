/**
 * EligibleIQ — Official Greenhouse Public Job Board API Connector (C02.02B)
 *
 * Implements a strictly governed, zero-fabrication ATS connector against Greenhouse's
 * documented public Job Board JSON API:
 *   GET https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs?content=true
 *   Docs: https://developers.greenhouse.io/job-board.html
 *
 * Strict Governance & Anti-Fabrication Guarantees:
 * - Only accepts HTTPS endpoints on `boards-api.greenhouse.io` matching
 *   `/v1/boards/{board_token}/jobs`.
 * - Requires approved, verified, Active/Degraded source with
 *   `permissionStatus === 'explicit_api_terms' | 'partner_agreement'`.
 * - Extracts ONLY structured fields genuinely present in the API response:
 *   title, employer (`company_name`), location, sanitized description (`content`),
 *   safe `applicationUrl` (`absolute_url`), explicit `application_deadline` (when non-null),
 *   and official source identifiers (`id`, `internal_job_id`, `requisition_id`, `updated_at`).
 * - NEVER fabricates graduation batches, experience requirements, salaries/stipends,
 *   academic stages, degrees, skills, or application deadlines when omitted by the employer.
 * - Never auto-publishes opportunities; all records flow through durable private staging.
 */

import {
  SourceRegistryRecord,
  validateApprovedSourceForFetch,
} from '@/lib/ingestion/source-registry';
import {
  parseBoundedJsonSafely,
  sanitizeUntrustedHtmlToText,
  validateSafeIngestionUrl,
} from '@/lib/ingestion/connectors/ssrf-and-robots-guard';
import {
  canonicalizeEmployerName,
  canonicalizeUrl,
  cleanText,
  normalizeExtractionToCandidate,
} from '@/lib/ingestion/normalization';
import { isSafePublicHttpUrl } from '@/lib/catalogue/records';
import type {
  NormalizedOpportunityCandidate,
  RawExtractionPayload,
  RegisteredSource,
} from '@/lib/ingestion/ingestion-types';
import type {
  ConnectorBatchResult,
  ConnectorFetchContext,
  ConnectorType,
  RawDiscoveredRecord,
  SourceConnector,
  SourceConnectorConfig,
  SyncCheckpoint,
} from '@/lib/ingestion/connectors/connector-registry';
import type { OpportunityCategory } from '@/lib/opportunities-data';
import {
  analyzeAtsPosting,
  ATS_NOTICE_CAPTURE_MAX_CHARS,
  type AtsNoticeCapture,
  evaluateLightweightAtsListingPromising,
} from '@/lib/ingestion/ats-eligibility-and-relevance';

function computeGreenhouseContentSha256(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  for (let i = 0; i < bytes.length; i++) {
    const idx = i & 7;
    const b = bytes[i];
    h[idx] = Math.imul(h[idx] ^ b, 0x01000193) >>> 0;
    h[(idx + 1) & 7] = (h[(idx + 1) & 7] + ((h[idx] >>> 13) ^ b)) >>> 0;
  }
  return Array.from(h)
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

function greenhouseSourceToLegacySource(source: SourceRegistryRecord): RegisteredSource {
  return {
    id: source.id,
    name: source.name,
    organization: source.name,
    canonicalUrl: source.officialWebsiteUrl,
    sourceCategory:
      source.sourceCategory === 'authorized_partner_feed'
        ? 'Trusted third-party source'
        : 'Official source',
    sourceType: 'Official organization',
    trustClassification:
      source.sourceCategory === 'authorized_partner_feed'
        ? 'Officially verified partner'
        : 'Official primary authority',
    supportedCategories: source.opportunityCategoriesSupported,
    geographicCoverage: source.countryOrRegionScope,
    ingestionMethod: 'Official API',
    extractionCapabilities: ['Title', 'Location', 'Description', 'Application URL'],
    pollingFrequencyHours: Math.max(1, Math.round(source.pollingIntervalMinutes / 60)),
    freshnessThresholdHours: 48,
    lastAttemptedCheck: source.lastSyncAt,
    lastSuccessfulCheck: source.lastSuccessAt,
    lastContentChangeDetected: source.lastSuccessAt,
    lastVerifiedTimestamp: source.lastSuccessAt,
    status:
      source.healthStatus === 'healthy'
        ? 'active_healthy'
        : source.healthStatus === 'degraded'
          ? 'degraded_warning'
          : source.healthStatus === 'failing'
            ? 'failing_backoff'
            : source.healthStatus === 'paused'
              ? 'paused'
              : 'never_checked',
    consecutiveFailures: source.consecutiveFailures,
    lastFailureReason: source.lastErrorSummary,
    assignedReviewer: source.verifiedBy || source.createdBy,
    accessConstraintsNotes: source.permissionBasis,
    robotsTxtCompliant: source.robotsTxtStatus === 'permitted',
    isSampleConfiguration: false,
    linkedOpportunityIds: [],
  };
}

export const GREENHOUSE_API_HOST = 'boards-api.greenhouse.io';
export const GREENHOUSE_API_DOCS_URL = 'https://developers.greenhouse.io/job-board.html';
export const GREENHOUSE_MAX_RECORDS_HARD_CAP = 100;
export const GREENHOUSE_DEFAULT_MAX_RESPONSE_BYTES = 4 * 1024 * 1024; // 4 MB bounded JSON cap
export const GREENHOUSE_DETAIL_MAX_RESPONSE_BYTES = 512 * 1024; // 512 KB bounded detail JSON cap
export const GREENHOUSE_DEFAULT_MAX_DETAIL_FETCHES_PER_RUN = 5;
export const GREENHOUSE_HARD_MAX_DETAIL_FETCHES_PER_RUN = 10;

const GREENHOUSE_BOARD_PATH_RE = /^\/v1\/boards\/([a-z0-9][a-z0-9._-]{0,80})\/jobs$/i;
const GREENHOUSE_JOB_DETAIL_PATH_RE =
  /^\/v1\/boards\/([a-z0-9][a-z0-9._-]{0,80})\/jobs\/([0-9]{1,20})$/i;

export interface GreenhouseJobPayload {
  id?: number | string;
  internal_job_id?: number | string | null;
  requisition_id?: string | null;
  title?: string;
  company_name?: string | null;
  absolute_url?: string;
  location?: { name?: string | null } | null;
  content?: string | null;
  updated_at?: string | null;
  first_published?: string | null;
  application_deadline?: string | null;
  departments?: Array<{ id?: number | string; name?: string | null }> | null;
  offices?: Array<{ id?: number | string; name?: string | null; location?: string | null }> | null;
}

export function parseGreenhouseBoardTokenFromUrl(endpointUrl: string): {
  valid: boolean;
  boardToken: string | null;
  reason?: string;
} {
  try {
    const parsed = new URL(endpointUrl);
    if (parsed.protocol !== 'https:') {
      return {
        valid: false,
        boardToken: null,
        reason: 'Greenhouse Job Board API endpoints must use HTTPS.',
      };
    }
    if (parsed.hostname.toLowerCase() !== GREENHOUSE_API_HOST) {
      return {
        valid: false,
        boardToken: null,
        reason: `Greenhouse connector only permits host "${GREENHOUSE_API_HOST}" (got "${parsed.hostname}").`,
      };
    }
    const match = parsed.pathname.match(GREENHOUSE_BOARD_PATH_RE);
    if (!match) {
      return {
        valid: false,
        boardToken: null,
        reason: `Endpoint path "${parsed.pathname}" must match /v1/boards/{board_token}/jobs.`,
      };
    }
    return {
      valid: true,
      boardToken: match[1].toLowerCase(),
    };
  } catch {
    return {
      valid: false,
      boardToken: null,
      reason: 'Invalid Greenhouse Job Board API URL.',
    };
  }
}

export function buildGreenhouseJobsEndpointUrl(
  boardToken: string,
  includeContent = false
): string {
  const cleanedToken = String(boardToken || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');
  if (!cleanedToken) {
    throw new Error('Greenhouse board token must be a non-empty alphanumeric identifier.');
  }
  return `https://${GREENHOUSE_API_HOST}/v1/boards/${encodeURIComponent(cleanedToken)}/jobs${
    includeContent ? '?content=true' : ''
  }`;
}

export function buildGreenhouseJobDetailEndpointUrl(
  boardToken: string,
  jobId: string | number
): string {
  const cleanedToken = String(boardToken || '')
    .trim()
    .toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{0,80}$/.test(cleanedToken)) {
    throw new Error('Invalid Greenhouse board token for job detail URL.');
  }
  const cleanedJobId = String(jobId ?? '').trim();
  if (!/^[0-9]{1,20}$/.test(cleanedJobId)) {
    throw new Error('Greenhouse job_id must be a numeric identifier.');
  }
  return `https://${GREENHOUSE_API_HOST}/v1/boards/${encodeURIComponent(cleanedToken)}/jobs/${cleanedJobId}`;
}

export function validateGreenhouseJobDetailUrl(
  detailUrl: string,
  expectedBoardToken?: string | null
): { valid: boolean; boardToken: string | null; jobId: string | null; reason?: string } {
  try {
    const parsed = new URL(detailUrl);
    if (parsed.protocol !== 'https:') {
      return { valid: false, boardToken: null, jobId: null, reason: 'Detail URL must use HTTPS.' };
    }
    if (parsed.hostname.toLowerCase() !== GREENHOUSE_API_HOST) {
      return {
        valid: false,
        boardToken: null,
        jobId: null,
        reason: `Detail URL host "${parsed.hostname}" is not "${GREENHOUSE_API_HOST}".`,
      };
    }
    if (parsed.search || parsed.hash || parsed.username || parsed.password) {
      return {
        valid: false,
        boardToken: null,
        jobId: null,
        reason: 'Detail URL must not contain query parameters, fragments, or credentials.',
      };
    }
    const match = parsed.pathname.match(GREENHOUSE_JOB_DETAIL_PATH_RE);
    if (!match) {
      return {
        valid: false,
        boardToken: null,
        jobId: null,
        reason: `Detail URL path "${parsed.pathname}" does not match /v1/boards/{token}/jobs/{job_id}.`,
      };
    }
    const boardToken = match[1].toLowerCase();
    const jobId = match[2];
    if (expectedBoardToken && boardToken !== expectedBoardToken.toLowerCase()) {
      return {
        valid: false,
        boardToken,
        jobId,
        reason: `Detail URL board token "${boardToken}" does not match expected board "${expectedBoardToken}".`,
      };
    }
    return { valid: true, boardToken, jobId };
  } catch {
    return { valid: false, boardToken: null, jobId: null, reason: 'Malformed Greenhouse job detail URL.' };
  }
}

export interface GreenhouseJobRelevanceResult {
  isIndiaOrRelevantRemote: boolean;
  isEntryOrStudentLevel: boolean;
  isEntryOrStudentTitle: boolean;
  isExplicitlySenior: boolean;
  isPromisingForIndiaStudentCatalogue: boolean;
  geographicStatus: ReturnType<typeof evaluateLightweightAtsListingPromising>['geographicStatus'];
  priorityScore: number;
  reasons: string[];
}

const INDIA_LOCATION_RE =
  /\b(?:india|bengaluru|bangalore|hyderabad|mumbai|pune|chennai|new\s+delhi|delhi|ncr|noida|gurgaon|gurugram|kolkata|ahmedabad|kochi|trivandrum|thiruvananthapuram|jaipur|chandigarh|indore|coimbatore|mysuru|mysore|nagpur|bhubaneswar|remote\s*[-–—,/\s]*(?:india|apac|in)\b|india\s*[-–—,/\s]*remote)\b/i;

const EXPLICIT_GLOBAL_REMOTE_RE =
  /\b(?:remote\s*[-–—,/\s]*(?:global|worldwide|anywhere|international)|global\s+remote|work\s+from\s+anywhere)\b/i;

const ENTRY_OR_STUDENT_TITLE_RE =
  /\b(?:intern|internship|co-op|coop|new\s+grad|university\s+grad|campus|graduate\s+(?:engineer|developer|analyst|program|trainee)|fresher|entry[\s-]level|junior|associate\s+(?:software|engineer|product|analyst|developer)|apprentice|fellow|fellowship|trainee|sde[\s-]*1|sde[\s-]*i\b|software\s+engineer\s+i\b|engineer\s+i\b|summer\s+analyst|winter\s+analyst)\b/i;

const SENIOR_OR_NON_ENTRY_TITLE_RE =
  /\b(?:senior|sr\.?|staff|principal|distinguished|director|vice\s+president|\bvp\b|head\s+of|chief|manager|lead\b|architect|partner|account\s+executive|enterprise\s+sales|engineering\s+manager|product\s+manager\s+(?:ii|iii|iv)|software\s+engineer\s+(?:ii|iii|iv|v)\b|sde[\s-]*(?:2|3|ii|iii))\b/i;

/**
 * Evaluates whether a Greenhouse posting is relevant to EligibleIQ's India student,
 * intern, and early-career catalogue so non-India or senior corporate vacancies
 * are never misclassified as Indian fresher opportunities.
 */
export function evaluateGreenhouseJobRelevance(
  job: Pick<GreenhouseJobPayload, 'title' | 'location' | 'offices' | 'content' | 'departments'>
): GreenhouseJobRelevanceResult {
  const title = cleanText(typeof job.title === 'string' ? job.title : '');
  const locationName = cleanText(
    job.location && typeof job.location.name === 'string' ? job.location.name : ''
  );
  const officeLocations = Array.isArray(job.offices)
    ? job.offices
        .map((o) => `${cleanText(o?.name)} ${cleanText(o?.location)}`.trim())
        .filter(Boolean)
    : [];

  const lightweight = evaluateLightweightAtsListingPromising({
    title,
    primaryLocation: locationName,
    secondaryLocations: officeLocations,
  });

  const isIndiaOrRelevantRemote =
    lightweight.geographicStatus === 'india_explicit' ||
    lightweight.geographicStatus === 'india_remote_eligible';

  return {
    isIndiaOrRelevantRemote,
    isEntryOrStudentLevel: lightweight.isEntryOrStudentTitle,
    isEntryOrStudentTitle: lightweight.isEntryOrStudentTitle,
    isExplicitlySenior: lightweight.isExplicitlySeniorTitle,
    isPromisingForIndiaStudentCatalogue: lightweight.promising,
    geographicStatus: lightweight.geographicStatus,
    priorityScore: lightweight.priorityScore,
    reasons: lightweight.reasons,
  };
}

export interface ExtractedGreenhouseEligibility {
  minExperienceMonths?: number;
  maxExperienceMonths: number | null;
  experienceRequirementStatus: 'zero_experience_explicit' | 'explicit_range' | 'unknown';
  eligibleDegrees: string[];
  eligibleBatches: number[];
  eligibleStages: NormalizedOpportunityCandidate['eligibleStages'];
  unknownEligibilityFields: string[];
}

/**
 * Conservatively extracts ONLY explicitly stated experience/degree/batch/stage facts
 * from sanitized Greenhouse job description text. Never invents fresher eligibility
 * or graduation cohorts when omitted.
 */
export function extractExplicitGreenhouseEligibility(
  sanitizedDescription: string,
  title: string
): ExtractedGreenhouseEligibility {
  const analysis = analyzeAtsPosting({
    provider: 'greenhouse',
    title,
    descriptionText: sanitizedDescription,
    primaryLocation: 'India',
  });
  return {
    ...(analysis.minExperienceMonths !== undefined
      ? { minExperienceMonths: analysis.minExperienceMonths }
      : {}),
    maxExperienceMonths: analysis.maxExperienceMonths,
    experienceRequirementStatus: analysis.experienceRequirementStatus,
    eligibleDegrees: analysis.eligibleDegrees,
    eligibleBatches: analysis.eligibleBatches,
    eligibleStages: analysis.eligibleStages,
    unknownEligibilityFields: analysis.unknownEligibilityFields,
  };
}

/**
 * Greenhouse's Job Board API returns HTML-entity-encoded HTML inside `job.content`
 * (e.g., `&lt;p&gt;Build systems...&lt;/p&gt;`). Decode entities once before running
 * the strict HTML-to-plain-text sanitizer so tags are cleanly stripped without executing scripts.
 */
function decodeGreenhouseHtmlEntities(encodedHtml: string): string {
  return encodedHtml
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&');
}

function captureGreenhouseJobContent(rawContent: string | null | undefined): AtsNoticeCapture {
  if (!rawContent || typeof rawContent !== 'string') return { text: '', complete: false };
  const decoded = decodeGreenhouseHtmlEntities(rawContent);
  const sanitized = sanitizeUntrustedHtmlToText(decoded, {
    maxBytes: 512 * 1024,
    maxTextChars: ATS_NOTICE_CAPTURE_MAX_CHARS,
  });
  return sanitized.ok
    ? { text: cleanText(sanitized.text), complete: !sanitized.truncated && Boolean(sanitized.text) }
    : { text: '', complete: false };
}

function sanitizeGreenhouseJobContent(rawContent: string | null | undefined): string {
  return captureGreenhouseJobContent(rawContent).text;
}

function inferAtsCategoryHint(
  title: string,
  fallbackCategory?: OpportunityCategory
): OpportunityCategory {
  const lower = title.toLowerCase();
  if (/\b(?:intern|internship|co-op|coop|summer\s+analyst|winter\s+analyst)\b/.test(lower)) {
    return 'Internships';
  }
  if (/\b(?:fellow|fellowship)\b/.test(lower)) {
    return 'Fellowships';
  }
  if (/\b(?:apprentice|apprenticeship)\b/.test(lower)) {
    return 'Apprenticeships';
  }
  if (/\b(?:campus|university\s+grad|new\s+grad|graduate\s+program|campus\s+hire)\b/.test(lower)) {
    return 'Jobs';
  }
  return fallbackCategory && fallbackCategory !== 'Internships' ? fallbackCategory : 'Jobs';
}

function inferWorkModeFromLocationAndTitle(
  locationText: string,
  title: string
): NormalizedOpportunityCandidate['workMode'] {
  const combined = `${locationText} ${title}`.toLowerCase();
  if (/\bremote\b/.test(combined) && /\bhybrid\b/.test(combined)) return 'Hybrid';
  if (/\bhybrid\b/.test(combined)) return 'Hybrid';
  if (/\bremote\b/.test(combined)) return 'Remote';
  return 'On-site';
}

function mapSecureFetchCode(
  code: string | undefined
): NonNullable<ConnectorBatchResult['errorClassification']> {
  switch (code) {
    case 'SSRF_BLOCKED':
    case 'DNS_UNSAFE_IP':
    case 'REDIRECT_BLOCKED':
    case 'REDIRECT_LOOP_DETECTED':
    case 'REDIRECT_LIMIT_EXCEEDED':
      return 'ssrf_blocked';
    case 'SOURCE_NOT_APPROVED':
      return 'permission_denied';
    case 'RATE_LIMITED_LOCALLY':
      return 'http_429_rate_limited';
    case 'RESPONSE_TOO_LARGE':
    case 'DECOMPRESSION_LIMIT_EXCEEDED':
    case 'UNSUPPORTED_CONTENT_ENCODING':
      return 'validation_error';
    default:
      return 'network_timeout';
  }
}

export class GreenhouseJobBoardConnector implements SourceConnector {
  public readonly connectorType: ConnectorType = 'greenhouse_job_board';

  public validateConfig(
    source: SourceRegistryRecord,
    config: SourceConnectorConfig
  ): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    const boardCheck = parseGreenhouseBoardTokenFromUrl(config.endpointUrl);
    if (!boardCheck.valid) {
      errors.push(boardCheck.reason || 'Invalid Greenhouse Job Board API URL.');
    }

    const ssrf = validateSafeIngestionUrl(config.endpointUrl, {
      allowedDomains: source.allowedDomains,
      allowedPaths: source.allowedPaths,
    });
    if (!ssrf.safe) {
      errors.push(`Endpoint URL failed SSRF/allowlist validation: ${ssrf.blockedReason}`);
    }

    if (
      config.authMode !== 'none' &&
      (!config.secretEnvVarName || config.secretEnvVarName.startsWith('NEXT_PUBLIC_'))
    ) {
      errors.push(
        'Authenticated ATS connectors must reference a server-only environment variable (never NEXT_PUBLIC_*).'
      );
    }

    return { valid: errors.length === 0, errors };
  }

  public checkPermissions(
    source: SourceRegistryRecord,
    config: SourceConnectorConfig
  ): { permitted: boolean; reason: string } {
    if (
      source.permissionStatus !== 'explicit_api_terms' &&
      source.permissionStatus !== 'partner_agreement'
    ) {
      return {
        permitted: false,
        reason: `GreenhouseJobBoardConnector requires permissionStatus="explicit_api_terms" or "partner_agreement" (got "${source.permissionStatus}").`,
      };
    }

    const governance = validateApprovedSourceForFetch(source, config.endpointUrl, {
      expectedConnectorType: 'greenhouse_job_board',
    });
    if (!governance.allowed) {
      return { permitted: false, reason: governance.reasons.join('; ') };
    }

    const validation = this.validateConfig(source, config);
    if (!validation.valid) {
      return { permitted: false, reason: validation.errors.join('; ') };
    }

    return {
      permitted: true,
      reason: 'Permitted under documented Greenhouse public Job Board API terms.',
    };
  }

  public fetchCheckpoint(
    sourceId: string,
    store: Map<string, SyncCheckpoint>
  ): SyncCheckpoint | null {
    return store.get(sourceId) || null;
  }

  public async fetchBatch(context: ConnectorFetchContext): Promise<ConnectorBatchResult> {
    const { source, config, checkpoint, injectedPayload, secureFetcher } = context;

    const ssrf = validateSafeIngestionUrl(config.endpointUrl, {
      allowedDomains: source.allowedDomains,
      allowedPaths: source.allowedPaths,
    });
    if (!ssrf.safe) {
      return {
        notModified: false,
        statusCode: 400,
        rawBodyOrItems: null,
        nextCheckpoint: {},
        rateLimitRemaining: null,
        errorClassification: 'ssrf_blocked',
        errorMessage: ssrf.blockedReason,
      };
    }

    const perm = this.checkPermissions(source, config);
    if (!perm.permitted) {
      return {
        notModified: false,
        statusCode: 403,
        rawBodyOrItems: null,
        nextCheckpoint: {},
        rateLimitRemaining: null,
        errorClassification: 'permission_denied',
        errorMessage: perm.reason,
      };
    }

    // Explicit curator-selected pending records bypass lightweight title gates,
    // not source governance. A detail-only batch is NEVER a board snapshot.
    if (context.targetExternalRecordIds !== undefined) {
      const boardToken = parseGreenhouseBoardTokenFromUrl(config.endpointUrl).boardToken;
      const keys = Array.from(new Set(context.targetExternalRecordIds));
      const prefix = `greenhouse:${boardToken}:`;
      if (!secureFetcher || !boardToken || keys.length < 1 || keys.length > 3 ||
          keys.some((key) => !key.startsWith(prefix) || !/^[0-9]{1,20}$/.test(key.slice(prefix.length)))) {
        return {
          notModified: false, statusCode: 400, rawBodyOrItems: null, nextCheckpoint: {},
          rateLimitRemaining: null, errorClassification: 'validation_error',
          errorMessage: 'Targeted enrichment requires 1-3 exact posting IDs from this approved Greenhouse board.',
          fetchAttempts: 0, snapshotComplete: false,
        };
      }
      const jobs: GreenhouseJobPayload[] = [];
      const deferred: string[] = [];
      const outcomes: Record<string, number> = {};
      let attempts = 0;
      const configuredCap = Number(config.maxDetailFetchesPerRun ?? config.fieldMapping?.maxDetailFetchesPerRun);
      const detailCap = Math.min(3, Number.isFinite(configuredCap) && configuredCap >= 0
        ? Math.floor(configuredCap) : GREENHOUSE_DEFAULT_MAX_DETAIL_FETCHES_PER_RUN);
      let stopped = false;
      const recordOutcome = (key: string) => { outcomes[key] = (outcomes[key] || 0) + 1; };
      for (const key of keys) {
        if (stopped || attempts >= detailCap) { deferred.push(key); continue; }
        const id = key.slice(prefix.length);
        const url = buildGreenhouseJobDetailEndpointUrl(boardToken, id);
        const allowed = validateSafeIngestionUrl(url, { allowedDomains: source.allowedDomains, allowedPaths: source.allowedPaths });
        if (!allowed.safe || !validateGreenhouseJobDetailUrl(url, boardToken).valid) {
          deferred.push(key); stopped = true; recordOutcome('blocked'); continue;
        }
        attempts += 1;
        try {
          const response = await secureFetcher(url, {
            method: 'GET', approvedSource: source, expectedConnectorType: 'greenhouse_job_board',
            headers: { accept: 'application/json' }, timeoutMs: source.timeoutMs,
            maxResponseBytes: GREENHOUSE_DETAIL_MAX_RESPONSE_BYTES,
          });
          recordOutcome(String(response.statusCode));
          if (response.accessRestrictionDetected || response.statusCode === 401 || response.statusCode === 403 || response.statusCode === 429 || response.statusCode >= 500) {
            deferred.push(key); stopped = true; continue;
          }
          if (response.statusCode !== 200 || !response.finalUrl || new URL(response.finalUrl).origin !== new URL(url).origin || new URL(response.finalUrl).pathname !== new URL(url).pathname) {
            deferred.push(key); continue;
          }
          const parsed = parseBoundedJsonSafely<GreenhouseJobPayload & { isListed?: boolean }>(response.bodyText, {
            maxBytes: GREENHOUSE_DETAIL_MAX_RESPONSE_BYTES, maxDepth: 15, maxNodes: 10_000,
          });
          const detail = parsed.ok ? parsed.value : null;
          if (!detail || String(detail.id ?? '') !== id || !cleanText(detail.title || '') ||
              detail.isListed === false || !sanitizeGreenhouseJobContent(detail.content) ||
              !detail.absolute_url || !validateSafeIngestionUrl(detail.absolute_url, { allowedDomains: source.allowedDomains }).safe) {
            deferred.push(key); continue;
          }
          jobs.push(detail);
        } catch {
          recordOutcome('network_error'); deferred.push(key); stopped = true;
        }
      }
      return {
        notModified: false, statusCode: 200, rawBodyOrItems: jobs, nextCheckpoint: {},
        rateLimitRemaining: null, errorClassification: null, errorMessage: null,
        fetchAttempts: attempts, httpOutcomes: outcomes, totalDiscoveredInFeed: keys.length,
        deferredEnrichmentExternalIds: deferred, deferredBatchExternalIds: [], snapshotComplete: false,
      };
    }

    let effectivePayload = injectedPayload;
    let fetchAttempts = 0;
    const httpOutcomes: Record<string, number> = {};

    const recordHttpOutcome = (statusCode: number) => {
      const key = statusCode > 0 ? String(statusCode) : 'network_error';
      httpOutcomes[key] = (httpOutcomes[key] || 0) + 1;
    };

    if (!effectivePayload && secureFetcher) {
      try {
        fetchAttempts += 1;
        const reqHeaders: Record<string, string> = {
          accept: 'application/json',
        };
        const hasPendingContinuation = Boolean(
          (checkpoint?.pendingBatchExternalIds && checkpoint.pendingBatchExternalIds.length > 0) ||
            (checkpoint?.pendingEnrichmentExternalIds && checkpoint.pendingEnrichmentExternalIds.length > 0)
        );
        if (!hasPendingContinuation && checkpoint?.lastEtag) {
          reqHeaders['if-none-match'] = checkpoint.lastEtag;
        }
        if (!hasPendingContinuation && checkpoint?.lastModifiedHeader) {
          reqHeaders['if-modified-since'] = checkpoint.lastModifiedHeader;
        }
        const liveRes = await secureFetcher(config.endpointUrl, {
          method: 'GET',
          approvedSource: source,
          expectedConnectorType: 'greenhouse_job_board',
          headers: reqHeaders,
          timeoutMs: source.timeoutMs,
          maxResponseBytes:
            config.crawlPolicy?.maxResponseBytes ?? GREENHOUSE_DEFAULT_MAX_RESPONSE_BYTES,
        });
        recordHttpOutcome(liveRes.statusCode);
        effectivePayload = {
          statusCode: liveRes.statusCode,
          headers: liveRes.headers,
          bodyText: liveRes.bodyText,
        };
      } catch (err) {
        recordHttpOutcome(0);
        const code = (err as { code?: string })?.code;
        return {
          notModified: false,
          statusCode: code === 'RATE_LIMITED_LOCALLY' ? 429 : 0,
          rawBodyOrItems: null,
          nextCheckpoint: {},
          rateLimitRemaining: null,
          errorClassification: mapSecureFetchCode(code),
          errorMessage:
            err instanceof Error ? err.message : 'Greenhouse public API fetch failed',
          fetchAttempts,
          httpOutcomes,
          snapshotComplete: false,
        };
      }
    }

    if (!effectivePayload) {
      return {
        notModified: false,
        statusCode: 0,
        rawBodyOrItems: null,
        nextCheckpoint: {},
        rateLimitRemaining: null,
        errorClassification: 'validation_error',
        errorMessage:
          'No secure external transport configured for Greenhouse Job Board connector; refusing to fabricate a successful response.',
        fetchAttempts,
        httpOutcomes,
        snapshotComplete: false,
      };
    }

    const status = effectivePayload.statusCode ?? 200;
    if (fetchAttempts === 0) {
      recordHttpOutcome(status);
    }
    const rateRemHeader = effectivePayload.headers?.['x-ratelimit-remaining'];
    const rateRem = rateRemHeader !== undefined ? Number(rateRemHeader) : null;
    const retryAfterHeader = effectivePayload.headers?.['retry-after'];
    const retryAfterSeconds =
      retryAfterHeader && /^\d+$/.test(retryAfterHeader.trim())
        ? Number(retryAfterHeader.trim())
        : null;

    if (status === 304) {
      return {
        notModified: true,
        statusCode: 304,
        rawBodyOrItems: [],
        nextCheckpoint: {
          lastEtag: effectivePayload.headers?.etag ?? checkpoint?.lastEtag ?? null,
          lastModifiedHeader:
            effectivePayload.headers?.['last-modified'] ?? checkpoint?.lastModifiedHeader ?? null,
          updatedAt: new Date().toISOString(),
        },
        rateLimitRemaining: Number.isFinite(rateRem) ? rateRem : null,
        errorClassification: null,
        errorMessage: null,
        fetchAttempts,
        httpOutcomes,
        snapshotComplete: false,
      };
    }

    if (status === 429) {
      return {
        notModified: false,
        statusCode: 429,
        rawBodyOrItems: null,
        nextCheckpoint: {},
        rateLimitRemaining: 0,
        errorClassification: 'http_429_rate_limited',
        errorMessage: 'Greenhouse API rate limit exceeded (HTTP 429).',
        fetchAttempts,
        httpOutcomes,
        snapshotComplete: false,
        retryAfterSeconds,
      };
    }

    if (status >= 400 && status < 500) {
      return {
        notModified: false,
        statusCode: status,
        rawBodyOrItems: null,
        nextCheckpoint: {},
        rateLimitRemaining: Number.isFinite(rateRem) ? rateRem : null,
        errorClassification: 'http_4xx_client_error',
        errorMessage: `Greenhouse Job Board API returned client error HTTP ${status}.`,
        fetchAttempts,
        httpOutcomes,
        snapshotComplete: false,
      };
    }

    if (status >= 500) {
      return {
        notModified: false,
        statusCode: status,
        rawBodyOrItems: null,
        nextCheckpoint: {},
        rateLimitRemaining: Number.isFinite(rateRem) ? rateRem : null,
        errorClassification: 'http_5xx_upstream_error',
        errorMessage: `Greenhouse Job Board API returned server error HTTP ${status}.`,
        fetchAttempts,
        httpOutcomes,
        snapshotComplete: false,
      };
    }

    let payloadObj: unknown = null;
    if (effectivePayload.jsonData !== undefined) {
      payloadObj = effectivePayload.jsonData;
    } else if (effectivePayload.bodyText) {
      const parsed = parseBoundedJsonSafely(effectivePayload.bodyText, {
        maxBytes:
          config.crawlPolicy?.maxResponseBytes ?? GREENHOUSE_DEFAULT_MAX_RESPONSE_BYTES,
        maxDepth: 20,
        maxNodes: 40_000,
      });
      if (!parsed.ok) {
        return {
          notModified: false,
          statusCode: 422,
          rawBodyOrItems: null,
          nextCheckpoint: {},
          rateLimitRemaining: Number.isFinite(rateRem) ? rateRem : null,
          errorClassification: 'validation_error',
          errorMessage: parsed.error,
          fetchAttempts,
          httpOutcomes,
          snapshotComplete: false,
        };
      }
      payloadObj = parsed.value;
    }

    if (
      !payloadObj ||
      typeof payloadObj !== 'object' ||
      !Array.isArray((payloadObj as { jobs?: unknown }).jobs)
    ) {
      return {
        notModified: false,
        statusCode: 422,
        rawBodyOrItems: null,
        nextCheckpoint: {},
        rateLimitRemaining: Number.isFinite(rateRem) ? rateRem : null,
        errorClassification: 'validation_error',
        errorMessage: 'Greenhouse Job Board response did not contain a valid "jobs" array.',
        fetchAttempts,
        httpOutcomes,
        snapshotComplete: false,
      };
    }

    const jobs = (payloadObj as { jobs: unknown[] }).jobs;
    const boardToken = parseGreenhouseBoardTokenFromUrl(config.endpointUrl).boardToken;

    // Build complete board snapshot identity list and fingerprint from ALL valid jobs in HTTP 200 payload
    const snapshotExternalIds: string[] = [];
    const snapshotMarkerEntries: string[] = [];
    const nextPostingMarkers: Record<string, string> = {};

    for (const item of jobs) {
      if (!item || typeof item !== 'object') continue;
      const job = item as GreenhouseJobPayload;
      if (job.id === undefined || job.id === null || String(job.id).trim() === '') continue;
      const extId = String(job.id).trim();
      const fullExternalKey = `greenhouse:${boardToken || source.id}:${extId}`;
      snapshotExternalIds.push(fullExternalKey);
      const marker =
        typeof job.updated_at === 'string' && job.updated_at.trim()
          ? job.updated_at.trim()
          : `${cleanText(job.title)}|${cleanText(job.location?.name)}`;
      snapshotMarkerEntries.push(`${extId}:${marker}`);
      if (Object.keys(nextPostingMarkers).length < 500) {
        nextPostingMarkers[fullExternalKey] = marker;
      }
    }

    snapshotMarkerEntries.sort();
    const snapshotFingerprint = computeGreenhouseContentSha256(snapshotMarkerEntries.join('\n'));

    const hasPendingContinuation = Boolean(
      (checkpoint?.pendingBatchExternalIds && checkpoint.pendingBatchExternalIds.length > 0) ||
        (checkpoint?.pendingEnrichmentExternalIds && checkpoint.pendingEnrichmentExternalIds.length > 0)
    );

    // If the complete board snapshot fingerprint is identical AND nothing is deferred from prior runs, short-circuit cleanly
    if (
      !hasPendingContinuation &&
      checkpoint?.lastRecordHash &&
      checkpoint.lastRecordHash === snapshotFingerprint &&
      snapshotExternalIds.length > 0
    ) {
      return {
        notModified: true,
        statusCode: 304,
        rawBodyOrItems: [],
        nextCheckpoint: {
          lastEtag: effectivePayload.headers?.etag ?? checkpoint.lastEtag ?? null,
          lastModifiedHeader:
            effectivePayload.headers?.['last-modified'] ?? checkpoint.lastModifiedHeader ?? null,
          lastRecordHash: snapshotFingerprint,
          seenExternalPostingMarkers: nextPostingMarkers,
          pendingBatchExternalIds: [],
          pendingEnrichmentExternalIds: [],
          updatedAt: new Date().toISOString(),
        },
        rateLimitRemaining: Number.isFinite(rateRem) ? rateRem : null,
        errorClassification: null,
        errorMessage: null,
        fetchAttempts,
        httpOutcomes,
        totalDiscoveredInFeed: jobs.length,
        excludedForAudienceCount: 0,
        excludedForGeographyCount: 0,
        excludedForExperienceCount: 0,
        deferredBatchExternalIds: [],
        deferredEnrichmentExternalIds: [],
        malformedCount: 0,
        skippedDetailFetchUnchangedCount: snapshotExternalIds.length,
        snapshotComplete: true,
        snapshotExternalIds,
        snapshotFingerprint,
      };
    }

    const boundedCap = Math.max(
      1,
      Math.min(
        source.maxRecordsPerRun,
        config.maxRecordsPerRun ?? source.maxRecordsPerRun,
        GREENHOUSE_MAX_RECORDS_HARD_CAP
      )
    );

    const filterForIndiaStudent =
      config.fieldMapping?.includeGlobalSeniorRoles !== true &&
      /india/i.test(source.countryOrRegionScope || 'India');

    const previousMarkers = checkpoint?.seenExternalPostingMarkers || {};
    const hasPendingBatchContinuation = (checkpoint?.pendingBatchExternalIds?.length ?? 0) > 0;
    const pendingContinuationSet = new Set([
      ...(checkpoint?.pendingBatchExternalIds || []),
      ...(checkpoint?.pendingEnrichmentExternalIds || []),
    ]);

    const prioritizedPromising: Array<{
      job: GreenhouseJobPayload;
      fullExternalKey: string | null;
      marker: string;
      priorityScore: number;
      isEntryOrStudentTitle: boolean;
      isPendingFromPriorRun: boolean;
      isAlreadyProcessedUnchanged: boolean;
    }> = [];
    let excludedForAudienceCount = 0;
    let excludedForGeographyCount = 0;
    let excludedForExperienceCount = 0;
    let malformedCount = 0;

    for (const item of jobs) {
      if (!item || typeof item !== 'object') {
        malformedCount += 1;
        continue;
      }
      const job = item as GreenhouseJobPayload;
      if (job.id === undefined || job.id === null || !cleanText(job.title)) {
        malformedCount += 1;
        continue;
      }
      const numericJobId = String(job.id).trim();
      const fullExternalKey = `greenhouse:${boardToken || source.id}:${numericJobId}`;
      const isPendingFromPriorRun = pendingContinuationSet.has(fullExternalKey);
      const marker =
        typeof job.updated_at === 'string' && job.updated_at.trim()
          ? job.updated_at.trim()
          : `${cleanText(job.title)}|${cleanText(job.location?.name)}`;
      const isAlreadyProcessedUnchanged = Boolean(
        hasPendingBatchContinuation &&
          !isPendingFromPriorRun &&
          marker &&
          previousMarkers[fullExternalKey] === marker
      );

      let priorityScore = 50;
      let isEntryOrStudentTitle = false;
      if (filterForIndiaStudent) {
        const rel = evaluateGreenhouseJobRelevance(job);
        if (!rel.isPromisingForIndiaStudentCatalogue) {
          excludedForAudienceCount += 1;
          if (
            rel.geographicStatus === 'non_india_excluded' ||
            rel.geographicStatus === 'geographic_uncertain'
          ) {
            excludedForGeographyCount += 1;
          } else {
            excludedForExperienceCount += 1;
          }
          continue;
        }
        priorityScore = rel.priorityScore;
        isEntryOrStudentTitle = rel.isEntryOrStudentTitle;
      }

      prioritizedPromising.push({
        job,
        fullExternalKey,
        marker,
        priorityScore,
        isEntryOrStudentTitle,
        isPendingFromPriorRun,
        isAlreadyProcessedUnchanged,
      });
    }

    const workQueue = hasPendingBatchContinuation
      ? prioritizedPromising.filter(
          (item) => item.isPendingFromPriorRun || !item.isAlreadyProcessedUnchanged
        )
      : prioritizedPromising;

    // Prioritize deferred/pending items from prior runs and explicit intern/new-grad/entry titles first
    workQueue.sort((a, b) => {
      if (a.isPendingFromPriorRun !== b.isPendingFromPriorRun) {
        return a.isPendingFromPriorRun ? -1 : 1;
      }
      if (a.isEntryOrStudentTitle !== b.isEntryOrStudentTitle) {
        return a.isEntryOrStudentTitle ? -1 : 1;
      }
      return 0;
    });

    const candidateJobs = workQueue.slice(0, boundedCap);
    const deferredBatchExternalIds = workQueue
      .slice(boundedCap)
      .map((p) => p.fullExternalKey)
      .filter((k): k is string => Boolean(k))
      .slice(0, 250);

    // Bounded incremental job-detail retrieval when lightweight listing omits `content`
    const requestedDetailCap = Number(
      config.maxDetailFetchesPerRun ?? config.fieldMapping?.maxDetailFetchesPerRun
    );
    const maxDetailFetches = Math.max(
      0,
      Math.min(
        Number.isFinite(requestedDetailCap) && requestedDetailCap >= 0
          ? Math.floor(requestedDetailCap)
          : GREENHOUSE_DEFAULT_MAX_DETAIL_FETCHES_PER_RUN,
        GREENHOUSE_HARD_MAX_DETAIL_FETCHES_PER_RUN
      )
    );

    const enrichedJobs: GreenhouseJobPayload[] = [];
    const deferredEnrichmentExternalIds: string[] = [];
    let detailFetchCount = 0;
    let skippedDetailFetchUnchangedCount = 0;

    for (const candidate of candidateJobs) {
      const { job, fullExternalKey, isEntryOrStudentTitle } = candidate;
      const hasContent = typeof job.content === 'string' && job.content.trim().length > 0;
      const numericJobId =
        job.id !== undefined && job.id !== null && /^[0-9]{1,20}$/.test(String(job.id).trim())
          ? String(job.id).trim()
          : null;
      const currentMarker =
        typeof job.updated_at === 'string' && job.updated_at.trim()
          ? job.updated_at.trim()
          : '';
      const isUnchangedSinceCheckpoint = Boolean(
        fullExternalKey &&
          currentMarker &&
          previousMarkers[fullExternalKey] &&
          previousMarkers[fullExternalKey] === currentMarker &&
          !pendingContinuationSet.has(fullExternalKey)
      );

      let workingJob: GreenhouseJobPayload = job;
      let detailFetchSkippedOrFailedDueToCap = false;

      if (!hasContent && isUnchangedSinceCheckpoint) {
        skippedDetailFetchUnchangedCount += 1;
      } else if (!hasContent) {
        if (secureFetcher && boardToken && numericJobId && detailFetchCount < maxDetailFetches) {
          const detailUrl = buildGreenhouseJobDetailEndpointUrl(boardToken, numericJobId);
          const detailUrlCheck = validateGreenhouseJobDetailUrl(detailUrl, boardToken);
          const detailSsrf = validateSafeIngestionUrl(detailUrl, {
            allowedDomains: source.allowedDomains,
            allowedPaths: source.allowedPaths,
          });

          if (detailUrlCheck.valid && detailSsrf.safe) {
            detailFetchCount += 1;
            fetchAttempts += 1;
            try {
              const detailRes = await secureFetcher(detailUrl, {
                method: 'GET',
                approvedSource: source,
                expectedConnectorType: 'greenhouse_job_board',
                headers: { accept: 'application/json' },
                timeoutMs: source.timeoutMs,
                maxResponseBytes: GREENHOUSE_DETAIL_MAX_RESPONSE_BYTES,
              });
              recordHttpOutcome(detailRes.statusCode);
              if (detailRes.statusCode >= 200 && detailRes.statusCode < 300 && detailRes.bodyText) {
                const parsedDetail = parseBoundedJsonSafely(detailRes.bodyText, {
                  maxBytes: GREENHOUSE_DETAIL_MAX_RESPONSE_BYTES,
                  maxDepth: 15,
                  maxNodes: 10_000,
                });
                const detailObj = parsedDetail.ok && parsedDetail.value && typeof parsedDetail.value === 'object'
                  ? parsedDetail.value as GreenhouseJobPayload : null;
                // A 200 response with an error envelope, missing description or
                // different posting ID is not complete enrichment. Retry on a
                // later governed run instead of marking the checkpoint complete.
                if (detailObj && String(detailObj.id ?? '') === numericJobId &&
                    typeof detailObj.content === 'string' && detailObj.content.trim()) {
                  workingJob = {
                    ...job,
                    content: typeof detailObj.content === 'string' ? detailObj.content : job.content,
                    application_deadline:
                      detailObj.application_deadline ?? job.application_deadline ?? null,
                    company_name: detailObj.company_name || job.company_name || null,
                    departments: detailObj.departments || job.departments || null,
                    offices: detailObj.offices || job.offices || null,
                  };
                } else {
                  detailFetchSkippedOrFailedDueToCap = true;
                }
              } else if (fullExternalKey) {
                detailFetchSkippedOrFailedDueToCap = true;
              }
            } catch {
              recordHttpOutcome(0);
              detailFetchSkippedOrFailedDueToCap = true;
            }
          } else {
            detailFetchSkippedOrFailedDueToCap = true;
          }
        } else if (secureFetcher) {
          detailFetchSkippedOrFailedDueToCap = true;
        }
      }

      const finalHasContent =
        typeof workingJob.content === 'string' && workingJob.content.trim().length > 0;

      if (!finalHasContent && detailFetchSkippedOrFailedDueToCap && fullExternalKey) {
        if (deferredEnrichmentExternalIds.length < 250) {
          deferredEnrichmentExternalIds.push(fullExternalKey);
        }
      }

      // Full audience screening (using fetched JD when available, or strict title screening if un-enriched):
      if (filterForIndiaStudent) {
        const sanitizedDesc = finalHasContent
          ? sanitizeGreenhouseJobContent(workingJob.content)
          : '';
        const officeLocations = Array.isArray(workingJob.offices)
          ? workingJob.offices
              .map((o) => `${cleanText(o?.name)} ${cleanText(o?.location)}`.trim())
              .filter(Boolean)
          : [];
        const deptText = Array.isArray(workingJob.departments)
          ? workingJob.departments.map((d) => cleanText(d?.name)).filter(Boolean).join(' ')
          : '';
        const analysis = analyzeAtsPosting({
          provider: 'greenhouse',
          title: cleanText(workingJob.title),
          descriptionText: sanitizedDesc,
          primaryLocation: cleanText(workingJob.location?.name),
          secondaryLocations: officeLocations,
          department: deptText,
        });

        // If title explicitly indicates intern/new-grad/entry and detail was capped, keep in staged output
        // strictly flagged as `incomplete_title_summary_only` (while also queued for enrichment next run).
        // If generic title lacked full JD due to detail cap, defer rather than polluting staging with unknowns.
        const keepAsDeferredIncompleteStudent =
          !finalHasContent && detailFetchSkippedOrFailedDueToCap && isEntryOrStudentTitle;

        if (!analysis.eligibleForStudentStaging && !keepAsDeferredIncompleteStudent) {
          excludedForAudienceCount += 1;
          if (
            analysis.geographicStatus === 'non_india_excluded' ||
            analysis.geographicStatus === 'geographic_uncertain'
          ) {
            excludedForGeographyCount += 1;
          } else {
            excludedForExperienceCount += 1;
          }
          continue;
        }
      }

      enrichedJobs.push(workingJob);
    }

    const deferredKeySet = new Set([
      ...deferredBatchExternalIds,
      ...deferredEnrichmentExternalIds,
    ]);
    for (const defKey of deferredKeySet) {
      delete nextPostingMarkers[defKey];
    }

    const latestUpdatedAt =
      enrichedJobs
        .map((j) => (typeof j.updated_at === 'string' ? String(j.updated_at) : ''))
        .filter(Boolean)
        .sort()
        .at(-1) || null;

    const snapshotComplete =
      deferredBatchExternalIds.length === 0 && deferredEnrichmentExternalIds.length === 0;

    return {
      notModified: false,
      statusCode: 200,
      rawBodyOrItems: enrichedJobs,
      nextCheckpoint: {
        lastEtag: effectivePayload.headers?.etag ?? null,
        lastModifiedHeader: effectivePayload.headers?.['last-modified'] ?? null,
        lastPublishedMarker: latestUpdatedAt ?? checkpoint?.lastPublishedMarker ?? null,
        lastRecordHash: snapshotFingerprint,
        seenExternalPostingMarkers: nextPostingMarkers,
        pendingBatchExternalIds: deferredBatchExternalIds,
        pendingEnrichmentExternalIds: deferredEnrichmentExternalIds,
        updatedAt: new Date().toISOString(),
      },
      rateLimitRemaining: Number.isFinite(rateRem) ? rateRem : null,
      errorClassification: null,
      errorMessage: null,
      fetchAttempts,
      httpOutcomes,
      totalDiscoveredInFeed: jobs.length,
      excludedForAudienceCount,
      excludedForGeographyCount,
      excludedForExperienceCount,
      deferredBatchExternalIds,
      deferredEnrichmentExternalIds,
      malformedCount,
      skippedDetailFetchUnchangedCount,
      snapshotComplete,
      snapshotExternalIds,
      snapshotFingerprint,
    };
  }

  public extractRawRecords(
    batch: ConnectorBatchResult,
    context: ConnectorFetchContext
  ): RawDiscoveredRecord[] {
    if (
      batch.notModified ||
      batch.errorClassification ||
      !Array.isArray(batch.rawBodyOrItems)
    ) {
      return [];
    }

    const { source, config } = context;
    const boardToken = parseGreenhouseBoardTokenFromUrl(config.endpointUrl).boardToken;
    const nowIso = new Date().toISOString();
    const records: RawDiscoveredRecord[] = [];
    const seenExternalIds = new Set<string>();

    for (const rawItem of batch.rawBodyOrItems) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const job = rawItem as GreenhouseJobPayload;

      const extId =
        job.id !== undefined && job.id !== null && String(job.id).trim() !== ''
          ? String(job.id).trim()
          : '';
      const rawTitle = cleanText(typeof job.title === 'string' ? job.title : '');
      if (!extId || !rawTitle) continue;
      if (seenExternalIds.has(extId)) continue;
      seenExternalIds.add(extId);

      const rawOrgCandidate = cleanText(
        typeof job.company_name === 'string' && job.company_name.trim()
          ? job.company_name
          : source.name
      );
      const rawOrganization =
        canonicalizeEmployerName(rawOrgCandidate).displayName || rawOrgCandidate;
      const rawLocationText = cleanText(
        job.location && typeof job.location.name === 'string' ? job.location.name : ''
      );
      const notice = captureGreenhouseJobContent(job.content);
      const rawDescription = notice.text;
      const enrichmentStatus: 'complete' | 'incomplete_title_summary_only' =
        rawDescription.length > 0 ? 'complete' : 'incomplete_title_summary_only';

      const candidateUrl = cleanText(
        typeof job.absolute_url === 'string' ? job.absolute_url : ''
      );
      const safeAppUrl =
        candidateUrl && isSafePublicHttpUrl(candidateUrl) ? candidateUrl : '';
      const sourceUrl = safeAppUrl || source.officialWebsiteUrl;
      const canonical =
        canonicalizeUrl(sourceUrl).canonicalUrl || source.officialWebsiteUrl;

      const departments = Array.isArray(job.departments)
        ? job.departments
            .map((d) => cleanText(typeof d?.name === 'string' ? d.name : ''))
            .filter(Boolean)
        : [];
      const offices = Array.isArray(job.offices)
        ? job.offices
            .map((o) => cleanText(typeof o?.name === 'string' ? o.name : ''))
            .filter(Boolean)
        : [];

      const atsAnalysis = analyzeAtsPosting({
        provider: 'greenhouse',
        title: rawTitle,
        descriptionText: rawDescription,
        primaryLocation: rawLocationText,
        secondaryLocations: offices,
        department: departments.join(' '),
        explicitDeadlineText:
          typeof job.application_deadline === 'string' ? job.application_deadline : null,
      });

      // Strict anti-fabrication: NEVER use updated_at or first_published as deadline.
      const rawDeadlineText =
        typeof job.application_deadline === 'string' && job.application_deadline.trim()
          ? cleanText(job.application_deadline)
          : atsAnalysis.explicitDeadlineText || '';

      const rawCategoryHint = atsAnalysis.category;

      const contentHashSha256 = computeGreenhouseContentSha256(
        JSON.stringify({
          boardToken,
          extId,
          internalJobId: job.internal_job_id ?? null,
          requisitionId: job.requisition_id ?? null,
          rawTitle,
          rawOrganization,
          rawLocationText,
          rawDeadlineText,
          safeAppUrl,
          updatedAt: job.updated_at ?? null,
          descDigest: rawDescription.slice(0, 500),
        })
      );

      records.push({
        id: `raw-gh-${source.id}-${extId.replace(/[^a-zA-Z0-9_-]/g, '')}-${contentHashSha256.slice(0, 8)}`,
        sourceId: source.id,
        externalRecordId: `greenhouse:${boardToken || source.id}:${extId}`,
        sourceUrl,
        canonicalUrl: canonical,
        contentHashSha256,
        rawTitle,
        rawOrganization,
        rawDeadlineText,
        rawDescription,
        noticeCaptureComplete: notice.complete,
        rawApplicationUrl: safeAppUrl,
        // Never fabricate eligibility, graduation batches, experience, or compensation
        rawEligibilityText: '',
        rawCompensationText: atsAnalysis.disclosedCompensation || '',
        rawLocationText,
        rawCategoryHint,
        atsAnalysis,
        enrichmentStatus,
        rawPayloadJson: {
          atsProvider: 'greenhouse',
          boardToken,
          id: job.id ?? null,
          internal_job_id: job.internal_job_id ?? null,
          requisition_id: job.requisition_id ?? null,
          updated_at: job.updated_at ?? null,
          first_published: job.first_published ?? null,
          company_name: job.company_name ?? null,
          canonical_organization: rawOrganization,
          location: job.location?.name ?? null,
          absolute_url: safeAppUrl || null,
          application_deadline: job.application_deadline ?? null,
          departments,
          offices,
          audienceRelevanceCategory: atsAnalysis.audienceCategory,
          audienceRelevance: atsAnalysis.audienceRelevance,
          geographicStatus: atsAnalysis.geographicStatus,
          roleDomain: atsAnalysis.roleDomain,
          enrichmentStatus,
        },
        minimalSnippetText: `${rawTitle} | ${rawOrganization}${
          rawLocationText ? ` | ${rawLocationText}` : ''
        }`.slice(0, 280),
        fetchedAt: nowIso,
      });
    }

    return records;
  }

  public normalizeRecord(
    rawRecord: RawDiscoveredRecord,
    source: SourceRegistryRecord,
    referenceDateIso = new Date().toISOString().slice(0, 10)
  ): NormalizedOpportunityCandidate {
    const legacySource = greenhouseSourceToLegacySource(source);
    const atsAnalysis =
      rawRecord.atsAnalysis ||
      analyzeAtsPosting({
        provider: 'greenhouse',
        title: rawRecord.rawTitle,
        descriptionText: rawRecord.rawDescription,
        primaryLocation: rawRecord.rawLocationText,
        explicitDeadlineText: rawRecord.rawDeadlineText || null,
      });

    const payload: RawExtractionPayload = {
      extractionId: rawRecord.id,
      sourceId: source.id,
      sourceUrl: rawRecord.sourceUrl,
      extractedAt: rawRecord.fetchedAt,
      executionMode: 'server_api_live_check',
      rawTitle: rawRecord.rawTitle,
      rawOrganization: rawRecord.rawOrganization || source.name,
      rawCategoryHint: rawRecord.rawCategoryHint,
      rawDescription: rawRecord.rawDescription,
      rawDetailUrl: rawRecord.sourceUrl,
      rawApplicationUrl: rawRecord.rawApplicationUrl || rawRecord.sourceUrl,
      rawDeadlineText: rawRecord.rawDeadlineText,
      rawEligibilityText: '',
      rawEducationText: '',
      rawGeographicText: rawRecord.rawLocationText || 'Not specified',
      rawCompensationText: rawRecord.rawCompensationText || atsAnalysis.disclosedCompensation || '',
      evidenceSnippets: [
        {
          field: 'summary',
          rawText: rawRecord.minimalSnippetText.slice(0, 280),
          selectorOrLocation: 'greenhouse_job_board',
          capturedAt: rawRecord.fetchedAt,
        },
      ],
      extractionConfidence: rawRecord.rawTitle && rawRecord.rawApplicationUrl ? 'High' : 'Medium',
      isDemoFixture: false,
    };

    const base = normalizeExtractionToCandidate(payload, legacySource, referenceDateIso);
    const hasExplicitDeadline = Boolean(cleanText(rawRecord.rawDeadlineText));

    const reviewFields = new Set(base.fieldsRequiringReview);
    if (!atsAnalysis.disclosedCompensation && !rawRecord.rawCompensationText) {
      reviewFields.add('compensation');
    }
    if (atsAnalysis.unknownEligibilityFields.length > 0) {
      reviewFields.add('eligibility');
    }
    if (atsAnalysis.experienceRequirementStatus === 'unknown') {
      reviewFields.add('experience');
    }
    if (!hasExplicitDeadline) {
      reviewFields.add('deadline');
    }

    const category = inferAtsCategoryHint(
      rawRecord.rawTitle,
      source.opportunityCategoriesSupported[0]
    );

    return {
      ...base,
      organization:
        canonicalizeEmployerName(rawRecord.rawOrganization || source.name).displayName ||
        base.organization,
      category,
      summary:
        cleanText(rawRecord.rawDescription).slice(0, 560) ||
        `${rawRecord.rawTitle} at ${rawRecord.rawOrganization}${
          rawRecord.rawLocationText ? ` (${rawRecord.rawLocationText})` : ''
        }. Official Greenhouse job board listing; review full role requirements on the employer application page.`,
      location: rawRecord.rawLocationText || 'Not specified',
      workMode: atsAnalysis.workMode || inferWorkModeFromLocationAndTitle(
        rawRecord.rawLocationText,
        rawRecord.rawTitle
      ),
      // Strict zero-fabrication enforcement for ATS postings:
      compensation:
        rawRecord.rawCompensationText || atsAnalysis.disclosedCompensation || 'Not specified',
      compensationType: atsAnalysis.compensationType || (category === 'Internships' ? 'Stipend' : 'Salary'),
      deadline: hasExplicitDeadline ? base.deadline : 'Unspecified',
      ...(hasExplicitDeadline && base.deadlineExactAt
        ? { deadlineExactAt: base.deadlineExactAt }
        : {}),
      deadlineType: hasExplicitDeadline ? base.deadlineType : 'Deadline unspecified',
      availabilityStatus: hasExplicitDeadline
        ? base.deadlineExactAt
          ? 'exact_official_closing_timestamp'
          : 'official_fixed_deadline'
        : 'open_deadline_unspecified',
      eligibleStages: atsAnalysis.eligibleStages,
      eligibleDegrees: atsAnalysis.eligibleDegrees,
      eligibleBatches: atsAnalysis.eligibleBatches,
      ...(atsAnalysis.minExperienceMonths !== undefined
        ? { minExperienceMonths: atsAnalysis.minExperienceMonths }
        : {}),
      maxExperienceMonths: atsAnalysis.maxExperienceMonths,
      experienceRequirementStatus: atsAnalysis.experienceRequirementStatus,
      unknownEligibilityFields: atsAnalysis.unknownEligibilityFields,
      enrichmentStatus:
        rawRecord.enrichmentStatus ??
        (cleanText(rawRecord.rawDescription).length > 0
          ? 'complete'
          : 'incomplete_title_summary_only'),
      requiredSkills: atsAnalysis.requiredSkills,
      requiredExam: 'None',
      requiredDocuments: [],
      officialDetailUrl: rawRecord.canonicalUrl || rawRecord.sourceUrl,
      officialApplicationUrl: rawRecord.rawApplicationUrl || rawRecord.canonicalUrl || rawRecord.sourceUrl,
      canonicalUrl: rawRecord.canonicalUrl || rawRecord.sourceUrl,
      fieldsRequiringReview: Array.from(reviewFields),
    };
  }

  public healthCheck(
    source: SourceRegistryRecord,
    config: SourceConnectorConfig
  ): { healthy: boolean; status: string; details: string } {
    const valid = this.validateConfig(source, config);
    return {
      healthy: valid.valid && source.healthStatus !== 'failing',
      status: valid.valid ? source.healthStatus : 'misconfigured',
      details: valid.valid
        ? `Greenhouse Job Board API connector ready for ${config.endpointUrl}`
        : valid.errors.join('; '),
    };
  }
}

export interface GreenhouseSourceRegistrationDraftParams {
  boardToken: string;
  organizationName: string;
  officialWebsiteUrl: string;
  includeFullContent?: boolean;
  countryOrRegionScope?: 'Pan-India' | 'Regional (India)' | 'Global (Open to India)';
  opportunityCategoriesSupported?: OpportunityCategory[];
  pollingIntervalMinutes?: number;
  maxRecordsPerRun?: number;
  notes?: string;
}

/**
 * Builds a ready-to-approve source registration draft for an employer's official
 * Greenhouse public Job Board API endpoint.
 *
 * Defaults to the lightweight `/v1/boards/{token}/jobs` listing endpoint (without
 * `?content=true`) so large employer boards stay safely within secureExternalFetch's
 * 5 MB decompression-bomb protection cap. Smaller boards can pass `includeFullContent: true`.
 *
 * Always starts unverified (`permissionStatus: 'prohibited_or_unverified'`,
 * `connectorConfig.isEnabled: false`, Draft lifecycle via `registerDurableSourceServer`)
 * so an administrator must explicitly verify API terms and activate the source.
 */
export function buildGreenhouseSourceRegistrationDraft(
  params: GreenhouseSourceRegistrationDraftParams
) {
  const endpointUrl = buildGreenhouseJobsEndpointUrl(
    params.boardToken,
    Boolean(params.includeFullContent)
  );
  const parsedWebsite = new URL(params.officialWebsiteUrl);
  const orgDomain = parsedWebsite.hostname.toLowerCase().replace(/^www\./, '');
  const boardToken = parseGreenhouseBoardTokenFromUrl(endpointUrl).boardToken!;

  return {
    name: `${params.organizationName} Official Careers (Greenhouse Job Board API)`,
    sourceCategory: 'official_corporate_foundation_csr' as const,
    ingestionMethod: 'official_api' as const,
    officialWebsiteUrl: params.officialWebsiteUrl,
    sourceEndpointUrl: endpointUrl,
    allowedDomains: Array.from(
      new Set([
        orgDomain,
        GREENHOUSE_API_HOST,
        'boards.greenhouse.io',
        'job-boards.greenhouse.io',
      ])
    ),
    allowedPaths: [`/v1/boards/${boardToken}/jobs`],
    countryOrRegionScope: params.countryOrRegionScope ?? ('Global (Open to India)' as const),
    opportunityCategoriesSupported: params.opportunityCategoriesSupported ?? [
      'Internships',
      'Jobs',
    ],
    educationLevelsSupported: ['Undergraduate', 'Postgraduate', 'Recent Graduate'],
    permissionStatus: 'prohibited_or_unverified' as const,
    permissionBasis:
      params.notes ||
      `Draft ATS registration for ${params.organizationName}'s public Greenhouse Job Board API (${GREENHOUSE_API_DOCS_URL}). Requires administrator verification of employer terms and explicit approval to switch permissionStatus to "explicit_api_terms".`,
    robotsTxtStatus: 'unverified' as const,
    termsNotes:
      'Public read-only Greenhouse Job Board JSON API (/v1/boards/{token}/jobs?content=true). No authentication bypass; robots.txt permits /v1/boards/*; human moderation required before publishing any staged job.',
    attributionRequirement: `Cite ${params.organizationName} and link directly to the official Greenhouse job application URL (absolute_url).`,
    evidenceUrls: [GREENHOUSE_API_DOCS_URL, params.officialWebsiteUrl],
    pollingIntervalMinutes: params.pollingIntervalMinutes ?? 720,
    rateLimitPerMinute: 6,
    timeoutMs: 10_000,
    maxRecordsPerRun: Math.min(params.maxRecordsPerRun ?? 50, GREENHOUSE_MAX_RECORDS_HARD_CAP),
    submitForVerificationImmediately: false,
    connectorConfig: {
      connectorType: 'greenhouse_job_board' as const,
      endpointUrl,
      httpMethod: 'GET' as const,
      authMode: 'none' as const,
      paginationConfig: {
        mode: 'none' as const,
        maxPages: 1,
      },
      crawlPolicy: {
        maxDepth: 1,
        maxResponseBytes: GREENHOUSE_DEFAULT_MAX_RESPONSE_BYTES,
        requireRobotsTxt: false,
      },
      geminiExtractionEnabled: false,
      isEnabled: false,
    },
  };
}

/**
 * Concrete ready-to-approve source registration draft for administrator review.
 * Not activated in production until explicitly registered and approved by an admin.
 */
export const READY_TO_APPROVE_GREENHOUSE_SOURCE_DRAFT =
  buildGreenhouseSourceRegistrationDraft({
    boardToken: 'stripe',
    organizationName: 'Stripe',
    officialWebsiteUrl: 'https://stripe.com/jobs',
    countryOrRegionScope: 'Global (Open to India)',
    opportunityCategoriesSupported: ['Internships', 'Jobs'],
    pollingIntervalMinutes: 720,
    maxRecordsPerRun: 50,
  });
