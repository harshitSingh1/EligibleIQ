-- =============================================================================
-- Migration: 0024_ownership_and_tenant_security.sql
-- Checkpoint: 01B.05C.02B — Student Data Ownership, Organization Tenant Isolation
--                           & Unsafe DELETE Policy Remediation
--
-- Remediates confirmed repository findings from docs/ELIGIBLEIQ_SUPABASE_SECURITY_AUDIT.md:
--   - SB-CRIT-04: Replaces unsafe FOR ALL policies (where broader USING predicates
--                 implicitly granted DELETE/UPDATE to public readers, support_readonly,
--                 org viewer, or verification_reviewer) with explicit operation-specific
--                 SELECT, INSERT, UPDATE, and DELETE policies across 16 tables.
--   - SB-CRIT-03 (remaining invitation scope): Replaces org_invitations_policy FOR ALL
--                 with operation-specific policies, revokes token_hash SELECT from
--                 PUBLIC/anon/authenticated, enforces verified active identity &
--                 non-expired pending invitation checks, prevents role/tenant tampering,
--                 and keeps invitation acceptance/membership provisioning server-owned.
--   - SB-HIGH-01: Hardens organization_memberships against org_admin privilege escalation
--                 to owner, self-mutation, cross-tenant reassignment, and last-owner
--                 removal/demotion via operation-specific policies and a BEFORE trigger.
--   - SB-MED-05: Enforces is_active_student_account() and ownership/parent-child
--                immutability across student-owned tables (0002, 0005, 0015, 0016, 0018).
--   - SB-MED-02 (org & student RBAC helpers): Hardens is_active_org_member and
--                is_active_student_account with search_path = pg_catalog, public,
--                active parent organization/profile checks, and PUBLIC EXECUTE revocation.
--   - SB-MED-03 (partial) & SB-LOW-03: Adds tenant-isolated policies on
--                organization_subscriptions, grants admin write privileges on
--                opportunity_categories, unifies organization_id / owner_organization_id
--                tenant checks on opportunity_sources, and locks immutable ownership,
--                tenant, and moderation/approval attribution fields via triggers and
--                revoke of destructive client DELETE privileges on protected records.
--
-- Non-destructive & forward-only: modifies zero historical migrations (0001-0023)
-- and deletes zero existing records. Firestore remains the authoritative runtime store.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Harden Active Student & Organization Membership RBAC Helpers (SB-MED-02)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_active_student_account()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid TEXT;
BEGIN
  v_uid := public.app_current_firebase_uid();
  IF v_uid IS NULL OR length(trim(v_uid)) = 0 THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.firebase_uid = v_uid
      AND p.account_status = 'active'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.is_active_student_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_student_account() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_active_org_member(
  target_org_id TEXT,
  allowed_roles TEXT[] DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid TEXT;
BEGIN
  v_uid := public.app_current_firebase_uid();
  IF v_uid IS NULL OR length(trim(v_uid)) = 0
     OR target_org_id IS NULL OR length(trim(target_org_id)) = 0
  THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.organization_memberships om
    JOIN public.organizations o ON o.id = om.organization_id
    JOIN public.profiles p ON p.firebase_uid = om.firebase_uid
    WHERE om.organization_id = target_org_id
      AND om.firebase_uid = v_uid
      AND om.status = 'active'
      AND om.org_role IN ('owner', 'admin', 'editor', 'viewer')
      AND (allowed_roles IS NULL OR om.org_role = ANY(allowed_roles))
      AND o.status = 'active'
      AND p.account_status = 'active'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.is_active_org_member(TEXT, TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_org_member(TEXT, TEXT[]) TO anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Student-Owned Tables: Replace Unsafe FOR ALL Policies, Enforce Parent-Child
--    Ownership Consistency, Active Account Gating & Ownership Immutability
--    (SB-CRIT-04, SB-MED-05)
-- -----------------------------------------------------------------------------

-- 2a. Enforce immutable student ownership & parent references on UPDATE
CREATE OR REPLACE FUNCTION public.trigger_protect_student_record_ownership()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF TG_TABLE_NAME IN ('user_preferences', 'user_notification_preferences', 'user_data_exports', 'account_deletion_jobs') THEN
      IF NEW.firebase_uid IS DISTINCT FROM OLD.firebase_uid THEN
        RAISE EXCEPTION 'Cannot reassign firebase_uid ownership on %', TG_TABLE_NAME;
      END IF;
    ELSIF TG_TABLE_NAME IN (
      'applications',
      'application_status_history',
      'application_notes',
      'application_reminders',
      'saved_opportunities',
      'collections',
      'student_eligibility_evaluations',
      'student_notifications',
      'student_channel_consents',
      'student_push_subscriptions'
    ) THEN
      IF NEW.student_uid IS DISTINCT FROM OLD.student_uid THEN
        RAISE EXCEPTION 'Cannot reassign student_uid ownership on %', TG_TABLE_NAME;
      END IF;
      IF TG_TABLE_NAME IN ('application_status_history', 'application_notes', 'application_reminders')
         AND NEW.application_id IS DISTINCT FROM OLD.application_id
      THEN
        RAISE EXCEPTION 'Cannot reassign parent application_id on %', TG_TABLE_NAME;
      END IF;
      IF TG_TABLE_NAME IN ('applications', 'saved_opportunities', 'student_eligibility_evaluations')
         AND NEW.opportunity_id IS DISTINCT FROM OLD.opportunity_id
      THEN
        RAISE EXCEPTION 'Cannot reassign opportunity_id on %', TG_TABLE_NAME;
      END IF;
    ELSIF TG_TABLE_NAME = 'collection_items' THEN
      IF NEW.collection_id IS DISTINCT FROM OLD.collection_id
         OR NEW.opportunity_id IS DISTINCT FROM OLD.opportunity_id
      THEN
        RAISE EXCEPTION 'Cannot reassign collection_id or opportunity_id on collection_items';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_protect_student_record_ownership() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  tbl TEXT;
  student_tables TEXT[] := ARRAY[
    'user_preferences',
    'user_notification_preferences',
    'user_data_exports',
    'account_deletion_jobs',
    'applications',
    'application_status_history',
    'application_notes',
    'application_reminders',
    'saved_opportunities',
    'collections',
    'collection_items',
    'student_eligibility_evaluations',
    'student_notifications',
    'student_channel_consents',
    'student_push_subscriptions'
  ];
BEGIN
  FOREACH tbl IN ARRAY student_tables LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_protect_student_ownership ON public.%I;', tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_protect_student_ownership BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.trigger_protect_student_record_ownership();',
      tbl
    );
  END LOOP;
END
$$;

-- 2b. public.user_preferences (Replaces FOR ALL user_preferences_self_policy from 0009)
DROP POLICY IF EXISTS user_preferences_self_policy ON public.user_preferences;
DROP POLICY IF EXISTS user_preferences_select_policy ON public.user_preferences;
DROP POLICY IF EXISTS user_preferences_insert_policy ON public.user_preferences;
DROP POLICY IF EXISTS user_preferences_update_policy ON public.user_preferences;
DROP POLICY IF EXISTS user_preferences_delete_policy ON public.user_preferences;

CREATE POLICY user_preferences_select_policy ON public.user_preferences
  FOR SELECT TO authenticated
  USING (
    (firebase_uid = public.app_current_firebase_uid() AND public.is_active_student_account())
    OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
  );

CREATE POLICY user_preferences_insert_policy ON public.user_preferences
  FOR INSERT TO authenticated
  WITH CHECK (
    firebase_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

CREATE POLICY user_preferences_update_policy ON public.user_preferences
  FOR UPDATE TO authenticated
  USING (
    firebase_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  )
  WITH CHECK (
    firebase_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

CREATE POLICY user_preferences_delete_policy ON public.user_preferences
  FOR DELETE TO authenticated
  USING (
    firebase_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

-- 2c. public.user_notification_preferences (Replaces FOR ALL user_notification_preferences_self_policy from 0009)
DROP POLICY IF EXISTS user_notification_preferences_self_policy ON public.user_notification_preferences;
DROP POLICY IF EXISTS user_notification_preferences_select_policy ON public.user_notification_preferences;
DROP POLICY IF EXISTS user_notification_preferences_insert_policy ON public.user_notification_preferences;
DROP POLICY IF EXISTS user_notification_preferences_update_policy ON public.user_notification_preferences;
DROP POLICY IF EXISTS user_notification_preferences_delete_policy ON public.user_notification_preferences;

CREATE POLICY user_notification_preferences_select_policy ON public.user_notification_preferences
  FOR SELECT TO authenticated
  USING (
    (firebase_uid = public.app_current_firebase_uid() AND public.is_active_student_account())
    OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
  );

CREATE POLICY user_notification_preferences_insert_policy ON public.user_notification_preferences
  FOR INSERT TO authenticated
  WITH CHECK (
    firebase_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

CREATE POLICY user_notification_preferences_update_policy ON public.user_notification_preferences
  FOR UPDATE TO authenticated
  USING (
    firebase_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  )
  WITH CHECK (
    firebase_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

CREATE POLICY user_notification_preferences_delete_policy ON public.user_notification_preferences
  FOR DELETE TO authenticated
  USING (
    firebase_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

-- 2d. public.user_data_exports & public.account_deletion_jobs (Tighten active account + safe initial status + revoke UPDATE/DELETE)
REVOKE UPDATE, DELETE ON TABLE public.user_data_exports, public.account_deletion_jobs FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS user_data_exports_select_policy ON public.user_data_exports;
DROP POLICY IF EXISTS user_data_exports_insert_policy ON public.user_data_exports;

CREATE POLICY user_data_exports_select_policy ON public.user_data_exports
  FOR SELECT TO authenticated
  USING (
    (firebase_uid = public.app_current_firebase_uid() AND public.is_active_student_account())
    OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
  );

CREATE POLICY user_data_exports_insert_policy ON public.user_data_exports
  FOR INSERT TO authenticated
  WITH CHECK (
    firebase_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
    AND status = 'requested'
    AND payload_checksum IS NULL
    AND completed_at IS NULL
  );

DROP POLICY IF EXISTS account_deletion_jobs_select_policy ON public.account_deletion_jobs;
DROP POLICY IF EXISTS account_deletion_jobs_insert_policy ON public.account_deletion_jobs;

CREATE POLICY account_deletion_jobs_select_policy ON public.account_deletion_jobs
  FOR SELECT TO authenticated
  USING (
    (firebase_uid = public.app_current_firebase_uid() AND public.is_active_student_account())
    OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
  );

CREATE POLICY account_deletion_jobs_insert_policy ON public.account_deletion_jobs
  FOR INSERT TO authenticated
  WITH CHECK (
    firebase_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
    AND status = 'pending'
    AND completed_at IS NULL
    AND public.app_current_user_email() IS NOT NULL
    AND lower(trim(user_email)) = public.app_current_user_email()
  );

-- 2e. public.applications (Replaces FOR ALL applications_student_policy from 0009)
DROP POLICY IF EXISTS applications_student_policy ON public.applications;
DROP POLICY IF EXISTS applications_select_policy ON public.applications;
DROP POLICY IF EXISTS applications_insert_policy ON public.applications;
DROP POLICY IF EXISTS applications_update_policy ON public.applications;
DROP POLICY IF EXISTS applications_delete_policy ON public.applications;

CREATE POLICY applications_select_policy ON public.applications
  FOR SELECT TO authenticated
  USING (
    (student_uid = public.app_current_firebase_uid() AND public.is_active_student_account())
    OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
  );

CREATE POLICY applications_insert_policy ON public.applications
  FOR INSERT TO authenticated
  WITH CHECK (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

CREATE POLICY applications_update_policy ON public.applications
  FOR UPDATE TO authenticated
  USING (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  )
  WITH CHECK (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

CREATE POLICY applications_delete_policy ON public.applications
  FOR DELETE TO authenticated
  USING (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

-- 2f. public.application_status_history (Replaces FOR ALL application_status_history_student_policy from 0009 + enforces parent application ownership)
DROP POLICY IF EXISTS application_status_history_student_policy ON public.application_status_history;
DROP POLICY IF EXISTS application_status_history_select_policy ON public.application_status_history;
DROP POLICY IF EXISTS application_status_history_insert_policy ON public.application_status_history;
DROP POLICY IF EXISTS application_status_history_update_policy ON public.application_status_history;
DROP POLICY IF EXISTS application_status_history_delete_policy ON public.application_status_history;

CREATE POLICY application_status_history_select_policy ON public.application_status_history
  FOR SELECT TO authenticated
  USING (
    (
      student_uid = public.app_current_firebase_uid()
      AND public.is_active_student_account()
      AND EXISTS (
        SELECT 1 FROM public.applications a
        WHERE a.id = application_status_history.application_id
          AND a.student_uid = public.app_current_firebase_uid()
      )
    )
    OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
  );

CREATE POLICY application_status_history_insert_policy ON public.application_status_history
  FOR INSERT TO authenticated
  WITH CHECK (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
    AND EXISTS (
      SELECT 1 FROM public.applications a
      WHERE a.id = application_status_history.application_id
        AND a.student_uid = public.app_current_firebase_uid()
    )
  );

CREATE POLICY application_status_history_update_policy ON public.application_status_history
  FOR UPDATE TO authenticated
  USING (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
    AND EXISTS (
      SELECT 1 FROM public.applications a
      WHERE a.id = application_status_history.application_id
        AND a.student_uid = public.app_current_firebase_uid()
    )
  )
  WITH CHECK (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
    AND EXISTS (
      SELECT 1 FROM public.applications a
      WHERE a.id = application_status_history.application_id
        AND a.student_uid = public.app_current_firebase_uid()
    )
  );

CREATE POLICY application_status_history_delete_policy ON public.application_status_history
  FOR DELETE TO authenticated
  USING (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
    AND EXISTS (
      SELECT 1 FROM public.applications a
      WHERE a.id = application_status_history.application_id
        AND a.student_uid = public.app_current_firebase_uid()
    )
  );

-- 2g. public.application_notes (Replaces FOR ALL application_notes_student_policy from 0009 + enforces parent application ownership)
DROP POLICY IF EXISTS application_notes_student_policy ON public.application_notes;
DROP POLICY IF EXISTS application_notes_select_policy ON public.application_notes;
DROP POLICY IF EXISTS application_notes_insert_policy ON public.application_notes;
DROP POLICY IF EXISTS application_notes_update_policy ON public.application_notes;
DROP POLICY IF EXISTS application_notes_delete_policy ON public.application_notes;

CREATE POLICY application_notes_select_policy ON public.application_notes
  FOR SELECT TO authenticated
  USING (
    (
      student_uid = public.app_current_firebase_uid()
      AND public.is_active_student_account()
      AND EXISTS (
        SELECT 1 FROM public.applications a
        WHERE a.id = application_notes.application_id
          AND a.student_uid = public.app_current_firebase_uid()
      )
    )
    OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
  );

CREATE POLICY application_notes_insert_policy ON public.application_notes
  FOR INSERT TO authenticated
  WITH CHECK (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
    AND EXISTS (
      SELECT 1 FROM public.applications a
      WHERE a.id = application_notes.application_id
        AND a.student_uid = public.app_current_firebase_uid()
    )
  );

CREATE POLICY application_notes_update_policy ON public.application_notes
  FOR UPDATE TO authenticated
  USING (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
    AND EXISTS (
      SELECT 1 FROM public.applications a
      WHERE a.id = application_notes.application_id
        AND a.student_uid = public.app_current_firebase_uid()
    )
  )
  WITH CHECK (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
    AND EXISTS (
      SELECT 1 FROM public.applications a
      WHERE a.id = application_notes.application_id
        AND a.student_uid = public.app_current_firebase_uid()
    )
  );

CREATE POLICY application_notes_delete_policy ON public.application_notes
  FOR DELETE TO authenticated
  USING (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
    AND EXISTS (
      SELECT 1 FROM public.applications a
      WHERE a.id = application_notes.application_id
        AND a.student_uid = public.app_current_firebase_uid()
    )
  );

-- 2h. public.application_reminders (Replaces FOR ALL application_reminders_student_policy from 0009 + enforces parent application ownership)
DROP POLICY IF EXISTS application_reminders_student_policy ON public.application_reminders;
DROP POLICY IF EXISTS application_reminders_select_policy ON public.application_reminders;
DROP POLICY IF EXISTS application_reminders_insert_policy ON public.application_reminders;
DROP POLICY IF EXISTS application_reminders_update_policy ON public.application_reminders;
DROP POLICY IF EXISTS application_reminders_delete_policy ON public.application_reminders;

CREATE POLICY application_reminders_select_policy ON public.application_reminders
  FOR SELECT TO authenticated
  USING (
    (
      student_uid = public.app_current_firebase_uid()
      AND public.is_active_student_account()
      AND EXISTS (
        SELECT 1 FROM public.applications a
        WHERE a.id = application_reminders.application_id
          AND a.student_uid = public.app_current_firebase_uid()
      )
    )
    OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
  );

CREATE POLICY application_reminders_insert_policy ON public.application_reminders
  FOR INSERT TO authenticated
  WITH CHECK (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
    AND EXISTS (
      SELECT 1 FROM public.applications a
      WHERE a.id = application_reminders.application_id
        AND a.student_uid = public.app_current_firebase_uid()
    )
  );

CREATE POLICY application_reminders_update_policy ON public.application_reminders
  FOR UPDATE TO authenticated
  USING (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
    AND EXISTS (
      SELECT 1 FROM public.applications a
      WHERE a.id = application_reminders.application_id
        AND a.student_uid = public.app_current_firebase_uid()
    )
  )
  WITH CHECK (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
    AND EXISTS (
      SELECT 1 FROM public.applications a
      WHERE a.id = application_reminders.application_id
        AND a.student_uid = public.app_current_firebase_uid()
    )
  );

CREATE POLICY application_reminders_delete_policy ON public.application_reminders
  FOR DELETE TO authenticated
  USING (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
    AND EXISTS (
      SELECT 1 FROM public.applications a
      WHERE a.id = application_reminders.application_id
        AND a.student_uid = public.app_current_firebase_uid()
    )
  );

-- 2i. public.saved_opportunities (Replaces FOR ALL saved_opportunities_student_policy from 0009)
DROP POLICY IF EXISTS saved_opportunities_student_policy ON public.saved_opportunities;
DROP POLICY IF EXISTS saved_opportunities_select_policy ON public.saved_opportunities;
DROP POLICY IF EXISTS saved_opportunities_insert_policy ON public.saved_opportunities;
DROP POLICY IF EXISTS saved_opportunities_update_policy ON public.saved_opportunities;
DROP POLICY IF EXISTS saved_opportunities_delete_policy ON public.saved_opportunities;

CREATE POLICY saved_opportunities_select_policy ON public.saved_opportunities
  FOR SELECT TO authenticated
  USING (
    (student_uid = public.app_current_firebase_uid() AND public.is_active_student_account())
    OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
  );

CREATE POLICY saved_opportunities_insert_policy ON public.saved_opportunities
  FOR INSERT TO authenticated
  WITH CHECK (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

CREATE POLICY saved_opportunities_update_policy ON public.saved_opportunities
  FOR UPDATE TO authenticated
  USING (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  )
  WITH CHECK (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

CREATE POLICY saved_opportunities_delete_policy ON public.saved_opportunities
  FOR DELETE TO authenticated
  USING (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

-- 2j. public.collection_items (SB-CRIT-04: Replaces FOR ALL collection_items_policy from 0009
--     so public visibility NEVER grants DELETE/UPDATE/INSERT to other users or support_readonly)
DROP POLICY IF EXISTS collection_items_policy ON public.collection_items;
DROP POLICY IF EXISTS collection_items_select_policy ON public.collection_items;
DROP POLICY IF EXISTS collection_items_insert_policy ON public.collection_items;
DROP POLICY IF EXISTS collection_items_update_policy ON public.collection_items;
DROP POLICY IF EXISTS collection_items_delete_policy ON public.collection_items;

CREATE POLICY collection_items_select_policy ON public.collection_items
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.collections c
      WHERE c.id = collection_items.collection_id
        AND (
          c.visibility = 'public'
          OR (c.student_uid = public.app_current_firebase_uid() AND public.is_active_student_account())
          OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
        )
    )
  );

CREATE POLICY collection_items_insert_policy ON public.collection_items
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_student_account()
    AND EXISTS (
      SELECT 1 FROM public.collections c
      WHERE c.id = collection_items.collection_id
        AND c.student_uid = public.app_current_firebase_uid()
    )
  );

CREATE POLICY collection_items_update_policy ON public.collection_items
  FOR UPDATE TO authenticated
  USING (
    public.is_active_student_account()
    AND EXISTS (
      SELECT 1 FROM public.collections c
      WHERE c.id = collection_items.collection_id
        AND c.student_uid = public.app_current_firebase_uid()
    )
  )
  WITH CHECK (
    public.is_active_student_account()
    AND EXISTS (
      SELECT 1 FROM public.collections c
      WHERE c.id = collection_items.collection_id
        AND c.student_uid = public.app_current_firebase_uid()
    )
  );

CREATE POLICY collection_items_delete_policy ON public.collection_items
  FOR DELETE TO authenticated
  USING (
    public.is_active_student_account()
    AND EXISTS (
      SELECT 1 FROM public.collections c
      WHERE c.id = collection_items.collection_id
        AND c.student_uid = public.app_current_firebase_uid()
    )
  );

-- 2k. Later student tables (0015, 0016, 0018): Replace FOR ALL with explicit operation-specific
--     policies requiring is_active_student_account() and revoke anon DML grants (SB-MED-05, SB-MED-03)

-- public.student_eligibility_evaluations (0015)
REVOKE ALL PRIVILEGES ON TABLE public.student_eligibility_evaluations FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.student_eligibility_evaluations TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.student_eligibility_evaluations TO service_role;

DROP POLICY IF EXISTS student_eligibility_evaluations_owner_all ON public.student_eligibility_evaluations;
DROP POLICY IF EXISTS student_eligibility_evaluations_select_policy ON public.student_eligibility_evaluations;
DROP POLICY IF EXISTS student_eligibility_evaluations_insert_policy ON public.student_eligibility_evaluations;
DROP POLICY IF EXISTS student_eligibility_evaluations_update_policy ON public.student_eligibility_evaluations;
DROP POLICY IF EXISTS student_eligibility_evaluations_delete_policy ON public.student_eligibility_evaluations;

CREATE POLICY student_eligibility_evaluations_select_policy ON public.student_eligibility_evaluations
  FOR SELECT TO authenticated
  USING (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

CREATE POLICY student_eligibility_evaluations_insert_policy ON public.student_eligibility_evaluations
  FOR INSERT TO authenticated
  WITH CHECK (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

CREATE POLICY student_eligibility_evaluations_update_policy ON public.student_eligibility_evaluations
  FOR UPDATE TO authenticated
  USING (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  )
  WITH CHECK (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

CREATE POLICY student_eligibility_evaluations_delete_policy ON public.student_eligibility_evaluations
  FOR DELETE TO authenticated
  USING (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

-- public.student_notifications (0016)
REVOKE ALL PRIVILEGES ON TABLE public.student_notifications FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.student_notifications TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.student_notifications TO service_role;

DROP POLICY IF EXISTS student_notifications_owner_all ON public.student_notifications;
DROP POLICY IF EXISTS student_notifications_select_policy ON public.student_notifications;
DROP POLICY IF EXISTS student_notifications_insert_policy ON public.student_notifications;
DROP POLICY IF EXISTS student_notifications_update_policy ON public.student_notifications;
DROP POLICY IF EXISTS student_notifications_delete_policy ON public.student_notifications;

CREATE POLICY student_notifications_select_policy ON public.student_notifications
  FOR SELECT TO authenticated
  USING (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

CREATE POLICY student_notifications_insert_policy ON public.student_notifications
  FOR INSERT TO authenticated
  WITH CHECK (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

CREATE POLICY student_notifications_update_policy ON public.student_notifications
  FOR UPDATE TO authenticated
  USING (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  )
  WITH CHECK (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

CREATE POLICY student_notifications_delete_policy ON public.student_notifications
  FOR DELETE TO authenticated
  USING (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

-- public.student_channel_consents (0018)
REVOKE ALL PRIVILEGES ON TABLE public.student_channel_consents FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.student_channel_consents TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.student_channel_consents TO service_role;

DROP POLICY IF EXISTS student_channel_consents_student_policy ON public.student_channel_consents;
DROP POLICY IF EXISTS student_channel_consents_select_policy ON public.student_channel_consents;
DROP POLICY IF EXISTS student_channel_consents_insert_policy ON public.student_channel_consents;
DROP POLICY IF EXISTS student_channel_consents_update_policy ON public.student_channel_consents;
DROP POLICY IF EXISTS student_channel_consents_delete_policy ON public.student_channel_consents;

CREATE POLICY student_channel_consents_select_policy ON public.student_channel_consents
  FOR SELECT TO authenticated
  USING (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

CREATE POLICY student_channel_consents_insert_policy ON public.student_channel_consents
  FOR INSERT TO authenticated
  WITH CHECK (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

CREATE POLICY student_channel_consents_update_policy ON public.student_channel_consents
  FOR UPDATE TO authenticated
  USING (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  )
  WITH CHECK (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

CREATE POLICY student_channel_consents_delete_policy ON public.student_channel_consents
  FOR DELETE TO authenticated
  USING (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

-- public.student_push_subscriptions (0018)
REVOKE ALL PRIVILEGES ON TABLE public.student_push_subscriptions FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.student_push_subscriptions TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.student_push_subscriptions TO service_role;

DROP POLICY IF EXISTS student_push_subscriptions_student_policy ON public.student_push_subscriptions;
DROP POLICY IF EXISTS student_push_subscriptions_select_policy ON public.student_push_subscriptions;
DROP POLICY IF EXISTS student_push_subscriptions_insert_policy ON public.student_push_subscriptions;
DROP POLICY IF EXISTS student_push_subscriptions_update_policy ON public.student_push_subscriptions;
DROP POLICY IF EXISTS student_push_subscriptions_delete_policy ON public.student_push_subscriptions;

CREATE POLICY student_push_subscriptions_select_policy ON public.student_push_subscriptions
  FOR SELECT TO authenticated
  USING (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

CREATE POLICY student_push_subscriptions_insert_policy ON public.student_push_subscriptions
  FOR INSERT TO authenticated
  WITH CHECK (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

CREATE POLICY student_push_subscriptions_update_policy ON public.student_push_subscriptions
  FOR UPDATE TO authenticated
  USING (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  )
  WITH CHECK (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

CREATE POLICY student_push_subscriptions_delete_policy ON public.student_push_subscriptions
  FOR DELETE TO authenticated
  USING (
    student_uid = public.app_current_firebase_uid()
    AND public.is_active_student_account()
  );

-- -----------------------------------------------------------------------------
-- 3. Organization Tenant Isolation, Memberships, Last-Owner Protection &
--    Invitation Security (SB-HIGH-01, SB-CRIT-03, SB-CRIT-04, SB-LOW-03)
-- -----------------------------------------------------------------------------

-- 3a. Enforce immutable tenant & attribution fields on organization-scoped tables
CREATE OR REPLACE FUNCTION public.trigger_protect_org_tenant_and_attribution()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF TG_TABLE_NAME = 'organizations' THEN
      IF NEW.id IS DISTINCT FROM OLD.id
         OR NEW.created_by_uid IS DISTINCT FROM OLD.created_by_uid
      THEN
        RAISE EXCEPTION 'Cannot reassign organization id or created_by_uid';
      END IF;
      IF NOT public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'verification_reviewer']) THEN
        IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
           AND NEW.verification_status NOT IN ('unverified', 'pending_review')
        THEN
          RAISE EXCEPTION 'Unauthorized modification of organization verification_status';
        END IF;
        IF NEW.verified_by_uid IS DISTINCT FROM OLD.verified_by_uid
           OR NEW.verified_at IS DISTINCT FROM OLD.verified_at
           OR NEW.status IS DISTINCT FROM OLD.status
        THEN
          RAISE EXCEPTION 'Unauthorized modification of privileged organization status fields';
        END IF;
      END IF;
    ELSIF TG_TABLE_NAME = 'organization_memberships' THEN
      IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
         OR NEW.firebase_uid IS DISTINCT FROM OLD.firebase_uid
      THEN
        RAISE EXCEPTION 'Cannot reassign organization_id or firebase_uid on organization_memberships';
      END IF;
    ELSIF TG_TABLE_NAME = 'organization_invitations' THEN
      IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
         OR lower(trim(NEW.invited_email)) IS DISTINCT FROM lower(trim(OLD.invited_email))
         OR NEW.org_role IS DISTINCT FROM OLD.org_role
         OR NEW.token_hash IS DISTINCT FROM OLD.token_hash
         OR NEW.invited_by_uid IS DISTINCT FROM OLD.invited_by_uid
      THEN
        RAISE EXCEPTION 'Cannot modify immutable organization_invitations fields';
      END IF;
      -- Authenticated clients may only revoke pending invitations; acceptance is server-owned.
      IF OLD.status <> 'pending' OR NEW.status <> 'revoked'
         OR NEW.accepted_by_uid IS DISTINCT FROM OLD.accepted_by_uid
         OR NEW.accepted_at IS DISTINCT FROM OLD.accepted_at
      THEN
        RAISE EXCEPTION 'Invitation acceptance and non-revocation state transitions are server-owned';
      END IF;
    ELSIF TG_TABLE_NAME = 'organization_verification_records' THEN
      IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
         OR NEW.submitted_by_uid IS DISTINCT FROM OLD.submitted_by_uid
      THEN
        RAISE EXCEPTION 'Cannot reassign organization_id or submitted_by_uid on organization_verification_records';
      END IF;
    ELSIF TG_TABLE_NAME = 'campaigns' THEN
      IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
         OR NEW.created_by_uid IS DISTINCT FROM OLD.created_by_uid
      THEN
        RAISE EXCEPTION 'Cannot reassign organization_id or created_by_uid on campaigns';
      END IF;
    ELSIF TG_TABLE_NAME = 'campaign_opportunities' THEN
      IF NEW.campaign_id IS DISTINCT FROM OLD.campaign_id
         OR NEW.opportunity_id IS DISTINCT FROM OLD.opportunity_id
      THEN
        RAISE EXCEPTION 'Cannot reassign campaign_id or opportunity_id on campaign_opportunities';
      END IF;
    ELSIF TG_TABLE_NAME = 'opportunity_sources' THEN
      IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
         OR NEW.owner_organization_id IS DISTINCT FROM OLD.owner_organization_id
      THEN
        RAISE EXCEPTION 'Cannot reassign organization ownership on opportunity_sources';
      END IF;
      IF NOT public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']) THEN
        IF NEW.trust_tier IS DISTINCT FROM OLD.trust_tier
           OR NEW.verification_status IS DISTINCT FROM OLD.verification_status
           OR NEW.verified_by IS DISTINCT FROM OLD.verified_by
        THEN
          RAISE EXCEPTION 'Unauthorized modification of source verification or trust_tier';
        END IF;
      END IF;
    ELSIF TG_TABLE_NAME = 'opportunities' THEN
      IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
         OR NEW.created_by_uid IS DISTINCT FROM OLD.created_by_uid
      THEN
        RAISE EXCEPTION 'Cannot reassign organization_id or created_by_uid on opportunities';
      END IF;
      IF NOT public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']) THEN
        IF NEW.approved_by_uid IS DISTINCT FROM OLD.approved_by_uid
           OR NEW.verified_by_uid IS DISTINCT FROM OLD.verified_by_uid
           OR NEW.published_at IS DISTINCT FROM OLD.published_at
           OR NEW.last_verified_at IS DISTINCT FROM OLD.last_verified_at
           OR NEW.is_verified IS TRUE
           OR NEW.verification_state = 'verified'
           OR NEW.status = 'published'
        THEN
          RAISE EXCEPTION 'Unauthorized modification of opportunity publication or verification attribution';
        END IF;
      END IF;
    ELSIF TG_TABLE_NAME = 'opportunity_submissions' THEN
      IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
         OR NEW.submitted_by_uid IS DISTINCT FROM OLD.submitted_by_uid
      THEN
        RAISE EXCEPTION 'Cannot reassign organization_id or submitted_by_uid on opportunity_submissions';
      END IF;
      IF NOT public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']) THEN
        IF NEW.published_opportunity_id IS DISTINCT FROM OLD.published_opportunity_id
           OR NEW.reviewed_by_uid IS DISTINCT FROM OLD.reviewed_by_uid
           OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
           OR NEW.review_notes IS DISTINCT FROM OLD.review_notes
           OR NEW.moderation_status NOT IN ('draft', 'pending_review', 'archived')
        THEN
          RAISE EXCEPTION 'Unauthorized modification of opportunity_submissions review or publication fields';
        END IF;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_protect_org_tenant_and_attribution() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  tbl TEXT;
  org_tables TEXT[] := ARRAY[
    'organizations',
    'organization_memberships',
    'organization_invitations',
    'organization_verification_records',
    'campaigns',
    'campaign_opportunities',
    'opportunity_sources',
    'opportunities',
    'opportunity_submissions'
  ];
BEGIN
  FOREACH tbl IN ARRAY org_tables LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_protect_org_tenant_and_attribution ON public.%I;', tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_protect_org_tenant_and_attribution BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.trigger_protect_org_tenant_and_attribution();',
      tbl
    );
  END LOOP;
END
$$;

-- 3b. Last-Owner & Membership Privilege Escalation Protection on public.organization_memberships (SB-HIGH-01)
CREATE OR REPLACE FUNCTION public.trigger_protect_org_memberships_authority()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor_uid TEXT;
  v_is_platform_admin BOOLEAN;
  v_is_org_owner BOOLEAN;
BEGIN
  -- 1. Unconditional invariant: never remove, revoke, or demote the last active owner of an organization
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    IF OLD.status = 'active' AND OLD.org_role = 'owner' THEN
      IF TG_OP = 'DELETE' OR NEW.status <> 'active' OR NEW.org_role <> 'owner' THEN
        IF NOT EXISTS (
          SELECT 1
          FROM public.organization_memberships om
          WHERE om.organization_id = OLD.organization_id
            AND om.id <> OLD.id
            AND om.status = 'active'
            AND om.org_role = 'owner'
        ) THEN
          RAISE EXCEPTION 'Cannot remove, revoke, or demote the last active owner of organization %', OLD.organization_id;
        END IF;
      END IF;
    END IF;
  END IF;

  -- 2. Role hierarchy enforcement for authenticated clients (non-owner org admins cannot touch owner/admin rows or self-mutate)
  IF current_user IN ('anon', 'authenticated') THEN
    v_actor_uid := public.app_current_firebase_uid();
    v_is_platform_admin := public.is_active_platform_admin(ARRAY['super_admin', 'admin']);

    IF NOT v_is_platform_admin THEN
      IF TG_OP = 'INSERT' THEN
        v_is_org_owner := public.is_active_org_member(NEW.organization_id, ARRAY['owner']);
        IF NOT v_is_org_owner AND NEW.org_role IN ('owner', 'admin') THEN
          RAISE EXCEPTION 'Only organization owners or platform admins may assign owner or admin roles';
        END IF;
      ELSIF TG_OP = 'UPDATE' THEN
        v_is_org_owner := public.is_active_org_member(OLD.organization_id, ARRAY['owner']);
        IF OLD.firebase_uid = v_actor_uid AND (NEW.org_role IS DISTINCT FROM OLD.org_role OR NEW.status IS DISTINCT FROM OLD.status) THEN
          RAISE EXCEPTION 'Members cannot self-mutate their own organization role or status';
        END IF;
        IF NOT v_is_org_owner AND (OLD.org_role IN ('owner', 'admin') OR NEW.org_role IN ('owner', 'admin')) THEN
          RAISE EXCEPTION 'Organization admins may only manage editor and viewer memberships';
        END IF;
      ELSIF TG_OP = 'DELETE' THEN
        v_is_org_owner := public.is_active_org_member(OLD.organization_id, ARRAY['owner']);
        IF OLD.firebase_uid = v_actor_uid THEN
          RAISE EXCEPTION 'Members cannot directly delete their own membership record';
        END IF;
        IF NOT v_is_org_owner AND OLD.org_role IN ('owner', 'admin') THEN
          RAISE EXCEPTION 'Organization admins may only remove editor and viewer memberships';
        END IF;
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_protect_org_memberships_authority() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_org_memberships_protect_authority ON public.organization_memberships;
CREATE TRIGGER trg_org_memberships_protect_authority
  BEFORE INSERT OR UPDATE OR DELETE ON public.organization_memberships
  FOR EACH ROW EXECUTE FUNCTION public.trigger_protect_org_memberships_authority();

-- Replace FOR ALL org_memberships_write_policy from 0009 with explicit operation-specific policies
DROP POLICY IF EXISTS org_memberships_select_policy ON public.organization_memberships;
DROP POLICY IF EXISTS org_memberships_write_policy ON public.organization_memberships;
DROP POLICY IF EXISTS org_memberships_insert_policy ON public.organization_memberships;
DROP POLICY IF EXISTS org_memberships_update_policy ON public.organization_memberships;
DROP POLICY IF EXISTS org_memberships_delete_policy ON public.organization_memberships;

CREATE POLICY org_memberships_select_policy ON public.organization_memberships
  FOR SELECT TO authenticated
  USING (
    (firebase_uid = public.app_current_firebase_uid() AND public.is_active_student_account())
    OR public.is_active_org_member(organization_id, ARRAY['owner', 'admin', 'editor', 'viewer'])
    OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly'])
  );

CREATE POLICY org_memberships_insert_policy ON public.organization_memberships
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
    OR public.is_active_org_member(organization_id, ARRAY['owner'])
    OR (
      public.is_active_org_member(organization_id, ARRAY['admin'])
      AND org_role IN ('editor', 'viewer')
      AND firebase_uid <> public.app_current_firebase_uid()
    )
  );

CREATE POLICY org_memberships_update_policy ON public.organization_memberships
  FOR UPDATE TO authenticated
  USING (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
    OR public.is_active_org_member(organization_id, ARRAY['owner'])
    OR (
      public.is_active_org_member(organization_id, ARRAY['admin'])
      AND org_role IN ('editor', 'viewer')
      AND firebase_uid <> public.app_current_firebase_uid()
    )
  )
  WITH CHECK (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
    OR public.is_active_org_member(organization_id, ARRAY['owner'])
    OR (
      public.is_active_org_member(organization_id, ARRAY['admin'])
      AND org_role IN ('editor', 'viewer')
      AND firebase_uid <> public.app_current_firebase_uid()
    )
  );

CREATE POLICY org_memberships_delete_policy ON public.organization_memberships
  FOR DELETE TO authenticated
  USING (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
    OR (
      public.is_active_org_member(organization_id, ARRAY['owner'])
      AND firebase_uid <> public.app_current_firebase_uid()
    )
    OR (
      public.is_active_org_member(organization_id, ARRAY['admin'])
      AND org_role IN ('editor', 'viewer')
      AND firebase_uid <> public.app_current_firebase_uid()
    )
  );

-- 3c. Secure public.organization_invitations (SB-CRIT-03 & SB-CRIT-04)
--     1. Revoke table-level SELECT & DELETE from client roles and grant column-level SELECT
--        excluding token_hash so invitation tokens can never be read via PostgREST.
--     2. Replace FOR ALL org_invitations_policy with explicit SELECT, INSERT, UPDATE policies
--        (no authenticated DELETE policy; revocation uses status = 'revoked' and acceptance is server-owned).
--     3. Invitee SELECT requires verified active profile (email_verified = TRUE, account_status = 'active'),
--        normalized email match, active organization, pending status, and non-expired expires_at > NOW().

REVOKE ALL PRIVILEGES ON TABLE public.organization_invitations FROM PUBLIC, anon, authenticated;
DO $$
DECLARE
  col record;
BEGIN
  FOR col IN
    SELECT attname
    FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.organization_invitations'::regclass
      AND attnum > 0
      AND NOT attisdropped
  LOOP
    EXECUTE format(
      'REVOKE ALL PRIVILEGES (%I) ON TABLE public.organization_invitations FROM PUBLIC, anon, authenticated',
      col.attname
    );
  END LOOP;
END
$$;

GRANT SELECT (
  id,
  organization_id,
  invited_email,
  org_role,
  status,
  invited_by_uid,
  accepted_by_uid,
  expires_at,
  accepted_at,
  created_at
) ON TABLE public.organization_invitations TO authenticated;

GRANT INSERT (
  id,
  organization_id,
  invited_email,
  org_role,
  token_hash,
  status,
  invited_by_uid,
  expires_at
) ON TABLE public.organization_invitations TO authenticated;

GRANT UPDATE (
  status
) ON TABLE public.organization_invitations TO authenticated;

GRANT ALL PRIVILEGES ON TABLE public.organization_invitations TO service_role;

DROP POLICY IF EXISTS org_invitations_policy ON public.organization_invitations;
DROP POLICY IF EXISTS org_invitations_select_policy ON public.organization_invitations;
DROP POLICY IF EXISTS org_invitations_insert_policy ON public.organization_invitations;
DROP POLICY IF EXISTS org_invitations_update_policy ON public.organization_invitations;
DROP POLICY IF EXISTS org_invitations_delete_policy ON public.organization_invitations;
DROP POLICY IF EXISTS org_invitations_service_role_all ON public.organization_invitations;

CREATE POLICY org_invitations_select_policy ON public.organization_invitations
  FOR SELECT TO authenticated
  USING (
    public.is_active_org_member(organization_id, ARRAY['owner', 'admin'])
    OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
    OR (
      status = 'pending'
      AND expires_at > NOW()
      AND public.app_current_firebase_uid() IS NOT NULL
      AND public.app_current_user_email() IS NOT NULL
      AND lower(trim(invited_email)) = public.app_current_user_email()
      AND EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.firebase_uid = public.app_current_firebase_uid()
          AND p.account_status = 'active'
          AND p.email_verified = TRUE
          AND lower(trim(p.email)) = lower(trim(organization_invitations.invited_email))
      )
      AND EXISTS (
        SELECT 1
        FROM public.organizations o
        WHERE o.id = organization_invitations.organization_id
          AND o.status = 'active'
      )
    )
  );

CREATE POLICY org_invitations_insert_policy ON public.organization_invitations
  FOR INSERT TO authenticated
  WITH CHECK (
    status = 'pending'
    AND accepted_by_uid IS NULL
    AND accepted_at IS NULL
    AND expires_at > NOW()
    AND invited_by_uid = public.app_current_firebase_uid()
    AND (
      public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
      OR public.is_active_org_member(organization_id, ARRAY['owner'])
      OR (
        public.is_active_org_member(organization_id, ARRAY['admin'])
        AND org_role IN ('editor', 'viewer')
      )
    )
  );

CREATE POLICY org_invitations_update_policy ON public.organization_invitations
  FOR UPDATE TO authenticated
  USING (
    status = 'pending'
    AND (
      public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
      OR public.is_active_org_member(organization_id, ARRAY['owner'])
      OR (
        public.is_active_org_member(organization_id, ARRAY['admin'])
        AND org_role IN ('editor', 'viewer')
      )
    )
  )
  WITH CHECK (
    status = 'revoked'
    AND accepted_by_uid IS NULL
    AND accepted_at IS NULL
    AND (
      public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
      OR public.is_active_org_member(organization_id, ARRAY['owner'])
      OR (
        public.is_active_org_member(organization_id, ARRAY['admin'])
        AND org_role IN ('editor', 'viewer')
      )
    )
  );

CREATE POLICY org_invitations_service_role_all ON public.organization_invitations
  FOR ALL TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

-- 3d. Harden organization verification records, verification documents, activity events, and subscriptions
REVOKE DELETE ON TABLE
  public.organizations,
  public.organization_verification_records,
  public.organization_verification_documents,
  public.organization_activity_events,
  public.organization_subscriptions
FROM PUBLIC, anon, authenticated;

REVOKE UPDATE ON TABLE
  public.organization_verification_documents,
  public.organization_activity_events,
  public.organization_subscriptions
FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS org_verification_records_insert_policy ON public.organization_verification_records;
CREATE POLICY org_verification_records_insert_policy ON public.organization_verification_records
  FOR INSERT TO authenticated
  WITH CHECK (
    (
      public.is_active_org_member(organization_id, ARRAY['owner', 'admin'])
      AND submitted_by_uid = public.app_current_firebase_uid()
      AND status = 'pending_review'
      AND reviewed_by_uid IS NULL
      AND reviewed_at IS NULL
    )
    OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'verification_reviewer'])
  );

DROP POLICY IF EXISTS org_activity_events_insert_policy ON public.organization_activity_events;
CREATE POLICY org_activity_events_insert_policy ON public.organization_activity_events
  FOR INSERT TO authenticated
  WITH CHECK (
    actor_uid = public.app_current_firebase_uid()
    AND (
      public.is_active_org_member(organization_id, ARRAY['owner', 'admin', 'editor'])
      OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
    )
  );

-- Add missing tenant-isolated RLS policies on public.organization_subscriptions (SB-MED-03)
DROP POLICY IF EXISTS p_org_subscriptions_select ON public.organization_subscriptions;
DROP POLICY IF EXISTS p_org_subscriptions_service_role_all ON public.organization_subscriptions;

CREATE POLICY p_org_subscriptions_select ON public.organization_subscriptions
  FOR SELECT TO authenticated
  USING (
    public.is_active_org_member(organization_id, ARRAY['owner', 'admin'])
    OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
  );

CREATE POLICY p_org_subscriptions_service_role_all ON public.organization_subscriptions
  FOR ALL TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

-- 3e. Campaigns, Campaign Opportunities & Opportunity Submissions (SB-CRIT-04, SB-LOW-03)
DROP POLICY IF EXISTS campaigns_write_policy ON public.campaigns;
DROP POLICY IF EXISTS campaigns_insert_policy ON public.campaigns;
DROP POLICY IF EXISTS campaigns_update_policy ON public.campaigns;
DROP POLICY IF EXISTS campaigns_delete_policy ON public.campaigns;

CREATE POLICY campaigns_insert_policy ON public.campaigns
  FOR INSERT TO authenticated
  WITH CHECK (
    (
      public.is_active_org_member(organization_id, ARRAY['owner', 'admin', 'editor'])
      AND (created_by_uid IS NULL OR created_by_uid = public.app_current_firebase_uid())
    )
    OR public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
  );

CREATE POLICY campaigns_update_policy ON public.campaigns
  FOR UPDATE TO authenticated
  USING (
    public.is_active_org_member(organization_id, ARRAY['owner', 'admin', 'editor'])
    OR public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
  )
  WITH CHECK (
    public.is_active_org_member(organization_id, ARRAY['owner', 'admin', 'editor'])
    OR public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
  );

CREATE POLICY campaigns_delete_policy ON public.campaigns
  FOR DELETE TO authenticated
  USING (
    public.is_active_org_member(organization_id, ARRAY['owner', 'admin'])
    OR public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
  );

-- public.campaign_opportunities (SB-CRIT-04: Replaces FOR ALL campaign_opportunities_policy from 0009
-- so org viewer & support_readonly can SELECT without inheriting DELETE, and cross-tenant opportunities cannot be linked)
DROP POLICY IF EXISTS campaign_opportunities_policy ON public.campaign_opportunities;
DROP POLICY IF EXISTS campaign_opportunities_select_policy ON public.campaign_opportunities;
DROP POLICY IF EXISTS campaign_opportunities_insert_policy ON public.campaign_opportunities;
DROP POLICY IF EXISTS campaign_opportunities_update_policy ON public.campaign_opportunities;
DROP POLICY IF EXISTS campaign_opportunities_delete_policy ON public.campaign_opportunities;

CREATE POLICY campaign_opportunities_select_policy ON public.campaign_opportunities
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.campaigns c
      WHERE c.id = campaign_opportunities.campaign_id
        AND (
          public.is_active_org_member(c.organization_id, ARRAY['owner', 'admin', 'editor', 'viewer'])
          OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'support_readonly'])
        )
    )
  );

CREATE POLICY campaign_opportunities_insert_policy ON public.campaign_opportunities
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.campaigns c
      JOIN public.opportunities o ON o.id = campaign_opportunities.opportunity_id
      WHERE c.id = campaign_opportunities.campaign_id
        AND (
          public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
          OR (
            public.is_active_org_member(c.organization_id, ARRAY['owner', 'admin', 'editor'])
            AND (o.organization_id = c.organization_id OR (o.status = 'published' AND o.is_verified = TRUE))
          )
        )
    )
  );

CREATE POLICY campaign_opportunities_update_policy ON public.campaign_opportunities
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.campaigns c
      WHERE c.id = campaign_opportunities.campaign_id
        AND (
          public.is_active_org_member(c.organization_id, ARRAY['owner', 'admin', 'editor'])
          OR public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.campaigns c
      JOIN public.opportunities o ON o.id = campaign_opportunities.opportunity_id
      WHERE c.id = campaign_opportunities.campaign_id
        AND (
          public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
          OR (
            public.is_active_org_member(c.organization_id, ARRAY['owner', 'admin', 'editor'])
            AND (o.organization_id = c.organization_id OR (o.status = 'published' AND o.is_verified = TRUE))
          )
        )
    )
  );

CREATE POLICY campaign_opportunities_delete_policy ON public.campaign_opportunities
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.campaigns c
      WHERE c.id = campaign_opportunities.campaign_id
        AND (
          public.is_active_org_member(c.organization_id, ARRAY['owner', 'admin', 'editor'])
          OR public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
        )
    )
  );

-- public.opportunity_submissions & public.submission_review_history (SB-LOW-03)
REVOKE DELETE ON TABLE public.opportunity_submissions, public.submission_review_history FROM PUBLIC, anon, authenticated;
REVOKE UPDATE ON TABLE public.submission_review_history FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS opportunity_submissions_insert_policy ON public.opportunity_submissions;
CREATE POLICY opportunity_submissions_insert_policy ON public.opportunity_submissions
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_org_member(organization_id, ARRAY['owner', 'admin', 'editor'])
    AND (submitted_by_uid IS NULL OR submitted_by_uid = public.app_current_firebase_uid())
    AND (
      campaign_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.campaigns c
        WHERE c.id = opportunity_submissions.campaign_id
          AND c.organization_id = opportunity_submissions.organization_id
      )
    )
    AND moderation_status IN ('draft', 'pending_review')
    AND published_opportunity_id IS NULL
    AND reviewed_by_uid IS NULL
    AND reviewed_at IS NULL
  );

DROP POLICY IF EXISTS opportunity_submissions_update_policy ON public.opportunity_submissions;
CREATE POLICY opportunity_submissions_update_policy ON public.opportunity_submissions
  FOR UPDATE TO authenticated
  USING (
    public.is_active_org_member(organization_id, ARRAY['owner', 'admin', 'editor'])
    OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
  )
  WITH CHECK (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
    OR (
      public.is_active_org_member(organization_id, ARRAY['owner', 'admin', 'editor'])
      AND moderation_status IN ('draft', 'pending_review', 'archived')
      AND published_opportunity_id IS NULL
      AND reviewed_by_uid IS NULL
      AND reviewed_at IS NULL
    )
  );

-- 3f. Opportunity Catalog, Companion Tables & Sources (SB-CRIT-04, SB-MED-03, SB-LOW-03)

-- Fix opportunity_categories grant gap from 0009 & replace FOR ALL with explicit write policies
GRANT INSERT, UPDATE, DELETE ON TABLE public.opportunity_categories TO authenticated;
DROP POLICY IF EXISTS opportunity_categories_admin_write_policy ON public.opportunity_categories;
DROP POLICY IF EXISTS opportunity_categories_insert_policy ON public.opportunity_categories;
DROP POLICY IF EXISTS opportunity_categories_update_policy ON public.opportunity_categories;
DROP POLICY IF EXISTS opportunity_categories_delete_policy ON public.opportunity_categories;

CREATE POLICY opportunity_categories_insert_policy ON public.opportunity_categories
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

CREATE POLICY opportunity_categories_update_policy ON public.opportunity_categories
  FOR UPDATE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']))
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

CREATE POLICY opportunity_categories_delete_policy ON public.opportunity_categories
  FOR DELETE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

-- public.opportunity_sources (SB-CRIT-04 & SB-LOW-03: Replaces FOR ALL opportunity_sources_policy
-- and unifies organization_id / owner_organization_id tenant isolation)
DROP POLICY IF EXISTS opportunity_sources_policy ON public.opportunity_sources;
DROP POLICY IF EXISTS opportunity_sources_org_owner_select ON public.opportunity_sources;
DROP POLICY IF EXISTS opportunity_sources_select_policy ON public.opportunity_sources;
DROP POLICY IF EXISTS opportunity_sources_insert_policy ON public.opportunity_sources;
DROP POLICY IF EXISTS opportunity_sources_update_policy ON public.opportunity_sources;
DROP POLICY IF EXISTS opportunity_sources_delete_policy ON public.opportunity_sources;

CREATE POLICY opportunity_sources_select_policy ON public.opportunity_sources
  FOR SELECT TO authenticated
  USING (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly'])
    OR (
      COALESCE(organization_id, owner_organization_id) IS NOT NULL
      AND (
        organization_id IS NULL
        OR owner_organization_id IS NULL
        OR organization_id = owner_organization_id
      )
      AND public.is_active_org_member(
        COALESCE(organization_id, owner_organization_id),
        ARRAY['owner', 'admin', 'editor', 'viewer']
      )
    )
  );

CREATE POLICY opportunity_sources_insert_policy ON public.opportunity_sources
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
    OR (
      COALESCE(organization_id, owner_organization_id) IS NOT NULL
      AND (
        organization_id IS NULL
        OR owner_organization_id IS NULL
        OR organization_id = owner_organization_id
      )
      AND public.is_active_org_member(
        COALESCE(organization_id, owner_organization_id),
        ARRAY['owner', 'admin', 'editor']
      )
      AND verification_status IN ('unverified', 'pending_verification')
      AND trust_tier IN ('standard', 'untrusted')
      AND verified_by IS NULL
    )
  );

CREATE POLICY opportunity_sources_update_policy ON public.opportunity_sources
  FOR UPDATE TO authenticated
  USING (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
    OR (
      COALESCE(organization_id, owner_organization_id) IS NOT NULL
      AND (
        organization_id IS NULL
        OR owner_organization_id IS NULL
        OR organization_id = owner_organization_id
      )
      AND public.is_active_org_member(
        COALESCE(organization_id, owner_organization_id),
        ARRAY['owner', 'admin', 'editor']
      )
    )
  )
  WITH CHECK (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
    OR (
      COALESCE(organization_id, owner_organization_id) IS NOT NULL
      AND (
        organization_id IS NULL
        OR owner_organization_id IS NULL
        OR organization_id = owner_organization_id
      )
      AND public.is_active_org_member(
        COALESCE(organization_id, owner_organization_id),
        ARRAY['owner', 'admin', 'editor']
      )
      AND verification_status IN ('unverified', 'pending_verification')
      AND trust_tier IN ('standard', 'untrusted')
    )
  );

CREATE POLICY opportunity_sources_delete_policy ON public.opportunity_sources
  FOR DELETE TO authenticated
  USING (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
  );

-- Companion opportunity tables: replace FOR ALL write policies with explicit INSERT/UPDATE/DELETE
-- and prevent organizers from mutating or deleting eligibility/tags on already-published opportunities.
DROP POLICY IF EXISTS opportunity_eligibility_write_policy ON public.opportunity_eligibility;
DROP POLICY IF EXISTS opportunity_eligibility_insert_policy ON public.opportunity_eligibility;
DROP POLICY IF EXISTS opportunity_eligibility_update_policy ON public.opportunity_eligibility;
DROP POLICY IF EXISTS opportunity_eligibility_delete_policy ON public.opportunity_eligibility;

CREATE POLICY opportunity_eligibility_insert_policy ON public.opportunity_eligibility
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
    OR EXISTS (
      SELECT 1 FROM public.opportunities o
      WHERE o.id = opportunity_eligibility.opportunity_id
        AND o.organization_id IS NOT NULL
        AND o.status IN ('draft', 'pending_review', 'changes_requested')
        AND public.is_active_org_member(o.organization_id, ARRAY['owner', 'admin', 'editor'])
    )
  );

CREATE POLICY opportunity_eligibility_update_policy ON public.opportunity_eligibility
  FOR UPDATE TO authenticated
  USING (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
    OR EXISTS (
      SELECT 1 FROM public.opportunities o
      WHERE o.id = opportunity_eligibility.opportunity_id
        AND o.organization_id IS NOT NULL
        AND o.status IN ('draft', 'pending_review', 'changes_requested')
        AND public.is_active_org_member(o.organization_id, ARRAY['owner', 'admin', 'editor'])
    )
  )
  WITH CHECK (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
    OR EXISTS (
      SELECT 1 FROM public.opportunities o
      WHERE o.id = opportunity_eligibility.opportunity_id
        AND o.organization_id IS NOT NULL
        AND o.status IN ('draft', 'pending_review', 'changes_requested')
        AND public.is_active_org_member(o.organization_id, ARRAY['owner', 'admin', 'editor'])
    )
  );

CREATE POLICY opportunity_eligibility_delete_policy ON public.opportunity_eligibility
  FOR DELETE TO authenticated
  USING (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
    OR EXISTS (
      SELECT 1 FROM public.opportunities o
      WHERE o.id = opportunity_eligibility.opportunity_id
        AND o.organization_id IS NOT NULL
        AND o.status IN ('draft', 'pending_review', 'changes_requested')
        AND public.is_active_org_member(o.organization_id, ARRAY['owner', 'admin', 'editor'])
    )
  );

DROP POLICY IF EXISTS opportunity_tags_write_policy ON public.opportunity_tags;
DROP POLICY IF EXISTS opportunity_tags_insert_policy ON public.opportunity_tags;
DROP POLICY IF EXISTS opportunity_tags_update_policy ON public.opportunity_tags;
DROP POLICY IF EXISTS opportunity_tags_delete_policy ON public.opportunity_tags;

CREATE POLICY opportunity_tags_insert_policy ON public.opportunity_tags
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
    OR EXISTS (
      SELECT 1 FROM public.opportunities o
      WHERE o.id = opportunity_tags.opportunity_id
        AND o.organization_id IS NOT NULL
        AND o.status IN ('draft', 'pending_review', 'changes_requested')
        AND public.is_active_org_member(o.organization_id, ARRAY['owner', 'admin', 'editor'])
    )
  );

CREATE POLICY opportunity_tags_update_policy ON public.opportunity_tags
  FOR UPDATE TO authenticated
  USING (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
    OR EXISTS (
      SELECT 1 FROM public.opportunities o
      WHERE o.id = opportunity_tags.opportunity_id
        AND o.organization_id IS NOT NULL
        AND o.status IN ('draft', 'pending_review', 'changes_requested')
        AND public.is_active_org_member(o.organization_id, ARRAY['owner', 'admin', 'editor'])
    )
  )
  WITH CHECK (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
    OR EXISTS (
      SELECT 1 FROM public.opportunities o
      WHERE o.id = opportunity_tags.opportunity_id
        AND o.organization_id IS NOT NULL
        AND o.status IN ('draft', 'pending_review', 'changes_requested')
        AND public.is_active_org_member(o.organization_id, ARRAY['owner', 'admin', 'editor'])
    )
  );

CREATE POLICY opportunity_tags_delete_policy ON public.opportunity_tags
  FOR DELETE TO authenticated
  USING (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
    OR EXISTS (
      SELECT 1 FROM public.opportunities o
      WHERE o.id = opportunity_tags.opportunity_id
        AND o.organization_id IS NOT NULL
        AND o.status IN ('draft', 'pending_review', 'changes_requested')
        AND public.is_active_org_member(o.organization_id, ARRAY['owner', 'admin', 'editor'])
    )
  );

DROP POLICY IF EXISTS opportunity_cycles_write_policy ON public.opportunity_cycles;
DROP POLICY IF EXISTS opportunity_cycles_insert_policy ON public.opportunity_cycles;
DROP POLICY IF EXISTS opportunity_cycles_update_policy ON public.opportunity_cycles;
DROP POLICY IF EXISTS opportunity_cycles_delete_policy ON public.opportunity_cycles;

CREATE POLICY opportunity_cycles_insert_policy ON public.opportunity_cycles
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']));

CREATE POLICY opportunity_cycles_update_policy ON public.opportunity_cycles
  FOR UPDATE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']))
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']));

CREATE POLICY opportunity_cycles_delete_policy ON public.opportunity_cycles
  FOR DELETE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

DROP POLICY IF EXISTS opportunity_freshness_write_policy ON public.opportunity_freshness;
DROP POLICY IF EXISTS opportunity_freshness_insert_policy ON public.opportunity_freshness;
DROP POLICY IF EXISTS opportunity_freshness_update_policy ON public.opportunity_freshness;
DROP POLICY IF EXISTS opportunity_freshness_delete_policy ON public.opportunity_freshness;

CREATE POLICY opportunity_freshness_insert_policy ON public.opportunity_freshness
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']));

CREATE POLICY opportunity_freshness_update_policy ON public.opportunity_freshness
  FOR UPDATE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']))
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']));

CREATE POLICY opportunity_freshness_delete_policy ON public.opportunity_freshness
  FOR DELETE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

REVOKE INSERT, UPDATE, DELETE ON TABLE public.opportunity_change_history FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Ingestion, Extraction, Verification & Moderation Policies: Replace Unsafe
--    FOR ALL Policies Granting DELETE to Read-Only / Reviewer Roles (SB-CRIT-04)
-- -----------------------------------------------------------------------------

-- 4a. public.moderation_queue & public.moderation_decisions (0009)
REVOKE DELETE ON TABLE public.moderation_decisions FROM PUBLIC, anon, authenticated;
REVOKE UPDATE ON TABLE public.moderation_decisions FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS moderation_queue_write_policy ON public.moderation_queue;
DROP POLICY IF EXISTS moderation_queue_insert_policy ON public.moderation_queue;
DROP POLICY IF EXISTS moderation_queue_update_policy ON public.moderation_queue;
DROP POLICY IF EXISTS moderation_queue_delete_policy ON public.moderation_queue;

CREATE POLICY moderation_queue_insert_policy ON public.moderation_queue
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer'])
  );

CREATE POLICY moderation_queue_update_policy ON public.moderation_queue
  FOR UPDATE TO authenticated
  USING (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer'])
  )
  WITH CHECK (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer'])
  );

CREATE POLICY moderation_queue_delete_policy ON public.moderation_queue
  FOR DELETE TO authenticated
  USING (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
  );

-- 4b. public.source_connector_configs (0012: verification_reviewer could DELETE via FOR ALL)
REVOKE ALL PRIVILEGES ON TABLE public.source_connector_configs FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.source_connector_configs TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.source_connector_configs TO service_role;

DROP POLICY IF EXISTS source_connector_configs_admin_policy ON public.source_connector_configs;
DROP POLICY IF EXISTS source_connector_configs_select_policy ON public.source_connector_configs;
DROP POLICY IF EXISTS source_connector_configs_insert_policy ON public.source_connector_configs;
DROP POLICY IF EXISTS source_connector_configs_update_policy ON public.source_connector_configs;
DROP POLICY IF EXISTS source_connector_configs_delete_policy ON public.source_connector_configs;

CREATE POLICY source_connector_configs_select_policy ON public.source_connector_configs
  FOR SELECT TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'verification_reviewer']));

CREATE POLICY source_connector_configs_insert_policy ON public.source_connector_configs
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

CREATE POLICY source_connector_configs_update_policy ON public.source_connector_configs
  FOR UPDATE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']))
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

CREATE POLICY source_connector_configs_delete_policy ON public.source_connector_configs
  FOR DELETE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

-- 4c. public.source_sync_jobs (0012: verification_reviewer & support_readonly could DELETE via FOR ALL)
REVOKE ALL PRIVILEGES ON TABLE public.source_sync_jobs FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.source_sync_jobs TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.source_sync_jobs TO service_role;

DROP POLICY IF EXISTS source_sync_jobs_admin_policy ON public.source_sync_jobs;
DROP POLICY IF EXISTS source_sync_jobs_select_policy ON public.source_sync_jobs;
DROP POLICY IF EXISTS source_sync_jobs_insert_policy ON public.source_sync_jobs;
DROP POLICY IF EXISTS source_sync_jobs_update_policy ON public.source_sync_jobs;
DROP POLICY IF EXISTS source_sync_jobs_delete_policy ON public.source_sync_jobs;

CREATE POLICY source_sync_jobs_select_policy ON public.source_sync_jobs
  FOR SELECT TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly']));

CREATE POLICY source_sync_jobs_insert_policy ON public.source_sync_jobs
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']));

CREATE POLICY source_sync_jobs_update_policy ON public.source_sync_jobs
  FOR UPDATE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']))
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']));

CREATE POLICY source_sync_jobs_delete_policy ON public.source_sync_jobs
  FOR DELETE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

-- 4d. public.source_sync_checkpoints (0012: moderator & support_readonly could DELETE via FOR ALL)
REVOKE ALL PRIVILEGES ON TABLE public.source_sync_checkpoints FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.source_sync_checkpoints TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.source_sync_checkpoints TO service_role;

DROP POLICY IF EXISTS source_sync_checkpoints_admin_policy ON public.source_sync_checkpoints;
DROP POLICY IF EXISTS source_sync_checkpoints_select_policy ON public.source_sync_checkpoints;
DROP POLICY IF EXISTS source_sync_checkpoints_insert_policy ON public.source_sync_checkpoints;
DROP POLICY IF EXISTS source_sync_checkpoints_update_policy ON public.source_sync_checkpoints;
DROP POLICY IF EXISTS source_sync_checkpoints_delete_policy ON public.source_sync_checkpoints;

CREATE POLICY source_sync_checkpoints_select_policy ON public.source_sync_checkpoints
  FOR SELECT TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'support_readonly']));

CREATE POLICY source_sync_checkpoints_insert_policy ON public.source_sync_checkpoints
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

CREATE POLICY source_sync_checkpoints_update_policy ON public.source_sync_checkpoints
  FOR UPDATE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']))
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

CREATE POLICY source_sync_checkpoints_delete_policy ON public.source_sync_checkpoints
  FOR DELETE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

-- 4e. public.source_raw_records (0012: verification_reviewer & support_readonly could DELETE via FOR ALL)
REVOKE ALL PRIVILEGES ON TABLE public.source_raw_records FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.source_raw_records TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.source_raw_records TO service_role;

DROP POLICY IF EXISTS source_raw_records_admin_policy ON public.source_raw_records;
DROP POLICY IF EXISTS source_raw_records_select_policy ON public.source_raw_records;
DROP POLICY IF EXISTS source_raw_records_insert_policy ON public.source_raw_records;
DROP POLICY IF EXISTS source_raw_records_update_policy ON public.source_raw_records;
DROP POLICY IF EXISTS source_raw_records_delete_policy ON public.source_raw_records;

CREATE POLICY source_raw_records_select_policy ON public.source_raw_records
  FOR SELECT TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly']));

CREATE POLICY source_raw_records_insert_policy ON public.source_raw_records
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']));

CREATE POLICY source_raw_records_update_policy ON public.source_raw_records
  FOR UPDATE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']))
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']));

CREATE POLICY source_raw_records_delete_policy ON public.source_raw_records
  FOR DELETE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

-- 4f. public.ingestion_review_items (0012: support_readonly could DELETE via FOR ALL)
REVOKE ALL PRIVILEGES ON TABLE public.ingestion_review_items FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ingestion_review_items TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.ingestion_review_items TO service_role;

DROP POLICY IF EXISTS ingestion_review_items_admin_policy ON public.ingestion_review_items;
DROP POLICY IF EXISTS ingestion_review_items_select_policy ON public.ingestion_review_items;
DROP POLICY IF EXISTS ingestion_review_items_insert_policy ON public.ingestion_review_items;
DROP POLICY IF EXISTS ingestion_review_items_update_policy ON public.ingestion_review_items;
DROP POLICY IF EXISTS ingestion_review_items_delete_policy ON public.ingestion_review_items;

CREATE POLICY ingestion_review_items_select_policy ON public.ingestion_review_items
  FOR SELECT TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly']));

CREATE POLICY ingestion_review_items_insert_policy ON public.ingestion_review_items
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']));

CREATE POLICY ingestion_review_items_update_policy ON public.ingestion_review_items
  FOR UPDATE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']))
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']));

CREATE POLICY ingestion_review_items_delete_policy ON public.ingestion_review_items
  FOR DELETE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

-- 4g. public.opportunity_provenance (0012: replace FOR ALL write policy with explicit INSERT/UPDATE/DELETE)
REVOKE INSERT, UPDATE, DELETE ON TABLE public.opportunity_provenance FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.opportunity_provenance TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.opportunity_provenance TO service_role;

DROP POLICY IF EXISTS opportunity_provenance_write_admin ON public.opportunity_provenance;
DROP POLICY IF EXISTS opportunity_provenance_insert_admin ON public.opportunity_provenance;
DROP POLICY IF EXISTS opportunity_provenance_update_admin ON public.opportunity_provenance;
DROP POLICY IF EXISTS opportunity_provenance_delete_admin ON public.opportunity_provenance;

CREATE POLICY opportunity_provenance_insert_admin ON public.opportunity_provenance
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']));

CREATE POLICY opportunity_provenance_update_admin ON public.opportunity_provenance
  FOR UPDATE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']))
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']));

CREATE POLICY opportunity_provenance_delete_admin ON public.opportunity_provenance
  FOR DELETE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

-- 4h. public.source_extraction_cache & public.opportunity_cross_source_links (0013)
REVOKE ALL PRIVILEGES ON TABLE public.source_extraction_cache FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.source_extraction_cache TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.source_extraction_cache TO service_role;

DROP POLICY IF EXISTS source_extraction_cache_admin_policy ON public.source_extraction_cache;
DROP POLICY IF EXISTS source_extraction_cache_select_policy ON public.source_extraction_cache;
DROP POLICY IF EXISTS source_extraction_cache_insert_policy ON public.source_extraction_cache;
DROP POLICY IF EXISTS source_extraction_cache_update_policy ON public.source_extraction_cache;
DROP POLICY IF EXISTS source_extraction_cache_delete_policy ON public.source_extraction_cache;

CREATE POLICY source_extraction_cache_select_policy ON public.source_extraction_cache
  FOR SELECT TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly']));

CREATE POLICY source_extraction_cache_insert_policy ON public.source_extraction_cache
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']));

CREATE POLICY source_extraction_cache_update_policy ON public.source_extraction_cache
  FOR UPDATE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']))
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']));

CREATE POLICY source_extraction_cache_delete_policy ON public.source_extraction_cache
  FOR DELETE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

REVOKE INSERT, UPDATE, DELETE ON TABLE public.opportunity_cross_source_links FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.opportunity_cross_source_links TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.opportunity_cross_source_links TO service_role;

DROP POLICY IF EXISTS opportunity_cross_source_links_write_admin ON public.opportunity_cross_source_links;
DROP POLICY IF EXISTS opportunity_cross_source_links_insert_admin ON public.opportunity_cross_source_links;
DROP POLICY IF EXISTS opportunity_cross_source_links_update_admin ON public.opportunity_cross_source_links;
DROP POLICY IF EXISTS opportunity_cross_source_links_delete_admin ON public.opportunity_cross_source_links;

CREATE POLICY opportunity_cross_source_links_insert_admin ON public.opportunity_cross_source_links
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']));

CREATE POLICY opportunity_cross_source_links_update_admin ON public.opportunity_cross_source_links
  FOR UPDATE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']))
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']));

CREATE POLICY opportunity_cross_source_links_delete_admin ON public.opportunity_cross_source_links
  FOR DELETE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

-- 4i. public.opportunity_link_verifications & public.opportunity_quality_assessments (0014)
REVOKE ALL PRIVILEGES ON TABLE public.opportunity_link_verifications, public.opportunity_quality_assessments FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.opportunity_link_verifications, public.opportunity_quality_assessments TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.opportunity_link_verifications, public.opportunity_quality_assessments TO service_role;

DROP POLICY IF EXISTS opportunity_link_verifications_admin_all ON public.opportunity_link_verifications;
DROP POLICY IF EXISTS opportunity_link_verifications_select_policy ON public.opportunity_link_verifications;
DROP POLICY IF EXISTS opportunity_link_verifications_insert_policy ON public.opportunity_link_verifications;
DROP POLICY IF EXISTS opportunity_link_verifications_update_policy ON public.opportunity_link_verifications;
DROP POLICY IF EXISTS opportunity_link_verifications_delete_policy ON public.opportunity_link_verifications;

CREATE POLICY opportunity_link_verifications_select_policy ON public.opportunity_link_verifications
  FOR SELECT TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly']));

CREATE POLICY opportunity_link_verifications_insert_policy ON public.opportunity_link_verifications
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']));

CREATE POLICY opportunity_link_verifications_update_policy ON public.opportunity_link_verifications
  FOR UPDATE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']))
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']));

CREATE POLICY opportunity_link_verifications_delete_policy ON public.opportunity_link_verifications
  FOR DELETE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

DROP POLICY IF EXISTS opportunity_quality_assessments_admin_all ON public.opportunity_quality_assessments;
DROP POLICY IF EXISTS opportunity_quality_assessments_select_policy ON public.opportunity_quality_assessments;
DROP POLICY IF EXISTS opportunity_quality_assessments_insert_policy ON public.opportunity_quality_assessments;
DROP POLICY IF EXISTS opportunity_quality_assessments_update_policy ON public.opportunity_quality_assessments;
DROP POLICY IF EXISTS opportunity_quality_assessments_delete_policy ON public.opportunity_quality_assessments;

CREATE POLICY opportunity_quality_assessments_select_policy ON public.opportunity_quality_assessments
  FOR SELECT TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly']));

CREATE POLICY opportunity_quality_assessments_insert_policy ON public.opportunity_quality_assessments
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']));

CREATE POLICY opportunity_quality_assessments_update_policy ON public.opportunity_quality_assessments
  FOR UPDATE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']))
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']));

CREATE POLICY opportunity_quality_assessments_delete_policy ON public.opportunity_quality_assessments
  FOR DELETE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

-- 4j. Revoke destructive UPDATE/DELETE privileges on server-owned & audit tables from client roles
REVOKE UPDATE, DELETE ON TABLE public.source_audit_history FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON TABLE
  public.analytics_daily_aggregates,
  public.organization_analytics,
  public.notification_outbox,
  public.notification_delivery_attempts,
  public.worker_runs,
  public.worker_dead_letters,
  public.scheduled_tasks,
  public.notification_webhook_logs
FROM PUBLIC, anon, authenticated;

COMMIT;
