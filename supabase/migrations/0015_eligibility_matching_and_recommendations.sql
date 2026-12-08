-- =============================================================================
-- MaukaLoop — Migration 0015: Eligibility Matching & Explainable Recommendation Engine
-- (Prompt 24)
-- =============================================================================

-- 1. Extend public.opportunity_eligibility with structured hard-eligibility fields
ALTER TABLE public.opportunity_eligibility
  ADD COLUMN IF NOT EXISTS min_cgpa NUMERIC(4,2) CHECK (min_cgpa IS NULL OR (min_cgpa >= 0 AND min_cgpa <= 10)),
  ADD COLUMN IF NOT EXISTS min_percentage NUMERIC(5,2) CHECK (min_percentage IS NULL OR (min_percentage >= 0 AND min_percentage <= 100)),
  ADD COLUMN IF NOT EXISTS score_conversion_json JSONB,
  ADD COLUMN IF NOT EXISTS no_active_backlogs_required BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS max_allowed_backlogs INTEGER CHECK (max_allowed_backlogs IS NULL OR max_allowed_backlogs >= 0),
  ADD COLUMN IF NOT EXISTS min_experience_months INTEGER NOT NULL DEFAULT 0 CHECK (min_experience_months >= 0),
  ADD COLUMN IF NOT EXISTS max_experience_months INTEGER CHECK (max_experience_months IS NULL OR max_experience_months >= 0),
  ADD COLUMN IF NOT EXISTS required_skills TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS preferred_skills TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS skills_are_mandatory BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS required_exam TEXT NOT NULL DEFAULT 'None',
  ADD COLUMN IF NOT EXISTS composite_rules_json JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 2. Student-Scoped Cached Eligibility & Recommendation Evaluations (public.student_eligibility_evaluations)
CREATE TABLE IF NOT EXISTS public.student_eligibility_evaluations (
  id TEXT PRIMARY KEY,
  student_uid TEXT NOT NULL REFERENCES public.profiles(firebase_uid) ON DELETE CASCADE,
  opportunity_id TEXT NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  outcome TEXT NOT NULL
    CHECK (outcome IN (
      'eligible',
      'potential_mismatch',
      'more_information_needed',
      'not_evaluated'
    )),
  relevance_score INTEGER NOT NULL DEFAULT 0 CHECK (relevance_score >= 0 AND relevance_score <= 100),
  relevance_band TEXT NOT NULL DEFAULT 'General Track'
    CHECK (relevance_band IN ('Strong Match', 'Relevant Fit', 'General Track')),
  group_bucket TEXT NOT NULL DEFAULT 'more_information_needed'
    CHECK (group_bucket IN (
      'eligible_and_relevant',
      'eligible_lower_relevance',
      'more_information_needed',
      'potential_mismatch'
    )),
  requirement_evaluations_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  matching_reasons_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  mismatch_reasons_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  missing_information_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  profile_version_hash TEXT NOT NULL,
  opportunity_version_hash TEXT NOT NULL,
  evaluated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_student_eligibility_eval_user_opp UNIQUE (student_uid, opportunity_id)
);

-- 3. Enable & Force Row-Level Security (RLS) on public.student_eligibility_evaluations
ALTER TABLE public.student_eligibility_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_eligibility_evaluations FORCE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.student_eligibility_evaluations TO anon, authenticated, service_role;

-- Service role full access policy
DROP POLICY IF EXISTS student_eligibility_evaluations_service_all ON public.student_eligibility_evaluations;
CREATE POLICY student_eligibility_evaluations_service_all
  ON public.student_eligibility_evaluations
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Strict Student Ownership Isolation Policy: Students can only read and write their own evaluations
DROP POLICY IF EXISTS student_eligibility_evaluations_owner_all ON public.student_eligibility_evaluations;
CREATE POLICY student_eligibility_evaluations_owner_all
  ON public.student_eligibility_evaluations
  FOR ALL
  TO authenticated
  USING (student_uid = public.app_current_firebase_uid())
  WITH CHECK (student_uid = public.app_current_firebase_uid());

-- 4. Performance Indexes for Student Eligibility & Recommendation Queries
CREATE INDEX IF NOT EXISTS idx_student_eligibility_evals_student_uid
  ON public.student_eligibility_evaluations (student_uid, group_bucket, relevance_score DESC);

CREATE INDEX IF NOT EXISTS idx_student_eligibility_evals_opp_id
  ON public.student_eligibility_evaluations (opportunity_id, outcome);
