-- =============================================================================
-- Migration: 0023_identity_and_admin_security.sql
-- Checkpoint: 01B.05C.02A — Identity, Profile & Administrative Authorization Security
--
-- Remediates confirmed repository findings:
--   - SB-CRIT-01: Eliminates profiles.primary_role = 'admin' bypasses and implicit
--                 TO PUBLIC policies across 0019/0020 admin-scoped tables.
--   - SB-CRIT-02: Protects privileged columns on public.profiles via column-level
--                 privileges, restrictive RLS policies, and an enforcement trigger.
--   - SB-CRIT-03 (email helper): Requires verified email in app_current_user_email().
--   - SB-HIGH-03: Eliminates unmapped UUID fallback and unverified JWT claim trust
--                 in app_current_firebase_uid() and app_current_supabase_user_id().
--   - SB-MED-02 (identity/admin functions): Pins search_path = pg_catalog, public
--                 and revokes PUBLIC/anon/authenticated EXECUTE on UUID bridge RPC.
--   - SB-MED-04 (identity bridge & session ledger): Locks down user_identity_links
--                 and removes stale 0011 SELECT policy on auth_session_records,
--                 plus validates 0021 RPC inputs.
--
-- Non-destructive & forward-only: edits zero historical migrations and deletes
-- zero existing records. Firestore remains the authoritative RBAC store.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Harden Identity Resolution Helpers (Fail Closed on Unverified / Unlinked)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.app_current_supabase_user_id()
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  local_supa_id TEXT;
  jwt_claims TEXT;
  claims_json JSONB;
  jwt_sub TEXT;
BEGIN
  local_supa_id := nullif(trim(current_setting('app.current_supabase_user_id', true)), '');
  IF local_supa_id IS NOT NULL THEN
    BEGIN
      IF local_supa_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RETURN local_supa_id::uuid;
      END IF;
      RETURN NULL;
    EXCEPTION WHEN OTHERS THEN
      RETURN NULL;
    END;
  END IF;

  jwt_claims := nullif(current_setting('request.jwt.claims', true), '');
  IF jwt_claims IS NOT NULL THEN
    BEGIN
      claims_json := jwt_claims::jsonb;
      -- Never trust unverified JWT claims (and never trust user-editable user_metadata).
      IF lower(coalesce(claims_json ->> 'email_verified', '')) <> 'true' THEN
        RETURN NULL;
      END IF;
      jwt_sub := nullif(trim(claims_json ->> 'sub'), '');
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

CREATE OR REPLACE FUNCTION public.app_current_user_email()
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  local_email TEXT;
  jwt_claims TEXT;
  claims_json JSONB;
  jwt_email TEXT;
BEGIN
  local_email := nullif(trim(current_setting('app.current_user_email', true)), '');
  IF local_email IS NOT NULL THEN
    RETURN lower(local_email);
  END IF;

  jwt_claims := nullif(current_setting('request.jwt.claims', true), '');
  IF jwt_claims IS NOT NULL THEN
    BEGIN
      claims_json := jwt_claims::jsonb;
      -- Reject unverified JWT email claims so email equality alone cannot grant access.
      IF lower(coalesce(claims_json ->> 'email_verified', '')) <> 'true' THEN
        RETURN NULL;
      END IF;
      jwt_email := nullif(trim(claims_json ->> 'email'), '');
      IF jwt_email IS NOT NULL THEN
        RETURN lower(jwt_email);
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RETURN NULL;
    END;
  END IF;

  RETURN NULL;
END;
$$;

-- Restrict internal Supabase-UUID -> Firebase-UID bridge resolver to verified active links
-- and revoke direct RPC execution from PUBLIC, anon, and authenticated callers.
CREATE OR REPLACE FUNCTION public.resolve_firebase_uid_from_supabase_uuid(p_supabase_uid UUID)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT l.firebase_uid
  FROM public.user_identity_links l
  JOIN public.profiles p ON p.firebase_uid = l.firebase_uid
  WHERE l.supabase_user_id = p_supabase_uid
    AND l.email_verified = TRUE
    AND p.email_verified = TRUE
    AND p.account_status = 'active'
    AND lower(l.verified_email) = lower(p.email)
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.resolve_firebase_uid_from_supabase_uuid(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_firebase_uid_from_supabase_uuid(UUID) TO service_role;

-- Canonical UID resolution fails closed:
--  1. Unlinked Supabase UUIDs NEVER fall back to returning raw UUID strings.
--  2. JWT claims mode requires email_verified = true and matching verified_email when present.
--  3. SECURITY DEFINER avoids exposing user_identity_links SELECT or bridge RPC to clients.
CREATE OR REPLACE FUNCTION public.app_current_firebase_uid()
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  local_uid TEXT;
  local_supa_id TEXT;
  jwt_claims TEXT;
  claims_json JSONB;
  jwt_sub TEXT;
  jwt_email TEXT;
  mapped_firebase_uid TEXT;
BEGIN
  -- 1. Server-mediated transaction-local firebase_uid context
  local_uid := nullif(trim(current_setting('app.current_firebase_uid', true)), '');
  IF local_uid IS NOT NULL THEN
    IF local_uid ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      SELECT l.firebase_uid
      INTO mapped_firebase_uid
      FROM public.user_identity_links l
      JOIN public.profiles p ON p.firebase_uid = l.firebase_uid
      WHERE l.supabase_user_id = local_uid::uuid
        AND l.email_verified = TRUE
        AND p.email_verified = TRUE
        AND p.account_status = 'active'
        AND lower(l.verified_email) = lower(p.email)
      LIMIT 1;

      RETURN mapped_firebase_uid;
    END IF;
    RETURN local_uid;
  END IF;

  -- 2. Server-mediated transaction-local supabase_user_id context
  local_supa_id := nullif(trim(current_setting('app.current_supabase_user_id', true)), '');
  IF local_supa_id IS NOT NULL THEN
    IF local_supa_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      SELECT l.firebase_uid
      INTO mapped_firebase_uid
      FROM public.user_identity_links l
      JOIN public.profiles p ON p.firebase_uid = l.firebase_uid
      WHERE l.supabase_user_id = local_supa_id::uuid
        AND l.email_verified = TRUE
        AND p.email_verified = TRUE
        AND p.account_status = 'active'
        AND lower(l.verified_email) = lower(p.email)
      LIMIT 1;

      RETURN mapped_firebase_uid;
    END IF;
    RETURN NULL;
  END IF;

  -- 3. PostgREST JWT claims mode (must be verified; unbridged UUIDs fail closed)
  jwt_claims := nullif(current_setting('request.jwt.claims', true), '');
  IF jwt_claims IS NOT NULL THEN
    BEGIN
      claims_json := jwt_claims::jsonb;
      IF lower(coalesce(claims_json ->> 'email_verified', '')) <> 'true' THEN
        RETURN NULL;
      END IF;

      jwt_sub := nullif(trim(claims_json ->> 'sub'), '');
      IF jwt_sub IS NULL THEN
        RETURN NULL;
      END IF;

      jwt_email := nullif(lower(trim(claims_json ->> 'email')), '');

      IF jwt_sub ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        SELECT l.firebase_uid
        INTO mapped_firebase_uid
        FROM public.user_identity_links l
        JOIN public.profiles p ON p.firebase_uid = l.firebase_uid
        WHERE l.supabase_user_id = jwt_sub::uuid
          AND l.email_verified = TRUE
          AND p.email_verified = TRUE
          AND p.account_status = 'active'
          AND lower(l.verified_email) = lower(p.email)
          AND (jwt_email IS NULL OR lower(l.verified_email) = jwt_email)
        LIMIT 1;

        RETURN mapped_firebase_uid;
      END IF;

      RETURN jwt_sub;
    EXCEPTION WHEN OTHERS THEN
      RETURN NULL;
    END;
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.app_current_supabase_user_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_current_supabase_user_id() TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.app_current_user_email() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_current_user_email() TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.app_current_firebase_uid() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_current_firebase_uid() TO anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Harden Authoritative Admin Registry Helper & Platform Admins Controls
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_active_platform_admin(allowed_roles TEXT[] DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid TEXT;
BEGIN
  v_uid := public.app_current_firebase_uid();
  IF v_uid IS NULL OR length(trim(v_uid)) = 0 THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.platform_admins pa
    JOIN public.profiles p ON p.firebase_uid = pa.firebase_uid
    WHERE pa.firebase_uid = v_uid
      AND pa.status = 'active'
      AND pa.revoked_at IS NULL
      AND pa.admin_role IN (
        'super_admin',
        'admin',
        'moderator',
        'verification_reviewer',
        'support_readonly'
      )
      AND (allowed_roles IS NULL OR pa.admin_role = ANY(allowed_roles))
      AND p.account_status = 'active'
      AND lower(pa.email) = lower(p.email)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.is_active_platform_admin(TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_platform_admin(TEXT[]) TO anon, authenticated, service_role;

-- Prevent clients from mutating platform_admins directly via PostgREST/authenticated;
-- Firestore remains the authoritative RBAC source and SQL mutations are server-only.
ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_admins FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS platform_admins_super_admin_write_policy ON public.platform_admins;
DROP POLICY IF EXISTS platform_admins_select_policy ON public.platform_admins;
DROP POLICY IF EXISTS platform_admins_service_role_all ON public.platform_admins;

CREATE POLICY platform_admins_select_policy ON public.platform_admins
  FOR SELECT TO authenticated
  USING (
    firebase_uid = public.app_current_firebase_uid()
    OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
  );

CREATE POLICY platform_admins_service_role_all ON public.platform_admins
  FOR ALL TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

REVOKE ALL PRIVILEGES ON TABLE public.platform_admins FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.platform_admins TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.platform_admins TO service_role;

-- Guard against removing or demoting the last active super_admin record.
CREATE OR REPLACE FUNCTION public.trigger_protect_last_super_admin()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.status = 'active' AND OLD.admin_role = 'super_admin' THEN
    IF TG_OP = 'DELETE' OR NEW.status <> 'active' OR NEW.admin_role <> 'super_admin' THEN
      IF NOT EXISTS (
        SELECT 1
        FROM public.platform_admins pa
        WHERE pa.firebase_uid <> OLD.firebase_uid
          AND pa.status = 'active'
          AND pa.revoked_at IS NULL
          AND pa.admin_role = 'super_admin'
      ) THEN
        RAISE EXCEPTION 'Cannot remove or demote the last active super_admin';
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_platform_admins_protect_last_super_admin ON public.platform_admins;
CREATE TRIGGER trg_platform_admins_protect_last_super_admin
  BEFORE UPDATE OR DELETE ON public.platform_admins
  FOR EACH ROW EXECUTE FUNCTION public.trigger_protect_last_super_admin();

-- Replace 0019/0020 policies that trusted profiles.primary_role = 'admin' or omitted TO role.
-- (SB-CRIT-01)

-- 2a. public.ingestion_health_logs (0019)
DROP POLICY IF EXISTS p_ingestion_health_admin ON public.ingestion_health_logs;
DROP POLICY IF EXISTS p_ingestion_health_admin_select ON public.ingestion_health_logs;
DROP POLICY IF EXISTS p_ingestion_health_admin_insert ON public.ingestion_health_logs;
DROP POLICY IF EXISTS p_ingestion_health_admin_update ON public.ingestion_health_logs;
DROP POLICY IF EXISTS p_ingestion_health_admin_delete ON public.ingestion_health_logs;

CREATE POLICY p_ingestion_health_admin_select ON public.ingestion_health_logs
  FOR SELECT TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly']));

CREATE POLICY p_ingestion_health_admin_insert ON public.ingestion_health_logs
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

CREATE POLICY p_ingestion_health_admin_update ON public.ingestion_health_logs
  FOR UPDATE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']))
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

CREATE POLICY p_ingestion_health_admin_delete ON public.ingestion_health_logs
  FOR DELETE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

REVOKE ALL PRIVILEGES ON TABLE public.ingestion_health_logs FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ingestion_health_logs TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.ingestion_health_logs TO service_role;

-- 2b. public.system_health_snapshots (0019)
DROP POLICY IF EXISTS p_system_health_admin ON public.system_health_snapshots;
DROP POLICY IF EXISTS p_system_health_admin_select ON public.system_health_snapshots;
DROP POLICY IF EXISTS p_system_health_admin_insert ON public.system_health_snapshots;
DROP POLICY IF EXISTS p_system_health_admin_update ON public.system_health_snapshots;
DROP POLICY IF EXISTS p_system_health_admin_delete ON public.system_health_snapshots;

CREATE POLICY p_system_health_admin_select ON public.system_health_snapshots
  FOR SELECT TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly']));

CREATE POLICY p_system_health_admin_insert ON public.system_health_snapshots
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

CREATE POLICY p_system_health_admin_update ON public.system_health_snapshots
  FOR UPDATE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']))
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

CREATE POLICY p_system_health_admin_delete ON public.system_health_snapshots
  FOR DELETE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

REVOKE ALL PRIVILEGES ON TABLE public.system_health_snapshots FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.system_health_snapshots TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.system_health_snapshots TO service_role;

-- 2c. public.student_subscriptions (0020)
DROP POLICY IF EXISTS p_student_subscriptions_owner ON public.student_subscriptions;
DROP POLICY IF EXISTS p_student_subscriptions_admin ON public.student_subscriptions;
DROP POLICY IF EXISTS p_student_subscriptions_admin_insert ON public.student_subscriptions;
DROP POLICY IF EXISTS p_student_subscriptions_admin_update ON public.student_subscriptions;
DROP POLICY IF EXISTS p_student_subscriptions_admin_delete ON public.student_subscriptions;

CREATE POLICY p_student_subscriptions_owner ON public.student_subscriptions
  FOR SELECT TO authenticated
  USING (
    (student_uid = public.app_current_firebase_uid() AND public.is_active_student_account())
    OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly'])
  );

CREATE POLICY p_student_subscriptions_admin_insert ON public.student_subscriptions
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

CREATE POLICY p_student_subscriptions_admin_update ON public.student_subscriptions
  FOR UPDATE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']))
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

CREATE POLICY p_student_subscriptions_admin_delete ON public.student_subscriptions
  FOR DELETE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

REVOKE ALL PRIVILEGES ON TABLE public.student_subscriptions FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.student_subscriptions TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.student_subscriptions TO service_role;

-- 2d. public.sponsored_placements (0020)
DROP POLICY IF EXISTS p_sponsored_placements_read_all ON public.sponsored_placements;
DROP POLICY IF EXISTS p_sponsored_placements_admin ON public.sponsored_placements;
DROP POLICY IF EXISTS p_sponsored_placements_admin_select ON public.sponsored_placements;
DROP POLICY IF EXISTS p_sponsored_placements_admin_insert ON public.sponsored_placements;
DROP POLICY IF EXISTS p_sponsored_placements_admin_update ON public.sponsored_placements;
DROP POLICY IF EXISTS p_sponsored_placements_admin_delete ON public.sponsored_placements;

CREATE POLICY p_sponsored_placements_read_all ON public.sponsored_placements
  FOR SELECT TO anon, authenticated
  USING (is_active = TRUE);

CREATE POLICY p_sponsored_placements_admin_select ON public.sponsored_placements
  FOR SELECT TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly']));

CREATE POLICY p_sponsored_placements_admin_insert ON public.sponsored_placements
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

CREATE POLICY p_sponsored_placements_admin_update ON public.sponsored_placements
  FOR UPDATE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']))
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

CREATE POLICY p_sponsored_placements_admin_delete ON public.sponsored_placements
  FOR DELETE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

REVOKE ALL PRIVILEGES ON TABLE public.sponsored_placements FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.sponsored_placements TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.sponsored_placements TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.sponsored_placements TO service_role;

-- 2e. public.pricing_experiments (0020)
DROP POLICY IF EXISTS p_pricing_experiments_admin ON public.pricing_experiments;
DROP POLICY IF EXISTS p_pricing_experiments_admin_select ON public.pricing_experiments;
DROP POLICY IF EXISTS p_pricing_experiments_admin_insert ON public.pricing_experiments;
DROP POLICY IF EXISTS p_pricing_experiments_admin_update ON public.pricing_experiments;
DROP POLICY IF EXISTS p_pricing_experiments_admin_delete ON public.pricing_experiments;

CREATE POLICY p_pricing_experiments_admin_select ON public.pricing_experiments
  FOR SELECT TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'support_readonly']));

CREATE POLICY p_pricing_experiments_admin_insert ON public.pricing_experiments
  FOR INSERT TO authenticated
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

CREATE POLICY p_pricing_experiments_admin_update ON public.pricing_experiments
  FOR UPDATE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']))
  WITH CHECK (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

CREATE POLICY p_pricing_experiments_admin_delete ON public.pricing_experiments
  FOR DELETE TO authenticated
  USING (public.is_active_platform_admin(ARRAY['super_admin', 'admin']));

REVOKE ALL PRIVILEGES ON TABLE public.pricing_experiments FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.pricing_experiments TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.pricing_experiments TO service_role;

-- -----------------------------------------------------------------------------
-- 3. Protect Privileged Profile Fields (SB-CRIT-02)
-- -----------------------------------------------------------------------------

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;

-- Clear table-level and any pre-existing column-level grants from client roles.
REVOKE ALL PRIVILEGES ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
DO $$
DECLARE
  col record;
BEGIN
  FOR col IN
    SELECT attname
    FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.profiles'::regclass
      AND attnum > 0
      AND NOT attisdropped
  LOOP
    EXECUTE format(
      'REVOKE ALL PRIVILEGES (%I) ON TABLE public.profiles FROM PUBLIC, anon, authenticated',
      col.attname
    );
  END LOOP;
END
$$;

-- Authenticated clients may read authorized rows, insert only unverified student rows
-- with safe defaults, and update ONLY non-privileged profile/Passport fields.
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT INSERT (
  firebase_uid,
  email,
  display_name,
  primary_role,
  account_status,
  education_level,
  academic_stream,
  graduation_year,
  institution_name,
  citizenship,
  state_region,
  city,
  onboarding_completed,
  profile_completeness,
  firestore_whitelisted_doc,
  extended_passport_json,
  last_seen_at
) ON TABLE public.profiles TO authenticated;
GRANT UPDATE (
  display_name,
  education_level,
  academic_stream,
  graduation_year,
  institution_name,
  citizenship,
  state_region,
  city,
  onboarding_completed,
  profile_completeness,
  firestore_whitelisted_doc,
  extended_passport_json,
  last_seen_at,
  updated_at
) ON TABLE public.profiles TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.profiles TO service_role;

CREATE OR REPLACE FUNCTION public.trigger_protect_privileged_profile_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.email_verified IS TRUE
         OR NEW.primary_role <> 'student'
         OR NEW.account_status <> 'active'
      THEN
        RAISE EXCEPTION 'Unauthorized modification of privileged profile fields';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.firebase_uid IS DISTINCT FROM OLD.firebase_uid
         OR NEW.email IS DISTINCT FROM OLD.email
         OR NEW.email_verified IS DISTINCT FROM OLD.email_verified
         OR NEW.primary_role IS DISTINCT FROM OLD.primary_role
         OR NEW.account_status IS DISTINCT FROM OLD.account_status
         OR NEW.created_at IS DISTINCT FROM OLD.created_at
      THEN
        RAISE EXCEPTION 'Unauthorized modification of privileged profile fields';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_protect_privileged_fields ON public.profiles;
CREATE TRIGGER trg_profiles_protect_privileged_fields
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.trigger_protect_privileged_profile_fields();

DROP POLICY IF EXISTS profiles_select_policy ON public.profiles;
DROP POLICY IF EXISTS profiles_insert_self_policy ON public.profiles;
DROP POLICY IF EXISTS profiles_update_self_policy ON public.profiles;
DROP POLICY IF EXISTS profiles_service_role_all ON public.profiles;

CREATE POLICY profiles_select_policy ON public.profiles
  FOR SELECT TO authenticated
  USING (
    firebase_uid = public.app_current_firebase_uid()
    OR public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly'])
  );

CREATE POLICY profiles_insert_self_policy ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (
    firebase_uid = public.app_current_firebase_uid()
    AND primary_role = 'student'
    AND account_status = 'active'
    AND email_verified = FALSE
    AND public.app_current_user_email() IS NOT NULL
    AND lower(trim(email)) = public.app_current_user_email()
  );

CREATE POLICY profiles_update_self_policy ON public.profiles
  FOR UPDATE TO authenticated
  USING (
    firebase_uid = public.app_current_firebase_uid()
    AND account_status = 'active'
  )
  WITH CHECK (
    firebase_uid = public.app_current_firebase_uid()
    AND account_status = 'active'
    AND (
      primary_role IN ('student', 'organizer')
      OR public.is_active_platform_admin()
    )
  );

CREATE POLICY profiles_service_role_all ON public.profiles
  FOR ALL TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

-- -----------------------------------------------------------------------------
-- 4. Lock Down Canonical Identity Bridge (`public.user_identity_links`)
-- -----------------------------------------------------------------------------

ALTER TABLE public.user_identity_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_identity_links FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_identity_links_select_self_or_admin ON public.user_identity_links;
DROP POLICY IF EXISTS user_identity_links_service_role_only ON public.user_identity_links;

CREATE POLICY user_identity_links_service_role_only ON public.user_identity_links
  FOR ALL TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

REVOKE ALL PRIVILEGES ON TABLE public.user_identity_links FROM PUBLIC, anon, authenticated;
DO $$
DECLARE
  col record;
BEGIN
  FOR col IN
    SELECT attname
    FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.user_identity_links'::regclass
      AND attnum > 0
      AND NOT attisdropped
  LOOP
    EXECUTE format(
      'REVOKE ALL PRIVILEGES (%I) ON TABLE public.user_identity_links FROM PUBLIC, anon, authenticated',
      col.attname
    );
  END LOOP;
END
$$;
GRANT ALL PRIVILEGES ON TABLE public.user_identity_links TO service_role;

-- Harden 0021 identity link RPC against blank/UUID legacy UIDs while preserving 0021 behavior.
CREATE OR REPLACE FUNCTION public.eligibleiq_link_verified_identity(
  p_supa UUID,
  p_email TEXT,
  p_name TEXT,
  p_method TEXT,
  p_legacy_uid TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_link public.user_identity_links%ROWTYPE;
  v_uid TEXT;
  v_new BOOLEAN := FALSE;
  v_method TEXT := 'supabase_native';
  v_email TEXT := lower(trim(p_email));
  v_legacy_uid TEXT := NULLIF(trim(p_legacy_uid), '');
BEGIN
  IF p_supa IS NULL OR v_email IS NULL OR position('@' in v_email) < 2 OR p_method NOT IN ('email_otp', 'google') THEN
    RAISE EXCEPTION 'AUTH_UNVERIFIED_EMAIL';
  END IF;

  -- Legacy canonical UIDs must never be raw Supabase UUID strings.
  IF v_legacy_uid IS NOT NULL AND v_legacy_uid ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'AUTH_IDENTITY_CONFLICT';
  END IF;

  LOCK TABLE public.profiles, public.user_identity_links IN SHARE ROW EXCLUSIVE MODE;

  SELECT * INTO v_link FROM public.user_identity_links WHERE supabase_user_id = p_supa;
  IF FOUND THEN
    v_uid := v_link.firebase_uid;
    v_method := v_link.link_method;
    IF v_link.email_verified IS NOT TRUE
       OR lower(v_link.verified_email) <> v_email
       OR (v_legacy_uid IS NOT NULL AND v_legacy_uid <> v_uid)
    THEN
      RAISE EXCEPTION 'AUTH_IDENTITY_CONFLICT';
    END IF;
  ELSE
    v_uid := COALESCE(v_legacy_uid, 'supa_' || replace(p_supa::text, '-', ''));
    IF v_legacy_uid IS NOT NULL THEN
      v_method := 'dual_verified_bridge';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.user_identity_links
      WHERE firebase_uid = v_uid AND supabase_user_id IS DISTINCT FROM p_supa
    ) THEN
      RAISE EXCEPTION 'AUTH_IDENTITY_CONFLICT';
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE lower(email) = v_email AND firebase_uid <> v_uid)
     OR EXISTS (SELECT 1 FROM public.user_identity_links WHERE lower(verified_email) = v_email AND firebase_uid <> v_uid)
  THEN
    RAISE EXCEPTION 'AUTH_IDENTITY_CONFLICT';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE firebase_uid = v_uid;
  IF FOUND THEN
    IF v_profile.account_status <> 'active' THEN
      RAISE EXCEPTION 'AUTH_ACCOUNT_INACTIVE';
    END IF;
    IF v_profile.email_verified IS NOT TRUE THEN
      RAISE EXCEPTION 'AUTH_UNVERIFIED_EXISTING_ACCOUNT_LINK_BLOCKED';
    END IF;
    IF lower(v_profile.email) <> v_email THEN
      RAISE EXCEPTION 'AUTH_IDENTITY_CONFLICT';
    END IF;
    UPDATE public.profiles SET last_seen_at = now() WHERE firebase_uid = v_uid RETURNING * INTO v_profile;
  ELSE
    INSERT INTO public.profiles(
      firebase_uid, email, email_verified, display_name, primary_role,
      account_status, onboarding_completed, last_seen_at
    ) VALUES (
      v_uid,
      v_email,
      TRUE,
      left(COALESCE(NULLIF(trim(p_name), ''), split_part(v_email, '@', 1)), 120),
      'student',
      'active',
      FALSE,
      now()
    )
    RETURNING * INTO v_profile;
    v_new := TRUE;
  END IF;

  INSERT INTO public.user_identity_links(
    id, supabase_user_id, firebase_uid, verified_email, email_verified,
    auth_providers, link_method, last_sign_in_method, last_sign_in_at
  ) VALUES (
    'link_' || v_uid,
    p_supa,
    v_uid,
    v_email,
    TRUE,
    ARRAY[p_method],
    v_method,
    p_method,
    now()
  )
  ON CONFLICT (firebase_uid) DO UPDATE SET
    last_sign_in_method = EXCLUDED.last_sign_in_method,
    last_sign_in_at = now(),
    auth_providers = ARRAY(SELECT DISTINCT unnest(public.user_identity_links.auth_providers || EXCLUDED.auth_providers))
  RETURNING * INTO v_link;

  RETURN jsonb_build_object(
    'profile', to_jsonb(v_profile),
    'identityLink', to_jsonb(v_link),
    'isNewProfile', v_new,
    'effectiveRoles', jsonb_build_object('primaryRole', 'student', 'organizationIds', '[]'::jsonb, 'adminRole', NULL)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.eligibleiq_link_verified_identity(UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.eligibleiq_link_verified_identity(UUID, TEXT, TEXT, TEXT, TEXT) TO service_role;

-- -----------------------------------------------------------------------------
-- 5. Lock Down Authentication Session Ledger (`public.auth_session_records`)
-- -----------------------------------------------------------------------------

ALTER TABLE public.auth_session_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_session_records FORCE ROW LEVEL SECURITY;

-- Remove stale 0011 authenticated SELECT policy so client roles cannot read session metadata/hashes.
DROP POLICY IF EXISTS auth_session_records_select_self_or_admin ON public.auth_session_records;
DROP POLICY IF EXISTS auth_session_records_service_role_only ON public.auth_session_records;

CREATE POLICY auth_session_records_service_role_only ON public.auth_session_records
  FOR ALL TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

REVOKE ALL PRIVILEGES ON TABLE public.auth_session_records FROM PUBLIC, anon, authenticated;
DO $$
DECLARE
  col record;
BEGIN
  FOR col IN
    SELECT attname
    FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.auth_session_records'::regclass
      AND attnum > 0
      AND NOT attisdropped
  LOOP
    EXECUTE format(
      'REVOKE ALL PRIVILEGES (%I) ON TABLE public.auth_session_records FROM PUBLIC, anon, authenticated',
      col.attname
    );
  END LOOP;
END
$$;
GRANT SELECT, INSERT, UPDATE ON TABLE public.auth_session_records TO service_role;

CREATE OR REPLACE FUNCTION public.eligibleiq_create_auth_session(
  p_id TEXT,
  p_uid TEXT,
  p_supa UUID,
  p_method TEXT,
  p_access_hash TEXT,
  p_refresh_hash TEXT,
  p_expires TIMESTAMPTZ,
  p_refresh_expires TIMESTAMPTZ,
  p_previous_refresh_hash TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_previous public.auth_session_records%ROWTYPE;
BEGIN
  IF NULLIF(trim(p_id), '') IS NULL
     OR NULLIF(trim(p_access_hash), '') IS NULL
     OR NULLIF(trim(p_refresh_hash), '') IS NULL
     OR p_method NOT IN ('email_otp', 'google')
     OR p_expires IS NULL
     OR p_refresh_expires IS NULL
     OR p_expires <= now()
     OR p_refresh_expires < p_expires
  THEN
    RAISE EXCEPTION 'AUTH_SESSION_INVALID';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.user_identity_links l
    JOIN public.profiles p ON p.firebase_uid = l.firebase_uid
    WHERE l.firebase_uid = p_uid
      AND l.supabase_user_id = p_supa
      AND l.email_verified = TRUE
      AND p.email_verified = TRUE
      AND p.account_status = 'active'
      AND lower(l.verified_email) = lower(p.email)
  ) THEN
    RAISE EXCEPTION 'AUTH_IDENTITY_CONFLICT';
  END IF;

  IF p_previous_refresh_hash IS NOT NULL THEN
    SELECT * INTO v_previous
    FROM public.auth_session_records
    WHERE refresh_token_hash = p_previous_refresh_hash
    FOR UPDATE;

    IF NOT FOUND
       OR v_previous.status <> 'active'
       OR v_previous.firebase_uid <> p_uid
       OR v_previous.supabase_user_id IS DISTINCT FROM p_supa
       OR v_previous.refresh_expires_at <= now()
    THEN
      RAISE EXCEPTION 'AUTH_SESSION_REVOKED';
    END IF;

    UPDATE public.auth_session_records
    SET status = 'refreshed', revoked_at = now(), revoke_reason = 'rotation'
    WHERE session_id = v_previous.session_id;
  END IF;

  INSERT INTO public.auth_session_records(
    session_id, firebase_uid, supabase_user_id, auth_method,
    status, expires_at, access_token_hash, refresh_token_hash, refresh_expires_at
  ) VALUES (
    p_id, p_uid, p_supa, p_method,
    'active', p_expires, p_access_hash, p_refresh_hash, p_refresh_expires
  );
END;
$$;

REVOKE ALL ON FUNCTION public.eligibleiq_create_auth_session(TEXT, TEXT, UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.eligibleiq_create_auth_session(TEXT, TEXT, UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT) TO service_role;

COMMIT;
