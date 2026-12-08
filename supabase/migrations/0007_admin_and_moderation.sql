-- =============================================================================
-- Migration: 0007_admin_and_moderation.sql
-- Domain: Platform Administration, Moderation Queue & Immutable Audit Logs (5 tables)
-- =============================================================================

-- 1. platform_admins
CREATE TABLE IF NOT EXISTS public.platform_admins (
    id TEXT PRIMARY KEY,
    firebase_uid TEXT NOT NULL UNIQUE REFERENCES public.profiles(firebase_uid) ON DELETE RESTRICT,
    email TEXT NOT NULL UNIQUE,
    admin_role TEXT NOT NULL DEFAULT 'moderator' CHECK (
        admin_role IN ('super_admin', 'admin', 'moderator', 'verification_reviewer', 'support_readonly')
    ),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'revoked')),
    permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
    granted_by_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_platform_admins_updated_at ON public.platform_admins;
CREATE TRIGGER trg_platform_admins_updated_at
    BEFORE UPDATE ON public.platform_admins
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- 2. moderation_queue
CREATE TABLE IF NOT EXISTS public.moderation_queue (
    id TEXT PRIMARY KEY,
    target_type TEXT NOT NULL CHECK (target_type IN ('opportunity', 'submission', 'organization_verification')),
    target_id TEXT NOT NULL,
    organization_id TEXT REFERENCES public.organizations(id) ON DELETE CASCADE,
    opportunity_id TEXT REFERENCES public.opportunities(id) ON DELETE CASCADE,
    submission_id TEXT REFERENCES public.opportunity_submissions(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (
        status IN ('pending', 'in_review', 'changes_requested', 'approved', 'rejected', 'escalated')
    ),
    priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
    assigned_admin_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    submitted_by_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    sla_due_at TIMESTAMPTZ,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_moderation_target UNIQUE (target_type, target_id)
);

DROP TRIGGER IF EXISTS trg_moderation_queue_updated_at ON public.moderation_queue;
CREATE TRIGGER trg_moderation_queue_updated_at
    BEFORE UPDATE ON public.moderation_queue
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- 3. moderation_decisions
CREATE TABLE IF NOT EXISTS public.moderation_decisions (
    id TEXT PRIMARY KEY,
    queue_item_id TEXT NOT NULL REFERENCES public.moderation_queue(id) ON DELETE RESTRICT,
    reviewer_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    decision TEXT NOT NULL CHECK (
        decision IN ('approve', 'reject', 'request_changes', 'escalate', 'unpublish', 'verify_organization', 'suspend_organization')
    ),
    reason_code TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    snapshot_before JSONB NOT NULL DEFAULT '{}'::jsonb,
    snapshot_after JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. admin_audit_events (Append-only immutable audit trail)
CREATE TABLE IF NOT EXISTS public.admin_audit_events (
    id TEXT PRIMARY KEY,
    actor_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    actor_email TEXT,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    request_id TEXT,
    ip_hash TEXT,
    before_state JSONB NOT NULL DEFAULT '{}'::jsonb,
    after_state JSONB NOT NULL DEFAULT '{}'::jsonb,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_admin_audit_events_immutable ON public.admin_audit_events;
CREATE TRIGGER trg_admin_audit_events_immutable
    BEFORE UPDATE OR DELETE ON public.admin_audit_events
    FOR EACH ROW EXECUTE FUNCTION public.trigger_prevent_audit_mutation();

-- 5. organization_audit_events (Append-only immutable org audit trail)
CREATE TABLE IF NOT EXISTS public.organization_audit_events (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
    actor_uid TEXT REFERENCES public.profiles(firebase_uid) ON DELETE SET NULL,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    before_state JSONB NOT NULL DEFAULT '{}'::jsonb,
    after_state JSONB NOT NULL DEFAULT '{}'::jsonb,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_organization_audit_events_immutable ON public.organization_audit_events;
CREATE TRIGGER trg_organization_audit_events_immutable
    BEFORE UPDATE OR DELETE ON public.organization_audit_events
    FOR EACH ROW EXECUTE FUNCTION public.trigger_prevent_audit_mutation();
