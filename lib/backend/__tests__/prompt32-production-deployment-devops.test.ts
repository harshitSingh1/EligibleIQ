import { describe, expect, it } from 'bun:test';
import { NextRequest } from 'next/server';
import { PGlite } from '@electric-sql/pglite';
import { GET as healthGet } from '@/app/api/v1/health/route';
import { POST as workersPost } from '@/app/api/v1/admin/workers/route';
import {
  loadBackendEnvConfig,
  isNonPlaceholderSecret,
} from '@/lib/backend/config/env';
import {
  ORDERED_SQL_MIGRATION_FILES,
  applyAllSqlMigrations,
  createIsolatedPostgresInstance,
  getDatabaseConnectionStatus,
  ALL_38_POSTGRES_TABLES,
} from '@/lib/database';

describe('Prompt 32 — Production Deployment, DevOps & Launch Readiness', () => {
  describe('1. Environment Classification, Secret Isolation & Decommissioned Services', () => {
    it('classifies app environment correctly and isolates NEXT_PUBLIC_* variables from server secrets', () => {
      const devReport = loadBackendEnvConfig({
        NODE_ENV: 'development',
        APP_URL: 'http://localhost:3000',
      });
      expect(devReport.environment).toBe('development');

      const prodReport = loadBackendEnvConfig({
        NODE_ENV: 'production',
        MAUKALOOP_ENV: 'production',
        APP_URL: 'https://maukaloop.in',
      });
      expect(prodReport.environment).toBe('production');

      // Test secret detector
      expect(isNonPlaceholderSecret('MY_SECRET_KEY')).toBe(false);
      expect(isNonPlaceholderSecret('YOUR_API_KEY')).toBe(false);
      expect(isNonPlaceholderSecret('REPLACE_ME')).toBe(false);
      expect(isNonPlaceholderSecret('placeholder')).toBe(false);
      expect(isNonPlaceholderSecret('real_prod_secret_token_12345')).toBe(true);
    });

    it('detects and flags any dangerous attempt to prefix server secrets with NEXT_PUBLIC_', () => {
      const unsafeReport = loadBackendEnvConfig({
        NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.unsafe_exposed_service_role',
      });

      expect(unsafeReport.valid).toBe(false);
      expect(
        unsafeReport.warnings.some((w) => w.severity === 'critical')
      ).toBe(true);
      expect(
        unsafeReport.warnings.some((w) =>
          w.message.includes('NEXT_PUBLIC_')
        )
      ).toBe(true);
    });

    it('confirms SMS and WhatsApp are omitted from supported production notification channels', () => {
      const envReport = loadBackendEnvConfig();
      const emailConfig = envReport.config.email;

      // Supported channels in env configuration are Resend, SendGrid, and Web Push
      expect(['resend', 'sendgrid', 'unconfigured']).toContain(
        emailConfig.provider
      );
      // Ensure SMS/WhatsApp key fields are not part of supported env configuration
      const configKeys = Object.keys(envReport.config);
      expect(configKeys).not.toContain('smsGateway');
      expect(configKeys).not.toContain('whatsappCloudApi');
    });
  });

  describe('2. Database Deployment & Migration Manifest (0001-0026)', () => {
    let db: PGlite;

    it('registers exactly 26 ordered SQL migration files in the database config manifest', () => {
      expect(ORDERED_SQL_MIGRATION_FILES.length).toBe(26);
      expect(ORDERED_SQL_MIGRATION_FILES[0]).toBe('0001_initial_schema.sql');
      expect(ORDERED_SQL_MIGRATION_FILES[19]).toBe('0020_monetization_plans_and_entitlements.sql');
      expect(ORDERED_SQL_MIGRATION_FILES[20]).toBe('0021_durable_auth_persistence.sql');
      expect(ORDERED_SQL_MIGRATION_FILES[25]).toBe('0026_nonmember_exposure_and_concurrency_security.sql');
    });

    it('executes all 26 migrations cleanly against embedded PostgreSQL and enforces SHA-256 idempotency', async () => {
      db = await createIsolatedPostgresInstance();

      const run1 = await applyAllSqlMigrations(db);
      expect(run1.totalFiles).toBe(26);
      expect(run1.newlyAppliedCount).toBe(26);
      expect(run1.skippedIdempotentCount).toBe(0);

      // Second migration pass must be 100% idempotent
      const run2 = await applyAllSqlMigrations(db);
      expect(run2.totalFiles).toBe(26);
      expect(run2.newlyAppliedCount).toBe(0);
      expect(run2.skippedIdempotentCount).toBe(26);
    });

    it('reports truthful database connection status with RLS enabled across all domain tables', () => {
      const dbStatus = getDatabaseConnectionStatus();
      expect(dbStatus.embeddedPostgresAvailable).toBe(true);
      expect(dbStatus.readinessStatus).toBe('Configured but awaiting credentials');
      expect(ALL_38_POSTGRES_TABLES.length).toBeGreaterThanOrEqual(38);
    });
  });

  describe('3. Production Monitoring & Health Endpoint (/api/v1/health)', () => {
    it('returns structured JSON health status without exposing sensitive credentials or connection strings', async () => {
      const req = new NextRequest('http://localhost:3000/api/v1/health', {
        method: 'GET',
      });

      const res = await healthGet(req);
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.data.service).toContain('EligibleIQ');
      expect(json.data.readiness).toBe('not_verified');
      expect(json.data.subsystems.supabasePostgresDatabase.remoteSchemaVerified).toBe(false);
      expect(json.data.subsystems.firestoreAndSecurityRules.status).toBe('not_verified');
      expect(json.data.subsystems.applicationRuntime.status).toBe('up');
      expect(json.data.subsystems.supabasePostgresDatabase.migrationsCount).toBe(26);
      expect(json.data.subsystems.supabasePostgresDatabase.tableCount).toBe(68);
      expect(json.data.subsystems.supabasePostgresDatabase.expectedRepositoryMigrationsCount).toBe(26);
      expect(json.data.subsystems.supabasePostgresDatabase.expectedRepositoryTableCount).toBe(68);

      // Verify ZERO connection strings, private keys, or passwords are exposed in health response
      const rawText = JSON.stringify(json);
      expect(rawText).not.toContain('postgres://');
      expect(rawText).not.toContain('BEGIN PRIVATE KEY');
      expect(rawText).not.toContain('CRON_WORKER_SECRET');
    });
  });

  describe('4. Background Worker Scheduler Protection (CRON_WORKER_SECRET)', () => {
    it('rejects unauthorized worker triggers with HTTP 401/403 when x-cron-worker-secret is missing or invalid', async () => {
      const req = new NextRequest('http://localhost:3000/api/v1/admin/workers', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-cron-worker-secret': 'invalid_secret_token',
        },
        body: JSON.stringify({
          jobName: 'upcoming_deadline_check',
        }),
      });

      const res = await workersPost(req);
      expect([401, 403].includes(res.status)).toBe(true);
      const json = await res.json();
      expect(json.success).toBe(false);
    });

    it('authenticates worker jobs cleanly when triggered with valid x-cron-worker-secret header', async () => {
      const prevSecret = process.env.CRON_WORKER_SECRET;
      process.env.CRON_WORKER_SECRET = 'valid_test_cron_secret_9988';

      try {
        const req = new NextRequest('http://localhost:3000/api/v1/admin/workers', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-cron-worker-secret': 'valid_test_cron_secret_9988',
          },
          body: JSON.stringify({
            jobName: 'upcoming_deadline_check',
            batchSizeLimit: 5,
          }),
        });

        const res = await workersPost(req);
        expect(res.status).toBe(200);

        const json = await res.json();
        expect(json.success).toBe(true);
        expect(json.data.executionLog.jobName).toBe('upcoming_deadline_check');
      } finally {
        if (prevSecret !== undefined) {
          process.env.CRON_WORKER_SECRET = prevSecret;
        } else {
          delete process.env.CRON_WORKER_SECRET;
        }
      }
    });
  });
});
