/**
 * Private, owner-operated retirement of obsolete material proposals.
 * Never changes the replacement, raw capture, evidence, canonical or public records.
 */
import { createHash, randomUUID } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import {
  assertValidFirestoreDocId,
  FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION,
  FIRESTORE_INGESTION_STAGING_COLLECTION,
  type DurableIngestionStagingItem,
  type DurableRawRecordDocument,
} from '@/lib/ingestion/durable-firestore-store';

export const STALE_PROPOSAL_SCHEMA = 'eligibleiq.stale-staging-supersession.v1';
const MAX_IDS = 100;
const MAX_IDENTITY_HISTORY = 100;
const isHash = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

// The documents are plain Firestore staging/raw records. Sort keys so field
// ordering alone does not invalidate an otherwise unchanged preview.
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]]))
      : v);
}

export interface StaleProposalEntry {
  stagingId: string;
  title: string;
  organization: string;
  action: 'supersede' | 'skipped';
  reason: string;
  replacementId: string | null;
  staleHash: string | null;
  currentHash: string | null;
  fingerprint: string | null;
  applied: boolean;
}
export interface StaleProposalReport {
  schemaVersion: typeof STALE_PROPOSAL_SCHEMA;
  mode: 'dry_run' | 'apply';
  generatedAt: string;
  entries: StaleProposalEntry[];
  autoPublishedCount: 0;
  externalHttpRequests: 0;
}

function skipped(id: string, reason: string, old?: DurableIngestionStagingItem): StaleProposalEntry {
  return {
    stagingId: id, title: old?.proposedOpportunity?.title || '',
    organization: old?.proposedOpportunity?.organization || '',
    action: 'skipped', reason, replacementId: null,
    staleHash: old?.contentHashSha256 || null, currentHash: null, fingerprint: null, applied: false,
  };
}

/** Pure planner. A stale hash is not sufficient; prove a unique, pending,
 * current-raw replacement for the very same source, vacancy and canonical target.
 * Neither closure proposals nor new discoveries can be retired by this operation.
 */
export function planStaleProposalSupersession(
  old: DurableIngestionStagingItem,
  raw: DurableRawRecordDocument | null,
  siblings: DurableIngestionStagingItem[],
): StaleProposalEntry {
  const skip = (reason: string) => skipped(old.id, reason, old);
  if (old.status !== 'pending_review' || old.proposalKind !== 'material_change_proposal' ||
      !old.targetOpportunityId || !old.ingestionIdentityId || !old.sourceId || !old.externalRecordId) {
    return skip('Only pending material proposals with exact vacancy and canonical target are eligible.');
  }
  if (!raw || raw.ingestionIdentityId !== old.ingestionIdentityId ||
      raw.sourceId !== old.sourceId || raw.externalRecordId !== old.externalRecordId ||
      raw.extractionValidationStatus !== 'valid' ||
      !isHash(raw.contentHashSha256) || !isHash(old.contentHashSha256)) {
    return skip('Missing, invalid or identity-conflicting raw capture.');
  }
  if (old.contentHashSha256 === raw.contentHashSha256) return skip('Proposal already matches current raw.');
  const replacements = siblings.filter((candidate) =>
    candidate.id !== old.id && candidate.status === 'pending_review' &&
    candidate.ingestionIdentityId === old.ingestionIdentityId &&
    candidate.sourceId === old.sourceId && candidate.externalRecordId === old.externalRecordId &&
    candidate.targetOpportunityId === old.targetOpportunityId &&
    candidate.proposalKind === old.proposalKind && candidate.contentHashSha256 === raw.contentHashSha256);
  if (replacements.length !== 1) return skip('Expected exactly one matching current pending replacement; found ' + replacements.length + '.');
  const replacement = replacements[0];
  if (!replacement.validation?.schemaValid) return skip('Replacement schema is not valid.');
  return {
    stagingId: old.id, title: old.proposedOpportunity.title, organization: old.proposedOpportunity.organization,
    action: 'supersede', reason: 'Obsolete raw revision has exactly one current pending replacement for the same vacancy and target.',
    replacementId: replacement.id, staleHash: old.contentHashSha256, currentHash: raw.contentHashSha256,
    fingerprint: createHash('sha256').update(stableJson({ old, raw, replacement })).digest('hex'),
    applied: false,
  };
}

export async function runStaleProposalSupersessionServer(
  actor: VerifiedServerIdentity, options: {
    db: Firestore; ids: string[]; mode: 'dry_run' | 'apply'; nowIso: string;
    expectedPlans?: ReadonlyMap<string, string>;
  },
): Promise<StaleProposalReport> {
  if (!actor?.uid || !actor.email || !actor.emailVerified || actor.adminRole !== 'super_admin' ||
      actor.roleStorageAvailable === false) throw new Error('Verified super_admin required.');
  const ids = [...new Set(options.ids.map((id) => assertValidFirestoreDocId(id, 'staging ID')))];
  if (!ids.length || ids.length > MAX_IDS) throw new Error('Provide 1-100 explicit staging IDs.');
  if (options.mode === 'apply' && ids.some((id) => !isHash(options.expectedPlans?.get(id)))) {
    throw new Error('Apply requires a dry-run fingerprint for every requested candidate.');
  }
  const db = options.db;
  const col = db.collection(FIRESTORE_INGESTION_STAGING_COLLECTION);
  const entries: StaleProposalEntry[] = [];
  for (const id of ids) {
    entries.push(await db.runTransaction(async (tx) => {
      const ref = col.doc(id);
      const snap = await tx.get(ref);
      if (!snap.exists) return skipped(id, 'Staging candidate not found.');
      const old = snap.data() as DurableIngestionStagingItem;
      if (old.id !== id || old.status !== 'pending_review' ||
          old.proposalKind !== 'material_change_proposal' || !old.ingestionIdentityId) {
        return skipped(id, 'Candidate is not an eligible pending material proposal.', old);
      }
      const rawRef = db.collection(FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION)
        .doc(assertValidFirestoreDocId(old.ingestionIdentityId, 'raw ID'));
      // A single equality query avoids reliance on a new composite index.
      // Do not truncate a large identity history and guess uniqueness.
      const [rawSnap, siblingSnap] = await Promise.all([
        tx.get(rawRef),
        tx.get(col.where('ingestionIdentityId', '==', old.ingestionIdentityId).limit(MAX_IDENTITY_HISTORY + 1)),
      ]);
      if (siblingSnap.docs.length > MAX_IDENTITY_HISTORY) return skipped(id, 'Identity history exceeds safety limit.', old);
      if (siblingSnap.docs.some((doc) => doc.data().id !== doc.id)) return skipped(id, 'Conflicting staging document identity.', old);
      const raw = rawSnap.exists ? rawSnap.data() as DurableRawRecordDocument : null;
      const siblings = siblingSnap.docs.map((doc) => doc.data() as DurableIngestionStagingItem);
      const entry = planStaleProposalSupersession(old, raw, siblings);
      if (entry.action === 'skipped' || options.mode === 'dry_run') return entry;
      if (entry.fingerprint !== options.expectedPlans?.get(id)) {
        return skipped(id, 'Preview no longer matches; regenerate dry run.', old);
      }
      // Transactional query and document reads precede both writes. Retain
      // existing evidence and every original field; the replacement stays pending.
      tx.set(ref, {
        status: 'superseded', updatedAt: options.nowIso, reviewedAt: options.nowIso,
        reviewedByUid: actor.uid, reviewedByEmail: actor.email,
        reviewDecisionReason: 'Stale raw revision replaced by ' + entry.replacementId,
      }, { merge: true });
      const auditId = 'aud-' + randomUUID();
      tx.set(db.collection('adminAuditLogs').doc(auditId), {
        id: auditId, actorUid: actor.uid, actorEmail: actor.email, actorRole: actor.adminRole,
        action: 'ingestion_stale_proposal_superseded', targetEntityType: 'ingestion_staging_item',
        targetEntityId: id, targetLabel: entry.title, previousState: 'pending_review', newState: 'superseded',
        reason: entry.reason, timestamp: options.nowIso, replacementStagingId: entry.replacementId,
        staleContentHash: entry.staleHash, currentContentHash: entry.currentHash, planFingerprint: entry.fingerprint,
      });
      return { ...entry, applied: true };
    }));
  }
  return { schemaVersion: STALE_PROPOSAL_SCHEMA, mode: options.mode, generatedAt: options.nowIso,
    entries, autoPublishedCount: 0, externalHttpRequests: 0 };
}

export function parseStaleProposalPreview(value: unknown): Map<string, string> {
  const report = value as Partial<StaleProposalReport> | null;
  if (!report || report.schemaVersion !== STALE_PROPOSAL_SCHEMA || report.mode !== 'dry_run' ||
      !Array.isArray(report.entries) || report.entries.length > MAX_IDS) throw new Error('Invalid stale-proposal dry-run preview.');
  const plans = new Map<string, string>();
  for (const entry of report.entries) {
    if (!entry || typeof entry !== 'object' || entry.applied !== false) throw new Error('Invalid preview entry.');
    if (entry.action === 'skipped') continue;
    if (entry.action !== 'supersede' || !isHash(entry.fingerprint)) throw new Error('Invalid supersession plan.');
    const id = assertValidFirestoreDocId(entry.stagingId, 'staging ID');
    if (plans.has(id)) throw new Error('Duplicate staging ID in preview.');
    plans.set(id, entry.fingerprint);
  }
  return plans;
}
