/**
 * MaukaLoop — Anonymized Event Collection & Privacy-Safe Analytics Pipeline (Prompt 18, Part 7)
 *
 * Implements:
 * 1. Controlled 8-Event Taxonomy (`opportunity_impression`, `opportunity_click`, `opportunity_save`,
 *    `application_started`, `application_status_changed`, `campaign_impression`, `campaign_click`,
 *    `organization_profile_view`).
 * 2. Strict Privacy & Data Minimization:
 *    - Rejects or strips any student PII (uid, email, displayName, phone, academicScore, CGPA,
 *      ipAddress, userAgentFingerprint, personalNotes).
 *    - Uses only an opaque session-scoped hash (`opaqueSessionKey`) for short-window deduplication.
 * 3. Canonical Ownership Derivation (7.3):
 *    - Never trusts client-submitted `organizationId`. Always derives `organizationId` from the
 *      server's canonical opportunity, campaign, or organization catalog.
 * 4. Minimum Aggregation Threshold / k-Anonymity (`k >= 3`):
 *    - Fine-grained breakdowns (e.g., academic stage or category distribution) return
 *      `'Insufficient data'` whenever a bucket or cohort has fewer than `k` observations.
 * 5. Clear Separation of Observed Counts, Derived Metrics (CTR), and Unavailable Metrics.
 */

export const ALLOWED_ANALYTICS_EVENT_TYPES = [
  'opportunity_impression',
  'opportunity_click',
  'opportunity_save',
  'application_started',
  'application_status_changed',
  'campaign_impression',
  'campaign_click',
  'organization_profile_view',
] as const;

export type AnalyticsEventType = (typeof ALLOWED_ANALYTICS_EVENT_TYPES)[number];

export const DEFAULT_K_ANONYMITY_THRESHOLD = 3;

export interface CanonicalEntityOwnershipLookup {
  opportunityToOrgMap: Record<string, string>; // opportunityId -> canonical organizationId
  campaignToOrgMap: Record<string, string>; // campaignId -> canonical organizationId
  validOrganizationIds: Set<string>;
}

export interface AnonymizedAnalyticsEvent {
  eventId: string;
  eventType: AnalyticsEventType;
  canonicalOrganizationId: string;
  opportunityId: string | null;
  campaignId: string | null;
  coarseCategory: string | null;
  coarseAcademicStage: string | null;
  occurredAtIso: string;
  occurredAtMs: number;
}

export interface RawAnalyticsEventInput {
  eventType?: unknown;
  opportunityId?: unknown;
  campaignId?: unknown;
  organizationId?: unknown; // Untrusted if opportunityId or campaignId is present!
  opaqueSessionId?: unknown;
  coarseCategory?: unknown;
  coarseAcademicStage?: unknown;
  occurredAtIso?: unknown;
  // Any forbidden PII fields that might be mistakenly or maliciously sent by a client:
  [key: string]: unknown;
}

const FORBIDDEN_ANALYTICS_PII_FIELDS = new Set([
  'uid',
  'userid',
  'studentid',
  'email',
  'name',
  'displayname',
  'fullname',
  'phone',
  'phonenumber',
  'cgpa',
  'academicscore',
  'academicscorevalue',
  'ip',
  'ipaddress',
  'clientip',
  'fingerprint',
  'devicefingerprint',
  'notes',
  'personalnotes',
  'resumeurl',
  'githuburl',
  'linkedinurl',
]);

const anonymizedEventStore: AnonymizedAnalyticsEvent[] = [];
const sessionDeduplicationMap = new Map<string, number>(); // compositeKey -> timestampMs

export function hashOpaqueSessionKey(rawSessionId: string): string {
  const clean = (rawSessionId || 'anon_session').trim().slice(0, 128);
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i++) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `sess_${(hash >>> 0).toString(16)}`;
}

/**
 * Validates, sanitizes, deduplicates, and ingests an anonymized analytics event.
 * Derives `canonicalOrganizationId` from server-side entity ownership rather than
 * trusting client-submitted `organizationId`.
 */
export function ingestAnonymizedAnalyticsEvent(params: {
  rawInput: RawAnalyticsEventInput;
  ownershipLookup: CanonicalEntityOwnershipLookup;
  deduplicationWindowMs?: number;
  nowMs?: number;
}):
  | {
      accepted: true;
      deduplicated: boolean;
      strippedPiiFields: string[];
      ignoredUntrustedOrgOverride: boolean;
      event: AnonymizedAnalyticsEvent | null;
    }
  | {
      accepted: false;
      errorCode: 'INVALID_EVENT_TYPE' | 'UNKNOWN_TARGET_ENTITY' | 'VALIDATION_ERROR';
      message: string;
    } {
  const nowMs = params.nowMs ?? Date.now();
  const dedupWindowMs = params.deduplicationWindowMs ?? 60_000; // 60s default dedup window
  const raw = params.rawInput || {};

  // 1. Detect and strip any forbidden PII / fingerprinting fields
  const strippedPiiFields: string[] = [];
  for (const key of Object.keys(raw)) {
    const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (FORBIDDEN_ANALYTICS_PII_FIELDS.has(normalizedKey)) {
      strippedPiiFields.push(key);
    }
  }

  // 2. Validate eventType against controlled 8-event taxonomy
  const eventTypeStr = typeof raw.eventType === 'string' ? raw.eventType.trim() : '';
  if (
    !ALLOWED_ANALYTICS_EVENT_TYPES.includes(eventTypeStr as AnalyticsEventType)
  ) {
    return {
      accepted: false,
      errorCode: 'INVALID_EVENT_TYPE',
      message: `Unsupported analytics event type "${eventTypeStr}". Must be one of the 8 controlled MaukaLoop event types.`,
    };
  }
  const eventType = eventTypeStr as AnalyticsEventType;

  // 3. Canonical ownership derivation (never trust client organizationId when opportunityId/campaignId is target)
  const opportunityId =
    typeof raw.opportunityId === 'string' && raw.opportunityId.trim()
      ? raw.opportunityId.trim()
      : null;
  const campaignId =
    typeof raw.campaignId === 'string' && raw.campaignId.trim()
      ? raw.campaignId.trim()
      : null;
  const clientSubmittedOrgId =
    typeof raw.organizationId === 'string' && raw.organizationId.trim()
      ? raw.organizationId.trim()
      : null;

  let canonicalOrganizationId: string | null = null;
  let ignoredUntrustedOrgOverride = false;

  if (
    eventType === 'opportunity_impression' ||
    eventType === 'opportunity_click' ||
    eventType === 'opportunity_save' ||
    eventType === 'application_started' ||
    eventType === 'application_status_changed'
  ) {
    if (!opportunityId) {
      return {
        accepted: false,
        errorCode: 'VALIDATION_ERROR',
        message: `Event type "${eventType}" requires a valid opportunityId.`,
      };
    }
    const derivedOrg = params.ownershipLookup.opportunityToOrgMap[opportunityId];
    if (!derivedOrg) {
      return {
        accepted: false,
        errorCode: 'UNKNOWN_TARGET_ENTITY',
        message: `Opportunity "${opportunityId}" does not exist in canonical catalog.`,
      };
    }
    canonicalOrganizationId = derivedOrg;
    if (clientSubmittedOrgId && clientSubmittedOrgId !== derivedOrg) {
      ignoredUntrustedOrgOverride = true;
    }
  } else if (
    eventType === 'campaign_impression' ||
    eventType === 'campaign_click'
  ) {
    if (!campaignId) {
      return {
        accepted: false,
        errorCode: 'VALIDATION_ERROR',
        message: `Event type "${eventType}" requires a valid campaignId.`,
      };
    }
    const derivedOrg = params.ownershipLookup.campaignToOrgMap[campaignId];
    if (!derivedOrg) {
      return {
        accepted: false,
        errorCode: 'UNKNOWN_TARGET_ENTITY',
        message: `Campaign "${campaignId}" does not exist in canonical catalog.`,
      };
    }
    canonicalOrganizationId = derivedOrg;
    if (clientSubmittedOrgId && clientSubmittedOrgId !== derivedOrg) {
      ignoredUntrustedOrgOverride = true;
    }
  } else if (eventType === 'organization_profile_view') {
    if (
      !clientSubmittedOrgId ||
      !params.ownershipLookup.validOrganizationIds.has(clientSubmittedOrgId)
    ) {
      return {
        accepted: false,
        errorCode: 'UNKNOWN_TARGET_ENTITY',
        message: 'organization_profile_view requires a valid canonical organizationId.',
      };
    }
    canonicalOrganizationId = clientSubmittedOrgId;
  }

  if (!canonicalOrganizationId) {
    return {
      accepted: false,
      errorCode: 'UNKNOWN_TARGET_ENTITY',
      message: 'Could not derive canonical organization ownership for event.',
    };
  }

  // 4. Short-window session deduplication
  const rawSession =
    typeof raw.opaqueSessionId === 'string' && raw.opaqueSessionId.trim()
      ? raw.opaqueSessionId.trim()
      : `ephemeral_${nowMs}_${Math.random()}`;
  const sessionKey = hashOpaqueSessionKey(rawSession);
  const targetEntityKey =
    opportunityId || campaignId || canonicalOrganizationId;
  const dedupCompositeKey = `${sessionKey}::${eventType}::${targetEntityKey}`;

  const lastSeenMs = sessionDeduplicationMap.get(dedupCompositeKey);
  if (typeof lastSeenMs === 'number' && nowMs - lastSeenMs < dedupWindowMs) {
    return {
      accepted: true,
      deduplicated: true,
      strippedPiiFields,
      ignoredUntrustedOrgOverride,
      event: null,
    };
  }
  sessionDeduplicationMap.set(dedupCompositeKey, nowMs);

  const coarseCategory =
    typeof raw.coarseCategory === 'string' && raw.coarseCategory.trim()
      ? raw.coarseCategory.trim().slice(0, 60)
      : null;
  const coarseAcademicStage =
    typeof raw.coarseAcademicStage === 'string' && raw.coarseAcademicStage.trim()
      ? raw.coarseAcademicStage.trim().slice(0, 60)
      : null;

  const event: AnonymizedAnalyticsEvent = {
    eventId: `evt_${nowMs}_${Math.random().toString(36).slice(2, 8)}`,
    eventType,
    canonicalOrganizationId,
    opportunityId,
    campaignId,
    coarseCategory,
    coarseAcademicStage,
    occurredAtIso: new Date(nowMs).toISOString(),
    occurredAtMs: nowMs,
  };

  anonymizedEventStore.push(event);

  return {
    accepted: true,
    deduplicated: false,
    strippedPiiFields,
    ignoredUntrustedOrgOverride,
    event,
  };
}

// ============================================================================
// 2. PRIVACY-SAFE AGGREGATION & K-ANONYMITY ENGINE (PART 7.2 & 7.4)
// ============================================================================

export type AnalyticsDateRangePreset = '7d' | '30d' | '90d' | 'all';

export interface KAnonymizedBreakdownBucket {
  label: string;
  count: number | 'Insufficient data';
  meetsKThreshold: boolean;
}

export interface OrganizationAggregatedAnalyticsReport {
  organizationId: string;
  dateRange: AnalyticsDateRangePreset;
  kAnonymityThreshold: number;
  generatedAtIso: string;
  observedCounts: {
    opportunityImpressions: number;
    opportunityClicks: number;
    opportunitySaves: number;
    applicationStarted: number;
    applicationStatusChanged: number;
    campaignImpressions: number;
    campaignClicks: number;
    organizationProfileViews: number;
    totalObservedEvents: number;
  };
  derivedMetrics: {
    opportunityClickThroughRatePct: number | 'Insufficient data';
    campaignClickThroughRatePct: number | 'Insufficient data';
    saveToImpressionsRatePct: number | 'Insufficient data';
  };
  unavailableMetrics: {
    externalOrganizerPortalCompletions: 'Unavailable (applications are completed on external official portals)';
    individualStudentApplicantIdentities: 'Unavailable by privacy design (zero student PII is collected or shared)';
  };
  breakdowns: {
    byAcademicStage: KAnonymizedBreakdownBucket[] | 'Insufficient data';
    byCategory: KAnonymizedBreakdownBucket[] | 'Insufficient data';
  };
}

const DATE_RANGE_MS: Record<Exclude<AnalyticsDateRangePreset, 'all'>, number> = {
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
  '90d': 90 * 24 * 60 * 60 * 1000,
};

/**
 * Aggregates anonymized events for a single organization within the requested date range,
 * enforcing the k-anonymity minimum sample size (`k >= 3` default) before exposing
 * fine-grained breakdowns or derived conversion percentages.
 */
export function aggregateOrganizationAnalytics(params: {
  organizationId: string;
  dateRange?: AnalyticsDateRangePreset;
  kThreshold?: number;
  nowMs?: number;
  customEvents?: AnonymizedAnalyticsEvent[];
}): OrganizationAggregatedAnalyticsReport {
  const nowMs = params.nowMs ?? Date.now();
  const dateRange = params.dateRange || '30d';
  const kThreshold = Math.max(2, params.kThreshold ?? DEFAULT_K_ANONYMITY_THRESHOLD);
  const sourceEvents = params.customEvents ?? anonymizedEventStore;

  const minTimestampMs =
    dateRange === 'all' ? 0 : nowMs - DATE_RANGE_MS[dateRange];

  const scopedEvents = sourceEvents.filter(
    (e) =>
      e.canonicalOrganizationId === params.organizationId &&
      e.occurredAtMs >= minTimestampMs &&
      e.occurredAtMs <= nowMs
  );

  const counts = {
    opportunityImpressions: 0,
    opportunityClicks: 0,
    opportunitySaves: 0,
    applicationStarted: 0,
    applicationStatusChanged: 0,
    campaignImpressions: 0,
    campaignClicks: 0,
    organizationProfileViews: 0,
    totalObservedEvents: scopedEvents.length,
  };

  const stageCounts = new Map<string, number>();
  const categoryCounts = new Map<string, number>();

  for (const ev of scopedEvents) {
    switch (ev.eventType) {
      case 'opportunity_impression':
        counts.opportunityImpressions++;
        break;
      case 'opportunity_click':
        counts.opportunityClicks++;
        break;
      case 'opportunity_save':
        counts.opportunitySaves++;
        break;
      case 'application_started':
        counts.applicationStarted++;
        break;
      case 'application_status_changed':
        counts.applicationStatusChanged++;
        break;
      case 'campaign_impression':
        counts.campaignImpressions++;
        break;
      case 'campaign_click':
        counts.campaignClicks++;
        break;
      case 'organization_profile_view':
        counts.organizationProfileViews++;
        break;
    }

    if (ev.coarseAcademicStage) {
      stageCounts.set(
        ev.coarseAcademicStage,
        (stageCounts.get(ev.coarseAcademicStage) || 0) + 1
      );
    }
    if (ev.coarseCategory) {
      categoryCounts.set(
        ev.coarseCategory,
        (categoryCounts.get(ev.coarseCategory) || 0) + 1
      );
    }
  }

  // Derived metrics require at least kThreshold denominator observations
  const opportunityClickThroughRatePct: number | 'Insufficient data' =
    counts.opportunityImpressions >= kThreshold
      ? Number(
          (
            (counts.opportunityClicks / counts.opportunityImpressions) *
            100
          ).toFixed(1)
        )
      : 'Insufficient data';

  const campaignClickThroughRatePct: number | 'Insufficient data' =
    counts.campaignImpressions >= kThreshold
      ? Number(
          ((counts.campaignClicks / counts.campaignImpressions) * 100).toFixed(1)
        )
      : 'Insufficient data';

  const saveToImpressionsRatePct: number | 'Insufficient data' =
    counts.opportunityImpressions >= kThreshold
      ? Number(
          ((counts.opportunitySaves / counts.opportunityImpressions) * 100).toFixed(
            1
          )
        )
      : 'Insufficient data';

  // Apply k-anonymity threshold to breakdowns
  const buildBreakdown = (
    map: Map<string, number>
  ): KAnonymizedBreakdownBucket[] | 'Insufficient data' => {
    if (scopedEvents.length < kThreshold || map.size === 0) {
      return 'Insufficient data';
    }
    return Array.from(map.entries()).map(([label, c]) => ({
      label,
      count: c >= kThreshold ? c : 'Insufficient data',
      meetsKThreshold: c >= kThreshold,
    }));
  };

  return {
    organizationId: params.organizationId,
    dateRange,
    kAnonymityThreshold: kThreshold,
    generatedAtIso: new Date(nowMs).toISOString(),
    observedCounts: counts,
    derivedMetrics: {
      opportunityClickThroughRatePct,
      campaignClickThroughRatePct,
      saveToImpressionsRatePct,
    },
    unavailableMetrics: {
      externalOrganizerPortalCompletions:
        'Unavailable (applications are completed on external official portals)',
      individualStudentApplicantIdentities:
        'Unavailable by privacy design (zero student PII is collected or shared)',
    },
    breakdowns: {
      byAcademicStage: buildBreakdown(stageCounts),
      byCategory: buildBreakdown(categoryCounts),
    },
  };
}

export function listRawAnonymizedEventsForTests(): AnonymizedAnalyticsEvent[] {
  return [...anonymizedEventStore];
}

export function resetAnalyticsStoreForTests(): void {
  anonymizedEventStore.length = 0;
  sessionDeduplicationMap.clear();
}
