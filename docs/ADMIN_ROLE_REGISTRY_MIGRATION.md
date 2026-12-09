# Canonical Persistent Administrative Role Registry — Migration & Operations Guide

## 1. Architecture Summary

Administrative authorization across EligibleIQ is consolidated around a single authoritative durable role registry (`lib/backend/auth/admin-role-registry.ts`):

- **Supported Canonical Roles**:
  - `super_admin`: Full platform administrative control, including durable role assignment and revocation.
  - `admin`: Opportunity publication, source governance, moderation, taxonomy, analytics, and audit inspection (cannot assign/revoke roles).
  - `moderator`: Draft curation, moderation queue review, flag resolution, and report triage.
  - `viewer`: Read-only administrative analytics, moderation queue, and audit log inspection.
  - `none`: Non-admin, unverified, revoked, or missing assignment.
- **Durable Backing Stores**:
  - **Primary**: Firestore `/admins/{uid}` and `/adminAuditLogs/{eventId}` via Firebase Admin SDK (`AdminRoleRegistryRepository`).
  - **Relational adapter (no implicit fallback)**: PostgreSQL `public.platform_admins` and `public.admin_audit_events` via service-role Supabase client (mapping canonical `viewer` <-> DB `support_readonly` cleanly).
- **Zero Static / Client / Claim Bypass**:
  - Runtime authorization no longer depends on static UI fixtures (`super-admin-bootstrap`), module-level in-memory Maps (`adminRoleRegistry`), browser `localStorage` (`maukaloop_v2_admin_roles`), user-editable metadata (`user_metadata`), or hardcoded email bypasses (`sharshitsingh007@gmail.com`).
  - Cryptographically verified Firebase custom claims (`adminRole`) are treated strictly as non-authoritative hints and **never** bypass a missing or `revoked` durable role record.
  - Unavailable or failing role storage fails **closed** (`role: 'none'`, HTTP `503` / `500`), and failed writes never simulate success.

## 2. Preserving Legitimate Existing Administrators (Non-Destructive Migration Path)

Existing legitimate administrators (including the primary Super Admin account `sharshitsingh007@gmail.com` or existing records in `/admins/{uid}` / `public.platform_admins`) are preserved without altering or removing current assignments:

1. **Pre-check (`dry_run` mode, default)**:
   Use `migrateLegacyAdminsToCanonicalRegistry({ candidates, mode: 'dry_run' })` with verified Firebase UIDs (`uid`), normalized email addresses, `emailVerified: true`, and canonical role (`super_admin`, `admin`, `moderator`, `viewer`).
   - Any UID with an existing `active` durable record reports `skipped_existing_active`.
   - Any UID with an existing `revoked` durable record reports `skipped_existing_revoked` and is **never** re-enabled by migration.
   - Missing verified candidates report `would_migrate`.
2. **Apply (`apply` mode — operator-executed after credential review)**:
   When run against configured durable storage (`mode: 'apply'`), missing verified legacy admins are written cleanly to `/admins/{uid}` (or `public.platform_admins`) with `status: 'active'`, `provisionedVia: 'legacy_migration'`, and an immutable `LEGACY_ADMIN_MIGRATED` audit event.
3. **Rule Deployment & Live Provisioning Note**:
   - Local `firestore.rules` has been updated to enforce active `/admins/{request.auth.uid}` checks without email-literal or claim-only bypasses.
   - Before deploying the updated `firestore.rules` to production, verify that every legitimate existing administrator has an active `/admins/{uid}` document persisted via the migration procedure above so continuous administrative access is preserved.

## Phase 01B.03 follow-up

Firestore is the default authority. Do not set `ADMIN_ROLE_REGISTRY_BACKEND=supabase_postgres` without a deliberate cutover; the relational adapter cannot perform atomic role writes yet. Firestore role changes and legacy migration writes now require a single transaction including the audit event, checking the actor, target version, duplicate email and final Super Admin. New grants and migration apply verify Firebase identity through Admin Auth. No live provisioning or rules deployment has been performed.

## Operator-only first administrator recovery

1. Confirm Firebase project and named Firestore database in the existing server environment; inspect Firebase Authentication for the actual verified UID. No email match alone can grant access. Never paste credentials into chat.
2. Run `bun scripts/provision-admin.ts --uid=VERIFIED_UID --email=VERIFIED_EMAIL` from an owner-controlled server shell with existing Firebase Admin credentials. This is a dry run with a provider lookup. Review the outcome and target project/database.
3. Only if the reviewed outcome is `would_migrate`, repeat the command with `--apply`. An existing revoked record is never overwritten. An existing active non-super-admin assignment is not elevated by this command; resolve through the authorized owner governance procedure.
4. Verify the active Firestore role and immutable audit record, sign in with the intended Firebase account, and verify the self-role endpoint. Deploy revised rules only after emulator tests and explicit owner approval.

No provisioning command has been executed by the repository editor.
