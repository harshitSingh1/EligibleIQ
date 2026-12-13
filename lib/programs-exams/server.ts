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

import { getFirebaseAdminFirestore } from '@/lib/backend/firebase-admin';
import {
  createAdminAuditEvent,
  type AdminActorIdentity,
  type AdminAuditActionType,
  type AdminAuditEvent,
} from '@/lib/admin/admin-engine';
import { PROGRAMS, type RecurringProgram } from '@/lib/discovery/program-directory';
import { EXAM_PASSPORT_PRESETS, examKey } from '@/lib/passport/exam-passport';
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

export async function adoptCanonicalProgramServer(params: {
  actor: AdminActorIdentity;
  canonicalSlug: string;
}): Promise<{ program: AuthoritativeProgramRecord; auditEvent: AdminAuditEvent }> {
  const canonical = PROGRAMS.find((p) => p.slug === params.canonicalSlug);
  if (!canonical) {
    throw new ProgramExamStoreError(
      'NOT_FOUND',
      `Canonical program "${params.canonicalSlug}" was not found.`
    );
  }
  const draftInput = canonicalProgramToDraftInput(canonical);
  return upsertAdminProgramServer({
    actor: params.actor,
    input: {
      ...draftInput,
      changeReason: `Adopted canonical program "${canonical.name}" into authoritative Firestore governance.`,
    },
    canPublish: false,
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
      .limit(200)
      .get();

    for (const doc of snap.docs) {
      const rec = {
        ...(doc.data() as AuthoritativeProgramRecord),
        id: doc.id,
      };
      if (!isVerifiedForPublication(rec.verificationStatus)) continue;
      const pub = toPublicRecurringProgram(rec);
      baselineBySlug.set(pub.slug, pub);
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
