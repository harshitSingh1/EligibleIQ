-- Runs only on a disposable PostgreSQL database after all migrations.
-- psql must run with ON_ERROR_STOP=1. All fixtures roll back.
BEGIN;
DO $$
DECLARE t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind='r' AND NOT (c.relrowsecurity AND c.relforcerowsecurity)) THEN
    RAISE EXCEPTION 'Public table without enabled and forced RLS';
  END IF;
  FOREACH t IN ARRAY ARRAY['analytics_events','admin_audit_events','organization_audit_events',
    'source_audit_history','submission_review_history','organization_activity_events','account_deletion_jobs',
    'ingestion_health_logs','system_health_snapshots'] LOOP
    IF has_any_column_privilege('authenticated','public.'||t,'INSERT') OR
       has_any_column_privilege('anon','public.'||t,'INSERT') OR
       NOT has_table_privilege('service_role','public.'||t,'INSERT') THEN
      RAISE EXCEPTION 'Unexpected write privileges on %',t;
    END IF;
  END LOOP;
  IF has_column_privilege('anon','public.organizations','contact_email','SELECT')
     OR NOT has_column_privilege('anon','public.organizations','name','SELECT')
     OR has_column_privilege('anon','public.sponsored_placements','clicks_count','SELECT')
     OR has_any_column_privilege('anon','public.opportunity_freshness','SELECT')
     OR has_any_column_privilege('anon','public.opportunity_provenance','SELECT')
     OR has_any_column_privilege('anon','public.opportunity_cross_source_links','SELECT')
     OR has_any_column_privilege('anon','public.analytics_events','SELECT')
     OR has_any_column_privilege('authenticated','public.schema_migrations','SELECT')
     OR has_any_column_privilege('authenticated','public.auth_session_records','SELECT')
     OR has_any_column_privilege('authenticated','public.user_identity_links','SELECT')
     OR has_function_privilege('authenticated','public.resolve_firebase_uid_from_supabase_uuid(uuid)','EXECUTE')
     OR has_function_privilege('anon','public.trigger_prevent_audit_mutation()','EXECUTE')
  THEN RAISE EXCEPTION 'Sensitive grant regression'; END IF;
END $$;
SET LOCAL ROLE anon;
-- Positive read must execute, even with an empty table.
SELECT id,name FROM public.organizations;
DO $$
BEGIN
  BEGIN
    PERFORM contact_email FROM public.organizations;
    RAISE EXCEPTION 'Anonymous private column read unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM 1 FROM public.analytics_events;
    RAISE EXCEPTION 'Anonymous analytics read unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  BEGIN
    PERFORM 1 FROM public.auth_session_records;
    RAISE EXCEPTION 'Client session ledger read unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
ROLLBACK;
