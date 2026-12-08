-- =============================================================================
-- MaukaLoop — Migration 0019: First-Party Analytics, Monitoring & Product Metrics
-- (Prompt 29)
--
-- 1. Decommissions SMS and WhatsApp in database state safely under low-cost policy.
-- 2. Extends analytics_events with privacy-safe actor classifications and taxonomy.
-- 3. Adds ingestion_health_logs for Source Governance operational metrics.
-- 4. Adds system_health_snapshots for worker, outbox, and low-cost channel monitoring.
-- 5. Configures strict Row-Level Security (RLS) ensuring student privacy & admin access.
-- =============================================================================

-- 1. Decommission SMS and WhatsApp in existing records
UPDATE public.student_channel_consents
SET is_opted_in = FALSE,
    revoked_at = NOW(),
    revocation_reason = 'Channel decommissioned: low-cost infrastructure policy'
WHERE channel IN ('sms', 'whatsapp') AND is_opted_in = TRUE;

UPDATE public.notification_outbox
SET status = 'suppressed',
    last_error = 'Channel decommissioned: low-cost infrastructure policy'
WHERE channel IN ('sms', 'whatsapp') AND status = 'queued';

-- 2. Extend analytics_events taxonomy & privacy-safe attributes
ALTER TABLE public.analytics_events
    DROP CONSTRAINT IF EXISTS analytics_events_event_name_check;

ALTER TABLE public.analytics_events
    ADD CONSTRAINT analytics_events_event_name_check
        CHECK (
            event_name IN (
                'public_discovery_view',
                'opportunity_search',
                'filter_applied',
                'opportunity_viewed',
                'opportunity_saved',
                'opportunity_unsaved',
                'collection_created',
                'tracker_stage_changed',
                'application_started',
                'application_status_changed',
                'outbound_apply_clicked',
                'student_onboarding_started',
                'student_onboarding_completed',
                'passport_field_completed',
                'passport_milestone_achieved',
                'eligibility_evaluated',
                'recommendation_viewed',
                'reminder_created',
                'notification_clicked',
                'digest_opened',
                'org_registered',
                'opportunity_submitted',
                'opportunity_approved',
                'opportunity_published',
                'opportunity_expired',
                'campaign_viewed',
                'search_performed',
                'system_health_heartbeat'
            )
        );

ALTER TABLE public.analytics_events
    ADD COLUMN IF NOT EXISTS actor_type TEXT NOT NULL DEFAULT 'guest'
        CHECK (actor_type IN ('guest', 'student', 'organization', 'admin', 'system')),
    ADD COLUMN IF NOT EXISTS is_anonymous BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS entity_type TEXT,
    ADD COLUMN IF NOT EXISTS entity_id TEXT;

CREATE INDEX IF NOT EXISTS idx_analytics_events_name_time
    ON public.analytics_events (event_name, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_actor
    ON public.analytics_events (actor_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_entity
    ON public.analytics_events (entity_type, entity_id);

-- 3. Ingestion Health Logs Table
CREATE TABLE IF NOT EXISTS public.ingestion_health_logs (
    id TEXT PRIMARY KEY,
    source_id TEXT REFERENCES public.source_connector_configs(id) ON DELETE SET NULL,
    job_id TEXT REFERENCES public.source_sync_jobs(id) ON DELETE SET NULL,
    status TEXT NOT NULL CHECK (status IN ('active', 'paused', 'degraded', 'failed', 'completed')),
    records_discovered INTEGER NOT NULL DEFAULT 0 CHECK (records_discovered >= 0),
    records_normalized INTEGER NOT NULL DEFAULT 0 CHECK (records_normalized >= 0),
    records_deduplicated INTEGER NOT NULL DEFAULT 0 CHECK (records_deduplicated >= 0),
    records_queued INTEGER NOT NULL DEFAULT 0 CHECK (records_queued >= 0),
    duration_ms INTEGER NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
    error_category TEXT CHECK (error_category IN ('http_error', 'timeout', 'dns_failure', 'schema_mismatch', 'rate_limit', 'none')),
    error_summary TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ingestion_health_source
    ON public.ingestion_health_logs (source_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ingestion_health_status
    ON public.ingestion_health_logs (status, created_at DESC);

-- 4. System Health Snapshots Table
CREATE TABLE IF NOT EXISTS public.system_health_snapshots (
    id TEXT PRIMARY KEY,
    snapshot_type TEXT NOT NULL CHECK (snapshot_type IN ('worker_heartbeat', 'api_telemetry', 'outbox_backlog', 'db_status')),
    active_workers_count INTEGER NOT NULL DEFAULT 0 CHECK (active_workers_count >= 0),
    outbox_backlog_count INTEGER NOT NULL DEFAULT 0 CHECK (outbox_backlog_count >= 0),
    api_error_rate NUMERIC(5,2) NOT NULL DEFAULT 0.0 CHECK (api_error_rate >= 0.0 AND api_error_rate <= 100.0),
    api_avg_latency_ms INTEGER NOT NULL DEFAULT 0 CHECK (api_avg_latency_ms >= 0),
    supported_channels_status JSONB NOT NULL DEFAULT '{}'::jsonb,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_system_health_type_time
    ON public.system_health_snapshots (snapshot_type, created_at DESC);

-- 5. Row-Level Security for Ingestion & System Health
ALTER TABLE public.ingestion_health_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ingestion_health_logs FORCE ROW LEVEL SECURITY;

ALTER TABLE public.system_health_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_health_snapshots FORCE ROW LEVEL SECURITY;

-- Admins and system services can read and manage ingestion health logs
DROP POLICY IF EXISTS p_ingestion_health_admin ON public.ingestion_health_logs;
CREATE POLICY p_ingestion_health_admin ON public.ingestion_health_logs
    FOR ALL
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.firebase_uid = public.app_current_firebase_uid()
              AND p.primary_role = 'admin'
        )
    );

-- Admins can read system health snapshots
DROP POLICY IF EXISTS p_system_health_admin ON public.system_health_snapshots;
CREATE POLICY p_system_health_admin ON public.system_health_snapshots
    FOR ALL
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.firebase_uid = public.app_current_firebase_uid()
              AND p.primary_role = 'admin'
        )
    );

-- Allow public and student insert for privacy-safe analytics events
DROP POLICY IF EXISTS p_analytics_events_insert_all ON public.analytics_events;
CREATE POLICY p_analytics_events_insert_all ON public.analytics_events
    FOR INSERT
    WITH CHECK (TRUE);

-- Grant permissions to standard roles
GRANT SELECT, INSERT ON public.analytics_events TO anon, authenticated;
GRANT ALL ON public.ingestion_health_logs TO authenticated;
GRANT ALL ON public.system_health_snapshots TO authenticated;
