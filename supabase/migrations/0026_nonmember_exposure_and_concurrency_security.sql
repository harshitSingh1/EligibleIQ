-- =============================================================================
-- Migration: 0026_nonmember_exposure_and_concurrency_security.sql
-- Domain: Prompt 01B.05C.02D — Authenticated Non-Member Exposure Hardening,
--         Provider Claim Compatibility, Legacy Audit Anonymization &
--         Last-Owner / Last-Super-Admin Concurrency Locking
--
-- Scope & Purpose:
--   - Forward-only, transactional remediation building on 0023-0025 without
--     modifying historical migrations 0001-0025 or deleting existing data.
--   - Completes SB-HIGH-05 for authenticated non-member callers:
--       * Narrows authenticated SELECT column grants on public.organizations
--         (revoking contact_email, legal_name, verified_by_uid, created_by_uid,
--         and search_tsv from authenticated as well as anon).
--       * Narrows authenticated SELECT column grants on public.sponsored_placements
--         (revoking campaign_id, disclosure_notes, impressions_count, clicks_count,
--         and created_at from authenticated as well as anon).
--       * Restricts SELECT RLS policies on public.opportunity_freshness,
--         public.opportunity_provenance, and public.opportunity_cross_source_links
--         strictly to active platform admins or active members of the owning
--         organization (preventing authenticated non-member students from reading
--         internal crawler errors, reviewer notes, or cross-source discrepancies).
--   - Ensures provider JWT claim compatibility in app_current_supabase_user_id(),
--     app_current_user_email(), and app_current_firebase_uid() for Supabase
--     GoTrue JWTs where top-level email_verified may be omitted while the UUID
--     sub is verified and active in public.user_identity_links + public.profiles
--     (still failing closed when top-level email_verified = 'false', when a
--     UUID is unlinked, or when a non-UUID sub lacks email_verified = 'true').
--   - Hardens legacy audit FK/lifecycle anonymization in trigger_prevent_audit_mutation()
--     and trigger_prevent_source_audit_mutation() as SECURITY DEFINER (so profiles
--     existence checks are never masked by caller RLS) and permits actor_uid = NULL
--     (plus optional actor_email redaction to NULL or '[redacted]') only when
--     the referenced profile no longer exists and all other payload fields are unchanged.
--   - Hardens last-owner and last-super-admin concurrency via transaction-scoped
--     FOR UPDATE row locks on public.organizations, public.organization_memberships,
--     and public.platform_admins.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Authenticated Non-Member Exposure Hardening on Public-Row Tables (SB-HIGH-05)
-- -----------------------------------------------------------------------------

-- 1a. public.organizations: restrict authenticated column-level SELECT to public
--     directory fields while preserving INSERT/UPDATE column grants for authorized
--     organizers and platform admins (governed by RLS + trg_protect_org_tenant_and_attribution).
REVOKE ALL PRIVILEGES ON TABLE public.organizations FROM PUBLIC, anon, authenticated;
DO $$
DECLARE
  col record;
BEGIN
  FOR col IN
    SELECT attname
    FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.organizations'::regclass
      AND attnum > 0
      AND NOT attisdropped
  LOOP
    EXECUTE format(
      'REVOKE ALL PRIVILEGES (%I) ON TABLE public.organizations FROM PUBLIC, anon, authenticated',
      col.attname
    );
  END LOOP;
END
$$;

GRANT SELECT (
  id,
  slug,
  name,
  org_type,
  website_url,
  official_email_domain,
  description,
  verification_status,
  verified_at,
  status,
  created_at,
  updated_at
) ON TABLE public.organizations TO anon, authenticated;

GRANT INSERT (
  id,
  slug,
  name,
  legal_name,
  org_type,
  website_url,
  official_email_domain,
  contact_email,
  description,
  verification_status,
  status,
  created_by_uid,
  created_at,
  updated_at
) ON TABLE public.organizations TO authenticated;

GRANT UPDATE (
  slug,
  name,
  legal_name,
  org_type,
  website_url,
  official_email_domain,
  contact_email,
  description,
  verification_status,
  verified_at,
  verified_by_uid,
  status,
  updated_at
) ON TABLE public.organizations TO authenticated;

GRANT ALL PRIVILEGES ON TABLE public.organizations TO service_role;

-- 1b. public.sponsored_placements: restrict authenticated column-level SELECT
--     to the public placement allowlist (hiding campaign_id, disclosure_notes,
--     impressions_count, and clicks_count from client roles; writes are service_role only).
REVOKE ALL PRIVILEGES ON TABLE public.sponsored_placements FROM PUBLIC, anon, authenticated;
DO $$
DECLARE
  col record;
BEGIN
  FOR col IN
    SELECT attname
    FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.sponsored_placements'::regclass
      AND attnum > 0
      AND NOT attisdropped
  LOOP
    EXECUTE format(
      'REVOKE ALL PRIVILEGES (%I) ON TABLE public.sponsored_placements FROM PUBLIC, anon, authenticated',
      col.attname
    );
  END LOOP;
END
$$;

GRANT SELECT (
  id,
  opportunity_id,
  organization_id,
  sponsorship_tier,
  label_text,
  starts_at,
  ends_at,
  is_active
) ON TABLE public.sponsored_placements TO anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE public.sponsored_placements TO service_role;

-- 1c. public.opportunity_freshness, public.opportunity_provenance, and
--     public.opportunity_cross_source_links: restrict authenticated SELECT RLS
--     strictly to active platform admins or active members of the owning organization.
DROP POLICY IF EXISTS opportunity_freshness_select_policy ON public.opportunity_freshness;
CREATE POLICY opportunity_freshness_select_policy ON public.opportunity_freshness
  FOR SELECT TO authenticated
  USING (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly'])
    OR EXISTS (
      SELECT 1
      FROM public.opportunities o
      WHERE o.id = opportunity_freshness.opportunity_id
        AND o.organization_id IS NOT NULL
        AND public.is_active_org_member(o.organization_id, ARRAY['owner', 'admin', 'editor', 'viewer'])
    )
  );

DROP POLICY IF EXISTS opportunity_provenance_select_public ON public.opportunity_provenance;
DROP POLICY IF EXISTS opportunity_provenance_select_policy ON public.opportunity_provenance;
CREATE POLICY opportunity_provenance_select_policy ON public.opportunity_provenance
  FOR SELECT TO authenticated
  USING (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly'])
    OR EXISTS (
      SELECT 1
      FROM public.opportunities o
      WHERE o.id = opportunity_provenance.opportunity_id
        AND o.organization_id IS NOT NULL
        AND public.is_active_org_member(o.organization_id, ARRAY['owner', 'admin', 'editor', 'viewer'])
    )
  );

DROP POLICY IF EXISTS opportunity_cross_source_links_select_public ON public.opportunity_cross_source_links;
DROP POLICY IF EXISTS opportunity_cross_source_links_select_policy ON public.opportunity_cross_source_links;
CREATE POLICY opportunity_cross_source_links_select_policy ON public.opportunity_cross_source_links
  FOR SELECT TO authenticated
  USING (
    public.is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly'])
    OR EXISTS (
      SELECT 1
      FROM public.opportunities o
      WHERE o.id = opportunity_cross_source_links.canonical_opportunity_id
        AND o.organization_id IS NOT NULL
        AND public.is_active_org_member(o.organization_id, ARRAY['owner', 'admin', 'editor', 'viewer'])
    )
  );

-- -----------------------------------------------------------------------------
-- 2. Provider Claim Compatibility for Linked Supabase UUID JWTs (SB-HIGH-03, SB-CRIT-03)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.app_current_supabase_user_id()
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  local_supa_id TEXT;
  jwt_claims TEXT;
  claims_json JSONB;
  jwt_sub TEXT;
  jwt_email_verified TEXT;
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
      jwt_email_verified := lower(coalesce(claims_json ->> 'email_verified', ''));
      IF jwt_email_verified = 'false' THEN
        RETURN NULL;
      END IF;

      jwt_sub := nullif(trim(claims_json ->> 'sub'), '');
      IF jwt_sub IS NOT NULL AND jwt_sub ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        IF jwt_email_verified = 'true' OR EXISTS (
          SELECT 1
          FROM public.user_identity_links l
          JOIN public.profiles p ON p.firebase_uid = l.firebase_uid
          WHERE l.supabase_user_id = jwt_sub::uuid
            AND l.email_verified = TRUE
            AND p.email_verified = TRUE
            AND p.account_status = 'active'
            AND lower(l.verified_email) = lower(p.email)
        ) THEN
          RETURN jwt_sub::uuid;
        END IF;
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
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  local_email TEXT;
  jwt_claims TEXT;
  claims_json JSONB;
  jwt_email TEXT;
  jwt_sub TEXT;
  jwt_email_verified TEXT;
  linked_email TEXT;
BEGIN
  local_email := nullif(trim(current_setting('app.current_user_email', true)), '');
  IF local_email IS NOT NULL THEN
    RETURN lower(local_email);
  END IF;

  jwt_claims := nullif(current_setting('request.jwt.claims', true), '');
  IF jwt_claims IS NOT NULL THEN
    BEGIN
      claims_json := jwt_claims::jsonb;
      jwt_email_verified := lower(coalesce(claims_json ->> 'email_verified', ''));
      IF jwt_email_verified = 'false' THEN
        RETURN NULL;
      END IF;

      jwt_email := nullif(lower(trim(claims_json ->> 'email')), '');
      IF jwt_email_verified = 'true' AND jwt_email IS NOT NULL THEN
        RETURN jwt_email;
      END IF;

      -- Supabase GoTrue JWTs may omit top-level email_verified; accept only when
      -- the UUID sub is durably linked in user_identity_links + active profiles with email_verified = TRUE.
      jwt_sub := nullif(trim(claims_json ->> 'sub'), '');
      IF jwt_sub IS NOT NULL AND jwt_sub ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        SELECT lower(l.verified_email)
        INTO linked_email
        FROM public.user_identity_links l
        JOIN public.profiles p ON p.firebase_uid = l.firebase_uid
        WHERE l.supabase_user_id = jwt_sub::uuid
          AND l.email_verified = TRUE
          AND p.email_verified = TRUE
          AND p.account_status = 'active'
          AND lower(l.verified_email) = lower(p.email)
          AND (jwt_email IS NULL OR lower(l.verified_email) = jwt_email)
        LIMIT 1;

        RETURN linked_email;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RETURN NULL;
    END;
  END IF;

  RETURN NULL;
END;
$$;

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
  jwt_email_verified TEXT;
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

  -- 3. PostgREST JWT claims mode
  jwt_claims := nullif(current_setting('request.jwt.claims', true), '');
  IF jwt_claims IS NOT NULL THEN
    BEGIN
      claims_json := jwt_claims::jsonb;
      jwt_email_verified := lower(coalesce(claims_json ->> 'email_verified', ''));
      IF jwt_email_verified = 'false' THEN
        RETURN NULL;
      END IF;

      jwt_sub := nullif(trim(claims_json ->> 'sub'), '');
      IF jwt_sub IS NULL THEN
        RETURN NULL;
      END IF;

      jwt_email := nullif(lower(trim(claims_json ->> 'email')), '');

      -- Supabase UUID sub: must exist in verified active user_identity_links + profiles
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

      -- Non-UUID Firebase sub in JWT claims mode must have explicit email_verified = 'true'
      IF jwt_email_verified <> 'true' THEN
        RETURN NULL;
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
-- 3. Legacy Audit Anonymization & Append-Only Enforcement (SB-LOW-01, SB-MED-02)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.trigger_prevent_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.actor_uid IS NOT NULL
       AND NEW.actor_uid IS NULL
       AND (to_jsonb(NEW) - 'actor_uid' - 'actor_email') = (to_jsonb(OLD) - 'actor_uid' - 'actor_email')
       AND (
         (to_jsonb(NEW) -> 'actor_email') IS NOT DISTINCT FROM (to_jsonb(OLD) -> 'actor_email')
         OR (to_jsonb(NEW) ->> 'actor_email') IS NULL
         OR (to_jsonb(NEW) ->> 'actor_email') = '[redacted]'
       )
       AND NOT EXISTS (
         SELECT 1
         FROM public.profiles p
         WHERE p.firebase_uid = OLD.actor_uid
       )
    THEN
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION 'Audit tables are append-only: % operations are forbidden on %', TG_OP, TG_TABLE_NAME;
END;
$$;

CREATE OR REPLACE FUNCTION public.trigger_prevent_source_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.actor_uid IS NOT NULL
       AND NEW.actor_uid IS NULL
       AND (to_jsonb(NEW) - 'actor_uid' - 'actor_email') = (to_jsonb(OLD) - 'actor_uid' - 'actor_email')
       AND (
         NEW.actor_email IS NOT DISTINCT FROM OLD.actor_email
         OR NEW.actor_email = '[redacted]'
       )
       AND NOT EXISTS (
         SELECT 1
         FROM public.profiles p
         WHERE p.firebase_uid = OLD.actor_uid
       )
    THEN
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION 'source_audit_history is append-only: % operations are forbidden', TG_OP;
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_prevent_audit_mutation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trigger_prevent_source_audit_mutation() FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Last-Owner & Last-Super-Admin Concurrency Locking (SB-HIGH-01)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.assert_org_has_another_active_owner(
  p_org_id TEXT,
  p_excluded_membership_id TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  -- Serialize concurrent owner mutations for this organization by locking the parent org row
  PERFORM 1
  FROM public.organizations o
  WHERE o.id = p_org_id
  FOR UPDATE;

  -- Lock all active owner memberships for this organization before checking remaining owners
  PERFORM 1
  FROM public.organization_memberships om
  WHERE om.organization_id = p_org_id
    AND om.status = 'active'
    AND om.org_role = 'owner'
  FOR UPDATE;

  IF NOT EXISTS (
    SELECT 1
    FROM public.organization_memberships om
    WHERE om.organization_id = p_org_id
      AND om.id <> p_excluded_membership_id
      AND om.status = 'active'
      AND om.org_role = 'owner'
  ) THEN
    RAISE EXCEPTION 'Cannot remove, revoke, or demote the last active owner of organization %', p_org_id;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.assert_org_has_another_active_owner(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assert_org_has_another_active_owner(TEXT, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.trigger_protect_org_memberships_authority()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_actor_uid TEXT;
  v_is_platform_admin BOOLEAN;
  v_is_org_owner BOOLEAN;
BEGIN
  -- 1. Concurrency-safe invariant: never remove, revoke, or demote the last active owner of an organization
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    IF OLD.status = 'active' AND OLD.org_role = 'owner' THEN
      IF TG_OP = 'DELETE' OR NEW.status <> 'active' OR NEW.org_role <> 'owner' THEN
        PERFORM public.assert_org_has_another_active_owner(OLD.organization_id, OLD.id);
      END IF;
    END IF;
  END IF;

  -- 2. Role hierarchy enforcement for authenticated clients
  IF current_user IN ('anon', 'authenticated') THEN
    v_actor_uid := public.app_current_firebase_uid();
    v_is_platform_admin := public.is_active_platform_admin(ARRAY['super_admin', 'admin']);

    IF NOT v_is_platform_admin THEN
      IF TG_OP = 'INSERT' THEN
        v_is_org_owner := public.is_active_org_member(NEW.organization_id, ARRAY['owner']);
        IF NOT v_is_org_owner AND NEW.org_role IN ('owner', 'admin') THEN
          RAISE EXCEPTION 'Only organization owners or platform admins may assign owner or admin roles';
        END IF;
      ELSIF TG_OP = 'UPDATE' THEN
        v_is_org_owner := public.is_active_org_member(OLD.organization_id, ARRAY['owner']);
        IF OLD.firebase_uid = v_actor_uid AND (NEW.org_role IS DISTINCT FROM OLD.org_role OR NEW.status IS DISTINCT FROM OLD.status) THEN
          RAISE EXCEPTION 'Members cannot self-mutate their own organization role or status';
        END IF;
        IF NOT v_is_org_owner AND (OLD.org_role IN ('owner', 'admin') OR NEW.org_role IN ('owner', 'admin')) THEN
          RAISE EXCEPTION 'Organization admins may only manage editor and viewer memberships';
        END IF;
      ELSIF TG_OP = 'DELETE' THEN
        v_is_org_owner := public.is_active_org_member(OLD.organization_id, ARRAY['owner']);
        IF OLD.firebase_uid = v_actor_uid THEN
          RAISE EXCEPTION 'Members cannot directly delete their own membership record';
        END IF;
        IF NOT v_is_org_owner AND OLD.org_role IN ('owner', 'admin') THEN
          RAISE EXCEPTION 'Organization admins may only remove editor and viewer memberships';
        END IF;
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_protect_org_memberships_authority() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.trigger_protect_last_super_admin()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.status = 'active' AND OLD.revoked_at IS NULL AND OLD.admin_role = 'super_admin' THEN
    IF TG_OP = 'DELETE'
       OR NEW.status <> 'active'
       OR NEW.revoked_at IS NOT NULL
       OR NEW.admin_role <> 'super_admin'
    THEN
      -- Serialize concurrent super_admin revocations/demotions
      PERFORM 1
      FROM public.platform_admins pa
      WHERE pa.status = 'active'
        AND pa.revoked_at IS NULL
        AND pa.admin_role = 'super_admin'
      FOR UPDATE;

      IF NOT EXISTS (
        SELECT 1
        FROM public.platform_admins pa
        WHERE pa.id <> OLD.id
          AND pa.status = 'active'
          AND pa.revoked_at IS NULL
          AND pa.admin_role = 'super_admin'
      ) THEN
        RAISE EXCEPTION 'Cannot remove, revoke, or demote the last active super_admin';
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_protect_last_super_admin() FROM PUBLIC, anon, authenticated;

COMMIT;
