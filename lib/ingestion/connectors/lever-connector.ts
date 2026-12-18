/**
 * EligibleIQ — Official Lever Public Postings API Connector (C02.03B)
 *
 * Strictly governed, zero-fabrication ATS connector against Lever's documented
 * public Postings JSON API:
 *   GET https://api.lever.co/v0/postings/{site}?mode=json
 *   Docs: https://github.com/lever/postings-api
 *
 * Guarantees:
 * - Only permits HTTPS endpoints on `api.lever.co` matching `/v0/postings/{site}`.
 * - Executes all outbound requests strictly via `secureExternalFetch` (SSRF/DNS-pinned).
 * - Requires approved, verified, Active/Degraded source with `explicit_api_terms` or `partner_agreement`.
 * - Supports conditional HTTP (`If-None-Match` / `If-Modified-Since`), bounded response parsing,
 *   full description + structured `lists` sanitization (zero script execution), and `Retry-After`.
 * - Evaluates both title AND full description via `analyzeAtsPosting` so experienced-only roles
 *   (including Associate/Junior roles requiring 3+ years) and non-India/bare-remote listings are
 *   never misclassified as Indian fresher opportunities.
 * - Preserves `createdAt` strictly as provenance metadata — NEVER as an application deadline.
 * - Never classifies omitted deadlines as "Rolling applications".
 */

import {
  SourceRegistryRecord,
  validateApprovedSourceForFetch,
} from '@/lib/ingestion/source-registry';
import {
  parseBoundedJsonSafely,
  validateSafeIngestionUrl,
} from '@/lib/ingestion/connectors/ssrf-and-robots-guard';
import {
  canonicalizeEmployerName,
  canonicalizeUrl,
  cleanText,
  normalizeExtractionToCandidate,
} from '@/lib/ingestion/normalization';
import { isSafePublicHttpUrl } from '@/lib/catalogue/records';
import {
  analyzeAtsPosting,
  ATS_NOTICE_CAPTURE_MAX_CHARS,
  captureAtsNoticePlain,
  captureAtsNoticeHtml,
  type AtsNoticeCapture,
  sanitizeAtsHtmlToPlainText,
  type AtsPostingAnalysisResult,
} from '@/lib/ingestion/ats-eligibility-and-relevance';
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

export const LEVER_API_HOST = 'api.lever.co';
export const LEVER_API_DOCS_URL = 'https://github.com/lever/postings-api';
export const LEVER_MAX_RECORDS_HARD_CAP = 100;
export const LEVER_DEFAULT_MAX_RESPONSE_BYTES = 4 * 1024 * 1024; // 4 MB bounded JSON cap

const LEVER_SITE_PATH_RE = /^\/v0\/postings\/([a-z0-9][a-z0-9._-]{0,80})\/?$/i;

export interface LeverPostingListSection {
  text?: string | null;
  content?: string | null;
}

export interface LeverSalaryRange {
  min?: number | null;
  max?: number | null;
  currency?: string | null;
  interval?: string | null;
}

export interface LeverPostingPayload {
  id?: string | null;
  text?: string | null;
  hostedUrl?: string | null;
  applyUrl?: string | null;
  createdAt?: number | null;
  country?: string | null;
  workplaceType?: string | null;
  categories?: {
    commitment?: string | null;
    department?: string | null;
    location?: string | null;
    team?: string | null;
    allLocations?: string[] | null;
  } | null;
  opening?: string | null;
  openingPlain?: string | null;
  description?: string | null;
  descriptionPlain?: string | null;
  descriptionBody?: string | null;
  descriptionBodyPlain?: string | null;
  additional?: string | null;
  additionalPlain?: string | null;
  lists?: LeverPostingListSection[] | null;
  salaryRange?: LeverSalaryRange | null;
  salaryDescription?: string | null;
  salaryDescriptionPlain?: string | null;
}

function computeLeverContentSha256(input: string): string {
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

function parseRetryAfterSeconds(headerValue: string | undefined): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    return Math.min(3600, Math.max(1, Number(trimmed)));
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    const deltaSec = Math.ceil((dateMs - Date.now()) / 1000);
    return deltaSec > 0 ? Math.min(3600, deltaSec) : null;
  }
  return null;
}

export function parseLeverSiteFromUrl(endpointUrl: string): {
  valid: boolean;
  siteId: string | null;
  reason?: string;
} {
  try {
    const parsed = new URL(endpointUrl);
    if (parsed.protocol !== 'https:') {
      return { valid: false, siteId: null, reason: 'Lever Postings API endpoints must use HTTPS.' };
    }
    if (parsed.hostname.toLowerCase() !== LEVER_API_HOST) {
      return {
        valid: false,
        siteId: null,
        reason: `Lever connector only permits host "${LEVER_API_HOST}" (got "${parsed.hostname}").`,
      };
    }
    const match = parsed.pathname.match(LEVER_SITE_PATH_RE);
    if (!match) {
      return {
        valid: false,
        siteId: null,
        reason: `Endpoint path "${parsed.pathname}" must match /v0/postings/{site}.`,
      };
    }
    return { valid: true, siteId: match[1].toLowerCase() };
  } catch {
    return { valid: false, siteId: null, reason: 'Invalid Lever Postings API URL.' };
  }
}

export function buildLeverPostingsEndpointUrl(siteId: string): string {
  const cleaned = String(siteId || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');
  if (!cleaned) {
    throw new Error('Lever site identifier must be a non-empty alphanumeric string.');
  }
  return `https://${LEVER_API_HOST}/v0/postings/${encodeURIComponent(cleaned)}?mode=json`;
}

function extractLeverEmployerName(source: SourceRegistryRecord): string {
  return canonicalizeEmployerName(source.name).displayName || source.name;
}

function captureLeverDescription(posting: LeverPostingPayload): AtsNoticeCapture {
  const sections: string[] = [];
  let complete = true;
  const add = (part: AtsNoticeCapture) => {
    complete = complete && part.complete;
    if (part.text) sections.push(part.text);
  };
  const preferPlain = (plain: string | null | undefined, html: string | null | undefined) =>
    cleanText(plain || '') ? captureAtsNoticePlain(plain) : captureAtsNoticeHtml(html);
  const opening = preferPlain(posting.openingPlain, posting.opening);
  add(opening);
  const body = preferPlain(cleanText(posting.descriptionBodyPlain || '') || posting.descriptionPlain,
    posting.descriptionBody || posting.description);
  if (body.text !== opening.text) add(body);
  else complete = complete && body.complete;

  if (Array.isArray(posting.lists)) {
    if (posting.lists.length > 100) complete = false;
    for (const section of posting.lists.slice(0, 100)) {
      const heading = captureAtsNoticePlain(section?.text);
      const content = captureAtsNoticeHtml(section?.content);
      add({ text: [heading.text, content.text].filter(Boolean).join(': '),
        complete: heading.complete && content.complete });
    }
  }
  add(preferPlain(posting.additionalPlain, posting.additional));
  const text = cleanText(sections.join(' '));
  return { text: text.slice(0, ATS_NOTICE_CAPTURE_MAX_CHARS),
    complete: complete && Boolean(text) && text.length <= ATS_NOTICE_CAPTURE_MAX_CHARS };
}

export function composeLeverDescriptionText(posting: LeverPostingPayload): string {
  return captureLeverDescription(posting).text;
}

export function formatLeverDisclosedSalary(posting: LeverPostingPayload): string | null {
  const range = posting.salaryRange;
  if (range && (typeof range.min === 'number' || typeof range.max === 'number')) {
    const currency = cleanText(range.currency || '');
    const interval = cleanText(range.interval || '');
    const hasMin = typeof range.min === 'number' && Number.isFinite(range.min) && range.min > 0;
    const hasMax = typeof range.max === 'number' && Number.isFinite(range.max) && range.max > 0;
    if (hasMin && hasMax) {
      return cleanText(
        `${currency ? `${currency} ` : ''}${range.min!.toLocaleString('en-US')} - ${range.max!.toLocaleString('en-US')}${interval ? ` (${interval})` : ''}`
      ).slice(0, 95);
    }
    if (hasMin) {
      return cleanText(
        `${currency ? `${currency} ` : ''}${range.min!.toLocaleString('en-US')}+${interval ? ` (${interval})` : ''}`
      ).slice(0, 95);
    }
    if (hasMax) {
      return cleanText(
        `Up to ${currency ? `${currency} ` : ''}${range.max!.toLocaleString('en-US')}${interval ? ` (${interval})` : ''}`
      ).slice(0, 95);
    }
  }
  const desc =
    cleanText(posting.salaryDescriptionPlain || '') ||
    sanitizeAtsHtmlToPlainText(posting.salaryDescription, 200);
  return desc && desc.length >= 4 ? desc.slice(0, 95) : null;
}

function leverSourceToLegacySource(source: SourceRegistryRecord): RegisteredSource {
  return {
    id: source.id,
    name: source.name,
    organization: extractLeverEmployerName(source),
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
    extractionCapabilities: ['Title', 'Location', 'Description', 'Lists', 'Application URL'],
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

export class LeverJobBoardConnector implements SourceConnector {
  public readonly connectorType: ConnectorType = 'lever_job_board';

  public validateConfig(
    source: SourceRegistryRecord,
    config: SourceConnectorConfig
  ): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    const siteCheck = parseLeverSiteFromUrl(config.endpointUrl);
    if (!siteCheck.valid) {
      errors.push(siteCheck.reason || 'Invalid Lever Postings API URL.');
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
        reason: `LeverJobBoardConnector requires permissionStatus="explicit_api_terms" or "partner_agreement" (got "${source.permissionStatus}").`,
      };
    }
    const governance = validateApprovedSourceForFetch(source, config.endpointUrl, {
      expectedConnectorType: 'lever_job_board',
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
      reason: 'Permitted under documented Lever public Postings API terms.',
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
        snapshotComplete: false,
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
        snapshotComplete: false,
      };
    }

    const targeted = context.targetExternalRecordIds !== undefined;
    const targetKeys = Array.from(new Set(context.targetExternalRecordIds || []));
    const targetBoard = parseLeverSiteFromUrl(config.endpointUrl).siteId;
    const targetPrefix = `lever:${targetBoard}:`;
    const targetCap = Math.min(3, source.maxRecordsPerRun, config.maxRecordsPerRun ?? source.maxRecordsPerRun, LEVER_MAX_RECORDS_HARD_CAP);
    if (targeted && (!targetBoard || targetKeys.length < 1 || targetKeys.length > targetCap ||
        targetKeys.some((key) => !key.startsWith(targetPrefix) || !/^[a-zA-Z0-9_-]{1,128}$/.test(key.slice(targetPrefix.length))))) {
      return {
        notModified: false, statusCode: 400, rawBodyOrItems: null, nextCheckpoint: {},
        rateLimitRemaining: null, errorClassification: 'validation_error',
        errorMessage: 'Targeted enrichment requires 1-3 exact posting IDs from this approved Lever board.',
        fetchAttempts: 0, snapshotComplete: false,
      };
    }

    let effectivePayload = injectedPayload;
    let fetchAttempts = 0;
    const httpOutcomes: Record<string, number> = {};

    if (!effectivePayload && secureFetcher) {
      fetchAttempts += 1;
      try {
        const reqHeaders: Record<string, string> = { accept: 'application/json' };
        const hasPendingContinuation = Boolean(
          checkpoint?.pendingBatchExternalIds && checkpoint.pendingBatchExternalIds.length > 0
        );
        if (!targeted && !hasPendingContinuation && checkpoint?.lastEtag) {
          reqHeaders['if-none-match'] = checkpoint.lastEtag;
        }
        if (!targeted && !hasPendingContinuation && checkpoint?.lastModifiedHeader) {
          reqHeaders['if-modified-since'] = checkpoint.lastModifiedHeader;
        }

        const liveRes = await secureFetcher(config.endpointUrl, {
          method: 'GET',
          approvedSource: source,
          expectedConnectorType: 'lever_job_board',
          headers: reqHeaders,
          timeoutMs: source.timeoutMs,
          maxResponseBytes: config.crawlPolicy?.maxResponseBytes ?? LEVER_DEFAULT_MAX_RESPONSE_BYTES,
        });
        if (targeted && (liveRes.accessRestrictionDetected ||
            (liveRes.finalUrl && (new URL(liveRes.finalUrl).origin !== new URL(config.endpointUrl).origin ||
              new URL(liveRes.finalUrl).pathname !== new URL(config.endpointUrl).pathname)))) {
          return {
            notModified: false, statusCode: liveRes.statusCode, rawBodyOrItems: null, nextCheckpoint: {},
            rateLimitRemaining: null, errorClassification: 'protected_or_paywalled',
            errorMessage: 'Targeted board response was restricted or redirected outside the exact board.',
            fetchAttempts, snapshotComplete: false, deferredEnrichmentExternalIds: targetKeys,
          };
        }
        httpOutcomes[String(liveRes.statusCode)] = (httpOutcomes[String(liveRes.statusCode)] || 0) + 1;
        effectivePayload = {
          statusCode: liveRes.statusCode,
          headers: liveRes.headers,
          bodyText: liveRes.bodyText,
        };
      } catch (err) {
        const code = (err as { code?: string })?.code;
        httpOutcomes[code || 'network_error'] = 1;
        return {
          notModified: false,
          statusCode: code === 'RATE_LIMITED_LOCALLY' ? 429 : 0,
          rawBodyOrItems: null,
          nextCheckpoint: {},
          rateLimitRemaining: null,
          errorClassification: mapSecureFetchCode(code),
          errorMessage: err instanceof Error ? err.message : 'Lever public API fetch failed',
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
          'No secure external transport configured for Lever Job Board connector; refusing to fabricate a successful response.',
        snapshotComplete: false,
      };
    }

    const status = effectivePayload.statusCode ?? 200;
    if (fetchAttempts === 0) {
      fetchAttempts = 1;
      httpOutcomes[String(status)] = 1;
    }
    const rateRemHeader = effectivePayload.headers?.['x-ratelimit-remaining'];
    const rateRem = rateRemHeader !== undefined ? Number(rateRemHeader) : null;
    const retryAfterSeconds = parseRetryAfterSeconds(effectivePayload.headers?.['retry-after']);

    if (status === 304 && targeted) {
      return { notModified: false, statusCode: 304, rawBodyOrItems: [], nextCheckpoint: {},
        rateLimitRemaining: null, errorClassification: null, errorMessage: null,
        fetchAttempts, httpOutcomes, snapshotComplete: false, deferredEnrichmentExternalIds: targetKeys };
    }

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
        retryAfterSeconds,
        errorClassification: 'http_429_rate_limited',
        errorMessage: `Lever API rate limit exceeded (HTTP 429${retryAfterSeconds ? `; Retry-After ${retryAfterSeconds}s` : ''}).`,
        fetchAttempts,
        httpOutcomes,
        snapshotComplete: false,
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
        errorMessage: `Lever Postings API returned client error HTTP ${status}.`,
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
        errorMessage: `Lever Postings API returned server error HTTP ${status}.`,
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
        maxBytes: config.crawlPolicy?.maxResponseBytes ?? LEVER_DEFAULT_MAX_RESPONSE_BYTES,
        maxDepth: 20,
        maxNodes: 60_000,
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

    if (!Array.isArray(payloadObj)) {
      return {
        notModified: false,
        statusCode: 422,
        rawBodyOrItems: null,
        nextCheckpoint: {},
        rateLimitRemaining: Number.isFinite(rateRem) ? rateRem : null,
        errorClassification: 'validation_error',
        errorMessage: 'Lever Postings API response did not contain a valid JSON array.',
        fetchAttempts,
        httpOutcomes,
        snapshotComplete: false,
      };
    }

    const siteId = parseLeverSiteFromUrl(config.endpointUrl).siteId || source.id;
    const allPostings = payloadObj.filter(
      (item): item is LeverPostingPayload => Boolean(item && typeof item === 'object')
    );

    // These providers expose their public notices through the approved board
    // API. Fetch the board once, retain only explicitly selected exact IDs.
    // Missing/unlisted/ambiguous notices are deferred, not closure signals.
    if (targeted) {
      const selected = targetKeys.flatMap((key) => {
        const id = key.slice(targetPrefix.length);
        const matches = allPostings.filter((posting) => posting.id === id);
        return matches.length === 1 && typeof matches[0].text === 'string' &&
          cleanText(matches[0].text || '') &&
          typeof matches[0].hostedUrl === 'string' &&
          validateSafeIngestionUrl(matches[0].hostedUrl!, { allowedDomains: source.allowedDomains }).safe
          ? [matches[0]] : [];
      });
      const selectedIds = new Set(selected.map((posting) => `${targetPrefix}${posting.id}`));
      return {
        notModified: false, statusCode: 200, rawBodyOrItems: selected, nextCheckpoint: {},
        rateLimitRemaining: Number.isFinite(rateRem) ? rateRem : null, errorClassification: null, errorMessage: null,
        fetchAttempts, httpOutcomes, totalDiscoveredInFeed: targetKeys.length,
        deferredEnrichmentExternalIds: targetKeys.filter((key) => !selectedIds.has(key)),
        deferredBatchExternalIds: [], snapshotComplete: false,
      };
    }

    // Build complete board snapshot IDs & fingerprint BEFORE audience filtering for safe closure detection
    const snapshotExternalIds: string[] = [];
    const fingerprintParts: string[] = [];
    const seenPostingMarkers: Record<string, string> = {};

    const previousMarkers = checkpoint?.seenExternalPostingMarkers || {};
    for (const p of allPostings) {
      const pid = typeof p.id === 'string' && p.id.trim() ? p.id.trim() : '';
      if (!pid) continue;
      const extKey = `lever:${siteId}:${pid}`;
      snapshotExternalIds.push(extKey);
      const marker = String(p.createdAt ?? '');
      fingerprintParts.push(`${pid}|${marker}|${cleanText(p.text || '')}|${cleanText(p.categories?.location || '')}`);
    }
    fingerprintParts.sort();
    const snapshotFingerprint = computeLeverContentSha256(fingerprintParts.join('\n'));

    const includeGlobalSeniorRoles = config.fieldMapping?.includeGlobalSeniorRoles === true;
    const boundedCap = Math.max(
      1,
      Math.min(source.maxRecordsPerRun, config.maxRecordsPerRun ?? source.maxRecordsPerRun, LEVER_MAX_RECORDS_HARD_CAP)
    );

    const pendingSet = new Set(checkpoint?.pendingBatchExternalIds || []);
    const hasPendingContinuation = pendingSet.size > 0;
    const allEligiblePostings: Array<{
      posting: LeverPostingPayload;
      analysis: AtsPostingAnalysisResult;
      extKey: string;
      pid: string;
      marker: string;
      isPending: boolean;
      isAlreadyProcessedUnchanged: boolean;
    }> = [];
    let excludedForAudienceCount = 0;
    let excludedForGeographyCount = 0;
    let excludedForExperienceCount = 0;
    let malformedCount = 0;

    for (const posting of allPostings) {
      const title = cleanText(posting.text || '');
      const pid = cleanText(posting.id || '');
      if (!pid || !title) {
        malformedCount += 1;
        continue;
      }

      const fullDesc = composeLeverDescriptionText(posting);
      const salaryText = formatLeverDisclosedSalary(posting);
      const primaryLocation = cleanText(posting.categories?.location || posting.country || '');
      const secondaryLocations = Array.isArray(posting.categories?.allLocations)
        ? posting.categories.allLocations.map((l) => cleanText(l)).filter((l) => l && l !== primaryLocation)
        : [];

      const analysis = analyzeAtsPosting({
        provider: 'lever',
        title,
        descriptionText: fullDesc,
        primaryLocation,
        secondaryLocations,
        workplaceTypeHint: posting.workplaceType,
        employmentTypeHint: posting.categories?.commitment,
        department: posting.categories?.department,
        team: posting.categories?.team,
        explicitCompensationText: salaryText,
        fallbackCategory: source.opportunityCategoriesSupported[0],
      });

      if (!includeGlobalSeniorRoles && !analysis.eligibleForStudentStaging) {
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

      const extKey = `lever:${siteId}:${pid}`;
      const marker = String(posting.createdAt ?? '');
      const isPending = pendingSet.has(extKey);
      const prevMarker = previousMarkers[extKey] ?? previousMarkers[pid];
      const isAlreadyProcessedUnchanged = Boolean(
        hasPendingContinuation && !isPending && prevMarker !== undefined && prevMarker === marker
      );
      allEligiblePostings.push({
        posting,
        analysis,
        extKey,
        pid,
        marker,
        isPending,
        isAlreadyProcessedUnchanged,
      });
    }

    const workQueue = hasPendingContinuation
      ? allEligiblePostings.filter((item) => item.isPending || !item.isAlreadyProcessedUnchanged)
      : allEligiblePostings;

    workQueue.sort((a, b) => {
      if (a.isPending !== b.isPending) return a.isPending ? -1 : 1;
      return 0;
    });

    const selectedQueue = workQueue.slice(0, boundedCap);
    const deferredItems = workQueue.slice(boundedCap);
    const eligiblePostings = selectedQueue.map((item) => ({
      posting: item.posting,
      analysis: item.analysis,
    }));
    const deferredBatchExternalIds = deferredItems
      .map((item) => item.extKey)
      .slice(0, 250);

    const deferredKeySet = new Set(deferredItems.map((d) => d.extKey));
    for (const item of allEligiblePostings) {
      if (!deferredKeySet.has(item.extKey)) {
        seenPostingMarkers[item.extKey] = item.marker;
      }
    }

    const latestCreatedMs = allPostings
      .map((p) => (typeof p.createdAt === 'number' && Number.isFinite(p.createdAt) ? p.createdAt : 0))
      .reduce((max, v) => (v > max ? v : max), 0);

    return {
      notModified: false,
      statusCode: 200,
      rawBodyOrItems: eligiblePostings,
      nextCheckpoint: {
        lastEtag: effectivePayload.headers?.etag ?? null,
        lastModifiedHeader: effectivePayload.headers?.['last-modified'] ?? null,
        lastPublishedMarker:
          latestCreatedMs > 0
            ? new Date(latestCreatedMs).toISOString()
            : checkpoint?.lastPublishedMarker ?? null,
        lastRecordHash: snapshotFingerprint,
        seenExternalPostingMarkers: seenPostingMarkers,
        pendingBatchExternalIds: deferredBatchExternalIds,
        updatedAt: new Date().toISOString(),
      },
      rateLimitRemaining: Number.isFinite(rateRem) ? rateRem : null,
      errorClassification: null,
      errorMessage: null,
      fetchAttempts,
      httpOutcomes,
      totalDiscoveredInFeed: allPostings.length,
      excludedForAudienceCount,
      excludedForGeographyCount,
      excludedForExperienceCount,
      deferredBatchExternalIds,
      malformedCount,
      snapshotComplete: deferredBatchExternalIds.length === 0,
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
    const siteId = parseLeverSiteFromUrl(config.endpointUrl).siteId || source.id;
    const employerName = extractLeverEmployerName(source);
    const nowIso = new Date().toISOString();
    const records: RawDiscoveredRecord[] = [];
    const seenIds = new Set<string>();

    for (const rawEntry of batch.rawBodyOrItems) {
      if (!rawEntry || typeof rawEntry !== 'object') continue;
      const wrapped = rawEntry as { posting?: LeverPostingPayload; analysis?: AtsPostingAnalysisResult };
      const posting = wrapped.posting ?? (rawEntry as LeverPostingPayload);
      const pid = typeof posting.id === 'string' ? posting.id.trim() : '';
      const rawTitle = cleanText(posting.text || '');
      if (!pid || !rawTitle || seenIds.has(pid)) continue;
      seenIds.add(pid);

      const notice = captureLeverDescription(posting);
      const fullDesc = notice.text;
      const salaryText = formatLeverDisclosedSalary(posting);
      const primaryLocation = cleanText(posting.categories?.location || posting.country || '');
      const secondaryLocations = Array.isArray(posting.categories?.allLocations)
        ? posting.categories.allLocations.map((l) => cleanText(l)).filter((l) => l && l !== primaryLocation)
        : [];

      const analysis =
        wrapped.analysis ??
        analyzeAtsPosting({
          provider: 'lever',
          title: rawTitle,
          descriptionText: fullDesc,
          primaryLocation,
          secondaryLocations,
          workplaceTypeHint: posting.workplaceType,
          employmentTypeHint: posting.categories?.commitment,
          department: posting.categories?.department,
          team: posting.categories?.team,
          explicitCompensationText: salaryText,
          fallbackCategory: source.opportunityCategoriesSupported[0],
        });

      const hostedUrl = cleanText(posting.hostedUrl || '');
      const applyUrl = cleanText(posting.applyUrl || '');
      const safeHostedUrl = hostedUrl && isSafePublicHttpUrl(hostedUrl) ? hostedUrl : '';
      const safeApplyUrl = applyUrl && isSafePublicHttpUrl(applyUrl) ? applyUrl : safeHostedUrl;
      const sourceUrl = safeHostedUrl || source.officialWebsiteUrl;
      const canonical = canonicalizeUrl(sourceUrl).canonicalUrl || source.officialWebsiteUrl;

      const rawDeadlineText = analysis.explicitDeadlineText || '';
      const rawCompensationText = analysis.disclosedCompensation || '';
      const sourceCreatedAtIso =
        typeof posting.createdAt === 'number' && Number.isFinite(posting.createdAt)
          ? new Date(posting.createdAt).toISOString()
          : null;

      const contentHashSha256 = computeLeverContentSha256(
        JSON.stringify({
          siteId,
          pid,
          rawTitle,
          employerName,
          primaryLocation,
          rawDeadlineText,
          rawCompensationText,
          safeHostedUrl,
          safeApplyUrl,
          descDigest: fullDesc.slice(0, 800),
        })
      );

      records.push({
        id: `raw-lever-${source.id}-${pid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}-${contentHashSha256.slice(0, 8)}`,
        sourceId: source.id,
        externalRecordId: `lever:${siteId}:${pid}`,
        sourceUrl,
        canonicalUrl: canonical,
        contentHashSha256,
        rawTitle,
        rawOrganization: employerName,
        rawDeadlineText,
        rawDescription: fullDesc,
        noticeCaptureComplete: notice.complete,
        rawApplicationUrl: safeApplyUrl || sourceUrl,
        rawEligibilityText: analysis.graduationRequirementsSummary || '',
        rawCompensationText,
        rawLocationText: primaryLocation || secondaryLocations.join(', ') || '',
        rawCategoryHint: analysis.category,
        atsAnalysis: analysis,
        rawPayloadJson: {
          atsProvider: 'lever',
          siteId,
          id: pid,
          sourceCreatedAt: sourceCreatedAtIso,
          country: posting.country ?? null,
          workplaceType: posting.workplaceType ?? null,
          commitment: posting.categories?.commitment ?? null,
          department: posting.categories?.department ?? null,
          team: posting.categories?.team ?? null,
          location: primaryLocation || null,
          allLocations: posting.categories?.allLocations ?? [],
          hostedUrl: safeHostedUrl || null,
          applyUrl: safeApplyUrl || null,
          salaryRange: posting.salaryRange ?? null,
          roleDomain: analysis.roleDomain,
          employmentType: analysis.employmentType,
          internshipTypeAndDuration: analysis.internshipTypeAndDuration,
          audienceCategory: analysis.audienceCategory,
          geographicStatus: analysis.geographicStatus,
        },
        minimalSnippetText: `${rawTitle} | ${employerName}${
          primaryLocation ? ` | ${primaryLocation}` : ''
        } | ${analysis.audienceCategory}`.slice(0, 280),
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
    const legacySource = leverSourceToLegacySource(source);
    const analysis =
      rawRecord.atsAnalysis ??
      analyzeAtsPosting({
        provider: 'lever',
        title: rawRecord.rawTitle,
        descriptionText: rawRecord.rawDescription,
        primaryLocation: rawRecord.rawLocationText,
        explicitDeadlineText: rawRecord.rawDeadlineText,
        explicitCompensationText: rawRecord.rawCompensationText,
        fallbackCategory: source.opportunityCategoriesSupported[0],
      });

    const payload: RawExtractionPayload = {
      extractionId: rawRecord.id,
      sourceId: source.id,
      sourceUrl: rawRecord.sourceUrl,
      extractedAt: rawRecord.fetchedAt,
      executionMode: 'server_api_live_check',
      rawTitle: rawRecord.rawTitle,
      rawOrganization: rawRecord.rawOrganization || extractLeverEmployerName(source),
      rawCategoryHint: analysis.category,
      rawDescription: rawRecord.rawDescription,
      rawDetailUrl: rawRecord.sourceUrl,
      rawApplicationUrl: rawRecord.rawApplicationUrl || rawRecord.sourceUrl,
      rawDeadlineText: rawRecord.rawDeadlineText,
      rawEligibilityText: analysis.graduationRequirementsSummary || '',
      rawEducationText: '',
      rawGeographicText: rawRecord.rawLocationText || 'Not specified',
      rawCompensationText: analysis.disclosedCompensation || '',
      evidenceSnippets: [
        {
          field: 'summary',
          rawText: rawRecord.minimalSnippetText.slice(0, 280),
          selectorOrLocation: 'lever_job_board',
          capturedAt: rawRecord.fetchedAt,
        },
      ],
      extractionConfidence: rawRecord.rawTitle && rawRecord.rawApplicationUrl ? 'High' : 'Medium',
      isDemoFixture: false,
    };

    const base = normalizeExtractionToCandidate(payload, legacySource, referenceDateIso);
    const hasExplicitDeadline = Boolean(cleanText(analysis.explicitDeadlineText || ''));

    const reviewFields = new Set(base.fieldsRequiringReview);
    if (!analysis.disclosedCompensation) reviewFields.add('compensation');
    if (analysis.unknownEligibilityFields.length > 0) reviewFields.add('eligibility');
    if (analysis.experienceRequirementStatus === 'unknown') reviewFields.add('experience');
    if (!hasExplicitDeadline) reviewFields.add('deadline');

    return {
      ...base,
      organization:
        canonicalizeEmployerName(rawRecord.rawOrganization || extractLeverEmployerName(source))
          .displayName || base.organization,
      category: analysis.category,
      classification: `${analysis.roleDomain} (${analysis.employmentType})`,
      summary:
        cleanText(rawRecord.rawDescription).slice(0, 560) ||
        `${rawRecord.rawTitle} at ${rawRecord.rawOrganization}${
          rawRecord.rawLocationText ? ` (${rawRecord.rawLocationText})` : ''
        }. Official Lever job posting; review complete requirements on the employer portal.`,
      location: rawRecord.rawLocationText || 'Not specified',
      workMode: analysis.workMode,
      compensation: analysis.disclosedCompensation || 'Not specified',
      compensationType: analysis.compensationType,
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
      eligibleStages: analysis.eligibleStages,
      eligibleDegrees: analysis.eligibleDegrees,
      eligibleBatches: analysis.eligibleBatches,
      ...(analysis.minExperienceMonths !== undefined
        ? { minExperienceMonths: analysis.minExperienceMonths }
        : {}),
      maxExperienceMonths: analysis.maxExperienceMonths,
      experienceRequirementStatus: analysis.experienceRequirementStatus,
      unknownEligibilityFields: analysis.unknownEligibilityFields,
      enrichmentStatus:
        cleanText(rawRecord.rawDescription).length > 0
          ? 'complete'
          : 'incomplete_title_summary_only',
      requiredSkills: analysis.requiredSkills,
      requiredExam: 'None',
      requiredDocuments: [],
      officialDetailUrl: rawRecord.canonicalUrl || rawRecord.sourceUrl,
      officialApplicationUrl:
        rawRecord.rawApplicationUrl || rawRecord.canonicalUrl || rawRecord.sourceUrl,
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
        ? `Lever Postings API connector ready for ${config.endpointUrl}`
        : valid.errors.join('; '),
    };
  }
}

export interface LeverSourceRegistrationDraftParams {
  siteId: string;
  organizationName: string;
  officialWebsiteUrl: string;
  countryOrRegionScope?: 'Pan-India' | 'Regional (India)' | 'Global (Open to India)';
  opportunityCategoriesSupported?: OpportunityCategory[];
  pollingIntervalMinutes?: number;
  maxRecordsPerRun?: number;
  notes?: string;
}

export function buildLeverSourceRegistrationDraft(params: LeverSourceRegistrationDraftParams) {
  const endpointUrl = buildLeverPostingsEndpointUrl(params.siteId);
  const parsedWebsite = new URL(params.officialWebsiteUrl);
  const orgDomain = parsedWebsite.hostname.toLowerCase().replace(/^www\./, '');
  const siteId = parseLeverSiteFromUrl(endpointUrl).siteId!;

  return {
    name: `${params.organizationName} Official Careers (Lever Postings API)`,
    sourceCategory: 'official_corporate_foundation_csr' as const,
    ingestionMethod: 'official_api' as const,
    officialWebsiteUrl: params.officialWebsiteUrl,
    sourceEndpointUrl: endpointUrl,
    allowedDomains: Array.from(new Set([orgDomain, LEVER_API_HOST, 'jobs.lever.co'])),
    allowedPaths: [`/v0/postings/${siteId}`],
    countryOrRegionScope: params.countryOrRegionScope ?? ('Global (Open to India)' as const),
    opportunityCategoriesSupported: params.opportunityCategoriesSupported ?? [
      'Internships',
      'Jobs',
    ],
    educationLevelsSupported: ['Undergraduate', 'Postgraduate', 'Recent Graduate'],
    permissionStatus: 'prohibited_or_unverified' as const,
    permissionBasis:
      params.notes ||
      `Official ${params.organizationName} public Lever Postings API (${endpointUrl}). Requires explicit admin review against Lever public Postings API terms (${LEVER_API_DOCS_URL}) before activation.`,
    robotsTxtStatus: 'not_applicable' as const,
    termsNotes:
      'Public unauthenticated Lever Postings API. Do not activate until official board ownership and API terms are confirmed by an admin.',
    attributionRequirement: `Cite ${params.organizationName} and link directly to each job's official Lever hostedUrl / applyUrl.`,
    evidenceUrls: [LEVER_API_DOCS_URL, params.officialWebsiteUrl],
    pollingIntervalMinutes: params.pollingIntervalMinutes ?? 720,
    rateLimitPerMinute: 6,
    timeoutMs: 10000,
    maxRecordsPerRun: Math.min(params.maxRecordsPerRun ?? 50, LEVER_MAX_RECORDS_HARD_CAP),
    connectorConfig: {
      connectorType: 'lever_job_board' as const,
      endpointUrl,
      httpMethod: 'GET' as const,
      authMode: 'none' as const,
      isEnabled: false,
      crawlPolicy: {
        requireRobotsTxt: false,
        maxDepth: 1,
        maxResponseBytes: LEVER_DEFAULT_MAX_RESPONSE_BYTES,
      },
    },
  };
}
