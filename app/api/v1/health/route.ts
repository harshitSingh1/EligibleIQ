import { NextRequest } from 'next/server';
import { generateRequestId, jsonSuccess } from '@/lib/backend/core/api-utils';
import { loadBackendEnvConfig } from '@/lib/backend/config/env';

export const dynamic = 'force-dynamic';

/**
 * Public liveness and configuration summary. No remote probes are run on public
 * requests and configuration alone never proves a service is available.
 * Detailed operational diagnostics belong in authenticated admin tooling.
 */
export async function GET(req: NextRequest) {
  const requestId = req.headers.get('x-request-id') || generateRequestId('hlth');
  const report = loadBackendEnvConfig();
  const { firebase, supabase, storage, email, webPush, workers } = report.config;
  const supabaseConfigured = Boolean(supabase.url) &&
    (supabase.serviceRoleKeyConfigured || supabase.dbUrlConfigured);
  const authConfigured = firebase.hasAdminServiceAccountCredentials ||
    (Boolean(supabase.url) && supabase.anonKeyConfigured);

  return jsonSuccess({
    status: report.valid ? 'not_verified' : 'degraded',
    liveness: 'up',
    service: 'EligibleIQ Backend API v1',
    readiness: 'not_verified',
    subsystems: {
      applicationRuntime: { status: 'up' },
      inAppNotifications: { status: 'up' },
      firestoreAndSecurityRules: {
        status: 'not_verified',
      },
      supabasePostgresDatabase: {
        status: supabaseConfigured ? 'not_verified' : 'not_configured',
        readinessClassification: supabase.readinessStatus,
        // Repository manifest counts, explicitly distinguished from unverified remote schema state.
        migrationsCount: supabase.migrationsCount,
        tableCount: supabase.tableCount,
        expectedRepositoryMigrationsCount:
          supabase.expectedRepositoryMigrationsCount,
        expectedRepositoryTableCount: supabase.expectedRepositoryTableCount,
        remoteSchemaVerified: supabase.remoteSchemaVerified,
      },
      authenticationAndRbac: {
        // Capability only. SMTP delivery and database migrations require a real sign-in.
        emailSignInConfigured: Boolean(supabase.url && supabase.anonKeyConfigured && supabase.serviceRoleKeyConfigured),
        status: authConfigured ? 'not_verified' : 'not_configured',
      },
      scheduledFreshnessWorkers: {
        status: workers.schedulerSecretConfigured ? 'not_verified' : 'not_configured',
        optional: true,
      },
      privateVerificationStorage: {
        status: storage.liveRoundtripVerified ? 'previously_verified' :
          storage.provider === 'unconfigured' ? 'not_configured' : 'not_verified',
        optional: true,
      },
      transactionalEmailOutbox: {
        status: email.apiKeyConfigured ? 'not_verified' : 'not_configured',
        optional: true,
      },
      webPushNotifications: {
        status: webPush.configured ? 'not_verified' : 'not_configured',
        optional: true,
      },
    },
    configurationValid: report.valid,
    essentialConfigurationValid: report.essentialValid,
    configurationWarningCount: report.warnings.length,
  }, { requestId, cacheStatus: 'BYPASS', headers: { 'Cache-Control': 'no-store' } });
}
