-- 01B.05C.02C: forward-only exposure, telemetry and audit hardening.
BEGIN;

-- Raw analytics and authoritative audit/lifecycle events are server-written.
DROP POLICY IF EXISTS p_analytics_events_insert_all ON public.analytics_events;
DROP POLICY IF EXISTS analytics_events_insert_policy ON public.analytics_events;
DROP POLICY IF EXISTS admin_audit_events_insert_policy ON public.admin_audit_events;
DROP POLICY IF EXISTS organization_audit_events_insert_policy ON public.organization_audit_events;
DROP POLICY IF EXISTS source_audit_history_insert_admin ON public.source_audit_history;
DROP POLICY IF EXISTS submission_review_history_insert_policy ON public.submission_review_history;
DROP POLICY IF EXISTS org_activity_events_insert_policy ON public.organization_activity_events;
DROP POLICY IF EXISTS account_deletion_jobs_insert_policy ON public.account_deletion_jobs;

DO $$
DECLARE t text; c text;
BEGIN
  FOREACH t IN ARRAY ARRAY['analytics_events','admin_audit_events','organization_audit_events',
    'source_audit_history','submission_review_history','organization_activity_events','account_deletion_jobs',
    'ingestion_health_logs','system_health_snapshots','student_subscriptions','organization_subscriptions',
    'pricing_experiments'] LOOP
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    FOR c IN SELECT attname FROM pg_attribute WHERE attrelid = format('public.%I',t)::regclass AND attnum > 0 AND NOT attisdropped LOOP
      EXECUTE format('REVOKE ALL (%I) ON TABLE public.%I FROM PUBLIC, anon, authenticated', c,t);
    END LOOP;
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated',t);
    EXECUTE format('GRANT ALL PRIVILEGES ON TABLE public.%I TO service_role',t);
  END LOOP;
END $$;

-- Existing read policies still constrain authenticated access. No anonymous
-- access to internal diagnostics or provenance; public catalogue stays in Firestore.
DO $$
DECLARE t text; c text;
BEGIN
  FOREACH t IN ARRAY ARRAY['organizations','opportunity_freshness','opportunity_provenance',
    'opportunity_cross_source_links','sponsored_placements'] LOOP
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC, anon', t);
    FOR c IN SELECT attname FROM pg_attribute WHERE attrelid = format('public.%I',t)::regclass AND attnum > 0 AND NOT attisdropped LOOP
      EXECUTE format('REVOKE ALL (%I) ON TABLE public.%I FROM PUBLIC, anon', c,t);
    END LOOP;
  END LOOP;
END $$;
GRANT SELECT (id,slug,name,org_type,website_url,official_email_domain,description,verification_status,status)
  ON public.organizations TO anon;
GRANT SELECT (id,opportunity_id,organization_id,sponsorship_tier,label_text,starts_at,ends_at,is_active)
  ON public.sponsored_placements TO anon;
DROP POLICY IF EXISTS p_sponsored_placements_read_all ON public.sponsored_placements;
CREATE POLICY p_sponsored_placements_read_all ON public.sponsored_placements
  FOR SELECT TO anon, authenticated
  USING (is_active IS TRUE AND starts_at <= now() AND ends_at >= now());

-- Migration metadata is not a browser API.
ALTER TABLE public.schema_migrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schema_migrations FORCE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON public.schema_migrations FROM PUBLIC, anon, authenticated;
REVOKE ALL (version,name,checksum,applied_at,execution_ms) ON public.schema_migrations FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON public.schema_migrations TO service_role;
DROP POLICY IF EXISTS schema_migrations_service_only ON public.schema_migrations;
CREATE POLICY schema_migrations_service_only ON public.schema_migrations
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Audit FK anonymization may change only actor_uid, never the payload.
CREATE OR REPLACE FUNCTION public.trigger_prevent_audit_mutation()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.actor_uid IS NOT NULL AND NEW.actor_uid IS NULL
       AND (to_jsonb(NEW) - 'actor_uid') = (to_jsonb(OLD) - 'actor_uid')
       AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.firebase_uid = OLD.actor_uid)
    THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'Audit tables are append-only: % operations are forbidden on %', TG_OP, TG_TABLE_NAME;
END $$;

-- Existing triggers continue to execute; direct RPC invocation is unnecessary.
ALTER FUNCTION public.trigger_set_updated_at() SET search_path = pg_catalog, public;
ALTER FUNCTION public.trigger_prevent_source_audit_mutation() SET search_path = pg_catalog, public;
REVOKE ALL ON FUNCTION public.trigger_set_updated_at(), public.trigger_prevent_audit_mutation(),
  public.trigger_prevent_source_audit_mutation() FROM PUBLIC, anon, authenticated;

COMMIT;
