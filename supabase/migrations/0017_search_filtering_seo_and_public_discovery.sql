-- =============================================================================
-- MaukaLoop — Migration 0017: Search Indexes, Organization Public Profiles & SEO (Prompt 26)
--
-- Performance-grade full-text search tsvector, GIN indexes, and composite indexes
-- for public opportunity discovery and verified organization public directories.
-- Compatible with both standard Supabase PostgreSQL and WASM embedded PGlite.
-- =============================================================================

-- 1. Full-text search tsvector generated column and GIN index on public.opportunities
ALTER TABLE public.opportunities
    ADD COLUMN IF NOT EXISTS search_tsv tsvector
    GENERATED ALWAYS AS (
        setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
        setweight(to_tsvector('english', coalesce(provider_name, '')), 'B') ||
        setweight(to_tsvector('english', coalesce(summary, '')), 'C') ||
        setweight(to_tsvector('english', coalesce(description, '')), 'D')
    ) STORED;

CREATE INDEX IF NOT EXISTS idx_opportunities_search_tsv
    ON public.opportunities USING gin (search_tsv)
    WHERE status = 'published';

-- 2. Lowercase text pattern B-tree indexes for fast prefix and case-insensitive search
CREATE INDEX IF NOT EXISTS idx_opportunities_title_lower_pattern
    ON public.opportunities (lower(title) text_pattern_ops)
    WHERE status = 'published';

CREATE INDEX IF NOT EXISTS idx_opportunities_provider_lower_pattern
    ON public.opportunities (lower(provider_name) text_pattern_ops)
    WHERE status = 'published';

-- 3. Multi-column composite index for public filtered listings & sorting
CREATE INDEX IF NOT EXISTS idx_opportunities_public_discovery_filters
    ON public.opportunities (status, category_slug, location_mode, deadline_at ASC)
    WHERE status = 'published';

-- 4. Full-text search tsvector generated column and GIN index on public.organizations
ALTER TABLE public.organizations
    ADD COLUMN IF NOT EXISTS search_tsv tsvector
    GENERATED ALWAYS AS (
        setweight(to_tsvector('english', coalesce(name, '')), 'A') ||
        setweight(to_tsvector('english', coalesce(legal_name, '')), 'B') ||
        setweight(to_tsvector('english', coalesce(description, '')), 'C')
    ) STORED;

CREATE INDEX IF NOT EXISTS idx_organizations_search_tsv
    ON public.organizations USING gin (search_tsv)
    WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_organizations_name_lower_pattern
    ON public.organizations (lower(name) text_pattern_ops)
    WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_organizations_slug_verified
    ON public.organizations (slug, verification_status, status)
    WHERE status = 'active';
