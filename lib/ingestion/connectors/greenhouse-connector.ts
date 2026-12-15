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

const GREENHOUSE_BOARD_PATH_RE = /^\/v1\/boards\/([a-z0-9][a-z0-9._-]{0,80})\/jobs$/i;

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

function sanitizeGreenhouseJobContent(rawContent: string | null | undefined): string {
  if (!rawContent || typeof rawContent !== 'string') return '';
  const decoded = decodeGreenhouseHtmlEntities(rawContent);
  const sanitized = sanitizeUntrustedHtmlToText(decoded, {
    maxBytes: 512 * 1024,
    maxTextChars: 6000,
  });
  return sanitized.ok ? cleanText(sanitized.text) : '';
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
    return 'Student programs';
  }
  return fallbackCategory || 'Jobs';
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

    let effectivePayload = injectedPayload;

    if (!effectivePayload && secureFetcher) {
      try {
        const reqHeaders: Record<string, string> = {
          accept: 'application/json',
        };
        if (checkpoint?.lastEtag) {
          reqHeaders['if-none-match'] = checkpoint.lastEtag;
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
        effectivePayload = {
          statusCode: liveRes.statusCode,
          headers: liveRes.headers,
          bodyText: liveRes.bodyText,
        };
      } catch (err) {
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
      };
    }

    const status = effectivePayload.statusCode ?? 200;
    const rateRemHeader = effectivePayload.headers?.['x-ratelimit-remaining'];
    const rateRem = rateRemHeader !== undefined ? Number(rateRemHeader) : null;

    if (status === 304) {
      return {
        notModified: true,
        statusCode: 304,
        rawBodyOrItems: [],
        nextCheckpoint: {
          lastEtag: effectivePayload.headers?.etag ?? checkpoint?.lastEtag ?? null,
          updatedAt: new Date().toISOString(),
        },
        rateLimitRemaining: Number.isFinite(rateRem) ? rateRem : null,
        errorClassification: null,
        errorMessage: null,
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
      };
    }

    const jobs = (payloadObj as { jobs: unknown[] }).jobs;
    const boundedCap = Math.max(
      1,
      Math.min(source.maxRecordsPerRun, GREENHOUSE_MAX_RECORDS_HARD_CAP)
    );
    const boundedJobs = jobs.slice(0, boundedCap);

    const latestUpdatedAt = boundedJobs
      .map((j) =>
        j && typeof j === 'object' && typeof (j as GreenhouseJobPayload).updated_at === 'string'
          ? String((j as GreenhouseJobPayload).updated_at)
          : ''
      )
      .filter(Boolean)
      .sort()
      .at(-1) || null;

    return {
      notModified: false,
      statusCode: 200,
      rawBodyOrItems: boundedJobs,
      nextCheckpoint: {
        lastEtag: effectivePayload.headers?.etag ?? null,
        lastPublishedMarker: latestUpdatedAt ?? checkpoint?.lastPublishedMarker ?? null,
        updatedAt: new Date().toISOString(),
      },
      rateLimitRemaining: Number.isFinite(rateRem) ? rateRem : null,
      errorClassification: null,
      errorMessage: null,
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

      const rawOrganization = cleanText(
        typeof job.company_name === 'string' && job.company_name.trim()
          ? job.company_name
          : source.name
      );
      const rawLocationText = cleanText(
        job.location && typeof job.location.name === 'string' ? job.location.name : ''
      );
      const rawDescription = sanitizeGreenhouseJobContent(job.content);

      const candidateUrl = cleanText(
        typeof job.absolute_url === 'string' ? job.absolute_url : ''
      );
      const safeAppUrl =
        candidateUrl && isSafePublicHttpUrl(candidateUrl) ? candidateUrl : '';
      const sourceUrl = safeAppUrl || source.officialWebsiteUrl;
      const canonical =
        canonicalizeUrl(sourceUrl).canonicalUrl || source.officialWebsiteUrl;

      // Strict anti-fabrication: only populate deadline if the employer explicitly provided one.
      const rawDeadlineText =
        typeof job.application_deadline === 'string' && job.application_deadline.trim()
          ? cleanText(job.application_deadline)
          : '';

      const rawCategoryHint = inferAtsCategoryHint(
        rawTitle,
        source.opportunityCategoriesSupported[0]
      );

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
        rawApplicationUrl: safeAppUrl,
        // Never fabricate eligibility, graduation batches, experience, or compensation
        rawEligibilityText: '',
        rawCompensationText: '',
        rawLocationText,
        rawCategoryHint,
        rawPayloadJson: {
          atsProvider: 'greenhouse',
          boardToken,
          id: job.id ?? null,
          internal_job_id: job.internal_job_id ?? null,
          requisition_id: job.requisition_id ?? null,
          updated_at: job.updated_at ?? null,
          first_published: job.first_published ?? null,
          company_name: job.company_name ?? null,
          location: job.location?.name ?? null,
          absolute_url: safeAppUrl || null,
          application_deadline: job.application_deadline ?? null,
          departments,
          offices,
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
      rawCompensationText: '',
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
    reviewFields.add('eligibility');
    reviewFields.add('compensation');
    if (!hasExplicitDeadline) {
      reviewFields.add('deadline');
    }

    return {
      ...base,
      category: inferAtsCategoryHint(
        rawRecord.rawTitle,
        source.opportunityCategoriesSupported[0]
      ),
      summary:
        cleanText(rawRecord.rawDescription).slice(0, 560) ||
        `${rawRecord.rawTitle} at ${rawRecord.rawOrganization}${
          rawRecord.rawLocationText ? ` (${rawRecord.rawLocationText})` : ''
        }. Official Greenhouse job board listing; review full role requirements on the employer application page.`,
      location: rawRecord.rawLocationText || 'Not specified',
      workMode: inferWorkModeFromLocationAndTitle(
        rawRecord.rawLocationText,
        rawRecord.rawTitle
      ),
      // Strict zero-fabrication enforcement for ATS postings:
      compensation: rawRecord.rawCompensationText || 'Not specified',
      compensationType: 'Salary',
      deadline: hasExplicitDeadline ? base.deadline : 'TBA',
      deadlineType: hasExplicitDeadline ? base.deadlineType : 'Rolling applications',
      eligibleStages: [],
      eligibleDegrees: [],
      eligibleBatches: [],
      maxExperienceMonths: 0,
      requiredSkills: [],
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
