-- =============================================================================
-- Migration: 0012_source_registry_and_ingestion.sql
-- Domain: Prompt 21 — Opportunity Source Registry, Connector Framework,
--         Unified Ingestion Pipeline, Provenance, and Review Governance
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Extend public.opportunity_sources with Full 24-Field Source Registry Schema
-- -----------------------------------------------------------------------------

ALTER TABLE public.opportunity_sources
    ADD COLUMN IF NOT EXISTS source_category TEXT NOT NULL DEFAULT 'official_government_ministry'
        CHECK (source_category IN (
            'official_government_ministry',
            'official_university_research_institute',
            'official_corporate_foundation_csr',
            'authorized_partner_feed',
            'verified_organizer_portal',
            'public_rss_structured_feed'
        )),
    ADD COLUMN IF NOT EXISTS ingestion_method TEXT NOT NULL DEFAULT 'permitted_public_web_crawler'
        CHECK (ingestion_method IN (
            'official_api',
            'authorized_partner_feed',
            'permitted_public_web_crawler',
            'rss_atom_feed',
            'manual_submission',
            'organization_portal_submission',
            'admin_created'
        )),
    ADD COLUMN IF NOT EXISTS owner_organization_id TEXT REFERENCES public.organizations(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS official_website_url TEXT NOT NULL DEFAULT 'https://india.gov.in',
    ADD COLUMN IF NOT EXISTS source_endpoint_url TEXT NOT NULL DEFAULT 'https://india.gov.in',
    ADD COLUMN IF NOT EXISTS canonical_domain TEXT NOT NULL DEFAULT 'india.gov.in',
    ADD COLUMN IF NOT EXISTS allowed_domains TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN IF NOT EXISTS country_region_scope TEXT NOT NULL DEFAULT 'Pan-India',
    ADD COLUMN IF NOT EXISTS opportunity_categories_supported TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN IF NOT EXISTS education_levels_supported TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN IF NOT EXISTS permission_status TEXT NOT NULL DEFAULT 'robots_txt_permitted'
        CHECK (permission_status IN (
            'explicit_api_terms',
            'partner_agreement',
            'public_rss_feed',
            'robots_txt_permitted',
            'organization_self_submitted',
            'prohibited_or_unverified'
        )),
    ADD COLUMN IF NOT EXISTS permission_basis TEXT NOT NULL DEFAULT 'Public government/academic portal with robots.txt compliance',
    ADD COLUMN IF NOT EXISTS robots_txt_status TEXT NOT NULL DEFAULT 'permitted'
        CHECK (robots_txt_status IN ('permitted', 'disallowed', 'not_applicable', 'unreachable', 'unverified')),
    ADD COLUMN IF NOT EXISTS terms_notes TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS attribution_requirement TEXT NOT NULL DEFAULT 'Cite official organizing institution and canonical application URL',
    ADD COLUMN IF NOT EXISTS evidence_urls TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'verified'
        CHECK (verification_status IN ('unverified', 'pending_verification', 'verified', 'rejected')),
    ADD COLUMN IF NOT EXISTS lifecycle_state TEXT NOT NULL DEFAULT 'Active'
        CHECK (lifecycle_state IN (
            'Draft',
            'Pending Verification',
            'Active',
            'Paused',
            'Degraded',
            'Disabled',
            'Rejected'
        )),
    ADD COLUMN IF NOT EXISTS freshness_status TEXT NOT NULL DEFAULT 'fresh'
        CHECK (freshness_status IN ('fresh', 'stale', 'expired_check', 'unchecked')),
    ADD COLUMN IF NOT EXISTS polling_interval_minutes INTEGER NOT NULL DEFAULT 720
        CHECK (polling_interval_minutes >= 5 AND polling_interval_minutes <= 43200),
    ADD COLUMN IF NOT EXISTS rate_limit_per_minute INTEGER NOT NULL DEFAULT 10
        CHECK (rate_limit_per_minute >= 1 AND rate_limit_per_minute <= 600),
    ADD COLUMN IF NOT EXISTS timeout_ms INTEGER NOT NULL DEFAULT 8000
        CHECK (timeout_ms >= 1000 AND timeout_ms <= 60000),
    ADD COLUMN IF NOT EXISTS max_records_per_run INTEGER NOT NULL DEFAULT 100
        CHECK (max_records_per_run >= 1 AND max_records_per_run <= 2000),
    ADD COLUMN IF NOT EXISTS last_sync_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_success_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_error_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_error_summary TEXT,
    ADD COLUMN IF NOT EXISTS created_by TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS verified_by TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL;

-- -----------------------------------------------------------------------------
-- 2. Source Connector Configurations (Non-secret settings + Server Env Key Ref)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.source_connector_configs (
    id TEXT PRIMARY KEY,
    source_id TEXT NOT NULL UNIQUE REFERENCES public.opportunity_sources(id) ON DELETE CASCADE,
    connector_type TEXT NOT NULL
        CHECK (connector_type IN (
            'official_api',
            'rss_atom_feed',
            'permitted_web_crawler',
            'manual_and_org_submission'
        )),
    auth_mode TEXT NOT NULL DEFAULT 'none'
        CHECK (auth_mode IN ('none', 'bearer_env_ref', 'api_key_header_env_ref', 'hmac_partner_env_ref')),
    secret_env_var_name TEXT,
    endpoint_url TEXT NOT NULL,
    http_method TEXT NOT NULL DEFAULT 'GET' CHECK (http_method IN ('GET', 'POST')),
    request_headers_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    pagination_config_json JSONB NOT NULL DEFAULT '{"mode": "none", "maxPages": 1}'::jsonb,
    field_mapping_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    crawl_policy_json JSONB NOT NULL DEFAULT '{"maxDepth": 1, "maxResponseBytes": 524288, "requireRobotsTxt": true}'::jsonb,
    gemini_extraction_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_source_connector_configs_updated_at ON public.source_connector_configs;
CREATE TRIGGER trg_source_connector_configs_updated_at
    BEFORE UPDATE ON public.source_connector_configs
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. Source Sync Jobs & Worker Leases
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.source_sync_jobs (
    id TEXT PRIMARY KEY,
    source_id TEXT NOT NULL REFERENCES public.opportunity_sources(id) ON DELETE CASCADE,
    trigger_type TEXT NOT NULL DEFAULT 'scheduled_worker'
        CHECK (trigger_type IN ('scheduled_worker', 'manual_admin', 'webhook_partner', 'submission_intake')),
    connector_type TEXT NOT NULL,
    idempotency_key TEXT NOT NULL UNIQUE,
    worker_lease_owner TEXT,
    lease_expires_at TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'running', 'succeeded', 'partial_success', 'failed', 'dead_letter', 'cancelled')),
    attempt_number INTEGER NOT NULL DEFAULT 1 CHECK (attempt_number >= 1),
    max_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts >= 1 AND max_attempts <= 10),
    next_retry_at TIMESTAMPTZ,
    records_discovered INTEGER NOT NULL DEFAULT 0 CHECK (records_discovered >= 0),
    records_normalized INTEGER NOT NULL DEFAULT 0 CHECK (records_normalized >= 0),
    records_created INTEGER NOT NULL DEFAULT 0 CHECK (records_created >= 0),
    records_updated INTEGER NOT NULL DEFAULT 0 CHECK (records_updated >= 0),
    duplicates_flagged INTEGER NOT NULL DEFAULT 0 CHECK (duplicates_flagged >= 0),
    review_items_created INTEGER NOT NULL DEFAULT 0 CHECK (review_items_created >= 0),
    changes_detected INTEGER NOT NULL DEFAULT 0 CHECK (changes_detected >= 0),
    error_code TEXT,
    error_summary TEXT,
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    triggered_by_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_source_sync_jobs_updated_at ON public.source_sync_jobs;
CREATE TRIGGER trg_source_sync_jobs_updated_at
    BEFORE UPDATE ON public.source_sync_jobs
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. Source Sync Checkpoints (Incremental Cursors, ETag & Last-Modified)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.source_sync_checkpoints (
    source_id TEXT PRIMARY KEY REFERENCES public.opportunity_sources(id) ON DELETE CASCADE,
    last_sync_job_id TEXT REFERENCES public.source_sync_jobs(id) ON DELETE SET NULL,
    last_cursor TEXT,
    last_etag TEXT,
    last_modified_header TEXT,
    last_published_marker TEXT,
    last_record_hash TEXT,
    checkpoint_metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_source_sync_checkpoints_updated_at ON public.source_sync_checkpoints;
CREATE TRIGGER trg_source_sync_checkpoints_updated_at
    BEFORE UPDATE ON public.source_sync_checkpoints
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- -----------------------------------------------------------------------------
-- 5. Source Raw Discovery Records (Minimized Evidence & Content Hash)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.source_raw_records (
    id TEXT PRIMARY KEY,
    source_id TEXT NOT NULL REFERENCES public.opportunity_sources(id) ON DELETE CASCADE,
    sync_job_id TEXT REFERENCES public.source_sync_jobs(id) ON DELETE SET NULL,
    external_record_id TEXT,
    source_url TEXT NOT NULL,
    canonical_url TEXT NOT NULL,
    content_hash_sha256 TEXT NOT NULL,
    raw_title TEXT,
    raw_organization TEXT,
    raw_deadline_text TEXT,
    raw_payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    minimal_snippet_text TEXT NOT NULL DEFAULT '',
    processing_status TEXT NOT NULL DEFAULT 'discovered'
        CHECK (processing_status IN ('discovered', 'normalized', 'duplicate_skipped', 'routed_to_review', 'rejected_invalid')),
    linked_opportunity_id TEXT REFERENCES public.opportunities(id) ON DELETE SET NULL,
    fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 6. Opportunity Provenance & Verification State Tracking
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.opportunity_provenance (
    id TEXT PRIMARY KEY,
    opportunity_id TEXT NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
    source_id TEXT NOT NULL REFERENCES public.opportunity_sources(id) ON DELETE RESTRICT,
    raw_record_id TEXT REFERENCES public.source_raw_records(id) ON DELETE SET NULL,
    acquisition_method TEXT NOT NULL
        CHECK (acquisition_method IN (
            'official_api',
            'authorized_partner_feed',
            'permitted_public_web_crawler',
            'rss_atom_feed',
            'manual_submission',
            'organization_portal_submission',
            'admin_created'
        )),
    source_url TEXT NOT NULL,
    canonical_url TEXT NOT NULL,
    attribution_text TEXT NOT NULL DEFAULT '',
    permission_basis TEXT NOT NULL DEFAULT '',
    verification_state TEXT NOT NULL DEFAULT 'Unverified'
        CHECK (verification_state IN (
            'Unverified',
            'Source Checked',
            'Eligibility Checked',
            'Deadline Checked',
            'Fully Reviewed',
            'Rejected'
        )),
    field_confidence_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    uncertain_fields TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    gemini_assisted BOOLEAN NOT NULL DEFAULT FALSE,
    first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_verified_at TIMESTAMPTZ,
    verified_by_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    reviewer_notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (opportunity_id, source_id)
);

DROP TRIGGER IF EXISTS trg_opportunity_provenance_updated_at ON public.opportunity_provenance;
CREATE TRIGGER trg_opportunity_provenance_updated_at
    BEFORE UPDATE ON public.opportunity_provenance
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- -----------------------------------------------------------------------------
-- 7. Ingestion Discovery & Material-Change Review Queue
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.ingestion_review_items (
    id TEXT PRIMARY KEY,
    source_id TEXT NOT NULL REFERENCES public.opportunity_sources(id) ON DELETE CASCADE,
    sync_job_id TEXT REFERENCES public.source_sync_jobs(id) ON DELETE SET NULL,
    raw_record_id TEXT REFERENCES public.source_raw_records(id) ON DELETE SET NULL,
    candidate_opportunity_id TEXT,
    matched_opportunity_id TEXT REFERENCES public.opportunities(id) ON DELETE SET NULL,
    review_type TEXT NOT NULL
        CHECK (review_type IN (
            'new_discovery',
            'duplicate_conflict',
            'recurring_cycle_separation',
            'material_field_change',
            'incomplete_or_uncertain_fields',
            'organization_portal_submission',
            'manual_submission'
        )),
    queue_state TEXT NOT NULL DEFAULT 'Pending Review'
        CHECK (queue_state IN (
            'Draft',
            'Pending Review',
            'Needs Clarification',
            'Approved',
            'Published',
            'Rejected',
            'Archived'
        )),
    verification_state TEXT NOT NULL DEFAULT 'Unverified'
        CHECK (verification_state IN (
            'Unverified',
            'Source Checked',
            'Eligibility Checked',
            'Deadline Checked',
            'Fully Reviewed',
            'Rejected'
        )),
    priority TEXT NOT NULL DEFAULT 'normal'
        CHECK (priority IN ('low', 'normal', 'high', 'critical')),
    candidate_title TEXT NOT NULL,
    organization_name TEXT NOT NULL,
    official_url TEXT NOT NULL,
    canonical_url TEXT NOT NULL,
    normalized_candidate_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    duplicate_stage TEXT,
    similarity_score NUMERIC(5,2),
    field_conflicts_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    uncertain_fields TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    change_diff_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    reviewer_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    reviewer_decision TEXT,
    reviewer_notes TEXT,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_ingestion_review_items_updated_at ON public.ingestion_review_items;
CREATE TRIGGER trg_ingestion_review_items_updated_at
    BEFORE UPDATE ON public.ingestion_review_items
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- -----------------------------------------------------------------------------
-- 8. Immutable Source Audit History (Append-Only)
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.source_audit_history (
    id TEXT PRIMARY KEY,
    source_id TEXT NOT NULL REFERENCES public.opportunity_sources(id) ON DELETE CASCADE,
    actor_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    actor_email TEXT NOT NULL,
    action_type TEXT NOT NULL
        CHECK (action_type IN (
            'SOURCE_CREATED',
            'SOURCE_UPDATED',
            'SOURCE_SUBMITTED_FOR_VERIFICATION',
            'SOURCE_VERIFIED',
            'SOURCE_REJECTED',
            'SOURCE_PAUSED',
            'SOURCE_RESUMED',
            'SOURCE_DEGRADED',
            'SOURCE_DISABLED',
            'CONNECTOR_CONFIG_UPDATED',
            'SYNC_JOB_TRIGGERED'
        )),
    previous_state_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    new_state_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    reason TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION public.trigger_prevent_source_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'source_audit_history is append-only: % operations are forbidden', TG_OP;
END;
$$;

DROP TRIGGER IF EXISTS trg_source_audit_history_immutable ON public.source_audit_history;
CREATE TRIGGER trg_source_audit_history_immutable
    BEFORE UPDATE OR DELETE ON public.source_audit_history
    FOR EACH ROW EXECUTE FUNCTION public.trigger_prevent_source_audit_mutation();

-- -----------------------------------------------------------------------------
-- 9. Enable & Force Row-Level Security on All 7 New Ingestion Tables
-- -----------------------------------------------------------------------------

ALTER TABLE public.source_connector_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.source_connector_configs FORCE ROW LEVEL SECURITY;

ALTER TABLE public.source_sync_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.source_sync_jobs FORCE ROW LEVEL SECURITY;

ALTER TABLE public.source_sync_checkpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.source_sync_checkpoints FORCE ROW LEVEL SECURITY;

ALTER TABLE public.source_raw_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.source_raw_records FORCE ROW LEVEL SECURITY;

ALTER TABLE public.opportunity_provenance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opportunity_provenance FORCE ROW LEVEL SECURITY;

ALTER TABLE public.ingestion_review_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ingestion_review_items FORCE ROW LEVEL SECURITY;

ALTER TABLE public.source_audit_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.source_audit_history FORCE ROW LEVEL SECURITY;

-- Grant base privileges so RLS policies govern row visibility
GRANT SELECT, INSERT, UPDATE, DELETE ON public.source_connector_configs TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.source_sync_jobs TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.source_sync_checkpoints TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.source_raw_records TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.opportunity_provenance TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ingestion_review_items TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.source_audit_history TO anon, authenticated, service_role;

-- Service role full bypass policies
DO $$
DECLARE
    tbl TEXT;
    ingestion_tables TEXT[] := ARRAY[
        'source_connector_configs',
        'source_sync_jobs',
        'source_sync_checkpoints',
        'source_raw_records',
        'opportunity_provenance',
        'ingestion_review_items',
        'source_audit_history'
    ];
BEGIN
    FOREACH tbl IN ARRAY ingestion_tables LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I_service_role_all ON public.%I;', tbl, tbl);
        EXECUTE format(
            'CREATE POLICY %I_service_role_all ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true);',
            tbl, tbl
        );
    END LOOP;
END
$$;

-- Admin-only policies for internal connector configs, sync jobs, checkpoints, raw records, review queue, and source audit history
DROP POLICY IF EXISTS source_connector_configs_admin_policy ON public.source_connector_configs;
CREATE POLICY source_connector_configs_admin_policy ON public.source_connector_configs
    FOR ALL TO authenticated
    USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'verification_reviewer']))
    WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

DROP POLICY IF EXISTS source_sync_jobs_admin_policy ON public.source_sync_jobs;
CREATE POLICY source_sync_jobs_admin_policy ON public.source_sync_jobs
    FOR ALL TO authenticated
    USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly']))
    WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']));

DROP POLICY IF EXISTS source_sync_checkpoints_admin_policy ON public.source_sync_checkpoints;
CREATE POLICY source_sync_checkpoints_admin_policy ON public.source_sync_checkpoints
    FOR ALL TO authenticated
    USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'support_readonly']))
    WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

DROP POLICY IF EXISTS source_raw_records_admin_policy ON public.source_raw_records;
CREATE POLICY source_raw_records_admin_policy ON public.source_raw_records
    FOR ALL TO authenticated
    USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly']))
    WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator']));

DROP POLICY IF EXISTS ingestion_review_items_admin_policy ON public.ingestion_review_items;
CREATE POLICY ingestion_review_items_admin_policy ON public.ingestion_review_items
    FOR ALL TO authenticated
    USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly']))
    WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']));

DROP POLICY IF EXISTS source_audit_history_select_admin ON public.source_audit_history;
CREATE POLICY source_audit_history_select_admin ON public.source_audit_history
    FOR SELECT TO authenticated
    USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly']));

DROP POLICY IF EXISTS source_audit_history_insert_admin ON public.source_audit_history;
CREATE POLICY source_audit_history_insert_admin ON public.source_audit_history
    FOR INSERT TO authenticated
    WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']));

-- Opportunity provenance: public/authenticated can view provenance for published verified opportunities; admins can manage all
DROP POLICY IF EXISTS opportunity_provenance_select_public ON public.opportunity_provenance;
CREATE POLICY opportunity_provenance_select_public ON public.opportunity_provenance
    FOR SELECT TO anon, authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.opportunities o
            WHERE o.id = opportunity_provenance.opportunity_id
              AND o.status = 'published'
              AND o.is_verified = TRUE
        )
        OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly'])
    );

DROP POLICY IF EXISTS opportunity_provenance_write_admin ON public.opportunity_provenance;
CREATE POLICY opportunity_provenance_write_admin ON public.opportunity_provenance
    FOR ALL TO authenticated
    USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']))
    WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']));

-- Allow organization members to read their own organization-owned opportunity_sources
DROP POLICY IF EXISTS opportunity_sources_org_owner_select ON public.opportunity_sources;
CREATE POLICY opportunity_sources_org_owner_select ON public.opportunity_sources
    FOR SELECT TO authenticated
    USING (
        owner_organization_id IS NOT NULL
        AND public.is_active_org_member(owner_organization_id, ARRAY['owner', 'admin', 'editor', 'viewer'])
    );

-- -----------------------------------------------------------------------------
-- 10. Indexes for Source Registry, Sync Jobs, Raw Records & Review Queue
-- -----------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_opportunity_sources_lifecycle_domain
    ON public.opportunity_sources (lifecycle_state, canonical_domain);

CREATE INDEX IF NOT EXISTS idx_source_sync_jobs_source_status
    ON public.source_sync_jobs (source_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_source_raw_records_hash
    ON public.source_raw_records (source_id, content_hash_sha256);

CREATE INDEX IF NOT EXISTS idx_ingestion_review_items_queue
    ON public.ingestion_review_items (queue_state, priority, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_opportunity_provenance_opp
    ON public.opportunity_provenance (opportunity_id, verification_state);
