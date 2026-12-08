# MaukaLoop — Production Backend Architecture & Operational Runbook (Prompt 18)

**Brand Tagline**: *"Never find out too late."*  
**Architecture Pattern**: Modular Monolith on Next.js 15 App Router + Firebase / Firestore (`ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11`)

---

## 1. System Architecture Overview

MaukaLoop's backend is organized into 7 strictly separated architectural layers inside `lib/backend/*` and `app/api/v1/*`:

1. **Presentation Layer (`app/*`, `components/*`)**: Next.js 15 React 19 UI workspaces (Student Discovery, Opportunity Passport, 9-Stage Application Tracker, Settings, Admin Console, and Multi-Tenant Organization Portal).
2. **API / Controller Layer (`app/api/v1/*`)**: Versioned HTTP route handlers enforcing payload size bounds (`parseBoundedJsonBody`), sliding-window rate limits (`checkRateLimit`), idempotency keys (`checkOrRecordIdempotency`), and standardized response envelopes (`{ success, data, meta: { requestId } }`).
3. **Authentication & RBAC Middleware (`lib/backend/auth/auth-service.ts`)**: Server-side Firebase JWT verification (`verifyServerAuthToken`), controlled Super Admin bootstrap/migration (`provisionOrMigrateSuperAdmin`), 4-role Admin RBAC (`requireServerAdminPermission`), and 6-role Organization Multi-Tenant RBAC (`verifyOrganizationResourceAccess`).
4. **Domain Service Layer (`lib/backend/services/domain-services.ts`)**: Pure business logic for `OpportunityService`, `EligibilityService`, `StudentService` (preserving the 20-field `/users/{uid}` Firestore whitelist + extended local-only fields), `OrganizationService`, `ModerationService`, and `AccountLifecycleService`.
5. **Data-Access & Schema Layer (`lib/backend/data/data-dictionary.ts`, `firestore.rules`)**: Documented 23-collection data dictionary, composite index specifications, idempotent migration runner (`runIdempotentSchemaMigration`), and default-deny Firestore Security Rules.
6. **Infrastructure Integration Layer (`lib/backend/storage/*`, `lib/backend/notifications/*`, `lib/backend/analytics/*`)**:
   - Private Verification Document Storage (`storage-service.ts`) with MIME + magic-byte inspection (`%PDF-`, PNG, JPEG), 5 MB cap, randomized keys, and short-lived HMAC-signed download tokens.
   - Transactional Email Outbox (`notification-service.ts`) with 10 versioned templates (`v1.0.0`), exponential backoff retry, and Quiet Hours / user preference enforcement.
   - Anonymized Analytics Pipeline (`analytics-service.ts`) with an 8-event taxonomy, zero student PII, canonical ownership derivation, and `k >= 3` k-anonymity thresholds.
7. **Background Jobs & Scheduled Workers (`lib/backend/workers/freshness-worker.ts`)**: 10 scheduled jobs with concurrency locks, windowed idempotency, batch checkpointing, dead-letter handling, and the **Safe Opportunity Update Invariant** (workers never silently rewrite published eligibility, deadline, compensation, URL, or published status).

---

## 2. Backend Module Structure

```text
lib/backend/
├── index.ts                          # Unified barrel export
├── config/
│   └── env.ts                        # Environment validation & readiness status classifier
├── core/
│   └── api-utils.ts                  # Envelopes, rate limiter, idempotency, TTL cache, PII-redacting logger
├── auth/
│   └── auth-service.ts               # Token verification, Super Admin migration, Admin & Org RBAC
├── storage/
│   └── storage-service.ts            # Magic-byte validator, randomized paths, signed download tokens
├── notifications/
│   └── notification-service.ts       # Transactional outbox, 10 versioned templates, backoff retry
├── analytics/
│   └── analytics-service.ts          # 8-event anonymized ingestion & k-anonymity (k >= 3) aggregator
├── workers/
│   └── freshness-worker.ts           # 11-field freshness model, 7 states, 10 scheduled jobs
├── services/
│   └── domain-services.ts            # Opportunity, Eligibility, Student, Org, Moderation & Account Lifecycle
└── data/
    └── data-dictionary.ts            # 23-collection data dictionary, composite indexes & migrations
```

---

## 3. API Endpoint Reference (`/api/v1/*`)

All endpoints return a consistent JSON envelope:
- **Success**: `{ "success": true, "data": { ... }, "meta": { "requestId": "req_...", "timestamp": "...", "pagination"?: { ... } } }`
- **Error**: `{ "success": false, "error": { "code": "...", "message": "...", "details"?: { ... } }, "meta": { "requestId": "req_..." } }`

| Endpoint | Methods | Auth / RBAC | Purpose |
| :--- | :--- | :--- | :--- |
| `/api/v1/health` | `GET` | Public / Ops | Subsystem readiness & configuration status |
| `/api/v1/opportunities` | `GET` | Public (Rate-limited + Cached) | Paginated, filtered verified opportunity catalog |
| `/api/v1/opportunities/[id]` | `GET` | Public | Sanitized opportunity detail, freshness & eligibility preview |
| `/api/v1/users/me` | `GET`, `PATCH` | Authenticated Student (`uid` from token) | Retrieve/update profile (20-field Firestore whitelist + extended local sync) |
| `/api/v1/users/me/export` | `POST` | Authenticated Student (`uid` from token) | Export user-scoped JSON archive |
| `/api/v1/users/me/delete` | `POST` | Authenticated Student (`uid` from token) | Server-verified account deletion with sole-Owner guard |
| `/api/v1/organizations` | `GET`, `POST` | Public (`GET`), Authenticated (`POST`) | Verified organization directory & new tenant registration |
| `/api/v1/organizations/[id]/verification` | `GET`, `POST` | Org Owner/Admin or Moderator | Private verification doc upload (magic-byte validated) & signed download links |
| `/api/v1/organizations/[id]/opportunities` | `GET`, `POST` | Active Org Member (RBAC checked) | Tenant-scoped opportunity drafts & moderation submissions |
| `/api/v1/organizations/[id]/campaigns` | `GET`, `POST` | Active Org Member (RBAC checked) | Tenant-scoped recruitment & fellowship campaigns |
| `/api/v1/analytics/events` | `POST` | Public / Session (Rate-limited) | Ingest 8-event anonymized analytics (derives `organizationId` server-side) |
| `/api/v1/analytics/organization` | `GET` | Org Member (`view_org_analytics`) or Admin | Retrieve `k >= 3` k-anonymized organization analytics report |
| `/api/v1/notifications` | `GET`, `POST` | Authenticated / Admin | Inspect or enqueue transactional notification outbox items |
| `/api/v1/admin/moderation` | `GET`, `POST` | Admin / Super Admin | Super Admin bootstrap migration, role assignment, cache invalidation |
| `/api/v1/admin/workers` | `GET`, `POST` | Admin or `X-Cron-Worker-Secret` | Execute & inspect the 10 scheduled freshness/deadline workers |

---

## 4. Authentication & RBAC Model

1. **Identity Separation**: Personal student identity (`/users/{uid}`), multi-tenant organization membership (`/organizationMemberships/{id}`), and platform administration (`/admins/{uid}`) are strictly separated.
2. **Server-Managed Admin RBAC (Part 4.2)**:
   - Runtime backend authorization (`verifyServerAuthToken` + `requireServerAdminPermission`) inspects canonical `/admins/{uid}` role records (`super_admin`, `admin`, `moderator`, `viewer`) with `status === 'active'`.
   - Controlled Super Admin migration (`provisionOrMigrateSuperAdmin`) seeds the initial Super Admin's `/admins/{uid}` record idempotently so legitimate Super Admin access is preserved while eliminating scattered hardcoded email bypasses in runtime code.
   - Last Super Admin protection prevents demoting or revoking the final active `super_admin`.
3. **Multi-Tenant Organization RBAC (Part 4.3)**:
   - 6 roles: `organization_owner`, `organization_admin`, `opportunity_manager`, `campaign_manager`, `analyst`, `viewer`.
   - Enforced across all 10 resource types (`organization_profile`, `verification_submission`, `verification_documents`, `member_management`, `invitations`, `opportunity_drafts`, `opportunity_submissions`, `campaigns`, `analytics`, `notifications_activity`).
   - Organizations can **never** publish opportunities or campaigns directly (`action: 'publish'` is strictly restricted to MaukaLoop Admins).

---

## 5. Firestore Collections & Security Rules

- All 23 documented collections are cataloged in `lib/backend/data/data-dictionary.ts` (`MAUKALOOP_DATA_DICTIONARY`) with composite index specifications (`MAUKALOOP_COMPOSITE_INDEXES`).
- `firestore.rules` enforces default-deny (`match /{document=**} { allow read, write: if false; }`), strict 20-field `/users/{uid}` schema validation, tenant isolation on organization collections, and owner/admin-only access on `/organizationVerificationDocs/{docId}`.

---

## 6. Private Storage & Verification Document Workflow

- **Allowed MIME types**: `application/pdf`, `image/png`, `image/jpeg`.
- **Max size**: 5 MB (`5,242,880` bytes).
- **Magic-Byte Content Verification**: `detectMagicByteMimeType` inspects raw leading bytes (`%PDF-`, `\x89PNG\r\n\x1a\n`, `\xFF\xD8\xFF`) and rejects disguised executables or extension mismatches.
- **Randomized Object Paths**: `orgs/{orgId}/verification/vdoc_{ts}_{random}.{ext}`.
- **Access Control**: Public users, other organizations, and non-admin members (`viewer`, `analyst`, `opportunity_manager`, `campaign_manager`) are denied access. Only the owning organization's `organization_owner` / `organization_admin` and MaukaLoop `moderator` / `admin` / `super_admin` can request short-lived signed download tokens (`generateAuthorizedDownloadLink`).

---

## 7. Notification & Outbox Architecture

- All transactional emails flow through `enqueueTransactionalNotification` into the durable outbox (`notificationOutbox`) with an `idempotencyKey`.
- Supports 10 versioned (`v1.0.0`) templates, user category opt-outs, and overnight-safe IST Quiet Hours (`isCurrentlyInQuietHours`).
- Transient failures schedule exponential backoff retries (`computeExponentialBackoffMs`) up to `maxRetries`, transitioning exhausted items to `dead_letter_failed`.
- When external email provider keys (`RESEND_API_KEY` / `SENDGRID_API_KEY`) are not configured in the environment, items are honestly marked `awaiting_provider_credentials` rather than fabricating delivery receipts.

---

## 8. Analytics Event & Aggregation Pipeline

- **8 Controlled Events**: `opportunity_impression`, `opportunity_click`, `opportunity_save`, `application_started`, `application_status_changed`, `campaign_impression`, `campaign_click`, `organization_profile_view`.
- **Zero Student PII**: Any client-sent PII fields (`uid`, `email`, `phone`, `cgpa`, `ipAddress`, `fingerprint`) are stripped on ingestion.
- **Canonical Ownership Derivation**: `organizationId` is derived server-side from the canonical opportunity or campaign record, preventing cross-organization metric pollution.
- **k-Anonymity (`k >= 3`)**: Breakdowns and conversion rates return `'Insufficient data'` whenever a cohort or denominator has fewer than 3 observations.

---

## 9. Scheduled Workers & Freshness Engine

- **11-Field Freshness Model**: `lastVerifiedAt`, `verifiedByUid`, `verificationMethod`, `sourceUrl`, `sourceLastCheckedAt`, `sourceHttpStatus`, `sourceContentHash`, `freshnessStatus`, `staleReason`, `nextVerificationDueAt`, `deadlineStatus`.
- **7 Freshness States**: `Fresh`, `Due for verification`, `Stale`, `Source unavailable`, `Deadline needs confirmation`, `Expired`, `Manual review required`.
- **Safe Opportunity Update Invariant**: `applySafeWorkerSourceCheckResult` guarantees that when a source content hash changes or an upstream URL fails, published fields (`title`, `eligibility`, `deadlineDate`, `stipendOrPrize`, `applicationUrl`) are **never** auto-mutated; the listing is flagged `'Manual review required'` and a human moderation task is created.

---

## 10. Account Deletion & Data Export Pipeline

- **Sole Organization Owner Guard**: `executeServerVerifiedAccountDeletion` blocks personal account deletion if the user is the sole active `organization_owner` of any non-archived organization until ownership is transferred.
- **Multi-Owner / Member Revocation**: Revokes the user's memberships in shared organizations while preserving the organization's profile, listings, and audit trail.
- **Step Progress & Retry**: Tracks all 7 deletion steps (`AccountDeletionJobRecord`) and transitions to `pending_retry` if a partial storage failure occurs.

---

## 11. Local Development, Testing, CI/CD & Rollback Runbook

- **Run Unit & Integration Tests**: `bun test lib/`
- **Run Static Analysis & Rules Linting**: `npm run lint` and `npx eslint firestore.rules`
- **Production Build Check**: `npm run build`
- **CI/CD & Deployment Order**:
  1. Validate environment variables (`loadBackendEnvConfig`).
  2. Run TypeScript typecheck, ESLint, `firestore.rules` lint, and full automated test suite.
  3. Run dry-run schema migration (`runIdempotentSchemaMigration({ mode: 'dry_run' })`).
  4. Deploy backward-compatible `firestore.rules` and application build.
  5. Verify `/api/v1/health` readiness endpoint.
- **Rollback Strategy**: All schema migrations are additive and backward-compatible with the 20-field `/users/{uid}` whitelist and 9-stage application tracker, allowing zero-data-loss application container rollback.
