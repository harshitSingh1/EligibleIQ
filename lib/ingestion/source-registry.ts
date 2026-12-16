/**
 * MaukaLoop — Opportunity Source Registry & Governance State Machine (Prompt 21, Sections 4 & 5)
 *
 * Implements:
 * 1. 24-field structured SourceRegistryRecord
 * 2. 7 Source Lifecycle States: Draft, Pending Verification, Active, Paused, Degraded, Disabled, Rejected
 * 3. 6-Category Configurable Source Taxonomy (data-driven, extensible at runtime via Admin Console)
 * 4. Source Verification Procedures:
 *    - URL & canonical domain normalization
 *    - Suspicious redirect / domain mismatch detection
 *    - Duplicate domain / endpoint detection
 *    - Official API docs / partner authorization evidence enforcement
 *    - robots.txt & terms permission recording
 *    - Immutable source audit history
 */

import { OpportunityCategory } from '@/lib/opportunities-data';
import { canonicalizeUrl, cleanText } from '@/lib/ingestion/normalization';
import { INITIAL_REGISTERED_SOURCES } from '@/lib/ingestion/ingestion-data';
import { RegisteredSource } from '@/lib/ingestion/ingestion-types';
import {
  classifyIpAddressSafety,
  validateSafeIngestionUrl,
} from '@/lib/ingestion/connectors/ssrf-and-robots-guard';

export type SourceLifecycleState =
  | 'Draft'
  | 'Pending Verification'
  | 'Active'
  | 'Paused'
  | 'Degraded'
  | 'Disabled'
  | 'Rejected';

export type SourceAcquisitionMethod =
  | 'official_api'
  | 'authorized_partner_feed'
  | 'permitted_public_web_crawler'
  | 'rss_atom_feed'
  | 'manual_submission'
  | 'organization_portal_submission'
  | 'admin_created';

export type SourceAcquisitionClassification =
  | 'official_api'
  | 'authorized_partner_feed'
  | 'rss_atom_xml'
  | 'permitted_public_html'
  | 'official_pdf_circulars'
  | 'manual_editorial_discovery'
  | 'organization_submission'
  | 'restricted_account_based';

export type SourceEndpointConfidence =
  | 'established_official'
  | 'homepage_only_unresolved'
  | 'login_gated_restricted';

export type SourceTaxonomyCategorySlug =
  | 'official_government_ministry'
  | 'official_university_research_institute'
  | 'official_corporate_foundation_csr'
  | 'authorized_partner_feed'
  | 'verified_organizer_portal'
  | 'public_rss_structured_feed';

export type SourcePermissionStatus =
  | 'explicit_api_terms'
  | 'partner_agreement'
  | 'public_rss_feed'
  | 'robots_txt_permitted'
  | 'organization_self_submitted'
  | 'prohibited_or_unverified';

export type SourceVerificationStatus =
  | 'unverified'
  | 'pending_verification'
  | 'verified'
  | 'rejected';

export type SourceHealthState =
  | 'healthy'
  | 'degraded'
  | 'failing'
  | 'paused'
  | 'never_checked';

export type SourceFreshnessState =
  | 'fresh'
  | 'stale'
  | 'expired_check'
  | 'unchecked';

export interface SourceTaxonomyCategoryDefinition {
  slug: SourceTaxonomyCategorySlug;
  label: string;
  description: string;
  defaultAcquisitionMethods: SourceAcquisitionMethod[];
  requiresExplicitEvidenceUrls: boolean;
  requiresRobotsTxtCheck: boolean;
  defaultPollingIntervalMinutes: number;
  defaultRateLimitPerMinute: number;
  examplesDescription: string;
}

/**
 * Section 5: 6-Category Configurable Source Taxonomy
 * Stored as data so new sources can be added via Admin UI/API without code changes.
 */
export const DEFAULT_SOURCE_TAXONOMY_DEFINITIONS: SourceTaxonomyCategoryDefinition[] = [
  {
    slug: 'official_government_ministry',
    label: '1. Official Government & Public-Sector Sources',
    description:
      'Ministry portals, national scholarship portals, government internship & apprenticeship portals, public research bodies, and official public notice feeds.',
    defaultAcquisitionMethods: ['rss_atom_feed', 'permitted_public_web_crawler', 'official_api'],
    requiresExplicitEvidenceUrls: false,
    requiresRobotsTxtCheck: true,
    defaultPollingIntervalMinutes: 720,
    defaultRateLimitPerMinute: 6,
    examplesDescription: 'National labs, ministries, public-sector science & technical education portals (.gov.in / .nic.in).',
  },
  {
    slug: 'official_university_research_institute',
    label: '2. Official University, Institute & Research Lab Sources',
    description:
      'University research internship pages, summer fellowship announcements, lab openings, academic conferences, and student competitions.',
    defaultAcquisitionMethods: ['permitted_public_web_crawler', 'rss_atom_feed', 'manual_submission'],
    requiresExplicitEvidenceUrls: false,
    requiresRobotsTxtCheck: true,
    defaultPollingIntervalMinutes: 1440,
    defaultRateLimitPerMinute: 5,
    examplesDescription: 'IIT/IISc/NIT research portals, national summer fellowship pages, and academic society notices.',
  },
  {
    slug: 'official_corporate_foundation_csr',
    label: '3. Official Corporate, Foundation & CSR Sources',
    description:
      'Company student programs, early-career internships, fellowships, foundation grants, innovation challenges, and open-source programs.',
    defaultAcquisitionMethods: ['official_api', 'permitted_public_web_crawler', 'rss_atom_feed'],
    requiresExplicitEvidenceUrls: false,
    requiresRobotsTxtCheck: true,
    defaultPollingIntervalMinutes: 360,
    defaultRateLimitPerMinute: 10,
    examplesDescription: 'Official engineering career portals, corporate fellowships, and philanthropic foundation programs.',
  },
  {
    slug: 'authorized_partner_feed',
    label: '4. Authorized Partner & Ecosystem Feeds',
    description:
      'Approved partner APIs, structured JSON/XML feeds, campus partner submissions, and authorized event/competition feeds.',
    defaultAcquisitionMethods: ['authorized_partner_feed', 'official_api'],
    requiresExplicitEvidenceUrls: true,
    requiresRobotsTxtCheck: false,
    defaultPollingIntervalMinutes: 360,
    defaultRateLimitPerMinute: 20,
    examplesDescription: 'Partner ecosystems with documented API terms or signed syndication authorization.',
  },
  {
    slug: 'verified_organizer_portal',
    label: '5. Verified Organizer Portal Sources',
    description:
      'Organizations registered and verified inside MaukaLoop that submit and maintain opportunities directly through the Organization Portal.',
    defaultAcquisitionMethods: ['organization_portal_submission'],
    requiresExplicitEvidenceUrls: false,
    requiresRobotsTxtCheck: false,
    defaultPollingIntervalMinutes: 1440,
    defaultRateLimitPerMinute: 30,
    examplesDescription: 'Verified universities, research labs, NGOs, and companies using MaukaLoop Organization Portal.',
  },
  {
    slug: 'public_rss_structured_feed',
    label: '6. Public RSS, Atom & Structured Feeds',
    description:
      'Publicly published syndication feeds (RSS 2.0 / Atom) and structured public announcements intended for programmatic consumption.',
    defaultAcquisitionMethods: ['rss_atom_feed'],
    requiresExplicitEvidenceUrls: false,
    requiresRobotsTxtCheck: true,
    defaultPollingIntervalMinutes: 360,
    defaultRateLimitPerMinute: 12,
    examplesDescription: 'Official RSS/Atom XML feeds with ETag and Last-Modified support.',
  },
];

/**
 * Section 4.1: Complete 24-Field Source Registry Record
 */
export interface SourceRegistryRecord {
  id: string;
  name: string;
  slug: string;
  sourceType: SourceTaxonomyCategorySlug;
  sourceCategory: SourceTaxonomyCategorySlug;
  ingestionMethod: SourceAcquisitionMethod;
  ownerOrganizationId: string | null;
  officialWebsiteUrl: string;
  sourceEndpointUrl: string;
  canonicalDomain: string;
  allowedDomains: string[];
  allowedPaths?: string[];
  countryOrRegionScope: 'Pan-India' | 'Regional (India)' | 'Global (Open to India)';
  opportunityCategoriesSupported: OpportunityCategory[];
  educationLevelsSupported: string[];
  permissionStatus: SourcePermissionStatus;
  permissionBasis: string;
  robotsTxtStatus: 'permitted' | 'disallowed' | 'not_applicable' | 'unreachable' | 'unverified';
  termsNotes: string;
  attributionRequirement: string;
  evidenceUrls: string[];
  verificationStatus: SourceVerificationStatus;
  lifecycleState: SourceLifecycleState;
  healthStatus: SourceHealthState;
  freshnessStatus: SourceFreshnessState;
  pollingIntervalMinutes: number;
  rateLimitPerMinute: number;
  timeoutMs: number;
  maxRecordsPerRun: number;
  lastSyncAt: string | null;
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastErrorSummary: string | null;
  consecutiveFailures: number;
  createdBy: string;
  verifiedBy: string | null;
  createdAt: string;
  updatedAt: string;
  masterCandidateId?: string | null;
  candidateGroup?: string | null;
  acquisitionClassification?: SourceAcquisitionClassification | null;
  endpointConfidence?: SourceEndpointConfidence | null;
  accessRestrictions?: string | null;
  officialApiDocsUrl?: string | null;
  usageTermsUrl?: string | null;
  employerRestrictions?: string | null;
  permittedAcquisitionScope?: string | null;
  permittedDisplayScope?: string | null;
  permissionReviewedAt?: string | null;
  ownerReviewNotes?: string | null;
}

/**
 * Computes a deterministic, Firestore-safe source document ID from either a
 * canonical Master Library candidate ID or canonical endpoint URL + name.
 */
export function computeDeterministicSourceId(params: {
  candidateId?: string | null;
  name: string;
  canonicalEndpointUrl: string;
}): string {
  if (params.candidateId && params.candidateId.trim()) {
    const cleanCand = params.candidateId
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 96);
    if (cleanCand) {
      return `src-${cleanCand}`;
    }
  }

  const endNorm = normalizeSourceDomainAndUrl(params.canonicalEndpointUrl);
  const basis = endNorm.isValid
    ? endNorm.canonicalUrl.toLowerCase()
    : `${cleanText(params.name).toLowerCase()}|${cleanText(params.canonicalEndpointUrl).toLowerCase()}`;

  // Pure JS FNV-1a 64-bit equivalent via dual 32-bit hashes so helper works identically client & server
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < basis.length; i += 1) {
    const code = basis.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code ^ ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  const hashHex =
    (h1 >>> 0).toString(16).padStart(8, '0') +
    (h2 >>> 0).toString(16).padStart(8, '0');

  const slug = cleanText(params.name || 'source')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);

  return `src-${slug || 'official'}-${hashHex.slice(0, 10)}`;
}

export interface SourceAuditHistoryEntry {
  id: string;
  sourceId: string;
  actorUid: string;
  actorEmail: string;
  actionType:
    | 'SOURCE_CREATED'
    | 'SOURCE_UPDATED'
    | 'SOURCE_SUBMITTED_FOR_VERIFICATION'
    | 'SOURCE_VERIFIED'
    | 'SOURCE_REJECTED'
    | 'SOURCE_PAUSED'
    | 'SOURCE_RESUMED'
    | 'SOURCE_DEGRADED'
    | 'SOURCE_DISABLED'
    | 'CONNECTOR_CONFIG_UPDATED'
    | 'SYNC_JOB_TRIGGERED';
  previousState: Partial<SourceRegistryRecord>;
  newState: Partial<SourceRegistryRecord>;
  reason: string;
  createdAt: string;
}

/**
 * Extracts and normalizes the canonical hostname and URL from a source URL.
 */
export function normalizeSourceDomainAndUrl(rawUrl: string): {
  isValid: boolean;
  canonicalUrl: string;
  canonicalDomain: string;
  error: string | null;
} {
  const result = canonicalizeUrl(rawUrl);
  if (!result.isValid) {
    return {
      isValid: false,
      canonicalUrl: '',
      canonicalDomain: '',
      error: result.error,
    };
  }
  try {
    const parsed = new URL(result.canonicalUrl);
    const domain = parsed.hostname.toLowerCase().replace(/^www\./, '');
    return {
      isValid: true,
      canonicalUrl: result.canonicalUrl,
      canonicalDomain: domain,
      error: null,
    };
  } catch {
    return {
      isValid: false,
      canonicalUrl: '',
      canonicalDomain: '',
      error: `Failed to extract canonical domain from "${rawUrl}"`,
    };
  }
}

/**
 * Section 4.3: Detects suspicious redirects or domain mismatches between official website and endpoint URL.
 */
export function detectSuspiciousSourceRedirect(params: {
  officialWebsiteUrl: string;
  sourceEndpointUrl: string;
  finalRedirectedUrl?: string;
  allowedDomains?: string[];
}): {
  suspicious: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  const webNorm = normalizeSourceDomainAndUrl(params.officialWebsiteUrl);
  const endNorm = normalizeSourceDomainAndUrl(params.sourceEndpointUrl);

  if (!webNorm.isValid) {
    reasons.push(webNorm.error || 'Invalid official website URL');
  }
  if (!endNorm.isValid) {
    reasons.push(endNorm.error || 'Invalid source endpoint URL');
  }
  if (!webNorm.isValid || !endNorm.isValid) {
    return { suspicious: true, reasons };
  }

  const allowedSet = new Set(
    [
      webNorm.canonicalDomain,
      ...(params.allowedDomains || []).map((d) => d.toLowerCase().replace(/^www\./, '').trim()),
    ].filter(Boolean)
  );

  const isDomainMatched = (candidateDomain: string): boolean => {
    for (const allowed of allowedSet) {
      if (candidateDomain === allowed || candidateDomain.endsWith(`.${allowed}`)) {
        return true;
      }
    }
    return false;
  };

  if (!isDomainMatched(endNorm.canonicalDomain)) {
    reasons.push(
      `Endpoint domain "${endNorm.canonicalDomain}" does not match official website domain "${webNorm.canonicalDomain}" or allowed domains (${Array.from(allowedSet).join(', ')}).`
    );
  }

  if (params.finalRedirectedUrl) {
    const redirNorm = normalizeSourceDomainAndUrl(params.finalRedirectedUrl);
    if (!redirNorm.isValid || !isDomainMatched(redirNorm.canonicalDomain)) {
      reasons.push(
        `Suspicious redirect target "${params.finalRedirectedUrl}" resolves outside allowed domain scope (${Array.from(allowedSet).join(', ')}).`
      );
    }
  }

  // Flag known URL shorteners or untrusted redirectors
  const SHORTENER_DOMAINS = new Set([
    'bit.ly',
    'tinyurl.com',
    't.co',
    'rb.gy',
    'cutt.ly',
    'is.gd',
    'ow.ly',
  ]);
  if (
    SHORTENER_DOMAINS.has(webNorm.canonicalDomain) ||
    SHORTENER_DOMAINS.has(endNorm.canonicalDomain)
  ) {
    reasons.push('URL shorteners are prohibited as canonical source domains.');
  }

  return {
    suspicious: reasons.length > 0,
    reasons,
  };
}

/**
 * Section 4.3: Detects duplicate source or endpoint registrations.
 */
export function detectDuplicateSourceRegistration(
  candidate: {
    id?: string;
    masterCandidateId?: string | null;
    name: string;
    officialWebsiteUrl: string;
    sourceEndpointUrl: string;
  },
  existingSources: SourceRegistryRecord[],
  options: { checkSameIdConflict?: boolean } = {}
): {
  isDuplicate: boolean;
  conflictingSources: {
    sourceId: string;
    sourceName: string;
    reason: string;
  }[];
} {
  const conflicts: { sourceId: string; sourceName: string; reason: string }[] = [];
  const endNorm = normalizeSourceDomainAndUrl(candidate.sourceEndpointUrl);
  const nameKey = cleanText(candidate.name).toLowerCase();
  const candMasterId = candidate.masterCandidateId?.trim().toLowerCase() || '';

  for (const existing of existingSources) {
    if (candidate.id && existing.id === candidate.id) {
      if (options.checkSameIdConflict) {
        conflicts.push({
          sourceId: existing.id,
          sourceName: existing.name,
          reason: `Identical deterministic source ID ("${existing.id}")`,
        });
      }
      continue;
    }

    if (
      candMasterId &&
      existing.masterCandidateId &&
      existing.masterCandidateId.trim().toLowerCase() === candMasterId
    ) {
      conflicts.push({
        sourceId: existing.id,
        sourceName: existing.name,
        reason: `Identical master library candidate ID ("${existing.masterCandidateId}")`,
      });
      continue;
    }

    const existingEndNorm = normalizeSourceDomainAndUrl(existing.sourceEndpointUrl);
    if (
      endNorm.isValid &&
      existingEndNorm.isValid &&
      endNorm.canonicalUrl === existingEndNorm.canonicalUrl
    ) {
      conflicts.push({
        sourceId: existing.id,
        sourceName: existing.name,
        reason: `Identical canonical source endpoint URL (${endNorm.canonicalUrl})`,
      });
      continue;
    }

    if (cleanText(existing.name).toLowerCase() === nameKey) {
      conflicts.push({
        sourceId: existing.id,
        sourceName: existing.name,
        reason: `Identical source name ("${existing.name}")`,
      });
    }
  }

  return {
    isDuplicate: conflicts.length > 0,
    conflictingSources: conflicts,
  };
}

/**
 * Section 4.2 & 4.3: Validates whether a source meets all requirements to transition to Active.
 * Unverified, Rejected, Disabled, Paused, or Draft sources CANNOT run scheduled automated ingestion.
 */
export function validateSourceVerificationRequirements(
  source: SourceRegistryRecord
): {
  canVerifyAndActivate: boolean;
  blockingErrors: string[];
} {
  const errors: string[] = [];

  const webNorm = normalizeSourceDomainAndUrl(source.officialWebsiteUrl);
  const endNorm = normalizeSourceDomainAndUrl(source.sourceEndpointUrl);
  if (!webNorm.isValid) {
    errors.push(`Invalid officialWebsiteUrl: ${webNorm.error}`);
  }
  if (!endNorm.isValid) {
    errors.push(`Invalid sourceEndpointUrl: ${endNorm.error}`);
  }

  const redirectCheck = detectSuspiciousSourceRedirect({
    officialWebsiteUrl: source.officialWebsiteUrl,
    sourceEndpointUrl: source.sourceEndpointUrl,
    allowedDomains: source.allowedDomains,
  });
  if (redirectCheck.suspicious) {
    errors.push(...redirectCheck.reasons);
  }

  if (source.permissionStatus === 'prohibited_or_unverified') {
    errors.push(
      'Source permissionStatus is "prohibited_or_unverified". Automated ingestion requires documented permissionBasis.'
    );
  }

  if (!cleanText(source.permissionBasis)) {
    errors.push('permissionBasis must document why MaukaLoop is permitted to ingest from this source.');
  }

  // Requirement: Require official API documentation or partner authorization evidence for API/partner sources
  if (
    (source.ingestionMethod === 'official_api' ||
      source.ingestionMethod === 'authorized_partner_feed' ||
      source.sourceCategory === 'authorized_partner_feed') &&
    (!source.evidenceUrls || source.evidenceUrls.length === 0)
  ) {
    errors.push(
      'Official API and Authorized Partner Feed sources require at least one official API documentation or partner authorization URL in evidenceUrls.'
    );
  }

  // Requirement: Public web crawler sources must have robots.txt status = 'permitted'
  if (
    source.ingestionMethod === 'permitted_public_web_crawler' &&
    source.robotsTxtStatus !== 'permitted'
  ) {
    errors.push(
      `Permitted public-web crawler sources require robotsTxtStatus = "permitted" (current: "${source.robotsTxtStatus}").`
    );
  }

  // Requirement: Login-gated or account-restricted portals cannot use public web crawling
  if (
    (source.endpointConfidence === 'login_gated_restricted' ||
      source.acquisitionClassification === 'restricted_account_based') &&
    source.ingestionMethod === 'permitted_public_web_crawler'
  ) {
    errors.push(
      'Login-gated or account-restricted portals cannot be activated as permitted public web crawlers. Keep on manual discovery or configure an authorized partner API with explicit evidence.'
    );
  }

  return {
    canVerifyAndActivate: errors.length === 0,
    blockingErrors: errors,
  };
}

/**
 * Converts legacy RegisteredSource fixtures into full 24-field SourceRegistryRecord items
 * so existing UI/services and new Prompt 21 services interoperate seamlessly.
 */
export function convertLegacySourceToRegistryRecord(
  legacy: RegisteredSource
): SourceRegistryRecord {
  const norm = normalizeSourceDomainAndUrl(legacy.canonicalUrl);
  const slug = legacy.id.replace(/^src-/, '');

  const ingestionMethod: SourceAcquisitionMethod =
    legacy.ingestionMethod === 'Official API'
      ? 'official_api'
      : legacy.ingestionMethod === 'Permitted RSS / Atom feed'
        ? 'rss_atom_feed'
        : legacy.ingestionMethod === 'Manual / Curator-assisted entry'
          ? 'manual_submission'
          : 'permitted_public_web_crawler';

  const sourceCategory: SourceTaxonomyCategorySlug =
    legacy.sourceType === 'Government portal'
      ? 'official_government_ministry'
      : legacy.sourceType === 'University / Research institute'
        ? 'official_university_research_institute'
        : legacy.sourceType === 'Third-party aggregator'
          ? 'authorized_partner_feed'
          : ingestionMethod === 'rss_atom_feed'
            ? 'public_rss_structured_feed'
            : 'official_corporate_foundation_csr';

  const lifecycleState: SourceLifecycleState =
    legacy.status === 'paused'
      ? 'Paused'
      : legacy.status === 'degraded_warning' || legacy.status === 'failing_backoff'
        ? 'Degraded'
        : 'Active';

  const healthStatus: SourceHealthState =
    legacy.status === 'active_healthy'
      ? 'healthy'
      : legacy.status === 'degraded_warning'
        ? 'degraded'
        : legacy.status === 'failing_backoff'
          ? 'failing'
          : legacy.status === 'paused'
            ? 'paused'
            : 'never_checked';

  return {
    id: legacy.id,
    name: legacy.name,
    slug,
    sourceType: sourceCategory,
    sourceCategory,
    ingestionMethod,
    ownerOrganizationId: null,
    officialWebsiteUrl: norm.canonicalUrl || legacy.canonicalUrl,
    sourceEndpointUrl: norm.canonicalUrl || legacy.canonicalUrl,
    canonicalDomain: norm.canonicalDomain || 'india.gov.in',
    allowedDomains: norm.canonicalDomain ? [norm.canonicalDomain] : ['india.gov.in'],
    countryOrRegionScope: legacy.geographicCoverage,
    opportunityCategoriesSupported: legacy.supportedCategories,
    educationLevelsSupported: ['Undergraduate', 'Postgraduate', 'Recent Graduate'],
    permissionStatus:
      ingestionMethod === 'rss_atom_feed'
        ? 'public_rss_feed'
        : sourceCategory === 'authorized_partner_feed'
          ? 'partner_agreement'
          : 'robots_txt_permitted',
    permissionBasis: legacy.accessConstraintsNotes,
    robotsTxtStatus: legacy.robotsTxtCompliant ? 'permitted' : 'disallowed',
    termsNotes: legacy.accessConstraintsNotes,
    attributionRequirement: `Cite ${legacy.organization} (${norm.canonicalDomain}) and link directly to the official portal.`,
    evidenceUrls: [norm.canonicalUrl || legacy.canonicalUrl],
    verificationStatus: 'verified',
    lifecycleState,
    healthStatus,
    freshnessStatus: legacy.status === 'degraded_warning' ? 'stale' : 'fresh',
    pollingIntervalMinutes: Math.max(60, legacy.pollingFrequencyHours * 60),
    rateLimitPerMinute: 6,
    timeoutMs: 8000,
    maxRecordsPerRun: 100,
    lastSyncAt: legacy.lastAttemptedCheck,
    lastSuccessAt: legacy.lastSuccessfulCheck,
    lastErrorAt: legacy.lastFailureReason ? legacy.lastAttemptedCheck : null,
    lastErrorSummary: legacy.lastFailureReason,
    consecutiveFailures: legacy.consecutiveFailures,
    createdBy: legacy.assignedReviewer,
    verifiedBy: legacy.assignedReviewer,
    createdAt: '2026-10-15T08:00:00.000Z',
    updatedAt: '2026-11-01T10:45:00.000Z',
  };
}

/**
 * In-memory / server-side Source Registry store with full lifecycle management and audit history.
 */
export class OpportunitySourceRegistryManager {
  private sources = new Map<string, SourceRegistryRecord>();
  private auditHistory: SourceAuditHistoryEntry[] = [];
  private taxonomyDefinitions: SourceTaxonomyCategoryDefinition[] = [
    ...DEFAULT_SOURCE_TAXONOMY_DEFINITIONS,
  ];

  constructor(initialSources?: SourceRegistryRecord[]) {
    const seed =
      initialSources ??
      INITIAL_REGISTERED_SOURCES.map((s) => convertLegacySourceToRegistryRecord(s));
    for (const s of seed) {
      this.sources.set(s.id, { ...s });
    }
  }

  public getTaxonomyDefinitions(): SourceTaxonomyCategoryDefinition[] {
    return [...this.taxonomyDefinitions];
  }

  public listSources(filter?: {
    lifecycleState?: SourceLifecycleState;
    sourceCategory?: SourceTaxonomyCategorySlug;
    ingestionMethod?: SourceAcquisitionMethod;
  }): SourceRegistryRecord[] {
    let list = Array.from(this.sources.values());
    if (filter?.lifecycleState) {
      list = list.filter((s) => s.lifecycleState === filter.lifecycleState);
    }
    if (filter?.sourceCategory) {
      list = list.filter((s) => s.sourceCategory === filter.sourceCategory);
    }
    if (filter?.ingestionMethod) {
      list = list.filter((s) => s.ingestionMethod === filter.ingestionMethod);
    }
    return list;
  }

  public getSourceById(sourceId: string): SourceRegistryRecord | null {
    const direct = this.sources.get(sourceId);
    if (direct) return direct;
    const aliases: Record<string, string> = {
      'src-aicte-internship': 'src-aicte-national-portal',
      'src-isro-nrsc': 'src-isro-nrsc-official',
      'src-cdac-demo': 'src-demo-cdac-official',
    };
    const mapped = aliases[sourceId];
    return mapped ? this.sources.get(mapped) || null : null;
  }

  public getAuditHistory(sourceId?: string): SourceAuditHistoryEntry[] {
    if (!sourceId) return [...this.auditHistory];
    return this.auditHistory.filter((a) => a.sourceId === sourceId);
  }

  /**
   * Registers a new source in `Draft` or `Pending Verification` state.
   * Never auto-activates unverified external sources.
   */
  public registerSource(params: {
    name: string;
    sourceCategory: SourceTaxonomyCategorySlug;
    ingestionMethod: SourceAcquisitionMethod;
    officialWebsiteUrl: string;
    sourceEndpointUrl: string;
    ownerOrganizationId?: string | null;
    allowedDomains?: string[];
    countryOrRegionScope?: 'Pan-India' | 'Regional (India)' | 'Global (Open to India)';
    opportunityCategoriesSupported: OpportunityCategory[];
    educationLevelsSupported?: string[];
    permissionStatus: SourcePermissionStatus;
    permissionBasis: string;
    robotsTxtStatus?: SourceRegistryRecord['robotsTxtStatus'];
    termsNotes?: string;
    attributionRequirement?: string;
    evidenceUrls?: string[];
    pollingIntervalMinutes?: number;
    rateLimitPerMinute?: number;
    timeoutMs?: number;
    maxRecordsPerRun?: number;
    actorUid: string;
    actorEmail: string;
    submitForVerificationImmediately?: boolean;
  }): {
    success: boolean;
    source?: SourceRegistryRecord;
    errors: string[];
  } {
    const errors: string[] = [];
    const cleanedName = cleanText(params.name);
    if (!cleanedName || cleanedName.length < 3) {
      errors.push('Source name must be at least 3 characters.');
    }

    const webNorm = normalizeSourceDomainAndUrl(params.officialWebsiteUrl);
    const endNorm = normalizeSourceDomainAndUrl(params.sourceEndpointUrl);
    if (!webNorm.isValid) {
      errors.push(webNorm.error || 'Invalid official website URL');
    }
    if (!endNorm.isValid) {
      errors.push(endNorm.error || 'Invalid source endpoint URL');
    }

    const dupCheck = detectDuplicateSourceRegistration(
      {
        name: cleanedName,
        officialWebsiteUrl: params.officialWebsiteUrl,
        sourceEndpointUrl: params.sourceEndpointUrl,
      },
      Array.from(this.sources.values())
    );
    if (dupCheck.isDuplicate) {
      errors.push(
        `Duplicate source detected: ${dupCheck.conflictingSources
          .map((c) => `${c.sourceName} (${c.reason})`)
          .join('; ')}`
      );
    }

    const redirectCheck = detectSuspiciousSourceRedirect({
      officialWebsiteUrl: params.officialWebsiteUrl,
      sourceEndpointUrl: params.sourceEndpointUrl,
      allowedDomains: params.allowedDomains,
    });
    if (redirectCheck.suspicious) {
      errors.push(...redirectCheck.reasons);
    }

    if (errors.length > 0) {
      return { success: false, errors };
    }

    const slug = cleanedName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64);
    const id = `src-${slug}-${Date.now().toString(36)}`;
    const nowIso = new Date().toISOString();

    const allowedDomains = Array.from(
      new Set([
        webNorm.canonicalDomain,
        endNorm.canonicalDomain,
        ...(params.allowedDomains || []).map((d) => d.toLowerCase().replace(/^www\./, '').trim()),
      ])
    ).filter(Boolean);

    const initialLifecycle: SourceLifecycleState = params.submitForVerificationImmediately
      ? 'Pending Verification'
      : 'Draft';

    const record: SourceRegistryRecord = {
      id,
      name: cleanedName,
      slug,
      sourceType: params.sourceCategory,
      sourceCategory: params.sourceCategory,
      ingestionMethod: params.ingestionMethod,
      ownerOrganizationId: params.ownerOrganizationId || null,
      officialWebsiteUrl: webNorm.canonicalUrl,
      sourceEndpointUrl: endNorm.canonicalUrl,
      canonicalDomain: webNorm.canonicalDomain,
      allowedDomains,
      countryOrRegionScope: params.countryOrRegionScope || 'Pan-India',
      opportunityCategoriesSupported: params.opportunityCategoriesSupported,
      educationLevelsSupported: params.educationLevelsSupported || [
        'Undergraduate',
        'Postgraduate',
        'Recent Graduate',
      ],
      permissionStatus: params.permissionStatus,
      permissionBasis: cleanText(params.permissionBasis),
      robotsTxtStatus: params.robotsTxtStatus || 'unverified',
      termsNotes: cleanText(params.termsNotes),
      attributionRequirement:
        cleanText(params.attributionRequirement) ||
        `Cite ${cleanedName} (${webNorm.canonicalDomain}) and link to official portal.`,
      evidenceUrls: params.evidenceUrls || [],
      verificationStatus: params.submitForVerificationImmediately
        ? 'pending_verification'
        : 'unverified',
      lifecycleState: initialLifecycle,
      healthStatus: 'never_checked',
      freshnessStatus: 'unchecked',
      pollingIntervalMinutes: params.pollingIntervalMinutes ?? 720,
      rateLimitPerMinute: params.rateLimitPerMinute ?? 10,
      timeoutMs: params.timeoutMs ?? 8000,
      maxRecordsPerRun: params.maxRecordsPerRun ?? 100,
      lastSyncAt: null,
      lastSuccessAt: null,
      lastErrorAt: null,
      lastErrorSummary: null,
      consecutiveFailures: 0,
      createdBy: params.actorEmail,
      verifiedBy: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.sources.set(record.id, record);
    this.appendAudit({
      sourceId: record.id,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      actionType: 'SOURCE_CREATED',
      previousState: {},
      newState: {
        lifecycleState: record.lifecycleState,
        verificationStatus: record.verificationStatus,
        canonicalDomain: record.canonicalDomain,
      },
      reason: `Registered source "${record.name}" in ${record.lifecycleState} state.`,
    });

    return { success: true, source: record, errors: [] };
  }

  /**
   * Verifies and activates a source after checking all Prompt 21 Section 4.3 verification rules.
   */
  public verifyAndActivateSource(params: {
    sourceId: string;
    reviewerUid: string;
    reviewerEmail: string;
    verificationNotes: string;
    robotsTxtStatus?: SourceRegistryRecord['robotsTxtStatus'];
    evidenceUrls?: string[];
  }): {
    success: boolean;
    source?: SourceRegistryRecord;
    errors: string[];
  } {
    const existing = this.sources.get(params.sourceId);
    if (!existing) {
      return { success: false, errors: [`Source "${params.sourceId}" not found.`] };
    }

    const candidate: SourceRegistryRecord = {
      ...existing,
      robotsTxtStatus: params.robotsTxtStatus ?? existing.robotsTxtStatus,
      evidenceUrls: params.evidenceUrls ?? existing.evidenceUrls,
    };

    const validation = validateSourceVerificationRequirements(candidate);
    if (!validation.canVerifyAndActivate) {
      return { success: false, errors: validation.blockingErrors };
    }

    const nowIso = new Date().toISOString();
    const updated: SourceRegistryRecord = {
      ...candidate,
      verificationStatus: 'verified',
      lifecycleState: 'Active',
      healthStatus: existing.healthStatus === 'never_checked' ? 'healthy' : existing.healthStatus,
      verifiedBy: params.reviewerEmail,
      termsNotes: params.verificationNotes
        ? `${existing.termsNotes ? `${existing.termsNotes} | ` : ''}Verified: ${cleanText(params.verificationNotes)}`
        : existing.termsNotes,
      updatedAt: nowIso,
    };

    this.sources.set(updated.id, updated);
    this.appendAudit({
      sourceId: updated.id,
      actorUid: params.reviewerUid,
      actorEmail: params.reviewerEmail,
      actionType: 'SOURCE_VERIFIED',
      previousState: {
        lifecycleState: existing.lifecycleState,
        verificationStatus: existing.verificationStatus,
      },
      newState: {
        lifecycleState: updated.lifecycleState,
        verificationStatus: updated.verificationStatus,
        verifiedBy: updated.verifiedBy,
      },
      reason: cleanText(params.verificationNotes) || 'Source verified and activated for ingestion.',
    });

    return { success: true, source: updated, errors: [] };
  }

  /**
   * Transitions a source to Paused, Active (Resumed), Degraded, Disabled, or Rejected.
   */
  public transitionSourceLifecycle(params: {
    sourceId: string;
    targetState: SourceLifecycleState;
    actorUid: string;
    actorEmail: string;
    reason: string;
  }): {
    success: boolean;
    source?: SourceRegistryRecord;
    errors: string[];
  } {
    const existing = this.sources.get(params.sourceId);
    if (!existing) {
      return { success: false, errors: [`Source "${params.sourceId}" not found.`] };
    }

    if (params.targetState === 'Active') {
      if (existing.verificationStatus !== 'verified') {
        return {
          success: false,
          errors: [
            `Cannot activate unverified source "${existing.name}" (current verificationStatus: "${existing.verificationStatus}"). Complete source verification first.`,
          ],
        };
      }
      const validation = validateSourceVerificationRequirements(existing);
      if (!validation.canVerifyAndActivate) {
        return { success: false, errors: validation.blockingErrors };
      }
    }

    const nowIso = new Date().toISOString();
    const nextVerificationStatus: SourceVerificationStatus =
      params.targetState === 'Rejected'
        ? 'rejected'
        : params.targetState === 'Pending Verification'
          ? 'pending_verification'
          : existing.verificationStatus;

    const nextHealthStatus: SourceHealthState =
      params.targetState === 'Paused' || params.targetState === 'Disabled'
        ? 'paused'
        : params.targetState === 'Degraded'
          ? 'degraded'
          : params.targetState === 'Active'
            ? 'healthy'
            : existing.healthStatus;

    const updated: SourceRegistryRecord = {
      ...existing,
      lifecycleState: params.targetState,
      verificationStatus: nextVerificationStatus,
      healthStatus: nextHealthStatus,
      updatedAt: nowIso,
    };

    this.sources.set(updated.id, updated);

    const actionType: SourceAuditHistoryEntry['actionType'] =
      params.targetState === 'Paused'
        ? 'SOURCE_PAUSED'
        : params.targetState === 'Active'
          ? 'SOURCE_RESUMED'
          : params.targetState === 'Degraded'
            ? 'SOURCE_DEGRADED'
            : params.targetState === 'Disabled'
              ? 'SOURCE_DISABLED'
              : params.targetState === 'Rejected'
                ? 'SOURCE_REJECTED'
                : 'SOURCE_UPDATED';

    this.appendAudit({
      sourceId: updated.id,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      actionType,
      previousState: {
        lifecycleState: existing.lifecycleState,
        verificationStatus: existing.verificationStatus,
      },
      newState: {
        lifecycleState: updated.lifecycleState,
        verificationStatus: updated.verificationStatus,
      },
      reason: cleanText(params.reason) || `Transitioned source to ${params.targetState}`,
    });

    return { success: true, source: updated, errors: [] };
  }

  /**
   * Checks whether a source is eligible for automated scheduled ingestion.
   * Only `Active` (or `Degraded` during retry recovery) verified sources with valid permissions
   * and safe governance boundaries may run.
   */
  public canSourceRunAutomatedIngestion(sourceId: string): {
    allowed: boolean;
    reason: string | null;
    source: SourceRegistryRecord | null;
  } {
    const source = this.sources.get(sourceId) || null;
    if (!source) {
      return { allowed: false, reason: `Source "${sourceId}" does not exist.`, source: null };
    }
    const governance = validateApprovedSourceForFetch(source, source.sourceEndpointUrl, {
      allowDegraded: true,
    });
    if (!governance.allowed) {
      return {
        allowed: false,
        reason: governance.reasons.join('; '),
        source,
      };
    }
    return { allowed: true, reason: null, source };
  }

  public recordSyncOutcome(params: {
    sourceId: string;
    succeeded: boolean;
    errorSummary?: string | null;
    syncedAtIso?: string;
    degradeAfterFailures?: number;
  }): SourceRegistryRecord | null {
    const existing = this.sources.get(params.sourceId);
    if (!existing) return null;

    const nowIso = params.syncedAtIso || new Date().toISOString();
    const threshold = params.degradeAfterFailures ?? 3;

    if (params.succeeded) {
      const updated: SourceRegistryRecord = {
        ...existing,
        lastSyncAt: nowIso,
        lastSuccessAt: nowIso,
        consecutiveFailures: 0,
        lastErrorSummary: null,
        healthStatus: 'healthy',
        freshnessStatus: 'fresh',
        lifecycleState:
          existing.lifecycleState === 'Degraded' ? 'Active' : existing.lifecycleState,
        updatedAt: nowIso,
      };
      this.sources.set(updated.id, updated);
      return updated;
    }

    const nextFailures = existing.consecutiveFailures + 1;
    const shouldDegrade =
      nextFailures >= threshold && existing.lifecycleState === 'Active';

    const updated: SourceRegistryRecord = {
      ...existing,
      lastSyncAt: nowIso,
      lastErrorAt: nowIso,
      lastErrorSummary: params.errorSummary || 'Sync job failed',
      consecutiveFailures: nextFailures,
      healthStatus: nextFailures >= threshold ? 'failing' : 'degraded',
      freshnessStatus: 'stale',
      lifecycleState: shouldDegrade ? 'Degraded' : existing.lifecycleState,
      updatedAt: nowIso,
    };
    this.sources.set(updated.id, updated);

    if (shouldDegrade) {
      this.appendAudit({
        sourceId: updated.id,
        actorUid: 'system-worker',
        actorEmail: 'worker@maukaloop.internal',
        actionType: 'SOURCE_DEGRADED',
        previousState: { lifecycleState: existing.lifecycleState, consecutiveFailures: existing.consecutiveFailures },
        newState: { lifecycleState: 'Degraded', consecutiveFailures: nextFailures },
        reason: `Automatically marked Degraded after ${nextFailures} consecutive failures: ${updated.lastErrorSummary}`,
      });
    }

    return updated;
  }

  private appendAudit(
    entry: Omit<SourceAuditHistoryEntry, 'id' | 'createdAt'>
  ): void {
    this.auditHistory.unshift({
      ...entry,
      id: `saud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString(),
    });
  }
}

export interface SourceGovernanceValidationOptions {
  expectedConnectorType?:
    | 'official_api'
    | 'greenhouse_job_board'
    | 'lever_job_board'
    | 'ashby_job_board'
    | 'rss_atom_feed'
    | 'permitted_web_crawler'
    | 'organization_submission'
    | 'admin_manual_import';
  allowDegraded?: boolean;
  requireHttps?: boolean;
  allowedPorts?: number[];
}

export interface SourceGovernanceValidationResult {
  allowed: boolean;
  reasons: string[];
}

const CONNECTOR_TO_ACQUISITION_METHODS: Record<
  NonNullable<SourceGovernanceValidationOptions['expectedConnectorType']>,
  SourceAcquisitionMethod[]
> = {
  official_api: ['official_api', 'authorized_partner_feed'],
  greenhouse_job_board: ['official_api', 'authorized_partner_feed'],
  lever_job_board: ['official_api', 'authorized_partner_feed'],
  ashby_job_board: ['official_api', 'authorized_partner_feed'],
  rss_atom_feed: ['rss_atom_feed'],
  permitted_web_crawler: ['permitted_public_web_crawler'],
  organization_submission: ['organization_portal_submission'],
  admin_manual_import: ['manual_submission', 'admin_created'],
};

/**
 * Authoritative source governance validator enforced before any automated fetch,
 * connector run, or link verification request.
 *
 * Ensures:
 * - Source record is well-formed, verified, and in Active (or permitted Degraded) state.
 * - Permission status is explicitly allowed (never prohibited_or_unverified).
 * - Permitted domains, optional allowedPaths, endpoint/official URLs, and connector type match.
 * - Source polling frequency, rate limit, timeout, and max record caps are within safe bounds.
 * - Target URL (if provided) complies with SSRF guards, allowedDomains, and allowedPaths.
 */
export function validateApprovedSourceForFetch(
  source: SourceRegistryRecord | null | undefined,
  targetUrl?: string,
  options?: SourceGovernanceValidationOptions
): SourceGovernanceValidationResult {
  const reasons: string[] = [];

  if (!source || typeof source !== 'object' || !source.id || !source.name) {
    return {
      allowed: false,
      reasons: ['Source record is missing or malformed.'],
    };
  }

  if (source.verificationStatus !== 'verified') {
    reasons.push(
      `Source "${source.name}" is not verified (verificationStatus="${source.verificationStatus}"). Unverified sources cannot run automated external fetches.`
    );
  }

  const allowDegraded = options?.allowDegraded ?? true;
  const permittedStates: SourceLifecycleState[] = allowDegraded
    ? ['Active', 'Degraded']
    : ['Active'];

  if (!permittedStates.includes(source.lifecycleState)) {
    reasons.push(
      `Source "${source.name}" is in "${source.lifecycleState}" lifecycle state. Only ${permittedStates.join(' or ')} verified sources may be fetched automatically.`
    );
  }

  if (source.permissionStatus === 'prohibited_or_unverified') {
    reasons.push(`Source "${source.name}" has permissionStatus="prohibited_or_unverified".`);
  }

  // Validate allowedDomains
  if (!Array.isArray(source.allowedDomains) || source.allowedDomains.length === 0) {
    reasons.push(`Source "${source.name}" must define at least one permitted domain in allowedDomains.`);
  } else {
    for (const rawDomain of source.allowedDomains) {
      const domain = typeof rawDomain === 'string' ? rawDomain.trim().toLowerCase().replace(/\.+$/, '') : '';
      if (!domain || domain.includes('*') || domain.includes('/') || !domain.includes('.')) {
        reasons.push(`Source "${source.name}" contains malformed allowedDomain "${String(rawDomain)}".`);
        continue;
      }
      if (
        domain === 'localhost' ||
        domain.endsWith('.local') ||
        domain.endsWith('.internal') ||
        domain.endsWith('.localhost')
      ) {
        reasons.push(`Source "${source.name}" contains forbidden internal allowedDomain "${domain}".`);
        continue;
      }
      if (/^\d+\.\d+\.\d+\.\d+$/.test(domain) || domain.includes(':')) {
        const ipCheck = classifyIpAddressSafety(domain);
        if (!ipCheck.safe) {
          reasons.push(`Source "${source.name}" contains unsafe IP in allowedDomains: ${ipCheck.blockedReason}`);
        }
      }
    }
  }

  // Validate optional allowedPaths
  if (source.allowedPaths !== undefined) {
    if (!Array.isArray(source.allowedPaths)) {
      reasons.push(`Source "${source.name}" has malformed allowedPaths (must be an array of path prefixes).`);
    } else {
      for (const rawPath of source.allowedPaths) {
        if (
          typeof rawPath !== 'string' ||
          !rawPath.startsWith('/') ||
          rawPath.includes('..') ||
          rawPath.includes('\\') ||
          /%2e%2e/i.test(rawPath)
        ) {
          reasons.push(`Source "${source.name}" contains invalid allowedPath "${String(rawPath)}".`);
        }
      }
    }
  }

  // Validate operational polling & rate limits
  if (
    typeof source.pollingIntervalMinutes !== 'number' ||
    !Number.isFinite(source.pollingIntervalMinutes) ||
    source.pollingIntervalMinutes < 5 ||
    source.pollingIntervalMinutes > 43_200
  ) {
    reasons.push(
      `Source "${source.name}" has out-of-bounds pollingIntervalMinutes (${String(source.pollingIntervalMinutes)}; allowed 5–43200).`
    );
  }
  if (
    typeof source.rateLimitPerMinute !== 'number' ||
    !Number.isFinite(source.rateLimitPerMinute) ||
    source.rateLimitPerMinute < 1 ||
    source.rateLimitPerMinute > 120
  ) {
    reasons.push(
      `Source "${source.name}" has out-of-bounds rateLimitPerMinute (${String(source.rateLimitPerMinute)}; allowed 1–120).`
    );
  }
  if (
    typeof source.timeoutMs !== 'number' ||
    !Number.isFinite(source.timeoutMs) ||
    source.timeoutMs < 500 ||
    source.timeoutMs > 30_000
  ) {
    reasons.push(
      `Source "${source.name}" has out-of-bounds timeoutMs (${String(source.timeoutMs)}; allowed 500–30000).`
    );
  }
  if (
    typeof source.maxRecordsPerRun !== 'number' ||
    !Number.isFinite(source.maxRecordsPerRun) ||
    source.maxRecordsPerRun < 1 ||
    source.maxRecordsPerRun > 500
  ) {
    reasons.push(
      `Source "${source.name}" has out-of-bounds maxRecordsPerRun (${String(source.maxRecordsPerRun)}; allowed 1–500).`
    );
  }

  if (
    (source.endpointConfidence === 'login_gated_restricted' ||
      source.acquisitionClassification === 'restricted_account_based') &&
    source.ingestionMethod === 'permitted_public_web_crawler'
  ) {
    reasons.push(
      `Source "${source.name}" is account/login restricted and cannot execute public web crawling.`
    );
  }

  // Validate connector-type match
  if (options?.expectedConnectorType) {
    const allowedMethods = CONNECTOR_TO_ACQUISITION_METHODS[options.expectedConnectorType];
    if (!allowedMethods.includes(source.ingestionMethod)) {
      reasons.push(
        `Connector "${options.expectedConnectorType}" is not permitted for source "${source.name}" with ingestionMethod="${source.ingestionMethod}".`
      );
    }
    if (
      options.expectedConnectorType === 'permitted_web_crawler' &&
      source.robotsTxtStatus === 'disallowed'
    ) {
      reasons.push(`Source "${source.name}" has robotsTxtStatus="disallowed" and cannot be crawled.`);
    }
  }

  // Validate source URLs
  const webCheck = validateSafeIngestionUrl(source.officialWebsiteUrl, {
    allowedDomains: source.allowedDomains,
    allowedPorts: options?.allowedPorts,
  });
  if (!webCheck.safe) {
    reasons.push(`Source officialWebsiteUrl failed safety validation: ${webCheck.blockedReason}`);
  }

  if (source.sourceEndpointUrl) {
    const endpointCheck = validateSafeIngestionUrl(source.sourceEndpointUrl, {
      allowedDomains: source.allowedDomains,
      allowedPaths: source.allowedPaths,
      allowedPorts: options?.allowedPorts,
      requireHttps: options?.requireHttps,
    });
    if (!endpointCheck.safe) {
      reasons.push(`Source sourceEndpointUrl failed safety validation: ${endpointCheck.blockedReason}`);
    }
  }

  // Validate target fetch URL if specified
  if (targetUrl !== undefined) {
    const targetCheck = validateSafeIngestionUrl(targetUrl, {
      allowedDomains: source.allowedDomains,
      allowedPaths: source.allowedPaths,
      allowedPorts: options?.allowedPorts,
      requireHttps: options?.requireHttps,
    });
    if (!targetCheck.safe) {
      reasons.push(`Target URL "${targetUrl}" failed source governance validation: ${targetCheck.blockedReason}`);
    }
  }

  return {
    allowed: reasons.length === 0,
    reasons,
  };
}

export const globalSourceRegistry = new OpportunitySourceRegistryManager();
