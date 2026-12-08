-- =============================================================================
-- Migration: 0006_campaigns_and_submissions.sql
-- Domain: Organizer Campaigns & Opportunity Submissions (4 tables)
-- =============================================================================

-- 1. campaigns
CREATE TABLE IF NOT EXISTS public.campaigns (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK (char_length(trim(title)) >= 2),
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'paused', 'completed', 'archived')),
    start_date TIMESTAMPTZ,
    end_date TIMESTAMPTZ,
    target_audience JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_by_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_campaign_date_range CHECK (start_date IS NULL OR end_date IS NULL OR end_date >= start_date)
);

DROP TRIGGER IF EXISTS trg_campaigns_updated_at ON public.campaigns;
CREATE TRIGGER trg_campaigns_updated_at
    BEFORE UPDATE ON public.campaigns
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- 2. campaign_opportunities
CREATE TABLE IF NOT EXISTS public.campaign_opportunities (
    id TEXT PRIMARY KEY,
    campaign_id TEXT NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
    opportunity_id TEXT NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
    display_order INTEGER NOT NULL DEFAULT 0 CHECK (display_order >= 0),
    featured BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_campaign_opportunity UNIQUE (campaign_id, opportunity_id)
);

-- 3. opportunity_submissions
CREATE TABLE IF NOT EXISTS public.opportunity_submissions (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    submitted_by_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    campaign_id TEXT REFERENCES public.campaigns(id) ON DELETE SET NULL,
    published_opportunity_id TEXT REFERENCES public.opportunities(id) ON DELETE SET NULL,
    title TEXT NOT NULL CHECK (char_length(trim(title)) >= 3),
    provider_name TEXT NOT NULL CHECK (char_length(trim(provider_name)) >= 2),
    category_slug TEXT NOT NULL,
    source_url TEXT NOT NULL,
    application_url TEXT NOT NULL,
    deadline_at TIMESTAMPTZ,
    submission_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    moderation_status TEXT NOT NULL DEFAULT 'pending_review' CHECK (
        moderation_status IN ('draft', 'pending_review', 'in_review', 'changes_requested', 'approved', 'rejected', 'published', 'archived')
    ),
    reviewed_by_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    review_notes TEXT,
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_submission_published_requires_approval CHECK (
        moderation_status <> 'published' OR (reviewed_by_uid IS NOT NULL AND reviewed_at IS NOT NULL)
    )
);

DROP TRIGGER IF EXISTS trg_opportunity_submissions_updated_at ON public.opportunity_submissions;
CREATE TRIGGER trg_opportunity_submissions_updated_at
    BEFORE UPDATE ON public.opportunity_submissions
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- 4. submission_review_history
CREATE TABLE IF NOT EXISTS public.submission_review_history (
    id TEXT PRIMARY KEY,
    submission_id TEXT NOT NULL REFERENCES public.opportunity_submissions(id) ON DELETE CASCADE,
    previous_status TEXT,
    new_status TEXT NOT NULL CHECK (
        new_status IN ('draft', 'pending_review', 'in_review', 'changes_requested', 'approved', 'rejected', 'published', 'archived')
    ),
    actor_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    actor_role TEXT NOT NULL DEFAULT 'organizer',
    decision_reason TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
