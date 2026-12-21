/**
 * EligibleIQ — Unified Owner-Operated Production Activation & Ingestion CLI (C02.03A)
 *
 * Designed to be executed directly from Windows PowerShell (or Linux/macOS shells)
 * using the owner's authorized Firebase Admin credentials (FIREBASE_SERVICE_ACCOUNT_KEY
 * as raw/Base64 JSON or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY).
 *
 * Reuses EligibleIQ's existing authoritative services — zero parallel databases,
 * ingestion engines, authentication systems, or source registries.
 *
 * Supported operations:
 *   - inventory
 *   - reconcile-legacy
 *   - onboard-sources
 *   - onboard-programs
 *   - onboard-exams
 *   - list-source-status
 *   - run-ingestion
 *   - recover-incomplete-ats
 *   - refresh-pending-ats
 *   - inspect-staging
 *   - import-candidates
 *   - review-candidates
 *   - publish-approved
 *   - verify-public-catalogue
 *
 * Safety & Governance Guarantees:
 *   - Explicitly verifies Firebase Auth identity, verified email, active `super_admin` role,
 *     target Firebase project (`maukaloop`), and named Firestore database
 *     (`ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11`) before executing any operation.
 *   - Dry-run by default; requires `--apply` for Firestore writes.
 *   - Publication requires separate explicit `--approve-publish` AND explicit `--ids=...` or
 *     reviewed `--manifest=...`; refuses unreviewed bulk publication.
 *   - Never prints private keys, service account JSON, or Firebase ID tokens.
 */

import { repairPublishedAtsSourceLinks } from '@/lib/ingestion/published-ats-source-repair';
import fs from 'node:fs';
import path from 'node:path';
import type { Firestore } from 'firebase-admin/firestore';
import { loadBackendEnvConfig } from '@/lib/backend/config/env';
import {
  getFirebaseAdminAuth,
  getFirebaseAdminFirestore,
} from '@/lib/backend/firebase-admin';
import { createFirestoreAdminRoleRepository } from '@/lib/backend/auth/admin-role-registry';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import { collectCatalogueDiagnostics } from '@/lib/admin/catalogue-diagnostics';
import {
  auditCataloguePublicationsServer,
  auditPublicProjectionsServer,
  diagnoseRawCatalogueRecordsServer,
  loadAdminOpportunityCatalogue,
  loadPublishedOpportunityCatalogue,
  reconcileLegacyCatalogueServer,
  reconcilePublicProjectionsServer,
  repairIncompatibleCatalogueRecordsServer,
  type CatalogueDiagnosticOutcome,
} from '@/lib/catalogue/server';
import {
  hasRecordedVerificationEvidence,
  isActionablePublicRecord,
  readCatalogueRecord,
} from '@/lib/catalogue/records';
import { isOpportunityDeadlineExpired, type OpportunityRecord } from '@/lib/opportunities-data';
import {
  activateApprovedSourcesBatchServer,
  approveSourcesBatchServer,
  auditSourcePermissionComplianceServer,
  onboardMasterCandidatesBatchDurableServer,
  previewMasterSourceBatchOnboardingServer,
  previewSourceActivationServer,
  type SourceActivationManifestV1,
} from '@/lib/ingestion/durable-source-governance';
import {
  getRawRecordsByIdentitiesFromFirestore,
  getStagingItemFromFirestore,
  listSourcesFromFirestore,
  listStagingItemsFromFirestore,
  type DurableIngestionStagingItem,
  type DurableRawRecordDocument,
} from '@/lib/ingestion/durable-firestore-store';
import { planTargetedAtsEnrichment, runDurableIngestionBatch } from '@/lib/ingestion/durable-ingestion-orchestrator';
import { runAutomaticAtsRecovery } from '@/lib/ingestion/ats-recovery-planner';
import { runPendingAtsEvidenceRefresh } from '@/lib/ingestion/ats-evidence-refresh';
import { CATALOGUE_MAINTENANCE_PHASES, runOwnerCatalogueMaintenance, auditPublishedMonitoring, type CatalogueMaintenancePhase } from '@/lib/ingestion/scheduled-catalogue-maintenance';
import {
  EXAM_DEFINITIONS_COLLECTION,
  RECURRING_PROGRAMS_COLLECTION,
  onboardCanonicalExamsBatchServer,
  onboardCanonicalProgramsBatchServer,
  getCanonicalProgramsBaseline,
} from '@/lib/programs-exams/server';
import { EXAM_PASSPORT_PRESETS } from '@/lib/passport/exam-passport';
import {
  auditOrReconcileStagingServer,
  buildBulkReviewReport,
  formatBulkReviewReportAsCsv,
  importPortableCandidatesServer,
  parseJsonWithOptionalBom,
  parsePortableCandidatesContent,
  publishApprovedCandidatesServer,
  reconcilePendingCandidatesFromDatasetServer,
  reconcilePublishedCatalogueFromDatasetServer,
  stripUtf8Bom,
  type BulkPublishApprovalManifestV1,
  type BulkReviewCandidateReportItem,
} from '@/lib/catalogue/bulk-import-and-review';
import {
  revalidateCatalogueEvidenceServer,
  type RevalidationScope,
} from '@/lib/catalogue/evidence-revalidation';
import type { MasterSourceCandidateGroup } from '@/lib/ingestion/master-source-library';
import {
  formatDiscoveryVerificationReportAsCsv,
  verifyDiscoveredEmployerSources,
  type DiscoveryVerifierOptions,
} from '@/lib/ingestion/employer-discovery-verifier';
import {
  formatEvidenceAssessmentsAsCsv,
  runEvidenceAssessmentBatchServer,
} from '@/lib/ingestion/evidence-assessment-service';

import {
  parseStagingEligibilityRepairPreview,
  runStagingEligibilityRepairServer,
} from '@/lib/ingestion/staging-eligibility-repair';

import { parseStaleProposalPreview, runStaleProposalSupersessionServer } from '@/lib/ingestion/stale-staging-supersession';

export const EXPECTED_PRODUCTION_PROJECT_ID = 'maukaloop';
export const EXPECTED_PRODUCTION_DATABASE_ID = 'ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11';

export const SUPPORTED_CLI_OPERATIONS = [
  'inventory',
  'audit-publications',
  'audit-projections',
  'reconcile-projections',
  'reconcile-published',
  'diagnose-records',
  'repair-records',
  'reconcile-legacy',
  'onboard-sources',
  'preview-source-activation',
  'approve-sources',
  'activate-sources',
  'audit-source-permissions',
  'onboard-programs',
  'onboard-exams',
  'list-source-status',
  'run-ingestion',
  'recover-incomplete-ats',
  'refresh-pending-ats',
  'maintain-local-catalogue',
  'audit-published-monitoring',
  'repair-published-ats-sources',
  'inspect-staging',
  'audit-staging-quality',
  'reconcile-staging',
  'import-candidates',
  'correct-pending',
  'revalidate-evidence',
  'review-candidates',
  'publish-approved',
  'verify-public-catalogue',
  'verify-discovered-sources',
  'assess-evidence',
  'repair-staging-eligibility',
  'supersede-stale-proposals',
] as const;

export type CatalogueCliOperation = (typeof SUPPORTED_CLI_OPERATIONS)[number];

export interface ParsedCatalogueCliArgs {
  operation: CatalogueCliOperation | null;
  email: string | null;
  uid: string | null;
  apply: boolean;
  approvePublish: boolean;
  submitForVerification: boolean;
  starterBatch: boolean;
  skipSmokeTest: boolean;
  supersedeNoisyChg: boolean;
  pauseNonCompliant: boolean;
  backfillVerifiedMetadata: boolean;
  verifyLive: boolean;
  maintenancePhase: CatalogueMaintenancePhase | 'all';
  provider: string | null;
  segment: string | null;
  onlyIndiaRelevant: boolean;
  onlyUnresolved: boolean;
  onlyUnsupported: boolean;
  batchSize: number | null;
  maxRequests: number | null;
  checkpoint: string | null;
  resumeCheckpoint: boolean;
  file: string | null;
  manifest: string | null;
  out: string | null;
  csvOut: string | null;
  ids: string[];
  sourceIds: string[];
  group: string | null;
  scope: RevalidationScope;
  maxRecords: number | null;
  maxSources: number | null;
  reason: string | null;
  notes: string | null;
  authorizationOverride: string | null;
  format: 'json' | 'jsonl' | 'csv' | 'auto';
  allowNonDefaultTarget: boolean;
  help: boolean;
}

export function parseCatalogueCliArgs(argv: string[]): ParsedCatalogueCliArgs {
  const result: ParsedCatalogueCliArgs = {
    operation: null,
    email: null,
    uid: null,
    apply: false,
    approvePublish: false,
    submitForVerification: false,
    starterBatch: false,
    skipSmokeTest: false,
    supersedeNoisyChg: false,
    pauseNonCompliant: false,
    backfillVerifiedMetadata: false,
    verifyLive: false,
    maintenancePhase: 'all',
    provider: null,
    segment: null,
    onlyIndiaRelevant: false,
    onlyUnresolved: false,
    onlyUnsupported: false,
    batchSize: null,
    maxRequests: null,
    checkpoint: null,
    resumeCheckpoint: false,
    file: null,
    manifest: null,
    out: null,
    csvOut: null,
    ids: [],
    sourceIds: [],
    group: null,
    scope: 'pending',
    maxRecords: null,
    maxSources: null,
    reason: null,
    notes: null,
    authorizationOverride: null,
    format: 'auto',
    allowNonDefaultTarget: false,
    help: false,
  };

  for (const rawArg of argv) {
    const arg = String(rawArg || '').trim();
    if (!arg) continue;
    if (arg === '--help' || arg === '-h') {
      result.help = true;
      continue;
    }
    if (arg === '--apply') {
      result.apply = true;
      continue;
    }
    if (arg === '--approve-publish') {
      result.approvePublish = true;
      continue;
    }
    if (arg === '--submit-for-verification') {
      result.submitForVerification = true;
      continue;
    }
    if (arg === '--starter-batch') {
      result.starterBatch = true;
      continue;
    }
    if (arg === '--skip-smoke-test') {
      result.skipSmokeTest = true;
      continue;
    }
    if (arg === '--supersede-noisy-chg') {
      result.supersedeNoisyChg = true;
      continue;
    }
    if (arg === '--pause-non-compliant') {
      result.pauseNonCompliant = true;
      continue;
    }
    if (arg === '--backfill-verified-metadata') {
      result.backfillVerifiedMetadata = true;
      continue;
    }
    if (arg === '--verify-live') {
      result.verifyLive = true;
      continue;
    }
    if (arg === '--only-india-relevant') {
      result.onlyIndiaRelevant = true;
      continue;
    }
    if (arg === '--only-unresolved') {
      result.onlyUnresolved = true;
      continue;
    }
    if (arg === '--only-unsupported') {
      result.onlyUnsupported = true;
      continue;
    }
    if (arg === '--resume') {
      result.resumeCheckpoint = true;
      continue;
    }
    if (arg === '--allow-non-default-target') {
      result.allowNonDefaultTarget = true;
      continue;
    }
    if (arg.startsWith('--phase=')) {
      const phase = arg.slice('--phase='.length).trim();
      if (phase !== 'all' && !(CATALOGUE_MAINTENANCE_PHASES as readonly string[]).includes(phase)) {
        throw new Error('Invalid maintenance phase: use all, expiry, offline, live, published or published_web.');
      }
      result.maintenancePhase = phase as CatalogueMaintenancePhase | 'all';
      continue;
    }
    if (arg.startsWith('--provider=')) {
      result.provider = arg.slice('--provider='.length).trim().toLowerCase() || null;
      continue;
    }
    if (arg.startsWith('--segment=')) {
      result.segment = arg.slice('--segment='.length).trim() || null;
      continue;
    }
    if (arg.startsWith('--checkpoint=')) {
      result.checkpoint = arg.slice('--checkpoint='.length).trim() || null;
      continue;
    }
    if (arg.startsWith('--batch-size=')) {
      const n = Number(arg.slice('--batch-size='.length).trim());
      if (Number.isInteger(n) && n >= 1 && n <= 25) result.batchSize = n;
      continue;
    }
    if (arg.startsWith('--max-requests=')) {
      const n = Number(arg.slice('--max-requests='.length).trim());
      if (Number.isInteger(n) && n >= 1 && n <= 50) result.maxRequests = n;
      continue;
    }
    if (arg.startsWith('--email=')) {
      result.email = arg.slice('--email='.length).trim().toLowerCase() || null;
      continue;
    }
    if (arg.startsWith('--uid=')) {
      result.uid = arg.slice('--uid='.length).trim() || null;
      continue;
    }
    if (arg.startsWith('--file=')) {
      result.file = arg.slice('--file='.length).trim() || null;
      continue;
    }
    if (arg.startsWith('--manifest=')) {
      result.manifest = arg.slice('--manifest='.length).trim() || null;
      continue;
    }
    if (arg.startsWith('--out=')) {
      result.out = arg.slice('--out='.length).trim() || null;
      continue;
    }
    if (arg.startsWith('--csv-out=')) {
      result.csvOut = arg.slice('--csv-out='.length).trim() || null;
      continue;
    }
    if (arg.startsWith('--ids=')) {
      result.ids = arg
        .slice('--ids='.length)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      continue;
    }
    if (arg.startsWith('--source-ids=')) {
      result.sourceIds = arg
        .slice('--source-ids='.length)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      continue;
    }
    if (arg.startsWith('--group=')) {
      result.group = arg.slice('--group='.length).trim() || null;
      continue;
    }
    if (arg.startsWith('--scope=')) {
      const sc = arg.slice('--scope='.length).trim().toLowerCase();
      if (sc === 'pending' || sc === 'published' || sc === 'all') {
        result.scope = sc;
      }
      continue;
    }
    if (arg.startsWith('--max-records=')) {
      const n = Number(arg.slice('--max-records='.length).trim());
      if (Number.isInteger(n) && n >= 1 && n <= 100) result.maxRecords = n;
      continue;
    }
    if (arg.startsWith('--max-sources=')) {
      const n = Number(arg.slice('--max-sources='.length).trim());
      if (Number.isInteger(n) && n >= 1 && n <= 20) result.maxSources = n;
      continue;
    }
    if (arg.startsWith('--reason=')) {
      result.reason = arg.slice('--reason='.length).trim() || null;
      continue;
    }
    if (arg.startsWith('--notes=')) {
      result.notes = arg.slice('--notes='.length).trim() || null;
      continue;
    }
    if (arg.startsWith('--authorization-override=')) {
      result.authorizationOverride = arg.slice('--authorization-override='.length).trim() || null;
      continue;
    }
    if (arg.startsWith('--format=')) {
      const f = arg.slice('--format='.length).trim().toLowerCase();
      if (f === 'json' || f === 'jsonl' || f === 'csv' || f === 'auto') result.format = f;
      continue;
    }
    if (!arg.startsWith('--') && result.operation === null) {
      if ((SUPPORTED_CLI_OPERATIONS as readonly string[]).includes(arg)) {
        result.operation = arg as CatalogueCliOperation;
      }
    }
  }

  return result;
}

export interface ProductionTargetCheckResult {
  valid: boolean;
  projectId: string | null;
  databaseId: string;
  errors: string[];
}

export function validateProductionTargetEnvironment(params: {
  projectId: string | null;
  databaseId: string;
  expectedProjectId?: string;
  expectedDatabaseId?: string;
}): ProductionTargetCheckResult {
  const expectedProject = params.expectedProjectId ?? EXPECTED_PRODUCTION_PROJECT_ID;
  const expectedDatabase = params.expectedDatabaseId ?? EXPECTED_PRODUCTION_DATABASE_ID;
  const errors: string[] = [];

  if (!params.projectId || params.projectId.trim() !== expectedProject) {
    errors.push(
      `Firebase project mismatch: resolved "${params.projectId ?? 'unset'}", expected "${expectedProject}".`
    );
  }
  if (!params.databaseId || params.databaseId.trim() !== expectedDatabase) {
    errors.push(
      `Firestore database mismatch: resolved "${params.databaseId || 'unset'}", expected "${expectedDatabase}".`
    );
  }

  return {
    valid: errors.length === 0,
    projectId: params.projectId,
    databaseId: params.databaseId,
    errors,
  };
}

export interface MinimalAuthAdminAdapter {
  getUserByEmail(email: string): Promise<{
    uid: string;
    email?: string;
    emailVerified: boolean;
    disabled: boolean;
    displayName?: string;
  }>;
  getUser(uid: string): Promise<{
    uid: string;
    email?: string;
    emailVerified: boolean;
    disabled: boolean;
    displayName?: string;
  }>;
}

export interface MinimalAdminRoleLookup {
  getRoleByUid(uid: string): Promise<{
    uid: string;
    email: string;
    role: string;
    status: 'active' | 'revoked';
    permissions?: string[];
  } | null>;
}

/**
 * Verifies the owner's Firebase Auth identity (active, verified email, matching explicit
 * --email/--uid) AND verifies an active `super_admin` record in Firestore `admins`.
 */
export async function verifyOwnerSuperAdminIdentity(params: {
  email: string | null;
  uid: string | null;
  auth: MinimalAuthAdminAdapter;
  roleRepo: MinimalAdminRoleLookup;
}): Promise<VerifiedServerIdentity> {
  if (!params.email && !params.uid) {
    throw new Error(
      'Explicit owner identity is required. Pass --email=<owner-email> or --uid=<owner-uid>.'
    );
  }

  const userRecord = params.uid
    ? await params.auth.getUser(params.uid)
    : await params.auth.getUserByEmail(params.email!);

  if (userRecord.disabled) {
    throw new Error(`Firebase Auth account "${userRecord.uid}" is disabled.`);
  }
  if (!userRecord.email || !userRecord.emailVerified) {
    throw new Error(
      `Firebase Auth account "${userRecord.uid}" must have a verified email address.`
    );
  }
  if (params.email && userRecord.email.toLowerCase() !== params.email.toLowerCase()) {
    throw new Error(
      `Provided --email (${params.email}) does not match Firebase Auth record email (${userRecord.email}).`
    );
  }
  if (params.uid && userRecord.uid !== params.uid) {
    throw new Error(
      `Provided --uid (${params.uid}) does not match Firebase Auth record UID (${userRecord.uid}).`
    );
  }

  const roleRec = await params.roleRepo.getRoleByUid(userRecord.uid);
  if (!roleRec || roleRec.status !== 'active' || roleRec.role !== 'super_admin') {
    throw new Error(
      `Account "${userRecord.email}" (uid=${userRecord.uid}) does not hold an active "super_admin" role in Firestore admins registry.`
    );
  }

  const nowSec = Math.floor(Date.now() / 1000);
  return {
    uid: userRecord.uid,
    email: userRecord.email.toLowerCase(),
    emailVerified: true,
    displayName: userRecord.displayName || 'EligibleIQ Owner',
    issuedAtSec: nowSec,
    expiresAtSec: nowSec + 3600,
    adminRole: 'super_admin',
    adminRecordId: roleRec.uid,
    roleStorageAvailable: true,
  };
}

function printUsage(): void {
  console.log(`
EligibleIQ Production Activation & Catalogue Operations CLI (C02.03A)

Usage:
  npx tsx scripts/catalogue-operations.ts <operation> --email=<owner-email> [options]

Operations:
  audit-published-monitoring Read-only published monitoring coverage and source-policy hold reasons
  repair-published-ats-sources Repair known legacy ATS source IDs (preview --out; apply --file=<preview> --apply; no publication)
  maintain-local-catalogue  Owner-only bounded maintenance without hosting (dry-run default; --phase=all|expiry|offline|live|published|published_web; live apply requires --verify-live)
  inventory                Read authoritative Firestore collection counts & breakdowns
  audit-publications       Read-only audit of /adminAuditLogs publication history (timestamps, operations, roles, IDs)
  audit-projections        Read-only audit comparing canonical /opportunities vs /publicOpportunities projections
  reconcile-projections    Dry-run or apply /publicOpportunities projection reconciliation (never publishes unpublished docs)
  reconcile-published      Dry-run or apply dataset & availability-gate reconciliation for already-published records
  diagnose-records         Read-only raw Firestore diagnostics (raw vs parsed counts, rejected IDs & reasons, 29-candidate check)
  repair-records           Non-destructive schema compatibility repair (dry-run default; --apply required; never auto-publishes/deletes)
  reconcile-legacy         Dry-run or apply non-destructive legacy expiry/quarantine reconciliation
  onboard-sources          Preview or apply Master Source Library batch onboarding (Draft/Pending)
  preview-source-activation Read-only governance check + live endpoint smoke test for explicit --source-ids or --starter-batch
  approve-sources          Owner approval of explicitly selected/manifested sources -> verified + Paused (dry-run default; --apply required)
  activate-sources         Owner activation of already-approved sources -> Active + connector enabled (dry-run default; --apply required)
  audit-source-permissions Audit active/verified sources for documented API/terms evidence & scope (--apply + --pause-non-compliant / --backfill-verified-metadata)
  onboard-programs         Preview or apply canonical recurring program baseline onboarding (Draft)
  onboard-exams            Preview or apply canonical examination definition onboarding (Draft)
  list-source-status       List durable /sources lifecycle, permission, governance, and health statuses
  refresh-pending-ats      Plan due pending ATS evidence refresh; --verify-live selects availability-only work; --apply persists (never publishes)
  recover-incomplete-ats   Plan bounded exact-vacancy recovery (max 12 total, 3/source; --apply fetches; never publishes)
  run-ingestion            Preview or apply durable ingestion batch; --ids targets exact pending Greenhouse, Lever or Ashby vacancies (max 3/source)
  inspect-staging          Inspect pending staging/raw revisions; --ids=<id,...> --out=<file> exports exact selected owner-review evidence (read-only)
  audit-staging-quality    Read-only audit of pending /ingestionStagingItems quality, aliases, enrichment, and normalized diffs
  reconcile-staging        Non-destructively normalize pending /ingestionStagingItems metadata (dry-run default; --apply required; never auto-publishes/deletes)
  import-candidates        Validate or import portable JSON/JSONL dataset into pending_review
  correct-pending          Non-destructively reconcile already-staged pending_review records against a corrected dataset
  revalidate-evidence      Revalidate pending/published official links, ATS APIs, and NSP portal statuses (dry-run default)
  review-candidates        Generate 4-group bulk review report, CSV review file (--csv-out), and expiring fingerprinted approval manifest
  publish-approved         Publish ONLY explicitly approved candidate IDs or reviewed manifest
  verify-public-catalogue  Verify live publicOpportunities projection & student-facing discovery
  verify-discovered-sources Validate discovery manifest offline (default) or run bounded read-only ATS probes (--verify-live) with zero Firestore writes
  assess-evidence          Run 10-point automated evidence verification (offline dry-run default; --verify-live, --apply, --out, --csv-out)
  supersede-stale-proposals  Retire only stale material proposals with a unique current pending replacement (offline preview --ids + --out; apply --file + --out + --apply)
  repair-staging-eligibility  Rebuild conflicted ATS eligibility offline (preview --ids + --out; apply --file=<preview> --out + --apply; no publication)

Required Identity Argument:
  --email=<owner-email>    OR    --uid=<owner-uid>

Safety & Control Flags:
  --apply                  Execute mutations (default is dry-run with zero Firestore writes)
  --approve-publish        Required IN ADDITION to --apply for publish-approved
  --starter-batch          Select the curated 10-board starter ATS batch for preview-source-activation
  --skip-smoke-test        Skip live read-only endpoint probe during preview-source-activation
  --supersede-noisy-chg    During audit-staging-quality / reconcile-staging, flag or supersede chg_* items with zero normalized diffs
  --pause-non-compliant    During audit-source-permissions --apply, pause Active/Degraded sources lacking documented permission evidence
  --backfill-verified-metadata During audit-source-permissions, backfill verified Master ATS API docs/terms URLs & timeout defaults
  --verify-live            Opt-in live read-only HTTP probe for verify-discovered-sources (default is offline validation only)
  --provider=<slug>        Filter verify-discovered-sources by ATS/portal provider (e.g. greenhouse, lever, ashby, smartrecruiters)
  --segment=<id>           Filter verify-discovered-sources by employer segment
  --only-india-relevant    Filter verify-discovered-sources to India-relevant leads
  --only-unresolved        Filter verify-discovered-sources to homepage-only / unresolved portal endpoints
  --only-unsupported       Filter verify-discovered-sources to unsupported ATS providers
  --batch-size=<1..25>     Bounded batch size for verify-discovered-sources live checks
  --max-requests=<1..50>   Hard HTTP request budget cap for verify-discovered-sources live checks
  --checkpoint=<path>      Optional JSON checkpoint path for incremental resume across batches
  --resume                 Resume verify-discovered-sources skipping IDs already completed in --checkpoint
  --file=<path>            Portable JSON/JSONL file path for import-candidates, correct-pending, reconcile-published, diagnose-records, or verify-discovered-sources
  --format=json|jsonl|csv|auto Override format detection (default: auto)
  --scope=pending|published|all  Scope for revalidate-evidence (default: pending)
  --manifest=<path>        Reviewed manifest JSON path (UTF-8 with/without BOM) for publish-approved, approve-sources, or activate-sources
  --ids=id1,id2,...        Explicit comma-separated candidate IDs (for publish-approved, repair-records, correct-pending, reconcile-published, audit-publications, reconcile-projections, revalidate-evidence, or verify-discovered-sources)
  --out=<path>             Optional output path to save diagnostic, audit, reconciliation, review manifest, source activation manifest, discovery verification, or revalidation report JSON
  --csv-out=<path>         Optional CSV export path for review-candidates, audit-staging-quality, reconcile-staging, or verify-discovered-sources
  --group=<group>          Optional Master Source Library group filter for onboard-sources (e.g. employer_ats_boards)
  --submit-for-verification Put newly onboarded sources in Pending Verification instead of Draft
  --source-ids=s1,s2       Explicit comma-separated source IDs for preview-source-activation, approve-sources, activate-sources, audit-source-permissions, or run-ingestion
  --max-sources=<1..20>    Bounded source cap for run-ingestion
  --max-records=<1..100>   Bounded record cap for run-ingestion, audit-publications, or revalidate-evidence
  --notes="<text>"         Explicit owner verification notes (>= 10 chars) for approve-sources
  --reason="<text>"        Audit log reason
  --authorization-override="<text>" Explicit documented authorization note (>= 20 chars) for manual-only/restricted sources
`.trim());
}

export async function runVerifyDiscoveredSourcesOperation(
  args: ParsedCatalogueCliArgs,
  overrides: Partial<DiscoveryVerifierOptions> = {}
) {
  const report = await verifyDiscoveredEmployerSources({
    manifestFilePath: args.file || args.manifest || null,
    verifyLive: args.verifyLive,
    provider: args.provider,
    segment: args.segment,
    onlyIndiaRelevant: args.onlyIndiaRelevant,
    onlyUnresolved: args.onlyUnresolved,
    onlyUnsupported: args.onlyUnsupported,
    ids: args.ids.length > 0 ? args.ids : undefined,
    batchSize: args.batchSize ?? undefined,
    maxRequests: args.maxRequests ?? undefined,
    checkpointPath: args.checkpoint ? ensureSafeLocalPath(args.checkpoint) : null,
    resumeFromCheckpoint: args.resumeCheckpoint,
    ...overrides,
  });

  if (args.out) {
    const outPath = ensureSafeLocalPath(args.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
  }

  if (args.csvOut) {
    const csvPath = ensureSafeLocalPath(args.csvOut);
    fs.mkdirSync(path.dirname(csvPath), { recursive: true });
    fs.writeFileSync(csvPath, formatDiscoveryVerificationReportAsCsv(report), 'utf8');
  }

  return report;
}

function ensureSafeLocalPath(rawFilePath: string): string {
  const resolved = path.resolve(process.cwd(), rawFilePath);
  if (!resolved) {
    throw new Error('Invalid file path.');
  }
  return resolved;
}

function readTextFileUtf8NoBom(filePath: string): string {
  return stripUtf8Bom(fs.readFileSync(filePath, 'utf8'));
}

// Inventory only: a hash match is not a verification or publication decision.
export function classifyStagingRawRevision(
  staging: Pick<DurableIngestionStagingItem, 'ingestionIdentityId' | 'sourceId' | 'externalRecordId' | 'contentHashSha256'>,
  raw: Pick<DurableRawRecordDocument, 'ingestionIdentityId' | 'sourceId' | 'externalRecordId' | 'contentHashSha256'> | null
): 'matches_current_raw' | 'stale_raw_revision' | 'raw_missing' | 'identity_conflict' | 'hash_missing' {
  if (!raw) return 'raw_missing';
  if (
    raw.ingestionIdentityId !== staging.ingestionIdentityId ||
    raw.sourceId !== staging.sourceId ||
    (raw.externalRecordId ?? null) !== (staging.externalRecordId ?? null)
  ) return 'identity_conflict';
  if (!raw.contentHashSha256 || !staging.contentHashSha256) return 'hash_missing';
  return raw.contentHashSha256 === staging.contentHashSha256
    ? 'matches_current_raw'
    : 'stale_raw_revision';
}

/** Private, selected owner-review evidence only; never an approval manifest. */
export function buildSelectedStagingReviewPacket(params: {
  ids: string[];
  staging: DurableIngestionStagingItem[];
  rawRecords: DurableRawRecordDocument[];
  canonical: OpportunityRecord[];
  nowIso: string;
}) {
  const ids = [...new Set(params.ids)];
  if (!ids.length || ids.length > 25) {
    throw new Error('Selected staging evidence requires 1–25 exact pending staging IDs.');
  }
  const stagesById = new Map(params.staging.map((item) => [item.id, item]));
  const rawByIdentity = new Map(params.rawRecords.map((raw) => [raw.ingestionIdentityId, raw]));
  const canonicalById = new Map(params.canonical.map((opp) => [opp.id, opp]));
  const entries = ids.map((id) => {
    const item = stagesById.get(id);
    if (!item || item.status !== 'pending_review') {
      throw new Error(`Staging item "${id}" is missing or no longer pending; regenerate candidate review.`);
    }
    const raw = rawByIdentity.get(item.ingestionIdentityId) ?? null;
    const rawRevisionStatus = classifyStagingRawRevision(item, raw);
    const current = item.targetOpportunityId ? canonicalById.get(item.targetOpportunityId) : undefined;
    return {
      id: item.id,
      sourceId: item.sourceId,
      externalRecordId: item.externalRecordId,
      proposalKind: item.proposalKind,
      targetOpportunityId: item.targetOpportunityId,
      contentHashSha256: item.contentHashSha256,
      currentRawContentHashSha256: raw?.contentHashSha256 ?? null,
      rawRevisionStatus,
      updatedAt: item.updatedAt,
      proposedOpportunity: item.proposedOpportunity,
      materialChanges: item.materialChanges,
      canonicalTarget: current ? {
        id: current.id, status: current.status, title: current.title, organization: current.organization,
        category: current.category, location: current.location, workMode: current.workMode,
        officialUrl: current.officialUrl, applicationUrl: current.applicationUrl,
        deadline: current.deadline, deadlineType: current.deadlineType,
        eligibleStages: current.eligibleStages, eligibleDegrees: current.eligibleDegrees,
        eligibleBranches: current.eligibleBranches, eligibleBatches: current.eligibleBatches,
        minExperienceMonths: current.minExperienceMonths, maxExperienceMonths: current.maxExperienceMonths,
        experienceRequirementStatus: current.experienceRequirementStatus,
        unknownEligibilityFields: current.unknownEligibilityFields,
        summary: current.summary, compensation: current.compensation, compensationType: current.compensationType,
      } : null,
      // Never attach an unrelated or superseded raw notice as evidence for this proposal.
      capturedNotice: raw && rawRevisionStatus === 'matches_current_raw' ? {
        title: raw.rawTitle, organization: raw.rawOrganization,
        officialUrl: raw.canonicalUrl, applicationUrl: raw.rawApplicationUrl,
        location: raw.rawLocationText, category: raw.rawCategoryHint,
        deadline: raw.rawDeadlineText, compensation: raw.rawCompensationText,
        description: raw.rawDescription, eligibilityText: raw.rawEligibilityText,
        noticeCaptureComplete: raw.noticeCaptureComplete ?? null,
        extractionValidationStatus: raw.extractionValidationStatus, lastSeenAt: raw.lastSeenAt,
      } : null,
    };
  });
  return {
    operation: 'inspect-staging',
    kind: 'selected_owner_review_evidence',
    capturedAt: params.nowIso,
    readOnly: true,
    instructions: 'Private evidence snapshot for human review only. Check current raw revision and audit; this is not an approval manifest.',
    total: entries.length,
    entries,
  };
}

async function runOperation(args: ParsedCatalogueCliArgs): Promise<void> {
  if (args.help || !args.operation) {
    printUsage();
    process.exit(args.help ? 0 : 1);
  }

  const envReport = loadBackendEnvConfig();
  const targetCheck = validateProductionTargetEnvironment({
    projectId: envReport.config.firebase.projectId,
    databaseId: envReport.config.firebase.firestoreDatabaseId,
  });

  if (!targetCheck.valid && !args.allowNonDefaultTarget) {
    console.error('[catalogue-operations] ABORTED — Target Firebase environment mismatch:');
    for (const err of targetCheck.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  const auth = getFirebaseAdminAuth();
  const db = getFirebaseAdminFirestore();
  if (!auth || !db) {
    console.error(
      '[catalogue-operations] ABORTED — Firebase Admin SDK is not initialized. Set FIREBASE_SERVICE_ACCOUNT_KEY (raw or Base64 JSON), or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY.'
    );
    process.exit(1);
  }

  const roleRepo = createFirestoreAdminRoleRepository(db);
  const actor = await verifyOwnerSuperAdminIdentity({
    email: args.email,
    uid: args.uid,
    auth,
    roleRepo,
  });

  const mode: 'dry_run' | 'apply' = args.apply ? 'apply' : 'dry_run';
  const nowIso = new Date().toISOString();

  console.log(
    JSON.stringify(
      {
        cli: 'eligibleiq-catalogue-operations',
        operation: args.operation,
        mode,
        target: {
          firebaseProjectId: envReport.config.firebase.projectId,
          firestoreDatabaseId: envReport.config.firebase.firestoreDatabaseId,
        },
        verifiedOwner: {
          uid: actor.uid,
          email: actor.email,
          adminRole: actor.adminRole,
          emailVerified: actor.emailVerified,
        },
        executedAt: nowIso,
      },
      null,
      2
    )
  );

  switch (args.operation) {
    case 'repair-published-ats-sources': {
      if (args.verifyLive || args.approvePublish || args.ids.length || args.sourceIds.length || args.manifest ||
          args.authorizationOverride || args.allowNonDefaultTarget) {
        throw new Error('Published ATS source repair uses a bounded owner-only offline plan and cannot publish.');
      }
      if (!args.out || (args.apply && !args.file) || (!args.apply && args.file)) {
        throw new Error('Require --out=<report.json>; apply additionally requires --file=<dry-run-preview.json>.');
      }
      const outputPath = ensureSafeLocalPath(args.out);
      const inputPath = args.file ? ensureSafeLocalPath(args.file) : null;
      if (inputPath === outputPath) throw new Error('Apply report must not overwrite the dry-run preview.');
      const preview = inputPath ? JSON.parse(readTextFileUtf8NoBom(inputPath)) : undefined;
      const report = await repairPublishedAtsSourceLinks(actor, { db, mode, preview, nowIso });
      fs.mkdirSync(path.dirname(outputPath), { recursive: true });
      fs.writeFileSync(outputPath, JSON.stringify(report, null, 2), 'utf8');
      console.log(JSON.stringify({ ...report, reportSavedTo: outputPath }, null, 2));
      return;
    }

    case 'audit-published-monitoring': {
      if (args.apply || args.verifyLive || args.approvePublish || args.ids.length || args.sourceIds.length || args.file || args.manifest) {
        throw new Error('Published monitoring audit is read-only, automatically scans published records, and never makes external HTTP requests.');
      }
      const report = await auditPublishedMonitoring(actor, db);
      if (args.out) {
        const outPath = ensureSafeLocalPath(args.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
      }
      // Keep console output compact; full row-by-row diagnostics are available in the report.
      const { entries, ...summary } = report;
      console.log(JSON.stringify({ ...summary, reportSavedTo: args.out || null,
        ...(args.out ? {} : { entries }) }, null, 2));
      return;
    }

    case 'maintain-local-catalogue': {
      if (args.ids.length || args.sourceIds.length || args.file || args.manifest || args.approvePublish ||
          args.authorizationOverride || args.allowNonDefaultTarget || args.maxRecords !== null ||
          args.maxSources !== null || args.maxRequests !== null) {
        throw new Error('Local maintenance automatically selects bounded production targets; explicit IDs, limits, manifests, authorization overrides and publication flags are not supported.');
      }
      const phases: CatalogueMaintenancePhase[] = args.maintenancePhase === 'all'
        ? ['expiry', 'offline', 'live', 'published', 'published_web'] : [args.maintenancePhase];
      if (mode === 'apply' && phases.some(phase => ['live', 'published', 'published_web'].includes(phase)) && !args.verifyLive) {
        throw new Error('Local live maintenance requires --apply --verify-live. Use a dry-run or --phase=expiry or --phase=offline for no external verification.');
      }
      const results: Awaited<ReturnType<typeof runOwnerCatalogueMaintenance>>[] = [];
      // Use the same UTC hourly idempotency window as the hosted scheduler.
      const windowKey = nowIso.slice(0, 13);
      for (const phase of phases) {
        const result = await runOwnerCatalogueMaintenance(actor, { db, phase, mode, verifyLive: args.verifyLive, windowKey });
        results.push(result);
        // Preserve progress if a later phase fails.
        console.log(JSON.stringify({ operation: 'maintain-local-catalogue-phase', ...result }, null, 2));
      }
      const report = {
        operation: 'maintain-local-catalogue', mode, windowKey, phases: results,
        httpRequests: results.reduce((sum, result) => sum + result.httpRequests, 0),
        expired: results.reduce((sum, result) => sum + result.expired, 0),
        persisted: results.reduce((sum, result) => sum + result.persisted, 0),
        flagged: results.reduce((sum, result) => sum + result.flagged, 0),
        sweepContinues: results.some(result => result.sweepContinues), autoPublishedCount: 0,
        reportSavedTo: args.out || null,
      };
      if (args.out) {
        const outPath = ensureSafeLocalPath(args.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
      }
      console.log(JSON.stringify(report, null, 2));
      return;
    }

    case 'inventory': {
      const diagnostics = await collectCatalogueDiagnostics({ db, nowIso });
      console.log(JSON.stringify({ operation: 'inventory', diagnostics }, null, 2));
      return;
    }

    case 'audit-publications': {
      // Strictly read-only — ignores --apply and performs zero Firestore writes.
      const pubAudit = await auditCataloguePublicationsServer(actor, {
        db,
        ids: args.ids.length > 0 ? args.ids : undefined,
        limit: args.maxRecords ?? 200,
        nowIso,
      });

      if (args.out) {
        const outPath = ensureSafeLocalPath(args.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, JSON.stringify(pubAudit, null, 2), 'utf8');
      }

      console.log(
        JSON.stringify(
          {
            operation: 'audit-publications',
            readOnly: true,
            reportSavedTo: args.out || null,
            audit: pubAudit,
          },
          null,
          2
        )
      );
      return;
    }

    case 'audit-projections': {
      // Strictly read-only — ignores --apply and performs zero Firestore writes.
      const projAudit = await auditPublicProjectionsServer(actor, { db, nowIso });

      if (args.out) {
        const outPath = ensureSafeLocalPath(args.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, JSON.stringify(projAudit, null, 2), 'utf8');
      }

      console.log(
        JSON.stringify(
          {
            operation: 'audit-projections',
            readOnly: true,
            reportSavedTo: args.out || null,
            audit: projAudit,
          },
          null,
          2
        )
      );
      return;
    }

    case 'reconcile-projections': {
      const projRes = await reconcilePublicProjectionsServer(actor, {
        db,
        mode,
        ids: args.ids.length > 0 ? args.ids : undefined,
        nowIso,
        reason: args.reason || undefined,
      });

      if (args.out) {
        const outPath = ensureSafeLocalPath(args.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, JSON.stringify(projRes, null, 2), 'utf8');
      }

      console.log(
        JSON.stringify(
          {
            operation: 'reconcile-projections',
            mode: projRes.mode,
            reportSavedTo: args.out || null,
            newlyPublishedRecordsCount: projRes.newlyPublishedRecordsCount,
            canonicalDeletesCount: projRes.canonicalDeletesCount,
            summary: {
              anomaliesBefore: projRes.auditBefore.totalAnomalyCount,
              anomaliesAfter: projRes.auditAfter.totalAnomalyCount,
              publicProjectionCountBefore: projRes.auditBefore.publicProjectionCount,
              publicProjectionCountAfter: projRes.auditAfter.publicProjectionCount,
              removedProjectionCount: projRes.removedProjectionCount,
              syncedProjectionCount: projRes.syncedProjectionCount,
            },
            outcomes: projRes.outcomes,
          },
          null,
          2
        )
      );
      return;
    }

    case 'reconcile-published': {
      const datasetPathRel = args.file || 'data/verified-opportunity-candidates-c02-03a.json';
      const resolvedPath = ensureSafeLocalPath(datasetPathRel);
      const rawContent = readTextFileUtf8NoBom(resolvedPath);
      const parsed = parsePortableCandidatesContent(
        rawContent,
        args.format === 'csv' ? 'auto' : args.format
      );
      if (parsed.parseErrors.length > 0) {
        console.error(
          JSON.stringify(
            {
              operation: 'reconcile-published',
              status: 'parse_failed',
              file: datasetPathRel,
              parseErrors: parsed.parseErrors,
            },
            null,
            2
          )
        );
        process.exit(1);
      }

      const recRes = await reconcilePublishedCatalogueFromDatasetServer(actor, parsed.candidates, {
        db,
        mode,
        onlyIds: args.ids.length > 0 ? args.ids : undefined,
        nowIso,
        reason: args.reason || undefined,
      });

      if (args.out) {
        const outPath = ensureSafeLocalPath(args.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, JSON.stringify(recRes, null, 2), 'utf8');
      }

      console.log(
        JSON.stringify(
          {
            operation: 'reconcile-published',
            mode: recRes.mode,
            file: datasetPathRel,
            reportSavedTo: args.out || null,
            destructiveDeletesPermitted: recRes.destructiveDeletesPermitted,
            duplicateCreationPermitted: recRes.duplicateCreationPermitted,
            autoPublishedUnpublishedCount: recRes.autoPublishedUnpublishedCount,
            summary: {
              evaluatedPublishedCount: recRes.evaluatedPublishedCount,
              matchedInDatasetCount: recRes.matchedInDatasetCount,
              safeMetadataCorrectionCount: recRes.safeMetadataCorrectionCount,
              transitionToExpiredCount: recRes.transitionToExpiredCount,
              transitionToPendingReviewCount: recRes.transitionToPendingReviewCount,
              noChangesCount: recRes.noChangesCount,
              skippedDatasetIdsNotPublishedCount: recRes.skippedDatasetIdsNotPublished.length,
              datasetValidationErrorCount: recRes.datasetValidationErrors.length,
            },
            outcomes: recRes.outcomes,
          },
          null,
          2
        )
      );
      return;
    }

    case 'diagnose-records': {
      // Strictly read-only — ignores --apply and performs zero Firestore writes.
      let expectedCandidateIds: string[] = [];
      const candidateFileRel = args.file || 'data/verified-opportunity-candidates-c02-03a.json';
      try {
        const resolvedDatasetPath = ensureSafeLocalPath(candidateFileRel);
        if (fs.existsSync(resolvedDatasetPath)) {
          const rawDataset = readTextFileUtf8NoBom(resolvedDatasetPath);
          const parsedDataset = parsePortableCandidatesContent(
            rawDataset,
            args.format === 'csv' ? 'auto' : args.format
          );
          expectedCandidateIds = parsedDataset.candidates
            .map((entry) => (typeof entry.candidate.id === 'string' ? entry.candidate.id.trim() : ''))
            .filter(Boolean);
        }
      } catch {
        // Optional dataset ID check; proceed with raw Firestore diagnostics even if local file is absent.
      }

      const diagReport = await diagnoseRawCatalogueRecordsServer(actor, {
        db,
        expectedCandidateIds,
        nowIso,
      });

      if (args.out) {
        const outPath = ensureSafeLocalPath(args.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, JSON.stringify(diagReport, null, 2), 'utf8');
      }

      if (diagReport.warnings.length > 0) {
        for (const w of diagReport.warnings) {
          console.error(`[catalogue-operations][diagnose-records][WARNING] ${w}`);
        }
      }

      console.log(
        JSON.stringify(
          {
            operation: 'diagnose-records',
            readOnly: true,
            reportSavedTo: args.out || null,
            datasetChecked: expectedCandidateIds.length > 0 ? candidateFileRel : null,
            report: diagReport,
          },
          null,
          2
        )
      );
      return;
    }

    case 'repair-records': {
      const repairResult = await repairIncompatibleCatalogueRecordsServer(actor, {
        db,
        mode,
        ids: args.ids.length > 0 ? args.ids : undefined,
        nowIso,
        reason: args.reason || undefined,
      });

      if (args.out) {
        const outPath = ensureSafeLocalPath(args.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, JSON.stringify(repairResult, null, 2), 'utf8');
      }

      console.log(
        JSON.stringify(
          {
            operation: 'repair-records',
            mode: repairResult.mode,
            reportSavedTo: args.out || null,
            destructiveDeletesPermitted: false,
            autoPublishedCount: repairResult.autoPublishedCount,
            deletedCount: repairResult.deletedCount,
            summary: {
              evaluatedCount: repairResult.evaluatedCount,
              repairableCount: repairResult.repairableCount,
              repairedCount: repairResult.repairedCount,
              noRepairNeededCount: repairResult.noRepairNeededCount,
              unrepairableRetainedCount: repairResult.unrepairableRetainedCount,
            },
            repairedOrRepairableRecords: repairResult.results.filter(
              (r) => r.outcome !== 'no_repair_needed'
            ),
          },
          null,
          2
        )
      );
      return;
    }

    case 'reconcile-legacy': {
      const res = await reconcileLegacyCatalogueServer(
        actor,
        {
          mode,
          ...(args.ids.length > 0 ? { opportunityIds: args.ids } : {}),
          reason:
            args.reason ||
            `Owner CLI legacy reconciliation (${mode}) executed via scripts/catalogue-operations.ts`,
        },
        { db, nowIso }
      );
      console.log(
        JSON.stringify(
          {
            operation: 'reconcile-legacy',
            mode: res.mode,
            summary: res.summary,
            planBefore: {
              totalEvaluated: res.planBefore.totalEvaluated,
              actionableVerifiedCount: res.planBefore.actionableVerifiedCount,
              pastDeadlinePublishedCount: res.planBefore.pastDeadlinePublishedCount,
              counts: res.planBefore.counts,
              expiredCandidateIds: res.planBefore.expiredCandidateIds,
              quarantineCandidateIds: res.planBefore.quarantineCandidateIds,
              staleProjectionIds: res.planBefore.staleProjectionIds,
            },
            planAfter: {
              totalEvaluated: res.planAfter.totalEvaluated,
              actionableVerifiedCount: res.planAfter.actionableVerifiedCount,
              pastDeadlinePublishedCount: res.planAfter.pastDeadlinePublishedCount,
              counts: res.planAfter.counts,
            },
            results: res.results,
          },
          null,
          2
        )
      );
      return;
    }

    case 'onboard-sources': {
      const batchInput = {
        ...(args.ids.length > 0
          ? { candidateIds: args.ids }
          : args.group
            ? { candidateGroup: args.group as MasterSourceCandidateGroup | 'all' }
            : { onboardAllEligible: true }),
        submitForVerificationImmediately: args.submitForVerification,
      };

      if (mode === 'dry_run') {
        const preview = await previewMasterSourceBatchOnboardingServer(batchInput, { db });
        console.log(
          JSON.stringify(
            {
              operation: 'onboard-sources',
              mode: 'dry_run',
              totalSelected: preview.totalSelected,
              willCreateCount: preview.willCreateCount,
              duplicateSkippedCount: preview.duplicateSkippedCount,
              validationFailedCount: preview.validationFailedCount,
              targetLifecycleState: preview.targetLifecycleState,
              byAcquisitionClassification: preview.byAcquisitionClassification,
            },
            null,
            2
          )
        );
        return;
      }

      const applied = await onboardMasterCandidatesBatchDurableServer(
        { uid: actor.uid, email: actor.email || '', adminRole: actor.adminRole },
        batchInput,
        { db, nowIso }
      );
      console.log(JSON.stringify({ operation: 'onboard-sources', mode: 'apply', result: applied }, null, 2));
      return;
    }

    case 'preview-source-activation': {
      // Strictly read-only — ignores --apply and performs zero Firestore writes.
      const manifest = await previewSourceActivationServer(
        { uid: actor.uid, email: actor.email || '', adminRole: actor.adminRole },
        {
          sourceIds: args.sourceIds.length > 0 ? args.sourceIds : undefined,
          useStarterBatch: args.starterBatch,
          runLiveSmokeTest: !args.skipSmokeTest,
          explicitAuthorizationOverrideNote: args.authorizationOverride || undefined,
        },
        { db, nowIso }
      );

      if (args.out) {
        const outPath = ensureSafeLocalPath(args.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2), 'utf8');
      }

      console.log(
        JSON.stringify(
          {
            operation: 'preview-source-activation',
            readOnly: true,
            manifestSavedTo: args.out || null,
            manifest,
          },
          null,
          2
        )
      );
      return;
    }

    case 'approve-sources': {
      let manifest: SourceActivationManifestV1 | null = null;
      if (args.manifest) {
        const manifestPath = ensureSafeLocalPath(args.manifest);
        const rawManifest = readTextFileUtf8NoBom(manifestPath);
        manifest = parseJsonWithOptionalBom<SourceActivationManifestV1>(rawManifest);
      }

      const result = await approveSourcesBatchServer(
        { uid: actor.uid, email: actor.email || '', adminRole: actor.adminRole },
        {
          sourceIds: args.sourceIds.length > 0 ? args.sourceIds : undefined,
          manifest,
          verificationNotes: args.notes || args.reason || undefined,
          explicitAuthorizationOverrideNote: args.authorizationOverride || undefined,
          apply: args.apply,
          requireSmokeTestPass: !args.skipSmokeTest,
        },
        { db, nowIso }
      );

      console.log(
        JSON.stringify(
          {
            operation: 'approve-sources',
            result,
          },
          null,
          2
        )
      );
      return;
    }

    case 'activate-sources': {
      let manifest: SourceActivationManifestV1 | null = null;
      if (args.manifest) {
        const manifestPath = ensureSafeLocalPath(args.manifest);
        const rawManifest = readTextFileUtf8NoBom(manifestPath);
        manifest = parseJsonWithOptionalBom<SourceActivationManifestV1>(rawManifest);
      }

      const result = await activateApprovedSourcesBatchServer(
        { uid: actor.uid, email: actor.email || '', adminRole: actor.adminRole },
        {
          sourceIds: args.sourceIds.length > 0 ? args.sourceIds : undefined,
          manifest,
          reason: args.reason || args.notes || undefined,
          apply: args.apply,
        },
        { db, nowIso }
      );

      console.log(
        JSON.stringify(
          {
            operation: 'activate-sources',
            result,
          },
          null,
          2
        )
      );
      return;
    }

    case 'audit-source-permissions': {
      const auditResult = await auditSourcePermissionComplianceServer(
        { uid: actor.uid, email: actor.email || '', adminRole: actor.adminRole },
        {
          sourceIds: args.sourceIds.length > 0 ? args.sourceIds : undefined,
          pauseNonCompliant: args.pauseNonCompliant,
          backfillVerifiedMasterMetadata: args.backfillVerifiedMetadata,
          reason: args.reason || args.notes || undefined,
          apply: args.apply,
        },
        { db, nowIso }
      );

      if (args.out) {
        const outPath = ensureSafeLocalPath(args.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, JSON.stringify(auditResult, null, 2), 'utf8');
      }

      console.log(
        JSON.stringify(
          {
            operation: 'audit-source-permissions',
            reportSavedTo: args.out || null,
            result: auditResult,
          },
          null,
          2
        )
      );
      return;
    }

    case 'onboard-programs': {
      const baseline = getCanonicalProgramsBaseline();
      if (mode === 'dry_run') {
        const existingSnap = await db.collection(RECURRING_PROGRAMS_COLLECTION).get();
        const existingSlugs = new Set<string>();
        for (const doc of existingSnap.docs) {
          const data = doc.data() as { slug?: string; canonicalBaselineSlug?: string };
          if (data.slug) existingSlugs.add(data.slug.toLowerCase());
          if (data.canonicalBaselineSlug) existingSlugs.add(data.canonicalBaselineSlug.toLowerCase());
        }
        const willCreate = baseline.filter((p) => !existingSlugs.has(p.slug.toLowerCase()));
        console.log(
          JSON.stringify(
            {
              operation: 'onboard-programs',
              mode: 'dry_run',
              canonicalBaselineCount: baseline.length,
              existingManagedCount: existingSnap.size,
              willCreateCount: willCreate.length,
              willSkipCount: baseline.length - willCreate.length,
              sampleSlugsToCreate: willCreate.slice(0, 15).map((p) => p.slug),
            },
            null,
            2
          )
        );
        return;
      }

      const res = await onboardCanonicalProgramsBatchServer({
        actor: {
          uid: actor.uid,
          email: actor.email || '',
          displayName: actor.displayName || 'EligibleIQ Owner',
          emailVerified: actor.emailVerified,
          role: actor.adminRole,
        },
        ...(args.ids.length > 0 ? { canonicalSlugs: args.ids } : {}),
        db,
      });
      console.log(
        JSON.stringify(
          {
            operation: 'onboard-programs',
            mode: 'apply',
            createdCount: res.createdCount,
            skippedExistingCount: res.skippedExistingCount,
            auditEventId: res.auditEvent?.id ?? null,
          },
          null,
          2
        )
      );
      return;
    }

    case 'onboard-exams': {
      if (mode === 'dry_run') {
        const existingSnap = await db.collection(EXAM_DEFINITIONS_COLLECTION).get();
        const existingIds = new Set(existingSnap.docs.map((d) => d.id));
        const willCreate = EXAM_PASSPORT_PRESETS.filter(
          (e) => !existingIds.has(`exam-${e.exam.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`)
        );
        console.log(
          JSON.stringify(
            {
              operation: 'onboard-exams',
              mode: 'dry_run',
              canonicalExamPresetsCount: EXAM_PASSPORT_PRESETS.length,
              existingManagedCount: existingSnap.size,
              estimatedWillCreateCount: willCreate.length,
              presetNames: EXAM_PASSPORT_PRESETS.map((e) => e.exam),
            },
            null,
            2
          )
        );
        return;
      }

      const res = await onboardCanonicalExamsBatchServer({
        actor: {
          uid: actor.uid,
          email: actor.email || '',
          displayName: actor.displayName || 'EligibleIQ Owner',
          emailVerified: actor.emailVerified,
          role: actor.adminRole,
        },
        ...(args.ids.length > 0 ? { canonicalExamNames: args.ids } : {}),
        db,
      });
      console.log(
        JSON.stringify(
          {
            operation: 'onboard-exams',
            mode: 'apply',
            createdCount: res.createdCount,
            skippedExistingCount: res.skippedExistingCount,
            auditEventId: res.auditEvent?.id ?? null,
          },
          null,
          2
        )
      );
      return;
    }

    case 'list-source-status': {
      const sources = await listSourcesFromFirestore({ db, limit: 1000 });
      const byLifecycle: Record<string, number> = {};
      const byPermission: Record<string, number> = {};
      const byGovernanceState: Record<string, number> = {
        pending_permission_review: 0,
        approved_inactive: 0,
        active_awaiting_first_run: 0,
        active_healthy: 0,
        active_stale: 0,
        degraded: 0,
        failing: 0,
        disabled_or_rejected: 0,
      };
      const activeApproved: Array<{
        id: string;
        name: string;
        connectorType: string;
        endpointUrl: string;
        healthStatus: string;
        lastSuccessAt: string | null;
      }> = [];

      const nowMs = Date.parse(nowIso);
      for (const s of sources) {
        byLifecycle[s.lifecycleState] = (byLifecycle[s.lifecycleState] || 0) + 1;
        byPermission[s.permissionStatus] = (byPermission[s.permissionStatus] || 0) + 1;

        if (s.lifecycleState === 'Disabled' || s.lifecycleState === 'Rejected') {
          byGovernanceState.disabled_or_rejected += 1;
        } else if (
          s.lifecycleState === 'Draft' ||
          s.lifecycleState === 'Pending Verification' ||
          s.verificationStatus !== 'verified'
        ) {
          byGovernanceState.pending_permission_review += 1;
        } else if (s.lifecycleState === 'Paused' || s.connectorConfig?.isEnabled === false) {
          byGovernanceState.approved_inactive += 1;
        } else if (s.healthStatus === 'failing' || (Number(s.consecutiveFailures) || 0) > 0) {
          byGovernanceState.failing += 1;
        } else if (s.lifecycleState === 'Degraded' || s.healthStatus === 'degraded') {
          byGovernanceState.degraded += 1;
        } else if (!s.lastSuccessAt && !s.lastSyncAt) {
          byGovernanceState.active_awaiting_first_run += 1;
        } else {
          const lastMs = Date.parse(s.lastSuccessAt || s.lastSyncAt || '');
          const pollingMs = Math.max(60, Number(s.pollingIntervalMinutes) || 1440) * 60_000;
          if (!Number.isNaN(lastMs) && nowMs - lastMs > pollingMs * 2) {
            byGovernanceState.active_stale += 1;
          } else {
            byGovernanceState.active_healthy += 1;
          }
        }

        if (s.lifecycleState === 'Active' || s.lifecycleState === 'Degraded') {
          activeApproved.push({
            id: s.id,
            name: s.name,
            connectorType: s.connectorConfig?.connectorType || s.ingestionMethod,
            endpointUrl: s.sourceEndpointUrl,
            healthStatus: s.healthStatus,
            lastSuccessAt: s.lastSuccessAt,
          });
        }
      }

      console.log(
        JSON.stringify(
          {
            operation: 'list-source-status',
            totalSources: sources.length,
            byGovernanceState,
            byLifecycle,
            byPermission,
            activeOrDegradedSources: activeApproved,
          },
          null,
          2
        )
      );
      return;
    }

    case 'refresh-pending-ats': {
      if (args.ids.length || args.file || args.manifest || args.approvePublish) {
        throw new Error('Pending ATS refresh automatically selects private evidence targets. Use --source-ids for scope; explicit IDs, manifests and publication flags are not allowed.');
      }
      const report = await runPendingAtsEvidenceRefresh(actor, {
        db, nowMs: Date.now(), mode, verifyLive: args.verifyLive,
        sourceIds: args.sourceIds, maxTargets: args.maxRecords ?? undefined,
        maxSources: args.maxSources ?? undefined, maxHttpRequests: args.maxRequests ?? undefined,
      });
      if (args.out) {
        const outPath = ensureSafeLocalPath(args.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
      }
      console.log(JSON.stringify({
        operation: report.operation, mode: report.mode, phase: report.phase,
        scannedPending: report.scannedPending, scopedPending: report.scopedPending,
        scanMayBeTruncated: report.scanMayBeTruncated, counts: report.counts,
        selectedCount: report.selectedCount, selected: report.selected,
        httpRequestsExecuted: report.httpRequestsExecuted, persistedCount: report.persistedCount,
        autoPublishedCount: report.autoPublishedCount,
        countsByReadiness: report.assessment?.countsByReadiness ?? null,
        reportSavedTo: args.out || null,
      }, null, 2));
      return;
    }

    case 'recover-incomplete-ats': {
      if (args.ids.length || args.file || args.manifest) {
        throw new Error('Automatic ATS recovery selects current pending records; use optional --source-ids for scope, not --ids, --file or --manifest.');
      }
      const report = await runAutomaticAtsRecovery({
        db, nowMs: Date.now(), triggeredBy: actor.email || actor.uid, triggerType: 'manual_admin',
        mode, sourceIds: args.sourceIds, maxTargets: args.maxRecords ?? undefined, maxSources: args.maxSources ?? undefined,
      });
      if (args.out) {
        const outPath = ensureSafeLocalPath(args.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
      }
      console.log(JSON.stringify(report, null, 2));
      return;
    }

    case 'run-ingestion': {
      if (args.ids.length > 0) {
        if (args.sourceIds.length > 0) throw new Error('Use either --ids for targeted enrichment or --source-ids for board ingestion, not both.');
        const targets = await planTargetedAtsEnrichment(args.ids, db);
        const run = mode === 'apply' ? await runDurableIngestionBatch({
          db, triggeredBy: actor.email || actor.uid, triggerType: 'manual_admin',
          targetStagingIds: args.ids,
          maxSourcesPerBatch: args.maxSources ?? new Set(targets.map((target) => target.sourceId)).size,
          maxRecordsPerSource: args.maxRecords ?? 3,
          enableGeminiAssist: false,
        }) : null;
        const report = {
          operation: 'run-ingestion', mode, targetedEnrichment: true, targets, run,
          note: 'Exact pending ATS captures only; Greenhouse detail or filtered Lever/Ashby public board responses. No full board staging, closure inference or automatic publication.',
        };
        if (args.out) {
          const outPath = ensureSafeLocalPath(args.out);
          fs.mkdirSync(path.dirname(outPath), { recursive: true });
          fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
        }
        console.log(JSON.stringify(report, null, 2));
        return;
      }
      const allSources = await listSourcesFromFirestore({ db, limit: 500 });
      const eligibleSources = allSources.filter((s) => {
        if (args.sourceIds.length > 0 && !args.sourceIds.includes(s.id)) return false;
        return (
          (s.lifecycleState === 'Active' || s.lifecycleState === 'Degraded') &&
          s.verificationStatus === 'verified' &&
          s.connectorConfig?.isEnabled === true
        );
      });

      if (mode === 'dry_run') {
        console.log(
          JSON.stringify(
            {
              operation: 'run-ingestion',
              mode: 'dry_run',
              totalSourcesInRegistry: allSources.length,
              eligibleApprovedActiveSources: eligibleSources.map((s) => ({
                id: s.id,
                name: s.name,
                connectorType: s.connectorConfig?.connectorType,
                endpointUrl: s.sourceEndpointUrl,
                permissionStatus: s.permissionStatus,
              })),
              note: 'Pass --apply to execute live durable ingestion for eligible approved sources (records are staged privately into ingestionStagingItems and never auto-published).',
            },
            null,
            2
          )
        );
        return;
      }

      const runResult = await runDurableIngestionBatch({
        db,
        triggeredBy: actor.email || actor.uid,
        triggerType: 'manual_admin',
        ...(args.sourceIds.length > 0 ? { sourceIds: args.sourceIds } : {}),
        ...(args.maxSources ? { maxSourcesPerBatch: args.maxSources } : {}),
        ...(args.maxRecords ? { maxRecordsPerSource: args.maxRecords } : {}),
      });
      const report = { operation: 'run-ingestion', mode: 'apply', run: runResult };
      if (args.out) {
        const outPath = ensureSafeLocalPath(args.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
      }
      console.log(JSON.stringify(report, null, 2));
      return;
    }

    case 'inspect-staging': {
      if (args.ids.length) {
        const ids = [...new Set(args.ids)];
        if (ids.length > 25 || !args.out || args.apply) {
          throw new Error('Selected staging evidence requires 1–25 IDs, --out, and read-only mode (no --apply).');
        }
        const fetched = await Promise.all(ids.map((id) => getStagingItemFromFirestore(id, { db })));
        const staging = fetched.filter((item): item is DurableIngestionStagingItem => item !== null);
        const rawRecords = await getRawRecordsByIdentitiesFromFirestore(staging.map((item) => item.ingestionIdentityId), { db });
        const adminCat = await loadAdminOpportunityCatalogue(actor, { db, referenceDate: nowIso });
        const packet = buildSelectedStagingReviewPacket({ ids, staging, rawRecords, canonical: adminCat.opportunities, nowIso });
        const outPath = ensureSafeLocalPath(args.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, JSON.stringify(packet, null, 2), 'utf8');
        // Keep the full source notice out of console logs.
        console.log(JSON.stringify({ operation: packet.operation, kind: packet.kind, readOnly: true,
          total: packet.total, reportSavedTo: args.out }, null, 2));
        return;
      }
      const stagingItems = await listStagingItemsFromFirestore({ db, limit: 250 });
      // Query pending records independently: historical rows must not crowd out the queue.
      const pendingStaging = await listStagingItemsFromFirestore({
        db,
        status: 'pending_review',
        limit: 500,
      });
      const rawRecords = await getRawRecordsByIdentitiesFromFirestore(
        pendingStaging.map((item) => item.ingestionIdentityId),
        { db }
      );
      const rawByIdentity = new Map(rawRecords.map((raw) => [raw.ingestionIdentityId, raw]));
      const adminCat = await loadAdminOpportunityCatalogue(actor, { db, referenceDate: nowIso });
      const pendingOpps = adminCat.opportunities.filter((o) => o.status === 'pending_review');

      const report = {
        operation: 'inspect-staging',
        capturedAt: nowIso,
        stagingSummarySampleLimitReached: stagingItems.length >= 250,
        pendingInventoryLimitReached: pendingStaging.length >= 500,
        pendingStagingInventoryCount: pendingStaging.length,
        ingestionStagingSummary: {
          total: stagingItems.length,
          pending_review: stagingItems.filter((i) => i.status === 'pending_review').length,
          approved_published: stagingItems.filter((i) => i.status === 'approved_published')
            .length,
          rejected: stagingItems.filter((i) => i.status === 'rejected').length,
          superseded: stagingItems.filter((i) => i.status === 'superseded').length,
        },
        pendingStagingItems: pendingStaging.map((i) => {
          const raw = rawByIdentity.get(i.ingestionIdentityId) ?? null;
          return {
            ingestionIdentityId: i.ingestionIdentityId,
            externalRecordId: i.externalRecordId ?? null,
            contentHashSha256: i.contentHashSha256,
            currentRawContentHashSha256: raw?.contentHashSha256 ?? null,
            currentRawLastSeenAt: raw?.lastSeenAt ?? null,
            rawRevisionStatus: classifyStagingRawRevision(i, raw),
            updatedAt: i.updatedAt,
            id: i.id,
            sourceId: i.sourceId,
            sourceName: i.sourceName,
            proposalKind: i.proposalKind,
            targetOpportunityId: i.targetOpportunityId ?? null,
            title: i.proposedOpportunity.title,
            organization: i.proposedOpportunity.organization,
            canonicalOrganization:
              i.proposedOpportunity.canonicalOrganization ?? i.proposedOpportunity.organization,
            deadline: i.proposedOpportunity.deadline,
            deadlineExactAt: i.proposedOpportunity.deadlineExactAt ?? null,
            availabilityStatus: i.proposedOpportunity.availabilityStatus ?? null,
            enrichmentStatus:
              i.enrichmentStatus ?? i.proposedOpportunity.enrichmentStatus ?? 'complete',
            audienceRelevance:
              i.audienceRelevance?.audienceRelevance ?? i.audienceRelevance?.category ?? null,
            relevanceConfidence: i.audienceRelevance?.relevanceConfidence ?? null,
            materialChangesCount: i.materialChanges.length,
            materialChanges: i.materialChanges,
            officialUrl: i.proposedOpportunity.officialUrl,
            experienceRequirementStatus:
              i.proposedOpportunity.experienceRequirementStatus ?? 'unknown',
            unknownEligibilityFields: i.proposedOpportunity.unknownEligibilityFields ?? [],
          };
        }),
        pendingReviewOpportunitiesCount: pendingOpps.length,
        pendingReviewOpportunities: pendingOpps.map((o) => ({
          id: o.id,
          title: o.title,
          organization: o.organization,
          category: o.category,
          deadline: o.deadline,
          deadlineExactAt: o.deadlineExactAt ?? null,
          officialUrl: o.officialUrl,
          experienceRequirementStatus: o.experienceRequirementStatus ?? null,
          unknownEligibilityFields: o.unknownEligibilityFields ?? [],
        })),
      };
      if (args.out) {
        const outPath = ensureSafeLocalPath(args.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
      }
      console.log(JSON.stringify(report, null, 2));
      return;
    }

    case 'audit-staging-quality': {
      // Strictly read-only audit of pending staging items.
      const auditRes = await auditOrReconcileStagingServer(actor, {
        db,
        mode: 'dry_run',
        nowIso,
        supersedeNoisyMaterialChanges: args.supersedeNoisyChg,
      });

      if (args.out) {
        const outPath = ensureSafeLocalPath(args.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, JSON.stringify(auditRes, null, 2), 'utf8');
      }
      if (args.csvOut) {
        const csvPath = ensureSafeLocalPath(args.csvOut);
        fs.mkdirSync(path.dirname(csvPath), { recursive: true });
        fs.writeFileSync(csvPath, formatBulkReviewReportAsCsv(auditRes.refreshedReport), 'utf8');
      }

      console.log(
        JSON.stringify(
          {
            operation: 'audit-staging-quality',
            readOnly: true,
            reportSavedTo: args.out || null,
            csvSavedTo: args.csvOut || null,
            destructiveDeletesPermitted: auditRes.destructiveDeletesPermitted,
            autoPublishedCount: auditRes.autoPublishedCount,
            summary: {
              totalStagingEvaluated: auditRes.totalStagingEvaluated,
              wouldNormalizeCount: auditRes.normalizedOrWouldNormalizeCount,
              wouldSupersedeNoisyChgCount: auditRes.supersededNoisyChgCount,
              employerAliasesFixedCount: auditRes.employerAliasesFixedCount,
              reclassifiedCount: auditRes.reclassifiedCount,
              readyForApprovalCount: auditRes.readyForApprovalCount,
              holdCount: auditRes.holdCount,
              materialChangeReviewCount: auditRes.materialChangeReviewCount,
              duplicateCount: auditRes.duplicateCount,
              closedCount: auditRes.closedCount,
            },
            items: auditRes.items,
          },
          null,
          2
        )
      );
      return;
    }

    case 'reconcile-staging': {
      const recRes = await auditOrReconcileStagingServer(actor, {
        db,
        mode,
        nowIso,
        reason: args.reason || undefined,
        supersedeNoisyMaterialChanges: args.supersedeNoisyChg,
      });

      if (args.out) {
        const outPath = ensureSafeLocalPath(args.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, JSON.stringify(recRes, null, 2), 'utf8');
      }
      if (args.csvOut) {
        const csvPath = ensureSafeLocalPath(args.csvOut);
        fs.mkdirSync(path.dirname(csvPath), { recursive: true });
        fs.writeFileSync(csvPath, formatBulkReviewReportAsCsv(recRes.refreshedReport), 'utf8');
      }

      console.log(
        JSON.stringify(
          {
            operation: 'reconcile-staging',
            mode: recRes.mode,
            reportSavedTo: args.out || null,
            csvSavedTo: args.csvOut || null,
            destructiveDeletesPermitted: recRes.destructiveDeletesPermitted,
            autoPublishedCount: recRes.autoPublishedCount,
            auditEventId: recRes.auditEventId,
            summary: {
              totalStagingEvaluated: recRes.totalStagingEvaluated,
              normalizedOrWouldNormalizeCount: recRes.normalizedOrWouldNormalizeCount,
              supersededNoisyChgCount: recRes.supersededNoisyChgCount,
              employerAliasesFixedCount: recRes.employerAliasesFixedCount,
              reclassifiedCount: recRes.reclassifiedCount,
              readyForApprovalCount: recRes.readyForApprovalCount,
              holdCount: recRes.holdCount,
              materialChangeReviewCount: recRes.materialChangeReviewCount,
              duplicateCount: recRes.duplicateCount,
              closedCount: recRes.closedCount,
            },
            items: recRes.items,
          },
          null,
          2
        )
      );
      return;
    }

    case 'import-candidates': {
      if (!args.file) {
        throw new Error('import-candidates requires --file=<path-to-json-or-jsonl>.');
      }
      const filePath = ensureSafeLocalPath(args.file);
      const rawContent = readTextFileUtf8NoBom(filePath);
      const parsed = parsePortableCandidatesContent(
        rawContent,
        args.format === 'csv' ? 'auto' : args.format
      );
      if (parsed.parseErrors.length > 0) {
        console.error(
          JSON.stringify(
            {
              operation: 'import-candidates',
              status: 'parse_failed',
              file: args.file,
              parseErrors: parsed.parseErrors,
            },
            null,
            2
          )
        );
        process.exit(1);
      }

      const importRes = await importPortableCandidatesServer(actor, parsed.candidates, {
        db,
        mode,
        nowIso,
        reason: args.reason || undefined,
      });

      console.log(
        JSON.stringify(
          {
            operation: 'import-candidates',
            mode: importRes.mode,
            file: args.file,
            format: parsed.format,
            datasetName: parsed.datasetName,
            summary: {
              totalEvaluated: importRes.validationReport.totalEvaluated,
              validNewCount: importRes.validationReport.validNewCount,
              duplicateCount: importRes.validationReport.duplicateCount,
              expiredRejectedCount: importRes.validationReport.expiredRejectedCount,
              invalidRejectedCount: importRes.validationReport.invalidRejectedCount,
              persistedPendingReviewCount: importRes.persistedPendingReviewIds.length,
              persistenceErrorCount: importRes.persistenceErrors.length,
              autoPublishedCount: importRes.autoPublishedCount,
            },
            persistedPendingReviewIds: importRes.persistedPendingReviewIds,
            persistenceErrors: importRes.persistenceErrors,
            perRecordReport: importRes.validationReport.items.map((item) => ({
              index: item.index,
              candidateId: item.candidateId,
              title: item.title,
              organization: item.organization,
              deadline: item.deadline,
              deadlineExactAt: item.deadlineExactAt,
              status: item.status,
              errors: item.errors,
              warnings: item.warnings,
              duplicateOfId: item.duplicateOfId,
            })),
          },
          null,
          2
        )
      );
      return;
    }

    case 'correct-pending': {
      if (!args.file) {
        throw new Error('correct-pending requires --file=<path-to-corrected-json-or-jsonl>.');
      }
      const filePath = ensureSafeLocalPath(args.file);
      const rawContent = readTextFileUtf8NoBom(filePath);
      const parsed = parsePortableCandidatesContent(
        rawContent,
        args.format === 'csv' ? 'auto' : args.format
      );
      if (parsed.parseErrors.length > 0) {
        console.error(
          JSON.stringify(
            {
              operation: 'correct-pending',
              status: 'parse_failed',
              file: args.file,
              parseErrors: parsed.parseErrors,
            },
            null,
            2
          )
        );
        process.exit(1);
      }

      const corrRes = await reconcilePendingCandidatesFromDatasetServer(actor, parsed.candidates, {
        db,
        mode,
        nowIso,
        onlyIds: args.ids.length > 0 ? args.ids : undefined,
        reason: args.reason || undefined,
      });

      if (corrRes.catalogueDiagnostics.warnings.length > 0) {
        for (const w of corrRes.catalogueDiagnostics.warnings) {
          console.error(`[catalogue-operations][correct-pending][WARNING] ${w}`);
        }
      }

      console.log(
        JSON.stringify(
          {
            operation: 'correct-pending',
            mode: corrRes.mode,
            file: args.file,
            catalogueDiagnostics: corrRes.catalogueDiagnostics,
            summary: {
              totalInDataset: corrRes.totalInDataset,
              wouldUpdateOrUpdatedCount: corrRes.wouldUpdateOrUpdatedCount,
              unchangedCount: corrRes.unchangedCount,
              skippedCount: corrRes.skippedCount,
              invalidCount: corrRes.invalidCount,
              autoPublishedCount: corrRes.autoPublishedCount,
            },
            outcomes: corrRes.outcomes,
          },
          null,
          2
        )
      );
      return;
    }

    case 'revalidate-evidence': {
      const revalReport = await revalidateCatalogueEvidenceServer(actor, {
        db,
        scope: args.scope,
        mode,
        ids: args.ids.length > 0 ? args.ids : undefined,
        maxRecords: args.maxRecords ?? 50,
        nowIso,
        reason: args.reason || undefined,
      });

      if (args.out) {
        const outPath = ensureSafeLocalPath(args.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, JSON.stringify(revalReport, null, 2), 'utf8');
      }

      if (revalReport.catalogueDiagnostics.warnings.length > 0) {
        for (const w of revalReport.catalogueDiagnostics.warnings) {
          console.error(`[catalogue-operations][revalidate-evidence][WARNING] ${w}`);
        }
      }

      console.log(
        JSON.stringify(
          {
            operation: 'revalidate-evidence',
            mode: revalReport.mode,
            scope: revalReport.scope,
            revalidatedAt: revalReport.revalidatedAt,
            diagnosticStatus: revalReport.diagnosticStatus,
            catalogueDiagnostics: revalReport.catalogueDiagnostics,
            reportSavedTo: args.out || null,
            summary: {
              totalEvaluated: revalReport.totalEvaluated,
              appliedUpdatesCount: revalReport.appliedUpdatesCount,
              autoPublishedCount: revalReport.autoPublishedCount,
              countsByStatus: revalReport.countsByStatus,
            },
            items: revalReport.items.map((it) => ({
              opportunityId: it.opportunityId,
              title: it.title,
              organization: it.organization,
              checkStrategy: it.checkStrategy,
              revalidationStatus: it.revalidationStatus,
              recommendedReviewStatus: it.recommendedReviewStatus,
              httpStatus: it.httpStatus,
              redirectedToGeneric: it.redirectedToGeneric,
              atsPostingAlive: it.atsPostingAlive,
              softClosedDetected: it.softClosedDetected,
              closedReason: it.closedReason,
              extractedDeadline: it.extractedDeadline,
              extractedAvailabilityStatus: it.extractedAvailabilityStatus,
              extractedCycleType: it.extractedCycleType,
              materialDifferences: it.materialDifferences,
              warnings: it.warnings,
              proposedPatch: it.proposedPatch,
              appliedUpdate: it.appliedUpdate,
            })),
          },
          null,
          2
        )
      );

      if (revalReport.diagnosticStatus === 'parser_incompatibility') {
        console.error(
          '[catalogue-operations][revalidate-evidence][ERROR] Raw Firestore contains pending records that were rejected by readCatalogueRecord. Run diagnose-records and repair-records before revalidating.'
        );
        process.exitCode = 2;
      }
      return;
    }

    case 'review-candidates': {
      const adminCat = await loadAdminOpportunityCatalogue(actor, { db, referenceDate: nowIso });
      const pendingStaging = await listStagingItemsFromFirestore({
        db,
        status: 'pending_review',
        limit: 250,
      });
      const pendingOpps = adminCat.opportunities.filter((o) => o.status === 'pending_review');
      const published = adminCat.opportunities.filter((o) => o.status === 'published');
      const atsPublicationGatesById = await (await import('@/lib/ingestion/ats-publication-gate')).loadAtsPublicationGates(
        pendingStaging, published, { uid: actor.uid, email: actor.email! }, { db, nowIso },
      );
      const report = buildBulkReviewReport({
        pendingOpportunities: pendingOpps,
        pendingStagingItems: pendingStaging,
        publishedOpportunities: published,
        atsPublicationGatesById,
        referenceNowIso: nowIso,
      });

      const reviewWarnings: string[] = [];
      let diagnosticStatus: CatalogueDiagnosticOutcome = 'ok';
      if (adminCat.rawOpportunityCount === 0 && pendingStaging.length === 0) {
        diagnosticStatus = 'genuinely_empty_collection';
        reviewWarnings.push(
          'Raw Firestore "opportunities" collection and pending staging items are both empty (0 documents).'
        );
      } else if (adminCat.rejectedDocuments.length > 0) {
        diagnosticStatus =
          adminCat.rawPendingReviewCount > 0 && pendingOpps.length === 0
            ? 'parser_incompatibility'
            : 'invalid_persisted_records';
        reviewWarnings.push(
          `${adminCat.rejectedDocuments.length} raw Firestore opportunity document(s) were rejected by readCatalogueRecord (raw pending_review=${adminCat.rawPendingReviewCount}, parsed pending_review=${pendingOpps.length}). Run diagnose-records and repair-records before trusting an empty review manifest.`
        );
      } else if (report.totalPendingCandidates === 0) {
        diagnosticStatus = 'no_matching_statuses';
        reviewWarnings.push(
          `Firestore contains ${adminCat.rawOpportunityCount} valid opportunity document(s), but 0 have status="pending_review" (raw status distribution: ${JSON.stringify(adminCat.rawStatusDistribution)}).`
        );
      }

      for (const w of reviewWarnings) {
        console.error(`[catalogue-operations][review-candidates][WARNING] ${w}`);
      }

      let manifestSavedTo: string | null = null;
      let csvSavedTo: string | null = null;

      if (args.format === 'csv' && args.out && !args.csvOut) {
        const csvPath = ensureSafeLocalPath(args.out);
        fs.mkdirSync(path.dirname(csvPath), { recursive: true });
        fs.writeFileSync(csvPath, formatBulkReviewReportAsCsv(report), 'utf8');
        csvSavedTo = args.out;
      } else if (args.out) {
        const outPath = ensureSafeLocalPath(args.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(
          outPath,
          JSON.stringify(report.approvalManifestTemplate, null, 2),
          'utf8'
        );
        manifestSavedTo = args.out;
      }

      if (args.csvOut) {
        const csvPath = ensureSafeLocalPath(args.csvOut);
        fs.mkdirSync(path.dirname(csvPath), { recursive: true });
        fs.writeFileSync(csvPath, formatBulkReviewReportAsCsv(report), 'utf8');
        csvSavedTo = args.csvOut;
      }

      const toCompactRow = (it: BulkReviewCandidateReportItem) => ({
        candidateId: it.candidateId,
        sourceKind: it.sourceKind,
        proposalKind: it.proposalKind,
        targetOpportunityId: it.targetOpportunityId,
        sourceId: it.sourceId,
        sourceName: it.sourceName,
        canonicalOrganization: it.canonicalOrganization,
        organization: it.organization,
        title: it.title,
        category: it.category,
        reviewStatus: it.reviewStatus,
        recommendedAction: it.recommendedAction,
        audienceRelevanceCategory: it.audienceRelevanceCategory,
        relevanceConfidence: it.relevanceConfidence,
        experienceRequirementStatus: it.experienceRequirementStatus,
        minExperienceMonths: it.minExperienceMonths,
        maxExperienceMonths: it.maxExperienceMonths,
        eligibleDegrees: it.eligibleDegrees,
        eligibleBatches: it.eligibleBatches,
        location: it.location,
        geographicEligibilityStatus: it.geographicEligibilityStatus,
        deadline: it.deadline,
        deadlineExactAt: it.deadlineExactAt,
        deadlineType: it.deadlineType,
        availabilityStatus: it.availabilityStatus,
        availabilityVerificationStatus: it.availabilityVerificationStatus,
        eligibilityVerificationStatus: it.eligibilityVerificationStatus,
        enrichmentStatus: it.enrichmentStatus,
        applicationCycleType: it.applicationCycleType,
        officialEvidenceLinks: it.officialEvidenceLinks,
        eligibilityEvidenceExcerpts: it.eligibilityEvidenceExcerpts,
        duplicateWarnings: it.duplicateWarnings,
        materialChangeSummary: it.materialChangeSummary,
        blockingReasons: it.blockingReasons,
        reviewReasons: it.reviewReasons,
        verificationWarnings: it.verificationWarnings,
        proposedCorrections: it.proposedCorrections,
        evidenceFingerprint: it.evidenceFingerprint,
        verificationReadiness: it.verificationReadiness,
        verificationFreshness: it.verificationFreshness,
        verifiedAt: it.verifiedAt,
        atsPublicationGate: it.atsPublicationGate,
        atsPublicationGateReason: it.atsPublicationGateReason,
      });

      console.log(
        JSON.stringify(
          {
            operation: 'review-candidates',
            generatedAt: report.generatedAt,
            diagnosticStatus,
            catalogueDiagnostics: {
              rawOpportunityCount: adminCat.rawOpportunityCount,
              rawStatusDistribution: adminCat.rawStatusDistribution,
              rawPendingReviewCount: adminCat.rawPendingReviewCount,
              parsedOpportunityCount: adminCat.opportunities.length,
              parsedPendingReviewCount: pendingOpps.length,
              rejectedDocumentsCount: adminCat.rejectedDocuments.length,
              rejectedDocuments: adminCat.rejectedDocuments,
              warnings: reviewWarnings,
            },
            manifestExpiresAt: report.approvalManifestTemplate.manifestExpiresAt,
            approvalManifestSavedTo: manifestSavedTo,
            csvSavedTo,
            summary: {
              totalPendingCandidates: report.totalPendingCandidates,
              readyForApprovalCount: report.readyForApprovalCount,
              materialChangeReviewCount: report.materialChangeReviewCount,
              holdNeedsVerificationCount: report.holdNeedsVerificationCount,
              rejectExpiredCount: report.rejectExpiredCount,
              rejectDuplicateCount: report.rejectDuplicateCount,
              countsByGroup: report.countsByGroup,
              countsByStatus: report.countsByStatus,
            },
            grouped: {
              evidenceBackedCandidates: report.grouped.evidenceBackedCandidates.map(toCompactRow),
              manualReviewRequired: report.grouped.manualReviewRequired.map(toCompactRow),
              metadataCorrectionRequired: report.grouped.metadataCorrectionRequired.map(toCompactRow),
              closedOrInvalidCandidates: report.grouped.closedOrInvalidCandidates.map(toCompactRow),
            },
          },
          null,
          2
        )
      );

      if (diagnosticStatus === 'parser_incompatibility') {
        console.error(
          '[catalogue-operations][review-candidates][ERROR] Raw Firestore contains pending_review records rejected by readCatalogueRecord. Run diagnose-records and repair-records.'
        );
        process.exitCode = 2;
      }
      return;
    }

    case 'publish-approved': {
      let manifest: BulkPublishApprovalManifestV1 | null = null;
      if (args.manifest) {
        const manifestPath = ensureSafeLocalPath(args.manifest);
        const rawManifest = readTextFileUtf8NoBom(manifestPath);
        manifest = parseJsonWithOptionalBom<BulkPublishApprovalManifestV1>(rawManifest);
      }

      const result = await publishApprovedCandidatesServer(
        actor,
        {
          mode,
          approvePublish: args.approvePublish,
          candidateIds: args.ids,
          manifest,
          reason: args.reason || undefined,
        },
        { db, nowIso }
      );

      console.log(
        JSON.stringify(
          {
            operation: 'publish-approved',
            result,
          },
          null,
          2
        )
      );
      return;
    }

    case 'verify-public-catalogue': {
      const liveCatalogue = await loadPublishedOpportunityCatalogue({
        db,
        strictVerifiedOnly: true,
        excludeExpired: true,
        referenceDate: nowIso,
      });

      const pubSnap = await db.collection('publicOpportunities').get();
      let projectionActionableCount = 0;
      const projectionAnomalies: Array<{ id: string; issue: string }> = [];

      for (const doc of pubSnap.docs) {
        const raw = doc.data() as Record<string, unknown>;
        const parsed = readCatalogueRecord(doc.id, raw);
        if (!parsed) {
          projectionAnomalies.push({ id: doc.id, issue: 'Failed readCatalogueRecord schema check' });
          continue;
        }
        if (!hasRecordedVerificationEvidence(parsed)) {
          projectionAnomalies.push({
            id: doc.id,
            issue: 'Missing recorded verification evidence in publicOpportunities',
          });
          continue;
        }
        if (isOpportunityDeadlineExpired(parsed, nowIso)) {
          projectionAnomalies.push({
            id: doc.id,
            issue: `Expired deadline (${parsed.deadlineExactAt || parsed.deadline}) still present in publicOpportunities`,
          });
          continue;
        }
        if (!isActionablePublicRecord(parsed, nowIso)) {
          projectionAnomalies.push({
            id: doc.id,
            issue: 'Record failed isActionablePublicRecord gate',
          });
          continue;
        }
        projectionActionableCount += 1;
      }

      console.log(
        JSON.stringify(
          {
            operation: 'verify-public-catalogue',
            verifiedAt: nowIso,
            livePublicCatalogueCount: liveCatalogue.length,
            publicOpportunitiesDocCount: pubSnap.size,
            projectionActionableCount,
            projectionAnomalyCount: projectionAnomalies.length,
            projectionAnomalies,
            liveOpportunities: liveCatalogue.map((o) => ({
              id: o.id,
              title: o.title,
              organization: o.organization,
              category: o.category,
              deadline: o.deadline,
              deadlineExactAt: o.deadlineExactAt ?? null,
              officialUrl: o.officialUrl,
              verificationStatus: o.verificationStatus,
            })),
          },
          null,
          2
        )
      );
      return;
    }

    case 'verify-discovered-sources': {
      // Always read-only against Firestore (zero Firestore writes even if --apply is passed).
      const report = await runVerifyDiscoveredSourcesOperation(args, { nowIso });
      console.log(
        JSON.stringify(
          {
            operation: 'verify-discovered-sources',
            readOnlyFirestore: true,
            verifyLive: args.verifyLive,
            reportSavedTo: args.out || null,
            csvSavedTo: args.csvOut || null,
            report,
          },
          null,
          2
        )
      );
      return;
    }

    case 'supersede-stale-proposals': {
      if (args.verifyLive || args.approvePublish) throw new Error('Stale proposal supersession is offline and cannot publish.');
      if (!args.out) throw new Error('supersede-stale-proposals requires --out=<report.json>.');
      const outputPath = ensureSafeLocalPath(args.out);
      let ids = args.ids;
      let expectedPlans: Map<string, string> | undefined;
      if (mode === 'apply') {
        if (!args.file || args.ids.length) throw new Error('Apply requires --file=<dry-run-preview.json>, not --ids.');
        const previewPath = ensureSafeLocalPath(args.file);
        if (previewPath === outputPath) throw new Error('Apply report must not overwrite the preview.');
        expectedPlans = parseStaleProposalPreview(JSON.parse(readTextFileUtf8NoBom(previewPath)));
        ids = [...expectedPlans.keys()];
        if (!ids.length) throw new Error('No safe supersession plans in preview.');
      } else if (!ids.length || args.file) {
        throw new Error('Dry run requires --ids=<comma-separated staging IDs>, not --file.');
      }
      const report = await runStaleProposalSupersessionServer(actor, { db, ids, mode, nowIso, expectedPlans });
      fs.mkdirSync(path.dirname(outputPath), { recursive: true });
      fs.writeFileSync(outputPath, JSON.stringify(report, null, 2), 'utf8');
      console.log(JSON.stringify({
        operation: 'supersede-stale-proposals', mode, reportSavedTo: outputPath,
        total: report.entries.length,
        planned: report.entries.filter((entry) => entry.action === 'supersede').length,
        skipped: report.entries.filter((entry) => entry.action === 'skipped').length,
        applied: report.entries.filter((entry) => entry.applied).length,
        entries: report.entries.map(({ stagingId, title, organization, replacementId, action, reason, applied }) =>
          ({ stagingId, title, organization, replacementId, action, reason, applied })),
        autoPublishedCount: report.autoPublishedCount, externalHttpRequests: report.externalHttpRequests,
      }, null, 2));
      return;
    }

    case 'repair-staging-eligibility': {
      if (args.verifyLive || args.approvePublish) throw new Error('Eligibility repair is strictly offline and cannot publish.');
      if (!args.out) throw new Error('repair-staging-eligibility requires --out=<report.json>.');
      const outputPath = ensureSafeLocalPath(args.out);
      let ids = args.ids;
      let expectedPlans: Map<string, string> | undefined;
      if (mode === 'apply') {
        if (!args.file || args.ids.length) throw new Error('Apply requires --file=<dry-run-preview.json>, not --ids.');
        const previewPath = ensureSafeLocalPath(args.file);
        if (previewPath === outputPath) throw new Error('Apply report must not overwrite the dry-run preview.');
        expectedPlans = parseStagingEligibilityRepairPreview(JSON.parse(readTextFileUtf8NoBom(previewPath)));
        ids = [...expectedPlans.keys()];
        if (!ids.length) throw new Error('No safe repair plans in preview; nothing to apply.');
      } else if (!ids.length || args.file) {
        throw new Error('Dry run requires --ids=<comma-separated staging IDs>, not --file.');
      }
      const repaired = await runStagingEligibilityRepairServer(actor, {
        db, ids, mode, nowIso, expectedPlans,
      });
      fs.mkdirSync(path.dirname(outputPath), { recursive: true });
      fs.writeFileSync(outputPath, JSON.stringify(repaired, null, 2), 'utf8');
      const countBy = (values: string[]) => values.reduce<Record<string, number>>((counts, key) => {
        counts[key] = (counts[key] || 0) + 1;
        return counts;
      }, {});
      console.log(JSON.stringify({
        operation: 'repair-staging-eligibility', mode, reportSavedTo: outputPath,
        total: repaired.entries.length,
        actions: countBy(repaired.entries.map((entry) => entry.action)),
        applied: repaired.entries.filter((entry) => entry.applied).length,
        predictedReadiness: countBy(repaired.entries.filter((entry) => entry.nextReadiness).map((entry) => entry.nextReadiness!)),
        skippedReasons: countBy(repaired.entries.filter((entry) => entry.action === 'skipped').map((entry) => entry.reason)),
        freshReady: repaired.entries.filter((entry) => entry.nextReadiness === 'ready_for_human_review' && entry.observationFresh)
          .map((entry) => ({ id: entry.nextStagingId, title: entry.title, organization: entry.organization })),
        autoPublishedCount: repaired.autoPublishedCount,
        externalHttpRequests: repaired.externalHttpRequests,
      }, null, 2));
      return;
    }

    case 'assess-evidence': {
      const effectiveScope =
        args.ids.length > 0
          ? 'staging'
          : args.scope === 'published'
            ? 'opportunities'
            : args.scope === 'all'
              ? 'all'
              : 'pending_review';
      const batchSummary = await runEvidenceAssessmentBatchServer(actor, {
        db,
        scope: effectiveScope,
        stagingIds: args.ids.length > 0 ? args.ids : undefined,
        sourceId: args.sourceIds.length > 0 ? args.sourceIds[0] : undefined,
        verifyLive: args.verifyLive,
        authorizeLiveVerification: args.verifyLive,
        mode,
        persist: mode === 'apply',
        maxRecords: args.batchSize ?? args.maxRecords ?? 25,
        maxHttpRequests: args.maxRequests ?? 30,
        nowIso,
      });

      let reportSavedTo: string | null = null;
      let csvSavedTo: string | null = null;

      if (args.format === 'csv' && args.out && !args.csvOut) {
        const csvPath = ensureSafeLocalPath(args.out);
        fs.mkdirSync(path.dirname(csvPath), { recursive: true });
        fs.writeFileSync(
          csvPath,
          formatEvidenceAssessmentsAsCsv(batchSummary.assessments),
          'utf8'
        );
        csvSavedTo = args.out;
      } else if (args.out) {
        const outPath = ensureSafeLocalPath(args.out);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, JSON.stringify(batchSummary, null, 2), 'utf8');
        reportSavedTo = args.out;
      }

      if (args.csvOut) {
        const csvPath = ensureSafeLocalPath(args.csvOut);
        fs.mkdirSync(path.dirname(csvPath), { recursive: true });
        fs.writeFileSync(
          csvPath,
          formatEvidenceAssessmentsAsCsv(batchSummary.assessments),
          'utf8'
        );
        csvSavedTo = args.csvOut;
      }

      console.log(
        JSON.stringify(
          {
            operation: 'assess-evidence',
            mode: batchSummary.mode,
            verifyLive: batchSummary.verifyLive,
            assessedAt: batchSummary.assessedAt,
            totalEvaluated: batchSummary.totalEvaluated,
            persistedCount: batchSummary.persistedCount,
            httpRequestsExecuted: batchSummary.httpRequestsExecuted,
            httpRequestBudget: batchSummary.httpRequestBudget,
            countsByReadiness: batchSummary.countsByReadiness,
            reportSavedTo,
            csvSavedTo,
            assessments: batchSummary.assessments,
          },
          null,
          2
        )
      );
      return;
    }
  }
}

const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  Boolean(process.argv[1]) &&
  process.argv[1].replace(/\\/g, '/').endsWith('scripts/catalogue-operations.ts');

if (isDirectExecution) {
  const parsedArgs = parseCatalogueCliArgs(process.argv.slice(2));
  runOperation(parsedArgs).catch((err) => {
    console.error(
      `[catalogue-operations] ERROR: ${err instanceof Error ? err.message : String(err)}`
    );
    process.exit(1);
  });
}
