-- =============================================================================
-- Migration: 0013_extraction_intelligence_and_entity_resolution.sql
-- Purpose: Prompt 22 — AI Opportunity Extraction, India-Specific Normalization,
--          Field-Level Evidence, Extraction Cache & Cross-Source Entity Resolution
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Extend public.opportunity_provenance with Field-Level Evidence & Versioning
-- -----------------------------------------------------------------------------

ALTER TABLE public.opportunity_provenance
    ADD COLUMN IF NOT EXISTS field_evidence_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS validation_issues_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS extraction_model_version TEXT NOT NULL DEFAULT 'gemini-3-flash-preview',
    ADD COLUMN IF NOT EXISTS extraction_prompt_version TEXT NOT NULL DEFAULT 'prompt22-v2.1.0',
    ADD COLUMN IF NOT EXISTS normalization_version TEXT NOT NULL DEFAULT '22.1.0',
    ADD COLUMN IF NOT EXISTS taxonomy_version TEXT NOT NULL DEFAULT '22.1.0';

-- -----------------------------------------------------------------------------
-- 2. Extend public.ingestion_review_items with 9-Signal Breakdown & Overrides
-- -----------------------------------------------------------------------------

ALTER TABLE public.ingestion_review_items
    ADD COLUMN IF NOT EXISTS signal_breakdown_9_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS validation_issues_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS field_overrides_history_json JSONB NOT NULL DEFAULT '[]'::jsonb;

-- -----------------------------------------------------------------------------
-- 3. Extend public.source_raw_records with Extraction & Normalization Versioning
-- -----------------------------------------------------------------------------

ALTER TABLE public.source_raw_records
    ADD COLUMN IF NOT EXISTS extraction_version TEXT NOT NULL DEFAULT '22.1.0',
    ADD COLUMN IF NOT EXISTS normalization_version TEXT NOT NULL DEFAULT '22.1.0',
    ADD COLUMN IF NOT EXISTS structured_extraction_json JSONB NOT NULL DEFAULT '{}'::jsonb;

-- -----------------------------------------------------------------------------
-- 4. Content-Hash Extraction Cache Table (AI Cost & Performance Control)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.source_extraction_cache (
    content_hash_sha256 TEXT PRIMARY KEY,
    source_id TEXT NOT NULL REFERENCES public.opportunity_sources(id) ON DELETE CASCADE,
    extraction_method TEXT NOT NULL DEFAULT 'deterministic_only'
        CHECK (extraction_method IN ('deterministic_only', 'hybrid_deterministic_and_gemini', 'cached_reuse')),
    model_name TEXT NOT NULL DEFAULT 'gemini-3-flash-preview',
    prompt_version TEXT NOT NULL DEFAULT 'prompt22-v2.1.0',
    schema_version TEXT NOT NULL DEFAULT 'schema22-v2.1.0',
    normalization_version TEXT NOT NULL DEFAULT '22.1.0',
    taxonomy_version TEXT NOT NULL DEFAULT '22.1.0',
    structured_output_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    hit_count INTEGER NOT NULL DEFAULT 0 CHECK (hit_count >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_accessed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 5. Cross-Source Entity Resolution Links Table
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.opportunity_cross_source_links (
    id TEXT PRIMARY KEY,
    canonical_opportunity_id TEXT NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
    source_id TEXT NOT NULL REFERENCES public.opportunity_sources(id) ON DELETE CASCADE,
    raw_record_id TEXT REFERENCES public.source_raw_records(id) ON DELETE SET NULL,
    source_url TEXT NOT NULL,
    canonical_url TEXT NOT NULL,
    trust_rank INTEGER NOT NULL DEFAULT 50 CHECK (trust_rank >= 0 AND trust_rank <= 100),
    is_preferred_primary BOOLEAN NOT NULL DEFAULT FALSE,
    discrepancies_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    requires_moderator_review BOOLEAN NOT NULL DEFAULT FALSE,
    discovered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (canonical_opportunity_id, source_id, canonical_url)
);

DROP TRIGGER IF EXISTS trg_opportunity_cross_source_links_updated_at ON public.opportunity_cross_source_links;
CREATE TRIGGER trg_opportunity_cross_source_links_updated_at
    BEFORE UPDATE ON public.opportunity_cross_source_links
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- -----------------------------------------------------------------------------
-- 6. Enable & Force Row-Level Security on New Prompt 22 Tables
-- -----------------------------------------------------------------------------

ALTER TABLE public.source_extraction_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.source_extraction_cache FORCE ROW LEVEL SECURITY;

ALTER TABLE public.opportunity_cross_source_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opportunity_cross_source_links FORCE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.source_extraction_cache TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.opportunity_cross_source_links TO anon, authenticated, service_role;

DROP POLICY IF EXISTS source_extraction_cache_service_role_all ON public.source_extraction_cache;
CREATE POLICY source_extraction_cache_service_role_all ON public.source_extraction_cache
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS opportunity_cross_source_links_service_role_all ON public.opportunity_cross_source_links;
CREATE POLICY opportunity_cross_source_links_service_role_all ON public.opportunity_cross_source_links
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS source_extraction_cache_admin_policy ON public.source_extraction_cache;
CREATE POLICY source_extraction_cache_admin_policy ON public.source_extraction_cache
    FOR ALL TO authenticated
    USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly']))
    WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']));

DROP POLICY IF EXISTS opportunity_cross_source_links_select_public ON public.opportunity_cross_source_links;
CREATE POLICY opportunity_cross_source_links_select_public ON public.opportunity_cross_source_links
    FOR SELECT TO anon, authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.opportunities o
            WHERE o.id = opportunity_cross_source_links.canonical_opportunity_id
              AND o.status = 'published'
              AND o.is_verified = TRUE
        )
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly'])
    );

DROP POLICY IF EXISTS opportunity_cross_source_links_write_admin ON public.opportunity_cross_source_links;
CREATE POLICY opportunity_cross_source_links_write_admin ON public.opportunity_cross_source_links
    FOR ALL TO authenticated
    USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']))
    WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']));

-- -----------------------------------------------------------------------------
-- 7. Performance Indexes for Extraction Cache & Cross-Source Entity Links
-- -----------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_source_extraction_cache_source
    ON public.source_extraction_cache (source_id, last_accessed_at DESC);

CREATE INDEX IF NOT EXISTS idx_opportunity_cross_source_links_opp
    ON public.opportunity_cross_source_links (canonical_opportunity_id, is_preferred_primary DESC, trust_rank DESC);
