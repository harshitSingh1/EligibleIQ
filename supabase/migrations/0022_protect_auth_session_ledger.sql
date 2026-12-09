-- Additive hardening after 0021; no data deletion or historical migration edits.
BEGIN;
ALTER TABLE public.auth_session_records ENABLE ROW LEVEL SECURITY;
-- Table-level revocation also removes TRUNCATE, REFERENCES and TRIGGER privileges.
REVOKE ALL PRIVILEGES ON TABLE public.auth_session_records FROM PUBLIC, anon, authenticated;
-- Explicitly remove any column-level grants, which survive table-level REVOKE.
DO $$
DECLARE col record;
BEGIN
  FOR col IN SELECT attname FROM pg_catalog.pg_attribute
    WHERE attrelid = 'public.auth_session_records'::regclass AND attnum > 0 AND NOT attisdropped
  LOOP
    EXECUTE format('REVOKE ALL PRIVILEGES (%I) ON TABLE public.auth_session_records FROM PUBLIC, anon, authenticated', col.attname);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE ON TABLE public.auth_session_records TO service_role;
COMMIT;
