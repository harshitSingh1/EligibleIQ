# MaukaLoop — Production Deployment, DevOps & Infrastructure Architecture

## 1. Executive Summary & Infrastructure Overview

MaukaLoop is an opportunity intelligence platform for Indian college students and freshers built using a high-performance **Next.js 15 App Router** modular monolith architecture. It combines a relational **Supabase PostgreSQL** database (20 SQL migrations, 47 domain tables, 58 indexes, forced Row-Level Security) with a dedicated **Firebase Auth & Firestore** compatibility bridge (`maukaloop`) for client identity synchronization and offline-first profile caching.

### Core Architectural Principles
- **Free-First Guarantee**: Public discovery, Student Passport hard-eligibility matching, basic application tracking (up to 30 active items), and essential 7-day deadline notifications remain 100% free forever.
- **Low-Cost Infrastructure Policy (Prompt 29)**: Operational budget is capped at ₹0–₹1,200/month by leveraging Supabase Free Tier, Vercel/Cloud Run Hobby hosting, and first-party PostgreSQL analytics. SMS and WhatsApp channels are decommissioned.
- **Strict Credential Isolation**: Client variables (`NEXT_PUBLIC_*`) and server-only secrets (`FIREBASE_SERVICE_ACCOUNT_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_DB_URL`, `CRON_WORKER_SECRET`) are strictly segregated. Server-side admin credentials are never bundled into client JavaScript.
- **Zero Payment Gateway Dependency**: Commercial plans (`Scholar Pro`, `Campus Placement Radar`) exist as feature entitlements and interactive early-access waitlists; no credit card or banking details are collected.

---

## 2. Environment Matrix & Configuration Governance

MaukaLoop operates across three distinct environments:

| Environment | Host / Runtime | Database | Auth & Identity | Intended Usage |
| :--- | :--- | :--- | :--- | :--- |
| **Development** | Local / AI Studio Container (`localhost:3000`) | Embedded PostgreSQL (`PGlite`) + Local Storage | Firebase Web Auth + Local Session | Local feature development, test execution (`bun test`), and component styling. |
| **Preview / Staging** | Vercel Preview / Google Cloud Run (`ais-dev-*.run.app`) | Supabase Staging Branch / PGlite Isolated | Firebase Auth (`maukaloop.firebaseapp.com`) | PR validation, visual review, and integration verification before production merge. |
| **Production** | Vercel Production / Google Cloud Run (`maukaloop.in`) | Production Supabase PostgreSQL Cluster | Firebase Auth + Google OAuth Domain | Production traffic, verified student opportunity discovery, and institutional portal access. |

### Environment Variable Classification

```
# ============================================================================
# PUBLIC CLIENT CONFIGURATION (Browser-Safe NEXT_PUBLIC_*)
# ============================================================================
NEXT_PUBLIC_FIREBASE_PROJECT_ID="maukaloop"
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN="maukaloop.firebaseapp.com"
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET="maukaloop.firebasestorage.app"
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID="1049868295882"
NEXT_PUBLIC_FIREBASE_APP_ID="1:1049868295882:web:4211dba5d3a869184a9e33"
NEXT_PUBLIC_FIRESTORE_DATABASE_ID="ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11"
NEXT_PUBLIC_SUPABASE_URL="https://[project-ref].supabase.co"
NEXT_PUBLIC_SUPABASE_ANON_KEY="[public-anon-key]"
NEXT_PUBLIC_VAPID_PUBLIC_KEY="[browser-push-public-key]"

# ============================================================================
# SERVER-ONLY SECRETS (NEVER expose to browser bundles!)
# ============================================================================
GEMINI_API_KEY="[server-side-gemini-key]"
APP_URL="https://maukaloop.in"
MAUKALOOP_ENV="production"
FIRESTORE_DATABASE_ID="ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11"
FIREBASE_SERVICE_ACCOUNT_KEY="[full-service-account-json]"
SUPER_ADMIN_BOOTSTRAP_SECRET="[super-admin-bootstrap-token]"
PRIVATE_STORAGE_SIGNING_SECRET="[hmac-signing-secret]"
SUPABASE_SERVICE_ROLE_KEY="[privileged-service-role-key]"
SUPABASE_DB_URL="postgresql://postgres:[password]@db.[project-ref].supabase.co:5432/postgres"
SUPABASE_PROJECT_REF="[project-ref]"
CRON_WORKER_SECRET="[scheduler-cron-secret]"
RESEND_API_KEY="[resend-transactional-key]"
RESEND_WEBHOOK_SECRET="[resend-webhook-hmac-secret]"
VAPID_PRIVATE_KEY="[vapid-private-key]"
VAPID_SUBJECT="mailto:security@maukaloop.in"
```

---

## 3. Database Deployment & Migration Architecture

### SQL Migration Manifest (`0001`–`0020`)
MaukaLoop uses an ordered, append-only migration manifest managed in `lib/database/database-config.ts`:

1. `0001_initial_schema.sql` — Core extension setup (`pg_trgm`, `uuid-ossp`).
2. `0002_identity_and_profiles.sql` — Profiles and user identity links.
3. `0003_organizations.sql` — Organizations and tenant memberships.
4. `0004_opportunities.sql` — Core opportunities catalog and categories.
5. `0005_student_applications.sql` — Application tracker and stage history.
6. `0006_campaigns_and_submissions.sql` — Organization submissions and campaigns.
7. `0007_admin_and_moderation.sql` — Admin roles, audit logs, and issue reports.
8. `0008_analytics_and_notifications.sql` — Notification outbox and event logs.
9. `0009_rls_policies.sql` — Row-Level Security (RLS) policies across 10 roles.
10. `0010_indexes_and_constraints.sql` — Foreign keys and performance indexes.
11. `0011_supabase_auth_identity_bridge.sql` — Identity bridge triggers.
12. `0012_source_registry_and_ingestion.sql` — Sources and ingestion logs.
13. `0013_extraction_intelligence_and_entity_resolution.sql` — Extraction evidence & entity resolution.
14. `0014_verification_and_data_quality_engine.sql` — Verification studio & quality checklists.
15. `0015_eligibility_matching_and_recommendations.sql` — Passport evaluations & recommendation rules.
16. `0016_deadline_intelligence_and_notifications.sql` — Deadline intelligence & quiet hours.
17. `0017_search_filtering_seo_and_public_discovery.sql` — Full-text trigram indexes & SEO metadata.
18. `0018_notification_delivery_infrastructure.sql` — Provider delivery logs & webhook receipts.
19. `0019_first_party_analytics_and_monitoring.sql` — First-party analytics & system health logs.
20. `0020_monetization_plans_and_entitlements.sql` — Student subscriptions & sponsored placements.

### Production Migration Execution Workflow
1. **Pre-Deployment Check**:
   ```bash
   bun test ./lib/database/__tests__/supabase-postgres.test.ts
   ```
   Validates clean execution of all 20 SQL migrations, SHA-256 idempotency checksums, RLS policy enforcement, and index counts (58 indexes) against an isolated database.
2. **Controlled Remote Migration Execution**:
   Remote Supabase migrations are applied via the Supabase CLI using service-role credentials:
   ```bash
   supabase db push --db-url "$SUPABASE_DB_URL"
   ```
3. **Post-Migration Verification**:
   Inspect migration status via `/api/v1/health` endpoint:
   ```json
   {
     "supabasePostgresDatabase": {
       "migrationsCount": 20,
       "tableCount": 47,
       "rlsEnabledOnAllTables": true,
       "readinessClassification": "Implemented and deployed"
     }
   }
   ```

---

## 4. CI/CD Quality Gates & Rollback Safety

### Production Deployment Pipeline
Every production deployment enforces a strict 4-step quality gate:

```
[1. Lint & Format] ──> [2. Unit & Integration Tests] ──> [3. Next.js Production Build] ──> [4. Controlled Deploy]
   npm run lint              bun test                         npm run build                  Vercel / Cloud Run
```

1. **Lint Check**: `npm run lint` must complete with 0 errors.
2. **Test Suite**: All 320 tests across 25 test files (`bun test`) must pass cleanly.
3. **Production Build**: `npm run build` must compile Next.js client/server bundles without TypeScript or Webpack errors.
4. **Controlled Deployment**: Code changes are deployed to production. If database migrations are required, they are run sequentially *before* routing live traffic to new application instances.

### Safe Rollback vs Forward-Fix Strategy
- **Application Rollback**: Application deployments (frontend UI, API route logic) can be rolled back instantly in Vercel / Cloud Run to the previous commit SHA.
- **Database Schema Policy**: Migrations are strictly **additive** (no dropping columns or destructive table rewrites in production). If a new migration introduces an issue, apply a forward-fix migration (e.g., `0021_fix_*.sql`) rather than attempting a destructive rollback of applied database migrations.

---

## 5. Background Workers & Scheduled Jobs Architecture

MaukaLoop includes 6 background worker pipelines:
1. `source_content_change_detection` — Periodic HTTP header/content hash probing for tracked source websites.
2. `opportunity_freshness_evaluation` — Evaluates stale listings (>48 hours without update) and flags them for verification review.
3. `deadline_lifecycle_transition` — Transitions opportunities from active -> closing_soon -> expired as deadlines pass.
4. `digest_compilation_and_enqueue` — Compiles personalized 7-day student opportunity digests.
5. `notification_outbox_dispatch` — Dispatches queued transactional emails and Web Push notifications.
6. `analytics_aggregation_and_pruning` — Computes $k$-anonymized product metrics and prunes expired logs (>90 days).

### Production Cron Trigger Setup
External scheduling is triggered via HTTPS POST to `/api/v1/admin/workers` authenticated with `CRON_WORKER_SECRET`:

```bash
# Example Vercel Cron / GitHub Actions Cron call (hourly execution)
curl -X POST "https://maukaloop.in/api/v1/admin/workers" \
  -H "Content-Type: application/json" \
  -H "x-cron-worker-secret: $CRON_WORKER_SECRET" \
  -d '{
    "jobName": "opportunity_freshness_evaluation",
    "batchSizeLimit": 50
  }'
```

---

## 6. Production Monitoring, Health Endpoints & Logging

### Health Endpoint (`/api/v1/health`)
Provides an unauthenticated, privacy-safe JSON health status for load balancers and uptime monitoring services:

```json
{
  "success": true,
  "data": {
    "status": "healthy",
    "service": "MaukaLoop Backend Modular Monolith API v1",
    "environment": "production",
    "subsystems": {
      "applicationRuntime": { "status": "up" },
      "firestoreAndSecurityRules": { "status": "up", "databaseId": "ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11" },
      "supabasePostgresDatabase": { "migrationsCount": 20, "tableCount": 47, "rlsEnabledOnAllTables": true },
      "scheduledFreshnessWorkers": { "status": "up", "deadLetterQueueDepth": 0 }
    }
  }
}
```

### Privacy-Safe Logging & Auditing
- All API logs pass through `lib/backend/core/api-utils.ts` structured logger.
- Automatically redacts passwords, Bearer tokens, API keys, student Passport PII, and binary document contents.
- Administrative actions generate append-only audit events in `public.admin_audit_logs`.

---

## 7. Domain, DNS & HTTPS Launch Checklist

1. **Domain & DNS Setup**:
   - Primary Domain: `maukaloop.in`
   - WWW Redirection: `www.maukaloop.in` -> `maukaloop.in` (301 Permanent Redirect)
   - HTTPS Enforcement: TLS 1.3 enabled with HSTS header (`max-age=31536000; includeSubDomains; preload`).
2. **OAuth & Redirect Callbacks**:
   - Firebase Auth Authorized Domains: `maukaloop.in`, `maukaloop.firebaseapp.com`
   - Google Cloud OAuth Authorized Redirect URIs: `https://maukaloop.firebaseapp.com/__/auth/handler`
   - Supabase Redirect URLs: `https://maukaloop.in/auth/callback`
3. **Web Push (VAPID) Configuration**:
   - VAPID Subject: `mailto:security@maukaloop.in`
   - Public Key injected into `NEXT_PUBLIC_VAPID_PUBLIC_KEY`.
4. **Search Engine Optimization & Indexing**:
   - Dynamic Sitemap: `/sitemap.xml` generated automatically from active published opportunities.
   - Robots File: `/robots.txt` allowing public opportunity discovery indexing while disallowing `/admin/*`, `/organization/*`, and `/api/*`.
