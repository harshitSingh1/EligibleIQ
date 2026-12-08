-- =============================================================================
-- Migration: 0005_student_applications.sql
-- Domain: Student Tracker, Applications, Notes, Reminders, Saved & Collections (7 tables)
-- =============================================================================

-- 1. applications
-- Note: opportunity_id uses ON DELETE RESTRICT so opportunities with active student
-- applications cannot be hard-deleted (they must be expired or archived instead).
CREATE TABLE IF NOT EXISTS public.applications (
    id TEXT PRIMARY KEY,
    student_uid TEXT NOT NULL REFERENCES public.profiles(firebase_uid) ON DELETE CASCADE,
    opportunity_id TEXT NOT NULL REFERENCES public.opportunities(id) ON DELETE RESTRICT,
    stage TEXT NOT NULL DEFAULT 'Saved' CHECK (
        stage IN (
            'Discovered',
            'Saved',
            'Planning',
            'Preparing',
            'In Progress',
            'Applied',
            'Shortlisted / Interview',
            'Selected / Won',
            'Rejected / Archived'
        )
    ),
    priority TEXT NOT NULL DEFAULT 'Medium' CHECK (
        priority IN ('Low', 'Medium', 'High', 'Critical')
    ),
    progress_percent INTEGER NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
    checklist_state JSONB NOT NULL DEFAULT '[]'::jsonb,
    readiness_score INTEGER NOT NULL DEFAULT 0 CHECK (readiness_score BETWEEN 0 AND 100),
    target_deadline_at TIMESTAMPTZ,
    submitted_at TIMESTAMPTZ,
    outcome_recorded_at TIMESTAMPTZ,
    is_archived BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_student_opportunity_application UNIQUE (student_uid, opportunity_id)
);

DROP TRIGGER IF EXISTS trg_applications_updated_at ON public.applications;
CREATE TRIGGER trg_applications_updated_at
    BEFORE UPDATE ON public.applications
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- 2. application_status_history
CREATE TABLE IF NOT EXISTS public.application_status_history (
    id TEXT PRIMARY KEY,
    application_id TEXT NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
    student_uid TEXT NOT NULL REFERENCES public.profiles(firebase_uid) ON DELETE CASCADE,
    previous_stage TEXT,
    new_stage TEXT NOT NULL CHECK (
        new_stage IN (
            'Discovered',
            'Saved',
            'Planning',
            'Preparing',
            'In Progress',
            'Applied',
            'Shortlisted / Interview',
            'Selected / Won',
            'Rejected / Archived'
        )
    ),
    note TEXT NOT NULL DEFAULT '',
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. application_notes
CREATE TABLE IF NOT EXISTS public.application_notes (
    id TEXT PRIMARY KEY,
    application_id TEXT NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
    student_uid TEXT NOT NULL REFERENCES public.profiles(firebase_uid) ON DELETE CASCADE,
    content TEXT NOT NULL CHECK (char_length(trim(content)) BETWEEN 1 AND 8000),
    is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_application_notes_updated_at ON public.application_notes;
CREATE TRIGGER trg_application_notes_updated_at
    BEFORE UPDATE ON public.application_notes
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- 4. application_reminders
CREATE TABLE IF NOT EXISTS public.application_reminders (
    id TEXT PRIMARY KEY,
    application_id TEXT NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
    student_uid TEXT NOT NULL REFERENCES public.profiles(firebase_uid) ON DELETE CASCADE,
    remind_at TIMESTAMPTZ NOT NULL,
    channel TEXT NOT NULL DEFAULT 'both' CHECK (channel IN ('email', 'in_app', 'both')),
    status TEXT NOT NULL DEFAULT 'scheduled' CHECK (
        status IN ('scheduled', 'sent', 'snoozed', 'cancelled', 'failed')
    ),
    message TEXT NOT NULL DEFAULT '',
    sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. saved_opportunities
CREATE TABLE IF NOT EXISTS public.saved_opportunities (
    id TEXT PRIMARY KEY,
    student_uid TEXT NOT NULL REFERENCES public.profiles(firebase_uid) ON DELETE CASCADE,
    opportunity_id TEXT NOT NULL REFERENCES public.opportunities(id) ON DELETE RESTRICT,
    notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_student_saved_opportunity UNIQUE (student_uid, opportunity_id)
);

-- 6. collections
CREATE TABLE IF NOT EXISTS public.collections (
    id TEXT PRIMARY KEY,
    student_uid TEXT NOT NULL REFERENCES public.profiles(firebase_uid) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
    description TEXT NOT NULL DEFAULT '',
    visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'unlisted', 'public')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_collections_updated_at ON public.collections;
CREATE TRIGGER trg_collections_updated_at
    BEFORE UPDATE ON public.collections
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- 7. collection_items
CREATE TABLE IF NOT EXISTS public.collection_items (
    id TEXT PRIMARY KEY,
    collection_id TEXT NOT NULL REFERENCES public.collections(id) ON DELETE CASCADE,
    opportunity_id TEXT NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_collection_item UNIQUE (collection_id, opportunity_id)
);
