-- =============================================================================
-- Migration: 0002_identity_and_profiles.sql
-- Domain: Identity, Student Profiles, Preferences & Account Lifecycle (5 tables)
-- =============================================================================

-- 1. profiles (1:1 with Firebase Auth UID; stores 20-field whitelisted doc + extended Passport metadata)
CREATE TABLE IF NOT EXISTS public.profiles (
    firebase_uid TEXT PRIMARY KEY CHECK (char_length(trim(firebase_uid)) BETWEEN 1 AND 128),
    email TEXT NOT NULL UNIQUE CHECK (char_length(trim(email)) BETWEEN 3 AND 160),
    email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    display_name TEXT NOT NULL CHECK (char_length(trim(display_name)) BETWEEN 1 AND 120),
    primary_role TEXT NOT NULL DEFAULT 'student' CHECK (primary_role IN ('student', 'organizer', 'admin')),
    account_status TEXT NOT NULL DEFAULT 'active' CHECK (
        account_status IN ('active', 'suspended', 'pending_deletion', 'deleted')
    ),
    education_level TEXT NOT NULL DEFAULT 'Undergraduate' CHECK (
        education_level IN (
            'Class 9-10',
            'Class 11-12',
            'Undergraduate',
            'Postgraduate',
            'PhD / Research',
            'Recent Graduate',
            'Open to All'
        )
    ),
    academic_stream TEXT NOT NULL DEFAULT 'All Streams',
    graduation_year INTEGER CHECK (graduation_year IS NULL OR (graduation_year BETWEEN 2015 AND 2040)),
    institution_name TEXT,
    citizenship TEXT NOT NULL DEFAULT 'Indian',
    state_region TEXT,
    city TEXT,
    onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
    profile_completeness INTEGER NOT NULL DEFAULT 0 CHECK (profile_completeness BETWEEN 0 AND 100),
    firestore_whitelisted_doc JSONB NOT NULL DEFAULT '{}'::jsonb,
    extended_passport_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    last_seen_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- 2. user_preferences
CREATE TABLE IF NOT EXISTS public.user_preferences (
    firebase_uid TEXT PRIMARY KEY REFERENCES public.profiles(firebase_uid) ON DELETE CASCADE,
    preferred_categories TEXT[] NOT NULL DEFAULT '{}',
    preferred_locations TEXT[] NOT NULL DEFAULT '{}',
    preferred_work_modes TEXT[] NOT NULL DEFAULT '{}',
    remote_only BOOLEAN NOT NULL DEFAULT FALSE,
    funded_only BOOLEAN NOT NULL DEFAULT FALSE,
    theme_mode TEXT NOT NULL DEFAULT 'system' CHECK (theme_mode IN ('light', 'dark', 'system')),
    timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_user_preferences_updated_at ON public.user_preferences;
CREATE TRIGGER trg_user_preferences_updated_at
    BEFORE UPDATE ON public.user_preferences
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- 3. user_notification_preferences
CREATE TABLE IF NOT EXISTS public.user_notification_preferences (
    firebase_uid TEXT PRIMARY KEY REFERENCES public.profiles(firebase_uid) ON DELETE CASCADE,
    email_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    in_app_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    digest_frequency TEXT NOT NULL DEFAULT 'weekly' CHECK (
        digest_frequency IN ('daily', 'weekly', 'closing_soon_only', 'paused')
    ),
    deadline_reminder_days INTEGER[] NOT NULL DEFAULT ARRAY[7, 3, 1],
    quiet_hours_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    quiet_hours_start TEXT NOT NULL DEFAULT '22:00',
    quiet_hours_end TEXT NOT NULL DEFAULT '07:00',
    security_alerts_enabled BOOLEAN NOT NULL DEFAULT TRUE CHECK (security_alerts_enabled = TRUE),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_user_notification_preferences_updated_at ON public.user_notification_preferences;
CREATE TRIGGER trg_user_notification_preferences_updated_at
    BEFORE UPDATE ON public.user_notification_preferences
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- 4. user_data_exports
CREATE TABLE IF NOT EXISTS public.user_data_exports (
    id TEXT PRIMARY KEY,
    firebase_uid TEXT NOT NULL REFERENCES public.profiles(firebase_uid) ON DELETE CASCADE,
    export_format TEXT NOT NULL DEFAULT 'json' CHECK (export_format IN ('json', 'csv')),
    schema_version TEXT NOT NULL DEFAULT 'maukaloop_personal_export_v2',
    status TEXT NOT NULL DEFAULT 'completed' CHECK (
        status IN ('requested', 'processing', 'completed', 'failed', 'expired')
    ),
    record_count INTEGER NOT NULL DEFAULT 0 CHECK (record_count >= 0),
    payload_checksum TEXT,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ
);

-- 5. account_deletion_jobs
CREATE TABLE IF NOT EXISTS public.account_deletion_jobs (
    id TEXT PRIMARY KEY,
    firebase_uid TEXT NOT NULL,
    user_email TEXT,
    status TEXT NOT NULL CHECK (
        status IN ('pending', 'blocked_sole_organization_owner', 'pending_retry', 'completed', 'failed')
    ),
    blocking_organization_ids TEXT[] NOT NULL DEFAULT '{}',
    preserved_organization_ids TEXT[] NOT NULL DEFAULT '{}',
    revoked_membership_ids TEXT[] NOT NULL DEFAULT '{}',
    steps_log JSONB NOT NULL DEFAULT '[]'::jsonb,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    next_retry_at TIMESTAMPTZ
);
