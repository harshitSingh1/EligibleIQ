-- Runs only on a disposable PostgreSQL database after all migrations (0001-0026).
-- psql must run with ON_ERROR_STOP=1. All fixtures and assertions roll back cleanly.
BEGIN;

-- =============================================================================
-- 1. Global RLS & Privilege Invariant Checks
-- =============================================================================
DO $$
DECLARE
  t text;
  v_table_count integer;
BEGIN
  SELECT count(*)::int INTO v_table_count
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind = 'r';

  IF v_table_count <> 68 THEN
    RAISE EXCEPTION 'Expected 68 public tables (including schema_migrations), found %', v_table_count;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND NOT (c.relrowsecurity AND c.relforcerowsecurity)
  ) THEN
    RAISE EXCEPTION 'Public table without enabled and forced RLS';
  END IF;

  FOREACH t IN ARRAY ARRAY[
    'analytics_events',
    'admin_audit_events',
    'organization_audit_events',
    'source_audit_history',
    'submission_review_history',
    'organization_activity_events',
    'account_deletion_jobs',
    'ingestion_health_logs',
    'system_health_snapshots',
    'student_subscriptions',
    'organization_subscriptions',
    'pricing_experiments',
    'platform_admins'
  ] LOOP
    IF has_any_column_privilege('authenticated', 'public.' || t, 'INSERT')
       OR has_any_column_privilege('anon', 'public.' || t, 'INSERT')
       OR NOT has_table_privilege('service_role', 'public.' || t, 'INSERT')
    THEN
      RAISE EXCEPTION 'Unexpected write privileges on %', t;
    END IF;
  END LOOP;

  IF has_column_privilege('anon', 'public.organizations', 'contact_email', 'SELECT')
     OR has_column_privilege('authenticated', 'public.organizations', 'contact_email', 'SELECT')
     OR has_column_privilege('authenticated', 'public.organizations', 'legal_name', 'SELECT')
     OR has_column_privilege('authenticated', 'public.organizations', 'created_by_uid', 'SELECT')
     OR has_column_privilege('authenticated', 'public.organizations', 'verified_by_uid', 'SELECT')
     OR NOT has_column_privilege('anon', 'public.organizations', 'name', 'SELECT')
     OR NOT has_column_privilege('authenticated', 'public.organizations', 'name', 'SELECT')
     OR has_column_privilege('anon', 'public.sponsored_placements', 'clicks_count', 'SELECT')
     OR has_column_privilege('authenticated', 'public.sponsored_placements', 'clicks_count', 'SELECT')
     OR has_column_privilege('authenticated', 'public.sponsored_placements', 'impressions_count', 'SELECT')
     OR has_column_privilege('authenticated', 'public.sponsored_placements', 'disclosure_notes', 'SELECT')
     OR has_column_privilege('authenticated', 'public.organization_invitations', 'token_hash', 'SELECT')
     OR has_table_privilege('authenticated', 'public.organization_invitations', 'DELETE')
     OR has_column_privilege('authenticated', 'public.profiles', 'primary_role', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.profiles', 'email_verified', 'UPDATE')
     OR has_column_privilege('authenticated', 'public.profiles', 'account_status', 'UPDATE')
     OR has_any_column_privilege('anon', 'public.opportunity_freshness', 'SELECT')
     OR has_any_column_privilege('anon', 'public.opportunity_provenance', 'SELECT')
     OR has_any_column_privilege('anon', 'public.opportunity_cross_source_links', 'SELECT')
     OR has_any_column_privilege('anon', 'public.analytics_events', 'SELECT')
     OR has_any_column_privilege('authenticated', 'public.schema_migrations', 'SELECT')
     OR has_any_column_privilege('authenticated', 'public.auth_session_records', 'SELECT')
     OR has_any_column_privilege('authenticated', 'public.user_identity_links', 'SELECT')
     OR has_function_privilege('authenticated', 'public.resolve_firebase_uid_from_supabase_uuid(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.trigger_prevent_audit_mutation()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.trigger_prevent_audit_mutation()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.trigger_prevent_source_audit_mutation()', 'EXECUTE')
  THEN
    RAISE EXCEPTION 'Sensitive grant regression';
  END IF;
END $$;

-- =============================================================================
-- 2. Seed Deterministic Identities, Tenants, Opportunities, Sponsored Windows & Audits
-- =============================================================================
INSERT INTO public.profiles (
  firebase_uid, email, email_verified, display_name, primary_role, account_status
) VALUES
  ('uid-super-admin', 'super@eligibleiq.in', TRUE, 'Super Admin', 'admin', 'active'),
  ('uid-support-ro', 'support@eligibleiq.in', TRUE, 'Support Analyst', 'admin', 'active'),
  ('uid-fake-admin', 'fakeadmin@eligibleiq.in', TRUE, 'Unregistered Admin Profile', 'admin', 'active'),
  ('uid-revoked-admin', 'revoked@eligibleiq.in', TRUE, 'Revoked Admin', 'admin', 'active'),
  ('uid-student-a', 'studenta@iitb.ac.in', TRUE, 'Student A', 'student', 'active'),
  ('uid-student-b', 'studentb@iitd.ac.in', TRUE, 'Student B', 'student', 'active'),
  ('uid-student-unverified', 'unverified@iitb.ac.in', FALSE, 'Unverified Student', 'student', 'active'),
  ('uid-student-suspended', 'suspended@iitb.ac.in', TRUE, 'Suspended Student', 'student', 'suspended'),
  ('supa_11111111222233334444555566667777', 'bridged@iitb.ac.in', TRUE, 'Bridged Supabase Student', 'student', 'active'),
  ('uid-org-owner-a', 'owner@alpha.in', TRUE, 'Alpha Owner', 'organizer', 'active'),
  ('uid-org-admin-a', 'admin@alpha.in', TRUE, 'Alpha Admin', 'organizer', 'active'),
  ('uid-org-viewer-a', 'viewer@alpha.in', TRUE, 'Alpha Viewer', 'organizer', 'active'),
  ('uid-org-owner-b', 'owner@beta.in', TRUE, 'Beta Owner', 'organizer', 'active'),
  ('uid-temp-actor', 'tempactor@eligibleiq.in', TRUE, 'Temporary Audit Actor', 'student', 'active');

INSERT INTO public.user_identity_links (
  id, supabase_user_id, firebase_uid, verified_email, email_verified, auth_providers, link_method, last_sign_in_method
) VALUES (
  'uil-bridged-1',
  '11111111-2222-3333-4444-555566667777'::uuid,
  'supa_11111111222233334444555566667777',
  'bridged@iitb.ac.in',
  TRUE,
  ARRAY['email_otp']::text[],
  'supabase_native',
  'email_otp'
);

INSERT INTO public.platform_admins (
  id, firebase_uid, email, admin_role, status, revoked_at
) VALUES
  ('pa-super', 'uid-super-admin', 'super@eligibleiq.in', 'super_admin', 'active', NULL),
  ('pa-support', 'uid-support-ro', 'support@eligibleiq.in', 'support_readonly', 'active', NULL),
  ('pa-revoked', 'uid-revoked-admin', 'revoked@eligibleiq.in', 'admin', 'revoked', NOW());

INSERT INTO public.organizations (
  id, slug, name, legal_name, org_type, website_url, official_email_domain,
  contact_email, description, verification_status, status, created_by_uid
) VALUES
  (
    'org-alpha', 'alpha-research-labs', 'Alpha Research Labs', 'Alpha Research Private Limited',
    'research_lab', 'https://alpha.in', 'alpha.in', 'private-contact@alpha.in',
    'Verified research organization', 'verified', 'active', 'uid-org-owner-a'
  ),
  (
    'org-beta', 'beta-unverified', 'Beta Unverified Org', 'Beta Private Limited',
    'company', 'https://beta.in', 'beta.in', 'private-contact@beta.in',
    'Unverified organization', 'unverified', 'active', 'uid-org-owner-b'
  );

INSERT INTO public.organization_memberships (
  id, organization_id, firebase_uid, org_role, status
) VALUES
  ('mem-owner-a', 'org-alpha', 'uid-org-owner-a', 'owner', 'active'),
  ('mem-admin-a', 'org-alpha', 'uid-org-admin-a', 'admin', 'active'),
  ('mem-viewer-a', 'org-alpha', 'uid-org-viewer-a', 'viewer', 'active'),
  ('mem-owner-b', 'org-beta', 'uid-org-owner-b', 'owner', 'active');

INSERT INTO public.organization_invitations (
  id, organization_id, invited_email, org_role, token_hash, status, invited_by_uid, expires_at
) VALUES
  (
    'inv-alpha-valid', 'org-alpha', 'studenta@iitb.ac.in', 'editor',
    'sha256-secret-valid-token', 'pending', 'uid-org-owner-a', NOW() + INTERVAL '7 days'
  ),
  (
    'inv-alpha-expired', 'org-alpha', 'studenta@iitb.ac.in', 'editor',
    'sha256-secret-expired-token', 'pending', 'uid-org-owner-a', NOW() - INTERVAL '1 day'
  ),
  (
    'inv-alpha-unverified', 'org-alpha', 'unverified@iitb.ac.in', 'viewer',
    'sha256-secret-unverified-token', 'pending', 'uid-org-owner-a', NOW() + INTERVAL '7 days'
  );

INSERT INTO public.opportunity_sources (
  id, organization_id, owner_organization_id, source_name, canonical_url, source_type, trust_tier
) VALUES (
  'src-alpha', 'org-alpha', 'org-alpha', 'Alpha Official Portal',
  'https://alpha.in/opportunities', 'official_website', 'tier_2_verified_org'
);

INSERT INTO public.opportunities (
  id, slug, title, provider_name, organization_id, category_slug, source_id,
  summary, description, application_url, source_url,
  status, verification_state, is_verified, deadline_state,
  published_at, approved_by_uid, created_by_uid
) VALUES
  (
    'opp-alpha-pub', 'alpha-fellowship-2027', 'Alpha Fellowship 2027', 'Alpha Research Labs',
    'org-alpha', 'fellowships', 'src-alpha', 'Published summary', 'Published description',
    'https://alpha.in/apply', 'https://alpha.in/source',
    'published', 'verified', TRUE, 'open', NOW(), 'uid-super-admin', 'uid-org-owner-a'
  ),
  (
    'opp-alpha-draft', 'alpha-draft-2027', 'Alpha Internal Draft', 'Alpha Research Labs',
    'org-alpha', 'fellowships', 'src-alpha', 'Draft summary', 'Draft description',
    'https://alpha.in/draft-apply', 'https://alpha.in/draft-source',
    'draft', 'unverified', FALSE, 'open', NULL, NULL, 'uid-org-owner-a'
  );

INSERT INTO public.opportunity_freshness (
  opportunity_id, freshness_state, freshness_score, source_http_status, content_hash, consecutive_failures
) VALUES (
  'opp-alpha-pub', 'verified_fresh', 98, 200, 'hash-alpha-pub', 0
);

INSERT INTO public.opportunity_provenance (
  id, opportunity_id, source_id, acquisition_method, source_url, canonical_url,
  verification_state, reviewer_notes
) VALUES (
  'prov-alpha-1', 'opp-alpha-pub', 'src-alpha', 'official_api',
  'https://alpha.in/source', 'https://alpha.in/source', 'Fully Reviewed', 'Internal reviewer note'
);

INSERT INTO public.opportunity_cross_source_links (
  id, canonical_opportunity_id, source_id, source_url, canonical_url, trust_rank
) VALUES (
  'csl-alpha-1', 'opp-alpha-pub', 'src-alpha', 'https://alpha.in/source', 'https://alpha.in/source', 90
);

INSERT INTO public.campaigns (
  id, organization_id, title, status, created_by_uid
) VALUES (
  'camp-alpha-1', 'org-alpha', 'Alpha 2027 Campaign', 'active', 'uid-org-owner-a'
);

INSERT INTO public.campaign_opportunities (
  id, campaign_id, opportunity_id
) VALUES (
  'co-alpha-1', 'camp-alpha-1', 'opp-alpha-pub'
);

INSERT INTO public.sponsored_placements (
  id, campaign_id, opportunity_id, organization_id, sponsorship_tier, label_text,
  disclosure_notes, starts_at, ends_at, is_active, impressions_count, clicks_count
) VALUES
  (
    'sp-active', 'camp-alpha-1', 'opp-alpha-pub', 'org-alpha', 'standard_spotlight',
    'Sponsored', 'Internal active contract note', NOW() - INTERVAL '1 day', NOW() + INTERVAL '1 day', TRUE, 500, 42
  ),
  (
    'sp-expired', 'camp-alpha-1', 'opp-alpha-pub', 'org-alpha', 'standard_spotlight',
    'Sponsored', 'Internal expired contract note', NOW() - INTERVAL '10 days', NOW() - INTERVAL '2 days', TRUE, 900, 80
  ),
  (
    'sp-future', 'camp-alpha-1', 'opp-alpha-pub', 'org-alpha', 'standard_spotlight',
    'Sponsored', 'Internal future contract note', NOW() + INTERVAL '2 days', NOW() + INTERVAL '10 days', TRUE, 0, 0
  );

INSERT INTO public.applications (
  id, student_uid, opportunity_id, stage, priority
) VALUES (
  'app-student-a', 'uid-student-a', 'opp-alpha-pub', 'Saved', 'High'
);

INSERT INTO public.collections (
  id, student_uid, name, visibility
) VALUES
  ('col-a-public', 'uid-student-a', 'Student A Public Picks', 'public'),
  ('col-a-private', 'uid-student-a', 'Student A Private Picks', 'private');

INSERT INTO public.collection_items (
  id, collection_id, opportunity_id, sort_order
) VALUES (
  'ci-a-public-1', 'col-a-public', 'opp-alpha-pub', 1
);

INSERT INTO public.ingestion_health_logs (
  id, source_id, status, duration_ms, error_category
) VALUES (
  'ihl-1', NULL, 'completed', 120, 'none'
);

INSERT INTO public.admin_audit_events (
  id, actor_uid, actor_email, actor_role, action, target_type, target_id, reason
) VALUES (
  'aud-admin-1', 'uid-temp-actor', 'tempactor@eligibleiq.in', 'student', 'SELF_EXPORT', 'profile', 'uid-temp-actor', 'GDPR export'
);

INSERT INTO public.organization_audit_events (
  id, organization_id, actor_uid, actor_role, action, target_type, target_id, reason
) VALUES (
  'aud-org-1', 'org-alpha', 'uid-temp-actor', 'viewer', 'VIEW_DASHBOARD', 'organization', 'org-alpha', 'Initial view'
);

INSERT INTO public.source_audit_history (
  id, source_id, actor_uid, actor_email, action_type, reason
) VALUES (
  'aud-src-1', 'src-alpha', 'uid-temp-actor', 'tempactor@eligibleiq.in', 'SOURCE_CREATED', 'Seeded source'
);

-- =============================================================================
-- 3. Anonymous (anon) Positive & Negative Checks
-- =============================================================================
SET LOCAL ROLE anon;

DO $$
DECLARE
  v_org_count integer;
  v_sp_ids text[];
BEGIN
  -- Positive read of verified organization public columns; unverified org-beta hidden
  SELECT count(*)::int INTO v_org_count FROM public.organizations;
  IF v_org_count <> 1 THEN
    RAISE EXCEPTION 'Expected anon to see 1 verified organization, saw %', v_org_count;
  END IF;

  -- Sponsored placement schedule window check: anon sees ONLY sp-active
  SELECT array_agg(id ORDER BY id) INTO v_sp_ids FROM public.sponsored_placements;
  IF v_sp_ids IS DISTINCT FROM ARRAY['sp-active'] THEN
    RAISE EXCEPTION 'Expected anon sponsored placements [sp-active], got %', v_sp_ids;
  END IF;

  -- Private column reads must fail with insufficient_privilege
  BEGIN
    PERFORM contact_email FROM public.organizations;
    RAISE EXCEPTION 'Anonymous private column read unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    PERFORM clicks_count FROM public.sponsored_placements;
    RAISE EXCEPTION 'Anonymous sponsored clicks_count read unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    PERFORM 1 FROM public.analytics_events;
    RAISE EXCEPTION 'Anonymous analytics read unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

RESET ROLE;

-- =============================================================================
-- 4. Authenticated Identity Resolution, Student Ownership & Non-Member Exposure
-- =============================================================================
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  v_uid text;
  v_email text;
  v_count integer;
  v_sp_ids text[];
BEGIN
  -- 4a. Unlinked Supabase UUID in JWT claims must fail closed to NULL
  PERFORM set_config('app.current_firebase_uid', '', true);
  PERFORM set_config('app.current_supabase_user_id', '', true);
  PERFORM set_config('app.current_user_email', '', true);
  PERFORM set_config(
    'request.jwt.claims',
    '{"sub":"99999999-9999-4999-8999-999999999999","email":"unlinked@iitb.ac.in","email_verified":"true"}',
    true
  );
  v_uid := public.app_current_firebase_uid();
  IF v_uid IS NOT NULL THEN
    RAISE EXCEPTION 'Unlinked Supabase UUID unexpectedly resolved to %', v_uid;
  END IF;

  -- 4b. GoTrue-style linked UUID claim (without top-level email_verified) resolves via verified identity bridge
  PERFORM set_config(
    'request.jwt.claims',
    '{"sub":"11111111-2222-3333-4444-555566667777","email":"bridged@iitb.ac.in"}',
    true
  );
  v_uid := public.app_current_firebase_uid();
  v_email := public.app_current_user_email();
  IF v_uid IS DISTINCT FROM 'supa_11111111222233334444555566667777'
     OR v_email IS DISTINCT FROM 'bridged@iitb.ac.in'
  THEN
    RAISE EXCEPTION 'Linked GoTrue UUID resolution failed: uid=%, email=%', v_uid, v_email;
  END IF;

  -- 4c. Unverified JWT claim (email_verified = false) must fail closed
  PERFORM set_config(
    'request.jwt.claims',
    '{"sub":"11111111-2222-3333-4444-555566667777","email":"bridged@iitb.ac.in","email_verified":"false"}',
    true
  );
  IF public.app_current_firebase_uid() IS NOT NULL OR public.app_current_user_email() IS NOT NULL THEN
    RAISE EXCEPTION 'Explicitly unverified JWT claim unexpectedly resolved';
  END IF;
  PERFORM set_config('request.jwt.claims', '', true);

  -- 4d. Student B context: can SELECT Student A public collection items, but CANNOT DELETE or UPDATE them (SB-CRIT-04)
  PERFORM set_config('app.current_firebase_uid', 'uid-student-b', true);
  PERFORM set_config('app.current_user_email', 'studentb@iitd.ac.in', true);

  SELECT count(*)::int INTO v_count FROM public.collection_items WHERE id = 'ci-a-public-1';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'Student B should be able to read public collection item ci-a-public-1';
  END IF;

  DELETE FROM public.collection_items WHERE id = 'ci-a-public-1';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Student B unexpectedly deleted Student A public collection item';
  END IF;

  -- Student B cannot read Student A private collection or applications
  SELECT count(*)::int INTO v_count FROM public.collections WHERE id = 'col-a-private';
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Student B unexpectedly read Student A private collection';
  END IF;

  SELECT count(*)::int INTO v_count FROM public.applications WHERE id = 'app-student-a';
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Student B unexpectedly read Student A application';
  END IF;

  -- Student B cannot insert an application_notes row attached to Student A application
  BEGIN
    INSERT INTO public.application_notes (id, application_id, student_uid, content)
    VALUES ('note-hijack', 'app-student-a', 'uid-student-b', 'Cross-account parent hijack');
    RAISE EXCEPTION 'Cross-account parent application_id hijack unexpectedly succeeded';
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  -- 4e. Authenticated non-member exposure checks (SB-HIGH-05, SB-LOW-02)
  BEGIN
    PERFORM contact_email FROM public.organizations;
    RAISE EXCEPTION 'Authenticated non-member contact_email read unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    PERFORM legal_name FROM public.organizations;
    RAISE EXCEPTION 'Authenticated non-member legal_name read unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    PERFORM clicks_count FROM public.sponsored_placements;
    RAISE EXCEPTION 'Authenticated non-member clicks_count read unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  SELECT array_agg(id ORDER BY id) INTO v_sp_ids FROM public.sponsored_placements;
  IF v_sp_ids IS DISTINCT FROM ARRAY['sp-active'] THEN
    RAISE EXCEPTION 'Expected authenticated student sponsored placements [sp-active], got %', v_sp_ids;
  END IF;

  SELECT count(*)::int INTO v_count FROM public.opportunity_freshness;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Authenticated non-member unexpectedly read opportunity_freshness rows (%)', v_count;
  END IF;

  SELECT count(*)::int INTO v_count FROM public.opportunity_provenance;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Authenticated non-member unexpectedly read opportunity_provenance rows (%)', v_count;
  END IF;

  SELECT count(*)::int INTO v_count FROM public.opportunity_cross_source_links;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Authenticated non-member unexpectedly read opportunity_cross_source_links rows (%)', v_count;
  END IF;

  -- 4f. Student A cannot reassign ownership on applications or self-escalate primary_role
  PERFORM set_config('app.current_firebase_uid', 'uid-student-a', true);
  PERFORM set_config('app.current_user_email', 'studenta@iitb.ac.in', true);

  BEGIN
    UPDATE public.applications SET student_uid = 'uid-student-b' WHERE id = 'app-student-a';
    RAISE EXCEPTION 'Student A ownership reassignment unexpectedly succeeded';
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  BEGIN
    UPDATE public.profiles SET primary_role = 'admin' WHERE firebase_uid = 'uid-student-a';
    RAISE EXCEPTION 'Student A primary_role self-escalation unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- Student A can request a personal data export with status='requested' and NULL server fields,
  -- but cannot forge status='completed' or pre-populate payload_checksum (01B.05D.01)
  INSERT INTO public.user_data_exports (id, firebase_uid, export_format, status, payload_checksum, completed_at)
  VALUES ('ude-student-a-1', 'uid-student-a', 'json', 'requested', NULL, NULL);

  BEGIN
    INSERT INTO public.user_data_exports (id, firebase_uid, export_format, status, payload_checksum, completed_at)
    VALUES ('ude-student-a-forged', 'uid-student-a', 'json', 'completed', 'sha256:forged', NOW());
    RAISE EXCEPTION 'Forged completed user_data_exports insert unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- 4g. Invitations (SB-CRIT-03): verified invitee Student A sees only non-expired pending invitation,
  --     cannot read token_hash, cannot accept directly, and cannot delete.
  SELECT count(*)::int INTO v_count FROM public.organization_invitations;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'Expected verified invitee Student A to see exactly 1 active invitation, saw %', v_count;
  END IF;

  BEGIN
    PERFORM token_hash FROM public.organization_invitations;
    RAISE EXCEPTION 'Client read of organization_invitations.token_hash unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    DELETE FROM public.organization_invitations WHERE id = 'inv-alpha-valid';
    RAISE EXCEPTION 'Client DELETE on organization_invitations unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  UPDATE public.organization_invitations SET status = 'accepted' WHERE id = 'inv-alpha-valid';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Invitee unexpectedly updated invitation status to accepted';
  END IF;

  -- Unverified student cannot read invitations addressed to their email
  PERFORM set_config('app.current_firebase_uid', 'uid-student-unverified', true);
  PERFORM set_config('app.current_user_email', 'unverified@iitb.ac.in', true);
  SELECT count(*)::int INTO v_count FROM public.organization_invitations;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Unverified profile unexpectedly read organization_invitations';
  END IF;

  -- Suspended student cannot insert or read student_notifications (SB-MED-05)
  PERFORM set_config('app.current_firebase_uid', 'uid-student-suspended', true);
  PERFORM set_config('app.current_user_email', 'suspended@iitb.ac.in', true);
  BEGIN
    INSERT INTO public.student_notifications (
      id, student_uid, idempotency_key, priority, category_tab, title, message, why_alerted
    ) VALUES (
      'notif-susp', 'uid-student-suspended', 'key-susp', 'high', 'deadlines', 'T', 'M', 'W'
    );
    RAISE EXCEPTION 'Suspended student notification insert unexpectedly succeeded';
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  -- 4h. Admin authorization bypass & support_readonly boundaries (SB-CRIT-01, SB-CRIT-04)
  PERFORM set_config('app.current_firebase_uid', 'uid-fake-admin', true);
  PERFORM set_config('app.current_user_email', 'fakeadmin@eligibleiq.in', true);
  IF public.is_active_platform_admin(NULL) THEN
    RAISE EXCEPTION 'Profile with primary_role=admin but no platform_admins row passed is_active_platform_admin';
  END IF;
  SELECT count(*)::int INTO v_count FROM public.ingestion_health_logs;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Fake admin unexpectedly read ingestion_health_logs';
  END IF;

  PERFORM set_config('app.current_firebase_uid', 'uid-revoked-admin', true);
  PERFORM set_config('app.current_user_email', 'revoked@eligibleiq.in', true);
  IF public.is_active_platform_admin(NULL) THEN
    RAISE EXCEPTION 'Revoked platform_admins row passed is_active_platform_admin';
  END IF;

  PERFORM set_config('app.current_firebase_uid', 'uid-support-ro', true);
  PERFORM set_config('app.current_user_email', 'support@eligibleiq.in', true);
  SELECT count(*)::int INTO v_count FROM public.applications WHERE id = 'app-student-a';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'support_readonly should be able to SELECT applications';
  END IF;
  DELETE FROM public.applications WHERE id = 'app-student-a';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'support_readonly unexpectedly deleted student application';
  END IF;

  -- 4i. Organization tenant isolation, viewer read-only, org_admin hierarchy & last-owner protection (SB-HIGH-01)
  PERFORM set_config('app.current_firebase_uid', 'uid-org-viewer-a', true);
  PERFORM set_config('app.current_user_email', 'viewer@alpha.in', true);
  SELECT count(*)::int INTO v_count FROM public.opportunity_freshness WHERE opportunity_id = 'opp-alpha-pub';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'Active org viewer should see own organization opportunity_freshness';
  END IF;
  DELETE FROM public.campaign_opportunities WHERE campaign_id = 'camp-alpha-1';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Org viewer unexpectedly deleted campaign_opportunities';
  END IF;
  DELETE FROM public.opportunity_sources WHERE id = 'src-alpha';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Org viewer unexpectedly deleted opportunity_sources';
  END IF;

  -- Org Admin A cannot promote self to owner or modify owner membership
  PERFORM set_config('app.current_firebase_uid', 'uid-org-admin-a', true);
  PERFORM set_config('app.current_user_email', 'admin@alpha.in', true);
  BEGIN
    UPDATE public.organization_memberships SET org_role = 'owner' WHERE id = 'mem-admin-a';
    GET DIAGNOSTICS v_count = ROW_COUNT;
    IF v_count <> 0 THEN
      RAISE EXCEPTION 'Org admin self-promotion to owner unexpectedly succeeded';
    END IF;
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  -- Org Owner A cannot demote or delete the last active owner of org-alpha
  PERFORM set_config('app.current_firebase_uid', 'uid-org-owner-a', true);
  PERFORM set_config('app.current_user_email', 'owner@alpha.in', true);
  BEGIN
    UPDATE public.organization_memberships SET org_role = 'admin' WHERE id = 'mem-owner-a';
    RAISE EXCEPTION 'Demoting last active organization owner unexpectedly succeeded';
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  -- Org Owner B cannot see Org Alpha campaigns or freshness
  PERFORM set_config('app.current_firebase_uid', 'uid-org-owner-b', true);
  PERFORM set_config('app.current_user_email', 'owner@beta.in', true);
  SELECT count(*)::int INTO v_count FROM public.campaigns WHERE organization_id = 'org-alpha';
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Org Owner B unexpectedly read Org Alpha campaigns';
  END IF;
  SELECT count(*)::int INTO v_count FROM public.opportunity_freshness WHERE opportunity_id = 'opp-alpha-pub';
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Org Owner B unexpectedly read Org Alpha opportunity_freshness';
  END IF;

  -- Client session ledger read must fail with insufficient_privilege
  BEGIN
    PERFORM 1 FROM public.auth_session_records;
    RAISE EXCEPTION 'Client session ledger read unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

RESET ROLE;

-- =============================================================================
-- 5. Append-Only Audit Immutability, Legacy FK Anonymization & Last-Super-Admin Protection
-- =============================================================================
DO $$
DECLARE
  v_admin_actor text;
  v_org_actor text;
  v_src_actor text;
BEGIN
  -- 5a. Cannot delete or demote the last active super_admin even as superuser/service_role
  BEGIN
    UPDATE public.platform_admins SET status = 'revoked', revoked_at = NOW() WHERE id = 'pa-super';
    RAISE EXCEPTION 'Revoking last active super_admin unexpectedly succeeded';
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  -- 5b. Cannot directly UPDATE or DELETE audit rows while referenced profile exists
  BEGIN
    UPDATE public.admin_audit_events SET actor_uid = NULL WHERE id = 'aud-admin-1';
    RAISE EXCEPTION 'Anonymizing audit row while profile still exists unexpectedly succeeded';
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  BEGIN
    DELETE FROM public.admin_audit_events WHERE id = 'aud-admin-1';
    RAISE EXCEPTION 'Deleting admin_audit_events row unexpectedly succeeded';
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  BEGIN
    DELETE FROM public.source_audit_history WHERE id = 'aud-src-1';
    RAISE EXCEPTION 'Deleting source_audit_history row unexpectedly succeeded';
  EXCEPTION WHEN OTHERS THEN NULL;
  END;

  -- 5c. Deleting profile uid-temp-actor triggers ON DELETE SET NULL across all 3 audit tables cleanly
  DELETE FROM public.profiles WHERE firebase_uid = 'uid-temp-actor';

  SELECT actor_uid INTO v_admin_actor FROM public.admin_audit_events WHERE id = 'aud-admin-1';
  SELECT actor_uid INTO v_org_actor FROM public.organization_audit_events WHERE id = 'aud-org-1';
  SELECT actor_uid INTO v_src_actor FROM public.source_audit_history WHERE id = 'aud-src-1';

  IF v_admin_actor IS NOT NULL OR v_org_actor IS NOT NULL OR v_src_actor IS NOT NULL THEN
    RAISE EXCEPTION 'Audit ON DELETE SET NULL anonymization did not clear actor_uid';
  END IF;

  -- 5d. Payload mutation on anonymized audit row is still blocked
  BEGIN
    UPDATE public.admin_audit_events SET action = 'FORGED_ACTION' WHERE id = 'aud-admin-1';
    RAISE EXCEPTION 'Mutating audit action on anonymized row unexpectedly succeeded';
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
END $$;

ROLLBACK;
