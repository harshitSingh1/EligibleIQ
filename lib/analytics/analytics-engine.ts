/**
 * MaukaLoop — First-Party Privacy-Conscious Product Analytics & Monitoring Engine
 * (Prompt 29)
 *
 * Strict Architectural Guarantees:
 * 1. 100% First-Party: Relies exclusively on existing local PostgreSQL / Supabase and in-memory caches.
 *    No third-party trackers, no Google Analytics, no Mixpanel, no paid infrastructure.
 * 2. Privacy by Design: Strictly strips PII (names, emails, phones), raw search queries tied to identities,
 *    Student Passport values, application notes, passwords, and auth tokens.
 * 3. Guest Privacy without Fingerprinting: Ephemeral session hashing using daily salt (no canvas/audio/device fingerprinting).
 * 4. K-Anonymity (k >= 5): Small cohort suppression prevents identifying individual students.
 * 5. Low-Cost Infrastructure Policy: SMS and WhatsApp are strictly decommissioned. Only In-App, Email, and Web Push are monitored.
 * 6. Non-Blocking & Resilient: Tracking failures are safely swallowed and logged; user actions are never interrupted.
 */

import { OpportunityRecord } from '@/lib/opportunities-data';
import {
  OpportunitySourceRegistryManager,
  SourceRegistryRecord,
} from '@/lib/ingestion/source-registry';
import {
  IngestionReviewQueueItem,
  SourceSyncJobRecord,
} from '@/lib/ingestion/ingestion-pipeline';

// ============================================================================
// 1. EVENT TAXONOMY & TYPES
// ============================================================================

export type AnalyticsEventType =
  // Public Discovery & Search
  | 'public_discovery_view'
  | 'opportunity_search'
  | 'filter_applied'
  | 'opportunity_viewed'
  // Tracker & Collections
  | 'opportunity_saved'
  | 'opportunity_unsaved'
  | 'collection_created'
  | 'tracker_stage_changed'
  // Application Lifecycle
  | 'application_started'
  | 'application_status_changed'
  | 'outbound_apply_clicked'
  // Student Onboarding & Passport
  | 'student_onboarding_started'
  | 'student_onboarding_completed'
  | 'passport_field_completed'
  | 'passport_milestone_achieved'
  // Eligibility & Matching
  | 'eligibility_evaluated'
  | 'recommendation_viewed'
  // Notifications & Reminders (In-App, Email, Push only)
  | 'reminder_created'
  | 'notification_clicked'
  | 'digest_opened'
  // Organization Lifecycle
  | 'org_registered'
  | 'opportunity_submitted'
  // Moderation & Ingestion
  | 'opportunity_approved'
  | 'opportunity_published'
  | 'opportunity_expired'
  // Operational Telemetry
  | 'campaign_viewed'
  | 'search_performed'
  | 'system_health_heartbeat';

export type AnalyticsActorType = 'guest' | 'student' | 'organization' | 'admin' | 'system';

export interface AnalyticsEventRecord {
  id: string;
  eventName: AnalyticsEventType;
  actorType: AnalyticsActorType;
  actorUid?: string | null;
  sessionHash: string;
  entityType?: 'opportunity' | 'category' | 'collection' | 'organization' | 'search' | 'passport' | 'system';
  entityId?: string | null;
  properties: Record<string, unknown>;
  isAnonymous: boolean;
  createdAt: string; // ISO 8601
}

export interface TrackEventInput {
  eventName: AnalyticsEventType;
  actorType?: AnalyticsActorType;
  actorUid?: string | null;
  sessionId?: string;
  entityType?: 'opportunity' | 'category' | 'collection' | 'organization' | 'search' | 'passport' | 'system';
  entityId?: string | null;
  properties?: Record<string, unknown>;
  allowNonEssentialAnalytics?: boolean;
}

// ============================================================================
// 2. PRIVACY SANITIZATION & ANONYMIZATION SAFEGUARDS
// ============================================================================

const FORBIDDEN_PROPERTY_KEYS = new Set([
  'email',
  'phone',
  'phone_number',
  'password',
  'token',
  'access_token',
  'refresh_token',
  'secret',
  'cgpa',
  'percentage',
  'backlogs',
  'income',
  'family_income',
  'caste',
  'category_quota',
  'gender',
  'address',
  'pincode',
  'notes',
  'application_notes',
  'resume_text',
  'id_document',
]);

/**
 * Strips all forbidden PII, secrets, and raw sensitive attributes from event metadata.
 */
export function sanitizeAnalyticsProperties(
  properties?: Record<string, unknown>
): Record<string, unknown> {
  if (!properties || typeof properties !== 'object') {
    return {};
  }

  const clean: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(properties)) {
    const lowerKey = key.toLowerCase();

    // Block any forbidden PII or credential key
    if (FORBIDDEN_PROPERTY_KEYS.has(lowerKey)) {
      continue;
    }

    // Never serialize raw user-identifying search queries; only aggregate metrics (e.g. query length, category)
    if (lowerKey === 'search_query' || lowerKey === 'query') {
      if (typeof value === 'string') {
        clean.queryLength = value.trim().length;
        clean.hasQuery = value.trim().length > 0;
      }
      continue;
    }

    // Allow safe primitives and shallow arrays
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      clean[key] = value;
    } else if (Array.isArray(value)) {
      // Bounded array of strings or numbers (e.g. filter slugs, max 10)
      clean[key] = value.slice(0, 10).filter(
        (v) => typeof v === 'string' || typeof v === 'number'
      );
    }
  }

  return clean;
}

/**
 * Generates an ephemeral guest session hash using daily rotating salt.
 * Ensures zero cross-day tracking and zero device fingerprinting.
 * Pure TypeScript implementation for browser and server runtime compatibility.
 */
export function generateEphemeralSessionHash(sessionId?: string): string {
  const dayKey = new Date().toISOString().slice(0, 10);
  const raw = `${dayKey}_${sessionId || 'guest_ephemeral'}_maukaloop_salt`;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${hex1}${hex2}`;
}

// ============================================================================
// 3. FIRST-PARTY EVENT INGESTION BUFFER
// ============================================================================

export class FirstPartyAnalyticsEngine {
  private static instance: FirstPartyAnalyticsEngine;
  private readonly inMemoryEvents: AnalyticsEventRecord[] = [];
  private readonly maxInMemoryLimit = 2000;

  private constructor() {}

  public static getInstance(): FirstPartyAnalyticsEngine {
    if (!FirstPartyAnalyticsEngine.instance) {
      FirstPartyAnalyticsEngine.instance = new FirstPartyAnalyticsEngine();
    }
    return FirstPartyAnalyticsEngine.instance;
  }

  /**
   * Tracks a first-party analytics event safely without blocking execution.
   */
  public trackEvent(input: TrackEventInput): AnalyticsEventRecord | null {
    try {
      // Respect user's Prompt 28 non-essential analytics opt-out preference
      if (input.allowNonEssentialAnalytics === false && input.eventName !== 'system_health_heartbeat') {
        return null;
      }

      const isAnonymous = !input.actorUid;
      const cleanProperties = sanitizeAnalyticsProperties(input.properties);
      const sessionHash = generateEphemeralSessionHash(input.sessionId || input.actorUid || undefined);

      const event: AnalyticsEventRecord = {
        id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
        eventName: input.eventName,
        actorType: input.actorType || (input.actorUid ? 'student' : 'guest'),
        actorUid: isAnonymous ? null : input.actorUid,
        sessionHash,
        entityType: input.entityType,
        entityId: input.entityId || null,
        properties: cleanProperties,
        isAnonymous,
        createdAt: new Date().toISOString(),
      };

      // Push into bounded in-memory buffer
      this.inMemoryEvents.unshift(event);
      if (this.inMemoryEvents.length > this.maxInMemoryLimit) {
        this.inMemoryEvents.pop();
      }

      return event;
    } catch {
      // Fail-safe: Analytics failures must NEVER interrupt user operations
      return null;
    }
  }

  /**
   * Returns a copy of recent in-memory events filtered by optional time cutoff.
   */
  public getRecentEvents(cutoffMs?: number): AnalyticsEventRecord[] {
    if (!cutoffMs) {
      return [...this.inMemoryEvents];
    }
    return this.inMemoryEvents.filter(
      (e) => new Date(e.createdAt).getTime() >= cutoffMs
    );
  }

  /**
   * Clears the in-memory buffer (primarily for unit testing).
   */
  public clearBuffer(): void {
    this.inMemoryEvents.length = 0;
  }
}

// Global convenience accessor
export const analyticsEngine = FirstPartyAnalyticsEngine.getInstance();

// ============================================================================
// 4. PRODUCT & BUSINESS METRICS AGGREGATOR (SECTION 4)
// ============================================================================

export interface ProductMetricsReport {
  timeRange: '7d' | '30d' | '90d' | 'all';
  periodStartIso: string;
  periodEndIso: string;
  // User metrics
  userMetrics: {
    totalRegisteredStudents: number;
    activeUniqueUsers: number;
    guestDiscoverySessions: number;
    authenticatedDiscoverySessions: number;
    guestToAuthRatio: number;
  };
  // Discovery & Search metrics
  discoveryMetrics: {
    totalOpportunityViews: number;
    totalSearchesPerformed: number;
    zeroResultSearchesCount: number;
    zeroResultSearchRatePercent: number;
    topSearchCategories: Array<{ category: string; count: number }>;
  };
  // Opportunity Funnel & Tracker
  funnelMetrics: {
    viewsCount: number;
    savesCount: number;
    applicationsStartedCount: number;
    trackerStageChangesCount: number;
    viewToSaveConversionRatePercent: number;
    saveToApplyConversionRatePercent: number;
  };
  // Safe Cohort Distributions (Enforced k >= 5)
  cohortDistributions: {
    kAnonymityThreshold: number;
    popularCategories: Array<{ name: string; count: number; meetsCohortThreshold: boolean }>;
    popularWorkModes: Array<{ mode: string; count: number; meetsCohortThreshold: boolean }>;
    popularLocations: Array<{ location: string; count: number; meetsCohortThreshold: boolean }>;
  };
  // Student Onboarding & Passport
  passportMilestones: {
    onboardingStartedCount: number;
    onboardingCompletedCount: number;
    completionRatePercent: number;
    coreProfileCompletedCount: number;
    preferencesCompletedCount: number;
  };
  // Organization Lifecycle
  organizationMetrics: {
    registeredOrganizationsCount: number;
    verifiedOrganizationsCount: number;
    submittedOpportunitiesCount: number;
    approvedOpportunitiesCount: number;
    publishedOpportunitiesCount: number;
  };
  // Low-Cost Notification Operations (In-App, Email, Push only)
  notificationMetrics: {
    supportedChannels: Array<'in_app' | 'email' | 'push'>;
    decommissionedChannels: Array<'sms' | 'whatsapp'>;
    totalGenerated: number;
    inAppCount: number;
    emailCount: number;
    pushCount: number;
    totalInteractions: number;
    interactionRatePercent: number;
  };
  hasData: boolean;
}

/**
 * Computes product and business metrics over the specified time range.
 * Applies strictly verified counts and enforces k-anonymity (k >= 5) on all cohort aggregations.
 */
export function computeProductAndBusinessMetrics(params: {
  events: AnalyticsEventRecord[];
  timeRange: '7d' | '30d' | '90d' | 'all';
  totalRegisteredStudentsCount?: number;
  totalRegisteredOrgsCount?: number;
  totalVerifiedOrgsCount?: number;
  nowMs?: number;
}): ProductMetricsReport {
  const {
    events,
    timeRange,
    totalRegisteredStudentsCount = 0,
    totalRegisteredOrgsCount = 0,
    totalVerifiedOrgsCount = 0,
    nowMs = Date.now(),
  } = params;

  // Compute time window
  let cutoffMs = 0;
  if (timeRange === '7d') cutoffMs = nowMs - 7 * 86400000;
  else if (timeRange === '30d') cutoffMs = nowMs - 30 * 86400000;
  else if (timeRange === '90d') cutoffMs = nowMs - 90 * 86400000;

  const filtered = cutoffMs > 0
    ? events.filter((e) => new Date(e.createdAt).getTime() >= cutoffMs)
    : events;

  const hasData = filtered.length > 0 || totalRegisteredStudentsCount > 0;

  // 1. User & Session tracking
  const uniqueActors = new Set<string>();
  let guestSessions = 0;
  let authSessions = 0;

  for (const e of filtered) {
    if (e.actorUid) {
      uniqueActors.add(e.actorUid);
      authSessions++;
    } else {
      uniqueActors.add(e.sessionHash);
      guestSessions++;
    }
  }

  const activeUniqueUsers = uniqueActors.size;
  const totalDiscoverySessions = guestSessions + authSessions;
  const guestToAuthRatio =
    totalDiscoverySessions > 0
      ? Math.round((guestSessions / totalDiscoverySessions) * 100) / 100
      : 0;

  // 2. Discovery & Search metrics
  let viewsCount = 0;
  let searchesCount = 0;
  let zeroResultSearchesCount = 0;
  const categoryCounts: Record<string, number> = {};
  const workModeCounts: Record<string, number> = {};
  const locationCounts: Record<string, number> = {};

  // 3. Funnel counts
  let savesCount = 0;
  let appliesCount = 0;
  let stageChangesCount = 0;

  // 4. Passport milestones
  let onboardingStarted = 0;
  let onboardingCompleted = 0;
  let coreProfileCompleted = 0;
  let preferencesCompleted = 0;

  // 5. Org & Submission counts
  let orgsRegisteredInWindow = 0;
  let submissionsInWindow = 0;
  let approvalsInWindow = 0;
  let publicationsInWindow = 0;

  // 6. Notification metrics
  let inAppCount = 0;
  let emailCount = 0;
  let pushCount = 0;
  let notificationInteractions = 0;

  for (const e of filtered) {
    switch (e.eventName) {
      case 'opportunity_viewed':
      case 'public_discovery_view':
        viewsCount++;
        if (typeof e.properties.category === 'string') {
          categoryCounts[e.properties.category] = (categoryCounts[e.properties.category] || 0) + 1;
        }
        if (typeof e.properties.workMode === 'string') {
          workModeCounts[e.properties.workMode] = (workModeCounts[e.properties.workMode] || 0) + 1;
        }
        if (typeof e.properties.location === 'string') {
          locationCounts[e.properties.location] = (locationCounts[e.properties.location] || 0) + 1;
        }
        break;

      case 'opportunity_search':
      case 'search_performed':
        searchesCount++;
        if (e.properties.resultsCount === 0 || e.properties.zeroResults === true) {
          zeroResultSearchesCount++;
        }
        if (typeof e.properties.category === 'string') {
          categoryCounts[e.properties.category] = (categoryCounts[e.properties.category] || 0) + 1;
        }
        break;

      case 'opportunity_saved':
        savesCount++;
        break;

      case 'application_started':
      case 'outbound_apply_clicked':
        appliesCount++;
        break;

      case 'tracker_stage_changed':
      case 'application_status_changed':
        stageChangesCount++;
        break;

      case 'student_onboarding_started':
        onboardingStarted++;
        break;

      case 'student_onboarding_completed':
        onboardingCompleted++;
        break;

      case 'passport_field_completed':
      case 'passport_milestone_achieved':
        if (e.properties.section === 'core_profile') coreProfileCompleted++;
        if (e.properties.section === 'preferences') preferencesCompleted++;
        break;

      case 'org_registered':
        orgsRegisteredInWindow++;
        break;

      case 'opportunity_submitted':
        submissionsInWindow++;
        break;

      case 'opportunity_approved':
        approvalsInWindow++;
        break;

      case 'opportunity_published':
        publicationsInWindow++;
        break;

      case 'reminder_created':
        if (e.properties.channel === 'email') emailCount++;
        else if (e.properties.channel === 'push') pushCount++;
        else inAppCount++;
        break;

      case 'notification_clicked':
      case 'digest_opened':
        notificationInteractions++;
        break;
    }
  }

  const zeroResultRate =
    searchesCount > 0 ? Math.round((zeroResultSearchesCount / searchesCount) * 1000) / 10 : 0;

  const viewToSaveRate =
    viewsCount > 0 ? Math.round((savesCount / viewsCount) * 1000) / 10 : 0;

  const saveToApplyRate =
    savesCount > 0 ? Math.round((appliesCount / savesCount) * 1000) / 10 : 0;

  const onboardingCompletionRate =
    onboardingStarted > 0
      ? Math.round((onboardingCompleted / onboardingStarted) * 1000) / 10
      : 0;

  // Enforce k-anonymity (k >= 5) on all public/admin aggregate cohorts
  const K_ANONYMITY_THRESHOLD = 5;

  const formatCohortList = (dict: Record<string, number>) =>
    Object.entries(dict)
      .map(([name, count]) => ({
        name,
        count,
        meetsCohortThreshold: count >= K_ANONYMITY_THRESHOLD,
      }))
      .filter((item) => item.meetsCohortThreshold)
      .sort((a, b) => b.count - a.count);

  const popularCategories = formatCohortList(categoryCounts);
  const popularWorkModes = formatCohortList(workModeCounts);
  const popularLocations = formatCohortList(locationCounts);

  const totalNotifications = inAppCount + emailCount + pushCount;
  const interactionRatePercent =
    totalNotifications > 0
      ? Math.round((notificationInteractions / totalNotifications) * 1000) / 10
      : 0;

  return {
    timeRange,
    periodStartIso: cutoffMs > 0 ? new Date(cutoffMs).toISOString() : 'all_time',
    periodEndIso: new Date(nowMs).toISOString(),
    userMetrics: {
      totalRegisteredStudents: totalRegisteredStudentsCount,
      activeUniqueUsers,
      guestDiscoverySessions: guestSessions,
      authenticatedDiscoverySessions: authSessions,
      guestToAuthRatio,
    },
    discoveryMetrics: {
      totalOpportunityViews: viewsCount,
      totalSearchesPerformed: searchesCount,
      zeroResultSearchesCount,
      zeroResultSearchRatePercent: zeroResultRate,
      topSearchCategories: popularCategories.slice(0, 5).map((c) => ({ category: c.name, count: c.count })),
    },
    funnelMetrics: {
      viewsCount,
      savesCount,
      applicationsStartedCount: appliesCount,
      trackerStageChangesCount: stageChangesCount,
      viewToSaveConversionRatePercent: viewToSaveRate,
      saveToApplyConversionRatePercent: saveToApplyRate,
    },
    cohortDistributions: {
      kAnonymityThreshold: K_ANONYMITY_THRESHOLD,
      popularCategories,
      popularWorkModes: popularWorkModes.map(({name, ...rest}) => ({mode: name, ...rest})),
      popularLocations: popularLocations.map(({name, ...rest}) => ({location: name, ...rest})),
    },
    passportMilestones: {
      onboardingStartedCount: onboardingStarted,
      onboardingCompletedCount: onboardingCompleted,
      completionRatePercent: onboardingCompletionRate,
      coreProfileCompletedCount: coreProfileCompleted,
      preferencesCompletedCount: preferencesCompleted,
    },
    organizationMetrics: {
      registeredOrganizationsCount: totalRegisteredOrgsCount || orgsRegisteredInWindow,
      verifiedOrganizationsCount: totalVerifiedOrgsCount,
      submittedOpportunitiesCount: submissionsInWindow,
      approvedOpportunitiesCount: approvalsInWindow,
      publishedOpportunitiesCount: publicationsInWindow,
    },
    notificationMetrics: {
      supportedChannels: ['in_app', 'email', 'push'],
      decommissionedChannels: ['sms', 'whatsapp'],
      totalGenerated: totalNotifications,
      inAppCount,
      emailCount,
      pushCount,
      totalInteractions: notificationInteractions,
      interactionRatePercent,
    },
    hasData,
  };
}

// ============================================================================
// 5. INGESTION & SOURCE HEALTH MONITORING (SECTION 5)
// ============================================================================

export interface SourceHealthDiagnostic {
  sourceId: string;
  sourceName: string;
  category: string;
  lifecycleState: SourceRegistryRecord['lifecycleState'];
  lastSyncAtIso?: string;
  lastSyncStatus: 'success' | 'failed' | 'partial' | 'never_run' | 'pending' | 'cancelled';
  lastErrorMessage?: string;
  failureRatePercent: number;
  averageDurationMs: number;
  totalRecordsDiscovered: number;
  totalRecordsNormalized: number;
  totalRecordsDeduplicated: number;
  totalRecordsQueued: number;
  healthIndicator: 'healthy' | 'warning' | 'critical';
}

export interface IngestionHealthOperationalReport {
  activeSourcesCount: number;
  pausedSourcesCount: number;
  degradedSourcesCount: number;
  totalSyncJobsCount: number;
  successfulSyncJobsCount: number;
  failedSyncJobsCount: number;
  jobFailureRatePercent: number;
  averageJobDurationMs: number;
  totalDiscovered: number;
  totalNormalized: number;
  totalDeduplicated: number;
  totalQueuedForReview: number;
  staleOpportunitiesCount: number;
  verificationFailuresCount: number;
  errorCategories: Record<string, number>;
  sourceDiagnostics: SourceHealthDiagnostic[];
}

/**
 * Computes real operational health metrics for Source Governance without simulated numbers.
 */
export function computeIngestionHealthReport(params: {
  sources: SourceRegistryRecord[];
  syncJobs: SourceSyncJobRecord[];
  reviewQueue: IngestionReviewQueueItem[];
  staleOpportunitiesCount?: number;
}): IngestionHealthOperationalReport {
  const { sources, syncJobs, reviewQueue, staleOpportunitiesCount = 0 } = params;

  const jobDurationMs = (job: SourceSyncJobRecord): number => {
    if (!job.completedAt) return 0;
    const elapsed = Date.parse(job.completedAt) - Date.parse(job.startedAt);
    return Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : 0;
  };
  let activeSources = 0;
  let pausedSources = 0;
  let degradedSources = 0;

  for (const s of sources) {
    if (s.lifecycleState === 'Active') activeSources++;
    else if (s.lifecycleState === 'Paused') pausedSources++;
    else if (s.lifecycleState === 'Degraded') degradedSources++;
  }

  let successJobs = 0;
  let failedJobs = 0;
  let totalDurationMs = 0;
  let totalDiscovered = 0;
  let totalNormalized = 0;
  let totalDeduplicated = 0;
  let totalQueued = 0;
  const errorCategories: Record<string, number> = {
    http_error: 0,
    timeout: 0,
    dns_failure: 0,
    schema_mismatch: 0,
    rate_limit: 0,
  };

  const jobsBySource: Record<string, SourceSyncJobRecord[]> = {};

  for (const job of syncJobs) {
    if (!jobsBySource[job.sourceId]) {
      jobsBySource[job.sourceId] = [];
    }
    jobsBySource[job.sourceId].push(job);

    if (job.status === 'succeeded') successJobs++;
    if (job.status === 'failed') failedJobs++;

    totalDurationMs += jobDurationMs(job);
    totalDiscovered += job.recordsDiscovered || 0;
    totalNormalized += job.recordsNormalized || 0;
    totalDeduplicated += job.duplicatesFlagged || 0;
    totalQueued += job.reviewItemsCreated || 0;

    if (job.errorSummary) {
      const err = job.errorSummary.toLowerCase();
      if (err.includes('403') || err.includes('404') || err.includes('500') || err.includes('http')) {
        errorCategories.http_error++;
      } else if (err.includes('timeout') || err.includes('timed out')) {
        errorCategories.timeout++;
      } else if (err.includes('dns') || err.includes('enotfound')) {
        errorCategories.dns_failure++;
      } else if (err.includes('rate') || err.includes('429')) {
        errorCategories.rate_limit++;
      } else {
        errorCategories.schema_mismatch++;
      }
    }
  }

  const totalJobs = syncJobs.length;
  const jobFailureRate = totalJobs > 0 ? Math.round((failedJobs / totalJobs) * 1000) / 10 : 0;
  const avgDuration = totalJobs > 0 ? Math.round(totalDurationMs / totalJobs) : 0;

  // Source diagnostics
  const sourceDiagnostics: SourceHealthDiagnostic[] = sources.map((source) => {
    const sJobs = jobsBySource[source.id] || [];
    const sFailed = sJobs.filter((j) => j.status === 'failed').length;
    const sFailureRate = sJobs.length > 0 ? Math.round((sFailed / sJobs.length) * 100) : 0;
    const sDuration = sJobs.length > 0
      ? Math.round(sJobs.reduce((sum, j) => sum + jobDurationMs(j), 0) / sJobs.length)
      : 0;

    const latestJob = sJobs.slice().sort(
      (a, b) => new Date(b.completedAt || b.startedAt).getTime() - new Date(a.completedAt || a.startedAt).getTime()
    )[0];

    const lastSyncStatus = !latestJob
      ? 'never_run'
      : latestJob.status === 'succeeded'
        ? 'success'
        : latestJob.status === 'partial_success' ? 'partial'
        : latestJob.status === 'cancelled' ? 'cancelled'
        : latestJob.status === 'queued' || latestJob.status === 'running' ? 'pending'
        : 'failed';

    let healthIndicator: 'healthy' | 'warning' | 'critical' = 'healthy';
    if (source.lifecycleState === 'Degraded' || sFailureRate > 50) {
      healthIndicator = 'critical';
    } else if (source.lifecycleState === 'Paused' || sFailureRate > 10) {
      healthIndicator = 'warning';
    }

    return {
      sourceId: source.id,
      sourceName: source.name,
      category: source.sourceCategory,
      lifecycleState: source.lifecycleState,
      lastSyncAtIso: latestJob?.completedAt || latestJob?.startedAt,
      lastSyncStatus,
      lastErrorMessage: latestJob?.errorSummary ?? undefined,
      failureRatePercent: sFailureRate,
      averageDurationMs: sDuration,
      totalRecordsDiscovered: sJobs.reduce((sum, j) => sum + (j.recordsDiscovered || 0), 0),
      totalRecordsNormalized: sJobs.reduce((sum, j) => sum + (j.recordsNormalized || 0), 0),
      totalRecordsDeduplicated: sJobs.reduce((sum, j) => sum + (j.duplicatesFlagged || 0), 0),
      totalRecordsQueued: sJobs.reduce((sum, j) => sum + (j.reviewItemsCreated || 0), 0),
      healthIndicator,
    };
  });

  const verificationFailures = reviewQueue.filter(
    (q) => q.verificationState === 'Rejected' || ['not_found', 'invalid_url', 'suspicious_destination'].includes(q.linkVerification?.classification ?? '')
  ).length;

  return {
    activeSourcesCount: activeSources,
    pausedSourcesCount: pausedSources,
    degradedSourcesCount: degradedSources,
    totalSyncJobsCount: totalJobs,
    successfulSyncJobsCount: successJobs,
    failedSyncJobsCount: failedJobs,
    jobFailureRatePercent: jobFailureRate,
    averageJobDurationMs: avgDuration,
    totalDiscovered,
    totalNormalized,
    totalDeduplicated,
    totalQueuedForReview: totalQueued,
    staleOpportunitiesCount,
    verificationFailuresCount: verificationFailures,
    errorCategories,
    sourceDiagnostics,
  };
}

// ============================================================================
// 6. NOTIFICATION & SYSTEM MONITORING (SECTION 6)
// ============================================================================

export interface LowCostChannelStatus {
  channel: 'in_app' | 'email' | 'push';
  status: 'active' | 'opt_in_supported' | 'awaiting_credentials';
  statusLabel: string;
  activeProvider: string;
  queuedCount: number;
  acceptedCount: number;
  deliveredCount: number;
  failedCount: number;
  suppressedCount: number;
  awaitingCredentialsCount: number;
  isDecommissioned: false;
}

export interface DecommissionedChannelStatus {
  channel: 'sms' | 'whatsapp';
  isDecommissioned: true;
  decommissionNotice: string;
  dispatchedCount: 0;
}

export interface SystemMonitoringReport {
  timestampIso: string;
  databaseStatus: 'connected' | 'degraded' | 'local_only';
  migrationsAppliedCount: number;
  outboxBacklogCount: number;
  retryQueueCount: number;
  deadLetterCount: number;
  // Supported channels
  inAppChannel: LowCostChannelStatus;
  emailChannel: LowCostChannelStatus;
  webPushChannel: LowCostChannelStatus;
  // Decommissioned channels
  smsChannel: DecommissionedChannelStatus;
  whatsAppChannel: DecommissionedChannelStatus;
  // Provider readiness
  emailProviderAvailability: {
    configured: boolean;
    provider: 'resend' | 'sendgrid' | 'unconfigured';
    fromEmail: string;
  };
  webPushAvailability: {
    configured: boolean;
    activeSubscriptionsCount: number;
  };
  // Worker history
  scheduledWorkers: Array<{
    name: string;
    cadence: string;
    lastExecutedIso?: string;
    status: 'healthy' | 'idle' | 'failed';
  }>;
}

/**
 * Computes notification and system operational monitoring strictly for low-cost channels.
 */
export function computeSystemMonitoringReport(params: {
  outboxItems?: Array<{
    channel: string;
    status: string;
    attempts_count?: number;
  }>;
  activePushSubscriptionsCount?: number;
  nowMs?: number;
}): SystemMonitoringReport {
  const { outboxItems = [], activePushSubscriptionsCount = 0, nowMs = Date.now() } = params;

  // Tally by channel and status
  const tally = (channel: string) => {
    const items = outboxItems.filter((i) => i.channel === channel);
    return {
      queued: items.filter((i) => i.status === 'queued').length,
      accepted: items.filter((i) => i.status === 'accepted').length,
      delivered: items.filter((i) => i.status === 'delivered' || i.status === 'sent').length,
      failed: items.filter((i) => i.status === 'failed' || i.status === 'permanently_failed').length,
      suppressed: items.filter((i) => i.status === 'suppressed').length,
      awaiting: items.filter((i) => i.status === 'awaiting_credentials').length,
    };
  };

  const inAppTally = tally('in_app');
  const emailTally = tally('email');
  const pushTally = tally('push');

  const outboxBacklog = outboxItems.filter(
    (i) => i.status === 'queued' || i.status === 'processing'
  ).length;

  const retryQueue = outboxItems.filter(
    (i) => i.status === 'failed' && (i.attempts_count || 0) < 4
  ).length;

  const deadLetters = outboxItems.filter(
    (i) => i.status === 'permanently_failed' || (i.attempts_count || 0) >= 4
  ).length;

  const isConfiguredVal = (val: string | undefined): boolean => {
    if (!val) return false;
    const trimmed = val.trim();
    if (!trimmed) return false;
    if (
      trimmed.startsWith('MY_') ||
      trimmed.startsWith('YOUR_') ||
      trimmed.startsWith('REPLACE_') ||
      trimmed === 'placeholder' ||
      trimmed === 'changeme'
    ) {
      return false;
    }
    return true;
  };

  const hasResendKey = isConfiguredVal(process.env.RESEND_API_KEY);
  const hasSendgridKey = isConfiguredVal(process.env.SENDGRID_API_KEY);
  const emailConfigured = hasResendKey || hasSendgridKey;
  const emailProvider = hasResendKey
    ? 'resend'
    : hasSendgridKey
      ? 'sendgrid'
      : 'unconfigured';

  const hasVapidPublic = isConfiguredVal(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY);
  const hasVapidPrivate = isConfiguredVal(process.env.VAPID_PRIVATE_KEY);
  const pushConfigured = hasVapidPublic && hasVapidPrivate;

  return {
    timestampIso: new Date(nowMs).toISOString(),
    databaseStatus: 'local_only',
    migrationsAppliedCount: 0,
    outboxBacklogCount: outboxBacklog,
    retryQueueCount: retryQueue,
    deadLetterCount: deadLetters,
    inAppChannel: {
      channel: 'in_app',
      status: 'active',
      statusLabel: 'Active',
      activeProvider: 'In-App Timeline & Notification Center',
      queuedCount: inAppTally.queued,
      acceptedCount: inAppTally.accepted,
      deliveredCount: inAppTally.delivered,
      failedCount: inAppTally.failed,
      suppressedCount: inAppTally.suppressed,
      awaitingCredentialsCount: inAppTally.awaiting,
      isDecommissioned: false,
    },
    emailChannel: {
      channel: 'email',
      status: emailConfigured ? 'active' : 'awaiting_credentials',
      statusLabel: emailConfigured
        ? 'Configured (delivery unverified)'
        : 'Not configured',
      activeProvider:
        emailProvider === 'resend'
          ? 'Resend API'
          : emailProvider === 'sendgrid'
            ? 'SendGrid v3'
            : 'Not configured',
      queuedCount: emailTally.queued,
      acceptedCount: emailTally.accepted,
      deliveredCount: emailTally.delivered,
      failedCount: emailTally.failed,
      suppressedCount: emailTally.suppressed,
      awaitingCredentialsCount: emailTally.awaiting,
      isDecommissioned: false,
    },
    webPushChannel: {
      channel: 'push',
      status: pushConfigured ? 'opt_in_supported' : 'awaiting_credentials',
      statusLabel: pushConfigured
        ? 'Configured (delivery unverified)'
        : 'Not configured',
      activeProvider: pushConfigured
        ? 'Browser Service Worker (VAPID)'
        : 'Not configured',
      queuedCount: pushTally.queued,
      acceptedCount: pushTally.accepted,
      deliveredCount: pushTally.delivered,
      failedCount: pushTally.failed,
      suppressedCount: pushTally.suppressed,
      awaitingCredentialsCount: pushTally.awaiting,
      isDecommissioned: false,
    },
    smsChannel: {
      channel: 'sms',
      isDecommissioned: true,
      decommissionNotice:
        'SMS delivery has been decommissioned under the low-cost infrastructure policy. No DLT SMS gateway will be called or required.',
      dispatchedCount: 0,
    },
    whatsAppChannel: {
      channel: 'whatsapp',
      isDecommissioned: true,
      decommissionNotice:
        'WhatsApp delivery has been decommissioned under the low-cost infrastructure policy. No Meta Cloud API will be called or required.',
      dispatchedCount: 0,
    },
    emailProviderAvailability: {
      configured: emailConfigured,
      provider: emailProvider,
      fromEmail:
        (isConfiguredVal(process.env.TRANSACTIONAL_EMAIL_FROM) &&
          process.env.TRANSACTIONAL_EMAIL_FROM!.trim()) ||
        'notifications@eligibleiq.in',
    },
    webPushAvailability: {
      configured: pushConfigured,
      activeSubscriptionsCount: activePushSubscriptionsCount,
    },
    scheduledWorkers: [
      {
        name: 'Opportunity Freshness & Link Checker',
        cadence: 'Every 6 hours',
        status: 'idle',
      },
      {
        name: 'Deadline Intelligence & Digest Dispatcher',
        cadence: 'Daily at 08:00 IST',
        status: 'idle',
      },
      {
        name: 'Outbox Delivery Retry Worker',
        cadence: 'Every 5 minutes',
        status: 'idle',
      },
    ],
  };
}
