/**
 * EligibleIQ Authoritative Program & Examination Server Store (D06.04)
 *
 * Server-only Firestore persistence for `/recurringPrograms` and `/examDefinitions`.
 * Features:
 * - Stable document IDs and slugs preserved across revisions.
 * - Mandatory verification evidence and domain truthfulness enforcement before publishing.
 * - Genuine revision snapshots stored on every edit and lifecycle transition.
 * - Immutable `/adminAuditLogs` records appended on every administrative write.
 * - Public read helpers that merge published+verified Firestore records cleanly with the
 *   canonical `PROGRAMS` and `EXAM_PASSPORT_PRESETS` baselines without ever leaking drafts.
 */

import type { Firestore } from 'firebase-admin/firestore';
import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import {
  createAdminAuditEvent,
  type AdminActorIdentity,
  type AdminAuditActionType,
  type AdminAuditEvent,
} from '@/lib/admin/admin-engine';
import { CAREER_HUBS, type CareerHubId } from '@/lib/discovery/career-hubs';
import { PROGRAMS, type RecurringProgram } from '@/lib/discovery/program-directory';
import {
  EXAM_PASSPORT_PRESETS,
  examKey,
  type ExamPresetMeta,
} from '@/lib/passport/exam-passport';
import {
  canonicalExamToDraftInput,
  canonicalProgramToDraftInput,
  isVerifiedForPublication,
  normalizeSlug,
  toPublicExamDefinition,
  toPublicRecurringProgram,
  validateExamDefinitionInput,
  validateProgramInput,
  type AuthoritativeExamDefinition,
  type AuthoritativeProgramRecord,
  type ExamDefinitionCategory,
  type ExamDefinitionUpsertInput,
  type ProgramApplicationCycle,
  type ProgramExamLifecycleStatus,
  type ProgramExamRevisionEntry,
  type ProgramUpsertInput,
  type PublicExamDefinition,
  type PublicRecurringProgram,
} from '@/lib/programs-exams/types';

export const RECURRING_PROGRAMS_COLLECTION = 'recurringPrograms';
export const EXAM_DEFINITIONS_COLLECTION = 'examDefinitions';
const ADMIN_AUDIT_LOGS_COLLECTION = 'adminAuditLogs';
const MAX_STORED_REVISIONS = 30;

export class ProgramExamStoreError extends Error {
  readonly code: string;
  readonly fieldErrors?: Record<string, string>;

  constructor(code: string, message: string, fieldErrors?: Record<string, string>) {
    super(message);
    this.name = 'ProgramExamStoreError';
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

function requireProgramExamFirestore() {
  const db = getFirebaseAdminFirestore();
  if (!db) {
    throw new ProgramExamStoreError(
      'EXTERNAL_PROVIDER_UNCONFIGURED',
      'Authoritative program and examination storage is unavailable.'
    );
  }
  return db;
}

function sanitizeStringList(items: unknown, maxItems = 30, maxLen = 180): string[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, maxLen);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= maxItems) break;
  }
  return out;
}

function normalizeCycleRecord(
  raw: ProgramApplicationCycle,
  actorEmail: string,
  nowIso: string
): ProgramApplicationCycle {
  const id =
    raw.id && raw.id.trim().length >= 3
      ? raw.id.trim().slice(0, 64)
      : `cyc-${normalizeSlug(raw.cycleLabel || 'cycle', 'cyc')}-${Date.now().toString(36).slice(-4)}`;
  return {
    id,
    cycleLabel: (raw.cycleLabel || '').trim().slice(0, 120),
    openingDate: (raw.openingDate || '').trim(),
    deadline: (raw.deadline || '').trim(),
    ...(raw.assessmentDate && raw.assessmentDate.trim()
      ? { assessmentDate: raw.assessmentDate.trim() }
      : {}),
    applicationUrl: (raw.applicationUrl || '').trim(),
    verificationStatus: raw.verificationStatus || 'unverified',
    evidenceNote: (raw.evidenceNote || '').trim().slice(0, 400),
    ...(raw.notes && raw.notes.trim() ? { notes: raw.notes.trim().slice(0, 500) } : {}),
    recordedAt: raw.recordedAt || nowIso,
    recordedBy: raw.recordedBy || actorEmail,
  };
}

async function writeAdminAuditEvent(event: AdminAuditEvent): Promise<void> {
  const db = requireProgramExamFirestore();
  await db.collection(ADMIN_AUDIT_LOGS_COLLECTION).doc(event.id).set(event);
}

export async function listAdminProgramsServer(limit = 200): Promise<AuthoritativeProgramRecord[]> {
  const db = requireProgramExamFirestore();
  const snap = await db
    .collection(RECURRING_PROGRAMS_COLLECTION)
    .orderBy('updatedAt', 'desc')
    .limit(Math.min(Math.max(limit, 1), 300))
    .get();
  return snap.docs.map((doc) => ({
    ...(doc.data() as AuthoritativeProgramRecord),
    id: doc.id,
  }));
}

export async function listAdminExamsServer(limit = 200): Promise<AuthoritativeExamDefinition[]> {
  const db = requireProgramExamFirestore();
  const snap = await db
    .collection(EXAM_DEFINITIONS_COLLECTION)
    .orderBy('updatedAt', 'desc')
    .limit(Math.min(Math.max(limit, 1), 300))
    .get();
  return snap.docs.map((doc) => ({
    ...(doc.data() as AuthoritativeExamDefinition),
    id: doc.id,
  }));
}

export async function listProgramExamAuditLogsServer(limit = 60): Promise<AdminAuditEvent[]> {
  const db = requireProgramExamFirestore();
  const snap = await db
    .collection(ADMIN_AUDIT_LOGS_COLLECTION)
    .orderBy('timestamp', 'desc')
    .limit(Math.min(Math.max(limit, 1), 150))
    .get();
  return snap.docs
    .map((doc) => ({ ...(doc.data() as AdminAuditEvent), id: doc.id }))
    .filter(
      (ev) => ev.targetEntityType === 'program' || ev.targetEntityType === 'exam'
    );
}

/**
 * Creates or updates an authoritative recurring program record in Firestore.
 * Preserves stable IDs and slugs for existing documents and records a genuine revision entry.
 */
export async function upsertAdminProgramServer(params: {
  actor: AdminActorIdentity;
  input: ProgramUpsertInput;
  canPublish: boolean;
}): Promise<{ program: AuthoritativeProgramRecord; auditEvent: AdminAuditEvent }> {
  const { actor, input, canPublish } = params;
  const db = requireProgramExamFirestore();
  const nowIso = new Date().toISOString();

  const existingId = input.id?.trim() || '';
  let existing: AuthoritativeProgramRecord | null = null;
  if (existingId) {
    const existingSnap = await db
      .collection(RECURRING_PROGRAMS_COLLECTION)
      .doc(existingId)
      .get();
    if (existingSnap.exists) {
      existing = {
        ...(existingSnap.data() as AuthoritativeProgramRecord),
        id: existingSnap.id,
      };
    }
  }

  const targetLifecycle: ProgramExamLifecycleStatus =
    input.lifecycleStatus || existing?.lifecycleStatus || 'draft';

  if (targetLifecycle === 'published' && !canPublish) {
    throw new ProgramExamStoreError(
      'FORBIDDEN',
      'Only Admin or Super Admin roles can publish programs directly. Save as Draft or Pending Review instead.'
    );
  }

  const validation = validateProgramInput(input, {
    requirePublicationReadiness: targetLifecycle === 'published',
  });
  if (!validation.valid) {
    const firstErr = Object.values(validation.errors)[0] || 'Invalid program fields.';
    throw new ProgramExamStoreError('VALIDATION_ERROR', firstErr, validation.errors);
  }

  // Preserve stable slug & ID on existing records
  const stableSlug = existing
    ? existing.slug
    : normalizeSlug(input.slug || input.name, 'program');
  const stableId = existing ? existing.id : existingId || `prog-${stableSlug}`;

  // Ensure new slug does not collide with a different program document
  if (!existing) {
    const slugConflictSnap = await db
      .collection(RECURRING_PROGRAMS_COLLECTION)
      .where('slug', '==', stableSlug)
      .limit(1)
      .get();
    if (!slugConflictSnap.empty && slugConflictSnap.docs[0].id !== stableId) {
      throw new ProgramExamStoreError(
        'CONFLICT',
        `A program with slug "${stableSlug}" already exists. Edit the existing record instead of duplicating it.`,
        { slug: `Slug "${stableSlug}" is already in use.` }
      );
    }
  }

  const normalizedCycles = (input.cycles || []).map((c) =>
    normalizeCycleRecord(c, actor.email, nowIso)
  );

  const normalizedSteps = (input.stepDetails || [])
    .filter((s) => s && s.label.trim().length > 0)
    .slice(0, 8)
    .map((s) => ({
      label: s.label.trim().slice(0, 80),
      detail: (s.detail || '').trim().slice(0, 260),
    }));

  const normalizedResources = (input.resources || [])
    .filter((r) => r && r.label.trim().length > 0 && r.url.trim().length > 0)
    .slice(0, 10)
    .map((r) => ({
      label: r.label.trim().slice(0, 100),
      url: r.url.trim(),
      note: (r.note || '').trim().slice(0, 240),
    }));

  const nextVersion = (existing?.revisionCount || 0) + 1;
  const revisionEntry: ProgramExamRevisionEntry = {
    version: nextVersion,
    timestamp: nowIso,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    summary: existing
      ? input.changeReason?.trim() ||
        `Updated program metadata and ${normalizedCycles.length} explicit cycle(s).`
      : `Created recurring program (${targetLifecycle}).`,
    previousLifecycle: existing?.lifecycleStatus,
    newLifecycle: targetLifecycle,
    reason: input.changeReason?.trim() || undefined,
  };

  const isVerifiedNow = isVerifiedForPublication(input.verificationStatus);

  const nextQualificationRelation =
    input.qualificationRelationship !== undefined
      ? input.qualificationRelationship
      : existing?.qualificationRelationship;
  const nextEligibilityInfo =
    input.eligibilityInfo !== undefined ? input.eligibilityInfo : existing?.eligibilityInfo;
  const nextHistoricalGuidance =
    input.historicalGuidance !== undefined
      ? input.historicalGuidance
      : existing?.historicalGuidance;
  const nextSourceProvenance =
    input.sourceProvenance !== undefined
      ? input.sourceProvenance
      : existing?.sourceProvenance;
  const nextPossibleOutcomes =
    input.possibleOutcomes !== undefined
      ? sanitizeStringList(input.possibleOutcomes, 10, 200)
      : existing?.possibleOutcomes;

  const record: AuthoritativeProgramRecord = {
    id: stableId,
    slug: stableSlug,
    name: input.name.trim().slice(0, 140),
    organization: input.organization.trim().slice(0, 140),
    url: input.url.trim(),
    hub: input.hub,
    categoryLabel: input.categoryLabel.trim().slice(0, 80),
    formatNote: input.formatNote.trim().slice(0, 220),
    overview: input.overview.trim().slice(0, 1200),
    aliases: sanitizeStringList(input.aliases, 15, 80),
    preparation: sanitizeStringList(input.preparation, 10, 120),
    stepDetails: normalizedSteps,
    resources: normalizedResources,
    cycles: normalizedCycles,
    supportingEvidence: (input.supportingEvidence || '').trim().slice(0, 600),
    ...(input.programCondition || existing?.programCondition
      ? { programCondition: input.programCondition || existing?.programCondition }
      : {}),
    ...(input.outcomeClassification || existing?.outcomeClassification
      ? { outcomeClassification: input.outcomeClassification || existing?.outcomeClassification }
      : {}),
    ...(input.geography || existing?.geography
      ? { geography: input.geography || existing?.geography }
      : {}),
    ...(nextEligibilityInfo ? { eligibilityInfo: nextEligibilityInfo } : {}),
    ...(nextQualificationRelation
      ? { qualificationRelationship: nextQualificationRelation }
      : {}),
    ...(nextPossibleOutcomes && nextPossibleOutcomes.length > 0
      ? { possibleOutcomes: nextPossibleOutcomes }
      : {}),
    ...(nextHistoricalGuidance ? { historicalGuidance: nextHistoricalGuidance } : {}),
    ...(nextSourceProvenance ? { sourceProvenance: nextSourceProvenance } : {}),
    lifecycleStatus: targetLifecycle,
    verificationStatus: input.verificationStatus,
    verifiedBy: isVerifiedNow
      ? existing?.verifiedBy || actor.email
      : undefined,
    verifiedAt: isVerifiedNow
      ? existing?.verifiedAt || nowIso
      : undefined,
    revisionCount: nextVersion,
    revisions: [revisionEntry, ...(existing?.revisions || [])].slice(
      0,
      MAX_STORED_REVISIONS
    ),
    ...(input.canonicalBaselineSlug || existing?.canonicalBaselineSlug
      ? {
          canonicalBaselineSlug:
            existing?.canonicalBaselineSlug || input.canonicalBaselineSlug,
        }
      : {}),
    createdBy: existing?.createdBy || actor.email,
    updatedBy: actor.email,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
  };

  await db.collection(RECURRING_PROGRAMS_COLLECTION).doc(stableId).set(record);

  const action: AdminAuditActionType = !existing
    ? 'program_created'
    : targetLifecycle === 'published' && existing.lifecycleStatus !== 'published'
      ? 'program_published'
      : 'program_updated';

  const auditEvent = createAdminAuditEvent({
    actor,
    action,
    targetEntityType: 'program',
    targetEntityId: stableId,
    targetLabel: `${record.name} (${record.organization})`,
    previousState: existing?.lifecycleStatus || 'none',
    newState: record.lifecycleStatus,
    reason: revisionEntry.summary,
    timestamp: nowIso,
  });

  await writeAdminAuditEvent(auditEvent);

  return { program: record, auditEvent };
}

export async function transitionAdminProgramLifecycleServer(params: {
  actor: AdminActorIdentity;
  programId: string;
  targetLifecycle: ProgramExamLifecycleStatus;
  reason?: string;
}): Promise<{ program: AuthoritativeProgramRecord; auditEvent: AdminAuditEvent }> {
  const { actor, programId, targetLifecycle, reason } = params;
  const db = requireProgramExamFirestore();
  const docRef = db.collection(RECURRING_PROGRAMS_COLLECTION).doc(programId);
  const snap = await docRef.get();
  if (!snap.exists) {
    throw new ProgramExamStoreError('NOT_FOUND', `Program "${programId}" was not found.`);
  }

  const existing = {
    ...(snap.data() as AuthoritativeProgramRecord),
    id: snap.id,
  };

  if (targetLifecycle === 'published') {
    const check = validateProgramInput(existing, { requirePublicationReadiness: true });
    if (!check.valid) {
      throw new ProgramExamStoreError(
        'VALIDATION_ERROR',
        Object.values(check.errors)[0] || 'Program does not meet publication verification requirements.',
        check.errors
      );
    }
  }

  const nowIso = new Date().toISOString();
  const nextVersion = (existing.revisionCount || 0) + 1;
  const revisionEntry: ProgramExamRevisionEntry = {
    version: nextVersion,
    timestamp: nowIso,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    summary:
      reason?.trim() ||
      `Transitioned program lifecycle from ${existing.lifecycleStatus} to ${targetLifecycle}.`,
    previousLifecycle: existing.lifecycleStatus,
    newLifecycle: targetLifecycle,
    reason: reason?.trim() || undefined,
  };

  const updated: AuthoritativeProgramRecord = {
    ...existing,
    lifecycleStatus: targetLifecycle,
    verifiedBy:
      targetLifecycle === 'published'
        ? existing.verifiedBy || actor.email
        : existing.verifiedBy,
    verifiedAt:
      targetLifecycle === 'published'
        ? existing.verifiedAt || nowIso
        : existing.verifiedAt,
    revisionCount: nextVersion,
    revisions: [revisionEntry, ...(existing.revisions || [])].slice(
      0,
      MAX_STORED_REVISIONS
    ),
    updatedBy: actor.email,
    updatedAt: nowIso,
  };

  await docRef.set(updated);

  const action: AdminAuditActionType =
    targetLifecycle === 'published'
      ? 'program_published'
      : targetLifecycle === 'archived'
        ? 'program_archived'
        : 'program_updated';

  const auditEvent = createAdminAuditEvent({
    actor,
    action,
    targetEntityType: 'program',
    targetEntityId: updated.id,
    targetLabel: `${updated.name} (${updated.organization})`,
    previousState: existing.lifecycleStatus,
    newState: updated.lifecycleStatus,
    reason: revisionEntry.summary,
    timestamp: nowIso,
  });

  await writeAdminAuditEvent(auditEvent);

  return { program: updated, auditEvent };
}

/**
 * Creates or updates an authoritative examination definition & explicit mappings in Firestore.
 */
export async function upsertAdminExamDefinitionServer(params: {
  actor: AdminActorIdentity;
  input: ExamDefinitionUpsertInput;
  canPublish: boolean;
}): Promise<{ exam: AuthoritativeExamDefinition; auditEvent: AdminAuditEvent }> {
  const { actor, input, canPublish } = params;
  const db = requireProgramExamFirestore();
  const nowIso = new Date().toISOString();

  const existingId = input.id?.trim() || '';
  let existing: AuthoritativeExamDefinition | null = null;
  if (existingId) {
    const snap = await db.collection(EXAM_DEFINITIONS_COLLECTION).doc(existingId).get();
    if (snap.exists) {
      existing = {
        ...(snap.data() as AuthoritativeExamDefinition),
        id: snap.id,
      };
    }
  }

  const targetLifecycle: ProgramExamLifecycleStatus =
    input.lifecycleStatus || existing?.lifecycleStatus || 'draft';

  if (targetLifecycle === 'published' && !canPublish) {
    throw new ProgramExamStoreError(
      'FORBIDDEN',
      'Only Admin or Super Admin roles can publish examination definitions directly. Save as Draft or Pending Review instead.'
    );
  }

  const validation = validateExamDefinitionInput(input, {
    requirePublicationReadiness: targetLifecycle === 'published',
  });
  if (!validation.valid) {
    const firstErr = Object.values(validation.errors)[0] || 'Invalid examination fields.';
    throw new ProgramExamStoreError('VALIDATION_ERROR', firstErr, validation.errors);
  }

  const stableSlug = existing
    ? existing.slug
    : normalizeSlug(input.slug || input.officialName, 'exam');
  const stableId = existing ? existing.id : existingId || `exam-${stableSlug}`;

  if (!existing) {
    const conflictSnap = await db
      .collection(EXAM_DEFINITIONS_COLLECTION)
      .where('slug', '==', stableSlug)
      .limit(1)
      .get();
    if (!conflictSnap.empty && conflictSnap.docs[0].id !== stableId) {
      throw new ProgramExamStoreError(
        'CONFLICT',
        `An examination with slug "${stableSlug}" already exists. Edit the existing definition instead.`,
        { slug: `Slug "${stableSlug}" is already in use.` }
      );
    }
  }

  const normalizedMappings = (input.explicitMappings || [])
    .slice(0, 25)
    .map((m, idx) => ({
      id:
        m.id && m.id.trim().length >= 3
          ? m.id.trim().slice(0, 64)
          : `map-${stableSlug}-${idx + 1}-${Date.now().toString(36).slice(-4)}`,
      label: m.label.trim().slice(0, 140),
      careerHubId: m.careerHubId,
      opportunityIds: sanitizeStringList(m.opportunityIds, 30, 100),
      requiredPapers: sanitizeStringList(m.requiredPapers, 20, 60),
      qualificationSummary: m.qualificationSummary.trim().slice(0, 400),
      ...(m.minScoreNote && m.minScoreNote.trim()
        ? { minScoreNote: m.minScoreNote.trim().slice(0, 200) }
        : {}),
      noGuaranteeNotice: m.noGuaranteeNotice.trim().slice(0, 300),
    }));

  const nextVersion = (existing?.revisionCount || 0) + 1;
  const revisionEntry: ProgramExamRevisionEntry = {
    version: nextVersion,
    timestamp: nowIso,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    summary: existing
      ? input.changeReason?.trim() ||
        `Updated examination definition and ${normalizedMappings.length} explicit mapping(s).`
      : `Created examination definition (${targetLifecycle}).`,
    previousLifecycle: existing?.lifecycleStatus,
    newLifecycle: targetLifecycle,
    reason: input.changeReason?.trim() || undefined,
  };

  const isVerifiedNow = isVerifiedForPublication(input.verificationStatus);
  const papers = sanitizeStringList(input.papers, 40, 80);

  const record: AuthoritativeExamDefinition = {
    id: stableId,
    slug: stableSlug,
    officialName: input.officialName.trim().slice(0, 120),
    shortTitle: input.shortTitle.trim().slice(0, 60),
    aliases: sanitizeStringList(input.aliases, 15, 80),
    conductingBody: input.conductingBody.trim().slice(0, 140),
    officialWebsiteUrl: input.officialWebsiteUrl.trim(),
    category: input.category,
    accent: input.accent,
    badge: (input.badge || input.shortTitle).trim().slice(0, 50),
    subtitle: input.subtitle.trim().slice(0, 260),
    papers,
    paperPlaceholder:
      (input.paperPlaceholder || '').trim().slice(0, 120) ||
      (papers.length > 0 ? `e.g., ${papers.slice(0, 3).join(', ')}` : 'Paper or subject code'),
    acceptedScores: input.acceptedScores.trim().slice(0, 200),
    scorePlaceholder:
      (input.scorePlaceholder || '').trim().slice(0, 120) ||
      input.acceptedScores.trim().slice(0, 120),
    qualificationYears: sanitizeStringList(input.qualificationYears, 15, 8),
    validityPeriod: input.validityPeriod.trim().slice(0, 140),
    validityPlaceholder:
      (input.validityPlaceholder || '').trim().slice(0, 120) ||
      input.validityPeriod.trim().slice(0, 120),
    disclaimer: input.disclaimer.trim().slice(0, 450),
    supportingEvidence: (input.supportingEvidence || '').trim().slice(0, 600),
    explicitMappings: normalizedMappings,
    lifecycleStatus: targetLifecycle,
    verificationStatus: input.verificationStatus,
    verifiedBy: isVerifiedNow ? existing?.verifiedBy || actor.email : undefined,
    verifiedAt: isVerifiedNow ? existing?.verifiedAt || nowIso : undefined,
    revisionCount: nextVersion,
    revisions: [revisionEntry, ...(existing?.revisions || [])].slice(
      0,
      MAX_STORED_REVISIONS
    ),
    ...(input.canonicalExamKey || existing?.canonicalExamKey
      ? {
          canonicalExamKey:
            existing?.canonicalExamKey || input.canonicalExamKey,
        }
      : {}),
    createdBy: existing?.createdBy || actor.email,
    updatedBy: actor.email,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
  };

  await db.collection(EXAM_DEFINITIONS_COLLECTION).doc(stableId).set(record);

  const action: AdminAuditActionType = !existing
    ? 'exam_created'
    : targetLifecycle === 'published' && existing.lifecycleStatus !== 'published'
      ? 'exam_published'
      : 'exam_updated';

  const auditEvent = createAdminAuditEvent({
    actor,
    action,
    targetEntityType: 'exam',
    targetEntityId: stableId,
    targetLabel: `${record.officialName} (${record.conductingBody})`,
    previousState: existing?.lifecycleStatus || 'none',
    newState: record.lifecycleStatus,
    reason: revisionEntry.summary,
    timestamp: nowIso,
  });

  await writeAdminAuditEvent(auditEvent);

  return { exam: record, auditEvent };
}

export async function transitionAdminExamLifecycleServer(params: {
  actor: AdminActorIdentity;
  examId: string;
  targetLifecycle: ProgramExamLifecycleStatus;
  reason?: string;
}): Promise<{ exam: AuthoritativeExamDefinition; auditEvent: AdminAuditEvent }> {
  const { actor, examId, targetLifecycle, reason } = params;
  const db = requireProgramExamFirestore();
  const docRef = db.collection(EXAM_DEFINITIONS_COLLECTION).doc(examId);
  const snap = await docRef.get();
  if (!snap.exists) {
    throw new ProgramExamStoreError('NOT_FOUND', `Examination "${examId}" was not found.`);
  }

  const existing = {
    ...(snap.data() as AuthoritativeExamDefinition),
    id: snap.id,
  };

  if (targetLifecycle === 'published') {
    const check = validateExamDefinitionInput(existing, {
      requirePublicationReadiness: true,
    });
    if (!check.valid) {
      throw new ProgramExamStoreError(
        'VALIDATION_ERROR',
        Object.values(check.errors)[0] || 'Examination definition does not meet publication requirements.',
        check.errors
      );
    }
  }

  const nowIso = new Date().toISOString();
  const nextVersion = (existing.revisionCount || 0) + 1;
  const revisionEntry: ProgramExamRevisionEntry = {
    version: nextVersion,
    timestamp: nowIso,
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorRole: actor.role,
    summary:
      reason?.trim() ||
      `Transitioned examination lifecycle from ${existing.lifecycleStatus} to ${targetLifecycle}.`,
    previousLifecycle: existing.lifecycleStatus,
    newLifecycle: targetLifecycle,
    reason: reason?.trim() || undefined,
  };

  const updated: AuthoritativeExamDefinition = {
    ...existing,
    lifecycleStatus: targetLifecycle,
    verifiedBy:
      targetLifecycle === 'published'
        ? existing.verifiedBy || actor.email
        : existing.verifiedBy,
    verifiedAt:
      targetLifecycle === 'published'
        ? existing.verifiedAt || nowIso
        : existing.verifiedAt,
    revisionCount: nextVersion,
    revisions: [revisionEntry, ...(existing.revisions || [])].slice(
      0,
      MAX_STORED_REVISIONS
    ),
    updatedBy: actor.email,
    updatedAt: nowIso,
  };

  await docRef.set(updated);

  const action: AdminAuditActionType =
    targetLifecycle === 'published'
      ? 'exam_published'
      : targetLifecycle === 'archived'
        ? 'exam_archived'
        : 'exam_updated';

  const auditEvent = createAdminAuditEvent({
    actor,
    action,
    targetEntityType: 'exam',
    targetEntityId: updated.id,
    targetLabel: `${updated.officialName} (${updated.conductingBody})`,
    previousState: existing.lifecycleStatus,
    newState: updated.lifecycleStatus,
    reason: revisionEntry.summary,
    timestamp: nowIso,
  });

  await writeAdminAuditEvent(auditEvent);

  return { exam: updated, auditEvent };
}

function buildCanonicalAdoptionRecord(
  canonical: RecurringProgram,
  actor: AdminActorIdentity,
  nowIso: string,
  summary: string
): AuthoritativeProgramRecord {
  const draft = canonicalProgramToDraftInput(canonical);
  const stableId = draft.id || `prog-${canonical.slug}`;
  return {
    id: stableId,
    slug: canonical.slug,
    name: draft.name,
    organization: draft.organization,
    url: draft.url,
    hub: draft.hub,
    categoryLabel: draft.categoryLabel,
    formatNote: draft.formatNote,
    overview: draft.overview,
    aliases: [...draft.aliases],
    preparation: [...draft.preparation],
    stepDetails: draft.stepDetails.map((s) => ({ ...s })),
    resources: draft.resources.map((r) => ({ ...r })),
    cycles: [],
    supportingEvidence: draft.supportingEvidence,
    ...(draft.programCondition ? { programCondition: draft.programCondition } : {}),
    ...(draft.outcomeClassification
      ? { outcomeClassification: draft.outcomeClassification }
      : {}),
    ...(draft.geography ? { geography: draft.geography } : {}),
    ...(draft.eligibilityInfo ? { eligibilityInfo: draft.eligibilityInfo } : {}),
    ...(draft.qualificationRelationship
      ? { qualificationRelationship: draft.qualificationRelationship }
      : {}),
    ...(draft.possibleOutcomes?.length
      ? { possibleOutcomes: [...draft.possibleOutcomes] }
      : {}),
    ...(draft.historicalGuidance ? { historicalGuidance: draft.historicalGuidance } : {}),
    ...(draft.sourceProvenance ? { sourceProvenance: draft.sourceProvenance } : {}),
    lifecycleStatus: 'draft',
    verificationStatus: 'officially_verified',
    verifiedBy: actor.email,
    verifiedAt: nowIso,
    revisionCount: 1,
    revisions: [
      {
        version: 1,
        timestamp: nowIso,
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        summary,
        newLifecycle: 'draft',
      },
    ],
    canonicalBaselineSlug: canonical.slug,
    createdBy: actor.email,
    updatedBy: actor.email,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Idempotently adopts a single canonical baseline program into Firestore governance.
 * Never overwrites an already-managed or edited Firestore document with the same ID or slug.
 */
export async function adoptCanonicalProgramServer(params: {
  actor: AdminActorIdentity;
  canonicalSlug: string;
}): Promise<{
  program: AuthoritativeProgramRecord;
  auditEvent: AdminAuditEvent | null;
  created: boolean;
  preservedExisting: boolean;
}> {
  const canonical = PROGRAMS.find((p) => p.slug === params.canonicalSlug);
  if (!canonical) {
    throw new ProgramExamStoreError(
      'NOT_FOUND',
      `Canonical program "${params.canonicalSlug}" was not found.`
    );
  }

  const db = requireProgramExamFirestore();
  const targetId = `prog-${canonical.slug}`;
  const docRef = db.collection(RECURRING_PROGRAMS_COLLECTION).doc(targetId);
  const slugQuery = db
    .collection(RECURRING_PROGRAMS_COLLECTION)
    .where('slug', '==', canonical.slug)
    .limit(1);

  const nowIso = new Date().toISOString();

  const txResult = await db.runTransaction(async (tx) => {
    const [existingByIdSnap, existingBySlugSnap] = await Promise.all([
      tx.get(docRef),
      tx.get(slugQuery),
    ]);

    if (existingByIdSnap.exists) {
      const existing = {
        ...(existingByIdSnap.data() as AuthoritativeProgramRecord),
        id: existingByIdSnap.id,
      };
      return {
        program: existing,
        created: false,
        preservedExisting: true,
        auditEvent: null as AdminAuditEvent | null,
      };
    }

    if (!existingBySlugSnap.empty) {
      const firstDoc = existingBySlugSnap.docs[0];
      const existing = {
        ...(firstDoc.data() as AuthoritativeProgramRecord),
        id: firstDoc.id,
      };
      return {
        program: existing,
        created: false,
        preservedExisting: true,
        auditEvent: null as AdminAuditEvent | null,
      };
    }

    const summary = `Adopted canonical program "${canonical.name}" into authoritative Firestore governance.`;
    const record = buildCanonicalAdoptionRecord(canonical, params.actor, nowIso, summary);
    const auditEvent = createAdminAuditEvent({
      actor: params.actor,
      action: 'program_created',
      targetEntityType: 'program',
      targetEntityId: record.id,
      targetLabel: `${record.name} (${record.organization})`,
      previousState: 'canonical_baseline',
      newState: 'draft',
      reason: summary,
      timestamp: nowIso,
    });

    tx.set(docRef, record);
    tx.set(db.collection(ADMIN_AUDIT_LOGS_COLLECTION).doc(auditEvent.id), auditEvent);

    return {
      program: record,
      created: true,
      preservedExisting: false,
      auditEvent,
    };
  });

  return txResult;
}

/**
 * Idempotently onboards multiple canonical baseline programs into Firestore governance
 * inside a transaction, skipping any slugs or IDs already managed so admin edits and
 * published statuses are strictly preserved.
 */
export async function onboardCanonicalProgramsBatchServer(params: {
  actor: AdminActorIdentity;
  canonicalSlugs?: string[];
  hub?: CareerHubId;
  db?: Firestore | null;
}): Promise<{
  createdCount: number;
  skippedExistingCount: number;
  createdPrograms: AuthoritativeProgramRecord[];
  auditEvent: AdminAuditEvent | null;
}> {
  const { actor, canonicalSlugs, hub } = params;
  if (hub && !(hub in CAREER_HUBS)) {
    throw new ProgramExamStoreError('VALIDATION_ERROR', `Invalid Career Hub filter "${hub}".`);
  }

  let candidates = [...PROGRAMS];
  if (hub) {
    candidates = candidates.filter((p) => p.hub === hub);
  }
  if (Array.isArray(canonicalSlugs) && canonicalSlugs.length > 0) {
    const requested = new Set(canonicalSlugs.map((s) => s.trim().toLowerCase()).filter(Boolean));
    candidates = candidates.filter((p) => requested.has(p.slug));
  }

  if (candidates.length === 0) {
    return {
      createdCount: 0,
      skippedExistingCount: 0,
      createdPrograms: [],
      auditEvent: null,
    };
  }

  const db = params.db ?? requireProgramExamFirestore();
  const nowIso = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    const existingSnap = await tx.get(db.collection(RECURRING_PROGRAMS_COLLECTION));
    const existingIds = new Set<string>();
    const existingSlugs = new Set<string>();

    for (const doc of existingSnap.docs) {
      existingIds.add(doc.id);
      const data = doc.data() as Partial<AuthoritativeProgramRecord>;
      if (data.slug) existingSlugs.add(data.slug.trim().toLowerCase());
      if (data.canonicalBaselineSlug) {
        existingSlugs.add(data.canonicalBaselineSlug.trim().toLowerCase());
      }
    }

    const createdPrograms: AuthoritativeProgramRecord[] = [];
    let skippedExistingCount = 0;

    for (const canonical of candidates) {
      const targetId = `prog-${canonical.slug}`;
      if (existingIds.has(targetId) || existingSlugs.has(canonical.slug)) {
        skippedExistingCount++;
        continue;
      }
      const record = buildCanonicalAdoptionRecord(
        canonical,
        actor,
        nowIso,
        `Idempotent baseline onboarding for "${canonical.name}".`
      );
      tx.set(db.collection(RECURRING_PROGRAMS_COLLECTION).doc(targetId), record);
      createdPrograms.push(record);
      existingIds.add(targetId);
      existingSlugs.add(canonical.slug);
    }

    if (createdPrograms.length === 0) {
      return {
        createdCount: 0,
        skippedExistingCount,
        createdPrograms: [],
        auditEvent: null as AdminAuditEvent | null,
      };
    }

    const scopeLabel = hub ? CAREER_HUBS[hub].title : 'selected canonical baseline';
    const auditEvent = createAdminAuditEvent({
      actor,
      action: 'program_created',
      targetEntityType: 'program',
      targetEntityId: 'batch-canonical-onboarding',
      targetLabel: `Onboarded ${createdPrograms.length} baseline program(s) (${scopeLabel})`,
      previousState: 'canonical_baseline',
      newState: 'draft',
      reason: `Idempotently created ${createdPrograms.length} draft record(s); preserved ${skippedExistingCount} existing record(s).`,
      timestamp: nowIso,
    });

    tx.set(db.collection(ADMIN_AUDIT_LOGS_COLLECTION).doc(auditEvent.id), auditEvent);

    return {
      createdCount: createdPrograms.length,
      skippedExistingCount,
      createdPrograms,
      auditEvent,
    };
  });
}

export async function adoptCanonicalExamServer(params: {
  actor: AdminActorIdentity;
  canonicalExamName: string;
}): Promise<{ exam: AuthoritativeExamDefinition; auditEvent: AdminAuditEvent }> {
  const targetKey = examKey(params.canonicalExamName);
  const preset = EXAM_PASSPORT_PRESETS.find((e) => examKey(e.exam) === targetKey);
  if (!preset) {
    throw new ProgramExamStoreError(
      'NOT_FOUND',
      `Canonical examination "${params.canonicalExamName}" was not found.`
    );
  }
  const draftInput = canonicalExamToDraftInput(preset);
  return upsertAdminExamDefinitionServer({
    actor: params.actor,
    input: {
      ...draftInput,
      changeReason: `Adopted canonical examination "${preset.exam}" into authoritative Firestore governance.`,
    },
    canPublish: false,
  });
}

function buildCanonicalExamAdoptionRecord(
  preset: ExamPresetMeta,
  actor: AdminActorIdentity,
  nowIso: string,
  summary: string
): AuthoritativeExamDefinition {
  const draft = canonicalExamToDraftInput(preset);
  const stableSlug = draft.slug || normalizeSlug(preset.exam, 'exam');
  const stableId = draft.id || `exam-${stableSlug}`;

  return {
    id: stableId,
    slug: stableSlug,
    officialName: draft.officialName,
    shortTitle: draft.shortTitle,
    aliases: [...draft.aliases],
    conductingBody: draft.conductingBody,
    officialWebsiteUrl: draft.officialWebsiteUrl,
    category: draft.category,
    accent: draft.accent,
    badge: draft.badge || draft.shortTitle,
    subtitle: draft.subtitle,
    papers: [...draft.papers],
    paperPlaceholder: draft.paperPlaceholder || 'Paper or subject code',
    acceptedScores: draft.acceptedScores,
    scorePlaceholder: draft.scorePlaceholder || draft.acceptedScores,
    qualificationYears: [...draft.qualificationYears],
    validityPeriod: draft.validityPeriod,
    validityPlaceholder: draft.validityPlaceholder || draft.validityPeriod,
    disclaimer: draft.disclaimer,
    supportingEvidence: draft.supportingEvidence || '',
    explicitMappings: [],
    lifecycleStatus: 'draft',
    verificationStatus: 'officially_verified',
    verifiedBy: actor.email,
    verifiedAt: nowIso,
    revisionCount: 1,
    revisions: [
      {
        version: 1,
        timestamp: nowIso,
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.role,
        summary,
        newLifecycle: 'draft',
      },
    ],
    canonicalExamKey: draft.canonicalExamKey || examKey(preset.exam),
    createdBy: actor.email,
    updatedBy: actor.email,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Idempotently onboards multiple canonical Exam Passport definitions into Firestore
 * governance as Draft records inside a single transaction, skipping any exam IDs,
 * slugs, or normalized exam keys already managed so admin edits and published states
 * are strictly preserved.
 */
export async function onboardCanonicalExamsBatchServer(params: {
  actor: AdminActorIdentity;
  canonicalExamNames?: string[];
  category?: ExamDefinitionCategory;
  db?: Firestore | null;
}): Promise<{
  createdCount: number;
  skippedExistingCount: number;
  createdExams: AuthoritativeExamDefinition[];
  auditEvent: AdminAuditEvent | null;
}> {
  const { actor, canonicalExamNames, category } = params;
  let candidates = [...EXAM_PASSPORT_PRESETS];

  if (category) {
    candidates = candidates.filter((e) => e.category === category);
  }
  if (Array.isArray(canonicalExamNames) && canonicalExamNames.length > 0) {
    const requested = new Set(canonicalExamNames.map((n) => examKey(n)).filter(Boolean));
    candidates = candidates.filter((e) => requested.has(examKey(e.exam)));
  }

  if (candidates.length === 0) {
    return {
      createdCount: 0,
      skippedExistingCount: 0,
      createdExams: [],
      auditEvent: null,
    };
  }

  const db = params.db ?? requireProgramExamFirestore();
  const nowIso = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    const existingSnap = await tx.get(db.collection(EXAM_DEFINITIONS_COLLECTION));
    const existingIds = new Set<string>();
    const existingSlugs = new Set<string>();
    const existingKeys = new Set<string>();

    for (const doc of existingSnap.docs) {
      existingIds.add(doc.id);
      const data = doc.data() as Partial<AuthoritativeExamDefinition>;
      if (data.slug) existingSlugs.add(data.slug.trim().toLowerCase());
      if (data.canonicalExamKey) existingKeys.add(examKey(data.canonicalExamKey));
      if (data.officialName) existingKeys.add(examKey(data.officialName));
    }

    const createdExams: AuthoritativeExamDefinition[] = [];
    let skippedExistingCount = 0;

    for (const preset of candidates) {
      const slug = normalizeSlug(preset.exam, 'exam');
      const targetId = `exam-${slug}`;
      const normalizedKey = examKey(preset.exam);

      if (
        existingIds.has(targetId) ||
        existingSlugs.has(slug) ||
        existingKeys.has(normalizedKey)
      ) {
        skippedExistingCount++;
        continue;
      }

      const record = buildCanonicalExamAdoptionRecord(
        preset,
        actor,
        nowIso,
        `Idempotent baseline onboarding for "${preset.exam}".`
      );
      tx.set(db.collection(EXAM_DEFINITIONS_COLLECTION).doc(targetId), record);
      createdExams.push(record);
      existingIds.add(targetId);
      existingSlugs.add(slug);
      existingKeys.add(normalizedKey);
    }

    if (createdExams.length === 0) {
      return {
        createdCount: 0,
        skippedExistingCount,
        createdExams: [],
        auditEvent: null as AdminAuditEvent | null,
      };
    }

    const auditEvent = createAdminAuditEvent({
      actor,
      action: 'exam_created',
      targetEntityType: 'exam',
      targetEntityId: 'batch-canonical-exam-onboarding',
      targetLabel: `Onboarded ${createdExams.length} canonical exam definition(s)`,
      previousState: 'canonical_baseline',
      newState: 'draft',
      reason: `Idempotently created ${createdExams.length} draft exam definition(s); preserved ${skippedExistingCount} existing record(s).`,
      timestamp: nowIso,
    });

    tx.set(db.collection(ADMIN_AUDIT_LOGS_COLLECTION).doc(auditEvent.id), auditEvent);

    return {
      createdCount: createdExams.length,
      skippedExistingCount,
      createdExams,
      auditEvent,
    };
  });
}

// =============================================================================
// Public Read Helpers (Merged with Canonical Baselines, Zero Draft Leakage)
// =============================================================================

export async function loadPublishedProgramsDirectoryServer(): Promise<
  PublicRecurringProgram[]
> {
  const baselineBySlug = new Map<string, PublicRecurringProgram>();
  for (const item of PROGRAMS) {
    baselineBySlug.set(item.slug, { ...item });
  }

  try {
    const db = requireProgramExamFirestore();
    const snap = await db
      .collection(RECURRING_PROGRAMS_COLLECTION)
      .where('lifecycleStatus', '==', 'published')
      .limit(300)
      .get();

    for (const doc of snap.docs) {
      const rec = {
        ...(doc.data() as AuthoritativeProgramRecord),
        id: doc.id,
      };
      if (!isVerifiedForPublication(rec.verificationStatus)) continue;
      const pub = toPublicRecurringProgram(rec);
      const baseline = baselineBySlug.get(pub.slug);
      if (pub.slug === 'jncasr-srfp' && baseline) {
        const migrate = (url:string) => url.replace(/\/$/,'') === 'https://www.jncasr.ac.in/academic/fellowships-and-scholarships/summer-research-fellowships-programme' ? baseline.url : url;
        baselineBySlug.set(pub.slug, {...pub, url:migrate(pub.url),
          resources:pub.resources.map(r=>({...r,url:migrate(r.url)})),
          explicitCycles:pub.explicitCycles?.map(c=>({...c,applicationUrl:migrate(c.applicationUrl)}))});
      } else baselineBySlug.set(pub.slug, pub);
    }
  } catch {
    // Graceful fallback to canonical directory baseline when Firestore is unavailable
  }

  return Array.from(baselineBySlug.values());
}

export async function loadPublishedProgramBySlugServer(
  slug: string
): Promise<PublicRecurringProgram | null> {
  const normalized = slug.trim().toLowerCase();
  if (!normalized) return null;
  const all = await loadPublishedProgramsDirectoryServer();
  return all.find((p) => p.slug === normalized) || null;
}

export async function loadPublishedExamDefinitionsServer(): Promise<
  PublicExamDefinition[]
> {
  const mergedByKey = new Map<string, PublicExamDefinition>();

  // Seed with canonical Exam Passport presets (strictly factual, no invented cycles)
  for (const preset of EXAM_PASSPORT_PRESETS) {
    const draft = canonicalExamToDraftInput(preset);
    const key = examKey(preset.exam);
    mergedByKey.set(key, {
      id: draft.id || `exam-${draft.slug}`,
      slug: draft.slug || normalizeSlug(preset.exam, 'exam'),
      officialName: preset.exam,
      shortTitle: preset.shortTitle,
      aliases: draft.aliases,
      conductingBody: draft.conductingBody,
      officialWebsiteUrl: draft.officialWebsiteUrl,
      category: preset.category,
      accent: preset.accent,
      badge: preset.badge,
      subtitle: preset.subtitle,
      papers: [],
      paperPlaceholder: preset.paperPlaceholder,
      acceptedScores: preset.scorePlaceholder,
      scorePlaceholder: preset.scorePlaceholder,
      qualificationYears: [],
      validityPeriod: preset.validityPlaceholder,
      validityPlaceholder: preset.validityPlaceholder,
      disclaimer: preset.disclaimer,
      explicitMappings: [],
    });
  }

  try {
    const db = requireProgramExamFirestore();
    const snap = await db
      .collection(EXAM_DEFINITIONS_COLLECTION)
      .where('lifecycleStatus', '==', 'published')
      .limit(200)
      .get();

    for (const doc of snap.docs) {
      const rec = {
        ...(doc.data() as AuthoritativeExamDefinition),
        id: doc.id,
      };
      if (!isVerifiedForPublication(rec.verificationStatus)) continue;
      const pub = toPublicExamDefinition(rec);
      mergedByKey.set(examKey(pub.officialName), pub);
    }
  } catch {
    // Graceful fallback to canonical presets when Firestore is unavailable
  }

  return Array.from(mergedByKey.values());
}

export function getCanonicalProgramsBaseline(): readonly RecurringProgram[] {
  return PROGRAMS;
}
