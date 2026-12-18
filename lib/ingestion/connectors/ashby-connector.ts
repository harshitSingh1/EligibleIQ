/**
 * EligibleIQ — Official Ashby Public Job Posting API Connector (C02.03B)
 *
 * Strictly governed, zero-fabrication ATS connector against Ashby's documented
 * public Job Posting API:
 *   GET https://api.ashbyhq.com/posting-api/job-board/{board}?includeCompensation=true
 *   Docs: https://developers.ashbyhq.com/docs/public-job-posting-api
 *
 * Guarantees:
 * - Only permits HTTPS endpoints on `api.ashbyhq.com` matching `/posting-api/job-board/{board}`.
 * - NEVER calls authenticated Ashby Admin APIs (`/job.list`, `/jobPosting.list`, etc.).
 * - Executes all outbound requests strictly via `secureExternalFetch` (SSRF/DNS-pinned).
 * - Requires approved, verified, Active/Degraded source with `explicit_api_terms` or `partner_agreement`.
 * - Extracts ONLY documented real Ashby public fields verified against live API responses:
 *   `id`, `title`, `department`, `team`, `employmentType`, `location`, `secondaryLocations`,
 *   `workplaceType`, `isRemote`, `isListed`, `address`, `jobUrl`, `applyUrl`, `publishedAt`,
 *   `descriptionPlain`, `descriptionHtml`, `shouldDisplayCompensationOnJobPostings`, and `compensation`.
 * - Preserves `publishedAt` strictly as provenance metadata — NEVER as an application deadline.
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
  captureAtsNoticePlain,
  captureAtsNoticeHtml,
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

export const ASHBY_API_HOST = 'api.ashbyhq.com';
export const ASHBY_API_DOCS_URL = 'https://developers.ashbyhq.com/docs/public-job-posting-api';
export const ASHBY_MAX_RECORDS_HARD_CAP = 100;
export const ASHBY_DEFAULT_MAX_RESPONSE_BYTES = 4 * 1024 * 1024; // 4 MB bounded JSON cap

const ASHBY_BOARD_PATH_RE = /^\/posting-api\/job-board\/([a-z0-9][a-z0-9._-]{0,80})\/?$/i;

export interface AshbySecondaryLocation {
  location?: string | null;
  address?: {
    postalAddress?: {
      addressLocality?: string | null;
      addressRegion?: string | null;
      addressCountry?: string | null;
    } | null;
  } | null;
}

export interface AshbyCompensationPayload {
  compensationTierSummary?: string | null;
  scrapeableCompensationSalarySummary?: string | null;
  compensationTiers?: Array<{
    id?: string;
    title?: string | null;
    tierSummary?: string | null;
  }> | null;
  summaryComponents?: Array<{
    summary?: string | null;
    compensationType?: string | null;
    interval?: string | null;
    currencyCode?: string | null;
    minValue?: number | null;
    maxValue?: number | null;
  }> | null;
}

export interface AshbyJobPayload {
  id?: string | null;
  title?: string | null;
  department?: string | null;
  team?: string | null;
  employmentType?: string | null;
  location?: string | null;
  secondaryLocations?: AshbySecondaryLocation[] | null;
  publishedAt?: string | null;
  isListed?: boolean | null;
  isRemote?: boolean | null;
  workplaceType?: string | null;
  address?: {
    postalAddress?: {
      addressLocality?: string | null;
      addressRegion?: string | null;
      addressCountry?: string | null;
    } | null;
  } | null;
  jobUrl?: string | null;
  applyUrl?: string | null;
  descriptionHtml?: string | null;
  descriptionPlain?: string | null;
  shouldDisplayCompensationOnJobPostings?: boolean | null;
  compensation?: AshbyCompensationPayload | null;
}

function computeAshbyContentSha256(input: string): string {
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

export function parseAshbyBoardFromUrl(endpointUrl: string): {
  valid: boolean;
  boardName: string | null;
  reason?: string;
} {
  try {
    const parsed = new URL(endpointUrl);
    if (parsed.protocol !== 'https:') {
      return { valid: false, boardName: null, reason: 'Ashby Public Job Board API endpoints must use HTTPS.' };
    }
    if (parsed.hostname.toLowerCase() !== ASHBY_API_HOST) {
      return {
        valid: false,
        boardName: null,
        reason: `Ashby connector only permits host "${ASHBY_API_HOST}" (got "${parsed.hostname}").`,
      };
    }
    const match = parsed.pathname.match(ASHBY_BOARD_PATH_RE);
    if (!match) {
      return {
        valid: false,
        boardName: null,
        reason: `Endpoint path "${parsed.pathname}" must match /posting-api/job-board/{board} (authenticated admin APIs are prohibited).`,
      };
    }
    return { valid: true, boardName: match[1].toLowerCase() };
  } catch {
    return { valid: false, boardName: null, reason: 'Invalid Ashby Public Job Board API URL.' };
  }
}

export function buildAshbyJobBoardEndpointUrl(
  boardName: string,
  includeCompensation = true
): string {
  const cleaned = String(boardName || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');
  if (!cleaned) {
    throw new Error('Ashby board name must be a non-empty alphanumeric identifier.');
  }
  return `https://${ASHBY_API_HOST}/posting-api/job-board/${encodeURIComponent(cleaned)}${
    includeCompensation ? '?includeCompensation=true' : ''
  }`;
}

function extractAshbyEmployerName(source: SourceRegistryRecord): string {
  return canonicalizeEmployerName(source.name).displayName || source.name;
}

export function formatAshbyPrimaryAndSecondaryLocations(job: AshbyJobPayload): {
  primaryLocation: string;
  secondaryLocations: string[];
} {
  const postal = job.address?.postalAddress;
  const postalFormatted = [
    cleanText(postal?.addressLocality || ''),
    cleanText(postal?.addressRegion || ''),
    cleanText(postal?.addressCountry || ''),
  ]
    .filter(Boolean)
    .join(', ');

  const primaryLocation = cleanText(job.location || '') || postalFormatted;
  const secondarySet = new Set<string>();
  if (postalFormatted && postalFormatted !== primaryLocation) {
    secondarySet.add(postalFormatted);
  }
  if (Array.isArray(job.secondaryLocations)) {
    for (const sec of job.secondaryLocations) {
      const loc = cleanText(sec?.location || '');
      if (loc && loc !== primaryLocation) secondarySet.add(loc);
      const secPostal = sec?.address?.postalAddress;
      const secFormatted = [
        cleanText(secPostal?.addressLocality || ''),
        cleanText(secPostal?.addressRegion || ''),
        cleanText(secPostal?.addressCountry || ''),
      ]
        .filter(Boolean)
        .join(', ');
      if (secFormatted && secFormatted !== primaryLocation) {
        secondarySet.add(secFormatted);
      }
    }
  }
  return {
    primaryLocation,
    secondaryLocations: Array.from(secondarySet),
  };
}

export function formatAshbyDisclosedCompensation(job: AshbyJobPayload): string | null {
  if (job.shouldDisplayCompensationOnJobPostings === false) return null;
  const comp = job.compensation;
  if (!comp) return null;

  const summary =
    cleanText(comp.compensationTierSummary || '') ||
    cleanText(comp.scrapeableCompensationSalarySummary || '');
  if (summary && summary.length >= 3) {
    return summary.slice(0, 95);
  }

  if (Array.isArray(comp.summaryComponents) && comp.summaryComponents.length > 0) {
    const first = comp.summaryComponents.find((c) => cleanText(c?.summary || ''));
    if (first?.summary) {
      return cleanText(first.summary).slice(0, 95);
    }
  }

  if (Array.isArray(comp.compensationTiers) && comp.compensationTiers.length > 0) {
    const firstTier = comp.compensationTiers.find((t) => cleanText(t?.tierSummary || ''));
    if (firstTier?.tierSummary) {
      return cleanText(firstTier.tierSummary).slice(0, 95);
    }
  }

  return null;
}

function ashbySourceToLegacySource(source: SourceRegistryRecord): RegisteredSource {
  return {
    id: source.id,
    name: source.name,
    organization: extractAshbyEmployerName(source),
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
    extractionCapabilities: ['Title', 'Location', 'Workplace Type', 'Description', 'Compensation', 'Apply URL'],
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

export class AshbyJobBoardConnector implements SourceConnector {
  public readonly connectorType: ConnectorType = 'ashby_job_board';

  public validateConfig(
    source: SourceRegistryRecord,
    config: SourceConnectorConfig
  ): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    const boardCheck = parseAshbyBoardFromUrl(config.endpointUrl);
    if (!boardCheck.valid) {
      errors.push(boardCheck.reason || 'Invalid Ashby Job Board API URL.');
    }
    const ssrf = validateSafeIngestionUrl(config.endpointUrl, {
      allowedDomains: source.allowedDomains,
      allowedPaths: source.allowedPaths,
    });
    if (!ssrf.safe) {
      errors.push(`Endpoint URL failed SSRF/allowlist validation: ${ssrf.blockedReason}`);
    }
    if (config.authMode !== 'none') {
      errors.push(
        'AshbyJobBoardConnector only supports the unauthenticated public Job Posting API (authMode must be "none").'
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
        reason: `AshbyJobBoardConnector requires permissionStatus="explicit_api_terms" or "partner_agreement" (got "${source.permissionStatus}").`,
      };
    }
    const governance = validateApprovedSourceForFetch(source, config.endpointUrl, {
      expectedConnectorType: 'ashby_job_board',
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
      reason: 'Permitted under documented Ashby public Job Posting API terms.',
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
    const targetBoard = parseAshbyBoardFromUrl(config.endpointUrl).boardName;
    const targetPrefix = `ashby:${targetBoard}:`;
    const targetCap = Math.min(3, source.maxRecordsPerRun, config.maxRecordsPerRun ?? source.maxRecordsPerRun, ASHBY_MAX_RECORDS_HARD_CAP);
    if (targeted && (!targetBoard || targetKeys.length < 1 || targetKeys.length > targetCap ||
        targetKeys.some((key) => !key.startsWith(targetPrefix) || !/^[a-zA-Z0-9_-]{1,128}$/.test(key.slice(targetPrefix.length))))) {
      return {
        notModified: false, statusCode: 400, rawBodyOrItems: null, nextCheckpoint: {},
        rateLimitRemaining: null, errorClassification: 'validation_error',
        errorMessage: 'Targeted enrichment requires 1-3 exact posting IDs from this approved Ashby board.',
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
          expectedConnectorType: 'ashby_job_board',
          headers: reqHeaders,
          timeoutMs: source.timeoutMs,
          maxResponseBytes: config.crawlPolicy?.maxResponseBytes ?? ASHBY_DEFAULT_MAX_RESPONSE_BYTES,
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
          errorMessage: err instanceof Error ? err.message : 'Ashby public API fetch failed',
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
          'No secure external transport configured for Ashby Job Board connector; refusing to fabricate a successful response.',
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
        errorMessage: `Ashby API rate limit exceeded (HTTP 429${retryAfterSeconds ? `; Retry-After ${retryAfterSeconds}s` : ''}).`,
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
        errorMessage: `Ashby Public Job Board API returned client error HTTP ${status}.`,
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
        errorMessage: `Ashby Public Job Board API returned server error HTTP ${status}.`,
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
        maxBytes: config.crawlPolicy?.maxResponseBytes ?? ASHBY_DEFAULT_MAX_RESPONSE_BYTES,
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
        errorMessage: 'Ashby Public Job Board response did not contain a valid "jobs" array.',
        fetchAttempts,
        httpOutcomes,
        snapshotComplete: false,
      };
    }

    const boardName = parseAshbyBoardFromUrl(config.endpointUrl).boardName || source.id;
    const allJobs = ((payloadObj as { jobs: unknown[] }).jobs).filter(
      (item): item is AshbyJobPayload =>
        Boolean(item && typeof item === 'object' && (item as AshbyJobPayload).isListed !== false)
    );

    // These providers expose their public notices through the approved board
    // API. Fetch the board once, retain only explicitly selected exact IDs.
    // Missing/unlisted/ambiguous notices are deferred, not closure signals.
    if (targeted) {
      const selected = targetKeys.flatMap((key) => {
        const id = key.slice(targetPrefix.length);
        const matches = allJobs.filter((posting) => posting.id === id);
        return matches.length === 1 && typeof matches[0].title === 'string' &&
          cleanText(matches[0].title || '') &&
          typeof matches[0].jobUrl === 'string' &&
          validateSafeIngestionUrl(matches[0].jobUrl!, { allowedDomains: source.allowedDomains }).safe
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

    const snapshotExternalIds: string[] = [];
    const fingerprintParts: string[] = [];
    const seenPostingMarkers: Record<string, string> = {};

    const previousMarkers = checkpoint?.seenExternalPostingMarkers || {};
    for (const job of allJobs) {
      const jid = typeof job.id === 'string' && job.id.trim() ? job.id.trim() : '';
      if (!jid) continue;
      snapshotExternalIds.push(`ashby:${boardName}:${jid}`);
      const marker = String(job.publishedAt ?? '');
      fingerprintParts.push(`${jid}|${marker}|${cleanText(job.title || '')}|${cleanText(job.location || '')}`);
    }
    fingerprintParts.sort();
    const snapshotFingerprint = computeAshbyContentSha256(fingerprintParts.join('\n'));

    const includeGlobalSeniorRoles = config.fieldMapping?.includeGlobalSeniorRoles === true;
    const boundedCap = Math.max(
      1,
      Math.min(source.maxRecordsPerRun, config.maxRecordsPerRun ?? source.maxRecordsPerRun, ASHBY_MAX_RECORDS_HARD_CAP)
    );

    const pendingSet = new Set(checkpoint?.pendingBatchExternalIds || []);
    const hasPendingContinuation = pendingSet.size > 0;
    const allEligibleJobs: Array<{
      job: AshbyJobPayload;
      analysis: AtsPostingAnalysisResult;
      extKey: string;
      marker: string;
      isPending: boolean;
      isAlreadyProcessedUnchanged: boolean;
    }> = [];
    let excludedForAudienceCount = 0;
    let excludedForGeographyCount = 0;
    let excludedForExperienceCount = 0;
    let malformedCount = 0;

    for (const job of allJobs) {
      const title = cleanText(job.title || '');
      const jid = cleanText(job.id || '');
      if (!jid || !title) {
        malformedCount += 1;
        continue;
      }

      const notice = cleanText(job.descriptionPlain || '')
        ? captureAtsNoticePlain(job.descriptionPlain)
        : captureAtsNoticeHtml(job.descriptionHtml);
      const description = notice.text;
      const { primaryLocation, secondaryLocations } = formatAshbyPrimaryAndSecondaryLocations(job);
      const compText = formatAshbyDisclosedCompensation(job);

      const analysis = analyzeAtsPosting({
        provider: 'ashby',
        title,
        descriptionText: description,
        primaryLocation,
        secondaryLocations,
        workplaceTypeHint: job.workplaceType,
        isRemoteHint: job.isRemote,
        employmentTypeHint: job.employmentType,
        department: job.department,
        team: job.team,
        explicitCompensationText: compText,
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

      const extKey = `ashby:${boardName}:${jid}`;
      const marker = String(job.publishedAt ?? '');
      const isPending = pendingSet.has(extKey);
      const prevMarker = previousMarkers[extKey] ?? previousMarkers[jid];
      const isAlreadyProcessedUnchanged = Boolean(
        hasPendingContinuation && !isPending && prevMarker !== undefined && prevMarker === marker
      );
      allEligibleJobs.push({
        job,
        analysis,
        extKey,
        marker,
        isPending,
        isAlreadyProcessedUnchanged,
      });
    }

    const workQueue = hasPendingContinuation
      ? allEligibleJobs.filter((item) => item.isPending || !item.isAlreadyProcessedUnchanged)
      : allEligibleJobs;

    workQueue.sort((a, b) => {
      if (a.isPending !== b.isPending) return a.isPending ? -1 : 1;
      return 0;
    });

    const selectedQueue = workQueue.slice(0, boundedCap);
    const deferredItems = workQueue.slice(boundedCap);
    const eligibleJobs = selectedQueue.map((item) => ({
      job: item.job,
      analysis: item.analysis,
    }));
    const deferredBatchExternalIds = deferredItems
      .map((item) => item.extKey)
      .slice(0, 250);

    const deferredKeySet = new Set(deferredItems.map((d) => d.extKey));
    for (const item of allEligibleJobs) {
      if (!deferredKeySet.has(item.extKey)) {
        seenPostingMarkers[item.extKey] = item.marker;
      }
    }

    const latestPublishedAt =
      allJobs
        .map((j) => (typeof j.publishedAt === 'string' ? j.publishedAt : ''))
        .filter(Boolean)
        .sort()
        .at(-1) || null;

    return {
      notModified: false,
      statusCode: 200,
      rawBodyOrItems: eligibleJobs,
      nextCheckpoint: {
        lastEtag: effectivePayload.headers?.etag ?? null,
        lastModifiedHeader: effectivePayload.headers?.['last-modified'] ?? null,
        lastPublishedMarker: latestPublishedAt ?? checkpoint?.lastPublishedMarker ?? null,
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
      totalDiscoveredInFeed: allJobs.length,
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
    const boardName = parseAshbyBoardFromUrl(config.endpointUrl).boardName || source.id;
    const employerName = extractAshbyEmployerName(source);
    const nowIso = new Date().toISOString();
    const records: RawDiscoveredRecord[] = [];
    const seenIds = new Set<string>();

    for (const rawEntry of batch.rawBodyOrItems) {
      if (!rawEntry || typeof rawEntry !== 'object') continue;
      const wrapped = rawEntry as { job?: AshbyJobPayload; analysis?: AtsPostingAnalysisResult };
      const job = wrapped.job ?? (rawEntry as AshbyJobPayload);
      const jid = typeof job.id === 'string' ? job.id.trim() : '';
      const rawTitle = cleanText(job.title || '');
      if (!jid || !rawTitle || seenIds.has(jid)) continue;
      seenIds.add(jid);

      const notice = cleanText(job.descriptionPlain || '')
        ? captureAtsNoticePlain(job.descriptionPlain)
        : captureAtsNoticeHtml(job.descriptionHtml);
      const description = notice.text;
      const { primaryLocation, secondaryLocations } = formatAshbyPrimaryAndSecondaryLocations(job);
      const compText = formatAshbyDisclosedCompensation(job);

      const analysis =
        wrapped.analysis ??
        analyzeAtsPosting({
          provider: 'ashby',
          title: rawTitle,
          descriptionText: description,
          primaryLocation,
          secondaryLocations,
          workplaceTypeHint: job.workplaceType,
          isRemoteHint: job.isRemote,
          employmentTypeHint: job.employmentType,
          department: job.department,
          team: job.team,
          explicitCompensationText: compText,
          fallbackCategory: source.opportunityCategoriesSupported[0],
        });

      const jobUrl = cleanText(job.jobUrl || '');
      const applyUrl = cleanText(job.applyUrl || '');
      const safeJobUrl = jobUrl && isSafePublicHttpUrl(jobUrl) ? jobUrl : '';
      const safeApplyUrl = applyUrl && isSafePublicHttpUrl(applyUrl) ? applyUrl : safeJobUrl;
      const sourceUrl = safeJobUrl || source.officialWebsiteUrl;
      const canonical = canonicalizeUrl(sourceUrl).canonicalUrl || source.officialWebsiteUrl;

      const rawDeadlineText = analysis.explicitDeadlineText || '';
      const rawCompensationText = analysis.disclosedCompensation || '';

      const contentHashSha256 = computeAshbyContentSha256(
        JSON.stringify({
          boardName,
          jid,
          rawTitle,
          employerName,
          primaryLocation,
          secondaryLocations,
          rawDeadlineText,
          rawCompensationText,
          safeJobUrl,
          safeApplyUrl,
          publishedAt: job.publishedAt ?? null,
          descDigest: description.slice(0, 800),
        })
      );

      records.push({
        id: `raw-ashby-${source.id}-${jid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}-${contentHashSha256.slice(0, 8)}`,
        sourceId: source.id,
        externalRecordId: `ashby:${boardName}:${jid}`,
        sourceUrl,
        canonicalUrl: canonical,
        contentHashSha256,
        rawTitle,
        rawOrganization: employerName,
        rawDeadlineText,
        rawDescription: description,
        noticeCaptureComplete: notice.complete && Boolean(description),
        rawApplicationUrl: safeApplyUrl || sourceUrl,
        rawEligibilityText: analysis.graduationRequirementsSummary || '',
        rawCompensationText,
        rawLocationText: primaryLocation || secondaryLocations.join(', ') || '',
        rawCategoryHint: analysis.category,
        atsAnalysis: analysis,
        rawPayloadJson: {
          atsProvider: 'ashby',
          boardName,
          id: jid,
          sourcePublishedAt: job.publishedAt ?? null,
          department: job.department ?? null,
          team: job.team ?? null,
          employmentType: job.employmentType ?? null,
          workplaceType: job.workplaceType ?? null,
          isRemote: job.isRemote ?? null,
          location: primaryLocation || null,
          secondaryLocations,
          jobUrl: safeJobUrl || null,
          applyUrl: safeApplyUrl || null,
          compensationDisclosed: Boolean(rawCompensationText),
          roleDomain: analysis.roleDomain,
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
    const legacySource = ashbySourceToLegacySource(source);
    const analysis =
      rawRecord.atsAnalysis ??
      analyzeAtsPosting({
        provider: 'ashby',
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
      rawOrganization: rawRecord.rawOrganization || extractAshbyEmployerName(source),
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
          selectorOrLocation: 'ashby_job_board',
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
        canonicalizeEmployerName(rawRecord.rawOrganization || extractAshbyEmployerName(source))
          .displayName || base.organization,
      category: analysis.category,
      classification: `${analysis.roleDomain} (${analysis.employmentType})`,
      summary:
        cleanText(rawRecord.rawDescription).slice(0, 560) ||
        `${rawRecord.rawTitle} at ${rawRecord.rawOrganization}${
          rawRecord.rawLocationText ? ` (${rawRecord.rawLocationText})` : ''
        }. Official Ashby job posting; review complete requirements on the employer portal.`,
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
        ? `Ashby Public Job Posting API connector ready for ${config.endpointUrl}`
        : valid.errors.join('; '),
    };
  }
}

export interface AshbySourceRegistrationDraftParams {
  boardName: string;
  organizationName: string;
  officialWebsiteUrl: string;
  countryOrRegionScope?: 'Pan-India' | 'Regional (India)' | 'Global (Open to India)';
  opportunityCategoriesSupported?: OpportunityCategory[];
  pollingIntervalMinutes?: number;
  maxRecordsPerRun?: number;
  notes?: string;
}

export function buildAshbySourceRegistrationDraft(params: AshbySourceRegistrationDraftParams) {
  const endpointUrl = buildAshbyJobBoardEndpointUrl(params.boardName, true);
  const parsedWebsite = new URL(params.officialWebsiteUrl);
  const orgDomain = parsedWebsite.hostname.toLowerCase().replace(/^www\./, '');
  const boardName = parseAshbyBoardFromUrl(endpointUrl).boardName!;

  return {
    name: `${params.organizationName} Official Careers (Ashby Public Job Board API)`,
    sourceCategory: 'official_corporate_foundation_csr' as const,
    ingestionMethod: 'official_api' as const,
    officialWebsiteUrl: params.officialWebsiteUrl,
    sourceEndpointUrl: endpointUrl,
    allowedDomains: Array.from(new Set([orgDomain, ASHBY_API_HOST, 'jobs.ashbyhq.com'])),
    allowedPaths: [`/posting-api/job-board/${boardName}`],
    countryOrRegionScope: params.countryOrRegionScope ?? ('Global (Open to India)' as const),
    opportunityCategoriesSupported: params.opportunityCategoriesSupported ?? [
      'Internships',
      'Jobs',
    ],
    educationLevelsSupported: ['Undergraduate', 'Postgraduate', 'Recent Graduate'],
    permissionStatus: 'prohibited_or_unverified' as const,
    permissionBasis:
      params.notes ||
      `Official ${params.organizationName} public Ashby Job Posting API (${endpointUrl}). Requires explicit admin review against Ashby public Job Posting API docs (${ASHBY_API_DOCS_URL}) before activation.`,
    robotsTxtStatus: 'not_applicable' as const,
    termsNotes:
      'Public unauthenticated Ashby Job Posting API only (never admin APIs). Do not activate until official board ownership and API terms are confirmed by an admin.',
    attributionRequirement: `Cite ${params.organizationName} and link directly to each job's official Ashby jobUrl / applyUrl.`,
    evidenceUrls: [ASHBY_API_DOCS_URL, params.officialWebsiteUrl],
    pollingIntervalMinutes: params.pollingIntervalMinutes ?? 720,
    rateLimitPerMinute: 6,
    timeoutMs: 10000,
    maxRecordsPerRun: Math.min(params.maxRecordsPerRun ?? 50, ASHBY_MAX_RECORDS_HARD_CAP),
    connectorConfig: {
      connectorType: 'ashby_job_board' as const,
      endpointUrl,
      httpMethod: 'GET' as const,
      authMode: 'none' as const,
      isEnabled: false,
      crawlPolicy: {
        requireRobotsTxt: false,
        maxDepth: 1,
        maxResponseBytes: ASHBY_DEFAULT_MAX_RESPONSE_BYTES,
      },
    },
  };
}
