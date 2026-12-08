-- =============================================================================
-- Migration: 0003_organizations.sql
-- Domain: Organizations, Memberships, Invitations & Verification Documents (6 tables)
-- =============================================================================

-- 1. organizations
-- Note: created_by_uid uses ON DELETE RESTRICT so a sole Organization Owner cannot delete
-- their personal profile without first transferring organization ownership.
CREATE TABLE IF NOT EXISTS public.organizations (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE CHECK (char_length(trim(slug)) BETWEEN 2 AND 100),
    name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 160),
    legal_name TEXT,
    org_type TEXT NOT NULL DEFAULT 'company' CHECK (
        org_type IN (
            'university',
            'company',
            'ngo',
            'government',
            'research_lab',
            'student_society',
            'foundation'
        )
    ),
    website_url TEXT,
    official_email_domain TEXT,
    contact_email TEXT NOT NULL CHECK (char_length(trim(contact_email)) >= 3),
    description TEXT NOT NULL DEFAULT '',
    verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (
        verification_status IN ('unverified', 'pending_review', 'verified', 'rejected', 'suspended')
    ),
    verified_at TIMESTAMPTZ,
    verified_by_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'archived')),
    created_by_uid TEXT NOT NULL REFERENCES public.profiles(firebase_uid) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_organizations_updated_at ON public.organizations;
CREATE TRIGGER trg_organizations_updated_at
    BEFORE UPDATE ON public.organizations
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- 2. organization_memberships
CREATE TABLE IF NOT EXISTS public.organization_memberships (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    firebase_uid TEXT NOT NULL REFERENCES public.profiles(firebase_uid) ON DELETE CASCADE,
    org_role TEXT NOT NULL DEFAULT 'viewer' CHECK (
        org_role IN ('owner', 'admin', 'editor', 'viewer')
    ),
    status TEXT NOT NULL DEFAULT 'active' CHECK (
        status IN ('active', 'invited', 'suspended', 'revoked')
    ),
    invited_by_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_org_membership_user UNIQUE (organization_id, firebase_uid)
);

DROP TRIGGER IF EXISTS trg_organization_memberships_updated_at ON public.organization_memberships;
CREATE TRIGGER trg_organization_memberships_updated_at
    BEFORE UPDATE ON public.organization_memberships
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- 3. organization_invitations
CREATE TABLE IF NOT EXISTS public.organization_invitations (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    invited_email TEXT NOT NULL CHECK (char_length(trim(invited_email)) >= 3),
    org_role TEXT NOT NULL DEFAULT 'editor' CHECK (
        org_role IN ('owner', 'admin', 'editor', 'viewer')
    ),
    token_hash TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (
        status IN ('pending', 'accepted', 'expired', 'revoked')
    ),
    invited_by_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    accepted_by_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    accepted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. organization_verification_records
CREATE TABLE IF NOT EXISTS public.organization_verification_records (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    submitted_by_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'pending_review' CHECK (
        status IN ('pending_review', 'in_review', 'changes_requested', 'approved', 'rejected')
    ),
    evidence_summary TEXT NOT NULL DEFAULT '',
    reviewed_by_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    review_decision_notes TEXT,
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_org_verification_records_updated_at ON public.organization_verification_records;
CREATE TRIGGER trg_org_verification_records_updated_at
    BEFORE UPDATE ON public.organization_verification_records
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- 5. organization_verification_documents
-- Stores relational metadata & SHA-256 checksums for private binary objects in `maukaloop.firebasestorage.app`
CREATE TABLE IF NOT EXISTS public.organization_verification_documents (
    id TEXT PRIMARY KEY,
    verification_record_id TEXT NOT NULL REFERENCES public.organization_verification_records(id) ON DELETE RESTRICT,
    organization_id TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    uploaded_by_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    storage_provider TEXT NOT NULL DEFAULT 'firebase' CHECK (
        storage_provider IN ('firebase', 'gcs_signed', 's3_compatible')
    ),
    storage_bucket TEXT NOT NULL DEFAULT 'maukaloop.firebasestorage.app',
    storage_object_path TEXT NOT NULL UNIQUE,
    original_filename TEXT NOT NULL,
    mime_type TEXT NOT NULL CHECK (
        mime_type IN ('application/pdf', 'image/png', 'image/jpeg')
    ),
    file_size_bytes INTEGER NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 5242880),
    sha256_checksum TEXT NOT NULL CHECK (char_length(sha256_checksum) = 64),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'superseded', 'deleted')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. organization_activity_events
CREATE TABLE IF NOT EXISTS public.organization_activity_events (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    actor_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    event_type TEXT NOT NULL,
    summary TEXT NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
