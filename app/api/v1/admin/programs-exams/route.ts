import { NextRequest } from 'next/server';
import { verifyRequestAuthToken } from '@/lib/backend/auth/request-auth';
import {
  generateRequestId,
  invalidateAllPublicCaches,
  jsonError,
  jsonSuccess,
  parseBoundedJsonBody,
  requireServerAdminPermission,
  type VerifiedServerIdentity,
} from '@/lib/backend';
import { hasAdminPermission, type AdminActorIdentity } from '@/lib/admin/admin-engine';
import { loadAdminOpportunityCatalogue } from '@/lib/catalogue/server';
import { type CareerHubId } from '@/lib/discovery/career-hubs';
import {
  PROGRAMS,
  getProgramCondition,
  getProgramOutcomeClassification,
} from '@/lib/discovery/program-directory';
import { EXAM_PASSPORT_PRESETS } from '@/lib/passport/exam-passport';
import {
  ProgramExamStoreError,
  adoptCanonicalExamServer,
  adoptCanonicalProgramServer,
  listAdminExamsServer,
  listAdminProgramsServer,
  listProgramExamAuditLogsServer,
  onboardCanonicalExamsBatchServer,
  onboardCanonicalProgramsBatchServer,
  transitionAdminExamLifecycleServer,
  transitionAdminProgramLifecycleServer,
  upsertAdminExamDefinitionServer,
  upsertAdminProgramServer,
} from '@/lib/programs-exams/server';
import type {
  ExamDefinitionCategory,
  ExamDefinitionUpsertInput,
  ProgramExamLifecycleStatus,
  ProgramUpsertInput,
} from '@/lib/programs-exams/types';

export const dynamic = 'force-dynamic';

function buildActor(identity: VerifiedServerIdentity): AdminActorIdentity {
  return {
    uid: identity.uid,
    email: identity.email || '',
    displayName: identity.displayName || identity.email || 'Admin',
    emailVerified: Boolean(identity.emailVerified),
    role: identity.adminRole,
  };
}

export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_pe');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));
  const perm = requireServerAdminPermission(authResult, 'view_admin_dashboard');
  if (!perm.allowed) {
    return jsonError(perm.errorCode, perm.message, { requestId });
  }

  try {
    const [programs, exams, auditLogs, opportunities] = await Promise.all([
      listAdminProgramsServer(200),
      listAdminExamsServer(200),
      listProgramExamAuditLogsServer(80),
      hasAdminPermission(perm.identity.adminRole, 'view_opportunities_cms')
        ? loadAdminOpportunityCatalogue(perm.identity).then((result) => result.opportunities)
        : Promise.resolve([]),
    ]);

    const publishedOpportunities = opportunities
      .filter((o) => !o.isDemoData && o.status === 'published' && o.verificationStatus === 'officially_verified')
      .map((o) => ({
        id: o.id,
        slug: o.slug || o.id,
        title: o.title,
        organization: o.organization,
        category: o.category,
        deadline: o.deadline,
        requiredExam: o.requiredExam || '',
      }));

    return jsonSuccess(
      {
        programs,
        exams,
        auditLogs,
        publishedOpportunities,
        canonicalPrograms: PROGRAMS.map((p) => ({
          slug: p.slug,
          name: p.name,
          organization: p.organization,
          hub: p.hub,
          categoryLabel: p.categoryLabel,
          outcomeClassification: getProgramOutcomeClassification(p),
          programCondition: getProgramCondition(p),
          geography: p.geography || 'India',
        })),
        canonicalExams: EXAM_PASSPORT_PRESETS.map((e) => ({
          exam: e.exam,
          shortTitle: e.shortTitle,
          category: e.category,
          badge: e.badge,
        })),
      },
      { requestId }
    );
  } catch (err) {
    if (err instanceof ProgramExamStoreError && err.code === 'EXTERNAL_PROVIDER_UNCONFIGURED') {
      return jsonError('EXTERNAL_PROVIDER_UNCONFIGURED', err.message, { requestId });
    }
    return jsonError(
      'INTERNAL_SERVER_ERROR',
      err instanceof Error
        ? err.message
        : 'Unable to load authoritative programs and examinations from Firestore.',
      { requestId }
    );
  }
}

export async function POST(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('adm_pe_w');
  const authResult = await verifyRequestAuthToken(req.headers.get('authorization'));
  const basePerm = requireServerAdminPermission(authResult, 'view_admin_dashboard');
  if (!basePerm.allowed) {
    return jsonError(basePerm.errorCode, basePerm.message, { requestId });
  }

  const parsed = await parseBoundedJsonBody<Record<string, unknown>>(req, 128 * 1024);
  if (!parsed.ok) {
    return jsonError(parsed.code, parsed.message, { requestId });
  }

  const body = parsed.data;
  const action = typeof body.action === 'string' ? body.action.trim() : '';
  const actor = buildActor(basePerm.identity);

  const canEdit =
    hasAdminPermission(actor.role, 'manage_taxonomy') ||
    hasAdminPermission(actor.role, 'edit_opportunity');
  const canPublish = hasAdminPermission(actor.role, 'publish_opportunity');
  const canArchive = hasAdminPermission(actor.role, 'archive_expire_opportunity');

  try {
    if (action === 'upsert_program') {
      if (!canEdit) {
        return jsonError(
          'FORBIDDEN',
          'Your admin role does not have permission to create or edit recurring programs.',
          { requestId }
        );
      }
      const input = body.program as ProgramUpsertInput | undefined;
      if (!input || typeof input !== 'object') {
        return jsonError('VALIDATION_ERROR', 'Missing program payload.', { requestId });
      }
      const result = await upsertAdminProgramServer({
        actor,
        input,
        canPublish,
      });
      if (result.program.lifecycleStatus === 'published') {
        invalidateAllPublicCaches();
      }
      return jsonSuccess(result, { requestId });
    }

    if (action === 'transition_program_lifecycle') {
      const programId = typeof body.programId === 'string' ? body.programId.trim() : '';
      const targetLifecycle =
        typeof body.targetLifecycle === 'string'
          ? (body.targetLifecycle.trim() as ProgramExamLifecycleStatus)
          : ('' as ProgramExamLifecycleStatus);
      const reason = typeof body.reason === 'string' ? body.reason : undefined;

      if (!programId || !['draft', 'pending_review', 'published', 'archived'].includes(targetLifecycle)) {
        return jsonError('VALIDATION_ERROR', 'Provide a valid programId and targetLifecycle.', {
          requestId,
        });
      }
      if (targetLifecycle === 'published' && !canPublish) {
        return jsonError(
          'FORBIDDEN',
          'Only Admin or Super Admin roles can publish programs to the public directory.',
          { requestId }
        );
      }
      if (targetLifecycle === 'archived' && !canArchive) {
        return jsonError(
          'FORBIDDEN',
          'Only Admin or Super Admin roles can archive programs.',
          { requestId }
        );
      }
      if ((targetLifecycle === 'draft' || targetLifecycle === 'pending_review') && !canEdit) {
        return jsonError(
          'FORBIDDEN',
          'Your role does not have permission to update program lifecycle state.',
          { requestId }
        );
      }

      const result = await transitionAdminProgramLifecycleServer({
        actor,
        programId,
        targetLifecycle,
        reason,
      });
      invalidateAllPublicCaches();
      return jsonSuccess(result, { requestId });
    }

    if (action === 'upsert_exam') {
      if (!canEdit) {
        return jsonError(
          'FORBIDDEN',
          'Your admin role does not have permission to create or edit examination definitions.',
          { requestId }
        );
      }
      const input = body.exam as ExamDefinitionUpsertInput | undefined;
      if (!input || typeof input !== 'object') {
        return jsonError('VALIDATION_ERROR', 'Missing examination payload.', { requestId });
      }
      const result = await upsertAdminExamDefinitionServer({
        actor,
        input,
        canPublish,
      });
      if (result.exam.lifecycleStatus === 'published') {
        invalidateAllPublicCaches();
      }
      return jsonSuccess(result, { requestId });
    }

    if (action === 'transition_exam_lifecycle') {
      const examId = typeof body.examId === 'string' ? body.examId.trim() : '';
      const targetLifecycle =
        typeof body.targetLifecycle === 'string'
          ? (body.targetLifecycle.trim() as ProgramExamLifecycleStatus)
          : ('' as ProgramExamLifecycleStatus);
      const reason = typeof body.reason === 'string' ? body.reason : undefined;

      if (!examId || !['draft', 'pending_review', 'published', 'archived'].includes(targetLifecycle)) {
        return jsonError('VALIDATION_ERROR', 'Provide a valid examId and targetLifecycle.', {
          requestId,
        });
      }
      if (targetLifecycle === 'published' && !canPublish) {
        return jsonError(
          'FORBIDDEN',
          'Only Admin or Super Admin roles can publish examination definitions.',
          { requestId }
        );
      }
      if (targetLifecycle === 'archived' && !canArchive) {
        return jsonError(
          'FORBIDDEN',
          'Only Admin or Super Admin roles can archive examination definitions.',
          { requestId }
        );
      }
      if ((targetLifecycle === 'draft' || targetLifecycle === 'pending_review') && !canEdit) {
        return jsonError(
          'FORBIDDEN',
          'Your role does not have permission to update examination lifecycle state.',
          { requestId }
        );
      }

      const result = await transitionAdminExamLifecycleServer({
        actor,
        examId,
        targetLifecycle,
        reason,
      });
      invalidateAllPublicCaches();
      return jsonSuccess(result, { requestId });
    }

    if (action === 'adopt_canonical_program') {
      if (!canEdit) {
        return jsonError('FORBIDDEN', 'Permission required to adopt canonical programs.', {
          requestId,
        });
      }
      const canonicalSlug =
        typeof body.canonicalSlug === 'string' ? body.canonicalSlug.trim() : '';
      if (!canonicalSlug) {
        return jsonError('VALIDATION_ERROR', 'Provide a canonicalSlug.', { requestId });
      }
      const result = await adoptCanonicalProgramServer({ actor, canonicalSlug });
      return jsonSuccess(result, { requestId });
    }

    if (action === 'onboard_canonical_programs') {
      if (!canEdit) {
        return jsonError('FORBIDDEN', 'Permission required to onboard canonical programs.', {
          requestId,
        });
      }
      const canonicalSlugs = Array.isArray(body.canonicalSlugs)
        ? body.canonicalSlugs.filter((s): s is string => typeof s === 'string')
        : undefined;
      const hub =
        typeof body.hub === 'string' && body.hub !== 'all'
          ? (body.hub.trim() as CareerHubId)
          : undefined;
      const result = await onboardCanonicalProgramsBatchServer({
        actor,
        canonicalSlugs,
        hub,
      });
      return jsonSuccess(result, { requestId });
    }

    if (action === 'adopt_canonical_exam') {
      if (!canEdit) {
        return jsonError('FORBIDDEN', 'Permission required to adopt canonical examinations.', {
          requestId,
        });
      }
      const canonicalExamName =
        typeof body.canonicalExamName === 'string' ? body.canonicalExamName.trim() : '';
      if (!canonicalExamName) {
        return jsonError('VALIDATION_ERROR', 'Provide a canonicalExamName.', { requestId });
      }
      const result = await adoptCanonicalExamServer({ actor, canonicalExamName });
      return jsonSuccess(result, { requestId });
    }

    if (action === 'onboard_canonical_exams') {
      if (!canEdit) {
        return jsonError('FORBIDDEN', 'Permission required to onboard canonical examinations.', {
          requestId,
        });
      }
      const canonicalExamNames = Array.isArray(body.canonicalExamNames)
        ? body.canonicalExamNames.filter((s): s is string => typeof s === 'string')
        : undefined;
      const category =
        typeof body.category === 'string' && body.category !== 'all'
          ? (body.category.trim() as ExamDefinitionCategory)
          : undefined;
      const result = await onboardCanonicalExamsBatchServer({
        actor,
        canonicalExamNames,
        category,
      });
      return jsonSuccess(result, { requestId });
    }

    return jsonError('VALIDATION_ERROR', `Unsupported action "${action}".`, { requestId });
  } catch (err) {
    if (err instanceof ProgramExamStoreError) {
      if (err.code === 'EXTERNAL_PROVIDER_UNCONFIGURED') {
        return jsonError('EXTERNAL_PROVIDER_UNCONFIGURED', err.message, { requestId });
      }
      return jsonError(
        err.code === 'FORBIDDEN'
          ? 'FORBIDDEN'
          : err.code === 'NOT_FOUND'
            ? 'NOT_FOUND'
            : err.code === 'CONFLICT'
              ? 'CONFLICT'
              : 'VALIDATION_ERROR',
        err.message,
        { requestId, details: err.fieldErrors }
      );
    }
    return jsonError(
      'INTERNAL_SERVER_ERROR',
      err instanceof Error ? err.message : 'Unable to save program or examination changes.',
      { requestId }
    );
  }
}
