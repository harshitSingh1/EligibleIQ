-- =============================================================================
-- Migration: 0010_indexes_and_constraints.sql
-- Domain: Performance Indexes Mapped to MaukaLoop Query Patterns (22 Indexes)
-- =============================================================================

-- 1. Opportunity Directory & Radar Discovery Queries
CREATE INDEX IF NOT EXISTS idx_opportunities_public_radar
    ON public.opportunities (status, verification_state, deadline_state, deadline_at ASC)
    WHERE status = 'published' AND is_verified = TRUE;

CREATE INDEX IF NOT EXISTS idx_opportunities_category_deadline
    ON public.opportunities (category_slug, deadline_at ASC)
    WHERE status = 'published' AND is_verified = TRUE;

CREATE INDEX IF NOT EXISTS idx_opportunities_org_status
    ON public.opportunities (organization_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_opportunities_location_mode
    ON public.opportunities (location_mode, is_fully_funded, status)
    WHERE status = 'published';

-- 2. Opportunity Tags, Eligibility & Freshness Lookups
CREATE INDEX IF NOT EXISTS idx_opportunity_tags_slug
    ON public.opportunity_tags (tag_slug, opportunity_id);

CREATE INDEX IF NOT EXISTS idx_opportunity_freshness_next_check
    ON public.opportunity_freshness (freshness_state, next_check_due_at ASC);

CREATE INDEX IF NOT EXISTS idx_opportunity_cycles_current
    ON public.opportunity_cycles (opportunity_id, is_current, closes_at ASC);

-- 3. Student Tracker, Reminders & Saved Items Queries
CREATE INDEX IF NOT EXISTS idx_applications_student_status_deadline
    ON public.applications (student_uid, stage, target_deadline_at ASC);

CREATE INDEX IF NOT EXISTS idx_applications_opportunity_id
    ON public.applications (opportunity_id);

CREATE INDEX IF NOT EXISTS idx_application_reminders_dispatch
    ON public.application_reminders (status, remind_at ASC)
    WHERE status = 'scheduled';

CREATE INDEX IF NOT EXISTS idx_saved_opportunities_student_created
    ON public.saved_opportunities (student_uid, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_collections_student_visibility
    ON public.collections (student_uid, visibility, updated_at DESC);

-- 4. Organization Memberships, Verification & Submissions Queries
CREATE INDEX IF NOT EXISTS idx_org_memberships_user_active
    ON public.organization_memberships (firebase_uid, status, org_role)
    WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_org_memberships_org_active
    ON public.organization_memberships (organization_id, status, org_role);

CREATE INDEX IF NOT EXISTS idx_org_verification_records_org_status
    ON public.organization_verification_records (organization_id, status, submitted_at DESC);

CREATE INDEX IF NOT EXISTS idx_opportunity_submissions_org_status
    ON public.opportunity_submissions (organization_id, moderation_status, submitted_at DESC);

-- 5. Moderation Queue & Audit Logs Queries
CREATE INDEX IF NOT EXISTS idx_moderation_queue_status_priority
    ON public.moderation_queue (status, priority, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_events_target_created
    ON public.admin_audit_events (target_type, target_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_organization_audit_events_org_created
    ON public.organization_audit_events (organization_id, created_at DESC);

-- 6. Analytics & Notification Outbox Worker Queries
CREATE INDEX IF NOT EXISTS idx_analytics_events_opp_created
    ON public.analytics_events (opportunity_id, event_name, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notification_outbox_dispatch
    ON public.notification_outbox (status, scheduled_for ASC)
    WHERE status IN ('queued', 'failed');

CREATE INDEX IF NOT EXISTS idx_worker_runs_name_started
    ON public.worker_runs (worker_name, started_at DESC);
