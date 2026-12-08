-- =============================================================================
-- Migration: 0004_opportunities.sql
-- Domain: Opportunity Catalog, Eligibility, Tags, Cycles & Freshness (8 tables)
-- =============================================================================

-- 1. opportunity_categories
CREATE TABLE IF NOT EXISTS public.opportunity_categories (
    slug TEXT PRIMARY KEY,
    label TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.opportunity_categories (slug, label, description, sort_order)
VALUES
    ('internships', 'Internships', 'Research and industry internships', 1),
    ('fellowships', 'Fellowships', 'Academic, policy, and research fellowships', 2),
    ('scholarships', 'Scholarships', 'Merit and need-based scholarships', 3),
    ('hackathons', 'Hackathons', 'Engineering and innovation hackathons', 4),
    ('competitions', 'Competitions', 'Case, coding, and design competitions', 5),
    ('grants', 'Grants & Micro-Funding', 'Student project and startup grants', 6),
    ('conferences', 'Conferences & Summits', 'Funded student conferences and symposiums', 7),
    ('open-source', 'Open Source Programs', 'Paid open-source mentorship programs', 8)
ON CONFLICT (slug) DO NOTHING;

-- 2. opportunity_sources
CREATE TABLE IF NOT EXISTS public.opportunity_sources (
    id TEXT PRIMARY KEY,
    organization_id TEXT REFERENCES public.organizations(id) ON DELETE SET NULL,
    source_name TEXT NOT NULL,
    canonical_url TEXT NOT NULL UNIQUE,
    source_type TEXT NOT NULL DEFAULT 'official_website' CHECK (
        source_type IN ('official_website', 'university_portal', 'government_portal', 'organizer_submission')
    ),
    trust_tier TEXT NOT NULL DEFAULT 'standard' CHECK (
        trust_tier IN ('tier_1_institutional', 'tier_2_verified_org', 'standard', 'untrusted')
    ),
    check_frequency_hours INTEGER NOT NULL DEFAULT 24 CHECK (check_frequency_hours >= 1),
    last_checked_at TIMESTAMPTZ,
    last_http_status INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. opportunities
CREATE TABLE IF NOT EXISTS public.opportunities (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE CHECK (char_length(trim(slug)) >= 2),
    title TEXT NOT NULL CHECK (char_length(trim(title)) >= 3),
    provider_name TEXT NOT NULL CHECK (char_length(trim(provider_name)) >= 2),
    organization_id TEXT REFERENCES public.organizations(id) ON DELETE SET NULL,
    category_slug TEXT NOT NULL REFERENCES public.opportunity_categories(slug) ON DELETE RESTRICT,
    source_id TEXT REFERENCES public.opportunity_sources(id) ON DELETE SET NULL,
    summary TEXT NOT NULL,
    description TEXT NOT NULL,
    application_url TEXT NOT NULL,
    source_url TEXT NOT NULL,
    location_mode TEXT NOT NULL DEFAULT 'Remote' CHECK (
        location_mode IN ('Remote', 'Hybrid', 'In-Person', 'Pan-India', 'International')
    ),
    location_label TEXT NOT NULL DEFAULT 'Remote',
    funding_type TEXT NOT NULL DEFAULT 'Funded' CHECK (
        funding_type IN ('Funded', 'Stipend', 'Prize', 'Free', 'Fee-Based', 'Partial Aid')
    ),
    compensation_label TEXT NOT NULL DEFAULT 'Funded / Stipend',
    is_fully_funded BOOLEAN NOT NULL DEFAULT FALSE,
    effort_level TEXT NOT NULL DEFAULT 'Medium' CHECK (
        effort_level IN ('Low', 'Medium', 'High', 'Intensive')
    ),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (
        status IN (
            'draft',
            'pending_review',
            'changes_requested',
            'approved',
            'published',
            'rejected',
            'expired',
            'archived'
        )
    ),
    verification_state TEXT NOT NULL DEFAULT 'unverified' CHECK (
        verification_state IN ('unverified', 'pending', 'verified', 'disputed', 'expired')
    ),
    is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    deadline_at TIMESTAMPTZ,
    deadline_state TEXT NOT NULL DEFAULT 'open' CHECK (
        deadline_state IN ('open', 'closing_soon', 'urgent_48h', 'rolling', 'expired', 'tba')
    ),
    published_at TIMESTAMPTZ,
    approved_by_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    last_verified_at TIMESTAMPTZ,
    verified_by_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    cycle_year INTEGER NOT NULL DEFAULT 2027 CHECK (cycle_year BETWEEN 2020 AND 2040),
    created_by_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- Editorial Governance Constraint: Published listings MUST be verified and approved by an admin/moderator
    CONSTRAINT chk_published_requires_admin_and_verified CHECK (
        status <> 'published'
        OR (is_verified = TRUE AND verification_state = 'verified' AND approved_by_uid IS NOT NULL)
    )
);

DROP TRIGGER IF EXISTS trg_opportunities_updated_at ON public.opportunities;
CREATE TRIGGER trg_opportunities_updated_at
    BEFORE UPDATE ON public.opportunities
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- 4. opportunity_eligibility
CREATE TABLE IF NOT EXISTS public.opportunity_eligibility (
    opportunity_id TEXT PRIMARY KEY REFERENCES public.opportunities(id) ON DELETE CASCADE,
    education_levels TEXT[] NOT NULL DEFAULT ARRAY['Undergraduate'],
    academic_streams TEXT[] NOT NULL DEFAULT ARRAY['All Streams'],
    eligible_graduation_years INTEGER[] NOT NULL DEFAULT '{}',
    citizenship_requirements TEXT[] NOT NULL DEFAULT ARRAY['Indian'],
    min_age INTEGER CHECK (min_age IS NULL OR min_age >= 13),
    max_age INTEGER CHECK (max_age IS NULL OR max_age <= 65),
    gender_focus TEXT NOT NULL DEFAULT 'All',
    custom_criteria_notes TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. opportunity_tags
CREATE TABLE IF NOT EXISTS public.opportunity_tags (
    id TEXT PRIMARY KEY,
    opportunity_id TEXT NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
    tag_slug TEXT NOT NULL,
    tag_label TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_opportunity_tag UNIQUE (opportunity_id, tag_slug)
);

-- 6. opportunity_cycles
CREATE TABLE IF NOT EXISTS public.opportunity_cycles (
    id TEXT PRIMARY KEY,
    opportunity_id TEXT NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
    cycle_label TEXT NOT NULL,
    cycle_year INTEGER NOT NULL CHECK (cycle_year BETWEEN 2020 AND 2040),
    opens_at TIMESTAMPTZ,
    closes_at TIMESTAMPTZ,
    results_at TIMESTAMPTZ,
    is_current BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_opportunity_cycle_year UNIQUE (opportunity_id, cycle_year)
);

-- 7. opportunity_freshness
CREATE TABLE IF NOT EXISTS public.opportunity_freshness (
    opportunity_id TEXT PRIMARY KEY REFERENCES public.opportunities(id) ON DELETE CASCADE,
    freshness_state TEXT NOT NULL DEFAULT 'verified_fresh' CHECK (
        freshness_state IN (
            'verified_fresh',
            'due_for_recheck',
            'stale_warning',
            'source_changed',
            'source_unreachable',
            'expired_closed'
        )
    ),
    freshness_score INTEGER NOT NULL DEFAULT 100 CHECK (freshness_score BETWEEN 0 AND 100),
    source_http_status INTEGER,
    content_hash TEXT,
    consecutive_failures INTEGER NOT NULL DEFAULT 0 CHECK (consecutive_failures >= 0),
    last_checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    next_check_due_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours'),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. opportunity_change_history
CREATE TABLE IF NOT EXISTS public.opportunity_change_history (
    id TEXT PRIMARY KEY,
    opportunity_id TEXT NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
    changed_by_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    change_type TEXT NOT NULL,
    changed_fields TEXT[] NOT NULL DEFAULT '{}',
    previous_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    new_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    reason TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
