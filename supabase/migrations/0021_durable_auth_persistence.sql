-- Additive migration. Owner review and explicit application required.
-- Only verified server-side provider adapters may invoke these RPCs.
ALTER TABLE public.auth_session_records ADD COLUMN IF NOT EXISTS access_token_hash TEXT;
ALTER TABLE public.auth_session_records ADD COLUMN IF NOT EXISTS refresh_token_hash TEXT;
ALTER TABLE public.auth_session_records ADD COLUMN IF NOT EXISTS refresh_expires_at TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS auth_sessions_access_hash_unique ON public.auth_session_records(access_token_hash) WHERE access_token_hash IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS auth_sessions_refresh_hash_unique ON public.auth_session_records(refresh_token_hash) WHERE refresh_token_hash IS NOT NULL;

CREATE OR REPLACE FUNCTION public.eligibleiq_link_verified_identity(p_supa UUID, p_email TEXT, p_name TEXT, p_method TEXT, p_legacy_uid TEXT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_link public.user_identity_links%ROWTYPE;
  v_uid TEXT;
  v_new BOOLEAN := FALSE;
  v_method TEXT := 'supabase_native';
  v_email TEXT := lower(trim(p_email));
BEGIN
  IF p_supa IS NULL OR v_email IS NULL OR position('@' in v_email) < 2 OR p_method NOT IN ('email_otp','google') THEN
    RAISE EXCEPTION 'AUTH_UNVERIFIED_EMAIL';
  END IF;
  -- Serialize identity creation/linking across different subjects and email collisions.
  LOCK TABLE public.profiles, public.user_identity_links IN SHARE ROW EXCLUSIVE MODE;
  SELECT * INTO v_link FROM public.user_identity_links WHERE supabase_user_id = p_supa;
  IF FOUND THEN
    v_uid := v_link.firebase_uid;
    v_method := v_link.link_method;
    IF v_link.email_verified IS NOT TRUE OR lower(v_link.verified_email) <> v_email OR (p_legacy_uid IS NOT NULL AND p_legacy_uid <> v_uid) THEN
      RAISE EXCEPTION 'AUTH_IDENTITY_CONFLICT';
    END IF;
  ELSE
    v_uid := COALESCE(p_legacy_uid, 'supa_' || replace(p_supa::text,'-',''));
    IF p_legacy_uid IS NOT NULL THEN v_method := 'dual_verified_bridge'; END IF;
    IF EXISTS (SELECT 1 FROM public.user_identity_links WHERE firebase_uid = v_uid AND supabase_user_id IS DISTINCT FROM p_supa) THEN
      RAISE EXCEPTION 'AUTH_IDENTITY_CONFLICT';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE lower(email) = v_email AND firebase_uid <> v_uid)
     OR EXISTS (SELECT 1 FROM public.user_identity_links WHERE lower(verified_email) = v_email AND firebase_uid <> v_uid) THEN
    RAISE EXCEPTION 'AUTH_IDENTITY_CONFLICT';
  END IF;
  SELECT * INTO v_profile FROM public.profiles WHERE firebase_uid = v_uid;
  IF FOUND THEN
    IF v_profile.account_status <> 'active' THEN RAISE EXCEPTION 'AUTH_ACCOUNT_INACTIVE'; END IF;
    IF v_profile.email_verified IS NOT TRUE THEN RAISE EXCEPTION 'AUTH_UNVERIFIED_EXISTING_ACCOUNT_LINK_BLOCKED'; END IF;
    IF lower(v_profile.email) <> v_email THEN RAISE EXCEPTION 'AUTH_IDENTITY_CONFLICT'; END IF;
    UPDATE public.profiles SET last_seen_at = now() WHERE firebase_uid = v_uid RETURNING * INTO v_profile;
  ELSE
    INSERT INTO public.profiles(firebase_uid,email,email_verified,display_name,primary_role,account_status,onboarding_completed,last_seen_at)
      VALUES(v_uid,v_email,TRUE,left(COALESCE(NULLIF(trim(p_name),''),split_part(v_email,'@',1)),120),'student','active',FALSE,now()) RETURNING * INTO v_profile;
    v_new := TRUE;
  END IF;
  INSERT INTO public.user_identity_links(id,supabase_user_id,firebase_uid,verified_email,email_verified,auth_providers,link_method,last_sign_in_method,last_sign_in_at)
    VALUES('link_'||v_uid,p_supa,v_uid,v_email,TRUE,ARRAY[p_method],v_method,p_method,now())
    ON CONFLICT(firebase_uid) DO UPDATE SET last_sign_in_method = EXCLUDED.last_sign_in_method,last_sign_in_at = now(),
      auth_providers = ARRAY(SELECT DISTINCT unnest(public.user_identity_links.auth_providers || EXCLUDED.auth_providers))
    RETURNING * INTO v_link;
  RETURN jsonb_build_object('profile',to_jsonb(v_profile),'identityLink',to_jsonb(v_link),'isNewProfile',v_new,
    'effectiveRoles',jsonb_build_object('primaryRole','student','organizationIds','[]'::jsonb,'adminRole',NULL));
END $$;
REVOKE ALL ON FUNCTION public.eligibleiq_link_verified_identity(UUID,TEXT,TEXT,TEXT,TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.eligibleiq_link_verified_identity(UUID,TEXT,TEXT,TEXT,TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.eligibleiq_create_auth_session(p_id TEXT,p_uid TEXT,p_supa UUID,p_method TEXT,p_access_hash TEXT,p_refresh_hash TEXT,p_expires TIMESTAMPTZ,p_refresh_expires TIMESTAMPTZ,p_previous_refresh_hash TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE v_previous public.auth_session_records%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.user_identity_links l JOIN public.profiles p ON p.firebase_uid=l.firebase_uid WHERE l.firebase_uid=p_uid AND l.supabase_user_id=p_supa AND l.email_verified AND p.email_verified AND p.account_status='active') THEN RAISE EXCEPTION 'AUTH_IDENTITY_CONFLICT'; END IF;
  IF p_previous_refresh_hash IS NOT NULL THEN
    SELECT * INTO v_previous FROM public.auth_session_records WHERE refresh_token_hash=p_previous_refresh_hash FOR UPDATE;
    IF NOT FOUND OR v_previous.status <> 'active' OR v_previous.firebase_uid <> p_uid OR v_previous.supabase_user_id <> p_supa OR v_previous.refresh_expires_at <= now() THEN RAISE EXCEPTION 'AUTH_SESSION_REVOKED'; END IF;
    UPDATE public.auth_session_records SET status='refreshed',revoked_at=now(),revoke_reason='rotation' WHERE session_id=v_previous.session_id;
  END IF;
  INSERT INTO public.auth_session_records(session_id,firebase_uid,supabase_user_id,auth_method,status,expires_at,access_token_hash,refresh_token_hash,refresh_expires_at)
    VALUES(p_id,p_uid,p_supa,p_method,'active',p_expires,p_access_hash,p_refresh_hash,p_refresh_expires);
END $$;
REVOKE ALL ON FUNCTION public.eligibleiq_create_auth_session(TEXT,TEXT,UUID,TEXT,TEXT,TEXT,TIMESTAMPTZ,TIMESTAMPTZ,TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.eligibleiq_create_auth_session(TEXT,TEXT,UUID,TEXT,TEXT,TEXT,TIMESTAMPTZ,TIMESTAMPTZ,TEXT) TO service_role;
-- Existing unhashed session rows are preserved but never accepted by the new ledger.
-- Tokens themselves are never stored. Restrict token-hash ledger to server callers.
REVOKE SELECT ON public.auth_session_records FROM anon, authenticated;
