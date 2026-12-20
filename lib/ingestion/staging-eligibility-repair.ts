/**
 * Owner-only, offline repair of previously staged ATS eligibility extraction defects.
 * Never changes raw captures, canonical opportunities, public projections or source settings.
 * A repair preview is bound to the current staging/raw revision and recomputed on apply.
 */
import { hasExactDegreeReconciliationNeeded } from '../passport/degree-qualifications';
import { createHash, randomUUID } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import type { VerifiedServerIdentity } from '@/lib/backend/auth/auth-service';
import type { OpportunityRecord } from '@/lib/opportunities-data';
import type { SourceRegistryRecord } from '@/lib/ingestion/source-registry';
import {
  assertValidFirestoreDocId,
  computeDeterministicStagingId,
  computeMaterialChangeHash,
  FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION,
  FIRESTORE_INGESTION_STAGING_COLLECTION,
  FIRESTORE_SOURCES_COLLECTION,
  type DurableIngestionStagingItem,
  type DurableRawRecordDocument,
} from '@/lib/ingestion/durable-firestore-store';
import { detectMaterialProposalChanges } from '@/lib/ingestion/durable-ingestion-orchestrator';
import { analyzeAtsPosting, ATS_NOTICE_CAPTURE_MAX_CHARS, mapAtsRelevanceConfidenceToScore, resolveCapturedAtsWorkMode } from '@/lib/ingestion/ats-eligibility-and-relevance';
import { cleanText } from '@/lib/ingestion/normalization';
import { resolveAtsApiEndpoint } from '@/lib/catalogue/evidence-revalidation';
import {
  assessStagingItemOnServer,
  buildEvidenceAssessmentDocId,
  computeStagingInputRevision,
  EVIDENCE_VERIFICATION_REVISIONS_SUBCOLLECTION,
  FIRESTORE_EVIDENCE_VERIFICATION_COLLECTION,
} from '@/lib/ingestion/evidence-assessment-service';
import { auditMaterialEligibilityProposal, type PersistedVerificationAssessment } from '@/lib/ingestion/evidence-verification';

export const STAGING_ELIGIBILITY_REPAIR_SCHEMA = 'eligibleiq.staging-eligibility-repair.v1';
const MAX_IDS = 100;
const clean = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function eligibilitySnapshot(p: DurableIngestionStagingItem['proposedOpportunity']) {
  return {
    workMode: p.workMode,
    eligibleDegrees: p.eligibleDegrees || [],
    eligibleStages: p.eligibleStages || [],
    eligibleBatches: p.eligibleBatches || [],
    minExperienceMonths: p.minExperienceMonths ?? null,
    maxExperienceMonths: p.maxExperienceMonths ?? null,
    experienceRequirementStatus: p.experienceRequirementStatus ?? null,
    unknownEligibilityFields: p.unknownEligibilityFields || [],
    eligibilitySummary: p.eligibilitySummary || '',
  };
}
function checkResult(a: PersistedVerificationAssessment | null | undefined, id: string) {
  return a?.checks.find((check) => check.id === id)?.result;
}

export interface RepairPreviewEntry {
  stagingId: string;
  title: string;
  organization: string;
  action: 'skipped' | 'repair' | 'replace_material_proposal' | 'supersede_no_changes';
  reason: string;
  nextStagingId: string | null;
  inputRevision: string | null;
  planFingerprint: string | null;
  previousEligibility: ReturnType<typeof eligibilitySnapshot> | null;
  nextEligibility: ReturnType<typeof eligibilitySnapshot> | null;
  previousReadiness: string | null;
  nextReadiness: string | null;
  verifiedAt: string | null;
  observationFresh: boolean;
  blockingConflicts: string[];
  missingEvidence: string[];
  applied: boolean;
}
export interface RepairReport {
  schemaVersion: typeof STAGING_ELIGIBILITY_REPAIR_SCHEMA;
  mode: 'dry_run' | 'apply';
  generatedAt: string;
  entries: RepairPreviewEntry[];
  autoPublishedCount: 0;
  externalHttpRequests: 0;
}

interface PlanInput {
  item: DurableIngestionStagingItem;
  raw: DurableRawRecordDocument | null;
  source: SourceRegistryRecord | null;
  canonical: OpportunityRecord | null;
  published: OpportunityRecord[];
  previous: PersistedVerificationAssessment | null;
  nowIso: string;
  actor: { uid: string; email: string };
}
interface Plan {
  entry: RepairPreviewEntry;
  next: DurableIngestionStagingItem | null;
  assessment: PersistedVerificationAssessment | null;
}

function skipped(stagingId: string, reason: string, item?: DurableIngestionStagingItem): Plan {
  return {
    entry: {
      stagingId, title: item?.proposedOpportunity.title || '', organization: item?.proposedOpportunity.organization || '',
      action: 'skipped', reason, nextStagingId: null, inputRevision: null, planFingerprint: null,
      previousEligibility: item ? eligibilitySnapshot(item.proposedOpportunity) : null,
      nextEligibility: null, previousReadiness: null, nextReadiness: null,
      verifiedAt: null, observationFresh: false, blockingConflicts: [], missingEvidence: [], applied: false,
    },
    next: null, assessment: null,
  };
}

/** Only carry a prior exact-vacancy observation across this narrowly scoped, server-built change.
 * The persisted previous assessment is never edited and its timestamp is never advanced.
 * All checks are rebuilt on the new revision; a stale or unrelated observation cannot be carried.
 */
function priorForRepairedItem(
  input: PlanInput, next: DurableIngestionStagingItem, before: PersistedVerificationAssessment,
): PersistedVerificationAssessment | null {
  const { item, raw, previous } = input;
  if (!previous) return null;
  const sameId = item.id === next.id;
  const oldRevision = computeStagingInputRevision(item, raw);
  const isSameVacancy = item.ingestionIdentityId === next.ingestionIdentityId &&
    item.sourceId === next.sourceId && item.externalRecordId === next.externalRecordId &&
    item.canonicalUrl === next.canonicalUrl && item.contentHashSha256 === next.contentHashSha256 &&
    item.proposedOpportunity.officialUrl === next.proposedOpportunity.officialUrl &&
    item.proposedOpportunity.applicationUrl === next.proposedOpportunity.applicationUrl &&
    item.proposedOpportunity.title === next.proposedOpportunity.title &&
    item.proposedOpportunity.organization === next.proposedOpportunity.organization;
  const exactPrevious = previous.targetKind === 'staging_item' && previous.targetId === item.id &&
    previous.sourceId === item.sourceId && previous.externalId === item.externalRecordId &&
    previous.contentHashSha256 === item.contentHashSha256 && previous.inputRevision === oldRevision &&
    previous.canonicalUrl === cleanText(item.canonicalUrl || item.proposedOpportunity.canonicalUrl || item.proposedOpportunity.officialUrl);
  if (!isSameVacancy || !exactPrevious || !before.observationFresh ||
      checkResult(before, 'availability') !== 'passed' ||
      ['identity', 'source', 'application_url'].some((id) => checkResult(previous, id) !== 'passed')) {
    // Preserve version sequencing for same-document repair, but prevent revision reuse.
    return sameId ? { ...previous, verifiedAt: null, observationFresh: false } : null;
  }
  return {
    ...previous,
    // Ephemeral continuity view, NOT a persisted previous assessment.
    inputRevision: computeStagingInputRevision(next, raw),
    version: sameId ? previous.version : 0,
  };
}

/** Pure planner. No network, Firestore writes or publication. */
export function planStagingEligibilityRepair(input: PlanInput): Plan {
  const { item, raw, source, canonical, published, previous, nowIso, actor } = input;
  const p = item.proposedOpportunity;
  const skip = (reason: string) => skipped(item.id, reason, item);
  if (item.status !== 'pending_review') return skip('Not pending review.');
  if (item.proposalKind !== 'new_discovery' && item.proposalKind !== 'material_change_proposal') return skip('Closure proposals are not repaired.');
  if (p.category !== 'Jobs' && p.category !== 'Internships') return skip('Not an employment ATS candidate.');
  if (!raw || !raw.contentHashSha256 || raw.contentHashSha256 !== item.contentHashSha256 ||
      raw.ingestionIdentityId !== item.ingestionIdentityId || raw.sourceId !== item.sourceId ||
      !item.externalRecordId || raw.externalRecordId !== item.externalRecordId) {
    return skip('Missing, stale or conflicting raw capture. No fields changed.');
  }
  if (raw.extractionValidationStatus !== 'valid' || !item.validation?.schemaValid) return skip('Raw or staged schema was not valid.');
  // Older ingestion revisions did not persist enrichmentStatus. Missing
  // markers alone do not prove that the captured official notice is incomplete.
  // An explicit incomplete or unrecognized marker always takes precedence.
  if (item.enrichmentStatus === 'incomplete_title_summary_only' || p.enrichmentStatus === 'incomplete_title_summary_only') return skip('Title-only capture.');
  const enrichmentMarkers = [item.enrichmentStatus, p.enrichmentStatus].filter((marker) => marker != null);
  if (enrichmentMarkers.some((marker) => marker !== 'complete')) return skip('Unrecognized enrichment status; requires detail review.');
  const legacyWithoutEnrichmentMarker = enrichmentMarkers.length === 0;
  const endpoint = resolveAtsApiEndpoint({
    officialUrl: p.officialUrl, applicationUrl: p.applicationUrl, sourceName: p.sourceName,
    externalRecordId: item.externalRecordId,
  });
  const provider = endpoint?.kind === 'greenhouse_api' ? 'greenhouse'
    : endpoint?.kind === 'lever_api' ? 'lever' : endpoint?.kind === 'ashby_api' ? 'ashby' : null;
  if (!provider) return skip('No supported exact ATS endpoint.');
  // Capture writer limits: absence beyond a truncated notice is not evidence of absence.
  if (!raw.rawDescription || !cleanText(raw.rawDescription) ||
      raw.noticeCaptureComplete === false ||
      (raw.noticeCaptureComplete === true
        ? raw.rawDescription.length > ATS_NOTICE_CAPTURE_MAX_CHARS
        : raw.rawDescription.length >= (provider === 'greenhouse' ? 6000 : 4000)) ||
      (raw.rawEligibilityText || '').length >= 1500) {
    return skip('Raw notice missing or potentially truncated; requires detail review.');
  }
  if (legacyWithoutEnrichmentMarker) {
    // A legacy record must carry substantive raw detail, not merely its title
    // or the compact discovery snippet. The full server-side summary audit
    // below remains mandatory, as do source, identity, URL and metadata checks.
    const detail = cleanText(raw.rawDescription).toLowerCase();
    if (detail.length < 120 || detail === cleanText(raw.rawTitle || '').toLowerCase() ||
        detail === cleanText(raw.minimalSnippetText || '').toLowerCase()) {
      return skip('Legacy capture has insufficient raw detail; requires enrichment.');
    }
  }
  if (item.proposalKind === 'material_change_proposal' &&
      (!canonical || canonical.id !== item.targetOpportunityId)) return skip('Canonical target missing.');
  const before = assessStagingItemOnServer({
    stagingItem: item, rawRecord: raw, sourceRecord: source, canonicalOpportunity: canonical,
    publishedOpportunities: published, previousAssessment: previous, nowIso,
  }, actor);
  if (['identity', 'source', 'application_url', 'summary', 'metadata'].some((id) => checkResult(before, id) !== 'passed')) {
    return skip('Identity, source, URL, enrichment or metadata check is not passed.');
  }
  if (checkResult(before, 'availability') === 'failed' ||
      (previous?.inputRevision === computeStagingInputRevision(item, raw) &&
        checkResult(previous, 'availability') === 'failed') ||
      checkResult(before, 'deadline') === 'failed') return skip('Closed or expired; preserve the hold.');
  if (previous?.inputRevision === computeStagingInputRevision(item, raw) &&
      (checkResult(previous, 'identity') === 'conflict' || checkResult(previous, 'application_url') === 'failed')) {
    return skip('Prior live identity or URL conflict requires curator review.');
  }
  if (checkResult(before, 'eligibility') !== 'conflict') return skip('No current eligibility conflict to repair.');
  const captured = cleanText([raw.rawDescription, raw.rawEligibilityText].filter(Boolean).join(' '));
  const analysis = analyzeAtsPosting({
    provider, title: raw.rawTitle || p.title, descriptionText: captured,
    primaryLocation: raw.rawLocationText || p.location, fallbackCategory: p.category,
  });

  if (analysis.ambiguousDegreeGroups?.length) {
    return skip('Exact degree requirements cannot be represented by grouped Passport qualifications; curator review required.');
  }

  // Only remove restrictions the same authoritative audit flagged. A parser
  // miss is not proof that an unrelated, previously supported field is wrong.
  const audit = auditMaterialEligibilityProposal({
    proposalKind: item.proposalKind,
    canonicalDegrees: canonical?.eligibleDegrees || [],
    canonicalStages: canonical?.eligibleStages || [],
    canonicalBatches: canonical?.eligibleBatches || [],
    canonicalMaxExperienceMonths: canonical?.maxExperienceMonths ?? null,
    proposedDegrees: p.eligibleDegrees || [],
    proposedStages: p.eligibleStages || [],
    proposedBatches: p.eligibleBatches || [],
    proposedMaxExperienceMonths: p.maxExperienceMonths ?? null,
    rawEvidenceText: cleanText([raw.rawTitle, captured].filter(Boolean).join(' ')),
    extractedMandatoryDegrees: analysis.eligibleDegrees,
    extractedPreferredQualifications: analysis.preferredQualifications,
  });
  const degrees = hasExactDegreeReconciliationNeeded(p.eligibleDegrees || [], analysis.eligibleDegrees)
    ? [...analysis.eligibleDegrees]
    : (p.eligibleDegrees || []).filter((value) => !audit.addedDegrees.includes(value));
  const stages = (p.eligibleStages || []).filter((value) => !audit.addedStages.includes(value));
  const batches = (p.eligibleBatches || []).filter((value) => !audit.addedBatches.includes(value));
  const unknown = new Set((p.unknownEligibilityFields || []).filter((f) =>
    !['degrees', 'stages', 'batches', 'experience'].includes(f.toLowerCase())));
  if (!degrees.length) unknown.add('degrees');
  if (!stages.length) unknown.add('stages');
  if (!batches.length) unknown.add('batches');
  if (analysis.experienceRequirementStatus === 'unknown') unknown.add('experience');
  const repairedSummary = analysis.eligibilityEvidenceExcerpts.join(' | ').slice(0, 500);
  const nextPayload = {
    ...p, eligibleDegrees: degrees, eligibleStages: stages, eligibleBatches: batches,
    // Preserve the previously reviewed arrangement when the new notice is silent.
    workMode: resolveCapturedAtsWorkMode(raw) ?? (canonical?.workMode || p.workMode),
    minExperienceMonths: analysis.minExperienceMonths,
    maxExperienceMonths: analysis.maxExperienceMonths,
    experienceRequirementStatus: analysis.experienceRequirementStatus,
    unknownEligibilityFields: [...unknown].sort(),
    eligibilitySummary: repairedSummary,
  };
  const beforeFields = eligibilitySnapshot(p);
  const afterFields = eligibilitySnapshot(nextPayload);
  if (digest(beforeFields) === digest(afterFields)) return skip('No supported field correction identified.');

  // Update the proposal diff and deterministic ID, not the canonical record.
  const changes = item.proposalKind === 'material_change_proposal'
    ? detectMaterialProposalChanges(canonical!, nextPayload) : item.materialChanges;
  const materialHash = item.proposalKind === 'material_change_proposal'
    ? computeMaterialChangeHash(changes) : item.materialChangeHash;
  const noMaterialChanges = item.proposalKind === 'material_change_proposal' && changes.length === 0;
  const nextId = item.proposalKind === 'material_change_proposal'
    ? computeDeterministicStagingId({
      proposalKind: item.proposalKind, ingestionIdentityId: item.ingestionIdentityId,
      targetOpportunityId: item.targetOpportunityId, materialChangeHash: materialHash,
    }) : item.id;
  const next = noMaterialChanges ? null : clean<DurableIngestionStagingItem>({
    ...item, id: nextId, updatedAt: nowIso,
    ...(nextId !== item.id ? { createdAt: nowIso } : {}),
    proposedOpportunity: nextPayload,
    materialChangeHash: materialHash,
    materialChanges: changes,
    audienceRelevance: {
      category: analysis.audienceCategory, audienceRelevance: analysis.audienceRelevance,
      relevanceConfidence: mapAtsRelevanceConfidenceToScore(analysis.relevanceConfidence, analysis.audienceRelevance),
      eligibleForStudentStaging: analysis.eligibleForStudentStaging,
      geographicStatus: analysis.geographicStatus,
      roleDomain: analysis.roleDomain, employmentType: analysis.employmentType,
      internshipTypeAndDuration: analysis.internshipTypeAndDuration,
      explicitlyAcceptsFreshers: (analysis.minExperienceMonths ?? 0) === 0 && analysis.explicitlyAcceptsFreshers,
      availabilityVerificationStatus: item.audienceRelevance?.availabilityVerificationStatus,
      eligibilityVerificationStatus: analysis.eligibilityVerificationStatus,
      eligibilityEvidenceExcerpts: analysis.eligibilityEvidenceExcerpts,
      reasons: analysis.audienceReasons,
    },
    ...(item.evidenceSummary ? { evidenceSummary: {
      ...item.evidenceSummary,
      eligibilityEvidence: repairedSummary || 'Eligibility not explicitly stated in captured notice; curator review required.',
      eligibilityEvidenceExcerpts: analysis.eligibilityEvidenceExcerpts,
      unknownFields: [...new Set([...(item.evidenceSummary.unknownFields || []).filter((f) =>
        !['degrees', 'stages', 'batches', 'experience'].includes(f.toLowerCase())), ...unknown])],
      materialChangesSummary: changes.map((c) => c.field).join(', '),
      recommendedModerationAction: analysis.recommendedModerationAction,
    } } : {}),
  });
  const after = next ? assessStagingItemOnServer({
    stagingItem: next, rawRecord: raw, sourceRecord: source, canonicalOpportunity: canonical,
    publishedOpportunities: published, previousAssessment: priorForRepairedItem(input, next, before), nowIso,
  }, actor) : null;
  // If the corrected proposal still has an eligibility conflict, do not rewrite it.
  if (after && checkResult(after, 'eligibility') === 'conflict') return skip('Eligibility conflict remains after deterministic repair; curator review required.');
  const action = noMaterialChanges ? 'supersede_no_changes' : nextId === item.id ? 'repair' : 'replace_material_proposal';
  const inputRevision = computeStagingInputRevision(item, raw);
  return {
    next, assessment: after,
    entry: {
      stagingId: item.id, title: p.title, organization: p.organization, action,
      reason: noMaterialChanges ? 'Corrected proposal has no remaining material changes.' : 'Re-extracted captured evidence; unsupported restrictions or workplace changes corrected. Human review still required.',
      nextStagingId: next?.id || null, inputRevision,
      planFingerprint: digest({ inputRevision, action, nextId: next?.id || null, beforeFields, afterFields, changes, materialHash, audience: next?.audienceRelevance }),
      previousEligibility: beforeFields, nextEligibility: afterFields, previousReadiness: before.readiness,
      nextReadiness: after?.readiness || null, verifiedAt: after?.verifiedAt || null,
      observationFresh: after?.observationFresh || false, blockingConflicts: after?.blockingConflicts || [],
      missingEvidence: after?.missingEvidence || [], applied: false,
    },
  };
}

/** Only server-generated, freshly recomputed changes can be applied. A preview
 * file is a lease, not a source of candidate payloads or verification results. */
export async function runStagingEligibilityRepairServer(
  actor: VerifiedServerIdentity, options: {
    db: Firestore; ids: string[]; mode: 'dry_run' | 'apply'; nowIso: string;
    expectedPlans?: ReadonlyMap<string, string>;
  },
): Promise<RepairReport> {
  if (!actor?.uid || !actor.email || !actor.emailVerified || actor.adminRole !== 'super_admin' || actor.roleStorageAvailable === false) {
    throw new Error('Verified super_admin required for offline staging eligibility repair.');
  }
  const ids = [...new Set(options.ids.map((id) => assertValidFirestoreDocId(id, 'staging ID')))];
  if (!ids.length || ids.length > MAX_IDS) throw new Error('Provide 1–100 explicit staging IDs.');
  if (options.mode === 'apply' && (!options.expectedPlans || ids.some((id) => !options.expectedPlans?.has(id)))) {
    throw new Error('Apply requires a dry-run repair preview fingerprint for every requested candidate.');
  }
  const db = options.db;
  const publishedSnap = await db.collection('opportunities').where('status', '==', 'published').limit(400).get();
  const published = publishedSnap.docs.map((doc) => ({ ...(doc.data() as OpportunityRecord), id: doc.id }));
  const entries: RepairPreviewEntry[] = [];
  for (const id of ids) {
    const outcome = await db.runTransaction(async (tx) => {
      const stRef = db.collection(FIRESTORE_INGESTION_STAGING_COLLECTION).doc(id);
      const stSnap = await tx.get(stRef);
      if (!stSnap.exists) return skipped(id, 'Staging candidate not found.').entry;
      const item = stSnap.data() as DurableIngestionStagingItem;
      if (item.id !== id || item.status !== 'pending_review') return skipped(id, 'Candidate no longer pending or ID mismatch.', item).entry;
      const rawRef = db.collection(FIRESTORE_INGESTION_RAW_RECORDS_COLLECTION).doc(assertValidFirestoreDocId(item.ingestionIdentityId, 'raw ID'));
      const sourceRef = db.collection(FIRESTORE_SOURCES_COLLECTION).doc(assertValidFirestoreDocId(item.sourceId, 'source ID'));
      const prevRef = db.collection(FIRESTORE_EVIDENCE_VERIFICATION_COLLECTION).doc(buildEvidenceAssessmentDocId('staging_item', id));
      const [rawSnap, sourceSnap, prevSnap] = await Promise.all([tx.get(rawRef), tx.get(sourceRef), tx.get(prevRef)]);
      let canonical: OpportunityRecord | null = null;
      if (item.targetOpportunityId) {
        const canSnap = await tx.get(db.collection('opportunities').doc(assertValidFirestoreDocId(item.targetOpportunityId, 'canonical ID')));
        if (canSnap.exists) canonical = { ...(canSnap.data() as OpportunityRecord), id: canSnap.id };
      }
      const plan = planStagingEligibilityRepair({
        item, raw: rawSnap.exists ? rawSnap.data() as DurableRawRecordDocument : null,
        source: sourceSnap.exists ? sourceSnap.data() as SourceRegistryRecord : null,
        previous: prevSnap.exists ? prevSnap.data() as PersistedVerificationAssessment : null,
        canonical, published, nowIso: options.nowIso, actor: { uid: actor.uid, email: actor.email! },
      });
      const entry = plan.entry;
      if (entry.action === 'skipped') return entry;
      if (options.mode === 'apply' && options.expectedPlans?.get(id) !== entry.planFingerprint) {
        return skipped(id, 'Preview is stale or proposed fields changed; regenerate dry run.', item).entry;
      }
      const nextRef = plan.next ? db.collection(FIRESTORE_INGESTION_STAGING_COLLECTION).doc(plan.next.id) : null;
      const assessmentRef = plan.assessment ? db.collection(FIRESTORE_EVIDENCE_VERIFICATION_COLLECTION).doc(plan.assessment.id) : null;
      const revisionRef = plan.assessment && assessmentRef
        ? assessmentRef.collection(EVIDENCE_VERIFICATION_REVISIONS_SUBCOLLECTION).doc('v' + plan.assessment.version) : null;
      if (plan.next && plan.next.id !== id && nextRef && assessmentRef) {
        const [existing, existingAssessment] = await Promise.all([tx.get(nextRef), tx.get(assessmentRef)]);
        if (existing.exists || existingAssessment.exists) return skipped(id, 'Replacement deterministic ID already exists; curator reconciliation required.', item).entry;
      }
      if (revisionRef && (await tx.get(revisionRef)).exists) return skipped(id, 'Assessment revision already exists; reassess before repair.', item).entry;
      if (options.mode === 'dry_run') return entry;

      // All transactional reads precede all writes. Superseding is private and
      // non-destructive; the old document and audit history remain intact.
      if (!plan.next || plan.next.id !== id) {
        tx.set(stRef, clean({
          ...item, status: 'superseded', updatedAt: options.nowIso,
          reviewedByUid: actor.uid, reviewedByEmail: actor.email,
          reviewedAt: options.nowIso, reviewDecisionReason: plan.next
            ? 'Offline eligibility repair replaced proposal with ' + plan.next.id
            : 'Offline eligibility repair found no remaining material change.',
        }));
      }
      if (plan.next && nextRef && plan.assessment && assessmentRef && revisionRef) {
        tx.set(nextRef, clean(plan.next));
        tx.set(assessmentRef, clean(plan.assessment));
        tx.set(revisionRef, clean(plan.assessment));
      }
      const auditId = 'aud-' + randomUUID();
      tx.set(db.collection('adminAuditLogs').doc(auditId), clean({
        id: auditId, actorUid: actor.uid, actorEmail: actor.email, actorRole: actor.adminRole,
        action: 'ingestion_staging_eligibility_repaired', targetEntityType: 'ingestion_staging_item',
        targetEntityId: id, targetLabel: item.proposedOpportunity.title, previousState: 'pending_review',
        newState: plan.next?.id === id ? 'pending_review' : 'superseded',
        reason: entry.reason, timestamp: options.nowIso, replacementStagingId: entry.nextStagingId,
        inputRevision: entry.inputRevision, planFingerprint: entry.planFingerprint,
        previousEligibility: entry.previousEligibility, nextEligibility: entry.nextEligibility,
        previousAssessmentVersion: prevSnap.exists ? (prevSnap.data() as PersistedVerificationAssessment).version : null,
        preservedLiveVerifiedAt: entry.verifiedAt, sourceContentHash: item.contentHashSha256,
      }));
      return { ...entry, applied: true };
    });
    entries.push(outcome);
  }
  return { schemaVersion: STAGING_ELIGIBILITY_REPAIR_SCHEMA, mode: options.mode, generatedAt: options.nowIso, entries, autoPublishedCount: 0, externalHttpRequests: 0 };
}

/** Only identifiers and recomputation fingerprints are accepted from preview files. */
export function parseStagingEligibilityRepairPreview(value: unknown): Map<string, string> {
  const report = value as Partial<RepairReport> | null;
  if (!report || report.schemaVersion !== STAGING_ELIGIBILITY_REPAIR_SCHEMA || report.mode !== 'dry_run' ||
      !Array.isArray(report.entries) || report.entries.length > MAX_IDS) throw new Error('Invalid staging eligibility repair dry-run preview.');
  const expected = new Map<string, string>();
  for (const entry of report.entries) {
    if (entry.action === 'skipped') continue;
    if (!['repair', 'replace_material_proposal', 'supersede_no_changes'].includes(entry.action) ||
        typeof entry.planFingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(entry.planFingerprint)) {
      throw new Error('Invalid repair preview entry.');
    }
    const id = assertValidFirestoreDocId(entry.stagingId, 'staging ID');
    if (expected.has(id)) throw new Error('Duplicate staging ID in repair preview.');
    expected.set(id, entry.planFingerprint);
  }
  return expected;
}
