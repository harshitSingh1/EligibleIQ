# EligibleIQ 2.0 — Account Lifecycle, Data Export & Notification Delivery Runbook (Prompt 01B.08E)

This runbook covers operational procedures, lifecycle management, data export verification, notification delivery configuration, retry handling, and deployment prerequisites for EligibleIQ 2.0.

---

## 1. Account Lifecycle Management

### Registration & Canonical Identity
- Students and organization members authenticate via Firebase Auth or Supabase Auth.
- Canonical identity validation (`verifyStudentRequest` / `verifyRequestAuthToken`) verifies active session tokens and email verification status, rejecting synthetic or unverified credentials (`401 UNAUTHENTICATED`).

### Account Switching & Logout (`01B.02G`)
- Logging out or switching accounts immediately revokes server sessions, clears client-side account-scoped caches, unsubscribes private listeners, and isolates per-UID pending migration vaults.

### Authoritative Account Deletion (`01B.08A`)
- Deleting an account (`POST /api/v1/users/me/delete`) requires explicit confirmation (`DELETE MY ACCOUNT`), same-origin protection, and matching UIDs.
- Guarded by sole organization owner protection (`evaluateAccountDeletionOrganizationOwnership`) and last super-admin protection (`/admins/{uid}`).
- Batched pagination cleanup purges all 11 account-owned domains: profiles, applications, saved opportunities/collections, student private state, personal/scheduled reminders, notification read-state, organization memberships, administrative role records, active sessions, notification outbox, and audit logs, followed by Firebase Auth user deletion (`adminAuth.deleteUser(uid)`).

---

## 2. Personal Data Export (`01B.08B`)

- Students can export their complete workspace data via `POST /api/v1/users/me/export`.
- Retrieves profile, Eligibility Passport, tracker applications, saved opportunities and collections, personal and scheduled reminders, notification preferences, notification read-state, organization memberships, and account lifecycle records.
- Excludes sensitive credentials (password hashes, access tokens, refresh tokens, administrative secrets, and other users' data).
- `completeAccountExport` is marked `true` only when all required export domains are successfully retrieved. Enforces `Cache-Control: no-store` and safe downloadable filenames (`eligibleiq-personal-data-export-{uid}.json`).

---

## 3. Notification & Outbox Infrastructure (`01B.08C`)

### Trusted Event Generation
- Notifications are generated exclusively from authorized server events (deadline reminders, application follow-ups, interview reminders, organization invitations, moderation decisions, security events, export completion, and account deletion status).
- Arbitrary client notification creation is strictly blocked (`403 FORBIDDEN`).

### Outbox Processing & Delivery
- Enqueued in Firestore `notificationOutbox` with idempotency key deduplication.
- Evaluates quiet hours (`parseQuietHoursFromProfile`, `isTimeWithinQuietHours`) and recipient preferences.
- Honest delivery states: unconfigured external email providers return `awaiting_provider_credentials` without claiming fake dispatch success.
- Supports bounded retries with exponential backoff and jitter, and dead-letter queue isolation.

---

## 4. Operational Monitoring & Deployment Prerequisites

### Required Environment Variables
- `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` (Firebase Admin SDK).
- `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`, `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID`, `NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID`.
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.
- `CRON_WORKER_SECRET` (for scheduled worker execution).
- `RESEND_API_KEY` / `SENDGRID_API_KEY` (optional transactional email providers).

### Health & Liveness Monitoring
- `GET /api/v1/health` reports system liveness (`liveness: "up"`), configuration status, and provider readiness honestly without simulated success.
