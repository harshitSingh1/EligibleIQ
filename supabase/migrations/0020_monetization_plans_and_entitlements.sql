-- =============================================================================
-- MaukaLoop — Migration 0020: Monetization, Premium Plans & Partnership Strategy
-- (Prompt 30)
--
-- 1. Creates student_subscriptions table for free/pro entitlements.
-- 2. Creates organization_subscriptions table for employer & campus partner tiers.
-- 3. Creates sponsored_placements table for transparent ad disclosures.
-- 4. Creates pricing_experiments table for commercial hypothesis tracking.
-- 5. Configures Row-Level Security (RLS) guaranteeing student data privacy & tenant isolation.
-- =============================================================================

-- 1. Student Subscriptions Table
CREATE TABLE IF NOT EXISTS public.student_subscriptions (
    id TEXT PRIMARY KEY,
    student_uid TEXT NOT NULL REFERENCES public.profiles(firebase_uid) ON DELETE CASCADE,
    plan_id TEXT NOT NULL DEFAULT 'free'
        CHECK (plan_id IN ('free', 'pro_monthly', 'pro_annual')),
    status TEXT NOT NULL DEFAULT 'free_tier'
        CHECK (status IN ('active', 'trialing', 'cancelled', 'expired', 'past_due', 'free_tier')),
    billing_cycle TEXT NOT NULL DEFAULT 'lifetime_free'
        CHECK (billing_cycle IN ('monthly', 'annual', 'lifetime_free')),
    currency TEXT NOT NULL DEFAULT 'INR',
    amount_inr NUMERIC(10,2) NOT NULL DEFAULT 0.00 CHECK (amount_inr >= 0),
    trial_ends_at TIMESTAMPTZ,
    current_period_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    current_period_end TIMESTAMPTZ,
    cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
    entitlements JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_student_subscription UNIQUE (student_uid)
);

CREATE INDEX IF NOT EXISTS idx_student_subscriptions_status
    ON public.student_subscriptions (plan_id, status);

-- 2. Organization Subscriptions Table (Employer & Campus Partner Radar)
CREATE TABLE IF NOT EXISTS public.organization_subscriptions (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    package_id TEXT NOT NULL DEFAULT 'starter_free'
        CHECK (package_id IN ('starter_free', 'employer_standard', 'campus_partner', 'institutional_sponsor')),
    status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'trialing', 'cancelled', 'expired', 'past_due')),
    billing_cycle TEXT NOT NULL DEFAULT 'annual'
        CHECK (billing_cycle IN ('quarterly', 'annual', 'lifetime_free')),
    currency TEXT NOT NULL DEFAULT 'INR',
    amount_inr NUMERIC(10,2) NOT NULL DEFAULT 0.00 CHECK (amount_inr >= 0),
    active_listings_limit INTEGER NOT NULL DEFAULT 3 CHECK (active_listings_limit >= 1),
    features JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_org_subscription UNIQUE (organization_id)
);

CREATE INDEX IF NOT EXISTS idx_org_subscriptions_package
    ON public.organization_subscriptions (package_id, status);

-- 3. Sponsored Placements Table (Ethical Transparency)
CREATE TABLE IF NOT EXISTS public.sponsored_placements (
    id TEXT PRIMARY KEY,
    campaign_id TEXT REFERENCES public.campaigns(id) ON DELETE SET NULL,
    opportunity_id TEXT REFERENCES public.opportunities(id) ON DELETE SET NULL,
    organization_id TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    sponsorship_tier TEXT NOT NULL DEFAULT 'standard_spotlight'
        CHECK (sponsorship_tier IN ('standard_spotlight', 'category_featured', 'digest_sponsor')),
    label_text TEXT NOT NULL DEFAULT 'Sponsored',
    disclosure_notes TEXT NOT NULL,
    starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ends_at TIMESTAMPTZ NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    impressions_count INTEGER NOT NULL DEFAULT 0 CHECK (impressions_count >= 0),
    clicks_count INTEGER NOT NULL DEFAULT 0 CHECK (clicks_count >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sponsored_placements_active
    ON public.sponsored_placements (is_active, starts_at, ends_at);

-- 4. Pricing Experiments & Promotions Table
CREATE TABLE IF NOT EXISTS public.pricing_experiments (
    id TEXT PRIMARY KEY,
    experiment_name TEXT NOT NULL,
    target_audience TEXT NOT NULL CHECK (target_audience IN ('student', 'organization', 'college')),
    hypothesis TEXT NOT NULL,
    variant_config JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'running', 'concluded', 'archived')),
    validation_status TEXT NOT NULL DEFAULT 'proposed_exploratory'
        CHECK (validation_status IN ('proposed_exploratory', 'market_validated', 'deprecated')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pricing_experiments_status
    ON public.pricing_experiments (status, target_audience);

-- 5. Row-Level Security
ALTER TABLE public.student_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_subscriptions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.organization_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_subscriptions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.sponsored_placements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sponsored_placements FORCE ROW LEVEL SECURITY;

ALTER TABLE public.pricing_experiments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pricing_experiments FORCE ROW LEVEL SECURITY;

-- Students can read their own subscription
DROP POLICY IF EXISTS p_student_subscriptions_owner ON public.student_subscriptions;
CREATE POLICY p_student_subscriptions_owner ON public.student_subscriptions
    FOR SELECT
    USING (
        student_uid = public.app_current_firebase_uid()
        OR EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.firebase_uid = public.app_current_firebase_uid()
              AND p.primary_role = 'admin'
        )
    );

-- Admins can manage student subscriptions
DROP POLICY IF EXISTS p_student_subscriptions_admin ON public.student_subscriptions;
CREATE POLICY p_student_subscriptions_admin ON public.student_subscriptions
    FOR ALL
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.firebase_uid = public.app_current_firebase_uid()
              AND p.primary_role = 'admin'
        )
    );

-- Public can read active sponsored placements (transparency)
DROP POLICY IF EXISTS p_sponsored_placements_read_all ON public.sponsored_placements;
CREATE POLICY p_sponsored_placements_read_all ON public.sponsored_placements
    FOR SELECT
    USING (is_active = TRUE);

-- Admins can manage sponsored placements
DROP POLICY IF EXISTS p_sponsored_placements_admin ON public.sponsored_placements;
CREATE POLICY p_sponsored_placements_admin ON public.sponsored_placements
    FOR ALL
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.firebase_uid = public.app_current_firebase_uid()
              AND p.primary_role = 'admin'
        )
    );

-- Admins can manage pricing experiments
DROP POLICY IF EXISTS p_pricing_experiments_admin ON public.pricing_experiments;
CREATE POLICY p_pricing_experiments_admin ON public.pricing_experiments
    FOR ALL
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.firebase_uid = public.app_current_firebase_uid()
              AND p.primary_role = 'admin'
        )
    );

-- Grants
GRANT SELECT ON public.student_subscriptions TO authenticated;
GRANT SELECT ON public.sponsored_placements TO anon, authenticated;
GRANT ALL ON public.student_subscriptions TO authenticated;
GRANT ALL ON public.organization_subscriptions TO authenticated;
GRANT ALL ON public.sponsored_placements TO authenticated;
GRANT ALL ON public.pricing_experiments TO authenticated;
