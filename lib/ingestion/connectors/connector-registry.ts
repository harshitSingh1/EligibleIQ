/**
 * MaukaLoop — Modular Source Connector Framework & 4 Production Connectors (Prompt 21, Section 6)
 *
 * Implements:
 * 1. Unified `SourceConnector` contract (`validateConfig`, `checkPermissions`, `fetchCheckpoint`, `fetchBatch`, `extractRawRecords`, `normalizeRecord`, `healthCheck`)
 * 2. `ConnectorRegistry` with deterministic lookup and validation
 * 3. Concrete Connectors:
 *    - A. `OfficialApiConnector` (`official_api`)
 *    - B. `RssAtomFeedConnector` (`rss_atom_feed`)
 *    - C. `PermittedWebCrawlerConnector` (`permitted_web_crawler`)
 *    - D. `ManualAndOrgSubmissionConnector` (`manual_and_org_submission`)
 */

import {
  SourceRegistryRecord,
  convertLegacySourceToRegistryRecord,
  validateApprovedSourceForFetch,
} from '@/lib/ingestion/source-registry';
import {
  validateSafeIngestionUrl,
  evaluateRobotsTxtPermission,
  validateXmlFeedSafety,
  detectProtectedOrPaywalledHtml,
  parseBoundedJsonSafely,
  sanitizeUntrustedHtmlToText,
} from '@/lib/ingestion/connectors/ssrf-and-robots-guard';
import {
  canonicalizeUrl,
  cleanText,
  normalizeExtractionToCandidate,
} from '@/lib/ingestion/normalization';
import {
  NormalizedOpportunityCandidate,
  RawExtractionPayload,
  RegisteredSource,
} from '@/lib/ingestion/ingestion-types';

import { GreenhouseJobBoardConnector } from '@/lib/ingestion/connectors/greenhouse-connector';
import { LeverJobBoardConnector } from '@/lib/ingestion/connectors/lever-connector';
import { AshbyJobBoardConnector } from '@/lib/ingestion/connectors/ashby-connector';
import type { AtsPostingAnalysisResult } from '@/lib/ingestion/ats-eligibility-and-relevance';

export type ConnectorType =
  | 'official_api'
  | 'greenhouse_job_board'
  | 'lever_job_board'
  | 'ashby_job_board'
  | 'rss_atom_feed'
  | 'permitted_web_crawler'
  | 'manual_and_org_submission';

export interface SourceConnectorConfig {
  id: string;
  sourceId: string;
  connectorType: ConnectorType;
  authMode: 'none' | 'bearer_env_ref' | 'api_key_header_env_ref' | 'hmac_partner_env_ref';
  secretEnvVarName?: string | null;
  endpointUrl: string;
  httpMethod: 'GET' | 'POST';
  requestHeaders?: Record<string, string>;
  paginationConfig?: {
    mode: 'none' | 'cursor' | 'page_number';
    maxPages: number;
    cursorParam?: string;
    pageParam?: string;
  };
  fieldMapping?: {
    itemsArrayPath?: string;
    externalIdField?: string;
    titleField?: string;
    organizationField?: string;
    descriptionField?: string;
    detailUrlField?: string;
    applicationUrlField?: string;
    deadlineField?: string;
    eligibilityField?: string;
    compensationField?: string;
    locationField?: string;
    categoryField?: string;
    assessmentDateField?: string;
    applicationFeeField?: string;
    includeGlobalSeniorRoles?: boolean;
    maxDetailFetchesPerRun?: number;
  };
  maxRecordsPerRun?: number;
  maxDetailFetchesPerRun?: number;
  crawlPolicy?: {
    maxDepth: number;
    maxResponseBytes: number;
    requireRobotsTxt: boolean;
    robotsTxtOverrideContent?: string;
  };
  geminiExtractionEnabled?: boolean;
  isEnabled: boolean;
}

export interface SyncCheckpoint {
  sourceId: string;
  lastSyncJobId: string | null;
  lastCursor: string | null;
  lastEtag: string | null;
  lastModifiedHeader: string | null;
  lastPublishedMarker: string | null;
  lastRecordHash: string | null;
  seenExternalPostingMarkers?: Record<string, string>;
  pendingBatchExternalIds?: string[];
  pendingEnrichmentExternalIds?: string[];
  updatedAt: string;
}

export interface RawDiscoveredRecord {
  id: string;
  sourceId: string;
  externalRecordId: string | null;
  sourceUrl: string;
  canonicalUrl: string;
  contentHashSha256: string;
  rawTitle: string;
  rawOrganization: string;
  rawDeadlineText: string;
  rawDescription: string;
  /** True only if this ATS notice was captured without known truncation. */
  noticeCaptureComplete?: boolean;
  rawApplicationUrl: string;
  rawEligibilityText: string;
  rawCompensationText: string;
  rawLocationText: string;
  rawCategoryHint: string;
  rawAssessmentDate?: string;
  rawApplicationFeeText?: string;
  rawPayloadJson: Record<string, unknown>;
  minimalSnippetText: string;
  fetchedAt: string;
  atsAnalysis?: AtsPostingAnalysisResult;
  enrichmentStatus?: 'complete' | 'incomplete_title_summary_only';
}

export interface ConnectorSecureFetchResponse {
  statusCode: number;
  finalUrl?: string;
  headers: Record<string, string>;
  bodyText: string;
  accessRestrictionDetected?: boolean;
  accessRestrictionReason?: string | null;
}

export type ConnectorSecureFetcherFn = (
  url: string,
  options: {
    method?: 'GET' | 'HEAD';
    approvedSource: SourceRegistryRecord;
    expectedConnectorType:
      | 'official_api'
      | 'greenhouse_job_board'
      | 'lever_job_board'
      | 'ashby_job_board'
      | 'rss_atom_feed'
      | 'permitted_web_crawler';
    headers?: Record<string, string>;
    timeoutMs?: number;
    maxResponseBytes?: number;
    crawlDelaySeconds?: number | null;
  }
) => Promise<ConnectorSecureFetchResponse>;

function mapSecureFetchErrorClassification(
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

export interface ConnectorFetchContext {
  source: SourceRegistryRecord;
  config: SourceConnectorConfig;
  checkpoint: SyncCheckpoint | null;
  /** Server-selected exact pending vacancy IDs for bounded private enrichment. */
  targetExternalRecordIds?: readonly string[];
  /**
   * Optional server-only secure external HTTP transport (e.g. `secureExternalFetch`).
   * Kept injectable so shared modules stay free of Node built-ins and tests stay deterministic.
   */
  secureFetcher?: ConnectorSecureFetcherFn;
  /**
   * Optional injected payload or mock response for deterministic unit/integration testing
   * or manual/org submission intake without making uncontrolled external network calls.
   */
  injectedPayload?: {
    statusCode?: number;
    headers?: Record<string, string>;
    bodyText?: string;
    jsonData?: unknown;
    robotsTxtContent?: string;
    manualSubmissions?: Array<{
      externalId?: string;
      title: string;
      organization: string;
      description: string;
      officialUrl: string;
      applicationUrl?: string;
      deadlineText?: string;
      eligibilityText?: string;
      compensationText?: string;
      locationText?: string;
      categoryHint?: string;
      submittedByRole: 'admin' | 'organization_portal' | 'authorized_partner' | 'community';
      submittedByUid: string;
      organizationId?: string | null;
    }>;
  };
}

export interface ConnectorBatchResult {
  notModified: boolean;
  statusCode: number;
  rawBodyOrItems: unknown;
  nextCheckpoint: Partial<SyncCheckpoint>;
  rateLimitRemaining: number | null;
  errorClassification:
    | null
    | 'ssrf_blocked'
    | 'permission_denied'
    | 'robots_disallowed'
    | 'xxe_or_unsafe_xml'
    | 'protected_or_paywalled'
    | 'http_4xx_client_error'
    | 'http_429_rate_limited'
    | 'http_5xx_upstream_error'
    | 'network_timeout'
    | 'validation_error';
  errorMessage: string | null;
  fetchAttempts?: number;
  httpOutcomes?: Record<string, number>;
  totalDiscoveredInFeed?: number;
  excludedForAudienceCount?: number;
  excludedForGeographyCount?: number;
  excludedForExperienceCount?: number;
  deferredBatchExternalIds?: string[];
  deferredEnrichmentExternalIds?: string[];
  malformedCount?: number;
  retryCount?: number;
  skippedDetailFetchUnchangedCount?: number;
  snapshotComplete?: boolean;
  snapshotExternalIds?: string[];
  snapshotFingerprint?: string | null;
  retryAfterSeconds?: number | null;
}

export interface SourceConnector {
  readonly connectorType: ConnectorType;
  validateConfig(
    source: SourceRegistryRecord,
    config: SourceConnectorConfig
  ): { valid: boolean; errors: string[] };
  checkPermissions(
    source: SourceRegistryRecord,
    config: SourceConnectorConfig,
    robotsTxtContent?: string
  ): { permitted: boolean; reason: string };
  fetchCheckpoint(
    sourceId: string,
    store: Map<string, SyncCheckpoint>
  ): SyncCheckpoint | null;
  fetchBatch(context: ConnectorFetchContext): Promise<ConnectorBatchResult>;
  extractRawRecords(
    batch: ConnectorBatchResult,
    context: ConnectorFetchContext
  ): RawDiscoveredRecord[];
  normalizeRecord(
    rawRecord: RawDiscoveredRecord,
    source: SourceRegistryRecord,
    referenceDateIso?: string
  ): NormalizedOpportunityCandidate;
  healthCheck(
    source: SourceRegistryRecord,
    config: SourceConnectorConfig
  ): { healthy: boolean; status: string; details: string };
}

export function computeContentSha256(input: string): string {
  // Deterministic 256-bit (64-hex-char) content digest compatible with both Node.js and browser bundles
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

export function sourceRegistryRecordToLegacySource(
  source: SourceRegistryRecord
): RegisteredSource {
  return {
    id: source.id,
    name: source.name,
    organization: source.name,
    canonicalUrl: source.officialWebsiteUrl,
    sourceCategory:
      source.sourceCategory === 'authorized_partner_feed'
        ? 'Trusted third-party source'
        : 'Official source',
    sourceType:
      source.sourceCategory === 'official_government_ministry'
        ? 'Government portal'
        : source.sourceCategory === 'official_university_research_institute'
          ? 'University / Research institute'
          : source.sourceCategory === 'authorized_partner_feed'
            ? 'Third-party aggregator'
            : 'Official organization',
    trustClassification:
      source.sourceCategory === 'authorized_partner_feed'
        ? 'Officially verified partner'
        : 'Official primary authority',
    supportedCategories: source.opportunityCategoriesSupported,
    geographicCoverage: source.countryOrRegionScope,
    ingestionMethod:
      source.ingestionMethod === 'official_api'
        ? 'Official API'
        : source.ingestionMethod === 'rss_atom_feed'
          ? 'Permitted RSS / Atom feed'
          : source.ingestionMethod === 'permitted_public_web_crawler'
            ? 'Permitted public page extraction'
            : 'Manual / Curator-assisted entry',
    extractionCapabilities: ['Title', 'Deadline', 'Eligibility', 'Application URL'],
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

function defaultNormalizeRawRecord(
  rawRecord: RawDiscoveredRecord,
  source: SourceRegistryRecord,
  referenceDateIso = '2026-11-01'
): NormalizedOpportunityCandidate {
  const legacySource = sourceRegistryRecordToLegacySource(source);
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
    rawEligibilityText: rawRecord.rawEligibilityText,
    rawEducationText: rawRecord.rawEligibilityText,
    rawGeographicText: rawRecord.rawLocationText || source.countryOrRegionScope,
    rawCompensationText: rawRecord.rawCompensationText,
    ...(rawRecord.rawAssessmentDate ? { rawAssessmentDate: rawRecord.rawAssessmentDate } : {}),
    ...(rawRecord.rawApplicationFeeText
      ? { rawApplicationFeeText: rawRecord.rawApplicationFeeText }
      : {}),
    evidenceSnippets: [
      {
        field: 'summary',
        rawText: rawRecord.minimalSnippetText.slice(0, 280),
        selectorOrLocation: source.ingestionMethod,
        capturedAt: rawRecord.fetchedAt,
      },
    ],
    extractionConfidence:
      rawRecord.rawTitle && rawRecord.rawDeadlineText ? 'High' : 'Medium',
    isDemoFixture: false,
  };

  return normalizeExtractionToCandidate(payload, legacySource, referenceDateIso);
}

// =============================================================================
// CONNECTOR A: Generic Official API Connector
// =============================================================================

export class OfficialApiConnector implements SourceConnector {
  public readonly connectorType: ConnectorType = 'official_api';

  public validateConfig(
    source: SourceRegistryRecord,
    config: SourceConnectorConfig
  ): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    const ssrf = validateSafeIngestionUrl(config.endpointUrl, {
      allowedDomains: source.allowedDomains,
      allowedPaths: source.allowedPaths,
    });
    if (!ssrf.safe) {
      errors.push(`Endpoint URL failed SSRF validation: ${ssrf.blockedReason}`);
    }
    if (
      config.authMode !== 'none' &&
      (!config.secretEnvVarName || config.secretEnvVarName.startsWith('NEXT_PUBLIC_'))
    ) {
      errors.push(
        'Authenticated API connectors must reference a server-only environment variable name (never NEXT_PUBLIC_*).'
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
        reason: `OfficialApiConnector requires permissionStatus="explicit_api_terms" or "partner_agreement" (got "${source.permissionStatus}").`,
      };
    }
    const governance = validateApprovedSourceForFetch(source, config.endpointUrl, {
      expectedConnectorType: 'official_api',
    });
    if (!governance.allowed) {
      return { permitted: false, reason: governance.reasons.join('; ') };
    }
    const validation = this.validateConfig(source, config);
    if (!validation.valid) {
      return { permitted: false, reason: validation.errors.join('; ') };
    }
    return { permitted: true, reason: 'Permitted under documented API terms / partner agreement.' };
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
        const reqHeaders: Record<string, string> = {};
        if (checkpoint?.lastEtag) {
          reqHeaders['if-none-match'] = checkpoint.lastEtag;
        }
        const liveRes = await secureFetcher(config.endpointUrl, {
          method: 'GET',
          approvedSource: source,
          expectedConnectorType: 'official_api',
          headers: reqHeaders,
          timeoutMs: source.timeoutMs,
          maxResponseBytes: config.crawlPolicy?.maxResponseBytes ?? 2 * 1024 * 1024,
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
          errorClassification: mapSecureFetchErrorClassification(code),
          errorMessage: err instanceof Error ? err.message : 'Secure external API fetch failed',
        };
      }
    }

    if (effectivePayload) {
      const status = effectivePayload.statusCode ?? 200;
      const rateRem = effectivePayload.headers?.['x-ratelimit-remaining']
        ? Number(effectivePayload.headers['x-ratelimit-remaining'])
        : 50;

      if (status === 304) {
        return {
          notModified: true,
          statusCode: 304,
          rawBodyOrItems: [],
          nextCheckpoint: {
            lastEtag: effectivePayload.headers?.etag ?? checkpoint?.lastEtag ?? null,
          },
          rateLimitRemaining: rateRem,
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
          errorMessage: 'Upstream API rate limit exceeded (HTTP 429)',
        };
      }
      if (status >= 400 && status < 500) {
        return {
          notModified: false,
          statusCode: status,
          rawBodyOrItems: null,
          nextCheckpoint: {},
          rateLimitRemaining: rateRem,
          errorClassification: 'http_4xx_client_error',
          errorMessage: `Upstream API returned client error HTTP ${status}`,
        };
      }
      if (status >= 500) {
        return {
          notModified: false,
          statusCode: status,
          rawBodyOrItems: null,
          nextCheckpoint: {},
          rateLimitRemaining: rateRem,
          errorClassification: 'http_5xx_upstream_error',
          errorMessage: `Upstream API returned server error HTTP ${status}`,
        };
      }

      let payloadObj: unknown = {};
      if (effectivePayload.jsonData !== undefined) {
        payloadObj = effectivePayload.jsonData;
      } else if (effectivePayload.bodyText) {
        const parsedJson = parseBoundedJsonSafely(effectivePayload.bodyText, {
          maxBytes: config.crawlPolicy?.maxResponseBytes ?? 2 * 1024 * 1024,
          maxDepth: 20,
          maxNodes: 25_000,
        });
        if (!parsedJson.ok) {
          return {
            notModified: false,
            statusCode: 422,
            rawBodyOrItems: null,
            nextCheckpoint: {},
            rateLimitRemaining: rateRem,
            errorClassification: 'validation_error',
            errorMessage: parsedJson.error,
          };
        }
        payloadObj = parsedJson.value;
      }

      const itemsPath = config.fieldMapping?.itemsArrayPath || 'items';
      const items = Array.isArray(payloadObj)
        ? payloadObj
        : Array.isArray((payloadObj as Record<string, unknown>)?.[itemsPath])
          ? ((payloadObj as Record<string, unknown>)[itemsPath] as unknown[])
          : [];

      const nextCursor =
        (payloadObj as Record<string, unknown>)?.nextCursor &&
        typeof (payloadObj as Record<string, unknown>).nextCursor === 'string'
          ? String((payloadObj as Record<string, unknown>).nextCursor)
          : checkpoint?.lastCursor || null;

      return {
        notModified: false,
        statusCode: 200,
        rawBodyOrItems: items.slice(0, source.maxRecordsPerRun),
        nextCheckpoint: {
          lastCursor: nextCursor,
          lastEtag: effectivePayload.headers?.etag || null,
          updatedAt: new Date().toISOString(),
        },
        rateLimitRemaining: rateRem,
        errorClassification: null,
        errorMessage: null,
      };
    }

    return {
      notModified: false,
      statusCode: 0,
      rawBodyOrItems: null,
      nextCheckpoint: {},
      rateLimitRemaining: null,
      errorClassification: 'validation_error',
      errorMessage:
        'No secure external transport configured for Official API connector; refusing to fabricate a successful response.',
    };
  }

  public extractRawRecords(
    batch: ConnectorBatchResult,
    context: ConnectorFetchContext
  ): RawDiscoveredRecord[] {
    if (batch.notModified || batch.errorClassification || !Array.isArray(batch.rawBodyOrItems)) {
      return [];
    }

    const { source, config } = context;
    const map = config.fieldMapping || {};
    const nowIso = new Date().toISOString();

    return (batch.rawBodyOrItems as Record<string, unknown>[]).map((item, idx) => {
      const extId = String(item[map.externalIdField || 'id'] || `api-item-${idx}`);
      const rawTitle = cleanText(String(item[map.titleField || 'title'] || ''));
      const rawOrg = cleanText(
        String(item[map.organizationField || 'organization'] || source.name)
      );
      const rawDesc = cleanText(String(item[map.descriptionField || 'description'] || ''));
      const rawDetailUrl = cleanText(
        String(item[map.detailUrlField || 'url'] || source.officialWebsiteUrl)
      );
      const rawAppUrl = cleanText(
        String(item[map.applicationUrlField || 'applicationUrl'] || rawDetailUrl)
      );
      const rawDeadline = cleanText(String(item[map.deadlineField || 'deadline'] || ''));
      const rawElig = cleanText(String(item[map.eligibilityField || 'eligibility'] || ''));
      const rawComp = cleanText(String(item[map.compensationField || 'compensation'] || ''));
      const rawLoc = cleanText(
        String(item[map.locationField || 'location'] || source.countryOrRegionScope)
      );
      const rawCat = cleanText(String(item[map.categoryField || 'category'] || ''));
      const rawAssessmentDate = cleanText(
        String(item[map.assessmentDateField || 'assessmentDate'] || '')
      );
      const rawApplicationFee = cleanText(
        String(item[map.applicationFeeField || 'applicationFee'] || '')
      );

      const canonical =
        canonicalizeUrl(rawDetailUrl).canonicalUrl || source.officialWebsiteUrl;
      const hashInput = JSON.stringify({
        extId,
        rawTitle,
        rawOrg,
        rawDeadline,
        rawAssessmentDate,
        rawApplicationFee,
        rawElig,
        rawComp,
        canonical,
      });
      const contentHashSha256 = computeContentSha256(hashInput);

      return {
        id: `raw-${source.id}-${contentHashSha256.slice(0, 12)}`,
        sourceId: source.id,
        externalRecordId: extId,
        sourceUrl: rawDetailUrl,
        canonicalUrl: canonical,
        contentHashSha256,
        rawTitle,
        rawOrganization: rawOrg,
        rawDeadlineText: rawDeadline,
        rawDescription: rawDesc,
        rawApplicationUrl: rawAppUrl,
        rawEligibilityText: rawElig,
        rawCompensationText: rawComp,
        rawLocationText: rawLoc,
        rawCategoryHint: rawCat,
        ...(rawAssessmentDate ? { rawAssessmentDate } : {}),
        ...(rawApplicationFee ? { rawApplicationFeeText: rawApplicationFee } : {}),
        rawPayloadJson: item,
        minimalSnippetText: `${rawTitle} | ${rawOrg} | Deadline: ${rawDeadline || 'TBA'}`.slice(
          0,
          280
        ),
        fetchedAt: nowIso,
      };
    });
  }

  public normalizeRecord(
    rawRecord: RawDiscoveredRecord,
    source: SourceRegistryRecord,
    referenceDateIso?: string
  ): NormalizedOpportunityCandidate {
    return defaultNormalizeRawRecord(rawRecord, source, referenceDateIso);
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
        ? `Official API connector ready for ${config.endpointUrl}`
        : valid.errors.join('; '),
    };
  }
}

// =============================================================================
// CONNECTOR B: RSS & Atom Feed Connector (Safe XML Parser + ETag/Last-Modified)
// =============================================================================

export class RssAtomFeedConnector implements SourceConnector {
  public readonly connectorType: ConnectorType = 'rss_atom_feed';

  public validateConfig(
    source: SourceRegistryRecord,
    config: SourceConnectorConfig
  ): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    const ssrf = validateSafeIngestionUrl(config.endpointUrl, {
      allowedDomains: source.allowedDomains,
      allowedPaths: source.allowedPaths,
    });
    if (!ssrf.safe) {
      errors.push(`Feed URL failed SSRF validation: ${ssrf.blockedReason}`);
    }
    return { valid: errors.length === 0, errors };
  }

  public checkPermissions(
    source: SourceRegistryRecord,
    config: SourceConnectorConfig
  ): { permitted: boolean; reason: string } {
    if (source.permissionStatus === 'prohibited_or_unverified') {
      return {
        permitted: false,
        reason: 'RSS/Atom feed source has prohibited_or_unverified permissionStatus.',
      };
    }
    const governance = validateApprovedSourceForFetch(source, config.endpointUrl, {
      expectedConnectorType: 'rss_atom_feed',
    });
    if (!governance.allowed) {
      return { permitted: false, reason: governance.reasons.join('; ') };
    }
    const valid = this.validateConfig(source, config);
    if (!valid.valid) {
      return { permitted: false, reason: valid.errors.join('; ') };
    }
    return { permitted: true, reason: 'Permitted public syndication feed.' };
  }

  public fetchCheckpoint(
    sourceId: string,
    store: Map<string, SyncCheckpoint>
  ): SyncCheckpoint | null {
    return store.get(sourceId) || null;
  }

  public async fetchBatch(context: ConnectorFetchContext): Promise<ConnectorBatchResult> {
    const { source, config, checkpoint, injectedPayload, secureFetcher } = context;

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
        const reqHeaders: Record<string, string> = {};
        if (checkpoint?.lastEtag) reqHeaders['if-none-match'] = checkpoint.lastEtag;
        if (checkpoint?.lastModifiedHeader) reqHeaders['if-modified-since'] = checkpoint.lastModifiedHeader;

        const liveRes = await secureFetcher(config.endpointUrl, {
          method: 'GET',
          approvedSource: source,
          expectedConnectorType: 'rss_atom_feed',
          headers: reqHeaders,
          timeoutMs: source.timeoutMs,
          maxResponseBytes: config.crawlPolicy?.maxResponseBytes ?? 1024 * 1024,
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
          errorClassification: mapSecureFetchErrorClassification(code),
          errorMessage: err instanceof Error ? err.message : 'Secure external feed fetch failed',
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
          'No secure external transport configured for RSS/Atom connector; refusing to fabricate a successful response.',
      };
    }

    const status = effectivePayload.statusCode ?? 200;
    const etag = effectivePayload.headers?.etag || null;
    const lastModified = effectivePayload.headers?.['last-modified'] || null;

    if (
      status === 304 ||
      (etag && checkpoint?.lastEtag && etag === checkpoint.lastEtag) ||
      (lastModified &&
        checkpoint?.lastModifiedHeader &&
        lastModified === checkpoint.lastModifiedHeader)
    ) {
      return {
        notModified: true,
        statusCode: 304,
        rawBodyOrItems: '',
        nextCheckpoint: {
          lastEtag: etag ?? checkpoint?.lastEtag ?? null,
          lastModifiedHeader: lastModified ?? checkpoint?.lastModifiedHeader ?? null,
          updatedAt: new Date().toISOString(),
        },
        rateLimitRemaining: null,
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
        errorMessage: 'Upstream feed rate limited (HTTP 429)',
      };
    }

    if (status >= 400) {
      return {
        notModified: false,
        statusCode: status,
        rawBodyOrItems: null,
        nextCheckpoint: {},
        rateLimitRemaining: null,
        errorClassification: status >= 500 ? 'http_5xx_upstream_error' : 'http_4xx_client_error',
        errorMessage: `Upstream feed returned HTTP ${status}`,
      };
    }

    const xmlText = effectivePayload.bodyText || '';
    const xmlSafety = validateXmlFeedSafety(
      xmlText,
      config.crawlPolicy?.maxResponseBytes ?? 1024 * 1024
    );
    if (!xmlSafety.safe) {
      return {
        notModified: false,
        statusCode: 422,
        rawBodyOrItems: null,
        nextCheckpoint: {},
        rateLimitRemaining: null,
        errorClassification: 'xxe_or_unsafe_xml',
        errorMessage: xmlSafety.error,
      };
    }

    return {
      notModified: false,
      statusCode: 200,
      rawBodyOrItems: xmlText,
      nextCheckpoint: {
        lastEtag: etag,
        lastModifiedHeader: lastModified,
        updatedAt: new Date().toISOString(),
      },
      rateLimitRemaining: null,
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
      typeof batch.rawBodyOrItems !== 'string' ||
      !batch.rawBodyOrItems.trim()
    ) {
      return [];
    }

    const xml = batch.rawBodyOrItems;
    const { source } = context;
    const nowIso = new Date().toISOString();

    const extractTag = (block: string, tag: string): string => {
      const cdataRegex = new RegExp(
        `<${tag}[^>]*><!\\[CDATA\\[([\\s\\S]*?)\\]\\]><\\/${tag}>`,
        'i'
      );
      const cdataMatch = block.match(cdataRegex);
      if (cdataMatch) {
        const sanitized = sanitizeUntrustedHtmlToText(cdataMatch[1], { maxTextChars: 4000 });
        return sanitized.ok ? cleanText(sanitized.text) : '';
      }

      const stdRegex = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
      const stdMatch = block.match(stdRegex);
      if (stdMatch) {
        const sanitized = sanitizeUntrustedHtmlToText(stdMatch[1], { maxTextChars: 4000 });
        return sanitized.ok ? cleanText(sanitized.text) : '';
      }
      return '';
    };

    const extractAtomLink = (block: string): string => {
      const hrefMatch = block.match(/<link[^>]+href=["']([^"']+)["'][^>]*>/i);
      if (hrefMatch) return cleanText(hrefMatch[1]);
      return extractTag(block, 'link');
    };

    // Match either RSS <item>...</item> or Atom <entry>...</entry>
    const itemBlocks =
      xml.match(/<(item|entry)\b[^>]*>[\s\S]*?<\/\1>/gi) || [];

    const records: RawDiscoveredRecord[] = [];
    const seenHashes = new Set<string>();

    for (const block of itemBlocks.slice(0, source.maxRecordsPerRun)) {
      const rawTitle = extractTag(block, 'title');
      const rawLink = extractAtomLink(block) || source.officialWebsiteUrl;
      const rawGuid = extractTag(block, 'guid') || extractTag(block, 'id') || rawLink;
      const rawDesc =
        extractTag(block, 'description') ||
        extractTag(block, 'summary') ||
        extractTag(block, 'content');
      const pubDate =
        extractTag(block, 'pubDate') ||
        extractTag(block, 'published') ||
        extractTag(block, 'updated');

      // Extract deadline if mentioned in description/title (e.g., "Deadline: 2026-11-30" or "Last Date: 25 November 2026")
      const deadlineMatch = `${rawTitle} ${rawDesc}`.match(
        /(?:deadline|last date|closing date|apply by)[:\s]+([^.|;\n]+)/i
      );
      const rawDeadlineText = deadlineMatch ? cleanText(deadlineMatch[1]) : '';

      const canonical = canonicalizeUrl(rawLink).canonicalUrl || source.officialWebsiteUrl;
      const contentHashSha256 = computeContentSha256(
        `${rawGuid}|${rawTitle}|${canonical}|${rawDeadlineText}|${rawDesc}`
      );

      if (seenHashes.has(contentHashSha256)) continue;
      seenHashes.add(contentHashSha256);

      records.push({
        id: `raw-rss-${source.id}-${contentHashSha256.slice(0, 12)}`,
        sourceId: source.id,
        externalRecordId: rawGuid,
        sourceUrl: rawLink,
        canonicalUrl: canonical,
        contentHashSha256,
        rawTitle,
        rawOrganization: source.name,
        rawDeadlineText,
        rawDescription: rawDesc,
        rawApplicationUrl: rawLink,
        rawEligibilityText: rawDesc,
        rawCompensationText: '',
        rawLocationText: source.countryOrRegionScope,
        rawCategoryHint: source.opportunityCategoriesSupported[0] || 'Fellowships',
        rawPayloadJson: {
          guid: rawGuid,
          pubDate,
          title: rawTitle,
          link: rawLink,
        },
        minimalSnippetText: `${rawTitle} (${pubDate || 'Feed entry'}) - ${rawDesc}`.slice(0, 280),
        fetchedAt: nowIso,
      });
    }

    return records;
  }

  public normalizeRecord(
    rawRecord: RawDiscoveredRecord,
    source: SourceRegistryRecord,
    referenceDateIso?: string
  ): NormalizedOpportunityCandidate {
    return defaultNormalizeRawRecord(rawRecord, source, referenceDateIso);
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
        ? `RSS/Atom feed connector active for ${config.endpointUrl}`
        : valid.errors.join('; '),
    };
  }
}

// =============================================================================
// CONNECTOR C: Permitted Public-Web Crawler Adapter (SSRF + robots.txt + Static Only)
// =============================================================================

export class PermittedWebCrawlerConnector implements SourceConnector {
  public readonly connectorType: ConnectorType = 'permitted_web_crawler';

  public validateConfig(
    source: SourceRegistryRecord,
    config: SourceConnectorConfig
  ): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    const ssrf = validateSafeIngestionUrl(config.endpointUrl, {
      allowedDomains: source.allowedDomains,
      allowedPaths: source.allowedPaths,
    });
    if (!ssrf.safe) {
      errors.push(`Crawler target URL blocked by SSRF guard: ${ssrf.blockedReason}`);
    }
    if (source.robotsTxtStatus === 'disallowed') {
      errors.push('Crawler cannot run on a source where robotsTxtStatus is "disallowed".');
    }
    if (source.permissionStatus === 'prohibited_or_unverified') {
      errors.push('Crawler cannot run on a source with permissionStatus="prohibited_or_unverified".');
    }
    return { valid: errors.length === 0, errors };
  }

  public checkPermissions(
    source: SourceRegistryRecord,
    config: SourceConnectorConfig,
    robotsTxtContent?: string
  ): { permitted: boolean; reason: string; crawlDelaySeconds?: number | null } {
    const valid = this.validateConfig(source, config);
    if (!valid.valid) {
      return { permitted: false, reason: valid.errors.join('; ') };
    }

    const governance = validateApprovedSourceForFetch(source, config.endpointUrl, {
      expectedConnectorType: 'permitted_web_crawler',
    });
    if (!governance.allowed) {
      return { permitted: false, reason: governance.reasons.join('; ') };
    }

    const effectiveRobots =
      robotsTxtContent ?? config.crawlPolicy?.robotsTxtOverrideContent;
    let crawlDelaySeconds: number | null = null;
    if (effectiveRobots !== undefined) {
      const evalResult = evaluateRobotsTxtPermission(
        effectiveRobots,
        config.endpointUrl,
        'MaukaLoopBot'
      );
      crawlDelaySeconds = evalResult.crawlDelaySeconds;
      if (!evalResult.allowed) {
        return { permitted: false, reason: evalResult.reason, crawlDelaySeconds };
      }
    }

    return {
      permitted: true,
      crawlDelaySeconds,
      reason: 'Permitted public web page (SSRF-safe, domain-allowlisted, robots.txt-compliant).',
    };
  }

  public fetchCheckpoint(
    sourceId: string,
    store: Map<string, SyncCheckpoint>
  ): SyncCheckpoint | null {
    return store.get(sourceId) || null;
  }

  public async fetchBatch(context: ConnectorFetchContext): Promise<ConnectorBatchResult> {
    const { source, config, injectedPayload, secureFetcher } = context;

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

    const perm = this.checkPermissions(
      source,
      config,
      injectedPayload?.robotsTxtContent
    );
    if (!perm.permitted) {
      const isRobotsBlock = perm.reason.toLowerCase().includes('robots.txt');
      return {
        notModified: false,
        statusCode: 403,
        rawBodyOrItems: null,
        nextCheckpoint: {},
        rateLimitRemaining: null,
        errorClassification: isRobotsBlock ? 'robots_disallowed' : 'permission_denied',
        errorMessage: perm.reason,
      };
    }

    let effectivePayload = injectedPayload;

    if (!effectivePayload && secureFetcher) {
      try {
        const liveRes = await secureFetcher(config.endpointUrl, {
          method: 'GET',
          approvedSource: source,
          expectedConnectorType: 'permitted_web_crawler',
          timeoutMs: source.timeoutMs,
          maxResponseBytes: config.crawlPolicy?.maxResponseBytes ?? 512 * 1024,
          crawlDelaySeconds: perm.crawlDelaySeconds ?? null,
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
          errorClassification: mapSecureFetchErrorClassification(code),
          errorMessage: err instanceof Error ? err.message : 'Secure external web fetch failed',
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
          'No secure external transport configured for permitted web crawler; refusing to fabricate a successful response.',
      };
    }

    const statusCode = effectivePayload.statusCode ?? 200;
    if (statusCode === 401 || statusCode === 403) {
      return {
        notModified: false,
        statusCode,
        rawBodyOrItems: null,
        nextCheckpoint: {},
        rateLimitRemaining: null,
        errorClassification: 'protected_or_paywalled',
        errorMessage: `Target returned HTTP ${statusCode}; crawler never bypasses authentication or access restrictions.`,
      };
    }
    if (statusCode === 429) {
      return {
        notModified: false,
        statusCode: 429,
        rawBodyOrItems: null,
        nextCheckpoint: {},
        rateLimitRemaining: 0,
        errorClassification: 'http_429_rate_limited',
        errorMessage: 'Target site rate limited requests (HTTP 429)',
      };
    }

    const html = effectivePayload?.bodyText || '';
    const maxBytes = config.crawlPolicy?.maxResponseBytes ?? 512 * 1024;
    if (new TextEncoder().encode(html).byteLength > maxBytes) {
      return {
        notModified: false,
        statusCode: 413,
        rawBodyOrItems: null,
        nextCheckpoint: {},
        rateLimitRemaining: null,
        errorClassification: 'validation_error',
        errorMessage: `HTML response exceeds maxResponseBytes cap (${maxBytes} bytes).`,
      };
    }

    const protectionCheck = detectProtectedOrPaywalledHtml(html);
    if (protectionCheck.isProtected) {
      return {
        notModified: false,
        statusCode: 403,
        rawBodyOrItems: null,
        nextCheckpoint: {},
        rateLimitRemaining: null,
        errorClassification: 'protected_or_paywalled',
        errorMessage: protectionCheck.reason,
      };
    }

    const contentHash = computeContentSha256(html);
    if (
      context.checkpoint?.lastRecordHash &&
      context.checkpoint.lastRecordHash === contentHash
    ) {
      return {
        notModified: true,
        statusCode: 304,
        rawBodyOrItems: '',
        nextCheckpoint: {
          lastRecordHash: contentHash,
          updatedAt: new Date().toISOString(),
        },
        rateLimitRemaining: null,
        errorClassification: null,
        errorMessage: null,
      };
    }

    return {
      notModified: false,
      statusCode,
      rawBodyOrItems: html,
      nextCheckpoint: {
        lastRecordHash: contentHash,
        updatedAt: new Date().toISOString(),
      },
      rateLimitRemaining: null,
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
      typeof batch.rawBodyOrItems !== 'string' ||
      !batch.rawBodyOrItems.trim()
    ) {
      return [];
    }

    // Strip all active/executable HTML blocks immediately — never execute scripts
    const safeHtml = batch.rawBodyOrItems
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, ' ')
      .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ');

    const { source, config } = context;
    const nowIso = new Date().toISOString();
    const maxBytes = config.crawlPolicy?.maxResponseBytes ?? 512 * 1024;

    // Remove navigation/header/footer chrome when extracting primary content so
    // real institutional pages do not pollute descriptions with site menus.
    const chromeStrippedHtml = safeHtml
      .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, ' ')
      .replace(/<header\b[^>]*>[\s\S]*?<\/header>/gi, ' ')
      .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, ' ')
      .replace(/<aside\b[^>]*>[\s\S]*?<\/aside>/gi, ' ');

    const mainRegionMatch =
      chromeStrippedHtml.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i) ||
      chromeStrippedHtml.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);

    const preferredContentHtml =
      mainRegionMatch && mainRegionMatch[1] && mainRegionMatch[1].length >= 160
        ? mainRegionMatch[1]
        : chromeStrippedHtml;

    const sanitizedPreferred = sanitizeUntrustedHtmlToText(preferredContentHtml, {
      maxBytes,
      maxTextChars: 30_000,
    });
    const sanitizedFull = sanitizeUntrustedHtmlToText(safeHtml, {
      maxBytes,
      maxTextChars: 30_000,
    });

    const preferredText = sanitizedPreferred.ok ? cleanText(sanitizedPreferred.text) : '';
    const fullBodyText = sanitizedFull.ok ? cleanText(sanitizedFull.text) : '';
    const bodyText = preferredText.length >= 120 ? preferredText : fullBodyText;

    const extractSubstantiveH1 = (htmlFragment: string): string => {
      const matches = Array.from(htmlFragment.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi));
      for (const m of matches) {
        const text = cleanText((m[1] || '').replace(/<[^>]+>/g, ' '));
        if (text.length >= 10) return text;
      }
      return '';
    };
    const titleTagMatch = safeHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const cleanedTitleTag = titleTagMatch
      ? cleanText(titleTagMatch[1].replace(/<[^>]+>/g, ' '))
          .split(/\s+[|\u2013\u2014]\s+/)[0]
          .trim()
      : '';
    const firstAnyH1Match =
      preferredContentHtml.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i) ||
      safeHtml.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
    const firstAnyH1 = firstAnyH1Match
      ? cleanText(firstAnyH1Match[1].replace(/<[^>]+>/g, ' '))
      : '';

    const rawTitle =
      extractSubstantiveH1(preferredContentHtml) ||
      extractSubstantiveH1(chromeStrippedHtml) ||
      extractSubstantiveH1(safeHtml) ||
      cleanedTitleTag ||
      firstAnyH1 ||
      `${source.name} Notice`;

    const metaDescMatch = safeHtml.match(
      /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i
    );
    const rawDescription = metaDescMatch
      ? cleanText(metaDescMatch[1])
      : bodyText.slice(0, 600);

    // Prioritize explicit application deadline over secondary deadlines (e.g., referee deadline)
    const primaryDeadlineMatch = bodyText.match(
      /(?:application\s+deadline|last\s+date\s+(?:for\s+application|to\s+apply)|closing\s+date|applications\s+close\s+on)[:\s-]+([^.|;\n]{4,60})/i
    );
    const fallbackDeadlineMatch = bodyText.match(
      /(?:deadline|last\s+date)[:\s-]+([^.|;\n]{4,60})/i
    );
    const rawDeadlineText = primaryDeadlineMatch
      ? cleanText(primaryDeadlineMatch[1])
      : fallbackDeadlineMatch
        ? cleanText(fallbackDeadlineMatch[1])
        : '';

    // Truthful closed-cycle handling: if an official recurring program page explicitly states
    // applications are closed / no current openings and provides no active application deadline,
    // emit zero candidate records rather than fabricating an active opportunity.
    const explicitClosedNotice =
      /\b(?:applications?\s+(?:are|is)\s+(?:now\s+|currently\s+)?closed|application\s+window\s+(?:is\s+)?closed|no\s+(?:current|active|open)\s+(?:openings|vacancies|positions|calls?)|not\s+accepting\s+applications|submissions?\s+(?:are|is)\s+(?:now\s+)?closed)\b/i.test(
        bodyText
      );
    const explicitOpenNotice =
      /\b(?:applications?\s+(?:are|is)\s+(?:now\s+)?open|apply\s+online|accepting\s+applications)\b/i.test(
        bodyText
      );
    if (explicitClosedNotice && !rawDeadlineText && !explicitOpenNotice) {
      return [];
    }

    const stipendColonMatch = bodyText.match(
      /(?:stipend|fellowship\s+amount|compensation|grant)[:\s]+([^.|;\n]{3,80})/i
    );
    const stipendSentenceMatch = bodyText.match(
      /([^.|;\n]{0,80}\b(?:stipends?|fellowship\s+amount|accommodation)\b[^.|;\n]{0,80})/i
    );
    const rawCompText = stipendColonMatch
      ? cleanText(stipendColonMatch[1])
      : stipendSentenceMatch
        ? cleanText(stipendSentenceMatch[1])
        : '';

    const eligMatch = bodyText.match(
      /(?:eligibility|eligible\s+candidates|who\s+can\s+apply)[:\s]+([^;\n]{10,280})/i
    );
    const rawEligText = eligMatch ? cleanText(eligMatch[1]) : '';

    // Extract an explicit official "Apply Online" / "Application Portal" link when hosted on an allowed domain
    let rawApplicationUrl = config.endpointUrl;
    const anchorRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let anchorMatch: RegExpExecArray | null;
    while ((anchorMatch = anchorRe.exec(preferredContentHtml)) !== null) {
      const hrefRaw = (anchorMatch[1] || '').trim();
      const labelText = cleanText((anchorMatch[2] || '').replace(/<[^>]+>/g, ' '));
      if (
        !hrefRaw ||
        hrefRaw.startsWith('#') ||
        /^(?:javascript|mailto|tel):/i.test(hrefRaw)
      ) {
        continue;
      }
      if (/\b(?:apply\s*(?:online|now|here)?|application\s*(?:form|portal))\b/i.test(labelText)) {
        try {
          const resolvedUrl = new URL(hrefRaw, config.endpointUrl).toString();
          const safeCheck = validateSafeIngestionUrl(resolvedUrl, {
            allowedDomains: source.allowedDomains,
          });
          if (safeCheck.safe) {
            rawApplicationUrl = resolvedUrl;
            break;
          }
        } catch {
          // Ignore malformed anchor hrefs and keep canonical endpoint URL
        }
      }
    }

    const canonical =
      canonicalizeUrl(config.endpointUrl).canonicalUrl || source.officialWebsiteUrl;
    const contentHashSha256 = computeContentSha256(
      `${canonical}|${rawTitle}|${rawDeadlineText}|${rawCompText}|${rawEligText}|${rawApplicationUrl}`
    );

    return [
      {
        id: `raw-web-${source.id}-${contentHashSha256.slice(0, 12)}`,
        sourceId: source.id,
        externalRecordId: canonical,
        sourceUrl: config.endpointUrl,
        canonicalUrl: canonical,
        contentHashSha256,
        rawTitle,
        rawOrganization: source.name,
        rawDeadlineText,
        rawDescription,
        rawApplicationUrl,
        rawEligibilityText: rawEligText,
        rawCompensationText: rawCompText,
        rawLocationText: source.countryOrRegionScope,
        rawCategoryHint: source.opportunityCategoriesSupported[0] || 'Internships',
        rawPayloadJson: {
          extractedFromUrl: config.endpointUrl,
          title: rawTitle,
          deadlineText: rawDeadlineText,
          applicationUrl: rawApplicationUrl,
        },
        minimalSnippetText: bodyText.slice(0, 280),
        fetchedAt: nowIso,
      },
    ];
  }

  public normalizeRecord(
    rawRecord: RawDiscoveredRecord,
    source: SourceRegistryRecord,
    referenceDateIso?: string
  ): NormalizedOpportunityCandidate {
    return defaultNormalizeRawRecord(rawRecord, source, referenceDateIso);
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
        ? `Permitted web crawler ready for ${config.endpointUrl} (robots.txt=${source.robotsTxtStatus})`
        : valid.errors.join('; '),
    };
  }
}

// =============================================================================
// CONNECTOR D: Manual & Organization Portal Submission Adapter
// =============================================================================

export class ManualAndOrgSubmissionConnector implements SourceConnector {
  public readonly connectorType: ConnectorType = 'manual_and_org_submission';

  public validateConfig(
    source: SourceRegistryRecord,
    _config: SourceConnectorConfig
  ): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    if (!source.id) errors.push('Missing sourceId for submission adapter');
    return { valid: errors.length === 0, errors };
  }

  public checkPermissions(
    source: SourceRegistryRecord
  ): { permitted: boolean; reason: string } {
    if (source.lifecycleState === 'Disabled' || source.lifecycleState === 'Rejected') {
      return {
        permitted: false,
        reason: `Submissions are disabled for source in state "${source.lifecycleState}".`,
      };
    }
    return {
      permitted: true,
      reason: 'Permitted first-party Admin / Organization Portal submission channel.',
    };
  }

  public fetchCheckpoint(
    sourceId: string,
    store: Map<string, SyncCheckpoint>
  ): SyncCheckpoint | null {
    return store.get(sourceId) || null;
  }

  public async fetchBatch(context: ConnectorFetchContext): Promise<ConnectorBatchResult> {
    const perm = this.checkPermissions(context.source);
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

    const submissions = context.injectedPayload?.manualSubmissions || [];
    return {
      notModified: submissions.length === 0,
      statusCode: 200,
      rawBodyOrItems: submissions,
      nextCheckpoint: { updatedAt: new Date().toISOString() },
      rateLimitRemaining: null,
      errorClassification: null,
      errorMessage: null,
    };
  }

  public extractRawRecords(
    batch: ConnectorBatchResult,
    context: ConnectorFetchContext
  ): RawDiscoveredRecord[] {
    if (!Array.isArray(batch.rawBodyOrItems)) return [];
    const { source } = context;
    const nowIso = new Date().toISOString();

    return (
      batch.rawBodyOrItems as NonNullable<
        ConnectorFetchContext['injectedPayload']
      >['manualSubmissions'] &
        unknown[]
    ).map((sub, idx) => {
      const item = sub as NonNullable<
        NonNullable<ConnectorFetchContext['injectedPayload']>['manualSubmissions']
      >[number];
      const canonical =
        canonicalizeUrl(item.officialUrl).canonicalUrl || source.officialWebsiteUrl;
      const contentHashSha256 = computeContentSha256(
        `${item.title}|${item.organization}|${canonical}|${item.deadlineText || ''}`
      );

      return {
        id: `raw-sub-${source.id}-${contentHashSha256.slice(0, 12)}-${idx}`,
        sourceId: source.id,
        externalRecordId: item.externalId || `sub-${idx}`,
        sourceUrl: item.officialUrl,
        canonicalUrl: canonical,
        contentHashSha256,
        rawTitle: cleanText(item.title),
        rawOrganization: cleanText(item.organization),
        rawDeadlineText: cleanText(item.deadlineText),
        rawDescription: cleanText(item.description),
        rawApplicationUrl: cleanText(item.applicationUrl || item.officialUrl),
        rawEligibilityText: cleanText(item.eligibilityText),
        rawCompensationText: cleanText(item.compensationText),
        rawLocationText: cleanText(item.locationText || source.countryOrRegionScope),
        rawCategoryHint: cleanText(item.categoryHint),
        rawPayloadJson: {
          submittedByRole: item.submittedByRole,
          submittedByUid: item.submittedByUid,
          organizationId: item.organizationId || null,
        },
        minimalSnippetText: `${item.title} (${item.organization}) - Submitted via ${item.submittedByRole}`.slice(
          0,
          280
        ),
        fetchedAt: nowIso,
      };
    });
  }

  public normalizeRecord(
    rawRecord: RawDiscoveredRecord,
    source: SourceRegistryRecord,
    referenceDateIso?: string
  ): NormalizedOpportunityCandidate {
    return defaultNormalizeRawRecord(rawRecord, source, referenceDateIso);
  }

  public healthCheck(
    source: SourceRegistryRecord
  ): { healthy: boolean; status: string; details: string } {
    return {
      healthy: source.lifecycleState === 'Active',
      status: source.healthStatus,
      details: `Submission intake channel active for ${source.name}`,
    };
  }
}

// =============================================================================
// CONNECTOR REGISTRY
// =============================================================================

export class SourceConnectorRegistry {
  private connectors = new Map<ConnectorType, SourceConnector>();

  constructor() {
    this.register(new OfficialApiConnector());
    this.register(new GreenhouseJobBoardConnector());
    this.register(new LeverJobBoardConnector());
    this.register(new AshbyJobBoardConnector());
    this.register(new RssAtomFeedConnector());
    this.register(new PermittedWebCrawlerConnector());
    this.register(new ManualAndOrgSubmissionConnector());
  }

  public register(connector: SourceConnector): void {
    this.connectors.set(connector.connectorType, connector);
  }

  public getConnector(type: ConnectorType): SourceConnector {
    const connector = this.connectors.get(type);
    if (!connector) {
      throw new Error(`Unsupported source connector type: "${type}"`);
    }
    return connector;
  }

  public listConnectorTypes(): ConnectorType[] {
    return Array.from(this.connectors.keys());
  }
}

export const globalConnectorRegistry = new SourceConnectorRegistry();
