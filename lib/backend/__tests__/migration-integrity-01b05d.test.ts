import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'bun:test';
import { NextRequest } from 'next/server';
import { GET as healthGet } from '@/app/api/v1/health/route';
import { loadBackendEnvConfig } from '@/lib/backend/config/env';
import {
  ALL_38_POSTGRES_TABLES,
  ALL_47_POSTGRES_TABLES,
  ALL_67_DOMAIN_POSTGRES_TABLES,
  ALL_68_POSTGRES_TABLES,
  EXPECTED_REPOSITORY_MIGRATIONS_COUNT,
  EXPECTED_REPOSITORY_TABLE_COUNT,
  ORDERED_SQL_MIGRATION_FILES,
  applyAllSqlMigrations,
  computeMigrationSha256,
  getDatabaseConnectionStatus,
  loadMigrationSqlFiles,
  stripOuterTransactionStatements,
  validateMigrationManifest,
  type SqlMigrationExecutor,
} from '@/lib/database';

interface LedgerRow {
  version: string;
  name: string;
  checksum: string;
  applied_at: string;
  execution_ms: number;
}

/**
 * Lightweight deterministic SQL migration executor that simulates PostgreSQL transaction
 * and `public.schema_migrations` ledger semantics without spawning a heavy embedded WASM instance.
 */
function createMockMigrationExecutor(options?: {
  initialLedger?: LedgerRow[];
  failOnMigrationVersion?: string;
}): {
  executor: SqlMigrationExecutor;
  ledger: Map<string, LedgerRow>;
  executedStatements: string[];
  activeRoleGetter: () => string;
} {
  const ledger = new Map<string, LedgerRow>();
  for (const row of options?.initialLedger ?? []) {
    ledger.set(row.version, { ...row });
  }

  let stagedLedger: Map<string, LedgerRow> | null = null;
  let inTransaction = false;
  let currentRole = 'postgres';
  let hasExecutionMsColumn = false;
  const executedStatements: string[] = [];

  const executor: SqlMigrationExecutor = {
    async exec(sql: string) {
      const trimmed = sql.trim();
      executedStatements.push(trimmed);

      if (/^RESET\s+ROLE\s*;?$/i.test(trimmed)) {
        currentRole = 'postgres';
        return;
      }

      if (/^BEGIN\s*;?$/i.test(trimmed)) {
        if (inTransaction) {
          throw new Error('Nested BEGIN inside active transaction');
        }
        inTransaction = true;
        stagedLedger = new Map(ledger);
        return;
      }

      if (/^COMMIT\s*;?$/i.test(trimmed)) {
        if (!inTransaction || !stagedLedger) {
          throw new Error('COMMIT without active transaction');
        }
        ledger.clear();
        for (const [k, v] of stagedLedger.entries()) {
          ledger.set(k, v);
        }
        stagedLedger = null;
        inTransaction = false;
        return;
      }

      if (/^ROLLBACK\s*;?$/i.test(trimmed)) {
        stagedLedger = null;
        inTransaction = false;
        return;
      }

      if (
        trimmed.includes('CREATE TABLE IF NOT EXISTS public.schema_migrations') &&
        trimmed.includes('execution_ms')
      ) {
        hasExecutionMsColumn = true;
      }

      // Check 0025 compatibility: REVOKE ALL (version,name,checksum,applied_at,execution_ms) ON public.schema_migrations
      if (
        trimmed.includes(
          'REVOKE ALL (version,name,checksum,applied_at,execution_ms) ON public.schema_migrations'
        ) &&
        !hasExecutionMsColumn
      ) {
        throw new Error('column "execution_ms" of relation "schema_migrations" does not exist');
      }

      if (
        options?.failOnMigrationVersion &&
        trimmed.includes(`__FAIL_VERSION_${options.failOnMigrationVersion}__`)
      ) {
        throw new Error(
          `Simulated DDL error in migration ${options.failOnMigrationVersion}`
        );
      }
    },

    async query<T = Record<string, unknown>>(sql: string, params?: unknown[]) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      executedStatements.push(normalized);

      if (currentRole !== 'postgres' && currentRole !== 'service_role') {
        throw new Error(
          `permission denied for table schema_migrations under role ${currentRole}`
        );
      }

      const targetMap = inTransaction && stagedLedger ? stagedLedger : ledger;

      if (
        normalized.startsWith(
          'SELECT version, name, checksum, applied_at::text, COALESCE(execution_ms, 0)::int AS execution_ms FROM public.schema_migrations'
        )
      ) {
        const rows = Array.from(targetMap.values()).sort((a, b) =>
          a.version.localeCompare(b.version)
        );
        return { rows: rows as unknown as T[] };
      }

      if (
        normalized.startsWith(
          'INSERT INTO public.schema_migrations (version, name, checksum, execution_ms)'
        )
      ) {
        const [version, name, checksum, executionMs] = params as [
          string,
          string,
          string,
          number,
        ];
        if (
          options?.failOnMigrationVersion &&
          version === options.failOnMigrationVersion
        ) {
          throw new Error(
            `Simulated failure while applying migration ${version}`
          );
        }
        const applied_at = '2026-12-09T00:00:00.000Z';
        targetMap.set(version, {
          version,
          name,
          checksum,
          applied_at,
          execution_ms: executionMs,
        });
        return {
          rows: [{ applied_at, execution_ms: executionMs }] as unknown as T[],
        };
      }

      return { rows: [] };
    },
  };

  return {
    executor,
    ledger,
    executedStatements,
    activeRoleGetter: () => currentRole,
  };
}

describe('Prompt 01B.05D — SQL Migration Integrity and Execution Readiness', () => {
  it('1. reconciles ORDERED_SQL_MIGRATION_FILES with all 26 SQL files in supabase/migrations (0001-0026)', () => {
    const migrationsDir = path.join(process.cwd(), 'supabase', 'migrations');
    const actualFiles = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    expect(actualFiles.length).toBe(26);
    expect(ORDERED_SQL_MIGRATION_FILES.length).toBe(26);
    expect([...ORDERED_SQL_MIGRATION_FILES]).toEqual(actualFiles);
    expect(ORDERED_SQL_MIGRATION_FILES[0]).toBe('0001_initial_schema.sql');
    expect(ORDERED_SQL_MIGRATION_FILES[20]).toBe(
      '0021_durable_auth_persistence.sql'
    );
    expect(ORDERED_SQL_MIGRATION_FILES[21]).toBe(
      '0022_protect_auth_session_ledger.sql'
    );
    expect(ORDERED_SQL_MIGRATION_FILES[22]).toBe(
      '0023_identity_and_admin_security.sql'
    );
    expect(ORDERED_SQL_MIGRATION_FILES[23]).toBe(
      '0024_ownership_and_tenant_security.sql'
    );
    expect(ORDERED_SQL_MIGRATION_FILES[24]).toBe(
      '0025_exposure_and_audit_security.sql'
    );
    expect(ORDERED_SQL_MIGRATION_FILES[25]).toBe(
      '0026_nonmember_exposure_and_concurrency_security.sql'
    );

    const validation = validateMigrationManifest();
    expect(validation.valid).toBe(true);
    expect(validation.manifestCount).toBe(26);
    expect(validation.directorySqlCount).toBe(26);
    expect(validation.missingFromDirectory).toEqual([]);
    expect(validation.unlistedInDirectory).toEqual([]);
    expect(validation.duplicateManifestEntries).toEqual([]);
    expect(validation.nonSequentialEntries).toEqual([]);

    const loaded = loadMigrationSqlFiles();
    expect(loaded.length).toBe(26);
    for (let i = 0; i < loaded.length; i += 1) {
      const expectedVersion = String(i + 1).padStart(4, '0');
      expect(loaded[i].version).toBe(expectedVersion);
      expect(loaded[i].sql.length).toBeGreaterThan(100);
      expect(loaded[i].checksum).toMatch(/^[a-f0-9]{64}$/);
    }
  });

  it('2. verifies that the 26 migrations define exactly 68 public tables (67 domain tables + schema_migrations)', () => {
    const loaded = loadMigrationSqlFiles();
    const discoveredTables = new Set<string>();
    const createTableRegex =
      /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?public\.([a-z0-9_]+)\s*\(/gi;

    for (const mig of loaded) {
      let match: RegExpExecArray | null;
      while ((match = createTableRegex.exec(mig.sql)) !== null) {
        discoveredTables.add(match[1]);
      }
    }

    expect(discoveredTables.size).toBe(68);
    expect(ALL_67_DOMAIN_POSTGRES_TABLES.length).toBe(67);
    expect(ALL_68_POSTGRES_TABLES.length).toBe(68);
    expect(ALL_38_POSTGRES_TABLES.length).toBe(67);
    expect(ALL_47_POSTGRES_TABLES.length).toBe(68);
    expect(EXPECTED_REPOSITORY_MIGRATIONS_COUNT).toBe(26);
    expect(EXPECTED_REPOSITORY_TABLE_COUNT).toBe(68);
    expect(new Set(ALL_68_POSTGRES_TABLES)).toEqual(discoveredTables);
  });

  it('3. reconciles database configuration metadata across env.ts, database-config.ts, and /api/v1/health while keeping remoteSchemaVerified=false', async () => {
    const envReport = loadBackendEnvConfig({});
    expect(envReport.config.supabase.migrationsCount).toBe(26);
    expect(envReport.config.supabase.tableCount).toBe(68);
    expect(envReport.config.supabase.expectedRepositoryMigrationsCount).toBe(
      26
    );
    expect(envReport.config.supabase.expectedRepositoryTableCount).toBe(68);
    expect(envReport.config.supabase.remoteSchemaVerified).toBe(false);

    const connStatus = getDatabaseConnectionStatus({});
    expect(connStatus.migrationsCount).toBe(26);
    expect(connStatus.tableCount).toBe(68);
    expect(connStatus.expectedRepositoryMigrationsCount).toBe(26);
    expect(connStatus.expectedRepositoryTableCount).toBe(68);
    expect(connStatus.remoteSchemaVerified).toBe(false);

    const req = new NextRequest('http://localhost:3000/api/v1/health', {
      method: 'GET',
    });
    const res = await healthGet(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    const pgHealth = body.data.subsystems.supabasePostgresDatabase;
    expect(pgHealth.migrationsCount).toBe(26);
    expect(pgHealth.tableCount).toBe(68);
    expect(pgHealth.expectedRepositoryMigrationsCount).toBe(26);
    expect(pgHealth.expectedRepositoryTableCount).toBe(68);
    expect(pgHealth.remoteSchemaVerified).toBe(false);
  });

  it('4. detects manifest drift (unlisted files, missing files, duplicate entries, non-sequential prefixes)', () => {
    const tempDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'eligibleiq-mig-manifest-')
    );
    try {
      fs.writeFileSync(
        path.join(tempDir, '0001_initial_schema.sql'),
        'SELECT 1;'
      );
      fs.writeFileSync(
        path.join(tempDir, '0002_identity_and_profiles.sql'),
        'SELECT 1;'
      );
      fs.writeFileSync(path.join(tempDir, '0003_unlisted.sql'), 'SELECT 1;');

      const reportWithUnlisted = validateMigrationManifest(tempDir, [
        '0001_initial_schema.sql',
        '0002_identity_and_profiles.sql',
      ]);
      expect(reportWithUnlisted.valid).toBe(false);
      expect(reportWithUnlisted.unlistedInDirectory).toEqual([
        '0003_unlisted.sql',
      ]);

      const reportWithDuplicateAndOutOfOrder = validateMigrationManifest(
        tempDir,
        [
          '0001_initial_schema.sql',
          '0001_initial_schema.sql',
          '0004_skipped_three.sql',
        ]
      );
      expect(reportWithDuplicateAndOutOfOrder.valid).toBe(false);
      expect(
        reportWithDuplicateAndOutOfOrder.duplicateManifestEntries
      ).toEqual(['0001_initial_schema.sql']);
      expect(
        reportWithDuplicateAndOutOfOrder.nonSequentialEntries.length
      ).toBeGreaterThanOrEqual(2);
      expect(reportWithDuplicateAndOutOfOrder.missingFromDirectory).toEqual([
        '0004_skipped_three.sql',
      ]);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('5. enforces deterministic execution order, schema_migrations.execution_ms column parity, idempotent checksum skips, and transactional rollback on failure', async () => {
    // 5a. Full 26-file clean apply followed by 100% idempotent second run
    const { executor, ledger } = createMockMigrationExecutor();
    const firstRun = await applyAllSqlMigrations(executor);
    expect(firstRun.totalFiles).toBe(26);
    expect(firstRun.newlyAppliedCount).toBe(26);
    expect(firstRun.skippedIdempotentCount).toBe(0);
    expect(ledger.size).toBe(26);
    expect(ledger.get('0001')?.name).toBe('0001_initial_schema.sql');
    expect(ledger.get('0026')?.name).toBe(
      '0026_nonmember_exposure_and_concurrency_security.sql'
    );
    expect(typeof ledger.get('0025')?.execution_ms).toBe('number');

    const secondRun = await applyAllSqlMigrations(executor);
    expect(secondRun.totalFiles).toBe(26);
    expect(secondRun.newlyAppliedCount).toBe(0);
    expect(secondRun.skippedIdempotentCount).toBe(26);

    // 5b. Checksum mismatch on already-applied migration must fail closed
    const loaded = loadMigrationSqlFiles();
    const corruptedExecutor = createMockMigrationExecutor({
      initialLedger: [
        {
          version: '0001',
          name: '0001_initial_schema.sql',
          checksum: '0'.repeat(64),
          applied_at: '2026-12-09T00:00:00.000Z',
          execution_ms: 5,
        },
      ],
    });
    await expect(
      applyAllSqlMigrations(corruptedExecutor.executor)
    ).rejects.toThrow('Migration checksum mismatch for 0001_initial_schema.sql');

    // 5c. Out-of-order gap in public.schema_migrations (0002 applied while 0001 missing) must fail closed
    const outOfOrderExecutor = createMockMigrationExecutor({
      initialLedger: [
        {
          version: '0002',
          name: '0002_identity_and_profiles.sql',
          checksum: loaded[1].checksum,
          applied_at: '2026-12-09T00:00:00.000Z',
          execution_ms: 5,
        },
      ],
    });
    await expect(
      applyAllSqlMigrations(outOfOrderExecutor.executor)
    ).rejects.toThrow('Out-of-order migration state detected');

    // 5d. Unknown migration version in public.schema_migrations must fail closed
    const unknownVersionExecutor = createMockMigrationExecutor({
      initialLedger: [
        {
          version: '0099',
          name: '0099_future_unknown.sql',
          checksum: computeMigrationSha256('SELECT 1;'),
          applied_at: '2026-12-09T00:00:00.000Z',
          execution_ms: 1,
        },
      ],
    });
    await expect(
      applyAllSqlMigrations(unknownVersionExecutor.executor)
    ).rejects.toThrow('Unknown migration version 0099');

    // 5e. Failure during migration 0004 rolls back 0004 while preserving 0001-0003 in public.schema_migrations
    const failingExecutor = createMockMigrationExecutor({
      failOnMigrationVersion: '0004',
    });
    await expect(
      applyAllSqlMigrations(failingExecutor.executor)
    ).rejects.toThrow('Simulated failure while applying migration 0004');
    expect(Array.from(failingExecutor.ledger.keys())).toEqual([
      '0001',
      '0002',
      '0003',
    ]);

    // 5f. Outer BEGIN;/COMMIT; stripping preserves inner statements without altering raw file SHA-256
    const rawSql = '-- header comment\nBEGIN;\nCREATE INDEX idx_test ON public.profiles(email);\nCOMMIT;\n';
    const stripped = stripOuterTransactionStatements(rawSql);
    expect(stripped).not.toMatch(/^\s*BEGIN\s*;/im);
    expect(stripped).not.toMatch(/COMMIT\s*;\s*$/im);
    expect(stripped).toContain('CREATE INDEX idx_test ON public.profiles(email);');
  });

  it('6. blocks automatic SQL migration execution outside NODE_ENV=test', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    try {
      const { executor } = createMockMigrationExecutor();
      await expect(applyAllSqlMigrations(executor)).rejects.toThrow(
        'Automatic SQL migration execution is restricted to test environments'
      );
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
    }
  });

  it('7. verifies PostgreSQL CI workflow, security-smoke.sql schema parity, and operator migration runbook', () => {
    const workflowYaml = fs.readFileSync(
      path.join(process.cwd(), '.github', 'workflows', 'postgres-security.yml'),
      'utf8'
    );
    expect(workflowYaml).toContain('image: postgres:16');
    expect(workflowYaml).toContain('test "${#files[@]}" -eq 26');
    expect(workflowYaml).toContain('test "$applied_count" -eq 26');
    expect(workflowYaml).toContain('test "$table_count" -eq 68');
    expect(workflowYaml).toContain(
      'psql -X -v ON_ERROR_STOP=1 -f tests/sql/security-smoke.sql'
    );

    const smokeSql = fs.readFileSync(
      path.join(process.cwd(), 'tests', 'sql', 'security-smoke.sql'),
      'utf8'
    );
    expect(smokeSql).toContain('IF v_table_count <> 68 THEN');
    expect(smokeSql).toContain(
      'id, supabase_user_id, firebase_uid, verified_email, email_verified, auth_providers, link_method, last_sign_in_method'
    );
    expect(smokeSql).toContain("ARRAY['email_otp']::text[]");
    expect(smokeSql).toContain("'supabase_native'");
    expect(smokeSql).not.toContain('\'["email_otp"]\'::jsonb');
    expect(smokeSql).not.toContain("'supabase_primary'");
    expect(smokeSql).toContain('ude-student-a-1');
    expect(smokeSql).toContain('id, campaign_id, opportunity_id');
    expect(smokeSql).toContain(
      'id, source_id, status, duration_ms, error_category'
    );

    const runbook = fs.readFileSync(
      path.join(
        process.cwd(),
        'docs',
        'ELIGIBLEIQ_DATABASE_MIGRATION_RUNBOOK.md'
      ),
      'utf8'
    );
    expect(runbook).toContain('0001_initial_schema.sql');
    expect(runbook).toContain(
      '0026_nonmember_exposure_and_concurrency_security.sql'
    );
    expect(runbook).toContain('Pre-Deployment Backup and Snapshot Precautions');
    expect(runbook).toContain('Failure Recovery and Rollback Considerations');
    expect(runbook).toContain('Owner Approval & Change Control Requirements');
    expect(runbook).toContain('neither `storage_object_path` nor `file_storage_path`');
    expect(runbook).toContain(
      '2302d78771d5f9351ea7145ee2fd655eaa2a4c787a3cac2011ff9745a70c341c'
    );
    expect(runbook).toContain(
      '8ad8ca786319d67b903a5f6e43d3c37721b31af56efd1aa8c3899ecda9818b3d'
    );
  });

  it('8. verifies cumulative schema compatibility across migrations 0023-0026 and tests/sql/security-smoke.sql (01B.05D.01)', () => {
    const loaded = loadMigrationSqlFiles();

    // Parse cumulative table columns, CHECK (... IN (...)) value sets, and public function names across 0001-0026
    const tableColumns = new Map<string, Set<string>>();
    const tableChecks = new Map<string, Map<string, Set<string>>>();
    const publicFunctions = new Set<string>();

    const stripComments = (sql: string): string =>
      sql.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

    for (const mig of loaded) {
      const clean = stripComments(mig.sql);

      // Parse CREATE TABLE public.<table> ( ... )
      const ctRegex =
        /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?public\.([a-z0-9_]+)\s*\(/gi;
      let ctMatch: RegExpExecArray | null;
      while ((ctMatch = ctRegex.exec(clean)) !== null) {
        const tableName = ctMatch[1];
        if (!tableColumns.has(tableName)) {
          tableColumns.set(tableName, new Set());
        }
        if (!tableChecks.has(tableName)) {
          tableChecks.set(tableName, new Map());
        }
        let depth = 1;
        let idx = ctMatch.index + ctMatch[0].length;
        const start = idx;
        while (idx < clean.length && depth > 0) {
          if (clean[idx] === '(') depth += 1;
          else if (clean[idx] === ')') depth -= 1;
          idx += 1;
        }
        const body = clean.slice(start, idx - 1);

        // Split top-level column/constraint entries by comma at depth 0
        const entries: string[] = [];
        let cur = '';
        let entryDepth = 0;
        let inStr = false;
        for (let i = 0; i < body.length; i += 1) {
          const ch = body[i];
          if (ch === "'") inStr = !inStr;
          if (!inStr) {
            if (ch === '(') entryDepth += 1;
            else if (ch === ')') entryDepth -= 1;
            else if (ch === ',' && entryDepth === 0) {
              entries.push(cur.trim());
              cur = '';
              continue;
            }
          }
          cur += ch;
        }
        if (cur.trim()) entries.push(cur.trim());

        for (const entry of entries) {
          if (
            /^(CONSTRAINT|PRIMARY\s+KEY|UNIQUE|FOREIGN\s+KEY|CHECK)\b/i.test(
              entry
            )
          ) {
            continue;
          }
          const colMatch = entry.match(/^([a-z_][a-z0-9_]*)\s+/i);
          if (colMatch) {
            tableColumns.get(tableName)!.add(colMatch[1]);
          }
          const checkInMatch = entry.match(
            /CHECK\s*\(\s*([a-z_][a-z0-9_]*)\s+IN\s*\(([^)]+)\)/i
          );
          if (checkInMatch) {
            const colName = checkInMatch[1];
            const vals = new Set(
              Array.from(checkInMatch[2].matchAll(/'([^']+)'/g)).map(
                (m) => m[1]
              )
            );
            tableChecks.get(tableName)!.set(colName, vals);
          }
        }
      }

      // Parse ALTER TABLE public.<table> ADD COLUMN ...
      const alterRegex =
        /ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?public\.([a-z0-9_]+)([^;]+);/gi;
      let altMatch: RegExpExecArray | null;
      while ((altMatch = alterRegex.exec(clean)) !== null) {
        const tableName = altMatch[1];
        const stmt = altMatch[2];
        const addColRegex =
          /ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-z_][a-z0-9_]*)\b/gi;
        let acMatch: RegExpExecArray | null;
        while ((acMatch = addColRegex.exec(stmt)) !== null) {
          if (!tableColumns.has(tableName)) {
            tableColumns.set(tableName, new Set());
          }
          tableColumns.get(tableName)!.add(acMatch[1]);
        }
      }

      // Parse CREATE [OR REPLACE] FUNCTION public.<fn>(...)
      const fnRegex =
        /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.([a-z0-9_]+)\s*\(/gi;
      let fnMatch: RegExpExecArray | null;
      while ((fnMatch = fnRegex.exec(clean)) !== null) {
        publicFunctions.add(fnMatch[1]);
      }
    }

    // 8a. Confirm exact 0002 user_data_exports schema has neither storage_object_path nor file_storage_path
    const udeCols = tableColumns.get('user_data_exports')!;
    expect(udeCols.has('storage_object_path')).toBe(false);
    expect(udeCols.has('file_storage_path')).toBe(false);
    expect(udeCols.has('payload_checksum')).toBe(true);
    expect(udeCols.has('completed_at')).toBe(true);
    expect(tableChecks.get('user_data_exports')!.get('status')).toEqual(
      new Set(['requested', 'processing', 'completed', 'failed', 'expired'])
    );
    expect(tableChecks.get('account_deletion_jobs')!.get('status')).toEqual(
      new Set([
        'pending',
        'blocked_sole_organization_owner',
        'pending_retry',
        'completed',
        'failed',
      ])
    );

    // 8b. Verify migration 0024 repaired policies and post-repair SHA-256 checksum
    const mig0024 = loaded.find((m) => m.version === '0024')!;
    expect(mig0024.checksum).toBe(
      '8ad8ca786319d67b903a5f6e43d3c37721b31af56efd1aa8c3899ecda9818b3d'
    );
    expect(mig0024.sql).not.toContain('storage_object_path');
    expect(mig0024.sql).not.toContain('file_storage_path');
    expect(mig0024.sql).not.toContain("status = 'queued'");

    const udeInsertPolicy = mig0024.sql.match(
      /CREATE POLICY user_data_exports_insert_policy ON public\.user_data_exports[\s\S]*?WITH CHECK \(([\s\S]*?)\);/
    );
    expect(udeInsertPolicy).not.toBeNull();
    expect(udeInsertPolicy![1]).toContain("status = 'requested'");
    expect(udeInsertPolicy![1]).toContain('payload_checksum IS NULL');
    expect(udeInsertPolicy![1]).toContain('completed_at IS NULL');

    const adjInsertPolicy = mig0024.sql.match(
      /CREATE POLICY account_deletion_jobs_insert_policy ON public\.account_deletion_jobs[\s\S]*?WITH CHECK \(([\s\S]*?)\);/
    );
    expect(adjInsertPolicy).not.toBeNull();
    expect(adjInsertPolicy![1]).toContain("status = 'pending'");

    // 8c. Audit all 0023-0026 CREATE POLICY CHECK value literals, column-level GRANT/REVOKE lists,
    //     and public function references (GRANT/REVOKE/ALTER FUNCTION/EXECUTE FUNCTION)
    const securityMigrations = loaded.filter((m) =>
      ['0023', '0024', '0025', '0026'].includes(m.version)
    );
    for (const mig of securityMigrations) {
      const clean = stripComments(mig.sql);

      // Column-level GRANT/REVOKE column existence check
      const colGrantRegex =
        /(?:GRANT|REVOKE)\s+(?:ALL|SELECT|INSERT|UPDATE)\s*\(([^)]+)\)\s+ON\s+(?:TABLE\s+)?public\.([a-z0-9_]+)/gi;
      let cgMatch: RegExpExecArray | null;
      while ((cgMatch = colGrantRegex.exec(clean)) !== null) {
        const cols = cgMatch[1]
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean);
        const tbl = cgMatch[2];
        const definedCols = tableColumns.get(tbl);
        expect(definedCols).toBeDefined();
        for (const col of cols) {
          expect(definedCols!.has(col)).toBe(true);
        }
      }

      // Policy table existence & direct `col = 'val'` CHECK compatibility on the policy target table
      const policyRegex =
        /CREATE\s+POLICY\s+([a-z0-9_]+)\s+ON\s+public\.([a-z0-9_]+)([\s\S]*?);/gi;
      let polMatch: RegExpExecArray | null;
      while ((polMatch = policyRegex.exec(clean)) !== null) {
        const tbl = polMatch[2];
        const body = polMatch[3];
        const definedCols = tableColumns.get(tbl);
        expect(definedCols).toBeDefined();

        // Check unqualified `col = 'literal'` comparisons against the table's CHECK (... IN (...)) constraints
        // Strip subqueries first so subquery table columns aren't checked against the outer table
        const outerBody = body.replace(
          /EXISTS\s*\([\s\S]*?\)\s*(?=(?:AND|OR|\)|$))/gi,
          ' '
        );
        const eqRegex = /\b(?<!\.)([a-z_][a-z0-9_]*)\s*=\s*'([^']+)'/g;
        let eqMatch: RegExpExecArray | null;
        while ((eqMatch = eqRegex.exec(outerBody)) !== null) {
          const col = eqMatch[1];
          const val = eqMatch[2];
          const allowed = tableChecks.get(tbl)?.get(col);
          if (allowed) {
            expect(allowed.has(val)).toBe(true);
          }
        }
      }

      // Function references in GRANT/REVOKE/ALTER FUNCTION/EXECUTE FUNCTION
      const fnRefRegex =
        /(?:ON\s+FUNCTION|ALTER\s+FUNCTION|EXECUTE\s+FUNCTION)\s+public\.([a-z0-9_]+)\s*\(/gi;
      let fnRefMatch: RegExpExecArray | null;
      while ((fnRefMatch = fnRefRegex.exec(clean)) !== null) {
        expect(publicFunctions.has(fnRefMatch[1])).toBe(true);
      }
    }

    // 8d. Audit every INSERT INTO public.<table> (...) in tests/sql/security-smoke.sql
    const smokeSql = stripComments(
      fs.readFileSync(
        path.join(process.cwd(), 'tests', 'sql', 'security-smoke.sql'),
        'utf8'
      )
    );
    const insRegex =
      /INSERT\s+INTO\s+public\.([a-z0-9_]+)\s*\(([^)]+)\)\s*VALUES/gi;
    let insMatch: RegExpExecArray | null;
    let smokeInsertCount = 0;
    while ((insMatch = insRegex.exec(smokeSql)) !== null) {
      smokeInsertCount += 1;
      const tbl = insMatch[1];
      const cols = insMatch[2]
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      const definedCols = tableColumns.get(tbl);
      expect(definedCols).toBeDefined();
      for (const col of cols) {
        expect(definedCols!.has(col)).toBe(true);
      }
    }
    expect(smokeInsertCount).toBeGreaterThanOrEqual(20);
  });
});

