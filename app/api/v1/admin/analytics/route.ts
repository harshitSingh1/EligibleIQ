import { NextRequest } from 'next/server';
import {
  getCanonicalLifecycleStatus,
  hasAdminPermission,
} from '@/lib/admin/admin-engine';
import {
  classifyDurableSourceGovernanceHealth,
  computeAuthoritativeCatalogueHealth,
  isDurableSourceFailing,
  isDurableSourceStale,
} from '@/lib/admin/admin-overview';
import {
  generateRequestId,
  getFirebaseAdminFirestore,
  jsonError,
  jsonSuccess,
  requireServerAdminPermission,
} from '@/lib/backend';
import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import { loadAdminOpportunityCatalogue } from '@/lib/catalogue/server';
import {
  listIngestionRunsFromFirestore,
  listSourcesFromFirestore,
  listStagingItemsFromFirestore,
  type DurableIngestionRunRecord,
  type DurableSourceDocument,
  type DurableIngestionStagingItem,
} from '@/lib/ingestion/durable-firestore-store';
import {
  listDurableWorkerCheckpointsFromFirestore,
  listDurableWorkerDeadLettersFromFirestore,
  listDurableWorkerRunsFromFirestore,
} from '@/lib/backend/workers/durable-worker-engine';
import {
  analyzeCatalogueCoverage,
  buildCoverageExpansionRoadmap,
  buildSourceOnboardingCandidates,
  DATA_ARCHITECTURE_LAYERS,
  type CatalogueCoverageAuditReport,
  type CoverageRoadmapTrack,
  type DataLayerClassificationItem,
  type SourceOnboardingAnalysis,
} from '@/lib/catalogue/coverage-audit';
import {
  OPPORTUNITY_CATEGORIES,
  type IssueReportRecord,
  type OpportunityCategory,
  type OpportunityRecord,
} from '@/lib/opportunities-data';
import type { OrganizationOpportunitySubmission } from '@/lib/organizations/organization-engine';
import type { AnalyticsEventRecord } from '@/lib/analytics/analytics-engine';
import type { ApplicationFeedbackAnalytics } from '@/lib/admin/application-feedback-analytics';
import { loadApplicationFeedbackAnalytics } from '@/lib/backend/analytics/application-feedback-service';

export type AnalyticsTimeWindow = '7d' | '30d' | '90d' | 'all';

export type SectionAvailability = 'available' | 'partial' | 'empty' | 'unavailable';

export interface BoundedDatasetDisclosure {
  datasetKey: string;
  label: string;
  recordsScanned: number;
  scanCap: number;
  possiblyTruncated: boolean;
  availability: SectionAvailability;
  note: string;
}

export interface DimensionCoverageItem {
  label: string;
  count: number;
  publishedCount: number;
  sharePercent: number | null;
}

export interface MetricDefinitionNote {
  metric: string;
  definition: string;
  denominator: string;
}

export interface CatalogueIntelligencePayload {
  availability: SectionAvailability;
  unavailableReason: string | null;
  summary: {
    totalRecords: number | null;
    publishedCount: number | null;
    officiallyVerifiedCount: number | null;
    verifiedThirdPartyCount: number | null;
    officiallyVerifiedShareOfPublishedPercent: number | null;
    expiredCount: number | null;
    staleOver30DaysCount: number | null;
    neverCheckedCount: number | null;
    missingMetadataCount: number | null;
    closingWithin7DaysCount: number | null;
  };
  coverageByCategory: Array<{
    category: OpportunityCategory;
    total: number;
    published: number;
    sharePercent: number | null;
  }>;
  missingCategories: OpportunityCategory[];
  coverageByDegree: DimensionCoverageItem[];
  coverageByStage: DimensionCoverageItem[];
  coverageByQualification: DimensionCoverageItem[];
  deadlineCoverage: {
    officiallyAnnounced: number;
    rolling: number;
    historicallyEstimated: number;
    extended: number;
    closedOrPast: number;
    missingDeadline: number;
  } | null;
  verificationFreshness: {
    checkedWithin7Days: number;
    checked8To30Days: number;
    staleOver30Days: number;
    neverChecked: number;
    metadataOnlyOrNeverExternallyVerified?: number;
    failedOrQuarantinedVerification?: number;
    freshnessPercent: number | null;
  } | null;
  missingMetadataGaps: Array<{
    key: string;
    label: string;
    count: number;
  }>;
  sourceCoverage: Array<{
    sourceType: string;
    count: number;
    publishedCount: number;
  }>;
  duplicateDetection: {
    ingestionDuplicatesFlagged: number | null;
    stagingDuplicateCandidates: number | null;
    openDuplicateReports: number | null;
  };
  moderation: {
    pendingCatalogueListings: number | null;
    pendingOrgSubmissions: number | null;
    pendingIngestionStaging: number | null;
    openStudentReports: number | null;
    medianTurnaroundHours: number | null;
    averageTurnaroundHours: number | null;
    turnaroundSampleSize: number;
    turnaroundNote: string;
  };
  metricDefinitions: MetricDefinitionNote[];
  coverageAudit: CatalogueCoverageAuditReport | null;
  sourceOnboarding: SourceOnboardingAnalysis;
  expansionRoadmap: CoverageRoadmapTrack[];
  architectureClassification: readonly DataLayerClassificationItem[];
}

export interface CohortBucketItem {
  label: string;
  count: number;
}

export interface StudentDiscoveryPayload {
  availability: SectionAvailability;
  unavailableReason: string | null;
  kAnonymityThreshold: number;
  eventsAnalyzedCount: number;
  eventsWindowCap: number;
  possiblyTruncated: boolean;
  periodStartIso: string;
  periodEndIso: string;
  funnel: {
    opportunityViews: number | null;
    opportunitySaves: number | null;
    externalApplyLinkClicks: number | null;
    applicationStarts: number | null;
    recordedOutcomeEvents: number | null;
    recordedConfirmedSubmissions: number | null;
    viewToSaveRatePercent: number | null;
    saveToExternalClickRatePercent: number | null;
  };
  recordedOutcomesByStage: CohortBucketItem[];
  searchAndGaps: {
    totalSearches: number | null;
    zeroResultSearches: number | null;
    zeroResultRatePercent: number | null;
    eligibilityEvaluations: number | null;
    ineligibleEvaluations: number | null;
    ineligibleRatePercent: number | null;
    missingOpportunityCategories: OpportunityCategory[];
    underrepresentedStages: string[];
  };
  discoveryDelay: {
    medianHours: number | null;
    averageHours: number | null;
    sampleSize: number;
    note: string;
  };
  cohorts: {
    popularCategories: CohortBucketItem[];
    popularWorkModes: CohortBucketItem[];
    popularLocations: CohortBucketItem[];
    zeroResultCategories: CohortBucketItem[];
    suppressedCategoryCohorts: number;
    suppressedWorkModeCohorts: number;
    suppressedLocationCohorts: number;
  };
  privacyNotice: string;
}

export interface OperationalHealthPayload {
  availability: SectionAvailability;
  unavailableReason: string | null;
  healthVerdict: 'attention_required' | 'nominal' | 'unconfigured_or_empty' | 'unavailable';
  healthVerdictDetail: string;
  sources: {
    availability: SectionAvailability;
    totalRegistered: number | null;
    activeCount: number | null;
    pausedOrDisabledCount: number | null;
    pendingPermissionReviewCount?: number | null;
    approvedInactiveCount?: number | null;
    awaitingFirstRunCount?: number | null;
    staleCount: number | null;
    failingCount: number | null;
    freshCount: number | null;
  };
  ingestion: {
    availability: SectionAvailability;
    runsInWindow: number | null;
    runsWithFailures: number | null;
    totalDiscovered: number | null;
    totalStaged: number | null;
    totalRejected: number | null;
    totalUnchanged: number | null;
    recentRuns: Array<{
      id: string;
      startedAt: string;
      sourcesEvaluated: number;
      sourcesFailed: number;
      recordsDiscovered: number;
      recordsStaged: number;
      recordsRejected: number;
    }>;
  };
  workers: {
    availability: SectionAvailability;
    runsInWindow: number | null;
    failedRuns: number | null;
    retryBacklogCount: number | null;
    activeDeadLetters: number | null;
    exhaustedDeadLetters: number | null;
    checkpointsRecorded: number | null;
  };
  moderationActivity: {
    availability: SectionAvailability;
    decisionsInWindow: number | null;
    approvalsInWindow: number | null;
    rejectionsInWindow: number | null;
    publicationsInWindow: number | null;
    reportsResolvedInWindow: number | null;
  };
}

export interface AdminAnalyticsPayload {
  generatedAt: string;
  timeWindow: AnalyticsTimeWindow;
  periodStartIso: string;
  periodEndIso: string;
  disclosures: BoundedDatasetDisclosure[];
  catalogue: CatalogueIntelligencePayload;
  studentDiscovery: StudentDiscoveryPayload;
  applicationFeedback?: ApplicationFeedbackAnalytics;
  operationalHealth: OperationalHealthPayload;
}

const MAX_CATALOGUE_SCAN = 500;
const MAX_SUBMISSIONS_SCAN = 250;
const MAX_REPORTS_SCAN = 250;
const MAX_PROGRAMS_EXAMS_SCAN = 200;
const MAX_ANALYTICS_EVENTS_SCAN = 1000;
const MAX_AUDIT_SCAN = 250;
const K_ANONYMITY_THRESHOLD = 5;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function parseTimeWindow(raw: string | null): AnalyticsTimeWindow {
  if (raw === '7d' || raw === '30d' || raw === '90d' || raw === 'all') return raw;
  return '30d';
}

function getCutoffMs(window: AnalyticsTimeWindow, nowMs: number): number | null {
  if (window === '7d') return nowMs - 7 * ONE_DAY_MS;
  if (window === '30d') return nowMs - 30 * ONE_DAY_MS;
  if (window === '90d') return nowMs - 90 * ONE_DAY_MS;
  return null;
}

function toIsoString(val: unknown): string | null {
  if (typeof val === 'string' && val.trim()) {
    const ms = Date.parse(val);
    return Number.isNaN(ms) ? val.trim() : new Date(ms).toISOString();
  }
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    return new Date(val).toISOString();
  }
  if (
    val &&
    typeof val === 'object' &&
    'toDate' in val &&
    typeof (val as { toDate?: unknown }).toDate === 'function'
  ) {
    try {
      return (val as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return null;
    }
  }
  return null;
}

function parseMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

function parseDeadlineEndOfDayMs(deadline: string | null | undefined): number | null {
  if (!deadline || typeof deadline !== 'string') return null;
  const trimmed = deadline.trim();
  if (!trimmed || trimmed.toLowerCase() === 'rolling') return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const ms = Date.parse(`${trimmed}T23:59:59+05:30`);
    return Number.isNaN(ms) ? null : ms;
  }
  return parseMs(trimmed);
}

function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const val =
    sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  return Math.round(val * 10) / 10;
}

function computeAverage(values: number[]): number | null {
  if (values.length === 0) return null;
  const sum = values.reduce((acc, v) => acc + v, 0);
  return Math.round((sum / values.length) * 10) / 10;
}

function roundPercent(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return Math.round((numerator / denominator) * 1000) / 10;
}

function enforceKAnonymity(counts: Map<string, number>): {
  visible: CohortBucketItem[];
  suppressedCount: number;
} {
  const visible: CohortBucketItem[] = [];
  let suppressedCount = 0;

  for (const [label, count] of counts.entries()) {
    if (count >= K_ANONYMITY_THRESHOLD) {
      visible.push({ label, count });
    } else if (count > 0) {
      suppressedCount += 1;
    }
  }

  visible.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  return { visible, suppressedCount };
}

function buildDimensionBreakdown(
  opps: OpportunityRecord[],
  extractValues: (opp: OpportunityRecord) => string[]
): DimensionCoverageItem[] {
  const map = new Map<string, { total: number; published: number }>();
  const totalOpps = opps.length;

  for (const opp of opps) {
    const isPublished = getCanonicalLifecycleStatus(opp) === 'published';
    const rawVals = extractValues(opp);
    const uniqueVals = Array.from(
      new Set(
        rawVals
          .map((v) => v.trim())
          .filter((v) => v.length > 0 && v.toLowerCase() !== 'none')
      )
    );
    for (const val of uniqueVals) {
      const cur = map.get(val) || { total: 0, published: 0 };
      cur.total += 1;
      if (isPublished) cur.published += 1;
      map.set(val, cur);
    }
  }

  return Array.from(map.entries())
    .map(([label, counts]) => ({
      label,
      count: counts.total,
      publishedCount: counts.published,
      sharePercent: roundPercent(counts.total, totalOpps),
    }))
    .sort((a, b) => b.publishedCount - a.publishedCount || b.count - a.count)
    .slice(0, 14);
}

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_anl');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));

  const permCheck = requireServerAdminPermission(authResult, 'view_analytics');
  if (!permCheck.allowed) {
    return jsonError(permCheck.errorCode, permCheck.message, { requestId });
  }

  const db = getFirebaseAdminFirestore();
  if (!db) {
    return jsonError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      'Authoritative analytics storage is not configured in this environment.',
      { status: 503, requestId }
    );
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const timeWindow = parseTimeWindow(req.nextUrl.searchParams.get('window'));
  const cutoffMs = getCutoffMs(timeWindow, nowMs);
  const periodStartIso = cutoffMs !== null ? new Date(cutoffMs).toISOString() : 'all_time';

  const actor = permCheck.identity;
  const canViewCatalogue = hasAdminPermission(actor.adminRole, 'view_opportunities_cms');
  const canViewAuditLogs = hasAdminPermission(actor.adminRole, 'view_audit_log');

  const [
    catalogueRes,
    submissionsRes,
    reportsRes,
    sourcesRes,
    ingestionRunsRes,
    stagingItemsRes,
    workerRunsRes,
    workerDeadLettersRes,
    workerCheckpointsRes,
    analyticsEventsRes,
    auditLogsRes,
    recurringProgramsRes,
    examDefinitionsRes,
  ] = await Promise.allSettled([
    canViewCatalogue
      ? loadAdminOpportunityCatalogue(actor)
      : Promise.resolve(null),
    db.collection('organizationOpportunitySubmissions').limit(MAX_SUBMISSIONS_SCAN).get(),
    db.collection('reports').limit(MAX_REPORTS_SCAN).get(),
    listSourcesFromFirestore({ limit: 500 }),
    listIngestionRunsFromFirestore({ limit: 60 }),
    listStagingItemsFromFirestore({ limit: 200 }),
    listDurableWorkerRunsFromFirestore({ limit: 80 }),
    listDurableWorkerDeadLettersFromFirestore({ limit: 80 }),
    listDurableWorkerCheckpointsFromFirestore({ limit: 50 }),
    db
      .collection('analyticsEvents')
      .orderBy('createdAt', 'desc')
      .limit(MAX_ANALYTICS_EVENTS_SCAN)
      .get(),
    canViewAuditLogs
      ? db.collection('adminAuditLogs').orderBy('timestamp', 'desc').limit(MAX_AUDIT_SCAN).get()
      : Promise.resolve(null),
    db.collection('recurringPrograms').limit(MAX_PROGRAMS_EXAMS_SCAN).get(),
    db.collection('examDefinitions').limit(MAX_PROGRAMS_EXAMS_SCAN).get(),
  ]);

  const disclosures: BoundedDatasetDisclosure[] = [];

  // ==========================================================================
  // 1. CATALOGUE INTELLIGENCE
  // ==========================================================================
  const catalogueAvailable =
    canViewCatalogue && catalogueRes.status === 'fulfilled' && catalogueRes.value !== null;
  const realOpps: OpportunityRecord[] = catalogueAvailable
    ? catalogueRes.value!.opportunities.filter((o) => !o.isDemoData)
    : [];

  disclosures.push({
    datasetKey: 'opportunities',
    label: 'Opportunity Catalogue',
    recordsScanned: realOpps.length,
    scanCap: MAX_CATALOGUE_SCAN,
    possiblyTruncated: realOpps.length >= MAX_CATALOGUE_SCAN,
    availability: !canViewCatalogue
      ? 'unavailable'
      : catalogueAvailable
        ? realOpps.length > 0
          ? 'available'
          : 'empty'
        : 'unavailable',
    note: !canViewCatalogue
      ? 'Current role does not include catalogue CMS visibility.'
      : catalogueAvailable
        ? `Authoritative non-demo catalogue records scanned (cap ${MAX_CATALOGUE_SCAN}).`
        : 'Opportunity catalogue could not be read from Firestore.',
  });

  const submissionsAvailable = submissionsRes.status === 'fulfilled';
  const submissions: OrganizationOpportunitySubmission[] = submissionsAvailable
    ? submissionsRes.value.docs.map(
        (d) => ({ ...d.data(), id: d.id }) as OrganizationOpportunitySubmission
      )
    : [];

  const reportsAvailable = reportsRes.status === 'fulfilled';
  const reports: Array<{ status: IssueReportRecord['status']; reason: unknown }> = reportsAvailable
    ? reportsRes.value.docs.map((d) => {
        const data = d.data() || {};
        return {
          reason: data.reason,
          status: data.status === 'resolved' || data.status === 'dismissed' ? data.status : 'open',
        };
      })
    : [];

  const sourcesAvailable = sourcesRes.status === 'fulfilled';
  const durableSources: DurableSourceDocument[] = sourcesAvailable ? sourcesRes.value : [];

  const ingestionRunsAvailable = ingestionRunsRes.status === 'fulfilled';
  const allIngestionRuns: DurableIngestionRunRecord[] = ingestionRunsAvailable
    ? ingestionRunsRes.value
    : [];
  const ingestionRunsInWindow =
    cutoffMs !== null
      ? allIngestionRuns.filter((r) => {
          const ts = parseMs(r.completedAt || r.startedAt);
          return ts === null || ts >= cutoffMs;
        })
      : allIngestionRuns;

  const stagingAvailable = stagingItemsRes.status === 'fulfilled';
  const stagingItems: DurableIngestionStagingItem[] = stagingAvailable ? stagingItemsRes.value : [];

  // Compute catalogue intelligence strictly from authoritative records
  const health = computeAuthoritativeCatalogueHealth({
    opportunities: realOpps,
    availability: catalogueAvailable ? 'available' : 'unavailable',
    referenceTimeMs: nowMs,
  });

  let officiallyVerifiedCount = 0;
  let verifiedThirdPartyCount = 0;
  const deadlineCoverage = {
    officiallyAnnounced: 0,
    rolling: 0,
    historicallyEstimated: 0,
    extended: 0,
    closedOrPast: 0,
    missingDeadline: 0,
  };
  const sourceTypeMap = new Map<string, { count: number; publishedCount: number }>();
  const discoveryDelayHoursSamples: number[] = [];

  for (const opp of realOpps) {
    const lifecycle = getCanonicalLifecycleStatus(opp);
    const isPublished = lifecycle === 'published';

    if (opp.verificationStatus === 'officially_verified') officiallyVerifiedCount += 1;
    else if (opp.verificationStatus === 'verified_third_party') verifiedThirdPartyCount += 1;

    const dlRaw = (opp.deadline || '').trim();
    const dlMs = parseDeadlineEndOfDayMs(dlRaw);
    if (!dlRaw) {
      deadlineCoverage.missingDeadline += 1;
    } else if (opp.deadlineType === 'Closed' || lifecycle === 'expired' || (dlMs !== null && dlMs < nowMs)) {
      deadlineCoverage.closedOrPast += 1;
    } else if (opp.deadlineType === 'Rolling applications' || dlRaw.toLowerCase() === 'rolling') {
      deadlineCoverage.rolling += 1;
    } else if (opp.deadlineType === 'Extended') {
      deadlineCoverage.extended += 1;
    } else if (opp.deadlineType === 'Historically estimated') {
      deadlineCoverage.historicallyEstimated += 1;
    } else {
      deadlineCoverage.officiallyAnnounced += 1;
    }

    const stKey = opp.sourceType || 'Unspecified';
    const curSt = sourceTypeMap.get(stKey) || { count: 0, publishedCount: 0 };
    curSt.count += 1;
    if (isPublished) curSt.publishedCount += 1;
    sourceTypeMap.set(stKey, curSt);

    // Genuine discovery delay computation (never fabricated)
    if (typeof opp.discoveryDelayHours === 'number' && Number.isFinite(opp.discoveryDelayHours) && opp.discoveryDelayHours >= 0) {
      discoveryDelayHoursSamples.push(opp.discoveryDelayHours);
    } else if (opp.firstDiscoveredAt && opp.openingDate) {
      const discMs = parseMs(opp.firstDiscoveredAt);
      const openMs = parseMs(opp.openingDate);
      if (discMs !== null && openMs !== null && discMs >= openMs) {
        const hours = Math.round(((discMs - openMs) / 3_600_000) * 10) / 10;
        if (hours <= 24 * 365) {
          discoveryDelayHoursSamples.push(hours);
        }
      }
    }
  }

  // Coverage by all 13 canonical categories (explicitly surfacing zero-coverage gaps)
  const categoryCountLookup = new Map(
    health.coverageByCategory.map((c) => [c.category, c])
  );
  const fullCategoryCoverage = catalogueAvailable
    ? OPPORTUNITY_CATEGORIES.map((category) => {
        const hit = categoryCountLookup.get(category);
        return {
          category,
          total: hit ? hit.total : 0,
          published: hit ? hit.published : 0,
          sharePercent: hit ? roundPercent(hit.total, realOpps.length) : realOpps.length > 0 ? 0 : null,
        };
      }).sort((a, b) => b.published - a.published || b.total - a.total)
    : [];

  const missingCategories: OpportunityCategory[] = catalogueAvailable
    ? OPPORTUNITY_CATEGORIES.filter((cat) => (categoryCountLookup.get(cat)?.published || 0) === 0)
    : [];

  const coverageByDegree = catalogueAvailable
    ? buildDimensionBreakdown(realOpps, (o) => (Array.isArray(o.eligibleDegrees) ? o.eligibleDegrees : []))
    : [];
  const coverageByStage = catalogueAvailable
    ? buildDimensionBreakdown(realOpps, (o) => (Array.isArray(o.eligibleStages) ? o.eligibleStages : []))
    : [];
  const coverageByQualification = catalogueAvailable
    ? buildDimensionBreakdown(realOpps, (o) => {
        const vals: string[] = [];
        if (typeof o.requiredExam === 'string' && o.requiredExam.trim() && o.requiredExam.toLowerCase() !== 'none') {
          vals.push(o.requiredExam.trim());
        }
        if (Array.isArray(o.eligibleBranches)) {
          vals.push(...o.eligibleBranches);
        }
        return vals;
      })
    : [];

  // Submission records do not carry an authoritative review timestamp.
  // updatedAt can reflect unrelated edits, so do not report it as review turnaround.
  const turnaroundHoursSamples: number[] = [];

  const pendingOrgSubmissions = submissionsAvailable
    ? submissions.filter(
        (s) => s.workflowState === 'pending_review' || s.workflowState === 'needs_changes'
      ).length
    : null;
  const pendingIngestionStaging = stagingAvailable
    ? stagingItems.filter((s) => s.status === 'pending_review').length
    : null;
  const openStudentReports = reportsAvailable
    ? reports.filter((r) => r.status === 'open').length
    : null;

  const ingestionDuplicatesFlagged = null; // Unchanged records are not proof of duplicates.
  const stagingDuplicateCandidates = stagingAvailable
    ? stagingItems.filter(
        (s) => s.validation.duplicateMatchType !== 'none'
      ).length
    : null;
  const openDuplicateReports = reportsAvailable
    ? reports.filter((r) => r.status === 'open' && r.reason === 'Duplicate listing').length
    : null;

  const authoritativeProgramsCount =
    recurringProgramsRes.status === 'fulfilled' ? recurringProgramsRes.value.size : null;
  const authoritativeExamsCount =
    examDefinitionsRes.status === 'fulfilled' ? examDefinitionsRes.value.size : null;

  const coverageAudit = catalogueAvailable
    ? analyzeCatalogueCoverage({
        opportunities: realOpps,
        availability: 'available',
        referenceTimeMs: nowMs,
        authoritativeProgramsCount,
        authoritativeExamsCount,
      })
    : null;

  const sourceOnboarding = buildSourceOnboardingCandidates(durableSources, {
    sourcesAvailable,
  });

  const expansionRoadmap = coverageAudit
    ? buildCoverageExpansionRoadmap(coverageAudit, sourceOnboarding)
    : [];

  const cataloguePayload: CatalogueIntelligencePayload = {
    availability: !catalogueAvailable
      ? 'unavailable'
      : realOpps.length === 0
        ? 'empty'
        : 'available',
    unavailableReason: !canViewCatalogue
      ? 'Current administrative role does not include catalogue CMS access.'
      : !catalogueAvailable
        ? 'Opportunity catalogue could not be read from Firestore.'
        : null,
    summary: {
      totalRecords: catalogueAvailable ? health.totalRecords : null,
      publishedCount: catalogueAvailable ? health.publishedCount : null,
      officiallyVerifiedCount: catalogueAvailable ? officiallyVerifiedCount : null,
      verifiedThirdPartyCount: catalogueAvailable ? verifiedThirdPartyCount : null,
      officiallyVerifiedShareOfPublishedPercent: catalogueAvailable
        ? roundPercent(officiallyVerifiedCount, health.publishedCount)
        : null,
      expiredCount: catalogueAvailable ? health.expiredCount : null,
      staleOver30DaysCount: catalogueAvailable ? health.freshness.staleOver30Days : null,
      neverCheckedCount: catalogueAvailable ? health.freshness.neverChecked : null,
      missingMetadataCount: catalogueAvailable ? health.missingMetadata.totalWithAnyGap : null,
      closingWithin7DaysCount: catalogueAvailable ? health.closingWithin7DaysCount : null,
    },
    coverageByCategory: fullCategoryCoverage,
    missingCategories,
    coverageByDegree,
    coverageByStage,
    coverageByQualification,
    deadlineCoverage: catalogueAvailable ? deadlineCoverage : null,
    verificationFreshness: catalogueAvailable
      ? {
          checkedWithin7Days: health.freshness.checkedWithin7Days,
          checked8To30Days: health.freshness.checked8To30Days,
          staleOver30Days: health.freshness.staleOver30Days,
          neverChecked: health.freshness.neverChecked,
          metadataOnlyOrNeverExternallyVerified:
            health.freshness.metadataOnlyOrNeverExternallyVerified ?? 0,
          failedOrQuarantinedVerification:
            health.freshness.failedOrQuarantinedVerification ?? 0,
          freshnessPercent: health.freshness.freshnessPercent,
        }
      : null,
    missingMetadataGaps: catalogueAvailable
      ? health.missingMetadata.gaps.map((g) => ({
          key: g.key,
          label: g.label,
          count: g.count,
        }))
      : [],
    sourceCoverage: catalogueAvailable
      ? Array.from(sourceTypeMap.entries())
          .map(([sourceType, c]) => ({
            sourceType,
            count: c.count,
            publishedCount: c.publishedCount,
          }))
          .sort((a, b) => b.count - a.count)
      : [],
    duplicateDetection: {
      ingestionDuplicatesFlagged,
      stagingDuplicateCandidates,
      openDuplicateReports,
    },
    moderation: {
      pendingCatalogueListings: catalogueAvailable ? health.pendingReviewCount : null,
      pendingOrgSubmissions,
      pendingIngestionStaging,
      openStudentReports,
      medianTurnaroundHours: computeMedian(turnaroundHoursSamples),
      averageTurnaroundHours: computeAverage(turnaroundHoursSamples),
      turnaroundSampleSize: turnaroundHoursSamples.length,
      turnaroundNote:
        turnaroundHoursSamples.length > 0
          ? `Computed from ${turnaroundHoursSamples.length} decided partner submissions with recorded submission and review timestamps.`
          : 'No decided partner submissions with both submission and review timestamps exist in the bounded scan window.',
    },
    metricDefinitions: [
      {
        metric: 'Officially Verified Share',
        definition: 'Opportunities marked officially_verified divided by currently published non-demo opportunities.',
        denominator: `${health.publishedCount} published listings`,
      },
      {
        metric: 'Verification Freshness',
        definition: 'Non-demo, non-quarantined verified records with an external lastVerifiedAt timestamp within the past 30 days divided by total bounded catalogue records (excludes metadata-only edits and failed/quarantined checks).',
        denominator: `${health.totalRecords} bounded catalogue records`,
      },
      {
        metric: 'Metadata Completeness Gaps',
        definition: 'Records missing a valid official URL, deadline, summary (>= 20 chars), eligibility criteria, or verification evidence.',
        denominator: `${health.totalRecords} bounded catalogue records`,
      },
      {
        metric: 'Moderation Turnaround',
        definition: 'Elapsed hours between recorded submittedAt/createdAt and reviewedAt/updatedAt on decided submissions.',
        denominator: `${turnaroundHoursSamples.length} decided submissions with timestamps`,
      },
    ],
    coverageAudit,
    sourceOnboarding,
    expansionRoadmap,
    architectureClassification: DATA_ARCHITECTURE_LAYERS,
  };

  // ==========================================================================
  // 2. STUDENT DISCOVERY INTELLIGENCE (SERVER-ONLY, K >= 5, NO ADMIN LOCAL DATA)
  // ==========================================================================
  const eventsAvailable = analyticsEventsRes.status === 'fulfilled';
  const rawServerEvents: AnalyticsEventRecord[] = eventsAvailable
    ? analyticsEventsRes.value.docs
        .map((docSnap) => {
          const data = docSnap.data() || {};
          const createdAt = toIsoString(data.createdAt) || toIsoString(data.timestamp) || '';
          return {
            id: docSnap.id,
            eventName: String(data.eventName || '') as AnalyticsEventRecord['eventName'],
            actorType: (typeof data.actorType === 'string'
              ? data.actorType
              : 'guest') as AnalyticsEventRecord['actorType'],
            actorUid: typeof data.actorUid === 'string' ? data.actorUid : null,
            sessionHash: typeof data.sessionHash === 'string' ? data.sessionHash : '',
            entityType: data.entityType as AnalyticsEventRecord['entityType'],
            entityId: typeof data.entityId === 'string' ? data.entityId : null,
            properties:
              data.properties && typeof data.properties === 'object'
                ? (data.properties as Record<string, unknown>)
                : {},
            isAnonymous: Boolean(data.isAnonymous),
            createdAt,
          };
        })
        // Never include admin or system diagnostic sessions as student discovery metrics
        .filter((ev) => ev.actorType !== 'admin' && ev.actorType !== 'system')
    : [];

  const eventsInWindow =
    cutoffMs !== null
      ? rawServerEvents.filter((ev) => {
          const ms = parseMs(ev.createdAt);
          return ms !== null && ms >= cutoffMs;
        })
      : rawServerEvents;

  disclosures.push({
    datasetKey: 'analyticsEvents',
    label: 'First-Party Analytics Events',
    recordsScanned: eventsInWindow.length,
    scanCap: MAX_ANALYTICS_EVENTS_SCAN,
    possiblyTruncated: rawServerEvents.length >= MAX_ANALYTICS_EVENTS_SCAN,
    availability: !eventsAvailable
      ? 'unavailable'
      : eventsInWindow.length === 0
        ? 'empty'
        : 'available',
    note: !eventsAvailable
      ? 'Server analyticsEvents collection could not be read from Firestore.'
      : eventsInWindow.length === 0
        ? 'No server-persisted student/guest discovery events recorded in this time window. Browser-local admin events are excluded.'
        : `Bounded server-persisted events in window (cap ${MAX_ANALYTICS_EVENTS_SCAN}). Admin sessions excluded; k >= ${K_ANONYMITY_THRESHOLD} cohort suppression active.`,
  });

  let opportunityViews = 0;
  let opportunitySaves = 0;
  let externalApplyLinkClicks = 0;
  let applicationStarts = 0;
  let recordedOutcomeEvents = 0;
  let recordedConfirmedSubmissions = 0;
  let totalSearches = 0;
  let zeroResultSearches = 0;
  let eligibilityEvaluations = 0;
  let ineligibleEvaluations = 0;

  const categoryEvents = new Map<string, number>();
  const workModeEvents = new Map<string, number>();
  const locationEvents = new Map<string, number>();
  const zeroResultCategoriesMap = new Map<string, number>();
  const outcomeStageMap = new Map<string, number>();

  for (const ev of eventsInWindow) {
    const props = ev.properties || {};
    const cat = typeof props.category === 'string' ? props.category.trim() : '';
    const wm = typeof props.workMode === 'string' ? props.workMode.trim() : '';
    const loc = typeof props.location === 'string' ? props.location.trim() : '';

    switch (ev.eventName) {
      case 'opportunity_viewed':
      case 'public_discovery_view':
        opportunityViews += 1;
        if (cat) categoryEvents.set(cat, (categoryEvents.get(cat) || 0) + 1);
        if (wm) workModeEvents.set(wm, (workModeEvents.get(wm) || 0) + 1);
        if (loc) locationEvents.set(loc, (locationEvents.get(loc) || 0) + 1);
        break;
      case 'opportunity_saved':
        opportunitySaves += 1;
        break;
      case 'outbound_apply_clicked':
        externalApplyLinkClicks += 1;
        break;
      case 'application_started':
        applicationStarts += 1;
        break;
      case 'application_status_changed':
      case 'tracker_stage_changed': {
        recordedOutcomeEvents += 1;
        const stage = String(props.stage || props.newStatus || props.status || '').trim();
        if (stage) {
          outcomeStageMap.set(stage, (outcomeStageMap.get(stage) || 0) + 1);
          const lower = stage.toLowerCase();
          if (
            lower === 'applied' ||
            lower === 'assessment' ||
            lower === 'interview' ||
            lower === 'selected'
          ) {
            recordedConfirmedSubmissions += 1;
          }
        }
        break;
      }
      case 'opportunity_search':
      case 'search_performed':
        totalSearches += 1;
        if (props.resultsCount === 0 || props.zeroResults === true) {
          zeroResultSearches += 1;
          if (cat) {
            zeroResultCategoriesMap.set(cat, (zeroResultCategoriesMap.get(cat) || 0) + 1);
          }
        }
        if (cat) categoryEvents.set(cat, (categoryEvents.get(cat) || 0) + 1);
        break;
      case 'eligibility_evaluated':
        eligibilityEvaluations += 1;
        if (
          props.outcome === 'not_eligible' ||
          props.eligible === false ||
          props.eligibilityStatus === 'not_eligible'
        ) {
          ineligibleEvaluations += 1;
        }
        break;
      default:
        break;
    }
  }

  const hasEventStream = eventsAvailable && eventsInWindow.length > 0;
  const catCohorts = enforceKAnonymity(categoryEvents);
  const wmCohorts = enforceKAnonymity(workModeEvents);
  const locCohorts = enforceKAnonymity(locationEvents);
  const zeroResCohorts = enforceKAnonymity(zeroResultCategoriesMap);
  const outcomeCohorts = enforceKAnonymity(outcomeStageMap);

  const canonicalStages = [
    'First Year',
    'Second Year',
    'Third Year',
    'Final Year',
    'Recent Graduate',
    'Early Career (0-3 Yrs)',
  ];
  const stagePublishedLookup = new Map(
    coverageByStage.map((s) => [s.label, s.publishedCount])
  );
  const underrepresentedStages = catalogueAvailable
    ? canonicalStages.filter((stage) => (stagePublishedLookup.get(stage) || 0) === 0)
    : [];

  const studentDiscoveryPayload: StudentDiscoveryPayload = {
    availability: !eventsAvailable
      ? 'unavailable'
      : eventsInWindow.length === 0
        ? 'empty'
        : 'available',
    unavailableReason: !eventsAvailable
      ? 'Authoritative analyticsEvents collection is unavailable in Firestore.'
      : eventsInWindow.length === 0
        ? 'No server-persisted student discovery events exist for this time window. Browser-local administrator activity is excluded.'
        : null,
    kAnonymityThreshold: K_ANONYMITY_THRESHOLD,
    eventsAnalyzedCount: eventsInWindow.length,
    eventsWindowCap: MAX_ANALYTICS_EVENTS_SCAN,
    possiblyTruncated: rawServerEvents.length >= MAX_ANALYTICS_EVENTS_SCAN,
    periodStartIso,
    periodEndIso: nowIso,
    funnel: {
      opportunityViews: hasEventStream ? opportunityViews : null,
      opportunitySaves: hasEventStream ? opportunitySaves : null,
      externalApplyLinkClicks: hasEventStream ? externalApplyLinkClicks : null,
      applicationStarts: hasEventStream ? applicationStarts : null,
      recordedOutcomeEvents: hasEventStream ? recordedOutcomeEvents : null,
      recordedConfirmedSubmissions: hasEventStream ? recordedConfirmedSubmissions : null,
      viewToSaveRatePercent: hasEventStream
        ? roundPercent(opportunitySaves, opportunityViews)
        : null,
      saveToExternalClickRatePercent: hasEventStream
        ? roundPercent(externalApplyLinkClicks, opportunitySaves)
        : null,
    },
    recordedOutcomesByStage: hasEventStream ? outcomeCohorts.visible : [],
    searchAndGaps: {
      totalSearches: hasEventStream ? totalSearches : null,
      zeroResultSearches: hasEventStream ? zeroResultSearches : null,
      zeroResultRatePercent: hasEventStream
        ? roundPercent(zeroResultSearches, totalSearches)
        : null,
      eligibilityEvaluations: hasEventStream ? eligibilityEvaluations : null,
      ineligibleEvaluations: hasEventStream ? ineligibleEvaluations : null,
      ineligibleRatePercent: hasEventStream
        ? roundPercent(ineligibleEvaluations, eligibilityEvaluations)
        : null,
      missingOpportunityCategories: missingCategories,
      underrepresentedStages,
    },
    discoveryDelay: {
      medianHours: computeMedian(discoveryDelayHoursSamples),
      averageHours: computeAverage(discoveryDelayHoursSamples),
      sampleSize: discoveryDelayHoursSamples.length,
      note:
        discoveryDelayHoursSamples.length > 0
          ? `Calculated from ${discoveryDelayHoursSamples.length} catalogue records with recorded discoveryDelayHours or openingDate/firstDiscoveredAt timestamps.`
          : 'No catalogue records currently record both openingDate and firstDiscoveredAt timestamps (or explicit discoveryDelayHours).',
    },
    cohorts: {
      popularCategories: hasEventStream ? catCohorts.visible : [],
      popularWorkModes: hasEventStream ? wmCohorts.visible : [],
      popularLocations: hasEventStream ? locCohorts.visible : [],
      zeroResultCategories: hasEventStream ? zeroResCohorts.visible : [],
      suppressedCategoryCohorts: hasEventStream ? catCohorts.suppressedCount : 0,
      suppressedWorkModeCohorts: hasEventStream ? wmCohorts.suppressedCount : 0,
      suppressedLocationCohorts: hasEventStream ? locCohorts.suppressedCount : 0,
    },
    privacyNotice:
      'First-party aggregate analytics only. PII, raw search strings, and signed-in admin browser events are excluded; cohorts below k = 5 are suppressed server-side.',
  };

  // ==========================================================================
  // 3. OPERATIONAL HEALTH (TRUTHFUL: EMPTY / UNCONFIGURED != HEALTHY)
  // ==========================================================================
  const workerRunsAvailable = workerRunsRes.status === 'fulfilled';
  const workerDeadLettersAvailable = workerDeadLettersRes.status === 'fulfilled';
  const workerCheckpointsAvailable = workerCheckpointsRes.status === 'fulfilled';
  const workersAvailable =
    workerRunsAvailable && workerDeadLettersAvailable && workerCheckpointsAvailable;

  const workerRuns = workerRunsAvailable ? workerRunsRes.value : [];
  const workerRunsInWindow =
    cutoffMs !== null
      ? workerRuns.filter((r) => {
          const ms = r.finishedAtMs ?? r.lastAttemptStartedAtMs ?? r.startedAtMs;
          return Number.isFinite(ms) && ms >= cutoffMs && ms <= nowMs;
        })
      : workerRuns;

  const deadLetters = workerDeadLettersAvailable ? workerDeadLettersRes.value : [];
  const checkpoints = workerCheckpointsAvailable ? workerCheckpointsRes.value : [];

  const activeDeadLetters = deadLetters.filter(
    (d) => d.recoveryStatus !== 'acknowledged'
  );
  const retryBacklogCount = activeDeadLetters.filter(
    (d) => d.recoveryStatus === 'requeued_for_next_window' || d.retryEligible === true
  ).length;
  const exhaustedDeadLetters = activeDeadLetters.filter(
    (d) => d.retryEligible !== true && d.recoveryStatus !== 'requeued_for_next_window'
  ).length;
  const failedWorkerRuns = workerRunsInWindow.filter(
    (r) => r.status === 'failed' || r.failedCount > 0 || r.deadLetteredCount > 0
  ).length;

  let activeSourceCount = 0;
  let pausedOrDisabledSources = 0;
  let pendingPermissionReviewCount = 0;
  let approvedInactiveCount = 0;
  let awaitingFirstRunCount = 0;
  let staleSourceCount = 0;
  let failingSourceCount = 0;
  let freshSourceCount = 0;

  if (sourcesAvailable) {
    for (const src of durableSources) {
      const govState = classifyDurableSourceGovernanceHealth(src, nowMs);
      if (govState === 'pending_permission_review') pendingPermissionReviewCount += 1;
      else if (govState === 'approved_inactive') {
        approvedInactiveCount += 1;
        pausedOrDisabledSources += 1;
      } else if (govState === 'disabled_or_rejected') {
        pausedOrDisabledSources += 1;
      } else if (govState === 'active_awaiting_first_run') {
        activeSourceCount += 1;
        awaitingFirstRunCount += 1;
      } else if (govState === 'active_healthy') {
        activeSourceCount += 1;
        freshSourceCount += 1;
      } else if (govState === 'active_stale' || govState === 'degraded') {
        activeSourceCount += 1;
        staleSourceCount += 1;
      } else if (govState === 'failing') {
        activeSourceCount += 1;
        failingSourceCount += 1;
      }
      // Keep explicit helper references synced
      void isDurableSourceFailing;
      void isDurableSourceStale;
    }
  }

  const auditAvailable =
    canViewAuditLogs && auditLogsRes.status === 'fulfilled' && auditLogsRes.value !== null;
  let decisionsInWindow = 0;
  let approvalsInWindow = 0;
  let rejectionsInWindow = 0;
  let publicationsInWindow = 0;
  let reportsResolvedInWindow = 0;

  if (auditAvailable) {
    for (const d of auditLogsRes.value!.docs) {
      const data = d.data() || {};
      const ts = parseMs(toIsoString(data.timestamp) || toIsoString(data.createdAt));
      if (cutoffMs !== null && ts !== null && ts < cutoffMs) continue;
      const act = String(data.action || '').toLowerCase();
      if (act.includes('approved')) {
        approvalsInWindow += 1;
        decisionsInWindow += 1;
      } else if (act.includes('rejected') || act.includes('changes_requested')) {
        rejectionsInWindow += 1;
        decisionsInWindow += 1;
      } else if (act.includes('published')) {
        publicationsInWindow += 1;
        decisionsInWindow += 1;
      } else if (act.includes('flag_resolved') || act.includes('flag_dismissed')) {
        reportsResolvedInWindow += 1;
        decisionsInWindow += 1;
      }
    }
  }

  const totalIngestionDiscovered = ingestionRunsInWindow.reduce(
    (sum, r) => sum + (Number(r.sourceOutcomes.reduce((total, outcome) => total + outcome.fetchedCount, 0)) || 0),
    0
  );
  const totalIngestionStaged = ingestionRunsInWindow.reduce(
    (sum, r) => sum + (Number((r.totalStagedNew + r.totalStagedMaterialChanges)) || 0),
    0
  );
  const totalIngestionRejected = ingestionRunsInWindow.reduce(
    (sum, r) => sum + (Number(r.totalRejectedMalformed) || 0),
    0
  );
  const totalIngestionUnchanged = ingestionRunsInWindow.reduce(
    (sum, r) => sum + (Number(r.totalSkippedUnchanged) || 0),
    0
  );
  const ingestionRunsWithFailures = ingestionRunsInWindow.filter(
    (r) => (Number(r.sourcesFailed) || 0) > 0
  ).length;

  // Never treat empty arrays or unavailable providers as proof that operations are healthy
  let healthVerdict: OperationalHealthPayload['healthVerdict'] = 'unavailable';
  let healthVerdictDetail = 'Authoritative operational telemetry could not be loaded.';

  if (!sourcesAvailable && !ingestionRunsAvailable && !workersAvailable) {
    healthVerdict = 'unavailable';
    healthVerdictDetail =
      'Source, ingestion, and worker collections could not be read from Firestore.';
  } else if (
    failingSourceCount > 0 ||
    staleSourceCount > 0 ||
    ingestionRunsWithFailures > 0 ||
    failedWorkerRuns > 0 ||
    activeDeadLetters.length > 0
  ) {
    healthVerdict = 'attention_required';
    healthVerdictDetail =
      'Recorded operational issues detected across stale/failing active sources, ingestion errors, worker failures, or open dead-letter items.';
  } else if (
    (sourcesAvailable && activeSourceCount === 0) &&
    (ingestionRunsAvailable && allIngestionRuns.length === 0)
  ) {
    healthVerdict = 'unconfigured_or_empty';
    healthVerdictDetail =
      durableSources.length === 0
        ? 'No durable sources or ingestion runs are recorded yet. Empty operational history is not evidence of healthy automation.'
        : `No ingestion runs yet and 0 active automated sources (${pendingPermissionReviewCount} pending permission review, ${approvedInactiveCount} approved inactive). Unactivated sources are not counted as stale.`;
  } else if (ingestionRunsAvailable && allIngestionRuns.length === 0) {
    healthVerdict = 'unconfigured_or_empty';
    healthVerdictDetail = `No ingestion runs yet (${activeSourceCount} active source${activeSourceCount === 1 ? '' : 's'} awaiting first run).`;
  } else {
    healthVerdict = 'nominal';
    healthVerdictDetail =
      'Recorded active sources, ingestion runs, and worker checkpoints show no unresolved failures in the scanned window.';
  }

  disclosures.push({
    datasetKey: 'operations',
    label: 'Sources, Ingestion & Workers',
    recordsScanned: durableSources.length + ingestionRunsInWindow.length + workerRunsInWindow.length,
    scanCap: 640,
    possiblyTruncated:
      durableSources.length >= 500 || allIngestionRuns.length >= 60 || workerRuns.length >= 80,
    availability:
      sourcesAvailable || ingestionRunsAvailable || workersAvailable
        ? durableSources.length + allIngestionRuns.length + workerRuns.length === 0
          ? 'empty'
          : sourcesAvailable && ingestionRunsAvailable && workersAvailable
            ? 'available'
            : 'partial'
        : 'unavailable',
    note: 'Combines bounded durable source documents (cap 500), ingestion runs (cap 60), and worker executions (cap 80).',
  });

  const operationalHealthPayload: OperationalHealthPayload = {
    availability:
      !sourcesAvailable && !ingestionRunsAvailable && !workersAvailable
        ? 'unavailable'
        : sourcesAvailable && ingestionRunsAvailable && workersAvailable
          ? 'available'
          : 'partial',
    unavailableReason:
      !sourcesAvailable && !ingestionRunsAvailable && !workersAvailable
        ? 'Operational source, ingestion, and worker records could not be loaded.'
        : null,
    healthVerdict,
    healthVerdictDetail,
    sources: {
      availability: !sourcesAvailable
        ? 'unavailable'
        : durableSources.length === 0
          ? 'empty'
          : 'available',
      totalRegistered: sourcesAvailable ? durableSources.length : null,
      activeCount: sourcesAvailable ? activeSourceCount : null,
      pausedOrDisabledCount: sourcesAvailable ? pausedOrDisabledSources : null,
      pendingPermissionReviewCount: sourcesAvailable ? pendingPermissionReviewCount : null,
      approvedInactiveCount: sourcesAvailable ? approvedInactiveCount : null,
      awaitingFirstRunCount: sourcesAvailable ? awaitingFirstRunCount : null,
      staleCount: sourcesAvailable ? staleSourceCount : null,
      failingCount: sourcesAvailable ? failingSourceCount : null,
      freshCount: sourcesAvailable ? freshSourceCount : null,
    },
    ingestion: {
      availability: !ingestionRunsAvailable
        ? 'unavailable'
        : ingestionRunsInWindow.length === 0
          ? 'empty'
          : 'available',
      runsInWindow: ingestionRunsAvailable ? ingestionRunsInWindow.length : null,
      runsWithFailures: ingestionRunsAvailable ? ingestionRunsWithFailures : null,
      totalDiscovered: ingestionRunsAvailable ? totalIngestionDiscovered : null,
      totalStaged: ingestionRunsAvailable ? totalIngestionStaged : null,
      totalRejected: ingestionRunsAvailable ? totalIngestionRejected : null,
      totalUnchanged: ingestionRunsAvailable ? totalIngestionUnchanged : null,
      recentRuns: ingestionRunsAvailable
        ? ingestionRunsInWindow.slice(0, 12).map((r) => ({
            id: r.id,
            startedAt: r.startedAt,
            sourcesEvaluated: Number(r.sourcesEvaluated) || 0,
            sourcesFailed: Number(r.sourcesFailed) || 0,
            recordsDiscovered: Number(r.sourceOutcomes.reduce((total, outcome) => total + outcome.fetchedCount, 0)) || 0,
            recordsStaged: Number((r.totalStagedNew + r.totalStagedMaterialChanges)) || 0,
            recordsRejected: Number(r.totalRejectedMalformed) || 0,
          }))
        : [],
    },
    workers: {
      availability: !workersAvailable
        ? 'unavailable'
        : workerRunsInWindow.length === 0 && activeDeadLetters.length === 0
          ? 'empty'
          : 'available',
      runsInWindow: workersAvailable ? workerRunsInWindow.length : null,
      failedRuns: workersAvailable ? failedWorkerRuns : null,
      retryBacklogCount: workersAvailable ? retryBacklogCount : null,
      activeDeadLetters: workersAvailable ? activeDeadLetters.length : null,
      exhaustedDeadLetters: workersAvailable ? exhaustedDeadLetters : null,
      checkpointsRecorded: workersAvailable ? checkpoints.length : null,
    },
    moderationActivity: {
      availability: !canViewAuditLogs || !auditAvailable ? 'unavailable' : 'available',
      decisionsInWindow: auditAvailable ? decisionsInWindow : null,
      approvalsInWindow: auditAvailable ? approvalsInWindow : null,
      rejectionsInWindow: auditAvailable ? rejectionsInWindow : null,
      publicationsInWindow: auditAvailable ? publicationsInWindow : null,
      reportsResolvedInWindow: auditAvailable ? reportsResolvedInWindow : null,
    },
  };

  const applicationFeedback = req.nextUrl.searchParams.get('includeFeedback') === '1'
    ? await loadApplicationFeedbackAnalytics(db,
        catalogueAvailable ? realOpps.map(({ id, title, organization }) => ({ id, title, organization })) : null,
        realOpps.length >= MAX_CATALOGUE_SCAN)
    : undefined;
  const payload: AdminAnalyticsPayload = {
    generatedAt: nowIso,
    timeWindow,
    periodStartIso,
    periodEndIso: nowIso,
    disclosures,
    catalogue: cataloguePayload,
    studentDiscovery: studentDiscoveryPayload,
    ...(applicationFeedback ? { applicationFeedback } : {}),
    operationalHealth: operationalHealthPayload,
  };

  const journey=await db.collection('journeyDays').where('__name__','>=',new Date(cutoffMs??0).toISOString().slice(0,10)).get().then(rows=>{
      const totals:Record<string,number>={};
      for(const row of rows.docs)for(const [key,value] of Object.entries(row.data()))if(typeof value==='number')totals[key]=(totals[key]||0)+value;
      return totals;
    }).catch(()=>null);
    return jsonSuccess({...payload,journey}, { requestId, cacheStatus: 'BYPASS' });
}
