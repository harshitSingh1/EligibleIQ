/**
 * MaukaLoop — Strongly Typed PostgreSQL Domain Repositories (Prompt 19)
 *
 * All repository operations execute inside transaction-scoped RLS contexts (`executeWithRLSContext`)
 * with explicit column selection and server-side pagination (never unbounded SELECT *).
 */

import { PGlite } from '@electric-sql/pglite';
import { executeWithRLSContext } from '../supabase-server';
import {
  ApplicationRow,
  OpportunityRow,
  OrganizationRow,
  ProfileRow,
  RLSExecutionContext,
  StudentEligibilityEvaluationRow,
  StudentNotificationRow,
} from '../types/database-types';

export interface PaginatedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
}

export class ProfilesRepository {
  constructor(private readonly db: PGlite) {}

  async getByUid(
    ctx: RLSExecutionContext,
    firebaseUid: string
  ): Promise<ProfileRow | null> {
    return executeWithRLSContext(this.db, ctx, async (q) => {
      const res = await q<ProfileRow>(
        `SELECT
          firebase_uid, email, email_verified, display_name, primary_role,
          account_status, education_level, academic_stream, graduation_year,
          institution_name, citizenship, state_region, city,
          onboarding_completed, profile_completeness,
          firestore_whitelisted_doc, extended_passport_json,
          last_seen_at::text, created_at::text, updated_at::text
         FROM public.profiles
         WHERE firebase_uid = $1
         LIMIT 1`,
        [firebaseUid]
      );
      return res.rows[0] ?? null;
    });
  }

  async upsertSelfProfile(
    ctx: RLSExecutionContext,
    input: {
      firebaseUid: string;
      email: string;
      displayName: string;
      primaryRole?: 'student' | 'organizer';
      educationLevel?: ProfileRow['education_level'];
      academicStream?: string;
      graduationYear?: number | null;
      institutionName?: string | null;
      profileCompleteness?: number;
      firestoreWhitelistedDoc?: Record<string, unknown>;
    }
  ): Promise<ProfileRow> {
    return executeWithRLSContext(this.db, ctx, async (q) => {
      const res = await q<ProfileRow>(
        `INSERT INTO public.profiles (
          firebase_uid, email, display_name, primary_role,
          education_level, academic_stream, graduation_year,
          institution_name, profile_completeness, firestore_whitelisted_doc
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
        ON CONFLICT (firebase_uid) DO UPDATE SET
          display_name = EXCLUDED.display_name,
          education_level = EXCLUDED.education_level,
          academic_stream = EXCLUDED.academic_stream,
          graduation_year = EXCLUDED.graduation_year,
          institution_name = EXCLUDED.institution_name,
          profile_completeness = EXCLUDED.profile_completeness,
          firestore_whitelisted_doc = EXCLUDED.firestore_whitelisted_doc,
          updated_at = NOW()
        RETURNING
          firebase_uid, email, email_verified, display_name, primary_role,
          account_status, education_level, academic_stream, graduation_year,
          institution_name, citizenship, state_region, city,
          onboarding_completed, profile_completeness,
          firestore_whitelisted_doc, extended_passport_json,
          last_seen_at::text, created_at::text, updated_at::text`,
        [
          input.firebaseUid,
          input.email,
          input.displayName,
          input.primaryRole ?? 'student',
          input.educationLevel ?? 'Undergraduate',
          input.academicStream ?? 'All Streams',
          input.graduationYear ?? null,
          input.institutionName ?? null,
          input.profileCompleteness ?? 75,
          JSON.stringify(input.firestoreWhitelistedDoc ?? {}),
        ]
      );
      if (!res.rows[0]) {
        throw new Error('RLS policy rejected profile upsert');
      }
      return res.rows[0];
    });
  }
}

export class OpportunitiesRepository {
  constructor(private readonly db: PGlite) {}

  async listVisibleOpportunities(
    ctx: RLSExecutionContext,
    params?: {
      categorySlug?: string;
      page?: number;
      pageSize?: number;
    }
  ): Promise<PaginatedResult<OpportunityRow>> {
    const page = Math.max(1, params?.page ?? 1);
    const pageSize = Math.min(50, Math.max(1, params?.pageSize ?? 20));
    const offset = (page - 1) * pageSize;

    return executeWithRLSContext(this.db, ctx, async (q) => {
      const filterClause = params?.categorySlug
        ? `WHERE category_slug = $1`
        : ``;
      const filterArgs = params?.categorySlug ? [params.categorySlug] : [];

      const countRes = await q<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM public.opportunities ${filterClause}`,
        filterArgs
      );
      const totalCount = countRes.rows[0]?.cnt ?? 0;

      const listArgs = params?.categorySlug
        ? [params.categorySlug, pageSize, offset]
        : [pageSize, offset];
      const limitClause = params?.categorySlug
        ? `LIMIT $2 OFFSET $3`
        : `LIMIT $1 OFFSET $2`;

      const res = await q<OpportunityRow>(
        `SELECT
          id, slug, title, provider_name, organization_id, category_slug,
          source_id, summary, description, application_url, source_url,
          location_mode, location_label, funding_type, compensation_label,
          is_fully_funded, effort_level, status, verification_state,
          is_verified, deadline_at::text, deadline_state, published_at::text,
          approved_by_uid, last_verified_at::text, verified_by_uid,
          cycle_year, created_by_uid, created_at::text, updated_at::text
         FROM public.opportunities
         ${filterClause}
         ORDER BY deadline_at ASC NULLS LAST, created_at DESC
         ${limitClause}`,
        listArgs
      );

      return {
        items: res.rows,
        page,
        pageSize,
        totalCount,
      };
    });
  }
}

export class ApplicationsRepository {
  constructor(private readonly db: PGlite) {}

  async listStudentApplications(
    ctx: RLSExecutionContext,
    params?: { page?: number; pageSize?: number }
  ): Promise<PaginatedResult<ApplicationRow>> {
    const page = Math.max(1, params?.page ?? 1);
    const pageSize = Math.min(50, Math.max(1, params?.pageSize ?? 20));
    const offset = (page - 1) * pageSize;

    return executeWithRLSContext(this.db, ctx, async (q) => {
      const countRes = await q<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM public.applications`
      );
      const res = await q<ApplicationRow>(
        `SELECT
          id, student_uid, opportunity_id, stage, priority,
          progress_percent, checklist_state, readiness_score,
          target_deadline_at::text, submitted_at::text,
          outcome_recorded_at::text, is_archived,
          created_at::text, updated_at::text
         FROM public.applications
         ORDER BY updated_at DESC
         LIMIT $1 OFFSET $2`,
        [pageSize, offset]
      );
      return {
        items: res.rows,
        page,
        pageSize,
        totalCount: countRes.rows[0]?.cnt ?? 0,
      };
    });
  }
}

export class OrganizationsRepository {
  constructor(private readonly db: PGlite) {}

  async getById(
    ctx: RLSExecutionContext,
    organizationId: string
  ): Promise<OrganizationRow | null> {
    return executeWithRLSContext(this.db, ctx, async (q) => {
      const projection =
        ctx.role === 'service_role'
          ? `id, slug, name, legal_name, org_type, website_url,
             official_email_domain, contact_email, description,
             verification_status, verified_at::text, verified_by_uid,
             status, created_by_uid, created_at::text, updated_at::text`
          : `id, slug, name, NULL::text AS legal_name, org_type, website_url,
             official_email_domain, ''::text AS contact_email, description,
             verification_status, verified_at::text, NULL::text AS verified_by_uid,
             status, NULL::text AS created_by_uid, created_at::text, updated_at::text`;

      const res = await q<OrganizationRow>(
        `SELECT
          ${projection}
         FROM public.organizations
         WHERE id = $1
         LIMIT 1`,
        [organizationId]
      );
      return res.rows[0] ?? null;
    });
  }
}

export class StudentEligibilityEvaluationsRepository {
  constructor(private readonly db: PGlite) {}

  async getByStudentAndOpportunity(
    ctx: RLSExecutionContext,
    studentUid: string,
    opportunityId: string
  ): Promise<StudentEligibilityEvaluationRow | null> {
    return executeWithRLSContext(this.db, ctx, async (q) => {
      const res = await q<StudentEligibilityEvaluationRow>(
        `SELECT
          id, student_uid, opportunity_id, outcome,
          relevance_score, relevance_band, group_bucket,
          requirement_evaluations_json, matching_reasons_json,
          mismatch_reasons_json, missing_information_json,
          profile_version_hash, opportunity_version_hash,
          evaluated_at::text
         FROM public.student_eligibility_evaluations
         WHERE student_uid = $1 AND opportunity_id = $2
         LIMIT 1`,
        [studentUid, opportunityId]
      );
      return res.rows[0] ?? null;
    });
  }

  async upsertEvaluation(
    ctx: RLSExecutionContext,
    input: {
      id: string;
      studentUid: string;
      opportunityId: string;
      outcome: StudentEligibilityEvaluationRow['outcome'];
      relevanceScore: number;
      relevanceBand: StudentEligibilityEvaluationRow['relevance_band'];
      groupBucket: StudentEligibilityEvaluationRow['group_bucket'];
      requirementEvaluations: unknown[];
      matchingReasons: string[];
      mismatchReasons: string[];
      missingInformation: unknown[];
      profileVersionHash: string;
      opportunityVersionHash: string;
    }
  ): Promise<StudentEligibilityEvaluationRow> {
    return executeWithRLSContext(this.db, ctx, async (q) => {
      const res = await q<StudentEligibilityEvaluationRow>(
        `INSERT INTO public.student_eligibility_evaluations (
          id, student_uid, opportunity_id, outcome,
          relevance_score, relevance_band, group_bucket,
          requirement_evaluations_json, matching_reasons_json,
          mismatch_reasons_json, missing_information_json,
          profile_version_hash, opportunity_version_hash
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11::jsonb, $12, $13)
        ON CONFLICT (student_uid, opportunity_id) DO UPDATE SET
          outcome = EXCLUDED.outcome,
          relevance_score = EXCLUDED.relevance_score,
          relevance_band = EXCLUDED.relevance_band,
          group_bucket = EXCLUDED.group_bucket,
          requirement_evaluations_json = EXCLUDED.requirement_evaluations_json,
          matching_reasons_json = EXCLUDED.matching_reasons_json,
          mismatch_reasons_json = EXCLUDED.mismatch_reasons_json,
          missing_information_json = EXCLUDED.missing_information_json,
          profile_version_hash = EXCLUDED.profile_version_hash,
          opportunity_version_hash = EXCLUDED.opportunity_version_hash,
          evaluated_at = NOW()
        RETURNING
          id, student_uid, opportunity_id, outcome,
          relevance_score, relevance_band, group_bucket,
          requirement_evaluations_json, matching_reasons_json,
          mismatch_reasons_json, missing_information_json,
          profile_version_hash, opportunity_version_hash,
          evaluated_at::text`,
        [
          input.id,
          input.studentUid,
          input.opportunityId,
          input.outcome,
          input.relevanceScore,
          input.relevanceBand,
          input.groupBucket,
          JSON.stringify(input.requirementEvaluations),
          JSON.stringify(input.matchingReasons),
          JSON.stringify(input.mismatchReasons),
          JSON.stringify(input.missingInformation),
          input.profileVersionHash,
          input.opportunityVersionHash,
        ]
      );
      if (!res.rows[0]) {
        throw new Error('RLS policy rejected student eligibility evaluation upsert');
      }
      return res.rows[0];
    });
  }
}

export class StudentNotificationsRepository {
  constructor(private readonly db: PGlite) {}

  async listByStudent(
    ctx: RLSExecutionContext,
    studentUid: string,
    includeDismissed = false
  ): Promise<StudentNotificationRow[]> {
    return executeWithRLSContext(this.db, ctx, async (q) => {
      const dismissFilter = includeDismissed ? '' : 'AND is_dismissed = FALSE';
      const res = await q<StudentNotificationRow>(
        `SELECT
          id, student_uid, opportunity_id, idempotency_key,
          priority, category_tab, title, message, why_alerted,
          next_action_label, deep_link_tab, deep_link_opportunity_id,
          is_read, read_at::text, is_dismissed, dismissed_at::text,
          created_at::text, updated_at::text
         FROM public.student_notifications
         WHERE student_uid = $1 ${dismissFilter}
         ORDER BY is_read ASC, created_at DESC`,
        [studentUid]
      );
      return res.rows;
    });
  }

  async upsertNotification(
    ctx: RLSExecutionContext,
    input: {
      id: string;
      studentUid: string;
      opportunityId?: string | null;
      idempotencyKey: string;
      priority: StudentNotificationRow['priority'];
      categoryTab: StudentNotificationRow['category_tab'];
      title: string;
      message: string;
      whyAlerted: string;
      nextActionLabel?: string;
      deepLinkTab?: StudentNotificationRow['deep_link_tab'];
      deepLinkOpportunityId?: string | null;
      isRead?: boolean;
      isDismissed?: boolean;
    }
  ): Promise<StudentNotificationRow> {
    return executeWithRLSContext(this.db, ctx, async (q) => {
      const res = await q<StudentNotificationRow>(
        `INSERT INTO public.student_notifications (
          id, student_uid, opportunity_id, idempotency_key,
          priority, category_tab, title, message, why_alerted,
          next_action_label, deep_link_tab, deep_link_opportunity_id,
          is_read, is_dismissed
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
        ON CONFLICT (idempotency_key) DO UPDATE SET
          priority = EXCLUDED.priority,
          title = EXCLUDED.title,
          message = EXCLUDED.message,
          why_alerted = EXCLUDED.why_alerted,
          is_read = EXCLUDED.is_read,
          is_dismissed = EXCLUDED.is_dismissed,
          updated_at = NOW()
        RETURNING
          id, student_uid, opportunity_id, idempotency_key,
          priority, category_tab, title, message, why_alerted,
          next_action_label, deep_link_tab, deep_link_opportunity_id,
          is_read, read_at::text, is_dismissed, dismissed_at::text,
          created_at::text, updated_at::text`,
        [
          input.id,
          input.studentUid,
          input.opportunityId ?? null,
          input.idempotencyKey,
          input.priority,
          input.categoryTab,
          input.title,
          input.message,
          input.whyAlerted,
          input.nextActionLabel ?? 'View details',
          input.deepLinkTab ?? 'discover',
          input.deepLinkOpportunityId ?? null,
          Boolean(input.isRead),
          Boolean(input.isDismissed),
        ]
      );
      if (!res.rows[0]) {
        throw new Error('RLS policy rejected student notification upsert');
      }
      return res.rows[0];
    });
  }

  async markReadState(
    ctx: RLSExecutionContext,
    notificationId: string,
    isRead: boolean
  ): Promise<StudentNotificationRow | null> {
    return executeWithRLSContext(this.db, ctx, async (q) => {
      const res = await q<StudentNotificationRow>(
        `UPDATE public.student_notifications
         SET is_read = $2,
             read_at = CASE WHEN $2 THEN NOW() ELSE NULL END,
             updated_at = NOW()
         WHERE id = $1
         RETURNING
          id, student_uid, opportunity_id, idempotency_key,
          priority, category_tab, title, message, why_alerted,
          next_action_label, deep_link_tab, deep_link_opportunity_id,
          is_read, read_at::text, is_dismissed, dismissed_at::text,
          created_at::text, updated_at::text`,
        [notificationId, isRead]
      );
      return res.rows[0] ?? null;
    });
  }
}


