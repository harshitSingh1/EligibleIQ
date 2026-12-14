/**
 * EligibleIQ D06.03 Source Management Studio Helpers
 *
 * Pure client-safe types, filtering, operational health metrics, and staging
 * completeness analyzers strictly derived from authoritative Firestore records.
 * Never fabricates sync history, permission evidence, or health statuses.
 */

import type {
  DurableIngestionCheckpoint,
  DurableIngestionRunRecord,
  DurableIngestionStagingItem,
  DurableRawRecordDocument,
  DurableSourceDocument,
} from '@/lib/ingestion/durable-firestore-store';
import type {
  SourceAcquisitionMethod,
  SourceLifecycleState,
  SourcePermissionStatus,
  SourceRegistryRecord,
  SourceTaxonomyCategorySlug,
} from '@/lib/ingestion/source-registry';
import type { ConnectorType } from '@/lib/ingestion/connectors/connector-registry';
import type { OpportunityCategory } from '@/lib/opportunities-data';

export type SourceStudioTab = 'registry' | 'library' | 'register' | 'staging' | 'runs';

export type SourceHealthFilter =
  | 'all'
  | 'active'
  | 'pending_verification'
  | 'attention'
  | 'paused_or_disabled';

export type SourceSortKey = 'attention_first' | 'updated_desc' | 'name_asc' | 'last_sync_desc';

export interface SourceCategoryOption {
  slug: SourceTaxonomyCategorySlug;
  label: string;
  trustSummary: string;
  defaultPollingMinutes: number;
}

export const SOURCE_CATEGORY_OPTIONS: readonly SourceCategoryOption[] = [
  {
    slug: 'official_government_ministry',
    label: 'Official Government & Ministry',
    trustSummary: 'Central/State ministries, AICTE, ISRO, DRDO, NSP, and statutory bodies.',
    defaultPollingMinutes: 720,
  },
  {
    slug: 'official_university_research_institute',
    label: 'University & Research Institute',
    trustSummary: 'IITs, IISc, NITs, IIITs, central universities, and funded research labs.',
    defaultPollingMinutes: 720,
  },
  {
    slug: 'official_corporate_foundation_csr',
    label: 'Official Corporate & Foundation',
    trustSummary: 'Verified employer career portals, graduate cohorts, and university hiring feeds.',
    defaultPollingMinutes: 360,
  },
  {
    slug: 'public_rss_structured_feed',
    label: 'Public RSS & Structured Feed',
    trustSummary: 'Official public structured feeds with documented syndication permission.',
    defaultPollingMinutes: 1440,
  },
  {
    slug: 'authorized_partner_feed',
    label: 'Authorized Partner Feed',
    trustSummary: 'Explicitly contracted partner APIs and structured institution feeds.',
    defaultPollingMinutes: 360,
  },
  {
    slug: 'verified_organizer_portal',
    label: 'Verified Organization Portal',
    trustSummary: 'First-party verified organization submissions and manually curated notices.',
    defaultPollingMinutes: 1440,
  },
];

export interface AcquisitionMethodOption {
  value: SourceAcquisitionMethod;
  label: string;
  connectorType: ConnectorType;
  automated: boolean;
  summary: string;
}

export const ACQUISITION_METHOD_OPTIONS: readonly AcquisitionMethodOption[] = [
  {
    value: 'official_api',
    label: 'Official API',
    connectorType: 'official_api',
    automated: true,
    summary: 'Structured JSON/REST endpoint published under official API documentation.',
  },
  {
    value: 'authorized_partner_feed',
    label: 'Authorized Partner Feed',
    connectorType: 'official_api',
    automated: true,
    summary: 'Contracted partner feed using documented credentials or signed endpoints.',
  },
  {
    value: 'rss_atom_feed',
    label: 'RSS / Atom Feed',
    connectorType: 'rss_atom_feed',
    automated: true,
    summary: 'Public XML syndication feed with ETag/Last-Modified conditional polling.',
  },
  {
    value: 'permitted_public_web_crawler',
    label: 'Permitted Public Web Crawler',
    connectorType: 'permitted_web_crawler',
    automated: true,
    summary: 'Static HTML only, domain/path allowlisted, strict robots.txt enforcement.',
  },
  {
    value: 'manual_submission',
    label: 'Manually Verified Source',
    connectorType: 'manual_and_org_submission',
    automated: false,
    summary: 'Curator-monitored official noticeboard without automated scraping.',
  },
  {
    value: 'organization_portal_submission',
    label: 'Organization Portal Channel',
    connectorType: 'manual_and_org_submission',
    automated: false,
    summary: 'Verified partner organization submissions routed through moderation.',
  },
  {
    value: 'admin_created',
    label: 'Admin Curated Source',
    connectorType: 'manual_and_org_submission',
    automated: false,
    summary: 'Authoritative notice source curated directly by operations staff.',
  },
];

export const PERMISSION_STATUS_OPTIONS: ReadonlyArray<{
  value: SourcePermissionStatus;
  label: string;
  summary: string;
}> = [
  {
    value: 'partner_agreement',
    label: 'Partner Agreement',
    summary: 'Signed partner approval, written email authorization, or institutional MOU.',
  },
  {
    value: 'explicit_api_terms',
    label: 'Documented Public API',
    summary: 'Published public API terms permitting automated structured retrieval.',
  },
  {
    value: 'public_rss_feed',
    label: 'Public Feed Permitted',
    summary: 'Official public RSS/Atom syndication feed published for redistribution.',
  },
  {
    value: 'robots_txt_permitted',
    label: 'robots.txt Permitted Public Page',
    summary: 'Public static page explicitly allowed by robots.txt with no login wall.',
  },
  {
    value: 'organization_self_submitted',
    label: 'Organization self-submitted',
    summary: 'First-party organization submission subject to verification.',
  },
  {
    value: 'prohibited_or_unverified',
    label: 'Prohibited or Unverified',
    summary: 'Blocked from automated ingestion until legal/policy clearance is recorded.',
  },
];

export const ROBOTS_STATUS_OPTIONS: ReadonlyArray<{
  value: SourceRegistryRecord['robotsTxtStatus'];
  label: string;
}> = [
  { value: 'unverified', label: 'Unverified' },
  { value: 'permitted', label: 'Allowed by robots.txt' },
  { value: 'not_applicable', label: 'Not applicable (API / Feed / Manual)' },
  { value: 'disallowed', label: 'Disallowed by robots.txt' },
  { value: 'unreachable', label: 'robots.txt unreachable' },
];

export const LIFECYCLE_STATE_OPTIONS: readonly SourceLifecycleState[] = [
  'Draft',
  'Pending Verification',
  'Active',
  'Paused',
  'Degraded',
  'Disabled',
  'Rejected',
];

export const REGION_SCOPE_OPTIONS: ReadonlyArray<
  'Pan-India' | 'Regional (India)' | 'Global (Open to India)'
> = ['Pan-India', 'Regional (India)', 'Global (Open to India)'];

export const SUPPORTED_OPPORTUNITY_CATEGORIES: readonly OpportunityCategory[] = [
  'Internships',
  'Jobs',
  'Fellowships',
  'Scholarships',
  'Research',
  'Hackathons',
  'Competitions',
  'Open source',
  'Apprenticeships',
  'Government',
  'Exam-based recruitment',
  'Student programs',
  'Virtual experiences',
];

export function getSourceCategoryLabel(slug: SourceTaxonomyCategorySlug): string {
  return (
    SOURCE_CATEGORY_OPTIONS.find((item) => item.slug === slug)?.label ||
    slug.replace(/_/g, ' ')
  );
}

export function getAcquisitionMethodLabel(method: SourceAcquisitionMethod): string {
  return (
    ACQUISITION_METHOD_OPTIONS.find((item) => item.value === method)?.label ||
    method.replace(/_/g, ' ')
  );
}

export function getPermissionStatusLabel(status: SourcePermissionStatus): string {
  return (
    PERMISSION_STATUS_OPTIONS.find((item) => item.value === status)?.label ||
    status.replace(/_/g, ' ')
  );
}

export function getRobotsStatusLabel(
  status: SourceRegistryRecord['robotsTxtStatus']
): string {
  return (
    ROBOTS_STATUS_OPTIONS.find((item) => item.value === status)?.label ||
    status.replace(/_/g, ' ')
  );
}

export function isMethodAutomated(method: SourceAcquisitionMethod): boolean {
  return Boolean(
    ACQUISITION_METHOD_OPTIONS.find((item) => item.value === method)?.automated
  );
}

export function formatPollingCadence(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return 'Not set';
  if (minutes < 60) return `Every ${minutes}m`;
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return days === 1 ? 'Daily (24h)' : `Every ${days} days`;
  }
  const hours = Math.round((minutes / 60) * 10) / 10;
  return `Every ${hours}h`;
}

export function formatOperationalTimestamp(iso: string | null | undefined): string {
  if (!iso || typeof iso !== 'string') return 'Never recorded';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  return new Date(parsed).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function parseListInput(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[\n,]+/)
        .map((entry) => entry.trim())
        .filter(Boolean)
    )
  );
}

export function isSourceAttentionRequired(
  source: DurableSourceDocument,
  checkpoint: DurableIngestionCheckpoint | undefined,
  referenceNowMs: number
): boolean {
  if (source.lifecycleState === 'Disabled' || source.lifecycleState === 'Rejected') {
    return false;
  }
  if (source.lifecycleState === 'Degraded') return true;
  if (source.healthStatus === 'failing' || source.healthStatus === 'degraded') return true;
  if ((Number(source.consecutiveFailures) || 0) > 0) return true;
  if ((Number(checkpoint?.consecutiveFailures) || 0) > 0) return true;
  if (checkpoint?.retryAfterIso && Date.parse(checkpoint.retryAfterIso) > referenceNowMs) {
    return true;
  }
  if (source.lifecycleState === 'Active') {
    const lastSuccessMs = Date.parse(source.lastSuccessAt || checkpoint?.lastSuccessAt || '');
    if (Number.isNaN(lastSuccessMs)) return true;
    const staleThresholdMs =
      Math.max(60, Number(source.pollingIntervalMinutes) || 1440) * 2 * 60 * 1000;
    if (referenceNowMs - lastSuccessMs > staleThresholdMs) return true;
  }
  return false;
}

export function filterAndSortDurableSources(params: {
  sources: DurableSourceDocument[];
  checkpointsBySourceId: Record<string, DurableIngestionCheckpoint>;
  search: string;
  lifecycleFilter: 'all' | SourceLifecycleState;
  categoryFilter: 'all' | SourceTaxonomyCategorySlug;
  methodFilter: 'all' | SourceAcquisitionMethod;
  healthFilter: SourceHealthFilter;
  sortBy: SourceSortKey;
  referenceNowMs?: number;
}): DurableSourceDocument[] {
  const {
    sources,
    checkpointsBySourceId,
    search,
    lifecycleFilter,
    categoryFilter,
    methodFilter,
    healthFilter,
    sortBy,
  } = params;
  const nowMs = params.referenceNowMs ?? Date.now();
  const query = search.trim().toLowerCase();

  const filtered = sources.filter((src) => {
    const cp = checkpointsBySourceId[src.id];
    if (lifecycleFilter !== 'all' && src.lifecycleState !== lifecycleFilter) {
      return false;
    }
    if (categoryFilter !== 'all' && src.sourceCategory !== categoryFilter) {
      return false;
    }
    if (methodFilter !== 'all' && src.ingestionMethod !== methodFilter) {
      return false;
    }
    if (healthFilter === 'active' && src.lifecycleState !== 'Active') {
      return false;
    }
    if (
      healthFilter === 'pending_verification' &&
      src.lifecycleState !== 'Pending Verification' &&
      src.lifecycleState !== 'Draft'
    ) {
      return false;
    }
    if (healthFilter === 'attention' && !isSourceAttentionRequired(src, cp, nowMs)) {
      return false;
    }
    if (
      healthFilter === 'paused_or_disabled' &&
      src.lifecycleState !== 'Paused' &&
      src.lifecycleState !== 'Disabled' &&
      src.lifecycleState !== 'Rejected'
    ) {
      return false;
    }

    if (query) {
      const haystack = [
        src.name,
        src.id,
        src.canonicalDomain,
        src.officialWebsiteUrl,
        src.sourceEndpointUrl,
        src.permissionBasis,
        src.lastErrorSummary || '',
        ...(src.allowedDomains || []),
        ...(src.opportunityCategoriesSupported || []),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }

    return true;
  });

  return [...filtered].sort((a, b) => {
    if (sortBy === 'name_asc') {
      return a.name.localeCompare(b.name);
    }
    if (sortBy === 'updated_desc') {
      return (Date.parse(b.updatedAt || '') || 0) - (Date.parse(a.updatedAt || '') || 0);
    }
    if (sortBy === 'last_sync_desc') {
      const aMs = Date.parse(a.lastSuccessAt || a.lastSyncAt || '') || 0;
      const bMs = Date.parse(b.lastSuccessAt || b.lastSyncAt || '') || 0;
      return bMs - aMs;
    }
    // attention_first
    const aAttn = isSourceAttentionRequired(a, checkpointsBySourceId[a.id], nowMs) ? 1 : 0;
    const bAttn = isSourceAttentionRequired(b, checkpointsBySourceId[b.id], nowMs) ? 1 : 0;
    if (aAttn !== bAttn) return bAttn - aAttn;
    const aPending = a.lifecycleState === 'Pending Verification' ? 1 : 0;
    const bPending = b.lifecycleState === 'Pending Verification' ? 1 : 0;
    if (aPending !== bPending) return bPending - aPending;
    return (Date.parse(b.updatedAt || '') || 0) - (Date.parse(a.updatedAt || '') || 0);
  });
}

export interface DurableSourceOperationsSummary {
  totalSources: number;
  activeSources: number;
  pendingVerificationSources: number;
  attentionSources: number;
  pendingStagingItems: number;
  materialChangeProposals: number;
  recordedRuns: number;
  runsWithErrors: number;
}

export function computeDurableSourceOperationsSummary(params: {
  sources: DurableSourceDocument[];
  checkpointsBySourceId: Record<string, DurableIngestionCheckpoint>;
  stagingItems: DurableIngestionStagingItem[];
  runs: DurableIngestionRunRecord[];
  referenceNowMs?: number;
}): DurableSourceOperationsSummary {
  const { sources, checkpointsBySourceId, stagingItems, runs } = params;
  const nowMs = params.referenceNowMs ?? Date.now();

  let activeSources = 0;
  let pendingVerificationSources = 0;
  let attentionSources = 0;

  for (const src of sources) {
    if (src.lifecycleState === 'Active') activeSources += 1;
    if (src.lifecycleState === 'Pending Verification' || src.lifecycleState === 'Draft') {
      pendingVerificationSources += 1;
    }
    if (isSourceAttentionRequired(src, checkpointsBySourceId[src.id], nowMs)) {
      attentionSources += 1;
    }
  }

  const pendingStaging = stagingItems.filter((item) => item.status === 'pending_review');
  const materialChangeProposals = pendingStaging.filter(
    (item) => item.proposalKind === 'material_change_proposal'
  ).length;
  const runsWithErrors = runs.filter((run) => (Number(run.sourcesFailed) || 0) > 0).length;

  return {
    totalSources: sources.length,
    activeSources,
    pendingVerificationSources,
    attentionSources,
    pendingStagingItems: pendingStaging.length,
    materialChangeProposals,
    recordedRuns: runs.length,
    runsWithErrors,
  };
}

export interface StagedMissingInfoAnalysis {
  missingFields: string[];
  hasBlockingIssues: boolean;
  hasDuplicateSignal: boolean;
  hasMaterialChanges: boolean;
}

export function analyzeStagingMissingInformation(
  item: DurableIngestionStagingItem
): StagedMissingInfoAnalysis {
  const opp = item.proposedOpportunity;
  const missingFields: string[] = [];

  if (!opp.title || opp.title.trim().length < 4) missingFields.push('Opportunity title');
  if (!opp.organization || opp.organization.trim().length < 2) {
    missingFields.push('Organization name');
  }
  if (!opp.summary || opp.summary.trim().length < 24) {
    missingFields.push('Concise summary');
  }
  if (!opp.deadline || opp.deadline.trim().length < 4) {
    missingFields.push('Application deadline');
  }
  if (!opp.officialUrl || !opp.officialUrl.startsWith('http')) {
    missingFields.push('Official detail URL');
  }
  if (!opp.applicationUrl || !opp.applicationUrl.startsWith('http')) {
    missingFields.push('Application URL');
  }
  if (!Array.isArray(opp.eligibleStages) || opp.eligibleStages.length === 0) {
    missingFields.push('Eligible academic stages');
  }
  if (!opp.compensation || opp.compensation.trim().length < 2) {
    missingFields.push('Compensation / stipend details');
  }

  return {
    missingFields,
    hasBlockingIssues:
      (item.qualityReport?.blockingIssues?.length || 0) > 0 ||
      !item.validation?.schemaValid,
    hasDuplicateSignal:
      item.validation?.duplicateMatchType !== 'none' ||
      Boolean(item.validation?.matchedOpportunityId),
    hasMaterialChanges: Array.isArray(item.materialChanges) && item.materialChanges.length > 0,
  };
}

export function indexRawRecordsByIdentity(
  rawRecords: DurableRawRecordDocument[]
): Record<string, DurableRawRecordDocument> {
  const map: Record<string, DurableRawRecordDocument> = {};
  for (const rec of rawRecords) {
    if (rec.ingestionIdentityId) {
      map[rec.ingestionIdentityId] = rec;
    }
  }
  return map;
}

export function indexCheckpointsBySourceId(
  checkpoints: DurableIngestionCheckpoint[]
): Record<string, DurableIngestionCheckpoint> {
  const map: Record<string, DurableIngestionCheckpoint> = {};
  for (const cp of checkpoints) {
    if (cp.sourceId) {
      map[cp.sourceId] = cp;
    }
  }
  return map;
}
