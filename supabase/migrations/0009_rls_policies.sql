-- =============================================================================
-- Migration: 0009_rls_policies.sql
-- Domain: Row-Level Security (RLS) Enablement, RBAC SQL Helpers & Policies
-- Covers all 38 domain tables across public, student, organizer, and admin roles.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. SQL RBAC Helper Functions (SECURITY DEFINER with pinned search_path)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_active_platform_admin(allowed_roles TEXT[] DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.platform_admins pa
        WHERE pa.firebase_uid = public.app_current_firebase_uid()
          AND pa.status = 'active'
          AND (allowed_roles IS NULL OR pa.admin_role = ANY(allowed_roles))
    );
$$;

CREATE OR REPLACE FUNCTION public.is_active_org_member(target_org_id TEXT, allowed_roles TEXT[] DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.organization_memberships om
        WHERE om.organization_id = target_org_id
          AND om.firebase_uid = public.app_current_firebase_uid()
          AND om.status = 'active'
          AND (allowed_roles IS NULL OR om.org_role = ANY(allowed_roles))
    );
$$;

CREATE OR REPLACE FUNCTION public.is_active_student_account()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.firebase_uid = public.app_current_firebase_uid()
          AND p.account_status = 'active'
    );
$$;

-- -----------------------------------------------------------------------------
-- 2. Enable & Force Row-Level Security on All 38 Domain Tables
-- -----------------------------------------------------------------------------

DO $$
DECLARE
    tbl TEXT;
    all_tables TEXT[] := ARRAY[
        'profiles',
        'user_preferences',
        'user_notification_preferences',
        'user_data_exports',
        'account_deletion_jobs',
        'organizations',
        'organization_memberships',
        'organization_invitations',
        'organization_verification_records',
        'organization_verification_documents',
        'organization_activity_events',
        'opportunity_categories',
        'opportunity_sources',
        'opportunities',
        'opportunity_eligibility',
        'opportunity_tags',
        'opportunity_cycles',
        'opportunity_freshness',
        'opportunity_change_history',
        'applications',
        'application_status_history',
        'application_notes',
        'application_reminders',
        'saved_opportunities',
        'collections',
        'collection_items',
        'campaigns',
        'campaign_opportunities',
        'opportunity_submissions',
        'submission_review_history',
        'platform_admins',
        'moderation_queue',
        'moderation_decisions',
        'admin_audit_events',
        'organization_audit_events',
        'analytics_events',
        'analytics_daily_aggregates',
        'organization_analytics',
        'notification_outbox',
        'notification_delivery_attempts',
        'worker_runs',
        'worker_dead_letters',
        'scheduled_tasks'
    ];
BEGIN
    FOREACH tbl IN ARRAY all_tables LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
        EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY;', tbl);
    END LOOP;
END
$$;

-- -----------------------------------------------------------------------------
-- 3. Grant Base Table Privileges to Roles (RLS Enforces Row-Level Filtering)
-- -----------------------------------------------------------------------------

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;

-- Public read tables for anon + authenticated
GRANT SELECT ON
    public.opportunity_categories,
    public.opportunities,
    public.opportunity_eligibility,
    public.opportunity_tags,
    public.opportunity_cycles,
    public.opportunity_freshness,
    public.organizations
TO anon, authenticated;

-- Authenticated role table grants (governed strictly by RLS policies below)
GRANT SELECT, INSERT, UPDATE, DELETE ON
    public.profiles,
    public.user_preferences,
    public.user_notification_preferences,
    public.user_data_exports,
    public.account_deletion_jobs,
    public.organizations,
    public.organization_memberships,
    public.organization_invitations,
    public.organization_verification_records,
    public.organization_verification_documents,
    public.organization_activity_events,
    public.opportunity_sources,
    public.opportunities,
    public.opportunity_eligibility,
    public.opportunity_tags,
    public.opportunity_cycles,
    public.opportunity_freshness,
    public.opportunity_change_history,
    public.applications,
    public.application_status_history,
    public.application_notes,
    public.application_reminders,
    public.saved_opportunities,
    public.collections,
    public.collection_items,
    public.campaigns,
    public.campaign_opportunities,
    public.opportunity_submissions,
    public.submission_review_history,
    public.platform_admins,
    public.moderation_queue,
    public.moderation_decisions,
    public.analytics_events,
    public.analytics_daily_aggregates,
    public.organization_analytics,
    public.notification_outbox,
    public.notification_delivery_attempts,
    public.worker_runs,
    public.worker_dead_letters,
    public.scheduled_tasks
TO authenticated;

-- Immutable Audit Tables: SELECT + INSERT only (NO UPDATE OR DELETE for anon/authenticated)
REVOKE UPDATE, DELETE ON public.admin_audit_events, public.organization_audit_events FROM anon, authenticated;
GRANT SELECT, INSERT ON public.admin_audit_events, public.organization_audit_events TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. Identity & Profiles Policies
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS profiles_select_policy ON public.profiles;
CREATE POLICY profiles_select_policy ON public.profiles
    FOR SELECT TO authenticated
    USING (
        firebase_uid = public.app_current_firebase_uid()
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly'])
    );

DROP POLICY IF EXISTS profiles_insert_self_policy ON public.profiles;
CREATE POLICY profiles_insert_self_policy ON public.profiles
    FOR INSERT TO authenticated
    WITH CHECK (
        firebase_uid = public.app_current_firebase_uid()
        AND primary_role IN ('student', 'organizer')
        AND account_status = 'active'
    );

DROP POLICY IF EXISTS profiles_update_self_policy ON public.profiles;
CREATE POLICY profiles_update_self_policy ON public.profiles
    FOR UPDATE TO authenticated
    USING (
        (firebase_uid = public.app_current_firebase_uid() AND account_status = 'active')
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
    )
    WITH CHECK (
        -- Non-admins cannot self-escalate primary_role to admin or reactivate suspended accounts
        public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
        OR (
            firebase_uid = public.app_current_firebase_uid()
            AND primary_role IN ('student', 'organizer')
            AND account_status = 'active'
        )
    );

-- user_preferences
DROP POLICY IF EXISTS user_preferences_self_policy ON public.user_preferences;
CREATE POLICY user_preferences_self_policy ON public.user_preferences
    FOR ALL TO authenticated
    USING (
        (firebase_uid = public.app_current_firebase_uid() AND public.is_active_student_account())
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
    )
    WITH CHECK (
        firebase_uid = public.app_current_firebase_uid() AND public.is_active_student_account()
    );

-- user_notification_preferences
DROP POLICY IF EXISTS user_notification_preferences_self_policy ON public.user_notification_preferences;
CREATE POLICY user_notification_preferences_self_policy ON public.user_notification_preferences
    FOR ALL TO authenticated
    USING (
        (firebase_uid = public.app_current_firebase_uid() AND public.is_active_student_account())
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
    )
    WITH CHECK (
        firebase_uid = public.app_current_firebase_uid() AND public.is_active_student_account()
    );

-- user_data_exports
DROP POLICY IF EXISTS user_data_exports_select_policy ON public.user_data_exports;
CREATE POLICY user_data_exports_select_policy ON public.user_data_exports
    FOR SELECT TO authenticated
    USING (
        firebase_uid = public.app_current_firebase_uid()
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
    );

DROP POLICY IF EXISTS user_data_exports_insert_policy ON public.user_data_exports;
CREATE POLICY user_data_exports_insert_policy ON public.user_data_exports
    FOR INSERT TO authenticated
    WITH CHECK (
        firebase_uid = public.app_current_firebase_uid() AND public.is_active_student_account()
    );

-- account_deletion_jobs
DROP POLICY IF EXISTS account_deletion_jobs_select_policy ON public.account_deletion_jobs;
CREATE POLICY account_deletion_jobs_select_policy ON public.account_deletion_jobs
    FOR SELECT TO authenticated
    USING (
        firebase_uid = public.app_current_firebase_uid()
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
    );

DROP POLICY IF EXISTS account_deletion_jobs_insert_policy ON public.account_deletion_jobs;
CREATE POLICY account_deletion_jobs_insert_policy ON public.account_deletion_jobs
    FOR INSERT TO authenticated
    WITH CHECK (
        firebase_uid = public.app_current_firebase_uid()
    );

-- -----------------------------------------------------------------------------
-- 5. Student Private Workspace Policies (Applications, Notes, Reminders, Saved, Collections)
--    Zero access for Organizers (even on opportunities owned by that organizer!)
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS applications_student_policy ON public.applications;
CREATE POLICY applications_student_policy ON public.applications
    FOR ALL TO authenticated
    USING (
        (student_uid = public.app_current_firebase_uid() AND public.is_active_student_account())
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
    )
    WITH CHECK (
        student_uid = public.app_current_firebase_uid() AND public.is_active_student_account()
    );

DROP POLICY IF EXISTS application_status_history_student_policy ON public.application_status_history;
CREATE POLICY application_status_history_student_policy ON public.application_status_history
    FOR ALL TO authenticated
    USING (
        (student_uid = public.app_current_firebase_uid() AND public.is_active_student_account())
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
    )
    WITH CHECK (
        student_uid = public.app_current_firebase_uid() AND public.is_active_student_account()
    );

DROP POLICY IF EXISTS application_notes_student_policy ON public.application_notes;
CREATE POLICY application_notes_student_policy ON public.application_notes
    FOR ALL TO authenticated
    USING (
        (student_uid = public.app_current_firebase_uid() AND public.is_active_student_account())
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
    )
    WITH CHECK (
        student_uid = public.app_current_firebase_uid() AND public.is_active_student_account()
    );

DROP POLICY IF EXISTS application_reminders_student_policy ON public.application_reminders;
CREATE POLICY application_reminders_student_policy ON public.application_reminders
    FOR ALL TO authenticated
    USING (
        (student_uid = public.app_current_firebase_uid() AND public.is_active_student_account())
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
    )
    WITH CHECK (
        student_uid = public.app_current_firebase_uid() AND public.is_active_student_account()
    );

DROP POLICY IF EXISTS saved_opportunities_student_policy ON public.saved_opportunities;
CREATE POLICY saved_opportunities_student_policy ON public.saved_opportunities
    FOR ALL TO authenticated
    USING (
        (student_uid = public.app_current_firebase_uid() AND public.is_active_student_account())
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
    )
    WITH CHECK (
        student_uid = public.app_current_firebase_uid() AND public.is_active_student_account()
    );

DROP POLICY IF EXISTS collections_select_policy ON public.collections;
CREATE POLICY collections_select_policy ON public.collections
    FOR SELECT TO authenticated
    USING (
        visibility = 'public'
        OR (student_uid = public.app_current_firebase_uid() AND public.is_active_student_account())
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
    );

DROP POLICY IF EXISTS collections_write_policy ON public.collections;
CREATE POLICY collections_write_policy ON public.collections
    FOR INSERT TO authenticated
    WITH CHECK (
        student_uid = public.app_current_firebase_uid() AND public.is_active_student_account()
    );

DROP POLICY IF EXISTS collections_update_policy ON public.collections;
CREATE POLICY collections_update_policy ON public.collections
    FOR UPDATE TO authenticated
    USING (student_uid = public.app_current_firebase_uid() AND public.is_active_student_account())
    WITH CHECK (student_uid = public.app_current_firebase_uid() AND public.is_active_student_account());

DROP POLICY IF EXISTS collections_delete_policy ON public.collections;
CREATE POLICY collections_delete_policy ON public.collections
    FOR DELETE TO authenticated
    USING (student_uid = public.app_current_firebase_uid() AND public.is_active_student_account());

DROP POLICY IF EXISTS collection_items_policy ON public.collection_items;
CREATE POLICY collection_items_policy ON public.collection_items
    FOR ALL TO authenticated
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
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.collections c
            WHERE c.id = collection_items.collection_id
              AND c.student_uid = public.app_current_firebase_uid()
              AND public.is_active_student_account()
        )
    );

-- -----------------------------------------------------------------------------
-- 6. Organizations, Memberships, Verification & Invitations Policies
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS organizations_select_policy ON public.organizations;
CREATE POLICY organizations_select_policy ON public.organizations
    FOR SELECT TO anon, authenticated
    USING (
        (verification_status = 'verified' AND status = 'active')
        OR public.is_active_org_member(id, NULL)
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly'])
    );

DROP POLICY IF EXISTS organizations_insert_policy ON public.organizations;
CREATE POLICY organizations_insert_policy ON public.organizations
    FOR INSERT TO authenticated
    WITH CHECK (
        created_by_uid = public.app_current_firebase_uid()
        AND public.is_active_student_account()
        AND verification_status IN ('unverified', 'pending_review')
    );

DROP POLICY IF EXISTS organizations_update_policy ON public.organizations;
CREATE POLICY organizations_update_policy ON public.organizations
    FOR UPDATE TO authenticated
    USING (
        public.is_active_org_member(id, ARRAY['owner', 'admin'])
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'verification_reviewer'])
    )
    WITH CHECK (
        -- Organizers cannot self-verify their own organization; only platform admins/verification_reviewers can set verification_status = 'verified'
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'verification_reviewer'])
        OR (
            public.is_active_org_member(id, ARRAY['owner', 'admin'])
            AND verification_status IN ('unverified', 'pending_review')
        )
    );

-- organization_memberships
DROP POLICY IF EXISTS org_memberships_select_policy ON public.organization_memberships;
CREATE POLICY org_memberships_select_policy ON public.organization_memberships
    FOR SELECT TO authenticated
    USING (
        firebase_uid = public.app_current_firebase_uid()
        OR public.is_active_org_member(organization_id, NULL)
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly'])
    );

DROP POLICY IF EXISTS org_memberships_write_policy ON public.organization_memberships;
CREATE POLICY org_memberships_write_policy ON public.organization_memberships
    FOR ALL TO authenticated
    USING (
        public.is_active_org_member(organization_id, ARRAY['owner', 'admin'])
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
    )
    WITH CHECK (
        public.is_active_org_member(organization_id, ARRAY['owner', 'admin'])
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
    );

-- organization_invitations
DROP POLICY IF EXISTS org_invitations_policy ON public.organization_invitations;
CREATE POLICY org_invitations_policy ON public.organization_invitations
    FOR ALL TO authenticated
    USING (
        public.is_active_org_member(organization_id, ARRAY['owner', 'admin'])
        OR lower(invited_email) = lower(coalesce(public.app_current_user_email(), ''))
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
    )
    WITH CHECK (
        public.is_active_org_member(organization_id, ARRAY['owner', 'admin'])
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
    );

-- organization_verification_records
DROP POLICY IF EXISTS org_verification_records_select_policy ON public.organization_verification_records;
CREATE POLICY org_verification_records_select_policy ON public.organization_verification_records
    FOR SELECT TO authenticated
    USING (
        public.is_active_org_member(organization_id, ARRAY['owner', 'admin', 'editor', 'viewer'])
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'verification_reviewer', 'support_readonly'])
    );

DROP POLICY IF EXISTS org_verification_records_insert_policy ON public.organization_verification_records;
CREATE POLICY org_verification_records_insert_policy ON public.organization_verification_records
    FOR INSERT TO authenticated
    WITH CHECK (
        (
            public.is_active_org_member(organization_id, ARRAY['owner', 'admin'])
            AND status = 'pending_review'
            AND reviewed_by_uid IS NULL
        )
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'verification_reviewer'])
    );

DROP POLICY IF EXISTS org_verification_records_update_policy ON public.organization_verification_records;
CREATE POLICY org_verification_records_update_policy ON public.organization_verification_records
    FOR UPDATE TO authenticated
    USING (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'verification_reviewer'])
    )
    WITH CHECK (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'verification_reviewer'])
    );

-- organization_verification_documents (Strictly restricted to Org Owner/Admin & Verification Admins)
DROP POLICY IF EXISTS org_verification_docs_select_policy ON public.organization_verification_documents;
CREATE POLICY org_verification_docs_select_policy ON public.organization_verification_documents
    FOR SELECT TO authenticated
    USING (
        public.is_active_org_member(organization_id, ARRAY['owner', 'admin'])
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'verification_reviewer'])
    );

DROP POLICY IF EXISTS org_verification_docs_insert_policy ON public.organization_verification_documents;
CREATE POLICY org_verification_docs_insert_policy ON public.organization_verification_documents
    FOR INSERT TO authenticated
    WITH CHECK (
        public.is_active_org_member(organization_id, ARRAY['owner', 'admin'])
        AND uploaded_by_uid = public.app_current_firebase_uid()
    );

-- organization_activity_events
DROP POLICY IF EXISTS org_activity_events_select_policy ON public.organization_activity_events;
CREATE POLICY org_activity_events_select_policy ON public.organization_activity_events
    FOR SELECT TO authenticated
    USING (
        public.is_active_org_member(organization_id, NULL)
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'support_readonly'])
    );

DROP POLICY IF EXISTS org_activity_events_insert_policy ON public.organization_activity_events;
CREATE POLICY org_activity_events_insert_policy ON public.organization_activity_events
    FOR INSERT TO authenticated
    WITH CHECK (
        public.is_active_org_member(organization_id, ARRAY['owner', 'admin', 'editor'])
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
    );

-- -----------------------------------------------------------------------------
-- 7. Opportunities & Public Catalog Policies
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS opportunity_categories_select_policy ON public.opportunity_categories;
CREATE POLICY opportunity_categories_select_policy ON public.opportunity_categories
    FOR SELECT TO anon, authenticated
    USING (TRUE);

DROP POLICY IF EXISTS opportunity_categories_admin_write_policy ON public.opportunity_categories;
CREATE POLICY opportunity_categories_admin_write_policy ON public.opportunity_categories
    FOR ALL TO authenticated
    USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']))
    WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

-- opportunities: Public/Anon/Students ONLY see published, verified, non-expired listings!
DROP POLICY IF EXISTS opportunities_select_policy ON public.opportunities;
CREATE POLICY opportunities_select_policy ON public.opportunities
    FOR SELECT TO anon, authenticated
    USING (
        (
            status = 'published'
            AND verification_state = 'verified'
            AND is_verified = TRUE
            AND deadline_state <> 'expired'
        )
        OR (organization_id IS NOT NULL AND public.is_active_org_member(organization_id, NULL))
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly'])
    );

DROP POLICY IF EXISTS opportunities_insert_policy ON public.opportunities;
CREATE POLICY opportunities_insert_policy ON public.opportunities
    FOR INSERT TO authenticated
    WITH CHECK (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
        OR (
            organization_id IS NOT NULL
            AND public.is_active_org_member(organization_id, ARRAY['owner', 'admin', 'editor'])
            AND status IN ('draft', 'pending_review', 'changes_requested')
            AND is_verified = FALSE
            AND verification_state = 'unverified'
        )
    );

DROP POLICY IF EXISTS opportunities_update_policy ON public.opportunities;
CREATE POLICY opportunities_update_policy ON public.opportunities
    FOR UPDATE TO authenticated
    USING (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
        OR (organization_id IS NOT NULL AND public.is_active_org_member(organization_id, ARRAY['owner', 'admin', 'editor']))
    )
    WITH CHECK (
        -- Organizers cannot directly set status = 'published' or is_verified = true; only admins/moderators can publish
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
        OR (
            organization_id IS NOT NULL
            AND public.is_active_org_member(organization_id, ARRAY['owner', 'admin', 'editor'])
            AND status IN ('draft', 'pending_review', 'changes_requested', 'archived')
            AND is_verified = FALSE
        )
    );

DROP POLICY IF EXISTS opportunities_delete_policy ON public.opportunities;
CREATE POLICY opportunities_delete_policy ON public.opportunities
    FOR DELETE TO authenticated
    USING (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
    );

-- Companion opportunity tables (eligibility, tags, cycles, freshness, sources, change_history)
DROP POLICY IF EXISTS opportunity_eligibility_select_policy ON public.opportunity_eligibility;
CREATE POLICY opportunity_eligibility_select_policy ON public.opportunity_eligibility
    FOR SELECT TO anon, authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.opportunities o
            WHERE o.id = opportunity_eligibility.opportunity_id
        )
    );

DROP POLICY IF EXISTS opportunity_eligibility_write_policy ON public.opportunity_eligibility;
CREATE POLICY opportunity_eligibility_write_policy ON public.opportunity_eligibility
    FOR ALL TO authenticated
    USING (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
        OR EXISTS (
            SELECT 1 FROM public.opportunities o
            WHERE o.id = opportunity_eligibility.opportunity_id
              AND o.organization_id IS NOT NULL
              AND public.is_active_org_member(o.organization_id, ARRAY['owner', 'admin', 'editor'])
        )
    )
    WITH CHECK (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
        OR EXISTS (
            SELECT 1 FROM public.opportunities o
            WHERE o.id = opportunity_eligibility.opportunity_id
              AND o.organization_id IS NOT NULL
              AND public.is_active_org_member(o.organization_id, ARRAY['owner', 'admin', 'editor'])
        )
    );

DROP POLICY IF EXISTS opportunity_tags_select_policy ON public.opportunity_tags;
CREATE POLICY opportunity_tags_select_policy ON public.opportunity_tags
    FOR SELECT TO anon, authenticated
    USING (
        EXISTS (SELECT 1 FROM public.opportunities o WHERE o.id = opportunity_tags.opportunity_id)
    );

DROP POLICY IF EXISTS opportunity_tags_write_policy ON public.opportunity_tags;
CREATE POLICY opportunity_tags_write_policy ON public.opportunity_tags
    FOR ALL TO authenticated
    USING (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
        OR EXISTS (
            SELECT 1 FROM public.opportunities o
            WHERE o.id = opportunity_tags.opportunity_id
              AND o.organization_id IS NOT NULL
              AND public.is_active_org_member(o.organization_id, ARRAY['owner', 'admin', 'editor'])
        )
    )
    WITH CHECK (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
        OR EXISTS (
            SELECT 1 FROM public.opportunities o
            WHERE o.id = opportunity_tags.opportunity_id
              AND o.organization_id IS NOT NULL
              AND public.is_active_org_member(o.organization_id, ARRAY['owner', 'admin', 'editor'])
        )
    );

DROP POLICY IF EXISTS opportunity_cycles_select_policy ON public.opportunity_cycles;
CREATE POLICY opportunity_cycles_select_policy ON public.opportunity_cycles
    FOR SELECT TO anon, authenticated
    USING (
        EXISTS (SELECT 1 FROM public.opportunities o WHERE o.id = opportunity_cycles.opportunity_id)
    );

DROP POLICY IF EXISTS opportunity_cycles_write_policy ON public.opportunity_cycles;
CREATE POLICY opportunity_cycles_write_policy ON public.opportunity_cycles
    FOR ALL TO authenticated
    USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']))
    WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']));

DROP POLICY IF EXISTS opportunity_freshness_select_policy ON public.opportunity_freshness;
CREATE POLICY opportunity_freshness_select_policy ON public.opportunity_freshness
    FOR SELECT TO anon, authenticated
    USING (
        EXISTS (SELECT 1 FROM public.opportunities o WHERE o.id = opportunity_freshness.opportunity_id)
    );

DROP POLICY IF EXISTS opportunity_freshness_write_policy ON public.opportunity_freshness;
CREATE POLICY opportunity_freshness_write_policy ON public.opportunity_freshness
    FOR ALL TO authenticated
    USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']))
    WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']));

DROP POLICY IF EXISTS opportunity_sources_policy ON public.opportunity_sources;
CREATE POLICY opportunity_sources_policy ON public.opportunity_sources
    FOR ALL TO authenticated
    USING (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly'])
        OR (organization_id IS NOT NULL AND public.is_active_org_member(organization_id, NULL))
    )
    WITH CHECK (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
        OR (organization_id IS NOT NULL AND public.is_active_org_member(organization_id, ARRAY['owner', 'admin', 'editor']))
    );

DROP POLICY IF EXISTS opportunity_change_history_policy ON public.opportunity_change_history;
CREATE POLICY opportunity_change_history_policy ON public.opportunity_change_history
    FOR SELECT TO authenticated
    USING (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly'])
        OR EXISTS (
            SELECT 1 FROM public.opportunities o
            WHERE o.id = opportunity_change_history.opportunity_id
              AND o.organization_id IS NOT NULL
              AND public.is_active_org_member(o.organization_id, NULL)
        )
    );

-- -----------------------------------------------------------------------------
-- 8. Campaigns & Opportunity Submissions Policies
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS campaigns_select_policy ON public.campaigns;
CREATE POLICY campaigns_select_policy ON public.campaigns
    FOR SELECT TO authenticated
    USING (
        public.is_active_org_member(organization_id, NULL)
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'support_readonly'])
    );

DROP POLICY IF EXISTS campaigns_write_policy ON public.campaigns;
CREATE POLICY campaigns_write_policy ON public.campaigns
    FOR ALL TO authenticated
    USING (
        public.is_active_org_member(organization_id, ARRAY['owner', 'admin', 'editor'])
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
    )
    WITH CHECK (
        public.is_active_org_member(organization_id, ARRAY['owner', 'admin', 'editor'])
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
    );

DROP POLICY IF EXISTS campaign_opportunities_policy ON public.campaign_opportunities;
CREATE POLICY campaign_opportunities_policy ON public.campaign_opportunities
    FOR ALL TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.campaigns c
            WHERE c.id = campaign_opportunities.campaign_id
              AND (
                  public.is_active_org_member(c.organization_id, NULL)
                  OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'support_readonly'])
              )
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.campaigns c
            WHERE c.id = campaign_opportunities.campaign_id
              AND (
                  public.is_active_org_member(c.organization_id, ARRAY['owner', 'admin', 'editor'])
                  OR public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
              )
        )
    );

DROP POLICY IF EXISTS opportunity_submissions_select_policy ON public.opportunity_submissions;
CREATE POLICY opportunity_submissions_select_policy ON public.opportunity_submissions
    FOR SELECT TO authenticated
    USING (
        public.is_active_org_member(organization_id, NULL)
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly'])
    );

DROP POLICY IF EXISTS opportunity_submissions_insert_policy ON public.opportunity_submissions;
CREATE POLICY opportunity_submissions_insert_policy ON public.opportunity_submissions
    FOR INSERT TO authenticated
    WITH CHECK (
        public.is_active_org_member(organization_id, ARRAY['owner', 'admin', 'editor'])
        AND moderation_status IN ('draft', 'pending_review')
        AND reviewed_by_uid IS NULL
    );

DROP POLICY IF EXISTS opportunity_submissions_update_policy ON public.opportunity_submissions;
CREATE POLICY opportunity_submissions_update_policy ON public.opportunity_submissions
    FOR UPDATE TO authenticated
    USING (
        public.is_active_org_member(organization_id, ARRAY['owner', 'admin', 'editor'])
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
    )
    WITH CHECK (
        -- Organizers cannot approve or publish their own submissions!
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
        OR (
            public.is_active_org_member(organization_id, ARRAY['owner', 'admin', 'editor'])
            AND moderation_status IN ('draft', 'pending_review', 'archived')
            AND reviewed_by_uid IS NULL
        )
    );

DROP POLICY IF EXISTS submission_review_history_select_policy ON public.submission_review_history;
CREATE POLICY submission_review_history_select_policy ON public.submission_review_history
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.opportunity_submissions s
            WHERE s.id = submission_review_history.submission_id
              AND (
                  public.is_active_org_member(s.organization_id, NULL)
                  OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'support_readonly'])
              )
        )
    );

DROP POLICY IF EXISTS submission_review_history_insert_policy ON public.submission_review_history;
CREATE POLICY submission_review_history_insert_policy ON public.submission_review_history
    FOR INSERT TO authenticated
    WITH CHECK (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator'])
        OR (
            new_status IN ('draft', 'pending_review', 'archived')
            AND EXISTS (
                SELECT 1 FROM public.opportunity_submissions s
                WHERE s.id = submission_review_history.submission_id
                  AND public.is_active_org_member(s.organization_id, ARRAY['owner', 'admin', 'editor'])
            )
        )
    );

-- -----------------------------------------------------------------------------
-- 9. Platform Admins, Moderation Queue, Decisions & Immutable Audit Policies
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS platform_admins_select_policy ON public.platform_admins;
CREATE POLICY platform_admins_select_policy ON public.platform_admins
    FOR SELECT TO authenticated
    USING (
        firebase_uid = public.app_current_firebase_uid()
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
    );

DROP POLICY IF EXISTS platform_admins_super_admin_write_policy ON public.platform_admins;
CREATE POLICY platform_admins_super_admin_write_policy ON public.platform_admins
    FOR ALL TO authenticated
    USING (public.is_active_platform_admin(ARRAY['super_admin']))
    WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin']));

DROP POLICY IF EXISTS moderation_queue_select_policy ON public.moderation_queue;
CREATE POLICY moderation_queue_select_policy ON public.moderation_queue
    FOR SELECT TO authenticated
    USING (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly'])
    );

DROP POLICY IF EXISTS moderation_queue_write_policy ON public.moderation_queue;
CREATE POLICY moderation_queue_write_policy ON public.moderation_queue
    FOR ALL TO authenticated
    USING (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer'])
    )
    WITH CHECK (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer'])
    );

DROP POLICY IF EXISTS moderation_decisions_select_policy ON public.moderation_decisions;
CREATE POLICY moderation_decisions_select_policy ON public.moderation_decisions
    FOR SELECT TO authenticated
    USING (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly'])
    );

DROP POLICY IF EXISTS moderation_decisions_insert_policy ON public.moderation_decisions;
CREATE POLICY moderation_decisions_insert_policy ON public.moderation_decisions
    FOR INSERT TO authenticated
    WITH CHECK (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer'])
    );

-- Immutable Audit Tables: SELECT + INSERT only for authorized roles
DROP POLICY IF EXISTS admin_audit_events_select_policy ON public.admin_audit_events;
CREATE POLICY admin_audit_events_select_policy ON public.admin_audit_events
    FOR SELECT TO authenticated
    USING (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
    );

DROP POLICY IF EXISTS admin_audit_events_insert_policy ON public.admin_audit_events;
CREATE POLICY admin_audit_events_insert_policy ON public.admin_audit_events
    FOR INSERT TO authenticated
    WITH CHECK (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer'])
    );

DROP POLICY IF EXISTS organization_audit_events_select_policy ON public.organization_audit_events;
CREATE POLICY organization_audit_events_select_policy ON public.organization_audit_events
    FOR SELECT TO authenticated
    USING (
        public.is_active_org_member(organization_id, ARRAY['owner', 'admin'])
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
    );

DROP POLICY IF EXISTS organization_audit_events_insert_policy ON public.organization_audit_events;
CREATE POLICY organization_audit_events_insert_policy ON public.organization_audit_events
    FOR INSERT TO authenticated
    WITH CHECK (
        public.is_active_org_member(organization_id, ARRAY['owner', 'admin', 'editor'])
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer'])
    );

-- -----------------------------------------------------------------------------
-- 10. Analytics, Notifications & Worker Infrastructure Policies
-- -----------------------------------------------------------------------------

DROP POLICY IF EXISTS analytics_events_insert_policy ON public.analytics_events;
CREATE POLICY analytics_events_insert_policy ON public.analytics_events
    FOR INSERT TO authenticated
    WITH CHECK (
        actor_uid IS NULL OR actor_uid = public.app_current_firebase_uid()
    );

DROP POLICY IF EXISTS analytics_events_select_policy ON public.analytics_events;
CREATE POLICY analytics_events_select_policy ON public.analytics_events
    FOR SELECT TO authenticated
    USING (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin'])
    );

-- Organizers can only read k-anonymous daily aggregates for their own organization
DROP POLICY IF EXISTS analytics_daily_aggregates_select_policy ON public.analytics_daily_aggregates;
CREATE POLICY analytics_daily_aggregates_select_policy ON public.analytics_daily_aggregates
    FOR SELECT TO authenticated
    USING (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
        OR (
            organization_id IS NOT NULL
            AND public.is_active_org_member(organization_id, NULL)
            AND is_k_anonymous = TRUE
        )
    );

DROP POLICY IF EXISTS organization_analytics_select_policy ON public.organization_analytics;
CREATE POLICY organization_analytics_select_policy ON public.organization_analytics
    FOR SELECT TO authenticated
    USING (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
        OR (
            public.is_active_org_member(organization_id, NULL)
            AND k_anonymity_enforced = TRUE
        )
    );

-- Notification outbox: recipient can view own notifications; admins can view all
DROP POLICY IF EXISTS notification_outbox_select_policy ON public.notification_outbox;
CREATE POLICY notification_outbox_select_policy ON public.notification_outbox
    FOR SELECT TO authenticated
    USING (
        recipient_uid = public.app_current_firebase_uid()
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
    );

DROP POLICY IF EXISTS notification_delivery_attempts_select_policy ON public.notification_delivery_attempts;
CREATE POLICY notification_delivery_attempts_select_policy ON public.notification_delivery_attempts
    FOR SELECT TO authenticated
    USING (
        public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
    );

-- Worker infrastructure tables: visible only to platform admins
DROP POLICY IF EXISTS worker_runs_select_policy ON public.worker_runs;
CREATE POLICY worker_runs_select_policy ON public.worker_runs
    FOR SELECT TO authenticated
    USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly']));

DROP POLICY IF EXISTS worker_dead_letters_select_policy ON public.worker_dead_letters;
CREATE POLICY worker_dead_letters_select_policy ON public.worker_dead_letters
    FOR SELECT TO authenticated
    USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly']));

DROP POLICY IF EXISTS scheduled_tasks_select_policy ON public.scheduled_tasks;
CREATE POLICY scheduled_tasks_select_policy ON public.scheduled_tasks
    FOR SELECT TO authenticated
    USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly']));
