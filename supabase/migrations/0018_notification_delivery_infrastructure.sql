-- =============================================================================
-- MaukaLoop — Migration 0018: Production Notification Delivery Infrastructure
-- (Prompt 27)
--
-- Extends notification outbox, delivery attempts, consent records, channel subscriptions,
-- and device tokens across Email, SMS, Web Push, and WhatsApp.
-- =============================================================================

-- 1. Extend notification_outbox for multi-channel delivery (Email, SMS, Web Push, WhatsApp)
ALTER TABLE public.notification_outbox
    DROP CONSTRAINT IF EXISTS notification_outbox_channel_check;

ALTER TABLE public.notification_outbox
    ADD CONSTRAINT notification_outbox_channel_check
        CHECK (channel IN ('email', 'sms', 'push', 'whatsapp', 'in_app', 'webhook'));

ALTER TABLE public.notification_outbox
    ADD COLUMN IF NOT EXISTS recipient_phone TEXT,
    ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'deadline_reminder'
        CHECK (category IN ('security_alert', 'account_update', 'deadline_reminder', 'tracker_alert', 'digest', 'promotional')),
    ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'normal'
        CHECK (priority IN ('critical', 'high', 'normal', 'informational')),
    ADD COLUMN IF NOT EXISTS dlt_template_id TEXT,
    ADD COLUMN IF NOT EXISTS dlt_entity_id TEXT,
    ADD COLUMN IF NOT EXISTS whatsapp_template_name TEXT,
    ADD COLUMN IF NOT EXISTS whatsapp_template_language TEXT DEFAULT 'en_US',
    ADD COLUMN IF NOT EXISTS rendered_body TEXT,
    ADD COLUMN IF NOT EXISTS action_url TEXT;

-- 2. Extend notification_delivery_attempts with multi-channel providers & detailed status
ALTER TABLE public.notification_delivery_attempts
    DROP CONSTRAINT IF EXISTS notification_delivery_attempts_provider_check,
    DROP CONSTRAINT IF EXISTS notification_delivery_attempts_status_check;

ALTER TABLE public.notification_delivery_attempts
    ADD CONSTRAINT notification_delivery_attempts_provider_check
        CHECK (provider IN ('resend', 'sendgrid', 'smtp', 'dlt_sms', 'web_push', 'whatsapp_cloud', 'in_app', 'mock', 'unconfigured'));

ALTER TABLE public.notification_delivery_attempts
    ADD CONSTRAINT notification_delivery_attempts_status_check
        CHECK (status IN ('succeeded', 'accepted', 'delivered', 'failed', 'suppressed', 'permanently_failed', 'awaiting_credentials'));

ALTER TABLE public.notification_delivery_attempts
    ADD COLUMN IF NOT EXISTS provider_response JSONB DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS provider_raw_status TEXT,
    ADD COLUMN IF NOT EXISTS is_retryable BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMPTZ;

-- 3. Student Channel Consent & Preferences Table (Explicit opt-ins, DLT/TRAI & WhatsApp rules)
CREATE TABLE IF NOT EXISTS public.student_channel_consents (
    id TEXT PRIMARY KEY,
    student_uid TEXT NOT NULL REFERENCES public.profiles(firebase_uid) ON DELETE CASCADE,
    channel TEXT NOT NULL CHECK (channel IN ('email', 'sms', 'push', 'whatsapp')),
    category TEXT NOT NULL CHECK (category IN ('transactional', 'reminders', 'digests', 'promotional')),
    is_opted_in BOOLEAN NOT NULL DEFAULT FALSE,
    consented_at TIMESTAMPTZ,
    consent_source TEXT NOT NULL DEFAULT 'settings_panel'
        CHECK (consent_source IN ('onboarding_modal', 'settings_panel', 'drawer_quick_optin', 'explicit_checkbox', 'system_default')),
    consent_policy_version TEXT NOT NULL DEFAULT '2026.1',
    revoked_at TIMESTAMPTZ,
    revocation_reason TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_student_channel_category UNIQUE (student_uid, channel, category)
);

CREATE INDEX IF NOT EXISTS idx_student_channel_consents_lookup
    ON public.student_channel_consents (student_uid, channel, category, is_opted_in);

-- 4. Push Subscriptions & Webhook Delivery Logs
CREATE TABLE IF NOT EXISTS public.student_push_subscriptions (
    id TEXT PRIMARY KEY,
    student_uid TEXT NOT NULL REFERENCES public.profiles(firebase_uid) ON DELETE CASCADE,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh_key TEXT NOT NULL,
    auth_key TEXT NOT NULL,
    user_agent TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_push_active
    ON public.student_push_subscriptions (student_uid, is_active);

CREATE TABLE IF NOT EXISTS public.notification_webhook_logs (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    event_type TEXT NOT NULL,
    provider_message_id TEXT,
    outbox_id TEXT REFERENCES public.notification_outbox(id) ON DELETE SET NULL,
    signature_verified BOOLEAN NOT NULL DEFAULT FALSE,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    processed_status TEXT NOT NULL DEFAULT 'processed'
        CHECK (processed_status IN ('processed', 'ignored', 'failed_signature', 'duplicate')),
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notification_webhook_logs_outbox
    ON public.notification_webhook_logs (outbox_id, provider_message_id);

-- 5. Row Level Security for student consents & push subscriptions
ALTER TABLE public.student_channel_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_channel_consents FORCE ROW LEVEL SECURITY;

ALTER TABLE public.student_push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_push_subscriptions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.notification_webhook_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_webhook_logs FORCE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.student_channel_consents TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.student_push_subscriptions TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notification_webhook_logs TO anon, authenticated, service_role;

-- Consent Policies
DROP POLICY IF EXISTS student_channel_consents_student_policy ON public.student_channel_consents;
CREATE POLICY student_channel_consents_student_policy ON public.student_channel_consents
    FOR ALL
    TO authenticated
    USING (student_uid = public.app_current_firebase_uid())
    WITH CHECK (student_uid = public.app_current_firebase_uid());

DROP POLICY IF EXISTS student_channel_consents_service_role ON public.student_channel_consents;
CREATE POLICY student_channel_consents_service_role ON public.student_channel_consents
    FOR ALL
    TO service_role
    USING (TRUE)
    WITH CHECK (TRUE);

-- Push Subscription Policies
DROP POLICY IF EXISTS student_push_subscriptions_student_policy ON public.student_push_subscriptions;
CREATE POLICY student_push_subscriptions_student_policy ON public.student_push_subscriptions
    FOR ALL
    TO authenticated
    USING (student_uid = public.app_current_firebase_uid())
    WITH CHECK (student_uid = public.app_current_firebase_uid());

DROP POLICY IF EXISTS student_push_subscriptions_service_role ON public.student_push_subscriptions;
CREATE POLICY student_push_subscriptions_service_role ON public.student_push_subscriptions
    FOR ALL
    TO service_role
    USING (TRUE)
    WITH CHECK (TRUE);

-- Webhook logs (service_role only)
DROP POLICY IF EXISTS notification_webhook_logs_service_role ON public.notification_webhook_logs;
CREATE POLICY notification_webhook_logs_service_role ON public.notification_webhook_logs
    FOR ALL
    TO service_role
    USING (TRUE)
    WITH CHECK (TRUE);
