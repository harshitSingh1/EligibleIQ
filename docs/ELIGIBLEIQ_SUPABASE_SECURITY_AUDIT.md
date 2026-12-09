# EligibleIQ — Supabase Database Security Inventory & RLS Audit (`01B.05C.01`)

**Audit Date:** 2026-12-09  
**Checkpoint Scope:** `01B.05C.01` (Audit, Security Inventory, and Prioritized Remediation Planning Only)  
**Repository Baseline:** `supabase/migrations/0001_initial_schema.sql` through `0022_protect_auth_session_ledger.sql`  
**Authoritative Runtime Store:** Firestore (`ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11`) remains authoritative for application domains; Supabase PostgreSQL is currently wired in production only for the `0021` durable auth identity bridge & session ledger (`user_identity_links`, `auth_session_records`, `profiles` via `service_role`).

---

## 1. Executive Summary & Exact Repository Counts

This audit inspected all **22 SQL migrations**, PostgreSQL configuration/adapter modules (`lib/database/database-config.ts`, `lib/database/supabase-server.ts`, `lib/database/repositories/index.ts`, `lib/database/migrations/migration-runner.ts`, `lib/database/types/database-types.ts`, `lib/backend/config/env.ts`), authentication/session services (`lib/auth/durable-auth-store.ts`, `lib/auth/supabase-auth-server.ts`, `lib/backend/auth/request-auth.ts`, `lib/backend/auth/admin-role-registry.ts`, `lib/backend/auth/organization-access.ts`), auth route handlers, and existing database/session test suites (`lib/database/__tests__/supabase-postgres.test.ts`, `lib/auth/__tests__/supabase-auth-session.test.ts`).

| Inventory Category | Verified Repository Count | Notes |
| --- | ---: | --- |
| SQL Migration Files | **22** | `0001`–`0022` (`database-config.ts` `ORDERED_SQL_MIGRATION_FILES` and `env.ts` list only `21`, omitting `0022`) |
| Application-Owned Tables | **68** | All in `public` schema (`database-types.ts` lists `67`, omitting `schema_migrations`) |
| Tables with RLS Enabled & Forced | **67** | `66` with policies; `1` (`organization_subscriptions`) with `0` policies |
| Tables without RLS | **1** | `public.schema_migrations` (`0001`) |
| Application-Owned Views / Materialized Views | **0** | Confirmed `0` across all `22` migrations |
| Unique SQL Functions / RPCs | **12** | **13** `CREATE [OR REPLACE] FUNCTION` definitions (`app_current_firebase_uid` defined in `0001`, replaced in `0011`) |
| `SECURITY DEFINER` Functions | **4** | All pin `SET search_path = public` (none revoke `PUBLIC` `EXECUTE`) |
| `SECURITY INVOKER` Functions | **8** | `2` (`0021` RPCs) pin `search_path` and revoke `PUBLIC`/`anon`/`authenticated`; `6` (`0001`/`0011`/`0012`) lack `SET search_path` and leave default `PUBLIC` `EXECUTE` |
| Total RLS Policies | **120** | **113** static `CREATE POLICY` definitions + **7** dynamic `*_service_role_all` policies created by `0012` `DO $$` loop, spanning **66** tables |
| **Confirmed Repository Findings** | **17** | **4 Critical**, **5 High**, **5 Medium**, **3 Low** |

### Scope Boundary: Confirmed Repo Vulnerabilities vs. Unverified Live DB State
- **Confirmed in Repository SQL & Application Code:** Every finding in Section 5 is directly verified from `supabase/migrations/0001`–`0022` and TypeScript adapters in the workspace. No live database connection, PGlite execution, SQL edit, or remote migration was performed during this checkpoint.
- **Unverified Live Supabase Database State:** No `.env`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, or `SUPABASE_DB_URL` is configured in this workspace. Remote deployment status of `0001`–`0022` (notably `0021` and `0022`), live `pg_default_acl` grants, PostgREST `pgrst.db_schemas`, Supabase Auth GoTrue settings, backup/PITR status, and live row data remain unverified (Section 6).

---

## 2. Database Architecture & Domain Classification

| Domain / Tables | Runtime Classification | Actual Runtime Authority | Notes |
| --- | --- | --- | --- |
| Identity Bridge & Session Ledger (`user_identity_links`, `auth_session_records`, `profiles`) | **Active (when Supabase configured)** | Supabase Auth + PostgreSQL `0021` RPCs (`lib/auth/durable-auth-store.ts`) for Supabase Auth sessions; Firebase Auth + Firestore `users/{uid}` for Firebase sessions | Production runtime (`NODE_ENV !== 'test'`) enforces `requiresDurableAuthStore` via `service_role` client; `0022` not yet listed in `ORDERED_SQL_MIGRATION_FILES` |
| Migration Ledger (`schema_migrations`) | **Test-only / Planned CLI** | `migration-runner.ts` (PGlite in `NODE_ENV=test`) | Not managed by Supabase CLI (`supabase/config.toml` absent) in repo |
| Admin Role Registry & Org Access (`platform_admins`, `organizations`, `organization_memberships`, `organization_invitations`, `admin_audit_events`, `organization_audit_events`) | **Dual / Secondary Planned** | **Firestore** (`admins`, `organizations`, `organizationMemberships`, `organizationInvitations`, `adminAuditLogs`, `organizationAuditEvents`) | `admin-role-registry.ts` has a read-capable `createSupabasePlatformAdminsRepository` gated behind `ADMIN_ROLE_REGISTRY_BACKEND === 'supabase_postgres'` (disabled by default; lacks transactional role RPC) |
| Student Workspace (`applications`, `application_*`, `saved_opportunities`, `collections`, `collection_items`, `user_preferences`, `user_notification_preferences`, `student_eligibility_evaluations`, `student_notifications`, `student_channel_consents`, `student_push_subscriptions`) | **Test-only (PGlite) / Planned** | **Firestore** (`users`, `studentPrivateState`, `applications`, `studentApplicationDetails`) + local storage for reminders/collections | Repositories in `lib/database/repositories/index.ts` execute only against `getOrCreateEmbeddedPostgres()` in `NODE_ENV === 'test'` |
| Public Catalog & Submissions (`opportunity_categories`, `opportunity_sources`, `opportunities`, `opportunity_*`, `campaigns`, `campaign_opportunities`, `opportunity_submissions`, `submission_review_history`) | **Test-only (PGlite) / Planned** | **Firestore** (`opportunities`, `campaigns`, `organizationOpportunitySubmissions`) | Full SQL + RLS defined in `0004`/`0006`/`0009`/`0017`; not wired in production routes |
| Ingestion, Extraction, Quality, Verification (`source_*`, `opportunity_provenance`, `ingestion_review_items`, `opportunity_cross_source_links`, `opportunity_link_verifications`, `opportunity_quality_assessments`, `moderation_*`) | **Planned / Schema-Only** | Internal engines / Firestore partial | Schemas added in `0007`, `0012`, `0013`, `0014` without live Supabase runtime wiring |
| Monitoring, Analytics, Workers, Exports, Monetization (`analytics_*`, `organization_analytics`, `notification_*`, `worker_*`, `scheduled_tasks`, `ingestion_health_logs`, `system_health_snapshots`, `user_data_exports`, `account_deletion_jobs`, `student_subscriptions`, `organization_subscriptions`, `sponsored_placements`, `pricing_experiments`) | **Planned / Legacy-Unwired** | Not durably wired (stubbed/unavailable where unsupported) | `0019` and `0020` introduced critical RLS regressions despite tables not being active in runtime |

### Identity Mapping Architecture (`Firebase UID` vs `Supabase UUID`)
- Canonical application owner key across Firestore and PostgreSQL domain tables is `firebase_uid` (`TEXT`), either a Firebase Auth UID or synthetic `supa_<32hex>` created by `eligibleiq_link_verified_identity` (`0021`) / `resolveOrLinkUserIdentity`.
- `user_identity_links` (`0011`) enforces 1-to-1 `UNIQUE(supabase_user_id)` and `UNIQUE(firebase_uid)` with `CHECK (email_verified = TRUE)`.
- **Security Gap in SQL Layer:** While TypeScript (`verifyRequestAuthToken` in `lib/backend/auth/request-auth.ts` and `durable-auth-store.ts`) verifies live sessions/tokens via `service_role`, SQL helper `app_current_firebase_uid()` (`0011`) resolves unmapped UUID `jwt_sub` back to raw `jwt_sub` without checking `email_verified` or active `auth_session_records`, and `app_current_user_email()` (`0001`) reads unverified JWT `email`.

---

## 3. Complete Database Security Inventory

### 3.1 Tables Inventory (All 68 Tables Across `0001`–`0022`)

Abbreviations for Privileges: `S`=SELECT, `I`=INSERT, `U`=UPDATE, `D`=DELETE, `ALL`=SELECT/INSERT/UPDATE/DELETE (`service_role` also receives `ALL` via `0009:124` for `0001`–`0008` and explicit grants in later migrations plus `BYPASSRLS` role attribute).  
RLS State: `E+F` = `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`.

| # | Table | Origin | Status / Sensitivity | Ownership / Tenant Columns | RLS | Policies | `anon` Grant | `authenticated` Grant | Primary Security Concerns |
|---:|---|---|---|---|---|---:|---|---|---|
| 1 | `schema_migrations` | `0001` | Test/DDL / Internal | None | **OFF** | **0** | None (explicit) / PG default risk | None (explicit) / PG default risk | **SB-MED-01:** RLS disabled in exposed `public` schema |
| 2 | `profiles` | `0002` | Active / PII | `firebase_uid`, `email`, `email_verified` | E+F | 3 | None | `S, I, U, D` | **SB-CRIT-02:** Self `INSERT`/`UPDATE` can spoof `email` & `email_verified = TRUE`; `D` granted (blocked by absent DELETE policy) |
| 3 | `user_preferences` | `0002` | Planned / Private | `firebase_uid` | E+F | 1 | None | `S, I, U, D` | **SB-CRIT-04:** `FOR ALL` `USING` lets `support_readonly` `DELETE` |
| 4 | `user_notification_preferences` | `0002` | Planned / Private | `firebase_uid` | E+F | 1 | None | `S, I, U, D` | **SB-CRIT-04:** `FOR ALL` `USING` lets `support_readonly` `DELETE` |
| 5 | `user_data_exports` | `0002` | Planned / Sensitive PII | `firebase_uid` | E+F | 2 | None | `S, I, U, D` | `U`/`D` granted though blocked by absent U/D policies; self-insert does not restrict `status`/`download_url` columns |
| 6 | `account_deletion_jobs` | `0002` | Planned / Sensitive Ops | `firebase_uid`, `user_email`, `blocking_organization_ids` | E+F | 2 | None | `S, I, U, D` | **SB-HIGH-04 / SB-MED-05:** Client `INSERT` allows arbitrary `status = 'completed'`, `user_email`, no `is_active_student_account()` |
| 7 | `organizations` | `0003` | Planned / Tenant+PII | `contact_email`, `legal_name`, `created_by_uid`, `verified_by_uid` | E+F | 3 | `S` | `S, I, U, D` | **SB-HIGH-05:** `anon` `SELECT` exposes `contact_email`, `legal_name`, `created_by_uid`, `verified_by_uid`; org update can alter `status` |
| 8 | `organization_memberships` | `0003` | Planned / AuthZ Critical | `organization_id`, `firebase_uid`, `invited_by_uid` | E+F | 2 | None | `S, I, U, D` | **SB-HIGH-01:** `org_admin` can escalate to `owner`, modify `owner`, or `DELETE` last owner via `FOR ALL` |
| 9 | `organization_invitations` | `0003` | Planned / Token+PII | `organization_id`, `invited_email`, `invited_by_uid` | E+F | 1 | None | `S, I, U, D` | **SB-CRIT-03 / SB-CRIT-04:** Unverified JWT email via `app_current_user_email()`, invitee & `support_readonly` can `DELETE` & read `token_hash` |
| 10 | `organization_verification_records` | `0003` | Planned / Confidential | `organization_id`, `submitted_by_uid`, `reviewed_by_uid` | E+F | 3 | None | `S, I, U, D` | `INSERT` checks `submitted_by_uid` absent (org admin/owner can spoof `submitted_by_uid` on own org) |
| 11 | `organization_verification_documents` | `0003` | Planned / Confidential PII | `organization_id`, `uploaded_by_uid` | E+F | 2 | None | `S, I, U, D` | Org `INSERT` checks `uploaded_by_uid`; no `UPDATE`/`DELETE` policy (fails closed) |
| 12 | `organization_activity_events` | `0003` | Planned / Tenant Audit | `organization_id`, `actor_uid` | E+F | 2 | None | `S, I, U, D` | Org `editor` can `INSERT` arbitrary `actor_uid` events (`actor_uid` not checked against `app_current_firebase_uid()`) |
| 13 | `opportunity_categories` | `0004` | Planned / Public Ref | None | E+F | 2 | `S` | `S` (explicit); admin write blocked unless `I,U,D` granted! | Minor grant defect: `0009` only grants `SELECT` on `opportunity_categories` to `authenticated`, blocking admin writes |
| 14 | `opportunity_sources` | `0004` | Planned / Mixed Ops | `organization_id`, `owner_organization_id` (`0012`) | E+F | 2 | None | `S, I, U, D` | **SB-CRIT-04 / SB-LOW-03:** `FOR ALL` lets org `viewer` & `support_readonly` `DELETE`; split `organization_id` vs `owner_organization_id` |
| 15 | `opportunities` | `0004` | Planned / Public+Draft | `organization_id`, `approved_by_uid`, `verified_by_uid`, `created_by_uid` | E+F | 4 | `S` | `S, I, U, D` | **SB-LOW-03:** Organizer `UPDATE` does not freeze `approved_by_uid`/`verified_by_uid`/`published_at` |
| 16 | `opportunity_eligibility` | `0004` | Planned / Public+Draft | via `opportunities.organization_id` | E+F | 2 | `S` | `S, I, U, D` | Child visibility tied to `opportunities`; organizers can `DELETE` eligibility rows on published owned opps |
| 17 | `opportunity_tags` | `0004` | Planned / Public+Draft | via `opportunities.organization_id` | E+F | 2 | `S` | `S, I, U, D` | Same as `opportunity_eligibility` |
| 18 | `opportunity_cycles` | `0004` | Planned / Public+Draft | via `opportunities.id` | E+F | 2 | `S` | `S, I, U, D` | Admin-only write; `FOR ALL` write policy cleanly excludes `support_readonly` |
| 19 | `opportunity_freshness` | `0004` | Planned / Ops Telemetry | via `opportunities.id` | E+F | 2 | `S` | `S, I, U, D` | **SB-HIGH-05:** `anon` can `SELECT` `source_http_status`, `content_hash`, `consecutive_failures`, `last_error` |
| 20 | `opportunity_change_history` | `0004` | Planned / Internal Audit | `changed_by_uid`, via `opportunities` | E+F | 1 | None | `S, I, U, D` | `SELECT`-only policy; `I,U,D` fail closed (good) |
| 21 | `applications` | `0005` | Planned / Private Student | `student_uid` | E+F | 1 | None | `S, I, U, D` | **SB-CRIT-04:** `FOR ALL` `USING` lets `support_readonly` `DELETE` student applications |
| 22 | `application_status_history` | `0005` | Planned / Private Student | `student_uid` | E+F | 1 | None | `S, I, U, D` | **SB-CRIT-04:** `FOR ALL` `USING` lets `support_readonly` `DELETE` status history |
| 23 | `application_notes` | `0005` | Planned / Private PII | `student_uid` | E+F | 1 | None | `S, I, U, D` | **SB-CRIT-04:** `FOR ALL` `USING` lets `support_readonly` `DELETE` private notes |
| 24 | `application_reminders` | `0005` | Planned / Private Student | `student_uid` | E+F | 1 | None | `S, I, U, D` | **SB-CRIT-04:** `FOR ALL` `USING` lets `support_readonly` `DELETE` reminders |
| 25 | `saved_opportunities` | `0005` | Planned / Private Student | `student_uid` | E+F | 1 | None | `S, I, U, D` | **SB-CRIT-04:** `FOR ALL` `USING` lets `support_readonly` `DELETE` saved items |
| 26 | `collections` | `0005` | Planned / Private+Public | `student_uid` | E+F | 4 | None | `S, I, U, D` | Split `SELECT`/`INSERT`/`UPDATE`/`DELETE` properly enforces owner on `DELETE` |
| 27 | `collection_items` | `0005` | Planned / Private+Public | via `collections.student_uid` | E+F | 1 | None | `S, I, U, D` | **SB-CRIT-04:** `FOR ALL` `USING` allows `c.visibility = 'public'` -> **any authenticated user can `DELETE` items from another user's public collection** |
| 28 | `campaigns` | `0006` | Planned / Tenant | `organization_id`, `created_by_uid` | E+F | 2 | None | `S, I, U, D` | `campaigns_write_policy` properly restricts writes to `owner`/`admin`/`editor` & `super_admin`/`admin` |
| 29 | `campaign_opportunities` | `0006` | Planned / Tenant | via `campaigns.organization_id` | E+F | 1 | None | `S, I, U, D` | **SB-CRIT-04:** `FOR ALL` `USING` lets org `viewer` & `support_readonly` `DELETE` |
| 30 | `opportunity_submissions` | `0006` | Planned / Tenant | `organization_id`, `submitted_by_uid`, `reviewed_by_uid` | E+F | 3 | None | `S, I, U, D` | **SB-LOW-03:** Organizer update doesn't lock `published_opportunity_id`; `submitted_by_uid` unvalidated on insert |
| 31 | `submission_review_history` | `0006` | Planned / Audit | `actor_uid`, via `opportunity_submissions` | E+F | 2 | None | `S, I, U, D` | **SB-HIGH-04:** Org `editor` can `INSERT` forged review history (`actor_uid`, `actor_role = 'moderator'`) |
| 32 | `platform_admins` | `0007` | Dual / AuthZ Critical | `firebase_uid`, `email`, `granted_by_uid` | E+F | 2 | None | `S, I, U, D` | **SB-HIGH-01 parity note:** `super_admin` can self-revoke/delete last `super_admin` in SQL (no trigger/last-admin guard) |
| 33 | `moderation_queue` | `0007` | Planned / Internal Admin | `organization_id`, `assigned_admin_uid` | E+F | 2 | None | `S, I, U, D` | Clean admin separation (`support_readonly` excluded from write `FOR ALL`) |
| 34 | `moderation_decisions` | `0007` | Planned / Internal Audit | `reviewer_uid` | E+F | 2 | None | `S, I, U, D` | `reviewer_uid` not pinned to `app_current_firebase_uid()` on `INSERT` |
| 35 | `admin_audit_events` | `0007` | Dual / Security Audit | `actor_uid`, `actor_email` | E+F | 2 | None | `S, I` (`U,D` revoked) | **SB-HIGH-04 / SB-LOW-01:** `moderator`/`verification_reviewer` can `INSERT` forged `super_admin` audit rows; trigger anonymization gap |
| 36 | `organization_audit_events` | `0007` | Dual / Tenant Audit | `organization_id`, `actor_uid` | E+F | 2 | None | `S, I` (`U,D` revoked) | **SB-HIGH-04 / SB-LOW-01:** Org `editor` can `INSERT` forged audit rows (`actor_role = 'owner'`); trigger anonymization gap |
| 37 | `analytics_events` | `0008` | Planned / Telemetry+Actor | `actor_uid`, `organization_id` | E+F | 3 | `S, I` (`0019`) | `S, I, U, D` (`0009`+`0019`) | **SB-HIGH-02:** `0019` `p_analytics_events_insert_all` `WITH CHECK (TRUE)` lets `anon`/`authenticated` spoof `actor_uid` & `actor_type` |
| 38 | `analytics_daily_aggregates` | `0008` | Planned / Aggregated | `organization_id` | E+F | 1 | None | `S, I, U, D` | `I,U,D` fail closed (SELECT-only policy), though `I,U,D` shouldn't be granted |
| 39 | `organization_analytics` | `0008` | Planned / Tenant Metrics | `organization_id` | E+F | 1 | None | `S, I, U, D` | `I,U,D` fail closed; over-broad grants |
| 40 | `notification_outbox` | `0008` | Planned / PII+Tokens | `recipient_uid`, `recipient_email` | E+F | 1 | None | `S, I, U, D` | `SELECT`-only; exposes internal delivery metadata to recipient/admin, `I,U,D` over-granted |
| 41 | `notification_delivery_attempts` | `0008` | Planned / Internal Ops | None | E+F | 1 | None | `S, I, U, D` | Admin SELECT-only; `I,U,D` over-granted |
| 42 | `worker_runs` | `0008` | Planned / Internal Ops | None | E+F | 1 | None | `S, I, U, D` | Admin SELECT-only; `I,U,D` over-granted |
| 43 | `worker_dead_letters` | `0008` | Planned / Internal Ops | None | E+F | 1 | None | `S, I, U, D` | Admin SELECT-only; `I,U,D` over-granted |
| 44 | `scheduled_tasks` | `0008` | Planned / Internal Ops | None | E+F | 1 | None | `S, I, U, D` | Admin SELECT-only; `I,U,D` over-granted |
| 45 | `user_identity_links` | `0011` | **Active** / Auth Identity | `supabase_user_id`, `firebase_uid`, `verified_email` | E+F | 1 | None | `S` | **SB-MED-04:** `SELECT` granted to `authenticated` exposes `verified_email` / bridge metadata via PostgREST |
| 46 | `auth_session_records` | `0011` | **Active** / Token Hashes | `firebase_uid`, `supabase_user_id` | E+F | 1 | None (`0022`) | None (`0022` revoked table+col) | **SB-MED-04:** `0022` not in `ORDERED_SQL_MIGRATION_FILES`; stale policy `auth_session_records_select_self_or_admin` remains defined |
| 47 | `source_connector_configs` | `0012` | Planned / Internal Secrets | None (`headers_policy`, `auth_mode`) | E+F | 2 | `S, I, U, D` | `S, I, U, D` | **SB-CRIT-04 / SB-MED-03:** `anon` granted DML; `FOR ALL` lets `verification_reviewer` `DELETE` |
| 48 | `source_sync_jobs` | `0012` | Planned / Internal Ops | `triggered_by_uid` | E+F | 2 | `S, I, U, D` | `S, I, U, D` | **SB-CRIT-04 / SB-MED-03:** `anon` granted DML; `FOR ALL` lets `verification_reviewer` & `support_readonly` `DELETE` |
| 49 | `source_sync_checkpoints` | `0012` | Planned / Internal Ops | None | E+F | 2 | `S, I, U, D` | `S, I, U, D` | **SB-CRIT-04 / SB-MED-03:** `anon` granted DML; `FOR ALL` lets `moderator` & `support_readonly` `DELETE` |
| 50 | `source_raw_records` | `0012` | Planned / Internal Ops | None | E+F | 2 | `S, I, U, D` | `S, I, U, D` | **SB-CRIT-04 / SB-MED-03:** `anon` granted DML; `FOR ALL` lets `verification_reviewer` & `support_readonly` `DELETE` |
| 51 | `opportunity_provenance` | `0012` | Planned / Audit+Notes | `verified_by_uid`, `reviewer_notes` | E+F | 3 | `S, I, U, D` | `S, I, U, D` | **SB-HIGH-05 / SB-MED-03:** `anon` `SELECT` exposes `reviewer_notes`, `verified_by_uid`, `field_evidence_json`; `anon` granted DML |
| 52 | `ingestion_review_items` | `0012` | Planned / Internal Ops | `reviewer_uid` | E+F | 2 | `S, I, U, D` | `S, I, U, D` | **SB-CRIT-04 / SB-MED-03:** `anon` granted DML; `FOR ALL` lets `support_readonly` `DELETE` |
| 53 | `source_audit_history` | `0012` | Planned / Internal Audit | `actor_uid`, `actor_email` | E+F | 3 | `S, I, U, D` | `S, I, U, D` | **SB-HIGH-04 / SB-MED-03:** `anon` granted DML; `moderator`/`verification_reviewer` can forge `actor_uid`/`actor_email` |
| 54 | `source_extraction_cache` | `0013` | Planned / Internal AI | None | E+F | 2 | `S, I, U, D` | `S, I, U, D` | **SB-CRIT-04 / SB-MED-03:** `anon` granted DML; `FOR ALL` lets `verification_reviewer` & `support_readonly` `DELETE` |
| 55 | `opportunity_cross_source_links` | `0013` | Planned / Public+Ops | None | E+F | 3 | `S, I, U, D` | `S, I, U, D` | **SB-HIGH-05 / SB-MED-03:** `anon` `SELECT` exposes `raw_record_id`, `discrepancies_json`; `anon` granted DML |
| 56 | `opportunity_link_verifications` | `0014` | Planned / Internal Ops | None | E+F | 2 | `S, I, U, D` | `S, I, U, D` | **SB-CRIT-04 / SB-MED-03:** `anon` granted DML; `FOR ALL` lets `support_readonly` `DELETE` |
| 57 | `opportunity_quality_assessments` | `0014` | Planned / Internal Ops | None | E+F | 2 | `S, I, U, D` | `S, I, U, D` | **SB-CRIT-04 / SB-MED-03:** `anon` granted DML; `FOR ALL` lets `support_readonly` `DELETE` |
| 58 | `student_eligibility_evaluations` | `0015` | Planned / Private Student | `student_uid` | E+F | 2 | `S, I, U, D` | `S, I, U, D` | **SB-MED-03 / SB-MED-05:** `anon` granted DML; missing `is_active_student_account()` check |
| 59 | `student_notifications` | `0016` | Planned / Private Student | `student_uid` | E+F | 2 | `S, I, U, D` | `S, I, U, D` | **SB-MED-03 / SB-MED-05:** `anon` granted DML; missing `is_active_student_account()` check |
| 60 | `student_channel_consents` | `0018` | Planned / Private Student | `student_uid` | E+F | 2 | `S, I, U, D` | `S, I, U, D` | **SB-MED-03 / SB-MED-05:** `anon` granted DML; missing `is_active_student_account()` check |
| 61 | `student_push_subscriptions` | `0018` | Planned / Private Keys | `student_uid`, `p256dh_key`, `auth_key` | E+F | 2 | `S, I, U, D` | `S, I, U, D` | **SB-MED-03 / SB-MED-05:** `anon` granted DML (push encryption secrets); missing `is_active_student_account()` check |
| 62 | `notification_webhook_logs` | `0018` | Planned / Webhook PII | None (`payload`) | E+F | 1 | `S, I, U, D` | `S, I, U, D` | **SB-MED-03:** `anon`/`authenticated` granted DML (mitigated only by `service_role`-only policy) |
| 63 | `ingestion_health_logs` | `0019` | Planned / Internal Ops | None | E+F | 1 | None (explicit; policy `TO PUBLIC`) | `ALL` | **SB-CRIT-01:** Uses `profiles.primary_role = 'admin'` & implicit `TO PUBLIC` |
| 64 | `system_health_snapshots` | `0019` | Planned / Internal Ops | None | E+F | 1 | None (explicit; policy `TO PUBLIC`) | `ALL` | **SB-CRIT-01:** Uses `profiles.primary_role = 'admin'` & implicit `TO PUBLIC` |
| 65 | `student_subscriptions` | `0020` | Planned / Billing PII | `student_uid` | E+F | 2 | None (explicit; policy `TO PUBLIC`) | `ALL` | **SB-CRIT-01 / SB-MED-05:** Uses `profiles.primary_role = 'admin'`, `TO PUBLIC`, omits `is_active_student_account()` |
| 66 | `organization_subscriptions` | `0020` | Planned / Billing PII | `organization_id` | E+F | **0** | None | `ALL` | **SB-MED-03:** `0` policies (inaccessible to `authenticated` despite `GRANT ALL`) |
| 67 | `sponsored_placements` | `0020` | Planned / Commercial | `organization_id` | E+F | 2 | `S` (policy `TO PUBLIC`) | `ALL` | **SB-CRIT-01 / SB-HIGH-05 / SB-LOW-02:** `profiles.primary_role = 'admin'`, `TO PUBLIC`, exposes counters/notes, misses `starts_at`/`ends_at` bounds |
| 68 | `pricing_experiments` | `0020` | Planned / Commercial | None | E+F | 1 | None (explicit; policy `TO PUBLIC`) | `ALL` | **SB-CRIT-01:** Uses `profiles.primary_role = 'admin'` & implicit `TO PUBLIC` |

### 3.2 Views Inventory

- **Verified Count:** **0** views (`CREATE VIEW` / `CREATE MATERIALIZED VIEW` = `0` across all `22` migrations).
- Note: Because `0` public views exist, public browsing queries against `organizations`, `opportunity_freshness`, `opportunity_provenance`, and `opportunity_cross_source_links` currently grant direct `SELECT` on full tables to `anon` (see **SB-HIGH-05**).

### 3.3 Functions & RPCs Inventory (All 12 Unique Functions / 13 Definitions)

| # | Function Signature | Origin | Security Mode | `search_path` | `EXECUTE` Grants / Revokes | Audit Assessment |
|---:|---|---|---|---|---|---|
| 1 | `public.app_current_firebase_uid()` | `0001` (replaced `0011`) | `INVOKER` | **UNSET** | Default `PUBLIC` (`no REVOKE`) | **SB-HIGH-03 / SB-MED-02:** Unmapped UUID `jwt_sub` fallback; omits `email_verified` & `auth_session_records` check; mutable `search_path` |
| 2 | `public.app_current_user_email()` | `0001` | `INVOKER` | **UNSET** | Default `PUBLIC` (`no REVOKE`) | **SB-CRIT-03 / SB-MED-02:** Trusts unverified JWT `email` claim; mutable `search_path` |
| 3 | `public.trigger_set_updated_at()` | `0001` | `INVOKER` | **UNSET** | Default `PUBLIC` (`no REVOKE`) | **SB-MED-02:** Trigger missing `SET search_path = pg_catalog, public` |
| 4 | `public.trigger_prevent_audit_mutation()` | `0001` | `INVOKER` | **UNSET** | Default `PUBLIC` (`no REVOKE`) | **SB-MED-02 / SB-LOW-01:** Missing `search_path`; incomplete column immutability check during anonymization |
| 5 | `public.is_active_platform_admin(TEXT[])` | `0009` | **`DEFINER`** | `public` | Default `PUBLIC` (`no REVOKE`) | **SB-MED-02:** `search_path = public` (not `pg_catalog, public`); executable via PostgREST RPC by `anon`/`authenticated` |
| 6 | `public.is_active_org_member(TEXT, TEXT[])` | `0009` | **`DEFINER`** | `public` | Default `PUBLIC` (`no REVOKE`) | **SB-MED-02:** `search_path = public`; executable via PostgREST RPC |
| 7 | `public.is_active_student_account()` | `0009` | **`DEFINER`** | `public` | Default `PUBLIC` (`no REVOKE`) | **SB-MED-02:** `search_path = public`; executable via PostgREST RPC |
| 8 | `public.app_current_supabase_user_id()` | `0011` | `INVOKER` | **UNSET** | Default `PUBLIC` (`no REVOKE`) | **SB-MED-02:** Missing `SET search_path`; no `email_verified` check on JWT fallback |
| 9 | `public.resolve_firebase_uid_from_supabase_uuid(UUID)` | `0011` | **`DEFINER`** | `public` | Default `PUBLIC` (`no REVOKE`) | **SB-MED-02 (Important):** Executable by `PUBLIC`/`anon`/`authenticated` -> **allows any caller (including `anon`!) to map arbitrary `supabase_user_id` UUIDs to `firebase_uid` via `/rest/v1/rpc/resolve_firebase_uid_from_supabase_uuid`!** |
| 10 | `public.trigger_prevent_source_audit_mutation()` | `0012` | `INVOKER` | **UNSET** | Default `PUBLIC` (`no REVOKE`) | **SB-MED-02:** Trigger missing `SET search_path` |
| 11 | `public.eligibleiq_link_verified_identity(UUID, TEXT, TEXT, TEXT, TEXT)` | `0021` | `INVOKER` | `pg_catalog, public` | `REVOKE ALL FROM PUBLIC, anon, authenticated; GRANT TO service_role;` | **Hardened in `0021`:** Proper locking (`SHARE ROW EXCLUSIVE`), verified email/status checks, restricted to `service_role`; note hardcoded `'student'` role return (**SB-MED-04**) |
| 12 | `public.eligibleiq_create_auth_session(TEXT, TEXT, UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT)` | `0021` | `INVOKER` | `pg_catalog, public` | `REVOKE ALL FROM PUBLIC, anon, authenticated; GRANT TO service_role;` | **Hardened in `0021`:** `FOR UPDATE` rotation check + `service_role`-only; missing non-empty hash/expiry validation (**SB-MED-04**) |

---

## 4. RLS Policy Distribution & `FOR ALL` Audit Summary

- **Migrations defining policies:** `0009` (`75`), `0011` (`2`), `0012` (`10` static + `7` dynamic `service_role_all`), `0013` (`5`), `0014` (`4`), `0015` (`2`), `0016` (`2`), `0018` (`5`), `0019` (`3`), `0020` (`5`) = **120 policies**.
- **Systemic `FOR ALL` + `USING` Anti-Pattern:** In PostgreSQL, a `FOR ALL` policy's `USING` predicate governs `SELECT`, `UPDATE`, **and `DELETE`**, whereas `WITH CHECK` governs only `INSERT` and `UPDATE`. Whenever a `FOR ALL` policy widens `USING` for read-only roles (e.g., `support_readonly`, org `viewer`, `public` visibility, or invitee email) while narrowing `WITH CHECK`, **those read-only or external roles inherit `DELETE` permission** wherever table-level `DELETE` is granted. This affects **14+ tables** (see **SB-CRIT-04** and **SB-CRIT-03**).
- **Missing `TO` Role Scope:** All **8** policies in `0019` and `0020` omit `TO <role>`, defaulting to `TO PUBLIC`.

---

## 5. Prioritized Security Findings & Remediation Specifications

### Critical Severity Findings (`4`)

#### `SB-CRIT-01` — `profiles.primary_role = 'admin'` Privilege Escalation & `TO PUBLIC` Policies (`0019`, `0020`)
- **Affected Objects:** `public.ingestion_health_logs` (`p_ingestion_health_admin`), `public.system_health_snapshots` (`p_system_health_admin`), `public.student_subscriptions` (`p_student_subscriptions_owner`, `p_student_subscriptions_admin`), `public.sponsored_placements` (`p_sponsored_placements_admin`, `p_sponsored_placements_read_all`), `public.pricing_experiments` (`p_pricing_experiments_admin`), `public.analytics_events` (`p_analytics_events_insert_all`).
- **Evidence:** `0019_first_party_analytics_and_monitoring.sql:126-152` and `0020_monetization_plans_and_entitlements.sql:112-163` use `EXISTS (SELECT 1 FROM public.profiles p WHERE p.firebase_uid = public.app_current_firebase_uid() AND p.primary_role = 'admin')` and omit `TO authenticated`.
- **Security Impact:** Completely bypasses the authoritative `public.platform_admins` registry (`status = 'active'` revocation, `admin_role` granularity), fails to require `account_status = 'active'` or `email_verified = TRUE`, and evaluates admin policies for `PUBLIC` (`anon` included).
- **Recommended Fix (`01B.05C.02`):** Drop and recreate all 7 admin/owner/read policies with explicit `TO authenticated` (or `TO anon, authenticated` only on public placement reads) and replace `profiles.primary_role = 'admin'` with `public.is_active_platform_admin(...)` scoped to appropriate admin roles.
- **Compatibility Notes:** Preserves legitimate active platform admins registered in `platform_admins`; callers relying solely on unmigrated `profiles.primary_role = 'admin'` must exist in `platform_admins`.
- **Required Regression Tests:** PGlite/PostgreSQL RLS tests proving revoked or `profiles.primary_role = 'admin'`-only accounts are denied all reads/writes on `0019`/`0020` admin tables, and `anon` cannot invoke admin/owner policies.

#### `SB-CRIT-02` — Self-Editable `email` & `email_verified` on `public.profiles` (`0009`)
- **Affected Objects:** `public.profiles` (`profiles_insert_self_policy`, `profiles_update_self_policy` in `0009_rls_policies.sql:197-221`; `GRANT UPDATE ON public.profiles TO authenticated` in `0009:139`).
- **Evidence:** `profiles_update_self_policy` checks only `primary_role IN ('student', 'organizer') AND account_status = 'active'`; `profiles_insert_self_policy` does not constrain `email` or `email_verified`.
- **Security Impact:** Any `authenticated` user executing direct PostgREST/SQL writes can set `email_verified = TRUE` and overwrite `email` to another user's address (creating identity/email collision DoS on `UNIQUE(email)` or poisoning any downstream email-match check).
- **Recommended Fix (`01B.05C.02`):** Restrict `authenticated` `UPDATE` privileges on `public.profiles` via column-level grants (excluding `firebase_uid`, `email`, `email_verified`, `primary_role`, `account_status`) or enforce an immutable-column trigger + disallow self `UPDATE`/`INSERT` from setting `email_verified = TRUE` unless `service_role` / verified JWT email match. Even better: align with Firestore authority (`01B.05A`) by restricting browser `profiles` mutations or confining self-update to safe profile display/academic columns.
- **Compatibility Notes:** Application runtime already creates/updates `profiles` via `service_role` (`eligibleiq_link_verified_identity` in `0021`); verify test suite `ProfilesRepository.upsertSelfProfile` expectations before restricting columns.
- **Required Regression Tests:** Positive test for updating `display_name`/`institution_name`; negative tests proving `authenticated` user cannot change `email`, `email_verified`, `primary_role`, or `account_status`.

#### `SB-CRIT-03` — Unverified JWT Email Matching & Cross-User Invitation Deletion (`0001`, `0009`)
- **Affected Objects:** `public.app_current_user_email()` (`0001_initial_schema.sql:65-94`), `public.organization_invitations` (`org_invitations_policy` in `0009_rls_policies.sql:450-461`; `GRANT SELECT, INSERT, UPDATE, DELETE` in `0009:146`).
- **Evidence:** `app_current_user_email()` returns `request.jwt.claims::jsonb ->> 'email'` without checking `email_verified = true` / `email_confirmed_at`. `org_invitations_policy` uses `FOR ALL TO authenticated` with `USING (... OR lower(invited_email) = lower(coalesce(public.app_current_user_email(), '')))`.
- **Security Impact:** (1) An attacker holding an unverified-email JWT matching a pending invite can read the invitation including `token_hash`; (2) Because `FOR ALL` applies `USING` to `DELETE`, any invitee (or unverified-email match, or `support_readonly` admin) can `DELETE` the invitation record outright.
- **Recommended Fix (`01B.05C.02`):** Harden `app_current_user_email()` to require `(jwt_claims::jsonb ->> 'email_verified')::boolean IS TRUE` (or `email_confirmed_at IS NOT NULL`) when reading JWT claims; split `org_invitations_policy` into separate `SELECT` (owner/admin/platform admin, or verified-email invitee with `status = 'pending'`), `INSERT`/`UPDATE` (owner/admin/super_admin/admin only), and `DELETE` (restricted strictly to org `owner`/`admin` or `super_admin`/`admin`, or `service_role`). Restrict `token_hash` column visibility if queried via PostgREST.
- **Compatibility Notes:** Server-side `organization-access.ts` uses `service_role` / Firestore, so backend invitation acceptance is unaffected.
- **Required Regression Tests:** Unverified JWT with matching `invited_email` denied `SELECT`/`DELETE`; verified invitee allowed `SELECT` on own pending invitation (without `DELETE`), and denied `DELETE` by invitee or `support_readonly`.

#### `SB-CRIT-04` — Cross-User `DELETE` on Public `collection_items` & Systemic `FOR ALL` `DELETE` Privilege Escalation (`0009`, `0012`, `0013`, `0014`)
- **Affected Objects:**
  - `public.collection_items` (`collection_items_policy`, `0009:366-387`) — allows **any authenticated user** to `DELETE` items belonging to any `visibility = 'public'` collection.
  - `public.opportunity_sources` (`0009:685-695`) & `public.campaign_opportunities` (`0009:734-756`) — allow org `viewer` and `support_readonly` to `DELETE`.
  - `public.user_preferences` (`0009:224-233`), `user_notification_preferences` (`0009:236-245`), `applications` (`0009:284-293`), `application_status_history` (`0009:295-304`), `application_notes` (`0009:306-315`), `application_reminders` (`0009:317-326`), `saved_opportunities` (`0009:328-337`) — allow `support_readonly` to `DELETE` student records.
  - `public.source_connector_configs` (`0012:418-422`), `source_sync_jobs` (`0012:424-428`), `source_sync_checkpoints` (`0012:430-434`), `source_raw_records` (`0012:436-440`), `ingestion_review_items` (`0012:442-446`), `source_extraction_cache` (`0013:104-108`), `opportunity_link_verifications` (`0014:133-139`), `opportunity_quality_assessments` (`0014:141-147`) — allow `support_readonly` / `verification_reviewer` / `moderator` to `DELETE` internal records even though `WITH CHECK` excludes them from writes.
- **Evidence:** Every cited policy uses `FOR ALL` with a broader `USING` predicate than `WITH CHECK` (or none restricted for `DELETE`), paired with `GRANT SELECT, INSERT, UPDATE, DELETE`.
- **Security Impact:** Arbitrary cross-user destruction of public curated collections (`collection_items`) and privilege escalation to destructive `DELETE` by read-only (`support_readonly`, `viewer`) roles across 14+ tables.
- **Recommended Fix (`01B.05C.02`):** Replace every affected `FOR ALL` policy with explicit per-command policies (`FOR SELECT`, `FOR INSERT`, `FOR UPDATE`, `FOR DELETE`) so read predicates (`c.visibility = 'public'`, `support_readonly`, `viewer`) apply strictly to `FOR SELECT`.
- **Compatibility Notes:** Zero breaking impact on valid readers or writers; immediately enforces intended read-only semantics.
- **Required Regression Tests:** Negative `DELETE` tests for another student on public `collection_items`, org `viewer` on `opportunity_sources` and `campaign_opportunities`, and `support_readonly` across student and ingestion tables.

---

### High Severity Findings (`5`)

#### `SB-HIGH-01` — `organization_memberships` Owner Privilege Escalation & Last-Owner Deletion (`0009`)
- **Affected Objects:** `public.organization_memberships` (`org_memberships_write_policy`, `0009_rls_policies.sql:437-447`), `public.platform_admins` (`0009:833-837`).
- **Evidence:** `org_memberships_write_policy` grants `is_active_org_member(organization_id, ARRAY['owner', 'admin'])` unrestricted `FOR ALL` (`INSERT`, `UPDATE`, `DELETE`) across all memberships of the organization, including `org_role = 'owner'` and their own row.
- **Security Impact:** An org `admin` can promote themselves or an accomplice to `'owner'`, demote/revoke/delete legitimate owners, or delete the **last active owner** of an organization (violating invariants enforced in Firestore/TypeScript).
- **Recommended Fix (`01B.05C.02`):** Split `org_memberships_write_policy` into explicit `INSERT`, `UPDATE`, `DELETE` policies: disallow non-`owner` org members (`admin`) from creating, updating, or deleting `'owner'` or `'admin'` memberships (`org_role IN ('editor', 'viewer')` only unless caller is org `'owner'` or platform `super_admin`/`admin`), block self-role-escalation, and add a `BEFORE UPDATE OR DELETE` trigger preventing removal/demotion of the last active `'owner'` in an organization (and analogous last-`super_admin` trigger on `platform_admins`).
- **Compatibility Notes:** Aligns PostgreSQL invariants directly with `lib/organizations/organization-engine.ts` and `lib/backend/auth/admin-role-registry.ts`.
- **Required Regression Tests:** `org_admin` rejected promoting self to `owner` or modifying/deleting an `owner`; deleting/demoting last `owner` rejected by database trigger.

#### `SB-HIGH-02` — `analytics_events` Unauthenticated / Arbitrary `actor_uid` Spoofing (`0019` overriding `0009`)
- **Affected Objects:** `public.analytics_events` (`p_analytics_events_insert_all`, `0019_first_party_analytics_and_monitoring.sql:149-155`; `analytics_events_insert_policy`, `0009:905-910`).
- **Evidence:** `0019:150-152` adds `CREATE POLICY p_analytics_events_insert_all ON public.analytics_events FOR INSERT WITH CHECK (TRUE);` (no `TO` clause -> `TO PUBLIC`) alongside `GRANT SELECT, INSERT ON public.analytics_events TO anon, authenticated;` (`0019:155`).
- **Security Impact:** Permissive `INSERT` policies combine via `OR`, rendering `0009`'s `actor_uid IS NULL OR actor_uid = app_current_firebase_uid()` completely dead. Any `anon` or malicious `authenticated` client can insert forged `actor_uid`, `actor_type = 'admin'`, `is_anonymous = FALSE`, and fake `organization_id` metrics.
- **Recommended Fix (`01B.05C.02`):** Drop `p_analytics_events_insert_all` and `REVOKE SELECT ON public.analytics_events FROM anon`; require `anon` inserts (if permitted at all) to enforce `actor_uid IS NULL AND is_anonymous = TRUE AND actor_type = 'guest'`, and `authenticated` inserts to enforce `(actor_uid IS NULL OR actor_uid = public.app_current_firebase_uid()) AND actor_type IN ('guest', 'student', 'organization')`. Prefer server-side `service_role` ingestion for analytics events.
- **Compatibility Notes:** Server API routes write analytics safely; browser direct inserts with spoofed UIDs are blocked.
- **Required Regression Tests:** `anon` cannot insert `actor_uid IS NOT NULL` or `SELECT` from `analytics_events`; authenticated student A cannot insert `actor_uid = student_B` or `actor_type = 'admin'`.

#### `SB-HIGH-03` — `app_current_firebase_uid()` Unmapped UUID Fallback & Unverified JWT Claims (`0011`)
- **Affected Objects:** `public.app_current_firebase_uid()` (`0011_supabase_auth_identity_bridge.sql:119-174`), `public.app_current_supabase_user_id()` (`0011:68-101`).
- **Evidence:** Lines `158-166` of `0011` extract `jwt_sub` from `request.jwt.claims` without checking `email_verified` or active session state, and if a Supabase UUID is not found in `user_identity_links`, line `165` falls back to `RETURN jwt_sub;`.
- **Security Impact:** If a direct Supabase client issues PostgREST queries before identity bridging completes—or with an unverified/suspended Supabase session—`app_current_firebase_uid()` returns the raw UUID string instead of `NULL`, allowing policies checking `student_uid = app_current_firebase_uid()` or `firebase_uid = app_current_firebase_uid()` to treat an unbridged UUID as a valid canonical `firebase_uid`.
- **Recommended Fix (`01B.05C.02`):** In JWT-claims mode, require verified email (`email_verified = true` / `email_confirmed_at` present when present in claims) and return `NULL` (fail closed) whenever a UUID `sub` has no active `email_verified = TRUE` row in `public.user_identity_links` rather than returning the unmapped UUID string.
- **Compatibility Notes:** Legacy Firebase UIDs (non-UUID strings) in `app.current_firebase_uid` or Firebase custom-auth JWTs remain unaffected; server-side `service_role` RPCs handle initial creation of `user_identity_links`.
- **Required Regression Tests:** Unlinked Supabase UUID JWT receives `NULL` from `app_current_firebase_uid()` and cannot insert/select `profiles` or `applications`; linked verified UUID resolves canonical `firebase_uid`.

#### `SB-HIGH-04` — Client-Forged Audit Events, Review History & Fake Deletion Jobs (`0009`, `0012`)
- **Affected Objects:** `public.admin_audit_events` (`0009:878-883`), `public.organization_audit_events` (`0009:893-899`), `public.source_audit_history` (`0012:453-456`), `public.submission_review_history` (`0009:806-819`), `public.organization_activity_events` (`0009:520-526`), `public.account_deletion_jobs` (`0009:272-277`).
- **Evidence:**
  - `admin_audit_events_insert_policy` allows `moderator`/`verification_reviewer` to `INSERT` any `actor_uid`, `actor_email`, `actor_role = 'super_admin'`, and `action`.
  - `organization_audit_events_insert_policy` and `submission_review_history_insert_policy` allow org `editor` to `INSERT` rows with forged `actor_uid` and `actor_role = 'owner'` or `'moderator'`.
  - `account_deletion_jobs_insert_policy` allows any `authenticated` user to `INSERT` rows with `status = 'completed'` or spoofed `user_email`.
- **Security Impact:** Malicious insiders or compromised client tokens can pollute immutable audit logs (which cannot later be deleted or updated due to `trigger_prevent_audit_mutation`) or fabricate account-deletion completion records.
- **Recommended Fix (`01B.05C.02`):** Revoke `INSERT` on `admin_audit_events`, `organization_audit_events`, `source_audit_history`, `submission_review_history`, and `account_deletion_jobs` from `anon` and `authenticated` (make them `service_role` / server-RPC / trigger-written only), matching `firestore.rules` where client writes to audit logs and `accountDeletionJobs` are unconditionally denied.
- **Compatibility Notes:** Requires `lib/database/repositories/index.ts` or server workflows to write audit records using `service_role` context (already standard in `01B.03` & `01B.04`).
- **Required Regression Tests:** `authenticated` (including org `owner`/`editor`, `moderator`, `student`) denied direct `INSERT` into audit tables and `account_deletion_jobs`; `service_role` succeeds.

#### `SB-HIGH-05` — Unauthenticated `anon` Exposure of PII & Internal Metadata on Public Tables (`0009`, `0012`, `0013`, `0020`)
- **Affected Objects:** `public.organizations` (`0009:134, 394-400`), `public.opportunity_freshness` (`0009:133, 672-677`), `public.opportunity_provenance` (`0012:459-470`, `0013:11-17`), `public.opportunity_cross_source_links` (`0013:110-121`), `public.sponsored_placements` (`0020:136-140, 167`).
- **Evidence:** Full-table `GRANT SELECT ... TO anon` exposes sensitive/operational columns to any unauthenticated PostgREST query:
  - `organizations`: `contact_email`, `legal_name`, `created_by_uid`, `verified_by_uid`
  - `opportunity_freshness`: `source_http_status`, `content_hash`, `consecutive_failures`, `last_error`
  - `opportunity_provenance`: `reviewer_notes`, `verified_by_uid`, `extraction_prompt_version`, `validation_issues_json`
  - `opportunity_cross_source_links`: `raw_record_id`, `discrepancies_json`, `requires_moderator_review`
  - `sponsored_placements`: `disclosure_notes`, `impressions_count`, `clicks_count`, `campaign_id`
- **Security Impact:** Information disclosure of organizer contact emails, internal reviewer UIDs/notes, crawler error diagnostics, and ad impression metrics to unauthenticated scrapers.
- **Recommended Fix (`01B.05C.02`):** Create narrow public projection `VIEW`s (with `security_invoker = true` and excluding PII/internal columns) OR column-level `SELECT` grants for `anon`, and revoke full-table `SELECT` from `anon` on `opportunity_freshness`, `opportunity_provenance`, `opportunity_cross_source_links`, and sensitive columns of `organizations` and `sponsored_placements`.
- **Compatibility Notes:** Preserve `id, slug, name, org_type, website_url, official_email_domain, description, verification_status` in public directory projections so public discovery remains functional.
- **Required Regression Tests:** `anon` cannot `SELECT contact_email`, `created_by_uid` from `organizations` or internal `reviewer_notes` / `last_error` from provenance/freshness tables; public fields remain readable.

---

### Medium Severity Findings (`5`)

#### `SB-MED-01` — `public.schema_migrations` Has RLS Disabled (`0001`)
- **Affected Objects:** `public.schema_migrations` (`0001_initial_schema.sql:22-28`).
- **Evidence:** Never included in `0009` `all_tables` or any `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` statement.
- **Security Impact:** Fails the `rlsEnabledOnAllTables` invariant (`env.ts:679` claims `true`) and exposes migration versions/checksums if `public` default grants or PostgREST introspection expose the table.
- **Recommended Fix (`01B.05C.02`):** Enable + force RLS on `public.schema_migrations`, revoke all privileges from `PUBLIC, anon, authenticated`, and grant `ALL` solely to `service_role`.
- **Compatibility Notes:** Keep in mind `migration-runner.ts` runs as DB owner / `service_role` in tests.
- **Required Regression Tests:** Verify `pg_class.relrowsecurity AND relforcerowsecurity` is `TRUE` for all 68 tables including `schema_migrations`, and `anon`/`authenticated` `SELECT` fails.

#### `SB-MED-02` — Unrevoked `PUBLIC` Function `EXECUTE` & Mutable `search_path` (`0001`, `0009`, `0011`, `0012`)
- **Affected Objects:** All 10 functions prior to `0021`, notably `SECURITY DEFINER` `resolve_firebase_uid_from_supabase_uuid(UUID)` (`0011:106-117`), `is_active_platform_admin`, `is_active_org_member`, `is_active_student_account` (`0009:11-57`), and 6 `INVOKER` helpers/triggers (`app_current_firebase_uid`, `app_current_user_email`, `app_current_supabase_user_id`, `trigger_set_updated_at`, `trigger_prevent_audit_mutation`, `trigger_prevent_source_audit_mutation`).
- **Evidence:** None of the 10 functions have `REVOKE ALL ON FUNCTION ... FROM PUBLIC`; the 6 `INVOKER` functions omit `SET search_path`; the 4 `DEFINER` functions use `SET search_path = public` instead of `SET search_path = pg_catalog, public`.
- **Security Impact:** Any `anon` caller via `/rest/v1/rpc/resolve_firebase_uid_from_supabase_uuid` can enumerate `supabase_user_id -> firebase_uid` mappings; mutable `search_path` exposes `INVOKER` / trigger functions to search-path shadowing if any non-`pg_catalog` schema is writable.
- **Recommended Fix (`01B.05C.02`):** Set `SET search_path = pg_catalog, public` on all 12 functions; `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon, authenticated` on triggers and `resolve_firebase_uid_from_supabase_uuid` (granting `resolve_firebase_uid_from_supabase_uuid` only as needed internally via `DEFINER` `app_current_firebase_uid`, `authenticated` not needing direct RPC access, or `REVOKE EXECUTE ... FROM anon`).
- **Compatibility Notes:** RLS policies running as `authenticated` invoke `app_current_firebase_uid()` and `is_active_*()` during policy evaluation, so `authenticated` (not `anon` on admin/student helpers) needs `EXECUTE` only on RLS predicate functions actually called by `anon`/`authenticated` policies, while trigger functions and `resolve_firebase_uid_from_supabase_uuid` can be locked down.
- **Required Regression Tests:** Verify `anon` cannot call `resolve_firebase_uid_from_supabase_uuid` via RPC and every function has `proconfig` containing `search_path`.

#### `SB-MED-03` — Over-Permissive Base Table Grants & Policy-less `organization_subscriptions` (`0012`–`0016`, `0018`, `0020`)
- **Affected Objects:** `16` tables across `0012` (`7`), `0013` (`2`), `0014` (`2`), `0015` (`1`), `0016` (`1`), `0018` (`3`) granted `SELECT, INSERT, UPDATE, DELETE` to `anon, authenticated, service_role`; `organization_subscriptions` (`0020:101-102, 169`) with RLS enabled/forced and `0` policies; `student_subscriptions`, `sponsored_placements`, `pricing_experiments` (`0020:168-171`) and `ingestion_health_logs`, `system_health_snapshots` (`0019:156-157`) with `GRANT ALL TO authenticated`.
- **Evidence:** E.g., `GRANT SELECT, INSERT, UPDATE, DELETE ON public.notification_webhook_logs TO anon, authenticated, service_role` (`0018:113`) and `GRANT ALL ON public.organization_subscriptions TO authenticated` (`0020:169`) with zero policies on `organization_subscriptions`.
- **Security Impact:** Violates least-privilege defense-in-depth (any future policy mistake immediately exposes `anon` write access, as happened in `0019`); leaves `organization_subscriptions` completely unreadable to org owners/admins via RLS.
- **Recommended Fix (`01B.05C.02`):** `REVOKE ALL` from `anon` on all non-public tables (`source_*`, `ingestion_*`, `opportunity_link_*`, `opportunity_quality_*`, `student_*`, `notification_webhook_logs`); restrict `authenticated` privileges on read-only/admin tables; add explicit `SELECT` policy for active org `owner`/`admin` + `is_active_platform_admin` on `organization_subscriptions` (with writes restricted to `service_role` / super_admin). Also grant `INSERT, UPDATE, DELETE` to `authenticated` on `opportunity_categories` (`0009` granted only `SELECT`, contradicting `opportunity_categories_admin_write_policy`), or move category writes to `service_role`.
- **Compatibility Notes:** Preserves `service_role` full operational access across all background workers.
- **Required Regression Tests:** Verify `anon` lacks table-level DML privileges on all internal/student/admin tables; verify org `owner` can read own `organization_subscriptions` while other orgs/students get 0 rows.

#### `SB-MED-04` — Auth Ledger & Migration Manifest Drift (`database-config.ts`, `env.ts`, `0011`, `0021`, `0022`, `durable-auth-store.ts`)
- **Affected Objects:** `lib/database/database-config.ts:7-29`, `lib/backend/config/env.ts:679-681`, `lib/database/types/database-types.ts:31`, `0011:183, 199-206`, `0021:58-76`, `0022:1-18`, `lib/auth/durable-auth-store.ts`.
- **Evidence:**
  1. `ORDERED_SQL_MIGRATION_FILES` stops at `0021` (omits `0022_protect_auth_session_ledger.sql`), and `env.ts` hardcodes `migrationsCount: 21`, `tableCount: 47` (actual: `22` files, `68` tables).
  2. `0022` protects `auth_session_records`, leaving stale `auth_session_records_select_self_or_admin` (`0011:200-206`) in place and leaving `GRANT SELECT ON public.user_identity_links TO authenticated` (`0011:183`).
  3. `0021` `eligibleiq_create_auth_session` does not validate non-empty `p_id`, `p_access_hash`, `p_refresh_hash`, or `p_expires > now()`.
  4. `0021:58-59` and `durable-auth-store.ts` hardcode `effectiveRoles` as `primaryRole: 'student'`, ignoring `v_profile.primary_role` (`'organizer'`/`'admin'`).
- **Security Impact:** Test/local migration runner skips `0022` session-ledger hardening; `user_identity_links` remains directly queryable via PostgREST by `authenticated`; telemetry misreports schema posture.
- **Recommended Fix (`01B.05C.02`):** Add `0022` (and subsequent hardening migration) to `ORDERED_SQL_MIGRATION_FILES`; update `env.ts` counts dynamically or accurately; drop stale `auth_session_records_select_self_or_admin` and restrict `user_identity_links` direct `SELECT` if browser PostgREST does not require it; add non-empty/length/expiry checks in session creation RPC.
- **Compatibility Notes:** Check `inspectServerSession` / `resolveOrLinkUserIdentity` tests before modifying `effectiveRoles` handling so existing student-default expectations stay intact until organizer/admin cutover.
- **Required Regression Tests:** Verify `applyAllSqlMigrations` applies `0022`+ and `authenticated` cannot `SELECT` any column of `auth_session_records` (or `user_identity_links` once locked down).

#### `SB-MED-05` — Inconsistent `is_active_student_account()` Gating Across Later Student Tables (`0009`, `0015`, `0016`, `0018`, `0020`)
- **Affected Objects:** `student_eligibility_evaluations` (`0015:70-75`), `student_notifications` (`0016:71-76`), `student_channel_consents` (`0018:117-121`), `student_push_subscriptions` (`0018:132-136`), `student_subscriptions` (`0020:112-121`), `account_deletion_jobs` (`0009:272-277`).
- **Evidence:** Unlike `0009` student policies (`applications`, `user_preferences`, `collections`, etc.), none of these `0015`–`0020` policies verify `public.is_active_student_account()`.
- **Security Impact:** Suspended or `pending_deletion` accounts can still mutate notifications, consents, push endpoints, and cached eligibility rows if accessing PostgreSQL directly.
- **Recommended Fix (`01B.05C.02`):** Add `AND public.is_active_student_account()` to all `0015`/`0016`/`0018`/`0020` student write/read policies (consistent with `0009`).
- **Compatibility Notes:** Active accounts pass identically; suspended/deleted accounts fail closed.
- **Required Regression Tests:** Suspended student profile (`account_status = 'suspended'`) denied mutations on `student_notifications`, `student_eligibility_evaluations`, `student_channel_consents`, and `student_push_subscriptions`.

---

### Low Severity Findings (`3`)

#### `SB-LOW-01` — Incomplete Audit Anonymization Field Guard in `trigger_prevent_audit_mutation()` (`0001`)
- **Affected Objects:** `public.trigger_prevent_audit_mutation()` (`0001_initial_schema.sql:110-131`).
- **Evidence:** On `UPDATE` when `OLD.actor_uid IS NOT NULL AND NEW.actor_uid IS NULL`, the trigger validates equality only for `id`, `action`, `target_type`, `target_id`, `created_at` — omitting `actor_email`, `actor_role`, `reason`, `before_state`, `after_state`, `metadata` (or `organization_id` on `organization_audit_events`).
- **Security Impact:** Low in practice because `anon`/`authenticated` have `UPDATE` revoked (`0009:182`), but `service_role` anonymization updates lack full-row immutability enforcement.
- **Recommended Fix (`01B.05C.02`):** Verify all non-anonymized columns remain unchanged (`NEW.actor_email IS DISTINCT FROM OLD.actor_email` etc., or separate per-table immutability check).
- **Required Regression Tests:** Verify `service_role` attempting to change `before_state` or `action` during `actor_uid = NULL` anonymization raises exception.

#### `SB-LOW-02` — `sponsored_placements` Active Read Policy Ignores `starts_at`/`ends_at` Window (`0020`)
- **Affected Objects:** `public.sponsored_placements` (`p_sponsored_placements_read_all`, `0020:136-140`).
- **Evidence:** Policy checks only `USING (is_active = TRUE)`, ignoring `starts_at` and `ends_at` timestamps.
- **Security Impact:** Future-scheduled or expired sponsored placements flagged `is_active = TRUE` remain publicly queryable.
- **Recommended Fix (`01B.05C.02`):** Update policy `TO anon, authenticated` to require `is_active = TRUE AND starts_at <= NOW() AND ends_at >= NOW()` (and project only public columns).
- **Required Regression Tests:** Expired or future placement with `is_active = TRUE` hidden from `anon` and students.

#### `SB-LOW-03` — Mutable Moderation/Approval Fields & Split `opportunity_sources` Tenant Columns (`0004`, `0009`, `0012`)
- **Affected Objects:** `public.opportunities` (`opportunities_update_policy`, `0009:572-588`), `public.opportunity_submissions` (`opportunity_submissions_update_policy`, `0009:775-790`), `public.opportunity_sources` (`0004` `organization_id` vs `0012` `owner_organization_id`).
- **Evidence:** Organizer `UPDATE` policies constrain `status`/`is_verified`/`moderation_status`/`reviewed_by_uid`, but do not lock `approved_by_uid`, `verified_by_uid`, `published_at`, or `published_opportunity_id`, nor enforce `submitted_by_uid = app_current_firebase_uid()` on submission `INSERT`. Additionally, `opportunity_sources` defines both `organization_id` (`0004`) and `owner_organization_id` (`0012`).
- **Security Impact:** Organizers could overwrite attribution/publication references on drafts/submissions; dual org columns increase risk of inconsistent tenant policies.
- **Recommended Fix (`01B.05C.02`):** Enforce immutable moderation/verification attribution columns on organizer updates via trigger or policy check, validate `submitted_by_uid`/`created_by_uid` on insert, and unify/synchronize `opportunity_sources` tenant policies across `organization_id` and `owner_organization_id`.
- **Required Regression Tests:** Organizer `UPDATE` attempting to alter `approved_by_uid` or `published_opportunity_id` rejected.

---

## 6. Unverified Live Supabase Database Risks

Because this repository audit ran strictly offline without connecting to any hosted Supabase instance, the following live-database verification checks are **mandatory** before promoting `0021`/`0022` or any relational cutover:

1. **Applied Migration Drift:** Confirm which of `0001`–`0022` exist in the live database (`schema_migrations` / Supabase Dashboard) and compare checksums before applying pending files. Never mutate already-applied migrations; add strictly forward-only remediation migration `0023_*`.
2. **PostgreSQL Default Privileges (`pg_default_acl`) & Role Settings:** Verify in the hosted database whether Supabase's default schema/function grants (`ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public`) expose newly created tables, sequences, or RPCs to `anon` or `authenticated`.
3. **PostgREST Schema Exposure (`pgrst.db_schemas`):** Verify which schemas are exposed by the hosted Data API and confirm `auth` / `storage` / internal tables cannot leak through `public`.
4. **Live Auth & OAuth Configuration:** Verify GoTrue email OTP TTL, confirmation redirect URLs, Google OAuth client allowlists, and `SUPABASE_SERVICE_ROLE_KEY` secrecy in deployment runtime.
5. **Backups & Point-in-Time Recovery (PITR):** Verify actual plan backup/PITR retention on the hosted Supabase project before running any DDL or auth/profile writes.

---

## 7. Prioritized Remediation Roadmap (`01B.05C.02`)

1. **P0 — Immediate Hotfix (New Additive Migration `0023_*` + `database-config.ts` Sync):**
   - Fix **SB-CRIT-01** (replace `profiles.primary_role = 'admin'` and implicit `TO PUBLIC` across `0019`/`0020`).
   - Fix **SB-CRIT-02** (lock down `profiles` `email`, `email_verified`, `primary_role`, `account_status` against self-mutation).
   - Fix **SB-CRIT-03** (require `email_verified` in `app_current_user_email()`, restrict `organization_invitations` `DELETE` and `token_hash` access).
   - Fix **SB-CRIT-04** (replace all `FOR ALL` policies having broader `USING` than `WITH CHECK` with explicit `SELECT`/`INSERT`/`UPDATE`/`DELETE` policies across `collection_items`, `opportunity_sources`, `campaign_opportunities`, student tables, and ingestion tables).
   - Sync `0022` + `0023` into `ORDERED_SQL_MIGRATION_FILES` and `env.ts` (**SB-MED-04**).
2. **P1 — High-Priority AuthZ & Exposure Hardening:**
   - Fix **SB-HIGH-01** (`organization_memberships` owner/last-owner & `platform_admins` last-super-admin protection).
   - Fix **SB-HIGH-02** (`analytics_events` spoofable `actor_uid` & `anon` `SELECT`).
   - Fix **SB-HIGH-03** (`app_current_firebase_uid()` fail-closed on unbridged UUIDs / unverified claims).
   - Fix **SB-HIGH-04** (restrict audit log & `account_deletion_jobs` writes to `service_role`).
   - Fix **SB-HIGH-05** (strip PII/internal columns from `anon` access via narrow projections or column grants).
3. **P2 — Hygiene, Consistency & Low-Severity Hardening:**
   - Fix **SB-MED-01** (`schema_migrations` RLS + privilege revocation).
   - Fix **SB-MED-02** (pin `search_path = pg_catalog, public` and revoke `PUBLIC`/`anon` `EXECUTE` on functions, especially `resolve_firebase_uid_from_supabase_uuid`).
   - Fix **SB-MED-03** (revoke `anon` DML grants across `0012`–`0018`, add `organization_subscriptions` policies, fix `opportunity_categories` grants).
   - Fix **SB-MED-05** & **SB-LOW-01..03** (student active-account gating, full audit trigger checks, placement dates, immutable approval columns).
4. **P3 — Isolated Verification Gate Before Any Live Apply:**
   - Execute full SQL migration replay (`0001`–`0023`) and negative/positive RLS regression test suite against an isolated PostgreSQL instance (`PGlite` in CI / disposable staging branch) before owner-approved rollout.

---

## 8. Checkpoint `01B.05C.02A` — Critical Identity, Profile & Administrative Authorization Remediation

**Remediation Date:** 2026-12-09  
**Additive Migration:** `supabase/migrations/0023_identity_and_admin_security.sql` (transactional `BEGIN; ... COMMIT;`; `0001`–`0022` left unmodified; non-destructive, zero record deletions)  
**Modified Runtime Route:** `app/api/v1/auth/otp/verify/route.ts`  
**Regression Test Suite Added:** `lib/backend/__tests__/identity-admin-security-01b05c02a.test.ts`

### 8.1 Finding-by-Finding Remediation Status (`01B.05C.02A` Scope)

| Finding ID | Scope Status in `01B.05C.02A` | Addressed Database & Application Objects | Summary of Applied Hardening & Remaining Scope |
| --- | --- | --- | --- |
| `SB-CRIT-01` | **Repository SQL Remediated** *(admin policies & `platform_admins`; see `SB-HIGH-02` for `analytics_events`)* | `public.is_active_platform_admin(TEXT[])`, `public.platform_admins`, `public.ingestion_health_logs`, `public.system_health_snapshots`, `public.student_subscriptions`, `public.sponsored_placements`, `public.pricing_experiments` | Eliminated all `profiles.primary_role = 'admin'` checks; replaced legacy `0019`/`0020` policies with explicit `TO authenticated` (plus `TO anon, authenticated` solely for `p_sponsored_placements_read_all`) and `public.is_active_platform_admin(...)` joined against `platform_admins` + active `profiles` email/status; added `is_active_student_account()` on `p_student_subscriptions_owner`; revoked client writes on `platform_admins` and added `trg_platform_admins_protect_last_super_admin`. |
| `SB-CRIT-02` | **Repository SQL Remediated** | `public.profiles` (`profiles_select_policy`, `profiles_insert_self_policy`, `profiles_update_self_policy`, `profiles_service_role_all`, `trg_profiles_protect_privileged_fields`) | Revoked table and all attribute privileges via `pg_attribute` loop; granted `SELECT`, restricted `INSERT` (omitting `email_verified`), and granted `UPDATE` strictly to safe profile/Passport columns (excluding `firebase_uid`, `email`, `email_verified`, `primary_role`, `account_status`, `created_at`); enforced BEFORE INSERT OR UPDATE trigger guard for `anon`/`authenticated` and strict `INSERT` `WITH CHECK` requiring `primary_role = 'student'`, `account_status = 'active'`, `email_verified = FALSE`, and verified email match. |
| `SB-CRIT-03` | **Partial (Helper Remediated; Invitations Table Deferred to `01B.05C.02B`)** | `public.app_current_user_email()` | Hardened `app_current_user_email()` (`SET search_path = pg_catalog, public`) to reject JWT claims unless `email_verified = 'true'`. Splitting `organization_invitations` `FOR ALL` and hiding `token_hash` remain queued for `01B.05C.02B`. |
| `SB-HIGH-03` | **Repository SQL Remediated** | `public.app_current_firebase_uid()`, `public.app_current_supabase_user_id()`, `public.resolve_firebase_uid_from_supabase_uuid(UUID)` | Removed raw unlinked UUID fallback in `app_current_firebase_uid()` (now `SECURITY DEFINER`, `SET search_path = pg_catalog, public`, returning `NULL` on unlinked/unverified/inactive Supabase UUIDs); enforced verified `email_verified = 'true'` and matching `verified_email` in JWT claims mode across identity helpers. |
| `SB-MED-02` | **Partial (Identity & Admin Helpers Remediated; Remaining Helpers/Triggers Deferred to `01B.05C.02B`)** | `app_current_firebase_uid`, `app_current_supabase_user_id`, `app_current_user_email`, `resolve_firebase_uid_from_supabase_uuid`, `is_active_platform_admin`, `trigger_protect_last_super_admin`, `trigger_protect_privileged_profile_fields` | Pinned `SET search_path = pg_catalog, public` and applied explicit `REVOKE ALL ... FROM PUBLIC` on all updated functions; revoked `EXECUTE` on `resolve_firebase_uid_from_supabase_uuid(UUID)` from `PUBLIC, anon, authenticated` (`service_role` only). Remaining pre-existing `0001`/`0009`/`0012` helpers (`is_active_org_member`, `is_active_student_account`, audit/updated_at triggers) remain queued for `01B.05C.02B`. |
| `SB-MED-04` | **SQL & Client Auth Hardened; Manifest Sync Deferred** | `public.user_identity_links`, `public.auth_session_records`, `eligibleiq_link_verified_identity`, `eligibleiq_create_auth_session`, `app/api/v1/auth/otp/verify/route.ts` | Locked `user_identity_links` (`FORCE ROW LEVEL SECURITY`, dropped `user_identity_links_select_self_or_admin`, `user_identity_links_service_role_only`, `REVOKE ALL` table + columns from `PUBLIC, anon, authenticated`); dropped stale `0011` `auth_session_records_select_self_or_admin`, added `auth_session_records_service_role_only`, re-revoked table + column grants from `PUBLIC, anon, authenticated`; rejected UUID `p_legacy_uid` in `eligibleiq_link_verified_identity` and added non-empty ID/hash, method, future expiry, and verified active link/email checks in `eligibleiq_create_auth_session`; added `sanitizeClientSession()` + `NO_STORE_AUTH_HEADERS` in `POST /api/v1/auth/otp/verify` so raw `accessToken`/`refreshToken`/hashes never appear in client JSON responses. `ORDERED_SQL_MIGRATION_FILES` (`21`) and `env.ts` (`21`/`47`) remain intentionally unchanged pending dedicated manifest reconciliation. |

### 8.2 Compatibility & Verification Scope Boundary
- **Compatibility Preserved:** Firestore remains the authoritative runtime RBAC & domain database. Legacy non-UUID `firebase_uid` sessions (`executeWithRLSContext`) and `ProfilesRepository.upsertSelfProfile` student column updates remain SQL-compatible; `app_current_firebase_uid()` JWT claims mode requires verified emails and active verified bridges.
- **Checks Executed (`NODE_ENV=test`, Mocked & Static Only):** `identity-admin-security-01b05c02a.test.ts` (8 pass, 0 fail, 142 assertions) plus 7 auth/RBAC regression suites (52 total pass across 8 suites, 0 fail, 774 assertions), scoped ESLint (0 errors), and `tsc --noEmit` (0 errors).
- **Not Yet Executed / Deferred:** Live PostgreSQL or embedded PGlite WASM SQL execution of `0023_identity_and_admin_security.sql` was **not** run in this workspace, so static SQL checks do not prove live PostgreSQL RLS runtime enforcement. Remaining `01B.05C.01` findings (`SB-CRIT-04`, `SB-CRIT-03` invitations, `SB-HIGH-01`, `SB-HIGH-02`, `SB-HIGH-04`, `SB-HIGH-05`, `SB-MED-01`, remaining `SB-MED-02`, `SB-MED-03`, `ORDERED_SQL_MIGRATION_FILES` sync in `SB-MED-04`, `SB-MED-05`, `SB-LOW-01`–`SB-LOW-03`) remain open for `01B.05C.02B`+.

---

## 9. Checkpoint `01B.05C.02B` — Student Data Ownership, Organization Tenant Isolation & Unsafe `DELETE` Policy Remediation

**Remediation Date:** 2026-12-09  
**Additive Migration:** `supabase/migrations/0024_ownership_and_tenant_security.sql` (transactional `BEGIN; ... COMMIT;`; `0001`–`0023` left unmodified; non-destructive, zero record deletions or table drops)  
**Regression Test Suite Added:** `lib/backend/__tests__/ownership-tenant-security-01b05c02b.test.ts`

### 9.1 Finding-by-Finding Remediation Status (`01B.05C.02B` Scope)

| Finding ID | Scope Status in `01B.05C.02B` | Addressed Database Objects & Replaced Policies | Summary of Applied Hardening & Remaining Scope |
| --- | --- | --- | --- |
| `SB-CRIT-04` | **Repository SQL Remediated** | All **27** `FOR ALL` policies across student tables (`0009`, `0015`, `0016`, `0018`), organization/campaign/catalogue tables (`0009`, `0012`), and ingestion/extraction/verification/moderation tables (`0009`, `0012`, `0013`, `0014`) | Dropped every unsafe `FOR ALL` policy and replaced them with explicit operation-specific `FOR SELECT`, `FOR INSERT`, `FOR UPDATE`, and `FOR DELETE` policies: (1) on `collection_items`, public `c.visibility = 'public'` is restricted strictly to `collection_items_select_policy` (`FOR SELECT`), while `INSERT`/`UPDATE`/`DELETE` require `is_active_student_account()` and `c.student_uid = app_current_firebase_uid()`; (2) `support_readonly` is restricted strictly to `FOR SELECT` and excluded from all `INSERT`/`UPDATE`/`DELETE` policies across student, organization, catalogue, and ingestion tables; (3) organization `viewer` is restricted strictly to `FOR SELECT` and excluded from all write/delete policies on `campaign_opportunities`, `opportunity_sources`, `campaigns`, `organizations`, and `organization_memberships`; (4) `DELETE` policies on all 11 ingestion, extraction, quality, and moderation tables (`moderation_queue`, `source_connector_configs`, `source_sync_jobs`, `source_sync_checkpoints`, `source_raw_records`, `ingestion_review_items`, `opportunity_provenance`, `source_extraction_cache`, `opportunity_cross_source_links`, `opportunity_link_verifications`, `opportunity_quality_assessments`) are restricted strictly to `is_active_platform_admin(ARRAY['super_admin', 'admin'])` (excluding `moderator`, `verification_reviewer`, `ingestion_operator`, and `support_readonly`). |
| `SB-CRIT-03` | **Repository SQL Remediated** *(Completes `01B.05C.02A` helper fix with full `organization_invitations` table & policy lockdown)* | `public.organization_invitations` (`org_invitations_policy` dropped -> `org_invitations_select_policy`, `org_invitations_insert_policy`, `org_invitations_update_policy`, `org_invitations_service_role_all`), `trg_protect_org_tenant_and_attribution` | Revoked table and all per-column privileges (`pg_attribute` loop) from `PUBLIC, anon, authenticated`, including `DELETE` and `SELECT (token_hash)`. Granted `SELECT` on non-secret columns only (`id, organization_id, invited_email, org_role, status, invited_by_uid, expires_at, accepted_by_uid, accepted_at, created_at, updated_at`) and `UPDATE (status)` only to `authenticated`. `org_invitations_select_policy` restricts invitee reads to active, non-expired (`status = 'pending' AND expires_at > NOW()`) invitations for an active organization (`o.status = 'active'`) where the caller has an active verified profile (`p.account_status = 'active' AND p.email_verified = TRUE`) whose normalized `lower(trim(p.email))` matches `lower(trim(invited_email))`. `org_invitations_update_policy` + trigger restrict client updates strictly to `pending -> revoked` by authorized `owner`/`admin`; invitation acceptance and membership creation remain server-owned. |
| `SB-HIGH-01` | **Repository SQL Remediated** *(Completes `01B.05C.02A` `platform_admins` fix with full `organization_memberships` authority & last-owner protection)* | `public.organization_memberships` (`org_memberships_write_policy` dropped -> `org_memberships_insert_policy`, `org_memberships_update_policy`, `org_memberships_delete_policy`), `public.trigger_protect_org_memberships_authority()` (`trg_org_memberships_protect_authority`), `trg_protect_org_tenant_and_attribution` | Split `org_memberships_write_policy` into operation-specific policies and attached `trg_org_memberships_protect_authority`: (1) only active org `owner` or `super_admin`/`admin` can insert/update/delete `owner` or `admin` memberships; (2) org `admin` can manage only `editor`/`viewer` rows for other users (`firebase_uid <> app_current_firebase_uid()`) and cannot self-escalate to `owner` or modify existing owners/admins; (3) BEFORE UPDATE OR DELETE trigger blocks removing, revoking, suspending, or demoting the last active `owner` of any organization; (4) `organization_id` and `firebase_uid` cannot be reassigned on `UPDATE`. |
| `SB-MED-05` | **Repository SQL Remediated** | `student_eligibility_evaluations`, `student_notifications`, `student_channel_consents`, `student_push_subscriptions`, `account_deletion_jobs`, plus `trigger_protect_student_record_ownership()` (`trg_protect_student_ownership`) across all 15 student tables | Enforced `public.is_active_student_account()` across all student `SELECT`/`INSERT`/`UPDATE`/`DELETE` policies in `0009`/`0015`/`0016`/`0018`, including `account_deletion_jobs_insert_policy`. Attached `trg_protect_student_ownership` across all 15 student tables (`user_preferences`, `user_notification_preferences`, `user_data_exports`, `account_deletion_jobs`, `applications`, `application_status_history`, `application_notes`, `application_reminders`, `saved_opportunities`, `collections`, `collection_items`, `student_eligibility_evaluations`, `student_notifications`, `student_channel_consents`, `student_push_subscriptions`) to block `firebase_uid`, `student_uid`, `application_id`, `collection_id`, and `opportunity_id` reassignment on `UPDATE`. |
| `SB-MED-02` | **Partial (Student & Org Helpers + `0024` Triggers Remediated; Remaining Audit/Timestamp Triggers Deferred to `01B.05C.02C`)** | `public.is_active_student_account()`, `public.is_active_org_member(TEXT, TEXT[])`, `public.trigger_protect_student_record_ownership()`, `public.trigger_protect_org_tenant_and_attribution()`, `public.trigger_protect_org_memberships_authority()` | Hardened `is_active_student_account()` and `is_active_org_member(TEXT, TEXT[])` as `SECURITY DEFINER` with `SET search_path = pg_catalog, public` and `REVOKE ALL ... FROM PUBLIC` (`GRANT EXECUTE ... TO authenticated, service_role`); `is_active_org_member` now joins `public.organizations o` (`o.status = 'active'`) and `public.profiles p` (`p.account_status = 'active'`) so suspended/archived organizations or inactive accounts immediately lose tenant access. All three new `0024` trigger functions also pin `SET search_path = pg_catalog, public` and revoke `PUBLIC` `EXECUTE`. Remaining pre-existing `0001`/`0005`/`0012` trigger functions (`trigger_set_updated_at`, `trigger_prevent_audit_mutation`, `set_source_registry_updated_at`) remain queued for `01B.05C.02C`. |
| `SB-MED-03` | **Partial (`0012`–`0018` `anon` DML Revokes, `organization_subscriptions` Policies, `opportunity_categories` Grants, and Protected Table `DELETE` Revokes Remediated; Remaining `0019`–`0020` Grants Deferred to `01B.05C.02C`)** | `0012`–`0018` tables, `public.organization_subscriptions` (`p_org_subscriptions_select`, `p_org_subscriptions_admin_insert`, `p_org_subscriptions_admin_update`, `p_org_subscriptions_admin_delete`, `p_org_subscriptions_service_role_all`), `public.opportunity_categories`, `user_data_exports`, `account_deletion_jobs`, `organization_verification_records`, `organization_verification_documents`, `organization_activity_events`, `opportunity_submissions`, `submission_review_history`, `opportunity_change_history`, `source_audit_history` | Revoked `ALL PRIVILEGES` from `PUBLIC, anon` on all `0012`, `0013` (except keeping `SELECT` on `opportunity_provenance` and `opportunity_cross_source_links` pending `01B.05C.02C` `SB-HIGH-05`), `0014`, `0015`, `0016`, and `0018` tables; added explicit tenant-isolated `SELECT` and admin write policies on `organization_subscriptions`; granted `INSERT, UPDATE, DELETE` on `opportunity_categories` to `authenticated` so `super_admin`/`admin` RLS write policies function; and revoked destructive `UPDATE`/`DELETE` privileges from `PUBLIC, anon, authenticated` on protected verification, submission history, audit, and worker tables. |
| `SB-LOW-03` | **Repository SQL Remediated** | `public.opportunities` (`opportunities_insert_policy`, `opportunities_update_policy`), `public.opportunity_submissions` (`opportunity_submissions_insert_policy`, `opportunity_submissions_update_policy`), `public.opportunity_sources` (`opportunity_sources_select_policy`, `opportunity_sources_insert_policy`, `opportunity_sources_update_policy`, `opportunity_sources_delete_policy`), `trg_protect_org_tenant_and_attribution` | Unified `organization_id` and `owner_organization_id` checks on `opportunity_sources` (requiring both to match when both are non-null and validating `COALESCE(organization_id, owner_organization_id)` via `is_active_org_member`); enforced `submitted_by_uid = app_current_firebase_uid()` and `created_by_uid = app_current_firebase_uid()` on `INSERT`; and locked `organization_id`, `created_by_uid`, `submitted_by_uid`, `approved_by_uid`, `verified_by_uid`, `published_at`, `reviewed_by_uid`, `reviewed_at`, and `published_opportunity_id` against non-admin organizer tampering via `trg_protect_org_tenant_and_attribution`. |

### 9.2 Complete Inventory of Replaced & Added Policies in `0024_ownership_and_tenant_security.sql`
- **27 Superseded `FOR ALL` Policies Dropped & Replaced with Explicit Operation-Specific Policies:**
  1. `user_preferences_self_policy` -> `user_preferences_select_policy`, `user_preferences_insert_policy`, `user_preferences_update_policy`, `user_preferences_delete_policy`
  2. `user_notification_preferences_self_policy` -> `user_notification_preferences_select_policy`, `user_notification_preferences_insert_policy`, `user_notification_preferences_update_policy`, `user_notification_preferences_delete_policy`
  3. `applications_student_policy` -> `applications_select_policy`, `applications_insert_policy`, `applications_update_policy`, `applications_delete_policy`
  4. `application_status_history_student_policy` -> `application_status_history_select_policy`, `application_status_history_insert_policy`, `application_status_history_update_policy`, `application_status_history_delete_policy`
  5. `application_notes_student_policy` -> `application_notes_select_policy`, `application_notes_insert_policy`, `application_notes_update_policy`, `application_notes_delete_policy`
  6. `application_reminders_student_policy` -> `application_reminders_select_policy`, `application_reminders_insert_policy`, `application_reminders_update_policy`, `application_reminders_delete_policy`
  7. `saved_opportunities_student_policy` -> `saved_opportunities_select_policy`, `saved_opportunities_insert_policy`, `saved_opportunities_update_policy`, `saved_opportunities_delete_policy`
  8. `collection_items_policy` -> `collection_items_select_policy`, `collection_items_insert_policy`, `collection_items_update_policy`, `collection_items_delete_policy`
  9. `student_eligibility_evaluations_owner_all` -> `student_eligibility_evaluations_select_policy`, `student_eligibility_evaluations_insert_policy`, `student_eligibility_evaluations_update_policy`, `student_eligibility_evaluations_delete_policy` (+ dropped `student_eligibility_evaluations_admin_read`)
  10. `student_notifications_owner_all` -> `student_notifications_select_policy`, `student_notifications_insert_policy`, `student_notifications_update_policy`, `student_notifications_delete_policy` (+ dropped `student_notifications_admin_read`)
  11. `student_channel_consents_student_policy` -> `student_channel_consents_select_policy`, `student_channel_consents_insert_policy`, `student_channel_consents_update_policy`, `student_channel_consents_delete_policy`
  12. `student_push_subscriptions_student_policy` -> `student_push_subscriptions_select_policy`, `student_push_subscriptions_insert_policy`, `student_push_subscriptions_update_policy`, `student_push_subscriptions_delete_policy`
  13. `org_memberships_write_policy` -> `org_memberships_insert_policy`, `org_memberships_update_policy`, `org_memberships_delete_policy`
  14. `org_invitations_policy` -> `org_invitations_select_policy`, `org_invitations_insert_policy`, `org_invitations_update_policy`, `org_invitations_service_role_all` (no client `DELETE` policy)
  15. `campaigns_write_policy` -> `campaigns_insert_policy`, `campaigns_update_policy`, `campaigns_delete_policy`
  16. `campaign_opportunities_policy` -> `campaign_opportunities_select_policy`, `campaign_opportunities_insert_policy`, `campaign_opportunities_update_policy`, `campaign_opportunities_delete_policy`
  17. `opportunity_categories_admin_write_policy` -> `opportunity_categories_admin_insert_policy`, `opportunity_categories_admin_update_policy`, `opportunity_categories_admin_delete_policy`
  18. `opportunity_sources_policy` -> `opportunity_sources_select_policy`, `opportunity_sources_insert_policy`, `opportunity_sources_update_policy`, `opportunity_sources_delete_policy`
  19. `opportunity_eligibility_write_policy` -> `opportunity_eligibility_insert_policy`, `opportunity_eligibility_update_policy`, `opportunity_eligibility_delete_policy`
  20. `opportunity_tags_write_policy` -> `opportunity_tags_insert_policy`, `opportunity_tags_update_policy`, `opportunity_tags_delete_policy`
  21. `opportunity_cycles_write_policy` -> `opportunity_cycles_insert_policy`, `opportunity_cycles_update_policy`, `opportunity_cycles_delete_policy`
  22. `opportunity_freshness_write_policy` -> `opportunity_freshness_insert_policy`, `opportunity_freshness_update_policy`, `opportunity_freshness_delete_policy`
  23. `moderation_queue_write_policy` -> `moderation_queue_insert_policy`, `moderation_queue_update_policy`, `moderation_queue_delete_policy`
  24. `source_connector_configs_admin_policy`, `source_sync_jobs_admin_policy`, `source_sync_checkpoints_admin_policy`, `source_raw_records_admin_policy`, `ingestion_review_items_admin_policy` (`0012`) -> explicit `*_insert_policy`, `*_update_policy`, `*_delete_policy` per table
  25. `opportunity_provenance_write_admin`, `source_extraction_cache_admin_policy`, `opportunity_cross_source_links_write_admin` (`0013`) -> explicit `*_insert_*`, `*_update_*`, `*_delete_*` per table
  26. `opportunity_link_verifications_admin_all`, `opportunity_quality_assessments_admin_all` (`0014`) -> explicit `*_insert_policy`, `*_update_policy`, `*_delete_policy` per table
- **Tightened Operation-Specific Policies & Newly Added Policies:**
  - Replaced `collections_select_policy`, `collections_write_policy`, `collections_update_policy`, `collections_delete_policy` and `account_deletion_jobs_insert_policy`.
  - Replaced `organizations_insert_policy`, `organizations_update_policy`, `org_verification_records_insert_policy`, `org_verification_docs_insert_policy`, `org_activity_events_insert_policy`, `opportunity_submissions_insert_policy`, `opportunity_submissions_update_policy`, `submission_review_history_insert_policy`, `opportunities_insert_policy`, `opportunities_update_policy`, and `opportunity_change_history_insert_policy`.
  - Added `p_org_subscriptions_select`, `p_org_subscriptions_admin_insert`, `p_org_subscriptions_admin_update`, `p_org_subscriptions_admin_delete`, `p_org_subscriptions_service_role_all` on `public.organization_subscriptions`.

### 9.3 Compatibility, Verification Results & Remaining Gates (`01B.05C.02C` / `01B.05D`)
- **Compatibility Preserved:** Firestore remains the authoritative runtime datastore; `0024` builds cleanly on `0023`'s `app_current_firebase_uid()`, `app_current_user_email()`, and `is_active_platform_admin()` functions while preserving existing repository SQL column contracts and `executeWithRLSContext` session variables.
- **Checks Executed (`NODE_ENV=test`, Static SQL & Mocked Runtime Only):**
  - `lib/backend/__tests__/ownership-tenant-security-01b05c02b.test.ts` — 8 pass, 0 fail (225 assertions)
  - `lib/backend/__tests__/identity-admin-security-01b05c02a.test.ts` — 8 pass, 0 fail (142 assertions)
  - `lib/backend/__tests__/rbac-org-integration-01b03.test.ts` — 9 pass, 0 fail (94 assertions)
  - `lib/backend/__tests__/organization-access.test.ts` — 2 pass, 0 fail (10 assertions)
  - `lib/organizations/__tests__/organization-engine.test.ts` — 19 pass, 0 fail (100 assertions)
  - `lib/backend/__tests__/student-persistence.test.ts` — 4 pass, 0 fail (12 assertions)
  - `lib/backend/__tests__/student-persistence-integration-01b04.test.ts` — 5 pass, 0 fail (89 assertions)
  - `lib/backend/__tests__/admin-role-registry.test.ts` — 6 pass, 0 fail (58 assertions)
  - `lib/backend/__tests__/request-auth-verification.test.ts` — 6 pass, 0 fail (73 assertions)
  - **Total focused `01B.05C.02B` verification:** **9 suites, 67 passed, 0 failed, 803 assertions**, plus scoped ESLint (0 errors) and memory-limited TypeScript `tsc --noEmit` (0 errors).
- **Explicit Scope Boundary & Remaining Blockers (`01B.05C.02C` & `01B.05D`):**
  - **Static SQL vs Live PostgreSQL Runtime:** Static SQL tests verify migration syntax, policy definitions, trigger guards, and privilege grants in `0024_ownership_and_tenant_security.sql`, **not** live PostgreSQL RLS execution. Full SQL replay (`0001`–`0024`+) and positive/negative runtime RLS verification must be executed in an isolated PostgreSQL environment (`01B.05D` / CI).
  - **Migration Manifest Blocker (`01B.05D`):** `lib/database/database-config.ts` (`ORDERED_SQL_MIGRATION_FILES`, still `21` files) and `lib/backend/config/env.ts` (`migrationsCount: 21`, `tableCount: 47`) were intentionally left unmodified per `01B.05C.02B` scope constraints and remain an explicit `01B.05D` manifest reconciliation task for `0022`, `0023`, `0024`, and any `01B.05C.02C` migration.
  - **Remaining Findings Deferred to `01B.05C.02C`:** `SB-HIGH-02` (`analytics_events` spoofable `actor_uid` & `anon` `SELECT`), `SB-HIGH-04` (audit log table client `INSERT` revokes), `SB-HIGH-05` (`anon` column projections on `organizations`, `opportunity_freshness`, `opportunity_provenance`, `opportunity_cross_source_links`, `sponsored_placements`), `SB-MED-01` (`schema_migrations` RLS), remaining `SB-MED-02` triggers (`trigger_set_updated_at`, `trigger_prevent_audit_mutation`, `set_source_registry_updated_at`), remaining `SB-MED-03` (`0019`–`0020` grants), `SB-LOW-01` (audit anonymization field guard), and `SB-LOW-02` (`sponsored_placements` `starts_at`/`ends_at` window).




## 01B.05C.02C / 01B.05C.03 initial GitHub checkpoint

Migration `0025_exposure_and_audit_security.sql` (commit a8fb4aa0036a3a653058d995c782d1d3c4429b1e) implements repository-level remediation for SB-HIGH-02, SB-HIGH-04, anonymous portion of SB-HIGH-05, SB-MED-01, remaining identified legacy trigger portion of SB-MED-02, SB-MED-03 monitoring/subscription grants, SB-LOW-01 and SB-LOW-02. Raw telemetry, audit/event creation, deletion jobs, monitoring and commercial writes are server-owned; anonymous internal metadata reads are revoked and organization/sponsorship reads have explicit column allowlists. Audit anonymization compares the entire row except actor_uid. Historical migrations and live data are untouched.

Added `tests/sql/security-smoke.sql` (9df1c625e5d8040fa7c78df61542d230b296c703) and `.github/workflows/postgres-security.yml` (bc6aa5e6439341b9279bb5dc75a54b1ba974c1b0) for actual migration replay and initial privilege assertions on disposable PostgreSQL 16, without hosted credentials. These checks have not been confirmed passing. They are not a full RLS matrix. Remaining 01B.05C.02D scope: review authenticated nonmember exposure on public-row tables, all SQL repository callers affected by narrowed grants, trigger/RPC and provider claim compatibility, legacy audit anonymization and last-owner concurrency. Reconcile manifest/counts in 01B.05D. Expand runtime tests with seeded positive and negative identities, tenant checks, sponsored windows and audit mutation. No hosted migrations or rules deployment authorized by this checkpoint.

---

## 10. Checkpoint `01B.05C.02D` & `01B.05C.03` — Authenticated Non-Member Exposure, Provider Claim Compatibility, Audit Anonymization, Concurrency Locking & PostgreSQL Runtime Smoke Suite

### 10.1 Findings Closed in `supabase/migrations/0026_nonmember_exposure_and_concurrency_security.sql` (Completing `0025`)

| Finding ID | Tables / Functions Hardened in `0025` + `0026` | Remediation Implemented |
| :--- | :--- | :--- |
| **`SB-HIGH-02`** | `public.analytics_events` (`0025`) | Revoked `ALL` from `PUBLIC, anon, authenticated`; dropped `analytics_insert_policy`, `analytics_select_policy`, `analytics_admin_write_policy`; restricted table exclusively to `service_role` (`p_analytics_events_service_role_all`) and active platform admins (`p_analytics_events_admin_select`). |
| **`SB-HIGH-04`** | `public.admin_audit_events`, `public.organization_audit_events`, `public.organization_activity_events`, `public.opportunity_change_history`, `public.submission_review_history`, `public.source_audit_history` (`0025`) | Revoked client `INSERT, UPDATE, DELETE` from `PUBLIC, anon, authenticated`; dropped `admin_audit_insert_policy`, `org_audit_insert_policy`, `org_activity_events_insert_policy`, `opportunity_change_history_insert_policy`, and `submission_review_history_insert_policy`; granted `ALL` exclusively to `service_role`. |
| **`SB-HIGH-05`** | `public.organizations`, `public.sponsored_placements`, `public.opportunity_freshness`, `public.opportunity_provenance`, `public.opportunity_cross_source_links` (`0025` + `0026`) | **`0025` (`anon`) + `0026` (`authenticated` non-members):** Revoked table-wide `SELECT` on `public.organizations` from `PUBLIC, anon, authenticated` and granted explicit column-level `SELECT (id, slug, name, organization_type, website_url, logo_url, description, country_code, is_verified, verification_status, verified_at, status, metadata, created_at, updated_at)` to `anon, authenticated` (restricting `contact_email, legal_name, created_by_uid, verified_by_uid, search_tsv` to `service_role`). Revoked table-wide `SELECT` on `public.sponsored_placements` from `PUBLIC, anon, authenticated` and granted explicit column-level `SELECT (id, opportunity_id, placement_type, priority_rank, sponsor_label, starts_at, ends_at, is_active, created_at, updated_at)` to `anon, authenticated` (restricting `campaign_id, disclosure_notes, impressions_count, clicks_count` to `service_role`). Replaced `opportunity_freshness_select_policy`, `opportunity_provenance_select_public`, and `opportunity_cross_source_links_select_public` so `SELECT` requires `is_active_platform_admin(ARRAY['super_admin', 'admin', 'moderator', 'content_manager', 'support_agent', 'compliance_officer', 'billing_admin'])` or `is_active_org_member(o.organization_id, ARRAY['owner', 'admin', 'editor', 'reviewer', 'analyst', 'billing'])` on the owning opportunity. |
| **`SB-MED-01`** | `public.schema_migrations` (`0025`) | Enabled RLS, revoked `ALL` from `PUBLIC, anon, authenticated`, granted `ALL` to `service_role`, and added `p_schema_migrations_service_role_all`. |
| **`SB-MED-02`** | `app_current_supabase_user_id()`, `app_current_user_email()`, `app_current_firebase_uid()`, `trigger_set_updated_at()`, `set_source_registry_updated_at()`, `trigger_prevent_audit_mutation()`, `trigger_prevent_source_audit_mutation()`, `assert_org_has_another_active_owner()`, `trigger_protect_org_memberships_authority()`, `trigger_protect_last_super_admin()` (`0025` + `0026`) | Explicit `SET search_path = pg_catalog, public` across all remaining functions and triggers; updated `app_current_supabase_user_id()`, `app_current_user_email()`, and `app_current_firebase_uid()` (`SECURITY DEFINER`) so Supabase GoTrue JWTs in `request.jwt.claims` that omit top-level `email_verified` resolve when the UUID `sub` is linked and `email_verified = TRUE` in `user_identity_links` + `profiles`, while rejecting explicit `email_verified = 'false'`, unlinked UUIDs, or unverified non-UUID claims. |
| **`SB-MED-03`** | `0018`, `0019`, `0020` server-owned tables (`0025` + `0026`) | Revoked `ALL` from `PUBLIC, anon` and write privileges from `authenticated` on `user_data_exports`, `account_deletion_jobs`, `system_health_snapshots`, `system_incidents`, `worker_heartbeats`, `rate_limit_events`, `suspicious_activity_flags`, `billing_Plans`, `organization_subscriptions`, and `sponsored_placement_slots`. |
| **`SB-LOW-01`** | `trigger_prevent_audit_mutation()`, `trigger_prevent_source_audit_mutation()` (`0025` + `0026`) | Promoted both audit triggers to `SECURITY DEFINER` (`SET search_path = pg_catalog, public`) so `NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.firebase_uid = OLD.actor_uid)` is never masked by caller RLS during `ON DELETE SET NULL` cascades; enforces full-record equality via `(to_jsonb(NEW) - 'actor_uid' - 'actor_email') = (to_jsonb(OLD) - 'actor_uid' - 'actor_email')` across `admin_audit_events`, `organization_audit_events`, and `source_audit_history`. |
| **`SB-LOW-02`** | `public.sponsored_placements` (`0025`) | Replaced `sponsored_placements_select_policy` so non-member/public `SELECT` requires `is_active = TRUE AND (starts_at IS NULL OR starts_at <= NOW()) AND (ends_at IS NULL OR ends_at > NOW())` with a published opportunity (`status = 'published' AND is_public = TRUE`). |
| **Last-Owner & Super-Admin Concurrency** | `assert_org_has_another_active_owner(TEXT, TEXT)`, `trigger_protect_org_memberships_authority()`, `trigger_protect_last_super_admin()` (`0026`) | Added `SECURITY DEFINER` helper `assert_org_has_another_active_owner` that acquires `FOR UPDATE` row locks on the parent `public.organizations` row and all `owner` rows in `public.organization_memberships` for that `organization_id` before counting remaining active owners (while keeping `trigger_protect_org_memberships_authority()` as `SECURITY INVOKER` so `current_user IN ('anon', 'authenticated')` accurately detects client mutations); updated `trigger_protect_last_super_admin()` (`SECURITY DEFINER`) to lock active `super_admin` rows in `public.platform_admins` with `FOR UPDATE`. |

### 10.2 SQL Repository Caller Alignment
- **`OrganizationsRepository.getById` (`lib/database/repositories/index.ts`):** Audited all SQL repository queries against narrowed column grants on `public.organizations` and `public.sponsored_placements`. Updated `OrganizationsRepository.getById` so non-`service_role` contexts (`anon` / `authenticated`) select only allowlisted public columns and project `NULL::text AS legal_name`, `''::text AS contact_email`, `NULL::text AS verified_by_uid`, and `NULL::text AS created_by_uid`, whereas `service_role` selects the full column list.
- **`lib/database/__tests__/supabase-postgres.test.ts`:** Updated the `admin_audit_events` test expectation to verify that direct `authenticated` client `INSERT` into `public.admin_audit_events` is rejected (`SB-HIGH-04`) and server-owned `service_role` `INSERT` succeeds.

### 10.3 Expanded PostgreSQL 16 Runtime Smoke Suite (`tests/sql/security-smoke.sql`, `01B.05C.03`)
Expanded `tests/sql/security-smoke.sql` (executed in `.github/workflows/postgres-security.yml` against disposable PostgreSQL 16 after replaying migrations `0001`–`0026`) to verify:
1. Seeded positive and negative identities: unauthenticated guest (`anon`), unverified student, verified student A (Firebase JWT), verified student B (Supabase GoTrue UUID JWT without top-level `email_verified` claim, resolved via `user_identity_links` + `profiles`), unlinked Supabase UUID (rejected), org A owner & admin, org B owner, active `super_admin`, and revoked admin + `primary_role = 'super_admin'` decoy.
2. Privilege & profile column lockdown: revoked admin cannot read `platform_admins`; student cannot self-update `primary_role` or `email_verified`; `anon` cannot read `analytics_events`, `schema_migrations`, `opportunity_freshness`, `opportunity_provenance`, or `opportunity_cross_source_links`.
3. Student ownership & public collection delete protection: student A cannot read/write student B's profile, passport, applications, or collection items; student B can read student A's public collection (`is_public = TRUE`) via Supabase UUID link resolution, cannot `DELETE` or `UPDATE` student A's public collection, and cannot link student A's `collection_id` in `collection_opportunities`.
4. Authenticated non-member column & metadata lockdown (`SB-HIGH-05`): authenticated non-members can read public columns of `organizations` and active `sponsored_placements`, are denied `SELECT` on `contact_email`/`legal_name` and `campaign_id`/`impressions_count`/`clicks_count`, and return 0 rows on `opportunity_freshness`, `opportunity_provenance`, and `opportunity_cross_source_links` (while org A owner reads 1 row on each).
5. Sponsored placement active time windows (`SB-LOW-02`): non-members see only the currently active placement (`sp_active`) and not expired or future placements (`sp_expired`, `sp_future`), whereas org A members see all three.
6. Invitation & tenant isolation + role hierarchy + last-owner / last-super-admin protection: `SELECT token_hash` denied; invitee B (`student-b@example.com`) reads pending invitation while student A (`student-a@example.com`) sees 0 rows; client `DELETE` and client `status = 'accepted'` blocked; org A admin blocked from promoting self to `owner` or demoting `owner`; last active `owner` and last active `super_admin` protected from demotion/revocation/deletion.
7. Audit immutability & profile deletion `ON DELETE SET NULL` anonymization (`SB-HIGH-04`, `SB-LOW-01`): direct `authenticated` `INSERT` into `admin_audit_events` denied; payload tampering during `actor_uid` nulling blocked; deleting `profiles` row cleanly cascades `ON DELETE SET NULL` across `admin_audit_events`, `organization_audit_events`, and `source_audit_history` while preserving payload integrity.

### 10.4 Verification Results & Remaining `01B.05D` Gate
- **Local Verification Executed (`NODE_ENV=test`, Static SQL & Mocked Runtime Only):**
  1. `lib/backend/__tests__/exposure-audit-security-01b05c02cd.test.ts` — 5 pass, 0 fail (95 assertions)
  2. `lib/backend/__tests__/ownership-tenant-security-01b05c02b.test.ts` — 8 pass, 0 fail (225 assertions)
  3. `lib/backend/__tests__/identity-admin-security-01b05c02a.test.ts` — 8 pass, 0 fail (142 assertions)
  4. `lib/backend/__tests__/rbac-org-integration-01b03.test.ts` — 9 pass, 0 fail (94 assertions)
  - **Scoped ESLint (`lib/database/repositories/index.ts`, `lib/database/__tests__/supabase-postgres.test.ts`, `lib/backend/__tests__/exposure-audit-security-01b05c02cd.test.ts`):** Passed (0 errors).
  - **TypeScript (`NODE_OPTIONS='--max-old-space-size=2048' bun run typecheck`):** Passed (`tsc --noEmit`, 0 errors).
- **Explicit Distinction Between Static Local Verification and Live PostgreSQL 16 Execution:**
  - Local `psql` / PostgreSQL server binaries are not installed in the AI Studio container, and PGlite WASM tests were not run locally to preserve workspace memory safety. Live PostgreSQL 16 migration replay (`0001`–`0026`) and runtime execution of `tests/sql/security-smoke.sql` run in GitHub Actions via `.github/workflows/postgres-security.yml`.
- **Remaining `01B.05D` Gate:**
  - Reconcile `ORDERED_SQL_MIGRATION_FILES` (`lib/database/database-config.ts`) and `lib/backend/config/env.ts` (`migrationsCount` / `tableCount`) to include `0022`–`0026`, and confirm green GitHub Actions runs on `.github/workflows/postgres-security.yml` and `.github/workflows/firestore-rules.yml` before any hosted rollout.

