-- =============================================================================
-- MaukaLoop — Migration 0016: Deadline Intelligence & Personalized Notification Engine
-- (Prompt 25)
-- =============================================================================

-- 1. Additively extend public.application_reminders for deterministic offset scheduling,
--    snoozing, rescheduling, dismissal, and deadline-version superseding
ALTER TABLE public.application_reminders
  ADD COLUMN IF NOT EXISTS opportunity_id TEXT REFERENCES public.opportunities(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS cycle_year INTEGER NOT NULL DEFAULT 2027 CHECK (cycle_year BETWEEN 2020 AND 2040),
  ADD COLUMN IF NOT EXISTS deadline_version TEXT NOT NULL DEFAULT 'dlv_default',
  ADD COLUMN IF NOT EXISTS offset_key TEXT NOT NULL DEFAULT 'custom'
    CHECK (offset_key IN ('14d', '7d', '3d', '1d', '0d', 'custom')),
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS snoozed_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS dismissed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS superseded_by_version TEXT;

-- 2. Additively extend public.user_notification_preferences with muted programs & selectable offsets
ALTER TABLE public.user_notification_preferences
  ADD COLUMN IF NOT EXISTS muted_program_ids TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS preferred_offsets TEXT[] NOT NULL DEFAULT ARRAY['7d', '3d', '1d'];

-- 3. Persistent Student-Scoped Notification Center Table (public.student_notifications)
CREATE TABLE IF NOT EXISTS public.student_notifications (
  id TEXT PRIMARY KEY,
  student_uid TEXT NOT NULL REFERENCES public.profiles(firebase_uid) ON DELETE CASCADE,
  opportunity_id TEXT REFERENCES public.opportunities(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL UNIQUE,
  priority TEXT NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('critical', 'high', 'normal', 'informational')),
  category_tab TEXT NOT NULL DEFAULT 'deadlines'
    CHECK (category_tab IN ('deadlines', 'applications', 'updates')),
  title TEXT NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 240),
  message TEXT NOT NULL DEFAULT '',
  why_alerted TEXT NOT NULL DEFAULT '',
  next_action_label TEXT NOT NULL DEFAULT 'View details',
  deep_link_tab TEXT NOT NULL DEFAULT 'discover'
    CHECK (deep_link_tab IN ('discover', 'tracker', 'dashboard', 'passport', 'settings')),
  deep_link_opportunity_id TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  is_dismissed BOOLEAN NOT NULL DEFAULT FALSE,
  dismissed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_student_notifications_updated_at ON public.student_notifications;
CREATE TRIGGER trg_student_notifications_updated_at
  BEFORE UPDATE ON public.student_notifications
  FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- 4. Enable & Force Row-Level Security (RLS) on public.student_notifications
ALTER TABLE public.student_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_notifications FORCE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.student_notifications TO anon, authenticated, service_role;

-- Service role full access policy
DROP POLICY IF EXISTS student_notifications_service_all ON public.student_notifications;
CREATE POLICY student_notifications_service_all
  ON public.student_notifications
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- Strict Student Ownership Isolation Policy: Students can only read and modify their own notifications
DROP POLICY IF EXISTS student_notifications_owner_all ON public.student_notifications;
CREATE POLICY student_notifications_owner_all
  ON public.student_notifications
  FOR ALL
  TO authenticated
  USING (student_uid = public.app_current_firebase_uid())
  WITH CHECK (student_uid = public.app_current_firebase_uid());

-- 5. Performance Indexes for Student Notification Center & Deterministic Reminders
CREATE INDEX IF NOT EXISTS idx_student_notifications_student_unread
  ON public.student_notifications (student_uid, is_dismissed, is_read, priority, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_application_reminders_idempotency
  ON public.application_reminders (student_uid, status, remind_at ASC);
