-- =============================================================================
-- Migration: 0001_initial_schema.sql
-- Domain: Initial Schema, Roles, Migration Ledger & Trusted Identity Helpers
-- =============================================================================

-- 1. Ensure standard Supabase / PostgreSQL roles exist for both live Supabase and local PGlite testing
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
  END IF;
END
$$;

-- 2. Schema migration tracking ledger
CREATE TABLE IF NOT EXISTS public.schema_migrations (
  version TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  checksum TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  execution_ms INTEGER NOT NULL DEFAULT 0 CHECK (execution_ms >= 0)
);

-- 3. Trusted Firebase Identity Context Helpers
-- Supports BOTH:
--   (a) Supabase Third-Party Auth for Firebase (reads verified JWT `sub` / `email` from `request.jwt.claims`)
--   (b) Server-mediated transaction-local context (`set_config('app.current_firebase_uid', ..., true)`)
CREATE OR REPLACE FUNCTION public.app_current_firebase_uid()
RETURNS TEXT
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  jwt_claims TEXT;
  jwt_sub TEXT;
  local_uid TEXT;
BEGIN
  local_uid := nullif(current_setting('app.current_firebase_uid', true), '');
  IF local_uid IS NOT NULL THEN
    RETURN local_uid;
  END IF;

  jwt_claims := nullif(current_setting('request.jwt.claims', true), '');
  IF jwt_claims IS NOT NULL THEN
    BEGIN
      jwt_sub := (jwt_claims::jsonb ->> 'sub');
      IF jwt_sub IS NOT NULL AND length(jwt_sub) > 0 THEN
        RETURN jwt_sub;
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
AS $$
DECLARE
  jwt_claims TEXT;
  jwt_email TEXT;
  local_email TEXT;
BEGIN
  local_email := nullif(current_setting('app.current_user_email', true), '');
  IF local_email IS NOT NULL THEN
    RETURN lower(local_email);
  END IF;

  jwt_claims := nullif(current_setting('request.jwt.claims', true), '');
  IF jwt_claims IS NOT NULL THEN
    BEGIN
      jwt_email := (jwt_claims::jsonb ->> 'email');
      IF jwt_email IS NOT NULL AND length(jwt_email) > 0 THEN
        RETURN lower(jwt_email);
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RETURN NULL;
    END;
  END IF;

  RETURN NULL;
END;
$$;

-- 4. Automatic updated_at trigger function
CREATE OR REPLACE FUNCTION public.trigger_set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- 5. Append-only audit log enforcement trigger function
-- Blocks all DELETEs and all UPDATEs except foreign-key ON DELETE SET NULL anonymization of actor_uid
-- when a referenced profile row is deleted and all audit payload fields remain unchanged.
CREATE OR REPLACE FUNCTION public.trigger_prevent_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.actor_uid IS NOT NULL
       AND NEW.actor_uid IS NULL
       AND OLD.id = NEW.id
       AND OLD.action = NEW.action
       AND OLD.target_type = NEW.target_type
       AND OLD.target_id = NEW.target_id
       AND OLD.created_at = NEW.created_at
       AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.firebase_uid = OLD.actor_uid)
    THEN
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION 'Audit tables are append-only: % operations are forbidden on %', TG_OP, TG_TABLE_NAME;
END;
$$;
