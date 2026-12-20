/**
 * EligibleIQ C01.02 - Master Official Opportunity Source Registry
 *
 * Expandable candidate source library grounded in the canonical Firestore `/sources`
 * governance schema (`SourceRegistryRecord`).
 *
 * Governance & Honesty Invariants:
 * - Never auto-activates or auto-approves any candidate source.
 * - Never fabricates API endpoints, RSS feeds, partner approvals, or robots.txt results.
 * - Distinguishes official URLs (`established_official`) from unresolved parent homepages
 *   (`homepage_only_unresolved`) and login-gated/account portals (`login_gated_restricted`).
 * - Login-gated or account-based portals (AICTE Career Portal, TCS iON NQT, Forage,
 *   NCS protected listings, NATS/NAPS student portals) remain manual/link-only pathways
 *   until an explicit partner or API integration is verified and approved.
 */

import type { OpportunityCategory } from '@/lib/opportunities-data';
import type { DurableSourceDocument } from '@/lib/ingestion/durable-firestore-store';
import {
  computeDeterministicSourceId,
  normalizeSourceDomainAndUrl,
  type SourceAcquisitionClassification,
  type SourceAcquisitionMethod,
  type SourceEndpointConfidence,
  type SourcePermissionStatus,
  type SourceRegistryRecord,
  type SourceTaxonomyCategorySlug,
} from '@/lib/ingestion/source-registry';
import type { SourceOnboardingPrefill } from '@/lib/catalogue/coverage-audit';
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
import {
  ALL_ATS_PROVIDER_SLUGS,
  DISCOVERED_EMPLOYER_CANDIDATES,
  EMPLOYER_DISCOVERY_SEGMENTS,
  deduplicateDiscoveryCandidates,
  getAtsProviderDisplayLabel,
  getDiscoveryLifecycleLabel,
  isSupportedAutomatedAtsProvider,
  normalizeEmployerLookupName,
  type DiscoveredAtsProviderSlug,
  type DiscoveryIndiaRelevanceHint,
  type DiscoveryLifecycleState,
  type DiscoveryMethod,
  type DiscoveryVerificationOutcome,
  type EmployerDiscoverySegment,
} from '@/lib/ingestion/employer-ats-discovery';

export type MasterSourceCandidateGroup =
  | 'government_national'
  | 'psu_employers'
  | 'academic_research'
  | 'open_source'
  | 'developer_student_programs'
  | 'hackathons_competitions'
  | 'virtual_experiences'
  | 'qualification_based'
  | 'employer_ats_boards';

export type MasterSourceGeographicScope =
  | 'Pan-India'
  | 'Regional (India)'
  | 'Global (Open to India)';

export interface MasterSourceCandidate {
  id: string;
  deterministicSourceId: string;
  sourceName: string;
  organization: string;
  aliases?: string[];
  employerSegment?: EmployerDiscoverySegment;
  candidateGroup: MasterSourceCandidateGroup;
  officialDiscoveryUrl: string;
  officialWebsiteUrl: string;
  endpointConfidence: SourceEndpointConfidence;
  sourceCategory: SourceTaxonomyCategorySlug;
  supportedOpportunityCategories: OpportunityCategory[];
  geographicScope: MasterSourceGeographicScope;
  indiaRelevanceHint?: DiscoveryIndiaRelevanceHint;
  acquisitionClassification: SourceAcquisitionClassification;
  expectedAcquisitionMethod: SourceAcquisitionMethod;
  recommendedPollingIntervalMinutes: number;
  permissionStatus: SourcePermissionStatus;
  robotsTxtStatus: SourceRegistryRecord['robotsTxtStatus'];
  evidenceUrls: string[];
  allowedDomains: string[];
  allowedPaths?: string[];
  accessRestrictions: string;
  onboardingNotes: string;
  requiresEditorialReview: boolean;
  automationEligible: boolean;
  atsProvider?: 'greenhouse' | 'lever' | 'ashby';
  atsProviderName?: DiscoveredAtsProviderSlug;
  atsBoardId?: string;
  recommendedConnectorType?: ConnectorType;
  starterActivationRecommended?: boolean;
  liveVerifiedSnapshot?: {
    verifiedOn: string;
    totalOpenJobs: number;
    indiaRelevantJobs: number;
  };
  officialApiDocsUrl?: string | null;
  usageTermsUrl?: string | null;
  employerRestrictions?: string | null;
  permittedAcquisitionScope?: string | null;
  permittedDisplayScope?: string | null;
  defaultTimeoutMs?: number | null;
  discoveryMethod?: DiscoveryMethod;
  discoveredOn?: string;
  lastVerificationAttemptAt?: string | null;
  lastSuccessfulApiVerificationAt?: string | null;
  verificationOutcome?: DiscoveryVerificationOutcome;
  discoveryLifecycleState?: DiscoveryLifecycleState;
  earlyCareerHiringEvidence?: string | null;
  unsupportedProviderReason?: string | null;
  ownerApproved?: boolean;
  failureReason?: string | null;
  migrationNotes?: string[];
}

export interface MasterCandidateGroupMeta {
  id: MasterSourceCandidateGroup;
  label: string;
  shortLabel: string;
  description: string;
}

export const MASTER_SOURCE_GROUPS: readonly MasterCandidateGroupMeta[] = [
  {
    id: 'government_national',
    label: 'Government & National Portals',
    shortLabel: 'Govt & National',
    description:
      'Ministries, AICTE, statutory commissions, national scholarship and apprenticeship portals, scientific missions, and state PSCs.',
  },
  {
    id: 'psu_employers',
    label: 'Public Sector Undertakings (PSUs)',
    shortLabel: 'PSUs',
    description:
      'Maharatna, Navratna, and strategic public-sector technical recruitment and graduate trainee career portals.',
  },
  {
    id: 'academic_research',
    label: 'Academic Research & Institutes',
    shortLabel: 'Academic Research',
    description:
      'IITs, IISc, IISERs, NITs, IIITs, NISER, TIFR, ICTS, JNCASR, ISI, IMSc, Science Academies, and CSIR research fellowships, visiting programs, and project traineeships.',
  },
  {
    id: 'open_source',
    label: 'Open Source Mentorships',
    shortLabel: 'Open Source',
    description:
      'Mentored open-source fellowships, digital public goods cohorts, and contributor pathways.',
  },
  {
    id: 'developer_student_programs',
    label: 'Developer & Student Programs',
    shortLabel: 'Dev & Student',
    description:
      'Cloud arcades, campus developer communities, student ambassador programs, and technical academies.',
  },
  {
    id: 'hackathons_competitions',
    label: 'Hackathons & Hiring Challenges',
    shortLabel: 'Hackathons',
    description:
      'National innovation challenges, corporate hiring hackathons, and competitive engineering platforms.',
  },
  {
    id: 'virtual_experiences',
    label: 'Virtual Experiences & Simulations',
    shortLabel: 'Virtual Experiences',
    description:
      'Self-paced job simulations, virtual internships, and structured guided industry learning cohorts.',
  },
  {
    id: 'qualification_based',
    label: 'Qualification & Exam Pathways',
    shortLabel: 'Exam & Score Routes',
    description:
      'GATE, CSIR/UGC NET, NPTEL, BARC OCES/DGFS, TCS iON NQT, and direct assessment recruitment routes.',
  },
  {
    id: 'employer_ats_boards',
    label: 'Official Employer ATS Boards (Greenhouse / Lever / Ashby)',
    shortLabel: 'Employer ATS',
    description:
      'Live-verified official employer public job board JSON APIs (Greenhouse, Lever, Ashby) hiring Indian students, interns, and early-career graduates across engineering, AI/ML, data, security, product, design, finance, operations, and business tracks.',
  },
];

export const ACQUISITION_CLASSIFICATION_META: ReadonlyArray<{
  value: SourceAcquisitionClassification;
  label: string;
  canonicalMethod: SourceAcquisitionMethod;
  automatedDefault: boolean;
  summary: string;
}> = [
  {
    value: 'official_api',
    label: 'Official API',
    canonicalMethod: 'official_api',
    automatedDefault: true,
    summary: 'Structured REST/JSON API governed by documented public or partner API terms.',
  },
  {
    value: 'authorized_partner_feed',
    label: 'Authorized Partner Feed',
    canonicalMethod: 'authorized_partner_feed',
    automatedDefault: true,
    summary: 'Contracted or signed partner feed requiring formal organization agreement evidence.',
  },
  {
    value: 'rss_atom_xml',
    label: 'RSS / Atom / XML Feed',
    canonicalMethod: 'rss_atom_feed',
    automatedDefault: true,
    summary: 'Public syndication XML feed supporting conditional ETag/Last-Modified polling.',
  },
  {
    value: 'permitted_public_html',
    label: 'Permitted Public HTML',
    canonicalMethod: 'permitted_public_web_crawler',
    automatedDefault: true,
    summary: 'Public notice pages only; blocked until robots.txt check returns explicit permission.',
  },
  {
    value: 'official_pdf_circulars',
    label: 'Official PDF Circulars',
    canonicalMethod: 'manual_submission',
    automatedDefault: false,
    summary: 'Official recruitment/fellowship PDF circulars checked by curators until structured feed exists.',
  },
  {
    value: 'manual_editorial_discovery',
    label: 'Manual Editorial Discovery',
    canonicalMethod: 'manual_submission',
    automatedDefault: false,
    summary: 'Curator-checked official noticeboards and cyclical program windows.',
  },
  {
    value: 'organization_submission',
    label: 'Organization Submissions',
    canonicalMethod: 'organization_portal_submission',
    automatedDefault: false,
    summary: 'First-party verified organization submissions via the Organization Portal.',
  },
  {
    value: 'restricted_account_based',
    label: 'Restricted Account-Based',
    canonicalMethod: 'manual_submission',
    automatedDefault: false,
    summary: 'Login, eKYC, or session-gated portals kept strictly on manual or link-only pathways.',
  },
];

interface CandidateInput {
  id: string;
  sourceName: string;
  organization: string;
  candidateGroup: MasterSourceCandidateGroup;
  officialDiscoveryUrl: string;
  officialWebsiteUrl?: string;
  endpointConfidence: SourceEndpointConfidence;
  sourceCategory: SourceTaxonomyCategorySlug;
  supportedOpportunityCategories: OpportunityCategory[];
  geographicScope: MasterSourceGeographicScope;
  acquisitionClassification: SourceAcquisitionClassification;
  recommendedPollingIntervalMinutes: number;
  evidenceUrls?: string[];
  allowedPaths?: string[];
  accessRestrictions: string;
  onboardingNotes: string;
}

function mapClassificationToCanonicalMethod(
  classification: SourceAcquisitionClassification
): SourceAcquisitionMethod {
  return (
    ACQUISITION_CLASSIFICATION_META.find((item) => item.value === classification)
      ?.canonicalMethod || 'manual_submission'
  );
}

function createCandidate(input: CandidateInput): MasterSourceCandidate {
  const discoveryNorm = normalizeSourceDomainAndUrl(input.officialDiscoveryUrl);
  const websiteUrl =
    input.officialWebsiteUrl ||
    (discoveryNorm.isValid ? new URL(discoveryNorm.canonicalUrl).origin : input.officialDiscoveryUrl);
  const websiteNorm = normalizeSourceDomainAndUrl(websiteUrl);

  const canonicalDiscoveryUrl = discoveryNorm.isValid
    ? discoveryNorm.canonicalUrl
    : input.officialDiscoveryUrl;
  const canonicalWebsiteUrl = websiteNorm.isValid ? websiteNorm.canonicalUrl : websiteUrl;

  const expectedAcquisitionMethod = mapClassificationToCanonicalMethod(
    input.acquisitionClassification
  );
  const isManualOrRestricted =
    expectedAcquisitionMethod === 'manual_submission' ||
    expectedAcquisitionMethod === 'organization_portal_submission' ||
    expectedAcquisitionMethod === 'admin_created' ||
    input.acquisitionClassification === 'restricted_account_based' ||
    input.endpointConfidence === 'login_gated_restricted';

  const domains = Array.from(
    new Set(
      [discoveryNorm.canonicalDomain, websiteNorm.canonicalDomain].filter(
        (d) => Boolean(d) && d.includes('.')
      )
    )
  );

  let inferredPaths = input.allowedPaths;
  if (!inferredPaths && discoveryNorm.isValid) {
    try {
      const p = new URL(discoveryNorm.canonicalUrl).pathname;
      if (p && p !== '/') {
        inferredPaths = [p];
      }
    } catch {
      // ignore
    }
  }

  const evidenceUrls = Array.from(
    new Set((input.evidenceUrls || [canonicalDiscoveryUrl]).filter((u) => u.startsWith('http')))
  );

  return {
    id: input.id,
    deterministicSourceId: computeDeterministicSourceId({
      candidateId: input.id,
      name: input.sourceName,
      canonicalEndpointUrl: canonicalDiscoveryUrl,
    }),
    sourceName: input.sourceName,
    organization: input.organization,
    candidateGroup: input.candidateGroup,
    officialDiscoveryUrl: canonicalDiscoveryUrl,
    officialWebsiteUrl: canonicalWebsiteUrl,
    endpointConfidence: input.endpointConfidence,
    sourceCategory: input.sourceCategory,
    supportedOpportunityCategories: input.supportedOpportunityCategories,
    geographicScope: input.geographicScope,
    acquisitionClassification: input.acquisitionClassification,
    expectedAcquisitionMethod,
    recommendedPollingIntervalMinutes: input.recommendedPollingIntervalMinutes,
    // Candidates ALWAYS enter governance unverified so automated runs never bypass audit.
    permissionStatus: 'prohibited_or_unverified',
    robotsTxtStatus: isManualOrRestricted ? 'not_applicable' : 'unverified',
    evidenceUrls,
    allowedDomains: domains,
    ...(inferredPaths && inferredPaths.length > 0 ? { allowedPaths: inferredPaths } : {}),
    accessRestrictions: input.accessRestrictions,
    onboardingNotes: input.onboardingNotes,
    requiresEditorialReview: true,
    automationEligible: !isManualOrRestricted,
  };
}

interface AtsBoardCandidateInput {
  provider: 'greenhouse' | 'lever' | 'ashby';
  boardId: string;
  organization: string;
  careersUrl: string;
  geographicScope: MasterSourceGeographicScope;
  roleTracksSummary: string;
  totalOpenJobs?: number;
  indiaRelevantJobs?: number;
  verifiedOn?: string;
  liveVerifiedSnapshot?: {
    verifiedOn: string;
    totalOpenJobs: number;
    indiaRelevantJobs: number;
  };
  employerSegment?: EmployerDiscoverySegment;
  indiaRelevanceHint?: DiscoveryIndiaRelevanceHint;
  starterActivationRecommended?: boolean;
  defaultTimeoutMs?: number;
}

function inferEmployerSegment(input: AtsBoardCandidateInput): EmployerDiscoverySegment {
  if (input.employerSegment) return input.employerSegment;
  const hay = `${input.organization} ${input.roleTracksSummary}`.toLowerCase();
  if (/\b(?:fintech|payments|trading|quant|banking|credit|wealth|fraud|fampay|paytm|cred|zeta|razorpay|groww|coinbase|adyen|sardine|worldquant|imc|tower research)\b/.test(hay)) {
    return 'fintech_and_financial_services';
  }
  if (/\b(?:consulting|celonis|agoda|flexport|supply chain)\b/.test(hay)) {
    return 'consulting_analytics_and_enterprise';
  }
  if (/\b(?:edtech|coursera|figma|design)\b/.test(hay)) {
    return 'student_friendly_and_non_swe';
  }
  if (/\b(?:ai|ml|security|cyber|cloud|observability|data|saas|anthropic|databricks|glean|rubrik|zscaler|mongodb|elastic|okta|jfrog|datadog|fivetran|sumo|new relic|druva|netskope|cloudflare|harness|mixpanel|sarvam|composio|atlan|supabase|elevenlabs|signoz|plane|sanity|anyscale|deepgram|hackerone|semgrep|temporal)\b/.test(hay)) {
    return 'ai_saas_and_cybersecurity';
  }
  if (input.geographicScope === 'Pan-India') {
    return 'indian_startups_and_tech';
  }
  return 'global_tech_and_product';
}

function inferIndiaRelevanceHint(input: AtsBoardCandidateInput): DiscoveryIndiaRelevanceHint {
  if (input.indiaRelevanceHint) return input.indiaRelevanceHint;
  const tracks = input.roleTracksSummary.toLowerCase();
  if (tracks.includes('global remote')) return 'global_remote_india_eligible';
  if (tracks.includes('remote india') || tracks.includes('india / remote')) return 'remote_india';
  return 'india_based';
}

export function createAtsBoardCandidate(input: AtsBoardCandidateInput): MasterSourceCandidate {
  const providerLabel =
    input.provider === 'greenhouse'
      ? 'Greenhouse'
      : input.provider === 'lever'
        ? 'Lever'
        : 'Ashby';
  const id = `ats-${input.provider === 'greenhouse' ? 'gh' : input.provider}-${input.boardId
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')}`;

  const officialDiscoveryUrl =
    input.provider === 'greenhouse'
      ? buildGreenhouseJobsEndpointUrl(input.boardId, false)
      : input.provider === 'lever'
        ? buildLeverPostingsEndpointUrl(input.boardId)
        : buildAshbyJobBoardEndpointUrl(input.boardId, true);

  const apiDocsUrl =
    input.provider === 'greenhouse'
      ? GREENHOUSE_API_DOCS_URL
      : input.provider === 'lever'
        ? LEVER_API_DOCS_URL
        : ASHBY_API_DOCS_URL;

  const usageTermsUrl =
    input.provider === 'greenhouse'
      ? 'https://legal.greenhouse.io/'
      : input.provider === 'lever'
        ? 'https://www.lever.co/terms-of-service/'
        : 'https://www.ashbyhq.com/terms';

  const recommendedConnectorType: ConnectorType =
    input.provider === 'greenhouse'
      ? 'greenhouse_job_board'
      : input.provider === 'lever'
        ? 'lever_job_board'
        : 'ashby_job_board';

  const parsedWebsite = new URL(input.careersUrl);
  const orgDomain = parsedWebsite.hostname.toLowerCase().replace(/^www\./, '');

  const allowedDomains =
    input.provider === 'greenhouse'
      ? Array.from(
          new Set([
            orgDomain,
            GREENHOUSE_API_HOST,
            'boards.greenhouse.io',
            'job-boards.greenhouse.io',
          ])
        )
      : input.provider === 'lever'
        ? Array.from(new Set([orgDomain, LEVER_API_HOST, 'jobs.lever.co']))
        : Array.from(new Set([orgDomain, ASHBY_API_HOST, 'jobs.ashbyhq.com']));

  const allowedPaths =
    input.provider === 'greenhouse'
      ? [`/v1/boards/${input.boardId.toLowerCase()}/jobs`]
      : input.provider === 'lever'
        ? [`/v0/postings/${input.boardId.toLowerCase()}`]
        : [`/posting-api/job-board/${input.boardId}`];

  const employerRestrictions = `Public read-only ${providerLabel} job board for ${input.organization} (${input.careersUrl}). No applicant form automation, no login bypass, respect rate-limit ceiling and robots/terms restrictions.`;
  const permittedAcquisitionScope = `Read-only GET requests to documented ${providerLabel} public job-board JSON API (${allowedPaths.join(', ')}) at <= 12 req/min.`;
  const permittedDisplayScope = `Store normalized metadata and concise factual summary in EligibleIQ with canonical attribution to ${input.organization} and direct outbound apply link to the official posting URL.`;

  const snapshot =
    input.liveVerifiedSnapshot ??
    (typeof input.totalOpenJobs === 'number' && typeof input.indiaRelevantJobs === 'number'
      ? {
          verifiedOn: input.verifiedOn || '2026-12-15',
          totalOpenJobs: input.totalOpenJobs,
          indiaRelevantJobs: input.indiaRelevantJobs,
        }
      : undefined);

  const onboardingNotes = snapshot
    ? `Live-verified via secureExternalFetch on ${snapshot.verifiedOn} (${snapshot.totalOpenJobs} total jobs, ${snapshot.indiaRelevantJobs} India-relevant openings). Tracks: ${input.roleTracksSummary}. Remains Draft/Pending Verification until explicitly reviewed and approved by Super Admin.`
    : `Public ${providerLabel} board discovered (Pending live ATS smoke verification). Tracks: ${input.roleTracksSummary}. Remains Draft/Pending Verification until explicitly reviewed and approved by Super Admin.`;

  const base = createCandidate({
    id,
    sourceName: `${input.organization} Official Careers (${providerLabel} Public ATS API)`,
    organization: input.organization,
    candidateGroup: 'employer_ats_boards',
    officialDiscoveryUrl,
    officialWebsiteUrl: input.careersUrl,
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Internships', 'Jobs', 'Student programs'],
    geographicScope: input.geographicScope,
    acquisitionClassification: 'official_api',
    recommendedPollingIntervalMinutes: 720,
    evidenceUrls: [apiDocsUrl, usageTermsUrl, input.careersUrl, officialDiscoveryUrl],
    allowedPaths,
    accessRestrictions: `Documented public read-only ${providerLabel} job board JSON API. No authentication bypass, no scraping of login-gated portals, rate-limited polling (<= 6 req/min), and strict student/early-career audience filtering before staging.`,
    onboardingNotes,
  });

  return {
    ...base,
    employerSegment: inferEmployerSegment(input),
    indiaRelevanceHint: inferIndiaRelevanceHint(input),
    allowedDomains,
    allowedPaths,
    atsProvider: input.provider,
    atsProviderName: input.provider,
    atsBoardId: input.boardId,
    recommendedConnectorType,
    starterActivationRecommended: Boolean(snapshot && input.starterActivationRecommended),
    ...(snapshot ? { liveVerifiedSnapshot: snapshot } : {}),
    officialApiDocsUrl: apiDocsUrl,
    usageTermsUrl,
    employerRestrictions,
    permittedAcquisitionScope,
    permittedDisplayScope,
    defaultTimeoutMs: input.defaultTimeoutMs ?? null,
    discoveryMethod: snapshot ? 'cli_probe_verified' : 'search_index_ats_board',
    discoveredOn: snapshot?.verifiedOn || '2026-12-16',
    lastVerificationAttemptAt: snapshot ? `${snapshot.verifiedOn}T00:00:00Z` : null,
    lastSuccessfulApiVerificationAt: snapshot ? `${snapshot.verifiedOn}T00:00:00Z` : null,
    verificationOutcome: snapshot
      ? snapshot.totalOpenJobs > 0
        ? 'passed_with_openings'
        : 'passed_empty_board'
      : 'not_run',
    discoveryLifecycleState: snapshot
      ? 'api_smoke_passed_unapproved'
      : 'ownership_confirmed_unverified_api',
    earlyCareerHiringEvidence: input.roleTracksSummary,
    unsupportedProviderReason: null,
    ownerApproved: false,
    failureReason: null,
  };
}

const BASELINE_MASTER_SOURCE_CANDIDATES: readonly MasterSourceCandidate[] = [
  // Additional scholarship and fellowship programme discovery seeds. All remain unapproved.
  createCandidate({
    id: "sch-inspire-dst", sourceName: "DST INSPIRE Scholarship & Fellowship Portal", organization: "Department of Science & Technology",
    candidateGroup: "government_national", officialDiscoveryUrl: "https://online-inspire.gov.in/",
    endpointConfidence: 'established_official', sourceCategory: "official_government_ministry",
    supportedOpportunityCategories: ["Scholarships","Fellowships","Research"], geographicScope: "Pan-India",
    acquisitionClassification: "manual_editorial_discovery", recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: "Multiple schemes; applicant login is restricted.", onboardingNotes: "Review individual SHE, fellowship and faculty calls and their official dates; never automate applicant accounts.",
  }),
  createCandidate({
    id: "sch-reliance-ug", sourceName: "Reliance Foundation Undergraduate Scholarships", organization: "Reliance Foundation",
    candidateGroup: "academic_research", officialDiscoveryUrl: "https://www.scholarships.reliancefoundation.org/UG_Scholarship",
    endpointConfidence: 'established_official', sourceCategory: "official_corporate_foundation_csr",
    supportedOpportunityCategories: ["Scholarships"], geographicScope: "Pan-India",
    acquisitionClassification: "permitted_public_html", recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: "Public programme page; separate application system may require registration.", onboardingNotes: "Inspect the exact cycle and official deadline; eligibility differs by cycle. Approve only the public programme path.",
  }),
  createCandidate({
    id: "sch-inlaks-main", sourceName: "Inlaks Scholarship", organization: "Inlaks Shivdasani Foundation",
    candidateGroup: "academic_research", officialDiscoveryUrl: "https://inlaksfoundation.org/opportunities/scholarship/",
    endpointConfidence: 'established_official', sourceCategory: "official_corporate_foundation_csr",
    supportedOpportunityCategories: ["Scholarships"], geographicScope: "Global (Open to India)",
    acquisitionClassification: "permitted_public_html", recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: "Public scholarship notice; applicant portal is separate.", onboardingNotes: "Verify citizenship, eligible programme and cycle; no implied open status from an evergreen page.",
  }),
  createCandidate({
    id: "sch-inlaks-weidenfeld", sourceName: "Inlaks Weidenfeld-Hoffmann Scholarship", organization: "Inlaks Shivdasani Foundation",
    candidateGroup: "academic_research", officialDiscoveryUrl: "https://inlaksfoundation.org/opportunities/grants/the-inlaks-weidenfeld-hoffmann-scholarship/",
    endpointConfidence: 'established_official', sourceCategory: "official_corporate_foundation_csr",
    supportedOpportunityCategories: ["Scholarships"], geographicScope: "Global (Open to India)",
    acquisitionClassification: "permitted_public_html", recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: "Public programme notice; partner institution application requirements apply.", onboardingNotes: "Verify current cycle, university and programme eligibility; retain exact evidence.",
  }),
  createCandidate({
    id: "research-anrf-calls", sourceName: "ANRF Research Calls & Proposals", organization: "Anusandhan National Research Foundation",
    candidateGroup: "academic_research", officialDiscoveryUrl: "https://www.anrfonline.in/ANRF/HomePage",
    endpointConfidence: 'established_official', sourceCategory: "official_government_ministry",
    supportedOpportunityCategories: ["Research","Fellowships"], geographicScope: "Pan-India",
    acquisitionClassification: "manual_editorial_discovery", recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: "Multi-call index and authenticated proposal submission.", onboardingNotes: "Extract each notice separately with editorial review; never treat the index as one vacancy or access authenticated submissions.",
  }),
  createCandidate({
    id: "research-anrf-npdf", sourceName: "ANRF National Post Doctoral Fellowship", organization: "Anusandhan National Research Foundation",
    candidateGroup: "academic_research", officialDiscoveryUrl: "https://anrfonline.in/ANRF/npdf",
    endpointConfidence: 'established_official', sourceCategory: "official_government_ministry",
    supportedOpportunityCategories: ["Fellowships","Research"], geographicScope: "Pan-India",
    acquisitionClassification: "permitted_public_html", recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: "Public scheme page with separate proposal submissions.", onboardingNotes: "Keep the qualification and application window specific to the current call; no inferred opening.",
  }),
  createCandidate({
    id: "research-pmrf-guidelines", sourceName: "Prime Minister's Research Fellowship", organization: "PMRF",
    candidateGroup: "academic_research", officialDiscoveryUrl: "https://www.pmrf.in/guidelines-new.html",
    endpointConfidence: 'established_official', sourceCategory: "official_government_ministry",
    supportedOpportunityCategories: ["Fellowships","Research"], geographicScope: "Pan-India",
    acquisitionClassification: "manual_editorial_discovery", recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: "Institution-based nomination and official guidelines; not a direct open vacancy.", onboardingNotes: "Confirm participating institution and nomination window before publishing any opportunity.",
  }),
  createCandidate({
    id: "research-icssr-doctoral", sourceName: "ICSSR Doctoral Fellowships", organization: "Indian Council of Social Science Research",
    candidateGroup: "academic_research", officialDiscoveryUrl: "https://icssr.org/index.php/doctoral-fellowship",
    endpointConfidence: 'established_official', sourceCategory: "official_government_ministry",
    supportedOpportunityCategories: ["Fellowships","Research"], geographicScope: "Pan-India",
    acquisitionClassification: "manual_editorial_discovery", recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: "Scheme information and separate dated calls.", onboardingNotes: "Review the individual doctoral fellowship notice and application window; no auto-extraction from a multi-scheme index.",
  }),

  // =========================================================================
  // 1. GOVERNMENT & NATIONAL PORTALS
  // =========================================================================
  createCandidate({
    id: 'gov-aicte-national-internship',
    sourceName: 'AICTE National Internship Portal',
    organization: 'AICTE',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://internship.aicte-india.org/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Internships', 'Government'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'permitted_public_html',
    recommendedPollingIntervalMinutes: 720,
    accessRestrictions: 'Public browsing of featured cohorts; individual host applications require AICTE student login.',
    onboardingNotes:
      'Review AICTE terms and robots.txt for public internship directory listings before permitting automated extraction; keep third-party hosts moderated.',
  }),
  createCandidate({
    id: 'gov-aicte-corporate-hub',
    sourceName: 'AICTE Corporate Hub & Industry Schemes',
    organization: 'AICTE',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://www.aicte-india.org/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Internships', 'Student programs', 'Scholarships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Exact dedicated Corporate Hub endpoint URL requires admin verification against current AICTE navigation.',
    onboardingNotes:
      'Parent domain established; locate exact Corporate Hub circular/portal endpoint and inspect robots.txt during review.',
  }),
  createCandidate({
    id: 'gov-aicte-career-portal',
    sourceName: 'AICTE Student Career Portal',
    organization: 'AICTE',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://student-career-portal.aicte-india.org/',
    endpointConfidence: 'login_gated_restricted',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Jobs', 'Internships', 'Student programs'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'restricted_account_based',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Student account sign-in required for personalized listings; prohibited from automated crawling.',
    onboardingNotes:
      'Strictly link-only and manual editorial guidance unless AICTE establishes an authorized API or feed agreement.',
  }),
  createCandidate({
    id: 'gov-aicte-eduskills',
    sourceName: 'AICTE EduSkills Virtual Internships',
    organization: 'AICTE / EduSkills',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://internship.aicte-india.org/internships/eduskills',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Virtual experiences', 'Internships', 'Student programs'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Cohort enrollment relies on institutional AICTE/EduSkills registration.',
    onboardingNotes:
      'Verify cohort partner host, eligibility window, and whether certificate is course completion vs supervised internship.',
  }),
  createCandidate({
    id: 'gov-national-career-service',
    sourceName: 'National Career Service (NCS)',
    organization: 'Ministry of Labour and Employment',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://ncs.gov.in/careerSchemes',
    officialWebsiteUrl: 'https://www.ncs.gov.in/',
    endpointConfidence: 'login_gated_restricted',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Jobs', 'Apprenticeships', 'Government'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'restricted_account_based',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Full employer job feeds and application workflows require registered jobseeker authentication.',
    onboardingNotes:
      'Keep NCS employer job board on manual/link-only discovery unless an authorized NCS open API or partner feed is formally approved.',
  }),
  createCandidate({
    id: 'gov-isti-portal',
    sourceName: 'India Science, Technology & Innovation (ISTI) Portal',
    organization: 'Government of India (Vigyan Prasar / DST)',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://www.indiascienceandtechnology.gov.in/listingpage/internships?language=en',
    officialWebsiteUrl: 'https://www.indiascienceandtechnology.gov.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Research', 'Fellowships', 'Internships', 'Scholarships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'permitted_public_html',
    recommendedPollingIntervalMinutes: 720,
    accessRestrictions: 'Public government listing directory; individual notices link out to host research labs.',
    onboardingNotes:
      'Check robots.txt and listing markup before permitting HTML parsing; resolve canonical destination notice URL per lab.',
  }),
  createCandidate({
    id: 'gov-nats-portal',
    sourceName: 'National Apprenticeship Training Scheme (NATS 2.0)',
    organization: 'Ministry of Education / BoAT',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://nats.education.gov.in/',
    endpointConfidence: 'login_gated_restricted',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Apprenticeships', 'Government'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'restricted_account_based',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Student Aadhaar/institutional verification and login required to inspect establishment vacancies.',
    onboardingNotes:
      'Maintain on manual editorial / official link-only pathway until BoAT or MoE provides an approved public vacancy feed.',
  }),
  createCandidate({
    id: 'gov-naps-portal',
    sourceName: 'National Apprenticeship Promotion Scheme (NAPS)',
    organization: 'Ministry of Skill Development and Entrepreneurship (MSDE)',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://www.apprenticeshipindia.gov.in/',
    endpointConfidence: 'login_gated_restricted',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Apprenticeships', 'Government'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'restricted_account_based',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Contract acceptance and detailed vacancy applications require candidate eKYC portal login.',
    onboardingNotes:
      'Inspect public apprenticeship opportunity search terms of use; do not crawl gated candidate dashboards.',
  }),
  createCandidate({
    id: 'gov-national-scholarship-portal',
    sourceName: 'National Scholarship Portal (NSP)',
    organization: 'Government of India (MeitY / Ministries)',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://scholarships.gov.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Scholarships', 'Government'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 720,
    accessRestrictions: 'Scheme guidelines are published as circulars/PDFs; student applications require OTR login.',
    onboardingNotes:
      'Curate central, UGC, AICTE, and state scheme windows via official NSP scheme circulars without guessing income criteria.',
  }),
  createCandidate({
    id: 'gov-mygov-main',
    sourceName: 'MyGov India Citizen & Youth Engagement',
    organization: 'Government of India (MeitY)',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://www.mygov.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Competitions', 'Internships', 'Government'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'permitted_public_html',
    recommendedPollingIntervalMinutes: 720,
    accessRestrictions: 'Public portal with session-based participation for submissions.',
    onboardingNotes:
      'Verify whether specific campaign task/internship subpaths are allowed by robots.txt before enabling crawler.',
  }),
  createCandidate({
    id: 'gov-yuva-mybharat',
    sourceName: 'YUVA & MY Bharat Youth Portal',
    organization: 'Ministry of Youth Affairs and Sports',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://mybharat.gov.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Internships', 'Student programs', 'Government'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'restricted_account_based',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Experiential learning and YUVA tracks commonly require youth profile registration.',
    onboardingNotes:
      'Confirm whether YUVA PM mentorship (education.gov.in) vs MY Bharat experiential tracks require separate canonical entries.',
  }),
  createCandidate({
    id: 'gov-isro-careers',
    sourceName: 'ISRO Centralised Recruitment Board (ICRB) & Careers',
    organization: 'ISRO',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://www.isro.gov.in/Careers.html',
    officialWebsiteUrl: 'https://www.isro.gov.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Jobs', 'Exam-based recruitment'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 720,
    accessRestrictions: 'Public notices linking to centre-specific recruitment PDF advertisements.',
    onboardingNotes:
      'Check ISRO robots.txt and review centre PDF advertisements (VSSC, SAC, URSC, NRSC) before promoting openings.',
  }),
  createCandidate({
    id: 'gov-isro-internships',
    sourceName: 'ISRO Student Internship & Project Trainee',
    organization: 'ISRO',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://www.isro.gov.in/Internship.html',
    officialWebsiteUrl: 'https://www.isro.gov.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Internships', 'Research', 'Government'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Centre-wise guidelines require college forwarding letters and strict window adherence.',
    onboardingNotes:
      'Verify each host ISRO centre deadline and discipline rule directly from its official circular.',
  }),
  createCandidate({
    id: 'gov-isro-iirs',
    sourceName: 'ISRO IIRS External Student Internship',
    organization: 'Indian Institute of Remote Sensing (ISRO)',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://www.iirs.gov.in/content/external-student-internship/',
    officialWebsiteUrl: 'https://www.iirs.gov.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Internships', 'Research', 'Government'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Institutional nomination and academic marks thresholds apply per cycle.',
    onboardingNotes:
      'Confirm quarterly/seasonal intake windows and eligible remote sensing/geoinformatics disciplines.',
  }),
  createCandidate({
    id: 'gov-drdo-main',
    sourceName: 'DRDO Apprenticeship, Research & Paid Internships',
    organization: 'DRDO',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://www.drdo.gov.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Internships', 'Apprenticeships', 'Research', 'Government'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Individual DRDO labs (CAIR, SSPL, DMRL, ADE, etc.) publish PDFs under What Is New / Careers.',
    onboardingNotes:
      'Locate DRDO Careers / Paid Internship circular listing path and confirm robots.txt rules before crawler setup.',
  }),
  createCandidate({
    id: 'gov-drdo-rac',
    sourceName: 'DRDO Recruitment & Assessment Centre (RAC)',
    organization: 'DRDO RAC',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://rac.gov.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Exam-based recruitment', 'Jobs', 'Research'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 720,
    accessRestrictions: 'Public advertisement summaries with detailed PDF notifications and GATE/RAC cutoffs.',
    onboardingNotes:
      'Inspect rac.gov.in robots.txt; distinguish GATE-shortlisted Scientist-B advertisements from lateral/fellowship postings.',
  }),
  createCandidate({
    id: 'gov-barc-recruitment',
    sourceName: 'BARC Technical & Scientific Recruitment',
    organization: 'Bhabha Atomic Research Centre (BARC)',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://www.barc.gov.in/careers/recruitment.html',
    officialWebsiteUrl: 'https://www.barc.gov.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Jobs', 'Research', 'Internships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Public career portal linking to PDF circulars and trainee notices.',
    onboardingNotes:
      'Review robots.txt on barc.gov.in and separate OCES/DGFS officer selection from stipendiary trainee advertisements.',
  }),
  createCandidate({
    id: 'gov-csir-hq',
    sourceName: 'CSIR Research & Lab Careers Portal',
    organization: 'Council of Scientific & Industrial Research (CSIR)',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://www.csir.res.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Research', 'Fellowships', 'Internships', 'Government'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Individual CSIR constituent labs publish project associate and internship advertisements separately.',
    onboardingNotes:
      'Verify parent CSIR career/notices sub-URL and register high-yield constituent labs individually as needed.',
  }),
  createCandidate({
    id: 'gov-cdac-portal',
    sourceName: 'C-DAC Careers & Project Engineer Openings',
    organization: 'Centre for Development of Advanced Computing (C-DAC)',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://www.cdac.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Jobs', 'Government', 'Internships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'permitted_public_html',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Verify current C-DAC corporate careers subpath before enabling automated discovery.',
    onboardingNotes:
      'Inspect cdac.in/index.aspx?id=careers or current career directory path and robots.txt during review.',
  }),
  createCandidate({
    id: 'gov-meity-portal',
    sourceName: 'MeitY Digital India Internship & Fellowships',
    organization: 'Ministry of Electronics and Information Technology (MeitY)',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://www.meity.gov.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Internships', 'Fellowships', 'Government'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Seasonal Digital India Internship notices published as scheme PDFs.',
    onboardingNotes:
      'Confirm Digital India Internship scheme URL and check whether applications go via an AICTE or MeitY form.',
  }),
  createCandidate({
    id: 'gov-niti-aayog',
    sourceName: 'NITI Aayog Internship Scheme',
    organization: 'NITI Aayog',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://www.niti.gov.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Internships', 'Research', 'Government'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Monthly application window (typically 1st to 10th of each month) inside NITI internship portal.',
    onboardingNotes:
      'Verify official NITI Aayog internship guidelines and unpaid academic credit terms explicitly before publishing.',
  }),
  createCandidate({
    id: 'gov-rbi-opportunities',
    sourceName: 'Reserve Bank of India (RBI) Opportunities & Internships',
    organization: 'Reserve Bank of India',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://www.rbi.org.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Exam-based recruitment', 'Internships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Official opportunities hosted on opportunities.rbi.org.in sub-portal.',
    onboardingNotes:
      'Verify opportunities.rbi.org.in exact URL, robots.txt, and RBI Summer Placement / Grade B / Legal/IT circulars.',
  }),
  createCandidate({
    id: 'gov-sebi-careers',
    sourceName: 'Securities and Exchange Board of India (SEBI) Careers',
    organization: 'SEBI',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://www.sebi.gov.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Exam-based recruitment', 'Internships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Grade A (IT, Legal, Research, General) notices issued as official PDFs.',
    onboardingNotes:
      'Locate exact SEBI careers/vacancies path and inspect robots.txt before automated extraction.',
  }),
  createCandidate({
    id: 'gov-nabard-careers',
    sourceName: 'NABARD Careers & Student Internship Scheme',
    organization: 'NABARD',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://www.nabard.org/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Exam-based recruitment', 'Internships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Development Assistant, Grade A/B, and Student Internship notices published periodically.',
    onboardingNotes:
      'Confirm career notices URL and Student Internship Scheme eligibility PDF during source review.',
  }),
  createCandidate({
    id: 'gov-ssc-portal',
    sourceName: 'Staff Selection Commission (SSC)',
    organization: 'Staff Selection Commission (India)',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://ssc.gov.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Exam-based recruitment', 'Jobs'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 720,
    accessRestrictions: 'Exam calendars and CGL/CHSL/JE/Selection Post notices published via OTR portal and PDFs.',
    onboardingNotes:
      'Inspect ssc.gov.in robots.txt; map official exam notifications carefully to degree/age eligibility rules.',
  }),
  createCandidate({
    id: 'gov-upsc-portal',
    sourceName: 'Union Public Service Commission (UPSC)',
    organization: 'UPSC',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://upsc.gov.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Exam-based recruitment', 'Jobs'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 720,
    accessRestrictions: 'Notifications and active recruitment notices published in official PDF circulars.',
    onboardingNotes:
      'Verify robots.txt on upsc.gov.in and separate Engineering Services / CDS / NDA / lateral technical posts cleanly.',
  }),
  createCandidate({
    id: 'gov-ibps-portal',
    sourceName: 'Institute of Banking Personnel Selection (IBPS)',
    organization: 'IBPS',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://www.ibps.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Exam-based recruitment', 'Government', 'Jobs'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 720,
    accessRestrictions: 'CRP SO (IT Officer), PO, Clerk, and RRB notifications published in official PDF brochures.',
    onboardingNotes:
      'Confirm IBPS CRP Specialist Officer IT degree stipulations accurately in Eligibility Passport mappings.',
  }),
  createCandidate({
    id: 'gov-moefcc-internship',
    sourceName: 'MoEFCC Summer & Winter Internship Scheme',
    organization: 'Ministry of Environment, Forest and Climate Change',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://www.portals.moef.gov.in/internship/eligibility',
    officialWebsiteUrl: 'https://www.portals.moef.gov.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Internships', 'Research', 'Government'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Scheme intake opens seasonally by ministry circular.',
    onboardingNotes:
      'Confirm active cycle status and eligible postgraduate/research disciplines prior to publishing.',
  }),
  createCandidate({
    id: 'gov-nielit-portal',
    sourceName: 'NIELIT Recruitment & Digital Computing Notices',
    organization: 'NIELIT (MeitY)',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://www.nielit.gov.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Jobs', 'Exam-based recruitment'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Recruitment notices (NIC Scientist-B, Scientific Assistant, centre vacancies) span recruitment subpaths.',
    onboardingNotes:
      'Verify current recruitment subpath and check robots.txt before configuring automated monitoring.',
  }),
  createCandidate({
    id: 'gov-state-uppsc',
    sourceName: 'Uttar Pradesh Public Service Commission (UPPSC)',
    organization: 'UPPSC',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://uppsc.up.nic.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Exam-based recruitment', 'Jobs'],
    geographicScope: 'Regional (India)',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'State recruitment notices governed by UP state domicile, reservation, and OTR rules.',
    onboardingNotes:
      'Verify official UPPSC notifications path and robots.txt before automated extraction.',
  }),
  createCandidate({
    id: 'gov-state-mpsc',
    sourceName: 'Maharashtra Public Service Commission (MPSC)',
    organization: 'MPSC',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://mpsc.gov.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Exam-based recruitment', 'Jobs'],
    geographicScope: 'Regional (India)',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'State engineering, IT, and administrative recruitments follow MPSC Marathi/qualification rules.',
    onboardingNotes:
      'Verify official MPSC advertisements path and PDF circular accessibility during onboarding review.',
  }),
  createCandidate({
    id: 'gov-state-tnpsc',
    sourceName: 'Tamil Nadu Public Service Commission (TNPSC)',
    organization: 'TNPSC',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://www.tnpsc.gov.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Exam-based recruitment', 'Jobs'],
    geographicScope: 'Regional (India)',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'State public-sector technical and administrative recruitment notifications.',
    onboardingNotes:
      'Confirm TNPSC Notifications / Latest Results page structure and robots.txt rules.',
  }),
  createCandidate({
    id: 'gov-state-bpsc',
    sourceName: 'Bihar Public Service Commission (BPSC)',
    organization: 'BPSC',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://bpsc.bihar.gov.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Exam-based recruitment', 'Jobs'],
    geographicScope: 'Regional (India)',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'State technical assistant, assistant engineer, and combined competitive notices.',
    onboardingNotes:
      'Verify current active BPSC domain and noticeboard PDF links manually during source review.',
  }),
  createCandidate({
    id: 'gov-state-kpsc',
    sourceName: 'Karnataka Public Service Commission (KPSC)',
    organization: 'KPSC',
    candidateGroup: 'government_national',
    officialDiscoveryUrl: 'https://kpsc.kar.nic.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Exam-based recruitment', 'Jobs'],
    geographicScope: 'Regional (India)',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'State gazetted and technical department notifications follow Karnataka state norms.',
    onboardingNotes:
      'Inspect KPSC notifications feed/subpath and verify robots.txt compliance.',
  }),

  // =========================================================================
  // 2. PUBLIC SECTOR UNDERTAKINGS (PSUs)
  // =========================================================================
  createCandidate({
    id: 'psu-powergrid',
    sourceName: 'POWERGRID Executive & Engineer Recruitment',
    organization: 'Power Grid Corporation of India Limited',
    candidateGroup: 'psu_employers',
    officialDiscoveryUrl: 'https://powergrid.in/en/job-opportunities',
    officialWebsiteUrl: 'https://www.powergrid.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Exam-based recruitment', 'Jobs', 'Apprenticeships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'permitted_public_html',
    recommendedPollingIntervalMinutes: 720,
    accessRestrictions: 'Public recruitment directory; individual openings specify GATE paper or CBT rules.',
    onboardingNotes:
      'Verify robots.txt on powergrid.in and separate GATE Executive Trainee drives from regional apprentice notices.',
  }),
  createCandidate({
    id: 'psu-npcil',
    sourceName: 'NPCIL Executive Trainee & Scientific Recruitment',
    organization: 'Nuclear Power Corporation of India Limited (NPCIL)',
    candidateGroup: 'psu_employers',
    officialDiscoveryUrl: 'https://www.npcil.nic.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Exam-based recruitment', 'Jobs'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Application links often route to npcilcareers.co.in during active windows.',
    onboardingNotes:
      'Confirm career noticeboard path and domain allowlist (including npcilcareers.co.in if needed) during verification.',
  }),
  createCandidate({
    id: 'psu-ntpc',
    sourceName: 'NTPC Engineering Executive Trainee & Careers',
    organization: 'NTPC Limited',
    candidateGroup: 'psu_employers',
    officialDiscoveryUrl: 'https://www.ntpc.co.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Exam-based recruitment', 'Jobs', 'Apprenticeships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Recruitment notices span GATE EET drives and station-level trainee schemes.',
    onboardingNotes:
      'Verify NTPC Careers subpath and robots.txt rules before moving out of Draft.',
  }),
  createCandidate({
    id: 'psu-iocl',
    sourceName: 'IOCL Graduate Engineers, Officers & Apprentices',
    organization: 'Indian Oil Corporation Limited (IOCL)',
    candidateGroup: 'psu_employers',
    officialDiscoveryUrl: 'https://iocl.com/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Exam-based recruitment', 'Jobs', 'Apprenticeships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'IOCL separates GATE officer drives from divisional technical/trade apprenticeships.',
    onboardingNotes:
      'Verify IndianOil Latest Job Openings page path and inspect robots.txt during review.',
  }),
  createCandidate({
    id: 'psu-hpcl',
    sourceName: 'HPCL Officer & Graduate Apprentice Recruitment',
    organization: 'Hindustan Petroleum Corporation Limited (HPCL)',
    candidateGroup: 'psu_employers',
    officialDiscoveryUrl: 'https://www.hindustanpetroleum.com/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Jobs', 'Apprenticeships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Application submission occurs on HPCL recruitment subportal.',
    onboardingNotes:
      'Locate official HPCL Career Opportunities path and verify whether recruitment uses CBT or GATE per cycle.',
  }),
  createCandidate({
    id: 'psu-bpcl',
    sourceName: 'BPCL Careers & Graduate Engineer Trainee',
    organization: 'Bharat Petroleum Corporation Limited (BPCL)',
    candidateGroup: 'psu_employers',
    officialDiscoveryUrl: 'https://www.bharatpetroleum.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Jobs', 'Apprenticeships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Public career notices with external or portal-based candidate registration.',
    onboardingNotes:
      'Confirm BPCL Careers subpath and robots.txt posture during human verification.',
  }),
  createCandidate({
    id: 'psu-ongc',
    sourceName: 'ONGC Graduate Trainee & Apprentice Recruitment',
    organization: 'Oil and Natural Gas Corporation (ONGC)',
    candidateGroup: 'psu_employers',
    officialDiscoveryUrl: 'https://www.ongcindia.com/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Exam-based recruitment', 'Jobs', 'Apprenticeships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Recruitment notices distinguish GATE GT posts from regional apprenticeship drives.',
    onboardingNotes:
      'Verify current ONGC Recruitment Notices path and robots.txt permission.',
  }),
  createCandidate({
    id: 'psu-gail',
    sourceName: 'GAIL (India) Executive Trainee & Careers',
    organization: 'GAIL (India) Limited',
    candidateGroup: 'psu_employers',
    officialDiscoveryUrl: 'https://gailonline.com/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Exam-based recruitment', 'Jobs'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Career notices published via GAIL Applying to GAIL portal section.',
    onboardingNotes:
      'Verify career announcements path and discipline-specific GATE criteria.',
  }),
  createCandidate({
    id: 'psu-bhel',
    sourceName: 'BHEL Engineer Trainee & Apprenticeship Portals',
    organization: 'Bharat Heavy Electricals Limited (BHEL)',
    candidateGroup: 'psu_employers',
    officialDiscoveryUrl: 'https://www.bhel.com/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Jobs', 'Apprenticeships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Central ET recruitment often hosted on careers.bhel.in alongside plant-level notices.',
    onboardingNotes:
      'Confirm official BHEL careers subdomain allowlist and verify robots.txt.',
  }),
  createCandidate({
    id: 'psu-bel',
    sourceName: 'BEL Probationary Engineer & Project Engineer Careers',
    organization: 'Bharat Electronics Limited (BEL)',
    candidateGroup: 'psu_employers',
    officialDiscoveryUrl: 'https://www.bel-india.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Jobs', 'Apprenticeships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Unit-wise advertisements published frequently across Bengaluru, Ghaziabad, Hyderabad, etc.',
    onboardingNotes:
      'Locate BEL Job Notifications path and verify permanent vs fixed-term contract classification.',
  }),
  createCandidate({
    id: 'psu-hal',
    sourceName: 'HAL Management Trainee, Design Trainee & Apprentices',
    organization: 'Hindustan Aeronautics Limited (HAL)',
    candidateGroup: 'psu_employers',
    officialDiscoveryUrl: 'https://hal-india.co.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Jobs', 'Apprenticeships', 'Internships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Divisional notices issued across Aerospace, Helicopter, and Avionics complexes.',
    onboardingNotes:
      'Verify official HAL Career Portal URL and separate GATE/CBT trainee cycles from TTI apprenticeships.',
  }),
  createCandidate({
    id: 'psu-coal-india',
    sourceName: 'Coal India Management Trainee & Subsidiary Careers',
    organization: 'Coal India Limited (CIL)',
    candidateGroup: 'psu_employers',
    officialDiscoveryUrl: 'https://www.coalindia.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Exam-based recruitment', 'Jobs'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Management Trainee drives generally specify valid GATE scores across mining, electrical, systems, etc.',
    onboardingNotes:
      'Verify Career with CIL subpath and inspect notice PDFs for exact degree/GATE cutoffs.',
  }),
  createCandidate({
    id: 'psu-nlc-india',
    sourceName: 'NLC India Graduate Executive Trainee & Apprentices',
    organization: 'NLC India Limited',
    candidateGroup: 'psu_employers',
    officialDiscoveryUrl: 'https://www.nlcindia.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Exam-based recruitment', 'Jobs', 'Apprenticeships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Recruitment notices published under Careers / Trainees & Apprentices.',
    onboardingNotes:
      'Confirm current NLC Careers subpath and verify GATE/CBT requirement per post.',
  }),
  createCandidate({
    id: 'psu-sail',
    sourceName: 'SAIL Management Trainee & Plant Careers',
    organization: 'Steel Authority of India Limited (SAIL)',
    candidateGroup: 'psu_employers',
    officialDiscoveryUrl: 'https://sail.co.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Government', 'Exam-based recruitment', 'Jobs', 'Apprenticeships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Corporate MT drives and plant recruitment notices may route via sailcareers.com.',
    onboardingNotes:
      'Verify corporate SAIL Careers domain ownership (sail.co.in / sailcareers.com) before automated crawling.',
  }),

  // =========================================================================
  // 3. ACADEMIC RESEARCH & INSTITUTES
  // (Summer/winter internships, research fellowships, visiting programs, project trainees, assistantships)
  // =========================================================================
  createCandidate({
    id: 'acad-iit-gandhinagar-srip',
    sourceName: 'IIT Gandhinagar Summer Research Internship Programme (SRIP)',
    organization: 'IIT Gandhinagar',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://srip.iitgn.ac.in/info/',
    officialWebsiteUrl: 'https://www.iitgn.ac.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Internships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'permitted_public_html',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Annual summer cycle with project catalogue and faculty-guided application deadlines.',
    onboardingNotes:
      'Check srip.iitgn.ac.in robots.txt; confirm annual summer intake opening and stipend terms.',
  }),
  createCandidate({
    id: 'acad-iit-bombay',
    sourceName: 'IIT Bombay Summer/Winter Internships & Project Trainees',
    organization: 'IIT Bombay',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.iitb.ac.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Internships', 'Fellowships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Spans IRCC project assistantships, departmental summer research, and visiting student programs.',
    onboardingNotes:
      'Verify official IITB IRCC / Academic Visiting Student / Summer Fellowship portal URLs before scheduling checks.',
  }),
  createCandidate({
    id: 'acad-iit-delhi',
    sourceName: 'IIT Delhi Research Internships & Visiting Fellowships',
    organization: 'IIT Delhi',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://home.iitd.ac.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Internships', 'Fellowships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Includes IRD project positions and departmental summer/winter visiting internships.',
    onboardingNotes:
      'Locate exact IITD IRD / Academics internship announcement URL and verify robots.txt.',
  }),
  createCandidate({
    id: 'acad-iit-madras',
    sourceName: 'IIT Madras Summer Fellowship & Research Assistantships',
    organization: 'IIT Madras',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.iitm.ac.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Fellowships', 'Internships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Summer Fellowship Programme (SFP) and IC&SR project trainee postings use dedicated subportals.',
    onboardingNotes:
      'Confirm SFP portal URL (sfp.iitm.ac.in or academic subpage) and IC&SR project recruitment rules.',
  }),
  createCandidate({
    id: 'acad-iit-kanpur',
    sourceName: 'IIT Kanpur SURGE & Research Traineeships',
    organization: 'IIT Kanpur',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.iitk.ac.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Internships', 'Fellowships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'SURGE summer undergraduate research and DORD project positions have cycle-specific portals.',
    onboardingNotes:
      'Verify official IITK SURGE and DORD project assistantship paths during review.',
  }),
  createCandidate({
    id: 'acad-iit-kharagpur',
    sourceName: 'IIT Kharagpur Summer/Winter Internships & SRIC Projects',
    organization: 'IIT Kharagpur',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.iitkgp.ac.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Internships', 'Fellowships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Departmental visiting internships and SRIC JRF/project trainee announcements.',
    onboardingNotes:
      'Verify current SRIC temporary positions and academic visiting student noticeboard endpoints.',
  }),
  createCandidate({
    id: 'acad-iit-roorkee',
    sourceName: 'IIT Roorkee SPARK Fellowship & Research Assistantships',
    organization: 'IIT Roorkee',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.iitr.ac.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Fellowships', 'Internships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'SPARK summer fellowship and SRIC project staff vacancies publish under seasonal tabs.',
    onboardingNotes:
      'Verify official SPARK subportal URL and institute CGPA cutoff per annual notice.',
  }),
  createCandidate({
    id: 'acad-iit-guwahati',
    sourceName: 'IIT Guwahati Summer Internships & R&D Fellowships',
    organization: 'IIT Guwahati',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.iitg.ac.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Internships', 'Fellowships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Departmental summer internship links and R&D section project trainee notices.',
    onboardingNotes:
      'Locate department internship portals and confirm stipend vs self-funded rules.',
  }),
  createCandidate({
    id: 'acad-iit-hyderabad',
    sourceName: 'IIT Hyderabad SURE Summer Research & Project Posts',
    organization: 'IIT Hyderabad',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.iith.ac.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Internships', 'Fellowships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'SURE summer undergraduate research scheme and R&D staff openings.',
    onboardingNotes:
      'Verify official IITH SURE / Research Internship URL and cycle dates prior to activation.',
  }),
  createCandidate({
    id: 'acad-iisc-bengaluru',
    sourceName: 'IISc Bengaluru Research Internships & Fellowships',
    organization: 'Indian Institute of Science (IISc Bengaluru)',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.iisc.ac.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Fellowships', 'Internships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Covers departmental summer programs, visiting students, and project associate recruitment.',
    onboardingNotes:
      'Check IISc admissions/research opportunities paths and verify official department circulars.',
  }),
  createCandidate({
    id: 'acad-iiser-pune',
    sourceName: 'IISER Pune Summer Student Programmes',
    organization: 'IISER Pune',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.iiserpune.ac.in/SummerStudentProgrammes/',
    officialWebsiteUrl: 'https://www.iiserpune.ac.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Internships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'permitted_public_html',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Annual summer student research intake with department/faculty rules.',
    onboardingNotes:
      'Review robots.txt on iiserpune.ac.in and verify annual SSP opening dates and shortlisting rules.',
  }),
  createCandidate({
    id: 'acad-iiser-kolkata',
    sourceName: 'IISER Kolkata Summer Research & Visiting Students',
    organization: 'IISER Kolkata',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.iiserkol.ac.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Internships', 'Fellowships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Summer Student Research Programme (SSRP) uses seasonal portal announcements.',
    onboardingNotes:
      'Confirm active SSRP URL and project trainee openings across IISER Kolkata departments.',
  }),
  createCandidate({
    id: 'acad-iiser-bhopal',
    sourceName: 'IISER Bhopal Summer Internship Programme',
    organization: 'IISER Bhopal',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.iiserb.ac.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Internships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Annual summer research internship and project assistant postings.',
    onboardingNotes:
      'Confirm academic summer internship subpath and deadline schedule.',
  }),
  createCandidate({
    id: 'acad-iiser-mohali',
    sourceName: 'IISER Mohali Summer Research & Visiting Programs',
    organization: 'IISER Mohali',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.iisermohali.ac.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Internships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Summer Research Program notices and DST/SERB project assistant vacancies.',
    onboardingNotes:
      'Confirm summer research portal link during source review.',
  }),
  createCandidate({
    id: 'acad-iiser-tvm',
    sourceName: 'IISER Thiruvananthapuram Visiting Student Research',
    organization: 'IISER Thiruvananthapuram',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.iisertvm.ac.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Internships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Summer Visiting Students Programme (SVSP) & project openings.',
    onboardingNotes:
      'Confirm SVSP notice URL and accommodation/stipend provisions directly.',
  }),
  createCandidate({
    id: 'acad-iiit-hyderabad',
    sourceName: 'IIIT Hyderabad Research Internships & Fellowships',
    organization: 'IIIT Hyderabad',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.iiit.ac.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Internships', 'Fellowships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Research lab internships (CVIT, LTRC, SERC, Robotics) publish centre-wise opportunities.',
    onboardingNotes:
      'Verify official lab internship / visiting researcher announcement paths.',
  }),
  createCandidate({
    id: 'acad-iiit-delhi',
    sourceName: 'IIIT Delhi Summer Internships & Project Assistantships',
    organization: 'IIIT Delhi',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://iiitd.ac.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Internships', 'Jobs'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Seasonal summer internship portals and sponsored R&D project positions.',
    onboardingNotes:
      'Check iiitd.ac.in career/internship notice URLs and robots.txt rules.',
  }),
  createCandidate({
    id: 'acad-nit-rourkela',
    sourceName: 'NIT Rourkela Summer Research & SRICCE Vacancies',
    organization: 'NIT Rourkela',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.nitrkl.ac.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Internships', 'Fellowships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Summer internship scheme & sponsored JRF/SRF/project trainee circulars.',
    onboardingNotes:
      'Verify official NITR summer internship / SRICCE advertisement URLs.',
  }),
  createCandidate({
    id: 'acad-nit-surathkal',
    sourceName: 'NIT Karnataka Surathkal Research Internships & Projects',
    organization: 'NITK Surathkal',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.nitk.ac.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Internships', 'Fellowships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Project staff, winter/summer research trainee, and JRF announcements.',
    onboardingNotes:
      'Locate exact announcements/recruitment subpath on nitk.ac.in during verification.',
  }),
  createCandidate({
    id: 'acad-niser',
    sourceName: 'NISER Bhubaneswar Summer/Winter Visiting Research',
    organization: 'National Institute of Science Education and Research (NISER)',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.niser.ac.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Internships', 'Fellowships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'School-wise summer and winter short-term research project openings.',
    onboardingNotes:
      'Verify school-level summer/winter project application portal paths before activation.',
  }),
  createCandidate({
    id: 'acad-tifr',
    sourceName: 'TIFR Visiting Students Research Programme (VSRP)',
    organization: 'Tata Institute of Fundamental Research (TIFR)',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.tifr.res.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Fellowships', 'Internships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'TIFR VSRP and centre programs (NCBS, TIFR-H, HBCSE) open seasonally.',
    onboardingNotes:
      'Confirm dedicated VSRP portal path and check robots.txt across TIFR centres.',
  }),
  createCandidate({
    id: 'acad-icts-tifr',
    sourceName: 'ICTS-TIFR S. N. Bhatt Memorial Excellence Fellowship',
    organization: 'International Centre for Theoretical Sciences (ICTS-TIFR)',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.icts.res.in/academic/summer-research-program',
    officialWebsiteUrl: 'https://www.icts.res.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Fellowships', 'Internships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'permitted_public_html',
    recommendedPollingIntervalMinutes: 1440,
    allowedPaths: ['/academic/summer-research-program', '/academic/'],
    evidenceUrls: [
      'https://www.icts.res.in/academic/summer-research-program',
      'https://www.icts.res.in/robots.txt',
    ],
    accessRestrictions:
      'Public HTML noticeboard (HTTP 200, no login). robots.txt allows /academic/summer-research-program with Crawl-delay: 10 (max 4 requests/min, daily 1440m poll).',
    onboardingNotes:
      'Recommended first live ingestion source. Verify robots.txt (Crawl-delay: 10) and set rateLimitPerMinute <= 4 during owner approval before enabling permitted_web_crawler.',
  }),
  createCandidate({
    id: 'acad-jncasr',
    sourceName: 'JNCASR Summer Research Fellowship Programme (SRFP)',
    organization: 'Jawaharlal Nehru Centre for Advanced Scientific Research (JNCASR)',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.jncasr.ac.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Fellowships', 'Internships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Annual SRFP and Project-Oriented Chemical/Biological Education (POCE/POBE) calls.',
    onboardingNotes:
      'Locate exact JNCASR SRFP fellowship subpath and confirm intake window dates.',
  }),
  createCandidate({
    id: 'acad-isi',
    sourceName: 'Indian Statistical Institute (ISI) Internships & Project Trainees',
    organization: 'Indian Statistical Institute (ISI)',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.isical.ac.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Internships', 'Fellowships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Project Linked Person (PLP), visiting research, and centre-wise seasonal internships.',
    onboardingNotes:
      'Verify recruitment/notices subpages for ISI Kolkata, Delhi, Bengaluru, and Chennai centres.',
  }),
  createCandidate({
    id: 'acad-imsc',
    sourceName: 'Institute of Mathematical Sciences (IMSc) Summer Research',
    organization: 'IMSc Chennai',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.imsc.res.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Fellowships', 'Internships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Summer Research Program and visiting student opportunities in math, CS, and physics.',
    onboardingNotes:
      'Confirm IMSc Summer Research Programme subpath and faculty reference rules.',
  }),
  createCandidate({
    id: 'acad-science-academies-srfp',
    sourceName: 'Science Academies Summer Research Fellowship (IASc / INSA / NASI)',
    organization: 'Indian Academy of Sciences, INSA & NASI',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.ias.ac.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Fellowships', 'Internships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Joint national student/teacher summer fellowship opens seasonally on webapps.ias.ac.in.',
    onboardingNotes:
      'Check IASc portal announcement path and include webapps.ias.ac.in if registration URL redirects cleanly.',
  }),
  createCandidate({
    id: 'acad-csir-cdri',
    sourceName: 'CSIR-CDRI Skill Development & Research Internship Portal',
    organization: 'CSIR - Central Drug Research Institute',
    candidateGroup: 'academic_research',
    officialDiscoveryUrl: 'https://www.cdri.res.in/SkillDevelopment_InternshipPortal',
    officialWebsiteUrl: 'https://www.cdri.res.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Research', 'Internships', 'Fellowships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Supports both self-financed/general trainees and national fellowship awardees.',
    onboardingNotes:
      'Check CSIR-CDRI internship guidelines and distinguish paid/fellowship tracks from academic fee-based training.',
  }),

  // =========================================================================
  // 4. OPEN SOURCE MENTORSHIPS
  // =========================================================================
  createCandidate({
    id: 'oss-gsoc',
    sourceName: 'Google Summer of Code (GSoC)',
    organization: 'Google Open Source',
    candidateGroup: 'open_source',
    officialDiscoveryUrl: 'https://summerofcode.withgoogle.com/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Open source', 'Fellowships'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Annual timeline and mentoring organization lists; strictly not Google employment.',
    onboardingNotes:
      'Inspect GSoC timeline page and verify robots.txt/API terms before any automated checks.',
  }),
  createCandidate({
    id: 'oss-outreachy',
    sourceName: 'Outreachy Open Source & Science Internships',
    organization: 'Software Freedom Conservancy / Outreachy',
    candidateGroup: 'open_source',
    officialDiscoveryUrl: 'https://www.outreachy.org/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Open source', 'Internships', 'Fellowships'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'permitted_public_html',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Bi-annual cohorts with explicit underrepresented-group eligibility checks inside Outreachy.',
    onboardingNotes:
      'Review outreachy.org robots.txt and always summarize exact eligibility rules faithfully.',
  }),
  createCandidate({
    id: 'oss-lfx-mentorship',
    sourceName: 'Linux Foundation LFX Mentorship',
    organization: 'The Linux Foundation',
    candidateGroup: 'open_source',
    officialDiscoveryUrl: 'https://lfx.linuxfoundation.org/tools/mentorship/',
    officialWebsiteUrl: 'https://www.linuxfoundation.org/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Open source', 'Fellowships', 'Internships'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Spring, Summer, and Fall cohorts across CNCF, Hyperledger, and Linux kernel projects; portal uses LFX login for applications.',
    onboardingNotes:
      'Inspect mentorship portal terms and track cohort opening windows per term.',
  }),
  createCandidate({
    id: 'oss-c4gt-dmp',
    sourceName: 'Code for GovTech (C4GT) Dedicated Mentoring Program',
    organization: 'Code for GovTech',
    candidateGroup: 'open_source',
    officialDiscoveryUrl: 'https://app.codeforgovtech.in/',
    officialWebsiteUrl: 'https://www.codeforgovtech.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Open source', 'Fellowships', 'Internships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Focused on Indian digital public goods open-source repositories; applications require contributor PRs.',
    onboardingNotes:
      'Check C4GT seasonal project directory and cohort stipend/eligibility updates.',
  }),
  createCandidate({
    id: 'oss-summer-of-bitcoin',
    sourceName: 'Summer of Bitcoin',
    organization: 'Summer of Bitcoin',
    candidateGroup: 'open_source',
    officialDiscoveryUrl: 'https://www.summerofbitcoin.org/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Open source', 'Internships', 'Fellowships'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Annual summer cohort for university students globally in developer and designer tracks.',
    onboardingNotes:
      'Confirm eligibility rules, proposal timeline, and stipend currency terms per official cohort notice.',
  }),
  createCandidate({
    id: 'oss-season-of-kde',
    sourceName: 'Season of KDE (SoK)',
    organization: 'KDE e.V.',
    candidateGroup: 'open_source',
    officialDiscoveryUrl: 'https://season.kde.org/',
    officialWebsiteUrl: 'https://kde.org/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Open source', 'Student programs'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'permitted_public_html',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Annual winter open-source mentorship (non-stipend / merch & certificate recognized program).',
    onboardingNotes:
      'Check season.kde.org robots.txt and label clearly as Unpaid / Academic & certificate open-source mentorship.',
  }),
  createCandidate({
    id: 'oss-mlh-fellowship',
    sourceName: 'Major League Hacking (MLH) Fellowship',
    organization: 'Major League Hacking',
    candidateGroup: 'open_source',
    officialDiscoveryUrl: 'https://fellowship.mlh.io/',
    officialWebsiteUrl: 'https://mlh.io/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Open source', 'Fellowships', 'Internships'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Rolling Spring/Summer/Fall cohorts with Software Engineering, Web3, and Production tracks.',
    onboardingNotes:
      'Inspect fellowship.mlh.io terms and differentiate full-time vs part-time stipend eligibility.',
  }),
  createCandidate({
    id: 'oss-fossee-iitb',
    sourceName: 'FOSSEE Fellowships & Semester Internships',
    organization: 'FOSSEE (IIT Bombay)',
    candidateGroup: 'open_source',
    officialDiscoveryUrl: 'https://fossee.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Open source', 'Fellowships', 'Internships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'permitted_public_html',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'National Mission on Education through ICT (NMEICT) open-source engineering tasks.',
    onboardingNotes:
      'Check fossee.in robots.txt and fellowship subpages for seasonal Python/Scilab/OpenFOAM screening tasks.',
  }),
  createCandidate({
    id: 'oss-girlscript-gssoc',
    sourceName: 'GirlScript Summer of Code (GSSoC)',
    organization: 'GirlScript Foundation',
    candidateGroup: 'open_source',
    officialDiscoveryUrl: 'https://gssoc.girlscript.tech/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Open source', 'Student programs'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Beginner-friendly community open-source cohort; non-stipend merit/ranking structure.',
    onboardingNotes:
      'Distinguish clearly from paid employment or stipended fellowships when moderating listings.',
  }),
  createCandidate({
    id: 'oss-cncf-mentoring',
    sourceName: 'CNCF & Apache Community Open Source Mentoring',
    organization: 'CNCF / Apache Software Foundation',
    candidateGroup: 'open_source',
    officialDiscoveryUrl: 'https://www.cncf.io/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Open source', 'Fellowships'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Project mentorship terms cross-list via LFX Mentorship and GSoC.',
    onboardingNotes:
      'Use to document foundational cloud-native contributor pathways without duplicating LFX entries.',
  }),
  createCandidate({
    id: 'oss-good-first-issue',
    sourceName: 'Good First Issue Contribution Directory',
    organization: 'Good First Issue',
    candidateGroup: 'open_source',
    officialDiscoveryUrl: 'https://goodfirstissue.dev/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Open source'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Public directory of open-source repositories welcoming new contributors; not a paid fellowship.',
    onboardingNotes:
      'Keep as editorial discovery guide and never classify starter GitHub issues as paid jobs or internships.',
  }),

  // =========================================================================
  // 5. DEVELOPER & STUDENT PROGRAMS
  // =========================================================================
  createCandidate({
    id: 'dev-google-cloud-arcade',
    sourceName: 'Google Cloud Skills Boost & Arcade',
    organization: 'Google Cloud',
    candidateGroup: 'developer_student_programs',
    officialDiscoveryUrl: 'https://www.cloudskillsboost.google/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Student programs', 'Virtual experiences'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Arcade seasons require lab completion tracking inside authenticated Google Cloud accounts.',
    onboardingNotes:
      'Clarify strictly as skill-building challenges; prize/swag eligibility depends on announced regional Arcade rules.',
  }),
  createCandidate({
    id: 'dev-gdg-on-campus',
    sourceName: 'Google Developer Groups & GDG on Campus',
    organization: 'Google Developers',
    candidateGroup: 'developer_student_programs',
    officialDiscoveryUrl: 'https://developers.google.com/community/gdg',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Student programs', 'Competitions'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Campus Lead selection and chapter community events run on annual cycles.',
    onboardingNotes:
      'Review annual GDG on Campus Organizer application eligibility and institution verification rules.',
  }),
  createCandidate({
    id: 'dev-github-education',
    sourceName: 'GitHub Education & Campus Experts',
    organization: 'GitHub',
    candidateGroup: 'developer_student_programs',
    officialDiscoveryUrl: 'https://education.github.com/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Student programs'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'restricted_account_based',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Student Developer Pack and Campus Experts require academic email / institutional ID verification inside GitHub.',
    onboardingNotes:
      'Maintain strictly on manual / official link-only guide; highlight academic verification proof rules.',
  }),
  createCandidate({
    id: 'dev-ms-student-ambassadors',
    sourceName: 'Microsoft Learn Student Ambassadors',
    organization: 'Microsoft',
    candidateGroup: 'developer_student_programs',
    officialDiscoveryUrl: 'https://studentambassadors.microsoft.com/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Student programs'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'restricted_account_based',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Quarterly cohort admission requires Microsoft account login and community contribution application.',
    onboardingNotes:
      'Clearly classify as Student Program (leadership & learning perks), not employment or internship.',
  }),
  createCandidate({
    id: 'dev-aws-educate-clubs',
    sourceName: 'AWS Educate & AWS Cloud Clubs',
    organization: 'Amazon Web Services (AWS)',
    candidateGroup: 'developer_student_programs',
    officialDiscoveryUrl: 'https://aws.amazon.com/education/awseducate/',
    officialWebsiteUrl: 'https://aws.amazon.com/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Student programs', 'Virtual experiences'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'restricted_account_based',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Labs, Cloud Club captain cohorts, and badges require AWS Educate / Builder Center account access.',
    onboardingNotes:
      'Verify official AWS Cloud Clubs application window separately from self-paced AWS Educate modules.',
  }),
  createCandidate({
    id: 'dev-ibm-skillsbuild',
    sourceName: 'IBM SkillsBuild Student Programs',
    organization: 'IBM',
    candidateGroup: 'developer_student_programs',
    officialDiscoveryUrl: 'https://www.skillsbuild.org/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Student programs', 'Virtual experiences'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'restricted_account_based',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Coursework and credential badges require account login; cohort internships are often mediated via AICTE/EduSkills.',
    onboardingNotes:
      'Keep platform account access strictly link-only; surface public AICTE-IBM cohort notices separately.',
  }),
  createCandidate({
    id: 'dev-salesforce-trailhead',
    sourceName: 'Salesforce Trailhead & Virtual Cohorts',
    organization: 'Salesforce',
    candidateGroup: 'developer_student_programs',
    officialDiscoveryUrl: 'https://trailhead.salesforce.com/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Student programs', 'Virtual experiences'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'restricted_account_based',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Trailhead learning paths require Salesforce Trailblazer account sign-in.',
    onboardingNotes:
      'Separate self-paced Trailhead learning from official AICTE-Salesforce SmartBridge/Developer cohorts.',
  }),
  createCandidate({
    id: 'dev-cisco-netacad',
    sourceName: 'Cisco Networking Academy',
    organization: 'Cisco Systems',
    candidateGroup: 'developer_student_programs',
    officialDiscoveryUrl: 'https://www.netacad.com/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Student programs', 'Virtual experiences'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'restricted_account_based',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Interactive lab modules and academy cohorts require NetAcad account or campus academy affiliation.',
    onboardingNotes:
      'Present clearly as vendor technical academy and track AICTE-Cisco virtual internship announcements accurately.',
  }),
  createCandidate({
    id: 'dev-oracle-academy',
    sourceName: 'Oracle Academy Student Curriculum & Events',
    organization: 'Oracle',
    candidateGroup: 'developer_student_programs',
    officialDiscoveryUrl: 'https://academy.oracle.com/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Student programs'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'restricted_account_based',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Institutional membership and Oracle Academy Student Hub require academic login.',
    onboardingNotes:
      'Keep as manual/link-only institutional learning discovery.',
  }),
  createCandidate({
    id: 'dev-redhat-academy',
    sourceName: 'Red Hat Academy Campus Programs',
    organization: 'Red Hat',
    candidateGroup: 'developer_student_programs',
    officialDiscoveryUrl: 'https://www.redhat.com/en/services/training/red-hat-academy',
    officialWebsiteUrl: 'https://www.redhat.com/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Student programs', 'Virtual experiences'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Course access delivered via accredited higher-education partner institutions.',
    onboardingNotes:
      'Verify institutional eligibility and separate training pathways from Red Hat India student internships.',
  }),

  // =========================================================================
  // 6. HACKATHONS & HIRING COMPETITIONS
  // =========================================================================
  createCandidate({
    id: 'hack-tcs-codevita',
    sourceName: 'TCS CodeVita Global Coding Contest',
    organization: 'Tata Consultancy Services (TCS)',
    candidateGroup: 'hackathons_competitions',
    officialDiscoveryUrl: 'https://www.tcs.com/careers/india',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Competitions', 'Jobs', 'Hackathons'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Season-specific portal (codevita.tcsapps.com) activates only during open contest windows and requires TCS NextStep registration.',
    onboardingNotes:
      'Verify current season CodeVita registration URL when each annual season launches.',
  }),
  createCandidate({
    id: 'hack-infosys-hackwithinfy',
    sourceName: 'Infosys HackWithInfy',
    organization: 'Infosys',
    candidateGroup: 'hackathons_competitions',
    officialDiscoveryUrl: 'https://www.infosys.com/careers/hackwithinfy.html',
    officialWebsiteUrl: 'https://www.infosys.com/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Competitions', 'Hackathons', 'Jobs'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Annual hiring coding competition restricted to eligible graduation batches; test portal requires invitation.',
    onboardingNotes:
      'Confirm eligible degree branches, graduation batch, and Specialist Programmer / DSE interview pathways per season.',
  }),
  createCandidate({
    id: 'hack-flipkart-grid',
    sourceName: 'Flipkart GRiD Engineering Campus Challenge',
    organization: 'Flipkart',
    candidateGroup: 'hackathons_competitions',
    officialDiscoveryUrl: 'https://www.flipkartcareers.com/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Hackathons', 'Competitions', 'Internships', 'Jobs'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Seasonal editions typically host submissions on Unstop under official Flipkart GRiD branding.',
    onboardingNotes:
      'Verify exact annual edition URL (Flipkart Careers or Unstop official Flipkart organizer page) and PPO/internship tracks.',
  }),
  createCandidate({
    id: 'hack-walmart-codehers',
    sourceName: 'Walmart CodeHers Hiring Challenge',
    organization: 'Walmart Global Tech India',
    candidateGroup: 'hackathons_competitions',
    officialDiscoveryUrl: 'https://careers.walmart.com/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Hackathons', 'Competitions', 'Internships', 'Jobs'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Diversity campus hiring challenge for women engineering students with edition-specific Unstop host pages.',
    onboardingNotes:
      'Verify annual edition URL, batch eligibility, and diversity criteria transparently.',
  }),
  createCandidate({
    id: 'hack-jpmorgan-codeforgood',
    sourceName: 'JPMorgan Chase Code for Good',
    organization: 'JPMorgan Chase & Co.',
    candidateGroup: 'hackathons_competitions',
    officialDiscoveryUrl: 'https://careers.jpmorgan.com/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Hackathons', 'Internships', 'Jobs'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'restricted_account_based',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Applications and HackerRank coding rounds run inside JPMorgan Workday/early-careers portal.',
    onboardingNotes:
      'Locate exact India Code for Good early-career job requisition link each recruiting season.',
  }),
  createCandidate({
    id: 'hack-amazon-ml-challenge',
    sourceName: 'Amazon ML Challenge',
    organization: 'Amazon India / Amazon Science',
    candidateGroup: 'hackathons_competitions',
    officialDiscoveryUrl: 'https://www.amazon.science/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Hackathons', 'Competitions'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Annual student machine learning hackathon hosted with contest platform partners.',
    onboardingNotes:
      'Confirm current annual edition announcement URL and eligible degree/graduation batch rules.',
  }),
  createCandidate({
    id: 'hack-smart-india-hackathon',
    sourceName: 'Smart India Hackathon (SIH)',
    organization: 'Ministry of Education Innovation Cell & AICTE',
    candidateGroup: 'hackathons_competitions',
    officialDiscoveryUrl: 'https://www.sih.gov.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Hackathons', 'Competitions', 'Government'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'permitted_public_html',
    recommendedPollingIntervalMinutes: 720,
    accessRestrictions: 'Public problem statement repository; team registration requires college SPOC nomination.',
    onboardingNotes:
      'Review sih.gov.in robots.txt and clearly state SPOC internal college selection workflow.',
  }),
  createCandidate({
    id: 'hack-microsoft-imagine-cup',
    sourceName: 'Microsoft Imagine Cup',
    organization: 'Microsoft',
    candidateGroup: 'hackathons_competitions',
    officialDiscoveryUrl: 'https://imaginecup.microsoft.com/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Competitions', 'Hackathons', 'Student programs'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Annual global student innovation competition requiring Microsoft account registration.',
    onboardingNotes:
      'Inspect competition rules, AI/cloud track criteria, and student age/enrollment rules.',
  }),
  createCandidate({
    id: 'hack-devpost',
    sourceName: 'Devpost Official Hackathons Directory',
    organization: 'Devpost',
    candidateGroup: 'hackathons_competitions',
    officialDiscoveryUrl: 'https://devpost.com/hackathons',
    officialWebsiteUrl: 'https://devpost.com/',
    endpointConfidence: 'established_official',
    sourceCategory: 'authorized_partner_feed',
    supportedOpportunityCategories: ['Hackathons', 'Competitions'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 720,
    accessRestrictions: 'Third-party hackathon platform; verify official terms/API agreement and individual organizer eligibility (India allowed).',
    onboardingNotes:
      'Do not automate scraping without explicit Devpost API/partner permission; screen listed hackathons for geographic eligibility.',
  }),
  createCandidate({
    id: 'hack-devfolio',
    sourceName: 'Devfolio Hackathons Portal',
    organization: 'Devfolio',
    candidateGroup: 'hackathons_competitions',
    officialDiscoveryUrl: 'https://devfolio.co/',
    endpointConfidence: 'established_official',
    sourceCategory: 'authorized_partner_feed',
    supportedOpportunityCategories: ['Hackathons', 'Competitions', 'Fellowships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 720,
    accessRestrictions: 'Requires Devfolio terms review or organizer partner feed authorization before automated ingestion.',
    onboardingNotes:
      'Review Devfolio terms of service; encourage organizers to submit via Organization Portal.',
  }),
  createCandidate({
    id: 'hack-unstop',
    sourceName: 'Unstop Competitions & Hiring Challenges',
    organization: 'Unstop',
    candidateGroup: 'hackathons_competitions',
    officialDiscoveryUrl: 'https://unstop.com/',
    endpointConfidence: 'established_official',
    sourceCategory: 'authorized_partner_feed',
    supportedOpportunityCategories: ['Hackathons', 'Competitions', 'Internships', 'Jobs'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 720,
    accessRestrictions: 'Commercial competition marketplace; strictly requires partner feed authorization before automated fetches.',
    onboardingNotes:
      'Use only to reference verified corporate challenges until an authorized partner feed is signed; mark third-party source trust accurately.',
  }),
  createCandidate({
    id: 'hack-hackerearth',
    sourceName: 'HackerEarth Hiring & Coding Challenges',
    organization: 'HackerEarth',
    candidateGroup: 'hackathons_competitions',
    officialDiscoveryUrl: 'https://www.hackerearth.com/',
    endpointConfidence: 'established_official',
    sourceCategory: 'authorized_partner_feed',
    supportedOpportunityCategories: ['Hackathons', 'Competitions', 'Jobs', 'Internships'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 720,
    accessRestrictions: 'Account sign-in required for challenge participation; automated crawling disallowed without partner feed agreement.',
    onboardingNotes:
      'Require explicit organizer terms/partner agreement evidence before enabling automated polling.',
  }),
  createCandidate({
    id: 'hack-hackerrank',
    sourceName: 'HackerRank Contests & Hiring Certifications',
    organization: 'HackerRank',
    candidateGroup: 'hackathons_competitions',
    officialDiscoveryUrl: 'https://www.hackerrank.com/',
    endpointConfidence: 'established_official',
    sourceCategory: 'authorized_partner_feed',
    supportedOpportunityCategories: ['Competitions', 'Jobs'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'restricted_account_based',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Tests and contests operate behind authenticated developer accounts.',
    onboardingNotes:
      'Keep on link-only / manual curation unless HackerRank provides a partner challenge feed.',
  }),
  createCandidate({
    id: 'hack-kaggle',
    sourceName: 'Kaggle Data Science & ML Competitions',
    organization: 'Kaggle',
    candidateGroup: 'hackathons_competitions',
    officialDiscoveryUrl: 'https://www.kaggle.com/competitions',
    officialWebsiteUrl: 'https://www.kaggle.com/',
    endpointConfidence: 'established_official',
    sourceCategory: 'authorized_partner_feed',
    supportedOpportunityCategories: ['Competitions', 'Research'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'official_api',
    recommendedPollingIntervalMinutes: 720,
    accessRestrictions: 'Kaggle offers a documented public API requiring server credentials and Kaggle API terms acceptance.',
    onboardingNotes:
      'Review Kaggle API terms (https://www.kaggle.com/docs/api) and configure server env credential reference before verifying.',
  }),
  createCandidate({
    id: 'hack-mlh-events',
    sourceName: 'Major League Hacking (MLH) Official Hackathon Season',
    organization: 'Major League Hacking (MLH)',
    candidateGroup: 'hackathons_competitions',
    officialDiscoveryUrl: 'https://mlh.io/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Hackathons', 'Student programs'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'permitted_public_html',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Public seasonal calendar listing member student hackathons (including India / APAC tracks).',
    onboardingNotes:
      'Inspect mlh.io robots.txt and filter strictly for APAC/India or open online student hackathons.',
  }),
  createCandidate({
    id: 'hack-dorahacks',
    sourceName: 'DoraHacks BUIDLs, Grants & Hackathons',
    organization: 'DoraHacks',
    candidateGroup: 'hackathons_competitions',
    officialDiscoveryUrl: 'https://dorahacks.io/',
    endpointConfidence: 'established_official',
    sourceCategory: 'authorized_partner_feed',
    supportedOpportunityCategories: ['Hackathons', 'Competitions'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Requires organizer terms verification before automated polling.',
    onboardingNotes:
      'Screen prize/grant eligibility rules carefully and verify non-spam organizer legitimacy.',
  }),
  createCandidate({
    id: 'hack-mygov-innovate',
    sourceName: 'MyGov Innovate India Challenges',
    organization: 'National Informatics Centre / MeitY',
    candidateGroup: 'hackathons_competitions',
    officialDiscoveryUrl: 'https://innovateindia.mygov.in/',
    officialWebsiteUrl: 'https://www.mygov.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Hackathons', 'Competitions', 'Government'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'permitted_public_html',
    recommendedPollingIntervalMinutes: 720,
    accessRestrictions: 'Public challenge notices; submissions require MyGov MeriPehchaan/OTP account.',
    onboardingNotes:
      'Check innovateindia.mygov.in robots.txt and review challenge eligibility terms per ministry host.',
  }),

  // =========================================================================
  // 7. VIRTUAL EXPERIENCES & SIMULATIONS
  // =========================================================================
  createCandidate({
    id: 'virt-forage-simulations',
    sourceName: 'Forage Employer Job Simulations',
    organization: 'Forage',
    candidateGroup: 'virtual_experiences',
    officialDiscoveryUrl: 'https://www.theforage.com/simulations',
    officialWebsiteUrl: 'https://www.theforage.com/',
    endpointConfidence: 'login_gated_restricted',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Virtual experiences'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'restricted_account_based',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Self-paced simulation tasks require student login; strictly practice simulations, NOT employment or internships.',
    onboardingNotes:
      'Keep on manual/link-only guidance unless Forage signs a partner feed; prominently label "Simulation - not employment".',
  }),
  createCandidate({
    id: 'virt-infosys-springboard',
    sourceName: 'Infosys Springboard Virtual Internships & Learning',
    organization: 'Infosys',
    candidateGroup: 'virtual_experiences',
    officialDiscoveryUrl: 'https://infyspringboard.onwingspan.com/',
    endpointConfidence: 'login_gated_restricted',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Virtual experiences', 'Student programs'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'restricted_account_based',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Account sign-in required; virtual internship cohorts publish seasonal application forms separately.',
    onboardingNotes:
      'Never crawl gated LMS pages; curate Pragati / virtual internship cohort announcements manually.',
  }),
  createCandidate({
    id: 'virt-futureskills-prime',
    sourceName: 'NASSCOM FutureSkills Prime',
    organization: 'NASSCOM & MeitY',
    candidateGroup: 'virtual_experiences',
    officialDiscoveryUrl: 'https://www.futureskillsprime.in/',
    endpointConfidence: 'login_gated_restricted',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Virtual experiences', 'Student programs', 'Scholarships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'restricted_account_based',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Courseware and GoI incentive reimbursement workflows require learner portal authentication.',
    onboardingNotes:
      'Keep portal link-only; surface public MeitY-supported certification incentive rules honestly.',
  }),
  createCandidate({
    id: 'virt-ms-learn-training',
    sourceName: 'Microsoft Learn Applied Skills & Virtual Cohorts',
    organization: 'Microsoft',
    candidateGroup: 'virtual_experiences',
    officialDiscoveryUrl: 'https://learn.microsoft.com/training/',
    officialWebsiteUrl: 'https://learn.microsoft.com/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Virtual experiences', 'Student programs'],
    geographicScope: 'Global (Open to India)',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Public catalog docs with authenticated progress/assessments; check Microsoft Learn API/terms before integration.',
    onboardingNotes:
      'Classify clearly as skill training and applied credentialing rather than paid virtual internships.',
  }),

  // =========================================================================
  // 8. QUALIFICATION & EXAM-BASED PATHWAYS
  // =========================================================================
  createCandidate({
    id: 'qual-tcs-ion-nqt',
    sourceName: 'TCS iON NQT Scorecard & Participating Job Portal',
    organization: 'TCS iON',
    candidateGroup: 'qualification_based',
    officialDiscoveryUrl: 'https://www.tcsion.com/hub/national-qualifier-test/',
    officialWebsiteUrl: 'https://www.tcsion.com/',
    endpointConfidence: 'login_gated_restricted',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Exam-based recruitment', 'Jobs'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'restricted_account_based',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Scorecard-based employer listings sit inside authenticated TCS iON Hub accounts; separate from direct TCS hiring.',
    onboardingNotes:
      'Keep strictly manual/link-only unless an official TCS iON partner agreement exists; clarify exam-fee vs free direct drives.',
  }),
  createCandidate({
    id: 'qual-tcs-direct-nqt-hiring',
    sourceName: 'TCS Direct All India NQT / NextStep Recruitment',
    organization: 'Tata Consultancy Services (TCS)',
    candidateGroup: 'qualification_based',
    officialDiscoveryUrl: 'https://www.tcs.com/careers/india/tcs-all-india-nqt-hiring',
    officialWebsiteUrl: 'https://www.tcs.com/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_corporate_foundation_csr',
    supportedOpportunityCategories: ['Jobs', 'Exam-based recruitment'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 720,
    accessRestrictions: 'Direct TCS free recruitment drives; registration completes on TCS NextStep (nextstep.tcs.com).',
    onboardingNotes:
      'Keep explicitly separate from paid TCS iON NQT; inspect batch, marks, and active backlog rules per drive notice.',
  }),
  createCandidate({
    id: 'qual-gate-coap-psu',
    sourceName: 'GATE Score-Based PSU & COAP / M.Tech Pathways',
    organization: 'IITs / IISc (GATE & COAP Organizing Institutes)',
    candidateGroup: 'qualification_based',
    officialDiscoveryUrl: 'https://coap.iitd.ac.in/',
    officialWebsiteUrl: 'https://www.iitd.ac.in/',
    endpointConfidence: 'homepage_only_unresolved',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Exam-based recruitment', 'Government', 'Research'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'GATE organizing institute rotates annually across IITs/IISc; COAP requires valid GATE registration login.',
    onboardingNotes:
      'Track annual GATE organizing portal URLs and link valid GATE papers to DRDO RAC, BARC, and PSU openings.',
  }),
  createCandidate({
    id: 'qual-csir-hrdg-net',
    sourceName: 'CSIR-HRDG NET JRF & Research Fellowships',
    organization: 'CSIR Human Resource Development Group (HRDG)',
    candidateGroup: 'qualification_based',
    officialDiscoveryUrl: 'https://csirhrdg.res.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Fellowships', 'Exam-based recruitment', 'Research', 'Government'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Fellowship notifications, SPMF, Shyama Prasad Mukherjee, and JRF/SRF rules published as PDFs.',
    onboardingNotes:
      'Inspect csirhrdg.res.in robots.txt and distinguish NTA CSIR-UGC NET exam schedule from CSIR fellowship awards.',
  }),
  createCandidate({
    id: 'qual-ugc-net-fellowships',
    sourceName: 'UGC NET & National Research Fellowships',
    organization: 'University Grants Commission (UGC) & NTA',
    candidateGroup: 'qualification_based',
    officialDiscoveryUrl: 'https://ugcnet.nta.ac.in/',
    officialWebsiteUrl: 'https://www.ugc.gov.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Exam-based recruitment', 'Fellowships', 'Research'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Bi-annual examination bulletins and fellowship results published on official NTA / UGC PDF portals.',
    onboardingNotes:
      'Inspect NTA domain rotation per cycle and verify robots.txt before automated bulletin checks.',
  }),
  createCandidate({
    id: 'qual-nptel-internships',
    sourceName: 'NPTEL Topper Summer & Winter Internships',
    organization: 'NPTEL (IITs & IISc)',
    candidateGroup: 'qualification_based',
    officialDiscoveryUrl: 'https://nptel.ac.in/internship',
    officialWebsiteUrl: 'https://nptel.ac.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_university_research_institute',
    supportedOpportunityCategories: ['Internships', 'Research', 'Exam-based recruitment'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'manual_editorial_discovery',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Requires NPTEL proctored course topper standing and faculty/semester availability matching.',
    onboardingNotes:
      'Review nptel.ac.in robots.txt and explain exam topper prerequisites cleanly.',
  }),
  createCandidate({
    id: 'qual-barc-oces-dgfs',
    sourceName: 'BARC OCES & DGFS Scientific Officer Selection',
    organization: 'Bhabha Atomic Research Centre (BARC)',
    candidateGroup: 'qualification_based',
    officialDiscoveryUrl: 'https://www.barc.gov.in/careers/officers.html',
    officialWebsiteUrl: 'https://www.barc.gov.in/',
    endpointConfidence: 'established_official',
    sourceCategory: 'official_government_ministry',
    supportedOpportunityCategories: ['Exam-based recruitment', 'Government', 'Research', 'Fellowships'],
    geographicScope: 'Pan-India',
    acquisitionClassification: 'official_pdf_circulars',
    recommendedPollingIntervalMinutes: 1440,
    accessRestrictions: 'Dual qualification gateway (valid GATE score OR BARC Online Exam) with strict age and degree rules.',
    onboardingNotes:
      'Capture both GATE paper equivalence and BARC CBT rules in Eligibility Passport definitions.',
  }),

  // =========================================================================
  // 9. OFFICIAL EMPLOYER ATS BOARDS (GREENHOUSE / LEVER / ASHBY)
  // Every board below returned HTTP 200 JSON with confirmed India-relevant
  // openings through secureExternalFetch on 2026-12-15. Zero fabricated IDs.
  // =========================================================================

  // --- 9A. GREENHOUSE PUBLIC JOB BOARD API (40 live-verified boards) ---
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'stripe',
    organization: 'Stripe',
    careersUrl: 'https://stripe.com/jobs',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'SWE, New Grad, Internships, Data, Product, Risk, Finance, Ops (Bengaluru)',
    totalOpenJobs: 736,
    indiaRelevantJobs: 63,
    starterActivationRecommended: true,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'rubrik',
    organization: 'Rubrik',
    careersUrl: 'https://www.rubrik.com/company/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'SWE, Internships, Cloud Security, Data, Support, Operations (Bengaluru)',
    totalOpenJobs: 229,
    indiaRelevantJobs: 38,
    starterActivationRecommended: true,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'celonis',
    organization: 'Celonis',
    careersUrl: 'https://www.celonis.com/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'SWE, Data, Consulting, Product, Operations, Internships (Bengaluru)',
    totalOpenJobs: 248,
    indiaRelevantJobs: 24,
    starterActivationRecommended: true,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'zscaler',
    organization: 'Zscaler',
    careersUrl: 'https://www.zscaler.com/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Cloud Security, SWE, QA, Support, Finance, HR, Internships (Bengaluru / Hyderabad / Mohali)',
    totalOpenJobs: 352,
    indiaRelevantJobs: 89,
    starterActivationRecommended: true,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'mongodb',
    organization: 'MongoDB',
    careersUrl: 'https://www.mongodb.com/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'SWE, Internships, New Grad, Cloud, Support, Sales/BizOps (Gurugram / Bengaluru)',
    totalOpenJobs: 447,
    indiaRelevantJobs: 87,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'flexport',
    organization: 'Flexport',
    careersUrl: 'https://www.flexport.com/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'SWE, Operations, Supply Chain, Internships, Early Career (India)',
    totalOpenJobs: 226,
    indiaRelevantJobs: 5,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'towerresearchcapital',
    organization: 'Tower Research Capital',
    careersUrl: 'https://www.tower-research.com/open-positions',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Quant Research, SWE, Systems, Infrastructure, Internships (Gurugram)',
    totalOpenJobs: 90,
    indiaRelevantJobs: 12,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'groww',
    organization: 'Groww',
    careersUrl: 'https://groww.in/careers',
    geographicScope: 'Pan-India',
    roleTracksSummary: 'SWE, Product, Design, Finance, Compliance, Support, Internships (Bengaluru)',
    totalOpenJobs: 9,
    indiaRelevantJobs: 9,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'purestorage',
    organization: 'Pure Storage',
    careersUrl: 'https://www.purestorage.com/company/careers.html',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'SWE, Systems, Cloud, Support, Operations, Internships (Bengaluru)',
    totalOpenJobs: 447,
    indiaRelevantJobs: 62,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'agoda',
    organization: 'Agoda',
    careersUrl: 'https://careersatagoda.com',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'SWE, Data, Product, Marketing, Partner Services (India)',
    totalOpenJobs: 310,
    indiaRelevantJobs: 11,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'elastic',
    organization: 'Elastic',
    careersUrl: 'https://www.elastic.co/about/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'SWE, Search/AI, Security, Cloud, Support (India Remote / Bengaluru)',
    totalOpenJobs: 320,
    indiaRelevantJobs: 11,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'imc',
    organization: 'IMC Trading',
    careersUrl: 'https://www.imc.com/ap/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Quant Trading, SWE, Hardware/Systems, Campus Programs (Mumbai)',
    totalOpenJobs: 140,
    indiaRelevantJobs: 15,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'gleanwork',
    organization: 'Glean',
    careersUrl: 'https://www.glean.com/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'AI/ML, SWE, Data, Security, Customer Engineering (Bengaluru)',
    totalOpenJobs: 108,
    indiaRelevantJobs: 15,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'databricks',
    organization: 'Databricks',
    careersUrl: 'https://www.databricks.com/company/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Data/AI, SWE, Cloud, Solutions Engineering, University Recruiting (Bengaluru)',
    totalOpenJobs: 791,
    indiaRelevantJobs: 47,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'inmobi',
    organization: 'InMobi',
    careersUrl: 'https://www.inmobi.com/company/careers',
    geographicScope: 'Pan-India',
    roleTracksSummary: 'SWE, AI/ML, Data, Product, Marketing, Operations, Finance (Bengaluru)',
    totalOpenJobs: 67,
    indiaRelevantJobs: 40,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'okta',
    organization: 'Okta',
    careersUrl: 'https://www.okta.com/company/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Security, SWE, Support, Finance, HR, Operations (Bengaluru)',
    totalOpenJobs: 341,
    indiaRelevantJobs: 99,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'jfrog',
    organization: 'JFrog',
    careersUrl: 'https://join.jfrog.com',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'DevOps, Cloud, Security, SWE, Support (Bengaluru)',
    totalOpenJobs: 90,
    indiaRelevantJobs: 11,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'razorpaysoftwareprivatelimited',
    organization: 'Razorpay',
    careersUrl: 'https://razorpay.com/jobs',
    geographicScope: 'Pan-India',
    roleTracksSummary: 'SWE, Fintech Product, Data, Risk, Design, Operations, Support (Bengaluru)',
    totalOpenJobs: 24,
    indiaRelevantJobs: 19,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'gitlab',
    organization: 'GitLab',
    careersUrl: 'https://about.gitlab.com/jobs',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'SWE, Security, DevSecOps, Support, Operations (Remote India)',
    totalOpenJobs: 232,
    indiaRelevantJobs: 15,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'worldquant',
    organization: 'WorldQuant',
    careersUrl: 'https://www.worldquant.com/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Quantitative Research, Data Science, SWE, Finance (Mumbai)',
    totalOpenJobs: 78,
    indiaRelevantJobs: 7,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'toast',
    organization: 'Toast',
    careersUrl: 'https://careers.toasttab.com',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'SWE, Data, Product, Support, Operations (Bengaluru / Chennai)',
    totalOpenJobs: 253,
    indiaRelevantJobs: 13,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'datadog',
    organization: 'Datadog',
    careersUrl: 'https://careers.datadoghq.com',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Observability, Cloud, SWE, Technical Solutions, Support (India)',
    totalOpenJobs: 400,
    indiaRelevantJobs: 6,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'fivetran',
    organization: 'Fivetran',
    careersUrl: 'https://www.fivetran.com/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Data Engineering, SWE, Cloud, Support, Operations (Bengaluru)',
    totalOpenJobs: 170,
    indiaRelevantJobs: 24,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'twilio',
    organization: 'Twilio',
    careersUrl: 'https://www.twilio.com/en-us/company/jobs',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'SWE, Cloud Communications, Security, Support (Bengaluru / Remote India)',
    totalOpenJobs: 103,
    indiaRelevantJobs: 10,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'anthropic',
    organization: 'Anthropic',
    careersUrl: 'https://www.anthropic.com/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'AI Research, SWE, Policy, Operations, Go-to-Market (Bengaluru / India)',
    totalOpenJobs: 718,
    indiaRelevantJobs: 8,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'commvault',
    organization: 'Commvault',
    careersUrl: 'https://www.commvault.com/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Cloud Cyber Resilience, SWE, QA, Support, Finance (Hyderabad / Bengaluru)',
    totalOpenJobs: 62,
    indiaRelevantJobs: 11,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'sumologic',
    organization: 'Sumo Logic',
    careersUrl: 'https://www.sumologic.com/company/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Cloud Security, Observability, SWE, Support (Noida / Bengaluru)',
    totalOpenJobs: 26,
    indiaRelevantJobs: 10,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'newrelic',
    organization: 'New Relic',
    careersUrl: 'https://newrelic.com/about/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'SWE, Observability, Cloud, Support, Design (Hyderabad / Bengaluru)',
    totalOpenJobs: 45,
    indiaRelevantJobs: 8,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'airbnb',
    organization: 'Airbnb',
    careersUrl: 'https://careers.airbnb.com',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'SWE, Data, Product, Design, Trust & Operations (Bengaluru / Gurugram)',
    totalOpenJobs: 176,
    indiaRelevantJobs: 6,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'samsara',
    organization: 'Samsara',
    careersUrl: 'https://www.samsara.com/company/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'SWE, IoT/Cloud, Data, Operations, Support (Bengaluru)',
    totalOpenJobs: 316,
    indiaRelevantJobs: 6,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'coinbase',
    organization: 'Coinbase',
    careersUrl: 'https://www.coinbase.com/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'SWE, Security, Compliance, Finance, Support (Remote India)',
    totalOpenJobs: 229,
    indiaRelevantJobs: 6,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'druva',
    organization: 'Druva',
    careersUrl: 'https://www.druva.com/about/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Cloud Data Security, SWE, QA, Support (Pune)',
    totalOpenJobs: 19,
    indiaRelevantJobs: 6,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'adyen',
    organization: 'Adyen',
    careersUrl: 'https://careers.adyen.com',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Payments Engineering, Solutions, Risk, Commercial (Bengaluru)',
    totalOpenJobs: 236,
    indiaRelevantJobs: 2,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'figma',
    organization: 'Figma',
    careersUrl: 'https://www.figma.com/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'SWE, Design, Product, Marketing, Sales (India)',
    totalOpenJobs: 151,
    indiaRelevantJobs: 1,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'scaleai',
    organization: 'Scale AI',
    careersUrl: 'https://scale.com/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'AI/ML, Data Operations, SWE, Research (India)',
    totalOpenJobs: 165,
    indiaRelevantJobs: 1,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'netskope',
    organization: 'Netskope',
    careersUrl: 'https://www.netskope.com/company/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Cloud Security, SWE, Networking, Support (Bengaluru)',
    totalOpenJobs: 137,
    indiaRelevantJobs: 16,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'cloudflare',
    organization: 'Cloudflare',
    careersUrl: 'https://www.cloudflare.com/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Cloud, Security, Networking, SWE, Solutions, Support (Bengaluru / Mumbai)',
    totalOpenJobs: 557,
    indiaRelevantJobs: 8,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'harnessinc',
    organization: 'Harness',
    careersUrl: 'https://www.harness.io/company/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'DevOps, SWE, AI/Automation, Security, Support (Bengaluru)',
    totalOpenJobs: 58,
    indiaRelevantJobs: 7,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'mixpanel',
    organization: 'Mixpanel',
    careersUrl: 'https://mixpanel.com/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Product Analytics, SWE, Data, Support (Bengaluru)',
    totalOpenJobs: 42,
    indiaRelevantJobs: 5,
  }),
  createAtsBoardCandidate({
    provider: 'greenhouse',
    boardId: 'coursera',
    organization: 'Coursera',
    careersUrl: 'https://about.coursera.org/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'EdTech, SWE, Product, Operations, Partnerships (India)',
    totalOpenJobs: 40,
    indiaRelevantJobs: 1,
  }),

  // --- 9B. LEVER PUBLIC POSTINGS API (10 live-verified boards) ---
  createAtsBoardCandidate({
    provider: 'lever',
    boardId: 'hevodata',
    organization: 'Hevo Data',
    careersUrl: 'https://hevodata.com/careers',
    geographicScope: 'Pan-India',
    roleTracksSummary: 'SWE, Internships, Data Pipelines, Product, Marketing, Sales, Support (Bengaluru)',
    totalOpenJobs: 41,
    indiaRelevantJobs: 40,
    starterActivationRecommended: true,
  }),
  createAtsBoardCandidate({
    provider: 'lever',
    boardId: 'fampay',
    organization: 'FamPay',
    careersUrl: 'https://fampay.in/careers',
    geographicScope: 'Pan-India',
    roleTracksSummary: 'SWE, Internships, Product, Design, Finance, Compliance, Operations (Bengaluru)',
    totalOpenJobs: 10,
    indiaRelevantJobs: 10,
    starterActivationRecommended: true,
  }),
  createAtsBoardCandidate({
    provider: 'lever',
    boardId: 'meesho',
    organization: 'Meesho',
    careersUrl: 'https://www.meesho.io/jobs',
    geographicScope: 'Pan-India',
    roleTracksSummary: 'SWE, Data Science, Product, Business, Operations, Finance, HR, Marketing (Bengaluru)',
    totalOpenJobs: 63,
    indiaRelevantJobs: 63,
    starterActivationRecommended: true,
    defaultTimeoutMs: 20000,
  }),
  createAtsBoardCandidate({
    provider: 'lever',
    boardId: 'paytm',
    organization: 'Paytm',
    careersUrl: 'https://paytm.com/careers',
    geographicScope: 'Pan-India',
    roleTracksSummary: 'SWE, Internships, Analysts, Product, Finance, Risk, Operations, Marketing, HR (Noida / Bengaluru / Mumbai)',
    totalOpenJobs: 191,
    indiaRelevantJobs: 182,
    starterActivationRecommended: true,
  }),
  createAtsBoardCandidate({
    provider: 'lever',
    boardId: 'zeta',
    organization: 'Zeta',
    careersUrl: 'https://www.zeta.tech/careers',
    geographicScope: 'Pan-India',
    roleTracksSummary: 'Banking Tech, SWE, Internships, Product, Design, Operations (Bengaluru / Hyderabad)',
    totalOpenJobs: 32,
    indiaRelevantJobs: 27,
  }),
  createAtsBoardCandidate({
    provider: 'lever',
    boardId: 'cred',
    organization: 'CRED',
    careersUrl: 'https://careers.cred.club',
    geographicScope: 'Pan-India',
    roleTracksSummary: 'SWE, Fintech Product, Design, Data, Finance, Operations (Bengaluru)',
    totalOpenJobs: 8,
    indiaRelevantJobs: 8,
  }),
  createAtsBoardCandidate({
    provider: 'lever',
    boardId: 'mindtickle',
    organization: 'Mindtickle',
    careersUrl: 'https://www.mindtickle.com/careers',
    geographicScope: 'Pan-India',
    roleTracksSummary: 'SaaS SWE, AI/ML, Product, Design, Support, Operations (Pune / Bengaluru)',
    totalOpenJobs: 17,
    indiaRelevantJobs: 16,
  }),
  createAtsBoardCandidate({
    provider: 'lever',
    boardId: 'coupa',
    organization: 'Coupa',
    careersUrl: 'https://www.coupa.com/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Enterprise SaaS SWE, Data, QA, Support, Finance (Pune / Hyderabad)',
    totalOpenJobs: 35,
    indiaRelevantJobs: 8,
  }),
  createAtsBoardCandidate({
    provider: 'lever',
    boardId: 'outreach',
    organization: 'Outreach',
    careersUrl: 'https://www.outreach.io/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'SWE, AI, Data, Support, Operations (India)',
    totalOpenJobs: 13,
    indiaRelevantJobs: 4,
  }),
  createAtsBoardCandidate({
    provider: 'lever',
    boardId: 'pocketfm',
    organization: 'Pocket FM',
    careersUrl: 'https://pocketfm.com/careers',
    geographicScope: 'Pan-India',
    roleTracksSummary: 'Consumer Tech SWE, Data, Product, Content, Marketing, Operations (Bengaluru)',
    totalOpenJobs: 14,
    indiaRelevantJobs: 2,
  }),

  // --- 9C. ASHBY PUBLIC POSTING API (17 live-verified boards) ---
  createAtsBoardCandidate({
    provider: 'ashby',
    boardId: 'sarvam',
    organization: 'Sarvam AI',
    careersUrl: 'https://www.sarvam.ai/careers',
    geographicScope: 'Pan-India',
    roleTracksSummary: 'AI/ML Research, SWE, Applied AI, Product, Design, Operations (Bengaluru)',
    totalOpenJobs: 45,
    indiaRelevantJobs: 45,
    starterActivationRecommended: true,
  }),
  createAtsBoardCandidate({
    provider: 'ashby',
    boardId: 'composio',
    organization: 'Composio',
    careersUrl: 'https://composio.dev/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'AI Developer Tools, SWE, Internships, Growth, Product (Bengaluru)',
    totalOpenJobs: 33,
    indiaRelevantJobs: 5,
    starterActivationRecommended: true,
  }),
  createAtsBoardCandidate({
    provider: 'ashby',
    boardId: 'atlan',
    organization: 'Atlan',
    careersUrl: 'https://atlan.com/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Data & AI Governance, SWE, Product, Design, Customer Success (Remote India)',
    totalOpenJobs: 10,
    indiaRelevantJobs: 5,
  }),
  createAtsBoardCandidate({
    provider: 'ashby',
    boardId: 'supabase',
    organization: 'Supabase',
    careersUrl: 'https://supabase.com/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Database/Cloud SWE, DevRel, Support, Operations (Global Remote)',
    totalOpenJobs: 81,
    indiaRelevantJobs: 53,
  }),
  createAtsBoardCandidate({
    provider: 'ashby',
    boardId: 'elevenlabs',
    organization: 'ElevenLabs',
    careersUrl: 'https://elevenlabs.io/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Audio AI Research, SWE, Growth, Operations (India / Global Remote)',
    totalOpenJobs: 90,
    indiaRelevantJobs: 7,
  }),
  createAtsBoardCandidate({
    provider: 'ashby',
    boardId: 'signoz',
    organization: 'SigNoz',
    careersUrl: 'https://signoz.io/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Open-Source Observability, SWE, DevRel, Product, Support (Remote India)',
    totalOpenJobs: 16,
    indiaRelevantJobs: 15,
  }),
  createAtsBoardCandidate({
    provider: 'ashby',
    boardId: 'plane',
    organization: 'Plane',
    careersUrl: 'https://plane.so/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Open-Source Product Management SaaS, SWE, Design, Growth (Bengaluru / Remote India)',
    totalOpenJobs: 37,
    indiaRelevantJobs: 14,
  }),
  createAtsBoardCandidate({
    provider: 'ashby',
    boardId: 'sanity',
    organization: 'Sanity',
    careersUrl: 'https://www.sanity.io/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Content Cloud, SWE, Design, Developer Relations, Support (Global Remote)',
    totalOpenJobs: 34,
    indiaRelevantJobs: 24,
  }),
  createAtsBoardCandidate({
    provider: 'ashby',
    boardId: 'anyscale',
    organization: 'Anyscale',
    careersUrl: 'https://www.anyscale.com/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Distributed AI/Ray Infrastructure, SWE, Solutions, Support (India)',
    totalOpenJobs: 24,
    indiaRelevantJobs: 5,
  }),
  createAtsBoardCandidate({
    provider: 'ashby',
    boardId: 'notion',
    organization: 'Notion',
    careersUrl: 'https://www.notion.so/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'SWE, AI, Design, Product, Support, Operations (Hyderabad / India)',
    totalOpenJobs: 171,
    indiaRelevantJobs: 2,
  }),
  createAtsBoardCandidate({
    provider: 'ashby',
    boardId: 'deepgram',
    organization: 'Deepgram',
    careersUrl: 'https://deepgram.com/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Voice AI, SWE, Solutions, Support (India / Remote)',
    totalOpenJobs: 39,
    indiaRelevantJobs: 2,
  }),
  createAtsBoardCandidate({
    provider: 'ashby',
    boardId: 'sardine',
    organization: 'Sardine',
    careersUrl: 'https://www.sardine.ai/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Fraud/Risk AI, SWE, Data, Operations (India)',
    totalOpenJobs: 33,
    indiaRelevantJobs: 1,
  }),
  createAtsBoardCandidate({
    provider: 'ashby',
    boardId: 'hackerone',
    organization: 'HackerOne',
    careersUrl: 'https://www.hackerone.com/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Cybersecurity, AppSec, SWE, Support, Operations (India)',
    totalOpenJobs: 16,
    indiaRelevantJobs: 4,
  }),
  createAtsBoardCandidate({
    provider: 'ashby',
    boardId: 'apollo',
    organization: 'Apollo.io',
    careersUrl: 'https://www.apollo.io/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Data Platform, SWE, AI, Operations, Support (Remote India)',
    totalOpenJobs: 28,
    indiaRelevantJobs: 3,
  }),
  createAtsBoardCandidate({
    provider: 'ashby',
    boardId: 'semgrep',
    organization: 'Semgrep',
    careersUrl: 'https://semgrep.dev/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Application Security, Static Analysis, SWE, Research (India)',
    totalOpenJobs: 16,
    indiaRelevantJobs: 3,
  }),
  createAtsBoardCandidate({
    provider: 'ashby',
    boardId: 'temporal',
    organization: 'Temporal',
    careersUrl: 'https://temporal.io/careers',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Distributed Systems, Cloud, SWE, Solutions, Support (India)',
    totalOpenJobs: 104,
    indiaRelevantJobs: 2,
  }),
  createAtsBoardCandidate({
    provider: 'ashby',
    boardId: 'zapier',
    organization: 'Zapier',
    careersUrl: 'https://zapier.com/jobs',
    geographicScope: 'Global (Open to India)',
    roleTracksSummary: 'Automation, SWE, Product, Support, Operations (Global Remote)',
    totalOpenJobs: 5,
    indiaRelevantJobs: 1,
  }),
];

export const DISCOVERY_DEDUPLICATION_SUMMARY = deduplicateDiscoveryCandidates(
  DISCOVERED_EMPLOYER_CANDIDATES,
  BASELINE_MASTER_SOURCE_CANDIDATES
);

export const MASTER_SOURCE_CANDIDATES: readonly MasterSourceCandidate[] = [
  ...DISCOVERY_DEDUPLICATION_SUMMARY.uniqueCandidates,
  ...BASELINE_MASTER_SOURCE_CANDIDATES,
];

/**
 * Curated C02.03B starter activation batch (10 verified official ATS boards across
 * Greenhouse, Lever, and Ashby). These boards are NOT automatically activated;
 * the owner reviews them via `preview-source-activation` and explicitly approves
 * and activates them via `approve-sources` and `activate-sources`.
 */
export const STARTER_ATS_ACTIVATION_CANDIDATES: readonly MasterSourceCandidate[] =
  MASTER_SOURCE_CANDIDATES.filter((c) => c.starterActivationRecommended === true);

export const STARTER_ATS_ACTIVATION_CANDIDATE_IDS: readonly string[] =
  STARTER_ATS_ACTIVATION_CANDIDATES.map((c) => c.id);

export const STARTER_ATS_ACTIVATION_SOURCE_IDS: readonly string[] =
  STARTER_ATS_ACTIVATION_CANDIDATES.map((c) => c.deterministicSourceId);

export type MasterCandidateRegistrationMatch =
  | {
      status: 'unregistered';
      matchedSource: null;
      matchBasis: null;
    }
  | {
      status: 'registered_verified_active' | 'registered_draft_or_pending' | 'registered_other';
      matchedSource: DurableSourceDocument;
      matchBasis: 'deterministic_id' | 'master_candidate_id' | 'canonical_endpoint' | 'domain_path' | 'source_name';
    };

function normalizePathKey(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const path = parsed.pathname.replace(/\/+$/, '') || '/';
    return `${host}${path}`;
  } catch {
    return rawUrl.trim().toLowerCase();
  }
}

export function matchMasterCandidateToDurableSources(
  candidate: MasterSourceCandidate,
  durableSources: DurableSourceDocument[]
): MasterCandidateRegistrationMatch {
  const candPathKey = normalizePathKey(candidate.officialDiscoveryUrl);
  const candNameKey = candidate.sourceName.trim().toLowerCase();

  const matches: Array<{
    source: DurableSourceDocument;
    basis: 'deterministic_id' | 'master_candidate_id' | 'canonical_endpoint' | 'domain_path' | 'source_name';
    priority: number;
  }> = [];

  for (const src of durableSources) {
    if (src.id === candidate.deterministicSourceId) {
      matches.push({ source: src, basis: 'deterministic_id', priority: 5 });
      continue;
    }
    if (src.masterCandidateId && src.masterCandidateId === candidate.id) {
      matches.push({ source: src, basis: 'master_candidate_id', priority: 4 });
      continue;
    }
    const srcEndpointNorm = normalizeSourceDomainAndUrl(src.sourceEndpointUrl);
    if (
      srcEndpointNorm.isValid &&
      srcEndpointNorm.canonicalUrl.toLowerCase() === candidate.officialDiscoveryUrl.toLowerCase()
    ) {
      matches.push({ source: src, basis: 'canonical_endpoint', priority: 3 });
      continue;
    }
    if (normalizePathKey(src.sourceEndpointUrl) === candPathKey) {
      matches.push({ source: src, basis: 'domain_path', priority: 2 });
      continue;
    }
    if (src.name.trim().toLowerCase() === candNameKey) {
      matches.push({ source: src, basis: 'source_name', priority: 1 });
    }
  }

  if (matches.length === 0) {
    return {
      status: 'unregistered',
      matchedSource: null,
      matchBasis: null,
    };
  }

  matches.sort((a, b) => {
    const aActive = a.source.lifecycleState === 'Active' ? 1 : 0;
    const bActive = b.source.lifecycleState === 'Active' ? 1 : 0;
    if (aActive !== bActive) return bActive - aActive;
    return b.priority - a.priority;
  });

  const best = matches[0];
  const src = best.source;
  const status: 'registered_verified_active' | 'registered_draft_or_pending' | 'registered_other' =
    src.verificationStatus === 'verified' || src.lifecycleState === 'Active'
      ? 'registered_verified_active'
      : src.lifecycleState === 'Draft' || src.lifecycleState === 'Pending Verification'
        ? 'registered_draft_or_pending'
        : 'registered_other';

  return {
    status,
    matchedSource: src,
    matchBasis: best.basis,
  };
}

export function getMasterSourceCandidateById(
  candidateId: string
): MasterSourceCandidate | null {
  const clean = (candidateId || '').trim();
  if (!clean) return null;
  return MASTER_SOURCE_CANDIDATES.find((c) => c.id === clean) || null;
}

export function getMasterGroupLabel(group: MasterSourceCandidateGroup): string {
  return (
    MASTER_SOURCE_GROUPS.find((g) => g.id === group)?.label ||
    group.replace(/_/g, ' ')
  );
}

export function getAcquisitionClassificationLabel(
  classification: SourceAcquisitionClassification
): string {
  return (
    ACQUISITION_CLASSIFICATION_META.find((item) => item.value === classification)?.label ||
    classification.replace(/_/g, ' ')
  );
}

export function getEndpointConfidenceLabel(confidence: SourceEndpointConfidence): string {
  switch (confidence) {
    case 'established_official':
      return 'Established official URL';
    case 'homepage_only_unresolved':
      return 'Official parent homepage (sub-endpoint unresolved)';
    case 'login_gated_restricted':
      return 'Account / login restricted';
  }
}

export function toMasterOnboardingPrefill(
  candidate: MasterSourceCandidate
): SourceOnboardingPrefill & {
  deterministicSourceId: string;
  candidateGroup: MasterSourceCandidateGroup;
  acquisitionClassification: SourceAcquisitionClassification;
  endpointConfidence: SourceEndpointConfidence;
  accessRestrictions: string;
} {
  return {
    candidateId: candidate.id,
    deterministicSourceId: candidate.deterministicSourceId,
    candidateGroup: candidate.candidateGroup,
    acquisitionClassification: candidate.acquisitionClassification,
    endpointConfidence: candidate.endpointConfidence,
    accessRestrictions: candidate.accessRestrictions,
    name: candidate.sourceName,
    sourceCategory: candidate.sourceCategory,
    ingestionMethod: candidate.expectedAcquisitionMethod,
    officialWebsiteUrl: candidate.officialWebsiteUrl,
    sourceEndpointUrl: candidate.officialDiscoveryUrl,
    allowedDomains: candidate.allowedDomains,
    allowedPaths: candidate.allowedPaths || [],
    countryOrRegionScope: candidate.geographicScope,
    opportunityCategoriesSupported: candidate.supportedOpportunityCategories,
    permissionStatus: candidate.permissionStatus,
    permissionBasis: `UNVERIFIED MASTER LIBRARY CANDIDATE (${candidate.id}): ${candidate.onboardingNotes} Access notes: ${candidate.accessRestrictions}`,
    robotsTxtStatus: candidate.robotsTxtStatus,
    termsNotes: `${candidate.onboardingNotes} Polling recommendation: every ${Math.round(candidate.recommendedPollingIntervalMinutes / 60)}h.`,
    attributionRequirement: `Cite ${candidate.organization} and link directly to the canonical official notice URL.`,
    evidenceUrls: candidate.evidenceUrls,
    recommendedConnectorType:
      candidate.recommendedConnectorType ||
      (candidate.expectedAcquisitionMethod === 'official_api' ||
      candidate.expectedAcquisitionMethod === 'authorized_partner_feed'
        ? 'official_api'
        : candidate.expectedAcquisitionMethod === 'rss_atom_feed'
          ? 'rss_atom_feed'
          : candidate.expectedAcquisitionMethod === 'permitted_public_web_crawler'
            ? 'permitted_web_crawler'
            : 'manual_and_org_submission'),
    accessPosture: candidate.automationEligible
      ? 'public_portal_review_required'
      : 'manual_curator_only',
    postureNote: candidate.accessRestrictions,
  };
}

export interface MasterLibraryCoverageSummary {
  totalCandidates: number;
  previouslyCataloguedCount: number;
  newlyDiscoveredCount: number;
  uniqueEmployersCount: number;
  uniqueAtsBoardsCount: number;
  supportedAtsConnectorsCount: number;
  unsupportedProviderCount: number;
  ownershipVerifiedCount: number;
  apiVerifiedCount: number;
  permissionApprovedCount: number | null;
  activeSourcesCount: number | null;
  indiaRelevantCount: number;
  earlyCareerEvidenceCount: number;
  failedVerificationCount: number;
  unregisteredCount: number;
  registeredVerifiedActiveCount: number;
  registeredDraftPendingCount: number;
  registeredOtherCount: number;
  manualOrRestrictedCount: number;
  unresolvedEndpointCount: number;
  byGroup: Array<{
    group: MasterSourceCandidateGroup;
    label: string;
    total: number;
    registered: number;
    unregistered: number;
  }>;
  bySegment: Array<{
    segment: EmployerDiscoverySegment;
    label: string;
    total: number;
    verifiedApiCount: number;
    registeredCount: number;
  }>;
  byProvider: Array<{
    provider: string;
    label: string;
    supportedConnector: boolean;
    total: number;
    verifiedApiCount: number;
  }>;
  byDiscoveryLifecycle: Array<{
    state: DiscoveryLifecycleState;
    label: string;
    total: number;
  }>;
  byCategory: Array<{
    category: OpportunityCategory;
    total: number;
  }>;
}

export function computeMasterLibraryCoverageSummary(
  durableSources: DurableSourceDocument[],
  options: { sourcesAvailable?: boolean } = {}
): MasterLibraryCoverageSummary {
  const sourcesAvailable = options.sourcesAvailable !== false;
  let unregisteredCount = 0;
  let registeredVerifiedActiveCount = 0;
  let registeredDraftPendingCount = 0;
  let registeredOtherCount = 0;
  let manualOrRestrictedCount = 0;
  let unresolvedEndpointCount = 0;

  let newlyDiscoveredCount = 0;
  let previouslyCataloguedCount = 0;
  let uniqueAtsBoardsCount = 0;
  let supportedAtsConnectorsCount = 0;
  let unsupportedProviderCount = 0;
  let ownershipVerifiedCount = 0;
  let apiVerifiedCount = 0;
  let indiaRelevantCount = 0;
  let earlyCareerEvidenceCount = 0;
  let failedVerificationCount = 0;

  const uniqueEmployerSet = new Set<string>();
  const groupCounters = new Map<
    MasterSourceCandidateGroup,
    { total: number; registered: number; unregistered: number }
  >();
  for (const g of MASTER_SOURCE_GROUPS) {
    groupCounters.set(g.id, { total: 0, registered: 0, unregistered: 0 });
  }

  const segmentCounters = new Map<
    EmployerDiscoverySegment,
    { total: number; verifiedApiCount: number; registeredCount: number }
  >();
  for (const s of EMPLOYER_DISCOVERY_SEGMENTS) {
    segmentCounters.set(s.id, { total: 0, verifiedApiCount: 0, registeredCount: 0 });
  }

  const providerCounters = new Map<
    string,
    { supportedConnector: boolean; total: number; verifiedApiCount: number }
  >();
  const lifecycleCounters = new Map<DiscoveryLifecycleState, number>();
  const categoryCounters = new Map<OpportunityCategory, number>();

  for (const cand of MASTER_SOURCE_CANDIDATES) {
    uniqueEmployerSet.add(normalizeEmployerLookupName(cand.organization) || cand.organization.toLowerCase());
    if (cand.id.startsWith('disc-')) {
      newlyDiscoveredCount += 1;
    } else {
      previouslyCataloguedCount += 1;
    }

    if (cand.candidateGroup === 'employer_ats_boards') {
      uniqueAtsBoardsCount += 1;
    }

    const providerSlug = cand.atsProviderName || cand.atsProvider || null;
    const isSupported = isSupportedAutomatedAtsProvider(providerSlug);
    const hasApiVerified =
      Boolean(cand.liveVerifiedSnapshot) ||
      cand.verificationOutcome === 'passed_with_openings' ||
      cand.verificationOutcome === 'passed_empty_board';

    if (isSupported) {
      supportedAtsConnectorsCount += 1;
    } else if (providerSlug && (ALL_ATS_PROVIDER_SLUGS as readonly string[]).includes(providerSlug)) {
      unsupportedProviderCount += 1;
    }

    if (cand.endpointConfidence === 'established_official') {
      ownershipVerifiedCount += 1;
    }
    if (hasApiVerified) {
      apiVerifiedCount += 1;
    }
    if (
      cand.geographicScope === 'Pan-India' ||
      cand.geographicScope === 'Regional (India)' ||
      (cand.indiaRelevanceHint && cand.indiaRelevanceHint !== 'not_india_relevant' && cand.indiaRelevanceHint !== 'geographic_eligibility_unknown')
    ) {
      indiaRelevantCount += 1;
    }
    if (cand.earlyCareerHiringEvidence) {
      earlyCareerEvidenceCount += 1;
    }
    if (cand.verificationOutcome && cand.verificationOutcome.startsWith('failed_')) {
      failedVerificationCount += 1;
    }

    if (!cand.automationEligible) manualOrRestrictedCount += 1;
    if (cand.endpointConfidence === 'homepage_only_unresolved') {
      unresolvedEndpointCount += 1;
    }

    const groupBucket = groupCounters.get(cand.candidateGroup)!;
    groupBucket.total += 1;

    if (providerSlug) {
      const pBucket = providerCounters.get(providerSlug) || {
        supportedConnector: isSupported,
        total: 0,
        verifiedApiCount: 0,
      };
      pBucket.total += 1;
      if (hasApiVerified) pBucket.verifiedApiCount += 1;
      providerCounters.set(providerSlug, pBucket);
    }

    if (cand.discoveryLifecycleState) {
      lifecycleCounters.set(
        cand.discoveryLifecycleState,
        (lifecycleCounters.get(cand.discoveryLifecycleState) || 0) + 1
      );
    }

    for (const cat of cand.supportedOpportunityCategories) {
      categoryCounters.set(cat, (categoryCounters.get(cat) || 0) + 1);
    }

    let isRegistered = false;
    if (!sourcesAvailable) {
      unregisteredCount += 1;
      groupBucket.unregistered += 1;
    } else {
      const match = matchMasterCandidateToDurableSources(cand, durableSources);
      if (match.status === 'unregistered') {
        unregisteredCount += 1;
        groupBucket.unregistered += 1;
      } else {
        isRegistered = true;
        groupBucket.registered += 1;
        if (match.status === 'registered_verified_active') {
          registeredVerifiedActiveCount += 1;
        } else if (match.status === 'registered_draft_or_pending') {
          registeredDraftPendingCount += 1;
        } else {
          registeredOtherCount += 1;
        }
      }
    }

    if (cand.employerSegment) {
      const segBucket = segmentCounters.get(cand.employerSegment);
      if (segBucket) {
        segBucket.total += 1;
        if (hasApiVerified) segBucket.verifiedApiCount += 1;
        if (isRegistered) segBucket.registeredCount += 1;
      }
    }
  }

  const permissionApprovedCount = sourcesAvailable
    ? durableSources.filter((s) => s.permissionStatus !== 'prohibited_or_unverified').length
    : null;
  const activeSourcesCount = sourcesAvailable
    ? durableSources.filter((s) => s.lifecycleState === 'Active').length
    : null;

  return {
    totalCandidates: MASTER_SOURCE_CANDIDATES.length,
    previouslyCataloguedCount,
    newlyDiscoveredCount,
    uniqueEmployersCount: uniqueEmployerSet.size,
    uniqueAtsBoardsCount,
    supportedAtsConnectorsCount,
    unsupportedProviderCount,
    ownershipVerifiedCount,
    apiVerifiedCount,
    permissionApprovedCount,
    activeSourcesCount,
    indiaRelevantCount,
    earlyCareerEvidenceCount,
    failedVerificationCount,
    unregisteredCount,
    registeredVerifiedActiveCount,
    registeredDraftPendingCount,
    registeredOtherCount,
    manualOrRestrictedCount,
    unresolvedEndpointCount,
    byGroup: MASTER_SOURCE_GROUPS.map((g) => {
      const counts = groupCounters.get(g.id)!;
      return {
        group: g.id,
        label: g.shortLabel,
        total: counts.total,
        registered: counts.registered,
        unregistered: counts.unregistered,
      };
    }),
    bySegment: EMPLOYER_DISCOVERY_SEGMENTS.map((s) => {
      const counts = segmentCounters.get(s.id)!;
      return {
        segment: s.id,
        label: s.shortLabel,
        total: counts.total,
        verifiedApiCount: counts.verifiedApiCount,
        registeredCount: counts.registeredCount,
      };
    }),
    byProvider: Array.from(providerCounters.entries())
      .sort((a, b) => b[1].total - a[1].total)
      .map(([provider, counts]) => ({
        provider,
        label: getAtsProviderDisplayLabel(provider),
        supportedConnector: counts.supportedConnector,
        total: counts.total,
        verifiedApiCount: counts.verifiedApiCount,
      })),
    byDiscoveryLifecycle: Array.from(lifecycleCounters.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([state, total]) => ({
        state,
        label: getDiscoveryLifecycleLabel(state),
        total,
      })),
    byCategory: Array.from(categoryCounters.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([category, total]) => ({ category, total })),
  };
}
