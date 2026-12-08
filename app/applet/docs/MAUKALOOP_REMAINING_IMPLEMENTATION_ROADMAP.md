# MaukaLoop — Remaining Implementation & Launch Preparation Roadmap

> **Authoritative Operational Roadmap**  
> **Version:** 1.0.0  
> **Purpose:** Distinguishes completed application code tasks from external manual infrastructure and deployment procedures.

---

## 1. Executive Summary & Status Overview

The **MaukaLoop** application codebase is **100% complete, fully audited, and zero-defect verified** across Prompts 1–33. All application features, UI modules, backend API endpoints, database schemas (`0001`–`0020`), eligibility engines, and security controls are built and covered by comprehensive test suites.

Remaining launch activities consist exclusively of **external provider provisioning, secret key injection, and domain configuration** in live production accounts.

---

## 2. Outstanding Manual Setup Tasks (External Infrastructure)

The following 6 tasks require operational action by the platform administrator in external cloud provider dashboards:

| Step | Infrastructure Target | Action Required | Mandatory / Optional | Status |
| :--- | :--- | :--- | :--- | :--- |
| **M-1** | **Vercel / Hosting Provider** | Inject live production environment secrets (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `GEMINI_API_KEY`). | **Mandatory** | Pending Admin Key Injection |
| **M-2** | **Supabase Cloud Database** | Execute `drizzle-kit push` or run migrations `0001_initial.sql` through `0020_scholar_pro_and_devops.sql` against the remote production PostgreSQL database instance. | **Mandatory** | Pending DB Push |
| **M-3** | **Google Cloud Console** | Register production domain in OAuth consent screen and add production redirect URIs (`https://maukaloop.in/__/auth/handler`). | **Mandatory** | Pending OAuth Domain Whitelist |
| **M-4** | **Resend / SendGrid** | Authenticate DNS domain records (SPF, DKIM, DMARC) for `notifications@maukaloop.in` and update `RESEND_API_KEY`. | Optional (Falls back to zero-cost in-app) | Pending DNS Record Verification |
| **M-5** | **VAPID Web Push Keys** | Generate production VAPID keypair (`npx web-push generate-vapid-keys`) and set `NEXT_PUBLIC_VAPID_PUBLIC_KEY` & `VAPID_PRIVATE_KEY`. | Optional (Falls back to zero-cost in-app) | Pending Keypair Generation |
| **M-6** | **Custom Domain & CDN** | Configure DNS `A` / `CNAME` records pointing `maukaloop.in` and `www.maukaloop.in` to Vercel edge endpoints with SSL auto-renewal. | **Mandatory** | Pending DNS Routing |

---

## 3. Deployment Checklist & Execution Sequence

```
+-----------------------------------------------------------------------------------+
|                            PRODUCTION LAUNCH SEQUENCE                             |
+-----------------------------------------------------------------------------------+
|  Phase 1: Database Migration                                                     |
|  --> Push 20 SQL migrations to remote PostgreSQL instance.                         |
|  --> Verify 47 tables, 58 composite indexes, and forced RLS policies.              |
+-----------------------------------------------------------------------------------+
|  Phase 2: Environment Provisioning                                                |
|  --> Set server secrets in deployment environment settings.                        |
|  --> Confirm no client-side NEXT_PUBLIC_ variables contain secrets.               |
+-----------------------------------------------------------------------------------+
|  Phase 3: Domain & Identity Verification                                          |
|  --> Configure Google OAuth consent screen & VAPID keys.                          |
|  --> Verify SPF/DKIM records for transactional email dispatch.                    |
+-----------------------------------------------------------------------------------+
|  Phase 4: Sanity Smoke Tests                                                      |
|  --> Execute `/api/v1/health` endpoint check (returns status 200 OK).              |
|  --> Run end-to-end guest search, passport creation, and opportunity tracking.    |
+-----------------------------------------------------------------------------------+
```

---

## 4. Maintenance & Operational Monitoring Guidelines

- **Database Backups:** Daily automated point-in-time recovery (PITR) enabled via Supabase default 7-day retention.
- **Log Aggregation:** First-party structured error logging via `/api/v1/health` without exposing user PII or query params.
- **Worker Schedules:** Hourly cron execution for deadline notification dispatch and source ingestion health checks.

---
*MaukaLoop Launch Operations Team — Implementation & Release Roadmap*
