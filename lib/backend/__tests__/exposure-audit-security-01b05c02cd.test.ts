import { describe, expect, it } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const MIGRATION_0025_PATH = join(
  ROOT,
  'supabase',
  'migrations',
  '0025_exposure_and_audit_security.sql'
);
const MIGRATION_0026_PATH = join(
  ROOT,
  'supabase',
  'migrations',
  '0026_nonmember_exposure_and_concurrency_security.sql'
);
const SMOKE_SQL_PATH = join(ROOT, 'tests', 'sql', 'security-smoke.sql');
const WORKFLOW_PATH = join(
  ROOT,
  '.github',
  'workflows',
  'postgres-security.yml'
);
const REPO_INDEX_PATH = join(ROOT, 'lib', 'database', 'repositories', 'index.ts');

describe('Prompts 01B.05C.02C, 01B.05C.02D & 01B.05C.03 — Exposure, Audit, Concurrency & PostgreSQL Runtime Smoke Verification', () => {
  it('verifies migrations 0025 and 0026 are forward-only transactional and preserve historical migrations 0001-0024', () => {
    expect(existsSync(MIGRATION_0025_PATH)).toBe(true);
    expect(existsSync(MIGRATION_0026_PATH)).toBe(true);
    expect(existsSync(SMOKE_SQL_PATH)).toBe(true);
    expect(existsSync(WORKFLOW_PATH)).toBe(true);

    for (const filePath of [MIGRATION_0025_PATH, MIGRATION_0026_PATH]) {
      const sql = readFileSync(filePath, 'utf8');
      const executableOnly = sql
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('--'))
        .join('\n');

      expect(sql.trimStart()).toContain('BEGIN;');
      expect(sql.trimEnd()).toMatch(/COMMIT;\s*$/);
      expect(executableOnly).not.toMatch(/DROP\s+TABLE/i);
      expect(executableOnly).not.toMatch(/TRUNCATE\s+/i);
      expect(executableOnly).not.toMatch(/^\s*DELETE\s+FROM\s+/im);
    }
  });

  it('SB-HIGH-02, SB-HIGH-04, SB-MED-01 & SB-MED-03: makes telemetry, audit, deletion-job, monitoring, commercial writes, and schema_migrations server-owned (0025)', () => {
    const sql0025 = readFileSync(MIGRATION_0025_PATH, 'utf8');

    for (const droppedInsertPolicy of [
      'p_analytics_events_insert_all',
      'analytics_events_insert_policy',
      'admin_audit_events_insert_policy',
      'organization_audit_events_insert_policy',
      'source_audit_history_insert_admin',
      'submission_review_history_insert_policy',
      'org_activity_events_insert_policy',
      'account_deletion_jobs_insert_policy',
    ]) {
      expect(sql0025).toContain(`DROP POLICY IF EXISTS ${droppedInsertPolicy} ON`);
    }

    for (const serverWrittenTable of [
      'analytics_events',
      'admin_audit_events',
      'organization_audit_events',
      'source_audit_history',
      'submission_review_history',
      'organization_activity_events',
      'account_deletion_jobs',
      'ingestion_health_logs',
      'system_health_snapshots',
      'student_subscriptions',
      'organization_subscriptions',
      'pricing_experiments',
    ]) {
      expect(sql0025).toContain(`'${serverWrittenTable}'`);
    }

    // schema_migrations has RLS enabled, forced, and locked to service_role
    expect(sql0025).toContain('ALTER TABLE public.schema_migrations ENABLE ROW LEVEL SECURITY;');
    expect(sql0025).toContain('ALTER TABLE public.schema_migrations FORCE ROW LEVEL SECURITY;');
    expect(sql0025).toContain('REVOKE ALL PRIVILEGES ON public.schema_migrations FROM PUBLIC, anon, authenticated;');
    expect(sql0025).toContain('CREATE POLICY schema_migrations_service_only ON public.schema_migrations');
  });

  it('SB-HIGH-05 & SB-LOW-02: restricts both anon and authenticated non-member column and row exposure on public-row tables and enforces sponsored_placements time windows (0025 + 0026)', () => {
    const sql0025 = readFileSync(MIGRATION_0025_PATH, 'utf8');
    const sql0026 = readFileSync(MIGRATION_0026_PATH, 'utf8');

    // 1. sponsored_placements schedule window check
    expect(sql0025).toContain(
      'USING (is_active IS TRUE AND starts_at <= now() AND ends_at >= now());'
    );

    // 2. organizations column-level SELECT for anon and authenticated excludes contact_email, legal_name, created_by_uid, verified_by_uid, search_tsv
    const orgSelectGrant = sql0026.match(
      /GRANT SELECT \(([^)]+)\) ON TABLE public\.organizations TO anon, authenticated;/
    );
    expect(orgSelectGrant).not.toBeNull();
    expect(orgSelectGrant![1]).toContain('id');
    expect(orgSelectGrant![1]).toContain('name');
    expect(orgSelectGrant![1]).toContain('verification_status');
    expect(orgSelectGrant![1]).not.toContain('contact_email');
    expect(orgSelectGrant![1]).not.toContain('legal_name');
    expect(orgSelectGrant![1]).not.toContain('created_by_uid');
    expect(orgSelectGrant![1]).not.toContain('verified_by_uid');
    expect(orgSelectGrant![1]).not.toContain('search_tsv');

    // 3. sponsored_placements column-level SELECT for anon and authenticated excludes campaign_id, disclosure_notes, impressions_count, clicks_count
    const spSelectGrant = sql0026.match(
      /GRANT SELECT \(([^)]+)\) ON TABLE public\.sponsored_placements TO anon, authenticated;/
    );
    expect(spSelectGrant).not.toBeNull();
    expect(spSelectGrant![1]).toContain('id');
    expect(spSelectGrant![1]).toContain('sponsorship_tier');
    expect(spSelectGrant![1]).not.toContain('clicks_count');
    expect(spSelectGrant![1]).not.toContain('impressions_count');
    expect(spSelectGrant![1]).not.toContain('disclosure_notes');
    expect(spSelectGrant![1]).not.toContain('campaign_id');

    // 4. opportunity_freshness, opportunity_provenance, and opportunity_cross_source_links restrict authenticated SELECT to active platform admins or owning org members
    for (const policyName of [
      'opportunity_freshness_select_policy',
      'opportunity_provenance_select_policy',
      'opportunity_cross_source_links_select_policy',
    ]) {
      const match = sql0026.match(
        new RegExp(`CREATE POLICY ${policyName}[\\s\\S]*?FOR SELECT TO authenticated[\\s\\S]*?USING \\(([\\s\\S]*?)\\);`)
      );
      expect(match).not.toBeNull();
      expect(match![1]).toContain('public.is_active_platform_admin');
      expect(match![1]).toContain('public.is_active_org_member');
      expect(match![1]).not.toContain("o.status = 'published'");
    }
  });

  it('SB-LOW-01, SB-MED-02 & 01B.05C.02D: hardens provider claim compatibility, SECURITY DEFINER audit anonymization, and FOR UPDATE last-owner/super-admin concurrency locks (0025 + 0026)', () => {
    const sql0025 = readFileSync(MIGRATION_0025_PATH, 'utf8');
    const sql0026 = readFileSync(MIGRATION_0026_PATH, 'utf8');

    // 1. Legacy trigger functions pinned search_path and revoked from PUBLIC, anon, authenticated
    expect(sql0025).toContain('ALTER FUNCTION public.trigger_set_updated_at() SET search_path = pg_catalog, public;');
    expect(sql0025).toContain('ALTER FUNCTION public.trigger_prevent_source_audit_mutation() SET search_path = pg_catalog, public;');

    // 2. Audit triggers are SECURITY DEFINER and verify full-row equality except actor_uid / redacted actor_email when profile no longer exists
    expect(sql0026).toContain('CREATE OR REPLACE FUNCTION public.trigger_prevent_audit_mutation()');
    expect(sql0026).toContain('CREATE OR REPLACE FUNCTION public.trigger_prevent_source_audit_mutation()');
    expect(sql0026).toContain("(to_jsonb(NEW) - 'actor_uid' - 'actor_email') = (to_jsonb(OLD) - 'actor_uid' - 'actor_email')");

    // 3. Concurrency-safe FOR UPDATE row locks in assert_org_has_another_active_owner and trigger_protect_last_super_admin
    expect(sql0026).toContain('CREATE OR REPLACE FUNCTION public.assert_org_has_another_active_owner');
    expect(sql0026).toContain('FROM public.organizations o\n  WHERE o.id = p_org_id\n  FOR UPDATE;');
    expect(sql0026).toContain('FROM public.organization_memberships om\n  WHERE om.organization_id = p_org_id\n    AND om.status = \'active\'\n    AND om.org_role = \'owner\'\n  FOR UPDATE;');
    expect(sql0026).toContain('PERFORM public.assert_org_has_another_active_owner(OLD.organization_id, OLD.id);');
    expect(sql0026).toContain('FROM public.platform_admins pa\n      WHERE pa.status = \'active\'\n        AND pa.revoked_at IS NULL\n        AND pa.admin_role = \'super_admin\'\n      FOR UPDATE;');

    // 4. Provider claim compatibility for linked Supabase UUID JWTs without top-level email_verified
    expect(sql0026).toContain("IF jwt_email_verified = 'false' THEN");
    expect(sql0026).toContain('-- Non-UUID Firebase sub in JWT claims mode must have explicit email_verified = \'true\'');
  });

  it('aligns SQL repository callers (OrganizationsRepository.getById) and expands tests/sql/security-smoke.sql for disposable PostgreSQL 16 CI execution', () => {
    const repoCode = readFileSync(REPO_INDEX_PATH, 'utf8');
    expect(repoCode).toContain("ctx.role === 'service_role'");
    expect(repoCode).toContain("NULL::text AS legal_name");
    expect(repoCode).toContain("''::text AS contact_email");
    expect(repoCode).toContain("NULL::text AS verified_by_uid");
    expect(repoCode).toContain("NULL::text AS created_by_uid");

    const smokeSql = readFileSync(SMOKE_SQL_PATH, 'utf8');
    expect(smokeSql.trimStart()).toContain('BEGIN;');
    expect(smokeSql.trimEnd()).toMatch(/ROLLBACK;\s*$/);
    expect(smokeSql).toContain("has_column_privilege('authenticated', 'public.organizations', 'contact_email', 'SELECT')");
    expect(smokeSql).toContain("has_column_privilege('authenticated', 'public.sponsored_placements', 'clicks_count', 'SELECT')");
    expect(smokeSql).toContain("has_column_privilege('authenticated', 'public.organization_invitations', 'token_hash', 'SELECT')");
    expect(smokeSql).toContain("DELETE FROM public.collection_items WHERE id = 'ci-a-public-1';");
    expect(smokeSql).toContain("UPDATE public.organization_memberships SET org_role = 'admin' WHERE id = 'mem-owner-a';");
    expect(smokeSql).toContain("DELETE FROM public.profiles WHERE firebase_uid = 'uid-temp-actor';");

    const workflowYaml = readFileSync(WORKFLOW_PATH, 'utf8');
    expect(workflowYaml).toContain('image: postgres:16');
    expect(workflowYaml).toContain('psql -X -v ON_ERROR_STOP=1 -f "$file"');
    expect(workflowYaml).toContain('psql -X -v ON_ERROR_STOP=1 -f tests/sql/security-smoke.sql');
  });
});
