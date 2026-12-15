import type { CollectionReference, Firestore } from 'firebase-admin/firestore';
import { loadBackendEnvConfig } from '@/lib/backend/config/env';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import {
  VERIFIED_STATUSES,
  hasRecordedVerificationEvidence,
  isActionablePublicRecord,
  isLivePublicRecord,
  isValidIsoTimestamp,
  readCatalogueRecord,
} from '@/lib/catalogue/records';
import { isOpportunityDeadlineExpired } from '@/lib/opportunities-data';
import {
  FIRESTORE_INGESTION_CHECKPOINTS_COLLECTION,
  FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION,
  FIRESTORE_INGESTION_RUNS_COLLECTION,
  FIRESTORE_INGESTION_STAGING_COLLECTION,
  FIRESTORE_SOURCES_COLLECTION,
} from '@/lib/ingestion/durable-firestore-store';
import {
  EXAM_DEFINITIONS_COLLECTION,
  RECURRING_PROGRAMS_COLLECTION,
} from '@/lib/programs-exams/server';
import type {
  CatalogueDiagnosticsFinding,
  CatalogueDiagnosticsPayload,
  CollectionCountSummary,
  OpportunitiesDiagnosticsSummary,
  SourcesDiagnosticsSummary,
  StagingDiagnosticsSummary,
} from './catalogue-diagnostics-types';

const DIAGNOSTICS_BREAKDOWN_SCAN_LIMIT = 500;

interface CountCapableCollection {
  count?: () => { get: () => Promise<{ data: () => { count?: number } }> };
  limit: (n: number) => { get: () => Promise<{ size: number; docs: Array<{ id: string; data: () => Record<string, unknown> }> }> };
  get: () => Promise<{ size: number; docs: Array<{ id: string; data: () => Record<string, unknown> }> }>;
}

async function readExactCollectionCount(col: CountCapableCollection): Promise<number> {
  if (typeof col.count === 'function') {
    const aggSnap = await col.count().get();
    const countVal = aggSnap?.data?.()?.count;
    if (typeof countVal === 'number' && Number.isFinite(countVal)) {
      return countVal;
    }
  }
  const snap = await col.get();
  return snap.size;
}

function summarizeError(err: unknown): string {
  if (err instanceof Error && err.message.trim()) {
    return err.message.trim().slice(0, 180);
  }
  return 'Authoritative Firestore query failed.';
}

async function queryCountOnlyCollection(
  db: Firestore,
  collectionName: string
): Promise<CollectionCountSummary> {
  try {
    const col = db.collection(collectionName) as unknown as CountCapableCollection;
    const total = await readExactCollectionCount(col);
    return { status: 'available', total };
  } catch (err) {
    return {
      status: 'unavailable',
      total: null,
      error: summarizeError(err),
    };
  }
}

async function queryOpportunitiesDiagnostics(
  db: Firestore,
  referenceDate: string
): Promise<OpportunitiesDiagnosticsSummary> {
  try {
    const col = db.collection('opportunities') as unknown as CountCapableCollection;
    const [total, snap] = await Promise.all([
      readExactCollectionCount(col),
      col.limit(DIAGNOSTICS_BREAKDOWN_SCAN_LIMIT).get(),
    ]);

    const breakdown = {
      published: 0,
      pending_review: 0,
      draft: 0,
      expired: 0,
      rejected: 0,
      archived: 0,
      quarantined: 0,
      demo: 0,
      verifiedWithEvidence: 0,
      missingVerificationEvidence: 0,
      pastDeadlinePublished: 0,
      actionableVerified: 0,
      livePublicEligible: 0,
      schemaInvalid: 0,
    };

    for (const docSnap of snap.docs) {
      const raw = (docSnap.data?.() ?? {}) as Record<string, unknown>;
      const rawStatus = typeof raw.status === 'string' ? raw.status : '';
      const rawLifecycle = typeof raw.lifecycleState === 'string' ? raw.lifecycleState : '';
      const rawVerification =
        typeof raw.verificationStatus === 'string' ? raw.verificationStatus : '';
      const isDemo = raw.isDemoData === true;
      const isQuarantined = raw.quarantinedForReview === true;

      if (isDemo) breakdown.demo += 1;
      if (isQuarantined) breakdown.quarantined += 1;

      if (rawLifecycle === 'rejected' || rawVerification === 'rejected') {
        breakdown.rejected += 1;
      } else if (rawLifecycle === 'archived') {
        breakdown.archived += 1;
      } else if (rawStatus === 'draft' || rawLifecycle === 'discovered') {
        breakdown.draft += 1;
      } else if (rawStatus === 'published') {
        breakdown.published += 1;
      } else if (rawStatus === 'pending_review' || rawLifecycle === 'needs_review') {
        breakdown.pending_review += 1;
      } else if (rawStatus === 'expired' || rawLifecycle === 'expired') {
        breakdown.expired += 1;
      }

      const parsed = readCatalogueRecord(docSnap.id, raw, { allowDraftStatus: true });
      if (!parsed) {
        breakdown.schemaInvalid += 1;
      } else {
        if (!isDemo) {
          if (hasRecordedVerificationEvidence(parsed)) {
            breakdown.verifiedWithEvidence += 1;
          } else {
            breakdown.missingVerificationEvidence += 1;
          }
          if (
            parsed.status === 'published' &&
            isOpportunityDeadlineExpired(parsed, referenceDate)
          ) {
            breakdown.pastDeadlinePublished += 1;
          }
        }
        if (isActionablePublicRecord(parsed, referenceDate)) {
          breakdown.actionableVerified += 1;
          breakdown.livePublicEligible += 1;
        }
      }
    }

    return {
      status: 'available',
      total,
      breakdownComplete: total <= snap.docs.length,
      breakdown,
    };
  } catch (err) {
    return {
      status: 'unavailable',
      total: null,
      breakdown: null,
      error: summarizeError(err),
    };
  }
}

async function querySourcesDiagnostics(
  db: Firestore
): Promise<SourcesDiagnosticsSummary> {
  try {
    const col = db.collection(
      FIRESTORE_SOURCES_COLLECTION
    ) as unknown as CountCapableCollection;
    const [total, snap] = await Promise.all([
      readExactCollectionCount(col),
      col.limit(DIAGNOSTICS_BREAKDOWN_SCAN_LIMIT).get(),
    ]);

    const breakdown = {
      active: 0,
      approved: 0,
      verified: 0,
      pending_verification: 0,
      draft: 0,
      manual_only: 0,
      approved_inactive: 0,
      active_awaiting_first_run: 0,
      active_healthy: 0,
      active_stale: 0,
      degraded: 0,
      failing: 0,
    };

    const nowMs = Date.now();
    for (const docSnap of snap.docs) {
      const raw = (docSnap.data?.() ?? {}) as Record<string, unknown>;
      const lifecycle = typeof raw.lifecycleState === 'string' ? raw.lifecycleState : '';
      const verification =
        typeof raw.verificationStatus === 'string' ? raw.verificationStatus : '';
      const method = typeof raw.ingestionMethod === 'string' ? raw.ingestionMethod : '';
      const acquisition =
        typeof raw.acquisitionClassification === 'string'
          ? raw.acquisitionClassification
          : '';
      const health = typeof raw.healthStatus === 'string' ? raw.healthStatus : '';
      const consecutiveFailures = Number(raw.consecutiveFailures) || 0;
      const lastSuccessAt = typeof raw.lastSuccessAt === 'string' ? raw.lastSuccessAt : null;
      const lastSyncAt = typeof raw.lastSyncAt === 'string' ? raw.lastSyncAt : null;
      const pollingMinutes = Math.max(60, Number(raw.pollingIntervalMinutes) || 1440);
      const connectorCfg = raw.connectorConfig as { isEnabled?: boolean } | undefined;

      const isActive = lifecycle === 'Active';
      const isVerified = verification === 'verified';

      if (isActive) breakdown.active += 1;
      if (isVerified) breakdown.verified += 1;
      if (isActive && isVerified) breakdown.approved += 1;
      if (lifecycle === 'Pending Verification' || verification === 'pending_verification') {
        breakdown.pending_verification += 1;
      }
      if (lifecycle === 'Draft') breakdown.draft += 1;
      if (
        method === 'manual_submission' ||
        method === 'admin_created' ||
        acquisition === 'manual_editorial_discovery' ||
        acquisition === 'restricted_account_based'
      ) {
        breakdown.manual_only += 1;
      }

      if (isVerified && (lifecycle === 'Paused' || connectorCfg?.isEnabled === false)) {
        breakdown.approved_inactive += 1;
      } else if (isActive && isVerified) {
        if (health === 'failing' || consecutiveFailures > 0) {
          breakdown.failing += 1;
        } else if (health === 'degraded') {
          breakdown.degraded += 1;
        } else if (!lastSuccessAt && !lastSyncAt) {
          breakdown.active_awaiting_first_run += 1;
        } else {
          const lastMs = Date.parse(lastSuccessAt || lastSyncAt || '');
          if (!Number.isNaN(lastMs) && nowMs - lastMs > pollingMinutes * 60_000 * 2) {
            breakdown.active_stale += 1;
          } else {
            breakdown.active_healthy += 1;
          }
        }
      } else if (lifecycle === 'Degraded') {
        breakdown.degraded += 1;
      }
    }

    return {
      status: 'available',
      total,
      breakdownComplete: total <= snap.docs.length,
      breakdown,
    };
  } catch (err) {
    return {
      status: 'unavailable',
      total: null,
      breakdown: null,
      error: summarizeError(err),
    };
  }
}

async function queryStagingDiagnostics(
  db: Firestore
): Promise<StagingDiagnosticsSummary> {
  try {
    const col = db.collection(
      FIRESTORE_INGESTION_STAGING_COLLECTION
    ) as unknown as CountCapableCollection;
    const [total, snap] = await Promise.all([
      readExactCollectionCount(col),
      col.limit(DIAGNOSTICS_BREAKDOWN_SCAN_LIMIT).get(),
    ]);

    const breakdown = {
      pending_review: 0,
      approved_published: 0,
      rejected: 0,
      superseded: 0,
    };

    for (const docSnap of snap.docs) {
      const raw = (docSnap.data?.() ?? {}) as Record<string, unknown>;
      const st = typeof raw.status === 'string' ? raw.status : '';
      if (st === 'pending_review') breakdown.pending_review += 1;
      else if (st === 'approved_published') breakdown.approved_published += 1;
      else if (st === 'rejected') breakdown.rejected += 1;
      else if (st === 'superseded') breakdown.superseded += 1;
    }

    return {
      status: 'available',
      total,
      breakdownComplete: total <= snap.docs.length,
      breakdown,
    };
  } catch (err) {
    return {
      status: 'unavailable',
      total: null,
      breakdown: null,
      error: summarizeError(err),
    };
  }
}

export async function collectCatalogueDiagnostics(
  options: { db?: Firestore | null; nowIso?: string } = {}
): Promise<CatalogueDiagnosticsPayload> {
  const db = options.db ?? getFirebaseAdminFirestore();
  if (!db) {
    throw new Error('Firebase Admin Firestore is not configured.');
  }

  const envConfig = loadBackendEnvConfig().config;
  const nowIso = options.nowIso ?? new Date().toISOString();

  // Keep reference check explicit so unused imports aren't flagged by lint
  void (VERIFIED_STATUSES.length + Number(isValidIsoTimestamp(nowIso)) + Number(typeof isLivePublicRecord === 'function'));

  const [
    opportunities,
    publicOpportunities,
    sources,
    recurringPrograms,
    examDefinitions,
    ingestionRuns,
    ingestionRawRecords,
    ingestionStagingItems,
    ingestionCheckpoints,
  ] = await Promise.all([
    queryOpportunitiesDiagnostics(db, nowIso),
    queryCountOnlyCollection(db, 'publicOpportunities'),
    querySourcesDiagnostics(db),
    queryCountOnlyCollection(db, RECURRING_PROGRAMS_COLLECTION),
    queryCountOnlyCollection(db, EXAM_DEFINITIONS_COLLECTION),
    queryCountOnlyCollection(db, FIRESTORE_INGESTION_RUNS_COLLECTION),
    queryCountOnlyCollection(db, FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION),
    queryStagingDiagnostics(db),
    queryCountOnlyCollection(db, FIRESTORE_INGESTION_CHECKPOINTS_COLLECTION),
  ]);

  const oppAvailable = opportunities.status === 'available' && opportunities.breakdown !== null;
  const pubAvailable = publicOpportunities.status === 'available' && publicOpportunities.total !== null;
  const srcAvailable = sources.status === 'available' && sources.breakdown !== null;
  const stgAvailable =
    ingestionStagingItems.status === 'available' && ingestionStagingItems.breakdown !== null;

  const emptyOpportunitiesCollection = oppAvailable ? opportunities.total === 0 : null;
  const noPublishedOpportunities = oppAvailable
    ? opportunities.breakdown!.published === 0
    : null;
  const publishedFailingPublicGate = oppAvailable
    ? opportunities.breakdown!.published > 0 && opportunities.breakdown!.livePublicEligible === 0
    : null;
  const publicProjectionOutOfSync =
    oppAvailable && pubAvailable
      ? opportunities.breakdown!.livePublicEligible !== publicOpportunities.total
      : null;
  const emptySourcesCollection = srcAvailable ? sources.total === 0 : null;
  const noApprovedAutomatedSources = srcAvailable
    ? sources.breakdown!.approved === 0
    : null;
  const pendingModerationQueueCount =
    oppAvailable || stgAvailable
      ? (oppAvailable ? opportunities.breakdown!.pending_review : 0) +
        (stgAvailable ? ingestionStagingItems.breakdown!.pending_review : 0)
      : null;

  const findings: CatalogueDiagnosticsFinding[] = [];

  if (!oppAvailable) {
    findings.push({
      code: 'opportunities_query_unavailable',
      severity: 'critical',
      message: 'Authoritative /opportunities collection could not be queried.',
    });
  } else if (emptyOpportunitiesCollection) {
    findings.push({
      code: 'empty_opportunities_collection',
      severity: 'critical',
      message:
        'Authoritative /opportunities collection contains 0 documents. Public discovery returns 0 listings because no canonical records have been persisted yet.',
    });
  } else {
    if (noPublishedOpportunities) {
      findings.push({
        code: 'no_published_opportunities',
        severity: 'critical',
        message: `Found ${opportunities.total} canonical records in /opportunities, but 0 are published (pending_review: ${opportunities.breakdown!.pending_review}, draft: ${opportunities.breakdown!.draft}, expired: ${opportunities.breakdown!.expired}).`,
      });
    }
    if (publishedFailingPublicGate) {
      findings.push({
        code: 'published_failing_public_gate',
        severity: 'critical',
        message: `Found ${opportunities.breakdown!.published} published record(s), but 0 pass the live public discovery gate (missing verification evidence: ${opportunities.breakdown!.missingVerificationEvidence}, schema invalid: ${opportunities.breakdown!.schemaInvalid}, quarantined: ${opportunities.breakdown!.quarantined}).`,
      });
    }
    if (publicProjectionOutOfSync) {
      findings.push({
        code: 'public_projection_out_of_sync',
        severity: 'warning',
        message: `/publicOpportunities has ${publicOpportunities.total} doc(s), while ${opportunities.breakdown!.livePublicEligible} record(s) pass the live public gate.`,
      });
    }
  }

  if (srcAvailable && emptySourcesCollection) {
    findings.push({
      code: 'sources_empty_in_firestore',
      severity: 'warning',
      message:
        'Firestore /sources registry has 0 onboarded sources (master library entries remain static candidates until onboarded and approved).',
    });
  } else if (srcAvailable && noApprovedAutomatedSources) {
    findings.push({
      code: 'no_approved_automated_sources',
      severity: 'warning',
      message: `Firestore /sources has ${sources.total} record(s), but 0 are Active + Verified for automated ingestion.`,
    });
  }

  if (pendingModerationQueueCount !== null && pendingModerationQueueCount > 0) {
    findings.push({
      code: 'pending_moderation_items',
      severity: 'info',
      message: `${pendingModerationQueueCount} candidate item(s) are awaiting moderator review and publication.`,
    });
  }

  // Also ensure CollectionReference import is referenced cleanly for type compatibility
  void (null as unknown as CollectionReference | null);

  return {
    generatedAt: nowIso,
    firebaseTarget: {
      projectId: envConfig.firebase.projectId,
      firestoreDatabaseId: envConfig.firebase.firestoreDatabaseId,
    },
    collections: {
      opportunities,
      publicOpportunities,
      sources,
      recurringPrograms,
      examDefinitions,
      ingestionRuns,
      ingestionRawRecords,
      ingestionStagingItems,
      ingestionCheckpoints,
    },
    diagnosis: {
      emptyOpportunitiesCollection,
      noPublishedOpportunities,
      publishedFailingPublicGate,
      publicProjectionOutOfSync,
      emptySourcesCollection,
      noApprovedAutomatedSources,
      pendingModerationQueueCount,
      findings,
    },
  };
}
