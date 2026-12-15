/**
 * Authoritative Firestore Source Governance Operations (D06.03)
 *
 * Replaces process-local in-memory source mutations and browser-local source registries
 * with durable Firestore `/sources/{sourceId}` persistence and `/adminAuditLogs` records.
 *
 * Security & Governance Invariants:
 * - Never auto-activates newly registered sources.
 * - Never approves a source based solely on HTTP 200 reachability.
 * - Re-validates SSRF allowlists, permitted domains/paths, permission basis, and robots.txt.
 * - Requires re-verification whenever an Active/Degraded source changes its domain,
 *   endpoint URL, or acquisition method.
 */

import { randomUUID } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import { cleanText } from '@/lib/ingestion/normalization';
import {
  computeDeterministicSourceId,
  detectDuplicateSourceRegistration,
  detectSuspiciousSourceRedirect,
  normalizeSourceDomainAndUrl,
  validateApprovedSourceForFetch,
  validateSourceVerificationRequirements,
  type SourceAcquisitionClassification,
  type SourceAcquisitionMethod,
  type SourceEndpointConfidence,
  type SourceHealthState,
  type SourceLifecycleState,
  type SourcePermissionStatus,
  type SourceRegistryRecord,
  type SourceTaxonomyCategorySlug,
  type SourceVerificationStatus,
} from '@/lib/ingestion/source-registry';
import {
  MASTER_SOURCE_CANDIDATES,
  getMasterSourceCandidateById,
  matchMasterCandidateToDurableSources,
  type MasterSourceCandidate,
  type MasterSourceCandidateGroup,
} from '@/lib/ingestion/master-source-library';
import {
  validateSafeIngestionUrl,
} from '@/lib/ingestion/connectors/ssrf-and-robots-guard';
import type {
  ConnectorType,
  SourceConnectorConfig,
} from '@/lib/ingestion/connectors/connector-registry';
import {
  assertValidFirestoreDocId,
  createSourceIfAbsentInFirestore,
  DurableIngestionStoreError,
  getSourceFromFirestore,
  listSourcesFromFirestore,
  upsertSourceInFirestore,
  type DurableSourceDocument,
} from '@/lib/ingestion/durable-firestore-store';
import { getPlatformSettingsForBackend } from '@/lib/backend/settings/platform-settings-store';
import type { OpportunityCategory } from '@/lib/opportunities-data';

export interface DurableGovernanceActor {
  uid: string;
  email: string;
  adminRole: string;
}

export interface RegisterDurableSourceInput {
  name: string;
  sourceCategory: SourceTaxonomyCategorySlug;
  ingestionMethod: SourceAcquisitionMethod;
  officialWebsiteUrl: string;
  sourceEndpointUrl: string;
  ownerOrganizationId?: string | null;
  allowedDomains?: string[];
  allowedPaths?: string[];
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
  submitForVerificationImmediately?: boolean;
  deterministicSourceId?: string;
  masterCandidateId?: string | null;
  candidateGroup?: string | null;
  acquisitionClassification?: SourceAcquisitionClassification | null;
  endpointConfidence?: SourceEndpointConfidence | null;
  accessRestrictions?: string | null;
  connectorConfig?: Partial<SourceConnectorConfig>;
}

export interface UpdateDurableSourceInput {
  sourceId: string;
  name?: string;
  sourceCategory?: SourceTaxonomyCategorySlug;
  ingestionMethod?: SourceAcquisitionMethod;
  officialWebsiteUrl?: string;
  sourceEndpointUrl?: string;
  ownerOrganizationId?: string | null;
  allowedDomains?: string[];
  allowedPaths?: string[];
  countryOrRegionScope?: 'Pan-India' | 'Regional (India)' | 'Global (Open to India)';
  opportunityCategoriesSupported?: OpportunityCategory[];
  educationLevelsSupported?: string[];
  permissionStatus?: SourcePermissionStatus;
  permissionBasis?: string;
  robotsTxtStatus?: SourceRegistryRecord['robotsTxtStatus'];
  termsNotes?: string;
  attributionRequirement?: string;
  evidenceUrls?: string[];
  pollingIntervalMinutes?: number;
  rateLimitPerMinute?: number;
  timeoutMs?: number;
  maxRecordsPerRun?: number;
  connectorConfig?: Partial<SourceConnectorConfig>;
  reason?: string;
}

export interface VerifyAndActivateDurableSourceInput {
  sourceId: string;
  verificationNotes: string;
  robotsTxtStatus?: SourceRegistryRecord['robotsTxtStatus'];
  evidenceUrls?: string[];
  termsNotes?: string;
}

export interface TransitionDurableSourceLifecycleInput {
  sourceId: string;
  targetState: SourceLifecycleState;
  reason: string;
}

function getDbOrThrow(dbOverride?: Firestore | null): Firestore {
  const db = dbOverride === undefined ? getFirebaseAdminFirestore() : dbOverride;
  if (!db) {
    throw new DurableIngestionStoreError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      'Authoritative Firestore source storage is unavailable.',
      503
    );
  }
  return db;
}

export function defaultConnectorTypeForMethod(
  method: SourceAcquisitionMethod
): ConnectorType {
  switch (method) {
    case 'official_api':
    case 'authorized_partner_feed':
      return 'official_api';
    case 'rss_atom_feed':
      return 'rss_atom_feed';
    case 'permitted_public_web_crawler':
      return 'permitted_web_crawler';
    case 'manual_submission':
    case 'organization_portal_submission':
    case 'admin_created':
    default:
      return 'manual_and_org_submission';
  }
}

function sanitizeDomains(
  domains: string[] | undefined,
  requiredDomains: string[]
): string[] {
  const normalized = [
    ...requiredDomains,
    ...(domains || []),
  ]
    .map((d) =>
      String(d || '')
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/\/.*$/, '')
        .replace(/^www\./, '')
    )
    .filter((d) => d.length >= 3 && d.includes('.') && !/\s/.test(d));
  return Array.from(new Set(normalized));
}

function sanitizeAllowedPaths(paths: string[] | undefined): string[] | undefined {
  if (!paths || paths.length === 0) return undefined;
  const cleaned = paths
    .map((p) => String(p || '').trim())
    .filter(Boolean)
    .map((p) => (p.startsWith('/') ? p : `/${p}`));
  return cleaned.length > 0 ? Array.from(new Set(cleaned)) : undefined;
}

function validateEvidenceUrls(urls: string[] | undefined): {
  validUrls: string[];
  errors: string[];
} {
  const validUrls: string[] = [];
  const errors: string[] = [];
  for (const raw of urls || []) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        errors.push(`Evidence URL "${trimmed}" must use http or https.`);
      } else {
        validUrls.push(parsed.toString());
      }
    } catch {
      errors.push(`Evidence URL "${trimmed}" is not a valid URL.`);
    }
  }
  return { validUrls: Array.from(new Set(validUrls)), errors };
}

function validateOperationalBounds(params: {
  pollingIntervalMinutes: number;
  rateLimitPerMinute: number;
  timeoutMs: number;
  maxRecordsPerRun: number;
}): string[] {
  const errors: string[] = [];
  if (
    !Number.isFinite(params.pollingIntervalMinutes) ||
    params.pollingIntervalMinutes < 5 ||
    params.pollingIntervalMinutes > 43_200
  ) {
    errors.push('Polling interval must be between 5 and 43200 minutes.');
  }
  if (
    !Number.isFinite(params.rateLimitPerMinute) ||
    params.rateLimitPerMinute < 1 ||
    params.rateLimitPerMinute > 120
  ) {
    errors.push('Rate limit must be between 1 and 120 requests per minute.');
  }
  if (
    !Number.isFinite(params.timeoutMs) ||
    params.timeoutMs < 500 ||
    params.timeoutMs > 30_000
  ) {
    errors.push('Request timeout must be between 500 and 30000 ms.');
  }
  if (
    !Number.isFinite(params.maxRecordsPerRun) ||
    params.maxRecordsPerRun < 1 ||
    params.maxRecordsPerRun > 500
  ) {
    errors.push('Maximum records per run must be between 1 and 500.');
  }
  return errors;
}

function buildConnectorConfigForSource(params: {
  sourceId: string;
  ingestionMethod: SourceAcquisitionMethod;
  endpointUrl: string;
  existing?: SourceConnectorConfig;
  override?: Partial<SourceConnectorConfig>;
}): SourceConnectorConfig {
  const connectorType =
    params.override?.connectorType ||
    params.existing?.connectorType ||
    defaultConnectorTypeForMethod(params.ingestionMethod);

  const authMode = params.override?.authMode || params.existing?.authMode || 'none';
  const secretEnvVarName =
    authMode === 'none'
      ? undefined
      : cleanText(
          params.override?.secretEnvVarName ??
            params.existing?.secretEnvVarName ??
            ''
        ) || undefined;

  return {
    id: params.existing?.id || params.override?.id || `connector-${params.sourceId}`,
    sourceId: params.sourceId,
    connectorType,
    endpointUrl: cleanText(params.override?.endpointUrl || params.endpointUrl),
    httpMethod: params.override?.httpMethod || params.existing?.httpMethod || 'GET',
    authMode,
    ...(secretEnvVarName ? { secretEnvVarName } : {}),
    paginationConfig:
      params.override?.paginationConfig ??
      params.existing?.paginationConfig ??
      (connectorType === 'official_api'
        ? { mode: 'cursor', maxPages: 3 }
        : { mode: 'none', maxPages: 1 }),
    fieldMapping: params.override?.fieldMapping ?? params.existing?.fieldMapping,
    crawlPolicy:
      params.override?.crawlPolicy ??
      params.existing?.crawlPolicy ?? {
        requireRobotsTxt: connectorType === 'permitted_web_crawler',
        maxDepth: 1,
        maxResponseBytes:
          connectorType === 'greenhouse_job_board'
            ? 4 * 1024 * 1024
            : connectorType === 'permitted_web_crawler'
              ? 512 * 1024
              : 2 * 1024 * 1024,
      },
    geminiExtractionEnabled:
      params.override?.geminiExtractionEnabled ??
      params.existing?.geminiExtractionEnabled ??
      false,
    isEnabled: params.override?.isEnabled ?? params.existing?.isEnabled ?? true,
  };
}

async function recordSourceAuditLog(params: {
  db: Firestore;
  actor: DurableGovernanceActor;
  action: string;
  sourceId: string;
  sourceLabel: string;
  previousState?: string;
  newState: string;
  reason: string;
  timestamp: string;
}): Promise<string> {
  const auditEventId = `aud-${randomUUID()}`;
  await params.db.collection('adminAuditLogs').doc(auditEventId).set({
    id: auditEventId,
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    actorRole: params.actor.adminRole,
    action: params.action,
    targetEntityType: 'source',
    targetEntityId: params.sourceId,
    targetLabel: params.sourceLabel,
    previousState: params.previousState ?? null,
    newState: params.newState,
    reason: params.reason,
    timestamp: params.timestamp,
  });
  return auditEventId;
}

export async function registerDurableSourceServer(
  actor: DurableGovernanceActor,
  input: RegisterDurableSourceInput,
  options: { db?: Firestore | null; nowIso?: string } = {}
): Promise<{ source: DurableSourceDocument; auditEventId: string }> {
  const db = getDbOrThrow(options.db);
  const nowIso = options.nowIso ?? new Date().toISOString();
  const errors: string[] = [];

  const cleanedName = cleanText(input.name);
  if (cleanedName.length < 3) {
    errors.push('Source name must be at least 3 characters.');
  }

  const webNorm = normalizeSourceDomainAndUrl(input.officialWebsiteUrl);
  const endNorm = normalizeSourceDomainAndUrl(input.sourceEndpointUrl);
  if (!webNorm.isValid) {
    errors.push(webNorm.error || 'Invalid official website URL.');
  }
  if (!endNorm.isValid) {
    errors.push(endNorm.error || 'Invalid source endpoint URL.');
  }

  if (
    !Array.isArray(input.opportunityCategoriesSupported) ||
    input.opportunityCategoriesSupported.length === 0
  ) {
    errors.push('Select at least one supported opportunity category.');
  }

  const { settings: platformSettings } = await getPlatformSettingsForBackend({ db });

  const pollingIntervalMinutes = Math.round(
    Number(
      input.pollingIntervalMinutes ??
        platformSettings.ingestion.defaultPollingIntervalMinutes
    )
  );
  const rateLimitPerMinute = Math.round(Number(input.rateLimitPerMinute ?? 10));
  const timeoutMs = Math.round(
    Number(input.timeoutMs ?? platformSettings.ingestion.httpProbeTimeoutMs)
  );
  const maxRecordsPerRun = Math.round(
    Number(input.maxRecordsPerRun ?? platformSettings.ingestion.maxRecordsPerSource)
  );

  errors.push(
    ...validateOperationalBounds({
      pollingIntervalMinutes,
      rateLimitPerMinute,
      timeoutMs,
      maxRecordsPerRun,
    })
  );

  const evidenceCheck = validateEvidenceUrls(input.evidenceUrls);
  errors.push(...evidenceCheck.errors);

  const allowedDomains = sanitizeDomains(input.allowedDomains, [
    webNorm.canonicalDomain,
    endNorm.canonicalDomain,
  ]);
  const allowedPaths = sanitizeAllowedPaths(input.allowedPaths);

  if (endNorm.isValid) {
    const ssrfCheck = validateSafeIngestionUrl(endNorm.canonicalUrl, {
      allowedDomains,
      allowedPaths,
    });
    if (!ssrfCheck.safe) {
      errors.push(`Source endpoint failed SSRF/allowlist validation: ${ssrfCheck.blockedReason}`);
    }
  }

  const redirectCheck = detectSuspiciousSourceRedirect({
    officialWebsiteUrl: input.officialWebsiteUrl,
    sourceEndpointUrl: input.sourceEndpointUrl,
    allowedDomains,
  });
  if (redirectCheck.suspicious) {
    errors.push(...redirectCheck.reasons);
  }

  const deterministicId = input.deterministicSourceId
    ? assertValidFirestoreDocId(input.deterministicSourceId, 'deterministicSourceId')
    : computeDeterministicSourceId({
        candidateId: input.masterCandidateId,
        name: cleanedName,
        canonicalEndpointUrl: endNorm.isValid ? endNorm.canonicalUrl : input.sourceEndpointUrl,
      });

  const existingSources = await listSourcesFromFirestore({ db, limit: 250 });
  const dupCheck = detectDuplicateSourceRegistration(
    {
      id: deterministicId,
      masterCandidateId: input.masterCandidateId,
      name: cleanedName,
      officialWebsiteUrl: input.officialWebsiteUrl,
      sourceEndpointUrl: input.sourceEndpointUrl,
    },
    existingSources,
    { checkSameIdConflict: true }
  );
  if (dupCheck.isDuplicate) {
    errors.push(
      `Duplicate source detected: ${dupCheck.conflictingSources
        .map((c) => `${c.sourceName} (${c.reason})`)
        .join('; ')}`
    );
  }

  if (errors.length > 0) {
    throw new DurableIngestionStoreError('VALIDATION_ERROR', errors.join(' '), 400);
  }

  const slug = cleanedName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  const id = deterministicId;

  const submitForVerification = Boolean(input.submitForVerificationImmediately);
  const initialLifecycle: SourceLifecycleState = submitForVerification
    ? 'Pending Verification'
    : 'Draft';

  const connectorConfig = buildConnectorConfigForSource({
    sourceId: id,
    ingestionMethod: input.ingestionMethod,
    endpointUrl: endNorm.canonicalUrl,
    override: input.connectorConfig,
  });

  const record: DurableSourceDocument = {
    id,
    name: cleanedName,
    slug,
    sourceType: input.sourceCategory,
    sourceCategory: input.sourceCategory,
    ingestionMethod: input.ingestionMethod,
    ownerOrganizationId: input.ownerOrganizationId || null,
    officialWebsiteUrl: webNorm.canonicalUrl,
    sourceEndpointUrl: endNorm.canonicalUrl,
    canonicalDomain: webNorm.canonicalDomain,
    allowedDomains,
    ...(allowedPaths ? { allowedPaths } : {}),
    countryOrRegionScope: input.countryOrRegionScope || 'Pan-India',
    opportunityCategoriesSupported: input.opportunityCategoriesSupported,
    educationLevelsSupported:
      input.educationLevelsSupported && input.educationLevelsSupported.length > 0
        ? input.educationLevelsSupported
        : ['Undergraduate', 'Postgraduate', 'Recent Graduate'],
    permissionStatus: input.permissionStatus,
    permissionBasis: cleanText(input.permissionBasis),
    robotsTxtStatus: input.robotsTxtStatus || 'unverified',
    termsNotes: cleanText(input.termsNotes || ''),
    attributionRequirement:
      cleanText(input.attributionRequirement || '') ||
      `Cite ${cleanedName} (${webNorm.canonicalDomain}) and link to official portal.`,
    evidenceUrls: evidenceCheck.validUrls,
    verificationStatus: submitForVerification ? 'pending_verification' : 'unverified',
    lifecycleState: initialLifecycle,
    healthStatus: 'never_checked',
    freshnessStatus: 'unchecked',
    pollingIntervalMinutes,
    rateLimitPerMinute,
    timeoutMs,
    maxRecordsPerRun,
    lastSyncAt: null,
    lastSuccessAt: null,
    lastErrorAt: null,
    lastErrorSummary: null,
    consecutiveFailures: 0,
    createdBy: actor.email,
    verifiedBy: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    ...(input.masterCandidateId ? { masterCandidateId: input.masterCandidateId } : {}),
    ...(input.candidateGroup ? { candidateGroup: input.candidateGroup } : {}),
    ...(input.acquisitionClassification
      ? { acquisitionClassification: input.acquisitionClassification }
      : {}),
    ...(input.endpointConfidence ? { endpointConfidence: input.endpointConfidence } : {}),
    ...(input.accessRestrictions ? { accessRestrictions: cleanText(input.accessRestrictions) } : {}),
    connectorConfig,
  };

  const writeRes = await createSourceIfAbsentInFirestore(record, { db });
  if (!writeRes.created) {
    throw new DurableIngestionStoreError(
      'VALIDATION_ERROR',
      `Duplicate source ID "${writeRes.source.id}" already exists ("${writeRes.source.name}"). Existing configuration was preserved without overwriting.`,
      409
    );
  }

  const saved = writeRes.source;
  const auditEventId = await recordSourceAuditLog({
    db,
    actor,
    action: 'durable_source_registered',
    sourceId: saved.id,
    sourceLabel: `${saved.name} (${saved.canonicalDomain})`,
    newState: saved.lifecycleState,
    reason: `Registered official source in ${saved.lifecycleState} state via ${saved.ingestionMethod}.`,
    timestamp: nowIso,
  });

  return { source: saved, auditEventId };
}

export interface OnboardMasterCandidateInput {
  candidateId: string;
  submitForVerificationImmediately?: boolean;
}

export interface OnboardMasterCandidateResult {
  created: boolean;
  alreadyRegistered: boolean;
  preservedExisting: boolean;
  matchBasis: string | null;
  source: DurableSourceDocument;
  auditEventId: string | null;
}

/**
 * Idempotently onboards an authoritative C01.02 Master Source Library candidate into
 * Firestore `/sources/{sourceId}`.
 *
 * Guarantees:
 * - Resolves candidate metadata strictly from the server-side `MASTER_SOURCE_CANDIDATES` catalogue.
 * - Checks existing Firestore `/sources` by deterministic ID, `masterCandidateId`, endpoint URL,
 *   domain+path, and source name. If matched, returns immediately WITHOUT modifying or overwriting
 *   existing verified or configured records.
 * - Initializes newly onboarded candidates strictly in `Draft` or `Pending Verification`
 *   with `permissionStatus: 'prohibited_or_unverified'`. Never auto-activates ingestion.
 */
export async function onboardMasterCandidateDurableServer(
  actor: DurableGovernanceActor,
  input: OnboardMasterCandidateInput,
  options: { db?: Firestore | null; nowIso?: string } = {}
): Promise<OnboardMasterCandidateResult> {
  const db = getDbOrThrow(options.db);
  const nowIso = options.nowIso ?? new Date().toISOString();

  const candidate = getMasterSourceCandidateById(input.candidateId);
  if (!candidate) {
    throw new DurableIngestionStoreError(
      'VALIDATION_ERROR',
      `Master Source Library candidate "${input.candidateId}" was not found.`,
      400
    );
  }

  const existingSources = await listSourcesFromFirestore({ db, limit: 250 });
  const existingMatch = matchMasterCandidateToDurableSources(candidate, existingSources);
  if (existingMatch.status !== 'unregistered') {
    return {
      created: false,
      alreadyRegistered: true,
      preservedExisting: true,
      matchBasis: existingMatch.matchBasis,
      source: existingMatch.matchedSource,
      auditEventId: null,
    };
  }

  const webNorm = normalizeSourceDomainAndUrl(candidate.officialWebsiteUrl);
  const endNorm = normalizeSourceDomainAndUrl(candidate.officialDiscoveryUrl);
  if (!webNorm.isValid || !endNorm.isValid) {
    throw new DurableIngestionStoreError(
      'VALIDATION_ERROR',
      `Candidate "${candidate.id}" failed URL normalization checks.`,
      400
    );
  }

  const allowedDomains = sanitizeDomains(candidate.allowedDomains, [
    webNorm.canonicalDomain,
    endNorm.canonicalDomain,
  ]);
  const allowedPaths = sanitizeAllowedPaths(candidate.allowedPaths);

  const ssrfCheck = validateSafeIngestionUrl(endNorm.canonicalUrl, {
    allowedDomains,
    allowedPaths,
  });
  if (!ssrfCheck.safe) {
    throw new DurableIngestionStoreError(
      'VALIDATION_ERROR',
      `Candidate endpoint failed SSRF/allowlist validation: ${ssrfCheck.blockedReason}`,
      400
    );
  }

  const redirectCheck = detectSuspiciousSourceRedirect({
    officialWebsiteUrl: candidate.officialWebsiteUrl,
    sourceEndpointUrl: candidate.officialDiscoveryUrl,
    allowedDomains,
  });
  if (redirectCheck.suspicious) {
    throw new DurableIngestionStoreError(
      'VALIDATION_ERROR',
      redirectCheck.reasons.join(' '),
      400
    );
  }

  const { settings: platformSettings } = await getPlatformSettingsForBackend({ db });
  const submitForVerification = Boolean(input.submitForVerificationImmediately);
  const initialLifecycle: SourceLifecycleState = submitForVerification
    ? 'Pending Verification'
    : 'Draft';

  const connectorConfig = buildConnectorConfigForSource({
    sourceId: candidate.deterministicSourceId,
    ingestionMethod: candidate.expectedAcquisitionMethod,
    endpointUrl: endNorm.canonicalUrl,
    override: {
      isEnabled: false,
      crawlPolicy: {
        requireRobotsTxt: true,
        maxDepth: 1,
        maxResponseBytes: 512 * 1024,
      },
    },
  });

  const slug = candidate.id
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

  const record: DurableSourceDocument = {
    id: candidate.deterministicSourceId,
    name: candidate.sourceName,
    slug,
    sourceType: candidate.sourceCategory,
    sourceCategory: candidate.sourceCategory,
    ingestionMethod: candidate.expectedAcquisitionMethod,
    ownerOrganizationId: null,
    officialWebsiteUrl: webNorm.canonicalUrl,
    sourceEndpointUrl: endNorm.canonicalUrl,
    canonicalDomain: webNorm.canonicalDomain,
    allowedDomains,
    ...(allowedPaths ? { allowedPaths } : {}),
    countryOrRegionScope: candidate.geographicScope,
    opportunityCategoriesSupported: candidate.supportedOpportunityCategories,
    educationLevelsSupported: ['Undergraduate', 'Postgraduate', 'Recent Graduate'],
    permissionStatus: 'prohibited_or_unverified',
    permissionBasis: cleanText(
      `UNVERIFIED MASTER LIBRARY CANDIDATE (${candidate.id}): ${candidate.onboardingNotes}`
    ),
    robotsTxtStatus: candidate.robotsTxtStatus,
    termsNotes: cleanText(candidate.accessRestrictions),
    attributionRequirement: `Cite ${candidate.organization} (${webNorm.canonicalDomain}) and link directly to the canonical official notice URL.`,
    evidenceUrls: candidate.evidenceUrls,
    verificationStatus: submitForVerification ? 'pending_verification' : 'unverified',
    lifecycleState: initialLifecycle,
    healthStatus: 'never_checked',
    freshnessStatus: 'unchecked',
    pollingIntervalMinutes: candidate.recommendedPollingIntervalMinutes,
    rateLimitPerMinute: 6,
    timeoutMs: Math.round(Number(platformSettings.ingestion.httpProbeTimeoutMs) || 8000),
    maxRecordsPerRun: Math.min(50, Math.round(Number(platformSettings.ingestion.maxRecordsPerSource) || 50)),
    lastSyncAt: null,
    lastSuccessAt: null,
    lastErrorAt: null,
    lastErrorSummary: null,
    consecutiveFailures: 0,
    createdBy: actor.email,
    verifiedBy: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    masterCandidateId: candidate.id,
    candidateGroup: candidate.candidateGroup,
    acquisitionClassification: candidate.acquisitionClassification,
    endpointConfidence: candidate.endpointConfidence,
    accessRestrictions: cleanText(candidate.accessRestrictions),
    connectorConfig,
  };

  const writeRes = await createSourceIfAbsentInFirestore(record, { db });
  if (!writeRes.created) {
    return {
      created: false,
      alreadyRegistered: true,
      preservedExisting: true,
      matchBasis: 'deterministic_id',
      source: writeRes.source,
      auditEventId: null,
    };
  }

  const auditEventId = await recordSourceAuditLog({
    db,
    actor,
    action: 'master_candidate_onboarded',
    sourceId: writeRes.source.id,
    sourceLabel: `${writeRes.source.name} (${writeRes.source.canonicalDomain})`,
    newState: writeRes.source.lifecycleState,
    reason: `Idempotently onboarded C01.02 Master Library candidate "${candidate.id}" into ${writeRes.source.lifecycleState} (permission audit still required).`,
    timestamp: nowIso,
  });

  return {
    created: true,
    alreadyRegistered: false,
    preservedExisting: false,
    matchBasis: null,
    source: writeRes.source,
    auditEventId,
  };
}

export interface MasterSourceBatchOnboardingInput {
  candidateIds?: string[];
  candidateGroup?: MasterSourceCandidateGroup | 'all';
  onboardAllEligible?: boolean;
  submitForVerificationImmediately?: boolean;
}

export interface MasterSourceBatchPreviewItem {
  candidateId: string;
  deterministicSourceId: string;
  sourceName: string;
  organization: string;
  candidateGroup: MasterSourceCandidateGroup;
  acquisitionClassification: SourceAcquisitionClassification;
  endpointConfidence: SourceEndpointConfidence;
  status: 'will_create' | 'duplicate_skipped' | 'validation_failed';
  matchBasis?: string | null;
  existingSourceId?: string | null;
  existingLifecycleState?: SourceLifecycleState | null;
  reason?: string;
}

export interface MasterSourceBatchPreviewResult {
  totalSelected: number;
  willCreateCount: number;
  duplicateSkippedCount: number;
  validationFailedCount: number;
  targetLifecycleState: 'Draft' | 'Pending Verification';
  byAcquisitionClassification: Record<string, number>;
  items: MasterSourceBatchPreviewItem[];
}

export interface MasterSourceBatchApplyResult {
  totalSelected: number;
  createdCount: number;
  skippedDuplicateCount: number;
  failedCount: number;
  targetLifecycleState: 'Draft' | 'Pending Verification';
  createdSourceIds: string[];
  skippedDuplicates: Array<{
    candidateId: string;
    existingSourceId: string;
    matchBasis: string | null;
  }>;
  failures: Array<{
    candidateId: string;
    reason: string;
  }>;
  auditEventId: string | null;
}

function resolveBatchCandidates(
  input: MasterSourceBatchOnboardingInput
): MasterSourceCandidate[] {
  if (Array.isArray(input.candidateIds) && input.candidateIds.length > 0) {
    const seen = new Set<string>();
    const resolved: MasterSourceCandidate[] = [];
    for (const rawId of input.candidateIds) {
      const id = String(rawId || '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const found = getMasterSourceCandidateById(id);
      if (found) resolved.push(found);
    }
    return resolved;
  }

  if (input.candidateGroup && input.candidateGroup !== 'all') {
    return MASTER_SOURCE_CANDIDATES.filter(
      (c) => c.candidateGroup === input.candidateGroup
    );
  }

  if (input.onboardAllEligible) {
    return [...MASTER_SOURCE_CANDIDATES];
  }

  return [];
}

function buildMasterCandidateDurableDoc(params: {
  candidate: MasterSourceCandidate;
  actorEmail: string;
  nowIso: string;
  submitForVerification: boolean;
  httpProbeTimeoutMs: number;
  maxRecordsPerSource: number;
}): { ok: true; record: DurableSourceDocument } | { ok: false; reason: string } {
  const {
    candidate,
    actorEmail,
    nowIso,
    submitForVerification,
    httpProbeTimeoutMs,
    maxRecordsPerSource,
  } = params;

  const webNorm = normalizeSourceDomainAndUrl(candidate.officialWebsiteUrl);
  const endNorm = normalizeSourceDomainAndUrl(candidate.officialDiscoveryUrl);
  if (!webNorm.isValid || !endNorm.isValid) {
    return {
      ok: false,
      reason: `Candidate "${candidate.id}" failed URL normalization checks.`,
    };
  }

  const allowedDomains = sanitizeDomains(candidate.allowedDomains, [
    webNorm.canonicalDomain,
    endNorm.canonicalDomain,
  ]);
  const allowedPaths = sanitizeAllowedPaths(candidate.allowedPaths);

  const ssrfCheck = validateSafeIngestionUrl(endNorm.canonicalUrl, {
    allowedDomains,
    allowedPaths,
  });
  if (!ssrfCheck.safe) {
    return {
      ok: false,
      reason: `Candidate endpoint failed SSRF/allowlist validation: ${ssrfCheck.blockedReason}`,
    };
  }

  const redirectCheck = detectSuspiciousSourceRedirect({
    officialWebsiteUrl: candidate.officialWebsiteUrl,
    sourceEndpointUrl: candidate.officialDiscoveryUrl,
    allowedDomains,
  });
  if (redirectCheck.suspicious) {
    return { ok: false, reason: redirectCheck.reasons.join(' ') };
  }

  const initialLifecycle: SourceLifecycleState = submitForVerification
    ? 'Pending Verification'
    : 'Draft';

  const connectorConfig = buildConnectorConfigForSource({
    sourceId: candidate.deterministicSourceId,
    ingestionMethod: candidate.expectedAcquisitionMethod,
    endpointUrl: endNorm.canonicalUrl,
    override: {
      isEnabled: false,
      crawlPolicy: {
        requireRobotsTxt: true,
        maxDepth: 1,
        maxResponseBytes: 512 * 1024,
      },
    },
  });

  const slug = candidate.id
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

  const record: DurableSourceDocument = {
    id: candidate.deterministicSourceId,
    name: candidate.sourceName,
    slug,
    sourceType: candidate.sourceCategory,
    sourceCategory: candidate.sourceCategory,
    ingestionMethod: candidate.expectedAcquisitionMethod,
    ownerOrganizationId: null,
    officialWebsiteUrl: webNorm.canonicalUrl,
    sourceEndpointUrl: endNorm.canonicalUrl,
    canonicalDomain: webNorm.canonicalDomain,
    allowedDomains,
    ...(allowedPaths ? { allowedPaths } : {}),
    countryOrRegionScope: candidate.geographicScope,
    opportunityCategoriesSupported: candidate.supportedOpportunityCategories,
    educationLevelsSupported: ['Undergraduate', 'Postgraduate', 'Recent Graduate'],
    permissionStatus: 'prohibited_or_unverified',
    permissionBasis: cleanText(
      `UNVERIFIED MASTER LIBRARY CANDIDATE (${candidate.id}): ${candidate.onboardingNotes}`
    ),
    robotsTxtStatus: candidate.robotsTxtStatus,
    termsNotes: cleanText(candidate.accessRestrictions),
    attributionRequirement: `Cite ${candidate.organization} (${webNorm.canonicalDomain}) and link directly to the canonical official notice URL.`,
    evidenceUrls: candidate.evidenceUrls,
    verificationStatus: submitForVerification ? 'pending_verification' : 'unverified',
    lifecycleState: initialLifecycle,
    healthStatus: 'never_checked',
    freshnessStatus: 'unchecked',
    pollingIntervalMinutes: candidate.recommendedPollingIntervalMinutes,
    rateLimitPerMinute: 6,
    timeoutMs: Math.round(httpProbeTimeoutMs || 8000),
    maxRecordsPerRun: Math.min(50, Math.round(maxRecordsPerSource || 50)),
    lastSyncAt: null,
    lastSuccessAt: null,
    lastErrorAt: null,
    lastErrorSummary: null,
    consecutiveFailures: 0,
    createdBy: actorEmail,
    verifiedBy: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    masterCandidateId: candidate.id,
    candidateGroup: candidate.candidateGroup,
    acquisitionClassification: candidate.acquisitionClassification,
    endpointConfidence: candidate.endpointConfidence,
    accessRestrictions: cleanText(candidate.accessRestrictions),
    connectorConfig,
  };

  return { ok: true, record };
}

/**
 * Dry-run duplicate and validation preview for Master Official Source Library batch onboarding.
 * Performs zero Firestore writes.
 */
export async function previewMasterSourceBatchOnboardingServer(
  input: MasterSourceBatchOnboardingInput,
  options: { db?: Firestore | null } = {}
): Promise<MasterSourceBatchPreviewResult> {
  const db = getDbOrThrow(options.db);
  const selected = resolveBatchCandidates(input);
  const existingSources = await listSourcesFromFirestore({ db, limit: 350 });
  const targetLifecycleState: 'Draft' | 'Pending Verification' =
    input.submitForVerificationImmediately ? 'Pending Verification' : 'Draft';

  const items: MasterSourceBatchPreviewItem[] = [];
  const byAcquisitionClassification: Record<string, number> = {};
  let willCreateCount = 0;
  let duplicateSkippedCount = 0;
  let validationFailedCount = 0;

  for (const candidate of selected) {
    byAcquisitionClassification[candidate.acquisitionClassification] =
      (byAcquisitionClassification[candidate.acquisitionClassification] || 0) + 1;

    const match = matchMasterCandidateToDurableSources(candidate, existingSources);
    if (match.status !== 'unregistered') {
      duplicateSkippedCount += 1;
      items.push({
        candidateId: candidate.id,
        deterministicSourceId: candidate.deterministicSourceId,
        sourceName: candidate.sourceName,
        organization: candidate.organization,
        candidateGroup: candidate.candidateGroup,
        acquisitionClassification: candidate.acquisitionClassification,
        endpointConfidence: candidate.endpointConfidence,
        status: 'duplicate_skipped',
        matchBasis: match.matchBasis,
        existingSourceId: match.matchedSource.id,
        existingLifecycleState: match.matchedSource.lifecycleState,
      });
      continue;
    }

    const built = buildMasterCandidateDurableDoc({
      candidate,
      actorEmail: 'preview@eligibleiq.in',
      nowIso: new Date().toISOString(),
      submitForVerification: Boolean(input.submitForVerificationImmediately),
      httpProbeTimeoutMs: 8000,
      maxRecordsPerSource: 50,
    });

    if (!built.ok) {
      validationFailedCount += 1;
      items.push({
        candidateId: candidate.id,
        deterministicSourceId: candidate.deterministicSourceId,
        sourceName: candidate.sourceName,
        organization: candidate.organization,
        candidateGroup: candidate.candidateGroup,
        acquisitionClassification: candidate.acquisitionClassification,
        endpointConfidence: candidate.endpointConfidence,
        status: 'validation_failed',
        reason: built.reason,
      });
      continue;
    }

    willCreateCount += 1;
    items.push({
      candidateId: candidate.id,
      deterministicSourceId: candidate.deterministicSourceId,
      sourceName: candidate.sourceName,
      organization: candidate.organization,
      candidateGroup: candidate.candidateGroup,
      acquisitionClassification: candidate.acquisitionClassification,
      endpointConfidence: candidate.endpointConfidence,
      status: 'will_create',
    });
  }

  return {
    totalSelected: selected.length,
    willCreateCount,
    duplicateSkippedCount,
    validationFailedCount,
    targetLifecycleState,
    byAcquisitionClassification,
    items,
  };
}

/**
 * Authorized, idempotent batch onboarding of Master Official Source Library candidates
 * into Firestore `/sources`. All created sources start in `Draft` or `Pending Verification`
 * with `permissionStatus: 'prohibited_or_unverified'` and disabled connectors.
 * Existing sources are never overwritten.
 */
export async function onboardMasterCandidatesBatchDurableServer(
  actor: DurableGovernanceActor,
  input: MasterSourceBatchOnboardingInput,
  options: { db?: Firestore | null; nowIso?: string } = {}
): Promise<MasterSourceBatchApplyResult> {
  const db = getDbOrThrow(options.db);
  const nowIso = options.nowIso ?? new Date().toISOString();
  const selected = resolveBatchCandidates(input);
  if (selected.length === 0) {
    throw new DurableIngestionStoreError(
      'VALIDATION_ERROR',
      'No valid Master Source Library candidates were selected for batch onboarding.',
      400
    );
  }

  const existingSources = await listSourcesFromFirestore({ db, limit: 350 });
  const { settings: platformSettings } = await getPlatformSettingsForBackend({ db });
  const submitForVerification = Boolean(input.submitForVerificationImmediately);
  const targetLifecycleState: 'Draft' | 'Pending Verification' = submitForVerification
    ? 'Pending Verification'
    : 'Draft';

  const createdSourceIds: string[] = [];
  const skippedDuplicates: MasterSourceBatchApplyResult['skippedDuplicates'] = [];
  const failures: MasterSourceBatchApplyResult['failures'] = [];

  for (const candidate of selected) {
    const match = matchMasterCandidateToDurableSources(candidate, existingSources);
    if (match.status !== 'unregistered') {
      skippedDuplicates.push({
        candidateId: candidate.id,
        existingSourceId: match.matchedSource.id,
        matchBasis: match.matchBasis,
      });
      continue;
    }

    const built = buildMasterCandidateDurableDoc({
      candidate,
      actorEmail: actor.email,
      nowIso,
      submitForVerification,
      httpProbeTimeoutMs: Number(platformSettings.ingestion.httpProbeTimeoutMs) || 8000,
      maxRecordsPerSource: Number(platformSettings.ingestion.maxRecordsPerSource) || 50,
    });

    if (!built.ok) {
      failures.push({
        candidateId: candidate.id,
        reason: built.reason,
      });
      continue;
    }

    try {
      const writeRes = await createSourceIfAbsentInFirestore(built.record, { db });
      if (!writeRes.created) {
        skippedDuplicates.push({
          candidateId: candidate.id,
          existingSourceId: writeRes.source.id,
          matchBasis: 'deterministic_id',
        });
        continue;
      }
      createdSourceIds.push(writeRes.source.id);
      existingSources.push(writeRes.source);
    } catch (err) {
      failures.push({
        candidateId: candidate.id,
        reason:
          err instanceof Error
            ? err.message
            : 'Firestore write failed during batch onboarding.',
      });
    }
  }

  let auditEventId: string | null = null;
  if (createdSourceIds.length > 0) {
    auditEventId = await recordSourceAuditLog({
      db,
      actor,
      action: 'master_candidates_batch_onboarded',
      sourceId: `batch_${createdSourceIds.length}_sources`,
      sourceLabel: `Master Source Library Batch (${createdSourceIds.length} created, ${skippedDuplicates.length} skipped)`,
      newState: targetLifecycleState,
      reason: `Idempotently onboarded ${createdSourceIds.length} Master Source Library candidate(s) into ${targetLifecycleState} (${skippedDuplicates.length} duplicate(s) skipped, ${failures.length} failed; permission verification still required for all created sources).`,
      timestamp: nowIso,
    });
  }

  return {
    totalSelected: selected.length,
    createdCount: createdSourceIds.length,
    skippedDuplicateCount: skippedDuplicates.length,
    failedCount: failures.length,
    targetLifecycleState,
    createdSourceIds,
    skippedDuplicates,
    failures,
    auditEventId,
  };
}

export async function updateDurableSourceServer(
  actor: DurableGovernanceActor,
  input: UpdateDurableSourceInput,
  options: { db?: Firestore | null; nowIso?: string } = {}
): Promise<{
  source: DurableSourceDocument;
  reverificationTriggered: boolean;
  auditEventId: string;
}> {
  const db = getDbOrThrow(options.db);
  const nowIso = options.nowIso ?? new Date().toISOString();

  const existing = await getSourceFromFirestore(input.sourceId, { db });
  if (!existing) {
    throw new DurableIngestionStoreError(
      'NOT_FOUND',
      `Source "${input.sourceId}" was not found in Firestore.`,
      404
    );
  }

  const errors: string[] = [];
  const nextName = input.name !== undefined ? cleanText(input.name) : existing.name;
  if (nextName.length < 3) {
    errors.push('Source name must be at least 3 characters.');
  }

  const nextOfficialWebsite =
    input.officialWebsiteUrl !== undefined
      ? input.officialWebsiteUrl
      : existing.officialWebsiteUrl;
  const nextEndpointUrl =
    input.sourceEndpointUrl !== undefined
      ? input.sourceEndpointUrl
      : existing.sourceEndpointUrl;

  const webNorm = normalizeSourceDomainAndUrl(nextOfficialWebsite);
  const endNorm = normalizeSourceDomainAndUrl(nextEndpointUrl);
  if (!webNorm.isValid) {
    errors.push(webNorm.error || 'Invalid official website URL.');
  }
  if (!endNorm.isValid) {
    errors.push(endNorm.error || 'Invalid source endpoint URL.');
  }

  const nextPolling = Math.round(
    Number(input.pollingIntervalMinutes ?? existing.pollingIntervalMinutes)
  );
  const nextRateLimit = Math.round(
    Number(input.rateLimitPerMinute ?? existing.rateLimitPerMinute)
  );
  const nextTimeout = Math.round(Number(input.timeoutMs ?? existing.timeoutMs));
  const nextMaxRecords = Math.round(
    Number(input.maxRecordsPerRun ?? existing.maxRecordsPerRun)
  );

  errors.push(
    ...validateOperationalBounds({
      pollingIntervalMinutes: nextPolling,
      rateLimitPerMinute: nextRateLimit,
      timeoutMs: nextTimeout,
      maxRecordsPerRun: nextMaxRecords,
    })
  );

  const evidenceCheck =
    input.evidenceUrls !== undefined
      ? validateEvidenceUrls(input.evidenceUrls)
      : { validUrls: existing.evidenceUrls || [], errors: [] };
  errors.push(...evidenceCheck.errors);

  const nextAllowedDomains = sanitizeDomains(
    input.allowedDomains !== undefined ? input.allowedDomains : existing.allowedDomains,
    [webNorm.canonicalDomain, endNorm.canonicalDomain]
  );
  const nextAllowedPaths =
    input.allowedPaths !== undefined
      ? sanitizeAllowedPaths(input.allowedPaths)
      : existing.allowedPaths;

  const nextMethod = input.ingestionMethod ?? existing.ingestionMethod;
  const nextPermissionStatus = input.permissionStatus ?? existing.permissionStatus;
  const nextPermissionBasis =
    input.permissionBasis !== undefined
      ? cleanText(input.permissionBasis)
      : existing.permissionBasis;
  const nextRobotsTxtStatus = input.robotsTxtStatus ?? existing.robotsTxtStatus;

  const nextConnectorConfig = buildConnectorConfigForSource({
    sourceId: existing.id,
    ingestionMethod: nextMethod,
    endpointUrl: endNorm.canonicalUrl,
    existing: existing.connectorConfig,
    override: input.connectorConfig,
  });

  if (endNorm.isValid) {
    const ssrfCheck = validateSafeIngestionUrl(nextConnectorConfig.endpointUrl, {
      allowedDomains: nextAllowedDomains,
      allowedPaths: nextAllowedPaths,
    });
    if (!ssrfCheck.safe) {
      errors.push(`Endpoint failed SSRF/allowlist validation: ${ssrfCheck.blockedReason}`);
    }
  }

  const redirectCheck = detectSuspiciousSourceRedirect({
    officialWebsiteUrl: nextOfficialWebsite,
    sourceEndpointUrl: nextEndpointUrl,
    allowedDomains: nextAllowedDomains,
  });
  if (redirectCheck.suspicious) {
    errors.push(...redirectCheck.reasons);
  }

  const siblingSources = (await listSourcesFromFirestore({ db, limit: 250 })).filter(
    (s) => s.id !== existing.id
  );
  const dupCheck = detectDuplicateSourceRegistration(
    {
      name: nextName,
      officialWebsiteUrl: nextOfficialWebsite,
      sourceEndpointUrl: nextEndpointUrl,
    },
    siblingSources
  );
  if (dupCheck.isDuplicate) {
    errors.push(
      `Updated source conflicts with existing source: ${dupCheck.conflictingSources
        .map((c) => `${c.sourceName} (${c.reason})`)
        .join('; ')}`
    );
  }

  if (errors.length > 0) {
    throw new DurableIngestionStoreError('VALIDATION_ERROR', errors.join(' '), 400);
  }

  // Re-verification gate: changing canonical domain, endpoint URL, ingestion method,
  // or weakening permission status on an already verified/active source requires fresh review.
  const identityOrMethodChanged =
    webNorm.canonicalDomain !== existing.canonicalDomain ||
    endNorm.canonicalUrl !== existing.sourceEndpointUrl ||
    nextMethod !== existing.ingestionMethod ||
    nextPermissionStatus === 'prohibited_or_unverified' ||
    nextRobotsTxtStatus === 'disallowed';

  const wasVerifiedOrActive =
    existing.verificationStatus === 'verified' ||
    existing.lifecycleState === 'Active' ||
    existing.lifecycleState === 'Degraded';

  const reverificationTriggered = wasVerifiedOrActive && identityOrMethodChanged;

  const nextVerificationStatus: SourceVerificationStatus = reverificationTriggered
    ? 'pending_verification'
    : existing.verificationStatus;
  const nextLifecycleState: SourceLifecycleState = reverificationTriggered
    ? 'Pending Verification'
    : existing.lifecycleState;

  const candidate: DurableSourceDocument = {
    ...existing,
    name: nextName,
    sourceCategory: input.sourceCategory ?? existing.sourceCategory,
    sourceType: input.sourceCategory ?? existing.sourceType,
    ingestionMethod: nextMethod,
    ownerOrganizationId:
      input.ownerOrganizationId !== undefined
        ? input.ownerOrganizationId
        : existing.ownerOrganizationId,
    officialWebsiteUrl: webNorm.canonicalUrl,
    sourceEndpointUrl: endNorm.canonicalUrl,
    canonicalDomain: webNorm.canonicalDomain,
    allowedDomains: nextAllowedDomains,
    ...(nextAllowedPaths ? { allowedPaths: nextAllowedPaths } : {}),
    countryOrRegionScope: input.countryOrRegionScope ?? existing.countryOrRegionScope,
    opportunityCategoriesSupported:
      input.opportunityCategoriesSupported && input.opportunityCategoriesSupported.length > 0
        ? input.opportunityCategoriesSupported
        : existing.opportunityCategoriesSupported,
    educationLevelsSupported:
      input.educationLevelsSupported && input.educationLevelsSupported.length > 0
        ? input.educationLevelsSupported
        : existing.educationLevelsSupported,
    permissionStatus: nextPermissionStatus,
    permissionBasis: nextPermissionBasis,
    robotsTxtStatus: nextRobotsTxtStatus,
    termsNotes:
      input.termsNotes !== undefined ? cleanText(input.termsNotes) : existing.termsNotes,
    attributionRequirement:
      input.attributionRequirement !== undefined
        ? cleanText(input.attributionRequirement)
        : existing.attributionRequirement,
    evidenceUrls: evidenceCheck.validUrls,
    pollingIntervalMinutes: nextPolling,
    rateLimitPerMinute: nextRateLimit,
    timeoutMs: nextTimeout,
    maxRecordsPerRun: nextMaxRecords,
    verificationStatus: nextVerificationStatus,
    lifecycleState: nextLifecycleState,
    verifiedBy: reverificationTriggered ? null : existing.verifiedBy,
    connectorConfig: nextConnectorConfig,
    updatedAt: nowIso,
  };

  if (!nextAllowedPaths && 'allowedPaths' in candidate) {
    delete candidate.allowedPaths;
  }

  // If still Active, verify it still satisfies all fetch governance checks
  if (candidate.lifecycleState === 'Active') {
    const reqCheck = validateSourceVerificationRequirements(candidate);
    if (!reqCheck.canVerifyAndActivate) {
      throw new DurableIngestionStoreError(
        'VALIDATION_ERROR',
        `Active source update violates verification requirements: ${reqCheck.blockingErrors.join(' ')}`,
        400
      );
    }
    const fetchCheck = validateApprovedSourceForFetch(
      candidate,
      candidate.sourceEndpointUrl,
      { allowDegraded: false }
    );
    if (!fetchCheck.allowed) {
      throw new DurableIngestionStoreError(
        'VALIDATION_ERROR',
        `Active source update violates fetch governance: ${fetchCheck.reasons.join(' ')}`,
        400
      );
    }
  }

  const saved = await upsertSourceInFirestore(candidate, { db });
  const auditEventId = await recordSourceAuditLog({
    db,
    actor,
    action: reverificationTriggered
      ? 'durable_source_updated_reverification_required'
      : 'durable_source_updated',
    sourceId: saved.id,
    sourceLabel: `${saved.name} (${saved.canonicalDomain})`,
    previousState: `${existing.lifecycleState} (${existing.pollingIntervalMinutes}m / ${existing.rateLimitPerMinute}rpm)`,
    newState: `${saved.lifecycleState} (${saved.pollingIntervalMinutes}m / ${saved.rateLimitPerMinute}rpm)`,
    reason:
      cleanText(input.reason || '') ||
      (reverificationTriggered
        ? 'Updated endpoint, domain, method, or permissions; moved to Pending Verification for re-approval.'
        : 'Updated source configuration and operational parameters.'),
    timestamp: nowIso,
  });

  return { source: saved, reverificationTriggered, auditEventId };
}

export async function verifyAndActivateDurableSourceServer(
  actor: DurableGovernanceActor,
  input: VerifyAndActivateDurableSourceInput,
  options: { db?: Firestore | null; nowIso?: string } = {}
): Promise<{ source: DurableSourceDocument; auditEventId: string }> {
  const db = getDbOrThrow(options.db);
  const nowIso = options.nowIso ?? new Date().toISOString();

  const existing = await getSourceFromFirestore(input.sourceId, { db });
  if (!existing) {
    throw new DurableIngestionStoreError(
      'NOT_FOUND',
      `Source "${input.sourceId}" was not found in Firestore.`,
      404
    );
  }

  const verificationNotes = cleanText(input.verificationNotes);
  if (verificationNotes.length < 10) {
    throw new DurableIngestionStoreError(
      'VALIDATION_ERROR',
      'Explicit human verification notes (at least 10 characters) are required to approve and activate a source.',
      400
    );
  }

  const evidenceCheck =
    input.evidenceUrls !== undefined
      ? validateEvidenceUrls(input.evidenceUrls)
      : { validUrls: existing.evidenceUrls || [], errors: [] };
  if (evidenceCheck.errors.length > 0) {
    throw new DurableIngestionStoreError(
      'VALIDATION_ERROR',
      evidenceCheck.errors.join(' '),
      400
    );
  }

  const candidate: DurableSourceDocument = {
    ...existing,
    robotsTxtStatus: input.robotsTxtStatus ?? existing.robotsTxtStatus,
    evidenceUrls: evidenceCheck.validUrls,
    termsNotes:
      input.termsNotes !== undefined ? cleanText(input.termsNotes) : existing.termsNotes,
  };

  const reqCheck = validateSourceVerificationRequirements(candidate);
  if (!reqCheck.canVerifyAndActivate) {
    throw new DurableIngestionStoreError(
      'VALIDATION_ERROR',
      reqCheck.blockingErrors.join(' '),
      400
    );
  }

  const activated: DurableSourceDocument = {
    ...candidate,
    verificationStatus: 'verified',
    lifecycleState: 'Active',
    // Truthful health: never fabricate healthy before a real sync succeeds
    healthStatus: existing.lastSuccessAt
      ? existing.consecutiveFailures > 0
        ? 'degraded'
        : 'healthy'
      : 'never_checked',
    verifiedBy: actor.email,
    termsNotes: candidate.termsNotes
      ? `${candidate.termsNotes} | Verified (${nowIso.slice(0, 10)}): ${verificationNotes}`
      : `Verified (${nowIso.slice(0, 10)}): ${verificationNotes}`,
    connectorConfig: buildConnectorConfigForSource({
      sourceId: existing.id,
      ingestionMethod: candidate.ingestionMethod,
      endpointUrl: candidate.sourceEndpointUrl,
      existing: candidate.connectorConfig,
    }),
    updatedAt: nowIso,
  };

  const fetchCheck = validateApprovedSourceForFetch(
    activated,
    activated.sourceEndpointUrl,
    { allowDegraded: false }
  );
  if (!fetchCheck.allowed) {
    throw new DurableIngestionStoreError(
      'VALIDATION_ERROR',
      fetchCheck.reasons.join(' '),
      400
    );
  }

  const saved = await upsertSourceInFirestore(activated, { db });
  const auditEventId = await recordSourceAuditLog({
    db,
    actor,
    action: 'durable_source_verified_and_activated',
    sourceId: saved.id,
    sourceLabel: `${saved.name} (${saved.canonicalDomain})`,
    previousState: `${existing.lifecycleState} / ${existing.verificationStatus}`,
    newState: 'Active / verified',
    reason: verificationNotes,
    timestamp: nowIso,
  });

  return { source: saved, auditEventId };
}

export async function transitionDurableSourceLifecycleServer(
  actor: DurableGovernanceActor,
  input: TransitionDurableSourceLifecycleInput,
  options: { db?: Firestore | null; nowIso?: string } = {}
): Promise<{ source: DurableSourceDocument; auditEventId: string }> {
  const db = getDbOrThrow(options.db);
  const nowIso = options.nowIso ?? new Date().toISOString();

  const existing = await getSourceFromFirestore(input.sourceId, { db });
  if (!existing) {
    throw new DurableIngestionStoreError(
      'NOT_FOUND',
      `Source "${input.sourceId}" was not found in Firestore.`,
      404
    );
  }

  const reason = cleanText(input.reason);
  if (
    (input.targetState === 'Paused' ||
      input.targetState === 'Disabled' ||
      input.targetState === 'Rejected' ||
      input.targetState === 'Degraded') &&
    reason.length < 5
  ) {
    throw new DurableIngestionStoreError(
      'VALIDATION_ERROR',
      `Moving a source to "${input.targetState}" requires a reason of at least 5 characters.`,
      400
    );
  }

  if (input.targetState === 'Active') {
    if (existing.verificationStatus !== 'verified') {
      throw new DurableIngestionStoreError(
        'VALIDATION_ERROR',
        `Cannot activate unverified source "${existing.name}". Complete explicit verification first.`,
        400
      );
    }
    const reqCheck = validateSourceVerificationRequirements(existing);
    if (!reqCheck.canVerifyAndActivate) {
      throw new DurableIngestionStoreError(
        'VALIDATION_ERROR',
        reqCheck.blockingErrors.join(' '),
        400
      );
    }
    const fetchCheck = validateApprovedSourceForFetch(
      { ...existing, lifecycleState: 'Active' },
      existing.sourceEndpointUrl,
      { allowDegraded: false }
    );
    if (!fetchCheck.allowed) {
      throw new DurableIngestionStoreError(
        'VALIDATION_ERROR',
        fetchCheck.reasons.join(' '),
        400
      );
    }
  }

  const nextVerificationStatus: SourceVerificationStatus =
    input.targetState === 'Rejected'
      ? 'rejected'
      : input.targetState === 'Pending Verification'
        ? 'pending_verification'
        : existing.verificationStatus;

  const nextHealthStatus: SourceHealthState =
    input.targetState === 'Paused' || input.targetState === 'Disabled'
      ? 'paused'
      : input.targetState === 'Degraded'
        ? 'degraded'
        : input.targetState === 'Active'
          ? existing.lastSuccessAt
            ? existing.consecutiveFailures > 0
              ? 'degraded'
              : 'healthy'
            : 'never_checked'
          : existing.healthStatus;

  const updated: DurableSourceDocument = {
    ...existing,
    lifecycleState: input.targetState,
    verificationStatus: nextVerificationStatus,
    healthStatus: nextHealthStatus,
    updatedAt: nowIso,
  };

  const saved = await upsertSourceInFirestore(updated, { db });
  const auditEventId = await recordSourceAuditLog({
    db,
    actor,
    action: `durable_source_lifecycle_${input.targetState.toLowerCase().replace(/\s+/g, '_')}`,
    sourceId: saved.id,
    sourceLabel: `${saved.name} (${saved.canonicalDomain})`,
    previousState: existing.lifecycleState,
    newState: saved.lifecycleState,
    reason: reason || `Transitioned source to ${saved.lifecycleState}.`,
    timestamp: nowIso,
  });

  return { source: saved, auditEventId };
}
