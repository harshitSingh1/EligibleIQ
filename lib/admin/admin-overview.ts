/**
 * EligibleIQ Admin Dashboard Overview & Catalogue Health Engine (D06.01)
 *
 * Pure deterministic calculations strictly from authoritative server records.
 * Never fabricates statistics, synthetic defaults, or fallback counts.
 */

import {
  OPPORTUNITY_CATEGORIES,
  getOpportunityDeadlineEndMs,
  isOpportunityDeadlineExpired,
  type IssueReportRecord,
  type OpportunityCategory,
  type OpportunityRecord,
} from '@/lib/opportunities-data';
import {
  getCanonicalLifecycleStatus,
  hasAdminPermission,
  type AdminAuditEvent,
  type AdminPermission,
  type AdminRole,
  type OpportunityLifecycleStatus,
} from '@/lib/admin/admin-engine';
import {
  hasRecordedVerificationEvidence,
  isActionablePublicRecord,
  type LegacyReconciliationPlanSummary,
} from '@/lib/catalogue/records';
import type {
  OrganizationAccount,
  OrganizationCampaignRecord,
  OrganizationOpportunitySubmission,
  OrganizationVerificationStatus,
} from '@/lib/organizations/organization-engine';
import type {
  DurableIngestionRunRecord,
  DurableSourceDocument,
} from '@/lib/ingestion/durable-firestore-store';

export type AdminOverviewSectionId =
  | 'programs'
  | 'workers'
  | 'overview'
  | 'opportunities'
  | 'create_opportunity'
  | 'sources'
  | 'ingestion_monitoring'
  | 'moderation'
  | 'org_verification'
  | 'org_campaigns'
  | 'programs_exams'
  | 'categories'
  | 'analytics'
  | 'monetization'
  | 'users'
  | 'audit_log'
  | 'settings'
  | 'support';

export type AdminOverviewDomainStatus = 'available' | 'unavailable';

export interface AdminOverviewDomainState {
  status: AdminOverviewDomainStatus;
  message?: string;
}

export interface AdminOverviewDomains {
  catalogue: AdminOverviewDomainState;
  publicOpportunities?: AdminOverviewDomainState;
  reports: AdminOverviewDomainState;
  organizations: AdminOverviewDomainState;
  submissions: AdminOverviewDomainState;
  campaigns: AdminOverviewDomainState;
  sources: AdminOverviewDomainState;
  ingestion: AdminOverviewDomainState;
  auditLogs: AdminOverviewDomainState;
}

export interface AdminOverviewPayload {
  generatedAt: string;
  policyThresholds?: {
    closingSoonWindowDays: number;
    freshnessDueDays: number;
    staleThresholdDays: number;
    moderationSlaHours: number;
  };
  domains: AdminOverviewDomains;
  records: {
    opportunities: OpportunityRecord[];
    publicProjectionCount?: number | null;
    legacyReconciliationPlan?: LegacyReconciliationPlanSummary | null;
    reports: IssueReportRecord[];
    orgAccounts: OrganizationAccount[];
    orgSubmissions: OrganizationOpportunitySubmission[];
    orgCampaigns: OrganizationCampaignRecord[];
    durableSources: DurableSourceDocument[];
    durableRuns: DurableIngestionRunRecord[];
    durableStagingPendingCount: number;
    recentAuditLogs: AdminAuditEvent[];
  };
}

export type AdminPriorityActionId =
  | 'pending_opportunity_approvals'
  | 'requested_changes'
  | 'organization_verification'
  | 'campaign_approvals'
  | 'student_reports'
  | 'expiring_listings'
  | 'stale_sources'
  | 'ingestion_failures';

export type AdminPriorityUrgency =
  | 'critical'
  | 'attention'
  | 'routine'
  | 'clear'
  | 'unavailable';

export interface AdminPriorityNavigationTarget {
  section: AdminOverviewSectionId;
  cmsStatusFilter?: 'all' | OpportunityLifecycleStatus | 'needs_verification' | 'closing_soon';
  orgVerificationFilter?: OrganizationVerificationStatus | 'all';
}

export interface AdminPriorityPreviewItem {
  id: string;
  label: string;
  meta: string;
}

export interface AdminPriorityActionItem {
  id: AdminPriorityActionId;
  title: string;
  actionLabel: string;
  detail: string;
  count: number | null;
  availability: AdminOverviewDomainStatus;
  urgency: AdminPriorityUrgency;
  target: AdminPriorityNavigationTarget;
  requiredPermission: AdminPermission;
  canNavigate: boolean;
  previewItems: AdminPriorityPreviewItem[];
}

export interface CategoryCoverageItem {
  category: OpportunityCategory;
  total: number;
  published: number;
  actionable: number;
  sharePercent: number;
}

export type SourceGovernanceHealthState =
  | 'pending_permission_review'
  | 'approved_inactive'
  | 'active_awaiting_first_run'
  | 'active_healthy'
  | 'active_stale'
  | 'degraded'
  | 'failing'
  | 'disabled_or_rejected';

export interface CatalogueFreshnessBreakdown {
  checkedWithin7Days: number;
  checked8To30Days: number;
  staleOver30Days: number;
  neverChecked: number;
  metadataOnlyOrNeverExternallyVerified?: number;
  failedOrQuarantinedVerification?: number;
  freshnessPercent: number | null;
}

export interface CatalogueMetadataGapItem {
  key:
    | 'missing_official_url'
    | 'missing_summary'
    | 'missing_deadline'
    | 'missing_eligibility'
    | 'missing_verification_notes';
  label: string;
  count: number;
  targetFilter: 'all' | 'needs_verification';
}

export interface CatalogueVerificationBreakdown {
  verifiedCount: number;
  needsReviewCount: number;
  unverifiedCount: number;
  officialSourceCount: number;
  verifiedRatePercent: number | null;
}

export interface CatalogueHealthReport {
  availability: AdminOverviewDomainStatus;
  unavailableReason?: string;
  totalRecords: number;
  publishedCount: number;
  actionableVerifiedCount: number;
  pastDeadlinePublishedCount: number;
  expiredOrPastDeadlineCount: number;
  missingVerificationEvidenceCount: number;
  publicProjectionCount: number | null;
  publicProjectionAvailability: AdminOverviewDomainStatus;
  publicProjectionInconsistencyCount: number | null;
  pendingReviewCount: number;
  draftCount: number;
  expiredCount: number;
  archivedOrRejectedCount: number;
  closingWithin7DaysCount: number;
  coveredCategoriesCount: number;
  totalCategoriesCount: number;
  coverageByCategory: CategoryCoverageItem[];
  freshness: CatalogueFreshnessBreakdown;
  missingMetadata: {
    totalWithAnyGap: number;
    gaps: CatalogueMetadataGapItem[];
  };
  verification: CatalogueVerificationBreakdown;
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * ONE_DAY_MS;
const THIRTY_DAYS_MS = 30 * ONE_DAY_MS;

function parseIsoDateMs(value: string | null | undefined): number | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  return Number.isNaN(ms) ? null : ms;
}

function parseDeadlineEndOfDayIstMs(deadline: string | null | undefined): number | null {
  if (!deadline || typeof deadline !== 'string') return null;
  const trimmed = deadline.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const ms = Date.parse(`${trimmed}T23:59:59+05:30`);
    return Number.isNaN(ms) ? null : ms;
  }
  return parseIsoDateMs(trimmed);
}

function isValidHttpUrl(value: string | null | undefined): boolean {
  if (!value || typeof value !== 'string') return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function classifyDurableSourceGovernanceHealth(
  source: DurableSourceDocument,
  referenceTimeMs: number
): SourceGovernanceHealthState {
  if (source.lifecycleState === 'Disabled' || source.lifecycleState === 'Rejected') {
    return 'disabled_or_rejected';
  }
  if (
    source.lifecycleState === 'Draft' ||
    source.lifecycleState === 'Pending Verification' ||
    source.verificationStatus !== 'verified'
  ) {
    return 'pending_permission_review';
  }
  if (source.lifecycleState === 'Paused' || source.connectorConfig?.isEnabled === false) {
    return 'approved_inactive';
  }
  const failures = Number(source.consecutiveFailures) || 0;
  if (source.healthStatus === 'failing' || failures >= 3) {
    return 'failing';
  }
  if (source.lifecycleState === 'Degraded' || source.healthStatus === 'degraded' || failures > 0) {
    return 'degraded';
  }
  const lastReference = parseIsoDateMs(source.lastSuccessAt || source.lastSyncAt);
  if (lastReference === null) {
    return 'active_awaiting_first_run';
  }
  if (source.freshnessStatus === 'stale' || source.freshnessStatus === 'expired_check') {
    return 'active_stale';
  }
  const pollingMs = Math.max(60, Number(source.pollingIntervalMinutes) || 1440) * 60 * 1000;
  if (referenceTimeMs - lastReference > pollingMs * 2) {
    return 'active_stale';
  }
  return 'active_healthy';
}

export function isDurableSourceStale(
  source: DurableSourceDocument,
  referenceTimeMs: number
): boolean {
  const state = classifyDurableSourceGovernanceHealth(source, referenceTimeMs);
  return state === 'active_stale' || state === 'degraded';
}

export function isDurableSourceFailing(source: DurableSourceDocument): boolean {
  if (
    source.lifecycleState === 'Disabled' ||
    source.lifecycleState === 'Rejected' ||
    source.lifecycleState === 'Draft' ||
    source.lifecycleState === 'Pending Verification'
  ) {
    return false;
  }
  return source.healthStatus === 'failing' || (Number(source.consecutiveFailures) || 0) > 0;
}

export function buildAdminPriorityQueue(params: {
  payload: AdminOverviewPayload;
  actorRole: AdminRole;
  visibleSectionIds: readonly AdminOverviewSectionId[];
  referenceTimeMs?: number;
}): AdminPriorityActionItem[] {
  const { payload, actorRole, visibleSectionIds } = params;
  const referenceTimeMs = params.referenceTimeMs ?? Date.now();
  const closingSoonDays = Math.min(
    30,
    Math.max(1, payload.policyThresholds?.closingSoonWindowDays ?? 7)
  );
  const closingSoonMs = closingSoonDays * ONE_DAY_MS;
  const visibleSet = new Set(visibleSectionIds);
  const { domains, records } = payload;

  const canAccess = (
    section: AdminOverviewSectionId,
    permission: AdminPermission
  ): boolean => visibleSet.has(section) && hasAdminPermission(actorRole, permission);

  const realOpportunities = records.opportunities.filter((o) => !o.isDemoData);

  // 1. Pending opportunity approvals (canonical pending_review + pending durable ingestion staging items)
  const pendingOpps = realOpportunities.filter(
    (o) => getCanonicalLifecycleStatus(o) === 'pending_review'
  );
  const stagingPending =
    domains.ingestion.status === 'available' ? records.durableStagingPendingCount : 0;
  const pendingApprovalsAvailable = domains.catalogue.status === 'available';
  const pendingApprovalsCount = pendingApprovalsAvailable
    ? pendingOpps.length + stagingPending
    : null;

  // 2. Requested changes (organization opportunity submissions needing revisions + org verifications needing info)
  const needsChangesSubs = records.orgSubmissions.filter(
    (s) => s.workflowState === 'needs_changes'
  );
  const needsMoreInfoOrgs = records.orgAccounts.filter(
    (o) => o.verificationStatus === 'Needs More Information'
  );
  const requestedChangesAvailable =
    domains.submissions.status === 'available' || domains.organizations.status === 'available';
  const requestedChangesCount = requestedChangesAvailable
    ? (domains.submissions.status === 'available' ? needsChangesSubs.length : 0) +
      (domains.organizations.status === 'available' ? needsMoreInfoOrgs.length : 0)
    : null;

  // 3. Organization verification
  const pendingOrgs = records.orgAccounts.filter(
    (o) =>
      o.verificationStatus === 'Pending Verification' ||
      o.verificationStatus === 'Under Review'
  );
  const orgVerificationAvailable = domains.organizations.status === 'available';
  const orgVerificationCount = orgVerificationAvailable ? pendingOrgs.length : null;

  // 4. Campaign approvals
  const pendingCampaigns = records.orgCampaigns.filter(
    (c) => c.status === 'Pending Review'
  );
  const campaignsAvailable = domains.campaigns.status === 'available';
  const campaignsCount = campaignsAvailable ? pendingCampaigns.length : null;

  // 5. Student reports
  const openReports = records.reports.filter((r) => r.status === 'open');
  const reportsAvailable = domains.reports.status === 'available';
  const reportsCount = reportsAvailable ? openReports.length : null;

  // 6. Expiring listings (published listings closing within configured window)
  const expiringPublished = realOpportunities
    .filter((o) => {
      if (getCanonicalLifecycleStatus(o) !== 'published') return false;
      const dlMs = parseDeadlineEndOfDayIstMs(o.deadline);
      if (dlMs === null) return false;
      const diff = dlMs - referenceTimeMs;
      return diff >= 0 && diff <= closingSoonMs;
    })
    .sort((a, b) => {
      const aMs = parseDeadlineEndOfDayIstMs(a.deadline) ?? Number.MAX_SAFE_INTEGER;
      const bMs = parseDeadlineEndOfDayIstMs(b.deadline) ?? Number.MAX_SAFE_INTEGER;
      return aMs - bMs;
    });
  const expiredPublished = realOpportunities.filter((o) => {
    const lc = getCanonicalLifecycleStatus(o);
    if (lc === 'expired') return true;
    if (lc !== 'published') return false;
    const dlMs = parseDeadlineEndOfDayIstMs(o.deadline);
    return dlMs !== null && dlMs < referenceTimeMs;
  });
  const expiringAvailable = domains.catalogue.status === 'available';
  const expiringCount = expiringAvailable ? expiringPublished.length : null;

  // 7. Stale active sources (never treat pending_permission_review or approved_inactive sources as stale)
  const sourceStates = records.durableSources.map((src) => ({
    source: src,
    state: classifyDurableSourceGovernanceHealth(src, referenceTimeMs),
  }));
  const staleSources = sourceStates
    .filter((entry) => entry.state === 'active_stale' || entry.state === 'degraded')
    .map((entry) => entry.source);
  const pendingReviewSourcesCount = sourceStates.filter(
    (entry) => entry.state === 'pending_permission_review'
  ).length;
  const approvedInactiveSourcesCount = sourceStates.filter(
    (entry) => entry.state === 'approved_inactive'
  ).length;
  const awaitingFirstRunSourcesCount = sourceStates.filter(
    (entry) => entry.state === 'active_awaiting_first_run'
  ).length;
  const activeOperationalSourcesCount = sourceStates.filter(
    (entry) =>
      entry.state === 'active_healthy' ||
      entry.state === 'active_stale' ||
      entry.state === 'active_awaiting_first_run' ||
      entry.state === 'degraded' ||
      entry.state === 'failing'
  ).length;
  const sourcesAvailable = domains.sources.status === 'available';
  const staleSourcesCount = sourcesAvailable ? staleSources.length : null;

  // 8. Ingestion failures (failing sources + recent failed ingestion runs; distinguish 0 runs clearly)
  const failingSources = records.durableSources.filter((src) =>
    isDurableSourceFailing(src)
  );
  const totalIngestionRunsCount = records.durableRuns.length;
  const recentFailedRuns = records.durableRuns.filter((run) => {
    if ((Number(run.sourcesFailed) || 0) <= 0) return false;
    const completedMs = parseIsoDateMs(run.completedAt || run.startedAt);
    if (completedMs === null) return true;
    return referenceTimeMs - completedMs <= SEVEN_DAYS_MS;
  });
  const ingestionAvailable =
    domains.ingestion.status === 'available' || domains.sources.status === 'available';
  const ingestionFailuresCount = ingestionAvailable
    ? (domains.sources.status === 'available' ? failingSources.length : 0) +
      (domains.ingestion.status === 'available' ? recentFailedRuns.length : 0)
    : null;

  const items: AdminPriorityActionItem[] = [
    {
      id: 'pending_opportunity_approvals',
      title: 'Pending opportunity approvals',
      actionLabel: 'Open moderation',
      detail: !pendingApprovalsAvailable
        ? domains.catalogue.message || 'Catalogue queue is temporarily unavailable.'
        : pendingApprovalsCount === 0
          ? 'No opportunities or staged records awaiting review.'
          : stagingPending > 0
            ? `${pendingOpps.length} catalogue listings and ${stagingPending} staged ingestion items waiting for review.`
            : `${pendingOpps.length} submitted ${pendingOpps.length === 1 ? 'listing requires' : 'listings require'} checklist review before publication.`,
      count: pendingApprovalsCount,
      availability: pendingApprovalsAvailable ? 'available' : 'unavailable',
      urgency: !pendingApprovalsAvailable
        ? 'unavailable'
        : pendingApprovalsCount! > 0
          ? 'critical'
          : 'clear',
      target: { section: 'moderation' },
      requiredPermission: 'view_admin_dashboard',
      canNavigate: canAccess('moderation', 'view_admin_dashboard'),
      previewItems: pendingOpps.slice(0, 2).map((opp) => ({
        id: opp.id,
        label: opp.title,
        meta: `${opp.organization} (${opp.category})`,
      })),
    },
    {
      id: 'requested_changes',
      title: 'Requested changes',
      actionLabel: 'Inspect revisions',
      detail: !requestedChangesAvailable
        ? 'Submission revision queue is temporarily unavailable.'
        : requestedChangesCount === 0
          ? 'No partner submissions or profiles are waiting on requested revisions.'
          : `${needsChangesSubs.length} opportunity ${needsChangesSubs.length === 1 ? 'submission' : 'submissions'} and ${needsMoreInfoOrgs.length} organization ${needsMoreInfoOrgs.length === 1 ? 'request' : 'requests'} awaiting updates.`,
      count: requestedChangesCount,
      availability: requestedChangesAvailable ? 'available' : 'unavailable',
      urgency: !requestedChangesAvailable
        ? 'unavailable'
        : requestedChangesCount! > 0
          ? 'attention'
          : 'clear',
      target: {
        section: 'org_verification',
        orgVerificationFilter:
          needsMoreInfoOrgs.length > 0 ? 'Needs More Information' : 'all',
      },
      requiredPermission: 'view_admin_dashboard',
      canNavigate: canAccess('org_verification', 'view_admin_dashboard'),
      previewItems: [
        ...needsChangesSubs.slice(0, 2).map((sub) => ({
          id: sub.id,
          label: sub.title,
          meta: sub.organizationChangeResponse
            ? 'Partner responded with updates'
            : 'Awaiting organization edits',
        })),
        ...needsMoreInfoOrgs.slice(0, Math.max(0, 2 - needsChangesSubs.length)).map((org) => ({
          id: org.id,
          label: org.displayName,
          meta: 'Verification clarification requested',
        })),
      ],
    },
    {
      id: 'organization_verification',
      title: 'Organization verification',
      actionLabel: 'Review organizations',
      detail: !orgVerificationAvailable
        ? domains.organizations.message || 'Organization directory is temporarily unavailable.'
        : orgVerificationCount === 0
          ? 'No organizations are waiting for initial verification review.'
          : `${orgVerificationCount} ${orgVerificationCount === 1 ? 'organization requires' : 'organizations require'} identity and domain verification.`,
      count: orgVerificationCount,
      availability: orgVerificationAvailable ? 'available' : 'unavailable',
      urgency: !orgVerificationAvailable
        ? 'unavailable'
        : orgVerificationCount! > 0
          ? 'critical'
          : 'clear',
      target: {
        section: 'org_verification',
        orgVerificationFilter: 'Pending Verification',
      },
      requiredPermission: 'view_admin_dashboard',
      canNavigate: canAccess('org_verification', 'view_admin_dashboard'),
      previewItems: pendingOrgs.slice(0, 2).map((org) => ({
        id: org.id,
        label: org.displayName,
        meta: `${org.organizationType} (${org.verificationStatus})`,
      })),
    },
    {
      id: 'campaign_approvals',
      title: 'Campaign approvals',
      actionLabel: 'Review campaigns',
      detail: !campaignsAvailable
        ? domains.campaigns.message || 'Campaign queue is temporarily unavailable.'
        : campaignsCount === 0
          ? 'No campaigns or recurring programs are pending approval.'
          : `${campaignsCount} partner ${campaignsCount === 1 ? 'campaign awaits' : 'campaigns await'} moderation before public listing.`,
      count: campaignsCount,
      availability: campaignsAvailable ? 'available' : 'unavailable',
      urgency: !campaignsAvailable
        ? 'unavailable'
        : campaignsCount! > 0
          ? 'attention'
          : 'clear',
      target: { section: 'org_campaigns' },
      requiredPermission: 'view_admin_dashboard',
      canNavigate: canAccess('org_campaigns', 'view_admin_dashboard'),
      previewItems: pendingCampaigns.slice(0, 2).map((camp) => ({
        id: camp.id,
        label: camp.title,
        meta: `${camp.campaignType} (${camp.startDate || 'Dates pending'})`,
      })),
    },
    {
      id: 'student_reports',
      title: 'Student reports',
      actionLabel: 'Resolve reports',
      detail: !reportsAvailable
        ? domains.reports.message || 'Student issue reports are temporarily unavailable.'
        : reportsCount === 0
          ? 'No open broken-link, deadline, or eligibility flags from students.'
          : `${reportsCount} open student ${reportsCount === 1 ? 'report needs' : 'reports need'} investigation and resolution.`,
      count: reportsCount,
      availability: reportsAvailable ? 'available' : 'unavailable',
      urgency: !reportsAvailable
        ? 'unavailable'
        : reportsCount! > 0
          ? 'critical'
          : 'clear',
      target: { section: 'moderation' },
      requiredPermission: 'view_admin_dashboard',
      canNavigate: canAccess('moderation', 'view_admin_dashboard'),
      previewItems: openReports.slice(0, 2).map((rep) => ({
        id: rep.id,
        label: rep.opportunityTitle || 'Reported listing',
        meta: rep.reason,
      })),
    },
    {
      id: 'expiring_listings',
      title: 'Expiring listings',
      actionLabel: 'View closing soon',
      detail: !expiringAvailable
        ? domains.catalogue.message || 'Catalogue deadlines are temporarily unavailable.'
        : expiringCount === 0 && expiredPublished.length === 0
          ? `No published listings close within the next ${closingSoonDays} days.`
          : expiredPublished.length > 0
            ? `${expiringCount} closing within ${closingSoonDays} days and ${expiredPublished.length} already past deadline.`
            : `${expiringCount} live ${expiringCount === 1 ? 'listing closes' : 'listings close'} within ${closingSoonDays} days and may need extension checks.`,
      count: expiringCount,
      availability: expiringAvailable ? 'available' : 'unavailable',
      urgency: !expiringAvailable
        ? 'unavailable'
        : expiringCount! > 0 || expiredPublished.length > 0
          ? 'routine'
          : 'clear',
      target: {
        section: 'opportunities',
        cmsStatusFilter: 'closing_soon',
      },
      requiredPermission: 'view_opportunities_cms',
      canNavigate: canAccess('opportunities', 'view_opportunities_cms'),
      previewItems: expiringPublished.slice(0, 2).map((opp) => ({
        id: opp.id,
        label: opp.title,
        meta: `Closes ${opp.deadline}`,
      })),
    },
    {
      id: 'stale_sources',
      title: 'Stale active sources',
      actionLabel: 'Inspect sources',
      detail: !sourcesAvailable
        ? domains.sources.message || 'Durable source registry is temporarily unavailable.'
        : records.durableSources.length === 0
          ? 'No durable ingestion sources are registered in Firestore yet.'
          : activeOperationalSourcesCount === 0
            ? `0 active automated sources (${pendingReviewSourcesCount} pending permission review${approvedInactiveSourcesCount > 0 ? `, ${approvedInactiveSourcesCount} approved inactive` : ''}). Unactivated sources are not counted as stale.`
            : staleSourcesCount === 0
              ? `All ${activeOperationalSourcesCount} active source${activeOperationalSourcesCount === 1 ? '' : 's'} are within freshness bounds${awaitingFirstRunSourcesCount > 0 ? ` (${awaitingFirstRunSourcesCount} awaiting first run)` : ''}.`
              : `${staleSourcesCount} of ${activeOperationalSourcesCount} active source${activeOperationalSourcesCount === 1 ? '' : 's'} are stale or degraded (${pendingReviewSourcesCount} pending permission review).`,
      count: staleSourcesCount,
      availability: sourcesAvailable ? 'available' : 'unavailable',
      urgency: !sourcesAvailable
        ? 'unavailable'
        : staleSourcesCount! > 0
          ? 'attention'
          : 'clear',
      target: { section: 'sources' },
      requiredPermission: 'view_admin_dashboard',
      canNavigate: canAccess('sources', 'view_admin_dashboard'),
      previewItems: staleSources.slice(0, 2).map((src) => ({
        id: src.id,
        label: src.name,
        meta: `Freshness: ${src.freshnessStatus.replace(/_/g, ' ')}`,
      })),
    },
    {
      id: 'ingestion_failures',
      title: 'Ingestion runs & failures',
      actionLabel: 'Inspect runs',
      detail: !ingestionAvailable
        ? domains.ingestion.message || 'Ingestion telemetry is temporarily unavailable.'
        : ingestionFailuresCount! > 0
          ? `${failingSources.length} failing ${failingSources.length === 1 ? 'source' : 'sources'} and ${recentFailedRuns.length} recent ${recentFailedRuns.length === 1 ? 'run' : 'runs'} with source errors.`
          : totalIngestionRunsCount === 0
            ? 'No ingestion runs yet. Approve and activate official sources to execute the first bounded ingestion run.'
            : `${totalIngestionRunsCount} ingestion ${totalIngestionRunsCount === 1 ? 'run' : 'runs'} recorded with 0 source failures in the last 7 days.`,
      count: ingestionFailuresCount,
      availability: ingestionAvailable ? 'available' : 'unavailable',
      urgency: !ingestionAvailable
        ? 'unavailable'
        : ingestionFailuresCount! > 0
          ? 'critical'
          : totalIngestionRunsCount === 0
            ? 'routine'
            : 'clear',
      target: {
        section: canAccess('ingestion_monitoring', 'view_admin_dashboard')
          ? 'ingestion_monitoring'
          : 'sources',
      },
      requiredPermission: 'view_admin_dashboard',
      canNavigate:
        canAccess('ingestion_monitoring', 'view_admin_dashboard') ||
        canAccess('sources', 'view_admin_dashboard'),
      previewItems: [
        ...failingSources.slice(0, 2).map((src) => ({
          id: src.id,
          label: src.name,
          meta:
            src.lastErrorSummary ||
            `${src.consecutiveFailures} consecutive failure${src.consecutiveFailures === 1 ? '' : 's'}`,
        })),
        ...recentFailedRuns
          .slice(0, Math.max(0, 2 - failingSources.length))
          .map((run) => ({
            id: run.id,
            label: `Batch run ${run.id.slice(0, 12)}`,
            meta: `${run.sourcesFailed} failed out of ${run.sourcesEvaluated} sources`,
          })),
      ],
    },
  ];

  return items;
}

export function computeAuthoritativeCatalogueHealth(params: {
  opportunities: OpportunityRecord[];
  availability: AdminOverviewDomainStatus;
  unavailableReason?: string;
  referenceTimeMs?: number;
  closingSoonWindowDays?: number;
  staleThresholdDays?: number;
  publicProjectionCount?: number | null;
  publicProjectionAvailability?: AdminOverviewDomainStatus;
  publicProjectionInconsistencyCount?: number | null;
}): CatalogueHealthReport {
  const { opportunities, availability, unavailableReason } = params;
  const referenceTimeMs = params.referenceTimeMs ?? Date.now();
  const referenceDate = new Date(referenceTimeMs);
  const closingSoonMs =
    Math.min(30, Math.max(1, params.closingSoonWindowDays ?? 7)) * ONE_DAY_MS;
  const staleWindowMs =
    Math.min(90, Math.max(15, params.staleThresholdDays ?? 30)) * ONE_DAY_MS;
  const publicProjectionAvailability: AdminOverviewDomainStatus =
    params.publicProjectionAvailability ??
    (typeof params.publicProjectionCount === 'number' ? 'available' : 'unavailable');
  const publicProjectionCount =
    publicProjectionAvailability === 'available' &&
    typeof params.publicProjectionCount === 'number'
      ? params.publicProjectionCount
      : null;

  if (availability === 'unavailable') {
    return {
      availability: 'unavailable',
      unavailableReason:
        unavailableReason || 'Authoritative catalogue data is temporarily unavailable.',
      totalRecords: 0,
      publishedCount: 0,
      actionableVerifiedCount: 0,
      pastDeadlinePublishedCount: 0,
      expiredOrPastDeadlineCount: 0,
      missingVerificationEvidenceCount: 0,
      publicProjectionCount,
      publicProjectionAvailability,
      publicProjectionInconsistencyCount: null,
      pendingReviewCount: 0,
      draftCount: 0,
      expiredCount: 0,
      archivedOrRejectedCount: 0,
      closingWithin7DaysCount: 0,
      coveredCategoriesCount: 0,
      totalCategoriesCount: OPPORTUNITY_CATEGORIES.length,
      coverageByCategory: [],
      freshness: {
        checkedWithin7Days: 0,
        checked8To30Days: 0,
        staleOver30Days: 0,
        neverChecked: 0,
        metadataOnlyOrNeverExternallyVerified: 0,
        failedOrQuarantinedVerification: 0,
        freshnessPercent: null,
      },
      missingMetadata: {
        totalWithAnyGap: 0,
        gaps: [],
      },
      verification: {
        verifiedCount: 0,
        needsReviewCount: 0,
        unverifiedCount: 0,
        officialSourceCount: 0,
        verifiedRatePercent: null,
      },
    };
  }

  const realOpps = opportunities.filter((o) => !o.isDemoData);
  const totalRecords = realOpps.length;

  let publishedCount = 0;
  let actionableVerifiedCount = 0;
  let pastDeadlinePublishedCount = 0;
  let missingVerificationEvidenceCount = 0;
  let pendingReviewCount = 0;
  let draftCount = 0;
  let expiredCount = 0;
  let archivedOrRejectedCount = 0;
  let closingWithin7DaysCount = 0;

  let checkedWithin7Days = 0;
  let checked8To30Days = 0;
  let staleOver30Days = 0;
  let neverChecked = 0;
  let metadataOnlyOrNeverExternallyVerified = 0;
  let failedOrQuarantinedVerification = 0;

  let missingOfficialUrl = 0;
  let missingSummary = 0;
  let missingDeadline = 0;
  let missingEligibility = 0;
  let missingVerificationNotes = 0;
  let totalWithAnyGap = 0;

  let verifiedCount = 0;
  let needsReviewCount = 0;
  let unverifiedCount = 0;
  let officialSourceCount = 0;

  const categoryTotals = new Map<
    OpportunityCategory,
    { total: number; published: number; actionable: number }
  >();

  for (const opp of realOpps) {
    const lifecycle = getCanonicalLifecycleStatus(opp);
    const hasEvidence = hasRecordedVerificationEvidence(opp);
    const isPastDeadline = isOpportunityDeadlineExpired(opp, referenceDate);
    const isActionable = isActionablePublicRecord(opp, referenceDate);

    if (lifecycle === 'published') publishedCount += 1;
    else if (lifecycle === 'pending_review') pendingReviewCount += 1;
    else if (lifecycle === 'draft' || lifecycle === 'approved') draftCount += 1;
    else if (lifecycle === 'expired') expiredCount += 1;
    else archivedOrRejectedCount += 1;

    if (isActionable) {
      actionableVerifiedCount += 1;
    }
    if (lifecycle === 'published' && isPastDeadline) {
      pastDeadlinePublishedCount += 1;
    }
    if (!hasEvidence) {
      missingVerificationEvidenceCount += 1;
    }

    if (isActionable) {
      const dlMs = getOpportunityDeadlineEndMs(opp.deadline);
      if (dlMs !== null) {
        const diff = dlMs - referenceTimeMs;
        if (diff >= 0 && diff <= closingSoonMs) {
          closingWithin7DaysCount += 1;
        }
      }
    }

    const catEntry = categoryTotals.get(opp.category) || {
      total: 0,
      published: 0,
      actionable: 0,
    };
    catEntry.total += 1;
    if (lifecycle === 'published') catEntry.published += 1;
    if (isActionable) catEntry.actionable += 1;
    categoryTotals.set(opp.category, catEntry);

    // Truthful external verification freshness: only credit verified, non-quarantined
    // records with an explicit `lastVerifiedAt` timestamp (never conflate metadata-only
    // `lastChecked` edits or quarantined/failed verification attempts with fresh checks).
    const isQuarantinedOrFailedVerification =
      opp.quarantinedForReview === true ||
      opp.verificationStatus === 'needs_review' ||
      opp.verificationStatus === 'rejected';
    const lastVerifiedMs = parseIsoDateMs(opp.lastVerifiedAt);

    if (isQuarantinedOrFailedVerification) {
      failedOrQuarantinedVerification += 1;
      neverChecked += 1;
    } else if (!hasEvidence || lastVerifiedMs === null) {
      metadataOnlyOrNeverExternallyVerified += 1;
      neverChecked += 1;
    } else {
      const ageMs = Math.max(0, referenceTimeMs - lastVerifiedMs);
      if (ageMs <= SEVEN_DAYS_MS) checkedWithin7Days += 1;
      else if (ageMs <= staleWindowMs) checked8To30Days += 1;
      else staleOver30Days += 1;
    }

    const hasOfficialUrl = isValidHttpUrl(opp.officialUrl);
    const hasSummary = typeof opp.summary === 'string' && opp.summary.trim().length >= 20;
    const hasDeadline =
      typeof opp.deadline === 'string' && opp.deadline.trim().length >= 4;
    const hasEligibility =
      Array.isArray(opp.eligibleStages) &&
      opp.eligibleStages.length > 0 &&
      ((Array.isArray(opp.eligibleDegrees) && opp.eligibleDegrees.length > 0) ||
        (Array.isArray(opp.eligibleBatches) && opp.eligibleBatches.length > 0));

    let hasGap = false;
    if (!hasOfficialUrl) {
      missingOfficialUrl += 1;
      hasGap = true;
    }
    if (!hasSummary) {
      missingSummary += 1;
      hasGap = true;
    }
    if (!hasDeadline) {
      missingDeadline += 1;
      hasGap = true;
    }
    if (!hasEligibility) {
      missingEligibility += 1;
      hasGap = true;
    }
    if (!hasEvidence && (lifecycle === 'published' || lifecycle === 'pending_review')) {
      missingVerificationNotes += 1;
      hasGap = true;
    }
    if (hasGap) totalWithAnyGap += 1;

    if (hasEvidence) {
      verifiedCount += 1;
    } else if (opp.verificationStatus === 'needs_review' || opp.quarantinedForReview) {
      needsReviewCount += 1;
    } else {
      unverifiedCount += 1;
    }

    if (
      opp.sourceType === 'Official source' ||
      opp.sourceType === 'Authorized partner source'
    ) {
      officialSourceCount += 1;
    }
  }

  const coverageByCategory: CategoryCoverageItem[] = Array.from(categoryTotals.entries())
    .map(([category, counts]) => ({
      category,
      total: counts.total,
      published: counts.published,
      actionable: counts.actionable,
      sharePercent: totalRecords > 0 ? Math.round((counts.total / totalRecords) * 100) : 0,
    }))
    .sort((a, b) => b.actionable - a.actionable || b.published - a.published || b.total - a.total);

  const coveredCategoriesCount = coverageByCategory.filter((c) => c.actionable > 0).length;

  const freshCount = checkedWithin7Days + checked8To30Days;
  const freshnessPercent =
    totalRecords > 0 ? Math.round((freshCount / totalRecords) * 100) : null;
  const verifiedRatePercent =
    totalRecords > 0 ? Math.round((verifiedCount / totalRecords) * 100) : null;

  const expiredOrPastDeadlineCount = expiredCount + pastDeadlinePublishedCount;
  const publicProjectionInconsistencyCount =
    publicProjectionAvailability === 'available' && publicProjectionCount !== null
      ? typeof params.publicProjectionInconsistencyCount === 'number'
        ? params.publicProjectionInconsistencyCount
        : Math.abs(publicProjectionCount - actionableVerifiedCount)
      : null;

  const gaps: CatalogueMetadataGapItem[] = [
    {
      key: 'missing_official_url',
      label: 'Missing or invalid official URL',
      count: missingOfficialUrl,
      targetFilter: 'needs_verification',
    },
    {
      key: 'missing_deadline',
      label: 'Missing deadline date',
      count: missingDeadline,
      targetFilter: 'all',
    },
    {
      key: 'missing_eligibility',
      label: 'Incomplete eligibility criteria',
      count: missingEligibility,
      targetFilter: 'all',
    },
    {
      key: 'missing_summary',
      label: 'Short or missing summary',
      count: missingSummary,
      targetFilter: 'all',
    },
    {
      key: 'missing_verification_notes',
      label: 'Missing recorded verification evidence',
      count: missingVerificationNotes,
      targetFilter: 'needs_verification',
    },
  ];

  return {
    availability: 'available',
    totalRecords,
    publishedCount,
    actionableVerifiedCount,
    pastDeadlinePublishedCount,
    expiredOrPastDeadlineCount,
    missingVerificationEvidenceCount,
    publicProjectionCount,
    publicProjectionAvailability,
    publicProjectionInconsistencyCount,
    pendingReviewCount,
    draftCount,
    expiredCount,
    archivedOrRejectedCount,
    closingWithin7DaysCount,
    coveredCategoriesCount,
    totalCategoriesCount: OPPORTUNITY_CATEGORIES.length,
    coverageByCategory,
    freshness: {
      checkedWithin7Days,
      checked8To30Days,
      staleOver30Days,
      neverChecked,
      metadataOnlyOrNeverExternallyVerified,
      failedOrQuarantinedVerification,
      freshnessPercent,
    },
    missingMetadata: {
      totalWithAnyGap,
      gaps,
    },
    verification: {
      verifiedCount,
      needsReviewCount,
      unverifiedCount,
      officialSourceCount,
      verifiedRatePercent,
    },
  };
}
