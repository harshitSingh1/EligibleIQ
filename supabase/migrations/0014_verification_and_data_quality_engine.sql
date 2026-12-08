-- =============================================================================
-- MaukaLoop — Migration 0014: Opportunity Verification, Official Link Checking,
-- Deadline Intelligence, Configurable Freshness Policies & Explainable Data-Quality Scoring
-- (Prompt 23)
-- =============================================================================

-- 1. Extend public.opportunity_provenance with deadline intelligence & freshness tracking columns
ALTER TABLE public.opportunity_provenance
  ADD COLUMN IF NOT EXISTS deadline_state TEXT NOT NULL DEFAULT 'awaiting_verification'
    CHECK (deadline_state IN (
      'confirmed_deadline',
      'date_only_deadline',
      'exact_timestamp_deadline',
      'rolling_applications',
      'no_deadline_published',
      'tentative_or_estimated',
      'conflicting_deadline',
      'expired_deadline',
      'awaiting_verification'
    )),
  ADD COLUMN IF NOT EXISTS interpreted_timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  ADD COLUMN IF NOT EXISTS last_link_verification_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_deadline_verification_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS next_scheduled_verification_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS consecutive_verification_failures INTEGER NOT NULL DEFAULT 0 CHECK (consecutive_verification_failures >= 0);

-- 2. Extend public.ingestion_review_items with quality score, link verification status, and publication gate summary
ALTER TABLE public.ingestion_review_items
  ADD COLUMN IF NOT EXISTS quality_score INTEGER NOT NULL DEFAULT 0 CHECK (quality_score >= 0 AND quality_score <= 100),
  ADD COLUMN IF NOT EXISTS quality_band TEXT NOT NULL DEFAULT 'Low Quality — Needs Review'
    CHECK (quality_band IN ('High Quality', 'Acceptable', 'Low Quality — Needs Review', 'Blocked')),
  ADD COLUMN IF NOT EXISTS link_classification TEXT NOT NULL DEFAULT 'unknown'
    CHECK (link_classification IN (
      'valid',
      'redirected',
      'temporarily_unavailable',
      'not_found',
      'access_restricted',
      'invalid_url',
      'suspicious_destination',
      'unknown'
    )),
  ADD COLUMN IF NOT EXISTS publication_gates_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS verification_history_json JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 3. Official Link & Source Verification Audit Table (public.opportunity_link_verifications)
CREATE TABLE IF NOT EXISTS public.opportunity_link_verifications (
  id TEXT PRIMARY KEY,
  opportunity_id TEXT REFERENCES public.opportunities(id) ON DELETE CASCADE,
  review_item_id TEXT REFERENCES public.ingestion_review_items(id) ON DELETE CASCADE,
  source_id TEXT REFERENCES public.opportunity_sources(id) ON DELETE SET NULL,
  original_url TEXT NOT NULL,
  canonical_url TEXT NOT NULL,
  final_destination_url TEXT NOT NULL,
  classification TEXT NOT NULL
    CHECK (classification IN (
      'valid',
      'redirected',
      'temporarily_unavailable',
      'not_found',
      'access_restricted',
      'invalid_url',
      'suspicious_destination',
      'unknown'
    )),
  destination_page_type TEXT NOT NULL DEFAULT 'unknown'
    CHECK (destination_page_type IN (
      'official_application_page',
      'official_announcement_notice',
      'generic_portal_landing',
      'unrelated_or_parked_page',
      'login_or_access_gate',
      'unknown'
    )),
  http_status INTEGER,
  content_type TEXT,
  response_bytes INTEGER NOT NULL DEFAULT 0 CHECK (response_bytes >= 0),
  redirect_count INTEGER NOT NULL DEFAULT 0 CHECK (redirect_count >= 0),
  redirect_chain_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ssrf_safe BOOLEAN NOT NULL DEFAULT TRUE,
  domain_matches_registered_source BOOLEAN NOT NULL DEFAULT TRUE,
  is_temporary_failure BOOLEAN NOT NULL DEFAULT FALSE,
  is_confirmed_broken BOOLEAN NOT NULL DEFAULT FALSE,
  reason TEXT NOT NULL DEFAULT '',
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cache_expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '15 minutes')
);

-- 4. Explainable 11-Dimension Data Quality Assessment Table (public.opportunity_quality_assessments)
CREATE TABLE IF NOT EXISTS public.opportunity_quality_assessments (
  id TEXT PRIMARY KEY,
  opportunity_id TEXT REFERENCES public.opportunities(id) ON DELETE CASCADE,
  review_item_id TEXT REFERENCES public.ingestion_review_items(id) ON DELETE CASCADE,
  overall_score INTEGER NOT NULL CHECK (overall_score >= 0 AND overall_score <= 100),
  quality_band TEXT NOT NULL
    CHECK (quality_band IN ('High Quality', 'Acceptable', 'Low Quality — Needs Review', 'Blocked')),
  dimension_scores_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  missing_information_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  warnings_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  blocking_issues_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_publishable BOOLEAN NOT NULL DEFAULT FALSE,
  evaluated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Enable & Force Row-Level Security (RLS) on new tables
ALTER TABLE public.opportunity_link_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opportunity_link_verifications FORCE ROW LEVEL SECURITY;

ALTER TABLE public.opportunity_quality_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opportunity_quality_assessments FORCE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.opportunity_link_verifications TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.opportunity_quality_assessments TO anon, authenticated, service_role;

-- Service role full access policies
DROP POLICY IF EXISTS opportunity_link_verifications_service_all ON public.opportunity_link_verifications;
CREATE POLICY opportunity_link_verifications_service_all
  ON public.opportunity_link_verifications
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS opportunity_quality_assessments_service_all ON public.opportunity_quality_assessments;
CREATE POLICY opportunity_quality_assessments_service_all
  ON public.opportunity_quality_assessments
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Platform Admin / Moderator read & write policies
DROP POLICY IF EXISTS opportunity_link_verifications_admin_all ON public.opportunity_link_verifications;
CREATE POLICY opportunity_link_verifications_admin_all
  ON public.opportunity_link_verifications
  FOR ALL
  TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly']))
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']));

DROP POLICY IF EXISTS opportunity_quality_assessments_admin_all ON public.opportunity_quality_assessments;
CREATE POLICY opportunity_quality_assessments_admin_all
  ON public.opportunity_quality_assessments
  FOR ALL
  TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly']))
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer']));

-- 6. Performance Indexes for Link Verifications & Quality Score Filtering
CREATE INDEX IF NOT EXISTS idx_opportunity_link_verifications_opp
  ON public.opportunity_link_verifications (opportunity_id, classification, checked_at DESC);

CREATE INDEX IF NOT EXISTS idx_opportunity_quality_assessments_score
  ON public.opportunity_quality_assessments (overall_score, is_publishable, evaluated_at DESC);
