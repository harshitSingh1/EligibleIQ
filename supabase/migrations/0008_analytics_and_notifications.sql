-- =============================================================================
-- Migration: 0008_analytics_and_notifications.sql
-- Domain: Privacy-Safe Analytics, Notification Outbox & Background Workers (8 tables)
-- =============================================================================

-- 1. analytics_events
CREATE TABLE IF NOT EXISTS public.analytics_events (
    id TEXT PRIMARY KEY,
    event_name TEXT NOT NULL CHECK (
        event_name IN (
            'opportunity_viewed',
            'opportunity_saved',
            'opportunity_unsaved',
            'application_started',
            'application_status_changed',
            'outbound_apply_clicked',
            'campaign_viewed',
            'search_performed',
            'digest_opened'
        )
    ),
    actor_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    session_hash TEXT,
    opportunity_id TEXT REFERENCES public.opportunities(id) ON DELETE SET NULL,
    organization_id TEXT REFERENCES public.organizations(id) ON DELETE SET NULL,
    campaign_id TEXT REFERENCES public.campaigns(id) ON DELETE SET NULL,
    properties JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. analytics_daily_aggregates
CREATE TABLE IF NOT EXISTS public.analytics_daily_aggregates (
    id TEXT PRIMARY KEY,
    metric_date DATE NOT NULL,
    opportunity_id TEXT NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
    organization_id TEXT REFERENCES public.organizations(id) ON DELETE CASCADE,
    views_count INTEGER NOT NULL DEFAULT 0 CHECK (views_count >= 0),
    unique_viewers_count INTEGER NOT NULL DEFAULT 0 CHECK (unique_viewers_count >= 0),
    saves_count INTEGER NOT NULL DEFAULT 0 CHECK (saves_count >= 0),
    applies_count INTEGER NOT NULL DEFAULT 0 CHECK (applies_count >= 0),
    k_anonymity_threshold INTEGER NOT NULL DEFAULT 5 CHECK (k_anonymity_threshold >= 5),
    is_k_anonymous BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_daily_aggregate_date_opp UNIQUE (metric_date, opportunity_id)
);

-- 3. organization_analytics
CREATE TABLE IF NOT EXISTS public.organization_analytics (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    period_start DATE NOT NULL,
    period_end DATE NOT NULL,
    active_listings_count INTEGER NOT NULL DEFAULT 0 CHECK (active_listings_count >= 0),
    total_views_count INTEGER NOT NULL DEFAULT 0 CHECK (total_views_count >= 0),
    total_saves_count INTEGER NOT NULL DEFAULT 0 CHECK (total_saves_count >= 0),
    total_outbound_clicks_count INTEGER NOT NULL DEFAULT 0 CHECK (total_outbound_clicks_count >= 0),
    k_anonymity_enforced BOOLEAN NOT NULL DEFAULT TRUE,
    breakdown_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_org_analytics_period UNIQUE (organization_id, period_start, period_end),
    CONSTRAINT chk_org_analytics_period CHECK (period_end >= period_start)
);

-- 4. notification_outbox
CREATE TABLE IF NOT EXISTS public.notification_outbox (
    id TEXT PRIMARY KEY,
    recipient_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE CASCADE,
    recipient_email TEXT NOT NULL,
    channel TEXT NOT NULL DEFAULT 'email' CHECK (channel IN ('email', 'in_app', 'webhook')),
    template_key TEXT NOT NULL,
    subject TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    idempotency_key TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'queued' CHECK (
        status IN ('queued', 'processing', 'sent', 'failed', 'suppressed', 'dead_letter')
    ),
    attempts_count INTEGER NOT NULL DEFAULT 0 CHECK (attempts_count >= 0),
    max_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts >= 1),
    scheduled_for TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sent_at TIMESTAMPTZ,
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_notification_outbox_updated_at ON public.notification_outbox;
CREATE TRIGGER trg_notification_outbox_updated_at
    BEFORE UPDATE ON public.notification_outbox
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- 5. notification_delivery_attempts
CREATE TABLE IF NOT EXISTS public.notification_delivery_attempts (
    id TEXT PRIMARY KEY,
    outbox_id TEXT NOT NULL REFERENCES public.notification_outbox(id) ON DELETE CASCADE,
    attempt_number INTEGER NOT NULL CHECK (attempt_number >= 1),
    provider TEXT NOT NULL CHECK (provider IN ('resend', 'sendgrid', 'in_app', 'unconfigured')),
    provider_message_id TEXT,
    status TEXT NOT NULL CHECK (status IN ('succeeded', 'failed', 'awaiting_credentials')),
    error_code TEXT,
    error_message TEXT,
    attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_outbox_attempt UNIQUE (outbox_id, attempt_number)
);

-- 6. worker_runs
CREATE TABLE IF NOT EXISTS public.worker_runs (
    id TEXT PRIMARY KEY,
    worker_name TEXT NOT NULL CHECK (
        worker_name IN (
            'deadline_status_transitions',
            'reminder_dispatch',
            'freshness_verification_alerts',
            'cycle_rollover_prompts',
            'notification_retry_processor',
            'analytics_daily_rollup'
        )
    ),
    idempotency_key TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'failed', 'partial')),
    items_processed INTEGER NOT NULL DEFAULT 0 CHECK (items_processed >= 0),
    items_failed INTEGER NOT NULL DEFAULT 0 CHECK (items_failed >= 0),
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    summary JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- 7. worker_dead_letters
CREATE TABLE IF NOT EXISTS public.worker_dead_letters (
    id TEXT PRIMARY KEY,
    worker_run_id TEXT REFERENCES public.worker_runs(id) ON DELETE SET NULL,
    worker_name TEXT NOT NULL,
    target_entity_type TEXT NOT NULL,
    target_entity_id TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    error_message TEXT NOT NULL,
    retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
    resolved BOOLEAN NOT NULL DEFAULT FALSE,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. scheduled_tasks
CREATE TABLE IF NOT EXISTS public.scheduled_tasks (
    id TEXT PRIMARY KEY,
    task_key TEXT NOT NULL UNIQUE,
    cron_expression TEXT NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    last_run_at TIMESTAMPTZ,
    next_run_at TIMESTAMPTZ,
    last_status TEXT CHECK (last_status IS NULL OR last_status IN ('running', 'completed', 'failed', 'partial')),
    config JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
