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

import { createHash, randomUUID } from 'node:crypto';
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
  STARTER_ATS_ACTIVATION_SOURCE_IDS,
  getMasterSourceCandidateById,
  matchMasterCandidateToDurableSources,
  type MasterSourceCandidate,
  type MasterSourceCandidateGroup,
} from '@/lib/ingestion/master-source-library';
import {
  validateSafeIngestionUrl,
} from '@/lib/ingestion/connectors/ssrf-and-robots-guard';
import type {
  ConnectorSecureFetcherFn,
  ConnectorType,
  SourceConnectorConfig,
} from '@/lib/ingestion/connectors/connector-registry';
import {
  secureExternalFetch,
  SecureExternalFetchError,
} from '@/lib/ingestion/secure-external-fetch';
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
          connectorType === 'greenhouse_job_board' ||
          connectorType === 'lever_job_board' ||
          connectorType === 'ashby_job_board'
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

  const existingSources = await listSourcesFromFirestore({ db, limit: 2000 });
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

// ============================================================================
// C02.03B — OWNER-APPROVED BULK SOURCE ACTIVATION WORKFLOW
// ============================================================================

export const SOURCE_ACTIVATION_MANIFEST_SCHEMA_VERSION =
  'eligibleiq.source-activation-manifest.v1' as const;

const SOURCE_ACTIVATION_MANIFEST_TTL_MS = 72 * 60 * 60 * 1000;

export type SourceActivationSmokeTestStatus =
  | 'passed'
  | 'failed'
  | 'skipped'
  | 'blocked_before_fetch';

export interface SourceActivationSmokeTestResult {
  executed: boolean;
  status: SourceActivationSmokeTestStatus;
  httpStatus: number | null;
  observedPostingCount: number | null;
  errorCode: string | null;
  summary: string;
}

export interface SourceActivationManifestEntry {
  sourceId: string;
  sourceName: string;
  foundInFirestore: boolean;
  connectorType: ConnectorType | null;
  ingestionMethod: SourceAcquisitionMethod | null;
  acquisitionClassification: SourceAcquisitionClassification | null;
  endpointUrl: string | null;
  officialWebsiteUrl: string | null;
  allowedDomains: string[];
  allowedPaths: string[];
  currentLifecycleState: SourceLifecycleState | null;
  currentVerificationStatus: SourceVerificationStatus | null;
  currentPermissionStatus: SourcePermissionStatus | null;
  eligibleForApproval: boolean;
  requiresExplicitAuthorizationOverride: boolean;
  blockingReasons: string[];
  smokeTest: SourceActivationSmokeTestResult;
  recommendedPermissionStatus: Exclude<SourcePermissionStatus, 'prohibited_or_unverified'>;
  /** Owner must explicitly flip to true before passing manifest to approve-sources / activate-sources. */
  ownerApproved: boolean;
  ownerVerificationNotes: string;
}

export interface SourceActivationManifestV1 {
  schemaVersion: typeof SOURCE_ACTIVATION_MANIFEST_SCHEMA_VERSION;
  generatedAt: string;
  expiresAt: string;
  manifestFingerprint: string;
  selectionMode: 'explicit_source_ids' | 'starter_ats_batch';
  requestedCount: number;
  eligibleCount: number;
  blockedCount: number;
  entries: SourceActivationManifestEntry[];
}

export interface PreviewSourceActivationInput {
  sourceIds?: string[];
  useStarterBatch?: boolean;
  runLiveSmokeTest?: boolean;
  explicitAuthorizationOverrideNote?: string;
}

export interface ApproveSourcesBatchInput {
  sourceIds?: string[];
  manifest?: SourceActivationManifestV1 | null;
  permissionStatus?: Exclude<SourcePermissionStatus, 'prohibited_or_unverified'>;
  permissionBasis?: string;
  verificationNotes?: string;
  explicitAuthorizationOverrideNote?: string;
  apply: boolean;
  requireSmokeTestPass?: boolean;
}

export interface ApproveSourcesBatchOutcome {
  sourceId: string;
  sourceName: string;
  outcome: 'approved' | 'would_approve' | 'already_approved' | 'blocked' | 'not_found';
  previousState: string | null;
  newState: string | null;
  blockingReasons: string[];
  smokeTest?: SourceActivationSmokeTestResult;
}

export interface ApproveSourcesBatchResult {
  mode: 'dry_run' | 'apply';
  evaluatedCount: number;
  approvedOrWouldApproveCount: number;
  alreadyApprovedCount: number;
  blockedCount: number;
  notFoundCount: number;
  autoActivatedCount: 0;
  auditEventId: string | null;
  outcomes: ApproveSourcesBatchOutcome[];
}

export interface ActivateApprovedSourcesBatchInput {
  sourceIds?: string[];
  manifest?: SourceActivationManifestV1 | null;
  reason?: string;
  apply: boolean;
}

export interface ActivateApprovedSourcesBatchOutcome {
  sourceId: string;
  sourceName: string;
  outcome: 'activated' | 'would_activate' | 'already_active' | 'blocked' | 'not_found';
  previousState: string | null;
  newState: string | null;
  blockingReasons: string[];
}

export interface ActivateApprovedSourcesBatchResult {
  mode: 'dry_run' | 'apply';
  evaluatedCount: number;
  activatedOrWouldActivateCount: number;
  alreadyActiveCount: number;
  blockedCount: number;
  notFoundCount: number;
  auditEventId: string | null;
  outcomes: ActivateApprovedSourcesBatchOutcome[];
}

function assertOwnerSuperAdminActor(actor: DurableGovernanceActor, actionLabel: string): void {
  if (!actor || actor.adminRole !== 'super_admin' || !actor.email || !actor.uid) {
    throw new DurableIngestionStoreError(
      'FORBIDDEN',
      `${actionLabel} requires a verified owner super_admin actor.`,
      403
    );
  }
}

function isRestrictedOrManualOnlySource(source: DurableSourceDocument): boolean {
  if (
    source.ingestionMethod === 'manual_submission' ||
    source.ingestionMethod === 'admin_created' ||
    source.ingestionMethod === 'organization_portal_submission'
  ) {
    return true;
  }
  if (
    source.acquisitionClassification === 'manual_editorial_discovery' ||
    source.acquisitionClassification === 'restricted_account_based'
  ) {
    return true;
  }
  const connectorType = source.connectorConfig?.connectorType;
  if (connectorType === 'manual_and_org_submission') {
    return true;
  }
  return false;
}

function inferEffectiveConnectorTypeForActivation(
  source: DurableSourceDocument
): ConnectorType {
  if (source.connectorConfig?.connectorType) {
    return source.connectorConfig.connectorType;
  }
  try {
    const host = new URL(source.sourceEndpointUrl).hostname.toLowerCase();
    if (host === 'boards-api.greenhouse.io') return 'greenhouse_job_board';
    if (host === 'api.lever.co') return 'lever_job_board';
    if (host === 'api.ashbyhq.com') return 'ashby_job_board';
  } catch {
    // Fall through to method default
  }
  return defaultConnectorTypeForMethod(source.ingestionMethod);
}

function computeSourceActivationManifestFingerprint(
  entries: Array<{
    sourceId: string;
    endpointUrl: string | null;
    connectorType: string | null;
    allowedDomains: string[];
  }>
): string {
  const canonical = entries
    .map((e) => ({
      sourceId: e.sourceId,
      endpointUrl: e.endpointUrl || '',
      connectorType: e.connectorType || '',
      allowedDomains: [...e.allowedDomains].sort(),
    }))
    .sort((a, b) => a.sourceId.localeCompare(b.sourceId));
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex').slice(0, 32);
}

async function runReadOnlySourceEndpointSmokeTest(params: {
  source: DurableSourceDocument;
  connectorType: ConnectorType;
  secureFetcher: ConnectorSecureFetcherFn;
}): Promise<SourceActivationSmokeTestResult> {
  const { source, connectorType, secureFetcher } = params;
  const isAtsBoard =
    connectorType === 'greenhouse_job_board' ||
    connectorType === 'lever_job_board' ||
    connectorType === 'ashby_job_board';

  // Build an in-memory read-only probe projection so secureExternalFetch enforces
  // SSRF, DNS IP checks, domain/path allowlists, timeout, and size limits without
  // mutating the Firestore source document.
  const probeSource: SourceRegistryRecord = {
    ...source,
    lifecycleState: 'Active',
    verificationStatus: 'verified',
    permissionStatus: 'explicit_api_terms',
    robotsTxtStatus: isAtsBoard ? 'permitted' : source.robotsTxtStatus === 'disallowed' ? 'disallowed' : 'permitted',
    rateLimitPerMinute: Math.min(120, Math.max(1, Number(source.rateLimitPerMinute) || 12)),
  };

  const fetchCheck = validateApprovedSourceForFetch(probeSource, source.sourceEndpointUrl, {
    allowDegraded: false,
  });
  if (!fetchCheck.allowed) {
    return {
      executed: false,
      status: 'blocked_before_fetch',
      httpStatus: null,
      observedPostingCount: null,
      errorCode: 'FETCH_GOVERNANCE_BLOCKED',
      summary: fetchCheck.reasons.join(' '),
    };
  }

  if (connectorType === 'manual_and_org_submission') {
    return {
      executed: false,
      status: 'blocked_before_fetch',
      httpStatus: null,
      observedPostingCount: null,
      errorCode: 'MANUAL_CONNECTOR_UNSUPPORTED',
      summary: 'Manual/organization submission sources cannot run automated endpoint smoke tests.',
    };
  }

  try {
    const res = await secureFetcher(source.sourceEndpointUrl, {
      method: 'GET',
      approvedSource: probeSource,
      expectedConnectorType: connectorType,
      headers: {
        Accept: isAtsBoard
          ? 'application/json'
          : 'application/json, text/html, application/xml, */*;q=0.8',
      },
      timeoutMs: Math.min(15_000, Math.max(5_000, Number(source.timeoutMs) || 10_000)),
      maxResponseBytes: isAtsBoard
        ? 4 * 1024 * 1024
        : Math.min(
            2 * 1024 * 1024,
            Number(source.connectorConfig?.crawlPolicy?.maxResponseBytes) || 1024 * 1024
          ),
    });

    if (res.accessRestrictionDetected) {
      return {
        executed: true,
        status: 'failed',
        httpStatus: res.statusCode,
        observedPostingCount: null,
        errorCode: 'ACCESS_RESTRICTED',
        summary:
          res.accessRestrictionReason ||
          `Source endpoint reported an access restriction (HTTP ${res.statusCode}).`,
      };
    }

    if (res.statusCode < 200 || res.statusCode >= 300) {
      return {
        executed: true,
        status: 'failed',
        httpStatus: res.statusCode,
        observedPostingCount: null,
        errorCode: `HTTP_${res.statusCode || 'ERR'}`,
        summary: `Smoke test failed with HTTP ${res.statusCode}.`,
      };
    }

    if (isAtsBoard) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(res.bodyText);
      } catch {
        return {
          executed: true,
          status: 'failed',
          httpStatus: res.statusCode,
          observedPostingCount: null,
          errorCode: 'MALFORMED_JSON',
          summary: 'ATS endpoint returned non-JSON payload.',
        };
      }

      if (connectorType === 'greenhouse_job_board') {
        const jobs = (parsed as { jobs?: unknown })?.jobs;
        if (!Array.isArray(jobs)) {
          return {
            executed: true,
            status: 'failed',
            httpStatus: res.statusCode,
            observedPostingCount: null,
            errorCode: 'UNEXPECTED_ATS_SCHEMA',
            summary: 'Greenhouse response missing expected jobs[] array.',
          };
        }
        return {
          executed: true,
          status: 'passed',
          httpStatus: res.statusCode,
          observedPostingCount: jobs.length,
          errorCode: null,
          summary: `HTTP ${res.statusCode} OK — Greenhouse public job board returned ${jobs.length} live job posting(s).`,
        };
      }

      if (connectorType === 'lever_job_board') {
        if (!Array.isArray(parsed)) {
          return {
            executed: true,
            status: 'failed',
            httpStatus: res.statusCode,
            observedPostingCount: null,
            errorCode: 'UNEXPECTED_ATS_SCHEMA',
            summary: 'Lever response was not a JSON postings array.',
          };
        }
        return {
          executed: true,
          status: 'passed',
          httpStatus: res.statusCode,
          observedPostingCount: parsed.length,
          errorCode: null,
          summary: `HTTP ${res.statusCode} OK — Lever public postings API returned ${parsed.length} live posting(s).`,
        };
      }

      if (connectorType === 'ashby_job_board') {
        const jobs = (parsed as { jobs?: unknown })?.jobs;
        if (!Array.isArray(jobs)) {
          return {
            executed: true,
            status: 'failed',
            httpStatus: res.statusCode,
            observedPostingCount: null,
            errorCode: 'UNEXPECTED_ATS_SCHEMA',
            summary: 'Ashby response missing expected jobs[] array.',
          };
        }
        return {
          executed: true,
          status: 'passed',
          httpStatus: res.statusCode,
          observedPostingCount: jobs.length,
          errorCode: null,
          summary: `HTTP ${res.statusCode} OK — Ashby public job board API returned ${jobs.length} live posting(s).`,
        };
      }
    }

    const bytesRead = Buffer.byteLength(res.bodyText || '', 'utf8');
    return {
      executed: true,
      status: 'passed',
      httpStatus: res.statusCode,
      observedPostingCount: null,
      errorCode: null,
      summary: `HTTP ${res.statusCode} OK via secureExternalFetch (${bytesRead} bytes).`,
    };
  } catch (err) {
    if (err instanceof SecureExternalFetchError) {
      return {
        executed: true,
        status: 'failed',
        httpStatus: null,
        observedPostingCount: null,
        errorCode: err.code,
        summary: err.message,
      };
    }
    return {
      executed: true,
      status: 'failed',
      httpStatus: null,
      observedPostingCount: null,
      errorCode: 'SMOKE_TEST_EXCEPTION',
      summary: err instanceof Error ? err.message : 'Smoke test failed unexpectedly.',
    };
  }
}

function hasDocumentedApiOrTermsEvidence(source: DurableSourceDocument): boolean {
  if (source.officialApiDocsUrl && source.officialApiDocsUrl.startsWith('http')) {
    return true;
  }
  if (source.usageTermsUrl && source.usageTermsUrl.startsWith('http')) {
    return true;
  }
  const evidence = Array.isArray(source.evidenceUrls) ? source.evidenceUrls : [];
  return evidence.some((url) =>
    /^(https?:\/\/)(developers\.|docs\.|legal\.|github\.com\/lever\/postings-api|.*\/(terms|legal|docs|api-docs|posting-api|robots\.txt))/i.test(
      url
    )
  );
}

export function evaluateSourceGovernance(
  source: SourceRegistryRecord,
  options: { httpReachable200?: boolean } = {}
): {
  allowedToActivate: boolean;
  blockingReasons: string[];
  recommendedPermissionStatus: SourcePermissionStatus;
  httpReachable200: boolean;
} {
  const reqCheck = validateSourceVerificationRequirements(source);
  const blockingReasons = [...reqCheck.blockingErrors];
  const isOfficialApiSource =
    source.ingestionMethod === 'official_api' ||
    source.ingestionMethod === 'authorized_partner_feed' ||
    source.sourceCategory === 'authorized_partner_feed';

  const hasApiOrTermsEvidence = hasDocumentedApiOrTermsEvidence(source as DurableSourceDocument);
  if (isOfficialApiSource && !hasApiOrTermsEvidence) {
    blockingReasons.push(
      'Official API or partner feed sources require documented API docs or usage terms URLs; HTTP 200 reachability alone never qualifies.'
    );
  }

  let recommendedPermissionStatus: SourcePermissionStatus = source.permissionStatus;
  if (blockingReasons.length > 0 || source.permissionStatus === 'prohibited_or_unverified') {
    recommendedPermissionStatus = 'prohibited_or_unverified';
  } else if (isOfficialApiSource && hasApiOrTermsEvidence) {
    recommendedPermissionStatus =
      source.ingestionMethod === 'authorized_partner_feed'
        ? 'partner_agreement'
        : 'explicit_api_terms';
  } else if (source.ingestionMethod === 'rss_atom_feed') {
    recommendedPermissionStatus = 'public_rss_feed';
  } else if (source.robotsTxtStatus === 'permitted') {
    recommendedPermissionStatus = 'robots_txt_permitted';
  } else {
    recommendedPermissionStatus = 'prohibited_or_unverified';
  }

  return {
    allowedToActivate: blockingReasons.length === 0,
    blockingReasons: Array.from(new Set(blockingReasons)),
    recommendedPermissionStatus,
    httpReachable200: Boolean(options.httpReachable200),
  };
}

function evaluateSourceActivationEligibility(params: {
  source: DurableSourceDocument;
  connectorType: ConnectorType;
  explicitAuthorizationOverrideNote?: string;
}): {
  blockingReasons: string[];
  requiresExplicitAuthorizationOverride: boolean;
  recommendedPermissionStatus: Exclude<SourcePermissionStatus, 'prohibited_or_unverified'>;
} {
  const { source, connectorType, explicitAuthorizationOverrideNote } = params;
  const blockingReasons: string[] = [];
  const restrictedOrManual = isRestrictedOrManualOnlySource(source);

  if (restrictedOrManual) {
    const overrideNote = cleanText(explicitAuthorizationOverrideNote || '');
    if (overrideNote.length < 20) {
      blockingReasons.push(
        `Source "${source.id}" is classified as manual-only or restricted (${source.ingestionMethod} / ${source.acquisitionClassification || 'unclassified'}). Automated activation is refused without documented explicit authorization (>= 20 chars).`
      );
    }
  }

  if (source.lifecycleState === 'Rejected' || source.lifecycleState === 'Disabled') {
    blockingReasons.push(
      `Source lifecycleState is "${source.lifecycleState}" and cannot be bulk-activated.`
    );
  }

  if (source.robotsTxtStatus === 'disallowed') {
    blockingReasons.push('Source robotsTxtStatus is explicitly "disallowed".');
  }

  const ssrf = validateSafeIngestionUrl(source.sourceEndpointUrl, {
    allowedDomains: source.allowedDomains,
    allowedPaths: source.allowedPaths,
  });
  if (!ssrf.safe) {
    blockingReasons.push(`Endpoint failed SSRF/allowlist validation: ${ssrf.blockedReason}`);
  }

  const redirectCheck = detectSuspiciousSourceRedirect({
    officialWebsiteUrl: source.officialWebsiteUrl,
    sourceEndpointUrl: source.sourceEndpointUrl,
    allowedDomains: source.allowedDomains,
  });
  if (redirectCheck.suspicious) {
    blockingReasons.push(...redirectCheck.reasons);
  }

  const boundsErrors = validateOperationalBounds({
    pollingIntervalMinutes: Number(source.pollingIntervalMinutes),
    rateLimitPerMinute: Number(source.rateLimitPerMinute),
    timeoutMs: Number(source.timeoutMs),
    maxRecordsPerRun: Number(source.maxRecordsPerRun),
  });
  blockingReasons.push(...boundsErrors);

  const isOfficialApiSource =
    connectorType === 'greenhouse_job_board' ||
    connectorType === 'lever_job_board' ||
    connectorType === 'ashby_job_board' ||
    source.ingestionMethod === 'official_api';

  if (isOfficialApiSource && !hasDocumentedApiOrTermsEvidence(source)) {
    blockingReasons.push(
      `Source "${source.id}" requires documented official API documentation or usage terms URLs (officialApiDocsUrl / usageTermsUrl / docs evidenceUrls). HTTP 200 JSON responses alone never satisfy explicit_api_terms.`
    );
  }

  const recommendedPermissionStatus: Exclude<SourcePermissionStatus, 'prohibited_or_unverified'> =
    isOfficialApiSource
      ? 'explicit_api_terms'
      : source.ingestionMethod === 'authorized_partner_feed'
        ? 'partner_agreement'
        : source.ingestionMethod === 'rss_atom_feed'
          ? 'public_rss_feed'
          : 'robots_txt_permitted';

  return {
    blockingReasons,
    requiresExplicitAuthorizationOverride: restrictedOrManual,
    recommendedPermissionStatus,
  };
}

/**
 * Strictly read-only preview of owner-selected sources before approval/activation.
 * Performs zero Firestore writes and runs bounded live read-only smoke tests via secureExternalFetch.
 */
export async function previewSourceActivationServer(
  actor: DurableGovernanceActor,
  input: PreviewSourceActivationInput,
  options: {
    db?: Firestore | null;
    nowIso?: string;
    secureFetcher?: ConnectorSecureFetcherFn;
  } = {}
): Promise<SourceActivationManifestV1> {
  assertOwnerSuperAdminActor(actor, 'preview-source-activation');
  const db = getDbOrThrow(options.db);
  const nowIso = options.nowIso ?? new Date().toISOString();
  const secureFetcher = options.secureFetcher ?? secureExternalFetch;

  const selectionMode: SourceActivationManifestV1['selectionMode'] =
    input.sourceIds && input.sourceIds.length > 0
      ? 'explicit_source_ids'
      : input.useStarterBatch
        ? 'starter_ats_batch'
        : 'explicit_source_ids';

  const targetIds = Array.from(
    new Set(
      (input.sourceIds && input.sourceIds.length > 0
        ? input.sourceIds
        : input.useStarterBatch
          ? [...STARTER_ATS_ACTIVATION_SOURCE_IDS]
          : []
      )
        .map((id) => String(id || '').trim())
        .filter(Boolean)
    )
  );

  if (targetIds.length === 0) {
    throw new DurableIngestionStoreError(
      'VALIDATION_ERROR',
      'preview-source-activation requires explicit --source-ids=... or --starter-batch. Blanket preview/approval of all registered sources is prohibited.',
      400
    );
  }

  if (targetIds.length > 25) {
    throw new DurableIngestionStoreError(
      'VALIDATION_ERROR',
      `Batch source activation is capped at 25 explicitly selected sources per manifest (requested ${targetIds.length}).`,
      400
    );
  }

  const runLiveSmokeTest = input.runLiveSmokeTest !== false;
  const entries: SourceActivationManifestEntry[] = [];

  for (const sourceId of targetIds) {
    const existing = await getSourceFromFirestore(sourceId, { db });
    if (!existing) {
      entries.push({
        sourceId,
        sourceName: sourceId,
        foundInFirestore: false,
        connectorType: null,
        ingestionMethod: null,
        acquisitionClassification: null,
        endpointUrl: null,
        officialWebsiteUrl: null,
        allowedDomains: [],
        allowedPaths: [],
        currentLifecycleState: null,
        currentVerificationStatus: null,
        currentPermissionStatus: null,
        eligibleForApproval: false,
        requiresExplicitAuthorizationOverride: false,
        blockingReasons: [
          `Source "${sourceId}" is not onboarded in Firestore /sources yet. Run onboard-sources first.`,
        ],
        smokeTest: {
          executed: false,
          status: 'skipped',
          httpStatus: null,
          observedPostingCount: null,
          errorCode: 'SOURCE_NOT_FOUND',
          summary: 'Skipped because source document does not exist in Firestore.',
        },
        recommendedPermissionStatus: 'explicit_api_terms',
        ownerApproved: false,
        ownerVerificationNotes: '',
      });
      continue;
    }

    const connectorType = inferEffectiveConnectorTypeForActivation(existing);
    const evalRes = evaluateSourceActivationEligibility({
      source: existing,
      connectorType,
      explicitAuthorizationOverrideNote: input.explicitAuthorizationOverrideNote,
    });

    const blockingReasons = [...evalRes.blockingReasons];
    let smokeTest: SourceActivationSmokeTestResult = {
      executed: false,
      status: 'skipped',
      httpStatus: null,
      observedPostingCount: null,
      errorCode: null,
      summary: 'Live smoke test skipped by caller option.',
    };

    if (runLiveSmokeTest) {
      if (blockingReasons.length > 0) {
        smokeTest = {
          executed: false,
          status: 'blocked_before_fetch',
          httpStatus: null,
          observedPostingCount: null,
          errorCode: 'PRECONDITION_FAILED',
          summary: 'Skipped live fetch because static governance checks failed.',
        };
      } else {
        smokeTest = await runReadOnlySourceEndpointSmokeTest({
          source: existing,
          connectorType,
          secureFetcher,
        });
        if (smokeTest.status !== 'passed') {
          blockingReasons.push(
            `Live endpoint smoke test failed (${smokeTest.errorCode || 'ERROR'}): ${smokeTest.summary}`
          );
        }
      }
    }

    entries.push({
      sourceId: existing.id,
      sourceName: existing.name,
      foundInFirestore: true,
      connectorType,
      ingestionMethod: existing.ingestionMethod,
      acquisitionClassification: existing.acquisitionClassification ?? null,
      endpointUrl: existing.sourceEndpointUrl,
      officialWebsiteUrl: existing.officialWebsiteUrl,
      allowedDomains: existing.allowedDomains || [],
      allowedPaths: existing.allowedPaths || [],
      currentLifecycleState: existing.lifecycleState,
      currentVerificationStatus: existing.verificationStatus,
      currentPermissionStatus: existing.permissionStatus,
      eligibleForApproval: blockingReasons.length === 0,
      requiresExplicitAuthorizationOverride: evalRes.requiresExplicitAuthorizationOverride,
      blockingReasons,
      smokeTest,
      recommendedPermissionStatus: evalRes.recommendedPermissionStatus,
      ownerApproved: false,
      ownerVerificationNotes: '',
    });
  }

  const expiresAt = new Date(Date.parse(nowIso) + SOURCE_ACTIVATION_MANIFEST_TTL_MS).toISOString();
  const manifestFingerprint = computeSourceActivationManifestFingerprint(entries);
  const eligibleCount = entries.filter((e) => e.eligibleForApproval).length;

  return {
    schemaVersion: SOURCE_ACTIVATION_MANIFEST_SCHEMA_VERSION,
    generatedAt: nowIso,
    expiresAt,
    manifestFingerprint,
    selectionMode,
    requestedCount: entries.length,
    eligibleCount,
    blockedCount: entries.length - eligibleCount,
    entries,
  };
}

function resolveTargetSourceSelectionFromInput(params: {
  sourceIds?: string[];
  manifest?: SourceActivationManifestV1 | null;
  nowIso: string;
  actionName: string;
}): Array<{
  sourceId: string;
  manifestEntry: SourceActivationManifestEntry | null;
}> {
  const { sourceIds, manifest, nowIso, actionName } = params;

  if (manifest) {
    if (manifest.schemaVersion !== SOURCE_ACTIVATION_MANIFEST_SCHEMA_VERSION) {
      throw new DurableIngestionStoreError(
        'VALIDATION_ERROR',
        `${actionName} rejected manifest: unsupported schemaVersion "${String(
          (manifest as { schemaVersion?: unknown }).schemaVersion || ''
        )}".`,
        400
      );
    }
    const expMs = Date.parse(manifest.expiresAt);
    const nowMs = Date.parse(nowIso);
    if (Number.isNaN(expMs) || expMs < nowMs) {
      throw new DurableIngestionStoreError(
        'VALIDATION_ERROR',
        `${actionName} rejected expired manifest (expired at ${manifest.expiresAt}). Re-run preview-source-activation.`,
        400
      );
    }
    const expectedFp = computeSourceActivationManifestFingerprint(manifest.entries || []);
    if (expectedFp !== manifest.manifestFingerprint) {
      throw new DurableIngestionStoreError(
        'VALIDATION_ERROR',
        `${actionName} rejected manifest: manifestFingerprint mismatch (source endpoints or IDs were modified after preview).`,
        400
      );
    }

    const approvedEntries = (manifest.entries || []).filter((e) => e.ownerApproved === true);
    if (approvedEntries.length === 0) {
      throw new DurableIngestionStoreError(
        'VALIDATION_ERROR',
        `${actionName} found 0 entries with "ownerApproved": true in the manifest. Explicitly mark approved sources before proceeding.`,
        400
      );
    }
    if (approvedEntries.length > 25) {
      throw new DurableIngestionStoreError(
        'VALIDATION_ERROR',
        `${actionName} caps batch transitions at 25 sources per operation.`,
        400
      );
    }
    return approvedEntries.map((entry) => ({
      sourceId: entry.sourceId,
      manifestEntry: entry,
    }));
  }

  const explicit = Array.from(
    new Set((sourceIds || []).map((id) => String(id || '').trim()).filter(Boolean))
  );
  if (explicit.length === 0) {
    throw new DurableIngestionStoreError(
      'VALIDATION_ERROR',
      `${actionName} requires explicit --source-ids=... or a reviewed --manifest=<path>. Blanket approval/activation of all registered sources is prohibited.`,
      400
    );
  }
  if (explicit.length > 25) {
    throw new DurableIngestionStoreError(
      'VALIDATION_ERROR',
      `${actionName} caps batch transitions at 25 sources per operation (requested ${explicit.length}).`,
      400
    );
  }

  return explicit.map((sourceId) => ({ sourceId, manifestEntry: null }));
}

/**
 * Owner-authorized approval of explicitly selected sources.
 * Moves eligible sources to `verificationStatus: 'verified'`, `lifecycleState: 'Paused'`
 * (approved-but-inactive), with `connectorConfig.isEnabled: false`.
 * Dry-run by default (`apply: false` performs zero Firestore writes).
 */
export async function approveSourcesBatchServer(
  actor: DurableGovernanceActor,
  input: ApproveSourcesBatchInput,
  options: {
    db?: Firestore | null;
    nowIso?: string;
    secureFetcher?: ConnectorSecureFetcherFn;
  } = {}
): Promise<ApproveSourcesBatchResult> {
  assertOwnerSuperAdminActor(actor, 'approve-sources');
  const db = getDbOrThrow(options.db);
  const nowIso = options.nowIso ?? new Date().toISOString();
  const secureFetcher = options.secureFetcher ?? secureExternalFetch;
  const mode: 'dry_run' | 'apply' = input.apply ? 'apply' : 'dry_run';

  const targets = resolveTargetSourceSelectionFromInput({
    sourceIds: input.sourceIds,
    manifest: input.manifest,
    nowIso,
    actionName: 'approve-sources',
  });

  const globalNotes = cleanText(input.verificationNotes || '');
  const requireSmokeTestPass = input.requireSmokeTestPass !== false;
  const outcomes: ApproveSourcesBatchOutcome[] = [];
  const approvedSourceIds: string[] = [];

  for (const target of targets) {
    const existing = await getSourceFromFirestore(target.sourceId, { db });
    if (!existing) {
      outcomes.push({
        sourceId: target.sourceId,
        sourceName: target.manifestEntry?.sourceName || target.sourceId,
        outcome: 'not_found',
        previousState: null,
        newState: null,
        blockingReasons: [`Source "${target.sourceId}" was not found in Firestore /sources.`],
      });
      continue;
    }

    const effectiveNotes = cleanText(
      target.manifestEntry?.ownerVerificationNotes || globalNotes
    );
    const connectorType = inferEffectiveConnectorTypeForActivation(existing);
    const evalRes = evaluateSourceActivationEligibility({
      source: existing,
      connectorType,
      explicitAuthorizationOverrideNote: input.explicitAuthorizationOverrideNote,
    });
    const blockingReasons = [...evalRes.blockingReasons];

    if (effectiveNotes.length < 10) {
      blockingReasons.push(
        'Explicit owner verification notes (>= 10 characters) are required via --notes/--reason or manifest ownerVerificationNotes.'
      );
    }

    if (
      target.manifestEntry &&
      target.manifestEntry.endpointUrl &&
      target.manifestEntry.endpointUrl !== existing.sourceEndpointUrl
    ) {
      blockingReasons.push(
        `Source endpoint changed in Firestore since manifest preview (${target.manifestEntry.endpointUrl} -> ${existing.sourceEndpointUrl}). Re-run preview-source-activation.`
      );
    }

    let smokeTest: SourceActivationSmokeTestResult | undefined =
      target.manifestEntry?.smokeTest;

    if (blockingReasons.length === 0 && requireSmokeTestPass) {
      if (!smokeTest || smokeTest.status !== 'passed') {
        smokeTest = await runReadOnlySourceEndpointSmokeTest({
          source: existing,
          connectorType,
          secureFetcher,
        });
      }
      if (smokeTest.status !== 'passed') {
        blockingReasons.push(
          `Live endpoint smoke test did not pass (${smokeTest.errorCode || 'FAILED'}): ${smokeTest.summary}`
        );
      }
    }

    if (
      existing.verificationStatus === 'verified' &&
      existing.permissionStatus !== 'prohibited_or_unverified' &&
      blockingReasons.length === 0
    ) {
      outcomes.push({
        sourceId: existing.id,
        sourceName: existing.name,
        outcome: 'already_approved',
        previousState: `${existing.lifecycleState} / ${existing.verificationStatus}`,
        newState: `${existing.lifecycleState} / ${existing.verificationStatus}`,
        blockingReasons: [],
        smokeTest,
      });
      continue;
    }

    if (blockingReasons.length > 0) {
      outcomes.push({
        sourceId: existing.id,
        sourceName: existing.name,
        outcome: 'blocked',
        previousState: `${existing.lifecycleState} / ${existing.verificationStatus}`,
        newState: null,
        blockingReasons,
        smokeTest,
      });
      continue;
    }

    const effectivePermissionStatus =
      input.permissionStatus ?? evalRes.recommendedPermissionStatus;
    const isAtsBoard =
      connectorType === 'greenhouse_job_board' ||
      connectorType === 'lever_job_board' ||
      connectorType === 'ashby_job_board';
    const nextPermissionBasis = cleanText(
      input.permissionBasis ||
        (isAtsBoard
          ? `Owner-verified official public ATS job board API (${connectorType}) for ${existing.name}. ${effectiveNotes}`
          : `Owner-verified official source (${effectivePermissionStatus}) for ${existing.name}. ${effectiveNotes}`)
    );

    const nextConnectorConfig = buildConnectorConfigForSource({
      sourceId: existing.id,
      ingestionMethod: existing.ingestionMethod,
      endpointUrl: existing.sourceEndpointUrl,
      existing: existing.connectorConfig,
      override: {
        connectorType,
        isEnabled: false,
        crawlPolicy: {
          requireRobotsTxt: !isAtsBoard,
          maxDepth: 1,
          maxResponseBytes: isAtsBoard
            ? 4 * 1024 * 1024
            : existing.connectorConfig?.crawlPolicy?.maxResponseBytes ?? 512 * 1024,
        },
      },
    });

    const defaultApiDocsUrl =
      existing.officialApiDocsUrl ??
      (connectorType === 'greenhouse_job_board'
        ? 'https://developers.greenhouse.io/job-board.html'
        : connectorType === 'lever_job_board'
          ? 'https://github.com/lever/postings-api'
          : connectorType === 'ashby_job_board'
            ? 'https://developers.ashbyhq.com/docs/public-job-posting-api'
            : existing.evidenceUrls?.find((u) => /docs|api|terms|legal/i.test(u)) ?? null);
    const defaultUsageTermsUrl =
      existing.usageTermsUrl ??
      (connectorType === 'greenhouse_job_board'
        ? 'https://legal.greenhouse.io/'
        : connectorType === 'lever_job_board'
          ? 'https://www.lever.co/terms-of-service/'
          : connectorType === 'ashby_job_board'
            ? 'https://www.ashbyhq.com/terms'
            : null);

    const approvedDoc: DurableSourceDocument = {
      ...existing,
      permissionStatus: effectivePermissionStatus,
      permissionBasis: nextPermissionBasis,
      robotsTxtStatus: isAtsBoard
        ? 'permitted'
        : existing.robotsTxtStatus === 'unverified'
          ? 'permitted'
          : existing.robotsTxtStatus,
      verificationStatus: 'verified',
      // Approved-but-inactive: activation is a separate explicit step
      lifecycleState: existing.lifecycleState === 'Active' ? 'Active' : 'Paused',
      healthStatus:
        existing.lifecycleState === 'Active'
          ? existing.lastSuccessAt
            ? existing.consecutiveFailures > 0
              ? 'degraded'
              : 'healthy'
            : 'never_checked'
          : 'paused',
      verifiedBy: actor.email,
      officialApiDocsUrl: defaultApiDocsUrl,
      usageTermsUrl: defaultUsageTermsUrl,
      employerRestrictions:
        existing.employerRestrictions ?? existing.accessRestrictions ?? cleanText(existing.termsNotes),
      permittedAcquisitionScope:
        existing.permittedAcquisitionScope ??
        `Read-only GET requests to verified endpoint (${existing.allowedPaths?.join(', ') || existing.sourceEndpointUrl}) within rate limit ${existing.rateLimitPerMinute} req/min.`,
      permittedDisplayScope:
        existing.permittedDisplayScope ??
        `Structured metadata and concise factual summary in EligibleIQ with canonical attribution (${existing.canonicalDomain}) and outbound official URL.`,
      permissionReviewedAt: nowIso,
      ownerReviewNotes: effectiveNotes,
      termsNotes: cleanText(
        `${existing.termsNotes ? `${existing.termsNotes} | ` : ''}Approved (${nowIso.slice(0, 10)}) by ${actor.email}: ${effectiveNotes}${
          input.explicitAuthorizationOverrideNote
            ? ` | Explicit override: ${cleanText(input.explicitAuthorizationOverrideNote)}`
            : ''
        }`
      ),
      connectorConfig:
        existing.lifecycleState === 'Active'
          ? { ...nextConnectorConfig, isEnabled: existing.connectorConfig?.isEnabled ?? true }
          : nextConnectorConfig,
      updatedAt: nowIso,
    };

    const reqCheck = validateSourceVerificationRequirements(approvedDoc);
    if (!reqCheck.canVerifyAndActivate) {
      outcomes.push({
        sourceId: existing.id,
        sourceName: existing.name,
        outcome: 'blocked',
        previousState: `${existing.lifecycleState} / ${existing.verificationStatus}`,
        newState: null,
        blockingReasons: reqCheck.blockingErrors,
        smokeTest,
      });
      continue;
    }

    if (mode === 'apply') {
      await upsertSourceInFirestore(approvedDoc, { db });
      approvedSourceIds.push(approvedDoc.id);
    }

    outcomes.push({
      sourceId: existing.id,
      sourceName: existing.name,
      outcome: mode === 'apply' ? 'approved' : 'would_approve',
      previousState: `${existing.lifecycleState} / ${existing.verificationStatus} (${existing.permissionStatus})`,
      newState: `${approvedDoc.lifecycleState} / verified (${approvedDoc.permissionStatus})`,
      blockingReasons: [],
      smokeTest,
    });
  }

  let auditEventId: string | null = null;
  if (mode === 'apply' && approvedSourceIds.length > 0) {
    auditEventId = await recordSourceAuditLog({
      db,
      actor,
      action: 'durable_sources_batch_approved',
      sourceId:
        approvedSourceIds.length === 1
          ? approvedSourceIds[0]
          : `batch_approve_${approvedSourceIds.length}`,
      sourceLabel: `Owner approved ${approvedSourceIds.length} source(s): ${approvedSourceIds.join(', ')}`,
      previousState: 'Pending Verification / unverified',
      newState: 'Paused / verified (approved_inactive)',
      reason:
        globalNotes ||
        `Owner approved ${approvedSourceIds.length} explicitly selected source(s) via reviewed manifest.`,
      timestamp: nowIso,
    });
  }

  return {
    mode,
    evaluatedCount: outcomes.length,
    approvedOrWouldApproveCount: outcomes.filter(
      (o) => o.outcome === 'approved' || o.outcome === 'would_approve'
    ).length,
    alreadyApprovedCount: outcomes.filter((o) => o.outcome === 'already_approved').length,
    blockedCount: outcomes.filter((o) => o.outcome === 'blocked').length,
    notFoundCount: outcomes.filter((o) => o.outcome === 'not_found').length,
    autoActivatedCount: 0,
    auditEventId,
    outcomes,
  };
}

/**
 * Owner-authorized activation of already-approved (`verificationStatus === 'verified'`) sources.
 * Transitions approved sources from `Paused` (approved_inactive) to `Active` with
 * `connectorConfig.isEnabled: true`. Never approves unverified sources.
 * Dry-run by default (`apply: false` performs zero Firestore writes).
 */
export async function activateApprovedSourcesBatchServer(
  actor: DurableGovernanceActor,
  input: ActivateApprovedSourcesBatchInput,
  options: { db?: Firestore | null; nowIso?: string } = {}
): Promise<ActivateApprovedSourcesBatchResult> {
  assertOwnerSuperAdminActor(actor, 'activate-sources');
  const db = getDbOrThrow(options.db);
  const nowIso = options.nowIso ?? new Date().toISOString();
  const mode: 'dry_run' | 'apply' = input.apply ? 'apply' : 'dry_run';

  const targets = resolveTargetSourceSelectionFromInput({
    sourceIds: input.sourceIds,
    manifest: input.manifest,
    nowIso,
    actionName: 'activate-sources',
  });

  const reason =
    cleanText(input.reason || '') ||
    'Owner explicitly activated verified official ATS sources for bounded durable ingestion.';

  const outcomes: ActivateApprovedSourcesBatchOutcome[] = [];
  const activatedSourceIds: string[] = [];

  for (const target of targets) {
    const existing = await getSourceFromFirestore(target.sourceId, { db });
    if (!existing) {
      outcomes.push({
        sourceId: target.sourceId,
        sourceName: target.manifestEntry?.sourceName || target.sourceId,
        outcome: 'not_found',
        previousState: null,
        newState: null,
        blockingReasons: [`Source "${target.sourceId}" was not found in Firestore /sources.`],
      });
      continue;
    }

    const blockingReasons: string[] = [];
    if (existing.verificationStatus !== 'verified') {
      blockingReasons.push(
        `Source "${existing.id}" is not approved yet (verificationStatus="${existing.verificationStatus}"). Run approve-sources before activate-sources.`
      );
    }
    if (existing.permissionStatus === 'prohibited_or_unverified') {
      blockingReasons.push(
        `Source "${existing.id}" still has permissionStatus="prohibited_or_unverified".`
      );
    }
    if (existing.lifecycleState === 'Rejected' || existing.lifecycleState === 'Disabled') {
      blockingReasons.push(
        `Source "${existing.id}" has lifecycleState="${existing.lifecycleState}" and cannot be activated.`
      );
    }

    const connectorType = inferEffectiveConnectorTypeForActivation(existing);
    const reqCheck = validateSourceVerificationRequirements(existing);
    if (!reqCheck.canVerifyAndActivate) {
      blockingReasons.push(...reqCheck.blockingErrors);
    }

    const activatedCandidate: DurableSourceDocument = {
      ...existing,
      lifecycleState: 'Active',
      healthStatus: existing.lastSuccessAt
        ? existing.consecutiveFailures > 0
          ? 'degraded'
          : 'healthy'
        : 'never_checked',
      connectorConfig: buildConnectorConfigForSource({
        sourceId: existing.id,
        ingestionMethod: existing.ingestionMethod,
        endpointUrl: existing.sourceEndpointUrl,
        existing: existing.connectorConfig,
        override: {
          connectorType,
          isEnabled: true,
        },
      }),
      updatedAt: nowIso,
    };

    const fetchCheck = validateApprovedSourceForFetch(
      activatedCandidate,
      activatedCandidate.sourceEndpointUrl,
      { allowDegraded: false }
    );
    if (!fetchCheck.allowed) {
      blockingReasons.push(...fetchCheck.reasons);
    }

    if (blockingReasons.length > 0) {
      outcomes.push({
        sourceId: existing.id,
        sourceName: existing.name,
        outcome: 'blocked',
        previousState: `${existing.lifecycleState} / ${existing.verificationStatus}`,
        newState: null,
        blockingReasons,
      });
      continue;
    }

    if (existing.lifecycleState === 'Active' && existing.connectorConfig?.isEnabled === true) {
      outcomes.push({
        sourceId: existing.id,
        sourceName: existing.name,
        outcome: 'already_active',
        previousState: 'Active / verified',
        newState: 'Active / verified',
        blockingReasons: [],
      });
      continue;
    }

    if (mode === 'apply') {
      await upsertSourceInFirestore(activatedCandidate, { db });
      activatedSourceIds.push(activatedCandidate.id);
    }

    outcomes.push({
      sourceId: existing.id,
      sourceName: existing.name,
      outcome: mode === 'apply' ? 'activated' : 'would_activate',
      previousState: `${existing.lifecycleState} / ${existing.verificationStatus}`,
      newState: 'Active / verified (connector enabled)',
      blockingReasons: [],
    });
  }

  let auditEventId: string | null = null;
  if (mode === 'apply' && activatedSourceIds.length > 0) {
    auditEventId = await recordSourceAuditLog({
      db,
      actor,
      action: 'durable_sources_batch_activated',
      sourceId:
        activatedSourceIds.length === 1
          ? activatedSourceIds[0]
          : `batch_activate_${activatedSourceIds.length}`,
      sourceLabel: `Owner activated ${activatedSourceIds.length} verified source(s): ${activatedSourceIds.join(', ')}`,
      previousState: 'Paused / verified',
      newState: 'Active / verified',
      reason,
      timestamp: nowIso,
    });
  }

  return {
    mode,
    evaluatedCount: outcomes.length,
    activatedOrWouldActivateCount: outcomes.filter(
      (o) => o.outcome === 'activated' || o.outcome === 'would_activate'
    ).length,
    alreadyActiveCount: outcomes.filter((o) => o.outcome === 'already_active').length,
    blockedCount: outcomes.filter((o) => o.outcome === 'blocked').length,
    notFoundCount: outcomes.filter((o) => o.outcome === 'not_found').length,
    auditEventId,
    outcomes,
  };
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

  const existingSources = await listSourcesFromFirestore({ db, limit: 2000 });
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

  const isAtsBoardConnector =
    candidate.recommendedConnectorType === 'greenhouse_job_board' ||
    candidate.recommendedConnectorType === 'lever_job_board' ||
    candidate.recommendedConnectorType === 'ashby_job_board';

  const connectorConfig = buildConnectorConfigForSource({
    sourceId: candidate.deterministicSourceId,
    ingestionMethod: candidate.expectedAcquisitionMethod,
    endpointUrl: endNorm.canonicalUrl,
    override: {
      ...(candidate.recommendedConnectorType
        ? { connectorType: candidate.recommendedConnectorType }
        : {}),
      isEnabled: false,
      crawlPolicy: {
        requireRobotsTxt: !isAtsBoardConnector,
        maxDepth: 1,
        maxResponseBytes: isAtsBoardConnector ? 4 * 1024 * 1024 : 512 * 1024,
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
    rateLimitPerMinute: isAtsBoardConnector ? 12 : 6,
    timeoutMs: Math.round(
      Math.max(
        isAtsBoardConnector ? 10_000 : 8000,
        Number(platformSettings.ingestion.httpProbeTimeoutMs) || 8000
      )
    ),
    maxRecordsPerRun: isAtsBoardConnector
      ? Math.min(100, Math.max(50, Math.round(Number(platformSettings.ingestion.maxRecordsPerSource) || 50)))
      : Math.min(50, Math.round(Number(platformSettings.ingestion.maxRecordsPerSource) || 50)),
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

  const isAtsBoardConnector =
    candidate.recommendedConnectorType === 'greenhouse_job_board' ||
    candidate.recommendedConnectorType === 'lever_job_board' ||
    candidate.recommendedConnectorType === 'ashby_job_board';

  const connectorConfig = buildConnectorConfigForSource({
    sourceId: candidate.deterministicSourceId,
    ingestionMethod: candidate.expectedAcquisitionMethod,
    endpointUrl: endNorm.canonicalUrl,
    override: {
      ...(candidate.recommendedConnectorType
        ? { connectorType: candidate.recommendedConnectorType }
        : {}),
      isEnabled: false,
      crawlPolicy: {
        requireRobotsTxt: !isAtsBoardConnector,
        maxDepth: 1,
        maxResponseBytes: isAtsBoardConnector ? 4 * 1024 * 1024 : 512 * 1024,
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
    rateLimitPerMinute: isAtsBoardConnector ? 12 : 6,
    timeoutMs: Math.min(
      30_000,
      Math.round(
        candidate.defaultTimeoutMs && Number.isFinite(candidate.defaultTimeoutMs)
          ? candidate.defaultTimeoutMs
          : Math.max(isAtsBoardConnector ? 10_000 : 8000, httpProbeTimeoutMs || 8000)
      )
    ),
    maxRecordsPerRun: isAtsBoardConnector
      ? Math.min(100, Math.max(50, Math.round(maxRecordsPerSource || 50)))
      : Math.min(50, Math.round(maxRecordsPerSource || 50)),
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
    officialApiDocsUrl: candidate.officialApiDocsUrl ?? null,
    usageTermsUrl: candidate.usageTermsUrl ?? null,
    employerRestrictions: candidate.employerRestrictions ?? cleanText(candidate.accessRestrictions),
    permittedAcquisitionScope: candidate.permittedAcquisitionScope ?? null,
    permittedDisplayScope: candidate.permittedDisplayScope ?? null,
    permissionReviewedAt: null,
    ownerReviewNotes: null,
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
  const existingSources = await listSourcesFromFirestore({ db, limit: 2000 });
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

  const existingSources = await listSourcesFromFirestore({ db, limit: 2000 });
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

  const siblingSources = (await listSourcesFromFirestore({ db, limit: 2000 })).filter(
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

export interface SourcePermissionAuditEntry {
  sourceId: string;
  sourceName: string;
  lifecycleState: SourceLifecycleState;
  verificationStatus: SourceVerificationStatus;
  permissionStatus: SourcePermissionStatus;
  connectorType: ConnectorType;
  compliant: boolean;
  missingFields: string[];
  warnings: string[];
  actionTaken:
    | 'none_compliant'
    | 'would_flag'
    | 'would_pause'
    | 'paused_insufficient_permission'
    | 'backfilled_verified_metadata'
    | 'would_backfill_metadata';
}

export interface AuditSourcePermissionComplianceInput {
  sourceIds?: string[];
  onlyActiveOrVerified?: boolean;
  pauseNonCompliant?: boolean;
  backfillVerifiedMasterMetadata?: boolean;
  reason?: string;
  apply?: boolean;
}

export interface AuditSourcePermissionComplianceResult {
  mode: 'dry_run' | 'apply';
  auditedCount: number;
  compliantCount: number;
  nonCompliantCount: number;
  pausedCount: number;
  backfilledCount: number;
  auditEventId: string | null;
  entries: SourcePermissionAuditEntry[];
}

export async function auditSourcePermissionComplianceServer(
  actor: DurableGovernanceActor,
  input: AuditSourcePermissionComplianceInput = {},
  options: { db?: Firestore | null; nowIso?: string } = {}
): Promise<AuditSourcePermissionComplianceResult> {
  assertOwnerSuperAdminActor(actor, 'audit-source-permissions');
  const db = getDbOrThrow(options.db);
  const nowIso = options.nowIso ?? new Date().toISOString();
  const mode: 'dry_run' | 'apply' = input.apply ? 'apply' : 'dry_run';
  const pauseNonCompliant = input.pauseNonCompliant === true;
  const backfillVerified = input.backfillVerifiedMasterMetadata === true;

  const allSources = await listSourcesFromFirestore({ db, limit: 500 });
  const targetSet =
    input.sourceIds && input.sourceIds.length > 0 ? new Set(input.sourceIds) : null;
  const onlyActiveOrVerified = input.onlyActiveOrVerified ?? true;

  const selectedSources = allSources.filter((source) => {
    if (targetSet) return targetSet.has(source.id);
    if (!onlyActiveOrVerified) return true;
    return (
      source.lifecycleState === 'Active' ||
      source.lifecycleState === 'Degraded' ||
      source.verificationStatus === 'verified'
    );
  });

  const candidateById = new Map(
    MASTER_SOURCE_CANDIDATES.map((cand) => [cand.deterministicSourceId, cand] as const)
  );

  const entries: SourcePermissionAuditEntry[] = [];
  let compliantCount = 0;
  let nonCompliantCount = 0;
  let pausedCount = 0;
  let backfilledCount = 0;
  const modifiedSourceIds: string[] = [];

  for (const source of selectedSources) {
    const connectorType = inferEffectiveConnectorTypeForActivation(source);
    let working = { ...source };
    let didBackfill = false;

    if (backfillVerified && working.verificationStatus === 'verified') {
      const cand = candidateById.get(working.id);
      const nextTimeout =
        cand?.defaultTimeoutMs && working.timeoutMs < cand.defaultTimeoutMs
          ? Math.min(30_000, cand.defaultTimeoutMs)
          : working.timeoutMs;
      const candidatePatch: Partial<DurableSourceDocument> = {};
      if (!working.officialApiDocsUrl && cand?.officialApiDocsUrl) {
        candidatePatch.officialApiDocsUrl = cand.officialApiDocsUrl;
      }
      if (!working.usageTermsUrl && cand?.usageTermsUrl) {
        candidatePatch.usageTermsUrl = cand.usageTermsUrl;
      }
      if (!working.employerRestrictions && cand?.employerRestrictions) {
        candidatePatch.employerRestrictions = cand.employerRestrictions;
      }
      if (!working.permittedAcquisitionScope && cand?.permittedAcquisitionScope) {
        candidatePatch.permittedAcquisitionScope = cand.permittedAcquisitionScope;
      }
      if (!working.permittedDisplayScope && cand?.permittedDisplayScope) {
        candidatePatch.permittedDisplayScope = cand.permittedDisplayScope;
      }
      if (!working.permissionReviewedAt && working.verifiedBy) {
        candidatePatch.permissionReviewedAt = working.updatedAt || nowIso;
      }
      if (!working.ownerReviewNotes && working.termsNotes) {
        candidatePatch.ownerReviewNotes = working.termsNotes;
      }
      if (nextTimeout !== working.timeoutMs) {
        candidatePatch.timeoutMs = nextTimeout;
      }
      if (Object.keys(candidatePatch).length > 0) {
        working = { ...working, ...candidatePatch, updatedAt: nowIso };
        didBackfill = true;
      }
    }

    const missingFields: string[] = [];
    const warnings: string[] = [];

    if (working.permissionStatus === 'prohibited_or_unverified') {
      missingFields.push('permissionStatus (currently prohibited_or_unverified)');
    }
    if (!hasDocumentedApiOrTermsEvidence(working)) {
      missingFields.push('officialApiDocsUrl or usageTermsUrl / documented evidenceUrls');
    }
    if (!working.employerRestrictions) {
      missingFields.push('employerRestrictions');
    }
    if (!working.permittedAcquisitionScope) {
      missingFields.push('permittedAcquisitionScope');
    }
    if (!working.permittedDisplayScope) {
      missingFields.push('permittedDisplayScope');
    }
    if (!working.permissionReviewedAt) {
      missingFields.push('permissionReviewedAt');
    }
    if (!working.ownerReviewNotes) {
      warnings.push('ownerReviewNotes is empty.');
    }

    const isCompliant =
      working.permissionStatus !== 'prohibited_or_unverified' &&
      hasDocumentedApiOrTermsEvidence(working) &&
      Boolean(working.permittedAcquisitionScope) &&
      Boolean(working.permittedDisplayScope);

    if (isCompliant) {
      compliantCount += 1;
      if (didBackfill && mode === 'apply') {
        await upsertSourceInFirestore(working, { db });
        backfilledCount += 1;
        modifiedSourceIds.push(working.id);
      } else if (didBackfill) {
        backfilledCount += 1;
      }
      entries.push({
        sourceId: working.id,
        sourceName: working.name,
        lifecycleState: working.lifecycleState,
        verificationStatus: working.verificationStatus,
        permissionStatus: working.permissionStatus,
        connectorType,
        compliant: true,
        missingFields,
        warnings,
        actionTaken: didBackfill
          ? mode === 'apply'
            ? 'backfilled_verified_metadata'
            : 'would_backfill_metadata'
          : 'none_compliant',
      });
      continue;
    }

    nonCompliantCount += 1;
    const canPause =
      pauseNonCompliant &&
      (working.lifecycleState === 'Active' || working.lifecycleState === 'Degraded');

    if (canPause) {
      if (mode === 'apply') {
        const pausedDoc: DurableSourceDocument = {
          ...working,
          lifecycleState: 'Paused',
          healthStatus: 'paused',
          connectorConfig: working.connectorConfig
            ? { ...working.connectorConfig, isEnabled: false }
            : working.connectorConfig,
          ownerReviewNotes: cleanText(
            input.reason ||
              working.ownerReviewNotes ||
              `Paused by permission compliance audit: missing ${missingFields.join(', ')}`
          ),
          updatedAt: nowIso,
        };
        await upsertSourceInFirestore(pausedDoc, { db });
        pausedCount += 1;
        modifiedSourceIds.push(pausedDoc.id);
      } else {
        pausedCount += 1;
      }
    } else if (didBackfill && mode === 'apply') {
      await upsertSourceInFirestore(working, { db });
      backfilledCount += 1;
      modifiedSourceIds.push(working.id);
    }

    entries.push({
      sourceId: working.id,
      sourceName: working.name,
      lifecycleState: working.lifecycleState,
      verificationStatus: working.verificationStatus,
      permissionStatus: working.permissionStatus,
      connectorType,
      compliant: false,
      missingFields,
      warnings,
      actionTaken: canPause
        ? mode === 'apply'
          ? 'paused_insufficient_permission'
          : 'would_pause'
        : 'would_flag',
    });
  }

  let auditEventId: string | null = null;
  if (mode === 'apply' && modifiedSourceIds.length > 0) {
    auditEventId = await recordSourceAuditLog({
      db,
      actor,
      action: 'source_permission_compliance_audit',
      sourceId:
        modifiedSourceIds.length === 1
          ? modifiedSourceIds[0]
          : `permission_audit_${modifiedSourceIds.length}`,
      sourceLabel: `Permission audit (${compliantCount} compliant, ${nonCompliantCount} flagged, ${pausedCount} paused, ${backfilledCount} metadata backfilled)`,
      newState: pauseNonCompliant ? 'Paused non-compliant sources' : 'Audited sources',
      reason: cleanText(
        input.reason ||
          `Owner audited ${selectedSources.length} source(s) for documented permission evidence and acquisition/display scope.`
      ),
      timestamp: nowIso,
    });
  }

  return {
    mode,
    auditedCount: selectedSources.length,
    compliantCount,
    nonCompliantCount,
    pausedCount,
    backfilledCount,
    auditEventId,
    entries,
  };
}

