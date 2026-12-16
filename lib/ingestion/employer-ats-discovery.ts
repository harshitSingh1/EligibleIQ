/**
 * EligibleIQ — C02.03C.01 Large-Scale Official Employer Source Discovery,
 * Schema Validation, Unsupported-Provider Intelligence & Multi-Key Deduplication
 *
 * Client-safe module (no Node built-ins). Directly loads and validates
 * `data/employer-ats-discovery-c02-03c-01.json` without duplicating candidate
 * lists in TypeScript.
 *
 * Governance & Honesty Invariants:
 * - Newly discovered leads always default to `permissionStatus: 'prohibited_or_unverified'`,
 *   `ownerApproved: false`, `automationEligible: false`, and `starterActivationRecommended: false`.
 * - Never fabricates live vacancy counts, live verification timestamps, or API approvals.
 * - Separates supported ATS connectors (`greenhouse`, `lever`, `ashby`) from unsupported
 *   portals (`workday`, `smartrecruiters`, `darwinbox`, `icims`, etc.) honestly.
 */

import rawDiscoveryManifest from '@/data/employer-ats-discovery-c02-03c-01.json';
import {
  computeDeterministicSourceId,
  normalizeSourceDomainAndUrl,
  type SourceAcquisitionClassification,
  type SourceAcquisitionMethod,
  type SourceEndpointConfidence,
  type SourcePermissionStatus,
} from '@/lib/ingestion/source-registry';
import type { ConnectorType } from '@/lib/ingestion/connectors/connector-registry';
import {
  GREENHOUSE_API_DOCS_URL,
  GREENHOUSE_API_HOST,
  buildGreenhouseJobsEndpointUrl,
} from '@/lib/ingestion/connectors/greenhouse-connector';
import {
  LEVER_API_DOCS_URL,
  LEVER_API_HOST,
  buildLeverPostingsEndpointUrl,
} from '@/lib/ingestion/connectors/lever-connector';
import {
  ASHBY_API_DOCS_URL,
  ASHBY_API_HOST,
  buildAshbyJobBoardEndpointUrl,
} from '@/lib/ingestion/connectors/ashby-connector';
import type {
  MasterSourceCandidate,
  MasterSourceGeographicScope,
} from '@/lib/ingestion/master-source-library';

export const SUPPORTED_AUTOMATED_ATS_PROVIDERS = [
  'greenhouse',
  'lever',
  'ashby',
] as const;

export type SupportedAutomatedAtsProvider =
  (typeof SUPPORTED_AUTOMATED_ATS_PROVIDERS)[number];

export const UNSUPPORTED_ATS_PROVIDERS = [
  'smartrecruiters',
  'workday',
  'sap_successfactors',
  'oracle_recruiting',
  'icims',
  'eightfold',
  'phenom',
  'teamtailor',
  'recruitee',
  'workable',
  'breezy_hr',
  'jazzhr',
  'bamboohr',
  'zoho_recruit',
  'darwinbox',
  'freshteam',
  'rippling',
  'pinpoint',
  'personio',
  'custom_portal',
  'unknown',
] as const;

export type UnsupportedAtsProvider = (typeof UNSUPPORTED_ATS_PROVIDERS)[number];

export type DiscoveredAtsProviderSlug =
  | SupportedAutomatedAtsProvider
  | UnsupportedAtsProvider;

export const ALL_ATS_PROVIDER_SLUGS: readonly DiscoveredAtsProviderSlug[] = [
  ...SUPPORTED_AUTOMATED_ATS_PROVIDERS,
  ...UNSUPPORTED_ATS_PROVIDERS,
];

export const EMPLOYER_DISCOVERY_SEGMENTS = [
  {
    id: 'indian_startups_and_tech',
    label: 'Indian Startups & High-Growth Tech',
    shortLabel: 'Indian Startups',
  },
  {
    id: 'global_tech_and_product',
    label: 'Global Tech & Product Engineering',
    shortLabel: 'Global Tech',
  },
  {
    id: 'ai_saas_and_cybersecurity',
    label: 'AI, SaaS, DevTools & Cybersecurity',
    shortLabel: 'AI / SaaS / Sec',
  },
  {
    id: 'fintech_and_financial_services',
    label: 'Fintech, Payments & Financial Tech',
    shortLabel: 'Fintech',
  },
  {
    id: 'consulting_analytics_and_enterprise',
    label: 'Consulting, Analytics & Enterprise Services',
    shortLabel: 'Consulting & Analytics',
  },
  {
    id: 'engineering_manufacturing_and_research',
    label: 'Engineering, Robotics, Silicon, Biotech & R&D',
    shortLabel: 'Eng / Robotics / R&D',
  },
  {
    id: 'student_friendly_and_non_swe',
    label: 'Student-Friendly Non-SWE, Policy, Content & Ops',
    shortLabel: 'Non-SWE & Social',
  },
] as const;

export type EmployerDiscoverySegment =
  (typeof EMPLOYER_DISCOVERY_SEGMENTS)[number]['id'];

export type DiscoveryMethod =
  | 'search_index_ats_board'
  | 'official_career_page_inspection'
  | 'curated_employer_research'
  | 'cli_probe_verified'
  | 'manual_submission';

export type DiscoveryLifecycleState =
  | 'discovered_lead_unverified'
  | 'ownership_confirmed_unverified_api'
  | 'discovered_endpoint_unresolved'
  | 'api_smoke_passed_unapproved'
  | 'api_smoke_failed'
  | 'unsupported_provider'
  | 'permission_review_required'
  | 'manual_link_only'
  | 'restricted_or_prohibited'
  | 'duplicate_merged'
  | 'approved_inactive'
  | 'active_approved'
  | 'temporarily_unavailable';

export type DiscoveryVerificationOutcome =
  | 'not_run'
  | 'passed_with_openings'
  | 'passed_empty_board'
  | 'failed_html_unexpected'
  | 'failed_http_error'
  | 'failed_network_or_timeout'
  | 'failed_blocked_403_429'
  | 'failed_invalid_payload'
  | 'unsupported_provider'
  | 'endpoint_unresolved';

export type DiscoveryIndiaRelevanceHint =
  | 'india_based'
  | 'remote_india'
  | 'global_remote_india_eligible'
  | 'international_india_eligible'
  | 'geographic_eligibility_unknown'
  | 'not_india_relevant';

export interface DiscoveryManifestEntryRaw {
  provider: DiscoveredAtsProviderSlug;
  boardId: string;
  organization: string;
  aliases?: string[];
  employerSegment?: EmployerDiscoverySegment;
  careersUrl?: string;
  evidenceUrl: string;
  geographicScope?: MasterSourceGeographicScope;
  indiaRelevanceHint?: DiscoveryIndiaRelevanceHint;
  earlyCareerHiringEvidence?: string | null;
  discoveryMethod?: DiscoveryMethod;
  discoveredOn?: string;
  status?: string;
  discoveryLifecycleState?: DiscoveryLifecycleState;
  apiSmokeTest?: 'not_run' | 'passed' | 'failed';
  verificationOutcome?: DiscoveryVerificationOutcome;
  lastVerificationAttemptAt?: string | null;
  lastSuccessfulApiVerificationAt?: string | null;
  unsupportedProviderReason?: string | null;
  permissionStatus?: SourcePermissionStatus;
  ownerApproved?: boolean;
  failureReason?: string | null;
  liveVerifiedSnapshot?: {
    verifiedOn: string;
    totalOpenJobs: number;
    indiaRelevantJobs: number;
  };
}

export interface DiscoveryManifestV1 {
  schemaVersion: number;
  description: string;
  entries: DiscoveryManifestEntryRaw[];
}

export interface DiscoveredCandidateInput {
  provider: DiscoveredAtsProviderSlug;
  boardId: string;
  organization: string;
  aliases?: string[];
  employerSegment?: EmployerDiscoverySegment;
  careersUrl: string;
  evidenceUrl?: string;
  geographicScope?: MasterSourceGeographicScope;
  indiaRelevanceHint?: DiscoveryIndiaRelevanceHint;
  earlyCareerHiringEvidence?: string | null;
  discoveryMethod?: DiscoveryMethod;
  discoveredOn?: string;
  status?: string;
  discoveryLifecycleState?: DiscoveryLifecycleState;
  apiSmokeTest?: 'not_run' | 'passed' | 'failed';
  verificationOutcome?: DiscoveryVerificationOutcome;
  lastVerificationAttemptAt?: string | null;
  lastSuccessfulApiVerificationAt?: string | null;
  unsupportedProviderReason?: string | null;
  permissionStatus?: SourcePermissionStatus;
  ownerApproved?: boolean;
  failureReason?: string | null;
  liveVerifiedSnapshot?: {
    verifiedOn: string;
    totalOpenJobs: number;
    indiaRelevantJobs: number;
  };
}

export interface DiscoveryManifestValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  manifest: DiscoveryManifestV1 | null;
}

export interface DiscoveryDeduplicationResult {
  uniqueCandidates: MasterSourceCandidate[];
  duplicatesRemoved: Array<{
    droppedCandidateId: string;
    keptCandidateId: string;
    reason: string;
    migrationDetected: boolean;
  }>;
  migrationNotesByCandidateId: Record<string, string[]>;
}

const VALID_PROVIDER_SET = new Set<string>(ALL_ATS_PROVIDER_SLUGS);
const VALID_SUPPORTED_PROVIDER_SET = new Set<string>(SUPPORTED_AUTOMATED_ATS_PROVIDERS);
const VALID_SEGMENT_SET = new Set<string>(EMPLOYER_DISCOVERY_SEGMENTS.map((s) => s.id));

const PROVIDER_DISPLAY_LABELS: Record<DiscoveredAtsProviderSlug, string> = {
  greenhouse: 'Greenhouse',
  lever: 'Lever',
  ashby: 'Ashby',
  smartrecruiters: 'SmartRecruiters',
  workday: 'Workday',
  sap_successfactors: 'SAP SuccessFactors',
  oracle_recruiting: 'Oracle Recruiting Cloud',
  icims: 'iCIMS',
  eightfold: 'Eightfold AI',
  phenom: 'Phenom People',
  teamtailor: 'Teamtailor',
  recruitee: 'Recruitee',
  workable: 'Workable',
  breezy_hr: 'Breezy HR',
  jazzhr: 'JazzHR',
  bamboohr: 'BambooHR',
  zoho_recruit: 'Zoho Recruit',
  darwinbox: 'Darwinbox',
  freshteam: 'Freshworks Freshteam',
  rippling: 'Rippling',
  pinpoint: 'Pinpoint',
  personio: 'Personio',
  custom_portal: 'Official Career Portal (Endpoint Unresolved)',
  unknown: 'Unknown Provider',
};

export function isSupportedAutomatedAtsProvider(
  provider: string | null | undefined
): provider is SupportedAutomatedAtsProvider {
  return Boolean(provider && VALID_SUPPORTED_PROVIDER_SET.has(provider));
}

export function getAtsProviderDisplayLabel(provider: string | null | undefined): string {
  if (!provider) return 'Official Web / Editorial';
  if (provider in PROVIDER_DISPLAY_LABELS) {
    return PROVIDER_DISPLAY_LABELS[provider as DiscoveredAtsProviderSlug];
  }
  return provider.replace(/_/g, ' ');
}

export function getDiscoverySegmentLabel(segment: EmployerDiscoverySegment | undefined): string {
  if (!segment) return 'General Tech & Employers';
  return EMPLOYER_DISCOVERY_SEGMENTS.find((s) => s.id === segment)?.label || segment.replace(/_/g, ' ');
}

export function getDiscoveryLifecycleLabel(
  state: DiscoveryLifecycleState | undefined
): string {
  switch (state) {
    case 'discovered_lead_unverified':
      return 'Discovered Lead (API Unverified)';
    case 'ownership_confirmed_unverified_api':
      return 'Ownership Confirmed (API Unverified)';
    case 'discovered_endpoint_unresolved':
      return 'Endpoint Unresolved (Homepage / Careers Link)';
    case 'api_smoke_passed_unapproved':
      return 'API Smoke Passed (Unapproved)';
    case 'api_smoke_failed':
      return 'API Smoke Failed';
    case 'unsupported_provider':
      return 'Unsupported Provider (Manual / Link-Only)';
    case 'permission_review_required':
      return 'Permission Review Required';
    case 'manual_link_only':
      return 'Manual / Link-Only';
    case 'restricted_or_prohibited':
      return 'Restricted / Prohibited';
    case 'duplicate_merged':
      return 'Duplicate Merged';
    case 'approved_inactive':
      return 'Approved (Inactive / Paused)';
    case 'active_approved':
      return 'Active & Approved';
    case 'temporarily_unavailable':
      return 'Temporarily Unavailable';
    default:
      return 'Discovered Lead';
  }
}

export function stripUtf8BomClientSafe(raw: string): string {
  return raw.replace(/^\uFEFF/, '');
}

function isValidPublicHttpUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    if (!host || host === 'localhost' || host === '127.0.0.1' || host === '::1') return false;
    return host.includes('.');
  } catch {
    return false;
  }
}

export function normalizeEmployerLookupName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(?:private\s+limited|pvt\.?\s*ltd\.?|ltd\.?|inc\.?|llc|corp\.?|corporation|technologies|technology|software|india)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function isDistinctRegionalOrEarlyCareerBoard(
  boardId: string | undefined,
  organization: string
): boolean {
  const combined = `${boardId || ''} ${organization}`.toLowerCase();
  return /\b(?:early[\s_-]?careers?|university|campus|new[\s_-]?grad|grad(?:uate)?|intern(?:ship)?|india|apac|emea)\b/.test(
    combined
  ) || /(?:earlycareers|university|campus|india|grad)$/i.test(boardId || '');
}

/**
 * Validates raw manifest JSON (string with optional BOM or parsed object) strictly
 * without silently coercing invalid URLs or unsupported garbage.
 */
export function validateEmployerDiscoveryManifest(
  rawInput: unknown
): DiscoveryManifestValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  let parsed: unknown = rawInput;
  if (typeof rawInput === 'string') {
    const cleanStr = stripUtf8BomClientSafe(rawInput).trim();
    if (!cleanStr) {
      return {
        valid: false,
        errors: ['Discovery manifest is empty.'],
        warnings: [],
        manifest: null,
      };
    }
    try {
      parsed = JSON.parse(cleanStr);
    } catch (err) {
      return {
        valid: false,
        errors: [
          `Discovery manifest JSON parse failed: ${err instanceof Error ? err.message : String(err)}`,
        ],
        warnings: [],
        manifest: null,
      };
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      valid: false,
      errors: ['Discovery manifest root must be a JSON object.'],
      warnings: [],
      manifest: null,
    };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.schemaVersion !== 1) {
    errors.push(`Unsupported discovery manifest schemaVersion: ${String(obj.schemaVersion)} (expected 1).`);
  }
  if (!Array.isArray(obj.entries)) {
    errors.push('Discovery manifest "entries" must be an array.');
  }

  if (errors.length > 0) {
    return { valid: false, errors, warnings, manifest: null };
  }

  const validEntries: DiscoveryManifestEntryRaw[] = [];
  const seenProviderBoard = new Set<string>();

  for (let i = 0; i < (obj.entries as unknown[]).length; i += 1) {
    const item = (obj.entries as unknown[])[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      errors.push(`Entry[${i}] is not an object.`);
      continue;
    }
    const e = item as Record<string, unknown>;
    const provider = typeof e.provider === 'string' ? e.provider.trim().toLowerCase() : '';
    const boardId = typeof e.boardId === 'string' ? e.boardId.trim() : '';
    const organization = typeof e.organization === 'string' ? e.organization.trim() : '';
    const evidenceUrl = typeof e.evidenceUrl === 'string' ? e.evidenceUrl.trim() : '';
    const careersUrl =
      typeof e.careersUrl === 'string' && e.careersUrl.trim()
        ? e.careersUrl.trim()
        : evidenceUrl;

    if (!VALID_PROVIDER_SET.has(provider)) {
      errors.push(`Entry[${i}] (${organization || boardId || 'unknown'}) has invalid provider "${provider}".`);
      continue;
    }
    if (!boardId) {
      errors.push(`Entry[${i}] (${organization || provider}) is missing required boardId.`);
      continue;
    }
    if (!organization) {
      errors.push(`Entry[${i}] (${provider}:${boardId}) is missing required organization.`);
      continue;
    }
    if (!evidenceUrl || !isValidPublicHttpUrl(evidenceUrl)) {
      errors.push(`Entry[${i}] (${organization}) has invalid evidenceUrl "${evidenceUrl}".`);
      continue;
    }
    if (!isValidPublicHttpUrl(careersUrl)) {
      errors.push(`Entry[${i}] (${organization}) has invalid careersUrl "${careersUrl}".`);
      continue;
    }

    const dedupKey = `${provider}:${boardId.toLowerCase()}`;
    if (seenProviderBoard.has(dedupKey)) {
      warnings.push(`Duplicate (provider, boardId) key "${dedupKey}" skipped at Entry[${i}].`);
      continue;
    }
    seenProviderBoard.add(dedupKey);

    const segment =
      typeof e.employerSegment === 'string' && VALID_SEGMENT_SET.has(e.employerSegment)
        ? (e.employerSegment as EmployerDiscoverySegment)
        : undefined;
    if (typeof e.employerSegment === 'string' && !segment) {
      warnings.push(`Entry[${i}] (${organization}) has unrecognized employerSegment "${e.employerSegment}".`);
    }

    const ownerApproved = e.ownerApproved === true;
    if (ownerApproved) {
      warnings.push(
        `Entry[${i}] (${organization}) had ownerApproved=true in research manifest; forced to false pending governance.`
      );
    }

    validEntries.push({
      provider: provider as DiscoveredAtsProviderSlug,
      boardId,
      organization,
      aliases: Array.isArray(e.aliases)
        ? e.aliases.filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
        : undefined,
      employerSegment: segment,
      careersUrl,
      evidenceUrl,
      geographicScope:
        e.geographicScope === 'Pan-India' ||
        e.geographicScope === 'Regional (India)' ||
        e.geographicScope === 'Global (Open to India)'
          ? e.geographicScope
          : 'Global (Open to India)',
      indiaRelevanceHint:
        typeof e.indiaRelevanceHint === 'string'
          ? (e.indiaRelevanceHint as DiscoveryIndiaRelevanceHint)
          : undefined,
      earlyCareerHiringEvidence:
        typeof e.earlyCareerHiringEvidence === 'string' ? e.earlyCareerHiringEvidence : null,
      discoveryMethod:
        typeof e.discoveryMethod === 'string'
          ? (e.discoveryMethod as DiscoveryMethod)
          : 'search_index_ats_board',
      discoveredOn: typeof e.discoveredOn === 'string' ? e.discoveredOn : '2026-12-16',
      status: typeof e.status === 'string' ? e.status : 'pending_verification',
      discoveryLifecycleState:
        typeof e.discoveryLifecycleState === 'string'
          ? (e.discoveryLifecycleState as DiscoveryLifecycleState)
          : undefined,
      apiSmokeTest:
        e.apiSmokeTest === 'passed' || e.apiSmokeTest === 'failed'
          ? e.apiSmokeTest
          : 'not_run',
      verificationOutcome:
        typeof e.verificationOutcome === 'string'
          ? (e.verificationOutcome as DiscoveryVerificationOutcome)
          : 'not_run',
      lastVerificationAttemptAt:
        typeof e.lastVerificationAttemptAt === 'string' ? e.lastVerificationAttemptAt : null,
      lastSuccessfulApiVerificationAt:
        typeof e.lastSuccessfulApiVerificationAt === 'string'
          ? e.lastSuccessfulApiVerificationAt
          : null,
      unsupportedProviderReason:
        typeof e.unsupportedProviderReason === 'string' ? e.unsupportedProviderReason : null,
      permissionStatus: 'prohibited_or_unverified',
      ownerApproved: false,
      failureReason: typeof e.failureReason === 'string' ? e.failureReason : null,
      liveVerifiedSnapshot:
        e.liveVerifiedSnapshot &&
        typeof e.liveVerifiedSnapshot === 'object' &&
        typeof (e.liveVerifiedSnapshot as { verifiedOn?: unknown }).verifiedOn === 'string'
          ? (e.liveVerifiedSnapshot as DiscoveryManifestEntryRaw['liveVerifiedSnapshot'])
          : undefined,
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    manifest: {
      schemaVersion: 1,
      description:
        typeof obj.description === 'string'
          ? obj.description
          : 'Employer ATS discovery manifest',
      entries: validEntries,
    },
  };
}

export function createDiscoveredAtsCandidate(
  input: DiscoveredCandidateInput
): MasterSourceCandidate {
  const providerLabel = getAtsProviderDisplayLabel(input.provider);
  const supportedAutomated = isSupportedAutomatedAtsProvider(input.provider);
  const cleanBoardId = input.boardId.trim();
  const normalizedSlug = cleanBoardId.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  const id = `disc-${input.provider.replace(/_/g, '-')}-${normalizedSlug}`;

  const rawWebsite = input.careersUrl || input.evidenceUrl || '';
  const evidenceLinks = Array.from(
    new Set([input.careersUrl, input.evidenceUrl].filter((u): u is string => Boolean(u && isValidPublicHttpUrl(u))))
  );

  let officialDiscoveryUrl = rawWebsite;
  let allowedPaths: string[] | undefined;
  let allowedDomains: string[] = [];

  try {
    const parsed = new URL(rawWebsite);
    const orgDomain = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (input.provider === 'greenhouse') {
      officialDiscoveryUrl = buildGreenhouseJobsEndpointUrl(cleanBoardId, false);
      allowedPaths = [`/v1/boards/${cleanBoardId.toLowerCase()}/jobs`];
      allowedDomains = Array.from(
        new Set([
          orgDomain,
          GREENHOUSE_API_HOST,
          'boards.greenhouse.io',
          'job-boards.greenhouse.io',
        ])
      );
    } else if (input.provider === 'lever') {
      officialDiscoveryUrl = buildLeverPostingsEndpointUrl(cleanBoardId);
      allowedPaths = [`/v0/postings/${cleanBoardId.toLowerCase()}`];
      allowedDomains = Array.from(
        new Set([orgDomain, LEVER_API_HOST, 'jobs.lever.co'])
      );
    } else if (input.provider === 'ashby') {
      officialDiscoveryUrl = buildAshbyJobBoardEndpointUrl(cleanBoardId, true);
      allowedPaths = [`/posting-api/job-board/${cleanBoardId}`];
      allowedDomains = Array.from(
        new Set([orgDomain, ASHBY_API_HOST, 'jobs.ashbyhq.com'])
      );
    } else {
      officialDiscoveryUrl = input.evidenceUrl || rawWebsite;
      allowedDomains = Array.from(new Set([orgDomain]));
    }
  } catch {
    allowedDomains = [];
  }

  const discoveryNorm = normalizeSourceDomainAndUrl(officialDiscoveryUrl);
  const canonicalDiscoveryUrl = discoveryNorm.isValid
    ? discoveryNorm.canonicalUrl
    : officialDiscoveryUrl;
  const websiteNorm = normalizeSourceDomainAndUrl(rawWebsite);
  const canonicalWebsiteUrl = websiteNorm.isValid ? websiteNorm.canonicalUrl : rawWebsite;

  const isEndpointUnresolved =
    input.provider === 'custom_portal' ||
    input.provider === 'unknown' ||
    input.status === 'unresolved_endpoint' ||
    input.discoveryLifecycleState === 'discovered_endpoint_unresolved';

  const endpointConfidence: SourceEndpointConfidence = isEndpointUnresolved
    ? 'homepage_only_unresolved'
    : 'established_official';

  const recommendedConnectorType: ConnectorType =
    input.provider === 'greenhouse'
      ? 'greenhouse_job_board'
      : input.provider === 'lever'
        ? 'lever_job_board'
        : input.provider === 'ashby'
          ? 'ashby_job_board'
          : 'manual_and_org_submission';

  const acquisitionClassification: SourceAcquisitionClassification = supportedAutomated
    ? 'official_api'
    : 'manual_editorial_discovery';

  const expectedAcquisitionMethod: SourceAcquisitionMethod = supportedAutomated
    ? 'official_api'
    : 'manual_submission';

  const defaultLifecycle: DiscoveryLifecycleState = isEndpointUnresolved
    ? 'discovered_endpoint_unresolved'
    : !supportedAutomated
      ? 'unsupported_provider'
      : input.apiSmokeTest === 'passed'
        ? 'api_smoke_passed_unapproved'
        : input.apiSmokeTest === 'failed'
          ? 'api_smoke_failed'
          : 'discovered_lead_unverified';

  const discoveryLifecycleState = input.discoveryLifecycleState || defaultLifecycle;

  const defaultUnsupportedReason = supportedAutomated
    ? null
    : input.unsupportedProviderReason ||
      (isEndpointUnresolved
        ? `Official careers page discovered for ${input.organization}; exact public ATS job feed endpoint is unresolved and kept manual.`
        : `${providerLabel} is tracked honestly as an unsupported automated ATS provider in EligibleIQ; maintained as a manual / link-only discovery lead.`);

  const allEvidenceUrls = Array.from(
    new Set([
      ...(supportedAutomated
        ? [
            input.provider === 'greenhouse'
              ? GREENHOUSE_API_DOCS_URL
              : input.provider === 'lever'
                ? LEVER_API_DOCS_URL
                : ASHBY_API_DOCS_URL,
          ]
        : []),
      ...evidenceLinks,
      ...(canonicalDiscoveryUrl ? [canonicalDiscoveryUrl] : []),
    ])
  );

  const verificationOutcome: DiscoveryVerificationOutcome =
    input.verificationOutcome ||
    (isEndpointUnresolved
      ? 'endpoint_unresolved'
      : !supportedAutomated
        ? 'unsupported_provider'
        : 'not_run');

  const sourceTitleSuffix = supportedAutomated
    ? `${providerLabel} Public ATS Lead`
    : `${providerLabel}`;

  return {
    id,
    deterministicSourceId: computeDeterministicSourceId({
      candidateId: id,
      name: `${input.organization} (${sourceTitleSuffix})`,
      canonicalEndpointUrl: canonicalDiscoveryUrl,
    }),
    sourceName: `${input.organization} (${sourceTitleSuffix})`,
    organization: input.organization,
    aliases: input.aliases && input.aliases.length > 0 ? input.aliases : undefined,
    employerSegment: input.employerSegment,
    candidateGroup: 'employer_ats_boards',
    officialDiscoveryUrl: canonicalDiscoveryUrl,
    officialWebsiteUrl: canonicalWebsiteUrl,
    endpointConfidence,
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Internships', 'Jobs', 'Student programs'],
    geographicScope: input.geographicScope || 'Global (Open to India)',
    indiaRelevanceHint: input.indiaRelevanceHint,
    acquisitionClassification,
    expectedAcquisitionMethod,
    recommendedPollingIntervalMinutes: supportedAutomated ? 720 : 1440,
    permissionStatus: 'prohibited_or_unverified',
    robotsTxtStatus: supportedAutomated ? 'unverified' : 'not_applicable',
    evidenceUrls: allEvidenceUrls,
    allowedDomains,
    ...(allowedPaths ? { allowedPaths } : {}),
    accessRestrictions: supportedAutomated
      ? `Discovered official ${providerLabel} candidate lead for ${input.organization}. Pending live endpoint smoke check, ownership/terms verification, and explicit Super Admin approval.`
      : defaultUnsupportedReason ||
        `Tracked official employer portal (${providerLabel}). Automated ingestion is disabled pending connector support and explicit permission review.`,
    onboardingNotes: [
      `Discovered on ${input.discoveredOn || '2026-12-16'} via ${input.discoveryMethod || 'search_index_ats_board'}.`,
      `Smoke test: ${input.apiSmokeTest || 'not_run'} (${verificationOutcome}).`,
      input.liveVerifiedSnapshot
        ? `Live probe recorded ${input.liveVerifiedSnapshot.totalOpenJobs} total open jobs.`
        : 'Vacancy counts and live API verification snapshot remain unverified.',
      input.earlyCareerHiringEvidence ? `Evidence: ${input.earlyCareerHiringEvidence}` : '',
      'Remains Draft/Pending Verification until Super Admin review.',
    ]
      .filter(Boolean)
      .join(' '),
    requiresEditorialReview: true,
    automationEligible: false,
    ...(supportedAutomated ? { atsProvider: input.provider as SupportedAutomatedAtsProvider } : {}),
    atsProviderName: input.provider,
    atsBoardId: cleanBoardId,
    recommendedConnectorType,
    starterActivationRecommended: false,
    ...(input.liveVerifiedSnapshot ? { liveVerifiedSnapshot: input.liveVerifiedSnapshot } : {}),
    officialApiDocsUrl:
      input.provider === 'greenhouse'
        ? GREENHOUSE_API_DOCS_URL
        : input.provider === 'lever'
          ? LEVER_API_DOCS_URL
          : input.provider === 'ashby'
            ? ASHBY_API_DOCS_URL
            : null,
    discoveryMethod: input.discoveryMethod || 'search_index_ats_board',
    discoveredOn: input.discoveredOn || '2026-12-16',
    lastVerificationAttemptAt: input.lastVerificationAttemptAt ?? null,
    lastSuccessfulApiVerificationAt: input.lastSuccessfulApiVerificationAt ?? null,
    verificationOutcome,
    discoveryLifecycleState,
    earlyCareerHiringEvidence: input.earlyCareerHiringEvidence ?? null,
    unsupportedProviderReason: defaultUnsupportedReason,
    ownerApproved: false,
    failureReason: input.failureReason ?? null,
  };
}

function getHostnameNoWww(rawUrl: string | null | undefined): string {
  if (!rawUrl) return '';
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function getNormalizedUrlKey(rawUrl: string | null | undefined): string {
  if (!rawUrl) return '';
  const norm = normalizeSourceDomainAndUrl(rawUrl);
  const candidate = norm.isValid ? norm.canonicalUrl : rawUrl;
  return candidate.trim().toLowerCase().replace(/\/+$/, '');
}

/**
 * Multi-key deduplication across:
 * - deterministicSourceId / master candidate id
 * - (atsProvider, atsBoardId)
 * - canonical discovery endpoint URL
 * - official careers URL (excluding distinct regional/early-career boards or ATS migrations)
 * - normalized employer name + aliases (only when same provider or non-distinct board)
 *
 * Explicitly NEVER collapses distinct regional or early-career/graduate boards
 * (e.g., `zynga` vs `zyngaearlycareers`), and preserves ATS migration notes.
 */
export function deduplicateDiscoveryCandidates(
  candidates: readonly MasterSourceCandidate[],
  baselineCandidates: readonly MasterSourceCandidate[] = []
): DiscoveryDeduplicationResult {
  const uniqueCandidates: MasterSourceCandidate[] = [];
  const duplicatesRemoved: DiscoveryDeduplicationResult['duplicatesRemoved'] = [];
  const migrationNotesByCandidateId: Record<string, string[]> = {};

  const byDeterministicId = new Map<string, MasterSourceCandidate>();
  const byCandidateId = new Map<string, MasterSourceCandidate>();
  const byProviderBoard = new Map<string, MasterSourceCandidate>();
  const byEndpointUrl = new Map<string, MasterSourceCandidate>();
  const byCareersUrl = new Map<string, MasterSourceCandidate[]>();
  const byNormalizedName = new Map<string, MasterSourceCandidate[]>();

  const indexCandidate = (cand: MasterSourceCandidate) => {
    byDeterministicId.set(cand.deterministicSourceId, cand);
    byCandidateId.set(cand.id, cand);
    const providerKey = (cand.atsProviderName || cand.atsProvider || '').toLowerCase();
    if (providerKey && cand.atsBoardId) {
      byProviderBoard.set(`${providerKey}:${cand.atsBoardId.toLowerCase()}`, cand);
    }
    const endKey = getNormalizedUrlKey(cand.officialDiscoveryUrl);
    if (endKey) byEndpointUrl.set(endKey, cand);

    const careerKey = getNormalizedUrlKey(cand.officialWebsiteUrl);
    if (careerKey) {
      const existing = byCareersUrl.get(careerKey) || [];
      existing.push(cand);
      byCareersUrl.set(careerKey, existing);
    }

    const names = [cand.organization, ...(cand.aliases || [])]
      .map(normalizeEmployerLookupName)
      .filter(Boolean);
    for (const n of names) {
      const existing = byNormalizedName.get(n) || [];
      existing.push(cand);
      byNormalizedName.set(n, existing);
    }
  };

  for (const base of baselineCandidates) {
    indexCandidate(base);
  }

  for (const cand of candidates) {
    if (byCandidateId.has(cand.id)) {
      duplicatesRemoved.push({
        droppedCandidateId: cand.id,
        keptCandidateId: byCandidateId.get(cand.id)!.id,
        reason: 'Duplicate masterCandidateId',
        migrationDetected: false,
      });
      continue;
    }

    if (byDeterministicId.has(cand.deterministicSourceId)) {
      duplicatesRemoved.push({
        droppedCandidateId: cand.id,
        keptCandidateId: byDeterministicId.get(cand.deterministicSourceId)!.id,
        reason: 'Duplicate deterministicSourceId',
        migrationDetected: false,
      });
      continue;
    }

    const providerKey = (cand.atsProviderName || cand.atsProvider || '').toLowerCase();
    const boardKey = cand.atsBoardId ? `${providerKey}:${cand.atsBoardId.toLowerCase()}` : '';
    if (boardKey && byProviderBoard.has(boardKey)) {
      duplicatesRemoved.push({
        droppedCandidateId: cand.id,
        keptCandidateId: byProviderBoard.get(boardKey)!.id,
        reason: `Duplicate (provider, boardId) pair "${boardKey}"`,
        migrationDetected: false,
      });
      continue;
    }

    const endKey = getNormalizedUrlKey(cand.officialDiscoveryUrl);
    if (endKey && byEndpointUrl.has(endKey)) {
      duplicatesRemoved.push({
        droppedCandidateId: cand.id,
        keptCandidateId: byEndpointUrl.get(endKey)!.id,
        reason: `Duplicate canonical discovery endpoint "${endKey}"`,
        migrationDetected: false,
      });
      continue;
    }

    // Check employer name + career URL for duplicates vs distinct regional/graduate boards vs ATS migration
    const isSeparateProgramBoard = isDistinctRegionalOrEarlyCareerBoard(
      cand.atsBoardId,
      cand.organization
    );
    const normNames = [cand.organization, ...(cand.aliases || [])]
      .map(normalizeEmployerLookupName)
      .filter(Boolean);

    let duplicateTarget: MasterSourceCandidate | null = null;
    let duplicateReason = '';
    let migrationDetected = false;

    const candidateNamesList: MasterSourceCandidate[] = [];
    for (const n of normNames) {
      const matched = byNormalizedName.get(n);
      if (matched) candidateNamesList.push(...matched);
    }

    const candCareerKey = getNormalizedUrlKey(cand.officialWebsiteUrl);
    if (candCareerKey && byCareersUrl.has(candCareerKey)) {
      for (const existing of byCareersUrl.get(candCareerKey)!) {
        const existingProvider = (existing.atsProviderName || existing.atsProvider || '').toLowerCase();
        const existingIsSeparate = isDistinctRegionalOrEarlyCareerBoard(
          existing.atsBoardId,
          existing.organization
        );
        // Never collapse an early-career/regional board with a main board!
        if (isSeparateProgramBoard !== existingIsSeparate) continue;
        if (cand.atsBoardId && existing.atsBoardId && cand.atsBoardId.toLowerCase() !== existing.atsBoardId.toLowerCase()) {
          if (providerKey === existingProvider && (isSeparateProgramBoard || existingIsSeparate)) {
            continue;
          }
          // Same company & careers URL but different ATS provider -> preserve migration history!
          if (providerKey && existingProvider && providerKey !== existingProvider) {
            migrationDetected = true;
            const note = `Possible ATS migration detected from ${existingProvider} (${existing.atsBoardId}) to ${providerKey} (${cand.atsBoardId}).`;
            migrationNotesByCandidateId[cand.id] = [
              ...(migrationNotesByCandidateId[cand.id] || []),
              note,
            ];
            continue;
          }
        }
        // Generic shared ATS host (e.g. jobs.workable.com) does not mean duplicate employer!
        const host = getHostnameNoWww(cand.officialWebsiteUrl);
        const isGenericBoardHost =
          host === 'jobs.workable.com' ||
          host === 'jobs.lever.co' ||
          host === 'jobs.ashbyhq.com' ||
          host === 'boards.greenhouse.io' ||
          host === 'job-boards.greenhouse.io';
        if (isGenericBoardHost && cand.atsBoardId !== existing.atsBoardId) {
          continue;
        }
        duplicateTarget = existing;
        duplicateReason = `Duplicate official careersUrl "${candCareerKey}"`;
        break;
      }
    }

    if (!duplicateTarget && !isSeparateProgramBoard) {
      for (const existing of candidateNamesList) {
        if (existing.candidateGroup !== 'employer_ats_boards') continue;
        const existingProvider = (existing.atsProviderName || existing.atsProvider || '').toLowerCase();
        const existingIsSeparate = isDistinctRegionalOrEarlyCareerBoard(
          existing.atsBoardId,
          existing.organization
        );
        if (existingIsSeparate) continue;

        if (providerKey && existingProvider && providerKey === existingProvider) {
          if (cand.atsBoardId && existing.atsBoardId && cand.atsBoardId.toLowerCase() === existing.atsBoardId.toLowerCase()) {
            duplicateTarget = existing;
            duplicateReason = `Normalized organization alias matched "${existing.organization}" on ${providerKey}`;
            break;
          }
        } else if (providerKey && existingProvider && providerKey !== existingProvider) {
          // Different ATS provider for the same organization -> keep both & record migration history
          migrationDetected = true;
          const note = `Historical ATS comparison: "${existing.organization}" also tracked on ${existingProvider} (${existing.atsBoardId || existing.id}).`;
          migrationNotesByCandidateId[cand.id] = [
            ...(migrationNotesByCandidateId[cand.id] || []),
            note,
          ];
        }
      }
    }

    if (duplicateTarget) {
      duplicatesRemoved.push({
        droppedCandidateId: cand.id,
        keptCandidateId: duplicateTarget.id,
        reason: duplicateReason,
        migrationDetected,
      });
      continue;
    }

    const enriched: MasterSourceCandidate = migrationNotesByCandidateId[cand.id]
      ? {
          ...cand,
          migrationNotes: migrationNotesByCandidateId[cand.id],
          onboardingNotes: `${cand.onboardingNotes} ${migrationNotesByCandidateId[cand.id].join(' ')}`.trim(),
        }
      : cand;

    uniqueCandidates.push(enriched);
    indexCandidate(enriched);
  }

  return {
    uniqueCandidates,
    duplicatesRemoved,
    migrationNotesByCandidateId,
  };
}

const VALIDATED_MANIFEST_RESULT = validateEmployerDiscoveryManifest(rawDiscoveryManifest);

export const DISCOVERY_MANIFEST_VALIDATION = VALIDATED_MANIFEST_RESULT;

export const DISCOVERED_MANIFEST_ENTRIES: readonly DiscoveryManifestEntryRaw[] =
  VALIDATED_MANIFEST_RESULT.manifest?.entries || [];

export const DISCOVERED_EMPLOYER_CANDIDATES: readonly MasterSourceCandidate[] =
  DISCOVERED_MANIFEST_ENTRIES.map((entry) =>
    createDiscoveredAtsCandidate({
      provider: entry.provider,
      boardId: entry.boardId,
      organization: entry.organization,
      aliases: entry.aliases,
      employerSegment: entry.employerSegment,
      careersUrl: entry.careersUrl || entry.evidenceUrl,
      evidenceUrl: entry.evidenceUrl,
      geographicScope: entry.geographicScope,
      indiaRelevanceHint: entry.indiaRelevanceHint,
      earlyCareerHiringEvidence: entry.earlyCareerHiringEvidence,
      discoveryMethod: entry.discoveryMethod,
      discoveredOn: entry.discoveredOn,
      status: entry.status,
      discoveryLifecycleState: entry.discoveryLifecycleState,
      apiSmokeTest: entry.apiSmokeTest,
      verificationOutcome: entry.verificationOutcome,
      lastVerificationAttemptAt: entry.lastVerificationAttemptAt,
      lastSuccessfulApiVerificationAt: entry.lastSuccessfulApiVerificationAt,
      unsupportedProviderReason: entry.unsupportedProviderReason,
      permissionStatus: entry.permissionStatus,
      ownerApproved: entry.ownerApproved,
      failureReason: entry.failureReason,
      liveVerifiedSnapshot: entry.liveVerifiedSnapshot,
    })
  );

/**
 * Backward-compatible alias preserved for C02.03C.01 imports.
 * Derived directly from `data/employer-ats-discovery-c02-03c-01.json` (zero duplication).
 */
export const DISCOVERED_ATS_CANDIDATES_STATIC: readonly MasterSourceCandidate[] =
  DISCOVERED_EMPLOYER_CANDIDATES;
