/**
 * EligibleIQ — Server-Only Official Employer Source Discovery Verifier (C02.03C.01)
 *
 * Read-only bounded verification engine for discovered employer ATS leads.
 * NEVER import this module from client components (uses Node fs/path + secureExternalFetch).
 *
 * Security, Rate-Limiting & Honesty Invariants:
 * - Always uses `secureExternalFetch` (never raw `fetch`).
 * - Offline mode (`verifyLive: false`, default) performs zero network calls and zero Firestore writes.
 * - Live mode enforces strict batch caps (`batchSize <= 25`, `concurrency <= 2`), bounded timeouts,
 *   exponential backoff + jitter, `Retry-After` honoring, immediate abort/defer on repeated 403/429
 *   responses, and zero retries on permanently restricted/401/403 sources.
 * - Rejects HTTP 200 HTML error pages returned for JSON ATS endpoints as `failed_html_unexpected`.
 * - Distinguishes valid empty JSON ATS boards (`passed_empty_board`) from invalid payloads.
 * - NEVER auto-approves, verifies ownership, enables automation, or writes to Firestore `/sources`.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  secureExternalFetch,
  SecureExternalFetchError,
  type DnsResolverFn,
  type PinnedHttpTransportFn,
} from '@/lib/ingestion/secure-external-fetch';
import {
  evaluateLightweightAtsListingPromising,
  type AtsGranularIndiaRelevance,
} from '@/lib/ingestion/ats-eligibility-and-relevance';
import {
  createDiscoveredAtsCandidate,
  DISCOVERED_EMPLOYER_CANDIDATES,
  isSupportedAutomatedAtsProvider,
  stripUtf8BomClientSafe,
  validateEmployerDiscoveryManifest,
  type DiscoveryIndiaRelevanceHint,
  type DiscoveryLifecycleState,
  type DiscoveryVerificationOutcome,
} from '@/lib/ingestion/employer-ats-discovery';
import type { MasterSourceCandidate } from '@/lib/ingestion/master-source-library';

export const MAX_DISCOVERY_VERIFICATION_BATCH_SIZE = 25;
export const MAX_DISCOVERY_VERIFICATION_CONCURRENCY = 2;
export const DEFAULT_DISCOVERY_BATCH_SIZE = 15;
export const DEFAULT_DISCOVERY_TIMEOUT_MS = 10_000;
export const DEFAULT_REPEATED_BLOCK_THRESHOLD = 3;

export interface DiscoveryVerificationFilterOptions {
  provider?: string | null;
  segment?: string | null;
  onlyIndiaRelevant?: boolean;
  onlyUnresolved?: boolean;
  onlyUnsupported?: boolean;
  ids?: string[];
}

export interface DiscoveryCheckpointV1 {
  schemaVersion: 1;
  updatedAt: string;
  completedIds: string[];
  outcomesById: Record<
    string,
    {
      verificationOutcome: DiscoveryVerificationOutcome;
      discoveryLifecycleState: DiscoveryLifecycleState;
      lastVerificationAttemptAt: string;
      totalOpenJobs?: number;
      indiaRelevantJobs?: number;
      failureReason?: string | null;
    }
  >;
  stoppedEarlyReason: string | null;
}

export interface DiscoveryCandidateVerificationItem {
  candidateId: string;
  deterministicSourceId: string;
  organization: string;
  provider: string;
  atsBoardId: string | null;
  employerSegment: string | null;
  discoveryEndpointUrl: string;
  officialWebsiteUrl: string;
  verifyLiveAttempted: boolean;
  skippedReason: string | null;
  httpStatusCode: number | null;
  attempts: number;
  apiSmokeTest: 'not_run' | 'passed' | 'failed';
  verificationOutcome: DiscoveryVerificationOutcome;
  discoveryLifecycleState: DiscoveryLifecycleState;
  lastVerificationAttemptAt: string | null;
  lastSuccessfulApiVerificationAt: string | null;
  totalOpenJobs: number | null;
  indiaRelevantJobs: number | null;
  indiaRelevanceHint: DiscoveryIndiaRelevanceHint | null;
  granularRelevanceCounts: Partial<Record<AtsGranularIndiaRelevance, number>>;
  failureReason: string | null;
  unsupportedProviderReason: string | null;
  permissionStatus: 'prohibited_or_unverified';
  ownerApproved: false;
}

export interface DiscoveryVerificationReport {
  schemaVersion: 1;
  mode: 'offline_manifest_check' | 'live_read_only_probe';
  executedAt: string;
  manifestPath: string | null;
  manifestValidation: {
    valid: boolean;
    errors: string[];
    warnings: string[];
  };
  filters: DiscoveryVerificationFilterOptions;
  bounds: {
    batchSize: number;
    maxRequests: number;
    concurrency: number;
    timeoutMs: number;
    maxRetriesOnTransient: number;
    repeatedBlockThreshold: number;
  };
  counts: {
    totalCandidatesEvaluated: number;
    processedInBatch: number;
    skippedByCheckpoint: number;
    deferredAfterBatchCapOrStop: number;
    liveHttpRequestsIssued: number;
    passedWithOpenings: number;
    passedEmptyBoard: number;
    failedCount: number;
    unsupportedProviderCount: number;
    endpointUnresolvedCount: number;
    blockedOrRateLimitedCount: number;
  };
  stoppedEarlyReason: string | null;
  checkpointPath: string | null;
  firestoreWritesPerformed: 0;
  items: DiscoveryCandidateVerificationItem[];
}

export interface DiscoveryVerifierOptions extends DiscoveryVerificationFilterOptions {
  candidates?: readonly MasterSourceCandidate[];
  manifestFilePath?: string | null;
  verifyLive?: boolean;
  batchSize?: number;
  maxRequests?: number;
  concurrency?: number;
  timeoutMs?: number;
  maxRetriesOnTransient?: number;
  repeatedBlockThreshold?: number;
  checkpointPath?: string | null;
  resumeFromCheckpoint?: boolean;
  nowIso?: string;
  transport?: PinnedHttpTransportFn;
  dnsResolver?: DnsResolverFn;
  sleepFn?: (ms: number) => Promise<void>;
  jitterFn?: () => number;
}

function defaultSleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function loadDiscoveryCheckpoint(filePath: string): DiscoveryCheckpointV1 | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = stripUtf8BomClientSafe(fs.readFileSync(filePath, 'utf8')).trim();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DiscoveryCheckpointV1>;
    if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.completedIds)) {
      return null;
    }
    return {
      schemaVersion: 1,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      completedIds: parsed.completedIds.filter((id): id is string => typeof id === 'string'),
      outcomesById:
        parsed.outcomesById && typeof parsed.outcomesById === 'object' ? parsed.outcomesById : {},
      stoppedEarlyReason:
        typeof parsed.stoppedEarlyReason === 'string' ? parsed.stoppedEarlyReason : null,
    };
  } catch {
    return null;
  }
}

export function saveDiscoveryCheckpoint(
  filePath: string,
  checkpoint: DiscoveryCheckpointV1
): void {
  const resolved = path.resolve(process.cwd(), filePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, JSON.stringify(checkpoint, null, 2), 'utf8');
}

export function filterDiscoveryCandidates(
  candidates: readonly MasterSourceCandidate[],
  filters: DiscoveryVerificationFilterOptions
): MasterSourceCandidate[] {
  const idSet =
    filters.ids && filters.ids.length > 0
      ? new Set(filters.ids.map((id) => id.trim()).filter(Boolean))
      : null;

  return candidates.filter((c) => {
    if (idSet && !idSet.has(c.id) && !idSet.has(c.deterministicSourceId)) {
      return false;
    }
    if (filters.provider) {
      const targetProvider = filters.provider.trim().toLowerCase();
      const candProvider = (c.atsProviderName || c.atsProvider || '').toLowerCase();
      if (candProvider !== targetProvider) return false;
    }
    if (filters.segment) {
      if ((c.employerSegment || '') !== filters.segment.trim()) return false;
    }
    if (filters.onlyIndiaRelevant) {
      const hint = c.indiaRelevanceHint;
      const isIndia =
        c.geographicScope === 'Pan-India' ||
        c.geographicScope === 'Regional (India)' ||
        hint === 'india_based' ||
        hint === 'remote_india' ||
        hint === 'global_remote_india_eligible' ||
        hint === 'international_india_eligible';
      if (!isIndia) return false;
    }
    if (filters.onlyUnresolved) {
      const isUnresolved =
        c.endpointConfidence === 'homepage_only_unresolved' ||
        c.discoveryLifecycleState === 'discovered_endpoint_unresolved' ||
        c.atsProviderName === 'custom_portal' ||
        c.atsProviderName === 'unknown';
      if (!isUnresolved) return false;
    }
    if (filters.onlyUnsupported) {
      if (isSupportedAutomatedAtsProvider(c.atsProviderName || c.atsProvider)) {
        return false;
      }
    }
    return true;
  });
}

function isHtmlPayload(contentTypeHeader: string | undefined, bodyText: string): boolean {
  const ct = (contentTypeHeader || '').toLowerCase();
  const trimmed = bodyText.trimStart().toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/xhtml+xml')) {
    return true;
  }
  if (
    trimmed.startsWith('<!doctype html') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<head') ||
    trimmed.startsWith('<body') ||
    trimmed.startsWith('<?xml')
  ) {
    return true;
  }
  return false;
}

interface ParsedAtsBoardPayload {
  ok: boolean;
  reason?: string;
  listings: Array<{
    title: string;
    primaryLocation: string | null;
    secondaryLocations: string[];
    isRemoteHint: boolean | null;
  }>;
}

function parseAtsBoardListingsJson(provider: string, bodyText: string): ParsedAtsBoardPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyText);
  } catch (err) {
    return {
      ok: false,
      reason: `Invalid JSON response from ${provider} endpoint: ${err instanceof Error ? err.message : String(err)}`,
      listings: [],
    };
  }

  if (provider === 'greenhouse') {
    if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as { jobs?: unknown }).jobs)) {
      return {
        ok: false,
        reason: 'Greenhouse payload is missing required "jobs" array.',
        listings: [],
      };
    }
    const jobs = (parsed as { jobs: Array<Record<string, unknown>> }).jobs;
    return {
      ok: true,
      listings: jobs.map((j) => {
        const locObj = j.location as { name?: unknown } | undefined;
        return {
          title: typeof j.title === 'string' ? j.title : '',
          primaryLocation: typeof locObj?.name === 'string' ? locObj.name : null,
          secondaryLocations: [],
          isRemoteHint: null,
        };
      }),
    };
  }

  if (provider === 'lever') {
    if (!Array.isArray(parsed)) {
      return {
        ok: false,
        reason: 'Lever postings payload must be a JSON array.',
        listings: [],
      };
    }
    const jobs = parsed as Array<Record<string, unknown>>;
    return {
      ok: true,
      listings: jobs.map((j) => {
        const cats = (j.categories || {}) as Record<string, unknown>;
        const primaryLoc = typeof cats.location === 'string' ? cats.location : null;
        const allLocs = Array.isArray(cats.allLocations)
          ? cats.allLocations.filter((l): l is string => typeof l === 'string')
          : [];
        const workplaceType = typeof j.workplaceType === 'string' ? j.workplaceType : '';
        return {
          title: typeof j.text === 'string' ? j.text : '',
          primaryLocation: primaryLoc,
          secondaryLocations: allLocs,
          isRemoteHint: workplaceType === 'remote' ? true : null,
        };
      }),
    };
  }

  if (provider === 'ashby') {
    if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as { jobs?: unknown }).jobs)) {
      return {
        ok: false,
        reason: 'Ashby job-board payload is missing required "jobs" array.',
        listings: [],
      };
    }
    const jobs = (parsed as { jobs: Array<Record<string, unknown>> }).jobs;
    return {
      ok: true,
      listings: jobs.map((j) => {
        const secRaw = Array.isArray(j.secondaryLocations) ? j.secondaryLocations : [];
        const secLocs = secRaw
          .map((item) =>
            typeof item === 'string'
              ? item
              : item && typeof item === 'object' && typeof (item as { location?: unknown }).location === 'string'
                ? (item as { location: string }).location
                : null
          )
          .filter((x): x is string => Boolean(x));
        return {
          title: typeof j.title === 'string' ? j.title : '',
          primaryLocation: typeof j.location === 'string' ? j.location : null,
          secondaryLocations: secLocs,
          isRemoteHint: typeof j.isRemote === 'boolean' ? j.isRemote : null,
        };
      }),
    };
  }

  return {
    ok: false,
    reason: `Unsupported ATS parser for provider "${provider}".`,
    listings: [],
  };
}

export async function verifyDiscoveredEmployerSources(
  options: DiscoveryVerifierOptions = {}
): Promise<DiscoveryVerificationReport> {
  const nowIso = options.nowIso ?? new Date().toISOString();
  const verifyLive = Boolean(options.verifyLive);
  const batchSize = Math.max(
    1,
    Math.min(options.batchSize ?? DEFAULT_DISCOVERY_BATCH_SIZE, MAX_DISCOVERY_VERIFICATION_BATCH_SIZE)
  );
  const maxRequests = Math.max(1, Math.min(options.maxRequests ?? batchSize * 2, 50));
  const concurrency = Math.max(
    1,
    Math.min(options.concurrency ?? 1, MAX_DISCOVERY_VERIFICATION_CONCURRENCY)
  );
  const timeoutMs = Math.max(1000, Math.min(options.timeoutMs ?? DEFAULT_DISCOVERY_TIMEOUT_MS, 20_000));
  const maxRetriesOnTransient = Math.max(0, Math.min(options.maxRetriesOnTransient ?? 2, 3));
  const repeatedBlockThreshold = Math.max(1, options.repeatedBlockThreshold ?? DEFAULT_REPEATED_BLOCK_THRESHOLD);
  const sleepFn = options.sleepFn ?? defaultSleep;
  const jitterFn = options.jitterFn ?? Math.random;

  let manifestValidation: DiscoveryVerificationReport['manifestValidation'] = {
    valid: true,
    errors: [],
    warnings: [],
  };
  let sourceCandidates: readonly MasterSourceCandidate[];

  if (options.candidates) {
    sourceCandidates = options.candidates;
  } else if (options.manifestFilePath) {
    const resolvedManifestPath = path.resolve(process.cwd(), options.manifestFilePath);
    const rawText = fs.readFileSync(resolvedManifestPath, 'utf8');
    const validated = validateEmployerDiscoveryManifest(rawText);
    manifestValidation = {
      valid: validated.valid,
      errors: validated.errors,
      warnings: validated.warnings,
    };
    if (!validated.valid || !validated.manifest) {
      throw new Error(
        `Invalid discovery manifest "${options.manifestFilePath}": ${validated.errors.join(' ')}`
      );
    }
    sourceCandidates = validated.manifest.entries.map((entry) =>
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
  } else {
    sourceCandidates = DISCOVERED_EMPLOYER_CANDIDATES;
  }

  const filtered = filterDiscoveryCandidates(sourceCandidates, options);
  const checkpoint =
    options.checkpointPath && options.resumeFromCheckpoint
      ? loadDiscoveryCheckpoint(options.checkpointPath)
      : null;
  const alreadyCompleted = new Set<string>(checkpoint?.completedIds || []);

  const items: DiscoveryCandidateVerificationItem[] = [];
  let skippedByCheckpoint = 0;
  let deferredAfterBatchCapOrStop = 0;
  let liveHttpRequestsIssued = 0;
  let consecutiveOrTotalBlocks = 0;
  let stoppedEarlyReason: string | null = null;

  const queue: MasterSourceCandidate[] = [];
  for (const cand of filtered) {
    if (alreadyCompleted.has(cand.id)) {
      skippedByCheckpoint += 1;
      continue;
    }
    if (verifyLive && queue.length >= batchSize) {
      deferredAfterBatchCapOrStop += 1;
      continue;
    }
    queue.push(cand);
  }

  const processCandidate = async (
    cand: MasterSourceCandidate
  ): Promise<DiscoveryCandidateVerificationItem> => {
    const providerSlug = cand.atsProviderName || cand.atsProvider || 'unknown';
    const isUnresolved =
      cand.endpointConfidence === 'homepage_only_unresolved' ||
      cand.discoveryLifecycleState === 'discovered_endpoint_unresolved' ||
      providerSlug === 'custom_portal' ||
      providerSlug === 'unknown';
    const isRestrictedOrProhibited =
      cand.discoveryLifecycleState === 'restricted_or_prohibited' ||
      cand.accessRestrictions?.toLowerCase().includes('permanently prohibited');

    if (isRestrictedOrProhibited) {
      return {
        candidateId: cand.id,
        deterministicSourceId: cand.deterministicSourceId,
        organization: cand.organization,
        provider: providerSlug,
        atsBoardId: cand.atsBoardId ?? null,
        employerSegment: cand.employerSegment ?? null,
        discoveryEndpointUrl: cand.officialDiscoveryUrl,
        officialWebsiteUrl: cand.officialWebsiteUrl,
        verifyLiveAttempted: false,
        skippedReason: 'Source is marked restricted_or_prohibited and is never retried.',
        httpStatusCode: null,
        attempts: 0,
        apiSmokeTest: 'failed',
        verificationOutcome: 'failed_blocked_403_429',
        discoveryLifecycleState: 'restricted_or_prohibited',
        lastVerificationAttemptAt: cand.lastVerificationAttemptAt ?? null,
        lastSuccessfulApiVerificationAt: null,
        totalOpenJobs: null,
        indiaRelevantJobs: null,
        indiaRelevanceHint: cand.indiaRelevanceHint ?? null,
        granularRelevanceCounts: {},
        failureReason: cand.failureReason || 'Restricted or prohibited source.',
        unsupportedProviderReason: cand.unsupportedProviderReason ?? null,
        permissionStatus: 'prohibited_or_unverified',
        ownerApproved: false,
      };
    }

    if (isUnresolved) {
      return {
        candidateId: cand.id,
        deterministicSourceId: cand.deterministicSourceId,
        organization: cand.organization,
        provider: providerSlug,
        atsBoardId: cand.atsBoardId ?? null,
        employerSegment: cand.employerSegment ?? null,
        discoveryEndpointUrl: cand.officialDiscoveryUrl,
        officialWebsiteUrl: cand.officialWebsiteUrl,
        verifyLiveAttempted: false,
        skippedReason: 'Official career portal discovered; structured ATS endpoint unresolved.',
        httpStatusCode: null,
        attempts: 0,
        apiSmokeTest: 'not_run',
        verificationOutcome: 'endpoint_unresolved',
        discoveryLifecycleState: 'discovered_endpoint_unresolved',
        lastVerificationAttemptAt: cand.lastVerificationAttemptAt ?? null,
        lastSuccessfulApiVerificationAt: null,
        totalOpenJobs: null,
        indiaRelevantJobs: null,
        indiaRelevanceHint: cand.indiaRelevanceHint ?? null,
        granularRelevanceCounts: {},
        failureReason: null,
        unsupportedProviderReason: cand.unsupportedProviderReason ?? null,
        permissionStatus: 'prohibited_or_unverified',
        ownerApproved: false,
      };
    }

    if (!isSupportedAutomatedAtsProvider(providerSlug)) {
      return {
        candidateId: cand.id,
        deterministicSourceId: cand.deterministicSourceId,
        organization: cand.organization,
        provider: providerSlug,
        atsBoardId: cand.atsBoardId ?? null,
        employerSegment: cand.employerSegment ?? null,
        discoveryEndpointUrl: cand.officialDiscoveryUrl,
        officialWebsiteUrl: cand.officialWebsiteUrl,
        verifyLiveAttempted: false,
        skippedReason: 'Unsupported automated ATS provider tracked honestly as manual / link-only.',
        httpStatusCode: null,
        attempts: 0,
        apiSmokeTest: 'not_run',
        verificationOutcome: 'unsupported_provider',
        discoveryLifecycleState: 'unsupported_provider',
        lastVerificationAttemptAt: cand.lastVerificationAttemptAt ?? null,
        lastSuccessfulApiVerificationAt: null,
        totalOpenJobs: null,
        indiaRelevantJobs: null,
        indiaRelevanceHint: cand.indiaRelevanceHint ?? null,
        granularRelevanceCounts: {},
        failureReason: null,
        unsupportedProviderReason:
          cand.unsupportedProviderReason ||
          `Provider "${providerSlug}" does not have a supported automated connector yet.`,
        permissionStatus: 'prohibited_or_unverified',
        ownerApproved: false,
      };
    }

    if (!verifyLive) {
      return {
        candidateId: cand.id,
        deterministicSourceId: cand.deterministicSourceId,
        organization: cand.organization,
        provider: providerSlug,
        atsBoardId: cand.atsBoardId ?? null,
        employerSegment: cand.employerSegment ?? null,
        discoveryEndpointUrl: cand.officialDiscoveryUrl,
        officialWebsiteUrl: cand.officialWebsiteUrl,
        verifyLiveAttempted: false,
        skippedReason: 'Offline validation only (--verify-live not enabled).',
        httpStatusCode: null,
        attempts: 0,
        apiSmokeTest:
          cand.verificationOutcome === 'passed_with_openings' ||
          cand.verificationOutcome === 'passed_empty_board'
            ? 'passed'
            : cand.verificationOutcome?.startsWith('failed_')
              ? 'failed'
              : 'not_run',
        verificationOutcome: cand.verificationOutcome || 'not_run',
        discoveryLifecycleState: cand.discoveryLifecycleState || 'discovered_lead_unverified',
        lastVerificationAttemptAt: cand.lastVerificationAttemptAt ?? null,
        lastSuccessfulApiVerificationAt: cand.lastSuccessfulApiVerificationAt ?? null,
        totalOpenJobs: cand.liveVerifiedSnapshot?.totalOpenJobs ?? null,
        indiaRelevantJobs: cand.liveVerifiedSnapshot?.indiaRelevantJobs ?? null,
        indiaRelevanceHint: cand.indiaRelevanceHint ?? null,
        granularRelevanceCounts: {},
        failureReason: cand.failureReason ?? null,
        unsupportedProviderReason: null,
        permissionStatus: 'prohibited_or_unverified',
        ownerApproved: false,
      };
    }

    if (stoppedEarlyReason) {
      deferredAfterBatchCapOrStop += 1;
      return {
        candidateId: cand.id,
        deterministicSourceId: cand.deterministicSourceId,
        organization: cand.organization,
        provider: providerSlug,
        atsBoardId: cand.atsBoardId ?? null,
        employerSegment: cand.employerSegment ?? null,
        discoveryEndpointUrl: cand.officialDiscoveryUrl,
        officialWebsiteUrl: cand.officialWebsiteUrl,
        verifyLiveAttempted: false,
        skippedReason: `Deferred cleanly: ${stoppedEarlyReason}`,
        httpStatusCode: null,
        attempts: 0,
        apiSmokeTest: 'not_run',
        verificationOutcome: 'not_run',
        discoveryLifecycleState: 'temporarily_unavailable',
        lastVerificationAttemptAt: nowIso,
        lastSuccessfulApiVerificationAt: null,
        totalOpenJobs: null,
        indiaRelevantJobs: null,
        indiaRelevanceHint: cand.indiaRelevanceHint ?? null,
        granularRelevanceCounts: {},
        failureReason: stoppedEarlyReason,
        unsupportedProviderReason: null,
        permissionStatus: 'prohibited_or_unverified',
        ownerApproved: false,
      };
    }

    let attempts = 0;
    let lastStatusCode: number | null = null;
    let lastErrorReason: string | null = null;

    while (attempts <= maxRetriesOnTransient) {
      if (liveHttpRequestsIssued >= maxRequests) {
        stoppedEarlyReason = `Reached maxRequests budget (${maxRequests}).`;
        return {
          candidateId: cand.id,
          deterministicSourceId: cand.deterministicSourceId,
          organization: cand.organization,
          provider: providerSlug,
          atsBoardId: cand.atsBoardId ?? null,
          employerSegment: cand.employerSegment ?? null,
          discoveryEndpointUrl: cand.officialDiscoveryUrl,
          officialWebsiteUrl: cand.officialWebsiteUrl,
          verifyLiveAttempted: attempts > 0,
          skippedReason: stoppedEarlyReason,
          httpStatusCode: lastStatusCode,
          attempts,
          apiSmokeTest: 'not_run',
          verificationOutcome: 'not_run',
          discoveryLifecycleState: 'temporarily_unavailable',
          lastVerificationAttemptAt: nowIso,
          lastSuccessfulApiVerificationAt: null,
          totalOpenJobs: null,
          indiaRelevantJobs: null,
          indiaRelevanceHint: cand.indiaRelevanceHint ?? null,
          granularRelevanceCounts: {},
          failureReason: stoppedEarlyReason,
          unsupportedProviderReason: null,
          permissionStatus: 'prohibited_or_unverified',
          ownerApproved: false,
        };
      }

      attempts += 1;
      liveHttpRequestsIssued += 1;

      try {
        const res = await secureExternalFetch(cand.officialDiscoveryUrl, {
          method: 'GET',
          allowedDomains: cand.allowedDomains,
          allowedPaths: cand.allowedPaths,
          timeoutMs,
          requireHttps: true,
          headers: { accept: 'application/json' },
          transport: options.transport,
          dnsResolver: options.dnsResolver,
        });

        lastStatusCode = res.statusCode;

        // Upstream 401/403 block or CAPTCHA/paywall -> never retry 401/403, increment block counter
        if (res.statusCode === 401 || res.statusCode === 403 || res.accessRestrictionDetected) {
          consecutiveOrTotalBlocks += 1;
          if (consecutiveOrTotalBlocks >= repeatedBlockThreshold && !stoppedEarlyReason) {
            stoppedEarlyReason = `Repeated upstream 403/429 or access block detected (${consecutiveOrTotalBlocks} responses); halting remaining batch.`;
          }
          return {
            candidateId: cand.id,
            deterministicSourceId: cand.deterministicSourceId,
            organization: cand.organization,
            provider: providerSlug,
            atsBoardId: cand.atsBoardId ?? null,
            employerSegment: cand.employerSegment ?? null,
            discoveryEndpointUrl: cand.officialDiscoveryUrl,
            officialWebsiteUrl: cand.officialWebsiteUrl,
            verifyLiveAttempted: true,
            skippedReason: null,
            httpStatusCode: res.statusCode,
            attempts,
            apiSmokeTest: 'failed',
            verificationOutcome: 'failed_blocked_403_429',
            discoveryLifecycleState: 'api_smoke_failed',
            lastVerificationAttemptAt: nowIso,
            lastSuccessfulApiVerificationAt: null,
            totalOpenJobs: null,
            indiaRelevantJobs: null,
            indiaRelevanceHint: cand.indiaRelevanceHint ?? null,
            granularRelevanceCounts: {},
            failureReason:
              res.accessRestrictionReason || `HTTP ${res.statusCode} access restricted.`,
            unsupportedProviderReason: null,
            permissionStatus: 'prohibited_or_unverified',
            ownerApproved: false,
          };
        }

        // Rate limited 429 or transient 5xx -> retry with Retry-After or exponential backoff + jitter
        const isTransientHttp =
          res.statusCode === 429 ||
          res.statusCode === 500 ||
          res.statusCode === 502 ||
          res.statusCode === 503 ||
          res.statusCode === 504;

        if (isTransientHttp) {
          if (res.statusCode === 429) {
            consecutiveOrTotalBlocks += 1;
            if (consecutiveOrTotalBlocks >= repeatedBlockThreshold && !stoppedEarlyReason) {
              stoppedEarlyReason = `Repeated upstream HTTP 429/403 rate limits (${consecutiveOrTotalBlocks}); pausing batch cleanly.`;
              return {
                candidateId: cand.id,
                deterministicSourceId: cand.deterministicSourceId,
                organization: cand.organization,
                provider: providerSlug,
                atsBoardId: cand.atsBoardId ?? null,
                employerSegment: cand.employerSegment ?? null,
                discoveryEndpointUrl: cand.officialDiscoveryUrl,
                officialWebsiteUrl: cand.officialWebsiteUrl,
                verifyLiveAttempted: true,
                skippedReason: null,
                httpStatusCode: res.statusCode,
                attempts,
                apiSmokeTest: 'failed',
                verificationOutcome: 'failed_blocked_403_429',
                discoveryLifecycleState: 'temporarily_unavailable',
                lastVerificationAttemptAt: nowIso,
                lastSuccessfulApiVerificationAt: null,
                totalOpenJobs: null,
                indiaRelevantJobs: null,
                indiaRelevanceHint: cand.indiaRelevanceHint ?? null,
                granularRelevanceCounts: {},
                failureReason: stoppedEarlyReason,
                unsupportedProviderReason: null,
                permissionStatus: 'prohibited_or_unverified',
                ownerApproved: false,
              };
            }
          }

          lastErrorReason = `Transient HTTP ${res.statusCode} from ${cand.officialDiscoveryUrl}.`;
          if (attempts <= maxRetriesOnTransient && liveHttpRequestsIssued < maxRequests) {
            const expBackoffMs = 300 * Math.pow(2, attempts - 1) + Math.round(jitterFn() * 150);
            const waitMs = Math.min(
              10_000,
              Math.max(expBackoffMs, res.retryAfterMs ?? 0)
            );
            await sleepFn(waitMs);
            continue;
          }

          return {
            candidateId: cand.id,
            deterministicSourceId: cand.deterministicSourceId,
            organization: cand.organization,
            provider: providerSlug,
            atsBoardId: cand.atsBoardId ?? null,
            employerSegment: cand.employerSegment ?? null,
            discoveryEndpointUrl: cand.officialDiscoveryUrl,
            officialWebsiteUrl: cand.officialWebsiteUrl,
            verifyLiveAttempted: true,
            skippedReason: null,
            httpStatusCode: res.statusCode,
            attempts,
            apiSmokeTest: 'failed',
            verificationOutcome:
              res.statusCode === 429 ? 'failed_blocked_403_429' : 'failed_http_error',
            discoveryLifecycleState: 'temporarily_unavailable',
            lastVerificationAttemptAt: nowIso,
            lastSuccessfulApiVerificationAt: null,
            totalOpenJobs: null,
            indiaRelevantJobs: null,
            indiaRelevanceHint: cand.indiaRelevanceHint ?? null,
            granularRelevanceCounts: {},
            failureReason: lastErrorReason,
            unsupportedProviderReason: null,
            permissionStatus: 'prohibited_or_unverified',
            ownerApproved: false,
          };
        }

        if (res.statusCode < 200 || res.statusCode >= 300) {
          return {
            candidateId: cand.id,
            deterministicSourceId: cand.deterministicSourceId,
            organization: cand.organization,
            provider: providerSlug,
            atsBoardId: cand.atsBoardId ?? null,
            employerSegment: cand.employerSegment ?? null,
            discoveryEndpointUrl: cand.officialDiscoveryUrl,
            officialWebsiteUrl: cand.officialWebsiteUrl,
            verifyLiveAttempted: true,
            skippedReason: null,
            httpStatusCode: res.statusCode,
            attempts,
            apiSmokeTest: 'failed',
            verificationOutcome: 'failed_http_error',
            discoveryLifecycleState: 'api_smoke_failed',
            lastVerificationAttemptAt: nowIso,
            lastSuccessfulApiVerificationAt: null,
            totalOpenJobs: null,
            indiaRelevantJobs: null,
            indiaRelevanceHint: cand.indiaRelevanceHint ?? null,
            granularRelevanceCounts: {},
            failureReason: `Upstream returned HTTP ${res.statusCode}.`,
            unsupportedProviderReason: null,
            permissionStatus: 'prohibited_or_unverified',
            ownerApproved: false,
          };
        }

        // Reject HTTP 200 HTML pages returned for JSON ATS API endpoints
        if (isHtmlPayload(res.headers['content-type'], res.bodyText)) {
          return {
            candidateId: cand.id,
            deterministicSourceId: cand.deterministicSourceId,
            organization: cand.organization,
            provider: providerSlug,
            atsBoardId: cand.atsBoardId ?? null,
            employerSegment: cand.employerSegment ?? null,
            discoveryEndpointUrl: cand.officialDiscoveryUrl,
            officialWebsiteUrl: cand.officialWebsiteUrl,
            verifyLiveAttempted: true,
            skippedReason: null,
            httpStatusCode: res.statusCode,
            attempts,
            apiSmokeTest: 'failed',
            verificationOutcome: 'failed_html_unexpected',
            discoveryLifecycleState: 'api_smoke_failed',
            lastVerificationAttemptAt: nowIso,
            lastSuccessfulApiVerificationAt: null,
            totalOpenJobs: null,
            indiaRelevantJobs: null,
            indiaRelevanceHint: cand.indiaRelevanceHint ?? null,
            granularRelevanceCounts: {},
            failureReason:
              'Endpoint returned HTTP 200 HTML content instead of expected ATS JSON payload.',
            unsupportedProviderReason: null,
            permissionStatus: 'prohibited_or_unverified',
            ownerApproved: false,
          };
        }

        const parsedBoard = parseAtsBoardListingsJson(providerSlug, res.bodyText);
        if (!parsedBoard.ok) {
          return {
            candidateId: cand.id,
            deterministicSourceId: cand.deterministicSourceId,
            organization: cand.organization,
            provider: providerSlug,
            atsBoardId: cand.atsBoardId ?? null,
            employerSegment: cand.employerSegment ?? null,
            discoveryEndpointUrl: cand.officialDiscoveryUrl,
            officialWebsiteUrl: cand.officialWebsiteUrl,
            verifyLiveAttempted: true,
            skippedReason: null,
            httpStatusCode: res.statusCode,
            attempts,
            apiSmokeTest: 'failed',
            verificationOutcome: 'failed_invalid_payload',
            discoveryLifecycleState: 'api_smoke_failed',
            lastVerificationAttemptAt: nowIso,
            lastSuccessfulApiVerificationAt: null,
            totalOpenJobs: null,
            indiaRelevantJobs: null,
            indiaRelevanceHint: cand.indiaRelevanceHint ?? null,
            granularRelevanceCounts: {},
            failureReason: parsedBoard.reason || 'Malformed ATS JSON payload.',
            unsupportedProviderReason: null,
            permissionStatus: 'prohibited_or_unverified',
            ownerApproved: false,
          };
        }

        // Valid ATS JSON feed! Classify open jobs safely.
        const totalOpenJobs = parsedBoard.listings.length;
        let indiaRelevantJobs = 0;
        const granularCounts: Partial<Record<AtsGranularIndiaRelevance, number>> = {};

        for (const job of parsedBoard.listings) {
          const evalRes = evaluateLightweightAtsListingPromising({
            title: job.title,
            primaryLocation: job.primaryLocation,
            secondaryLocations: job.secondaryLocations,
            isRemoteHint: job.isRemoteHint,
          });
          granularCounts[evalRes.granularIndiaRelevance] =
            (granularCounts[evalRes.granularIndiaRelevance] || 0) + 1;
          if (evalRes.promising) {
            indiaRelevantJobs += 1;
          }
        }

        const outcome: DiscoveryVerificationOutcome =
          totalOpenJobs === 0 ? 'passed_empty_board' : 'passed_with_openings';

        return {
          candidateId: cand.id,
          deterministicSourceId: cand.deterministicSourceId,
          organization: cand.organization,
          provider: providerSlug,
          atsBoardId: cand.atsBoardId ?? null,
          employerSegment: cand.employerSegment ?? null,
          discoveryEndpointUrl: cand.officialDiscoveryUrl,
          officialWebsiteUrl: cand.officialWebsiteUrl,
          verifyLiveAttempted: true,
          skippedReason: null,
          httpStatusCode: res.statusCode,
          attempts,
          apiSmokeTest: 'passed',
          verificationOutcome: outcome,
          discoveryLifecycleState: 'api_smoke_passed_unapproved',
          lastVerificationAttemptAt: nowIso,
          lastSuccessfulApiVerificationAt: nowIso,
          totalOpenJobs,
          indiaRelevantJobs,
          indiaRelevanceHint: cand.indiaRelevanceHint ?? null,
          granularRelevanceCounts: granularCounts,
          failureReason: null,
          unsupportedProviderReason: null,
          permissionStatus: 'prohibited_or_unverified',
          ownerApproved: false,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        lastErrorReason = message;
        const retryableError =
          err instanceof SecureExternalFetchError &&
          (err.code === 'TIMEOUT' || err.code === 'NETWORK_ERROR' || err.code === 'DNS_RESOLUTION_FAILED');

        if (retryableError && attempts <= maxRetriesOnTransient && liveHttpRequestsIssued < maxRequests) {
          const waitMs = Math.min(
            10_000,
            300 * Math.pow(2, attempts - 1) + Math.round(jitterFn() * 150)
          );
          await sleepFn(waitMs);
          continue;
        }

        return {
          candidateId: cand.id,
          deterministicSourceId: cand.deterministicSourceId,
          organization: cand.organization,
          provider: providerSlug,
          atsBoardId: cand.atsBoardId ?? null,
          employerSegment: cand.employerSegment ?? null,
          discoveryEndpointUrl: cand.officialDiscoveryUrl,
          officialWebsiteUrl: cand.officialWebsiteUrl,
          verifyLiveAttempted: true,
          skippedReason: null,
          httpStatusCode: lastStatusCode,
          attempts,
          apiSmokeTest: 'failed',
          verificationOutcome: 'failed_network_or_timeout',
          discoveryLifecycleState: 'api_smoke_failed',
          lastVerificationAttemptAt: nowIso,
          lastSuccessfulApiVerificationAt: null,
          totalOpenJobs: null,
          indiaRelevantJobs: null,
          indiaRelevanceHint: cand.indiaRelevanceHint ?? null,
          granularRelevanceCounts: {},
          failureReason: message,
          unsupportedProviderReason: null,
          permissionStatus: 'prohibited_or_unverified',
          ownerApproved: false,
        };
      }
    }

    return {
      candidateId: cand.id,
      deterministicSourceId: cand.deterministicSourceId,
      organization: cand.organization,
      provider: providerSlug,
      atsBoardId: cand.atsBoardId ?? null,
      employerSegment: cand.employerSegment ?? null,
      discoveryEndpointUrl: cand.officialDiscoveryUrl,
      officialWebsiteUrl: cand.officialWebsiteUrl,
      verifyLiveAttempted: true,
      skippedReason: null,
      httpStatusCode: lastStatusCode,
      attempts,
      apiSmokeTest: 'failed',
      verificationOutcome: 'failed_network_or_timeout',
      discoveryLifecycleState: 'api_smoke_failed',
      lastVerificationAttemptAt: nowIso,
      lastSuccessfulApiVerificationAt: null,
      totalOpenJobs: null,
      indiaRelevantJobs: null,
      indiaRelevanceHint: cand.indiaRelevanceHint ?? null,
      granularRelevanceCounts: {},
      failureReason: lastErrorReason || 'Verification attempts exhausted.',
      unsupportedProviderReason: null,
      permissionStatus: 'prohibited_or_unverified',
      ownerApproved: false,
    };
  };

  // Run bounded concurrency worker pool (capped at MAX_DISCOVERY_VERIFICATION_CONCURRENCY = 2)
  let nextIdx = 0;
  const worker = async () => {
    while (nextIdx < queue.length) {
      const idx = nextIdx;
      nextIdx += 1;
      const res = await processCandidate(queue[idx]);
      items[idx] = res;
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, queue.length)) }, worker));

  const nextOutcomes = { ...(checkpoint?.outcomesById || {}) };
  const nextCompleted = new Set<string>(checkpoint?.completedIds || []);
  for (const item of items) {
    if (!item) continue;
    if (
      verifyLive &&
      item.verificationOutcome !== 'not_run' &&
      !item.skippedReason?.startsWith('Deferred')
    ) {
      nextCompleted.add(item.candidateId);
    }
    nextOutcomes[item.candidateId] = {
      verificationOutcome: item.verificationOutcome,
      discoveryLifecycleState: item.discoveryLifecycleState,
      lastVerificationAttemptAt: item.lastVerificationAttemptAt || nowIso,
      ...(item.totalOpenJobs !== null ? { totalOpenJobs: item.totalOpenJobs } : {}),
      ...(item.indiaRelevantJobs !== null ? { indiaRelevantJobs: item.indiaRelevantJobs } : {}),
      failureReason: item.failureReason,
    };
  }

  if (options.checkpointPath) {
    saveDiscoveryCheckpoint(options.checkpointPath, {
      schemaVersion: 1,
      updatedAt: nowIso,
      completedIds: Array.from(nextCompleted),
      outcomesById: nextOutcomes,
      stoppedEarlyReason,
    });
  }

  const passedWithOpenings = items.filter((i) => i.verificationOutcome === 'passed_with_openings').length;
  const passedEmptyBoard = items.filter((i) => i.verificationOutcome === 'passed_empty_board').length;
  const unsupportedProviderCount = items.filter(
    (i) => i.verificationOutcome === 'unsupported_provider'
  ).length;
  const endpointUnresolvedCount = items.filter(
    (i) => i.verificationOutcome === 'endpoint_unresolved'
  ).length;
  const blockedOrRateLimitedCount = items.filter(
    (i) => i.verificationOutcome === 'failed_blocked_403_429'
  ).length;
  const failedCount = items.filter(
    (i) =>
      i.verificationOutcome === 'failed_html_unexpected' ||
      i.verificationOutcome === 'failed_http_error' ||
      i.verificationOutcome === 'failed_network_or_timeout' ||
      i.verificationOutcome === 'failed_blocked_403_429' ||
      i.verificationOutcome === 'failed_invalid_payload'
  ).length;

  return {
    schemaVersion: 1,
    mode: verifyLive ? 'live_read_only_probe' : 'offline_manifest_check',
    executedAt: nowIso,
    manifestPath: options.manifestFilePath ?? null,
    manifestValidation,
    filters: {
      provider: options.provider ?? null,
      segment: options.segment ?? null,
      onlyIndiaRelevant: Boolean(options.onlyIndiaRelevant),
      onlyUnresolved: Boolean(options.onlyUnresolved),
      onlyUnsupported: Boolean(options.onlyUnsupported),
      ids: options.ids ?? [],
    },
    bounds: {
      batchSize,
      maxRequests,
      concurrency,
      timeoutMs,
      maxRetriesOnTransient,
      repeatedBlockThreshold,
    },
    counts: {
      totalCandidatesEvaluated: filtered.length,
      processedInBatch: items.length,
      skippedByCheckpoint,
      deferredAfterBatchCapOrStop,
      liveHttpRequestsIssued,
      passedWithOpenings,
      passedEmptyBoard,
      failedCount,
      unsupportedProviderCount,
      endpointUnresolvedCount,
      blockedOrRateLimitedCount,
    },
    stoppedEarlyReason,
    checkpointPath: options.checkpointPath ?? null,
    firestoreWritesPerformed: 0,
    items,
  };
}

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function formatDiscoveryVerificationReportAsCsv(
  report: DiscoveryVerificationReport
): string {
  const header = [
    'candidateId',
    'organization',
    'provider',
    'atsBoardId',
    'employerSegment',
    'discoveryLifecycleState',
    'verificationOutcome',
    'apiSmokeTest',
    'httpStatusCode',
    'totalOpenJobs',
    'indiaRelevantJobs',
    'indiaRelevanceHint',
    'permissionStatus',
    'ownerApproved',
    'discoveryEndpointUrl',
    'officialWebsiteUrl',
    'failureReason',
    'unsupportedProviderReason',
  ].join(',');

  const rows = report.items.map((item) =>
    [
      escapeCsvCell(item.candidateId),
      escapeCsvCell(item.organization),
      escapeCsvCell(item.provider),
      escapeCsvCell(item.atsBoardId),
      escapeCsvCell(item.employerSegment),
      escapeCsvCell(item.discoveryLifecycleState),
      escapeCsvCell(item.verificationOutcome),
      escapeCsvCell(item.apiSmokeTest),
      escapeCsvCell(item.httpStatusCode),
      escapeCsvCell(item.totalOpenJobs),
      escapeCsvCell(item.indiaRelevantJobs),
      escapeCsvCell(item.indiaRelevanceHint),
      escapeCsvCell(item.permissionStatus),
      escapeCsvCell(item.ownerApproved),
      escapeCsvCell(item.discoveryEndpointUrl),
      escapeCsvCell(item.officialWebsiteUrl),
      escapeCsvCell(item.failureReason),
      escapeCsvCell(item.unsupportedProviderReason),
    ].join(',')
  );

  return [header, ...rows].join('\n');
}
