-- =============================================================================
-- Migration: 0011_supabase_auth_identity_bridge.sql
-- Domain: Supabase Auth <-> Firebase UID Identity Bridge & Server Session Ledger (Prompt 20)
-- =============================================================================

-- 1. User Identity Bridge Table (`user_identity_links`)
-- Maps Supabase Auth UUIDs (`supabase_user_id`) to canonical MaukaLoop `firebase_uid` keys
-- used across `public.profiles`, `public.applications`, `public.organization_memberships`,
-- `public.platform_admins`, Firestore (`ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11`),
-- and Firebase Storage (`maukaloop.firebasestorage.app`).
--
-- Security Invariants:
-- - `supabase_user_id` is UNIQUE (1-to-1 mapping; one Supabase UUID cannot map to two profiles).
-- - `firebase_uid` is UNIQUE and FK-constrained to `public.profiles(firebase_uid) ON DELETE CASCADE`.
-- - `email_verified` MUST be TRUE (unverified emails can never link to an existing account).
CREATE TABLE IF NOT EXISTS public.user_identity_links (
  id TEXT PRIMARY KEY,
  supabase_user_id UUID UNIQUE,
  firebase_uid TEXT NOT NULL UNIQUE REFERENCES public.profiles(firebase_uid) ON DELETE CASCADE,
  verified_email TEXT NOT NULL CHECK (position('@' in verified_email) > 1),
  email_verified BOOLEAN NOT NULL DEFAULT TRUE CHECK (email_verified = TRUE),
  auth_providers TEXT[] NOT NULL DEFAULT '{}',
  link_method TEXT NOT NULL CHECK (
    link_method IN (
      'supabase_native',
      'dual_verified_bridge',
      'server_verified_email_match',
      'legacy_firebase'
    )
  ),
  last_sign_in_method TEXT CHECK (
    last_sign_in_method IN ('email_otp', 'google', 'legacy_firebase')
  ),
  last_sign_in_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS set_user_identity_links_updated_at ON public.user_identity_links;
CREATE TRIGGER set_user_identity_links_updated_at
  BEFORE UPDATE ON public.user_identity_links
  FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- 2. Server-Managed Session & Revocation Ledger (`auth_session_records`)
CREATE TABLE IF NOT EXISTS public.auth_session_records (
  session_id TEXT PRIMARY KEY,
  firebase_uid TEXT NOT NULL REFERENCES public.profiles(firebase_uid) ON DELETE CASCADE,
  supabase_user_id UUID,
  auth_method TEXT NOT NULL CHECK (
    auth_method IN ('email_otp', 'google', 'legacy_firebase')
  ),
  status TEXT NOT NULL DEFAULT 'active' CHECK (
    status IN ('active', 'refreshed', 'revoked', 'expired')
  ),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  revoke_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS set_auth_session_records_updated_at ON public.auth_session_records;
CREATE TRIGGER set_auth_session_records_updated_at
  BEFORE UPDATE ON public.auth_session_records
  FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- 3. Helper function to extract current Supabase User UUID from transaction context or JWT
CREATE OR REPLACE FUNCTION public.app_current_supabase_user_id()
RETURNS UUID
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  local_supa_id TEXT;
  jwt_claims TEXT;
  jwt_sub TEXT;
BEGIN
  local_supa_id := nullif(current_setting('app.current_supabase_user_id', true), '');
  IF local_supa_id IS NOT NULL THEN
    BEGIN
      RETURN local_supa_id::uuid;
    EXCEPTION WHEN OTHERS THEN
      RETURN NULL;
    END;
  END IF;

  jwt_claims := nullif(current_setting('request.jwt.claims', true), '');
  IF jwt_claims IS NOT NULL THEN
    BEGIN
      jwt_sub := (jwt_claims::jsonb ->> 'sub');
      IF jwt_sub IS NOT NULL AND jwt_sub ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RETURN jwt_sub::uuid;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RETURN NULL;
    END;
  END IF;

  RETURN NULL;
END;
$$;

-- 4. Upgrade `public.app_current_firebase_uid()` to transparently resolve Supabase UUIDs
-- via `public.user_identity_links` (`SECURITY DEFINER` lookup so RLS policies on all 38 tables
-- resolve the canonical `firebase_uid` whether the caller authenticated with Supabase Auth UUID or Firebase UID).
CREATE OR REPLACE FUNCTION public.resolve_firebase_uid_from_supabase_uuid(p_supabase_uid UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT firebase_uid
  FROM public.user_identity_links
  WHERE supabase_user_id = p_supabase_uid
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.app_current_firebase_uid()
RETURNS TEXT
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  jwt_claims TEXT;
  jwt_sub TEXT;
  local_uid TEXT;
  supa_uuid UUID;
  mapped_firebase_uid TEXT;
BEGIN
  -- 1. Check explicit transaction-local firebase_uid first
  local_uid := nullif(current_setting('app.current_firebase_uid', true), '');
  IF local_uid IS NOT NULL THEN
    -- If local_uid itself is a Supabase UUID, check if it maps to a linked firebase_uid
    IF local_uid ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      mapped_firebase_uid := public.resolve_firebase_uid_from_supabase_uuid(local_uid::uuid);
      IF mapped_firebase_uid IS NOT NULL THEN
        RETURN mapped_firebase_uid;
      END IF;
    END IF;
    RETURN local_uid;
  END IF;

  -- 2. Check explicit transaction-local supabase_user_id
  supa_uuid := public.app_current_supabase_user_id();
  IF supa_uuid IS NOT NULL THEN
    mapped_firebase_uid := public.resolve_firebase_uid_from_supabase_uuid(supa_uuid);
    IF mapped_firebase_uid IS NOT NULL THEN
      RETURN mapped_firebase_uid;
    END IF;
  END IF;

  -- 3. Check request.jwt.claims sub
  jwt_claims := nullif(current_setting('request.jwt.claims', true), '');
  IF jwt_claims IS NOT NULL THEN
    BEGIN
      jwt_sub := (jwt_claims::jsonb ->> 'sub');
      IF jwt_sub IS NOT NULL AND length(jwt_sub) > 0 THEN
        IF jwt_sub ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
          mapped_firebase_uid := public.resolve_firebase_uid_from_supabase_uuid(jwt_sub::uuid);
          IF mapped_firebase_uid IS NOT NULL THEN
            RETURN mapped_firebase_uid;
          END IF;
        END IF;
        RETURN jwt_sub;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RETURN NULL;
    END;
  END IF;

  RETURN NULL;
END;
$$;

-- 5. Enable & Force Row-Level Security on Identity Bridge and Session Tables
ALTER TABLE public.user_identity_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_identity_links FORCE ROW LEVEL SECURITY;

ALTER TABLE public.auth_session_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_session_records FORCE ROW LEVEL SECURITY;

GRANT SELECT ON public.user_identity_links TO authenticated;
GRANT SELECT ON public.auth_session_records TO authenticated;
GRANT ALL ON public.user_identity_links TO service_role;
GRANT ALL ON public.auth_session_records TO service_role;

-- Users can read only their own identity link; platform admins can read all
DROP POLICY IF EXISTS user_identity_links_select_self_or_admin ON public.user_identity_links;
CREATE POLICY user_identity_links_select_self_or_admin ON public.user_identity_links
  FOR SELECT TO authenticated
  USING (
    firebase_uid = public.app_current_firebase_uid()
    OR supabase_user_id = public.app_current_supabase_user_id()
    OR public.is_active_platform_admin()
  );

-- Users can read only their own session records; platform admins can read all
DROP POLICY IF EXISTS auth_session_records_select_self_or_admin ON public.auth_session_records;
CREATE POLICY auth_session_records_select_self_or_admin ON public.auth_session_records
  FOR SELECT TO authenticated
  USING (
    firebase_uid = public.app_current_firebase_uid()
    OR supabase_user_id = public.app_current_supabase_user_id()
    OR public.is_active_platform_admin()
  );

-- Indexes for fast identity resolution
CREATE INDEX IF NOT EXISTS idx_user_identity_links_supabase_uid
  ON public.user_identity_links (supabase_user_id);

CREATE INDEX IF NOT EXISTS idx_user_identity_links_verified_email
  ON public.user_identity_links (lower(verified_email));

CREATE INDEX IF NOT EXISTS idx_auth_session_records_firebase_uid_status
  ON public.auth_session_records (firebase_uid, status, expires_at DESC);
