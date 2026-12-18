/**
 * Read-only, server-authoritative staging publication gate. A persisted ready
 * assessment is necessary, but the current raw/source/target are checked again.
 */
import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import type { OpportunityRecord } from '@/lib/opportunities-data';
import type { DurableIngestionStagingItem } from '@/lib/ingestion/durable-firestore-store';
import {
  getRawRecordsByIdentitiesFromFirestore, getSourceFromFirestore,
} from '@/lib/ingestion/durable-firestore-store';
import {
  assessStagingItemOnServer, buildEvidenceAssessmentDocId, computeStagingInputRevision,
  loadEvidenceAssessmentsByTargets, type ServerVerificationBuildParams,
} from '@/lib/ingestion/evidence-assessment-service';
import {
  DEFAULT_EVIDENCE_MAX_AGE_MS, EVIDENCE_VERIFICATION_SCHEMA_VERSION, VERIFICATION_CRITERIA_ORDER,
  requiresAtsPublicationEvidence, type PersistedVerificationAssessment,
} from '@/lib/ingestion/evidence-verification';

export interface AtsPublicationGate {
  allowed: boolean;
  reason: string;
  token: string | null;
  assessment: PersistedVerificationAssessment | null;
}

function hasAllChecks(a: PersistedVerificationAssessment): boolean {
  return Array.isArray(a.checks) && a.checks.length === VERIFICATION_CRITERIA_ORDER.length &&
    VERIFICATION_CRITERIA_ORDER.every((id) => {
      const check = a.checks.find((c) => c.id === id);
      return !!check && ((check.result === 'passed' && check.evidenceRefs.some((ref) => ref.trim())) ||
        ((id === 'deadline' || id === 'compensation') && check.mandatory === false &&
          check.result === 'not_applicable' && !!check.reason.trim()));
    });
}

export function evaluateAtsPublicationGate(params: ServerVerificationBuildParams & { nowIso: string },
  actor: { uid: string; email: string }): AtsPublicationGate {
  const { stagingItem: item, rawRecord: raw, previousAssessment: a, canonicalOpportunity: canonical, nowIso } = params;
  const deny = (reason: string): AtsPublicationGate => ({ allowed: false, reason, token: null, assessment: a || null });
  if (item.status !== 'pending_review' || item.proposalKind === 'closure_detected_proposal') return deny('Not a pending publishable vacancy proposal.');
  if (!raw || !item.externalRecordId || !item.contentHashSha256 ||
    raw.contentHashSha256 !== item.contentHashSha256 || raw.ingestionIdentityId !== item.ingestionIdentityId ||
    raw.sourceId !== item.sourceId || raw.externalRecordId !== item.externalRecordId ||
    raw.extractionValidationStatus !== 'valid') return deny('Current valid exact-vacancy raw capture is required.');
  if (!a || a.id !== buildEvidenceAssessmentDocId('staging_item', item.id) || a.targetKind !== 'staging_item' ||
    a.targetId !== item.id || a.sourceId !== item.sourceId || a.externalId !== item.externalRecordId ||
    a.contentHashSha256 !== item.contentHashSha256 || a.inputRevision !== computeStagingInputRevision(item, raw) ||
    a.schemaVersion !== EVIDENCE_VERIFICATION_SCHEMA_VERSION) return deny('Assessment is missing or belongs to a different staging/raw revision.');
  if (a.readiness !== 'ready_for_human_review' || a.requiresHumanApproval !== true ||
    !hasAllChecks(a) || a.blockingConflicts.length || a.missingEvidence.length) return deny('Persisted automated audit is not ready for human review.');
  const nowMs = Date.parse(nowIso);
  const verifiedMs = Date.parse(a.verifiedAt || '');
  if (!a.observationFresh || a.freshnessStatus !== 'fresh' || !Number.isFinite(nowMs) ||
    !Number.isFinite(verifiedMs) || verifiedMs > nowMs || nowMs - verifiedMs > DEFAULT_EVIDENCE_MAX_AGE_MS ||
    !a.expiresAt || !Number.isFinite(Date.parse(a.expiresAt)) || Date.parse(a.expiresAt) <= nowMs) {
    return deny('Exact-vacancy live observation is stale or absent. Verify live again.');
  }
  if (item.proposalKind === 'material_change_proposal' && (!canonical || canonical.id !== item.targetOpportunityId ||
    canonical.status !== 'published')) return deny('Canonical published target no longer matches.');
  // Recompute the ten checks from current authoritative data with only the
  // matching prior live observation, never a client claim or a new HTTP request.
  const current = assessStagingItemOnServer({ ...params, maxAgeMs: DEFAULT_EVIDENCE_MAX_AGE_MS }, actor);
  if (current.readiness !== 'ready_for_human_review' || !current.observationFresh ||
      !hasAllChecks(current) || current.verifiedAt !== a.verifiedAt) {
    return deny('Current evidence recheck failed: ' + (current.blockingConflicts[0] || current.missingEvidence[0] || current.assessmentSummary));
  }
  const token = createHash('sha256').update(JSON.stringify({
    stagingId: item.id, revision: a.inputRevision, assessmentId: a.id, version: a.version,
    assessedAt: a.assessedAt, verifiedAt: a.verifiedAt, canonicalId: canonical?.id || null,
    canonicalRevision: canonical?.revisionCount ?? null, canonicalStatus: canonical?.status ?? null,
    canonicalFingerprint: canonical?.evidenceFingerprint ?? null,
  })).digest('hex');
  return { allowed: true, reason: 'Fresh exact-vacancy audit passed; explicit human review required.', token, assessment: a };
}

/** Bulk precheck; publication rechecks inside the authoritative transaction. */
export async function loadAtsPublicationGates(
  staging: DurableIngestionStagingItem[], published: OpportunityRecord[],
  actor: { uid: string; email: string }, options: { db?: Firestore | null; nowIso: string },
): Promise<Record<string, AtsPublicationGate>> {
  const rows = staging.filter(requiresAtsPublicationEvidence);
  if (!rows.length) return {};
  const sources = [...new Set(rows.map((row) => row.sourceId))];
  const [raws, assessments, sourceRecords] = await Promise.all([
    getRawRecordsByIdentitiesFromFirestore(rows.map((row) => row.ingestionIdentityId), { db: options.db }),
    loadEvidenceAssessmentsByTargets(rows.map((row) => ({ targetKind: 'staging_item' as const, targetId: row.id })), { db: options.db }),
    Promise.all(sources.map((id) => getSourceFromFirestore(id, { db: options.db }))),
  ]);
  const rawMap = new Map(raws.map((r) => [r.ingestionIdentityId, r]));
  const sourceMap = new Map(sources.map((id, i) => [id, sourceRecords[i]]));
  const canonicalMap = new Map(published.map((p) => [p.id, p]));
  const gates: Record<string, AtsPublicationGate> = {};
  for (const item of rows) {
    gates[item.id] = evaluateAtsPublicationGate({
      stagingItem: item, rawRecord: rawMap.get(item.ingestionIdentityId) || null,
      sourceRecord: sourceMap.get(item.sourceId) || null,
      canonicalOpportunity: canonicalMap.get(item.targetOpportunityId || '') || null,
      publishedOpportunities: published, previousAssessment: assessments[item.id] || null,
      nowIso: options.nowIso,
    }, actor);
  }
  return gates;
}
