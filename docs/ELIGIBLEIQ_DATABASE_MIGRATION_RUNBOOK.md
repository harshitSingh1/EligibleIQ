# EligibleIQ — Supabase PostgreSQL Database Migration & Security Verification Runbook (`01B.05D`)

## 1. Purpose, Scope, and Authority Boundaries

This runbook defines the operator procedure for verifying, applying, and auditing the EligibleIQ (MaukaLoop) SQL migration sequence (`0001_initial_schema.sql` through `0026_nonmember_exposure_and_concurrency_security.sql`) against an isolated PostgreSQL 16 database, a staging Supabase project, or a production Supabase project.

### Authoritative Data Store Invariant

- **Firestore (`ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11` in Firebase project `maukaloop`) remains the authoritative runtime application data store.**
- Applying or verifying PostgreSQL migrations **does not** initiate a relational database cutover.
- Application health and configuration endpoints (`/api/v1/health`, `loadBackendEnvConfig()`, `getDatabaseConnectionStatus()`) report:
  - `expectedRepositoryMigrationsCount: 26`
  - `expectedRepositoryTableCount: 68` (67 domain tables + `public.schema_migrations`)
  - `remoteSchemaVerified: false` (until a live hosted database has been migrated and verified under owner approval).
- Automatic SQL migration execution is **disabled outside `NODE_ENV=test`** in `applyAllSqlMigrations()` (`lib/database/migrations/migration-runner.ts`) so normal web request handling can never trigger schema mutations.

---

## 2. Owner Approval & Change Control Requirements

Before running any DDL migration against a hosted staging or production Supabase PostgreSQL instance:

1. **Explicit Owner Sign-Off**: Written approval from the EligibleIQ platform owner / Super Admin is required before connecting to a remote `SUPABASE_DB_URL`.
2. **No Historical File Edits**: Historical migration files `0001`–`0026` are immutable once committed. Any future schema or RLS change must be introduced as a new sequentially numbered additive migration (`0027_*.sql`, etc.) and added to `ORDERED_SQL_MIGRATION_FILES` in `lib/database/types/database-types.ts`.
3. **Isolated CI Replay Prerequisite**: The disposable PostgreSQL 16 workflow (`.github/workflows/postgres-security.yml`) must pass completely on the target commit before any staging or production migration window opens.
4. **Migration `0024` Pre-Apply Repair & Checksum Verification Gate (`01B.05D.01`)**:
   - Comprehensive schema auditing in `01B.05D.01` corrected an inaccurate note from `01B.05D`: `public.user_data_exports` in `0002_identity_and_profiles.sql` (lines 87–100) contains **neither `storage_object_path` nor `file_storage_path`**. Its exact columns are `id, firebase_uid, export_format, schema_version, status, record_count, payload_checksum, requested_at, completed_at, expires_at`, and its `status` CHECK constraint permits `('requested', 'processing', 'completed', 'failed', 'expired')`. Similarly, `public.account_deletion_jobs` (lines 103–117) constrains `status` to `('pending', 'blocked_sole_organization_owner', 'pending_retry', 'completed', 'failed')`.
   - Because the original `0024_ownership_and_tenant_security.sql` referenced nonexistent `storage_object_path` on `public.user_data_exports` (causing PostgreSQL 16 to abort fresh replay at `CREATE POLICY user_data_exports_insert_policy` before any later migration could execute) and invalid `status = 'queued'` on both policies, a later migration (`0027`) could not unblock fresh replay.
   - `01B.05D.01` applied the exact minimal repair directly to `supabase/migrations/0024_ownership_and_tenant_security.sql`:
     - `user_data_exports_insert_policy`: `status = 'requested'` and `payload_checksum IS NULL` (removing `storage_object_path IS NULL`, keeping `completed_at IS NULL`).
     - `account_deletion_jobs_insert_policy`: `status = 'pending'` (note `0025` subsequently drops this policy and revokes client `INSERT` on `account_deletion_jobs`).
   - **Transparent Checksum Record & Mandatory Precondition**:
     - Pre-repair SHA-256 of `0024`: `2302d78771d5f9351ea7145ee2fd655eaa2a4c787a3cac2011ff9745a70c341c`
     - Post-repair SHA-256 of `0024`: `8ad8ca786319d67b903a5f6e43d3c37721b31af56efd1aa8c3899ecda9818b3d`
     - Before executing migrations against any hosted Supabase database, the operator **must** confirm via `SELECT version, checksum FROM public.schema_migrations WHERE version = '0024';` that `0024` has **never** been applied (which could not have succeeded cleanly on PostgreSQL 16 prior to this repair because `storage_object_path` never existed on `public.user_data_exports`). If any `0024` row unexpectedly exists, abort immediately and escalate for forensic review rather than overwriting `public.schema_migrations`.

---

## 3. Pre-Deployment Backup and Snapshot Precautions

Never apply migrations to a hosted Supabase database without two independent recovery points:

1. **Verify Point-in-Time Recovery (PITR) / Automated Backups**:
   - Confirm in the Supabase Dashboard (`Database -> Backups`) that daily backups or PITR WAL archival are healthy and active (7-day rolling window in staging; 30-day retention in production).
2. **Capture an Explicit Pre-Migration Logical Snapshot**:
   - Using the direct session connection (`port 5432`), export both the `public.schema_migrations` ledger and the full `public` schema prior to applying any pending files:
     ```bash
     export TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
     pg_dump "$SUPABASE_DIRECT_DB_URL" \
       --schema=public \
       --format=custom \
       --no-owner \
       --no-acl \
       --file="eligibleiq_pre_migration_${TIMESTAMP}.dump"

     psql "$SUPABASE_DIRECT_DB_URL" -X -v ON_ERROR_STOP=1 \
       -c "\copy (SELECT version, name, checksum, applied_at, execution_ms FROM public.schema_migrations ORDER BY version) TO 'schema_migrations_${TIMESTAMP}.csv' WITH CSV HEADER"
     ```
3. **Verify Backup Readability**:
   - Confirm non-zero artifact size and verify the table of contents with `pg_restore --list "eligibleiq_pre_migration_${TIMESTAMP}.dump" | head -n 40`.

---

## 4. Required Supabase Project Configuration

1. **Direct Session Connection (`port 5432`) for Migrations**:
   - Always run DDL migrations over the direct PostgreSQL connection (`postgres://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres` or direct IPv6 host on port `5432`).
   - **Never** run DDL migrations through the Supavisor transaction-mode pooler (`port 6543`), which does not support session-level locks, `SET ROLE`, or multi-statement DDL transactions reliably.
2. **Required Environment Variables (Server-Only)**:
   - `SUPABASE_URL`: Hosted Supabase project URL (`https://<project-ref>.supabase.co`).
   - `SUPABASE_PROJECT_REF`: 20-character project reference ID.
   - `SUPABASE_ANON_KEY`: Public anonymous API key (subject to `anon` grants and RLS).
   - `SUPABASE_SERVICE_ROLE_KEY`: Server-only service role key (must **never** be prefixed with `NEXT_PUBLIC_`).
   - `SUPABASE_DB_URL`: Server-only PostgreSQL connection URI (must **never** be prefixed with `NEXT_PUBLIC_`).
3. **Required PostgreSQL Roles & Extensions**:
   - Standard Supabase roles `anon`, `authenticated`, and `service_role` must exist (`0001_initial_schema.sql` idempotently provisions them if absent in local/CI PostgreSQL 16).
   - Extensions `pgcrypto` and `pg_trgm` must be enabled (`CREATE EXTENSION IF NOT EXISTS pgcrypto; CREATE EXTENSION IF NOT EXISTS pg_trgm;`).

---

## 5. Inspection of Applied Migrations & Checksum Comparison

Before applying any migration, compare the target database's `public.schema_migrations` ledger against the repository's canonical 26-file manifest (`ORDERED_SQL_MIGRATION_FILES` in `lib/database/types/database-types.ts`):

1. **Inspect Remote Ledger**:
   ```sql
   SELECT version, name, checksum, applied_at, execution_ms
   FROM public.schema_migrations
   ORDER BY version ASC;
   ```
2. **Compare Against Repository Manifest & SHA-256 Checksums**:
   - Generate local SHA-256 checksums for all 26 files:
     ```bash
     sha256sum supabase/migrations/[0-9][0-9][0-9][0-9]_*.sql
     ```
   - Verify the following invariants before proceeding:
     - **No Unknown Versions**: Every `version` in `public.schema_migrations` exists in `0001`–`0026`.
     - **No Out-of-Order Gaps**: If version `N` is present in `public.schema_migrations`, every version `0001`..`N-1` is also present.
     - **Exact Checksum & Name Parity**: Every already-applied version's `checksum` and `name` in `public.schema_migrations` match the repository's SHA-256 hash and filename. If any historical checksum differs, **abort immediately** and escalate for forensic review rather than overwriting history.

---

## 6. Ordered Migration Sequence (`0001`–`0026`)

| Version | Filename | Primary Purpose & Tables Created | Cumulative Public Tables |
| :--- | :--- | :--- | :--- |
| `0001` | `0001_initial_schema.sql` | Extensions (`pgcrypto`, `pg_trgm`), roles (`anon`, `authenticated`, `service_role`), RLS helpers, `schema_migrations` (1 table) | 1 |
| `0002` | `0002_identity_and_profiles.sql` | `profiles`, `user_preferences`, `user_notification_preferences`, `user_data_exports`, `account_deletion_jobs` (5 tables) | 6 |
| `0003` | `0003_organizations.sql` | `organizations`, `organization_memberships`, `organization_invitations`, `organization_verification_records`, `organization_verification_documents`, `organization_activity_events` (6 tables) | 12 |
| `0004` | `0004_opportunities.sql` | `opportunity_categories`, `opportunity_sources`, `opportunities`, `opportunity_eligibility`, `opportunity_tags`, `opportunity_cycles`, `opportunity_freshness`, `opportunity_change_history` (8 tables) | 20 |
| `0005` | `0005_student_applications.sql` | `applications`, `application_status_history`, `application_notes`, `application_reminders`, `saved_opportunities`, `collections`, `collection_items` (7 tables) | 27 |
| `0006` | `0006_campaigns_and_submissions.sql` | `campaigns`, `campaign_opportunities`, `opportunity_submissions`, `submission_review_history` (4 tables) | 31 |
| `0007` | `0007_admin_and_moderation.sql` | `platform_admins`, `moderation_queue`, `moderation_decisions`, `admin_audit_events`, `organization_audit_events` + append-only audit trigger (5 tables) | 36 |
| `0008` | `0008_analytics_and_notifications.sql` | `analytics_events`, `analytics_daily_aggregates`, `organization_analytics`, `notification_outbox`, `notification_delivery_attempts`, `worker_runs`, `worker_dead_letters`, `scheduled_tasks` (8 tables) | 44 |
| `0009` | `0009_rls_policies.sql` | Baseline Row-Level Security enablement (`ENABLE` + `FORCE`) and initial domain policies | 44 |
| `0010` | `0010_indexes_and_constraints.sql` | B-Tree, GIN, partial, and composite performance indexes | 44 |
| `0011` | `0011_supabase_auth_identity_bridge.sql` | `user_identity_links`, `auth_session_records` (2 tables) | 46 |
| `0012` | `0012_source_registry_and_ingestion.sql` | `source_connector_configs`, `source_sync_jobs`, `source_sync_checkpoints`, `source_raw_records`, `opportunity_provenance`, `ingestion_review_items`, `source_audit_history` (7 tables) | 53 |
| `0013` | `0013_extraction_intelligence_and_entity_resolution.sql` | `source_extraction_cache`, `opportunity_cross_source_links` (2 tables) | 55 |
| `0014` | `0014_verification_and_data_quality_engine.sql` | `opportunity_link_verifications`, `opportunity_quality_assessments` (2 tables) | 57 |
| `0015` | `0015_eligibility_matching_and_recommendations.sql` | `student_eligibility_evaluations` (1 table) | 58 |
| `0016` | `0016_deadline_intelligence_and_notifications.sql` | `student_notifications` (1 table) | 59 |
| `0017` | `0017_search_filtering_seo_and_public_discovery.sql` | Trigram and public discovery search indexes | 59 |
| `0018` | `0018_notification_delivery_infrastructure.sql` | `student_channel_consents`, `student_push_subscriptions`, `notification_webhook_logs` (3 tables) | 62 |
| `0019` | `0019_first_party_analytics_and_monitoring.sql` | `ingestion_health_logs`, `system_health_snapshots` (2 tables) | 64 |
| `0020` | `0020_monetization_plans_and_entitlements.sql` | `student_subscriptions`, `organization_subscriptions`, `sponsored_placements`, `pricing_experiments` (4 tables) | 68 |
| `0021` | `0021_durable_auth_persistence.sql` | `eligibleiq_link_verified_identity` and `eligibleiq_create_auth_session` SECURITY DEFINER functions | 68 |
| `0022` | `0022_protect_auth_session_ledger.sql` | Initial RLS helper tightening, auth session ledger protection, and function EXECUTE revocations | 68 |
| `0023` | `0023_identity_and_admin_security.sql` | Remediation of `profiles.primary_role` admin bypass (`SB-CRIT-01`), unlinked UUID fallback (`SB-CRIT-02`), and verified email enforcement (`SB-CRIT-03`) | 68 |
| `0024` | `0024_ownership_and_tenant_security.sql` | Operation-specific student ownership, parent-row correlation, invitation hardening, and tenant isolation (`SB-CRIT-04`, `SB-HIGH-01`..`04`) | 68 |
| `0025` | `0025_exposure_and_audit_security.sql` | Column-level privilege revocations, `FORCE RLS` on `schema_migrations`, and append-only audit immutability (`SB-HIGH-05`, `SB-MED-02`..`03`) | 68 |
| `0026` | `0026_nonmember_exposure_and_concurrency_security.sql` | Authenticated non-member column revocations, sponsored placement schedule windowing, last-owner / last-super-admin concurrency locking (`SB-HIGH-05`, `SB-LOW-02`) | 68 |

---

## 7. Isolated PostgreSQL 16 Verification Procedure

Always verify the full sequence in a disposable PostgreSQL 16 instance first:

1. **Automated GitHub Actions CI (`.github/workflows/postgres-security.yml`)**:
   - Trigger via `workflow_dispatch` or push/PR affecting `supabase/migrations/**`, `tests/sql/**`, or `lib/database/**`.
   - The workflow spins up an ephemeral `postgres:16` service container (`eligibleiq_test`), verifies `ORDERED_SQL_MIGRATION_FILES` matches `supabase/migrations/*.sql` (26 files), replays `0001`–`0026` in chronological order with `ON_ERROR_STOP=1`, records each version and SHA-256 checksum in `public.schema_migrations`, asserts `26` applied migrations and `68` public tables, and runs `tests/sql/security-smoke.sql`.
2. **Local Disposable Container Verification**:
   ```bash
   docker run --rm --name eligibleiq-pg16-verify \
     -e POSTGRES_PASSWORD=disposable-local-only \
     -e POSTGRES_DB=eligibleiq_test \
     -p 54329:5432 -d postgres:16

   export PGHOST=127.0.0.1 PGPORT=54329 PGUSER=postgres PGPASSWORD=disposable-local-only PGDATABASE=eligibleiq_test
   for file in supabase/migrations/[0-9][0-9][0-9][0-9]_*.sql; do
     base_name="${file##*/}"
     version="${base_name%%_*}"
     checksum="$(sha256sum "$file" | awk '{print $1}')"
     psql -X -v ON_ERROR_STOP=1 -f "$file"
     psql -X -v ON_ERROR_STOP=1 \
       -v mig_version="$version" \
       -v mig_name="$base_name" \
       -v mig_checksum="$checksum" \
       -c "INSERT INTO public.schema_migrations (version, name, checksum, execution_ms) VALUES (:'mig_version', :'mig_name', :'mig_checksum', 0) ON CONFLICT (version) DO UPDATE SET name = EXCLUDED.name, checksum = EXCLUDED.checksum;"
   done
   psql -X -v ON_ERROR_STOP=1 -f tests/sql/security-smoke.sql
   docker stop eligibleiq-pg16-verify
   ```

---

## 8. Post-Migration Security Verification Checklist

Immediately after applying pending migrations to a target database, run the following read-only verification queries:

1. **Verify Applied Migration Count (`26`)**:
   ```sql
   SELECT count(*) AS applied_migrations FROM public.schema_migrations;
   -- Expected: 26
   ```
2. **Verify Public Table Count (`68`) and Universal Forced RLS (`0` unprotected tables)**:
   ```sql
   SELECT
     count(*) AS total_public_tables,
     count(*) FILTER (WHERE relrowsecurity AND relforcerowsecurity) AS rls_forced_tables
   FROM pg_class c
   JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind = 'r';
   -- Expected: total_public_tables = 68, rls_forced_tables = 68
   ```
3. **Verify Sensitive Column & Table Grants**:
   ```sql
   SELECT
     has_column_privilege('anon', 'public.organizations', 'contact_email', 'SELECT') AS anon_org_email,
     has_column_privilege('authenticated', 'public.organizations', 'contact_email', 'SELECT') AS auth_org_email,
     has_column_privilege('authenticated', 'public.organization_invitations', 'token_hash', 'SELECT') AS auth_inv_token,
     has_column_privilege('authenticated', 'public.profiles', 'primary_role', 'UPDATE') AS auth_profile_role_update,
     has_any_column_privilege('authenticated', 'public.schema_migrations', 'SELECT') AS auth_schema_migrations_select;
   -- Expected: all false
   ```
4. **Disposable Smoke Suite Verification (Staging Only)**:
   - On a staging database with no active production traffic, run `psql "$SUPABASE_DIRECT_DB_URL" -X -v ON_ERROR_STOP=1 -f tests/sql/security-smoke.sql` (which executes entirely inside `BEGIN; ... ROLLBACK;`).

---

## 9. Failure Recovery and Rollback Considerations

1. **Per-Migration Atomic Rollback**:
   - Migrations `0022`–`0026` and the programmatic migration runner execute each migration inside a `BEGIN ... COMMIT` transaction with `ON_ERROR_STOP=1`. If any statement fails, PostgreSQL automatically rolls back the failed migration's DDL changes and does not insert a row into `public.schema_migrations`.
2. **Forward-Only Remediation for Committed Migrations**:
   - Do not delete rows from `public.schema_migrations` or edit historical SQL files if a policy or constraint issue is discovered after commit. Author a new forward migration (`0027_*.sql`) that uses `DROP POLICY IF EXISTS` / `CREATE POLICY` or `CREATE OR REPLACE FUNCTION`.
3. **Snapshot / PITR Restoration**:
   - If an external operator error corrupts data during a manual maintenance window, restore from the pre-migration `pg_dump` custom archive (`pg_restore --clean --if-exists -d "$SUPABASE_DIRECT_DB_URL" "eligibleiq_pre_migration_${TIMESTAMP}.dump"`) or trigger Supabase PITR to the timestamp captured in Section 3.
4. **Application Continuity**:
   - Because Firestore (`ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11`) remains the authoritative application store, student, organizer, and admin product workflows continue operating against Firestore while any PostgreSQL migration issue is remediated.
